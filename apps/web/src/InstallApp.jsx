import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';

const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => { installPrompt = null; });

function instructions() {
  const { userAgent, platform, maxTouchPoints } = navigator;
  if (/iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) {
    return 'Open this page in Safari. Tap Share, choose Add to Home Screen, turn on Open as Web App, then tap Add.';
  }
  if (/Mac/.test(platform) && /Safari/.test(userAgent) && !/Chrome|Edg/.test(userAgent)) {
    return 'In Safari, choose File, then Add to Dock.';
  }
  return 'Open your browser menu and choose Install app or Add to Home screen. If neither appears, open this page in Chrome or Edge.';
}

export function InstallApp() {
  const dialog = useRef(null);
  const [installed, setInstalled] = useState(standalone.matches || navigator.standalone === true);
  useEffect(() => {
    const hide = () => setInstalled(true);
    const update = () => setInstalled(standalone.matches);
    window.addEventListener('appinstalled', hide);
    standalone.addEventListener('change', update);
    return () => {
      window.removeEventListener('appinstalled', hide);
      standalone.removeEventListener('change', update);
    };
  }, []);

  async function install() {
    const prompt = installPrompt;
    if (prompt) {
      installPrompt = null;
      try {
        const result = await prompt.prompt();
        if (result?.outcome === 'accepted') setInstalled(true);
        return;
      } catch {
        // The browser can withdraw a pending prompt before the user opens it.
      }
    }
    dialog.current?.showModal();
  }

  if (installed) return null;
  return <>
    <button className="install-button icon-control" onClick={install} aria-label="Install app" title="Install app">
      <Icon name="install" /><span>Install</span>
    </button>
    <dialog ref={dialog} className="install-guide" aria-labelledby="install-title">
      <h2 id="install-title">Install Krikbuzz Live</h2>
      <p>{instructions()}</p>
      <button className="primary" onClick={() => dialog.current.close()}>Close</button>
    </dialog>
  </>;
}
