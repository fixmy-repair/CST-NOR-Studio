import { useState } from 'react';
import { fcDiagnostics as layout } from '../generated/error-codes.json';
import { uartChecksum } from '../lib/uart-error-record';

const codePattern = /^(?:0x)?808A([0-9a-f]{4})$/i;
const rx = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z RX /;
const wordPattern = new RegExp(`^([0-9a-fA-F]{${layout.digits}})(?::([0-9a-fA-F]{2}))?$`);

export function compareControllerTemperature(input: string, code: string) {
  const payload = codePattern.exec(code)?.[1]?.toUpperCase();
  if (!payload) return {ok:false, error:'Select an exact 808A code.'} as const;
  const line = input.replace(/\r?\n$/, '').replace(rx, '');
  const match = line.startsWith(layout.prefix) && !/[\r\n]/.test(line)
    ? wordPattern.exec(line.slice(layout.prefix.length)) : null;
  if (!match) return {ok:false, error:'Expected one complete # [USC] tempr line with four hex digits.'} as const;
  const [,raw,checksum] = match;
  if (checksum && uartChecksum(layout.prefix+raw)!==checksum.toUpperCase()) {
    return {ok:false, error:'Checksum mismatch. Check the original line.'} as const;
  }
  const value = Number.parseInt(raw,16);
  const signed = value & 0x8000 ? value-65536 : value;
  const [low,high] = layout.bounds;
  const word = raw.toUpperCase();
  return {ok:true, word, signed, inRange:signed>=low && signed<=high,
    matches:word===payload, checked:Boolean(checksum)} as const;
}

export function ControllerTemperature({code}: {code:string}) {
  const [text,setText] = useState('');
  if (!codePattern.test(code)) return null;
  const result = text ? compareControllerTemperature(text,code) : null;
  return <details className="uart-match" onToggle={event => {
    if (!event.currentTarget.open) setText('');
  }}>
    <summary>Compare controller temperature</summary>
    <p>Paste one raw or timestamped RX line. The Flash Controller word is separate from the SoC and environment readings.</p>
    <textarea rows={2} aria-label={`Controller temperature for ${code}`} spellCheck={false}
      autoComplete="off" placeholder={layout.prefix+'0028:1D'} value={text} onChange={e=>setText(e.target.value)}/>
    <div role="status">
      {result && (!result.ok ? result.error : <>
        <strong>{result.matches ? 'Same word' : 'Different words'}</strong>
        <p>Printed 0x{result.word} · {result.inRange
          ? `${result.signed} °C if fresh`
          : `signed ${result.signed}, outside the conversion range`} · {result.checked ? 'Checksum verified' : 'No checksum'}</p>
        {result.word==='FFFF' && <p>FFFF can represent −1 °C here. The unavailable marker belongs to the separate record fields.</p>}
        {result.word==='0000' && <p>A successful read can give zero. The worker can also log 808A0000 after a failed read.</p>}
        <p>A disabled read can reuse an earlier word. Matching values cannot establish a fresh reading or the same event.</p>
      </>)}
    </div>
    <small>Print path verified offline in {layout.versions.length} EMC versions. Neither retained 1.12.1 image contains this handler.</small>
  </details>;
}
