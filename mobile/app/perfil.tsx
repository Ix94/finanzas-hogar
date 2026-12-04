import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, Chip, ChipRow, H2, Input, Label, Muted, Screen } from '@/components/ui';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** Se muestra cuando el login está en un hogar pero aún no representa a ninguna persona. */
export default function ElegirPerfil() {
  const { household, members, refresh, signOut } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function link(memberId: string) {
    setBusy(true);
    const { error } = await supabase.rpc('link_member_to_me', { p_member_id: memberId });
    setBusy(false);
    if (error) Alert.alert('Error', error.message);
    else await refresh();
  }

  async function createMe() {
    if (!household || !name.trim()) return;
    setBusy(true);
    const { data, error } = await supabase
      .from('members')
      .insert({ household_id: household.id, display_name: name.trim() })
      .select('id')
      .single();
    if (error || !data) {
      setBusy(false);
      Alert.alert('Error', error?.message ?? 'No se pudo crear');
      return;
    }
    await link(data.id);
  }

  const active = members.filter((m) => !m.archived);

  return (
    <Screen>
      <Card>
        <H2>Bienvenido a {household?.name}</H2>
        <Muted>Si ya te habían agregado (por ejemplo, usabas el correo de otra persona), elige tu nombre:</Muted>
        <ChipRow>
          {active.map((m) => (
            <Chip key={m.id} label={m.display_name} onPress={() => link(m.id)} color={m.color} />
          ))}
        </ChipRow>
      </Card>
      <Card>
        <H2>Soy alguien nuevo</H2>
        <Label>Tu nombre</Label>
        <Input value={name} onChangeText={setName} placeholder="Juan" />
        <Button title="Agregarme" onPress={createMe} loading={busy} disabled={!name.trim()} />
      </Card>
      <Button title="Cerrar sesión" onPress={signOut} variant="secondary" />
    </Screen>
  );
}
