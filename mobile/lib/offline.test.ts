import assert from 'node:assert/strict';

// localStorage en memoria (en el teléfono es expo-sqlite)
const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
};

// Red simulada
let online = true;
let reject: ((url: string, method: string) => number | null) | null = null;
const sent: { url: string; method: string; auth: string | null; body: unknown }[] = [];
const server: Record<string, unknown>[] = [{ id: 'old1', amount: 10, related_tx_id: null }];
(globalThis as Record<string, unknown>).fetch = async (url: string, init: RequestInit = {}) => {
  if (!online) throw new TypeError('Network request failed');
  const method = (init.method ?? 'GET').toUpperCase();
  const h = new Headers(init.headers);
  sent.push({ url, method, auth: h.get('authorization'), body: init.body });
  const forced = reject?.(url, method);
  if (forced) return new Response(JSON.stringify({ message: 'permiso denegado' }), { status: forced });
  if (url.includes('/auth/v1/health')) return new Response('{}', { status: 200 });
  if (method === 'GET') return new Response(JSON.stringify(server), { status: 200, headers: { 'content-type': 'application/json' } });
  return new Response(null, { status: 201 });
};

const off = await import('./offline.ts');
off.configureOffline({ url: 'https://x.supabase.co', key: 'anon', token: async () => 'TOKEN2' });
const U = 'https://x.supabase.co/rest/v1/transactions?select=*&household_id=eq.h1';
let synced = 0;
off.onSynced(() => synced++);

// 1) Con red: lee del servidor y guarda copia
let r = await off.offlineFetch(U, { headers: { accept: 'application/json' } });
assert.equal((await r.json()).length, 1);

// 2) Sin red: responde la copia guardada
online = false;
r = await off.offlineFetch(U, { headers: { accept: 'application/json' } });
assert.deepEqual(await r.json(), server);
assert.equal(off.getSyncState().offline, true);
// una lectura nunca hecha falla
await assert.rejects(off.offlineFetch(U + '&x=1', {}));

// 3) Sin red: insertar devuelve la fila con id generado en el teléfono
r = await off.offlineFetch('https://x.supabase.co/rest/v1/transactions?select=id', {
  method: 'POST',
  headers: { prefer: 'return=representation', accept: 'application/vnd.pgrst.object+json', authorization: 'Bearer VIEJO' },
  body: JSON.stringify({ kind: 'card_payment', amount: 2115.24 }),
});
const tx = await r.json();
assert.match(tx.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
// movimientos ligados al id generado
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions', {
  method: 'POST',
  headers: {},
  body: JSON.stringify([{ kind: 'interest', amount: 1468.27, related_tx_id: tx.id }]),
});
// foto del ticket
const photo = new Uint8Array([255, 216, 1, 2, 3, 250, 0, 7]);
r = await off.offlineFetch('https://x.supabase.co/storage/v1/object/receipts/h1/a.webp', { method: 'POST', body: photo });
assert.equal((await r.json()).Key, 'receipts/h1/a.webp');
// borrar uno existente
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions?id=eq.old1', { method: 'DELETE', headers: {} });
assert.equal(off.getSyncState().pending, 4);

// 4) La lista muestra lo pendiente: 2 nuevos, el borrado ya no aparece
const shown = off.applyPending('transactions', server as { id: string }[]);
assert.equal(shown.length, 2);
assert.ok(shown.every((x) => x._pending));
assert.ok(!shown.some((x) => x.id === 'old1'));

// 5) Al volver la red se envía todo en orden, con el token nuevo
online = true;
sent.length = 0;
await off.flushOutbox();
assert.equal(off.getSyncState().pending, 0);
assert.deepEqual(sent.map((s) => s.method), ['POST', 'POST', 'POST', 'DELETE']);
assert.ok(sent.every((s) => s.auth === 'Bearer TOKEN2'), 'usa el token vigente, no el guardado');
assert.equal(JSON.parse(String(sent[0].body)).id, tx.id, 'mismo id que vio la app');
assert.deepEqual(Array.from(sent[2].body as Uint8Array), Array.from(photo), 'foto intacta');
assert.equal(synced >= 1, true);

// 6) Si el servidor rechaza un cambio, se aparta y se sigue con los demás
online = false;
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions?id=eq.ajeno', { method: 'PATCH', headers: {}, body: '{"amount":1}' });
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions', { method: 'POST', headers: {}, body: '{"amount":5}' });
online = true;
reject = (url, method) => (method === 'PATCH' ? 403 : null);
await off.flushOutbox();
assert.equal(off.getSyncState().pending, 0);
assert.equal(off.getSyncState().failed.length, 1);
assert.equal(off.getSyncState().failed[0].error, 'permiso denegado');

// 7) Un insert que sí había llegado (409 duplicado) cuenta como sincronizado
online = false;
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions', { method: 'POST', headers: {}, body: '{"id":"dup"}' });
online = true;
reject = (url, method) => (method === 'POST' ? 409 : null);
await off.flushOutbox();
assert.equal(off.getSyncState().pending, 0);
assert.equal(off.getSyncState().failed.length, 1);
reject = null;

// 8) Con cambios en cola, una escritura nueva espera su turno (orden)
online = false;
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions', { method: 'POST', headers: {}, body: '{"n":1}' });
online = true;
sent.length = 0;
await off.offlineFetch('https://x.supabase.co/rest/v1/transactions', { method: 'POST', headers: {}, body: '{"n":2}' });
assert.equal(sent.length, 0, 'no se adelanta');
await off.flushOutbox();
assert.deepEqual(sent.map((s) => JSON.parse(String(s.body)).n), [1, 2]);

// 9) Cerrar sesión borra la copia local
off.clearOfflineData();
online = false;
await assert.rejects(off.offlineFetch(U, { headers: { accept: 'application/json' } }));

// 10) Reiniciar la app: con red va directo; sin red falla (nunca caché ni cola)
const RESET = 'https://x.supabase.co/rest/v1/rpc/reset_household';
const resetInit = { method: 'POST', headers: {}, body: '{"p_confirm":"BORRAR"}' };
online = true;
r = await off.offlineFetch(RESET, resetInit);
assert.equal(r.status, 201);
online = false;
await assert.rejects(off.offlineFetch(RESET, resetInit), 'sin red no responde con una copia guardada');
assert.equal(off.getSyncState().pending, 0, 'no queda en cola');

// 11) Listar fotos no es una subida: sin red falla en vez de quedar en cola
await assert.rejects(off.offlineFetch('https://x.supabase.co/storage/v1/object/list/receipts', { method: 'POST', headers: {}, body: '{}' }));
assert.equal(off.getSyncState().pending, 0);
console.log('OK modo sin internet');
