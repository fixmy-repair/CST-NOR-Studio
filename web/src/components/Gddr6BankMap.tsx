import { useState } from 'react';
import { Gddr6Report } from './Gddr6Report';
import { findGddr6Balls } from '../lib/gddr6-balls';
import type { CodeEntry } from '../lib/codes';

// Upper side as printed in Sony GDDR6 Location, pages 4–5. Diagram is schematic.
const locations: Record<string, [number, number]> = {
  'upper-left': [3, 31], 'upper-inner-left': [78, 3], 'upper-inner-right': [153, 3], 'upper-right': [228, 31],
  'lower-left': [3, 109], 'lower-inner-left': [78, 137], 'lower-inner-right': [153, 137], 'lower-right': [228, 109],
};

type Bank = NonNullable<CodeEntry['memoryBanks']>[number];

function InspectionReference({selected, banks}: {selected: Bank[]; banks: Bank[]}) {
  const [open, setOpen] = useState(false);
  return <details className="gddr6-bank" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>GDDR6 inspection · Channel lookup</summary>
    <small>Oberon / Oberon+ · Match each reported bank to the UMC row in a separate inspection report.
      The UART bitmap contains no channel counts.</small>
    <div className="gddr6-scroll">
      <table aria-label="Inspection regions for reported banks">
        <thead><tr><th>Bank · UMC · PHY</th><th>Ch0 region</th><th>Ch1 region</th></tr></thead>
        <tbody>{selected.map(({bank, umc, channel, inspectionRegions}) =>
          <tr key={bank}>
            <td>{bank} · {umc} · {channel}</td>
            <td>{inspectionRegions[0]}</td><td>{inspectionRegions[1]}</td>
          </tr>)}</tbody>
      </table>
    </div>
    <small>Region numbers identify where the inspection tool assigns a comparison.
      Each Ch0 or Ch1 count increases once per mismatching word, even if several bits differ.</small>
    {open && <Gddr6Report banks={banks}/>}
  </details>;
}

function SharedRails({supply}: {supply: Bank['supply']}) {
  const {balls, vmemio, vpp, enable} = supply;
  const branch = (input: typeof enable.boards['EDM-010']['vmemio']) =>
    `${input.reference} pin ${input.pin} (${input.function})`;
  return <details className="gddr6-bank">
    <summary>Shared supplies for all eight banks</summary>
    <small>Board schematics, pp. 9–12 and 26. The bitmap carries no voltage readings.</small>
    <small><b>Both boards · VDD and VDDQ</b><br/>{vmemio.join(' → ')}</small>
    <small>VDD · {balls.VDD.join(', ')}<br/>VDDQ · {balls.VDDQ.join(', ')}</small>
    <small><b>VPP · {balls.VPP.join(', ')}</b></small>
    {Object.entries(vpp).map(([board, path]) =>
      <small key={board}>{board} · {path.join(' → ')}</small>)}
    <small><b>Shared enable · {enable.signal} · {enable.point}</b><br/>
      {enable.controller} {enable.ball} ({enable.gpio}) · pp. 20, 26<br/>
      EDM-010 routing supports the abbreviated M9 label. EDM-020 prints the full name.
    </small>
    {Object.entries(enable.boards).map(([board, inputs]) =>
      <small key={board}><b>{board}</b><br/>
        VMEMIO · {branch(inputs.vmemio)}<br/>
        VPP · {branch(inputs.vpp)}
      </small>)}
    <small className="gddr6-gap">The EDM-010 boardview groups the 32 VPP balls on a separate net from the likely regulator output.
      Continuity to IC7111 remains unverified. EDM-020 is schematic only.</small>
  </details>;
}

// Diagram is centered on the RAM footprint. Only the processor view flips X.
const grid = [...'ABCDEFGHJKLMNPRTUV'].flatMap((row, i) =>
  [1,2,3,4,5,10,11,12,13,14].map(n => ({ball: row+n, x: (n-7.5)*12, y: (i-8.5)*12})));

function ComponentLocator({bank}: {bank: Bank}) {
  const [open, setOpen] = useState(false);
  const [face, setFace] = useState('RAM');
  const [index, setIndex] = useState(0);
  const {angle, parts} = bank.edm010Placement;
  const visible = parts.filter(p => p.face === face);
  const selected = visible[index];
  const mirror = face === 'RAM' ? 1 : -1;
  const describe = ({ball,reference}: typeof selected) => {
    if (ball === 'J1') return 'Reset · GND';
    if (ball === 'K1') return 'VREFC · ' + (bank.circuit.upper.includes(reference) ? 'VMEMIO' : 'GND');
    return (ball === 'J14' ? 'ZQ_A' : 'ZQ_B') + ' · GND';
  };
  return <details className="gddr6-signals gddr6-locator" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{bank.reference} · EDM-010 component locator</summary>
    {open && <>
      <div className="gddr6-sides" role="group" aria-label={bank.reference+' board side'}>
        {['RAM','Processor'].map(side =>
          <button type="button" key={side} aria-pressed={side===face} onClick={() => {
            if (side!==face) {setIndex(0); setFace(side);}
          }}>{side} side</button>)}
      </div>
      <small>{face === 'RAM' ? 'Upper side in the bank map orientation.' :
        'Viewed from the processor side. The RAM footprint is mirrored left to right.'}</small>
      <svg viewBox="-162 -144 324 288" role="img"
        aria-label={`${bank.reference} · ${face} side · marker ${index+1} · ${selected.reference} on ${selected.ball}`}>
        <g transform={`scale(${mirror} 1) rotate(${angle})`}>
          <rect x="-86" y="-110" width="172" height="220" rx="5" fill="#142337" stroke="#536882"
            strokeDasharray={mirror<0 ? '5 4' : undefined}/>
          {grid.map(({ball,x,y}) => {
            const active = ball===selected.ball;
            return <circle key={ball} cx={x} cy={y} r={active || ball==='A1'?4.8:2.9}
              fill={active?'#ffcf73':ball==='A1'?'#57e4ed':'#45627f'}
              stroke={active?'#fff2d6':undefined}/>;
          })}
        </g>
        {visible.map((part,i) =>
          <g key={part.reference} transform={`translate(${part.x*12*mirror} ${part.y*12})`}
            onClick={()=>setIndex(i)} style={{cursor:'pointer'}}>
            <title>{part.reference} · {part.ball}</title>
            <circle r="9.5" fill={i===index?'#ffcf73':'#2e547c'} stroke={i===index?'#ffe7ac':'#9bc6ed'}/>
            <text y="4.2" fontSize="12" fontWeight="700" textAnchor="middle"
              fill={i===index?'#162336':'#fff'}>{i+1}</text>
          </g>)}
      </svg>
      <small aria-live="polite"><b>{selected.reference} · {selected.ball}</b> · {describe(selected)}</small>
      <small>Cyan marks A1. Amber marks the selected part and its RAM ball.</small>
      <div className="gddr6-key" role="group" aria-label={bank.reference+' components'}>
        {visible.map((part,i) => <button type="button" key={part.reference} aria-pressed={index===i}
          onClick={()=>setIndex(i)}><b>{i+1}</b> {part.reference} · {part.ball}</button>)}
      </div>
      <small>Approximate centers from the EDM-010 boardview. Schematic references matched by circuit.
        Fitting and faults are unverified.</small>
    </>}
  </details>;
}

function ViaPosition({label, offset}: {label: string; offset: number[]}) {
  const [x,y] = offset;
  const shift = (n: number, negative: string, positive: string) =>
    n ? (Math.abs(n)/100).toFixed(2) + ' ' + (n < 0 ? negative : positive) : '';
  return <figure>
    <figcaption>{label}</figcaption>
    <svg viewBox="-55 -55 110 110" aria-hidden="true">
      <path d="M-50 0H50 M0 -50V50" stroke="#49627e"/>
      <circle r="25" fill="none" stroke="#678097" strokeDasharray="2 3"/>
      <circle r="5" fill="#8fc0ff"/>
      <circle cx={x/4} cy={y/4} r="4" fill="#0d1828" stroke="#ffcf73" strokeWidth="2.5"/>
    </svg>
    <span>{[shift(x,'left','right'),shift(y,'up','down')].filter(Boolean).join(' · ')}</span>
  </figure>;
}

function SignalVias({reference, signal}: {reference: string; signal: Bank['signals'][number]}) {
  return <div className="gddr6-vias" aria-live="polite">
    <b>EDM-010 · {signal.net}</b>
    <small>View each face separately. The gold ring marks a via relative to the blue ball center.
      Distances use RAM ball pitch. The dashed circle marks one pitch.</small>
    <div>
      {signal.ramVia && <ViaPosition label={reference+' '+signal.ram+' · RAM face'} offset={signal.ramVia}/>}
      {signal.apuVia && <ViaPosition label={'IC1002 '+signal.apu+' · Processor face'} offset={signal.apuVia}/>}
    </div>
    {signal.split ? <small className="gddr6-gap">Split net · Path to IC1002 {signal.apu} unverified.</small>
      : <small>{signal.vias === 1 ? 'One shared via shown on the nearer face.' :
          signal.vias === 3 ? 'Two end vias shown. The reset branch has a third via.' : 'Both end vias shown.'}
        {' '}Drawing only. Continuity unmeasured.</small>}
  </div>;
}

function BankSignals({bank}: {bank: Bank}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const matches = open ? findGddr6Balls(bank, filter) : [];
  const [selected, setSelected] = useState('');
  const activeBall = matches.length === 1 ? matches[0].ram : selected;
  const signal = bank.signals.find(s => s.ram === activeBall);
  const gap = bank.signals.find(s => s.split);
  const {circuit, supply, reset} = bank;
  const leg = ([r, c]: string[], i: number) =>
    `${r} (${supply.dividerOhms[i] / 1000} kΩ) in parallel with ${c} (${supply.parallelMicrofarads[i]} µF)`;
  return <div className="gddr6-bank">
    <small>
      <b>Bank {bank.bank} · {bank.position}</b> · {bank.umc} · Channel {bank.channel}<br/>
      {bank.reference} {bank.resetBall} · {bank.resetNet} · IC1002 {bank.processorBall} (pp. 6, {bank.schematicPage})
    </small>
    <small>Reset to ground · {reset.resistor} ({reset.ohms / 1000} kΩ) in parallel with {reset.capacitor} ({reset.picofarads} pF)</small>
    {gap && <small className="gddr6-gap">
      EDM-010 · {gap.net} appears on separate nets in the boardview. Continuity is unverified.
    </small>}
    <ComponentLocator bank={bank}/>
    <details className="gddr6-signals">
      <summary>{bank.reference} · {circuit.vrefc} and ZQ</summary>
      <small>Both boards · Schematic p. {bank.schematicPage} · Values as drawn</small>
      <small>K1 to VMEMIO · {leg(circuit.upper, 0)}<br/>K1 to ground · {leg(circuit.lower, 1)}</small>
      <small>J14 (ZQ_A) · {circuit.zqA}<br/>K14 (ZQ_B) · {circuit.zqB}<br/>
        Each connects to ground through {supply.zqOhms} Ω.</small>
    </details>
    <details className="gddr6-signals" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{bank.reference} · 180 balls · {bank.signals.length} schematic signals to IC1002</summary>
      {open && <>
        <small>EDM-010 / EDM-020 ball names · Layers and via counts cover the EDM-010 RAM net only.</small>
        <input type="search" placeholder="Ball, net or part, e.g. J5 or CABI" aria-label={`Search ${bank.reference} net or ball`}
          value={filter} onChange={e => { setFilter(e.target.value); setSelected(''); }}/>
        <small>Use {bank.reference} J5 or IC1002 with a ball name to search one side. Select a signal to see its EDM-010 vias.</small>
        <small role="status">{matches.length} of 180 balls</small>
        {signal && <SignalVias reference={bank.reference} signal={signal}/>}
        {matches.length > 0 && <div className="gddr6-scroll" tabIndex={0} role="region"
          aria-label={`${bank.reference} signal results`}>
          <table aria-label={`${bank.reference} package balls`}>
            <thead><tr><th>Signal or function</th><th>{bank.reference}</th><th>IC1002</th></tr></thead>
            <tbody>{matches.map(({label, ram, apu, detail, split}) =>
              <tr key={ram}>
                <td>{apu && matches.length > 1
                  ? <button type="button" aria-pressed={ram === selected} aria-label={'Show vias for '+label}
                      onClick={() => setSelected(ram === selected ? '' : ram)}>{label}</button>
                  : label}
                  <small>{detail}</small>
                  {split && <small className="gddr6-gap">Split in boardview</small>}
                </td>
                <td>{ram}</td><td>{apu ?? '—'}</td>
              </tr>)}</tbody>
          </table>
        </div>}
      </>}
    </details>
  </div>;
}

export function Gddr6BankMap({banks}: {banks: NonNullable<CodeEntry['memoryBanks']>}) {
  const selected = banks.filter(bank => bank.reported);
  const summary = selected.length ? 'Reported banks ' + selected.map(b => b.bank).join(', ') : 'No banks reported';
  return <details className="gddr6-map">
    <summary>A/B chassis bank map</summary>
    <small>EDM-010 / EDM-020 · Upper side in Sony’s orientation</small>
    <svg viewBox="0 0 300 184" role="img" aria-label={summary}>
      <rect x="84" y="55" width="132" height="74" rx="6" fill="#152438" stroke="#425571"/>
      <g textAnchor="middle" fontSize="12" fill="#c8d4e5">
        <text x="150" y="88">APU</text>
        <text x="150" y="105">IC1002</text>
        {banks.map(({bank, position, reference, reported}) => {
          const [x, y] = locations[position];
          return <g key={bank} transform={`translate(${x} ${y})`} fill={reported ? '#071627' : '#c8d4e5'}>
            <rect width="69" height="44" rx="5" fill={reported ? '#8fc0ff' : '#1c2839'}
              stroke={reported ? '#d7ebff' : '#425571'} strokeWidth={reported ? 2 : 1}/>
            <text x="34.5" y="17" fontWeight="600">{reported ? '✓ ' : ''}Bank {bank}</text>
            <text x="34.5" y="33">{reference}</text>
          </g>;
        })}
      </g>
    </svg>
    {selected.length ? <>
      <InspectionReference key={summary} selected={selected} banks={banks}/>
      <SharedRails supply={selected[0].supply}/>
    </> : <small>{summary}</small>}
    {selected.map(b => <BankSignals key={b.bank} bank={b}/>)}
    <small>Check marks show reported banks. The code alone cannot identify a faulty part or signal.</small>
  </details>;
}
