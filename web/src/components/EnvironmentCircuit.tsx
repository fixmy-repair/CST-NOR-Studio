import { useState } from 'react';
import { errlogLayout } from '../generated/error-codes.json';

const { boards, bindings, contactMatch, parts, boardviewScope } = errlogLayout.temperatures.environment;
const names = new Set([parts.pullUp, parts.railCap, parts.signalCap, parts.ntc, parts.sonyPart,
  bindings.signal, bindings.remote, bindings.padName, 'CN5102', 'CN101', contactMatch[1].label]);

export function environmentBoardIndex(query: string) {
  const name = query.trim().toUpperCase();
  if (names.has(name)) return 0;
  return boards.findIndex(b => name === b.led || name === b.assembly);
}

function SensorDiagram() {
  return <svg viewBox="0 0 336 208" role="img" aria-label="C5112 bypasses the supply above R5133. C5122 filters the E17 signal. The proposed cable links it to TH101 and C105 on the LED board.">
    <g stroke="#9eb3cf" strokeWidth="1.6" fill="none">
      <path d="M20 27H96V39l-5 4 10 6-10 6 10 6-5 4V101 M20 27V49m-9 0h18m-18 6h18m-9 0v16"/>
      <path stroke="#69dfc8" d="M14 101H157 M214 101H310 M96 101V134 M230 101V124 M310 101V134"/>
      <path stroke="#ffc576" strokeDasharray="4 4" d="M157 101H214"/>
      <path d="M86 134h20m-20 6h20m-10 0v38 M300 134h20m-20 6h20m-10 0v38"/>
      <path d="M230 124l-5 4 10 6-10 6 10 6-5 4v28 M216 151h4l19-25"/>
      {[ [20,71],[96,178],[230,178],[310,178] ].map(([x,y]) =>
        <path key={x} transform={`translate(${x} ${y})`} d="M-9 0H9M-6 4H6M-3 8H3"/>)}
      {[14,96,157,214,230,310].map(x=><circle key={x} cx={x} cy="101" r="2.5" fill="#69dfc8" stroke="none"/>)}
    </g>
    <g fill="#dce8fb" fontSize="11">
      <text x="10" y="17">{parts.rail}</text>
      <text x="34" y="48">{parts.railCap}</text><text x="34" y="62">{parts.railNf} nF</text>
      <text x="111" y="48">{parts.pullUp}</text><text x="111" y="62">{parts.ohms/1000} kΩ</text>
      <text x="9" y="94" fill="#69dfc8">{bindings.pad}</text>
      <text x="157" y="91" textAnchor="end">CN5102 · 2</text>
      <text x="214" y="91">CN101 · 5</text>
      <text x="185" y="118" textAnchor="middle" fill="#ffc576">Inferred</text>
      <text x="47" y="134">{parts.signalCap}</text><text x="47" y="148">{parts.signalNf} nF</text>
      <text x="211" y="142" textAnchor="end">{parts.ntc}</text>
      <text x="211" y="156" textAnchor="end">{parts.nominalOhms/1000} kΩ NTC</text>
      <text x="258" y="134">{parts.remoteCap}</text><text x="258" y="148">{parts.remoteNf} nF</text>
      <text x="8" y="201" fill="#69dfc8">{bindings.signal}</text>
      <text x="328" y="201" textAnchor="end" fill="#69dfc8">{bindings.remote}</text>
    </g>
  </svg>;
}

export function EnvironmentCircuit({ initialBoard }: {initialBoard?: number}) {
  const [visible,setVisible] = useState(initialBoard !== undefined);
  const [index,setIndex] = useState(initialBoard ?? 0);
  const board = boards[index];
  return <details className="worker-response env-circuit" open={visible}
    onToggle={event => setVisible(event.currentTarget.open)}>
    <summary>Local 2 · LED board circuit</summary>
    <small>Candidate sensor path. The link from firmware ADC channel {bindings.adc} to {bindings.pad} ({bindings.padName}) is unverified.</small>
    {visible && <>
      <div className="env-boards" role="group" aria-label="Main board revision">
        {boards.map((b,i) => <button key={b.main} type="button" aria-pressed={i===index}
          onClick={()=>setIndex(i)}>{b.main}</button>)}
      </div>
      <small aria-live="polite">{board.led} · {board.assembly} · {board.main===boardviewScope
        ? 'Schematic and boardview agree from E17 to CN5102 pin 2.'
        : 'Schematic only. Boardview route unchecked.'}</small>
      <SensorDiagram/>
      <small>All six labels match in reverse order. Cable continuity and fitted parts are unverified.</small>
      <table>
        <thead><tr><th>CN5102</th><th>Signal</th><th>CN101</th></tr></thead>
        <tbody>{contactMatch.map(c=><tr key={c.main} className={c.main===2?'env-signal':undefined}>
          <td>{c.main}</td><td>{c.label}</td><td>{c.led}</td>
        </tr>)}</tbody>
      </table>
      <small>Sony board manuals 0023e and 0043e, pp. 20–21, 30, 46–47. Assembly manuals 0013e and 0033e, p. 7.</small>
    </>}
  </details>;
}
