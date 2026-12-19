import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Button, C, Card, Empty, H2, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { dualMoney, isoDate, money, shortDate, utilizationColor } from '@/lib/format';
import { pendingByCurrency, pendingLabel } from '@/lib/plan';
import { budgetColor, monthProgress } from '@/lib/budget';
import { chargesPerPeriod, nextPaymentDates } from '@/lib/loan';
import { fetchLoans } from '@/lib/loanData';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { AccountBalance, Alert, BudgetStatus, DebtOverview, PaymentStatus } from '@/lib/types';

interface Dashboard {
  balances: AccountBalance[];
  debts: DebtOverview[];
  payments: PaymentStatus[];
  alerts: Alert[];
  byCategory: { name: string; total: number }[];
  monthIncome: number;
  monthFees: number;
  budgets: BudgetStatus[];
  loans: { id: string; name: string; kind: string; currency: string; balance: number; next: string | null; due: number }[];
}

const EMPTY: Dashboard = { balances: [], debts: [], payments: [], alerts: [], byCategory: [], monthIncome: 0, monthFees: 0, budgets: [], loans: [] };

async function load(householdId: string): Promise<Dashboard> {
  const month = isoDate().slice(0, 8) + '01';
  const [balances, debts, payments, alerts, spending, cats, income, budgets, loanData] = await Promise.all([
    supabase.from('account_balances').select('*').eq('household_id', householdId),
    supabase.from('debt_overview').select('*').eq('household_id', householdId).order('utilization_pct', { ascending: false }),
    supabase.from('payment_status').select('*').eq('household_id', householdId).order('days_left'),
    supabase.from('alerts').select('*').eq('household_id', householdId).is('read_at', null).order('created_at', { ascending: false }).limit(10),
    supabase.from('monthly_spending').select('category_id, total').eq('household_id', householdId).eq('month', month),
    supabase.from('categories').select('id, name, icon').eq('household_id', householdId),
    supabase.from('transactions').select('amount_base, kind').eq('household_id', householdId).gte('occurred_on', month).in('kind', ['income', 'fee', 'interest']),
    supabase.from('budget_status').select('*').eq('household_id', householdId).order('pct', { ascending: false }),
    fetchLoans(householdId).catch(() => null),
  ]);
  const today = isoDate();
  const loans = (loanData?.accounts ?? [])
    .map((a) => {
      const l = loanData!.loans.find((x) => x.account_id === a.id);
      const balance = loanData!.balances.get(a.id) ?? 0;
      const fixed = !!l && l.fixed_schedule && !!l.installment && !!l.first_payment_date;
      const next = fixed ? nextPaymentDates(l!.first_payment_date, l!.frequency, today, 1)[0] ?? null : null;
      const ch = l ? chargesPerPeriod(loanData!.charges.filter((c) => c.account_id === a.id), l.frequency) : 0;
      return { id: a.id, name: a.name, kind: a.kind, currency: a.currency, balance, next, due: fixed ? Number(l!.installment) + ch : 0 };
    })
    .filter((x) => x.balance > 0.005);
  const catName = new Map((cats.data ?? []).map((c) => [c.id, `${c.icon ?? ''} ${c.name}`.trim()]));
  const sums = new Map<string, number>();
  for (const row of spending.data ?? []) {
    const key = row.category_id ? catName.get(row.category_id) ?? 'Otros' : 'Sin categoría';
    sums.set(key, (sums.get(key) ?? 0) + Number(row.total));
  }
  const tx = income.data ?? [];
  return {
    balances: balances.data ?? [],
    debts: debts.data ?? [],
    payments: (payments.data ?? []).filter((p) => pendingByCurrency(p).length > 0),
    alerts: alerts.data ?? [],
    byCategory: [...sums.entries()].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total),
    monthIncome: tx.filter((t) => t.kind === 'income').reduce((a, t) => a + Number(t.amount_base), 0),
    budgets: budgets.data ?? [],
    loans,
    monthFees: tx.filter((t) => t.kind !== 'income').reduce((a, t) => a + Number(t.amount_base), 0),
  };
}

export default function Resumen() {
  const { household, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, EMPTY);
  const cur = household?.currency ?? 'MXN';

  if (loading && d === EMPTY) return <Loading />;

  const totalDebt = d.debts.reduce((a, x) => a + Number(x.debt), 0);
  const totalLimit = d.debts.reduce((a, x) => a + Number(x.credit_limit ?? 0), 0);
  const globalPct = totalLimit > 0 ? (totalDebt / totalLimit) * 100 : 0;
  const liquid = d.balances
    .filter((b) => b.kind === 'debit' || b.kind === 'cash' || b.kind === 'savings')
    .reduce((a, b) => a + Number(b.balance), 0);
  const maxCat = Math.max(1, ...d.byCategory.map((c) => c.total));
  const noAccounts = d.balances.length === 0;
  const receivables = d.balances.filter((b) => b.kind === 'receivable').reduce((a, b) => a + Number(b.balance), 0);
  const assets = liquid + receivables;
  const liabilities = d.balances.filter((b) => b.kind === 'credit' || b.kind === 'loan').reduce((a, b) => a + Number(b.balance), 0);
  const net = assets - liabilities;
  const monthPct = monthProgress();
  const budgetLimit = d.budgets.reduce((a, b) => a + Number(b.monthly_limit), 0);
  const budgetSpent = d.budgets.reduce((a, b) => a + Number(b.spent), 0);
  const budgetPct = budgetLimit ? (budgetSpent / budgetLimit) * 100 : 0;

  async function markRead(id: string) {
    await supabase.from('alerts').update({ read_at: new Date().toISOString() }).eq('id', id);
    refresh();
  }

  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      {noAccounts ? (
        <Card>
          <H2>Empecemos 👋</H2>
          <Muted>Agrega las cuentas de débito y las tarjetas de crédito de la casa para ver tu panorama.</Muted>
          <Button title="Agregar cuenta o tarjeta" onPress={() => router.push('/cuenta-nueva')} />
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Kpi label="Deuda en tarjetas" value={money(totalDebt, cur)} color={totalDebt > 0 ? C.danger : C.ok} />
        <Kpi label="Disponible (débito y efectivo)" value={money(liquid, cur)} color={C.text} />
      </View>
      <Card>
        <Row>
          <H2>Uso de crédito total</H2>
          <Text style={{ fontWeight: '700', color: utilizationColor(globalPct) }}>{globalPct.toFixed(0)}%</Text>
        </Row>
        <ProgressBar pct={globalPct} color={utilizationColor(globalPct)} />
        <Muted>
          {money(totalDebt, cur)} de {money(totalLimit, cur)}. La línea gris marca el 30% recomendado.
          {d.monthIncome > 0 ? ` Deuda/ingreso del mes: ${(totalDebt / d.monthIncome).toFixed(1)}×.` : ''}
        </Muted>
        {d.monthFees > 0 ? (
          <Text style={{ color: C.danger, fontWeight: '600' }}>Intereses y comisiones este mes: {money(d.monthFees, cur)}</Text>
        ) : null}
      </Card>

      {!noAccounts ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/balance')}>
          <Card>
            <Row>
              <H2>🏛️ Balance general</H2>
              <Text style={{ color: C.primary, fontWeight: '600' }}>Ver ›</Text>
            </Row>
            <Row>
              <Muted>Activos (lo que tienen)</Muted>
              <Text style={{ color: C.ok, fontWeight: '700' }}>{money(assets, cur)}</Text>
            </Row>
            <Row>
              <Muted>Pasivos (lo que deben)</Muted>
              <Text style={{ color: C.danger, fontWeight: '700' }}>−{money(liabilities, cur)}</Text>
            </Row>
            <Row style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 6 }}>
              <Text style={{ color: C.text, fontWeight: '700' }}>Patrimonio neto</Text>
              <Text style={{ color: net >= 0 ? C.ok : C.danger, fontWeight: '800', fontSize: 16 }}>{money(net, cur)}</Text>
            </Row>
          </Card>
        </Pressable>
      ) : null}

      {!noAccounts ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/presupuestos')}>
          <Card>
            <Row>
              <H2>🎯 Presupuesto del mes</H2>
              <Text style={{ color: C.primary, fontWeight: '600' }}>{budgetLimit ? 'Editar ›' : 'Crear ›'}</Text>
            </Row>
            {budgetLimit ? (
              <>
                <Row>
                  <Text style={{ fontWeight: '800', fontSize: 18, color: budgetColor(budgetPct, monthPct) }}>{money(budgetSpent, cur)}</Text>
                  <Muted>
                    {budgetLimit - budgetSpent >= 0 ? `quedan ${money(budgetLimit - budgetSpent, cur)}` : `pasados por ${money(budgetSpent - budgetLimit, cur)}`} de{' '}
                    {money(budgetLimit, cur)}
                  </Muted>
                </Row>
                <ProgressBar pct={budgetPct} color={budgetColor(budgetPct, monthPct)} markAt={monthPct} />
                {d.budgets
                  .filter((b) => Number(b.pct) >= 80)
                  .slice(0, 3)
                  .map((b) => (
                    <Text key={b.category_id} style={{ color: Number(b.pct) >= 100 ? C.danger : C.warning, fontSize: 13 }}>
                      {Number(b.pct) >= 100 ? '⛔' : '⚠️'} {b.icon} {b.name}: {Math.round(Number(b.pct))}% ({money(b.spent, cur)} de {money(b.monthly_limit, cur)})
                    </Text>
                  ))}
                <Muted>La rayita negra marca cuánto del mes ha pasado ({Math.round(monthPct)}%).</Muted>
              </>
            ) : (
              <Muted>Pongan un tope mensual a cada categoría de gasto (súper, comida fuera, gasolina…) y les aviso al 80% y al 100%.</Muted>
            )}
          </Card>
        </Pressable>
      ) : null}

      {d.alerts.length > 0 ? (
        <Card>
          <H2>Alertas</H2>
          {d.alerts.map((a) => (
            <Pressable key={a.id} onLongPress={() => markRead(a.id)} style={{ borderLeftWidth: 4, borderLeftColor: sevColor(a.severity), paddingLeft: 10, paddingVertical: 4 }}>
              <Text style={{ fontWeight: '700', color: C.text }}>{a.title}</Text>
              <Muted>{a.body}</Muted>
              <Text onPress={() => markRead(a.id)} style={{ color: C.primary, fontSize: 13, marginTop: 2 }}>
                Entendido
              </Text>
            </Pressable>
          ))}
        </Card>
      ) : null}

      {d.payments.length > 0 ? (
        <Card>
          <H2>Próximos pagos</H2>
          {d.payments.map((p) => {
            const color = p.days_left < 0 ? C.danger : p.days_left <= 3 ? C.warning : C.text;
            return (
              <Row key={p.account_id} style={{ paddingVertical: 4 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600', color: C.text }}>{p.name}</Text>
                  <Muted>
                    {p.days_left < 0 ? `Venció el ${shortDate(p.due_date)}` : `Límite ${shortDate(p.due_date)} · ${p.days_left === 0 ? 'hoy' : `en ${p.days_left} días`}`}
                  </Muted>
                </View>
                <Text style={{ fontWeight: '700', color, textAlign: 'right', flexShrink: 1 }}>{pendingLabel(p, (n, c) => money(n, c ?? cur))}</Text>
              </Row>
            );
          })}
          <Muted>Monto para no generar intereses, menos lo que ya pagaste desde el corte.</Muted>
        </Card>
      ) : null}

      {d.loans.length > 0 ? (
        <Card>
          <H2>📄 Préstamos</H2>
          {d.loans.map((l) => (
            <Pressable key={l.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/prestamo', params: { id: l.id } })}>
              <Row style={{ paddingVertical: 4 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600', color: C.text }}>
                    {l.kind === 'receivable' ? '🤝 ' : ''}
                    {l.name}
                  </Text>
                  <Muted>
                    {l.next
                      ? `${l.kind === 'receivable' ? 'Cobro' : 'Cuota'} ${money(l.due, l.currency ?? cur)} el ${shortDate(l.next)}`
                      : l.kind === 'receivable' ? 'Te deben' : 'Sin cuota fija'}
                  </Muted>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontWeight: '700', color: l.kind === 'receivable' ? C.ok : C.danger }}>{money(l.balance, l.currency ?? cur)}</Text>
                  <Muted>{l.kind === 'receivable' ? 'te deben' : 'saldo'} ›</Muted>
                </View>
              </Row>
            </Pressable>
          ))}
        </Card>
      ) : null}

      {d.debts.length > 0 ? (
        <Card>
          <H2>Tarjetas de crédito</H2>
          {d.debts.map((x) => (
            <View key={x.account_id} style={{ gap: 4, paddingVertical: 6 }}>
              <Row>
                <Text style={{ fontWeight: '600', color: C.text, flex: 1 }}>
                  {x.name}
                  {x.additional_cards > 0 ? <Text style={{ color: C.muted, fontWeight: '400' }}>{`  · ${x.additional_cards} adicional(es)`}</Text> : null}
                </Text>
                <Text style={{ fontWeight: '700', color: utilizationColor(x.utilization_pct) }}>
                  {x.utilization_pct != null ? `${Number(x.utilization_pct).toFixed(0)}%` : '—'}
                </Text>
              </Row>
              <ProgressBar pct={Number(x.utilization_pct ?? 0)} color={utilizationColor(x.utilization_pct)} />
              <Muted>
                Debes {x.debt_main != null ? dualMoney(x.debt_main, x.currency ?? cur, x.debt_foreign, x.foreign_currency) : money(x.debt, cur)} · disponible{' '}
                {x.available_native != null ? money(x.available_native, x.credit_limit_currency ?? cur) : money(x.available, cur)} · corte {shortDate(x.next_cut)} · pago {shortDate(x.due_date)}
              </Muted>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <H2>Gasto del mes por categoría</H2>
        {d.byCategory.length === 0 ? <Empty>Sin gastos este mes.</Empty> : null}
        {d.byCategory.slice(0, 8).map((c) => (
          <View key={c.name} style={{ gap: 3 }}>
            <Row>
              <Text style={{ color: C.text }}>{c.name}</Text>
              <Text style={{ color: C.text, fontWeight: '600' }}>{money(c.total, cur)}</Text>
            </Row>
            <ProgressBar pct={(c.total / maxCat) * 100} color={C.primary} mark30={false} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}

function Kpi({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <Card style={{ flex: 1 }}>
      <Muted>{label}</Muted>
      <Text style={{ fontSize: 20, fontWeight: '700', color }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Text>
    </Card>
  );
}

function sevColor(s: Alert['severity']) {
  return s === 'danger' ? C.danger : s === 'warning' ? C.warning : C.primary;
}
