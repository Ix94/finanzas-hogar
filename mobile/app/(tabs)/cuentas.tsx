import { router } from 'expo-router';
import { Alert, Platform, Pressable, Text, View } from 'react-native';

import { Button, C, Card, Empty, H2, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { money, utilizationColor } from '@/lib/format';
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
    supabase.from('accounts').select('*').eq('household_id', householdId).eq('archived', false).order('kind').order('created_at'),
    supabase.from('cards').select('*').eq('household_id', householdId).eq('archived', false).order('created_at'),
    supabase.from('account_balances').select('*').eq('household_id', householdId),
  ]);
  return { accounts: a.data ?? [], cards: c.data ?? [], balances: b.data ?? [] };
}

export default function Cuentas() {
  const { household, members, refresh } = useApp();
  const [d, loading] = useHouseholdData(load, { accounts: [], cards: [], balances: [] } as Data);
  const cur = household?.currency ?? 'MXN';
  const name = (id: string | null) => members.find((m) => m.id === id)?.display_name ?? '—';
  const balance = (id: string) => Number(d.balances.find((b) => b.account_id === id)?.balance ?? 0);

  function archive(what: 'accounts' | 'cards', id: string, label: string) {
    const go = async () => {
      const { error } = await supabase.from(what).update({ archived: true }).eq('id', id);
      if (error) Alert.alert('Error', error.message);
      else refresh();
    };
    const msg = `¿Ocultar “${label}”? El historial se conserva.`;
    if (Platform.OS === 'web') confirm(msg) && go();
    else Alert.alert('Ocultar', msg, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Ocultar', style: 'destructive', onPress: go }]);
  }

  if (loading && d.accounts.length === 0) return <Loading />;

  return (
    <Screen onRefresh={refresh} refreshing={loading}>
      <Button title="＋ Agregar cuenta o tarjeta de crédito" onPress={() => router.push('/cuenta-nueva')} />
      {d.accounts.length === 0 ? <Empty>Aún no hay cuentas. Agrega tu cuenta de nómina y tus tarjetas de crédito.</Empty> : null}
      {d.accounts.map((a) => {
        const cards = d.cards.filter((c) => c.account_id === a.id);
        const bal = balance(a.id);
        const isDebt = a.kind === 'credit' || a.kind === 'loan';
        const pct = a.credit_limit ? (bal / Number(a.credit_limit)) * 100 : 0;
        return (
          <Card key={a.id}>
            <Pressable onLongPress={() => archive('accounts', a.id, a.name)}>
              <Row>
                <View style={{ flex: 1 }}>
                  <H2>{a.name}</H2>
                  <Muted>
                    {ACCOUNT_KIND_LABEL[a.kind]}
                    {a.bank ? ` · ${a.bank}` : ''} · titular: {name(a.owner_member_id)}
                  </Muted>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontWeight: '700', fontSize: 16, color: isDebt && bal > 0 ? C.danger : C.text }}>{money(bal, cur)}</Text>
                  <Muted>{isDebt ? 'deuda' : 'saldo'}</Muted>
                </View>
              </Row>
            </Pressable>
            {a.kind === 'credit' && a.credit_limit ? (
              <>
                <ProgressBar pct={pct} color={utilizationColor(pct)} />
                <Muted>
                  Límite {money(a.credit_limit, cur)} · corte día {a.statement_day ?? '—'} · pagar {a.payment_due_days ?? '—'} días después
                  {a.annual_interest_rate ? ` · tasa ${a.annual_interest_rate}% anual` : ''}
                </Muted>
              </>
            ) : null}
            {cards.map((c) => (
              <Pressable key={c.id} onLongPress={() => archive('cards', c.id, `••${c.last4 ?? ''}`)}>
                <Row style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10 }}>
                  <Text style={{ color: C.text }}>
                    💳 ••{c.last4 ?? '----'} · {name(c.holder_member_id)}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: c.role === 'adicional' ? C.warning : C.primary,
                    }}>
                    {c.role === 'adicional' ? `ADICIONAL de ${name(a.owner_member_id)}` : 'TITULAR'}
                  </Text>
                </Row>
              </Pressable>
            ))}
            {a.kind === 'credit' || a.kind === 'debit' ? (
              <Text onPress={() => router.push({ pathname: '/tarjeta-nueva', params: { accountId: a.id } })} style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>
                ＋ Agregar plástico {a.kind === 'credit' ? '(titular o adicional)' : 'de débito'}
              </Text>
            ) : null}
          </Card>
        );
      })}
      {d.accounts.length > 0 ? <Muted style={{ textAlign: 'center' }}>Mantén presionada una cuenta o tarjeta para ocultarla.</Muted> : null}
    </Screen>
  );
}
