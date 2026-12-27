import type {NorAction, NorActions, NorReply} from '../domain/protocol';

type RequestArgs<K extends NorAction> = NorActions[K]['payload'] extends undefined
  ? [payload?: undefined, transfer?: Transferable[]]
  : [payload: NorActions[K]['payload'], transfer?: Transferable[]];

export interface NorEnginePort {
  request<K extends NorAction>(action: K, ...args: RequestArgs<K>): Promise<NorActions[K]['result']>;
  dispose(): void;
}

export class BrowserNorEngine implements NorEnginePort {
  private readonly worker = new Worker(new URL('../workers/nor.worker.ts', import.meta.url), {type: 'module'});
  private next = 1;
  private readonly pending = new Map<number, {resolve: (value: unknown) => void; reject: (error: Error) => void}>();

  constructor() {
    this.worker.onmessage = (event: MessageEvent<NorReply>) => {
      const task = this.pending.get(event.data.id);
      if (!task) return;
      this.pending.delete(event.data.id);
      if (event.data.ok) task.resolve(event.data.result);
      else task.reject(new Error(event.data.error));
    };
    this.worker.onerror = error => {
      for (const task of this.pending.values()) task.reject(new Error(error.message));
      this.pending.clear();
    };
  }

  request<K extends NorAction>(action: K, ...[payload, transfer = []]: RequestArgs<K>): Promise<NorActions[K]['result']> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve: resolve as (value: unknown) => void, reject});
      this.worker.postMessage({id, action, payload}, transfer);
    });
  }

  dispose() {
    this.worker.terminate();
    for (const task of this.pending.values()) task.reject(new Error('NOR worker disposed.'));
    this.pending.clear();
  }
}
