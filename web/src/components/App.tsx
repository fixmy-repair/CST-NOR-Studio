import { edm010GuideUrl, researchCreditsUrl } from '../research/edm010-guide';
import type { ResearchShellActions } from './ResearchNavigation';
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Activity, ArrowDownToLine, Bluetooth, BookOpen, Cable, CheckCircle2, CircleAlert, Cpu, Database, FileCode2, FileDiff, Globe2, HardDrive, HelpCircle, Monitor, Radio, RotateCcw, Search, ShieldCheck, Terminal, Thermometer, Usb, Wifi, Wrench } from 'lucide-react';
import { BrowserNorEngine, type NorEnginePort } from '../lib/engine';
import { IdentityDetails, NorEditorWorkspace, NorExportActions } from './NorEditorWorkspace';
import type { ConsoleEdition } from '../lib/console-identity';
import type {FlashProgrammerPort, UartPort} from '../domain/ports';
import { ReadProgressMeter, formatReadSpeed, type ReadProgress } from '../domain/readProgress';
import { companionLaunchUrl, preferredProgrammer, programmerProviders, type ProgrammerProvider } from '../domain/programmers';
import { CompanionClient } from '../lib/companionClient';
import { openCompanionUrl, usesSafariExtension } from '../lib/safariCompanion';
import { InstallApp } from './InstallApp';
import { ErrorManagerPanel, type ErrorManagerBank } from './ErrorManagerPanel';
import type { NorResearchLocation } from '../lib/public-research';
import { norFieldKey } from '../lib/nor-field-reference';
import { WirelessAddressRepair } from './WirelessAddressRepair';
import { HdmiConverter } from './HdmiConverter';
import type { Chip } from '../lib/ch341a';
import { UartSession, type UartLine } from '../lib/uart';
import { ERROR_CODE_COUNT } from '../lib/codes';
import type { UartErrorRecord } from '../lib/uart-error-record';
import LiveUartResults from './LiveUartResults';
import { UartPadMap } from './UartPadMap';
import { type Check, type IdentityRestoreGroup, type ManualRecipe, type NorComparison, type NorEdit, type NorReport } from '../lib/nor';
import { formatStoredTemperature, thermalFanModes } from '../lib/thermal';
import type { ExportResult, IdentityRestorePreview } from '../domain/protocol';
import { identityEditFields, normalizeIdentityInput, type IdentityEditField, type IdentityEdits } from '../lib/identity-fields';
import { researchErrorCode } from './ResearchCodeButton';
import type { DiagnosticDraft } from '../research/diagnostic-capture';

const ErrorCodesPanel = lazy(() => import('./ErrorCodesPanel'));
declare const __CST_LOCAL_RESEARCH__: boolean;
declare const __CST_HOSTED_RESEARCH__: boolean;
const hostedResearch = typeof __CST_HOSTED_RESEARCH__ !== 'undefined' && __CST_HOSTED_RESEARCH__;
const ResearchWorkspace = hostedResearch || (import.meta.env.DEV && typeof __CST_LOCAL_RESEARCH__ !== 'undefined' && __CST_LOCAL_RESEARCH__)
  ? lazy(() => import('./ResearchWorkspace')) : null;
const PublicResearch = ResearchWorkspace ? null : lazy(() => import('./PublicResearch'));
const UartResearchCapture = ResearchWorkspace ? lazy(() => import('./UartResearchCapture')) : null;
const loadCaptureDrafts = ResearchWorkspace ? () => import('../research/capture-draft') : null;

type Workspace='NOR Editor'|'Programmer'|'UART'|'Error Codes'|'Hardware Guide'|'Help'|'Research';
type ResearchOrigin='NOR Editor'|'UART'|'Error Codes';
const researchBackLabels: Record<ResearchOrigin, string> = {
  'NOR Editor': 'NOR Error Manager',
  'UART': 'UART error log',
  'Error Codes': 'Error Codes',
};
type NorTab='Overview'|'Integrity'|'Identity'|'Banks'|'Fields'|'Video output'|'Thermal'|'Bluetooth'|'OSAREA'|'USB-PDC'|'Saved logs'|'Error manager'|'Compare'|'Conversions'|'Editor';
const workspaces:Workspace[]=['NOR Editor','Programmer','UART','Error Codes','Research','Hardware Guide','Help'];
const mobileWorkspaceLabels:Record<Workspace,string>={'NOR Editor':'NOR','Programmer':'Flash','UART':'UART','Error Codes':'Codes','Hardware Guide':'Guide','Help':'Help',Research:'Research'};
const tabs:NorTab[]=['Overview','Integrity','Identity','Banks','Fields','Video output','Thermal','Bluetooth','OSAREA','USB-PDC','Saved logs','Error manager','Compare','Conversions','Editor'];
const tabIcons:Record<Workspace,typeof Cpu>={'NOR Editor':Cpu,'Programmer':Usb,'UART':Terminal,'Error Codes':Database,'Hardware Guide':BookOpen,'Help':HelpCircle,Research:FileCode2};
const conversions = [
  ['HDMI transmitter', Monitor],
  ['Wi-Fi / Bluetooth', Wifi],
  ['GDDR6 memory', Bluetooth],
  ['NAND / SSD', HardDrive],
] as const;
const hex=(number:number,width=6)=>'0x'+number.toString(16).padStart(width,'0').toUpperCase();
const filesize=(number:number)=>(number/1048576).toFixed(2)+' MiB';
const chipLabel=(chip:Chip)=>`${chip.name} · ${chip.id} · ${chip.voltage}`;
const localDate=()=>{const date=new Date();return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;};
const download=(name:string,bytes:BlobPart,mime='application/octet-stream')=>{const url=URL.createObjectURL(new Blob([bytes],{type:mime}));const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
const camel=(value:unknown):unknown=>Array.isArray(value)?value.map(camel):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key[0].toLowerCase()+key.slice(1),camel(item)])):value;
const reportJson=(report:NorReport)=>JSON.stringify({format:'cst-browser-report-v1',...(camel(report) as Record<string,unknown>)},null,2);
const rawPreview=(raw:string)=>raw.length>64?raw.slice(0,64)+'…':raw||'—';
const Stat=({label,value,hint}:{label:string;value:string|number;hint?:string})=><div className="stat"><span>{label}</span><strong>{value}</strong>{hint&&<small>{hint}</small>}</div>;

function TabWarnings({checks,categories,details=false}:{checks:readonly Check[];categories:readonly string[];details?:boolean}){
  return checks.filter(check=>check.State!=='Passed'&&categories.includes(check.Category)).map(check=><p
    className={`notice ${check.State==='Damage'?'danger-notice':''}`} key={check.Code}>
    <strong>{check.State}: {check.Summary}</strong>{details&&<> · {check.Details}</>}
  </p>);
}

export default function App(){
  const engine=useRef<NorEnginePort|null>(null);
  const programmer=useRef<FlashProgrammerPort|null>(null);
  const uart=useRef<UartPort|null>(null);
  const saveDialog=useRef<HTMLDialogElement>(null);
  const errorManagerHeading=useRef<HTMLHeadingElement>(null);
  const [hostedResearchCode] = useState(() => hostedResearch && typeof location !== 'undefined'
    ? researchErrorCode(new URLSearchParams(location.search).get('code')) : null);
  const [workspace,setWorkspace]=useState<Workspace>(() => hostedResearch || (typeof location !== 'undefined' && location.hash === '#research') ? 'Research' : 'NOR Editor');
  const [researchAccessKey,setResearchAccessKey]=useState('');
  const [researchCapture,setResearchCapture]=useState<DiagnosticDraft | null>(null);
  const [researchLookup,setResearchLookup]=useState<{code: string; origin: ResearchOrigin; sequence?: string; nor?: NorResearchLocation; field?: string} | null>(null);
  const [tab,setTab]=useState<NorTab>('Overview');
  const [report,setReport]=useState<NorReport|null>(null);
  const [comparison,setComparison]=useState<NorComparison|null>(null);
  const [edits,setEdits]=useState<NorEdit[]>([]);
  const [message,setMessage]=useState('Ready. Dumps are processed on this device.');
  const [busy,setBusy]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [fieldQuery,setFieldQuery]=useState('');
  const [fieldPage,setFieldPage]=useState(0);
  const [errorBank,setErrorBank]=useState<ErrorManagerBank>('Primary/A');
  const [conversion,setConversion]=useState<typeof conversions[number][0]>('HDMI transmitter');
  const [recipeOffset,setRecipeOffset]=useState('');
  const [recipeBefore,setRecipeBefore]=useState('');
  const [recipeAfter,setRecipeAfter]=useState('');
  const [recipeReason,setRecipeReason]=useState('');
  const [identityDrafts,setIdentityDrafts]=useState<IdentityEdits>({});
  const [identityRestore,setIdentityRestore]=useState<{file:File;preview:IdentityRestorePreview}|null>(null);
  const [expert,setExpert]=useState(false);
  const [exported,setExported]=useState<ExportResult|null>(null);
  const [chip,setChip]=useState<string|null>(null);
  const [connectedProgrammer,setConnectedProgrammer]=useState<{model:string;hardwareId:string|null;transport:ProgrammerProvider['transport']}|null>(null);
  const [flashProgress,setFlashProgress]=useState('');
  const [flashPercent,setFlashPercent]=useState(0);
  const [flashEvents,setFlashEvents]=useState<string[]>([]);
  const [readMetrics,setReadMetrics]=useState<ReadProgress|null>(null);
  const [toast,setToast]=useState<{id:number;tone:'success'|'error'|'info';text:string}|null>(null);
  const toastId=useRef(0);
  const [backup,setBackup]=useState<Uint8Array|null>(null);
  const [backupSaved,setBackupSaved]=useState(false);
  const [isolatedChipConfirmed,setIsolatedChipConfirmed]=useState(false);
  const [uartConnected,setUartConnected]=useState(false);
  const [uartPorts,setUartPorts]=useState<string[]>([]);
  const [uartPort,setUartPort]=useState('');
  const [uartTransport,setUartTransport]=useState<'webserial'|'companion'|null>(null);
  const [companionPaired,setCompanionPaired]=useState(false);
  const [uartLines,setUartLines]=useState<UartLine[]>([]);
  const [uartCommand,setUartCommand]=useState('');
  const [liveCodes,setLiveCodes]=useState<UartErrorRecord[]>([]);
  const [codeQuery,setCodeQuery]=useState('');
  useEffect(()=>{engine.current=new BrowserNorEngine();uart.current=new UartSession();const unsub=uart.current.subscribe(line=>{setUartLines(lines=>[...lines.slice(-299),line]);if(line.direction==='SYSTEM'&&line.text==='Serial reader stopped.')setUartConnected(false);});return()=>{unsub();void uart.current?.disconnect();void programmer.current?.close();engine.current?.dispose();};},[]);
  useEffect(()=>{if(workspace!=='UART'||!CompanionClient.paired())return;let cancelled=false;void UartSession.companionPorts().then(ports=>{if(cancelled)return;const names=ports.map(port=>port.portName);setUartPorts(names);setUartPort(current=>names.includes(current)?current:names[0]||'');}).catch(()=>{if(!cancelled){setUartPorts([]);setUartPort('');}});return()=>{cancelled=true;};},[workspace,companionPaired]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(current=>current?.id===toast.id?null:current),5500);return()=>clearTimeout(timer);},[toast]);
  const showToast=(text:string,tone:'success'|'error'|'info'='info')=>setToast({id:++toastId.current,tone,text});
  const recordFlash=(text:string)=>setFlashEvents(events=>[...events.slice(-19),`${new Date().toLocaleTimeString()}  ${text}`]);
  const task=async(fn:()=>Promise<void>)=>{setBusy(true);try{await fn();}catch(error){const text=error instanceof Error?error.message:String(error);setMessage(text);showToast(text,'error');if(workspace==='Programmer'){setFlashProgress(`Error: ${text}`);recordFlash(`Error: ${text}`);}}finally{setBusy(false);}};
  const openFile=async(file:File)=>{const bytes=await file.arrayBuffer();const next=await engine.current!.request('open',{bytes,name:file.name},[bytes]);setReport(next);setEdits([]);setIdentityDrafts({});setIdentityRestore(null);setExported(null);setComparison(null);setExpert(false);setRecipeOffset('');setRecipeBefore('');setRecipeAfter('');setRecipeReason('');setTab('Overview');setWorkspace('NOR Editor');setMessage(`${file.name} loaded locally · SHA-256 ${next.NormalizedSha256.slice(0,16)}…`);showToast(`${file.name} opened locally.`,'success');};
  const readFile=(event:React.ChangeEvent<HTMLInputElement>)=>{const file=event.target.files?.[0];if(file)void task(()=>openFile(file));event.target.value='';};
  const compareFile=(event:React.ChangeEvent<HTMLInputElement>)=>{const file=event.target.files?.[0];if(file)void task(async()=>{const bytes=await file.arrayBuffer();const next=await engine.current!.request('compare',{bytes,name:file.name},[bytes]);setComparison(next);setMessage(`Compared ${file.name}: ${next.DifferingByteCount.toLocaleString()} differing bytes.`);});event.target.value='';};
  const visibleFields=useMemo(()=>report?.Fields.filter(f=>{const q=fieldQuery.toLowerCase();return f.FieldName.toLowerCase().includes(q)||f.Partition.toLowerCase().includes(q)||hex(f.VirtualOffset,4).toLowerCase().includes(q);})||[],[report,fieldQuery]);
  const rows=visibleFields.slice(fieldPage*75,(fieldPage+1)*75);
  const runRecipe=()=>void task(async()=>{
    if(!report||!expert)throw new Error('Load a NOR and unlock expert recipes.');
    const recipe:ManualRecipe={sourceSha256:report.NormalizedSha256,boardIdHex:report.Identity.BoardIdHex,physicalOffset:Number.parseInt(recipeOffset.replace(/^0x/i,''),16),expectedHex:recipeBefore,replacementHex:recipeAfter,reason:`${conversion}: ${recipeReason}`};
    if(!window.confirm(`Stage an expert ${conversion} recipe on ${report.SourceName}?\nExact preimage: ${recipeBefore}\nReplacement: ${recipeAfter}\nNo typed conversion is claimed.`))return;
    const result=await engine.current!.request('recipe',{recipe});setReport(result.report);setEdits(result.edits);setExported(null);setMessage('Expert recipe staged. Review the diff and validation before downloading.');setTab('Editor');
  });
  const {pendingIdentity,invalidIdentity}=useMemo(()=>{
    const pendingIdentity:IdentityEdits={};
    const invalidIdentity:IdentityEditField[]=[];
    for(const field of Object.keys(identityEditFields) as IdentityEditField[]){
      const draft=identityDrafts[field];
      if(draft===undefined)continue;
      const stored=report?.IdentityFields.find(item=>item.Name===field)?.DisplayValue;
      if(draft===stored)continue;
      const normalized=normalizeIdentityInput(field,draft);
      if(normalized===null)invalidIdentity.push(field);
      else if(normalized!==stored)pendingIdentity[field]=normalized;
    }
    return {pendingIdentity,invalidIdentity};
  },[identityDrafts,report]);
  const applyIdentity=useEffectEvent((values:IdentityEdits,drafts:IdentityEdits)=>{
    if(busy||!report)return;
    void task(async()=>{
      try{
        const result=await engine.current!.request('set-identity',{values});
        setReport(result.report);
        setEdits(result.edits);
        setExported(null);
        setComparison(null);
        setMessage('Identity changes ready for review.');
      }finally{
        setIdentityDrafts(current=>{
          const next={...current};
          for(const field of Object.keys(values) as IdentityEditField[]){
            if(next[field]===drafts[field])delete next[field];
          }
          return next;
        });
      }
    });
  });
  useEffect(()=>{
    if(busy||!report||workspace!=='NOR Editor'||!Object.keys(pendingIdentity).length)return;
    const timer=setTimeout(()=>applyIdentity(pendingIdentity,identityDrafts),250);
    return ()=>clearTimeout(timer);
  },[busy,report,workspace,pendingIdentity,identityDrafts]);
  const identityIncomplete=invalidIdentity.length>0||Object.keys(pendingIdentity).length>0;
  const repairWirelessAddresses = (address: string, sourceSha256: string) => {
    if (busy || identityIncomplete) return;
    void task(async () => {
      const result = await engine.current!.request('repair-wireless-addresses', {address, sourceSha256});
      setReport(result.report);
      setEdits(result.edits);
      setExported(null);
      setComparison(null);
      setMessage('Wireless address patch ready for review.');
      setTab('Editor');
    });
  };
  const previewOriginal=(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file||busy)return;
    setIdentityRestore(null);
    void task(async()=>{
      const bytes=await file.arrayBuffer();
      const preview=await engine.current!.request('preview-identity-restore',{bytes},[bytes]);
      setIdentityRestore({file,preview});
      setMessage(`Review the identity fields from ${file.name}.`);
    });
  };
  const applyOriginal=(selection:IdentityRestoreGroup[])=>{
    if(!identityRestore||busy||identityIncomplete)return;
    const {file,preview}=identityRestore;
    void task(async()=>{
      const bytes=await file.arrayBuffer();
      const {sourceSha256,targetSha256}=preview;
      const result=await engine.current!.request('restore-identity',{bytes,selection,preimage:{sourceSha256,targetSha256}},[bytes]);
      setReport(result.report);
      setEdits(result.edits);
      setIdentityDrafts({});
      setIdentityRestore(null);
      setExported(null);
      setComparison(null);
      setMessage(`Restored identity from ${file.name} in memory. Review the changes before saving.`);
    });
  };
  const setModelSku=(model:string)=>void task(async()=>{
    const result=await engine.current!.request('set-model-sku',{model});
    setReport(result.report);
    setEdits(result.edits);
    setExported(null);
    setComparison(null);
    setMessage('Model / SKU updated in memory.');
  });
  const setEdition=(edition:ConsoleEdition,syncSku:boolean)=>void task(async()=>{
    const result=await engine.current!.request('set-edition',{edition,syncSku});
    setReport(result.report);
    setEdits(result.edits);
    setExported(null);
    setComparison(null);
    setMessage(result.edits.length?`${edition} edition staged. Review the diff before Save As.`:'Edition matches the source dump.');
  });
  const copyConsoleValue=async(label:string,value:string)=>{
    try {
      await navigator.clipboard.writeText(value);
      showToast(`${label} copied.`,'success');
    } catch {
      showToast('Clipboard access is unavailable. Select and copy the value instead.','error');
    }
  };
  const revert=()=>void task(async()=>{const result=await engine.current!.request('revert');setReport(result.report);setEdits([]);setIdentityDrafts({});setIdentityRestore(null);setExported(null);setComparison(null);setMessage('Reverted all in-memory edits.');});
  const primaryErrors=report?.ErrorManagerPrimaryRecords.length??0;
  const alternateErrors=report?.ErrorManagerAlternateRecords.length??0;
  const viewErrors=()=>{
    const primaryActive=report?.BankSelections.find(bank=>bank.VirtualOffset===0x0a00)?.ActiveBank==='primary';
    setErrorBank(primaryErrors&&(!alternateErrors||primaryActive)?'Primary/A':'Alternate/B');
    setTab('Error manager');
    requestAnimationFrame(()=>errorManagerHeading.current?.focus());
  };
  const prepareExport=(clearErrorManager:boolean)=>void task(async()=>{
    if(!report)throw new Error('Load a NOR first.');
    setExported(null);
    const result=await engine.current!.request('export',{clearErrorManager});
    setExported(result);
    setMessage('Output prepared. Download the NOR and patch manifest.');
  });
  const requestSave=()=>{
    if(!report||busy||!edits.length||identityIncomplete)return;
    if(primaryErrors||alternateErrors)saveDialog.current?.showModal();
    else prepareExport(false);
  };
  const confirmSave=(clearErrorManager:boolean)=>{
    saveDialog.current?.close();
    prepareExport(clearErrorManager);
  };
  const connectChip=(provider:ProgrammerProvider|undefined)=>void task(async()=>{if(!provider)throw new Error('No programmer connection is available. Open the local companion or use a WebUSB browser.');if(provider.transport==='companion'){setMessage('Approve this website in the companion utility…');await CompanionClient.token();setCompanionPaired(true);}const device=await provider.connect();programmer.current=device;setConnectedProgrammer({...device.identity,transport:provider.transport});setChip(device.chip?chipLabel(device.chip):null);setBackup(null);setBackupSaved(false);setIsolatedChipConfirmed(false);setFlashPercent(0);setReadMetrics(null);setFlashEvents([]);setFlashProgress(device.chip?'Programmer and NOR chip detected. Ready to read.':'Programmer detected. No supported NOR chip detected.');recordFlash(`Detected programmer: ${device.identity.model}${device.identity.hardwareId?` · ${device.identity.hardwareId}`:''}`);if(device.chip)recordFlash(`Detected NOR: ${device.chip.name} · ${device.chip.id}`);setMessage(`${device.identity.model} connected through ${provider.transport==='companion'?'the local companion':'WebUSB'}.${device.chip?' Read twice before using the chip image.':' No supported NOR chip detected.'}`);showToast(`${device.identity.model} detected${device.chip?` · ${device.chip.name} NOR`:''}.`,'success');});
  const redetectChip=()=>void task(async()=>{const device=programmer.current;if(!device)throw new Error('Connect a programmer first.');setChip(null);setBackup(null);setBackupSaved(false);setIsolatedChipConfirmed(false);setFlashPercent(0);setReadMetrics(null);setFlashProgress('Re-detecting NOR chip…');recordFlash('Re-detecting NOR chip. Previous chip read and backup cleared.');const detected=await device.redetectChip();setChip(detected?chipLabel(detected):null);setFlashProgress(detected?'NOR chip detected. Read twice before writing.':'No supported NOR chip detected. Check the clip and chip marking.');recordFlash(detected?`Detected NOR: ${detected.name} · ${detected.id}`:'No supported NOR chip detected.');setMessage(detected?`${detected.name} detected. Read twice and save a new backup before writing.`:'No supported NOR chip detected. Check the clip and chip marking.');showToast(detected?`${detected.name} detected.`:'No supported NOR chip detected.',detected?'success':'info');});
  const readChip=()=>void task(async()=>{const device=programmer.current;if(!device)throw new Error('Connect a programmer first.');setFlashPercent(0);setReadMetrics(null);const meter=new ReadProgressMeter();let currentPass=0,completedPass=0,lastUiAt=0;const bytes=await device.readTwice((pass,done,total)=>{const progress=meter.sample(pass,done,total);if(pass!==currentPass){currentPass=pass;recordFlash(`Read ${pass}/2 started.`);}if(done===total&&completedPass!==pass){completedPass=pass;recordFlash(`Read ${pass}/2 complete · ${total.toLocaleString('en-US')} bytes.`);}const now=performance.now();if(done!==0&&done!==total&&now-lastUiAt<100)return;lastUiAt=now;setFlashPercent(progress.overallPercent);setReadMetrics(progress);setFlashProgress(`Read ${pass}/2 · ${progress.passPercent}% of this pass`);},isolatedChipConfirmed);setBackup(bytes);setBackupSaved(false);setFlashPercent(100);if(bytes.every(value=>value===0xff)||bytes.every(value=>value===0)){setFlashProgress('Two blank isolated-chip reads matched. Download the untouched backup, then open a target NOR file.');setMessage('Blank chip read twice. Keep the backup before writing.');recordFlash('Two blank reads matched.');showToast('Two blank reads matched. Save the backup before writing.','success');return;}setFlashProgress('Two reads matched. Download the untouched backup.');recordFlash('Two full-chip reads matched.');await openFile(new File([bytes as BlobPart],`chip-backup-${localDate()}.bin`));setWorkspace('Programmer');showToast('Two full-chip reads matched. Save the original backup.','success');});
  const saveBackup=()=>{if(!backup)return;download(`chip-original-${localDate()}.bin`,backup as BlobPart);setBackupSaved(true);setMessage('Backup download started. Confirm it exists on disk before writing.');recordFlash('Original backup download started.');showToast('Backup download started. Confirm the file exists before writing.','info');};
  const writeChip=()=>void task(async()=>{const device=programmer.current;if(!device||!device.canWrite||!backup||!backupSaved||!isolatedChipConfirmed||!report)throw new Error('Connect a write-capable programmer, read twice, download the backup, and confirm the chip is isolated first.');if(report.HasDamageIndicators)throw new Error('Target image has damage indicators; write blocked.');const bytes=new Uint8Array(await engine.current!.request('image'));if(!window.confirm(`Write ${report.SourceName} to the isolated 2 MiB chip? A fresh double read, changed-sector erase/program, and full-chip verification will run. Confirm the downloaded backup exists.`))return;setFlashPercent(0);setReadMetrics(null);setFlashProgress('Checking chip against backup with two fresh full-chip reads…');recordFlash('Fresh preimage check started.');const count=await device.writeChanged(bytes,backup,(done,total)=>{setFlashPercent(Math.round(done/Math.max(total,1)*90));setFlashProgress(`Writing ${done}/${total} changed sectors`);});setFlashPercent(100);setFlashProgress(`Write complete · ${count} changed sectors · full-chip reread matched.`);recordFlash(`Write verified · ${count} changed sectors.`);setMessage('Write verified. Power-cycle and reread the chip before installation.');showToast('Write verified. Power-cycle and reread before installation.','success');});
  const refreshUartPorts=()=>void task(async()=>{const ports=await UartSession.companionPorts();setCompanionPaired(true);const names=ports.map(port=>port.portName);setUartPorts(names);setUartPort(current=>names.includes(current)?current:names[0]||'');showToast(names.length?`${names.length} serial port${names.length===1?'':'s'} found.`:'No serial ports found.',names.length?'success':'info');});
  const connectUart=(transport:'webserial'|'companion')=>void task(async()=>{if(transport==='companion'){setMessage('Approve this website in the companion utility…');await CompanionClient.token();setCompanionPaired(true);let name=uartPort;if(!name){const ports=await UartSession.companionPorts();const names=ports.map(port=>port.portName);setUartPorts(names);name=names[0]||'';setUartPort(name);if(names.length>1)throw new Error('Choose a serial port, then connect.');}await uart.current!.connectCompanion(name);setCompanionPaired(true);}else await uart.current!.connect();setUartTransport(transport);setUartConnected(true);setMessage(`UART connected through ${transport==='companion'?'the local companion':'WebSerial'}. Read-only commands are available.`);showToast('UART connected.','success');});
  const quitCompanion=()=>void task(async()=>{if(!window.confirm('Quit the desktop companion and disconnect its hardware?'))return;await uart.current?.disconnect();await programmer.current?.close();await CompanionClient.quit();programmer.current=null;setConnectedProgrammer(null);setChip(null);setBackup(null);setUartConnected(false);setCompanionPaired(false);showToast('Companion quit requested.','info');});
  const disconnectCompanion=()=>void task(async()=>{await uart.current?.disconnect();await programmer.current?.close();await CompanionClient.disconnect();programmer.current=null;setConnectedProgrammer(null);setChip(null);setBackup(null);setUartConnected(false);setCompanionPaired(false);showToast('Companion disconnected.','info');});
  const refreshCompanionApproval=()=>void task(async()=>{if(uartTransport==='companion'){try{await uart.current?.disconnect();}catch{}setUartConnected(false);setUartTransport(null);}if(connectedProgrammer?.transport==='companion'){try{await programmer.current?.close();}catch{}programmer.current=null;setConnectedProgrammer(null);setChip(null);setBackup(null);setBackupSaved(false);setIsolatedChipConfirmed(false);}setCompanionPaired(false);setMessage('Requesting fresh website approval in the companion…');await CompanionClient.rePair();setCompanionPaired(true);showToast('Website approved again. Connect hardware to continue.','success');});
  const sendUart=()=>void task(async()=>{const command=uartCommand.trim();if(!command)return;const readOnly=/^errlog\s+[0-9a-f]{1,2}$/i.test(command)||/^(?:help|version|status)$/i.test(command);if(!readOnly&&!window.confirm(`Send state-changing or unknown UART command "${command}"?`))return;await uart.current!.send(command,!readOnly);setUartCommand('');});
  function reviewCapture(build: (builders: typeof import('../research/capture-draft')) => Promise<DiagnosticDraft>) {
    if (!loadCaptureDrafts || busy) return;
    void task(async () => {
      setResearchCapture(await build(await loadCaptureDrafts()));
      setResearchLookup(null);
      setWorkspace('Research');
    });
  }

  function openResearch(code: string, origin: ResearchOrigin, sequence?: string, nor?: NorResearchLocation) {
    setResearchLookup({code, origin, sequence, nor});
    setWorkspace('Research');
  }

  function openFieldResearch(offset: number, name: string) {
    setResearchLookup({ code: '', origin: 'NOR Editor', field: norFieldKey(offset, name) });
    setWorkspace('Research');
  }

  function selectWorkspace(name: Workspace) {
    if (name === 'Research' && workspace !== 'Research') setResearchLookup(null);
    setWorkspace(name);
  }

  const readUartLog=()=>void task(async()=>{
    setLiveCodes([]);
    const entries=await uart.current!.readErrorLog((count,record)=>{
      setLiveCodes(previous=>[...previous,record]);
      setMessage(`Reading UART error records (${count}/64)…`);
    });
    setMessage(`Read ${entries.length} UART error records.`);
  });

  const researchProps: ResearchShellActions = {
    tools: workspaces.filter(name => name !== 'Research').map(name => ({
      label: name, icon: tabIcons[name], open: () => selectWorkspace(name),
    })),
    back: researchLookup ? {
      label: researchLookup.field ? 'Back to Field explorer' : `Back to ${researchBackLabels[researchLookup.origin]}`,
      open: () => setWorkspace(researchLookup.origin),
    } : undefined,
  };
  const openingResearch = <div className="research-loading">
    <p role="status">Loading research…</p>
    <button type="button" className="button" onClick={() => setWorkspace('NOR Editor')}>NOR Editor</button>
  </div>;

  return <div className={workspace === 'Research' ? 'app-shell research-shell' : 'app-shell'}>
    <header className="app-header"><div className="brand"><div className="brand-mark" aria-hidden="true"><i className="brand-triangle"/><i className="brand-circle"/><i className="brand-cross"/><i className="brand-square"/></div><div><h1>C.S.T. NOR Studio</h1><small>PS5 NOR editor, programmer & UART diagnostics · Console Service Tool</small></div></div><div className="header-stats" aria-label="Workbench status"><span className={`header-stat ${report?'good':''}`}>{report ? [report.Console.model ?? report.SourceName, report.Console.family?.toLowerCase()].filter(Boolean).join(' · ') : 'No dump loaded'}</span><span className={`header-stat ${connectedProgrammer?'good':''}`}>{connectedProgrammer?`${connectedProgrammer.model} connected`:'Programmer offline'}</span><span className={`header-stat ${uartConnected?'good':''}`}>{uartConnected?'UART connected':'UART offline'}</span><span className="header-stat good">{ERROR_CODE_COUNT.toLocaleString()} codes</span></div><InstallApp/></header>
    <dialog ref={saveDialog} className="card nor-save-dialog" aria-labelledby="nor-save-title" aria-describedby="nor-save-description">
      <h2 id="nor-save-title">Clear Error Manager in the saved copy?</h2>
      <p id="nor-save-description">Stored records · Primary/A: {primaryErrors} · Alternate/B: {alternateErrors}</p>
      <div className="button-row">
        <button className="button" type="button" onClick={()=>saveDialog.current?.close()}>Cancel</button>
        <button className="button" type="button" onClick={()=>confirmSave(true)}>Clear and verify</button>
        <button className="button primary" type="button" autoFocus onClick={()=>confirmSave(false)}>Keep and verify</button>
      </div>
    </dialog>
    {toast&&<div className={`toast-notice ${toast.tone}`} role={toast.tone==='error'?'alert':'status'}><span className="toast-symbol" aria-hidden="true">{toast.tone==='error'?<CircleAlert size={19}/>:<CheckCircle2 size={19}/>}</span><span>{toast.text}</span><button type="button" aria-label="Dismiss notification" onClick={()=>setToast(null)}>×</button></div>}
    <div className="nav-row"><nav className="primary-nav" aria-label="Main workspaces">{workspaces.map(name=>{const Icon=tabIcons[name];return <button key={name} type="button" aria-label={name} aria-current={workspace===name?'page':undefined} className={workspace===name?'active':''} onClick={()=>selectWorkspace(name)}><Icon size={17}/><span className="nav-full-label">{name}</span><span className="nav-short-label">{mobileWorkspaceLabels[name]}</span></button>;})}</nav><span className="language-pill" aria-label="Language: English"><Globe2 size={15}/> EN</span></div>
    <main className="main-area">
      <div className={`page-heading ${workspace==='NOR Editor'&&!report?'landing-heading':''}`}><div><p className="eyebrow">WORKSPACE / {workspace.toUpperCase()}</p><h1>{workspace}</h1><p>{workspace==='NOR Editor'?'Inspect, compare, and prepare a verified NOR image.':'Tools grounded in current PS5 NOR research and device evidence.'}</p></div><div className="page-heading-actions">{workspace==='NOR Editor'&&report&&<label className="button primary file-button"><ArrowDownToLine size={16}/> Open NOR <input type="file" disabled={busy} accept=".bin,.rom,.dump,application/octet-stream" onChange={readFile}/></label>}{report&&<span className="file-pill"><span className="pulse"/>{report.SourceName}</span>}</div></div>
      {workspace==='NOR Editor'&&<>
        <NorEditorWorkspace report={report} comparison={comparison} edits={edits} exported={identityIncomplete?null:exported} busy={busy} dragging={dragging}
          identityDrafts={identityDrafts} invalidIdentity={invalidIdentity} identityIncomplete={identityIncomplete}
          onIdentityChange={(field,value)=>setIdentityDrafts(current=>({...current,[field]:value}))}
          restorePreview={identityRestore&&{...identityRestore.preview,sourceName:identityRestore.file.name}}
          onPreviewIdentity={previewOriginal} onApplyIdentity={applyOriginal} onCancelIdentity={()=>setIdentityRestore(null)}
          onDragChange={setDragging} onDrop={file=>void task(()=>openFile(file))}
          onOpen={readFile} onCompare={compareFile} onTab={setTab} onViewErrors={viewErrors}
          onSetEdition={setEdition} onSetModelSku={setModelSku} onCopy={(label,value)=>void copyConsoleValue(label,value)}
          onRevert={revert} onPrepareExport={requestSave} onDownload={download}/>
        {report&&<>
        {report&&<div className="subnav" role="tablist" aria-label="NOR sections">{tabs.map(name=><button key={name} role="tab" aria-selected={tab===name} className={tab===name?'active':''} onClick={()=>setTab(name)}>{name}</button>)}</div>}
        {tab==='Overview'&&<section className="card overview-detail"><div className="card-head"><h2><ShieldCheck size={18}/> Analysis overview</h2></div><div className="stats-grid"><Stat label="IMAGE SIZE" value={filesize(report.SourceLength)} hint={report.RemovedErasedPadding?'Erased tail removed':undefined}/><Stat label="INTEGRITY" value={!report.IsStructurallyValid?'Needs review':'Structurally valid'} hint={`${report.ValidationChecks.filter(c=>c.State==='Damage').length} damage indicators`}/><Stat label="FIELD DEFINITIONS" value={report.Fields.length.toLocaleString()}/><Stat label="ACTIVE BOOT SLOT" value={report.FirmwareSlots.find(s=>s.Selected)?.Slot||'Unknown'}/></div></section>}
        {tab==='Integrity'&&<section className="card"><div className="card-head"><h2><ShieldCheck size={18}/> Integrity checks</h2><span className="muted">{report.ValidationChecks.length} checks</span></div><div className="check-list">{report.ValidationChecks.map((c,index)=><div className="check-row" key={c.Code+'-'+index}><span className={`state-icon ${c.State.toLowerCase()}`}>{c.State==='Passed'?<CheckCircle2 size={17}/>:<CircleAlert size={17}/>}</span><div><strong>{c.Summary}</strong><p>{c.Details}</p><small>{c.Code} · {c.Category}{c.PhysicalOffset!==undefined?` · NOR ${hex(c.PhysicalOffset)}`:''}{c.VirtualOffset!==undefined?` · NVS ${hex(c.VirtualOffset,4)}`:''}</small></div><span className={`badge ${c.State.toLowerCase()}`}>{c.State}</span></div>)}</div></section>}
        {tab==='Identity'&&<section className="card">
          <div className="card-head"><h2><Cpu size={18}/> Identity and pairing</h2></div>
          <TabWarnings checks={report.ValidationChecks} categories={['Identity']} details/>
          <IdentityDetails fields={report.IdentityFields} onCopy={(label,value)=>void copyConsoleValue(label,value)}/>
          <dl className="detail-grid">
            <dt>EMC ID checksum</dt><dd>{report.Identity.ChecksumValid?'Valid':'Invalid'}</dd>
            <dt>Stored</dt><dd><code>{hex(report.Identity.StoredChecksum,4)}</code></dd>
            <dt>Calculated</dt><dd><code>{hex(report.Identity.CalculatedChecksum,4)}</code></dd>
          </dl>
        </section>}
        {tab==='Banks'&&<section className="card"><div className="card-head"><h2><FileDiff size={18}/> Independent bank selectors</h2></div><div className="table-wrap"><table><thead><tr><th>Virtual range</th><th>Selector NOR offset</th><th>Raw</th><th>Active physical copy</th><th>Backing offset</th></tr></thead><tbody>{report.BankSelections.map(s=><tr key={s.VirtualOffset}><td><code>{hex(s.VirtualOffset,4)} + {hex(s.Length,4)}</code></td><td><code>{hex(s.StatusPhysicalAddress)}</code></td><td><code>{hex(s.Status,2)}</code></td><td>{s.ActiveBank}</td><td><code>{hex(s.ActivePhysicalOffset)}</code></td></tr>)}</tbody></table></div><TabWarnings checks={report.ValidationChecks} categories={['NVS banking']}/></section>}
        {tab==='Fields'&&<section className="card"><div className="card-head"><h2><Database size={18}/> Field explorer</h2><span className="muted">{visibleFields.length.toLocaleString()} matches</span></div><div className="search-box"><Search size={16}/><input aria-label="Search fields" placeholder="Search names, partitions, or NVS offsets" value={fieldQuery} onChange={event=>{setFieldQuery(event.target.value);setFieldPage(0);}}/></div><div className="table-wrap"><table><thead><tr><th>NVS</th><th>Field</th><th>Partition</th><th>Raw bytes</th><th>Confidence</th></tr></thead><tbody>{rows.map((f,index)=><tr key={f.FieldName+'-'+f.VirtualOffset+'-'+index}><td><code>{hex(f.VirtualOffset,4)}</code></td><td title={f.DataTypeAndEndianness}><button className="text-button" type="button" onClick={()=>openFieldResearch(f.VirtualOffset,f.FieldName)}>{f.FieldName}</button></td><td>{f.Partition}</td><td><code className="raw-cell" title={`${f.Width} bytes`}>{rawPreview(f.RawHex)}</code></td><td><span className="confidence" title={f.EvidenceNote}>{f.Confidence}</span></td></tr>)}</tbody></table></div><div className="pager"><button className="button" disabled={!fieldPage} onClick={()=>setFieldPage(p=>p-1)}>Previous</button><span>Page {fieldPage+1} of {Math.max(1,Math.ceil(visibleFields.length/75))}</span><button className="button" disabled={(fieldPage+1)*75>=visibleFields.length} onClick={()=>setFieldPage(p=>p+1)}>Next</button></div></section>}
        {tab==='Video output'&&<section className="card"><div className="card-head"><h2><Monitor size={18}/> Video output preference</h2></div><div className="video-mode-summary"><div><small>STORED RESOLUTION PREFERENCE</small><strong>{report.VideoOutput.Active.Label}</strong><span>Selected from {report.VideoOutput.ActiveBank} · selector {hex(report.VideoOutput.SelectorRaw,2)}</span></div></div><div className="table-wrap"><table><thead><tr><th>Physical copy</th><th>NOR offset</th><th>Raw little-endian</th><th>Decoded preference</th></tr></thead><tbody><tr><td>Primary/A {report.VideoOutput.ActiveBank==='Primary/A'?'· selected':''}</td><td><code>0x1C9048</code></td><td><code>{report.VideoOutput.Primary.RawHex}</code></td><td>{report.VideoOutput.Primary.Label}</td></tr><tr><td>Alternate/B {report.VideoOutput.ActiveBank==='Alternate/B'?'· selected':''}</td><td><code>0x1CC048</code></td><td><code>{report.VideoOutput.Alternate.RawHex}</code></td><td>{report.VideoOutput.Alternate.Label}</td></tr></tbody></table></div>{!report.VideoOutput.CopiesAgree&&<p className="notice danger-notice">The two OSAREA copies store different video preferences.</p>}</section>}
        {tab==='Thermal'&&<section className="card">
          <div className="card-head"><h2><Thermometer size={18}/> Thermal zones</h2></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Zone</th><th>Polling gate (ordinary path)</th><th>Critical</th><th>Alert</th><th>Hysteresis</th><th>Stored initial fan mode</th></tr></thead>
            <tbody>{report.ThermalZones.map(zone=><tr key={zone.Index}>
              <td>{zone.DisplayName}</td>
              <td>{zone.OrdinaryPathPollingGateEnabled?'Enabled':'Disabled'} · <code>{hex(zone.PollingGateRaw,2)}</code></td>
              <td>{formatStoredTemperature(zone.CriticalCelsius)}</td>
              <td>{formatStoredTemperature(zone.AlertCelsius)}</td>
              <td>{formatStoredTemperature(zone.HysteresisCelsius)}</td>
              <td>{thermalFanModes[zone.EffectiveInitialMode]} · <code>{hex(zone.InitialModeRaw,2)}</code></td>
            </tr>)}</tbody>
          </table></div>
          <p>Drive thermal/fan source selector <strong>{report.DriveThermalSource.Label}</strong> · <code>{hex(report.DriveThermalSource.SelectorRaw,2)}</code></p>
          <TabWarnings checks={report.ValidationChecks} categories={['Thermal']}/>
        </section>}
        {tab==='Bluetooth'&&<section className="card"><div className="card-head"><h2><Bluetooth size={18}/> Bluetooth filter records</h2><span className="badge neutral">{report.BluetoothFilters.length} populated slots</span></div><div className="table-wrap"><table><thead><tr><th>Slot</th><th>NVS</th><th>Address</th><th>Raw record</th><th>Scan envelope</th></tr></thead><tbody>{report.BluetoothFilters.map(f=><tr key={f.Index}><td>{f.Index}</td><td><code>{hex(f.VirtualOffset,4)}</code></td><td><code>{f.Address}</code></td><td><code>{f.RawHex}</code></td><td>{f.ScanClass}</td></tr>)}</tbody></table></div><TabWarnings checks={report.ValidationChecks} categories={['Bluetooth']}/></section>}
        {tab==='OSAREA'&&<section className="card"><div className="card-head"><h2><HardDrive size={18}/> OSAREA controls</h2></div><FieldSubset fields={report.Fields.filter(f=>f.Partition.toLowerCase().includes('osarea')).slice(0,120)}/><TabWarnings checks={report.ValidationChecks} categories={['Registry checksum', 'OSAREA E00 object', 'OSAREA E00 integrity', 'OSAREA RTC source/count relationship']}/></section>}
        {tab==='USB-PDC'&&<section className="card"><div className="card-head"><h2><Usb size={18}/> USB-PDC firmware slots</h2></div><div className="slot-grid">{report.UsbPdcSlots.map(s=><div className="slot" key={s.Slot}><small>SLOT {s.Slot} {s.Selected&&'· SELECTED'}</small><strong>{s.State}</strong><span>NOR {hex(s.PhysicalOffset)} · {s.ControllerVendor||'Unknown controller'}</span><span>{s.ImageSize===null?'No validated image':`Image ${hex(s.ImageSize,4)} · boot ${hex(s.BootVersion!,2)} · main ${hex(s.MainVersion!,6)}`}</span>{(s.State==='Valid'&&s.NativeImageValid===null)&&<span>{s.Diagnostic}</span>}</div>)}</div><TabWarnings checks={report.ValidationChecks} categories={['USB-PDC']} details/></section>}
        {tab==='Saved logs'&&<section className="card"><div className="card-head"><h2><Activity size={18}/> EMC saved logs</h2><span className="badge neutral">Physical A/B</span></div><div className="table-wrap"><table><thead><tr><th>Bank</th><th>Category</th><th>Offset</th><th>Version</th><th>Width</th><th>Payload</th><th>Readback</th></tr></thead><tbody>{report.SavedLogHeaders.map(s=><tr key={s.Bank+'-'+s.CategoryId}><td>{s.Bank}</td><td>{s.CategoryId}</td><td><code>{hex(s.PhysicalOffset)}</code></td><td>{s.FormatVersionRaw}</td><td><code>{hex(s.EntryWidthRaw,2)}</code></td><td><code>{hex(s.DeclaredPayloadLength,4)}</code></td><td>{s.ReadbackModeRaw===1?'Copy':'Other'}</td></tr>)}</tbody></table></div><h3>Category 5 raw rings</h3>{report.SavedLogCategory5Rings.map(r=><div key={r.Bank}><p className="notice">{r.Bank} · version {r.FormatVersion} · {r.PopulatedSlots.length}/{r.SlotCount} populated · append gate {hex(r.AppendGateRaw,2)} · next-write cursor {r.NextWriteIndexRaw}</p><div className="table-wrap"><table><thead><tr><th>Slot</th><th>Physical</th><th>Raw</th><th>Error value</th><th>Clock</th></tr></thead><tbody>{r.PopulatedSlots.map(s=><tr key={s.Index}><td>{s.Index}</td><td><code>{hex(s.PhysicalOffset)}</code></td><td><code className="raw-cell">{rawPreview(s.RawHex)}</code></td><td>{s.ErrorValueRaw===undefined?'Unknown(raw)':<code>{hex(s.ErrorValueRaw,8)}</code>}</td><td>{s.ClockRaw===undefined?'Unknown(raw)':<code>{hex(s.ClockRaw,8)}</code>}</td></tr>)}</tbody></table></div></div>)}{!report.SavedLogCategory5Rings.length&&<p className="quiet">No recognized category 5 rings.</p>}</section>}
        {tab==='Error manager'&&<ErrorManagerPanel scanConfig={report} comparison={report.ErrorManagerRingComparison} identity={report.Identity} savedCommands={report.SavedFcCommands} bank={errorBank} onBankChange={setErrorBank} headingRef={errorManagerHeading}
          onLookup={(code,sequence,record)=>openResearch(code,'NOR Editor',sequence,{
            slot:record.Index, virtualOffset:record.VirtualOffset, bank:errorBank,
          })}
          onCapture={loadCaptureDrafts && !busy ? record => reviewCapture(builders => builders.norErrorDraft(record, errorBank, report.NormalizedSha256)) : undefined}
          records={errorBank==='Primary/A'?report.ErrorManagerPrimaryRecords:report.ErrorManagerAlternateRecords}/>}
        {tab==='Compare'&&<section className="card"><div className="card-head"><h2><FileDiff size={18}/> Compare two NOR images</h2><label className="button file-button">Choose comparison NOR<input type="file" accept=".bin,.rom,.dump,application/octet-stream" onChange={compareFile}/></label></div>{comparison?<><div className="stats-grid compact"><Stat label="DIFFERING BYTES" value={comparison.DifferingByteCount.toLocaleString()}/><Stat label="DIFFERING RUNS" value={comparison.DifferingRunCount.toLocaleString()}/><Stat label="MODELED FIELD DIFFS" value={comparison.ModeledDifferences.length.toLocaleString()}/><Stat label="UNCLASSIFIED BYTES" value={comparison.UnclassifiedPhysicalByteCount.toLocaleString()}/></div>{comparison.IsIdentical&&<p className="quiet">The images are identical.</p>}<h3>Modeled field differences</h3><div className="table-wrap"><table><thead><tr><th>NVS</th><th>Field / copy</th><th>Category</th><th>Action</th><th>Current</th><th>Compared</th></tr></thead><tbody>{comparison.ModeledDifferences.slice(0,80).map((f,index)=><tr key={f.Name+f.Copy+index}><td><code>{hex(f.VirtualOffset,4)}</code></td><td>{f.Name} · {f.Copy}</td><td>{f.Category}</td><td>{f.Disposition}</td><td><code className="raw-cell">{rawPreview(f.BeforeHex)}</code></td><td><code className="raw-cell">{rawPreview(f.AfterHex)}</code></td></tr>)}</tbody></table></div><h3>Physical difference runs</h3><div className="table-wrap"><table><thead><tr><th>Physical offset</th><th>Length</th><th>Current</th><th>Compared</th></tr></thead><tbody>{comparison.Runs.slice(0,100).map(r=><tr key={r.PhysicalOffset}><td><code>{hex(r.PhysicalOffset)}</code></td><td>{r.Length}</td><td><code className="raw-cell">{r.BeforeHex}</code></td><td><code className="raw-cell">{r.AfterHex}</code></td></tr>)}</tbody></table></div></>:<p className="quiet">Choose a second NOR to compare.</p>}</section>}
        {tab==='Conversions'&&<section className="card">
          <div className="card-head"><h2><Wrench size={18}/> Hardware conversion workspaces</h2></div>
          <div className="conversion-grid">
            {conversions.map(([name, Icon]) => <button key={name}
              className={`conversion-card ${conversion === name ? 'selected' : ''}`}
              aria-pressed={conversion === name} onClick={() => setConversion(name)}>
              <Icon size={21}/><strong>{name}</strong>
            </button>)}
          </div>
          {conversion === 'Wi-Fi / Bluetooth' && <WirelessAddressRepair key={report.NormalizedSha256}
            report={report} disabled={busy || identityIncomplete} onApply={repairWirelessAddresses}/>}
          {conversion === 'HDMI transmitter' ? <HdmiConverter key={report.NormalizedSha256} engine={engine.current!}
            sourceSha256={report.NormalizedSha256} clean={!edits.length && !identityIncomplete} disabled={busy} onDownload={download}/> : <>
            <h3>{conversion} · Expert manual recipe</h3>
            <label className="checkline"><input type="checkbox" checked={expert}
              onChange={event=>setExpert(event.target.checked)}/> Unlock expert recipe for this session</label>
            {expert&&<div className="recipe-form">
              <div className="detail-grid">
                <span>Source SHA-256</span><code className="break">{report.NormalizedSha256}</code>
                <span>Board ID</span><code>{report.Identity.BoardIdHex}</code>
              </div>
              <div className="form-grid">
                <label>Physical NOR offset (hex)<input placeholder="0x1C4062" value={recipeOffset} onChange={e=>setRecipeOffset(e.target.value)}/></label>
                <label>Expected bytes (hex)<input placeholder="Exact current bytes" value={recipeBefore} onChange={e=>setRecipeBefore(e.target.value)}/></label>
                <label>Replacement bytes (hex)<input placeholder="Same byte count" value={recipeAfter} onChange={e=>setRecipeAfter(e.target.value)}/></label>
                <label>Reason and evidence<input placeholder="Specific repair evidence" value={recipeReason} onChange={e=>setRecipeReason(e.target.value)}/></label>
              </div>
              <button className="button primary" disabled={busy} onClick={runRecipe}>Stage exact-preimage edit</button>
            </div>}
          </>}
        </section>}
        {tab==='Editor'&&<section className="card">
          <div className="card-head">
            <h2><FileCode2 size={18}/> Edit review</h2>
            <button className="button" disabled={(!edits.length&&!Object.keys(identityDrafts).length)||busy} onClick={revert}>
              <RotateCcw size={14}/> Revert
            </button>
          </div>
          {report.Checksums.some(checksum=>!checksum.IsValid)&&
            <p className="notice danger-notice">Protected NVS checksums failed. See the Integrity tab for the affected blocks.</p>}
          <div className="table-wrap">
            <table>
              <thead><tr><th>NOR offset</th><th>Before</th><th>After</th><th>Reason</th></tr></thead>
              <tbody>{edits.map((edit,index)=><tr key={index}>
                <td><code>{hex(edit.PhysicalOffset)}</code></td>
                <td><code className="raw-cell">{edit.OldHex}</code></td>
                <td><code className="raw-cell">{edit.NewHex}</code></td>
                <td>{edit.Reason}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!edits.length&&<p className="quiet">No edits staged.</p>}
          <div className="button-row footer-actions">
            {edits.length>0&&<button className="button primary" disabled={busy||identityIncomplete} onClick={requestSave}>Verify Save As</button>}
            <button className="button" onClick={()=>download(`${report.SourceName}.report.json`,reportJson(report),'application/json')}>Export report JSON</button>
          </div>
          {exported&&!identityIncomplete&&<NorExportActions exported={exported} onDownload={download}/>}
        </section>}
      </>}
      </>}
      {workspace==='Programmer'&&<div className="programmer-layout">
        <div className="programmer-column">
          <section className="card programmer-card programmer-connect">
            <h2>SPI NOR programmer</h2>
            <p className="programmer-support">{preferredProgrammer()?.transport==='webusb'?'Connect to detect a supported programmer and its NOR chip. WebUSB is available here; the local companion is another connection option.':preferredProgrammer()?.transport==='companion'?'Connect to the desktop companion. Safari may block the website from reaching its local service; in that case use the companion window for hardware and open saved files here.':'Use the desktop companion for hardware access. If Safari blocks the connection, use the companion window for reading, writing and UART.'}</p>
            <div className="programmer-actions">
              {preferredProgrammer()?<button className="button primary programmer-main-action" disabled={busy||!!connectedProgrammer} onClick={()=>connectChip(preferredProgrammer())}>Connect</button>:<a className="button primary programmer-main-action" href={companionLaunchUrl}>Get companion</a>}
              <button className="button" disabled={!connectedProgrammer||busy} onClick={()=>void task(async()=>{await programmer.current?.close();programmer.current=null;setConnectedProgrammer(null);setChip(null);setBackup(null);setBackupSaved(false);setFlashPercent(0);setReadMetrics(null);setFlashProgress('Programmer disconnected.');recordFlash('Programmer disconnected.');showToast('Programmer disconnected.','info');})}>Disconnect</button>
              <span className="programmer-spacer"/>
              {programmerProviders.filter(provider=>provider.supported()&&provider!==preferredProgrammer()).map(provider=><button key={provider.id} className="button" disabled={busy||!!connectedProgrammer} onClick={()=>connectChip(provider)}>Use {provider.transport==='companion'?'companion':'WebUSB'}</button>)}
              <a className="button" href="/companion/">Get companion</a>{usesSafariExtension()&&<a className="button" href={openCompanionUrl}>Open Companion</a>}{companionPaired&&<><button className="button" disabled={busy} onClick={refreshCompanionApproval}>Refresh approval</button><button className="button" disabled={busy} onClick={disconnectCompanion}>Unpair</button><button className="button" disabled={busy} onClick={quitCompanion}>Quit companion</button></>}
            </div>
            {connectedProgrammer&&<div className="detected-devices" aria-label="Detected hardware"><div><span>PROGRAMMER</span><strong><CheckCircle2 size={16}/>{connectedProgrammer.model}</strong><small>{connectedProgrammer.hardwareId||'Hardware ID unavailable'} · {connectedProgrammer.transport==='companion'?'Local companion':'WebUSB'}</small></div><div><div className="detected-chip-head"><span>SPI NOR CHIP</span><button className="button" type="button" disabled={busy} onClick={redetectChip}>Re-detect chip</button></div><strong>{chip||'No supported chip detected'}</strong><small>{chip?'Identified from the chip JEDEC ID':'Check the clip and chip support before reading'}</small></div></div>}
          </section>
          <section className="card programmer-card">
            <h2>Read</h2>
            <p>Dumps the whole chip. Two matching reads catch a loose clip before the image is trusted.</p>
            <div className="programmer-actions"><button className="button primary programmer-main-action" disabled={!chip||busy} onClick={readChip}>Read chip</button><label className="checkline"><input type="checkbox" checked readOnly aria-label="Read twice and compare, required"/> Read twice &amp; compare</label><span className="programmer-spacer"/><button className="button" disabled={!backup||busy} onClick={saveBackup}>Save backup</button></div>
          </section>
          <section className="card programmer-card">
            <h2>Write</h2>
            <p>{report?`Loaded image: ${report.SourceName}. Staged edits, if any, are included in the target.`:'Load or read a NOR image first. Staged editor changes are included in the target.'}</p>
            <div className="programmer-actions"><button className="button danger-button" disabled={!programmer.current?.canWrite||!backupSaved||!isolatedChipConfirmed||!report||busy} onClick={writeChip}>Write to chip</button><label className="checkline"><input type="checkbox" checked readOnly aria-label="Verify whole chip after writing, required"/> Verify whole chip after writing</label></div>
            <label className="checkline isolated-check"><input type="checkbox" checked={isolatedChipConfirmed} disabled={!programmer.current?.canWrite} onChange={e=>setIsolatedChipConfirmed(e.target.checked)}/> Chip is isolated from console power</label>
            <div className="programmer-gates" aria-label="Write requirements">{[
              [!!connectedProgrammer,'Programmer connected'],
              [!!programmer.current?.chip,'Supported 2 MiB chip detected'],
              [!!report,'NOR image loaded'],
              [!!backup,'Two matching chip reads'],
              [backupSaved,'Original backup downloaded'],
              [isolatedChipConfirmed,'Chip isolation confirmed'],
              [!!programmer.current?.canWrite,'EF7015 write-capable connection']
            ].map(([passed,label])=><div key={String(label)} className={passed?'gate-pass':'gate-fail'}><span aria-hidden="true">{passed?'✓':'×'}</span>{label}</div>)}</div>
            {chip&&!programmer.current?.canWrite&&<p className="programmer-readonly">This chip or connection is available for reading only. Writing is supported for identified EF7015 chips.</p>}
          </section>
        </div>
        <div className="programmer-column">
          <section className="card programmer-card programmer-progress"><h2>Progress</h2><div className="progress-track" role="progressbar" aria-label="Programmer progress across two reads" aria-valuemin={0} aria-valuemax={100} aria-valuenow={flashPercent}><div style={{width:`${flashPercent}%`}}/></div><div className="progress-caption"><span role="status">{flashProgress||'Idle'}</span><span>{flashPercent>0?`${flashPercent}% overall`:''}</span></div>{readMetrics&&<div className="progress-metrics"><span>{readMetrics.done.toLocaleString('en-US')} / {readMetrics.total.toLocaleString('en-US')} bytes</span><span>{formatReadSpeed(readMetrics.averageBytesPerSecond)} average</span></div>}<div className="programmer-log" role="log" aria-label="Programmer activity">{flashEvents.length?flashEvents.map((event,index)=><div key={index}>{event}</div>):<span>Waiting for programmer action.</span>}</div></section>
          <section className="card programmer-card programmer-guide"><h2>Before you start</h2><div className="guide-checks">
            <div><span className="guide-symbol danger">⚡</span><p><strong>Measure the signal voltage</strong><small>Check VCC and signal pins against GND at the clip. Use an adapter for 1.8 V chips.</small></p></div>
            <div><span className="guide-symbol warning">!</span><p><strong>Confirm the chip marking</strong><small>The current tested spare is EF7015 at 3.3 V. Other chip families need their own validation.</small></p></div>
            <div><span className="guide-symbol warning">!</span><p><strong>Keep the board unpowered</strong><small>Disconnect console AC before attaching a clip. Align pin 1 with the chip marking.</small></p></div>
            <div><span className="guide-symbol warning">!</span><p><strong>Check the wiring</strong><small>MISO connects to chip DO and MOSI to chip DI. <button type="button" onClick={()=>setWorkspace('Hardware Guide')}>Open hardware guide</button></small></p></div>
            <div><span className="guide-symbol warning">!</span><p><strong>Keep the untouched read</strong><small>Save the two-pass backup before writing. Verify the entire chip after programming.</small></p></div>
          </div></section>
        </div>
      </div>}
      {workspace==='UART'&&<div className="reference-grid">
        <div className="reference-column">
          <section className="card"><h2>Connection</h2><p>Connect a USB serial adapter to the console UART pads using 3.3 V logic and TX, RX, GND.</p><UartPadMap/>{UartSession.companionSupported()&&<div className="uart-port-picker"><label htmlFor="uart-port">Companion serial port</label><select id="uart-port" value={uartPort} disabled={uartConnected||busy} onChange={event=>setUartPort(event.target.value)}><option value="">{uartPorts.length?'Choose a port':'No ports found'}</option>{uartPorts.map(name=><option key={name} value={name}>{name}</option>)}</select><button className="button" disabled={busy||uartConnected} onClick={refreshUartPorts}>Refresh ports</button></div>}<div className="programmer-actions">{UartSession.supported()?<button className="button primary programmer-main-action" disabled={uartConnected||busy} onClick={()=>connectUart('webserial')}>Connect</button>:UartSession.companionSupported()?<button className="button primary programmer-main-action" disabled={uartConnected||busy} onClick={()=>connectUart('companion')}>Connect</button>:<a className="button primary programmer-main-action" href={companionLaunchUrl}>Connect</a>}<button className="button" disabled={!uartConnected||busy} onClick={()=>void task(async()=>{await uart.current?.disconnect();setUartConnected(false);setUartTransport(null);showToast('UART disconnected.','info');})}>Disconnect</button><span className="programmer-spacer"/>{UartSession.supported()&&UartSession.companionSupported()&&<button className="button" disabled={uartConnected||busy} onClick={()=>connectUart('companion')}>Use companion</button>}<a className="button" href="/companion/">Get companion</a>{usesSafariExtension()&&<a className="button" href={openCompanionUrl}>Open Companion</a>}{companionPaired&&<><button className="button" disabled={busy} onClick={refreshCompanionApproval}>Refresh approval</button><button className="button" disabled={busy} onClick={disconnectCompanion}>Unpair</button><button className="button" disabled={busy} onClick={quitCompanion}>Quit companion</button></>}</div>{uartConnected&&<p className="uart-connection-note">Connected through {uartTransport==='companion'?`the companion · ${uartPort}`:'WebSerial'}.</p>}{!UartSession.supported()&&!UartSession.companionSupported()&&<p className="programmer-readonly">Direct serial access is unavailable here. Install the companion, then pair it with this website.</p>}</section>
          <section className="card"><div className="card-head"><h2>Error log</h2><button className="button" disabled={!uartLines.length} onClick={()=>download('ps5-uart-session.txt',uart.current!.exportText(),'text/plain')}>Export report</button></div><p>Read from the most recent entry to the first empty code. The read index is relative to the ring cursor and can differ from the NOR slot.</p>
            <div className="button-row"><button className="button primary" disabled={!uartConnected||busy} onClick={readUartLog}>Read error codes</button></div>
            <LiveUartResults records={liveCodes} busy={busy} onLookup={(code,sequence)=>openResearch(code,'UART',sequence)}
              onCapture={loadCaptureDrafts && !busy ? record => reviewCapture(builders => builders.uartErrorDraft(record)) : undefined}/>
          </section>
          {UartResearchCapture && <Suspense fallback={null}><UartResearchCapture busy={busy}
            onCapture={raw => reviewCapture(builders => builders.uartTextDraft(raw, true))}/></Suspense>}
        </div>
        <div className="reference-column">
          <section className="card"><div className="card-head"><h2>Terminal</h2><div className="button-row">
            {loadCaptureDrafts && <button type="button" className="button" disabled={!uartLines.length || busy}
              onClick={() => reviewCapture(builders => builders.uartTextDraft(uart.current!.exportText()))}>Review terminal log in Research</button>}
            <button className="button" disabled={!uartLines.length} onClick={()=>download('ps5-uart-session.txt',uart.current!.exportText(),'text/plain')}>Save log</button>
          </div></div><div className="terminal-box" role="log" aria-live="polite">{uartLines.length?uartLines.map((line,index)=><div key={index} className={line.direction.toLowerCase()}><span>{new Date(line.time).toLocaleTimeString()} {line.direction}</span>{line.text}</div>):<div className="terminal-empty">Connect a USB serial adapter to begin.</div>}</div><div className="command-row"><input aria-label="UART command" placeholder="errlog 00" value={uartCommand} disabled={!uartConnected} onChange={e=>setUartCommand(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')sendUart();}}/><button className="button" disabled={!uartConnected||busy} onClick={sendUart}>Send</button></div><p className="card-note">Unknown or state-changing commands require separate confirmation.</p></section>
          <section className="card"><h2>Tips</h2><div className="guide-checks"><div><span className="guide-symbol danger">⚡</span><p><strong>3.3 V logic only</strong><small>Connect TX, RX, and ground. Do not connect the adapter VCC pin to the console.</small></p></div><div><span className="guide-symbol warning">!</span><p><strong>UART reads error logs</strong><small>NOR dumping and flashing use the SPI programmer.</small></p></div><div><span className="guide-symbol warning">!</span><p><strong>No response?</strong><small>Check common ground and swap TX and RX before investigating the console.</small></p></div></div></section>
        </div>
      </div>}
      {workspace==='Error Codes'&&<Suspense fallback={<p role="status">Loading error codes…</p>}>
        <ErrorCodesPanel query={codeQuery} onSearch={setCodeQuery} onResearch={code=>openResearch(code,'Error Codes')}/>
      </Suspense>}
      {workspace==='Research'&&ResearchWorkspace&&<Suspense fallback={openingResearch}>
        <ResearchWorkspace {...researchProps} initialField={researchLookup?.field} initialCode={researchLookup?.code ?? researchCapture?.fields.code ?? hostedResearchCode ?? ''} accessKey={researchAccessKey}
          captureDraft={researchCapture} onClearCapture={() => setResearchCapture(null)}
          setAccessKey={setResearchAccessKey} hosted={hostedResearch} onOpenNor={file=>void task(()=>openFile(file))}/>
      </Suspense>}
      {workspace==='Research'&&PublicResearch&&<Suspense fallback={openingResearch}>
        <PublicResearch {...researchProps} initialField={researchLookup?.field} initialCode={researchLookup?.code ?? ''} initialSequence={researchLookup?.sequence} nor={researchLookup?.nor}
          onDiagnostic={code=>{setCodeQuery(code);setWorkspace('Error Codes');}}/>
      </Suspense>}
      {workspace==='Hardware Guide'&&<div className="guide-grid"><section className="card guide-card"><Cpu size={24}/><h2>EDM-010 Bench Guide</h2><p>Look up rails, board regions, and power or HDMI checkpoints.</p><div className="button-row"><a className="button primary" href={edm010GuideUrl}>Open bench guide</a><a className="button" href={researchCreditsUrl}>Credits</a></div></section>{[['NOR / CH341A',Cable,'Read twice, compare, and keep the original before a write. Verify chip voltage with a meter.'],['HDMI transmitter',Monitor,'Conversions can change a matching stored VERDE profile to FLAVA3 while preserving the USB-C controller profile.'],['Wireless',Radio,'WLAN MAC, Bluetooth addresses, DPD calibration, and bond records are separate data.'],['GDDR6',Bluetooth,'Memory-rail controls and G6AREA are not established as a vendor swap recipe.'],['Onboard NAND / SSD',HardDrive,'Physical NANDs, logical groups, controller firmware, and binding remain separate research problems.']].map(([title,Icon,body])=>{const Component=Icon as typeof Cable;return <section className="card guide-card" key={title as string}><Component size={24}/><h2>{title as string}</h2><p>{body as string}</p></section>;})}</div>}
      {workspace==='Help'&&<div className="two-col"><section className="card"><h2>Local files and privacy</h2><p>Open a 2 MiB NOR image, or one with an entirely erased programmer tail. Parsing happens in a browser worker. The Cloudflare Worker serves only the app shell; the site has no dump upload endpoint.</p><p>Offline use is available after the app shell has loaded once. Customer files are never written to the service-worker cache.</p></section><section className="card"><h2>Evidence boundaries</h2><p>Confirmed, behavior-backed, format-backed, hypothesis, and Unknown(raw) are evidence levels from the desktop project. The browser port currently has fewer validators and decoders than the .NET tool; use the desktop report for final repair decisions.</p><p>Hardware conversion workspaces do not imply that a supported patch exists.</p><p><a href="/changelog/">View changelog</a></p></section></div>}
    </main>
    {connectedProgrammer?.model==='CH341A'&&<div className="programmer-footer-guidance"><div className="programmer-warning"><span aria-hidden="true">⚡</span><div><strong>Check programmer signal voltage.</strong> Some CH341A boards put about 5 V on signal pins. Measure at the clip before connecting a 3.3 V NOR; 1.8 V chips need an adapter.</div></div>{programmer.current?.chip&&<p className="programmer-chip-note">{programmer.current.chip.voltage==='3.3 V'?'3.3 V chip — a standard CH341A at 3.3 V is fine (verify yours is not a 5 V board).':'1.8 V chip — use a verified 1.8 V adapter with the CH341A.'} <button type="button" onClick={()=>setWorkspace('Hardware Guide')}>Check wiring</button></p>}</div>}
    <footer className="statusbar"><span className="status-led"/>{message}<span className="status-spacer"/><span>{busy?'Working…':'Local session'} · No dump upload</span></footer>
  </div>;
}

function FieldSubset({fields}:{fields:NorReport['Fields']}){return <div className="table-wrap"><table><thead><tr><th>NVS</th><th>Field</th><th>Raw bytes</th><th>Confidence</th></tr></thead><tbody>{fields.map((f,i)=><tr key={f.FieldName+'-'+i}><td><code>{hex(f.VirtualOffset,4)}</code></td><td>{f.FieldName}</td><td><code className="raw-cell">{rawPreview(f.RawHex)}</code></td><td title={f.EvidenceNote}>{f.Confidence}</td></tr>)}</tbody></table></div>;}
