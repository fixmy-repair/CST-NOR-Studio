import {useRef, useState} from 'react';
import {errlogLayout} from '../generated/error-codes.json';
import {decodeErrorManagerContext} from '../lib/error-manager-context';
import {iccFileSize, iccHex, parseIccCapture, projectEmcErrors, type IccRecord} from '../lib/icc-records';
import {lookupErrorManagerCode} from '../lib/codes';
import {RecordTemperatures} from './RecordTemperatures';
import {PowerStateDetails} from './PowerStateDetails';

const {icc} = errlogLayout;
type Lookup = {onLookup:(code:string)=>void};

function RecordDetails({row,onLookup}: Lookup & {row:IccRecord}) {
  if (row.blank) return <p>All 32 bytes are FF. ShellCore skips this entry.</p>;
  const code = iccHex(row.ErrorEventCode);
  const entry = lookupErrorManagerCode(code);
  const context = decodeErrorManagerContext(row);
  const marker = code === 'FFFFFFFF';
  return <div className="evidence-entry">
    <strong>{code} · {marker ? 'Marker with other data' : entry?.label ?? 'Meaning not established'}</strong>
    {entry?.parameterDetails?.slice(0,2).map(detail=><small key={detail}>{detail}</small>)}
    <small>Last Seq {iccHex(row.PowerSequenceStepIdRaw,4)} · {context.psqStep}</small>
    <small>{context.osState} · {context.systemState}</small>
    <small>Up Cause {iccHex(row.PowerUpCauseSnapshot)} · {context.upCauses.join(', ') || 'No flags'}</small>
    <small>DevPm {iccHex(row.DevicePowerMgmtBitmap,4)} · {context.devicePower.join(', ') || 'No flags'}</small>
    <small>Recorded SoC {context.socTemperature} · Environment {context.externalTemperature}</small>
    {context.sequenceNote && <small>{context.sequenceNote}</small>}
    {context.thermalNote && <small>{context.thermalNote}</small>}
    <RecordTemperatures soc={row.SocTemperatureRaw} env={row.ExternalTemperatureRaw}/>
    <PowerStateDetails raw={row.PowerStateSnapshot}/>
    <small>Raw entry · <span className="font-mono">{row.raw}</span></small>
    {entry && !marker && <button type="button" className="button" onClick={()=>onLookup(code)}>
      Look up {code} below
    </button>}
  </div>;
}

export function IccCapture({onLookup}:Lookup) {
  const [result,setResult] = useState<ReturnType<typeof parseIccCapture>>();
  const [host,setHost] = useState(false);
  const [last,setLast] = useState('00000000');
  const [index,setIndex] = useState(0);
  const revision = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  function reset(clearFile = true) {
    revision.current++;
    setResult(undefined);
    setIndex(0);
    setHost(false);
    setLast('00000000');
    if (clearFile && input.current) input.current.value = '';
  }

  async function load(file?:File) {
    reset(false);
    const current = revision.current;
    if (!file) return;
    if (file.size !== iccFileSize) {
      setResult({ok:false,error:`Expected a ${iccFileSize}-byte ICC response.`});
      return;
    }
    try {
      const data = await file.arrayBuffer();
      if (revision.current === current) setResult(parseIccCapture(new Uint8Array(data)));
    } catch {
      if (revision.current === current) setResult({ok:false,error:'Could not read this ICC capture.'});
    }
  }

  const collectionResult = result && !result.ok ? result.collectionResult : undefined;
  const rows = result?.ok ? result.records : [];
  const visible = host ? projectEmcErrors(rows,last) : rows;
  const selected = visible?.find(r=>r.index===index) ?? visible?.[0];

  return <details className="uart-match icc-capture" onToggle={e=>{
    if (e.target===e.currentTarget && !e.currentTarget.open) reset();
  }}>
    <summary>Inspect a saved ICC error log</summary>
    <p>Choose a {iccFileSize}-byte response from the 9.20 ICC error log reader. Processing stays in this browser.</p>
    <input aria-label="ICC error log file" type="file" ref={input} style={{maxWidth:'100%'}}
      onChange={e=>void load(e.target.files?.[0])}/>
    {result && !result.ok && <>
      <p role="alert">{result.error}</p>
      {collectionResult && <button className="button" type="button" onClick={()=>onLookup(collectionResult)}>
        Look up host result {collectionResult}
      </button>}
    </>}
    {result?.ok && <>
      <p><label><input type="checkbox" checked={host} onChange={e=>{setHost(e.target.checked);setIndex(-1);}}/>
        Preview ShellCore {icc.version} event order</label></p>
      {host && <>
        <label>Saved RTC (hex)
          <input aria-label="Saved RTC in hex" size={10} maxLength={10} spellCheck={false}
            value={last} onChange={e=>{setLast(e.target.value);setIndex(-1);}}/>
        </label>
        <small>Zero is a starting example. Only newer RTC values qualify. Equal seconds keep capture order.
          If delivery stops and the saved time advances, a retry can miss other records from that second.</small>
      </>}
      <p role="status">{!visible ? 'Enter eight hexadecimal RTC digits.' : host
        ? `${visible.length} of ${rows.length} entries eligible for ${icc.event}. Delivery is unverified.`
        : `${rows.length} entries in capture order. Indices are decimal.`}</p>
      {result.extra && <small>Bytes after the declared payload contain data. They were excluded. The Sony Diag reader copies the full buffer, so trailing bytes alone cannot establish another event.</small>}
      {selected && <><select aria-label="ICC record" style={{width:'100%'}} value={selected.index}
        onChange={e=>setIndex(Number(e.target.value))}>
        {visible?.map(r=><option value={r.index} key={r.index}>
          {String(r.index).padStart(2,'0')} · {iccHex(r.ErrorEventCode)} · RTC {iccHex(r.RtcCounterRaw)}
        </option>)}
      </select>
      <RecordDetails key={selected.index} row={selected} onLookup={onLookup}/></>}
      <button className="button" type="button" onClick={()=>reset()}>Remove capture</button>
    </>}
  </details>;
}
