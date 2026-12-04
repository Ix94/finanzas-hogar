# Plan de producto y técnico — Finanzas Hogar

> Aplicación gratuita de control financiero **compartido entre los miembros de una casa**:
> varias tarjetas de crédito y débito, titulares y adicionales, pagos de tarjeta con otra
> tarjeta, niveles de endeudamiento, gráficos y alertas para no caer en mora.

---

## 1. Problema que resolvemos

En una casa el dinero no vive en un solo lugar:

- Hay **varias tarjetas de crédito** de distintos bancos y **varias de débito**.
- Algunas tarjetas son de **un titular** y otras son **adicionales** que gastan contra la línea
  de crédito de otra persona (el plástico dice "Juan", pero la deuda es de "María").
- Es común **pagar una tarjeta de crédito con otra tarjeta de crédito** de otro banco
  (transferencia de saldo, disposición de efectivo, pago con tarjeta). Eso *no reduce* la deuda:
  la mueve y casi siempre la encarece. Hoy nadie lo ve.
- Cada persona registra (o no) sus gastos por separado, y nadie tiene la foto completa
  de **cuánto debe la casa, a quién, y cuándo vence**.

**Objetivo:** que cualquier miembro registre un gasto en menos de 10 segundos, y que la casa
vea en una sola pantalla: deuda total, uso de crédito, próximos vencimientos y alertas.

---

## 2. Principios de diseño (ergonomía primero)

1. **Un solo botón "+"**. Monto → tarjeta → categoría → listo. Todo lo demás es opcional.
2. **Débito y crédito se registran igual.** El usuario elige una *tarjeta* (chip con color del
   banco y últimos 4 dígitos); la app sabe si es débito o crédito y hace la contabilidad
   correcta por detrás. Cambiar de una a otra es tocar otro chip, no otro formulario.
3. **Lo último usado primero.** Las tarjetas y categorías se ordenan por uso reciente de *esa*
   persona.
4. **La deuda se explica sola.** Cada tarjeta muestra: deuda, disponible, % de uso,
   fecha de corte, fecha límite de pago y "pago para no generar intereses".
5. **Alertas accionables, no ruido.** Cada alerta dice qué hacer ("Paga $3,200 antes del
   viernes para no generar intereses").
6. **Mobile first, instalable.** App de Android (APK) que se instala sin pasar por la tienda;
   en iPhone, primero como app web en la pantalla de inicio y después nativa (ver `docs/IOS.md`).
7. **Costo $0.** Todo en planes gratuitos (ver §9).
8. **Privacidad.** Nunca se guardan números completos de tarjeta, CVV ni contraseñas del banco.
   Solo los **últimos 4 dígitos**.

---

## 3. Identidad: personas ≠ cuentas de acceso

Requisito: *"si dos personas tienen el mismo correo en el teléfono, que puedan registrarse con
el mismo correo, y más adelante, aunque sean correos distintos, que puedan registrar las
mismas entradas"*.

La solución es separar dos conceptos:

| Concepto | Tabla | Qué es |
|---|---|---|
| **Acceso (login)** | `auth.users` (Supabase) | Un correo / cuenta de Google con la que se entra. |
| **Persona (miembro)** | `members` | Alguien de la casa que gasta: María, Juan, la abuela. Puede **no** tener login. |
| **Vínculo** | `member_users` | Qué logins pueden actuar como qué personas (muchos a muchos). |
| **Hogar** | `households` + `household_users` | El libro compartido. Todos los logins del hogar ven y registran lo mismo. |

Con esto se cubren los tres escenarios:

- **Mismo correo, dos personas (teléfono compartido):** un solo login vinculado a "María" y a
  "Juan". Al abrir la app aparece un **selector de perfil** (estilo Netflix) o el perfil se
  cambia con un toque en el formulario de gasto. Cada gasto guarda *quién gastó* (`member_id`)
  además de *quién lo capturó* (`created_by`).
- **Correos distintos, mismo hogar:** María invita a Juan con un **código de invitación**;
  Juan entra con su correo y ve/registra las mismas entradas. Se vincula a su persona "Juan".
- **Migración posterior:** si Juan empezó usando el correo de María y luego crea el suyo,
  simplemente se agrega su nuevo login al vínculo de "Juan". Su historial no se mueve ni se
  pierde, porque los gastos apuntan a la *persona*, no al correo.
- **Duplicados:** si dos personas registran el mismo gasto (misma tarjeta, monto y fecha), la
  vista `possible_duplicates` lo detecta y la app ofrece fusionarlos.

---

## 4. Modelo financiero

### 4.1 Cuentas y tarjetas

- **Cuenta (`accounts`)** = de dónde sale o a dónde entra el dinero:
  - `debit` – cuenta bancaria (nómina, ahorro) con su(s) tarjeta(s) de débito.
  - `credit` – **línea de crédito** de una tarjeta: límite, día de corte, días para pagar,
    tasa anual, **titular** (`owner_member_id`).
  - `cash`, `savings`, `loan` (préstamo personal / automotriz).
- **Tarjeta (`cards`)** = el plástico físico o digital, con **portador** (`holder_member_id`),
  últimos 4 dígitos y rol:
  - `titular` – el portador es el dueño de la línea.
  - `adicional` – el portador gasta contra la línea de otro.
    La app lo muestra así: **"Visa BBVA ••4821 · Adicional de Juan (titular: María)"**.
  - Las adicionales **comparten el límite** de la línea: el % de uso se calcula a nivel cuenta,
    pero los reportes pueden filtrar "cuánto gastó Juan con su adicional".

### 4.2 Movimientos (`transactions`)

Una sola tabla, un campo `kind`:

| kind | Origen (`account_id`) | Destino (`to_account_id`) | Efecto |
|---|---|---|---|
| `expense` | cualquier cuenta | — | Débito: baja saldo. Crédito: sube deuda. |
| `income` | cuenta que recibe | — | Sube saldo. |
| `transfer` | cuenta A | cuenta B | Mueve dinero entre cuentas (débito ↔ débito / efectivo). |
| `card_payment` | **cualquier** cuenta (débito **o crédito**) | cuenta de crédito | Baja la deuda del destino. Si el origen es crédito, **sube la deuda del origen**. |
| `cash_advance` | crédito | débito / efectivo | Disposición de efectivo (sube deuda, suele cobrar comisión). |
| `fee` / `interest` | cuenta | — | Comisiones e intereses (se grafican aparte: es "dinero tirado"). |
| `refund` | cuenta | — | Devolución / bonificación. |

**Pago de tarjeta con otra tarjeta:** es un `card_payment` con origen de tipo crédito.
La vista `debt_rollovers` lo marca como **"deuda rodada"** y genera una alerta: la deuda
total de la casa **no bajó**, solo cambió de banco (y probablemente subió por comisiones).
Se registra opcionalmente la comisión como `fee` ligado al mismo movimiento.

**Meses sin intereses / diferidos:** campo `installments` (nº de mensualidades). Fase 6
los convierte en un calendario de cargos mensuales.

### 4.3 Ciclo de la tarjeta

Cada cuenta de crédito tiene `statement_day` (día de corte) y `payment_due_days`
(días entre corte y fecha límite, normalmente ~20). Con eso la app calcula automáticamente
el próximo corte y fecha límite. La tabla `statements` guarda el estado de cuenta real
(saldo al corte, pago mínimo, pago para no generar intereses) cuando el usuario lo captura
o lo toma de la foto del estado de cuenta.

### 4.4 Indicadores de endeudamiento

| Indicador | Fórmula | Semáforo |
|---|---|---|
| **Uso de crédito** (por tarjeta y global) | deuda / límite | 🟢 < 30% · 🟡 30–50% · 🟠 50–80% · 🔴 > 80% |
| **Deuda / ingreso mensual** | deuda total / ingresos del mes | 🟢 < 1× · 🟡 1–2× · 🔴 > 2× |
| **Carga de pagos** | pagos mínimos del mes / ingreso | 🟢 < 20% · 🟡 20–35% · 🔴 > 35% |
| **Deuda rodada** | pagos de tarjeta hechos con crédito (90 días) | cualquier monto > 0 = 🟠 |
| **Costo del crédito** | intereses + comisiones del mes | tendencia ↑ = 🔴 |
| **Días al próximo vencimiento** | fecha límite − hoy | ≤ 3 días sin pago = 🔴 |

### 4.5 Gráficos (pantalla "Salud financiera")

1. Deuda total de la casa en el tiempo (línea), con marca de los pagos.
2. Uso de crédito por tarjeta (barras horizontales con semáforo y línea del 30%).
3. Gasto por categoría del mes (barras ordenadas, no pastel).
4. Gasto por persona y por tarjeta (titular vs. adicional).
5. Calendario de vencimientos (lista cronológica con montos).
6. Intereses y comisiones pagados por mes (para hacer visible el costo).

### 4.6 Alertas y soluciones para evitar la mora

**Alertas automáticas** (en la app + notificación push):

- Fecha límite en 7, 3 y 1 días y el pago para no generar intereses aún no está cubierto.
- Fecha de corte mañana (para decidir si conviene esperar a comprar).
- Uso de crédito cruzó 30 / 50 / 80%.
- Se detectó **deuda rodada** (pagaste una tarjeta con otra).
- Solo se pagó el mínimo dos meses seguidos.
- Fecha límite pasada sin pago registrado → riesgo de mora.
- Gasto del mes supera el presupuesto de la categoría (fase 6).

**Soluciones sugeridas** (pantalla "Plan para salir de deudas"):

- **Simulador avalancha vs. bola de nieve:** con las tasas y saldos reales, muestra cuánto
  tiempo e intereses cuesta cada estrategia y cuál tarjeta pagar primero.
- **Calendario de pagos alineado a la quincena:** propone en qué quincena pagar cada tarjeta.
- **Mejor día para comprar:** el día siguiente al corte da el máximo plazo sin intereses.
- **Romper la bicicleta:** si hay deuda rodada, calcula cuánto cuesta y propone un plan para
  pagar la tarjeta destino con débito.
- **Congelar adicionales:** si una línea está > 80%, sugiere dejar de usar sus adicionales.
- **Consolidación:** si la tasa promedio es alta, sugiere evaluar un préstamo de menor tasa
  (solo informativo, sin promocionar productos).

---

## 5. Arquitectura

```
┌────────────────────────────┐        ┌───────────────────────────────────────┐
│  App Expo (React Native)   │  HTTPS │  Supabase (plan gratuito)             │
│  · Android: APK            │◄──────►│  · Auth (correo y contraseña)         │
│  · iPhone: web → nativa    │        │  · Postgres + Row Level Security      │
│  · Web: mismo código       │        │  · Storage (fotos de tickets)         │
│  · Compresión de imágenes  │        │  · Edge Functions (push, OCR futuro)  │
│    en el teléfono          │        │  · pg_cron (alertas diarias)          │
└────────────────────────────┘        └───────────────────────────────────────┘
   APK: GitHub Actions (gratis) · Web/iPhone: Vercel o Cloudflare Pages (gratis)
   iPhone nativo: EAS Build + TestFlight (requiere cuenta Apple Developer)
```

- **Seguridad:** todas las tablas tienen RLS; un login solo ve los hogares donde está en
  `household_users`. Las fotos viven en un bucket privado cuya primera carpeta es el id del
  hogar, con la misma regla.
- **Cálculos en la base de datos** (vistas `account_balances`, `debt_overview`,
  `debt_rollovers`): la app y cualquier futuro cliente (app nativa, bot) ven los mismos números.
- **Imágenes:** se comprimen en el teléfono a WebP ~1600 px / ~200 KB antes de subir.
  Con 1 GB gratis caben ≈ 5,000 tickets.

### Por qué esta pila

| Opción | Decisión | Motivo |
|---|---|---|
| PWA (Next.js) vs. app nativa (Expo) | **Expo (React Native)** | Un solo código para Android (APK gratis compilado en GitHub Actions), iPhone y web. Acceso nativo a cámara y notificaciones. |
| Supabase vs. Firebase | **Supabase** | Postgres + SQL para reportes financieros, RLS, plan gratis generoso, lo pediste. |
| Hacer fork de un proyecto vs. empezar limpio | **Empezar limpio tomando patrones** | Ver §6: los proyectos maduros usan otra pila o licencia AGPL; los de Supabase son demasiado pequeños para basarse en ellos. |

---

## 6. Repositorios de referencia en GitHub (investigados el 4-dic-2026)

| Repositorio | ★ | Licencia | Qué tomamos |
|---|---|---|---|
| [spliit-app/spliit](https://github.com/spliit-app/spliit) | 3.1k | MIT | Next.js + Postgres. Patrón de **gastos compartidos en grupo**, quién debe a quién, PWA. Referencia principal de UX de captura. |
| [mayswind/ezbookkeeping](https://github.com/mayswind/ezbookkeeping) | 6.2k | MIT | Modelo de **cuentas, subcuentas y transferencias**, captura rápida móvil, fotos de tickets. |
| [firefly-iii/firefly-iii](https://github.com/firefly-iii/firefly-iii) | 25k | AGPL-3.0 | Solo **conceptos** (cuentas de activo/pasivo, contabilidad de doble entrada). No copiar código: AGPL obliga a liberar todo. |
| [maybe-finance/maybe](https://github.com/maybe-finance/maybe) | 54k | AGPL-3.0, archivado | Ideas de dashboard de patrimonio neto. Solo inspiración. |
| [JoseHenriquesPT/ExpenseTracker](https://github.com/JoseHenriquesPT/ExpenseTracker) | — | MIT | React + Vite PWA sobre Supabase para hogares: referencia de RLS y estructura. |
| [criso2hd-alt/debt-snowball](https://github.com/criso2hd-alt/debt-snowball) | — | MIT | Algoritmo de amortización **avalancha / bola de nieve** para el simulador. |
| [AegeanWorks/CardMon](https://github.com/AegeanWorks/CardMon) | — | revisar | Idea de portafolio de tarjetas: límites, saldos, mensualidades. |

**Conclusión:** ninguno cubre titular/adicional, deuda rodada entre bancos ni alertas de mora.
Empezamos con nuestro propio esquema (ya incluido en `supabase/migrations/`) y tomamos
código MIT puntual (algoritmo de deudas, componentes de captura) dando crédito en el README.

---

## 7. Roadmap priorizado

Cada fase termina con algo **usable en el teléfono**.

### Fase 0 — Cimientos (½ semana) ✅ parcialmente hecho
- [x] Esquema de base de datos con RLS (`0001_init.sql`).
- [x] Vistas de saldos, endeudamiento, deuda rodada y duplicados.
- [x] Generador de alertas (`0002_alerts.sql`).
- [x] Workflow para que Supabase gratis no se pause.
- [ ] Crear proyecto Supabase y aplicar migraciones.
- [x] App Expo con login, hogar, perfiles, tarjetas, registro rápido, resumen y fotos.
- [x] Workflow que compila el APK de Android.
- [ ] Configurar secrets y descargar el primer APK.

### Fase 1 — MVP: registrar y ver (1–2 semanas) — **prioridad máxima** · ✅ primera versión hecha
- Login con enlace mágico o Google.
- Crear hogar / unirse con código; personas y selector de perfil.
- Alta de cuentas y tarjetas (débito, crédito, titular, adicional) con asistente.
- **Captura rápida** de gasto/ingreso (un botón, chips de tarjeta).
- Lista de movimientos filtrable por persona / tarjeta / mes.
- Saldo de cada cuenta y deuda de cada tarjeta.

### Fase 2 — Tarjetas de crédito de verdad (1 semana)
- Fechas de corte y límite automáticas; captura de estado de cuenta.
- Flujo **"Pagar tarjeta"** desde débito o desde otra tarjeta (deuda rodada).
- Disposición de efectivo y comisiones.
- **Foto del ticket / estado de cuenta** (Storage, compresión en el teléfono).

### Fase 3 — Salud financiera (1 semana) · ✅ pestaña Análisis
- Dashboard con semáforos e indicadores de §4.4.
- Gráficos de §4.5.

### Fase 4 — Alertas anti-mora (1 semana)
- `generate_alerts()` diario con pg_cron.
- Bandeja de alertas en la app.
- ✅ Recordatorios del hogar y alarmas locales con permisos (ver `docs/ASISTENTE.md`).
- Notificaciones push remotas (Expo Push + FCM, gratis).

### Fase 5 — Plan para salir de deudas (1 semana) · ✅ simulador
- Simulador avalancha / bola de nieve.
- Calendario de pagos por quincena, mejor día para comprar, plan anti-bicicleta.

### Fase 6 — Extras
- Meses sin intereses con calendario de cargos.
- Presupuestos por categoría.
- División de gastos "quién le debe a quién" (estilo Spliit).
- Exportar CSV / Excel; importar CSV del banco.
- Lectura de facturas CFDI y tickets por artículo con IA: ver `docs/FACTURAS.md`.
- App nativa de iPhone en TestFlight / App Store (ver `docs/IOS.md`).

---

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Supabase gratis **pausa el proyecto tras 7 días sin actividad**. | Workflow `supabase-keepalive.yml` hace una consulta cada 3 días. |
| Límite de 500 MB de base de datos / 1 GB de archivos. | Montos en `numeric`, fotos comprimidas; un hogar usa < 50 MB/año de datos. |
| Datos financieros sensibles. | RLS en todas las tablas, bucket privado, sin números completos de tarjeta, sin credenciales bancarias. |
| La gente deja de capturar. | Captura en < 10 s, recordatorio diario opcional, foto del ticket como "captura después". |
| Cálculos de fechas de corte por banco distintos. | `payment_due_days` editable y estado de cuenta real en `statements` sobrescribe el cálculo. |

---

## 9. Presupuesto: $0

| Servicio | Plan | Límites relevantes |
|---|---|---|
| Supabase | Free | 2 proyectos, 500 MB BD, 1 GB Storage, 50k usuarios activos/mes |
| Vercel | Hobby | Uso personal / no comercial (versión web para iPhone) |
| Android | APK directo | $0 (Google Play cobra US$25 una sola vez, opcional) |
| Apple | Developer Program | US$99/año, solo para la app nativa de iPhone (fase posterior) |
| GitHub | Free | Repos privados + Actions (2,000 min/mes) |
| Dominio | Opcional | Se usa `*.vercel.app` gratis |
