# Finanzas Hogar 🏠💳

Control financiero **compartido entre familias**: cada miembro registra sus gastos, la casa ve
todo junto. Maneja varias tarjetas de crédito y débito, distingue **titular** y **adicional**,
detecta cuando **pagas una tarjeta con otra** (deuda rodada), muestra niveles de
endeudamiento y genera **alertas para no caer en mora**.

100% gratis: **Supabase** (base de datos, login, fotos) + **Next.js PWA** (se instala en el teléfono).

📄 Plan completo: [`docs/PLAN.md`](docs/PLAN.md)

## Estado

| Pieza | Estado |
|---|---|
| Plan de producto y roadmap | ✅ |
| Esquema de base de datos + seguridad (RLS) | ✅ probado en Postgres 16 |
| Saldos, deuda, % de uso, deuda rodada, duplicados | ✅ vistas SQL |
| Alertas: vence pronto, vencido, uso alto, deuda rodada | ✅ `generate_alerts()` |
| Bucket privado para fotos de tickets | ✅ |
| App web (Next.js) | ⏳ Fase 1 |

## Estructura

```
docs/PLAN.md                        Plan de producto, arquitectura y roadmap
supabase/migrations/0001_init.sql   Tablas, funciones, RLS, vistas, Storage
supabase/migrations/0002_alerts.sql Alertas anti-mora
.github/workflows/                  Keep-alive para Supabase gratis
```

## Puesta en marcha

### 1. Crear el proyecto en Supabase (gratis)
1. Entra a <https://supabase.com> → **New project**. Elige la región más cercana.
2. Guarda la contraseña de la base de datos en un lugar seguro.

### 2. Aplicar las migraciones
Opción fácil: **SQL Editor** → pega y ejecuta `0001_init.sql`, luego `0002_alerts.sql`.

Opción CLI:
```bash
npx supabase login
npx supabase link --project-ref TU_PROJECT_REF
npx supabase db push
```

### 3. Programar las alertas diarias
**Database → Extensions** → activa `pg_cron`. Luego en el SQL Editor:
```sql
-- 8:00 a.m. hora de Ciudad de México (14:00 UTC); ajusta a tu zona
select cron.schedule('alertas-diarias', '0 14 * * *', 'select public.generate_alerts()');
```

### 4. Configurar el login
**Authentication → Providers**: deja activo *Email* (enlace mágico). Opcional: *Google*.
En **URL Configuration** agrega `http://localhost:3000` y, después, tu dominio de Vercel.

### 5. Secrets del keep-alive en GitHub
Repositorio → **Settings → Secrets and variables → Actions**:
- `SUPABASE_URL` = `https://TU-PROYECTO.supabase.co`
- `SUPABASE_ANON_KEY` = la *anon public key*

### 6. App web (Fase 1)
Se generará con Next.js + Tailwind + shadcn/ui + Recharts y se desplegará gratis en Vercel.
Copia `.env.example` a `.env.local` con tus llaves.

## Cómo funcionan las identidades

- **Login ≠ persona.** Un correo puede manejar varias personas (teléfono compartido) y una
  persona puede tener varios correos (cuando después crea el suyo). Ver `docs/PLAN.md §3`.
- Invitar a alguien: comparte el **código de invitación** del hogar; la otra persona lo
  captura en la app (`join_household`).

## Seguridad

- Row Level Security en todas las tablas: solo los logins del hogar ven sus datos.
- Solo se guardan los **últimos 4 dígitos** de cada tarjeta. Nunca números completos, CVV ni
  claves bancarias.
- La `service_role key` de Supabase **nunca** va en la app ni en el repositorio.

## Créditos e inspiración
[Spliit](https://github.com/spliit-app/spliit) (MIT) ·
[ezBookkeeping](https://github.com/mayswind/ezbookkeeping) (MIT) ·
conceptos de [Firefly III](https://github.com/firefly-iii/firefly-iii) (AGPL, sin reutilizar código).
