import { useState, type ComponentProps } from 'react';
import { captureLiveUartRecord } from '../research/uart-log-capture';
import type { UartCapture } from '../research/uart-log-capture';
import UartCaseDialog, { type UartCaseReceipt } from './UartCaseDialog';
import { UartErrorList } from './UartErrorList';

export default function LiveUartResults({ records, busy, ...actions }: ComponentProps<typeof UartErrorList> & { busy: boolean }) {
  const [checked, setChecked] = useState<ReadonlySet<(typeof records)[number]>>(() => new Set());
  const [draft, setDraft] = useState<UartCapture[]>();
  const [receipt, setReceipt] = useState<UartCaseReceipt>();
  const available = records.flatMap(record => {
    const capture = captureLiveUartRecord(record);
    return capture ? [{ record, capture }] : [];
  });
  const selected = available.filter(item => checked.has(item.record));

  return <>
    {!!available.length && <div className="button-row uart-case-toolbar">
      <button type="button" className="button" disabled={busy || selected.length === available.length}
        onClick={() => setChecked(new Set(available.map(item => item.record)))}>Select all records</button>
      <button type="button" className="button" disabled={busy || !selected.length} onClick={() => setChecked(new Set())}>Clear selection</button>
      <button type="button" className="button primary" disabled={busy || !selected.length}
        onClick={() => { setReceipt(undefined); setDraft(selected.map(item => item.capture)); }}>Add selected to case</button>
      <small role="status">{selected.length} selected</small>
    </div>}
    {receipt && <p className="uart-case-receipt" role="status">
      {receipt.newCase ? `Case “${receipt.title}” and ${receipt.count} UART ${receipt.count === 1 ? 'record' : 'records'} submitted for review.`
        : `${receipt.count} UART ${receipt.count === 1 ? 'record' : 'records'} submitted for review for “${receipt.title}”.`}
      {' '}Reference <code>{receipt.id}</code>
    </p>}
    <UartErrorList {...actions} records={records} selection={{ checked, disabled: busy, toggle: record => {
      setChecked(previous => {
        const next = new Set(records.filter(item => previous.has(item)));
        if (next.has(record)) next.delete(record);
        else next.add(record);
        return next;
      });
    } }}/>
    {draft && <UartCaseDialog records={draft} onClose={() => setDraft(undefined)} onSaved={result => {
      setReceipt(result);
      setDraft(undefined);
      setChecked(new Set());
    }}/>}
  </>;
}
