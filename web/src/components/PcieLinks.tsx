import {useState} from 'react';
import {accessStatus} from '../generated/error-codes.json';
import {decodePcieSample,sampleInputs,type Sample} from '../lib/pcie-sample';
import '../styles/pcie-links.css';

function SavedPcieSample() {
  const [sample,setSample] = useState<Sample>({});
  const lines = decodePcieSample(sample);
  return <details className="pcie-sample">
    <summary>Decode a saved PCIe sample</summary>
    <small>Use eight hex digits per word from one section. Offsets are relative to its base. Leave missing words blank. These fields are separate from the UART error record.</small>
    {sampleInputs.map(([key,label,offset])=><label key={key}>
      <span>{label} · +{offset}</span>
      <input value={sample[key] ?? ''} spellCheck={false} autoComplete="off"
        onChange={event=>setSample({...sample,[key]:event.target.value})}/>
    </label>)}
    <output>{lines.map(line=><span key={line}>{line}</span>)}</output>
    {Object.values(sample).some(Boolean) && <button type="button" onClick={()=>setSample({})}>Clear sample</button>}
  </details>;
}

const {pages,signals} = accessStatus.pcieLinks;
const groups = [['SOC','SoC'],['FC','Flash controller'],['M2','M.2'],['WIFI','Wi-Fi']];
const page = (part:string) => pages[part as keyof typeof pages];

export function PcieLinks({code}: {code:string}) {
  const [open,setOpen] = useState(false);
  const [selected,select] = useState('');
  if (!/^(?:0x)?(?:C01[5A][0-9a-f]{4}|80840000)$/i.test(code)) return null;
  const line = signals.find(item=>item.signal===selected);
  const linkDown = code.endsWith('80840000');
  const clock = /^(?:0x)?C01A/i.test(code);
  return <details className="pcie-links" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>PCIe wiring · EDM-010 and EDM-020</summary>
    {open && <>
      <small>{linkDown ? 'PCIe Link Down is a fixed code. The event bit does not identify a link.' :
        clock ? 'The clock buffer report does not select a clock output.' :
        'The redriver report does not identify a link or establish an M.2 fault.'} Fitted parts and active routing are unverified.</small>
      {linkDown && <small>The separate status display lists {accessStatus.pcieLinks.sections.join(', ')}. Bit 29 of its status word selects Link-up or Link-down. The saved code contains no speed or width.</small>}
      <select aria-label="PCIe signal" value={selected} onChange={e=>select(e.target.value)}>
        <option value="">Choose a signal</option>
        {groups.map(([key,name])=><optgroup key={key} label={name}>
          {signals.filter(row=>row.link===key).map(row=>
            <option key={row.signal} value={row.signal}>{row.signal}</option>)}
        </optgroup>)}
      </select>
      {line && <div aria-live="polite">
        <small>Sony drawings · EDM-010 and EDM-020</small>
        <div className="pcie-path">
          {[line.a,line.b].map(end=><span key={end.part}>
            {end.part} · p{page(end.part)}
            <b>{end.part==='CN4501'?'Pin':'Ball'} {end.pin}</b>
          </span>)}
          <span>{line.series ?? 'Direct'}</span>
        </div>
        {line.link==='SOC' && line.signal.startsWith('D85_') &&
          <small>SoC lane {line.signal.at(-2)} maps to IC4001 endpoint lane {3-Number(line.signal.at(-2))}. Their N/P labels are reversed.</small>}
        <small>EDM-010 boardview only · {line.layoutPad
          ? `${line.b.part} pad ${line.layoutPad} corresponds to drawing ${line.b.part==='CN4501'?'pin':'ball'} ${line.b.pin}.`
          : 'Both endpoint labels match the drawing.'}</small>
      </div>}
      {linkDown && <SavedPcieSample/>}
    </>}
  </details>;
}
