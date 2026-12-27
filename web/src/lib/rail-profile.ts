import { accessStatus } from '../generated/error-codes.json';
import type { I2cCandidate } from './i2c-nor';

const profile = accessStatus.railProfile;
const hex = (bytes: Uint8Array) => Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
const flagLabel = ['0','1'];

// Compare both sampled states. Neither Last Seq nor an old lookup key gives the current GPIO value.
export function projectRailProfile(nvs: Uint8Array, prefix: 0xc011 | 0xc015, histories: I2cCandidate[]) {
  const memory = prefix===0xc011;
  const gates = nvs.subarray(0xa0,0xa6);
  const data = nvs.subarray(0x24a0,0x24ac);
  const rows: {versions:string[]; states:string[]}[] = [];
  const comparisons = new Set<string>();
  for (const rule of profile.rules) {
    const flags = rule.dual && memory ? [0,1] : [0];
    const states = flags.map(flag=>{
      const actions: string[] = [];
      const selected = new Map<string,string>();
      for (const i of memory ? [0,1,2] : [3]) {
        // One column per gate class (0, 1, other), shared byte (FF, other) and flag.
        const column = 4*Math.min(gates[i],2)+2*Number(gates[5]!==255)+flag;
        const mask = rule.masks[i][column];
        if (!mask) continue;
        const alt = rule.dual && i<2 && gates[4]!==255;
        const target = profile.targets[i][Number(alt)];
        const action = ['skip','open only','write','open and write'][mask];
        selected.set(target.name,action);
        let label = target.name+' (0x'+target.address+') · '+action;
        if (mask&2) {
          const raw = data.subarray(2*i,i===3 ? 12 : 2*i+2);
          const erased = raw.every(b=>b===255);
          const value = erased ? profile.defaults[i] : hex(memory ? Uint8Array.from(raw).reverse() : raw);
          label += ' '+(alt ? value.slice(0,2) : value)+(erased ? ' (default)' : '');
        }
        actions.push(label);
      }
      const condition = flags.length===2 ? 'Flag '+flagLabel[flag]+' · ' : '';
      for (const h of histories) {
        for (const obj of h.Objects ?? []) {
          if (!rule.versions.includes(obj.version)) continue;
          comparisons.add('Key '+h.Key.toString(16).padStart(8,'0').toUpperCase()+' · EMC '+obj.version+
            ' · '+condition+obj.name+' · '+(selected.get(obj.name) ?? 'not selected'));
        }
      }
      return condition+(actions.join(' / ') || 'Steps skipped');
    });
    const prior = rows.find(r=>r.states.length===states.length && r.states.every((s,i)=>s===states[i]));
    if (prior) prior.versions.push(...rule.versions);
    else rows.push({versions:[...rule.versions],states});
  }
  return {memory, gates:hex(gates), data:hex(memory ? data.subarray(0,6) : data.subarray(6)),
    registers: memory ? undefined : profile.registers.match(/../g)?.join(' '), rows, comparisons:[...comparisons]};
}

export type RailProfile = ReturnType<typeof projectRailProfile>;
