import assert from 'node:assert/strict';
import { planNotifications, nextOccurrences, simulatePayoff, healthScore, DEFAULT_PREFS, estimateMinPayment, pendingLabel } from './plan.ts';
const money = (n: number) => `$${n.toFixed(2)}`;
const now = new Date(2026, 11, 4, 10, 0); // 4 dic 2026 10:00
const r31 = { id: 'r', title: 'Renta', amount: 8000, repeat: 'monthly' as const, day_of_month: 31, due_date: null, remind_days_before: [1, 0], remind_hour: 9, is_alarm: true, active: true };
const occ = nextOccurrences(r31, new Date(2027, 1, 10));
assert.deepEqual(occ.map((d) => d.toDateString()), [new Date(2027, 1, 28).toDateString(), new Date(2027, 2, 31).toDateString()]);
const r4 = { ...r31, id: 'r4', day_of_month: 4, remind_days_before: [0] };
const p1 = planNotifications([], [r4], DEFAULT_PREFS, money, now);
assert.equal(p1[0].date.toDateString(), new Date(2027, 0, 4).toDateString(), 'salta al próximo mes');
const pay = { account_id: 'a', name: 'Banamex', due_date: '2026-12-06', required_payment: 12000, paid_since_cut: 3000, days_left: 2 };
const p2 = planNotifications([pay], [], DEFAULT_PREFS, money, now);
assert.deepEqual(p2.map((p) => [p.key, p.date.getDate(), p.alarm]), [['due:a:1', 5, true], ['due:a:0', 6, true]]);
assert.match(p2[0].body, /\$9000\.00/);
assert.equal(planNotifications([{ ...pay, paid_since_cut: 12000 }], [], DEFAULT_PREFS, money, now).length, 0);
assert.equal(planNotifications([pay], [], { ...DEFAULT_PREFS, cardReminders: false }, money, now).length, 0);
const p3 = planNotifications([{ ...pay, days_left: -1 }], [], DEFAULT_PREFS, money, now);
assert.equal(p3.length, 1); assert.equal(p3[0].date.getDate(), 5);
const debts = [
  { id: '1', name: 'Banamex', balance: 24000, apr: 65, minPayment: estimateMinPayment(24000) },
  { id: '2', name: 'Santander', balance: 6500, apr: 40, minPayment: estimateMinPayment(6500) },
];
const av = simulatePayoff(debts, 4000, 'avalanche');
const sn = simulatePayoff(debts, 4000, 'snowball');
console.log('avalancha', av.months, 'meses', av.totalInterest.toFixed(0), av.order, '| bola de nieve', sn.months, sn.totalInterest.toFixed(0), sn.order);
assert.ok(av.feasible && sn.feasible);
assert.ok(av.totalInterest <= sn.totalInterest + 0.01, 'avalancha nunca cuesta más');
assert.deepEqual(sn.order[0], 'Santander');
assert.equal(simulatePayoff(debts, 900, 'avalanche').feasible, false, 'presupuesto menor al interés no termina');
const h = healthScore({ avgIncome: 30000, avgSpending: 24000, liquid: 20000, totalDebt: 30500, totalLimit: 50000, rollovers90d: 1, overdueCount: 0 });
console.log('salud', JSON.stringify(h));
assert.equal(h.score, 49); assert.equal(h.level, 'serious');
assert.equal(healthScore({ avgIncome: 0, avgSpending: 0, liquid: 0, totalDebt: 0, totalLimit: 0, rollovers90d: 0, overdueCount: 0 }).score, null);
console.log('OK todas las pruebas');

// Minutos exactos en recordatorios (migración 0006)
{
  const now = new Date(2026, 11, 1, 8, 0);
  const plan = planNotifications([], [{ ...r31, id: 'm', remind_hour: 7, remind_minute: 45, remind_days_before: [0] }], DEFAULT_PREFS, money, now);
  assert.equal(plan[0].date.getHours(), 7);
  assert.equal(plan[0].date.getMinutes(), 45);
  console.log('OK minutos en recordatorios');
}

// Pago pendiente por moneda (tarjeta bimoneda, migración 0008)
{
  const m = (n: number, c?: string) => `${c === 'USD' ? '$' : 'L'} ${n.toFixed(2)}`;
  const p = { account_id: 'v', name: 'BAC', due_date: '2026-12-21', required_payment: 6750, paid_since_cut: 2250, days_left: 2,
    currency: 'HNL', foreign_currency: 'USD', required_main: 3000, required_foreign: 150, paid_main: 1000, paid_foreign: 50 };
  assert.equal(pendingLabel(p, m), 'L 2000.00 y $ 100.00');
  assert.equal(pendingLabel({ ...p, paid_foreign: 150 }, m), 'L 2000.00');
  assert.equal(pendingLabel({ ...p, required_main: null }, m), 'L 4500.00');
  console.log('OK pendiente por moneda');
}

// Calendario del plan: el primer mes paga mínimos y el extra va a la tasa más alta
{
  const debts = [
    { id: 'a', name: 'A', balance: 10000, apr: 60, minPayment: 500 },
    { id: 'b', name: 'B', balance: 2000, apr: 30, minPayment: 200 },
  ];
  const av = simulatePayoff(debts, 3000, 'avalanche');
  const sn = simulatePayoff(debts, 3000, 'snowball');
  assert.equal(av.schedule[0].payments.b, 200, 'avalancha: B recibe solo el mínimo');
  assert.equal(av.schedule[0].payments.a, 2800);
  assert.equal(sn.schedule[0].payments.b, 2000 + 50, 'bola de nieve: liquida B (más su interés) primero');
  assert.deepEqual(sn.schedule[0].paidOff, ['B']);
  assert.equal(av.schedule.length, av.months);
  assert.equal(av.schedule[av.months - 1].remaining, 0);
  assert.ok(av.totalInterest < sn.totalInterest);
  console.log('OK calendario del plan');
}
