import {
  codeRange, communityCaseStatuses, communityId, communityPageSize, communityPhotoPath, comparisonModes, recordedBoard, recordedCode,
  recordedSequence, recordKinds, repairResults, communityUartBatchLimit, type CommunityCase, type CommunityCaseMatchPage, type CommunityComparison, type CommunityEvidenceHit, type ComparisonMode,
  type CommunityMeasurementHit, type CommunityRecord, type CommunityRepairHit, type MeasurementReading,
} from './contract';
import { validateMeasurementReadings } from '../research/measurement';
import { benchRecordLimit, readBenchCase, type StoredBenchRecord } from '../research/bench-comparison';

import { CommunityError, field, response, type CommunityEnvironment, type CommunitySession } from './http';
import { accountAction, accountStatus, requireContributor } from './auth';
import { changeComment, commentsPage, communitySitekey, dismissReport, fileReport, moderate, moderationQueue, removeCase, submitComment } from './moderation';
import { discardUnpublishedPhotos, readCommunityPhoto, readPhotoSubmission, storeSubmissionPhotos } from './photos';
export type { CommunityEnvironment } from './http';

const caseColumns = 'c.id, c.title, c.board, c.model, c.symptoms, c.status, c.created_at AS createdAt';
const recordCount = '(SELECT COUNT(*) FROM community_records WHERE case_id = c.id AND hidden = 0) AS records';
const maxRecordBody = 16_384;
const maxUartBatchBody = 32_768;
const pageSize = communityPageSize;
const boardMatches = "UPPER(REPLACE(REPLACE(TRIM(c.board), ' ', ''), '-', '')) = ?";
const lastDiagnostic = "FROM community_records r WHERE r.case_id = c.id AND r.hidden = 0 AND (r.code <> '' OR r.sequence <> '') ORDER BY r.created_at DESC, r.id DESC LIMIT 1";

function voterCookie(request: Request) {
  const voter = request.headers.get('Cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith('cst_voter='))?.slice('cst_voter='.length);
  return voter && communityId.test(voter) ? voter : null;
}

async function readInput(request: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
    throw new CommunityError('Expected JSON.', 415);
  }
  const contentLength = Number(request.headers.get('Content-Length'));
  if (contentLength > maxUartBatchBody) throw new CommunityError('The submission is too long.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new CommunityError('The submission is empty.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > maxUartBatchBody) throw new CommunityError('The submission is too long.', 413);
      text += decoder.decode(chunk.value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CommunityError('Expected a submission object.');
    const submission = data as Record<string, unknown>;
    if (submission.action !== 'uart-batch' && submission.action !== 'uart-case' && Math.max(size, contentLength || 0) > maxRecordBody) {
      throw new CommunityError('The submission is too long.', 413);
    }
    return submission;
  } catch (error) {
    if (Math.max(size, contentLength || 0) > maxRecordBody) throw new CommunityError('The submission is too long.', 413);
    if (error instanceof CommunityError) throw error;
    throw new CommunityError('The submission could not be read.');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function markdownSource(value: string) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.origin === 'https://github.com' && !url.username && !url.password && !url.search
      && /^\/[\w.-]+\/[\w.-]+\/blob\/[^/]+\/.+\.md$/i.test(url.pathname)
      && (!url.hash || /^#[-\w]+$/.test(url.hash))) return url.href;
  } catch { /* report invalid source below */ }
  throw new CommunityError('Use a GitHub link to a Markdown file.');
}

function measurementReadings(data: Record<string, unknown>, kind: string): MeasurementReading[] {
  if (data.measurements === undefined) return [];
  try {
    return validateMeasurementReadings(data.measurements, kind === 'measurement');
  } catch (error) {
    throw new CommunityError((error as Error).message);
  }
}

function uartTemperature(data: Record<string, unknown>, kind: string, key: string, label: string) {
  const value = data[key];
  if (value === undefined || value === null) return undefined;
  if (kind !== 'log' || typeof value !== 'number' || !Number.isFinite(value) || value < -273.15 || value > 255.99) {
    throw new CommunityError(`Check the ${label} temperature in °C.`);
  }
  return value;
}

function diagnosticFields(data: Record<string, unknown>, kind: string) {
  const code = field(data, 'code', 10).replace(/^0x/i, '').toUpperCase();
  if (code && !/^[\dA-F]{8}$/.test(code)) throw new CommunityError('Enter an eight-digit error code.');
  const sequence = field(data, 'sequence', 6).replace(/^0x/i, '').toUpperCase();
  if (sequence && !/^[\dA-F]{4}$/.test(sequence)) throw new CommunityError('Enter a four-digit hexadecimal PSQ step.');
  return { code, sequence, socTemperatureC: uartTemperature(data, kind, 'socTemperatureC', 'SoC'),
    ambientTemperatureC: uartTemperature(data, kind, 'ambientTemperatureC', 'ambient') };
}

function evidenceRelationship(data: Record<string, unknown>) {
  const relatedId = field(data, 'relatedId', 36);
  const relation = field(data, 'relation', 16);
  if (relatedId ? !communityId.test(relatedId) || !['supports', 'contradicts'].includes(relation) : relation) {
    throw new CommunityError('Check the evidence relationship.');
  }
  return { relatedId: relatedId || null, relation };
}

function uartDiagnostics(data: Record<string, unknown>) {
  if (!Array.isArray(data.records) || data.records.length < 1 || data.records.length > communityUartBatchLimit) {
    throw new CommunityError(`Select 1 to ${communityUartBatchLimit} UART records.`);
  }
  return data.records.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new CommunityError('Check the selected UART records.');
    const diagnostic = diagnosticFields(row, 'log');
    if (!recordedCode(diagnostic.code)) throw new CommunityError('Each UART record needs an error code.');
    if (diagnostic.sequence === 'FFFF') diagnostic.sequence = '';
    const title = `UART / EMC ${diagnostic.code}${diagnostic.sequence ? ` · PSQ ${diagnostic.sequence}` : ''}`;
    return { title, ...diagnostic };
  });
}

function caseFields(data: Record<string, unknown>) {
  const status = field(data, 'status', 24) || 'Open';
  if (!communityCaseStatuses.some(value => value === status)) throw new CommunityError('Choose a valid case status.');
  return { title: field(data, 'title', 160, true), board: field(data, 'board', 48),
    model: field(data, 'model', 48), symptoms: field(data, 'symptoms', 2500, true),
    status, edition: field(data, 'edition', 48), boardNotes: field(data, 'boardNotes', 2500),
    source: markdownSource(field(data, 'source', 640)) };
}

async function uartSubmissionId(key: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hex = Array.from(new Uint8Array(bytes).slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20)}`;
}

async function queueUartCase(db: CommunitySession, data: Record<string, unknown>, time: string, contributor: string,
  env: CommunityEnvironment, files: File[]) {
  const id = field(data, 'requestId', 36, true);
  if (!communityId.test(id)) throw new CommunityError('Check the UART case submission.');
  const metadata = caseFields(data);
  const records = await Promise.all(uartDiagnostics(data).map(async (record, index) =>
    ({ id: await uartSubmissionId(`new-case/${id}/${index}`), ...record })));
  const photoIds = await storeSubmissionPhotos(env, id, files);
  const payload = JSON.stringify({ ...metadata, uartRecords: records, ...(photoIds.length ? { photoIds } : {}) });
  await db.prepare(`INSERT INTO community_submissions(id,action,payload,created_at,contributor_id) VALUES (?,'case',?,?,?)
    ON CONFLICT(id) DO NOTHING`).bind(id, payload, time, contributor).run();
  const saved = await db.prepare(`SELECT id FROM community_submissions WHERE id=? AND action='case' AND payload=? AND contributor_id=?`)
    .bind(id, payload, contributor).first();
  if (!saved) throw new CommunityError('This case reference already has a different submission.', 409);
  return response({ id, count: records.length, status: 'pending' }, 202);
}

async function queueUartBatch(db: CommunitySession, data: Record<string, unknown>, time: string, contributor: string) {
  const caseId = field(data, 'caseId', 36, true);
  const requestId = field(data, 'requestId', 36, true);
  if (!communityId.test(caseId) || !communityId.test(requestId)) throw new CommunityError('Check the case and UART batch.');
  const notes = field(data, 'notes', 3500);
  const source = markdownSource(field(data, 'source', 640));
  const relationship = evidenceRelationship(data);
  const diagnostics = uartDiagnostics(data);
  // A stable request ID makes a retry safe after a lost response. The payload check below binds each ID to its original data.
  const rows = await Promise.all(diagnostics.map(async ({ title, ...diagnostic }, index) => {
    const id = await uartSubmissionId(`${caseId}/${requestId}/${index}`);
    return { id, payload: { kind: 'log', title, notes, source, ...relationship, ...diagnostic,
      batchId: requestId, batchPosition: index + 1, batchSize: diagnostics.length } };
  }));
  const entries = JSON.stringify(rows);
  await db.prepare(`
    INSERT INTO community_submissions(id,action,case_id,payload,created_at,contributor_id)
    SELECT item.value->>'id','record',c.id,item.value->'payload',?,?
    FROM community_cases c, json_each(?) item
    WHERE c.id = ? AND c.hidden = 0
      AND (? IS NULL OR EXISTS (SELECT 1 FROM community_records r WHERE r.id=? AND r.case_id=c.id AND r.hidden=0))
      AND NOT EXISTS (SELECT 1 FROM json_each(?) chosen JOIN community_submissions saved ON saved.id=chosen.value->>'id'
        WHERE saved.case_id IS NOT c.id OR saved.action <> 'record' OR saved.contributor_id IS NOT ?
          OR json(saved.payload) <> json(chosen.value->'payload'))
    ON CONFLICT(id) DO NOTHING
  `).bind(time, contributor, entries, caseId, relationship.relatedId, relationship.relatedId, entries, contributor).run();
  const saved = await db.prepare(`SELECT COUNT(*) AS count FROM json_each(?) item
    JOIN community_submissions s ON s.id=item.value->>'id' AND json(s.payload)=json(item.value->'payload')
    WHERE s.action='record' AND s.case_id=? AND s.contributor_id=?`).bind(entries, caseId, contributor).first<{ count: number }>();
  if (saved?.count !== rows.length) throw new CommunityError('The case, related record, or batch is unavailable. Refresh and try again.', 409);
  return response({ id: requestId, count: rows.length, status: 'pending' }, 202);
}

function diagnosticFilter(params: URLSearchParams) {
  const rawCode = params.get('code');
  const rawSequence = params.get('sequence');
  const mask = params.get('mask');
  const code = recordedCode(rawCode);
  const sequence = recordedSequence(rawSequence);
  const range = code && codeRange(code, mask ?? 'FFFFFFFF');
  if (((rawCode !== null || mask !== null) && !range) || (rawSequence !== null && !sequence)) {
    throw new CommunityError('Enter a valid error code, mask, or PSQ step.');
  }

  const conditions: string[] = [];
  const values: string[] = [];
  if (range) {
    conditions.push('r.code BETWEEN ? AND ?');
    values.push(range.lower, range.upper);
  }
  if (sequence) {
    conditions.push("r.sequence <> '' AND r.sequence = ?");
    values.push(sequence);
  }
  return { conditions, values };
}

function boardFilter(params: URLSearchParams) {
  if (!params.has('board')) return null;
  const board = recordedBoard(params.get('board'));
  if (!board) throw new CommunityError('Enter a supported board revision such as EDM-044.');
  return board.replace('-', '');
}

function caseDiagnosticFilter(params: URLSearchParams) {
  const code = (params.get('code') ?? '').trim().slice(0, 10).replace(/^0x/i, '').toUpperCase();
  const sequence = (params.get('sequence') ?? '').trim().slice(0, 10).replace(/^(?:PSQ\s+)?(?:0x)?/i, '').toUpperCase();
  const conditions: string[] = [];
  const values: string[] = [];
  if (code) { conditions.push('instr(r.code, ?)'); values.push(code); }
  if (sequence) { conditions.push('instr(r.sequence, ?)'); values.push(sequence); }
  return { conditions, values };
}

const superseded = `EXISTS (
  SELECT 1 FROM community_archived_links l JOIN community_records correction ON correction.id = l.record_id
  WHERE l.target_id = r.id AND l.relation = 'supersedes' AND correction.hidden = 0 AND correction.case_id = r.case_id
)`;
const reviewedRelation = "COALESCE(NULLIF(l.reviewed_relation, ''), l.relation)";
const evidenceColumns = `r.id, r.case_id AS caseId, c.title AS caseTitle, c.board,
      CASE WHEN r.validates_repair IS NULL THEN r.kind ELSE 'validation' END AS kind, r.title,
      r.code, r.sequence, '' AS source, r.classification, r.created_at AS createdAt, ${superseded} AS superseded`;

const caseDiagnostics = `
  (SELECT json_group_array(DISTINCT r.code) FROM community_records r WHERE r.case_id=c.id AND r.hidden=0 AND r.code<>'') AS codesJson,
  (SELECT json_group_array(DISTINCT r.sequence) FROM community_records r WHERE r.case_id=c.id AND r.hidden=0 AND r.sequence<>'') AS sequencesJson`;

function decodeCaseDiagnostics<T extends { codesJson: string; sequencesJson: string }>({ codesJson, sequencesJson, ...item }: T) {
  return { ...item, codes: JSON.parse(codesJson) as string[], sequences: JSON.parse(sequencesJson) as string[] };
}

async function evidenceSearch(db: CommunitySession, params: URLSearchParams, offset: number) {
  const { conditions, values } = diagnosticFilter(params);
  const board = boardFilter(params);
  if (board) {
    conditions.push(boardMatches);
    values.push(board);
  }
  if (!conditions.length) throw new CommunityError('Enter an error code, PSQ step, or board revision to search evidence.');
  const { results } = await db.prepare(`
    SELECT ${evidenceColumns}
    FROM community_records r JOIN community_cases c ON c.id = r.case_id
    WHERE r.hidden = 0 AND c.hidden = 0 AND ${conditions.join(' AND ')}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?
  `).bind(...values, pageSize + 1, offset).all<CommunityEvidenceHit>();
  return { records: results.slice(0, pageSize), more: results.length > pageSize };
}

async function diagnosticCaseMatches(db: CommunitySession, params: URLSearchParams, offset: number): Promise<CommunityCaseMatchPage> {
  const code = recordedCode(params.get('code'));
  const step = recordedSequence(params.get('sequence'));
  if (!code || (params.has('sequence') && !step)) throw new CommunityError('Enter a valid error code and optional PSQ step.');
  const { results } = await db.prepare(`
    WITH matching AS (
      SELECT ${evidenceColumns}, CASE WHEN r.sequence = ? THEN 1 ELSE 0 END AS stepMatch
      FROM community_records r JOIN community_cases c ON c.id = r.case_id
      WHERE r.hidden = 0 AND c.hidden = 0 AND r.code = ?
    ), ranked AS (
      SELECT matching.*, ROW_NUMBER() OVER(PARTITION BY caseId ORDER BY stepMatch DESC, superseded, createdAt DESC, id DESC) AS rank
      FROM matching
    )
    SELECT * FROM ranked WHERE rank = 1 ORDER BY stepMatch DESC, superseded, createdAt DESC, id DESC LIMIT ? OFFSET ?
  `).bind(step === 'FFFF' ? null : step, code, pageSize + 1, offset).all<CommunityCaseMatchPage['records'][number] & { rank: number }>();
  return { records: results.slice(0, pageSize).map(({ rank: _rank, ...record }) => record), more: results.length > pageSize };
}

async function evidenceLibrary(db: CommunitySession, params: URLSearchParams, offset: number) {
  const q = (params.get('q') ?? '').trim().slice(0, 120).toLowerCase();
  const code = (params.get('code') ?? '').trim().slice(0, 10).replace(/^0x/i, '').toUpperCase();
  const sequence = (params.get('sequence') ?? '').trim().slice(0, 10).replace(/^(?:PSQ\s+)?(?:0x)?/i, '').toUpperCase();
  const { results } = await db.prepare(`SELECT ${evidenceColumns}
    FROM community_records r JOIN community_cases c ON c.id = r.case_id
    WHERE r.hidden = 0 AND c.hidden = 0
      AND (? = '' OR instr(lower(c.title), ?) OR instr(lower(c.board), ?) OR instr(lower(r.title), ?)
          OR instr(lower(r.notes), ?) OR instr(lower(r.classification), ?))
      AND (? = '' OR instr(r.code, ?)) AND (? = '' OR instr(r.sequence, ?))
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`)
    .bind(q,q,q,q,q,q,code,code,sequence,sequence,pageSize + 1,offset).all<CommunityEvidenceHit>();
  return { records: results.slice(0, pageSize), more: results.length > pageSize };
}

async function measurementSearch(db: CommunitySession, params: URLSearchParams, offset: number) {
  const { conditions, values } = diagnosticFilter(params);
  const board = boardFilter(params);
  const point = field({ point: params.get('point') ?? '' }, 'point', 120);
  const context = conditions.length ? `
    WITH diagnostics AS (
      SELECT r.id, r.case_id, r.kind, r.code, r.sequence, r.related_id, r.created_at
      FROM community_records r JOIN community_cases c ON c.id = r.case_id
      WHERE r.hidden = 0 AND c.hidden = 0 AND ${conditions.join(' AND ')}
    ), associations AS (
      SELECT r.id AS measurement, d.id, d.kind AS diagnosticKind, d.code, d.sequence, d.created_at,
        CASE WHEN r.id = d.id THEN 0
          WHEN r.related_id = d.id OR d.related_id = r.id OR EXISTS (
            SELECT 1 FROM community_archived_links l WHERE l.relation = 'related'
              AND ((l.record_id = r.id AND l.target_id = d.id) OR (l.record_id = d.id AND l.target_id = r.id))
          ) THEN 1 ELSE 2 END AS priority
      FROM community_records r JOIN diagnostics d ON d.case_id = r.case_id
      WHERE r.kind = 'measurement' AND r.hidden = 0
    ), matches AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY measurement ORDER BY priority, (diagnosticKind = 'log') DESC, created_at DESC, id DESC) AS rank
      FROM associations
    )` : '';
  const match = conditions.length
    ? "json_object('id', m.id, 'code', m.code, 'sequence', m.sequence, 'relation', CASE m.priority WHEN 0 THEN 'recorded' WHEN 1 THEN 'linked' ELSE 'same case' END)"
    : 'NULL';
  const { results } = await db.prepare(`
    ${context}
    SELECT ${evidenceColumns}, r.notes, r.measurements, ${match} AS diagnostic
    FROM community_records r JOIN community_cases c ON c.id = r.case_id
    ${conditions.length ? 'JOIN matches m ON m.measurement = r.id AND m.rank = 1' : ''}
    WHERE r.kind = 'measurement' AND r.hidden = 0 AND c.hidden = 0
      ${board ? `AND ${boardMatches}` : ''}
      ${point ? "AND EXISTS (SELECT 1 FROM json_each(r.measurements) reading WHERE instr(lower(reading.value->>'point'), lower(?)) > 0)" : ''}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?
  `).bind(...values, ...(board ? [board] : []), ...(point ? [point] : []), pageSize + 1, offset)
    .all<Omit<CommunityMeasurementHit, 'measurements' | 'diagnostic'> & { measurements: string; diagnostic: string | null }>();
  return { records: results.slice(0, pageSize).map(({ measurements, diagnostic, ...record }) => ({
    ...record, measurements: JSON.parse(measurements), diagnostic: diagnostic ? JSON.parse(diagnostic) : null,
  })), more: results.length > pageSize };
}

async function repairSearch(db: CommunitySession, params: URLSearchParams, offset: number) {
  const { conditions, values } = diagnosticFilter(params);
  const board = boardFilter(params);
  const result = params.get('result');
  if (result !== null && !Object.hasOwn(repairResults, result)) throw new CommunityError('Choose a valid repair result.');
  const context = conditions.length ? `
    WITH diagnostics AS (
      SELECT r.id, r.case_id, r.kind, r.title, r.code, r.sequence, r.related_id, r.relation, r.validates_repair, r.created_at
      FROM community_records r JOIN community_cases c ON c.id = r.case_id
      WHERE r.hidden = 0 AND c.hidden = 0 AND ${conditions.join(' AND ')}
    ), ties AS (
      SELECT id AS repair, id AS trace, 'direct' AS relation, 0 AS priority FROM diagnostics WHERE kind = 'repair'
      UNION ALL
      SELECT CASE WHEN l.target_id = d.id THEN l.record_id ELSE l.target_id END, d.id, ${reviewedRelation}, 1
      FROM diagnostics d JOIN community_archived_links l ON d.id IN (l.record_id, l.target_id)
      WHERE l.relation = 'related'
      UNION ALL
      SELECT CASE WHEN r.related_id = d.id THEN r.id ELSE r.related_id END, d.id, r.relation, 1
      FROM diagnostics d JOIN community_records r ON (d.id = r.related_id OR d.id = r.id)
      WHERE r.hidden = 0 AND r.related_id IS NOT NULL
      UNION ALL SELECT validates_repair, id, 'related', 1 FROM diagnostics WHERE validates_repair IS NOT NULL
    ), matches AS (
      SELECT ties.repair, ties.relation, d.id, d.title, d.code, d.sequence,
        ROW_NUMBER() OVER(PARTITION BY ties.repair ORDER BY ties.priority, d.created_at DESC, d.id DESC) AS rank
      FROM ties JOIN diagnostics d ON d.id = ties.trace
      JOIN community_records r ON r.id = ties.repair AND r.case_id = d.case_id
      WHERE r.kind='repair' AND r.hidden=0
    )
  ` : '';
  const diagnostic = conditions.length
    ? "json_object('id', m.id, 'title', m.title, 'code', m.code, 'sequence', m.sequence, 'relation', m.relation)"
    : 'NULL';
  const join = conditions.length ? 'JOIN matches m ON m.repair = r.id AND m.rank = 1' : '';
  const { results } = await db.prepare(`
    ${context}
    SELECT ${evidenceColumns}, r.repair_result AS result, r.verification, r.notes, ${diagnostic} AS linked
    FROM community_records r JOIN community_cases c ON c.id = r.case_id ${join}
    WHERE r.kind = 'repair' AND r.hidden = 0 AND c.hidden = 0 AND (? IS NULL OR r.repair_result = ?)
    ${board ? `AND ${boardMatches}` : ''}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?
  `).bind(...values, result, result, ...(board ? [board] : []), pageSize + 1, offset)
    .all<Omit<CommunityRepairHit, 'diagnostic'> & { linked: string | null }>();
  return { records: results.slice(0, pageSize).map(({ linked, ...record }) => ({
    ...record, diagnostic: linked ? JSON.parse(linked) : null,
  })), more: results.length > pageSize };
}

const comparisonRank: Record<ComparisonMode, number> = { all: -1, pair: 0, code: 1, sequence: 2 };

async function caseBenchReadings(db: CommunitySession, caseId: string) {
  const { results } = await db.prepare(`SELECT r.id, r.title, r.classification, r.created_at AS at, r.code, r.sequence,
      '' AS source, r.measurements FROM community_records r
    WHERE r.case_id = ? AND r.hidden = 0 AND r.kind = 'measurement' AND json_array_length(r.measurements) > 0
      AND NOT ${superseded}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
    .bind(caseId, benchRecordLimit + 1).all<StoredBenchRecord>();
  return readBenchCase(results);
}

async function compareEvidence(db: CommunitySession, left: string, right: string | null, mode: string, offset: number): Promise<CommunityComparison> {
  if (!communityId.test(left) || !right || !communityId.test(right) || left === right) {
    throw new CommunityError('Choose two different cases to compare.');
  }
  if (!Object.hasOwn(comparisonModes, mode)) throw new CommunityError('Choose a valid diagnostic match.');
  const rank = comparisonRank[mode as ComparisonMode];
  const { results: selected } = await db.prepare(`SELECT ${caseColumns}, ${recordCount}, c.edition, ${caseDiagnostics} FROM community_cases c
    WHERE c.id IN (?, ?) AND c.hidden = 0 ORDER BY (c.id = ?) DESC`).bind(left, right, left)
    .all<CommunityCase & { codesJson: string; sequencesJson: string }>();
  const cases = selected.map(decodeCaseDiagnostics);
  if (cases.length !== 2) throw new CommunityError('A case is unavailable.', 404);

  const [diagnostics, leftBench, rightBench] = await Promise.all([db.prepare(`
    WITH observed AS (
      SELECT r.id, r.case_id, r.code, r.sequence, r.created_at, r.title, '' AS source, r.classification, r.repair_result AS result,
        CASE WHEN r.validates_repair IS NULL THEN r.kind ELSE 'validation' END AS kind, ${superseded} AS superseded
      FROM community_records r JOIN community_cases c ON c.id = r.case_id
      WHERE r.case_id IN (?, ?) AND r.hidden = 0 AND c.hidden = 0 AND (r.code <> '' OR r.sequence <> '')
    ), shared AS (
      SELECT code, sequence, 0 AS priority FROM observed WHERE code <> '' AND sequence <> ''
      GROUP BY code, sequence HAVING COUNT(DISTINCT case_id) = 2
      UNION ALL
      SELECT code, '', 1 FROM observed WHERE code <> '' GROUP BY code HAVING COUNT(DISTINCT case_id) = 2
      UNION ALL
      SELECT '', sequence, 2 FROM observed WHERE sequence <> '' GROUP BY sequence HAVING COUNT(DISTINCT case_id) = 2
    ), matches AS (
      SELECT h.* FROM shared h WHERE h.priority = ? OR (? = -1 AND (h.priority = 0 OR NOT EXISTS (
        SELECT 1 FROM shared pair WHERE pair.priority = 0 AND (pair.code = h.code OR pair.sequence = h.sequence)
      )))
      ORDER BY h.priority, h.code, h.sequence LIMIT ? OFFSET ?
    )
    SELECT h.code, h.sequence,
      l.id AS leftRecord, r.id AS rightRecord,
      json_object('id', l.id, 'title', l.title, 'kind', l.kind, 'code', l.code, 'sequence', l.sequence, 'source', l.source,
        'classification', l.classification, 'createdAt', l.created_at, 'superseded', l.superseded, 'result', l.result) AS leftEvidence,
      json_object('id', r.id, 'title', r.title, 'kind', r.kind, 'code', r.code, 'sequence', r.sequence, 'source', r.source,
        'classification', r.classification, 'createdAt', r.created_at, 'superseded', r.superseded, 'result', r.result) AS rightEvidence
    FROM matches h
    JOIN observed l ON l.id = (SELECT o.id FROM observed o WHERE o.case_id = ? AND (h.code = '' OR o.code = h.code)
      AND (h.sequence = '' OR o.sequence = h.sequence) ORDER BY o.superseded, (o.kind = 'log') DESC, o.created_at DESC, o.id DESC LIMIT 1)
    JOIN observed r ON r.id = (SELECT o.id FROM observed o WHERE o.case_id = ? AND (h.code = '' OR o.code = h.code)
      AND (h.sequence = '' OR o.sequence = h.sequence) ORDER BY o.superseded, (o.kind = 'log') DESC, o.created_at DESC, o.id DESC LIMIT 1)
    ORDER BY h.priority, h.code, h.sequence
  `).bind(left, right, rank, rank, pageSize + 1, offset, left, right)
    .all<{ code: string; sequence: string; leftRecord: string; rightRecord: string; leftEvidence: string; rightEvidence: string }>(),
    caseBenchReadings(db, left), caseBenchReadings(db, right),
  ]);
  const { results } = diagnostics;
  return { cases: [cases[0], cases[1]], bench: [leftBench, rightBench], more: results.length > pageSize,
    shared: results.slice(0, pageSize).map(({ leftEvidence, rightEvidence, ...row }) => ({
      ...row, leftEvidence: JSON.parse(leftEvidence), rightEvidence: JSON.parse(rightEvidence),
    })),
  };
}

export async function communityRequest(request: Request, env: CommunityEnvironment) {
  const url = new URL(request.url);
  const { searchParams, origin } = url;
  if (request.method !== 'GET' && request.method !== 'POST') {
    return response({ error: 'Expected GET or POST.' }, 405, { Allow: 'GET, POST' });
  }
  if (request.method === 'POST' && request.headers.get('Origin') !== origin) {
    return response({ error: 'Submit from this site.' }, 403);
  }
  if (!env.COMMUNITY_DB) return response({ error: 'Community research is unavailable.' }, 503);
  const db = env.COMMUNITY_DB.withSession('first-primary');
  const voter = voterCookie(request);
  try {
    if (url.pathname.startsWith(communityPhotoPath)) {
      if (request.method !== 'GET') return response({ error: 'Expected GET.' }, 405, { Allow: 'GET' });
      return await readCommunityPhoto(request, url, db, env);
    }
    if (request.method === 'GET') {
      let offset = Number(searchParams.get('offset') ?? '0');
      if (!Number.isInteger(offset) || offset < 0 || offset > 30_000) throw new CommunityError('Invalid page.');
      if (searchParams.get('view') === 'account') return response(await accountStatus(request, db));
      if (searchParams.get('view') === 'moderation') return response(await moderationQueue(request, db));
      if (searchParams.get('view') === 'comments') return response(await commentsPage(request, db, env, searchParams.get('case') ?? '', offset));
      if (searchParams.get('view') === 'evidence') return response(await evidenceSearch(db, searchParams, offset));
      if (searchParams.get('view') === 'case-matches') return response(await diagnosticCaseMatches(db, searchParams, offset));
      if (searchParams.get('view') === 'library') return response(await evidenceLibrary(db, searchParams, offset));
      if (searchParams.get('view') === 'repairs') return response(await repairSearch(db, searchParams, offset));
      if (searchParams.get('view') === 'measurements') return response(await measurementSearch(db, searchParams, offset));
      if (searchParams.get('view') === 'case-links') {
        const ids = (searchParams.get('ids') ?? '').split(',');
        if (ids.length > 40 || ids.some(id => !communityId.test(id))) throw new CommunityError('Check the related case IDs.');
        const cases = await db.prepare(`SELECT id,title FROM community_cases WHERE hidden=0
          AND id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC,id DESC`).bind(JSON.stringify(ids)).all();
        return response({ cases: cases.results });
      }
      if (searchParams.get('view') === 'status') {
        await db.prepare('SELECT id FROM community_cases LIMIT 1').first();
        return response({ connected: true });
      }
      const left = searchParams.get('compare');
      if (left !== null) return response(await compareEvidence(db, left, searchParams.get('with'), searchParams.get('match') ?? 'all', offset));
      const id = searchParams.get('case');
      if (id !== null) {
        if (!communityId.test(id)) throw new CommunityError('Case not found.', 404);
        const found = await db.prepare(`SELECT ${caseColumns}, ${recordCount}, c.edition, c.board_notes AS boardNotes,
          (SELECT r.code ${lastDiagnostic}) AS code, (SELECT r.sequence ${lastDiagnostic}) AS sequence
          FROM community_cases c WHERE c.id = ? AND c.hidden = 0`)
          .bind(id).first<CommunityCase>();
        if (!found) throw new CommunityError('Case not found.', 404);
        const focusRecord = searchParams.get('record');
        if (focusRecord !== null) {
          if (!communityId.test(focusRecord)) throw new CommunityError('Evidence record not found.', 404);
          const position = await db.prepare(`
            SELECT (SELECT COUNT(*) FROM community_records r WHERE r.case_id = target.case_id AND r.hidden = 0
              AND (r.created_at, r.id) > (target.created_at, target.id)) AS position
            FROM community_records target WHERE target.id = ? AND target.case_id = ? AND target.hidden = 0
          `).bind(focusRecord, id).first<{ position: number }>();
          if (!position) throw new CommunityError('Evidence record not found.', 404);
          offset = Math.floor(position.position / pageSize) * pageSize;
        }
        const { results } = await db.prepare(`
          SELECT r.id, CASE WHEN r.validates_repair IS NULL THEN r.kind ELSE 'validation' END AS kind,
            r.title, r.notes, r.code, r.sequence, '' AS source, r.classification, related.id AS relatedId,
            r.soc_temperature_c AS socTemperatureC, r.ambient_temperature_c AS ambientTemperatureC,
            related.title AS relatedTitle, r.relation, r.created_at AS createdAt, ${superseded} AS superseded,
            r.repair_result AS result, r.verification, r.measurements, validated.id AS validatesRepair, validated.title AS validatesTitle,
            (SELECT json_group_array(id ORDER BY position) FROM community_photo_publications WHERE record_id=r.id) AS photos,
            (SELECT json_group_array(json_object('id', item.id, 'title', item.title, 'result', item.repair_result))
              FROM (SELECT v.id, v.title, v.repair_result FROM community_records v
                WHERE v.validates_repair = r.id AND v.hidden = 0
                ORDER BY v.created_at DESC, v.id DESC LIMIT 5) item) AS tests,
            (SELECT json_group_array(json_object('id', item.id, 'title', item.title, 'relation', item.relation, 'direction', item.direction))
              FROM (
                SELECT target.id, target.title, ${reviewedRelation} AS relation, 'outgoing' AS direction
                FROM community_archived_links l JOIN community_records target ON target.id = l.target_id
                WHERE l.record_id = r.id AND target.hidden = 0 AND target.case_id = r.case_id
                UNION ALL
                SELECT source.id, source.title, ${reviewedRelation}, 'incoming'
                FROM community_archived_links l JOIN community_records source ON source.id = l.record_id
                WHERE l.target_id = r.id AND source.hidden = 0 AND source.case_id = r.case_id
                ORDER BY direction DESC, id, relation
              ) item) AS linked,
            (SELECT COUNT(*) FROM community_repair_votes WHERE record_id = r.id) AS votes,
            EXISTS(SELECT 1 FROM community_repair_votes WHERE record_id = r.id AND voter = ?) AS voted
          FROM community_records r LEFT JOIN community_records related ON related.id = r.related_id AND related.hidden = 0
          LEFT JOIN community_records validated ON validated.id = r.validates_repair AND validated.hidden = 0
          WHERE r.case_id = ? AND r.hidden = 0 ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?
        `).bind(voter, id, pageSize + 1, offset)
          .all<Omit<CommunityRecord, 'archiveLinks' | 'validations' | 'measurements'> & { linked: string; tests: string; measurements: string; photos: string }>();
        const diagnosis = await db.prepare(`
          SELECT r.title, r.notes FROM community_records r WHERE r.case_id = ? AND r.kind = 'diagnosis' AND r.hidden = 0
            AND NOT ${superseded}
          ORDER BY r.created_at DESC, r.id DESC LIMIT 1
        `).bind(id).first();
        const records = results.slice(0, pageSize).map(({ linked, tests, measurements, photos, ...record }) => ({
          ...record, archiveLinks: JSON.parse(linked), validations: JSON.parse(tests), measurements: JSON.parse(measurements), photoIds: JSON.parse(photos),
        }));
        const casePhotos = await db.prepare('SELECT id FROM community_photo_publications WHERE case_id=? AND record_id IS NULL ORDER BY position')
          .bind(id).all<{ id: string }>();
        return response({ case: found, diagnosis, records, more: results.length > pageSize, offset, focusRecord,
          photoIds: casePhotos.results.map(photo => photo.id), reportSitekey: communitySitekey(env, request) });
      }
      const term = (searchParams.get('q') ?? '').trim().slice(0, 120).toLowerCase();
      const caseView = searchParams.get('view') === 'cases';
      const { conditions, values } = caseView ? caseDiagnosticFilter(searchParams) : diagnosticFilter(searchParams);
      const board = caseView ? (searchParams.get('board') ?? '').trim().slice(0, 12).toUpperCase() : boardFilter(searchParams);
      const status = searchParams.get('status');
      if (status && !communityCaseStatuses.some(value => value === status)) throw new CommunityError('Choose a valid case status.');
      const queryRecordMatch = `EXISTS(SELECT 1 FROM community_records r WHERE r.case_id = c.id AND r.hidden = 0 AND
        (instr(lower(r.title), ?) OR instr(lower(r.notes), ?) OR r.code = NULLIF(?, '') OR r.sequence = NULLIF(?, '')))`;
      const searchCaseMatch = `(? = '' OR instr(lower(c.title), ?) OR instr(lower(c.board), ?)
        OR instr(lower(c.model), ?) OR instr(lower(c.symptoms), ?) OR instr(lower(c.board_notes), ?) OR ${queryRecordMatch})`;
      const query = [term, term, term, term, term, term, term, term, recordedCode(term), recordedSequence(term)];
      const { results } = await db.prepare(`
        SELECT ${caseColumns}, ${recordCount}, COUNT(*) OVER() AS matching, c.edition, ${caseDiagnostics},
          (SELECT r.code ${lastDiagnostic}) AS code, (SELECT r.sequence ${lastDiagnostic}) AS sequence
        FROM community_cases c WHERE c.hidden = 0 AND ${searchCaseMatch}
        ${board ? (caseView ? 'AND instr(upper(c.board), ?)' : `AND ${boardMatches}`) : ''}
        ${status ? 'AND c.status = ?' : ''}
        ${conditions.length ? `AND EXISTS(SELECT 1 FROM community_records r WHERE r.case_id = c.id AND r.hidden = 0 AND ${conditions.join(' AND ')})` : ''}
        ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?
      `).bind(...query, ...(board ? [board] : []), ...(status ? [status] : []), ...values, pageSize + 1, offset)
        .all<CommunityCase & { matching: number; codesJson: string; sequencesJson: string }>();
      const counts = await db.prepare(`
        SELECT (SELECT COUNT(*) FROM community_cases WHERE hidden = 0) AS cases, COUNT(*) AS records,
          COUNT(*) FILTER(WHERE r.kind = 'repair') AS repairs
        FROM community_records r JOIN community_cases c ON c.id = r.case_id
        WHERE r.hidden = 0 AND c.hidden = 0
      `).first();
      const matching = results[0]?.matching ?? 0;
      const cases = results.slice(0, pageSize).map(({ matching: _matching, ...item }) => decodeCaseDiagnostics(item));
      const extras = searchParams.get('view') === 'overview' ? await overviewDetails(db) : {};
      return response({ cases, counts, matching, more: results.length > pageSize, ...extras });
    }

    const client = request.headers.get('CF-Connecting-IP') ?? 'loopback';
    if (!env.COMMUNITY_LIMIT) throw new CommunityError('Submissions are unavailable.', 503);
    if (!(await env.COMMUNITY_LIMIT.limit({ key: client })).success) {
      return response({ error: 'Too many submissions. Try again in a minute.' }, 429, { 'Retry-After': '60' });
    }
    const multipart = /^multipart\/form-data\b/i.test(request.headers.get('Content-Type') ?? '');
    const uploader = multipart ? await requireContributor(request, db) : null;
    const { data, photos } = multipart ? await readPhotoSubmission(request) : { data: await readInput(request), photos: [] };
    const action = field(data, 'action', 16, true);
    if (multipart && !['case', 'record', 'uart-case'].includes(action)) throw new CommunityError('Photos can be attached to cases and research records.');
    if (['sign-in','sign-up','sign-out','owner-verify'].includes(action)) return await accountAction(request, db, env, action, data);
    if (action === 'comment') return await submitComment(request, db, env, data);
    if (action === 'edit-comment' || action === 'remove-comment') return await changeComment(request, db, data, action === 'remove-comment');
    if (action === 'remove-case') return await removeCase(request, db, data);
    if (action === 'report') return await fileReport(request, db, env, data);
    if (action === 'dismiss-report') return await dismissReport(request, db, data);
    if (action === 'moderate') return await moderate(request, db, env, data);
    if (!['case','record','uart-batch','uart-case','vote'].includes(action)) throw new CommunityError('Unknown submission.');
    const contributor = action === 'vote' ? '' : (uploader ?? await requireContributor(request, db)).id;
    const id = crypto.randomUUID();
    const time = new Date().toISOString();
    if (action === 'uart-batch') return await queueUartBatch(db, data, time, contributor);
    if (action === 'uart-case') return await queueUartCase(db, data, time, contributor, env, photos);
    if (action === 'case') {
      const payload = caseFields(data);
      const photoIds = await storeSubmissionPhotos(env, id, photos);
      await db.prepare("INSERT INTO community_submissions(id,action,payload,created_at,contributor_id) VALUES (?,'case',?,?,?)")
        .bind(id, JSON.stringify({ ...payload, ...(photoIds.length ? { photoIds } : {}) }), time, contributor).run();
      return response({ id, status: 'pending' }, 202);
    }
    if (action === 'record') {
      const caseId = field(data, 'caseId', 36, true);
      const kind = field(data, 'kind', 16, true);
      if (!communityId.test(caseId) || !Object.hasOwn(recordKinds, kind)) throw new CommunityError('Check the case and record type.');
      const isValidation = kind === 'validation';
      const repair = field(data, 'repairId', 36);
      const outcome = field(data, 'result', 16);
      const verification = field(data, 'verification', 1500);
      if ((outcome && (!Object.hasOwn(repairResults, outcome) || !['repair', 'validation'].includes(kind)))
        || (isValidation && (!communityId.test(repair) || !outcome || outcome === 'pending' || !verification))
        || (!isValidation && repair) || (verification && !['repair', 'validation'].includes(kind))) {
        throw new CommunityError('Check the repair result and validation details.');
      }
      const diagnostic = diagnosticFields(data, kind);
      const { code, sequence, socTemperatureC, ambientTemperatureC } = diagnostic;
      const { relatedId, relation } = evidenceRelationship(data);
      const measurements = measurementReadings(data, kind);
      const hasUartDetails = kind === 'log' && (recordedCode(code) || (sequence && sequence !== 'FFFF')
        || socTemperatureC !== undefined || ambientTemperatureC !== undefined);
      const payload = { kind, title: field(data, 'title', 160, true), notes: field(data, 'notes', 3500, !measurements.length && !hasUartDetails && !photos.length),
        ...diagnostic, source: markdownSource(field(data, 'source', 640)), relatedId, relation,
        result: outcome, verification, repairId: repair || null, measurements };
      const photoIds = await storeSubmissionPhotos(env, id, photos);
      const result = await db.prepare(`
        INSERT INTO community_submissions(id,action,case_id,payload,created_at,contributor_id)
        SELECT ?,'record',c.id,?,?,? FROM community_cases c WHERE c.id = ? AND c.hidden = 0
          AND (? IS NULL OR EXISTS (SELECT 1 FROM community_records r WHERE r.id = ? AND r.case_id = c.id AND r.hidden = 0))
          AND (? IS NULL OR EXISTS (SELECT 1 FROM community_records r WHERE r.id = ? AND r.case_id = c.id AND r.hidden = 0 AND r.kind='repair'))
      `).bind(id, JSON.stringify({ ...payload, ...(photoIds.length ? { photoIds } : {}) }), time, contributor,
        caseId, relatedId || null, relatedId || null, repair || null, repair || null).run();
      if (!result.meta.changes) {
        await discardUnpublishedPhotos(env, photoIds);
        throw new CommunityError('The case or related record is unavailable.', 404);
      }
      return response({ id, status: 'pending' }, 202);
    }

    const recordId = field(data, 'recordId', 36, true);
    if (!communityId.test(recordId) || typeof data.voted !== 'boolean') throw new CommunityError('Check the repair vote.');
    const repair = await db.prepare(`
      SELECT r.id FROM community_records r JOIN community_cases c ON c.id = r.case_id
      WHERE r.id = ? AND r.kind = 'repair' AND r.hidden = 0 AND c.hidden = 0
    `).bind(recordId).first();
    if (!repair) throw new CommunityError('Repair not found.', 404);
    const key = voter ?? crypto.randomUUID();
    if (data.voted) {
      await db.prepare('INSERT INTO community_repair_votes(record_id,voter) VALUES (?,?) ON CONFLICT DO NOTHING').bind(recordId, key).run();
    } else if (voter) {
      await db.prepare('DELETE FROM community_repair_votes WHERE record_id = ? AND voter = ?').bind(recordId, key).run();
    }
    const total = await db.prepare('SELECT COUNT(*) AS votes FROM community_repair_votes WHERE record_id = ?')
      .bind(recordId).first<{ votes: number }>();
    const cookie = voter ? undefined : { 'Set-Cookie': `cst_voter=${key}; Path=/__cst/community; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict` };
    return response({ voted: data.voted, votes: total?.votes ?? 0 }, 200, cookie);
  } catch (error) {
    if (error instanceof CommunityError) return response({ error: error.message }, error.status);
    return response({ error: 'Community research is temporarily unavailable.' }, 503);
  }
}

async function overviewDetails(db: CommunitySession) {
  const [caseStatusCounts, recent] = await Promise.all([
    db.prepare(`SELECT COUNT(*) FILTER(WHERE status='Investigating') AS investigating,
      COUNT(*) FILTER(WHERE status='Resolved') AS resolved FROM community_cases WHERE hidden=0`).first(),
    db.prepare(`SELECT r.id, r.case_id AS caseId, c.title AS caseTitle, r.title,
      CASE WHEN r.validates_repair IS NULL THEN r.kind ELSE 'validation' END AS kind, r.created_at AS createdAt
      FROM community_records r JOIN community_cases c ON c.id=r.case_id
      WHERE c.hidden=0 AND r.hidden=0 ORDER BY r.created_at DESC, r.id DESC LIMIT 5`).all(),
  ]);
  return { caseStatusCounts, recentEvidence: recent.results };
}
