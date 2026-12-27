import { dcdcPoll, nandClose, wlanLines, thermalSteps, psqFailure, accessStatus, bootShutdown, errlogLayout, pg2Stop, powerFields, pspPoll } from '../generated/error-codes.json';
import catalog from '../generated/error-manager-context.json';
import type { ErrorRecord } from './nor';

const rtcEpochUtc = Date.UTC(2012, 0, 1);
const missingWord = 0xffff;
const missingDoubleWord = 0xffffffff;
const socPmic = accessStatus.socPmic;
const [pspSetupStep, pspPollStep] = pspPoll.steps.map(step => Number('0x' + step));
const bootRails = accessStatus.bootRails;
const railOpens = accessStatus.profiles.C011.opens.map(Number);
const railWrites = accessStatus.profiles.C011.writes.map(Number);
const factors = accessStatus.vrmFactors;
const overrides = accessStatus.vrmSetup.overrides;
const factorSteps = factors.steps.map(step => Number('0x' + step));
const mp = accessStatus.mp2988;
const mpSteps = mp.steps.map(s => Number('0x' + s));
const [mpOpen, mpClose, mpTable, mpOff, mpOn] = mpSteps;
const selectors = accessStatus.selectors;
const [setupVsel, applyVsel, setD4, clearD4] = selectors.steps.map(s => Number('0x' + s));
const pgb = accessStatus.pgb;
const [pgbFirst, pgbSecond] = pgb.steps.map(s => Number('0x' + s));
const pads = accessStatus.padSteps;
const gp = accessStatus.gpStartup;
const [salinaOpen, titaniaOpen] = gp.opens.map(step => Number('0x' + step));
const pdPads = accessStatus.pdPads;
const [pdSetup,pdOpen] = pdPads.openSteps.map(v => parseInt(v,16));
const [pdClose,pdRestore] = pdPads.readers.map(v => parseInt(v,16));
const usbPins = accessStatus.usbPads;
const usbReaders = new Set(usbPins.readers.map(Number));
const [usbSetup, ccSetup] = usbPins.setup.map(Number);
const [usbRestore, ccRestore] = usbPins.restore.map(Number);
const [usbFirst, ccFirst] = usbPins.requests['5'].map(Number);
const [usbSecond, ccSecond] = usbPins.requests['6'].map(Number);
const cc = accessStatus.usbUpdate.cc;
const [padSetup, padRestore] = pads.steps.map(Number);
const padPair = pads.socPads.map(pin => `A${pin}`).join('/');
const fatalDevices = errlogLayout.devicePower.fatal;
const psqSteps: Partial<Record<number, string>> = {
  ...catalog.psqSteps,
  ...thermalSteps.labels,
  ...wlanLines.labels,
  [dcdcPoll.step]: `Poll GPIO ${dcdcPoll.gpio} during cold boot or S3 exit`,
  [fatalDevices.step]: `Final wait in FATAL OFF (sequence ${fatalDevices.sequence})`,
  [Number('0x' + gp.setup)]: 'Initialize peripheral pads including A60/A61',
  [salinaOpen]: 'Open Salina PMIC interface',
  [titaniaOpen]: 'Open Titania PMIC interface',
  [setupVsel]: 'Prepare SoC voltage selectors A24/A25',
  [applyVsel]: 'Select SoC voltage on cold boot or S3 exit',
  [setD4]: `Conditional PGB control · set GPIO ${selectors.auxPin} · reviewed from EMC ${selectors.auxVersions[0]} · load unknown`,
  [clearD4]: `Conditional PGB control · clear GPIO ${selectors.auxPin} · reviewed from EMC ${selectors.auxVersions[0]} · load unknown`,
  [pgbFirst]: 'Main SoC PGB power-up',
  [pgbSecond]: 'Alternate Main SoC PGB power-up',
  [Number('0x' + pgb.off)]: 'Main SoC PGB power-off',
  [Number('0x' + powerFields.history.step)]: 'Bluetooth firmware setup and download',
  // Traced on every retained EMC image, including the named BtWake helpers.
  ...errlogLayout.wakeSteps,
  [pdSetup]: 'Configure PD interrupt A57 and I²C pins D16/D17',
  [pdOpen]: 'PD interface open · request 7',
  [pdClose]: 'Conditional PD interface close · request 8',
  [pdRestore]: 'Conditional PD pin restore · A57 and D16/D17',
  [usbSetup]: 'Configure USB-C pins D14/D15 on SoC reset release',
  [usbRestore]: 'Restore USB-C pins D14/D15 on power off',
  [ccSetup]: 'Configure USB-C pins D14/D15 before CC open',
  [ccRestore]: 'Restore USB-C pins D14/D15 after CC close',
  [usbFirst]: 'USB-C power delivery request 5 on SoC reset release',
  [usbSecond]: 'USB-C power delivery request 6 on power off',
  [ccFirst]: 'USB-C power delivery request 5 before CC selection',
  [ccSecond]: 'USB-C power delivery request 6 on power off',
  [Number(cc.openStep)]: 'Open USB-C CC controller interface',
  [Number(cc.closeStep)]: 'Close USB-C CC controller interface',
  [Number(cc.probeStep)]: 'Select USB-C CC controller driver',
  [padSetup]: `Configure SoC pins ${padPair} on cold boot or S3 exit`,
  [padRestore]: `Restore SoC pins ${padPair} on power off`,
  ...Object.fromEntries(Object.entries(bootRails.gpiSteps).map(([step, label]) => [
    Number('0x' + step), `${label} · configures GPIO c[5] only if /DEVIF_DET reads low`,
  ])),
  [Number('0x' + bootRails.bootStep)]: 'Sample boot inputs including GPIO c[5]',
  [railOpens[2]]: 'Open AD5272 NAND interface when enabled',
  [railWrites[2]]: 'Program AD5272 NAND voltage setting when enabled',
  [mpOpen]: 'Open MP2988 interface',
  [mpClose]: 'Close MP2988 interface',
  [mpTable]: 'Check MP2988 configuration table on cold boot',
  [mpOff]: 'Conditional MP2988 command 43 on power-off',
  [mpOn]: 'Conditional MP2988 command 43 on cold boot or S3 exit',
  [factorSteps[0]]: 'CPU VRM input check on cold boot or S3 exit',
  [factorSteps[1]]: 'Graphics VRM input check on cold boot or S3 exit',
  0x205f: `VRM override table · ${overrides.entries} entries`,
  0x218d: `Conditional VRM write to 0x${overrides.target} · reviewed from EMC ${overrides.firstWord}`,
  0x2141: 'VRM setup on cold boot or S3 exit',
  0x2142: 'VRM interface close',
  0x2060: 'Conditional VRM write to 0x311A',
  0x2061: 'Conditional VRM write to 0x301A',
  [Number(accessStatus.sbtsiSetup.step)]: 'Conditional SB-TSI register setup',
  [Number(socPmic.steps.open)]: 'Main SoC PMIC open and vendor read',
  [Number(socPmic.steps.init)]: 'Main SoC PMIC initialization',
  [Number(socPmic.steps.powerOn)]: 'Main SoC PMIC register 3 on power-up',
  [Number(socPmic.steps.powerOff)]: 'Main SoC PMIC register 3 on power-off',
  // The descriptor address in the older label belongs to EMC 1.26.0 only.
  [Number(accessStatus.clockBuffer.steps.open)]: 'PCIe Clock Buffer I2C Open',
};
const cpBoxStates: Partial<Record<number, string>> = errlogLayout.powerState.states;
const causeInfo = errlogLayout.upCause;
const upCauses = causeInfo.flags as [number, string][];
const markedCauses: [number, string][] = [...upCauses, [causeInfo.revisionBit, 'Bit 28 (firmware dependent)']];

const cecStart = errlogLayout.devicePower.startup;
const devicePower = errlogLayout.devicePower.flags as [number, string][];

const osStatus = errlogLayout.powerState.osStatus;

function osState(state: number): string {
  return osStatus.ranges.find(({first, last}) => state >= first && state <= last)?.label ?? 'Unknown OS state';
}

function describeFlags(value: number, width: number, labels: readonly (readonly [number, string])[]): string[] {
  const active = labels.filter(([bit]) => (value & (1 << bit)) !== 0).map(([, label]) => label);
  const knownMask = labels.reduce((mask, [bit]) => mask | (1 << bit), 0);
  const unknown = value & ~knownMask;
  const unknownBits = Array.from({length: width}, (_, bit) => bit).filter(bit => (unknown & (1 << bit)) !== 0);
  if (unknownBits.length) active.push(`Unknown ${unknownBits.length === 1 ? 'bit' : 'bits'} ${unknownBits.join(', ')}`);
  return active;
}

export function errlogTemperatureC(raw: number): number | null {
  if (raw === missingWord) return null;
  // Sony's viewer uses unsigned 8.8 fixed point and Python round(..., 2), which ties to even.
  const scaled = raw * 100;
  const wholeCents = Math.floor(scaled / 256);
  const remainder = scaled % 256;
  const cents = wholeCents + (remainder > 128 || (remainder === 128 && (wholeCents & 1) !== 0) ? 1 : 0);
  return cents / 100;
}

function temperature(raw: number): string {
  const value = errlogTemperatureC(raw);
  return value === null ? 'Unavailable' : `${value.toFixed(2)} °C`;
}

type RecordContext = Omit<ErrorRecord, 'Index' | 'VirtualOffset' | 'ReservedRawHex' | 'ErrorEventCode'>
  & Partial<Pick<ErrorRecord, 'ErrorEventCode'>>;

function socAverageNote(raw: number): string {
  const model = errlogLayout.temperatures.socAverage;
  if (raw === model.negativeMean) {
    return ' In replay a negative signed average became 7FFF. The displayed 128.00 °C may be a capped value.';
  }
  if (raw > model.maxSample || raw % model.stepRaw === 0) return '';
  const count = model.minimumByResidue[raw % model.stepRaw];
  return ` On the reviewed SB-TSI averaging path this fraction needs at least ${count} quarter-degree inputs. Reused readings count again.`;
}

function thermalNote(record: RecordContext) {
  const code = record.ErrorEventCode;
  const timing = errlogLayout.temperatures.timing;
  if (code === 0xC0020303 || code === 0xC0020203) {
    if (record.SocTemperatureRaw !== missingWord) {
      return 'During a failed SB-TSI poll, this record can capture the previous SoC cache before the poll updates it. The recorded value cannot confirm a fresh reading.' + socAverageNote(record.SocTemperatureRaw);
    }
    if (code === 0xC0020303 && record.PowerStateSnapshot === timing.power &&
        record.PowerSequenceStepIdRaw === timing.step && record.ExternalTemperatureRaw !== missingWord) {
      return `Unavailable SoC with 213C, FFFF0023 and Environment present matches ${timing.factoryMissing} distinct factory record and ${timing.norMissing} distinct NOR records. This pattern alone cannot identify the failed operation.`;
    }
    return 'A previous read failure, inactive source or disabled source can leave the SoC field unavailable. The code alone cannot distinguish them.';
  }
  if (code === 0x80000001 && record.SocTemperatureRaw !== missingWord) {
    return 'A valid SoC field can follow a failed poll if the cache refreshed before recording. This code does not identify the source.';
  }
  if (code === undefined || ![0x808D, 0x8095].includes(code >>> 16)) return undefined;
  const id = code & 0xffff;
  if (id !== 0 && id !== 2) return undefined;
  const source = id === 0 ? 'Main SoC' : 'Local 2';
  const field = id === 0 ? 'SoC' : 'Environment';
  const raw = id === 0 ? record.SocTemperatureRaw : record.ExternalTemperatureRaw;
  if (raw === missingWord) return `The code identifies ${source}. Its ${field} reading is unavailable.`;
  const label = id === 0 ? 'SoC' : 'Environment (Local 2)';
  const {critical} = errlogLayout.factoryRecords;
  const flag = errlogLayout.temperatures.viewerMinimumRaw;
  const below = code === 0x808D0000 && raw < flag
    ? ` ${critical.belowFlag} of ${critical.distinct} distinct factory 808D0000 records also fell below the viewer's ${flag / 256} °C flag.`
    : '';
  return `${label} cache for this source held ${temperature(raw)}. The average may differ from the reading at the event. The threshold is unknown.${below}${id === 0 ? socAverageNote(raw) : ''}`;
}

function railNote(code: number, step: number) {
  const opening = railOpens.includes(step);
  const index = (opening ? railOpens : railWrites).indexOf(step);
  const {pg2} = bootRails;
  const access = [0xc0110002, 0xc0110303, 0xc0110315].includes(code);
  if (index < 0 || (!access && code !== Number('0x' + pg2.accessFailure) &&
      code !== Number('0x' + pg2.configFailure))) return undefined;
  const gate = ['A0', 'A1', 'A2'][index];
  const data = ['24A0', '24A2', '24A4'][index];
  if (opening) {
    if (code === Number('0x' + pg2.configFailure)) {
      return `A failed read of NVS ${gate} can stop this step before the interface opens.`;
    }
    if (code === 0xc0110303 || code === 0xc0110315) {
      return 'A successful open can report an earlier C011 transmit error. This step does not send a voltage setting.';
    }
    return `A first open in sequence ${bootRails.openSequence} can time out. GPIO c[5] sampled at ${bootRails.bootStep} can affect the ${gate} gate. The record omits the pin value.` +
      (code === 0xc0110002 && index === 1 ? ' In the retained profiles, 219D opened after 219C and could release an older timeout.' : '');
  }
  if (code === Number('0x' + pg2.configFailure)) {
    const prior = index === 0 ? '' : ' Earlier steps may already have written data.';
    return `A failed read of NVS ${gate} or ${data} can stop sequence ${bootRails.writeSequence} before this write.${prior}`;
  }
  const target = index === 2 ? 'AD5272 NAND' : 'AD5272 or MAX5395';
  const consequence = code === 0xc0110002
    ? 'A readiness timeout can precede transmission.'
    : 'A failed write can stop the sequence and trigger a separate shutdown request.';
  return `Possible ${target} write using NVS ${data} during Standby to PG2 ON. ${consequence} Last Seq alone cannot identify a failed component.`;
}

function mp2988Note(code: number, step: number) {
  if (code === Number('0x' + mp.checksum)) {
    return 'This step does not check read replies. The checksum mismatch came from a separate MP2988 read. Last Seq cannot identify its command.';
  }
  if (code === Number('0x' + mp.configFailure)) {
    if (step === mpTable) {
      return `A failed NVS read at ${mp.custom}, ${mp.presence} or a table entry can stop the step. Earlier writes may already have completed.`;
    }
    const offsets = step === mpOff ? mp.powerOff : step === mpOn ? mp.powerOn : [];
    return `A failed NVS read at ${[mp.presence, ...offsets].join(' or ')} can stop this step before it accesses the MP2988.`;
  }
  const fallback = code === Number('0x' + mp.accessFailure);
  const access = [0xc0190002, 0xc0190303, 0xc0198000].includes(code);
  if (!fallback && !access) return undefined;
  if (step === mpClose) {
    return access ? 'A successful MP2988 close can deliver pending status without a new transfer.' : undefined;
  }
  if (step === mpOpen) {
    return fallback || code === 0xc0190002
      ? `A first MP2988 open can time out when NVS ${mp.presence} differs from FF. Last Seq alone cannot confirm the cause.`
      : 'Opening the MP2988 interface can report an earlier buffered status without a new transfer.';
  }
  if (step === mpTable) {
    return `Cold boot can scan ${mp.entries} MP2988 entries when ${mp.custom} is zero and ${mp.presence} differs from FF. Commands ${mp.wordCommands.join(', ')} send two data bytes. Last Seq cannot identify the selected entry.`;
  }
  const [gate, data] = step === mpOff ? mp.powerOff : mp.powerOn;
  if (step === mpOff && fallback) {
    return `In ${mp.preWriteVersions.length} reviewed versions from EMC ${mp.preWriteVersions[0]}, nine failed controller checks can stop power-off before command ${mp.sharedCommand}. This can produce 80810001 without a new C019 report.`;
  }
  return `Possible MP2988 command ${mp.sharedCommand} using NVS ${data} when ${gate} is zero and ${mp.presence} differs from FF. Last Seq cannot confirm a transfer.`;
}

// Last Seq is a separate snapshot. Never infer the step from the code alone.
type PowerContext = Omit<RecordContext, 'RtcCounterRaw' | 'SocTemperatureRaw' | 'ExternalTemperatureRaw'>;

function wakeCauseNote(record: PowerContext, system: number) {
  const {PowerUpCauseSnapshot: raw, PowerSequenceStepIdRaw: step, ErrorEventCode: code} = record;
  const {callbacks, revisionBit} = causeInfo;
  const {fatalTransition} = bootShutdown;
  const {sbtsiAc, powerCallbacks} = errlogLayout;
  if (raw === missingDoubleWord || raw >>> 29) return undefined;
  const cause = raw & ~(1 << revisionBit);
  if (system === fatalTransition.system && step === fatalTransition.step && cause === 0) {
    if (record.PowerStateSnapshot === 0xffff00f6 && raw === 0x10000000) {
      return 'The worker could capture these fields before or after shutdown cleared both wake slots. Host OS and socpowst could already be FF. An empty slot gave the same result before cleanup.';
    }
    return 'With 00F6 and 217B unchanged, the worker could read Up Cause before or after shutdown cleared both wake slots. An empty slot gave the same result before cleanup.';
  }
  if (system === sbtsiAc.busy && step === sbtsiAc.prior && code === sbtsiAc.code
      && upCauses.some(([bit]) => cause & (1 << bit))) {
    return `Wake flags appeared in ${callbacks.acWake} of ${callbacks.acTotal} selected records with this code, state and step. The AC OFF callback cleared them on EMC 1.2.3 and 1.6.0 and preserved them on nine later builds in replay. This cannot date the record.`;
  }
  const {soc, eap} = powerCallbacks.counters;
  if (system === soc.busy && cause === callbacks.resetCause) {
    return 'SoC OFF and SoC RESET share state 0015. The reset callback can set MAIN_SOC itself. This flag alone cannot confirm a reset.';
  }
  if (code === 0x80C00129 && (system === soc.busy || system === eap.busy) && cause === 0) {
    return 'During shutdown, firmware can clear both wake slots before updating the shutdown counter. Up Cause may therefore omit the original wake source.';
  }
  const {discLoaded, mergeBit} = causeInfo;
  if (cause & (1 << discLoaded.bit)) {
    const origin = cause & (1 << mergeBit)
      ? 'With EAP set, this flag can also come from the boot notification.'
      : 'In replay, an accepted DiscInsert wake request filled an empty SoC cause slot. An earlier cause survived.';
    return `Disc Loaded · Up Cause bit ${discLoaded.bit}. ${origin} The flag appears in ${discLoaded.selected} selected records from one snapshot. It cannot establish why this error occurred.`;
  }
  return undefined;
}


function fatalTransitionNote(system: number, step: number) {
  const fatal = bootShutdown.fatalTransition;
  if (system !== fatal.system || step !== fatal.step) return undefined;
  return `During the fatal transition, sequence ${fatal.sequence} can write 217B as it clears Bluetooth wake notification status. Last Seq can also be older. It cannot identify what triggered the transition.`;
}

function sequenceNote({ErrorEventCode: code, PowerSequenceStepIdRaw: step}: PowerContext) {
  if (step === dcdcPoll.step && code === dcdcPoll.report) {
    return `This report can follow ${dcdcPoll.samples} low readings at step 216D. On ${dcdcPoll.boards.join(' and ')}, ${dcdcPoll.pin} carries the shared ${dcdcPoll.signal} signal. Last Seq alone cannot confirm a timeout or identify a failed regulator.`;
  }
  if (step === fatalDevices.step && code === Number('0x' + fatalDevices.report)) {
    return `A failed read of NVS ${pads.inputs.join(' or ')} at 2168 can produce this report. Fatal shutdown continues to 2092, so delayed recording can show the final wait. The failed step is unconfirmed.`;
  }
  if (step === fatalDevices.step && code === fatalDevices.drive.code) {
    return 'Last Seq can remain at 2092 after the shutdown routine clears the low five device flags. The saved step cannot date the drive input change.';
  }
  const poll = step === pspPollStep;
  if ((step === pspSetupStep || poll) && code !== undefined) {
    const context = step === pspSetupStep ? 'PSQ 205C configures the PSP registers.' : 'PSQ 217F polls PSP register 0x' + pspPoll.register + '.';
    if (code >>> 16 === 0xc001) return `${context} Controller ${pspPoll.controller} can report an older buffered PSP status here. This step cannot identify the failed transfer.`;
    if (code === 0x80810002) {
      const offsets = pspPoll.mirrorReads[poll ? 'poll' : 'setup'];
      return `${context} A failed NVS read can give this code. The RAM read order is ${offsets.join(' → ')}. Last Seq cannot confirm which read failed.`;
    }
    if (code === 0x80810001) return `${context} A transfer error can give this generic code.` +
      (poll ? ` Reaching ${pspPoll.maxReads} reads without a terminal result is another possible trigger.` : '');
    if (poll && (code === 0x80810019 || code === 0x8081001a)) {
      const low = Object.entries(pspPoll.mismatch).find(([,result]) => result === code.toString(16).toUpperCase())?.[0];
      if (low) return `${context} On reviewed EMC 1.10.2 through 1.28.1, a changed word ending in ${low} selects this report. The record omits the full word.`;
    }
  }
  if (step === Number('0x' + pg2Stop.step)) {
    const common = `EMC saves this step before disabling IRQ ${pg2Stop.irq} and clearing its pending bit. It does not confirm a bus error.`;
    if (code === 0x80810017) return `${common} The four-byte reply can fail after a successful step.`;
    if (code !== undefined && (code >>> 16 === 0x8080 || code >>> 16 === 0x8090)) {
      const bank = code >>> 8 === 0x808011 ? ' The bank bitmap comes from the incoming reason.' : '';
      return `${common} A power request can trigger the stop before EMC selects the shutdown reason.${bank}`;
    }
    return common;
  }
  if (code !== undefined && (railOpens.includes(step) || railWrites.includes(step))) return railNote(code, step);
  if (code !== undefined && mpSteps.includes(step)) return mp2988Note(code, step);
  const expander = accessStatus.expander;
  if (step === Number('0x' + expander.step) && code === Number('0x' + expander.fallback)) {
    const setup = expander.startup;
    return `Devkit expander setup can return this fallback after an open timeout, a failure on the third configuration write or a later pin update failure. In replay, SysMain advanced from state ${setup.invokeState} to ${setup.subsequentState} despite the error. Last Seq alone cannot confirm the source.`;
  }
  const history = powerFields.history;
  if (step === Number('0x' + history.step)) {
    if (code === Number('0x' + history.fallback)) {
      return `An AC-off request can interrupt Bluetooth setup. In ${history.interrupted} distinct saved histories, status ${history.raw} matched this report by RTC and step. Each matching log had ${history.ac} immediately before it. This record alone cannot confirm an interruption or a failed module.`;
    }
    if (code === Number('0x' + history.ac)) {
      return 'Bluetooth setup was the recorded step. An AC-off request can interrupt that work. This report cannot establish a Bluetooth fault.';
    }
  }
  if ((code === 0x808A0000 || code === 0x808B00FF) && step === 0x2034) {
    return 'If PSQ 2034 completed after notification and before readout, state 1 could block the read. Last Seq cannot confirm that timing.';
  }
  const closeNote = step === parseInt(nandClose.step,16)
    ? ` Step ${nandClose.step} appears in SoC power-off sequence ${nandClose.powerOff} and NAND close sequence ${nandClose.normal}. Urgent NAND close ${nandClose.urgent} skips it. Last Seq may predate this report.`
    : '';
  if (code !== undefined && (code >>> 8) === 0x808710) {
    const seq = step.toString(16).toUpperCase();
    const { steps, ignoredSteps, ignoredWord, exceptionStep, exceptions } = powerFields.scCmd;
    if (steps.includes(seq)) {
      const suffix = code & 0xFF;
      const word = seq === exceptionStep
        ? Object.keys(exceptions).find(key => (Number('0x' + key) & 0xFF) === suffix)
        : undefined;
      const detail = word ? `This step handles ${word} separately. `
        : ignoredSteps.includes(seq) && suffix === 0x50 ? `This step ignores ${ignoredWord}. ` : '';
      return detail + 'Last Seq matches a ScCmd callback. It cannot confirm the original response word or which callback reported it.' + closeNote;
    }
  }
  if (code === 0x80810001) {
    const seq = step.toString(16).toUpperCase();
    if (powerFields.scCmd.steps.includes(seq)) {
      const {result, mapped, suppressed} = powerFields.transferTimeout;
      const route = suppressed.includes(seq)
        ? `Step ${seq} suppresses ScCmd timeout ${result} after mapping it to ${mapped}. That path cannot explain this report.`
        : `Step ${seq} can report this fallback when ScCmd timeout ${result} maps to ${mapped}.`;
      return route + ' Last Seq cannot confirm the caller. A saved command can predate the timeout.' + closeNote;
    }
  }
  const nand = accessStatus.nandStatus;
  if (step === Number(nand.step) && code !== undefined) {
    if (Object.hasOwn(nand.examples, code.toString(16).toUpperCase())) {
      return 'This step reads Titania PMIC registers 08 and 09. A pending access status can predate the step. The record cannot isolate the register.';
    }
    if (code > 0x80910000 && code <= 0x8091FFFF) {
      return `This step matches the Titania PMIC read. The FW1 watchdog and some shutdown transitions can request it when NVS ${nand.selector} is nonzero. Last Seq cannot distinguish those paths.`;
    }
    if (code === 0x80810001) return 'A failed Titania PMIC read can produce this fallback and suppress 8091 even when register 08 was nonzero. Last Seq alone cannot confirm the cause.';
  }
  if (code === Number('0x' + gp.sequence.selectorFailure)) {
    const gate = step === 0x219B ? '00A3' : step === Number(socPmic.steps.open) ? socPmic.gate
      : step === Number(accessStatus.clockBuffer.steps.open) ? accessStatus.clockBuffer.gate : undefined;
    if (gate) return `A failed NVS ${gate} read can stop I²C startup before this interface opens. Last Seq cannot confirm the cause.`;
  }
  if (step === Number(socPmic.steps.open)) {
    const [timeout, recovered] = gp.sequence.recovered.map(x => Number('0x' + x));
    if (code === timeout || code === recovered || code === Number('0x' + gp.fallback)) {
      const outcome = code === recovered
        ? 'A successful retry can follow a readiness timeout.'
        : `Both attempts can time out before any transfer, producing ${gp.sequence.repeated[0]} twice and a separate ${gp.fallback}.`;
      return `With NVS ${socPmic.gate} zero, this step opens the PMIC interface and reads register 0. ${outcome} Last Seq cannot establish the outcome.`;
    }
  }
  if (step === Number(socPmic.steps.status) && code === 0x80810001) {
    return `In the paired sequence on EMC ${nand.pairedVersions.join(', ')}, a final Main SoC PMIC read error can produce this fallback and stop before the Titania PMIC read. Last Seq alone cannot confirm the cause.`;
  }
  if (code !== undefined && Object.hasOwn(socPmic.examples, code.toString(16).toUpperCase())) {
    const {steps, gate, initAlsoRequiresZero, powerOnSource, powerOffSource} = socPmic;
    const action = step === Number(steps.open) ? 'opens the PMIC interface and reads register 0'
      : step === Number(steps.init) ? `also requires ${initAlsoRequiresZero} zero before writing registers 3–8 and, for cached E8, 0x0C`
      : step === Number(steps.powerOn) || step === Number(steps.powerOff)
        ? `writes register 3 from NVS ${step === Number(steps.powerOn) ? powerOnSource : powerOffSource} with fallback data 0x48`
      : step === Number(steps.status) ? 'reads registers 1 and 2. Successful reads with a nonzero pair can also produce 8094'
      : undefined;
    if (action) return `With NVS ${gate} zero, this step ${action}. A pending status can predate this step.`;
  }
  if (step === Number(socPmic.steps.status) && code !== undefined && code > 0x80940000 && code <= 0x8094FFFF) {
    return 'The step matches the PMIC status read. A successful retry can also leave a C01B report. These bytes cannot identify a failed rail.';
  }
  const clock = accessStatus.clockBuffer;
  if (code !== undefined && Object.hasOwn(clock.examples, code.toString(16).toUpperCase())) {
    const action = step === Number(clock.steps.open) ? 'opens the clock interface'
      : step === Number(clock.steps.close) ? 'closes the clock interface without a new data transfer'
      : step === Number(clock.steps.setting) ? `requests the clock setting ${clock.transfer} (hex) if the interface is open` : undefined;
    if (action) return `With NVS ${clock.gate} zero, this step ${action}. A pending status can predate this step. The record cannot confirm a transfer.`;
  }
  if (step === salinaOpen && (code === Number('0x' + gp.cold) || code === Number('0x' + gp.fallback))) {
    return `In ${gp.versions.length} reviewed EMC versions, a first-open timeout at ${gp.opens[0]} can stop the sequence before ${gp.opens[1]} and produce both ${gp.cold} and ${gp.fallback}. If a rail interface opened first, 2199 can instead release an older timeout. Last Seq cannot confirm a new timeout.`;
  }
  if (step === titaniaOpen && code === Number('0x' + gp.pending)) {
    return `In ${gp.versions.length} reviewed EMC versions, a successful ${gp.opens[0]} leaves controller 4 open. Step ${gp.opens[1]} can report an earlier buffered timeout without checking readiness again. Last Seq cannot date the timeout.`;
  }
  if (step === 0x217A && (code === 0xC0160002 || code === 0xC0160303 || code === 0xC0168000)) {
    const pairs = accessStatus.nand.writes;
    return `If enabled, this step samples GPIO A24 and A25. Levels 00 select ${pairs['00'].join(' then ')}, 01 select ${pairs['01'].join(' then ')} (hex). A high A24 skips both writes. The record does not contain the sampled levels or confirm a write.`;
  }
  if (step === 0x2070 && code === 0xC0816000) {
    return 'A successful HDMI/CEC open at this step can report both readiness flags from one check. Last Seq cannot confirm that path.';
  }
  if (step === Number('0x' + cecStart.step)) {
    if (code === Number('0x' + cecStart.timeout)) {
      return 'This step opens the HDMI/CEC interface. A new timeout and a successful open reporting an older timeout can leave identical records. The CEC flag can already be set in either case.';
    }
    if (code === Number('0x' + cecStart.fallback)) {
      return `A new HDMI/CEC timeout at this step can produce both ${cecStart.timeout} and ${cecStart.fallback}. Last Seq cannot confirm the cause.`;
    }
  }
  if (code === parseInt(pdPads.report,16) && (step === pdClose || step === pdRestore)) {
    const action = step === pdClose ? 'request 8' : 'restoring A57 and D16/D17';
    return `A failed NVS ${pdPads.selector} read can produce this code before ${action}. Steps 2164 and 216C read the byte separately. Only FF enables each action. Last Seq cannot confirm a USB-C fault.`;
  }
  if (step === pdOpen && code === parseInt(pdPads.timeout,16)) {
    return 'PD request 7 can time out on controller 1 or report an older timeout after a successful open. Last Seq cannot establish the worker state or a failed pin.';
  }
  const pd = accessStatus.pdRequests;
  const hex = code?.toString(16).toUpperCase();
  if ((step === usbFirst || step === ccFirst) && hex && pd.openReports.includes(hex)) {
    return `USB-C request 5 can open SBU/AUX then USB/DP. A buffered timeout may predate this step. Last Seq cannot confirm the request ran. In tested versions from ${pd.guardedVersions[0]}, a mux failure count of ${pd.skipAtFailedOpens} or more can block the open outside normal operation.`;
  }
  if ((step === usbSecond || step === ccSecond) && hex && pd.writeReports.includes(hex)) {
    return `In normal operation, request 6 can write register ${pd.register} if enabled. The worker skips this write when disabled, waiting for PD startup, updating firmware or handling an error. Last Seq cannot confirm a write or identify the source of this status.`;
  }
  if (step === applyVsel && code === Number('0x' + selectors.report)) {
    return `In reviewed EMC versions ${selectors.gated[0]} through ${selectors.gated.at(-1)}, a failed NVS ${selectors.gate} read can produce this code after 2175 clears the selector bits. A failed optional read selects the default pattern instead. The record carries no voltage reading.`;
  }
  if ((step === pgbFirst || step === pgbSecond) && code === Number('0x' + pgb.report)) {
    const timing = step === pgbFirst
      ? 'This can stop power-up before either step sets the enable bit. Earlier reviewed versions set it directly.'
      : 'Step 2121 may already have set the enable bit. The record cannot tell whether it did.';
    return `In reviewed EMC versions ${pgb.gated[0]} through ${pgb.gated.at(-1)}, a failed NVS ${pgb.configuration} read can produce this code. ${timing} GPIO ${pgb.gpio} likely controls ${pgb.signal} on ${pgb.boards.join(' and ')}. This does not identify a faulty rail or RAM bank.`;
  }
  if (usbReaders.has(step) && code === Number('0x' + usbPins.report)) {
    const action = step === usbSetup || step === usbRestore ? 'changing D14/D15' : 'calling the USB-C control routine';
    const scope = step === ccFirst || step === ccSecond ? ` This step appears in reviewed EMC versions from ${usbPins.withCC[0]}.` : '';
    return `A failed NVS ${usbPins.configuration} read can stop this step before ${action}. The code cannot identify a USB-C device.${scope}`;
  }
  if (step === Number(cc.openStep) && code === Number('0x' + cc.openCode)) {
    return `With cached NVS ${usbPins.cache} other than FF, the CC interface can time out during open. A ready controller can also report an earlier timeout after reopening.`;
  }
  if (step === Number(cc.probeStep) && code === Number('0x' + cc.code)) {
    return `With cached NVS ${usbPins.cache} other than FF, both CC driver probes can fail at this step. The code does not distinguish the installed device.`;
  }
  if ((step === padSetup || step === padRestore) && code === Number('0x' + pads.report)) {
    const action = step === padSetup ? 'configures' : 'restores';
    return `A failed read of NVS ${pads.inputs.join(' or ')} can produce this code before the step ${action} ${padPair}. The record cannot identify which read failed or confirm an I²C fault.`;
  }
  if (code !== undefined && step !== undefined && step >= 0x21be && step <= 0x21c4) {
    const op = step.toString(16).toUpperCase();
    const memory = accessStatus.memoryVrm;
    const key = memory.C017.steps.includes(op) ? 'C017' : 'C018';
    const path = memory[key];
    const [open, close] = path.steps;
    const access = ['0002', '0303', '8000'].some(s => code === Number('0x' + key + s));
    if (code === 0x80810002) {
      if (op === '21C0') {
        return 'A failed NVS A5 read can produce this report. A failed optional read at 09C6, 09C7, 09C8 or 09C3 selects the default write instead.';
      }
      const extra = op === open || op === close ? '' : ` or ${path.dataOffset}`;
      const gate = key === 'C017' && !extra ? 'A1 (1.12.1 only)' : path.secondaryGate;
      return `A failed NVS read at A5, ${gate}${extra} can produce this report before the ${key} operation.`;
    }
    if (op === close && access) {
      return `A successful ${key} close can deliver a pending status without a new transfer.`;
    }
    if (op === open && (access || code === 0x80810001)) {
      const gate = key === 'C017' ? 'A5 differs from FF' : 'A0 is zero and A5 is 0, 1 or 2';
      return `In the six later reviewed versions, ${key} can open when ${gate}. In EMC 1.12.1, the GPIO c[5] sample from step 218E can also affect admission. Last Seq cannot confirm a new timeout.`;
    }
    if (op !== close && (access || code === 0x80810001)) {
      if (op === '21C0') {
        return 'Possible C017 write. With A5=1 a failed optional read still selects 13 7E 40. With A5=2 the six reviewed versions after 1.12.1 can send four transfers. Last Seq cannot identify which transfer failed.';
      }
      const scope = op === '21C3' ? 'cold boot' : 'cold boot or S3 exit';
      return `Possible ${key} write on ${scope}. NVS ${path.dataOffset} supplies the middle byte of 13 xx 6A. FF selects ${path.defaultIfFF}. In EMC 1.12.1 the GPIO c[5] sample can change this gate. Last Seq cannot confirm a write.`;
    }
  }
  const factor = factorSteps.indexOf(step);
  if (factor >= 0 && code !== undefined) {
    if (code === Number('0x' + factors.gateFailure)) {
      return `A failed NVS ${factors.gate} read can produce this code before the input check. A failed ${factors.readGate} read after 11 active samples instead leaves a zero factor.`;
    }
    if ((code >>> 16) === (Number('0x' + factors.readGateFailure[factor]) >>> 16)) {
      return factor === 0
        ? 'If step 2136 returned the CPU error, the sequence stopped before 2137. The separate event worker can report both CPU and graphics errors.'
        : 'If step 2137 returned the graphics error, the sequence had passed 2136. Last Seq cannot rule out the separate event worker.';
    }
    const op = code.toString(16).toUpperCase();
    if ([factors.writeError, factors.receiveError, factors.recovered].includes(op)) {
      const phase = op === factors.writeError ? 'page or index write failure'
        : op === factors.receiveError ? 'factor receive failure' : 'successful retry';
      return `Possible VRM ${phase} on page 0x${factors.selectors[factor]}. An earlier buffered status can also appear here. Last Seq cannot identify the index.`;
    }
  }
  const vrm = accessStatus.vrmSetup;
  if (code !== undefined && (step === 0x205f || step === 0x218d)) {
    const table = step === 0x205f;
    if (code === Number('0x'+vrm.configFailure)) {
      return table
        ? `A read of NVS ${overrides.tableGate}, ${overrides.gate} or an entry gate or value can fail. Earlier VRM entries may already have completed.`
        : `A failed read of NVS ${overrides.gate} or ${overrides.wordOffset} can stop this step before it writes the VRM.`;
    }
    if (code === 0xc00c0203 && !table) {
      return '218D only writes. A receive error may come from an earlier operation. Last Seq cannot identify its source.';
    }
    if ([0xc00c0203,0xc00c0303,0xc00c8000,Number('0x'+vrm.fallback)].includes(code)) {
      const phase = code === 0xc00c8000 ? 'A successful retry can let the sequence advance.'
        : code === Number('0x'+vrm.fallback) ? 'Repeated transfer failure can stop the sequence.'
        : 'An earlier buffered error can surface here.';
      if (table) {
        return `With NVS ${overrides.tableGate} zero and ${overrides.gate} nonzero, 205F reads each register even when its individual write is disabled. ${phase} Last Seq cannot identify an entry.`;
      }
      const tuple = overrides.boardBytes.match(/../g)?.join(' ');
      return `With NVS ${overrides.gate} nonzero, 218D uses ${overrides.wordOffset} for target 0x${overrides.target}. ${overrides.erased} selects ${overrides.fallback}, except that cached board bytes ${tuple} select ${overrides.alternate} in reviewed versions from EMC ${overrides.firstAlternate}. ${phase} The record omits the value.`;
    }
  }
  if (code !== undefined && (step === 0x2141 || step === 0x2142 || step === 0x2060 || step === 0x2061)) {
    const later = step === 0x2060 || step === 0x2061;
    const [config, selector] = vrm.steps[step === 0x2060 ? '2060' : '2061'];
    if (code === Number('0x' + vrm.configFailure)) {
      const offsets = later ? `${config} or ${vrm.gate}` : vrm.gate;
      return `A failed read of NVS ${offsets} can produce this code before the step accesses the VRM interface.`;
    }
    const access = [0xC00C0002, 0xC00C0303, 0xC00C6000, 0xC00C8000].includes(code);
    if (step === 0x2142 && access) {
      return 'A successful VRM interface close can report an earlier queued status without a new transfer.';
    }
    if (access || code === Number('0x' + vrm.fallback)) {
      if (step === 0x2141) {
        const [first, second, third] = vrm.steps['2141'];
        const saved = code === 0x80810001
          ? ` Separate histories matching this fallback by RTC and step held 83000003 in ${history.vrmTimeout} cases and 83000005 in ${history.vrmWrite}.`
          : '';
        return `With NVS ${vrm.gate} nonzero, this step can open the VRM interface and write ${first}, ${second} and ${third}. The record cannot isolate a request.${saved}`;
      }
      if (later) {
        return `With NVS ${vrm.gate} nonzero, this step can write ${selector} using NVS ${config}. FF skips the write. Last Seq cannot confirm a transfer.`;
      }
    }
  }
  const setup = accessStatus.sbtsiSetup;
  if (step === Number(setup.step) && code !== undefined) {
    if (code === 0x80810001) {
      return `This step can report a final SB-TSI write failure. A closed controller can also produce this fallback without a new access report. Status 83000005 appeared in ${history.sbtsi} distinct histories matching this fallback by RTC and step.`;
    }
    if (code === 0xC0028000) {
      return 'An SB-TSI retry can succeed on the first register and the next write can still fail. Last Seq cannot identify the register.';
    }
    if (code === 0xC0020002) {
      return 'An SB-TSI readiness timeout can occur twice on one request. A successful write can also drain an earlier timeout.';
    }
    if ([0xC0020303,0xC0020313,0xC0020315].includes(code)) {
      const [first,second] = setup.registers;
      return `SB-TSI writes ${first} with the byte from NVS ${setup.config} (FF or read error uses ${setup.fallbackByte}), then ${second} ${setup.secondByte} after success. A successful retry can add ${setup.recovered[1]}. A final failure can add ${setup.fallback}.`;
    }
  }
  return undefined;
}

// Power state is sampled when recording. It can change after a callback runs.
function powerCallbackNote(code: number | undefined, system: number, step: number, power: number) {
  const watchdog = errlogLayout.factoryRecords.watchdog.find(r => r.code === code && r.system === system && r.step === step);
  if (watchdog) {
    const shutdown = system === 0xf6 ? ' Shutdown can also set 2186 before the watchdog posts.' : '';
    return `All ${watchdog.distinct} distinct factory records with this code show this system state and Last Seq 2186. The watchdog posts before its optional PMIC check. In replay, 2186 appeared before the first register read and stayed the same with zero or nonzero status.${shutdown} This step alone cannot confirm a PMIC fault.`;
  }
  if (code === osStatus.code && power !== missingDoubleWord) {
    const value = (power >>> osStatus.shift) & 0xff;
    const text = value.toString(16).toUpperCase().padStart(2, '0');
    const timing = value === osStatus.rejected
      ? 'Selector 8 rejects FF. A reset can set it independently.'
      : 'The sample can predate this request or reflect a later update.';
    return `Recorded Host OS ${text} · ${osState(value)}. ${timing}`;
  }
  const soc = errlogLayout.powerState.socpowst;
  if (code === soc.code && power !== missingDoubleWord) {
    const upper = power >>> soc.shift;
    if (upper === soc.rejected) {
      return 'The recorded socpowst byte is FF. Selector 13 rejects FF. A reset can set it independently.';
    }
    const text = upper.toString(16).toUpperCase().padStart(2, '0');
    return `Recorded socpowst ${text} may predate this request. The same value can remain after a rejected packet.`;
  }
  if (code === thermalSteps.code) {
    if (step === 0x219f) {
      return 'The critical report identifies the main SoC. Step 219F can skip the stop or target Local 1–3 or Extra 1. It cannot select the main SoC sensor.';
    }
    if (step === 0x2106 || step === 0x211d) {
      const signal = step === 0x2106 ? '/WM_HW_RESET' : 'PSW_BD';
      return `On EDM-010 and EDM-020 this step sets ${signal}. Last Seq can predate the main SoC report and cannot establish what caused the heating.`;
    }
  }
  const failure = psqFailure.cases.find(c => c.report === code && c.system === system && c.step === step);
  if (failure) {
    const operation = step === 0x203b ? 'Flash Controller setup for Bluetooth firmware download'
      : step === 0x2141 ? 'VRM setup' : 'SB-TSI setup';
    return `This combination fits a failure during ${operation}. In replay the power callback sent a separate ${psqFailure.control} shutdown request after the report. The report alone cannot confirm shutdown.`;
  }
  const pmic = psqFailure.pmic;
  if (code === pmic.report && system === pmic.system && pmic.steps.includes(step)) {
    return 'During shutdown the main SoC PMIC read at 21D3 can queue this code. With delayed processing, Last Seq can already show 2186. Both timings preserved the same register bytes in replay.';
  }
  const ac = errlogLayout.sbtsiAc;
  if (code === ac.code && system === ac.busy) {
    const prefix = 'CP 00E5 · AC OFF was in progress. ';
    if (step === ac.prior) {
      return prefix + 'Last Seq 217B can predate this transition. It does not identify a drive fault or the failed SB-TSI operation.';
    }
    if ([0x2186,0x2013,0x2084].includes(step)) {
      const detail = step === 0x2186 ? 'the optional PMIC check' :
        step === 0x2013 ? 'the stop of PG2 detection' : 'the penultimate step of sequence 55';
      return prefix + 'Last Seq fits ' + detail + '. A pending SB-TSI status can be older than this step.';
    }
    return prefix + 'This snapshot cannot date the original SB-TSI status.';
  }
  const {counters, pendingOnSoC} = errlogLayout.powerCallbacks;
  if (code === 0x80C00140 && system === 5) {
    return 'The SoC was on at the snapshot. Firmware can reject the force-off request after submitting this marker. Last Seq cannot distinguish a service command from a button event.';
  }
  if (code === 0x80C00129) {
    const follow = errlogLayout.powerCallbacks.followUps.find(r => r.busy === system);
    if (follow) {
      return `During ${follow.name}, a callback can request another power event. In replay a full queue with waiting prohibited returned −25, which the post helper mapped to BB000002. This snapshot cannot confirm a queue failure.`;
    }
    const pg2 = errlogLayout.powerCallbacks.pg2Acpi;
    if ((system === pg2.busy || system === pg2.standby) && pg2.steps.includes(step)) {
      const timing = system === pg2.busy ? 'before entering Standby' : 'after entering Standby';
      const limit = step === 0x21d7 || step === 0x2105
        ? 'A WLAN step here does not establish a WLAN fault.'
        : 'Last Seq alone cannot identify the failed callback.';
      return `In PG2 OFF replay, a rejected ACPI sample caused this report. The worker saved this combination ${timing}. ${limit}`;
    }
    const counter = system === counters.soc.busy ? counters.soc : system === counters.eap.busy ? counters.eap : null;
    if (!counter) return undefined;
    const name = counter === counters.soc ? 'SoC' : 'EAP';
    return `During this transition the post-operation callback can update the ${name} shutdown counter at NVS ${counter.nvs}. A read or write failure can produce this code. The snapshot cannot identify the failed callback.`;
  }
  if (system === 0x23 && code !== undefined && pendingOnSoC.includes(code.toString(16).toUpperCase())) {
    return 'At SOC ON the monitor can report a pending flag without a new GPIO sample. The timestamp cannot date the original signal change.';
  }
  return undefined;
}

export function decodePowerContext(record: PowerContext) {
  const state = record.PowerStateSnapshot;
  const system = state & 0xffff;
  return {
    osState: state === missingDoubleWord ? 'Unavailable' : osState((state >>> osStatus.shift) & 0xff),
    systemState: state === missingDoubleWord ? 'Unavailable' : cpBoxStates[system] ?? 'Unknown system state',
    upCauses: record.PowerUpCauseSnapshot === missingDoubleWord ? ['Unavailable']
      : describeFlags(record.PowerUpCauseSnapshot, 32, record.PowerUpCauseSnapshot >>> 29 ? upCauses : markedCauses),
    powerCallbackNote: powerCallbackNote(record.ErrorEventCode, system, record.PowerSequenceStepIdRaw, state),
    wakeCauseNote: wakeCauseNote(record, system),
    fatalTransitionNote: fatalTransitionNote(system, record.PowerSequenceStepIdRaw),
    sequenceNote: sequenceNote(record),
    psqStep: record.PowerSequenceStepIdRaw === missingWord ? 'Unavailable'
      : psqSteps[record.PowerSequenceStepIdRaw] ?? 'Unknown sequence step',
    devicePower: record.DevicePowerMgmtBitmap === missingWord ? ['Unavailable']
      : describeFlags(record.DevicePowerMgmtBitmap, 16, devicePower),
  };
}

export function decodeErrorManagerContext(record: RecordContext) {
  return {
    ...decodePowerContext(record),
    rtc: record.RtcCounterRaw === missingDoubleWord ? null : new Date(rtcEpochUtc + record.RtcCounterRaw * 1000),
    thermalNote: thermalNote(record),
    socTemperature: temperature(record.SocTemperatureRaw),
    externalTemperature: temperature(record.ExternalTemperatureRaw),
  };
}
