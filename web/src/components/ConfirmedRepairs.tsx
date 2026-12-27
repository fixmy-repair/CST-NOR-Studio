import { useId, useRef, useState } from 'react';
import type { CodeEntry, RepairTrace } from '../lib/codes';

function CircuitTrace({trace, board, photo}: {trace: RepairTrace; board: string; photo: string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [selected, select] = useState(trace.points[0].id);
  const reference = trace.reference;
  return <>
    <button type="button" className="button trace-open" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>Circuit trace and diagnostic checks</button>
    <dialog className="repair-trace" ref={dialog} aria-labelledby={title}>
      <header>
        <h2 id={title}>{board} · Circuit trace and diagnostic checks</h2>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <div className="trace-body">
        <div className="trace-map">
          <div className="trace-photo">
            <img src={photo} alt={board + ' board with the failed capacitor circled in red'} loading="lazy"/>
            <svg viewBox="0 0 100 100" aria-hidden="true">
              {trace.points.map(p => <line key={p.id} x1={p.x} y1={p.y} x2={p.tipX} y2={p.tipY}/>)}
            </svg>
            {trace.points.map(p => <button type="button" key={p.id} aria-label={p.id + ' · ' + p.label}
              style={{left: p.x + '%', top: p.y + '%'}} aria-pressed={selected === p.id}
              onClick={() => select(p.id)}>{p.id}</button>)}
          </div>
          <div className="trace-key">
            <h3>Photo landmarks · {board}</h3>
            {trace.points.map(p => <button type="button" key={p.id} aria-pressed={selected === p.id}
              onClick={() => select(p.id)}>
              <b>{p.id}</b><span><strong>{p.label}</strong>{p.note}</span>
            </button>)}
          </div>
        </div>
        <section className="trace-checks">
          <h3>Unverified connections · {board}</h3>
          <p>{trace.preparation}</p>
          {trace.unverified.map(item => <div key={item.connection}>
            <strong>Unverified · {item.connection}</strong>
            {item.check}
          </div>)}
        </section>
        <section className="trace-reference">
          <h3>{reference.board} schematic only · Unverified on {board}</h3>
          {reference.paths.map(path => <div key={path}>{path}</div>)}
          <p>{reference.limit}</p>
          <small>{reference.source}</small>
        </section>
        <section>
          <h3>Firmware behavior · Verified in offline tests</h3>
          <p>{trace.firmware}</p>
        </section>
      </div>
    </dialog>
  </>;
}

export function ConfirmedRepairs({repairs}: {repairs: CodeEntry['confirmedRepairs']}) {
  return repairs?.map(repair => <span className="confirmed-repair" key={repair.photo}>
    <b>Confirmed repair · {repair.board}</b>
    <strong>{repair.fault}</strong>
    {repair.outcome}
    <a href={repair.photo} target="_blank" rel="noopener noreferrer">
      <img src={repair.photo} alt={repair.location} width="1899" height="1899" loading="lazy"/>
      Open full-size photo ↗
    </a>
    {repair.location}
    <small>{repair.scope}</small>
    {repair.trace && <CircuitTrace trace={repair.trace} board={repair.board} photo={repair.photo}/>}
  </span>);
}
