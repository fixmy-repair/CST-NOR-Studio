import { bootSummary } from './boot-summary';
import { bootDiagnostics as boot, bluetoothDownload, accessStatus, errlogLayout, sonicsWait, fcReadComparison, local3Profiles, psqReply } from '../generated/error-codes.json';
import { startupPairCandidates, sameRecordContext } from './startup-pairs';

type RecordFields = Parameters<typeof startupPairCandidates>[0][number];

function bootRecordNote(row: RecordFields, previous: (distance: number) => RecordFields | undefined,
    source: 'nor' | 'uart') {
  const code = row.ErrorEventCode.toString(16);
  const summary = bootSummary(code);
  if (!summary) return;
  const prefix = code.slice(0,4);
  const limit = boot.recordsPerWindow;
  const warning = source === 'uart' ? ' A moving cursor can repeat a reply.' : '';
  const label = source === 'nor' ? 'NOR slots' : 'UART read indices';
  const indices = [row.Index];
  let {category, count} = summary;
  let result = '';
  for (let distance = 1; distance <= boot.categoryCount; distance++) {
    const older = previous(distance);
    if (!older || !sameRecordContext(row,older)) break;
    const priorCode = older.ErrorEventCode.toString(16);
    const prior = bootSummary(priorCode);
    if (!prior) break;
    const priorPrefix = priorCode.slice(0,4);
    if (category === null || prior.category === null) {
      if (distance > 1) break;
      indices.unshift(older.Index);
      result = category === prior.category
        ? 'One worker snapshot can produce two identical fallbacks if both EAP and EFC scans have no eligible records. Neither word identifies its stage.'
        : 'A single scan cannot issue both a fallback and a category count. Separate EAP and EFC reads can produce this pair.';
      break;
    }
    if (priorPrefix !== prefix) {
      if (distance > 1) break;
      indices.unshift(older.Index);
      result = priorPrefix === boot.flags.order[0]
        ? 'One worker snapshot can trigger separate EAP then EFC reads. Counts may overlap. A shared boot is unverified.'
        : 'EFC before EAP requires separate snapshots on this path. With both flags pending, EAP runs first.';
      break;
    }
    indices.unshift(older.Index);
    count += prior.count;
    if (prior.category >= category) {
      result = 'One scan reports each category at most once in ascending order. These entries cannot all come from one scan in this order.';
      break;
    }
    if (count > limit) {
      result = `These counts total ${count}, above the ${limit}-record limit for one scan.`;
      break;
    }
    category = prior.category;
    result = `The visible counts total ${count} and fit one scan. Missing categories are possible. A shared scan is unverified.`;
  }
  if (result) return `${label} ${indices.join(', ')} share the same context. This assumes stable order, oldest first. ${result}${warning}`;
}

function shutdownNote(first: RecordFields | undefined, fallback: RecordFields | undefined,
    status: RecordFields, source: 'nor' | 'uart') {
  const rule = errlogLayout.recordSave.shutdown;
  const matches = (row: RecordFields, n: number) => row.ErrorEventCode === rule.codes[n] &&
    row.PowerSequenceStepIdRaw === rule.steps[n] && row.PowerStateSnapshot === rule.power[n] &&
    row.PowerUpCauseSnapshot === status.PowerUpCauseSnapshot && row.DevicePowerMgmtBitmap === status.DevicePowerMgmtBitmap;
  if (!fallback || !matches(status, 2) || !matches(fallback, 1) ||
      status.PowerUpCauseSnapshot === 0xffffffff || status.DevicePowerMgmtBitmap === 0xffff ||
      fallback.RtcCounterRaw > status.RtcCounterRaw ||
      status.RtcCounterRaw - fallback.RtcCounterRaw > rule.maximumRtcSpan) return;
  const where = source === 'nor' ? 'slots' : 'read indices';
  const limit = ' A shared boot or cause is unverified.' + (source === 'uart' ? ' Read order assumes a stable cursor.' : '');
  if (first && matches(first, 0) && first.RtcCounterRaw <= fallback.RtcCounterRaw &&
      status.RtcCounterRaw - first.RtcCounterRaw <= rule.maximumRtcSpan) {
    const saved = source === 'nor' && fallback.PsqHistoryCandidates?.some(h => h.StatusRaw === 0x83000003);
    return `VRM and shutdown reports at ${where} ${first.Index}, ${fallback.Index}, ${status.Index}. ` +
      'At 2141 a controller timeout can produce C00C0002 and the 80810001 fallback. ' +
      (saved ? 'A saved PSQ history matches the fallback with status 83000003. ' : '') +
      'During shutdown, 21D3 can separately read Main SoC PMIC registers 01 and 02 and report 80941000.' + limit;
  }
  return `At ${where} ${fallback.Index} and ${status.Index}, 80810001 at 2141 precedes a separate Main SoC PMIC status at 21D3. ` +
    'This pair alone cannot establish a VRM timeout.' + limit;
}

/** Pass one bank or one UART capture before filtering. RTC proximity is observational. */
export function relatedRecordNotes(records: readonly RecordFields[], source: 'nor' | 'uart') {
  const notes = startupPairCandidates(records, source);
  const {factoryRecords, uart} = errlogLayout;
  const [zero, watchdog] = fcReadComparison.pair;
  const usable = records.filter(r => r.RtcCounterRaw > 0 && r.RtcCounterRaw < 0xffffffff &&
    Number.isInteger(r.Index) && r.Index >= 0 && r.Index < uart.capacity &&
    records.filter(other => other.Index === r.Index).length === 1);
  const byIndex = new Map(usable.map(r => [r.Index,r]));
  const reset = factoryRecords.reset;
  const vrm = accessStatus.vrmSetup.recoveryRun;
  const {critical, alert, failure} = local3Profiles;
  const local3 = [critical,alert].map(code => Number('0x' + code));
  const [timeout, failedReply] = psqReply.simulatedPair.map(code => Number('0x' + code));
  for (const row of usable) {
    const previous = (distance: number) => byIndex.get(source === 'nor'
      ? (row.Index - distance + uart.capacity) % uart.capacity : row.Index + distance);
    const {drive} = errlogLayout;
    const isDriveUp = (code: number) => ((code & drive.upMask) >>> 0) === drive.upValue;
    const older = previous(1);
    if (older && sameRecordContext(row,older)) {
      const pair = bluetoothDownload.pairs.find(p=>parseInt(p.first,16)===older.ErrorEventCode &&
        parseInt(p.second,16)===row.ErrorEventCode);
      if (pair) {
        const where = source==='nor' ? 'slots' : 'read indices';
        const scope = pair.only ? ' on EMC '+pair.only+' only' : '';
        notes.set(row.Index,`Bluetooth download · ${pair.first} then ${pair.second} at ${where} ${older.Index} and ${row.Index} share all context fields. `+
          `This sequence occurred during ${pair.phase} in replay${scope}. One failure can produce both reports. A common cause is unverified.`+
          (source==='uart' ? ' Read order assumes a stable cursor.' : ''));
      }
    }
    const bootNote = older && bootRecordNote(row, previous, source);
    if (bootNote) notes.set(row.Index, bootNote);
    if (row.ErrorEventCode === errlogLayout.recordSave.shutdown.codes[2]) {
      const note = shutdownNote(previous(2), older, row, source);
      if (note) notes.set(row.Index, note);
    }
    const order = factoryRecords.fw1Order;
    if (older && row.ErrorEventCode === order.target && row.PowerSequenceStepIdRaw === order.step &&
        (row.PowerStateSnapshot & 0xffff) === order.states[1]) {
      const middle = older.ErrorEventCode === order.middle ? older : undefined;
      const reason = middle ? previous(2) : older;
      if (reason && order.reasons.includes(reason.ErrorEventCode) &&
          order.steps.includes(reason.PowerSequenceStepIdRaw) && (reason.PowerStateSnapshot & 0xffff) === order.states[0] &&
          order.seconds.includes(row.RtcCounterRaw - reason.RtcCounterRaw) &&
          (!middle || ([0,1].includes(middle.RtcCounterRaw - reason.RtcCounterRaw) &&
            sameRecordContext({...middle, RtcCounterRaw: reason.RtcCounterRaw}, reason)))) {
        const where = source === 'nor' ? 'NOR slot' : 'UART read index';
        const between = middle ? ` B0088108 at ${where} ${middle.Index} lies between the reports.` : '';
        const code = reason.ErrorEventCode.toString(16).toUpperCase();
        notes.set(row.Index, `${code} at ${where} ${reason.Index} is ${row.RtcCounterRaw - reason.RtcCounterRaw} RTC seconds earlier.` +
          between + ' This order occurred in factory logs. Firmware can also submit FW1 first. The Sonics wait does not repeat after the reason. A shared boot or cause is unverified.' +
          (source === 'uart' ? ' Read order assumes a stable cursor.' : ''));
      }
    }
    if (older?.ErrorEventCode === watchdog && Number.isInteger(row.ErrorEventCode) &&
        row.ErrorEventCode >= zero && row.ErrorEventCode <= zero + 0xffff && sameRecordContext(row, older)) {
      const degrees = (row.ErrorEventCode << 16) >> 16;
      const [low, high] = sonicsWait.deferredTemperatureBounds;
      if (degrees >= low && degrees <= high) {
        const where = source === 'nor' ? 'slots' : 'read indices';
        const code = row.ErrorEventCode.toString(16).toUpperCase();
        const scanNote = `808B00FF precedes ${code} at ${where} ${older.Index} and ${row.Index} with matching context. ` +
          'In replay, a Sonics scan deferred temperature until after FW1. A later temperature event gave the same order. ' +
          'These records cannot establish timing or a shared cause.' +
          (source === 'uart' ? ' Read order assumes a stable cursor.' : '');
        notes.set(row.Index, [scanNote, notes.get(row.Index)].filter(Boolean).join(' '));
      }
    }
    if (row.ErrorEventCode === watchdog && older?.ErrorEventCode === zero && sameRecordContext(row, older)) {
      const access = previous(2);
      const sameTriple = access && fcReadComparison.reports.includes(access.ErrorEventCode) && sameRecordContext(row, access);
      const where = source === 'nor' ? 'slots' : 'read indices';
      const pairNote = sameTriple
        ? `Flash Controller reports at ${where} ${access.Index}, ${older.Index}, ${row.Index} share all context fields. ` +
          'A failed temperature read and a failed FW1 read produced identical triples in separate replays. ' +
          'These records cannot tell which read failed or confirm a shared cause.'
        : `808A0000 and 808B00FF at ${where} ${older.Index} and ${row.Index} share all context fields. ` +
          'Successful reads and two denied reads produced the same pair in replay. A fresh 0 °C measurement is unconfirmed.';
      notes.set(older.Index, [notes.get(older.Index), pairNote].filter(Boolean).join(' '));
    }
    if (row.ErrorEventCode === 0x808E0006 && older) {
      const flags = previous(2), wait = previous(3);
      const match = errlogLayout.hostRuns.find(({codes, step, delta}) =>
        wait?.ErrorEventCode === codes[0] && flags?.ErrorEventCode === codes[1] &&
        older.ErrorEventCode === codes[2] && row.ErrorEventCode === codes[3] &&
        row.PowerSequenceStepIdRaw === step && row.RtcCounterRaw - older.RtcCounterRaw === delta);
      if (match && wait && flags && sameRecordContext(wait, flags) && sameRecordContext(wait, older) &&
          row.PowerStateSnapshot === older.PowerStateSnapshot &&
          row.PowerUpCauseSnapshot === older.PowerUpCauseSnapshot &&
          row.PowerSequenceStepIdRaw === older.PowerSequenceStepIdRaw &&
          row.DevicePowerMgmtBitmap === older.DevicePowerMgmtBitmap) {
        const where = source === 'nor' ? 'slots' : 'read indices';
        notes.set(row.Index, `Host notification at ${where} ${wait.Index}, ${flags.Index}, ${older.Index}, ${row.Index}. ` +
          `808E0006 follows the packet header by ${match.delta} raw RTC counts. ` +
          'A late callback reproduced this order. A shared request and completed reset remain unverified.' +
          (source === 'uart' ? ' Read order assumes a stable cursor.' : ''));
      }
    }
    // The post-dispatch wait can emit three reports. Only four handshake bits survive.
    if (row.ErrorEventCode >= 0x808E8000 && row.ErrorEventCode <= 0x808EFFFF &&
        older && older.ErrorEventCode >= 0x808E0100 && older.ErrorEventCode <= 0x808E010F) {
      const wait = previous(2);
      if (wait?.ErrorEventCode === 0x808E0005 && sameRecordContext(row, older) && sameRecordContext(row, wait)) {
        const where = source === 'nor' ? 'slots' : 'read indices';
        notes.set(row.Index, `Host-command sequence at ${where} ${wait.Index}, ${older.Index}, ${row.Index}. ` +
          'The SIG1 wait failure, handshake snapshot and packet header share the same recorded context. ' +
          'One failed wait can produce all three reports. A shared request is unverified.' +
          (row.ErrorEventCode === 0x808E810A && older.ErrorEventCode === 0x808E0109
            ? ' Replay matched this sequence with both a successful cached duty reply and an unsupported selector.' : ''));
      }
    }
    if (older && older.ErrorEventCode === Number('0x' + failure) &&
        local3.includes(row.ErrorEventCode) && sameRecordContext(row,older)) {
      notes.set(row.Index, 'Adjacent 80000001 has the same recorded context. In profile 2, Local 1 can fail to refresh while Local 3 keeps evaluating its prior sample. A shared scan and the active profile are unverified.');
    }
    if (older && older.RtcCounterRaw === row.RtcCounterRaw &&
        ((row.ErrorEventCode === timeout && older.ErrorEventCode === failedReply) ||
         (row.ErrorEventCode === failedReply && older.ErrorEventCode === timeout))) {
      notes.set(row.Index, 'Adjacent 80810015 and 80810017 share an RTC value. One request can time out before its worker replies. ' +
        'Both reporting orders occurred in replay. A shared request is unverified.');
    }
    const cursorWarning = source === 'uart' ? ' A moving cursor can also repeat a reply.' : '';
    if (row.ErrorEventCode === vrm.codes[3] && row.PowerSequenceStepIdRaw === vrm.step) {
      const recovered = previous(3), first = previous(2), second = older;
      if (recovered && first && second && sameRecordContext(first, second) &&
          [recovered, first, second].every((r,i) => r.ErrorEventCode === vrm.codes[i] &&
            r.PowerSequenceStepIdRaw === vrm.step && r.RtcCounterRaw === row.RtcCounterRaw &&
            r.PowerStateSnapshot === row.PowerStateSnapshot && r.PowerUpCauseSnapshot === row.PowerUpCauseSnapshot)) {
        const where = source === 'nor' ? 'slots' : 'read indices';
        notes.set(row.Index, `VRM sequence at 2141 · ${where} ${recovered.Index}, ${first.Index}, ${second.Index}, ${row.Index}. ` +
          'C00C6000 can come from opening the controller or from checks around an earlier write. ' +
          `In replay, any of ${vrm.positions} writes failing twice could produce both C00C0303 reports and the 80810001 fallback. ` +
          'A shared operation is unverified.' + cursorWarning);
      }
    }
    const {early} = drive;
    // Only assigned bits may vary. An equal snapshot alone cannot show queue timing.
    if (older && ((older.ErrorEventCode & ~early.variable) >>> 0) === early.connect &&
        ((row.ErrorEventCode & ~early.variable) >>> 0) === early.disconnect &&
        (older.ErrorEventCode & early.variable) === (row.ErrorEventCode & early.variable) &&
        sameRecordContext(row, older)) {
      notes.set(row.Index, 'Adjacent UnitConnect and UnitDisconnect have matching snapshot bits and recorded context. ' +
        'In EMC 1.10.2 and 1.10.3 replay, both reports used the later snapshot when the drive manager ran after both events. ' +
        'This pair cannot establish the original timing or a physical disconnect.');
    }
    if (older && (isDriveUp(row.ErrorEventCode) || row.ErrorEventCode === drive.down) &&
        row.ErrorEventCode === older.ErrorEventCode && sameRecordContext(row, older)) {
      const where = source === 'nor' ? 'slot' : 'read index';
      const fatal = errlogLayout.devicePower.fatal;
      const match = fatal.drive;
      const afterShutdown = row.ErrorEventCode === match.code && row.PowerSequenceStepIdRaw === fatal.step &&
        row.DevicePowerMgmtBitmap === match.flags && row.PowerStateSnapshot === match.state &&
        row.PowerUpCauseSnapshot === match.cause && row.SocTemperatureRaw === match.soc &&
        row.ExternalTemperatureRaw === match.env;
      const change = row.ErrorEventCode === drive.down ? 'falling' : 'rising';
      notes.set(row.Index, `Matches ${where} ${older.Index}. Both drive inputs ${change} together can produce two identical reports.` +
        (afterShutdown ? ` Replay on ${match.versions} EMC versions reproduced this combination after fatal shutdown with DevPm 0020. The same flags can also precede cleanup.` : '') +
        ' The original triggers are unknown.' + cursorWarning);
    }
    if (row.ErrorEventCode === drive.detach && older && isDriveUp(older.ErrorEventCode) && sameRecordContext(row, older)) {
      const code = older.ErrorEventCode.toString(16).toUpperCase();
      notes.set(row.Index, `Adjacent ${code} has the same recorded context. A drive input change can also request the disconnect check.` +
        ' The cached status determines whether it reports 80C0012C. A shared cause or physical disconnect is unverified.');
    }
    if (row.ErrorEventCode === reset.fallback && row.PowerSequenceStepIdRaw === reset.step &&
        row.PowerStateSnapshot === reset.power && row.SocTemperatureRaw === reset.soc) {
      const first = previous(2), second = previous(1);
      if (first && second && first.ExternalTemperatureRaw === second.ExternalTemperatureRaw &&
          [first, second].every(r => r.ErrorEventCode === reset.access &&
            r.RtcCounterRaw === row.RtcCounterRaw && r.PowerStateSnapshot === reset.power &&
            r.PowerUpCauseSnapshot === row.PowerUpCauseSnapshot && r.PowerSequenceStepIdRaw === reset.step &&
            r.DevicePowerMgmtBitmap === row.DevicePowerMgmtBitmap && r.SocTemperatureRaw === reset.soc)) {
        const location = source === 'nor' ? 'slots' : 'read indices';
        const ac = previous(3);
        const release = ac && ac.ErrorEventCode === reset.ac && ac.PowerSequenceStepIdRaw === reset.precedingStep &&
          ac.RtcCounterRaw === row.RtcCounterRaw && ac.PowerStateSnapshot === row.PowerStateSnapshot &&
          ac.PowerUpCauseSnapshot === row.PowerUpCauseSnapshot
          ? ` The adjacent AC record at 204A fits the step order of sequence ${reset.sequence} (Main SoC Reset Release). A shared run is unverified.`
          : '';
        notes.set(row.Index, `Possible SB-TSI setup retry at 213C · C0020303 at ${location} ${first.Index} and ${second.Index}. ` +
          'One write failing twice can produce this pair and the 80810001 fallback. The register and cause remain unknown.' + release + cursorWarning);
      }
    }
    const rule = factoryRecords.rules.find(r => r.code === row.ErrorEventCode);
    if (!rule || (rule.step !== null && row.PowerSequenceStepIdRaw !== rule.step)) continue;
    const peers = usable.filter(other => other.ErrorEventCode === Number('0x' + rule.peer) &&
      (rule.step === null || other.PowerSequenceStepIdRaw === rule.step) &&
      rule.seconds.includes(other.RtcCounterRaw - row.RtcCounterRaw));
    if (!peers.length) continue;
    const positions = peers.map(r => r.Index).sort((a,b) => a-b).join(', ');
    const where = source === 'nor' ? 'NOR slot' : 'UART read index';
    const peer = rule.step === null ? 'AC input event' : 'power sequence fallback';
    const when = rule.step === null ? 'within one RTC second' : 'at the same or next RTC second, both at step 2141';
    const different = peers.filter(r => r.PowerSequenceStepIdRaw !== row.PowerSequenceStepIdRaw &&
      r.PowerSequenceStepIdRaw !== 0xffff && row.PowerSequenceStepIdRaw !== 0xffff);
    const steps = [...new Set(different.map(r => r.PowerSequenceStepIdRaw.toString(16).toUpperCase().padStart(4,'0')))];
    const context = steps.length ? ` AC record with a different Last Seq · ${steps.join(', ')}.` : '';
    notes.set(row.Index, `${rule.peer} (${peer}) at ${where} ${positions} · ${when}. ` +
      `This occurred for ${rule.near} of ${rule.total} distinct factory records with this code. ` +
      'A shared boot or cause is unverified.' + context +
      (rule.step === null && row.PowerSequenceStepIdRaw !== reset.step
        ? ` In ${factoryRecords.sharedVersions} reviewed versions, AC sampling and thermal polling can be scheduled together.` : ''));
  }
  for (const row of usable) {
    const sampleCodes = accessStatus.i2cTrace.sbtsi.access;
    if (!sampleCodes.includes(row.ErrorEventCode.toString(16).toUpperCase())) continue;
    const other = byIndex.get(source === 'nor' ? (row.Index + uart.capacity - 1) % uart.capacity : row.Index + 1);
    if (!other || other.RtcCounterRaw !== row.RtcCounterRaw ||
        !sampleCodes.includes(other.ErrorEventCode.toString(16).toUpperCase())) continue;
    const changed = row.SocTemperatureRaw!==0xffff && other.SocTemperatureRaw!==0xffff &&
      row.SocTemperatureRaw!==other.SocTemperatureRaw;
    const bothTx = row.ErrorEventCode===errlogLayout.sbtsiAc.code && other.ErrorEventCode===row.ErrorEventCode;
    if (!bothTx && !changed) continue;
    const where = source === 'nor' ? 'slot' : 'UART index';
    const summary = !bothTx ? '' : sameRecordContext(row,other)
      ? 'All context fields match. One buffered read or separate reads can produce this pair.' +
        (source === 'uart' ? ' A moving cursor can also repeat a reply.' : '')
      : 'The context differs. One buffered read reuses the same context for both reports, so it cannot explain this pair.';
    const change = changed
      ? 'Different SoC words rule out one uninterrupted SB-TSI poll with an unchanged cache. Both register callbacks read the cache before the update.'
      : '';
    const note = [other.ErrorEventCode.toString(16).toUpperCase()+' at '+where+' '+other.Index+' shares this RTC second.',
      summary,change].filter(Boolean).join(' ');
    notes.set(row.Index, [notes.get(row.Index),note].filter(Boolean).join(' '));
  }
  return notes;
}
