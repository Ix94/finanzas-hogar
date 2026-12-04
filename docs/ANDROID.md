# Android: compilar e instalar el APK

El APK se compila **gratis en GitHub Actions** con el workflow
`.github/workflows/android-apk.yml`. No necesitas Android Studio ni una computadora potente.

## 1. Configurar secrets (una sola vez)
Repositorio en GitHub → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Valor |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://TU-PROYECTO.supabase.co` (Supabase → Project Settings → API) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | la *anon public key* |

> La anon key va dentro de la app por diseño; la seguridad la da Row Level Security.
> **Nunca** uses la `service_role key`.

## 2. Compilar
- **Manual:** pestaña **Actions → Android APK → Run workflow**.
- **Automático:** cada push a `main` que cambie `mobile/`.
- **Versión publicada:** crea una etiqueta, p. ej. `v0.1.0`. El APK aparece en **Releases**.

Tarda unos 15–25 minutos. Al terminar, el APK está en la ejecución, sección **Artifacts**
(`finanzas-hogar-apk`, un .zip con el .apk adentro).

## 3. Instalar en el teléfono
1. Descarga el APK en el teléfono (desde Releases es lo más fácil: abre el repo en el navegador del teléfono).
2. Ábrelo. Android pedirá permiso para **instalar apps de fuentes desconocidas** para el navegador o
   el administrador de archivos: acéptalo solo para esta instalación.
3. Abre **Finanzas Hogar**, crea tu cuenta y tu hogar.
4. Comparte el **código de invitación** (pestaña Hogar) con tu familia.

Para actualizar, instala el APK nuevo encima: se conservan los datos (viven en Supabase).

## 4. Firma propia (recomendado antes de compartir fuera de la familia)
Sin configurar nada, el APK se firma con la llave de depuración de Expo: funciona, pero es
una llave pública. Para usar una llave propia:

```bash
keytool -genkeypair -v -keystore finanzas-hogar.jks -alias finanzas -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 finanzas-hogar.jks > keystore.b64   # en macOS: base64 -i finanzas-hogar.jks
```

Agrega los secrets `ANDROID_KEYSTORE_BASE64` (contenido de `keystore.b64`),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`finanzas`) y `ANDROID_KEY_PASSWORD`.
**Guarda el .jks en un lugar seguro:** si lo pierdes no podrás publicar actualizaciones
con la misma firma. Al cambiar de llave hay que desinstalar la versión anterior una vez.

## 5. Google Play (opcional, más adelante)
Requiere una cuenta de desarrollador (US$25, pago único) y un archivo `.aab`
(`./gradlew bundleRelease`). Recomendado solo si la app se usará fuera de la familia.

## Desarrollo local
```bash
cd mobile
cp .env.example .env     # llena tus llaves
npm install
npx expo start           # escanea el QR con un build de desarrollo, o presiona "w" para web
```
