import { isSelectorStep, SocSelectorDetails } from './SocSelectorDetails';
import { UpCauseDetails } from './UpCauseDetails';
import { PowerStateDetails } from './PowerStateDetails';
import { DevicePowerDetails } from './DevicePowerDetails';
import { RecordTemperatures } from './RecordTemperatures';
import { BootDiagnostics } from './BootDiagnostics';
import { ControllerTemperature } from './ControllerTemperature';
import { FactoryReadouts } from './FactoryReadouts';
import { WorkerResponse } from './WorkerResponse';
import { ConfirmedRepairs } from './ConfirmedRepairs';
import { PcieLinks } from './PcieLinks';
import { GpCopperMap, SocCopperMap } from './GpCopperMap';
import { NandPinMap } from './NandPinMap';
import { Gddr6BankMap } from './Gddr6BankMap';
import { lookupErrorManagerCode } from '../lib/codes';
import { errlogLayout } from '../generated/error-codes.json';
import { uartRepeatedReplies, uartReplyChecksum, uartRelatedRecords, type UartErrorRecord } from '../lib/uart-error-record';
import { ResearchCodeButton } from './ResearchCodeButton';
import { recordedCode } from '../community/contract';
import UartCaseLookup from './UartCaseLookup';

interface UartSelection {
  checked: ReadonlySet<UartErrorRecord>;
  disabled: boolean;
  toggle: (record: UartErrorRecord) => void;
}

export function UartErrorList({records, onCapture, onLookup, selection}: {
  records: readonly UartErrorRecord[];
  onCapture?: (record: UartErrorRecord) => void;
  onLookup?: (code: string, sequence?: string) => void;
  selection?: UartSelection;
}) {
  const pairs = uartRelatedRecords(records);
  const repeated = uartRepeatedReplies(records);
  const {uart} = errlogLayout;
  return <div className="uart-code-list">
    {!records.length && <p>No UART records to display.</p>}
    {records.map(record => {
      const {slot, code, context, raw, verboseWarning} = record;
      const entry = lookupErrorManagerCode(code);
      const caseCode = recordedCode(code);
      return <div key={slot}>
        {selection && caseCode && <input className="uart-record-selection" type="checkbox"
          aria-label={`Select UART record ${slot}, ${caseCode}`} checked={selection.checked.has(record)}
          disabled={selection.disabled} onChange={() => selection.toggle(record)}/>}
        <ResearchCodeButton code={code} sequence={context?.sequenceHex} onLookup={onLookup}/>
        <span>
          <strong>{entry?.label ?? 'Meaning not established'}</strong>
          <small>Read index {slot} · {entry?.confidence ?? 'Unknown(raw)'}</small>
          {onLookup && caseCode && <UartCaseLookup key={`${caseCode}:${context?.sequenceHex ?? ''}`} code={caseCode} sequence={context?.sequenceHex}/>}
          {verboseWarning && <small role="alert">{verboseWarning} Showing the compact reply.</small>}
          {repeated.has(slot) && <small>Same {errlogLayout.recordBytes} bytes as read index {repeated.get(slot)}.
            This could be a separate record or the same slot read again after the cursor moved.</small>}
          <ConfirmedRepairs repairs={entry?.confirmedRepairs}/>
          {entry?.parameterDetails?.map(detail => <small key={detail}>{detail}</small>)}
          <BootDiagnostics code={code}/>
          <ControllerTemperature key={code} code={code}/>
          <GpCopperMap code={code}/>
          <SocCopperMap code={code}/>
          <PcieLinks key={'pcie-'+code} code={code}/>
          <NandPinMap code={code}/>
          {pairs.has(slot) && <small>{pairs.get(slot)}</small>}
          {context?.thermalNote && <small>{context.thermalNote}</small>}
          {entry?.memoryBanks && <Gddr6BankMap banks={entry.memoryBanks}/>}
          {context ? <>
            <small>Recorded context · {context.rtc?.toISOString() ?? 'Time unavailable'}</small>
            <small>{context.osState} · {context.systemState}</small>
            {context.powerCallbackNote && <small>{context.powerCallbackNote}</small>}
            {context.fatalTransitionNote && <small>{context.fatalTransitionNote}</small>}
            <small>Last sequence {context.sequenceHex} · {context.psqStep}</small>
            {context.sequenceNote && <small>{context.sequenceNote}</small>}
            {isSelectorStep(context.sequenceHex) && <SocSelectorDetails/>}
            <small>SoC {context.socTemperature} · Environment {context.externalTemperature}</small>
          </> : <small>Complete record context unavailable</small>}
          {context && <PowerStateDetails raw={context.powerRaw}/>}
          {context?.wakeCauseNote && <small>{context.wakeCauseNote}</small>}
          {context && <UpCauseDetails raw={context.causeRaw} flags={context.upCauses}/>}
          {context && <DevicePowerDetails raw={context.deviceRaw} flags={context.devicePower}/>}
          {context && <RecordTemperatures soc={context.socRaw} env={context.envRaw}/>}
          <FactoryReadouts code={code}/>
          <WorkerResponse code={code} profiles={entry?.workerPolicies}/>
          {onCapture && <button type="button" className="button" onClick={() => onCapture(record)}>Review reply in Research</button>}
          <details>
            <summary>Raw reply and evidence</summary>
            <small className="uart-raw-reply">{raw}</small>
            <small>{uartReplyChecksum(raw).message}</small>
            <small>Service UART {uart.channel} · {uart.boards.join(' and ')} schematics show {uart.component} {uart.txBall} on {uart.tx}. This is the reply path, independent of the fault source.</small>
            {entry?.hardwareDetails?.map(detail => <small key={detail}>{detail}</small>)}
            {entry?.uartEvidence && <small>{entry.uartEvidence}</small>}
            {entry?.recordCheck && <small>Record check · {entry.recordCheck}</small>}
            {entry && <small>{entry.evidence}</small>}
            {entry?.limitations?.map(limit => <small key={limit}>{limit}</small>)}
          </details>
        </span>
      </div>;
    })}
  </div>;
}
