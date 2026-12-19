import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { Button, C, Card, Chip, H2, Input, Loading, Muted, ProgressBar, Row, Screen } from '@/components/ui';
import { budgetColor, monthProgress } from '@/lib/budget';
import { isoDate, money, parseAmount } from '@/lib/format';
import { useApp } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';

interface Data {
  categories: Category[];
  limits: Record<string, number>;
  spent: Record<string, number>;
}

/** Presupuesto mensual por categoría de gasto. */
export default function Presupuestos() {
  const { household, refresh } = useApp();
  const cur = household?.currency ?? 'HNL';
  const hid = household?.id;
  const [d, setD] = useState<Data | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!hid) return;
    const month = isoDate().slice(0, 8) + '01';
    Promise.all([
      supabase.from('categories').select('*').eq('household_id', hid).eq('is_income', false).eq('archived', false).order('name'),
      supabase.from('budgets').select('category_id, monthly_limit').eq('household_id', hid),
      supabase.from('monthly_spending').select('category_id, total').eq('household_id', hid).eq('month', month),
    ]).then(([c, b, s]) => {
      const limits: Record<string, number> = {};
      for (const r of b.data ?? []) limits[r.category_id] = Number(r.monthly_limit);
      const spent: Record<string, number> = {};
      for (const r of s.data ?? []) if (r.category_id) spent[r.category_id] = (spent[r.category_id] ?? 0) + Number(r.total);
      setD({ categories: (c.data as Category[]) ?? [], limits, spent });
    });
  }, [hid, reload]);

  if (!d) return <Loading />;

  const monthPct = monthProgress();
  const budgeted = d.categories.filter((c) => d.limits[c.id]);
  const totalLimit = budgeted.reduce((a, c) => a + d.limits[c.id], 0);
  const totalSpent = budgeted.reduce((a, c) => a + (d.spent[c.id] ?? 0), 0);
  const unbudgetedSpent = d.categories.filter((c) => !d.limits[c.id]).reduce((a, c) => a + (d.spent[c.id] ?? 0), 0);
  const totalPct = totalLimit ? (totalSpent / totalLimit) * 100 : 0;
  const changed = Object.keys(edits).length > 0;

  async function saveAll() {
    if (!hid) return;
    setSaving(true);
    const upserts: { household_id: string; category_id: string; monthly_limit: number }[] = [];
    const removes: string[] = [];
    for (const [id, text] of Object.entries(edits)) {
      const v = parseAmount(text);
      if (v > 0) upserts.push({ household_id: hid, category_id: id, monthly_limit: v });
      else if (d!.limits[id]) removes.push(id);
    }
    const r1 = upserts.length ? await supabase.from('budgets').upsert(upserts) : { error: null };
    const r2 = removes.length ? await supabase.from('budgets').delete().eq('household_id', hid).in('category_id', removes) : { error: null };
    setSaving(false);
    const error = r1.error ?? r2.error;
    if (error) return Alert.alert('No se pudo guardar', error.message);
    setEdits({});
    setReload((n) => n + 1);
    refresh();
  }

  return (
    <Screen edges={['bottom']}>
      <Card>
        <H2>Presupuesto del mes</H2>
        {totalLimit > 0 ? (
          <>
            <Row>
              <Text style={{ fontSize: 22, fontWeight: '800', color: budgetColor(totalPct, monthPct) }}>{money(totalSpent, cur)}</Text>
              <Muted>de {money(totalLimit, cur)}</Muted>
            </Row>
            <ProgressBar pct={totalPct} color={budgetColor(totalPct, monthPct)} markAt={monthPct} />
            <Row>
              <Muted>{Math.round(totalPct)}% gastado</Muted>
              <Muted>
                {totalLimit - totalSpent >= 0 ? `Quedan ${money(totalLimit - totalSpent, cur)}` : `Te pasaste ${money(totalSpent - totalLimit, cur)}`}
              </Muted>
            </Row>
            <Muted>
              La rayita negra es “hoy” ({Math.round(monthPct)}% del mes). Si la barra va más adelante que la rayita, están gastando más rápido de lo
              planeado.
            </Muted>
            {unbudgetedSpent > 0 ? <Muted>Además gastaron {money(unbudgetedSpent, cur)} en categorías sin presupuesto.</Muted> : null}
          </>
        ) : (
          <Muted>Escribe abajo cuánto quieren gastar al mes en cada categoría. Deja en blanco las que no quieran controlar.</Muted>
        )}
      </Card>

      <Card>
        <H2>Por categoría</H2>
        {d.categories.map((c) => {
          const limit = d.limits[c.id];
          const spent = d.spent[c.id] ?? 0;
          const pct = limit ? (spent / limit) * 100 : 0;
          const text = edits[c.id] ?? (limit ? String(limit) : '');
          return (
            <View key={c.id} style={{ gap: 4, paddingVertical: 4 }}>
              <Row>
                <Text style={{ color: C.text, flex: 1, fontWeight: '600' }}>
                  {c.icon} {c.name}
                </Text>
                <Muted>gastado {money(spent, cur)}</Muted>
              </Row>
              <Row>
                <Muted>Tope al mes</Muted>
                <Input
                  style={{ flex: 1, minWidth: 0 }}
                  value={text}
                  onChangeText={(t) => setEdits((e) => ({ ...e, [c.id]: t }))}
                  keyboardType="decimal-pad"
                  placeholder="Sin presupuesto"
                />
              </Row>
              {limit ? <ProgressBar pct={pct} color={budgetColor(pct, monthPct)} markAt={monthPct} /> : null}
            </View>
          );
        })}
        <Chip label="＋ Nueva categoría" onPress={() => router.push('/categorias')} />
      </Card>
      <Button title={changed ? 'Guardar presupuestos' : 'Sin cambios'} onPress={saveAll} loading={saving} disabled={!changed} />
      <Muted style={{ textAlign: 'center' }}>Al llegar al 80% y al 100% de un presupuesto les llega una alerta.</Muted>
    </Screen>
  );
}
