import { useMemo, useState } from 'react';
import { Activity, ArrowUpRight, CircuitBoard, ClipboardList, Cpu, Database, GitCompare, Layers, LayoutDashboard, Plus, Search, Terminal } from 'lucide-react';
import { findPublicResearch, publicResearchLabels, type PublicResearchScope } from '../lib/public-research';
import ResearchNavigation, { type ResearchShellActions } from './ResearchNavigation';
import CommunityResearch from './CommunityResearch';
import PublicCaseEvidence from './PublicCaseEvidence';
import { communityId, recordedSequence } from '../community/contract';
import { lookupCode } from '../lib/code-search';
import { researchErrorCode } from './ResearchCodeButton';
import { builtInCaseTemplates, type CaseTemplate } from '../research/case-templates';

const pageSize = 12;
const evidenceRepository = 'https://github.com/fixmy-repair/CST-NOR-Studio/tree/main/docs/evidence';
const flashControllerSource = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/808710xx.md';
const sections = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cases', label: 'Cases', icon: ClipboardList },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'diagnostic', label: 'ErrorManager', icon: Terminal },
  { id: 'evidence', label: 'Evidence', icon: Database },
  { id: 'board', label: 'Components', icon: CircuitBoard },
  { id: 'templates', label: 'Templates', icon: Layers },
  { id: 'field', label: 'NOR and NVS', icon: Cpu },
  { id: 'sequence', label: 'Power sequences', icon: Activity },
  { id: 'all', label: 'Search all research', icon: Search },
] as const;
type Section = (typeof sections)[number]['id'];

const toolkitItems = [
  { id: 'diagnostic', label: 'ErrorManager and UART / EMC', icon: Terminal, description: 'Search error codes and diagnostic context.' },
  { id: 'compare', label: 'Case comparison', icon: GitCompare, description: 'Compare symptoms and board revisions.' },
  { id: 'field', label: 'NOR and NVS findings', icon: Cpu, description: 'Find offsets and decoded fields.' },
  { id: 'board', label: 'Component registry', icon: CircuitBoard, description: 'Find board mappings and component locations.' },
  { id: 'sequence', label: 'Power sequences', icon: Activity, description: 'Find PSQ steps and firmware context.' },
] as const;

export default function PublicResearch({ initialCode, initialSequence, onDiagnostic, tools, back }: ResearchShellActions & {
  initialCode: string;
  initialSequence?: string;
  onDiagnostic: (code: string) => void;
}) {
  const [initialCase, initialRecord] = useMemo(() => {
    const requested = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    return ['case', 'record'].map(key => {
      const value = requested.get(key) ?? '';
      return communityId.test(value) ? value : '';
    });
  }, []);
  const [query, setQuery] = useState(initialCode);
  const [section, setSection] = useState<Section>(initialCode ? 'all' : initialCase ? 'cases' : 'overview');
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<CaseTemplate | null>(null);
  const [caseId, setCaseId] = useState(initialCase);
  const [recordId, setRecordId] = useState(initialRecord);
  const [communityQuery, setCommunityQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const scope: PublicResearchScope | null = section === 'overview' || section === 'cases' || section === 'compare'
    || section === 'evidence' || section === 'templates' ? null : section;
  const results = useMemo(() => scope ? findPublicResearch(query, scope).filter(group => group.rows.length) : [], [query, scope]);

  function navigate(next: Section) {
    if (section === next) return;
    setQuery('');
    setCommunityQuery('');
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
    navigate('sequence');
    setQuery(`PSQ ${sequence}`);
  }
  const caseCode = researchErrorCode(query);
  const caseStep = caseCode && caseCode === initialCode ? initialSequence
    : section === 'sequence' || /^\s*PSQ\s/i.test(query) ? recordedSequence(query) ?? undefined : undefined;
  const mask = caseCode ? lookupCode(caseCode)?.mask : undefined;
  const hasMore = results.some(group => group.rows.length > limit);
  const total = results.reduce((sum, group) => sum + group.rows.length, 0);
  const activeCase = section === 'cases' && caseId;
  const title = section === 'overview' ? 'Research overview' : activeCase ? 'Case details' : sections.find(item => item.id === section)!.label;

  return <div className="public-research">
    <ResearchNavigation sections={sections} current={section} onChange={navigate} tools={tools} back={back} title={title}
      trail={activeCase ? 'Case details' : undefined}
      summary={section === 'overview' ? 'Document repairs, connect evidence, and look up PS5 diagnostics.' : undefined}
      footer={<a href={evidenceRepository} target="_blank" rel="noopener noreferrer">GitHub evidence <ArrowUpRight size={15}/></a>}
      action={<button className="button primary" type="button" onClick={() => {
        if (scope || section === 'templates') navigate('cases');
        setTemplate(null);
        setCreating(true);
      }}><Plus size={17}/> New case</button>}>
      {(section === 'overview' || section === 'cases' || section === 'compare' || section === 'evidence') &&
        <CommunityResearch key={communityQuery} section={section} caseId={caseId} recordId={recordId} creating={creating} setCreating={setCreating}
          seedQuery={communityQuery} onDiagnostic={onDiagnostic} template={template}
          onSequence={openSequence} openCase={openCase} showCases={() => navigate('cases')}
          toolkit={<section className="card"><h2>Research toolkit</h2><ul className="research-dashboard-list">
            {toolkitItems.map(({ id, label, icon: Icon, description }) => <li key={id}>
              <button type="button" className="research-dashboard-link" onClick={() => navigate(id)}>
                <span className="research-list-icon"><Icon size={18} aria-hidden="true"/></span>
                <span><strong>{label}</strong><small>{description}</small></span>
              </button>
            </li>)}
          </ul></section>}/>}
      {section === 'templates' && <section className="card"><ul className="research-dashboard-list">
        {builtInCaseTemplates.map(item => <li key={item.id}>
          <button type="button" className="research-dashboard-link" onClick={() => {
            navigate('cases');
            setTemplate(item);
            setCreating(true);
          }}>
            <span className="research-list-icon"><Layers size={18} aria-hidden="true"/></span>
            <span><strong>{item.name}</strong>{item.boardNotes && <small>{item.boardNotes}</small>}</span>
          </button>
        </li>)}
      </ul></section>}
      {scope && <section className="card">
        <h2>Find a code or research topic</h2>
        <div className="typed-editor">
          <label>Search term <input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }}
            autoComplete="off" spellCheck={false} maxLength={160} placeholder="Error code, board, component, NOR offset, or PSQ step"/></label>
        </div>
        {caseCode && <div className="button-row">
          <button type="button" className="button" onClick={() => { navigate('cases'); setCommunityQuery(caseCode); }}>Find community cases for <code>{caseCode}</code></button>
          {caseCode.startsWith('808710') && <a className="button" href={flashControllerSource} target="_blank" rel="noopener noreferrer">GitHub evidence for 808710xx <ArrowUpRight size={15}/></a>}
        </div>}
        <p role="status">{total ? `${total.toLocaleString()} matching records` : 'No matching research records.'}</p>
      </section>}
      {scope && (caseCode || caseStep) &&
        <PublicCaseEvidence key={`${caseCode ?? ''}:${caseStep ?? ''}`} code={caseCode ?? undefined} mask={mask}
          sequence={caseStep} open={openCase}/>}
      {results.map(({ kind, rows }) => <section className="card" key={kind}>
        <div className="card-head"><h2>{publicResearchLabels[kind]}</h2>
          {rows.length > limit && <small>{limit} of {rows.length.toLocaleString()}</small>}
        </div>
        <ul className="public-research-results">{rows.slice(0, limit).map(row => <li key={row.id}>
          <details>
            <summary><strong>{row.title}</strong><small>{row.context}</small></summary>
            {!!row.facts.length && <ul className="public-research-facts">{row.facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul>}
            {row.source && <p className="muted">{row.source}</p>}
            {!!row.diagnostics?.length && <div className="button-row">
              {row.diagnostics.map(code => <button key={code} className="button" type="button" onClick={() => onDiagnostic(code)}>
                Open <code>{code}</code> in Error Codes
              </button>)}
            </div>}
          </details>
        </li>)}</ul>
      </section>)}
      {hasMore && <button className="button research-fit" type="button" onClick={() => setLimit(value => value + pageSize)}>Show more results</button>}
    </ResearchNavigation>
  </div>;
}
