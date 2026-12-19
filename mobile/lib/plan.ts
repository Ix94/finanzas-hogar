// Cálculos puros del asistente: qué avisos programar y cómo pagar las deudas.
// Sin dependencias de React Native, para poder probarlos en Node.

export interface PaymentLike {
  account_id: string;
  name: string;
  due_date: string; // AAAA-MM-DD
  required_payment: number;
  paid_since_cut: number;
  days_left: number;
  // Tarjetas bimoneda (migración 0008): pago por moneda.
  currency?: string | null;
  foreign_currency?: string | null;
  required_main?: number | null;
  required_foreign?: number | null;
  paid_main?: number | null;
  paid_foreign?: number | null;
}

/** Lo que falta pagar en cada moneda. Sin datos por moneda, usa el total. */
export function pendingByCurrency(p: PaymentLike): { amount: number; currency: string | null }[] {
  if (p.required_main == null) {
    const n = Number(p.required_payment) - Number(p.paid_since_cut);
    return n > 0 ? [{ amount: n, currency: null }] : [];
  }
  const out: { amount: number; currency: string | null }[] = [];
  const main = Number(p.required_main) - Number(p.paid_main ?? 0);
  if (main > 0.005) out.push({ amount: main, currency: p.currency ?? null });
  const foreign = Number(p.required_foreign ?? 0) - Number(p.paid_foreign ?? 0);
  if (p.foreign_currency && foreign > 0.005) out.push({ amount: foreign, currency: p.foreign_currency });
  return out;
}

/** "L 2,000.00 y $ 100.00" */
export function pendingLabel(p: PaymentLike, money: Money): string {
  return pendingByCurrency(p)
    .map((x) => money(x.amount, x.currency ?? undefined))
    .join(' y ');
}

export interface ReminderLike {
  id: string;
  title: string;
  amount: number | null;
  repeat: 'none' | 'monthly';
  day_of_month: number | null;
  due_date: string | null;
  remind_days_before: number[];
  remind_hour: number;
  /** 0–59; los recordatorios creados antes de la migración 0006 no lo traen. */
  remind_minute?: number | null;
  is_alarm: boolean;
  active: boolean;
}

export interface NotifPrefs {
  cardReminders: boolean;
  dailyNudge: boolean;
  nudgeHour: number;
}

export const DEFAULT_PREFS: NotifPrefs = { cardReminders: true, dailyNudge: false, nudgeHour: 21 };

export interface PlannedNotification {
  key: string;
  title: string;
  body: string;
  date: Date;
  alarm: boolean;
  url: string;
}

type Money = (n: number, currency?: string) => string;

/** "2026-12-06" + hora -> fecha local. */
export function atLocal(iso: string, hour: number, minute = 0): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0);
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Fecha del día `day` en el mes (año, mes0), recortada al último día del mes. */
function dayInMonth(year: number, month0: number, day: number): Date {
  const last = new Date(year, month0 + 1, 0).getDate();
  return new Date(year, month0, Math.min(day, last));
}

/** Próximas `count` ocurrencias de un recordatorio cuya fecha (a medianoche) sea >= hoy. */
export function nextOccurrences(r: ReminderLike, now: Date, count = 2): Date[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (r.repeat === 'none') {
    if (!r.due_date) return [];
    const d = atLocal(r.due_date, 0);
    return d >= today ? [d] : [];
  }
  if (!r.day_of_month) return [];
  const out: Date[] = [];
  for (let i = 0; out.length < count && i < count + 2; i++) {
    const d = dayInMonth(today.getFullYear(), today.getMonth() + i, r.day_of_month);
    if (d >= today) out.push(d);
  }
  return out;
}

function whenText(daysBefore: number): string {
  if (daysBefore === 0) return 'hoy';
  if (daysBefore === 1) return 'mañana';
  return `en ${daysBefore} días`;
}

/**
 * Lista de avisos a programar en este teléfono. Se recalcula cada vez que cambian los
 * datos del hogar, así todos los teléfonos que comparten la cuenta avisan lo mismo.
 */
export function planNotifications(
  payments: PaymentLike[],
  reminders: ReminderLike[],
  prefs: NotifPrefs,
  money: Money,
  now = new Date(),
  limit = 48,
): PlannedNotification[] {
  const out: PlannedNotification[] = [];

  if (prefs.cardReminders) {
    for (const p of payments) {
      if (pendingByCurrency(p).length === 0) continue;
      const pending = pendingLabel(p, money);
      if (p.days_left < 0) {
        const tomorrow = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 1);
        tomorrow.setHours(9);
        out.push({
          key: `overdue:${p.account_id}`,
          title: `⚠️ ${p.name}: pago vencido`,
          body: `Faltan ${pending}. Paga hoy para evitar intereses moratorios y reportes en buró.`,
          date: tomorrow,
          alarm: true,
          url: '/',
        });
        continue;
      }
      for (const d of [3, 1, 0]) {
        const date = addDays(atLocal(p.due_date, 9), -d);
        if (date <= now) continue;
        out.push({
          key: `due:${p.account_id}:${d}`,
          title: `💳 ${p.name} vence ${whenText(d)}`,
          body: `Paga ${pending} para no generar intereses.`,
          date,
          alarm: d <= 1,
          url: '/',
        });
      }
    }
  }

  for (const r of reminders) {
    if (!r.active) continue;
    for (const occ of nextOccurrences(r, now)) {
      for (const d of r.remind_days_before) {
        const date = addDays(occ, -d);
        date.setHours(r.remind_hour, r.remind_minute ?? 0, 0, 0);
        if (date <= now) continue;
        out.push({
          key: `rem:${r.id}:${occ.toISOString().slice(0, 10)}:${d}`,
          title: `🔔 ${r.title}${d === 0 ? '' : ` (${whenText(d)})`}`,
          body: r.amount ? `Monto: ${money(r.amount)}` : 'Recordatorio del hogar',
          date,
          alarm: r.is_alarm,
          url: '/avisos',
        });
      }
    }
  }

  return out.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Simulador de pago de deudas
// ---------------------------------------------------------------------------

export interface DebtInput {
  id: string;
  name: string;
  balance: number;
  apr: number; // % anual
  minPayment: number;
}

export interface PayoffResult {
  strategy: 'avalanche' | 'snowball';
  feasible: boolean;
  months: number;
  totalInterest: number;
  order: string[]; // nombres en el orden en que quedan liquidadas
  /** Mes a mes: cuánto pagar a cada deuda y cuánto queda en total. */
  schedule: { month: number; payments: Record<string, number>; remaining: number; paidOff: string[] }[];
}

/** Pago mínimo estimado cuando no se capturó el estado de cuenta: 5% del saldo, mínimo $200. */
export function estimateMinPayment(balance: number): number {
  return Math.min(balance, Math.max(balance * 0.05, 200));
}

export function simulatePayoff(
  debts: DebtInput[],
  monthlyBudget: number,
  strategy: 'avalanche' | 'snowball',
  maxMonths = 600,
): PayoffResult {
  const ds = debts.filter((d) => d.balance > 0.5).map((d) => ({ ...d }));
  const order: string[] = [];
  let totalInterest = 0;
  let month = 0;
  const schedule: PayoffResult['schedule'] = [];

  const priority = (a: DebtInput, b: DebtInput) =>
    strategy === 'avalanche' ? b.apr - a.apr || a.balance - b.balance : a.balance - b.balance || b.apr - a.apr;

  while (ds.some((d) => d.balance > 0.005) && month < maxMonths) {
    month++;
    // 1) Intereses del mes
    for (const d of ds) {
      if (d.balance <= 0.005) continue;
      const interest = (d.balance * d.apr) / 100 / 12;
      d.balance += interest;
      totalInterest += interest;
    }
    // 2) Mínimos
    let available = monthlyBudget;
    const payments: Record<string, number> = {};
    const before = new Set(order);
    for (const d of ds) {
      if (d.balance <= 0.005) continue;
      const pay = Math.min(d.minPayment, d.balance, available);
      d.balance -= pay;
      available -= pay;
      payments[d.id] = (payments[d.id] ?? 0) + pay;
    }
    // 3) Excedente a la deuda prioritaria (lo que se libera de las ya pagadas se suma solo)
    const targets = ds.filter((d) => d.balance > 0.005).sort(priority);
    for (const d of targets) {
      if (available <= 0) break;
      const pay = Math.min(d.balance, available);
      d.balance -= pay;
      available -= pay;
      payments[d.id] = (payments[d.id] ?? 0) + pay;
    }
    for (const d of ds) {
      if (d.balance <= 0.005 && !order.includes(d.name)) order.push(d.name);
    }
    for (const id of Object.keys(payments)) payments[id] = Math.round(payments[id] * 100) / 100;
    schedule.push({
      month,
      payments,
      remaining: Math.round(ds.reduce((a, d) => a + Math.max(d.balance, 0), 0) * 100) / 100,
      paidOff: order.filter((n) => !before.has(n)),
    });
  }

  const feasible = ds.every((d) => d.balance <= 0.005);
  return { strategy, feasible, months: month, totalInterest, order, schedule };
}

// ---------------------------------------------------------------------------
// Diagnóstico de salud financiera
// ---------------------------------------------------------------------------

export interface HealthInput {
  avgIncome: number; // promedio mensual (últimos meses con datos)
  avgSpending: number; // gastos + comisiones + intereses
  liquid: number; // débito + efectivo + ahorro
  totalDebt: number;
  totalLimit: number;
  rollovers90d: number;
  overdueCount: number;
}

export type HealthLevel = 'good' | 'warning' | 'serious' | 'critical';

export interface HealthResult {
  score: number | null;
  level: HealthLevel | null;
  savingsRate: number | null; // fracción
  emergencyMonths: number | null;
  utilization: number | null; // %
  debtToIncome: number | null; // veces el ingreso mensual
  missing: string[];
}

export function healthScore(h: HealthInput): HealthResult {
  const parts: number[] = [];
  const missing: string[] = [];
  const savingsRate = h.avgIncome > 0 ? (h.avgIncome - h.avgSpending) / h.avgIncome : null;
  const emergencyMonths = h.avgSpending > 0 ? h.liquid / h.avgSpending : null;
  const utilization = h.totalLimit > 0 ? (h.totalDebt / h.totalLimit) * 100 : null;
  const debtToIncome = h.avgIncome > 0 ? h.totalDebt / h.avgIncome : null;

  if (savingsRate === null) missing.push('ingresos');
  else parts.push(savingsRate >= 0.2 ? 25 : savingsRate >= 0.1 ? 18 : savingsRate >= 0 ? 10 : 0);

  if (utilization === null) parts.push(25);
  else parts.push(utilization < 30 ? 25 : utilization < 50 ? 15 : utilization < 80 ? 7 : 0);

  if (emergencyMonths === null) missing.push('gastos');
  else parts.push(emergencyMonths >= 3 ? 25 : emergencyMonths >= 1 ? 15 : emergencyMonths >= 0.25 ? 7 : 0);

  if (debtToIncome !== null) parts.push(debtToIncome < 1 ? 25 : debtToIncome < 2 ? 15 : debtToIncome < 4 ? 7 : 0);

  if (parts.length < 2) {
    return { score: null, level: null, savingsRate, emergencyMonths, utilization, debtToIncome, missing };
  }
  let score = (parts.reduce((a, b) => a + b, 0) / (parts.length * 25)) * 100;
  if (h.rollovers90d > 0) score -= 5;
  score -= 10 * h.overdueCount;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const level: HealthLevel = score >= 75 ? 'good' : score >= 50 ? 'warning' : score >= 30 ? 'serious' : 'critical';
  return { score, level, savingsRate, emergencyMonths, utilization, debtToIncome, missing };
}
