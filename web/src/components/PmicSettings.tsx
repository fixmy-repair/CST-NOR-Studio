import { accessStatus } from '../generated/error-codes.json';
import type { NorReport } from '../lib/nor';

type Settings = Pick<NorReport, 'Fields' | 'Checksums'>;
const {pmicSettings: layout, socPmic} = accessStatus;
const soc = Number(socPmic.gate);
const init = Number(socPmic.initAlsoRequiresZero);

function read(config: Settings, offset: number) {
  const fields = config.Fields.filter(f => f.VirtualOffset === offset);
  const field = fields[0];
  if (fields.length !== 1 || field.Width !== 1 || field.PhysicalOffset !== layout.physicalBase + offset ||
      field.Partition !== 'partition0/HWCTRL2' || !/^[\da-f]{2}$/i.test(field.RawHex)) return;
  return field.RawHex.toUpperCase();
}

export function PmicSettings({config}: {config: Settings}) {
  const salina = read(config, layout.salina);
  const titania = read(config, layout.titania);
  const main = read(config, soc);
  const table = read(config, init);
  if (!salina || !titania || !main || !table) return null;
  const valid = config.Checksums.some(c => c.Name === 'EMC HWCTRL2' && c.IsValid &&
    c.VirtualOffset === 0x900 && c.Length === 0xC0 && c.ChecksumOffset === 0x9BE);
  const entries = layout.defaults.map(({register,value}, i) => {
    const raw = read(config, layout.salina + 1 + i);
    if (!raw) return;
    return {register, data: raw === 'FF' ? value : raw, fallback: raw === 'FF'};
  });
  return <details className="uart-match">
    <summary>PMIC settings · HWCTRL2</summary>
    <p>Both log copies share these current NOR settings. The projections assume successful reads.
      The values at log time are unknown.
      {!valid && <strong> HWCTRL2 checksum unverified. Treat these bytes as provisional.</strong>}</p>
    <p><strong>Salina · C00D · 7-bit address 64</strong><br/>
      NVS 0910 = {salina} · {salina === '00' ? 'Enters the 2177 write loop.' : 'Skips the 2177 write loop.'}
      {' '}The compiled sequence assigns 0910–091A to Salina even where field names say Titania.</p>
    {salina === '00' && (entries.every(Boolean)
      ? <p>Projected register writes in hex · {entries.map(e => e && e.register+'='+e.data).join(' · ')}<br/>
        {entries.filter(e => e?.fallback).length} of {entries.length} bytes use the FF fallback. A failed read or write can stop the loop.</p>
      : <p>Register projection unavailable. The ten input bytes could not all be verified.</p>)}
    <p><strong>Titania · C016 · 7-bit address 51</strong><br/>
      NVS 090F = {titania} · {titania === '00' ? 'Step 217A samples A24 and A25 to choose the writes.' : 'Skips the 217A adjustment.'}
      {' '}Step 2186 reads status for 8091 separately.</p>
    <p><strong>Main SoC · C01B and 8094 · 7-bit address 6B</strong><br/>
      NVS 0923 = {main} · 0924 = {table} · {main === '00'
        ? 'Allows the 21D3 status read. '+(table === '00' ? 'Allows 21D0 initialization.' : 'Skips 21D0 initialization.')
        : 'Skips 21D3 status and 21D0 initialization.'}</p>
    <p>Firmware controller 4 · Hex addresses. Salina and Titania initialization were checked in {layout.versions} EMC versions,
      Main SoC in {layout.socVersions}. The physical bus and fitted parts remain unverified.</p>
  </details>;
}
