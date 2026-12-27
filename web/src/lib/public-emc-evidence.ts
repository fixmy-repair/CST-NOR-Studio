import catalog from '../generated/public-emc-evidence.json';

export type PublicEvidenceReference = { file: string; sha256: string };
export type PeripheralFirmware = { name: string; version: string; sha256: string };
type PublicReplay = {
  id: string;
  title: string;
  confidence: string;
  source: PublicEvidenceReference;
  test: PublicEvidenceReference | null;
  versions: string[];
  images: number[];
  steps: string[];
  codes: CodeMatch[];
  facts: { label: string; value: string }[];
  limitations: string[];
  peripheralFirmware?: PeripheralFirmware;
  additionalTests?: PublicEvidenceReference[];
};

const replays: PublicReplay[] = catalog.replays;
export const publicEmc = { ...catalog, replays };
export type PublicCallback = {
  firmware: string;
  build: string;
  step: string;
  address: string;
};

type CallbackData = (typeof catalog.callbacks)[number];
type CodeMatch = { code: string; mask: string };

export function matchesPublishedCode(input: string, entry: CodeMatch) {
  if (!/^[\dA-F]{8}$/.test(input)) return false;
  return ((Number.parseInt(input, 16) & Number.parseInt(entry.mask, 16)) >>> 0) === Number.parseInt(entry.code, 16);
}

export function firmwareName(image: number) {
  const aliases = catalog.firmware[image].aliases;
  const versions = [...new Set(aliases.map(alias => alias.version))];
  return `EMC ${versions.join(' / ')} · ${aliases.map(alias => alias.name).join(' / ')}`;
}

export function firmwareMatches(image: number, query: string) {
  return catalog.firmware[image].sha256.includes(query) || firmwareName(image).toLowerCase().includes(query);
}

const byStep = new Map<string, CallbackData[]>();
const byImage = new Map<number, CallbackData[]>();
for (const callback of catalog.callbacks) {
  const stepRows = byStep.get(callback.step) ?? [];
  stepRows.push(callback);
  byStep.set(callback.step, stepRows);
  const imageRows = byImage.get(callback.image) ?? [];
  imageRows.push(callback);
  byImage.set(callback.image, imageRows);
}

function describeCallback(row: CallbackData): PublicCallback {
  return { firmware: catalog.firmware[row.image].sha256, step: row.step, address: row.address, build: firmwareName(row.image) };
}

export const indexedSteps = [...byStep.keys()];
export const callbacksForStep = (step: string) => byStep.get(step) ?? [];
export const callbacksForImage = (image: number) => byImage.get(image) ?? [];
export const describeCallbacks = (rows: CallbackData[]) => rows.map(describeCallback);

export function callbacksForCode(code: string) {
  return catalog.diagnostics.filter(entry => matchesPublishedCode(code, entry)).flatMap(entry =>
    entry.callbacks.flatMap(ref => {
      const found = byStep.get(ref.step)?.find(row => row.image === ref.image);
      return found ? [found] : [];
    }));
}
