function initializeToolkitUpdates(history, toolTitles) {
  if (typeof document === 'undefined') return;
  const nav = document.querySelector('.suite-nav-bar');
  if (!nav || document.getElementById('toolkit-updates-trigger')) return;
  const storageKey = '75f_toolkit_updates_seen';
  const releaseIds = new Set(history.map(entry => entry.id));
  const currentFile = window.location.pathname.split('/').pop();
  const parser = new DOMParser();
  const files = [...new Set(history.flatMap(entry => entry.files))];
  const titles = new Map(files.map(file => {
    if (typeof toolTitles?.[file] !== 'string') throw new Error(`Missing HTML title for ${file}`);
    const title = parser.parseFromString(`<title>${toolTitles[file]}</title>`, 'text/html').title;
    if (!title) throw new Error(`Empty HTML title for ${file}`);
    return [file, title];
  }));
  files.sort((a, b) => titles.get(a).localeCompare(titles.get(b)) || a.localeCompare(b));
  let seen = new Set();
  let storageWarning = '';
  const create = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const style = create('style');
  style.textContent = `
    #toolkit-updates-trigger, #toolkit-updates-dialog button, #toolkit-updates-filter {
      font: inherit; font-size: .82rem; color: var(--text-primary, #f8fafc);
      background: var(--bg-secondary, #1e293b); border: 1px solid var(--border-color, #64748b);
      border-radius: .5rem; padding: .5rem .7rem; cursor: pointer;
    }
    #toolkit-updates-trigger { display: inline-flex; align-items: center; gap: .4rem; white-space: nowrap; }
    #toolkit-updates-trigger:focus-visible, #toolkit-updates-dialog :focus-visible {
      outline: 2px solid var(--accent-blue, #3b82f6); outline-offset: 3px;
    }
    #toolkit-updates-trigger .tku-new, #toolkit-updates-dialog .tku-new {
      display: inline-block; border-radius: 1rem; padding: .1rem .45rem;
      font-size: .72rem; color: #fff; background: #1d4ed8;
    }
    #toolkit-updates-trigger .tku-new[hidden] { display: none; }
    #toolkit-updates-dialog {
      position: fixed; inset: 0; width: min(52rem, calc(100vw - 2rem)); max-width: none;
      max-height: calc(100dvh - 2rem); margin: auto; padding: 1.2rem;
      border: 1px solid var(--border-color, #64748b); border-radius: .8rem;
      background: var(--bg-card, #1e293b); color: var(--text-primary, #f8fafc);
      box-sizing: border-box; text-align: left; font-family: inherit;
      box-shadow: 0 20px 70px #0008;
    }
    #toolkit-updates-dialog::backdrop { background: #0009; }
    #toolkit-updates-dialog .tku-header, #toolkit-updates-dialog .tku-controls {
      display: flex; align-items: center; justify-content: space-between; gap: .8rem; flex-wrap: wrap;
    }
    #toolkit-updates-dialog h2 { font-size: 1.2rem; margin: 0; color: inherit; }
    #toolkit-updates-dialog h3 { font-size: .95rem; margin: .35rem 0; color: inherit; }
    #toolkit-updates-dialog .tku-description, #toolkit-updates-dialog time,
    #toolkit-updates-dialog .tku-count { font-size: .8rem; color: var(--text-secondary, #cbd5e1); }
    #toolkit-updates-dialog .tku-description { margin: .7rem 0; }
    #toolkit-updates-dialog .tku-storage { color: var(--accent-amber, #fbbf24); font-size: .8rem; }
    #toolkit-updates-dialog .tku-controls label { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    #toolkit-updates-filter { max-width: 100%; }
    #toolkit-updates-close { min-height: 44px; }
    #toolkit-updates-dialog button:disabled { opacity: .6; cursor: default; }
    #toolkit-updates-list { overflow-y: auto; max-height: 55vh; margin-top: .8rem; padding: 0 .4rem; }
    #toolkit-updates-dialog article { padding: .9rem 0; border-top: 1px solid var(--border-color, #64748b); }
    #toolkit-updates-dialog .tku-files { display: flex; flex-wrap: wrap; gap: .4rem; margin: .5rem 0; }
    #toolkit-updates-dialog .tku-files a { color: var(--accent-blue, #60a5fa); overflow-wrap: anywhere; font-size: .78rem; }
    #toolkit-updates-dialog ul { padding-left: 1.25rem; margin: .5rem 0; font-size: .85rem; }
    #toolkit-updates-dialog li { margin: .3rem 0; }
    @media (max-width: 600px) {
      #toolkit-updates-dialog { padding: .85rem; }
      #toolkit-updates-filter { width: 100%; }
      #toolkit-updates-dialog .tku-controls label { width: 100%; }
    }
  `;
  document.head.appendChild(style);
  const trigger = create('button', 'Release Notes');
  trigger.id = 'toolkit-updates-trigger';
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'toolkit-updates-dialog');
  const badge = create('span', '', 'tku-new');
  badge.setAttribute('aria-hidden', 'true');
  trigger.appendChild(badge);
  nav.insertBefore(trigger, nav.querySelector('.suite-theme-btn'));

  const dialog = create('dialog');
  dialog.id = 'toolkit-updates-dialog';
  dialog.setAttribute('aria-labelledby', 'toolkit-updates-title');
  dialog.setAttribute('aria-describedby', 'toolkit-updates-description');
  const header = create('div', undefined, 'tku-header');
  const heading = create('h2', '75F Toolkit Release Notes');
  heading.id = 'toolkit-updates-title';
  const close = create('button', 'Close');
  close.id = 'toolkit-updates-close';
  close.type = 'button';
  close.autofocus = true;
  header.append(heading, close);
  const description = create('p',
    'Maintained release notes, newest first. Times are shown in your local timezone. This offline copy includes history bundled when it was published.',
    'tku-description');
  description.id = 'toolkit-updates-description';
  const warning = create('p', '', 'tku-storage');
  warning.setAttribute('role', 'status');
  const controls = create('div', undefined, 'tku-controls');
  const filterLabel = create('label', 'Tool');
  filterLabel.htmlFor = 'toolkit-updates-filter';
  const filter = create('select');
  filter.id = 'toolkit-updates-filter';
  const allOption = create('option', 'All toolkit tools');
  allOption.value = '';
  filter.appendChild(allOption);
  for (const file of files) {
    const label = `${titles.get(file)}${file === currentFile ? ' (this page)' : ''}`;
    const option = create('option', label);
    option.value = file;
    option.title = file;
    option.setAttribute('aria-label', `${label} — ${file}`);
    filter.appendChild(option);
  }
  filterLabel.appendChild(filter);
  const markSeen = create('button', 'Mark all as seen');
  markSeen.id = 'toolkit-updates-mark-seen';
  markSeen.type = 'button';
  controls.append(filterLabel, markSeen);
  const count = create('p', '', 'tku-count');
  count.setAttribute('role', 'status');
  const list = create('div');
  list.id = 'toolkit-updates-list';
  dialog.append(header, description, warning, controls, count, list);
  document.body.appendChild(dialog);

  function reportStorageError(error) {
    storageWarning = 'Seen status could not be saved or restored. Release notes are still available; browser storage may be blocked or invalid.';
    console.warn('75F Toolkit update history: seen-state storage is unavailable or invalid.', error);
  }
  function loadSeen() {
    try {
      const saved = window.localStorage.getItem(storageKey);
      const ids = saved === null ? [] : JSON.parse(saved);
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Invalid seen-update IDs');
      seen = new Set(ids.filter(id => releaseIds.has(id)));
      storageWarning = '';
    } catch (error) {
      seen = new Set();
      reportStorageError(error);
    }
  }
  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit',
    minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset'
  });
  function render() {
    const unread = history.filter(entry => !seen.has(entry.id)).length;
    badge.textContent = `${unread} new`;
    badge.hidden = unread === 0;
    trigger.setAttribute('aria-label', `Release Notes, ${unread} unseen update${unread === 1 ? '' : 's'}`);
    markSeen.disabled = unread === 0;
    warning.textContent = storageWarning;
    warning.hidden = !storageWarning;
    const entries = history.filter(entry => !filter.value || entry.files.includes(filter.value));
    count.textContent = `${entries.length} update${entries.length === 1 ? '' : 's'}${filter.value ? ` for ${titles.get(filter.value)}` : ' across the toolkit'}`;
    list.replaceChildren();
    for (const entry of entries) {
      const article = create('article');
      article.dataset.updateId = entry.id;
      const time = create('time', dateFormatter.format(new Date(entry.timestamp)));
      time.dateTime = entry.timestamp;
      time.title = `Recorded timestamp: ${entry.timestamp}`;
      const title = create('h3', entry.title);
      article.append(time, title);
      if (!seen.has(entry.id)) article.appendChild(create('span', 'New', 'tku-new'));
      const links = create('div', undefined, 'tku-files');
      links.setAttribute('aria-label', 'Affected tools');
      for (const file of entry.files) {
        const link = create('a', titles.get(file));
        link.href = `./${file}`;
        link.title = file;
        link.setAttribute('aria-label', `${titles.get(file)} — ${file}`);
        if (file === currentFile) link.setAttribute('aria-current', 'page');
        links.appendChild(link);
      }
      const changes = create('ul');
      for (const change of entry.changes) changes.appendChild(create('li', change));
      article.append(links, changes);
      list.appendChild(article);
    }
    if (!entries.length) list.appendChild(create('p', 'No release notes for this HTML file in this copy.'));
  }
  trigger.addEventListener('click', () => {
    loadSeen();
    render();
    dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => trigger.focus());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  filter.addEventListener('change', render);
  markSeen.addEventListener('click', () => {
    try {
      const ids = history.map(entry => entry.id);
      window.localStorage.setItem(storageKey, JSON.stringify(ids));
      seen = new Set(ids);
      storageWarning = '';
    } catch (error) {
      reportStorageError(error);
    }
    render();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      loadSeen();
      render();
    }
  });
  loadSeen();
  render();
}
