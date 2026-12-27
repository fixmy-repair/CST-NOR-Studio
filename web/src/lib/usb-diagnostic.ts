import { accessStatus } from '../generated/error-codes.json';
import { uartChecksum } from './uart-error-record';

const {pdEvents: pd, mux: muxEvents, usbUpdate, usbHardwarePrint: hw} = accessStatus;
const marker = pd.duplicates.marker;
const extras = pd.identity.extras;
const pdExtras = new Set([extras.samsung, extras.subtype1, extras.richtek]);
const primary = new Set([...Object.keys(pd.events), ...Object.keys(muxEvents.events),
  ...Object.keys(usbUpdate.events), usbUpdate.cc.code]);
const roles = {C090:'Power delivery', C091:'USB/DP mux', C092:'SBU/AUX mux', C093:'CC controller'};

function hardwareResult(instance:string, result:string, checksum:string) {
  const prefix = 'C0'+instance;
  const label = 'Instance '+instance+' · ErrNo '+result;
  const reject = (message:string) => ({ok:false as const,message:label+' · '+message+' '+checksum});
  if (!Object.hasOwn(hw.classes,prefix)) return reject('Unmapped USB-C instance.');
  if (result==='00000000') return reject('The reviewed HW printer skips zero results.');
  const key = prefix as keyof typeof hw.classes;
  const row = hw.classes[key];
  const later = row.versions.filter(v=>!hw.earlyVersions.includes(v));
  const notes: string[] = [];
  let operation = (row.results as Record<string,string>)[result];
  if (operation) {
    notes.push(`Reviewed EMC ${later[0]}–${later.at(-1)} · ${operation} adapter result.`);
    if (result===hw.pdSpecial.result) {
      notes.push(`PD input ${hw.pdSpecial.status} can follow a selector transmit failure or a receive failure.`);
    } else if (prefix==='C090' && operation==='read') {
      notes.push(`The PD adapter received a nonzero status other than ${hw.pdSpecial.status}.`);
    }
    if (row.legacyTag) notes.push('Earlier helpers can pass values through unchanged. The line alone cannot identify the firmware.');
  } else if (row.legacyTag) {
    const kind = result.slice(4,6);
    const suffix = result.slice(6);
    const scope = 'EMC '+hw.earlyVersions.join(' and ')+' · ';
    if (result.startsWith(row.legacyTag) && (kind==='01'||kind==='02') && hw.legacySuffixes.includes(suffix)) {
      operation = kind==='02'?'read':'write';
      const inputs = suffix==='05' ? hw.legacyAlias.join(' or ') : '830000'+suffix;
      notes.push(scope+`A ${operation} with input ${inputs} produces this result. Earlier helpers also pass some inputs through unchanged.`);
    } else if (result.startsWith('830000')) {
      const translated = hw.legacySuffixes.includes(suffix) || result===hw.legacyAlias[1];
      operation = translated ? 'open' : '';
      notes.push(scope+(translated ? 'Open passes this input through. Reads and writes translate it.'
        : 'Read, write and open can all pass this input through unchanged.'));
    }
  }
  if (!notes.length) return reject('No verified operation mapping for this combination.');
  notes.push('ErrNo describes the adapter call. An independent buffer can supply zero, one or several records. A pending status can predate the call.');
  const setup = prefix==='C093' && result===usbUpdate.setup.adapterResult;
  if (setup) {
    const profiles = usbUpdate.setup.profiles.map(p => p.name+' at '+p.address7bit);
    notes.push(`PSQ ${usbUpdate.cc.probeStep} can print this during CC setup after selecting ${profiles.join(' or ')}. The line does not identify a fitted chip or a saved code. Repeated failures can print again without adding a record.`);
    notes.push(`A host request to change the USB-C current advertisement can produce the same print. The first setup write for either driver and a request for level ${usbUpdate.current.setupLevel} use the ${usbUpdate.current.levels[usbUpdate.current.setupLevel-1]} setting. The line omits the requested level.`);
  }
  const query = prefix==='C093' && result===usbUpdate.query.readResult;
  if (query) {
    const registers = usbUpdate.query.profiles.map(p => p.name+' register 0x'+p.register);
    notes.push(`A CC status query can print this while reading ${registers.join(' or ')}. Either the selector transfer or the reply can fail. This line cannot establish a host wait failure.`);
  }
  const title = roles[key]+(operation?' · Possible '+operation:' · Operation unresolved');
  const source = [hw.source, setup && usbUpdate.setup.source, setup && usbUpdate.current.source, query && usbUpdate.query.source].filter(Boolean).join(' · ');
  return {ok:true as const,code:null,hardware:{prefix,label,title,notes,source},
    message:`USB-C hardware print · ${prefix} · Firmware I²C controller ${row.controller}. ${checksum}`};
}

/** These prints contain neither a slot number nor the saved record context. */
export function parseUsbDiagnostic(input: string) {
  const hardware = input.includes(hw.marker);
  if (!hardware && !input.includes(marker)) return null;
  const line = input.trim().replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /, '');
  const reject = (message:string) => ({ok:false as const,message});
  const suffix = /:([0-9A-Fa-f]{2})$/.exec(line);
  const payload = suffix ? line.slice(0,-3) : line;
  if (suffix && uartChecksum(payload)!==suffix[1].toUpperCase()) {
    return reject('UART checksum mismatch. Check the original USB-C line.');
  }
  const checked = suffix ? 'Checksum matches.' : 'No checksum supplied.';
  const prefix = '# '+(hardware ? hw.marker : marker);
  const fields = payload.startsWith(prefix) ? payload.slice(prefix.length) : '';
  if (hardware) {
    const match = /^ Instance\(([0-9A-F]{2})\) ErrNo\(([0-9A-F]{8})\)$/.exec(fields);
    return match ? hardwareResult(match[1],match[2],checked)
      : reject('Paste one complete USB-C HW line, including the # prefix.');
  }
  const match = /^(\[DUP\]| extra)? ErrLogCode\((808C[0-9A-F]{4})\)$/.exec(fields);
  if (!match) return reject('Paste one complete USB-C SPEC line, including the # prefix.');
  const [,tag,code] = match;
  const extra = tag===' extra';
  const known = extra ? pdExtras.has(code) || /[EF]$/.test(code) : primary.has(code);
  const message = !known ? 'This combination of code and print type is outside the reviewed mappings.'
    : tag==='[DUP]' ? 'Duplicate event · The logger skipped this submission. The earlier attempt may also have failed.'
    : extra && pdExtras.has(code) ? 'Extra report · Matches a PD template at logger instance 0x90. Storage is unconfirmed.'
    : extra ? 'Extra report · Matches the PD register 0x00 reading after 808C3990 in reviewed builds from 1.10.2. Storage is unconfirmed.'
    : 'Primary report · The logger attempted to submit this code. Storage is unconfirmed.';
  return {ok:true as const,code,message:message+' '+checked};
}
