import { CompanionClient } from './companionClient';
import { NOR_SIZE } from './nor';

const chunkSize = 64 * 1024;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

type VerifiedWrite = { changedSectors: number; verifiedBytes: number; sha256: string };
type Status = {
  state: 'reading' | 'uploading' | 'writing' | 'complete' | 'failed';
  bytes: number;
  base64?: string;
  error?: string;
  result?: VerifiedWrite;
};

class FlashStatusError extends Error {}

class SafariFlashJob {
  private readonly path = `/api/v1/safari/flash/${crypto.randomUUID()}`;

  async send(suffix = '', method = 'GET', body?: unknown): Promise<Status> {
    const response = await CompanionClient.request(this.path + suffix, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.text();
      let message: string | undefined;
      try { message = (JSON.parse(detail) as { error?: string }).error; } catch { /* Use the status. */ }
      throw new FlashStatusError(message || `Safari flash transfer failed (HTTP ${response.status}).`);
    }
    const status = await response.json() as Status;
    if (status.state === 'failed') throw new FlashStatusError(status.error || 'The flash operation failed.');
    return status;
  }

  async poll(): Promise<Status> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.send(); }
      catch (error) {
        if (error instanceof FlashStatusError || attempt >= 2) throw error;
        await pause(400);
      }
    }
  }

  async close(): Promise<void> {
    if (!CompanionClient.paired()) return;
    try { await CompanionClient.request(this.path, { method: 'DELETE' }); }
    catch { /* The bridge expires abandoned transfers. */ }
  }
}

export async function readSafariFlash(index: number, progress: (bytes: number) => void): Promise<Uint8Array> {
  const job = new SafariFlashJob();
  const image = new Uint8Array(NOR_SIZE);
  let offset = 0;
  let lastProgressAt = performance.now();
  try {
    await job.send('', 'POST', { kind: 'read', index });
    while (offset < image.length) {
      const status = await job.send(`/${offset}`);
      if (!status.base64) {
        if (status.state !== 'reading' || performance.now() - lastProgressAt > 60_000)
          throw new Error('The Safari flash read stopped delivering bytes.');
        await pause(100);
        continue;
      }
      const decoded = atob(status.base64);
      if (decoded.length !== chunkSize || (offset + decoded.length === image.length && status.state !== 'complete'))
        throw new Error('The Safari companion returned an invalid NOR chunk.');
      image.set(Uint8Array.from(decoded, character => character.charCodeAt(0)), offset);
      offset += decoded.length;
      lastProgressAt = performance.now();
      progress(offset);
    }
    return image;
  } finally {
    await job.close();
  }
}

export async function writeSafariFlash(index: number, target: Uint8Array, expectedSha256: string,
  targetSha256: string): Promise<VerifiedWrite> {
  const job = new SafariFlashJob();
  try {
    await job.send('', 'POST', { kind: 'write', index, expectedSha256, targetSha256, isolated: true });
    for (let offset = 0; offset < target.length; offset += chunkSize) {
      const chunk = target.subarray(offset, offset + chunkSize);
      let binary = '';
      for (let start = 0; start < chunk.length; start += 8192)
        binary += String.fromCharCode(...chunk.subarray(start, start + 8192));
      const base64 = btoa(binary);
      const status = await job.send(`/${offset}`, 'PUT', { base64 });
      if (status.state !== 'uploading' || status.bytes !== offset + chunk.length)
        throw new Error('The companion did not acknowledge the NOR chunk.');
    }

    let status: Status;
    try { status = await job.send('/commit', 'POST'); }
    catch (error) {
      if (error instanceof FlashStatusError) throw error;
      // A missing response does not tell us whether the write started.
      status = await job.poll();
    }
    while (status.state === 'writing') {
      await pause(300);
      status = await job.poll();
    }
    if (status.state !== 'complete' || !status.result)
      throw new Error('The companion did not confirm a completed write.');
    return status.result;
  } catch (error) {
    throw new Error(`Safari could not verify the write. Check the companion before handling the chip. ${String(error)}`);
  } finally {
    await job.close();
  }
}
