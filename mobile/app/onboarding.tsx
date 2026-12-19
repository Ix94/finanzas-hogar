import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, ChipRow, Chip, H2, Input, Label, Muted, Screen } from '@/components/ui';
import { CURRENCIES, guessCurrency } from '@/lib/currencies';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Onboarding() {
  const { refresh, signOut, session } = useApp();
  const [houseName, setHouseName] = useState('');
  const [myName, setMyName] = useState('');
  const [currency, setCurrency] = useState(guessCurrency);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);

  async function create() {
    if (!houseName.trim() || !myName.trim()) {
      Alert.alert('Faltan datos', 'Escribe el nombre del hogar y tu nombre.');
      return;
    }
    setBusy('create');
    const { error } = await supabase.rpc('create_household', {
      p_name: houseName.trim(),
      p_member_name: myName.trim(),
      p_currency: currency,
    });
    setBusy(null);
    if (error) Alert.alert('No se pudo crear', error.message);
    else await refresh();
  }

  async function join() {
    if (code.trim().length < 6) {
      Alert.alert('Código inválido', 'Pide el código de 8 letras a quien creó el hogar.');
      return;
    }
    setBusy('join');
    const { error } = await supabase.rpc('join_household', {
      p_code: code.trim(),
    });
    setBusy(null);
    if (error) Alert.alert('No se pudo unir', error.message);
    else await refresh();
  }

  return (
    <Screen>
      <Muted>Conectado como {session?.user.email}</Muted>
      <Card>
        <H2>Crear un hogar nuevo</H2>
        <Muted>Para la primera persona de la casa.</Muted>
        <Label>Nombre del hogar</Label>
        <Input value={houseName} onChangeText={setHouseName} placeholder="Casa Flores" />
        <Label>¿Cómo te llamas?</Label>
        <Input value={myName} onChangeText={setMyName} placeholder="María" />
        <Label>Moneda</Label>
        <ChipRow>
          {CURRENCIES.map((c) => (
            <Chip
              key={c.code}
              label={c.flag + ' ' + c.code + ' · ' + c.name}
              selected={c.code === currency}
              onPress={() => setCurrency(c.code)}
            />
          ))}
        </ChipRow>
        <Button title="Crear hogar" onPress={create} loading={busy === 'create'} />
      </Card>
      <Card>
        <H2>Unirme a un hogar</H2>
        <Muted>Si alguien de tu casa ya lo creó, pídele el código (en la pestaña Hogar).</Muted>
        <Label>Código de invitación</Label>
        <Input value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" placeholder="A1B2C3D4" />
        <Muted>Después eliges quién eres entre las personas del hogar, o te agregas.</Muted>
        <Button title="Unirme" onPress={join} loading={busy === 'join'} variant="secondary" />
      </Card>
      <Button title="Cerrar sesión" onPress={signOut} variant="secondary" />
    </Screen>
  );
}
