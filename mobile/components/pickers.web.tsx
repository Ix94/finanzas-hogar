import { createElement } from 'react';

import { C } from '@/components/ui';

const style = {
  backgroundColor: '#fff',
  border: `1px solid ${C.border}`,
  borderRadius: 12,
  padding: '12px 14px',
  fontSize: 16,
  color: C.text,
  fontFamily: 'inherit',
};

/** En la web se usa el calendario nativo del navegador (<input type="date">). */
export function DateField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (iso: string) => void;
  placeholder?: string;
  minimumDate?: Date;
}) {
  return createElement('input', {
    type: 'date',
    value: value ?? '',
    style,
    onChange: (e: { target: { value: string } }) => e.target.value && onChange(e.target.value),
  });
}

export function TimeField({ hour, minute, onChange }: { hour: number; minute: number; onChange: (hour: number, minute: number) => void }) {
  const value = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  return createElement('input', {
    type: 'time',
    value,
    style,
    onChange: (e: { target: { value: string } }) => {
      const [h, m] = e.target.value.split(':').map(Number);
      if (!Number.isNaN(h) && !Number.isNaN(m)) onChange(h, m);
    },
  });
}
