import { useState } from 'react';
import schema from '../research/case-schema.json';

export default function UartResearchCapture({ busy, onCapture }: { busy: boolean; onCapture: (raw: string) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);

  async function open(file: File) {
    setReading(true);
    setError('');
    try {
      if (file.size > schema.maxRequestBytes) throw new Error('This file is too large for one observation. Register it as a UART log artifact.');
      const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      onCapture(raw);
    } catch (failure) {
      setError(failure instanceof TypeError ? 'Choose a UTF-8 UART text log.' : failure instanceof Error ? failure.message : 'The UART log could not be read.');
    } finally {
      setReading(false);
    }
  }

  return <section className="card research-workspace">
    <h2>Saved UART capture</h2>
    <label className="research-filter">Open UART text file<input type="file" accept=".txt,.log,text/plain" disabled={busy || reading}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void open(file);
      }}/></label>
    <form className="research-case-form" onSubmit={event => { event.preventDefault(); if (text.trim() && !reading && !busy) onCapture(text); }}>
      <label>Paste UART reply or log<textarea rows={4} maxLength={schema.evidenceLimits.raw} value={text} onChange={event => setText(event.target.value)}/></label>
      <div className="button-row"><button className="button" type="submit" disabled={!text.trim() || busy || reading}>Review in Research</button></div>
    </form>
    {error && <p role="alert" className="notice danger-notice">{error}</p>}
  </section>;
}
