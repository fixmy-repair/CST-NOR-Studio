export const NOR_SIZE = 0x200000;
export const SONY_ROOT_MAGIC = 'SONY COMPUTER ENTERTAINMENT INC.';
export const SONY_MBR_MAGIC = 'Sony Computer Entertainment Inc.';
export const MBR_OFFSETS = [0x2000, 0x3000] as const;
export const NVS_SIZE = 0x5f00;
export const directNvsMappings = [[0x0000,0x0a00,0x1c4000],[0x1300,0x1000,0x1c6000],[0x2300,0x0200,0x1c7000],
  [0x2500,0x0200,0x1c7200],[0x4700,0x0800,0x1ca000],[0x4f00,0x1000,0x1d0000]] as const;
export const bankedNvsMappings = [
  [0x0a00,0x0900,0x1c5000,0x1ce000,0x1cf000,'Persistent controls and Error Manager'],
  [0x2700,0x2000,0x1c8000,0x1cb000,0x1cd000,'OSAREA'],
] as const;

const signature = (bytes: Uint8Array, offset: number, magic: string) =>
  bytes.length >= offset + magic.length && Array.from(magic).every((character, index) => bytes[offset + index] === character.charCodeAt(0));

export function hasSonyRootMap(bytes: Uint8Array) {
  if (bytes.length < 0x1000 || !signature(bytes, 0, SONY_ROOT_MAGIC)) return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return header.getUint32(0x20, true) === 1 && header.getUint32(0x24, true) === MBR_OFFSETS[0] / 0x200
    && header.getUint32(0x28, true) === MBR_OFFSETS[1] / 0x200 && bytes.subarray(0x3c, 0x1000).every(byte => byte === 0);
}

export function hasKnownNvsLayout(bytes: Uint8Array) {
  return bytes.length >= NOR_SIZE && bytes.subarray(NOR_SIZE).every(byte => byte === 0xff)
    && hasSonyRootMap(bytes) && MBR_OFFSETS.some(offset => signature(bytes, offset, SONY_MBR_MAGIC));
}

export function resemblesRawNor(bytes: Uint8Array) {
  return (bytes.length >= NOR_SIZE && bytes.subarray(NOR_SIZE).every(byte => byte === 0xff)) ||
    signature(bytes, 0, SONY_ROOT_MAGIC) ||
    MBR_OFFSETS.some(offset => signature(bytes, offset, SONY_MBR_MAGIC));
}
