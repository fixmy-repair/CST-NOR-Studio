import { errlogLayout } from '../generated/error-codes.json';
import { decodeErrorManagerContext } from '../lib/error-manager-context';
import type { ErrorRecord } from '../lib/nor';
import { parseUartErrorReply, type UartErrorRecord } from '../lib/uart-error-record';
import { artifactDigest } from './artifact';
import schema from './case-schema.json';
import { captureBytes, type DiagnosticDraft, type DiagnosticOrigin } from './diagnostic-capture';

const toHex = (number: number, width: number) => number.toString(16).padStart(width, '0').toUpperCase();

async function draft(raw: string, origin: DiagnosticOrigin, fields: Record<string, string>): Promise<DiagnosticDraft> {
  if (!raw.trim()) throw new Error('There is no UART text to capture.');
  const rawSize = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
  if ([...raw].length > schema.evidenceLimits.raw || rawSize + 4096 > schema.maxRequestBytes) {
    throw new Error('This capture is too large for one observation. Save the log and register the file as a case artifact.');
  }
  return { fields: { ...fields, kind: 'UART / EMC', raw },
    capture: { ...origin, sha256: await artifactDigest(captureBytes(raw, origin.source).buffer) } };
}

function contextFields(context: ReturnType<typeof decodeErrorManagerContext> | null): Record<string, string> {
  return context ? {
    power: `OS ${context.osState} · System ${context.systemState}`,
    upcause: context.upCauses.join(' · '), devPm: context.devicePower.join(' · '),
    apu: context.socTemperature, ambient: context.externalTemperature,
  } : {};
}

export function norErrorDraft(record: ErrorRecord, bank: string, imageSha256: string) {
  const words = [record.ErrorEventCode, record.RtcCounterRaw, record.PowerStateSnapshot, record.PowerUpCauseSnapshot,
    record.PowerSequenceStepIdRaw, record.DevicePowerMgmtBitmap, record.SocTemperatureRaw, record.ExternalTemperatureRaw];
  const raw = words.map((word, index) => toHex(word, errlogLayout.hexWidths[index]).match(/../g)!.reverse().join('')).join('') + record.ReservedRawHex.toUpperCase();
  const code = toHex(record.ErrorEventCode, 8);
  const context = decodeErrorManagerContext(record);
  const recordedAt = context.rtc?.toISOString();
  return draft(raw, { source: 'NOR Error Manager', bank, imageSha256: imageSha256.toLowerCase(), slot: record.Index,
    virtualOffset: record.VirtualOffset, ...(recordedAt && { recordedAt }) }, {
    title: `NOR Error Manager · ${code}`, code, sequence: toHex(record.PowerSequenceStepIdRaw, 4), ...contextFields(context),
  });
}

export function uartErrorDraft(record: Pick<UartErrorRecord, 'code' | 'context' | 'raw'> & Partial<Pick<UartErrorRecord, 'slot' | 'verboseWarning'>>) {
  const recordedAt = record.context?.rtc?.toISOString();
  return draft(record.raw, { source: 'UART reply', ...(record.slot !== undefined && { index: record.slot }), ...(recordedAt && { recordedAt }) }, {
    title: `UART error reply · ${record.code}`, code: record.code, sequence: record.context?.sequenceHex ?? '',
    ...contextFields(record.context), ...(record.verboseWarning && { notes: record.verboseWarning }),
  });
}

export function uartTextDraft(raw: string, imported = false) {
  const reply = imported && parseUartErrorReply(raw);
  if (reply && reply.code !== 'FFFFFFFF') return uartErrorDraft({ ...reply, raw });
  return draft(raw, { source: imported ? 'Imported UART text' : 'UART terminal' },
    { title: imported ? 'Imported UART capture' : 'UART terminal capture' });
}
