import * as Notifications from 'expo-notifications';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';

import { C } from '@/components/ui';
import { notificationsSupported } from '@/lib/notifications';
import { useApp } from '@/lib/session';
import { useNotificationSync } from '@/lib/useNotificationSync';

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
        paddingHorizontal: 14,
        paddingVertical: 8,
        opacity: pressed ? 0.8 : 1,
      })}>
      {/* Con letra del sistema grande el texto se partía en dos líneas: se limita el
          crecimiento y se fuerza una sola línea. */}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
        ＋ Registrar
      </Text>
    </Pressable>
  );
}

/** Botón de la casa: muestra quién está usando el teléfono y abre Hogar y personas. */
function HouseButton() {
  const { activeMember } = useApp();
  return (
    <Pressable
      accessibilityLabel="Hogar y personas"
      onPress={() => router.push('/hogar')}
      style={({ pressed }) => ({ marginLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ fontSize: 20 }} maxFontSizeMultiplier={1.15}>
        👥
      </Text>
      {activeMember ? (
        <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: C.muted, fontSize: 13, maxWidth: 72 }}>
          {activeMember.display_name}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Al tocar una notificación, abre la pantalla que corresponde. */
function useNotificationRouting() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
  }, [response]);
}

function NotificationEffects() {
  useNotificationSync();
  useNotificationRouting();
  return null;
}

export default function TabLayout() {
  return (
    <>
      {notificationsSupported ? <NotificationEffects /> : null}
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: C.primary,
          headerLeft: () => <HouseButton />,
          headerRight: () => <AddButton />,
          headerTitleAlign: 'center',
          headerTitleAllowFontScaling: false,
          sceneStyle: { backgroundColor: C.bg },
        }}>
        <Tabs.Screen name="index" options={{ title: 'Resumen', tabBarIcon: icon('📊') }} />
        <Tabs.Screen name="movimientos" options={{ title: 'Movimientos', tabBarIcon: icon('🧾') }} />
        <Tabs.Screen name="analisis" options={{ title: 'Análisis', tabBarIcon: icon('📈') }} />
        <Tabs.Screen name="avisos" options={{ title: 'Avisos', tabBarIcon: icon('🔔') }} />
        <Tabs.Screen name="cuentas" options={{ title: 'Tarjetas', tabBarIcon: icon('💳') }} />
      </Tabs>
    </>
  );
}
