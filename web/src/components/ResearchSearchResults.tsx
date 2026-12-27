import { researchScopes, type ResearchHit, type ResearchSearch } from '../research/search-contract';

export type ResearchResults = ResearchSearch & { hits: ResearchHit[] };

export default function ResearchSearchResults({ results, busy, onCase, onComponent, onError, onFirmware }: {
  results: ResearchResults;
  busy: boolean;
  onCase: (caseId: string, entryId?: string) => void;
  onComponent: (componentId: string) => void;
  onError: (code: string) => void;
  onFirmware: (fingerprint: string) => void;
}) {
  const groups = new Map<ResearchHit['kind'], ResearchHit[]>();
  for (const hit of results.hits) {
    const group = groups.get(hit.kind) ?? [];
    group.push(hit);
    groups.set(hit.kind, group);
  }
  return <section className="card research-search-results" aria-label="Research search results">
    <h2>Search results</h2>
    {!groups.size && <p>No records matched “{results.text}” in {researchScopes[results.scope].toLowerCase()}.</p>}
    {[...groups].map(([kind, hits]) => <details key={kind} open>
      <summary>{researchScopes[kind]} <span className="muted">({hits[0].total})</span></summary>
      {hits[0].total > hits.length && <p className="muted">Showing {hits.length} of {hits[0].total}. Narrow your search to see more.</p>}
      <ul>{hits.map(hit => {
        const code = hit.context['Registry code'];
        const fingerprint = hit.context['Firmware fingerprint'];
        const parentId = hit.parentId;
        const relatedCodes = (hit.kind === 'hardware' || hit.kind === 'replay') ? hit.context['Diagnostic codes']?.split(',').filter(Boolean) ?? [] : [];
        const fields = Object.entries(hit.context).filter(([label, value]) => value !== null && value !== '' && label !== 'Diagnostic codes');
        return <li key={hit.id}>
          <strong>{hit.title}</strong> <span className="muted">· Matched {hit.matchedField.toLowerCase()}</span>
          {!!fields.length && <dl className="research-hit-context">{fields.map(([label, value]) => <div key={label}>
            <dt>{label}</dt><dd className={['Connections', 'Scope', 'Findings'].includes(label) ? 'research-board-notes' : undefined}>{value}</dd>
          </div>)}</dl>}
          {(hit.kind === 'case' || hit.kind === 'reference') && <button className="button" type="button" disabled={busy} onClick={() => onCase(hit.id)}>Open record</button>}
          {hit.kind === 'entry' && parentId && <button className="button" type="button" disabled={busy} onClick={() => onCase(parentId, hit.id)}>Open observation</button>}
          {hit.kind === 'component' && <button className="button" type="button" disabled={busy} onClick={() => onComponent(hit.id)}>Open component</button>}
          {hit.kind === 'error' && code && <button className="button" type="button" disabled={busy} onClick={() => onError(code)}>Open diagnostic</button>}
          {hit.kind === 'psq' && fingerprint && <button className="button" type="button" disabled={busy} onClick={() => onFirmware(fingerprint)}>Open firmware image</button>}
          {!!relatedCodes.length && <div className="button-row">{relatedCodes.map(boardCode => <button className="button" key={boardCode}
            type="button" disabled={busy} onClick={() => onError(boardCode)}>Error <code>{boardCode}</code></button>)}</div>}
        </li>;
      })}</ul>
    </details>)}
  </section>;
}
