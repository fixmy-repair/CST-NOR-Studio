import {errlogLayout} from '../generated/error-codes.json';

const {icc,diag} = errlogLayout;
export const iccFileSize = icc.header + icc.capacity * icc.stride;
export const iccHex = (value:number, width=8) => value.toString(16).toUpperCase().padStart(width,'0');

function recordAt(bytes: Uint8Array, index: number) {
  const start = icc.header + index * icc.stride;
  const slot = bytes.subarray(start, start + icc.stride);
  const data = new DataView(slot.buffer, slot.byteOffset, slot.byteLength);
  return {
    index,
    blank: slot.every(x => x === 255),
    raw: Array.from(slot, x => iccHex(x,2)).join(''),
    ErrorEventCode: data.getUint32(0,true),
    RtcCounterRaw: data.getUint32(4,true),
    PowerStateSnapshot: data.getUint32(8,true),
    PowerUpCauseSnapshot: data.getUint32(12,true),
    PowerSequenceStepIdRaw: data.getUint16(16,true),
    DevicePowerMgmtBitmap: data.getUint16(18,true),
    SocTemperatureRaw: data.getUint16(20,true),
    ExternalTemperatureRaw: data.getUint16(22,true),
  };
}

export type IccRecord = ReturnType<typeof recordAt>;

export function parseIccCapture(bytes: Uint8Array) {
  const reject = (error:string, collectionResult?:string): {ok:false; error:string; collectionResult?:string} =>
    ({ok:false,error,collectionResult});
  if (bytes.byteLength !== iccFileSize) return reject(`Expected a ${iccFileSize}-byte ICC response.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const status = view.getUint16(0,true);
  const length = view.getUint16(icc.lengthOffset,true);
  if (status) return reject(`ICC result 0x${iccHex(status,4)}. Sony Diag rejects this response. ` +
    `The reviewed GetEmcErrorLog commands would report host result ${diag.collectionResult}. No events were decoded.`,
    diag.collectionResult);
  // Be stricter when identifying an uploaded file than the ShellCore count loop.
  if (length > icc.capacity * icc.stride || length % icc.stride) {
    return reject('The payload length must describe 0 to 63 complete 32-byte records.');
  }
  const records = Array.from({length:length / icc.stride}, (_,i) => recordAt(bytes,i));
  return {ok:true as const, records, extra:bytes.subarray(icc.header+length).some(x=>x!==0)};
}

/** The host compares every entry to the same saved word before sorting. */
export function projectEmcErrors(records: readonly IccRecord[], cutoff: string) {
  if (!/^(?:0x)?[0-9a-f]{8}$/i.test(cutoff.trim())) return null;
  const last = Number.parseInt(cutoff.trim(),16);
  return records.filter(row => !row.blank && row.RtcCounterRaw > last)
    .sort((a,b) => a.RtcCounterRaw - b.RtcCounterRaw || a.index - b.index);
}
