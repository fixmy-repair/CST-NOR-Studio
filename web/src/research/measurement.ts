import schema from './measurement-schema.json';

export const maxMeasurementReadings = schema.maximum;
export const measurementUnits: readonly string[] = schema.units;
export const measurementLimits = schema.limits;
const decimal = new RegExp(schema.decimalPattern);
const invalidText = new RegExp(schema.invalidTextPattern, 'u');

export interface MeasurementReading {
  point: string;
  value: string;
  unit: string;
  conditions: string;
  approximate: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateMeasurementReadings(input: unknown, isMeasurement: boolean, stored = false): MeasurementReading[] {
  if (!isMeasurement || !Array.isArray(input) || input.length > maxMeasurementReadings) {
    throw new Error(`Add up to ${maxMeasurementReadings} readings to a measurement record.`);
  }
  return input.map((row, index) => {
    const invalid = new Error(`Check the test point, decimal value, and unit for reading ${index + 1}.`);
    if (!isObject(row)) throw invalid;
    const { point, value, unit, conditions = '', approximate = false } = row;
    if (typeof point !== 'string' || !point.trim() || point.length > measurementLimits.point || invalidText.test(point)
      || typeof value !== 'string' || value.length > measurementLimits.value || invalidText.test(value) || !decimal.test(value.trim())
      || typeof unit !== 'string' || !measurementUnits.includes(unit)
      || typeof conditions !== 'string' || conditions.length > measurementLimits.conditions || invalidText.test(conditions)
      || typeof approximate !== 'boolean') throw invalid;
    const normalized = { point: point.trim(), value: value.trim(), unit, conditions: conditions.trim(), approximate };
    if (stored && (Object.keys(row).length !== Object.keys(normalized).length
      || Object.entries(normalized).some(([key, item]) => row[key] !== item))) throw invalid;
    return normalized;
  });
}
