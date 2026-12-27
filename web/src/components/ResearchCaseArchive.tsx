import { useEffect, useState } from 'react';
import { downloadBlob } from '../lib/download-blob';
import { artifactDigest } from '../research/artifact';
import { archiveFilename, caseArchivePath, caseBackupMaxBytes, type CaseArchiveChange, type CaseArchiveHistory, type CaseArchivePlan } from '../research/case-archive-contract';

const labels: Record<CaseArchiveChange['kind'], string> = {
  case: 'Console cases', reference: 'Reference collections', entry: 'Evidence', component: 'Components', template: 'Templates',
};
const changeLabels = { added: 'Added', changed: 'Changed', removed: 'Removed' };
const displayTime = (value: string) => new Date(value).toLocaleString();

async function archiveRequest(accessKey: string, query = '', options?: RequestInit) {
  const headers = new Headers(options?.headers);
  if (accessKey) headers.set('Authorization', `Bearer ${accessKey}`);
  const response = await fetch(`${caseArchivePath}${query}`, { ...options, headers, cache: 'no-store' });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(failure?.error ?? 'The case archive is unavailable.');
  }
  return response;
}

export default function ResearchCaseArchive({ accessKey, onRestoring, onRestored }: {
  accessKey: string;
  onRestoring: (restoring: boolean) => void;
  onRestored: () => void;
}) {
  const [history, setHistory] = useState<CaseArchiveHistory>();
  const [selected, setSelected] = useState('');
  const [plan, setPlan] = useState<CaseArchivePlan>();
  const [file, setFile] = useState<File | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setBusy('Loading case archives…');
    archiveRequest(accessKey, '', { signal: abort.signal }).then(async response => {
      const data: CaseArchiveHistory = await response.json();
      if (abort.signal.aborted) return;
      setHistory(data);
      setSelected(snapshot => data.archives.some(item => item.snapshot === snapshot) ? snapshot : data.active ?? '');
    }).catch(failure => {
      if (!abort.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!abort.signal.aborted) setBusy('');
    });
    return () => abort.abort();
  }, [accessKey, refresh]);

  async function download() {
    if (!selected) return;
    setError('');
    setStatus('');
    setBusy('Verifying case archive…');
    try {
      const params = new URLSearchParams({ snapshot: selected, operation: 'download' });
      const bytes = await (await archiveRequest(accessKey, `?${params}`)).arrayBuffer();
      if (await artifactDigest(bytes) !== selected) throw new Error('The download failed its SHA-256 check.');
      downloadBlob(archiveFilename(selected), new Blob([bytes], { type: 'application/json' }));
      setStatus('Verified case archive ready.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The case archive could not be downloaded.');
    } finally {
      setBusy('');
    }
  }

  async function preview() {
    if (!selected) return;
    setPlan(undefined);
    setPreviewFile(null);
    setError('');
    setStatus('');
    setBusy('Verifying the restore preview…');
    try {
      const params = new URLSearchParams({ snapshot: selected, operation: 'preview' });
      setPlan(await (await archiveRequest(accessKey, `?${params}`)).json());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The restore preview could not be loaded.');
    } finally {
      setBusy('');
    }
  }

  async function previewImport() {
    if (!file) return;
    setPlan(undefined);
    setPreviewFile(null);
    setError('');
    setStatus('');
    if (!file.size || file.size > caseBackupMaxBytes) {
      setError(`Choose a nonempty backup no larger than ${caseBackupMaxBytes.toLocaleString()} bytes.`);
      return;
    }
    setBusy('Validating the backup file…');
    try {
      const request = archiveRequest(accessKey, '?operation=import-preview', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
      });
      const [response, bytes] = await Promise.all([request, file.arrayBuffer()]);
      const candidate: CaseArchivePlan = await response.json();
      if (await artifactDigest(bytes) !== candidate.target) throw new Error('The preview fingerprint differs from the selected backup.');
      setPreviewFile(file);
      setPlan(candidate);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The backup could not be validated.');
    } finally {
      setBusy('');
    }
  }

  async function restore() {
    if (!plan || (!previewFile && plan.target !== selected) || plan.target === plan.activeBefore || busy) return;
    setError('');
    setStatus('');
    setBusy(previewFile ? 'Importing the case backup…' : 'Restoring the case snapshot…');
    onRestoring(true);
    try {
      if (previewFile) {
        const params = new URLSearchParams({
          operation: 'import', snapshot: plan.target, expectedActive: plan.activeBefore ?? 'none',
        });
        await archiveRequest(accessKey, `?${params}`, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: previewFile,
        });
        setSelected(plan.target);
        setStatus('Case backup imported.');
      } else {
        await archiveRequest(accessKey, '', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: plan.target, expectedActive: plan.activeBefore }) });
        setStatus('Case snapshot restored.');
      }
      onRestored();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The case snapshot could not be activated.');
    } finally {
      setPlan(undefined);
      setPreviewFile(null);
      onRestoring(false);
      setRefresh(version => version + 1);
    }
  }

  const archive = history?.archives.find(item => item.snapshot === selected);
  return <section className="card">
    <h3>Archive history</h3>
    {busy && <p role="status">{busy}</p>}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
    {history && !history.archives.length && <p>No case archives are available.</p>}
    {!!history?.archives.length && <>
      <label className="research-filter">Case snapshot<select value={selected} disabled={!!busy}
        onChange={event => { setSelected(event.target.value); setPlan(undefined); setPreviewFile(null); setStatus(''); setError(''); }}>
        {history.archives.map(item => <option key={item.snapshot} value={item.snapshot}>
          {displayTime(item.at)} · {item.snapshot.slice(0, 12)}{item.snapshot === history.active ? ' · Active' : ''}
        </option>)}
      </select></label>
      {archive && <p>SHA-256 <code>{archive.snapshot}</code> · {archive.size.toLocaleString()} bytes</p>}
      <div className="button-row">
        <button className="button" type="button" disabled={!!busy || !selected} onClick={download}>Download case backup</button>
        <button className="button" type="button" disabled={!!busy || !selected || selected === history.active} onClick={preview}>Preview restore</button>
      </div>
    </>}
    <div className="research-archive-plan">
      <h3>Import a JSON backup</h3>
      <label className="research-filter">Backup file<input type="file" accept=".json,application/json" disabled={!!busy}
        onChange={event => {
          setFile(event.target.files?.[0] ?? null);
          setPlan(undefined);
          setPreviewFile(null);
          setStatus('');
          setError('');
        }}/></label>
      <button className="button" type="button" disabled={!!busy || !file} onClick={previewImport}>Preview backup import</button>
    </div>
    {plan && <div className="research-archive-plan">
      <h3>{previewFile ? 'Backup import preview' : 'Restore preview'}</h3>
      <p>Switch from <code>{plan.activeBefore?.slice(0, 12) ?? 'empty archive'}</code> to <code>{plan.target.slice(0, 12)}</code>.
        {plan.activeBefore ? 'Both versions stay in archive history.' : 'This will be the first case snapshot.'}</p>
      {previewFile && <p>{previewFile.name} · SHA-256 <code>{plan.target}</code></p>}
      {!!plan.unresolvedLinks && <p>{plan.unresolvedLinks.toLocaleString()} {plan.unresolvedLinks === 1 ? 'evidence link has' : 'evidence links have'} no matching record in this backup.</p>}
      {plan.changes.map(change => <details key={change.kind}>
        <summary>{labels[change.kind]} · {change.added} added · {change.changed} changed · {change.removed} removed</summary>
        <ul className="research-archive-changes">{change.records.map(item => <li key={item.id}>
          <span className="muted">{changeLabels[item.change]}</span> {item.title}
        </li>)}</ul>
      </details>)}
      {!plan.changes.length && <p>The snapshots contain the same indexed records.</p>}
      <div className="button-row">
        <button className="button primary" type="button" disabled={!!busy || plan.target === plan.activeBefore} onClick={restore}>{previewFile ? 'Import this backup' : 'Restore this snapshot'}</button>
        <button className="button" type="button" disabled={!!busy} onClick={() => { setPlan(undefined); setPreviewFile(null); }}>{previewFile ? 'Cancel import' : 'Cancel restore'}</button>
      </div>
    </div>}
  </section>;
}
