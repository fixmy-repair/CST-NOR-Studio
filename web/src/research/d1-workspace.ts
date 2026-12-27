import dashboardQueries from './dashboard-queries.json';
import { parseResearchSearch, type ResearchSearch } from './search-contract';
import { searchResearch } from './search';
import { readBoardEvidence, readErrorEvidence } from './error-evidence';

export interface ResearchStatement {
  bind(...values: unknown[]): ResearchStatement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
}

export interface ResearchSession { prepare(query: string): ResearchStatement; batch(statements: ResearchStatement[]): Promise<unknown> }
export interface ResearchDatabase { withSession(constraint: 'first-primary'): ResearchSession }

export class ResearchRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type WorkspaceQuery = { code?: string; caseId?: string; snapshot?: string; compareId?: string; search?: ResearchSearch };
type CaseRecord = { id: string; title: string; status?: string; edm?: string; model?: string; symptoms?: string };
type CaseEntry = { id: string; code: string; sequence: string };

export const normalizeHex = (value: string, digits: number) => {
  const hex = value.trim().replace(/^0x/i, '');
  return hex.length === digits && /^[\da-f]+$/i.test(hex) ? hex.toUpperCase() : undefined;
};

export function workspaceQuery(params: URLSearchParams): WorkspaceQuery {
  const code = params.get('code');
  const caseId = params.get('case');
  const snapshot = params.get('snapshot');
  const compareId = params.get('compare');
  const identifier = /^[\w.:-]{1,128}$/;
  if ((code !== null && !normalizeHex(code, 8)) || (caseId !== null && !identifier.test(caseId)) ||
      (snapshot !== null && (!caseId || !/^[\da-f]{64}$/.test(snapshot))) ||
      (compareId !== null && (!caseId || !identifier.test(compareId)))) {
    throw new ResearchRequestError(400, 'Enter a valid error code or select a case.');
  }
  try {
    return { code: code ? normalizeHex(code, 8) : undefined, caseId: caseId ?? undefined, snapshot: snapshot ?? undefined,
      compareId: compareId ?? undefined, search: parseResearchSearch(params.get('q'), params.get('scope')) };
  } catch (error) {
    throw new ResearchRequestError(400, error instanceof Error ? error.message : 'Enter a valid research query.');
  }
}

async function readCase(db: ResearchSession, snapshot: string | null, caseId: string) {
  const record = await db.prepare(`SELECT kind, body FROM snapshot_records JOIN record_revisions USING (kind, source_id, revision)
    WHERE snapshot=? AND source_id=? AND kind IN ('case','reference')`).bind(snapshot, caseId).first<{ kind: string; body: string }>();
  if (!record) throw new ResearchRequestError(404, 'The case is absent from the selected snapshot.');
  const [entries, history] = await Promise.all([
    db.prepare(`SELECT body FROM snapshot_records JOIN record_revisions USING (kind, source_id, revision)
      WHERE snapshot=? AND parent_kind=? AND parent_id=? ORDER BY ordinal`).bind(snapshot, record.kind, caseId).all<{ body: string }>(),
    db.prepare(`SELECT r.snapshot, mh.recorded_at, r.revision, v.body, e.source_id AS entry_id, e.revision AS entry_revision
      FROM migration_history AS mh JOIN snapshot_records AS r ON r.snapshot=mh.active
      JOIN record_revisions AS v USING (kind, source_id, revision)
      LEFT JOIN snapshot_records AS e ON e.snapshot=r.snapshot AND e.parent_kind=r.kind AND e.parent_id=r.source_id
      WHERE r.source_id=? AND r.kind IN ('case','reference') ORDER BY mh.id DESC, e.ordinal`).bind(caseId)
      .all<{ snapshot: string; recorded_at: string; revision: string; body: string; entry_id: string | null; entry_revision: string | null }>(),
  ]);
  const historical = new Map<string, { at: string; revision: string; body: string; entries: Map<string, string> }>();
  for (const item of history.results) {
    let event = historical.get(item.snapshot);
    if (!event) {
      event = { at: item.recorded_at, revision: item.revision, body: item.body, entries: new Map() };
      historical.set(item.snapshot, event);
    }
    if (item.entry_id && item.entry_revision) event.entries.set(item.entry_id, item.entry_revision);
  }
  let previous: string | undefined;
  const revisions = [];
  for (const [snapshot, event] of historical) {
    const comparison = JSON.stringify([event.revision, [...event.entries]]);
    if (previous === comparison) continue;
    previous = comparison;
    const body = JSON.parse(event.body) as CaseRecord;
    revisions.push({ snapshot, at: event.at, title: body.title, status: body.status ?? '', entries: event.entries.size });
  }
  return { ...(JSON.parse(record.body) as CaseRecord), kind: record.kind, snapshot, history: revisions,
    entries: entries.results.map(item => JSON.parse(item.body) as CaseEntry) };
}

async function lookupError(db: ResearchSession, code: string, researchSnapshot: string | null, caseSnapshot: string | null) {
  if (!researchSnapshot) throw new ResearchRequestError(422, 'Synchronize the diagnostic research before querying the index.');
  const [definitions, replays] = await Promise.all([
    db.prepare(`SELECT document FROM research_snapshot_entries JOIN research_revisions USING (kind, entity_key, revision)
      WHERE snapshot=? AND kind='error'`).bind(researchSnapshot).all<{ document: string }>(),
    db.prepare(`SELECT entity_key, document FROM research_snapshot_entries JOIN research_revisions USING (kind, entity_key, revision)
      WHERE snapshot=? AND kind='replay' ORDER BY entity_key`).bind(researchSnapshot).all<{ entity_key: string; document: string }>(),
  ]);
  const matches = (code: string, item: { code: string; mask: string }) => ((parseInt(code, 16) & parseInt(item.mask, 16)) >>> 0) === parseInt(item.code, 16);
  const specificity = (mask: string) => parseInt(mask, 16).toString(2).replace(/0/g, '').length;
  const found = definitions.results.map(row => JSON.parse(row.document) as { code: string; mask: string; replayKey?: string })
    .filter(item => matches(code, item)).sort((first, second) => specificity(second.mask) - specificity(first.mask));
  const replayKeys = new Set(found.flatMap(item => item.replayKey ? [item.replayKey] : []));
  const indexedReplays = new Map(replays.results.map(item =>
    [item.entity_key, JSON.parse(item.document) as { diagnosticCodes?: string[] }]));
  if ([...replayKeys].some(key => !indexedReplays.has(key))) throw new Error('Research replay is missing.');
  const linkedReplays = [...indexedReplays].filter(([key, replay]) => replayKeys.has(key) || replay.diagnosticCodes?.includes(code));
  const [evidence, boardEvidence] = await Promise.all([
    readErrorEvidence(db, caseSnapshot, researchSnapshot, observed => observed === code
      ? 'same code' : found.some(definition => matches(observed, definition)) ? 'same code family' : undefined),
    readBoardEvidence(db, researchSnapshot, link => matches(code, link)),
  ]);
  return { code, snapshot: researchSnapshot, definitions: found,
    replays: Object.fromEntries(linkedReplays),
    boardEvidence, ...evidence };
}

export async function readHostedWorkspace(database: ResearchDatabase, query: WorkspaceQuery) {
  const db = database.withSession('first-primary');
  const heads = await db.prepare(`SELECT (SELECT sha256 FROM current_snapshot) AS cases,
    (SELECT sha256 FROM current_research_snapshot) AS research,
    (SELECT recorded_at FROM migration_history ORDER BY id DESC LIMIT 1) AS last_import,
    (SELECT recorded_at FROM research_sync_history ORDER BY id DESC LIMIT 1) AS last_research`)
    .first<{ cases: string | null; research: string | null; last_import: string | null; last_research: string | null }>();
  if (!heads) throw new Error('Research database heads are missing.');
  const code = query.code ?? (heads.research && query.search && (query.search.scope === 'all' || query.search.scope === 'error')
    ? normalizeHex(query.search.text, 8) : undefined);
  const [counts, list, recent, supporting, manifest, selected, diagnostic, search] = await Promise.all([
    db.prepare('SELECT kind, count(*) AS count FROM snapshot_records WHERE snapshot=? GROUP BY kind').bind(heads.cases).all<{ kind: string; count: number }>(),
    db.prepare(dashboardQueries.cases).bind(heads.cases).all<{ codes: string; steps: string }>(),
    db.prepare(dashboardQueries.recentEvidence).bind(heads.cases).all(),
    db.prepare(`SELECT kind, body FROM snapshot_records JOIN record_revisions USING (kind, source_id, revision)
      WHERE snapshot=? AND kind IN ('component','template') ORDER BY kind, ordinal`).bind(heads.cases).all<{ kind: string; body: string }>(),
    db.prepare('SELECT manifest FROM research_snapshots WHERE sha256=?').bind(heads.research).first<{ manifest: string }>(),
    query.caseId ? readCase(db, query.snapshot ?? heads.cases, query.caseId) : null,
    code ? lookupError(db, code, heads.research, heads.cases) : null,
    query.search ? searchResearch(db, query.search, heads.cases, heads.research) : null,
  ]);
  const research = manifest ? JSON.parse(manifest.manifest) : {};
  let comparison = null;
  if (query.compareId) {
    if (selected?.kind !== 'case' || selected.id === query.compareId) throw new ResearchRequestError(422, 'Select two distinct console cases to compare.');
    const other = await readCase(db, heads.cases, query.compareId);
    if (other.kind !== 'case') throw new ResearchRequestError(422, 'Select two console cases to compare.');
    const shared = (field: 'code' | 'sequence', width: number) => {
      const values = new Set(other.entries.map(entry => normalizeHex(entry[field], width)));
      return [...new Set(selected.entries.map(entry => normalizeHex(entry[field], width)).filter(value => value && values.has(value)))].sort();
    };
    const { id, title, edm = '', model = '', status = '', symptoms = '', entries } = other;
    comparison = { case: { id, title, edm, model, status, symptoms }, entries: entries.length, codes: shared('code', 8), steps: shared('sequence', 4) };
  }
  return { caseSnapshot: heads.cases, researchSnapshot: heads.research, lastImportAt: heads.last_import, lastResearchSyncAt: heads.last_research,
    counts: Object.fromEntries(counts.results.map(row => [row.kind, row.count])), researchCounts: research.counts ?? {}, sources: research.sources ?? {},
    cases: list.results.map(row => ({ ...row, codes: JSON.parse(row.codes), steps: JSON.parse(row.steps) })),
    recentEvidence: recent.results, case: selected, comparison,
    components: supporting.results.filter(row => row.kind === 'component').map(row => JSON.parse(row.body)),
    templates: supporting.results.filter(row => row.kind === 'template').map(row => JSON.parse(row.body)), diagnostic, search };
}
