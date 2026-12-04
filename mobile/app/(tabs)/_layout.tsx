import { router, Tabs } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { C } from '@/components/ui';
import { useApp } from '@/lib/session';

function TabIcon({ emoji, focused }: { emoji: string; focused: boolean }) {
  return <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.55 }}>{emoji}</Text>;
}

function icon(emoji: string) {
  return function Icon({ focused }: { focused: boolean }) {
    return <TabIcon emoji={emoji} focused={focused} />;
  };
}

function AddButton() {
  return (
    <Pressable
      accessibilityLabel="Registrar movimiento"
      onPress={() => router.push('/nuevo')}
      style={({ pressed }) => ({
        marginRight: 16,
        backgroundColor: C.primary,
        borderRadius: 999,
        paddingHorizontal: 16,
        paddingVertical: 8,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>＋ Registrar</Text>
    </Pressable>
  );
}

function ProfileTitle({ title }: { title: string }) {
  const { activeMember } = useApp();
  return (
    <Text style={{ fontSize: 17, fontWeight: '700', color: C.text }}>
      {title}
      {activeMember ? <Text style={{ color: C.muted, fontWeight: '400' }}>{`  · ${activeMember.display_name}`}</Text> : null}
    </Text>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.primary,
        headerRight: () => <AddButton />,
        sceneStyle: { backgroundColor: C.bg },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Resumen', tabBarIcon: icon('📊'), headerTitle: () => <ProfileTitle title="Resumen" /> }}
      />
      <Tabs.Screen name="movimientos" options={{ title: 'Movimientos', tabBarIcon: icon('🧾') }} />
      <Tabs.Screen name="cuentas" options={{ title: 'Tarjetas', tabBarIcon: icon('💳') }} />
      <Tabs.Screen name="hogar" options={{ title: 'Hogar', tabBarIcon: icon('🏠') }} />
    </Tabs>
  );
}
