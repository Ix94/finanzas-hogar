import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { Button, C, Card, Chip, ChipRow, H2, Input, Label, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { isoDate, longDate, money, parseAmount, shortDate } from '@/lib/format';
import {
  amortize,
  CHARGE_FREQ_LABEL,
  chargesPerPeriod,
  compareExtraPayment,
  FREQ_LABEL,
  nextPaymentDates,
  totals,
  type ChargeFrequency,
} from '@/lib/loan';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { Account, Loan, LoanCharge } from '@/lib/types';

interface Data {
  account: Account | null;
  loan: Loan | null;
  charges: LoanCharge[];
  balance: number;
  paidCount: number;
}

/** Detalle de un préstamo: saldo, próxima cuota, cargos, abonos extra y tabla de amortización. */
export default function Prestamo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { household, members, version } = useApp();
  const cur = household?.currency ?? 'HNL';
  const [d, setD] = useState<Data | null>(null);
  const [reload, setReload] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [extraText, setExtraText] = useState('');
  // Cargo nuevo / en edición
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [chargeName, setChargeName] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargeFreq, setChargeFreq] = useState<ChargeFrequency>('monthly');
  const [chargeOpen, setChargeOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    Promise.all([
      supabase.from('accounts').select('*').eq('id', id).single(),
      supabase.from('loans').select('*').eq('account_id', id).maybeSingle(),
      supabase.from('loan_charges').select('*').eq('account_id', id).order('created_at'),
      supabase.from('account_balances').select('balance, balance_main').eq('account_id', id).maybeSingle(),
      supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('to_account_id', id),
    ]).then(([a, l, c, b, n]) => {
      const bal = b.data as { balance: number; balance_main?: number } | null;
      setD({
        account: a.data as Account | null,
        loan: l.data as Loan | null,
        charges: (c.data as LoanCharge[]) ?? [],
        balance: Number(bal?.balance_main ?? bal?.balance ?? 0),
        paidCount: n.count ?? 0,
      });
    });
  }, [id, reload, version]);

  if (!d) return <Loading />;
  const { account, loan, charges } = d;
  if (!account) return <Loading />;

  const lent = account.kind === 'receivable';
  const aCur = account.currency ?? cur;
  const fmt = (n: number) => money(n, aCur);
  const rate = Number(loan?.annual_rate ?? account.annual_interest_rate ?? 0);
  const freq = loan?.frequency ?? 'monthly';
  const installment = Number(loan?.installment ?? 0);
  const fixed = !!loan && loan.fixed_schedule && installment > 0 && !!loan.first_payment_date;
  const today = isoDate();
  const next = fixed ? nextPaymentDates(loan!.first_payment_date, freq, today, 1)[0] ?? null : null;
  const perPeriodCharges = chargesPerPeriod(charges, freq);
  const schedule = fixed && next ? amortize(d.balance, rate, installment, freq, next, charges) : { rows: [], neverEnds: false };
  const sums = totals(schedule.rows);
  const principal = Number(loan?.principal ?? 0);
  const progress = principal > 0 ? Math.max(0, Math.min(100, ((principal - d.balance) / principal) * 100)) : 0;
  const extra = parseAmount(extraText);
  const cmp = fixed && next && extra > 0 ? compareExtraPayment(d.balance, rate, installment, freq, next, Math.min(extra, d.balance)) : null;
  const owner = members.find((m) => m.id === account.owner_member_id)?.display_name;

  function startCharge(c?: LoanCharge) {
    setChargeId(c?.id ?? null);
    setChargeName(c?.name ?? '');
    setChargeAmount(c ? String(c.amount) : '');
    setChargeFreq(c?.frequency ?? 'monthly');
    setChargeOpen(true);
  }

  async function saveCharge() {
    const v = parseAmount(chargeAmount);
    if (!chargeName.trim() || v <= 0) return Alert.alert('Cargo', 'Escribe el nombre y el monto.');
    if (!loan || !household) return;
    const row = { household_id: household.id, account_id: loan.account_id, name: chargeName.trim(), amount: v, frequency: chargeFreq };
    const { error } = chargeId
      ? await supabase.from('loan_charges').update(row).eq('id', chargeId)
      : await supabase.from('loan_charges').insert(row);
    if (error) return Alert.alert('Error', error.message);
    setChargeOpen(false);
    setReload((n) => n + 1);
  }

  async function removeCharge(c: LoanCharge) {
    if (!(await confirmAction('Quitar cargo', `¿Quitar “${c.name}”?`, 'Quitar', true))) return;
    await supabase.from('loan_charges').delete().eq('id', c.id);
    setChargeOpen(false);
    setReload((n) => n + 1);
  }

  async function toggleCharge(c: LoanCharge) {
    await supabase.from('loan_charges').update({ active: !c.active }).eq('id', c.id);
    setReload((n) => n + 1);
  }

  const visibleRows = showAll ? schedule.rows : schedule.rows.slice(0, 12);

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: account.name }} />
      <Card>
        <Muted>
          {lent ? `Le prestaste a ${loan?.lender ?? '—'}` : `${loan?.lender ?? account.bank ?? 'Préstamo'}`}
          {owner ? ` · ${lent ? 'prestó' : 'debe'}: ${owner}` : ''}
        </Muted>
        <Text style={{ fontSize: 28, fontWeight: '800', color: lent ? C.ok : C.danger }}>{fmt(d.balance)}</Text>
        <Muted>{lent ? 'te deben' : 'saldo pendiente'}</Muted>
        {principal > 0 ? (
          <>
            <ProgressBar pct={progress} color={C.ok} mark30={false} />
            <Muted>
              {lent ? 'Cobrado' : 'Pagado'} {Math.round(progress)}% de {fmt(principal)} · {d.paidCount} {lent ? 'abono(s)' : 'pago(s)'} registrados
            </Muted>
          </>
        ) : null}
        {rate > 0 ? <Muted>Tasa {rate}% anual</Muted> : <Muted>Sin intereses</Muted>}
      </Card>

      {fixed && next ? (
        <Card>
          <H2>{lent ? 'Próximo cobro' : 'Próxima cuota'}</H2>
          <Row>
            <Text style={{ fontSize: 22, fontWeight: '800', color: C.text }}>{fmt(installment + perPeriodCharges)}</Text>
            <Muted>{longDate(next)}</Muted>
          </Row>
          <Muted>
            Cuota {FREQ_LABEL[freq]} {fmt(installment)}
            {perPeriodCharges > 0 ? ` + cargos ${fmt(perPeriodCharges)}` : ''}
            {schedule.rows[0] ? ` · de eso, interés ${fmt(schedule.rows[0].interest)} y capital ${fmt(schedule.rows[0].capital)}` : ''}
          </Muted>
          {schedule.neverEnds ? (
            <Text style={{ color: C.danger, fontWeight: '700' }}>⛔ La cuota no alcanza a cubrir el interés: el saldo nunca baja. Revisa la cuota o la tasa.</Text>
          ) : schedule.rows.length > 0 ? (
            <Muted>
              Faltan {schedule.rows.length} cuotas · terminas el {longDate(schedule.rows[schedule.rows.length - 1].date)} · intereses por pagar{' '}
              {fmt(sums.interest)}
              {sums.charges > 0 ? ` y cargos ${fmt(sums.charges)}` : ''}
            </Muted>
          ) : null}
        </Card>
      ) : (
        <Card>
          <Muted>
            {loan?.fixed_schedule === false
              ? 'Préstamo sin cuota fija: registra los abonos cuando se hagan.'
              : 'Faltan datos (cuota y fecha del primer pago) para calcular las cuotas. Toca “Editar datos”.'}
          </Muted>
        </Card>
      )}

      <Button
        title={lent ? '＋ Registrar abono que me hicieron' : '＋ Registrar pago de cuota'}
        onPress={() =>
          router.push({
            pathname: '/nuevo',
            params: lent ? { kind: 'transfer', from: account.id } : { kind: 'card_payment', to: account.id },
          })
        }
      />
      <Button title="Editar datos del préstamo" onPress={() => router.push({ pathname: '/cuenta-nueva', params: { id: account.id } })} variant="secondary" />

      {!lent && loan ? (
        <Card>
          <H2>Cargos adicionales</H2>
          <Muted>Seguros, comisiones o manejo que se cobran junto a la cuota. Se suman al pago y a los avisos.</Muted>
          {charges.map((c) => (
            <Row key={c.id} style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.active ? C.text : C.muted, fontWeight: '600' }} onPress={() => startCharge(c)}>
                  {c.name} ✏️
                </Text>
                <Muted>
                  {fmt(c.amount)} {CHARGE_FREQ_LABEL[c.frequency]}
                  {c.active ? '' : ' · pausado'}
                </Muted>
              </View>
              <Text onPress={() => toggleCharge(c)} style={{ color: C.primary, fontWeight: '600' }}>
                {c.active ? 'Pausar' : 'Activar'}
              </Text>
            </Row>
          ))}
          {chargeOpen ? (
            <>
              <Label>Nombre</Label>
              <Input value={chargeName} onChangeText={setChargeName} placeholder="Ej. Seguro de vida" />
              <Label>Monto</Label>
              <Input value={chargeAmount} onChangeText={setChargeAmount} keyboardType="decimal-pad" placeholder="0.00" />
              <Label>¿Cada cuánto?</Label>
              <ChipRow>
                {(['weekly', 'monthly', 'yearly'] as ChargeFrequency[]).map((f) => (
                  <Chip key={f} label={CHARGE_FREQ_LABEL[f]} selected={chargeFreq === f} onPress={() => setChargeFreq(f)} />
                ))}
              </ChipRow>
              {chargeFreq !== (freq === 'monthly' ? 'monthly' : 'weekly') ? (
                <Muted>Se reparte en cada cuota {FREQ_LABEL[freq]} para los cálculos (prorrateado).</Muted>
              ) : null}
              <Button title={chargeId ? 'Guardar cargo' : 'Agregar cargo'} onPress={saveCharge} />
              {chargeId ? (
                <Button title="Quitar cargo" onPress={() => removeCharge(charges.find((c) => c.id === chargeId)!)} variant="danger" />
              ) : null}
              <Button title="Cancelar" onPress={() => setChargeOpen(false)} variant="secondary" />
            </>
          ) : (
            <Button title="＋ Agregar cargo" onPress={() => startCharge()} variant="secondary" />
          )}
        </Card>
      ) : null}

      {fixed && next && !schedule.neverEnds && schedule.rows.length > 0 && !lent ? (
        <Card>
          <H2>💡 Abono extra a capital</H2>
          <Muted>¿Cuánto podrías abonar hoy además de la cuota? Compara qué te conviene pedirle al banco.</Muted>
          <Input value={extraText} onChangeText={setExtraText} keyboardType="decimal-pad" placeholder="Ej. 10,000" />
          {cmp ? (
            <View style={{ gap: 8 }}>
              <View style={{ backgroundColor: '#ecfdf5', borderRadius: 10, padding: 10, gap: 2 }}>
                <Text style={{ fontWeight: '700', color: C.text }}>A) Reducir el plazo (misma cuota)</Text>
                <Muted>
                  Terminas en {cmp.shorter.periods} cuotas en vez de {cmp.base.periods} ({shortDate(cmp.shorter.endDate)}) · ahorras{' '}
                  {fmt(cmp.shorter.saved)} en intereses
                </Muted>
              </View>
              <View style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10, gap: 2 }}>
                <Text style={{ fontWeight: '700', color: C.text }}>B) Reducir la cuota (mismo plazo)</Text>
                <Muted>
                  Cuota baja a {fmt(cmp.lower.installment)} (antes {fmt(installment)}) · ahorras {fmt(cmp.lower.saved)} en intereses
                </Muted>
              </View>
              <Muted>
                {cmp.shorter.saved >= cmp.lower.saved
                  ? `A ahorra ${fmt(cmp.shorter.saved - cmp.lower.saved)} más. B conviene si necesitas aliviar el pago mensual.`
                  : 'B ahorra más en este caso.'}{' '}
                Para registrarlo: “Registrar pago de cuota” con el monto extra todo a capital, y luego edita la cuota si el banco la cambió.
              </Muted>
            </View>
          ) : null}
        </Card>
      ) : null}

      {schedule.rows.length > 0 && !schedule.neverEnds ? (
        <Card>
          <H2>Tabla de amortización</H2>
          <Row>
            <Text style={{ flex: 1.3, color: C.muted, fontSize: 12 }}>Fecha</Text>
            <Text style={{ flex: 1, color: C.muted, fontSize: 12, textAlign: 'right' }}>Interés</Text>
            <Text style={{ flex: 1, color: C.muted, fontSize: 12, textAlign: 'right' }}>Capital</Text>
            <Text style={{ flex: 1.2, color: C.muted, fontSize: 12, textAlign: 'right' }}>Saldo</Text>
          </Row>
          {visibleRows.map((r) => (
            <Row key={r.n} style={{ paddingVertical: 2 }}>
              <Text style={{ flex: 1.3, color: C.text, fontSize: 12 }}>
                {r.n}. {shortDate(r.date)}
              </Text>
              <Text style={{ flex: 1, color: C.text, fontSize: 12, textAlign: 'right' }}>{r.interest.toFixed(2)}</Text>
              <Text style={{ flex: 1, color: C.text, fontSize: 12, textAlign: 'right' }}>{r.capital.toFixed(2)}</Text>
              <Text style={{ flex: 1.2, color: C.text, fontSize: 12, textAlign: 'right' }}>{r.balance.toFixed(2)}</Text>
            </Row>
          ))}
          {schedule.rows.length > 12 ? (
            <Text onPress={() => setShowAll(!showAll)} style={{ color: C.primary, fontWeight: '600', textAlign: 'center', paddingVertical: 6 }}>
              {showAll ? 'Ver menos ▲' : `Ver las ${schedule.rows.length} cuotas ▼`}
            </Text>
          ) : null}
          <Muted>Calculada desde el saldo actual. {perPeriodCharges > 0 ? `Cada pago suma ${fmt(perPeriodCharges)} de cargos.` : ''}</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
