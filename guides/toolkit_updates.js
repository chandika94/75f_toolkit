(() => {
function initializeToolkitNavigation() {
  if (typeof document === 'undefined') return;
  const more = document.querySelector('.suite-nav-more');
  if (!more) return;
  const summary = more.querySelector('summary');
  const menu = more.querySelector('.suite-nav-menu');
  const current = document.querySelector('.suite-nav-current');
  let closeTimer;
  // The menu opens right below the selected extra tool, or below the dots when there is none.
  const positionMenu = () => {
    if (!more.open) return;
    menu.style.left = '0px';
    menu.style.top = '';
    const bounds = menu.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    // Matches the phone layout in toolkit_navigation.css, where a selected pinned tool sits beside the dots.
    const phone = width <= 600;
    const margin = phone ? 12 : 20;
    const pinned = phone && !current && document.querySelector('.suite-nav-screens > .suite-nav-link.active');
    let left = pinned ? pinned.getBoundingClientRect().left - bounds.left : 0;
    if (current) {
      const selected = current.getBoundingClientRect();
      left = selected.left - bounds.left;
      menu.style.top = `${selected.bottom - more.getBoundingClientRect().top}px`;
    }
    const limit = width - margin;
    menu.style.left = `${Math.max(margin - bounds.left, Math.min(left, limit - bounds.right))}px`;
  };
  const keepOpen = () => clearTimeout(closeTimer);
  // Forgive a pointer that slips off the menu for a moment.
  const closeSoon = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!more.contains(document.activeElement)) more.open = false;
    }, 300);
  };
  // Hovering the selected extra tool opens the menu; the dots do so only when a pinned tool is selected.
  // Clicking, tapping or pressing Enter on the dots always works.
  (current || more).addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch') more.open = true;
  });
  for (const area of current ? [current, more] : [more]) {
    area.addEventListener('pointerenter', keepOpen);
    area.addEventListener('pointerleave', closeSoon);
  }
  // When hovering the dots opened the menu, a mouse click on them must not close it again.
  summary.addEventListener('click', event => {
    if (!current && event.pointerType === 'mouse' && more.open) event.preventDefault();
  });
  more.addEventListener('toggle', () => {
    summary.setAttribute('aria-expanded', String(more.open));
    positionMenu();
  });
  window.addEventListener('resize', positionMenu);
  more.addEventListener('focusout', event => {
    if (!more.contains(event.relatedTarget)) more.open = false;
  });
  more.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      more.open = false;
      summary.focus();
      event.preventDefault();
    }
  });
  document.addEventListener('click', event => {
    if (!more.contains(event.target)) more.open = false;
  });
}
initializeToolkitNavigation();
function initializeToolkitUpdates(history, orderedToolTitles) {
  if (typeof document === 'undefined') return;
  const nav = document.querySelector('.suite-nav-bar');
  if (!nav || document.getElementById('toolkit-updates-trigger')) return;
  const storageKey = '75f_toolkit_updates_seen';
  const releaseIds = new Set(history.map(entry => entry.id));
  const currentFile = window.location.pathname.split('/').pop();
  const parser = new DOMParser();
  const affectedFiles = new Set(history.flatMap(entry => entry.files));
  const titles = new Map(orderedToolTitles
    .filter(([file]) => affectedFiles.has(file))
    .map(([file, markup]) => {
      const title = parser.parseFromString(`<title>${markup}</title>`, 'text/html').title;
      if (!title) throw new Error(`Empty HTML title for ${file}`);
      return [file, title];
    }));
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
    #toolkit-updates-dialog button, #toolkit-updates-filter {
      font: inherit; font-size: .82rem; color: var(--text-primary, #f8fafc);
      background: var(--bg-secondary, #1e293b); border: 1px solid var(--border-color, #64748b);
      border-radius: .5rem; padding: .5rem .7rem; cursor: pointer;
    }
    #toolkit-updates-trigger:focus-visible, #toolkit-updates-dialog :focus-visible, .suite-nav-bar .suite-guide-link:focus-visible {
      outline: 2px solid var(--accent-blue, #3b82f6); outline-offset: 3px;
    }
    #toolkit-updates-trigger .tku-new, #toolkit-updates-dialog .tku-new {
      display: inline-block; border-radius: 1rem; padding: .1rem .45rem;
      font-size: .72rem; color: #fff; background: #1d4ed8;
    }
    #toolkit-updates-trigger .tku-new { padding: 0 .4rem; font-size: 10px; line-height: 16px; }
    #toolkit-updates-trigger .tku-new[hidden] { display: none; }
    #toolkit-updates-dialog {
      position: fixed; inset: 0; width: min(72rem, calc(100% - 2rem));
      height: min(60rem, calc(100dvh - 2rem)); max-width: none; max-height: none;
      margin: auto; padding: 1.2rem; overflow: auto;
      border: 1px solid var(--border-color, #64748b); border-radius: .8rem;
      background: var(--bg-card, var(--bg-secondary, #1e293b)); color: var(--text-primary, #f8fafc);
      box-sizing: border-box; text-align: left; font-family: inherit;
      box-shadow: 0 20px 70px #0008;
    }
    #toolkit-updates-dialog[open] { display: flex; flex-direction: column; }
    #toolkit-updates-dialog > :not(#toolkit-updates-list) { flex-shrink: 0; }
    #toolkit-updates-dialog::backdrop { background: #0009; }
    #toolkit-updates-dialog .tku-header {
      display: flex; align-items: center; justify-content: space-between; gap: .8rem; flex-wrap: wrap;
    }
    #toolkit-updates-dialog .tku-controls {
      display: flex; align-items: center; gap: .6rem;
    }
    #toolkit-updates-dialog .tku-count {
      flex: 0 1 auto; min-width: 0; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #toolkit-updates-dialog h2 { font-size: 1.2rem; margin: 0; color: inherit; }
    #toolkit-updates-dialog h3 { font-size: .95rem; margin: .35rem 0; color: inherit; }
    #toolkit-updates-dialog .tku-description, #toolkit-updates-dialog time,
    #toolkit-updates-dialog .tku-count { font-size: .8rem; color: var(--text-secondary, #cbd5e1); }
    #toolkit-updates-dialog .tku-description { margin: .7rem 0; }
    #toolkit-updates-dialog .tku-storage { color: var(--accent-amber, #fbbf24); font-size: .8rem; }
    #toolkit-updates-dialog .tku-controls label {
      flex: 0 1 auto; display: flex; align-items: center; gap: .5rem; min-width: 0; white-space: nowrap;
    }
    #toolkit-updates-filter { flex: 0 1 22rem; width: 22rem; min-width: 0; }
    #toolkit-updates-filter, #toolkit-updates-mark-seen { box-sizing: border-box; min-height: 36px; }
    #toolkit-updates-mark-seen { white-space: nowrap; margin-left: auto; flex: none; }
    #toolkit-updates-close { min-height: 44px; }
    #toolkit-updates-dialog button:disabled { opacity: .6; cursor: default; }
    #toolkit-updates-list {
      flex: 1 1 auto; min-height: min(8rem, 25dvh); overflow-y: auto; margin-top: .8rem; padding: 0 .4rem;
    }
    #toolkit-updates-dialog article { padding: .9rem 0; border-top: 1px solid var(--border-color, #64748b); }
    #toolkit-updates-dialog .tku-files { display: flex; flex-wrap: wrap; gap: .4rem; margin: .5rem 0; }
    #toolkit-updates-dialog .tku-files a { color: var(--accent-blue, #60a5fa); overflow-wrap: anywhere; font-size: .78rem; }
    #toolkit-updates-dialog ul { padding-left: 1.25rem; margin: .5rem 0; font-size: .85rem; }
    #toolkit-updates-dialog li { margin: .3rem 0; }
    @media (max-width: 600px) {
      #toolkit-updates-dialog { width: calc(100% - 1rem); height: calc(100dvh - 1rem); padding: .85rem; }
      #toolkit-updates-dialog .tku-controls { flex-wrap: wrap; }
      #toolkit-updates-dialog .tku-controls label { flex: 1 1 0; }
      #toolkit-updates-filter { flex: 1 1 auto; width: auto; }
      #toolkit-updates-dialog .tku-count { order: 3; flex-basis: 100%; white-space: normal; }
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
  (nav.querySelector('.suite-nav-actions') || nav).insertBefore(trigger, nav.querySelector('.suite-theme-btn'));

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
  const filterLabel = create('label', 'Select Tool');
  filterLabel.htmlFor = 'toolkit-updates-filter';
  const filter = create('select');
  filter.id = 'toolkit-updates-filter';
  const allOption = create('option', 'All toolkit tools');
  allOption.value = '';
  filter.appendChild(allOption);
  for (const [file, title] of titles) {
    const label = `${title}${file === currentFile ? ' (this page)' : ''}`;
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
  const count = create('p', '', 'tku-count');
  count.setAttribute('role', 'status');
  controls.append(filterLabel, count, markSeen);
  const list = create('div');
  list.id = 'toolkit-updates-list';
  dialog.append(header, description, warning, controls, list);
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
        link.href = `${nav.dataset.toolkitBase || './'}${file}`;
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
initializeToolkitUpdates([
  {
    "id": "toolkit-navigation-hover-20261224",
    "timestamp": "2026-12-24T12:49:13+05:30",
    "title": "Easier version editing, clearer navigation and new app icon",
    "files": [
      "ccu_logs_comparison.html",
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "json_data_explorer.html",
      "ota_logs_analyzer.html",
      "pcn_settings_decoder.html",
      "pi_loop_simulator.html",
      "recommended_versions.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html"
    ],
    "changes": [
      "Hovering a tool or the More tools dots in the navigation bar shows a light tint of the theme color, so it looks different from the selected tool.",
      "When one of the four main tools is selected, hover the dots to open the More tools list. When a tool from the list is selected, hover that tool instead. The list always opens right below, with its titles lined up.",
      "On phones the navigation bar shows only the selected tool. Tap the dots next to it to see all the tools.",
      "TZ Comparison, PCN, CN & MSS Decoder, SmartNode Decoder and PI Loop Simulator fit phone screens without scrolling sideways.",
      "On the hosted toolkit, opening a tool after an update shows the new version straight away instead of the previous one until you refresh.",
      "The installed app has a 75F orange icon, title bar and splash screen.",
      "On tablets the navigation bar shows the first two tools and the selected one. The dots list the others.",
      "Recommended Versions: click the pencil next to an artifact or bundle in any comparison tab to edit it, or + to add one. Manage Versions opens ready on that environment, and Back returns you to the same place in the list or the same details window, with the latest data. Production changes still ask you to type the environment name.",
      "Recommended Versions: comparison windows scroll all environments together. Use Sync Scroll and Wrap Text next to Close to change how they show.",
      "Recommended Versions: collapse Production Environments & Target Query Controls when you don't need them. Target Coverage & Diagnostics and Raw JSON are now together under Debug Info.",
      "Recommended Versions: the comparison and refresh icons have a new look, and the comparison icon is shown before each name.",
      "Recommended Versions: Newer AVAILABLE and other warning labels are easier to read in the light theme.",
      "All tools and guides use the 75F font, Lato, for tabs, filters, search boxes, dropdowns, names and versions. Code, JSON, tokens and web addresses keep the code font.",
      "Recommended Versions: the last fetched data is saved in your browser, so refreshing the page shows it without calling the API again. The page shows when it was fetched. Clear Saved Data deletes it.",
      "When a popup is open, only the popup scrolls. The page behind it stays where it is.",
      "Recommended Versions: comparison popups show the versions packed in an artifact next to its own version, for example 106.5 [ HYPERLITE: v106.5 | CONNECT_MODULE: v6.1 ]. Tablets and phones show each one on its own line.",
      "Recommended Versions: choose bundle versions from a searchable list. Recommended versions are marked in green, and Deprecated versions are grey and cannot be selected.",
      "Recommended Versions: the release notes editor has a formatting toolbar with lists, indents, text size, colors, links and tables, for both artifacts and bundles.",
      "Recommended Versions: All Artifacts can be grouped by environment, by target, or both. Targets that contain others are shown with their parts, for example HYPERSTAT_SPLIT with HYPERLITE and CONNECT_MODULE, and each part is also listed on its own. Related targets have their own colors. Group by target in Manage Versions works the same way.",
      "Recommended Versions: release notes windows show saved text and highlight colors in the light theme.",
      "Recommended Versions: MYSTAT_SPLIT artifacts that use MYSENSE_SPLIT can be edited without being asked for a MYSENSE artifact."
    ]
  },
  {
    "id": "toolkit-light-default-1c309dc",
    "timestamp": "2026-12-24T12:38:36+05:30",
    "title": "Light is the default theme",
    "files": [
      "ccu_logs_comparison.html",
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "json_data_explorer.html",
      "ota_logs_analyzer.html",
      "pcn_settings_decoder.html",
      "pi_loop_simulator.html",
      "recommended_versions.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html"
    ],
    "changes": [
      "Every tool and guide now opens in light mode. If you already picked a theme with the Theme button, your choice is kept."
    ]
  },
  {
    "id": "recommended-versions-manage-ef346a5",
    "timestamp": "2026-12-24T12:00:00+05:30",
    "title": "Recommended Versions: manage artifacts and bundles on staging, QA and production",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "New Manage Versions tab: create, edit and delete artifacts and CCU bundles on staging, QA, 75F Prod, Carrier or Airoverse, and sync them from staging or QA.",
      "Production data is shared: loading or changing an environment in Manage Versions also updates the comparison tabs and exports, and a full comparison fetch is reused in Manage Versions, so neither needs a second fetch.",
      "Fetch All sends 3 requests per environment instead of 38. If the Android or firmware batch fails, only that batch is fetched again target by target, and the environment card says so.",
      "Enable version management turns the feature on or off, and Allow write operations unlocks changes. Production needs a separate switch and the environment name typed for every write. Writes and production are off again after every page load.",
      "Every write shows the exact request before it is sent; deletes and syncs need a typed confirmation, with warnings when Carrier or Airoverse would also be affected.",
      "Loading shows a progress bar with the percentage of requests finished, data received and elapsed time.",
      "Group artifacts by target, newest update first, with Expand All and Collapse All.",
      "Details popups are wider, and long file names wrap inside their boxes.",
      "Table headers stay visible while you scroll, on every tab.",
      "Used By: see which bundles and artifacts use each artifact, in the list and in the artifact details, and click a name to open it.",
      "Bulk delete: tick artifacts or bundles and delete them in one confirmed run, with progress, a Stop button and a result for each record. Bundles that use the selected artifacts can be deleted in the same run.",
      "Closing artifact details opened from a bundle popup returns to the bundle instead of closing everything.",
      "Release notes are edited in rendered form, with an HTML view for the source.",
      "Edits start from the latest record and stop if someone else changed it in the meantime.",
      "Portal Token Bridge 1.0.11 shows its version in the popup and fills the tokens from internal-staging.75f.io and internal-qa.75f.io while the feature is enabled. Download and reload the extension to get it.",
      "API Console covers every active version-management endpoint on the selected environment, and Change Log lists the writes sent since the page was opened."
    ]
  },
  {
    "id": "ccu-logs-analyzer-configuration-ef346a5",
    "timestamp": "2026-12-23T10:50:00+05:30",
    "title": "CCU Logs Analyzer: Configuration view of every config point",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "New Configuration tab lists every point with the config marker from Renatus_Entity_Writable, with its value taken from the active level of the point's writable array, plus the level, who set it and when.",
      "Config points are grouped CCU → Floor → Room → Equip → Device using each point's ccuRef, floorRef, roomRef, equipRef and deviceRef; the CCU falls back to gatewayRef or the AHU's CCU via ahuRef, and system equips without a floor or room sit directly under their CCU.",
      "Every group starts collapsed: use Expand all / Collapse all, search by point, value, enum label, equip or device, or show only values changed from the default level.",
      "Enum values show both the index and the enum value, with all enum options available under each value.",
      "Switch to Tables for one portal-style table per equip profile, starting with Node Address and Profile (domainName and model version), with a Floor > CCU hierarchy toggle, sortable headers, Transpose and CSV export; the hierarchy tree stays available.",
      "Edit table lets you drag parameters into order, hide them, sort A→Z or reset; each profile's layout, sorting, transpose and your view choice are saved in the browser's local database."
    ]
  },
  {
    "id": "toolkit-75f-theme-ef346a5",
    "timestamp": "2026-12-23T10:40:00+05:30",
    "title": "75F light and dark theme across all tools",
    "files": [
      "ccu_logs_comparison.html",
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "json_data_explorer.html",
      "ota_logs_analyzer.html",
      "pcn_settings_decoder.html",
      "pi_loop_simulator.html",
      "recommended_versions.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html"
    ],
    "changes": [
      "Every tool now uses the 75F palette in light and dark mode: neutrals from the Light/Dark Mode design file and the 75F orange, alert and status colors from the 75F Component Kit.",
      "Lato type, 4px corners, outlined inputs, kit buttons and badges, kit table headers and alternating rows, and orange highlights for active tabs, selections and the navigation bar.",
      "Lato is bundled with the tools, so they keep working offline."
    ]
  },
  {
    "id": "ccu-logs-preferences-b4bd661",
    "timestamp": "2026-12-22T23:16:59+05:30",
    "title": "CCU Logs Analyzer and Comparison: Last Time Token, location link and schedule IDs",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Last Time Token shows the epoch milliseconds with the time in the site's timezone (UTC when the site timezone is unknown), ignores App Restrictions text appended to it, and marks invalid values.",
      "CCU Logs Analyzer links Facility Location to Google Maps.",
      "CCU Preferences opens first when the log contains it. CCU Logs Comparison also resets the selected component when you clear an archive.",
      "Copying the ID of a schedule entity also includes scheduleRef in the query."
    ]
  },
  {
    "id": "ota-logs-analyzer-b4bd661",
    "timestamp": "2026-12-18T10:32:34+05:30",
    "title": "OTA Logs Analyzer: OTA outcomes, reboots and progress over time",
    "files": [
      "ota_logs_analyzer.html"
    ],
    "changes": [
      "New OTA Logs Analyzer: load CCU, CM, device and sensor logs together (text, .hex, ZIP or 7z) to see how many OTAs were triggered, whether each new image actually loaded, and how many times devices rebooted.",
      "Mark each OTA as Applied, Not applied, Interrupted, Waiting or Already on device, with a step-by-step story from trigger and packet transfer through verification, reboot, bootloader image checks (including fallback to the previous image) and the version that came up. Sensor OTAs follow the image from device to sensor and confirm the sensor's reported version.",
      "Explore OTA activity and transfer progress on interactive charts with a shared time window, drag-to-zoom, a full-range strip and a hover readout of running version, OTA progress and the last reboot.",
      "List every reboot with its reset cause, the version running afterwards and whether it followed or interrupted an OTA, plus a running-version history.",
      "Open any step in a log viewer that shows the matching lines in context: whole bootloader and application blocks for reboots, every corrupt packet with Previous/Next, and more lines on demand. Close it with Esc or a click outside."
    ]
  },
  {
    "id": "020543d",
    "timestamp": "2026-12-15T14:27:51-06:00",
    "title": "CCU trace copying, clearer BACnet exports and guide navigation",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Copy an individual crash with its source, restart context, incident, root cause and displayed call stack, or use Copy All Traces to include every crash in one clipboard action.",
      "Copy ANR watchdog details, including the culprit, blocked-thread warning and all thread stacks regardless of explorer filters; keep the existing raw ANR copy available.",
      "Show firmware attempt counts on the OTA Cache tab when no cache keys exist but an OTA summary is available. Avoid overlapping page and BACnet panel Top buttons.",
      "Make BACnet comparison Excel exports easier to read with one row per point and baseline → target values in changed cells. Mark missing values for added or removed fields and preserve record statuses, filters and equipment selection.",
      "Rename Remote CCU Logs Analyzer to CCU Logs Analyzer and reorder navigation consistently across all tools and guides, with updated app titles and offline assets.",
      "Rework the CCU Logs Comparison guide with the standard sidebar and a screenshot. Organize the JSON Data Explorer guide into task-focused sections with zoomable light and dark screenshots for loading, table and document views."
    ]
  },
  {
    "id": "f66258d",
    "timestamp": "2026-12-15T18:01:07+05:30",
    "title": "Search highlights, sensor transitions and artifact comparison",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html",
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "json_data_explorer.html",
      "pcn_settings_decoder.html",
      "pi_loop_simulator.html",
      "recommended_versions.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html"
    ],
    "changes": [
      "Highlight matching search/filter text in supported result views and inspection dialogs across the toolkit, including global and column filters, without changing original data or copied payloads.",
      "Display Renatus Messages timestamps in the site timezone from Renatus_Entity_Writable data, with explicit UTC fallback. Show site context and a raw-site inspector with readable fields and highlighted tz, dis, organization and geoCountry keys.",
      "Preserve complete Kotlin Message records containing nested ids, normalize recorded handling statuses for accurate counters and filters, format latency with appropriate units, and persist payload wrapping independently from raw logcat wrapping.",
      "Include Device-to-Sensor packet series in individual and combined OTA graphs, with separate sensor packet axes rather than inferred percentages. Show node/sensor details, current sensor firmware, metadata device type and target OTA firmware in multiline hover and copied data.",
      "Combine per-sensor OTA timelines with matching independent Sensor Info observations, retaining source links and diagnostics outside the OTA interval. Label connection states using SensorState_t and highlight disconnected/disconnect-hold rows, including historical disconnects after recovery.",
      "Plot Sensor Info connection transitions on a separate marker lane with independent hover targets so coincident OTA samples cannot hide diagnostics. Include markers in time filtering and copied data, and deduplicate observations across combined attempts.",
      "Use compact Node Addr and Sensor Addr summary headers, explicit hexadecimal/decimal sensor addresses, and wrapped completion reasons to keep OTA views readable.",
      "Add a target-only refresh icon beside Close in Target Comparison, refreshing the open component across enabled environments without refetching unrelated components or bundles. Return to the comparison when closing its artifact notes.",
      "Display component versions from associatedArtifacts without an extra heading across version, comparison, bundle-component and release-note views. Use recorded associations for all applicable products rather than standalone recommended versions."
    ]
  },
  {
    "id": "aa9494e",
    "timestamp": "2026-12-15T02:28:12+05:30",
    "title": "OTA diagnostics, reset alerts and accurate USB events",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Separate firmware and sequence OTA attempts at actual request boundaries, identify transfer hops from packet evidence, and show sequence names, slave IDs and trigger times without merging later retries into earlier successes.",
      "Track Device-to-Sensor OTA progress and independent Sensor Info diagnostics, preserving recorded node and sensor addresses, firmware evidence and supporting source records.",
      "Combine transfer progress and timing into one reference table and merge OTA alerts with reboot messages into a chronological timeline. Add consistent per-attempt Expand, Collapse, Top and Graph controls and workspace-wide expansion actions.",
      "Highlight timestamps and link retained evidence to original Android logcat lines. Decode metadata names, preserve multiline raw records, and remember the raw viewer's text-wrapping preference.",
      "Show standalone DEVICE REBOOT and CM RESET events for Creating alert and Fixing expired event alert operations, even without OTA progress. Merge repeated occurrences and retain recorded alert IDs, node addresses and slave IDs.",
      "Recognize mixed Android logcat uploads without treating every line as a USB event. Keep only explicit USB event and host device addition/removal records, preserve timestamps, avoid fabricated ports and report the last recorded CM connection state.",
      "Clarify completed scans with no matching diagnostics and the separate 64 MB full-text preferences limit. Share parser improvements with CCU Logs Comparison without claiming additional comparison-screen parity."
    ]
  },
  {
    "id": "aff3871",
    "timestamp": "2026-12-14T20:21:33+05:30",
    "title": "Multi-device OTA progress, timing and failure tracking",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Stream direct or zipped Android logcat uploads with arbitrary filenames, UTF-8/UTF-16 support, scan progress and automatic Data Source collapse.",
      "Track sequential OTA attempts by node, device type and firmware version. Summarize total duration and outcomes, with separate CCU-to-CM and CM-to-device packet progress and timing.",
      "Correlate non-zero firmware alert IDs and post-OTA reboots. Surface failures, including errors before transfer starts, without mistaking timeout checks or downloads for completion.",
      "Explore individual or combined OTA timelines using a PCN-style time brush, date presets, exact-time filters and node-aware packet tooltips.",
      "Inspect complete firmware metadata with hex/signed-decimal signatures, and view or copy original alerts, reboots and errors with source line ranges, horizontal scrolling and optional wrapping."
    ]
  },
  {
    "id": "56245f7",
    "timestamp": "2026-12-14T19:45:00+08:00",
    "title": "EaaS equipment caches and diagnostic improvements",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Decode nested EnergyAsAFirstClassCitizenEvaluation equipment_caches for nameplate-based, external, CT-based and unknown cache types.",
      "Resolve consumption points, referenced equipment and site timezones from Renatus entities. Display recorded retention, units, cumulative consumption and current readings without fabricating missing values, with explicit UTC fallback when needed.",
      "Add per-column filters, combined filtering, visible record counts and reset controls to equipment-cache views.",
      "Expand diagnostic inspection content, add ANR thread bulk controls, remove inferred USB port labels and distinguish BACnet configuration and object sources.",
      "Refresh shared navigation and Release Notes bundles across the toolkit; diagnostic feature changes apply to the analyzer and its embedded comparison parser, not new comparison component coverage."
    ]
  },
  {
    "id": "analyzer-bacnet-source-attribution-56245f7",
    "timestamp": "2026-12-14T19:45:00+08:00",
    "title": "Separate BACnet configuration and object sources",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Identify the preferences file supplying BACnet configuration separately from the entity file supplying BACnet objects. Keep entity-only BACnet views from claiming a configuration source that was not loaded."
    ]
  },
  {
    "id": "analyzer-diagnostic-inspection-layout-56245f7",
    "timestamp": "2026-12-14T19:45:00+08:00",
    "title": "Expanded alert, crash and ANR inspection",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "Display complete alert rule conditionals and definitions, crash call stacks and ANR main/worker thread stacks without nested vertical scrollbars. Wrap long content while allowing the containing inspection view to scroll.",
      "Add Expand All and Collapse All to the ANR Thread Dump Explorer for displayed, filtered threads. Align state filters and bulk actions to the right of search, wrapping controls on narrow screens."
    ]
  },
  {
    "id": "analyzer-usb-port-evidence-56245f7",
    "timestamp": "2026-12-14T19:45:00+08:00",
    "title": "Evidence-based USB port labels",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Remove inferred Internal and /dev/ttyS1 (Internal TI) port/device fallbacks from USB text/JSON parsing and rendering. Preserve explicitly logged ports and show unavailable port information rather than guessing."
    ]
  },
  {
    "id": "analyzer-uploaded-file-name-56245f7",
    "timestamp": "2026-12-13T00:52:00+05:30",
    "title": "Uploaded filename in data source",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "Keep the uploaded filename and size visible in the data-source header, including for ZIP archives."
    ]
  },
  {
    "id": "analyzer-source-banners-56245f7",
    "timestamp": "2026-12-13T00:37:57+05:30",
    "title": "Source details across analyzer views",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "Show source file and section information for preferences, sanity reports and other views without an existing source banner."
    ]
  },
  {
    "id": "consistent-schedule-values-56245f7",
    "timestamp": "2026-12-13T00:15:08+05:30",
    "title": "Consistent schedule values",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Use consistent heating and cooling value formatting for schedules, vacations and special schedules without rounding or estimating limits."
    ]
  },
  {
    "id": "special-schedule-midnight-56245f7",
    "timestamp": "2026-12-13T00:09:33+05:30",
    "title": "Special schedule display corrections",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Format 24:00 end times, show heating before cooling setpoints, and place the timestamp on the final displayed date."
    ]
  },
  {
    "id": "special-vacation-reference-lists-56245f7",
    "timestamp": "2026-12-12T23:44:12+05:30",
    "title": "Multiple schedule and vacation references",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Decode specialScheduleRef and vacationRef lists and show a copy action for each referenced ID."
    ]
  },
  {
    "id": "special-vacation-references-56245f7",
    "timestamp": "2026-12-12T23:28:37+05:30",
    "title": "Special schedule and vacation references",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Show and copy specialScheduleRef and vacationRef alongside other entity and point references."
    ]
  },
  {
    "id": "special-schedule-dates-56245f7",
    "timestamp": "2026-12-12T21:55:13+05:30",
    "title": "Special schedule date ranges",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Display special schedules by date with their time window, setpoints and limits, followed by one modification timestamp."
    ]
  },
  {
    "id": "point-schedules-56245f7",
    "timestamp": "2026-12-12T20:21:05+05:30",
    "title": "Point schedules and point-definition references",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Display nested point schedules with their query, default, units, daily values and schedule group in separate sections.",
      "Show and copy pointDefinitionRef with other entity and point references."
    ]
  },
  {
    "id": "inspect-copy-schedule-details-56245f7",
    "timestamp": "2026-12-12T19:47:37+05:30",
    "title": "Quick inspection copy and schedule details",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Copy inspection data from the dialog header, including original entity data or priority-array JSON.",
      "Show organization and reason on separate lines for schedules and vacations when available."
    ]
  },
  {
    "id": "schedule-wide-entity-rows-56245f7",
    "timestamp": "2026-12-12T19:33:49+05:30",
    "title": "More room for schedule and vacation details",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Expand schedule and vacation details across the Current Value, Unit and References columns in All Entities, while keeping references available below the details."
    ]
  },
  {
    "id": "schedule-ref-56245f7",
    "timestamp": "2026-12-12T19:26:59+05:30",
    "title": "Schedule references in CCU entity views",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Show scheduleRef with the other entity and point references. Copy it as a query matching both the reference and the referenced schedule's ID."
    ]
  },
  {
    "id": "shared-toolkit-app-b6dd0dc",
    "timestamp": "2026-12-12T18:40:00+05:30",
    "title": "One installable toolkit app",
    "files": [
      "haystack_domain_points_decoder.html",
      "haystack_domain_models_comparison.html",
      "pcn_settings_decoder.html",
      "recommended_versions.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html",
      "pi_loop_simulator.html",
      "json_data_explorer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Install the whole toolkit once and navigate between tools from the shared app; hide Install App across the suite after installation is detected.",
      "The shared app opens Points Decoder initially. Existing separately installed tools remain separate and can be uninstalled before installing the shared app."
    ]
  },
  {
    "id": "tool-title-spacing-b6dd0dc",
    "timestamp": "2026-12-12T18:35:00+05:30",
    "title": "Consistent tool title sections",
    "files": [
      "json_data_explorer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Align the spacing, padding and title styling of JSON Data Explorer and CCU Logs Comparison with the other toolkit tools."
    ]
  },
  {
    "id": "navigation-install-controls-b6dd0dc",
    "timestamp": "2026-12-12T18:30:08+05:30",
    "title": "Consistent navigation and app installation",
    "files": [
      "haystack_domain_points_decoder.html",
      "haystack_domain_models_comparison.html",
      "pcn_settings_decoder.html",
      "recommended_versions.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "timezone_comparison.html",
      "pi_loop_simulator.html",
      "json_data_explorer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Keep Install App, User Guide, Release Notes and Theme in a consistent order across tools and guides, with wrapping on narrow screens.",
      "Offer the browser installation prompt when available, or explain how to install and why installation may be unavailable."
    ]
  },
  {
    "id": "excel-header-colors-b6dd0dc",
    "timestamp": "2026-12-12T18:19:04+05:30",
    "title": "Consistent Excel export headers",
    "files": [
      "recommended_versions.html",
      "timezone_comparison.html",
      "pcn_settings_decoder.html",
      "smartnode_regular_update_decoder.html",
      "json_data_explorer.html"
    ],
    "changes": [
      "Use the same dark blue header color across toolkit Excel exports, matching the Domain Models exports."
    ]
  },
  {
    "id": "recommended-excel-repair-b6dd0dc",
    "timestamp": "2026-12-12T18:01:56+05:30",
    "title": "Recommended Versions Excel export compatibility",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "Repair malformed workbook styles and correct the relationship content type and worksheet metadata, while preserving whitespace and XML-safe text in exported cells.",
      "Export numeric artifact sizes as numeric cells while keeping version strings and identifiers as text, without Excel's misleading number-stored-as-text warnings for those columns."
    ]
  },
  {
    "id": "recommended-bundle-notes-b6dd0dc",
    "timestamp": "2026-12-12T15:48:30+05:30",
    "title": "Release notes in recommended bundle comparison",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "Compare sanitized release notes side by side using icons beside Bundle Name & Status, each bundle component, and each target in the version matrix. Artifact popups distinguish bundled components from standalone recommended artifacts.",
      "Show explicit missing-note, missing-bundle and fetch-failure states while keeping the Notes / JSON detail action available."
    ]
  },
  {
    "id": "exact-renatus-search-b6dd0dc",
    "timestamp": "2026-12-12T14:14:54+05:30",
    "title": "Exact Renatus searches and local app launcher",
    "files": [
      "remote_ccu_logs_analyzer.html",
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Plain Renatus searches now match exact tag or populated field names in both analyzer and comparison, including their three subviews and filtered exports. Searching schedule no longer matches scheduleStatus or quoted display/domain names.",
      "Search values explicitly with dis==\"full display name\", domainName==\"equipScheduleStatus\" or id==@entity-id. Boolean tag queries and copied reference expressions remain supported; explicit ==text and !=text retain indexed-text substring matching.",
      "Double-click start_toolkit.bat on Windows to start Python 3, open the local toolkit and enable browser app installation. The launcher reuses a verified running toolkit server and reports missing Python or port conflicts."
    ]
  },
  {
    "id": "ccu-logs-analyzer-entity-search-235442b",
    "timestamp": "2026-12-12T04:17:37+05:30",
    "title": "CCU Logs Analyzer entity search",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "Search Renatus entities with the same query syntax as CCU Logs Comparison: exact field equality and inequality, quoted and @-prefixed IDs, AND/OR/NOT with nested parentheses, reference presence, and mixed marker and key/value criteria.",
      "Highlight matching markers, reference fields and key/value tags, with badges beside entity names when matching tags are hidden.",
      "Show references by their full *Ref keys and copy IDs and references with consistent icons. Copying a pointRef produces a query that finds both the point and the entities that reference it."
    ]
  },
  {
    "id": "ccu-logs-comparison-235442b",
    "timestamp": "2026-12-11T03:13:21+05:30",
    "title": "CCU Logs Comparison",
    "files": [
      "ccu_logs_comparison.html"
    ],
    "changes": [
      "Compare two remote CCU ZIP archives locally using the embedded CCU Logs Analyzer parser. A is the baseline and B the target, with color-coded added, removed, modified and unchanged records.",
      "Comparison coverage includes 14 of the analyzer's 25 component screens: CCU System Info, CCU Preferences, USB Events, Renatus Messages, Renatus Entities & Writable Arrays, BACnet Config, Reboot Cycles, Predefined Alerts, Dev Settings, CCU Sequences, System Settings, Backfill Cache, Sanity Report and HyperStat Fan Mode. This is comparison coverage, not full UI or feature parity.",
      "BACnet Config, Renatus Entities and CCU System Info reuse analyzer layouts for inline inspection with before/after highlights. System Info includes tablet, network, memory, bundle apps and grouped properties; filtered network, memory and app views use focused comparison layouts.",
      "Match BACnet objects by room, equipment and point names; match entities and alerts by unique source IDs, and message, USB and reboot histories by source IDs or decoded timestamps. Inspect writable priority arrays level by level and keep ambiguous identities, missing sources and unsupported components explicit.",
      "Switch between inline and difference-table views, filter by component, field, status and search, use shared Renatus reference/tag search syntax, inspect responsive record counts, and export the selected component and filtered results to Excel offline.",
      "The remaining 11 analyzer screens are not yet compared: Energy (EaaS), Crash Dumps, ANR Watchdogs, USB Devices, OTA Cache, Sequence Cache, Bundle OTA, Remote Status, WebView Prefs, Replace Status and Replacing CCU Info."
    ]
  },
  {
    "id": "remote-ccu-bacnet-reboot-6e6f2a2",
    "timestamp": "2026-12-11T03:07:21+05:30",
    "title": "Remote CCU BACnet and reboot analysis",
    "files": [
      "remote_ccu_logs_analyzer.html"
    ],
    "changes": [
      "Browse exposed BACnet objects grouped by CCU, room and equipment, with profile names, versions, object counts, device selection and expand or collapse controls.",
      "Export BACnet objects to Excel offline, inspect additional object properties, and filter Renatus entities by BACnet identifiers or types.",
      "Preserve numeric-looking CCU serial numbers as text to avoid parsing errors and retain leading zeros.",
      "Correct reboot duration formatting and add hover and keyboard-accessible details to reboot duration and interval charts."
    ]
  },
  {
    "id": "json-data-explorer-0a29960",
    "timestamp": "2026-12-10T23:27:16+05:30",
    "title": "JSON Data Explorer",
    "files": [
      "json_data_explorer.html"
    ],
    "changes": [
      "Explore JSON locally with dynamic nested columns, automatic row-per-key views, and collection sections with expanding detail widths and page-level expand and collapse controls, plus filtering, sorting, and pagination with an All rows option.",
      "Present nested keyed collections as one row per key with expandable details, and show surrounding dataset metadata above the table.",
      "Browse deeply nested JSON in Document view with a connected hierarchy tree, compact expandable field groups, breadcrumbs, document-wide search, and tables for arrays.",
      "Hide the records panel until JSON loads; support all JSON value types, show nulls explicitly, expose root metadata and sibling collections, and warn about unsafe numeric values.",
      "Show or hide columns with per-file saved preferences, toggle text wrapping, and use compact controls that match the toolkit.",
      "Display Zulu and prefixed timestamps in a searchable, offset-sorted timezone selector; detect plausible epoch values and add timezone-aware companion columns. Summarize timezone values found in the data with record counts.",
      "Export the displayed page and visible columns to Excel in the selected timezone with toolkit-styled headers, content-sized columns and row heights, or export all filtered rows and columns to CSV with original values."
    ]
  },
  {
    "id": "1c868da",
    "timestamp": "2026-12-10T17:18:20+05:30",
    "title": "Combined model points in Excel exports",
    "files": [
      "haystack_domain_points_decoder.html"
    ],
    "changes": [
      "Add an unfiltered All Model Points worksheet to the models catalog and multi-model Excel export, with model identity alongside each point."
    ]
  },
  {
    "id": "f666f55",
    "timestamp": "2026-12-09T17:08:30+05:30",
    "title": "Themed guides and unified toolkit navigation",
    "files": [
      "haystack_domain_points_decoder.html",
      "haystack_domain_models_comparison.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "pcn_settings_decoder.html",
      "timezone_comparison.html",
      "recommended_versions.html",
      "pi_loop_simulator.html"
    ],
    "changes": [
      "Add shared sticky navigation, guide controls and theme support across the toolkit pages.",
      "Bundle shared navigation and Release Notes behavior into each standalone toolkit page."
    ]
  },
  {
    "id": "toolkit-user-guides-f666f55",
    "timestamp": "2026-12-09T07:18:21+05:30",
    "title": "User guides for every toolkit tool",
    "files": [
      "haystack_domain_points_decoder.html",
      "haystack_domain_models_comparison.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "pcn_settings_decoder.html",
      "timezone_comparison.html",
      "recommended_versions.html",
      "pi_loop_simulator.html"
    ],
    "changes": [
      "Add a User Guide button to every tool that opens a step-by-step guide with screenshots in a new tab.",
      "Add a user guides index page and matching sticky tool/guide navigation with four pinned screens, an active fifth screen, a left-aligned overflow menu and right-aligned controls.",
      "Match screenshots to the selected light or dark theme and zoom images at original size in a dismissible in-page viewer."
    ]
  },
  {
    "id": "a406811",
    "timestamp": "2026-12-08T22:44:44+05:30",
    "title": "Release Notes across toolkit tools",
    "files": [
      "haystack_domain_points_decoder.html",
      "haystack_domain_models_comparison.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html",
      "pcn_settings_decoder.html",
      "timezone_comparison.html",
      "recommended_versions.html",
      "pi_loop_simulator.html"
    ],
    "changes": [
      "Add an offline Release Notes window to every toolkit page with timestamps and simplified Git history, excluding navigation-only changes.",
      "Show each HTML page's title in the tool filter and affected-tool links, keeping original filenames as link targets and tooltips.",
      "Filter history by tool and mark updates as seen. Embed the history and window in each HTML file so standalone copies work offline."
    ]
  },
  {
    "id": "b7fb11d",
    "timestamp": "2026-12-08T21:04:21+05:30",
    "title": "MyStat Split decoding and equipment model details",
    "files": [
      "pcn_settings_decoder.html"
    ],
    "changes": [
      "Identify MSS devices from explicit log evidence, show paired equipment models and versions, and map dynamic external-equipment register layouts.",
      "Support local ZIP/7z uploads with embedded archive extraction, visible filenames, source isolation and separate protocol counts."
    ]
  },
  {
    "id": "53a1416",
    "timestamp": "2026-12-07T20:31:16+05:30",
    "title": "Device lifecycle and Connect communication health",
    "files": [
      "pcn_settings_decoder.html"
    ],
    "changes": [
      "Track sequence and firmware OTA activity, reboot evidence, equipment changes and independent Connect polling coverage.",
      "Expose explicit communication-lock timeouts and responses without captured matching requests. Improve scan counts and replacement uploads."
    ]
  },
  {
    "id": "1e131f9",
    "timestamp": "2026-12-07T13:18:13+05:30",
    "title": "Distinguish PCN module writes from Connect Nodes",
    "files": [
      "pcn_settings_decoder.html"
    ],
    "changes": [
      "Use explicit logged reference chains to distinguish PCN Connect Module writes from direct Connect Node traffic.",
      "Compare register values with previous valid transactions and add a Changed only filter."
    ]
  },
  {
    "id": "a4eac28",
    "timestamp": "2026-12-07T03:50:33+05:30",
    "title": "PI Loop Simulator",
    "files": [
      "pi_loop_simulator.html"
    ],
    "changes": [
      "Introduce the standalone CCU, CM4, SmartNode and Commonv1 PI simulator with interactive stepping, simulation, log replay and exports."
    ]
  },
  {
    "id": "2913ef7",
    "timestamp": "2026-12-07T03:50:00+05:30",
    "title": "Connect Modbus RTU decoding",
    "files": [
      "pcn_settings_decoder.html"
    ],
    "changes": [
      "Add all 13 Connect Modbus operations, request/response correlation and shared chart time-window controls."
    ]
  },
  {
    "id": "55c37c5",
    "timestamp": "2026-12-07T01:43:42+05:30",
    "title": "Portal token bridge and per-environment tokens",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "Simplify portal bridge setup, provide the downloadable extension package and keep token handling separate for each environment."
    ]
  },
  {
    "id": "8b6a45b",
    "timestamp": "2026-12-07T01:23:59+05:30",
    "title": "PCN Settings & Modbus Decoder",
    "files": [
      "pcn_settings_decoder.html"
    ],
    "changes": [
      "Introduce the standalone decoder for PCN settings, diagnostics, regular-update and write-register messages from logs, byte arrays or hex.",
      "Reconstruct per-device settings history, correlate Modbus registers, chart telemetry and export JSON, CSV and Excel reports."
    ]
  },
  {
    "id": "0d72f25",
    "timestamp": "2026-12-07T01:11:37+05:30",
    "title": "Automatic portal token bridge",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "Add an optional Chrome/Edge extension that reads bearer tokens from open 75F Prod, Carrier and Airoverse portal tabs.",
      "Show bridge status, automatic and manual token sync, per-environment portal links and normalized pasted tokens."
    ]
  },
  {
    "id": "6d9aeb1",
    "timestamp": "2026-12-06T21:15:12+05:30",
    "title": "Recommended Versions & Artifact Explorer",
    "files": [
      "recommended_versions.html"
    ],
    "changes": [
      "Introduce the explorer to decode bearer JWTs and compare RECOMMENDED artifact and CCU bundle versions across 75F Prod, Carrier and Airoverse.",
      "Add release-note viewing and CSV, Excel and Markdown exports."
    ]
  },
  {
    "id": "caf80e9",
    "timestamp": "2026-12-03T21:06:13+05:30",
    "title": "Timezone Comparison & UTC Offset Analyzer",
    "files": [
      "timezone_comparison.html"
    ],
    "changes": [
      "Introduce the standalone tool for city, state, country and IANA timezone lookup with a region catalog.",
      "Compare baseline and target timezone lists with live clocks, UTC offsets, DST schedules and Excel/CSV export."
    ]
  },
  {
    "id": "0dfd6e0",
    "timestamp": "2026-12-01T17:36:51+05:30",
    "title": "BACnet diffs, point matching and upload-first startup",
    "files": [
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html"
    ],
    "changes": [
      "Models Comparison: add BACnet Points Diff and Consolidated Summary views with exports, and match points by domainName, ID or domainPointId.",
      "All listed pages: remove embedded sample data, start on the upload screen, auto-collapse inputs after loading and persist UI preferences."
    ]
  },
  {
    "id": "cb72049",
    "timestamp": "2026-11-30T18:58:52+05:30",
    "title": "Tag scope filtering in model diffs",
    "files": [
      "haystack_domain_models_comparison.html"
    ],
    "changes": [
      "Add Root Tags, Tag Names and Both scope controls to the model diff details, with a persisted preference.",
      "Hide points with no remaining changes after filtering."
    ]
  },
  {
    "id": "b4d9b53",
    "timestamp": "2026-11-30T18:48:43+05:30",
    "title": "Initial toolkit tools",
    "files": [
      "haystack_domain_models_comparison.html",
      "haystack_domain_points_decoder.html",
      "remote_ccu_logs_analyzer.html",
      "smartnode_regular_update_decoder.html"
    ],
    "changes": [
      "Introduce standalone browser tools to compare Haystack domain models, decode Haystack domain points, analyze remote CCU logs and decode SmartNode regular updates."
    ]
  }
], [
  [
    "haystack_domain_points_decoder.html",
    "75F Toolkit - Haystack Domain Points Decoder"
  ],
  [
    "haystack_domain_models_comparison.html",
    "75F Toolkit - Haystack Domain Models Comparison"
  ],
  [
    "remote_ccu_logs_analyzer.html",
    "75F Toolkit - CCU Logs Analyzer"
  ],
  [
    "recommended_versions.html",
    "75F Toolkit - Recommended Versions &amp; Artifact Explorer"
  ],
  [
    "ccu_logs_comparison.html",
    "75F Toolkit - CCU Logs Comparison"
  ],
  [
    "pcn_settings_decoder.html",
    "75F Toolkit - PCN, CN &amp; MSS Decoder"
  ],
  [
    "smartnode_regular_update_decoder.html",
    "75F Toolkit - SmartNode Regular Update Decoder"
  ],
  [
    "timezone_comparison.html",
    "75F Toolkit - Timezone Comparison &amp; UTC Offset Analyzer"
  ],
  [
    "pi_loop_simulator.html",
    "75F Toolkit - PI Loop Simulator"
  ],
  [
    "json_data_explorer.html",
    "75F Toolkit - JSON Data Explorer"
  ],
  [
    "ota_logs_analyzer.html",
    "75F Toolkit - OTA Logs Analyzer"
  ]
]);
})();
