import { accessStatus, errlogLayout } from '../generated/error-codes.json';
import { uartChecksum } from './uart-error-record';

const trace = accessStatus.i2cTrace;
const {pageScope,offsets,maxSample} = trace;
const hex = (n:number,width=2) => n.toString(16).toUpperCase().padStart(width,'0');
const renderBytes = (bytes:Uint8Array) => Array.from(bytes,b=>hex(b)).join(' ');

function field(text:string,n:number) {
  const bytes = text.trimEnd();
  if (n===0) return bytes==='' ? '—' : null;
  if (!/^[0-9A-F]{2}( [0-9A-F]{2})*$/.test(bytes) || bytes.length!==3*n-1) return null;
  return bytes;
}

export function parseI2cBufferFull(input:string) {
  if (!input.includes('[I2C] Error Buffer Full')) return null;
  const layout = errlogLayout.statusBuffer;
  const reject = (message:string) => ({ok:false as const,message});
  const line = input.trim().replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /,'');
  const match = /^(?:# )?\[I2C\] Error Buffer Full\. rptr:(0|[1-9]\d?), wptr:(0|[1-9]\d?), errno:([\da-fA-F]{8})(?::([\da-fA-F]{2}))?$/.exec(line);
  if (!match) return reject('Paste one complete I²C buffer line with decimal positions and an eight-digit hexadecimal status.');
  const [,r,w,status,checksum] = match;
  if (checksum && uartChecksum(line.slice(0,-3))!==checksum.toUpperCase()) return reject('UART checksum mismatch.');
  if (+r>=layout.slots || +w>=layout.slots || (+w+1)%layout.slots!==+r) {
    return reject('These positions do not describe a full '+layout.slots+'-slot buffer.');
  }
  return {ok:true as const,code:null,hardware:{prefix:null,label:'Rejected raw status 0x'+status.toUpperCase(),
    title:'I²C status buffer full · read '+r+' · write '+w,
    notes:[
      'The writer kept '+layout.pending+' pending statuses. This attempt produced no Error Manager report.',
      'The line omits the device and bus. It gives no information about free space in the saved log.',
      'Logger call verified in reviewed EMC '+layout.printVersions.join(', ')+'. Live output depends on logging settings.',
    ],source:layout.source},
    message:'I²C diagnostic · '+(checksum?'Checksum matches.':'No checksum supplied.')};
}

function readTrace(input:string) {
  const reject = (message:string) => ({ok:false as const,message});
  const line = input.trim().replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /,'');
  const suffix = /:([0-9a-fA-F]{2})$/.exec(line);
  const raw = suffix ? line.slice(0,-3) : line;
  if (suffix && uartChecksum(raw)!==suffix[1].toUpperCase()) {
    return reject('UART checksum mismatch. Preserve the spaces inside both trace fields.');
  }
  const fields = /^# ([0-9A-F]{8}) \| (OK|NG) \| (\d{3}) \| ([0-9A-F]{2}) Tx\(([0-8])\)\[([0-9A-F ]{24})\] Rx\(([0-8])\)\[([0-9A-F ]{24})\]$/.exec(raw);
  if (!fields) return reject('Paste one complete I²C trace line with its original spacing.');
  const [,rtc,status,count,operand,txLen,txData,rxLen,rxData] = fields;
  const tx = field(txData,Number(txLen));
  const rx = field(rxData,Number(rxLen));
  const repeats = Number(count);
  const size = Number(txLen)+Number(rxLen);
  if (!tx || !rx || size>maxSample || repeats>trace.repeatLimit || rtc==='00000000') {
    return reject('The fields do not match the reviewed I²C trace formatter.');
  }
  const pmic = txLen==='1' && rxLen==='1'
    ? trace.pmic.paths.find(p=>p.operand===operand && p.selectors.includes(tx)) : undefined;
  return {ok:true as const,rtc,status,operand,tx,rx,repeats,size,rxLen,pmic,checked:!!suffix};
}

type TraceRow = Extract<ReturnType<typeof readTrace>,{ok:true}>;
const factor = trace.factor;

function compareFactors(first:TraceRow, lines:string[], path:typeof factor.paths[number]) {
  const reject = (message:string) => ({ok:false as const,message});
  if (lines.length>2*factor.indices) return reject('Paste one factor scan at a time.');
  const rows = [first];
  for (const line of lines.slice(1)) {
    const row = readTrace(line);
    if (!row.ok) return row;
    rows.push(row);
  }
  const last = rows.at(-1)!;
  if (first.rtc==='FFFFFFFF' || rows.some((row,i)=>row.rtc!==first.rtc || row.operand!==first.operand ||
      row.repeats || (i<rows.length-1 && row.status!=='OK'))) {
    return reject('Compare one operand at one valid RTC with zero repeats and NG only at the end.');
  }
  const sample = rows.length===2 && last.tx===hex(factor.retainedIndex);
  const failed = last.status==='NG';
  for (const [i,row] of rows.entries()) {
    const index = sample ? factor.retainedIndex : Math.floor(i/2)+1;
    if (i%2===0 ? row.tx!==first.tx || row.rxLen!=='0' : row.tx!==hex(index) || row.rxLen!=='2') {
      return reject('Expected page '+first.tx+' before each two-byte read in index order. Inspect other rows separately.');
    }
  }
  if (!sample && !failed && rows.length!==2*factor.indices)
    return reject('Include a full scan, stop at the first NG, or paste just the page and index 03 pair.');
  const read = rows[sample ? 1 : factor.retainedIndex*2-1];
  const valid = read?.status==='OK';
  const payload = valid ? read.rx.split(' ').reverse().join('') : '0000';
  const notes = [
    valid ? 'Index 03 returned '+read.rx+' · Little-endian word 0x'+payload+'.' :
      'No valid index 03 reply. The PSQ path would leave the factor at zero.',
    'If these rows came from PSQ '+path.step+', the candidate report is '+path.prefix+payload+'.',
  ];
  if (sample) notes.push('The power-event worker also reads index 03. A pair cannot identify the caller.');
  if (failed) {
    const index = sample ? factor.retainedIndex : Math.ceil(rows.length/2);
    notes.push('NG at index '+hex(index)+(rows.length%2 ? ' during page selection.' :
      ' during the read. Ignore the receive bytes. Index transmit and receive failures can look identical.')+
      (valid ? ' The earlier sample survives.' : ''));
  }
  notes.push('A retry can leave clean rows after '+factor.writeError+' or '+factor.receiveError+' followed by '+factor.recovered+'.',
    'Possible match on firmware controller '+factor.controller+'. These rows omit the controller and error code. Matching times cannot establish one operation, a physical bus or a fitted part.',
    'Reviewed EMC versions · '+factor.versions.join(', '));
  const checks = rows.filter(r=>r.checked).length;
  return {ok:true as const,code:null,hardware:{prefix:null,label:'RTC '+first.rtc+' · Operand 0x'+first.operand,
    title:'Possible '+path.role+' factor '+(sample ? 'read' : 'scan')+' · Page '+path.page,notes,
    source:trace.source+' · '+factor.source},
    message:'I²C factor comparison · '+checks+' of '+rows.length+' checksums supplied and verified.'};
}

const rail = trace.rail;
type RailPath = (typeof rail.paths)[keyof typeof rail.paths];
const railPaths: Record<string,RailPath> = rail.paths;

function compareWrites(rows: TraceRow[]) {
  const first = rows[0];
  const path = railPaths[first.operand];
  if (!path || rows.some(r=>r.rxLen!=='0' || r.size!==2)) return null;
  const multi = rows.length>1;
  const reject = (message:string) => ({ok:false as const,message});
  if (multi && (first.rtc==='FFFFFFFF' || rows.some((r,i)=>r.operand!==first.operand ||
      r.rtc!==first.rtc || r.repeats || (i<rows.length-1 && r.status!=='OK')))) {
    return reject('Compare one operand at one valid RTC, with zero repeats and NG only at the end.');
  }
  const packets = rows.map(r=>r.tx.replace(' ',''));
  const last = rows.at(-1)!;
  const failed = last.status==='NG';
  const complete = rows.length===path.length;
  const notes: string[] = multi ? [] : ['Tx '+first.tx+' · Rx '+first.rx];
  const invalid = () => multi ? reject('Unexpected write order or data for PSQ '+path.step+'. Inspect the rows separately.') : null;
  if (rows.length>path.length) return invalid();
  let value: string | undefined;
  if (path.kind==='word') {
    if (multi) {
      if (packets[0]!==rail.wordStart || packets[1]==='FFFF' || (complete && packets[2]!==rail.wordEnd)) return invalid();
      value=packets[1];
    } else {
      if (packets[0]==='FFFF') return null;
      const position = packets[0]===rail.wordStart ? 'first or middle' : packets[0]===rail.wordEnd ? 'middle or last' : 'middle';
      notes.push('Possible '+position+' write. Compare '+rail.wordStart+', the effective word, then '+rail.wordEnd+'. Equal neighbors can fold together.');
    }
  } else if (path.kind==='byte') {
    if (!packets[0].startsWith('00')) return null;
    value=packets[0].slice(2);
    notes.push('The second byte is the high byte of the selected word. The low byte is absent.');
  } else if (multi) {
    if (packets[0]!==rail.redriverStart || packets.slice(1).some((p,i)=>p.slice(0,2)!==rail.registers[i])) return invalid();
    const bytes = packets.slice(1).map(p=>p.slice(2));
    if (complete && bytes.every(b=>b==='FF')) return invalid();
    notes.push('Register samples · '+packets.map(p=>p.slice(0,2)+' → '+p.slice(2)).join(' · '));
    if (complete) value=bytes.join('');
  } else {
    const reg = rail.registers.indexOf(packets[0].slice(0,2));
    if (reg<0 && packets[0]!==rail.redriverStart) return null;
    const pos = reg+2;
    notes.push('Possible write '+pos+' of '+path.length+' · Register '+first.tx.slice(0,2)+'.');
  }
  if (multi && !complete && !failed) return reject('Include the full sequence or end at its first NG. Inspect individual rows for folded writes.');
  if (multi) notes.push('Tx order · '+packets.join(' → ')+(failed ? ' · NG at position '+rows.length+' of '+path.length : ''));
  if (value) notes.push('Requested data · '+value+' · NVS '+path.offset+
    (value===path.default ? ' · Matches the default. Stored bytes remain unknown.' : ''));
  if (failed) {
    const reports = Object.keys(rail.examples).map(s=>path.prefix+s);
    notes.push('In replay, identical first NG bytes accompanied a closed interface with no report, or '+reports.join(', ')+'. The row cannot identify the failure phase or prove any byte was sent.');
  } else {
    notes.push('A successful write can still drain an earlier '+path.prefix+' status.');
  }
  if (first.repeats) notes.push((first.repeats===trace.repeatLimit?'At least ':'')+first.repeats+
    ' matching successes folded into the row. Its original RTC and flag remain.');
  notes.push('Reviewed EMC versions · '+path.versions.join(', '),
    'Candidate on firmware controller '+rail.controller+'. The trace omits controller and error code. Row order and RTC cannot establish one operation, a physical bus or a fitted part.');
  const checks = rows.filter(r=>r.checked).length;
  return {ok:true as const,code:null,hardware:{prefix:null,label:'RTC '+first.rtc+' · Operand 0x'+first.operand+' · '+last.status,
    title:'Possible PSQ '+path.step+' write · '+path.name,notes,source:trace.source+' · '+rail.source},
    message:'I²C write comparison · '+checks+' of '+rows.length+' checksums supplied and verified.'};
}

const sbtsi = trace.sbtsi;
const sensorTimeout = 'A final readiness timeout (C002'+sbtsi.recovery.timeout+') can leave a received byte in an NG row. The evaluator discards that byte.';
const sensorSuccess = 'An OK read can still report recovery before (C0022000), after (C0024000) or at both checks (C0026000).';
const isSample = (row:TraceRow) => row.operand===sbtsi.operand && row.rxLen==='1' &&
  row.size===2 && sbtsi.registers.includes(row.tx);

function compareSample(first:TraceRow, last:TraceRow) {
  const [whole,fraction] = sbtsi.registers;
  const reject = (message:string) => ({ok:false as const,message});
  if (!isSample(last) || first.tx!==whole || last.tx!==fraction)
    return reject('Expected SB-TSI register '+whole+' then '+fraction+' with operand '+sbtsi.operand+'.');
  if (first.status!=='OK' || first.repeats || last.repeats || first.rtc!==last.rtc || first.rtc==='FFFFFFFF')
    return reject('Compare an OK whole-byte read then a fraction read at one valid RTC with zero repeats. Inspect other rows separately.');
  const notes = ['Register '+whole+' → '+first.rx+' · Register '+fraction+' → '+last.rx+' ('+last.status+')'];
  const checks = Number(first.checked)+Number(last.checked);
  if (last.status==='NG') {
    notes.push('This pattern gives no complete sample. The first byte alone cannot establish a temperature.',
      sensorTimeout,
      last.rx==='00'
        ? 'In replay a failed fraction read with Rx 00 accompanied '+sbtsi.access.join(' or ')+'. A pending status could also surface on the first read.'
        : 'A nonzero Rx byte alone cannot identify the failure phase or establish which code was recorded.',
      'In replay any access reports used the earlier SoC cache. Reuse of the last complete reading could then trigger '+sbtsi.critical+'.');
  } else {
    const raw = (parseInt(first.rx,16)<<8) | (parseInt(last.rx,16)&sbtsi.mask);
    notes.push(sensorSuccess, 'The same two OK rows accompanied zero, one or two recovery reports in replay.');
    notes.push('Possible SB-TSI input · 0x'+hex(raw,4)+' · Only bits 7 and 6 of the fraction survive.');
    if (raw>=0x8000) {
      notes.push('High bit set. The averaging routine treats the input as signed. A negative mean becomes 7FFF. Physical temperature unverified.');
    } else {
      notes.push('Before averaging · '+(raw/256).toFixed(2)+' °C. The recorded SoC cache can differ.');
    }
  }
  notes.push('Possible poll on firmware controller '+sbtsi.controller+'. Matching times cannot prove a shared poll, a report, a fitted device or a physical bus.',
    'Reviewed EMC versions · '+sbtsi.versions.join(', '));
  return {ok:true as const,code:null,hardware:{prefix:null,label:'RTC '+first.rtc+' · Operand 0x'+first.operand,
    title:'Possible SB-TSI temperature poll · '+(last.status==='NG'?'Incomplete':'Two replies'),notes,
    source:trace.source+' · '+sbtsi.source+' · '+sbtsi.recovery.source},
    message:'I²C temperature comparison · '+checks+' of 2 checksums supplied and verified.'};
}

export function parseI2cTrace(input:string) {
  if (!input.includes(' | ') || !/Tx\(|Rx\(/.test(input)) return null;
  // A single-line search box can strip newlines from pasted UART output.
  const lines = input.trim().replace(/(\](?::[\da-fA-F]{2})?)\s*(?=(?:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX )?# )/g,'$1\n').split(/\r?\n/);
  const first = readTrace(lines[0]);
  if (!first.ok) return first;
  const {rtc,status,operand,tx,rx,repeats,size,rxLen,pmic,checked} = first;
  if (lines.length>1 && operand===factor.operand && rxLen==='0') {
    const path = factor.paths.find(p=>tx==='00 '+p.page);
    if (path) return compareFactors(first,lines,path);
  }
  if (railPaths[operand] && size===2 && rxLen==='0') {
    if (lines.length>railPaths[operand].length) return {ok:false as const,message:'Too many rows for this write sequence.'};
    const rows = [first];
    for (const line of lines.slice(1)) {
      const row = readTrace(line);
      if (!row.ok) return row;
      rows.push(row);
    }
    const comparison = compareWrites(rows);
    if (comparison) return comparison;
  }
  if (lines.length>1) {
    const reject = (message:string) => ({ok:false as const,message});
    if (lines.length!==2) return reject('Paste one trace row, a read pair, a factor scan or a supported write sequence.');
    const next = readTrace(lines[1]);
    if (!next.ok) return next;
    if (isSample(first)) return compareSample(first,next);
    if (!pmic || next.pmic!==pmic || tx!==pmic.selectors[0] || next.tx!==pmic.selectors[1]) {
      return reject('Expected two one-byte reads in register order, A2 with 08 then 09 or D6 with 01 then 02.');
    }
    if (status!=='OK' || next.status!=='OK' || repeats || next.repeats || rtc!==next.rtc || rtc==='FFFFFFFF') {
      return reject('A status comparison needs two OK rows with zero repeat counts and the same valid RTC. Inspect each row separately.');
    }
    const value = rx+next.rx;
    const checks = Number(checked)+Number(next.checked);
    return {ok:true as const,code:null,hardware:{prefix:null,label:'RTC '+rtc+' · Operand 0x'+operand,
      title:'Possible PMIC status pair · PSQ '+pmic.step,
      notes:[
        `Register ${tx} → ${rx} · Register ${next.tx} → ${next.rx}`,
        value==='0000' ? 'Two zero replies would produce no status word on this path.' :
          `If both replies came from one PSQ ${pmic.step} status check, the candidate word is ${pmic.family+value}.`,
        `In replay on firmware controller ${trace.pmic.controller}, a failed attempt followed by success gave identical OK rows and separate ${pmic.prefix} access reports.`,
        'These rows omit the controller and error code. Equal time and row order cannot establish a shared operation, fitted device or physical bus.',
        'Reviewed EMC versions · '+pmic.versions.join(', '),
      ],source:trace.pmic.source+' · '+pmic.source},
      message:`I²C trace comparison · ${checks} of 2 checksums supplied and verified.`};
  }
  const notes = ['Tx '+tx+' · Rx '+rx,
    repeats===0 ? 'No folded successes recorded.' :
    (repeats===trace.repeatLimit?'At least ':'')+repeats+' matching successful transfer'+(repeats===1?'':'s')+' folded into this row. The initial flag and RTC are preserved.'];
  if (status==='NG') notes.push('The initial transfer failed. Rx may contain pre-existing buffer data. The failure phase is unknown.');
  if (size===maxSample) notes.push('The eight-byte sample is full. The original request may have been longer.');
  const sample = isSample(first);
  if (sample) {
    notes.push('Possible SB-TSI register '+tx+' read. Paste registers '+sbtsi.registers.join(' then ')+' together to compare. A single row cannot establish a temperature.');
    notes.push(status==='NG' ? sensorTimeout : sensorSuccess);
    if (status==='NG') notes.push('The provider clears both reply bytes before polling. A failed read can leave 00 even when the input differs. The previous complete sample may be reused.');
  }
  if (pmic) {
    notes.push(`Possible PSQ ${pmic.step} register ${tx} read on firmware controller ${trace.pmic.controller}. A single row cannot establish a status word.`);
    if (status==='NG') {
      notes.push(`Two ${pmic.prefix}0002 timeouts can give identical NG rows after zero, one or two data reads. Rx can retain the first byte if the retry times out before receiving data.`);
      notes.push(tx===pmic.selectors[0]
        ? `A closed interface, readiness timeout, selector failure or receive failure gave matching NG rows in replay. The closed interface submitted no ${pmic.prefix} report.`
        : 'A final failure on this second read suppresses the status word even after a nonzero first byte.');
    } else {
      notes.push(`An OK row can hide a retry. Paste both OK rows in order (${pmic.selectors.join(' then ')}) to compare the two replies.`);
    }
    notes.push('Reviewed EMC versions · '+pmic.versions.join(', '));
  }
  const {deadline,detail,events} = accessStatus.pdEvents;
  const {write} = deadline;
  const candidate = operand===write.defaultOperand && tx===write.sample && rxLen==='0';
  const detailRead = operand===detail.operand && tx===detail.selector && rxLen==='4';
  if (detailRead) {
    notes.push('Possible USB-C register 0x5C read at the default address. The trace cannot confirm the device or the preceding register 0x51 check.');
    if (status==='OK') {
      const word = '0x'+rx.split(' ').reverse().join('');
      const match = Object.entries(events).find(([,event])=>'status5C' in event && event.status5C===word);
      notes.push(`If the PD worker requested error detail, ${word} would map to ${match?.[0] ?? detail.default}. An OK trace can include a successful retry.`);
    } else {
      notes.push(`The failed read does not establish a reply value. In replay, two failures left zero in the PD buffer and produced ${detail.default}.`);
    }
  }
  if (candidate) {
    notes.push(`This sample matches the first eight bytes of the 11-byte USB-C negotiation write on firmware controller ${write.controller} at its default address. The full request and device are unconfirmed.`);
    if (status==='OK') {
      notes.push(`A successful retry can leave this OK result after ${write.retryReports.join(' then ')}. A later timeout can report ${deadline.code}.`);
    } else {
      notes.push('If this was the negotiation write, its initial failure would leave the second timer unarmed. A folded success may be a separate write.');
    }
  }
  notes.push('The line omits the controller index and Error Manager code. The operand alone cannot establish a device or bus.');
  notes.push('Replayed formatter in reviewed EMC '+trace.versions[0]+'–'+trace.versions.at(-1)+'. Live availability unverified.');
  return {ok:true as const,code:null,hardware:{prefix:null,label:'RTC '+rtc+' · Operand 0x'+operand,
    title:'I²C transfer trace · '+status,notes,
    source:sample ? trace.source+' · '+sbtsi.source+' · '+sbtsi.recovery.source : pmic ? trace.pmic.source+' · '+pmic.source+(status==='NG'?' · '+trace.pmic.recovery.source:'') : detailRead ? trace.source+' · '+detail.source : candidate ? trace.source+' · '+write.source : trace.source},
    message:'Controller RAM trace · '+(checked?'Checksum matches.':'No checksum supplied.')};
}

export function parseKey10Reply(input:string,page:number) {
  const reject = (error:string) => ({ok:false as const,error});
  const text = input.replace(/\s+/g,'');
  if (![pageScope.pageBytes,pageScope.declaredPayloadBytes,pageScope.replyBytes].includes(text.length/2) ||
      !/^[0-9a-f]+$/i.test(text)) return reject('Expected a 1,038-byte reply or a 1,023 or 1,024-byte payload in hex.');
  const bytes = Uint8Array.from(text.match(/../g)!,s=>Number.parseInt(s,16));
  const checked = bytes.length===pageScope.replyBytes;
  if (checked) {
    const header = new DataView(bytes.buffer);
    if (bytes[1]!==0x10 || (header.getUint16(2,true)&0x7fff)!==0x4101 ||
        header.getUint16(8,true)!==bytes.length || bytes[14]!==page) {
      return reject('Wrong key, selector, length or page in the response header.');
    }
    const sum = bytes.reduce((n,b,i)=>i===10||i===11?n:n+b,0);
    if ((sum&0xffff)!==header.getUint16(10,true)) return reject('Response checksum mismatch.');
  }
  const data = checked ? bytes.subarray(pageScope.payloadOffset) : bytes;
  return {ok:true as const,data,checked};
}

export function parseTracePage(input:string,page:number) {
  const reject = (error:string) => ({ok:false as const,error});
  const capacity = pageScope.slots[page];
  if (!Number.isInteger(page) || capacity===undefined) return reject('Choose a trace page from 0 to 4.');
  const reply = parseKey10Reply(input,page);
  if (!reply.ok) return reply;
  const {data,checked} = reply;
  const slots = Math.min(capacity,Math.floor(data.length/trace.slotBytes));
  const incomplete = slots<capacity;
  if (!data.subarray(capacity*trace.slotBytes).every(b=>b===pageScope.fillBase+page)) {
    return reject('Unexpected fill bytes. Check the page number and firmware.');
  }
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  const rows = [];
  const start = pageScope.slots.slice(0,page).reduce((n,s)=>n+s,0);
  for (let i=0;i<slots;i++) {
    const pos = i*trace.slotBytes;
    const rtc = view.getUint32(pos+offsets.rtc,true);
    if (!rtc) continue; // The native dump skips these, even if other bytes are present.
    const fill = data[pos];
    if ((fill===255 || (fill>=pageScope.fillBase && fill<pageScope.fillBase+pageScope.slots.length)) &&
        data.subarray(pos,pos+trace.slotBytes).every(b=>b===fill)) {
      return reject('Fill pattern in the trace area. Check the selected page.');
    }
    const flags = data[pos+offsets.flags];
    const nt = data[pos+offsets.txLength], nr = data[pos+offsets.rxLength];
    const txSize = Math.min(nt,Math.max(maxSample/2,maxSample-nr));
    const rxSize = Math.min(nr,maxSample-txSize);
    const sample = data.subarray(pos+offsets.sample,pos+trace.slotBytes);
    if (!sample.subarray(txSize+rxSize).every(b=>b===0)) {
      return reject('Unexpected sample padding at slot '+(start+i)+'. Check the payload alignment.');
    }
    rows.push({slot:start+i,rtc:hex(rtc,8),status:flags&trace.failedMask?'NG':'OK',
      repeats:flags&trace.repeatLimit,operand:hex(data[pos+offsets.operand]),nt,nr,
      tx:renderBytes(sample.subarray(0,txSize)),rx:renderBytes(sample.subarray(txSize,txSize+rxSize))});
  }
  return {ok:true as const,slots,rows,checked,incomplete};
}
