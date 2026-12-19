import { currencyInfo } from './currencies';

export function money(value: number | string | null | undefined, currency = 'MXN'): string {
  const n = Number(value ?? 0);
  const info = currencyInfo(currency);
  try {
    return new Intl.NumberFormat(info.locale, { style: 'currency', currency }).format(n);
  } catch {
    return info.symbol + ' ' + n.toFixed(2);
  }
}

/** Fecha local en formato AAAA-MM-DD. */
export function isoDate(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-12-06" -> "6 dic" */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** "2026-12-06" -> Date local (sin desfase de zona horaria). */
export function fromIso(iso: string | null | undefined): Date {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return new Date();
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "2026-12-06" -> "sáb 6 dic 2026" */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = fromIso(iso);
  return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
}

/** (21, 5) -> "9:05 p. m." */
export function timeLabel(hour: number, minute = 0): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return h12 + ':' + String(minute).padStart(2, '0') + (hour < 12 ? ' a. m.' : ' p. m.');
}

/** Acepta "1,234.50", "1234,5" o "1234.5". */
export function parseAmount(text: string): number {
  const clean = text.replace(/[^0-9.,]/g, '');
  const lastSep = Math.max(clean.lastIndexOf('.'), clean.lastIndexOf(','));
  if (lastSep === -1) return Number(clean) || 0;
  const decimals = clean.length - lastSep - 1;
  if (decimals === 3) return Number(clean.replace(/[.,]/g, '')) || 0; // separador de miles
  const intPart = clean.slice(0, lastSep).replace(/[.,]/g, '');
  return Number(`${intPart}.${clean.slice(lastSep + 1)}`) || 0;
}

export function utilizationColor(pct: number | null | undefined): string {
  const p = Number(pct ?? 0);
  if (p >= 80) return '#dc2626';
  if (p >= 50) return '#ea580c';
  if (p >= 30) return '#ca8a04';
  return '#16a34a';
}

/** "L 3,000.00 + $ 160.00" para cuentas bimoneda; omite la parte en cero (salvo si todo es cero). */
export function dualMoney(
  main: number | string | null | undefined,
  mainCur: string,
  foreign: number | string | null | undefined,
  foreignCur: string | null | undefined,
  sep = ' + ',
): string {
  const m = Number(main ?? 0);
  const f = Number(foreign ?? 0);
  if (!foreignCur || Math.abs(f) < 0.005) return money(m, mainCur);
  if (Math.abs(m) < 0.005) return money(f, foreignCur);
  return money(m, mainCur) + sep + money(f, foreignCur);
}
