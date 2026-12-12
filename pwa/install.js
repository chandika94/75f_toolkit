(function initializeToolkitPwa() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined' || typeof document === 'undefined') return;

  let prompt = null;
  let button;
  let installed = false;
  const root = new URL('../', window.location.href);
  const storageKey = `75f_toolkit_installed:${root.pathname}`;
  const secure = ['https:', 'http:'].includes(window.location?.protocol) && window.isSecureContext;
  const supported = secure && 'serviceWorker' in navigator;

  const setInstalled = value => {
    installed = value;
    if (button) button.hidden = value;
    try {
      if (value) window.localStorage.setItem(storageKey, '1');
      else window.localStorage.removeItem(storageKey);
    } catch (error) {
      console.warn('Toolkit app installation state could not be saved:', error);
    }
  };
  try { installed = window.localStorage.getItem(storageKey) === '1'; }
  catch (error) { console.warn('Toolkit app installation state could not be read:', error); }
  if (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone) setInstalled(true);

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    setInstalled(false);
    if (button) button.title = 'Install the 75F Toolkit app';
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    setInstalled(true);
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      try { installed = window.localStorage.getItem(storageKey) === '1'; }
      catch (error) { console.warn('Toolkit app installation state could not be read:', error); return; }
      if (button) button.hidden = installed;
    }
  });

  const report = error => {
    console.error('Toolkit app installation failed:', error);
    let status = document.getElementById('toolkit-pwa-error');
    if (!status) {
      status = document.createElement('p');
      status.id = 'toolkit-pwa-error';
      status.setAttribute('role', 'status');
      document.body.append(status);
    }
    status.textContent = `App installation/offline setup failed: ${error.message}`;
  };
  const mount = () => {
    const nav = document.querySelector('.suite-nav-actions');
    if (!nav) {
      report(new Error('Toolkit navigation was not found.'));
      return;
    }
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'suite-install-btn';
    button.textContent = 'Install App';
    button.hidden = installed;
    button.title = prompt ? 'Install the 75F Toolkit app' : 'Installation options';
    nav.prepend(button);
    button.addEventListener('click', async () => {
      if (!prompt) {
        const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
        const message = !secure
          ? 'To install, open this page over HTTPS or from the local toolkit server (http://127.0.0.1:8000), not directly from a file.'
          : installed || standalone
            ? 'This app is already installed. Open it from your device app list.'
            : 'Your browser has not offered an install prompt for this page. In Chrome or Edge, check the browser menu for Install or Create shortcut. On iPhone or iPad, use Safari Share > Add to Home Screen. An existing installation or browser policy can also prevent installation.';
        window.alert(message);
        return;
      }
      const pending = prompt;
      prompt = null;
      try {
        await pending.prompt();
        await pending.userChoice;
      } catch (error) { report(error); }
    });
    if (supported) {
      navigator.serviceWorker.register(new URL('sw.js', root), { scope: root.pathname }).catch(report);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
