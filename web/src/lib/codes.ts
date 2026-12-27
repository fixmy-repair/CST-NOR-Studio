import { bufferedInputNote, hasBufferedSuffix } from './access-suffixes';
import { exceptionHalfDetails, taskHistoryDetails } from './startup-pairs';
import { temperatureInputs } from './flash-temperature';
import catalog from '../generated/error-codes.json';
import parameterFamilies from '../generated/emc-parameters.json';

export type RepairTrace = NonNullable<(typeof catalog.entries)[number]['confirmedRepairs']>[number]['trace'];

export type CodeEntry = {
  code: string;
  label: string;
  confidence: 'Confirmed' | 'Behavior-backed' | 'Format-backed' | 'Hypothesis' | 'Unknown(raw)';
  evidence: string;
  source: string;
  scope: string;
  publicCode: string;
  mask?: string;
  recordCheck?: string;
  uartEvidence?: string;
  parameterDetails?: string[];
  hardwareDetails?: string[];
  confirmedRepairs?: {board: string; fault: string; location: string; outcome: string; scope: string; photo: string; trace?: RepairTrace}[];
  workerPolicies?: (typeof catalog.workerPolicies)[number]['profiles'];
  memoryBanks?: (ParameterFamily['gddr6Packages'][number] & {reported: boolean; supply: NonNullable<ParameterFamily['gddr6Supply']>})[];
  firmwareObjects?: string[];
  limitations?: string[];
};

export const CODE_DB_VERSION = '2026.12.20.273';

function statusNotificationDetails(code: string): string[] {
  const s = catalog.statusNotification;
  const os = catalog.errlogLayout.powerState.osStatus;
  if (code !== s.code) return [];
  return [
    `In ${s.versions} reviewed EMC versions from 1.6.0, a failed host wait can save this header after an accepted or rejected request. The other ${s.selectorAliases - 1} selectors give status ${s.invalidSelector}. Selector ${s.selector} rejects FF with ${s.invalidByte}.`,
    `PowState bits 16–23 can show a later status. In replay, a second request changed ${s.delayedStatus[0]} to ${s.delayedStatus[1]} before sampling. The header omits the requested byte.`,
    `A change from 00 to 01 can queue CEC messages ${s.cecOpcodes.join(' and ')}. The status can change even when neither message is queued. This code cannot confirm HDMI delivery.`,
    'Sony defines 00 as System ready, 01 as Main on standby and 2A as part of the BIOS range.',
    `In replay the conditional NTFY 11 01 line carried the request on UART${os.notificationPort}. The osstate reply on UART${os.commandsPort} reads the current byte. Physical delivery is unverified.`,
  ];
}

function fanPacketDetails(code: string): string[] {
  const p = catalog.fanPackets;
  if (!/^808E[89A-F][0-9A-F]0A$/.test(code)) return [];
  if ((parseInt(code.slice(4,6),16) & 127) >= p.firstRejected) {
    return [`All ${p.selectorAliases} possible selectors fall outside the fan switch (00–0F) in the reviewed images supporting this header. A failed wait can save the header after rejection. It identifies no fan operation.`];
  }
  const index = p.headers.indexOf(code);
  if (index < 0) return [];
  const cases = [
    `Possible fan parameter update. Selector 06 picks one word (0–5) or all six (FF). Unsigned maxima in hex are ${catalog.fanFeedback.parameters.map((name,i) => name+' '+hex(p.parameterMaxima[i],4)).join(', ')}.`,
    `Possible fan settings update. Selector 09 selects the first setting (00), second (01) or both (FF). Each accepts 0–${p.settingMaximum}. Selector 0A reads them back.`,
    `Possible fan event request. Selector 0C requires two leading zero bytes and posts mask ${p.eventMask}. The two following 16-bit values have unknown units.`,
    `Possible fan preset cache update. Selector 0E refreshes four presets for each of four logical objects and an extra record (index ${p.extraRecord}). It cannot confirm a persistent change or a storage failure.`,
    `Possible fan preset cache query. Selector 0F returns 16 primary records and one extra (index ${p.extraRecord}), each with a ${p.recordBytes}-byte parameter block.`,
  ];
  return [
    cases[index],
    `Only one of ${p.selectorAliases} full selectors reaches this handler. It expects a ${p.requestBytes[index]}-byte request. A failed wait can save the same header after rejection. The header omits the values and reply.`,
  ];
}
const startupVersions = new Map(Object.entries(catalog.startupVersions));
const emcScope = 'Error Manager / EMC';

const factoryReadouts = new Map(catalog.errlogLayout.factoryRecords.readouts.observations.map(
  observation => [observation.code, observation],
));

export function factoryReadout(code: string) {
  return factoryReadouts.get(code.trim().replace(/^0x/i, '').toUpperCase());
}

// These entries add interpretation and limits from the project research.
const emcNotes: Record<string, Pick<CodeEntry, 'label' | 'confidence' | 'evidence' | 'source'>> = {
  '80801F12': {
    label: 'Fatal shutdown requested by the OS', confidence: 'Confirmed',
    evidence: 'The OS supplied shutdown reason 0x1F12. The meaning of that reason is unresolved.',
    source: 'PS5 Salina-C EMC firmware research and Sony EMC Log Viewer',
  },
  C0810002: {
    label: 'HDMI transmitter access error', confidence: 'Confirmed',
    evidence: 'The EMC reported an access status from its HDMI transmitter path. The code does not isolate the transmitter, its power, or its communication lines.',
    source: 'PS5 Salina-C EMC firmware research and Sony EMC Log Viewer',
  },
};

const sonicsSources = new Map(Object.entries(catalog.sonicsSources));
const exactCodes = new Map((catalog.entries as CodeEntry[]).map(entry => [entry.code, entry]));
for (const [code, note] of Object.entries(emcNotes)) {
  exactCodes.set(code, {...note, code, scope: emcScope, publicCode: exactCodes.get(code)?.publicCode ?? ''});
}
const families = (catalog.families as (CodeEntry & {mask: string})[]).map(entry => ({
  entry,
  mask: Number.parseInt(entry.mask, 16),
  base: Number.parseInt(entry.code, 16),
}));

export function findEmcFamily(code: string) {
  if (!/^[\dA-F]{8}$/.test(code)) return undefined;
  const value = Number.parseInt(code, 16);
  return families.find(({mask, base}) => ((value & mask) >>> 0) === base)?.entry;
}

type ParameterFamily = (typeof parameterFamilies)[number];
const hex = (value: number, width: number) => `0x${value.toString(16).padStart(width, '0').toUpperCase()}`;

function sbtsiPhase(family: ParameterFamily, value: number): string | undefined {
  const phases: Record<string, string> | undefined = family.sbtsiEvents?.phaseCandidates;
  return phases?.[hex(value >>> 0, 8).slice(2)];
}

function vrmStatusDetails(family: ParameterFamily, value: number): string[] {
  const examples: Record<string, string> | undefined = family.vrmStatuses ?? undefined;
  if (!examples) return [];
  const vrm = catalog.accessStatus.vrmSetup;
  const code = hex(value >>> 0, 8).slice(2);
  const raw = code === vrm.recovered[1] ? vrm.retryStatus : examples[code];
  const { transmit, receive, recovered } = catalog.extra2Read.reports;
  const reading = code === transmit ? 'Either the page write or command transmission can fail.'
    : code === receive ? 'The two-byte reply can fail during receipt.'
    : code === recovered ? 'A retry can succeed and still supply a sample for thermal evaluation.' : '';
  const thermal = reading ? [
    `Extra 2 VRM poll · ${reading} This code alone cannot identify the operation.`,
    ...(code === recovered ? [] : ['Two identical access records can come from one poll. With no sample reuse, a final failure can also produce 80000001.']),
  ] : [];
  if (code === transmit || code === recovered) {
    thermal.push('A Config VRM request can also produce this status. The host wait can separately log 808E8A02. Neither code proves the two events share a cause.');
  }
  if (reading) {
    thermal.push(`PSQ 205F can read up to ${vrm.overrides.entries} VRM registers even with individual writes disabled. The code cannot select an entry.`);
    const {queries} = vrm.config;
    thermal.push(`The ${queries.commands.join(' and ')} commands also use this reader. Their NG ${queries.diagnosticFailure} reply cannot distinguish transmit from receive failure.`);
    const headers = vrm.config.wordRequests.filter(item=>code !== receive || item.selector !== 0x4A);
    thermal.push(`Possible VRM request headers include ${[...headers.map(item=>item.code),queries.pair,queries.flag].join(', ')}. A successful request can drain an older status. Nearby reports cannot establish a shared transaction.`);
  }
  if (!raw) return thermal;
  const explanation: Record<string, string> = {
    '0x83000003': 'At PSQ 2141 either timeout can occur before the first VRM write and also produce 80810001.',
    '0x83300000': 'At PSQ 2141 a successful controller recovery during open can set both flags. Recovery checks before and after one successful VRM write can also set them.',
    '0x83400000': 'A retry can succeed after a transmit failure. A later request can still fail.',
    '0x83040005': 'A transmit failure can queue a status before retry. Two records can come from one write.',
  };
  return [`11 reviewed EMC versions · example ${raw}. ${explanation[raw]}`, ...thermal];
}

// The same normalizer services registered and additional hardware keys.
const reasonSignatures: Record<string, string | undefined> = parameterFamilies.find(f => f.decoder === 'raw_status')!.c0ReasonSignatures;
const namedAccessResults: Record<string, {raw: string; coverage: string}[]> = catalog.accessStatus.namedResults;
const backup = catalog.accessStatus.backup;
const backupClasses: Record<string, {name: string; results: Record<string, string>}> = backup.classes;
const earlyResults: Record<string, Record<string, string>> = catalog.accessStatus.early;
const pdTransfer: Record<string, string> = catalog.accessStatus.pdTransfer;
const pd = catalog.accessStatus.pdEvents;
const usbUpdate = catalog.accessStatus.usbUpdate;
const packageEvents: Record<string, string> = usbUpdate.events;
const packageReads = usbUpdate.packageReads;
const cc = usbUpdate.cc;
const ccQuery = usbUpdate.query;
const usbcConnection = usbUpdate.connection;
const pdSnapshot = (usbUpdate as typeof usbUpdate & { snapshot?: {
  versions: string[];
  validationRegisters: string[];
  maximumValidationReads: number;
  accessClass: string;
  firmwareController: number | string;
  source: string;
} }).snapshot;
const ccCurrent = usbUpdate.current;
const ccRegisters = ccQuery.profiles.map(p => p.name+' register 0x'+p.register).join(' or ');
const pdEvents: Record<string, {event: string; versions: string[]; status5C?: string}> = pd.events;
const mux = catalog.accessStatus.mux;
const muxEvents: Record<string, {event: string; key: string; versions: string[]}> = mux.events;
const muxTriggers: Record<string, string> = mux.triggers;
const probeAccess: Record<string, string> = mux.probeAccess;
const usbOpen: Record<string, string> = catalog.accessStatus.usbOpen;
const accessVersions: Record<string, string[]> = catalog.accessStatus.versions;

const profiles: Record<string, {
  examples: Record<string, string>; writes: string[]; opens: string[]; firstOpen: string;
}> = catalog.accessStatus.profiles;

function sbtsiExpiry(family: ParameterFamily, code: string): string[] {
  const irq = family.sbtsiEvents?.writeInterrupts;
  if (!irq || family.code !== 'C0020000') return [];
  const outcome = irq.expiry[code as keyof typeof irq.expiry];
  if (!outcome) return [];
  const follow = outcome.final === 'expired' ? ' and the final wait expired'
    : outcome.final === '01' ? ' and the final wait received 01' : '';
  const pending = outcome.pending.join(' or ');
  return [
    `PSQ 213C replay on EMC ${irq.versions.join(' and ')} · After interrupt 10, the wait for 01 expired. An immediate poll found ${pending} pending${follow}. This produced 0x${outcome.raw}. The code alone cannot confirm a timeout.`,
  ];
}

function mainSocDetails(family: ParameterFamily, payload: number): string[] {
  const example = family.mainSocExamples.find(item => item.subcode === payload);
  if (!example) return [];
  const status = `Buffered status ${example.raw} reproduced offline in 11 reviewed EMC versions.`;
  if (family.code === 'C0010000') {
    return [status, 'A cold open during PSQ 0x212F can time out after 100 polls. A successful reset can also report an older timeout.'];
  }
  if (family.code === 'C0020000') {
    if (payload === 2) {
      return [status, 'SB-TSI setup can time out or report an older timeout after a successful write.',
        'PSQ 0x212F or 0x2130 can report an earlier SB-TSI timeout. The reset that reported it may have succeeded.'];
    }
    const setup = catalog.accessStatus.sbtsiSetup;
    if (payload === 0x8000) {
      return [status, `At PSQ ${setup.step}, a successful retry can produce this report after an earlier transmit failure. It cannot confirm that the whole step succeeded.`];
    }
    const operation = (payload >>> 8) === 3
      ? 'the setup write (09 00) or sending register 01 or 10 before a temperature read'
      : 'receiving the temperature byte for register 01 or 10';
    const details = [status, `SB-TSI replay reproduced this during ${operation}. The stored code does not select a register.`];
    const trace = catalog.accessStatus.i2cTrace.sbtsi;
    if (trace.access.includes('C002'+payload.toString(16).padStart(4,'0'))) {
      details.push('For a possible temperature poll, compare I²C trace operand '+trace.operand+' and registers '+
        trace.registers.join(' then ')+'. A failed fraction read can leave the earlier temperature in use. An NG row alone cannot identify the failure phase.');
    }
    if (payload === 0x0303) {
      const ac = catalog.errlogLayout.sbtsiAc;
      details.push(`AC OFF was in progress in ${ac.busySlots} of ${ac.retained} selected NOR slots. ${ac.priorSlots} of those retained Last Seq 217B. A shared cause is unverified.`);
      details.push(`Of ${ac.pairs} adjacent pairs with the same RTC second, ${ac.different} differed in context. One read of the pending status buffer reuses a single context.`);
    }
    if ((payload >>> 8) === 3) {
      details.push(`PSQ ${setup.step} can also produce this status on register ${setup.registers.join(' or ')}. One write failing twice can produce two records.`);
    }
    const irq = family.sbtsiEvents?.writeInterrupts;
    if (irq) {
      const {samples,versions} = irq;
      const scope = `EMC ${versions.join(' and ')} controller 3 replay at PSQ ${setup.step}`;
      const pair = (values:string[][]) => values.slice(0,2).map(seq=>seq.join(' → ')).join(' or ');
      if (payload===0x0303) {
        details.push(`${scope} produced this code with status ${pair(samples.C0020303)}. One write and its retry can leave two identical records from different samples.`);
      } else if (payload===0x0313) {
        details.push(`${scope} produced this code with status ${pair(samples.C0020313)}. The interrupt mask discarded the extra bits in 25.`);
      } else if (payload===0x0315) {
        details.push(`${scope} produced this code with status ${pair(samples.C0020315)}. The write succeeded when the same bits as 19 arrived in separate waits (${samples.success[1].join(' → ')}).`);
      }
    }
    return details;
  }
  if (family.code !== 'C0030000') return [];
  if (payload === 2) {
    return [status, 'Both SB-RMI reads and writes can time out after 100 polls or report an older timeout.'];
  }
  const direction = payload >>> 8 === 2 ? 'read' : 'write';
  return [status, `SB-RMI ${direction} candidate. The code does not identify the register or the request that drained the status.`];
}

const expander = catalog.accessStatus.expander;

function expanderDetails(family: ParameterFamily, payload: number): string[] {
  if (family.code !== 'C00E0000') return [];
  const raw = (expander.examples as Record<string, string>)[hex(payload, 4).slice(2)];
  if (!raw) return [];
  const candidate = "PSQ " + expander.step + " candidate · buffered status 0x" + raw;
  if (payload === 2) return [candidate,
    'A readiness timeout during open can prevent all three writes and also yield ' + expander.fallback + '.'];
  const setup = expander.startup;
  const registers = setup.registers.join(', ');
  if ((payload >>> 8) === 2) return [candidate,
    `Receiving a register byte can produce this status. Each of ${setup.masks.length} pin setups reads registers ${registers} before updating them.`,
    `A failed read can stop the step and also yield ${expander.fallback}. The code cannot identify the register or pin.`];
  const sequence = expander.writes.map(pair => pair.slice(0, 2) + ' ' + pair.slice(2)).join(', ');
  return [candidate + ' · initial register and value pairs ' + sequence + '.',
    'Either byte of any initial write can produce this status. The first two writes can report errors even when the step succeeds. A failed final write can also yield ' + expander.fallback + '.',
    `During the next ${setup.changes} register updates, sending the register selector or writing back a byte can also produce this status and stop the step.`,
    'A successful open can drain an earlier error. The code cannot identify the register or pin.'];
}

function profileDetails(prefix: string, payload: number): string[] {
  const path = profiles[prefix];
  const raw = path?.examples[hex(payload, 4).slice(2)];
  if (!raw) return [];
  const steps = path.writes.join(', ');
  const phase = payload === 2
    ? `Controller 4 readiness timeout candidate ${raw} before a PSQ write (${steps}) or during open (${path.opens.join(', ')} in reviewed versions from ${path.firstOpen}).`
    : `Transmit failure candidate ${raw} at PSQ ${steps}. Either byte of a two-byte write can produce this status.`;
  const rail = catalog.accessStatus.bootRails;
  const note = payload === 2
    ? `Boot step ${rail.bootStep} samples GPIO c[5]. Its cached value can change which interface opens. This status omits the sampled value.`
    : `During Standby to PG2 ON, one failed write can also yield ${rail.pg2.accessFailure}. The later ${rail.pg2.control} shutdown request adds no error record.`;
  const trace = catalog.accessStatus.i2cTrace.rail;
  const operands = Object.entries(trace.paths).filter(([,p])=>p.prefix===prefix).map(([op])=>op);
  const comparison = 'Compare RAM trace operands '+operands.join(', ')+
    '. The same NG bytes appeared with a closed interface and no report, or with suffix 0002, 0303 or 0315.'+
    (payload===2 ? ' A cold open timeout left no transfer row.' : '');
  return [phase, comparison, ...(prefix === 'C011' ? [note] : []), prefix === 'C011'
    ? `From EMC ${path.firstOpen}, the two vendor options for each rail share a status buffer. A later success can report an earlier error. The code cannot identify the device.`
    : 'All seven redriver writes can produce this status. A later success can report an earlier error. The code cannot identify the register.'];
}

const pmicPaths: Record<string, {
  init: string; open: string; part: string; registers: string;
  firstOpenVersion: string; examples: Record<string, string>;
}> = catalog.accessStatus.pmic;

function titaniaReadDetails(value: number): string[] {
  const {examples, step} = catalog.accessStatus.nandStatus;
  const raw = (examples as Record<string, string>)[value.toString(16).toUpperCase()];
  if (!raw) return [];
  const phase = value === 0xC0160002 ? 'controller readiness timeout'
    : value === 0xC0160203 ? 'receive error reading register data'
    : value === 0xC0160303 ? 'transmit error selecting a register'
    : 'successful retry after C0160203 or C0160303';
  return [
    `Titania PMIC read candidate at PSQ ${step} · ${phase} (${raw}).`,
    'The access report can predate this read. A successful retry can still yield an 8091 status word.',
  ];
}

function pmicDetails(prefix: string, payload: number): string[] {
  const path = pmicPaths[prefix];
  const raw = path?.examples[hex(payload, 4).slice(2)];
  if (!raw) return [];
  const operation = `${path.part} initialization at PSQ ${path.init}`;
  if (payload === 2) return [
    `Controller 4 readiness timeout candidate ${raw}. This can occur before a write during ${operation} or during PSQ ${path.open} open in reviewed versions from ${path.firstOpenVersion}.`,
    'A successful operation can report an earlier buffered timeout.',
  ];
  if (payload === 0x8000) return [
    `A successful retry during ${operation} can add ${raw} after ${prefix}0303. This status alone cannot confirm recovery.`,
  ];
  return [
    `Transmit failure candidate ${raw} during ${operation}. The sequence writes registers ${path.registers}.`,
    'One write can produce two identical reports. The code does not identify the register or physical bus.',
  ];
}

function historyDetails(prefix: string): string[] {
  const history = catalog.accessStatus.i2cHistory;
  const builds = history.versions.filter(v => accessVersions[prefix]?.includes(v) || history.directOnly.includes(prefix));
  if (!builds.length) return [];
  const events = history.directOnly.includes(prefix)
    ? 'Event 1 records a direct lookup miss. This class has no buffered path.'
    : 'Event 0 records a buffered zero. Event 1 records a direct lookup miss.';
  return [
    `Separate I²C history · ${builds.length} reviewed EMC versions (${builds[0]}–${builds.at(-1)}). ${events}`,
    'A matching category-3 entry can preserve the raw status. The text dump omits the lookup key. This code alone cannot confirm a history entry.',
    `Queue 2 holds ${history.queues.recordCapacity} Error Manager packets. Queue 5 holds ${history.queues.historyCapacity} history packets. In replay without a task able to wait, either queue could fill while the other still accepted the event.`,
    'NOR comparison checks both saved sectors for a matching code, RTC and Last Seq. Appending updates RAM. A separate save request can copy it to flash.',
    'Paste a single I2CSlog row in Error Codes, or enter I2Cslot followed by the 32 stored bytes in hex.',
    ...(prefix === 'C011' ? ['Key 00167888 selects max5395_vmemp in EMC 1.10.2 and ad5272_g6_1 in 1.10.3. Last Seq alone cannot select the writer.'] : []),
  ];
}

function sensorReadDetails(code: string): string[] {
  if (!/^C002[0-9A-F]{4}$/.test(code)) return [];
  const {recovery, versions, critical} = catalog.accessStatus.i2cTrace.sbtsi;
  const scope = `Possible SB-TSI temperature poll · ${versions.length} reviewed EMC versions from ${versions[0]} · Default retry limit ${recovery.initialRetryLimit}`;
  const evidence = recovery.observed.includes(code)
    ? 'The code occurs in retained records. The operation is unverified.'
    : 'Reproduced offline. Absent from the reviewed factory tables, selected NOR copies and UART sample.';
  const suffix = code.slice(4);
  if (suffix === recovery.timeout) return [scope,
    'A timeout before selection or after receiving a byte can give the same report. The final check can replace an earlier transfer error.',
    `An NG trace can retain a byte that the evaluator discarded. Reusing the previous complete sample can trigger ${critical}.`, evidence];
  const value = parseInt(suffix,16);
  const flags = value & 0x6000;
  const when = (recovery.checks as Record<string,string>)[hex(flags,4).slice(2)];
  const base = hex(value ^ flags,4).slice(2);
  if (when && base === '0000') return [scope,
    `Recovery ${when} the transfer can produce this report on a successful register read. The recorded SoC temperature still comes from the earlier cache.`, evidence];
  const raw = (recovery.phases as Record<string,string>)[base];
  if (!raw) return [];
  const phase = base.startsWith('02') ? 'receive' : 'register selector';
  const status = hex((parseInt(raw,16) | (flags << 7)) >>> 0,8);
  const reason = when ? `Recovery ${when} the transfer combined with a ${phase} error gave ${status}.`
    : `A ${phase} error gave ${status}.`;
  return [scope, reason+' A failure on either register leaves no new complete sample.', evidence];
}

function pmicRecoveryDetails(code: string): string[] {
  const {paths, recovery} = catalog.accessStatus.i2cTrace.pmic;
  const path = paths.find(p => p.prefix === code.slice(0,4));
  if (!path) return [];
  const suffix = code.slice(4);
  const versions = recovery.versions[path.prefix as keyof typeof recovery.versions];
  const scope = `PMIC read at PSQ ${path.step} · ${versions} reviewed EMC versions`;
  if (suffix === recovery.timeout) return [
    scope,
    `The final readiness check can time out after data arrives. In replay, two ${code} reports and ${recovery.fallback} matched after zero, one or two data reads for one register. The pair produced no ${path.family} status word.`,
  ];
  if (suffix === recovery.retry) return [
    scope,
    `A retry can replace a byte received before a final timeout. If the retry recovers at both checks, ${path.prefix}6000 can appear between ${path.prefix}0002 and this report.`,
  ];
  const value = parseInt(suffix,16);
  const flags = value & 0x6000;
  const when = (recovery.checks as Record<string,string>)[hex(flags,4).slice(2)];
  if (!when) return [];
  const base = hex(value ^ flags,4).slice(2);
  if (base === '0000') return [scope, `Recovery ${when} the transfer produced this report even when the register read succeeded.`];
  const raw = (recovery.phases as Record<string,string>)[base];
  if (!raw) return [];
  const status = hex((parseInt(raw,16) | (flags << 7)) >>> 0,8);
  const phase = base.startsWith('02') ? 'receive' : 'register selector';
  return [scope, `Recovery ${when} the transfer combined with a ${phase} error gave ${status}. A successful retry can still produce a ${path.family} status word.`];
}


function controllerWriteDetails(code: string): string[] {
  const g = catalog.accessStatus.gpWrites;
  const prefix = code.slice(0,4);
  const retry = g.retry.includes(prefix);
  if (!retry && !g.single.includes(prefix)) return [];
  const suffix = code.slice(4);
  if (suffix === g.timeout) return [
    'A controller 4 write can time out before transmission or during the final readiness check. A final timeout can replace an earlier transmit error.',
  ];
  if (suffix === g.retrySuccess && retry) return [
    'A second write attempt can succeed after a timeout or transmit error. This report alone cannot identify the first result.',
  ];
  const payload = parseInt(suffix,16);
  const phase = hex(payload & 0x6000,4).slice(2);
  const base = hex(payload & ~0x6000,4).slice(2);
  const when = (g.checks as Record<string,string>)[phase];
  const mode = retry ? g.events.fifo : g.events.byte;
  const samples = (mode.samples as Record<string,string[][]>)[base];
  const raw = (g.events.raw as Record<string,string>)[base];
  const tx = raw && samples;
  if (!tx && !(base === '0000' && when)) return [];
  const notes = [];
  if (tx) {
    const example = samples.at(-1)!.join(' → ');
    const status = hex((parseInt(raw,16) | (parseInt(phase,16) << 7)) >>> 0,8);
    notes.push(`Controller 4 write replay (${retry ? 'FIFO' : 'byte at a time'}) produced ${status} with simulated interrupt samples ${example} (hex). Other paths can give the same code.`);
    if (base === '0301') notes.push(retry
      ? 'The first wait can expire, or a later wait can expire with no matching flags at the follow-up poll.'
      : 'An expired wait on either byte can give this result.');
    if (base === '0312') notes.push(retry
      ? 'The extra wait for 01 expired after 02. A poll after an earlier expiry can also lead to this wait.'
      : 'The extra wait for 01 expired after 02 on either byte.');
    if (base === '0313') notes.push('The first wait returned 01 without 40. The interrupt mask reduced 25 to 01.');
    if (base === '0303' && retry) notes.push('After an expiry, a poll can find 02 or 0A. A successful extra wait for 01 then gives this result.');
    if (base === '0315') notes.push(retry
      ? 'After 10, pending 08 can be found by a poll after expiry. A simultaneous 09 at that point allowed the write to succeed.'
      : 'At the last byte, 08 took priority over 01 in sample 09.');
  }
  if (when) {
    notes.push(`In a controller 4 write, recovery ${when} transmission can add 0x${phase}.${tx ? ' The transmit error can still be reported.' : ' The write can succeed.'}`);
  }
  if (tx) notes.push(retry
    ? 'One write request can produce two access reports if both attempts fail.'
    : 'The tested write made one attempt. The code cannot identify the failed byte.');
  return notes;
}

function readinessDetails(prefix: string, payload: number): string[] {
  const r = catalog.accessStatus.readiness;
  const index = (r.controllers as Record<string, number>)[prefix];
  const suffix = hex(payload, 4).slice(2);
  const id = hex(catalog.accessStatus.pdPads.controllerIds[index],2);
  const location = `Firmware controller ${index} · ${r.registers[index]} · i2c${index} peripheral ID ${id}`;
  if (suffix === r.timeoutSuffix) return [
    `${location} · Two readiness checks can yield ${r.timeout}.`,
    `The check can time out after ${r.limit} polls with bit 1 clear or ${r.limit} recovery attempts of ${r.pulseChecks} samples each with bit 0 clear. The code cannot identify the line or failed part.`,
  ];
  if (suffix === r.recoveredSuffix) return [
    `${location} · During open, bit 0 returning inside a recovery attempt can queue ${r.recovered} and allow work to continue.`,
    `Samples ${r.sampleExample.join(' → ')} produced this report in replay. The firmware checks bit 1 first, then bit 0. No sample had both bits set. The report cannot confirm stable recovery.`,
    'If bit 0 returns between attempts, the same check can succeed without a recovery record.',
  ];
  return [];
}

function normalizedStatus(payload: number, prefix: string): string[] | undefined {
  const reviewed = accessVersions[prefix];
  const builds = (payload & 0xFF) === 0xFF
    ? reviewed.filter(v => !catalog.accessStatus.noBufferedFFVersions.includes(v)) : reviewed;
  const versions = `${builds.length} reviewed EMC versions from ${builds[0]} to ${builds.at(-1)}`;
  if (!payload) return [`Access subcode: 0x0000 (async default or sync zero result in ${versions})`, bufferedInputNote(payload,builds), ...historyDetails(prefix)];
  const reason = payload & 0xFF;
  const flags = payload & 0xFF00;
  const flagGroup = flags & 0x0300;
  const signature = reasonSignatures[hex(reason, 2)];
  if (!signature || !hasBufferedSuffix(payload)) return undefined;
  return [
    `Access subcode: ${hex(payload, 4)} (buffered status candidate in ${versions})`,
    `Normalized reason: ${hex(reason, 2)} (${signature})`,
    `Normalized flags: ${hex(flags, 4)}`,
    bufferedInputNote(payload,builds),
    ...readinessDetails(prefix, payload),
    `A full device buffer keeps its ${catalog.errlogLayout.statusBuffer.pending} pending statuses and drops the next arrival.`,
    ...(catalog.errlogLayout.statusBuffer.filterClasses.includes(prefix)
      ? ['The initial filter skips identical consecutive nonzero raw statuses, even after a read. Different raw values can yield this same suffix.'] : []),
    ...(prefix==='C011' ? ['From reviewed EMC 1.10.2, G6_1 and VMEMIO share one buffer. G6_2 and VMEMP share another. The device remains ambiguous.'] : []),
    ...(builds.length !== reviewed.length ? ['EMC 1.2.3 maps that masked input to reason 0x00.'] : []),
    ...(flags & 0x8000 ? ['Raw status bit 22 contributed flag 0x8000'] : []),
    ...(flags & 0x2000 ? ['Raw status bit 20 contributed flag 0x2000'] : []),
    ...(flags & 0x4000 ? ['Raw status bit 21 contributed flag 0x4000'] : []),
    ...(flagGroup === 0x0300 ? ['Raw status bit 18 contributed flags 0x0300; bit 19 may also be set']
          : flagGroup === 0x0200 ? ['Raw status bit 19 contributed flag 0x0200'] : []),
  ];
}

function accessDetails(prefix: string, payload: number): string[] | undefined {
  const buffered = normalizedStatus(payload, prefix);
  const gp = catalog.accessStatus.gpStartup;
  if (payload === 2 && gp.sequence.pending.includes(prefix + '0002')) {
    buffered?.push(`In ${gp.versions.length} reviewed EMC versions, an earlier rail open can leave controller 4 ready. Both ${gp.sequence.pending.join(' and ')} can then surface during successful PMIC opens from separate status buffers.`);
  }
  if (prefix === 'C011' && payload === 2) {
    const [first, second, last] = gp.sequence.rails;
    buffered?.push(`With the sampled flag set, ${first} checked readiness first in all retained profiles on EMC 1.10.2, 1.10.3 and 1.12.1. In ${gp.sequence.readVersions.length} later versions, four of 32 profiles selected ${last} instead. Step ${second} could report an older timeout.`);
  }
  const raw = earlyResults[prefix]?.[hex(payload, 4)];
  if (!raw) return buffered;
  return [
    `EMC 1.2.3 and 1.6.0 synchronous candidate: raw status ${raw} → ${hex(payload, 4)}`,
    ...(buffered ? ['The code alone cannot distinguish a direct result from a buffered status.', ...buffered]
      : ['No matching buffered result or later synchronous entry in the reviewed images.']),
  ];
}

export const EMC_ACCESS_CLASSES = catalog.accessClasses as (CodeEntry & {mask: string})[];
const accessClasses = new Map(EMC_ACCESS_CLASSES.map(entry => [entry.code.slice(0, 4), entry]));

function accessEntry(code: string, exact?: CodeEntry): CodeEntry | undefined {
  const entry = accessClasses.get(code.slice(0, 4));
  if (!entry || (exact && exact.scope !== emcScope)) return undefined;
  const details = accessDetails(code.slice(0, 4), Number.parseInt(code.slice(4), 16));
  if (!details) return undefined;
  const hdmi = catalog.accessStatus.hdmiTransfer;
  const hdmiRaw = (hdmi.examples as Record<string,string>)[code];
  if (hdmiRaw) {
    const payload = Number.parseInt(code.slice(4),16);
    const phase = payload & 0x0300;
    const checks = payload & 0x6000;
    if (code === 'C0810002') {
      details.push(`HDMI/CEC open or transfer candidate. Controller 2 can queue 0x${hdmiRaw}.`,
        'A timeout after the transfer can replace a transmit error. A successful open can also report an earlier queued status.',
        `At Last Seq ${catalog.errlogLayout.devicePower.startup.step}, a fresh timeout and a successful open with an older timeout produced identical records in all ${catalog.errlogLayout.devicePower.startup.versionCount} reviewed EMC versions. Both can show DevPm 0004.`);
    } else if (phase) {
      const step = phase === 0x0300 ? 'Transmit during a write or while sending the selector before a read'
        : 'Receive after sending a read selector';
      details.push(`HDMI controller 2 · ${step}. Replay produced 0x${hdmiRaw} with wait flags ${(payload & 0xFF) === 3 ? '0x03' : '0x08'}.`);
    }
    if (catalog.accessStatus.i2cTrace.hdmiExample.reports.includes(code)) {
      details.push('A failed selector transmit and a failed receive produced identical I²C trace rows in replay. Rx can show the previous buffer contents.');
    }
    if (code === 'C0810303') {
      details.push(`Two HDMI transfer formats produced identical records in six versions. One uses operand 0x${hdmi.wideAddressOperand}. The code cannot identify the address, fitted chip or NVS ${hdmi.configOffset} value.`);
    }
    if (checks) {
      const timing = checks === 0x6000 ? 'before and after' : checks === 0x2000 ? 'before' : 'after';
      details.push(`The readiness check saw 0x02 change to 0x03 ${timing} the transfer in replay.`);
      if (!phase) details.push(`A successful transfer can queue 0x${hdmiRaw}.` +
        (checks === 0x6000 ? ' One readiness check during a successful open can produce the same code.' : ''));
    }
    if (code === 'C0810002') {
      details.push('A key 0x10 HDMI open timeout produced this report and HDMI event 83 03 02 in replay. Either record alone leaves the caller unknown.');
    }
    if (phase || code === 'C0810002') {
      const check = hdmi.readback;
      if (check.example.includes(code)) {
        details.push(`One successful HDMI write produced up to ${check.limit} pairs of ${check.example.join(' and ')} during readback in replay. The code alone cannot establish that sequence.`);
      }
      details.push('Paste a complete HdmiI2cReadError or HdmiI2cWriteError line to inspect its address and selector.');
      details.push(`In ${hdmi.savedVersions.length} reviewed versions from EMC ${hdmi.savedVersions[0]}, separate HDMI event ${hdmi.event} can identify the current operation (00 ${hdmi.operations[0]}, 01 ${hdmi.operations[1]}, 02 ${hdmi.operations[2]}). A pending status can predate that operation.`);
    }
  }
  if (code.startsWith('C019')) {
    const mp = catalog.accessStatus.mp2988;
    const {tx, rx} = mp.readRetryThenMismatch;
    if (code === tx[0] || code === rx[0]) {
      details.push(code === tx[0]
        ? 'Sending a read command and sending a configuration write can both produce this transmit report.'
        : 'Receiving an MP2988 reply can produce this status before the data is checked.');
      details.push(`One failed read attempt followed by a successful retry can yield ${code} then ${tx[1]}. If the returned checksum fails, ${mp.checksum} can follow.`);
    } else if (code === tx[1]) {
      details.push(`A successful retry can still return a bad checksum and yield ${mp.checksum}. The code alone cannot confirm the outcome.`);
    } else if (code === 'C0190002') {
      details.push('A first MP2988 open can time out once. A write can report the timeout twice. A close can deliver an earlier queued status.');
    }
  }
  const memoryKey = code.slice(0, 4);
  if (memoryKey === 'C017' || memoryKey === 'C018') {
    const memory = catalog.accessStatus.memoryVrm[memoryKey];
    const suffix = code.slice(4);
    if (['0002', '0303', '8000'].includes(suffix)) {
      const address = memory.operand;
      details.push('boardByte0Equals40' in address
        ? `VMEMPVSOC startup selects address byte 0x${address.boardByte0Equals40} when NVS byte 0 is 0x40, otherwise 0x${address.default}. The report omits this selection.`
        : `VMEMIO uses address byte 0x${address.default} in replay. Controller 3 is firmware metadata. The physical bus is unknown.`);
      if (suffix === '0002') {
        details.push('A first open can report one timeout. A write can report two after a retry. Buffered status can appear later.');
      } else {
        const [error, retry] = memory.recovered;
        details.push(`One write can report ${error} twice if both attempts fail, or ${error} then ${retry} if the retry succeeds. A single record cannot establish the outcome.`);
      }
    }
  }
  const pmicStatus = (catalog.accessStatus.socPmic.examples as Record<string,string>)[code];
  if (pmicStatus) {
    const {repeated, recovered, readVersions} = catalog.accessStatus.gpStartup.sequence;
    if (recovered.includes(code)) {
      details.push(`In ${readVersions.length} reviewed EMC versions from ${readVersions[0]}, one register 00 read at 21CF can report ${repeated[0]} twice before any transfer. A successful retry can report ${recovered.join(' then ')}.`);
    }
    const phase = code === 'C01B0002' ? 'Readiness timeout during open or transfer'
      : code === 'C01B0303' ? 'Transmit error sending a register selector or write data'
      : code === 'C01B0203' ? 'Receive error reading register data'
      : 'A successful retry can add this status after a readiness, transmit or receive error';
    details.push(`Offline example ${pmicStatus} · ${phase}.`,
      'A single status cannot identify the failed attempt or establish the final result.');
  }
  const clock = catalog.accessStatus.clockBuffer;
  const clockStatus = (clock.examples as Record<string, string>)[code];
  if (clockStatus) {
    const description = code === 'C01A0002' ? 'Readiness timeout during open or setting'
      : code === 'C01A0303' ? 'Transmit error during setting. Two failed attempts can submit this status twice'
      : 'A successful retry can add this status after C01A0303. A single record cannot establish recovery';
    details.push(`Offline example ${clockStatus} · ${description}.`,
      'A later close can report the same buffered status. The payload does not encode the PSQ step.');
  }
  const pdRequest = catalog.accessStatus.pdRequests;
  if (pdRequest.openReports.includes(code)) {
    details.push('USB-C request 5 can open both mux interfaces in five worker states. The code cannot identify the request or when the timeout occurred.',
      `In tested EMC versions from ${pdRequest.guardedVersions[0]}, either mux reaching ${pdRequest.skipAtFailedOpens} failed opens can suppress another attempt outside normal operation. Normal operation bypasses this check.`);
    if (code === 'C0920002') details.push('In those versions, replaying five requests in the ERROR state produced one record from three SBU/AUX timeouts. The next two requests skipped the open.');
  }
  if (pdRequest.writeReports.includes(code)) {
    details.push(`In normal operation, USB-C request 6 can write register ${pdRequest.register} on power off. The other ${pdRequest.sharedStates.length} states with request handlers skip this write. The code does not identify the register.`);
  }
  const pdStatus = pdTransfer[code];
  if (pdStatus) {
    if (code === 'C0908000') {
      details.push(`USB-C PD retry candidate. A successful second attempt can add ${pdStatus} after C0900303 or C0900203. This code alone cannot establish recovery.`);
    } else {
      details.push(code === 'C0900303'
        ? `USB-C PD transmit candidate ${pdStatus}. A write or the register selector sent before a read can produce this code.`
        : `USB-C PD receive candidate ${pdStatus}. A read can reach this phase after sending its register selector.`);
      details.push('The PD buffer can suppress repeated identical statuses even after a drain. One record cannot tell you how many attempts failed.',
        `In replay, reads of ${pdIdentity.readRegisters.join(', ')} could each produce this access report without another PD event. The code does not identify the register.`);
    }
  }
  const probeStatus = probeAccess[code];
  if (probeStatus) {
    const phase = code === 'C0920303' ? 'transmitting the register selector' : 'receiving the reply';
    details.push(`SBU/AUX probe candidate · ${probeStatus} while ${phase} for register 0x0B in EMC ${mux.probeAccessVersions.join(', ')}.`,
      'Later reviewed versions suppress these access reports during detection.');
  }
  const ccStatus = (usbUpdate.setup.examples as Record<string,string>)[code];
  if (ccStatus) {
    const repeat = usbUpdate.setup.repeat;
    details.push(`One possible source is CC setup after a successful probe at PSQ ${cc.probeStep}. In replay, FIFO status 0x${ccStatus} produced this code while sending either the register or its value.`,
      ...usbUpdate.setup.profiles.map(p => `${p.name} · 7-bit address ${p.address7bit} · ${p.writes.map(([reg,value]) => 'register 0x'+reg+' ← 0x'+value).join(' then ')}`),
      'Re-entering setup reused the selected driver. The saved code cannot identify the driver, register or failed byte.',
      `A host request can also fail while changing the advertised USB-C current. Unlike a setup failure, this left the driver initialized. The code omits the requested level.`,
      `In one FUSB303B replay, ${repeat.hardwarePrints} failed writes produced ${repeat.saved.length} saved records (${repeat.saved.join(', ')}). Consecutive identical statuses were suppressed even across different registers.`);
  }
  const readStatus = (ccQuery.examples as Record<string,string>)[code];
  if (readStatus) {
    const phase = code.slice(4,6) === '03' ? 'sending the register selector' : 'receiving the status byte';
    details.push(`CC status query · 0x${readStatus} while ${phase} for ${ccRegisters}.`,
      `This can occur even if the host wait succeeds. A separate ${ccQuery.code} cannot confirm which request ran or which chip is fitted.`);
  }
  if (code === cc.openCode) {
    details.push(`CC controller open candidate · PSQ ${cc.openStep}. Bit 1 at 0x5F029078 staying clear for 100 polls can queue ${cc.pendingExample}.`,
      `A pending timeout can survive close at ${cc.closeStep}. Reopening can report it immediately, even when the controller is ready. This code does not establish a failed driver probe.`);
  }
  const statusAddress = usbOpen[code];
  if (statusAddress) {
    details.push(`USB-C open candidate. If bit 1 at ${statusAddress} stays clear for 100 polls, a first open can queue 0x83000003.`,
      'A successful open can also report an earlier queued status.');
    if (code === catalog.accessStatus.pdPads.timeout) {
      const pads = catalog.accessStatus.pdPads;
      details.push(
        `PSQ ${pads.openSteps[0]} sets A57 and D16/D17 before ${pads.openSteps[1]} can submit PD request 7. In replay the normal-operation worker returned A0080001 without opening controller 1. Four other states could report this timeout.`,
        `From reviewed EMC ${pads.guardedVersions[0]}, a PD failure count of three or more can skip both open and close. Four requests in the error state produced three timeouts and only one indexed reply in replay.`);
    } else {
      details.push('SBU/AUX (C092) opens before USB/DP (C091) in the paired path. They share an open counter and have separate status buffers.');
      details.push('EMC 1.2.3 and 1.6.0 can report C0920002 then C0910002 if both opens time out. Later reviewed versions stop after the first timeout.');
      if (code === 'C0910002') details.push('With the controller already open, USB/DP can report this code without polling again.');
    }
  }
  const hardware = catalog.accessStatus.usbHardwarePrint;
  const usbAccess = Object.hasOwn(hardware.classes,code.slice(0,4));
  if (usbAccess) details.push(
    'A USB-C HW line prints the adapter result before queued statuses are read. One line can accompany zero, one or several saved words.',
    'To check the operation, paste the complete HW line into Error Codes.');
  const sourceBase = [entry.source, usbAccess && hardware.source, readStatus && ccQuery.source].filter(Boolean).join(' · ');
  const source = ccStatus ? `${sourceBase} · ${usbUpdate.setup.source} · ${ccCurrent.source}` :
    probeStatus ? `${sourceBase} · ${mux.source}` :
    pdIdentity.readReports.includes(code) ? `${sourceBase} · ${pdIdentity.source}` : sourceBase;
  if (!exact) return {...entry, code, source, parameterDetails: details};
  return {
    ...entry, ...exact, mask: undefined,
    parameterDetails: details,
    source: `${exact.source} · ${source}`,
    evidence: `${exact.evidence} ${entry.evidence}`,
  };
}

function pdInterruptBits(raw: number): string {
  if (!raw) return 'No low interrupt bits are set in this register 0x00 interpretation.';
  const checks = pd.flags.bits.flatMap((route, bit) => {
    if (!(raw & (1 << bit))) return [];
    if (!route) return [`bit ${bit} unresolved`];
    const name = bit === 2 ? 'sink vendor and product IDs' :
      (bit === 8 || bit === 9) ? `${route.label}, sent then received` :
      route.label ?? (bit === 4 ? 'startup status' : 'register check');
    return [`bit ${bit} ${name} (${route.reads.join(' then ')})`];
  });
  return `If this is a register 0x00 snapshot, possible checks include ${checks.join(', ')}. The bits do not confirm which checks ran.`;
}

const pdIdentity = pd.identity;
const [samsung, richtek] = pdIdentity.parts;
const pdExtras = pdIdentity.extras;
const modeChecks: Record<string, (typeof pd.modes.routes)['808C4290']> = pd.modes.routes;
const [modeWait, updateWait] = pd.modes.timers;
const modeCodes = new Set([...Object.keys(modeChecks), pd.modes.legacyCode, pd.modes.attempt.code,
  modeWait.code, updateWait.code, '808CFF90']);

function pdEventDetails(code: string): string[] {
  const {event, versions, status5C} = pdEvents[code];
  const details = [
    `USB-C power delivery · event ${event} · logger instance 0x90 (C090)`,
    versions.length === 1 ? `Mapped only in EMC ${versions[0]} among reviewed builds.`
      : `Mapped in ${versions.length} reviewed EMC versions from ${versions[0]} to ${versions.at(-1)}.`,
  ];
  if (code === pd.timeout.code) {
    const [first, second] = pd.timeout.timerTicks;
    details.push(`PD controller startup timeout candidate · ${pd.timeout.state}. After ${first} ticks, successful setup starts a ${second}-tick wait. Expiry in this state can trigger ERROR.`);
  } else if (code === usbUpdate.mismatch) {
    details.push('PD package candidate · accepted metadata byte 3 differs from the controller type. Other callers can report the same event.',
      `The two controller descriptors use type 1 for ${samsung.name} and type 2 for ${richtek.name}.`);
  } else if (code === pd.waitPath.code) {
    const {mode, requests, delayTicks, register, command, initial68Minimum, mask, waitTicks, osResult} = pd.waitPath;
    details.push(
      `Possible PD event wait failure · request ${requests[1]} can trigger a ${waitTicks}-tick wait on event mask ${mask}. OS result ${osResult} produces this report.`,
      `Request ${pd.waitPath.otherRequest} can trigger the same wait. In replay, request ${pd.waitPath.exitRequest} returned success before the wait failed on leaving normal operation. A previous error takes priority.`,
      `In mode ${mode}, request ${requests[0]} can start a ${delayTicks.toLocaleString('en-US')}-tick timer. After expiry, a successful write of ${command} to register ${register} enables the later check.`,
      `The initial register 0x68 word must be at least ${initial68Minimum[0]} for ${samsung.name} or ${initial68Minimum[1]} for ${richtek.name} on this path. The code alone cannot identify the caller or a faulty part.`,
      `All ${pd.waitPath.zeroSamples} comparison images had 00 at NVS ${pd.waitPath.selector}. The reviewed power callbacks use 00–FE for requests 10 and 11, and FF for request 2. The stored code cannot confirm the setting used at runtime.`);
  } else if (code === pdIdentity.unknownPair) {
    details.push('Possible unrecognized PD controller · at startup with target mode 2 and register 0x51 low nibble 0, the vendor and product pair did not match either descriptor.',
      ...pdIdentity.parts.map(part => `${part.name} · controller vendor ${part.vendor} at 0x60, product ${part.product} at 0x62.`),
      'EMC 1.2.3 reads each word once. From reviewed EMC 1.6.0, three zero or FFFF replies on one ID can instead report 808C3A90.',
      `${pdIdentity.boards.join(' and ')} schematics show ${samsung.name} at ${pdIdentity.component}. This code cannot establish which controller is fitted.`);
  } else if (code === pdIdentity.integrityError) {
    details.push('PD firmware integrity check · bit 0 of register 0x6C is set and the package-valid flag is clear. A valid package can take the update path instead.',
      'EMC 1.2.3 checks bit 0 directly. From reviewed EMC 1.6.0, the reader accepts only 0 or 1. The code cannot establish why the bit was set.');
  } else if (status5C) {
    details.push(`Startup, normal operation or PD update · register 0x51 low nibble 5, then register 0x5C word ${status5C} (little-endian). The hardware meaning remains unverified.`);
    details.push(`A successful retry can produce this report after ${pd.detail.errors.join(' or ')} and ${pd.detail.recovery}. The code alone cannot establish a retry.`);
  } else if (code === pd.detail.default) {
    details.push('Register 0x51 low nibble 5 can lead to an unmatched 0x5C word. A failed read leaving zero can give the same result.',
      `The worker translates the buffer even after a read failure. Two failed attempts at the selector or receive phase produced ${pd.detail.errors[0]} or ${pd.detail.errors[1]} respectively in replay. Nearby records may be unrelated.`);
  } else if (code === '808C3290' || code === '808C4090' || code === '808C4190') {
    const range = code === '808C4090' ? '1–4' : code === '808C4190' ? '6–F' : '1–4 or 6–F';
    details.push(`Startup candidate · register 0x51 low nibble ${range}.`,
      code === '808C3290' ? 'EMC 1.2.3 reads once.' :
        'A full byte above 0x05 can trigger up to three reads. The final byte supplies the nibble.');
    if (code === pd.modes.legacyCode) {
      details.push('Normal operation can also report a mode mismatch. During PD update, any low nibble except 4 or 5 can trigger this code.');
    }
  } else if (modeChecks[code]) {
    details.push(...modeChecks[code].map(route => {
      const state = route.state === 4 ? 'Normal operation' : 'PD update';
      const current = route.current === '2' ? ', current mode 2' : route.current === 'other' ? ', current mode other than 2' : '';
      const condition = route.pending ? 'pending change' + current : 'no pending change';
      return `${state} · ${condition} · register ${pd.modes.register} low nibble ${route.nibbles}.`;
    }));
    details.push('These paths require a mode mismatch. The code cannot identify a failed part.');
    if (code === '808C4D90') details.push('Nibble 4 matches settled mode 6. Its mismatch path requires a different current mode, seen only in simulation.');
  } else if (code === modeWait.code) {
    details.push(`Possible mode timeout in normal operation or during PD update. A successful request for mode 6 starts a ${modeWait.ticks}-tick wait during update. Other paths can produce this code.`);
  } else if (code === pd.modes.attempt.code) {
    details.push(`PD update candidate · the attempt counter exceeds ${pd.modes.attempt.limit} after the increment check. The code does not contain the count.`);
  } else if (code === updateWait.code) {
    details.push(`PD update candidate · after mode 6 is accepted and two service calls succeed, a ${updateWait.ticks}-tick timer can expire.`);
  } else if (code === pd.deadline.code) {
    const {delays, current, selector, interruptBit, register52, register89Keep, rows, write} = pd.deadline;
    details.push(
      `Possible PD negotiation timeout · in normal operation, enabled bit ${interruptBit} of register 0x00 can start a ${delays[0]}-tick delay. An 11-byte write on controller ${write.controller} must succeed to start the ${delays[1]}-tick timer. Expiry can report this code.`,
      `This path requires selector ${selector}, mode ${current}, no pending change, bits 7–6 of 0x58 equal to 1 and a 0x52 reply of ${register52.join(' or ')}.`,
      `The initial table accepts sink vendor ID ${rows[0].first} at 0x54 paired with product ID ${rows[0].low} at 0x56. The table can change. The code cannot identify the device.`,
      `A successful retry can leave the same OK trace as first-attempt success. Replay also recorded ${write.retryReports.join(' then ')} on retry.`,
      'At expiry, the timer can win even after the worker acknowledges bit 11. In replay the worker skipped the 0x89 read.',
      `Once the second timer starts, accepted 0x89 replies outside ${hex(register89Keep[0],2)}–${hex(register89Keep[register89Keep.length-1],2)} cancel it. Value ${pd.flags.value} cancels the timer and reports ${pd.flags.code}.`,
    );
  } else if (code === pd.flags.code) {
    const {controller, tx, rx, recovery} = pd.flags.retry;
    const order = pd.flags.precedence;
    const device = pd.flags.deviceProducer;
    const vdm = pd.flags.deviceVdm;
    const builder = pd.flags.deviceBuilder;
    details.push(`In normal operation, bit 11 of register 0x00 must be enabled in 0x40 for this path. A reply of ${pd.flags.value} from register ${pd.flags.register} can then trigger this event.`,
      'The physical meaning of the reply remains unknown.',
      `With bits 4 and 11 enabled and pending, the worker checks 0x51 first. In replay with mode ${order.currentMode}, no pending change and no timer, only low nibble ${order.passNibble} reached 0x89. Nibble 1 produced ${order.mismatchExample} and skipped the read.`,
      `In offline replay, one read on I²C controller ${controller} produced ${tx} (selector) or ${rx} (receive), then ${recovery} on retry. The successful ${pd.flags.value} reply triggered this separate event. Nearby records alone cannot link the two.`,
      `This reply can also cancel the active ${pd.deadline.delays[1]}-tick timer associated with ${pd.deadline.code}. The timer need not be running for this report.`,
      `Device-side lead: retained Samsung USB-PDC ${device.version} forms 0x12 at RAM ${device.byteAddress} when a request's low 3-bit additional-word count is ${device.invalidLow3} or its little-endian request word has bit ${device.requestWordBit} set, provided the status's upper bits are zero. ${device.deviceCases} original-code prefix fixtures and ${device.bridgeCases} synthetic bridge cases support this conditional route in EMC ${device.emcVersions.join('/')}. The installed image, command name and physical fault meaning remain unknown.`,
      `${vdm.completionCases} complete rejecting-callback fixtures retained 0x12 and event bit 11. ${vdm.bufferCases} other fixtures built a private buffer with a ${vdm.headerSlotBytes}-byte header slot, type ${vdm.typeValue}, and ${vdm.payloadWords[0]}–${vdm.payloadWords[1]} four-byte payload words. The fields support an unstructured USB-PD Vendor Defined Message interpretation (${vdm.interpretationConfidence}); first-VDO bit ${vdm.firstVdoTypeBit} is rejected when set. These count/flag fields belong to the device request. The Sony API name, other requesters, later scheduling and wire serialization remain unverified.`,
      `One retained EMC producer is the ${builder.producerState} ${builder.producer} before ${pd.deadline.code}. Its builder rejects counts above ${builder.maximumAdditionalWords} locally (${builder.invalidStatus}) and masks the custom input with ${builder.customMask}, clearing first-word bit 15. ${builder.builderCases} builder cases and ${builder.bridgeCases} synthetic recorded-packet bridges show that valid output passes the two traced device validation checks. Other D1 producers and later device events remain open.`);
  } else if (code === pd.flags.fallback) {
    details.push(`The event table contains this code. The register ${pd.flags.register} reader rejects every byte that would select this fallback. Its original trigger remains unknown.`,
      `In replay, 0xA00A8000 as register 0x5C data produced ${pd.flags.precedence.detailFallback}. Only a simulated return status produced this event.`,
      `In reviewed EMC 1.26.0, the ${pd.flags.retry.callerContext} sends selector 0x02 with byte 0x09. A nonzero transfer status can be saved as the event input. The wrapper would forward 0xA00A8000 if a backend supplied it; no natural backend source has been identified.`,
      'When both transfer attempts failed in offline replay, the worker returned an access error without this event. The code alone cannot identify a failed device.');
  } else if (code === pd.replyCheck.code) {
    const ranges = pd.replyCheck.reads.map(r => `${r.register} above ${r.maximum}`);
    details.push('In normal operation, three successful reads of the same register can each return an out-of-range value.',
      `Possible register values · ${ranges.join(', ')}. The code cannot identify the register or prove a bus fault.`);
    const checks = pd.flags.checks;
    const allowed = checks['0x89'].map(([a,b]) => `${hex(a,2)}–${hex(b,2)}`).join(', ');
    details.push(`Other checks reject values above ${hex(checks['0x50'][0][1],2)} in 0x50, ${hex(checks['0x52'][0][1],2)} in 0x52 or ${hex(checks['0x5A'][0][1],4)} in 0x5A.`,
      `Register 0x58 requires a zero high byte and bits 4–3 below 3. Register 0x89 accepts ${allowed}.`,
      'Controller ID registers 0x60 and 0x62 reject 0000 and FFFF. The integrity check at 0x6C rejects values above 1.',
      `Firmware version 0x68 requires a high byte of ${hex(samsung.versionByte,2)} for ${samsung.name} or ${hex(richtek.versionByte,2)} for ${richtek.name}. The low 24 bits must be 1–${hex(pdIdentity.version.lowMaximum,6)}.`,
      `During PD update, ${richtek.name} (type 2) also checks command status ${pdIdentity.command.register} for values above ${pdIdentity.command.maximum}. This limit does not apply to type 1.`);
    if (pdSnapshot) details.push(`Also verified during the full-selector-000C USB-C state query in EMC ${pdSnapshot.versions.join(' and ')}: invalid responses from ${pdSnapshot.validationRegisters.map(r => '0x'+r).join(', ')} after ${pdSnapshot.maximumValidationReads} reads can reach this channel-1 report when reporting is enabled.`,
      'Those modeled register transfers succeeded. The code omits the register, request and electrical cause; other documented producer paths remain possible.');
  } else if (code === pd.pendingCheck.code) {
    const line = pd.pendingCheck;
    details.push(`One trigger is a USB-C interrupt that stays low at both checks when the counter is already at least ${line.limit}. Below that limit the worker schedules another check after ${line.retryTicks} ticks.`,
      `${line.boards.join(' and ')} · ${line.signal} connects ${line.controller} ${line.ball} (GPIO A57) to ${line.endpoint} pin ${line.pin} (${line.input}). The code cannot prove a failed component or elapsed time.`);
    details.push('In reviewed builds from 1.10.2, a two-byte read at register 0x00 can add a separate fault code ending in E or F after any subtype record.');
  } else {
    details.push('The original trigger remains unverified.');
  }
  if (pd.detail.excluded.includes(code)) {
    details.push(`The register 0x5C mapper cannot produce this event. It has ${pd.detail.mapped} exact matches and sends all other values to ${pd.detail.default}.`);
  }
  details.push('The PD logger remembers the event before submission. A repeat can print [DUP] and skip a new report even if the previous send failed.');
  if (code === pd.pendingCheck.code) details.push(
    'A repeat can also suppress changed register 0x00 data. A single saved record cannot count the occurrences.');
  return details;
}

function usbUpdateDetails(code: string): string[] {
  if (code === cc.code) return [
    `USB-C CC controller · event ${cc.event} · logger instance 0x93 (C093)`,
    `PSQ ${cc.probeStep} can report this when both reads fail in ${cc.versions.length} reviewed EMC versions from ${cc.versions[0]} to ${cc.versions.at(-1)}.`,
    ...cc.probes.map(p => `${p.name} · 7-bit address ${p.address7bit} · register ${p.register}`),
    'The probe suppresses individual access reports. The fitted controller and cause remain unknown.',
    `After a successful probe, setup writes can separately report ${Object.keys(usbUpdate.setup.examples).join(' or ')}.`,
  ];
  const meanings: Record<string, string> = {
    [packageReads.code]: 'A serial-flash read failed during package setup or while reading image data.',
    '808CC100': 'The package selector was neither 0x00 nor 0x80.',
    '808CC300': 'The metadata marker was 0xFF or the controller type at byte 3 was outside 1 and 2.',
    '808CC400': 'The image length exceeded the directory-dependent limit or was not divisible by four.',
  };
  return [
    `USB-C PD package · event ${packageEvents[code]} · logger instance 0x00`,
    `FIRMWARE_UPDATE · ${meanings[code]}`,
    ...(code === packageReads.code ? [
      `The reader can return ${packageReads.raw} if locking fails before transfer or unlocking fails after all bytes arrive.`,
      `Each of ${packageReads.waits.count} controller waits retried ${packageReads.waits.samples} times in separate simulations. The delay alone produced no report. A later unlock failure produced this code.`,
      `The code cannot distinguish the selector, header, directory, metadata or an image chunk of up to ${packageReads.maximumChunk} bytes.`,
      `In replay, a successful status read from PD register ${packageReads.register} preceded the failed image read. The code omits the register.`,
    ] : []),
    'Mapped in all 11 reviewed EMC versions. This does not identify a failed component.',
  ];
}

function sonicsEntry(family: ParameterFamily, code: string, exact?: CodeEntry): CodeEntry {
  // Fixed empty scans bypass both the source ID and the packed status.
  if (exact && (code === 'B0FFFFFF' || code === 'B0FFFFFE')) return exact;
  const key = code.slice(2, 4);
  const payload = Number.parseInt(code.slice(4), 16);
  const source = sonicsSources.get(key);
  const base = {code, mask: exact ? undefined : family.mask, scope: emcScope,
    source: family.source, publicCode: exact?.publicCode ?? ''};
  const outside = (reason: string): CodeEntry => ({
    ...base, confidence: 'Unknown(raw)', label: 'B-family report outside the verified layout',
    evidence: 'The registry accepts this value. No matching interconnect producer has been verified.',
    parameterDetails: [reason],
  });
  if (!code.startsWith('B0')) return outside('Noncanonical bits 27–24 set in the B-family value');
  if (payload & 0x800) return outside('Unassigned packed-status bit 11 set');
  if (!source) return outside(`No active source 0x${key} in the 11 reviewed versions`);
  if (!(payload & (source.mode ? 0x100 : 0x700))) {
    return outside(`Source 0x${key} requires status word 1 ${source.mode ? 'bit 8' : 'bit 28, 16 or 8'} to be set`);
  }
  const loss = key === catalog.sonicsLoss.sourceId ? catalog.sonicsLoss : null;
  const rawNibble = (payload >>> 12) & 0xF;
  return {
    ...base, confidence: 'Confirmed', label: family.label, evidence: family.evidence, limitations: family.unknowns,
    source: [family.source, source.contextSource, loss?.source].filter(Boolean).join(' · '),
    parameterDetails: [
      `Source ID: 0x${key}`,
      `Group ${source.group} · status MMIO block ${source.block} · endpoint unmapped`,
      ...(source.context ? [source.context] : []),
      source.group === 2 ? 'Group 2 is checked in both scan modes.' : 'Only the three-group scan checks this source.',
      `Status word 2 bits 11–8: ${hex((payload >>> 12) & 0xF, 1)}`,
      `Status word 1 bits 8–4: ${hex((payload >>> 4) & 0x1F, 2)}`,
      `Status word 1 bit 28 set: ${Boolean(payload & 0x400)} · bit 16 set: ${Boolean(payload & 0x200)}`,
      `Status word 2 bits 27–24: ${hex(payload & 0xF, 1)}`,
      ...(loss ? [
        `The raw byte at status word 2 bits 15–8 has ${loss.rawBytePossibilities} possibilities: ${hex(rawNibble, 2)}, ${hex(0x10 | rawNibble, 2)}, …, ${hex(0xF0 | rawNibble, 2)}. Only its low nibble survives.`,
        `The upper 32 bits of status word 2 are discarded; register offset 0x60 is not read. This nibble is not a verified full agent or device ID (${loss.versionCount} reviewed EMC versions).`,
      ] : []),
      'The scan can report before waiting for another event. This word alone cannot establish a timeout or shutdown.',
    ],
  };
}

function bluetoothCommands(payload: number): string[] {
  const tag = payload >>> 8;
  if (tag < 5 || tag > 7) return [];
  const data = catalog.bluetoothCommands;
  const suffix = hex(payload & 255,2).slice(2);
  const response = tag !== 5 && Object.hasOwn(data.response, suffix);
  const returns: Record<string,number> = tag === 5 ? data.release : response ? data.response : data.output;
  if (!Object.hasOwn(returns,suffix)) return ['This status byte has no verified meaning for this setup step.'];
  const stage = tag === 5 ? 'Device release' : response ? 'Response input' : 'Command output';
  const polls = tag === 5 ? data.releasePollLimit : data.transferPollLimit;
  const result = suffix === 'FD' || suffix === 'DD'
    ? `No completion accepted within ${polls.toLocaleString('en-US')} polls. Elapsed time is unknown.`
    : `Completion check failed. This step accepts ${response ? '01 or 0D' : '01'}. The original completion byte is lost.`;
  const scope = tag === 5
    ? 'Setup checks release after download, before the second discovery. It ignores the later release result.'
    : tag === 6
    ? `Setup can send up to ${data.filterLimit} address filters. It sends a zero address if no entry qualifies. This code cannot identify a paired device.`
    : `Any of ${data.ordinarySlots} other command positions can report this, including clearing filters. The exact command and response number are unknown.`;
  return [`${stage} · Return ${returns[suffix]} · ${result}`,scope];
}

function downloadDetails(payload: number): string[] {
  const {pairs,results,pollLimit} = catalog.bluetoothDownload;
  const code = hex(0x80D00000 + payload,8).slice(2);
  const prior = pairs.filter(p=>p.second===code);
  if (prior.length) {
    const scope = prior[0].only ? ' in EMC '+prior[0].only+' only' : '';
    return [`The download caller can issue this report after ${prior.map(p=>p.first).join(' or ')}${scope}.`,
      'It preserves only the low byte of the earlier result. A second record can describe the same failure.'];
  }
  const match = pairs.find(p=>p.first===code);
  if (!match) return [];
  const scope = `Possible ${match.phase} failure during Bluetooth download.`;
  const result = (payload & 255)===0xFD
    ? `Return ${results.FD} · No completion accepted within ${pollLimit.toLocaleString('en-US')} event polls. Elapsed time is unknown.`
    : `Return ${results.F5} · Completion byte rejected. Output accepts 01 and input accepts 01 or 0D. The byte itself is lost.`;
  return [scope,result,`The caller can follow this with ${match.second}.`];
}

function bluetoothSetup(family: ParameterFamily, payload: number): string[] {
  const setup = family.bluetoothSetup;
  if (!setup || (payload >>> 8) !== parseInt(setup.operation,16)) return [];
  const {F8,FC,FE} = setup.statuses;
  const context = 'Possible USB host initialization result before device discovery in '+setup.versions.length+' reviewed EMC versions.';
  switch (payload & 0xFF) {
    case 0xF8:
      return [context, `Return ${F8.result} · Controller Not Ready stayed set for all ${F8.samples.toLocaleString('en-US')} reads of USBSTS bit ${F8.bit}.`,
        'A clear final sample succeeds. There is no extra read after the last delay.'];
    case 0xFC:
      return [context, `Return ${FC.result} · The maximum port count field (${FC.field}) read zero.`,
        'This describes controller capability. It does not count attached devices.'];
    case 0xFE:
      return [context, `Return ${FE.result} · A ${FE.buffers[0]}-byte or ${FE.buffers[1].toLocaleString('en-US')}-byte buffer allocation failed.`,
        `The code cannot distinguish these requests. Earlier allocation failures can give ${setup.initialFailure}.`];
    default:
      return ['No matching return in the reviewed host setup path. Keep this byte uninterpreted.'];
  }
}

function bluetoothReturn(family: ParameterFamily, payload: number): string[] {
  if ((payload >>> 8) !== family.bluetoothTag) return [];
  const status = payload & 0xFF;
  if (status < 0xF0 || status > 0xFE) {
    return ['Outside the recovered helper range 0xF0–0xFE. The low byte has no verified signed interpretation here.'];
  }
  const initial = family.code === '80D00000';
  const stage = initial ? 'initial package or transition' : 'later package or response';
  const details = [
    `Possible ${stage} helper return ${status - 256} in EMC 1.24.1, 1.24.4, 1.26.0 and 1.28.1.`,
  ];
  if (status === 0xFC || status === 0xFD) {
    const check = status === 0xFC ? 'a section count above 10' : 'a declared length mismatch';
    details.push(`One mode 2 source is ${check} in ${initial ? 'C0030301' : 'C0030300'}. The code alone cannot confirm package damage.`);
  } else if (status === 0xFE) {
    details.push('A lookup returning no entry after mode selection can give this result. Other sources remain possible.');
  }
  return details;
}

function inspectionDetails(value: number) {
  const block = value & 0xFFFF00;
  const flag = Boolean(value & 1);
  const { first, versions } = catalog.inspection;
  const sentinel = block === 0xFFFF00;
  const outside = Boolean(value & 0xFE) || (!sentinel && (block < first || !versions.some(b => block <= b.last)));
  if (outside) {
    return {
      outside,
      details: [value & 0xFE ? `Unexpected low bits: ${hex(value & 0xFE, 2)}`
        : `Address field ${hex(block, 6)} falls outside every reviewed block range.`,
        'No reviewed inspection task constructs this word.'],
    };
  }
  const eligible = versions.filter(b => sentinel ? b.flag : block <= b.last && (!flag || b.flag));
  const details = [
    sentinel ? 'Per-block scan: no failing block located (FFFF00 sentinel)'
      : `First differing 256-byte block · EMC runtime address ${hex(block, 6)}`,
    `EMC 1.10.2 and later reviewed versions · XOR and sum differences each have one set bit: ${flag}`,
  ];
  if (eligible.some(b => !b.flag)) details.push('EMC 1.6.0 leaves bit 0 clear on every block address.');
  if (sentinel) details.push('EMC 1.6.0 uses FFFFFFFE for this scan result.');
  if (eligible.length < versions.length) {
    details.push(`Compatible with ${eligible.length} of ${versions.length} reviewed inspection versions.`);
  }
  if (!sentinel && eligible.every(b => block > b.aggregateEnd)) {
    details.push('This block lies beyond the aggregate sum in every compatible build. It cannot alone explain the scan trigger.');
  }
  return {outside, details};
}

const cause = catalog.pdCause;
const shutdownNote = `The request's pd_cause byte at +${hex(cause.requestByte, 2)} is separate from the reason at +${hex(cause.reasonOffset, 2)}. A later power-off request can overwrite pd_cause with ${cause.policyArguments['04']}.`;

function flashRegisterDetails(family: ParameterFamily, degrees: number): string[] {
  const fields = family.temperatureFields;
  if (!fields) return [];
  const options = [];
  for (const key of ['statusHigh03', 'otherStatus'] as const) {
    const field = fields[key];
    const ranges = temperatureInputs(field, degrees);
    if (!ranges.length) continue;
    const raw = ranges.map(([lo, hi]) => lo === hi ? hex(lo, 3) : `${hex(lo, 3)}–${hex(hi, 3)}`);
    const status = key === 'statusHigh03' ? 'cached high byte 0x03 or fallback' : 'other valid cached high byte';
    options.push(`Low ${field.bits} bits ${raw.join(' or ')} (${status})`);
  }
  return options.length ? ['Possible register 0x918C values if the read succeeded', ...options] : [];
}

function buzzerDetails(selector: number): string[] {
  const {volume, masks, versions, alternate} = catalog.buzzer;
  const scope = `In ${versions} reviewed EMC versions from 1.6.0, a failed host wait can save this header after a valid request or any of 63 rejected selector aliases. It cannot confirm a beep or a fault.`;
  if (selector === 0) return [
    'Possible buzzer pattern request. Full selector 0 uses the low nibble of request byte +0x0C. Values 0–8 choose a pattern. Values 9–F are rejected. The header omits the pattern.',
    scope,
  ];
  if (selector === 1) return [
    `Possible buzzer volume request. Full selector 1 uses bits 6–0 of byte +0x0C as a raw level. Bit 7 requests saving it to NVS ${volume}. The header omits the level and save result.`,
    scope,
  ];
  return [
    selector === 2
      ? 'Possible wake-up beep mask update. Full selector 2 uses the 32-bit word at +0x10. A success reply can follow a failed write.'
      : 'Possible wake-up beep mask query. Full selector 3 echoes the target byte at reply +0x0F and returns the mask at +0x10. A failed read can return zero with a success status.',
    `Request +0x0C equal to 01 selects EAP (${masks[1]}). All other values select SoC (${masks[0]}). The header omits both target and mask.`,
    'The buzzer checks compare the mask with the raw power-up cause for that target. The saved UpCause field can merge or replace bits.',
    `In ${alternate} reviewed versions from 1.20.2, a separate SoC path can request the buzzer when mask bit 16 is set even with a zero cause.`,
    scope,
  ];
}

function parameterDetails(family: ParameterFamily, value: number): string[] {
  const payload = value & 0xFFFF;
  switch (family.decoder) {
    case 'gddr6_bitmap': {
      const bitmap = value & 0xFF;
      const banks = Array.from({length: 8}, (_, bit) => bit).filter(bit => bitmap & (1 << bit));
      return [
        `Bank bitmap: 0x${bitmap.toString(16).padStart(2, '0').toUpperCase()}`,
        `Reported banks: ${banks.length ? banks.map(bit => bit + 1).join(', ') : 'none'}`,
        shutdownNote,
        ...(bitmap === 4 ? [`One EDM-033 snapshot contains ${catalog.pg2Stop.bankRecords} distinct records with this code and Last Seq ${catalog.pg2Stop.step}. The A/B package map is unverified for EDM-033.`] : []),
      ];
    }
    case 'slog_category_count': {
      const category = (payload >>> 12) & 0xF;
      const count = payload & 0xFFF;
      const valid = category < catalog.bootDiagnostics.categoryCount && count >= 1 && count <= catalog.bootDiagnostics.recordsPerWindow;
      const trigger = catalog.bootTrigger;
      const route = trigger.families[family.code === '80880000' ? '8088' : '8089'];
      return [
        `Category index: ${category}${category > 6 ? ' (outside recovered 0–6 table)' : ''}`,
        `SLOG record count: ${count}${count === 0 ? ' (zero; no ordinary emission expected)' : count > 256 ? ' (outside audited retained parser bound)' : ''}`,
        ...(valid ? [
          `Boot record ErrType: ${hex(category << 8, 3)}–${hex((category << 8) | 0xFF, 3)}`,
          `The controller returns four ${catalog.bootReads.blockBytes}-byte blocks. A failed final read can produce ${catalog.bootReads.fallback} without a partial count.`,
          `PSQ ${trigger.step} can trigger the ${route.stage} scan when either wait times out (${trigger.waitResult}). The caller posts flag ${route.flag}.`,
          'The first wait acquires a semaphore before callback setup. The second waits for controller completion. This code cannot tell which wait expired.',
          `On this timeout path, a separate ${catalog.bootShutdown.control} message requests shutdown. The worker saves the summary without recording that request. The summary cannot confirm shutdown.`,
          `In replay, the same summary could show Last Seq 2033 or 217B depending on when it arrived. The power manager used channel ${catalog.powerEvents.channel} and queued the second event only with a nonzero mode byte.`,
          `One scan attempts each nonzero category in ascending order. Channel 1 holds ${catalog.bootDiagnostics.delivery.capacity} words. A rejected summary can leave a gap without triggering ${catalog.bootDiagnostics.fallback}.`,
          'Repeated flags can merge before the worker clears them. With both flags pending, it reads EAP then EFC separately. Counts can overlap.',
          'The separate saved ScCmd slots can contain older command data. They cannot identify the boot records counted here.',
          'The same soft-reset sequence can request either scan. The summary cannot confirm a reset or identify a failed part.',
        ] : []),
      ];
    }
    case 'signed_temperature': {
      const signed = payload & 0x8000 ? payload - 0x10000 : payload;
      const bounds = family.temperatureBounds;
      const mask = family.temperatureEventMask;
      const caution = mask && (payload & mask)
        ? 'With the read disabled, this field can retain event bits from the 80000004 path. A prior power failure is unconfirmed.'
        : 'A disabled read can reuse an earlier value. A fresh measurement is unconfirmed.';
      if (bounds && (signed < bounds[0] || signed > bounds[1])) {
        return [`Signed payload: ${signed} (outside the range in 11 reviewed EMC versions, ${bounds[0]} to ${bounds[1]} °C)`, caution];
      }
      return [
        payload === 0
          ? 'Flash Controller temperature: 0 °C if the read succeeded. A failed helper also emits zero.'
          : `Flash Controller temperature: ${signed} °C`,
        caution,
        ...(!payload ? ['A semaphore timeout or a change to state 1 can produce zero without a controller read.'] : []),
        ...flashRegisterDetails(family, signed),
      ];
    }
    case 'titania_pmic_registers':
      if (!payload) return ['Raw payload 0x0000 · PSQ 0x2186 skips a pair of zero bytes.'];
      return [
        `PMIC register 0x08: 0x${(payload >>> 8).toString(16).padStart(2, '0').toUpperCase()}`,
        `PMIC register 0x09: 0x${(payload & 0xFF).toString(16).padStart(2, '0').toUpperCase()}`,
      ];
    case 'soc_pmic_registers':
      if (!payload) return ['Raw payload 0x0000 · PSQ 0x21D3 skips a pair of zero bytes.'];
      return [
        `PMIC register 0x01: 0x${(payload >>> 8).toString(16).padStart(2, '0').toUpperCase()}`,
        `PMIC register 0x02: 0x${(payload & 0xFF).toString(16).padStart(2, '0').toUpperCase()}`,
      ];
    case 'raw_status': {
      const status = accessDetails(family.code.slice(0, 4), payload);
      if (!status) {
        return [`Access subcode: ${hex(payload, 4)} (no match in the reviewed synchronous or buffered paths)`];
      }
      if (!payload) return status;
      const phase = sbtsiPhase(family, value);
      return [
        ...status,
        ...vrmStatusDetails(family, value),
        ...pmicDetails(family.code.slice(0, 4), payload),
        ...titaniaReadDetails(value),
        ...profileDetails(family.code.slice(0, 4), payload),
        ...expanderDetails(family, payload),
        ...mainSocDetails(family, payload),
        ...sbtsiExpiry(family, hex(value >>> 0, 8).slice(2)),
        ...(phase ? [
          `EMC 1.26.0 and 1.28.1 SB-TSI transfer candidate: ${phase} phase. The code does not identify the request.`,
          'The controller open and close methods cannot directly return this reason. A reset callback can report an earlier queued status.',
        ] : []),
      ];
    }
    case 'class_result': {
      const subcode = hex(payload, 4);
      const match = family.synchronousResults.find(row => row.subcode === subcode);
      const details = [`Flash Controller access subcode: ${subcode}`];
      if (!payload) {
        return [...details, 'An unmapped synchronous status can produce zero. The UART code omits the original status.', ...historyDetails('C010')];
      }
      if (!match) {
        return [...details, 'No reachable synchronous result-table mapping in the 13 retained images.',
          ...(payload === 0x0206 ? ['The earlier 0xBF0000FF row selects 0x0306 and shadows 0x0206.'] : [])];
      }
      details.push(`Synchronous result-table candidate: raw status ${match.rawStatus} (13 retained images)`);
      if (match.operation) {
        details.push(`Register ${match.operation} candidate in 11 reviewed EMC versions · transport status ${match.transportStatus}`);
        if (match.phase) {
          const step = match.phase === 'receive' ? 'Receive read reply'
            : match.operation === 'read' ? 'Transmit read header' : 'Transmit write header or data';
          details.push(`${step} · high bits ${match.waitedFlags}`,
            'Event group 0x27 in EMC 1.2.3, 1.6.0, 1.10.2 and 1.10.3. Group 0x28 in the seven reviewed versions from 1.12.1.');
        } else if (match.transportStatus === '0x85000002') {
          details.push('A buffer address mismatch can return this transport status. The normal register paths supply the expected addresses.');
        } else if (match.transportStatus === '0x85000003') {
          details.push('The transfer accepts 1–1,024 bytes. Lengths of 0 and 1,025 bytes reproduced this report offline.');
        }
      } else if (payload === 0x0306) {
        details.push('Shared read/write fallback. A failed event wait is one possible cause.');
      }
      if (match.bootCheck) details.push('During the boot-SLOG check, this report can precede 80870003. Stored order is unverified.');
      if (catalog.bootReads.reports.includes(hex(value, 8).slice(2))) {
        details.push(`A later pointer or data read can produce this report before ${catalog.bootReads.fallback}. The register is unknown.`);
      }
      if (match.temperatureRead) details.push('A failed controller temperature read can also produce this report before 808A0000.');
      if (match.fw1Read) details.push('A failed FW1 read at 0x2400 can submit this report before 808B00FF. With both 808A0000 and 808B00FF present, this code cannot tell which read failed.');
      if (match.resetWrite) details.push('Another candidate is a PSQ 0x2032 reset write in the nine reviewed versions from 1.10.2.');
      return details;
    }
    case 'fw1_watchdog_nibbles': {
      const order = catalog.errlogLayout.factoryRecords.fw1Order;
      return [
        ...(payload === 0xFF ? [
          '0xFF can mean a failed read or two valid F nibbles.',
          'A semaphore timeout or a change to state 1 can also produce FF before any controller transfer.',
          `In ${order.matched} of ${order.total} distinct factory records, an 8083 report appeared 4 or 5 RTC seconds earlier. In replay the Sonics loop exits after handling the reason. An idle timeout alone produces no FW1 report. The gap remains unexplained.`,
        ] : []),
        `FW1 record word-3 bits 0–3: ${hex((payload >>> 4) & 0xF, 1)}`,
        `FW1 record word-3 bits 8–11: ${hex(payload & 0xF, 1)}`,
        ...(payload & 0xFF00 ? [`Other payload bits: ${hex(payload & 0xFF00, 4)} (outside the recovered packing)`] : []),
      ];
    }
    case 'thermal_event': {
      const source = payload <= 3 ? payload === 0 ? 'Main SoC' : `Local sensor ${payload}`
        : payload === 0x11 ? 'Extra 1' : payload === 0x12 ? 'Extra 2' : 'unmapped';
      if (family.code === '80950000' && source === 'unmapped') {
        return [`Raw thermal payload ${hex(payload, 4)} is outside the traced EMC 1.28.1 source list`];
      }
      const input = family.thermalInputDetails.find(row => row.sourceId === hex(payload, 2));
      const details = [`Thermal source ID: ${hex(payload, 4)} (${source})`];
      if (input) details.push(input.coverage);
      const backup = catalog.backupInputs;
      if (family.code === '808D0000' && backup.slots.includes(payload)) {
        details.push(
          `Patched backup only (internal 1.0.4, slot 0.15.2) · Source ${hex(payload, 2)} starts with a critical limit of ${backup.critical[payload]} °C. One qualifying sample triggered the report in replay. The active limit on this console is unknown.`,
        );
        if (payload === 1 || payload === 3) {
          details.push('In the backup’s cache profile, one Local 1 sample produced both 808D0001 and 808D0003. A cached high value could produce 808D0003 alone after a failed refresh.');
        }
      }
      if (payload === 3) {
        details.push(
          'Local 3 has three possible inputs. The code omits the active profile and the temperature.',
          'Profile 1 can repeat a held software value. Profile 2 reads the last successful Local 1 sample, even after a failed refresh.',
        );
      }
      if (payload === 0x12) {
        const { reports, settings, enabled, sampleCount, persistence } = catalog.extra2Read;
        const limit = family.code === '808D0000' ? 'critical' : 'alert';
        const versions = limit === 'critical' ? '1.26.0 and 1.28.1' : '1.28.1';
        const counts = settings.map(row => `${row[limit]} °C in ${row.count} images`).join(' and ');
        details.push(
          `Saved ${limit} limits · ${counts}. EMC ${versions} projections enabled this input in ${enabled} of ${sampleCount} NOR images.`,
          `Both settings require ${persistence} qualifying evaluations. The code identifies the source and omits the measured temperature.`,
          `A failed poll can log ${reports.transmit} or ${reports.receive}. After a successful retry (${reports.recovered}), the sample can still trigger this report. Nearby records cannot prove a shared poll.`,
        );
      }
      if (payload === 0) {
        if (family.code === '808D0000') {
          const timing = catalog.errlogLayout.temperatures.timing;
          details.push(`In ${timing.averagingVersions} reviewed EMC versions, one simulated failed poll recorded ${timing.accessCelsius} °C with the access error and ${timing.criticalCelsius} °C with this code after sample reuse. No such pair appeared within one second in the reviewed factory or NOR logs.`);
          details.push('Sony Diag truncates the recorded temperature to hundredths. EMC Log Viewer rounds it. Paste a Diag row to see which raw words fit the display.');
        }
        details.push('A failed SB-TSI read can reuse an earlier high sample. The same poll can report C0020303 or C0020203. Adjacent records alone cannot establish this.');
      }
      return details;
    }
    case 'bd_state_early':
    case 'bd_state_bits': {
      const active = Array.from({length: 7}, (_, bit) => bit).filter(bit => payload & (1 << bit));
      const early = family.decoder === 'bd_state_early';
      const other = payload & ~(early ? 0x117F : 0x11FF);
      const edge = family.bdEdge;
      const disc = catalog.errlogLayout.upCause.discLoaded;
      const validSnapshot = !other && (early || (payload & 0x1080) !== 0x1080);
      const up = Boolean(payload & 0x1000);
      return [
        `Snapshot byte positions equal to 1: ${active.length ? active.join(', ') : 'none'}`,
        ...(family.driveChuck && validSnapshot ? [
          `Bit ${family.driveChuck.snapshotBit} · ${family.driveChuck.signal} snapshot ${payload & (1 << family.driveChuck.snapshotBit) ? '1' : '0'}. This sample can be cached. The filtered chuck state uses ${family.driveChuck.samples} stable samples and can differ from this bit.`,
        ] : []),
        ...(validSnapshot ? [
          `Disc switches · ${disc.switches.map(bit => `bit ${bit} = ${(payload >>> bit) & 1}`).join(', ')}. Firmware checks transitions over ${disc.samples} stable samples and the prior chuck state. These levels alone cannot distinguish ${disc.labels.join(' from ')}.`,
        ] : []),
        ...(early ? [
          `Second detector at packing: ${payload & 0x100 ? 'configured' : 'disabled'}`,
          `State selector: ${up ? 4 : 3}`,
          ...(!other ? [
            `${family.bdDetectEvents[up ? 1 : 0]} · ${up ? 'First enabled input went high' : 'All enabled inputs became low'} after 6 stable samples in replay.`,
            'The snapshot can be read later. It cannot identify which drive input changed.',
          ] : []),
        ] : [
          `Caller flag: ${Boolean(payload & 0x80)} · Second detector at packing: ${payload & 0x100 ? 'enabled' : 'disabled'}`,
          ...(edge && !other && (payload & 0x1080) !== 0x1080 ? [
            `Bit ${edge.managerBit} reflects the drive manager. It reads E5 (${edge.offset}) separately from GPIO setup at PSQ ${edge.step}.`,
            payload & 0x100
              ? 'An earlier setup read can fail even with this bit set. The physical detector remains unverified.'
              : 'A failed manager read or FF can clear this bit even after successful GPIO setup.',
          ] : []),
          ...(payload & 0x80
            ? payload & 0x1000
              ? ['Flag with Up direction falls outside the traced mismatch path.']
              : ['Drive detect mismatch. Bytes 0 and 1 differed before the snapshot was read again.',
                 ...(!(payload & 0x100) ? ['The comparison required a second input, absent at packing.'] : [])]
            : [`Drive event candidates: ${(payload & 0x1000 ? [0, 2] : [1, 3])
                .map(i => `${family.bdDetectEvents[i]} (${hex(0x20 + i, 2)})`).join(' or ')}`]),
          ...(edge && !(payload & 0x80) && !other ? [
            `Sampled GPIO ${(up ? edge.up : edge.down).join(' → ')} after ${edge.consecutiveSamples} consecutive samples at the new level.`,
            'The later snapshot can change before packing. It cannot identify which detector triggered the event.',
            ...(!(payload & 0x100) ? ['With detector 2 disabled throughout, only detector 1 can trigger. Bit 1 can still be set.'] : []),
          ] : []),
        ]),
        ...(other ? [`Other payload bits: ${hex(other, 4)} (unassigned)`] : []),
      ];
    }
    case 'usb_bt_operation': {
      const operation = (payload >>> 8) & 0xFF;
      if (operation === family.bluetoothTag) {
        return [`Control tag 0x0C · status byte ${hex(payload & 0xFF, 2)}`, ...bluetoothReturn(family, payload)];
      }
      if (operation === 0) {
        const details = [`Preserved low word: ${hex(payload, 4)}`];
        if (payload === 5) {
          details.push('Both translators skip raw 81E00005. Other inputs can preserve 0005 through the setup mask.');
        } else if (payload === 1 || payload === 2) {
          details.push(`Control can preserve this input. Setup translates raw 81E0${hex(payload, 4).slice(2)} to ${payload === 1 ? '80C00133' : '80C00134'}.`);
        } else if (payload === 6) {
          details.push('EMC 1.2.3 can preserve raw 81E00006 here. Later reviewed versions translate it to 80C0013A.');
        }
        return details;
      }
      const download = downloadDetails(payload);
      if (operation === 0xFF && download.length) {
        return [`Preserved low word: ${hex(payload,4)} · FF can come from a negative return before an operation tag is added.`, ...download];
      }
      const names: Record<number, string> = {
        1: 'Bulk Out', 2: 'Bulk In', 3: 'Setup lifecycle', 4: 'Download Firmware',
        5: 'Device release', 6: 'Bluetooth address filter', 7: 'Other Bluetooth setup command',
      };
      return [`Operation ${hex(operation, 2)}: ${names[operation] ?? 'unmapped'}`, `Underlying status byte: ${hex(payload & 0xFF, 2)}`,
        ...bluetoothSetup(family, payload), ...download, ...bluetoothCommands(payload)];
    }
    case 'watchdog_half_low':
    case 'watchdog_half_high': {
      const slot = (value >>> 20) & 0xF;
      const extra = (value >>> 16) & 0xF;
      if (extra || (slot > 6 && slot < 14)) {
        return [`Tag ${hex(slot, 1)} with next nibble ${hex(extra, 1)} falls outside the reviewed startup format.`,
                `Raw halfword ${hex(payload, 4)}`];
      }
      const name = slot <= 6 ? 'data for a matched program counter range'
        : slot === 0xE ? 'firmware-dependent startup summary' : 'unmatched captured PC';
      const details = [
        `Capture tag ${hex(slot, 1)}: ${name}`,
        `Captured ${family.decoder === 'watchdog_half_low' ? 'low' : 'high'} 16 bits: ${hex(payload, 4)}`,
      ];
      if (slot <= 6) details.push(...exceptionHalfDetails(slot, family.decoder === 'watchdog_half_high' ? payload : undefined));
      if (slot === 0xE) {
        details.push(`Early firmware shifts task IDs into one register. Later firmware selects up to four six-bit IDs from a ${catalog.taskHistory.window}-entry window. Zero can represent an empty entry.`);
        details.push(...taskHistoryDetails(payload, false));
        if (payload & 0xC0C0) details.push('A byte above 0x3F rules out the six-bit packing for this half.');
      }
      return details;
    }
    case 'firmware_version_identity': {
      const suffix = (value >>> 20) & 0xF;
      const flavor = (value >>> 16) & 0xF;
      const version = startupVersions.get(value.toString(16).toUpperCase());
      return [
        `Revision: r${payload}`,
        ...(version ? [`Matches retained EMC ${version} · other builds may share this revision`] : []),
        `Firmware flavor: ${flavor === 1 ? 'I' : flavor === 2 ? 'E' : flavor === 0 ? 'other' : 'unmapped'} (${hex(flavor, 1)})`,
        `Revision suffix: ${suffix === 1 ? 'blank' : suffix === 2 ? 'M' : 'unmapped'} (${hex(suffix, 1)})`,
      ];
    }
    case 'firmware_integrity':
      return inspectionDetails(value).details;
    case 'vrm_factor': {
      const factor = catalog.accessStatus.i2cTrace.factor;
      const path = factor.paths.find(p => family.code.startsWith(p.prefix))!;
      return [
        `XDPE10281 selector ${family.code === '80050000' ? '0x0061' : '0x0060'}, factor index 3: ${hex(payload, 4)}`,
        ...(payload === 0 ? ['Zero payload can also mean no valid factor-3 sample was obtained',
          'A disabled read, a failed configuration read at 0134 or a failed transfer can leave zero.']
          : ['On the PSQ path, a failure at index 4, 5 or 6 preserves the factor already read at index 3.']),
        `Possible paths · PSQ 0x${path.step} or the power-event worker. The word alone cannot distinguish them.`,
        `Compare I²C operand ${factor.operand}, page 00 ${path.page}, then index 03. An OK reply of ${hex(payload & 255,2).slice(2)} ${hex(payload >>> 8,2).slice(2)} would supply this word. A retry can be invisible.`,
      ];
    }
    case 'raw_halfword': {
      const seen = catalog.pg2Stop.factoryReasons.find(row => Number('0x' + row.code) === value);
      const observed = seen ? [
        `Factory logs contain ${seen.records} distinct ${seen.records === 1 ? 'record' : 'records'} with this code and Last Seq ${seen.step}. The step cannot identify the cause.`,
      ] : [];
      if (family.code === '80830000' && payload === 0) {
        return ['Fixed 80830000 on EMC 1.2.3 and 1.6.0. Later reviewed firmware can report an initialized or supplied zero reason.'];
      }
      if (family.code === '80800000' && payload === 0) {
        return ['Fatal-shutdown reason: 0x0000 (also emitted by the syspowdown service command; this code cannot identify which path ran)',
          'Both producers gave identical indexed records with matching context across 11 EMC versions.', ...observed];
      }
      if (family.code === '80900000') {
        return [
          `Fatal-shutdown additional reason: ${hex(payload, 4)}`,
          payload === 0
            ? 'Config 0x3F can submit zero. The power request skips zero.'
            : `Config 0x3F and the power request can give identical UART records. All ${catalog.recordQueue.reasonPairs} replay pairs matched with equal context.`,
          'Config requests a completion signal. The UART record omits the request flag and task ID.', ...observed,
        ];
      }
      const labels: Record<string, string> = {
        '80800000': 'OS fatal-shutdown reason',
        '80830000': 'Config-supplied power-sequence reason',
        '80E00000': 'Preserved raw 8210 status',
      };
      return [`${labels[family.code] ?? 'Raw halfword'}: ${hex(payload, 4)}`,
        ...(family.code === '80800000' ? [shutdownNote] : []), ...observed, ...bluetoothReturn(family, payload)];
    }
    case 'translated_b6': {
      const { translated, versions, inputsPerReport } = catalog.powerFields;
      const { legacy, b6 } = translated;
      if (payload < 0x2000) return [
        `Preserved raw B6 status bits 0–11: ${hex(payload & Number(b6.lowMask), 3)}`,
        `Raw B6 status bit 20 set: ${Boolean(payload & (1 << b6.outputBit))}`,
        `${inputsPerReport.b6.toLocaleString('en-US')} raw B6 values map to this code. Saved PSQ history may preserve the missing bits.`,
        `B6 translation verified in ${versions.length} retained EMC versions.`,
        'Steps 2001, 207E, 207F, 2100 and 2143–214F return success immediately in these versions. Their callbacks cannot supply a B6 failure. Last Seq alone cannot identify its source.',
      ];
      if (payload < 0xF000) return [
        `Unassigned output bits 15–13: ${hex(payload & 0xE000, 4)}`,
        'Registry match only. No tested power-status translation explains this payload.',
      ];
      const possible = payload === 0xFFFF ? inputsPerReport.legacyFFFF : inputsPerReport.legacyClear;
      return [
        `9C translation verified only in EMC ${legacy.version}. Other tested versions map 9C to ${legacy.otherRetainedVersions}.`,
        `${possible.toLocaleString('en-US')} raw 9C values map to this code on that version.`,
        payload === 0xFFFF
          ? 'Two 9C cases can give this result. Bit 16 was set with any low bits, or clear with low bits 0xFFF.'
          : `On that path, raw 9C bit 16 was clear and bits 0–11 were ${hex(payload & 0xFFF, 3)}.`,
      ];
    }
    case 'sc_cmd_response': {
      const byte = payload & 0xFF;
      const { ignoredWord, ignoredSteps, exceptions, exceptionStep } = catalog.powerFields.scCmd;
      const details = [`Flash Controller ScCmd response byte: ${hex(byte, 2)}`];
      if (byte === 3) details.push('03 comes from the reply word. The separate transfer timeout 9F000003 can leave a cached command from an earlier request.');
      if (!byte) details.push('A nonzero response ending in 00 can produce this code. An all-zero word produces no report on the tested paths.');
      if (byte === (Number('0x' + ignoredWord) & 0xFF)) {
        details.push(`Steps ${ignoredSteps[0]}–${ignoredSteps.at(-1)} ignore the full word ${ignoredWord}. Other words ending in 50 can report this byte.`);
      }
      for (const [word, fixed] of Object.entries(exceptions)) {
        if (byte === (Number('0x' + word) & 0xFF)) details.push(`At step ${exceptionStep}, the full word ${word} produces ${fixed} instead.`);
      }
      return details;
    }
    case 'host_handshake_bits': {
      const names = ['EMC_WRITE', 'HOST_READ', 'HOST_WRITE', 'EMC_READ'];
      const set = names.filter((_, bit) => value & (1 << bit));
      return [
        `Set handshake bits: ${set.length ? set.join(', ') : 'none'}`,
        'Only bit 0 of each reading survives. The earlier 808E0002 check compares two full 16-bit values.',
      ];
    }
    case 'host_packet_header': {
      if (hex(value, 8).slice(2) === family.hostPacketUncapturedHeader) {
        return [
          `Possible uncaptured-header sentinel in EMC ${family.hostPacketUncapturedVersions.join(' and ')}: an earlier checksum rejection can leave these fields unset even when the packet was key 0x02, selector 0x000F.`,
          'Raw encoded fields: key byte 0xFF; selector low 7 bits 0x7F.',
          'Captured FF/7F fields remain possible. The code alone cannot distinguish them from the sentinel or identify an operation.',
        ];
      }
      const cp = catalog.cpBox;
      const key = hex(value & 0xFF, 2);
      const lowSeven = (value >>> 8) & 0x7F;
      const powerCounterTargets = family.hostPacketKey04PowerCounterTargets;
      const wakeMaskTargets = family.hostPacketKey04WakeMaskTargets;
      const key05Targets = family.hostPacketKey05Targets;
      const key05Actions = family.hostPacketKey05Actions;
      const key03Regions = family.hostPacketKey03Regions;
      const inBoundTables = (family.hostPacketDispatchKeys as string[]).includes(key);
      const inTestkitImage = (family.hostPacketTestkitTableImageKeys as string[]).includes(key);
      const keyScope = inBoundTables
        ? `${family.hostPacketBoundTableCount} bound tables; testkit 4.50 initial RAM table: ${inTestkitImage ? 'present' : 'absent'}`
        : 'not in the checked tables or testkit 4.50 initial RAM table';
      const key04Detail = key === '0x04'
        ? lowSeven === family.hostPacketKey04StatusIndex
          ? 'Key 0x04: low bits 5 take the 0x0401 status path if dispatched (11 checked images)'
          : lowSeven === family.hostPacketKey04Case0Selector
          ? `Full selector 0 queries power-up state. Request byte 0 high nibble 3 selects EAP, otherwise SoC. The reply carries the raw pu_cause word, bootinfo flags, pd_cause, depth, two sp_wake bits and magiccode. Reply byte +${hex(cause.replyByte, 2)} (pd_cause) can reflect a later power-off request. All ${catalog.errlogLayout.upCause.query.aliases} selectors with these low bits can produce this header after a failed wait. The code cannot confirm the query, slot or reply.`
          : lowSeven === family.hostPacketKey04Case1Selector
          ? 'Full selector 1 returns 0xA1000005 and skips the reporting wait. All 63 higher selectors with these low bits can produce this header after a failed wait. It cannot confirm a power request.'
          : lowSeven === family.hostPacketKey04Case4Selector
          ? 'Key 0x04: possible selector 4 control-record update only if discarded upper six bits were zero and the packet was dispatched; request byte +0x0C accepts 0/1, other values return status 0x0402; the byte and downstream event meanings are not in this code (retail 1.28.1)'
          : lowSeven === family.hostPacketKey04WakeMaskWriteSelector
          ? `Key 0x04: possible selector 2 writes a SoC/EAP wake-source mask to the NVS mirror only if discarded upper six bits were zero and the packet was dispatched; request word +0x10 clears bit 31 and forces bits 8, 16, and 17; target and mask are not stored in this code (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04WakeMaskReadSelector
          ? `Key 0x04: possible selector 3 reads a SoC/EAP wake-source mask from the NVS mirror only if discarded upper six bits were zero and the packet was dispatched; target and mask are not stored in this code (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04Case6Selector
          ? `Key 0x04: possible selector 6 bounded MMIO write at ${family.hostPacketKey04Case6MmioBase}–${family.hostPacketKey04Case6MmioEnd} only if discarded upper six bits were zero and the packet was dispatched (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04Case7Selector
          ? `Key 0x04: possible selector 7 bounded MMIO read at ${family.hostPacketKey04Case7MmioBase}–${family.hostPacketKey04Case7MmioEnd} only if discarded upper six bits were zero and the packet was dispatched (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04StatusCodeSelector
          ? 'Key 0x04 can set status_code only if the packet reached full selector 8 with all six discarded bits clear.'
          : lowSeven === family.hostPacketKey04BootShutdownSelector
          ? 'Key 0x04: possible selector 9 read of raw boot/shutdown counts only if discarded upper six bits were zero and the packet was dispatched; request byte 0/1/2 selects SoC/EAP/ACDC but is not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey04OperatingTimeSelector
          ? 'Key 0x04: possible selector 10 read of raw operating time (seconds) only if discarded upper six bits were zero and the packet was dispatched; request byte 0/1/2 selects SoC/EAP/ACDC but is not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey04NvsWriteSelector
          ? `Key 0x04: possible selector 11 write of 0/1 to NVS mirror byte ${family.hostPacketKey04NvsOffset} only if discarded upper six bits were zero and the packet was dispatched; mode meaning and physical commit are unverified (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04NvsReadSelector
          ? `Key 0x04: possible selector 12 read of NVS mirror byte ${family.hostPacketKey04NvsOffset} only if discarded upper six bits were zero and the packet was dispatched; response is 1 iff the raw byte equals 1 (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey04SocPowstSelector
          ? `Key 0x04 can set raw socpowst with full selector 13 in ${catalog.errlogLayout.powerState.socpowst.versions} reviewed EMC versions. A rejected 0xFF or any of ${catalog.errlogLayout.powerState.socpowst.aliases - 1} higher selectors can leave the same header and power word. The request byte is unknown.`
          : lowSeven <= family.hostPacketKey04MaxIndex
          ? `Key 0x04: possible switch index ${lowSeven} only if discarded upper six bits were zero (11 checked images)`
          : 'Key 0x04: low bits exceed the 0–13 bound and take the 0x0401 status path if dispatched (11 checked images)'
        : null;
      const key01Detail = key === '0x01'
        ? lowSeven === family.hostPacketKey01QuerySelector
          ? `Key 0x01: possible full-selector-0 query of ${family.hostPacketKey01DescriptorCount} dispatch-key descriptors only if discarded upper six bits were zero and the packet was dispatched; request key and returned bytes are not stored in this code (retail 1.26.0/1.28.1)`
          : `Key 0x01: nonzero full selector takes response status ${family.hostPacketKey01NonzeroStatus} if dispatched; this response status and the request contents are not stored in this code (retail 1.26.0/1.28.1)`
        : null;
      const key02Cases = family.hostPacketKey02TracedCases;
      const config = catalog.accessStatus.vrmSetup.config;
      const list = catalog.errlogLayout.errorList;
      const mac = key02Cases[0];
      const wlan = catalog.wlanLines;
      const samples = family.configSamples;
      const sampleQuery = key === '0x02' && (lowSeven === 0x1C || lowSeven === 0x21);
      const a21 = key02Cases[75];
      const configRead = family.configReads.find(item => item.selector === lowSeven);
      const {queries} = config;
      const headerCode = hex(value, 8).slice(2);
      const isPair = headerCode === queries.pair;
      const isFlag = headerCode === queries.flag;
      const wordRequest = key === '0x02' && config.wordRequests.find(item=>item.selector === lowSeven);
      const flashRead = family.configFlashReads.find(item => item.selector === lowSeven);
      const key02Detail = key === '0x02'
        ? (family.hostPacketKey02DefaultInRange as number[]).includes(lowSeven)
          ? `Key 0x02: selector low bits ${lowSeven} point to the default branch in both checked builds; higher full-selector bits and the request are not stored in this code`
          : lowSeven === 0
          ? 'Possible MAC address query. Full selector 0 uses request byte +0x0C to select the source.'
          : lowSeven === 1
          ? 'Key 0x02: possible full-selector-1 raw NVS page read from Bluetooth filter record region 0x1300–0x22FF only if discarded upper six bits were zero and the packet was dispatched; request byte +0x0C selects one of eight 0x200-byte pages, and page content is not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === 2
          ? 'Key 0x02: possible full-selector-2 raw eight-byte NVS slot write and readback at 0x1300–0x22FF only if discarded upper six bits were zero and the packet was dispatched; request halfword +0x0C selects slot 0–511, payload +0x0E is not stored in this code, and durable flash result is unverified (retail 1.26.0/1.28.1)'
          : lowSeven === 3
          ? 'Key 0x02: possible full-selector-3 clear of 512 eight-byte NVS slots at 0x1300–0x22FF only if discarded upper six bits were zero and the packet was dispatched; live execution and durable result are unverified (retail 1.26.0/1.28.1)'
          : sampleQuery && samples
          ? lowSeven === 0x1C ? 'Possible ACPI state query with full selector 0x1C.' : 'Possible revision query with full selector 0x21.'
          : configRead
          ? configRead.detail
          : lowSeven === 6 && key02Cases[6]
          ? `Possible EMC version query. Full selector 6 returns the version in a ${key02Cases[6].replyBytes}-byte reply. In ${key02Cases[6].versions} reviewed versions from EMC 1.6.0, a failed host wait gives the same code for ${key02Cases[6].aliases} rejected selectors. The code contains no version and cannot confirm a read.`
          : lowSeven === 7 && key02Cases[7]
          ? `Possible Error Manager list request. The ring holds ${key02Cases[7].ringCapacity} records. Counting stops at ${key02Cases[7].endMarkerCode}. Each ${key02Cases[7].replyStrideBytes}-byte entry carries ${key02Cases[7].recordBytes} record bytes and FF padding.`
          : lowSeven === 8 && key02Cases[8]
          ? `Possible Error Manager clear request for logical NVS ${key02Cases[8].logicalBaseOffset}–${key02Cases[8].logicalLastByteOffset}. This code cannot confirm that any records were erased.`
          : lowSeven === 9 && key02Cases[9]
          ? `Possible Flash Controller DDR capacity query. Full selector 9 calculates capacity from NVS 0x0050–0x0054. All ${config.sampleCount} comparison images gave ${config.mib} MiB. This header carries no capacity or GDDR6 bank number.`
          : lowSeven === 10 && key02Cases[10]
          ? `Possible VRM write. Full selector 10 can reach I²C controller ${config.controller}, 7-bit address ${config.address}. Request modes 0 and 1 select 0x311A and 0x301A. This header omits the mode and value. Even a rejected mode can produce it.`
          : (lowSeven === 11 || lowSeven === 12) && key02Cases[lowSeven]
          ? `Key 0x02: possible full-selector-${lowSeven} ${lowSeven === 11 ? 'write to' : 'read from'} a ${key02Cases[lowSeven].capacity}-byte shared buffer at ${key02Cases[lowSeven].address}, only if discarded upper six bits were zero and the packet was dispatched. Request +0x0C offset and +0x0E count must describe a nonzero span ending by byte 511; neither field nor the result is stored in this code. The handlers appear in 13 retained artifacts; the buffer's physical role is unverified.`
          : (lowSeven === 15 || lowSeven === 16) && key02Cases[lowSeven]
          ? `Key 0x02: possible full-selector-${lowSeven} ${lowSeven === 15 ? 'read' : 'set/clear'} of MMIO ${key02Cases[lowSeven].register} bit 25 (request mode 0) or bit 24 (mode 1), only if discarded upper six bits were zero and the packet was dispatched. Mode at request +0x0C must be 0 or 1; ${lowSeven === 15 ? 'the returned 0/1 at reply +0x0E' : 'bit 0 of request +0x0D selects set or clear'} is not stored in this code. The handlers appear in 13 retained artifacts; the physical signal and live outcome are unverified.`
          : lowSeven === 17 && key02Cases[17]
          ? 'Key 0x02: possible full-selector-17 SoC DL Mode flag setter only if discarded upper six bits were zero and the packet was dispatched. Request +0x0C accepts 0 or 1 and writes a state byte at object +0x08; the request and resulting state are absent from this code. The firmware label is tied to a second caller that reads the flag back in 13 retained artifacts. The boot effect and live outcome are unverified.'
          : lowSeven === 25 && key02Cases[25]
          ? 'Key 0x02: possible full-selector-0x19 state-byte setter only if discarded upper six bits were zero and the packet was dispatched. Request +0x0C accepts 0 or 1 and writes object byte +0x0C in 13 retained artifacts. A separate reader can run sequence 95, Disable AC IN DETECT (step 0x2178), when that byte is 1. The step clears the periodic AC input ADC poll enable word; later polls skip conversion while it is clear. This header proves neither the request nor sequence execution. The electrical effect and live outcome are unverified.'
          : lowSeven === 22 && key02Cases[22]
          ? `Key 0x02: possible full-selector-0x16 HDMI configuration-byte query only if discarded upper six bits were zero and the packet was dispatched. In 13 retained artifacts it reads IDs ${key02Cases[22].sourceIds.join(', ')} and returns seven raw bytes at reply +0x0E–+0x14. Three builds identify these as area-0 HWCTRL offsets: HDMI disable, transmitter type, register 0x7018 bit 1 and bit 0 inputs, register 0x600E upper-nibble input, register 0x600B input, and an unresolved seventh byte. The header carries no values; execution and any board-level fault remain unverified.`
          : lowSeven === 55 && key02Cases[55]?.ref === 'key02Counter'
          ? 'Key 0x02: possible full-selector-0x37 counter-backed state query only if discarded upper six bits were zero and the packet was dispatched. Firmware names the service TSC. Reply +0x10 returns the stored 64-bit set value, +0x18 the 64-bit cnt (raw32 + extensionCount32 × 0xED4E0000), +0x20 the freq word and +0x24 the flag byte, joined through tscget. These are separate from record RTC and temperature fields. The freq label does not verify Hertz; time units, epoch and physical purpose are unverified. This header contains no values or outcome.'
          : lowSeven === 56 && key02Cases[56]?.ref === 'key02Counter'
          ? 'Key 0x02: possible full-selector-0x38 counter-backed state update only if discarded upper six bits were zero and the packet was dispatched. Firmware names the service TSC. Request +0x10 supplies the 64-bit set value, +0x18 the freq word and +0x1C the flag byte. RAM changes precede stop/start and reply allocation; a later failure does not roll them back. The freq label does not verify Hertz. Durable storage, time units, epoch and physical purpose are unverified. This header contains no values or outcome and identifies no sensor or bus.'
          : (lowSeven === 23 || lowSeven === 24) && key02Cases[lowSeven]
          ? `Key 0x02: possible full-selector-0x${lowSeven.toString(16).toUpperCase()} ${lowSeven === 23 ? 'read of a shared RAM word into reply +0x0E' : 'write of request word +0x0C to shared RAM'}, only if discarded upper six bits were zero and the packet was dispatched. Both cases use the same RAM word in 13 retained artifacts. The header carries no word value or result; the state meaning and live outcome are unverified.`
          : lowSeven === 27 && key02Cases[27]
          ? 'Key 0x02: possible full-selector-0x1B reply only if discarded upper six bits were zero and the packet was dispatched. In 13 retained artifacts the successful reply path writes zero to byte +0x0E. The header contains no reply value and does not identify a sensor, bus or hardware fault.'
          : (lowSeven === 19 || lowSeven === 26) && key02Cases[lowSeven]
          ? `Key 0x02: possible full-selector-${lowSeven === 19 ? '0x13' : '0x1A'} callback only if discarded upper six bits were zero and the packet was dispatched. It passes request byte +0x0C to a helper that immediately returns zero in 13 retained artifacts. That helper reads no device or bus and changes no state; the header cannot prove this case ran or identify a hardware fault.`
          : isPair
          ? `Possible VDD and VDDNB query. Full selector 0x39 returns two words in that order using the same calculation as ${queries.commands.join(' and ')}. The units are unverified.`
          : isFlag
          ? `Possible VRM bit query. Full selector 0x40 reads bit ${queries.bit} of 0x6006. A failed follow-up at 0x321D suppresses the reply value even after a successful read. The bit meaning is unknown.`
          : wordRequest && lowSeven === 0x3E
          ? `Possible paired VRM read. Full selector 0x3E reads ${wordRequest.targets.map(t=>'0x'+t).join(' then ')} in ${wordRequest.versions} reviewed versions. A failed second read withholds both words. The header carries no temperature.`
          : wordRequest
          ? `Possible VRM word ${lowSeven === 0x49 ? 'read' : 'write'} at 0x${wordRequest.targets[0]}. The field meaning is unknown. The handler exists in ${wordRequest.versions} reviewed versions from EMC ${wordRequest.first}. Another ${wordRequest.withoutHandler} can report this header without that handler.`
          : lowSeven === 0x3F
          ? 'Full Config 0x3F can submit 8090 directly to queue 2. This header also matches 63 higher selectors and carries no reason or proof of submission.'
          : lowSeven === 0x45
          ? 'Full Config 0x45 can cache a reason for a later 8083 event from EMC 1.10.2 onward. It is out of range on 1.6.0. This header also matches 63 higher selectors and cannot confirm a cache update.'
          : lowSeven === 0x12 && key02Cases[18]
          ? `Possible drive state query. Full selector 0x12 checks for exactly 1 in the filtered disc chuck byte on EMC 1.6.0 or the drive manager word in ${key02Cases[18].versions} reviewed versions from 1.10.2. The same header covers ${key02Cases[18].aliases} rejected higher selectors. It carries no result or evidence of a drive disconnect.`
          : headerCode === wlan.code
          ? 'Possible wireless reset request. Full selector 0x36 takes a target and an action. The code preserves neither.'
          : lowSeven === 0x35 && key02Cases[53]
          ? `Possible ${key02Cases[53].signal} sample. Full selector 0x35 reads ${key02Cases[53].group} only in request mode ${key02Cases[53].mode}. A failed host wait can give this header for either level, a rejected mode or ${key02Cases[53].aliases} rejected higher selectors. The level is absent from the code.`
          : lowSeven === 0x4B && a21
          ? `Possible NVS write at ${a21.offset}. On EMC ${a21.versions}, full selector 0x4B requests ${a21.values[0]} for mode 0 or ${a21.values[1]} for mode 1. A failed host wait can give the same header for ${a21.aliases} rejected higher selectors. In ${a21.earlier} earlier reviewed versions even 0x4B is rejected. The header cannot confirm a write.`
          : flashRead
          ? `Possible ${flashRead.region} read in ${flashRead.versions} reviewed versions from EMC ${flashRead.first}. A failed host wait can report this header after a successful read, a failed read or a rejected request. The same header covers 63 higher selectors and carries no read result.`
          : lowSeven <= family.hostPacketKey02MaxInSwitch
          ? `Key 0x02: possible full-selector-${lowSeven} branch only if discarded upper six bits were zero and the packet was dispatched; this branch's operation and request are not identified by the switch census (retail 1.26.0/1.28.1)`
          : `Key 0x02: selector low bits ${lowSeven} exceed the 0–${family.hostPacketKey02MaxInSwitch} switch bound and take the default branch if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const key05Detail = key === '0x05'
        ? lowSeven === family.hostPacketKey05ControlSelector
          ? 'Key 0x05: possible full-selector-0 PSQ target/action request only if discarded upper six bits were zero and the packet was dispatched; target byte +0x0C and action byte +0x0D are not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey05QuerySelector
          ? 'Key 0x05: possible full-selector-1 PSQ target-state query only if discarded upper six bits were zero and the packet was dispatched; target byte +0x0C and returned action at reply +0x0E are not stored in this code (retail 1.26.0/1.28.1)'
          : `Key 0x05: nonzero full selector outside 0/1 takes response status ${family.hostPacketKey05OtherStatus} if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const key03Detail = key === '0x03'
        ? lowSeven === family.hostPacketKey03WriteSelector
          ? 'Key 0x03: possible full-selector-0 bounded NVS mirror write only if discarded upper six bits were zero and the packet was dispatched; request +0x0C mode, +0x0D region, +0x0E offset, +0x10 length, and +0x12 payload are not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey03ReadSelector
          ? 'Key 0x03: possible full-selector-1 bounded NVS mirror read only if discarded upper six bits were zero and the packet was dispatched; request +0x0C mode, +0x0D region, +0x0E offset, and +0x10 length are not stored in this code (retail 1.26.0/1.28.1)'
          : null
        : null;
      const key08Detail = key === '0x08'
        ? lowSeven === family.hostPacketKey08QuerySelector
          ? 'Key 0x08: possible full-selector-0 raw three-slot state query only if discarded upper six bits were zero and the packet was dispatched; request byte +0x0C selects slot 0–2, while the slot and returned state are not stored in this code; physical slot identities remain unverified (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey08UpdateSelector
          ? 'Key 0x08: possible full-selector-1 raw three-slot state update only if discarded upper six bits were zero and the packet was dispatched; request +0x0C selects slot 0–2 and +0x0D accepts 0/1, neither stored in this code; physical slot identities remain unverified (retail 1.26.0/1.28.1)'
          : `Key 0x08: full selector outside 0/1 takes response status ${family.hostPacketKey08OtherStatus} if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const thermalOperation = key === '0x0B' ? family.hostPacketThermalOperations[lowSeven] : undefined;
      const thermalDetails = key !== '0x0B' ? [] : thermalOperation ? [
        `Possible thermal operation with full selector ${lowSeven}. ${thermalOperation}`,
        ...(lowSeven === 0 || lowSeven === 3 ? [
          'Request 0xFF selects a 16-byte reply bitmap, high bit first. Source 0 uses 0x80 at reply +0x10. The available sources vary by firmware.',
        ] : []),
        'The header fits 64 selectors, including rejected requests. It omits the source, request data and reply.',
      ] : ['All matching selectors are outside the reviewed thermal switch. Dispatch returns status 0x0B01.'];
      const key07Detail = key === '0x07'
        ? lowSeven === family.hostPacketKey07Selectors[0]
          ? `Key 0x07: possible watchdog setup if the full selector was 0 and the packet was dispatched. Threshold +0x0C must be nonzero. Choice +0x0D accepts ${family.hostPacketKey07AcceptedChoiceBytes.join(', ')}. The code cannot confirm the settings or that the watchdog was armed.`
          : lowSeven === family.hostPacketKey07Selectors[1]
          ? 'Key 0x07: possible watchdog clear if the full selector was 1 and the packet was dispatched. A successful clear resets threshold and count, retaining the choice.'
          : lowSeven === family.hostPacketKey07Selectors[2]
          ? 'Key 0x07: possible watchdog query if the full selector was 2 and the packet was dispatched. Reply +0x0E/+0x0F gives threshold and choice. The reply and elapsed count are absent from the code.'
          : `Key 0x07: full selector outside 0–2 takes response status ${family.hostPacketKey07OtherStatus} if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const key9ADetail = key === '0x9A'
        ? lowSeven === family.hostPacketKey9ASelectors[0]
          ? `Key 0x9A: possible full-selector-1 raw command transfer only if discarded upper six bits were zero and the packet was dispatched; request length ${family.hostPacketKey9ARequestMin}–${family.hostPacketKey9ARequestMax} bytes. Its lower-result mapper can separately submit a fixed 808F code. The request, internal frame operation, result, and device are not stored here (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey9ASelectors[1]
          ? `Key 0x9A: possible full-selector-2 raw command transfer only if discarded upper six bits were zero and the packet was dispatched; request length ${family.hostPacketKey9ARequestMin}–${family.hostPacketKey9ARequestMax} bytes. Its distinct lower-result mapper can separately submit a fixed 808F code. The request, internal frame operation, result, and device are not stored here (retail 1.26.0/1.28.1)`
          : `Key 0x9A: full selector outside 1/2 takes response status ${family.hostPacketKey9AOtherStatus} if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const key14Detail = key === '0x14'
        ? lowSeven === family.hostPacketKey14Selectors[0]
          ? 'Key 0x14: possible full-selector-0 raw active-state query only if discarded upper six bits were zero and the packet was dispatched; reply +0x0E is 6 when either state word is nonzero, otherwise 0 (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey14Selectors[1]
          ? 'Key 0x14: possible full-selector-1 clear of a RAM state buffer only if discarded upper six bits were zero and the packet was dispatched; live effect and buffer purpose are unverified (retail 1.26.0/1.28.1)'
          : lowSeven === family.hostPacketKey14Selectors[2]
          ? `Key 0x14: possible full-selector-2 raw buffer read only if discarded upper six bits were zero and the packet was dispatched; request +0x0C selects slot 0–5, reply +0x0F holds 0x400 bytes, and neither slot nor content is stored in this code; inactive/index-out-of-range statuses are ${family.hostPacketKey14InactiveStatus}/${family.hostPacketKey14OutOfRangeStatus} (retail 1.26.0/1.28.1)`
          : lowSeven === family.hostPacketKey14Selectors[3]
          ? 'Key 0x14: possible full-selector-3 internal type-6 record path only if discarded upper six bits were zero and the packet was dispatched; record purpose and content are unverified (retail 1.26.0/1.28.1)'
          : `Key 0x14: full selector outside 0–3 takes response status ${family.hostPacketKey14OtherStatus} if dispatched (retail 1.26.0/1.28.1)`
        : null;
      const fan = catalog.fanQueries;
      const feedback = catalog.fanFeedback;
      const modes = catalog.fanModes;
      const operation = modes.headers.indexOf(hex(value,8).slice(2));
      const fanRead = feedback.headers.indexOf(hex(value,8).slice(2));
      const fanQuery = fan.headers.indexOf(hex(value,8).slice(2));
      const key10Detail = key === '0x10'
        ? lowSeven === 0
          ? `Key 0x10: saved selector bits 0 can represent full selector ${family.hostPacketKey10Low0FullSelectors.map(selector => hex(selector, 3)).join(' or ')} if dispatched; full selector 0x100 replies with raw byte ${family.hostPacketKey10Reply256Byte} at +0x0E, while selector 0 delegates to a different helper; this code cannot choose between them (retail 1.26.0/1.28.1)`
          : lowSeven === 1
          ? `Key 0x10: saved selector bits 1 can represent full selector ${family.hostPacketKey10Low1FullSelectors.map(selector => hex(selector, 3)).join(' or ')} if dispatched; full selector 0x101 reads request +0x0C index 0–${family.hostPacketKey10IndexMax} and may return a 0x400-byte raw payload. Indices 0–4 are pages of the firmware I²C bus-${family.hostPacketKey10PageSourceBus} RAM buffer (${hex(family.hostPacketKey10PageSourceLength, 4)} bytes), not bus IDs; selector 1 delegates elsewhere. The chosen full selector, page index, and payload are not stored in this code (retail 1.26.0/1.28.1)`
          : lowSeven === 2
          ? 'Key 0x10: possible full selector 2 uses request byte +0x0C as a 0/1 helper choice only if discarded upper six bits were zero and the packet was dispatched; that choice is not stored in this code (retail 1.26.0/1.28.1)'
          : lowSeven === 3
          ? 'Key 0x10: possible full selector 3 uses the HDMI access manager if the upper six selector bits were zero and the packet was dispatched'
          : null
        : null;
      return [
        `Packet dispatch key: ${key} (${keyScope})`,
        `Packet halfword +0x02 bits 6–0: ${hex(lowSeven, 2)}`,
        ...(family.hostPacketDriveStateHeaders.some(header => header === hex(value, 8).slice(2))
          ? [lowSeven === 0
            ? 'Possible BD drive state query. Full selector 0 maps ten state words equal to 1 into reply +0x0E bits 7–1 and +0x0F bits 2–0. Bit 2 at +0x0F is the disc chuck flag. The code omits the reply.'
            : 'Possible BD drive state request. Full selector 1 can report 80C00141 when a requested state is zero. The code omits the request byte.',
            'In nine reviewed EMC versions, rejected selectors with the same low seven bits can also produce this header. It cannot confirm the operation ran.']
          : []),
        ...(key === '0x15' && lowSeven === family.hostPacketDriveSnapshotSelector
          ? ['Possible drive snapshot query only if the upper six bits were zero and full selector 2 was dispatched. Reviewed 8093 builds return seven input bits at reply +0x0E on success. The code omits the reply and does not establish an 8093 event. EMC 1.10.2 and 1.10.3 reject selector 2.']
          : []),
        ...(key04Detail ? [key04Detail] : []),
        ...(value === catalog.errlogLayout.powerState.socpowst.code
          ? [`The setter updates memory even when register reporting is disabled. The mirror is 0x5F002A84 in EMC 1.6.0, 0x5F002A88 in 1.10.2 and 1.10.3, and ${family.hostPacketKey04SocPowstReportMmio} in the seven later reviewed versions.`]
          : []),
        ...(key01Detail ? [key01Detail] : []),
        ...(key02Detail ? [key02Detail] : []),
        ...(headerCode === wlan.code ? [
          `Across ${wlan.versions} reviewed versions from EMC 1.6.0, a failed host wait gave this code for valid arguments, invalid arguments and ${wlan.aliases} rejected higher selectors. It cannot confirm a WLAN fault.`,
          `On ${wlan.boards.join(' and ')}, target 02 controls hardware reset and 03 controls PCIe reset. Action 0 clears the output bit and 1 sets it.`,
          `02 · ${wlan.routes[0]}. 03 · ${wlan.routes[1]}.`,
          'Target 04 uses GPIO c[10] or c[6] depending on firmware and configuration. Its physical endpoint is unknown. Last Seq cannot identify the requested target.',
        ] : []),
        ...(sampleQuery && samples ? [
          ...(lowSeven === 0x1C ? [
            `Bits 12–10 of ${samples.acpi.register} select the reply. Samples 0 and 5 return 00, 3 returns 01 and 4 returns 02.`,
            `Samples 1, 2, 6 and 7 give status ${samples.acpi.status} without data. Separate AC and PG2 OFF checks use the same sampler for 80000009 and 80C00129.`,
          ] : [
            `The first reply byte is 01 if the top byte of ${samples.soc.register} is 0x${samples.soc.topByteEquals}, otherwise 00. The next bytes hold bits 15–8 and 7–0.`,
            `In ${samples.newer} reviewed versions from EMC 1.10.2, Up Cause bit ${samples.soc.contextBit} uses a separate read of bits 27–24. It cannot recover this reply.`,
          ]),
          `In ${samples.versions} reviewed versions from EMC 1.6.0, a failed host wait gave the same code for ${samples.aliases} rejected selectors. The code contains no sample or reply status.`,
        ] : []),
        ...(key === '0x02' && lowSeven === 0 && mac ? [
          `Mode 0 reads the LAN MAC staged from NVS ${mac.offset}. Mode 1 reads a volatile alternate address. The buffers at ${mac.modeAddresses.join(" and ")} supply ${mac.replyBytes} bytes each.`,
          `System state ${mac.skipName} skips this refresh. A failed mirror lock can leave older LAN bytes in place.`,
          `In ${mac.versions} reviewed versions from EMC 1.6.0, a failed host wait produced this code for both modes, invalid modes and ${mac.aliases} rejected selectors. The code contains no mode or address and cannot confirm a network fault.`,
        ] : []),
        ...(wordRequest && lowSeven !== 0x3E ? [
          `Startup step 218D can separately write this target from NVS ${catalog.accessStatus.vrmSetup.overrides.wordOffset}. The header cannot confirm that step ran.`,
        ] : []),
        ...(isPair ? [`On pages 0x21 and 0x20, the top two bits of command 0x40 select a multiplier for the low byte of command 0x21. ${queries.scaleFactors.map((factor,i)=>i.toString(2).padStart(2,'0')+' → ×'+factor).join(' · ')}`] : []),
        ...(isPair || isFlag ? [`The header path appears in ${queries.headers} reviewed versions from EMC ${queries.first}. The code contains no reading.`] : []),
        ...(wordRequest || isPair || isFlag ? [
          `The VRM object uses I²C controller ${config.controller}, 7-bit address ${config.address}. The fitted part is unverified.`,
          `A failed host wait can report this header after success, failure or rejection of any of ${config.aliases} higher selectors. It omits the value and result. A separate C00C status may predate the request.`,
        ] : []),
        ...(key === '0x02' && (configRead || [9, 10].includes(lowSeven))
          ? [`In ${config.versions} reviewed versions from EMC 1.6.0, a failed host wait gives the same header for ${config.aliases} rejected selectors. The code cannot confirm dispatch or a hardware fault.`] : []),
        ...(key === '0x02' && lowSeven === 10
          ? ['The VRM can separately report C00C0303 twice on failure or C00C0303 then C00C8000 on retry success. These records alone cannot identify the caller.'] : []),
        ...(key === '0x02' && lowSeven === 7 ? [
          `In ${list.versions} reviewed versions from EMC 1.6.0, at most ${list.limit} entries fit. A new record during the second pass can repeat an entry and leave out the oldest one.`,
          `Full selector 7 and 63 higher selectors can all leave this header after a failed host wait. The upper six bits are missing, so the code cannot confirm a read.`,
          `If all 64 slots lack a marker, the reply is too large. In ${list.eventVersions} reviewed versions from EMC 1.12.1 this also raises internal event ${list.event}, which has no retained UART registry entry.`,
        ] : []),
        ...(key === '0x02' && lowSeven === 8
          ? [`EMC 1.26.0 and 1.28.1 require full selector ${lowSeven} for this path. The code omits the upper six bits and cannot confirm dispatch.`] : []),
        ...(key05Detail ? [key05Detail] : []),
        ...(key03Detail ? [key03Detail] : []),
        ...(key08Detail ? [key08Detail] : []),
        ...(key === catalog.buzzer.key && lowSeven < catalog.buzzer.headers.length ? buzzerDetails(lowSeven) : []),
        ...(key === cp.key && lowSeven < cp.headers.length ? [
          ...(lowSeven === 0 ? [
            'Possible CPBOX state query. Only full selector 0 reads the state byte.',
            'The first startup event can lead to state 02 or 04. From state 08, event 0x0100 can reach 09. If 0x0004 is also pending, it takes priority and leads to 01 on success.',
            `Reply +${cp.replyOffset} maps raw 0x02 to ${cp.states['2']}, 0x09 to ${cp.states['9']} and all other bytes to ${cp.states.other}. The header contains no state or reply. Physical state names remain unknown.`,
          ] : lowSeven === 1 ? [
            'Possible CPBOX notification setting change. Full selector 1 uses request byte +0x0C to disable (00) or enable (01) notifications.',
            'With notifications enabled, event 0x0002 in state 02 can send 0x8002. The same event in state 04 skips that notification. Both paths can reach state 03.',
            'The flag can change before reply preparation fails. The header omits the request byte and cannot establish the resulting setting.',
          ] : [
            `All 64 selectors with these low bits are unsupported by the CPBOX request handler. A separate outbound notification uses 0x800${lowSeven}. This header cannot confirm a notification.`,
          ]),
          `In ${cp.versions} reviewed EMC versions from 1.6.0, NVS ${cp.nvs} must read 00 or 40 to reach selector handling. A failed wait can save the same header after a rejected selector.`,
        ] : []),
        ...(hex(value, 8).slice(2) === usbcConnection.code ? [
          `Possible nine-byte USB-C connection-state query. Only full selector 0x${usbcConnection.fullSelector} among ${usbcConnection.selectorAliases} possibilities reaches this formatter in EMC ${usbcConnection.versions.join(' and ')}.`,
          'The response data at packet +0x0E through +0x16 is omitted from this code, together with the requested port and operation result. It contains no bus or device identity.',
          'A rejected selector or failed query can share this saved header. The word alone cannot establish that the query ran.',
          'The original producer combines PD register reads with cached mux mode and can return successful defaults. Sequential reads and cached state do not establish a fresh, atomic measurement.',
          ...(pdSnapshot ? [`The tested producer uses ${pdSnapshot.accessClass}, firmware I²C controller ${pdSnapshot.firmwareController}. Actual slave address and physical bus routing remain unverified and are not encoded in the code.`] : []),
        ] : []),
        ...(hex(value, 8).slice(2) === ccQuery.code ? [
          `A failed host wait can save this header even after a successful read. Only full selector 0x${ccQuery.selector} among ${ccQuery.aliases} possibilities can query USB-C attachment and orientation.`,
          `In ${cc.versions.length} reviewed versions from EMC ${cc.versions[0]}, the selected driver reads ${ccRegisters}. EMC ${ccQuery.rejectedVersions.join(', ')} reject the selector.`,
          'Host reply +0x0E indicates attachment. At +0x0F, 1 means CC1 and 2 means CC2. Zero is ambiguous because firmware also maps raw 3 to zero.',
          'The saved header omits both bytes. It cannot establish a cable fault, the fitted chip or a failed controller read.',
        ] : []),
        ...(hex(value, 8).slice(2) === ccCurrent.code ? [
          `Possible USB-C current advertisement request. Only full selector 0x${ccCurrent.selector} among ${ccQuery.aliases} possibilities takes this path in ${cc.versions.length} reviewed EMC versions from ${cc.versions[0]}.`,
          `Request +${hex(ccCurrent.requestOffset, 2)} selects ${ccCurrent.levels.map((level,i) => (i+1)+' = '+level).join(', ')}. Other values gave reply 0x${ccCurrent.invalidReply} without a transfer.`,
          ...ccCurrent.profiles.map(p => `${p.name} · register 0x${p.register} · values ${p.values.map(v => '0x'+v).join(' / ')} in that order.`),
          `EMC ${ccQuery.rejectedVersions.join(', ')} reject the selector. A failed host wait can save the same header after rejection, success or a failed write. It omits the setting and cannot establish actual current draw.`,
        ] : []),
        ...([ccCurrent.code,ccQuery.code].includes(hex(value,8).slice(2)) ? [
          `The host check requires cached NVS ${ccCurrent.hostCache} = FF and a ready service. A separate FF at ${ccCurrent.ccCache} disables CC initialization.`,
        ] : []),
        ...thermalDetails,
        ...statusNotificationDetails(hex(value,8).slice(2)),
        ...fanPacketDetails(hex(value,8).slice(2)),
        ...(operation >= 0 ? [
          [
            `Possible fan mode request. Selector 02 accepts modes ${modes.modes.join(', ')}. A request during mode ${modes.restMode} returned ${modes.invalid}.`,
            'Possible fan mode query. Selector 03 reads one mode byte at reply offset 0x0E.',
            `Possible held fan setting request. Selector 04 accepts ${modes.minimum}–${modes.maximum} in mode 4. Higher values gave ${modes.invalid}. Other tested modes gave ${modes.wrongMode}.`,
            `Possible held fan setting query. Selector 05 reads property ${modes.property} as a 16-bit value, even outside mode 4. This can differ from the current logical result.`,
          ][operation],
          operation < 2
            ? 'Rest Mode USB charging can switch logical IDs 01–03 from mode 1 to 5 and back. The reviewed sequences also cover ID 11 from EMC 1.10.2.'
            : 'Entering mode 4 copies the current logical result. A disabled input can retain an earlier setting until mode 4 is selected again.',
          `Only one of ${modes.selectorAliases} full selectors reached this handler. A failed wait can save the same header after rejection. The header omits the logical ID, mode and setting.`,
        ] : []),
        ...(fanRead === 0 ? [`Active parameter order is ${feedback.parameters.join(', ')}. The setpoint can change during a control step.`] : []),
        ...(fanRead > 0 ? [
          fanRead === 1
            ? `Possible fan feedback query. Selector 8 returns control error, accumulated error, logical duty (scale ${feedback.divisor}) and cached temperature. Only the low 16 bits of the last word hold temperature. It can remain stale when disabled.`
            : fanRead === 2
              ? `Possible fan settings query. Selector 0x0A returns two 16-bit settings (${feedback.settings.join(' and ')}). Modes 2 and 3 read them separately. Their physical meaning is unknown.`
              : 'Possible fan mode readback. Selector 0x0D returned logical duty in mode 1, the first or second setting in modes 2 or 3, and zero for disabled inputs.',
          `Only one of ${fan.aliases} possible selectors reaches this query. The header can follow rejection and contains no reply, temperature or speed reading.`,
        ] : []),
        ...(fanQuery >= 0 ? [
          fanQuery === 0
            ? 'Possible logical fan ID query. Full selector 0 checks one ID. FF requests a support bitmap.'
            : `Possible fan parameter query. Full selector 7 returns the first ${fan.returnedBytes} of ${fan.parameterBytes} active bytes. Unsupported IDs return status ${fan.invalidReply}.`,
          `Logical inputs follow thermal IDs 00–03, plus 11 from reviewed EMC ${fan.extra1} and 12 from ${fan.extra2}. These IDs cannot tell you how many fans are fitted.`,
          `Only one of ${fan.aliases} possible selectors reaches this query. A failed wait can save the same header after rejection. The ID and reply are absent.`,
        ] : []),
        ...(key === '0x0A' && lowSeven === family.hostPacketFanPresetSelector
          ? ['Possible fan preset request. Only full selector 0x0B among 64 aliases can reach this handler. Each of four request bytes selects preset 0–3 or FF to skip. The header omits those bytes and cannot confirm selection or a storage error.']
          : []),
        ...(key === '0x0A' && lowSeven === family.hostPacketFanDutySelector
          ? [`Possible fan duty query in ${family.hostPacketFanDutyImageCount} distinct firmware images. Full selector 1 requires the six discarded bits to be zero. The code contains no duty reading and cannot confirm dispatch or a fan fault.`,
             'The reply reads cached 16-bit duty. In replay the setting stayed at 1024 after output disable. This query cannot measure RPM.',
             'All settings from 0 through 1024 and all 63 higher selector aliases reproduced 808E810A when the wait failed.']
          : []),
        ...(key07Detail ? [key07Detail] : []),
        ...(key9ADetail ? [key9ADetail] : []),
        ...(key14Detail ? [key14Detail] : []),
        ...(key10Detail ? [key10Detail] : []),
        ...(key === '0x10' && (lowSeven === 2 || lowSeven === 3) ? [
          lowSeven === 2
            ? 'Full selector 2 opens HDMI access for request byte 00 and closes it for 01.'
            : 'Full selector 3 opens HDMI access for both 00 and 01. The 00 path includes setup shared with PSQ 2074. The 01 path requests close afterward.',
          'An open timeout produced C0810002 and HDMI event 83 03 02. An invalid choice returned the same host status 0x1000 without either report.',
          'The packet failure code cannot confirm dispatch. Other full selectors with these low bits returned 0x1001 in six reviewed versions.',
        ] : []),
        ...(key === '0x10' && lowSeven === 1
          ? ['For confirmed selector 0x101 responses, pages 0–3 hold 64, 64, 64 and 32 controller 2 trace slots. Page 4 contains only fill bytes. The pages omit the cursor. Only 1,023 payload bytes fit the declared response. The final slot of pages 0–2 is incomplete at that length.',
             'Page 9 combines HDMI saved events and category 6. A failed lookup can return a checksummed page of zeros. The error code alone cannot identify the requested page.',
             'Page 10 can include a cached EDID window. A declared reply lacks the last byte of block 4. Even a failed validation can leave data in the cache.'] : []),
        ...(key03Detail ? [`If the matching full selector dispatched, request byte +0x0D selects a logical NVS region, not an I²C bus: ${key03Regions.map(row => `${hex(row.selector, 2)} ${row.logicalStart}–${row.logicalEnd}${row.writeThroughKey03 ? '' : ' (read only through this callback)'}`).join('; ')}. Length must be 1–1024 bytes and fit the region.`] : []),
        ...(key === '0x05' && (lowSeven === family.hostPacketKey05ControlSelector || lowSeven === family.hostPacketKey05QuerySelector)
          ? [`If the matching full selector dispatched, firmware target names for request +0x0C: ${key05Targets.map(row => `${hex(row.requestByte, 2)} ${row.firmwareName}`).join(', ')}; action names from request +0x0D or reply +0x0E: ${key05Actions.map(row => `${hex(row.requestByte, 2)} ${row.firmwareName}`).join(', ')}. These names do not identify a failed physical component.`]
          : []),
        ...(key === '0x04' && (lowSeven === family.hostPacketKey04WakeMaskWriteSelector || lowSeven === family.hostPacketKey04WakeMaskReadSelector)
          ? [`If full selector ${lowSeven} dispatched, request byte +0x0C selects EAP only when 1, otherwise SoC; logical NVS mask offsets: ${wakeMaskTargets.map(target => `${target.name} ${target.logicalNvsOffset}`).join('; ')}${lowSeven === family.hostPacketKey04WakeMaskReadSelector ? '; a zero read reply may reflect a failed read' : ''}`]
          : key === '0x04' && lowSeven === family.hostPacketKey04BootShutdownSelector
          ? [`If full selector 9 dispatched, logical NVS boot/shutdown offsets: ${powerCounterTargets.map(target => `${target.name} ${target.bootCountOffset}/${target.shutdownCountOffset}`).join('; ')}; ACDC may return zero under its gate or after read failure`]
          : key === '0x04' && lowSeven === family.hostPacketKey04OperatingTimeSelector
          ? [`If full selector 10 dispatched, logical NVS operating-time offsets: ${powerCounterTargets.map(target => `${target.name} ${target.operatingTimeOffset}`).join('; ')}; ACDC may return zero under its gate or after read failure`]
          : []),
      ];
    }
    case 'usb_c_fault_or_template': {
      const code = value.toString(16).toUpperCase();
      if (packageEvents[code] || code === cc.code) return usbUpdateDetails(code);
      if (pdEvents[code]) return pdEventDetails(code);
      const mapping = muxEvents[code];
      if (mapping) {
        const {event, key, versions} = mapping;
        const name = key === 'C091' ? 'USB/DP mux · Ariel Crossbar' : 'SBU/AUX mux';
        const details = [
          `${name} · event ${event} · logger instance ${hex(payload & 0xFF, 2)} (${key})`,
          `Mapped in ${versions.length} reviewed EMC versions from ${versions[0]} to ${versions.at(-1)}.`,
        ];
        if (event === '0xA0050001') {
          details.push('A successful register 0x0B read with a high nibble other than 0 or 5 stops driver selection.',
            'In reviewed builds from 1.12.1, all detection transfers failing can produce the same code.');
        }
        details.push(muxTriggers[code]);
        return details;
      }
      const lowNibble = payload & 0xF;
      const faultShape = lowNibble === 0xE || lowNibble === 0xF;
      const {loggerInstance, projectionMultiplicity} = pd.duplicates.inputs;
      const templateByte = payload >>> 8;
      const subtype = templateByte === 0x4E ? 2 : templateByte === 0x3F ? 3 : null;
      const fallback = templateByte === 0x4F;
      const details: string[] = [];
      if (faultShape) {
        details.push(`Fault projection candidate: raw status bits 11–0 = ${hex(payload >>> 4, 3)}`);
        const low = payload >>> 4;
        details.push(lowNibble === 0xE
          ? `Final register 0x00 reading on this path · ${hex(low, 4)} (upper nibble zero).`
          : `Final register 0x00 reading on this path · ${projectionMultiplicity.F} possibilities from ${hex(0x1000 | low, 4)} to ${hex(0xF000 | low, 4)} in steps of 0x1000. All three reads had a nonzero upper nibble.`);
        details.push(pdInterruptBits(payload >>> 4));
        details.push('A PD event 808C3990 can precede this projection in reviewed builds from 1.10.2.',
          'A repeated event can suppress the new reading even if the register value changed.');
      }
      if (code === pdExtras.samsung) return [
        'USB-C PD extra · logger instance 0x90. EMC 1.6.0 checks the nested byte at +4 only.',
        `The ${samsung.name} descriptor has type 1. In reviewed builds from 1.10.2 the same template requires IC subtype 2. A zero word at ${pdExtras.subtypeRegister} selects it.`,
      ];
      if (code === pdExtras.subtype1) return [
        'USB-C PD extra · logger instance 0x90 · IC subtype 3 in reviewed builds from 1.10.2.',
        `The ${samsung.name} descriptor selects this subtype when the word at ${pdExtras.subtypeRegister} is 1. Its physical meaning remains unknown.`,
      ];
      if (code === pdExtras.richtek) return [
        'USB-C PD extra · logger instance 0x90 · nested byte at +4 differs from 1 in reviewed builds from 1.6.0.',
        `The ${richtek.name} descriptor has type 2. Other values can take the same path, so the code cannot confirm a fitted part.`,
      ];
      if (subtype !== null || fallback) {
        const initialized = hex(((value & 0xFFFFFF00) | Number(loggerInstance)) >>> 0, 8);
        const template = fallback ? 'fallback' : `subtype ${subtype}`;
        details.push(`The ${template} template gives ${initialized} at PD instance ${loggerInstance}. Matching ${code} would require unverified instance ${hex(payload & 0xFF, 2)}.`);
      }
      if (!details.length) details.push('No recovered USB-C constructor matches this payload');
      return details;
    }
    default:
      return [];
  }
}

function hardwareDetails(family: ParameterFamily, value: number): string[] {
  const details: string[] = [];
  details.push(...family.spiClientDetails);
  if (hex(value,8).slice(2) === packageReads.code) {
    const wiring = packageReads.wiring;
    details.push(wiring.package, ...wiring.series, wiring.pulls, wiring.route);
  }
  // A broad registry match alone does not establish this notification route.
  if (family.decoder === 'signed_temperature' ||
      (family.decoder === 'fw1_watchdog_nibbles' && (value & 0xFF00) === 0)) {
    details.push(...family.fcHardware);
  }
  const chuck = family.driveChuck;
  if (chuck && [chuck.header, chuck.stateHeader].includes(hex(value,8).slice(2))) {
    details.push(
      `Disc chuck · GPIO a[${chuck.index}] matches ${chuck.signal} on EDM-010, IC5006 ${chuck.ball} to CN5402 pin ${chuck.pin}. Live routing is unverified.`,
      `After ${chuck.samples} stable samples in replay, low posted ${chuck.labels[0]} and high posted ${chuck.labels[1]}. Queued messages can leave the manager flag out of sync with the input. The header cannot establish disc position.`);
  }
  if (family.decoder === 'host_packet_header' && hex(value,8) === '0x808EB502') {
    const pin = family.hostPacketKey02TracedCases[53];
    if (pin) details.push(
      `${pin.board} · ${pin.signal} connects IC5006 ${pin.hostBall} to wireless module IC5203 ${pin.moduleBall} (${pin.moduleLabel}).`,
      'Live pin routing is unverified. Last Seq 217B clears Bluetooth wake notification status independently of this sample.');
  }
  if (family.decoder === 'host_packet_header' && catalog.buzzer.headers.includes(hex(value,8).slice(2))) {
    const h = catalog.buzzer.hardware;
    details.push(
      `${h.boards.join(' and ')} schematics · ${h.ic} ${h.pin} carries ${h.signal} to ${h.component}. ${h.resistor} connects the signal to ground.`,
      'The EDM-010 boardview confirms the signal at E12. The fitted buzzer and active PWM route remain unverified.');
  }
  if (family.decoder === 'host_packet_header' && catalog.cpBox.headers.slice(0,2).includes(hex(value,8).slice(2))) {
    const s = expander.schematic;
    details.push(
      `PSQ ${expander.step} · ${catalog.cpBox.detect} uses GPIO ${expander.gpio}. High initializes CPBOX state. Low selects devkit expander setup. The header omits the sampled level.`,
      `${s.boards.join(' and ')} · ${s.ic} ${s.ball} is labeled ${s.signal}. The ${expander.board} boardview connects it to pad ${expander.pads[0]} of a 26-pad footprint. Fitting and live pin routing remain unverified.`);
  }
  if (family.code === 'C00E0000' && hex(value & 0xffff,4).slice(2) in expander.examples) {
    const s = expander.schematic;
    details.push(
      `On ${expander.versions.length} reviewed EMC versions, GPIO ${expander.gpio} low selects controller ${expander.controller} for devkit expander setup. The same ${catalog.cpBox.detect} input high initializes CPBOX state instead.`,
      `${s.boards.join(' and ')} · ${s.ic} ${s.ball} carries ${s.signal}. ${s.option} is marked ${s.marking}.`,
      `${expander.board} boardview · One 26-pad footprint carries detect, GP_I2C_SDA and GP_I2C_SCL on pads ${expander.pads.join(', ')} respectively. Expander placement and live bus routing remain unverified.`);
  }
  if (family.bluetoothHardware.length) details.push(...family.bluetoothHardware);
  if (family.monitorDetails.length) details.push(...family.monitorDetails);
  if (family.boardScope) details.push(`Board scope: ${family.boardScope}`);
  if (family.bdSnapshotLeads.length && (value & 0x7F)) {
    details.push('Set bits · EDM-010 and EDM-020 schematics · GPIO to pad mapping inferred');
    family.bdSnapshotLeads.forEach((lead, bit) => {
      if (value & (1 << bit)) details.push(lead);
    });
  }
  if (family.decoder === 'thermal_event') {
    const sourceId = hex(value & 0xFFFF, 2);
    const input = family.thermalInputDetails.find(row => row.sourceId === sourceId);
    if (input) details.push(...input.details);
    const lead = family.thermalHardwareLeads.find(row => row.sourceId === sourceId);
    if (lead) {
      details.push(`EDM-010 with installed EMC 1.10.2: ${lead.sourceName} samples firmware ADC channel ${lead.firmwareAdcChannel} (controller 0x5F033000)`);
      details.push(`Schematic lead: IC5006 ${lead.schematicPadCandidate} ball ${lead.schematicBall} carries ${lead.schematicNet} to ${lead.schematicEndpoint}; firmware channel-to-pad electrical join unverified`);
    }
  }
  if (family.decoder === 'gddr6_bitmap') {
    for (const bank of family.gddr6Packages) {
      if (value & (1 << bank.bit)) details.push(`Bank ${bank.bank}: ${bank.reference} (A/B chassis)`);
    }
  } else if (family.component) {
    details.push(`Component: ${family.component}`);
    if (family.nets.length) details.push(`Nets: ${family.nets.join(', ')}`);
  }
  if (family.code === 'C00D0000') {
    details.push('Salina · PSQ 2177 uses NVS 0910–091A. Titania uses 090F at 217A. The settings are separate from the error suffix.');
  }
  if ((family.code === '80940000' || family.code === '80910000') && (value & 0xFFFF)) {
    const path = catalog.accessStatus.i2cTrace.pmic.paths.find(p => family.code.startsWith(p.family))!;
    details.push(`Compare I²C trace rows with operand ${path.operand} and selectors ${path.selectors.join(' then ')}. An OK row can follow a retry. A matching success can fold into an older NG row. After a final readiness timeout, a successful retry supplies the status byte even if the first attempt already received data.`);
  }
  if (family.code === '80940000') {
    if (value === 0x80941000) {
      const {distinct, shared} = catalog.accessStatus.pmicSettings;
      details.push(`One comparison image labeled EDM-053 contained ${distinct} distinct records at 21D3. The other copy repeated ${shared}. The image history and meaning of register 01 bit 4 are unverified.`);
    }
    details.push('EDM-010 boardview · IC7002 RESETB pin 5 connects through R5061 to IC5006 T18. The seven supply paths do not identify a failed rail from these bytes.');
  }
  if (family.sharedSchematicNetContext) details.push(family.sharedSchematicNetContext);
  if (family.code === 'C0160000' || family.code === '80910000') {
    const {rails, inputs} = catalog.accessStatus.nand;
    const id = hex(catalog.accessStatus.pdPads.controllerIds[4], 2);
    details.push(`Peripheral ID ${id} matches i2c4 in four reviewed firmware versions. All 13 images pair that ID with controller 4. The ID comes from the firmware descriptor and cannot be read from the error suffix.`);
    details.push(`PSQ ${catalog.accessStatus.gpStartup.setup} configures A60/A61. EDM-010 and EDM-020 label these IC5006 pins N9/N10 as GP_I2C_SDA/SCL. The active route from controller 4 remains unverified.`);
    details.push(
      `IC7501 RT5127GQW design on EDM-010 and EDM-020 · ${rails.join(', ')}.`,
      'IC7501 pin 13 shares the VCC net and pin 3 shares the VCCQ net of IC4201–IC4206. The code cannot identify a failed rail or NAND package.',
    );
    if (family.code === 'C0160000' && [2, 0x303, 0x8000].includes(value & 0xffff)) {
      details.push(
        `Possible PSQ 217A inputs by schematic label · IC5006 ${inputs.join(' and ')}.`,
        'The EDM-010 NAND DETECT table uses R5154 and R5155. The record cannot establish their population or the power-on order.',
      );
    }
  }
  if (family.firmwareAddressOperand) {
    details.push(`Firmware I²C address operand: ${family.firmwareAddressOperand} (object metadata, not code payload or a verified physical bus number)`);
  }
  if (family.vrmController) {
    const vrm = family.vrmController;
    if (family.vrmStatuses) {
      details.push(`VRM object in 11 reviewed EMC versions uses I²C controller ${vrm.controllerIndex} (MMIO ${vrm.mmio}), address ${vrm.address7Bit} (7-bit), write ${vrm.writeForm}, read ${vrm.readForm}.`);
    } else {
      details.push(`VRM object in 11 EMC versions · I²C controller ${vrm.controllerIndex} · address ${vrm.address7Bit} (7-bit) · write operand ${vrm.writeForm}`);
      details.push('The digital signal match does not establish the identity of the I²C responder.');
    }
    details.push('EDM-010 and EDM-020 schematic candidate IC7301 uses SOC_I2C_SDA/SCL. Its XDPE14286 designation differs from firmware XDPE10281. Physical mapping unverified.');
  }
  if (family.mainSocController || family.vrmController) {
    details.push('EDM-010 boardview and schematic agree that IC1002 and IC7301 share these lines. IC7301 schematic pins 9 and 10 carry SDA and SCL. The code cannot isolate either device.');
  }
  if (family.sbtsiEvents && sbtsiPhase(family, value)) {
    const { interrupt, eventGroup, statusRegister, maskRegister } = family.sbtsiEvents;
    details.push(`Controller 3 interrupt ${interrupt} can post bits 1 and 0 to event group ${eventGroup} from status ${statusRegister} masked by ${maskRegister}. The events may arrive separately.`);
  }
  if (family.mainSocController) {
    const { firmwareControllerIndex, controllerMmioBase, schematicLead, transferAddress1260 } = family.mainSocController;
    const address = transferAddress1260;
    details.push(`EMC 1.26.0 I²C address ${address.address7Bit} (7-bit), write ${address.writeForm}, read ${address.readForm} (firmware operands, unverified on wire)`);
    details.push(`Firmware I²C controller index ${firmwareControllerIndex}, MMIO ${controllerMmioBase} (11 reviewed EMC versions)`);
    details.push(`Schematic candidate for ${schematicLead.boards.join(' and ')} — ${schematicLead.component} ${schematicLead.sda} and ${schematicLead.scl}. Controller-to-pad mapping unverified.`);
  }
  if (family.firmwareAddressTrace) {
    const trace = family.firmwareAddressTrace;
    details.push(`Firmware address bits 7–1: ${trace.addressField7Bit}; read form: ${trace.readFormByte} (retail EMC 1.26.0 object metadata)`);
    details.push(`Firmware I²C controller index ${trace.firmwareControllerIndex}, MMIO ${trace.controllerMmioBase} (physical board bus/net mapping unverified)`);
  }
  if (family.i2cAddressCandidates.length) {
    details.push('I²C address operands are firmware object metadata, not bits encoded in this error code');
    if (family.i2cAddressCandidates.length > 1) details.push('This code does not identify which I²C object was selected');
    const controllers = new Set(family.i2cAddressCandidates.map(candidate =>
      `${candidate.firmwareControllerIndex}/${candidate.controllerMmioBase}`));
    if (controllers.size === 1) {
      const candidate = family.i2cAddressCandidates[0];
      details.push(`Firmware I²C controller index ${candidate.firmwareControllerIndex}, MMIO ${candidate.controllerMmioBase} (retail EMC 1.26.0 object metadata; physical board bus/net unverified)`);
    }
  }
  details.push(...family.potentiometerDetails);
  if (family.potentiometerDetails.length) {
    for (const site of catalog.accessStatus.potCopper.sites) {
      details.push(`${site.site} pin 2 · IC1002 ${site.processorBall} sense. Pin 3 · ${site.feedback} pin 4 feedback. ${site.coil} · ${site.rail}.`);
    }
    details.push('The 1.35 V rail serves all eight GDDR6 packages. The 0.85 V rail serves the processor. The code selects neither rail nor a RAM bank.');
  }
  for (const candidate of family.i2cAddressCandidates) {
    details.push(`PSQ ${candidate.psqOperations.join('/')} ${candidate.object}: firmware I²C address operand ${candidate.operand} (write form; bits 7–1 ${candidate.addressField7Bit}, read form ${candidate.readFormByte}; retail EMC 1.26.0; physical board bus/net mapping unverified)`);
  }
  return details;
}

const workerPolicies = catalog.workerPolicies.map(row => ({
  ...row, base: Number.parseInt(row.code,16), bits: Number.parseInt(row.mask,16),
}));

function policyProfiles(code: string, familyMask?: string) {
  const value = Number.parseInt(code,16);
  // Exact 80830000 and the later 8083 mask describe disjoint firmware sets.
  const groups = new Map<string, NonNullable<CodeEntry['workerPolicies']>[number]>();
  for (const row of workerPolicies) {
    if ((familyMask && row.mask !== familyMask) || ((value & row.bits) >>> 0) !== row.base) continue;
    for (const profile of row.profiles) {
      const key = profile.policy + profile.wait;
      const previous = groups.get(key);
      if (!previous) groups.set(key, {...profile, versions: [...profile.versions]});
      else previous.versions.push(...profile.versions);
    }
  }
  for (const group of groups.values()) {
    group.versions.sort((a,b) => a.localeCompare(b,'en',{numeric:true}));
  }
  return groups.size ? [...groups.values()] : undefined;
}

const pairedExamples = {...catalog.accessStatus.pmicInterrupts.examples, ...catalog.accessStatus.pmicInterrupts.waits};

function pairedPmicRead(entry: CodeEntry): CodeEntry {
  const irq = catalog.accessStatus.pmicInterrupts;
  const prefix = entry.code.slice(0,4);
  const path = irq.paths[prefix as keyof typeof irq.paths];
  const suffix = entry.code.slice(4);
  const example = pairedExamples[suffix as keyof typeof pairedExamples];
  if (!path || !example) return entry;
  const phase = example.phase === 'selector' ? 'sending the register selector' : 'receiving register data';
  const note = 'samples' in example
    ? `Interrupt samples (hex) · ${example.samples.map(seq=>seq.join(' → ')).join(' or ')}. The code cannot identify the sample, register or physical line.`
    : [
      example.requested === '01'
        ? 'After interrupt 02, the follow-up wait for 01 failed.'
        : `The phase wait for mask ${example.requested} failed.${example.prior.length > 1 ? ' This can also happen after interrupt 20 repeats the wait.' : ''}`,
      'Expiry and immediate rejection produced the same code. A forced control flag did too. The code cannot establish a timeout or a faulty line.',
    ].join(' ');
  return {...entry, source: `${entry.source} · ${irq.source}`,
    parameterDetails: [...(entry.parameterDetails ?? []),
      `Controller 4 replay · EMC ${irq.versions.join(' and ')} · PSQ ${path.step} can queue 0x${example.raw} while ${phase} for either register ${path.registers.join(' or ')}.`,
      note,
      `On this path two failed attempts can report ${entry.code} twice and trigger ${irq.fallback}. A successful retry can add ${prefix}${irq.retry} and still allow a nonzero ${path.status} status pair.`,
    ]};
}

function profileWriteEvidence(entry: CodeEntry): CodeEntry {
  const prefix = entry.code.slice(0, 4);
  const suffix = entry.code.slice(4);
  const pot = prefix === 'C011';
  const base = pot ? {...entry, source: entry.source+' · '+catalog.accessStatus.potCopper.source} : entry;
  const reports = pot ? backup.writes.reports : backup.redriver.reports;
  const report = Object.entries(reports).find(([code]) => code === entry.code)?.[1];
  const readiness = suffix === '0002' || suffix === '0302';
  const byteEvent = suffix === '0315' || suffix === '0303';
  if (!report && !readiness && !byteEvent) return base;
  const scope = `Patched backup only (EMC reply ${backup.version}, slot inventory ${backup.slotVersion}).`;
  const details = report ? [
    `${scope} Controller 4 returned 0x${report.controllerResult} and the driver reported 0x${report.driverStatus}. ${report.condition}`,
    pot ? `Each PSQ step (${backup.writes.steps.join(' / ')}) can produce ${entry.code}. The target and board remain unknown.`
        : `PSQ ${backup.redriver.step} · Any of the seven redriver writes (${backup.redriver.registers.join(', ')}) can produce ${entry.code}. The code identifies neither the register nor a fitted part.`,
  ] : [scope];
  if (readiness) details.push(`The same readiness test produced ${prefix}0002 in the 11 primary versions and ${prefix}0302 in the backup.`);
  if (byteEvent) details.push(`Event 08 on either byte produced ${prefix}0315 in the 11 primary versions and ${prefix}0303 in the backup.`);
  if (suffix === '0312') details.push('In the backup, even a combined event 0A requests the extra wait. Event 0B skips it.');
  return {...base, source: base.source+' · '+backup.writes.source,
    parameterDetails: [...(base.parameterDetails ?? []), ...details]};
}

export function lookupErrorManagerCode(input: string): CodeEntry | undefined {
  const code = input.trim().replace(/^0x/i, '').toUpperCase();
  if (!/^[\dA-F]{8}$/.test(code)) return undefined;
  const decodedCode = decodeErrorManagerCode(code);
  const backup = catalog.backupInputs;
  const reviewed = backup.exact.includes(code) || backup.families.includes(code.slice(0, 4));
  const base = decodedCode && reviewed ? {
    ...decodedCode,
    source: decodedCode.source + ' · ' + backup.source,
    limitations: [...(decodedCode.limitations ?? []),
      'In the patched backup, only a caller-supplied word matched this entry among the reviewed diagnostic paths. The original trigger remains unknown.'],
  } : decodedCode;
  const decodedBase = base && pairedPmicRead(base);
  const result = decodedBase && (code.startsWith('C011') || code.startsWith('C015'))
    ? profileWriteEvidence(decodedBase) : decodedBase;
  const match = result && catalog.observedUartWords.includes(code)
    ? {...result, uartEvidence: 'Exact code observed in a retained UART errlog. Firmware and board unverified.'}
    : result;
  const recordCheck = catalog.recordChecks[code as keyof typeof catalog.recordChecks];
  const decoded = match && recordCheck ? {...match, recordCheck} : match;
  const history = catalog.accessStatus.i2cHistory;
  let entry = decoded && code.endsWith('0000') && historyDetails(code.slice(0, 4)).length > 0
    ? {...decoded, source: `${decoded.source} · ${history.source} · ${history.dump.source} · ${history.queues.source} · ${history.save.source}`} : decoded;
  if (!entry) return undefined;
  const examples = namedAccessResults[code];
  const isAccess = entry.scope === accessClasses.get(code.slice(0, 4))?.scope;
  if (entry.scope !== emcScope && !isAccess) return entry;
  if (accessVersions[code.slice(0,4)] && hasBufferedSuffix(parseInt(code.slice(4),16))) {
    entry = {...entry, source: entry.source+' · '+catalog.accessStatus.suffixes.source};
  }
  const readiness = catalog.accessStatus.readiness;
  const namedController = Object.hasOwn(readiness.controllers, code.slice(0,4)) &&
    [readiness.timeoutSuffix, readiness.recoveredSuffix].includes(code.slice(4));
  if (namedController || code.startsWith('C016') || code.startsWith('8091')) {
    entry = {...entry, source: entry.source+' · '+catalog.accessStatus.pdPads.source};
  }
  const sensorDetails = sensorReadDetails(code);
  if (sensorDetails.length) entry = {
    ...entry, parameterDetails: [...(entry.parameterDetails ?? []), ...sensorDetails],
    source: entry.source+' · '+catalog.accessStatus.i2cTrace.sbtsi.recovery.source,
  };
  const readDetails = pmicRecoveryDetails(code);
  if (readDetails.length) entry = {
    ...entry, parameterDetails: [...(entry.parameterDetails ?? []), ...readDetails],
    source: entry.source+' · '+catalog.accessStatus.i2cTrace.pmic.recovery.source,
  };
  const writeDetails = controllerWriteDetails(code);
  if (writeDetails.length) entry = {
    ...entry, parameterDetails: [...(entry.parameterDetails ?? []), ...writeDetails],
    source: [entry.source, catalog.accessStatus.gpWrites.source,
      catalog.accessStatus.gpWrites.events.source].join(' · '),
  };
  const profiles = entry.scope === emcScope ? policyProfiles(code) : undefined;
  if (examples) {
    const results = examples.map(({raw, coverage}) => `0x${raw} in ${coverage}`).join(' and ');
    const aliases = code === 'C011FFFE'
      ? ' All three AD5272 keys gave this result. The two MAX5395 keys appear only in later reviewed builds.'
      : '';
    return {...entry, workerPolicies: profiles,
      evidence: `${entry.evidence} Offline replay reproduced this code from synchronous status ${results}.${aliases} The original input remains unknown.`,
      source: `${entry.source} · EMC diagnostic name tables and indexed reply replay`};
  }
  return profiles ? {...entry, workerPolicies: profiles} : entry;
}

function decodeErrorManagerCode(code: string): CodeEntry | undefined {
  const candidate = exactCodes.get(code);
  // A motherboard test can share an E1 word. Its metadata belongs only to that test.
  const exact = candidate?.scope === 'Motherboard diagnostics' ? undefined : candidate;
  const family = findEmcFamily(code);
  const parameter = parameterFamilies.find(item =>
    ((Number.parseInt(code, 16) & Number.parseInt(item.mask, 16)) >>> 0) === Number.parseInt(item.code, 16));
  if (parameter?.decoder === 'interconnect_status' && family) return sonicsEntry(parameter, code, exact);
  if (parameter && (exact?.scope === emcScope || family || parameter.code === '80801100')) {
    const value = Number.parseInt(code, 16);
    if (parameter.decoder === 'thermal_event' &&
        !parameter.thermalInputDetails.some(row => row.sourceId === hex(value & 0xFFFF, 2))) {
      return {code, mask: parameter.mask, scope: emcScope, publicCode: exact?.publicCode ?? '',
        label: parameter.label, confidence: 'Format-backed', source: parameter.source,
        evidence: 'The registry mask matches. No reviewed thermal scanner uses this source ID.',
        parameterDetails: parameterDetails(parameter, value), hardwareDetails: [],
        limitations: ['The source and physical endpoint are unknown.']};
    }
    if (parameter.decoder === 'host_handshake_bits' && (value & 0xF0)) {
      return {code, mask: parameter.mask, scope: emcScope, publicCode: '',
        label: 'Host handshake family · outside reviewed range', confidence: 'Format-backed',
        evidence: 'The registry mask matches. The reviewed firmware only produces 808E0100 through 808E010F here.',
        source: parameter.source, limitations: parameter.unknowns,
        parameterDetails: [`Unassigned low-byte bits: ${hex(value & 0xF0, 2)}`, `Raw low byte · ${hex(value & 0xFF, 2)}`]};
    }
    if (parameter.decoder === 'slog_category_count' &&
        ((value & 0xF000) > 0x6000 || (value & 0xFFF) === 0 || (value & 0xFFF) > 256)) {
      return {code, mask: parameter.mask, scope: emcScope, publicCode: exact?.publicCode ?? '',
        label: parameter.label, confidence: 'Format-backed', source: parameter.source,
        evidence: 'The registry mask matches. The reviewed boot SLOG parser cannot emit this combination.',
        parameterDetails: parameterDetails(parameter, value), limitations: parameter.unknowns};
    }
    if (parameter.decoder === 'firmware_integrity') {
      const result = inspectionDetails(value);
      if (result.outside) return {
        code, mask: parameter.mask, scope: emcScope, publicCode: '',
        label: 'E4 family · outside reviewed inspection results', confidence: 'Format-backed',
        source: parameter.source, parameterDetails: result.details,
        evidence: 'The registry mask matches. The address and flag interpretation remains unverified for this word.',
        limitations: ['No block address or hardware diagnosis established.', ...parameter.unknowns],
      };
    }
    if (parameter.decoder === 'translated_b6' && (value & 0xFFFF) >= 0x2000 && (value & 0xFFFF) < 0xF000) {
      return {code, mask: parameter.mask, scope: emcScope, publicCode: '',
        label: '8086 family · unresolved payload', confidence: 'Format-backed',
        evidence: 'Only the registry mask is verified for this value.',
        source: parameter.source, parameterDetails: parameterDetails(parameter, value),
        limitations: parameter.unknowns};
    }
    if (code === '80940000' || code === '80910000') {
      return {code, mask: parameter.mask, scope: emcScope, publicCode: '',
        label: code === '80940000' ? 'Main SoC PMIC family · zero payload' : 'Titania PMIC family · zero payload', confidence: 'Format-backed',
        evidence: 'The registry mask matches. The reviewed status handler cannot emit this word.',
        source: parameter.source, parameterDetails: parameterDetails(parameter, value),
        limitations: ['The origin of a zero payload is unresolved.']};
    }
    return {
      ...(exact ?? family), code, mask: exact ? undefined : parameter.mask,
      label: code === '80830000' ? 'Power-sequence report (firmware-dependent)' : parameter.label,
      confidence: parameter.confidence as CodeEntry['confidence'],
      evidence: parameter.evidence,
      source: (parameter.code === '808D0000' && catalog.backupInputs.slots.includes(value & 0xFFFF)
        ? catalog.backupInputs.source+' · ' : '') +
        (['signed_temperature','slog_category_count'].includes(parameter.decoder) ? catalog.fcDiagnostics.source+' · ' : '') +
        (['80910000','80940000'].includes(parameter.code) ? catalog.accessStatus.i2cTrace.pmic.source+' · '+catalog.accessStatus.i2cTrace.pmic.recovery.source+' · ' : '') +
        (catalog.accessStatus.i2cTrace.sbtsi.access.includes(code) ? catalog.accessStatus.i2cTrace.sbtsi.source+' · ' : '') +
        (['C0110000','C0150000'].includes(parameter.code) ? catalog.accessStatus.i2cTrace.rail.source+' · ' : '') +
        (parameter.decoder === 'usb_c_fault_or_template' ? pd.duplicates.inputs.source+' · ' : '') + (
        parameter.decoder === 'usb_c_fault_or_template' &&
          (pdEvents[code] || (value & 0xF) >= 0xE) ? pd.duplicates.source+' · ' : '') + (
        pdEvents[code]?.status5C || code === pd.detail.default || pd.detail.excluded.includes(code)
          ? pd.detail.source+' · ' : '') + (
        parameter.decoder === 'gddr6_bitmap' && (value & 0xFF)
        ? `${parameter.source} · research/ErrorManager/evidence/gddr6-breakout.md` :
        parameter.decoder === 'slog_category_count'
        ? `${parameter.source} · ${catalog.bootReads.source} · ${catalog.bootDiagnostics.source} · ${catalog.bootDiagnostics.window.spm.source} · ${catalog.bootDiagnostics.window.selector.source} · ${catalog.bootDiagnostics.delivery.source} · ${catalog.bootDiagnostics.flags.source} · ${catalog.bootDiagnostics.events.source} · ${catalog.bootShutdown.source} · ${catalog.powerEvents.source}` :
        catalog.bootReads.reports.includes(code)
        ? `${parameter.source} · ${catalog.bootReads.source}` :
        code === catalog.statusNotification.code ? parameter.source+' · '+catalog.statusNotification.source :
        fanPacketDetails(code).length ? `${parameter.source} · ${catalog.fanPackets.source}` :
        catalog.fanModes.headers.includes(code) ? `${parameter.source} · ${catalog.fanModes.source}` :
        catalog.fanFeedback.headers.includes(code) ? `${parameter.source} · ${catalog.fanQueries.source} · ${catalog.fanFeedback.source}` :
        catalog.fanQueries.headers.includes(code) ? `${parameter.source} · ${catalog.fanQueries.source}` :
        catalog.buzzer.headers.includes(code) ? `${parameter.source} · ${catalog.buzzer.source} · ${catalog.buzzer.causeSource}` :
        catalog.cpBox.headers.includes(code) ? `${parameter.source} · ${catalog.cpBox.source} · ${catalog.cpBox.startupSource}` :
        parameter.code === 'C00E0000' && code.slice(4) in expander.examples ? `${parameter.source} · ${catalog.cpBox.startupSource}` :
        code === usbcConnection.code ? `${[parameter.source, usbcConnection.source, pdSnapshot?.source].filter(Boolean).join(' · ')}` :
        code === ccCurrent.code ? `${parameter.source} · ${ccCurrent.source}` :
        code === ccQuery.code ? `${parameter.source} · ${ccQuery.source} · ${ccCurrent.source}` :
        code === packageReads.code ? `${usbUpdate.source} · ${packageReads.source} · ${packageReads.waits.source} · ${packageReads.wiring.source}` :
        code === cc.code ? `${usbUpdate.source} · ${usbUpdate.setup.source}` :
        packageEvents[code] ? usbUpdate.source :
        code === usbUpdate.mismatch ? `${pd.source} · ${usbUpdate.source} · ${pdIdentity.source}` :
        code === pd.waitPath.code ? `${pd.source} · ${pd.waitPath.source} · ${pdIdentity.source}` :
        code === pdIdentity.unknownPair ? `${pd.source} · ${pdIdentity.source} · ${pdIdentity.boardSource}` :
        [pdIdentity.integrityError,pdExtras.samsung,pdExtras.subtype1,pdExtras.richtek].includes(code) ? `${pd.source} · ${pdIdentity.source}` :
        code === pd.replyCheck.code ? `${[pd.source, pd.flags.source, pdIdentity.source, pdSnapshot?.source].filter(Boolean).join(' · ')}` :
        muxEvents[code] ? `${mux.source} · ${mux.stateSource}` :
        code === pd.deadline.code ? `${pd.source} · ${pd.modes.source} · ${pd.deadline.source} · ${pd.deadline.write.source}` :
        code === pd.flags.code ? `${pd.source} · ${pd.flags.source} · ${pd.deadline.source} · ${pd.flags.retry.source} · ${pd.flags.precedence.source} · ${pd.flags.deviceProducer.source} · ${pd.flags.deviceVdm.source} · ${pd.flags.deviceBuilder.source}` :
        modeCodes.has(code) || pdEvents[code]?.status5C ? `${pd.source} · ${pd.modes.source}` :
        code === pd.flags.fallback ? `${pd.source} · ${pd.flags.source} · ${pd.flags.retry.source} · ${pd.flags.precedence.source}` :
        parameter.decoder === 'usb_c_fault_or_template' && (value & 0xF) >= 0xE ? `${parameter.source} · ${pd.flags.source} · ${pd.deadline.source} · ${pdIdentity.source}` :
        pdEvents[code] ? pd.source : parameter.source),
      scope: emcScope,
      publicCode: exact?.publicCode ?? '',
      parameterDetails: parameterDetails(parameter, value),
      hardwareDetails: hardwareDetails(parameter, value),
      memoryBanks: parameter.decoder === 'gddr6_bitmap'
        ? parameter.gddr6Packages.map(bank => ({...bank, supply: parameter.gddr6Supply!, reported: Boolean(value & (1 << bank.bit))}))
        : undefined,
      firmwareObjects: family?.firmwareObjects,
      limitations: parameter.unknowns,
    } satisfies CodeEntry;
  }
  if (!family) {
    const access = accessEntry(code, exact);
    if (access) return access;
  }
  if (exact?.scope === emcScope || exact?.scope === 'Kernel / libc') {
    return family?.firmwareObjects?.length ? {...exact, firmwareObjects: family.firmwareObjects} : exact;
  }
  if (!family) return undefined;
  const value = Number.parseInt(code, 16);
  const mask = Number.parseInt(family.mask, 16);
  const rawBits = `Uninterpreted variable bits: ${hex((value & ~mask) >>> 0, 8)}`;
  const scoped = mask === 0xFFFF0000 && backupClasses[code.slice(0, 4)];
  if (scoped) {
    const suffix = code.slice(4);
    const status = scoped.results[suffix];
    const detail = status ? [`${scoped.name} status 0x${status} maps to ${code}.`] :
      suffix === '0000' ? ['Unmapped status. The original value cannot be recovered.'] :
      [rawBits, 'This suffix is absent from the backup table.'];
    return {...family, code, parameterDetails: [
      `Patched backup only. It reports EMC ${backup.version}. The NOR slot inventory lists ${backup.slotVersion}.`,
      ...detail,
    ]};
  }
  return {
    ...family,
    code,
    parameterDetails: [rawBits],
    limitations: ['No reviewed field-level decoder is available for this family.', ...(family.limitations ?? [])],
  };
}

// The browsable table and exact-code search share the same reviewed parameter view.
export const EMC_FAMILIES = (catalog.families as (CodeEntry & {mask: string})[])
  .map(entry => ({...entry, workerPolicies: policyProfiles(entry.code, entry.mask)}));
export const EMC_FAMILY_COUNT = EMC_FAMILIES.length;
export const ERROR_CODES = [...exactCodes.values()]
  .map(entry => entry.scope === emcScope ? lookupErrorManagerCode(entry.code) ?? entry : entry)
  .sort((a, b) => a.code.localeCompare(b.code));
export const ERROR_CODE_COUNT = ERROR_CODES.length + catalog.systemCount;
