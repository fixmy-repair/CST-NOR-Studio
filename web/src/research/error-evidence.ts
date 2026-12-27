import queries from './error-evidence-query.json';
import schema from './case-schema.json';
import type { ResearchSession } from './d1-workspace';

export interface CodeObservation {
  caseId: string;
  entryId: string;
  code: string;
  psqStep: string | null;
  relationship: 'same code' | 'same code family';
}

export interface ObservationDetails {
  entryId: string;
  title: string;
  edm: string | null;
  symptoms: string | null;
  classification: string | null;
  firmware: string | null;
  component: string | null;
  location: string | null;
  outcome: string | null;
  norOffset: number | null;
}

export interface RelatedEvidence {
  matchId: string;
  targetKind: 'entry' | 'case' | 'reference' | 'component';
  id: string;
  caseId: string | null;
  relation: 'same case' | 'recorded link' | 'supersedes' | 'superseded by' |
    'supports' | 'supported by' | 'contradicts' | 'contradicted by';
  title: string;
  kind: string | null;
  classification: string | null;
  outcome: string | null;
}

export interface NorEvidenceField {
  offset: number;
  id: string;
  name: string;
  virtualOffset: string;
  width: string;
}

export interface ErrorEvidenceContext {
  caseObservations: CodeObservation[];
  referenceObservations: CodeObservation[];
  observationDetails: ObservationDetails[];
  relatedEvidence: RelatedEvidence[];
  norFields: NorEvidenceField[];
}

export interface BoardEvidence {
  id: string;
  board: string;
  reference: string;
  category: string;
  partId: string;
  sourcePath: string;
  sourceSha256: string;
  qualifications: string[];
  connections: { signal: string; route: string; net?: string }[];
  errorLinks: { code: string; mask: string; basis: string; evidence: string }[];
}

export async function readBoardEvidence(db: ResearchSession, snapshot: string, matches: (link: BoardEvidence['errorLinks'][number]) => boolean) {
  const rows = await db.prepare(queries.hardware.join('\n')).bind(snapshot).all<{ id: string; document: string }>();
  return rows.results.flatMap(row => {
    const mapping = JSON.parse(row.document) as Omit<BoardEvidence, 'id'>;
    const errorLinks = mapping.errorLinks.filter(matches);
    return errorLinks.length ? [{ ...mapping, id: row.id, errorLinks }] : [];
  });
}

export async function readErrorEvidence(
  db: ResearchSession,
  caseSnapshot: string | null,
  researchSnapshot: string,
  match: (code: string) => CodeObservation['relationship'] | undefined,
): Promise<ErrorEvidenceContext> {
  const result: ErrorEvidenceContext = { caseObservations: [], referenceObservations: [], observationDetails: [], relatedEvidence: [], norFields: [] };
  if (!caseSnapshot) return result;
  const entries = await db.prepare(queries.observations.join('\n')).bind(caseSnapshot)
    .all<{ source_id: string; parent_id: string; parent_kind: 'case' | 'reference'; error_code: string; psq_step: string | null }>();
  for (const row of entries.results) {
    const relationship = match(row.error_code);
    if (!relationship) continue;
    const observations = row.parent_kind === 'case' ? result.caseObservations : result.referenceObservations;
    observations.push({ caseId: row.parent_id, entryId: row.source_id, code: row.error_code, psqStep: row.psq_step, relationship });
  }
  const entryIds = [...result.caseObservations, ...result.referenceObservations].map(item => item.entryId);
  if (!entryIds.length) return result;
  const targets = JSON.stringify(entryIds);
  const [details, related] = await Promise.all([
    db.prepare(queries.details.join('\n')).bind(caseSnapshot, targets).all<ObservationDetails>(),
    db.prepare(queries.related.join('\n')).bind(caseSnapshot, targets).all<RelatedEvidence>(),
  ]);
  result.observationDetails = details.results;
  result.relatedEvidence = related.results;
  const offsets = [...new Set(details.results.flatMap(row => row.norOffset === null ? [] : [row.norOffset]))];
  if (offsets.length) {
    result.norFields = (await db.prepare(queries.norFields.join('\n'))
      .bind(JSON.stringify(offsets), researchSnapshot, schema.diagnosticCapture.norRecordBytes).all<NorEvidenceField>()).results;
  }
  return result;
}
