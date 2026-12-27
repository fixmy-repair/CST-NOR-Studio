import { useEffect, useRef } from 'react';

type Widget = {
  render(node: HTMLElement, options: { sitekey: string; action: string; callback: (token: string) => void;
    'expired-callback': () => void; 'error-callback': () => void; size: 'flexible'; theme: 'light' }): string;
  remove(id: string): void;
};
let loadingWidget: Promise<Widget> | undefined;

function loadTurnstile() {
  const browser = window as Window & { turnstile?: Widget };
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  loadingWidget ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script');
    const failed = () => { loadingWidget = undefined; script.remove(); reject(new Error('Verification did not load.')); };
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.addEventListener('load', () => browser.turnstile ? resolve(browser.turnstile) : failed(), { once: true });
    script.addEventListener('error', failed, { once: true });
    document.head.append(script);
  });
  return loadingWidget;
}

export default function CommunityVerification({ sitekey, action, onToken, onError }: {
  sitekey: string; action: 'comment' | 'report'; onToken: (value: string) => void; onError: (value: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    const failed = () => {
      if (!active) return;
      onToken('');
      onError('Cloudflare verification is unavailable.');
    };
    void loadTurnstile().then(api => {
      if (!active) return;
      const id = api.render(node, { sitekey, action, size: 'flexible', theme: 'light',
        callback: onToken, 'expired-callback': () => onToken(''), 'error-callback': failed });
      cleanup = () => api.remove(id);
    }).catch(failed);
    return () => { active = false; cleanup?.(); };
  }, [sitekey, action, onToken, onError]);
  return <div ref={container}/>;
}
