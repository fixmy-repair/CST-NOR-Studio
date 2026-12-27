import {useState} from 'react';
import {accessStatus} from '../generated/error-codes.json';
import '../styles/gp-copper.css';

// The drawing coordinates are schematic. Via IDs restart on each signal.
const socPoints = [[14,100],[42,100],[42,40],[80,40],[42,160],[80,160],[121,220]];
const socLegs = [
  'M0 100H42V40H110V20H146', 'M0 100H42V40H110V60H146',
  'M0 100H42V160H106V100H146', 'M0 100H42V160H106V140H146',
  'M0 100H42V160H106V180H146', 'M0 100H42V160H106V220H146',
];
const gpPoints = [[18,100],[52,40],[120,20],[86,60],[120,60],[120,100],[52,180],[86,180]];
const gpLegs = [
  'M0 100H18V40H52V20H146', 'M0 100H18V40H52V60H146', 'M0 100H146',
  'M0 100H18V180H108V140H146', 'M0 100H18V180H146', 'M0 100H18V180H108V220H146',
];
const roles = ['PMIC','PMIC','Location unverified','Pull-up','IC7114 option','IC7115 option'];

export function GpCopperMap({code}: {code: string}) {
  return <CopperMap code={code} bus="GP_I2C"/>;
}

export function SocCopperMap({code}: {code: string}) {
  return <CopperMap code={code} bus="SOC_I2C"/>;
}

function CopperMap({code,bus}: {code: string; bus: 'GP_I2C' | 'SOC_I2C'}) {
  const soc = bus === 'SOC_I2C';
  const map = soc ? accessStatus.socCopper : accessStatus.gpCopper;
  const points = soc ? socPoints : gpPoints;
  const legs = soc ? socLegs : gpLegs;
  const [signal, setSignal] = useState(0);
  const [selected, select] = useState<number | null>(null);
  const [open, toggle] = useState(false);
  const word = code.replace(/^0x/i,'').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(word) || !map.prefixes.includes(word.slice(0,4))) return null;
  const wire = map.pair[signal];
  const labels = soc ? accessStatus.socCopper.pair[signal].routes.map(r=>r.role) : roles;
  const route = selected === null ? undefined : wire.routes[selected];
  const option = !soc && route ? accessStatus.potCopper.sites.find(s =>
    (signal===0 ? s.clock : s.data).resistor===route.target) : undefined;
  const local = signal===0 ? option?.clock : option?.data;
  return <details className="gp-copper" onToggle={event=>toggle(event.currentTarget.open)}>
    <summary>{map.board} · {bus} branches</summary>
    {open && <>
      <small>Board reference only. The code cannot locate a failed branch. Active controller routing and fitted parts are unverified.</small>
      <div className="gp-signals" role="group" aria-label={bus+' signal'}>
        {map.pair.map((w,i)=><button type="button" key={w.signal} aria-pressed={signal===i}
          onClick={()=>setSignal(i)}>{i===0?'SCL · Clock':'SDA · Data'}</button>)}
      </div>
      <strong>IC5006 {wire.ball} · {wire.signal}</strong>
      <div className="gp-network" role="group" aria-label={'Select a '+bus+' destination'}>
        <svg viewBox="0 0 146 240" preserveAspectRatio="none" aria-hidden="true">
          {legs.map(path=><path key={path} d={path} stroke="#7286a2" strokeWidth="2" fill="none"/>)}
          {selected!==null && <path d={legs[selected]} stroke="#ffd183" strokeWidth="3" fill="none"/>}
          {points.map(([x,y],i)=>{
            const active = route?.viaIds.includes(i+1);
            return <g key={i} transform={`translate(${x} ${y})`}>
              <circle r="10" fill={active?'#ffd183':'#1a304c'} stroke={active?'#ffd183':'#a4b9d6'}/>
              <text textAnchor="middle" y="4" fill={active?'#101827':'#e5edfc'} fontSize="12">{i+1}</text>
            </g>;
          })}
        </svg>
        {wire.routes.map((r,i)=><button type="button" key={i} aria-pressed={selected===i}
          onClick={()=>select(selected===i ? null : i)}>{r.target}<span>{labels[i]}</span></button>)}
      </div>
      <output aria-live="polite">{route ? <>
        {route.target} · Vias {route.viaIds.join(' → ')}<br/>
        Boardview layers {route.layers.join(' → ')}
      </> : 'Select a destination to trace its vias and layers.'}</output>
      {option && local && <div className="gp-option">
        <strong>{option.site} · Optional AD5272</strong>
        <small>Opposite pad of {local.resistor} to pin {local.pin} · {local.layers.length===1
          ? 'Layer 1 only' : 'Layers '+[...local.layers].reverse().join(' → ')}</small>
        <small>Pin 2 · {option.sense} to IC1002 {option.processorBall} in the schematic.
          Boardview layers from pin 2 · {option.senseLayers.join(' → ')}</small>
        <small>Pin 3 · Wiper to {option.feedback} pin 4 · Layers {option.wiperLayers.join(' → ')}</small>
        <small>{option.coil} · {option.rail} · {option.processorPads} processor supply pads.
          {!option.sharedSupplyNet && ' The boardview leaves the connection from '+option.senseLink+' to the shared supply unresolved.'}</small>
        <small>Pin 10 · {option.closed} with {option.addressLink} closed or {option.floating} open.
          Both optional sites share the open address. Fitting unverified.</small>
      </div>}
      {soc ? <>
        <small>Vias 1 and 2 are shared. Both processor balls meet at via 4.
          Via 7 serves only the pull-up. Clock and data use separate vias.</small>
        <small>The manual marks R7307 and R7308 XX. The drawing shows copper across both sites.
          Continuity and the match between IC7301 and the firmware VRM remain unverified.</small>
        <small>EDM-010 boardview · Sony manual 0023 pp. 6, 20, 27, 32–33. Diagram is schematic.</small>
      </> : <>
      <small>Via 1 is common to all six paths. Via 2 is shared by the two PMIC paths only. The numbers are local to each line. Clock and data use separate vias.</small>
      <small>EDM-010 boardview · Sony manual 0023 pp. 6–7, 20–21, 25–26, 28. The diagram ends on the bus side of each resistor.</small>
      </>}
    </>}
  </details>;
}
