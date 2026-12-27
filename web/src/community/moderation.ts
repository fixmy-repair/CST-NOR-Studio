import { communityCaseStatuses, communityId, communityPageSize, communityReportReasons, recordedBoard, recordedCode, recordedSequence } from './contract';
import { CommunityError, field, response, type CommunityEnvironment, type CommunitySession } from './http';
import { communitySession, requireOwner } from './auth';
import { validateMeasurementReadings } from '../research/measurement';

const privateText = /chatgpt\.(?:com|site)|chat\.openai\.com|\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:serial number|s\/n|console id)\s*[:=]\s*\w{6,}|\/Users\/|[A-Za-z]:\\Users\\/i;
const evidenceUrl = /^https:\/\/github\.com\/fixmy-repair\/CST-NOR-Studio\/blob\/([a-f0-9]{40})\/(docs\/evidence\/[\w.-]+\.md)(?:#[-\w]+)?$/;

function publicText(value: string) {
  if (privateText.test(value)) throw new CommunityError('Remove private links, identifiers, or contact details before publication.');
}

export function communitySitekey(env: CommunityEnvironment, request: Request) {
  return env.CST_TURNSTILE_SECRET && env.CST_TURNSTILE_HOSTNAME === new URL(request.url).hostname ? env.CST_TURNSTILE_SITEKEY ?? '' : '';
}

async function verifyTurnstile(request: Request, env: CommunityEnvironment, token: string, action: string) {
  if (!communitySitekey(env, request) || !env.CST_TURNSTILE_SECRET) throw new CommunityError('Cloudflare verification is unavailable.', 503);
  const body = new URLSearchParams({ secret: env.CST_TURNSTILE_SECRET, response: token });
  const address = request.headers.get('CF-Connecting-IP');
  if (address) body.set('remoteip', address);
  const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body, signal: AbortSignal.timeout(8000),
  }).then(async result => result.ok ? await result.json() as { success: boolean; hostname?: string; action?: string } : null)
    .catch(() => null);
  if (check?.success !== true || check.action !== action || check.hostname !== env.CST_TURNSTILE_HOSTNAME) {
    throw new CommunityError('Complete the Cloudflare verification and try again.', 403);
  }
}

const visitorCookie = '__Host-cst_commenter';
const visitorLifetime = 365 * 24 * 60 * 60;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;

function browserToken(request: Request) {
  const raw = request.headers.get('Cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(visitorCookie + '='))?.slice(visitorCookie.length + 1);
  return raw && tokenPattern.test(raw) ? raw : null;
}

async function browserKey(token: string | null) {
  if (!token) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

async function commentViewer(request: Request, db: CommunitySession) {
  const session = await communitySession(request, db);
  return session?.stage === 'active' ? session : null;
}

async function writer(request: Request, db: CommunitySession) {
  const account = await commentViewer(request, db);
  if (account) return { memberId: account.id, key: null, headers: undefined };
  const existing = browserToken(request);
  const token = existing ?? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { memberId: null, key: await browserKey(token), headers: existing ? undefined : {
    'Set-Cookie': `${visitorCookie}=${token}; Path=/; Max-Age=${visitorLifetime}; Secure; HttpOnly; SameSite=Strict`,
  } };
}

function targetId(data: Record<string, unknown>, key: string) {
  const id = field(data, key, 36, true);
  if (!communityId.test(id)) throw new CommunityError('Check the selected item.');
  return id;
}

function commentText(data: Record<string, unknown>) {
  const name = field(data, 'name', 48) || 'Anonymous';
  const body = field(data, 'body', 2000, true);
  publicText(name);
  publicText(body);
  return { name, body };
}

export async function commentsPage(request: Request, db: CommunitySession, env: CommunityEnvironment, id: string, offset: number) {
  if (!communityId.test(id)) throw new CommunityError('Case not found.', 404);
  const visible = await db.prepare('SELECT id FROM community_cases WHERE id=? AND hidden=0').bind(id).first();
  if (!visible) throw new CommunityError('Case not found.', 404);
  const viewer = await commentViewer(request, db);
  const comments = await db.prepare(`SELECT id,display_name AS name,body,created_at AS createdAt,edited_at AS editedAt,
    CASE WHEN ?=1 OR author_id=? OR author_key=? THEN 1 ELSE 0 END AS canManage FROM community_comments
    WHERE case_id=? AND status='approved' AND removed_at IS NULL ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`)
    .bind(Number(viewer?.role === 'owner'), viewer?.id ?? null, await browserKey(browserToken(request)), id, communityPageSize + 1, offset).all();
  return { comments: comments.results.slice(0, communityPageSize), more: comments.results.length > communityPageSize,
    sitekey: communitySitekey(env, request) };
}

export async function submitComment(request: Request, db: CommunitySession, env: CommunityEnvironment, data: Record<string, unknown>) {
  const caseId = targetId(data, 'caseId');
  const { name, body } = commentText(data);
  await verifyTurnstile(request, env, field(data, 'turnstile', 2048, true), 'comment');
  const author = await writer(request, db);
  const id = crypto.randomUUID();
  const submitted = await db.prepare(`INSERT INTO community_comments(id,case_id,display_name,body,created_at,status,author_id,author_key)
    SELECT ?,id,?,?,?,'approved',?,? FROM community_cases WHERE id=? AND hidden=0`)
    .bind(id, name, body, new Date().toISOString(), author.memberId, author.key, caseId).run();
  if (!submitted.meta.changes) throw new CommunityError('Case not found.', 404);
  return response({ id }, 201, author.headers);
}

export async function changeComment(request: Request, db: CommunitySession, data: Record<string, unknown>, remove: boolean) {
  const id = targetId(data, 'id');
  const viewer = await commentViewer(request, db);
  const key = await browserKey(browserToken(request));
  if (!viewer && !key) throw new CommunityError('Only the commenter or site owner can change this comment.', 403);
  const now = new Date().toISOString();
  const { name, body } = remove ? { name: '', body: '' } : commentText(data);
  const update = remove ? "removed_at=?,status='rejected'" : 'edited_at=?,display_name=?,body=?';
  const values = remove ? [now] : [now, name, body];
  const result = await db.prepare(`UPDATE community_comments SET ${update}
    WHERE id=? AND status='approved' AND removed_at IS NULL
    AND EXISTS(SELECT 1 FROM community_cases c WHERE c.id=case_id AND c.hidden=0)
    AND (?=1 OR author_id=? OR author_key=?)`)
    .bind(...values, id, Number(viewer?.role === 'owner'), viewer?.id ?? null, key).run();
  if (!result.meta.changes) throw new CommunityError('This comment is unavailable or you cannot change it.', 404);
  return response({ id });
}

export async function removeCase(request: Request, db: CommunitySession, data: Record<string, unknown>) {
  await requireOwner(request, db);
  const id = targetId(data, 'id');
  const result = await db.prepare('UPDATE community_cases SET hidden=1 WHERE id=? AND hidden=0').bind(id).run();
  if (!result.meta.changes) throw new CommunityError('Case not found.', 404);
  return response({ id });
}

export async function fileReport(request: Request, db: CommunitySession, env: CommunityEnvironment, data: Record<string, unknown>) {
  const caseId = targetId(data, 'caseId');
  const commentId = data.commentId == null ? null : targetId(data, 'commentId');
  const reason = field(data, 'reason', 16, true);
  const details = field(data, 'details', 500);
  if (!Object.hasOwn(communityReportReasons, reason)) throw new CommunityError('Choose a reason for reporting.');
  await verifyTurnstile(request, env, field(data, 'turnstile', 2048, true), 'report');
  const reporter = await writer(request, db);
  const id = crypto.randomUUID();
  try {
    const result = await db.prepare(`INSERT INTO community_reports(id,case_id,comment_id,reporter_key,reason,details,created_at)
      SELECT ?,c.id,?,?,?,?,? FROM community_cases c WHERE c.id=? AND c.hidden=0
      AND (? IS NULL OR EXISTS(SELECT 1 FROM community_comments a
        WHERE a.id=? AND a.case_id=c.id AND a.status='approved' AND a.removed_at IS NULL))`)
      .bind(id, commentId, reporter.memberId ? 'member:' + reporter.memberId : 'browser:' + reporter.key, reason, details,
        new Date().toISOString(), caseId, commentId, commentId).run();
    if (!result.meta.changes) throw new CommunityError('The item being reported is unavailable.', 404);
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed:')) {
      throw new CommunityError('You already reported this item.', 409);
    }
    throw error;
  }
  return response({ id }, 201, reporter.headers);
}

export async function dismissReport(request: Request, db: CommunitySession, data: Record<string, unknown>) {
  await requireOwner(request, db);
  const id = targetId(data, 'id');
  const result = await db.prepare('UPDATE community_reports SET resolved_at=? WHERE id=? AND resolved_at IS NULL')
    .bind(new Date().toISOString(), id).run();
  if (!result.meta.changes) throw new CommunityError('This report is already resolved or unavailable.', 404);
  return response({ id });
}

export async function moderationQueue(request: Request, db: CommunitySession) {
  await requireOwner(request, db);
  const [members, submissions, reports] = await Promise.all([
    db.prepare(`SELECT id,username,application,created_at AS createdAt FROM community_members WHERE status='pending' ORDER BY created_at,id LIMIT 40`).all(),
    db.prepare(`SELECT s.id,s.action,s.case_id AS caseId,s.payload,s.created_at AS createdAt,m.username,c.title AS caseTitle
      FROM community_submissions s LEFT JOIN community_members m ON m.id=s.contributor_id LEFT JOIN community_cases c ON c.id=s.case_id
      WHERE NOT EXISTS (SELECT 1 FROM community_submission_decisions d WHERE d.submission_id=s.id)
      ORDER BY s.created_at, COALESCE(s.payload->>'batchId',s.id), s.payload->>'batchPosition',s.id LIMIT 40`)
      .all<{ payload: string }>(),
    db.prepare(`SELECT r.id,r.case_id AS caseId,r.comment_id AS commentId,r.reason,r.details,r.created_at AS createdAt,
        c.title AS caseTitle,a.display_name AS name,a.body
      FROM community_reports r JOIN community_cases c ON c.id=r.case_id
      LEFT JOIN community_comments a ON a.id=r.comment_id
      WHERE r.resolved_at IS NULL AND c.hidden=0 AND (a.id IS NULL OR a.removed_at IS NULL)
      ORDER BY r.created_at,r.id LIMIT 40`).all(),
  ]);
  return { signups: members.results, submissions: submissions.results.map(item => ({ ...item, payload: JSON.parse(item.payload) })), reports: reports.results };
}

async function verifyEvidence(source: string) {
  const match = evidenceUrl.exec(source);
  if (!match) throw new CommunityError('Use a commit-pinned Markdown link in the CST-NOR-Studio evidence folder.');
  const result = await fetch(`https://raw.githubusercontent.com/fixmy-repair/CST-NOR-Studio/${match[1]}/${match[2]}`, {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!result?.ok || !result.body) throw new CommunityError('The GitHub evidence could not be verified.');
  const reader = result.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let text = '';
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length > 131072) throw new CommunityError('The GitHub evidence file is too large.');
      text += decoder.decode(part.value, { stream: true });
    }
    if (!(text += decoder.decode()).trim()) throw new CommunityError('The GitHub evidence file is empty.');
  } catch (error) {
    if (error instanceof CommunityError) throw error;
    throw new CommunityError('The GitHub evidence could not be read as UTF-8 Markdown.');
  } finally { await reader.cancel().catch(() => {}); }
  publicText(text);
}

const optionalTemperature = (value: unknown) => typeof value === 'number' && value >= -273.15 && value <= 255.99 ? value : undefined;
type PendingSubmission = { id: string; action: 'case' | 'record'; case_id: string | null; created_at: string; payload: string };

async function reviewedPublication(submission: PendingSubmission, data: Record<string, unknown>) {
  const initial = JSON.parse(submission.payload);
  const forCase = submission.action === 'case';
  const kind = initial.kind ?? 'evidence';
  const caseId = forCase ? submission.id : submission.case_id;
  const title = field(data, 'title', 160, true);
  const source = field(data, 'source', 640, true);
  const notes = field(data, 'notes', forCase ? 2500 : 3500, forCase);
  const verification = field(data, 'verification', 1500, kind === 'validation');
  if (verification && kind !== 'validation' && kind !== 'repair') throw new CommunityError('Verification belongs to a repair or validation.');
  const measurements = (() => {
    if (data.includeMeasurements !== true || !initial.measurements?.length) return [];
    try { return validateMeasurementReadings(initial.measurements, kind === 'measurement', true); }
    catch (error) { throw new CommunityError(error instanceof Error ? error.message : 'Check the measurement readings.'); }
  })();
  const hasDiagnostic = kind === 'log' && (initial.code || initial.sequence ||
    optionalTemperature(initial.socTemperatureC) !== undefined || optionalTemperature(initial.ambientTemperatureC) !== undefined);
  if (!notes && !measurements.length && !hasDiagnostic && !verification) throw new CommunityError('Add the reviewed observations.');
  const base = { caseId, classification: 'Community reported', source, createdAt: submission.created_at };
  const records = [{
    ...base, id: forCase ? crypto.randomUUID() : submission.id, kind: kind === 'validation' ? 'evidence' : kind,
    title, notes, code: initial.code ?? '', sequence: initial.sequence ?? '', result: initial.result || undefined,
    relatedId: initial.relatedId || undefined, relation: initial.relation || undefined, verification: verification || undefined,
    validatesRepair: kind === 'validation' ? initial.repairId : undefined, measurements: measurements.length ? measurements : undefined,
    socTemperatureC: optionalTemperature(initial.socTemperatureC), ambientTemperatureC: optionalTemperature(initial.ambientTemperatureC),
  }];
  const cases = [];
  if (forCase) {
    const board = field(data, 'board', 48);
    const model = field(data, 'model', 48);
    const status = field(data, 'status', 24) || 'Open';
    if ((board && recordedBoard(board) !== board) || (model && !/^CFI-[A-Z0-9]{4,5}(?: [A-Z0-9]{3,5})?$/.test(model))
      || status === 'Archived' || !(communityCaseStatuses as readonly string[]).includes(status)) throw new CommunityError('Check the reviewed board, model, and status.');
    cases.push({ id: caseId, title, symptoms: notes, board, model, status, edition: field(data, 'edition', 48),
      boardNotes: field(data, 'boardNotes', 2500), createdAt: submission.created_at });
    for (const uart of initial.uartRecords ?? []) {
      const code = recordedCode(uart.code);
      const step = uart.sequence ? recordedSequence(uart.sequence) : '';
      if (!communityId.test(uart.id) || !code || step === null) throw new CommunityError('The UART details could not be verified.');
      records.push({ ...base, id: uart.id, kind: 'log', title: `UART / EMC ${code}${step ? ' · PSQ '+step : ''}`, notes: '',
        code, sequence: step, result: undefined, relatedId: undefined, relation: undefined, verification: undefined,
        validatesRepair: undefined, measurements: undefined, socTemperatureC: optionalTemperature(uart.socTemperatureC),
        ambientTemperatureC: optionalTemperature(uart.ambientTemperatureC) });
    }
  }
  const links = kind === 'validation' ? [{ recordId: submission.id, targetId: initial.repairId, relation: 'related' }] : [];
  const document = JSON.stringify({ cases, records, links });
  publicText(document);
  await verifyEvidence(source);
  return document;
}

export async function moderate(request: Request, db: CommunitySession, data: Record<string, unknown>) {
  const owner = await requireOwner(request, db);
  const id = field(data, 'id', 36, true);
  const kind = field(data, 'kind', 16, true);
  const decision = field(data, 'decision', 8, true);
  if (!communityId.test(id) || (decision !== 'approve' && decision !== 'reject')) throw new CommunityError('Check the review decision.');
  if (decision === 'approve' && data.reviewed !== true) throw new CommunityError('Confirm that you reviewed the submission.');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const now = new Date().toISOString();
  let changes: number;
  if (kind === 'signup') {
    changes = (await db.prepare(`UPDATE community_members SET status=?,decided_at=? WHERE id=? AND role='contributor' AND status='pending'`)
      .bind(status,now,id).run()).meta.changes;
  } else if (kind === 'submission') {
    const submission = await db.prepare('SELECT * FROM community_submissions WHERE id=?').bind(id).first<PendingSubmission>();
    if (!submission) throw new CommunityError('Submission not found.', 404);
    const payload = decision === 'approve' ? await reviewedPublication(submission, data) : null;
    const publication = payload ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
      .then(value => Array.from(new Uint8Array(value), b => b.toString(16).padStart(2,'0')).join('')) : null;
    changes = (await db.prepare(`INSERT INTO community_submission_decisions(submission_id,decision,publication,payload)
      VALUES (?,?,?,?) ON CONFLICT(submission_id) DO NOTHING`).bind(id,decision,publication,payload).run()).meta.changes;
  } else throw new CommunityError('Unknown review type.');
  if (!changes) throw new CommunityError('This item is already reviewed or unavailable.', 409);
  return response({ decision, reviewer: owner.username });
}
