import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, ArrowLeft, ArrowUpRight, Check, CircuitBoard, ClipboardList, Database, FlaskConical, Plus, Terminal, ThumbsUp } from 'lucide-react';
import { communityCaseLink, communityComparisonLink, communityCaseStatuses, communityPageSize, comparisonModes, recordKinds, repairResults,
  type CommunityCase, type CommunityCaseDetail, type ArchivedEvidenceLink, type CommunityComparison,
  type CommunityOverview, type CommunityRecord, type ComparisonMode, type ComparisonRecord, type ComparisonSelection, type RecordKind } from '../community/contract';
import { fetchCommunity as request } from '../community/client';
import { ResearchStats } from './ResearchNavigation';
import BenchComparison from './BenchComparison';
import { MeasurementFields, ReportedReadings, type MeasurementDraft } from './CommunityMeasurements';
import type { CaseTemplate } from '../research/case-templates';
import PublicNewCase from './PublicNewCase';

const icons = { log: Terminal, measurement: Activity, evidence: Database, hypothesis: FlaskConical, repair: CircuitBoard, diagnosis: ClipboardList };
const kinds = Object.keys(recordKinds) as RecordKind[];
const addKinds = kinds.filter(kind => kind !== 'validation');
const pageSize = communityPageSize;
const archiveLinkLabels: Record<ArchivedEvidenceLink['relation'], Record<ArchivedEvidenceLink['direction'], string>> = {
  related: { outgoing: 'Related evidence', incoming: 'Related evidence' },
  supports: { outgoing: 'Supports', incoming: 'Supported by' },
  contradicts: { outgoing: 'Contradicts', incoming: 'Contradicted by' },
  supersedes: { outgoing: 'Supersedes', incoming: 'Superseded by' },
};

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The request failed.';
}

function CaseList({ entries, open, overview = false }: { entries: CommunityCase[]; open: (id: string) => void; overview?: boolean }) {
  return entries.length ? <ul className="research-dashboard-list">{entries.map(item => <li key={item.id}>
    <button type="button" className="research-dashboard-link" onClick={() => open(item.id)}>
      <span className="research-list-icon"><CircuitBoard size={18} aria-hidden="true"/></span>
      <span><strong>{item.title}</strong><small>{[item.board, item.model].filter(Boolean).join(' · ') || 'Model not recorded'}</small>
        {item.code && <code className="research-code-chip">{item.code}</code>}{!overview && item.sequence && <code className="research-code-chip">{item.sequence}</code>}</span>
      {item.status && <small className="research-case-status" data-status={item.status}>{item.status}</small>}
    </button>
  </li>)}</ul> : <p>No community cases found.</p>;
}

export default function CommunityResearch({ section, caseId, recordId, openCase, showCases, creating, setCreating, toolkit,
  seedQuery = '', onDiagnostic, onSequence, onBoard, template, templates, initialComparison }: {
  section: 'overview' | 'cases' | 'compare' | 'evidence';
  caseId: string;
  recordId: string;
  openCase: (id: string, recordId?: string) => void;
  showCases: () => void;
  creating: boolean;
  setCreating: (open: boolean) => void;
  toolkit: ReactNode;
  seedQuery?: string;
  onDiagnostic: (code: string) => void;
  onSequence: (sequence: string) => void;
  onBoard: (board: string) => void;
  template: CaseTemplate | null;
  templates: readonly CaseTemplate[];
  initialComparison?: ComparisonSelection;
}) {
  const [overview, setOverview] = useState<CommunityOverview | null>(null);
  const [detail, setDetail] = useState<CommunityCaseDetail | null>(null);
  const [filter, setFilter] = useState<RecordKind | 'all'>('all');
  const [draft, setDraft] = useState<RecordKind | null>(null);
  const [readings, setReadings] = useState<MeasurementDraft[]>([]);
  const [validationTarget, setValidationTarget] = useState<CommunityRecord | null>(null);
  const recordForm = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState(seedQuery);
  const [submittedQuery, setSubmittedQuery] = useState(seedQuery);
  const [caseFilters, setCaseFilters] = useState({ code: '', psq: '', board: '', status: '' });
  const [appliedFilters, setAppliedFilters] = useState(caseFilters);
  const [page, setPage] = useState<number | null>(null);
  const [listPage, setListPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [receipt, setReceipt] = useState('');
  const selected = section === 'cases' ? caseId : '';
  const term = section === 'overview' ? '' : submittedQuery;
  const lookupQuery = selected ? new URLSearchParams({ case: selected })
    : new URLSearchParams({ q: term, offset: String((section === 'overview' ? 0 : listPage) * pageSize) });
  if (section === 'overview') lookupQuery.set('view', 'overview');
  if (section === 'cases' && !selected) {
    for (const [key, value] of Object.entries(appliedFilters)) if (value.trim()) lookupQuery.set(key, value.trim());
  }
  if (selected && page === null && recordId) lookupQuery.set('record', recordId);
  else if (selected && page) lookupQuery.set('offset', String(page * pageSize));
  const lookup = `?${lookupQuery}`;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const load = selected
      ? request<CommunityCaseDetail>(lookup, undefined, controller.signal).then(setDetail)
      : request<CommunityOverview>(lookup, undefined, controller.signal).then(setOverview);
    void load.catch(error => { if (!controller.signal.aborted) setError(message(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [lookup, selected, refresh]);

  function select(id: string, record?: string) {
    setDraft(null);
    setValidationTarget(null);
    setFilter('all');
    setPage(null);
    setSaveError('');
    openCase(id, record);
  }

  async function save(event: FormEvent<HTMLFormElement>, action: 'case' | 'record') {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (!values.relatedId) values.relation = '';
    setWorking(true);
    setSaveError('');
    setReceipt('');
    try {
      const measurements = action === 'record' && draft === 'measurement' ? readings : undefined;
      const result = await request<{ id: string; status: 'pending' }>('', { ...values, action, caseId: selected, kind: draft, measurements });
      if (action === 'case') setCreating(false);
      else setDraft(null);
      setReceipt(result.id);
    } catch (error) { setSaveError(message(error)); }
    finally { setWorking(false); }
  }

  async function vote(item: CommunityRecord) {
    setWorking(true);
    setSaveError('');
    try {
      const result = await request<{ votes: number; voted: boolean }>('', { action: 'vote', recordId: item.id, voted: !item.voted });
      setDetail(current => current && { ...current, records: current.records.map(record => record.id === item.id
        ? { ...record, votes: result.votes, voted: Number(result.voted) } : record) });
    } catch (error) { setSaveError(message(error)); }
    finally { setWorking(false); }
  }

  const current = detail?.case.id === selected ? detail : null;
  const focusRecord = current?.focusRecord;
  useEffect(() => {
    if (draft === 'validation') {
      recordForm.current?.scrollIntoView({ block: 'center' });
      recordForm.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus({ preventScroll: true });
    }
  }, [draft, validationTarget]);
  useEffect(() => {
    if (focusRecord) {
      const element = document.getElementById(`record-${focusRecord}`);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'center' });
    }
  }, [focusRecord]);
  const latestDiagnosis = current?.diagnosis;
  return <>
    {creating && <PublicNewCase key={template?.id ?? 'new'} template={template} templates={templates} busy={working}
      error={saveError} onSubmit={event => void save(event, 'case')} onClose={() => { setSaveError(''); setCreating(false); }}/>}
    {saveError && !creating && <p className="research-alert" role="alert">{saveError}</p>}
    {receipt && <p className="card research-submission-receipt" role="status">Submitted for review. Reference <code>{receipt}</code></p>}
    {error && <p className="research-alert" role="alert">{error} <button className="text-button" type="button" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
    {loading && <p className="muted" role="status">Loading community cases…</p>}
    {section === 'overview' && <>
      {overview && <ResearchStats items={[
        { label: 'Research cases', value: overview.counts.cases, icon: ClipboardList },
        { label: 'Investigating', value: overview.caseStatusCounts?.investigating ?? 0, icon: FlaskConical },
        { label: 'Resolved', value: overview.caseStatusCounts?.resolved ?? 0, icon: Check },
        { label: 'Evidence records', value: overview.counts.records, icon: Database },
      ]}/>}
      <div className="research-dashboard-grid">
        <section className="card"><div className="card-head"><h2>Recent cases</h2>
          <button type="button" className="button" onClick={showCases}>View all cases</button></div>
          {overview && (overview.cases.length ? <CaseList entries={overview.cases.slice(0, 5)} open={select} overview/>
            : <p>Start the first community case with the symptom and board revision.</p>)}
        </section>
        {toolkit}
      </div>
      {!!overview?.recentEvidence?.length && <section className="card"><h2>Recent evidence</h2>
        <ul className="research-dashboard-list">{overview.recentEvidence.map(item => <li key={item.id}>
          <button type="button" className="research-dashboard-link" onClick={() => select(item.caseId, item.id)}>
            <span className="research-list-icon"><Database size={18} aria-hidden="true"/></span>
            <span><strong>{item.title}</strong><small>{item.caseTitle} · {recordKinds[item.kind]}</small></span>
            <small className="research-evidence-date"><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString()}</time></small>
          </button>
        </li>)}</ul>
      </section>}
    </>}
    {!selected && section === 'cases' && <>
      <section className="card">
        <h2>Filter cases</h2>
        <form className="research-case-form" onSubmit={event => { event.preventDefault(); setListPage(0); setSubmittedQuery(query.trim()); setAppliedFilters(caseFilters); }}>
          <div className="research-case-filters">
            <label>Search all fields <input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)}/></label>
            <label>Error code <input placeholder="80810001" maxLength={10} value={caseFilters.code}
              onChange={event => setCaseFilters({ ...caseFilters, code: event.target.value })}/></label>
            <label>Sequence <input placeholder="2039" maxLength={8} value={caseFilters.psq}
              onChange={event => setCaseFilters({ ...caseFilters, psq: event.target.value })}/></label>
            <label>EDM <input placeholder="EDM-044" maxLength={12} value={caseFilters.board}
              onChange={event => setCaseFilters({ ...caseFilters, board: event.target.value })}/></label>
            <label>Status <select value={caseFilters.status} onChange={event => setCaseFilters({ ...caseFilters, status: event.target.value })}>
              <option value="">All statuses</option>
              {communityCaseStatuses.map(status => <option key={status}>{status}</option>)}
            </select></label>
          </div>
          <div className="button-row">
            {overview && <span className="muted research-filter-count">{overview.matching ?? overview.counts.cases} of {overview.counts.cases} cases</span>}
            <button type="button" className="button" onClick={() => {
              const empty = { code: '', psq: '', board: '', status: '' };
              setQuery(''); setSubmittedQuery(''); setCaseFilters(empty); setAppliedFilters(empty); setListPage(0);
            }}>Clear filters</button>
            <button type="submit" className="button">Search</button>
          </div>
        </form>
      </section>
      {overview && <section className="card"><h2>Case records</h2>
        <CaseList entries={overview.cases} open={select}/>
        <PageControls page={listPage} more={overview.more} turn={setListPage}/>
      </section>}
    </>}
    {!selected && (section === 'evidence' || section === 'compare') && <section className="card">
      <h2>{section === 'evidence' ? 'Find evidence by console case' : 'Compare console cases'}</h2>
      <form className="research-case-form research-inline-form" onSubmit={event => { event.preventDefault(); setListPage(0); setSubmittedQuery(query.trim()); }}>
        <label>Search case, board, model, error code, or PSQ step <input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)}/></label>
        <button type="submit" className="button">Search</button>
      </form>
      {section === 'compare' ? <CompareCases cases={overview?.cases ?? []} initial={initialComparison}/>
        : overview && <CaseList entries={overview.cases} open={select}/>}
      {overview && <PageControls page={listPage} more={overview.more} turn={setListPage}/>}
    </section>}
    {current && <>
      <button className="button research-fit" type="button" onClick={() => select('')}><ArrowLeft size={15}/> All cases</button>
      <div className="research-dashboard-grid">
        <section className="card"><h2>{current.case.title}</h2>
          <p className="muted">{[current.case.board, current.case.model, current.case.edition, current.case.status].filter(Boolean).join(' · ')}</p>
          <h3>Symptoms</h3><p className="community-notes">{current.case.symptoms}</p>
          {current.case.boardNotes && <><h3>Board / component notes</h3><p className="community-notes">{current.case.boardNotes}</p></>}
          <div className="button-row">
            <a className="button" href={communityCaseLink(current.case.id)}>Case permalink <ArrowUpRight size={15}/></a>
            {current.case.evidence && <a className="button" href={current.case.evidence} target="_blank" rel="noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
            {current.case.board && <button className="button" type="button" onClick={() => onBoard(current.case.board)}>Look up board mappings</button>}
          </div>
        </section>
        <section className="card"><h2>Current diagnosis</h2>
          {latestDiagnosis ? <><strong>{latestDiagnosis.title}</strong><p className="community-notes">{latestDiagnosis.notes}</p></>
            : <p>No diagnosis recorded. Add a diagnosis after documenting your observations.</p>}
          <div className="button-row">
            {current.case.code && <button type="button" className="button" onClick={() => onDiagnostic(current.case.code!)}><code>{current.case.code}</code></button>}
            {current.case.sequence && <button type="button" className="button" onClick={() => onSequence(current.case.sequence!)}>Seq <code>{current.case.sequence}</code></button>}
          </div>
        </section>
      </div>
      <section className="card"><h2>Add research record</h2>
        <div className="research-record-actions">{addKinds.map(kind => {
          const Icon = icons[kind];
          return <button key={kind} type="button" className="button" aria-pressed={draft === kind}
            onClick={() => { setSaveError(''); setValidationTarget(null); setReadings([]); setDraft(kind); }}><Icon size={19}/>{recordKinds[kind]}<Plus size={16}/></button>;
        })}</div>
        {draft && <form key={validationTarget?.id ?? draft} ref={recordForm} className="research-case-form" onSubmit={event => void save(event, 'record')}>
          <h3>Add {recordKinds[draft]}</h3>
          {draft === 'validation' && validationTarget && <p>Testing {validationTarget.title}
            <input type="hidden" name="repairId" value={validationTarget.id}/>
          </p>}
          <label>Title <input name="title" required maxLength={160}/></label>
          <label>Observations or results <textarea name="notes" rows={4} required={draft !== 'measurement' || !readings.length}
            maxLength={3500} placeholder="Summarize the test, conditions, and outcome. Remove identifying values from log excerpts."/></label>
          {draft === 'measurement' && <MeasurementFields readings={readings} onChange={setReadings}/>}
          {(draft === 'repair' || draft === 'validation') && <>
            <label>Result <select name="result" required defaultValue={draft === 'repair' ? 'pending' : ''}>
              <option value="" disabled>Choose a result</option>
              {Object.entries(repairResults).filter(([key]) => draft !== 'validation' || key !== 'pending')
                .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>Test conditions <textarea name="verification" rows={2} maxLength={1500} required={draft === 'validation'}
              placeholder="Test performed, duration, or remaining uncertainty"/></label>
          </>}
          <div className="research-form-grid">
            <label>Error code <input name="code" maxLength={10} placeholder="80810001"/></label>
            <label>PSQ step <input name="sequence" maxLength={6} placeholder="2039"/></label>
            <label>GitHub Markdown evidence <input name="source" type="url" maxLength={640} placeholder="https://github.com/owner/repo/blob/main/docs/evidence.md"/></label>
            {!!current.records.length && <><label>Related record <select name="relatedId"><option value="">None</option>
              {current.records.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
              <label>Relationship <select name="relation"><option value="supports">Supports</option><option value="contradicts">Contradicts</option></select></label></>}
          </div>
          <div className="button-row">
            <button className="button primary" type="submit" disabled={working}>Submit for review</button>
            <button className="button" type="button" disabled={working} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>}
      </section>
      <section className="card"><h2>Research timeline</h2>
        <div className="research-timeline-filters">{(['all', ...kinds] as const).map(kind => <button key={kind} className="button" type="button"
          aria-pressed={kind === filter} onClick={() => setFilter(kind)}>{kind === 'all' ? 'All' : recordKinds[kind]}</button>)}</div>
        {current.records.filter(item => filter === 'all' || item.kind === filter).map(item => <article className="research-timeline-entry"
          tabIndex={-1} key={item.id} id={`record-${item.id}`}>
          <span className="research-kind">{recordKinds[item.kind]}</span>
          {item.result && <span className="research-kind repair-result-label">{repairResults[item.result]}</span>}
          {!!item.superseded && <span className="research-kind repair-result-label">Superseded</span>}
          <h3>{item.title}</h3>
          <small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time> · {item.classification || 'Community reported'}</small>
          <ReportedReadings readings={item.measurements ?? []}/>
          {item.notes && <p className="community-notes">{item.notes}</p>}
          {item.verification && <p className="community-notes"><strong>Test conditions</strong><br/>{item.verification}</p>}
          <div className="button-row">
            {item.code && <button className="button" type="button" onClick={() => onDiagnostic(item.code)}><code>{item.code}</code></button>}
            {item.sequence && <button className="button" type="button" onClick={() => onSequence(item.sequence)}>PSQ <code>{item.sequence}</code></button>}
            {item.source && <a className="button" href={item.source} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
            {item.kind === 'repair' && <button className="button" type="button" disabled={working} aria-pressed={!!item.voted}
              onClick={() => void vote(item)}><ThumbsUp size={15}/>{item.voted ? 'Upvoted' : 'Upvote repair'} · {item.votes}</button>}
            {item.kind === 'repair' && <button className="button" type="button" disabled={working}
              onClick={() => { setSaveError(''); setValidationTarget(item); setDraft('validation'); }}>Add validation</button>}
          </div>
          {item.validatesRepair && <p>Tests repair{' '}
            <button className="text-button" type="button" onClick={() => select(current.case.id, item.validatesRepair!)}>{item.validatesTitle}</button>
          </p>}
          {!!item.validations?.length && <ul className="research-evidence-links-list" aria-label="Linked validation results">
            {item.validations.map(validation => <li key={validation.id}>
              <button className="text-button" type="button" onClick={() => select(current.case.id, validation.id)}>
                {validation.title} · {repairResults[validation.result]}
              </button>
            </li>)}
          </ul>}
          {item.relatedId && <p>{item.relation === 'supports' ? 'Supports' : 'Contradicts'} {item.relatedTitle}</p>}
          {!!item.archiveLinks?.length && <ul className="research-evidence-links-list">
            {item.archiveLinks.map(link => <li key={`${link.direction}:${link.relation}:${link.id}`}>
              {archiveLinkLabels[link.relation][link.direction]}{' '}
              {current.records.some(target => target.id === link.id && (filter === 'all' || filter === target.kind))
                ? <button type="button" className="text-button" onClick={() => document.getElementById(`record-${link.id}`)?.scrollIntoView({ block: 'center' })}>{link.title}</button>
                : <button type="button" className="text-button" onClick={() => select(current.case.id, link.id)}>{link.title}</button>}
            </li>)}
          </ul>}
        </article>)}
        {!current.records.some(item => filter === 'all' || item.kind === filter) && <p>No matching records on this page.</p>}
        <PageControls page={page ?? Math.floor((current.offset ?? 0) / pageSize)} more={current.more} turn={setPage}/>
      </section>
    </>}
  </>;
}

function PageControls({ page, more, turn }: { page: number; more: boolean; turn: (value: number) => void }) {
  return (page > 0 || more) && <div className="button-row">
    <button type="button" className="button" disabled={page === 0} onClick={() => turn(page - 1)}>Previous page</button>
    <button type="button" className="button" disabled={!more} onClick={() => turn(page + 1)}>Next page</button>
  </div>;
}

type CaseChoice = { id: string; summary?: CommunityCase };

function ComparedRecord({ consoleCase, record }: { consoleCase: CommunityCase; record: ComparisonRecord }) {
  return <article className="research-comparison-record">
    <small>{consoleCase.title}</small>
    <a href={communityCaseLink(consoleCase.id, record.id)} className="text-button">{record.title}</a>
    <small>{[recordKinds[record.kind], record.classification || 'Community reported', record.result && repairResults[record.result],
      new Date(record.createdAt).toLocaleDateString()].filter(Boolean).join(' · ')}</small>
    <code>{[record.code, record.sequence && `PSQ ${record.sequence}`].filter(Boolean).join(' · ')}</code>
    {!!record.superseded && <span className="research-kind">Superseded</span>}
    {record.source && <a href={record.source} className="text-button" target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={14}/></a>}
  </article>;
}

function CompareCases({ cases, initial }: { cases: CommunityCase[]; initial?: ComparisonSelection }) {
  const [first, setFirst] = useState<CaseChoice>({ id: initial?.left ?? '' });
  const [second, setSecond] = useState<CaseChoice>({ id: initial?.right ?? '' });
  const [mode, setMode] = useState<ComparisonMode>(initial?.mode ?? 'all');
  const [page, setPage] = useState(0);
  const [outcome, setOutcome] = useState<{ query: string; data?: CommunityComparison; error?: string }>();
  const left = first.id;
  const right = second.id;
  const query = left && right ? `?${new URLSearchParams({ compare: left, with: right, match: mode, offset: String(page * pageSize) })}` : '';
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    void request<CommunityComparison>(query, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setOutcome({ query, data }); })
      .catch(error => { if (!controller.signal.aborted) setOutcome({ query, error: message(error) }); });
    return () => controller.abort();
  }, [query]);
  const current = outcome?.query === query ? outcome : undefined;
  const comparison = current?.data;
  function casePicker(label: string, selected: CaseChoice, oppositeId: string, change: (choice: CaseChoice) => void) {
    const summary = outcome?.data?.cases?.find(item => item.id === selected.id) ?? selected.summary ?? cases.find(item => item.id === selected.id);
    const options = summary && !cases.some(item => item.id === summary.id) ? [summary, ...cases] : cases;
    return <div className="research-case-form">
      <label>{label}
        <select value={selected.id} onChange={event => {
          const id = event.target.value;
          change({ id, summary: options.find(item => item.id === id) });
          setPage(0);
        }}>
          <option value="">Choose a case</option>
          {selected.id && !summary && <option value={selected.id}>Case from link</option>}
          {options.filter(item => item.id !== oppositeId).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      {summary && <><p>{[summary.board, summary.model, summary.status, `${summary.records} records`].filter(Boolean).join(' · ')}</p>
        <p className="community-notes">{summary.symptoms}</p></>}
    </div>;
  }
  return <>
    <div className="research-comparison-grid">
      {casePicker('First case', first, right, setFirst)}
      {casePicker('Second case', second, left, setSecond)}
    </div>
    {left && right && <section aria-label="Shared case evidence">
      <div className="research-case-form research-inline-form">
        <label>Match by<select value={mode} onChange={event => { setMode(event.target.value as ComparisonMode); setPage(0); }}>
          {Object.entries(comparisonModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <a className="button" href={communityComparisonLink(left, right, mode)}>Comparison permalink <ArrowUpRight size={15}/></a>
      </div>
      {current?.error ? <p className="research-alert" role="alert">{current.error}</p>
        : !comparison ? <p role="status">Looking for shared records…</p>
          : comparison.shared.length ? <ul className="research-dashboard-list">
            {comparison.shared.map(({ code, sequence, leftEvidence, rightEvidence }) => <li className="research-comparison-match" key={`${code}:${sequence}`}>
              <p>{code && sequence ? 'Same code and PSQ step' : code ? 'Same error code' : 'Same PSQ step'}{' '}
                <code>{[code, sequence && `PSQ ${sequence}`].filter(Boolean).join(' · ')}</code></p>
              <div className="research-comparison-grid">
                <ComparedRecord consoleCase={comparison.cases[0]} record={leftEvidence}/>
                <ComparedRecord consoleCase={comparison.cases[1]} record={rightEvidence}/>
              </div>
            </li>)}
          </ul> : <p>No matches for this comparison.</p>}
      {comparison && <PageControls page={page} more={comparison.more} turn={setPage}/>}
    </section>}
    {comparison?.bench && <BenchComparison key={`${left}:${right}`} bench={comparison.bench}
      titles={[comparison.cases[0].title, comparison.cases[1].title]}
      recordLink={(side, record) => <a href={communityCaseLink(comparison.cases[side].id, record.id)} className="text-button">{record.title || 'Measurement record'}</a>}/>}
  </>;
}
