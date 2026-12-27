import { CompanionClient } from './companionClient';
const base = '/api/v1/serial';

async function token(): Promise<string> {
  return CompanionClient.token();
}

async function request<T>(path: string, key: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const reply = await CompanionClient.request(path, {
    method, signal,
    headers: { 'X-CH34X-Token': key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!reply.ok) {
    const raw = await reply.text();
    let detail = raw;
    try { const parsed = JSON.parse(raw) as { error?: string; detail?: string }; detail = parsed.error || parsed.detail || raw; } catch { /* Preserve text. */ }
    throw new Error(`Companion serial: ${detail || `HTTP ${reply.status}`}`);
  }
  if (reply.status === 204) return undefined as T;
  return reply.json() as Promise<T>;
}

export interface CompanionPort { portName: string; hardwareId?: string | null }

export class CompanionSerialPort {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  private key: string | null = null;
  private id: string | null = null;
  private pendingRead: AbortController | null = null;

  constructor(readonly name: string) {}

  static supported(): boolean { return CompanionClient.supported(); }

  static async list(): Promise<CompanionPort[]> {
    const key = await token();
    const ports = await request<unknown>(base, key);
    if (!Array.isArray(ports)) throw new Error('Companion returned an invalid serial port list.');
    return ports.filter((item): item is CompanionPort =>
      item !== null && typeof item === 'object' && typeof item.portName === 'string' && item.portName.length > 0);
  }

  async open(options: { baudRate: number; dataBits: number; stopBits: number; parity: string }): Promise<void> {
    if (options.baudRate !== 115200 || options.dataBits !== 8 || options.stopBits !== 1 || options.parity !== 'none')
      throw new Error('The companion UART connection requires 115200 8N1.');
    const key = await token();
    const opened = await request<{ id?: string }>(`${base}/sessions`, key, 'POST', { portName: this.name, baudRate: options.baudRate });
    if (!opened.id || !/^[0-9a-f-]{36}$/i.test(opened.id)) throw new Error('Companion did not return a serial session ID.');
    this.key = key;
    this.id = opened.id;
    this.readable = new ReadableStream<Uint8Array>({
      pull: async controller => {
        if (!this.key || !this.id) { controller.close(); return; }
        const abort = new AbortController();
        this.pendingRead = abort;
        try {
          const result = await request<{ hex?: string; bytesRead?: number }>(`${base}/sessions/${this.id}/read`, this.key, 'POST',
            { count: 256, timeoutMs: 2500 }, abort.signal);
          const hex = result.hex || '';
          if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error('Companion returned invalid serial bytes.');
          if (hex) controller.enqueue(Uint8Array.from(hex.match(/../g) || [], byte => Number.parseInt(byte, 16)));
        } catch (error) {
          if (!abort.signal.aborted) controller.error(error);
        } finally {
          if (this.pendingRead === abort) this.pendingRead = null;
        }
      },
      cancel: () => { this.pendingRead?.abort(); },
    }, { highWaterMark: 0 });
    this.writable = new WritableStream<Uint8Array>({
      write: async bytes => {
        if (!this.key || !this.id) throw new Error('Companion UART disconnected.');
        const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        await request(`${base}/sessions/${this.id}/write`, this.key, 'POST', { hex });
      },
    });
  }

  async close(): Promise<void> {
    this.pendingRead?.abort();
    const key = this.key, id = this.id;
    this.key = null; this.id = null;
    this.readable = null; this.writable = null;
    if (key && id) await request(`${base}/sessions/${id}`, key, 'DELETE');
  }
}
