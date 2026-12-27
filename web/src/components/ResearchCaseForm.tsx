import { useState } from 'react';
import schema from '../research/case-schema.json';
import type { TemplateChoice } from '../research/case-templates';
import { maxEvidenceRelationships, relationshipLabels, type EvidenceRelationship } from '../research/evidence-relationships';

export type CaseFormFields = Record<string, string>;
export type CaseAction = 'create_case' | 'update_case' | 'add_evidence';

const caseFields = [
  ['title', 'Case title', 200], ['model', 'Console model', 100], ['edm', 'Board revision', 100],
  ['edition', 'Edition', 100], ['status', 'Status', 100],
] as const;
const evidenceFields = [
  ['code', 'Error code', 12], ['sequence', 'PSQ step', 8], ['firmware', 'Firmware', 100],
  ['power', 'Power state', schema.evidenceLimits.power], ['upcause', 'Up cause', schema.evidenceLimits.upcause], ['devPm', 'Device power', schema.evidenceLimits.devPm],
  ['apu', 'SoC temperature', 100], ['ambient', 'Ambient temperature', 100],
  ['component', 'Component', 200], ['location', 'Board location', 200],
] as const;
const { entryKinds: evidenceTypes, classifications } = schema;

export default function ResearchCaseForm({ action, initial, priorEntries, saving, stale, onReview, onCancel, onSave, choices, initialTemplate, captured }: {
  action: CaseAction;
  initial: CaseFormFields;
  priorEntries: { id: string; title: string; superseded?: boolean }[];
  saving: boolean;
  stale: boolean;
  onReview: () => void;
  onCancel: () => void;
  onSave: (fields: CaseFormFields, relationships?: EvidenceRelationship[]) => void;
  choices: readonly TemplateChoice[];
  initialTemplate?: string;
  captured?: boolean;
}) {
  const [fields, setFields] = useState(initial);
  const [relationships, setRelationships] = useState<EvidenceRelationship[]>([]);
  const [templateKey, setTemplateKey] = useState(initialTemplate ?? '');
  const set = (key: string, value: string) => setFields(previous => ({ ...previous, [key]: value }));
  const currentEntries = priorEntries.filter(entry => !entry.superseded);
  const evidence = action === 'add_evidence';
  const label = evidence ? 'Add evidence' : action === 'create_case' ? 'New console case' : 'Edit console case';
  function updateRelationship(index: number, changes: Partial<EvidenceRelationship>) {
    setRelationships(current => current.map((item, position) => position === index ? { ...item, ...changes } : item));
  }

  return <form className="research-case-form" onSubmit={event => {
    event.preventDefault();
    if (!stale && !saving) onSave(fields, relationships.length ? relationships : undefined);
  }}>
    <h3>{label}</h3>
    {stale && <div className="notice danger-notice" role="status">
      This draft was opened against an earlier snapshot. Review the current case before applying it.
      {' '}<button type="button" className="button" onClick={onReview}>Use current snapshot</button>
    </div>}
    {action === 'create_case' && <label>Case template<select value={templateKey} onChange={event => {
      const nextKey = event.target.value;
      const previous = choices.find(choice => choice.key === templateKey)?.template;
      const next = choices.find(choice => choice.key === nextKey)?.template;
      setTemplateKey(nextKey);
      setFields(current => ({ ...current,
        status: current.status || (next ? 'Investigating' : ''),
        symptoms: !current.symptoms || current.symptoms === previous?.symptoms ? next?.symptoms ?? '' : current.symptoms,
        boardNotes: !current.boardNotes || current.boardNotes === previous?.boardNotes ? next?.boardNotes ?? '' : current.boardNotes,
      }));
    }}><option value="">Start from scratch</option>{choices.map(choice => <option key={choice.key} value={choice.key}>{choice.template.name}</option>)}</select></label>}
    <div className="research-form-grid">
      {(evidence ? [['title', 'Evidence title', 200] as const, ...evidenceFields] : caseFields).map(([key, text, limit]) => <label key={key}>
        {text}<input required={key === 'title'} maxLength={limit} value={fields[key] ?? ''} onChange={event => set(key, event.target.value)}/>
      </label>)}
      {evidence && <>
        <label>Type<select required disabled={captured} value={fields.kind ?? ''} onChange={event => set('kind', event.target.value)}>
          <option value="">Select type</option>{evidenceTypes.map(type => <option key={type}>{type}</option>)}
        </select></label>
        <label>Evidence classification<select required value={fields.classification ?? ''} onChange={event => set('classification', event.target.value)}>
          <option value="">Select classification</option>{classifications.map(value => <option key={value}>{value}</option>)}
        </select></label>
        {!!currentEntries.length && <label>Supersedes<select value={fields.supersedes ?? ''} onChange={event => set('supersedes', event.target.value)}>
          <option value="">None</option>{currentEntries.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
        </select></label>}
      </>}
    </div>
    {evidence && priorEntries.length > 0 && <fieldset className="research-evidence-links">
      <legend>Evidence relationships</legend>
      {relationships.map((item, index) => <div className="research-evidence-link-row" key={index}>
        <label>Relationship<select value={item.relation} onChange={event => updateRelationship(index, { relation: event.target.value as EvidenceRelationship['relation'] })}>
          {Object.entries(relationshipLabels).map(([value, labels]) => <option key={value} value={value}>{labels.outgoing}</option>)}
        </select></label>
        <label>Earlier observation<select required value={item.entryId} onChange={event => updateRelationship(index, { entryId: event.target.value })}>
          <option value="">Choose an observation</option>
          {priorEntries.map(entry => <option key={entry.id} value={entry.id}
            disabled={relationships.some((existing, position) => position !== index && existing.entryId === entry.id)}>{entry.title || entry.id}{entry.superseded ? ' (superseded)' : ''}</option>)}
        </select></label>
        <button className="button" type="button" onClick={() => setRelationships(current => current.filter((_, position) => position !== index))}>Remove link</button>
      </div>)}
      <button className="button" type="button" disabled={relationships.length >= Math.min(maxEvidenceRelationships, priorEntries.length)}
        onClick={() => setRelationships(current => [...current, { relation: 'supports', entryId: '' }])}>Add relationship</button>
    </fieldset>}
    {(evidence ? [['notes', 'Notes', 24000], ['outcome', 'Outcome', 12000], ['raw', 'Raw log', 500000]] as const
      : [['symptoms', 'Symptoms and reproduction', 24000], ['boardNotes', 'Board notes', 24000]] as const).map(([key, text, limit]) => <label key={key}>
        {text}<textarea rows={key === 'raw' ? 6 : 3} maxLength={limit} readOnly={captured && key === 'raw'}
          value={fields[key] ?? ''} onChange={event => set(key, event.target.value)}/>
      </label>)}
    <div className="button-row">
      <button type="submit" className="button primary" disabled={saving || stale}>{saving ? 'Saving…' : evidence ? 'Save evidence' : 'Save case'}</button>
      <button type="button" className="button" disabled={saving} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
