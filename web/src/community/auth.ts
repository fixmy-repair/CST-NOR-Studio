import { Secret, TOTP } from 'otpauth';
import { CommunityError, field, response, type CommunityEnvironment, type CommunitySession } from './http';

const cookieName = '__Host-cst_session';
const ownerName = 'fixmy';
const iterations = 100_000;
const encoder = new TextEncoder();
type Stage = 'enroll' | 'verify' | 'active';
type Member = { id: string; username: string; role: 'owner' | 'contributor'; status: string; password_hash: string; totp_cipher: string | null };
export type Principal = Pick<Member, 'id' | 'username' | 'role'>;
type Session = Principal & { tokenId: string; stage: Stage; enrollment: string | null; attempts: number };

const base64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const bytes = (value: string) => Uint8Array.from(atob(value), character => character.charCodeAt(0));
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const digest = async (value: string) => base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

function same(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

async function hashPassword(env: CommunityEnvironment, password: string, salt: Uint8Array<ArrayBuffer> = random(16)) {
  if (!env.CST_AUTH_KEY) throw new CommunityError('Account sign-in is unavailable.', 503);
  const root = await crypto.subtle.importKey('raw', bytes(env.CST_AUTH_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const pepper = await crypto.subtle.sign('HMAC', root, encoder.encode('cst-password-v1'));
  const keyed = await crypto.subtle.importKey('raw', pepper, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const input = await crypto.subtle.sign('HMAC', keyed, encoder.encode(password));
  const key = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return `${base64(salt)}.${base64(new Uint8Array(hash))}`;
}

async function validPassword(env: CommunityEnvironment, password: string, stored: string) {
  const [salt] = stored.split('.');
  return same(await hashPassword(env, password, salt ? bytes(salt) : new Uint8Array(16)), stored);
}

function passwordInput(data: Record<string, unknown>, key: string, newPassword: boolean) {
  const password = data[key];
  if (typeof password !== 'string' || !password.length || password.length > 128 || (newPassword && password.length < 15)) {
    throw new CommunityError(newPassword ? 'Use a password with 15 to 128 characters.' : 'Enter your password.');
  }
  return password;
}

function usernameInput(data: Record<string, unknown>) {
  const username = field(data, 'username', 32, true).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) throw new CommunityError('Use 3 to 32 letters, numbers, dots, hyphens or underscores.');
  return username;
}

async function encryptionKey(env: CommunityEnvironment) {
  if (!env.CST_AUTH_KEY) throw new CommunityError('Account setup is unavailable.', 503);
  const root = await crypto.subtle.importKey('raw', bytes(env.CST_AUTH_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const key = await crypto.subtle.sign('HMAC', root, encoder.encode('cst-totp-v1'));
  return crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function seal(env: CommunityEnvironment, ownerId: string, seed: string) {
  const nonce = random(12);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(ownerId) },
    await encryptionKey(env), encoder.encode(seed));
  return `${base64(nonce)}.${base64(new Uint8Array(ciphertext))}`;
}

async function unseal(env: CommunityEnvironment, ownerId: string, encrypted: string) {
  const [nonce, ciphertext] = encrypted.split('.');
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(nonce), additionalData: encoder.encode(ownerId) },
    await encryptionKey(env), bytes(ciphertext));
  return new TextDecoder().decode(clear);
}

function otp(seed: string) {
  return new TOTP({ issuer: 'CST Research Studio', label: ownerName, algorithm: 'SHA1', digits: 6, period: 30,
    secret: Secret.fromBase32(seed) });
}

function totpStep(seed: string, code: string, now: number) {
  const delta = /^\d{6}$/.test(code) ? otp(seed).validate({ token: code, window: 1, timestamp: now }) : null;
  if (delta === null) throw new CommunityError('Enter a current code from your authenticator app.', 401);
  return Math.floor(now / 30_000) + delta;
}

export async function communitySession(request: Request, db: CommunitySession): Promise<Session | null> {
  const token = request.headers.get('Cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName+'='))?.slice(cookieName.length + 1);
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  return db.prepare(`SELECT m.id,m.username,m.role,s.id AS tokenId,s.stage,s.enrollment,s.attempts FROM community_sessions s
    JOIN community_members m ON m.id=s.member_id WHERE s.id=? AND s.expires_at>? AND m.status='approved'`)
    .bind(await digest(token), Date.now()).first<Session>();
}

export async function requireContributor(request: Request, db: CommunitySession): Promise<Principal> {
  const session = await communitySession(request, db);
  if (session?.stage !== 'active') throw new CommunityError('Sign in with an approved contributor account to submit cases or evidence.', 401);
  return session;
}

export async function requireOwner(request: Request, db: CommunitySession) {
  const session = await communitySession(request, db);
  if (session?.role !== 'owner' || session.stage !== 'active') throw new CommunityError('Owner sign-in with two-factor authentication is required.', 403);
  return session;
}

function sessionCookie(token: string, seconds: number) {
  return `${cookieName}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`;
}

async function issueSession(db: CommunitySession, member: Principal, stage: Stage, enrollment: string | null, previous?: Session | null) {
  const token = base64(random(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const lifetime = stage === 'active' ? 12 * 3600 : 600;
  const now = Date.now();
  await db.prepare('INSERT INTO community_sessions(id,member_id,stage,enrollment,expires_at) VALUES (?,?,?,?,?)')
    .bind(await digest(token), member.id, stage, enrollment, now + lifetime * 1000).run();
  await db.prepare('DELETE FROM community_sessions WHERE expires_at<=? OR id=?').bind(now, previous?.tokenId ?? null).run();
  return response({ stage }, 200, { 'Set-Cookie': sessionCookie(token, lifetime) });
}

export async function accountStatus(request: Request, db: CommunitySession, env: CommunityEnvironment) {
  const session = await communitySession(request, db);
  if (!session) return { stage: 'anonymous' };
  const { username, role, stage } = session;
  if (stage === 'enroll' && session.enrollment) {
    const setupKey = await unseal(env, session.id, session.enrollment);
    return { username, role, stage, setupKey, setupUri: otp(setupKey).toString() };
  }
  return { username, role, stage };
}

export async function accountAction(request: Request, db: CommunitySession, env: CommunityEnvironment,
  action: string, data: Record<string, unknown>) {
  const session = await communitySession(request, db);
  if (action === 'sign-out') {
    if (session) await db.prepare('DELETE FROM community_sessions WHERE id=?').bind(session.tokenId).run();
    return response({ stage: 'anonymous' }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (action === 'sign-up') {
    const username = usernameInput(data);
    const password = passwordInput(data, 'password', true);
    if (username === ownerName) throw new CommunityError('That username is reserved.', 409);
    const application = field(data, 'application', 1000, true);
    const result = await db.prepare(`INSERT INTO community_members(id,username,role,status,password_hash,application,created_at)
      VALUES (?,?,'contributor','pending',?,?,?) ON CONFLICT(username) DO NOTHING`)
      .bind(crypto.randomUUID(), username, await hashPassword(env, password), application, new Date().toISOString()).run();
    if (!result.meta.changes) throw new CommunityError('That username is already in use.', 409);
    return response({ stage: 'pending' }, 202);
  }
  if (action === 'sign-in') {
    const username = usernameInput(data);
    const password = passwordInput(data, 'password', false);
    if (!(await env.COMMUNITY_LIMIT?.limit({ key: 'sign-in:' + username }))?.success) {
      throw new CommunityError('Too many sign-in attempts. Try again in a minute.', 429);
    }
    let member = await db.prepare('SELECT id,username,role,status,password_hash,totp_cipher FROM community_members WHERE username=?')
      .bind(username).first<Member>();
    if (username === ownerName && !member?.totp_cipher && env.CST_OWNER_TEMP_PASSWORD && env.CST_OWNER_SETUP_CODE) {
      const setupCode = field(data, 'setupCode', 120);
      const checks = await Promise.all([digest(password), digest(env.CST_OWNER_TEMP_PASSWORD), digest(setupCode), digest(env.CST_OWNER_SETUP_CODE)]);
      if (!same(checks[0], checks[1]) || !same(checks[2], checks[3])) throw new CommunityError('Check the owner password and private setup code.', 401);
      if (!member) {
        await db.prepare(`INSERT INTO community_members(id,username,role,status,password_hash,created_at)
          VALUES (?,?,'owner','approved','',?) ON CONFLICT(username) DO NOTHING`)
          .bind(crypto.randomUUID(), ownerName, new Date().toISOString()).run();
        member = await db.prepare('SELECT id,username,role,status,password_hash,totp_cipher FROM community_members WHERE username=?')
          .bind(ownerName).first<Member>();
      }
      if (!member || member.totp_cipher) throw new CommunityError('Sign in with the enrolled owner password.', 409);
      const seed = new Secret({ size: 20 }).base32;
      return issueSession(db, member, 'enroll', await seal(env, member.id, seed), session);
    }
    if (!(await validPassword(env, password, member?.password_hash ?? '')) || !member) throw new CommunityError('Username or password is incorrect.', 401);
    if (member.status !== 'approved') {
      throw new CommunityError(member.status === 'pending' ? 'Your contributor application is awaiting approval.' : 'This contributor account is unavailable.', 403);
    }
    return issueSession(db, member, member.role === 'owner' ? 'verify' : 'active', null, session);
  }
  if (action !== 'owner-enroll' && action !== 'owner-verify') throw new CommunityError('Unknown account action.');
  const enrolling = action === 'owner-enroll';
  if (session?.role !== 'owner' || session.stage !== (enrolling ? 'enroll' : 'verify')) {
    throw new CommunityError('Sign in to continue owner verification.', 401);
  }
  const attempts = await db.prepare('UPDATE community_sessions SET attempts=attempts+1 WHERE id=? AND attempts<5')
    .bind(session.tokenId).run();
  if (!attempts.meta.changes) throw new CommunityError('Too many attempts. Sign in again.', 429);
  const code = field(data, 'code', 6, true);
  const member = await db.prepare('SELECT * FROM community_members WHERE id=?').bind(session.id).first<Member>();
  const encrypted = enrolling ? session.enrollment : member?.totp_cipher;
  if (!member || !encrypted) throw new CommunityError('Sign in to continue owner verification.', 401);
  const step = totpStep(await unseal(env, member.id, encrypted), code, Date.now());
  const update = enrolling
    ? db.prepare('UPDATE community_members SET password_hash=?,totp_cipher=?,last_totp_step=? WHERE id=? AND totp_cipher IS NULL')
      .bind(await hashPassword(env, passwordInput(data, 'newPassword', true)), encrypted, step, member.id)
    : db.prepare('UPDATE community_members SET last_totp_step=? WHERE id=? AND last_totp_step<?')
      .bind(step, member.id, step);
  if (!(await update.run()).meta.changes) throw new CommunityError('Use the next authenticator code or sign in again.', 401);
  return issueSession(db, member, 'active', null, session);
}
