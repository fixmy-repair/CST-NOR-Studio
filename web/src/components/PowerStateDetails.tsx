import { errlogLayout } from '../generated/error-codes.json';

const requests: Partial<Record<number, readonly string[]>> = errlogLayout.powerState.requests;
const hex = (value: number, width: number) => value.toString(16).toUpperCase().padStart(width, '0');

export function PowerStateDetails({raw}: {raw: number}) {
  if (raw === 0xffffffff) return <small>Power state FFFFFFFF · Unavailable</small>;
  const system = raw & 0xffff;
  const events = requests[system];
  return <details className="worker-response">
    <summary>Power state {hex(raw, 8)}</summary>
    <small>System {hex(system, 4)} · Host OS {hex((raw >>> 16) & 255, 2)} · Upper byte {hex(raw >>> 24, 2)}</small>
    {events && <small>Matching firmware request{events.length > 1 ? 's' : ''} · {events.join(' or ')}</small>}
    {system >= 16 && system in errlogLayout.powerState.states &&
      <small>The snapshot cannot identify the initiating error or confirm that the transition finished.</small>}
    <small>Sony EMC Error Code, page {errlogLayout.powerState.osStatus.page}, defines Host OS in bits 16–23.
      The osstate command reads the current value. A saved record shows the value at sampling time.</small>
    <small>Sony reserves the upper byte. EMC 1.2.3 leaves it zero. Later audited builds record
      the raw socpowst value. Its meaning is unverified.</small>
  </details>;
}
