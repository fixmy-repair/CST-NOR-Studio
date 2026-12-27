import { useState, type FormEvent } from 'react';
import { communityCaseStatuses } from '../community/contract';
import type { CaseTemplate } from '../research/case-templates';
import ResearchDialog from './ResearchDialog';

export function PublicNewCaseFields({ template = null, templates }: {
  template?: CaseTemplate | null;
  templates: readonly CaseTemplate[];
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

  return <div className="form-grid">
    <label className="field wide"><span>Case template</span><select value={selected} onChange={event => applyTemplate(event.currentTarget.value)}>
      <option value="">Start from scratch</option>
      {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label className="field wide"><span>Case title</span><input name="title" required maxLength={160} placeholder="Intermittent BLOD after power cycle"/></label>
    <label className="field"><span>Console model / CFI</span><input name="model" placeholder="CFI-1215A" maxLength={48}/></label>
    <label className="field"><span>EDM board revision</span><input name="board" placeholder="EDM-033" maxLength={48}/></label>
    <label className="field"><span>Edition / region</span><input name="edition" placeholder="Disc · North America" maxLength={48}/></label>
    <label className="field"><span>Case status</span><select name="status" defaultValue="Investigating">
      {communityCaseStatuses.map(status => <option key={status}>{status}</option>)}
    </select></label>
    <label className="field wide"><span>Symptoms</span><textarea name="symptoms" rows={4} required maxLength={2500}
      placeholder="Observed behavior, frequency and reproduction conditions"
      value={symptoms} onChange={event => setSymptoms(event.currentTarget.value)}/></label>
    <label className="field wide"><span>Board / component notes</span><textarea name="boardNotes" rows={4} maxLength={2500}
      placeholder="NOR, VRM, PMIC, flash controller and board-specific context"
      value={boardNotes} onChange={event => setBoardNotes(event.currentTarget.value)}/></label>
    <label className="field wide"><span>GitHub Markdown evidence</span><input name="source" type="url" maxLength={640} placeholder="Optional GitHub Markdown link"/></label>
  </div>;
}

export default function PublicNewCase({ template, templates, busy, error, onClose, onSubmit }: {
  template: CaseTemplate | null;
  templates: readonly CaseTemplate[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <ResearchDialog title="New research case" busy={busy} onClose={onClose}>
    <form className="research-case-form" onSubmit={onSubmit}>
      <PublicNewCaseFields template={template} templates={templates}/>
      <p className="muted">Cases appear after review. Leave out serial numbers, MAC addresses, and customer details.</p>
      {error && <p className="research-alert" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="btn" disabled={busy} type="button" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} type="submit">Submit for review</button>
      </div>
    </form>
  </ResearchDialog>;
}
