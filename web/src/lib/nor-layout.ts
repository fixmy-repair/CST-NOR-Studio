export const NOR_SIZE = 0x200000;
export const SONY_ROOT_MAGIC = 'SONY COMPUTER ENTERTAINMENT INC.';
export const SONY_MBR_MAGIC = 'Sony Computer Entertainment Inc.';
export const MBR_OFFSETS = [0x2000, 0x3000] as const;

const signature = (bytes: Uint8Array, offset: number, magic: string) =>
  bytes.length >= offset + magic.length && Array.from(magic).every((character, index) => bytes[offset + index] === character.charCodeAt(0));

export function resemblesRawNor(bytes: Uint8Array) {
  return (bytes.length >= NOR_SIZE && bytes.subarray(NOR_SIZE).every(byte => byte === 0xff)) ||
    signature(bytes, 0, SONY_ROOT_MAGIC) ||
    MBR_OFFSETS.some(offset => signature(bytes, offset, SONY_MBR_MAGIC));
}
