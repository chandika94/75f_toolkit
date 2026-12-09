(() => {
  const key = '75f_theme';
  const root = document.documentElement;
  let zoomImage;
  let zoomSource;
  const read = () => {
    try { return localStorage.getItem(key) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  };
  const apply = theme => {
    root.setAttribute('data-theme', theme);
    const button = document.getElementById('guide-theme');
    if (button) button.textContent = theme === 'light' ? '☀️ Theme' : '🌙 Theme';
    document.querySelectorAll('figure img[data-light-src]').forEach(image => {
      image.src = image.dataset[`${theme}Src`];
      image.width = Number(image.dataset[`${theme}Width`]);
      image.height = Number(image.dataset[`${theme}Height`]);
    });
    if (zoomSource) {
      zoomImage.src = zoomSource.src;
      zoomImage.width = Number(zoomSource.getAttribute('width'));
      zoomImage.height = Number(zoomSource.getAttribute('height'));
    }
  };
  apply(read());
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(read());
  });
  document.addEventListener('DOMContentLoaded', () => {
    apply(read());
    document.getElementById('guide-theme')?.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      apply(next);
      try { localStorage.setItem(key, next); } catch {}
    });

    const nav = document.querySelector('.suite-nav-bar');
    const measureNav = () => root.style.setProperty('--guide-nav-height', `${nav.offsetHeight}px`);
    measureNav();
    new ResizeObserver(measureNav).observe(nav);

    const dialog = document.createElement('dialog');
    dialog.className = 'guide-image-dialog';
    dialog.setAttribute('aria-label', 'Screenshot at original size');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'guide-image-close';
    close.textContent = '\u00d7';
    close.setAttribute('aria-label', 'Close zoomed screenshot');
    const viewport = document.createElement('div');
    viewport.className = 'guide-image-viewport';
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', 'Zoomed screenshot; scroll to see the full image or click it to zoom out');
    zoomImage = document.createElement('img');
    zoomImage.title = 'Click to zoom out and return to the guide';
    zoomImage.addEventListener('click', () => dialog.close());
    viewport.append(zoomImage);
    dialog.append(close, viewport);
    document.body.append(dialog);
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      document.body.classList.remove('guide-zoom-open');
      zoomSource?.closest('button').focus({ preventScroll: true });
      zoomSource = null;
      zoomImage.removeAttribute('src');
    });
    document.querySelectorAll('.guide-image-trigger').forEach(button => {
      button.addEventListener('click', () => {
        zoomSource = button.querySelector('img');
        zoomImage.src = zoomSource.src;
        zoomImage.alt = zoomSource.alt;
        zoomImage.width = Number(zoomSource.getAttribute('width'));
        zoomImage.height = Number(zoomSource.getAttribute('height'));
        dialog.showModal();
        document.body.classList.add('guide-zoom-open');
        viewport.scrollTop = 0;
        viewport.scrollLeft = 0;
        close.focus();
      });
    });
  });
})();
