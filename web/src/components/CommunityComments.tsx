import { useEffect, useState, type FormEvent } from 'react';
import { Pencil } from 'lucide-react';
import { fetchCommunity } from '../community/client';
import { communityPageSize } from '../community/contract';
import CommunityVerification from './CommunityVerification';
import { CommunityRemoveButton, CommunityReportButton } from './CommunityReportActions';

type Comment = { id: string; name: string; body: string; createdAt: string; editedAt: string | null; canManage: number };
type Page = { comments: Comment[]; more: boolean; sitekey: string };

function CommentFields({ comment }: { comment?: Comment }) {
  return <>
    <label className="field"><span>Display name (optional)</span><input name="name" maxLength={48} placeholder="Anonymous" defaultValue={comment?.name}/></label>
    <label className="field"><span>Comment</span><textarea name="body" maxLength={2000} rows={4} required defaultValue={comment?.body}/></label>
  </>;
}

export default function CommunityComments({ caseId }: { caseId: string }) {
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [compose, setCompose] = useState(false);
  const [editing, setEditing] = useState('');
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCommunity<Page>(`?view=comments&case=${encodeURIComponent(caseId)}&offset=${offset}`, undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPage(value); })
      .catch(() => { if (!controller.signal.aborted) setError('Comments are temporarily unavailable.'); });
    return () => controller.abort();
  }, [caseId, offset, revision]);

  function refresh(message: string) {
    setRevision(value => value + 1);
    setStatus(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (id) {
        await fetchCommunity('', { ...fields, action: 'edit-comment', id });
        setEditing('');
        refresh('Comment updated.');
      } else {
        await fetchCommunity('', { ...fields, action: 'comment', caseId, turnstile: token });
        setCompose(false);
        setOffset(0);
        refresh('Comment posted.');
      }
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The comment could not be saved.');
      if (!id) {
        setToken('');
        setGeneration(value => value + 1);
      }
    } finally { setBusy(false); }
  }

  const sitekey = page?.sitekey;
  return <section className="panel" aria-label="Comments">
    <div className="section-head"><h2>Comments</h2>{!!sitekey && !compose &&
      <button type="button" className="btn" onClick={() => { setEditing(''); setCompose(true); setToken(''); setStatus(''); setError(''); }}>Write a comment</button>}</div>
    {status && <p role="status">{status}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {compose && sitekey && <form className="research-case-form" onSubmit={event => void submit(event)}>
      <CommentFields/>
      <p className="muted">If you post without signing in, use this browser to edit or remove your comment later.</p>
      <CommunityVerification key={generation} sitekey={sitekey} action="comment" onToken={setToken} onError={setError}/>
      <div className="line wrap">
        <button className="btn primary" type="submit" disabled={busy || !token}>Post comment</button>
        <button className="btn" type="button" disabled={busy} onClick={() => setCompose(false)}>Cancel</button>
      </div>
    </form>}
    {page?.comments.length ? <div className="records">{page.comments.map(comment => <article className="record" key={comment.id}>
      <div className="record-top"><strong>{comment.name}</strong><small><time dateTime={comment.createdAt}>
        {new Date(comment.createdAt).toLocaleString()}</time>{comment.editedAt && ' · Edited'}</small></div>
      {editing === comment.id ? <form className="research-case-form" onSubmit={event => void submit(event, comment.id)}>
        <CommentFields comment={comment}/>
        <div className="line wrap">
          <button className="btn primary" type="submit" disabled={busy}>Save changes</button>
          <button className="btn" type="button" onClick={() => { setEditing(''); setError(''); }} disabled={busy}>Cancel</button>
        </div>
      </form> : <>
        <p className="pretext">{comment.body}</p>
        <div className="line wrap">
          <CommunityReportButton caseId={caseId} commentId={comment.id} sitekey={sitekey}/>
          {!!comment.canManage && <>
            <button className="btn" type="button" onClick={() => { setCompose(false); setEditing(comment.id); setError(''); setStatus(''); }}>
              <Pencil size={15}/>Edit comment
            </button>
            <CommunityRemoveButton kind="comment" id={comment.id} onRemoved={() => {
              if (offset && page.comments.length === 1) setOffset(offset - communityPageSize);
              refresh('Comment removed.');
            }}/>
          </>}
        </div>
      </>}
    </article>)}</div> : page && <p className="muted">No comments yet.</p>}
    {!!(offset || page?.more) && <div className="line wrap">
      <button type="button" className="btn" disabled={!offset} onClick={() => setOffset(offset - communityPageSize)}>Previous comments</button>
      <button type="button" className="btn" disabled={!page?.more} onClick={() => setOffset(offset + communityPageSize)}>More comments</button>
    </div>}
  </section>;
}
