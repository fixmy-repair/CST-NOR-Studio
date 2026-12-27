import { artifactDigest, isShareableArtifact, type ArtifactMetadata } from './artifact';
import { ResearchRequestError, type ResearchDatabase } from './d1-workspace';
import { validateShareableBytes } from './shared-artifact';

type StoredObject = { size: number; checksums: { sha256?: ArrayBuffer } };
type ArtifactObject = Pick<ArtifactMetadata, 'size' | 'sha256'>;
export interface ArtifactBucket {
  head(key: string): Promise<StoredObject | null>;
  get(key: string): Promise<(StoredObject & { body: ReadableStream<Uint8Array> }) | null>;
  put(key: string, bytes: ArrayBuffer, options: { onlyIf: Headers; sha256: string }): Promise<StoredObject | null>;
}

const keyFor = (sha256: string) => `research-artifacts/sha256/${sha256}`;
const isDigest = (value: string) => /^[a-f0-9]{64}$/.test(value);
const isId = (value: string) => /^[\w.:-]{1,128}$/.test(value);
const unavailable = () => new ResearchRequestError(404, 'The shared artifact is unavailable.');

function matchesObject(object: StoredObject | null, artifact: ArtifactObject) {
  if (!object?.checksums.sha256 || object.size !== artifact.size) return false;
  return Array.from(new Uint8Array(object.checksums.sha256), byte => byte.toString(16).padStart(2, '0')).join('') === artifact.sha256;
}

export async function requireStoredArtifact(bucket: ArtifactBucket | undefined, artifact: ArtifactMetadata) {
  if (!bucket) throw new ResearchRequestError(503, 'Shared file storage is unavailable.');
  if (!matchesObject(await bucket.head(keyFor(artifact.sha256)), artifact)) {
    throw new ResearchRequestError(422, 'Upload the verified file before registering this shared artifact.');
  }
}

async function readUpload(request: Request, size: number) {
  const length = request.headers.get('Content-Length');
  if (length !== null && String(size) !== length) throw new ResearchRequestError(422, 'The upload size differs from the artifact size.');
  const reader = request.body?.getReader();
  if (!reader) throw new ResearchRequestError(422, 'Choose a file to upload.');
  const buffer = new Uint8Array(size);
  let offset = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    if (offset + next.value.length > size) {
      await reader.cancel();
      throw new ResearchRequestError(413, 'The upload exceeds the artifact size.');
    }
    buffer.set(next.value, offset);
    offset += next.value.length;
  }
  if (offset !== size) throw new ResearchRequestError(422, 'The upload size differs from the artifact size.');
  return buffer.buffer;
}

export async function storeSharedArtifact(database: ResearchDatabase, bucket: ArtifactBucket, request: Request, query: URLSearchParams) {
  const caseId = query.get('case') ?? '';
  const snapshot = query.get('snapshot') ?? '';
  const kind = query.get('kind') ?? '';
  const sha256 = query.get('sha256') ?? '';
  const size = Number(query.get('size'));
  if (!isId(caseId) || !isDigest(snapshot) || !isDigest(sha256) || !isShareableArtifact(kind, size)) {
    throw new ResearchRequestError(422, 'Select a valid case snapshot and an eligible artifact.');
  }
  if (request.headers.get('Content-Type') !== 'application/octet-stream') throw new ResearchRequestError(415, 'Artifact uploads require a binary file.');
  const db = database.withSession('first-primary');
  const scope = await db.prepare(`SELECT s.sha256 AS active, EXISTS(SELECT 1 FROM snapshot_records r
    WHERE r.snapshot=s.sha256 AND r.kind='case' AND r.source_id=?) AS present FROM current_snapshot s`)
    .bind(caseId).first<{ active: string; present: number }>();
  if (scope?.active !== snapshot) throw new ResearchRequestError(409, 'The case workspace changed. Refresh it before uploading this file.');
  if (!scope.present) throw new ResearchRequestError(404, 'The console case is unavailable.');
  const bytes = await readUpload(request, size);
  try {
    validateShareableBytes(kind, bytes);
  } catch (error) {
    throw new ResearchRequestError(422, error instanceof Error ? error.message : 'This artifact is ineligible for shared storage.');
  }
  if (await artifactDigest(bytes) !== sha256) throw new ResearchRequestError(422, 'The uploaded file has a different fingerprint.');
  const key = keyFor(sha256);
  const stored = await bucket.put(key, bytes, { onlyIf: new Headers({ 'If-None-Match': '*' }), sha256 }) ?? await bucket.head(key);
  if (!matchesObject(stored, { size, sha256 })) throw new ResearchRequestError(503, 'The shared file could not be verified in storage.');
}

export async function loadSharedArtifact(database: ResearchDatabase, bucket: ArtifactBucket, query: URLSearchParams) {
  const caseId = query.get('case') ?? '';
  const snapshot = query.get('snapshot') ?? '';
  const entryId = query.get('entry') ?? '';
  if (!isId(caseId) || !isId(entryId) || !isDigest(snapshot)) throw new ResearchRequestError(400, 'Select a case evidence record to download.');
  const row = await database.withSession('first-primary').prepare(`SELECT body
    FROM snapshot_records JOIN record_revisions USING (kind, source_id, revision)
    WHERE snapshot=? AND kind='entry' AND source_id=? AND parent_kind='case' AND parent_id=?
    AND EXISTS (SELECT 1 FROM migration_history WHERE active=snapshot)`)
    .bind(snapshot, entryId, caseId).first<{ body: string }>();
  if (!row) throw unavailable();
  const artifact = (JSON.parse(row.body) as { artifact?: ArtifactMetadata }).artifact;
  if (artifact?.storage !== 'shared' || !isDigest(artifact.sha256) || !isShareableArtifact(artifact.kind, artifact.size)) throw unavailable();
  const object = await bucket.get(keyFor(artifact.sha256));
  if (!object || !matchesObject(object, artifact)) {
    await object?.body.cancel();
    throw unavailable();
  }
  return new Response(object.body, { headers: {
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(artifact.size),
    'Content-Disposition': 'attachment',
  } });
}
