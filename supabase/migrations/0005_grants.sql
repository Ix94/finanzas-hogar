-- Permisos explícitos para la API de datos.
-- Los proyectos nuevos de Supabase pueden crearse SIN dar acceso automático a las tablas
-- nuevas. Esto los da de forma explícita; la seguridad real la sigue dando RLS
-- (cada tabla solo muestra los datos del hogar del usuario).
-- Es seguro ejecutarlo más de una vez.

grant usage on schema public to anon, authenticated;

-- Solo usuarios con sesión iniciada leen y escriben datos (tablas y vistas).
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- Las funciones de la app (crear hogar, unirse, etc.) para usuarios con sesión.
grant execute on all functions in schema public to authenticated;
-- Funciones internas: se mantienen sin acceso directo desde la app.
revoke execute on function public.seed_categories(uuid)   from public, anon, authenticated;
revoke execute on function public.seed_item_groups(uuid)  from public, anon, authenticated;
revoke execute on function public.generate_alerts()       from public, anon, authenticated;
