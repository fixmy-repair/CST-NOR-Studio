import repairResults from './repair-results.json';

export { repairResults };
export type RepairResult = keyof typeof repairResults;
export type RepairValidation = { repairId: string; result: Exclude<RepairResult, 'pending'>; conditions: string };

export function validateRepairValidation(value: unknown, kind: unknown, previous: readonly { id: string; kind?: unknown }[]): RepairValidation {
  if (kind !== 'Validation' || !value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'conditions,repairId,result') {
    throw new Error('A repair validation needs a repair, an observed result, and test conditions.');
  }
  const { repairId, result, conditions } = value as Record<keyof RepairValidation, unknown>;
  if (typeof repairId !== 'string' || !previous.some(entry => entry.id === repairId && entry.kind === 'Repair')) {
    throw new Error('Choose an earlier repair from this console case.');
  }
  if (typeof result !== 'string' || result === 'pending' || !Object.hasOwn(repairResults, result)
    || typeof conditions !== 'string' || !conditions.trim() || [...conditions].length > 1500) {
    throw new Error('Enter an observed result and up to 1,500 characters of test conditions.');
  }
  return { repairId, result: result as RepairValidation['result'], conditions };
}
