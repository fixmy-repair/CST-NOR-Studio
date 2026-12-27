import { cfiEditionSuffix, cfiFamily, cfiRegion, type ConsoleFamily } from './cfi-models';
import { decodeIdentityText } from './identity-fields';

export type ConsoleEdition = 'Disc' | 'Digital';
export type ConsoleInformation = {
  model: string | null;
  family: ConsoleFamily | null;
  edition: ConsoleEdition | null;
  editionEditable: boolean;
  region: string | null;
  board: string | null;
  firmware: {
    current: string | null;
    currentHistory: string | null;
    historical: string | null;
    versionRecord: string | null;
  };
};

export const editionOffset = 0x2311;
export const editionProfileOffset = 0x2338;
export const modelOffset = 0x2530;

function hexParts(bytes: Uint8Array): string[] {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0').toUpperCase());
}

function populated(bytes: Uint8Array): boolean {
  return bytes.some(byte => byte !== 0) && bytes.some(byte => byte !== 0xff);
}

function firmwareVersion(nvs: Uint8Array, offset: number): string | null {
  const bytes = nvs.slice(offset, offset + 4);
  return populated(bytes) ? hexParts(bytes.reverse()).join('.') : null;
}

export function consoleInformation(nvs: Uint8Array, identityChecksumValid: boolean): ConsoleInformation {
  const model = decodeIdentityText(nvs.subarray(modelOffset, modelOffset + 0x20))?.trim() || null;
  const family = cfiFamily(model);
  const suffix = cfiEditionSuffix(model);
  const flag = nvs[editionOffset];
  const edition = family === 'Original' && (flag === 2 || flag === 3)
    ? flag === 2 ? 'Disc' : 'Digital'
    : suffix ? suffix.letter === 'A' ? 'Disc' : 'Digital' : null;
  const boardCode = nvs[2];
  const retail = nvs[1] === 2;
  const knownBoard = nvs[0] === 0x30 && boardCode >= 1 && boardCode <= 5;
  // Original retail donors consistently pair HCI +0x11 with +0x38 bit 2.
  const editionEditable = identityChecksumValid && retail && knownBoard && boardCode <= 3 &&
    family === 'Original' && (flag === 2 || flag === 3) &&
    nvs[editionOffset - 1] === 0x22 && nvs[editionOffset + 1] === 1 && nvs[editionOffset + 2] === 1 &&
    nvs[editionProfileOffset] === (flag === 2 ? 0x89 : 0x8d);
  return {
    model, family, edition, editionEditable,
    region: cfiRegion(model),
    board: knownBoard ? `EDM-0${boardCode}X · ${retail ? 'Retail' : 'Non-retail'}` : null,
    firmware: {
      current: firmwareVersion(nvs, 0x2768),
      currentHistory: firmwareVersion(nvs, 0x3334),
      historical: firmwareVersion(nvs, 0x3324),
      versionRecord: firmwareVersion(nvs, 0x3314),
    },
  };
}
