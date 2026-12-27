import schema from './measurement-schema.json';
import type { MeasurementReading } from './measurement';

export const benchRecordLimit = schema.comparisonRecordsPerCase;

export type BenchRecord = {
  id: string;
  title: string;
  classification: string;
  at: string;
  code: string;
  sequence: string;
  source: string;
  measurements: MeasurementReading[];
};

export type StoredBenchRecord = Omit<BenchRecord, 'measurements'> & { measurements: string };
export type BenchCase = { records: BenchRecord[]; more: boolean };
export type BenchComparisonData = [BenchCase, BenchCase];

export function readBenchCase(records: StoredBenchRecord[]): BenchCase {
  return { records: records.slice(0, benchRecordLimit).map(record => ({ ...record, measurements: JSON.parse(record.measurements) })),
    more: records.length > benchRecordLimit };
}

export type SourcedReading = { reading: MeasurementReading; record: BenchRecord; index: number };
type ReadingGroup = { key: string; label: string; sides: [SourcedReading[], SourcedReading[]] };

function normalizePoint(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function groupBenchReadings(cases: BenchComparisonData) {
  const points = new Map<string, ReadingGroup>();
  function collect(records: BenchRecord[], side: 0 | 1) {
    for (const record of records) {
      record.measurements.forEach((reading, index) => {
        const key = normalizePoint(reading.point);
        let group = points.get(key);
        if (!group) {
          group = { key, label: reading.point, sides: [[], []] };
          points.set(key, group);
        }
        group.sides[side].push({ record, reading, index });
      });
    }
  }
  collect(cases[0].records, 0);
  collect(cases[1].records, 1);
  const grouped = [...points.values()].sort((a, b) => a.key.localeCompare(b.key, 'en'));
  const shared = grouped.filter(group => group.sides[0].length && group.sides[1].length);
  const onlyLeft = grouped.filter(group => !group.sides[1].length).flatMap(group => group.sides[0]);
  const onlyRight = grouped.filter(group => !group.sides[0].length).flatMap(group => group.sides[1]);
  return { shared, onlyLeft, onlyRight };
}
