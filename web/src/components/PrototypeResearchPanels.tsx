import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CircuitBoard, ExternalLink, FileText, Plus, Terminal } from 'lucide-react';
import { fetchCommunity } from '../community/client';
import { communityPageSize, recordKinds, type CommunityEvidencePage, type CommunityOverview } from '../community/contract';
import { registryComponents, researchCollections, type RegistryComponent, type ResearchCollection, type ResearchFinding } from '../research/prototype-public-catalog';
import ResearchDialog from './ResearchDialog';

type OpenCase = (id: string, record?: string) => void;

export function PrototypePageHeading({ title, summary, label, action }: {
  title: string;
  summary?: string;
  label?: ReactNode;
  action?: ReactNode;
}) {
  return <div className="pagehead"><div>{label && <div className="eyebrow">{label}</div>}
    <h1>{title}</h1>{summary && <p>{summary}</p>}</div>{action}</div>;
}

export function PrototypePanel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="panel"><div className="section-head"><h2>{title}</h2>{action}</div>{children}</section>;
}

function shortEvidence(url: string) {
  return url.split('#')[0]?.split('/').at(-1);
}

const componentStorage = 'cst-research-components-v1';
const fields = [
  { key: 'name', label: 'Component / reference designator', placeholder: 'IC7002', max: 160 },
  { key: 'edm', label: 'EDM applicability', placeholder: 'EDM-010, EDM-020', max: 160 },
  { key: 'location', label: 'Board location', placeholder: 'Side, zone, landmarks or boardview coordinates', max: 240 },
  { key: 'nets', label: 'Nets / pins', placeholder: 'GP_I2C_SCL, GP_I2C_SDA', max: 240 },
  { key: 'url', label: 'Evidence URL', placeholder: 'https://…', max: 640 },
  { key: 'notes', label: 'Notes / validation', placeholder: '', max: 2500 },
] as const;

function loadLocalComponents(): RegistryComponent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(componentStorage) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(item => item && typeof item.id === 'string' && Array.isArray(item.caseEvidence)
      && item.caseEvidence.every((link: unknown) => typeof link === 'string')
      && fields.every(({ key, max }) => typeof item[key] === 'string' && item[key].length <= max)).slice(0, 60);
  } catch {
    return [];
  }
}

function validEvidenceUrl(value: string) {
  try { return new URL(value).protocol === 'https:' ? value : ''; }
  catch { return ''; }
}

export function PrototypeComponents({ open }: { open: OpenCase }) {
  const [local, setLocal] = useState(loadLocalComponents);
  const [editing, setEditing] = useState<RegistryComponent | null>();
  const [error, setError] = useState('');
  const [caseIndex, setCaseIndex] = useState<CommunityOverview['cases']>([]);
  const baseIds = new Set(registryComponents.map(item => item.id));
  const components = [...registryComponents.map(item => local.find(saved => saved.id === item.id) ?? item),
    ...local.filter(item => !baseIds.has(item.id))];

  useEffect(() => {
    const controller = new AbortController();
    void fetchCommunity<CommunityOverview>('', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setCaseIndex(data.cases); }).catch(() => {});
    return () => controller.abort();
  }, []);

  function edit(item: RegistryComponent | null) {
    setError('');
    setEditing(item);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map(({ key }) => [key, String(data.get(key) ?? '').trim()])) as
      Pick<RegistryComponent, typeof fields[number]['key']>;
    if (!values.name) return setError('Enter a component name.');
    if (values.url && !validEvidenceUrl(values.url)) return setError('Enter an HTTPS evidence link.');
    const next = { ...values, id: editing?.id ?? crypto.randomUUID(), caseEvidence: editing?.caseEvidence ?? [] };
    try {
      const list = [...local.filter(item => item.id !== next.id), next];
      localStorage.setItem(componentStorage, JSON.stringify(list));
      setLocal(list);
      setEditing(undefined);
    } catch {
      setError('The component could not be saved in this browser.');
    }
  }

  return <>
    <PrototypePageHeading title="Component registry" summary="Connect board-specific reference designators, locations, nets and evidence."
      action={<button type="button" className="btn primary" onClick={() => edit(null)} disabled={local.length >= 60}><Plus size={17}/> Add component</button>}/>
    <div className="card-grid">{components.map(component => {
      const related = new Set(component.caseEvidence.map(shortEvidence));
      return <article className="panel component-card" key={component.id}>
        <div className="record-top"><span className="stat-icon purple"><CircuitBoard size={23} aria-hidden="true"/></span>
          <button type="button" className="btn" aria-label={`Edit ${component.name}`} onClick={() => edit(component)}>Edit</button>
        </div>
        <h2>{component.name}</h2>
        <span className="tag">{component.edm || 'Revision unspecified'}</span>
        <dl><dt>Location</dt><dd>{component.location || 'Not recorded'}</dd><dt>Nets / pins</dt><dd>{component.nets || 'Not recorded'}</dd></dl>
        {component.notes && <p className="pretext">{component.notes}</p>}
        {validEvidenceUrl(component.url) && <a href={component.url} target="_blank" rel="noreferrer">Evidence link <ExternalLink size={14}/></a>}
        <h3 className="subhead">Related cases</h3>
        {caseIndex.filter(item => item.evidence && related.has(shortEvidence(item.evidence))).map(item =>
          <button type="button" className="text-link" key={item.id} onClick={() => open(item.id)}>{item.title}</button>)}
      </article>;
    })}</div>
    {editing !== undefined && <ResearchDialog title={editing ? 'Edit component' : 'Add component'} onClose={() => setEditing(undefined)}>
      <form className="research-case-form" onSubmit={save}>
        <div className="form-grid">{fields.map(({ key, label, placeholder, max }, index) =>
          <label key={key} className={`field${index >= 2 ? ' wide' : ''}`}><span>{label}</span>
            {key === 'notes' ? <textarea name={key} rows={5} maxLength={max} defaultValue={editing?.[key]}/>
              : <input name={key} type={key === 'url' ? 'url' : 'text'} required={key === 'name'} placeholder={placeholder}
                maxLength={max} defaultValue={editing?.[key]}/>}
          </label>)}
        </div>
        <p className="footnote">Saved in this browser.</p>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="btn" onClick={() => setEditing(undefined)}>Cancel</button>
          <button type="submit" className="btn primary">Save component</button></div>
      </form>
    </ResearchDialog>}
  </>;
}

interface SearchFields { q: string; code: string; sequence: string }
const clearSearch = { q: '', code: '', sequence: '' };
const codeText = (value: string) => value.trim().replace(/^(?:PSQ\s+)?(?:0x)?/i, '').toUpperCase();

function ResearchFilters({ fields, change, reference }: { fields: SearchFields; change: (fields: SearchFields) => void; reference?: boolean }) {
  return <div className="filters reference-filters">
    <label className="field"><span>{reference ? 'Search findings' : 'Search'}</span>
      <input value={fields.q} maxLength={120} onChange={event => change({ ...fields, q: event.currentTarget.value })}
        placeholder={reference ? 'ScCmd, policy 00, IC7002, NVS…' : 'ErrorManager, EMC, flash controller…'}/></label>
    <label className="field"><span>Error code</span><input value={fields.code} maxLength={10} placeholder={reference ? '80871060' : '80810001'}
      onChange={event => change({ ...fields, code: event.currentTarget.value })}/></label>
    <label className="field"><span>Sequence</span><input value={fields.sequence} maxLength={10} placeholder={reference ? '217B' : '217F'}
      onChange={event => change({ ...fields, sequence: event.currentTarget.value })}/></label>
  </div>;
}

function matches(finding: ResearchFinding, collection: ResearchCollection, fields: SearchFields) {
  const term = fields.q.trim().toLowerCase();
  return (!term || [collection.title, finding.title, finding.notes, finding.source, finding.outcome].some(text => text.toLowerCase().includes(term)))
    && (finding.code ?? '').includes(codeText(fields.code))
    && (finding.sequence ?? '').includes(codeText(fields.sequence));
}

function FindingRow({ finding, open, onCode }: { finding: ResearchFinding; open: OpenCase; onCode: (code: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [cases, setCases] = useState<CommunityOverview['cases']>([]);
  const { code } = finding;
  useEffect(() => {
    if (!expanded || !code) return;
    const controller = new AbortController();
    void fetchCommunity<CommunityOverview>(`?code=${code}`, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setCases(data.cases); }).catch(() => {});
    return () => controller.abort();
  }, [expanded, code]);

  return <details className="reference-row" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><span className="ref-title"><span className={code ? 'codepill' : 'tag'}>{code || 'Research'}</span>
      <strong>{finding.title}</strong></span><span className="ref-meta">{finding.source} · {finding.outcome}</span></summary>
    <div className="ref-body"><p className="pretext">{finding.notes}</p>
      {finding.sequence && <p className="footnote"><strong>Sequence</strong> <code>{finding.sequence}</code></p>}
      <a className="evidence-link" href={finding.url} target="_blank" rel="noreferrer">Open source document <ExternalLink size={14}/></a>
      {code && <button type="button" className="text-link" onClick={() => onCode(code)}>Open in Error Codes</button>}
      {!!cases.length && <div className="links"><span>Cases with this code</span>{cases.map(item =>
        <button type="button" className="text-link" key={item.id} onClick={() => open(item.id)}>{[item.board,item.title].filter(Boolean).join(' · ')}</button>)}</div>}
    </div>
  </details>;
}

export function PrototypeErrorManager({ open, onCode, initialCode }: { open: OpenCase; onCode: (code: string) => void; initialCode?: string }) {
  const [fields, setFields] = useState({ ...clearSearch, code: initialCode ?? '' });
  const [collectionId, setCollection] = useState('');
  const selected = researchCollections.find(collection => collection.id === collectionId);
  const filtered = researchCollections.map(collection => ({ collection, findings: collection.findings.filter(item => matches(item, collection, fields)) }));
  const total = researchCollections.reduce((count, collection) => count + collection.findings.length, 0);

  if (selected) return <>
    <div className="line"><button type="button" className="back" onClick={() => setCollection('')}>‹ ErrorManager</button></div>
    <PrototypePageHeading title={selected.title} label="Reference collection"/>
    <PrototypePanel title="Research scope"><h3 className="subhead">Scope</h3><p className="pretext">{selected.scope}</p></PrototypePanel>
    <PrototypePanel title="Research timeline"><div className="reference-list">
      {selected.findings.map(item => <FindingRow key={item.title} finding={item} open={open} onCode={onCode}/>)}
    </div></PrototypePanel>
  </>;

  return <>
    <PrototypePageHeading title="ErrorManager & NOR findings" summary="Search research interpretations separately from observed console events."
      label={<><Terminal size={15}/> FIRMWARE RESEARCH</>} action={<span className="tag">{total} reference findings</span>}/>
    <PrototypePanel title="Find a code or research topic">
      <ResearchFilters fields={fields} change={setFields} reference/>
      <div className="line between filter-footer"><small role="status">{filtered.reduce((count, item) => count + item.findings.length, 0)} matching findings</small>
        <button type="button" className="btn" onClick={() => setFields(clearSearch)}>Clear filters</button></div>
    </PrototypePanel>
    {filtered.map(({ collection, findings }) => <PrototypePanel key={collection.id} title={collection.title}
      action={<button type="button" className="btn" onClick={() => setCollection(collection.id)}>Open collection</button>}>
      <p className="footnote">{collection.scope}</p>
      {!!findings.length ? <div className="reference-list">{findings.map(item =>
        <FindingRow key={item.title} finding={item} open={open} onCode={onCode}/>)}</div>
        : <p className="muted">No matching entries in this collection.</p>}
    </PrototypePanel>)}
  </>;
}

export function PrototypeEvidence({ open, measurements }: { open: OpenCase; measurements: () => void }) {
  const [fields, setFields] = useState(clearSearch);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<CommunityEvidencePage>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const delay = setTimeout(() => {
      const query = new URLSearchParams({ view: 'library', ...fields, offset: String(offset) });
      void fetchCommunity<CommunityEvidencePage>(`?${query}`, undefined, controller.signal)
        .then(result => { if (!controller.signal.aborted) setData(result); })
        .catch(issue => { if (!controller.signal.aborted) setError(issue.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { clearTimeout(delay); controller.abort(); };
  }, [fields, offset]);

  const referenceMatches = researchCollections.flatMap(collection => collection.findings.filter(item => matches(item, collection, fields))
    .map(finding => ({ collection, finding })));
  function changePage(value: number) {
    setLoading(true);
    setError('');
    setOffset(value);
  }

  return <>
    <PrototypePageHeading title="Evidence library" summary="Search logs, observations, test results and research interpretations across cases."/>
    <PrototypePanel title="Search evidence">
      <ResearchFilters fields={fields} change={value => { setFields(value); changePage(0); }}/>
    </PrototypePanel>
    <PrototypePanel title="Matching research records">
      {loading && <p role="status">Loading evidence…</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {!loading && !error && data?.records.map(record => <button type="button" className="evidence-row" key={record.id}
        onClick={() => open(record.caseId, record.id)}><FileText size={20}/><div><b>{record.title}</b>
          <small>{[record.board, record.caseTitle, recordKinds[record.kind]].filter(Boolean).join(' · ')}</small></div>
        <span className="mono">{record.code || record.sequence}</span></button>)}
      {!offset && referenceMatches.map(({ collection, finding }) => <a className="evidence-row" href={finding.url}
        key={finding.title} target="_blank" rel="noreferrer"><FileText size={20}/><div><b>{finding.title}</b>
          <small>Reference · {collection.title}</small></div><span className="mono">{finding.code || finding.outcome}</span></a>)}
      {!loading && !data?.records.length && !referenceMatches.length && !error && <p className="muted">No matching research records.</p>}
      {!!(offset || data?.more) && <div className="line prototype-pagination"><button type="button" className="btn" disabled={!offset || loading}
        onClick={() => changePage(offset - communityPageSize)}>Previous evidence</button><button type="button" className="btn" disabled={!data?.more || loading}
          onClick={() => changePage(offset + communityPageSize)}>More evidence</button></div>}
    </PrototypePanel>
    <button type="button" className="btn research-fit" onClick={measurements}>Browse bench measurements</button>
  </>;
}
