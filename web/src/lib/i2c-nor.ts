import { accessStatus } from '../generated/error-codes.json';
import { parseI2cHistory } from './i2c-history';
import type { ErrorRecord } from './nor';

const layout = accessStatus.i2cHistory.save;
const headers: Record<string,string> = layout.headers;
const hexBytes = (bytes: Uint8Array) =>
  Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('').toUpperCase();

export type I2cCandidate = {
  Format: number;
  Code: number;
  Rtc: number;
  LastSeq: number;
  Status: number;
  Key: number;
  Event: number;
  RawHex: string;
  Notes: string[];
  Objects?: {version:string; name:string}[];
  Copies: {PhysicalOffset: number; Slot: number; Selected: boolean}[];
};

// Match initialized headers, allowing the two observed gate states and a moving cursor.
// Never modify the supplied NOR view, including when it is a Node Buffer.
function validHeader(view: DataView, base: number, format: number) {
  const expected = headers[format];
  if (!expected) return false;
  const pos = base + layout.headerOffset;
  if (view.getUint16(pos + 4,true) >= layout.slots) return false;
  for (let i=0; i<expected.length / 2; i++) {
    const value = view.getUint8(pos+i);
    if (i===4 || i===5 || (i===3 && value===0)) continue;
    if (value!==parseInt(expected.slice(2*i,2*i+2),16)) return false;
  }
  return true;
}

export function readI2cCandidates(nor: Uint8Array): I2cCandidate[] {
  if (nor.byteLength < layout.selector + 4) return [];
  const view = new DataView(nor.buffer,nor.byteOffset,nor.byteLength);
  const selected = layout.sectors[view.getUint32(layout.selector,true)===0xffffffff ? 0 : 1];
  const unique = new Map<string,I2cCandidate>();
  for (const base of layout.sectors) {
    const format = view.getUint16(base,true);
    if (!validHeader(view,base,format)) continue;
    for (let slot=0; slot<layout.slots; slot++) {
      const pos = base + layout.slotOffset + slot * layout.slotBytes;
      const rtc = view.getUint32(pos+4,true);
      const seq = view.getUint16(pos+20,true);
      if (!rtc || rtc===0xffffffff || seq===0xffff) continue;
      const raw = hexBytes(nor.subarray(pos,pos+layout.slotBytes));
      const id = format+'/'+raw;
      const copy = {PhysicalOffset:pos,Slot:slot,Selected:base===selected};
      const prior = unique.get(id);
      if (prior) {
        prior.Copies.push(copy);
        continue;
      }
      const result = parseI2cHistory('I2Cslot '+raw,format);
      if (!result?.ok) continue;
      unique.set(id,{
        Format:format, Code:view.getUint32(pos+8,true), Rtc:rtc, LastSeq:seq,
        Status:view.getUint32(pos+12,true), Key:view.getUint32(pos+16,true),
        Event:view.getUint8(pos), RawHex:raw, Notes:result.hardware.notes, Objects:result.objects, Copies:[copy],
      });
    }
  }
  return [...unique.values()];
}

export function matchI2cHistory(record: ErrorRecord, candidates: readonly I2cCandidate[]) {
  return candidates.filter(h => h.Code===record.ErrorEventCode &&
    h.Rtc===record.RtcCounterRaw && h.LastSeq===record.PowerSequenceStepIdRaw);
}
