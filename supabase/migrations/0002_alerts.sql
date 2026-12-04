-- =====================================================================
-- Finanzas Hogar — alertas para evitar la mora
-- generate_alerts() se ejecuta una vez al día (pg_cron, ver README).
-- Es idempotente: alerts.dedupe_key evita repetir la misma alerta.
-- =====================================================================

-- Deuda de una cuenta de crédito al cierre de un día.
-- Sin SECURITY DEFINER: respeta RLS, solo ve cuentas del propio hogar.
create function account_debt_at(p_account uuid, p_date date) returns numeric
language sql stable as $$
  select a.opening_balance - coalesce(sum(l.delta), 0)
  from accounts a
  left join ledger_lines l
    on l.account_id = a.id and l.occurred_on >= a.opening_date and l.occurred_on <= p_date
  where a.id = p_account
  group by a.id;
$$;

-- Estado del pago del periodo actual de cada tarjeta.
create view payment_status with (security_invoker = true) as
  with base as (
    select d.account_id, d.household_id, d.name, d.bank, d.debt, d.last_cut, d.due_date,
           d.utilization_pct
    from debt_overview d
    where d.last_cut is not null and d.due_date is not null
  )
  select b.*,
         -- Lo que hay que pagar: el estado de cuenta real si se capturó, si no la deuda al corte.
         greatest(coalesce(s.no_interest_payment, s.statement_balance,
                           account_debt_at(b.account_id, b.last_cut)), 0) as required_payment,
         s.minimum_payment,
         coalesce((select sum(t.amount) from transactions t
                   where t.to_account_id = b.account_id
                     and t.kind = 'card_payment'
                     and t.occurred_on > b.last_cut), 0)
         + coalesce((select sum(t.amount) from transactions t
                   where t.account_id = b.account_id
                     and t.kind = 'refund'
                     and t.occurred_on > b.last_cut), 0) as paid_since_cut,
         b.due_date - current_date as days_left
  from base b
  left join statements s on s.account_id = b.account_id and s.cut_date = b.last_cut;

create function generate_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r        record;
  pending  numeric;
  n        integer := 0;
  added    integer;
  bucket   text;
  sev      alert_severity;
begin
  -- 1) Vencimientos próximos y pagos atrasados
  for r in select * from payment_status loop
    pending := r.required_payment - r.paid_since_cut;
    continue when pending <= 0;

    if r.days_left < 0 then
      insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
      values (r.household_id, r.account_id, 'overdue', 'danger',
              format('⚠️ %s: pago vencido', r.name),
              format('La fecha límite fue el %s y faltan $%s por pagar. Paga hoy para evitar intereses moratorios y reportes en buró.',
                     to_char(r.due_date, 'DD/MM'), to_char(pending, 'FM999,999,990.00')),
              format('overdue:%s:%s', r.account_id, r.due_date))
      on conflict do nothing;
    elsif r.days_left <= 7 then
      bucket := case when r.days_left <= 1 then '1' when r.days_left <= 3 then '3' else '7' end;
      sev    := case bucket when '1' then 'danger' when '3' then 'warning' else 'info' end;
      insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
      values (r.household_id, r.account_id, 'due_soon', sev,
              format('%s vence en %s día(s)', r.name, r.days_left),
              format('Paga $%s antes del %s para no generar intereses.%s',
                     to_char(pending, 'FM999,999,990.00'), to_char(r.due_date, 'DD/MM'),
                     case when r.minimum_payment is not null
                          then format(' Pago mínimo: $%s (pagar solo el mínimo encarece la deuda).',
                                      to_char(r.minimum_payment, 'FM999,999,990.00'))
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
  for r in select * from debt_rollovers where occurred_on >= current_date - 7 loop
    insert into alerts (household_id, account_id, type, severity, title, body, dedupe_key)
    values (r.household_id, r.to_account_id, 'rollover', 'warning',
            format('Pagaste %s con %s', r.to_account, r.from_account),
            format('Los $%s no bajaron tu deuda total, solo la movieron de banco%s. Revisa el plan para salir de deudas.',
                   to_char(r.amount, 'FM999,999,990.00'),
                   case when r.fees > 0 then format(' y costaron $%s en comisiones', to_char(r.fees, 'FM999,999,990.00'))
                        else '' end),
            format('rollover:%s', r.transaction_id))
    on conflict do nothing;
    get diagnostics added = row_count;
    n := n + added;
  end loop;

  return n;
end $$;

revoke execute on function generate_alerts()             from public, anon, authenticated;
