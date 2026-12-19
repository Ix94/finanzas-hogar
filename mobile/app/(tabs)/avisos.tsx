import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';

import { DateField, TimeField } from '@/components/pickers';
import { Button, C, Card, Chip, ChipRow, H2, Input, Label, Muted, Row, Screen } from '@/components/ui';
import { money, parseAmount, shortDate, isoDate, timeLabel } from '@/lib/format';
import {
  getPermissionState,
  getPrefs,
  notificationsSupported,
  openAppSettings,
  requestExactAlarmPermission,
  requestNotificationPermission,
  savePrefs,
  sendTestNotification,
  type PermissionState,
} from '@/lib/notifications';
import { planNotifications, type NotifPrefs } from '@/lib/plan';
import { useApp, useHouseholdData } from '@/lib/session';
import { fetchLoanReminders } from '@/lib/loanData';
import { supabase } from '@/lib/supabase';
import type { PaymentStatus, Reminder } from '@/lib/types';
import { useNotificationSync } from '@/lib/useNotificationSync';

interface Data {
  reminders: Reminder[];
  payments: PaymentStatus[];
  loanReminders: Awaited<ReturnType<typeof fetchLoanReminders>>;
}

async function load(hid: string): Promise<Data> {
  const [r, p, lr] = await Promise.all([
    supabase.from('reminders').select('*').eq('household_id', hid).order('created_at'),
    supabase.from('payment_status').select('*').eq('household_id', hid),
    fetchLoanReminders(hid).catch(() => []),
  ]);
  return { reminders: r.data ?? [], payments: p.data ?? [], loanReminders: lr };
}

const DAYS_BEFORE = [7, 3, 1, 0];
const QUICK_TIMES: [number, number][] = [[8, 0], [9, 0], [12, 0], [18, 0], [21, 0]];

export default function Avisos() {
  const { household, activeMember, refresh } = useApp();
  const [d] = useHouseholdData(load, { reminders: [], payments: [], loanReminders: [] } as Data);
  const [perm, setPerm] = useState<PermissionState | null>(null);
  const [prefs, setPrefs] = useState<NotifPrefs>(getPrefs);
  const { resync } = useNotificationSync(false);
  const cur = household?.currency ?? 'MXN';

  // Formulario
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [monthly, setMonthly] = useState(true);
  const [day, setDay] = useState('');
  const [date, setDate] = useState(isoDate());
  const [before, setBefore] = useState<number[]>([3, 1, 0]);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [isAlarm, setIsAlarm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const refreshPerm = useCallback(() => {
    getPermissionState().then(setPerm);
  }, []);
  useEffect(refreshPerm, [refreshPerm]);

  function updatePrefs(p: NotifPrefs) {
    setPrefs(p);
    savePrefs(p);
    resync();
  }

  async function askNotifications() {
    if (perm?.notifications === 'denied' && !perm.canAskAgain) return openAppSettings();
    setPerm(await requestNotificationPermission());
    resync();
  }

  async function askExact() {
    setPerm(await requestExactAlarmPermission());
    resync();
  }

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setAmount('');
    setDay('');
    setMonthly(true);
    setDate(isoDate());
    setBefore([3, 1, 0]);
    setHour(9);
    setMinute(0);
    setIsAlarm(false);
  }

  /** Carga un recordatorio en el formulario para cambiarlo (incluida la hora y los minutos). */
  function startEdit(r: Reminder) {
    setEditingId(r.id);
    setTitle(r.title);
    setAmount(r.amount ? String(r.amount) : '');
    setMonthly(r.repeat === 'monthly');
    setDay(r.day_of_month ? String(r.day_of_month) : '');
    setDate(r.due_date ?? isoDate());
    setBefore(r.remind_days_before);
    setHour(r.remind_hour);
    setMinute(r.remind_minute ?? 0);
    setIsAlarm(r.is_alarm);
  }

  async function saveReminder() {
    if (!household || !title.trim()) return Alert.alert('Recordatorio', 'Escribe qué hay que recordar.');
    const dom = Number(day);
    if (monthly && !(dom >= 1 && dom <= 31)) return Alert.alert('Día', 'Escribe el día del mes (1 a 31).');
    setBusy(true);
    const row = {
      title: title.trim(),
      amount: parseAmount(amount) || null,
      repeat: monthly ? 'monthly' : 'none',
      day_of_month: monthly ? dom : null,
      due_date: monthly ? null : date,
      remind_days_before: before.length ? before : [0],
      remind_hour: hour,
      remind_minute: minute,
      is_alarm: isAlarm,
    };
    const { error } = editingId
      ? await supabase.from('reminders').update(row).eq('id', editingId)
      : await supabase.from('reminders').insert({ ...row, household_id: household.id, created_by_member: activeMember?.id ?? null });
    setBusy(false);
    if (error) return Alert.alert('Error', error.message);
    resetForm();
    refresh();
  }

  async function toggleActive(r: Reminder) {
    await supabase.from('reminders').update({ active: !r.active }).eq('id', r.id);
    refresh();
  }

  function remove(r: Reminder) {
    const go = async () => {
      await supabase.from('reminders').delete().eq('id', r.id);
      refresh();
    };
    if (Platform.OS === 'web') {
      if (confirm(`¿Eliminar “${r.title}”?`)) go();
    } else {
      Alert.alert('Eliminar', `¿Eliminar “${r.title}” para todo el hogar?`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: go },
      ]);
    }
  }

  const upcoming = planNotifications(d.payments, [...d.reminders, ...d.loanReminders], prefs, (n, c) => money(n, c ?? cur)).slice(0, 6);

  return (
    <Screen onRefresh={refresh}>
      <PermissionCard perm={perm} onAsk={askNotifications} onAskExact={askExact} />

      <Card>
        <H2>¿Qué quieres que te avise?</H2>
        <ToggleRow
          label="💳 Vencimientos de tarjetas"
          hint="3 días antes, 1 día antes y el día límite, si falta pagar."
          value={prefs.cardReminders}
          onChange={(v) => updatePrefs({ ...prefs, cardReminders: v })}
        />
        <ToggleRow
          label="📝 Recordatorio diario para registrar gastos"
          hint="Para que nadie de la casa se olvide."
          value={prefs.dailyNudge}
          onChange={(v) => updatePrefs({ ...prefs, dailyNudge: v })}
        />
        {prefs.dailyNudge ? (
          <ChipRow>
            {[20, 21, 22].map((h) => (
              <Chip key={h} label={timeLabel(h)} selected={prefs.nudgeHour === h} onPress={() => updatePrefs({ ...prefs, nudgeHour: h })} />
            ))}
          </ChipRow>
        ) : null}
        <Muted>Estas preferencias son de este teléfono. Los recordatorios de abajo son de todo el hogar.</Muted>
      </Card>

      <Card>
        <H2>Recordatorios del hogar</H2>
        <Muted>Los ven y reciben todos los teléfonos del hogar, aunque compartan el mismo correo.</Muted>
        {d.reminders.length === 0 ? <Muted>Aún no hay. Ejemplos: renta, luz, colegiatura, seguro del coche.</Muted> : null}
        {d.reminders.map((r) => (
          <Pressable
            key={r.id}
            onPress={() => startEdit(r)}
            onLongPress={() => remove(r)}
            style={{ paddingVertical: 6, opacity: r.active ? 1 : 0.5, backgroundColor: editingId === r.id ? C.bg : undefined, borderRadius: 8 }}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '600' }}>
                  {r.is_alarm ? '⏰' : '🔔'} {r.title}
                  {r.amount ? <Text style={{ color: C.muted, fontWeight: '400' }}>{`  ${money(r.amount, cur)}`}</Text> : null}
                </Text>
                <Muted>
                  {r.repeat === 'monthly' ? `Cada día ${r.day_of_month}` : `El ${shortDate(r.due_date)}`} · avisa{' '}
                  {r.remind_days_before
                    .slice()
                    .sort((a, b) => b - a)
                    .map((n) => (n === 0 ? 'el día' : `${n} d antes`))
                    .join(', ')}{' '}
                  a las {timeLabel(r.remind_hour, r.remind_minute ?? 0)}
                </Muted>
                {editingId === r.id ? <Text style={{ color: C.primary, fontSize: 12, fontWeight: '700' }}>✏️ Editando: cambia los datos abajo ↓</Text> : null}
              </View>
              <Text onPress={() => toggleActive(r)} style={{ color: C.primary, fontWeight: '600' }}>
                {r.active ? 'Pausar' : 'Activar'}
              </Text>
            </Row>
          </Pressable>
        ))}
        {d.reminders.length > 0 ? <Muted>Toca un recordatorio para cambiarlo; mantenlo presionado para eliminarlo.</Muted> : null}

        <Label>{editingId ? '✏️ Editando recordatorio' : 'Nuevo recordatorio'}</Label>
        <Input value={title} onChangeText={setTitle} placeholder="Pagar la luz" />
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="Monto (opcional)" />
        <ChipRow>
          <Chip label="Cada mes" selected={monthly} onPress={() => setMonthly(true)} />
          <Chip label="Una sola vez" selected={!monthly} onPress={() => setMonthly(false)} />
        </ChipRow>
        {monthly ? (
          <Input value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} placeholder="Día del mes (ej. 15)" />
        ) : (
          <DateField value={date} onChange={setDate} />
        )}
        <Label>Avisar</Label>
        <ChipRow>
          {DAYS_BEFORE.map((n) => (
            <Chip
              key={n}
              label={n === 0 ? 'El día' : `${n} día${n > 1 ? 's' : ''} antes`}
              selected={before.includes(n)}
              onPress={() => setBefore(before.includes(n) ? before.filter((x) => x !== n) : [...before, n])}
            />
          ))}
        </ChipRow>
        <Label>Hora</Label>
        <TimeField
          hour={hour}
          minute={minute}
          onChange={(h, m) => {
            setHour(h);
            setMinute(m);
          }}
        />
        <ChipRow>
          {QUICK_TIMES.map(([h, m]) => (
            <Chip
              key={h}
              label={timeLabel(h, m)}
              selected={hour === h && minute === m}
              onPress={() => {
                setHour(h);
                setMinute(m);
              }}
            />
          ))}
        </ChipRow>
        <ToggleRow
          label="⏰ Que suene como alarma"
          hint="Llega a la hora exacta aunque el teléfono esté ahorrando batería."
          value={isAlarm}
          onChange={setIsAlarm}
        />
        <Button title={editingId ? 'Guardar cambios' : 'Guardar recordatorio'} onPress={saveReminder} loading={busy} disabled={!title.trim()} />
        {editingId ? <Button title="Cancelar edición" onPress={resetForm} variant="secondary" /> : null}
      </Card>

      <Card>
        <H2>Próximos avisos en este teléfono</H2>
        {upcoming.length === 0 ? <Muted>No hay avisos programados.</Muted> : null}
        {upcoming.map((u) => (
          <Row key={u.key} style={{ paddingVertical: 3 }}>
            <Text style={{ color: C.text, flex: 1 }} numberOfLines={1}>
              {u.title}
            </Text>
            <Muted>
              {shortDate(isoDate(u.date))} {timeLabel(u.date.getHours(), u.date.getMinutes())}
              {u.alarm ? ' ⏰' : ''}
            </Muted>
          </Row>
        ))}
        {notificationsSupported && perm?.notifications === 'granted' ? (
          <Button title="Enviar notificación de prueba" onPress={sendTestNotification} variant="secondary" />
        ) : null}
      </Card>
    </Screen>
  );
}

function PermissionCard({ perm, onAsk, onAskExact }: { perm: PermissionState | null; onAsk: () => void; onAskExact: () => void }) {
  if (!notificationsSupported) {
    return (
      <Card>
        <H2>🔔 Avisos y alarmas</H2>
        <Muted>Las alarmas funcionan en la app instalada (Android o iPhone). En la versión web solo puedes configurar los recordatorios.</Muted>
      </Card>
    );
  }
  if (!perm) return null;
  if (perm.notifications !== 'granted') {
    const blocked = perm.notifications === 'denied' && !perm.canAskAgain;
    return (
      <Card style={{ borderColor: C.primary, borderWidth: 1 }}>
        <H2>🔔 Permite los avisos</H2>
        <Text style={{ color: C.text }}>Para avisarte antes de que venza una tarjeta y recordarte pagos de la casa, necesitamos permiso para mostrar notificaciones.</Text>
        <Muted>Nada de publicidad: solo pagos, recordatorios que ustedes creen y alertas de deuda.</Muted>
        <Button title={blocked ? 'Abrir ajustes del teléfono' : 'Permitir notificaciones'} onPress={onAsk} />
        {blocked ? <Muted>Las bloqueaste antes: actívalas en Ajustes → Notificaciones → Finanzas Hogar.</Muted> : null}
      </Card>
    );
  }
  if (Platform.OS === 'android' && !perm.exactAlarms) {
    return (
      <Card>
        <H2>✅ Notificaciones activas</H2>
        <Text style={{ color: C.text }}>Opcional: permite “Alarmas y recordatorios” para que los avisos marcados con ⏰ suenen a la hora exacta.</Text>
        <Muted>Sin este permiso pueden llegar unos minutos tarde.</Muted>
        <Button title="Permitir alarmas exactas" onPress={onAskExact} variant="secondary" />
      </Card>
    );
  }
  return (
    <Card>
      <H2>✅ Avisos y alarmas activos</H2>
      <Muted>Este teléfono recibirá los avisos del hogar.</Muted>
    </Card>
  );
}

function ToggleRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontWeight: '600' }}>{label}</Text>
        <Muted>{hint}</Muted>
      </View>
      <View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? C.primary : '#d1d5db', alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' }} />
      </View>
    </Pressable>
  );
}
