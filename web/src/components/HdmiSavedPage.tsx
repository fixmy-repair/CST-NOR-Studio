import { useState } from 'react';
import { accessStatus } from '../generated/error-codes.json';
import { parseHdmiPage,parseHdmiSnapshot } from '../lib/hdmi-slog';

export function HdmiSavedPage() {
  const [text,setText] = useState('');
  const result = text.trim() ? parseHdmiPage(text) : null;
  return <details className="uart-match boot-diagnostics" onToggle={event=>{
    if (!event.currentTarget.open) setText('');
  }}>
    <summary>Inspect HDMI saved events on page 9</summary>
    <p>Use a confirmed key 0x10, full selector 0x101 reply from EMC {accessStatus.i2cTrace.pageScope.versions.join(' or ')}.
      Only format 8 is supported. The saved code omits the page number.</p>
    <textarea rows={3} aria-label="HDMI page 9 hex" spellCheck={false} autoComplete="off" value={text}
      placeholder="Reply or 1,023 / 1,024 payload bytes in hex" onChange={e=>setText(e.target.value)}/>
    <div role="status">{result && (!result.ok ? result.error : <>
      <strong>{result.rows.length} of 31 HDMI slots with printable RTCs</strong>
      <small>{result.checked?'Header and response checksum match.':'Payload only. Page identity unverified.'}</small>
      <small>Physical order only. These events cannot identify the cause of an Error Manager code.</small>
      {result.partial ? <small>Category 6 is missing. A partial lookup can leave this region zeroed.</small>
        : <small>Category 6 meaning unknown.{result.short?' Its last byte is outside the declared response.':''}</small>}
    </>)}</div>
    {result?.ok && result.rows.map(r=><small key={r.slot}>
      Slot {r.slot} · RTC {r.rtc} · Event {r.id} · {r.raw}<br/>{r.title} · {r.detail}
    </small>)}
    <small>{accessStatus.hdmiSavedPage.source}</small>
  </details>;
}

const snapshot = accessStatus.hdmiSnapshot;
export function HdmiSnapshot() {
  const [text,setText] = useState('');
  const result = text.trim() ? parseHdmiSnapshot(text) : null;
  const board = snapshot.hardware;
  return <details className="uart-match boot-diagnostics" onToggle={event=>{
    if (!event.currentTarget.open) setText('');
  }}>
    <summary>Inspect the EDID cache on page 10</summary>
    <p>Use a confirmed key 0x10, full selector 0x101 reply. Reviewed EMC versions include {snapshot.versions.join(', ')}.
      The page omits the block count. A failed or skipped read can leave old data.</p>
    <textarea rows={3} aria-label="HDMI page 10 hex" spellCheck={false} autoComplete="off" value={text}
      placeholder="Reply or 1,023 / 1,024 payload bytes in hex" onChange={e=>setText(e.target.value)}/>
    <div role="status">{result && (!result.ok ? result.error : <>
      <small>{result.checked?'Header and response checksum match.':'Payload only. Page identity unverified.'}</small>
      {result.empty ? <strong>All zeros. This can occur with no copy or a zero source. Transmitter type is unknown.</strong> : <>
        <strong>State word 0x{result.state} · meaning unresolved</strong>
        {result.blocks.map(b=><small key={b.index}>
          Block {b.index} · {b.check}<br/>Sum of first 127 bytes {b.sum} · Computed 0x{b.computed}
          {b.actual!==null && ' · Stored 0x'+b.actual}
        </small>)}
        <small>These checks describe cached bytes. They cannot establish a live EDID failure or an HDMI event.</small>
      </>}
    </>)}</div>
    <small>{board.boards.join(' and ')} schematics · {board.boardviewScope} boardview</small>
    {board.lines.map(l=><small key={l.label}>{l.label} · CN3001 pin {l.cn} to IC3001 pin {l.ic} · {l.part} {board.pullOhms} Ω to pin 18 supply</small>)}
    <small>These are display connector lines. The HDMI host control bus uses separate pins.</small>
    <small>{snapshot.source}</small>
  </details>;
}
