import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { codeRange, communityPageSize, recordedBoard, recordKinds, type CommunityEvidencePage, type DiagnosticSearch } from '../community/contract';
import { fetchCommunity } from '../community/client';

export default function PublicCaseEvidence({ code, mask, sequence, board: initialBoard, initialFamily = false, open }: DiagnosticSearch & {
  initialFamily?: boolean;
  open: (caseId: string, recordId: string) => void;
}) {
  const [useFamily, setUseFamily] = useState(initialFamily);
  const [board, setBoard] = useState(initialBoard ?? '');
  const [matchStep, setMatchStep] = useState(!!sequence);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CommunityEvidencePage | null>(null);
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
    void fetchCommunity<CommunityEvidencePage>(query + `&offset=${offset}`, undefined, controller.signal)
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
    const params = new URLSearchParams({ view: 'evidence' });
    if (code) params.set('code', code);
    if (useFamily && family && mask) params.set('mask', mask);
    if (sequence && (!code || matchStep)) params.set('sequence', sequence);
    if (revision) params.set('board', revision);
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
      <div className="button-row">
        {family && <label className="checkline">
          <input type="checkbox" checked={useFamily} onChange={event => { setUseFamily(event.target.checked); reset(); }}/>
          Include code family <code>{family.lower}–{family.upper}</code>
        </label>}
        {code && sequence && <label className="checkline">
          <input type="checkbox" checked={matchStep} onChange={event => { setMatchStep(event.target.checked); reset(); }}/>
          Same record includes PSQ <code>{sequence}</code>
        </label>}
        {!query && <button type="submit" className="button" disabled={!code && !sequence && !board.trim()}>
          Search public evidence{(code || sequence) && <> for <code>{code ?? `PSQ ${sequence}`}</code></>}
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
                record.code, record.sequence && `PSQ ${record.sequence}`].filter(Boolean).join(' · ')}</small>
            </span>
          </button>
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
