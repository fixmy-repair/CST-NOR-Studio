import { downloadBlob } from '../lib/download-blob';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { artifactDigest, isNorArtifact, isShareableArtifact, norChangeManifest, validateArtifact, type ArtifactEntry, type ArtifactMetadata } from '../research/artifact';
import { readVerifiedArtifact, storeVerifiedArtifacts } from '../research/artifact-vault';
import { validateShareableBytes } from '../research/shared-artifact';
import schema from '../research/case-schema.json';

export type ArtifactEvidence = { kind: 'Evidence'; title: string; classification: string; firmware: string; artifact: ArtifactMetadata };

export function ResearchArtifactForm({ prior, saving, stale, onReview, onCancel, onSave, onShare }: {
  prior: ArtifactEntry[];
  saving: boolean;
  stale: boolean;
  onReview: () => void;
  onCancel: () => void;
  onSave: (draft: ArtifactEvidence) => Promise<void>;
  onShare?: (file: File, artifact: ArtifactMetadata) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [parentFile, setParentFile] = useState<File | null>(null);
  const [kind, setKind] = useState('');
  const [source, setSource] = useState('');
  const [firmware, setFirmware] = useState('');
  const [classification, setClassification] = useState('');
  const [createdOn, setCreatedOn] = useState('');
  const [parentId, setParentId] = useState('');
  const [retain, setRetain] = useState(false);
  const [share, setShare] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || saving || preparing || stale) return;
    setPreparing(true);
    setError('');
    try {
      const shareFile = onShare && share && !isNorArtifact(kind);
      if (shareFile && !isShareableArtifact(kind, file.size)) throw new Error('This artifact is ineligible for shared storage.');
      const fileBytes = await file.arrayBuffer();
      if (shareFile) validateShareableBytes(kind, fileBytes);
      const sha256 = await artifactDigest(fileBytes);
      const artifact: ArtifactMetadata = { kind, filename: file.name, size: file.size, sha256, source: source.trim(), acquiredAt: new Date().toISOString() };
      if (shareFile) artifact.storage = 'shared';
      if (createdOn) artifact.createdOn = createdOn;
      const parent = prior.find(entry => entry.id === parentId)?.artifact;
      if (parent) artifact.parent = { entryId: parentId, sha256: parent.sha256 };
      const localFiles = retain ? [{ sha256, blob: file as Blob }] : [];
      if (kind === 'Modified NOR' && parent) {
        const original = parentFile ?? await readVerifiedArtifact(parent.sha256);
        if (!original) throw new Error('Choose the registered parent NOR file.');
        const manifest = await norChangeManifest(original, file, parent, artifact);
        const manifestFile = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
        const manifestHash = await artifactDigest(await manifestFile.arrayBuffer());
        artifact.delta = { sha256: manifestHash, changedBytes: manifest.changedBytes, rangeCount: manifest.ranges.length };
        localFiles.push({ sha256: manifestHash, blob: manifestFile });
      }
      validateArtifact(artifact, prior);
      if (!mounted.current) return;
      if (localFiles.length) await storeVerifiedArtifacts(localFiles);
      if (mounted.current && shareFile) await onShare(file, artifact);
      if (mounted.current) await onSave({ kind: 'Evidence', title: [...file.name].slice(0, 200).join(''), classification, firmware, artifact });
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The artifact could not be prepared.');
    } finally {
      if (mounted.current) setPreparing(false);
    }
  }

  const busy = preparing || saving;
  return <form className="research-case-form" onSubmit={event => void submit(event)}>
    <h3>Register artifact</h3>
    <p>The case stores the file fingerprint and provenance. NOR files stay in this browser.</p>
    {stale && <p className="notice" role="status">The case changed while this draft was open.{' '}
      <button className="button" type="button" onClick={onReview}>Use current snapshot</button>
    </p>}
    <fieldset className="research-form-grid" disabled={busy}>
      <label>Artifact file <input type="file" required onChange={event => { setFile(event.target.files?.[0] ?? null); setShare(false); }}/></label>
      <label>Artifact type <select required value={kind} onChange={event => { setKind(event.target.value); setParentId(''); setParentFile(null); setShare(false); }}>
        <option value="">Select type</option>{schema.artifactKinds.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label>Evidence classification <select required value={classification} onChange={event => setClassification(event.target.value)}>
        <option value="">Select classification</option>{schema.classifications.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label>Source <input required maxLength={schema.artifactTextLimits.source} value={source} onChange={event => setSource(event.target.value)}/></label>
      <label>Firmware <input maxLength={schema.evidenceLimits.firmware} value={firmware} onChange={event => setFirmware(event.target.value)}/></label>
      <label>Creation date, if known <input type="date" value={createdOn} onChange={event => setCreatedOn(event.target.value)}/></label>
      {(prior.length > 0 || kind === 'Modified NOR') && <label>Parent artifact <select required={kind === 'Modified NOR'} value={parentId}
        onChange={event => { setParentId(event.target.value); setParentFile(null); }}>
        <option value="">Select parent</option>{prior.filter(entry => entry.artifact && (kind !== 'Modified NOR' || isNorArtifact(entry.artifact.kind)))
          .map(entry => <option key={entry.id} value={entry.id}>{entry.artifact!.filename} · {entry.artifact!.sha256.slice(0, 10)}</option>)}
      </select></label>}
      {kind === 'Modified NOR' && <label>Parent NOR file, if this browser has no copy <input type="file" key={parentId}
        onChange={event => setParentFile(event.target.files?.[0] ?? null)}/></label>}
      <label className="research-artifact-retain"><input type="checkbox" checked={retain} onChange={event => setRetain(event.target.checked)}/> Keep a copy in this browser</label>
      {onShare && kind && !isNorArtifact(kind) && <label className="research-artifact-retain">
        <input type="checkbox" checked={share} onChange={event => setShare(event.target.checked)}/> Keep a shared copy in private Research (up to 32 MiB)
      </label>}
    </fieldset>
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
    <div className="button-row">
      <button type="submit" className="button primary" disabled={busy || stale}>{busy ? 'Preparing…' : 'Save artifact'}</button>
      <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

export function ResearchArtifactDetails({ artifact, parent, onOpenNor, onDownloadShared }: {
  artifact: ArtifactMetadata;
  parent?: ArtifactMetadata;
  onOpenNor: (file: File) => void;
  onDownloadShared?: () => Promise<Blob>;
}) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  async function downloadShared() {
    if (!onDownloadShared || downloading) return;
    setDownloading(true);
    setError('');
    try {
      downloadBlob(artifact.filename, await onDownloadShared());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The shared file could not be downloaded.');
    } finally {
      setDownloading(false);
    }
  }

  async function useFile(operation: (file: Blob) => void) {
    setError('');
    try {
      const file = await readVerifiedArtifact(artifact.sha256);
      if (!file) throw new Error('Relink the original file to use it on this device.');
      operation(file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The local file is unavailable.');
    }
  }

  async function relink(file: File) {
    setError('');
    setStatus('');
    try {
      if (file.size !== artifact.size) throw new Error('This file has a different size from the registered artifact.');
      await storeVerifiedArtifacts([{ sha256: artifact.sha256, blob: file }]);
      setStatus('File verified and retained in this browser.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The local file could not be retained.');
    }
  }

  async function exportManifest() {
    const delta = artifact.delta;
    if (!delta) return;
    setError('');
    try {
      let file = await readVerifiedArtifact(delta.sha256);
      if (!file) {
        const before = parent && await readVerifiedArtifact(parent.sha256);
        const after = await readVerifiedArtifact(artifact.sha256);
        if (!parent || !before || !after) throw new Error('Relink the parent and modified NOR to rebuild the change manifest.');
        const manifest = await norChangeManifest(before, after, parent, artifact);
        file = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
        await storeVerifiedArtifacts([{ sha256: delta.sha256, blob: file }]);
      }
      downloadBlob(`${artifact.filename}.ranges.json`, file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The change manifest is unavailable.');
    }
  }

  return <div className="research-artifact-detail">
    <dl>
      <dt>Artifact</dt><dd>{artifact.kind} · {artifact.filename} · {artifact.size.toLocaleString()} bytes</dd>
      <dt>SHA-256</dt><dd><code>{artifact.sha256}</code></dd>
      <dt>Source</dt><dd>{artifact.source}</dd>
      <dt>Acquired</dt><dd><time dateTime={artifact.acquiredAt}>{artifact.acquiredAt}</time></dd>
      {artifact.createdOn && <><dt>Created</dt><dd>{artifact.createdOn}</dd></>}
      {artifact.storage === 'shared' && <><dt>Storage</dt><dd>Private Research</dd></>}
      {artifact.parent && <><dt>Parent NOR or source artifact</dt><dd>{parent?.filename} <code>{artifact.parent.sha256}</code></dd></>}
      {artifact.delta && <><dt>Change manifest</dt><dd>{artifact.delta.changedBytes.toLocaleString()} bytes in {artifact.delta.rangeCount.toLocaleString()} ranges<br/><code>{artifact.delta.sha256}</code></dd></>}
    </dl>
    <div className="button-row">
      {onDownloadShared && <button className="button" type="button" disabled={downloading} onClick={() => void downloadShared()}>
        {downloading ? 'Verifying shared file…' : 'Download shared file'}
      </button>}
      <label className="button file-button">Relink local file <input type="file" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void relink(file);
      }}/></label>
      <button className="button" type="button" onClick={() => void useFile(file => downloadBlob(artifact.filename, file))}>Download local file</button>
      {isNorArtifact(artifact.kind) && <button className="button" type="button" onClick={() => void useFile(file => onOpenNor(new File([file], artifact.filename)))}>Open in NOR Editor</button>}
      {artifact.delta && <button className="button" type="button" onClick={() => void exportManifest()}>Export change manifest</button>}
    </div>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
  </div>;
}
