import { useEffect, useState } from 'react';
import { syncAuditPath, type SyncAudit, type SyncAuditQuery, type SyncChange, type SyncManifest } from '../research/sync-audit-contract';
import { researchScopes } from '../research/search-contract';

const shortHash = (hash: string | null) => hash ? hash.slice(0, 12) : 'Empty index';
const kindLabel = (kind: string) => researchScopes[kind as keyof typeof researchScopes] ?? kind;
const labels = { added: 'Added', changed: 'Changed', removed: 'Removed', unchanged: 'Unchanged' };
const time = (date: string | null) => date ? <time dateTime={date}>{date.replace('T', ' ').replace('Z', ' UTC')}</time> : '—';
const snapshotState = { active: 'Active snapshot', archived: 'Archived snapshot', staged: 'Staged for verification', proposed: 'Proposed snapshot' };

function SourceComparison({ before, after }: { before: SyncManifest | null; after: SyncManifest }) {
  const previous = before?.sources ?? {};
  const current = after.sources ?? {};
  const pinsBefore = before?.evidencePins ?? {};
  const pinsAfter = after.evidencePins ?? {};
  const evidenceChanges = [...new Set([...Object.keys(pinsBefore), ...Object.keys(pinsAfter)])].sort()
    .filter(path => pinsBefore[path] !== pinsAfter[path]);
  return <details>
    <summary>Source files and revisions</summary>
    <div className="table-wrap"><table><thead><tr><th>Source</th><th>Baseline</th><th>Compared</th></tr></thead>
      <tbody>{[...new Set([...Object.keys(previous), ...Object.keys(current)])].sort().map(path => <tr key={path}>
        <th scope="row"><code>{path}</code></th>
        {[previous[path], current[path]].map((source, index) => <td key={index}>
          {source ? <><code title={source.sha256}>{shortHash(source.sha256)}</code><br/>
            {source.lastCommit && <><code title={source.lastCommit}>{source.lastCommit.slice(0, 12)}</code>{' · '}</>}
            {source.matchesCommit ? 'Committed' : 'Working copy'}</> : '—'}
        </td>)}
      </tr>)}</tbody>
    </table></div>
    {!!evidenceChanges.length && <details><summary>Changed evidence fingerprints ({evidenceChanges.length})</summary>
      <ul>{evidenceChanges.map(path => <li key={path}><code>{path}</code>{' · '}
        <code title={pinsBefore[path]}>{pinsBefore[path]?.slice(0, 12) ?? '—'}</code>{' → '}
        <code title={pinsAfter[path]}>{pinsAfter[path]?.slice(0, 12) ?? '—'}</code>
      </li>)}</ul>
    </details>}
  </details>;
}

function ResearchChange({ record }: { record: SyncChange }) {
  const [expanded, setExpanded] = useState(false);
  const before = record.beforeDocument ? JSON.parse(record.beforeDocument) as Record<string, unknown> : {};
  const after = record.afterDocument ? JSON.parse(record.afterDocument) as Record<string, unknown> : {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  const title = after.description ?? before.description ?? after.field_name ?? before.field_name;
  return <details onToggle={event => setExpanded(event.currentTarget.open)} className="research-sync-change">
    <summary><strong>{labels[record.change]}</strong>{' · '}{kindLabel(record.kind)}{' · '}<code>{record.id}</code></summary>
    {typeof title === 'string' && <p>{title}</p>}
    <p className="muted">Revision <code title={record.beforeRevision ?? undefined}>{record.beforeRevision?.slice(0,12) ?? '—'}</code>
      {' → '}<code title={record.afterRevision ?? undefined}>{record.afterRevision?.slice(0,12) ?? '—'}</code></p>
    {expanded && fields.map(key => <div className="research-sync-field" key={key}>
      <h4>{key}</h4>
      <div className="research-sync-values">
        <div><strong>Before</strong><pre>{Object.hasOwn(before, key) ? JSON.stringify(before[key], null, 2) : '—'}</pre></div>
        <div><strong>After</strong><pre>{Object.hasOwn(after, key) ? JSON.stringify(after[key], null, 2) : '—'}</pre></div>
      </div>
    </div>)}
  </details>;
}

export default function ResearchSyncPanel({ hosted, accessKey, onOpenCase }: {
  hosted: boolean;
  accessKey: string;
  onOpenCase: (caseId: string, entryId: string) => void;
}) {
  const [base, setBase] = useState('');
  const [target, setTarget] = useState('');
  const [request, setRequest] = useState<SyncAuditQuery>({ offset: 0 });
  const [report, setReport] = useState<SyncAudit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams();
    if (request.base) params.set('base', request.base);
    if (request.target) params.set('target', request.target);
    if (request.offset) params.set('offset', String(request.offset));
    if (request.expect) params.set('expect', request.expect);
    setLoading(true);
    setError('');
    fetch(`${syncAuditPath}?${params}`, { signal: abort.signal, cache: 'no-store',
      headers: hosted ? undefined : { Authorization: `Bearer ${accessKey}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? 'The synchronization report is unavailable.');
        if (!abort.signal.aborted) setReport(data);
      })
      .catch(error => { if (!abort.signal.aborted) setError(error instanceof Error ? error.message : 'The synchronization report is unavailable.'); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [request, hosted, accessKey]);

  const comparison = report?.comparison;
  const snapshots = [...new Set(report?.history.flatMap(event => event.previous ? [event.active, event.previous] : [event.active]))];
  const differenceCount = comparison?.totals.filter(item => item.change !== 'unchanged').reduce((sum, item) => sum + item.total, 0) ?? 0;
  const compare = () => setRequest({ base: base || undefined, target: target || undefined, offset: 0 });
  function page(offset: number) {
    if (!comparison) return;
    const working = request.target === 'working';
    setRequest({ base: comparison.base ?? 'none', target: working ? 'working' : comparison.target, offset,
      expect: working ? comparison.target : undefined });
  }

  return <section className="research-sync-panel" aria-label="Synchronization diagnostics">
    <form className="typed-editor" onSubmit={event => { event.preventDefault(); compare(); }}>
      <label>Baseline snapshot<select value={base} onChange={event => setBase(event.target.value)}>
        <option value="">Automatic baseline</option><option value="none">Empty index</option>
        {snapshots.map(snapshot => <option key={snapshot} value={snapshot}>{shortHash(snapshot)}</option>)}
      </select></label>
      <label>Compare with<select value={target} onChange={event => setTarget(event.target.value)}>
        <option value="">Active snapshot</option>{!hosted && <option value="working">Working sources</option>}
        {snapshots.filter(snapshot => snapshot !== report?.active).map(snapshot => <option key={snapshot} value={snapshot}>{shortHash(snapshot)}</option>)}
        {report?.staged.map(snapshot => <option key={snapshot.sha256} value={snapshot.sha256}>Staged {shortHash(snapshot.sha256)}</option>)}
      </select></label>
      <button className="button primary" type="submit" disabled={loading}>Compare</button>
    </form>
    {loading && <p role="status">Checking synchronization…</p>}
    {error && <p className="notice danger-notice" role="alert">{error}</p>}
    {report && <>
      <dl className="research-hit-context">
        <div><dt>Active snapshot</dt><dd>{report.active ? <code title={report.active}>{shortHash(report.active)}</code> : 'Awaiting first sync'}</dd></div>
        <div><dt>Last successful sync</dt><dd>{time(report.lastSuccessfulAt)}</dd></div>
      </dl>
      {report.activeManifest && !comparison && <SourceComparison before={null} after={report.activeManifest}/>}
      {!!report.staged.length && <details><summary>Staged snapshots ({report.staged.length})</summary><ul>
        {report.staged.map(item => <li key={item.sha256}><code title={item.sha256}>{shortHash(item.sha256)}</code>
          {' · '}{item.indexed} of {item.expected} expected records</li>)}
      </ul></details>}
      {!!report.history.length && <details><summary>Activation history</summary><ul>
        {report.history.map(event => <li key={event.id}>{time(event.recordedAt)}{' · '}{event.action === 'sync' ? 'Synchronized' : 'Rolled back'}{' · '}
          <code title={event.previous ?? undefined}>{shortHash(event.previous)}</code>{' → '}<code title={event.active}>{shortHash(event.active)}</code>
        </li>)}
      </ul></details>}
      <details><summary>Unresolved case references ({report.unresolved.total})</summary>
        {!!report.unresolved.links.length && <ul>{report.unresolved.links.map(link => <li key={`${link.entryId}:${link.relation}:${link.ordinal}`}>
          <button className="button" type="button" onClick={() => onOpenCase(link.caseId, link.entryId)}>{link.caseTitle ?? link.caseId} · {link.entryTitle ?? link.entryId}</button>
          {' · '}{link.relation}{' · '}<code>{link.sourceValue}</code>
        </li>)}</ul>}
      </details>
      {report.error && <p role="alert" className="notice danger-notice">
        <strong>{report.error.kind === 'conflict' ? 'Conflicting definitions' : 'Validation failed'}</strong>{' · '}{report.error.message}
      </p>}
    </>}
    {comparison && !error && <>
      <h3>{snapshotState[comparison.state]}</h3>
      <p><code title={comparison.base ?? undefined}>{shortHash(comparison.base)}</code>{' → '}
        <code title={comparison.target}>{shortHash(comparison.target)}</code></p>
      {comparison.state === 'proposed' && <p role="status">Working sources differ from the active snapshot. Review this plan before publishing.</p>}
      <SourceComparison before={comparison.baseManifest} after={comparison.targetManifest}/>
      <div className="table-wrap"><table><thead><tr><th>Research records</th>{Object.values(labels).map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{[...new Set(comparison.totals.map(item => item.kind))].map(kind => <tr key={kind}>
          <th scope="row">{kindLabel(kind)}</th>{Object.keys(labels).map(change => <td key={change}>
            {comparison.totals.find(item => item.kind === kind && item.change === change)?.total ?? 0}</td>)}
        </tr>)}</tbody>
      </table></div>
      {!differenceCount && <p>The compared snapshots contain the same record revisions.</p>}
      {comparison.records.map(record => <ResearchChange key={`${comparison.target}:${record.kind}:${record.id}`} record={record}/>)}
      {differenceCount > comparison.pageSize && <div className="button-row" aria-label="Revision pages">
        <button type="button" className="button" disabled={loading || !comparison.offset}
          onClick={() => page(Math.max(0, comparison.offset - comparison.pageSize))}>Previous</button>
        <span>{comparison.offset + 1}–{comparison.offset + comparison.records.length} of {differenceCount}</span>
        <button type="button" className="button" disabled={loading || comparison.offset + comparison.pageSize >= differenceCount}
          onClick={() => page(comparison.offset + comparison.pageSize)}>Next</button>
      </div>}
    </>}
  </section>;
}
