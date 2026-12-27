export const syncAuditPath = '/__cst/research/synchronization';

export type SyncManifest = {
  counts?: Record<string, number>;
  sources?: Record<string, { sha256: string; lastCommit: string | null; matchesCommit: boolean }>;
  evidencePins?: Record<string, string>;
};
export type SyncEvent = { id: number; previous: string | null; active: string; action: 'sync' | 'rollback'; recordedAt: string };
export type SyncState = 'active' | 'archived' | 'staged' | 'proposed';
export type SyncDifference = 'added' | 'changed' | 'removed' | 'unchanged';
export type SyncTally = { kind: string; change: SyncDifference; total: number };
export type SyncChange = {
  kind: string; id: string; change: Exclude<SyncDifference, 'unchanged'>;
  beforeRevision: string | null; afterRevision: string | null;
  beforeDocument: string | null; afterDocument: string | null;
};
export type SyncAuditQuery = { base?: string; target?: string; offset: number; expect?: string };
export type SyncAudit = {
  active: string | null;
  caseSnapshot: string | null;
  activeManifest: SyncManifest | null;
  history: SyncEvent[];
  lastSuccessfulAt: string | null;
  staged: { sha256: string; indexed: number; expected: number }[];
  unresolved: { total: number; links: { caseId: string; caseTitle: string | null; entryId: string; entryTitle: string | null;
    relation: string; ordinal: number; sourceValue: string }[] };
  comparison: { base: string | null; target: string; state: SyncState; baseManifest: SyncManifest | null; targetManifest: SyncManifest;
    totals: SyncTally[]; records: SyncChange[]; offset: number; pageSize: number } | null;
  error: { kind: 'conflict' | 'validation'; message: string } | null;
};
