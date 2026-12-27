import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { codeRange, communityPageSize, recordedBoard, recordKinds, type CommunityEvidencePage, type CommunityMeasurementPage,
  type DiagnosticSearch } from '../community/contract';
import { fetchCommunity } from '../community/client';
import { ReportedReadings } from './CommunityMeasurements';

export default function PublicCaseEvidence({ code, mask, sequence, board: initialBoard, initialFamily = false, initialMeasurements = false, open }: DiagnosticSearch & {
  initialFamily?: boolean;
  initialMeasurements?: boolean;
  open: (caseId: string, recordId: string) => void;
}) {
  const [useFamily, setUseFamily] = useState(initialFamily);
  const [board, setBoard] = useState(initialBoard ?? '');
  const [measurementsOnly, setMeasurementsOnly] = useState(initialMeasurements);
  const [point, setPoint] = useState('');
  const [matchStep, setMatchStep] = useState(!!sequence);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CommunityEvidencePage | CommunityMeasurementPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const family = code && mask && mask !== 'FFFFFFFF' ? codeRange(code, mask) : null;

  function reset() {
    setQuery('');
    setResults(null);
    setOffset(0);
    setError('');
    setLoading(false);
  }

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    void fetchCommunity<CommunityEvidencePage | CommunityMeasurementPage>(query + `&offset=${offset}`, undefined, controller.signal)
      .then(page => { if (!controller.signal.aborted) setResults(page); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, offset]);

  function search() {
    const revision = recordedBoard(board);
    if (board.trim() && !revision) {
      setError('Enter a supported board revision such as EDM-044.');
      return;
    }
    const params = new URLSearchParams({ view: measurementsOnly ? 'measurements' : 'evidence' });
    if (code) params.set('code', code);
    if (useFamily && family && mask) params.set('mask', mask);
    if (sequence && (!code || matchStep)) params.set('sequence', sequence);
    if (revision) params.set('board', revision);
    if (measurementsOnly && point.trim()) params.set('point', point.trim());
    setOffset(0);
    setError('');
    setResults(null);
    setLoading(true);
    setQuery('?' + params);
  }

  function page(delta: number) {
    setOffset(value => value + delta * communityPageSize);
    setError('');
    setLoading(true);
  }

  return <section className="card public-case-evidence" aria-label="Matching case evidence">
    <h2>Matching case evidence</h2>
    <form className="research-case-form" onSubmit={event => { event.preventDefault(); search(); }}>
      <label>Board revision <input value={board} maxLength={12} placeholder="EDM-044"
        onChange={event => { setBoard(event.target.value); reset(); }}/></label>
      <label className="checkline"><input type="checkbox" checked={measurementsOnly}
        onChange={event => { setMeasurementsOnly(event.target.checked); reset(); }}/> Measurements from matching cases</label>
      {measurementsOnly && <label>Test point or quantity <input value={point} maxLength={120}
        onChange={event => { setPoint(event.target.value); reset(); }}/></label>}
      <div className="button-row">
        {family && <label className="checkline">
          <input type="checkbox" checked={useFamily} onChange={event => { setUseFamily(event.target.checked); reset(); }}/>
          Include code family <code>{family.lower}–{family.upper}</code>
        </label>}
        {code && sequence && <label className="checkline">
          <input type="checkbox" checked={matchStep} onChange={event => { setMatchStep(event.target.checked); reset(); }}/>
          Same record includes PSQ <code>{sequence}</code>
        </label>}
        {!query && <button type="submit" className="button" disabled={!measurementsOnly && !code && !sequence && !board.trim()}>
          {measurementsOnly ? 'Search measurements' : 'Search public evidence'}{(code || sequence) && <> for <code>{code ?? `PSQ ${sequence}`}</code></>}
        </button>}
      </div>
    </form>
    {loading && <p role="status">Searching public evidence…</p>}
    {error && <p className="research-alert" role="alert">{error}{' '}
      <button type="button" className="text-button" onClick={() => { reset(); }}>Reset search</button>
    </p>}
    {results && !loading && !error && <>
      {results.records.length ? <ul className="research-dashboard-list evidence-match-list">
        {results.records.map(record => <li key={record.id}>
          <button type="button" className="research-dashboard-link" onClick={() => open(record.caseId, record.id)}>
            <span><strong>{record.title}</strong>
              <small>{[record.caseTitle, record.board, recordKinds[record.kind], record.classification || 'Community reported',
                record.superseded && 'Superseded', record.code, record.sequence && `PSQ ${record.sequence}`].filter(Boolean).join(' · ')}</small>
            </span>
          </button>
          {'measurements' in record && <div className="evidence-measurement-details">
            {record.notes && <p className="community-notes">{record.notes}</p>}
            <ReportedReadings readings={record.measurements}/>
            {record.diagnostic && record.diagnostic.id !== record.id && <button type="button" className="text-button"
              onClick={() => open(record.caseId, record.diagnostic!.id)}>
              {record.diagnostic.relation === 'linked' ? 'Linked diagnostic' : 'Diagnostic in the same case'}{' '}
              <code>{[record.diagnostic.code, record.diagnostic.sequence && `PSQ ${record.diagnostic.sequence}`].filter(Boolean).join(' · ')}</code>
            </button>}
          </div>}
          {record.source && <a className="button evidence-citation" href={record.source} target="_blank" rel="noopener noreferrer">
            GitHub evidence <ArrowUpRight size={14} aria-hidden="true"/>
          </a>}
        </li>)}
      </ul> : <p>No matching public evidence.</p>}
      {(offset > 0 || results.more) && <div className="button-row">
        <button className="button" type="button" disabled={offset === 0} onClick={() => page(-1)}>Previous evidence</button>
        <button className="button" type="button" disabled={!results.more} onClick={() => page(1)}>More evidence</button>
      </div>}
    </>}
  </section>;
}
