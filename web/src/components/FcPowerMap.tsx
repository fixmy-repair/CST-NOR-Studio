import { useState } from 'react';
import { fcPower, findDdrPins } from '../lib/fc-pins';

export function FcPowerMap() {
  const [open,setOpen] = useState(false);
  const [query,setQuery] = useState('');
  const [split,setSplit] = useState(false);
  const rows = open ? findDdrPins(query,split) : [];
  return <details className="gddr6-map fc-map" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>IC7501 supplies and Flash Controller DDR4</summary>
    {open && <div className="gddr6-bank">
      <small>RT5127GQW design only · Sony EDM-010 and EDM-020, pp. 16–18 and 28.
        The code cannot select a supply or DDR4 pin. Register bits have no verified rail mapping.</small>
      <small>Voltages are schematic labels. EDM-010 p. 16 also marks VOUT1 “T1:1.05V”.
        The 2.5 V DDR4 and NAND supplies are separate.</small>
      {fcPower.outputs.map(r=><details className="gddr6-bank" key={r.output}>
        <summary>VOUT{r.output} · {r.net} · {r.cl}</summary>
        <small>IC7501 {r.output===5 ? 'pin 19, feedback pin 18' : 'pin'+(r.pins.length>1?'s ':' ')+r.pins.join(', ')}
          {r.inductor && ' · LX'+r.output+' pins '+r.lx.join(', ')+' via '+r.inductor}</small>
        {!!r.fc.length && <small>IC4001 · {r.fc.join(', ')}</small>}
        {!!r.ddr.length && <small>IC4101 · {r.ddr.join(', ')}</small>}
        {r.output===2 && <small>IC4201–IC4206 · VCC</small>}
        {r.output===3 && <small>IC4201–IC4206 · VCCQ. Two EDM-010 boardview discrepancies at IC4204 G10 and IC4205 L4.</small>}
        {r.output===4 && <small>Also connects to IC7501 VIN5 pin 20.</small>}
        {r.output===5 && <small>25 branches through 49.9 Ω termination resistors. Search VTT below.</small>}
        {r.branches.map(b=><small key={b.ref}>{b.ref} · {b.net} · IC4001 {b.fc.join(', ')}</small>)}
      </details>)}
      <small>IC4101 is the Flash Controller’s DDR4 memory. The GDDR6 bank bitmap does not apply.
        Only EDM-010 has a boardview comparison. Separate net IDs cannot establish a physical open.</small>
      <div className="gddr6-signals">
        <input type="search" aria-label="Search DDR4 pins" placeholder="IC4001 D3, IC4101 D3, VTT or R4130"
          value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      <label><input type="checkbox" checked={split} onChange={e=>setSplit(e.target.checked)}/> Show split DDR4 pairs only</label>
      <small role="status">{rows.length} of {fcPower.signals.length} DDR4 pin pairs</small>
      {rows.length>0 && <div className="gddr6-scroll" key={query+split} role="region" aria-label="DDR4 pin results" tabIndex={0}>
        <table aria-label="Flash Controller DDR4 pins">
          <thead><tr><th>Signal · EDM-010 check</th><th>IC4001</th><th>IC4101</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.role}>
            <td>{r.role} → {r.function}
              {r.pull && <small>{r.pull} · 49.9 Ω to VTT</small>}
              {r.split ? <small className="gddr6-gap">Separate net IDs</small> : <small>Same net</small>}
            </td>
            <td>{r.fc}</td><td>{r.pad}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </div>}
  </details>;
}
