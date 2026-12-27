import { detectCounters, errlogLayout } from '../generated/error-codes.json';

// Only compare the bytes the partition display can print. Keep the data local.
export function compareBankDisplay(nor: Uint8Array): number {
  const {start: [a,b],length} = errlogLayout.recordLoad.display;
  if (nor.length < Math.max(a,b)+length) throw new RangeError('Incomplete partition display data.');
  let changed = 0;
  for (let i=0; i<length; i++) if (nor[a+i] !== nor[b+i]) changed++;
  return changed;
}

export type DetectCounts = {soc: number; eap: number; total: number};

export function readDetectCounts(nor: Uint8Array, base: number, region: number): DetectCounts {
  const view = new DataView(nor.buffer,nor.byteOffset,nor.byteLength);
  const [soc,eap,total] = detectCounters.offsets.map(offset => view.getUint32(base+offset-region,true));
  return {soc,eap,total};
}

// Compare complete physical slots. Parsed lists omit zero-filled slots and erased markers.
const stride = 32;
const count = 64;
const codeBytes = 4;
const recordBytes = 24;
type Copy = 'Primary/A' | 'Alternate/B';
type RingFit = { appended: number[]; cleared?: number };
export type RingComparison = {
  selected: Copy;
  other: Copy;
  changedSlots: number[];
  changedDisplayBytes?: number;
  counters?: Record<Copy,DetectCounts>;
  fit?: RingFit;
  reverseFit?: RingFit;
};

export function compareErrorRings(primary: Uint8Array, alternate: Uint8Array, selector: number): RingComparison {
  if (primary.length !== stride * count || alternate.length !== stride * count) {
    throw new RangeError('Expected two complete Error Manager rings.');
  }
  const primarySelected = !!(selector & 0x80);
  const [before, after] = primarySelected ? [alternate, primary] : [primary, alternate];
  const result: RingComparison = {
    selected: primarySelected ? 'Primary/A' : 'Alternate/B',
    other: primarySelected ? 'Alternate/B' : 'Primary/A',
    changedSlots: [],
  };
  for (let i = 0; i < count; i++) {
    if (!before.subarray(i*stride,(i+1)*stride).every((b,n) => b === after[i*stride+n])) result.changedSlots.push(i);
  }
  if (result.changedSlots.length) {
    result.fit = projectWrites(before, after);
    result.reverseFit = projectWrites(after, before);
  }
  return result;
}

function projectWrites(before: Uint8Array, after: Uint8Array): RingFit | undefined {
  const slot = (bytes: Uint8Array, i: number) => bytes.subarray(i * stride, (i + 1) * stride);
  const erased = (b: number) => b === 0xff;
  const marker = (s: Uint8Array) => s.subarray(0, codeBytes).every(erased);
  let start = -1;
  for (let i = 0; i < count; i++) {
    if (marker(slot(before, i))) { start = i; break; }
  }
  if (start < 0) return;

  // Model at most one pass, starting at the first old marker. Never mutate the input.
  const model = new Uint8Array(before);
  const appended: number[] = [];
  for (let n = 0; n < count - 1; n++) {
    const i = (start + n) % count;
    const next = (i + 1) % count;
    const candidate = slot(after, i);
    if (marker(candidate) || !candidate.subarray(recordBytes).every(erased)) break;
    slot(model, next).fill(0xff);
    slot(model, i).fill(0xff);
    slot(model, i).set(candidate.subarray(0, recordBytes));
    appended.push(i);
    if (model.every((b, index) => b === after[index])) {
      const previous = slot(before, next);
      return !marker(previous) && previous.some(b => b !== 0) ? {appended,cleared:next} : {appended};
    }
  }
}
