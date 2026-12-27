import { useState, type FormEvent } from 'react';
import { Flag, Trash2 } from 'lucide-react';
import { fetchCommunity } from '../community/client';
import { communityReportReasons } from '../community/contract';
import CommunityVerification from './CommunityVerification';
import ResearchDialog from './ResearchDialog';

type TargetKind = 'case' | 'comment';
export type PendingCommunityReport = {
  id: string; caseId: string; commentId: string | null; caseTitle: string; name: string | null; body: string | null;
  reason: keyof typeof communityReportReasons; details: string;
};

export function CommunityReportButton({ caseId, commentId, sitekey }: { caseId: string; commentId?: string; sitekey?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [generation, setGeneration] = useState(0);
  const [reported, setReported] = useState(false);
  const [error, setError] = useState('');
  const title = commentId ? 'Report comment' : 'Report case';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      await fetchCommunity('', { ...values, action: 'report', caseId, commentId, turnstile: token });
      setOpen(false);
      setReported(true);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The report could not be sent.');
      setToken('');
      setGeneration(value => value + 1);
    } finally { setBusy(false); }
  }

  if (!sitekey) return null;
  if (reported) return <small role="status">Report sent for review.</small>;
  return <>
    <button className="btn" type="button" onClick={() => { setError(''); setToken(''); setOpen(true); }}><Flag size={15}/>{title}</button>
    {open && <ResearchDialog title={title} busy={busy} onClose={() => setOpen(false)}>
      <form className="research-case-form" onSubmit={event => void submit(event)}>
        <label className="field"><span>Reason</span><select name="reason" required defaultValue=""><option value="" disabled>Choose a reason</option>
          {Object.entries(communityReportReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="field"><span>Details (optional)</span><textarea name="details" rows={3} maxLength={500}/></label>
        <CommunityVerification key={generation} sitekey={sitekey} action="report" onToken={setToken} onError={setError}/>
        {error && <p role="alert">{error}</p>}
        <div className="line wrap">
          <button className="btn primary" type="submit" disabled={!token || busy}>Send report</button>
          <button className="btn" type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
    </ResearchDialog>}
  </>;
}

export function CommunityRemoveButton({ kind, id, onRemoved }: { kind: TargetKind; id: string; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = `Remove ${kind}`;

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await fetchCommunity('', { action: `remove-${kind}`, id });
      setOpen(false);
      onRemoved();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The item could not be removed.');
    } finally { setBusy(false); }
  }

  return <>
    <button className="btn" type="button" onClick={() => { setError(''); setOpen(true); }}><Trash2 size={15}/>{title}</button>
    {open && <ResearchDialog title={title} busy={busy} onClose={() => setOpen(false)}>
      <form className="research-case-form" onSubmit={event => void remove(event)}>
        <p>{kind === 'case' ? 'Remove this case and its timeline from public view?' : 'Remove this comment from public view?'}</p>
        {error && <p role="alert">{error}</p>}
        <div className="line wrap">
          <button className="btn primary" type="submit" disabled={busy}>{title}</button>
          <button className="btn" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
        </div>
      </form>
    </ResearchDialog>}
  </>;
}
