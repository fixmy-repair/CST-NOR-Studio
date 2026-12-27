import type { FlashProgrammerPort } from './ports';
import { Ch341aProgrammer } from '../lib/ch341a';
import { Ch341BridgeProgrammer } from '../lib/ch341Bridge';

export type ProgrammerTransport = 'webusb' | 'companion';

/** A programmer family may expose more than one transport. Future devices register here. */
export interface ProgrammerProvider {
  readonly id: string;
  readonly name: string;
  readonly transport: ProgrammerTransport;
  readonly supported: () => boolean;
  connect(): Promise<FlashProgrammerPort>;
}

export const programmerProviders: readonly ProgrammerProvider[] = [
  {
    id: 'ch341a-webusb', name: 'CH341A', transport: 'webusb',
    supported: () => typeof navigator !== 'undefined' && Ch341aProgrammer.supported(),
    connect: () => Ch341aProgrammer.connect()
  },
  {
    id: 'ch341a-companion', name: 'CH341A', transport: 'companion',
    supported: () => Ch341BridgeProgrammer.supported(),
    connect: () => Ch341BridgeProgrammer.connect()
  }
];

export function preferredProgrammer(): ProgrammerProvider | undefined {
  return programmerProviders.find(provider => provider.transport === 'webusb' && provider.supported()) ??
    programmerProviders.find(provider => provider.supported());
}

export const companionUrl = 'http://localhost:34134/';
export const companionLaunchUrl = '/companion/';
