-- =====================================================================
-- 0010 · Reiniciar la aplicación (empezar de cero)
-- Borra TODOS los datos de dinero del hogar: cuentas, tarjetas, movimientos,
-- estados de cuenta, préstamos, presupuestos, recordatorios, avisos, recibos,
-- bancos y tipos de cambio. Las categorías vuelven a las de fábrica.
-- Se conservan el hogar, las personas, los correos vinculados y el código
-- de invitación, para que nadie tenga que volver a unirse.
-- Solo la persona que creó el hogar (👑) puede hacerlo, y debe mandar la
-- palabra 'BORRAR'. La app además pide huella y exige estar en línea.
-- Las fotos de recibos las borra la app antes (Storage no se borra con SQL).
-- =====================================================================

create or replace function reset_household(p_household uuid, p_confirm text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  admin_member uuid;
  out jsonb;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if p_confirm is distinct from 'BORRAR' then raise exception 'Falta la confirmación'; end if;
  if not is_household_user(p_household) then raise exception 'No perteneces a este hogar'; end if;

  select coalesce(h.founder_member_id,
                  (select m.id from members m where m.household_id = h.id order by m.created_at limit 1))
    into admin_member
    from households h where h.id = p_household;
  if not exists (select 1 from member_users mu where mu.member_id = admin_member and mu.user_id = auth.uid()) then
    raise exception 'Solo quien creó el hogar puede reiniciar la aplicación';
  end if;

  select jsonb_build_object(
    'cuentas',      (select count(*) from accounts     where household_id = p_household),
    'movimientos',  (select count(*) from transactions where household_id = p_household),
    'recibos',      (select count(*) from receipts     where household_id = p_household)
  ) into out;

  -- Orden: primero lo que apunta a otras tablas.
  delete from alerts        where household_id = p_household;
  delete from reminders     where household_id = p_household;
  delete from budgets       where household_id = p_household;
  delete from receipt_items where household_id = p_household;
  delete from receipts      where household_id = p_household;
  delete from transactions  where household_id = p_household;
  delete from statements    where household_id = p_household;
  delete from loan_charges  where household_id = p_household;
  delete from loans         where household_id = p_household;
  delete from cards         where household_id = p_household;
  delete from accounts      where household_id = p_household;
  delete from banks         where household_id = p_household;
  delete from fx_rates      where household_id = p_household;
  delete from categories    where household_id = p_household;
  perform seed_categories(p_household);

  return out;
end $$;

revoke all on function reset_household(uuid, text) from public, anon;
grant execute on function reset_household(uuid, text) to authenticated;
