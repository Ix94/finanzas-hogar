import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { DataTable, GroupedBarChart } from '@/components/charts';
import { Button, C, Card, Chip, ChipRow, Empty, H2, Input, Label, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { currencyInfo } from '@/lib/currencies';
import { isoDate, money, parseAmount } from '@/lib/format';
import { estimateMinPayment, healthScore, simulatePayoff, type HealthLevel } from '@/lib/plan';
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
}

const EMPTY: Data = { cashflow: [], debts: [], balances: [], payments: [], budgets: [], categories: [], rates: {}, rollovers: 0 };

async function load(hid: string): Promise<Data> {
  const since = new Date();
  since.setDate(since.getDate() - 90);
  const [cf, debts, bal, pay, bud, cats, accs, roll] = await Promise.all([
    supabase.from('monthly_cashflow').select('*').eq('household_id', hid).order('month'),
    supabase.from('debt_overview').select('*').eq('household_id', hid),
    supabase.from('account_balances').select('*').eq('household_id', hid),
    supabase.from('payment_status').select('*').eq('household_id', hid),
    supabase.from('budget_status').select('*').eq('household_id', hid).order('pct', { ascending: false }),
    supabase.from('categories').select('*').eq('household_id', hid).eq('is_income', false).eq('archived', false).order('name'),
    supabase.from('accounts').select('id, annual_interest_rate').eq('household_id', hid).eq('kind', 'credit'),
    supabase.from('debt_rollovers').select('transaction_id', { count: 'exact', head: true }).eq('household_id', hid).gte('occurred_on', isoDate(since)),
  ]);
  return {
    cashflow: cf.data ?? [],
    debts: debts.data ?? [],
    balances: bal.data ?? [],
    payments: pay.data ?? [],
    budgets: bud.data ?? [],
    categories: cats.data ?? [],
    rates: Object.fromEntries((accs.data ?? []).map((a) => [a.id, a.annual_interest_rate])),
    rollovers: roll.count ?? 0,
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

      <DebtPlan debts={d.debts} rates={d.rates} fmt={fmt} avgIncome={avgIncome} avgSpending={avgSpending} />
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

function DebtPlan({
  debts,
  rates,
  fmt,
  avgIncome,
  avgSpending,
}: {
  debts: DebtOverview[];
  rates: Record<string, number | null>;
  fmt: (n: number) => string;
  avgIncome: number;
  avgSpending: number;
}) {
  const inputs = debts
    .filter((x) => Number(x.debt) > 0)
    .map((x) => ({
      id: x.account_id,
      name: x.name,
      balance: Number(x.debt),
      apr: Number(rates[x.account_id] ?? 60),
      minPayment: estimateMinPayment(Number(x.debt)),
      assumedRate: rates[x.account_id] == null,
    }));
  const minimums = inputs.reduce((a, x) => a + x.minPayment, 0);
  const surplus = Math.max(0, avgIncome - avgSpending);
  const suggested = Math.ceil(Math.max(minimums * 1.2, minimums + surplus * 0.5) / 100) * 100;
  const [budgetText, setBudgetText] = useState('');
  const budget = parseAmount(budgetText) || suggested;

  if (inputs.length === 0) {
    return (
      <Card>
        <H2>Plan para salir de deudas</H2>
        <Empty>Sin deudas en tarjetas. 🎉</Empty>
      </Card>
    );
  }

  const av = simulatePayoff(inputs, budget, 'avalanche');
  const sn = simulatePayoff(inputs, budget, 'snowball');
  const best = av.totalInterest <= sn.totalInterest ? av : sn;
  const doneDate = (m: number) => {
    const dt = new Date();
    dt.setMonth(dt.getMonth() + m);
    return `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
  };

  return (
    <Card>
      <H2>Plan para salir de deudas</H2>
      <Muted>
        ¿Cuánto pueden destinar al mes a tarjetas? Sugerido: {fmt(suggested)} (mínimos estimados {fmt(minimums)}
        {surplus > 0 ? ` + la mitad de lo que les sobra` : ''}).
      </Muted>
      <Input value={budgetText} onChangeText={setBudgetText} keyboardType="decimal-pad" placeholder={`${suggested}`} />
      {!av.feasible ? (
        <Text style={{ color: C.text, fontWeight: '700' }}>⛔ Con {fmt(budget)} al mes la deuda no baja: los intereses son mayores. Suban el monto.</Text>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[av, sn].map((r) => (
              <View key={r.strategy} style={{ flex: 1, borderRadius: 12, padding: 12, gap: 2, backgroundColor: r === best ? C.primarySoft : C.bg, borderWidth: r === best ? 1 : 0, borderColor: C.primary }}>
                <Text style={{ fontWeight: '700', color: C.text }}>
                  {r.strategy === 'avalanche' ? 'Avalancha' : 'Bola de nieve'} {r === best ? '★' : ''}
                </Text>
                <Muted style={{ fontSize: 12 }}>{r.strategy === 'avalanche' ? 'Primero la tasa más alta' : 'Primero la deuda más chica'}</Muted>
                <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>{r.months} meses</Text>
                <Muted>libres en {doneDate(r.months)}</Muted>
                <Muted>intereses {fmt(r.totalInterest)}</Muted>
              </View>
            ))}
          </View>
          <Text style={{ color: C.text }}>
            Orden recomendado: <Text style={{ fontWeight: '700' }}>{best.order.join(' → ')}</Text>. Paga el mínimo en todas y todo lo extra a la primera; al liquidarla, su pago pasa a la siguiente.
          </Text>
          {sn.months <= av.months && sn.totalInterest - av.totalInterest < 300 ? (
            <Muted>La bola de nieve cuesta casi lo mismo y da victorias rápidas: elijan la que les motive más.</Muted>
          ) : null}
        </>
      )}
      {inputs.some((x) => x.assumedRate) ? (
        <Muted>Se asumió 60 % anual en tarjetas sin tasa capturada. Mínimo estimado: 5 % del saldo (mín. {fmt(200)}).</Muted>
      ) : (
        <Muted>Mínimo estimado: 5 % del saldo (mín. {fmt(200)}). Simulación, no asesoría financiera profesional.</Muted>
      )}
    </Card>
  );
}
