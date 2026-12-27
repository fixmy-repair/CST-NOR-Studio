import type { CodeObservation, ErrorEvidenceContext, RelatedEvidence } from '../research/error-evidence';

import { relationshipLabels } from '../research/evidence-relationships';

const relationLabels: Record<RelatedEvidence['relation'], string> = {
  'recorded link': 'Evidence link',
  supports: relationshipLabels.supports.outgoing,
  'supported by': relationshipLabels.supports.incoming,
  contradicts: relationshipLabels.contradicts.outgoing,
  'contradicted by': relationshipLabels.contradicts.incoming,
  'same case': 'Same console case',
  supersedes: 'Earlier observation',
  'superseded by': 'Superseding observation',
};

export default function ResearchDiagnosticEvidence({ evidence, caseTitles, busy, onCase, onComponent, onBrowse }: {
  evidence: ErrorEvidenceContext;
  caseTitles: ReadonlyMap<string, string>;
  busy: boolean;
  onCase: (caseId: string, entryId?: string) => void;
  onComponent: (id: string) => void;
  onBrowse: (query: string, scope: 'psq' | 'nor_field') => void;
}) {
  const details = new Map(evidence.observationDetails.map(row => [row.entryId, row]));

  function showRelated(item: RelatedEvidence) {
    if (item.targetKind === 'component') onComponent(item.id);
    else if (item.targetKind === 'entry' && item.caseId) onCase(item.caseId, item.id);
    else onCase(item.id);
  }

  function row(observation: CodeObservation) {
    const detail = details.get(observation.entryId);
    const related = evidence.relatedEvidence.filter(item => item.matchId === observation.entryId);
    const fields = detail?.norOffset != null ? evidence.norFields.filter(item => item.offset === detail.norOffset) : [];
    const caseTitle = caseTitles.get(observation.caseId) ?? observation.caseId;
    const step = observation.psqStep;
    const facts = detail ? ([
      ['Symptoms', detail.symptoms], ['Recorded firmware', detail.firmware], ['Component', detail.component],
      ['Location', detail.location], ['Classification', detail.classification], ['Recorded outcome', detail.outcome],
    ] as const).filter(([, value]) => value) : [];
    return <details key={observation.entryId}>
      <summary>{caseTitle}{detail?.edm && <> · {detail.edm}</>} · <code>{observation.code}</code> · {observation.relationship}</summary>
      <div className="button-row">
        <button className="button" type="button" disabled={busy} onClick={() => onCase(observation.caseId, observation.entryId)}>
          {detail?.title || 'Open observation'}
        </button>
        {step && <button className="button" type="button" disabled={busy} onClick={() => onBrowse(step, 'psq')}>
          Recorded PSQ step <code>{step}</code>
        </button>}
      </div>
      {facts.length > 0 && <dl className="research-evidence-context">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {fields.length > 0 && <details>
        <summary>NVS fields at the captured NOR record</summary>
        <ul>{fields.map(field => <li key={field.id}>
          <button className="button" type="button" disabled={busy} onClick={() => onBrowse(field.id, 'nor_field')}>
            <code>{field.virtualOffset}</code> {field.name}
          </button>
        </li>)}</ul>
      </details>}
      {related.length > 0 && <details>
        <summary>Related measurements, repairs, and evidence</summary>
        <ul>{related.map(item => <li key={`${item.targetKind}:${item.id}:${item.relation}`}>
          <button className="button" type="button" disabled={busy} onClick={() => showRelated(item)}>{item.title}</button>
          <p className="muted">{[relationLabels[item.relation], item.kind, item.classification].filter(Boolean).join(' · ')}</p>
          {item.outcome && <p>{item.outcome}</p>}
        </li>)}</ul>
      </details>}
    </details>;
  }

  return <>
    <h3>Console observations</h3>
    {evidence.caseObservations.length ? evidence.caseObservations.map(row) : <p>No matching console observations.</p>}
    {!!evidence.referenceObservations.length && <>
      <h3>Firmware reference observations</h3>
      {evidence.referenceObservations.map(row)}
    </>}
  </>;
}
