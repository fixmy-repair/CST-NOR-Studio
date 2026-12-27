import { sonicsWait } from '../generated/error-codes.json';
import type { NorReport } from '../lib/nor';

type ScanConfig = Pick<NorReport, 'Fields' | 'Checksums'>;

export function SonicsWaitDetails({config}: {config: ScanConfig}) {
  const {offset, physical, erasedLimit, scale, advances, versions} = sonicsWait;
  const fields = config.Fields.filter(f => f.VirtualOffset === offset);
  const field = fields[0];
  if (fields.length !== 1 || field.PhysicalOffset !== physical || field.Partition !== 'partition0/HWCTRL' ||
      field.Width !== 1 || !/^[0-9A-F]{2}$/i.test(field.RawHex)) return null;
  const valid = config.Checksums.some(c => c.Name === 'EMC HWCTRL' && c.IsValid &&
    offset >= c.VirtualOffset && offset < c.VirtualOffset + c.Length);
  const raw = Number.parseInt(field.RawHex, 16);
  const limit = raw === 255 ? erasedLimit : raw * scale;
  return <details className="uart-match">
    <summary>Sonics scan wait · NVS {offset.toString(16).toUpperCase().padStart(4, '0')} · {field.RawHex}</summary>
    <p>HWCTRL · NOR {physical.toString(16).toUpperCase()} · Shared by both record copies.
      {!valid && <strong> HWCTRL checksum unverified. Treat the byte as provisional.</strong>}</p>
    <p>Assuming a successful startup read, {raw === 0
      ? '00 polls once and returns immediately if no matching event is pending.'
      : raw === 255
        ? `FF selects the default limit of ${limit}. In offline replay an idle wait expired after ${advances} timer advances.`
        : `the wait limit is ${raw} × ${scale} = ${limit}.`}
      {' '}The setting at log time and elapsed wall time are unknown.</p>
    <p>Across {versions} reviewed EMC versions, the scan loop can report a B0 code before waiting.
      An idle timeout sends a control to Error Manager. It cannot produce 808B00FF by itself.
      After an 8083 event, the loop finishes the current events and exits.</p>
  </details>;
}
