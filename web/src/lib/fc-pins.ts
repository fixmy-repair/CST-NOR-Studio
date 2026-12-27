import { accessStatus } from '../generated/error-codes.json';

export const fcPower = accessStatus.nand.power;

export function findDdrPins(value: string, splitsOnly = false) {
  const terms = value.toUpperCase().replace(/\[(\d+)\]/g,'$1').split(/[\s,]+/).filter(Boolean);
  const fc = terms.includes('IC4001');
  const ram = terms.includes('IC4101');
  return fcPower.signals.filter(row => {
    if (splitsOnly && !row.split) return false;
    const keys = ['IC4001','IC4101',row.pull];
    if (!ram || fc) keys.push(row.role,row.fc);
    if (!fc || ram) keys.push(row.pad,row.function.toUpperCase(),...row.function.toUpperCase().split('/'));
    if (row.pull) keys.push('VTT');
    return terms.every(t => keys.includes(t));
  });
}
