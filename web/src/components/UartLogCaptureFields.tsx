import { useMemo, useState } from 'react';
import { maxUartPasteLength, readUartCaptures } from '../research/uart-log-capture';

const emptyFields = { code: '', sequence: '', socTemperatureC: '', ambientTemperatureC: '' };

export default function UartLogCaptureFields() {
  const [input, setInput] = useState('');
  const [selected, setSelected] = useState('');
  const [edits, setEdits] = useState<Partial<typeof emptyFields>>({});
  const { captures, rejected } = useMemo(() => readUartCaptures(input), [input]);
  const match = captures.length === 1 ? captures[0] : selected ? captures[Number(selected)] : undefined;
  const values = {
    code: match?.code ?? '',
    sequence: match?.sequence ?? '',
    socTemperatureC: match?.socTemperatureC?.toString() ?? '',
    ambientTemperatureC: match?.ambientTemperatureC?.toString() ?? '',
    ...edits,
  };

  function update(key: keyof typeof emptyFields, value: string) {
    setEdits(current => ({ ...current, [key]: value }));
  }

  return <>
    <label className="field"><span>Raw UART log (optional)</span>
      <textarea rows={4} spellCheck={false} autoCapitalize="off" maxLength={maxUartPasteLength}
        placeholder="Paste an errlog reply, terminal capture, or [ErrLog] block" value={input}
        aria-describedby="uart-log-paste-help" onChange={event => { setInput(event.currentTarget.value); setSelected(''); }}/>
    </label>
    <small id="uart-log-paste-help">The pasted log stays in this browser. Review the extracted fields before submitting.</small>
    {input.trim() && captures.length === 0 && <p className="footnote" role="status">
      {rejected ? 'No complete, valid UART error record found. Check the original line or enter the fields manually.'
        : 'Paste a complete UART error record or enter the fields manually.'}
    </p>}
    {captures.length > 1 && <label className="field"><span>Record to import</span><select value={selected}
      onChange={event => { setSelected(event.currentTarget.value); setEdits({}); }}>
      <option value="">Choose from {captures.length} decoded records</option>
      {captures.map(({ code, sequence, socTemperatureC, ambientTemperatureC }, index) =>
        <option value={index} key={index}>{[code, sequence && `PSQ ${sequence}`,
          socTemperatureC !== null && `SoC ${socTemperatureC} °C`, ambientTemperatureC !== null && `Ambient ${ambientTemperatureC} °C`
        ].filter(Boolean).join(' · ')}</option>)}
    </select></label>}
    {match && <p className="footnote" role="status">Decoded {match.code}{match.sequence && ` · PSQ ${match.sequence}`}.
      {rejected > 0 && ' Incomplete or invalid records were skipped.'}</p>}
    <div className="form-grid">
      <label className="field"><span>Error code</span><input name="code" maxLength={10} placeholder="80810001"
        value={values.code} onChange={event => update('code', event.currentTarget.value)}/></label>
      <label className="field"><span>PSQ step</span><input name="sequence" maxLength={6} placeholder="2039"
        value={values.sequence} onChange={event => update('sequence', event.currentTarget.value)}/></label>
      <label className="field"><span>SoC temperature (°C, optional)</span><input name="socTemperatureC" type="number" step="any"
        min={-273.15} max={255.99} value={values.socTemperatureC} onChange={event => update('socTemperatureC', event.currentTarget.value)}/></label>
      <label className="field"><span>Ambient temperature (°C, optional)</span><input name="ambientTemperatureC" type="number" step="any"
        min={-273.15} max={255.99} value={values.ambientTemperatureC} onChange={event => update('ambientTemperatureC', event.currentTarget.value)}/></label>
    </div>
  </>;
}
