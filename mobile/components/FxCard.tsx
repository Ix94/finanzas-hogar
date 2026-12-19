import { useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';

import { Button, C, Card, H2, Input, Label, Muted, Row } from '@/components/ui';
import { currencyInfo } from '@/lib/currencies';
import { longDate } from '@/lib/format';
import { parseRate, saveRate, savedRate, suggestedRate, type FxRate } from '@/lib/fx';

/** Tipo de cambio del día para el hogar: automático (internet) y editable a mano. */
export function FxCard({ householdId, base }: { householdId: string; base: string }) {
  const foreign = base === 'USD' ? 'EUR' : 'USD';
  const [fx, setFx] = useState<FxRate | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    savedRate(householdId, foreign).then(setFx);
  }, [householdId, foreign, reload]);

  async function update() {
    setBusy(true);
    const r = await suggestedRate(householdId, base, foreign);
    setBusy(false);
    if (!r) return Alert.alert('Sin conexión', 'No se pudo consultar el tipo de cambio. Escríbelo a mano.');
    setReload((n) => n + 1);
  }

  async function saveManual() {
    const n = parseRate(text);
    if (!n) return Alert.alert('Tipo de cambio', 'Escribe un número, p. ej. 26.10');
    const { error } = await saveRate(householdId, foreign, n, 'manual');
    if (error) return Alert.alert('Error', error.message);
    setText('');
    setReload((x) => x + 1);
  }

  const sym = currencyInfo(base).symbol;
  return (
    <Card>
      <H2>💱 Tipo de cambio</H2>
      <Text style={{ fontSize: 22, fontWeight: '700', color: C.text }}>
        1 {foreign} = {fx ? `${sym} ${fx.rate}` : '—'}
      </Text>
      <Muted>
        {fx
          ? `${fx.source === 'manual' ? 'Escrito a mano' : 'Automático'} · ${longDate(fx.updated_at.slice(0, 10))}`
          : 'Aún no hay tipo de cambio guardado.'}
        {' '}Se usa para sumar todo en {base} (deuda total, límites compartidos y gráficas). Cada movimiento guarda el suyo.
      </Muted>
      <Button title="Actualizar desde internet" onPress={update} loading={busy} variant="secondary" />
      <Label>O escríbelo (el de tu banco)</Label>
      <Row>
        <Input style={{ flex: 1, minWidth: 0 }} value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="Ej. 26.10" />
        <Button title="Guardar" onPress={saveManual} disabled={!text.trim()} />
      </Row>
    </Card>
  );
}
