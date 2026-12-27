// Category 2 is PSQ history. Its sector choice is independent of the NVS bank.
// See research/ErrorManager/evidence/psq-selection.md for the replayed layouts.
import type { ErrorRecord } from './nor';

type Format = 6 | 7 | 8;
type Copy = {
  PhysicalOffset: number;
  Slot: number;
  Selected: boolean;
  Format: Format;
  Peer?: {Rtc: number; Status: number; ReverseFits: boolean};
};
export type PsqHistory = {
  RtcCounterRaw: number;
  StatusRaw: number;
  LastStep: number;
  NextEvent: number;
  Events: {Tick: number; Step: number}[];
  Copies: Copy[];
};

const sectors = [0x120000, 0x121000];
const selector = 0x122000;
const erased = 0xffffffff;
const slots = 4;
const width = 120;
const eventCount = 26;

// Only return a compatible code for statuses that pass both the runner and
// translator. A300000A can be saved even though it submits no report.
export function psqReport(status: number, format: Format): number | undefined {
  switch (status) {
    case 0: case erased: case 0x81e00005: case 0xa3000005: case 0xa3000006: case 0xa300000a:
      return undefined;
    case 0xa3000004: return 0x80810002;
    case 0xa300000b: return 0x80810013;
    case 0xa300000c: return 0x80810014;
    case 0xa3000013: case 0xa3000014: case 0xa3000015:
      return format === 6 ? 0x80810001 : 0x80810019 + (status - 0xa3000013);
  }
  if (status >>> 24 === 0xb6) return 0x80860000 + (status & 0xfff) + ((status >>> 8) & 0x1000);
  if (status >>> 8 === 0xa30100) return 0x80871000 + (status & 0xff);
  if (status >>> 16 === 0xa302) return 0x80050000 + (status & 0xffff);
  if (status >>> 16 === 0xa303) return 0x80060000 + (status & 0xffff);
  return 0x80810001;
}

function checkedFormat(view: DataView, base: number): Format | undefined {
  const format = view.getUint16(base, true);
  if (format !== 6 && format !== 7 && format !== 8) return;
  const header = base + 0x620;
  if (view.getUint32(header, true) !== 0xff100002 ||
      view.getUint16(header + 4, true) !== 0 || view.getUint16(header + 6, true) !== format ||
      view.getUint32(header + 8, true) !== slots * width ||
      view.getUint32(header + 12, true) !== (format === 6 ? erased : 1)) return;
  for (let i = 16; i < 32; i += 4) if (view.getUint32(header + i, true) !== erased) return;
  return format;
}

function decodeSlot(view: DataView, copy: Copy): PsqHistory | undefined {
  const offset = copy.PhysicalOffset;
  const rtc = view.getUint32(offset, true);
  const status = view.getUint32(offset + 4, true);
  const cursor = view.getUint16(offset + 8, true);
  if (!rtc || rtc === erased || cursor >= eventCount || (status !== 0 && !psqReport(status, copy.Format)) ||
      view.getUint16(offset + 10, true) || view.getUint32(offset + 12, true)) return;

  const events: PsqHistory['Events'] = [];
  let last = 0;
  // A partially filled ring has a zero tail from cursor to the end.
  // In a full ring the cursor points to the oldest event, even across tick wrap.
  const partial = !view.getUint32(offset + 16 + cursor * 4, true);
  for (let n = 0; n < eventCount; n++) {
    const slot = (cursor + n) % eventCount;
    const pos = offset + 16 + slot * 4;
    if (partial && slot >= cursor) {
      if (view.getUint32(pos, true)) return;
      continue;
    }
    const step = view.getUint16(pos + 2, true);
    if (step >= 0x2000 && step < 0x2200) last = step;
    else if (step < 0xfe00 || step === 0xffff) return;
    events.push({Tick: view.getUint16(pos, true), Step: step});
  }
  if (!last) return;
  return {RtcCounterRaw: rtc, StatusRaw: status, LastStep: last, NextEvent: cursor, Events: events, Copies: [copy]};
}

// Compare only the four category-2 slots. A compatible change says nothing
// about elapsed time or the order in which the console wrote the sectors.
function compareSlots(view: DataView, selected: number, copies: Copy[]) {
  const other = sectors.find(base => base !== selected)!;
  const format = checkedFormat(view, other);
  if (!format || checkedFormat(view, selected) !== format) return;
  const start = (base: number, slot: number) => base + 0x640 + width * slot;
  function replacement(base: number) {
    let lowest = erased;
    let pick = 0;
    for (let i = 0; i < slots; i++) {
      const rtc = view.getUint32(start(base, i), true);
      if (rtc === erased) return i;
      if (rtc < lowest) { lowest = rtc; pick = i; }
    }
    return pick;
  }
  const slot = replacement(other);
  // Limit the comparison to two independently decoded, populated candidates.
  const peers = copies.filter(c => c.Slot === slot);
  if (peers.length !== 2) return;
  let changed = false;
  for (let i = 0; i < slots; i++) {
    for (let j = 0; j < width; j += 4) {
      if (view.getUint32(start(other,i)+j,true) === view.getUint32(start(selected,i)+j,true)) continue;
      if (i !== slot) return;
      changed = true;
    }
  }
  if (!changed) return;
  const reverse = replacement(selected) === slot;
  for (const c of peers) {
    const offset = start(c.Selected ? other : selected, slot);
    c.Peer = {Rtc: view.getUint32(offset,true), Status: view.getUint32(offset+4,true), ReverseFits: reverse};
  }
}

// Zero-status histories are optional context only. Keep the report API strict by default.
export function readPsqHistory(nor: Uint8Array, options?: {includeZeroStatus: boolean}): PsqHistory[] {
  if (nor.byteLength < selector + 4) return [];
  const view = new DataView(nor.buffer, nor.byteOffset, nor.byteLength);
  const selected = view.getUint32(selector, true) === erased ? sectors[0] : sectors[1];
  const unique = new Map<string, PsqHistory>();
  for (const base of sectors) {
    const format = checkedFormat(view, base);
    if (!format) continue;
    for (let slot = 0; slot < slots; slot++) {
      const offset = base + 0x640 + slot * width;
      const copy = {PhysicalOffset: offset, Slot: slot, Selected: base === selected, Format: format};
      const history = decodeSlot(view, copy);
      if (!history || (history.StatusRaw === 0 && !options?.includeZeroStatus)) continue;
      // Do not collapse identical bytes under incompatible translation rules.
      const key = psqReport(history.StatusRaw, format) + '/' + nor.subarray(offset, offset + width).join(',');
      const previous = unique.get(key);
      if (previous) previous.Copies.push(copy);
      else unique.set(key, history);
    }
  }
  const histories = [...unique.values()];
  compareSlots(view, selected, histories.flatMap(h => h.Copies));
  return histories;
}

export function matchPsqHistory(record: ErrorRecord, histories: readonly PsqHistory[]) {
  return histories.filter(h => h.StatusRaw !== 0 && h.RtcCounterRaw === record.RtcCounterRaw &&
    h.LastStep === record.PowerSequenceStepIdRaw &&
    psqReport(h.StatusRaw, h.Copies[0].Format) === record.ErrorEventCode);
}
