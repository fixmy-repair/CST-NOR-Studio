import { useState } from 'react';
import { bootDiagnostics as layout } from '../generated/error-codes.json';
import { bootAttempts, bootPointerSelection, bootSummary, bootLocation, compareBootCaptures, compareBootDiagnostics, compareBootWindow } from '../lib/boot-diagnostics';

type Scan = Extract<ReturnType<typeof compareBootDiagnostics>, {ok:true}>;

function FormatWarning({scan}: {scan:Pick<Scan,"possibleEvents">}) {
  const alt = scan.possibleEvents;
  if (!alt) return null;
  return <div className="boot-crosscheck" role="status">
    <strong>Check the capture format</strong>
    <small>The same words also fit {alt.frames} consecutive EFC event frames in a separate diagnostic reader.</small>
    {alt.ids+alt.timestamps+alt.args>0 && <small>Counted words by position in that format · Event IDs {alt.ids}
      {' · '}Timestamps {alt.timestamps} · Arguments {alt.args}</small>}
    <small>This overlap can occur by chance. Confirm the source before using the count. Boot words and totals are unchanged.</small>
    <small>{layout.events.source}</small>
  </div>;
}

function BootAttempts({counts,code}: {counts:number[]; code:string}) {
  const [recent,setRecent] = useState(false);
  const rows = bootAttempts(counts);
  if (!rows.length) return <small>With these counters either stage would attempt 80870004.</small>;
  const selected = code.replace(/^0x/i,'').toUpperCase();
  return <div className="boot-attempts">
    <strong>Possible reports from this scan</strong>
    <small>The caller selects one stage. The data alone cannot distinguish EAP from EFC.</small>
    {rows.length>1 && <label><input type="checkbox" checked={recent} onChange={e=>setRecent(e.target.checked)}/>
      Newest first</label>}
    <table>
      <caption>{recent && rows.length>1 ? 'Indexed order if every report was saved together' : 'Submission order'}</caption>
      <thead><tr><th>Category</th><th>Count</th>{rows[0].codes.map(c=><th key={c.stage}>{c.stage}</th>)}</tr></thead>
      <tbody>{(recent ? rows.slice().reverse() : rows).map(row=><tr key={row.category}>
        <td>{row.category}</td><td>{row.count}</td>
        {row.codes.map(c=><td key={c.stage} className="font-mono">
          {c.code===selected ? <mark>{c.code}</mark> : c.code}
        </td>)}
      </tr>)}</tbody>
    </table>
    <small>Channel 1 can reject individual reports. Missing categories alone cannot establish what the scan counted.</small>
  </div>;
}

export function BootDiagnostics({code}: {code:string}) {
  const [text,setText] = useState('');
  const [raw,setRaw] = useState(false);
  const summary = bootSummary(code);
  if (!summary) return null;
  const result = text.trim() ? compareBootDiagnostics(text,summary) : null;
  return <details className="uart-match boot-diagnostics" onToggle={event => {
    if (!event.currentTarget.open) { setText(''); setRaw(false); }
  }}>
    <summary>Compare boot diagnostics</summary>
    <label><input type="checkbox" checked={raw} onChange={e=>setRaw(e.target.checked)}/>Raw controller window</label>
    {raw ? <BootWindow key={code} code={code} summary={summary} printed={text} setPrinted={setText}/> : <>
    <p>Paste one EMC <b># [SCC]</b> block from the entry header through cattegory06.
      Use raw lines or timestamped RX lines. The block alone cannot identify EAP, EFC or the boot.</p>
    {summary.category===null && <p>For 80870004, check whether all seven counters are zero.
      Missing output alone cannot establish a read failure.</p>}
    <textarea rows={4} aria-label={`Boot diagnostics for ${code}`} spellCheck={false} autoComplete="off"
      placeholder="# [SCC] 004 entry…" value={text} onChange={e=>setText(e.target.value)}/>
    <div role="status">
      {result && (!result.ok ? result.error : <>
        {summary.category===null ? <>
          <strong>{result.matches ? 'No eligible records' : 'Eligible records found'}</strong>
          <small>{result.matches
            ? (result.rows ? 'All printed records were excluded.' : 'The block contains no record rows.')
            : 'This scan would produce category summaries.'}
            {result.matches && result.estimate===result.rows && ' The counters are consistent with 80870004.'}</small>
        </> : <>
          <strong>{result.matches ? 'Count matches' : 'Count differs'} · Category {summary.category}</strong>
          <small>{result.counted.length} in the block, {summary.count} in {code}.</small>
        </>}
        <small>All seven counters agree with the printed rows. {result.checksummed ? 'Checksums match.' : 'No checksums supplied.'}</small>
        {result.estimate!==result.rows && <small>Header estimate {result.estimate} · {result.rows} rows printed.
          The parser can count differently. Check that the capture is complete.</small>}
        {result.excluded>0 && <small>Excluded from totals · {result.excluded} rows in categories 7–15.</small>}
      </>)}
    </div>
    {result?.ok && <FormatWarning scan={result}/>}
    {result?.ok && <BootAttempts counts={result.counts} code={code}/>}
    {result?.ok && result.counted.length>0 && <details>
      <summary>{summary.category===null ? 'Eligible' : 'Category '+summary.category} records ({result.counted.length})</summary>
      {result.counted.map(r=><small key={r.index}>Row {r.index} · {r.word} · CpuId {r.cpu} · ErrType {r.type} · ErrCode {r.error}</small>)}
    </details>}
    </>}
  </details>;
}

function BootWindow({summary,code,printed,setPrinted}: {
  code:string; summary:NonNullable<ReturnType<typeof bootSummary>>;
  printed:string; setPrinted:(value:string)=>void;
}) {
  const {spm} = layout.window;
  const [selector,setSelector] = useState('');
  const [first,setFirst] = useState('');
  const [limit,setLimit] = useState('');
  const [bytes,setBytes] = useState('');
  const scan = bytes.trim() ? compareBootWindow(bytes,first,limit,summary) : null;
  const selection = bootPointerSelection(selector,scan?.ok ? scan.sameBounds : undefined);
  const result = selection && !selection.ok ? null : scan;
  const comparison = result?.ok && printed.trim() ? compareBootCaptures(result,printed,summary) : null;
  return <>
    <p>Use the two pointers read before the data blocks. Values inside the block may differ.
      The bytes alone cannot identify the boot or distinguish EAP from EFC.</p>
    <small>{spm.kernelCount} EAP kernel files place Titania SPM at 0x{spm.base.toString(16).toUpperCase()}.
      Adding controller offset 0x{spm.offset.toString(16).toUpperCase()} gives the parser base 0x{bootLocation(0).address}.
      Physical mapping unverified.</small>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(130px,100%),1fr))',gap:8}}>
      <label style={{display:'block'}}>Selector 0 (optional)
        <input style={{width:"100%"}} value={selector} placeholder="8 hex digits" spellCheck={false} autoComplete="off"
          onChange={e=>setSelector(e.target.value)}/>
      </label>
      <label style={{display:'block'}}>Start pointer
        <input style={{width:"100%"}} value={first} placeholder="8 hex digits" spellCheck={false} autoComplete="off" maxLength={10}
          onChange={e=>setFirst(e.target.value)}/>
      </label>
      <label style={{display:'block'}}>Limit pointer
        <input style={{width:"100%"}} value={limit} placeholder="8 hex digits" spellCheck={false} autoComplete="off" maxLength={10}
          onChange={e=>setLimit(e.target.value)}/>
      </label>
    </div>
    <small>Use the full selector 0 reply from {layout.window.selector.reply} for this scan.
      An EAP revision name alone cannot select the pointers.</small>
    {selection && <div aria-live="polite" className="boot-crosscheck">
      {!selection.ok ? <strong>{selection.error}</strong> : <>
        <strong>Start read at {selection.start} · Limit read at {selection.limit}</strong>
        {selection.matches!==undefined && <small>{selection.matches
          ? 'The selected pair inside the block matches the earlier readings.'
          : 'The selected pair inside the block differs. The scan still uses the earlier readings.'}</small>}
      </>}
      <small>{layout.window.selector.source}</small>
    </div>}
    <p>Paste 1,024 bytes in controller order from 2000, 2100, 2200 and 2300. Omit headers and offsets.</p>
    <textarea aria-label="Raw controller bytes" rows={4} spellCheck={false} autoComplete="off"
      placeholder="Hex bytes, for example A2 BC 12 34…" value={bytes} onChange={e=>setBytes(e.target.value)}/>
    <div role="status">{result && (!result.ok ? result.error : <>
      <strong>{summary.category===null ? (result.matches?'No eligible records':'Eligible records found')
        : `Category ${summary.category} · ${result.counted.length} of ${summary.count} expected · ${result.matches?'Count matches':'Count differs'}`}</strong>
      <small>{result.rows} rows scanned · {result.excluded} excluded</small>
      <small>Category totals · {result.counts.map((n,i)=>i+' = '+n).join(' · ')}</small>
      {result.reversed && <small>Limit below start. The firmware skips the scan.</small>}
      {result.partial && <small>The limit falls inside the last scanned word. EMC reads the whole word.</small>}
      <small>{result.sameBounds.length ? 'Matching pointer offsets in this block · '+result.sameBounds.map(pair=>
        pair.map(n=>'0x'+n.toString(16).toUpperCase()).join(' / ')).join(', ')+'.'
        : 'Neither embedded pointer pair matches. Check byte order and capture timing.'} The earlier readings determine the range.</small>
    </>)}</div>
    {result?.ok && <FormatWarning scan={result}/>}
    {result?.ok && <div className="boot-crosscheck">
      <label>Compare with SCC output (optional)
        <textarea rows={4} aria-label="SCC block for controller comparison" spellCheck={false} autoComplete="off"
          placeholder="Paste the full # [SCC] block, including all seven totals"
          value={printed} onChange={e=>setPrinted(e.target.value)}/>
      </label>
      {comparison && <div aria-live="polite">
        {!comparison.ok ? <small>{comparison.error}</small> : <>
          <strong>{comparison.agrees
            ? result.rows ? 'Scanned words and counters agree' : 'Both scans are empty'
            : 'SCC output differs from the window'}</strong>
          <small>{comparison.sameTotals ? 'All seven totals agree.' : 'Category totals differ.'}
            {' '}{comparison.checksummed ? 'SCC checksums match.' : 'No SCC checksums supplied.'}</small>
          {!comparison.sameHeader && <small>Header estimate · SCC {comparison.printedEstimate} · From pointers {result.estimate}</small>}
          {!comparison.sameRange && <small>Different row ranges · SCC starts at {comparison.printedStart ?? '—'} ({comparison.printedRows} rows)
            {' '}· Window starts at {result.records[0]?.index ?? '—'} ({result.rows} rows)</small>}
          {comparison.first && <small>{comparison.differences} differing {comparison.differences===1?'word':'words'}.
            {' '}First at row {comparison.first.index}, controller offset 0x{comparison.first.offset}.
            {' '}Window {comparison.first.raw} · SCC {comparison.first.printed}.</small>}
          {comparison.reversed && <small>Reversing each four-byte word matches the printed words. Check the capture format. Input left unchanged.</small>}
          <small>The comparison includes excluded rows. It cannot establish a shared boot or stage.</small>
        </>}
      </div>}
    </div>}
    {result?.ok && <BootAttempts counts={result.counts} code={code}/>}
    {result?.ok && result.counted.length>0 && <details>
      <summary>Matching records ({result.counted.length})</summary>
      {result.counted.map(r=><small key={r.index}>Row {r.index} · {r.word} · CpuId {r.cpu} · ErrType {r.type} · ErrCode {r.error}
        <br/>Controller offset 0x{bootLocation(r.index).offset} · Parser address 0x{bootLocation(r.index).address}</small>)}
    </details>}
    <small>{spm.source}</small>
  </>;
}
