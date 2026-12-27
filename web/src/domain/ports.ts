import type {Chip} from '../lib/ch341a';
import type {UartErrorRecord} from '../lib/uart-error-record';
import type {UartLine} from '../lib/uart';

/** Browser hardware access lives behind these ports; simulated adapters can implement them. */
export interface FlashProgrammerPort {
  /** Hardware detected by the selected transport, independent of the NOR chip. */
  readonly identity: { readonly model: string; readonly hardwareId: string | null };
  readonly chip: Chip | null;
  readonly canWrite: boolean;
  close(): Promise<void>;
  redetectChip(): Promise<Chip | null>;
  readTwice(progress?: (pass: number, done: number, total: number) => void, allowBlankSpare?: boolean): Promise<Uint8Array>;
  writeChanged(target: Uint8Array, preimage: Uint8Array, progress?: (done: number, total: number) => void): Promise<number>;
}

export interface UartPort {
  subscribe(listener: (line: UartLine) => void): () => void;
  connect(): Promise<void>;
  connectCompanion(portName: string): Promise<void>;
  disconnect(): Promise<void>;
  send(command: string, confirmedStateChange?: boolean): Promise<void>;
  readErrorLog(onProgress?: (count: number, record: UartErrorRecord) => void): Promise<UartErrorRecord[]>;
  exportText(): string;
}
