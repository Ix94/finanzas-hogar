import { useState } from 'react';
import { Alert, Pressable, Text } from 'react-native';

import { CategoryEditor } from '@/components/categories';
import { C, Card, Chip, ChipRow, H2, Loading, Muted, Row, Screen } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { useApp, useHouseholdData } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';

async function load(hid: string): Promise<Category[]> {
  const { data } = await supabase.from('categories').select('*').eq('household_id', hid).order('name');
  return data ?? [];
}

/** Crear, renombrar, cambiar icono y ocultar categorías de gasto e ingreso. */
export default function Categorias() {
  const { household, refresh } = useApp();
  const [cats, loading] = useHouseholdData(load, [] as Category[]);
  const [isIncome, setIsIncome] = useState(false);
  const [editing, setEditing] = useState<Category | 'new' | null>(null);

  const list = cats.filter((c) => c.is_income === isIncome);
  const active = list.filter((c) => !c.archived);
  const hidden = list.filter((c) => c.archived);

  async function setArchived(c: Category, archived: boolean) {
    if (archived) {
      const ok = await confirmAction(
        'Ocultar categoría',
        `“${c.name}” deja de aparecer al registrar. Los movimientos que ya la usan la conservan.`,
        'Ocultar',
      );
      if (!ok) return;
    }
    const { error } = await supabase.from('categories').update({ archived }).eq('id', c.id);
    if (error) Alert.alert('Error', error.message);
    else refresh();
  }

  if (loading && cats.length === 0) return <Loading />;

  return (
    <Screen edges={['bottom']} onRefresh={refresh}>
      <ChipRow>
        <Chip label="🔻 Gastos" selected={!isIncome} onPress={() => { setIsIncome(false); setEditing(null); }} />
        <Chip label="🟢 Ingresos" selected={isIncome} onPress={() => { setIsIncome(true); setEditing(null); }} />
      </ChipRow>

      <Card>
        {editing && household ? (
          <CategoryEditor
            key={editing === 'new' ? 'new' : editing.id}
            householdId={household.id}
            isIncome={isIncome}
            category={editing === 'new' ? null : editing}
            onSaved={() => {
              setEditing(null);
              refresh();
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <Text onPress={() => setEditing('new')} style={{ color: C.primary, fontWeight: '700', paddingVertical: 4 }}>
            ＋ Nueva categoría de {isIncome ? 'ingreso' : 'gasto'}
          </Text>
        )}
      </Card>

      <Card>
        <H2>{isIncome ? 'Categorías de ingreso' : 'Categorías de gasto'}</H2>
        <Muted>Toca una para cambiar su nombre o icono. Son de todo el hogar.</Muted>
        {active.map((c) => (
          <Pressable key={c.id} onPress={() => setEditing(c)} style={{ paddingVertical: 8 }}>
            <Row>
              <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>
                {c.icon ?? '•'} {c.name}
              </Text>
              <Text onPress={() => setArchived(c, true)} style={{ color: C.muted, fontWeight: '600' }}>
                Ocultar
              </Text>
            </Row>
          </Pressable>
        ))}
        {hidden.length > 0 ? (
          <>
            <Muted style={{ marginTop: 8 }}>Ocultas</Muted>
            {hidden.map((c) => (
              <Row key={c.id} style={{ paddingVertical: 6 }}>
                <Text style={{ color: C.muted, flex: 1 }}>
                  {c.icon ?? '•'} {c.name}
                </Text>
                <Text onPress={() => setArchived(c, false)} style={{ color: C.primary, fontWeight: '600' }}>
                  Mostrar
                </Text>
              </Row>
            ))}
          </>
        ) : null}
      </Card>
    </Screen>
  );
}
