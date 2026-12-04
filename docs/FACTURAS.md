# Análisis de facturas y tickets

Objetivo: que cada compra pueda leerse **artículo por artículo** y responder, sin esfuerzo,
**¿de dónde salió el dinero y en qué se fue?**

```
Ingreso ──► Cuenta / tarjeta ──► Comercio ──► Ticket ──► Artículos ──► Grupo (necesario / gusto)
 Quincena    BBVA ••1111          Walmart       4 dic     Leche ×6       Lácteos  ✅
                                                          Papas         Botanas  🍫
```

---

## 1. Tres formas de capturar, de la más exacta a la más cómoda

| # | Fuente | Exactitud | Costo | Para qué |
|---|---|---|---|---|
| A | **XML de factura electrónica (CFDI)** | 100 % — es el dato oficial | $0 | Facturas pedidas al súper, gasolina, farmacia, servicios. |
| B | **Foto del ticket → IA (visión)** | ~95 %, siempre con revisión | centavos por ticket | Tickets de súper sin factura, tienditas, mercados. |
| C | **Captura manual** (ya existe) | la del usuario | $0 | Gastos sin comprobante. |

### A. CFDI (México): la fuente que conviene empujar
Toda factura electrónica mexicana es un **XML del SAT** con: comercio y su RFC, fecha, folio
fiscal (UUID), subtotal, IVA, total, forma de pago y **cada concepto** con cantidad, unidad,
precio e importe. No hace falta OCR ni IA para leerlo.

Formas de traerlo a la app, en orden de prioridad:
1. **Compartir / importar el XML** (o el ZIP) desde el correo o el gestor de archivos del teléfono.
2. **Descarga del portal del SAT**: en *Factura electrónica → Consultar facturas recibidas*
   se descargan los XML del mes; la app importa el ZIP completo.
3. **Reenvío por correo** a una dirección del hogar (fase posterior, ver §5).

El folio fiscal (UUID) evita importar la misma factura dos veces
(`receipts.fiscal_uuid` es único por hogar).

> **No recomendado por ahora:** la *descarga masiva automática* del SAT
> (`nodecfdi/sat-ws-descarga-masiva`) exige guardar la **e.firma** en un servidor. La e.firma
> equivale a la firma legal de la persona; si se filtra, el daño es mucho mayor que el beneficio.

Otros países con factura electrónica en XML (Colombia DIAN, Perú SUNAT, Chile SII) se
agregan con un lector por país sobre la misma tabla.

### B. Foto del ticket con IA
1. La app toma la foto con guía de encuadre, la comprime (ya existe `lib/upload.ts`) y la sube
   al bucket privado.
2. Crea un `receipt` con estado `pending` y llama a la **Edge Function `extract-receipt`**.
3. La función descarga la foto, la envía a **Claude** (visión) y pide la respuesta con
   **structured outputs** (`output_config.format` con un JSON Schema): comercio, fecha, total,
   impuestos, forma de pago y la lista de artículos con cantidad, precio, importe, nombre
   normalizado y grupo sugerido.
4. La función **valida**: la suma de artículos − descuentos debe cuadrar con el total
   (tolerancia de $1). Si no cuadra, marca la línea dudosa para revisión.
5. Guarda los artículos y pone el ticket en `needs_review`.
6. El usuario ve una **pantalla de revisión**: puede corregir con un toque y confirmar.
   Al confirmar, la app **concilia** el ticket con el movimiento que lo pagó
   (`receipt_match_candidates`: mismo monto ±$1 y fecha a ≤3 días); si no existe, lo crea.

La llave de la API **solo vive en la Edge Function** (secret de Supabase), nunca en la app.

**Modelo y costo** (precios de la API de Anthropic, dic-2026):

| Modelo | Entrada / salida por millón de tokens | Costo aprox. por ticket* | 100 tickets al mes |
|---|---|---|---|
| Claude Opus 5.5 (`claude-opus-5-5`) — **predeterminado** | $4 / $20 | ~$0.03–0.06 USD | ~$3–6 USD |
| Claude Haiku 5.5 (`claude-haiku-5-5`) — más barato | $0.10 / $0.50 | ~$0.001–0.002 USD | ~$0.15 USD |

\*Estimación para una foto (~1,500–2,500 tokens de entrada) y una respuesta de ~1,500 tokens.
Se mide con los primeros tickets reales (`usage` de cada respuesta) antes de decidir.
Recomendación: arrancar con Opus 5.5, comparar 20–30 tickets reales con Haiku 5.5 y quedarse
con el más barato que mantenga la calidad. Esa decisión es tuya.

Alternativa **gratis y sin conexión** (menor calidad): OCR en el teléfono con Google ML Kit
(`@react-native-ml-kit/text-recognition`) más reglas propias. Lee bien el total y la fecha,
pero separa mal los artículos de tickets reales. Sirve como respaldo cuando no hay internet o
para pre-llenar monto y fecha.

### Privacidad
- Las fotos se suben a un bucket privado del hogar; solo la Edge Function las lee.
- Se envían a la API de Anthropic únicamente para extraer los datos. Revisa los términos
  comerciales y de retención vigentes en el sitio de Anthropic antes de activar la función.
- El XML CFDI se procesa sin servicios externos.

---

## 2. Análisis que se vuelven posibles (lo intuitivo)

Pantalla **"¿En qué se fue?"** con navegación de lo general a lo particular:

1. **Mes → grupos**: barras de Lácteos, Carnes, Limpieza, Botanas… con el porcentaje del súper.
2. **Necesario vs. gusto**: "Este mes $1,840 (14 %) fueron antojos: botanas, refrescos, alcohol".
3. **Grupo → artículos → tickets**: tocar "Botanas" muestra qué se compró, cuándo, dónde y quién.
4. **Precios que suben**: "La leche entera pasó de $26.50 a $28.50 (+7.5 %) en 3 meses"
   (`price_history`).
5. **Comparar tiendas**: el mismo producto normalizado en Walmart vs. Soriana vs. Chedraui.
6. **Origen del dinero**: cada ticket ligado a su movimiento muestra la tarjeta. Por ejemplo,
   "el 60 % del súper se pagó con crédito", "Juan pagó el súper con su adicional".
7. **Alertas nuevas**: un grupo "gusto" supera su promedio, una compra grande sin ticket, o
   un precio que subió más de 10 %.

---

## 3. Lo que ya está hecho
- `supabase/migrations/0003_receipts.sql`, probado en Postgres 16:
  - Tablas `receipts`, `receipt_items` e `item_groups` con RLS. Cada hogar nuevo recibe
    15 grupos (Frutas y verduras… Alcohol), marcados como *necesario* o *gusto*.
  - Vistas `item_spending_monthly`, `price_history` y `receipt_match_candidates`.
  - Folio fiscal único por hogar para no duplicar facturas.

## 4. Plan de construcción

| Paso | Entregable | Depende de |
|---|---|---|
| 1 | Importar **XML CFDI** (uno o ZIP) → ticket confirmado con artículos | nada (gratis) |
| 2 | Pantalla de **revisión** de ticket y conciliación con el movimiento | 1 |
| 3 | Edge Function **`extract-receipt`** con Claude + validación de totales | llave de API |
| 4 | Botón **"Escanear ticket"** en Registrar: foto → revisión → guardar | 3 |
| 5 | Pantalla **"¿En qué se fue?"** + historial de precios | 1–4 |
| 6 | Normalización y agrupación automática aprendida de las correcciones del hogar | 5 |
| 7 | Reenvío de facturas por correo a una dirección del hogar | opcional |

## 5. Herramientas que hay que conectar

| Herramienta | Para qué | Costo | Quién la configura |
|---|---|---|---|
| **Cuenta de la API de Anthropic** (platform.claude.com) | Leer fotos de tickets con IA | Prepago; centavos por ticket | Tú: crear cuenta, cargar saldo y generar una API key |
| **Supabase Edge Functions + Secrets** | Ejecutar `extract-receipt` con la llave guardada en el servidor | Incluido en el plan gratuito | Tú: `npx supabase secrets set ANTHROPIC_API_KEY=...`; yo: el código y el despliegue |
| **Supabase CLI** | Desplegar funciones y migraciones | Gratis | `npx supabase login` y `link` (ver README) |
| `expo-document-picker` | Elegir XML/ZIP/PDF en el teléfono | Gratis | Yo, en la app |
| `fast-xml-parser` | Leer el CFDI | Gratis (MIT) | Yo |
| Opcional: Cloudflare Email Routing | Recibir facturas reenviadas por correo | Gratis | Tú (dominio propio) + yo |

**No** se necesita: Google Vision, Veryfi, Mindee ni otro servicio de OCR de pago.

---

## 6. Repositorios de referencia (investigados el 4-dic-2026)

| Repositorio | ★ | Licencia | Qué tomamos |
|---|---|---|---|
| [nodecfdi/cfdi-to-json](https://github.com/nodecfdi/cfdi-to-json) · [cfdi-core](https://github.com/nodecfdi/cfdi-core) | 15 · 4 | MIT | TypeScript para leer CFDI 3.3/4.0 y sus complementos. Base del importador XML (o referencia para un lector propio con `fast-xml-parser`). |
| [nodecfdi/sat-ws-descarga-masiva](https://github.com/nodecfdi/sat-ws-descarga-masiva) | 34 | MIT | Descarga masiva del SAT. Solo como referencia futura (requiere e.firma, ver §1A). |
| [nodecfdi/cfdi-to-pdf](https://github.com/nodecfdi/cfdi-to-pdf) | 25 | MIT | Generar la representación impresa de una factura importada. |
| [BEG-lag/facturas-cfdi](https://github.com/BEG-lag/facturas-cfdi) | 0 | MIT | Organiza XML/ZIP de la descarga del SAT en el navegador: referencia de UX de importación. |
| [bhimrazy/receipt-ocr](https://github.com/bhimrazy/receipt-ocr) | 767 | MIT | Pipeline de OCR + LLM a JSON estructurado: referencia del esquema de extracción y del preprocesado de la imagen. |
| [ReceiptManager/receipt-parser-legacy](https://github.com/ReceiptManager/receipt-parser-legacy) | 856 | Apache-2.0 | Reglas clásicas para tickets de súper (Tesseract): ideas para el respaldo sin conexión. |
| [clovaai/cord](https://github.com/clovaai/cord) | 500 | CC-BY-4.0 | Conjunto de tickets etiquetados: estructura de campos de referencia y casos de prueba. |
| [humanitiesNerd/spesa](https://github.com/humanitiesNerd/spesa) | 1 | Apache-2.0 | Fotos de súper → datos validados: idea de validar sumas contra el total. |
| [AndrewDongminYoo/react-native-receipt-scanner](https://github.com/AndrewDongminYoo/react-native-receipt-scanner) | 5 | MIT | Escáner de documentos (ML Kit / VisionKit) para encuadrar y enderezar la foto. Proyecto chico: evaluar antes de adoptarlo. |
| [naptha/tesseract.js](https://github.com/naptha/tesseract.js) | 38.9k | Apache-2.0 | OCR gratuito en la versión web, como respaldo. |
| [ahmeterenodaci/rn-mlkit-ocr](https://github.com/ahmeterenodaci/rn-mlkit-ocr) | 32 | MIT | OCR de ML Kit en el teléfono (Android/iOS), sin conexión. |
