import { Archive, Check, CircuitBoard, ClipboardList, Database, FlaskConical, GitCompare, Layers, LayoutDashboard, Plus, Terminal } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import ResearchCaseForm, { type CaseAction, type CaseFormFields } from './ResearchCaseForm';
import { ResearchArtifactDetails, ResearchArtifactForm, type ArtifactEvidence } from './ResearchArtifact';
import type { ArtifactMetadata } from '../research/artifact';
import { downloadSharedArtifact, uploadSharedArtifact } from '../research/shared-artifact';
import { builtInCaseTemplates, type CaseTemplate, type TemplateChoice } from '../research/case-templates';
import { ResearchTemplates, ResearchTemplateForm, type TemplateAction } from './ResearchTemplates';
import ResearchSearchResults, { type ResearchResults } from './ResearchSearchResults';
import { maxResearchQueryLength, parseResearchSearch, researchScopes, type ResearchScope, type ResearchSearch } from '../research/search-contract';
import ResearchCaptureDetails from './ResearchCaptureDetails';
import ResearchCaseArchive from './ResearchCaseArchive';
import type { DiagnosticCapture, DiagnosticDraft } from '../research/diagnostic-capture';
import ResearchSyncPanel from './ResearchSyncPanel';
import ResearchDiagnosticEvidence from './ResearchDiagnosticEvidence';
import type { BoardEvidence, ErrorEvidenceContext } from '../research/error-evidence';
import ResearchNavigation, { ResearchStats, type ResearchShellActions } from './ResearchNavigation';
import { relationshipLabels, type EvidenceRelationship } from '../research/evidence-relationships';

const researchSections = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, title: 'Research overview' },
  { id: 'cases', label: 'Cases', icon: ClipboardList, title: 'Research cases' },
  { id: 'compare', label: 'Compare', icon: GitCompare, title: 'Compare cases' },
  { id: 'error', label: 'ErrorManager', icon: Terminal, title: 'ErrorManager & NOR findings' },
  { id: 'evidence', label: 'Evidence', icon: Database, title: 'Evidence library' },
  { id: 'components', label: 'Components', icon: CircuitBoard, title: 'Component registry' },
  { id: 'templates', label: 'Templates', icon: Layers, title: 'Case templates' },
  { id: 'archive', label: 'Backups', icon: Archive, title: 'Case archive' },
] as const;

type ResearchSection = (typeof researchSections)[number]['id'];

type CaseSummary = { id: string; kind: 'case' | 'reference'; title: string; edm: string; status: string; entries: number;
  symptoms: string; codes: string[]; steps: string[] };
type EvidenceSummary = { id: string; caseId: string; caseTitle: string; kind: string; title: string; at: string; code: string; sequence: string };
type Evidence = { id: string; at: string; title: string; kind: string; notes: string; code: string; sequence: string; raw: string;
  artifact?: ArtifactMetadata; capture?: DiagnosticCapture;
  evidenceRelationships?: EvidenceRelationship[];
  classification?: string; supersedes?: string; firmware?: string; power?: string; upcause?: string; devPm?: string;
  apu?: string; ambient?: string; component?: string; location?: string; outcome?: string };
type CaseDetail = Omit<CaseSummary, 'entries' | 'codes' | 'steps' | 'symptoms'> & { symptoms?: string; model?: string; edition?: string; boardNotes?: string;
  entries: Evidence[]; snapshot: string; history: { snapshot: string; at: string; title: string; status: string; entries: number }[] };
type CaseEditor = { action: CaseAction; caseId: string | null; expectedSnapshot: string | null; fields: CaseFormFields;
  artifactForm: boolean; templateKey?: string; capture?: DiagnosticCapture };
type TemplateEditor = { action: TemplateAction; templateId: string | null; expectedSnapshot: string | null; fields: CaseFormFields };
type Callback = { firmwareSha256: string; version: string; step: string; runtimeAddress: string };
type Producer = { module?: string; producerAddress?: string; emitterAddress?: string; source?: string; sameImagePath?: { build?: string; source?: string } };
type FirmwarePolicy = {
  name: string;
  policyWord: string;
  workerResponse: { action: string; requestArgument: number | null; suppressIfMode: number | null };
};
type ErrorDefinition = { code: string; mask: string; description: string; registrySource: string; psqCallbacks: Callback[];
  producerLinks?: Producer[]; firmwareScope?: FirmwarePolicy[]; unknowns?: string[] };
const workerActions: Record<string, string> = {
  recordOnly: 'Record only',
  waitThenRequest: 'Wait then request',
  priorityRequest: 'Priority request',
  modeDependentRequest: 'Mode-dependent request',
};
type Diagnostic = ErrorEvidenceContext & {
  code: string;
  definitions: ErrorDefinition[];
  boardEvidence: BoardEvidence[];
  replays: Record<string, {
    title?: string; evidence: string; testPath?: string; confidence?: string;
    firmwareVersions: string[]; firmwareImages?: { name: string; sha256: string; version: string }[];
    facts?: { label: string; value: string }[]; limitations?: string[]; psqSteps?: string[];
  }>;
};
type Workspace = {
  canEdit?: boolean;
  canShareArtifacts?: boolean;
  caseSnapshot: string | null;
  researchSnapshot: string | null;
  counts: Record<string, number>;
  researchCounts: Record<string, number>;
  sources: Record<string, { sha256: string; lastCommit: string | null; matchesCommit: boolean }>;
  lastImportAt: string | null;
  lastResearchSyncAt: string | null;
  cases: CaseSummary[];
  recentEvidence: EvidenceSummary[];
  case: CaseDetail | null;
  comparison: { case: { id: string; title: string; edm: string; model: string; status: string; symptoms: string };
    entries: number; codes: string[]; steps: string[] } | null;
  components: { id: string; name: string; edm?: string; location?: string; nets?: string; notes?: string }[];
  templates: { id: string; name?: unknown; title?: unknown; symptoms?: unknown; boardNotes?: unknown }[];
  diagnostic: Diagnostic | null;
  search: ResearchResults | null;
};

export default function ResearchWorkspace({ initialCode, initialField, accessKey, setAccessKey, onOpenNor, captureDraft, onClearCapture, hosted = false, tools, back }: ResearchShellActions & {
  initialCode: string;
  initialField?: string;
  accessKey: string;
  setAccessKey: (key: string) => void;
  onOpenNor: (file: File) => void;
  captureDraft: DiagnosticDraft | null;
  onClearCapture: () => void;
  hosted?: boolean;
}) {
  const [section, setSection] = useState<ResearchSection>(initialCode || initialField ? 'error' : 'overview');
  const [searchText, setSearchText] = useState(initialField || initialCode);
  const [searchScope, setSearchScope] = useState<ResearchScope>(initialField ? 'nor_field' : 'all');
  const [query, setQuery] = useState<ResearchSearch | undefined>(() => initialField ? { text: initialField, scope: 'nor_field' }
    : initialCode ? { text: initialCode, scope: 'all' } : undefined);
  const [diagnosticCode, setDiagnosticCode] = useState('');
  const [returnDiagnosticCode, setReturnDiagnosticCode] = useState('');
  const [caseId, setCaseId] = useState('');
  const [captureCaseId, setCaptureCaseId] = useState<string | null>(null);
  const [entryId, setEntryId] = useState('');
  const [compareId, setCompareId] = useState('');
  const [caseFilter, setCaseFilter] = useState({ text: '', board: '', status: '', code: '', step: '' });
  const [evidenceFilter, setEvidenceFilter] = useState({ code: '', step: '' });
  const [componentFilter, setComponentFilter] = useState('');
  const [componentId, setComponentId] = useState('');
  const [viewSnapshot, setViewSnapshot] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<CaseEditor | TemplateEditor | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reviewSync, setReviewSync] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const casePanel = useRef<HTMLElement>(null);
  const observationPanel = useRef<HTMLDetailsElement>(null);
  const componentRow = useRef<HTMLTableRowElement>(null);
  const diagnosticPanel = useRef<HTMLElement>(null);
  const resultsPanel = useRef<HTMLDivElement>(null);
  const scrollToResults = useRef(false);
  const newCasePanel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hosted && !accessKey) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query) {
      params.set('q', query.text);
      params.set('scope', query.scope);
    }
    if (diagnosticCode) params.set('code', diagnosticCode);
    if (caseId) params.set('case', caseId);
    if (caseId && viewSnapshot) params.set('snapshot', viewSnapshot);
    if (caseId && compareId) params.set('compare', compareId);
    setLoading(true);
    setError('');
    fetch(`/__cst/research?${params}`, { cache: 'no-store', signal: controller.signal,
      headers: hosted ? undefined : { Authorization: `Bearer ${accessKey}` } })
      .then(async response => {
        const data = await response.json();
        if (response.status === 401 && !controller.signal.aborted) {
          setWorkspace(null);
          setAccessKey('');
          setLoading(false);
          setError('The local research access key was rejected.');
          return;
        }
        if (!response.ok) throw new Error(data.error ?? 'The private research database could not be opened.');
        if (!controller.signal.aborted) setWorkspace(data);
      })
      .catch(failure => { if (!controller.signal.aborted) setError(String(failure.message)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accessKey, hosted, setAccessKey, query, diagnosticCode, caseId, viewSnapshot, compareId, refresh]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const requested = searchText.trim() ? parseResearchSearch(searchText, searchScope) : undefined;
      setError('');
      setDiagnosticCode('');
      setReturnDiagnosticCode('');
      setQuery(requested);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Enter a valid research query.');
    }
  }

  const activeCase = workspace?.case?.id === caseId ? workspace.case : null;
  const candidate = workspace?.diagnostic;
  const diagnostic = candidate && (diagnosticCode || query?.scope === 'error' || candidate.definitions.length ||
    candidate.caseObservations.length || candidate.referenceObservations.length || candidate.boardEvidence.length || Object.keys(candidate.replays).length) ? candidate : null;
  const results = query && workspace?.search?.text === query.text && workspace.search.scope === query.scope ? workspace.search : null;
  const caseTitles = new Map(workspace?.cases.map(item => [item.id, item.title]));
  const captureCases = captureDraft ? workspace?.cases.filter(item => item.kind === 'case') ?? [] : [];
  const captureTarget = captureCaseId === null ? captureCases.find(item => item.id === caseId)?.id ?? ''
    : captureCases.find(item => item.id === captureCaseId)?.id ?? '';
  const knownCases = workspace?.cases ?? [];
  const consoleCases = knownCases.filter(item => item.kind === 'case');
  const boards = [...new Set(knownCases.map(item => item.edm).filter(Boolean))].sort();
  const statuses = [...new Set(knownCases.map(item => item.status).filter(Boolean))].sort();
  const normalize = (value: string) => value.trim().replace(/^0x/i, '').toUpperCase();
  const filteredCases = knownCases.filter(item =>
    (!caseFilter.board || item.edm === caseFilter.board) &&
    (!caseFilter.status || item.status === caseFilter.status) &&
    (!caseFilter.code.trim() || item.codes.includes(normalize(caseFilter.code))) &&
    (!caseFilter.step.trim() || item.steps.includes(normalize(caseFilter.step))) &&
    [item.title, item.edm, item.status, item.symptoms].some(value => value.toLocaleLowerCase().includes(caseFilter.text.trim().toLocaleLowerCase())));
  const recentEvidence = (workspace?.recentEvidence ?? []).filter(item =>
    (!evidenceFilter.code.trim() || normalize(item.code) === normalize(evidenceFilter.code)) &&
    (!evidenceFilter.step.trim() || normalize(item.sequence) === normalize(evidenceFilter.step)));
  const components = workspace?.components.filter(item => [item.name, item.edm, item.location, item.nets]
    .some(value => value?.toLocaleLowerCase().includes(componentFilter.trim().toLocaleLowerCase()))) ?? [];
  const caseEntries = activeCase?.entries ?? [];
  const superseded = new Set(caseEntries.map(entry => entry.supersedes).filter(Boolean));
  const caseEntryTitles = new Map(caseEntries.map(entry => [entry.id, entry.title || entry.kind]));
  const evidenceLinks = new Map<string, { entryId: string; label: string }[]>();
  for (const entry of caseEntries) {
    for (const link of entry.evidenceRelationships ?? []) {
      const labels = relationshipLabels[link.relation];
      evidenceLinks.set(entry.id, [...(evidenceLinks.get(entry.id) ?? []), { entryId: link.entryId, label: labels.outgoing }]);
      evidenceLinks.set(link.entryId, [...(evidenceLinks.get(link.entryId) ?? []), { entryId: entry.id, label: labels.incoming }]);
    }
  }
  const currentCase = !!activeCase && activeCase.snapshot === workspace?.caseSnapshot;
  const canEdit = !hosted || workspace?.canEdit === true;
  const canShareArtifacts = hosted && workspace?.canShareArtifacts === true;
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  const choices: TemplateChoice[] = [
    ...builtInCaseTemplates.map(template => ({ key: `builtin:${template.id}`, template, saved: false })),
    ...(workspace?.templates ?? []).map(record => ({ key: `saved:${record.id}`, saved: true, template: {
      id: record.id, name: text(record.name) || text(record.title) || record.id,
      symptoms: text(record.symptoms), boardNotes: text(record.boardNotes),
    } })),
  ];
  const caseEditor = editor && 'caseId' in editor ? editor : null;
  const templateEditor = editor && 'templateId' in editor ? editor : null;
  useEffect(() => { if (activeCase && section === 'cases') casePanel.current?.scrollIntoView({ block: 'start' }); }, [activeCase?.id, section]);
  useEffect(() => {
    if (observationPanel.current) {
      observationPanel.current.open = true;
      observationPanel.current.scrollIntoView({ block: 'start' });
      observationPanel.current.querySelector('summary')?.focus({ preventScroll: true });
    }
  }, [activeCase?.id, activeCase?.snapshot, entryId, section]);
  useEffect(() => { if (componentId && section === 'components') componentRow.current?.focus(); }, [componentId, section]);
  useEffect(() => { if (diagnosticCode && diagnostic?.code === diagnosticCode) diagnosticPanel.current?.scrollIntoView({ block: 'start' }); }, [diagnostic?.code, diagnosticCode]);
  useEffect(() => {
    if (results && scrollToResults.current) {
      scrollToResults.current = false;
      resultsPanel.current?.scrollIntoView({ block: 'start' });
    }
  }, [results]);

  function selectSection(next: ResearchSection) {
    if (next === section) return;
    setSection(next);
    if (next === 'compare') {
      if (activeCase?.kind !== 'case') setCaseId('');
      setViewSnapshot('');
      setCompareId('');
    }
    if (next === 'error' || next === 'evidence') {
      setSearchText('');
      setQuery(undefined);
      setSearchScope(next === 'evidence' ? 'entry' : 'all');
      setDiagnosticCode('');
      setReturnDiagnosticCode('');
      setEvidenceFilter({ code: '', step: '' });
    }
  }

  function browse(text: string, scope: ResearchScope) {
    setSection(scope === 'entry' ? 'evidence' : 'error');
    scrollToResults.current = true;
    if (diagnostic) setReturnDiagnosticCode(diagnostic.code);
    setSearchText(text);
    setSearchScope(scope);
    setQuery({ text, scope });
    setDiagnosticCode('');
  }

  function returnToDiagnostic() {
    setSection('error');
    setQuery(undefined);
    setSearchText(returnDiagnosticCode);
    setSearchScope('error');
    setDiagnosticCode(returnDiagnosticCode);
    setReturnDiagnosticCode('');
  }
  useEffect(() => { if (caseEditor?.action === 'create_case') newCasePanel.current?.scrollIntoView({ block: 'start' }); }, [caseEditor?.action]);

  function openCase(id: string, snapshot = '', observation = '') {
    if (id === caseId && snapshot === viewSnapshot && observation === entryId && observationPanel.current) {
      observationPanel.current.open = true;
      observationPanel.current.querySelector('summary')?.focus();
    }
    setSection('cases');
    setEditor(null);
    setSaveError('');
    setCaseId(id);
    setEntryId(observation);
    setViewSnapshot(snapshot);
    setCompareId('');
  }

  function openComponent(id: string) {
    setSection('components');
    setComponentFilter('');
    if (id === componentId) componentRow.current?.focus();
    else setComponentId(id);
  }

  function beginEdit(action: CaseAction, artifactForm = false, choice?: TemplateChoice) {
    if (!workspace || loading || saving) return;
    setSection('cases');
    const selected = action === 'create_case' ? null : activeCase;
    const fields: CaseFormFields = action === 'update_case' && selected ? {
      title: selected.title, model: selected.model ?? '', edm: selected.edm ?? '', edition: selected.edition ?? '',
      status: selected.status, symptoms: selected.symptoms ?? '', boardNotes: selected.boardNotes ?? '',
    } : choice ? { symptoms: choice.template.symptoms, boardNotes: choice.template.boardNotes, status: 'Investigating' } : {};
    setSaveError('');
    setEditor({ action, fields, caseId: selected?.id ?? null, expectedSnapshot: workspace.caseSnapshot, artifactForm, templateKey: choice?.key });
  }

  function beginTemplateEdit(template?: CaseTemplate) {
    if (!workspace || loading || saving) return;
    setSaveError('');
    setEditor({ action: template ? 'update_template' : 'create_template', templateId: template?.id ?? null,
      expectedSnapshot: workspace.caseSnapshot,
      fields: template ? { name: template.name, symptoms: template.symptoms, boardNotes: template.boardNotes } : {} });
  }

  function beginCapture() {
    if (!captureDraft || !captureTarget || !workspace || !canEdit || loading || saving || editor) return;
    openCase(captureTarget);
    setEditor({ action: 'add_evidence', fields: captureDraft.fields, caseId: captureTarget,
      expectedSnapshot: workspace.caseSnapshot, artifactForm: false, capture: captureDraft.capture });
  }

  async function saveWorkspace(fields: CaseFormFields | ArtifactEvidence, relationships?: EvidenceRelationship[]) {
    if (!editor || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const target = 'caseId' in editor ? { caseId: editor.caseId } : { templateId: editor.templateId };
      const capture = 'capture' in editor ? editor.capture : undefined;
      const evidence = { ...fields, ...(capture ? { capture } : {}), ...(relationships ? { evidenceRelationships: relationships } : {}) };
      const response = await fetch('/__cst/research', {
        method: 'POST', cache: 'no-store', headers: hosted ? { 'Content-Type': 'application/json' }
          : { Authorization: `Bearer ${accessKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: editor.action, ...target, expectedSnapshot: editor.expectedSnapshot, fields: evidence }),
      });
      const result = await response.json();
      if (response.status === 409) setRefresh(value => value + 1);
      if (!response.ok) throw new Error(result.error ?? 'The research change could not be saved.');
      setLoading(true);
      if ('caseId' in target) openCase(result.caseId, '', result.entryId ?? '');
      else setEditor(null);
      if (capture) onClearCapture();
      setRefresh(value => value + 1);
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : 'The research change could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function shareArtifact(file: File, artifact: ArtifactMetadata) {
    if (!caseEditor?.caseId || !caseEditor.expectedSnapshot) throw new Error('Select a current console case to share this file.');
    const response = await uploadSharedArtifact(caseEditor.caseId, caseEditor.expectedSnapshot, artifact, file);
    if (response.status === 409) setRefresh(value => value + 1);
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(result?.error ?? 'The shared file could not be uploaded.');
    }
  }

  const reviewSnapshot = () => {
    if (editor && workspace) setEditor({ ...editor, expectedSnapshot: workspace.caseSnapshot });
    setSaveError('');
  };
  const staleDraft = editor?.expectedSnapshot !== workspace?.caseSnapshot;
  const caseForm = caseEditor && <>
    {caseEditor.artifactForm ? <ResearchArtifactForm prior={activeCase?.entries.filter(entry => entry.artifact) ?? []}
      saving={saving} stale={staleDraft} onReview={reviewSnapshot} onCancel={() => setEditor(null)} onSave={saveWorkspace}
      onShare={canShareArtifacts && canEdit ? shareArtifact : undefined}/>
      : <ResearchCaseForm action={caseEditor.action} initial={caseEditor.fields} saving={saving} stale={staleDraft}
        choices={choices} initialTemplate={caseEditor.templateKey} captured={!!caseEditor.capture}
        priorEntries={caseEntries.map(entry => ({ id: entry.id, title: entry.title || entry.kind, superseded: superseded.has(entry.id) }))}
        onReview={reviewSnapshot} onCancel={() => setEditor(null)} onSave={saveWorkspace}/>}
    {saveError && <p role="alert" className="notice danger-notice">{saveError}</p>}
  </>;
  if (!hosted && !accessKey) return <section className="card research-workspace research-local-open">
    {tools && <button className="button research-fit" type="button" onClick={tools[0].open}>Open NOR Editor</button>}
    <div className="card-head"><h2>Open local research</h2></div>
    <form className="typed-editor" onSubmit={event => {
      event.preventDefault();
      setAccessKey(keyDraft.trim());
      setKeyDraft('');
    }}>
      <label>Access key <input type="password" required autoComplete="off" value={keyDraft} onChange={event => setKeyDraft(event.target.value)}/></label>
      <button className="button primary" type="submit">Open workspace</button>
    </form>
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
  </section>;
  const busy = loading || saving || restoring || !!editor;
  const sections = canEdit ? researchSections : researchSections.filter(item => item.id !== 'archive');
  const counts = [
    { label: 'Research cases', icon: ClipboardList, value: consoleCases.length },
    { label: 'Investigating', icon: FlaskConical, value: consoleCases.filter(item => ['Investigating', 'Testing'].includes(item.status)).length },
    { label: 'Resolved', icon: Check, value: consoleCases.filter(item => item.status === 'Resolved').length },
    { label: 'Evidence records', icon: Database, value: consoleCases.reduce((total, item) => total + item.entries, 0) },
  ];
  function evidenceList(records: EvidenceSummary[]) {
    return <ul className="research-dashboard-list">{records.map(item => <li key={item.id}>
      <button type="button" className="research-dashboard-link" disabled={busy} onClick={() => openCase(item.caseId, '', item.id)}>
        {item.title || item.kind}<small>{[item.caseTitle, item.code, item.sequence ? `PSQ ${item.sequence}` : '', item.at.slice(0, 10)].filter(Boolean).join(' · ')}</small>
      </button>
    </li>)}</ul>;
  }
  return <div className="research-workspace">
    <ResearchNavigation sections={sections} current={section} onChange={selectSection} disabled={!!editor || saving || restoring}
      tools={tools} back={back} title={researchSections.find(item => item.id === section)!.title}
      connection={workspace ? 'Database connected' : undefined}
      action={workspace && canEdit && <button className="button primary" type="button" disabled={busy}
        onClick={() => beginEdit('create_case')}><Plus size={17}/> New case</button>}
      footer={hosted ? <a href="/cdn-cgi/access/logout">Sign out</a> :
        <button className="research-nav-link" type="button" disabled={saving || !!editor || restoring} onClick={() => {
          setWorkspace(null);
          setLoading(false);
          onClearCapture();
          setAccessKey('');
        }}>Lock workspace</button>}>
    {loading && <p className="muted" role="status">Loading research…</p>}
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
    {workspace && section === 'overview' && <>
      <ResearchStats items={counts}/>
      <div className="research-dashboard-grid">
        <section className="card">
          <div className="card-head"><h3>Recent cases</h3><button type="button" className="text-button" onClick={() => selectSection('cases')}>All cases</button></div>
          {consoleCases.length ? <ul className="research-dashboard-list">{consoleCases.slice(0, 5).map(item => <li key={item.id}>
            <button className="research-dashboard-link" type="button" onClick={() => openCase(item.id)} disabled={busy}>
              {item.title}<small>{[item.edm, item.status].filter(Boolean).join(' · ')}</small>
            </button>
          </li>)}</ul> : <p>No console cases yet.</p>}
        </section>
        <section className="card">
          <h3>Research toolkit</h3>
          <ul className="research-dashboard-list">{sections.slice(2).map(({ id, label }) => <li key={id}>
            <button className="research-dashboard-link" type="button" onClick={() => selectSection(id)}>{label}</button>
          </li>)}</ul>
        </section>
      </div>
      <section className="card">
        <div className="card-head"><h3>Recent evidence</h3><button type="button" className="text-button" onClick={() => selectSection('evidence')}>Evidence library</button></div>
        {workspace.recentEvidence.length ? evidenceList(workspace.recentEvidence.slice(0, 5)) : <p>No evidence has been recorded yet.</p>}
      </section>
      <section className="card">
        <details className="research-sync-disclosure" onToggle={event => { if (event.target === event.currentTarget) setReviewSync(event.currentTarget.open); }}>
          <summary>Research synchronization</summary>
          {reviewSync && (canEdit ? <ResearchSyncPanel hosted={hosted} accessKey={accessKey}
            onOpenCase={(id, observation) => openCase(id, '', observation)}/> : <dl>
            <dt>Case snapshot activated</dt><dd>{workspace.lastImportAt ?? '—'}</dd>
            <dt>Research snapshot activated</dt><dd>{workspace.lastResearchSyncAt ?? '—'}</dd>
            <dt>Research snapshot</dt><dd><code>{workspace.researchSnapshot ?? '—'}</code></dd>
          </dl>)}
        </details>
      </section>
    </>}
    {(section === 'error' || section === 'evidence') && <section className="card">
      <h3>{section === 'error' ? 'Find a code or research topic' : 'Search evidence'}</h3>
      <form className="typed-editor research-lookup-form" onSubmit={search}>
        <label>Search term <input value={searchText} onChange={event => setSearchText(event.target.value)} maxLength={maxResearchQueryLength}
          placeholder={section === 'error' ? 'Error code, PSQ step, or NOR field' : 'Symptom, code, PSQ step, or observation'} autoComplete="off" spellCheck={false}/></label>
        <label>Category <select value={searchScope} onChange={event => setSearchScope(event.target.value as ResearchScope)}>
          {Object.entries(researchScopes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <button className="button primary" type="submit">Search research</button>
      </form>
      {section === 'error' && !query && !diagnosticCode && <div className="button-row">
        <button className="button" type="button" onClick={() => setSearchScope('error')}>ErrorManager and EMC</button>
        <button className="button" type="button" onClick={() => setSearchScope('nor_field')}>NOR and NVS</button>
        <button className="button" type="button" onClick={() => setSearchScope('psq')}>PSQ callbacks</button>
      </div>}
    </section>}
    {workspace && section === 'evidence' && !query && <section className="card">
      <h3>Recent evidence</h3>
      <div className="research-form-grid">
        <label className="research-filter">Error code<input value={evidenceFilter.code} onChange={event => setEvidenceFilter({ ...evidenceFilter, code: event.target.value })}/></label>
        <label className="research-filter">PSQ step<input value={evidenceFilter.step} onChange={event => setEvidenceFilter({ ...evidenceFilter, step: event.target.value })}/></label>
      </div>
      {recentEvidence.length ? evidenceList(recentEvidence) : <p>No matching recent evidence.</p>}
    </section>}
    {captureDraft && workspace && !caseEditor?.capture && <section className="card">
      <h2>Diagnostic capture</h2>
      <p>{captureDraft.fields.title}</p>
      <ResearchCaptureDetails capture={captureDraft.capture}/>
      {canEdit && <label className="research-filter">Destination case<select value={captureTarget} onChange={event => setCaptureCaseId(event.target.value)}>
        <option value="">Select a console case</option>
        {captureCases.map(item => <option key={item.id} value={item.id}>{item.title}{item.edm ? ` · ${item.edm}` : ''}</option>)}
      </select></label>}
      {canEdit && !captureCases.length && <p>Create a console case to save this capture.</p>}
      {!canEdit && <p>Research editor access is required to save this capture.</p>}
      <div className="button-row">
        {canEdit && <button type="button" className="button primary" disabled={!captureTarget || loading || saving || !!editor} onClick={beginCapture}>Review evidence</button>}
        <button type="button" className="button" disabled={saving} onClick={onClearCapture}>Discard capture</button>
      </div>
    </section>}
    {section === 'error' && diagnostic && <section className="card" ref={diagnosticPanel}>
      <h2>Error <code>{diagnostic.code}</code></h2>
      {!diagnostic.definitions.length && <p>No matching EMC definition.</p>}
      {diagnostic.definitions.map(definition => <details key={`${definition.code}/${definition.mask}`} open>
        <summary>{definition.description}</summary>
        <p>Registry match <code>{definition.code}/{definition.mask}</code></p>
        <p className="muted">{definition.registrySource}</p>
        {!!definition.firmwareScope?.length && <details>
          <summary>EMC worker policy by firmware</summary>
          <div className="table-wrap"><table>
            <thead><tr><th>EMC build</th><th>Policy word</th><th>Configured response</th></tr></thead>
            <tbody>{definition.firmwareScope.map((scope, index) => <tr key={`${scope.name}:${index}`}>
              <td>{scope.name}</td><td><code>{scope.policyWord}</code></td>
              <td>{workerActions[scope.workerResponse.action] ?? scope.workerResponse.action}
                {scope.workerResponse.requestArgument != null && <> · Argument {scope.workerResponse.requestArgument}</>}
                {scope.workerResponse.suppressIfMode != null && <> · Suppressed in mode {scope.workerResponse.suppressIfMode}</>}
              </td>
            </tr>)}</tbody>
          </table></div>
        </details>}
        {!!definition.producerLinks?.length && <details>
          <summary>Originating functions and evidence</summary>
          <ul>{definition.producerLinks.map((producer, index) => <li key={index}>
            {[producer.module, producer.sameImagePath?.build].filter(Boolean).join(' · ')}
            {producer.producerAddress && <> · Producer <code>{producer.producerAddress}</code></>}
            {producer.emitterAddress && <> · Emitter <code>{producer.emitterAddress}</code></>}
            {(producer.sameImagePath?.source || producer.source) && <p className="muted">{producer.sameImagePath?.source ?? producer.source}</p>}
          </li>)}</ul>
        </details>}
        {definition.psqCallbacks.length > 0 && <details>
          <summary>{definition.psqCallbacks.length} firmware-scoped PSQ callbacks</summary>
          <div className="table-wrap"><table><thead><tr><th>EMC</th><th>PSQ step</th><th>Runtime address</th></tr></thead>
            <tbody>{definition.psqCallbacks.map(callback => <tr key={`${callback.firmwareSha256}:${callback.step}`}>
              <td><button type="button" className="button" title={callback.firmwareSha256} disabled={loading || saving || !!editor}
                onClick={() => browse(callback.firmwareSha256, 'firmware')}>{callback.version}</button></td>
              <td><button type="button" className="button" disabled={loading || saving || !!editor}
                onClick={() => browse(`${callback.firmwareSha256}:${callback.step}`, 'psq')}><code>{callback.step}</code></button></td>
              <td><code>0x{callback.runtimeAddress}</code></td>
            </tr>)}</tbody>
          </table></div>
        </details>}
        {!!definition.unknowns?.length && <details>
          <summary>Unresolved findings</summary>
          <ul>{definition.unknowns.map((question, index) => <li key={index}>{question}</li>)}</ul>
        </details>}
      </details>)}
      {Object.entries(diagnostic.replays).map(([key, replay]) => <details key={key}>
        <summary>{replay.title || 'Power-status and flash controller replay'}</summary>
        {replay.confidence && <p>{replay.confidence}</p>}
        <p>EMC {replay.firmwareVersions.join(', ')}</p>
        {!!replay.facts?.length && <dl className="detail-grid">
          {replay.facts.map(fact => <Fragment key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></Fragment>)}
        </dl>}
        {!!replay.limitations?.length && <ul>{replay.limitations.map(item => <li key={item}>{item}</li>)}</ul>}
        {!!replay.psqSteps?.length && <div className="button-row">{replay.psqSteps.map(step =>
          <button className="button" type="button" key={step} disabled={busy} onClick={() => browse(step, 'psq')}>PSQ <code>{step}</code></button>)}</div>}
        {!!replay.firmwareImages?.length && <details>
          <summary>Inspected firmware images</summary>
          <ul>{replay.firmwareImages.map(image => <li key={`${image.name}:${image.sha256}`}>
            <button className="text-button" type="button" title={image.sha256} disabled={busy}
              onClick={() => browse(image.sha256, 'firmware')}>{image.name} · {image.version}</button>
          </li>)}</ul>
        </details>}
        <p className="muted">{replay.evidence}{replay.testPath && <><br/>{replay.testPath}</>}</p>
      </details>)}
      {!!diagnostic.boardEvidence.length && <details>
        <summary>Board mappings ({diagnostic.boardEvidence.length})</summary>
        <ul>{diagnostic.boardEvidence.map(mapping => <li key={mapping.id}>
          <button className="button" type="button" disabled={loading || saving || !!editor}
            onClick={() => browse(mapping.id, 'hardware')}>{mapping.board} · {mapping.reference} · {mapping.category}</button>
          {mapping.errorLinks.map(link => <p className="muted" key={`${link.code}/${link.mask}`}>
            {link.basis}<br/>{link.evidence}
          </p>)}
          {!!mapping.qualifications.length && <p>{mapping.qualifications.join(' ')}</p>}
        </li>)}</ul>
      </details>}
      <ResearchDiagnosticEvidence evidence={diagnostic} caseTitles={caseTitles} busy={loading || saving || !!editor}
        onCase={(id, entry) => openCase(id, '', entry)} onComponent={openComponent} onBrowse={browse}/>
    </section>}
    {(section === 'error' || section === 'evidence') && results && (results.hits.length > 0 || !diagnostic?.definitions.length) && <div ref={resultsPanel}>
      {returnDiagnosticCode && <div className="button-row">
        <button className="button" type="button" disabled={loading || saving || !!editor} onClick={returnToDiagnostic}>
          Back to error <code>{returnDiagnosticCode}</code>
        </button>
      </div>}
      <ResearchSearchResults results={results} busy={saving || loading || !!editor}
        onCase={(id, observation) => openCase(id, '', observation)}
        onComponent={openComponent}
        onError={code => {
          setSection('error');
          if (diagnostic?.code === code) diagnosticPanel.current?.scrollIntoView({ block: 'start' });
          else setDiagnosticCode(code);
        }} onFirmware={fingerprint => browse(fingerprint, 'firmware')}/>
    </div>}
    {workspace && section === 'cases' && <section className="card">
      {caseEditor?.action === 'create_case' && <div ref={newCasePanel}>{caseForm}</div>}
      <h3>Filter cases</h3>
      <div className="research-form-grid">
        <label className="research-filter">Search cases<input type="search" value={caseFilter.text}
          onChange={event => setCaseFilter({ ...caseFilter, text: event.target.value })} placeholder="Title or symptom"/></label>
        <label className="research-filter">Error code<input value={caseFilter.code} onChange={event => setCaseFilter({ ...caseFilter, code: event.target.value })}/></label>
        <label className="research-filter">PSQ step<input value={caseFilter.step} onChange={event => setCaseFilter({ ...caseFilter, step: event.target.value })}/></label>
        <label className="research-filter">Board<select value={caseFilter.board} onChange={event => setCaseFilter({ ...caseFilter, board: event.target.value })}>
          <option value="">All boards</option>{boards.map(board => <option key={board}>{board}</option>)}
        </select></label>
        <label className="research-filter">Status<select value={caseFilter.status} onChange={event => setCaseFilter({ ...caseFilter, status: event.target.value })}>
          <option value="">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}
        </select></label>
      </div>
      <h3>Case records</h3>
      <div className="table-wrap"><table><thead><tr><th>Title</th><th>Type</th><th>Board</th><th>Status</th><th>Records</th></tr></thead>
        <tbody>{filteredCases.map(item => <tr key={item.id}>
          <td><button className="button" type="button" disabled={saving} aria-pressed={caseId === item.id} onClick={() => openCase(item.id)}>{item.title}</button></td>
          <td>{item.kind === 'case' ? 'Console' : 'Firmware reference'}</td><td>{item.edm || '—'}</td><td>{item.status || '—'}</td><td>{item.entries}</td>
        </tr>)}</tbody>
      </table></div>
      {!filteredCases.length && <p>No matching cases or firmware references.</p>}
    </section>}
    {section === 'cases' && activeCase && <section className="card" ref={casePanel}>
      <div className="card-head"><h2>{activeCase.title}</h2><button className="button" type="button" disabled={saving} onClick={() => openCase('')}>Close record</button></div>
      <p className="muted">{[activeCase.model, activeCase.edm, activeCase.edition, activeCase.status].filter(Boolean).join(' · ')}</p>
      {activeCase.symptoms && <p>{activeCase.symptoms}</p>}
      {activeCase.boardNotes && <p>{activeCase.boardNotes}</p>}
      {canEdit && currentCase && activeCase.kind === 'case' && <div className="button-row">
        <button type="button" className="button" disabled={loading || !!editor} onClick={() => beginEdit('update_case')}>Edit case</button>
        <button type="button" className="button primary" disabled={loading || !!editor} onClick={() => beginEdit('add_evidence')}>Add evidence</button>
        <button type="button" className="button" disabled={loading || !!editor} onClick={() => beginEdit('add_evidence', true)}>Register artifact</button>
      </div>}
      {!currentCase && <p className="notice">Viewing an earlier revision.{' '}
        <button className="button" type="button" onClick={() => openCase(activeCase.id)}>Open current case</button>
      </p>}
      {caseEditor?.caseId === activeCase.id && <>
        {caseEditor.capture && <ResearchCaptureDetails capture={caseEditor.capture}/>}
        {caseForm}
      </>}
      {activeCase.edm && !!workspace?.researchCounts.hardware && <button type="button" className="button"
        disabled={loading || saving || !!editor} onClick={() => browse(activeCase.edm!, 'hardware')}>Board mappings for {activeCase.edm}</button>}
      {activeCase.history.length > 1 && <details>
        <summary>Case history ({activeCase.history.length})</summary>
        <ul>{activeCase.history.map(revision => <li key={revision.snapshot}>
          <button className="button" type="button" disabled={saving || revision.snapshot === activeCase.snapshot}
            onClick={() => openCase(activeCase.id, revision.snapshot)}>{revision.title}</button>
          {' '}<time dateTime={revision.at}>{revision.at}</time> · {revision.entries} records{revision.status && ` · ${revision.status}`}
        </li>)}</ul>
      </details>}
      {activeCase.entries.map(entry => <details key={entry.id} ref={entryId === entry.id ? observationPanel : undefined}>
        <summary>{entry.title || entry.kind}</summary>
        <p><time dateTime={entry.at}>{entry.at}</time>{entry.code && <> · <code>{entry.code}</code></>}{entry.sequence && <> · PSQ <code>{entry.sequence}</code></>}</p>
        {(entry.classification || superseded.has(entry.id)) && <p>{[entry.classification, superseded.has(entry.id) ? 'Superseded' : ''].filter(Boolean).join(' · ')}</p>}
        {entry.supersedes && <p>Supersedes {activeCase.entries.find(previous => previous.id === entry.supersedes)?.title ?? entry.supersedes}</p>}
        {evidenceLinks.has(entry.id) && <ul className="research-evidence-links-list">
          {evidenceLinks.get(entry.id)?.map(link => <li key={link.entryId}>
            <span>{link.label}</span>{' '}
            <button className="text-button" type="button" disabled={busy} onClick={() => setEntryId(link.entryId)}>
              {caseEntryTitles.get(link.entryId) || link.entryId}
            </button>
          </li>)}
        </ul>}
        {[
          ['Firmware', entry.firmware], ['Power state', entry.power], ['Up cause', entry.upcause], ['Device power', entry.devPm],
          ['SoC temperature', entry.apu], ['Ambient temperature', entry.ambient], ['Component', entry.component], ['Location', entry.location],
        ].filter(([, value]) => value).map(([label, value]) => <p key={label}>{label} · {value}</p>)}
        {entry.notes && <p>{entry.notes}</p>}
        {entry.outcome && <p>{entry.outcome}</p>}
        {entry.capture && <ResearchCaptureDetails capture={entry.capture}/>}
        {entry.raw && <pre>{entry.raw}</pre>}
        {entry.artifact && <ResearchArtifactDetails artifact={entry.artifact}
          parent={activeCase.entries.find(previous => previous.id === entry.artifact?.parent?.entryId)?.artifact} onOpenNor={onOpenNor}
          onDownloadShared={canShareArtifacts && entry.artifact.storage === 'shared'
            ? () => downloadSharedArtifact(activeCase.id, activeCase.snapshot, entry.id, entry.artifact!) : undefined}/>}
      </details>)}
    </section>}
    {workspace && canEdit && section === 'archive' && <ResearchCaseArchive accessKey={accessKey}
      onRestoring={setRestoring} onRestored={() => {
        setCaseId('');
        setEntryId('');
        setViewSnapshot('');
        setCompareId('');
        setRefresh(value => value + 1);
      }}/>}
    {workspace && section === 'compare' && <section className="card">
      <h3>Select cases</h3>
      <div className="research-form-grid">
        <label className="research-filter">First case<select value={caseId} onChange={event => {
          const next = event.target.value;
          setCaseId(next);
          setEntryId('');
          if (!next || next === compareId) setCompareId('');
        }}>
          <option value="">Select a case</option>
          {consoleCases.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label>
        <label className="research-filter">Second case<select value={compareId} disabled={!caseId} onChange={event => setCompareId(event.target.value)}>
          <option value="">Select another case</option>
          {consoleCases.filter(item => item.id !== caseId).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label>
      </div>
      {activeCase && compareId && workspace.comparison?.case.id === compareId && <details open>
        <summary>Comparison with {workspace.comparison.case.title}</summary>
        <div className="table-wrap"><table><thead><tr><th>Field</th><th>{activeCase.title}</th><th>{workspace.comparison.case.title}</th></tr></thead>
          <tbody>{[
            ['Console model', activeCase.model, workspace.comparison.case.model], ['Board', activeCase.edm, workspace.comparison.case.edm],
            ['Status', activeCase.status, workspace.comparison.case.status], ['Symptoms', activeCase.symptoms, workspace.comparison.case.symptoms],
            ['Evidence records', activeCase.entries.length, workspace.comparison.entries],
          ].map(([key, first, second]) => <tr key={key}><th scope="row">{key}</th><td>{first ?? '—'}</td><td>{second || '—'}</td></tr>)}</tbody>
        </table></div>
        <p>Shared error codes · <code>{workspace.comparison.codes.join(', ') || 'None'}</code></p>
        <p>Shared PSQ steps · <code>{workspace.comparison.steps.join(', ') || 'None'}</code></p>
      </details>}
    </section>}
    {workspace && section === 'templates' && <ResearchTemplates choices={choices} canEdit={canEdit} busy={loading || saving || !!editor}
      onUse={choice => beginEdit('create_case', false, choice)} onEdit={beginTemplateEdit}
      editor={templateEditor && <>
        <ResearchTemplateForm action={templateEditor.action} initial={templateEditor.fields} saving={saving} stale={staleDraft}
          onReview={reviewSnapshot} onCancel={() => setEditor(null)} onSave={saveWorkspace}/>
        {saveError && <p role="alert" className="notice danger-notice">{saveError}</p>}
      </>}/>}
    {workspace && section === 'components' && <section className="card">
      <div className="card-head"><h2>Component registry</h2><span className="muted">{workspace.components.length} components</span></div>
      <label className="research-filter">Filter components <input type="search" value={componentFilter}
        onChange={event => { setComponentId(''); setComponentFilter(event.target.value); }} placeholder="Component, board, or net"/></label>
      <div className="table-wrap"><table><thead><tr><th>Component</th><th>Board</th><th>Location</th><th>Nets</th><th>Notes</th></tr></thead>
        <tbody>{components.map(component => <tr key={component.id} ref={componentId === component.id ? componentRow : undefined}
          tabIndex={componentId === component.id ? -1 : undefined}><td>{component.name}</td><td>{component.edm || '—'}</td>
          <td>{component.location || '—'}</td><td>{component.nets || '—'}</td><td>{component.notes || '—'}</td></tr>)}</tbody>
      </table></div>
      {!components.length && <p>No matching components.</p>}
    </section>}
    </ResearchNavigation>
  </div>;
}
