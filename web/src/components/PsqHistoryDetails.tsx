import type { ErrorRecord } from '../lib/nor';
import { psqTiming, usbMarkers, psqZero, psqFailure, psqTrails } from '../generated/error-codes.json';
import { SocSelectorDetails } from './SocSelectorDetails';
import type { PsqHistory } from '../lib/psq-history';

const hex = (value: number, width: number) => value.toString(16).toUpperCase().padStart(width, '0');

// Each description is a reproduced path, never a diagnosis from the step alone.
function possiblePath({LastStep, StatusRaw}: PsqHistory) {
  if (StatusRaw >>> 24 === 0xb6)
    return `The UART code omits raw bits 12–19 (0x${hex((StatusRaw >>> 12) & 0xff, 2)}) and 21–23 (0x${hex((StatusRaw >>> 21) & 7, 1)}). Their meaning is unknown.`;
  if (LastStep === 0x217c && StatusRaw === 0xbc00000a)
    return 'An AC-off request can interrupt Bluetooth setup at this step.';
  if (LastStep === 0x2141 && StatusRaw === 0x83000003)
    return 'Possible controller readiness timeout during VRM setup.';
  if (StatusRaw === 0x83000005) {
    if (LastStep === 0x2141) return 'A repeated transmit failure during VRM setup can return this status.';
    if (LastStep === 0x213c) return 'A repeated transmit failure during SB-TSI setup can return this status.';
  }
}

function sequenceDetails(h: PsqHistory) {
  const steps = h.Events.map(e => e.Step);
  while (steps.length && steps[steps.length - 1] >= 0xfe00) steps.pop();
  const match = psqTrails.routes.find(r => h.Copies.every(c => c.Format === r.format)
    && r.steps.length <= steps.length && r.steps.every((s, i) => s === steps[steps.length - r.steps.length + i]));
  if (match) return `${match.steps.length} consecutive steps match sequence ${match.sequence} · ${match.label} in EMC ${match.versions.join(', ')}. The step list alone cannot identify the firmware or confirm which operations ran.`;
  if (h.LastStep === 0x203b && h.StatusRaw >>> 8 === 0xa30100)
    return `203B starts sequence 102 · Flash Controller setup for Bluetooth firmware download. The next listed step is 2039. The saved status keeps response byte 0x${hex(h.StatusRaw & 255, 2)}. The full response and its meaning remain unknown.`;
  if (steps.at(-3) === 0x203b && steps.at(-2) === 0x2039 && steps.at(-1) === 0x217c)
    return '203B, 2039 and 217C match Flash Controller setup followed by Bluetooth firmware download in sequences 102 and 103. This order alone cannot establish success.';
}

function ShutdownTiming({history}: {history: PsqHistory}) {
  const {tail,modulus,vrm,transmit} = psqTiming;
  const events = history.Events.slice(-4);
  if (events.length !== 4 || events[0].Step !== history.LastStep ||
      !tail.every((s,i) => events[i+1].Step === s)) return null;
  const gaps = events.slice(1).map(({Tick},i) => (Tick-events[i].Tick+modulus)%modulus);
  const example = vrm.examples.find(e => e.ticks === gaps[0]);
  const tx = history.StatusRaw === transmit.status && history.Copies.length
    ? transmit.groups.find(g => g.step === history.LastStep && history.Copies.every(c => c.Format === g.format))
    : undefined;
  const readiness = history.LastStep === 0x2141 && history.StatusRaw === 0x83000003 &&
    history.Copies.every(c => c.Format === 8);
  return <>
    <small>Saved ticks · {events.map(e => hex(e.Step,4)+' = '+hex(e.Tick,4)).join(' → ')}</small>
    <small>Tick differences · {gaps.join(' / ')} (decimal, modulo {modulus}).
      EMC labels ticks in ms. Whole wraps are lost and a failed timer read can leave an unrelated value.</small>
    {tx && <>
      <small>{tx.count === 1
        ? `One retained history with this status and step had a ${tx.minimum}-tick gap before FE0C.`
        : `In ${tx.count} retained histories with this status and step, the gap before FE0C was ${tx.minimum}–${tx.maximum} ticks.`}
        {` In replay, the failed write and retry produced ${tx.code} twice with or without an expired wait.`}
        {tx.retryDelay ? ` The retry requested a delay that took ${transmit.retryTicks} ticks when accepted.`
          : ' The VRM retried without requesting an extra delay.'}</small>
      <small>One full wait took {transmit.ticks} ticks in replay.
        {gaps[0] < transmit.ticks
          ? ' The saved gap is too short for that wait if both clock reads succeeded, no whole counter cycle was lost and FE0C followed the failure.'
          : ' The saved gap alone cannot confirm a wait expired.'}</small>
    </>}
    {readiness && <small>In {vrm.count} retained histories with this status, the 2141 to FE0C gap was {vrm.minimum}–{vrm.maximum} ticks.
      Timing alone cannot distinguish the two I²C readiness checks.
      {example && ` Replay also produced ${example.ticks} ticks when only ${example.accepted} of ${vrm.delayCalls.join(' or ')} delay requests ran. Rejections were simulated and are unconfirmed here.`}</small>}
  </>;
}

function UsbRequests({history}: {history: PsqHistory}) {
  if (!history.Copies.every(c => c.Format === usbMarkers.format)) return null;
  const requests = history.Events.flatMap(({Step},i,events) => {
    const route = usbMarkers.routes.find(r => r.marker === Step
      && r.steps.every((s,k) => events[i+k+1]?.Step === s));
    return route ? [hex(Step,4) + ' · ' + route.label] : [];
  });
  if (!requests.length) return null;
  return <small>USB power requests · {requests.join(' → ')}.
    {' '}The steps match EMC {usbMarkers.versions.join(', ')}. They cannot confirm voltage,
    a physical connector or a probe failure.</small>;
}

function markerLabel(step: number) {
  const key = hex(step, 4);
  const name = psqTrails.names[key as keyof typeof psqTrails.names];
  if (!name) return key;
  return `${key} · ${step < 0xff00 ? 'event' : 'state'} · ${name}`;
}

export function PsqContextDetails({record}: {record: ErrorRecord}) {
  const context = record.PsqContext;
  if (!context) return null;
  const {Histories: histories, Slots: slots} = context;
  const otherOnly = histories.every(h => h.Copies.every(c => !c.Selected));
  const code = record.ErrorEventCode;
  const reason = (code >>> 16) === 0x8080 && (record.PowerStateSnapshot & 0xffff) === 5;
  return <details className="worker-response">
    <summary>PSQ context · status zero{otherOnly && ' · Other copy only'}</summary>
    <small>RTC 0x{hex(record.RtcCounterRaw,8)} and Last Seq 0x{hex(record.PowerSequenceStepIdRaw,4)} match.
      Status 00000000 supplies no error code. Same boot and cause remain unverified.</small>
    {slots.length > 1 && <small>Slots {slots.join(', ')} in this bank share those fields.
      The history cannot identify a single report.</small>}
    {histories.map(h => {
      const pg2 = psqZero.pg2Tail.every((s,i) => h.Events.at(i-psqZero.pg2Tail.length)?.Step === s);
      return <div key={h.Copies[0].PhysicalOffset}>
        {h.Copies.map(c => <small key={c.PhysicalOffset}>
          {c.Selected ? 'Selected log' : 'Other copy'} {c.PhysicalOffset < 0x121000 ? 'A' : 'B'} · format {c.Format} · slot {c.Slot} · 0x{hex(c.PhysicalOffset,8)}
        </small>)}
        <UsbRequests history={h}/>
        <ShutdownTiming history={h}/>
        {pg2 && <small>FE96 and 2013 fit a request to stop PG2 bus error detection.
          The next markers show error detection and a shutdown request. They cannot confirm completion.
          From SoC ON, the handler can update shutdown count, operating time and two error counters before FE0D.</small>}
        {pg2 && reason && <small>In replay an 8080 power reason requested shutdown through policy 04 while the saved step status stayed zero. The reason comes from the packet.</small>}
        <small>Steps and markers, oldest first · {h.Events.map(e => markerLabel(e.Step)).join(' → ')}</small>
      </div>;
    })}
  </details>;
}

export function PsqHistoryDetails({histories}: {histories?: PsqHistory[]}) {
  if (!histories?.length) return null;
  const first = histories[0];
  const selected = histories.some(h => h.Copies.some(c => c.Selected));
  return <details className="worker-response">
    <summary>{histories.length === 1 ? 'Saved PSQ status · 0x' + hex(first.StatusRaw, 8)
      : histories.length + ' possible PSQ histories'}{!selected && ' · Other copy only'}</summary>
    <small>RTC 0x{hex(first.RtcCounterRaw, 8)}, last step 0x{hex(first.LastStep, 4)} and translated code match.
      A later callback can replace the status. Same boot unverified.</small>
    {histories.map(h => {
      const path = possiblePath(h);
      const sequence = sequenceDetails(h);
      const failure = psqFailure.cases.some(c => c.step === h.LastStep && c.status === h.StatusRaw)
        && psqFailure.markers.every((value, i) => h.Events.at(i - psqFailure.markers.length)?.Step === value);
      const markers = h.Events.filter(e => e.Step >= 0xfe00).map(e => markerLabel(e.Step));
      const earlierSelectors = h.LastStep !== 0x2133 && h.LastStep !== 0x2175 &&
        h.Events.some(({Step},i) => Step === 0x2175 && h.Events[i+1]?.Step === 0x2133);
      const pgbPair = h.Copies.every(c => c.Format === 8) &&
        h.Events.some(({Step}, i) => Step === 0x2121 && h.Events[i+1]?.Step === 0x21c5);
      return <div key={h.Copies[0].PhysicalOffset}>
        {histories.length > 1 && <small>PSQ status 0x{hex(h.StatusRaw, 8)}</small>}
        {path && <small>{path}</small>}
        {sequence && <small>{sequence}</small>}
        {earlierSelectors && <SocSelectorDetails/>}
        {pgbPair && <small>2121 and 21C5 are alternate PGB enable steps. Both appear even when only one writes.
          The history omits the two NVS 091F readings and the GPIO level.</small>}
        {h.Copies.map(c => <small key={c.PhysicalOffset}>
          {c.Selected ? 'Selected log' : 'Other copy'} {c.PhysicalOffset < 0x121000 ? 'A' : 'B'} · format {c.Format} · slot {c.Slot} · 0x{hex(c.PhysicalOffset, 8)}
        </small>)}
        {h.Copies.map(c => c.Peer && <small key={'peer'+c.PhysicalOffset}>
          Slot {c.Slot} alone differs across the four PSQ slots. The {c.Selected ? 'other' : 'selected'} log
          has RTC 0x{hex(c.Peer.Rtc, 8)} and status 0x{hex(c.Peer.Status, 8)} there.
          {' '}{c.Peer.ReverseFits ? 'One save fits either direction.' :
            'One save from the other log to the selected log fits the slot rule.'} Write order unverified.
        </small>)}
        {failure && <small>With this marker order, EMC can save the failed step before 217B clears Bluetooth wake status. The final marker is state 06. It does not confirm that shutdown finished.</small>}
        <UsbRequests history={h}/>
        <ShutdownTiming history={h}/>
        {markers.length > 0 && <small>Power markers, oldest first · {markers.join(' → ')}</small>}
        <small>Steps and markers, oldest first · {h.Events.map(e => hex(e.Step, 4)).join(' ')}</small>
      </div>;
    })}
  </details>;
}
