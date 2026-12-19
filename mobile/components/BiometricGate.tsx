import { useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { Button, C, Muted } from '@/components/ui';
import { authenticate, biometricEnabled } from '@/lib/biometric';

/**
 * Bloquea la app al abrirla si este teléfono tiene la huella activada.
 * Solo al abrir (arranque en frío), como se acordó en el playtest.
 */
export function BiometricGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(biometricEnabled);

  async function unlock() {
    if (await authenticate('Desbloquear Finanzas Hogar')) setLocked(false);
  }

  // Al abrir, pide la huella una vez; si cancela, puede reintentar con el botón.
  useEffect(() => {
    if (!biometricEnabled()) return;
    authenticate('Desbloquear Finanzas Hogar').then((ok) => {
      if (ok) setLocked(false);
    });
  }, []);

  if (!locked) return <>{children}</>;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16, backgroundColor: C.bg }}>
      <Text style={{ fontSize: 56 }}>🔒</Text>
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>Finanzas Hogar está bloqueada</Text>
      <Muted style={{ textAlign: 'center' }}>Usa tu huella o el PIN del teléfono para entrar.</Muted>
      <View style={{ alignSelf: 'stretch' }}>
        <Button title="Desbloquear" onPress={unlock} />
      </View>
    </View>
  );
}
