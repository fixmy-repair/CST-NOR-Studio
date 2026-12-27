import { useState } from 'react';
import { gddr6Report } from '../generated/error-codes.json';
import families from '../generated/emc-parameters.json';
import { parseGddr6Report } from '../lib/gddr6-report';
import type { CodeEntry } from '../lib/codes';

const packages = families.find(f => f.decoder === 'gddr6_bitmap')!.gddr6Packages;
type Props = {banks?: CodeEntry['memoryBanks']};

export function InspectionResult({text, banks}: Props & {text: string}) {
  const report = parseGddr6Report(text);
  if (!text.trim()) return null;
  if (!report) return <small className="gddr6-gap">Check the format, PHY and bit count.
    Use one mismatch pair or eight ordered rows with at least one mismatch.</small>;

  const selected = new Set(banks?.filter(b => b.reported).map(b => b.bit));
  if (report.kind === 'detail') {
    const {umc, channel, bits} = report;
    const bank = packages.find(b => b.bit === umc)!;
    return <small><b>Bank {bank.bank} · {bank.reference} · PHY {bank.channel}</b><br/>
      {bank.umc} Ch{channel} · Region {bank.inspectionRegions[channel]} · {bits} differing {bits === 1 ? 'bit' : 'bits'}
      {banks && <><br/>{selected.has(umc) ? 'Also reported by UART' : 'Outside the UART bitmap'}.
        This detail covers one word only.</>}</small>;
  }

  return <>
    {packages.map(({bank, reference, bit, umc, channel, inspectionRegions}) => {
      const [a,b] = report.rows[bit];
      const inQa = a + b > 0;
      if (!inQa && !selected.has(bit)) return null;
      const status = selected.has(bit) ? inQa ? 'Both' : 'UART only' : 'QA only';
      return <small key={bit}><b>{banks && status + ' · '}Bank {bank} · {reference} · PHY {channel}</b><br/>
        {umc} · Ch0 (region {inspectionRegions[0]}) {a} · Ch1 (region {inspectionRegions[1]}) {b}</small>;
    })}
    {report.total > gddr6Report.recordCap && <small className="gddr6-gap">
      {report.total} mismatches exceed one Native Stream call. Counters can accumulate.</small>}
  </>;
}

export function Gddr6Report({banks}: Props) {
  const [text, setText] = useState('');
  return <div className="gddr6-report">
    <small><b>Oberon / Oberon+ · EDM-010/020</b><br/>
      Paste one UMC detail and its expected/actual line, or eight rows from Umc0 to Umc7
      in the form <code>Umc0 Ch0=   4, Ch1=   3</code>.</small>
    <textarea aria-label="GDDR6 inspection report" value={text} rows={4} spellCheck={false}
      placeholder={gddr6Report.example.join('\n')} onChange={e => setText(e.target.value)}/>
    <div role="status"><InspectionResult text={text} banks={banks}/></div>
    <small>Native Stream Test · {gddr6Report.code} inspects up to {gddr6Report.recordCap} records per call.
      Later mismatches can be missing. {banks && 'Overlap cannot establish a common event. '}
      A report alone cannot identify a faulty part.</small>
  </div>;
}

export function StandaloneInspection() {
  const [open, setOpen] = useState(false);
  return <details className="gddr6-map" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Read a GDDR6 inspection report</summary>
    {open && <Gddr6Report/>}
  </details>;
}
