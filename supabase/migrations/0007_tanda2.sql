-- Tanda 2 de mejoras del playtest.
--  * Fechas exactas de corte y pago por mes (opcionales) que mandan sobre la regla
--    "día de corte + N días".
--  * Quién fundó el hogar (su perfil puede editar todo).
--  * Cada persona edita o borra solo sus movimientos, salvo el administrador del hogar.
-- Es seguro ejecutarlo más de una vez.

-- ---------------------------------------------------------------------------
-- 1) Fechas exactas: un "estado de cuenta" puede guardar solo las fechas.
-- ---------------------------------------------------------------------------
alter table statements alter column statement_balance drop not null;

-- Corte, fecha límite y próximo corte de una tarjeta. Si hay fechas exactas capturadas
-- (tabla statements) para el periodo actual, mandan; si no, se usa la regla.
create or replace function account_cycle(p_account uuid, p_ref date default current_date)
returns table (last_cut date, due_date date, next_cut date)
language sql stable as $$
  with a as (
    select statement_day, payment_due_days,
           last_cut_date(statement_day, p_ref) as rule_last,
           next_cut_date(statement_day, p_ref) as rule_next
    from accounts where id = p_account and statement_day is not null
  ),
  cur as (
    -- Fechas exactas del periodo en curso: el corte capturado más reciente anterior a hoy,
    -- siempre que sea cercano al corte de la regla (no un estado de cuenta de hace meses).
    select s.cut_date, s.due_date
    from statements s, a
    where s.account_id = p_account and s.cut_date < p_ref and s.cut_date > a.rule_last - 20
    order by s.cut_date desc
    limit 1
  ),
  nxt as (
    select min(s.cut_date) as cut_date from statements s where s.account_id = p_account and s.cut_date >= p_ref
  )
  select coalesce(cur.cut_date, a.rule_last),
         coalesce(cur.due_date, a.rule_last + a.payment_due_days::int),
         coalesce(nxt.cut_date, a.rule_next)
  from a
  left join cur on true
  left join nxt on true;
$$;

create or replace view debt_overview with (security_invoker = true) as
  select b.account_id, b.household_id, b.name, b.bank, b.owner_member_id,
         b.balance as debt,
         b.credit_limit,
         greatest(b.credit_limit - b.balance, 0) as available,
         case when b.credit_limit > 0 then round(b.balance / b.credit_limit * 100, 1) end as utilization_pct,
         cy.last_cut,
         cy.due_date,
         cy.next_cut,
         a.annual_interest_rate,
         (select count(*) from cards c where c.account_id = a.id and c.role = 'adicional' and not c.archived) as additional_cards
  from account_balances b
  join accounts a on a.id = b.account_id
  left join lateral account_cycle(a.id) cy on true
  where b.kind = 'credit';

-- ---------------------------------------------------------------------------
-- 2) Fundador del hogar
-- ---------------------------------------------------------------------------
alter table households add column if not exists founder_member_id uuid references members(id) on delete set null;

update households h
set founder_member_id = (select m.id from members m where m.household_id = h.id order by m.created_at limit 1)
where founder_member_id is null;

create or replace function create_household(p_name text, p_member_name text, p_currency char(3) default 'MXN')
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  hid uuid;
  mid uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into households (name, currency) values (p_name, p_currency) returning id into hid;
  insert into household_users (household_id, user_id, role) values (hid, auth.uid(), 'owner');
  insert into members (household_id, display_name) values (hid, p_member_name) returning id into mid;
  insert into member_users (member_id, user_id, household_id, is_default) values (mid, auth.uid(), hid, true);
  update households set founder_member_id = mid where id = hid;
  perform seed_categories(hid);
  return hid;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Movimientos: todos ven y registran; editar o borrar solo lo propio.
--    "Propio" = movimiento de una persona que este login representa.
--    El administrador del hogar (quien lo creó) puede todo.
--    Nota: con un correo compartido el login representa a todos; ahí la app aplica
--    la regla según el perfil activo del teléfono.
-- ---------------------------------------------------------------------------
create or replace function can_modify_transaction(p_household uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_household_admin(p_household)
      or p_member is null
      or exists (select 1 from member_users mu where mu.user_id = auth.uid() and mu.member_id = p_member);
$$;

drop policy if exists transactions_rw     on transactions;
drop policy if exists transactions_select on transactions;
drop policy if exists transactions_insert on transactions;
drop policy if exists transactions_update on transactions;
drop policy if exists transactions_delete on transactions;

create policy transactions_select on transactions for select using (is_household_user(household_id));
create policy transactions_insert on transactions for insert with check (is_household_user(household_id));
create policy transactions_update on transactions for update
  using (is_household_user(household_id) and can_modify_transaction(household_id, member_id))
  with check (is_household_user(household_id) and can_modify_transaction(household_id, member_id));
create policy transactions_delete on transactions for delete
  using (is_household_user(household_id) and can_modify_transaction(household_id, member_id));

grant execute on function account_cycle(uuid, date) to authenticated;
grant execute on function can_modify_transaction(uuid, uuid) to authenticated;
