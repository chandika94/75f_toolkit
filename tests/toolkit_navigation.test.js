const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { tools, buildNavigation, initializeToolkitNavigation } = require('../scripts/toolkit_navigation.js');
const { updateNavigation } = require('../scripts/build_toolkit_updates.js');

const root = path.join(__dirname, '..');
const theme = '<button type="button" class="suite-theme-btn" id="test-theme">Theme</button>';
const hrefs = html => [...html.matchAll(/href="\.\/([^"]+)" class="suite-nav-link/g)]
  .map(match => match[1]);

test('tool navigation follows the requested screen order', () => {
  assert.deepEqual(tools.map(([file]) => file), [
    'haystack_domain_points_decoder.html', 'haystack_domain_models_comparison.html',
    'remote_ccu_logs_analyzer.html', 'recommended_versions.html', 'ccu_logs_comparison.html',
    'pcn_settings_decoder.html', 'smartnode_regular_update_decoder.html', 'timezone_comparison.html',
    'pi_loop_simulator.html', 'json_data_explorer.html', 'ota_logs_analyzer.html'
  ]);
  assert.equal(tools[2][1], 'CCU Logs Analyzer');
});

test('tools and guides pin four screens and place the selected extra screen after the overflow and next indicator', () => {
  for (const guide of [false, true]) {
    for (const file of [...tools.map(([name]) => name), ...(guide ? ['index.html'] : [])]) {
      const nav = buildNavigation(file, theme, guide);
      const expected = tools.slice(0, 4).map(([name]) => name);
      assert.deepEqual(hrefs(nav.split('<details')[0]), expected, file);
      const current = nav.match(/<\/details>\s*<span class="suite-nav-current">([\s\S]*?)<\/a><\/span>/);
      if (tools.slice(4).some(([name]) => name === file)) {
        assert.ok(current, `${file}: selected screen follows the overflow menu`);
        assert.match(nav, /•••<span class="suite-nav-next" aria-hidden="true"><\/span><\/summary>/, 'the arrow belongs to the menu button');
        assert.match(nav, /title="Click to see more (tools|guides)"/, 'hovering these dots does not open the menu, so say that a click does');
        assert.deepEqual(hrefs(current[1]), [file]);
      } else {
        assert.equal(current, null, `${file}: no extra screen or next indicator`);
        assert.doesNotMatch(nav, /suite-nav-next|Click to see more/);
      }
      const menuLinks = nav.match(/<div class="suite-nav-menu">([\s\S]*?)<\/div>/)[1].match(/<a [\s\S]*?<\/a>/g);
      const isPinned = link => link.includes('suite-nav-pinned');
      assert.deepEqual(hrefs(menuLinks.join('')), tools.map(([name]) => name), `${file}: phones list every screen`);
      assert.deepEqual(hrefs(menuLinks.filter(isPinned).join('')), expected, `${file}: pinned screens are marked so wider screens hide them`);
      assert.deepEqual(hrefs(menuLinks.filter(link => link.includes('suite-nav-wide')).join('')), expected.slice(2), `${file}: tablets pin only the first two`);
      const menu = menuLinks.filter(link => !isPinned(link)).join('\n');
      if (current) {
        assert.match(menu, new RegExp(`href="\\./${file.replace(/\./g, '\\.')}" class="suite-nav-link active" aria-current="page"`),
          `${file}: current extra screen remains highlighted in the original menu position`);
      } else {
        assert.doesNotMatch(menu, /class="suite-nav-link active"/);
      }
      assert.equal((nav.match(/aria-current="page"/g) || []).length, file === 'index.html' ? 0 : 2);
      const actions = nav.split('<div class="suite-nav-actions">')[1];
      assert.match(actions, guide ? />75F Tools ↗<\/a>/ : /> User Guide<\/a>/);
      assert.ok(actions.includes(theme), 'preserve each existing theme button and its event hooks');
    }
  }
});

test('every page uses its exact generated navigation and preserves it when rebuilt', () => {
  for (const dir of ['tools', 'guides']) {
    for (const name of fs.readdirSync(path.join(root, dir)).filter(name => name.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(root, dir, name), 'utf8');
      assert.equal(updateNavigation(html, name, dir === 'guides'), html, path.join(dir, name));
      if (dir === 'guides') {
        assert.match(html, /href="\.\.\/scripts\/toolkit_navigation.css"/);
        assert.match(html, /src="\.\/toolkit_updates.js" defer/);
      } else {
        const css = fs.readFileSync(path.join(root, 'scripts', 'toolkit_navigation.css'), 'utf8');
        assert.ok(html.includes(css), `${name}: standalone navigation styles`);
      }
    }
  }
});

test('shared navigation spaces primary tools and overflow menu entries', () => {
  const css = fs.readFileSync(path.join(root, 'scripts', 'toolkit_navigation.css'), 'utf8');
  assert.match(css, /\.suite-nav-screens\s*\{[^}]*gap:\s*8px/);
  assert.match(css, /\.suite-nav-more \.suite-nav-menu\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*max-height:[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.suite-nav-menu \.suite-nav-pinned \{ display: none; \}[\s\S]*@media \(max-width: 600px\) \{[\s\S]*\.suite-nav-menu \.suite-nav-pinned \{ display: flex;/);
  assert.match(css, /\.suite-nav-bar \.suite-install-btn\[hidden\]\s*\{\s*display:\s*none/);
});

test('JSON Explorer and CCU Comparison title cards match toolkit spacing and sizing', () => {
  const json = fs.readFileSync(path.join(root, 'tools', 'json_data_explorer.html'), 'utf8');
  const comparison = fs.readFileSync(path.join(root, 'tools', 'ccu_logs_comparison.html'), 'utf8');
  assert.match(json, /\.container\s*\{[^}]*gap:\s*1\.15rem/);
  assert.match(json, /\.intro\s*\{[^}]*padding:\s*12px 16px/);
  assert.match(json, /\.intro p\s*\{[^}]*line-height:\s*1\.35;[^}]*margin:\s*2px 0 0/);
  assert.match(comparison, /main\s*\{[^}]*margin:\s*1\.15rem auto 0/);
  assert.match(comparison, /\.app-header\s*\{[^}]*padding:\s*12px 16px/);
  assert.match(comparison, /\.app-header p\s*\{[^}]*line-height:\s*1\.35/);
});

test('overflow supports hover, touch toggle, keyboard dismissal and viewport-aware placement', () => {
  const documentEvents = {}, windowEvents = {}, summaryEvents = {}, attributes = {};
  let events;
  const emitter = () => {
    const target = {};
    return { target, add: (name, callback) => { const previous = target[name]; target[name] = previous ? event => { previous(event); callback(event); } : callback; } };
  };
  let moreEvents = emitter();
  events = moreEvents.target;
  const timers = new Map();
  let selected = null, timerId = 0;
  const flush = () => { const due = [...timers.values()]; timers.clear(); due.forEach(callback => callback()); };
  const menu = {
    style: {},
    getBoundingClientRect: () => ({ left: 950, right: 1190 })
  };
  const summary = {
    setAttribute: (name, value) => { attributes[name] = value; },
    addEventListener: (name, callback) => { summaryEvents[name] = callback; },
    focus: () => { document.activeElement = summary; }
  };
  const more = {
    open: false,
    querySelector: selector => selector === 'summary' ? summary : menu,
    addEventListener: (name, callback) => moreEvents.add(name, callback),
    contains: target => target === summary || target === menu
  };
  const document = {
    activeElement: null,
    documentElement: { clientWidth: 1024 },
    querySelector: selector => selector === '.suite-nav-more' ? more : selected,
    addEventListener: (name, callback) => { documentEvents[name] = callback; }
  };
  const start = () => vm.runInNewContext(`(${initializeToolkitNavigation.toString()})()`, {
    document,
    setTimeout: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: id => timers.delete(id),
    window: { addEventListener: (name, callback) => { windowEvents[name] = callback; } }
  });
  start();
  events.pointerenter({ pointerType: 'touch' });
  assert.equal(more.open, false, 'touch leaves toggling to the native summary control');
  events.pointerenter({ pointerType: 'mouse' });
  assert.equal(more.open, true);
  events.toggle();
  assert.equal(attributes['aria-expanded'], 'true');
  assert.equal(menu.style.left, '-186px', 'menu moves left to stay inside the viewport');
  document.activeElement = menu;
  events.pointerleave();
  flush();
  assert.equal(more.open, true, 'keyboard focus keeps the menu available');
  let prevented = false;
  events.keydown({ key: 'Escape', preventDefault: () => { prevented = true; } });
  assert.equal(more.open, false);
  assert.equal(document.activeElement, summary);
  assert.equal(prevented, true);
  events.pointerenter({ pointerType: 'mouse' });
  events.focusout({ relatedTarget: {} });
  assert.equal(more.open, false);
  events.pointerenter({ pointerType: 'mouse' });
  documentEvents.click({ target: {} });
  assert.equal(more.open, false);
  more.open = true;
  document.documentElement.clientWidth = 1440;
  windowEvents.resize();
  assert.equal(menu.style.left, '0px');
  document.activeElement = null;
  events.pointerleave();
  assert.equal(more.open, true, 'the pointer has time to reach the menu');
  events.pointerenter({ pointerType: 'mouse' });
  flush();
  assert.equal(more.open, true, 'reaching the menu keeps it open');
  events.pointerleave();
  flush();
  assert.equal(more.open, false);
  events.toggle();
  assert.equal(attributes['aria-expanded'], 'false');

  const click = pointerType => { let stopped = false; summaryEvents.click({ pointerType, preventDefault: () => { stopped = true; } }); return stopped; };
  more.open = true;
  assert.equal(click('mouse'), true, 'a mouse click does not close the menu that hovering opened');
  assert.equal(click('touch'), false, 'touch still toggles the menu');
  more.open = false;

  // With a selected extra tool, hovering that tool opens the menu below it and hovering the dots does nothing.
  const box = (left, top, width, height = 46) => ({ left, top, bottom: top + height, right: left + width });
  const mouse = { pointerType: 'mouse' };
  const currentEvents = emitter();
  let selectedBox = box(780, 2, 140);
  selected = { getBoundingClientRect: () => selectedBox, addEventListener: currentEvents.add };
  more.getBoundingClientRect = () => box(709, 2, 60);
  menu.getBoundingClientRect = () => box(709 + parseFloat(menu.style.left), 48, 200, 240);
  moreEvents = emitter();
  events = moreEvents.target;
  start();
  events.pointerenter(mouse);
  assert.equal(more.open, false, 'the dots do not open the menu');
  currentEvents.target.pointerenter({ pointerType: 'touch' });
  assert.equal(more.open, false, 'touch uses the dots');
  currentEvents.target.pointerenter(mouse);
  assert.equal(more.open, true, 'the selected tool opens the menu');
  events.toggle();
  assert.deepEqual([menu.style.left, menu.style.top], ['71px', '46px']);
  currentEvents.target.pointerleave();
  events.pointerenter(mouse);
  flush();
  assert.equal(more.open, true, 'moving from the selected tool to the menu keeps it open');
  assert.equal(click('mouse'), false, 'the dots still toggle the menu when clicked');
  events.pointerleave();
  flush();
  assert.equal(more.open, false);
  more.open = true;
  selectedBox = box(20, 40, 140);
  windowEvents.resize();
  assert.deepEqual([menu.style.left, menu.style.top], ['-689px', '84px'], 'the menu follows a selected tool that wrapped to another row');
  selectedBox = box(780, 2, 140);
  document.documentElement.clientWidth = 960;
  windowEvents.resize();
  assert.equal(menu.style.left, '31px', 'the viewport still limits the menu');
  selectedBox = box(12, 2, 140);
  document.documentElement.clientWidth = 375;
  windowEvents.resize();
  assert.equal(menu.style.left, '-697px', 'on phones the menu starts at the selected tool');
  assert.doesNotThrow(() => initializeToolkitNavigation(), 'non-browser consumers can load the standalone tools');
});

test('hovering a tool uses the light theme color and leaves the selected tool solid', () => {
  const css = fs.readFileSync(path.join(root, 'scripts', 'toolkit_theme.css'), 'utf8');
  assert.match(css, /--kit-primary-25: rgba\(229, 86, 26, 0\.25\);/);
  assert.match(css, /\.suite-nav-link:not\(\.active\):hover \{ background: var\(--kit-primary-25\);/);
  assert.match(css, /\.suite-nav-link\.active \{ background: var\(--kit-primary\);/);
  assert.match(css, /\.suite-nav-more > summary:hover::before \{ background: var\(--kit-primary-25\);/, 'the dots are highlighted like the tools');
});
