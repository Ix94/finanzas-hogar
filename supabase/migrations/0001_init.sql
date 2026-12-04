-- =====================================================================
-- Finanzas Hogar — esquema inicial
-- Hogares, personas, accesos, cuentas, tarjetas (titular/adicional),
-- movimientos, estados de cuenta, alertas y Row Level Security.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type household_role   as enum ('owner', 'admin', 'member');
create type account_kind     as enum ('debit', 'credit', 'cash', 'savings', 'loan');
create type card_role        as enum ('titular', 'adicional');
create type card_network     as enum ('visa', 'mastercard', 'amex', 'carnet', 'other');
create type transaction_kind as enum (
  'expense',       -- gasto
  'income',        -- ingreso
  'transfer',      -- entre cuentas propias (débito/efectivo)
  'card_payment',  -- pago a tarjeta de crédito (desde débito o desde OTRA tarjeta)
  'cash_advance',  -- disposición de efectivo de una tarjeta de crédito
  'fee',           -- comisión
  'interest',      -- intereses
  'refund'         -- devolución / bonificación
);
create type alert_severity as enum ('info', 'warning', 'danger');

-- ---------------------------------------------------------------------
-- Hogar y acceso
-- ---------------------------------------------------------------------
create table households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  currency    char(3) not null default 'MXN',
  invite_code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  created_at  timestamptz not null default now()
);

-- Logins (auth.users) que pueden ver y capturar en el hogar.
create table household_users (
  household_id uuid not null references households(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         household_role not null default 'member',
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index on household_users (user_id);

-- Personas de la casa. Pueden no tener login propio.
create table members (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) > 0),
  color        text not null default '#4f46e5',
  avatar_path  text,                      -- ruta en Storage
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (household_id, id)
);

-- Qué login puede actuar como qué persona (muchos a muchos):
--  * un correo compartido por dos personas => 1 user_id, 2 member_id
--  * una persona que luego crea su propio correo => 2 user_id, 1 member_id
create table member_users (
  member_id    uuid not null references members(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references households(id) on delete cascade,
  is_default   boolean not null default false,  -- perfil que se abre por defecto
  primary key (member_id, user_id),
  foreign key (household_id, member_id) references members(household_id, id) on delete cascade
);
create index on member_users (user_id);

-- ---------------------------------------------------------------------
-- Cuentas y tarjetas
-- ---------------------------------------------------------------------
create table accounts (
  id                   uuid primary key default gen_random_uuid(),
  household_id         uuid not null references households(id) on delete cascade,
  kind                 account_kind not null,
  name                 text not null check (length(trim(name)) > 0),  -- "BBVA Azul", "Nómina Santander"
  bank                 text,
  owner_member_id      uuid,                       -- titular de la cuenta / línea de crédito
  currency             char(3) not null default 'MXN',
  -- Saldo inicial. Débito/efectivo/ahorro: dinero disponible.
  -- Crédito/préstamo: DEUDA inicial en positivo.
  opening_balance      numeric(14,2) not null default 0,
  opening_date         date not null default current_date,
  -- Solo crédito:
  credit_limit         numeric(14,2) check (credit_limit is null or credit_limit >= 0),
  statement_day        smallint check (statement_day between 1 and 31),     -- día de corte
  payment_due_days     smallint check (payment_due_days between 1 and 60),  -- días del corte a la fecha límite
  annual_interest_rate numeric(6,3) check (annual_interest_rate is null or annual_interest_rate >= 0), -- % anual
  color                text,
  archived             boolean not null default false,
  created_at           timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, owner_member_id) references members(household_id, id),
  constraint credit_fields check (
    kind = 'credit' or (credit_limit is null and statement_day is null and payment_due_days is null)
  )
);

-- Plásticos (físicos o digitales). Varias tarjetas pueden apuntar a la misma cuenta:
-- la titular y sus adicionales comparten el límite de la línea de crédito.
create table cards (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references households(id) on delete cascade,
  account_id       uuid not null,
  holder_member_id uuid not null,               -- quien trae el plástico
  role             card_role not null default 'titular',
  network          card_network not null default 'other',
  last4            char(4) check (last4 ~ '^[0-9]{4}$'),  -- NUNCA el número completo
  nickname         text,
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, account_id)       references accounts(household_id, id) on delete cascade,
  foreign key (household_id, holder_member_id) references members(household_id, id)
);
create index on cards (account_id);

-- ---------------------------------------------------------------------
-- Categorías
-- ---------------------------------------------------------------------
create table categories (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name         text not null,
  icon         text,
  is_income    boolean not null default false,
  archived     boolean not null default false,
  unique (household_id, id),
  unique (household_id, name)
);

-- ---------------------------------------------------------------------
-- Movimientos
-- ---------------------------------------------------------------------
create table transactions (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references households(id) on delete cascade,
  kind             transaction_kind not null,
  amount           numeric(14,2) not null check (amount > 0),
  occurred_on      date not null default current_date,
  account_id       uuid not null,              -- origen
  card_id          uuid,                       -- plástico usado (opcional)
  to_account_id    uuid,                       -- destino (transfer, card_payment, cash_advance)
  member_id        uuid,                       -- quién gastó / recibió
  category_id      uuid,
  description      text,
  is_shared        boolean not null default true,   -- gasto de la casa vs. personal
  installments     smallint not null default 1 check (installments between 1 and 60), -- MSI
  receipt_path     text,                       -- foto en Storage: <household_id>/<uuid>.webp
  related_tx_id    uuid references transactions(id) on delete set null, -- p.ej. comisión ligada a un pago
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (household_id, account_id)    references accounts(household_id, id),
  foreign key (household_id, to_account_id) references accounts(household_id, id),
  foreign key (household_id, card_id)       references cards(household_id, id),
  foreign key (household_id, member_id)     references members(household_id, id),
  foreign key (household_id, category_id)   references categories(household_id, id),
  constraint destination_rules check (
    case
      when kind in ('transfer', 'card_payment', 'cash_advance')
        then to_account_id is not null and to_account_id <> account_id
      else to_account_id is null
    end
  )
);
create index on transactions (household_id, occurred_on desc);
create index on transactions (account_id, occurred_on);
create index on transactions (to_account_id) where to_account_id is not null;

-- Reglas que dependen del tipo de cuenta (no se pueden expresar con CHECK).
create function check_transaction_accounts() returns trigger
language plpgsql as $$
declare
  src_kind account_kind;
  dst_kind account_kind;
  card_acc uuid;
begin
  select kind into src_kind from accounts where id = new.account_id;
  if new.to_account_id is not null then
    select kind into dst_kind from accounts where id = new.to_account_id;
  end if;

  if new.kind = 'card_payment' and dst_kind not in ('credit', 'loan') then
    raise exception 'Un pago de tarjeta debe ir a una cuenta de crédito o préstamo';
  end if;
  if new.kind = 'cash_advance' and src_kind <> 'credit' then
    raise exception 'Una disposición de efectivo debe salir de una tarjeta de crédito';
  end if;
  if new.card_id is not null then
    select account_id into card_acc from cards where id = new.card_id;
    if card_acc <> new.account_id then
      raise exception 'La tarjeta no pertenece a la cuenta de origen';
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

create trigger transactions_check_accounts
  before insert or update on transactions
  for each row execute function check_transaction_accounts();

-- ---------------------------------------------------------------------
-- Estados de cuenta (capturados o tomados de la foto)
-- ---------------------------------------------------------------------
create table statements (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null references households(id) on delete cascade,
  account_id          uuid not null,
  cut_date            date not null,
  due_date            date not null check (due_date >= cut_date),
  statement_balance   numeric(14,2) not null check (statement_balance >= 0),
  minimum_payment     numeric(14,2) check (minimum_payment >= 0),
  no_interest_payment numeric(14,2) check (no_interest_payment >= 0), -- pago para no generar intereses
  document_path       text,
  created_at          timestamptz not null default now(),
  unique (account_id, cut_date),
  foreign key (household_id, account_id) references accounts(household_id, id) on delete cascade
);

-- ---------------------------------------------------------------------
-- Alertas y suscripciones push
-- ---------------------------------------------------------------------
create table alerts (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  account_id   uuid references accounts(id) on delete cascade,
  type         text not null,              -- due_soon, overdue, utilization, rollover, ...
  severity     alert_severity not null default 'info',
  title        text not null,
  body         text not null,
  dedupe_key   text not null,              -- evita repetir la misma alerta
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  unique (household_id, dedupe_key)
);

create table push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- Funciones de seguridad y de alta
-- =====================================================================

-- ¿El login actual pertenece al hogar? SECURITY DEFINER evita recursión de RLS.
create function is_household_user(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from household_users where household_id = hid and user_id = auth.uid()
  );
$$;

create function is_household_admin(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from household_users
    where household_id = hid and user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

-- Categorías iniciales en español.
create function seed_categories(hid uuid) returns void
language sql security definer set search_path = public as $$
  insert into categories (household_id, name, icon, is_income) values
    (hid, 'Súper y despensa', '🛒', false),
    (hid, 'Comida fuera',     '🍽️', false),
    (hid, 'Transporte',       '🚗', false),
    (hid, 'Gasolina',         '⛽', false),
    (hid, 'Servicios (luz, agua, gas, internet)', '💡', false),
    (hid, 'Renta / hipoteca', '🏠', false),
    (hid, 'Salud',            '🩺', false),
    (hid, 'Educación',        '🎓', false),
    (hid, 'Ropa',             '👕', false),
    (hid, 'Entretenimiento',  '🎬', false),
    (hid, 'Suscripciones',    '📺', false),
    (hid, 'Mascotas',         '🐾', false),
    (hid, 'Otros',            '📦', false),
    (hid, 'Sueldo',           '💼', true),
    (hid, 'Otros ingresos',   '💰', true)
  on conflict do nothing;
$$;

-- Crea un hogar con el login actual como dueño y su primera persona.
create function create_household(p_name text, p_member_name text, p_currency char(3) default 'MXN')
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
  perform seed_categories(hid);
  return hid;
end $$;

-- Unirse con el código de invitación. Si p_member_id viene, el login se vincula a
-- una persona existente (p.ej. "Juan" que antes usaba el correo de María);
-- si viene p_member_name, se crea una persona nueva; si no viene ninguno, solo se
-- da acceso y la app pregunta después "¿quién eres?".
create function join_household(p_code text, p_member_name text default null, p_member_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  hid uuid;
  mid uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select id into hid from households where invite_code = upper(trim(p_code));
  if hid is null then raise exception 'Código de invitación inválido'; end if;

  insert into household_users (household_id, user_id) values (hid, auth.uid())
    on conflict do nothing;

  if p_member_id is not null then
    select id into mid from members where id = p_member_id and household_id = hid;
    if mid is null then raise exception 'Esa persona no pertenece al hogar'; end if;
  elsif nullif(trim(p_member_name), '') is not null then
    insert into members (household_id, display_name)
      values (hid, trim(p_member_name))
      returning id into mid;
  else
    return hid;
  end if;

  insert into member_users (member_id, user_id, household_id, is_default)
    values (mid, auth.uid(), hid, true)
    on conflict do nothing;
  return hid;
end $$;

-- Vincular otra persona al login actual (dos personas, un mismo correo).
create function link_member_to_me(p_member_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  hid uuid;
begin
  select household_id into hid from members where id = p_member_id;
  if hid is null or not is_household_user(hid) then
    raise exception 'Sin permiso';
  end if;
  insert into member_users (member_id, user_id, household_id)
    values (p_member_id, auth.uid(), hid) on conflict do nothing;
end $$;

-- Regenera el código de invitación (si se filtró).
create function rotate_invite_code(hid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  code text;
begin
  if not is_household_admin(hid) then raise exception 'Sin permiso'; end if;
  update households set invite_code = upper(substr(md5(gen_random_uuid()::text), 1, 8))
    where id = hid returning invite_code into code;
  return code;
end $$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table households         enable row level security;
alter table household_users    enable row level security;
alter table members            enable row level security;
alter table member_users       enable row level security;
alter table accounts           enable row level security;
alter table cards              enable row level security;
alter table categories         enable row level security;
alter table transactions       enable row level security;
alter table statements         enable row level security;
alter table alerts             enable row level security;
alter table push_subscriptions enable row level security;

-- Hogares: se crean con create_household(); aquí solo lectura y edición por admins.
create policy households_select on households for select using (is_household_user(id));
create policy households_update on households for update using (is_household_admin(id));
create policy households_delete on households for delete
  using (exists (select 1 from household_users
                 where household_users.household_id = households.id
                   and user_id = auth.uid() and role = 'owner'));

create policy household_users_select on household_users for select using (is_household_user(household_id));
create policy household_users_admin  on household_users for update using (is_household_admin(household_id));
-- Un admin puede sacar a alguien; cualquiera puede salirse a sí mismo.
create policy household_users_delete on household_users for delete
  using (is_household_admin(household_id) or user_id = auth.uid());

create policy member_users_select on member_users for select using (is_household_user(household_id));
create policy member_users_update on member_users for update using (user_id = auth.uid());
create policy member_users_delete on member_users for delete
  using (user_id = auth.uid() or is_household_admin(household_id));

-- Tablas de datos del hogar: cualquier login del hogar lee y escribe.
do $$
declare t text;
begin
  foreach t in array array['members', 'accounts', 'cards', 'categories', 'transactions', 'statements', 'alerts']
  loop
    execute format(
      'create policy %1$s_rw on %1$I for all
         using (is_household_user(household_id))
         with check (is_household_user(household_id))', t);
  end loop;
end $$;

create policy push_own on push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =====================================================================
-- Vistas de cálculo (security_invoker => respetan RLS del usuario)
-- =====================================================================

-- Cada movimiento expresado como efecto en "dinero de la cuenta":
-- positivo = entra dinero / baja la deuda; negativo = sale dinero / sube la deuda.
create view ledger_lines with (security_invoker = true) as
  select t.id as transaction_id, t.household_id, t.account_id, t.occurred_on, t.kind,
         case when t.kind in ('income', 'refund') then t.amount else -t.amount end as delta
  from transactions t
  union all
  select t.id, t.household_id, t.to_account_id, t.occurred_on, t.kind, t.amount
  from transactions t
  where t.to_account_id is not null;

create view account_balances with (security_invoker = true) as
  select a.id as account_id, a.household_id, a.kind, a.name, a.bank, a.owner_member_id,
         a.credit_limit,
         -- Para débito: dinero disponible. Para crédito/préstamo: deuda (positivo = se debe).
         case when a.kind in ('credit', 'loan')
              then a.opening_balance - coalesce(sum(l.delta), 0)
              else a.opening_balance + coalesce(sum(l.delta), 0)
         end as balance
  from accounts a
  left join ledger_lines l on l.account_id = a.id and l.occurred_on >= a.opening_date
  where not a.archived
  group by a.id;

-- Próxima fecha de corte (>= hoy) para un día de corte dado.
create function next_cut_date(p_day smallint, p_ref date default current_date) returns date
language sql immutable as $$
  with m as (
    select d::date as month_start
    from generate_series(date_trunc('month', p_ref), date_trunc('month', p_ref) + interval '1 month', interval '1 month') d
  )
  select min(least(month_start + (p_day - 1), (month_start + interval '1 month - 1 day')::date))
  from m
  where least(month_start + (p_day - 1), (month_start + interval '1 month - 1 day')::date) >= p_ref;
$$;

-- Último corte (< hoy) — define el periodo cuyo pago está por vencer.
create function last_cut_date(p_day smallint, p_ref date default current_date) returns date
language sql immutable as $$
  with m as (
    select d::date as month_start
    from generate_series(date_trunc('month', p_ref) - interval '1 month', date_trunc('month', p_ref), interval '1 month') d
  )
  select max(least(month_start + (p_day - 1), (month_start + interval '1 month - 1 day')::date))
  from m
  where least(month_start + (p_day - 1), (month_start + interval '1 month - 1 day')::date) < p_ref;
$$;

-- Panorama de deuda por tarjeta de crédito.
create view debt_overview with (security_invoker = true) as
  select b.account_id, b.household_id, b.name, b.bank, b.owner_member_id,
         b.balance as debt,
         b.credit_limit,
         greatest(b.credit_limit - b.balance, 0) as available,
         case when b.credit_limit > 0 then round(b.balance / b.credit_limit * 100, 1) end as utilization_pct,
         last_cut_date(a.statement_day)                         as last_cut,
         last_cut_date(a.statement_day) + a.payment_due_days::int as due_date,
         next_cut_date(a.statement_day)                         as next_cut,
         a.annual_interest_rate,
         (select count(*) from cards c where c.account_id = a.id and c.role = 'adicional' and not c.archived) as additional_cards
  from account_balances b
  join accounts a on a.id = b.account_id
  where b.kind = 'credit';

-- Pagos de tarjeta hechos con OTRA tarjeta de crédito ("deuda rodada" / "bicicleta").
create view debt_rollovers with (security_invoker = true) as
  select t.id as transaction_id, t.household_id, t.occurred_on, t.amount,
         t.account_id as from_account_id, src.name as from_account, src.bank as from_bank,
         t.to_account_id,                  dst.name as to_account,   dst.bank as to_bank,
         (select coalesce(sum(f.amount), 0) from transactions f
           where f.related_tx_id = t.id and f.kind in ('fee', 'interest')) as fees
  from transactions t
  join accounts src on src.id = t.account_id
  join accounts dst on dst.id = t.to_account_id
  where t.kind in ('card_payment', 'cash_advance')
    and src.kind = 'credit'
    and dst.kind in ('credit', 'loan');

-- Posibles duplicados: mismo hogar, cuenta, monto y fecha, capturados por logins distintos
-- (o por el mismo login con menos de 10 minutos de diferencia).
create view possible_duplicates with (security_invoker = true) as
  select a.id as transaction_id, b.id as duplicate_of, a.household_id, a.amount, a.occurred_on
  from transactions a
  join transactions b
    on b.household_id = a.household_id
   and b.account_id   = a.account_id
   and b.kind         = a.kind
   and b.amount       = a.amount
   and b.occurred_on  = a.occurred_on
   and b.created_at   < a.created_at
  where a.created_by is distinct from b.created_by
     or a.created_at - b.created_at < interval '10 minutes';

-- Gasto mensual por persona, tarjeta y categoría (alimenta gráficos).
create view monthly_spending with (security_invoker = true) as
  select t.household_id,
         date_trunc('month', t.occurred_on)::date as month,
         t.member_id, t.card_id, c.role as card_role, t.account_id, a.kind as account_kind,
         t.category_id, sum(t.amount) as total
  from transactions t
  join accounts a on a.id = t.account_id
  left join cards c on c.id = t.card_id
  where t.kind in ('expense', 'fee', 'interest')
  group by 1, 2, 3, 4, 5, 6, 7, 8;

-- =====================================================================
-- Storage: bucket privado para tickets y estados de cuenta.
-- Ruta obligatoria: <household_id>/<archivo>
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880,
        array['image/webp', 'image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

-- Convierte la primera carpeta de la ruta a uuid sin lanzar error si no lo es.
create function storage_path_household_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return is_household_user(split_part(p_name, '/', 1)::uuid);
exception when invalid_text_representation then
  return false;
end $$;

create policy receipts_rw on storage.objects for all
  using      (bucket_id = 'receipts' and storage_path_household_ok(name))
  with check (bucket_id = 'receipts' and storage_path_household_ok(name));

-- Funciones internas: no se exponen por la API.
revoke execute on function seed_categories(uuid) from public, anon, authenticated;
