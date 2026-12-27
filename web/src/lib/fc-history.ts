// Saved-log category 4, separate from Error Manager records and the boot EFC log.
// See research/ErrorManager/evidence/fc-saved-log.md for the writer and readback.
export type FcHistory = {
  RtcCounterRaw: number;
  Kind: 1 | 2;
  FirstRequestWord: number;
  SecondRequestWord: number;
  StatusBytes: string;
  TransferResult: number;
  Copies: {PhysicalOffset:number; Selected:boolean; Slot:number; Format:7|8}[];
};

const sectors = [0x120000,0x121000];
const selector = 0x122000;
const erased = 0xffffffff;
const size = 96;

export function readFcHistory(nor:Uint8Array):FcHistory[] {
  if (nor.length < selector+4) return [];
  const view = new DataView(nor.buffer,nor.byteOffset,nor.byteLength);
  const u32 = (offset:number) => view.getUint32(offset,true);
  const u16 = (offset:number) => view.getUint16(offset,true);
  const selected = u32(selector)===erased ? sectors[0] : sectors[1];
  const groups = new Map<string,FcHistory>();
  for (const base of sectors) {
    const header = base+0x920;
    const format = u16(base);
    if ((format!==7 && format!==8) || u32(header)!==0xff200004 || u16(header+4)!==0 ||
        u16(header+6)!==format || u32(header+8)!==2*size || u32(header+12)!==1 ||
        !nor.subarray(header+16,header+32).every(b=>b===255)) continue;
    for (let slot=0;slot<2;slot++) {
      const offset = header+32+size*slot;
      const bytes = nor.subarray(offset,offset+size);
      const kind = bytes[30];
      const result = u32(offset+76);
      // RTC and individual cache reads can fail independently of the transfer.
      if ((kind!==1 && kind!==2) || !result || result===erased || bytes[31]!==255 ||
          !bytes.subarray(80).every(b=>b===255) || (kind===1 && !bytes.subarray(32,56).every(b=>b===0))) continue;
      const key = bytes.join(',');
      let item = groups.get(key);
      if (!item) {
        item = {
          RtcCounterRaw:u32(offset),Kind:kind,FirstRequestWord:u32(offset+4),SecondRequestWord:u32(offset+8),
          StatusBytes:[bytes[28],bytes[29]].map(b=>b.toString(16).padStart(2,'0').toUpperCase()).join(' '),
          TransferResult:result,Copies:[],
        };
        groups.set(key,item);
      }
      item.Copies.push({PhysicalOffset:offset,Selected:base===selected,Slot:slot,Format:format});
    }
  }
  return [...groups.values()];
}
