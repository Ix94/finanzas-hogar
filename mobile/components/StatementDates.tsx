import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { DateField } from '@/components/pickers';
import { Button, C, Card, H2, Input, Label, Muted, Row } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { isoDate, longDate, money, parseAmount } from '@/lib/format';
import { supabase } from '@/lib/supabase';

interface Statement {
  id: string;
  cut_date: string;
  due_date: string;
  no_interest_payment: number | null;
  minimum_payment: number | null;
  no_interest_payment_foreign?: number | null;
  minimum_payment_foreign?: number | null;
}

/**
 * Fechas exactas de corte y pago de un mes (vienen en el estado de cuenta).
 * Si existen, mandan sobre la regla "día de corte + N días" para alertas y alarmas.
 */
export function StatementDates({
  householdId,
  accountId,
  statementDay,
  dueDays,
  currency,
  foreignCurrency = null,
}: {
  householdId: string;
  accountId: string;
  statementDay: number | null;
  dueDays: number | null;
  currency: string;
  /** Tarjeta bimoneda: montos del estado de cuenta también en esta moneda. */
  foreignCurrency?: string | null;
}) {
  const [list, setList] = useState<Statement[]>([]);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState<string>(isoDate());
  const [due, setDue] = useState<string | null>(null);
  const [noInterest, setNoInterest] = useState('');
  const [minimum, setMinimum] = useState('');
  const [noInterestF, setNoInterestF] = useState('');
  const [minimumF, setMinimumF] = useState('');
  const [saving, setSaving] = useState(false);

  const [reload, setReload] = useState(0);
  const load = () => setReload((n) => n + 1);

  useEffect(() => {
    supabase
      .from('statements')
      .select('*')
      .eq('account_id', accountId)
      .order('cut_date', { ascending: false })
      .limit(6)
      .then(({ data }) => setList(data ?? []));
  }, [accountId, reload]);

  async function save() {
    if (!due) return Alert.alert('Fecha de pago', 'Elige la fecha límite de pago.');
    if (due < cut) return Alert.alert('Fechas', 'La fecha de pago debe ser después del corte.');
    setSaving(true);
    const { error } = await supabase.from('statements').upsert(
      {
        household_id: householdId,
        account_id: accountId,
        cut_date: cut,
        due_date: due,
        no_interest_payment: parseAmount(noInterest) || null,
        minimum_payment: parseAmount(minimum) || null,
        ...(foreignCurrency
          ? {
              no_interest_payment_foreign: parseAmount(noInterestF) || null,
              minimum_payment_foreign: parseAmount(minimumF) || null,
            }
          : {}),
      },
      { onConflict: 'account_id,cut_date' },
    );
    setSaving(false);
    if (error) return Alert.alert('No se pudo guardar', error.message);
    setOpen(false);
    setDue(null);
    setNoInterest('');
    setMinimum('');
    setNoInterestF('');
    setMinimumF('');
    load();
  }

  async function remove(s: Statement) {
    const ok = await confirmAction('Quitar fechas', `¿Quitar el corte del ${longDate(s.cut_date)}? Se vuelve a usar la regla.`, 'Quitar', true);
    if (!ok) return;
    await supabase.from('statements').delete().eq('id', s.id);
    load();
  }

  return (
    <Card>
      <H2>📅 Fechas exactas de corte y pago</H2>
      <Muted>
        Regla base: corte el día {statementDay ?? '—'} y pago {dueDays ?? '—'} días después. Si el banco mueve las fechas (fines de semana,
        feriados), captura las del estado de cuenta: mandan sobre la regla para alertas y alarmas.
      </Muted>
      {list.map((s) => (
        <Row key={s.id} style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>
              Corte {longDate(s.cut_date)} → pago {longDate(s.due_date)}
            </Text>
            {s.no_interest_payment || s.minimum_payment ? (
              <Muted>
                {s.no_interest_payment ? `Para no generar intereses: ${money(s.no_interest_payment, currency)}` : ''}
                {s.no_interest_payment && s.minimum_payment ? ' · ' : ''}
                {s.minimum_payment ? `Mínimo: ${money(s.minimum_payment, currency)}` : ''}
              </Muted>
            ) : null}
            {foreignCurrency && (s.no_interest_payment_foreign || s.minimum_payment_foreign) ? (
              <Muted>
                {s.no_interest_payment_foreign ? `Sin intereses: ${money(s.no_interest_payment_foreign, foreignCurrency)}` : ''}
                {s.no_interest_payment_foreign && s.minimum_payment_foreign ? ' · ' : ''}
                {s.minimum_payment_foreign ? `Mínimo: ${money(s.minimum_payment_foreign, foreignCurrency)}` : ''}
              </Muted>
            ) : null}
          </View>
          <Text onPress={() => remove(s)} style={{ color: C.muted, fontWeight: '600' }}>
            Quitar
          </Text>
        </Row>
      ))}
      {open ? (
        <>
          <Label>Fecha de corte</Label>
          <DateField value={cut} onChange={setCut} />
          <Label>Fecha límite de pago</Label>
          <DateField value={due} onChange={setDue} placeholder="Elegir fecha de pago" />
          <Label>Pago para no generar intereses (opcional)</Label>
          <Row>
            <Input style={{ flex: 1, minWidth: 0 }} value={noInterest} onChangeText={setNoInterest} keyboardType="decimal-pad" placeholder={currency} />
            {foreignCurrency ? (
              <Input style={{ flex: 1, minWidth: 0 }} value={noInterestF} onChangeText={setNoInterestF} keyboardType="decimal-pad" placeholder={foreignCurrency} />
            ) : null}
          </Row>
          <Label>Pago mínimo (opcional)</Label>
          <Row>
            <Input style={{ flex: 1, minWidth: 0 }} value={minimum} onChangeText={setMinimum} keyboardType="decimal-pad" placeholder={currency} />
            {foreignCurrency ? (
              <Input style={{ flex: 1, minWidth: 0 }} value={minimumF} onChangeText={setMinimumF} keyboardType="decimal-pad" placeholder={foreignCurrency} />
            ) : null}
          </Row>
          <Button title="Guardar fechas" onPress={save} loading={saving} />
          <Button title="Cancelar" onPress={() => setOpen(false)} variant="secondary" />
        </>
      ) : (
        <Button title="＋ Agregar fechas de un corte" onPress={() => setOpen(true)} variant="secondary" />
      )}
    </Card>
  );
}
