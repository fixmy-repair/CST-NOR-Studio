import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowUpRight, CircuitBoard, ClipboardList, Cpu, Database, FlaskConical, GitCompare, Layers, LayoutDashboard, Plus, Search, Terminal, Wrench } from 'lucide-react';
import { findPublicResearch, norRecordFieldQuery, publicResearchLabels, type NorResearchLocation, type PublicResearchScope } from '../lib/public-research';
import type { ResearchShellActions } from './ResearchNavigation';
import PrototypeResearchShell from './PrototypeResearchShell';
import { PrototypeComponents, PrototypeErrorManager, PrototypeEvidence, PrototypePageHeading } from './PrototypeResearchPanels';
import CommunityResearch from './CommunityResearch';
import PublicCaseEvidence from './PublicCaseEvidence';
import PublicRepairOutcomes from './PublicRepairOutcomes';
import { codeRange, communityId, comparisonModes, recordedBoard, recordedSequence,
  type ComparisonMode, type ComparisonSelection, type DiagnosticSearch } from '../community/contract';
import { lookupCodeFamilyMask } from '../lib/code-search';
import { lookupErrorManagerCode } from '../lib/codes';
import { researchErrorCode } from './ResearchCodeButton';
import { builtInCaseTemplates, type CaseTemplate } from '../research/case-templates';
import { fieldCatalogRevision, isNorFieldKey, norFieldEvidence, norFieldResearchUrl } from '../lib/nor-field-reference';
import { catalogCommitUrl, catalogReceiptPath, readCatalogReceipt } from '../research/catalog-receipt';
import PublicCaseTemplates, { loadLocalTemplates, storeLocalTemplates } from './PublicCaseTemplates';
import { fetchCommunity } from '../community/client';
import { accountUrl, useCommunityAccount } from '../community/account-client';

declare const __CST_FIELD_CATALOG_SHA256__: string;

const pageSize = 12;
const evidenceRepository = 'https://github.com/fixmy-repair/CST-NOR-Studio/tree/main/docs/evidence';
const flashControllerSource = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/808710xx.md';
const norRecordSource = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/nor-error-manager-records.md';
const boardMappingSource = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/board-mapping-case-evidence.md';
const sections = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cases', label: 'Cases', icon: ClipboardList },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'diagnostic', label: 'ErrorManager', icon: Terminal },
  { id: 'evidence', label: 'Evidence', icon: Database },
  { id: 'board', label: 'Components', icon: CircuitBoard },
  { id: 'templates', label: 'Templates', icon: Layers },
  { id: 'repairs', label: 'Repairs', icon: Wrench },
  { id: 'field', label: 'NOR and NVS', icon: Cpu },
  { id: 'sequence', label: 'Power sequences', icon: Activity },
  { id: 'firmware', label: 'EMC firmware', icon: Cpu },
  { id: 'replay', label: 'Replay evidence', icon: FlaskConical },
  { id: 'all', label: 'Search all research', icon: Search },
  { id: 'sources', label: 'Sources and release history', icon: Database },
] as const;
type Section = (typeof sections)[number]['id'];
type ResearchDiagnosticSearch = DiagnosticSearch & { measurements?: boolean };

const toolkitItems = [
  { id: 'evidence', label: 'UART / EMC records', icon: Terminal, description: 'Logs, power states, and sequence steps' },
  { id: 'compare', label: 'Case correlation', icon: GitCompare, description: 'Compare error codes and board revisions' },
  { id: 'diagnostic', label: 'ErrorManager & NOR findings', icon: Terminal, description: 'Firmware replay, provenance and unresolved mappings' },
  { id: 'board', label: 'Component registry', icon: CircuitBoard, description: 'NOR, PMIC, VRM and board locations' },
  { id: 'templates', label: 'Reusable templates', icon: Layers, description: 'Standardize bench investigations' },
] as const;

export default function PublicResearch({ initialCode, initialSequence, initialField, nor, onDiagnostic, tools, back }: ResearchShellActions & {
  initialCode: string;
  initialSequence?: string;
  initialField?: string;
  nor?: NorResearchLocation;
  onDiagnostic: (code: string) => void;
}) {
  const account = useCommunityAccount();
  const canContribute = account?.stage === 'active';
  const landing = useMemo(() => {
    const requested = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    const id = (key: string) => {
      const value = requested.get(key) ?? '';
      return communityId.test(value) ? value : '';
    };
    const category = requested.get('scope');
    const scope = category && (category === 'all' || category === 'repairs' || category === 'evidence'
      || category === 'sources' || Object.hasOwn(publicResearchLabels, category))
      ? category as PublicResearchScope | 'repairs' | 'evidence' | 'sources' : null;
    const query = (requested.get('q') ?? '').trim();
    const code = researchErrorCode(query) ?? undefined;
    const mask = requested.get('mask');
    const board = requested.get('board')?.slice(0, 48);
    const left = id('compare');
    const right = id('with');
    const mode = requested.get('match') ?? 'all';
    const comparison: ComparisonSelection | undefined = left && right && left !== right
      ? { left, right, mode: Object.hasOwn(comparisonModes, mode) ? mode as ComparisonMode : 'all' }
      : undefined;
    return { caseId: id('case'), recordId: id('record'), scope,
      comparison,
      filter: { code, sequence: recordedSequence(requested.get('psq')) ?? undefined,
        measurements: requested.get('kind') === 'measurement',
        board: recordedBoard(board ?? null) ?? board, mask: code && mask && codeRange(code, mask) ? mask : undefined },
      query: scope && query.length <= 160 && !/[\u0000-\u001f\u007f]/.test(query) ? query : '' };
  }, []);
  const [query, setQuery] = useState(initialField || initialCode || (landing.caseId ? '' : landing.query));
  const [section, setSection] = useState<Section>(() => {
    if (initialField) return 'field';
    if (initialCode) return 'all';
    if (landing.caseId) return 'cases';
    return landing.comparison ? 'compare' : landing.scope ?? 'overview';
  });
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<CaseTemplate | null>(null);
  const [savedTemplates, setSavedTemplates] = useState(loadLocalTemplates);
  const [connected, setConnected] = useState(false);
  const [caseId, setCaseId] = useState(landing.caseId);
  const [recordId, setRecordId] = useState(landing.recordId);
  const [communityQuery, setCommunityQuery] = useState('');
  const [diagnosticFilter, setDiagnosticFilter] = useState<ResearchDiagnosticSearch>(() =>
    (landing.scope === 'evidence' || landing.scope === 'repairs') && !initialCode ? landing.filter : {});
  const [limit, setLimit] = useState(pageSize);
  const scope: PublicResearchScope | null = section === 'overview' || section === 'cases' || section === 'compare'
    || section === 'evidence' || section === 'templates' || section === 'repairs' || section === 'sources'
    || section === 'diagnostic' || (section === 'board' && !query) ? null : section;
  const results = useMemo(() => scope ? findPublicResearch(query, scope).filter(group => group.rows.length) : [], [query, scope]);
  const [fieldCatalogUrl, setFieldCatalogUrl] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void fetchCommunity<{ connected: boolean }>('?view=status', undefined, controller.signal)
      .then(state => { if (!controller.signal.aborted) setConnected(state.connected); }).catch(() => {});
    return () => controller.abort();
  }, []);
  const hasFieldResults = results.some(group => group.kind === 'field');
  useEffect(() => {
    if (!hasFieldResults || fieldCatalogUrl || typeof __CST_FIELD_CATALOG_SHA256__ === 'undefined') return;
    const controller = new AbortController();
    void fetch('/catalog-release.json', { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const url = fieldCatalogRevision(await response.json(), __CST_FIELD_CATALOG_SHA256__);
      if (url && !controller.signal.aborted) setFieldCatalogUrl(url);
    }).catch(() => {});
    return () => controller.abort();
  }, [hasFieldResults, fieldCatalogUrl]);

  function navigate(next: Section) {
    setQuery('');
    setCommunityQuery('');
    setDiagnosticFilter({});
    setCaseId('');
    setRecordId('');
    setLimit(pageSize);
    setSection(next);
  }
  function openCase(id: string, record = '') {
    setCaseId(id);
    setRecordId(record);
    setSection('cases');
  }
  function openSequence(sequence: string) {
    openFinding('sequence', `PSQ ${sequence}`);
  }
  function openFinding(target: PublicResearchScope, text: string) {
    navigate(target);
    setQuery(text);
    setLimit(pageSize);
  }
  const caseCode = researchErrorCode(query);
  const caseStep = caseCode && caseCode === initialCode ? initialSequence
    : section === 'sequence' || /^\s*PSQ\s/i.test(query) ? recordedSequence(query) ?? undefined : undefined;
  const mask = caseCode ? lookupCodeFamilyMask(caseCode) : undefined;
  const norFields = nor ? norRecordFieldQuery(nor) : undefined;
  const hasNorRecord = nor && (query === initialCode || query === norFields);
  function findRepairs(filter: DiagnosticSearch) {
    navigate('repairs');
    setQuery(filter.code ?? '');
    setDiagnosticFilter(filter);
  }
  function openRepairs() {
    findRepairs({ code: caseCode ?? undefined, sequence: caseStep });
  }
  function findEvidence(filter: ResearchDiagnosticSearch) {
    navigate('evidence');
    setDiagnosticFilter(filter);
  }
  const filteredEvidence = section === 'evidence' && (diagnosticFilter.code || diagnosticFilter.sequence || diagnosticFilter.board || diagnosticFilter.measurements);
  const filterKey = JSON.stringify(diagnosticFilter);
  const hasMore = results.some(group => group.rows.length > limit);
  const total = results.reduce((sum, group) => sum + group.rows.length, 0);
  const activeCase = section === 'cases' && caseId;
  const saveLocalTemplate = (item: CaseTemplate) => {
    const next = savedTemplates.some(saved => saved.id === item.id)
      ? savedTemplates.map(saved => saved.id === item.id ? item : saved) : [...savedTemplates, item];
    storeLocalTemplates(next);
    setSavedTemplates(next);
  };

  return <div className="public-research">
    <PrototypeResearchShell sections={sections} current={section} onChange={navigate} tools={tools} back={back}
      connected={connected} trail={activeCase ? 'Case details' : undefined} onSources={() => navigate('sources')}
      action={<><a className="btn community-account-link" href={accountUrl}>{canContribute ? (account.role === 'owner' ? 'Owner dashboard' : 'Contributor account') : 'Sign in'}</a>
      {canContribute && <button className="btn primary" type="button" onClick={() => {
        if (section !== 'cases') navigate('cases');
        setTemplate(null);
        setCreating(true);
      }}><Plus size={17}/> New case</button>}</>}>
      {scope && <PrototypePageHeading title={sections.find(item => item.id === section)!.label}/>}
      {section === 'board' && !scope && <PrototypeComponents open={openCase}/>}
      {section === 'diagnostic' && <PrototypeErrorManager key={query} initialCode={researchErrorCode(query) ?? undefined}
        open={openCase} onCode={onDiagnostic}/>}
      {section === 'evidence' && !filteredEvidence && <PrototypeEvidence open={openCase} measurements={() => findEvidence({ measurements: true })}/>}
      {(section === 'overview' || section === 'cases' || section === 'compare') &&
        <CommunityResearch key={communityQuery} section={section} caseId={caseId} recordId={recordId} creating={creating} setCreating={setCreating}
          seedQuery={communityQuery} onDiagnostic={onDiagnostic} template={template} templates={[...builtInCaseTemplates, ...savedTemplates]}
          initialComparison={landing.comparison} canContribute={canContribute} canModerate={canContribute && account.role === 'owner'}
          onSequence={openSequence} onBoard={board => openFinding('board', recordedBoard(board) ?? board)}
          openCase={openCase} showCases={() => navigate('cases')}
          toolkit={<section className="panel"><div className="section-head"><h2>Research toolkit</h2></div><div className="toolkit">
            {toolkitItems.map(({ id, label, icon: Icon, description }) => <button key={id} type="button" onClick={() => navigate(id)}>
              <span className="tool-icon"><Icon size={21} aria-hidden="true"/></span>
              <span><strong>{label}</strong><small>{description}</small></span>
            </button>)}
          </div></section>}/>}
      {section === 'templates' && <PublicCaseTemplates builtIn={builtInCaseTemplates} saved={savedTemplates} onSave={saveLocalTemplate} onUse={item => {
        if (!canContribute) { location.href = accountUrl; return; }
        navigate('cases');
        setTemplate(item);
        setCreating(true);
      }}/>}
      {section === 'repairs' && <PublicRepairOutcomes key={filterKey} initialCode={diagnosticFilter.code ?? ''}
        initialSequence={diagnosticFilter.sequence} initialBoard={diagnosticFilter.board} initialMask={diagnosticFilter.mask}
        open={openCase} onDiagnostic={onDiagnostic}/>}
      {section === 'sources' && <PublicSources/>}
      {filteredEvidence && <>
        <button className="button research-fit" type="button" onClick={() => setDiagnosticFilter({})}>Browse all evidence</button>
        <PublicCaseEvidence key={filterKey} {...diagnosticFilter} initialFamily={!!diagnosticFilter.mask}
          initialMeasurements={diagnosticFilter.measurements} open={openCase}/>
      </>}
      {scope && <section className="card">
        <h2>Find a code or research topic</h2>
        <div className="typed-editor">
          <label>Search term <input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }}
            autoComplete="off" spellCheck={false} maxLength={160} placeholder="Error code, board, component, NOR offset, or PSQ step"/></label>
        </div>
        {caseCode && <div className="button-row">
          <button type="button" className="button" onClick={() => { navigate('cases'); setCommunityQuery(caseCode); }}>Find community cases for <code>{caseCode}</code></button>
          <button type="button" className="button" onClick={openRepairs}>Find repair outcomes for <code>{caseCode}</code></button>
          {!hasNorRecord && lookupErrorManagerCode(caseCode) && <button type="button" className="button"
            onClick={() => openFinding('field', 'partition1/ErrorManager')}>Browse stored NOR Error Manager fields</button>}
          {caseCode.startsWith('808710') && <a className="button" href={flashControllerSource} target="_blank" rel="noopener noreferrer">GitHub evidence for 808710xx <ArrowUpRight size={15}/></a>}
        </div>}
        {!caseCode && caseStep && <button type="button" className="button" onClick={openRepairs}>Find repair outcomes for PSQ <code>{caseStep}</code></button>}
        <p role="status">{total ? `${total.toLocaleString()} matching records` : 'No matching research records.'}</p>
      </section>}
      {scope && hasNorRecord && <section className="card">
        <h2>NOR Error Manager record</h2>
        <p>{nor.bank} · Slot {String(nor.slot).padStart(2, '0')} · NVS offset <code>0x{nor.virtualOffset.toString(16).toUpperCase().padStart(4, '0')}</code></p>
        <div className="button-row">
          {norFields && query !== norFields && <button type="button" className="button" onClick={() => openFinding('field', norFields)}>View this slot’s field definitions</button>}
          {query === norFields && <button type="button" className="button" onClick={() => openFinding('all', initialCode)}>Back to error code <code>{initialCode}</code></button>}
          <a className="button" href={norRecordSource} target="_blank" rel="noopener noreferrer">NOR record evidence <ArrowUpRight size={15}/></a>
        </div>
      </section>}
      {scope && (caseCode || caseStep) &&
        <PublicCaseEvidence key={`${caseCode ?? ''}:${caseStep ?? ''}`} code={caseCode ?? undefined} mask={mask}
          sequence={caseStep} open={openCase}/>}
      {results.map(({ kind, rows }) => <section className="card" key={kind}>
        <div className="card-head"><h2>{publicResearchLabels[kind]}</h2>
          {rows.length > limit && <small>{limit} of {rows.length.toLocaleString()}</small>}
        </div>
        <ul className="public-research-results">{rows.slice(0, limit).map(row => {
          const evidence = kind === 'field' ? norFieldEvidence(row.id) : undefined;
          return <li key={row.id}>
          <details open={kind === 'field' && isNorFieldKey(query) ? true : undefined}>
            <summary><strong>{row.title}</strong><small>{row.context}</small></summary>
            {!!row.facts.length && <ul className="public-research-facts">{row.facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul>}
            {!!row.board?.diagnostics.length && <details>
              <summary>Cases and repairs on {row.board.revision}</summary>
              <ul className="public-research-facts">{row.board.diagnostics.map(link => {
                const filter = { board: row.board!.revision, code: link.code, mask: link.mask, sequence: caseStep };
                return <li key={`${link.code}/${link.mask}`}>
                  <code>{link.code}</code> · {link.basis}
                  <div className="button-row">
                    <button type="button" className="button" aria-label={`Case evidence for ${filter.code} on ${filter.board}`}
                      onClick={() => findEvidence(filter)}>Case evidence</button>
                    <button type="button" className="button" aria-label={`Repair outcomes for ${filter.code} on ${filter.board}`}
                      onClick={() => findRepairs(filter)}>Repair outcomes</button>
                  </div>
                </li>;
              })}</ul>
            </details>}
            {row.fingerprint && <p>EMC body SHA-256 <code className="emc-fingerprint">{row.fingerprint}</code></p>}
            {row.peripheralFirmware && <p>{row.peripheralFirmware.name} image SHA-256 <code className="emc-fingerprint">{row.peripheralFirmware.sha256}</code></p>}
            {row.peripheralFirmware && <a className="button" href="https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/usb-pdc-replays.md"
              target="_blank" rel="noopener noreferrer">USB-PDC evidence <ArrowUpRight size={15}/></a>}
            {!!row.callbacks?.length && <div className="table-wrap public-emc-callbacks">
              <table>
                <caption>Firmware-scoped PSQ callbacks</caption>
                <thead><tr><th scope="col">EMC image</th><th scope="col">PSQ step</th><th scope="col">Runtime address</th></tr></thead>
                <tbody>{row.callbacks.map(callback => <tr key={`${callback.firmware}:${callback.step}`}>
                  <td><button type="button" className="text-button" onClick={() => openFinding('firmware', callback.firmware)}>{callback.build}</button></td>
                  <td>{kind === 'sequence' ? <code>{callback.step}</code> : <button type="button" className="text-button"
                    onClick={() => openSequence(callback.step)}><code>{callback.step}</code></button>}</td>
                  <td><code>0x{callback.address}</code></td>
                </tr>)}</tbody>
              </table>
            </div>}
            {row.source && <p className="muted">{row.source}</p>}
            {kind === 'field' && <div className="button-row">
              <a className="button" href={norFieldResearchUrl(row.id)}>Field permalink</a>
              {fieldCatalogUrl && <a className="button" href={fieldCatalogUrl} target="_blank" rel="noopener noreferrer">Catalog revision <ArrowUpRight size={15}/></a>}
              {evidence && <a className="button" href={evidence} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
            </div>}
            {row.board && <a className="button" href={boardMappingSource} target="_blank" rel="noopener noreferrer">
              Board mapping evidence <ArrowUpRight size={15}/>
            </a>}
            {row.evidence && <details className="public-evidence-source">
              <summary>Source fingerprints</summary>
              <p>{row.evidence.file} <code className="emc-fingerprint">{row.evidence.sha256}</code></p>
              {row.test && <p>{row.test.file} <code className="emc-fingerprint">{row.test.sha256}</code></p>}
              {(row.additionalTests ?? []).map(test => <p key={test.file}>{test.file} <code className="emc-fingerprint">{test.sha256}</code></p>)}
            </details>}
            {(!!row.diagnostics?.length || !!row.links?.length) && <div className="button-row">
              {row.diagnostics?.map(code => <button key={code} className="button" type="button" onClick={() => onDiagnostic(code)}>
                Open <code>{code}</code> in Error Codes
              </button>)}
              {row.links?.map(link => <button key={`${link.scope}:${link.query}`} type="button" className="button"
                onClick={() => openFinding(link.scope, link.query)}>{link.label}</button>)}
            </div>}
          </details>
        </li>; })}</ul>
      </section>)}
      {hasMore && <button className="button research-fit" type="button" onClick={() => setLimit(value => value + pageSize)}>Show more results</button>}
    </PrototypeResearchShell>
  </div>;
}

function PublicSources() {
  const [commit, setCommit] = useState<string | null>();
  useEffect(() => {
    const controller = new AbortController();
    void readCatalogReceipt(() => fetch(catalogReceiptPath, { cache: 'no-store', signal: controller.signal }))
      .then(status => {
        if (controller.signal.aborted) return;
        const source = status.receipt?.source;
        setCommit(source?.kind === 'github' ? source.commit : null);
      });
    return () => controller.abort();
  }, []);
  return <section className="card">
    <h2>Published research</h2>
    {commit ? <p>Catalog revision <a href={catalogCommitUrl(commit)} target="_blank" rel="noopener noreferrer"><code>{commit.slice(0, 12)}</code></a></p>
      : <p role="status">{commit === null ? 'Catalog revision unavailable.' : 'Checking the catalog revision…'}</p>}
    <div className="button-row">
      <a className="button" href={evidenceRepository} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>
      <a className="button" href="https://github.com/fixmy-repair/CST-NOR-Studio/commits/main/docs/evidence" target="_blank"
        rel="noopener noreferrer">Evidence revision history <ArrowUpRight size={15}/></a>
    </div>
  </section>;
}
