import { useState } from 'react';
import { normalizeIdentityInput, wirelessAddressTriplet, wirelessRepairBlocker } from '../lib/identity-fields';
import type { NorReport } from '../lib/nor';

interface Props {
  report: NorReport;
  disabled: boolean;
  onApply: (address: string, sourceSha256: string) => void;
}

export function WirelessAddressRepair({report, disabled, onApply}: Props) {
  const currentAddress = report.IdentityFields.find(field => field.Name === 'wlanMacAddress')?.DisplayValue ?? '';
  const [input, setInput] = useState(() => normalizeIdentityInput('wlanMacAddress', currentAddress) ?? '');
  const blocker = wirelessRepairBlocker(report);
  const triplet = wirelessAddressTriplet(input);
  const rows = triplet?.map(field => {
    const stored = report.IdentityFields.find(identity => identity.Name === field.name)!;
    return {...field, before: stored.RawHex.match(/../g)!.join(':'), physicalOffset: stored.PhysicalOffset!};
  });
  const changed = rows?.filter(row => row.before !== row.address) ?? [];

  return <section aria-labelledby="wireless-repair-title">
    <h3 id="wireless-repair-title">Wi-Fi and Bluetooth address repair</h3>
    <p>Use the console’s original Wi-Fi MAC. The recipe sets Bluetooth addresses to Wi-Fi + 1 and Wi-Fi + 2.</p>
    {blocker ? <p className="notice">{blocker}</p> : <>
      <div className="form-grid">
        <label>Console Wi-Fi MAC
          <input value={input} onChange={event => setInput(event.target.value)} disabled={disabled}
            placeholder="02:00:00:00:00:01" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            aria-invalid={!!input && !triplet}/>
        </label>
      </div>
      {input && !triplet && <p role="status">Enter a valid six-byte unicast MAC address.</p>}
      {rows && <div className="table-wrap footer-actions">
        <table aria-label="Wireless address patch preview">
          <thead><tr><th>Field</th><th>NOR offset</th><th>Current bytes</th><th>Proposed bytes</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.name}>
            <td>{row.label}</td>
            <td><code>0x{row.physicalOffset.toString(16).toUpperCase()}</code></td>
            <td><code>{row.before}</code></td>
            <td><code>{row.address}</code>{row.before === row.address && <span className="muted"> · Unchanged</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <div className="button-row footer-actions">
        <button className="button primary" disabled={disabled || !changed.length}
          onClick={() => onApply(input, report.NormalizedSha256)}>Review wireless patch</button>
        {rows && !changed.length && <span className="muted">Addresses already match.</span>}
      </div>
    </>}
  </section>;
}
