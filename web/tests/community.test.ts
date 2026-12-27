import { readdirSync, readFileSync } from 'node:fs';
import { createCipheriv, createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { Secret, TOTP } from 'otpauth';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { communityRequest, type CommunityEnvironment } from '../src/community/worker';

const url = 'http://localhost/__cst/community';
let sqlite: DatabaseSync;
let env: CommunityEnvironment;
let allowed: boolean;
let contributor: string;

function seedSession(role: 'owner' | 'contributor') {
  const id = crypto.randomUUID();
  const token = role === 'owner' ? 'o'.repeat(43) : 'c'.repeat(43);
  sqlite.prepare("INSERT INTO community_members(id,username,role,status,password_hash,created_at) VALUES (?,?,?,'approved','',?)")
    .run(id, role === 'owner' ? 'fixmy' : 'fixture-contributor', role, new Date().toISOString());
  sqlite.prepare("INSERT INTO community_sessions(id,member_id,stage,expires_at) VALUES (?,?,'active',?)")
    .run(createHash('sha256').update(token).digest('base64'), id, Date.now() + 60_000);
  return '__Host-cst_session=' + token;
}

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  const migrations = new URL('../migrations/community/', import.meta.url);
  for (const migration of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(migration, migrations), 'utf8'));
  }
  contributor = seedSession('contributor');
  allowed = true;
  env = {
    CST_AUTH_KEY: Buffer.alloc(32, 1).toString('base64'),
    CST_TURNSTILE_HOSTNAME: 'localhost',
    CST_TURNSTILE_SITEKEY: 'fixture-sitekey',
    CST_TURNSTILE_SECRET: 'fixture-secret',
    COMMUNITY_LIMIT: { limit: async () => ({ success: allowed }) },
    COMMUNITY_DB: { withSession: () => ({ prepare(sql) {
      const statement = sqlite.prepare(sql);
      const bound = (values: SQLInputValue[]) => ({
        bind: (...input: SQLInputValue[]) => bound(input),
        async first<T>() { return (statement.get(...values) as T | undefined) ?? null; },
        async all<T>() { return { results: statement.all(...values) as T[] }; },
        async run() { return { meta: { changes: Number(statement.run(...values).changes) } }; },
      });
      return bound([]);
    } }) },
  };
});
afterEach(() => { sqlite.close(); vi.unstubAllGlobals(); });

const submit = (data: Record<string, unknown>, headers?: Record<string, string>) => communityRequest(new Request(url, {
  method: 'POST',
  headers: { Origin: 'http://localhost', 'Content-Type': 'application/json', Cookie: contributor, ...headers },
  body: JSON.stringify(data),
}), env);
const get = (query: string, cookie = '') => communityRequest(new Request(url + query, { headers: { Cookie: cookie } }), env);

// Seed the already-public fixtures used to exercise search, comparison, and votes.
async function post(data: Record<string, unknown>, headers?: Record<string, string>) {
  const result = await submit(data, headers);
  if (result.status !== 202) return result;
  const { id } = await result.clone().json();
  const row = sqlite.prepare('SELECT case_id,payload,created_at FROM community_submissions WHERE id=?').get(id)!;
  const props = JSON.parse(String(row.payload));
  if (data.action === 'case') {
    sqlite.prepare('INSERT INTO community_cases(id,title,board,model,symptoms,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, props.title, props.board, props.model, props.symptoms, row.created_at);
  } else {
    sqlite.prepare(`INSERT INTO community_records(id,case_id,kind,title,notes,code,source,related_id,relation,created_at,
      sequence,repair_result,verification,validates_repair,measurements) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, row.case_id, props.kind === 'validation' ? 'evidence' : props.kind, props.title, props.notes, props.code,
        props.source, props.relatedId, props.relation, row.created_at, props.sequence, props.result, props.verification,
        props.repairId, JSON.stringify(props.measurements));
  }
  return result;
}

it('keeps contributor reports pending and publishes reviewed text and keeps its source in storage', async () => {
  const draft = await submit({ action: 'case', title: 'Pending private draft', symptoms: 'Unreviewed text' });
  expect(draft.status).toBe(202);
  const { id } = await draft.json();
  expect((await get(`?case=${id}`)).status).toBe(404);
  expect((await (await get('?q=Pending')).json()).counts.cases).toBe(0);
  expect(await (await get('?view=library&q=Pending')).json()).toMatchObject({ records: [] });
  const evidence = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/' + 'a'.repeat(40) + '/docs/evidence/reviewed-example.md';
  const date = '2026-12-26T00:00:00.000Z';
  const record = { id: crypto.randomUUID(), caseId: id, kind: 'evidence', title: 'Reviewed evidence',
    notes: 'Anonymized observations', source: evidence, code: '', sequence: '', classification: 'Community reported', createdAt: date };
  const reviewed = { cases: [{ id, title: 'Reviewed case', board: 'EDM-010', model: '', symptoms: 'One beep', status: 'Investigating',
    edition: 'Disc', boardNotes: 'Measure standby rails.', createdAt: date }],
    records: [record], links: [] };
  const decide = sqlite.prepare(`INSERT INTO community_submission_decisions(submission_id,decision,publication,payload)
    VALUES (?,?,?,?) ON CONFLICT(submission_id) DO NOTHING`);
  expect(() => decide.run(id, 'approve', 'f'.repeat(64), JSON.stringify({ ...reviewed, cases: [] }))).toThrow();
  expect(decide.run(id, 'approve', 'f'.repeat(64), JSON.stringify(reviewed)).changes).toBe(1);
  expect(decide.run(id, 'approve', 'f'.repeat(64), JSON.stringify(reviewed)).changes).toBe(0);
  expect(await (await get(`?case=${id}`)).json()).toMatchObject({
    case: { title: 'Reviewed case', records: 1, edition: 'Disc', boardNotes: 'Measure standby rails.' },
    records: [{ id: record.id, source: '' }],
  });
  expect(sqlite.prepare('SELECT source FROM community_records WHERE id=?').get(record.id)).toEqual({ source: evidence });
  const pendingRepair = await submit({ action: 'record', caseId: id, kind: 'repair', title: 'Pending repair', notes: 'Original report' });
  expect(pendingRepair.status).toBe(202);
  const repairId = (await pendingRepair.json()).id;
  expect((await get(`?case=${id}&record=${repairId}`)).status).toBe(404);
  expect((await submit({ action: 'vote', recordId: repairId, voted: true })).status).toBe(404);
  decide.run(repairId, 'reject', null, null);
  expect((await (await get('?view=repairs')).json()).records).toEqual([]);
});

it('combines case filters with diagnostics from the same record and returns overview activity', async () => {
  const { id } = await (await post({ action: 'case', title: 'Filter fixture', board: 'EDM-010', symptoms: 'Intermittent power' })).json();
  sqlite.prepare("UPDATE community_cases SET status='Investigating', board_notes='Standby rails observed' WHERE id=?").run(id);
  const detail = { action: 'record', caseId: id, kind: 'log', title: 'Diagnostic observation', notes: 'Recorded at boot' };
  await post({ ...detail, code: '80810001', sequence: '2039' });
  await post({ ...detail, code: '80871055', sequence: '204A' });
  expect(await (await get('?q=standby+rails&board=EDM010&status=Investigating&code=80810001&sequence=2039')).json()).toMatchObject({
    matching: 1, cases: [{ id }],
  });
  expect(await (await get('?code=80810001&sequence=204A')).json()).toMatchObject({ matching: 0, cases: [] });
  expect(await (await get('?view=cases&board=EDM-01&code=8081&sequence=203')).json()).toMatchObject({
    matching: 1, cases: [{ id, codes: expect.arrayContaining(['80810001', '80871055']), sequences: expect.arrayContaining(['2039', '204A']) }],
  });
  expect(await (await get('?view=cases&code=8081&sequence=204')).json()).toMatchObject({ matching: 0, cases: [] });
  expect(await (await get('?view=library&q=recorded&code=8081&sequence=203')).json()).toMatchObject({
    records: [{ caseId: id, code: '80810001', sequence: '2039' }], more: false,
  });
  expect(await (await get('?q=unrelated phrase')).json()).toMatchObject({ matching: 0, cases: [] });
  expect(await (await get('?view=overview')).json()).toMatchObject({
    caseStatusCounts: { investigating: 1, resolved: 0 },
    recentEvidence: [{ caseId: id, title: detail.title }, { caseId: id, title: detail.title }],
  });
});

it('queues and publishes optional UART temperatures without storing the pasted log', async () => {
  const { id: caseId } = await (await post({ action: 'case', title: 'UART fixture', symptoms: 'One beep' })).json();
  const input = { action: 'record', caseId, kind: 'log', title: 'Recorded UART event', code: '80801F12', sequence: '2013',
    socTemperatureC: 31.28, ambientTemperatureC: 0, raw: 'Discard this raw transcript' };
  const pending = await submit(input);
  expect(pending.status).toBe(202);
  const { id } = await pending.json();
  expect((await get(`?case=${caseId}&record=${id}`)).status).toBe(404);
  const row = sqlite.prepare('SELECT payload,created_at FROM community_submissions WHERE id=?').get(id)!;
  expect(row.payload).not.toContain(input.raw);
  const { code, sequence, socTemperatureC, ambientTemperatureC } = JSON.parse(String(row.payload));
  expect({ code, sequence, socTemperatureC, ambientTemperatureC }).toEqual({ code: '80801F12', sequence: '2013', socTemperatureC: 31.28, ambientTemperatureC: 0 });
  sqlite.prepare('INSERT INTO community_submission_decisions(submission_id,decision,publication,payload) VALUES (?,?,?,?)')
    .run(id, 'approve', 'e'.repeat(64), JSON.stringify({ cases: [], links: [], records: [{
      id, caseId, kind: 'log', title: input.title, notes: '', code, sequence, socTemperatureC, ambientTemperatureC,
      source: 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/' + 'a'.repeat(40) + '/docs/evidence/uart.md',
      classification: 'Community reported', createdAt: row.created_at,
    }] }));
  expect(await (await get(`?case=${caseId}`)).json()).toMatchObject({ records: [{ id, code, sequence, socTemperatureC, ambientTemperatureC }] });
  expect((await submit({ ...input, ambientTemperatureC: 900 })).status).toBe(400);
  expect((await submit({ ...input, kind: 'evidence' })).status).toBe(400);
  expect((await submit({ action: 'record', caseId, kind: 'log', title: 'No diagnostic context' })).status).toBe(400);
});

it('queues a UART batch atomically and reuses the same receipt on retry', async () => {
  const { id: caseId } = await (await post({ action: 'case', title: 'Batch fixture', symptoms: 'One beep' })).json();
  const records = [
    { code: '80801F12', sequence: '2013', socTemperatureC: 31.28, ambientTemperatureC: 0 },
    { code: '80810001', sequence: '2039', socTemperatureC: null, ambientTemperatureC: null },
  ];
  const batch = { action: 'uart-batch', caseId, requestId: crypto.randomUUID(), records, notes: 'Cold boot' };
  const first = await submit(batch);
  expect(first.status).toBe(202);
  expect(await first.json()).toEqual({ id: batch.requestId, count: 2, status: 'pending' });
  expect((await submit(batch)).status).toBe(202);
  const pending = sqlite.prepare('SELECT id, payload FROM community_submissions WHERE case_id=? ORDER BY payload->>\'batchPosition\'').all(caseId);
  expect(pending).toHaveLength(2);
  expect(pending.map(row => JSON.parse(String(row.payload)))).toMatchObject(records.map(({ code, sequence }, index) => ({
    kind: 'log', code, sequence, notes: 'Cold boot', batchId: batch.requestId, batchPosition: index + 1,
  })));
  expect((await get(`?case=${caseId}&record=${pending[0].id}`)).status).toBe(404);
  expect((await submit({ ...batch, notes: 'Different payload' })).status).toBe(409);
  expect((await submit({ ...batch, records: records.slice(0, 1) })).status).toBe(409);
  expect((await submit({ ...batch, records: [...records, { code: '80871060' }] })).status).toBe(409);
  expect((await submit({ ...batch, requestId: crypto.randomUUID(), records: [...records, { code: 'FFFFFFFF' }] })).status).toBe(400);
  expect(sqlite.prepare('SELECT COUNT(*) AS total FROM community_submissions WHERE case_id=?').get(caseId)?.total).toBe(2);
});

it('allows full-length multibyte notes on a batch of 64 UART records', async () => {
  const { id: caseId } = await (await post({ action: 'case', title: 'Full batch fixture', symptoms: 'No display' })).json();
  const records = Array.from({ length: 64 }, (_, index) => ({ code: (0x80871000 + index).toString(16).toUpperCase(),
    sequence: '2039', socTemperatureC: 31.28, ambientTemperatureC: 22.75 }));
  const input = { action: 'uart-batch', caseId, requestId: crypto.randomUUID(), records, notes: '測'.repeat(3500) };
  expect(new TextEncoder().encode(JSON.stringify(input)).length).toBeGreaterThan(16_384);
  expect((await submit(input)).status).toBe(202);
  expect(sqlite.prepare('SELECT COUNT(*) AS total FROM community_submissions WHERE case_id=?').get(caseId)?.total).toBe(64);
});

it('queues a new case and its UART records together and publishes only the reviewed bundle', async () => {
  const id = crypto.randomUUID();
  const input = { action: 'uart-case', requestId: id, title: 'Live UART case', symptoms: 'Observed a brief blue light',
    board: 'EDM-044', records: [
      { code: '80810001', sequence: '2039', socTemperatureC: 31.28 },
      { code: '80801F12', sequence: '2013', ambientTemperatureC: 0, raw: 'A discarded transcript' },
    ] };
  const pending = await submit(input);
  expect(pending.status).toBe(202);
  expect(await pending.json()).toEqual({ id, count: 2, status: 'pending' });
  expect((await submit(input)).status).toBe(202);
  expect((await submit({ ...input, records: input.records.slice(0, 1) })).status).toBe(409);
  expect((await get(`?case=${id}`)).status).toBe(404);
  const submission = sqlite.prepare('SELECT payload, created_at FROM community_submissions WHERE id=?').get(id)!;
  expect(submission.payload).not.toContain('discarded transcript');
  const { uartRecords } = JSON.parse(String(submission.payload));
  const source = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/' + 'a'.repeat(40) + '/docs/evidence/uart.md';
  const base = { caseId: id, source, notes: '', classification: 'Community reported', createdAt: submission.created_at };
  const records = [{ ...base, id: crypto.randomUUID(), kind: 'evidence', title: 'Case evidence', code: '', sequence: '' },
    ...uartRecords.map((record: object) => ({ ...base, ...record, kind: 'log' }))];
  const reviewed = { cases: [{ id, title: input.title, symptoms: input.symptoms, board: input.board, model: '', status: 'Open',
    createdAt: submission.created_at }], records, links: [] };
  const decide = sqlite.prepare('INSERT INTO community_submission_decisions(submission_id,decision,publication,payload) VALUES (?,?,?,?)');
  expect(() => decide.run(id, 'approve', 'a'.repeat(64), JSON.stringify({ ...reviewed, records: records.slice(0, 2) }))).toThrow();
  expect(() => decide.run(id, 'approve', 'a'.repeat(64), JSON.stringify({
    ...reviewed, records: [records[0], records[1], { ...records[2], code: '80871060' }],
  }))).toThrow();
  expect((await get(`?case=${id}`)).status).toBe(404);
  decide.run(id, 'approve', 'a'.repeat(64), JSON.stringify(reviewed));
  expect(await (await get(`?case=${id}`)).json()).toMatchObject({
    case: { title: 'Live UART case', records: 3 }, records: expect.arrayContaining([
      expect.objectContaining({ code: '80810001', sequence: '2039', socTemperatureC: 31.28 }),
      expect.objectContaining({ code: '80801F12', sequence: '2013', ambientTemperatureC: 0 }),
    ]),
  });
});

it('returns one published diagnostic record per case, ranking same-step matches first', async () => {
  const { id: exact } = await (await post({ action: 'case', title: 'Exact fixture', symptoms: 'One beep' })).json();
  const { id: other } = await (await post({ action: 'case', title: 'Other fixture', symptoms: 'No video' })).json();
  const { id: hidden } = await (await post({ action: 'case', title: 'Hidden fixture', symptoms: 'No light' })).json();
  const record = { action: 'record', kind: 'log', title: 'Diagnostic record', code: '80801F12' };
  const { id } = await (await post({ ...record, caseId: exact, sequence: '2013' })).json();
  await post({ ...record, caseId: exact, sequence: '204A' });
  await post({ ...record, caseId: other, sequence: '204A' });
  await post({ ...record, caseId: hidden, sequence: '2013' });
  sqlite.prepare('UPDATE community_cases SET hidden=1 WHERE id=?').run(hidden);
  await submit({ ...record, caseId: other, sequence: '2013' });
  expect(await (await get('?view=case-matches&code=80801F12&sequence=2013')).json()).toMatchObject({ records: [
    { id, caseId: exact, sequence: '2013', stepMatch: 1 }, { caseId: other, sequence: '204A', stepMatch: 0 },
  ], more: false });
  expect(await (await get('?view=case-matches&code=80801F12&sequence=FFFF')).json()).toMatchObject({
    records: [ { stepMatch: 0 }, { stepMatch: 0 } ], more: false,
  });
});

it('preserves linked case records and counts public repair votes once per browser', async () => {
  const submission = await post({ action: 'case', title: 'Shutdown', board: 'EDM-044', symptoms: 'Powers off after two seconds.' });
  expect(submission.status).toBe(202);
  const { id: caseId } = await submission.json();
  const markdown = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/808710xx.md';
  const evidence = await post({ action: 'record', caseId, kind: 'evidence', title: 'Captured diagnostic', notes: 'Logged again on cold start.',
    code: '0x80871055', sequence: '0x204a', source: markdown });
  expect(evidence.status).toBe(202);
  const { id: relatedId } = await evidence.json();
  const repair = await post({ action: 'record', caseId, kind: 'repair', title: 'Verified test fixture', notes: 'Passed three cold starts.',
    relatedId, relation: 'supports' });
  expect(repair.status).toBe(202);
  const { id: recordId } = await repair.json();

  const upvote = await post({ action: 'vote', recordId, voted: true }, { Cookie: '' });
  expect(await upvote.json()).toEqual({ votes: 1, voted: true });
  const cookie = upvote.headers.get('Set-Cookie')!.split(';')[0];
  expect(await (await post({ action: 'vote', recordId, voted: true }, { Cookie: cookie })).json()).toEqual({ votes: 1, voted: true });
  const detail = await get('?case=' + caseId, cookie);
  expect(detail.headers.get('Cache-Control')).toBe('no-store');
  expect((await detail.json()).records).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: relatedId, source: '', code: '80871055', sequence: '204A' }),
    expect.objectContaining({ id: recordId, votes: 1, voted: 1, relatedId, relatedTitle: 'Captured diagnostic' }),
  ]));
  expect((await (await get('?q=80871055')).json()).counts).toEqual({ cases: 1, records: 2, repairs: 1 });
  expect((await (await get('?q=80871055')).json()).cases).toHaveLength(1);
  expect((await (await get('?q=PSQ+204a')).json()).cases).toHaveLength(1);
  expect((await (await get('?q=2039')).json()).cases).toHaveLength(0);
  expect(await (await post({ action: 'vote', recordId, voted: false }, { Cookie: cookie })).json()).toEqual({ votes: 0, voted: false });
});

it('serves published archive links and exposes the archive classification without source IDs', async () => {
  const caseId = '81049d33-b3e0-49af-998c-a8b69064c4d4';
  const base = '81049d33-b3e0-49af-998c-a8b69064c4d5';
  const hypothesis = '81049d33-b3e0-49af-998c-a8b69064c4d6';
  const createdAt = '2026-12-18T00:00:00.000Z';
  const record = { caseId, code: '', sequence: '', source: '', notes: 'Reviewed public excerpt', createdAt };
  const payload = {
    cases: [{ id: caseId, title: 'Test case', board: 'EDM-010', model: '', symptoms: 'Single beep', status: 'Investigating', createdAt }],
    records: [
      { ...record, id: base, kind: 'log', title: 'UART log', classification: 'Archived observation', code: '80810001', sequence: '2039' },
      { ...record, id: hypothesis, kind: 'hypothesis', title: 'Provisional finding', classification: 'Researcher hypothesis' },
    ],
    links: [{ recordId: hypothesis, targetId: base, relation: 'related' }],
  };
  sqlite.prepare('INSERT INTO community_case_publications(digest,payload) VALUES (?,?)').run('a'.repeat(64), JSON.stringify(payload));
  const detail = await (await get('?case=' + caseId)).json();
  expect(detail.case.status).toBe('Investigating');
  expect(detail.records).toContainEqual(expect.objectContaining({
    id: hypothesis, classification: 'Researcher hypothesis', archiveLinks: [{ id: base, title: 'UART log', relation: 'related', direction: 'outgoing' }],
  }));
  expect(detail.records[0]).not.toHaveProperty('publication');
  expect(detail.case).not.toHaveProperty('publication');
});

it('returns reviewed measurements in both timeline and evidence search', async () => {
  const caseId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const createdAt = '2026-12-18T00:00:00.000Z';
  const readings = [{ point: 'Test rail', value: '-0.120', unit: 'V', conditions: 'Cold start', approximate: true }];
  const cases = [{ id: caseId, title: 'Test case', board: 'EDM-010', model: '', symptoms: 'Synthetic', status: '', createdAt }];
  const records = [{ id, caseId, kind: 'measurement', title: 'Reviewed reading', classification: 'Archived observation',
    code: '80810001', sequence: '2039', source: '', notes: '', createdAt, measurements: readings }];
  const insert = sqlite.prepare('INSERT INTO community_case_publications(digest,payload) VALUES (?,?)');
  insert.run('f'.repeat(64), JSON.stringify({ cases, records, links: [] }));
  expect((await (await get('?case=' + caseId)).json()).records).toContainEqual(expect.objectContaining({ id, measurements: readings }));
  expect((await (await get('?view=measurements&code=80810001&point=rail')).json()).records).toContainEqual(expect.objectContaining({
    id, measurements: readings, diagnostic: { id, code: '80810001', sequence: '2039', relation: 'recorded' },
  }));
  expect(() => insert.run('e'.repeat(64), JSON.stringify({ cases, links: [], records: [{ ...records[0], id: crypto.randomUUID(), kind: 'log' }] })))
    .toThrow(/CHECK constraint/);
});

it('shows reviewed corrections across publications and retains the original evidence and code', async () => {
  const caseId = crypto.randomUUID();
  const diagnosisId = crypto.randomUUID();
  const uartId = crypto.randomUUID();
  const measurementId = crypto.randomUUID();
  const correctionId = crypto.randomUUID();
  const oldDigest = 'a'.repeat(64);
  const createdAt = '2026-12-18T00:00:00.000Z';
  const original = { caseId, code: '', sequence: '', source: '', notes: 'Original observation.', createdAt,
    classification: 'Archived observation' };
  const cases = [{ id: caseId, title: 'Reviewed repair case', board: 'EDM-010', model: '', symptoms: '', status: 'Investigating', createdAt }];
  const insert = sqlite.prepare('INSERT INTO community_case_publications(digest,payload) VALUES (?,?)');
  insert.run(oldDigest, JSON.stringify({ cases, links: [], records: [
    { ...original, id: diagnosisId, kind: 'diagnosis', title: 'Earlier diagnosis', code: '80810002' },
    { ...original, id: uartId, kind: 'log', title: 'Earlier UART response', code: '80810001', sequence: '2039' },
    { ...original, id: measurementId, kind: 'measurement', title: 'Earlier bench reading' },
  ] }));
  insert.run('b'.repeat(64), JSON.stringify({ cases, records: [
    { ...original, id: correctionId, kind: 'repair', title: 'Reviewed repair correction', notes: 'Repeat test details.', result: 'persisted' },
  ], previous: [diagnosisId, uartId, measurementId].map(id => ({ id, caseId, publication: oldDigest })), links: [
    { recordId: correctionId, targetId: diagnosisId, relation: 'supersedes' },
    { recordId: correctionId, targetId: uartId, relation: 'related', relationship: 'contradicts' },
    { recordId: correctionId, targetId: measurementId, relation: 'related', relationship: 'supports' },
  ] }));

  const detail = await (await get('?case=' + caseId)).json();
  expect(detail.diagnosis).toBeNull();
  expect(detail.records).toContainEqual(expect.objectContaining({ id: diagnosisId, superseded: 1, notes: original.notes,
    archiveLinks: [{ id: correctionId, title: 'Reviewed repair correction', relation: 'supersedes', direction: 'incoming' }] }));
  expect(detail.records).toContainEqual(expect.objectContaining({ id: correctionId, superseded: 0, archiveLinks: expect.arrayContaining([
    { id: uartId, title: 'Earlier UART response', relation: 'contradicts', direction: 'outgoing' },
    { id: measurementId, title: 'Earlier bench reading', relation: 'supports', direction: 'outgoing' },
  ]) }));
  expect((await (await get('?view=evidence&code=80810002')).json()).records).toContainEqual(expect.objectContaining({ id: diagnosisId, superseded: 1 }));
  expect((await (await get('?view=repairs&code=80810001')).json()).records).toContainEqual(expect.objectContaining({ id: correctionId,
    diagnostic: { id: uartId, title: 'Earlier UART response', code: '80810001', sequence: '2039', relation: 'contradicts' } }));

  const { id: otherCase } = await (await post({ action: 'case', title: 'Second case', symptoms: 'Fixture' })).json();
  await post({ action: 'record', caseId: otherCase, kind: 'log', title: 'Second UART log', notes: 'Fixture', code: '80810002' });
  const compare = '?compare=' + caseId + '&with=' + otherCase + '&match=code';
  expect((await (await get(compare)).json()).shared).toEqual([expect.objectContaining({
    code: '80810002', leftEvidence: expect.objectContaining({ id: diagnosisId, superseded: 1 }),
  })]);
  const active = await post({ action: 'record', caseId, kind: 'log', title: 'Active UART log', notes: 'Fixture', code: '80810002' });
  const { id: activeId } = await active.json();
  expect((await (await get(compare)).json()).shared).toEqual([expect.objectContaining({
    code: '80810002', leftEvidence: expect.objectContaining({ id: activeId, superseded: 0 }),
  })]);

  sqlite.prepare('UPDATE community_records SET hidden = 1 WHERE id = ?').run(correctionId);
  const afterHide = await (await get('?case=' + caseId)).json();
  expect(afterHide.diagnosis.title).toBe('Earlier diagnosis');
  expect(afterHide.records).toContainEqual(expect.objectContaining({ id: diagnosisId, superseded: 0, archiveLinks: [] }));
});

it('rejects cross-origin submission, unsupported links, unrelated evidence and votes on non-repairs', async () => {
  const draft = { action: 'case', title: 'Case', symptoms: 'Test' };
  expect((await post(draft, { Origin: 'https://somewhere.example' })).status).toBe(403);
  const cases = await Promise.all([post(draft), post(draft)]);
  const [{ id: caseId }, { id: otherId }] = await Promise.all(cases.map(item => item.json()));
  const record = { action: 'record', caseId, kind: 'evidence', title: 'Test', notes: 'Observation' };
  expect((await post({ ...record, source: 'https://github.com.evil.example/repo/blob/main/test.md' })).status).toBe(400);
  expect((await post({ ...record, source: 'https://github.com/org/repo/issues/123' })).status).toBe(400);
  const { id } = await (await post(record)).json();
  expect((await post({ ...record, caseId: otherId, relatedId: id, relation: 'supports' })).status).toBe(404);
  expect((await post({ action: 'vote', recordId: id, voted: true })).status).toBe(404);
  expect((await post({ action: 'case', title: 'Large', symptoms: '1'.repeat(17_000) })).status).toBe(413);
  allowed = false;
  expect((await post(draft)).status).toBe(429);
  expect((await get('')).status).toBe(200);
});

it('finds exact, family and same-record PSQ evidence without mixing separate observations', async () => {
  const { id: left } = await (await post({ action: 'case', title: 'Bench case A', board: 'EDM-010', symptoms: 'Fixture' })).json();
  const { id: right } = await (await post({ action: 'case', title: 'Bench case B', board: 'EDM-044', symptoms: 'Fixture' })).json();
  const { id: hidden } = await (await post({ action: 'case', title: 'Hidden case', symptoms: 'Fixture' })).json();
  async function record(caseId: string, code: string, sequence: string) {
    const response = await post({ action: 'record', caseId, code, sequence, kind: 'log', title: 'Diagnostic observation', notes: 'Fixture' });
    expect(response.status).toBe(202);
    return (await response.json()).id;
  }
  const pair = await record(left, '80871055', '204A');
  const neighboring = await record(left, '80871100', '204A');
  const sharedCode = await record(right, '80871055', '204B');
  const sharedStep = await record(right, '808710FF', '204A');
  const hiddenRecord = await record(hidden, '80871055', '204A');
  sqlite.prepare('UPDATE community_cases SET hidden = 1 WHERE id = ?').run(hidden);

  const exact = await (await get('?view=evidence&code=0x80871055')).json();
  expect(exact.records.map((item: { id: string }) => item.id).sort()).toEqual([pair, sharedCode].sort());
  expect(exact.records).toContainEqual(expect.objectContaining({ id: sharedCode, board: 'EDM-044', sequence: '204B' }));
  const family = await (await get('?view=evidence&code=80871055&mask=FFFFFF00')).json();
  expect(family.records.map((item: { id: string }) => item.id).sort()).toEqual([pair, sharedCode, sharedStep].sort());
  const sameRecord = await (await get('?view=evidence&code=80871055&sequence=204A')).json();
  expect(sameRecord.records.map((item: { id: string }) => item.id)).toEqual([pair]);
  const step = await (await get('?view=evidence&sequence=PSQ+204A')).json();
  expect(step.records.map((item: { id: string }) => item.id).sort()).toEqual([pair, neighboring, sharedStep].sort());
  expect(step.records.some((item: { id: string }) => item.id === hiddenRecord)).toBe(false);
  expect((await get('?view=evidence&code=80871055&mask=FFFF00FF')).status).toBe(400);
  expect((await get('?view=evidence&code=FFFFFFFF')).status).toBe(400);

  const query = '?compare=' + left + '&with=' + right;
  const separate = await (await get(query)).json();
  expect(separate.cases.map((item: { id: string }) => item.id)).toEqual([left, right]);
  expect(separate.shared).toEqual([
    expect.objectContaining({ code: '80871055', sequence: '', leftRecord: pair, rightRecord: sharedCode,
      leftEvidence: expect.objectContaining({ id: pair, kind: 'log', sequence: '204A' }),
      rightEvidence: expect.objectContaining({ id: sharedCode, kind: 'log', sequence: '204B' }),
    }),
    expect.objectContaining({ code: '', sequence: '204A', rightRecord: sharedStep }),
  ]);
  const actualPair = await record(right, '80871055', '204A');
  const summary = await post({ action: 'record', caseId: right, kind: 'hypothesis', title: 'Later interpretation', notes: 'Fixture',
    code: '80871055', sequence: '204A' });
  sqlite.prepare("UPDATE community_records SET created_at='2035-01-01T00:00:00Z' WHERE id=?").run((await summary.json()).id);
  expect((await (await get(query)).json()).shared).toEqual([
    expect.objectContaining({ code: '80871055', sequence: '204A', leftRecord: pair, rightRecord: actualPair }),
  ]);
  expect((await (await get(query + '&match=code')).json()).shared).toEqual([
    expect.objectContaining({ code: '80871055', sequence: '' }),
  ]);
  expect((await (await get(query + '&match=sequence')).json()).shared).toEqual([
    expect.objectContaining({ code: '', sequence: '204A' }),
  ]);
  expect((await get(query + '&match=unknown')).status).toBe(400);
  expect((await get('?compare=' + left + '&with=' + hidden)).status).toBe(404);
});

it('pages matching diagnostics in both cases and keeps their order in the requested comparison', async () => {
  const { id: left } = await (await post({ action: 'case', title: 'Left', symptoms: 'Fixture' })).json();
  const { id: right } = await (await post({ action: 'case', title: 'Right', symptoms: 'Fixture' })).json();
  const add = sqlite.prepare(`INSERT INTO community_records(id,case_id,kind,title,notes,code,source,relation,created_at)
    VALUES (?, ?, 'log', 'Diagnostic record', '', ?, '', '', '2026-12-18T00:00:00Z')`);
  for (let index = 0; index < 32; index++) {
    const code = (0x80880000 + index).toString(16).toUpperCase();
    for (const caseId of [left, right]) add.run(crypto.randomUUID(), caseId, code);
  }
  const query = '?compare=' + right + '&with=' + left + '&match=code';
  const first = await (await get(query)).json();
  const second = await (await get(query + '&offset=30')).json();
  expect(first.cases.map((item: { id: string }) => item.id)).toEqual([right, left]);
  expect(first.shared).toHaveLength(30);
  expect(first.more).toBe(true);
  expect(second.more).toBe(false);
  expect(second.shared.map((record: { code: string }) => record.code)).toEqual(['8088001E', '8088001F']);
  expect(sqlite.prepare('SELECT case_id FROM community_records WHERE id = ?').get(second.shared[0].leftRecord)).toEqual({ case_id: right });
});

it('opens the actual timeline page for an evidence permalink and checks case membership', async () => {
  const { id: caseId } = await (await post({ action: 'case', title: 'Case with a long timeline', symptoms: 'Fixture' })).json();
  const { id: other } = await (await post({ action: 'case', title: 'Other case', symptoms: 'Fixture' })).json();
  const add = sqlite.prepare(`
    INSERT INTO community_records(id,case_id,kind,title,notes,code,source,related_id,relation,created_at)
    VALUES (?, ?, 'evidence', 'Observation', 'Fixture', '', '', NULL, '', ?)
  `);
  const target = 'f2fbe2bd-b297-40e0-942d-000000000000';
  add.run(target, caseId, '2026-01-01T00:00:00.000Z');
  for (let index = 1; index <= 35; index++) {
    add.run(`f2fbe2bd-b297-40e0-942d-${String(index).padStart(12, '0')}`, caseId, '2026-02-01T00:00:00.000Z');
  }
  const page = await (await get(`?case=${caseId}&record=${target}`)).json();
  expect(page).toMatchObject({ offset: 30, focusRecord: target, more: false });
  expect(page.records).toHaveLength(6);
  expect(page.records.at(-1)?.id).toBe(target);
  expect((await get(`?case=${other}&record=${target}`)).status).toBe(404);
  sqlite.prepare('UPDATE community_records SET hidden = 1 WHERE id = ?').run(target);
  expect((await get(`?case=${caseId}&record=${target}`)).status).toBe(404);
});

it('compares visible current bench readings without requiring a shared diagnostic', async () => {
  const newCase = async (title: string) => (await (await post({ action: 'case', title, symptoms: 'Fixture' })).json()).id;
  const left = await newCase('Bench left');
  const right = await newCase('Bench right');
  const outside = await newCase('Other case');
  const reading = { point: 'Standby current', value: '238.00', unit: 'mA', conditions: 'Cold start', approximate: true };
  const note = async (caseId: string, title: string, measurements: unknown[], notes = '') => (await (await post({
    action: 'record', kind: 'measurement', caseId, title, notes, measurements,
  })).json()).id;
  const kept = await note(left, 'Current bench data', [reading]);
  const superseded = await note(left, 'Earlier bench data', [{ ...reading, value: '10' }]);
  const hidden = await note(right, 'Hidden measurement', [reading]);
  const other = await note(right, 'Second test', [{ ...reading, value: '0.238', unit: 'A', conditions: 'After reboot' }]);
  await note(right, 'Archived bench prose', [], 'Time readings were unavailable.');
  await note(outside, 'Unrelated measurement', [reading]);
  sqlite.prepare('UPDATE community_records SET hidden=1 WHERE id=?').run(hidden);
  sqlite.prepare("INSERT INTO community_archived_links (record_id,target_id,relation) VALUES (?,?,'supersedes')").run(kept, superseded);
  const response = await get(`?compare=${left}&with=${right}&match=pair`);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.shared).toEqual([]);
  expect(result.bench).toEqual([
    { more: false, records: [expect.objectContaining({ id: kept, measurements: [reading] })] },
    { more: false, records: [expect.objectContaining({ id: other, measurements: [{ ...reading, value: '0.238', unit: 'A', conditions: 'After reboot' }] })] },
  ]);
});

it('discovers repair outcomes through same-case evidence and preserves later validation separately', async () => {
  const { id: left } = await (await post({ action: 'case', title: 'Repair investigation', board: 'EDM-010', symptoms: 'Fixture' })).json();
  const { id: right } = await (await post({ action: 'case', title: 'Unrelated case', symptoms: 'Fixture' })).json();
  const base = { action: 'record', caseId: left, title: 'Test report', notes: 'Fixture observation' };
  const { id: diagnostic } = await (await post({ ...base, kind: 'log', code: '80871055', sequence: '204A' })).json();
  const repairResponse = await post({ ...base, kind: 'repair', result: 'restored', verification: 'Three cold starts',
    relatedId: diagnostic, relation: 'supports' });
  expect(repairResponse.status).toBe(202);
  const { id: repair } = await repairResponse.json();

  const matches = (await (await get('?view=repairs&code=80871055&sequence=204A')).json()).records;
  expect(matches).toEqual([expect.objectContaining({
    id: repair, result: 'restored', verification: 'Three cold starts',
    diagnostic: { id: diagnostic, title: 'Test report', code: '80871055', sequence: '204A', relation: 'supports' },
  })]);
  expect((await (await get('?view=repairs&code=80871055&sequence=204B')).json()).records).toHaveLength(0);
  expect((await (await get('?view=repairs&result=persisted')).json()).records).toHaveLength(0);
  expect((await get('?view=repairs&result=verified-by-vote')).status).toBe(400);
  expect((await post({ ...base, kind: 'validation', repairId: repair, result: 'persisted' })).status).toBe(400);

  const validation = { ...base, kind: 'validation', repairId: repair, result: 'persisted', verification: 'Repeated cold-start trial' };
  expect((await post({ ...validation, caseId: right })).status).toBe(404);
  const submitted = await post({ ...validation, classification: 'Bench verified' });
  expect(submitted.status).toBe(202);
  const { id: validationId } = await submitted.json();
  const records = (await (await get('?case=' + left)).json()).records;
  expect(records).toContainEqual(expect.objectContaining({
    id: repair, result: 'restored', validations: [{ id: validationId, title: 'Test report', result: 'persisted' }],
  }));
  expect(records).toContainEqual(expect.objectContaining({
    id: validationId, kind: 'validation', result: 'persisted', validatesRepair: repair, classification: '',
  }));
  expect((await (await get('?view=repairs&result=restored')).json()).records).toHaveLength(1);
});

it('limits evidence and linked repairs to the recorded board revision', async () => {
  const revisions = ['edm 010', 'EDM-020', 'EDM-010 / EDM-020', '', 'EDM-05X', 'EDM-050'];
  const fixtures = [];
  for (const board of revisions) {
    const { id: caseId } = await (await post({ action: 'case', title: 'Board fixture', board, symptoms: 'Fixture test.' })).json();
    const fields = { action: 'record', caseId, title: 'Evidence fixture', notes: 'Synthetic observation.' };
    const diagnostic = await post({ ...fields, kind: 'log', code: '808B002A', sequence: '204A' });
    expect(diagnostic.status).toBe(202);
    const { id: evidenceId } = await diagnostic.json();
    const repair = await post({ ...fields, kind: 'repair', result: 'restored', relatedId: evidenceId, relation: 'supports' });
    expect(repair.status).toBe(202);
    fixtures.push({ evidenceId, repairId: (await repair.json()).id });
  }
  const exact = await (await get('?view=evidence&board=EDM-010&code=808B0000&mask=FFFF0000&sequence=204A')).json();
  expect(exact.records.map((item: { id: string }) => item.id)).toEqual([fixtures[0].evidenceId]);
  const repairs = await (await get('?view=repairs&board=EDM-010&code=808B0000&mask=FFFF0000')).json();
  expect(repairs.records).toEqual([expect.objectContaining({ id: fixtures[0].repairId,
    diagnostic: expect.objectContaining({ id: fixtures[0].evidenceId, code: '808B002A' }) })]);
  const boardOnly = await (await get('?view=repairs&board=EDM-05X')).json();
  expect(boardOnly.records).toEqual([expect.objectContaining({ id: fixtures[4].repairId, diagnostic: null })]);
  expect((await get('?view=evidence&board=EDM')).status).toBe(400);
});

it('renders a reviewed validation as a separate outcome with the linked repair', async () => {
  const caseId = '581d6e02-b466-4465-b422-58c65d0d3955';
  const repair = 'f2fbe2bd-b297-40e0-942d-000000000001';
  const validation = 'f2fbe2bd-b297-40e0-942d-000000000002';
  const createdAt = '2026-01-01T00:00:00.000Z';
  const base = { caseId, source: '', classification: 'Archived observation', code: '', sequence: '', createdAt };
  const document = { version: 1, cases: [{ id: caseId, title: 'Reviewed repair fixture', board: 'EDM-010',
    symptoms: 'Test fixture', status: 'Testing', model: '', createdAt }], records: [
    { ...base, id: validation, kind: 'evidence', title: 'Cold-start follow-up', notes: 'Repeat test.',
      result: 'persisted', verification: 'Three cold starts', validatesRepair: repair },
    { ...base, id: repair, kind: 'repair', title: 'Original attempt', notes: 'Initially booted.', result: 'restored' },
  ], links: [{ recordId: validation, targetId: repair, relation: 'related' }] };
  const publish = sqlite.prepare('INSERT INTO community_case_publications (digest,payload) VALUES (?,?)');
  expect(() => publish.run('b'.repeat(64), JSON.stringify({ ...document, links: [] }))).toThrow(/reviewed validation needs its repair/);
  expect(() => publish.run('b'.repeat(64), JSON.stringify({ ...document, records: [document.records[0], { ...document.records[1], kind: 'log' }] })))
    .toThrow(/visible repair from the same case/);
  publish.run('a'.repeat(64), JSON.stringify(document));
  const { records } = await (await get(`?case=${caseId}`)).json();
  expect(records).toContainEqual(expect.objectContaining({ id: repair, result: 'restored', validations: [{ id: validation, title: 'Cold-start follow-up', result: 'persisted' }] }));
  expect(records).toContainEqual(expect.objectContaining({ id: validation, kind: 'validation', result: 'persisted',
    verification: 'Three cold starts', validatesRepair: repair, classification: 'Archived observation' }));
});

it('preserves measurement values and separates linked and same-case diagnostic context', async () => {
  const { id: caseId } = await (await post({ action: 'case', title: 'Measurement fixture', board: 'EDM-010', symptoms: 'Fixture.' })).json();
  const { id: otherCase } = await (await post({ action: 'case', title: 'Other measurement case', board: 'EDM-020', symptoms: 'Fixture.' })).json();
  const common = { action: 'record', caseId, title: 'Captured reading' };
  const { id: diagnostic } = await (await post({ ...common, kind: 'log', notes: 'Recorded code', code: '80810001', sequence: '2039' })).json();
  const measurements = [{ point: 'Test point fixture', value: '-0.120', unit: 'V', conditions: 'Cold fixture', approximate: true },
    { point: 'Standby current', value: '238', unit: 'mA', conditions: 'Initialization', approximate: false }];
  const linked = await post({ ...common, kind: 'measurement', relatedId: diagnostic, relation: 'supports', measurements });
  expect(linked.status).toBe(202);
  const { id } = await linked.json();
  const { id: separate } = await (await post({ ...common, kind: 'measurement', notes: 'Historical note only' })).json();
  const { id: recorded } = await (await post({ ...common, kind: 'measurement', code: '80810001', sequence: '2039', measurements })).json();
  await post({ ...common, caseId: otherCase, kind: 'measurement', code: '80810001', sequence: '2039', measurements });
  expect((await post({ ...common, kind: 'measurement', measurements: [{ ...measurements[0], unit: 'unknown' }] })).status).toBe(400);
  expect((await post({ ...common, kind: 'measurement', measurements: [{ ...measurements[0], value: '12 V' }] })).status).toBe(400);
  expect((await post({ ...common, kind: 'evidence', notes: 'Wrong kind', measurements })).status).toBe(400);

  const filter = '?view=measurements&board=EDM-010&code=80810001&sequence=2039';
  const { records } = await (await get(filter)).json();
  expect(records).toHaveLength(3);
  expect(records).toEqual(expect.arrayContaining([
    expect.objectContaining({ id, code: '', notes: '', measurements, diagnostic: { id: diagnostic, code: '80810001', sequence: '2039', relation: 'linked' } }),
    expect.objectContaining({ id: separate, measurements: [], diagnostic: { id: diagnostic, code: '80810001', sequence: '2039', relation: 'same case' } }),
    expect.objectContaining({ id: recorded, diagnostic: { id: recorded, code: '80810001', sequence: '2039', relation: 'recorded' } }),
  ]));
  const byPoint = await (await get(`${filter}&point=standby`)).json();
  expect(byPoint.records.map((row: { id: string }) => row.id).sort()).toEqual([id, recorded].sort());
  expect((await (await get('?view=measurements&board=EDM-010&code=80810001&sequence=217F')).json()).records).toEqual([]);
  const timeline = (await (await get('?case=' + caseId)).json()).records;
  expect(timeline).toContainEqual(expect.objectContaining({ id, measurements }));
});

it('requires contributor approval and limits moderation to the enrolled owner', async () => {
  const draft = { action: 'case', title: 'Pending new case', symptoms: 'One beep' };
  for (const action of ['case', 'record', 'uart-case', 'uart-batch']) {
    expect((await submit({ ...draft, action }, { Cookie: '' })).status).toBe(401);
  }
  expect((await get('?view=moderation', contributor)).status).toBe(403);
  const account = { username: 'application-fixture', password: 'synthetic contributor passphrase' };
  expect((await submit({ action: 'sign-up', ...account, application: 'I repair consoles.' }, { Cookie: '' })).status).toBe(202);
  const signin = { action: 'sign-in', ...account };
  expect((await submit(signin, { Cookie: '' })).status).toBe(403);
  const owner = seedSession('owner');
  const queue = await (await get('?view=moderation', owner)).json();
  expect(queue.signups).toMatchObject([{ username: account.username }]);
  const review = { action: 'moderate', kind: 'signup', id: queue.signups[0].id, decision: 'approve', reviewed: true };
  expect((await submit(review)).status).toBe(403);
  expect((await submit(review, { Cookie: owner })).status).toBe(200);
  const active = await submit(signin, { Cookie: '' });
  expect(active.status).toBe(200);
  expect((await submit(draft, { Cookie: active.headers.get('Set-Cookie')!.split(';')[0] })).status).toBe(202);
});

it('rejects retired setup and requires a fresh code for the enrolled owner', async () => {
  const password = 'synthetic owner passphrase';
  const seed = new Secret({ size: 20 });
  const ownerId = crypto.randomUUID();
  const key = Buffer.from(env.CST_AUTH_KEY!, 'base64');
  const salt = Buffer.alloc(16, 2);
  const pepper = createHmac('sha256', key).update('cst-password-v1').digest();
  const input = createHmac('sha256', pepper).update(password).digest();
  const hash = pbkdf2Sync(input, salt, 100_000, 32, 'sha256');
  const nonce = Buffer.alloc(12, 3);
  const cipher = createCipheriv('aes-256-gcm', createHmac('sha256', key).update('cst-totp-v1').digest(), nonce);
  cipher.setAAD(Buffer.from(ownerId));
  const encrypted = Buffer.concat([cipher.update(seed.base32), cipher.final(), cipher.getAuthTag()]);
  sqlite.prepare("INSERT INTO community_members(id,username,role,status,password_hash,totp_cipher,created_at) VALUES (?,'fixmy','owner','approved',?,?,?)")
    .run(ownerId, salt.toString('base64') + '.' + hash.toString('base64'),
      nonce.toString('base64') + '.' + encrypted.toString('base64'), new Date().toISOString());
  expect((await submit({ action: 'owner-enroll' }, { Cookie: '' })).status).toBe(400);
  const credentials = { action: 'sign-in', username: 'fixmy', password };
  const signin = await submit(credentials, { Cookie: '' });
  expect(await signin.json()).toEqual({ stage: 'verify' });
  expect(signin.headers.get('Set-Cookie')).toMatch(/Secure; HttpOnly; SameSite=Strict/);
  const challenge = signin.headers.get('Set-Cookie')!.split(';')[0];
  expect((await get('?view=moderation', challenge)).status).toBe(403);
  const code = new TOTP({ secret: seed }).generate();
  const verified = await submit({ action: 'owner-verify', code }, { Cookie: challenge });
  expect(verified.status).toBe(200);
  expect((await get('?view=moderation', verified.headers.get('Set-Cookie')!.split(';')[0])).status).toBe(200);
  const second = await submit(credentials, { Cookie: '' });
  expect((await submit({ action: 'owner-verify', code }, { Cookie: second.headers.get('Set-Cookie')!.split(';')[0] })).status).toBe(401);
});

function mockCommunityVerification() {
  const used = new Set<string>();
  vi.stubGlobal('fetch', vi.fn(async (input: string, options?: RequestInit) => {
    if (input.startsWith('https://raw.githubusercontent.com/')) return new Response('# Reviewed evidence');
    const token = (options?.body as URLSearchParams).get('response') ?? '';
    const success = !used.has(token);
    used.add(token);
    return Response.json({ success, hostname: 'localhost', action: token.startsWith('report-') ? 'report' : 'comment' });
  }));
}

it('publishes verified comments immediately and restricts changes to the commenter or site owner', async () => {
  mockCommunityVerification();
  const owner = seedSession('owner');
  const { id: caseId } = await (await post({ action: 'case', title: 'Public fixture', symptoms: 'One beep.' })).json();
  const comment = { action: 'comment', caseId, name: 'Repair reader', body: 'I observed the same symptom.' };
  expect((await submit({ ...comment, turnstile: 'report-wrong-action' }, { Cookie: '' })).status).toBe(403);
  expect((await submit({ ...comment, body: 'Serial number: CONSOLE123', turnstile: 'scrub' }, { Cookie: '' })).status).toBe(400);
  const posted = await submit({ ...comment, turnstile: 'fixture-token' }, { Cookie: '' });
  expect(posted.status).toBe(201);
  expect(posted.headers.get('Set-Cookie')).toMatch(/__Host-cst_commenter=.+; Path=\/; Max-Age=.+; Secure; HttpOnly; SameSite=Strict/);
  const browser = posted.headers.get('Set-Cookie')!.split(';')[0];
  const { id } = await posted.json();
  const read = (cookie = '') => get(`?view=comments&case=${caseId}`, cookie).then(response => response.json());
  expect(await read()).toMatchObject({ comments: [{ id, body: comment.body, canManage: 0 }], sitekey: 'fixture-sitekey' });
  expect((await read(browser)).comments).toMatchObject([{ canManage: 1 }]);
  expect((await read(owner)).comments).toMatchObject([{ canManage: 1 }]);
  expect((await submit({ ...comment, turnstile: 'fixture-token' }, { Cookie: '' })).status).toBe(403);
  const edit = { action: 'edit-comment', id, name: comment.name, body: 'Added test conditions.' };
  expect((await submit(edit, { Cookie: '' })).status).toBe(403);
  expect((await submit(edit, { Cookie: '__Host-cst_commenter=' + 'x'.repeat(43) })).status).toBe(404);
  expect((await submit({ ...edit, body: 'Serial number: CONSOLE123' }, { Cookie: browser })).status).toBe(400);
  expect((await submit(edit, { Cookie: browser })).status).toBe(200);
  expect((await read()).comments).toMatchObject([{ body: edit.body, editedAt: expect.any(String) }]);
  expect((await submit({ ...edit, body: 'Owner edit' }, { Cookie: owner })).status).toBe(200);
  expect((await submit({ action: 'remove-comment', id }, { Cookie: browser })).status).toBe(200);
  expect((await read()).comments).toEqual([]);
  const member = await submit({ ...comment, turnstile: 'member-comment' });
  expect(member.status).toBe(201);
  expect(member.headers.get('Set-Cookie')).toBeNull();
  const { id: memberComment } = await member.json();
  expect((await read(contributor)).comments).toMatchObject([{ id: memberComment, canManage: 1 }]);
  expect((await read(browser)).comments).toMatchObject([{ id: memberComment, canManage: 0 }]);
  expect((await submit({ action: 'remove-comment', id: memberComment }, { Cookie: owner })).status).toBe(200);
});

it('accepts private public reports and restricts dismissal and case removal to the site owner', async () => {
  mockCommunityVerification();
  const owner = seedSession('owner');
  const { id: caseId } = await (await post({ action: 'case', title: 'Public report target', symptoms: 'One beep.' })).json();
  const { id: otherCase } = await (await post({ action: 'case', title: 'Other case', symptoms: 'One beep.' })).json();
  const { id: recordId } = await (await post({ action: 'record', caseId, kind: 'repair', title: 'Public repair', notes: 'Test result' })).json();
  const { id: commentId } = await (await submit({ action: 'comment', caseId, body: 'Public text', turnstile: 'comment-token' })).json();
  const base = { action: 'report', caseId, reason: 'privacy', details: 'Private reporter notes.' };
  expect((await submit({ ...base, reason: 'unknown', turnstile: 'report-invalid' }, { Cookie: '' })).status).toBe(400);
  expect((await submit({ ...base, caseId: otherCase, commentId, turnstile: 'report-wrong-target' }, { Cookie: '' })).status).toBe(404);
  expect((await submit({ ...base, turnstile: 'comment-wrong-action' }, { Cookie: '' })).status).toBe(403);
  const flagged = await submit({ ...base, turnstile: 'report-case' }, { Cookie: '' });
  expect(flagged.status).toBe(201);
  const reporter = flagged.headers.get('Set-Cookie')!.split(';')[0];
  const { id: first } = await flagged.json();
  expect((await submit({ ...base, turnstile: 'report-duplicate' }, { Cookie: reporter })).status).toBe(409);
  expect((await submit({ ...base, commentId, turnstile: 'report-comment' }, { Cookie: reporter })).status).toBe(201);
  expect((await get('?view=moderation', contributor)).status).toBe(403);
  expect((await (await get('?view=moderation', owner)).json()).reports).toMatchObject(expect.arrayContaining([
    expect.objectContaining({ id: first, caseId, commentId: null, reason: 'privacy', details: base.details }),
    expect.objectContaining({ caseId, commentId, reason: 'privacy', body: 'Public text' }),
  ]));
  expect(JSON.stringify(await (await get(`?case=${caseId}`)).json())).not.toContain(base.details);
  expect((await submit({ action: 'dismiss-report', id: first }, { Cookie: reporter })).status).toBe(403);
  expect((await submit({ action: 'dismiss-report', id: first }, { Cookie: owner })).status).toBe(200);
  expect((await get(`?case=${caseId}`)).status).toBe(200);
  expect((await submit({ ...base, turnstile: 'report-second-case' })).status).toBe(201);
  expect((await submit({ action: 'remove-case', id: caseId })).status).toBe(403);
  expect((await submit({ action: 'remove-comment', id: commentId }, { Cookie: owner })).status).toBe(200);
  expect((await (await get('?view=moderation', owner)).json()).reports).toMatchObject([{ caseId, commentId: null }]);
  expect((await submit({ action: 'remove-case', id: caseId }, { Cookie: owner })).status).toBe(200);
  expect((await get(`?case=${caseId}`)).status).toBe(404);
  expect((await get(`?view=comments&case=${caseId}`)).status).toBe(404);
  expect((await get(`?compare=${caseId}&with=${otherCase}`)).status).toBe(404);
  expect((await submit({ action: 'vote', recordId, voted: true }, { Cookie: '' })).status).toBe(404);
  expect((await (await get('?view=repairs')).json()).records).toEqual([]);
  expect((await (await get('?view=moderation', owner)).json()).reports).toEqual([]);
  expect(sqlite.prepare('SELECT hidden FROM community_cases WHERE id=?').get(caseId)).toEqual({ hidden: 1 });
});

it('publishes reviewed cases without requiring an external evidence link', async () => {
  const owner = seedSession('owner');
  const { id } = await (await submit({ action: 'case', title: 'Private draft', symptoms: 'Raw notes' })).json();
  const publish = { action: 'moderate', id, kind: 'submission', decision: 'approve', reviewed: true,
    title: 'Reviewed case', notes: 'Verified one beep.', board: 'EDM-044' };
  expect((await get(`?case=${id}`)).status).toBe(404);
  expect((await submit(publish, { Cookie: owner })).status).toBe(200);
  expect(await (await get(`?case=${id}`)).json()).toMatchObject({
    case: { title: 'Reviewed case', symptoms: 'Verified one beep.' }, photoIds: [],
  });
});

it('keeps uploaded photos private until approved, strips metadata, and shows photos on the case and repair', async () => {
  const owner = seedSession('owner');
  const bucket = new Map<string, Uint8Array>();
  env.COMMUNITY_PHOTOS = {
    async put(id, bytes) { bucket.set(id, bytes); },
    async get(id) {
      const bytes = bucket.get(id);
      return bytes ? { body: new Blob([new Uint8Array(bytes)]).stream(), size: bytes.length } : null;
    },
    async delete(keys) { for (const key of keys) bucket.delete(key); },
  };
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAqADAAQAAAABAAAAAgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAgACAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A8iv/APj+uP8Aro/8zVSrd/8A8f1x/wBdH/maqV9gf0Yf/9k=', 'base64');
  const note = Buffer.from('Synthetic private EXIF test text');
  const app = Buffer.concat([Buffer.from([0xff, 0xe1, 0, note.length + 2]), note]);
  const withExif = new Uint8Array(Buffer.concat([jpeg.subarray(0, 2), app, jpeg.subarray(2)]));
  const upload = (data: object, cookie: string, bytes = withExif) => {
    const body = new FormData();
    body.set('submission', JSON.stringify(data));
    body.set('photo', new File([bytes], 'bench-fixture.jpg', { type: 'image/jpeg' }));
    return communityRequest(new Request(url, { method: 'POST', headers: { Origin: 'http://localhost', Cookie: cookie }, body }), env);
  };
  const image = (id: string, cookie = '', submission = '') => communityRequest(new Request(
    url + '/photo/' + id + (submission ? '?submission=' + submission : ''), { headers: { Cookie: cookie } }), env);
  const draft = { action: 'case', title: 'Case with photo', symptoms: 'Intermittent power' };
  expect((await upload(draft, '')).status).toBe(401);
  expect((await upload(draft, contributor, Uint8Array.from([255, 216, 0]))).status).toBe(400);
  const creation = await upload(draft, contributor);
  expect(creation.status).toBe(202);
  const { id: caseId } = await creation.json();
  const queue = await (await get('?view=moderation', owner)).json();
  const [photo] = queue.submissions[0].payload.photoIds;
  expect((await image(photo)).status).toBe(404);
  expect((await image(photo, contributor, caseId)).status).toBe(403);
  const preview = await image(photo, owner, caseId);
  expect(preview.status).toBe(200);
  expect(preview.headers.get('Content-Type')).toBe('image/jpeg');
  expect(Buffer.from(await preview.arrayBuffer()).includes(note)).toBe(false);
  const review = { action: 'moderate', kind: 'submission', decision: 'approve', reviewed: true, title: draft.title, notes: draft.symptoms, id: caseId };
  expect((await submit({ ...review, photoIds: ['0'.repeat(64)] }, { Cookie: owner })).status).toBe(400);
  expect((await submit({ ...review, photoIds: [photo] }, { Cookie: owner })).status).toBe(200);
  expect((await image(photo)).status).toBe(200);
  expect((await (await get(`?case=${caseId}`)).json()).photoIds).toEqual([photo]);

  const repair = await upload({ action: 'record', kind: 'repair', caseId, title: 'Test repair', result: 'pending' }, contributor);
  expect(repair.status).toBe(202);
  const { id: repairId } = await repair.json();
  const [repairPhoto] = (await (await get('?view=moderation', owner)).json()).submissions[0].payload.photoIds;
  expect((await submit({ ...review, id: repairId, title: 'Test repair', notes: '', photoIds: [repairPhoto] }, { Cookie: owner })).status).toBe(200);
  const detail = await (await get(`?case=${caseId}`)).json();
  expect(detail.records).toContainEqual(expect.objectContaining({ id: repairId, photoIds: [repairPhoto] }));

  const withheld = await upload({ ...draft, title: 'Case with an excluded photo' }, contributor);
  const { id: withheldId } = await withheld.json();
  const [excludedPhoto] = (await (await get('?view=moderation', owner)).json()).submissions[0].payload.photoIds;
  expect((await submit({ ...review, id: withheldId, photoIds: [] }, { Cookie: owner })).status).toBe(200);
  expect(bucket.has(excludedPhoto)).toBe(false);
  expect((await image(excludedPhoto)).status).toBe(404);
  expect((await submit({ action: 'remove-case', id: caseId }, { Cookie: owner })).status).toBe(200);
  expect((await image(photo)).status).toBe(404);
  expect((await image(repairPhoto)).status).toBe(404);
});


it('looks up related public cases by stable ID without publishing source links or hidden cases', async () => {
  const { id: visible } = await (await post({ action: 'case', title: 'Component test case', symptoms: 'Single beep' })).json();
  const { id: hidden } = await (await post({ action: 'case', title: 'Removed test case', symptoms: 'Worn connector' })).json();
  const { id: pending } = await (await submit({ action: 'case', title: 'Pending test case', symptoms: 'No video' })).json();
  sqlite.prepare('UPDATE community_cases SET hidden=1 WHERE id=?').run(hidden);
  const record = await post({ action: 'record', kind: 'log', caseId: visible, title: 'Diagnostic', code: '80810001',
    notes: 'Reading from an archived case', source: 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/example.md' });
  expect(record.status).toBe(202);
  const links = await get(`?view=case-links&ids=${visible},${hidden},${pending}`);
  expect(await links.json()).toEqual({ cases: [{ id: visible, title: 'Component test case' }] });
  expect((await get('?view=case-links&ids=invalid')).status).toBe(400);
  expect(JSON.stringify(await (await get('?view=library')).json())).not.toContain('github.com');
});
