import { safariCompanionRequest, usesSafariExtension } from './safariCompanion';

function localHost(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'http:' && window.location.port === '34134' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}
function base(): string { return localHost() ? '' : import.meta.env.PUBLIC_COMPANION_URL ?? 'http://127.0.0.1:34134'; }
let session: string | null = null;
let inFlight: Promise<string> | null = null;

function options(init: RequestInit = {}): RequestInit {
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const chromium = /(?:Chrome|Chromium|Edg)\/\d/.test(userAgent);
  return chromium
    ? { ...init, cache: 'no-store', targetAddressSpace: 'loopback' } as RequestInit
    : { ...init, cache: 'no-store' };
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  if (usesSafariExtension()) return safariCompanionRequest(path, init);
  try { return await fetch(`${base()}${path}`, options(init)); }
  catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Error(`Cannot reach the companion. Open the desktop utility and allow local network access if your browser asks. ${String(error)}`);
  }
}

async function pair(): Promise<string> {
  const health = await call('/api/v1/health');
  if (!health.ok) throw new Error(`Companion health check failed (HTTP ${health.status}).`);
  const version = await health.json() as { api?: number; companion?: boolean; safariTransport?: number };
  if (version.api !== 2 || version.companion !== true || (usesSafariExtension() && version.safariTransport !== 1))
    throw new Error('This companion is outdated. Install the current version to connect from the website.');
  const request = await call('/api/v1/pair/request', { method: 'POST' });
  if (!request.ok) throw new Error(`Companion pairing failed (HTTP ${request.status}).`);
  const { id } = await request.json() as { id?: string };
  if (!id || !/^[A-F0-9]{32}$/i.test(id)) throw new Error('Companion returned an invalid pairing request.');
  for (let attempt = 0; attempt < 120; attempt++) {
    const reply = await call(`/api/v1/pair/status/${id}`);
    if (!reply.ok) throw new Error(`Companion pairing status failed (HTTP ${reply.status}).`);
    const result = await reply.json() as { state?: string; token?: string };
    if (result.state === 'rejected') throw new Error('Pairing was declined in the companion utility.');
    if (result.state === 'expired') throw new Error('Pairing timed out. Try Connect again.');
    if (result.state === 'unknown') throw new Error('A newer pairing request replaced this one. Press Connect again.');
    if (result.state === 'approved') {
      if (!result.token || !/^[A-F0-9]{64}$/i.test(result.token)) throw new Error('Companion returned an invalid session.');
      return result.token;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Pairing timed out. Try Connect again.');
}

export class CompanionClient {
  static supported(): boolean { return typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' ||
      (window.location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(window.location.hostname))); }
  static paired(): boolean { return session !== null; }
  static async token(): Promise<string> {
    if (!this.supported()) throw new Error('The companion requires the secure public website.');
    if (session) return session;
    if (!inFlight) inFlight = pair().finally(() => { inFlight = null; });
    session = await inFlight;
    return session;
  }
  static async request(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.token();
    const reply = await call(path, { ...init, headers: { ...init.headers, 'X-CH34X-Token': token } });
    if (reply.status === 401) session = null;
    return reply;
  }
  static async disconnect(): Promise<void> {
    if (session) {
      const reply = await this.request('/api/v1/companion/revoke', { method: 'POST' });
      if (!reply.ok && reply.status !== 401)
        throw new Error(`Could not unpair the companion (HTTP ${reply.status}).`);
    }
    session = null;
  }
  static async rePair(): Promise<string> {
    if (inFlight) throw new Error('Pairing is already in progress.');
    await this.disconnect();
    return this.token();
  }
  static async quit(): Promise<void> {
    if (!session) throw new Error('Connect the companion first.');
    const reply = await this.request('/api/v1/companion/quit', { method: 'POST' });
    if (!reply.ok) throw new Error(`Companion quit request failed (HTTP ${reply.status}).`);
    session = null;
  }
}
