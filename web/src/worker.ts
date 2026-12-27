import { communityPath, communityPhotoPath } from './community/contract';
import { communityRequest, type CommunityEnvironment } from './community/worker';

const release = {
  version: '0.1.0-preview.6',
  status: 'preview',
  downloads: [
    {
      platform: 'macOS Apple Silicon',
      os: 'mac',
      filename: 'CST-NOR-Companion-macOS-arm64-0.1.0-preview.6.zip',
      sha256: 'f0f3ffd2509343a2587f65654f860148801a942c617b16e47d5f21431d941637',
      size: 43584320,
    },
    {
      platform: 'Windows x64',
      os: 'windows',
      filename: 'CST-NOR-Companion-Windows-x64-0.1.0-preview.6.zip',
      sha256: '933d594998c610dee5c00e6155ce4010762a2d26421d47aa97697d5d3991888f',
      size: 96254241,
    },
  ],
} as const;

interface ReleaseObject {
  body: ReadableStream<Uint8Array>;
  size: number;
}

interface Env extends CommunityEnvironment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  COMPANION_RELEASES: {
    get(key: string): Promise<ReleaseObject | null>;
    head(key: string): Promise<{ size: number } | null>;
  };
}

const downloadBase = '/companion/download/';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === communityPath || url.pathname.startsWith(communityPhotoPath)) return communityRequest(request, env);
    if (url.pathname === '/companion/releases.json') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      const downloads = release.downloads.map(({ filename, ...item }) => ({ ...item, url: `${downloadBase}${filename}` }));
      return new Response(request.method === 'HEAD' ? null : JSON.stringify({ version: release.version, status: release.status, downloads }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' },
      });
    }
    if (url.pathname.startsWith(downloadBase)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      const item = release.downloads.find(entry => url.pathname === `${downloadBase}${entry.filename}`);
      if (!item) return new Response('Release not found', { status: 404 });
      const key = `releases/${item.filename}`;
      const object = request.method === 'HEAD' ? await env.COMPANION_RELEASES.head(key) : await env.COMPANION_RELEASES.get(key);
      if (!object) return new Response('Release not found', { status: 404 });
      return new Response(request.method === 'HEAD' ? null : (object as ReleaseObject).body, {
        headers: {
        'Content-Type': item.filename.endsWith('.dmg') ? 'application/x-apple-diskimage' : 'application/zip',
          'Content-Length': String(object.size),
          'Content-Disposition': `attachment; filename="${item.filename}"`,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'X-Checksum-Sha256': item.sha256,
        },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
