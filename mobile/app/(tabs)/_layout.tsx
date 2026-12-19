import * as Notifications from 'expo-notifications';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/components/ui';
import { notificationsSupported } from '@/lib/notifications';
import { useApp } from '@/lib/session';
import { useNotificationSync } from '@/lib/useNotificationSync';

// Alto de la barra de pestañas de React Navigation (sin contar el área segura).
const TAB_BAR_HEIGHT = 49;

function TabIcon({ emoji, focused }: { emoji: string; focused: boolean }) {
  return <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.55 }}>{emoji}</Text>;
}

function icon(emoji: string) {
  return function Icon({ focused }: { focused: boolean }) {
    return <TabIcon emoji={emoji} focused={focused} />;
  };
}

/**
 * Botón flotante para registrar: abajo a la derecha, encima de la barra de pestañas.
 * Semitransparente para no tapar lo que hay detrás; al tocarlo se ve sólido.
 */
function AddFab() {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Registrar movimiento"
      onPress={() => router.push('/nuevo')}
      hitSlop={8}
      style={({ pressed }) => ({
        position: 'absolute',
        right: 18,
        bottom: TAB_BAR_HEIGHT + insets.bottom + 18,
        width: 60,
        height: 60,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? C.primary : 'rgba(79, 70, 229, 0.72)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.6)',
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}>
      <Text allowFontScaling={false} style={{ color: '#fff', fontSize: 34, lineHeight: 38, fontWeight: '300' }}>
        ＋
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
    <View style={{ flex: 1 }}>
      {notificationsSupported ? <NotificationEffects /> : null}
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: C.primary,
          headerLeft: () => <HouseButton />,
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
      <AddFab />
    </View>
  );
}
