import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { DataTable, GroupedBarChart } from '@/components/charts';
import { Button, C, Card, Chip, ChipRow, Empty, H2, Input, Label, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { currencyInfo } from '@/lib/currencies';
import { isoDate, money, parseAmount } from '@/lib/format';
import { PERIODS_PER_YEAR } from '@/lib/loan';
import { fetchLoans } from '@/lib/loanData';
import { estimateMinPayment, healthScore, simulatePayoff, type DebtInput, type HealthLevel } from '@/lib/plan';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { AccountBalance, BudgetStatus, Category, DebtOverview, MonthlyCashflow, PaymentStatus } from '@/lib/types';

// Paleta de estado: siempre con ícono + etiqueta, nunca solo color.
const STATUS: Record<HealthLevel, { color: string; soft: string; icon: string; label: string }> = {
  good: { color: '#0aac23', soft: '#ecfdf0', icon: '✅', label: 'Sana' },
  warning: { color: '#fbb315', soft: '#fffbeb', icon: '⚠️', label: 'En observación' },
  serious: { color: '#f18a59', soft: '#fff4ed', icon: '🟠', label: 'En riesgo' },
  critical: { color: '#dc3c3d', soft: '#fef2f2', icon: '⛔', label: 'Crítica' },
};
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

interface Data {
  cashflow: MonthlyCashflow[];
  debts: DebtOverview[];
  balances: AccountBalance[];
  payments: PaymentStatus[];
  budgets: BudgetStatus[];
  categories: Category[];
  rates: Record<string, number | null>;
  rollovers: number;
  loanDebts: (DebtInput & { kind: 'loan' })[];
}

const EMPTY: Data = { cashflow: [], debts: [], balances: [], payments: [], budgets: [], categories: [], rates: {}, rollovers: 0, loanDebts: [] };

async function load(hid: string): Promise<Data> {
  const since = new Date();
  since.setDate(since.getDate() - 90);
  const [cf, debts, bal, pay, bud, cats, accs, roll, loanData] = await Promise.all([
    supabase.from('monthly_cashflow').select('*').eq('household_id', hid).order('month'),
    supabase.from('debt_overview').select('*').eq('household_id', hid),
    supabase.from('account_balances').select('*').eq('household_id', hid),
    supabase.from('payment_status').select('*').eq('household_id', hid),
    supabase.from('budget_status').select('*').eq('household_id', hid).order('pct', { ascending: false }),
    supabase.from('categories').select('*').eq('household_id', hid).eq('is_income', false).eq('archived', false).order('name'),
    supabase.from('accounts').select('id, annual_interest_rate').eq('household_id', hid).eq('kind', 'credit'),
    supabase.from('debt_rollovers').select('transaction_id', { count: 'exact', head: true }).eq('household_id', hid).gte('occurred_on', isoDate(since)),
    fetchLoans(hid).catch(() => null),
  ]);
  // Préstamos que debo: la cuota (llevada a mensual) es su pago mínimo.
  const loanDebts = (loanData?.accounts ?? [])
    .filter((a) => a.kind === 'loan' && (loanData!.balances.get(a.id) ?? 0) > 0)
    .map((a) => {
      const l = loanData!.loans.find((x) => x.account_id === a.id);
      const balance = loanData!.balances.get(a.id) ?? 0;
      const perMonth = l ? PERIODS_PER_YEAR[l.frequency] / 12 : 1;
      const cuota = l?.fixed_schedule && l.installment ? Number(l.installment) * perMonth : 0;
      return { id: a.id, name: a.name, balance, apr: Number(l?.annual_rate ?? 0), minPayment: Math.min(balance, cuota), kind: 'loan' as const };
    });
  return {
    cashflow: cf.data ?? [],
    debts: debts.data ?? [],
    balances: bal.data ?? [],
    payments: pay.data ?? [],
    budgets: bud.data ?? [],
    categories: cats.data ?? [],
    rates: Object.fromEntries((accs.data ?? []).map((a) => [a.id, a.annual_interest_rate])),
    rollovers: roll.count ?? 0,
    loanDebts,
  };
}

interface Tip {
  level: HealthLevel;
  title: string;
  body: string;
}

export default function Analisis() {
  const { household, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, EMPTY);
  const cur = household?.currency ?? 'MXN';
  const fmt = (n: number) => money(n, cur);

  // ---- Flujo de los últimos 6 meses
  const months = useMemo(() => {
    const now = new Date();
    const out: { key: string; label: string; income: number; spending: number; fees: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = isoDate(dt);
      const row = d.cashflow.find((c) => c.month.slice(0, 10) === key);
      out.push({
        key,
        label: MONTHS[dt.getMonth()],
        income: Number(row?.income ?? 0) + Number(row?.refunds ?? 0),
        spending: Number(row?.expenses ?? 0) + Number(row?.fees_interest ?? 0),
        fees: Number(row?.fees_interest ?? 0),
      });
    }
    return out;
  }, [d.cashflow]);

  // Promedio: últimos 3 meses cerrados con datos; si no hay, el mes en curso.
  const closed = months.slice(2, 5).filter((m) => m.income > 0 || m.spending > 0);
  const basis = closed.length ? closed : months.slice(5);
  const avgIncome = basis.reduce((a, m) => a + m.income, 0) / basis.length;
  const avgSpending = basis.reduce((a, m) => a + m.spending, 0) / basis.length;
  const thisMonth = months[5];

  const liquid = d.balances.filter((b) => ['debit', 'cash', 'savings'].includes(b.kind)).reduce((a, b) => a + Number(b.balance), 0);
  const totalDebt = d.debts.reduce((a, x) => a + Number(x.debt), 0);
  const totalLimit = d.debts.reduce((a, x) => a + Number(x.credit_limit ?? 0), 0);
  const overdue = d.payments.filter((p) => p.days_left < 0 && Number(p.required_payment) - Number(p.paid_since_cut) > 0);

  const health = healthScore({ avgIncome, avgSpending, liquid, totalDebt, totalLimit, rollovers90d: d.rollovers, overdueCount: overdue.length });

  // ---- Recomendaciones (el "norte")
  const tips: Tip[] = [];
  for (const p of overdue) tips.push({ level: 'critical', title: `Paga hoy ${p.name}`, body: 'El pago está vencido: cada día suma intereses moratorios y puede afectar tu historial en buró.' });
  if (d.rollovers > 0)
    tips.push({ level: 'serious', title: 'Están pagando tarjetas con otras tarjetas', body: `${d.rollovers} pago(s) en 90 días. La deuda no baja, solo se mueve y se encarece. Usa el plan de abajo para pagarla con ingresos.` });
  if (health.savingsRate !== null && health.savingsRate < 0)
    tips.push({ level: 'critical', title: 'Gastan más de lo que entra', body: `En promedio salen ${fmt(avgSpending - avgIncome)} más de lo que ingresa cada mes. Revisen los grupos de gasto más altos y pongan presupuesto.` });
  else if (health.savingsRate !== null && health.savingsRate < 0.1)
    tips.push({ level: 'warning', title: 'Ahorro menor al 10 %', body: `La meta sana es ahorrar entre 10 y 20 % del ingreso (${fmt(avgIncome * 0.1)}–${fmt(avgIncome * 0.2)} al mes).` });
  if (health.utilization !== null && health.utilization >= 50)
    tips.push({ level: 'serious', title: `Uso de crédito al ${health.utilization.toFixed(0)} %`, body: 'Arriba del 50 % afecta tu historial. Congelen las adicionales y no hagan compras nuevas a crédito hasta bajar del 30 %.' });
  else if (health.utilization !== null && health.utilization >= 30)
    tips.push({ level: 'warning', title: `Uso de crédito al ${health.utilization.toFixed(0)} %`, body: 'Lo recomendable es mantenerse por debajo del 30 % del límite total.' });
  if (health.emergencyMonths !== null && health.emergencyMonths < 1)
    tips.push({ level: 'warning', title: 'Sin fondo de emergencia', body: `Primer objetivo: 1 mes de gastos (${fmt(avgSpending)}). Después, 3 meses (${fmt(avgSpending * 3)}).` });
  if (thisMonth.fees > 0)
    tips.push({ level: 'warning', title: `${fmt(thisMonth.fees)} en intereses y comisiones este mes`, body: 'Es dinero que no compra nada. Pagar el total para no generar intereses lo elimina.' });
  for (const b of d.budgets.filter((x) => Number(x.pct) >= 100))
    tips.push({ level: 'warning', title: `Presupuesto de ${b.name} rebasado`, body: `Llevan ${fmt(b.spent)} de ${fmt(b.monthly_limit)}.` });
  if (avgIncome === 0)
    tips.push({ level: 'warning', title: 'Registren sus ingresos', body: 'Con las quincenas registradas podemos calcular ahorro, capacidad de pago y un plan realista.' });
  if (tips.length === 0)
    tips.push({ level: 'good', title: 'Van por buen camino', body: 'Sin pagos vencidos, uso de crédito sano y ahorro positivo. Siguiente meta: 3 meses de fondo de emergencia.' });

  if (loading && d === EMPTY) return <Loading />;

  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      <HealthCard score={health.score} level={health.level} missing={health.missing} />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Kpi label="Ahorro" value={health.savingsRate === null ? '—' : `${Math.round(health.savingsRate * 100)} %`} hint="del ingreso" />
        <Kpi label="Fondo de emergencia" value={health.emergencyMonths === null ? '—' : `${health.emergencyMonths.toFixed(1)}`} hint="meses de gastos" />
        <Kpi label="Deuda / ingreso" value={health.debtToIncome === null ? '—' : `${health.debtToIncome.toFixed(1)}×`} hint="ingreso mensual" />
      </View>

      <Card>
        <H2>Qué hacer ahora</H2>
        {tips.map((t, i) => (
          <View key={i} style={{ borderLeftWidth: 4, borderLeftColor: STATUS[t.level].color, paddingLeft: 10, paddingVertical: 4, gap: 2 }}>
            <Text style={{ fontWeight: '700', color: C.text }}>
              {STATUS[t.level].icon} {t.title}
            </Text>
            <Muted>{t.body}</Muted>
          </View>
        ))}
      </Card>

      <Card>
        <H2>Entradas vs. salidas (6 meses)</H2>
        <Muted>Salidas = gastos + intereses y comisiones. Toca un mes para ver sus valores.</Muted>
        <GroupedBarChart data={months.map((m) => ({ label: m.label, values: [m.income, m.spending] }))} seriesNames={['Entradas', 'Salidas']} format={fmt} symbol={currencyInfo(cur).symbol} />
        <DataTable
          columns={['Mes', 'Entradas', 'Salidas', 'Balance']}
          rows={months.map((m) => ({
            key: m.key,
            cells: [m.label, fmt(m.income), fmt(m.spending), fmt(m.income - m.spending)],
            tone: [undefined, undefined, undefined, m.income - m.spending < 0 ? C.danger : undefined],
          }))}
        />
      </Card>

      <Budgets data={d} fmt={fmt} onSaved={refresh} householdId={household?.id ?? ''} />

      <DebtPlan
        debts={d.debts}
        payments={d.payments}
        loans={d.loanDebts}
        rates={d.rates}
        fmt={fmt}
        avgIncome={avgIncome}
        avgSpending={avgSpending}
        householdId={household?.id ?? ''}
      />
    </Screen>
  );
}

function HealthCard({ score, level, missing }: { score: number | null; level: HealthLevel | null; missing: string[] }) {
  if (score === null || !level) {
    return (
      <Card>
        <H2>Salud financiera</H2>
        <Muted>Aún no hay datos suficientes. Registra ingresos y gastos de al menos un mes{missing.length ? ` (faltan: ${missing.join(', ')})` : ''}.</Muted>
      </Card>
    );
  }
  const st = STATUS[level];
  return (
    <Card>
      <Muted>Salud financiera del hogar</Muted>
      <Row style={{ justifyContent: 'flex-start', alignItems: 'flex-end', gap: 12 }}>
        <Text style={{ fontSize: 56, fontWeight: '700', color: C.text, lineHeight: 60 }}>{score}</Text>
        <Text style={{ fontSize: 16, color: C.muted, marginBottom: 10 }}>/ 100</Text>
        <View style={{ marginLeft: 'auto', marginBottom: 10, backgroundColor: st.soft, borderColor: st.color, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ color: C.text, fontWeight: '700' }}>
            {st.icon} {st.label}
          </Text>
        </View>
      </Row>
      <Muted>Combina ahorro, uso de crédito, fondo de emergencia y deuda contra ingreso. Resta por pagos vencidos y deuda rodada.</Muted>
    </Card>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card style={{ flex: 1, padding: 12, gap: 2 }}>
      <Muted style={{ fontSize: 12 }}>{label}</Muted>
      <Text style={{ fontSize: 22, fontWeight: '700', color: C.text }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Text>
      <Muted style={{ fontSize: 11 }}>{hint}</Muted>
    </Card>
  );
}

function Budgets({ data, fmt, onSaved, householdId }: { data: Data; fmt: (n: number) => string; onSaved: () => void; householdId: string }) {
  const [cat, setCat] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const v = parseAmount(amount);
    if (!cat || v <= 0) return Alert.alert('Presupuesto', 'Elige una categoría y un monto mensual.');
    setBusy(true);
    const { error } = await supabase.from('budgets').upsert({ household_id: householdId, category_id: cat, monthly_limit: v });
    setBusy(false);
    if (error) return Alert.alert('Error', error.message);
    setCat(null);
    setAmount('');
    onSaved();
  }

  return (
    <Card>
      <Row>
        <H2>Presupuestos del mes</H2>
        <Text onPress={() => router.push('/presupuestos')} style={{ color: C.primary, fontWeight: '600' }}>
          Editar todos ›
        </Text>
      </Row>
      {data.budgets.length === 0 ? <Muted>Pon un tope mensual a las categorías que más se salen de control.</Muted> : null}
      {data.budgets.map((b) => {
        const pct = Number(b.pct);
        const level: HealthLevel = pct >= 100 ? 'critical' : pct >= 80 ? 'warning' : 'good';
        return (
          <View key={b.category_id} style={{ gap: 3 }}>
            <Row>
              <Text style={{ color: C.text }}>
                {b.icon} {b.name}
              </Text>
              <Text style={{ color: C.text, fontWeight: '600' }}>
                {STATUS[level].icon} {fmt(b.spent)} / {fmt(b.monthly_limit)}
              </Text>
            </Row>
            <ProgressBar pct={pct} color={STATUS[level].color} mark30={false} />
          </View>
        );
      })}
      <Label>Agregar o cambiar presupuesto</Label>
      <ChipRow>
        {data.categories.map((c) => (
          <Chip key={c.id} label={`${c.icon ?? ''} ${c.name}`} selected={cat === c.id} onPress={() => setCat(c.id)} />
        ))}
      </ChipRow>
      <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="Monto mensual" />
      <Button title="Guardar presupuesto" onPress={save} loading={busy} variant="secondary" disabled={!cat} />
    </Card>
  );
}

const PLAN_KEY = (hid: string) => `finanzas.debtPlan.${hid}`;

function DebtPlan({
  debts,
  payments,
  loans,
  rates,
  fmt,
  avgIncome,
  avgSpending,
  householdId,
}: {
  debts: DebtOverview[];
  payments: PaymentStatus[];
  loans: DebtInput[];
  rates: Record<string, number | null>;
  fmt: (n: number) => string;
  avgIncome: number;
  avgSpending: number;
  householdId: string;
}) {
  // Tarjetas: mínimo del estado de cuenta si se capturó; si no, 5% del saldo.
  const cards = debts
    .filter((x) => Number(x.debt) > 0)
    .map((x) => {
      const stmtMin = payments.find((p) => p.account_id === x.account_id)?.minimum_payment;
      return {
        id: x.account_id,
        name: x.name,
        balance: Number(x.debt),
        apr: Number(rates[x.account_id] ?? 60),
        minPayment: stmtMin ? Math.min(Number(stmtMin), Number(x.debt)) : estimateMinPayment(Number(x.debt)),
        assumedRate: rates[x.account_id] == null,
        assumedMin: !stmtMin,
      };
    });
  const inputs = [...cards, ...loans.map((l) => ({ ...l, assumedRate: false, assumedMin: false }))];
  const minimums = inputs.reduce((a, x) => a + x.minPayment, 0);
  const surplus = Math.max(0, avgIncome - avgSpending);
  const suggested = Math.ceil(Math.max(minimums * 1.2, minimums + surplus * 0.5) / 100) * 100;
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(PLAN_KEY(householdId)) ?? 'null') as { strategy: 'avalanche' | 'snowball'; budget: string } | null;
    } catch {
      return null;
    }
  })();
  const [budgetText, setBudgetText] = useState(saved?.budget ?? '');
  const [chosen, setChosen] = useState<'avalanche' | 'snowball' | null>(saved?.strategy ?? null);
  const [showAll, setShowAll] = useState(false);
  const budget = parseAmount(budgetText) || suggested;

  if (inputs.length === 0) {
    return (
      <Card>
        <H2>Plan para salir de deudas</H2>
        <Empty>Sin deudas en tarjetas ni préstamos. 🎉</Empty>
      </Card>
    );
  }

  const av = simulatePayoff(inputs, budget, 'avalanche');
  const sn = simulatePayoff(inputs, budget, 'snowball');
  const cheaper = av.totalInterest <= sn.totalInterest + 0.5 ? 'avalanche' : 'snowball';
  const same = inputs.length === 1 || (av.months === sn.months && Math.abs(av.totalInterest - sn.totalInterest) < 1 && av.order.join() === sn.order.join());
  const strategy = chosen ?? cheaper;
  const plan = strategy === 'avalanche' ? av : sn;
  const monthLabel = (m: number) => {
    const dt = new Date();
    dt.setMonth(dt.getMonth() + m - 1);
    return `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
  };

  function choose(st: 'avalanche' | 'snowball') {
    setChosen(st);
    localStorage.setItem(PLAN_KEY(householdId), JSON.stringify({ strategy: st, budget: budgetText }));
  }
  function changeBudget(t: string) {
    setBudgetText(t);
    localStorage.setItem(PLAN_KEY(householdId), JSON.stringify({ strategy: chosen ?? cheaper, budget: t }));
  }

  const first = plan.schedule[0];
  const rows = showAll ? plan.schedule : plan.schedule.slice(0, 6);

  return (
    <Card>
      <H2>Plan para salir de deudas</H2>
      <Muted>
        Cómo se usa: 1) escribe cuánto pueden pagar al mes entre todas las deudas; 2) elige un método tocándolo; 3) cada mes paga lo que dice
        “Este mes paga”.
      </Muted>
      <Label>¿Cuánto pueden pagar al mes en total?</Label>
      <Input value={budgetText} onChangeText={changeBudget} keyboardType="decimal-pad" placeholder={`${suggested}`} />
      <Muted>
        Sugerido {fmt(suggested)}: pagos mínimos {fmt(minimums)}
        {surplus > 0 ? ' + la mitad de lo que les sobra cada mes' : ''}.
      </Muted>
      {budget < minimums ? (
        <Text style={{ color: C.danger, fontWeight: '700' }}>⚠️ {fmt(budget)} no alcanza para los mínimos ({fmt(minimums)}). Paguen al menos eso para evitar mora.</Text>
      ) : null}
      {!plan.feasible ? (
        <Text style={{ color: C.text, fontWeight: '700' }}>⛔ Con {fmt(budget)} al mes la deuda no baja: los intereses son mayores. Suban el monto.</Text>
      ) : (
        <>
          {same ? (
            <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 12, gap: 2 }}>
              <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>
                {plan.months} {plan.months === 1 ? 'mes' : 'meses'} · libres en {monthLabel(plan.months)}
              </Text>
              <Muted>Intereses en total {fmt(plan.totalInterest)}</Muted>
              <Muted>
                {inputs.length === 1
                  ? 'Con una sola deuda los dos métodos (avalancha y bola de nieve) son iguales. La elección importa cuando tengan 2 o más.'
                  : 'Con estos saldos y tasas los dos métodos dan el mismo resultado.'}
              </Muted>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[av, sn].map((r) => {
                const selected = r.strategy === strategy;
                return (
                  <Pressable
                    key={r.strategy}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => choose(r.strategy)}
                    style={{ flex: 1, borderRadius: 12, padding: 12, gap: 2, backgroundColor: selected ? C.primarySoft : C.bg, borderWidth: 2, borderColor: selected ? C.primary : 'transparent' }}>
                    <Text style={{ fontWeight: '700', color: C.text }}>
                      {selected ? '◉' : '○'} {r.strategy === 'avalanche' ? 'Avalancha' : 'Bola de nieve'}
                    </Text>
                    <Muted style={{ fontSize: 12 }}>{r.strategy === 'avalanche' ? 'Primero la tasa más alta' : 'Primero la deuda más chica'}</Muted>
                    <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>{r.months} meses</Text>
                    <Muted>libres en {monthLabel(r.months)}</Muted>
                    <Muted>intereses {fmt(r.totalInterest)}</Muted>
                    {r.strategy === cheaper ? <Text style={{ color: C.ok, fontSize: 12, fontWeight: '700' }}>★ Paga menos intereses</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          )}

          {first ? (
            <View style={{ backgroundColor: '#ecfdf5', borderRadius: 12, padding: 12, gap: 4 }}>
              <Text style={{ fontWeight: '700', color: C.text }}>Este mes paga</Text>
              {inputs.map((x) => (
                <Row key={x.id}>
                  <Text style={{ color: C.text, flex: 1 }}>{x.name}</Text>
                  <Text style={{ color: C.text, fontWeight: '700' }}>{fmt(first.payments[x.id] ?? 0)}</Text>
                </Row>
              ))}
              <Muted>
                A todas al menos su mínimo; todo lo extra va a{' '}
                <Text style={{ fontWeight: '700' }}>{plan.order[0] ?? inputs[0].name}</Text>. Cuando una se liquida, su pago se suma a la siguiente.
              </Muted>
            </View>
          ) : null}

          <Label>Calendario</Label>
          <Row>
            <Text style={{ flex: 1, color: C.muted, fontSize: 12 }}>Mes</Text>
            <Text style={{ flex: 1.2, color: C.muted, fontSize: 12, textAlign: 'right' }}>Pagar</Text>
            <Text style={{ flex: 1.2, color: C.muted, fontSize: 12, textAlign: 'right' }}>Quedan</Text>
          </Row>
          {rows.map((m) => (
            <View key={m.month} style={{ paddingVertical: 2 }}>
              <Row>
                <Text style={{ flex: 1, color: C.text, fontSize: 13 }}>{monthLabel(m.month)}</Text>
                <Text style={{ flex: 1.2, color: C.text, fontSize: 13, textAlign: 'right' }}>
                  {fmt(Object.values(m.payments).reduce((a, n) => a + n, 0))}
                </Text>
                <Text style={{ flex: 1.2, color: C.text, fontSize: 13, textAlign: 'right' }}>{fmt(m.remaining)}</Text>
              </Row>
              {m.paidOff.length ? <Text style={{ color: C.ok, fontSize: 12 }}>🎉 Liquidas {m.paidOff.join(' y ')}</Text> : null}
            </View>
          ))}
          {plan.schedule.length > 6 ? (
            <Text onPress={() => setShowAll(!showAll)} style={{ color: C.primary, fontWeight: '600', textAlign: 'center', paddingVertical: 4 }}>
              {showAll ? 'Ver menos ▲' : `Ver los ${plan.schedule.length} meses ▼`}
            </Text>
          ) : null}
        </>
      )}
      <Muted>
        {inputs.some((x) => x.assumedRate) ? 'Se asumió 60 % anual en tarjetas sin tasa capturada (edítala en Tarjetas). ' : ''}
        {inputs.some((x) => x.assumedMin) ? `Mínimo estimado 5 % del saldo (mín. ${fmt(200)}) donde no hay mínimo del estado de cuenta. ` : ''}
        {loans.length ? 'Los préstamos usan su cuota como mínimo. ' : ''}
        Simulación, no asesoría financiera profesional.
      </Muted>
    </Card>
  );
}
