import { artifactDigest } from './artifact';
import { archiveFilename, caseBackupFormat, isCaseSnapshot, type CaseArchiveChange, type CaseArchiveHistory, type CaseArchivePlan } from './case-archive-contract';
import queries from './case-archive-queries.json';
import { canonicalCaseRecord } from './d1-cases';
import { archiveRecordKey, indexCaseArchive, type ArchiveLink, type ArchivePlacement } from './case-archive-index';
import { ResearchRequestError, type ResearchDatabase, type ResearchSession } from './d1-workspace';

const stale = 'The active case snapshot changed. Review the restore again.';
const corrupt = 'The case snapshot failed archive verification.';
export const activeCaseSnapshot = async (db: ResearchSession) => (await db.prepare('SELECT sha256 FROM current_snapshot').first<{ sha256: string }>())?.sha256 ?? null;

export async function readArchivePlacements(db: ResearchSession, snapshot: string | null) {
  const rows = await db.prepare(`SELECT s.kind, s.source_id AS id, s.ordinal, s.parent_kind AS parentKind, s.parent_id AS parentId,
    v.error_code AS code, v.psq_step AS step, v.body, v.revision
    FROM snapshot_records AS s JOIN record_revisions AS v USING (kind, source_id, revision) WHERE s.snapshot=?`)
    .bind(snapshot).all<ArchivePlacement>();
  return rows.results;
}

async function archiveBytes(db: ResearchSession, snapshot: string) {
  const row = await db.prepare(queries.archived).bind(snapshot).first<{ raw: number[] | Uint8Array; format: string }>();
  if (!row) throw new ResearchRequestError(404, 'The requested case archive is unavailable.');
  const bytes = Uint8Array.from(row.raw);
  if (row.format !== caseBackupFormat || await artifactDigest(bytes.buffer) !== snapshot) throw new Error(corrupt);
  return bytes;
}

function decodeBackup(bytes: Uint8Array): unknown {
  // The CLI may have archived an older backup with a UTF-16 BOM.
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
    bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return JSON.parse(new TextDecoder(encoding, { fatal: true }).decode(bytes));
}

async function verifyCaseArchive(db: ResearchSession, target: string) {
  const [bytes, records, indexedLinks] = await Promise.all([
    archiveBytes(db, target),
    readArchivePlacements(db, target),
    db.prepare(`SELECT entry_id AS entryId, relation, ordinal, source_value AS value,
      target_kind AS targetKind, target_id AS targetId FROM evidence_links WHERE snapshot=?`)
      .bind(target).all<ArchiveLink>(),
  ]);
  const { placements, links } = await indexCaseArchive(decodeBackup(bytes));
  if (placements.length !== records.length) throw new Error(corrupt);
  const indexed = new Map(records.map(record => [archiveRecordKey(record), record]));
  const encoder = new TextEncoder();
  await Promise.all(placements.map(async ({ revision: _expectedRevision, body, ...placement }) => {
    const indexedRecord = indexed.get(archiveRecordKey(placement));
    if (!indexedRecord) throw new Error(corrupt);
    const { revision, body: recordBody, ...storedPlacement } = indexedRecord;
    if (canonicalCaseRecord(storedPlacement) !== canonicalCaseRecord(placement) ||
      canonicalCaseRecord(JSON.parse(recordBody)) !== body ||
      await artifactDigest(encoder.encode(recordBody).buffer) !== revision) throw new Error(corrupt);
  }));
  const expectedLinks = new Set(links.map(canonicalCaseRecord));
  if (indexedLinks.results.length !== expectedLinks.size ||
    indexedLinks.results.some(link => !expectedLinks.delete(canonicalCaseRecord(link)))) throw new Error(corrupt);
}

export async function readCaseArchive(database: ResearchDatabase, params: URLSearchParams) {
  const snapshot = params.get('snapshot');
  const operation = params.get('operation');
  if ((operation === null ? snapshot !== null : !isCaseSnapshot(snapshot) || !['download', 'preview'].includes(operation)) ||
      [...params.keys()].some(key => key !== 'snapshot' && key !== 'operation')) {
    throw new ResearchRequestError(400, 'Select a valid case snapshot.');
  }
  const db = database.withSession('first-primary');
  if (operation === 'download' && snapshot) {
    return new Response(await archiveBytes(db, snapshot), { headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${archiveFilename(snapshot)}"`,
    } });
  }
  const active = await activeCaseSnapshot(db);
  if (operation === 'preview' && snapshot) {
    await verifyCaseArchive(db, snapshot);
    const { results } = await db.prepare(queries.changes).bind(active, snapshot)
      .all<Omit<CaseArchiveChange, 'records'> & { records: string }>();
    const changes = results.map(change => ({ ...change, records: JSON.parse(change.records) as CaseArchiveChange['records'] }));
    return Response.json({ activeBefore: active, target: snapshot, changes } satisfies CaseArchivePlan);
  }
  const { results: archives } = await db.prepare(queries.history).all<CaseArchiveHistory['archives'][number]>();
  return Response.json({ active, archives } satisfies CaseArchiveHistory);
}

export async function restoreHostedCaseArchive(database: ResearchDatabase, command: unknown) {
  if (!command || typeof command !== 'object' || Object.keys(command).sort().join(',') !== 'expectedActive,target' ||
    !('target' in command) || !isCaseSnapshot(command.target) || !('expectedActive' in command) ||
    (command.expectedActive !== null && !isCaseSnapshot(command.expectedActive))) {
    throw new ResearchRequestError(422, 'Review an archived snapshot before restoring it.');
  }
  const db = database.withSession('first-primary');
  const { expectedActive, target } = command;
  const active = await activeCaseSnapshot(db);
  if (active !== expectedActive) throw new ResearchRequestError(409, stale);
  await verifyCaseArchive(db, target);
  if (active !== target) {
    // A stale head yields no row and cannot activate the snapshot.
    const mutation = db.prepare(`INSERT INTO migration_history(action, previous, active)
      SELECT 'rollback', ?, ? WHERE (SELECT sha256 FROM current_snapshot) IS ? RETURNING active`);
    const updated = await mutation.bind(active, target, active).first<{ active: string }>();
    if (!updated) throw new ResearchRequestError(409, stale);
  }
  return { activeBefore: active, active: target };
}
