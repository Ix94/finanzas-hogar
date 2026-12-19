import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Text, TextInput, View } from 'react-native';

import { CategoryEditor } from '@/components/categories';
import { DateField } from '@/components/pickers';
import { Button, C, Card, Chip, ChipRow, Label, Input, Loading, Muted, Row, Screen } from '@/components/ui';
import { verifyIdentity } from '@/lib/biometric';
import { confirmAction } from '@/lib/confirm';
import { canModifyTx } from '@/lib/permissions';
import { daysAgo, isoDate, longDate, money, parseAmount } from '@/lib/format';
import { currencyInfo } from '@/lib/currencies';
import { parseRate, saveRate, suggestedRate } from '@/lib/fx';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { pickImage, uploadReceipt } from '@/lib/upload';
import { splitPayment } from '@/lib/loan';
import type { Account, AccountKind, Card as CardT, Category, Loan, LoanCharge, Transaction, TransactionKind } from '@/lib/types';

interface Data {
  accounts: Account[];
  cards: CardT[];
  categories: Category[];
  loans: Loan[];
  charges: LoanCharge[];
  balances: { account_id: string; balance: number; balance_main?: number }[];
}

async function load(householdId: string): Promise<Data> {
  const [a, c, cat, l, lc, b] = await Promise.all([
    supabase.from('accounts').select('*').eq('household_id', householdId).order('created_at'),
    supabase.from('cards').select('*').eq('household_id', householdId).order('created_at'),
    supabase.from('categories').select('*').eq('household_id', householdId).eq('archived', false).order('name'),
    supabase.from('loans').select('*').eq('household_id', householdId),
    supabase.from('loan_charges').select('*').eq('household_id', householdId),
    supabase.from('account_balances').select('account_id, balance, balance_main').eq('household_id', householdId),
  ]);
  return {
    accounts: a.data ?? [],
    cards: c.data ?? [],
    categories: cat.data ?? [],
    loans: l.data ?? [],
    charges: lc.data ?? [],
    balances: b.data ?? [],
  };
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
  { kind: 'card_payment', label: '💳 Pagar tarjeta o préstamo' },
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
  transfer: ['debit', 'cash', 'savings', 'receivable'],
  cash_advance: ['credit'],
  fee: ['debit', 'credit', 'cash', 'savings', 'loan'],
  interest: ['credit', 'loan', 'debit'],
  refund: ['debit', 'credit', 'cash', 'savings'],
};
const DEST_KINDS: Partial<Record<TransactionKind, AccountKind[]>> = {
  card_payment: ['credit', 'loan'],
  transfer: ['debit', 'cash', 'savings', 'receivable'],
  cash_advance: ['debit', 'cash', 'savings'],
};

const RECENT_KEY = (memberId: string) => `finanzas.recent.${memberId}`;

/** Registrar un movimiento, o editarlo si llega `?id=`. */
export default function NuevoMovimiento() {
  const params = useLocalSearchParams<{ id?: string; kind?: TransactionKind; to?: string; from?: string }>();
  const editId = params.id;
  const editing = !!editId;
  const { household, members, activeMember, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, { accounts: [], cards: [], categories: [], loans: [], charges: [], balances: [] } as Data);

  const [kind, setKind] = useState<TransactionKind>(params.kind ?? 'expense');
  const [amountText, setAmountText] = useState('');
  const [methodKey, setMethodKey] = useState<string | null>(params.from ? `acc:${params.from}` : null);
  const [toAccountId, setToAccountId] = useState<string | null>(params.to ?? null);
  // Pago de préstamo: reparto entre intereses, cargos y capital ('' = usar el sugerido)
  const [interestText, setInterestText] = useState('');
  const [chargesText, setChargesText] = useState('');
  const [loanRelated, setLoanRelated] = useState(false);
  // Abono de un préstamo que di: intereses que me pagaron (opcional)
  const [lentInterestText, setLentInterestText] = useState('');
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
  const [showCatEditor, setShowCatEditor] = useState(false);
  // Edición: movimiento original y su comisión ligada (si la hay)
  const [original, setOriginal] = useState<Transaction | null>(null);
  const [feeTx, setFeeTx] = useState<{ id: string; amount: number } | null>(null);
  const [existingReceipt, setExistingReceipt] = useState<string | null>(null);
  const [editLoaded, setEditLoaded] = useState(!editing);
  // Monedas: moneda del movimiento, tipo de cambio editable y, al pagar otra moneda, cuánto se abona.
  const [txCur, setTxCur] = useState<string | null>(null);
  const [rateText, setRateText] = useState('');
  const [toCur, setToCur] = useState<string | null>(null);
  const [toAmountText, setToAmountText] = useState('');
  const [rates, setRates] = useState<Record<string, number>>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    if (!editId) return;
    Promise.all([
      supabase.from('transactions').select('*').eq('id', editId).single(),
      supabase.from('transactions').select('id, amount, kind, description').eq('related_tx_id', editId),
    ]).then(([t, f]) => {
      const related = (f.data ?? []) as { id: string; amount: number; kind: string; description: string | null }[];
      const relInterest = related.filter((r) => r.kind === 'interest').reduce((a, r) => a + Number(r.amount), 0);
      const relCharges = related.filter((r) => r.kind === 'fee' && r.description?.startsWith('Cargos')).reduce((a, r) => a + Number(r.amount), 0);
      const relIncome = related.filter((r) => r.kind === 'income').reduce((a, r) => a + Number(r.amount), 0);
      const isLoanPay = relInterest > 0 || relCharges > 0;
      const tx = t.data as Transaction | null;
      if (tx) {
        setOriginal(tx);
        setKind(tx.kind);
        setAmountText(String(isLoanPay ? Math.round((Number(tx.amount) + relInterest + relCharges) * 100) / 100 : tx.amount));
        if (isLoanPay) {
          setLoanRelated(true);
          setInterestText(String(relInterest));
          setChargesText(String(relCharges));
        }
        if (relIncome > 0) setLentInterestText(String(relIncome));
        setMethodKey(tx.card_id ? `card:${tx.card_id}` : `acc:${tx.account_id}`);
        setToAccountId(tx.to_account_id);
        setCategoryId(tx.category_id);
        setMemberId(tx.member_id);
        setDate(tx.occurred_on);
        setDescription(tx.description ?? '');
        setInstallments(tx.installments || 1);
        setIsShared(tx.is_shared ?? true);
        setExistingReceipt(tx.receipt_path);
        if (tx.currency) setTxCur(tx.currency);
        if (tx.fx_rate) setRateText(String(tx.fx_rate));
        if (tx.to_currency) setToCur(tx.to_currency);
        if (tx.to_amount != null) setToAmountText(String(tx.to_amount));
        if (!MAIN_KINDS.some((k) => k.kind === tx.kind)) setShowOther(true);
      }
      const fee = isLoanPay ? undefined : related.find((r) => r.kind === 'fee');
      if (fee) {
        setFeeTx({ id: fee.id, amount: Number(fee.amount) });
        setFeeText(String(fee.amount));
      }
      setEditLoaded(true);
    });
  }, [editId]);

  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.display_name])), [members]);
  const cur = household?.currency ?? 'MXN';

  // Medios de pago, ordenados: usados recientemente por esta persona, luego sus propias tarjetas.
  const methods = useMemo<Method[]>(() => {
    const list: Method[] = [];
    const keep = (archived: boolean, id: string) => !archived || id === original?.account_id || id === original?.card_id;
    for (const acc of d.accounts.filter((a) => keep(a.archived, a.id))) {
      const accCards = d.cards.filter((c) => c.account_id === acc.id && keep(c.archived, c.id));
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
  }, [d.accounts, d.cards, memberName, activeMember, original]);

  const sourceMethods = methods.filter((m) => SOURCE_KINDS[kind].includes(m.account.kind));
  const method = sourceMethods.find((m) => m.key === methodKey) ?? sourceMethods[0] ?? null;
  const destOptions = DEST_KINDS[kind]
    ? d.accounts.filter((a) => DEST_KINDS[kind]!.includes(a.kind) && a.id !== method?.account.id && (!a.archived || a.id === original?.to_account_id))
    : [];
  const dest = destOptions.find((a) => a.id === toAccountId) ?? null;
  const usesCategory = kind === 'expense' || kind === 'income' || kind === 'refund';
  const categories = d.categories.filter((c) => (kind === 'income' ? c.is_income : !c.is_income));
  const isRollover = kind === 'card_payment' && method?.account.kind === 'credit';
  // Pago de un préstamo que debo: se reparte entre intereses, cargos y capital.
  const loanAcc = kind === 'card_payment' && dest?.kind === 'loan' ? dest : null;
  const loanInfo = loanAcc ? d.loans.find((l) => l.account_id === loanAcc.id) ?? null : null;
  const lentSource = kind === 'transfer' && method?.account.kind === 'receivable';
  const amount = parseAmount(amountText);

  // --- Monedas -------------------------------------------------------------
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  const curOptions = uniq([method?.account.currency ?? cur, method?.account.foreign_currency, cur, cur === 'USD' ? null : 'USD']);
  const effCur = txCur && curOptions.includes(txCur) ? txCur : curOptions[0];
  const destCurs = dest ? uniq([dest.currency ?? cur, dest.foreign_currency]) : [];
  const targetCur = dest ? (toCur && destCurs.includes(toCur) ? toCur : destCurs.includes(effCur) ? effCur : destCurs[0]) : null;
  const needsTo = !!targetCur && targetCur !== effCur;
  const householdId = household?.id;

  useEffect(() => {
    if (!householdId) return;
    for (const c of [effCur, targetCur]) {
      if (!c || c === cur || asked.current.has(c)) continue;
      asked.current.add(c);
      suggestedRate(householdId, cur, c).then((r) => {
        if (r) setRates((prev) => ({ ...prev, [c]: r.rate }));
      });
    }
  }, [householdId, cur, effCur, targetCur]);

  const suggested = effCur === cur ? 1 : rates[effCur];
  const rate = effCur === cur ? null : (parseRate(rateText) ?? suggested ?? null);
  const rateOf = (c: string | null) => (c === cur ? 1 : c === effCur ? rate : c ? rates[c] : null);
  const toRate = rateOf(targetCur);
  const fromRate = rateOf(effCur);
  const toSuggested = needsTo && fromRate && toRate ? Math.round(((amount * fromRate) / toRate) * 100) / 100 : null;
  const toAmount = needsTo ? parseAmount(toAmountText) || toSuggested || 0 : null;

  // --- Reparto del pago de un préstamo -----------------------------------
  const loanSplitOn = !!loanAcc && !needsTo;
  const loanBalanceRow = loanAcc ? d.balances.find((b) => b.account_id === loanAcc.id) : undefined;
  const loanBalance = Number(loanBalanceRow?.balance_main ?? loanBalanceRow?.balance ?? 0);
  const loanCharges = loanAcc ? d.charges.filter((c) => c.account_id === loanAcc.id) : [];
  const suggestedSplit = loanAcc
    ? splitPayment(amount, loanBalance, Number(loanInfo?.annual_rate ?? loanAcc.annual_interest_rate ?? 0), loanInfo?.frequency ?? 'monthly', loanCharges)
    : { interest: 0, capital: amount, charges: 0 };
  const splitInterest = interestText.trim() !== '' ? parseAmount(interestText) : suggestedSplit.interest;
  const splitCharges = chargesText.trim() !== '' ? parseAmount(chargesText) : suggestedSplit.charges;
  const splitCapital = Math.round((amount - splitInterest - splitCharges) * 100) / 100;
  const lentInterest = lentSource ? parseAmount(lentInterestText) : 0;

  function changeCurrency(c: string) {
    setTxCur(c);
    setRateText('');
    setToAmountText('');
  }

  function changeKind(k: TransactionKind) {
    setShowCatEditor(false);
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
    if (!household || !method || readOnly) return;
    if (amount <= 0) return Alert.alert('Monto', 'Escribe un monto mayor a cero.');
    if (DEST_KINDS[kind] && !dest) return Alert.alert('Destino', kind === 'card_payment' ? '¿Qué tarjeta estás pagando?' : '¿A qué cuenta va el dinero?');
    if (effCur !== cur && !rate) return Alert.alert('Tipo de cambio', `Escribe a cuánto está el ${effCur} (cuántos ${currencyInfo(cur).symbol} por 1).`);
    if (needsTo && !(toAmount && toAmount > 0)) return Alert.alert('Monto abonado', `¿Cuántos ${targetCur} se abonaron?`);
    if (loanSplitOn && splitCapital < 0) return Alert.alert('Reparto', 'Los intereses y cargos suman más que el pago. Revisa los montos.');

    // Movimiento anterior al saldo inicial de la cuenta: preguntar si debe contar.
    const early = [method.account, dest].filter((a): a is Account => !!a && !!a.opening_date && date < a.opening_date);
    if (early.length > 0) {
      const names = early.map((a) => `${a.name} (saldo al ${longDate(a.opening_date!)})`).join(' y ');
      const count = await confirmAction(
        '¿Este movimiento cambia el saldo?',
        `${names}. Este movimiento es del ${longDate(date)}, antes de esa fecha.\n\n` +
          '• "Que sí cuente": el saldo que escribiste era de antes de este movimiento; se ajusta la fecha del saldo inicial.\n' +
          '• "Ya estaba incluido": el saldo que escribiste ya lo tomaba en cuenta; no cambia.',
        'Que sí cuente',
        false,
        'Ya estaba incluido',
      );
      if (count) {
        const { error } = await supabase.from('accounts').update({ opening_date: date }).in('id', early.map((a) => a.id));
        if (error) return Alert.alert('Error', error.message);
      }
    }

    setSaving(true);
    try {
      const receipt_path = photo ? await uploadReceipt(household.id, photo) : existingReceipt;
      const row = {
        kind,
        amount: loanSplitOn ? splitCapital : amount,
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
        currency: effCur,
        fx_rate: rate,
        to_currency: needsTo ? targetCur : null,
        to_amount: needsTo ? toAmount : null,
      };
      // Si escribiste tu propio tipo de cambio, queda como el del día para el hogar.
      const typed = parseRate(rateText);
      if (effCur !== cur && typed && typed !== suggested) await saveRate(household.id, effCur, typed, 'manual');
      let txId = editId ?? '';
      if (editing) {
        const { error } = await supabase.from('transactions').update(row).eq('id', editId);
        if (error) throw error;
      } else {
        const { data: tx, error } = await supabase
          .from('transactions')
          .insert({ ...row, household_id: household.id })
          .select('id')
          .single();
        if (error) throw error;
        txId = tx.id;
      }

      // Préstamos: intereses, cargos (o intereses cobrados) como movimientos ligados al pago.
      if (loanSplitOn || loanRelated || lentSource) {
        if (editing) {
          const { error: delErr } = await supabase.from('transactions').delete().eq('related_tx_id', txId).in('kind', ['interest', 'fee', 'income']);
          if (delErr) throw delErr;
        }
        const linked = [];
        const base = { household_id: household.id, occurred_on: date, member_id: memberId, related_tx_id: txId, currency: effCur, fx_rate: rate };
        if (loanSplitOn && splitInterest > 0)
          linked.push({ ...base, kind: 'interest', amount: splitInterest, account_id: method.account.id, description: `Intereses: ${loanAcc!.name}` });
        if (loanSplitOn && splitCharges > 0)
          linked.push({
            ...base,
            kind: 'fee',
            amount: splitCharges,
            account_id: method.account.id,
            description: `Cargos: ${loanCharges.filter((c) => c.active).map((c) => c.name).join(', ') || loanAcc!.name}`,
          });
        if (lentSource && lentInterest > 0 && dest)
          linked.push({ ...base, kind: 'income', amount: lentInterest, account_id: dest.id, description: `Intereses cobrados: ${method.account.name}` });
        if (linked.length) {
          const { error: lErr } = await supabase.from('transactions').insert(linked);
          if (lErr) throw lErr;
        }
      }

      // Comisión ligada: crear, actualizar o quitar según el monto escrito.
      const fee = (isRollover || kind === 'cash_advance') && !loanSplitOn ? parseAmount(feeText) : 0;
      if (fee > 0 && feeTx) {
        const { error: feeErr } = await supabase
          .from('transactions')
          .update({ amount: fee, occurred_on: date, account_id: method.account.id, member_id: memberId })
          .eq('id', feeTx.id);
        if (feeErr) throw feeErr;
      } else if (fee > 0) {
        const { error: feeErr } = await supabase.from('transactions').insert({
          household_id: household.id,
          kind: 'fee',
          amount: fee,
          occurred_on: date,
          account_id: method.account.id,
          member_id: memberId,
          related_tx_id: txId,
          description: kind === 'cash_advance' ? 'Comisión por disposición' : 'Comisión por pago con tarjeta',
        });
        if (feeErr) throw feeErr;
      } else if (feeTx) {
        const { error: feeErr } = await supabase.from('transactions').delete().eq('id', feeTx.id);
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

  // En edición: solo la persona del movimiento o quien administra el hogar puede cambiarlo.
  const readOnly = editing && !!original && !canModifyTx(original, activeMember, household, members);

  async function removeTx() {
    if (!editId || readOnly) return;
    if (!(await verifyIdentity('Confirma para borrar el movimiento'))) return;
    const ok = await confirmAction(
      'Eliminar movimiento',
      `${money(amount, effCur)}${feeTx ? ' y su comisión ligada' : ''}. Esta acción no se puede deshacer.`,
      'Eliminar',
      true,
    );
    if (!ok) return;
    const { error: e1 } = await supabase.from('transactions').delete().eq('related_tx_id', editId);
    const { error: e2 } = await supabase.from('transactions').delete().eq('id', editId);
    if (e1 || e2) return Alert.alert('Error', (e1 ?? e2)!.message);
    await refresh();
    router.back();
  }

  if ((loading && d.accounts.length === 0) || !editLoaded) return <Loading />;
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
      <Screen edges={['bottom']}>
        <Stack.Screen options={{ title: editing ? 'Editar movimiento' : 'Nuevo movimiento' }} />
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
            <Text style={{ fontSize: 34, color: C.muted }}>{currencyInfo(effCur).symbol}</Text>
            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor="#c4c7cf"
              autoFocus={!editing}
              style={{ flex: 1, minWidth: 0, width: '100%', fontSize: 34, fontWeight: '700', color: C.text, paddingVertical: 4 }}
            />
          </Row>
          {curOptions.length > 1 ? (
            <ChipRow>
              {curOptions.map((c) => (
                <Chip key={c} label={`${currencyInfo(c).flag} ${c}`} selected={effCur === c} onPress={() => changeCurrency(c)} />
              ))}
            </ChipRow>
          ) : null}
          {effCur !== cur ? (
            <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 10, gap: 4 }}>
              <Row>
                <Text style={{ color: C.text, flexShrink: 1 }}>Tipo de cambio: 1 {effCur} =</Text>
                <Input
                  style={{ flex: 1, minWidth: 0 }}
                  value={rateText}
                  onChangeText={setRateText}
                  keyboardType="decimal-pad"
                  placeholder={suggested ? String(suggested) : 'Ej. 26.10'}
                />
                <Text style={{ color: C.text }}>{currencyInfo(cur).symbol}</Text>
              </Row>
              <Muted>
                {suggested ? `Sugerido de hoy: ${suggested}. Cámbialo si tu banco usó otro.` : 'Sin internet: escribe el tipo de cambio.'}
                {rate && amount > 0 ? `  ≈ ${money(amount * rate, cur)}` : ''}
              </Muted>
            </View>
          ) : null}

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
              <Label>{kind === 'card_payment' ? '¿Qué tarjeta o préstamo pagas?' : '¿A dónde va?'}</Label>
              <ChipRow>
                {destOptions.map((a) => (
                  <Chip key={a.id} label={`${kindEmoji(a.kind)} ${a.name}`} selected={dest?.id === a.id} onPress={() => setToAccountId(a.id)} />
                ))}
              </ChipRow>
              {destCurs.length > 1 ? (
                <>
                  <Label>{kind === 'card_payment' ? '¿Qué saldo pagas?' : '¿En qué moneda entra?'}</Label>
                  <ChipRow>
                    {destCurs.map((c) => (
                      <Chip
                        key={c}
                        label={`Saldo en ${c}`}
                        selected={targetCur === c}
                        onPress={() => {
                          setToCur(c);
                          setToAmountText('');
                        }}
                      />
                    ))}
                  </ChipRow>
                </>
              ) : null}
              {needsTo ? (
                <>
                  <Label>{kind === 'card_payment' ? `Se abona al saldo en ${targetCur}` : `Entra en ${targetCur}`}</Label>
                  <Row>
                    <Text style={{ color: C.muted, fontSize: 18 }}>{currencyInfo(targetCur).symbol}</Text>
                    <Input
                      style={{ flex: 1, minWidth: 0 }}
                      value={toAmountText}
                      onChangeText={setToAmountText}
                      keyboardType="decimal-pad"
                      placeholder={toSuggested ? String(toSuggested) : '0.00'}
                    />
                  </Row>
                  <Muted>
                    Pagas {money(amount, effCur)} y se abonan {money(toAmount ?? 0, targetCur!)}. Usa lo que diga tu comprobante.
                  </Muted>
                </>
              ) : null}
            </>
          ) : null}

          {loanSplitOn && amount > 0 ? (
            <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 12, gap: 6 }}>
              <Text style={{ color: C.text, fontWeight: '700' }}>Reparto del pago</Text>
              <Muted>Calculado con la tabla de amortización (saldo {money(loanBalance, effCur)}). Corrígelo con lo que diga tu comprobante.</Muted>
              <Row>
                <Text style={{ color: C.text, flex: 1 }}>Intereses</Text>
                <Input
                  style={{ flex: 1, minWidth: 0 }}
                  value={interestText}
                  onChangeText={setInterestText}
                  keyboardType="decimal-pad"
                  placeholder={String(suggestedSplit.interest)}
                />
              </Row>
              <Row>
                <Text style={{ color: C.text, flex: 1 }}>Seguros y cargos</Text>
                <Input
                  style={{ flex: 1, minWidth: 0 }}
                  value={chargesText}
                  onChangeText={setChargesText}
                  keyboardType="decimal-pad"
                  placeholder={String(suggestedSplit.charges)}
                />
              </Row>
              <Row>
                <Text style={{ color: C.text, flex: 1, fontWeight: '700' }}>A capital (baja la deuda)</Text>
                <Text style={{ color: splitCapital < 0 ? C.danger : C.ok, fontWeight: '800' }}>{money(splitCapital, effCur)}</Text>
              </Row>
              {interestText || chargesText ? (
                <Text
                  onPress={() => {
                    setInterestText('');
                    setChargesText('');
                  }}
                  style={{ color: C.primary, fontSize: 13 }}>
                  Volver al cálculo automático
                </Text>
              ) : null}
            </View>
          ) : null}
          {lentSource ? (
            <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 12, gap: 6 }}>
              <Muted>El monto de arriba es lo que te devolvieron del préstamo (baja lo que te deben).</Muted>
              <Input value={lentInterestText} onChangeText={setLentInterestText} keyboardType="decimal-pad" placeholder="Intereses que te pagaron (opcional)" />
            </View>
          ) : null}
          {isRollover && !loanSplitOn ? (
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
                <Chip label={showCatEditor ? 'Cerrar' : '＋ Nueva'} onPress={() => setShowCatEditor(!showCatEditor)} />
                <Chip label="✏️ Editar" onPress={() => router.push('/categorias')} />
              </ChipRow>
              {showCatEditor && household ? (
                <CategoryEditor
                  householdId={household.id}
                  isIncome={kind === 'income'}
                  onSaved={(c) => {
                    setShowCatEditor(false);
                    setCategoryId(c.id);
                    refresh();
                  }}
                  onCancel={() => setShowCatEditor(false)}
                />
              ) : null}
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
          <DateField value={date} onChange={setDate} />

          {kind === 'expense' && method?.account.kind === 'credit' ? (
            <>
              <Label>¿A meses?</Label>
              <ChipRow>
                {[1, 3, 6, 9, 12, 18, 24].map((n) => (
                  <Chip key={n} label={n === 1 ? 'Una exhibición' : `${n} meses`} selected={installments === n} onPress={() => setInstallments(n)} />
                ))}
              </ChipRow>
              {installments > 1 && amount > 0 ? <Muted>{money(amount / installments, effCur)} al mes</Muted> : null}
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
          {!photo && existingReceipt ? <Muted>📎 Ya tiene un ticket guardado. Toma otra foto solo si quieres reemplazarlo.</Muted> : null}
        </Card>

        {readOnly ? (
          <Muted style={{ textAlign: 'center' }}>
            Solo la persona de este movimiento o quien administra el hogar (👑) puede cambiarlo.
          </Muted>
        ) : (
          <>
            <Button
              title={`${editing ? 'Guardar cambios' : 'Guardar'} ${amount > 0 ? money(amount, effCur) : ''}`}
              onPress={save}
              loading={saving}
              disabled={!method || amount <= 0}
            />
            {editing ? <Button title="Eliminar movimiento" onPress={removeTx} variant="danger" /> : null}
          </>
        )}
      </Screen>
  );
}

function kindEmoji(k: AccountKind) {
  return k === 'credit' ? '💳' : k === 'debit' ? '🏦' : k === 'cash' ? '💵' : k === 'savings' ? '🐷' : k === 'receivable' ? '🤝' : '📄';
}
