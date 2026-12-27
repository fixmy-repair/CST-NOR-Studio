import spec from './catalog-receipt-files.json';

export const publicWorkbenchOrigin = 'https://cst-nor-studio.newmecha.workers.dev';
export const catalogReceiptPath = '/catalog-release.json';
const catalogPaths = [...spec.generated, spec.repairContract].map(name => `src/generated/${name}`);
const decoderPaths = spec.decoder.map(name => `src/lib/${name}`);
export const receiptPaths = [...catalogPaths, ...decoderPaths].sort();
const sha256 = /^[a-f0-9]{64}$/;
const commitSha = /^[a-f0-9]{40}$/;

export type CatalogSource = { kind: 'github'; commit: string } | { kind: 'research-snapshot'; snapshot: string };
export type CatalogReceipt = { source: CatalogSource; files: Record<string, string>; indexSnapshotAtBuild?: string };
export type ReceiptState = { state: 'available'; receipt: CatalogReceipt } | { state: 'unavailable' | 'invalid'; receipt?: never };
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseCatalogReceipt(value: unknown): CatalogReceipt | undefined {
  if (!object(value) || value.version !== 1 || !object(value.source) || !object(value.files)) return;
  const { source, files, indexSnapshotAtBuild } = value;
  if (indexSnapshotAtBuild !== undefined && (typeof indexSnapshotAtBuild !== 'string' || !sha256.test(indexSnapshotAtBuild))) return;
  let sourceRef: CatalogSource;
  if (source.kind === 'github' && source.repository === spec.repository && typeof source.commit === 'string' && commitSha.test(source.commit)) {
    sourceRef = { kind: 'github', commit: source.commit };
  } else if (source.kind === 'research-snapshot' && typeof source.snapshot === 'string' && sha256.test(source.snapshot)
    && (indexSnapshotAtBuild === undefined || indexSnapshotAtBuild === source.snapshot)) {
    sourceRef = { kind: 'research-snapshot', snapshot: source.snapshot };
  } else return;
  if (Object.keys(files).length !== receiptPaths.length) return;
  for (const path of receiptPaths) {
    const fingerprint = files[path];
    if (typeof fingerprint !== 'string' || !sha256.test(fingerprint)) return;
  }
  return { source: sourceRef, files: files as Record<string, string>, indexSnapshotAtBuild };
}

export function catalogCommitUrl(commit: string) {
  return `https://github.com/${spec.repository}/tree/${commit}/web`;
}

export async function readCatalogReceipt(load: () => Promise<Response>): Promise<ReceiptState> {
  let response: Response;
  try {
    response = await load();
  } catch {
    return { state: 'unavailable' };
  }
  if (!response.ok) return { state: 'unavailable' };
  const cap = 64 * 1024;
  if (Number(response.headers.get('Content-Length')) > cap || !response.body) return { state: 'invalid' };
  try {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > cap) {
        await reader.cancel();
        return { state: 'invalid' };
      }
      text += decoder.decode(value, { stream: true });
    }
    const receipt = parseCatalogReceipt(JSON.parse(text + decoder.decode()));
    return receipt ? { state: 'available', receipt } : { state: 'invalid' };
  } catch {
    return { state: 'invalid' };
  }
}
