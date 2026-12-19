// Tipo de cambio sugerido del día (respuesta C: "sugerido automático, editable").
// Fuente gratuita sin llave: open.er-api.com (tasas del día, base USD).
// El valor se guarda en la tabla fx_rates del hogar; si no hay internet se usa
// el último guardado. Siempre se puede editar a mano en el movimiento o en Hogar.
import { supabase } from './supabase';

export interface FxRate {
  currency: string;
  rate: number; // unidades de la moneda del hogar por 1 unidad de `currency`
  source: string | null;
  updated_at: string;
}

const API = 'https://open.er-api.com/v6/latest/';
const memo: Record<string, { at: number; rates: Record<string, number> }> = {};

async function fetchRates(from: string): Promise<Record<string, number> | null> {
  const hit = memo[from];
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.rates;
  try {
    const res = await fetch(API + encodeURIComponent(from));
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (json.result !== 'success' || !json.rates) return null;
    memo[from] = { at: Date.now(), rates: json.rates };
    return json.rates;
  } catch {
    return null;
  }
}

/** Tasa guardada del hogar (sin internet). */
export async function savedRate(householdId: string, currency: string): Promise<FxRate | null> {
  const { data } = await supabase
    .from('fx_rates')
    .select('currency, rate, source, updated_at')
    .eq('household_id', householdId)
    .eq('currency', currency)
    .maybeSingle();
  return (data as FxRate | null) ?? null;
}

export async function saveRate(householdId: string, currency: string, rate: number, source: string) {
  return supabase.from('fx_rates').upsert(
    { household_id: householdId, currency, rate, source, updated_at: new Date().toISOString() },
    { onConflict: 'household_id,currency' },
  );
}

/**
 * Tasa sugerida para convertir `currency` a la moneda del hogar.
 * Una tasa manual de hoy no se pisa con la automática.
 */
export async function suggestedRate(
  householdId: string,
  base: string,
  currency: string,
): Promise<FxRate | null> {
  if (currency === base) return { currency, rate: 1, source: 'base', updated_at: new Date().toISOString() };
  const saved = await savedRate(householdId, currency);
  const today = new Date().toDateString();
  if (saved && saved.source === 'manual' && new Date(saved.updated_at).toDateString() === today) return saved;
  const rates = await fetchRates(currency);
  const r = rates?.[base];
  if (r && r > 0) {
    const rate = Math.round(r * 10000) / 10000;
    await saveRate(householdId, currency, rate, 'auto');
    return { currency, rate, source: 'auto', updated_at: new Date().toISOString() };
  }
  return saved;
}

/** Parsea "24.85" o "24,85". */
export function parseRate(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}
