import { lookupErrorManagerCode } from './codes';
import { decodeErrorManagerContext } from './error-manager-context';
import type { ErrorRecord } from './nor';

export function errorManagerTableRow(record: ErrorRecord) {
  const code = '0x' + record.ErrorEventCode.toString(16).padStart(8, '0').toUpperCase();
  return {record, code, entry: lookupErrorManagerCode(code), context: decodeErrorManagerContext(record)};
}

export type ErrorManagerTableRow = ReturnType<typeof errorManagerTableRow>;

const temperatureValue = (label: string) => {
  const value = Number.parseFloat(label);
  return Number.isFinite(value) ? value : null;
};

type Column = {
  label: string;
  title?: string;
  value: (row: ErrorManagerTableRow) => number | string | null;
};

export const errorManagerColumns = {
  slot: {label: 'Slot', value: ({record}) => record.Index},
  date: {label: 'Date / time', value: ({context}) => context.rtc?.getTime() ?? null},
  code: {label: 'Event code', value: ({record}) => record.ErrorEventCode},
  description: {label: 'Description', value: ({entry}) => entry ? `${entry.label} ${entry.parameterDetails?.join(' ') ?? ''} ${entry.evidence}` : null},
  power: {label: 'Power state', value: ({context}) => `${context.osState} ${context.systemState}`},
  cause: {label: 'Power-up cause', value: ({context}) => context.upCauses.join(' · ') || 'None recorded'},
  psq: {
    label: 'PSQ step',
    title: 'Power-sequence step from the desktop parser’s dispatch catalog',
    value: ({context}) => context.psqStep,
  },
  devices: {label: 'Device power', value: ({context}) => context.devicePower.join(' · ') || 'None flagged'},
  soc: {label: 'SoC temp.', value: ({context}) => temperatureValue(context.socTemperature)},
  external: {label: 'External temp.', value: ({context}) => temperatureValue(context.externalTemperature)},
} satisfies Record<string, Column>;

export type ErrorManagerColumn = keyof typeof errorManagerColumns;
export type ErrorManagerSort = {column: ErrorManagerColumn; direction: 'ascending' | 'descending'};
export const defaultErrorManagerSort: ErrorManagerSort = {column: 'date', direction: 'descending'};

const collator = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});

export function orderErrorManagerRows(rows: readonly ErrorManagerTableRow[], sort: ErrorManagerSort) {
  const value = errorManagerColumns[sort.column].value;
  const direction = sort.direction === 'ascending' ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = value(left);
    const b = value(right);
    const bySlot = left.record.Index - right.record.Index;
    if (a === null) return b === null ? bySlot : 1;
    if (b === null) return -1;
    const comparison = typeof a === 'number' && typeof b === 'number'
      ? a - b
      : collator.compare(String(a), String(b));
    return direction * comparison || bySlot;
  });
}
