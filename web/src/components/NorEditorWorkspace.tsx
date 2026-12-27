import { useState, type ChangeEvent, type DragEvent } from 'react';
import { ArrowUpFromLine, CheckCircle2, ChevronDown, CircleAlert, Copy, FileDiff, LockKeyhole, RotateCcw } from 'lucide-react';
import type { Check, IdentityRestoreGroup, IdentityRestoreRow, NorComparison, NorEdit, NorReport, State } from '../lib/nor';
import { cfiEditionSuffix, cfiModelGroups } from '../lib/cfi-models';
import type { ConsoleEdition, ConsoleInformation } from '../lib/console-identity';
import { identityEditFields, type IdentityEditField, type IdentityEdits, type NorIdentityField } from '../lib/identity-fields';
import type { ExportResult, IdentityRestorePreview } from '../domain/protocol';

type RestorePreview = IdentityRestorePreview & {sourceName:string};
type Props = {
  report:NorReport|null;
  comparison:NorComparison|null;
  edits:NorEdit[];
  exported:ExportResult|null;
  busy:boolean;
  dragging:boolean;
  identityDrafts:IdentityEdits;
  invalidIdentity:readonly IdentityEditField[];
  identityIncomplete:boolean;
  onIdentityChange:(field:IdentityEditField,value:string)=>void;
  restorePreview:RestorePreview|null;
  onPreviewIdentity:(event:ChangeEvent<HTMLInputElement>)=>void;
  onApplyIdentity:(selection:IdentityRestoreGroup[])=>void;
  onCancelIdentity:()=>void;
  onDragChange:(value:boolean)=>void;
  onDrop:(file:File)=>void;
  onOpen:(event:ChangeEvent<HTMLInputElement>)=>void;
  onCompare:(event:ChangeEvent<HTMLInputElement>)=>void;
  onTab:(tab:'Integrity'|'Identity'|'Compare'|'Conversions'|'Editor')=>void;
  onViewErrors:()=>void;
  onSetEdition:(edition:ConsoleEdition,syncSku:boolean)=>void;
  onSetModelSku:(model:string)=>void;
  onCopy:(label:string,value:string)=>void;
  onRevert:()=>void;
  onPrepareExport:()=>void;
  onDownload:(name:string,bytes:BlobPart,mime?:string)=>void;
};

const hex=(value:number)=>'0x'+value.toString(16).padStart(6,'0').toUpperCase();
const size=(value:number)=>(value/1048576).toFixed(2)+' MiB';

function EditionControls({identity,busy,onSetEdition}:{
  identity:ConsoleInformation;busy:boolean;onSetEdition:Props['onSetEdition'];
}){
  const [syncSku,setSyncSku]=useState(false);
  const canSyncSku=Boolean(cfiEditionSuffix(identity.model));
  return <div className="nor-edition">
    <span className="nor-field-label" id="nor-edition-label">Edition</span>
    <div className="nor-segment" role="group" aria-labelledby="nor-edition-label">
      {(['Disc','Digital'] as const).map(edition=><button
        type="button" key={edition} aria-pressed={identity.edition===edition}
        disabled={busy||!identity.editionEditable||identity.edition===edition}
        onClick={()=>onSetEdition(edition,syncSku&&canSyncSku)}
      >{edition}</button>)}
    </div>
    {identity.family==='Slim'
      ? <small>Slim Disc and Digital models share the <code>22 01 01 01</code> edition flag in our samples. The Model / SKU A/B suffix identifies the edition. The edition switch is disabled for Slim.</small>
      : !identity.editionEditable&&<small>Edition editing unavailable for this dump.</small>}
    {identity.editionEditable&&canSyncSku&&<label className="checkline nor-sync-sku">
      <input type="checkbox" checked={syncSku} disabled={busy} onChange={event=>setSyncSku(event.target.checked)}/>
      Match the SKU A/B suffix
    </label>}
  </div>;
}

function ConsoleDetails({report,onCopy}:{report:NorReport;onCopy:Props['onCopy']}){
  const info=report.Console;
  const rows:[string,string|null][]=[
    ...report.IdentityFields.map(({Name,Label,DisplayValue}):[string,string|null]=>[
      Name==='wlanMacAddress'||Name==='bdAddress1'||Name==='bdAddress2' ? `${Label} (stored order)` : Label,
      DisplayValue,
    ]),
    ['SKU region',info.region],
    ['Board family (from Board ID)',info.board],
    ['Edition',info.edition],
    ['Current firmware record (+0x68)',info.firmware.current],
    ['Current software history (+0xC34)',info.firmware.currentHistory],
    ['Historical software version (+0xC24)',info.firmware.historical],
    ['Software version record (+0xC14)',info.firmware.versionRecord],
    ['Stored HDMI IC type',report.HdmiIc.StoredType],
    ['Observed reference IC',report.HdmiIc.ObservedReferencePart],
    ['HDMI config bytes',report.HdmiIc.RawPairHex],
    ['HWCTRL checksum',report.HdmiIc.HwctrlChecksumValid?'Valid':'Invalid'],
    ['ID checksum',report.Identity.ChecksumValid?'Valid':'Invalid'],
    ['Active boot slot',report.FirmwareSlots.find(slot=>slot.Selected)?.Slot??null],
    ['Stored video preference',report.VideoOutput.Active.Label],
    ['Normalized SHA-256',report.NormalizedSha256],
  ];
  return <dl className="nor-console-details">
    {rows.map(([label,value])=><div className="nor-console-row" key={label}>
      <dt>{label}</dt>
      <dd><code className={value==='Valid'?'nor-good':value==='Invalid'?'nor-bad':undefined}>{value??'Unknown'}</code></dd>
      {value&&<button className="nor-copy-value" type="button" aria-label={`Copy ${label}`} onClick={()=>onCopy(label,value)}>
        <Copy size={14} aria-hidden="true"/><span>Copy</span>
      </button>}
    </div>)}
  </dl>;
}

export function IdentityDetails({fields,onCopy}:{
  fields:readonly NorIdentityField[];onCopy:Props['onCopy'];
}){
  return <div className="table-wrap">
    <table>
      <thead><tr><th>Parser field</th><th>Stored value</th><th>NOR offset</th><th>Confidence</th><th>Editor access</th><th>Clipboard</th></tr></thead>
      <tbody>{fields.map(field=><tr key={field.Name}>
        <td>{field.Label}</td>
        <td><code>{field.DisplayValue??field.RawHex}</code></td>
        <td>{field.PhysicalOffset === null?'—':<code>{hex(field.PhysicalOffset)}</code>}</td>
        <td>{field.Confidence}</td>
        <td>{field.Writable?'Typed edit':'Read only'}</td>
        <td><button className="nor-copy-value" type="button" aria-label={`Copy ${field.Label}`}
          onClick={()=>onCopy(field.Label,field.DisplayValue??field.RawHex)}>
          <Copy size={14} aria-hidden="true"/> Copy
        </button></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function CfiModelPicker({identity,busy,onChange}:{identity:ConsoleInformation;busy:boolean;onChange:Props['onSetModelSku']}){
  const {model}=identity;
  const groups=cfiModelGroups(model);
  const selection=model&&groups.some(group=>group.options.some(option=>option.model===model))?model:'';
  const suffix=cfiEditionSuffix(model);
  const skuEdition=suffix?.letter==='A'?'Disc':suffix?.letter==='B'?'Digital':null;
  return <div className="nor-cfi-field">
    <span>Model / SKU</span>
    <div className="nor-cfi-row">
      <input aria-label="Stored CFI model" readOnly value={model||'Unknown'} />
      <div className="nor-cfi-select-wrap">
        <select aria-label="Browse CFI models" value={selection} disabled={busy||!groups.length} onChange={event=>onChange(event.target.value)}>
          <option value="" disabled>{groups.length?'Choose a Model / SKU…':'No matching CFI list'}</option>
          {groups.map(group=><optgroup key={group.region} label={`${group.region} · ${group.name}`}>
            {group.options.map(option=><option key={option.model} value={option.model}>{option.model} · {option.edition}</option>)}
          </optgroup>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </div>
    </div>
    {identity.region&&<small>{identity.region}</small>}
    {identity.family==='Original'&&skuEdition&&identity.edition&&skuEdition!==identity.edition&&
      <small className="nor-sku-warning">The SKU lists {skuEdition}. The hardware edition is {identity.edition}.</small>}
  </div>;
}

function RestoreIdentityReview({preview,stale,busy,identityIncomplete,onApply,onCancel}:{
  preview:RestorePreview;stale:boolean;busy:boolean;identityIncomplete:boolean;onApply:Props['onApplyIdentity'];onCancel:Props['onCancelIdentity'];
}){
  const canRestore=(row:IdentityRestoreRow)=>row.changed&&!row.problem;
  const [selected,setSelected]=useState(()=>new Set(preview.rows.filter(canRestore).map(row=>row.id)));
  const toggle=(id:IdentityRestoreGroup,checked:boolean)=>{
    setSelected(current=>{
      const next=new Set(current);
      if(checked)next.add(id);
      else next.delete(id);
      return next;
    });
  };
  return <div className="nor-restore-review">
    <p>From <strong>{preview.sourceName}</strong>. Select the fields to restore.</p>
    {stale&&<p className="nor-sku-warning" role="status">The loaded NOR has changed. Choose the original dump again to refresh the preview.</p>}
    <ul>
      {preview.rows.map(row=><li key={row.id}>
        <label><input type="checkbox" checked={selected.has(row.id)} disabled={busy||stale||!canRestore(row)}
          onChange={event=>toggle(row.id,event.target.checked)}/>{row.label}</label>
        <div className="nor-restore-values">
          {row.changed
            ? <><code><del>{row.before}</del></code> <span aria-label="changes to">→</span> <code>{row.after}</code></>
            : <><code>{row.after}</code> <small>Unchanged</small></>}
          {row.changed&&row.before===row.after&&<small>Stored bytes differ.</small>}
          {row.problem&&<small className="nor-sku-warning">{row.problem}</small>}
        </div>
      </li>)}
    </ul>
    <div className="button-row">
      <button className="button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      <button className="button primary" type="button" disabled={busy||identityIncomplete||stale||!selected.size} onClick={()=>onApply([...selected])}>Apply</button>
    </div>
  </div>;
}

function HealthRow({title,detail,state,onClick}:{title:string;detail?:string;state:State;onClick?:()=>void}){
  const result=<>
    <span className={state==='Damage'?'damage':state==='Warning'?'warn':undefined} aria-hidden="true">
      {state==='Passed'?<CheckCircle2 size={14}/>:<CircleAlert size={14}/>}
    </span>
    <span className="nor-check-label">{title}{detail&&<small>{detail}</small>}</span>
  </>;
  if(onClick)return <li className="nor-check-action"><button type="button" onClick={onClick}>{result}</button></li>;
  return <li>
    {result}
  </li>;
}

function CheckGroup({label,checks}:{label:string;checks:readonly Check[]}){
  const failures=checks.filter(check=>check.State==='Damage').length;
  const warnings=checks.filter(check=>check.State==='Warning').length;
  const passed=checks.length-failures-warnings;
  const detail=[`${passed}/${checks.length} passed`];
  if(failures)detail.push(`${failures} failed`);
  if(warnings)detail.push(`${warnings} ${warnings===1?'warning':'warnings'}`);
  return <HealthRow title={label} detail={detail.join(' · ')} state={failures?'Damage':warnings?'Warning':'Passed'}/>;
}

function HealthCheck({report,onViewChecks,onViewErrors}:{report:NorReport;onViewChecks:()=>void;onViewErrors:()=>void}){
  const checks=report.ValidationChecks;
  const failedChecksums=report.Checksums.filter(checksum=>!checksum.IsValid);
  const primaryErrors=report.ErrorManagerPrimaryRecords.length;
  const alternateErrors=report.ErrorManagerAlternateRecords.length;
  const hasStoredErrors=primaryErrors>0||alternateErrors>0;
  const damageCount=checks.filter(check=>check.State==='Damage').length;
  const warningCount=checks.filter(check=>check.State==='Warning').length;
  return <section className="card nor-health-card">
    <h2>Health check</h2>
    <ul className="nor-check-list">
      <HealthRow title={damageCount||warningCount?'Integrity issues found':'All integrity checks passed'}
        detail={damageCount||warningCount?`${damageCount} damage ${damageCount===1?'indicator':'indicators'} · ${warningCount} ${warningCount===1?'warning':'warnings'}`:undefined}
        state={damageCount?'Damage':warningCount?'Warning':'Passed'}/>
      <HealthRow title="Protected NVS checksums"
        detail={failedChecksums.length
          ? `${failedChecksums.length}/${report.Checksums.length} failed · ${failedChecksums.map(checksum=>checksum.Name).join(', ')}`
          : `${report.Checksums.length}/${report.Checksums.length} passed`}
        state={failedChecksums.length?'Damage':'Passed'}/>
      <CheckGroup label="Console identity" checks={checks.filter(check=>check.Category==='Identity')}/>
      <CheckGroup label="Registry checksums" checks={checks.filter(check=>check.Category==='Registry checksum')}/>
      <CheckGroup label="Boot map and EMC firmware" checks={checks.filter(check=>['Boot map','Header signature','Firmware'].includes(check.Category))}/>
      <CheckGroup label="USB-PDC firmware" checks={checks.filter(check=>check.Category==='USB-PDC')}/>
      <HealthRow title={hasStoredErrors?'Error Manager has stored errors':'Error Manager is empty'}
        detail={hasStoredErrors?`Primary/A: ${primaryErrors} · Alternate/B: ${alternateErrors}`:undefined}
        state={hasStoredErrors?'Warning':'Passed'} onClick={hasStoredErrors?onViewErrors:undefined}/>
    </ul>
    <button className="nor-inline-link" onClick={onViewChecks}>View all {checks.length} checks →</button>
  </section>;
}

export function NorExportActions({exported,onDownload}:{exported:ExportResult;onDownload:Props['onDownload']}){
  const {bytes,manifest,clearedErrorRecords}=exported;
  return <div className="nor-export">
    <CheckCircle2 size={18} aria-hidden="true"/>
    <div>
      <strong>Verified output ready</strong>
      {clearedErrorRecords>0&&<p>Cleared {clearedErrorRecords} stored Error Manager {clearedErrorRecords===1?'record':'records'} in the saved copy.</p>}
      <div className="button-row">
        <button className="button primary" onClick={()=>onDownload(manifest.outputPath,bytes)}>Download NOR</button>
        <button className="button" onClick={()=>onDownload(manifest.outputPath+'.patch.json',JSON.stringify(manifest,null,2),'application/json')}>Patch manifest</button>
      </div>
    </div>
  </div>;
}

export function NorEditorWorkspace(props:Props){
  const {report,comparison,edits,exported,busy,dragging,identityDrafts,invalidIdentity,identityIncomplete,onIdentityChange,restorePreview,onPreviewIdentity,onApplyIdentity,onCancelIdentity,onDragChange,onDrop,onOpen,onCompare,onTab,onViewErrors,onSetEdition,onSetModelSku,onCopy,onRevert,onPrepareExport,onDownload}=props;
  const handleDrop=(event:DragEvent<HTMLDivElement>)=>{event.preventDefault();onDragChange(false);const file=event.dataTransfer.files[0];if(file&&!busy)onDrop(file);};
  return <div className="nor-studio-grid">
    <div className="nor-studio-column">
      <section className="card nor-source-card">
        <h2>Dump</h2>
        {!report?<div className={`nor-drop ${dragging?'dragging':''}`} onDragOver={event=>{event.preventDefault();onDragChange(true);}} onDragLeave={()=>onDragChange(false)} onDrop={handleDrop}>
          <ArrowUpFromLine size={24} aria-hidden="true"/>
          <strong>Drop a 2 MiB NOR dump here</strong>
          <span>or click to browse</span>
          <label className="nor-drop-input"><span className="sr-only">Choose NOR file</span><input type="file" disabled={busy} accept=".bin,.rom,.dump,application/octet-stream" onChange={onOpen}/></label>
        </div>:<div className="nor-file-bar">
          <div className="nor-file-symbol"><FileDiff size={19}/></div>
          <div className="nor-file-meta"><strong>{report.SourceName}</strong><span>{size(report.SourceLength)} · SHA-256 {report.NormalizedSha256.slice(0,16)}…</span></div>
          <label className="button file-button">Compare…<input type="file" accept=".bin,.rom,.dump,application/octet-stream" onChange={onCompare}/></label>
          <label className="button file-button">Open another<input type="file" disabled={busy} accept=".bin,.rom,.dump,application/octet-stream" onChange={onOpen}/></label>
        </div>}
        {!report&&<div className="nor-local-note"><LockKeyhole size={14}/> Files stay in this browser.</div>}
      </section>

      {report&&<>
        <section className="card nor-info-card">
          <h2>Console information {report.Console.family&&<span className="badge neutral">{report.Console.family}</span>}</h2>
          <ConsoleDetails report={report} onCopy={onCopy}/>
          <button className="nor-inline-link" onClick={()=>onTab('Identity')}>Open full identity details →</button>
        </section>
        {comparison&&<section className="card nor-compare-card"><h2>Comparison</h2><p className="nor-sub">{comparison.DifferingByteCount.toLocaleString()} differing bytes in the selected image.</p><button className="button" onClick={()=>onTab('Compare')}>View field and byte differences</button></section>}
      </>}
    </div>

    <div className="nor-studio-column">
      {!report?<section className="card nor-capabilities-card"><h2>What you can do here</h2><ul className="nor-check-list">
        <li><span>✓</span><div>Inspect identity, firmware slots and stored video preference<small>With source offsets and evidence labels</small></div></li>
        <li><span>✓</span><div>Check known checksums and damage indicators<small>Review the full integrity report before repair</small></div></li>
        <li><span>✓</span><div>Compare two NOR images<small>See field differences and changed byte runs</small></div></li>
        <li><span>✓</span><div>Save a verified patched copy<small>Edit console identity or set the edition on supported original PS5 dumps</small></div></li>
      </ul></section>:<>
        <section className="card nor-edit-card">
          <h2>Edit</h2>
          <div className="nor-readonly-fields">
            <EditionControls key={report.SourceName} identity={report.Console} busy={busy} onSetEdition={onSetEdition}/>
            <CfiModelPicker identity={report.Console} busy={busy} onChange={onSetModelSku}/>
            <label>Product serial number<input readOnly value={report.IdentityFields.find(field=>field.Name==='productSerialNumber')?.DisplayValue??'Unknown'} onClick={()=>onTab('Identity')}/></label>
          </div>
          <div className="nor-restore-identity">
            <h3>Restore identity from original dump</h3>
            <p>Choose this console’s original dump to review the identity fields and LAN MAC checksum bytes before restoring them to a donor NOR.</p>
            <label className="button file-button">Choose original dump…
              <input aria-label="Choose original dump" type="file" disabled={busy} accept=".bin,.rom,.dump,application/octet-stream" onChange={onPreviewIdentity}/>
            </label>
            {restorePreview&&<RestoreIdentityReview key={restorePreview.sourceSha256+restorePreview.targetSha256} preview={restorePreview}
              stale={restorePreview.targetSha256!==report.NormalizedSha256} busy={busy} identityIncomplete={identityIncomplete}
              onApply={onApplyIdentity} onCancel={onCancelIdentity}/>}
          </div>
          <details className="nor-advanced"><summary>Advanced: identity, MACs and hardware conversions</summary>
            <div className="nor-advanced-body">
              {(Object.keys(identityEditFields) as IdentityEditField[]).map(field=>{
                const stored=report.IdentityFields.find(item=>item.Name===field)?.DisplayValue;
                const invalid=invalidIdentity.includes(field);
                return <label key={field}>
                  <span id={`identity-label-${field}`}>{identityEditFields[field].label}</span>
                  <input value={identityDrafts[field]??stored??''} placeholder={stored??'Unknown'} readOnly={busy}
                    aria-labelledby={`identity-label-${field}`} aria-invalid={invalid||undefined}
                    aria-describedby={invalid?`identity-error-${field}`:field==='wlanMacAddress'?'wifi-address-help':undefined}
                    autoComplete="off" spellCheck={false} onChange={event=>onIdentityChange(field,event.target.value)}/>
                  {invalid&&<small className="nor-identity-error" id={`identity-error-${field}`}>
                    {field==='pdcsBoardIdRaw'?'Enter 16 letters or digits for the motherboard serial.':field==='wlanMacAddress'?'Enter a nonzero six-byte unicast MAC address.':'Enter a six-byte MAC address.'}
                  </small>}
                  {field==='wlanMacAddress'&&<small id="wifi-address-help">Sets Bluetooth addresses to Wi-Fi + 1 and Wi-Fi + 2.</small>}
                </label>;
              })}
              <button className="nor-inline-link" onClick={()=>onTab('Conversions')}>Open hardware conversion workspaces →</button>
            </div>
          </details>
          <div className="nor-edit-actions"><button className="button" disabled={(!edits.length&&!Object.keys(identityDrafts).length)||busy} onClick={onRevert}><RotateCcw size={14}/> Reset</button><span className="badge neutral">{edits.length?`${edits.length} changes`:'No changes'}</span></div>
        </section>
        {edits.length>0&&<section className="card nor-diff-card"><h2>Changes to be written</h2>
          <div className="nor-diff-list">{edits.slice(0,8).map((edit,index)=><div key={`${edit.PhysicalOffset}-${index}`}><code>{hex(edit.PhysicalOffset)}</code><span>{edit.OldHex} → {edit.NewHex}</span><small>{edit.Reason}</small></div>)}</div>
          {edits.length>8&&<button className="nor-inline-link" onClick={()=>onTab('Editor')}>Review all {edits.length} changes →</button>}
          <div className="nor-save-row"><button className="button primary" disabled={busy||identityIncomplete} onClick={onPrepareExport}>Verify Save As</button><button className="button" onClick={()=>onTab('Editor')}>Full diff</button></div>
          {exported&&<NorExportActions exported={exported} onDownload={onDownload}/>}
        </section>}
        <HealthCheck report={report} onViewChecks={()=>onTab('Integrity')} onViewErrors={onViewErrors}/>
      </>}
    </div>
  </div>;
}
