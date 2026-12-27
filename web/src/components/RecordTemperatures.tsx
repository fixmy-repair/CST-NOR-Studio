import { EnvironmentCircuit } from './EnvironmentCircuit';
import { errlogLayout } from '../generated/error-codes.json';

const sources = errlogLayout.temperatures;
const hex = (raw: number) => raw.toString(16).toUpperCase().padStart(4, '0');

export function RecordTemperatures({soc, env}: {soc: number; env: number}) {
  const flagged = (raw: number) => raw !== 0xffff && raw >= sources.viewerMinimumRaw;
  const fields = [flagged(soc) && 'SoC', flagged(env) && 'Environment'].filter(Boolean);
  return <details className="worker-response">
    <summary>Temperature sources</summary>
    <small>SoC {hex(soc)} · Main SoC cache, controller {sources.controller}, address byte {sources.addressByte}.</small>
    <small>Environment {hex(env)} · Local 2 cache, ADC channel {sources.adc}. The physical sensor is unconfirmed.</small>
    <small>Sony factory logs label the same Environment field T(Exhaust) or T(Env).</small>
    <small>Across {sources.bodies} audited EMC builds, these unsigned 8.8 °C fields are separate from the error code.
      Sample age is unknown.</small>
    {fields.length > 0 &&
      <small>Sony viewer flag · {fields.join(' and ')} reached at least {sources.viewerMinimumRaw / 256} °C
        before rounding. This display rule cannot establish a shutdown threshold.</small>}
    {(soc === 0xffff || env === 0xffff) &&
      <small>FFFF means unavailable. A failed read and a cached FFFF look identical.</small>}
    {env === 0xffff &&
      <small>EMC also skips Environment when the packed BoardId low byte is 0x{sources.skipEnv.toString(16)}.
        The record alone cannot identify the cause.</small>}
    <EnvironmentCircuit/>
  </details>;
}
