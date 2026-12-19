import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { DateField } from '@/components/pickers';
import { StatementDates } from '@/components/StatementDates';
import { Button, Card, Chip, ChipRow, H2, Input, Label, Loading, Muted, Row, Screen } from '@/components/ui';
import { bankSuggestions, mergeBanks } from '@/lib/banks';
import { confirmAction } from '@/lib/confirm';
import { currencyInfo } from '@/lib/currencies';
import { isoDate, longDate, parseAmount } from '@/lib/format';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { FREQ_LABEL, levelInstallment, type LoanFrequency } from '@/lib/loan';
import { ACCOUNT_KIND_LABEL, type Account, type AccountKind, type Loan } from '@/lib/types';

const KINDS: AccountKind[] = ['credit', 'debit', 'cash', 'savings', 'loan', 'receivable'];

/** Crear una cuenta o tarjeta de crédito, o editarla si llega `?id=`. */
export default function CuentaForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;
  const { household, members, activeMember, refresh } = useApp();
  const [loaded, setLoaded] = useState(!editing);
  const [kind, setKind] = useState<AccountKind>('credit');
  const [name, setName] = useState('');
  const [bank, setBank] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(activeMember?.id ?? null);
  const [balance, setBalance] = useState('');
  const [openingDate, setOpeningDate] = useState(isoDate());
  const [limit, setLimit] = useState('');
  const [cutDay, setCutDay] = useState('');
  const [dueDays, setDueDays] = useState('20');
  const [rate, setRate] = useState('');
  const [last4, setLast4] = useState('');
  const [saving, setSaving] = useState(false);
  // Préstamos
  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState('');
  const [term, setTerm] = useState('');
  const [freq, setFreq] = useState<LoanFrequency>('monthly');
  const [firstPay, setFirstPay] = useState<string | null>(null);
  const [installmentText, setInstallmentText] = useState('');
  const [fixedSchedule, setFixedSchedule] = useState(true);
  // Monedas (migración 0008)
  const [currency, setCurrency] = useState<string | null>(null); // null = la del hogar
  const [dual, setDual] = useState(false); // tarjeta bimoneda
  const [foreignBalance, setForeignBalance] = useState('');
  const [limitInForeign, setLimitInForeign] = useState(false);
  const [hasMovements, setHasMovements] = useState(false);

  // Bancos guardados del hogar
  const [savedBanks, setSavedBanks] = useState<{ id: string; name: string }[]>([]);
  const [newBank, setNewBank] = useState('');
  const [addingBank, setAddingBank] = useState(false);
  const [managingBanks, setManagingBanks] = useState(false);

  const isCredit = kind === 'credit';
  const isLoan = kind === 'loan' || kind === 'receivable';
  const isDebt = isCredit || kind === 'loan';
  const hasCard = kind === 'credit' || kind === 'debit';
  const householdId = household?.id;
  const base = household?.currency ?? 'HNL';
  const foreign = base === 'USD' ? 'EUR' : 'USD';
  const mainCur = currency ?? base;
  const suggestedInstallment = levelInstallment(parseAmount(principal) || parseAmount(balance), parseAmount(rate), Number(term) || 0, freq);
  const sym = (c: string) => currencyInfo(c).symbol;

  useEffect(() => {
    if (!householdId) return;
    supabase
      .from('banks')
      .select('id, name')
      .eq('household_id', householdId)
      .order('name')
      .then(({ data }) => setSavedBanks(data ?? []));
  }, [householdId]);

  useEffect(() => {
    if (!id) return;
    supabase
      .from('accounts')
      .select('*')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        const a = data as Account | null;
        if (a) {
          setKind(a.kind);
          setName(a.name);
          setBank(a.bank);
          setOwner(a.owner_member_id);
          setBalance(String(a.opening_balance ?? ''));
          if (a.opening_date) setOpeningDate(a.opening_date);
          setLimit(a.credit_limit != null ? String(a.credit_limit) : '');
          setCutDay(a.statement_day != null ? String(a.statement_day) : '');
          setDueDays(a.payment_due_days != null ? String(a.payment_due_days) : '20');
          setRate(a.annual_interest_rate != null ? String(a.annual_interest_rate) : '');
          setCurrency(a.currency ?? null);
          setDual(!!a.foreign_currency);
          setForeignBalance(a.opening_balance_foreign ? String(a.opening_balance_foreign) : '');
          setLimitInForeign(!!a.credit_limit_currency && a.credit_limit_currency !== a.currency);
        }
        setLoaded(true);
      });
    supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .or(`account_id.eq.${id},to_account_id.eq.${id}`)
      .then(({ count }) => setHasMovements((count ?? 0) > 0));
    supabase
      .from('loans')
      .select('*')
      .eq('account_id', id)
      .maybeSingle()
      .then(({ data }) => {
        const l = data as Loan | null;
        if (!l) return;
        setLender(l.lender ?? '');
        setPrincipal(l.principal != null ? String(l.principal) : '');
        setTerm(l.term_periods != null ? String(l.term_periods) : '');
        setFreq(l.frequency);
        setFirstPay(l.first_payment_date);
        setInstallmentText(l.installment != null ? String(l.installment) : '');
        setFixedSchedule(l.fixed_schedule);
      });
  }, [id]);

  // El banco actual de la cuenta siempre aparece, aunque no esté en la lista guardada.
  const banks = mergeBanks(
    [...(bank ? [bank] : []), ...savedBanks.map((b) => b.name)],
    bankSuggestions(household?.currency),
  );
  const sameBank = (a: string | null, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

  /** Guarda el banco en la lista del hogar (si ya existe, no pasa nada). */
  async function rememberBank(bankName: string) {
    if (!householdId || savedBanks.some((b) => sameBank(b.name, bankName))) return;
    const { data } = await supabase.from('banks').insert({ household_id: householdId, name: bankName }).select('id, name').single();
    if (data) setSavedBanks((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
  }

  async function addBank() {
    const n = newBank.trim();
    if (!n) return;
    await rememberBank(n);
    setBank(n);
    setNewBank('');
    setAddingBank(false);
  }

  async function forgetBank(b: { id: string; name: string }) {
    const ok = await confirmAction('Quitar banco', `¿Quitar “${b.name}” de la lista del hogar? Las cuentas que ya lo usan no cambian.`, 'Quitar', true);
    if (!ok) return;
    await supabase.from('banks').delete().eq('id', b.id);
    setSavedBanks((prev) => prev.filter((x) => x.id !== b.id));
  }

  async function save() {
    if (!household) return;
    const finalName = name.trim() || [bank, ACCOUNT_KIND_LABEL[kind]].filter(Boolean).join(' ');
    if (!finalName) return Alert.alert('Nombre', 'Ponle un nombre, p. ej. “BAC Visa”.');
    const day = Number(cutDay);
    if (isCredit && !(day >= 1 && day <= 31)) return Alert.alert('Fecha de corte', 'Escribe el día de corte (1 a 31). Viene en tu estado de cuenta.');
    if (isCredit && parseAmount(limit) <= 0) return Alert.alert('Límite', 'Escribe el límite de crédito.');
    if (last4 && !/^\d{4}$/.test(last4)) return Alert.alert('Tarjeta', 'Solo los últimos 4 dígitos.');

    setSaving(true);
    try {
      if (bank) await rememberBank(bank);
      const isDual = isCredit && dual && mainCur === base;
      const row = {
        kind,
        currency: mainCur,
        foreign_currency: isDual ? foreign : null,
        opening_balance_foreign: isDual ? parseAmount(foreignBalance) : 0,
        credit_limit_currency: isCredit ? (isDual && limitInForeign ? foreign : mainCur) : null,
        name: finalName,
        bank: bank || null,
        owner_member_id: owner,
        opening_balance: parseAmount(balance),
        opening_date: openingDate,
        credit_limit: isCredit ? parseAmount(limit) : null,
        statement_day: isCredit ? day : null,
        payment_due_days: isCredit ? Number(dueDays) || 20 : null,
        annual_interest_rate: isCredit || isLoan ? parseAmount(rate) || null : null,
      };
      let accountId = id ?? '';
      if (editing) {
        const { error } = await supabase.from('accounts').update(row).eq('id', id);
        if (error) throw error;
      } else {
        const { data: acc, error } = await supabase
          .from('accounts')
          .insert({ ...row, household_id: household.id })
          .select('id')
          .single();
        if (error) throw error;
        accountId = acc.id;
        if (hasCard && owner && last4) {
          const { error: cErr } = await supabase.from('cards').insert({
            household_id: household.id,
            account_id: acc.id,
            holder_member_id: owner,
            role: 'titular',
            last4,
          });
          if (cErr) throw cErr;
        }
      }
      if (isLoan) {
        const { error: lErr } = await supabase.from('loans').upsert({
          account_id: accountId,
          household_id: household.id,
          lender: (kind === 'receivable' ? lender.trim() : bank ?? lender.trim()) || null,
          principal: parseAmount(principal) || parseAmount(balance) || null,
          annual_rate: parseAmount(rate) || 0,
          term_periods: fixedSchedule ? Number(term) || null : null,
          frequency: freq,
          first_payment_date: fixedSchedule ? firstPay : null,
          installment: fixedSchedule ? parseAmount(installmentText) || suggestedInstallment || null : null,
          fixed_schedule: fixedSchedule,
        });
        if (lErr) throw lErr;
      }
      await refresh();
      if (isLoan && !editing) router.replace({ pathname: '/prestamo', params: { id: accountId } });
      else router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Si la cuenta tiene movimientos se archiva (se conserva el historial); si no, se borra. */
  async function removeAccount() {
    if (!id) return;
    const [{ count: a }, { count: b }] = await Promise.all([
      supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('account_id', id),
      supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('to_account_id', id),
    ]);
    const used = (a ?? 0) + (b ?? 0);
    if (used > 0) {
      const ok = await confirmAction(
        'Archivar cuenta',
        `Tiene ${used} movimiento(s). Se archiva: deja de aparecer, pero su historial y los análisis se conservan. Puedes restaurarla desde Tarjetas → Ver archivadas.`,
        'Archivar',
        true,
      );
      if (!ok) return;
      const { error } = await supabase.from('accounts').update({ archived: true }).eq('id', id);
      if (error) return Alert.alert('Error', error.message);
    } else {
      const ok = await confirmAction('Eliminar cuenta', 'No tiene movimientos. Se eliminará junto con sus plásticos.', 'Eliminar', true);
      if (!ok) return;
      const { error } = await supabase.from('accounts').delete().eq('id', id);
      if (error) return Alert.alert('Error', error.message);
    }
    await refresh();
    router.back();
  }

  if (!loaded) return <Loading />;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: editing ? 'Editar cuenta' : 'Nueva cuenta o tarjeta de crédito' }} />
      <Card>
        <Label>Tipo</Label>
        <ChipRow>
          {KINDS.map((k) => (
            <Chip key={k} label={ACCOUNT_KIND_LABEL[k]} selected={k === kind} onPress={() => setKind(k)} />
          ))}
        </ChipRow>
        {kind !== 'cash' && kind !== 'receivable' ? (
          <>
            <Label>Banco</Label>
            {managingBanks ? (
              <>
                <Muted>Toca un banco para quitarlo de la lista del hogar.</Muted>
                <ChipRow>
                  {savedBanks.map((b) => (
                    <Chip key={b.id} label={`✕ ${b.name}`} onPress={() => forgetBank(b)} />
                  ))}
                  <Chip label="Listo" selected onPress={() => setManagingBanks(false)} />
                </ChipRow>
              </>
            ) : (
              <ChipRow>
                {banks.map((b) => (
                  <Chip key={b.name} label={b.name} selected={sameBank(bank, b.name)} onPress={() => setBank(sameBank(bank, b.name) ? null : b.name)} />
                ))}
                <Chip label={addingBank ? 'Cerrar' : '＋ Otro banco'} onPress={() => setAddingBank(!addingBank)} />
                {savedBanks.length > 0 ? <Chip label="✏️ Lista" onPress={() => setManagingBanks(true)} /> : null}
              </ChipRow>
            )}
            {addingBank ? (
              <Row>
                <Input style={{ flex: 1, minWidth: 0 }} value={newBank} onChangeText={setNewBank} placeholder="Nombre del banco" autoFocus onSubmitEditing={addBank} />
                <Chip label="Agregar" onPress={addBank} />
              </Row>
            ) : null}
            <Muted>Los bancos que uses o agregues quedan guardados para todo el hogar.</Muted>
          </>
        ) : null}
        <Label>Moneda {isCredit ? 'principal' : 'de la cuenta'}</Label>
        <ChipRow>
          {[base, foreign].map((c) => (
            <Chip
              key={c}
              label={`${currencyInfo(c).flag} ${c}`}
              selected={mainCur === c}
              onPress={() => (editing && hasMovements ? Alert.alert('Moneda', 'La cuenta ya tiene movimientos; su moneda no se puede cambiar. Crea otra cuenta para la otra moneda.') : setCurrency(c))}
            />
          ))}
        </ChipRow>
        {isCredit && mainCur === base ? (
          <>
            <ChipRow>
              <Chip label={dual ? `✓ También cobra en ${foreign} (bimoneda)` : `＋ También cobra en ${foreign} (bimoneda)`} selected={dual} onPress={() => setDual(!dual)} />
            </ChipRow>
            <Muted>
              {dual
                ? `Las compras en ${sym(base)} se cobran en ${sym(base)} y las compras en ${foreign} se cobran en ${foreign}. Verás dos saldos y el pago por separado.`
                : 'Actívalo si tu estado de cuenta trae saldo en lempiras y en dólares.'}
            </Muted>
          </>
        ) : null}
        <Label>Nombre</Label>
        <Input value={name} onChangeText={setName} placeholder={isCredit ? 'BAC Visa' : kind === 'cash' ? 'Cartera' : 'Cuenta de ahorro'} />
        <Label>{kind === 'loan' ? '¿Quién debe el préstamo?' : kind === 'receivable' ? '¿Quién prestó el dinero?' : `Titular (dueño de la ${isCredit ? 'línea de crédito' : 'cuenta'})`}</Label>
        <ChipRow>
          {members.filter((m) => !m.archived).map((m) => (
            <Chip key={m.id} label={m.display_name} color={m.color} selected={owner === m.id} onPress={() => setOwner(m.id)} />
          ))}
        </ChipRow>
        <Label>
          {kind === 'receivable'
            ? 'Lo que te deben ahora'
            : kind === 'loan'
              ? 'Saldo pendiente del préstamo'
              : editing
                ? isDebt ? 'Deuda al registrarla' : 'Saldo al registrarla'
                : isDebt ? 'Deuda actual' : 'Saldo actual'}
        </Label>
        <Row>
          <Muted>{sym(mainCur)}</Muted>
          <Input style={{ flex: 1, minWidth: 0 }} value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="0.00" />
        </Row>
        {isCredit && dual && mainCur === base ? (
          <Row>
            <Muted>{sym(foreign)}</Muted>
            <Input style={{ flex: 1, minWidth: 0 }} value={foreignBalance} onChangeText={setForeignBalance} keyboardType="decimal-pad" placeholder={`Deuda en ${foreign}`} />
          </Row>
        ) : null}
        <Label>{isDebt ? 'Deuda' : 'Saldo'} al día</Label>
        <DateField value={openingDate} onChange={setOpeningDate} />
        <Muted>
          Es el punto de partida: cuentan los movimientos desde el {longDate(openingDate)}. Los de días anteriores se toman como ya incluidos
          en este monto. Si vas a registrar movimientos viejos, pon aquí una fecha anterior a ellos.
        </Muted>
      </Card>

      {isLoan ? (
        <Card>
          <H2>{kind === 'loan' ? '📄 Datos del préstamo' : '🤝 Datos del préstamo que diste'}</H2>
          {kind === 'receivable' ? (
            <>
              <Label>¿A quién le prestaste?</Label>
              <Input value={lender} onChangeText={setLender} placeholder="Ej. Juan" />
            </>
          ) : bank ? null : (
            <>
              <Label>Prestamista (si no es un banco)</Label>
              <Input value={lender} onChangeText={setLender} placeholder="Ej. Cooperativa, tío Carlos" />
            </>
          )}
          <Label>Monto original prestado</Label>
          <Input value={principal} onChangeText={setPrincipal} keyboardType="decimal-pad" placeholder={balance || '100,000'} />
          <Label>Tasa de interés anual % (0 si no cobra)</Label>
          <Input value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="Ej. 18" />
          <ChipRow>
            <Chip label="Cuota fija (nivelada)" selected={fixedSchedule} onPress={() => setFixedSchedule(true)} />
            <Chip label="Sin cuota fija" selected={!fixedSchedule} onPress={() => setFixedSchedule(false)} />
          </ChipRow>
          {fixedSchedule ? (
            <>
              <Label>¿Cada cuánto se paga?</Label>
              <ChipRow>
                {(['monthly', 'biweekly', 'weekly'] as LoanFrequency[]).map((f) => (
                  <Chip key={f} label={FREQ_LABEL[f]} selected={freq === f} onPress={() => setFreq(f)} />
                ))}
              </ChipRow>
              <Label>Plazo total (número de cuotas)</Label>
              <Input value={term} onChangeText={setTerm} keyboardType="number-pad" placeholder="Ej. 36" />
              <Label>Fecha del primer pago</Label>
              <DateField value={firstPay} onChange={setFirstPay} placeholder="Elegir fecha" />
              <Label>Cuota (capital + interés, sin seguros)</Label>
              <Input
                value={installmentText}
                onChangeText={setInstallmentText}
                keyboardType="decimal-pad"
                placeholder={suggestedInstallment ? String(suggestedInstallment) : '0.00'}
              />
              <Muted>
                {suggestedInstallment
                  ? `Cuota nivelada calculada: ${suggestedInstallment}. Si tu banco cobra otra, escríbela.`
                  : 'Escribe monto, tasa y plazo para calcular la cuota.'}{' '}
                Los seguros y otros cargos se agregan en el detalle del préstamo.
              </Muted>
            </>
          ) : (
            <Muted>Registra los abonos cuando los hagas; no se programan avisos de cuota.</Muted>
          )}
        </Card>
      ) : null}

      {isCredit ? (
        <Card>
          <Label>Límite de crédito</Label>
          {dual && mainCur === base ? (
            <>
              <ChipRow>
                <Chip label={`En ${base}`} selected={!limitInForeign} onPress={() => setLimitInForeign(false)} />
                <Chip label={`En ${foreign}`} selected={limitInForeign} onPress={() => setLimitInForeign(true)} />
              </ChipRow>
              <Muted>Ambos saldos comparten este límite; se convierte con el tipo de cambio del día.</Muted>
            </>
          ) : null}
          <Input value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="30,000" />
          <Label>Día de corte</Label>
          <Input value={cutDay} onChangeText={setCutDay} keyboardType="number-pad" placeholder="Ej. 15" maxLength={2} />
          <Label>Días para pagar después del corte</Label>
          <ChipRow>
            {['20', '21', '25', '28'].map((n) => (
              <Chip key={n} label={`${n} días`} selected={dueDays === n} onPress={() => setDueDays(n)} />
            ))}
          </ChipRow>
          <Input value={dueDays} onChangeText={setDueDays} keyboardType="number-pad" maxLength={2} />
          <Label>Tasa de interés anual (opcional)</Label>
          <Input value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="Ej. 54" />
        </Card>
      ) : null}

      {isCredit && editing && household && id ? (
        <StatementDates
          householdId={household.id}
          accountId={id}
          statementDay={Number(cutDay) || null}
          dueDays={Number(dueDays) || null}
          currency={mainCur}
          foreignCurrency={dual && mainCur === base ? foreign : null}
        />
      ) : null}
      {isCredit && !editing ? <Muted>Después de guardarla podrás capturar fechas exactas de corte y pago de cada mes.</Muted> : null}

      {hasCard && !editing ? (
        <Card>
          <Label>Últimos 4 dígitos del plástico del titular (opcional)</Label>
          <Input value={last4} onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="1234" maxLength={4} />
          <Muted>Nunca escribas el número completo. Las tarjetas adicionales se agregan después desde la pestaña Tarjetas.</Muted>
        </Card>
      ) : null}

      <Button title={editing ? 'Guardar cambios' : 'Guardar'} onPress={save} loading={saving} />
      {editing ? <Button title="Archivar o eliminar cuenta" onPress={removeAccount} variant="secondary" /> : null}
    </Screen>
  );
}
