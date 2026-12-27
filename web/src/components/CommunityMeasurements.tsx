import { maxMeasurementReadings, measurementLimits, measurementUnits, type MeasurementReading } from '../research/measurement';

export type MeasurementDraft = MeasurementReading;
const newReading: MeasurementDraft = { point: '', value: '', unit: '', conditions: '', approximate: false };

export function MeasurementFields({ readings, onChange }: {
  readings: MeasurementDraft[];
  onChange: (readings: MeasurementDraft[]) => void;
}) {
  const update = (index: number, changes: Partial<MeasurementDraft>) =>
    onChange(readings.map((reading, position) => position === index ? { ...reading, ...changes } : reading));

  return <>
    {readings.map((reading, index) => <fieldset className="research-measurement-fields" key={index}>
      <legend>Reading {index + 1}</legend>
      <div className="research-form-grid">
        <label>Test point or quantity <input value={reading.point} required maxLength={measurementLimits.point}
          onChange={event => update(index, { point: event.target.value })}/></label>
        <label>Value <input value={reading.value} inputMode="decimal" required maxLength={measurementLimits.value}
          onChange={event => update(index, { value: event.target.value })}/></label>
        <label>Unit <select value={reading.unit} required onChange={event => update(index, { unit: event.target.value })}>
          <option value="" disabled>Choose unit</option>
          {measurementUnits.map(unit => <option key={unit} value={unit}>{unit}</option>)}
        </select></label>
        <label>Conditions <input value={reading.conditions} maxLength={measurementLimits.conditions}
          onChange={event => update(index, { conditions: event.target.value })}/></label>
      </div>
      <div className="button-row">
        <label className="checkline"><input type="checkbox" checked={reading.approximate}
          onChange={event => update(index, { approximate: event.target.checked })}/> Approximate reading</label>
        <button className="text-button" type="button" onClick={() => onChange(readings.filter((_, position) => position !== index))}>
          Remove reading {index + 1}
        </button>
      </div>
    </fieldset>)}
    {readings.length < maxMeasurementReadings && <button className="button research-fit" type="button"
      onClick={() => onChange([...readings, { ...newReading }])}>Add reading</button>}
  </>;
}

export function ReportedReadings({ readings }: { readings: MeasurementReading[] }) {
  if (!readings.length) return null;
  return <dl className="research-evidence-context" aria-label="Reported readings">
    {readings.map((reading, index) => <div key={index}>
      <dt>{reading.point}</dt>
      <dd><strong>{reading.approximate ? '≈ ' : ''}{reading.value} {reading.unit}</strong>
        {reading.conditions && <><br/>{reading.conditions}</>}</dd>
    </div>)}
  </dl>;
}
