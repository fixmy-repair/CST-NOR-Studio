import type { CodeEntry } from './codes';

type Bank = NonNullable<CodeEntry['memoryBanks']>[number];
type Ball = {ram: string; label: string; detail: string; apu?: string; split?: boolean};

// Package coordinates are common to the two drawings. The shared VPP
// balls have different board-level supplies, so keep both names visible.
export function findGddr6Balls(bank: Bank, filter: string): Ball[] {
  const {supply, circuit, reset, reference} = bank;
  const local: Record<string, string> = {
    VREFC: [circuit.vrefc, ...circuit.upper, ...circuit.lower].join(' · '),
    ZQ_A: circuit.zqA, ZQ_B: circuit.zqB,
  };
  const rails: Record<string, string> = {
    VDD: supply.vmemio.join(' → '),
    VDDQ: supply.vmemio.join(' → '),
    VPP: Object.entries(supply.vpp).map(([board, path]) => board + ' · ' + path.at(-1)).join(' / '),
  };
  const rows: Ball[] = bank.signals.map(({net, ram, apu, layers, vias, split}) => ({
    ram, apu, label: net, split,
    detail: `L${layers.join('/')} · ${vias} ${vias === 1 ? 'via' : 'vias'}` +
      (ram === bank.resetBall ? ` · ${reset.resistor} · ${reset.capacitor}` : ''),
  }));
  for (const [rail, pins] of Object.entries(supply.balls)) {
    pins.forEach((ram, i) => rows.push({ram, label: rail + '_' + (i + 1), detail: rails[rail]}));
  }
  for (const [ram, label] of Object.entries(supply.otherBalls)) {
    const detail = local[label] ?? (label.startsWith('VSS_') ? 'Ground · GND' :
      label.endsWith('/NC') ? 'Reserved · NC' : 'Test signal');
    rows.push({ram, label, detail});
  }
  const query = filter.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!query) return rows;
  // An exact package position can also be a processor ball on another
  // row. Qualify with the reference to disambiguate those results.
  const pins = rows.filter(({ram, apu}) => query === ram || query === apu ||
    query === reference + ' ' + ram || (apu && query === 'IC1002 ' + apu));
  // A missing position such as A6 must not fall through to a CA6 net.
  if (pins.length || /^[A-Z]\d{1,2}$/.test(query)) return pins;
  return rows.filter(({label, detail}) => label.includes(query) || detail.toUpperCase().includes(query));
}
