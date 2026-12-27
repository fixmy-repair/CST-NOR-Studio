export const communityPath = '/__cst/community';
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
  createdAt: string;
  records: number;
}

export interface CommunityRecord {
  id: string;
  kind: RecordKind;
  title: string;
  notes: string;
  code: string;
  source: string;
  relatedId: string | null;
  relatedTitle: string | null;
  relation: '' | 'supports' | 'contradicts';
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
