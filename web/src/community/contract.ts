import type { MeasurementReading } from '../research/measurement';
import type { RepairResult } from '../research/repair-validation';
import type { BenchComparisonData } from '../research/bench-comparison';

export { repairResults, type RepairResult } from '../research/repair-validation';

export const communityPath = '/__cst/community';
export const communityPhotoPath = `${communityPath}/photo/`;
export const communityPhotoLimit = 4;
export const communityPhotoBytes = 1024 * 1024;
export const communityPhotoDimension = 1600;
export const communityId = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
export const communityReportReasons = {
  spam: 'Spam', abuse: 'Harassment or abuse', privacy: 'Private information', incorrect: 'Inaccurate or misleading', other: 'Other',
} as const;
export const communityPageSize = 30;
export const communityUartBatchLimit = 64;
export const communityCaseStatuses = ['Investigating', 'Testing', 'Resolved', 'Unresolved', 'Archived', 'Open', 'Inconclusive'] as const;
export const recordKinds = {
  log: 'UART / EMC', measurement: 'Measurement', evidence: 'Evidence',
  hypothesis: 'Hypothesis', repair: 'Repair', validation: 'Validation', diagnosis: 'Diagnosis',
} as const;
export type RecordKind = keyof typeof recordKinds;

export type DiagnosticSearch = { code?: string; mask?: string; sequence?: string; board?: string };

export { maxMeasurementReadings, measurementUnits, type MeasurementReading } from '../research/measurement';

export function communityCaseLink(caseId: string, recordId?: string) {
  const query = new URLSearchParams({ case: caseId });
  if (recordId) query.set('record', recordId);
  return `/?${query}#research`;
}

export const comparisonModes = { all: 'Shared diagnostics', pair: 'Code and PSQ step', code: 'Error code', sequence: 'PSQ step' } as const;
export type ComparisonMode = keyof typeof comparisonModes;
export type ComparisonSelection = { left: string; right: string; mode: ComparisonMode };

export function communityComparisonLink(left: string, right: string, mode: ComparisonMode) {
  const query = new URLSearchParams({ compare: left, with: right });
  if (mode !== 'all') query.set('match', mode);
  return `/?${query}#research`;
}

export function recordedCode(raw: string | null) {
  const code = raw?.trim().replace(/^0x/i, '').toUpperCase();
  return code && /^[A-F0-9]{8}$/.test(code) && code !== '00000000' && code !== 'FFFFFFFF' ? code : null;
}

export function recordedSequence(raw: string | null) {
  const step = raw?.trim().replace(/^(?:PSQ\s+)?(?:0x)?/i, '').toUpperCase();
  return step && /^[A-F0-9]{4}$/.test(step) ? step : null;
}

export function recordedBoard(raw: string | null) {
  const board = /^(EDM|BDM|USM)[- ]?([0-9]{2}[0-9X][A-Z]?)$/i.exec(raw?.trim() ?? '');
  return board ? `${board[1]}-${board[2]}`.toUpperCase() : null;
}

export function codeRange(code: string, mask: string) {
  if (!/^[\dA-F]{8}$/.test(mask)) return null;
  const variable = ~Number.parseInt(mask, 16) >>> 0;
  if (variable === 0xFFFFFFFF || (variable & (variable + 1)) !== 0) return null;
  const lower = Number.parseInt(code, 16) & ~variable;
  const hex = (value: number) => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return { lower: hex(lower), upper: hex(lower | variable) };
}

export interface CommunityCase {
  id: string;
  title: string;
  board: string;
  model: string;
  symptoms: string;
  status: string;
  createdAt: string;
  records: number;
  edition?: string;
  boardNotes?: string;
  code?: string | null;
  sequence?: string | null;
  codes?: string[];
  sequences?: string[];
}

export type CommunityCaseLink = Pick<CommunityCase, 'id' | 'title'>;

export interface ArchivedEvidenceLink {
  id: string;
  title: string;
  relation: 'related' | 'supports' | 'contradicts' | 'supersedes';
  direction: 'outgoing' | 'incoming';
}

export interface CommunityRecord {
  photoIds?: string[];
  id: string;
  kind: RecordKind;
  title: string;
  notes: string;
  code: string;
  sequence: string;
  socTemperatureC?: number | null;
  ambientTemperatureC?: number | null;
  classification: string;
  source: string;
  relatedId: string | null;
  relatedTitle: string | null;
  relation: '' | 'supports' | 'contradicts';
  archiveLinks: ArchivedEvidenceLink[];
  superseded: 0 | 1;
  createdAt: string;
  votes: number;
  voted: number;
  result: RepairResult | '';
  verification: string;
  measurements: MeasurementReading[];
  validatesRepair: string | null;
  validatesTitle: string | null;
  validations: { id: string; title: string; result: RepairResult }[];
}

export interface CommunityOverview {
  cases: CommunityCase[];
  counts: { cases: number; records: number; repairs: number };
  more: boolean;
  matching?: number;
  caseStatusCounts?: { investigating: number; resolved: number };
  recentEvidence?: { id: string; caseId: string; caseTitle: string; title: string; kind: RecordKind; createdAt: string }[];
}

export interface CommunityCaseDetail {
  photoIds?: string[];
  reportSitekey?: string;
  case: CommunityCase;
  diagnosis: Pick<CommunityRecord, 'title' | 'notes'> | null;
  records: CommunityRecord[];
  more: boolean;
  offset: number;
  focusRecord: string | null;
}

export type CommunityEvidenceHit = Pick<CommunityRecord,
  'id' | 'kind' | 'title' | 'code' | 'sequence' | 'source' | 'classification' | 'createdAt' | 'superseded'> & {
  caseId: string;
  caseTitle: string;
  board: string;
};

export interface CommunityEvidencePage {
  records: CommunityEvidenceHit[];
  more: boolean;
}

export interface CommunityCaseMatchPage {
  records: (CommunityEvidenceHit & { stepMatch: number })[];
  more: boolean;
}

export interface CommunityMeasurementHit extends CommunityEvidenceHit {
  notes: string;
  measurements: MeasurementReading[];
  diagnostic: { id: string; code: string; sequence: string; relation: 'recorded' | 'linked' | 'same case' } | null;
}

export interface CommunityMeasurementPage {
  records: CommunityMeasurementHit[];
  more: boolean;
}

export interface CommunityRepairHit extends CommunityEvidenceHit {
  result: RepairResult | '';
  verification: string;
  notes: string;
  diagnostic: {
    id: string;
    title: string;
    code: string;
    sequence: string;
    relation: 'direct' | 'related' | 'supports' | 'contradicts';
  } | null;
}

export interface CommunityRepairPage {
  records: CommunityRepairHit[];
  more: boolean;
}

export type ComparisonRecord = Pick<CommunityRecord,
  'id' | 'kind' | 'title' | 'code' | 'sequence' | 'source' | 'classification' | 'createdAt' | 'superseded' | 'result'>;

export interface CommunityComparison {
  cases: [CommunityCase, CommunityCase];
  bench: BenchComparisonData;
  shared: {
    code: string;
    sequence: string;
    leftRecord: string;
    rightRecord: string;
    leftEvidence: ComparisonRecord;
    rightEvidence: ComparisonRecord;
  }[];
  more: boolean;
}
