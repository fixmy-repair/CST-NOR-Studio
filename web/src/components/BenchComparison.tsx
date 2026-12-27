import { useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { benchRecordLimit, groupBenchReadings, type BenchComparisonData, type BenchRecord, type SourcedReading } from '../research/bench-comparison';

type OpenRecord = (side: 0 | 1, record: BenchRecord) => ReactNode;

function ReadingColumn({ side, title, readings, recordLink }: {
  side: 0 | 1;
  title: string;
  readings: SourcedReading[];
  recordLink: OpenRecord;
}) {
  const [limit, setLimit] = useState(4);
  return <div className="research-comparison-record">
    <strong>{title}</strong>
    {readings.length ? <ul className="research-dashboard-list research-bench-readings">
      {readings.slice(0, limit).map(({ record, reading, index }) => <li key={`${record.id}:${index}`}>
        <strong>{reading.approximate ? '≈ ' : ''}{reading.value} {reading.unit}</strong>
        <p>{reading.point} · {reading.conditions || 'Conditions unrecorded'}</p>
        {recordLink(side, record)}
        <small>{[record.classification, record.at && new Date(record.at).toLocaleString()].filter(Boolean).join(' · ')}</small>
        {(record.code || record.sequence) && <code>{[record.code, record.sequence && `PSQ ${record.sequence}`].filter(Boolean).join(' · ')}</code>}
        {record.source && <a className="text-button" href={record.source} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={14}/></a>}
      </li>)}
    </ul> : <p>No readings.</p>}
    {readings.length > limit && <button className="button" type="button" onClick={() => setLimit(value => value + 8)}>Show more readings</button>}
  </div>;
}

export default function BenchComparison({ bench, titles, recordLink }: {
  bench: BenchComparisonData;
  titles: [string, string];
  recordLink: OpenRecord;
}) {
  const [limit, setLimit] = useState(12);
  const { shared, onlyLeft, onlyRight } = useMemo(() => groupBenchReadings(bench), [bench]);
  return <section aria-label="Bench measurement comparison">
    <h3>Bench measurements</h3>
    {bench.some(side => side.more) && <p>Showing up to {benchRecordLimit} recent measurement records per case.</p>}
    {shared.length > 0 ? <>
      <p>Grouped by recorded test-point label. Units and test conditions appear with each reading.</p>
      <ul className="research-dashboard-list">{shared.slice(0, limit).map(group => <li className="research-comparison-match" key={group.key}>
        <h4>{group.label}</h4>
        <div className="research-comparison-grid">
          <ReadingColumn side={0} title={titles[0]} readings={group.sides[0]} recordLink={recordLink}/>
          <ReadingColumn side={1} title={titles[1]} readings={group.sides[1]} recordLink={recordLink}/>
        </div>
      </li>)}</ul>
      {shared.length > limit && <button className="button" type="button" onClick={() => setLimit(value => value + 12)}>Show more test points</button>}
    </> : <p>No shared test-point labels in the selected records.</p>}
    {(onlyLeft.length > 0 || onlyRight.length > 0) && <details>
      <summary>Other readings</summary>
      <div className="research-comparison-grid">
        <ReadingColumn side={0} title={titles[0]} readings={onlyLeft} recordLink={recordLink}/>
        <ReadingColumn side={1} title={titles[1]} readings={onlyRight} recordLink={recordLink}/>
      </div>
    </details>}
  </section>;
}
