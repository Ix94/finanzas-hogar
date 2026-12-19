-- Tanda 3: varias monedas.
--
-- Modelo (acordado en el playtest, tarjetas de Honduras):
--  * Cada movimiento tiene su moneda. Si no es la del hogar, guarda el tipo de cambio del día
--    (fx_rate = unidades de la moneda del hogar por 1 unidad de la moneda del movimiento).
--  * amount_base = monto convertido a la moneda del hogar: todos los análisis y gráficos usan esto.
--  * Tarjeta bimoneda: un saldo en la moneda principal (L) y otro en la extranjera ($), cada uno
--    con su pago. Un solo límite, que puede estar en dólares y lo comparten ambos saldos.
--  * Pagar el saldo en $ con lempiras: el movimiento sale en L de la cuenta origen y se abona
--    en $ (to_currency / to_amount) a la tarjeta.
--  * fx_rates guarda el último tipo de cambio conocido para convertir saldos "al día de hoy".
--
-- Es seguro ejecutarlo más de una vez.

-- ---------------------------------------------------------------------------
-- 1) Columnas nuevas
-- ---------------------------------------------------------------------------
alter table accounts add column if not exists foreign_currency        char(3);
alter table accounts add column if not exists opening_balance_foreign numeric(14,2) not null default 0;
alter table accounts add column if not exists credit_limit_currency   char(3);

alter table transactions add column if not exists currency    char(3);
alter table transactions add column if not exists fx_rate     numeric(14,6) check (fx_rate is null or fx_rate > 0);
alter table transactions add column if not exists to_currency char(3);
alter table transactions add column if not exists to_amount   numeric(14,2) check (to_amount is null or to_amount > 0);

alter table statements add column if not exists statement_balance_foreign   numeric(14,2) check (statement_balance_foreign >= 0);
alter table statements add column if not exists no_interest_payment_foreign numeric(14,2) check (no_interest_payment_foreign >= 0);
alter table statements add column if not exists minimum_payment_foreign     numeric(14,2) check (minimum_payment_foreign >= 0);

-- Tipo de cambio vigente por hogar y moneda.
create table if not exists fx_rates (
  household_id uuid not null references households(id) on delete cascade,
  currency     char(3) not null,
  rate         numeric(14,6) not null check (rate > 0),  -- moneda del hogar por 1 unidad de `currency`
  source       text,                                     -- 'auto' o 'manual'
  updated_at   timestamptz not null default now(),
  primary key (household_id, currency)
);
alter table fx_rates enable row level security;
drop policy if exists fx_rates_rw on fx_rates;
create policy fx_rates_rw on fx_rates for all
  using (is_household_user(household_id)) with check (is_household_user(household_id));
grant select, insert, update, delete on fx_rates to authenticated;
revoke all on fx_rates from anon;

-- Moneda y tipo de cambio de los movimientos existentes.
update transactions t set currency = h.currency from households h where h.id = t.household_id and t.currency is null;
alter table transactions alter column currency set not null;

-- ---------------------------------------------------------------------------
-- 2) Tipo de cambio actual y reglas al guardar
-- ---------------------------------------------------------------------------
-- Moneda del hogar por 1 unidad de p_currency (1 si es la del hogar). NULL si no se conoce.
create or replace function fx_now(p_household uuid, p_currency char(3)) returns numeric
language sql stable as $$
  select case
    when p_currency is null or p_currency = (select currency from households where id = p_household) then 1::numeric
    else coalesce(
      (select rate from fx_rates where household_id = p_household and currency = p_currency),
      (select t.fx_rate from transactions t
        where t.household_id = p_household and t.currency = p_currency and t.fx_rate is not null
        order by t.occurred_on desc, t.created_at desc limit 1))
  end;
$$;

create or replace function transactions_fx() returns trigger
language plpgsql as $$
declare
  base char(3);
begin
  select currency into base from households where id = new.household_id;
  new.currency := coalesce(new.currency, base);
  if new.currency = base then
    new.fx_rate := null;
  elsif new.fx_rate is null then
    new.fx_rate := fx_now(new.household_id, new.currency);
    if new.fx_rate is null then
      raise exception 'Falta el tipo de cambio de % a %', new.currency, base;
    end if;
  end if;
  -- Abono en la misma moneda: no se guarda dos veces.
  if new.to_currency is null or new.to_currency = new.currency then
    new.to_currency := null;
    new.to_amount := null;
  elsif new.to_amount is null then
    raise exception 'Indica cuánto se abona en %', new.to_currency;
  end if;
  return new;
end $$;

drop trigger if exists transactions_fx on transactions;
create trigger transactions_fx before insert or update on transactions
  for each row execute function transactions_fx();

-- Monto en la moneda del hogar (columna calculada).
do $$ begin
  alter table transactions add column amount_base numeric(14,2)
    generated always as (round(amount * coalesce(fx_rate, 1), 2)) stored;
exception when duplicate_column then null; end $$;

-- Símbolo para los textos de las alertas.
create or replace function currency_symbol(p_code char(3)) returns text
language sql immutable as $$
  select case p_code
    when 'HNL' then 'L' when 'GTQ' then 'Q' when 'NIO' then 'C$' when 'CRC' then '₡'
    when 'EUR' then '€' when 'PEN' then 'S/' when 'DOP' then 'RD$' when 'PYG' then '₲'
    when 'BOB' then 'Bs' else '$' end;
$$;

create or replace function fmt_money(p_amount numeric, p_code char(3)) returns text
language sql immutable as $$
  select currency_symbol(p_code) || ' ' || to_char(coalesce(p_amount, 0), 'FM999,999,990.00');
$$;

-- ---------------------------------------------------------------------------
-- 3) Vistas de saldos con monedas
-- ---------------------------------------------------------------------------
drop view if exists payment_status;
drop view if exists debt_overview;
drop view if exists account_balances;
drop view if exists ledger_lines;

-- Una línea por cuenta afectada: `delta` en la moneda de la línea, `delta_base` en la del hogar.
create view ledger_lines with (security_invoker = true) as
  select t.id as transaction_id, t.household_id, t.account_id, t.occurred_on, t.kind,
         case when t.kind in ('income', 'refund') then t.amount else -t.amount end as delta,
         t.currency,
         case when t.kind in ('income', 'refund') then t.amount_base else -t.amount_base end as delta_base
  from transactions t
  union all
  select t.id, t.household_id, t.to_account_id, t.occurred_on, t.kind,
         coalesce(t.to_amount, t.amount),
         coalesce(t.to_currency, t.currency),
         t.amount_base
  from transactions t
  where t.to_account_id is not null;

-- Saldos por cuenta. `balance` y `credit_limit` quedan en la moneda del hogar (al tipo de
-- cambio de hoy) para que todas las pantallas y análisis sumen peras con peras.
create view account_balances with (security_invoker = true) as
  with s as (
    select a.*,
           -- Línea en la moneda principal, o en otra moneda convertida a la principal.
           coalesce(sum(case when l.currency = a.currency then l.delta
                             when l.currency is distinct from a.foreign_currency
                               then l.delta_base / coalesce(nullif(fx_now(a.household_id, a.currency), 0), 1) end), 0) as sum_main,
           coalesce(sum(l.delta) filter (where l.currency = a.foreign_currency), 0) as sum_foreign
    from accounts a
    left join ledger_lines l on l.account_id = a.id and l.occurred_on >= a.opening_date
    where not a.archived
    group by a.id
  ),
  b as (
    select s.*,
           case when s.kind in ('credit', 'loan') then s.opening_balance - s.sum_main
                else s.opening_balance + s.sum_main end as balance_main,
           case when s.foreign_currency is null then 0
                when s.kind in ('credit', 'loan') then s.opening_balance_foreign - s.sum_foreign
                else s.opening_balance_foreign + s.sum_foreign end as balance_foreign,
           coalesce(fx_now(s.household_id, s.currency), 1) as fx_main,
           coalesce(fx_now(s.household_id, s.foreign_currency), 1) as fx_foreign,
           coalesce(fx_now(s.household_id, coalesce(s.credit_limit_currency, s.currency)), 1) as fx_limit
    from s
  )
  select b.id as account_id, b.household_id, b.kind, b.name, b.bank, b.owner_member_id,
         round(b.credit_limit * b.fx_limit, 2) as credit_limit,
         round(b.balance_main * b.fx_main + b.balance_foreign * b.fx_foreign, 2) as balance,
         b.currency, b.foreign_currency,
         b.balance_main, b.balance_foreign,
         b.credit_limit as credit_limit_native,
         coalesce(b.credit_limit_currency, b.currency) as credit_limit_currency,
         b.fx_foreign
  from b;

create view debt_overview with (security_invoker = true) as
  select b.account_id, b.household_id, b.name, b.bank, b.owner_member_id,
         b.balance as debt,
         b.credit_limit,
         greatest(b.credit_limit - b.balance, 0) as available,
         case when b.credit_limit > 0 then round(b.balance / b.credit_limit * 100, 1) end as utilization_pct,
         cy.last_cut,
         cy.due_date,
         cy.next_cut,
         a.annual_interest_rate,
         (select count(*) from cards c where c.account_id = a.id and c.role = 'adicional' and not c.archived) as additional_cards,
         b.currency, b.foreign_currency,
         b.balance_main as debt_main, b.balance_foreign as debt_foreign,
         b.credit_limit_native, b.credit_limit_currency,
         -- Disponible en la moneda del límite (p. ej. en dólares).
         round(greatest(b.credit_limit_native
                  - b.balance / nullif(fx_now(b.household_id, b.credit_limit_currency), 0), 0), 2) as available_native
  from account_balances b
  join accounts a on a.id = b.account_id
  left join lateral account_cycle(a.id) cy on true
  where b.kind = 'credit';

-- Deuda de una tarjeta en UNA moneda al cierre de un día.
create or replace function account_debt_at_cur(p_account uuid, p_date date, p_currency char(3)) returns numeric
language sql stable as $$
  select case when p_currency = a.foreign_currency then a.opening_balance_foreign else a.opening_balance end
         - coalesce(sum(l.delta), 0)
  from accounts a
  left join ledger_lines l
    on l.account_id = a.id and l.occurred_on >= a.opening_date and l.occurred_on <= p_date
   and l.currency = p_currency
  where a.id = p_account
  group by a.id;
$$;

-- Deuda total (en la moneda del hogar) al cierre de un día. Se conserva por compatibilidad.
create or replace function account_debt_at(p_account uuid, p_date date) returns numeric
language sql stable as $$
  select a.opening_balance * coalesce(fx_now(a.household_id, a.currency), 1)
       + a.opening_balance_foreign * coalesce(fx_now(a.household_id, a.foreign_currency), 1)
       - coalesce(sum(l.delta_base), 0)
  from accounts a
  left join ledger_lines l
    on l.account_id = a.id and l.occurred_on >= a.opening_date and l.occurred_on <= p_date
  where a.id = p_account
  group by a.id;
$$;

-- Pago del periodo, por moneda. required_payment / paid_since_cut quedan en la moneda del hogar.
create view payment_status with (security_invoker = true) as
  with base as (
    select d.account_id, d.household_id, d.name, d.bank, d.debt, d.last_cut, d.due_date,
           d.utilization_pct, d.currency, d.foreign_currency
    from debt_overview d
    where d.last_cut is not null and d.due_date is not null
  ),
  x as (
    select b.*, s.minimum_payment, s.minimum_payment_foreign,
           greatest(coalesce(s.no_interest_payment, s.statement_balance,
                             account_debt_at_cur(b.account_id, b.last_cut, b.currency)), 0) as required_main,
           case when b.foreign_currency is null then 0
                else greatest(coalesce(s.no_interest_payment_foreign, s.statement_balance_foreign,
                                       account_debt_at_cur(b.account_id, b.last_cut, b.foreign_currency)), 0) end as required_foreign,
           coalesce((select sum(coalesce(t.to_amount, t.amount)) from transactions t
                     where t.to_account_id = b.account_id and t.kind = 'card_payment' and t.occurred_on > b.last_cut
                       and coalesce(t.to_currency, t.currency) = b.currency), 0)
           + coalesce((select sum(t.amount) from transactions t
                     where t.account_id = b.account_id and t.kind = 'refund' and t.occurred_on > b.last_cut
                       and t.currency = b.currency), 0) as paid_main,
           case when b.foreign_currency is null then 0 else
             coalesce((select sum(coalesce(t.to_amount, t.amount)) from transactions t
                       where t.to_account_id = b.account_id and t.kind = 'card_payment' and t.occurred_on > b.last_cut
                         and coalesce(t.to_currency, t.currency) = b.foreign_currency), 0)
             + coalesce((select sum(t.amount) from transactions t
                       where t.account_id = b.account_id and t.kind = 'refund' and t.occurred_on > b.last_cut
                         and t.currency = b.foreign_currency), 0) end as paid_foreign,
           coalesce(fx_now(b.household_id, b.currency), 1) as fx_main,
           coalesce(fx_now(b.household_id, b.foreign_currency), 1) as fx_foreign
    from base b
    left join statements s on s.account_id = b.account_id and s.cut_date = b.last_cut
  )
  select x.account_id, x.household_id, x.name, x.bank, x.debt, x.last_cut, x.due_date, x.utilization_pct,
         round(x.required_main * x.fx_main + x.required_foreign * x.fx_foreign, 2) as required_payment,
         x.minimum_payment,
         round(x.paid_main * x.fx_main + x.paid_foreign * x.fx_foreign, 2) as paid_since_cut,
         x.due_date - current_date as days_left,
         x.currency, x.foreign_currency,
         x.required_main, x.required_foreign, x.paid_main, x.paid_foreign,
         x.minimum_payment_foreign
  from x;

grant select on ledger_lines, account_balances, debt_overview, payment_status to authenticated;
revoke all on ledger_lines, account_balances, debt_overview, payment_status from anon;

-- ---------------------------------------------------------------------------
-- 4) Análisis en la moneda del hogar (amount_base)
-- ---------------------------------------------------------------------------
create or replace view debt_rollovers with (security_invoker = true) as
  select t.id as transaction_id, t.household_id, t.occurred_on, t.amount_base as amount,
         t.account_id as from_account_id, src.name as from_account, src.bank as from_bank,
         t.to_account_id,                  dst.name as to_account,   dst.bank as to_bank,
         (select coalesce(sum(f.amount_base), 0) from transactions f
           where f.related_tx_id = t.id and f.kind in ('fee', 'interest')) as fees
  from transactions t
  join accounts src on src.id = t.account_id
  join accounts dst on dst.id = t.to_account_id
  where t.kind in ('card_payment', 'cash_advance')
    and src.kind = 'credit'
    and dst.kind in ('credit', 'loan');

create or replace view monthly_spending with (security_invoker = true) as
  select t.household_id,
         date_trunc('month', t.occurred_on)::date as month,
         t.member_id, t.card_id, c.role as card_role, t.account_id, a.kind as account_kind,
         t.category_id, sum(t.amount_base) as total
  from transactions t
  join accounts a on a.id = t.account_id
  left join cards c on c.id = t.card_id
  where t.kind in ('expense', 'fee', 'interest')
  group by 1, 2, 3, 4, 5, 6, 7, 8;

create or replace view monthly_cashflow with (security_invoker = true) as
  select t.household_id,
         date_trunc('month', t.occurred_on)::date as month,
         coalesce(sum(t.amount_base) filter (where t.kind = 'income'), 0)                         as income,
         coalesce(sum(t.amount_base) filter (where t.kind = 'refund'), 0)                         as refunds,
         coalesce(sum(t.amount_base) filter (where t.kind = 'expense'), 0)                        as expenses,
         coalesce(sum(t.amount_base) filter (where t.kind in ('fee', 'interest')), 0)             as fees_interest,
         coalesce(sum(t.amount_base) filter (where t.kind = 'card_payment'), 0)                   as card_payments,
         coalesce(sum(t.amount_base) filter (where t.kind = 'expense' and not t.is_shared), 0)    as personal_expenses
  from transactions t
  where t.occurred_on >= (date_trunc('month', current_date) - interval '11 months')::date
  group by 1, 2;

create or replace view budget_status with (security_invoker = true) as
  select b.household_id, b.category_id, c.name, c.icon, b.monthly_limit,
         coalesce(s.spent, 0) as spent,
         round(coalesce(s.spent, 0) / b.monthly_limit * 100, 1) as pct
  from budgets b
  join categories c on c.id = b.category_id
  left join lateral (
    select sum(t.amount_base) as spent
    from transactions t
    where t.household_id = b.household_id
      and t.category_id = b.category_id
      and t.kind = 'expense'
      and t.occurred_on >= date_trunc('month', current_date)::date
  ) s on true;

-- ---------------------------------------------------------------------------
-- 5) Alertas con montos por moneda
-- ---------------------------------------------------------------------------
create or replace function generate_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r        record;
  p_main   numeric;
  p_for    numeric;
  pending  text;
  base     char(3);
  n        integer := 0;
  added    integer;
  bucket   text;
  sev      alert_severity;
begin
  -- 1) Vencimientos próximos y pagos atrasados
  for r in select * from payment_status loop
    p_main := greatest(r.required_main - r.paid_main, 0);
    p_for  := greatest(r.required_foreign - r.paid_foreign, 0);
    continue when p_main <= 0 and p_for <= 0;
    pending := concat_ws(' y ',
                         case when p_main > 0 then fmt_money(p_main, r.currency) end,
                         case when p_for  > 0 then fmt_money(p_for, r.foreign_currency) end);

    if r.days_left < 0 then
      insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
      values (r.household_id, r.account_id, 'overdue', 'danger',
              format('⚠️ %s: pago vencido', r.name),
              format('La fecha límite fue el %s y faltan %s por pagar. Paga hoy para evitar intereses moratorios y reportes en el buró.',
                     to_char(r.due_date, 'DD/MM'), pending),
              format('overdue:%s:%s', r.account_id, r.due_date))
      on conflict do nothing;
    elsif r.days_left <= 7 then
      bucket := case when r.days_left <= 1 then '1' when r.days_left <= 3 then '3' else '7' end;
      sev    := case bucket when '1' then 'danger' when '3' then 'warning' else 'info' end;
      insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
      values (r.household_id, r.account_id, 'due_soon', sev,
              format('%s vence en %s día(s)', r.name, r.days_left),
              format('Paga %s antes del %s para no generar intereses.%s',
                     pending, to_char(r.due_date, 'DD/MM'),
                     case when r.minimum_payment is not null
                          then format(' Pago mínimo: %s (pagar solo el mínimo encarece la deuda).',
                                      fmt_money(r.minimum_payment, r.currency))
                          else '' end),
              format('due:%s:%s:%s', r.account_id, r.due_date, bucket))
      on conflict do nothing;
    end if;
    get diagnostics added = row_count;
    n := n + added;
  end loop;

  -- 2) Uso de crédito alto (una alerta por umbral y por mes)
  for r in
    select d.*, t.threshold
    from debt_overview d
    cross join lateral (
      select max(x) as threshold from unnest(array[30, 50, 80]) x where d.utilization_pct >= x
    ) t
    where t.threshold is not null
  loop
    insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
    values (r.household_id, r.account_id, 'utilization',
            case when r.threshold >= 80 then 'danger'
                 when r.threshold >= 50 then 'warning' else 'info' end::alert_severity,
            format('%s al %s%% de su límite', r.name, r.utilization_pct),
            case when r.threshold >= 80
                 then 'Deja de usar esta tarjeta y sus adicionales hasta bajar del 50%. Un uso alto afecta tu historial crediticio.'
                 when r.threshold >= 50
                 then 'Intenta pagar más del mínimo este mes; lo sano es mantenerse por debajo del 30%.'
                 else 'Superaste el 30% recomendado. Vigila los gastos con esta tarjeta.' end,
            format('util:%s:%s:%s', r.account_id, to_char(current_date, 'YYYY-MM'), r.threshold))
    on conflict do nothing;
    get diagnostics added = row_count;
    n := n + added;
  end loop;

  -- 3) Deuda rodada: tarjeta pagada con otra tarjeta (últimos 7 días)
  for r in select dr.*, h.currency as base from debt_rollovers dr join households h on h.id = dr.household_id
           where dr.occurred_on >= current_date - 7 loop
    insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
    values (r.household_id, r.to_account_id, 'rollover', 'warning',
            format('Pagaste %s con %s', r.to_account, r.from_account),
            format('Los %s no bajaron tu deuda total, solo la movieron de banco%s. Revisa el plan para salir de deudas.',
                   fmt_money(r.amount, r.base),
                   case when r.fees > 0 then format(' y costaron %s en comisiones', fmt_money(r.fees, r.base))
                        else '' end),
            format('rollover:%s', r.transaction_id))
    on conflict do nothing;
    get diagnostics added = row_count;
    n := n + added;
  end loop;

  -- 4) Presupuestos por categoría: avisos al 80% y al 100% del mes
  for r in select bs.*, h.currency as base,
                  case when bs.pct >= 100 then 100 else 80 end as threshold
           from budget_status bs join households h on h.id = bs.household_id
           where bs.pct >= 80 loop
    insert into alerts (household_id, type, severity, title, body, dedupe_key)
    values (r.household_id, 'budget', case when r.threshold = 100 then 'danger' else 'warning' end::alert_severity,
            format('%s %s: %s%% del presupuesto', coalesce(r.icon, ''), r.name, round(r.pct)),
            case when r.threshold = 100
                 then format('Gastaron %s de %s este mes. Ya se pasaron por %s.',
                             fmt_money(r.spent, r.base), fmt_money(r.monthly_limit, r.base), fmt_money(r.spent - r.monthly_limit, r.base))
                 else format('Gastaron %s de %s. Quedan %s para el resto del mes.',
                             fmt_money(r.spent, r.base), fmt_money(r.monthly_limit, r.base), fmt_money(r.monthly_limit - r.spent, r.base)) end,
            format('budget:%s:%s:%s', r.category_id, to_char(current_date, 'YYYY-MM'), r.threshold))
    on conflict do nothing;
    get diagnostics added = row_count;
    n := n + added;
  end loop;

  return n;
end $$;

revoke execute on function generate_alerts() from public, anon, authenticated;
grant execute on function fx_now(uuid, char), account_debt_at_cur(uuid, date, char), account_debt_at(uuid, date),
  currency_symbol(char), fmt_money(numeric, char) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Balance general a una fecha (activos, pasivos, patrimonio neto)
-- ---------------------------------------------------------------------------
-- El saldo inicial de una cuenta vale "al día de opening_date". Los movimientos
-- desde ese día se suman; para fechas ANTERIORES se recorre hacia atrás
-- deshaciendo los movimientos entre la fecha pedida y opening_date.
-- Los movimientos anteriores a opening_date ya estaban incluidos en el saldo inicial.
create or replace function balance_sheet(p_household uuid, p_date date)
returns table (account_id uuid, kind text, name text, currency char(3), foreign_currency char(3),
               opening_date date, balance_main numeric, balance_foreign numeric, balance numeric)
language sql stable security invoker as $$
  with s as (
    select a.*,
           coalesce(sum(w.f * case when l.currency = a.currency then l.delta
                                   when l.currency is distinct from a.foreign_currency
                                     then l.delta_base / coalesce(nullif(fx_now(a.household_id, a.currency), 0), 1) end), 0) as sum_main,
           coalesce(sum(w.f * l.delta) filter (where l.currency = a.foreign_currency), 0) as sum_foreign
    from accounts a
    left join ledger_lines l on l.account_id = a.id
    left join lateral (select case when l.occurred_on >= a.opening_date and l.occurred_on <= p_date then 1
                                   when l.occurred_on > p_date and l.occurred_on < a.opening_date then -1
                                   else 0 end as f) w on true
    where a.household_id = p_household and not a.archived
    group by a.id
  ),
  b as (
    select s.*,
           case when s.kind in ('credit', 'loan') then s.opening_balance - s.sum_main
                else s.opening_balance + s.sum_main end as bm,
           case when s.foreign_currency is null then 0
                when s.kind in ('credit', 'loan') then s.opening_balance_foreign - s.sum_foreign
                else s.opening_balance_foreign + s.sum_foreign end as bf
    from s
  )
  select b.id, b.kind::text, b.name, b.currency, b.foreign_currency, b.opening_date,
         round(b.bm, 2), round(b.bf, 2),
         round(b.bm * coalesce(fx_now(b.household_id, b.currency), 1)
             + b.bf * coalesce(fx_now(b.household_id, b.foreign_currency), 1), 2)
  from b;
$$;
grant execute on function balance_sheet(uuid, date) to authenticated;
