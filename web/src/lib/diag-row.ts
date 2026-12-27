import {errlogLayout} from '../generated/error-codes.json';
import {decodePowerContext} from './error-manager-context';

const {diag} = errlogLayout;
const word = (raw: number) => raw.toString(16).toUpperCase().padStart(4, '0');

// Diag prints whole degrees and truncates the fractional byte to hundredths.
// Keep the inverse interval separate from raw UART and NOR readings.
export function diagTemperature(field: string) {
  if (field === '-----') return {text: '----- (raw ' + diag.temperatureMissing.join(' or ') + ')'};
  if (!/^(?:\d{2}|[12]\d{2})\.\d{2}$/.test(field)) return null;
  const [whole, fraction] = field.split('.').map(Number);
  if (whole > 255) return null;
  const min = Math.max(1, whole * 256 + Math.ceil(fraction * 256 / 100));
  const max = Math.min(0xfffe, whole * 256 + Math.ceil((fraction + 1) * 256 / 100) - 1);
  const range = min === max ? word(min) : word(min) + '–' + word(max);
  return {min, max, text: field + ' °C (raw ' + range + ')'};
}

function validClock(text: string) {
  if (text === '----/--/-- --:--:--') return true;
  if (!/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) return false;
  const stamp = text.replaceAll('/', '-').replace(' ', 'T');
  // Calendar validation only. The report does not identify a time zone.
  const ms = Date.parse(stamp + 'Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,19) === stamp;
}

export function parseDiagRow(input: string) {
  const line = input.trim();
  if (!line.startsWith('|')) return null;
  const reject = (message: string) => ({ok:false as const, message});
  const cells = line.split('|').map(x => x.trim());
  if (/[\r\n]/.test(line) || cells.length !== 11 || cells[10] !== '') {
    return reject('Paste one complete Sony Diag row with nine columns.');
  }
  const [,id,event,rtc,state,cause,step,device,soc,env] = cells;
  if (!/^\d{2}$/.test(id) || Number.parseInt(id,diag.idRadix) >= diag.capacity) {
    return reject('Sony Diag uses decimal IDs 00–62.');
  }
  if (![event,state,cause].every(x => /^0x[\da-f]{8}$/i.test(x)) ||
      ![step,device].every(x => /^0x[\da-f]{4}$/i.test(x)) || !validClock(rtc)) {
    return reject('Check the date and the widths of all five hexadecimal fields in this Sony Diag row.');
  }
  const code = event.slice(2).toUpperCase();
  if (code === 'FFFFFFFF' || code === '00000000') return reject('No populated diagnostic code in this row.');
  const main = diagTemperature(soc), external = diagTemperature(env);
  if (!main || !external) return reject('Expected two decimal places or five dashes in each temperature column.');
  const power = decodePowerContext({
    ErrorEventCode:Number(event), PowerStateSnapshot:Number(state), PowerUpCauseSnapshot:Number(cause),
    PowerSequenceStepIdRaw:Number(step), DevicePowerMgmtBitmap:Number(device),
  });
  return {ok:true as const, code, message:[
    'Sony Diag ID ' + id + ' (decimal) · ' + code + ' · RTC ' + rtc,
    'Last Seq ' + step.slice(2).toUpperCase() + ' · ' + power.psqStep,
    power.osState + ' · ' + power.systemState,
    'Up Cause ' + (power.upCauses.join(', ') || cause),
    'Device power ' + (power.devicePower.join(', ') || device),
    'Recorded context · SoC ' + main.text + ' · Environment ' + external.text,
    'Diag truncates hundredths. The ID does not identify a NOR slot.',
    power.sequenceNote,
  ].filter(Boolean).join(' · ')};
}
