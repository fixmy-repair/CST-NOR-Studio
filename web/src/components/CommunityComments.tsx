import { useEffect, useRef, useState, type FormEvent } from 'react';
import { fetchCommunity } from '../community/client';
import { communityPageSize } from '../community/contract';

type Widget = {
  render(node: HTMLElement, options: { sitekey: string; action: string; callback: (token: string) => void;
    'expired-callback': () => void; 'error-callback': () => void; size: 'flexible'; theme: 'light' }): string;
  reset(id: string): void;
  remove(id: string): void;
};
type Page = { comments: { id: string; name: string; body: string; createdAt: string }[]; more: boolean; sitekey: string };
let loadingWidget: Promise<Widget> | undefined;

function loadTurnstile() {
  const browser = window as Window & { turnstile?: Widget };
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  loadingWidget ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.addEventListener('load', () => browser.turnstile ? resolve(browser.turnstile) : reject(new Error('Verification did not load.')), { once: true });
    script.addEventListener('error', () => { loadingWidget = undefined; script.remove(); reject(new Error('Verification did not load.')); }, { once: true });
    document.head.append(script);
  });
  return loadingWidget;
}

export default function CommunityComments({ caseId }: { caseId: string }) {
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [compose, setCompose] = useState(false);
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const widgetNode = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: Widget; id: string } | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    void fetchCommunity<Page>(`?view=comments&case=${encodeURIComponent(caseId)}&offset=${offset}`, undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPage(value); })
      .catch(() => { if (!controller.signal.aborted) setError('Comments are temporarily unavailable.'); });
    return () => controller.abort();
  }, [caseId, offset]);

  const sitekey = page?.sitekey;
  useEffect(() => {
    if (!compose || !sitekey || !widgetNode.current) return;
    let active = true;
    const node = widgetNode.current;
    void loadTurnstile().then(api => {
      if (!active) return;
      const id = api.render(node, { sitekey, action: 'comment', size: 'flexible', theme: 'light',
        callback: setToken, 'expired-callback': () => setToken(''),
        'error-callback': () => { setToken(''); setError('Cloudflare verification is unavailable.'); } });
      widget.current = { api, id };
    }).catch(() => { if (active) setError('Cloudflare verification is unavailable.'); });
    return () => {
      active = false;
      const current = widget.current;
      if (current) current.api.remove(current.id);
      widget.current = undefined;
      setToken('');
    };
  }, [compose, sitekey]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const input = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await fetchCommunity('', { action: 'comment', caseId, ...input, turnstile: token });
      setStatus('Comment submitted for review.');
      setCompose(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The comment could not be sent.');
      if (widget.current) widget.current.api.reset(widget.current.id);
      setToken('');
    } finally { setBusy(false); }
  }

  return <section className="panel" aria-label="Comments">
    <div className="section-head"><h2>Comments</h2>{!!sitekey && !compose &&
      <button type="button" className="btn" onClick={() => { setCompose(true); setStatus(''); setError(''); }}>Write a comment</button>}</div>
    {status && <p role="status">{status}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {compose && <form className="research-case-form" onSubmit={submit}>
      <label className="field"><span>Display name (optional)</span><input name="name" maxLength={48} placeholder="Anonymous"/></label>
      <label className="field"><span>Comment</span><textarea name="body" maxLength={2000} rows={4} required/></label>
      <p className="muted">Comments appear after review.</p>
      <div ref={widgetNode}/>
      <div className="line wrap">
        <button className="btn primary" disabled={busy || !token}>Submit comment</button>
        <button className="btn" type="button" disabled={busy} onClick={() => setCompose(false)}>Cancel</button>
      </div>
    </form>}
    {page?.comments.length ? <div className="records">{page.comments.map(comment => <article className="record" key={comment.id}>
      <div className="record-top"><strong>{comment.name}</strong><small><time dateTime={comment.createdAt}>
        {new Date(comment.createdAt).toLocaleString()}</time></small></div><p className="pretext">{comment.body}</p>
    </article>)}</div> : page && <p className="muted">No published comments yet.</p>}
    {!!(offset || page?.more) && <div className="line wrap">
      <button type="button" className="btn" disabled={!offset} onClick={() => setOffset(offset - communityPageSize)}>Previous comments</button>
      <button type="button" className="btn" disabled={!page?.more} onClick={() => setOffset(offset + communityPageSize)}>More comments</button>
    </div>}
  </section>;
}
