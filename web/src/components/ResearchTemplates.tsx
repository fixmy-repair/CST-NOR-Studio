import { useState, type ReactNode } from 'react';
import schema from '../research/case-schema.json';
import type { CaseTemplate, TemplateChoice } from '../research/case-templates';
import type { CaseFormFields } from './ResearchCaseForm';

export type TemplateAction = 'create_template' | 'update_template';

export function ResearchTemplates({ choices, canEdit, busy, editor, onUse, onEdit }: {
  choices: readonly TemplateChoice[];
  canEdit: boolean;
  busy: boolean;
  editor: ReactNode;
  onUse: (choice: TemplateChoice) => void;
  onEdit: (template?: CaseTemplate) => void;
}) {
  return <section className="card">
    <div className="card-head"><h2>Case templates</h2>
      {canEdit && <button className="button" type="button" onClick={() => onEdit()} disabled={busy}>Create template</button>}
    </div>
    {editor}
    <details>
      <summary>Browse templates</summary>
      <div className="table-wrap"><table><thead><tr><th>Template</th><th>Checklist</th>{canEdit && <th>Actions</th>}</tr></thead>
        <tbody>{choices.map(choice => {
          const { key, template, saved } = choice;
          return <tr key={key}>
            <th scope="row">{template.name}</th><td className="research-template-checklist">{template.boardNotes || template.symptoms || '—'}</td>
            {canEdit && <td><div className="button-row">
              <button className="button" type="button" disabled={busy} aria-label={`Use template ${template.name}`} onClick={() => onUse(choice)}>Use template</button>
              {saved && <button className="button" type="button" disabled={busy} aria-label={`Edit template ${template.name}`} onClick={() => onEdit(template)}>Edit</button>}
            </div></td>}
          </tr>;
        })}</tbody>
      </table></div>
    </details>
  </section>;
}

export function ResearchTemplateForm({ action, initial, saving, stale, onReview, onCancel, onSave }: {
  action: TemplateAction;
  initial: CaseFormFields;
  saving: boolean;
  stale: boolean;
  onReview: () => void;
  onCancel: () => void;
  onSave: (fields: CaseFormFields) => void;
}) {
  const [fields, setFields] = useState(initial);
  const update = (name: string, value: string) => setFields(previous => ({ ...previous, [name]: value }));
  const limits = schema.templateLimits;
  return <form className="research-case-form" onSubmit={event => { event.preventDefault(); if (!saving && !stale) onSave(fields); }}>
    <h3>{action === 'create_template' ? 'New template' : 'Edit template'}</h3>
    {stale && <p className="notice danger-notice" role="status">The workspace changed while this draft was open.{' '}
      <button className="button" type="button" onClick={onReview}>Use current snapshot</button>
    </p>}
    <label>Template name<input required maxLength={limits.name} value={fields.name ?? ''} onChange={event => update('name', event.target.value)}/></label>
    <label>Default symptoms<textarea rows={3} maxLength={limits.symptoms} value={fields.symptoms ?? ''} onChange={event => update('symptoms', event.target.value)}/></label>
    <label>Board notes / diagnostic checklist<textarea rows={4} maxLength={limits.boardNotes} value={fields.boardNotes ?? ''} onChange={event => update('boardNotes', event.target.value)}/></label>
    <div className="button-row">
      <button className="button primary" type="submit" disabled={saving || stale}>{saving ? 'Saving…' : 'Save template'}</button>
      <button className="button" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
