const slotSize = 0x7e000;
const sectorSize = 0x200;
const ascii = new TextDecoder('ascii');

type SlotName = 'A' | 'B';
type Diagnostic = { Code: string; Severity: 'Error' | 'Warning'; Message: string };

export type EmcFirmwareSlot = {
  Slot: SlotName;
  PhysicalOffset: number;
  State: 'Erased' | 'Programmed' | 'Invalid';
  MagicValid: boolean;
  Selected: boolean;
  Slb2Valid: boolean;
  Version: string | null;
  IplSize: number | null;
  MbrLoaderCountPhysicalOffset: number;
  MbrLoaderSectorCount: number;
  RequiredLoaderSectorCount: number | null;
  LoaderSectorCountMatches: boolean | null;
  Diagnostics: Diagnostic[];
};

export function parseEmcSlot(nor: Uint8Array, name: SlotName, selected: boolean): EmcFirmwareSlot {
  const physicalOffset = name === 'A' ? 0x4000 : 0x82000;
  const loaderCountOffset = name === 'A' ? 0x2034 : 0x3034;
  const bytes = nor.subarray(physicalOffset, physicalOffset + slotSize);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magicValid = ascii.decode(bytes.subarray(0, 4)) === 'SLB2';
  const slot: EmcFirmwareSlot = {
    Slot: name,
    PhysicalOffset: physicalOffset,
    State: 'Invalid',
    MagicValid: magicValid,
    Selected: selected,
    Slb2Valid: false,
    Version: null,
    IplSize: null,
    MbrLoaderCountPhysicalOffset: loaderCountOffset,
    MbrLoaderSectorCount: new DataView(nor.buffer, nor.byteOffset, nor.byteLength).getUint32(loaderCountOffset, true),
    RequiredLoaderSectorCount: null,
    LoaderSectorCountMatches: null,
    Diagnostics: [],
  };
  const error = (code: string, message: string) => {
    slot.Diagnostics.push({ Code: code, Severity: 'Error', Message: message });
  };
  if (!magicValid) {
    if (bytes.every(value => value === 0xff)) slot.State = 'Erased';
    error('SLB001', 'SLB2 magic is missing.');
    return slot;
  }

  const formatVersion = view.getUint32(4, true);
  const formatFlags = view.getUint32(8, true);
  if (formatVersion !== 3 || formatFlags !== 0) {
    slot.Diagnostics.push({
      Code: 'SLB007',
      Severity: 'Warning',
      Message: `Unsupported SLB2 header version ${formatVersion} and flags 0x${formatFlags.toString(16).toUpperCase()}.`,
    });
    return slot;
  }

  const entryCount = view.getUint32(0x0c, true);
  if (entryCount > 10) {
    error('SLB002', `Header declares ${entryCount} entries. The maximum is 10.`);
    return slot;
  }
  const tableEnd = 0x20 + entryCount * 0x30;
  const firstEntryByte = Math.ceil(tableEnd / sectorSize) * sectorSize;
  const blockCount = view.getUint32(0x10, true);
  const declaredEnd = blockCount * sectorSize;
  if (declaredEnd < firstEntryByte || declaredEnd > bytes.length) {
    error('SLB005', `Declared extent of ${blockCount} sectors is invalid for the SLB2 table and slot size.`);
    return slot;
  }

  const entries: { start: number; end: number }[] = [];
  let iplCount = 0;
  let versionCount = 0;
  for (let index = 0; index < entryCount; index++) {
    const entry = 0x20 + index * 0x30;
    const start = view.getUint32(entry, true) * sectorSize;
    const size = view.getInt32(entry + 4, true);
    const end = start + size;
    const file = ascii.decode(bytes.subarray(entry + 0x10, entry + 0x30)).replace(/\x00+$/, '');
    if (size < 0 || start < firstEntryByte || end > declaredEnd) {
      error('SLB003', `Entry ${index + 1} falls outside its declared container or overlaps the header.`);
      continue;
    }
    if (entries.some(other => start < other.end && other.start < end)) {
      error('SLB006', `Entry ${index + 1} overlaps another entry.`);
      continue;
    }
    entries.push({ start, end });

    if (file === 'C0000001') {
      iplCount++;
      slot.IplSize = size;
    } else if (file === 'C0008001') {
      versionCount++;
      if (size >= 0x10) {
        slot.Version = [0x0e, 0x0c, 0x0a].map(offset => view.getUint16(start + offset, true)).join('.');
      }
    }
  }

  if (iplCount !== 1 || !slot.IplSize) {
    error('SLB008', `Expected one nonempty C0000001 IPL entry. Found ${iplCount}.`);
  }
  if (versionCount !== 1 || slot.Version === null) {
    error('SLB009', `Expected one readable C0008001 version entry. Found ${versionCount} matching names.`);
  }
  slot.Slb2Valid = slot.Diagnostics.length === 0;
  if (slot.Slb2Valid) slot.State = 'Programmed';

  if (slot.IplSize !== null) {
    slot.RequiredLoaderSectorCount = Math.ceil(slot.IplSize / sectorSize);
    slot.LoaderSectorCountMatches = slot.MbrLoaderSectorCount === slot.RequiredLoaderSectorCount;
    if (!slot.LoaderSectorCountMatches) {
      slot.Diagnostics.push({
        Code: 'SLB004',
        Severity: 'Warning',
        Message: `MBR loader count ${slot.MbrLoaderSectorCount} differs from the required ${slot.RequiredLoaderSectorCount} sectors.`,
      });
    }
  }
  return slot;
}
