# Finanzas Hogar 🏠💳

Control financiero **compartido entre familias**: cada miembro registra sus gastos, la casa ve
todo junto. Maneja varias tarjetas de crédito y débito, distingue **titular** y **adicional**,
detecta cuando **pagas una tarjeta con otra** (deuda rodada), muestra niveles de
endeudamiento y genera **alertas para no caer en mora**.

100% gratis: **Supabase** (base de datos, login, fotos) + **Expo / React Native**
(un solo código para Android, iPhone y web).

📄 Plan completo: [`docs/PLAN.md`](docs/PLAN.md) · 🤖 [Android (APK)](docs/ANDROID.md) · 🍎 [iPhone](docs/IOS.md) · 🧾 [Facturas y tickets](docs/FACTURAS.md)

## Estado

| Pieza | Estado |
|---|---|
| Plan de producto y roadmap | ✅ |
| Esquema de base de datos + seguridad (RLS) | ✅ probado en Postgres 16 |
| Saldos, deuda, % de uso, deuda rodada, duplicados | ✅ vistas SQL |
| Alertas: vence pronto, vencido, uso alto, deuda rodada | ✅ `generate_alerts()` |
| Bucket privado para fotos de tickets | ✅ |
| Tickets y facturas por artículo (tablas, análisis, conciliación) | ✅ base de datos · ⏳ app e IA |
| App móvil (Expo): login, hogar, perfiles, tarjetas, registro rápido, resumen, fotos | ✅ |
| **Asistente**: recordatorios compartidos, alarmas y notificaciones con permisos, tiempo real entre teléfonos | ✅ ver [docs/ASISTENTE.md](docs/ASISTENTE.md) |
| **Análisis**: salud financiera 0–100, qué hacer ahora, 6 meses, presupuestos, plan de deudas | ✅ |
| APK de Android compilado en GitHub Actions | ✅ workflow listo |
| iPhone | 🟡 web en pantalla de inicio ya · nativa en Etapa 2 |

## Estructura

```
docs/PLAN.md                        Plan de producto, arquitectura y roadmap
docs/ANDROID.md · docs/IOS.md       Cómo instalar en cada plataforma
docs/ASISTENTE.md                   Alarmas, correo compartido, análisis
mobile/                             App Expo (React Native + TypeScript)
  app/                              Pantallas (Expo Router)
  lib/                              Supabase, sesión, formato, fotos
supabase/migrations/0001_init.sql   Tablas, funciones, RLS, vistas, Storage
supabase/migrations/0002_alerts.sql Alertas anti-mora
supabase/migrations/0003_receipts.sql Tickets/facturas con detalle por artículo
supabase/migrations/0004_assistant.sql Recordatorios, presupuestos, flujo mensual, tiempo real
supabase/migrations/0005_grants.sql   Permisos explícitos de la API (proyectos nuevos)
supabase/migrations/0006_tanda1.sql   Minutos en recordatorios y bancos del hogar
supabase/migrations/0007_tanda2.sql   Fechas exactas de corte, administrador y permisos por persona
supabase/migrations/0008_monedas.sql  Varias monedas (tarjetas bimoneda, tipo de cambio), balance general y alertas de presupuesto
supabase/migrations/0009_prestamos.sql Préstamos (cuota nivelada, cargos) y corrección del pago pendiente con saldo inicial
supabase/migrations/0010_reiniciar.sql Reiniciar la aplicación (borra los datos del hogar; solo quien lo creó)
.github/workflows/                  APK de Android y keep-alive de Supabase
```

## Puesta en marcha

### 1. Crear el proyecto en Supabase (gratis)
1. Entra a <https://supabase.com> → **New project**. Elige la región más cercana.
2. Guarda la contraseña de la base de datos en un lugar seguro.

### 2. Aplicar las migraciones
Opción fácil: **SQL Editor** → pega y ejecuta en orden `0001_init.sql`, `0002_alerts.sql`, `0003_receipts.sql`, `0004_assistant.sql`, `0005_grants.sql`, `0006_tanda1.sql`, `0007_tanda2.sql`, `0008_monedas.sql`, `0009_prestamos.sql` y `0010_reiniciar.sql`.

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
**Authentication → Sign In / Providers → Email**: la app usa **correo y contraseña**.
- *Confirm email* activado (recomendado): al crear la cuenta llega un correo; se confirma y se entra.
- Si lo desactivas, la familia entra de inmediato sin confirmar.

En **URL Configuration** pon como *Site URL* la dirección de la versión web, si la publicas (ver `docs/IOS.md`).

### 5. Secrets en GitHub
Repositorio → **Settings → Secrets and variables → Actions**:
- `SUPABASE_URL` y `SUPABASE_ANON_KEY` → keep-alive.
- `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY` → APK (mismos valores).

### 6. Compilar e instalar
- Android: **Actions → Android APK → Run workflow** y sigue [`docs/ANDROID.md`](docs/ANDROID.md).
- iPhone: [`docs/IOS.md`](docs/IOS.md).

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
