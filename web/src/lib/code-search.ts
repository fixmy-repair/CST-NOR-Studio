import systemCodes from '../generated/system-error-codes.json';
import { EMC_ACCESS_CLASSES, EMC_FAMILIES, ERROR_CODES, findEmcFamily, lookupErrorManagerCode, type CodeEntry } from './codes';

export const searchableErrorCodes = [...ERROR_CODES, ...EMC_FAMILIES, ...EMC_ACCESS_CLASSES, ...systemCodes as CodeEntry[]]
  .sort((a, b) => a.code.localeCompare(b.code));
const exactCodes = new Map([...ERROR_CODES, ...systemCodes as CodeEntry[]].map(entry => [entry.code, entry]));
const publicCodes = new Map([...ERROR_CODES, ...systemCodes as CodeEntry[]]
  .filter(entry => entry.publicCode).map(entry => [entry.publicCode, entry]));

export function lookupCode(input: string) {
  const code = input.trim().replace(/^0x/i, '').toUpperCase();
  return lookupErrorManagerCode(code) ?? exactCodes.get(code) ?? publicCodes.get(code);
}

export function lookupCodeFamilyMask(code: string) {
  const mask = lookupCode(code)?.mask;
  return mask && mask !== 'FFFFFFFF' ? mask : findEmcFamily(code)?.mask;
}

export function searchErrorCodes(input: string) {
  const query = input.trim().replace(/^0x(?=[\dA-F])/i, '').toUpperCase();
  if (!query) return searchableErrorCodes;
  const matches = searchableErrorCodes.filter(entry =>
    [entry.code, entry.publicCode, entry.label, entry.evidence, entry.scope, entry.firmwareObjects?.join(' ') ?? '']
      .some(value => value.toUpperCase().includes(query)) ||
    entry.confirmedRepairs?.some(({board, fault, location, outcome, trace}) => {
      const fields = [board, fault, location, outcome];
      if (trace) fields.push('Circuit trace and diagnostic checks', trace.firmware, ...trace.reference.paths,
        ...trace.points.map(point => point.label), ...trace.unverified.map(item => item.connection));
      return fields.some(value => value.toUpperCase().includes(query));
    }),
  );
  const exact = lookupCode(query);
  return exact ? [exact, ...matches.filter(entry =>
    entry.code !== exact.code || (entry.scope === 'Motherboard diagnostics' && exact.scope !== entry.scope))] : matches;
}
