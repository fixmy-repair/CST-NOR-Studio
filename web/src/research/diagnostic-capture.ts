import schema from './case-schema.json';
import { artifactDigest } from './artifact';

export type DiagnosticOrigin =
  | { source: 'NOR Error Manager'; imageSha256: string; bank: string; slot: number; virtualOffset: number; recordedAt?: string }
  | { source: 'UART reply'; index?: number; recordedAt?: string }
  | { source: 'UART terminal' | 'Imported UART text' };

export type DiagnosticCapture = DiagnosticOrigin & { sha256: string };
export type DiagnosticDraft = { fields: Record<string, string>; capture: DiagnosticCapture };

const limits = schema.diagnosticCapture;
const fingerprint = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const index = (value: unknown, count: number) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count;
const date = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString() === value;
};

export function captureBytes(raw: string, source: DiagnosticOrigin['source']) {
  if (source !== 'NOR Error Manager') return new TextEncoder().encode(raw);
  if (!/^[A-F0-9]+$/.test(raw) || raw.length !== limits.norRecordBytes * 2) throw new Error('The NOR capture must contain one complete record.');
  return Uint8Array.from(raw.match(/../g)!, byte => Number.parseInt(byte, 16));
}

export async function validateDiagnosticCapture(value: unknown, raw: string, kind: string): Promise<DiagnosticCapture> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !raw.trim() || kind !== 'UART / EMC') {
    throw new Error('A diagnostic capture needs its original record or log.');
  }
  const capture = value as Record<string, unknown>;
  const { source, sha256, bank, slot, virtualOffset, imageSha256, recordedAt } = capture;
  const keys = new Set(['source', 'sha256']);
  if (source === 'NOR Error Manager') {
    for (const name of ['bank', 'slot', 'virtualOffset', 'imageSha256', 'recordedAt']) keys.add(name);
    if (!fingerprint(imageSha256) || typeof bank !== 'string' || !limits.norBanks.includes(bank) || !index(slot, limits.norSlotCount) ||
        !index(virtualOffset, limits.nvsLength - limits.norRecordBytes + 1)) throw new Error('The NOR capture needs its image fingerprint, copy, slot and NVS offset.');
  } else if (source === 'UART reply') {
    keys.add('index');
    keys.add('recordedAt');
    if (Object.hasOwn(capture, 'index') && !index(capture.index, limits.uartIndexCount)) throw new Error('The UART read index is invalid.');
  } else if (source !== 'UART terminal' && source !== 'Imported UART text') {
    throw new Error('The diagnostic capture source is unknown.');
  }
  if (Object.keys(capture).some(key => !keys.has(key)) || !fingerprint(sha256) ||
      (Object.hasOwn(capture, 'recordedAt') && !date(recordedAt))) throw new Error('The diagnostic capture metadata is invalid.');
  if (await artifactDigest(captureBytes(raw, source).buffer) !== sha256) throw new Error('The raw capture does not match its SHA-256 fingerprint.');
  return value as DiagnosticCapture;
}
