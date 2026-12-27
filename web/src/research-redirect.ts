import { publicWorkbenchOrigin } from './research/catalog-receipt';

const shareable = new Set(['q', 'scope', 'case', 'record', 'compare', 'with', 'match', 'psq', 'board', 'mask', 'kind']);

export default {
  fetch(request: Request): Response {
    const source = new URL(request.url);
    if (source.pathname.startsWith('/__cst/') || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return new Response('Research is available on the public NOR Studio site.', {
        status: 410, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    const target = new URL('/#research', publicWorkbenchOrigin);
    for (const [key, value] of source.searchParams) {
      if (shareable.has(key) && value.length <= 160) target.searchParams.set(key, value);
    }
    const code = source.searchParams.get('code');
    if (code && /^(?:0x)?[0-9a-f]{8}$/i.test(code) && !target.searchParams.has('q')) {
      target.searchParams.set('q', code);
      target.searchParams.set('scope', 'all');
    }
    return new Response(null, { status: 302, headers: { Location: target.href, 'Cache-Control': 'no-store' } });
  },
};
