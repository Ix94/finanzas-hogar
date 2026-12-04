import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform } from 'react-native';

import { Button, Card, Chip, ChipRow, Input, Label, Muted, Screen } from '@/components/ui';
import { parseAmount } from '@/lib/format';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { ACCOUNT_KIND_LABEL, type AccountKind } from '@/lib/types';

const KINDS: AccountKind[] = ['credit', 'debit', 'cash', 'savings', 'loan'];
const BANKS = ['BBVA', 'Banamex', 'Santander', 'Banorte', 'HSBC', 'Scotiabank', 'Nu', 'Inbursa', 'Amex', 'Otro'];

export default function CuentaNueva() {
  const { household, members, activeMember, refresh } = useApp();
  const [kind, setKind] = useState<AccountKind>('credit');
  const [name, setName] = useState('');
  const [bank, setBank] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(activeMember?.id ?? null);
  const [balance, setBalance] = useState('');
  const [limit, setLimit] = useState('');
  const [cutDay, setCutDay] = useState('');
  const [dueDays, setDueDays] = useState('20');
  const [rate, setRate] = useState('');
  const [last4, setLast4] = useState('');
  const [saving, setSaving] = useState(false);

  const isCredit = kind === 'credit';
  const hasCard = kind === 'credit' || kind === 'debit';

  async function save() {
    if (!household) return;
    const finalName = name.trim() || [bank, ACCOUNT_KIND_LABEL[kind]].filter(Boolean).join(' ');
    if (!finalName) return Alert.alert('Nombre', 'Ponle un nombre, p. ej. “BBVA Azul”.');
    const day = Number(cutDay);
    if (isCredit && !(day >= 1 && day <= 31)) return Alert.alert('Fecha de corte', 'Escribe el día de corte (1 a 31). Viene en tu estado de cuenta.');
    if (isCredit && parseAmount(limit) <= 0) return Alert.alert('Límite', 'Escribe el límite de crédito.');
    if (last4 && !/^\d{4}$/.test(last4)) return Alert.alert('Tarjeta', 'Solo los últimos 4 dígitos.');

    setSaving(true);
    try {
      const { data: acc, error } = await supabase
        .from('accounts')
        .insert({
          household_id: household.id,
          kind,
          name: finalName,
          bank: bank && bank !== 'Otro' ? bank : null,
          owner_member_id: owner,
          currency: household.currency,
          opening_balance: parseAmount(balance),
          credit_limit: isCredit ? parseAmount(limit) : null,
          statement_day: isCredit ? day : null,
          payment_due_days: isCredit ? Number(dueDays) || 20 : null,
          annual_interest_rate: isCredit || kind === 'loan' ? parseAmount(rate) || null : null,
        })
        .select('id')
        .single();
      if (error) throw error;
      if (hasCard && owner && last4) {
        const { error: cErr } = await supabase.from('cards').insert({
          household_id: household.id,
          account_id: acc.id,
          holder_member_id: owner,
          role: 'titular',
          last4,
        });
        if (cErr) throw cErr;
      }
      await refresh();
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['bottom']}>
        <Card>
          <Label>Tipo</Label>
          <ChipRow>
            {KINDS.map((k) => (
              <Chip key={k} label={ACCOUNT_KIND_LABEL[k]} selected={k === kind} onPress={() => setKind(k)} />
            ))}
          </ChipRow>
          {kind !== 'cash' ? (
            <>
              <Label>Banco</Label>
              <ChipRow>
                {BANKS.map((b) => (
                  <Chip key={b} label={b} selected={bank === b} onPress={() => setBank(b)} />
                ))}
              </ChipRow>
            </>
          ) : null}
          <Label>Nombre</Label>
          <Input value={name} onChangeText={setName} placeholder={isCredit ? 'BBVA Azul' : kind === 'cash' ? 'Cartera' : 'Nómina'} />
          <Label>Titular (dueño de la {isCredit ? 'línea de crédito' : 'cuenta'})</Label>
          <ChipRow>
            {members.filter((m) => !m.archived).map((m) => (
              <Chip key={m.id} label={m.display_name} color={m.color} selected={owner === m.id} onPress={() => setOwner(m.id)} />
            ))}
          </ChipRow>
          <Label>{isCredit || kind === 'loan' ? 'Deuda actual' : 'Saldo actual'}</Label>
          <Input value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="0.00" />
        </Card>

        {isCredit ? (
          <Card>
            <Label>Límite de crédito</Label>
            <Input value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="30,000" />
            <Label>Día de corte</Label>
            <Input value={cutDay} onChangeText={setCutDay} keyboardType="number-pad" placeholder="Ej. 15" maxLength={2} />
            <Label>Días para pagar después del corte</Label>
            <ChipRow>
              {['20', '21', '25', '28'].map((n) => (
                <Chip key={n} label={`${n} días`} selected={dueDays === n} onPress={() => setDueDays(n)} />
              ))}
            </ChipRow>
            <Input value={dueDays} onChangeText={setDueDays} keyboardType="number-pad" maxLength={2} />
            <Label>Tasa de interés anual (CAT o tasa, opcional)</Label>
            <Input value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="Ej. 65" />
          </Card>
        ) : null}

        {hasCard ? (
          <Card>
            <Label>Últimos 4 dígitos del plástico del titular (opcional)</Label>
            <Input value={last4} onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="1234" maxLength={4} />
            <Muted>Nunca escribas el número completo. Las tarjetas adicionales se agregan después desde la pestaña Tarjetas.</Muted>
          </Card>
        ) : null}

        <Button title="Guardar" onPress={save} loading={saving} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
