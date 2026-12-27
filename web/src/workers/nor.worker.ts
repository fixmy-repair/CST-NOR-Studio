/// <reference lib="webworker" />
import {NorSession} from '../domain/NorSession';
import type {NorReply, NorRequest} from '../domain/protocol';

const session = new NorSession();
const worker = self as DedicatedWorkerGlobalScope;

worker.onmessage = async (event: MessageEvent<NorRequest>) => {
  const {id, action, payload} = event.data;
  try {
    let result: unknown;
    let transfer: Transferable[] = [];
    switch (action) {
      case 'open': result = await session.open(new Uint8Array(payload.bytes), payload.name); break;
      case 'compare': result = await session.compare(new Uint8Array(payload.bytes), payload.name); break;
      case 'recipe': result = await session.recipe(payload.recipe); break;
      case 'set-lan-mac': result = await session.lanMac(payload.address); break;
      case 'set-identity': result = await session.identity(payload.values); break;
      case 'repair-wireless-addresses': result = await session.repairWirelessAddresses(payload.address, payload.sourceSha256); break;
      case 'validate-hdmi': result = session.validateHdmi(payload.sourceSha256); break;
      case 'preview-hdmi': result = await session.previewHdmi(payload.sourceSha256, payload.target); break;
      case 'export-hdmi': {
        const exported = await session.exportHdmi(payload.sourceSha256, payload.outputSha256, payload.target);
        result = {...exported, bytes: exported.bytes.buffer};
        transfer = [exported.bytes.buffer];
        break;
      }
      case 'set-model-sku': result = await session.modelSku(payload.model); break;
      case 'preview-identity-restore': result = await session.previewIdentityRestore(new Uint8Array(payload.bytes)); break;
      case 'restore-identity': result = await session.restoreIdentity(new Uint8Array(payload.bytes), payload.selection, payload.preimage); break;
      case 'set-edition': result = await session.edition(payload.edition, payload.syncSku); break;
      case 'revert': result = session.revert(); break;
      case 'report': result = session.report(); break;
      case 'image': {
        const bytes = session.image();
        result = bytes.buffer;
        transfer = [bytes.buffer];
        break;
      }
      case 'export': {
        const exported = await session.export(payload.name, payload.clearErrorManager);
        result = {...exported, bytes: exported.bytes.buffer};
        transfer = [exported.bytes.buffer];
        break;
      }
      default: throw new Error('Unknown workbench action.');
    }
    const reply: NorReply = {id, ok: true, result};
    worker.postMessage(reply, transfer);
  } catch (error) {
    const reply: NorReply = {id, ok: false, error: error instanceof Error ? error.message : String(error)};
    worker.postMessage(reply);
  }
};
