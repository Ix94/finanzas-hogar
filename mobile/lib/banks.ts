/**
 * Sugerencias de bancos según la moneda del hogar. Son solo un atajo: cada hogar agrega
 * los suyos y quedan guardados en la tabla `banks` para la próxima vez.
 */
const SUGGESTIONS: Record<string, string[]> = {
  HNL: [
    'Atlántida', 'BAC Credomatic', 'Ficohsa', 'Banpaís', 'Occidente', 'Banrural', 'Davivienda',
    'Lafise', 'Promerica', 'Cuscatlán', 'Banco Azteca', 'Banhcafé', 'Banco Popular', 'Ficensa',
    'Banco de los Trabajadores',
  ],
  MXN: ['BBVA', 'Banamex', 'Santander', 'Banorte', 'HSBC', 'Scotiabank', 'Nu', 'Inbursa', 'Amex'],
  GTQ: ['Banco Industrial', 'Banrural', 'G&T Continental', 'BAM', 'BAC Credomatic', 'Promerica', 'Bantrab'],
  NIO: ['BAC Credomatic', 'Banpro', 'Lafise Bancentro', 'Ficohsa', 'Avanz'],
  CRC: ['BAC Credomatic', 'Banco Nacional', 'Banco de Costa Rica', 'Davivienda', 'Promerica', 'Scotiabank'],
  USD: ['Banco Agrícola', 'Cuscatlán', 'BAC Credomatic', 'Davivienda', 'Banco Pichincha', 'Banco General'],
};

export function bankSuggestions(currency: string | null | undefined): string[] {
  return SUGGESTIONS[currency ?? ''] ?? [];
}

/** Une los bancos guardados del hogar con las sugerencias, sin repetir (ignora mayúsculas). */
export function mergeBanks(saved: string[], suggestions: string[]): { name: string; saved: boolean }[] {
  const seen = new Set<string>();
  const out: { name: string; saved: boolean }[] = [];
  for (const name of saved) {
    const k = name.trim().toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push({ name: name.trim(), saved: true });
    }
  }
  for (const name of suggestions) {
    const k = name.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ name, saved: false });
    }
  }
  return out;
}
