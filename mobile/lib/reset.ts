// Reiniciar la aplicación: borra todos los datos de dinero del hogar y empieza de cero.
// Se conservan el hogar, las personas, los correos vinculados y el código de invitación.
import { checkConnection, clearOfflineData, flushOutbox, getSyncState } from './offline';
import { supabase } from './supabase';

export interface ResetResult {
  cuentas: number;
  movimientos: number;
  recibos: number;
  fotosPendientes: number; // fotos que no se pudieron borrar (se puede reintentar)
}

/** Borra las fotos de recibos del hogar en Storage. Devuelve cuántas quedaron sin borrar. */
export async function removeReceiptPhotos(householdId: string): Promise<number> {
  const bucket = supabase.storage.from('receipts');
  for (let round = 0; round < 50; round++) {
    const { data, error } = await bucket.list(householdId, { limit: 100 });
    if (error) throw error;
    const paths = (data ?? []).filter((f) => f.name && f.id).map((f) => `${householdId}/${f.name}`);
    if (!paths.length) return 0;
    const { error: delError } = await bucket.remove(paths);
    if (delError) return paths.length;
  }
  return 0;
}

/**
 * Orden pensado para no perder nada si algo falla a medias:
 * 1) exige internet, 2) manda los cambios que estaban en cola,
 * 3) borra los datos en el servidor, 4) borra fotos y datos guardados en el teléfono.
 * La huella se pide antes, en la pantalla.
 */
export async function resetHousehold(householdId: string): Promise<ResetResult> {
  if (!(await checkConnection())) {
    throw new Error('Necesitas internet para reiniciar la aplicación.');
  }
  if (getSyncState().pending > 0) await flushOutbox();

  const { data, error } = await supabase.rpc('reset_household', { p_household: householdId, p_confirm: 'BORRAR' });
  if (error) throw new Error(error.message);
  const counts = (data ?? {}) as Partial<ResetResult>;

  // Lo que quedaba en el teléfono ya no aplica.
  clearOfflineData();
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && (k === `finanzas.debtPlan.${householdId}` || k.startsWith('finanzas.recent.'))) localStorage.removeItem(k);
  }

  let fotosPendientes = 0;
  try {
    fotosPendientes = await removeReceiptPhotos(householdId);
  } catch {
    fotosPendientes = -1; // no se pudo ni listar
  }

  return {
    cuentas: counts.cuentas ?? 0,
    movimientos: counts.movimientos ?? 0,
    recibos: counts.recibos ?? 0,
    fotosPendientes,
  };
}
