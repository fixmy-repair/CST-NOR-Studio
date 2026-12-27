import { useEffect, useState, type FormEvent } from 'react';
import { fetchCommunity } from '../community/client';
import type { AccountStatus } from '../community/account-client';
import { communityCaseStatuses } from '../community/contract';

type Signup = { id: string; username: string; application: string; createdAt: string };
type PendingComment = { id: string; name: string; body: string; caseTitle: string };
type PendingSubmission = {
  id: string; action: 'case' | 'record'; username?: string; caseTitle?: string;
  payload: { title: string; symptoms?: string; notes?: string; board?: string; model?: string; edition?: string; boardNotes?: string;
    status?: string; source?: string; verification?: string; kind?: string; code?: string; sequence?: string;
    socTemperatureC?: number; ambientTemperatureC?: number; batchId?: string; batchPosition?: number; batchSize?: number;
    measurements?: unknown[]; uartRecords?: { id: string; code: string; sequence: string; socTemperatureC?: number; ambientTemperatureC?: number }[] };
};
type Queue = { signups: Signup[]; submissions: PendingSubmission[]; comments: PendingComment[] };
type ReviewKind = 'signup' | 'submission' | 'comment';

function formFields(event: FormEvent<HTMLFormElement>) {
  return Object.fromEntries(new FormData(event.currentTarget));
}

function ReviewButtons({ busy }: { busy: boolean }) {
  return <div className="line wrap">
    <button type="submit" name="decision" value="approve" className="btn primary" disabled={busy}>Approve</button>
    <button type="submit" name="decision" value="reject" formNoValidate className="btn queue-danger" disabled={busy}>Reject</button>
  </div>;
}

function ConfirmReview() {
  return <label className="line"><input type="checkbox" name="reviewed" required/> I reviewed this submission for publication.</label>;
}

function OwnerDashboard() {
  const [queue, setQueue] = useState<Queue>();
  const [tab, setTab] = useState<keyof Queue>('signups');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetchCommunity<Queue>('?view=moderation', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setQueue(result); })
      .catch(issue => { if (!controller.signal.aborted) setError(issue.message); });
    return () => controller.abort();
  }, [refresh]);

  async function review(event: FormEvent<HTMLFormElement>, kind: ReviewKind, id: string) {
    event.preventDefault();
    if (busy) return;
    const data = formFields(event);
    const decision = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? 'approve';
    setBusy(id);
    setError('');
    setMessage('');
    try {
      await fetchCommunity('', { ...data, action: 'moderate', kind, id, decision,
        reviewed: data.reviewed === 'on', includeMeasurements: data.includeMeasurements === 'on' });
      setMessage(decision === 'approve' ? 'Approved.' : 'Rejected.');
      setRefresh(value => value + 1);
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'The review failed.'); }
    finally { setBusy(''); }
  }

  return <>
    <div className="pagehead"><div><h1>Owner dashboard</h1><p>Review contributor applications, case submissions, and comments.</p></div>
      <button type="button" className="btn" onClick={() => { setError(''); setRefresh(value => value + 1); }}>Refresh queue</button></div>
    <div className="tabs" aria-label="Review queue">
      {([['signups','Signups'],['submissions','Cases and evidence'],['comments','Comments']] as const).map(([key, title]) =>
        <button key={key} type="button" className={tab === key ? 'selected' : ''} aria-pressed={tab === key}
          onClick={() => { setTab(key); setError(''); }}>{title}{queue ? ` (${queue[key].length})` : ''}</button>)}
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    <section className="panel">
      {!queue && !error && <p role="status">Loading review queue…</p>}
      {queue && !queue[tab].length && <p>No items awaiting review.</p>}
      {tab === 'signups' && queue?.signups.map(item => <article className="queue-item" key={item.id}>
        <h2>{item.username}</h2><p className="pretext">{item.application}</p>
        <form className="community-review-form" onSubmit={event => void review(event, 'signup', item.id)}>
          <ConfirmReview/><ReviewButtons busy={!!busy}/>
        </form>
      </article>)}
      {tab === 'submissions' && queue?.submissions.map(item => {
        const p = item.payload;
        return <details className="queue-item" key={item.id}>
          <summary><strong>{p.title}</strong> <small>{[item.action === 'case' ? 'New case' : item.caseTitle,
            item.username || 'Earlier submission', p.batchPosition && `UART batch ${p.batchPosition}/${p.batchSize}`].filter(Boolean).join(' · ')}</small></summary>
          <form className="community-review-form" onSubmit={event => void review(event, 'submission', item.id)}>
            <div className="form-grid">
              <label className="field wide"><span>Reviewed title</span><input name="title" defaultValue={p.title} required maxLength={160}/></label>
              <label className="field wide"><span>Reviewed observations</span><textarea name="notes" rows={4} defaultValue={p.symptoms ?? p.notes}
                required={item.action === 'case'} maxLength={item.action === 'case' ? 2500 : 3500}/></label>
              {item.action === 'case' && <>
                <label className="field"><span>Board revision</span><input name="board" defaultValue={p.board} maxLength={48}/></label>
                <label className="field"><span>Console model</span><input name="model" defaultValue={p.model} maxLength={48}/></label>
                <label className="field"><span>Edition or region</span><input name="edition" defaultValue={p.edition} maxLength={48}/></label>
                <label className="field"><span>Case status</span><select name="status" defaultValue={p.status ?? 'Open'}>
                  {communityCaseStatuses.filter(status => status !== 'Archived').map(status => <option key={status}>{status}</option>)}
                </select></label>
                <label className="field wide"><span>Reviewed board notes</span><textarea name="boardNotes" defaultValue={p.boardNotes} maxLength={2500}/></label>
              </>}
              {(p.kind === 'repair' || p.kind === 'validation') && <label className="field wide"><span>Verification</span>
                <textarea name="verification" defaultValue={p.verification} required={p.kind === 'validation'} maxLength={1500}/></label>}
              <label className="field wide"><span>Commit-pinned GitHub Markdown evidence</span>
                <input name="source" type="url" defaultValue={p.source} maxLength={640} required/></label>
            </div>
            {(p.code || p.sequence || p.socTemperatureC != null || p.ambientTemperatureC != null) &&
              <p>{[p.code, p.sequence && `PSQ ${p.sequence}`, p.socTemperatureC != null && `SoC ${p.socTemperatureC} °C`,
                p.ambientTemperatureC != null && `Ambient ${p.ambientTemperatureC} °C`].filter(Boolean).join(' · ')}</p>}
            {!!p.uartRecords?.length && <div className="queue-diagnostics"><strong>Attached UART records</strong><ul>{p.uartRecords.map(record =>
              <li key={record.id}>{[record.code, record.sequence && `PSQ ${record.sequence}`, record.socTemperatureC != null && `SoC ${record.socTemperatureC} °C`,
                record.ambientTemperatureC != null && `Ambient ${record.ambientTemperatureC} °C`].filter(Boolean).join(' · ')}</li>)}</ul></div>}
            {!!p.measurements?.length && <><pre className="queue-diagnostics">{JSON.stringify(p.measurements,null,2)}</pre>
              <label className="line"><input type="checkbox" name="includeMeasurements"/> Publish these reviewed measurements</label></>}
            <ConfirmReview/><ReviewButtons busy={!!busy}/>
          </form>
        </details>;
      })}
      {tab === 'comments' && queue?.comments.map(item => <details className="queue-item" key={item.id}>
        <summary><strong>{item.name}</strong> <small>{item.caseTitle}</small></summary>
        <form className="community-review-form" onSubmit={event => void review(event, 'comment', item.id)}>
          <label className="field"><span>Display name</span><input name="name" maxLength={48} defaultValue={item.name} required/></label>
          <label className="field"><span>Reviewed comment</span><textarea name="body" maxLength={2000} rows={4} defaultValue={item.body} required/></label>
          <ConfirmReview/><ReviewButtons busy={!!busy}/>
        </form>
      </details>)}
    </section>
  </>;
}

export default function CommunityAccount() {
  const [account, setAccount] = useState<AccountStatus>();
  const [mode, setMode] = useState<'signin'|'signup'>('signin');
  const [ownerSetup, setOwnerSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get('mode') === 'signup') setMode('signup');
    if (query.has('setup')) setOwnerSetup(true);
    void fetchCommunity<AccountStatus>('?view=account').then(setAccount).catch(() => setError('The account service is unavailable.'));
  }, []);

  async function send(action: string, event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const data = event ? formFields(event) : {};
    if (action === 'owner-enroll' && data.newPassword !== data.confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    const { confirmPassword: _confirm, ...fields } = data;
    setBusy(true);
    setError('');
    try {
      const result = await fetchCommunity<AccountStatus>('', { ...fields, action });
      setAccount(result.stage === 'pending' ? result : await fetchCommunity<AccountStatus>('?view=account'));
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'The account request failed.'); }
    finally { setBusy(false); }
  }

  return <main className="community-account">
    <header className="community-account-header"><a href="/#research">‹ Research workspace</a>
      {account?.stage === 'active' && <button className="btn" type="button" disabled={busy} onClick={() => void send('sign-out')}>Sign out</button>}</header>
    {error && <p className="alert" role="alert">{error}</p>}
    {account?.stage === 'active' && account.role === 'owner' && <OwnerDashboard/>}
    {account?.stage === 'active' && account.role === 'contributor' && <section className="panel">
      <h1>Contributor account</h1><p>Signed in as {account.username}. You can submit cases and evidence for review.</p>
      <p className="account-links"><a className="btn primary" href="/#research">Open Research Studio</a></p></section>}
    {account?.stage === 'pending' && <section className="panel community-sign-in"><h1>Application submitted</h1>
      <p>An owner will review your contributor application.</p><div className="account-links">
        <button type="button" className="btn" onClick={() => { setMode('signin'); setAccount({ stage: 'anonymous' }); }}>Back to sign in</button>
        <a href="/#research">Keep browsing Research Studio</a></div>
    </section>}
    {account?.stage === 'anonymous' && <section className="panel community-sign-in"><div className="section-head">
      <h1>{mode === 'signup' ? 'Apply to contribute' : 'Sign in'}</h1></div>
      <form onSubmit={event => void send(mode === 'signup' ? 'sign-up' : 'sign-in',event)}>
        <label className="field"><span>Username</span><input name="username" autoComplete="username" required maxLength={32}/></label>
        <label className="field"><span>Password</span><input type="password" name="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          required minLength={mode === 'signup' ? 15 : undefined} maxLength={128}/></label>
        {mode === 'signup' && <label className="field"><span>What would you like to contribute?</span><textarea name="application" maxLength={1000} rows={4} required/></label>}
        {mode === 'signin' && ownerSetup && <label className="field"><span>Private owner setup code</span><input name="setupCode" type="password" autoComplete="off" required maxLength={120}/></label>}
        <button className="btn primary" disabled={busy}>{mode === 'signup' ? 'Submit application' : 'Sign in'}</button>
      </form>
      <div className="account-links">
        <button type="button" className="btn" onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setError(''); }}>
          {mode === 'signup' ? 'Back to sign in' : 'Apply to contribute'}</button>
        {mode === 'signin' && !ownerSetup && <button type="button" className="btn" onClick={() => setOwnerSetup(true)}>First-time owner setup</button>}
      </div>
    </section>}
    {account?.stage === 'enroll' && <section className="panel community-sign-in">
      <div className="section-head"><h1>Secure the owner account</h1></div>
      <p>Add a time-based account for CST Research Studio in your authenticator app using this setup key.</p>
      <code className="setup-key">{account.setupKey}</code>
      {account.setupUri && <p className="account-links"><a href={account.setupUri}>Open authenticator app</a></p>}
      <form onSubmit={event => void send('owner-enroll',event)}>
        <label className="field"><span>New password</span><input name="newPassword" type="password" autoComplete="new-password" minLength={15} maxLength={128} required/></label>
        <label className="field"><span>Confirm new password</span><input name="confirmPassword" type="password" autoComplete="new-password" minLength={15} maxLength={128} required/></label>
        <label className="field"><span>Authenticator code</span><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
        <button className="btn primary" disabled={busy}>Save password and enable 2FA</button>
      </form>
    </section>}
    {account?.stage === 'verify' && <section className="panel community-sign-in"><div className="section-head"><h1>Verify owner sign-in</h1></div>
      <form onSubmit={event => void send('owner-verify',event)}>
        <label className="field"><span>Authenticator code</span><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
        <button className="btn primary" disabled={busy}>Open dashboard</button>
      </form>
    </section>}
  </main>;
}
