import { accessStatus } from '../generated/error-codes.json';
import { uartChecksum } from './uart-error-record';
import { parseKey10Reply } from './i2c-trace';

const {layout,source} = accessStatus.hdmiSavedPage;
const snapshot = accessStatus.hdmiSnapshot;
const events:Record<string,string> = {...accessStatus.hdmiSavedPage.events,
  '21':'EDID block count before validation','83':'HDMI operation result'};
const hex = (n:number,width=2) => n.toString(16).toUpperCase().padStart(width,'0');
const scope = 'EMC '+accessStatus.i2cTrace.pageScope.versions.join(' and ');
const unknown = 'Unverified argument layout. Preserve the raw bytes.';

function interpret(id:string, args:Uint8Array) {
  // A dump pads to seven bytes. Direct prints preserve the supplied length.
  const fits = (size:number) => args.length===size ||
    (args.length===7 && args.subarray(size).every(b=>b===255));
  const [a,b,op,sample,mask] = args;
  if (id==='21' && fits(4) && a>=1 && a<=8 && b===0 && op===0 && sample===0) {
    return a+' block'+(a===1?'':'s')+' read. A later validation failure can still produce event 01.';
  }
  if (id==='83' && fits(2) && b<accessStatus.hdmiTransfer.operations.length) {
    const label = accessStatus.hdmiTransfer.operations[b];
    const example = b===2 && a===3 ? ' A controller 2 open timeout produced these bytes with C0810002 in replay.' :
      b===0 && a===5 ? ' A selector transmit failure and a receive failure gave identical bytes.' : '';
    return 'Current operation '+label+' · Result low byte 0x'+hex(a)+'.'+example+
      ' An older buffered status may surface during this operation.';
  }
  if (id==='01' && fits(4)) {
    const sum = op + sample*256;
    if (b!==0 || sum>127*255 || a!==(-sum&255)) return unknown;
    return 'First 127 bytes sum to '+sum+'. Computed check byte 0x'+hex(a)+'. '+
      (sum===0 ? 'A zero sum fails even when the last byte is zero.' :
        (sum===127*255?'All 127 input bytes were FF. ':'')+'The actual final byte is absent.');
  }
  if (id==='33' && fits(5)) {
    const condition = op===2 ? 'any masked bit set' : op===3 ? 'all masked bits clear' :
      op===5 ? 'all masked bits set' : null;
    if (!condition || (sample&mask)!==sample || (op===2 ? sample!==0 : op===3 ? sample===0 : sample===mask)) {
      return unknown;
    }
    return 'Operands '+hex(a)+' '+hex(b)+' · Condition '+hex(op)+' required '+condition+
      '. Masked sample 0x'+hex(sample)+' with mask 0x'+hex(mask)+'. Transfer mode is absent.';
  }
  if (id==='82' && fits(2) && !(b&32)) {
    return 'Operand 0x7A · Selector 0x84 buffer 0x'+hex(b)+' had bit 5 clear. Subsequent 0x85 buffer 0x'+
      hex(a)+'. A failed read can leave zero. Neither return status is stored.';
  }
  if (id==='8C' && fits(4)) return 'The F1 and 16 register polls can emit the same event.';
  if (id==='30') {
    if (fits(1) && fits(4)) return 'FF padding hides whether the argument was one or four bytes.';
    if (fits(1)) return 'Operation item 0x'+hex(a)+'.';
    if (fits(4) && sample>=128) return 'Negative operation result 0x'+[sample,op,b,a].map(v=>hex(v)).join('')+'.';
  }
  return unknown;
}

function event(rtc:string,id:string,args:Uint8Array) {
  const raw = Array.from(args,b=>hex(b)).join(' ');
  const detail = interpret(id,args);
  return {rtc,id,raw,detail,title:detail===unknown?'Unresolved HDMI event':events[id]};
}

export function parseHdmiSlog(input:string) {
  if (!/\[HDMI SLOG\]/i.test(input)) return null;
  const reject = (message:string) => ({ok:false as const,message});
  const line = input.trim().replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /,'');
  const suffix = /:([0-9A-Fa-f]{2})$/.exec(line);
  const raw = suffix ? line.slice(0,-3) : line;
  if (suffix && uartChecksum(raw)!==suffix[1].toUpperCase()) return reject('UART checksum mismatch.');
  const fields = /^# \[HDMI SLOG\]([0-9A-F]{8}) ([0-9A-F]{2})((?: [0-9A-F]{2})*)$/.exec(raw);
  if (!fields) return reject('Paste one complete HDMI SLOG line with the # prefix.');
  const [,rtc,id,rest] = fields;
  const args = Uint8Array.from(rest.match(/[0-9A-F]{2}/g)??[],s=>parseInt(s,16));
  const item = event(rtc,id,args);
  const extended = id==='21' || id==='83';
  const versions = extended ? 'Reviewed EMC '+snapshot.versions.join(', ') : scope;
  return {ok:true as const,code:null,message:'HDMI SLOG · '+(suffix?'Checksum matches.':'No checksum supplied.'),
    hardware:{prefix:null,label:'RTC '+rtc+' · Event '+id+' · '+(item.raw||'No arguments'),
      title:item.title,notes:[item.detail,versions+' · A UART line alone cannot establish storage or a matching Error Manager code.'],source:extended?snapshot.source:source}};
}

export function parseHdmiPage(input:string) {
  const reply = parseKey10Reply(input,layout.index);
  if (!reply.ok) return reply;
  const {data,checked} = reply;
  const reject = (error:string) => ({ok:false as const,error});
  if (data.every(b=>b===0)) return reject('All zeros. A failed lookup can produce this reply even with a valid checksum.');
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  function header(p:number,id:number,n:number,mode:number) {
    return view.getUint32(p,true)===0xff200000+id && view.getUint16(p+4,true)===0 &&
      view.getUint16(p+6,true)===layout.version && view.getUint32(p+8,true)===n &&
      view.getUint32(p+12,true)===mode && data.subarray(p+16,p+layout.header).every(b=>b===255);
  }
  if (!header(0,0,layout.firstBytes,1)) return reject('Expected a format 8 category 0 header. Earlier layouts are unsupported.');
  const partial = data.subarray(layout.secondOffset).every(b=>b===0);
  if (!partial && !header(layout.secondOffset,6,layout.secondBytes,0)) return reject('Unrecognized category 6 header. Check the response layout.');
  const rows = [];
  for (let slot=0;slot<layout.eventCount;slot++) {
    const p = layout.header+slot*layout.stride;
    const rtc = view.getUint32(p+layout.rtcOffset,true);
    if (!rtc || rtc===0xffffffff) continue;
    rows.push({slot,...event(hex(rtc,8),hex(data[p]),data.subarray(p+1,p+layout.rtcOffset))});
  }
  return {ok:true as const,rows,checked,partial,short:data.length<layout.secondOffset+layout.header+layout.secondBytes};
}

/** Evaluate each visible cache block independently. The firmware's count is outside this page. */
export function parseHdmiSnapshot(input:string) {
  const {index,cacheOffset,cacheBytes,stateBytes,blockBytes} = snapshot.layout;
  const reply = parseKey10Reply(input,index);
  if (!reply.ok) return reply;
  const {data,checked} = reply;
  if (!data.subarray(stateBytes,cacheOffset).every(v=>v===0))
    return {ok:false as const,error:'Unexpected data between the state word and EDID window. Check the page and build.'};
  const state = hex(new DataView(data.buffer,data.byteOffset).getUint32(0,true),8);
  const empty = data.every(v=>v===0);
  const blocks = [];
  if (!empty) {
    for (let pos=cacheOffset;pos<cacheOffset+cacheBytes;pos+=blockBytes) {
      const bytes = data.subarray(pos,pos+blockBytes);
      const sum = bytes.subarray(0,blockBytes-1).reduce((n,v)=>n+v,0);
      const computed = -sum & 255;
      const actual = bytes[blockBytes-1];
      const check = actual===undefined ? 'Incomplete · last byte missing' :
        !sum ? 'Zero sum · fails firmware check' : computed===actual ? 'Check byte matches' : 'Check byte mismatch';
      blocks.push({index:blocks.length+1,sum,computed:hex(computed),
        actual:actual===undefined?null:hex(actual),check});
    }
  }
  return {ok:true as const,state,checked,empty,blocks};
}
