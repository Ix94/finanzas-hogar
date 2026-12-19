-- 0009: saldo de una tarjeta a una fecha ANTERIOR a su saldo inicial.
-- El saldo inicial vale "al día opening_date" y ya incluye los movimientos anteriores.
-- Para una fecha previa se reconstruye hacia atrás deshaciendo los movimientos entre esa
-- fecha y opening_date. Así "lo que debías al corte" y "lo que pagaste desde el corte"
-- cuadran con la deuda de hoy (antes se restaban pagos que ya estaban incluidos).

create or replace function account_debt_at_cur(p_account uuid, p_date date, p_currency char(3)) returns numeric
language sql stable as $$
  select case when p_currency = a.foreign_currency then a.opening_balance_foreign else a.opening_balance end
         - coalesce(sum(case when l.occurred_on >= a.opening_date and l.occurred_on <= p_date then l.delta
                             when l.occurred_on > p_date and l.occurred_on < a.opening_date then -l.delta
                             else 0 end), 0)
  from accounts a
  left join ledger_lines l on l.account_id = a.id and l.currency = p_currency
  where a.id = p_account
  group by a.id;
$$;

create or replace function account_debt_at(p_account uuid, p_date date) returns numeric
language sql stable as $$
  select a.opening_balance * coalesce(fx_now(a.household_id, a.currency), 1)
       + a.opening_balance_foreign * coalesce(fx_now(a.household_id, a.foreign_currency), 1)
       - coalesce(sum(case when l.occurred_on >= a.opening_date and l.occurred_on <= p_date then l.delta_base
                           when l.occurred_on > p_date and l.occurred_on < a.opening_date then -l.delta_base
                           else 0 end), 0)
  from accounts a
  left join ledger_lines l on l.account_id = a.id
  where a.id = p_account
  group by a.id;
$$;

-- ---------------------------------------------------------------------------
-- Préstamos: de banco, informales y dinero que yo presté
-- ---------------------------------------------------------------------------
-- 'loan' = lo que debo (pasivo). 'receivable' = dinero que presté (activo: me lo deben).
-- (El valor nuevo del enum no se usa en este mismo script: PostgreSQL no lo permite
-- dentro de la misma transacción.)
alter type account_kind add value if not exists 'receivable';

create table if not exists loans (
  account_id         uuid primary key references accounts(id) on delete cascade,
  household_id       uuid not null references households(id) on delete cascade,
  lender             text,                                   -- banco o persona
  principal          numeric(14,2) check (principal >= 0),   -- monto original
  annual_rate        numeric(7,3) not null default 0 check (annual_rate >= 0),
  term_periods       integer check (term_periods > 0),       -- número de cuotas
  frequency          text not null default 'monthly' check (frequency in ('weekly', 'biweekly', 'monthly')),
  first_payment_date date,
  installment        numeric(14,2) check (installment >= 0), -- cuota nivelada (capital + interés)
  fixed_schedule     boolean not null default true,          -- false: informal, sin cuota fija
  created_at         timestamptz not null default now()
);

create table if not exists loan_charges (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  account_id   uuid not null references loans(account_id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  amount       numeric(14,2) not null check (amount > 0),
  frequency    text not null default 'monthly' check (frequency in ('weekly', 'monthly', 'yearly')),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists loan_charges_account on loan_charges(account_id);

alter table loans        enable row level security;
alter table loan_charges enable row level security;
drop policy if exists loans_rw on loans;
create policy loans_rw on loans for all
  using (is_household_user(household_id)) with check (is_household_user(household_id));
drop policy if exists loan_charges_rw on loan_charges;
create policy loan_charges_rw on loan_charges for all
  using (is_household_user(household_id)) with check (is_household_user(household_id));

grant select, insert, update, delete on loans, loan_charges to authenticated;
revoke all on loans, loan_charges from anon;
