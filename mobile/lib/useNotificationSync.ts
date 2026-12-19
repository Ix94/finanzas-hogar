import { useCallback, useEffect } from 'react';

import { money } from './format';
import { fetchLoanReminders } from './loanData';
import { getPrefs, notificationsSupported, syncScheduled } from './notifications';
import { planNotifications } from './plan';
import { useApp } from './session';
import { supabase } from './supabase';

/**
 * Reprograma las alarmas locales de este teléfono cada vez que cambian los datos del
 * hogar (también cuando otro teléfono agrega un recordatorio, gracias al tiempo real).
 */
export function useNotificationSync(auto = true) {
  const { household, version } = useApp();
  const householdId = household?.id;
  const currency = household?.currency ?? 'MXN';

  const resync = useCallback(async () => {
    if (!notificationsSupported || !householdId) return;
    const [p, r, loanRem] = await Promise.all([
      supabase.from('payment_status').select('*').eq('household_id', householdId),
      supabase.from('reminders').select('*').eq('household_id', householdId),
      fetchLoanReminders(householdId).catch(() => []),
    ]);
    const prefs = getPrefs();
    const plan = planNotifications(p.data ?? [], [...(r.data ?? []), ...loanRem], prefs, (n, c) => money(n, c ?? currency));
    await syncScheduled(plan, prefs);
  }, [householdId, currency]);

  useEffect(() => {
    if (auto) resync().catch(() => undefined);
  }, [auto, resync, version]);

  return { resync };
}
