// "Install the app" row in Profile. Chat Net is a web app that can be installed
// like a normal app (its own icon, full screen, no browser bar):
//   - Android / Chrome / Edge: the browser's own install prompt
//   - iPhone / iPad: Safari → Share → Add to Home Screen (Apple has no prompt)
// The prompt is saved in main.jsx (beforeinstallprompt). Styles: reuses .acc-row in panels.css
import { useEffect, useState } from 'react';
import Modal from './Modal';

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function InstallApp({ Row }) {
  const [canPrompt, setCanPrompt] = useState(!!window.__installPrompt);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const on = () => setCanPrompt(true);
    window.addEventListener('chatnet:installable', on);
    return () => window.removeEventListener('chatnet:installable', on);
  }, []);
  if (isStandalone()) return null; // already running as the installed app

  const install = async () => {
    const p = window.__installPrompt;
    if (!p) return setHelp(true);
    p.prompt();
    await p.userChoice.catch(() => {});
    window.__installPrompt = null; setCanPrompt(false);
  };
  return (
    <>
      <Row icon="📲" title="Install the app" hint={canPrompt ? 'Add Chat Net to your home screen' : isIOS() ? 'Add to your iPhone home screen' : 'Get Chat Net as an app'} onClick={install} />
      {help && (
        <Modal title="Install Chat Net" onClose={() => setHelp(false)}>
          {isIOS() ? (
            <ol className="install-steps">
              <li>Open <b>chatnet.co.in</b> in <b>Safari</b>.</li>
              <li>Tap the <b>Share</b> button (the square with an arrow).</li>
              <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            </ol>
          ) : (
            <ol className="install-steps">
              <li>Open <b>chatnet.co.in</b> in <b>Chrome</b> (Android or computer) or <b>Edge</b>.</li>
              <li>Open the browser menu <b>⋮</b>.</li>
              <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
            </ol>
          )}
          <p className="otp-sub">The app opens full screen with its own icon and keeps you signed in.</p>
        </Modal>
      )}
    </>
  );
}
