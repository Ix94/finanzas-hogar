-- =====================================================================
-- Finanzas Hogar — facturas y tickets con detalle por artículo
-- Origen: foto de ticket (IA), XML CFDI del SAT, PDF o captura manual.
-- =====================================================================

create type receipt_source as enum ('photo', 'cfdi_xml', 'pdf', 'manual');
create type receipt_status as enum ('pending', 'processing', 'needs_review', 'confirmed', 'failed');

-- Grupos de artículos para el análisis ("¿en qué se fue el dinero del súper?").
create table item_groups (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  icon         text,
  is_essential boolean not null default true,   -- necesario vs. gusto/antojo
  unique (household_id, id),
  unique (household_id, name)
);

create table receipts (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references households(id) on delete cascade,
  transaction_id uuid references transactions(id) on delete set null, -- movimiento que pagó esta compra
  source         receipt_source not null,
  status         receipt_status not null default 'pending',
  merchant_name  text,
  merchant_tax_id text,                    -- RFC / NIT / RUC del comercio
  issued_on      date,
  subtotal       numeric(14,2),
  tax            numeric(14,2),
  discount       numeric(14,2),
  total          numeric(14,2) check (total is null or total >= 0),
  currency       char(3) not null default 'MXN',
  payment_hint   text,                     -- "VISA ••1111", "efectivo"… según el ticket
  fiscal_uuid    text,                     -- UUID del CFDI (folio fiscal); evita duplicados
  file_path      text,                     -- foto/XML/PDF en Storage: <household_id>/...
  extraction     jsonb,                    -- respuesta cruda de la IA o del XML, para auditoría
  error          text,
  created_by     uuid references auth.users(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  confirmed_at   timestamptz,
  unique (household_id, id),
  unique (household_id, fiscal_uuid)
);
create index on receipts (household_id, issued_on desc);
create index on receipts (household_id, status);

create table receipt_items (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id) on delete cascade,
  receipt_id      uuid not null,
  line_no         smallint not null,
  description     text not null,           -- tal como viene en el ticket: "LECHE LALA ENT 1L"
  normalized_name text,                    -- "Leche entera 1 L" (para comparar precios)
  brand           text,
  quantity        numeric(12,3) not null default 1,
  unit            text,                    -- pza, kg, l
  unit_price      numeric(14,4),
  amount          numeric(14,2) not null,  -- importe de la línea (negativo si es descuento)
  item_group_id   uuid,
  category_id     uuid,                    -- categoría general del hogar (Súper, Farmacia…)
  member_id       uuid,                    -- para quién fue (opcional)
  unique (receipt_id, line_no),
  foreign key (household_id, receipt_id)    references receipts(household_id, id) on delete cascade,
  foreign key (household_id, item_group_id) references item_groups(household_id, id),
  foreign key (household_id, category_id)   references categories(household_id, id),
  foreign key (household_id, member_id)     references members(household_id, id)
);
create index on receipt_items (household_id, normalized_name);

alter table item_groups   enable row level security;
alter table receipts      enable row level security;
alter table receipt_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['item_groups', 'receipts', 'receipt_items']
  loop
    execute format(
      'create policy %1$s_rw on %1$I for all
         using (is_household_user(household_id))
         with check (is_household_user(household_id))', t);
  end loop;
end $$;

-- Grupos iniciales, pensados para súper y farmacia.
create function seed_item_groups(hid uuid) returns void
language sql security definer set search_path = public as $$
  insert into item_groups (household_id, name, icon, is_essential) values
    (hid, 'Frutas y verduras', '🥦', true),
    (hid, 'Carnes y pescado',  '🥩', true),
    (hid, 'Lácteos y huevo',   '🥛', true),
    (hid, 'Abarrotes',         '🥫', true),
    (hid, 'Panadería y tortilla', '🍞', true),
    (hid, 'Limpieza del hogar','🧽', true),
    (hid, 'Higiene personal',  '🧴', true),
    (hid, 'Bebé',              '🍼', true),
    (hid, 'Mascotas',          '🐾', true),
    (hid, 'Farmacia',          '💊', true),
    (hid, 'Bebidas',           '🥤', false),
    (hid, 'Botanas y dulces',  '🍫', false),
    (hid, 'Alcohol',           '🍺', false),
    (hid, 'Comida preparada',  '🍱', false),
    (hid, 'Hogar y otros',     '🏠', false)
  on conflict do nothing;
$$;
revoke execute on function seed_item_groups(uuid) from public, anon, authenticated;

-- Hogares nuevos reciben los grupos automáticamente; los existentes, ahora.
create function households_seed_item_groups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform seed_item_groups(new.id);
  return new;
end $$;
create trigger households_item_groups after insert on households
  for each row execute function households_seed_item_groups();
select seed_item_groups(id) from households;

-- ---------------------------------------------------------------------
-- Vistas de análisis
-- ---------------------------------------------------------------------

-- Gasto mensual por grupo de artículo (solo tickets confirmados).
create view item_spending_monthly with (security_invoker = true) as
  select i.household_id,
         date_trunc('month', r.issued_on)::date as month,
         i.item_group_id, g.name as item_group, g.is_essential,
         r.merchant_name,
         sum(i.amount) as total,
         count(*)      as items
  from receipt_items i
  join receipts r on r.id = i.receipt_id
  left join item_groups g on g.id = i.item_group_id
  where r.status = 'confirmed'
  group by 1, 2, 3, 4, 5, 6;

-- Historial de precio unitario por producto y tienda (detecta aumentos).
create view price_history with (security_invoker = true) as
  select i.household_id, i.normalized_name, r.merchant_name, r.issued_on,
         coalesce(i.unit_price, i.amount / nullif(i.quantity, 0)) as unit_price, i.unit
  from receipt_items i
  join receipts r on r.id = i.receipt_id
  where r.status = 'confirmed' and i.normalized_name is not null and i.amount > 0;

-- Para cada ticket sin movimiento, los movimientos que probablemente lo pagaron:
-- mismo monto (±1) y fecha a 3 días o menos.
create view receipt_match_candidates with (security_invoker = true) as
  select r.id as receipt_id, t.id as transaction_id, r.household_id,
         abs(t.amount - r.total) as amount_diff,
         abs(t.occurred_on - r.issued_on) as days_diff
  from receipts r
  join transactions t
    on t.household_id = r.household_id
   and t.kind = 'expense'
   and abs(t.amount - r.total) <= 1
   and abs(t.occurred_on - r.issued_on) <= 3
  where r.transaction_id is null
    and r.total is not null
    and not exists (select 1 from receipts r2 where r2.transaction_id = t.id);
