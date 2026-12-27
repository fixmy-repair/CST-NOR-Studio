export const communityPath = '/__cst/community';
export const communityId = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
export const recordKinds = {
  log: 'UART / EMC', measurement: 'Measurement', evidence: 'Evidence',
  hypothesis: 'Hypothesis', repair: 'Repair', diagnosis: 'Diagnosis',
} as const;
export type RecordKind = keyof typeof recordKinds;

export interface CommunityCase {
  id: string;
  title: string;
  board: string;
  model: string;
  symptoms: string;
  status: string;
  createdAt: string;
  records: number;
}

export interface CommunityRecord {
  id: string;
  kind: RecordKind;
  title: string;
  notes: string;
  code: string;
  sequence: string;
  classification: string;
  source: string;
  relatedId: string | null;
  relatedTitle: string | null;
  relation: '' | 'supports' | 'contradicts';
  archiveLinks: { id: string; title: string; relation: 'related' | 'supersedes' }[];
  createdAt: string;
  votes: number;
  voted: number;
}

export interface CommunityOverview {
  cases: CommunityCase[];
  counts: { cases: number; records: number; repairs: number; backed: number };
  more: boolean;
}

export interface CommunityCaseDetail {
  case: CommunityCase;
  diagnosis: Pick<CommunityRecord, 'title' | 'notes'> | null;
  records: CommunityRecord[];
  more: boolean;
}
