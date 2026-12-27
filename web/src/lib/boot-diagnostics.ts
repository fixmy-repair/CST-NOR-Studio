import { bootDiagnostics as layout } from '../generated/error-codes.json';
import { uartChecksum } from './uart-error-record';

import { bootSummary } from './boot-summary';
export { bootSummary };

type BootWord = {index:number; word:string; cpu:string; type:string; error:string; category:number};
const hex = (n:number, width:number) => n.toString(16).toUpperCase().padStart(width,'0');
const rxPrefix = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /;

type Summary = NonNullable<ReturnType<typeof bootSummary>>;

function bootWord(index: number, word: string): BootWord {
  return {index,word,cpu:word[0],type:word.slice(1,4),error:word.slice(4),category:Number.parseInt(word[1],16)};
}

/** One complete scan. Stage is supplied by a caller outside the printed records. */
export function bootAttempts(counts: readonly number[]) {
  if (counts.length !== layout.categoryCount || counts.some(n=>!Number.isInteger(n) || n<0)
      || counts.reduce((sum,n)=>sum+n,0)>layout.recordsPerWindow) {
    throw new RangeError('Invalid boot counters');
  }
  const stages = Object.entries(layout.delivery.stages);
  return counts.flatMap((count,category) => {
    if (!count) return [];
    const suffix = hex(category,1)+hex(count,3);
    return [{category,count,codes:stages.map(([prefix,stage])=>({stage,code:prefix+suffix}))}];
  });
}

const eventSizes = new Map(Object.entries(layout.events.fixedWords)
  .flatMap(([length,ids]) => ids.map(id => [id,Number(length)] as const)));

// Require a complete, aligned alternative interpretation. Never skip unknown
// words or reinterpret the original SLOG fields and counters.
function possibleEventFrames(records: BootWord[], category: number | null) {
  let frames = 0, ids = 0, timestamps = 0, args = 0;
  for (let pos=0; pos<records.length;) {
    const width = eventSizes.get(records[pos].word);
    if (!width || width < layout.events.eventHeaderWords || pos+width > records.length) return null;
    for (let i=0; i<width; i++) {
      if (records[pos+i].category !== category) continue;
      if (i===0) ids++;
      else if (i===1) timestamps++;
      else args++;
    }
    frames++;
    pos+=width;
  }
  return frames >= layout.events.minimumFrames ? {frames,ids,timestamps,args} : null;
}

function compareRows(summary: Summary, records: BootWord[], counts: number[]) {
  const counted = records.filter(r => summary.category===null
    ? r.category < counts.length : r.category===summary.category);
  const excluded = records.length-counts.reduce((a,b)=>a+b,0);
  return {ok:true as const, matches:counted.length===summary.count, records, rows:records.length, counts, counted, excluded,
    possibleEvents:possibleEventFrames(records,summary.category)};
}

/** The branch comes from the earlier selector reply. Never infer it from the window. */
export function bootPointerSelection(input:string, sameBounds?:number[][]) {
  const raw = input.trim().replace(/^0x/i,'').toUpperCase();
  if (!input.trim()) return null;
  if (!/^[0-9A-F]{8}$/.test(raw)) return {ok:false as const,error:'Enter eight hex digits for selector 0 or leave it blank.'};
  const {selector,pairs,spm} = layout.window;
  if (raw===selector.invalid) return {ok:false as const,
    error:`FFFFFFFF is an invalid cached reply. EMC would stop before reading either pointer and can report ${layout.fallback}. Check that the inputs came from one scan.`};
  const pair = pairs[Number(Number.parseInt(raw,16)>=selector.threshold)];
  const [start,limit] = pair.map(n=>'0x'+hex(n+spm.offset,4));
  const matches = sameBounds?.some(([a,b])=>a===pair[0] && b===pair[1]);
  return {ok:true as const,start,limit,matches};
}

/** Controller receive bytes, before the EMC per-word reversal. The separate earlier reads govern the scan. */
export function compareBootWindow(text:string, first:string, limit:string, summary:Summary) {
  const {bytes,base,wordBytes,pairs} = layout.window;
  const reject = (error:string) => ({ok:false as const, error});
  const pointer = (value:string) => /^(?:0x)?[a-f0-9]{8}$/i.test(value.trim()) ? Number.parseInt(value.trim(),16) : NaN;
  const start = pointer(first)-base, end = pointer(limit)-base;
  if (![start,end].every(p=>p>=0 && p<=bytes)) {
    return reject(`Supply both original pointer readings in hex from ${hex(base,8)} to ${hex(base+bytes,8)}.`);
  }
  if (start%wordBytes) return reject('This comparison requires a four-byte aligned start pointer.');
  const tokens = text.trim().split(/\s+/);
  if (!tokens.every(t => /^(?:[a-f0-9]{2})+$/i.test(t))) return reject('Use hex bytes without offsets, labels or separators other than spaces and line breaks.');
  const data = tokens.join('').toUpperCase();
  if (data.length!==bytes*2) return reject(`Expected ${bytes} controller bytes. Received ${data.length/2}.`);
  const wordAt = (offset:number) => data.slice(offset*2,(offset+wordBytes)*2);
  const counts = Array<number>(layout.categoryCount).fill(0);
  const records: BootWord[] = [];
  for (let i=start;i<end;i+=wordBytes) {
    const row = bootWord(i/wordBytes,wordAt(i));
    records.push(row);
    if (row.category<counts.length) counts[row.category]++;
  }
  const sameBounds = pairs.filter(([a,b])=>wordAt(a)===hex(base+start,8) && wordAt(b)===hex(base+end,8));
  // SCC displays bits 17–2 of the inclusive difference, even for a reversed range.
  const estimate = ((end-start+1) >>> 2) & 0xffff;
  return {...compareRows(summary,records,counts),estimate,sameBounds,reversed:end<start,partial:end>start && end%wordBytes!==0};
}

/** Compare one printed parser block. Its own lines carry neither EAP/EFC nor a boot identifier. */
export function compareBootDiagnostics(text:string, summary:NonNullable<ReturnType<typeof bootSummary>>) {
  const reject = (error:string) => ({ok:false as const, error});
  const lines = text.trim().split(/\r\n?|\n/);
  const n = lines.length - layout.categoryCount - 1;
  if (n < 0 || n > layout.recordsPerWindow) return reject('Expected a header, up to 256 rows and all seven counters.');
  const counts = Array<number>(layout.categoryCount).fill(0);
  const records: BootWord[] = [];
  let estimate = 0;
  let checksummed = false;
  for (const [i,input] of lines.entries()) {
    const fail = (reason:string) => reject(`Line ${i+1} · ${reason}`);
    const line = input.replace(rxPrefix,'');
    if (!line.startsWith(layout.prefix)) return fail('Expected a # [SCC] line.');
    const suffix = /:([0-9A-Fa-f]{2})$/.exec(line);
    if (!i) checksummed = !!suffix;
    if (!!suffix !== checksummed) return fail('Checksum format changed within this block.');
    const payload = suffix ? line.slice(0,-3) : line;
    if (suffix && uartChecksum(payload) !== suffix[1].toUpperCase()) return fail('UART checksum mismatch.');
    const fields = payload.slice(layout.prefix.length);
    if (i === 0) {
      const header = /^(\d{3,5}) entry$/.exec(fields);
      if (!header || Number(header[1]) > 65535) return fail('Expected the entry count header.');
      estimate = Number(header[1]);
    } else if (i <= n) {
      const row = /^(\d{3})\[([0-9A-F]{8})\] : CpuId\[([0-9A-F])\] ErrType\[([0-9A-F]{3})\] ErrCode\[([0-9A-F]{4})\]$/.exec(fields);
      if (!row) return fail('Expected one raw word and its three fields.');
      const [,position,word,cpu,type,error] = row;
      const index = Number(position);
      if (index >= layout.recordsPerWindow || (i>1 && index!==records[i-2].index+1)) {
        return fail('Record index is out of range or out of sequence.');
      }
      if (word !== cpu + type + error) return fail('CpuId, ErrType or ErrCode disagrees with the raw word.');
      const category = Number.parseInt(type[0],16);
      records.push(bootWord(index,word));
      if (category < counts.length) counts[category]++;
    } else {
      const category = i-n-1;
      const count = counts[category];
      const expected = `${layout.counterLabel}${hex(category,2)} : 0x${hex(count,2)}(${count})`;
      if (fields !== expected) return fail(`Counter disagrees with the rows. Expected ${expected}.`);
    }
  }
  return {...compareRows(summary,records,counts),estimate,checksummed};
}

type WindowResult = Extract<ReturnType<typeof compareBootWindow>, {ok:true}>;

export function bootLocation(index:number) {
  const {spm,base,wordBytes} = layout.window;
  return {offset:hex(spm.offset+index*wordBytes,4),address:hex(base+index*wordBytes,8)};
}

/** Test the complete printed scan, independently of the selected summary and of capture provenance. */
export function compareBootCaptures(window:WindowResult, text:string, summary:Summary) {
  const print = compareBootDiagnostics(text,summary);
  if (!print.ok) return print;
  const sameTotals = window.counts.every((v,i)=>v===print.counts[i]);
  const sameHeader = window.estimate===print.estimate;
  const sameRange = window.rows===print.rows &&
    window.records.every((r,i)=>r.index===print.records[i].index);
  const differences = sameRange ? window.records.filter((r,i)=>r.word!==print.records[i].word) : [];
  const first = differences[0];
  const reversed = differences.length>0 && window.records.every((r,i)=>
    r.word.match(/../g)!.reverse().join('')===print.records[i].word);
  return {ok:true as const, sameTotals, sameHeader, sameRange, reversed,
    agrees:sameHeader && sameTotals && sameRange && !first,
    differences:differences.length, printedEstimate:print.estimate, printedRows:print.rows,
    printedStart:print.records[0]?.index, checksummed:print.checksummed,
    first:first && {...bootLocation(first.index),index:first.index,raw:first.word,
      printed:print.records[first.index-window.records[0].index].word}};
}
