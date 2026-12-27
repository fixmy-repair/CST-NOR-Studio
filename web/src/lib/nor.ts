import { driveThermalSource, formatStoredTemperature, thermalZones, type DriveThermalSource, type ThermalZone } from './thermal';
import { compareBankDisplay, compareErrorRings, readDetectCounts, type RingComparison } from './error-manager-rings';
import { readFcHistory, type FcHistory } from './fc-history';
import { projectRailProfile, type RailProfile } from './rail-profile';
import { matchI2cHistory, readI2cCandidates, type I2cCandidate } from './i2c-nor';
import { matchPsqHistory, readPsqHistory, type PsqHistory } from './psq-history';
import catalog from '../generated/fields.json';
import repairContract from '../generated/repair-contract.json';
import { consoleInformation, editionOffset, editionProfileOffset, modelOffset, type ConsoleEdition, type ConsoleInformation } from './console-identity';
import { cfiEditionSuffix, cfiFamily, cfiModelGroups } from './cfi-models';
import { decodeIdentityText, identityEditFields, identityFields, identityProvisioningChecks, normalizeIdentityInput, wirelessAddressTriplet, type IdentityEditField, type IdentityEdits, type NorIdentityField } from './identity-fields';
import { parseEmcSlot, type EmcFirmwareSlot } from './emc-slb2';
import { MBR_OFFSETS, NOR_SIZE, SONY_MBR_MAGIC, SONY_ROOT_MAGIC } from './nor-layout';

export { thermalZones, type ThermalZone } from './thermal';

export { NOR_SIZE } from './nor-layout';
export const NVS_SIZE = 0x5f00;
export type Bank = 'active' | 'inactive' | 'primary' | 'alternate';
export type State = 'Passed' | 'Warning' | 'Damage';
export type Check = { Code: string; Category: string; State: State; Summary: string; Details: string; PhysicalOffset?: number; VirtualOffset?: number };
export type Checksum = { Name: string; VirtualOffset: number; Length: number; ChecksumOffset: number; StoredChecksum: number; WordSum: number; IsValid: boolean };
export type Selection = { VirtualOffset: number; Length: number; StatusPhysicalAddress: number; Status: number; ActiveBank: string; ActivePhysicalOffset: number };
export type Field = { VirtualOffset: number; Width: number; Partition: string; FieldName: string; DataTypeAndEndianness: string; AccessDirection: string; EvidenceClassification: string; Confidence: string; EvidenceNote:string; PhysicalOffset: number | null; RawHex: string };
export type ErrorRecord = { Index: number; VirtualOffset: number; ErrorEventCode: number; RtcCounterRaw: number; PowerStateSnapshot: number; PowerUpCauseSnapshot: number; PowerSequenceStepIdRaw: number; DevicePowerMgmtBitmap: number; SocTemperatureRaw: number; ExternalTemperatureRaw: number; ReservedRawHex: string; I2cHistoryCandidates?: I2cCandidate[]; RailProfile?: RailProfile; PsqHistoryCandidates?: PsqHistory[]; PsqContext?: {Histories: PsqHistory[]; Slots: number[]} };
export type Slot = EmcFirmwareSlot;
export type UsbPdcSlot = {Slot:'A'|'B';PhysicalOffset:number;State:'Erased'|'Valid'|'Invalid';MagicValid:boolean;Selected:boolean;ContainerVersion:number|null;ImageSize:number|null;ImageSha256:string|null;MetadataRawHex:string|null;FirmwareIcType:number|null;ControllerVendor:string|null;BootVersion:number|null;MainVersion:number|null;NativeImageValid:boolean|null;VectorTableOffset:number|null;InitialStackPointer:number|null;PopulatedVectorSpanCount:number|null;NonzeroHandlerCount:number|null;PostContainerFirstProgrammedPhysicalOffset:number|null;Diagnostic:string};
export type SavedLogHeader = { Bank:'Primary/A'|'Alternate/B'; CategoryId:number; PhysicalOffset:number; EntryWidthRaw:number; FormatVersionRaw:number; DeclaredPayloadLength:number; ReadbackModeRaw:number; RawHeaderHex:string };
export type SavedLogCategory5Ring = {Bank:'Primary/A'|'Alternate/B';FormatVersion:7|8;PhysicalHeaderOffset:number;AppendGateRaw:number;NextWriteIndexRaw:number;SlotCount:number;SlotWidth:number;PopulatedSlots:{Index:number;PhysicalOffset:number;RawHex:string;ErrorValueRaw?:number;ClockRaw?:number}[]};
export type VideoModeValue = { RawValue: number; RawHex: string; Label: string; Known: boolean };
export type VideoOutput = { Active: VideoModeValue; Primary: VideoModeValue; Alternate: VideoModeValue; ActiveBank: 'Primary/A'|'Alternate/B'; SelectorRaw: number; CopiesAgree: boolean };
export type HdmiIcConfiguration = { DisableRaw:number; TransmitterTypeRaw:number; RawPairHex:string; StoredType:string; CommandChoice:number|null; ObservedReferencePart:string|null; Known:boolean; HwctrlChecksumValid:boolean };
export type BluetoothFilter = {Index:number;VirtualOffset:number;Address:string;RawHex:string;ScanClass:'Candidate'|'BeyondCallCap'|'AfterTerminator'};
export type NorReport = { SourceName: string; SourceLength: number; NormalizedSha256: string; RemovedErasedPadding: boolean; Identity: { BoardIdHex: string; LanMac: string; LanMacRawHex: string; StoredChecksum: number; CalculatedChecksum: number; ChecksumValid: boolean }; Console:ConsoleInformation; IdentityFields:NorIdentityField[]; HdmiIc:HdmiIcConfiguration; BankSelections: Selection[]; Checksums: Checksum[]; ValidationChecks: Check[]; Fields: Field[]; ErrorManagerRecords: ErrorRecord[]; ErrorManagerRingComparison?: RingComparison; ErrorManagerPrimaryRecords:ErrorRecord[]; ErrorManagerAlternateRecords:ErrorRecord[]; SavedFcCommands:FcHistory[]; SavedLogHeaders:SavedLogHeader[]; SavedLogCategory5Rings:SavedLogCategory5Ring[]; VideoOutput:VideoOutput; ThermalZones:ThermalZone[]; DriveThermalSource:DriveThermalSource; BluetoothFilters:BluetoothFilter[]; FirmwareSlots: Slot[]; UsbPdcSlots: UsbPdcSlot[]; IsStructurallyValid: boolean; HasDamageIndicators: boolean };
export type NorEdit = { PhysicalOffset: number; VirtualOffset: number | null; OldHex: string; NewHex: string; Reason: string };
export type DiffRun = { PhysicalOffset: number; Length: number; BeforeHex: string; AfterHex: string };
export type RepairFieldDifference = { Name:string;Copy:'Direct'|'Primary/A'|'Alternate/B';VirtualOffset:number;Length:number;Category:string;Disposition:'Preserve recipient'|'Diagnostic only';BeforeHex:string;AfterHex:string };
export type NorComparison = { CurrentSource: string; ComparedSource: string; CurrentSha256: string; ComparedSha256: string; DifferingByteCount: number; DifferingRunCount: number; Runs: DiffRun[]; IsIdentical: boolean; Assessment: string; ModeledDifferences:RepairFieldDifference[]; UnclassifiedPhysicalByteCount:number };
export type ManualRecipe = { sourceSha256: string; boardIdHex: string; physicalOffset: number; expectedHex: string; replacementHex: string; reason: string };
export type Normalized = { bytes: Uint8Array; sourceLength: number; removedErasedPadding: boolean };

const direct = [[0x0000,0x0a00,0x1c4000],[0x1300,0x1000,0x1c6000],[0x2300,0x0200,0x1c7000],[0x2500,0x0200,0x1c7200],[0x4700,0x0800,0x1ca000],[0x4f00,0x1000,0x1d0000]] as const;
const banked = [[0x0a00,0x0900,0x1c5000,0x1ce000,0x1cf000],[0x2700,0x2000,0x1c8000,0x1cb000,0x1cd000]] as const;
const checksumBlocks = [['EMC ID',0x0000,0x0040,0x003e],['EMC HWCTRL',0x0040,0x01c0,0x01fe],['EMC THERMAL',0x0200,0x0700,0x08fe],['EMC HWCTRL2',0x0900,0x00c0,0x09be]] as const;
const hex = (bytes: Uint8Array) => Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('').toUpperCase();
const h = (n: number, width = 6) => '0x' + n.toString(16).padStart(width,'0').toUpperCase();
const u16 = (b: Uint8Array, i: number) => b[i] | (b[i+1] << 8);
const u32 = (b: Uint8Array, i: number) => (b[i] | b[i+1] << 8 | b[i+2] << 16 | b[i+3] << 24) >>> 0;
const be32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i+1] << 16) | (b[i+2] << 8) | b[i+3]) >>> 0;
const ascii = (b: Uint8Array) => new TextDecoder('ascii').decode(b);
const sumWords = (b: Uint8Array) => { let sum = 0; for (let i=0;i<b.length;i+=2) sum = (sum + u16(b,i)) & 0xffff; return sum; };
const all = (b: Uint8Array, value: number) => b.every(n => n === value);
export const sha256 = async (bytes: Uint8Array): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)));
export function normalize(input: Uint8Array): Normalized {
  if (input.length < NOR_SIZE) throw new Error(`NOR is too short: ${input.length} bytes; expected 2 MiB.`);
  if (input.subarray(NOR_SIZE).some(n => n !== 0xff)) throw new Error('Programmer tail contains non-erased data; refusing to discard it.');
  return { bytes: input.slice(0,NOR_SIZE), sourceLength: input.length, removedErasedPadding: input.length > NOR_SIZE };
}
export function translate(nor: Uint8Array, offset: number, bank: Bank = 'active'): number | null {
  if (!Number.isInteger(offset) || offset < 0 || offset >= NVS_SIZE || nor.length !== NOR_SIZE) return null;
  for (const [start,length,physical] of direct) if (offset >= start && offset < start+length) return physical+offset-start;
  for (const [start,length,primary,alternate,status] of banked) if (offset >= start && offset < start+length) {
    const activePrimary = !!(nor[status] & 0x80);
    const usePrimary = bank === 'primary' || (bank === 'active' && activePrimary) || (bank === 'inactive' && !activePrimary);
    return (usePrimary ? primary : alternate)+offset-start;
  }
  return null;
}
export function reconstruct(nor: Uint8Array, bank: Bank = 'active'): { nvs: Uint8Array; selections: Selection[] } {
  if (nor.length !== NOR_SIZE) throw new Error('Expected normalized 2 MiB NOR.');
  const nvs = new Uint8Array(NVS_SIZE).fill(0xff);
  for (const [start,length,physical] of direct) nvs.set(nor.subarray(physical,physical+length),start);
  const selections: Selection[] = [];
  for (const [start,length,primary,alternate,status] of banked) {
    const activePrimary = !!(nor[status] & 0x80);
    const usePrimary = bank === 'primary' || (bank === 'active' && activePrimary) || (bank === 'inactive' && !activePrimary);
    nvs.set(nor.subarray(usePrimary ? primary : alternate,(usePrimary ? primary : alternate)+length),start);
    selections.push({ VirtualOffset:start, Length:length, StatusPhysicalAddress:status, Status:nor[status], ActiveBank:activePrimary?'primary':'alternate', ActivePhysicalOffset:activePrimary?primary:alternate });
  }
  return {nvs,selections};
}
const videoModeLabels: Record<number,string> = {0:'1080p',1:'1080i',2:'720p',4:'2160p',6:'1440p',19:'Automatic'};
/** Read-only Registry VIDEOOUT_mode preference; it is not a live HDMI signal measurement. */
export function videoOutput(nor: Uint8Array): VideoOutput {
  const read = (bank: 'primary'|'alternate'): VideoModeValue => {
    const nvs = reconstruct(nor,bank).nvs;
    const bytes = nvs.subarray(0x3748,0x374c);
    const raw = u32(bytes,0) | 0;
    const label = videoModeLabels[raw];
    return {RawValue:raw,RawHex:hex(bytes),Label:label ? `${label} (${raw})` : `Unknown(raw ${raw})`,Known:!!label};
  };
  const primary=read('primary'), alternate=read('alternate');
  const selector=nor[0x1cd000], activePrimary=!!(selector&0x80);
  return {Active:activePrimary?primary:alternate,Primary:primary,Alternate:alternate,ActiveBank:activePrimary?'Primary/A':'Alternate/B',SelectorRaw:selector,CopiesAgree:primary.RawHex===alternate.RawHex};
}
/** Sony's stored two-byte HDMI ctype choice; not a physical chip identification. */
export function hdmiIcConfiguration(nvs:Uint8Array, hwctrlChecksumValid:boolean):HdmiIcConfiguration {
  const disable=nvs[0x61],transmitter=nvs[0x62],raw=`${hex(nvs.subarray(0x61,0x62))}/${hex(nvs.subarray(0x62,0x63))}`;
  const choices:Record<string,[string,number]>={'00/FF':['Off',0],'FF/FF':['Flava3',1],'FF/01':['Verde',2],'00/01':['Manufacturing mode',3]};
  const choice=choices[raw];
  const referencePart=choice?.[1]===1?'Panasonic MN864739':choice?.[1]===2?'Realtek RTD2175P':null;
  return {DisableRaw:disable,TransmitterTypeRaw:transmitter,RawPairHex:raw,StoredType:choice?.[0]??`Unknown(raw ${raw})`,CommandChoice:choice?.[1]??null,ObservedReferencePart:referencePart,Known:!!choice,HwctrlChecksumValid:hwctrlChecksumValid};
}
const errorManagerOffset = 0x0b00;
const errorManagerSlotSize = 0x20;
const errorManagerSlotCount = 64;
const errorManagerSlotIsEmpty = (slot: Uint8Array) => u32(slot, 0) === 0xffffffff || all(slot, 0);

export function parseErrorRecords(nvs: Uint8Array, histories: readonly PsqHistory[] = [], i2c: readonly I2cCandidate[] = []): ErrorRecord[] {
  const result: ErrorRecord[] = [];
  for (let index=0;index<errorManagerSlotCount;index++) {
    const offset=errorManagerOffset+index*errorManagerSlotSize;
    const slot=nvs.subarray(offset,offset+errorManagerSlotSize);
    if (errorManagerSlotIsEmpty(slot)) continue;
    const record: ErrorRecord = {Index:index,VirtualOffset:offset,ErrorEventCode:u32(slot,0),RtcCounterRaw:u32(slot,4),PowerStateSnapshot:u32(slot,8),PowerUpCauseSnapshot:u32(slot,12),PowerSequenceStepIdRaw:u16(slot,16),DevicePowerMgmtBitmap:u16(slot,18),SocTemperatureRaw:u16(slot,20),ExternalTemperatureRaw:u16(slot,22),ReservedRawHex:hex(slot.subarray(24,32))};
    const access = matchI2cHistory(record,i2c);
    if (access.length) record.I2cHistoryCandidates = access;
    const prefix = record.ErrorEventCode >>> 16;
    if ((prefix===0xc011 || prefix===0xc015) && nvs.length>=0x24ac && sumWords(nvs.subarray(0x40,0x200))===0)
      record.RailProfile = projectRailProfile(nvs,prefix,access);
    const matches = matchPsqHistory(record, histories);
    if (matches.length) record.PsqHistoryCandidates = matches;
    result.push(record);
  }
  // Context comparisons stay bank-local and never participate in report translation.
  for (const history of histories) {
    if (history.StatusRaw !== 0) continue;
    const peers = result.filter(r => r.RtcCounterRaw === history.RtcCounterRaw &&
      r.PowerSequenceStepIdRaw === history.LastStep);
    const slots = peers.map(r => r.Index);
    for (const r of peers) {
      r.PsqContext ??= {Histories: [], Slots: slots};
      r.PsqContext.Histories.push(history);
    }
  }
  return result;
}

export function clearErrorManager(nor: Uint8Array): {bytes: Uint8Array; edits: NorEdit[]} {
  if (nor.length !== NOR_SIZE) throw new Error('Expected normalized 2 MiB NOR.');
  const bytes = nor.slice();
  const edits: NorEdit[] = [];
  for (const bank of ['primary', 'alternate'] as const) {
    const start = translate(nor, errorManagerOffset, bank)!;
    for (let index = 0; index < errorManagerSlotCount; index++) {
      const relativeOffset = index * errorManagerSlotSize;
      const physicalOffset = start + relativeOffset;
      const slot = bytes.subarray(physicalOffset, physicalOffset + errorManagerSlotSize);
      if (errorManagerSlotIsEmpty(slot)) continue;
      const oldHex = hex(slot);
      // A fully erased slot is an observed empty record. Keep existing empty encodings.
      slot.fill(0xff);
      edits.push({
        PhysicalOffset: physicalOffset,
        VirtualOffset: errorManagerOffset + relativeOffset,
        OldHex: oldHex,
        NewHex: hex(slot),
        Reason: `Clear Error Manager record ${index} (${bank} bank)`,
      });
    }
  }
  return {bytes, edits};
}
export function savedLogHeaders(nor:Uint8Array):SavedLogHeader[]{
  const headers:SavedLogHeader[]=[];
  const categories:[[number,number],...Array<[number,number]>]=[[0,0x020],[6,0x1bc],[1,0x420],[2,0x620],[3,0x820],[4,0x920],[5,0xa00]];
  for(const [bank,base] of [['Primary/A',0x120000],['Alternate/B',0x121000]] as const)
    for(const [category,offset] of categories){const p=base+offset,b=nor.subarray(p,p+0x20);headers.push({Bank:bank,CategoryId:category,PhysicalOffset:p,EntryWidthRaw:b[2],FormatVersionRaw:u16(b,6),DeclaredPayloadLength:u32(b,8),ReadbackModeRaw:u32(b,12),RawHeaderHex:hex(b)});}
  return headers;
}
export function savedLogCategory5(nor:Uint8Array):SavedLogCategory5Ring[]{
  const rings:SavedLogCategory5Ring[]=[];
  for(const [bank,base] of [['Primary/A',0x120000],['Alternate/B',0x121000]] as const){
    const p=base+0xa00,header=nor.subarray(p,p+0x20),version=u16(nor,base);
    if((version!==7&&version!==8)||header[0]!==5||header[2]!== (version===7?0x20:8)||u16(header,6)!==version||u32(header,8)!==0x5e0)continue;
    const width=version===7?0x20:8,count=version===7?47:188,slots:SavedLogCategory5Ring['PopulatedSlots']=[];
    for(let index=0;index<count;index++){
      const physical=base+0xa20+index*width,raw=nor.subarray(physical,physical+width);
      if(all(raw,0xff))continue;
      slots.push({Index:index,PhysicalOffset:physical,RawHex:hex(raw),...(version===8?{ErrorValueRaw:u32(raw,0),ClockRaw:u32(raw,4)}:{})});
    }
    rings.push({Bank:bank,FormatVersion:version,PhysicalHeaderOffset:p,AppendGateRaw:header[3],NextWriteIndexRaw:u16(header,4),SlotCount:count,SlotWidth:width,PopulatedSlots:slots});
  }
  return rings;
}
export function bluetoothFilters(nvs:Uint8Array):BluetoothFilter[]{const filters:BluetoothFilter[]=[];let ended=false,candidates=0;for(let i=0;i<512;i++){const p=0x1300+i*8,raw=nvs.subarray(p,p+8);if(all(raw,0xff)){ended=true;continue;}if(all(raw,0))continue;const scanClass=ended?'AfterTerminator':candidates<32?'Candidate':'BeyondCallCap';if(!ended)candidates++;filters.push({Index:i,VirtualOffset:p,Address:hex(raw.subarray(0,6)).match(/../g)!.reverse().join(':'),RawHex:hex(raw),ScanClass:scanClass});}return filters;}
function add(checks: Check[], code: string, category: string, state: State, summary: string, details: string, physical?: number, virtual?: number) {
  checks.push({Code:code,Category:category,State:state,Summary:summary,Details:details,...(physical===undefined?{}:{PhysicalOffset:physical}),...(virtual===undefined?{}:{VirtualOffset:virtual})});
}
function addEmcChecks(checks: Check[], slot: EmcFirmwareSlot) {
  const prefix = `FW${slot.Slot}`;
  const label = `EMC slot ${slot.Slot}`;
  const structureState = slot.Slb2Valid ? 'Passed'
    : slot.Diagnostics.some(diagnostic => diagnostic.Severity === 'Error') ? 'Damage' : 'Warning';
  const structureSummary = { Passed: 'structure is valid', Warning: 'format is unsupported', Damage: 'structure is invalid' };
  add(checks, `${prefix}01`, 'Firmware', structureState, `${label} SLB2 ${structureSummary[structureState]}`,
    slot.Slb2Valid
      ? 'SLB2 v3 header, declared extent, IPL and version entries, entry bounds, and non-overlap passed.'
      : slot.Diagnostics.map(diagnostic => diagnostic.Message).join(' '), slot.PhysicalOffset);

  const metadataPresent = slot.Version !== null && slot.IplSize !== null && slot.IplSize > 0;
  add(checks, `${prefix}02`, 'Firmware', metadataPresent ? 'Passed' : 'Warning',
    `${label} metadata is ${metadataPresent ? 'readable' : 'incomplete'}`,
    metadataPresent ? `Version ${slot.Version}. IPL size ${h(slot.IplSize!)} bytes.`
      : 'The version or nonempty IPL size could not be recovered.', slot.PhysicalOffset);

  add(checks, `${prefix}03`, 'Firmware', slot.LoaderSectorCountMatches ? 'Passed' : 'Warning',
    `${label} MBR loader extent ${slot.LoaderSectorCountMatches ? 'matches C0000001' : 'is inconsistent or unavailable'}`,
    slot.RequiredLoaderSectorCount === null
      ? `MBR count ${h(slot.MbrLoaderSectorCount)}. C0000001 size could not be recovered.`
      : `MBR count ${h(slot.MbrLoaderSectorCount)}. C0000001 requires ${h(slot.RequiredLoaderSectorCount)} sectors.`,
    slot.MbrLoaderCountPhysicalOffset);
}
async function usbPdcSlot(nor:Uint8Array,offset:number,name:'A'|'B',selected:boolean):Promise<UsbPdcSlot>{
  const bytes=nor.subarray(offset,offset+0x10000),erased=all(bytes,0xff),magic=ascii(bytes.subarray(0,4))==='SLB2';
  const base={Slot:name,PhysicalOffset:offset,MagicValid:magic,Selected:selected,ContainerVersion:null,ImageSize:null,ImageSha256:null,MetadataRawHex:null,FirmwareIcType:null,ControllerVendor:null,BootVersion:null,MainVersion:null,NativeImageValid:null,VectorTableOffset:null,InitialStackPointer:null,PopulatedVectorSpanCount:null,NonzeroHandlerCount:null,PostContainerFirstProgrammedPhysicalOffset:null};
  const invalid=(message:string,version:number|null=null):UsbPdcSlot=>({...base,State:'Invalid',ContainerVersion:version,Diagnostic:message});
  if(erased)return {...base,State:'Erased',Diagnostic:'Complete 64 KiB slot is erased.'};
  if(!magic)return invalid('Programmed slot lacks SLB2 magic.');
  const version=u32(bytes,4),flags=u32(bytes,8),count=u32(bytes,0xc),blocks=u32(bytes,0x10);
  if(version!==3||flags!==0||count!==2||blocks===0||blocks>0x80||!all(bytes.subarray(0x14,0x20),0))return invalid('Unsupported SLB2 header.',version);
  const entry=(index:number)=>{const p=0x20+index*0x30,raw=bytes.subarray(p,p+0x30),nameEnd=raw.subarray(0x10).indexOf(0),entryName=ascii(raw.subarray(0x10,nameEnd<0?0x30:0x10+nameEnd)),sector=u32(raw,0),size=u32(raw,4),start=sector*0x200;return {name:entryName,start,size,valid:all(raw.subarray(8,16),0)&&start<=bytes.length&&size<=bytes.length-start};};
  const imageEntry=entry(0),metadataEntry=entry(1);
  if(!imageEntry.valid||!metadataEntry.valid||imageEntry.name!=='C0050100'||metadataEntry.name!=='C0058100'||metadataEntry.size!==12)return invalid('Recovered C0050100/C0058100 entry pair is absent or out of range.',version);
  const declaredEnd=blocks*0x200,imageEnd=imageEntry.start+imageEntry.size,metadataEnd=metadataEntry.start+metadataEntry.size;
  const padding=imageEntry.start===0x200&&metadataEntry.start===(Math.floor((imageEntry.size+0x1ff)/0x200)+1)*0x200&&declaredEnd===metadataEntry.start+0x200&&imageEnd<=metadataEntry.start&&metadataEnd<=declaredEnd&&all(bytes.subarray(0x80,0x200),0)&&all(bytes.subarray(imageEnd,metadataEntry.start),0)&&all(bytes.subarray(metadataEnd,declaredEnd),0);
  if(!padding)return invalid('Entry placement or fill rules differ from recovered container.',version);
  const firstTailByte=bytes.subarray(declaredEnd).findIndex(byte=>byte!==0xff);
  const image=bytes.subarray(imageEntry.start,imageEnd),metadata=bytes.subarray(metadataEntry.start,metadataEnd),icType=metadata[3],boot=metadata[8],main=(metadata[9]<<16)|(metadata[10]<<8)|metadata[11],vendor=icType===1?'Samsung':icType===2?'Richtek':null,vectorOffset=icType===1?0xc:icType===2?0:null;
  let initialSp:number|null=null,vectorCount:number|null=null,nonzero:number|null=null,nativeValid:boolean|null=null;
  if(vectorOffset!==null&&image.length>=vectorOffset+0x40){
    initialSp=u32(image,vectorOffset);const wordCount=Math.floor((image.length-vectorOffset)/4);
    const validPointer=(value:number)=>value===0||((value&1)!==0&&vectorOffset+((value&0xfffffffe)>>>0)<image.length);
    vectorCount=1;let handlersValid=true;
    if(icType===1){while(vectorCount<wordCount&&validPointer(u32(image,vectorOffset+vectorCount*4)))vectorCount++;}
    else for(let i=1;i<Math.min(48,wordCount);i++){const value=u32(image,vectorOffset+i*4);if(value&&!validPointer(value)){handlersValid=false;break;}if(value)vectorCount=i+1;}
    nonzero=0;for(let i=1;handlersValid&&i<vectorCount;i++){if(u32(image,vectorOffset+i*4))nonzero++;}
    handlersValid&&=vectorCount>1&&nonzero>0;
    const stackValid=(initialSp&3)===0&&initialSp>=0x20000000&&initialSp<0x30000000;
    const familyHeaderValid=icType!==1||image.length>=0x10&&u32(image,0)===(boot|((main&255)<<8))&&u32(image,4)===0&&u32(image,8)===image.length-0x10;
    nativeValid=stackValid&&handlersValid&&familyHeaderValid;
  }
  return {...base,State:'Valid',ContainerVersion:version,ImageSize:image.length,ImageSha256:await sha256(image),MetadataRawHex:hex(metadata),FirmwareIcType:icType,ControllerVendor:vendor,BootVersion:boot,MainVersion:main,NativeImageValid:nativeValid,VectorTableOffset:vectorOffset,InitialStackPointer:initialSp,PopulatedVectorSpanCount:vectorCount,NonzeroHandlerCount:nonzero,PostContainerFirstProgrammedPhysicalOffset:firstTailByte<0?null:offset+declaredEnd+firstTailByte,Diagnostic:nativeValid===false?'Native image vector structure differs from recovered family.':nativeValid===null?`Native image structure is unresolved for controller type ${icType}.`:'Recovered container structure is valid.'};
}
function extendedChecks(nor:Uint8Array,nvs:Uint8Array,sourceLength:number,digest:string,checksums:Checksum[],selections:Selection[],board:string,mac:string,stored:number,calculated:number,filters:BluetoothFilter[],errors:ErrorRecord[],checks:Check[]){
  add(checks,'IMG002','Image','Passed','Image size accepted',sourceLength===NOR_SIZE?'Source is exactly 2 MiB.':'Only an all-FF programmer tail was removed.');
  add(checks,'IMG003','Image','Passed','Normalized image fingerprint calculated',`SHA-256 ${digest}`);
  const rootValid=ascii(nor.subarray(0,0x20))===SONY_ROOT_MAGIC&&u32(nor,0x20)===1&&u32(nor,0x24)===0x10&&u32(nor,0x28)===0x18&&all(nor.subarray(0x3c,0x1000),0);
  add(checks,'BOOT001','Boot map',rootValid?'Passed':'Damage',rootValid?'Sony root map structure is valid':'Sony root map structure is invalid',`Version ${u32(nor,0x20)}; MBR LBAs ${h(u32(nor,0x24),2)}/${h(u32(nor,0x28),2)}.`,0);
  const words=[u32(nor,0x2c),u32(nor,0x30),u32(nor,0x34),u32(nor,0x38)],known=words.every((word,i)=>word===[1,1,8,1][i]);
  add(checks,'BOOT002','Boot map',known?'Passed':'Warning','Root map Unknown(raw) words',`Stored words ${words.map(word=>h(word,8)).join(', ')}; exact meanings remain unknown.`,0x2c);
  add(checks,'BOOT004','Boot map',words[2]===8?'Passed':'Damage','Updater root-map admission word',`FW 9.20 updater requires word +0x34 = 8; observed ${h(words[2],8)}.`,0x34);
  for(const [copy,base,flags] of [['A',MBR_OFFSETS[0],[1,0,1,0]],['B',MBR_OFFSETS[1],[0,1,0,1]]] as const){
    const header=ascii(nor.subarray(base,base+32))===SONY_MBR_MAGIC&&u32(nor,base+0x20)===4&&u32(nor,base+0x24)===0x900&&all(nor.subarray(base+0x28,base+0x30),0)&&all(nor.subarray(base+0x38,base+0x40),0)&&all(nor.subarray(base+0x180,base+0x1000),0);
    add(checks,`MBR${copy}01`,'Boot map',header?'Passed':'Damage',`MBR ${copy} header`,header?'Known geometry and reserved-zero fields match.':'Header or reserved fields differ.',base);
    let geometry=true;
    const expectedOffset=[0x4000,0x82000,0x100000,0x110000],size=[0x3f0,0x3f0,0x80,0x80],type=[0x20,0x20,0x29,0x29];
    for(let i=0;i<16;i++){const p=base+0x40+i*0x14;if(i<4)geometry&&=base+u32(nor,p)*0x200===expectedOffset[i]&&u32(nor,p+4)===size[i]&&nor[p+8]===type[i]&&nor[p+9]===flags[i]&&u16(nor,p+10)===0&&all(nor.subarray(p+12,p+20),0);else geometry&&=all(nor.subarray(p,p+20),0);}
    add(checks,`MBR${copy}02`,'Boot map',geometry?'Passed':'Damage',`MBR ${copy} partition geometry`,geometry?'Four modeled partitions and empty tail match.':'Partition geometry differs from established layout.',base+0x40);
  }
  add(checks,'ID001','Identity',stored===calculated?'Passed':'Damage','EMC identity checksum',`Stored ${h(stored,4)}; calculated ${h(calculated,4)}.`,0x1c403e,0x3e);
  const blankBoard=all(nvs.subarray(0,8),0)||all(nvs.subarray(0,8),0xff);
  add(checks,'ID002','Identity',blankBoard?'Warning':'Passed',blankBoard?'Board ID appears unprovisioned':'Board ID is populated',board,0x1c4000,0);
  const macBytes=nvs.subarray(0x20,0x26),blankMac=all(macBytes,0)||all(macBytes,0xff),multicast=!!(macBytes[0]&1);
  add(checks,'ID003','Identity',blankMac||multicast?'Warning':'Passed',blankMac?'LAN MAC appears unprovisioned':multicast?'LAN MAC has multicast bit set':'LAN MAC is plausible',mac,0x1c4020,0x20);
  checks.push(...identityProvisioningChecks(nvs));
  const failed=checksums.filter(c=>!c.IsValid).length;
  add(checks,'SUMMULTI','NVS checksum',failed>=2?'Damage':'Passed',failed>=2?'Multiple protected NVS regions fail integrity':'No multi-region checksum failure',`${failed}/4 protected blocks fail; repeat hardware read before repair.`);
  for(const c of checksums){const p=translate(nor,c.ChecksumOffset)!;add(checks,`SUM${c.VirtualOffset.toString(16).padStart(4,'0').toUpperCase()}`,'NVS checksum',c.IsValid?'Passed':'Damage',`${c.Name} checksum ${c.IsValid?'valid':'invalid'}`,`16-bit word sum ${h(c.WordSum,4)}; valid blocks sum to zero.`,p,c.ChecksumOffset);}
  for(const bank of selections){const canonical=bank.Status===0||bank.Status===0xff;add(checks,`BANK${bank.VirtualOffset.toString(16).padStart(4,'0').toUpperCase()}`,'NVS banking',canonical?'Passed':'Warning','NVS bank marker',`Status ${h(bank.Status,2)} selects ${bank.ActiveBank} through bit 7.`,bank.StatusPhysicalAddress,bank.VirtualOffset);}
  for(const zone of thermalZones(nvs)){const erased=zone.CriticalRaw===0xffff&&zone.AlertRaw===0xffff&&zone.HysteresisRaw===0xffff,ordered=zone.CriticalRaw>=zone.AlertRaw;add(checks,`THERM${zone.Index}`,'Thermal',erased||!ordered?'Warning':'Passed',`Thermal zone ${zone.Index} threshold order`,erased?'Thresholds are erased; fallback may apply.':`Critical: ${formatStoredTemperature(zone.CriticalCelsius)}. Alert: ${formatStoredTemperature(zone.AlertCelsius)}.`,translate(nor,0x210+zone.Index*6)!,0x210+zone.Index*6);}
  const addresses=new Set(filters.map(f=>f.Address));add(checks,'BT001','Bluetooth',addresses.size===filters.length?'Passed':'Warning','Bluetooth filter address uniqueness',`${filters.length} populated slots.`);
  const trailer=filters.some(f=>!f.RawHex.endsWith('0003'));add(checks,'BT002','Bluetooth',trailer?'Warning':'Passed','Bluetooth filter trailer pattern','Retained occupied records end 00 03; this is not a universal edit rule.');
  const beyond=filters.filter(f=>f.ScanClass!=='Candidate').length;add(checks,'BT003','Bluetooth',beyond?'Warning':'Passed','Bluetooth scan envelope',`${beyond} populated records lie after the terminator or 32-call cap.`);
  const unusual=errors.filter(r=>r.ReservedRawHex!=='FFFFFFFFFFFFFFFF').length;add(checks,'ERR001','Error manager',unusual?'Warning':'Passed','Error-record trailing bytes',`${unusual} occupied records have non-FF bytes at +0x18..+0x1F.`);
  for(const [bank,base] of [['A',0x1c8000],['B',0x1cb000]] as const){
    for(const [region,first,second,checkOffset,slot,magic,virtual] of [['0',0x1000,0x1300,0x1010,0x10,0x19680228,0x3710],['2',0x1620,0x1920,0x1640,0x20,0x19990816,0x3d40]] as const){
      const seed=[0x72,0x02,0x85,0x61,0xe0,0x1c,0xbb,0x89],stored=be32(nor,base+checkOffset);let state=0x89bb1ce061850272n,erased=true;
      for(let i=0;i<0x600;i++){const raw=nor[base+(i<0x300?first+i:second+i-0x300)];erased&&=raw===0xff;const value=i>=slot&&i<slot+4?(magic>>>(8*(i-slot)))&255:raw,lane=i&7;state=(BigInt(value||3)*(state+(BigInt(seed[lane]^value)<<BigInt(lane*8))))&0xffffffffffffffffn;}
      const calculated=Number(state>>32n),status=erased?'Warning':stored===calculated?'Passed':'Damage';
      add(checks,`REGSUM${region}${bank}`,'Registry checksum',status,`Registry region ${region} in ${bank}`,`Stored BE32 ${h(stored,8)}; calculated ${h(calculated,8)}.`,base+checkOffset,virtual);
    }
    const first=u16(nor,base+0xc38),second=u16(nor,base+0xc3a),stored=u32(nor,base+0x16e4);
    add(checks,bank==='A'?'RTC001':'RTC002','OSAREA RTC source/count relationship',stored===first+second?'Passed':'Warning',`${bank} RTC source/count consistency`,`Source LE16 ${h(first,4)} + ${h(second,4)}; Registry LE32 ${h(stored,8)}. This is not an edit rule.`,base+0x16e4,0x3de4);
  }
  const e00a=nor.subarray(0x1c8e00,0x1c8e80),e00b=nor.subarray(0x1cbe00,0x1cbe80);
  add(checks,'ACF001','OSAREA E00 object',hex(e00a)===hex(e00b)?'Passed':'Warning','Physical OSAREA E00 mirror',hex(e00a)===hex(e00b)?'Copies match.':'Copies differ; preserve both.',0x1c8e00,0x3500);
  const xorKey=[0x20,0x23,0xde,0xad,0xbe,0xef,0x19,0x99,0xef,0x49,0xab],integritySeed=[0x72,0x33,0x19,0x33,0x19,0x89,0x20,0x22];
  for(const [code,label,physical,storedObject] of [['ACF002','primary',0x1c8e00,e00a],['ACF003','alternate',0x1cbe00,e00b]] as const){
    if(all(storedObject,0xff)){add(checks,code,'OSAREA E00 integrity','Passed',`${label} E00 object erased`,'Check value not applicable.',physical,0x3500);continue;}
    const decoded=Uint8Array.from(storedObject,(value,index)=>value^xorKey[index%xorKey.length]);
    let state=0x2220891933193372n;
    for(let i=0;i<decoded.length;i++){const value=i>=8&&i<12?[0x66,0x66,0x34,0x12][i-8]:decoded[i],lane=i&7;state=((state+(BigInt(integritySeed[lane]^value)<<BigInt(lane*8)))*BigInt(value||3))&0xffffffffffffffffn;}
    const observed=be32(decoded,8),calculated=Number(state>>32n);
    add(checks,code,'OSAREA E00 integrity',observed===calculated?'Passed':'Warning',`${label} E00 check value`, `Stored ${h(observed,8)}; computed ${h(calculated,8)}. Mismatch is not an edit instruction.`,physical,0x3508);
  }
  add(checks,'FAN001','Thermal','Passed','FAN/autoservo table geometry is readable','The fixed table ranges are present in this 2 MiB image.',translate(nor,0x250)!,0x250);
  let firstErased=512,zeroBefore=0,zeroAfter=0;
  for(let i=0;i<512;i++){const raw=nvs.subarray(0x1300+i*8,0x1300+i*8+8);if(all(raw,0xff)&&firstErased===512)firstErased=i;else if(all(raw,0)){if(i<firstErased)zeroBefore++;else zeroAfter++;}}
  add(checks,'BT004','Bluetooth','Passed','Raw Bluetooth slot sentinel layout recorded',`First all-FF slot ${firstErased===512?'none':firstErased}; all-zero before ${zeroBefore}, after ${zeroAfter}.`,0x1c6000,0x1300);
}
export async function inspect(nor: Uint8Array, sourceName: string, sourceLength=nor.length): Promise<NorReport> {
  const {nvs,selections}=reconstruct(nor), digest=await sha256(nor);
  const checksums: Checksum[]=checksumBlocks.map(([name,offset,length,checkOffset])=>({Name:name,VirtualOffset:offset,Length:length,ChecksumOffset:checkOffset,StoredChecksum:u16(nvs,checkOffset),WordSum:sumWords(nvs.subarray(offset,offset+length)),IsValid:sumWords(nvs.subarray(offset,offset+length))===0}));
  const board=hex(nvs.subarray(0,8)), macRaw=hex(nvs.subarray(0x20,0x26)), mac=macRaw.match(/../g)!.join(':'), stored=u16(nvs,0x3e), calculated=(-sumWords(nvs.subarray(0,0x3e)))&0xffff;
  const selected=nor[0x1000]===0?'A':nor[0x1000]===0x80?'B':null;
  const firmwareSlots=[parseEmcSlot(nor,'A',selected==='A'),parseEmcSlot(nor,'B',selected==='B')];
  const pdcSlots=await Promise.all([usbPdcSlot(nor,0x100000,'A',selected==='A'),usbPdcSlot(nor,0x110000,'B',selected==='B')]);
  const checks:Check[]=[];
  add(checks,'IMG001','Image',all(nor,0xff)||all(nor,0)?'Damage':'Passed','Complete NOR read',all(nor,0xff)||all(nor,0)?'The image is entirely blank or uniform.':'The image contains programmed data.');
  const root=ascii(nor.subarray(0,32))===SONY_ROOT_MAGIC;
  add(checks,'BOOT005','Header signature',root?'Passed':'Damage','Sony root-map signature',root?'Exact root-map signature matches.':'Exact root-map signature differs.',0);
  for(const [name,offset] of [['A',MBR_OFFSETS[0]],['B',MBR_OFFSETS[1]]] as const) {const ok=ascii(nor.subarray(offset,offset+32))===SONY_MBR_MAGIC;add(checks,`MBR${name}03`,'Header signature',ok?'Passed':'Damage',`MBR ${name} signature`,ok?'Exact signature matches.':'Exact signature differs.',offset);}
  const bootValid=(nor[0x1000]===0||nor[0x1000]===0x80)&&all(nor.subarray(0x1001,0x2000),0);
  add(checks,'BOOT003','Boot map',bootValid?'Passed':'Damage','Paired boot selector',`Selector byte ${h(nor[0x1000],2)}; valid values are 00/A or 80/B with a zero tail.`,0x1000);
  for(const s of firmwareSlots)addEmcChecks(checks,s);
  for(const s of pdcSlots){
    const state=s.State==='Valid'||(s.State==='Erased'&&!s.Selected)?'Passed':s.Selected?'Damage':'Warning';
    add(checks,`PDC${s.Slot}01`,'USB-PDC',state,`USB-PDC slot ${s.Slot} is ${s.State.toLowerCase()}`,s.Diagnostic,s.PhysicalOffset);
    if(s.State==='Valid'){
      if(s.PostContainerFirstProgrammedPhysicalOffset!==null)add(checks,`PDC${s.Slot}03`,'USB-PDC','Warning',`USB-PDC slot ${s.Slot} has a programmed post-container remainder`,`Programmed bytes begin outside the SLB2 container at physical ${h(s.PostContainerFirstProgrammedPhysicalOffset)}.`,s.PhysicalOffset);
      add(checks,`PDC${s.Slot}02`,'USB-PDC',s.NativeImageValid===false?'Warning':'Passed',`USB-PDC slot ${s.Slot} native image structure is ${s.NativeImageValid?'valid':'unresolved'}`,
        s.NativeImageValid?`${s.ControllerVendor} vector table at +${h(s.VectorTableOffset!,2)}. Initial stack pointer ${h(s.InitialStackPointer!,8)}. ${s.PopulatedVectorSpanCount} vector positions and ${s.NonzeroHandlerCount} nonzero handlers.`:s.Diagnostic,s.PhysicalOffset);
    }
  }
  const fields:Field[]=(catalog as Array<Record<string,string>>).map(row=>{const offset=Number.parseInt(row.virtual_offset.slice(2),16),width=Number.parseInt(row.width.slice(2),16),p=translate(nor,offset);return {VirtualOffset:offset,Width:width,Partition:row.partition,FieldName:row.field_name,DataTypeAndEndianness:row.data_type_and_endianness,AccessDirection:row.access_direction,EvidenceClassification:row.evidence_classification,Confidence:row.evidence_classification,EvidenceNote:'Source: canonical field map; specimen observations excluded from public catalog.',PhysicalOffset:p,RawHex:p===null?'':hex(nor.subarray(p,p+width))};});
  const histories = readPsqHistory(nor, {includeZeroStatus: true});
  const i2c = readI2cCandidates(nor);
  const filters=bluetoothFilters(nvs),errors=parseErrorRecords(nvs,histories,i2c);
  const [region,,primary,alternate,selector] = banked[0];
  const ringAt = (base: number) => {
    const start = base + errorManagerOffset - region;
    return nor.subarray(start, start + errorManagerSlotCount * errorManagerSlotSize);
  };
  const ringComparison = compareErrorRings(ringAt(primary),ringAt(alternate),nor[selector]);
  ringComparison.changedDisplayBytes = compareBankDisplay(nor);
  ringComparison.counters = {
    'Primary/A': readDetectCounts(nor,primary,region),
    'Alternate/B': readDetectCounts(nor,alternate,region),
  };
  extendedChecks(nor,nvs,sourceLength,digest,checksums,selections,board,mac,stored,calculated,filters,errors,checks);
  const hasDamage=checks.some(check=>check.State==='Damage');
  return {SourceName:sourceName,SourceLength:sourceLength,NormalizedSha256:digest,RemovedErasedPadding:sourceLength>NOR_SIZE,Identity:{BoardIdHex:board,LanMac:mac,LanMacRawHex:macRaw,StoredChecksum:stored,CalculatedChecksum:calculated,ChecksumValid:stored===calculated},Console:consoleInformation(nvs,stored===calculated),IdentityFields:identityFields(fields),HdmiIc:hdmiIcConfiguration(nvs,checksums.find(c=>c.Name==='EMC HWCTRL')?.IsValid===true),BankSelections:selections,Checksums:checksums,ValidationChecks:checks,Fields:fields,ErrorManagerRecords:errors,ErrorManagerRingComparison:ringComparison,ErrorManagerPrimaryRecords:parseErrorRecords(reconstruct(nor,'primary').nvs,histories,i2c),ErrorManagerAlternateRecords:parseErrorRecords(reconstruct(nor,'alternate').nvs,histories,i2c),SavedFcCommands:readFcHistory(nor),SavedLogHeaders:savedLogHeaders(nor),SavedLogCategory5Rings:savedLogCategory5(nor),VideoOutput:videoOutput(nor),ThermalZones:thermalZones(nvs),DriveThermalSource:driveThermalSource(nvs),BluetoothFilters:filters,FirmwareSlots:firmwareSlots,UsbPdcSlots:pdcSlots,IsStructurallyValid:!hasDamage&&firmwareSlots.every(slot=>slot.Slb2Valid),HasDamageIndicators:hasDamage};
}
export async function compare(a: Uint8Array, b: Uint8Array, aName: string, bName: string, limit=500): Promise<NorComparison> {
  if(a.length!==NOR_SIZE||b.length!==NOR_SIZE) throw new Error('Comparison requires two normalized NOR images.');
  const category=['Per-console identity','Security or pairing','Calibration','Hardware configuration','Lifecycle or diagnostic state','Firmware or boot state','Integrity metadata','Mixed aggregate','Unknown(raw)'];
  const covered=new Uint8Array(NOR_SIZE),modeled:RepairFieldDifference[]=[];
  for(const entry of repairContract.entries){
    const bankedField=(entry.virtualOffset>=0x0a00&&entry.virtualOffset<0x1300)||(entry.virtualOffset>=0x2700&&entry.virtualOffset<0x4700);
    for(const [bank,copy] of (bankedField?[['primary','Primary/A'],['alternate','Alternate/B']]:[['active','Direct']]) as [Bank,RepairFieldDifference['Copy']][]){
      let changed=false;const before=new Uint8Array(entry.length),after=new Uint8Array(entry.length);
      for(let i=0;i<entry.length;i++){
        const p=translate(a,entry.virtualOffset+i,bank);
        if(p===null)continue;
        before[i]=a[p];after[i]=b[p];
        if(a[p]!==b[p]){changed=true;covered[p]=1;}
      }
      if(changed)modeled.push({Name:entry.name,Copy:copy,VirtualOffset:entry.virtualOffset,Length:entry.length,Category:category[entry.category]||'Unknown(raw)',Disposition:entry.disposition===0?'Preserve recipient':'Diagnostic only',BeforeHex:hex(before),AfterHex:hex(after)});
    }
  }
  let count=0,totalRuns=0,unclassified=0;const runs:DiffRun[]=[];
  for(let i=0;i<NOR_SIZE;){if(a[i]===b[i]){i++;continue;}const start=i;while(i<NOR_SIZE&&a[i]!==b[i]){if(!covered[i])unclassified++;i++;count++;}totalRuns++;if(runs.length<limit)runs.push({PhysicalOffset:start,Length:i-start,BeforeHex:hex(a.subarray(start,Math.min(i,start+32))),AfterHex:hex(b.subarray(start,Math.min(i,start+32)))});}
  return {CurrentSource:aName,ComparedSource:bName,CurrentSha256:await sha256(a),ComparedSha256:await sha256(b),DifferingByteCount:count,DifferingRunCount:totalRuns,Runs:runs,IsIdentical:count===0,ModeledDifferences:modeled,UnclassifiedPhysicalByteCount:unclassified,Assessment:count===0?'The images are identical.':`No automatic repair is supported from donor differences. ${unclassified.toLocaleString()} changed physical bytes are outside the exact repair contracts and remain Unknown(raw).`};
}
export function parseHex(value:string):Uint8Array {const clean=value.replace(/[\s:_-]/g,'');if(!clean||clean.length%2||!/^[0-9a-f]+$/i.test(clean))throw new Error('Enter an even number of hexadecimal digits.');return new Uint8Array(clean.match(/../g)!.map(pair=>Number.parseInt(pair,16)));}
export async function applyRecipe(original:Uint8Array, report:NorReport, recipe:ManualRecipe):Promise<{bytes:Uint8Array;edits:NorEdit[];after:NorReport}>{
  if(recipe.sourceSha256.toUpperCase()!==report.NormalizedSha256||recipe.boardIdHex.toUpperCase()!==report.Identity.BoardIdHex)throw new Error('Recipe source hash or board ID does not match this NOR.');
  const expected=parseHex(recipe.expectedHex),replacement=parseHex(recipe.replacementHex),offset=recipe.physicalOffset;
  if(expected.length!==replacement.length||!Number.isInteger(offset)||offset<0||offset+expected.length>NOR_SIZE)throw new Error('Recipe range is invalid.');
  if(hex(original.subarray(offset,offset+expected.length))!==hex(expected))throw new Error('Exact preimage bytes do not match.');
  if(recipe.reason.trim().length<12)throw new Error('Record a specific reason of at least 12 characters.');
  const patched=original.slice();patched.set(replacement,offset);
  const {bytes, edits: checksumEdits}=repairChecksums(patched, original);
  if (checksumEdits.some(edit => edit.PhysicalOffset >= offset && edit.PhysicalOffset < offset + replacement.length
      && patched[edit.PhysicalOffset] !== original[edit.PhysicalOffset]))
    throw new Error('The recipe specifies a checksum that conflicts with the calculated value.');
  const after=await inspect(bytes,report.SourceName,report.SourceLength);
  const oldDamage=new Set(report.ValidationChecks.filter(c=>c.State==='Damage').map(c=>c.Code));
  const introduced=after.ValidationChecks.filter(c=>c.State==='Damage'&&!oldDamage.has(c.Code));
  if(introduced.length)throw new Error(`Edit introduced damage: ${introduced.map(c=>c.Code).join(', ')}.`);
  const recipeEdit = {PhysicalOffset:offset,VirtualOffset:null,OldHex:hex(expected),NewHex:hex(replacement),Reason:recipe.reason.trim()};
  return {bytes,edits:reconcileEdits(original, bytes, [recipeEdit, ...checksumEdits]),after};
}
export function repairChecksums(bytes: Uint8Array, baseline?: Uint8Array): {bytes: Uint8Array; edits: NorEdit[]} {
  if (bytes.length !== NOR_SIZE || (baseline && baseline.length !== NOR_SIZE))
    throw new Error('Expected normalized 2 MiB NOR.');

  const copy = bytes.slice();
  const edits: NorEdit[] = [];
  // All four protected EMC blocks are contiguous in the direct NOR backing.
  for (const [name, start, length, checkOffset] of checksumBlocks) {
    const physicalStart = translate(copy, start)!;
    const physicalCheck = translate(copy, checkOffset)!;
    const data = copy.subarray(physicalStart, physicalCheck);
    if (baseline &&
        (sumWords(baseline.subarray(physicalStart, physicalStart + length)) !== 0 ||
         data.every((value, index) => value === baseline[physicalStart + index]))) continue;

    const checksum = (-sumWords(data)) & 0xffff;
    const replacement = Uint8Array.of(checksum & 0xff, checksum >> 8);
    for (const [index, value] of replacement.entries()) {
      const offset = physicalCheck + index;
      if (copy[offset] === value) continue;
      edits.push({
        PhysicalOffset: offset, VirtualOffset: checkOffset + index, OldHex: hex(copy.subarray(offset, offset + 1)),
        NewHex: hex(replacement.subarray(index, index + 1)), Reason: `Repair ${name} checksum`,
      });
      copy[offset] = value;
    }
  }
  return {bytes: copy, edits};
}
export function setLanMac(bytes:Uint8Array,address:string):{bytes:Uint8Array;edits:NorEdit[]}{
  const mac=parseHex(address);
  if(mac.length!==6)throw new Error('LAN MAC must contain exactly six bytes.');
  const copy=bytes.slice(),edits:NorEdit[]=[];
  const physical=translate(copy,0x20)!;
  const previous=copy.slice(physical,physical+6);
  if(hex(previous)!==hex(mac)){
    copy.set(mac,physical);
    edits.push({PhysicalOffset:physical,VirtualOffset:0x20,OldHex:hex(previous),NewHex:hex(mac),Reason:'Set LAN MAC'});
  }
  const {nvs}=reconstruct(copy),checksum=(-sumWords(nvs.subarray(0,0x3e)))&0xffff;
  const old=copy.slice(translate(copy,0x3e)!,translate(copy,0x3e)!+2);
  const replacement=Uint8Array.of(checksum&255,checksum>>8);
  if(hex(old)!==hex(replacement)){
    const p=translate(copy,0x3e)!;copy.set(replacement,p);
    edits.push({PhysicalOffset:p,VirtualOffset:0x3e,OldHex:hex(old),NewHex:hex(replacement),Reason:'Repair EMC ID checksum'});
  }
  return {bytes:copy,edits};
}

type EditedNor = {bytes: Uint8Array; edits: NorEdit[]};

function writeIdentityField(result: EditedNor, offset: number, replacement: Uint8Array, reason: string) {
  const physical = translate(result.bytes, offset)!;
  const before = hex(result.bytes.subarray(physical, physical + replacement.length));
  const after = hex(replacement);
  if (before === after) return;
  result.bytes.set(replacement, physical);
  result.edits.push({PhysicalOffset: physical, VirtualOffset: offset, OldHex: before, NewHex: after, Reason: reason});
}

export function setIdentity(bytes: Uint8Array, values: IdentityEdits): EditedNor {
  if (bytes.length !== NOR_SIZE) throw new Error('Expected normalized 2 MiB NOR.');
  const result: EditedNor = {bytes: bytes.slice(), edits: []};
  for (const field of Object.keys(identityEditFields) as IdentityEditField[]) {
    const input = values[field];
    if (input === undefined) continue;
    const {label, offset} = identityEditFields[field];
    if (field === 'wlanMacAddress') {
      const triplet = wirelessAddressTriplet(input);
      if (!triplet) throw new Error(`Invalid ${label}.`);
      for (const address of triplet) {
        const reason = address.name === 'wlanMacAddress' ? 'Set Wi-Fi MAC' : `Update ${address.label}`;
        writeIdentityField(result, address.offset, parseHex(address.address), reason);
      }
      continue;
    }
    const value = normalizeIdentityInput(field, input);
    if (value === null) throw new Error(`Invalid ${label}.`);
    if (field === 'lanMac') {
      const lan = setLanMac(result.bytes, value);
      result.bytes = lan.bytes;
      result.edits.push(...lan.edits);
    } else {
      writeIdentityField(result, offset, new TextEncoder().encode(value), 'Set motherboard serial');
    }
  }
  return result;
}

export function setModelSku(bytes: Uint8Array, model: string): EditedNor {
  const nvs = reconstruct(bytes).nvs;
  const stored = consoleInformation(nvs, sumWords(nvs.subarray(0, 0x40)) === 0).model;
  if (!cfiModelGroups(stored).some(group => group.options.some(option => option.model === model)))
    throw new Error('Choose a Model / SKU from the loaded console’s series.');
  const replacement = new TextEncoder().encode(model);
  if (ascii(nvs.subarray(modelOffset, modelOffset + replacement.length)) !== stored)
    throw new Error('The stored Model / SKU has an unsupported byte layout.');
  const result: EditedNor = {bytes: bytes.slice(), edits: []};
  writeIdentityField(result, modelOffset, replacement, 'Set Model / SKU');
  return result;
}

const identityRestoreGroups = [
  {id: 'serial', label: 'Console serial number', fields: [[0x2510, 17, 'product serial', 'text']]},
  {id: 'motherboard', label: 'Motherboard serial', fields: [[0x2500, 16, 'motherboard serial', 'text']]},
  {id: 'model', label: 'Model / SKU', fields: [[modelOffset, 0x20, 'Model / SKU', 'text']]},
  {id: 'lan', label: 'Board ID, LAN MAC and check bytes', fields: [
    [0, 8, 'board/platform ID', 'hex'],
    [0x20, 6, 'LAN MAC', 'address'],
    [0x3e, 2, 'EMC ID checksum', 'hex'],
  ]},
  {id: 'productCode', label: 'Kiban / product-code fields', fields: [
    [0x2550, 5, 'product-code branch', 'text'],
    [0x2555, 8, 'product code', 'text'],
  ]},
  {id: 'wireless', label: 'Wi-Fi and Bluetooth addresses', fields: [
    [0x26c0, 6, 'Wi-Fi MAC', 'address'],
    [0x26c6, 6, 'Bluetooth device address 1', 'address'],
    [0x26cc, 6, 'Bluetooth device address 2', 'address'],
  ]},
] as const;

export type IdentityRestoreGroup = typeof identityRestoreGroups[number]['id'];
export type IdentityRestoreRow = {
  id: IdentityRestoreGroup;
  label: string;
  before: string;
  after: string;
  changed: boolean;
  problem: string | null;
};

function compatibleIdentityNvs(bytes: Uint8Array, original: Uint8Array) {
  const target = reconstruct(bytes).nvs;
  const source = reconstruct(original).nvs;
  const board = source.subarray(0, 8);
  if (all(board, 0) || all(board, 0xff) || hex(board) !== hex(target.subarray(0, 8)))
    throw new Error('The original and donor dumps must have the same populated board/platform ID.');
  return {target, source};
}

function identityRestoreProblem(id: IdentityRestoreGroup, target: Uint8Array, source: Uint8Array): string | null {
  if (id === 'lan') {
    if (sumWords(source.subarray(0, 0x40)) !== 0) return 'The original dump has an invalid EMC ID checksum.';
    const idBlock = target.slice(0, 0x40);
    idBlock.set(source.subarray(0x20, 0x26), 0x20);
    idBlock.set(source.subarray(0x3e, 0x40), 0x3e);
    if (sumWords(idBlock) !== 0)
      return 'The original LAN MAC and checksum do not validate with the donor’s other EMC ID bytes.';
  }
  if (id === 'model') {
    const sourceModel = decodeIdentityText(source.subarray(modelOffset, modelOffset + 0x20))?.trim() ?? null;
    const targetModel = decodeIdentityText(target.subarray(modelOffset, modelOffset + 0x20))?.trim() ?? null;
    const family = cfiFamily(sourceModel);
    const targetFamily = cfiFamily(targetModel);
    if (!family || !cfiEditionSuffix(sourceModel) || (targetFamily && targetFamily !== family))
      return 'The original Model / SKU must use a recognized format compatible with the donor console family.';
  }
  return null;
}

export function previewIdentityRestore(bytes: Uint8Array, original: Uint8Array): IdentityRestoreRow[] {
  const {target, source} = compatibleIdentityNvs(bytes, original);
  return identityRestoreGroups.map(({id, label, fields}) => {
    const display = (nvs: Uint8Array) => fields.map(([offset, width, , format]) => {
      const raw = nvs.subarray(offset, offset + width);
      if (format === 'text') return decodeIdentityText(raw) ?? (all(raw, 0xff) || all(raw, 0) ? 'Unprovisioned' : hex(raw));
      return hex(raw).match(/../g)!.join(format === 'address' ? ':' : ' ');
    }).join(id === 'productCode' ? ' / ' : ' · ');
    const changed = fields.some(([offset, width]) => hex(target.subarray(offset, offset + width)) !== hex(source.subarray(offset, offset + width)));
    return {id, label, before: display(target), after: display(source), changed, problem: changed ? identityRestoreProblem(id, target, source) : null};
  });
}

export function restoreIdentity(bytes: Uint8Array, original: Uint8Array, selection: readonly IdentityRestoreGroup[]): EditedNor {
  const {target, source} = compatibleIdentityNvs(bytes, original);
  const result: EditedNor = {bytes: bytes.slice(), edits: []};
  for (const {id, fields} of identityRestoreGroups) {
    if (!selection.includes(id)) continue;
    const problem = identityRestoreProblem(id, target, source);
    if (problem) throw new Error(problem);
    for (const [offset, width, label] of fields) {
      writeIdentityField(result, offset, source.subarray(offset, offset + width), `Restore original ${label}`);
    }
  }
  return result;
}

export function reconcileEdits(original: Uint8Array, current: Uint8Array, edits: readonly NorEdit[]): NorEdit[] {
  const claimed = new Set<number>();
  const net: NorEdit[] = [];
  for (let index = edits.length - 1; index >= 0; index--) {
    const edit = edits[index];
    const end = edit.PhysicalOffset + edit.NewHex.length / 2;
    let position = edit.PhysicalOffset;
    while (position < end) {
      if (claimed.has(position)) {
        position++;
        continue;
      }
      const start = position;
      while (position < end && !claimed.has(position)) claimed.add(position++);
      const before = hex(original.subarray(start, position));
      const after = hex(current.subarray(start, position));
      if (before !== after) {
        net.push({
          PhysicalOffset: start,
          VirtualOffset: edit.VirtualOffset === null ? null : edit.VirtualOffset + start - edit.PhysicalOffset,
          OldHex: before,
          NewHex: after,
          Reason: edit.Reason,
        });
      }
    }
  }
  return net.sort((left, right) => left.PhysicalOffset - right.PhysicalOffset);
}

export function setConsoleEdition(bytes: Uint8Array, edition: ConsoleEdition, syncSku: boolean): {bytes: Uint8Array; edits: NorEdit[]} {
  if (edition !== 'Disc' && edition !== 'Digital') throw new Error('Choose Disc or Digital.');
  const { nvs } = reconstruct(bytes);
  const console = consoleInformation(nvs, sumWords(nvs.subarray(0, 0x40)) === 0);
  if (!console.editionEditable) throw new Error('This NOR does not match the original retail PS5 edition rule.');
  const copy = bytes.slice();
  const edits: NorEdit[] = [];
  function stage(virtualOffset: number, value: number, reason: string) {
    const physical = translate(bytes, virtualOffset)!;
    if (copy[physical] === value) return;
    edits.push({
      PhysicalOffset: physical, VirtualOffset: virtualOffset,
      OldHex: hex(copy.subarray(physical, physical + 1)), NewHex: hex(Uint8Array.of(value)), Reason: reason,
    });
    copy[physical] = value;
  }
  stage(editionOffset, edition === 'Disc' ? 2 : 3, `Set original PS5 edition to ${edition}`);
  stage(editionProfileOffset, edition === 'Disc' ? 0x89 : 0x8d, `Match the observed original PS5 ${edition} profile`);
  if (syncSku) {
    const suffix = cfiEditionSuffix(console.model);
    if (!suffix) throw new Error('The stored SKU does not have a recognized A/B suffix.');
    stage(modelOffset + suffix.offset, edition === 'Disc' ? 0x41 : 0x42, `Match the SKU suffix to ${edition}`);
  }
  return { bytes: copy, edits };
}

export function manifest(original:NorReport, after:NorReport, outputName:string, edits:NorEdit[]) {return {sourcePath:original.SourceName,sourceSha256:original.NormalizedSha256,outputPath:outputName,outputSha256:after.NormalizedSha256,edits:edits.map(edit=>({physicalOffset:edit.PhysicalOffset,virtualOffset:edit.VirtualOffset,oldHex:edit.OldHex,newHex:edit.NewHex,reason:edit.Reason})),remainingDamageCodes:after.ValidationChecks.filter(c=>c.State==='Damage').map(c=>c.Code)};}
