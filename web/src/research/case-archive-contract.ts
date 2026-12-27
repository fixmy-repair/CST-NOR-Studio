import schema from './case-schema.json';

export const caseArchivePath = '/__cst/research/case-archive';
export const caseBackupMaxBytes = schema.caseBackupMaxBytes;
export const caseBackupFormat = 'ps5-research-studio-v1';

export interface CaseArchiveSummary {
  snapshot: string;
  at: string;
  action: 'import' | 'rollback';
  size: number;
}

export interface CaseArchiveHistory {
  active: string | null;
  archives: CaseArchiveSummary[];
}

export interface CaseArchiveChange {
  kind: 'case' | 'reference' | 'entry' | 'component' | 'template';
  added: number;
  changed: number;
  removed: number;
  records: { id: string; change: 'added' | 'changed' | 'removed'; title: string }[];
}

export interface CaseArchivePlan {
  activeBefore: string | null;
  target: string;
  changes: CaseArchiveChange[];
  unresolvedLinks?: number;
}

export const archiveFilename = (hash: string) => `cst-research-cases-${hash.slice(0, 12)}.json`;
export const isCaseSnapshot = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
