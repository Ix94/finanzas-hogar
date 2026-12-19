import { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardScroll } from './keyboard';

import { OfflineBanner } from './OfflineBanner';

export const C = {
  bg: '#f6f7fb',
  card: '#ffffff',
  text: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  primary: '#4f46e5',
  primarySoft: '#eef2ff',
  danger: '#dc2626',
  warning: '#ea580c',
  ok: '#16a34a',
};

export function Screen({
  children,
  scroll = true,
  edges = [],
  onRefresh,
  refreshing = false,
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: ('top' | 'bottom')[];
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={edges}>
      {scroll ? (
        <KeyboardScroll
          contentContainerStyle={s.screen}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}>
          <OfflineBanner />
          {children}
        </KeyboardScroll>
      ) : (
        <View style={[s.screen, { flex: 1 }]}>
          <OfflineBanner />
          {children}
        </View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H1({ children }: { children: ReactNode }) {
  return <Text style={s.h1}>{children}</Text>;
}

export function H2({ children }: { children: ReactNode }) {
  return <Text style={s.h2}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  return <Text style={[s.muted, style]}>{children}</Text>;
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}

export function Input(props: TextInputProps) {
  return <TextInput placeholderTextColor="#9ca3af" {...props} style={[s.input, props.style]} />;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
}) {
  const bg = variant === 'primary' ? C.primary : variant === 'danger' ? C.danger : C.primarySoft;
  const fg = variant === 'secondary' ? C.primary : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [s.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  color,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
}) {
  const accent = color ?? C.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[s.chip, selected && { backgroundColor: accent, borderColor: accent }]}>
      <Text style={[s.chipText, selected && { color: '#fff' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={s.chipRow}>{children}</View>;
}

export function ProgressBar({ pct, color, mark30 = true, markAt }: { pct: number; color: string; mark30?: boolean; markAt?: number }) {
  const width = `${Math.max(0, Math.min(100, pct))}%` as const;
  return (
    <View style={s.barTrack}>
      <View style={[s.barFill, { width, backgroundColor: color }]} />
      {markAt != null ? (
        <View style={[s.barMark, { left: `${Math.max(0, Math.min(100, markAt))}%` as const, backgroundColor: C.text }]} />
      ) : mark30 ? (
        <View style={s.barMark} />
      ) : null}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <ActivityIndicator color={C.primary} size="large" />
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <View style={{ padding: 24, alignItems: 'center' }}>
      <Muted style={{ textAlign: 'center' }}>{children}</Muted>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { padding: 16, gap: 12, paddingBottom: 100 }, // espacio para el botón flotante
  card: {
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  h1: { fontSize: 26, fontWeight: '700', color: C.text },
  h2: { fontSize: 17, fontWeight: '700', color: C.text },
  muted: { fontSize: 13, color: C.muted },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginTop: 4 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: C.text,
  },
  button: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  chip: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: '100%',
  },
  chipText: { fontSize: 14, color: C.text, fontWeight: '500' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  barTrack: { height: 10, borderRadius: 5, backgroundColor: '#eef0f4', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5 },
  barMark: { position: 'absolute', left: '30%', top: 0, bottom: 0, width: 2, backgroundColor: '#9ca3af' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
