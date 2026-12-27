import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { communityCaseLink, communityPageSize, recordedSequence, type CommunityCaseMatchPage } from '../community/contract';
import { fetchCommunity } from '../community/client';

export default function UartCaseLookup({ code, sequence }: { code: string; sequence?: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<CommunityCaseMatchPage>();
  const [error, setError] = useState('');
  const step = sequence !== 'FFFF' ? recordedSequence(sequence ?? null) : null;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ view: 'case-matches', code, offset: String(page * communityPageSize) });
    if (step) params.set('sequence', step);
    setResult(undefined);
    setError('');
    void fetchCommunity<CommunityCaseMatchPage>(`?${params}`, undefined, controller.signal)
      .then(matches => { if (!controller.signal.aborted) setResult(matches); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [open, code, step, page, attempt]);

  return <details className="uart-case-lookup" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Find related cases</summary>
    {open && <>
      {error ? <div><small role="alert">{error}</small><button type="button" className="button" onClick={() => retry(attempt + 1)}>Retry</button></div>
        : !result ? <small role="status">Looking up published cases…</small>
          : result.records.length ? <ul>{result.records.map(record => <li key={record.caseId}>
            <a href={communityCaseLink(record.caseId, record.id)} target="_blank" rel="noopener noreferrer">{record.caseTitle} <ExternalLink size={13} aria-hidden="true"/></a>
            <small>{[record.board, record.stepMatch ? 'Same error code and PSQ' : 'Same error code', record.sequence && `PSQ ${record.sequence}`,
              record.superseded ? 'Superseded evidence' : ''].filter(Boolean).join(' · ')}</small>
          </li>)}</ul> : <small>No published cases match {code}.</small>}
      {!!(result && (page || result.more)) && <div className="button-row">
        <button type="button" className="button" disabled={!page} onClick={() => setPage(page - 1)}>Previous cases</button>
        <button type="button" className="button" disabled={!result.more} onClick={() => setPage(page + 1)}>More cases</button>
      </div>}
    </>}
  </details>;
}
