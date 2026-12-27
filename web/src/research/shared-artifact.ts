import { resemblesRawNor } from '../lib/nor-layout';
import { artifactDigest, isShareableArtifact, type ArtifactMetadata } from './artifact';

export const sharedArtifactPath = '/__cst/research/artifacts';

export function validateShareableBytes(kind: string, bytes: ArrayBuffer) {
  if (!isShareableArtifact(kind, bytes.byteLength)) throw new Error('This artifact is ineligible for shared storage.');
  if (resemblesRawNor(new Uint8Array(bytes))) throw new Error('This file matches a NOR image. Keep it in the browser.');
}

export async function uploadSharedArtifact(caseId: string, snapshot: string, artifact: ArtifactMetadata, file: File) {
  const query = new URLSearchParams({ case: caseId, snapshot, kind: artifact.kind, size: String(artifact.size), sha256: artifact.sha256 });
  return fetch(`${sharedArtifactPath}?${query}`, {
    method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
  });
}

export async function downloadSharedArtifact(caseId: string, snapshot: string, entryId: string, artifact: ArtifactMetadata) {
  const query = new URLSearchParams({ case: caseId, snapshot, entry: entryId });
  const response = await fetch(`${sharedArtifactPath}?${query}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('The shared file is unavailable.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== artifact.size || await artifactDigest(bytes) !== artifact.sha256) throw new Error('The shared file failed fingerprint verification.');
  return new Blob([bytes], { type: 'application/octet-stream' });
}
