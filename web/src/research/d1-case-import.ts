import { artifactDigest } from './artifact';
import { caseBackupFormat, caseBackupMaxBytes, isCaseSnapshot, type CaseArchivePlan } from './case-archive-contract';
import { indexCaseArchive, planArchiveChanges } from './case-archive-index';
import { activeCaseSnapshot, readArchivePlacements, restoreHostedCaseArchive } from './d1-case-archive';
import { ResearchRequestError, type ResearchDatabase } from './d1-workspace';
import { requireStoredArtifact, type ArtifactBucket } from './r2-artifacts';

const stale = 'The active case snapshot changed. Preview the backup again.';

function importOptions(params: URLSearchParams) {
  const operation = params.get('operation');
  const target = params.get('snapshot');
  const active = params.get('expectedActive');
  if (operation === 'import-preview' && params.size === 1) return { apply: false } as const;
  if (operation === 'import' && params.size === 3 && isCaseSnapshot(target) && (active === 'none' || isCaseSnapshot(active))) {
    return { apply: true, target, active: active === 'none' ? null : active } as const;
  }
  throw new ResearchRequestError(400, 'Preview the selected backup before importing it.');
}

async function readBackup(request: Request) {
  if (request.headers.get('Content-Type') !== 'application/octet-stream') {
    throw new ResearchRequestError(415, 'Choose a JSON backup file.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ResearchRequestError(422, 'Choose a JSON backup file.');
  const oversized = () => new ResearchRequestError(413, 'The backup exceeds the case archive size limit.');
  if (Number(request.headers.get('Content-Length')) > caseBackupMaxBytes) {
    await reader.cancel();
    throw oversized();
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > caseBackupMaxBytes) {
      await reader.cancel();
      throw oversized();
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, position);
    position += chunk.byteLength;
  }
  return bytes;
}

function groups<T>(rows: T[], statementSize: number) {
  const result: T[][] = [];
  for (let position = 0; position < rows.length; position += statementSize) result.push(rows.slice(position, position + statementSize));
  return result;
}

// Bind values in groups below D1's SQL parameter limit. The archive, index and
// history events commit together, including when an active-head check fails.
function decimalIdentity(token: string) {
  const [base, exponent = '0'] = token.toLowerCase().split('e');
  const [whole, fraction = ''] = base.replace(/^-/, '').split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const scale = Number(exponent) - fraction.length + digits.length - significant.length;
  return Number.isSafeInteger(scale) ? `${base.startsWith('-') ? '-' : ''}${significant}e${scale}` : '';
}

function requireLosslessNumbers(source: string) {
  // JSON has already been parsed. Skip quoted keys and strings as complete tokens.
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/gs)) {
    if (token.startsWith('"')) continue;
    const number = Number(token);
    const identity = decimalIdentity(token);
    if (!Number.isFinite(number) || !identity || decimalIdentity(JSON.stringify(number)) !== identity) {
      throw new ResearchRequestError(422, 'The backup contains a number that cannot be indexed without losing precision.');
    }
  }
}

export async function importHostedCaseArchive(database: ResearchDatabase, request: Request, bucket?: ArtifactBucket) {
  const options = importOptions(new URL(request.url).searchParams);
  const bytes = await readBackup(request);
  const target = await artifactDigest(bytes.buffer);
  if (options.apply && options.target !== target) throw new ResearchRequestError(409, 'The backup differs from the previewed file.');
  const db = database.withSession('first-primary');
  const active = await activeCaseSnapshot(db);
  if (options.apply && active !== options.active) throw new ResearchRequestError(409, stale);

  let backup: unknown;
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    backup = JSON.parse(source);
  } catch {
    throw new ResearchRequestError(422, 'The backup must be valid UTF-8 JSON.');
  }
  requireLosslessNumbers(source);
  const jsonStatus = await db.prepare(`SELECT json_valid(?) AS valid,
    EXISTS(SELECT 1 FROM json_tree(CASE WHEN json_valid(?) THEN ? ELSE '{}' END)
      WHERE typeof(key)='text' GROUP BY parent,key HAVING count(*)>1) AS duplicates`)
    .bind(source, source, source).first<{ valid: number; duplicates: number }>();
  if (!jsonStatus?.valid) throw new ResearchRequestError(422, 'The backup JSON is nested too deeply.');
  if (jsonStatus.duplicates) throw new ResearchRequestError(422, 'The backup contains a duplicate JSON property.');

  let indexed: Awaited<ReturnType<typeof indexCaseArchive>>;
  try {
    indexed = await indexCaseArchive(backup, { importing: true });
    for (const artifacts of groups(indexed.shared, 4)) {
      await Promise.all(artifacts.map(artifact => requireStoredArtifact(bucket, artifact)));
    }
  } catch (error) {
    throw new ResearchRequestError(422, error instanceof Error ? error.message : 'The case backup failed validation.');
  }

  if (!options.apply) {
    const plan: CaseArchivePlan = {
      activeBefore: active, target, changes: planArchiveChanges(await readArchivePlacements(db, active), indexed.placements),
      unresolvedLinks: indexed.links.filter(link => !link.targetId).length,
    };
    return plan;
  }
  const alreadyArchived = await db.prepare('SELECT 1 FROM backups WHERE sha256=?').bind(target).first();
  if (alreadyArchived) return restoreHostedCaseArchive(database, { expectedActive: active, target });

  // Insert every parent before placing its entries. Historical revisions are reused.
  const revisions = groups(indexed.placements, 16).map(records => db.prepare(
    `INSERT INTO record_revisions VALUES ${records.map(() => '(?,?,?,?,?,?)').join(',')}
    ON CONFLICT(kind,source_id,revision) DO NOTHING`)
    .bind(...records.flatMap(item => [item.kind, item.id, item.revision, item.body, item.code, item.step])));
  const placements = [...indexed.placements.filter(item => item.kind !== 'entry'), ...indexed.placements.filter(item => item.kind === 'entry')];
  const records = groups(placements, 14).map(items => db.prepare(
    `INSERT INTO snapshot_records VALUES ${items.map(() => '(?,?,?,?,?,?,?)').join(',')}`)
    .bind(...items.flatMap(item => [target, item.kind, item.id, item.revision, item.parentKind, item.parentId, item.ordinal])));
  const links = groups(indexed.links, 14).map(items => db.prepare(
    `INSERT INTO evidence_links VALUES ${items.map(() => "(?,'entry',?,?,?,?,?,?)").join(',')}`)
    .bind(...items.flatMap(item => [target, item.entryId, item.relation, item.ordinal, item.value, item.targetKind, item.targetId])));
  try {
    await db.batch([
      db.prepare(`INSERT INTO backups VALUES (CASE WHEN (SELECT sha256 FROM current_snapshot) IS ? THEN ? ELSE NULL END,?,?)`)
        .bind(active, target, caseBackupFormat, bytes.buffer),
      ...revisions, ...records, ...links,
      db.prepare("INSERT INTO migration_history(action,previous,active) VALUES ('import',?,?)").bind(active, target),
    ]);
  } catch (error) {
    if (await activeCaseSnapshot(database.withSession('first-primary')) !== active) throw new ResearchRequestError(409, stale);
    throw error;
  }
  return { activeBefore: active, active: target };
}
