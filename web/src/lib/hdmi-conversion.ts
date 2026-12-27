import { hdmiIcConfiguration, inspect, NOR_SIZE, type NorEdit, type NorReport } from './nor';

const emcBase = 0x1c4000;
const selector = 0x1c4062;
const flag = 0x1c4923;
const profileStart = 0x1c40c6;
const profileEnd = 0x1c40da;
const hwctrlChecksum = 0x1c41fe;
const hwctrl2Checksum = 0x1c49be;

const hdmiTargets = {
  verde: {selector: 0x01, flag: 0x00},
  flava3: {selector: 0xff, flag: 0xff},
} as const;
export type HdmiTarget = keyof typeof hdmiTargets;

const blocks = [
  { name: 'First EMCAREA range', start: emcBase, end: 0x1c4200 },
  { name: 'Second EMCAREA range', start: 0x1c4200, end: 0x1c49c0 },
  { name: 'EMC ID', start: emcBase, end: 0x1c4040 },
  { name: 'EMC HWCTRL', start: 0x1c4040, end: 0x1c4200 },
  { name: 'EMC THERMAL', start: 0x1c4200, end: 0x1c4900 },
  { name: 'EMC HWCTRL2', start: 0x1c4900, end: 0x1c49c0 },
] as const;

const writableOffsets = new Map<number, string>([
  [selector, 'Set HDMI selector'],
  [hwctrlChecksum, 'Update EMC HWCTRL checksum'],
  [hwctrlChecksum + 1, 'Update EMC HWCTRL checksum'],
  [flag, 'Apply HWCTRL2 flag from the HDMI conversion profile'],
  [hwctrl2Checksum, 'Update EMC HWCTRL2 checksum'],
  [hwctrl2Checksum + 1, 'Update EMC HWCTRL2 checksum'],
]);

export type HdmiChecksum = {
  name: string;
  start: number;
  end: number;
  checksumOffset: number;
  storedChecksum: number;
  wordSum: number;
  isValid: boolean;
};

export type HdmiSource = {
  sourceSha256: string;
  selector: number;
  flag: number;
  rawPairHex: string;
  storedType: string;
  profileHex: string;
  checksums: HdmiChecksum[];
  configuration: HdmiTarget | null;
  problem: string | null;
};

export type HdmiPreview = {
  source: HdmiSource;
  target: HdmiTarget;
  outputSha256: string;
  outputChecksums: HdmiChecksum[];
  profilePreserved: boolean;
  edits: NorEdit[];
};

const hex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();
const profile = (bytes: Uint8Array) => bytes.subarray(profileStart, profileEnd);

function sumWords(view: DataView, start: number, end: number) {
  let sum = 0;
  for (let offset = start; offset < end; offset += 2) {
    sum = (sum + view.getUint16(offset, true)) & 0xffff;
  }
  return sum;
}

function readChecksums(view: DataView): HdmiChecksum[] {
  return blocks.map(({name, start, end}) => {
    const checksumOffset = end - 2;
    const wordSum = sumWords(view, start, end);
    return {name, start, end, checksumOffset, storedChecksum: view.getUint16(checksumOffset, true), wordSum, isValid: wordSum === 0};
  });
}

export function inspectHdmiSource(bytes: Uint8Array, report: NorReport): HdmiSource {
  if (bytes.length !== NOR_SIZE) throw new Error('Expected a 2 MiB NOR image.');
  const checksums = readChecksums(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const ctype = hdmiIcConfiguration(bytes.subarray(emcBase), checksums[3].isValid);
  const configuration = ctype.DisableRaw === 0xff
    ? (Object.keys(hdmiTargets) as HdmiTarget[]).find(target =>
        hdmiTargets[target].selector === bytes[selector] && hdmiTargets[target].flag === bytes[flag]) ?? null
    : null;
  const failed = checksums.filter(block => !block.isValid).map(block => block.name);
  const damage = report.ValidationChecks.filter(check => check.State === 'Damage').map(check => check.Code);
  let problem: string | null = null;
  if (report.SourceLength !== NOR_SIZE) problem = 'HDMI conversion requires an original unpadded file of exactly 2 MiB.';
  else if (failed.length) problem = `Source checksum failed in ${failed.join(', ')}.`;
  else if (!report.IsStructurallyValid) problem = `NOR integrity or layout check failed${damage.length ? ` (${damage.join(', ')})` : ''}.`;
  else if (!configuration) problem = 'Unsupported HDMI selector pair or HWCTRL2 flag.';
  return {
    sourceSha256: report.NormalizedSha256, selector: bytes[selector], flag: bytes[flag], rawPairHex: ctype.RawPairHex,
    storedType: ctype.StoredType, profileHex: Array.from(profile(bytes), hex).join(''), checksums,
    configuration, problem,
  };
}

export async function convertHdmi(bytes: Uint8Array, report: NorReport, target: HdmiTarget = 'flava3') {
  if (!Object.hasOwn(hdmiTargets, target)) throw new Error('Choose a supported HDMI target.');
  const source = inspectHdmiSource(bytes, report);
  if (source.problem) throw new Error(source.problem);
  if (source.configuration === target) {
    const preview: HdmiPreview = {
      source, target, outputSha256: source.sourceSha256, outputChecksums: source.checksums, profilePreserved: true, edits: [],
    };
    return {preview, bytes: null, report};
  }

  const output = bytes.slice();
  output[selector] = hdmiTargets[target].selector;
  output[flag] = hdmiTargets[target].flag;
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  for (const {start, end} of blocks.slice(0, 2)) {
    const checksumOffset = end - 2;
    view.setUint16(checksumOffset, 0, true);
    view.setUint16(checksumOffset, (-sumWords(view, start, end)) & 0xffff, true);
  }
  if (!profile(output).every((byte, index) => byte === bytes[profileStart + index]))
    throw new Error('The USB-C controller profile changed.');

  const outputChecksums = readChecksums(view);
  if (outputChecksums.some(block => !block.isValid)) throw new Error('Output checksum verification failed.');
  const edits: NorEdit[] = [];
  for (let offset = 0; offset < NOR_SIZE; offset++) {
    if (output[offset] === bytes[offset]) continue;
    const reason = writableOffsets.get(offset);
    if (!reason) throw new Error(`Unexpected HDMI patch change at 0x${hex(offset)}.`);
    edits.push({PhysicalOffset: offset, VirtualOffset: offset - emcBase, OldHex: hex(bytes[offset]), NewHex: hex(output[offset]),
      Reason: offset === selector ? `${reason} to ${target.toUpperCase()}` : reason});
  }
  const after = await inspect(output, report.SourceName, report.SourceLength);
  if (!after.IsStructurallyValid) throw new Error('Patched NOR failed integrity validation.');

  const preview: HdmiPreview = {source, target, outputSha256: after.NormalizedSha256, outputChecksums, profilePreserved: true, edits};
  return {preview, bytes: output, report: after};
}
