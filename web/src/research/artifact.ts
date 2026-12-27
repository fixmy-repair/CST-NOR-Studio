import schema from './case-schema.json';

export interface ArtifactMetadata {
  kind: string;
  filename: string;
  size: number;
  sha256: string;
  source: string;
  acquiredAt: string;
  createdOn?: string;
  storage?: 'shared';
  parent?: { entryId: string; sha256: string };
  delta?: { sha256: string; changedBytes: number; rangeCount: number };
}

export type ArtifactEntry = { id: string; artifact?: ArtifactMetadata };
export type ChangeRange = [offset: number, length: number];
export interface NorChangeManifest {
  format: 'cst-nor-artifact-diff-v1';
  before: { sha256: string; size: number };
  after: { sha256: string; size: number };
  changedBytes: number;
  ranges: ChangeRange[];
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const recognizedDate = (value: unknown, dayOnly = false) => {
  if (typeof value !== 'string') return false;
  const timestamp = dayOnly ? `${value}T00:00:00.000Z` : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp) || timestamp.startsWith('0000-')) return false;
  const parsed = new Date(timestamp);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === timestamp;
};

export const isNorArtifact = (kind: string) => schema.norArtifactKinds.includes(kind);
export const isShareableArtifact = (kind: string, size: number) =>
  schema.artifactKinds.includes(kind) && !isNorArtifact(kind) && positive(size) && size <= schema.sharedArtifactMaxBytes;

export function validateArtifact(input: unknown, entries: readonly { id: string; artifact?: unknown }[]): ArtifactMetadata {
  if (!isObject(input) || Object.keys(input).some(key => !['kind','filename','size','sha256','source','acquiredAt','createdOn','parent','delta','storage'].includes(key))) {
    throw new Error('The artifact metadata is invalid.');
  }
  const { kind, filename, size, sha256, source, acquiredAt, createdOn, parent, delta } = input;
  if (typeof kind !== 'string' || !schema.artifactKinds.includes(kind) || !positive(size) || !sha(sha256) ||
      !recognizedDate(acquiredAt) || (createdOn !== undefined && !recognizedDate(createdOn, true))) {
    throw new Error('Select a valid artifact type, fingerprint, size and acquisition date.');
  }
  if (Object.hasOwn(input, 'storage') && (input.storage !== 'shared' || !isShareableArtifact(kind, size))) {
    throw new Error('This artifact is ineligible for shared storage.');
  }
  for (const [field, value] of Object.entries({ filename, source })) {
    if (typeof value !== 'string' || !value.trim() || value.includes('\0') || [...value].length > schema.artifactTextLimits[field as 'filename' | 'source']) {
      throw new Error('An artifact needs its filename and source.');
    }
  }
  let original: ArtifactMetadata | undefined;
  if (parent !== undefined) {
    if (!isObject(parent) || Object.keys(parent).sort().join(',') !== 'entryId,sha256' || typeof parent.entryId !== 'string' || !sha(parent.sha256)) {
      throw new Error('The artifact parent reference is invalid.');
    }
    original = entries.find(entry => entry.id === parent.entryId)?.artifact as ArtifactMetadata | undefined;
    if (!original || original.sha256 !== parent.sha256) throw new Error('The artifact parent is absent or has a different fingerprint.');
  }
  if (kind === 'Modified NOR') {
    if (!original || !isNorArtifact(original.kind) || original.sha256 === sha256 || !isObject(delta) ||
        Object.keys(delta).sort().join(',') !== 'changedBytes,rangeCount,sha256' || !sha(delta.sha256) ||
        !positive(delta.changedBytes) || !positive(delta.rangeCount) || delta.rangeCount > delta.changedBytes ||
        delta.changedBytes > Math.max(original.size, size)) throw new Error('A modified NOR needs a different NOR parent and an exact change manifest.');
  } else if (delta !== undefined) {
    throw new Error('A NOR change manifest belongs to a modified NOR artifact.');
  }
  return input as unknown as ArtifactMetadata;
}

export async function artifactDigest(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function changedRanges(before: Uint8Array, after: Uint8Array): ChangeRange[] {
  const ranges: ChangeRange[] = [];
  const length = Math.max(before.length, after.length);
  let start = -1;
  for (let offset = 0; offset < length; offset++) {
    if (before[offset] !== after[offset]) {
      if (start < 0) start = offset;
    } else if (start >= 0) {
      ranges.push([start, offset - start]);
      start = -1;
    }
  }
  if (start >= 0) ranges.push([start, length - start]);
  return ranges;
}

export async function norChangeManifest(before: Blob, after: Blob, parent: Pick<ArtifactMetadata, 'sha256' | 'size'>,
  target: Pick<ArtifactMetadata, 'sha256' | 'size'>): Promise<NorChangeManifest> {
  const [oldBytes, newBytes] = await Promise.all([before.arrayBuffer(), after.arrayBuffer()]);
  const [oldHash, newHash] = await Promise.all([artifactDigest(oldBytes), artifactDigest(newBytes)]);
  if (oldHash !== parent.sha256 || before.size !== parent.size) throw new Error('The parent file does not match the registered NOR.');
  if (newHash !== target.sha256 || after.size !== target.size) throw new Error('The selected file does not match the registered modified NOR.');
  const ranges = changedRanges(new Uint8Array(oldBytes), new Uint8Array(newBytes));
  if (!ranges.length) throw new Error('The selected NOR is byte-for-byte identical to the parent.');
  return { format: 'cst-nor-artifact-diff-v1', before: { sha256: parent.sha256, size: parent.size }, after: { sha256: target.sha256, size: target.size },
    changedBytes: ranges.reduce((total, [, length]) => total + length, 0), ranges };
}
