import { useEffect, useRef, useState, type FormEvent } from 'react';
import { fetchCommunity } from '../community/client';
import { formPhotos, submitWithPhotos } from '../community/photo-client';
import { CommunityPhotoPicker } from './CommunityPhotos';
import { accountUrl, useCommunityAccount } from '../community/account-client';
import { communityPageSize, type CommunityCase, type CommunityOverview } from '../community/contract';
import { builtInCaseTemplates } from '../research/case-templates';
import type { UartCapture } from '../research/uart-log-capture';
import { loadLocalTemplates } from './PublicCaseTemplates';
import { PublicNewCaseFields } from './PublicNewCase';
import ResearchDialog from './ResearchDialog';

export type UartCaseReceipt = { id: string; count: number; newCase: boolean; title: string };

export default function UartCaseDialog({ records, onClose, onSaved }: {
  records: readonly UartCapture[];
  onClose: () => void;
  onSaved: (receipt: UartCaseReceipt) => void;
}) {
  const account = useCommunityAccount();
  const canContribute = account?.stage === 'active';
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [templates] = useState(() => [...builtInCaseTemplates, ...loadLocalTemplates()]);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<CommunityOverview>();
  const [selectedCase, setSelectedCase] = useState<CommunityCase>();
  const [lookupError, setLookupError] = useState('');
  const [retried, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lastRequest = useRef<{ key: string; id: string } | undefined>(undefined);

  useEffect(() => {
    if (mode !== 'existing') return;
    const controller = new AbortController();
    setPage(undefined);
    setLookupError('');
    const delay = setTimeout(() => {
      const params = new URLSearchParams({ view: 'cases', q: query, offset: String(offset) });
      void fetchCommunity<CommunityOverview>(`?${params}`, undefined, controller.signal)
        .then(result => { if (!controller.signal.aborted) setPage(result); })
        .catch(error => { if (!controller.signal.aborted) setLookupError(error.message); });
    }, query ? 180 : 0);
    return () => { clearTimeout(delay); controller.abort(); };
  }, [mode, query, offset, retried]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canContribute || busy || (mode === 'existing' && !selectedCase)) return;
    const form = new FormData(event.currentTarget);
    const photos = mode === 'new' ? formPhotos(form) : [];
    form.delete('photo');
    const values = Object.fromEntries(form);
    const body = mode === 'existing' ? {
      action: 'uart-batch', caseId: selectedCase?.id, notes: values.notes, records,
    } : { action: 'uart-case', ...values, records };
    const key = JSON.stringify([body, photos.map(file => [file.name, file.size, file.lastModified])]);
    if (lastRequest.current?.key !== key) lastRequest.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      const receipt = await submitWithPhotos<{ id: string; count: number }>({ ...body, requestId: lastRequest.current.id }, photos);
      const title = mode === 'new' ? String(values.title).trim() : selectedCase?.title ?? '';
      onSaved({ ...receipt, title, newCase: mode === 'new' });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The submission could not be sent.');
    } finally {
      setBusy(false);
    }
  }

  const options = page?.cases ?? [];
  const cases = selectedCase && !options.some(item => item.id === selectedCase.id) ? [selectedCase, ...options] : options;
  return <ResearchDialog title="Add UART records to a case" className="uart-case-dialog" busy={busy} onClose={onClose}>
    <form className="research-case-form" onSubmit={event => void save(event)}>
      <div className="button-row" aria-label="Case destination">
        <button type="button" className={`button${mode === 'existing' ? ' primary' : ''}`} aria-pressed={mode === 'existing'}
          disabled={busy} onClick={() => { setMode('existing'); setError(''); }}>Existing case</button>
        <button type="button" className={`button${mode === 'new' ? ' primary' : ''}`} aria-pressed={mode === 'new'}
          disabled={busy} onClick={() => { setMode('new'); setError(''); }}>Start a new case</button>
      </div>
      <p className="muted">{records.length} decoded UART {records.length === 1 ? 'record' : 'records'} selected. Only decoded fields are attached.</p>
      {!canContribute && <p>An approved contributor account is required. <a href={accountUrl} target="_blank" rel="noopener noreferrer">Sign in in a new tab</a>.</p>}
      <fieldset className="uart-case-fields" hidden={mode !== 'existing'} disabled={mode !== 'existing' || busy}>
        <label>Search cases <input type="search" value={query} maxLength={120} placeholder="Case title, board, or model"
          onChange={event => { setQuery(event.currentTarget.value); setOffset(0); }}/></label>
        <label>Existing case <select required value={selectedCase?.id ?? ''} onChange={event => {
          const id = event.currentTarget.value;
          setSelectedCase(cases.find(item => item.id === id));
        }}>
          <option value="">Choose a case</option>
          {cases.map(item => <option key={item.id} value={item.id}>{[item.title, item.board, item.model].filter(Boolean).join(' · ')}</option>)}
        </select></label>
        {lookupError ? <div role="alert">{lookupError} <button type="button" className="button" onClick={() => retry(retried + 1)}>Retry</button></div>
          : !page ? <small role="status">Looking up cases…</small>
            : !options.length ? <small>No cases found. Try another search or start a new case.</small> : null}
        {!!(offset || page?.more) && <div className="button-row">
          <button type="button" className="button" disabled={!offset || !page} onClick={() => setOffset(offset - communityPageSize)}>Previous cases</button>
          <button type="button" className="button" disabled={!page?.more} onClick={() => setOffset(offset + communityPageSize)}>More cases</button>
        </div>}
        <label>Notes (optional) <textarea name="notes" rows={3} maxLength={3500}/></label>
      </fieldset>
      <fieldset className="uart-case-fields" hidden={mode !== 'new'} disabled={mode !== 'new' || busy}>
        <PublicNewCaseFields templates={templates}/>
        {mode === 'new' && <CommunityPhotoPicker/>}
      </fieldset>
      <p className="muted">{mode === 'new' ? 'The case and its UART records will be reviewed together.' : 'The UART records will be reviewed before appearing on the case.'}</p>
      {error && <p className="uart-case-error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="button" className="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="button primary" disabled={!canContribute || busy || (mode === 'existing' && !selectedCase)}>Submit for review</button>
      </div>
    </form>
  </ResearchDialog>;
}
