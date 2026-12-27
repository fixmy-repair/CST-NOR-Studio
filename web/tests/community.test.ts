import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { communityRequest, type CommunityEnvironment } from '../src/community/worker';

const url = 'http://localhost/__cst/community';
let sqlite: DatabaseSync;
let env: CommunityEnvironment;
let allowed: boolean;

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  for (const migration of ['0001_community.sql', '0002_reviewed_cases.sql']) {
    sqlite.exec(readFileSync(new URL(`../migrations/community/${migration}`, import.meta.url), 'utf8'));
  }
  allowed = true;
  env = {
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
afterEach(() => sqlite.close());

const post = (data: Record<string, unknown>, headers?: Record<string, string>) => communityRequest(new Request(url, {
  method: 'POST',
  headers: { Origin: 'http://localhost', 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(data),
}), env);
const get = (query: string, cookie = '') => communityRequest(new Request(url + query, { headers: { Cookie: cookie } }), env);

it('accepts account-free public cases, links Markdown evidence, and counts a repair vote once per browser', async () => {
  const submission = await post({ action: 'case', title: 'Shutdown', board: 'EDM-044', symptoms: 'Powers off after two seconds.' });
  expect(submission.status).toBe(201);
  const { id: caseId } = await submission.json();
  const markdown = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/808710xx.md';
  const evidence = await post({ action: 'record', caseId, kind: 'evidence', title: 'Captured diagnostic', notes: 'Logged again on cold start.',
    code: '0x80871055', sequence: '0x204a', source: markdown });
  expect(evidence.status).toBe(201);
  const { id: relatedId } = await evidence.json();
  const repair = await post({ action: 'record', caseId, kind: 'repair', title: 'Verified test fixture', notes: 'Passed three cold starts.',
    relatedId, relation: 'supports' });
  expect(repair.status).toBe(201);
  const { id: recordId } = await repair.json();

  const upvote = await post({ action: 'vote', recordId, voted: true });
  expect(await upvote.json()).toEqual({ votes: 1, voted: true });
  const cookie = upvote.headers.get('Set-Cookie')!.split(';')[0];
  expect(await (await post({ action: 'vote', recordId, voted: true }, { Cookie: cookie })).json()).toEqual({ votes: 1, voted: true });
  const detail = await get('?case=' + caseId, cookie);
  expect(detail.headers.get('Cache-Control')).toBe('no-store');
  expect((await detail.json()).records).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: relatedId, source: markdown, code: '80871055', sequence: '204A' }),
    expect.objectContaining({ id: recordId, votes: 1, voted: 1, relatedId, relatedTitle: 'Captured diagnostic' }),
  ]));
  expect((await (await get('?q=80871055')).json()).counts).toEqual({ cases: 1, records: 2, repairs: 1, backed: 1 });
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
    id: hypothesis, classification: 'Researcher hypothesis', archiveLinks: [{ id: base, title: 'UART log', relation: 'related' }],
  }));
  expect(detail.records[0]).not.toHaveProperty('publication');
  expect(detail.case).not.toHaveProperty('publication');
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
