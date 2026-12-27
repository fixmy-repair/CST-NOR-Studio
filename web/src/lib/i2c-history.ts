import { accessStatus } from '../generated/error-codes.json';
import { bufferedSuffix } from './access-suffixes';
import { uartChecksum } from './uart-error-record';

type Binding = {name: string | null; open?: string | null; write?: string; operand?: string};
type Family = {controller: number | null; mapped: number[]; keys: Record<string, Binding>};
type Profile = {style: string; classes: Record<string, Family>};
const history = accessStatus.i2cHistory;
const profiles: Record<string, Profile> = history.dump.profiles;
const hex = (n: number, width = 8) => n.toString(16).toUpperCase().padStart(width,'0');
const reject = (message: string) => ({ok:false as const,message});

function compatible(event: number, raw: number, family: Family, prefix: string, version: string) {
  if (event === 1) return raw !== 0x83800000 && !family.mapped.includes(raw);
  if (event !== 0 || history.directOnly.includes(prefix)) return false;
  return bufferedSuffix(raw, version) === 0;
}

export function parseI2cHistory(input: string, format?: number) {
  const text = input.trim().replace(/^(?:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z )?RX /,'');
  const binary = /^I2Cslot\b/i.test(text);
  const tagged = /^# \[I2CSlog\]/i.test(text);
  if (!binary && !tagged && !/^# [\da-f]{2} [\da-f]{2} {2,}[\da-f]{8} /i.test(text)) return null;
  if (/[\r\n]/.test(text)) return reject('Paste one category-3 row or slot at a time.');
  let event: number, rtc: string, code: string, status: string, seq: string;
  let key: string | undefined, writer: string | undefined;
  const notes: string[] = [];
  let label: string;
  if (binary) {
    const slot = /^I2Cslot\s+(?:(\d+\.\d+\.\d+)\s+)?([a-f\d]{64}|(?:[a-f\d]{2} ){31}[a-f\d]{2})$/i.exec(text);
    if (!slot) return reject('Use I2Cslot followed by 32 hex bytes in storage order. An optional EMC version goes before the bytes.');
    writer = slot[1];
    if (writer && !profiles[writer]) return reject('No reviewed category-3 writer for that EMC version.');
    const bytes = Uint8Array.from(slot[2].replaceAll(' ','').match(/../g) ?? [], s => parseInt(s,16));
    if (bytes.every(b => b === 255)) return reject('Erased category-3 slot.');
    if (bytes.slice(22).some(Boolean)) return reject('The slot tail differs from the reviewed category-3 writer.');
    const view = new DataView(bytes.buffer);
    event = view.getUint32(0,true);
    rtc = hex(view.getUint32(4,true));
    code = hex(view.getUint32(8,true));
    status = hex(view.getUint32(12,true));
    key = hex(view.getUint32(16,true));
    seq = hex(view.getUint16(20,true),4);
    label = 'Raw category-3 slot · lookup key '+key;
  } else {
    const suffix = /:([\da-f]{2})$/i.exec(text);
    const raw = suffix ? text.slice(0,-3) : text;
    if (suffix && uartChecksum(raw)!==suffix[1].toUpperCase()) return reject('UART checksum mismatch. Preserve all spaces in the category-3 row.');
    const row = /^# (?:\[I2CSlog\] ([\da-f]{2}) : ([\da-f]{2}) |([\da-f]{2}) ([\da-f]{2})    )([\da-f]{8}) ([\da-f]{8}) ([\da-f]{8}) ([\da-f]{4})$/i.exec(raw);
    if (!row) return reject('Paste a complete I2CSlog row with its original spacing.');
    const slot = row[1] ?? row[3];
    if (parseInt(slot,16)>=7) return reject('Category-3 physical slots run from 00 to 06.');
    event = parseInt(row[2] ?? row[4],16);
    [rtc,code,status,seq] = row.slice(5).map(s => s.toUpperCase());
    if (event===255 && /^F+$/.test(rtc+code+status+seq)) return reject('All printed fields are FF. No category-3 event to decode.');
    label = 'Category-3 physical slot '+slot+' · '+(suffix?'checksum valid':'no checksum');
    const printers = history.versions.filter(v => profiles[v].style===(tagged?'tagged':'legacy'));
    notes.push('Reviewed printer layout · EMC '+printers.join(', ')+'. The printed row omits the lookup key. The writer may differ.');
  }

  if (event>1 || !/^C0[\dA-F]{2}0000$/.test(code)) return reject('Expected event 00 or 01 and an access code ending in 0000.');
  const prefix = code.slice(0,4);
  const bindings = new Map<string,string[]>();
  const versions: string[] = [];
  const objects: {version:string; name:string}[] = [];
  const controllers = new Set<number>();
  const options = new Set<string>();
  const formats: Record<string, number> = history.save.formats;
  for (const v of history.versions) {
    if (format !== undefined && formats[v] !== format) continue;
    if (writer && v!==writer) continue;
    const family = profiles[v].classes[prefix];
    if (!family || !compatible(event,parseInt(status,16),family,prefix,v)) continue;
    if (key) {
      const obj = family.keys[key];
      if (!obj) continue;
      if (obj.name) objects.push({version:v,name:obj.name});
      let detail = obj.name ?? 'Unnamed firmware object';
      if (obj.operand) {
        detail += ' · write byte '+obj.operand+' · 7-bit address 0x'+hex(Number(obj.operand) >>> 1,2);
        if (prefix==='C011') {
          const address = '0x'+hex(Number(obj.operand) >>> 1,2);
          const [io,core] = accessStatus.potCopper.sites;
          if (address===io.closed) options.add(`EDM-010 · ${address} fits optional ${io.site} with ${io.addressLink} closed on ${io.sense}.`);
          else if (address===io.floating) options.add(`EDM-010 · Both ${io.site} and ${core.site} can use ${address} with ADDR open.`);
          else if (address===core.closed) options.add(`EDM-010 · ${address} also fits ${core.site} with ${core.addressLink} closed. This overlap cannot locate the NAND control.`);
          else options.add(`EDM-010 · ${address} falls outside both optional AD5272 address choices.`);
        }
        if (obj.open) detail += ' · open step '+obj.open;
        if (obj.write) detail += ' · write step '+obj.write;
      }
      bindings.set(detail,[...(bindings.get(detail) ?? []),v]);
    }
    versions.push(v);
    if (family.controller!==null) controllers.add(family.controller);
  }
  if (!versions.length) return reject('No reviewed writer matches this class, event, raw status and supplied key or version.');
  notes.push('Compatible EMC writers · '+versions.join(', '));
  if (bindings.size>1) notes.push('Ambiguous lookup key. The same slot fits different firmware objects.');
  for (const [name,builds] of bindings) notes.push('EMC '+builds.join(', ')+' · '+name);
  if (options.size) notes.push(...options,'Address comparison only. Component population and board revision are unverified.');
  const compiled = key && controllers.has(4);
  if (compiled) notes.push('The stored key identifies a compiled address for each compatible writer. It cannot confirm a transfer.');
  if (controllers.size===1) notes.push('Firmware I²C controller '+[...controllers][0]+'. Physical bus and fitted device unverified.');
  else notes.push('The log name alone establishes no I²C controller or physical bus.');
  if (rtc==='FFFFFFFF') notes.push('A failed clock read can leave RTC FFFFFFFF.');
  notes.push('Last Seq is recorded context. The slot cannot confirm a writer version, failed part or matching Error Manager record.');
  notes.push(event===0 ? 'The firmware tries Error Manager first, then this history.' :
    'The firmware tries this history first, then Error Manager.');
  notes.push('The two queues accept messages independently. A history entry can survive without a matching UART record.');
  const title = event===0?'Event 00 · Buffered status normalized to zero':'Event 01 · Direct result table miss';
  return {ok:true as const,code,objects,hardware:{prefix:'',label,title,notes,source:history.dump.source+' · '+history.queues.source+' · '+history.save.source+(compiled?' · '+accessStatus.gpWrites.source:'')+(options.size?' · '+accessStatus.potCopper.source:'')},
    message:code+' · Raw status '+status+' · RTC '+rtc+' · Last Seq '+seq};
}
