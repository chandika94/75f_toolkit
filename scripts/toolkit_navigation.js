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
  const link = ([name, title, icon]) =>
    `<a href="./${name}" class="suite-nav-link${name === file ? ' active' : ''}"${name === file ? ' aria-current="page"' : ''}><span aria-hidden="true">${icon}</span> ${title}</a>`;
  const primary = tools.slice(0, 4);
  const more = tools.slice(4);
  const guideLink = guide
    ? `<a href="../tools/${file === 'index.html' ? tools[0][0] : file}" class="suite-guide-link" target="_blank" rel="noopener">75F Tools ↗</a>`
    : `<a href="../guides/${file}" class="suite-guide-link" target="_blank" rel="noopener" title="Open the user guide in a new tab"><span aria-hidden="true">📘</span> User Guide</a>`;
  return `<nav class="suite-nav-bar" aria-label="75F ${guide ? 'Toolkit user guides' : 'Developer Tools'}" data-toolkit-base="${guide ? '../tools/' : './'}">
    <span class="suite-nav-label">75F ${guide ? 'Guides' : 'Tools'}</span>
    <div class="suite-nav-screens">
      ${primary.map(link).join('\n      ')}
      <details class="suite-nav-more">
        <summary aria-label="More ${guide ? 'guides' : 'tools'}" aria-expanded="false" title="More ${guide ? 'guides' : 'tools'}">•••</summary>
        <div class="suite-nav-menu">
          ${more.map(link).join('\n          ')}
        </div>
      </details>${activeExtra ? `\n      <span class="suite-nav-current"><span class="suite-nav-next" aria-hidden="true">▶️</span>${link(activeExtra)}</span>` : ''}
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
  const positionMenu = () => {
    if (!more.open) return;
    menu.style.left = '0px';
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(20 - bounds.left, Math.min(0, document.documentElement.clientWidth - 20 - bounds.right))}px`;
  };
  more.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch') more.open = true;
  });
  more.addEventListener('pointerleave', () => {
    if (!more.contains(document.activeElement)) more.open = false;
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
