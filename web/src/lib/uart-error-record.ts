import { relatedRecordNotes } from './related-records';
import { accessStatus, errlogLayout, recordQueue } from '../generated/error-codes.json';
import type { ErrorRecord } from './nor';
import { decodeErrorManagerContext } from './error-manager-context';

export function uartChecksum(text: string): string {
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum = (sum + text.charCodeAt(i)) & 0xff;
  return sum.toString(16).toUpperCase().padStart(errlogLayout.uart.checksumDigits, '0');
}

/** Only the original ASCII frame contributes, excluding any terminal timestamp or RX label. */
export function uartReplyChecksum(line: string) {
  const input = line.trim();
  if (/[\r\n]/.test(input)) return {valid: false, text: '', message: 'Paste one complete OK reply at a time.'};
  const start = input.match(/(?:^|\s)((?:OK|NG)\s.*)$/)?.[1];
  return checkFrame(start ?? '');
}

function checkFrame(text: string) {
  const colon = text.indexOf(errlogLayout.uart.delimiter);
  if (colon < 0) return {valid: null, text, message: 'No checksum supplied.'};
  const payload = text.slice(0, colon);
  const actual = text.slice(colon + 1).toUpperCase();
  if (!/^[0-9A-F]{2}$/.test(actual) || /[^ -~]/.test(payload)) {
    return {valid: false, text: '', message: 'Malformed UART checksum or non-ASCII reply.'};
  }
  const expected = uartChecksum(payload);
  if (actual !== expected) {
    return {valid: false, text: '', message: `UART checksum mismatch. Received ${actual}, expected ${expected}.`};
  }
  return {valid: true, text: payload, message: `UART checksum ${actual} matches.`};
}

/** An indexed reply never contains the physical slot or its eight-byte trailer. */
function replyFields(line: string) {
  const {text} = uartReplyChecksum(line);
  const [result, status, ...words] = text.split(/\s+/);
  if (result !== 'OK' || !/^0{1,8}$/.test(status ?? '')) return null;
  return decodeWords(words);
}

function decodeWords(words: string[]) {
  const code = words[0]?.toUpperCase();
  if (!/^[\dA-F]{8}$/.test(code ?? '')) return null;
  const complete = words.length === errlogLayout.hexWidths.length && words.every((word, i) =>
    word.length === errlogLayout.hexWidths[i] && /^[\da-f]+$/i.test(word));
  if (!complete) return {code, raw: null};
  const [ErrorEventCode, RtcCounterRaw, PowerStateSnapshot, PowerUpCauseSnapshot,
    PowerSequenceStepIdRaw, DevicePowerMgmtBitmap, SocTemperatureRaw, ExternalTemperatureRaw] =
    words.map(word => Number.parseInt(word, 16));
  return {code, raw: {ErrorEventCode, RtcCounterRaw, PowerStateSnapshot, PowerUpCauseSnapshot,
    PowerSequenceStepIdRaw, DevicePowerMgmtBitmap, SocTemperatureRaw, ExternalTemperatureRaw}};
}

/** Verbose lines are optional observations, never command completions. */
export function isVerboseRecord(line: string) {
  return /^#\s+[0-9a-f]{2}\s+[0-9a-f]{8}(?:\s|$)/i.test(line.trim());
}

function indexedFrame(line: string) {
  const reject = (message: string) => ({ok:false as const, message});
  const input = line.trim();
  if (/[\r\n]/.test(input)) return reject('Paste one complete UART row at a time.');
  const frame = input.replace(/^(?:\S+\s+)?RX\s+/, '');
  const check = frame.startsWith('#') ? checkFrame(frame) : uartReplyChecksum(frame);
  if (check.valid === false) return reject(check.message);
  const failure = indexedFailureHint(check.text);
  if (failure) return reject(failure);
  const [kind, token, ...words] = check.text.split(/ +/);
  const queries = accessStatus.vrmSetup.config.queries;
  if (kind === 'NG' && token === queries.diagnosticFailure && words.length === 0) {
    return reject(`UART command failure ${token}. Both ${queries.commands.join(' and ')} can return it. The reply alone identifies neither the command nor the transfer phase. An indexed errlog row is required.`);
  }
  if (kind === 'OK' && token === '00000000' && words.length === 1 && /^[0-9a-f]{4}$/i.test(words[0])) {
    return reject('This reply contains a single 16-bit value. An indexed errlog row requires all eight fields.');
  }
  const {indexRadix, indexDigits, capacity} = errlogLayout.uart;
  let index: number | null = null;
  if (kind === '#') {
    index = Number.parseInt(token, indexRadix);
    if (token?.length !== indexDigits || !/^[0-9a-f]+$/i.test(token) || index >= capacity) {
      return reject('Expected a hexadecimal read index from 00 to 3F.');
    }
  } else if (kind !== 'OK' || token !== '00000000') {
    return reject('Expected an OK reply with status 00000000.');
  }
  const fields = decodeWords(words);
  if (!fields?.raw) return reject('Expected all eight UART fields at their original widths.');
  return {ok:true as const, index, code:fields.code, raw:fields.raw, checksum:check.message};
}

const output = recordQueue.output;

const storage = errlogLayout.recordLoad.storageReplies;

function storageHint(status: string, label?: string) {
  const row = storage.codes[status as keyof typeof storage.codes];
  if (!row || !Object.hasOwn(storage.codes,status)) return null;
  const messages = label ? [label] : row.labels;
  const meaning = messages.map(item=>item.replace(/\.$/,'')).join(' or ');
  const scope = `Reply table in ${row.versions.length} reviewed EMC versions, starting at ${row.versions[0]}.`;
  let note = 'The status alone cannot identify the command or a failed component.';
  if (status === storage.stareaStatus) {
    note = `In ${storage.stareaVersions.length} reviewed versions, a valid STAREA read could return this before or after transfer. It does not establish flash damage or a C00B event.`;
  } else if (status === storage.modelStatus) {
    note = 'A model-number read at a valid offset also returned this when locking or unlocking the NVS mirror failed.';
  }
  return `UART command status ${status} · ${meaning}. ${note} ${scope} This reply contains no saved error record.`;
}

// Match only a known UCMD storage label. Check each line before joining a detail to a status.
export function parseStorageDiagnostic(input: string) {
  const result = (message: string) => ({ok:false as const, message});
  const text = input.trim();
  const raw = /^(?:0x)?(F10002[0-9A-F]{2})$/i.exec(text);
  if (raw) {
    const hint = storageHint(raw[1].toUpperCase());
    return hint ? result(hint) : null;
  }
  const lines = text.split(/\r?\n/).map(line=>line.replace(/^(?:\S+\s+)?RX\s+/, ''));
  const prefix = '# [UCMD] ';
  if (!lines[0].startsWith(prefix)) return null;
  const label = lines[0].slice(prefix.length).split(':',1)[0];
  const match = Object.entries(storage.codes).find(([,row])=>row.labels.includes(label));
  if (!match) return null;
  const detail = checkFrame(lines[0]);
  if (detail.valid === false) return result(detail.message);
  const [code] = match;
  if (lines.length > 2) return result('Paste one storage detail and its NG reply at a time.');
  if (lines.length === 2) {
    const reply = checkFrame(lines[1]);
    if (reply.valid === false) return result(reply.message);
    if (reply.text !== 'NG '+code) return result('The storage detail and command status disagree. Check the original lines.');
  }
  return result((lines.length===1 ? 'Detail only. Expected mapping · ' : 'Consistent lines · ')+storageHint(code,label));
}

export function indexedFailureHint(text: string) {
  const failure = /^NG (F10002[0-9A-F]{2})$/.exec(text);
  if (failure) return storageHint(failure[1]);
  if (text !== 'NG ' + output.indexedFailure) return null;
  return `Command failure ${output.indexedFailure}. Indexed errlog can return this for an invalid index or in UART print mode, even with saved records. The response alone cannot identify the cause.`;
}

/** Each diagnostic line has its own optional checksum, including the label colon.
 * There is no index or record-wide checksum to join lines across reports. */
export function parseErrlogPrint(input: string) {
  if (!input.includes('[ErrLog]')) return null;
  const reject = (message: string) => ({ok:false as const, message});
  const lines = input.replace(/[\r\n]+$/, '').split(/\r\n?|\n/);
  const count = output.labels.length + 1;
  if (lines.length !== count && lines.length !== count + 1) {
    return reject('Paste one [ErrLog] header and all eight field lines in order. The final blank diagnostic line is optional.');
  }
  const words: string[] = [];
  let checked = 0;
  for (const [i, line] of lines.entries()) {
    const frame = line.replace(/^(?:\S+\s+)?RX\s+/, '');
    const last = i === count;
    const prefix = i === 0 ? '# [ErrLog]' : last ? '# ' : '# ' + output.labels[i-1].padEnd(11) + ': ';
    const length = prefix.length + (i === 0 || last ? 0 : output.hexWidths[i-1]);
    if (!frame.startsWith(prefix) || frame.length < length) {
      return reject(`Unexpected [ErrLog] line ${i+1}. Keep the original field order, spacing and hex widths.`);
    }
    const payload = frame.slice(0,length);
    const suffix = frame.slice(length);
    if (suffix) {
      if (!/^:[\da-f]{2}$/i.test(suffix) || suffix.slice(1).toUpperCase() !== uartChecksum(payload)) {
        return reject(`Invalid [ErrLog] checksum or extra text on line ${i+1}.`);
      }
      checked++;
    }
    if (i && !last) words.push(payload.slice(prefix.length));
  }
  if (checked && checked !== lines.length) return reject('Mixed checksummed and unchecked [ErrLog] lines.');
  const fields = decodeWords(words);
  if (!fields?.raw) return reject('Expected eight hexadecimal [ErrLog] values.');
  const emcContext = decodeErrorManagerContext(fields.raw);
  const {socTemperature, externalTemperature} = emcContext;
  const status = checked ? `All ${checked} line checksums match.` : 'No line checksums supplied.';
  return {ok:true as const, code:fields.code, raw:fields.raw, emcContext, printSource:output.source, message:
    `UART print · ${fields.code} · Last Seq ${words[4].toUpperCase()} · SoC ${socTemperature} · Environment ${externalTemperature}. ` +
    `${status} The print path bypasses storage. No read index or slot is present.`};
}

export function parseIndexedDiagnostic(line: string) {
  if (!/^(?:(?:\S+\s+)?RX\s+)?(?:#\s+[0-9a-f]{1,3}\s+|(?:OK|NG)\s+)/i.test(line.trim())) return null;
  const result = indexedFrame(line);
  if (!result.ok) return result;
  if (result.code === 'FFFFFFFF') return {ok:false as const, message:'FFFFFFFF marks an empty record.'};
  const emcContext = decodeErrorManagerContext(result.raw);
  const {socTemperature, externalTemperature} = emcContext;
  const step = result.raw.PowerSequenceStepIdRaw.toString(16).toUpperCase().padStart(4,'0');
  const origin = result.index === null ? 'Compact reply' : `Read index ${result.index} · Physical slot unknown`;
  return {ok:true as const, code:result.code, raw:result.raw, emcContext, message:
    `${origin} · Recorded context · Last Seq ${step} · SoC ${socTemperature} · Environment ${externalTemperature}. ${result.checksum}`};
}

export function verboseRecordWarning(index: number, rows: readonly string[], compact: string) {
  if (!rows.length) return;
  if (rows.length > 1) return 'Multiple verbose rows arrived. Their association with this reply is uncertain.';
  const detail = indexedFrame(rows[0]);
  if (!detail.ok) return 'Verbose row rejected. ' + detail.message;
  if (detail.index !== index) return `Verbose row has read index ${detail.index}. Cannot pair these replies.`;
  const reply = replyFields(compact);
  if (!reply?.raw) return 'Incomplete compact reply. Cannot compare all eight fields.';
  const values = Object.values(reply.raw);
  if (Object.values(detail.raw).some((value,i) => value !== values[i])) {
    return 'Verbose row and compact reply disagree. The log may have changed between reads.';
  }
}

export function uartRelatedRecords(records: readonly UartErrorRecord[]) {
  return relatedRecordNotes(records.flatMap(({slot, code, raw}) => {
    const reply = replyFields(raw);
    return reply?.raw && reply.code === code ? [{...reply.raw, Index: slot}] : [];
  }), 'uart');
}

/** The startup scan checks only the first word. A UART reply omits the slot trailer. */
export function uartLogMarker(line: string) {
  if (/[\r\n]/.test(line.trim())) return null;
  const reply = replyFields(line);
  if (!reply?.raw || reply.code !== 'FFFFFFFF') return null;
  const context = Object.values(reply.raw).slice(1);
  return context.every((value,i) => value === (i < 3 ? 0xffffffff : 0xffff)) ? 'all-ff' : 'context';
}

export function compareUartReply(line: string, records: readonly ErrorRecord[]) {
  const reply = replyFields(line);
  if (!reply?.raw || reply.code === 'FFFFFFFF' || /[\r\n]/.test(line.trim())) return null;
  const raw = reply.raw;
  const keys = Object.keys(raw) as (keyof typeof raw)[];
  const sameCode = records.filter(record => record.ErrorEventCode === raw.ErrorEventCode);
  const slots = sameCode.filter(record => keys.every(key => record[key] === raw[key]))
    .map(record => record.Index).sort((a,b) => a-b);
  return {code: reply.code, slots, sameCodeCount: sameCode.length};
}

/** With a fixed cursor, consecutive read indices step backwards in one physical copy. */
export function compareUartSequence(text: string, records: readonly ErrorRecord[]) {
  const lines = text.trim().split(/\r\n?|\n/);
  const {capacity, slotDelta} = errlogLayout.uart;
  const length = lines.length;
  const reject = (error: string) => ({length, error, starts: [] as number[], slots: [] as number[]});
  if (length < 2 || length > capacity) return reject(`Use 2 to ${capacity} consecutive replies.`);
  const slotAt = (start: number, i: number) => (start + slotDelta*i + capacity) % capacity;
  let starts: number[] = [];
  for (const [i, line] of lines.entries()) {
    const match = compareUartReply(line, records);
    if (!match) {
      const check = uartReplyChecksum(line);
      const reason = check.valid === false ? check.message : uartLogMarker(line) ?
        'Leave out the FFFFFFFF marker.' : 'Expected a complete OK reply.';
      return reject(`Line ${i+1} · ${reason}`);
    }
    starts = i === 0 ? match.slots : starts.filter(start => match.slots.includes(slotAt(start, i)));
  }
  const runs = starts.map(start => lines.map((_, i) => slotAt(start, i)));
  return {length, error: null, starts, slots: [...new Set(runs.flat())]};
}

/** Keep every read, including repeats separated by intervening replies. */
export function uartRepeatedReplies(records: readonly UartErrorRecord[]) {
  const previous = new Map<string, number>();
  const repeated = new Map<number, number>();
  for (const {slot, code, raw} of [...records].sort((a,b) => a.slot-b.slot)) {
    const reply = replyFields(raw);
    if (!reply?.raw || reply.code !== code || code === 'FFFFFFFF') continue;
    const key = Object.values(reply.raw).join(',');
    const earlier = previous.get(key);
    if (earlier !== undefined) repeated.set(slot, earlier);
    previous.set(key, slot);
  }
  return repeated;
}

export function parseUartErrorReply(line: string) {
  const reply = replyFields(line);
  if (!reply) return null;
  const {code,raw} = reply;
  if (!raw) return {code, context: null};
  const context = decodeErrorManagerContext(raw);
  const sequenceHex = raw.PowerSequenceStepIdRaw.toString(16).padStart(4,'0').toUpperCase();
  return { code, context: {...context, sequenceHex, causeRaw: raw.PowerUpCauseSnapshot, powerRaw: raw.PowerStateSnapshot, deviceRaw: raw.DevicePowerMgmtBitmap,
    socRaw: raw.SocTemperatureRaw, envRaw: raw.ExternalTemperatureRaw} };
}

export type UartErrorRecord = NonNullable<ReturnType<typeof parseUartErrorReply>> & {
  slot: number;
  raw: string;
  verboseWarning?: string;
};
