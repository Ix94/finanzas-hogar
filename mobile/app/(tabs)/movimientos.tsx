import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, Text, View } from 'react-native';

import { C, Card, Chip, ChipRow, Empty, Loading, Muted, Row, Screen } from '@/components/ui';
import { verifyIdentity } from '@/lib/biometric';
import { money, shortDate } from '@/lib/format';
import { applyPending } from '@/lib/offline';
import { canModifyTx } from '@/lib/permissions';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { receiptUrl } from '@/lib/upload';
import { TX_KIND_LABEL, type Account, type Card as CardT, type Category, type Transaction } from '@/lib/types';

interface Data {
  txs: Transaction[];
  accounts: Account[];
  cards: CardT[];
  categories: Category[];
}

async function load(householdId: string): Promise<Data> {
  const [txs, accounts, cards, categories] = await Promise.all([
    supabase.from('transactions').select('*').eq('household_id', householdId).order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(200),
    supabase.from('accounts').select('*').eq('household_id', householdId),
    supabase.from('cards').select('*').eq('household_id', householdId),
    supabase.from('categories').select('*').eq('household_id', householdId),
  ]);
  // Incluye lo registrado sin conexión que aún no se sincroniza.
  const all = applyPending('transactions', (txs.data ?? []) as Transaction[]).sort(
    (a, b) => b.occurred_on.localeCompare(a.occurred_on) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
  );
  return { txs: all, accounts: accounts.data ?? [], cards: cards.data ?? [], categories: categories.data ?? [] };
}

const ICON: Record<string, string> = {
  expense: '🔻', income: '🟢', transfer: '🔁', card_payment: '💳', cash_advance: '🏧', fee: '⚠️', interest: '⚠️', refund: '↩️',
};

export default function Movimientos() {
  const { household, members, activeMember, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, { txs: [], accounts: [], cards: [], categories: [] } as Data);
  const [memberFilter, setMemberFilter] = useState<string | null>(null);
  const [accountFilter, setAccountFilter] = useState<string | null>(null);
  const cur = household?.currency ?? 'MXN';

  const acc = useMemo(() => new Map(d.accounts.map((a) => [a.id, a])), [d.accounts]);
  const card = useMemo(() => new Map(d.cards.map((c) => [c.id, c])), [d.cards]);
  const cat = useMemo(() => new Map(d.categories.map((c) => [c.id, c])), [d.categories]);
  const mem = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const filtered = d.txs.filter(
    (t) =>
      (!memberFilter || t.member_id === memberFilter) &&
      (!accountFilter || t.account_id === accountFilter || t.to_account_id === accountFilter),
  );
  const groups = new Map<string, Transaction[]>();
  for (const t of filtered) groups.set(t.occurred_on, [...(groups.get(t.occurred_on) ?? []), t]);

  /** Explica por qué no se puede tocar un movimiento ajeno. */
  function denied(t: Transaction): boolean {
    if (canModifyTx(t, activeMember, household, members)) return false;
    const owner = t.member_id ? mem.get(t.member_id)?.display_name : null;
    Alert.alert('Solo lectura', `Este movimiento es de ${owner ?? 'otra persona'}. Solo esa persona o quien administra el hogar (👑) puede cambiarlo.`);
    return true;
  }

  async function edit(t: Transaction & { _pending?: boolean }) {
    if (denied(t)) return;
    if (t._pending)
      return Alert.alert(
        'Por sincronizar',
        'Este movimiento se hizo sin conexión y aún no llega al servidor. Podrás editarlo cuando se sincronice; si te equivocaste, mantenlo presionado para borrarlo.',
      );
    if (!(await verifyIdentity('Confirma para editar el movimiento'))) return;
    router.push({ pathname: '/nuevo', params: { id: t.id } });
  }

  async function remove(t: Transaction) {
    if (denied(t)) return;
    if (!(await verifyIdentity('Confirma para borrar el movimiento'))) return;
    const go = async () => {
      // La comisión ligada se borra junto con el movimiento.
      await supabase.from('transactions').delete().eq('related_tx_id', t.id);
      const { error } = await supabase.from('transactions').delete().eq('id', t.id);
      if (error) Alert.alert('Error', error.message);
      else refresh();
    };
    if (Platform.OS === 'web') {
      if (confirm('¿Eliminar este movimiento?')) go();
    } else {
      Alert.alert('Eliminar movimiento', `${TX_KIND_LABEL[t.kind]} por ${money(t.amount, t.currency ?? cur)}`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: go },
      ]);
    }
  }

  async function openReceipt(path: string) {
    const url = await receiptUrl(path);
    if (url) Linking.openURL(url);
  }

  if (loading && d.txs.length === 0) return <Loading />;

  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      <ChipRow>
        <Chip label="Todos" selected={!memberFilter} onPress={() => setMemberFilter(null)} />
        {members.filter((m) => !m.archived).map((m) => (
          <Chip key={m.id} label={m.display_name} color={m.color} selected={memberFilter === m.id} onPress={() => setMemberFilter(memberFilter === m.id ? null : m.id)} />
        ))}
      </ChipRow>
      <ChipRow>
        {d.accounts.filter((a) => !a.archived).map((a) => (
          <Chip key={a.id} label={a.name} selected={accountFilter === a.id} onPress={() => setAccountFilter(accountFilter === a.id ? null : a.id)} />
        ))}
      </ChipRow>

      {filtered.length === 0 ? <Empty>No hay movimientos. Toca “＋ Registrar” para agregar el primero.</Empty> : null}

      {[...groups.entries()].map(([date, txs]) => (
        <Card key={date}>
          <Muted>{shortDate(date)}</Muted>
          {txs.map((t) => {
            const a = acc.get(t.account_id);
            const to = t.to_account_id ? acc.get(t.to_account_id) : null;
            const c = t.card_id ? card.get(t.card_id) : null;
            const who = t.member_id ? mem.get(t.member_id)?.display_name : null;
            const category = t.category_id ? cat.get(t.category_id) : null;
            const positive = t.kind === 'income' || t.kind === 'refund';
            const neutral = t.kind === 'transfer' || t.kind === 'card_payment' || t.kind === 'cash_advance';
            const rollover = t.kind === 'card_payment' && a?.kind === 'credit';
            const title = t.description || (category ? `${category.icon ?? ''} ${category.name}` : TX_KIND_LABEL[t.kind]);
            return (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityHint="Abre el movimiento para editarlo"
                onPress={() => edit(t)}
                onLongPress={() => remove(t)}
                style={{ paddingVertical: 6 }}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontWeight: '600' }}>
                      {ICON[t.kind]} {title}
                    </Text>
                    <Muted>
                      {a?.name}
                      {c?.last4 ? ` ••${c.last4}${c.role === 'adicional' ? ' (adicional)' : ''}` : ''}
                      {to ? ` → ${to.name}` : ''}
                      {who ? ` · ${who}` : ''}
                      {t.installments > 1 ? ` · ${t.installments} meses` : ''}
                    </Muted>
                    {[a, to].some((x) => x?.opening_date && t.occurred_on < x.opening_date) ? (
                      <Text style={{ color: C.warning, fontSize: 12 }}>
                        ⚠️ Anterior al saldo inicial de {[a, to].filter((x) => x?.opening_date && t.occurred_on < x.opening_date).map((x) => x!.name).join(' y ')}: no cambia
                        ese saldo. Toca para editar y elegir “Que sí cuente”.
                      </Text>
                    ) : null}
                    {(t as Transaction & { _pending?: boolean })._pending ? (
                      <Text style={{ color: '#3730a3', fontSize: 12 }}>⏳ Por sincronizar</Text>
                    ) : null}
                    {rollover ? <Text style={{ color: C.warning, fontSize: 12 }}>Pagada con otra tarjeta de crédito: la deuda solo cambió de banco</Text> : null}
                    {t.receipt_path ? (
                      <Text style={{ color: C.primary, fontSize: 13 }} onPress={() => openReceipt(t.receipt_path!)}>
                        📎 Ver ticket
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontWeight: '700', color: positive ? C.ok : neutral ? C.muted : C.text }}>
                      {positive ? '+' : neutral ? '' : '−'}
                      {money(t.amount, t.currency ?? cur)}
                    </Text>
                    {t.currency && t.currency !== cur && t.amount_base != null ? <Muted>≈ {money(t.amount_base, cur)}</Muted> : null}
                    {t.to_currency && t.to_amount != null ? <Muted>→ {money(t.to_amount, t.to_currency)}</Muted> : null}
                  </View>
                </Row>
              </Pressable>
            );
          })}
        </Card>
      ))}
      {filtered.length > 0 ? <Muted style={{ textAlign: 'center' }}>Toca un movimiento para editarlo; mantenlo presionado para eliminarlo.</Muted> : null}
    </Screen>
  );
}
