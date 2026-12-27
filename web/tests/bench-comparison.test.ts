import { expect, it } from 'vitest';
import { benchRecordLimit, groupBenchReadings, readBenchCase, type StoredBenchRecord } from '../src/research/bench-comparison';

const reading = { point: 'Standby current', value: '238.00', unit: 'mA', conditions: 'Standby after cold start', approximate: true };
const firstRecord = { id: 'first', title: 'Bench test', classification: 'Bench verified', at: '2026-01-01T00:00:00Z',
  code: '80810001', sequence: '2039', source: 'https://github.com/example/evidence/blob/main/case.md' };

it('groups only the same written point and preserves each recorded precision, unit and condition', () => {
  const left = readBenchCase([{ ...firstRecord, measurements: JSON.stringify([reading, { ...reading, point: 'Standby current at USB' }]) }]);
  const other = { ...reading, point: 'standby  CURRENT', value: '0.240', unit: 'A', conditions: 'Warm restart', approximate: false };
  const right = readBenchCase([{ ...firstRecord, id: 'second', measurements: JSON.stringify([other]) }]);
  const result = groupBenchReadings([left, right]);
  expect(result.shared.map(({ key }) => key)).toEqual(['standby current']);
  expect(result.shared[0].sides.map(side => side.map(({ reading, record }) => [reading, record.id, record.source]))).toEqual([
    [[reading, 'first', firstRecord.source]], [[other, 'second', firstRecord.source]],
  ]);
  expect(result.onlyLeft.map(({ reading }) => reading.point)).toEqual(['Standby current at USB']);
  expect(result.onlyRight).toEqual([]);
});

it('marks a truncated result without discarding the newest measurement records', () => {
  const rows: StoredBenchRecord[] = Array.from({ length: benchRecordLimit + 1 }, (_, index) => ({
    ...firstRecord, id: String(index), measurements: JSON.stringify([reading]),
  }));
  expect(readBenchCase(rows)).toEqual({ more: true,
    records: rows.slice(0, benchRecordLimit).map(row => ({ ...row, measurements: [reading] })) });
});
