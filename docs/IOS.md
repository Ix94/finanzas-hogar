# iPhone: ruta en dos etapas

La app está hecha con **Expo (React Native)**, así que el mismo código sirve para iPhone.
El `bundleIdentifier` ya está configurado (`com.ix94.finanzashogar`).

## Etapa 1 — Ya, gratis: app web en la pantalla de inicio
El mismo código se exporta como sitio web (`npm run export:web` → carpeta `dist/`).

1. Crea una cuenta gratis en **Vercel** o **Cloudflare Pages** e importa este repositorio.
2. Configuración del proyecto:
   - Directorio raíz: `mobile`
   - Comando de build: `npx expo export --platform web`
   - Directorio de salida: `dist`
   - Variables de entorno: `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   - Regla de reescritura para que todas las rutas sirvan `index.html` (app de una sola página).
3. En Supabase → Authentication → URL Configuration agrega la URL del sitio.
4. En el iPhone: abre la URL en **Safari → Compartir → Agregar a pantalla de inicio**.

Funciona todo (registro, tarjetas, resumen, fotos desde la cámara o la galería). Lo que no
tendrá: notificaciones push confiables y acceso sin conexión.

## Etapa 2 — App nativa (cuando la familia la use de verdad)
Costo: **Apple Developer Program, US$99/año** (obligatorio para instalar apps nativas
en iPhones que no son de desarrollo). No necesitas Mac: Expo compila en la nube.

1. Inscríbete en <https://developer.apple.com/programs/>.
2. Crea una cuenta gratis en <https://expo.dev> (EAS Build: 15 compilaciones de iOS al mes gratis).
3. Desde `mobile/`:
   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest build:configure
   npx eas-cli@latest build --platform ios --profile production
   npx eas-cli@latest submit --platform ios
   ```
   EAS genera y guarda los certificados de Apple por ti.
4. En App Store Connect → **TestFlight**, invita a tu familia por correo (hasta 100 testers
   internos sin revisión de Apple). Ellos instalan la app TestFlight y luego Finanzas Hogar.
5. Opcional: publicar en App Store (requiere revisión de Apple, política de privacidad y
   capturas de pantalla).

### Trabajo técnico pendiente para iOS nativo
- `eas.json` con perfiles `preview` y `production` (lo genera `build:configure`).
- Variables `EXPO_PUBLIC_*` como *EAS environment variables*.
- Íconos y pantalla de inicio definitivos (`assets/images`).
- Notificaciones push con `expo-notifications` (Fase 4) → requiere la cuenta de Apple.
- Probar en iPhone real: teclado numérico, cámara y área segura (notch).
