import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';

import { Button, C, Card, Chip, ChipRow, Label, Input, Loading, Muted, Row, Screen } from '@/components/ui';
import { daysAgo, isoDate, money, parseAmount } from '@/lib/format';
import { currencyInfo } from '@/lib/currencies';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { pickImage, uploadReceipt } from '@/lib/upload';
import type { Account, AccountKind, Card as CardT, Category, TransactionKind } from '@/lib/types';

interface Data {
  accounts: Account[];
  cards: CardT[];
  categories: Category[];
}

async function load(householdId: string): Promise<Data> {
  const [a, c, cat] = await Promise.all([
    supabase.from('accounts').select('*').eq('household_id', householdId).eq('archived', false).order('created_at'),
    supabase.from('cards').select('*').eq('household_id', householdId).eq('archived', false).order('created_at'),
    supabase.from('categories').select('*').eq('household_id', householdId).eq('archived', false).order('name'),
  ]);
  return { accounts: a.data ?? [], cards: c.data ?? [], categories: cat.data ?? [] };
}

/** Un "medio de pago": un plástico concreto o una cuenta sin plástico (efectivo, débito sin tarjeta). */
interface Method {
  key: string;
  account: Account;
  card: CardT | null;
  label: string;
}

const MAIN_KINDS: { kind: TransactionKind; label: string }[] = [
  { kind: 'expense', label: '🔻 Gasto' },
  { kind: 'income', label: '🟢 Ingreso' },
  { kind: 'card_payment', label: '💳 Pagar tarjeta' },
  { kind: 'transfer', label: '🔁 Transferir' },
];
const OTHER_KINDS: { kind: TransactionKind; label: string }[] = [
  { kind: 'cash_advance', label: 'Disposición de efectivo' },
  { kind: 'fee', label: 'Comisión' },
  { kind: 'interest', label: 'Intereses' },
  { kind: 'refund', label: 'Devolución' },
];

// Qué cuentas pueden ser origen / destino según el tipo de movimiento.
const SOURCE_KINDS: Record<TransactionKind, AccountKind[]> = {
  expense: ['debit', 'credit', 'cash', 'savings'],
  income: ['debit', 'cash', 'savings'],
  card_payment: ['debit', 'cash', 'savings', 'credit'],
  transfer: ['debit', 'cash', 'savings'],
  cash_advance: ['credit'],
  fee: ['debit', 'credit', 'cash', 'savings', 'loan'],
  interest: ['credit', 'loan', 'debit'],
  refund: ['debit', 'credit', 'cash', 'savings'],
};
const DEST_KINDS: Partial<Record<TransactionKind, AccountKind[]>> = {
  card_payment: ['credit', 'loan'],
  transfer: ['debit', 'cash', 'savings'],
  cash_advance: ['debit', 'cash', 'savings'],
};

const RECENT_KEY = (memberId: string) => `finanzas.recent.${memberId}`;

export default function NuevoMovimiento() {
  const { household, members, activeMember, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, { accounts: [], cards: [], categories: [] } as Data);

  const [kind, setKind] = useState<TransactionKind>('expense');
  const [amountText, setAmountText] = useState('');
  const [methodKey, setMethodKey] = useState<string | null>(null);
  const [toAccountId, setToAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string | null>(activeMember?.id ?? null);
  const [date, setDate] = useState(isoDate());
  const [description, setDescription] = useState('');
  const [installments, setInstallments] = useState(1);
  const [isShared, setIsShared] = useState(true);
  const [feeText, setFeeText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showOther, setShowOther] = useState(false);

  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.display_name])), [members]);
  const cur = household?.currency ?? 'MXN';

  // Medios de pago, ordenados: usados recientemente por esta persona, luego sus propias tarjetas.
  const methods = useMemo<Method[]>(() => {
    const list: Method[] = [];
    for (const acc of d.accounts) {
      const accCards = d.cards.filter((c) => c.account_id === acc.id);
      for (const c of accCards) {
        const extra =
          c.role === 'adicional'
            ? ` · adicional de ${memberName.get(c.holder_member_id) ?? '?'}`
            : accCards.length > 1
              ? ` · ${memberName.get(c.holder_member_id) ?? ''}`
              : '';
        list.push({ key: `card:${c.id}`, account: acc, card: c, label: `${acc.name}${c.last4 ? ` ••${c.last4}` : ''}${extra}` });
      }
      if (accCards.length === 0) list.push({ key: `acc:${acc.id}`, account: acc, card: null, label: acc.name });
    }
    const recent: string[] = activeMember ? JSON.parse(localStorage.getItem(RECENT_KEY(activeMember.id)) ?? '[]') : [];
    const score = (m: Method) => {
      const r = recent.indexOf(m.key);
      if (r >= 0) return r;
      if (m.card && m.card.holder_member_id === activeMember?.id) return 100;
      return 200;
    };
    return list.sort((a, b) => score(a) - score(b));
  }, [d.accounts, d.cards, memberName, activeMember]);

  const sourceMethods = methods.filter((m) => SOURCE_KINDS[kind].includes(m.account.kind));
  const method = sourceMethods.find((m) => m.key === methodKey) ?? sourceMethods[0] ?? null;
  const destOptions = DEST_KINDS[kind]
    ? d.accounts.filter((a) => DEST_KINDS[kind]!.includes(a.kind) && a.id !== method?.account.id)
    : [];
  const dest = destOptions.find((a) => a.id === toAccountId) ?? null;
  const usesCategory = kind === 'expense' || kind === 'income' || kind === 'refund';
  const categories = d.categories.filter((c) => (kind === 'income' ? c.is_income : !c.is_income));
  const isRollover = kind === 'card_payment' && method?.account.kind === 'credit';
  const amount = parseAmount(amountText);

  function changeKind(k: TransactionKind) {
    setKind(k);
    setToAccountId(null);
    setCategoryId(null);
    setInstallments(1);
  }

  async function addPhoto(source: 'camera' | 'library') {
    try {
      const uri = await pickImage(source);
      if (uri) setPhoto(uri);
    } catch (e) {
      Alert.alert('Foto', (e as Error).message);
    }
  }

  async function save() {
    if (!household || !method) return;
    if (amount <= 0) return Alert.alert('Monto', 'Escribe un monto mayor a cero.');
    if (DEST_KINDS[kind] && !dest) return Alert.alert('Destino', kind === 'card_payment' ? '¿Qué tarjeta estás pagando?' : '¿A qué cuenta va el dinero?');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Alert.alert('Fecha', 'Usa el formato AAAA-MM-DD.');

    setSaving(true);
    try {
      const receipt_path = photo ? await uploadReceipt(household.id, photo) : null;
      const { data: tx, error } = await supabase
        .from('transactions')
        .insert({
          household_id: household.id,
          kind,
          amount,
          occurred_on: date,
          account_id: method.account.id,
          card_id: method.card?.id ?? null,
          to_account_id: dest?.id ?? null,
          member_id: memberId,
          category_id: usesCategory ? categoryId : null,
          description: description.trim() || null,
          installments,
          is_shared: isShared,
          receipt_path,
        })
        .select('id')
        .single();
      if (error) throw error;

      const fee = parseAmount(feeText);
      if ((isRollover || kind === 'cash_advance') && fee > 0) {
        const { error: feeErr } = await supabase.from('transactions').insert({
          household_id: household.id,
          kind: 'fee',
          amount: fee,
          occurred_on: date,
          account_id: method.account.id,
          member_id: memberId,
          related_tx_id: tx.id,
          description: kind === 'cash_advance' ? 'Comisión por disposición' : 'Comisión por pago con tarjeta',
        });
        if (feeErr) throw feeErr;
      }

      if (activeMember) {
        const recent: string[] = JSON.parse(localStorage.getItem(RECENT_KEY(activeMember.id)) ?? '[]');
        localStorage.setItem(RECENT_KEY(activeMember.id), JSON.stringify([method.key, ...recent.filter((k) => k !== method.key)].slice(0, 8)));
      }
      await refresh();
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (loading && d.accounts.length === 0) return <Loading />;
  if (d.accounts.length === 0) {
    return (
      <Screen>
        <Card>
          <Text style={{ fontSize: 16, color: C.text }}>Primero agrega una cuenta o tarjeta.</Text>
          <Button title="Agregar cuenta o tarjeta" onPress={() => router.replace('/cuenta-nueva')} />
        </Card>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['bottom']}>
        <ChipRow>
          {MAIN_KINDS.map((k) => (
            <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => changeKind(k.kind)} />
          ))}
          <Chip label={showOther ? 'Menos ▲' : 'Más ▼'} onPress={() => setShowOther(!showOther)} />
        </ChipRow>
        {showOther ? (
          <ChipRow>
            {OTHER_KINDS.map((k) => (
              <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => changeKind(k.kind)} />
            ))}
          </ChipRow>
        ) : null}

        <Card>
          <Label>Monto</Label>
          <Row>
            <Text style={{ fontSize: 34, color: C.muted }}>{currencyInfo(cur).symbol}</Text>
            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor="#c4c7cf"
              autoFocus
              style={{ flex: 1, minWidth: 0, width: '100%', fontSize: 34, fontWeight: '700', color: C.text, paddingVertical: 4 }}
            />
          </Row>

          <Label>{kind === 'card_payment' ? '¿Con qué pagas?' : kind === 'income' ? '¿A qué cuenta entra?' : '¿Con qué?'}</Label>
          <ChipRow>
            {sourceMethods.map((m) => (
              <Chip
                key={m.key}
                label={`${kindEmoji(m.account.kind)} ${m.label}`}
                selected={method?.key === m.key}
                onPress={() => setMethodKey(m.key)}
              />
            ))}
          </ChipRow>
          {sourceMethods.length === 0 ? <Muted>No hay cuentas de este tipo. Agrégalas en la pestaña Tarjetas.</Muted> : null}

          {DEST_KINDS[kind] ? (
            <>
              <Label>{kind === 'card_payment' ? '¿Qué tarjeta pagas?' : '¿A dónde va?'}</Label>
              <ChipRow>
                {destOptions.map((a) => (
                  <Chip key={a.id} label={`${kindEmoji(a.kind)} ${a.name}`} selected={dest?.id === a.id} onPress={() => setToAccountId(a.id)} />
                ))}
              </ChipRow>
            </>
          ) : null}

          {isRollover ? (
            <View style={{ backgroundColor: '#fff7ed', borderRadius: 12, padding: 12, gap: 6 }}>
              <Text style={{ color: C.warning, fontWeight: '700' }}>Estás pagando una tarjeta con otra tarjeta de crédito</Text>
              <Muted>Tu deuda total no baja: solo se mueve a {method?.account.name}. Registra la comisión si te cobraron una.</Muted>
              <Input value={feeText} onChangeText={setFeeText} keyboardType="decimal-pad" placeholder="Comisión (opcional)" />
            </View>
          ) : null}
          {kind === 'cash_advance' ? (
            <Input value={feeText} onChangeText={setFeeText} keyboardType="decimal-pad" placeholder="Comisión por disposición (opcional)" />
          ) : null}

          {usesCategory ? (
            <>
              <Label>Categoría</Label>
              <ChipRow>
                {categories.map((c) => (
                  <Chip key={c.id} label={`${c.icon ?? ''} ${c.name}`} selected={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
                ))}
              </ChipRow>
            </>
          ) : null}
        </Card>

        <Card>
          <Label>¿Quién?</Label>
          <ChipRow>
            {members.filter((m) => !m.archived).map((m) => (
              <Chip key={m.id} label={m.display_name} color={m.color} selected={memberId === m.id} onPress={() => setMemberId(m.id)} />
            ))}
          </ChipRow>

          <Label>Fecha</Label>
          <ChipRow>
            <Chip label="Hoy" selected={date === isoDate()} onPress={() => setDate(isoDate())} />
            <Chip label="Ayer" selected={date === daysAgo(1)} onPress={() => setDate(daysAgo(1))} />
            <Chip label="Antier" selected={date === daysAgo(2)} onPress={() => setDate(daysAgo(2))} />
          </ChipRow>
          <Input value={date} onChangeText={setDate} placeholder="AAAA-MM-DD" />

          {kind === 'expense' && method?.account.kind === 'credit' ? (
            <>
              <Label>¿A meses?</Label>
              <ChipRow>
                {[1, 3, 6, 9, 12, 18, 24].map((n) => (
                  <Chip key={n} label={n === 1 ? 'Una exhibición' : `${n} meses`} selected={installments === n} onPress={() => setInstallments(n)} />
                ))}
              </ChipRow>
              {installments > 1 && amount > 0 ? <Muted>{money(amount / installments, cur)} al mes</Muted> : null}
            </>
          ) : null}

          {kind === 'expense' ? (
            <>
              <Label>¿De quién es el gasto?</Label>
              <ChipRow>
                <Chip label="🏠 De la casa" selected={isShared} onPress={() => setIsShared(true)} />
                <Chip label="👤 Personal" selected={!isShared} onPress={() => setIsShared(false)} />
              </ChipRow>
            </>
          ) : null}

          <Label>Nota (opcional)</Label>
          <Input value={description} onChangeText={setDescription} placeholder="Ej. Súper de la semana" />

          <Label>Ticket (opcional)</Label>
          <Row style={{ justifyContent: 'flex-start' }}>
            <Chip label="📷 Tomar foto" onPress={() => addPhoto('camera')} />
            <Chip label="🖼️ Galería" onPress={() => addPhoto('library')} />
            {photo ? <Chip label="✕ Quitar" onPress={() => setPhoto(null)} /> : null}
          </Row>
          {photo ? <Image source={{ uri: photo }} style={{ width: 120, height: 160, borderRadius: 8 }} /> : null}
        </Card>

        <Button title={`Guardar ${amount > 0 ? money(amount, cur) : ''}`} onPress={save} loading={saving} disabled={!method || amount <= 0} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

function kindEmoji(k: AccountKind) {
  return k === 'credit' ? '💳' : k === 'debit' ? '🏦' : k === 'cash' ? '💵' : k === 'savings' ? '🐷' : '📄';
}
