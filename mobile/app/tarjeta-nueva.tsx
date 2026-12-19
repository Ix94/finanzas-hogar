import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Button, C, Card, Chip, ChipRow, H2, Input, Label, Loading, Muted, Screen } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { Account, Card as CardT, CardRole } from '@/lib/types';

/** Agregar un plástico a una cuenta (`?accountId=`) o editarlo (`?cardId=`). */
export default function TarjetaForm() {
  const params = useLocalSearchParams<{ accountId?: string; cardId?: string }>();
  const editing = !!params.cardId;
  const { household, members, refresh } = useApp();
  const [account, setAccount] = useState<Account | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const [role, setRole] = useState<CardRole>('titular');
  const [last4, setLast4] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      let accountId = params.accountId;
      if (params.cardId) {
        const { data } = await supabase.from('cards').select('*').eq('id', params.cardId).single();
        const c = data as CardT | null;
        if (c) {
          accountId = c.account_id;
          setHolder(c.holder_member_id);
          setRole(c.role);
          setLast4(c.last4 ?? '');
        }
      }
      if (accountId) {
        const { data } = await supabase.from('accounts').select('*').eq('id', accountId).single();
        setAccount(data);
      }
    })();
  }, [params.accountId, params.cardId]);

  function chooseHolder(id: string) {
    setHolder(id);
    // Si el portador no es el titular de la línea, es una adicional.
    setRole(account?.owner_member_id && id !== account.owner_member_id ? 'adicional' : 'titular');
  }

  async function save() {
    if (!household || !account || !holder) return Alert.alert('Portador', '¿Quién trae este plástico?');
    if (!/^\d{4}$/.test(last4)) return Alert.alert('Tarjeta', 'Escribe los últimos 4 dígitos.');
    setSaving(true);
    const row = { holder_member_id: holder, role, last4 };
    const { error } = editing
      ? await supabase.from('cards').update(row).eq('id', params.cardId)
      : await supabase.from('cards').insert({ ...row, household_id: household.id, account_id: account.id });
    setSaving(false);
    if (error) return Alert.alert('Error', error.message);
    await refresh();
    router.back();
  }

  /** Con movimientos se archiva (conserva el historial); sin movimientos se borra. */
  async function removeCard() {
    if (!params.cardId) return;
    const { count } = await supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('card_id', params.cardId);
    if ((count ?? 0) > 0) {
      const ok = await confirmAction(
        'Archivar plástico',
        `Tiene ${count} movimiento(s). Se archiva: deja de aparecer al registrar, pero el historial se conserva.`,
        'Archivar',
        true,
      );
      if (!ok) return;
      const { error } = await supabase.from('cards').update({ archived: true }).eq('id', params.cardId);
      if (error) return Alert.alert('Error', error.message);
    } else {
      const ok = await confirmAction('Eliminar plástico', `¿Eliminar ••${last4}? No tiene movimientos.`, 'Eliminar', true);
      if (!ok) return;
      const { error } = await supabase.from('cards').delete().eq('id', params.cardId);
      if (error) return Alert.alert('Error', error.message);
    }
    await refresh();
    router.back();
  }

  if (!account) return <Loading />;
  const ownerName = members.find((m) => m.id === account.owner_member_id)?.display_name;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: editing ? 'Editar plástico' : 'Nuevo plástico' }} />
      <Card>
        <H2>{account.name}</H2>
        <Muted>Titular de la línea: {ownerName ?? '—'}</Muted>
        <Label>¿Quién trae este plástico?</Label>
        <ChipRow>
          {members.filter((m) => !m.archived).map((m) => (
            <Chip key={m.id} label={m.display_name} color={m.color} selected={holder === m.id} onPress={() => chooseHolder(m.id)} />
          ))}
        </ChipRow>
        {account.kind === 'credit' ? (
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
      <Button title={editing ? 'Guardar cambios' : 'Guardar plástico'} onPress={save} loading={saving} />
      {editing ? <Button title="Archivar o eliminar plástico" onPress={removeCard} variant="secondary" /> : null}
    </Screen>
  );
}
