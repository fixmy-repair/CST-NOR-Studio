import { useEffect, useState } from 'react';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setInstalled(window.matchMedia('(display-mode: standalone)').matches);
    const capture = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const done = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener('beforeinstallprompt', capture);
    window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', capture); window.removeEventListener('appinstalled', done); };
  }, []);
  if (installed) return null;
  return <button type="button" className="button install-app" onClick={async () => {
    if (prompt) { await prompt.prompt(); await prompt.userChoice; setPrompt(null); return; }
    const safari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
    window.alert(safari ? 'In Safari, choose File → Add to Dock to install C.S.T. NOR Studio.' :
      'Use your browser menu to install C.S.T. NOR Studio as an app. The hardware companion is installed separately.');
  }}>Install app</button>;
}
