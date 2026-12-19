// Préstamos: cuota nivelada (sistema francés), tabla de amortización, cargos adicionales
// y comparación de abonos extra a capital. Cálculos puros, probados en Node.

export type LoanFrequency = 'weekly' | 'biweekly' | 'monthly';
export type ChargeFrequency = 'weekly' | 'monthly' | 'yearly';

export interface LoanTerms {
  annual_rate: number; // % anual
  frequency: LoanFrequency;
  installment: number | null; // cuota (capital + interés), sin cargos
  first_payment_date: string | null; // AAAA-MM-DD
  term_periods?: number | null;
  fixed_schedule?: boolean;
}

export interface ChargeLike {
  name: string;
  amount: number;
  frequency: ChargeFrequency;
  active?: boolean;
}

export interface ScheduleRow {
  n: number;
  date: string;
  interest: number;
  capital: number;
  charges: number;
  payment: number; // interés + capital + cargos
  balance: number; // saldo después del pago
}

export const PERIODS_PER_YEAR: Record<LoanFrequency, number> = { weekly: 52, biweekly: 26, monthly: 12 };
const CHARGE_PER_YEAR: Record<ChargeFrequency, number> = { weekly: 52, monthly: 12, yearly: 1 };

export const FREQ_LABEL: Record<LoanFrequency, string> = { weekly: 'semanal', biweekly: 'quincenal', monthly: 'mensual' };
export const CHARGE_FREQ_LABEL: Record<ChargeFrequency, string> = { weekly: 'semanal', monthly: 'mensual', yearly: 'anual' };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Tasa por periodo (0.48 anual mensual -> 0.04). */
export function periodRate(annualRate: number, frequency: LoanFrequency): number {
  return Number(annualRate || 0) / 100 / PERIODS_PER_YEAR[frequency];
}

/** Cuota nivelada: P·r / (1 − (1+r)^−n). Sin interés: P / n. */
export function levelInstallment(principal: number, annualRate: number, periods: number, frequency: LoanFrequency): number {
  if (!(principal > 0) || !(periods > 0)) return 0;
  const r = periodRate(annualRate, frequency);
  if (r === 0) return r2(principal / periods);
  return r2((principal * r) / (1 - Math.pow(1 + r, -periods)));
}

/** Cargos adicionales prorrateados a un periodo del préstamo (un cargo anual se reparte). */
export function chargesPerPeriod(charges: ChargeLike[], frequency: LoanFrequency): number {
  return r2(
    charges
      .filter((c) => c.active !== false)
      .reduce((a, c) => a + (Number(c.amount) * CHARGE_PER_YEAR[c.frequency]) / PERIODS_PER_YEAR[frequency], 0),
  );
}

function iso(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function parse(isoDate: string): Date {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Fecha del pago número k (0 = primer pago). Mensual conserva el día (recortado a fin de mes). */
export function paymentDate(first: string, k: number, frequency: LoanFrequency): string {
  const d = parse(first);
  if (frequency === 'monthly') {
    const day = d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + k, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, last));
    return iso(target);
  }
  d.setDate(d.getDate() + k * (frequency === 'weekly' ? 7 : 14));
  return iso(d);
}

/** Próximas fechas de pago desde hoy (incluido). */
export function nextPaymentDates(first: string | null, frequency: LoanFrequency, today: string, count = 2): string[] {
  if (!first) return [];
  const out: string[] = [];
  for (let k = 0; out.length < count && k < 2000; k++) {
    const d = paymentDate(first, k, frequency);
    if (d >= today) out.push(d);
  }
  return out;
}

/**
 * Tabla de amortización desde el saldo actual. Cada cuota paga primero el interés del
 * periodo y el resto va a capital; la última se ajusta al saldo que queda.
 */
export function amortize(
  balance: number,
  annualRate: number,
  installment: number,
  frequency: LoanFrequency,
  firstDate: string,
  charges: ChargeLike[] = [],
  maxRows = 1200,
): { rows: ScheduleRow[]; neverEnds: boolean } {
  const r = periodRate(annualRate, frequency);
  const ch = chargesPerPeriod(charges, frequency);
  const rows: ScheduleRow[] = [];
  let b = r2(balance);
  if (b <= 0) return { rows, neverEnds: false };
  if (installment <= r2(b * r)) return { rows, neverEnds: true };
  for (let k = 0; b > 0.004 && k < maxRows; k++) {
    const interest = r2(b * r);
    let capital = r2(Math.min(installment - interest, b));
    // Centavos que quedan por redondear la cuota: se absorben en este pago.
    if (b - capital < 1) capital = b;
    b = r2(b - capital);
    rows.push({ n: k + 1, date: paymentDate(firstDate, k, frequency), interest, capital, charges: ch, payment: r2(interest + capital + ch), balance: b });
  }
  return { rows, neverEnds: b > 0.004 };
}

export function totals(rows: ScheduleRow[]) {
  return rows.reduce(
    (a, x) => ({ interest: r2(a.interest + x.interest), charges: r2(a.charges + x.charges), paid: r2(a.paid + x.payment) }),
    { interest: 0, charges: 0, paid: 0 },
  );
}

/** Reparto sugerido de un pago: primero cargos, luego interés del periodo, el resto a capital. */
export function splitPayment(
  total: number,
  balance: number,
  annualRate: number,
  frequency: LoanFrequency,
  charges: ChargeLike[] = [],
): { interest: number; capital: number; charges: number } {
  const ch = Math.min(chargesPerPeriod(charges, frequency), Math.max(total, 0));
  const interest = Math.min(r2(balance * periodRate(annualRate, frequency)), Math.max(r2(total - ch), 0));
  const capital = Math.min(Math.max(r2(total - ch - interest), 0), Math.max(balance, 0));
  return { interest, capital, charges: r2(ch) };
}

export interface ExtraComparison {
  base: { periods: number; interest: number; installment: number; endDate: string | null };
  shorter: { periods: number; interest: number; installment: number; endDate: string | null; saved: number };
  lower: { periods: number; interest: number; installment: number; endDate: string | null; saved: number };
}

/** Abono extra a capital hoy: ¿reducir el plazo (misma cuota) o la cuota (mismo plazo)? */
export function compareExtraPayment(
  balance: number,
  annualRate: number,
  installment: number,
  frequency: LoanFrequency,
  nextDate: string,
  extra: number,
): ExtraComparison | null {
  const base = amortize(balance, annualRate, installment, frequency, nextDate);
  if (base.neverEnds || base.rows.length === 0) return null;
  const nb = Math.max(r2(balance - extra), 0);
  const shorter = amortize(nb, annualRate, installment, frequency, nextDate);
  const lowerInst = levelInstallment(nb, annualRate, base.rows.length, frequency);
  const lower = amortize(nb, annualRate, lowerInst, frequency, nextDate);
  const bi = totals(base.rows).interest;
  const end = (rows: ScheduleRow[]) => rows[rows.length - 1]?.date ?? null;
  return {
    base: { periods: base.rows.length, interest: bi, installment, endDate: end(base.rows) },
    shorter: { periods: shorter.rows.length, interest: totals(shorter.rows).interest, installment, endDate: end(shorter.rows), saved: r2(bi - totals(shorter.rows).interest) },
    lower: { periods: lower.rows.length, interest: totals(lower.rows).interest, installment: lowerInst, endDate: end(lower.rows), saved: r2(bi - totals(lower.rows).interest) },
  };
}

/**
 * Recordatorios de cuota para el planificador de avisos (forma de ReminderLike):
 * las próximas 2 fechas de cada préstamo, a las 9 a. m., 3 días antes, un día antes y el mismo día.
 */
export function loanReminders(
  loans: (LoanTerms & { account_id: string })[],
  charges: (ChargeLike & { account_id: string })[],
  names: Record<string, string>,
  today: string,
) {
  const out = [];
  for (const l of loans) {
    if (l.fixed_schedule === false || !l.first_payment_date || !l.installment) continue;
    const ch = chargesPerPeriod(charges.filter((c) => c.account_id === l.account_id), l.frequency);
    for (const date of nextPaymentDates(l.first_payment_date, l.frequency, today, 2)) {
      out.push({
        id: `loan:${l.account_id}:${date}`,
        title: `Cuota: ${names[l.account_id] ?? 'préstamo'}`,
        amount: r2(Number(l.installment) + ch),
        repeat: 'none' as const,
        day_of_month: null,
        due_date: date,
        remind_days_before: [3, 1, 0],
        remind_hour: 9,
        remind_minute: 0,
        is_alarm: true,
        active: true,
      });
    }
  }
  return out;
}
