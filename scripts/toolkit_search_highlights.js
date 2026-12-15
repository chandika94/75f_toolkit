function initializeToolkitSearchHighlights() {
  if (typeof document === 'undefined' || window.toolkitSearchHighlights) return;

  const bindings = [
    ['notifSearchInput', '#notifListContainer'],
    ['modalSearchInput', '#modalNotifListContainer,#drawerNotifListContainer'],
    ['ccuInfoSearchInput', '#ccuSecTablet,#ccuSecNetwork,#ccuSecMemory,#ccuSecApps,#ccuInfoCardsContainer'],
    ['ccuInfoCategorySelect', '.ccu-info-section-card'],
    ['usbEventsSearchInput', '#usbEventsTableBody'],
    ['usbEventsDeviceSelect', '#usbEventsTableBody'],
    ['usbEventsTypeSelect', '#usbEventsTableBody'],
    ['messagesSearchInput', '#messagesTableBody'],
    ['messagesStatusSelect', '#messagesTableBody', 'messageStatus'],
    ['messagesDirectionSelect', '#messagesTableBody'],
    ['eaasSearchInput', '#eaasTableBody'],
    ['eaasUnitSelect', '#eaasTableBody'],
    ['eaasRetentionSelect', '#eaasTableBody'],
    ['equipEnergySearchInput', '#equipEnergyTableBody'],
    ['equipTypeSelect', '#equipEnergyTableBody'],
    ['equipStatusSelect', '#equipEnergyTableBody'],
    ['entitySearchInput', '#entityTableBody', 'entity'],
    ['entityCategorySelect', '#entityTableBody'],
    ['pointsSearchInput', '#pointsTableBody', 'entity'],
    ['ptInterpSelect', '#pointsTableBody'],
    ['writableSearchInput', '#writableTableBody', 'entity'],
    ['writableStatusSelect', '#writableTableBody'],
    ['sanitySearchInput', '#sanityResultsGrid'],
    ['rebootSearchInput', '#rebootTableBody'],
    ['rebootStatusFilter', '#rebootTableBody'],
    ['migrationSearchInput', '#migrationFlagsGrid'],
    ['kvSearchInput', '#kvTableBody'],
    ['alertSearchInput', '#alertsGrid'],
    ['alertSeverityFilter', '#alertsGrid'],
    ['alertVisibilityFilter', '#alertsGrid'],
    ['alertStatusFilter', '#alertsGrid'],
    ['alertEmitterFilter', '#alertsGrid'],
    ['threadSearchInput', '#threadsListContainer'],
    ['model-tabs-search', '#model-tabs-strip'],
    ['model-tabs-type-filter', '#model-tabs-strip'],
    ['points-search', '#points-tbody,#bacnet-tbody'],
    ['model-tags-search', '#model-tags-tbody'],
    ['filter-category', '#points-tbody'],
    ['filter-config-type', '#points-tbody'],
    ['filter-constraint', '#points-tbody'],
    ['filter-kind', '#points-tbody'],
    ['filter-equip', '#points-tbody'],
    ['diff-global-search', '#diff-table-body'],
    ['bacnet-search-input', '#bacnet-summary-tbody,#bacnet-flat-tbody'],
    ['global-search', '#data-table tbody'],
    ['document-search', '#document-results,#document-fields,#document-breadcrumb'],
    ['timezone-search', '#timezone-list'],
    ['matrix-search', '#matrix-tbody'],
    ['matrix-type-filter', '#matrix-tbody'],
    ['bundles-search', '#bundles-all-tbody'],
    ['artifacts-search', '#artifacts-tbody'],
    ['coverage-search', '#coverage-tbody'],
    ['artifacts-target-filter', '#artifacts-tbody'],
    ['artifacts-env-filter', '#artifacts-tbody'],
    ['artifacts-status-filter', '#artifacts-tbody'],
    ['artifacts-type-filter', '#artifacts-tbody'],
    ['bundles-env-filter', '#bundles-all-tbody'],
    ['bundles-status-filter', '#bundles-all-tbody'],
    ['search-filter', '#decoded-table-body'],
    ['lifecycle-search', '#lifecycle-table-body,#inspector-detail-pane'],
    ['reg-legend-search', '#legend-regvals'],
    ['tz-search-input', '#tz-table-body'],
    ['catalog-search-input', '#catalog-regions-container'],
    ['tz-offset-filter', '#tz-table-body'],
    ['tz-dst-state-filter', '#tz-table-body'],
    ['search', '#inlineRows,#rows', 'comparison'],
    ['fieldSearch', '#fieldOptions'],
    ['#category-filters .filter-pill.active', '#decoded-table-body'],
    ['#sanityBtnFailed.active,#sanityBtnPassed.active,#sanityBtnWarning.active', '#sanityResultsGrid'],
    ['#thBtnBlocked.active,#thBtnRunnable.active,#thBtnWaiting.active', '#threadsListContainer'],
    ['#migBtnDone.active,#migBtnPending.active', '#migrationFlagsGrid']
  ];
  const dialogSelector = '#modalBody,#drawer-body,#diff-modal-body,#modal-body';
  const dialogContainerSelector = '#detailsModal,#detail-backdrop,#model-diff-backdrop,#detail-modal';
  const excluded = 'script,style,noscript,textarea,input,select,option,svg,canvas,[contenteditable="true"],[data-no-search-highlight]';
  const style = document.createElement('style');
  style.id = 'toolkit-search-highlight-style';
  style.textContent = `
    ::highlight(toolkit-search-match) { background-color: #ffe083; color: #241a00; }
    .toolkit-search-match { background-color: #ffe083; color: #241a00; padding: 0; border-radius: 2px; }
    [data-theme="dark"] ::highlight(toolkit-search-match) { background-color: #e7b94b; color: #171100; }
    [data-theme="dark"] .toolkit-search-match { background-color: #e7b94b; color: #171100; }
  `;
  document.head.appendChild(style);
  const nativeHighlights = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
  let timer = null;
  let dialogSources = [];
  let currentScopes = [];
  let ranges = [];
  const visible = element => !!element && element.isConnected &&
    !element.closest('[hidden],.collapsed,[aria-hidden="true"]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
  const literal = (text, whole = false) => ({text, whole});

  function termsFor(control, mode = '') {
    if (mode === 'comparison' && typeof state !== 'undefined' && state.component === 'Renatus_Entity') mode = 'entity';
    const button = control.tagName === 'BUTTON';
    const query = String(button ? control.dataset.cat || control.textContent.replace(/\s*\(\d+\)\s*$/, '').trim() : control.value || '').trim();
    if (!query || control.disabled || (button && !control.classList.contains('active')) ||
        ((button || control.tagName === 'SELECT') && /^(?:all|any|\*)$/i.test(query))) return [];
    if (mode === 'messageStatus') {
      const aliases = {HANDLED:['HANDLED','SUCCESS'],PENDING:['PENDING','PROCESSING','QUEUED'],FAILED:['FAILED','ERROR','TIMEOUT','DROPPED']};
      return (aliases[query] || [query]).map(text => literal(text));
    }
    if (mode === 'entity') {
      const text = query.replace(/\\"/g, '"');
      if (text.startsWith('!=')) return [];
      if (text.startsWith('==')) return [literal(text.slice(2).trim().replace(/^"|"$/g, '').replace(/^@/, ''))];
      const parseTags = typeof parseEntityTagSearch === 'function' ? parseEntityTagSearch :
        (typeof analyzerParser !== 'undefined' ? analyzerParser.entityComparisonRenderer?.parseTagSearch : null);
      if (parseTags) {
        const tokens = parseTags(text);
        if (tokens) {
          const stack = [];
          for (const token of tokens) {
            if (token === 'not') {
              const operand = stack.pop();
              stack.push({positive:operand.negative,negative:operand.positive});
            } else if (token === 'and' || token === 'or') {
              const right = stack.pop(), left = stack.pop();
              stack.push({positive:[...left.positive,...right.positive],negative:[...left.negative,...right.negative]});
            } else stack.push({
              positive:entityOperand(token),
              negative:token.includes('!=') ? entityOperand(token.replace('!=','==')) : []
            });
          }
          return stack[0].positive;
        }
      }
      return entityOperand(text);
    }
    if (control.id === 'writableWinValText') {
      const numeric = query.match(/^(>=|<=|!=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
      if (numeric) return [{text:query,numeric:{operator:numeric[1],value:Number(numeric[2])}}];
    }
    const label = control.tagName === 'SELECT' ? control.selectedOptions?.[0]?.textContent.replace(/\s*\(\d+\)\s*$/, '').trim() : '';
    return [...new Set([query,label].filter(Boolean))].map(text => literal(text));
  }

  function entityOperand(text) {
    const field = text.match(/^(\w+)\s*(==|!=)\s*(.*)$/s);
    if (field) return field[2] === '!=' ? [] : [
      literal(field[1], true), literal(field[3].trim().replace(/^"|"$/g, '').replace(/^@/, ''))
    ];
    return [literal(text.replace(/^"|"$/g, ''), /^[\w-]+$/.test(text))];
  }

  function collectScopes() {
    const scopes = [];
    for (const [id, selector, mode] of bindings) {
      const controls = id.startsWith('#') ? document.querySelectorAll(id) : [document.getElementById(id)];
      for (const control of controls) {
        if (!visible(control)) continue;
        const terms = termsFor(control, mode).filter(term => term.text);
        if (!terms.length) continue;
        for (const root of document.querySelectorAll(selector)) {
          if (visible(root)) scopes.push({root, terms, control, mode});
        }
      }
    }
    // Header filters apply only to their own column, never neighbouring cells.
    for (const control of document.querySelectorAll('thead input,thead select')) {
      if (!visible(control) || !/^(?:text|search|select-one)$/.test(control.type)) continue;
      const terms = termsFor(control, control.id === 'filterMsgColStatus' ? 'messageStatus' : '');
      if (!terms.length) continue;
      const cell = control.closest('th,td');
      const table = control.closest('table');
      if (!cell || !table) continue;
      for (const body of table.tBodies) {
        for (const row of body.rows) {
          const root = row.cells[cell.cellIndex];
          if (root && visible(root)) scopes.push({root, terms, control});
        }
      }
    }
    return scopes;
  }

  function matchingRanges(root, terms) {
    const escaped = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const unique = [...new Map(terms.filter(term => term.text).map(term => [`${term.whole}:${term.text}`, term])).values()];
    if (!unique.length) return [];
    const patterns = unique.map(term => ({
      regex: new RegExp(term.numeric ? '-?\\d+(?:\\.\\d+)?' : escaped(term.text), 'giu'), whole: term.whole, numeric: term.numeric
    }));
    const blocks = new Map();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.data || node.parentElement.closest(excluded) || !visible(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const block = node.parentElement.closest('td,th,pre,p,li,dt,dd,summary,button,label,h1,h2,h3,h4,h5,h6') || root;
      if (!blocks.has(block)) blocks.set(block, []);
      blocks.get(block).push(node);
    }
    const result = [];
    for (const nodes of blocks.values()) {
      const text = nodes.map(node => node.data).join('');
      const intervals = [];
      for (const {regex, whole, numeric} of patterns) {
        for (const match of text.matchAll(regex)) {
          const start = match.index, end = start + match[0].length;
          if (whole && (/[\w-]/.test(text[start - 1] || '') || /[\w-]/.test(text[end] || ''))) continue;
          if (numeric) {
            const value = Number(match[0]), target = numeric.value;
            const matches = {'>':value > target,'<':value < target,'>=':value >= target,'<=':value <= target,'=':value === target,'!=':value !== target};
            if (!matches[numeric.operator]) continue;
          }
          intervals.push([start, end]);
        }
      }
      intervals.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
      const merged = [];
      for (const interval of intervals) {
        const previous = merged.at(-1);
        if (previous && interval[0] <= previous[1]) previous[1] = Math.max(previous[1], interval[1]);
        else merged.push(interval.slice());
      }
      for (const [start, end] of merged) {
        let offset = 0, range = null;
        for (const node of nodes) {
          const next = offset + node.length;
          if (!range && start < next) {
            range = document.createRange();
            range.setStart(node, Math.max(0, start - offset));
          }
          if (range && end <= next) {
            range.setEnd(node, end - offset);
            result.push(range);
            break;
          }
          offset = next;
        }
      }
    }
    return result;
  }

  function refresh() {
    clearTimeout(timer);
    timer = null;
    observer.disconnect();
    if (!nativeHighlights) {
      for (const mark of document.querySelectorAll('mark.toolkit-search-match')) {
        const parent = mark.parentNode;
        mark.replaceWith(...mark.childNodes);
        parent.normalize();
      }
    }
    currentScopes = collectScopes();
    const rootTerms = new Map();
    const add = (root, terms) => rootTerms.set(root, [...(rootTerms.get(root) || []), ...terms]);
    for (const {root, terms} of currentScopes) add(root, terms);
    const inherited = dialogSources.flatMap(({control, mode}) => {
      const current = control.id ? document.getElementById(control.id) : control;
      return current?.isConnected ? termsFor(current, mode) : [];
    });
    if (inherited.length) {
      for (const root of document.querySelectorAll(dialogSelector)) if (visible(root)) add(root, inherited);
    }
    ranges = [];
    for (const [root, terms] of rootTerms) ranges.push(...matchingRanges(root, terms));
    if (nativeHighlights) {
      const highlight = new Highlight();
      for (const range of ranges) highlight.add(range);
      CSS.highlights.set('toolkit-search-match', highlight);
    } else {
      // Paint text nodes only; never reinterpret matching data as HTML.
      const byNode = new Map();
      for (const range of ranges) {
        const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
        const nodes = range.startContainer === range.endContainer ? [range.startContainer] : [];
        if (!nodes.length) while (walker.nextNode()) if (range.intersectsNode(walker.currentNode)) nodes.push(walker.currentNode);
        for (const node of nodes) {
          const start = node === range.startContainer ? range.startOffset : 0;
          const end = node === range.endContainer ? range.endOffset : node.length;
          if (!byNode.has(node)) byNode.set(node, []);
          byNode.get(node).push([start, end]);
        }
      }
      for (const [node, intervals] of byNode) {
        const sorted = intervals.sort((a,b) => a[0] - b[0]);
        const merged = [];
        for (const [start,end] of sorted) {
          const previous = merged.at(-1);
          if (previous && start <= previous[1]) previous[1] = Math.max(previous[1],end);
          else merged.push([start,end]);
        }
        for (const [start,end] of merged.reverse()) {
          if (end < node.length) node.splitText(end);
          const match = start ? node.splitText(start) : node;
          const mark = document.createElement('mark');
          mark.className = 'toolkit-search-match';
          match.replaceWith(mark);
          mark.appendChild(match);
        }
      }
    }
    observer.observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class','style','hidden','open','aria-hidden']});
  }

  function schedule() {
    if (timer === null) timer = setTimeout(refresh, 60);
  }
  const observer = new MutationObserver(schedule);
  document.addEventListener('input', schedule);
  document.addEventListener('change', schedule);
  document.addEventListener('toggle', schedule, true);
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest(`${dialogSelector},${dialogContainerSelector}`)) {
      dialogSources = currentScopes.filter(({root}) => root.contains(event.target));
    }
    schedule();
  }, true);
  window.toolkitSearchHighlights = {refresh, getRanges: () => ranges.slice()};
  refresh();
}

if (typeof module !== 'undefined') module.exports = {initializeToolkitSearchHighlights};
