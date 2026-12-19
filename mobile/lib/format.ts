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
