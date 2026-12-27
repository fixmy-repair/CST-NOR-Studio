import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, ArrowUpRight, Check, ChevronLeft, CircuitBoard, ClipboardList, Database, FlaskConical, Plus, Terminal, ThumbsUp } from 'lucide-react';
import { communityCaseLink, communityComparisonLink, communityCaseStatuses, communityPageSize, comparisonModes, recordKinds, repairResults,
  type CommunityCase, type CommunityCaseDetail, type ArchivedEvidenceLink, type CommunityComparison,
  type CommunityOverview, type CommunityRecord, type ComparisonMode, type ComparisonRecord, type ComparisonSelection, type RecordKind } from '../community/contract';
import { fetchCommunity as request } from '../community/client';
import { PrototypePageHeading, PrototypePanel } from './PrototypeResearchPanels';
import ResearchDialog from './ResearchDialog';
import UartLogCaptureFields from './UartLogCaptureFields';
import { researchCollections } from '../research/prototype-public-catalog';
import BenchComparison from './BenchComparison';
import { MeasurementFields, ReportedReadings, type MeasurementDraft } from './CommunityMeasurements';
import type { CaseTemplate } from '../research/case-templates';
import PublicNewCase from './PublicNewCase';
import CommunityComments from './CommunityComments';
import { CommunityRemoveButton, CommunityReportButton } from './CommunityReportActions';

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

function CaseStatus({ status }: { status: string }) {
  const color = status === 'Resolved' ? 'green' : status === 'Testing' ? 'blue' : status === 'Unresolved' ? 'orange' : 'violet';
  return <span className={`status ${color}`}><span className="dot" aria-hidden="true"/>{status}</span>;
}

function CaseList({ entries, open }: { entries: CommunityCase[]; open: (id: string) => void }) {
  if (!entries.length) return <div className="empty"><span className="empty-icon"><ClipboardList size={25}/></span>
    <h3>No cases found</h3><p>Create a research case or change the search filters.</p></div>;
  return <div className="case-list">{entries.map(item => {
    const codes = (item.codes ?? (item.code ? [item.code] : [])).slice(0, 2);
    const sequences = (item.sequences ?? (item.sequence ? [item.sequence] : [])).slice(0, 2);
    return <button type="button" className="case-row" key={item.id} onClick={() => open(item.id)}>
    <span className="case-icon"><CircuitBoard size={23} aria-hidden="true"/></span>
    <div className="case-name"><h3>{item.title}</h3><small>{[item.board, item.model, item.edition].filter(Boolean).join(' · ') || 'Model not recorded'}</small>
      <div className="mobile-codes">{codes.map(code => <code key={code} className="codepill">{code}</code>)}</div></div>
    <div className="case-code"><small>ERROR CODE</small><div>{codes.length ? codes.map(code => <code key={code} className="codepill">{code}</code>) : '—'}</div></div>
    <div className="case-code"><small>SEQUENCE</small><div className="mono">{sequences.join(', ') || '—'}</div></div>
    <CaseStatus status={item.status || 'Open'}/>
  </button>;
  })}</div>;
}

const emptyCaseFilters = { code: '', sequence: '', board: '', status: '' };

export default function CommunityResearch({ section, caseId, recordId, openCase, showCases, creating, setCreating, toolkit, canContribute, canModerate,
  seedQuery = '', onDiagnostic, onSequence, onBoard, template, templates, initialComparison }: {
  section: 'overview' | 'cases' | 'compare';
  caseId: string;
  recordId: string;
  openCase: (id: string, recordId?: string) => void;
  showCases: () => void;
  creating: boolean;
  setCreating: (open: boolean) => void;
  toolkit: ReactNode;
  canContribute: boolean;
  canModerate: boolean;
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
  const [comparisonCases, setComparisonCases] = useState<CommunityCase[]>([]);
  const [filter, setFilter] = useState<RecordKind | 'all'>('all');
  const [draft, setDraft] = useState<RecordKind | null>(null);
  const [readings, setReadings] = useState<MeasurementDraft[]>([]);
  const [validationTarget, setValidationTarget] = useState<CommunityRecord | null>(null);
  const recordForm = useRef<HTMLFormElement>(null);
  const uartSubmission = useRef<{ key: string; id: string } | undefined>(undefined);
  const [query, setQuery] = useState(seedQuery);
  const [submittedQuery, setSubmittedQuery] = useState(seedQuery);
  const [caseFilters, setCaseFilters] = useState(emptyCaseFilters);
  const [appliedFilters, setAppliedFilters] = useState(caseFilters);
  const [page, setPage] = useState<number | null>(null);
  const [listPage, setListPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [receipt, setReceipt] = useState<{ id: string; count?: number } | null>(null);
  const selected = section === 'cases' ? caseId : '';
  const term = section === 'cases' ? submittedQuery : '';
  const lookupQuery = selected ? new URLSearchParams({ case: selected })
    : new URLSearchParams({ q: term, offset: String((section === 'overview' ? 0 : listPage) * pageSize) });
  if (section === 'overview') lookupQuery.set('view', 'overview');
  if (section === 'cases' && !selected) {
    lookupQuery.set('view', 'cases');
    for (const [key, value] of Object.entries(appliedFilters)) if (value.trim()) lookupQuery.set(key, value.trim());
  }
  if (selected && page === null && recordId) lookupQuery.set('record', recordId);
  else if (selected && page) lookupQuery.set('offset', String(page * pageSize));
  const lookup = `?${lookupQuery}`;

  useEffect(() => {
    if (section !== 'cases' || selected) return;
    const timer = setTimeout(() => {
      setListPage(0);
      setSubmittedQuery(query.trim());
      setAppliedFilters(caseFilters);
    }, 180);
    return () => clearTimeout(timer);
  }, [caseFilters, query, section, selected]);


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

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    void request<CommunityOverview>('', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setComparisonCases(data.cases); }).catch(() => {});
    return () => controller.abort();
  }, [selected]);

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
    const { socTemperatureC, ambientTemperatureC, uartBatch, ...values } = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (!values.relatedId) values.relation = '';
    setWorking(true);
    setSaveError('');
    setReceipt(null);
    try {
      const measurements = action === 'record' && draft === 'measurement' ? readings : undefined;
      const temperatures = draft === 'log' ? {
        socTemperatureC: socTemperatureC ? Number(socTemperatureC) : undefined,
        ambientTemperatureC: ambientTemperatureC ? Number(ambientTemperatureC) : undefined,
      } : undefined;
      let payload: Record<string, unknown> = { ...values, ...temperatures, action, caseId: selected, kind: draft, measurements };
      if (draft === 'log' && action === 'record' && typeof uartBatch === 'string') {
        const records = JSON.parse(uartBatch);
        if (!records.length) throw new Error('Select at least one UART record to submit.');
        const batch = { caseId: selected, records, notes: values.notes, source: values.source,
          relatedId: values.relatedId, relation: values.relation };
        const key = JSON.stringify(batch);
        if (uartSubmission.current?.key !== key) uartSubmission.current = { key, id: crypto.randomUUID() };
        payload = { action: 'uart-batch', requestId: uartSubmission.current.id, ...batch };
      }
      const result = await request<{ id: string; count?: number; status: 'pending' }>('', payload);
      uartSubmission.current = undefined;
      if (action === 'case') setCreating(false);
      else setDraft(null);
      setReceipt(result);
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
  const activeSummary = current && comparisonCases.find(item => item.id === current.case.id);
  const relatedFindings = activeSummary && researchCollections.flatMap(collection => collection.findings)
    .filter(item => item.code && activeSummary.codes?.includes(item.code));
  return <>
    {canContribute && creating && <PublicNewCase key={template?.id ?? 'new'} template={template} templates={templates} busy={working}
      error={saveError} onSubmit={event => void save(event, 'case')} onClose={() => { setSaveError(''); setCreating(false); }}/>}
    {saveError && !creating && !draft && <p className="research-alert" role="alert">{saveError}</p>}
    {receipt && <p className="card research-submission-receipt" role="status">
      {receipt.count === undefined ? 'Submitted for review.' : `${receipt.count} UART ${receipt.count === 1 ? 'record' : 'records'} submitted for review.`}
      {' '}Reference <code>{receipt.id}</code></p>}
    {error && <p className="research-alert" role="alert">{error} <button className="text-button" type="button" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
    {loading && <p className="prototype-load-status" role="status">Loading community cases…</p>}
    {section === 'overview' && <>
      <PrototypePageHeading title="Research overview" summary="Trace failures. Connect evidence. Refine the diagnosis."
        label={<><Activity size={15}/> BENCH RESEARCH</>}
        action={<span className="datebox">{new Date().toLocaleDateString(undefined,{ weekday: 'long', month: 'long', day: 'numeric' })}</span>}/>
      {overview && <div className="stats">{[
        { label: 'Research cases', value: overview.counts.cases, icon: ClipboardList, color: 'purple' },
        { label: 'Investigating', value: overview.caseStatusCounts?.investigating ?? 0, icon: FlaskConical, color: 'blue' },
        { label: 'Resolved', value: overview.caseStatusCounts?.resolved ?? 0, icon: Check, color: 'green' },
        { label: 'Evidence records', value: overview.counts.records, icon: Database, color: 'amber' },
      ].map(({ label, value, icon: Icon, color }) => <div className="stat" key={label}>
        <span className={`stat-icon ${color}`}><Icon size={21} aria-hidden="true"/></span><b>{value.toLocaleString()}</b><span>{label}</span>
      </div>)}</div>}
      <div className="dashboard-grid">
        <PrototypePanel title="Recent cases" action={<button type="button" className="btn" onClick={showCases}>View all cases</button>}>
          {overview && <CaseList entries={overview.cases.slice(0,5)} open={select}/>}
        </PrototypePanel>
        {toolkit}
      </div>
      <PrototypePanel title="Recent evidence">{overview?.recentEvidence?.map(item =>
        <button type="button" key={item.id} className="evidence-row" onClick={() => select(item.caseId, item.id)}>
          <Terminal size={19}/><div><b>{item.title}</b><small>{item.caseTitle} · {recordKinds[item.kind]}</small></div>
          <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}</time>
        </button>)}
      </PrototypePanel>
    </>}
    {!selected && section === 'cases' && <>
      <PrototypePageHeading title="Research cases" summary="Search and organize console investigations."/>
      <PrototypePanel title="Filter cases">
        <div className="filters">
          <label className="field"><span>Search all fields</span><input type="search" maxLength={120} value={query}
            placeholder="Symptoms, component, NOR…" onChange={event => setQuery(event.currentTarget.value)}/></label>
          <label className="field"><span>Error code</span><input placeholder="80810001" maxLength={10} value={caseFilters.code}
            onChange={event => setCaseFilters({ ...caseFilters, code: event.currentTarget.value })}/></label>
          <label className="field"><span>Sequence</span><input placeholder="217F" maxLength={10} value={caseFilters.sequence}
            onChange={event => setCaseFilters({ ...caseFilters, sequence: event.currentTarget.value })}/></label>
          <label className="field"><span>EDM</span><input placeholder="EDM-033" maxLength={12} value={caseFilters.board}
            onChange={event => setCaseFilters({ ...caseFilters, board: event.currentTarget.value })}/></label>
          <label className="field"><span>Status</span><select value={caseFilters.status}
            onChange={event => setCaseFilters({ ...caseFilters, status: event.currentTarget.value })}>
            <option value="">All statuses</option>{communityCaseStatuses.map(status => <option key={status}>{status}</option>)}
          </select></label>
        </div>
        <div className="line between filter-footer">
          {overview && <small role="status">{overview.matching ?? overview.counts.cases} of {overview.counts.cases} cases</small>}
          <button type="button" className="btn" onClick={() => { setQuery(''); setCaseFilters(emptyCaseFilters); }}>Clear filters</button>
        </div>
      </PrototypePanel>
      {overview && <PrototypePanel title="Case records"><CaseList entries={overview.cases} open={select}/>
        <PageControls page={listPage} more={overview.more} turn={setListPage}/></PrototypePanel>}
    </>}
    {!selected && section === 'compare' && <>
      <PrototypePageHeading title="Compare cases" summary="Identify overlapping observations without assuming identical root causes."/>
      <CompareCases cases={overview?.cases ?? []} initial={initialComparison}/>
    </>}
    {current && <>
      <div className="line"><button className="back" type="button" onClick={() => select('')}><ChevronLeft size={17}/> Cases</button></div>
      <PrototypePageHeading title={current.case.title} summary={[current.case.board,current.case.model,current.case.edition].filter(Boolean).join(' · ')}
        label={<CaseStatus status={current.case.status || 'Open'}/>} action={<div className="line wrap">
          <CommunityReportButton key={current.case.id} caseId={current.case.id} sitekey={current.reportSitekey}/>
          {canModerate && <CommunityRemoveButton key={`remove-${current.case.id}`} kind="case" id={current.case.id} onRemoved={() => {
            select('');
            setRefresh(value => value + 1);
          }}/>}
        </div>}/>
      <div className="detail-grid">
        <PrototypePanel title="Case overview">
          <h3 className="subhead">Symptoms</h3><p className="pretext">{current.case.symptoms || 'Not recorded'}</p>
          <h3 className="subhead">Board / component notes</h3><p className="pretext">{current.case.boardNotes || 'Not recorded'}</p>
          <small className="footnote">Recorded {new Date(current.case.createdAt).toLocaleString()}</small>
        </PrototypePanel>
        <PrototypePanel title="Current diagnosis" action={canContribute && <button type="button" className="btn primary"
          onClick={() => { setSaveError(''); setValidationTarget(null); setDraft('diagnosis'); }}><Plus size={15}/> Update</button>}>
          {latestDiagnosis ? <><strong>{latestDiagnosis.title}</strong><p className="pretext">{latestDiagnosis.notes}</p></>
            : <p className="muted">No diagnosis established. Add observations and hypotheses first.</p>}
          <div className="line tags">
            {current.case.code && <button type="button" className="codepill" onClick={() => onDiagnostic(current.case.code!)}>{current.case.code}</button>}
            {current.case.sequence && <button type="button" className="tag" onClick={() => onSequence(current.case.sequence!)}>Seq {current.case.sequence}</button>}
          </div>
        </PrototypePanel>
      </div>
      {canContribute && <PrototypePanel title="Add research record">
        <div className="add-grid">{addKinds.map(kind => {
          const Icon = icons[kind];
          return <button key={kind} type="button" aria-pressed={draft === kind}
            onClick={() => { setSaveError(''); setValidationTarget(null); setReadings([]); setDraft(kind); }}><span><Icon size={21}/></span>{recordKinds[kind]}<Plus size={15}/></button>;
        })}</div>
      </PrototypePanel>}
        {canContribute && draft && <ResearchDialog key={validationTarget?.id ?? draft} title={`Add ${recordKinds[draft]}`}
        busy={working} onClose={() => { setSaveError(''); setDraft(null); }}><form ref={recordForm} className="research-case-form" onSubmit={event => void save(event, 'record')}>
          {draft === 'validation' && validationTarget && <p>Testing {validationTarget.title}
            <input type="hidden" name="repairId" value={validationTarget.id}/>
          </p>}
          {draft !== 'log' && <label>Title <input name="title" required maxLength={160}/></label>}
          {draft === 'log' && <UartLogCaptureFields/>}
          <label>Observations or results <textarea name="notes" rows={4} required={draft !== 'log' && (draft !== 'measurement' || !readings.length)}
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
            {draft !== 'log' && <>
              <label>Error code <input name="code" maxLength={10} placeholder="80810001"/></label>
              <label>PSQ step <input name="sequence" maxLength={6} placeholder="2039"/></label>
            </>}
            <label>GitHub Markdown evidence <input name="source" type="url" maxLength={640} placeholder="https://github.com/owner/repo/blob/main/docs/evidence.md"/></label>
            {!!current.records.length && <><label>Related record <select name="relatedId"><option value="">None</option>
              {current.records.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
              <label>Relationship <select name="relation"><option value="supports">Supports</option><option value="contradicts">Contradicts</option></select></label></>}
          </div>
          <div className="button-row">
            <button className="button primary" type="submit" disabled={working}>Submit for review</button>
            <button className="button" type="button" disabled={working} onClick={() => setDraft(null)}>Cancel</button>
          </div>
          {saveError && <p className="alert" role="alert">{saveError}</p>}
        </form></ResearchDialog>}
      <PrototypePanel title="Research timeline">
        <div className="tabs">{(['all', ...kinds] as const).map(kind => <button key={kind} className={kind === filter ? 'selected' : ''} type="button"
          aria-pressed={kind === filter} onClick={() => setFilter(kind)}>{kind === 'all' ? 'All' : recordKinds[kind]}</button>)}</div>
        <div className="records">{current.records.filter(item => filter === 'all' || item.kind === filter).map(item => <article className="research-timeline-entry record"
          tabIndex={-1} key={item.id} id={`record-${item.id}`}>
          <span className="kind">{recordKinds[item.kind]}</span>
          {item.result && <span className="research-kind repair-result-label">{repairResults[item.result]}</span>}
          {!!item.superseded && <span className="research-kind repair-result-label">Superseded</span>}
          <h3>{item.title}</h3>
          <small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time> · {item.classification || 'Community reported'}</small>
          {(item.socTemperatureC != null || item.ambientTemperatureC != null) && <div className="line tags">
            {item.socTemperatureC != null && <span className="tag">SoC {item.socTemperatureC} °C</span>}
            {item.ambientTemperatureC != null && <span className="tag">Ambient {item.ambientTemperatureC} °C</span>}
          </div>}
          <ReportedReadings readings={item.measurements ?? []}/>
          {item.notes && <p className="community-notes">{item.notes}</p>}
          {item.verification && <p className="community-notes"><strong>Test conditions</strong><br/>{item.verification}</p>}
          <div className="button-row">
            {item.code && <button className="button" type="button" onClick={() => onDiagnostic(item.code)}><code>{item.code}</code></button>}
            {item.sequence && <button className="button" type="button" onClick={() => onSequence(item.sequence)}>PSQ <code>{item.sequence}</code></button>}
            {item.source && <a className="button" href={item.source} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
            {item.kind === 'repair' && <button className="button" type="button" disabled={working} aria-pressed={!!item.voted}
              onClick={() => void vote(item)}><ThumbsUp size={15}/>{item.voted ? 'Upvoted' : 'Upvote repair'} · {item.votes}</button>}
            {canContribute && item.kind === 'repair' && <button className="button" type="button" disabled={working}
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
        </article>)}</div>
        {!current.records.some(item => filter === 'all' || item.kind === filter) && <p>No matching records on this page.</p>}
        <PageControls page={page ?? Math.floor((current.offset ?? 0) / pageSize)} more={current.more} turn={setPage}/>
      </PrototypePanel>
      <CommunityComments key={current.case.id} caseId={current.case.id}/>
      {activeSummary && <PrototypePanel title="Similar cases">
        <RankedCases base={activeSummary} cases={comparisonCases} choose={id => { location.href = communityComparisonLink(activeSummary.id, id, 'all'); }}/>
      </PrototypePanel>}
      {!!relatedFindings?.length && <PrototypePanel title="Related ErrorManager findings">
        <div className="rank-list">{relatedFindings.map(finding => <button key={finding.title} type="button" onClick={() => {
          location.href = `/?scope=diagnostic&q=${finding.code}#research`;
        }}><div><b>{finding.title}</b><small>{finding.source}</small></div><code className="codepill">{finding.code}</code></button>)}</div>
      </PrototypePanel>}
      <div className="line wrap">
        <a className="btn" href={communityCaseLink(current.case.id)}>Case permalink <ArrowUpRight size={15}/></a>
        {current.case.evidence && <a className="btn" href={current.case.evidence} target="_blank" rel="noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
        {current.case.board && <button className="btn" type="button" onClick={() => onBoard(current.case.board)}>Look up board mappings</button>}
      </div>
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

function RankedCases({ base, cases, choose }: { base: CommunityCase; cases: CommunityCase[]; choose: (id: string) => void }) {
  const ranks = cases.filter(item => item.id !== base.id).map(item => {
    const codes = (base.codes ?? []).filter(code => item.codes?.includes(code));
    const steps = (base.sequences ?? []).filter(step => item.sequences?.includes(step));
    const board = base.board && item.board === base.board ? base.board : '';
    const score = codes.length * 5 + steps.length * 4 + (board ? 3 : 0);
    return { item, score, reasons: [...codes.map(code => `Error ${code}`), ...steps.map(step => `Sequence ${step}`), board].filter(Boolean) };
  }).filter(item => item.score > 0).sort((left,right) => right.score - left.score);
  return <>
    <div className="rank-list">{ranks.map(({item, score, reasons}) => <button key={item.id} type="button" onClick={() => choose(item.id)}>
      <div><b>{item.title}</b><small>{reasons.join(' · ')}</small></div><span className="tag">{score} match points</span>
    </button>)}</div>
    {!ranks.length && <p className="muted">No overlapping recorded error codes, sequences, or board revisions yet.</p>}
  </>;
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
  const reference = cases.find(item => item.id === left) ?? comparison?.cases[0];
  function casePicker(label: string, placeholder: string, selected: CaseChoice, oppositeId: string, change: (choice: CaseChoice) => void) {
    const summary = selected.summary ?? comparison?.cases.find(item => item.id === selected.id) ?? cases.find(item => item.id === selected.id);
    const options = summary && !cases.some(item => item.id === summary.id) ? [summary, ...cases] : cases;
    return <label className="field"><span>{label}</span><select value={selected.id} onChange={event => {
      const id = event.currentTarget.value;
      change({ id, summary: options.find(item => item.id === id) });
      setPage(0);
    }}>
      <option value="">{placeholder}</option>
      {selected.id && !summary && <option value={selected.id}>Case from link</option>}
      {options.filter(item => item.id !== oppositeId).map(item => <option key={item.id} value={item.id}>
        {[item.board,item.title].filter(Boolean).join(' · ')}
      </option>)}
    </select></label>;
  }

  const fields = [
    ['EDM', (item: CommunityCase) => item.board],
    ['Model', (item: CommunityCase) => item.model],
    ['Status', (item: CommunityCase) => item.status],
    ['Symptoms', (item: CommunityCase) => item.symptoms],
    ['Error codes', (item: CommunityCase) => item.codes?.join(', ')],
    ['Sequences', (item: CommunityCase) => item.sequences?.join(', ')],
  ] as const;

  return <>
    <PrototypePanel title="Select cases"><div className="form-grid">
      {casePicker('Reference case','Choose a case',first,'',choice => { setFirst(choice); setSecond({ id: '' }); })}
      {casePicker('Comparison case','Choose another case',second,left,setSecond)}
    </div></PrototypePanel>
    {reference && <PrototypePanel title="Ranked similar cases">
      <RankedCases cases={cases} base={reference} choose={id => { setSecond({ id }); setPage(0); }}/>
      <p className="footnote">Shared error codes add 5 points each, sequence steps add 4, and the same board revision adds 3.</p>
    </PrototypePanel>}
    {comparison && <PrototypePanel title="Field-by-field comparison">
      <div className="table-scroll"><table><thead><tr><th scope="col">Field</th>{comparison.cases.map(item =>
        <th scope="col" key={item.id}>{item.title}</th>)}</tr></thead><tbody>{fields.map(([label, value]) => {
          const values = comparison.cases.map(value);
          const shared = values[0] && values[0] === values[1];
          return <tr key={label}><th scope="row">{label}</th>{values.map((item,index) => <td className={shared ? 'matched' : undefined}
            key={comparison.cases[index].id}>{item || '—'}</td>)}</tr>;
        })}</tbody></table></div>
    </PrototypePanel>}
    {left && right && <PrototypePanel title="Shared case evidence">
      <div className="research-case-form research-inline-form">
        <label>Match by<select value={mode} onChange={event => { setMode(event.target.value as ComparisonMode); setPage(0); }}>
          {Object.entries(comparisonModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <a className="btn" href={communityComparisonLink(left, right, mode)}>Comparison permalink <ArrowUpRight size={15}/></a>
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
    </PrototypePanel>}
    {comparison?.bench && <BenchComparison key={`${left}:${right}`} bench={comparison.bench}
      titles={[comparison.cases[0].title, comparison.cases[1].title]}
      recordLink={(side, record) => <a href={communityCaseLink(comparison.cases[side].id, record.id)} className="text-button">{record.title || 'Measurement record'}</a>}/>}
  </>;
}
