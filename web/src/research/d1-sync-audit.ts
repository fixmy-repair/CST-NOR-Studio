import { artifactDigest } from './artifact';
import { ResearchRequestError, type ResearchDatabase, type ResearchSession } from './d1-workspace';
import type { SyncAudit, SyncAuditQuery, SyncChange, SyncEvent, SyncManifest, SyncTally } from './sync-audit-contract';
import spec from './sync-audit-queries.json';

const hash = /^[a-f0-9]{64}$/;
const statement = (key: keyof typeof spec) => {
  const value = spec[key];
  if (typeof value === 'number') throw new Error('The synchronization query is missing.');
  return Array.isArray(value) ? value.join('\n') : value;
};

export function syncAuditQuery(params: URLSearchParams): SyncAuditQuery {
  const base = params.get('base');
  const target = params.get('target');
  const offsetText = params.get('offset') ?? '0';
  const offset = Number(offsetText);
  if ((base !== null && base !== 'none' && !hash.test(base)) || (target !== null && !hash.test(target)) ||
      !/^\d+$/.test(offsetText) || offset > 0x7fffffff) {
    throw new ResearchRequestError(400, 'Select valid research snapshots and a nonnegative page offset.');
  }
  return { base: base ?? undefined, target: target ?? undefined, offset };
}

async function loadManifest(db: ResearchSession, snapshot: string | null): Promise<SyncManifest | null> {
  if (!snapshot) return null;
  const row = await db.prepare(statement('manifest')).bind(snapshot).first<{ manifest: string }>();
  if (!row) throw new ResearchRequestError(404, 'The research snapshot is unavailable.');
  if (await artifactDigest(new TextEncoder().encode(row.manifest).buffer) !== snapshot) {
    throw new ResearchRequestError(422, 'The research snapshot manifest failed its fingerprint check.');
  }
  const manifest = JSON.parse(row.manifest) as SyncManifest & { format?: unknown };
  if (manifest.format !== 'cst-research-index-v1' || !manifest.counts) throw new ResearchRequestError(422, 'Unsupported research manifest.');
  return manifest;
}

async function loadBaseline(db: ResearchSession, snapshot: string | null) {
  const manifest = await loadManifest(db, snapshot);
  if (snapshot && !await db.prepare(statement('previous')).bind(snapshot).first()) {
    throw new ResearchRequestError(422, 'Choose a baseline that has been activated.');
  }
  return manifest;
}

export async function readHostedSyncAudit(database: ResearchDatabase, query: SyncAuditQuery): Promise<SyncAudit> {
  const db = database.withSession('first-primary');
  const [caseHead, history, staged, lastSuccessful] = await Promise.all([
    db.prepare('SELECT sha256 FROM current_snapshot').first<{ sha256: string }>(),
    db.prepare(statement('history')).bind(spec.historySize).all<SyncEvent>(),
    db.prepare(statement('staged')).bind(spec.historySize).all<SyncAudit['staged'][number]>(),
    db.prepare("SELECT recorded_at FROM research_sync_history WHERE action='sync' ORDER BY id DESC LIMIT 1").first<{ recorded_at: string }>(),
  ]);
  const active = history.results[0]?.active ?? null;
  const caseSnapshot = caseHead?.sha256 ?? null;
  const [activeManifest, unresolvedCount, unresolvedLinks] = await Promise.all([
    loadManifest(db, active),
    db.prepare(statement('unresolvedCount')).bind(caseSnapshot).first<{ total: number }>(),
    db.prepare(statement('unresolved')).bind(caseSnapshot, spec.referenceSize).all<SyncAudit['unresolved']['links'][number]>(),
  ]);
  const report: SyncAudit = { active, caseSnapshot, activeManifest, history: history.results, lastSuccessfulAt: lastSuccessful?.recorded_at ?? null,
    staged: staged.results, unresolved: { total: unresolvedCount?.total ?? 0, links: unresolvedLinks.results }, comparison: null, error: null };
  const target = query.target ?? active;
  if (!target) return report;
  const [targetManifest, activated] = await Promise.all([
    target === active ? activeManifest! : loadManifest(db, target),
    db.prepare(statement('previous')).bind(target).first<{ previous: string | null }>(),
  ]);
  if (!targetManifest) throw new ResearchRequestError(404, 'The research snapshot is unavailable.');
  const state = target === active ? 'active' : activated ? 'archived' : 'staged';
  if (state === 'staged') {
    const count = await db.prepare('SELECT count(*) AS total FROM research_snapshot_entries WHERE snapshot=?').bind(target).first<{ total: number }>();
    const expected = Object.values(targetManifest.counts ?? {}).reduce((sum, value) => sum + value, 0);
    if (count?.total !== expected) {
      report.error = { kind: 'validation', message: `The staged snapshot contains ${count?.total ?? 0} of ${expected} expected records.` };
      return report;
    }
  }
  const base = query.base === 'none' ? null : query.base ?? (activated ? activated.previous : active);
  const [baseManifest, totals, records] = await Promise.all([
    base === active ? activeManifest : loadBaseline(db, base),
    db.prepare(`${statement('difference')}\n${statement('differenceTotals')}`).bind(base, target).all<SyncTally>(),
    db.prepare(`${statement('difference')}\n${statement('differencePage')}`).bind(base, target, spec.pageSize, query.offset).all<SyncChange>(),
  ]);
  report.comparison = { base, target, state, baseManifest, targetManifest, totals: totals.results, records: records.results,
    offset: query.offset, pageSize: spec.pageSize };
  return report;
}
