import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { DateField } from '@/components/pickers';
import { C, Card, Chip, ChipRow, H2, Loading, Muted, Row, Screen } from '@/components/ui';
import { dualMoney, isoDate, money, shortDate } from '@/lib/format';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';

interface Line {
  account_id: string;
  kind: string;
  name: string;
  currency: string;
  foreign_currency: string | null;
  balance_main: number;
  balance_foreign: number;
  balance: number;
}

const GROUPS: { title: string; side: 'asset' | 'liability'; kinds: string[] }[] = [
  { title: '🏦 Bancos', side: 'asset', kinds: ['debit', 'savings'] },
  { title: '💵 Efectivo', side: 'asset', kinds: ['cash'] },
  { title: '🤝 Me deben', side: 'asset', kinds: ['receivable'] },
  { title: '💳 Tarjetas de crédito', side: 'liability', kinds: ['credit'] },
  { title: '📄 Préstamos', side: 'liability', kinds: ['loan'] },
];

function endOfLastMonth() {
  const d = new Date();
  return isoDate(new Date(d.getFullYear(), d.getMonth(), 0));
}
function endOfMonthsAgo(n: number) {
  const d = new Date();
  return isoDate(new Date(d.getFullYear(), d.getMonth() - n + 1, 0));
}

/** Balance general: lo que tienen (activos), lo que deben (pasivos) y la diferencia (patrimonio). */
export default function Balance() {
  const { household } = useApp();
  const cur = household?.currency ?? 'HNL';
  const today = isoDate();
  const [compare, setCompare] = useState(endOfLastMonth());
  const [now, setNow] = useState<Line[] | null>(null);
  const [before, setBefore] = useState<Line[]>([]);
  const hid = household?.id;

  useEffect(() => {
    if (!hid) return;
    supabase.rpc('balance_sheet', { p_household: hid, p_date: today }).then(({ data }) => setNow((data as Line[]) ?? []));
  }, [hid, today]);
  useEffect(() => {
    if (!hid) return;
    supabase.rpc('balance_sheet', { p_household: hid, p_date: compare }).then(({ data }) => setBefore((data as Line[]) ?? []));
  }, [hid, compare]);

  if (!now) return <Loading />;

  const prev = (id: string) => Number(before.find((b) => b.account_id === id)?.balance ?? 0);
  const sum = (lines: Line[], kinds: string[]) => lines.filter((l) => kinds.includes(l.kind)).reduce((a, l) => a + Number(l.balance), 0);
  const assetKinds = GROUPS.filter((g) => g.side === 'asset').flatMap((g) => g.kinds);
  const debtKinds = GROUPS.filter((g) => g.side === 'liability').flatMap((g) => g.kinds);
  const assets = sum(now, assetKinds);
  const debts = sum(now, debtKinds);
  const assetsB = sum(before, assetKinds);
  const debtsB = sum(before, debtKinds);
  const net = assets - debts;
  const netB = assetsB - debtsB;

  const delta = (a: number, b: number, goodWhenUp: boolean) => {
    const d = a - b;
    if (Math.abs(d) < 0.005) return <Muted>sin cambio</Muted>;
    const good = goodWhenUp ? d > 0 : d < 0;
    return (
      <Text style={{ color: good ? C.ok : C.danger, fontSize: 12, fontWeight: '600' }}>
        {d > 0 ? '▲' : '▼'} {money(Math.abs(d), cur)}
      </Text>
    );
  };

  return (
    <Screen edges={['bottom']}>
      <Card>
        <H2>Patrimonio neto</H2>
        <Text style={{ fontSize: 28, fontWeight: '800', color: net >= 0 ? C.ok : C.danger }} adjustsFontSizeToFit numberOfLines={1}>
          {money(net, cur)}
        </Text>
        <Row>
          <Muted>
            Al {shortDate(compare)}: {money(netB, cur)}
          </Muted>
          {delta(net, netB, true)}
        </Row>
        <Muted>Lo que tienen (activos) menos lo que deben (pasivos). Si sube mes a mes, van por buen camino.</Muted>
      </Card>

      <Card>
        <Muted>Comparar con</Muted>
        <ChipRow>
          <Chip label="Fin del mes pasado" selected={compare === endOfLastMonth()} onPress={() => setCompare(endOfLastMonth())} />
          <Chip label="Hace 3 meses" selected={compare === endOfMonthsAgo(3)} onPress={() => setCompare(endOfMonthsAgo(3))} />
          <Chip label="Hace 6 meses" selected={compare === endOfMonthsAgo(6)} onPress={() => setCompare(endOfMonthsAgo(6))} />
        </ChipRow>
        <DateField value={compare} onChange={setCompare} />
      </Card>

      {(['asset', 'liability'] as const).map((side) => (
        <Card key={side}>
          <Row>
            <H2>{side === 'asset' ? 'Activos' : 'Pasivos'}</H2>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: side === 'asset' ? C.ok : C.danger }}>
                {money(side === 'asset' ? assets : debts, cur)}
              </Text>
              {side === 'asset' ? delta(assets, assetsB, true) : delta(debts, debtsB, false)}
            </View>
          </Row>
          {GROUPS.filter((g) => g.side === side).map((g) => {
            const lines = now.filter((l) => g.kinds.includes(l.kind));
            if (lines.length === 0) return null;
            const total = sum(now, g.kinds);
            const base = side === 'asset' ? assets : debts;
            return (
              <View key={g.title} style={{ gap: 4, marginTop: 6 }}>
                <Row>
                  <Text style={{ fontWeight: '700', color: C.text }}>
                    {g.title}
                    {base ? <Text style={{ color: C.muted, fontWeight: '400' }}>{`  ${Math.round((total / base) * 100)}%`}</Text> : null}
                  </Text>
                  <Text style={{ fontWeight: '700', color: C.text }}>{money(total, cur)}</Text>
                </Row>
                {lines.map((l) => (
                  <View key={l.account_id} style={{ backgroundColor: C.bg, borderRadius: 10, padding: 10, gap: 2 }}>
                    <Row>
                      <Text style={{ color: C.text, flexShrink: 1 }}>{l.name}</Text>
                      <Text style={{ color: C.text, fontWeight: '600', textAlign: 'right', flexShrink: 1 }}>
                        {dualMoney(l.balance_main, l.currency, l.balance_foreign, l.foreign_currency)}
                      </Text>
                    </Row>
                    <Row>
                      <Muted>
                        Al {shortDate(compare)}: {money(prev(l.account_id), cur)}
                      </Muted>
                      {delta(Number(l.balance), prev(l.account_id), side === 'asset')}
                    </Row>
                  </View>
                ))}
              </View>
            );
          })}
          {now.filter((l) => (side === 'asset' ? assetKinds : debtKinds).includes(l.kind)).length === 0 ? (
            <Muted>{side === 'asset' ? 'Aún no hay cuentas de banco ni efectivo.' : 'Sin deudas registradas. 🎉'}</Muted>
          ) : null}
        </Card>
      ))}
      <Muted style={{ textAlign: 'center' }}>Montos en otra moneda se suman en {cur} con el tipo de cambio de hoy.</Muted>
    </Screen>
  );
}
