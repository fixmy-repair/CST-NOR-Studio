import { isSelectorStep, SocSelectorDetails } from './SocSelectorDetails';
import { PmicSettings } from './PmicSettings';
import { SonicsWaitDetails } from './SonicsWaitDetails';
import { FcHistoryDetails } from './FcHistoryDetails';
import type { FcHistory } from '../lib/fc-history';
import { PsqContextDetails, PsqHistoryDetails } from './PsqHistoryDetails';
import { sameRecordContext } from '../lib/startup-pairs';
import { relatedRecordNotes } from '../lib/related-records';
import { UpCauseDetails } from './UpCauseDetails';
import { PowerStateDetails } from './PowerStateDetails';
import { DevicePowerDetails } from './DevicePowerDetails';
import { RecordTemperatures } from './RecordTemperatures';
import { errlogLayout, local3Profiles } from '../generated/error-codes.json';
import { compareUartReply, compareUartSequence, uartLogMarker, uartReplyChecksum } from '../lib/uart-error-record';
import { BootDiagnostics } from './BootDiagnostics';
import { ControllerTemperature } from './ControllerTemperature';
import { FactoryReadouts } from './FactoryReadouts';
import { WorkerResponse } from './WorkerResponse';
import { ConfirmedRepairs } from './ConfirmedRepairs';
import { PcieLinks } from './PcieLinks';
import { GpCopperMap, SocCopperMap } from './GpCopperMap';
import { NandPinMap } from './NandPinMap';
import { Gddr6BankMap } from './Gddr6BankMap';
import { useMemo, useState, type Ref } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CircleAlert } from 'lucide-react';
import { defaultErrorManagerSort, errorManagerColumns, errorManagerTableRow, orderErrorManagerRows, type ErrorManagerColumn, type ErrorManagerSort, type ErrorManagerTableRow } from '../lib/error-manager-table';
import { ResearchCodeButton } from './ResearchCodeButton';
import type { ErrorRecord, NorReport } from '../lib/nor';
import type { RingComparison } from '../lib/error-manager-rings';

export type ErrorManagerBank = 'Primary/A' | 'Alternate/B';

const hex = (value: number, width: number) => '0x' + value.toString(16).padStart(width, '0').toUpperCase();

type BoardIdentity = Pick<NorReport['Identity'], 'BoardIdHex' | 'ChecksumValid'>;

function local3Projection(code: number, identity?: BoardIdentity) {
  const {critical, alert, offsets, testedInputs, versions} = local3Profiles;
  const isAlert = code === Number('0x' + alert);
  if (!isAlert && code !== Number('0x' + critical)) return;
  if (!identity?.ChecksumValid || !/^[0-9a-f]{16}$/i.test(identity.BoardIdHex)) return;
  const key = offsets.map(i => identity.BoardIdHex.slice(2*i,2*i+2)).join('').toUpperCase();
  if (!testedInputs.includes(key)) return;
  const scope = isAlert ? 'EMC 1.28.1' : `all ${versions} reviewed EMC versions`;
  return `Board ID projection · Initial Local 3 input is ADC channel 1 in ${scope}. The active input at log time is unknown.`;
}

function RailProfileDetails({profile}: {profile: ErrorRecord['RailProfile']}) {
  if (!profile) return null;
  return <details className="worker-response">
    <summary>Current NOR settings · {profile.memory ? 'Memory controls' : 'PCIe redriver'}</summary>
    <small>Predicted steps for each EMC version if reads succeed. Historical settings, fitted parts and physical bus are unknown.</small>
    <small>HWCTRL A0–A5 · {profile.gates} · Checksum valid</small>
    <small>Outside that checksum · {profile.memory ? '24A0–24A5' : '24A6–24AB'} · {profile.data}</small>
    {profile.memory ? <small>Boot flag unknown. AD5272 uses a word and MAX5395 uses its high byte. FFFF selects the default.</small>
      : <small>Register order · {profile.registers} · Only six FF bytes select the default.</small>}
    <small>Addresses are 7-bit. Values are hexadecimal. EMC 1.2.3 and 1.6.0 have no separate open steps.</small>
    {profile.rows.map(row=><div key={row.versions[0]}>
      <strong>EMC {row.versions.join(', ')}</strong>
      {row.states.map(state=><small key={state}>{state}</small>)}
    </div>)}
    {!!profile.comparisons.length && <>
      <strong>Possible history keys against current settings</strong>
      {profile.comparisons.map(s=><small key={s}>{s}</small>)}
      <small>A key can accompany an older buffered status. This comparison cannot rule out a writer.</small>
    </>}
  </details>;
}

function I2cHistoryDetails({entries}: {entries: ErrorRecord['I2cHistoryCandidates']}) {
  if (!entries?.length) return null;
  const selected = entries.some(h => h.Copies.some(c => c.Selected));
  return <details className="worker-response">
    <summary>{entries.length === 1 ? 'Possible I²C history · '+hex(entries[0].Status,8)
      : entries.length+' possible I²C histories'}{!selected && ' · Other copy only'}</summary>
    <small>Code, RTC and Last Seq agree. Separate samples can coincide across events. Same boot unverified.</small>
    {entries.map(h => <div key={h.Copies[0].PhysicalOffset}>
      <strong>{h.Event ? 'Direct lookup miss' : 'Buffered zero'} · Raw status {hex(h.Status,8)}</strong>
      <small>Lookup key {hex(h.Key,8)} · Format {h.Format}</small>
      {h.Copies.map(c => <small key={c.PhysicalOffset}>
        {c.Selected ? 'Selected sector' : 'Other sector'} · Slot {c.Slot} · NOR {hex(c.PhysicalOffset,6)}
      </small>)}
      {h.Notes.map(note => <small key={note}>{note}</small>)}
      <small>Stored bytes · <code style={{overflowWrap:'anywhere'}}>{h.RawHex}</code></small>
    </div>)}
  </details>;
}

type NorRecordLookup = (code: string, sequence: string | undefined, record: ErrorRecord) => void;

function ErrorManagerRow({row, matched, pair, identity, onCapture, onLookup}: {
  row: ErrorManagerTableRow; matched: boolean; pair?: string; identity?: BoardIdentity;
  onCapture?: (record: ErrorRecord) => void; onLookup?: NorRecordLookup;
}) {
  const {record, code, entry, context} = row;
  const iso = context.rtc?.toISOString();
  const projection = local3Projection(record.ErrorEventCode, identity);
  return <tr className={matched ? 'uart-record-match' : undefined}>
    <td>{record.Index.toString().padStart(2, '0')}{matched && <small>Match</small>}</td>
    <td className="error-manager-date" title={hex(record.RtcCounterRaw, 8)}>
      {iso ? <time dateTime={iso}>{iso.slice(0, 10)}<br/>{iso.slice(11, 19)} UTC</time> : 'Unavailable'}
    </td>
    <td><ResearchCodeButton code={code} sequence={hex(record.PowerSequenceStepIdRaw, 4)}
      onLookup={onLookup && ((code, step) => onLookup(code, step, record))}/></td>
    <td className="error-code-description">
      <strong>{entry?.label ?? 'Meaning not established'}</strong>
      <small>{entry?.confidence ?? 'Unknown(raw)'}{entry?.mask && ' · Family match'}</small>
      {onCapture && <button className="button" type="button" aria-label={`Review NOR slot ${record.Index} in Research`}
        onClick={() => onCapture(record)}>Review in Research</button>}
      <ConfirmedRepairs repairs={entry?.confirmedRepairs}/>
      <I2cHistoryDetails entries={record.I2cHistoryCandidates}/>
      <RailProfileDetails profile={record.RailProfile}/>
      <PsqHistoryDetails histories={record.PsqHistoryCandidates}/>
      <PsqContextDetails record={record}/>
      {isSelectorStep(hex(record.PowerSequenceStepIdRaw, 4).slice(2)) && <SocSelectorDetails/>}
      {entry?.parameterDetails?.map(detail => <small key={detail}>{detail}</small>)}
      {projection && <small>{projection}</small>}
      <BootDiagnostics code={code}/>
      <ControllerTemperature key={code} code={code}/>
      <GpCopperMap code={code}/>
      <SocCopperMap code={code}/>
      <PcieLinks key={'pcie-'+code} code={code}/>
      <NandPinMap code={code}/>
      {pair && <small>{pair}</small>}
      {context.thermalNote && <small>{context.thermalNote}</small>}
      {entry?.memoryBanks && <Gddr6BankMap banks={entry.memoryBanks}/>}
      <DevicePowerDetails raw={record.DevicePowerMgmtBitmap} flags={context.devicePower}/>
      <RecordTemperatures soc={record.SocTemperatureRaw} env={record.ExternalTemperatureRaw}/>
      <FactoryReadouts code={code}/>
      <WorkerResponse code={code} profiles={entry?.workerPolicies}/>
      {entry?.hardwareDetails?.map(detail => <small key={detail}>{detail}</small>)}
      {!!entry?.firmwareObjects?.length && <small>EMC 1.26.0 class objects: {entry.firmwareObjects.join(', ')}</small>}
      {entry?.uartEvidence && <small>{entry.uartEvidence}</small>}
      {entry?.recordCheck && <small>Record check · {entry.recordCheck}</small>}
      {entry && entry.evidence !== entry.label && <small>{entry.evidence}</small>}
      {entry?.limitations?.map(limit => <small key={limit}>Limit: {limit}</small>)}
    </td>
    <td className="error-manager-context" title={hex(record.PowerStateSnapshot, 8)}>
      <div>OS: {context.osState}</div>
      <div>System: {context.systemState}</div>
      {context.powerCallbackNote && <small>{context.powerCallbackNote}</small>}
      {context.fatalTransitionNote && <small>{context.fatalTransitionNote}</small>}
      <PowerStateDetails raw={record.PowerStateSnapshot}/>
    </td>
    <td className="error-manager-context">
      {context.wakeCauseNote && <small>{context.wakeCauseNote}</small>}
      <UpCauseDetails raw={record.PowerUpCauseSnapshot} flags={context.upCauses}/>
    </td>
    <td className="error-manager-context" title={hex(record.PowerSequenceStepIdRaw, 4)}>
      {context.psqStep}
      {context.sequenceNote && <div><small>{context.sequenceNote}</small></div>}
    </td>
    <td className="error-manager-context" title={hex(record.DevicePowerMgmtBitmap, 4)}>
      {context.devicePower.length ? context.devicePower.map(label => <div key={label}>{label}</div>) : 'None flagged'}
    </td>
    <td className="error-manager-temperature" title={hex(record.SocTemperatureRaw, 4)}>{context.socTemperature}</td>
    <td className="error-manager-temperature" title={hex(record.ExternalTemperatureRaw, 4)}>{context.externalTemperature}</td>
  </tr>;
}

export function ReplyMatchSummary({bank,match,reply}: {
  reply?: string;
  bank: ErrorManagerBank;
  match: ReturnType<typeof compareUartReply>;
}) {
  const check = reply ? uartReplyChecksum(reply) : null;
  if (check?.valid === false) return <span>{check.message} Comparison skipped.</span>;
  const marker = reply && uartLogMarker(reply);
  if (marker) return <span>
    <strong>FFFFFFFF · Log boundary</strong>{' '}
    {marker === 'all-ff' ? 'All 24 reply bytes are FF. The slot trailer is absent from this reply.' :
      'Context bytes remain. The startup scan stops at the first FFFFFFFF code even when the rest of the slot contains data.'}
    {' '}This marker is excluded from record matching. {check?.message}
  </span>;
  if (!match) return <span>Paste one complete OK reply with a code and all seven context fields.</span>;
  const {slots,sameCodeCount} = match;
  const different = sameCodeCount - slots.length;
  return <span>
    <strong>{bank} · {match.code}</strong>{' · '}
    {slots.length === 0 ? 'No full match.' : slots.length === 1 ? 'Matching slot ' + slots[0] + '.' :
      'Multiple matching slots ' + slots.join(', ') + '. The reply cannot distinguish them.'}
    {check && ' ' + check.message}
    {different > 0 && ' Same code with different context in ' + different + (different === 1 ? ' slot.' : ' slots.')}
  </span>;
}

function ReplySequenceSummary({bank, sequence}: {
  bank: ErrorManagerBank;
  sequence: ReturnType<typeof compareUartSequence>;
}) {
  const {error, starts, slots, length} = sequence;
  if (error) return <span>{error}</span>;
  return <span>
    <strong>{bank} · {length} replies</strong>{' · '}
    {!starts.length ? 'No consecutive match. Check the copy, skipped reads and possible cursor movement.' :
      starts.length === 1 ? 'If the cursor stayed fixed, the slots in read order are ' + slots.join(' → ') + '.' :
      'If the cursor stayed fixed, possible starting slots are ' + starts.join(', ') + '.'}
  </span>;
}

function DetectCounters({comparison}: {comparison: RingComparison}) {
  const {counters,selected,other} = comparison;
  if (!counters) return null;
  const show = (value: number) => value === 0xffffffff ? 'FFFFFFFF (unconfirmed)' : String(value);
  return <>
    <p><strong>Detect Error counters</strong> · SoC ON, EAP ON and total</p>
    {[selected,other].map(bank => {
      const {soc,eap,total} = counters[bank];
      return <p key={bank}>{bank} · SoC {show(soc)} · EAP {show(eap)} · total {show(total)}</p>;
    })}
    <p>Event 0C updates these counters separately. An update can fail silently.
      Counts can differ even when the logs match. They cannot identify a specific error or confirm shutdown.</p>
  </>;
}

type RingRecords = Partial<Pick<NorReport,'ErrorManagerPrimaryRecords'|'ErrorManagerAlternateRecords'>>;

function DisplacedRecord({comparison, copies}: {comparison: RingComparison; copies?: RingRecords}) {
  const {other, selected, fit} = comparison;
  if (fit?.cleared === undefined || !copies) return null;
  const records = (bank: ErrorManagerBank) => bank === 'Primary/A'
    ? copies.ErrorManagerPrimaryRecords : copies.ErrorManagerAlternateRecords;
  const before = records(other), after = records(selected);
  if (!before || !after) return null;
  const displaced = before.find(r => r.Index === fit.cleared);
  if (!displaced) return null;
  const peers = after.filter(r => r.ErrorEventCode === displaced.ErrorEventCode);
  const same = peers.some(r => sameRecordContext(r, displaced));
  const next = (displaced.Index + 1) % errlogLayout.uart.capacity;
  const neighbor = displaced.ErrorEventCode === errlogLayout.recordSave.shutdown.codes[1] &&
    before.some(r => r.Index === next && r.ErrorEventCode === errlogLayout.recordSave.shutdown.codes[2])
    ? relatedRecordNotes(before,'nor').get(next) : undefined;
  return <>
    <p>{other} slot {displaced.Index} · <code>{hex(displaced.ErrorEventCode,8)}</code> · RTC {hex(displaced.RtcCounterRaw,8)} · Last Seq {hex(displaced.PowerSequenceStepIdRaw,4)}<br/>
      {same ? 'The same code and context also appear in '+selected+'.'
        : peers.length ? 'The code also appears in '+selected+' with different context. No complete 24-byte match remains.'
        : 'This code is absent from '+selected+'.'}</p>
    {neighbor && <p>{other} slot {next} · {neighbor}</p>}
  </>;
}

function RingSummary({comparison, copies}: {comparison: RingComparison; copies?: RingRecords}) {
  const {selected, other, changedSlots, fit, reverseFit} = comparison;
  const writes = (slots: number[]) => slots.length === 1 ? 'slot '+slots[0]
    : slots.length <= 6 ? 'slots '+slots.join(' → ')
    : slots.length+' records starting at slot '+slots[0];
  const {recordSave} = errlogLayout;
  return <details className="uart-match">
    <summary>Compare saved histories · {changedSlots.length
      ? `${changedSlots.length} differing slot${changedSlots.length === 1 ? '' : 's'}`
      : 'Matching rings'}</summary>
    <p>The selector points to <strong>{selected}</strong>. The comparison covers all {recordSave.ringBytes} bytes
      per ring, including empty slots and padding.</p>
    {changedSlots.length > 0 && <p>Differing physical slots · {changedSlots.join(', ')}</p>}
    {fit ? <>
      <p>Starting with {other}, writing {writes(fit.appended)} and
        clearing the following slot reproduces {selected}. This is one possible sequence. It cannot establish the boot or save time.</p>
      {fit.cleared !== undefined && <p>Check <strong>{other} slot {fit.cleared}</strong> for the record
        that the next-slot clear would remove.</p>}
      <DisplacedRecord comparison={comparison} copies={copies}/>
    </> : !reverseFit && changedSlots.length > 0 && <p>A single pass from either copy’s first marker did not explain the differences.
      Check both copies before drawing conclusions about the record order.</p>}
    {reverseFit && <>
      <p><strong>{fit ? 'Both directions fit.' : 'The unselected copy fits a later write.'}</strong> Starting with {selected},
        writing {writes(reverseFit.appended)} and clearing the following slot reproduces {other}.
        The selector alone cannot tell which history is newer.</p>
      {!fit && reverseFit.cleared !== undefined && <DisplacedRecord copies={copies}
        comparison={{...comparison,selected:other,other:selected,fit:reverseFit}}/>}
    </>}
    {comparison.changedDisplayBytes !== undefined && <p>
      <strong>{errlogLayout.recordLoad.display.command} partition {errlogLayout.recordLoad.display.partition}</strong>
      {' · '}{comparison.changedDisplayBytes === 0
        ? 'The display bytes match across banks.'
        : `${comparison.changedDisplayBytes} display byte${comparison.changedDisplayBytes===1?'':'s'} differ${comparison.changedDisplayBytes===1?'s':''} across banks.`}
      {' '}These {errlogLayout.recordLoad.display.length} bytes end before the first error record.
    </p>}
    <DetectCounters comparison={comparison}/>
    <p>In offline tests across {recordSave.images} firmware images, an early save failure left a new record readable in RAM.
      Reloading restored the previous history. A later successful save before reload could preserve both records.</p>
    <p>In replay across {recordSave.images} retained EMC images from {recordSave.lateUnlock.versions[0]} through {recordSave.lateUnlock.versions.at(-1)}, an error after the selector changed still selected the new record on reload.
      A failed save status alone does not prove which copy was selected.</p>
    {changedSlots.length > 0 && <p>In {recordSave.retry.skipToB.length} reviewed EMC versions from {recordSave.retry.skipToB[0]} through {recordSave.retry.skipToB.at(-1)},
      two simulated lock failures left new records in B while A stayed selected. The reverse switch retried.
      This comparison cannot confirm a save failure.</p>}
  </details>;
}

export function ErrorManagerPanel({bank, onBankChange, headingRef, records, savedCommands, identity, comparison, scanConfig, onCapture, onLookup}: {
  scanConfig?: Pick<NorReport, 'Fields' | 'Checksums'> & Partial<Pick<NorReport, 'BankSelections'>> & RingRecords;
  comparison?: RingComparison;
  identity?: BoardIdentity;
  savedCommands?: readonly FcHistory[];
  bank: ErrorManagerBank;
  onBankChange: (bank: ErrorManagerBank) => void;
  headingRef: Ref<HTMLHeadingElement>;
  records: readonly ErrorRecord[];
  onCapture?: (record: ErrorRecord) => void;
  onLookup?: NorRecordLookup;
}) {
  const [sort, setSort] = useState<ErrorManagerSort>(defaultErrorManagerSort);
  const [reply, setReply] = useState('');
  const [onlyMatches, setOnlyMatches] = useState(false);
  const sequence = useMemo(() => /[\r\n]/.test(reply.trim()) ? compareUartSequence(reply, records) : null,
    [reply, records]);
  const match = useMemo(() => sequence ? null : compareUartReply(reply, records), [reply, records, sequence]);
  const slots = sequence?.slots ?? match?.slots ?? [];
  const pairs = useMemo(() => relatedRecordNotes(records, 'nor'), [records]);
  const rows = useMemo(() => records.map(errorManagerTableRow), [records]);
  const { recordLoad, errorList } = errlogLayout;
  const { indicator } = recordLoad;
  const selector = scanConfig?.BankSelections?.find(
    item => item.StatusPhysicalAddress === Number(recordLoad.selector)
  )?.Status;
  const isSet = selector !== undefined && (selector & (1 << recordLoad.bit)) !== 0;
  const ordered = useMemo(() => orderErrorManagerRows(rows, sort), [rows, sort]);
  const filter = onlyMatches && slots.length > 0;
  const visible = filter ? ordered.filter(row => slots.includes(row.record.Index)) : ordered;
  const sortBy = (column: ErrorManagerColumn) => {
    setSort(current => ({
      column,
      direction: current.column === column
        ? current.direction === 'ascending' ? 'descending' : 'ascending'
        : column === 'date' ? 'descending' : 'ascending',
    }));
  };
  return <section className="card">
    <div className="card-head">
      <h2 ref={headingRef} tabIndex={-1}><CircleAlert size={18}/> Error Manager records</h2>
      <select aria-label="Error Manager physical copy" value={bank}
        onChange={event => onBankChange(event.target.value as ErrorManagerBank)}>
        <option>Primary/A</option>
        <option>Alternate/B</option>
      </select>
    </div>
    {comparison && <RingSummary comparison={comparison} copies={scanConfig}/>}
    <FcHistoryDetails commands={savedCommands} records={records}/>
    {scanConfig && <SonicsWaitDetails config={scanConfig}/>}
    {scanConfig && <PmicSettings config={scanConfig}/>}
    <details className="uart-match" onToggle={event => {
      if (!event.currentTarget.open) { setOnlyMatches(false); setReply(''); }
    }}>
      <summary>Compare a UART reply with this copy</summary>
      <p>Compare all {errlogLayout.recordBytes} raw bytes. The UART read index moves with the log cursor.
        A match alone cannot establish the boot or capture time.</p>
      <p>{bank} records start at {recordLoad.ringOffsets[bank]}. On a successful startup read,
        bit {recordLoad.bit} at {recordLoad.selector} selects {recordLoad.setCopy} when set
        and {recordLoad.clearCopy} when clear.</p>
      {selector !== undefined && <p>
        Dump selector <code>{hex(selector,2)}</code> · Bank {isSet ? indicator.setBank : indicator.clearBank}
        {' '}({isSet ? recordLoad.setCopy : recordLoad.clearCopy}). The {indicator.command} partition {indicator.partition} display
        reads the label and data separately. A failed read can leave an old label or suggest a copy is missing.
      </p>}
      <p>Check both copies if the fields differ. In offline tests, a failed selector read made the loader
        read from offset zero. The indexed reply could still return OK.</p>
      <p>If you also have an ICC capture, ShellCore {errorList.host} counts complete {errorList.stride}-byte entries,
        up to {errorList.hostLimit}. The EMC list reads twice, so a new arrival can shift entries between passes.
        Compare the recorded fields before relying on matching positions.</p>
      <p>For consecutive reads, paste one OK reply per line in increasing read-index order.
        Leave out the FFFFFFFF marker.</p>
      <textarea rows={2} aria-label="Compact errlog reply" autoComplete="off" spellCheck={false}
        placeholder="OK 00000000 80892003 …" value={reply}
        onChange={event => { setReply(event.target.value); setOnlyMatches(false); }}/>
      <div role="status">{sequence ? <ReplySequenceSummary bank={bank} sequence={sequence}/> :
        reply.trim() && <ReplyMatchSummary bank={bank} match={match} reply={reply}/>}</div>
      {slots.length > 0 && <label><input type="checkbox" checked={filter}
        onChange={event => setOnlyMatches(event.target.checked)}/> Show matches only</label>}
    </details>
    <div className="table-wrap">
      <table className="error-manager-table">
        <thead><tr>
          {(Object.keys(errorManagerColumns) as ErrorManagerColumn[]).map(column => {
            const definition = errorManagerColumns[column];
            const direction = sort.column === column ? sort.direction : undefined;
            const Icon = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
            return <th key={column} scope="col" aria-sort={direction} title={'title' in definition ? definition.title : undefined}>
              <button type="button" className="error-manager-sort" onClick={() => sortBy(column)}>
                {definition.label}<Icon size={13} aria-hidden="true"/>
              </button>
            </th>;
          })}
        </tr></thead>
        <tbody>
          {!ordered.length && <tr><td colSpan={Object.keys(errorManagerColumns).length}>No stored errors in {bank}.</td></tr>}
          {visible.map(row => <ErrorManagerRow key={row.record.Index} row={row} identity={identity} pair={pairs.get(row.record.Index)}
            matched={slots.includes(row.record.Index)} onCapture={onCapture} onLookup={onLookup}/>)}
        </tbody>
      </table>
    </div>
  </section>;
}
