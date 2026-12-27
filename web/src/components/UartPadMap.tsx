import { useState } from 'react';
import { errlogLayout } from '../generated/error-codes.json';
import '../styles/uart-pad-map.css';

const map = errlogLayout.uart.padMap;
const names: Record<string,string> = {
  SSB_UART0_RX: 'UART0 RX', SSB_UART0_TX: 'UART0 TX',
  FC_UART2_RX: 'FC RX', FC_UART2_TX: 'FC TX',
  SSB_BOOT_STRAP_1: 'Strap 1', '/SSB_RESET': 'Reset',
  '3.3V_SS_PG1': 'SS rail', '3.3V_FC_VDDQ_MISC': 'FC rail', GND: 'GND',
};

export function UartPadMap() {
  const [label, select] = useState('JL5105');
  const selected = map.pads.find(p=>p.label===label)!;
  return <details className="uart-pad-map">
    <summary>{map.board} · Side {map.side} UART pads</summary>
    <small>As drawn on page {map.layoutPage} of service manual 0023. The single pad on the right points toward the LED connector CN5102.</small>
    <div className="uart-pad-grid" role="group" aria-label="Select a pad to inspect its signal">
      {map.pads.map(p=><button key={p.label} type="button" aria-pressed={label===p.label}
        data-service={p.signal.startsWith('SSB_UART0_')}
        style={{gridColumn:p.column+1,gridRow:p.row+1}} onClick={()=>select(p.label)}>
        <strong>{p.label}</strong>{names[p.signal] ?? p.signal}
      </button>)}
    </div>
    <output aria-live="polite">{selected.label} · {selected.signal}
      {selected.component && <span> · {selected.component} {selected.ball}</span>}
    </output>
    <small>UART0 TX carries the console reply. FC RX and TX belong to Flash Controller UART2.
      This design match has no physical confirmation on your board.</small>
  </details>;
}
