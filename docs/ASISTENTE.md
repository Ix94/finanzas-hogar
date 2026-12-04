# Modo asistente: alarmas, un correo para toda la casa y un "norte" financiero

> Objetivo: que la app no solo anote gastos, sino que **avise, recuerde y oriente** a 2–4 personas
> que comparten un mismo correo, gastando **$0** en lo posible.

## 1. Un correo en común para 2, 3 o 4 personas

| Pieza | Cómo funciona |
|---|---|
| **Una cuenta (correo + contraseña)** | Todos los teléfonos inician sesión con el mismo correo. Supabase permite varias sesiones abiertas a la vez. |
| **Personas ≠ cuenta** | El hogar tiene personas (María, Juan, Sofía…). Ese correo puede "ser" cualquiera de ellas. |
| **"¿Quién usa este teléfono?"** | Cada teléfono elige su perfil (botón 👥 arriba a la izquierda). Así cada gasto queda a nombre de quien lo hizo, aunque el correo sea el mismo. |
| **Mismo control, en vivo** | Supabase Realtime: cuando alguien registra un gasto, paga una tarjeta o crea un recordatorio, los demás teléfonos se actualizan solos en ~1 segundo. |
| **Más adelante, cada quien con su correo** | Desde *Hogar y personas* se comparte el código de invitación; el nuevo correo entra al mismo hogar y ve lo mismo. Nada se pierde. |

**Seguridad del correo compartido:** usar una contraseña larga (4+ palabras), no reutilizarla, y que el
correo tenga verificación en dos pasos. Si alguien deja la casa, se cambia la contraseña (cierra todas las
sesiones) o, si ya usa su propio correo, se le quita del hogar.

## 2. Alarmas y notificaciones (gratis, sin servidor)

- Los recordatorios se guardan **en la nube** (tabla `reminders`), así que todos los ven y editan.
- **Cada teléfono programa sus propias alarmas locales** con `expo-notifications`. No hace falta un
  servidor de push: funciona sin internet y no cuesta nada.
- Cuando cambia algo (otro teléfono agrega un recordatorio, se registra un pago), la app **reprograma**
  todo automáticamente.

### Qué avisa
| Aviso | Cuándo | Tipo |
|---|---|---|
| Vencimiento de tarjeta (si falta pagar) | 3 días antes, 1 día antes y el día límite, 9:00 | Alarma exacta el último día |
| Tarjeta vencida | Al día siguiente, 9:00 | Notificación |
| Recordatorios del hogar (renta, colegiatura, luz…) | Los días y la hora que elijan; mensual o una vez | Notificación o **alarma** |
| "¿Registraron los gastos de hoy?" | Diario a las 20, 21 o 22 h (opcional) | Notificación |

Tocar un aviso abre la pantalla correspondiente (registrar pago, Avisos, etc.).

### Permisos (se piden con explicación, nunca de sorpresa)
1. **Notificaciones** (Android 13+ e iPhone): la pestaña *Avisos* explica para qué sirven y luego pide el permiso.
   Si se negó, ofrece "Abrir ajustes".
2. **Alarmas exactas** (Android 12+, `SCHEDULE_EXACT_ALARM`): para que el aviso del día límite suene a la hora
   exacta aunque el teléfono esté en ahorro de batería. Se pide aparte, con su propio botón.
3. La versión web/iPhone-en-pantalla-de-inicio permite **configurar** recordatorios, pero las alarmas
   suenan en la app instalada.

## 3. Análisis que dan un norte (pestaña *Análisis*)

- **Salud financiera 0–100**: combina tasa de ahorro, uso de crédito, meses de fondo de emergencia y
  deuda/ingreso; resta por pagos vencidos y por pagar tarjetas con tarjetas. Siempre con color + icono + texto.
- **"Qué hacer ahora"**: lista priorizada de acciones concretas (pagar hoy X, bajar uso de crédito, empezar
  fondo de emergencia, montos sugeridos de ahorro…).
- **Entradas vs. salidas (6 meses)**: barras agrupadas en un solo eje, tocar un mes muestra sus valores, y
  tabla con todos los números (accesible para daltonismo).
- **Presupuestos por categoría**: límite mensual y avance; avisa al 80 % y al pasarse.
- **Plan para salir de deudas**: con lo que puedan pagar al mes, compara **avalancha** (primero la tasa más
  alta, ahorra más intereses) vs. **bola de nieve** (primero la deuda más chica, motiva más), con meses,
  intereses totales y orden recomendado.

## 4. Herramientas de GitHub analizadas

| Herramienta | Para qué | Decisión |
|---|---|---|
| [expo/expo – expo-notifications](https://github.com/expo/expo/tree/main/packages/expo-notifications) | Notificaciones locales, alarmas exactas, canales Android, permisos | ✅ **Elegida**: oficial, gratis, funciona sin servidor |
| [invertase/notifee](https://github.com/invertase/notifee) | Notificaciones avanzadas | ❌ Archivado; el fork `react-native-notify-kit` es joven. No hace falta |
| [react-native-svg](https://github.com/software-mansion/react-native-svg) | Gráficas propias | ✅ Elegida: control total de accesibilidad y estilo |
| [react-native-gifted-charts](https://github.com/Abhinandan-Kushwaha/react-native-gifted-charts) | Gráficas listas | Alternativa si se quieren más tipos rápido |
| [victory-native-xl](https://github.com/FormidableLabs/victory-native-xl) | Gráficas con Skia | Alternativa; agrega dependencias nativas pesadas |
| [expo-server-sdk-node](https://github.com/expo/expo-server-sdk-node) | Push remoto vía Expo Push (gratis) | Fase siguiente (avisos instantáneos entre teléfonos) |
| [binwiederhier/ntfy](https://github.com/binwiederhier/ntfy) | Push por HTTP, autoalojable | Opción si algún día se quiere sin Google/Apple |
| [actualbudget/actual](https://github.com/actualbudget/actual) | Presupuesto por sobres, local-first | Inspiración para presupuestos |
| Bots de Telegram de presupuesto familiar (varios) | Registrar gastos por chat | Idea opcional (ver roadmap) |
| Calculadoras de deuda avalancha/bola de nieve | Lógica de pago de deudas | Reimplementada y probada en `mobile/lib/plan.ts` |

## 5. Qué es gratis y qué no

| Gratis | Puede costar |
|---|---|
| Supabase plan Free (BD, login, fotos 1 GB, Realtime) | Supabase Pro si superan 500 MB de BD (años de uso familiar) |
| Notificaciones y alarmas locales | — |
| APK de Android con GitHub Actions | Publicar en Google Play: pago único de 25 USD (opcional) |
| Push remoto (Expo Push + FCM) | iPhone nativo en App Store: 99 USD/año (la web en pantalla de inicio es gratis) |
| Resumen semanal por correo (Resend free: 3 000/mes) | Lectura de tickets con IA (Claude): centavos por ticket; ustedes eligen el modelo |

## 6. Siguientes pasos del asistente

1. **Push remoto instantáneo** (Expo Push + FCM, gratis): "Juan registró $1,200 en Banamex".
2. **Resumen semanal por correo** al correo común (Edge Function + Resend free tier).
3. **Sincronizar con el calendario** del correo común (`expo-calendar`): los vencimientos aparecen en Google Calendar.
4. **Chat con el asistente** ("¿cuánto podemos gastar este fin?") vía Edge Function con Claude; la llave vive solo en los secrets de Supabase. Costo de centavos; ustedes deciden si y con qué modelo.
5. **Bot de Telegram** opcional para registrar gastos escribiendo un mensaje.
