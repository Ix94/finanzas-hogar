import { useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';

import { FxCard } from '@/components/FxCard';
import { ResetCard } from '@/components/ResetCard';
import { SecurityCard } from '@/components/SecurityCard';
import { Button, C, Card, Chip, ChipRow, H2, Input, Label, Muted, Row, Screen } from '@/components/ui';
import { CURRENCIES, currencyInfo } from '@/lib/currencies';
import { founderId } from '@/lib/permissions';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const COLORS = ['#4f46e5', '#db2777', '#059669', '#d97706', '#0891b2', '#7c3aed', '#dc2626'];

export default function Hogar() {
  const { household, members, myMemberIds, activeMember, setActiveMember, refresh, signOut, session } = useApp();
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCurrencies, setShowCurrencies] = useState(false);
  const cur = currencyInfo(household?.currency);

  async function share() {
    if (!household) return;
    await Share.share({
      message: `Únete a “${household.name}” en Finanzas Hogar con el código ${household.invite_code}`,
    });
  }

  async function addMember() {
    if (!household || !newName.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('members').insert({
      household_id: household.id,
      display_name: newName.trim(),
      color: COLORS[members.length % COLORS.length],
    });
    setBusy(false);
    if (error) return Alert.alert('Error', error.message);
    setNewName('');
    refresh();
  }

  function changeCurrency(code: string) {
    if (!household || code === household.currency) return setShowCurrencies(false);
    const c = currencyInfo(code);
    Alert.alert(
      '¿Cambiar a ' + c.name + ' (' + c.code + ')?',
      'Cambia la moneda principal del hogar. No convierte cantidades ya registradas: los movimientos y cuentas en ' + household.currency + ' pasan a ' + code + '.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cambiar',
          onPress: async () => {
            const { data, error } = await supabase.from('households').update({ currency: code }).eq('id', household.id).select('id');
            if (error) return Alert.alert('Error', error.message);
            if (!data?.length) return Alert.alert('Sin permiso', 'Solo quien creó el hogar puede cambiar la moneda.');
            const old = household.currency;
            await supabase.from('accounts').update({ currency: code }).eq('household_id', household.id).eq('currency', old);
            await supabase.from('transactions').update({ currency: code }).eq('household_id', household.id).eq('currency', old);
            setShowCurrencies(false);
            refresh();
          },
        },
      ],
    );
  }

  async function linkToMe(id: string) {
    const { error } = await supabase.rpc('link_member_to_me', { p_member_id: id });
    if (error) Alert.alert('Error', error.message);
    else refresh();
  }

  async function unlink(id: string) {
    if (myMemberIds.length <= 1) return Alert.alert('No se puede', 'Tu cuenta debe representar al menos a una persona.');
    const { error } = await supabase.from('member_users').delete().eq('member_id', id).eq('user_id', session!.user.id);
    if (error) Alert.alert('Error', error.message);
    else refresh();
  }

  const mine = members.filter((m) => myMemberIds.includes(m.id));
  const founder = founderId(household, members);
  const iAmFounder = founder != null && myMemberIds.includes(founder);

  return (
    <Screen onRefresh={refresh} edges={['bottom']}>
      <Card>
        <H2>{household?.name}</H2>
        <Row>
          <Muted>
            Moneda: {cur.flag} {cur.name} ({cur.code})
          </Muted>
          <Chip label={showCurrencies ? 'Cerrar' : 'Cambiar'} onPress={() => setShowCurrencies(!showCurrencies)} />
        </Row>
        {showCurrencies ? (
          <ChipRow>
            {CURRENCIES.map((c) => (
              <Chip
                key={c.code}
                label={c.flag + ' ' + c.code + ' · ' + c.name}
                selected={c.code === household?.currency}
                onPress={() => changeCurrency(c.code)}
              />
            ))}
          </ChipRow>
        ) : null}
        <Label>Código de invitación</Label>
        <Row>
          <Text selectable style={{ fontSize: 28, fontWeight: '800', letterSpacing: 4, color: C.primary }}>
            {household?.invite_code}
          </Text>
          <Chip label="Compartir" onPress={share} />
        </Row>
        <Muted>Quien tenga este código y su propio correo puede ver y registrar los mismos movimientos.</Muted>
      </Card>

      <Card>
        <H2>¿Quién está usando el teléfono?</H2>
        <Muted>Si comparten este correo, cambia de perfil antes de registrar. Cada gasto queda a nombre de quien lo hizo.</Muted>
        <ChipRow>
          {mine.map((m) => (
            <Chip key={m.id} label={m.display_name} color={m.color} selected={activeMember?.id === m.id} onPress={() => setActiveMember(m.id)} />
          ))}
        </ChipRow>
      </Card>

      <Card>
        <H2>Personas del hogar</H2>
        {members.filter((m) => !m.archived).map((m) => {
          const isMine = myMemberIds.includes(m.id);
          return (
            <Row key={m.id} style={{ paddingVertical: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: m.color }} />
                <Text style={{ color: C.text, fontSize: 15 }}>
                  {m.display_name}
                  {m.id === founderId(household, members) ? ' 👑' : ''}
                </Text>
              </View>
              {isMine ? (
                <Text onPress={() => unlink(m.id)} style={{ color: C.muted, fontSize: 13 }}>
                  En este correo · quitar
                </Text>
              ) : (
                <Text onPress={() => linkToMe(m.id)} style={{ color: C.primary, fontSize: 13, fontWeight: '600' }}>
                  Usar también en este correo
                </Text>
              )}
            </Row>
          );
        })}
        <Muted>👑 Administra el hogar: puede editar y borrar movimientos de todos. Los demás, solo los suyos.</Muted>
        <Label>Agregar persona (hijos, abuelos… no necesitan correo)</Label>
        <Input value={newName} onChangeText={setNewName} placeholder="Nombre" />
        <Button title="Agregar persona" onPress={addMember} loading={busy} variant="secondary" disabled={!newName.trim()} />
      </Card>

      {household ? <FxCard householdId={household.id} base={household.currency} /> : null}

      <SecurityCard />

      {household && iAmFounder ? <ResetCard householdId={household.id} onDone={refresh} /> : null}

      <Muted style={{ textAlign: 'center' }}>Sesión: {session?.user.email}</Muted>
      <Button title="Cerrar sesión" onPress={signOut} variant="secondary" />
    </Screen>
  );
}
