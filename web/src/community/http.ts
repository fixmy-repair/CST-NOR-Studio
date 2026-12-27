interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface CommunitySession { prepare(sql: string): Statement }

export interface CommunityEnvironment {
  COMMUNITY_PHOTOS?: {
    put(key: string, value: Uint8Array): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
    delete(keys: string[]): Promise<void>;
  };
  CST_AUTH_KEY?: string;
  CST_TURNSTILE_SITEKEY?: string;
  CST_TURNSTILE_SECRET?: string;
  CST_TURNSTILE_HOSTNAME?: string;
  COMMUNITY_DB?: { withSession(constraint: 'first-primary'): CommunitySession };
  COMMUNITY_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export class CommunityError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function response(data: unknown, status = 200, headers?: HeadersInit) {
  const result = new Headers(headers);
  result.set('Cache-Control', 'no-store');
  result.set('X-Content-Type-Options', 'nosniff');
  return Response.json(data, { status, headers: result });
}

export function field(data: Record<string, unknown>, key: string, limit: number, required = false) {
  const value = Object.hasOwn(data, key) ? data[key] : '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim()) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) {
    throw new CommunityError(`Check the ${key} field.`);
  }
  return value.trim();
}

