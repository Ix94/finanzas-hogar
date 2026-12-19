import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';

import { C, Card, H2, Muted } from '@/components/ui';
import { authenticate, biometricAvailable, biometricEnabled, setBiometricEnabled } from '@/lib/biometric';

/** Activar/desactivar la huella en ESTE teléfono. */
export function SecurityCard() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [on, setOn] = useState(biometricEnabled);

  useEffect(() => {
    biometricAvailable().then(setAvailable);
  }, []);

  if (Platform.OS === 'web') return null;

  async function toggle() {
    // Tanto para activar como para desactivar se confirma que es el dueño del teléfono.
    const ok = await authenticate(on ? 'Confirma para quitar la huella' : 'Confirma para activar la huella');
    if (!ok) return;
    setBiometricEnabled(!on);
    setOn(!on);
    if (!on) Alert.alert('Huella activada', 'Se pedirá al abrir la app y antes de editar o borrar movimientos.');
  }

  return (
    <Card>
      <H2>🔒 Seguridad de este teléfono</H2>
      {available === false ? (
        <Muted>Este teléfono no tiene huella o rostro registrado. Configúralo en Ajustes → Seguridad del teléfono y vuelve aquí.</Muted>
      ) : (
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={toggle} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>Pedir huella</Text>
            <Muted>Al abrir la app y antes de editar o borrar movimientos. Si falla, sirve el PIN o patrón del teléfono.</Muted>
          </View>
          <View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: on ? C.primary : '#d1d5db', alignItems: on ? 'flex-end' : 'flex-start' }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' }} />
          </View>
        </Pressable>
      )}
      <Muted>Es solo para este teléfono: cada persona decide en el suyo.</Muted>
    </Card>
  );
}
