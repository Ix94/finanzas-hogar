import { useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path, Rect, Text as SvgText } from 'react-native-svg';

// Paleta validada (scripts/validate_palette.js del skill de visualización):
// azul y naranja pasan separación para daltonismo (ΔE 26.6) y visión normal (ΔE 35.2).
// El naranja queda bajo 3:1 contra blanco, por eso el gráfico siempre lleva tabla con valores.
export const SERIES = ['#257de0', '#f47230'] as const;
const GRID = '#eceef2';
const AXIS_TEXT = '#6b7280';
const TEXT = '#111827';

export interface GroupedDatum {
  label: string; // "nov"
  values: [number, number];
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return m * exp;
  return 10 * exp;
}

function shortMoney(v: number, symbol: string): string {
  if (v >= 1_000_000) return symbol + (v / 1_000_000).toFixed(v % 1_000_000 ? 1 : 0) + 'M';
  if (v >= 1000) return symbol + Math.round(v / 1000) + 'k';
  return symbol + Math.round(v);
}

/** Barra con esquinas superiores redondeadas (4px) anclada a la línea base. */
function barPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  const base = y + h;
  return `M${x},${base} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${base} Z`;
}

/**
 * Barras agrupadas para dos series en un solo eje (nunca doble eje).
 * Tocar un mes lo selecciona y muestra sus valores arriba; debajo va la tabla completa.
 */
export function GroupedBarChart({
  data,
  seriesNames,
  format,
  symbol = '$',
  height = 180,
}: {
  data: GroupedDatum[];
  seriesNames: [string, string];
  format: (n: number) => string;
  symbol?: string;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState(data.length - 1);
  const axisW = 44;
  const axisH = 22;
  const padTop = 8; // espacio para la etiqueta del valor máximo
  const plotW = Math.max(0, width - axisW);
  const max = niceMax(Math.max(0, ...data.flatMap((d) => d.values)));
  const ticks = [0, max / 2, max];
  const groupW = data.length ? plotW / data.length : 0;
  const barW = Math.max(4, Math.min(18, (groupW - 14) / 2));
  const y = (v: number) => padTop + height - (v / max) * height;
  const sel = data[Math.min(selected, data.length - 1)];

  return (
    <View>
      <View style={s.legend}>
        {seriesNames.map((n, i) => (
          <View key={n} style={s.legendItem}>
            <View style={[s.swatch, { backgroundColor: SERIES[i] }]} />
            <Text style={s.legendText}>{n}</Text>
          </View>
        ))}
      </View>
      {sel ? (
        <Text style={s.readout}>
          {sel.label}: {seriesNames[0]} {format(sel.values[0])} · {seriesNames[1]} {format(sel.values[1])}
        </Text>
      ) : null}
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={padTop + height + axisH} accessibilityLabel={`Gráfico de ${seriesNames.join(' y ')}`}>
            {ticks.map((t) => (
              <Line key={t} x1={axisW} x2={width} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
            ))}
            {ticks.map((t) => (
              <SvgText key={`l${t}`} x={axisW - 6} y={y(t) + 4} fontSize={11} fill={AXIS_TEXT} textAnchor="end">
                {shortMoney(t, symbol)}
              </SvgText>
            ))}
            {data.map((d, i) => {
              const gx = axisW + i * groupW;
              const cx = gx + groupW / 2;
              const dim = i !== selected;
              return [0, 1].map((k) => {
                const v = d.values[k];
                const h = padTop + height - y(v);
                const x = k === 0 ? cx - barW - 1 : cx + 1; // 2px de separación entre barras
                return (
                  <Path key={`${i}-${k}`} d={barPath(x, y(v), barW, h)} fill={SERIES[k]} opacity={dim ? 0.45 : 1} />
                );
              });
            })}
            {data.map((d, i) => (
              <SvgText
                key={`x${i}`}
                x={axisW + i * groupW + groupW / 2}
                y={padTop + height + 16}
                fontSize={11}
                fill={i === selected ? TEXT : AXIS_TEXT}
                fontWeight={i === selected ? '700' : '400'}
                textAnchor="middle">
                {d.label}
              </SvgText>
            ))}
            {/* Zonas táctiles: el mes completo, no solo la barra */}
            {data.map((d, i) => (
              <Rect
                key={`h${i}`}
                x={axisW + i * groupW}
                y={0}
                width={groupW}
                height={padTop + height + axisH}
                fill="transparent"
                onPress={() => setSelected(i)}
              />
            ))}
          </Svg>
        ) : (
          <View style={{ height: padTop + height + axisH }} />
        )}
      </View>
    </View>
  );
}

/** Tabla con los mismos datos del gráfico: ningún valor depende solo del color. */
export function DataTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: { key: string; cells: string[]; emphasis?: boolean; tone?: (string | undefined)[] }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button">
        <Text style={s.toggle}>{open ? 'Ocultar tabla ▲' : 'Ver tabla ▼'}</Text>
      </Pressable>
      {open ? (
        <View style={s.table}>
          <View style={s.tr}>
            {columns.map((c, i) => (
              <Text key={c} style={[s.th, i > 0 && s.num]}>
                {c}
              </Text>
            ))}
          </View>
          {rows.map((r) => (
            <View key={r.key} style={s.tr}>
              {r.cells.map((c, i) => (
                <Text key={i} style={[s.td, i > 0 && s.num, r.emphasis && { fontWeight: '700' }, r.tone?.[i] ? { color: r.tone[i] } : null]}>
                  {c}
                </Text>
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  legend: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  legendText: { fontSize: 13, color: TEXT },
  readout: { fontSize: 13, color: AXIS_TEXT, marginTop: 4, marginBottom: 6 },
  toggle: { color: '#4f46e5', fontWeight: '600', paddingVertical: 6 },
  table: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#e5e7eb' },
  tr: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#e5e7eb' },
  th: { flex: 1, fontSize: 12, fontWeight: '700', color: AXIS_TEXT },
  td: { flex: 1, fontSize: 13, color: TEXT, fontVariant: ['tabular-nums'] },
  num: { textAlign: 'right' },
});
