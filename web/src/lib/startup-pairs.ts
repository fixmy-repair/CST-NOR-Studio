import { faultCapture, taskHistory } from '../generated/error-codes.json';
import type { ErrorRecord } from './nor';

type Capture = Omit<ErrorRecord, 'VirtualOffset' | 'ReservedRawHex'>;
const fields = ['RtcCounterRaw', 'PowerStateSnapshot', 'PowerUpCauseSnapshot', 'PowerSequenceStepIdRaw',
  'DevicePowerMgmtBitmap', 'SocTemperatureRaw', 'ExternalTemperatureRaw'] as const;

export function sameRecordContext(left: Capture, right: Capture) {
  return fields.every(key => left[key] === right[key]);
}

const flagLabels: Record<string, string> = {
  IACCVIOL: 'instruction access violation', DACCVIOL: 'data access violation',
  MUNSTKERR: 'memory fault restoring the stack', MSTKERR: 'memory fault saving the stack',
  IBUSERR: 'instruction fetch error', PRECISERR: 'precise data bus error',
  IMPRECISERR: 'imprecise data bus error', UNSTKERR: 'bus error restoring the stack',
  STKERR: 'bus error saving the stack', UNDEFINSTR: 'undefined instruction',
  INVSTATE: 'invalid execution state', INVPC: 'invalid exception return', DIVBYZERO: 'division by zero',
};

const [pcMin, pcMax] = faultCapture.pcRange;
const hexAddress = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(6, '0');

function exceptionFields(tag: number, high: number, low?: number) {
  const group = faultCapture.groups[tag >>> 1];
  const detail = (high >>> 6) & 31;
  const lr = !!(high & 0x800);
  const address = ((high & 31) << 16) | (low ?? 0);
  // An isolated E2 gives only a range. Reject it only if no E1 could fit.
  const last = address + (low === undefined ? 65535 : 0);
  if ((high & 32) || (detail >>> (group?.flags.length ?? 0)) ||
      (!lr && (last < pcMin || address > pcMax))) return null;
  return {lr, address, flags: group?.flags.filter((_, i) => detail & (1 << i)) ?? []};
}

export function exceptionHalfDetails(tag: number, high?: number): string[] {
  if (tag < 0 || tag > 6) return [];
  const fields = high === undefined ? undefined : exceptionFields(tag, high);
  if (fields === null) return ['This half falls outside the reviewed HardFault encoding.'];
  const selection = tag === 6 ? 'CFSR clear (no fault status bits set)' :
    faultCapture.groups[tag >>> 1].name + ' fault status · stacked xPSR low byte ' + (tag & 1 ? 'nonzero' : 'zero');
  const lines = ['Possible EMC HardFault · ' + selection + '. Reset handoff unverified.'];
  if (fields && high !== undefined) {
    if (tag < 6) lines.push(fields.flags.length ? 'Saved flags · ' + fields.flags.join(', ') :
      'No detail flags retained. Other status bits can select this group.');
    if (fields.flags.length) lines.push(fields.flags.map(flag => flagLabels[flag]).join(' · '));
    if (tag === 2 || tag === 3) lines.push('Processor bus status cannot identify an I²C bus or device.');
    if (high & 0x4000) lines.push(`Bit 30 · In ${faultCapture.aggregateVersions} reviewed versions from 1.12.1, the sum subtraction and XOR comparison each returned a single set bit. An E4 report is unverified.`);
    const state = ['preemption disabled (28)', 'CPU lock (29)', '', 'dispatch disabled (31)']
      .filter((label, i) => label && (high & (1 << (12 + i))));
    if (state.length) lines.push('OS counters above zero · ' + state.join(', ') + '. Counts are unavailable.');
  }
  return lines;
}

function taskNames(ids: number[], labels: string[]): string {
  return ids.map(id => {
    const raw = '0x' + id.toString(16).toUpperCase().padStart(2, '0');
    return raw + ' ' + (id ? labels[id - 1] ?? 'unmapped' : 'unknown');
  }).join(' → ');
}

export function taskHistoryDetails(value: number, paired: boolean): string[] {
  // E1 and E2 may be searched separately. Preserve byte order within each
  // half and avoid implying that adjacent bytes in a search belong to one boot.
  const bytes = Array.from({length: paired ? 4 : 2}, (_, i) => (value >>> (8*i)) & 255);
  const title = paired ? 'Task history candidates' : 'Task history candidates for this half';
  const lines = [title + ' · IDs in trace order'];
  lines.push('EMC 1.6.0, 1.10.2 and 1.10.3 · ' + taskNames([...bytes].reverse(), taskHistory.shift));
  if (bytes.every(id => id < 64)) {
    lines.push('Seven reviewed versions from 1.12.1 · ' + taskNames(bytes, taskHistory.scan));
  }
  if (paired) lines.push('A trace cannot establish which task caused the reset.');
  return lines;
}

function exceptionAddress(tag: number, word: number) {
  if (tag > 6) return '';
  const fields = exceptionFields(tag, word >>> 16, word & 65535);
  if (!fields) return ' Pair falls outside the reviewed HardFault encoding.';
  const address = hexAddress(fields.address);
  return fields.lr ? ` Possible stacked LR, low 21 bits only · ${address}.` :
    ` Possible stacked PC · ${address}. The faulting instruction is unverified.`;
}

// Use the original slot numbers within one bank or one read. A UI sort or
// filter must never create a pair. Matching context still cannot prove a boot.
export function startupPairCandidates(records: readonly Capture[], source: 'nor' | 'uart') {
  const byIndex = new Map<number, Capture | null>();
  const notes = new Map<number, string>();
  for (const record of records) {
    const i = record.Index;
    if (Number.isInteger(i) && i >= 0 && i < 64) byIndex.set(i, byIndex.has(i) ? null : record);
  }
  for (const [i, low] of byIndex) {
    if (!low || low.ErrorEventCode >>> 24 !== 0xE1) continue;
    const tag = (low.ErrorEventCode >>> 20) & 15;
    if ((tag > 6 && tag < 14) || (low.ErrorEventCode & 0xF0000)) continue;
    const j = source === 'nor' ? (i + 1) % 64 : i - 1;
    const high = byIndex.get(j);
    if (!high || high.ErrorEventCode >>> 16 !== (0xE200 | (tag << 4))) continue;
    if (!sameRecordContext(low, high)) continue;
    const word = (high.ErrorEventCode & 0xFFFF) * 65536 + (low.ErrorEventCode & 0xFFFF);
    const hex = word.toString(16).toUpperCase().padStart(8, '0');
    const meaning = tag === 15 ? 'unmatched PC' : tag === 14 ? 'startup summary' : 'capture data';
    const positions = source === 'nor' ? 'slots' : 'read indices';
    const note = `Possible ${meaning} 0x${hex} · E1/E2 ${positions} ${i} and ${j} · Same boot unverified.` +
      (tag === 14 ? ' ' + taskHistoryDetails(word, true).join(' · ') : exceptionAddress(tag, word));
    notes.set(i, note);
    notes.set(j, note);
  }
  return notes;
}
