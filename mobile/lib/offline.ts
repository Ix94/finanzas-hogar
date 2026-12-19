// Modo sin internet.
//
// Se conecta como el `fetch` del cliente de Supabase, así que funciona para TODAS las
// pantallas sin cambiarlas:
// - Lecturas (GET/HEAD y funciones rpc): si hay red se guardan en caché; sin red se
//   responde con la última copia guardada.
// - Escrituras (insertar, editar, borrar, subir foto): sin red se guardan en una cola
//   en el teléfono y se responde "ok" a la app. Al volver la conexión se envían en el
//   mismo orden. Los movimientos nuevos llevan su id generado en el teléfono, así las
//   comisiones o intereses ligados a ellos se sincronizan bien.
// - Si el servidor rechaza un cambio al sincronizar (p. ej. permisos), queda en
//   "no sincronizados" para que la persona decida.

type Listener = () => void;

export interface OutboxItem {
  id: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  /** Cuerpo binario (foto) en base64. */
  bodyB64?: string;
  table: string;
  createdAt: number;
}

export interface FailedItem extends OutboxItem {
  error: string;
}

export interface SyncState {
  offline: boolean;
  syncing: boolean;
  pending: number;
  failed: FailedItem[];
  lastSync: number | null;
}

const OUTBOX_KEY = 'finanzas.outbox';
const FAILED_KEY = 'finanzas.outboxFailed';
const CACHE_PREFIX = 'finanzas.cache.';
const CACHE_INDEX = 'finanzas.cacheIndex';
const CACHE_MAX = 400;
const READ_TIMEOUT_MS = 12000;

// Tablas con columna `id` uuid: al insertar sin red se le pone el id desde el teléfono.
const ID_TABLES = new Set(['transactions', 'accounts', 'cards', 'categories', 'reminders', 'banks', 'statements', 'loan_charges', 'members']);

const realFetch: typeof fetch = (...args) => fetch(...args);
let baseUrl = '';
let apiKey = '';
let getToken: () => Promise<string | null> = async () => null;

// ---------------------------------------------------------------------------
// Estado observable (para el aviso en pantalla)
// ---------------------------------------------------------------------------
const listeners = new Set<Listener>();
const syncListeners = new Set<Listener>();
let state: SyncState = { offline: false, syncing: false, pending: 0, failed: [], lastSync: null };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSync(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Avisa cuando se sincronizó al menos un cambio o volvió la conexión (para recargar datos). */
export function onSynced(l: Listener): () => void {
  syncListeners.add(l);
  return () => syncListeners.delete(l);
}

function outbox(): OutboxItem[] {
  return read<OutboxItem[]>(OUTBOX_KEY, []);
}

function saveOutbox(items: OutboxItem[]) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  setState({ pending: items.length });
}

function saveFailed(items: FailedItem[]) {
  localStorage.setItem(FAILED_KEY, JSON.stringify(items));
  setState({ failed: items });
}

function markOnline(online: boolean) {
  if (state.offline === !online) return;
  setState({ offline: !online });
  if (online) {
    syncListeners.forEach((l) => l());
    void flushOutbox();
  }
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
export function uuid(): string {
  const b = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) |
      (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

function headersToObject(h: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  if (typeof (h as Headers).forEach === 'function' && !Array.isArray(h)) {
    (h as Headers).forEach((v, k) => (out[k.toLowerCase()] = v));
  } else if (Array.isArray(h)) {
    for (const [k, v] of h) out[k.toLowerCase()] = v;
  } else {
    for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  }
  return out;
}

/** ¿Falló por falta de red (y no porque el servidor respondió un error)? */
function isNetworkError(e: unknown): boolean {
  if (!e) return false;
  const msg = String((e as Error).message ?? e).toLowerCase();
  return (
    (e as Error).name === 'TypeError' ||
    (e as Error).name === 'AbortError' ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('fetch failed') ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  );
}

function withTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return realFetch(url, { ...init, signal: init.signal ?? ctrl.signal }).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Caché de lecturas
// ---------------------------------------------------------------------------
interface Cached {
  status: number;
  headers: Record<string, string>;
  body: string;
  at: number;
}

function cacheKey(url: string, method: string, headers: Record<string, string>, body: string | null): string {
  return `${CACHE_PREFIX}${method} ${url} |${headers['accept'] ?? ''}|${headers['range'] ?? ''}|${headers['prefer'] ?? ''}|${body ?? ''}`;
}

function cachePut(key: string, value: Cached) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    const index = read<string[]>(CACHE_INDEX, []).filter((k) => k !== key);
    index.push(key);
    while (index.length > CACHE_MAX) localStorage.removeItem(index.shift()!);
    localStorage.setItem(CACHE_INDEX, JSON.stringify(index));
  } catch {
    // Sin espacio: la caché es opcional.
  }
}

/** Borra la caché (al cerrar sesión: no dejar datos del hogar en el teléfono). */
export function clearOfflineData() {
  for (const k of read<string[]>(CACHE_INDEX, [])) localStorage.removeItem(k);
  localStorage.removeItem(CACHE_INDEX);
  localStorage.removeItem(OUTBOX_KEY);
  localStorage.removeItem(FAILED_KEY);
  setState({ pending: 0, failed: [] });
}

function respond(c: Cached): Response {
  const noBody = c.status === 204 || c.status === 304;
  return new Response(noBody ? null : c.body, { status: c.status, headers: c.headers });
}

// ---------------------------------------------------------------------------
// fetch para Supabase
// ---------------------------------------------------------------------------
function tableOf(url: string): string {
  const m = url.match(/\/rest\/v1\/([^?/]+)/) ?? url.match(/\/storage\/v1\/object\/([^?/]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export function configureOffline(opts: { url: string; key: string; token: () => Promise<string | null> }) {
  baseUrl = opts.url.replace(/\/$/, '');
  apiKey = opts.key;
  getToken = opts.token;
  setState({ pending: outbox().length, failed: read<FailedItem[]>(FAILED_KEY, []) });
}

export const offlineFetch: typeof fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const method = (init.method ?? 'GET').toUpperCase();
  const isRest = url.includes('/rest/v1/');
  const isUpload =
    url.includes('/storage/v1/object/') && !url.includes('/object/sign') && !url.includes('/object/list/') && method === 'POST';
  // Autenticación, tiempo real, firmas de fotos: siempre directo.
  if (!isRest && !isUpload) return realFetch(input, init);
  // Reiniciar la app: nunca desde caché ni en cola (solo con internet).
  if (url.includes('/rest/v1/rpc/reset_household')) return realFetch(input, init);

  const headers = headersToObject(init.headers);
  const isRpc = url.includes('/rest/v1/rpc/');
  const isRead = method === 'GET' || method === 'HEAD' || (isRpc && method === 'POST');

  if (isRead) {
    const body = typeof init.body === 'string' ? init.body : null;
    const key = cacheKey(url, method, headers, body);
    try {
      const res = await withTimeout(url, init, READ_TIMEOUT_MS);
      markOnline(true);
      if (!res.ok) return res;
      const text = method === 'HEAD' ? '' : await res.text();
      const keep: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        if (['content-type', 'content-range', 'preference-applied'].includes(k.toLowerCase())) keep[k] = v;
      });
      const cached = { status: res.status, headers: keep, body: text, at: Date.now() };
      cachePut(key, cached);
      if (outbox().length) void flushOutbox();
      return respond(cached);
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      markOnline(false);
      const raw = localStorage.getItem(key);
      if (raw) return respond(JSON.parse(raw) as Cached);
      throw e;
    }
  }

  // Escritura: si ya hay cambios en cola, va detrás de ellos para respetar el orden.
  if (outbox().length === 0) {
    try {
      const res = await realFetch(input, init);
      markOnline(true);
      return res;
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      markOnline(false);
    }
  }
  return enqueue(url, method, headers, init.body ?? null);
};

function enqueue(url: string, method: string, headers: Record<string, string>, rawBody: BodyInit | null): Response {
  const table = tableOf(url);
  const item: OutboxItem = { id: uuid(), url, method, headers: { ...headers }, body: null, table, createdAt: Date.now() };
  delete item.headers['authorization'];

  if (rawBody instanceof Uint8Array) item.bodyB64 = bytesToBase64(rawBody);
  else if (rawBody instanceof ArrayBuffer) item.bodyB64 = bytesToBase64(new Uint8Array(rawBody));
  else if (typeof rawBody === 'string') item.body = rawBody;
  else if (rawBody != null) throw new TypeError('Sin conexión: este archivo no se puede guardar para después.');

  // Respuesta simulada para que la app siga como si se hubiera guardado.
  const prefer = headers['prefer'] ?? '';
  const wantsRows = prefer.includes('return=representation');
  const single = (headers['accept'] ?? '').includes('vnd.pgrst.object');
  let rows: Record<string, unknown>[] = [];
  if (item.body && url.includes('/rest/v1/')) {
    try {
      const parsed = JSON.parse(item.body) as Record<string, unknown> | Record<string, unknown>[];
      rows = Array.isArray(parsed) ? parsed : [parsed];
      const isUpsert = prefer.includes('resolution=') || url.includes('on_conflict=');
      if (method === 'POST' && wantsRows && !isUpsert && ID_TABLES.has(table)) {
        rows = rows.map((r) => (r.id ? r : { ...r, id: uuid() }));
        item.body = JSON.stringify(Array.isArray(parsed) ? rows : rows[0]);
      }
      if (method === 'POST' && table === 'transactions') rows = rows.map((r) => ({ created_at: new Date().toISOString(), ...r }));
    } catch {
      // cuerpo no JSON: se envía tal cual
    }
  }

  saveOutbox([...outbox(), item]);

  if (url.includes('/storage/v1/object/')) {
    const path = url.split('/storage/v1/object/')[1]?.split('?')[0] ?? '';
    return new Response(JSON.stringify({ Key: path, Id: item.id }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (!wantsRows) return new Response(null, { status: method === 'POST' ? 201 : 204 });
  const out = single ? rows[0] ?? null : rows;
  return new Response(JSON.stringify(out), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
}

// ---------------------------------------------------------------------------
// Sincronización
// ---------------------------------------------------------------------------
let flushing: Promise<void> | null = null;

export function flushOutbox(): Promise<void> {
  if (!flushing) flushing = doFlush().finally(() => (flushing = null));
  return flushing;
}

async function doFlush() {
  let items = outbox();
  if (!items.length) return;
  setState({ syncing: true });
  let synced = 0;
  try {
    const token = await getToken().catch(() => null);
    while (items.length) {
      const it = items[0];
      const headers: Record<string, string> = { ...it.headers };
      if (token) headers['authorization'] = `Bearer ${token}`;
      else if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
      let res: Response;
      try {
        res = await withTimeout(it.url, { method: it.method, headers, body: it.bodyB64 ? (base64ToBytes(it.bodyB64) as unknown as BodyInit) : it.body }, 20000);
      } catch (e) {
        if (isNetworkError(e)) {
          markOnline(false);
          break;
        }
        throw e;
      }
      markOnline(true);
      if (res.status === 401) break; // sesión vencida: se reintenta al renovarla
      const duplicate = res.status === 409 && it.method === 'POST'; // ya había llegado
      if (!res.ok && !duplicate) {
        const text = await res.text().catch(() => '');
        let msg = text;
        try {
          msg = (JSON.parse(text) as { message?: string }).message ?? text;
        } catch {
          // texto plano
        }
        saveFailed([...read<FailedItem[]>(FAILED_KEY, []), { ...it, error: msg || `Error ${res.status}` }]);
      } else synced++;
      items = items.slice(1);
      saveOutbox(items);
    }
  } finally {
    setState({ syncing: false, lastSync: synced ? Date.now() : state.lastSync });
    if (synced) syncListeners.forEach((l) => l());
  }
}

/** Revisa si volvió la red (sin depender de otras librerías). */
export async function checkConnection(): Promise<boolean> {
  if (!baseUrl) return true;
  try {
    const res = await withTimeout(`${baseUrl}/auth/v1/health`, { headers: { apikey: apiKey } }, 6000);
    markOnline(res.status < 500);
    return res.status < 500;
  } catch {
    markOnline(false);
    return false;
  }
}

/** Movimientos que esperan sincronizarse, para mostrarlos en la lista. */
export function pendingInserts<T = Record<string, unknown>>(table: string): T[] {
  const out: T[] = [];
  for (const it of outbox()) {
    if (it.table !== table || it.method !== 'POST' || !it.body) continue;
    try {
      const parsed = JSON.parse(it.body) as T | T[];
      out.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      // ignorar
    }
  }
  return out;
}

export function discardFailed() {
  saveFailed([]);
}

export function describeItem(it: OutboxItem): string {
  const verb = it.method === 'POST' ? 'Agregar' : it.method === 'PATCH' ? 'Editar' : it.method === 'DELETE' ? 'Borrar' : it.method;
  const what =
    it.table === 'transactions' ? 'movimiento' : it.table === 'receipts' ? 'foto de ticket' : it.table.replace(/_/g, ' ');
  return `${verb} ${what}`;
}

/** ¿La fila cumple los filtros PostgREST de la URL (col=eq.x, col=in.(a,b))? */
function matches(url: string, row: Record<string, unknown>): boolean {
  const q = url.split('?')[1];
  if (!q) return false;
  let any = false;
  for (const part of q.split('&')) {
    const [k, raw] = part.split('=');
    if (!raw || ['select', 'on_conflict', 'columns', 'order', 'limit'].includes(k)) continue;
    const v = decodeURIComponent(raw);
    any = true;
    if (v.startsWith('eq.')) {
      if (String(row[k] ?? '') !== v.slice(3)) return false;
    } else if (v.startsWith('in.(')) {
      const list = v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, ''));
      if (!list.includes(String(row[k] ?? ''))) return false;
    } else return false; // filtro que no sabemos evaluar: no tocar
  }
  return any;
}

/**
 * Aplica a una lista leída (posiblemente de la caché) los cambios que aún esperan
 * sincronizarse: agrega los nuevos, edita y quita. Las filas tocadas llevan `_pending`.
 */
export function applyPending<T extends { id?: string }>(table: string, rows: T[]): (T & { _pending?: boolean })[] {
  let out: (T & { _pending?: boolean })[] = rows.map((r) => ({ ...r }));
  for (const it of outbox()) {
    if (it.table !== table) continue;
    let body: Record<string, unknown> | Record<string, unknown>[] | null = null;
    try {
      body = it.body ? JSON.parse(it.body) : null;
    } catch {
      body = null;
    }
    if (it.method === 'POST' && body) {
      for (const r of Array.isArray(body) ? body : [body]) {
        if (r.id && out.some((x) => x.id === r.id)) continue;
        out = [{ ...(r as T), _pending: true }, ...out];
      }
    } else if (it.method === 'PATCH' && body && !Array.isArray(body)) {
      out = out.map((x) => (matches(it.url, x as Record<string, unknown>) ? { ...x, ...(body as Partial<T>), _pending: true } : x));
    } else if (it.method === 'DELETE') {
      out = out.filter((x) => !matches(it.url, x as Record<string, unknown>));
    }
  }
  return out;
}
