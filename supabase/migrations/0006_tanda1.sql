-- Tanda 1 de mejoras del playtest.
--  * Minutos en los recordatorios (antes solo hora en punto).
--  * Bancos propios de cada hogar: se agregan a mano y quedan guardados para el futuro.
-- Es seguro ejecutarlo más de una vez.

-- ---------------------------------------------------------------------------
-- Recordatorios: minuto exacto
-- ---------------------------------------------------------------------------
alter table reminders add column if not exists remind_minute smallint not null default 0;
do $$ begin
  alter table reminders add constraint reminders_minute_ok check (remind_minute between 0 and 59);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Bancos del hogar
-- ---------------------------------------------------------------------------
create table if not exists banks (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 60),
  created_at   timestamptz not null default now()
);
create unique index if not exists banks_household_name on banks (household_id, lower(name));

alter table banks enable row level security;
drop policy if exists banks_rw on banks;
create policy banks_rw on banks for all
  using (is_household_user(household_id))
  with check (is_household_user(household_id));

-- Los bancos que ya se usaron en cuentas pasan a la lista del hogar.
insert into banks (household_id, name)
select distinct household_id, trim(bank) from accounts
where bank is not null and trim(bank) <> ''
on conflict do nothing;

-- Permisos explícitos (igual que 0005) para las tablas nuevas.
grant select, insert, update, delete on banks to authenticated;
revoke all on banks from anon;
