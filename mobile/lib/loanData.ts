import { isoDate } from './format';
import { loanReminders } from './loan';
import { supabase } from './supabase';
import type { Loan, LoanCharge } from './types';

/** Préstamos del hogar con su cuenta y saldo, para Resumen y avisos. */
export async function fetchLoans(householdId: string) {
  const [l, c, a, b] = await Promise.all([
    supabase.from('loans').select('*').eq('household_id', householdId),
    supabase.from('loan_charges').select('*').eq('household_id', householdId),
    supabase.from('accounts').select('id, name, kind, currency, archived').eq('household_id', householdId).in('kind', ['loan', 'receivable']),
    supabase.from('account_balances').select('account_id, balance, balance_main').eq('household_id', householdId),
  ]);
  const loans = (l.data as Loan[]) ?? [];
  const charges = (c.data as LoanCharge[]) ?? [];
  const accounts = ((a.data ?? []) as { id: string; name: string; kind: string; currency: string; archived: boolean }[]).filter((x) => !x.archived);
  const balances = new Map((b.data ?? []).map((x) => [x.account_id, Number(x.balance_main ?? x.balance ?? 0)]));
  return { loans, charges, accounts, balances };
}

/** Avisos de cuota de los préstamos que se deben (no los que presté). */
export async function fetchLoanReminders(householdId: string) {
  const { loans, charges, accounts, balances } = await fetchLoans(householdId);
  const owed = accounts.filter((a) => a.kind === 'loan' && (balances.get(a.id) ?? 0) > 0);
  const names = Object.fromEntries(owed.map((a) => [a.id, a.name]));
  return loanReminders(
    loans.filter((l) => names[l.account_id]),
    charges.filter((c) => c.active),
    names,
    isoDate(),
  );
}
