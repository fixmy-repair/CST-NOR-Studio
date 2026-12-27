import { useState, type FormEvent } from 'react';
import { communityCaseStatuses } from '../community/contract';
import type { CaseTemplate } from '../research/case-templates';
import ResearchDialog from './ResearchDialog';

export default function PublicNewCase({ template, templates, busy, error, onClose, onSubmit }: {
  template: CaseTemplate | null;
  templates: readonly CaseTemplate[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [selected, setSelected] = useState(template?.id ?? '');
  const [symptoms, setSymptoms] = useState(template?.symptoms ?? '');
  const [boardNotes, setBoardNotes] = useState(template?.boardNotes ?? '');
  function applyTemplate(id: string) {
    const next = templates.find(item => item.id === id);
    setSelected(id);
    setSymptoms(next?.symptoms ?? '');
    setBoardNotes(next?.boardNotes ?? '');
  }

  return <ResearchDialog title="New research case" busy={busy} onClose={onClose}>
    <form className="research-case-form" onSubmit={onSubmit}>
      <label>Case template <select value={selected} onChange={event => applyTemplate(event.currentTarget.value)}>
        <option value="">Start from scratch</option>
        {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Case title <input name="title" required maxLength={160}/></label>
      <div className="research-form-grid">
        <label>Console model / CFI <input name="model" placeholder="CFI-2015" maxLength={48}/></label>
        <label>EDM board revision <input name="board" placeholder="EDM-044" maxLength={48}/></label>
        <label>Edition / region <input name="edition" maxLength={48}/></label>
        <label>Case status <select name="status" defaultValue="Investigating">
          {communityCaseStatuses.map(status => <option key={status}>{status}</option>)}
        </select></label>
      </div>
      <label>Symptoms <textarea name="symptoms" rows={3} required maxLength={2500}
        value={symptoms} onChange={event => setSymptoms(event.currentTarget.value)}/></label>
      <label>Board / component notes <textarea name="boardNotes" rows={3} maxLength={2500}
        value={boardNotes} onChange={event => setBoardNotes(event.currentTarget.value)}/></label>
      <label>GitHub Markdown evidence <input name="source" type="url" maxLength={640} placeholder="Optional GitHub Markdown link"/></label>
      <p className="muted">Cases appear after review. Leave out serial numbers, MAC addresses, and customer details.</p>
      {error && <p className="research-alert" role="alert">{error}</p>}
      <div className="button-row">
        <button className="button" disabled={busy} type="button" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={busy} type="submit">Submit for review</button>
      </div>
    </form>
  </ResearchDialog>;
}
