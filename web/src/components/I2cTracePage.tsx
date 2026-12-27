import { useState } from 'react';
import { accessStatus } from '../generated/error-codes.json';
import { parseTracePage } from '../lib/i2c-trace';

const trace = accessStatus.i2cTrace;
export function I2cTracePage() {
  const [text,setText] = useState('');
  const [page,setPage] = useState<number>();
  const result = text.trim() && page!==undefined ? parseTracePage(text,page) : null;
  return <details className="uart-match boot-diagnostics" onToggle={event=>{
    if (!event.currentTarget.open) { setText(''); setPage(undefined); }
  }}>
    <summary>Inspect a controller 2 trace page</summary>
    <p>Use only a confirmed key 0x10, full selector 0x101 response from EMC {trace.pageScope.versions.join(' or ')}.
      The saved code cannot confirm the selector. Paste the 1,038-byte reply or the payload starting at +0x0F.</p>
    <label>Response page <select value={page??''} onChange={e=>setPage(e.target.value===''?undefined:Number(e.target.value))}>
      <option value="">Choose page</option>
      {trace.pageScope.slots.map((n,i)=><option value={i} key={i}>{i} · {n} slots</option>)}
    </select></label>
    <textarea rows={3} aria-label="Trace page hex" spellCheck={false} autoComplete="off" value={text}
      placeholder="Reply or 1,023 / 1,024 payload bytes in hex" onChange={e=>setText(e.target.value)}/>
    <div role="status">{result && (!result.ok ? result.error : <>
      <strong>{result.slots ? result.rows.length+(result.rows.length===1?' row':' rows')+' with nonzero RTC out of '+result.slots+' complete slots' : 'Fill only · no trace slots'}</strong>
      <small>{result.checked?'Header and response checksum match.':'Payload only. Page identity unverified.'}</small>
      {result.incomplete && <small>Final slot incomplete. Its 15 available bytes were skipped.</small>}
      {!!result.rows.length && <small>Physical order only. Tx/Rx lengths are stored requests with up to eight sampled bytes total.
        NG marks the initial failure. Rx may be stale. Counts track folded successes and stop at 127.</small>}
    </>)}</div>
    {result?.ok && result.rows.map(r=><small key={r.slot}>
      Slot {r.slot} · RTC {r.rtc} · {r.status} · {r.repeats} folded · Operand 0x{r.operand} · Tx({r.nt}) {r.tx||'—'} · Rx({r.nr}) {r.rx||'—'}
    </small>)}
    <small>{trace.source}</small>
  </details>;
}
