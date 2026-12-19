/** Monedas disponibles. `locale` decide el símbolo y el formato (L 1,234.50 en Honduras). */
export interface CurrencyInfo {
  code: string;
  name: string;
  flag: string;
  symbol: string;
  locale: string;
  regions: string[];
}

export const CURRENCIES: CurrencyInfo[] = [
  { code: 'HNL', name: 'Lempira', flag: '🇭🇳', symbol: 'L', locale: 'es-HN', regions: ['HN'] },
  { code: 'MXN', name: 'Peso mexicano', flag: '🇲🇽', symbol: '$', locale: 'es-MX', regions: ['MX'] },
  { code: 'GTQ', name: 'Quetzal', flag: '🇬🇹', symbol: 'Q', locale: 'es-GT', regions: ['GT'] },
  { code: 'NIO', name: 'Córdoba', flag: '🇳🇮', symbol: 'C$', locale: 'es-NI', regions: ['NI'] },
  { code: 'CRC', name: 'Colón costarricense', flag: '🇨🇷', symbol: '₡', locale: 'es-CR', regions: ['CR'] },
  { code: 'USD', name: 'Dólar', flag: '🇺🇸', symbol: '$', locale: 'es-US', regions: ['US', 'SV', 'EC', 'PA', 'PR'] },
  { code: 'DOP', name: 'Peso dominicano', flag: '🇩🇴', symbol: 'RD$', locale: 'es-DO', regions: ['DO'] },
  { code: 'COP', name: 'Peso colombiano', flag: '🇨🇴', symbol: '$', locale: 'es-CO', regions: ['CO'] },
  { code: 'PEN', name: 'Sol', flag: '🇵🇪', symbol: 'S/', locale: 'es-PE', regions: ['PE'] },
  { code: 'BOB', name: 'Boliviano', flag: '🇧🇴', symbol: 'Bs', locale: 'es-BO', regions: ['BO'] },
  { code: 'CLP', name: 'Peso chileno', flag: '🇨🇱', symbol: '$', locale: 'es-CL', regions: ['CL'] },
  { code: 'ARS', name: 'Peso argentino', flag: '🇦🇷', symbol: '$', locale: 'es-AR', regions: ['AR'] },
  { code: 'PYG', name: 'Guaraní', flag: '🇵🇾', symbol: '₲', locale: 'es-PY', regions: ['PY'] },
  { code: 'UYU', name: 'Peso uruguayo', flag: '🇺🇾', symbol: '$', locale: 'es-UY', regions: ['UY'] },
  { code: 'EUR', name: 'Euro', flag: '🇪🇺', symbol: '€', locale: 'es-ES', regions: ['ES'] },
];

export function currencyInfo(code: string | null | undefined): CurrencyInfo {
  const found = CURRENCIES.find((c) => c.code === code);
  if (found) return found;
  return { ...CURRENCIES[1], code: code ?? 'MXN', symbol: code ?? '$' };
}

/** Moneda sugerida según la región del teléfono (es-HN → HNL). */
export function guessCurrency(): string {
  try {
    const locale = Intl.NumberFormat().resolvedOptions().locale ?? '';
    const region = locale.split(/[-_]/)[1]?.toUpperCase();
    return CURRENCIES.find((c) => region && c.regions.includes(region))?.code ?? 'MXN';
  } catch {
    return 'MXN';
  }
}
