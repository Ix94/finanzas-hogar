import { useSyncExternalStore } from 'react';
import { Alert, Text, View } from 'react-native';

import { describeItem, discardFailed, flushOutbox, getSyncState, subscribeSync } from '@/lib/offline';

/** Aviso de conexión: sin internet, cambios por sincronizar o cambios rechazados. */
export function OfflineBanner() {
  const s = useSyncExternalStore(subscribeSync, getSyncState, getSyncState);
  if (!s.offline && !s.pending && !s.failed.length) return null;

  if (s.failed.length && !s.offline && !s.pending) {
    return (
      <View style={[box, { backgroundColor: '#fef2f2' }]}>
        <Text
          style={{ color: '#b91c1c', fontWeight: '600', fontSize: 13 }}
          onPress={() =>
            Alert.alert(
              'Cambios que no se guardaron',
              s.failed.map((f) => `• ${describeItem(f)}: ${f.error}`).join('\n') +
                '\n\nSe hicieron sin conexión y el servidor los rechazó (por ejemplo, por permisos). Vuelve a registrarlos si hace falta.',
              [{ text: 'Cerrar' }, { text: 'Descartar aviso', style: 'destructive', onPress: discardFailed }],
            )
          }>
          ⚠️ {s.failed.length} cambio(s) hechos sin conexión no se pudieron guardar · Ver
        </Text>
      </View>
    );
  }

  const text = s.offline
    ? `📴 Sin conexión · mostrando lo último guardado${s.pending ? ` · ${s.pending} cambio(s) por sincronizar` : ''}`
    : s.syncing
      ? `🔄 Sincronizando ${s.pending} cambio(s)…`
      : `⏳ ${s.pending} cambio(s) por sincronizar · Toca para reintentar`;
  return (
    <View style={[box, { backgroundColor: s.offline ? '#fff7ed' : '#eef2ff' }]}>
      <Text style={{ color: s.offline ? '#9a3412' : '#3730a3', fontWeight: '600', fontSize: 13 }} onPress={() => void flushOutbox()}>
        {text}
      </Text>
      {s.offline ? (
        <Text style={{ color: '#9a3412', fontSize: 12 }}>
          Puedes registrar y editar movimientos; se envían solos al volver el internet. Los saldos se actualizan al sincronizar.
        </Text>
      ) : null}
    </View>
  );
}

const box = { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, gap: 2 } as const;
