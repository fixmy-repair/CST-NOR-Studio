import { errlogTemperatureC } from '../lib/error-manager-context';
import { parseErrlogPrint, parseIndexedDiagnostic, type UartErrorRecord } from '../lib/uart-error-record';
import { recordedCode, recordedSequence } from '../community/contract';

const printHeader = /^(?:(?:\S+\s+)?RX\s+)?# \[ErrLog\](?::[\da-f]{2})?$/i;
const printFooter = /^(?:(?:\S+\s+)?RX\s+)?# (?::[\da-f]{2})?$/i;

export const maxUartPasteLength = 32_768;

export interface UartCapture {
  code: string;
  sequence: string;
  socTemperatureC: number | null;
  ambientTemperatureC: number | null;
}

function uartCapture(code: string, step: string, socRaw?: number, ambientRaw?: number): UartCapture | null {
  const normalized = recordedCode(code);
  if (!normalized) return null;
  return {
    code: normalized,
    sequence: step === 'FFFF' ? '' : recordedSequence(step) ?? '',
    socTemperatureC: socRaw === undefined ? null : errlogTemperatureC(socRaw),
    ambientTemperatureC: ambientRaw === undefined ? null : errlogTemperatureC(ambientRaw),
  };
}

export function captureLiveUartRecord({ code, context }: UartErrorRecord) {
  return uartCapture(code, context?.sequenceHex ?? '', context?.socRaw, context?.envRaw);
}

export function readUartCaptures(text: string) {
  const captures = new Map<string, UartCapture>();
  let rejected = 0;
  if (text.length > maxUartPasteLength) return { captures: [], rejected };
  const lines = text.split(/\r\n?|\n/);

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/^\s+/, '').replace(/^\|-\((.*)\)\s*$/, '$1');
    let parsed;
    if (printHeader.test(line.trimEnd())) {
      const nextHeader = lines.slice(index + 1, index + 9).findIndex(item => printHeader.test(item.trim()));
      if (nextHeader !== -1) {
        rejected++;
        continue;
      }
      const end = index + (printFooter.test(lines[index + 9] ?? '') ? 10 : 9);
      parsed = parseErrlogPrint(lines.slice(index, end).join('\n'));
    } else {
      // A command failure, echoed input, or arbitrary terminal output is not a saved errlog.
      if (!/^(?:(?:\S+\s+)?RX\s+)?(?:OK\s+|#\s+[\da-f]{2}\s+)/i.test(line)) continue;
      parsed = parseIndexedDiagnostic(line);
    }
    if (!parsed?.ok) {
      rejected++;
      continue;
    }
    const { PowerSequenceStepIdRaw: step, SocTemperatureRaw, ExternalTemperatureRaw } = parsed.raw;
    const capture = uartCapture(parsed.code, step.toString(16).padStart(4, '0').toUpperCase(), SocTemperatureRaw, ExternalTemperatureRaw);
    if (capture) captures.set(JSON.stringify(parsed.raw), capture);
    else rejected++;
  }

  return { captures: [...captures.values()], rejected };
}
