import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Button, C, Card, Chip, ChipRow, H2, Input, Label, Muted, Screen } from '@/components/ui';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { Account, CardRole } from '@/lib/types';

export default function TarjetaNueva() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const { household, members, refresh } = useApp();
  const [account, setAccount] = useState<Account | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const [role, setRole] = useState<CardRole>('titular');
  const [last4, setLast4] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase
      .from('accounts')
      .select('*')
      .eq('id', accountId)
      .single()
      .then(({ data }) => setAccount(data));
  }, [accountId]);

  function chooseHolder(id: string) {
    setHolder(id);
    // Si el portador no es el titular de la línea, es una adicional.
    setRole(account?.owner_member_id && id !== account.owner_member_id ? 'adicional' : 'titular');
  }

  async function save() {
    if (!household || !account || !holder) return Alert.alert('Portador', '¿Quién trae este plástico?');
    if (!/^\d{4}$/.test(last4)) return Alert.alert('Tarjeta', 'Escribe los últimos 4 dígitos.');
    setSaving(true);
    const { error } = await supabase.from('cards').insert({
      household_id: household.id,
      account_id: account.id,
      holder_member_id: holder,
      role,
      last4,
    });
    setSaving(false);
    if (error) return Alert.alert('Error', error.message);
    await refresh();
    router.back();
  }

  const ownerName = members.find((m) => m.id === account?.owner_member_id)?.display_name;

  return (
    <Screen edges={['bottom']}>
      <Card>
        <H2>{account?.name ?? '…'}</H2>
        <Muted>Titular de la línea: {ownerName ?? '—'}</Muted>
        <Label>¿Quién trae este plástico?</Label>
        <ChipRow>
          {members.filter((m) => !m.archived).map((m) => (
            <Chip key={m.id} label={m.display_name} color={m.color} selected={holder === m.id} onPress={() => chooseHolder(m.id)} />
          ))}
        </ChipRow>
        {account?.kind === 'credit' ? (
          <>
            <Label>Tipo de tarjeta</Label>
            <ChipRow>
              <Chip label="Titular" selected={role === 'titular'} onPress={() => setRole('titular')} />
              <Chip label="Adicional" selected={role === 'adicional'} onPress={() => setRole('adicional')} color={C.warning} />
            </ChipRow>
            {role === 'adicional' ? (
              <Muted>Gasta contra el límite de {ownerName ?? 'el titular'}. La deuda es del titular, pero verás cuánto gastó cada quien.</Muted>
            ) : null}
          </>
        ) : null}
        <Label>Últimos 4 dígitos</Label>
        <Input value={last4} onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="1234" maxLength={4} />
      </Card>
      <Button title="Guardar plástico" onPress={save} loading={saving} />
    </Screen>
  );
}
