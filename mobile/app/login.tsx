import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';

import { Button, C, Card, H1, Input, Label, Muted, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';

export default function Login() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit() {
    setNotice(null);
    if (!email.includes('@') || password.length < 6) {
      Alert.alert('Revisa tus datos', 'Escribe un correo válido y una contraseña de al menos 6 caracteres.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (!data.session) {
          setNotice('Te enviamos un correo para confirmar tu cuenta. Ábrelo y después entra aquí.');
          setMode('signin');
        }
      }
    } catch (e) {
      Alert.alert('No se pudo continuar', traducir((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email.includes('@')) {
      Alert.alert('Escribe tu correo', 'Primero escribe el correo de tu cuenta.');
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    if (error) Alert.alert('Error', traducir(error.message));
    else setNotice('Te enviamos un correo para restablecer tu contraseña.');
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']}>
        <View style={{ height: 32 }} />
        <Text style={{ fontSize: 44 }}>🏠💳</Text>
        <H1>Finanzas Hogar</H1>
        <Muted>Los gastos, tarjetas y deudas de toda la casa en un solo lugar.</Muted>
        <Card style={{ marginTop: 12 }}>
          <Label>Correo</Label>
          <Input
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="tucorreo@ejemplo.com"
          />
          <Label>Contraseña</Label>
          <Input
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder="Mínimo 6 caracteres"
            onSubmitEditing={submit}
          />
          <View style={{ height: 8 }} />
          <Button title={mode === 'signin' ? 'Entrar' : 'Crear cuenta'} onPress={submit} loading={busy} />
          {notice ? <Text style={{ color: C.ok, marginTop: 4 }}>{notice}</Text> : null}
          <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')} style={{ paddingVertical: 10 }}>
            <Text style={{ color: C.primary, textAlign: 'center', fontWeight: '600' }}>
              {mode === 'signin' ? '¿Primera vez? Crea tu cuenta' : 'Ya tengo cuenta, quiero entrar'}
            </Text>
          </Pressable>
          {mode === 'signin' ? (
            <Pressable onPress={forgot}>
              <Text style={{ color: C.muted, textAlign: 'center' }}>Olvidé mi contraseña</Text>
            </Pressable>
          ) : null}
        </Card>
        <Muted style={{ textAlign: 'center' }}>
          ¿Comparten un correo en el teléfono? Usen la misma cuenta: dentro de la app cada persona tiene su perfil.
        </Muted>
      </Screen>
    </KeyboardAvoidingView>
  );
}

function traducir(msg: string): string {
  if (/invalid login credentials/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(msg)) return 'Confirma tu correo con el enlace que te enviamos.';
  if (/already registered/i.test(msg)) return 'Ese correo ya tiene cuenta. Entra con tu contraseña.';
  if (/network|fetch/i.test(msg)) return 'Sin conexión. Revisa tu internet.';
  return msg;
}
