import schema from './case-schema.json';

type Relation = keyof typeof schema.evidenceRelationships.relations;
export type EvidenceRelationship = { entryId: string; relation: Relation };

export const relationshipLabels = schema.evidenceRelationships.relations;
export const maxEvidenceRelationships = schema.evidenceRelationships.maxPerEntry;

export function validateEvidenceRelationships(value: unknown, priorEntries: readonly { id: string }[]): EvidenceRelationship[] {
  if (!Array.isArray(value) || value.length > maxEvidenceRelationships) {
    throw new Error(`Select up to ${maxEvidenceRelationships} evidence relationships.`);
  }
  const available = new Set(priorEntries.map(entry => entry.id));
  const seen = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== 'object' || Object.keys(item).sort().join(',') !== 'entryId,relation' ||
      typeof item.entryId !== 'string' || !available.has(item.entryId) ||
      typeof item.relation !== 'string' || !Object.hasOwn(relationshipLabels, item.relation)) {
      throw new Error('Each relationship must name an earlier observation from this console case and specify how it relates.');
    }
    if (seen.has(item.entryId)) throw new Error('Choose one relationship per observation.');
    seen.add(item.entryId);
    return { entryId: item.entryId, relation: item.relation };
  });
}
