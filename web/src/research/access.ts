import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type ResearchAccessConfig = {
  RESEARCH_ORIGIN?: string;
  ACCESS_ISSUER?: string;
  ACCESS_AUDIENCE?: string;
};

export function accessConfig(env: ResearchAccessConfig) {
  const { RESEARCH_ORIGIN: origin, ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience } = env;
  if (!origin || !issuer || !audience || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !/^[0-9a-f]{64}$/.test(audience)) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin) return null;
  } catch {
    return null;
  }
  return { origin, issuer, audience };
}

type Access = NonNullable<ReturnType<typeof accessConfig>>;
let remote: { issuer: string; keys: JWTVerifyGetKey } | undefined;

export async function researchIdentity(request: Request, config: Access, keys?: JWTVerifyGetKey) {
  if (new URL(request.url).origin !== config.origin) return null;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 16_384) return null;
  if (!keys) {
    if (remote?.issuer !== config.issuer) {
      remote = { issuer: config.issuer, keys: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', config.issuer)) };
    }
    keys = remote.keys;
  }
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ['RS256'], issuer: config.issuer, audience: config.audience,
      requiredClaims: ['exp', 'iat', 'sub'],
    });
    if (typeof payload.email !== 'string' || !payload.email || typeof payload.sub !== 'string' || !payload.sub) return null;
    return { email: payload.email, subject: payload.sub };
  } catch {
    return null;
  }
}
