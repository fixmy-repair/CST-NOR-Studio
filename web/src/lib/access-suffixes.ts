import { accessStatus } from '../generated/error-codes.json';

const model = accessStatus.suffixes;
const reasons = new Map(Object.entries(model.reasonInputs).map(([reason,low]) => [low,Number(reason)]));
const flagMap = Object.entries(model.flagOutputs).map(([bit,flag]) => [1 << Number(bit),flag] as const);
const counts: Record<string,Record<string,number>> = model.profiles;
const hex = (n:number) => (n >>> 0).toString(16).toUpperCase().padStart(8,'0');
const first = (version:string) => accessStatus.noBufferedFFVersions.includes(version);

// Conversion at the successful pop boundary only. A direct lookup uses a different input.
export function bufferedSuffix(raw:number, version:string) {
  if (((raw & model.gate) >>> 0) !== model.gate) return 0;
  let result = reasons.get(raw & 63) ?? 0;
  if (result === 255 && first(version)) result = 0;
  for (const [bit,flag] of flagMap) if (raw & bit) result |= flag;
  return result;
}

// All 1.2.3 suffixes are also present in the later profile.
export function hasBufferedSuffix(payload:number): boolean {
  return Object.hasOwn(counts.later,hex(payload).slice(4));
}

export function bufferedInputNote(payload:number, versions:string[]): string {
  if (!payload) {
    return 'Buffered 0000 can come from any word missing bit 31, 25 or 24, or a default reason with no flags. It cannot prove a successful transfer.';
  }
  const reason = payload & 255;
  const signature: Record<number,number> = model.reasonInputs;
  let value = model.gate | (signature[reason] ?? 0);
  let mask = model.mask;
  for (const [bit,flag] of flagMap) {
    // Bit 18 supplies both 0x0300 bits, hiding bit 19.
    if (flag === 0x200 && (payload & 0x300) === 0x300) mask &= ~bit;
    else if ((payload & flag) === flag) value |= bit;
  }
  const key = hex(payload).slice(4);
  const amount = (profile:string) => counts[profile][key].toLocaleString('en-US');
  const both = versions.some(first) && counts.first[key] !== counts.later[key];
  const count = both ? `${amount('first')} on EMC 1.2.3 and ${amount('later')} on later reviewed versions`
    : amount('later');
  const rule = reason ? `raw & ${hex(mask)} = ${hex(value)}`
    : `raw & ${hex(mask & ~63)} = ${hex(value)} with a default low-six-bit reason`;
  return `Buffered input test · ${rule}. Compatible 32-bit words · ${count}. Actual device outputs may be narrower.`;
}
