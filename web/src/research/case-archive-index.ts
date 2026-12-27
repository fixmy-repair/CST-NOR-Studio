import { artifactDigest, validateArtifact, type ArtifactMetadata } from './artifact';
import { caseBackupFormat, type CaseArchiveChange } from './case-archive-contract';
import { canonicalCaseRecord } from './d1-cases';
import { normalizeHex } from './d1-workspace';
import { validateDiagnosticCapture } from './diagnostic-capture';
import { validateEvidenceRelationships } from './evidence-relationships';

type RecordObject = Record<string, unknown>;
export type ArchivePlacement = { kind: CaseArchiveChange['kind']; id: string; ordinal: number; parentKind: string | null; parentId: string | null;
  code: string | null; step: string | null; body: string; revision: string };
export type ArchiveLink = { entryId: string; relation: string; ordinal: number; value: string; targetKind: string | null; targetId: string | null };
export const archiveRecordKey = (record: { kind: string; id: string }) => JSON.stringify([record.kind, record.id]);
const object = (value: unknown): value is RecordObject => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = /^[\w.:-]{1,128}$/;

function records(container: RecordObject, key: string): RecordObject[] {
  const value = container[key];
  if (!Array.isArray(value) || !value.every(object)) throw new Error(`Expected a list of ${key} in the backup.`);
  return value;
}

function text(record: RecordObject, key: string, required = false): string {
  const value = record[key];
  if (typeof value !== 'string' || (required && !value.trim())) throw new Error(`Invalid or missing ${key} in the backup.`);
  return value;
}

function timestamp(record: RecordObject, key: string) {
  const value = text(record, key, true);
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(value) ||
    value.startsWith('0000') || !Number.isFinite(Date.parse(value))) throw new Error(`Invalid or missing timezone in ${key}.`);
  const day = value.slice(0, 10);
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error(`Invalid calendar date in ${key}.`);
}

function checkValues(value: unknown) {
  if (typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value)) throw new Error('The backup contains invalid Unicode.');
  if (typeof value === 'number' && (!Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value))) {
    throw new Error('The backup contains a number outside the supported range.');
  }
  if (Array.isArray(value)) value.forEach(checkValues);
  if (object(value)) for (const [name, field] of Object.entries(value)) {
    checkValues(name);
    checkValues(field);
  }
}

export async function indexCaseArchive(backup: unknown, { importing = false } = {}) {
  if (!object(backup) || backup.format !== caseBackupFormat || !object(backup.data)) throw new Error('Expected a PS5 Research Studio v1 backup.');
  if (importing) checkValues(backup);
  const placements: ArchivePlacement[] = [];
  const seen = new Set<string>();
  const cases = new Set<string>();
  const targets = new Map<string, string[]>();
  const shared = new Map<string, ArtifactMetadata>();
  const pending: { entryId: string; relation: 'related' | 'supersedes'; ordinal: number; value: string; entryOnly: boolean }[] = [];
  const captures: { capture: unknown; raw: string; kind: string }[] = [];

  function add(kind: ArchivePlacement['kind'], record: RecordObject, ordinal: number, parentKind: string | null = null, parentId: string | null = null) {
    const id = text(record, 'id', true);
    if (importing && !identifier.test(id)) throw new Error('The backup contains an unsupported record identifier.');
    const key = archiveRecordKey({ kind, id });
    if (seen.has(key)) throw new Error(`Duplicate ${kind} identifier in the backup.`);
    seen.add(key);
    const code = kind === 'entry' ? normalizeHex(text(record, 'code'), 8) ?? null : null;
    const step = kind === 'entry' ? normalizeHex(text(record, 'sequence'), 4) ?? null : null;
    placements.push({ kind, id, ordinal, parentKind, parentId, code, step, body: canonicalCaseRecord(record), revision: '' });
    targets.set(id, [...(targets.get(id) ?? []), kind]);
    return id;
  }

  for (const [ordinal, item] of records(backup.data, 'cases').entries()) {
    const { entries: _entries, ...metadata } = item;
    if (Object.hasOwn(item, 'reference') && typeof item.reference !== 'boolean') throw new Error('A case reference flag must be Boolean.');
    text(item, 'title', true);
    timestamp(item, 'created');
    timestamp(item, 'updated');
    const kind = item.reference ? 'reference' : 'case';
    const id = add(kind, metadata, ordinal);
    if (cases.has(id)) throw new Error('A case and a reference collection share an identifier.');
    cases.add(id);

    const priorEntries: { id: string; artifact?: ArtifactMetadata }[] = [];
    for (const [index, entry] of records(item, 'entries').entries()) {
      timestamp(entry, 'at');
      const entryKind = text(entry, 'kind');
      text(entry, 'title');
      const raw = text(entry, 'raw');
      const entryId = add('entry', entry, index, kind, id);
      const entryLinks = entry.links;
      if (!Array.isArray(entryLinks) || !entryLinks.every((link: unknown): link is string => typeof link === 'string' && !!link.trim())) {
        throw new Error('Evidence links must be nonempty strings.');
      }
      const artifact = Object.hasOwn(entry, 'artifact') ? validateArtifact(entry.artifact, priorEntries) : undefined;
      if (artifact?.parent && !entryLinks.includes(artifact.parent.entryId)) throw new Error('A derived artifact must link its parent evidence.');
      if (artifact?.storage === 'shared') {
        if (shared.has(artifact.sha256) && shared.get(artifact.sha256)?.size !== artifact.size) {
          throw new Error('The backup reports inconsistent sizes for a shared artifact.');
        }
        shared.set(artifact.sha256, artifact);
      }
      if (Object.hasOwn(entry, 'capture')) {
        if (artifact) throw new Error('A diagnostic capture and a registered artifact need separate observations.');
        captures.push({ capture: entry.capture, raw, kind: entryKind });
      }
      const typed = Object.hasOwn(entry, 'evidenceRelationships') ? validateEvidenceRelationships(entry.evidenceRelationships, priorEntries) : [];
      const typedTargets = new Set(typed.map(link => link.entryId));
      for (const target of typedTargets) {
        if (entryLinks.filter(link => link === target).length !== 1) throw new Error('Typed relationships must link an observation exactly once.');
      }
      entryLinks.forEach((value, linkOrdinal) => pending.push({ entryId, relation: 'related', ordinal: linkOrdinal, value, entryOnly: typedTargets.has(value) }));
      const supersedes = text(entry, 'supersedes');
      if (supersedes) {
        if (supersedes === entryId) throw new Error('An evidence entry cannot supersede itself.');
        pending.push({ entryId, relation: 'supersedes', ordinal: 0, value: supersedes, entryOnly: true });
      }
      priorEntries.push({ id: entryId, artifact });
    }
  }
  records(backup.data, 'components').forEach((record, ordinal) => add('component', record, ordinal));
  if (Object.hasOwn(backup.data, 'templates')) records(backup.data, 'templates').forEach((record, ordinal) => add('template', record, ordinal));
  const links: ArchiveLink[] = pending.map(({ entryOnly, ...link }) => {
    const kinds = targets.get(link.value) ?? [];
    const targetKind = entryOnly ? (kinds.includes('entry') ? 'entry' : null) : kinds.length === 1 ? kinds[0] : null;
    return { ...link, targetKind, targetId: targetKind ? link.value : null };
  });

  const encoder = new TextEncoder();
  await Promise.all([
    ...placements.map(async record => { record.revision = await artifactDigest(encoder.encode(record.body).buffer); }),
    ...captures.map(record => validateDiagnosticCapture(record.capture, record.raw, record.kind)),
  ]);
  return { placements, links, shared: [...shared.values()] };
}

export function planArchiveChanges(before: ArchivePlacement[], after: ArchivePlacement[]): CaseArchiveChange[] {
  const prior = new Map(before.map(record => [archiveRecordKey(record), record]));
  const groups = new Map<CaseArchiveChange['kind'], CaseArchiveChange>();
  function note(record: ArchivePlacement, change: 'added' | 'changed' | 'removed') {
    const group = groups.get(record.kind) ?? { kind: record.kind, added: 0, changed: 0, removed: 0, records: [] };
    const body: RecordObject = JSON.parse(record.body);
    const title = [body.title, body.name].find(value => typeof value === 'string' && value) as string | undefined;
    group[change]++;
    group.records.push({ id: record.id, change, title: (title || record.id).slice(0, 200) });
    groups.set(record.kind, group);
  }
  for (const record of after) {
    const key = archiveRecordKey(record);
    const previous = prior.get(key);
    prior.delete(key);
    if (!previous) note(record, 'added');
    else if (previous.ordinal !== record.ordinal || previous.parentKind !== record.parentKind || previous.parentId !== record.parentId ||
      previous.code !== record.code || previous.step !== record.step ||
      canonicalCaseRecord(JSON.parse(previous.body)) !== record.body) note(record, 'changed');
  }
  for (const record of prior.values()) note(record, 'removed');
  return [...groups.values()].sort((first, second) => first.kind.localeCompare(second.kind));
}
