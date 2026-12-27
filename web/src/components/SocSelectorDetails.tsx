import { accessStatus } from '../generated/error-codes.json';

const s = accessStatus.selectors;
const outputs: Record<string, number | null> = s.nominalMillivolts['EDM-010'];
const patterns: Record<string, string> = s.selectorBits;

export function isSelectorStep(step: string) {
  return step === s.steps[0] || step === s.steps[1];
}

export function SocSelectorDetails() {
  return <details className="worker-response">
    <summary>SoC voltage selectors · 2175 and 2133</summary>
    <small>2175 clears both output bits. In reviewed versions from {s.gated[0]}, 2133 continues to the
      optional reads only when NVS {s.gate} returns {s.active}. Earlier reviewed versions skip this gate.</small>
    <small>{s.boards.join(' / ')} · IC5006 candidates · schematic pp. 20, 26</small>
    {s.nets.map((net,i) => <small key={net}>{s.gpio[i]} · {s.balls[i]} · {net} · {s.points[i]} · {s.switches[i]}</small>)}
    <small><b>EDM-010 only · nominal VOUT</b><br/>
      Compare {s.optional.at(-1)} with the references below. The first match wins. Bits are VSEL1 then VSEL2.</small>
    {s.priority.map(ref => {
      const bits = patterns[ref];
      return <small key={ref}>{ref} matches · {bits} · {outputs[bits]} mV</small>;
    })}
    <small>No match or an optional read failure selects {patterns.fallback}. These are schematic values.
      The history cannot confirm a pin level or measured voltage.</small>
  </details>;
}
