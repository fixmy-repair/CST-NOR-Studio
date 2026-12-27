import { identifyChip, type Chip } from './ch341a';
import { NOR_SIZE } from './nor';
import type { FlashProgrammerPort } from '../domain/ports';
import { CompanionClient } from './companionClient';
import { usesSafariExtension } from './safariCompanion';
import { readSafariFlash, writeSafariFlash } from './safariFlash';

async function bridgeFailure(response: Response, operation: string): Promise<Error> {
  const raw = await response.text();
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: unknown };
    if (typeof parsed.error === 'string') detail = parsed.error;
  } catch { /* Preserve a plain-text bridge response. */ }
  if (detail.includes('0xE00002C5'))
    detail = 'The CH341 USB interface is busy. Disconnect it from any other app or browser, then retry.';
  return new Error(`${operation}: ${detail || `HTTP ${response.status}`}`);
}

/** Native CH341 access through an explicitly paired local companion. */
export class Ch341BridgeProgrammer implements FlashProgrammerPort {
  readonly identity: { readonly model: string; readonly hardwareId: string | null };
  chip: Chip | null;
  get canWrite(): boolean { return this.writeSupported && this.chip?.id === 'EF7015'; }
  private token: string | null;
  private readonly index: number;
  private readonly writeSupported: boolean;

  private constructor(token: string, index: number, chip: Chip | null, canWrite: boolean, hardwareId: string | null) {
    this.token = token;
    this.index = index;
    this.chip = chip;
    this.writeSupported = canWrite;
    this.identity = { model: 'CH341A', hardwareId };
  }

  static supported(): boolean {
    return CompanionClient.supported();
  }

  static async connect(): Promise<Ch341BridgeProgrammer> {
    if (!this.supported()) throw new Error('The local companion requires the secure website.');
    const token = await CompanionClient.token();
    const healthReply = await CompanionClient.request('/api/v1/health');
    if (!healthReply.ok) throw new Error(`CH34x bridge health check failed (${healthReply.status}).`);
    const health = await healthReply.json() as { ps5NorWrite?: boolean };
    const request = async (path: string): Promise<Response> => {
      const response = await CompanionClient.request(path);
      if (!response.ok) throw await bridgeFailure(response, 'CH34x bridge');
      return response;
    };
    const devices = await (await request('/api/v1/programmers')).json() as unknown;
    if (!Array.isArray(devices) || devices.length === 0) throw new Error('No native CH341 programmer was found. Check the USB connection and bridge process.');
    const first = devices[0] as { index?: unknown; id?: { vendorId?: unknown; productId?: unknown } | null };
    const index = first.index;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw new Error('CH34x bridge returned an invalid programmer index.');
    const vendorId = first.id?.vendorId, productId = first.id?.productId;
    const hardwareId = typeof vendorId === 'number' && typeof productId === 'number'
      ? `${vendorId.toString(16).padStart(4, '0')}:${productId.toString(16).padStart(4, '0')}`.toUpperCase()
      : null;
    const reply = await (await request(`/api/v1/programmers/${index}/flash/id`)).json() as { hex?: string };
    const id = reply.hex?.toUpperCase() ?? '';
    const chip = identifyChip(id);
    return new Ch341BridgeProgrammer(token, index, chip?.size === NOR_SIZE && id === 'EF7015' ? chip : null, health.ps5NorWrite === true, hardwareId);
  }

  async close(): Promise<void> { this.token = null; }

  async redetectChip(): Promise<Chip | null> {
    this.chip = null;
    if (!this.token) throw new Error('CH34x bridge is disconnected.');
    const response = await CompanionClient.request(`/api/v1/programmers/${this.index}/flash/id`);
    if (!response.ok) throw await bridgeFailure(response, 'NOR chip detection');
    const { hex } = await response.json() as { hex?: string };
    const id = hex?.toUpperCase() ?? '';
    const chip = identifyChip(id);
    this.chip = chip?.size === NOR_SIZE && id === 'EF7015' ? chip : null;
    return this.chip;
  }

  async readTwice(progress?: (pass: number, done: number, total: number) => void, allowBlankSpare = false): Promise<Uint8Array> {
    if (!this.token) throw new Error('CH34x bridge is disconnected.');
    if (!this.chip) throw new Error('No supported 2 MiB NOR chip is detected. Re-detect the chip before reading.');
    let first: Uint8Array | null = null;
    for (let pass = 1; pass <= 2; pass++) {
      progress?.(pass, 0, NOR_SIZE);
      const bytes = usesSafariExtension()
        ? await readSafariFlash(this.index, done => progress?.(pass, done, NOR_SIZE))
        : await this.readDirect(pass, progress);
      if (first === null) first = bytes;
      else {
        for (let i = 0; i < NOR_SIZE; i++)
          if (first[i] !== bytes[i]) throw new Error(`Native CH341 reads differ at NOR offset 0x${i.toString(16).toUpperCase()}. Check clip contact and voltage.`);
      }
    }
    if (!first) throw new Error('No NOR data was read.');
    if (!allowBlankSpare && (first.every(value => value === 0xFF) || first.every(value => value === 0x00)))
      throw new Error('Both reads contain only erased or zero bytes. Check clip contact and power.');
    return first;
  }

  private async readDirect(pass: number, progress?: (pass: number, done: number, total: number) => void): Promise<Uint8Array> {
    let reply: Response;
    try {
      reply = await CompanionClient.request(`/api/v1/programmers/${this.index}/flash/ps5-nor`);
    } catch (error) {
      throw new Error(`Native CH341 read ${pass}/2 failed. Check the bridge, USB connection, and clip. ${String(error)}`);
    }
    if (!reply.ok) throw await bridgeFailure(reply, `Native CH341 read ${pass}/2`);
    const bytes = new Uint8Array(NOR_SIZE);
    let received = 0;
    try {
      if (reply.body) {
        const reader = reply.body.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (received + value.length > NOR_SIZE)
              throw new Error(`Native CH341 read ${pass}/2 exceeded the expected 2 MiB.`);
            bytes.set(value, received);
            received += value.length;
            progress?.(pass, received, NOR_SIZE);
          }
        } finally {
          reader.releaseLock();
        }
      } else {
        const complete = new Uint8Array(await reply.arrayBuffer());
        received = complete.length;
        if (received <= NOR_SIZE) bytes.set(complete);
        progress?.(pass, Math.min(received, NOR_SIZE), NOR_SIZE);
      }
    } catch (error) {
      throw new Error(`Native CH341 read ${pass}/2 was interrupted after ${received} bytes. Check USB, the clip, and the companion. ${String(error)}`);
    }
    if (received !== NOR_SIZE) throw new Error(`Native CH341 read ${pass}/2 returned ${received} bytes; expected ${NOR_SIZE}.`);
    return bytes;
  }

  async writeChanged(target: Uint8Array, preimage: Uint8Array,
    progress?: (done: number, total: number) => void): Promise<number> {
    if (!this.canWrite || !this.token) throw new Error('Native companion NOR writing is disabled in this build.');
    if (target.length !== NOR_SIZE || preimage.length !== NOR_SIZE) throw new Error('Target and backup must each be exactly 2 MiB.');
    const sha256 = async (bytes: Uint8Array) => {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
      return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    };
    const expectedHash = await sha256(preimage);
    const targetHash = await sha256(target);
    const result = usesSafariExtension()
      ? await writeSafariFlash(this.index, target, expectedHash, targetHash)
      : await this.writeDirect(target, expectedHash, targetHash);
    if (result.verifiedBytes !== NOR_SIZE || result.sha256 !== targetHash ||
        !Number.isInteger(result.changedSectors) || (result.changedSectors ?? -1) < 0)
      throw new Error('Bridge did not return a valid full-chip verification result. Do not install the chip.');
    progress?.(result.changedSectors!, result.changedSectors!);
    return result.changedSectors!;
  }

  private async writeDirect(target: Uint8Array, expectedHash: string, targetHash: string) {
    let reply: Response;
    try {
      reply = await CompanionClient.request(`/api/v1/programmers/${this.index}/flash/ps5-nor/program`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-CH34X-Isolated-Chip': 'yes',
          'X-CH34X-Expected-SHA256': expectedHash,
          'X-CH34X-Target-SHA256': targetHash
        },
        body: new Blob([target as BlobPart])
      });
    } catch (error) {
      throw new Error(`Native bridge write interrupted. Do not install the chip. Check the bridge and USB connection. ${String(error)}`);
    }
    if (!reply.ok) throw new Error(`Native bridge write stopped: ${await reply.text()}`);
    return await reply.json() as { changedSectors?: number; verifiedBytes?: number; sha256?: string };
  }
}
