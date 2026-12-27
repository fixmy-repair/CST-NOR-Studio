import type {IdentityRestoreGroup, IdentityRestoreRow, ManualRecipe, NorComparison, NorEdit, NorReport} from '../lib/nor';
import type { ConsoleEdition } from '../lib/console-identity';
import type { IdentityEdits } from '../lib/identity-fields';
import type { HdmiPreview, HdmiSource, HdmiTarget } from '../lib/hdmi-conversion';
import type { NorSession } from './NorSession';

export type EditResult = {report: NorReport; edits: NorEdit[]};
export type ExportResult = {bytes: ArrayBuffer; manifest: ReturnType<typeof import('../lib/nor').manifest>; report: NorReport; clearedErrorRecords: number};
export type IdentityRestorePreimage = {sourceSha256: string; targetSha256: string};
export type IdentityRestorePreview = IdentityRestorePreimage & {rows: IdentityRestoreRow[]};
export type HdmiExport = Omit<Awaited<ReturnType<NorSession['exportHdmi']>>, 'bytes'> & {bytes: ArrayBuffer};
export interface NorActions {
  open: {payload: {bytes: ArrayBuffer; name: string}; result: NorReport};
  compare: {payload: {bytes: ArrayBuffer; name: string}; result: NorComparison};
  recipe: {payload: {recipe: ManualRecipe}; result: EditResult};
  'set-lan-mac': {payload: {address: string}; result: EditResult};
  'set-identity': {payload: {values: IdentityEdits}; result: EditResult};
  'repair-wireless-addresses': {payload: {address: string; sourceSha256: string}; result: EditResult};
  'validate-hdmi': {payload: {sourceSha256: string}; result: HdmiSource};
  'preview-hdmi': {payload: {sourceSha256: string; target: HdmiTarget}; result: HdmiPreview};
  'export-hdmi': {payload: {sourceSha256: string; outputSha256: string; target: HdmiTarget}; result: HdmiExport};
  'set-model-sku': {payload: {model: string}; result: EditResult};
  'preview-identity-restore': {payload: {bytes: ArrayBuffer}; result: IdentityRestorePreview};
  'restore-identity': {payload: {bytes: ArrayBuffer; selection: IdentityRestoreGroup[]; preimage: IdentityRestorePreimage}; result: EditResult};
  'set-edition': {payload: {edition: ConsoleEdition; syncSku: boolean}; result: EditResult};
  revert: {payload: undefined; result: EditResult};
  export: {payload: {name?: string; clearErrorManager?: boolean}; result: ExportResult};
  report: {payload: undefined; result: NorReport};
  image: {payload: undefined; result: ArrayBuffer};
}
export type NorAction = keyof NorActions;
export type NorRequest = {[K in NorAction]: {id: number; action: K; payload: NorActions[K]['payload']}}[NorAction];
export type NorReply = {id: number; ok: true; result: unknown} | {id: number; ok: false; error: string};
