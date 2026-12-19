import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { Button, C, Card, Empty, H2, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { dualMoney, money, utilizationColor } from '@/lib/format';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { ACCOUNT_KIND_LABEL, type Account, type AccountBalance, type Card as CardT } from '@/lib/types';

interface Data {
  accounts: Account[];
  cards: CardT[];
  balances: AccountBalance[];
}

async function load(householdId: string): Promise<Data> {
  const [a, c, b] = await Promise.all([
    supabase.from('accounts').select('*').eq('household_id', householdId).order('kind').order('created_at'),
    supabase.from('cards').select('*').eq('household_id', householdId).order('created_at'),
    supabase.from('account_balances').select('*').eq('household_id', householdId),
  ]);
  return { accounts: a.data ?? [], cards: c.data ?? [], balances: b.data ?? [] };
}

export default function Cuentas() {
  const { household, members, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, { accounts: [], cards: [], balances: [] } as Data);
  const [showArchived, setShowArchived] = useState(false);
  const cur = household?.currency ?? 'MXN';
  const name = (id: string | null) => members.find((m) => m.id === id)?.display_name ?? '—';
  const balRow = (id: string) => d.balances.find((b) => b.account_id === id);
  const balance = (id: string) => Number(balRow(id)?.balance ?? 0);

  const active = d.accounts.filter((a) => !a.archived);
  const archivedAccounts = d.accounts.filter((a) => a.archived);
  const archivedCards = d.cards.filter((c) => c.archived && active.some((a) => a.id === c.account_id));

  async function restore(what: 'accounts' | 'cards', id: string) {
    const { error } = await supabase.from(what).update({ archived: false }).eq('id', id);
    if (error) Alert.alert('Error', error.message);
    else refresh();
  }

  if (loading && d.accounts.length === 0) return <Loading />;

  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      <Button title="＋ Agregar cuenta o tarjeta de crédito" onPress={() => router.push('/cuenta-nueva')} />
      {active.length === 0 ? <Empty>Aún no hay cuentas. Agrega tu cuenta de ahorro y tus tarjetas de crédito.</Empty> : null}
      {active.map((a) => {
        const cards = d.cards.filter((c) => c.account_id === a.id && !c.archived);
        const bal = balance(a.id);
        const isDebt = a.kind === 'credit' || a.kind === 'loan';
        const br = balRow(a.id);
        const limitBase = Number(br?.credit_limit ?? a.credit_limit ?? 0);
        const pct = limitBase ? (bal / limitBase) * 100 : 0;
        const aCur = a.currency ?? cur;
        const native = br?.balance_main != null ? dualMoney(br.balance_main, aCur, br.balance_foreign, a.foreign_currency) : money(bal, cur);
        const showBase = (aCur !== cur || !!a.foreign_currency) && Math.abs(bal) > 0.005;
        return (
          <Card key={a.id}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Editar ${a.name}`}
              onPress={() => router.push({ pathname: '/cuenta-nueva', params: { id: a.id } })}>
              <Row>
                <View style={{ flex: 1 }}>
                  <H2>{a.name} ✏️</H2>
                  <Muted>
                    {ACCOUNT_KIND_LABEL[a.kind]}
                    {a.bank ? ` · ${a.bank}` : ''} · titular: {name(a.owner_member_id)}
                  </Muted>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontWeight: '700', fontSize: 16, color: isDebt && bal > 0 ? C.danger : C.text, textAlign: 'right' }}>{native}</Text>
                  <Muted>{isDebt ? 'deuda' : 'saldo'}{showBase ? ` · ≈ ${money(bal, cur)}` : ''}</Muted>
                </View>
              </Row>
            </Pressable>
            {a.kind === 'credit' && a.credit_limit ? (
              <>
                <ProgressBar pct={pct} color={utilizationColor(pct)} />
                <Muted>
                  Límite {money(a.credit_limit, a.credit_limit_currency ?? aCur)} · corte día {a.statement_day ?? '—'} · pagar {a.payment_due_days ?? '—'} días después
                  {a.annual_interest_rate ? ` · tasa ${a.annual_interest_rate}% anual` : ''}
                </Muted>
              </>
            ) : null}
            {cards.map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`Editar plástico terminación ${c.last4 ?? ''}`}
                onPress={() => router.push({ pathname: '/tarjeta-nueva', params: { cardId: c.id } })}>
                <Row style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10 }}>
                  <Text style={{ color: C.text, flexShrink: 1 }}>
                    💳 ••{c.last4 ?? '----'} · {name(c.holder_member_id)}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: c.role === 'adicional' ? C.warning : C.primary }}>
                    {c.role === 'adicional' ? `ADICIONAL de ${name(a.owner_member_id)}` : 'TITULAR'} ✏️
                  </Text>
                </Row>
              </Pressable>
            ))}
            {a.kind === 'loan' || a.kind === 'receivable' ? (
              <Text onPress={() => router.push({ pathname: '/prestamo', params: { id: a.id } })} style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>
                📄 Ver cuotas, cargos y tabla de amortización ›
              </Text>
            ) : null}
            {a.kind === 'credit' || a.kind === 'debit' ? (
              <Text onPress={() => router.push({ pathname: '/tarjeta-nueva', params: { accountId: a.id } })} style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>
                ＋ Agregar plástico {a.kind === 'credit' ? '(titular o adicional)' : 'de débito'}
              </Text>
            ) : null}
          </Card>
        );
      })}
      {active.length > 0 ? <Muted style={{ textAlign: 'center' }}>Toca una cuenta o un plástico para editarlo, archivarlo o eliminarlo.</Muted> : null}

      {archivedAccounts.length + archivedCards.length > 0 ? (
        <Text onPress={() => setShowArchived(!showArchived)} style={{ color: C.primary, fontWeight: '600', textAlign: 'center', paddingVertical: 8 }}>
          {showArchived ? 'Ocultar archivadas ▲' : `Ver archivadas (${archivedAccounts.length + archivedCards.length}) ▼`}
        </Text>
      ) : null}
      {showArchived ? (
        <Card>
          <H2>Archivadas</H2>
          <Muted>Su historial sigue contando en los análisis.</Muted>
          {archivedAccounts.map((a) => (
            <Row key={a.id} style={{ paddingVertical: 4 }}>
              <Text style={{ color: C.muted, flex: 1 }}>{a.name}</Text>
              <Text onPress={() => restore('accounts', a.id)} style={{ color: C.primary, fontWeight: '600' }}>
                Restaurar
              </Text>
            </Row>
          ))}
          {archivedCards.map((c) => (
            <Row key={c.id} style={{ paddingVertical: 4 }}>
              <Text style={{ color: C.muted, flex: 1 }}>
                💳 ••{c.last4} · {d.accounts.find((a) => a.id === c.account_id)?.name}
              </Text>
              <Text onPress={() => restore('cards', c.id)} style={{ color: C.primary, fontWeight: '600' }}>
                Restaurar
              </Text>
            </Row>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
