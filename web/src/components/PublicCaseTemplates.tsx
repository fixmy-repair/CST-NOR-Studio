import { useState, type FormEvent } from 'react';
import { Layers, Plus } from 'lucide-react';
import type { CaseTemplate } from '../research/case-templates';
import ResearchDialog from './ResearchDialog';
import schema from '../research/case-schema.json';

const limits = schema.templateLimits;
const storageKey = 'cst-research-local-templates-v1';

export function loadLocalTemplates(): CaseTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string'
      && typeof item.symptoms === 'string' && typeof item.boardNotes === 'string' && !!item.name.trim()
      && item.name.length <= limits.name && item.symptoms.length <= limits.symptoms && item.boardNotes.length <= limits.boardNotes).slice(0, 50);
  } catch {
    return [];
  }
}

export function storeLocalTemplates(templates: readonly CaseTemplate[]) {
  localStorage.setItem(storageKey, JSON.stringify(templates));
}

export default function PublicCaseTemplates({ builtIn, saved, onSave, onUse }: {
  builtIn: readonly CaseTemplate[];
  saved: readonly CaseTemplate[];
  onSave: (template: CaseTemplate) => void;
  onUse: (template: CaseTemplate) => void;
}) {
  const [editing, setEditing] = useState<CaseTemplate | null>();
  const [error, setError] = useState('');
  const choose = (template: CaseTemplate | null) => { setError(''); setEditing(template); };
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    if (!value('name')) return setError('Enter a template name.');
    try {
      onSave({ id: editing?.id ?? crypto.randomUUID(), name: value('name'), symptoms: value('symptoms'), boardNotes: value('boardNotes') });
      setEditing(undefined);
    } catch {
      setError('The template could not be saved in this browser.');
    }
  }
  return <>
    <div className="pagehead">
      <div><h1>Case templates</h1><p>Reusable starting points for repeatable bench investigations.</p></div>
      <button type="button" className="btn primary" disabled={saved.length >= 50}
        onClick={() => choose(null)}><Plus size={16}/> Create template</button>
    </div>
    <div className="card-grid">
      {[...builtIn, ...saved].map(template => <article className="panel template" key={template.id}>
        <div className="record-top"><span className="stat-icon purple"><Layers size={21} aria-hidden="true"/></span>
          {saved.includes(template) && <button type="button" className="btn" onClick={() => choose(template)}>Edit</button>}</div>
        <h2>{template.name}</h2>
        <p>{template.boardNotes || 'Free-form research notes and observations.'}</p>
        <button type="button" className="btn" aria-label={`Use template ${template.name}`} onClick={() => onUse(template)}>Use template</button>
      </article>)}
    </div>
    {editing !== undefined && <ResearchDialog title={editing ? 'Edit template' : 'Create template'} onClose={() => setEditing(undefined)}>
      <form className="research-case-form" onSubmit={save}>
        <label className="field"><span>Template name</span><input name="name" required maxLength={limits.name} defaultValue={editing?.name}/></label>
        <label className="field"><span>Default symptoms</span><textarea name="symptoms" rows={3} maxLength={limits.symptoms} defaultValue={editing?.symptoms}/></label>
        <label className="field"><span>Board notes / diagnostic checklist</span><textarea name="boardNotes" rows={4} maxLength={limits.boardNotes} defaultValue={editing?.boardNotes}/></label>
        <p className="muted">Saved in this browser.</p>
        {error && <p className="research-alert" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => setEditing(undefined)}>Cancel</button>
          <button type="submit" className="btn primary">Save template</button>
        </div>
      </form>
    </ResearchDialog>}
  </>;
}
