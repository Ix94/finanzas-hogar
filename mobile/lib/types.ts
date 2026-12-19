/** loan = préstamo que debo (pasivo); receivable = dinero que presté (activo). */
export type AccountKind = 'debit' | 'credit' | 'cash' | 'savings' | 'loan' | 'receivable';
export type CardRole = 'titular' | 'adicional';
export type TransactionKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'card_payment'
  | 'cash_advance'
  | 'fee'
  | 'interest'
  | 'refund';

export interface Household {
  id: string;
  name: string;
  currency: string;
  invite_code: string;
  /** Persona que creó el hogar (migración 0007). Puede editar todo. */
  founder_member_id?: string | null;
}

export interface Member {
  id: string;
  household_id: string;
  display_name: string;
  color: string;
  archived: boolean;
}

export interface Account {
  id: string;
  household_id: string;
  kind: AccountKind;
  name: string;
  bank: string | null;
  owner_member_id: string | null;
  opening_balance: number;
  /** Día al que corresponde el saldo inicial. Los movimientos anteriores se toman como ya incluidos. */
  opening_date?: string;
  credit_limit: number | null;
  statement_day: number | null;
  payment_due_days: number | null;
  annual_interest_rate: number | null;
  archived: boolean;
  /** Moneda principal de la cuenta (la del hogar, o p. ej. USD para una cuenta en dólares). */
  currency?: string;
  /** Segunda moneda de una tarjeta bimoneda (p. ej. USD). */
  foreign_currency?: string | null;
  opening_balance_foreign?: number;
  /** Moneda del límite de crédito; null = la principal. */
  credit_limit_currency?: string | null;
}

export interface Card {
  id: string;
  household_id: string;
  account_id: string;
  holder_member_id: string;
  role: CardRole;
  last4: string | null;
  nickname: string | null;
  archived: boolean;
}

export interface Category {
  id: string;
  name: string;
  icon: string | null;
  is_income: boolean;
  archived?: boolean;
}

export interface Transaction {
  id: string;
  kind: TransactionKind;
  amount: number;
  occurred_on: string;
  account_id: string;
  card_id: string | null;
  to_account_id: string | null;
  member_id: string | null;
  category_id: string | null;
  description: string | null;
  installments: number;
  receipt_path: string | null;
  is_shared?: boolean;
  created_at: string;
  currency?: string;
  /** Moneda del hogar por 1 unidad de `currency` (solo si es extranjera). */
  fx_rate?: number | null;
  to_currency?: string | null;
  to_amount?: number | null;
  amount_base?: number;
}

export interface AccountBalance {
  account_id: string;
  kind: AccountKind;
  name: string;
  bank: string | null;
  balance: number;
  credit_limit: number | null;
  currency?: string;
  foreign_currency?: string | null;
  balance_main?: number;
  balance_foreign?: number;
  credit_limit_native?: number | null;
  credit_limit_currency?: string | null;
}

export interface DebtOverview {
  account_id: string;
  name: string;
  bank: string | null;
  owner_member_id: string | null;
  debt: number;
  credit_limit: number | null;
  available: number | null;
  utilization_pct: number | null;
  last_cut: string | null;
  due_date: string | null;
  next_cut: string | null;
  additional_cards: number;
  currency?: string;
  foreign_currency?: string | null;
  debt_main?: number;
  debt_foreign?: number;
  credit_limit_native?: number | null;
  credit_limit_currency?: string | null;
  available_native?: number | null;
}

export interface PaymentStatus {
  account_id: string;
  minimum_payment?: number | null;
  name: string;
  due_date: string;
  required_payment: number;
  paid_since_cut: number;
  days_left: number;
  currency?: string;
  foreign_currency?: string | null;
  required_main?: number | null;
  required_foreign?: number | null;
  paid_main?: number | null;
  paid_foreign?: number | null;
}

export interface Alert {
  id: string;
  type: string;
  severity: 'info' | 'warning' | 'danger';
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  debit: 'Débito',
  credit: 'Crédito',
  cash: 'Efectivo',
  savings: 'Ahorro',
  loan: 'Préstamo que debo',
  receivable: 'Dinero que presté',
};

export interface Loan {
  account_id: string;
  household_id: string;
  lender: string | null;
  principal: number | null;
  annual_rate: number;
  term_periods: number | null;
  frequency: 'weekly' | 'biweekly' | 'monthly';
  first_payment_date: string | null;
  installment: number | null;
  fixed_schedule: boolean;
}

export interface LoanCharge {
  id: string;
  household_id: string;
  account_id: string;
  name: string;
  amount: number;
  frequency: 'weekly' | 'monthly' | 'yearly';
  active: boolean;
}

export const TX_KIND_LABEL: Record<TransactionKind, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  card_payment: 'Pago de tarjeta',
  cash_advance: 'Disposición de efectivo',
  fee: 'Comisión',
  interest: 'Intereses',
  refund: 'Devolución',
};

export type { ReminderLike as Reminder } from './plan';

export interface MonthlyCashflow {
  month: string;
  income: number;
  refunds: number;
  expenses: number;
  fees_interest: number;
  card_payments: number;
  personal_expenses: number;
}

export interface BudgetStatus {
  category_id: string;
  name: string;
  icon: string | null;
  monthly_limit: number;
  spent: number;
  pct: number;
}
