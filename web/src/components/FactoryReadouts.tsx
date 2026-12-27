import { factoryReadout } from '../lib/codes';
import { errlogLayout } from '../generated/error-codes.json';

export function FactoryReadouts({code}: {code: string}) {
  const info = factoryReadout(code);
  if (!info) return null;
  const {distinct, versions, chassis, missingVersion, missingChassis, repeated, pairs} = info;
  return <details className="factory-readouts">
    <summary>Factory logs · {distinct} distinct {distinct === 1 ? 'record' : 'records'} for {info.code}</summary>
    <small>EMC at readout · {versions.join(', ') || 'Unknown'}
      {missingVersion > 0 && versions.length > 0 && ` · ${missingVersion} unknown`}</small>
    <small>Chassis by reported board ID · {chassis.join(', ') || 'Unknown'}
      {missingChassis > 0 && chassis.length > 0 && ` · ${missingChassis} unknown`}</small>
    {repeated > 0 && <small>
      <b>{repeated} of {distinct} seen under two versions</b><br/>
      {pairs.map(p => `${p.versions.join(' and ')} · ${p.count}`).join(' / ')}<br/>
      All eight fields match within repeated sequences for the same reported board ID.
    </small>}
    <small>Only this exact code is counted. The original firmware, board revision and number of separate incidents remain unknown.</small>
    <small>{errlogLayout.factoryRecords.readouts.source}</small>
  </details>;
}
