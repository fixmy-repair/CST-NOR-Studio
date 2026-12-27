import { EnvironmentCircuit, environmentBoardIndex } from './EnvironmentCircuit';
import { BootDiagnostics } from './BootDiagnostics';
import { ControllerTemperature } from './ControllerTemperature';
import { FactoryReadouts } from './FactoryReadouts';
import { WorkerResponse } from './WorkerResponse';
import { ConfirmedRepairs } from './ConfirmedRepairs';
import { PcieLinks } from './PcieLinks';
import { GpCopperMap, SocCopperMap } from './GpCopperMap';
import { NandPinMap } from './NandPinMap';
import { StandaloneInspection } from './Gddr6Report';
import { Gddr6BankMap } from './Gddr6BankMap';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { CODE_DB_VERSION, EMC_ACCESS_CLASSES, EMC_FAMILY_COUNT, ERROR_CODE_COUNT } from '../lib/codes';
import { errlogLayout, gddr6Report } from '../generated/error-codes.json';
import { searchErrorCodes } from '../lib/code-search';
import { parseHdmiSlog } from '../lib/hdmi-slog';
import { HdmiSavedPage,HdmiSnapshot } from './HdmiSavedPage';
import { parseI2cHistory } from '../lib/i2c-history';
import { parseI2cTrace, parseI2cBufferFull } from '../lib/i2c-trace';
import { I2cTracePage } from './I2cTracePage';
import { parseHdmiDiagnostic } from '../lib/hdmi-diagnostic';
import { IccCapture } from './IccCapture';
import { parseDiagRow } from '../lib/diag-row';
import { parseErrlogPrint, parseIndexedDiagnostic, parseStorageDiagnostic } from '../lib/uart-error-record';
import { parseUsbDiagnostic } from '../lib/usb-diagnostic';
import { researchErrorCode } from './ResearchCodeButton';

const pageSize = 25;
const collectionCodes = new Set([errlogLayout.diag.collectionResult,...errlogLayout.diag.commands]);

export default function ErrorCodesPanel({query, onSearch, onResearch}: {
  query: string; onSearch: (query: string) => void; onResearch?: (code: string) => void;
}) {
  const [page, setPage] = useState(0);
  const storageDetail = query.includes('[UCMD]');
  const printed = parseErrlogPrint(query);
  const primary = printed ?? parseStorageDiagnostic(query) ?? parseDiagRow(query) ?? parseI2cBufferFull(query) ?? parseI2cHistory(query) ?? parseHdmiSlog(query) ?? parseI2cTrace(query) ?? parseHdmiDiagnostic(query) ?? parseUsbDiagnostic(query);
  const indexed = primary ? null : parseIndexedDiagnostic(query);
  const diagnostic = primary ?? indexed;
  const hardware = diagnostic?.ok && 'hardware' in diagnostic ? diagnostic.hardware : null;
  const access = hardware?.prefix ? EMC_ACCESS_CLASSES.find(row => row.code.startsWith(hardware.prefix)) : null;
  const search = diagnostic ? (diagnostic.ok ? diagnostic.code : null) : query;
  const hostInRecord = !!diagnostic && !!search && collectionCodes.has(search);
  const researchCode = hostInRecord ? null : researchErrorCode(search);
  const inRecord = !!diagnostic;
  const snapshot = printed?.ok ? printed.emcContext : indexed?.ok ? indexed.emcContext : null;
  const matches = useMemo(() => {
    if (search === null || hostInRecord) return [];
    const results = searchErrorCodes(search);
    return inRecord ? results.filter(row => row.scope !== 'Motherboard diagnostics' && row.scope !== 'Console diagnostics') : results;
  }, [search,hostInRecord,inRecord]);
  const boardIndex = diagnostic ? -1 : environmentBoardIndex(query);
  const start = page * pageSize;
  const rows = matches.slice(start, start + pageSize);

  return <div className="reference-grid">
    <section className="card">
      <div className="card-head">
        <h2>Error code database</h2>
        <span className="badge neutral" style={{whiteSpace:'normal',borderRadius:10}}>{ERROR_CODE_COUNT.toLocaleString()} codes · {EMC_FAMILY_COUNT} EMC families · {EMC_ACCESS_CLASSES.length} additional access classes</span>
      </div>
      <IccCapture onLookup={code=>{ setPage(0); onSearch(code); }}/>
      <div className="search-box">
        <Search size={16}/>
        <textarea aria-label="Search error codes" placeholder="Code, UART row, [ErrLog] block or Sony Diag row" value={query}
          spellCheck={false} rows={storageDetail ? 4 : Math.min(10,query.split('\n').length)} wrap={storageDetail ? 'soft' : 'off'}
          onChange={event => { setPage(0); onSearch(event.target.value); }}/>
      </div>
      {diagnostic && <p role="status">{diagnostic.message}</p>}
      {researchCode && onResearch && <button className="button" type="button" onClick={() => onResearch(researchCode)}>Find related research</button>}
      {snapshot && <div className="evidence-entry">
        <strong>{snapshot.systemState} · {snapshot.psqStep}</strong>
        {snapshot.sequenceNote && <small>{snapshot.sequenceNote}</small>}
        {snapshot.powerCallbackNote && <small>{snapshot.powerCallbackNote}</small>}
        {snapshot.fatalTransitionNote && <small>{snapshot.fatalTransitionNote}</small>}
        {snapshot.wakeCauseNote && <small>{snapshot.wakeCauseNote}</small>}
        {snapshot.thermalNote && <small>{snapshot.thermalNote}</small>}
      </div>}
      {printed?.ok && <small>{printed.printSource}</small>}
      {hostInRecord && <p>No verified EMC meaning for {search}. The Sony log collection definition applies only to host diagnostics.</p>}
      {inRecord && search && !hostInRecord && !matches.length && <p>No verified EMC meaning for {search}.</p>}
      {hardware && <div className="evidence-entry">
        <code>{hardware.label}</code>
        <strong>{hardware.title}</strong>
        {hardware.notes.map(note=><small key={note}>{note}</small>)}
        <small>{hardware.source}</small>
      </div>}
      {boardIndex>=0 && <EnvironmentCircuit key={boardIndex} initialBoard={boardIndex}/>}
      {(!diagnostic || rows.length > 0) && <div className="code-table">
        {rows.length ? rows.map(entry => <div key={`${entry.code}/${entry.mask ?? 'exact'}`}>
          <code>{entry.code}{entry.mask && <small>Mask {entry.mask}</small>}</code>
          <span>
            <strong>{entry.label}</strong>
            {entry.confirmedRepairs?.map(repair => <small key={repair.photo}>Confirmed repair · {repair.board} · {repair.fault}</small>)}
            <small>{[entry.publicCode, entry.scope, entry.confidence].filter(Boolean).join(' · ')}</small>
          </span>
        </div>) : !diagnostic && boardIndex<0 && <p>No matching error codes.</p>}
      </div>}
      {matches.length > pageSize && <nav className="button-row code-pagination" aria-label="Error code pages">
        <button className="button" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="muted" aria-live="polite">{start + 1}–{Math.min(start + pageSize, matches.length)} of {matches.length.toLocaleString()}</span>
        <button className="button" type="button" disabled={start + pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </section>
    <div className="reference-column">
      <section className="card"><h2>Catalog version</h2><p>{CODE_DB_VERSION}</p></section>
      {access && <section className="card">
        <h2>Hardware candidates</h2>
        <div className="evidence-entry">
          <strong>{access.label}</strong>
          {access.hardwareDetails?.map(detail=><small key={detail}>{detail}</small>)}
          {access.limitations?.map(limit=><small key={limit}>{limit}</small>)}
          <small>{access.source}</small>
        </div>
      </section>}
      {rows.length > 0 && <section className="card">
        <h2>Evidence and sources</h2>
        {rows.map(entry => <div className="evidence-entry" key={`${entry.code}/${entry.mask ?? 'exact'}`}>
          <code>{entry.code}</code>
          <strong>{entry.label}</strong>
          <ConfirmedRepairs repairs={entry.confirmedRepairs}/>
          {entry.parameterDetails?.map(detail => <small key={detail}>{detail}</small>)}
          <BootDiagnostics code={entry.code}/>
          <ControllerTemperature key={entry.code} code={entry.code}/>
          {entry.code==='808D0002' && <EnvironmentCircuit/>}
          <GpCopperMap code={entry.code}/>
          <SocCopperMap code={entry.code}/>
          <PcieLinks key={'pcie-'+entry.code} code={entry.code}/>
          {entry.code === gddr6Report.code && entry.scope === 'Console diagnostics' && <StandaloneInspection/>}
          <NandPinMap code={entry.code}/>
          {entry.code==='808E8110' && <><I2cTracePage/><HdmiSavedPage/><HdmiSnapshot/></>}
          {entry?.memoryBanks && <Gddr6BankMap banks={entry.memoryBanks}/>}
          <FactoryReadouts code={entry.code}/>
          <WorkerResponse code={entry.code} profiles={entry?.workerPolicies}/>
          {entry.hardwareDetails?.map(detail => <small key={detail}>{detail}</small>)}
          {!!entry.firmwareObjects?.length && <small>EMC 1.26.0 class objects: {entry.firmwareObjects.join(', ')}</small>}
          {entry?.uartEvidence && <small>{entry.uartEvidence}</small>}
          {entry?.recordCheck && <small>Record check · {entry.recordCheck}</small>}
          {entry.evidence !== entry.label && <small>{entry.evidence}</small>}
          <small>{entry.source}</small>
          {entry.limitations?.map(limit => <small key={limit}>Limit: {limit}</small>)}
        </div>)}
      </section>}
    </div>
  </div>;
}
