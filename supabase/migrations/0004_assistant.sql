-- =====================================================================
-- Finanzas Hogar — asistente: recordatorios compartidos, presupuestos,
-- flujo mensual y sincronización en tiempo real entre teléfonos.
-- =====================================================================

create type reminder_repeat as enum ('none', 'monthly');

-- Recordatorios del hogar ("Pagar la luz el día 15"). Se guardan en la nube y cada
-- teléfono programa sus propias alarmas locales a partir de ellos.
create table reminders (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references households(id) on delete cascade,
  title              text not null check (length(trim(title)) > 0),
  notes              text,
  amount             numeric(14,2) check (amount is null or amount >= 0),
  account_id         uuid,
  repeat             reminder_repeat not null default 'monthly',
  day_of_month       smallint check (day_of_month between 1 and 31),   -- para repeat = monthly
  due_date           date,                                              -- para repeat = none
  remind_days_before smallint[] not null default '{3,1,0}',
  remind_hour        smallint not null default 9 check (remind_hour between 0 and 23),
  is_alarm           boolean not null default false,  -- suena a la hora exacta aunque el teléfono ahorre batería
  active             boolean not null default true,
  created_by_member  uuid,
  created_at         timestamptz not null default now(),
  foreign key (household_id, account_id)        references accounts(household_id, id) on delete cascade,
  foreign key (household_id, created_by_member) references members(household_id, id),
  constraint reminder_schedule check (
    (repeat = 'monthly' and day_of_month is not null) or (repeat = 'none' and due_date is not null)
  )
);
create index on reminders (household_id) where active;

-- Presupuesto mensual por categoría.
create table budgets (
  household_id  uuid not null references households(id) on delete cascade,
  category_id   uuid not null,
  monthly_limit numeric(14,2) not null check (monthly_limit > 0),
  primary key (household_id, category_id),
  foreign key (household_id, category_id) references categories(household_id, id) on delete cascade
);

alter table reminders enable row level security;
alter table budgets   enable row level security;
create policy reminders_rw on reminders for all
  using (is_household_user(household_id)) with check (is_household_user(household_id));
create policy budgets_rw on budgets for all
  using (is_household_user(household_id)) with check (is_household_user(household_id));

-- Flujo mensual de los últimos 12 meses: lo que entró, lo que se gastó y lo que se
-- pagó a tarjetas. Calculado en la base para no descargar todos los movimientos.
create view monthly_cashflow with (security_invoker = true) as
  select t.household_id,
         date_trunc('month', t.occurred_on)::date as month,
         coalesce(sum(t.amount) filter (where t.kind = 'income'), 0)                         as income,
         coalesce(sum(t.amount) filter (where t.kind = 'refund'), 0)                         as refunds,
         coalesce(sum(t.amount) filter (where t.kind = 'expense'), 0)                        as expenses,
         coalesce(sum(t.amount) filter (where t.kind in ('fee', 'interest')), 0)             as fees_interest,
         coalesce(sum(t.amount) filter (where t.kind = 'card_payment'), 0)                   as card_payments,
         coalesce(sum(t.amount) filter (where t.kind = 'expense' and not t.is_shared), 0)    as personal_expenses
  from transactions t
  where t.occurred_on >= (date_trunc('month', current_date) - interval '11 months')::date
  group by 1, 2;

-- Avance del presupuesto en el mes en curso.
create view budget_status with (security_invoker = true) as
  select b.household_id, b.category_id, c.name, c.icon, b.monthly_limit,
         coalesce(s.spent, 0) as spent,
         round(coalesce(s.spent, 0) / b.monthly_limit * 100, 1) as pct
  from budgets b
  join categories c on c.id = b.category_id
  left join lateral (
    select sum(t.amount) as spent
    from transactions t
    where t.household_id = b.household_id
      and t.category_id = b.category_id
      and t.kind = 'expense'
      and t.occurred_on >= date_trunc('month', current_date)::date
  ) s on true;

-- Tiempo real: cuando alguien registra algo en un teléfono, los demás se actualizan
-- solos. Supabase Realtime respeta RLS, así que cada hogar solo recibe lo suyo.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table transactions, accounts, cards, members, alerts, reminders, receipts;
  end if;
end $$;
