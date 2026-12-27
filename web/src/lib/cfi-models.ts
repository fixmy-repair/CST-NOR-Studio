export type CfiModelOption = { model: string; edition: 'disc' | 'digital' };
export type CfiModelGroup = { region: string; name: string; options: CfiModelOption[] };
export type ConsoleFamily = 'Original' | 'Slim' | 'Pro';

export function cfiFamily(model: string | null): ConsoleFamily | null {
  const series = /^CFI-(\d{2})\d{2}(?: |[AB]|$)/.exec(model ?? '')?.[1];
  if (series === '20' || series === '21') return 'Slim';
  if (series === '10' || series === '11' || series === '12') return 'Original';
  if (series === '70' || series === '71' || series === '72') return 'Pro';
  return null;
}

// Region labels are a navigation aid, not evidence that every generated SKU was sold.
const regions = [
  ['00', 'Japan'],
  ['01', 'US / Canada'],
  ['15', 'US / Canada'],
  ['02', 'Australia / New Zealand'],
  ['03', 'UK / Ireland'],
  ['04', 'Europe / Middle East / Africa'],
  ['16', 'Europe / Middle East / Africa'],
  ['05', 'South Korea'],
  ['06', 'Southeast Asia / Hong Kong'],
  ['07', 'Taiwan'],
  ['08', 'Russia / Ukraine / India / Central Asia'],
  ['09', 'Mainland China'],
  ['11', 'Mexico / Central & South America'],
  ['14', 'Mexico / Central & South America'],
  ['18', 'Singapore / Korea / Asia'],
] as const;

export function cfiRegion(model: string | null): string | null {
  const code = /^CFI-\d{2}(\d{2})/.exec(model ?? '')?.[1];
  if (!code) return null;
  const name = regions.find(([region]) => region === code)?.[1];
  return name ? `${name} (${code})` : `Region ${code}`;
}

export function cfiEditionSuffix(model: string | null): {offset: number; letter: 'A' | 'B'} | null {
  const match = /^(CFI-\d{4} ?)([AB]) ?\d{2}[A-Z]$/.exec(model ?? '');
  return match ? { offset: match[1].length, letter: match[2] as 'A' | 'B' } : null;
}

/** Builds CFI choices in the stored model's series and text format. */
export function cfiModelGroups(storedModel: string | null): CfiModelGroup[] {
  const match = /^(CFI-(?:10|11|12|20|21))(\d{2})( ?)([AB])( ?\d{2}[A-Z])$/.exec(storedModel ?? '');
  if (!match) return [];
  const [, series, , spacing, , suffix] = match;
  return regions.map(([region, name]) => ({
    region,
    name,
    options: (['A', 'B'] as const).map(edition => ({
      model: `${series}${region}${spacing}${edition}${suffix}`,
      edition: edition === 'A' ? 'disc' : 'digital',
    })),
  }));
}
