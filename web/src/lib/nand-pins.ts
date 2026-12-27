import { accessStatus } from '../generated/error-codes.json';

const routes = accessStatus.nand.channels;

export function findNandPins(input: string, conflictsOnly = false) {
  const terms = input.trim().toUpperCase().replace(/\b(?:CHANNEL|CH)\s*(\d+)\b/g, 'CH$1')
    .split(/[\s.,/]+/).filter(Boolean);
  const controller = terms.includes('IC4001');
  const nand = terms.some(t => /^IC420[1-6]$/.test(t));
  return routes.filter(row => {
    if (conflictsOnly && row.status !== 'split' && row.status !== 'shared' && row.printed === row.channel) return false;
    const keys = ['IC4001', row.ref, 'CH'+row.channel, String(row.channel), row.role, row.status.toUpperCase(),
      row.pull, row.series];
    if (!controller || nand) keys.push(row.pad);
    if (!nand || controller) keys.push(row.fc);
    return terms.every(term => keys.includes(term));
  });
}
