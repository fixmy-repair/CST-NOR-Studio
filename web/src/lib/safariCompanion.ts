const origin = 'https://cst-nor-studio.newmecha.workers.dev';
const channel = 'cst-nor-companion/1';

export const openCompanionUrl = 'cst-nor://open';
// Enable this in production when the public installer includes the Safari extension.
export const safariCompanionEnabled = !import.meta.env.PROD || import.meta.env.PUBLIC_SAFARI_COMPANION === '1';

export function usesSafariExtension(): boolean {
  if (!safariCompanionEnabled || typeof window === 'undefined' || window.location.origin !== origin ||
      typeof navigator === 'undefined') return false;
  const { userAgent, maxTouchPoints } = navigator;
  return /Macintosh/.test(userAgent) && !(maxTouchPoints > 1) &&
    /(?:AppleWebKit|Safari)\/\d/.test(userAgent) &&
    !/(?:Chrome|Chromium|Edg|OPR|Firefox)\/\d/.test(userAgent);
}

export async function safariCompanionRequest(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = headers.get('X-CH34X-Token');
  const { signal } = init;
  signal?.throwIfAborted();
  if (init.body != null && typeof init.body !== 'string') {
    throw new Error('Safari companion requests use JSON messages.');
  }
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timeout = window.setTimeout(() => {
      cleanUp();
      reject(new Error('In Safari Settings → Extensions, enable C.S.T. NOR Companion and allow this website. Then try Connect again.'));
    }, 10_000);

    function cleanUp() {
      window.clearTimeout(timeout);
      window.removeEventListener('message', receive);
      signal?.removeEventListener('abort', abort);
    }

    function abort() {
      cleanUp();
      reject(signal?.reason);
    }

    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== origin || event.data?.channel !== channel ||
          event.data.direction !== 'response' || event.data.id !== id) return;
      cleanUp();
      const { status, body, error } = event.data.response ?? {};
      if (typeof status !== 'number' || !Number.isInteger(status) || status < 200 || status > 599 ||
          typeof body !== 'string') {
        reject(new Error(typeof error === 'string' ? error : 'The Safari companion returned an invalid response.'));
        return;
      }
      resolve(new Response([204, 205, 304].includes(status) ? null : body, { status }));
    }

    signal?.addEventListener('abort', abort, { once: true });
    window.addEventListener('message', receive);
    window.postMessage({
      channel, id, direction: 'request',
      request: {
        path,
        method: init.method ?? 'GET',
        ...(token ? { token } : {}),
        ...(init.body != null ? { body: init.body } : {}),
      },
    }, origin);
  });
}
