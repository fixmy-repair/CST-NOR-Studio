import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { fetchCommunity } from '../community/client';
import { codeRange, communityPageSize, recordedBoard, recordedCode, recordedSequence, repairResults,
  type CommunityRepairPage, type RepairResult } from '../community/contract';
import { ERROR_CODES } from '../lib/codes';
import { lookupCodeFamilyMask } from '../lib/code-search';

const confirmedRepairs = ERROR_CODES.flatMap(entry => (entry.confirmedRepairs ?? []).map(repair => ({ ...repair, code: entry.code })));

export default function PublicRepairOutcomes({ initialCode, initialSequence, initialBoard, initialMask, open, onDiagnostic }: {
  initialCode: string;
  initialSequence?: string;
  initialBoard?: string;
  initialMask?: string;
  open: (caseId: string, recordId: string) => void;
  onDiagnostic: (code: string) => void;
}) {
  const accepted = recordedCode(initialCode) ?? '';
  const acceptedSequence = recordedSequence(initialSequence ?? null) ?? '';
  const acceptedBoard = recordedBoard(initialBoard ?? null) ?? initialBoard ?? '';
  const acceptedMask = accepted && initialMask && initialMask !== 'FFFFFFFF' && codeRange(accepted, initialMask) ? initialMask : '';
  const [code, setCode] = useState(accepted);
  const [sequence, setSequence] = useState(acceptedSequence);
  const [board, setBoard] = useState(acceptedBoard);
  const [includeFamily, setIncludeFamily] = useState(!!acceptedMask);
  const [result, setResult] = useState<RepairResult | ''>('');
  const [query, setQuery] = useState(() => ({ code: accepted, sequence: acceptedSequence, board: acceptedBoard, mask: acceptedMask, result: '' }));
  const [offset, setOffset] = useState(0);
  const [response, setResponse] = useState<CommunityRepairPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  const selectedCode = recordedCode(code);
  const mask = selectedCode ? (selectedCode === accepted && acceptedMask ? acceptedMask : lookupCodeFamilyMask(selectedCode)) : undefined;
  const family = selectedCode && mask && mask !== 'FFFFFFFF' ? codeRange(selectedCode, mask) : null;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: 'repairs', offset: String(offset) });
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
    void fetchCommunity<CommunityRepairPage>(`?${params}`, undefined, controller.signal)
      .then(page => { if (!controller.signal.aborted) setResponse(page); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, offset]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = recordedCode(code);
    const step = recordedSequence(sequence);
    const revision = recordedBoard(board);
    if ((code.trim() && !candidate) || (sequence.trim() && !step)) {
      setInvalid('Enter an eight-digit error code or a four-digit PSQ step.');
      return;
    }
    if (board.trim() && !revision) {
      setInvalid('Enter a supported board revision such as EDM-044.');
      return;
    }
    setInvalid('');
    setError('');
    setLoading(true);
    setOffset(0);
    setQuery({ code: candidate ?? '', sequence: step ?? '', board: revision ?? '', mask: includeFamily && family && mask ? mask : '', result });
  }

  const range = query.code ? codeRange(query.code, query.mask || 'FFFFFFFF') : null;
  const references = confirmedRepairs.filter(repair => (!query.board || recordedBoard(repair.board) === query.board)
    && (!range || (repair.code >= range.lower && repair.code <= range.upper)));
  return <>
    <section className="card">
      <h2>Find repair outcomes</h2>
      <form className="research-case-form" onSubmit={search}>
        <div className="research-form-grid">
          <label>Error code <input value={code} maxLength={10} onChange={event => { setCode(event.target.value); setIncludeFamily(false); }}/></label>
          <label>PSQ step <input value={sequence} maxLength={10} onChange={event => setSequence(event.target.value)}/></label>
          <label>Board revision <input value={board} maxLength={12} placeholder="EDM-044" onChange={event => setBoard(event.target.value)}/></label>
          <label>Reported result <select value={result} onChange={event => setResult(event.target.value as RepairResult | '')}>
            <option value="">All results</option>{Object.entries(repairResults).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        {family && <label className="repair-family-filter"><input type="checkbox" checked={includeFamily}
          onChange={event => setIncludeFamily(event.target.checked)}/> Include code family <code>{family.lower}–{family.upper}</code></label>}
        {invalid && <p role="alert">{invalid}</p>}
        <button type="submit" className="button primary research-fit">Search repairs</button>
      </form>
    </section>
    {references.length > 0 && !query.sequence && <section className="card">
      <h2>Confirmed reference repairs</h2>
      <ul className="research-dashboard-list">{references.map(repair => <li key={`${repair.code}:${repair.board}:${repair.fault}`}>
        <button className="research-dashboard-link" type="button" onClick={() => onDiagnostic(repair.code)}>
          <span><strong>{repair.fault}</strong><small>{repair.board} · {repair.code} · {repair.outcome}</small></span>
        </button>
      </li>)}</ul>
    </section>}
    <section className="card">
      <h2>Case repair reports</h2>
      {loading && <p role="status">Searching repair records…</p>}
      {error && <p className="research-alert" role="alert">{error}</p>}
      {!loading && !error && response && <>
        {!response.records.length && <p>No matching repair reports.</p>}
        {response.records.map(record => <article key={record.id} className="research-timeline-entry">
          {record.result && <span className="research-kind">{repairResults[record.result]}</span>}
          <h3>{record.title}</h3>
          <small>{[record.caseTitle, record.board, record.classification || 'Community reported',
            record.superseded && 'Superseded'].filter(Boolean).join(' · ')}</small>
          <p className="community-notes">{record.notes}</p>
          {record.verification && <p className="community-notes"><strong>Test conditions</strong><br/>{record.verification}</p>}
          <div className="button-row">
            <button className="button" type="button" onClick={() => open(record.caseId, record.id)}>Open repair and validations</button>
            {record.diagnostic && record.diagnostic.id !== record.id && <button className="button" type="button"
              onClick={() => open(record.caseId, record.diagnostic!.id)}>
              {record.diagnostic.relation === 'contradicts' ? 'Contradicting diagnostic' : 'Linked diagnostic'}{' '}
              <code>{[record.diagnostic.code, record.diagnostic.sequence && `PSQ ${record.diagnostic.sequence}`].filter(Boolean).join(' · ')}</code>
            </button>}
            {record.source && <a className="button" href={record.source} target="_blank" rel="noopener noreferrer">
              Original source <ArrowUpRight size={15}/>
            </a>}
          </div>
        </article>)}
        {(offset > 0 || response.more) && <div className="button-row">
          <button type="button" className="button" disabled={!offset}
            onClick={() => { setLoading(true); setOffset(offset - communityPageSize); }}>Previous repairs</button>
          <button type="button" className="button" disabled={!response.more}
            onClick={() => { setLoading(true); setOffset(offset + communityPageSize); }}>More repairs</button>
        </div>}
      </>}
    </section>
  </>;
}
