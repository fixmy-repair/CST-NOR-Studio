import type { Check, Field, NorReport } from './nor';

// Labels and edit permissions correspond to NorParser.ParseIdentityFields.
// Byte geometry and confidence come from the generated canonical field catalog.
const definitions = [
  ['boardId', 'Board/platform ID', 'hex'],
  ['lanMac', 'LAN MAC', 'address'],
  ['pdcsBoardIdRaw', 'PDCS/Kiban board ID', 'text'],
  ['productSerialNumber', 'Product serial number', 'text'],
  ['productName', 'Product name/model', 'text'],
  ['productCodeBranchNumber', 'Product-code branch', 'text'],
  ['productCode', 'Product code', 'text'],
  ['mainSocChipUniqueId', 'Main-SoC chip unique ID', 'hex'],
  ['carloBoardIdRaw', 'Sub-board / CARLO board ID', 'text'],
  ['wlanMacAddress', 'WLAN MAC address', 'address'],
  ['bdAddress1', 'Bluetooth device address 1', 'address'],
  ['bdAddress2', 'Bluetooth device address 2', 'address'],
] as const;

export const identityEditFields = {
  pdcsBoardIdRaw: { label: 'Motherboard serial', offset: 0x2500, width: 16 },
  wlanMacAddress: { label: 'Wi-Fi MAC address', offset: 0x26c0, width: 6 },
  lanMac: { label: 'LAN MAC address', offset: 0x20, width: 6 },
} as const;
export type IdentityEditField = keyof typeof identityEditFields;
export type IdentityEdits = Partial<Record<IdentityEditField, string>>;

export const wirelessAddressFields = [
  { name: 'wlanMacAddress', label: 'Wi-Fi MAC', offset: identityEditFields.wlanMacAddress.offset },
  { name: 'bdAddress1', label: 'Bluetooth address 1', offset: 0x26c6 },
  { name: 'bdAddress2', label: 'Bluetooth address 2', offset: 0x26cc },
] as const;

export function normalizeIdentityInput(field: IdentityEditField, input: string): string | null {
  const value = input.trim().toUpperCase();
  if (field === 'pdcsBoardIdRaw') return /^[A-Z0-9]{16}$/.test(value) && !/^0+$/.test(value) ? value : null;
  const octets = value.replace(/[:\s-]/g, '');
  if (!/^[0-9A-F]{12}$/.test(octets)) return null;
  const parts = octets.match(/../g)!;
  if (field === 'wlanMacAddress' && addressProblem(Uint8Array.from(parts, byte => parseInt(byte, 16)), true)) return null;
  return parts.join(':');
}

export type NorIdentityField = {
  Name: typeof definitions[number][0];
  Label: string;
  VirtualOffset: number;
  PhysicalOffset: number | null;
  Length: number;
  RawHex: string;
  DisplayValue: string | null;
  Confidence: string;
  Writable: boolean;
};

export function decodeIdentityText(bytes: Uint8Array): string | null {
  const end = bytes.findIndex(byte => byte === 0 || byte === 0xff);
  const value = end < 0 ? bytes : bytes.subarray(0, end);
  return value.length && value.every(byte => byte >= 32 && byte <= 126)
    ? String.fromCharCode(...value) : null;
}

const textChecks = [
  ['ID004', 'Model / SKU', 0x2530, 32, /^CFI-[0-9]{4} ?[AB] ?[0-9]{2}[A-Z]?$/, 'a populated CFI model and SKU suffix'],
  ['ID005', 'Motherboard serial', 0x2500, 16, /^[A-Za-z0-9]{16}$/, '16 ASCII letters or digits'],
  ['ID006', 'Product serial number', 0x2510, 17, /^(?:[A-Za-z0-9]{10}|[A-Za-z0-9]{17})$/, '10 or 17 ASCII letters or digits'],
  ['ID007', 'Product-code branch', 0x2550, 5, /^[0-9]{5}$/, 'five ASCII digits'],
  ['ID008', 'Product code', 0x2555, 8, /^[0-9]{8}$/, 'eight ASCII digits'],
  ['ID013', 'Sub-board / CARLO board ID', 0x26b0, 16, /^[A-Za-z0-9]{16}$/, '16 ASCII letters or digits'],
] as const;

const isFill = (bytes: Uint8Array) => bytes.every(byte => byte === 0) || bytes.every(byte => byte === 0xff);

function textProblem(bytes: Uint8Array, pattern: RegExp, expectation: string, allowZero: boolean) {
  if (bytes.every(byte => byte === 0 || byte === 0xff || byte === 0x20)) return 'The stored field is blank or erased.';
  const pad = bytes.findIndex(byte => byte === 0 || byte === 0xff);
  if (pad >= 0 && bytes.subarray(pad).some(byte => byte !== 0 && byte !== 0xff))
    return 'The field contains data after its terminator.';
  const value = decodeIdentityText(bytes);
  if (!allowZero && value && /^0+$/.test(value)) return 'The field contains an all-zero text placeholder.';
  return value && pattern.test(value) ? null : `Expected ${expectation} in the observed retail layout.`;
}

function addressProblem(bytes: Uint8Array, unicast: boolean) {
  if (isFill(bytes)) return 'The stored address is blank or erased.';
  return unicast && (bytes[0] & 1) ? 'The group bit is set. A device MAC should be unicast.' : null;
}

export function storedAddressValue(bytes: Uint8Array): number {
  return bytes.reduce((value, byte) => value * 256 + byte, 0);
}

export function wirelessAddressTriplet(input: string) {
  const base = normalizeIdentityInput('wlanMacAddress', input);
  if (base === null) return null;
  const value = Number.parseInt(base.replaceAll(':', ''), 16);
  return wirelessAddressFields.map((field, index) => ({
    ...field,
    address: (value + index).toString(16).toUpperCase().padStart(12, '0').match(/../g)!.join(':'),
  }));
}

export function wirelessRepairBlocker({Identity}: Pick<NorReport, 'Identity'>): string | null {
  if (Identity.BoardIdHex !== '3002040101030501')
    return 'This recipe is available for the verified EDM-04X retail platform used by the EDM-044 case.';
  if (!Identity.ChecksumValid) return 'The EMC identity checksum failed. The board ID must validate to use this recipe.';
  return null;
}

export function identityProvisioningChecks(nvs: Uint8Array): Check[] {
  const checks: Check[] = [];
  const add = (Code: string, label: string, VirtualOffset: number, PhysicalOffset: number, problem: string | null) => {
    checks.push({Code, Category: 'Identity', State: problem ? 'Warning' : 'Passed',
      Summary: problem ? `${label} needs review` : `${label} is plausible`,
      Details: problem ?? 'Matches the observed field format.', PhysicalOffset, VirtualOffset});
  };
  const physicalPdcs = (offset: number) => 0x1c7200 + offset - 0x2500;
  for (const [code, label, offset, width, pattern, expectation] of textChecks) {
    const bytes = nvs.subarray(offset, offset + width);
    // The CARLO field can be blank on a normally provisioned retail console.
    if (code === 'ID013' && isFill(bytes)) continue;
    add(code, label, offset, physicalPdcs(offset), textProblem(bytes, pattern, expectation, code === 'ID007'));
  }
  add('ID014', 'Main-SoC chip unique ID', 0x2560, physicalPdcs(0x2560),
    isFill(nvs.subarray(0x2560, 0x2570)) ? 'The stored identifier is blank or erased.' : null);

  const wifi = nvs.subarray(0x26c0, 0x26c6);
  const bluetooth1 = nvs.subarray(0x26c6, 0x26cc);
  const bluetooth2 = nvs.subarray(0x26cc, 0x26d2);
  const wifiProblem = addressProblem(wifi, true);
  const bluetooth1Problem = addressProblem(bluetooth1, false);
  const bluetooth2Problem = addressProblem(bluetooth2, false);
  add('ID009', 'Wi-Fi MAC address', 0x26c0, physicalPdcs(0x26c0), wifiProblem);
  add('ID010', 'Bluetooth device address 1', 0x26c6, physicalPdcs(0x26c6), bluetooth1Problem);
  add('ID011', 'Bluetooth device address 2', 0x26cc, physicalPdcs(0x26cc), bluetooth2Problem);
  if (!wifiProblem && !bluetooth1Problem && !bluetooth2Problem) {
    const base = storedAddressValue(wifi);
    const sequential = storedAddressValue(bluetooth1) === base + 1 && storedAddressValue(bluetooth2) === base + 2;
    add('ID012', 'Wi-Fi and Bluetooth address sequence', 0x26c0, physicalPdcs(0x26c0), sequential ? null
      : 'The stored Bluetooth addresses differ from Wi-Fi + 1 and Wi-Fi + 2, the sequence observed in factory dumps.');
  }
  return checks;
}

export function identityFields(fields: readonly Field[]): NorIdentityField[] {
  const byName = new Map(fields.map(field => [field.FieldName, field]));
  return definitions.map(([name, label, format]) => {
    const field = byName.get(name);
    if (!field) throw new Error(`Canonical identity field is missing: ${name}.`);
    const octets = field.RawHex.match(/../g) ?? [];
    let display: string | null = null;
    if (octets.length && !octets.every(byte => byte === 'FF') && !octets.every(byte => byte === '00')) {
      if (format === 'text') display = decodeIdentityText(Uint8Array.from(octets, byte => parseInt(byte, 16)));
      else display = format === 'address' ? octets.join(':') : field.RawHex;
    }
    return {
      Name: name, Label: label, VirtualOffset: field.VirtualOffset, PhysicalOffset: field.PhysicalOffset,
      Length: field.Width, RawHex: field.RawHex, DisplayValue: display, Confidence: field.Confidence,
      Writable: Object.hasOwn(identityEditFields, name),
    };
  });
}
