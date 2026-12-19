import { C } from '@/components/ui';

/** Día del mes como porcentaje: para comparar "cuánto llevo gastado" contra "cuánto del mes ha pasado". */
export function monthProgress(d = new Date()) {
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return (d.getDate() / days) * 100;
}

/** Verde, ámbar (≥80% o gastando más rápido que el mes) o rojo (pasado). */
export function budgetColor(pct: number, monthPct: number) {
  if (pct >= 100) return C.danger;
  if (pct >= 80 || pct > monthPct + 15) return C.warning;
  return C.ok;
}
