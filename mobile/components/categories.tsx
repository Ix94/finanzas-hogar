import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Chip, ChipRow, Input, Label, Muted, Row } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';

export const CATEGORY_ICONS = [
  '🛒', '🍽️', '⛽', '🚌', '🏠', '💡', '💧', '📱', '🌐', '🏥', '💊', '🎓', '👶', '🐶', '👕', '💇',
  '🎉', '🎬', '✈️', '🎁', '🔧', '🚗', '🧾', '🏦', '💼', '💰', '📈', '🤝', '⛪', '❤️',
];

/**
 * Formulario para crear o editar una categoría. Las categorías son del hogar:
 * lo que una persona crea lo ven todos.
 */
export function CategoryEditor({
  householdId,
  isIncome,
  category,
  onSaved,
  onCancel,
}: {
  householdId: string;
  isIncome: boolean;
  category?: Category | null;
  onSaved: (c: Category) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? (isIncome ? '💰' : '🧾'));
  const [saving, setSaving] = useState(false);

  async function save() {
    const n = name.trim();
    if (!n) return Alert.alert('Categoría', 'Escribe un nombre.');
    setSaving(true);
    const row = { name: n, icon: icon.trim() || null };
    const res = category
      ? await supabase.from('categories').update(row).eq('id', category.id).select('*').single()
      : await supabase.from('categories').insert({ ...row, household_id: householdId, is_income: isIncome }).select('*').single();
    setSaving(false);
    if (res.error) {
      const dup = res.error.code === '23505';
      return Alert.alert('No se pudo guardar', dup ? 'Ya existe una categoría con ese nombre.' : res.error.message);
    }
    onSaved(res.data as Category);
  }

  return (
    <View style={{ gap: 8 }}>
      <Label>{category ? 'Editar categoría' : isIncome ? 'Nueva categoría de ingreso' : 'Nueva categoría de gasto'}</Label>
      <Row>
        <Input value={icon} onChangeText={(t) => setIcon(t.slice(0, 4))} style={{ width: 64, textAlign: 'center', fontSize: 22 }} />
        <Input value={name} onChangeText={setName} placeholder={isIncome ? 'Ej. Remesas' : 'Ej. Pulpería'} style={{ flex: 1, minWidth: 0 }} autoFocus />
      </Row>
      <ChipRow>
        {CATEGORY_ICONS.map((e) => (
          <Chip key={e} label={e} selected={icon === e} onPress={() => setIcon(e)} />
        ))}
      </ChipRow>
      <Muted>Elige un icono o escribe cualquier emoji en el cuadro pequeño.</Muted>
      <Button title={category ? 'Guardar cambios' : 'Crear categoría'} onPress={save} loading={saving} />
      {onCancel ? <Button title="Cancelar" onPress={onCancel} variant="secondary" /> : null}
    </View>
  );
}
