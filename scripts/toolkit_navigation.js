const tools = [
  ['haystack_domain_points_decoder.html', 'Points Decoder', '📍'],
  ['haystack_domain_models_comparison.html', 'Models Comparison', '📊'],
  ['remote_ccu_logs_analyzer.html', 'CCU Logs Analyzer', '🧠'],
  ['recommended_versions.html', 'Recommended Versions', '🚀'],
  ['ccu_logs_comparison.html', 'CCU Logs Comparison', '🔀'],
  ['pcn_settings_decoder.html', 'PCN, CN &amp; MSS Decoder', '🔌'],
  ['smartnode_regular_update_decoder.html', 'SmartNode Decoder', '🔄'],
  ['timezone_comparison.html', 'TZ Comparison', '🌐'],
  ['pi_loop_simulator.html', 'PI Loop Simulator', '🎛️'],
  ['json_data_explorer.html', 'JSON Data Explorer', '🔎'],
  ['ota_logs_analyzer.html', 'OTA Logs Analyzer', '📶']
];

function buildNavigation(file, themeButton, guide = false) {
  const activeExtra = tools.slice(4).find(([name]) => name === file);
  const link = ([name, title, icon], extraClass = '') =>
    `<a href="./${name}" class="suite-nav-link${extraClass}${name === file ? ' active' : ''}"${name === file ? ' aria-current="page"' : ''}><span aria-hidden="true">${icon}</span> ${title}</a>`;
  const primary = tools.slice(0, 4);
  const more = tools.slice(4);
  // Tablets pin the first two tools and phones none, so the menu also carries the pinned tools there.
  const wideOnly = index => (index > 1 ? ' suite-nav-wide' : '');
  const menuLinks = [...primary.map((tool, i) => link(tool, ` suite-nav-pinned${wideOnly(i)}`)), ...more.map(tool => link(tool))];
  const guideLink = guide
    ? `<a href="../tools/${file === 'index.html' ? tools[0][0] : file}" class="suite-guide-link" target="_blank" rel="noopener">75F Tools ↗</a>`
    : `<a href="../guides/${file}" class="suite-guide-link" target="_blank" rel="noopener" title="Open the user guide in a new tab"><span aria-hidden="true">📘</span> User Guide</a>`;
  return `<nav class="suite-nav-bar" aria-label="75F ${guide ? 'Toolkit user guides' : 'Developer Tools'}" data-toolkit-base="${guide ? '../tools/' : './'}">
    <span class="suite-nav-label">75F ${guide ? 'Guides' : 'Tools'}</span>
    <div class="suite-nav-screens">
      ${primary.map((tool, i) => link(tool, wideOnly(i))).join('\n      ')}
      <details class="suite-nav-more">
        <summary aria-label="More ${guide ? 'guides' : 'tools'}" aria-expanded="false" title="${activeExtra ? 'Click to see more' : 'More'} ${guide ? 'guides' : 'tools'}">•••${activeExtra ? '<span class="suite-nav-next" aria-hidden="true"></span>' : ''}</summary>
        <div class="suite-nav-menu">
          ${menuLinks.join('\n          ')}
        </div>
      </details>${activeExtra ? `\n      <span class="suite-nav-current">${link(activeExtra)}</span>` : ''}
    </div>
    <div class="suite-nav-actions">
      ${guideLink}
      ${themeButton}
    </div>
  </nav>`;
}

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

module.exports = { tools, buildNavigation, initializeToolkitNavigation };
