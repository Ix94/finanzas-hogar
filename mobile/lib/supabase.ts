import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { configureOffline, offlineFetch } from './offline';

// Se inyectan al compilar (archivo .env local o secrets de GitHub Actions).
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const isConfigured = SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY.length > 20;

export const supabase = createClient(
  isConfigured ? SUPABASE_URL : 'http://localhost',
  isConfigured ? SUPABASE_ANON_KEY : 'sin-configurar',
  {
    // Caché sin internet y cola de cambios (ver lib/offline.ts).
    global: { fetch: offlineFetch },
    auth: {
      // En Android/iOS la sesión se guarda con expo-sqlite (localStorage); en web, en localStorage nativo.
      storage: localStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
    },
  },
);

configureOffline({
  url: isConfigured ? SUPABASE_URL : 'http://localhost',
  key: SUPABASE_ANON_KEY,
  token: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
});

// Refresca el token solo mientras la app está en primer plano.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
