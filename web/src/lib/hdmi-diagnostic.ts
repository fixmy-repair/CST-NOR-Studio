import { accessStatus } from '../generated/error-codes.json';
import { uartChecksum } from './uart-error-record';

const check = accessStatus.hdmiTransfer.readback;
const versions = check.readbackVersions;
const reviewed = 'Reviewed EMC '+versions[0]+'–'+versions.at(-1);

/** The wrapper prints a separate diagnostic even when there is no saved record. */
export function parseHdmiDiagnostic(input:string) {
  if (!/HdmiI2c(Read|Write)Error/i.test(input)) return null;
  const reject = (message:string) => ({ok:false as const,message});
  const line = input.trim().replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /, '');
  const suffix = /:([0-9A-Fa-f]{2})$/.exec(line);
  const payload = suffix ? line.slice(0,-3) : line;
  if (suffix && uartChecksum(payload)!==suffix[1].toUpperCase()) {
    return reject('UART checksum mismatch. Check the original HDMI line.');
  }
  const fields = /^# \[HdmiI2c(Read|Write)Error\]Addr:0x([0-9A-F]{2}):0x([0-9A-F]{2}) Data:0x([0-9A-F]{2}|[0-9A-F]{8})$/.exec(payload);
  if (!fields) return reject('Paste one complete HDMI diagnostic line, including the # prefix.');
  const [,op,operand,selector,data] = fields;
  const notes:string[] = [];
  if (op==='Write') {
    if (data.length!==2) return reject('Expected one HDMI write byte.');
    notes.push('Data is the first requested byte. The transfer can fail before this byte reaches the device.');
  } else if (data.length===2) {
    notes.push('EMC '+check.lengthVersion+' · Data can show the requested read length ('+parseInt(data,16)+
      ' bytes). A closed controller can leave 01 for the selector length. No register value is established.');
  } else {
    if (!/^830000(02|05|12)$/.test(data)) return reject('Unverified HDMI read result 0x'+data+'.');
    notes.push(reviewed+' · Data is the transfer result. No register value is established.');
    notes.push(data==='83000002' ? 'A closed controller printed this result without queuing a report.'
      : 'This result can follow a failure sending the selector or receiving data.');
  }
  if (operand===check.operand && check.selectors.includes(selector) &&
      !(op==='Read' && (data.length===2 || data==='83000002'))) {
    notes.push(reviewed+' · This selector qualifies for up to '+check.limit+
      ' readback attempts per byte after a successful write. The line alone cannot confirm a retry.');
  }
  const seq = check.sequence;
  const scope = 'Reviewed EMC '+seq.versions[0]+'–'+seq.versions.at(-1)+' · ';
  if (operand===seq.operand) {
    if (op==='Read' && selector===seq.read && data==='83000005') {
      notes.push(scope+'A failed A4 read left bit 0 clear in replay. One caller then requested AC with FF FF and A3 with 40. Check adjacent write lines for this sequence.');
    } else if (op==='Write' && seq.writes.some(([reg,bytes])=>selector===reg && data===bytes.slice(0,2))) {
      notes.push(scope+'This write matches part of a sequence that can follow an A4 read with bit 0 clear. A read failure can also leave that bit clear.');
    }
  }
  notes.push('The address operand alone cannot identify a fitted device or a saved C081 code.');
  const label = 'Operand 0x'+operand+' · Selector 0x'+selector+' · Data 0x'+data;
  const title = 'HDMI '+op.toLowerCase()+' error';
  return {ok:true as const,code:null,hardware:{prefix:'C081',label,title,notes,source:check.source},
    message:'HDMI diagnostic · Firmware I²C controller '+check.controller+'. '+
      (suffix ? 'Checksum matches.' : 'No checksum supplied.')};
}
