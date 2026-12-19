import assert from 'node:assert/strict';
import { amortize, chargesPerPeriod, compareExtraPayment, levelInstallment, nextPaymentDates, paymentDate, splitPayment, totals } from './loan.ts';

// L 100,000 al 18% anual, 36 meses -> cuota nivelada L 3,615.24 (valor de tabla bancaria)
const cuota = levelInstallment(100000, 18, 36, 'monthly');
assert.equal(cuota, 3615.24);
const { rows, neverEnds } = amortize(100000, 18, cuota, 'monthly', '2027-01-31');
assert.equal(neverEnds, false);
assert.equal(rows.length, 36);
assert.equal(rows[0].interest, 1500); // 100000 * 1.5%
assert.equal(rows[0].capital, 2115.24);
assert.equal(rows[35].balance, 0);
assert.equal(rows[1].date, '2027-02-28', 'mensual recorta a fin de mes');
assert.ok(Math.abs(totals(rows).interest - 30148.64) < 1, 'interés total ~30,148.64');
// sin interés
assert.equal(levelInstallment(12000, 0, 12, 'monthly'), 1000);
// cuota que no cubre el interés
assert.equal(amortize(100000, 18, 1000, 'monthly', '2027-01-31').neverEnds, true);
// cargos: seguro 300 mensual + 1200 anual -> 400 por mes; 300*12/52 + 1200/52 por semana
assert.equal(chargesPerPeriod([{ name: 's', amount: 300, frequency: 'monthly' }, { name: 'a', amount: 1200, frequency: 'yearly' }], 'monthly'), 400);
assert.equal(chargesPerPeriod([{ name: 'x', amount: 50, frequency: 'weekly', active: false }], 'monthly'), 0);
// fechas
assert.equal(paymentDate('2027-01-01', 2, 'biweekly'), '2027-01-29');
assert.deepEqual(nextPaymentDates('2026-10-15', 'monthly', '2026-12-19', 2), ['2027-01-15', '2027-02-15']);
// reparto de un pago: cargos, interés, capital
assert.deepEqual(splitPayment(4015.24, 100000, 18, 'monthly', [{ name: 's', amount: 400, frequency: 'monthly' }]), { interest: 1500, capital: 2115.24, charges: 400 });
// abono extra de 20,000 hoy
const cmp = compareExtraPayment(100000, 18, cuota, 'monthly', '2027-01-31', 20000)!;
assert.equal(cmp.base.periods, 36);
assert.ok(cmp.shorter.periods < 36 && cmp.shorter.saved > cmp.lower.saved, 'reducir plazo ahorra más interés');
assert.equal(cmp.lower.periods, 36);
assert.ok(cmp.lower.installment < cuota);
console.log('OK préstamos', cmp.shorter.periods, cmp.shorter.saved, cmp.lower.installment, cmp.lower.saved);
