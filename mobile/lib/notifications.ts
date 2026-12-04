import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import { DEFAULT_PREFS, type NotifPrefs, type PlannedNotification } from './plan';

/** Las notificaciones locales solo existen en la app de Android/iPhone, no en la versión web. */
export const notificationsSupported = Platform.OS !== 'web';

const CHANNEL_ID = 'pagos';
const PREFS_KEY = 'finanzas.notifPrefs';

export function getPrefs(): NotifPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: NotifPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
}

export function configureNotifications() {
  if (!notificationsSupported) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  // En Android 13+ el canal debe existir antes de pedir el permiso.
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Pagos y recordatorios',
    description: 'Vencimientos de tarjetas, recordatorios del hogar y alarmas',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
}

export interface PermissionState {
  notifications: 'granted' | 'denied' | 'undetermined';
  canAskAgain: boolean;
  exactAlarms: boolean;
}

export async function getPermissionState(): Promise<PermissionState> {
  if (!notificationsSupported) return { notifications: 'denied', canAskAgain: false, exactAlarms: false };
  const [n, exact] = await Promise.all([
    Notifications.getPermissionsAsync(),
    Platform.OS === 'android' ? Notifications.getExactAlarmPermissionsAsync() : Promise.resolve({ granted: true }),
  ]);
  return {
    notifications: n.granted ? 'granted' : n.status === 'undetermined' ? 'undetermined' : 'denied',
    canAskAgain: n.canAskAgain,
    exactAlarms: exact.granted,
  };
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  await ensureChannel();
  await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  return getPermissionState();
}

/** Abre los ajustes del sistema para permitir alarmas exactas (Android 12+). */
export async function requestExactAlarmPermission(): Promise<PermissionState> {
  if (Platform.OS === 'android') await Notifications.requestExactAlarmPermissionsAsync();
  return getPermissionState();
}

export function openAppSettings() {
  Linking.openSettings();
}

/**
 * Reemplaza todos los avisos programados por los del plan. Es idempotente: se puede
 * llamar cada vez que cambian los datos.
 */
export async function syncScheduled(plan: PlannedNotification[], prefs: NotifPrefs): Promise<number> {
  if (!notificationsSupported) return 0;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return 0;
  await ensureChannel();
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const p of plan) {
    await Notifications.scheduleNotificationAsync({
      content: { title: p.title, body: p.body, data: { url: p.url }, sound: true },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: p.date,
        channelId: CHANNEL_ID,
        delivery: p.alarm ? 'alarmClock' : 'bestEffort',
      },
    });
  }
  if (prefs.dailyNudge) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '📝 ¿Registraron los gastos de hoy?',
        body: 'Toma 10 segundos y mantiene a toda la casa al día.',
        data: { url: '/nuevo' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: prefs.nudgeHour,
        minute: 0,
        channelId: CHANNEL_ID,
      },
    });
  }
  return plan.length + (prefs.dailyNudge ? 1 : 0);
}

export async function sendTestNotification() {
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    content: { title: '✅ Las notificaciones funcionan', body: 'Así te avisaremos de pagos y recordatorios.' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: CHANNEL_ID },
  });
}
