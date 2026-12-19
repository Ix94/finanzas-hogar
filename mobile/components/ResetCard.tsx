import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { Button, C, Card, H2, Input, Label, Muted } from '@/components/ui';
import { authenticate, biometricAvailable } from '@/lib/biometric';
import { confirmAction } from '@/lib/confirm';
import { resetHousehold } from '@/lib/reset';

const WORD = 'BORRAR';

/**
 * Reiniciar la aplicación (solo quien creó el hogar).
 * Tres candados: confirmación, escribir BORRAR y huella. Además exige internet.
 */
export function ResetCard({ householdId, onDone }: { householdId: string; onDone: () => void }) {
  const [step, setStep] = useState<'idle' | 'typing'>('idle');
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);

  async function start() {
    const ok = await confirmAction(
      '¿Borrar todo y empezar de cero?',
      'Se borran para siempre: cuentas, tarjetas, préstamos, movimientos, estados de cuenta, presupuestos, recordatorios, avisos, fotos de recibos y tipos de cambio. Las categorías vuelven a las de fábrica.\n\n' +
        'Se conservan: el hogar, las personas, los correos vinculados y el código de invitación.\n\n' +
        'Esto afecta a TODAS las personas del hogar y no se puede deshacer.',
      'Continuar',
      true,
    );
    if (ok) {
      setWord('');
      setStep('typing');
    }
  }

  async function confirm() {
    if (word.trim().toUpperCase() !== WORD) return;
    if (!(await biometricAvailable())) {
      return Alert.alert(
        'Se necesita huella',
        'Para reiniciar la aplicación, este teléfono debe tener una huella (o rostro) registrada. Configúrala en los ajustes del teléfono y vuelve a intentarlo.',
      );
    }
    if (!(await authenticate('Confirma con tu huella para borrar todo', true))) {
      return Alert.alert('No se borró nada', 'No se confirmó la huella.');
    }
    setBusy(true);
    try {
      const r = await resetHousehold(householdId);
      setStep('idle');
      setWord('');
      onDone();
      router.replace('/');
      const fotos =
        r.fotosPendientes > 0
          ? `\n\n${r.fotosPendientes} fotos de recibos no se pudieron borrar; vuelve a intentarlo más tarde desde aquí.`
          : r.fotosPendientes < 0
            ? '\n\nNo se pudieron borrar las fotos de recibos; vuelve a intentarlo más tarde desde aquí.'
            : '';
      Alert.alert(
        'Listo: empezamos de cero',
        `Se borraron ${r.cuentas} cuentas y ${r.movimientos} movimientos.${fotos}\n\nAhora agrega tus cuentas en la pestaña Cuentas.`,
      );
    } catch (e) {
      Alert.alert('No se borró nada', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>Reiniciar la aplicación</H2>
      <Muted>
        Borra todos los datos de dinero del hogar para volver a ingresarlos desde cero. Las personas y sus correos se
        quedan. Necesita internet y tu huella.
      </Muted>
      {step === 'idle' ? (
        <Button title="Borrar todo y empezar de cero" variant="danger" onPress={start} />
      ) : (
        <>
          <Label>
            Para confirmar escribe <Text style={{ fontWeight: '800', color: C.danger }}>{WORD}</Text>
          </Label>
          <Input value={word} onChangeText={setWord} placeholder={WORD} autoCapitalize="characters" autoCorrect={false} />
          <Button
            title="Confirmar con huella y borrar todo"
            variant="danger"
            onPress={confirm}
            loading={busy}
            disabled={word.trim().toUpperCase() !== WORD}
          />
          <Button title="Cancelar" variant="secondary" onPress={() => setStep('idle')} disabled={busy} />
        </>
      )}
    </Card>
  );
}
