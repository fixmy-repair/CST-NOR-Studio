import { diagnosticQueue, nandClose, pdCause, powerEvents, recordQueue, scanPolicy } from '../generated/error-codes.json';
import type { CodeEntry } from '../lib/codes';

function action(policy: string, wait: string) {
  if (policy === '00') return 'Returns to receive after the record attempt.';
  if (policy === '80') return 'Waits, then requests power-off with argument 2 unless SAFESTOP mode is active.';
  const step = wait === 'none' ? 'Immediately requests' : 'Waits, then requests';
  return step + ' power-off with argument ' + Number.parseInt(policy,16) + '.';
}

function DiagnosticTiming() {
  const {rows, defaultBank, diagnosticBank, sendIndex, requestIndex, versions} = diagnosticQueue.timing;
  return <small className="diagnostic-timing">
    <strong>Timing bank {diagnosticBank} · {versions.length} reviewed EMC versions from {versions[0]} to {versions.at(-1)}</strong><br/>
    Row {sendIndex} can change before channel 1 accepts a word, even on a rejected send.
    Row {requestIndex} marks entry to the power-off request. Later calls overwrite these timings.
    Neither row identifies a code. The default {rows}-row table uses bank {defaultBank}.
    EMC 1.2.3 assigns these rows differently.
  </small>;
}

function ScanTiming({code}: {code: string}) {
  const word = code.replace(/^0x/i, '').toUpperCase();
  const sample = scanPolicy.examples.find(example => example.code === word);
  if (!sample) return null;
  const sequence = (args: number[]) => args.join(' then ') || 'none';
  return <small className="scan-timing">
    <strong>Simulated timing · EMC {scanPolicy.versions.join(', ')} · mode FF</strong><br/>
    An earlier Sonics control left no record. The same {code} record appeared with these power-off arguments.<br/>
    Code alone · {sequence(sample.alone)}<br/>
    Control first, scan still holding the semaphore at timeout · {sequence(sample.held)}<br/>
    Control first, scan already finished · {sequence(sample.released)}<br/>
    The record cannot show whether the control occurred.
  </small>;
}

export function WorkerResponse({code, profiles}: {code: string, profiles?: CodeEntry['workerPolicies']}) {
  if (!profiles?.length) return null;
  return <details className="worker-response">
    <summary>Firmware response</summary>
    <small>Offline replay · Across {diagnosticQueue.versions} EMC versions, channel 1 buffers up to {diagnosticQueue.capacity} words in order.
      Repeated codes can arrive separately. A full queue can make the sender wait.</small>
    <small>Queue 2 holds up to {recordQueue.capacity} reports of {recordQueue.envelopeBytes} bytes each.
      ErrLog can clear notification mask {recordQueue.requestMask} while processing is disabled and leave the report queued.
      A completion signal can follow a failed write.</small>
    <small>In UART print mode, the queued report bypasses storage. With printing disabled, a completion signal
      can arrive without visible output or a saved record. {recordQueue.output.source}</small>
    {profiles.map(({policy,wait,versions}) => <small key={policy+wait}>
      <strong>Policy {policy}</strong> · {action(policy,wait)}<br/>
      EMC {versions.join(', ')}
    </small>)}
    {profiles.some(p => p.policy !== '00') &&
      <small>At power-off request time, the low nibble of the system state selects which pd_cause byte receives the argument.
        Values 5 and 4 select {pdCause.slotByMode['5']} and {pdCause.slotByMode['4']} respectively. Other values skip both slots.
        The earlier UART snapshot cannot confirm which slot changed.</small>}
    {profiles.some(p => p.policy === '03' || p.policy === '04') &&
      <small><strong>NAND close during fatal shutdown</strong><br/>
        {profiles.some(p => p.policy === '03')
          ? 'Writing shutdown cause 03 sets the urgent flag.'
          : 'Writing shutdown cause 04 leaves any urgent flag set by an earlier 03 or F0 in place.'}
        {' '}If the shutdown callback retained SoC mode, the flag selects sequence {nandClose.urgent},
        which skips step {nandClose.step}. With the flag clear, sequence {nandClose.normal} includes it.
        The record cannot tell which sequence ran or establish a NAND fault. {nandClose.source}</small>}
    {profiles.some(p => p.policy === '80') &&
      <small>Firmware reads the mode byte from NVS 0x{powerEvents.setting} at startup. Mode 2 suppresses the policy 80 request.
        The 8083 payload carries the reason. It cannot tell you the mode.</small>}
    {profiles.some(p => p.wait === 'poll') &&
      <small>During polling, a second ordinary report gets its own record attempt. Policy 03 ends the wait early. The first report still determines the request.</small>}
    <ScanTiming code={code}/>
    <DiagnosticTiming/>
    <small>Direct queue 2 reports bypass this decision. A stored code alone cannot confirm a shutdown.</small>
  </details>;
}
