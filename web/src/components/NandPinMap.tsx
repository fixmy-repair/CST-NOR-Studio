import { FcPowerMap } from './FcPowerMap';
import { useState } from 'react';
import { findNandPins } from '../lib/nand-pins';

export function NandPinMap({code}: {code: string}) {
  const [open,setOpen] = useState(false);
  const [query,setQuery] = useState('');
  const [conflicts,setConflicts] = useState(false);
  if (!/^(?:0x)?(?:8091|C016)[0-9a-f]{4}$/i.test(code)) return null;
  const rows = open ? findNandPins(query,conflicts) : [];
  return <><FcPowerMap/><details className="gddr6-map nand-map" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>NAND pin reference · 12 channels</summary>
    {open && <div className="gddr6-bank">
      <small>Board reference only. This code does not select a NAND channel.
        Sony EDM-010 and EDM-020 schematics, pp. 16 and 18. Pin pairs follow the symbol roles.</small>
      <small>Only EDM-010 has a boardview here. Split or shared nets flag source discrepancies.
        They cannot establish an open or short. We have no confirmation that parts marked XX are fitted.</small>
      <div className="gddr6-signals">
        <input type="search" aria-label="Search NAND pins" placeholder="CH9, IC4205 P5, WE or R4040"
          value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      <label><input type="checkbox" checked={conflicts} onChange={e=>setConflicts(e.target.checked)}/> Show discrepancies only</label>
      <small role="status">{rows.length} of 204 pin pairs</small>
      {rows.length>0 && <div className="gddr6-scroll" key={query+conflicts} tabIndex={0} role="region" aria-label="NAND pin results">
        <table aria-label="NAND channel pins">
          <thead><tr><th>Signal · EDM-010 check</th><th>IC4001</th><th>NAND</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.channel+'-'+r.role}>
            <td>CH{r.channel} · {r.role}
              {r.status==='pair' && <small>Same net</small>}
              {r.status==='series' && <small>Via {r.series} · XX</small>}
              {r.pull && <small>{r.pull} to VDDQFIO · {r.mark==='XX' ? 'XX' : '4.7 kΩ'}</small>}
              {r.printed!==r.channel && <small className="gddr6-gap">EDM-010 p. 18 · {r.printed===null ? 'No channel label' : 'Printed CH'+r.printed}. EDM-020 prints CH{r.channel}.</small>}
              {r.status==='split' && <small className="gddr6-gap">Separate net IDs{r.role==='AD4' && ' · P5 shares the WE net ID'}</small>}
              {r.status==='shared' && <small className="gddr6-gap">M6 shares a net ID with P5 (AD4)</small>}
            </td>
            <td>{r.fc}</td><td>{r.ref}<br/>{r.pad}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </div>}
  </details></>;
}
