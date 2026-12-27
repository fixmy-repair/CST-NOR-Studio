import schema from './case-schema.json';
import { normalizeHex, ResearchRequestError, type ResearchDatabase } from './d1-workspace';
import { validateArtifact, type ArtifactMetadata } from './artifact';
import { validateDiagnosticCapture } from './diagnostic-capture';
import { requireStoredArtifact, type ArtifactBucket } from './r2-artifacts';

import { validateEvidenceRelationships } from './evidence-relationships';

import { caseBackupFormat as backupFormat } from './case-archive-contract';
const stale = 'The case workspace changed. Refresh the workspace before saving this draft.';
type Entries = { id: string; supersedes: string; code: string; sequence: string; links: string[] } & Record<string, unknown>;
type ConsoleCase = { id: string; title: string; reference?: boolean; updated: string; entries: Entries[] } & Record<string, unknown>;
type SavedTemplate = { id: string; name: string; updated?: string } & Record<string, unknown>;
type Backup = { format: string; data: { cases: ConsoleCase[]; components: unknown[]; templates?: SavedTemplate[] }; norStudioChange?: unknown };

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function canonicalCaseRecord(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalCaseRecord).join(',')}]`;
  if (!object(value)) return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalCaseRecord(value[key])}`).join(',')}}`;
}

function bytes(value: string) { return new TextEncoder().encode(value); }

async function fingerprint(value: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', value)), part => part.toString(16).padStart(2, '0')).join('');
}

export async function boundedResearchBody(request: Request) {
  if (Number(request.headers.get('Content-Length')) > schema.maxRequestBytes) throw new ResearchRequestError(413, 'The evidence exceeds the request size limit.');
  const reader = request.body?.getReader();
  if (!reader) throw new ResearchRequestError(422, 'A case change body is required.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > schema.maxRequestBytes) {
        await reader.cancel();
        throw new ResearchRequestError(413, 'The evidence exceeds the request size limit.');
      }
      chunks.push(next.value);
    }
    return await new Response(new Blob(chunks)).json();
  } catch (error) {
    if (error instanceof ResearchRequestError) throw error;
    throw new ResearchRequestError(422, 'The case change must contain valid JSON.');
  }
}

function parseCommand(value: unknown) {
  if (!object(value)) throw new ResearchRequestError(422, 'Expected a research workspace operation with a reviewed snapshot.');
  const { action, expectedSnapshot, fields } = value;
  const template = action === 'create_template' || action === 'update_template';
  const key = template ? 'templateId' : 'caseId';
  const expectedKeys = template ? 'action,expectedSnapshot,fields,templateId' : 'action,caseId,expectedSnapshot,fields';
  if (Object.keys(value).sort().join(',') !== expectedKeys) {
    throw new ResearchRequestError(422, 'Expected a research workspace operation with a reviewed snapshot.');
  }
  if (!template && action !== 'create_case' && action !== 'update_case' && action !== 'add_evidence') {
    throw new ResearchRequestError(422, 'Unsupported research workspace operation.');
  }
  const id = value[key];
  const create = action === 'create_case' || action === 'create_template';
  if (expectedSnapshot !== null && (typeof expectedSnapshot !== 'string' || !/^[\da-f]{64}$/.test(expectedSnapshot))) throw new ResearchRequestError(422, 'Invalid case snapshot.');
  if (create ? id !== null : typeof id !== 'string' || !/^[\w.:-]{1,128}$/.test(id)) throw new ResearchRequestError(422, 'Invalid record identifier.');
  const limits: Record<string, number> = template ? schema.templateLimits : action === 'add_evidence' ? schema.evidenceLimits : schema.caseLimits;
  if (!object(fields)) throw new ResearchRequestError(422, 'The edit contains unsupported fields.');
  if (action === 'add_evidence' && Object.hasOwn(fields, 'artifact') && Object.hasOwn(fields, 'capture')) {
    throw new ResearchRequestError(422, 'Save the diagnostic capture and registered artifact as separate observations.');
  }
  const normalized: Record<string, string> = {};
  for (const [name, field] of Object.entries(fields)) {
    if (action === 'add_evidence' && (name === 'artifact' || name === 'capture' || name === 'evidenceRelationships')) continue;
    if (!Object.hasOwn(limits, name) || typeof field !== 'string' || [...field].length > limits[name]) {
      throw new ResearchRequestError(422, 'The edit contains an unsupported or overly long field.');
    }
    normalized[name] = name === 'raw' ? field : field.trim();
  }
  return { action, id, key, expectedSnapshot, fields: normalized,
    artifact: action === 'add_evidence' ? fields.artifact : undefined, capture: action === 'add_evidence' ? fields.capture : undefined,
    evidenceRelationships: action === 'add_evidence' ? fields.evidenceRelationships : undefined };
}

async function appendEvidence(consoleCase: ConsoleCase, fields: Record<string, string>, timestamp: string, artifactInput: unknown, captureInput: unknown, relationshipInput: unknown, bucket: ArtifactBucket | undefined) {
  if (!fields.title || !schema.entryKinds.includes(fields.kind)) throw new ResearchRequestError(422, 'Evidence needs a title and a supported record type.');
  if (!schema.classifications.includes(fields.classification)) throw new ResearchRequestError(422, 'Select the evidence classification.');
  for (const [name, width] of [['code', 8], ['sequence', 4]] as const) {
    if (fields[name] && !normalizeHex(fields[name], width)) throw new ResearchRequestError(422, `${name} must contain ${width} hexadecimal digits.`);
  }
  const supersedes = fields.supersedes ?? '';
  if (supersedes && (!consoleCase.entries.some(entry => entry.id === supersedes) || consoleCase.entries.some(entry => entry.supersedes === supersedes))) {
    throw new ResearchRequestError(422, 'Select the latest evidence revision from this console case.');
  }
  const entry: Entries = { ...Object.fromEntries(Object.keys(schema.evidenceLimits).map(name => [name, ''])), ...fields,
    id: crypto.randomUUID().replaceAll('-', ''), supersedes, code: fields.code ?? '', sequence: fields.sequence ?? '', at: timestamp, links: [] };
  if (artifactInput !== undefined) {
    let artifact: ArtifactMetadata;
    try {
      artifact = validateArtifact(artifactInput, consoleCase.entries);
    } catch (error) {
      throw new ResearchRequestError(422, error instanceof Error ? error.message : 'The artifact metadata is invalid.');
    }
    if (artifact.storage === 'shared') await requireStoredArtifact(bucket, artifact);
    entry.artifact = artifact;
    if (artifact.parent) entry.links.push(artifact.parent.entryId);
  }
  if (captureInput !== undefined) {
    try {
      entry.capture = await validateDiagnosticCapture(captureInput, fields.raw ?? '', fields.kind);
    } catch (error) {
      throw new ResearchRequestError(422, error instanceof Error ? error.message : 'The diagnostic capture is invalid.');
    }
  }
  if (relationshipInput !== undefined) {
    try {
      const relationships = validateEvidenceRelationships(relationshipInput, consoleCase.entries);
      if (relationships.length) {
        entry.evidenceRelationships = relationships;
        entry.links = [...new Set([...entry.links, ...relationships.map(relationship => relationship.entryId)])];
      }
    } catch (error) {
      throw new ResearchRequestError(422, error instanceof Error ? error.message : 'The evidence relationships are invalid.');
    }
  }
  consoleCase.entries.push(entry);
  return entry;
}

export async function writeHostedWorkspace(database: ResearchDatabase, request: unknown, actor: string, bucket?: ArtifactBucket) {
  const { action, id, key, expectedSnapshot, fields, artifact, capture, evidenceRelationships } = parseCommand(request);
  const db = database.withSession('first-primary');
  const source = await db.prepare(`SELECT (SELECT sha256 FROM current_snapshot) AS active,
    (SELECT CAST(raw AS TEXT) FROM backups WHERE sha256=(SELECT sha256 FROM current_snapshot)) AS raw`)
    .first<{ active: string | null; raw: string | null }>();
  if (!source) throw new Error('Research database head is missing.');
  if (source.active !== expectedSnapshot) throw new ResearchRequestError(409, stale);
  if (source.active && (source.raw === null || await fingerprint(bytes(source.raw)) !== source.active)) throw new Error('Research archive integrity check failed.');
  const backup: Backup = source.raw ? JSON.parse(source.raw) : { format: backupFormat, data: { cases: [], components: [], templates: [] } };
  if (backup.format !== backupFormat) throw new Error('Unsupported case backup format.');
  const timestamp = new Date().toISOString();
  const kind = key === 'templateId' ? 'template' : 'case';
  const newId = () => crypto.randomUUID().replaceAll('-', '');
  let ordinal: number;
  let metadata: { id: string } & Record<string, unknown>;
  let appended: { entry: Entries; ordinal: number } | undefined;
  const noChange = () => ({ [key]: id, caseSnapshot: source.active, entryId: null, changed: false });
  if (kind === 'template') {
    const templates = (backup.data.templates ??= []);
    const index = templates.findIndex(template => template.id === id);
    if (action === 'create_template') {
      if (!fields.name) throw new ResearchRequestError(422, 'A case template needs a name.');
      const template = { ...fields, name: fields.name, id: newId(), created: timestamp, updated: timestamp };
      ordinal = templates.length;
      templates.push(template);
      metadata = template;
    } else {
      const template = templates[index];
      if (!template) throw new ResearchRequestError(404, 'The case template is unavailable.');
      if (!(fields.name ?? template.name)) throw new ResearchRequestError(422, 'A case template needs a name.');
      if (Object.entries(fields).every(([name, value]) => (template[name] ?? '') === value)) return noChange();
      Object.assign(template, fields, { updated: timestamp });
      ordinal = index;
      metadata = template;
    }
  } else {
    const cases = backup.data.cases;
    ordinal = cases.findIndex(record => record.id === id && !record.reference);
    let consoleCase = cases[ordinal];
    if (action === 'create_case') {
      if (!fields.title) throw new ResearchRequestError(422, 'A console case needs a title.');
      consoleCase = { ...fields, title: fields.title, id: newId(), created: timestamp, updated: timestamp, entries: [] };
      ordinal = cases.length;
      cases.push(consoleCase);
    } else {
      if (!consoleCase) throw new ResearchRequestError(404, 'The console case is unavailable or is a firmware reference.');
      if (action === 'update_case') {
        if (!(fields.title ?? consoleCase.title)) throw new ResearchRequestError(422, 'A console case needs a title.');
        if (Object.entries(fields).every(([name, value]) => (consoleCase[name] ?? '') === value)) return noChange();
        Object.assign(consoleCase, fields);
      } else {
        const entry = await appendEvidence(consoleCase, fields, timestamp, artifact, capture, evidenceRelationships, bucket);
        appended = { entry, ordinal: consoleCase.entries.length - 1 };
      }
      consoleCase.updated = timestamp;
    }
    const { entries: _, ...caseMetadata } = consoleCase;
    metadata = caseMetadata;
  }

  const result = { [key]: metadata.id, entryId: appended?.entry.id ?? null };
  backup.norStudioChange = { action, ...result, previousSnapshot: source.active, at: timestamp, actor };
  const raw = bytes(JSON.stringify(backup));
  if (raw.length + 128 >= 2_000_000) throw new ResearchRequestError(413, 'The case archive exceeds the hosted database row limit.');
  const snapshot = await fingerprint(raw);
  const body = canonicalCaseRecord(metadata);
  const revision = await fingerprint(bytes(body));
  const insertRevision = 'INSERT INTO record_revisions VALUES (?,?,?,?,?,?) ON CONFLICT(kind, source_id, revision) DO NOTHING';
  const statements = [
    // A stale head produces a NULL primary key and aborts the complete D1 batch.
    db.prepare(`INSERT INTO backups VALUES (CASE WHEN (SELECT sha256 FROM current_snapshot) IS ? THEN ? ELSE NULL END,?,?)`)
      .bind(source.active, snapshot, backupFormat, raw.buffer),
    db.prepare(insertRevision).bind(kind, metadata.id, revision, body, null, null),
    db.prepare('INSERT INTO snapshot_records VALUES (?,?,?,?,NULL,NULL,?)').bind(snapshot, kind, metadata.id, revision, ordinal),
    db.prepare(`INSERT INTO snapshot_records
      SELECT ?,kind,source_id,revision,parent_kind,parent_id,ordinal FROM snapshot_records
      WHERE snapshot=? AND NOT (kind=? AND source_id=?)`).bind(snapshot, source.active, kind, metadata.id),
    db.prepare(`INSERT INTO evidence_links
      SELECT ?,entry_kind,entry_id,relation,ordinal,source_value,target_kind,target_id FROM evidence_links WHERE snapshot=?`).bind(snapshot, source.active),
  ];
  if (appended) {
    const { entry } = appended;
    const entryBody = canonicalCaseRecord(entry);
    const entryRevision = await fingerprint(bytes(entryBody));
    statements.push(
      db.prepare(insertRevision).bind('entry', entry.id, entryRevision, entryBody, normalizeHex(entry.code, 8) ?? null, normalizeHex(entry.sequence, 4) ?? null),
      db.prepare("INSERT INTO snapshot_records VALUES (?,'entry',?,?,'case',?,?)")
        .bind(snapshot, entry.id, entryRevision, metadata.id, appended.ordinal),
    );
    if (entry.supersedes) statements.push(
      db.prepare("INSERT INTO evidence_links VALUES (?,'entry',?,'supersedes',0,?,'entry',?)")
        .bind(snapshot, entry.id, entry.supersedes, entry.supersedes),
    );
    for (const [ordinal, target] of entry.links.entries()) statements.push(
      db.prepare("INSERT INTO evidence_links VALUES (?,'entry',?,'related',?,?,'entry',?)")
        .bind(snapshot, entry.id, ordinal, target, target),
    );
  }
  statements.push(db.prepare("INSERT INTO migration_history(action,previous,active) VALUES ('import',?,?)").bind(source.active, snapshot));
  try {
    await db.batch(statements);
  } catch (error) {
    const latest = await database.withSession('first-primary').prepare('SELECT sha256 FROM current_snapshot').first<{ sha256: string }>();
    if ((latest?.sha256 ?? null) !== source.active) throw new ResearchRequestError(409, stale);
    throw error;
  }
  return { ...result, caseSnapshot: snapshot, changed: true };
}
