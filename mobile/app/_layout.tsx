import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { BiometricGate } from '@/components/BiometricGate';
import { KeyboardRoot } from '@/components/keyboard';
import { C, Loading } from '@/components/ui';
import { AppProvider, useApp } from '@/lib/session';
import { configureNotifications } from '@/lib/notifications';
import { isConfigured } from '@/lib/supabase';

export { ErrorBoundary } from 'expo-router';

configureNotifications();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <KeyboardRoot>
      <StatusBar style="dark" />
      {isConfigured ? (
        <BiometricGate>
          <AppProvider>
            <Navigator />
          </AppProvider>
        </BiometricGate>
      ) : (
        <NotConfigured />
      )}
      </KeyboardRoot>
    </SafeAreaProvider>
  );
}

function Navigator() {
  const { loading, session, household, myMemberIds } = useApp();
  if (loading && !household) return <Loading />;

  const signedIn = !!session;
  const hasProfile = myMemberIds.length > 0;
  const ready = signedIn && !!household && hasProfile;

  return (
    <Stack screenOptions={{ headerTintColor: C.primary, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !household}>
        <Stack.Screen name="onboarding" options={{ title: 'Tu hogar', headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !!household && !hasProfile}>
        <Stack.Screen name="perfil" options={{ title: '¿Quién eres?', headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={ready}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="nuevo" options={{ title: 'Nuevo movimiento', presentation: 'modal' }} />
        <Stack.Screen name="cuenta-nueva" options={{ title: 'Cuenta', presentation: 'modal' }} />
        <Stack.Screen name="tarjeta-nueva" options={{ title: 'Plástico', presentation: 'modal' }} />
        <Stack.Screen name="categorias" options={{ title: 'Categorías' }} />
        <Stack.Screen name="balance" options={{ title: 'Balance general' }} />
        <Stack.Screen name="presupuestos" options={{ title: 'Presupuestos' }} />
        <Stack.Screen name="prestamo" options={{ title: 'Préstamo' }} />
        <Stack.Screen name="hogar" options={{ title: 'Hogar y personas' }} />
      </Stack.Protected>
    </Stack>
  );
}

function NotConfigured() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: C.bg }}>
      <Text style={{ fontSize: 22, fontWeight: '700' }}>Falta configurar Supabase</Text>
      <Text style={{ color: C.muted }}>
        Esta compilación no tiene EXPO_PUBLIC_SUPABASE_URL ni EXPO_PUBLIC_SUPABASE_ANON_KEY. Agrégalas en mobile/.env
        (desarrollo) o como secrets del repositorio en GitHub (APK) y vuelve a compilar.
      </Text>
    </View>
  );
}
