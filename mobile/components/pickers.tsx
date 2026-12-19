import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { C } from '@/components/ui';
import { fromIso, isoDate, longDate, timeLabel } from '@/lib/format';

const fieldStyle = {
  backgroundColor: '#fff',
  borderWidth: 1,
  borderColor: C.border,
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
} as const;

/** Campo de fecha que abre el mini calendario del teléfono. Valor en formato AAAA-MM-DD. */
export function DateField({
  value,
  onChange,
  placeholder = 'Elegir fecha',
  minimumDate,
}: {
  value: string | null;
  onChange: (iso: string) => void;
  placeholder?: string;
  minimumDate?: Date;
}) {
  const [showIos, setShowIos] = useState(false);
  const current = value ? fromIso(value) : new Date();

  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: current,
        mode: 'date',
        minimumDate,
        onChange: (e: DateTimePickerEvent, d?: Date) => {
          if (e.type === 'set' && d) onChange(isoDate(d));
        },
      });
    } else {
      setShowIos(!showIos);
    }
  }

  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel="Elegir fecha" onPress={open} style={fieldStyle}>
        <Text style={{ fontSize: 16, color: value ? C.text : '#9ca3af' }}>📅 {value ? longDate(value) : placeholder}</Text>
      </Pressable>
      {showIos ? (
        <DateTimePicker
          value={current}
          mode="date"
          display="inline"
          minimumDate={minimumDate}
          onChange={(_e, d) => {
            if (d) onChange(isoDate(d));
            setShowIos(false);
          }}
        />
      ) : null}
    </View>
  );
}

/** Campo de hora y minutos con el reloj del teléfono. */
export function TimeField({
  hour,
  minute,
  onChange,
}: {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
}) {
  const [showIos, setShowIos] = useState(false);
  const value = new Date();
  value.setHours(hour, minute, 0, 0);

  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: 'time',
        onChange: (e: DateTimePickerEvent, d?: Date) => {
          if (e.type === 'set' && d) onChange(d.getHours(), d.getMinutes());
        },
      });
    } else {
      setShowIos(!showIos);
    }
  }

  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel="Elegir hora" onPress={open} style={fieldStyle}>
        <Text style={{ fontSize: 16, color: C.text }}>🕘 {timeLabel(hour, minute)}</Text>
      </Pressable>
      {showIos ? (
        <DateTimePicker
          value={value}
          mode="time"
          display="spinner"
          onChange={(_e, d) => {
            if (d) onChange(d.getHours(), d.getMinutes());
          }}
        />
      ) : null}
    </View>
  );
}
