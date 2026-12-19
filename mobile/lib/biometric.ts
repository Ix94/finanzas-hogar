import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

/**
 * Huella / rostro del teléfono. La huella nunca sale del teléfono: Android solo responde
 * "sí, es el dueño". Si falla, se puede usar el PIN o patrón del teléfono.
 * La opción es por teléfono (no por hogar): cada persona decide en el suyo.
 */
const KEY = 'finanzas.biometric';

export function biometricEnabled(): boolean {
  return Platform.OS !== 'web' && localStorage.getItem(KEY) === '1';
}

export function setBiometricEnabled(on: boolean) {
  localStorage.setItem(KEY, on ? '1' : '0');
}

/** ¿El teléfono tiene lector y hay una huella o rostro registrado? */
export async function biometricAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
    return hw && enrolled;
  } catch {
    return false;
  }
}

/** Pide la huella. Siempre pregunta (se usa para activar la opción). */
export async function authenticate(reason: string, onlyBiometric = false): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancelar',
      // Normalmente permite PIN o patrón si la huella falla; para borrar todo, solo huella/rostro.
      disableDeviceFallback: onlyBiometric,
    });
    return r.success;
  } catch {
    return false;
  }
}

/** Pide la huella solo si este teléfono la tiene activada. */
export async function verifyIdentity(reason: string): Promise<boolean> {
  if (!biometricEnabled()) return true;
  return authenticate(reason);
}
