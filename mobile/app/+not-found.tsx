import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';

import { C } from '@/components/ui';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'No encontrado' }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 }}>
        <Text style={{ fontSize: 18, fontWeight: '700' }}>Esta pantalla no existe.</Text>
        <Link href="/" style={{ color: C.primary, fontSize: 16 }}>
          Ir al inicio
        </Link>
      </View>
    </>
  );
}
