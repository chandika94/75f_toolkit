const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { validateUpdates, extractHtmlTitle, buildUpdatesBlock, updateHtml } =
  require(path.join('..', 'scripts', 'build_toolkit_updates.js'));
const { tools } = require('../scripts/toolkit_navigation.js');

const root = path.join(__dirname, '..');
const toolsDir = path.join(root, 'tools');
const intentionallyOmittedHistoryCommits = new Set(['baa77f6']);
// A release lists only tools whose own code changed. Navigation (bar, styles, links and its runtime) and the
// Release Notes history data are regenerated into every tool, so changes there alone do not count.
const withoutNavigationAndReleaseData = html => html.replace(/\r\n/g, '\n')
  .replace(/<style id="toolkit-navigation-style">[\s\S]*?<\/style>/, '')
  .replace(/<nav class="suite-nav-bar"[\s\S]*?<\/nav>/, '')
  .replace(/function initializeToolkitNavigation\(\)[\s\S]*?\ninitializeToolkitNavigation\(\);/, '')
  .replace(/initializeToolkitUpdates\(\s*\[[\s\S]*?\);\s*\n\}\)\(\);/, 'initializeToolkitUpdates(HISTORY);\n})();')
  .split('\n').filter(line => !/class="suite-nav-link[ "]/.test(line)).join('\n');
const files = fs.readdirSync(toolsDir).filter(file => file.endsWith('.html')).sort();
const history = JSON.parse(fs.readFileSync(path.join(root, 'toolkit_updates.json'), 'utf8'));
const runtime = fs.readFileSync(path.join(root, 'scripts', 'toolkit_updates.js'), 'utf8');
const toolTitles = Object.fromEntries(files.map(file => [
  file, extractHtmlTitle(fs.readFileSync(path.join(toolsDir, file), 'utf8'), file)
]));
const decodedTitle = file => toolTitles[file].replace(/&amp;/g, '&');
const storageKey = '75f_toolkit_updates_seen';
const fixture = [
  { id: 'new', timestamp: '2026-12-08T21:04:33+05:30', title: 'Newest <release>',
    files: [files[0], files[1]], changes: ['Show <literal> text, not markup.'] },
  { id: 'old', timestamp: '2026-12-07T01:00:00Z', title: 'Earlier release',
    files: [files[0]], changes: ['Earlier change.'] }
];

function loadWindow(options = {}) {
  const listeners = new Map(), warnings = [];
  const saved = options.saved || new Map();
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.listeners = new Map();
      this.value = '';
      this.textContent = '';
      this.open = false;
    }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.children.push(child); return child; }
    insertBefore(child, reference) {
      const index = reference ? this.children.indexOf(reference) : this.children.length;
      assert.ok(index >= 0);
      this.children.splice(index, 0, child);
    }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    fire(name, event = {}) { this.listeners.get(name)?.({ target: this, ...event }); }
    querySelector(selector) { return all(this).find(element => selector === `.${element.className}`) || null; }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.fire('close'); }
    getBoundingClientRect() { return { left: 100, top: 100, right: 500, bottom: 500 }; }
  }
  const all = element => element.children.flatMap(child => [child, ...all(child)]);
  const document = {
    head: new Element('head'), body: new Element('body'),
    createElement: tag => new Element(tag),
    getElementById(id) { return [...all(this.head), ...all(this.body)].find(element => element.id === id) || null; },
    querySelector(selector) { return this.body.querySelector(selector); }
  };
  const nav = new Element('nav');
  nav.className = 'suite-nav-bar';
  if (options.guide) nav.dataset.toolkitBase = '../tools/';
  const theme = new Element('button');
  theme.className = 'suite-theme-btn';
  nav.appendChild(theme);
  if (!options.noNav) document.body.appendChild(nav);
  const window = {
    location: { pathname: `/${files[0]}` },
    localStorage: {
      getItem(key) {
        if (options.failRead) throw new Error('Storage blocked');
        return saved.get(key) ?? null;
      },
      setItem(key, value) {
        if (options.failWrite) throw new Error('Storage quota exceeded');
        saved.set(key, value);
      }
    },
    addEventListener(name, callback) { listeners.set(name, callback); }
  };
  class DOMParser {
    parseFromString(markup, type) {
      assert.equal(type, 'text/html');
      assert.ok(markup.startsWith('<title>') && markup.endsWith('</title>'));
      return { title: markup.slice(7, -8).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() };
    }
  }
  const context = vm.createContext({ document, window, DOMParser, console: { warn: (...args) => warnings.push(args) } });
  const block = buildUpdatesBlock(options.history || fixture, runtime, toolTitles);
  const script = new vm.Script(block.match(/<script id="toolkit-updates-script">([\s\S]*?)<\/script>/)[1]);
  const initialize = () => script.runInContext(context);
  initialize();
  return { document, saved, warnings, listeners, initialize, element: id => document.getElementById(id) };
}

test('release history validates actual HTML filenames and sorts by absolute timestamp', () => {
  const sorted = validateUpdates(history, files);
  assert.equal(sorted.length, history.length);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(Date.parse(sorted[i - 1].timestamp) >= Date.parse(sorted[i].timestamp));
  }
  assert.deepEqual([...new Set(sorted.flatMap(entry => entry.files))].sort(), files);
  const byOffset = validateUpdates([
    { ...fixture[0], timestamp: '2026-12-08T20:00:00+05:30' },
    { ...fixture[1], timestamp: '2026-12-08T15:00:00Z' }
  ], files);
  assert.equal(byOffset[0].id, 'old');
});

test('release history covers every non-navigation HTML change in Git history', t => {
  const git = args => require('node:child_process').execFileSync('git', args,
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  let log;
  try {
    log = git(['log', '--format=@@%h %aI', '--name-only', '--', ...files,
      ...files.map(file => `tools/${file}`)]);
  } catch {
    t.skip('Git history is unavailable');
    return;
  }
  // A commit's releases are a summary entry with id <hash> and/or itemized entries with id <name>-<hash>.
  const releasesFor = id => history.filter(entry => entry.id === id || entry.id.endsWith(`-${id}`));
  const commits = log.split('@@').filter(Boolean).map(chunk => {
    const [header, ...names] = chunk.trim().split(/\r?\n/).filter(Boolean);
    const [id, timestamp] = header.split(' ');
    return { id, timestamp, files: names.filter(name => files.includes(name.replace(/^tools\//, ''))) };
  });
  assert.ok(commits.length > 0);
  const version = (revision, file) => {
    try { return git(['show', `${revision}:${file}`]); } catch { return null; }
  };
  for (const commit of commits) {
    const changed = commit.files.filter(file => {
      const before = version(`${commit.id}^`, file), after = version(commit.id, file);
      return before === null || after === null ||
        withoutNavigationAndReleaseData(before) !== withoutNavigationAndReleaseData(after);
    }).map(file => file.replace(/^tools\//, '')).sort();
    const releases = releasesFor(commit.id);
    if (intentionallyOmittedHistoryCommits.has(commit.id)) {
      assert.equal(releases.length, 0, `${commit.id} is intentionally omitted from visible Release Notes`);
      continue;
    }
    if (!changed.length) {
      assert.equal(releases.length, 0, `${commit.id} only changed navigation or Release Notes data`);
      continue;
    }
    assert.ok(releases.length, `Missing Release Notes entry for commit ${commit.id}`);
    for (const release of releases) {
      if (release.id === commit.id) assert.equal(Date.parse(release.timestamp), Date.parse(commit.timestamp), `${release.id}: timestamp`);
      else assert.ok(Date.parse(release.timestamp) <= Date.parse(commit.timestamp), `${release.id}: dated after its commit`);
      const unchanged = release.files.filter(file => !changed.includes(file));
      assert.deepEqual(unchanged, [], `${release.id}: lists tools whose code did not change`);
    }
    assert.deepEqual([...new Set(releases.flatMap(release => release.files))].sort(), changed,
      `${commit.id}: tools with code changes must each appear in a release`);
  }
});

test('invalid timestamps, duplicate IDs and invalid affected files fail explicitly', () => {
  for (const changes of [
    { timestamp: '2026-12-08T21:04:33' }, { timestamp: '2026-02-30T21:04:33Z' },
    { timestamp: '2026-12-08T24:00:00Z' }, { timestamp: 'invalid' },
    { files: ['missing.html'] }, { files: [files[0], files[0]] }, { files: [] },
    { files: ['..\\outside.html'] }, { title: '' }, { changes: [''] }, { id: '' }
  ]) {
    assert.throws(() => validateUpdates([{ ...fixture[0], ...changes }], files));
  }
  assert.throws(() => validateUpdates([fixture[0], fixture[0]], files), /duplicate/);
  assert.throws(() => validateUpdates([], files), /nonempty/);
});

test('all toolkit HTML files contain the exact current standalone notification bundle', () => {
  const block = buildUpdatesBlock(validateUpdates(history, files), runtime, toolTitles);
  for (const file of files) {
    const html = fs.readFileSync(path.join(toolsDir, file), 'utf8');
    assert.ok(html.includes(block), `${file}: stale notification bundle`);
    assert.equal(updateHtml(html, block), html, `${file}: generation is not idempotent`);
    const matches = [...html.matchAll(/<script id="toolkit-updates-script">([\s\S]*?)<\/script>/g)];
    assert.equal(matches.length, 1, file);
    new vm.Script(matches[0][1], { filename: file });
  }
  assert.doesNotMatch(runtime, /\bfetch\s*\(|\bXMLHttpRequest\b/);
});

test('bundling escapes script-closing text and preserves surrounding HTML', () => {
  const dangerousTitles = { ...toolTitles, [files[0]]: '</script><img src=x>' };
  const block = buildUpdatesBlock([{ ...fixture[0], title: '</script><img src=x>' }], runtime, dangerousTitles);
  assert.ok(block.includes('\\u003c/script>'));
  const html = '<nav class="suite-nav-bar"></nav><main>Original</main></body>';
  const updated = updateHtml(html, block);
  assert.ok(updated.startsWith('<nav class="suite-nav-bar"></nav><main>Original</main>'));
  assert.equal(updateHtml(updated, block), updated);
  assert.throws(() => updateHtml('<body></body>', block), /navigation/);
  assert.throws(() => updateHtml(updated.replace('<!-- END TOOLKIT UPDATES -->', ''), block), /Malformed/);
  assert.throws(() => buildUpdatesBlock(fixture, '</script>', toolTitles), /closing tag/);
  assert.throws(() => buildUpdatesBlock(fixture, runtime, {}), /Missing HTML title/);
  assert.throws(() => buildUpdatesBlock([{ ...fixture[0], files: ['unlisted.html'] }], runtime,
    { ...toolTitles, 'unlisted.html': 'Unlisted tool' }), /Missing toolkit navigation entry for unlisted\.html/);
});

test('tool titles come from each HTML head and title changes require regenerated bundles', () => {
  assert.equal(extractHtmlTitle('<head><title>Example &amp; Title</title></head>', 'example.html'), 'Example &amp; Title');
  assert.throws(() => extractHtmlTitle('<head></head>', 'missing.html'), /Missing HTML title in missing.html/);
  assert.throws(() => extractHtmlTitle('<head><title> </title></head>', 'empty.html'), /Missing HTML title/);
  const current = buildUpdatesBlock(fixture, runtime, toolTitles);
  const changed = buildUpdatesBlock(fixture, runtime, { ...toolTitles, [files[0]]: 'Renamed tool' });
  assert.notEqual(current, changed);
});

test('tool and guide dropdowns list tools once in navigation order after the all-tools option', () => {
  const order = tools.map(([file]) => file);
  const reversedHistory = [{ ...fixture[0], files: [...order].reverse() }];
  for (const guide of [false, true]) {
    const ui = loadWindow({ guide, history: reversedHistory });
    const options = ui.element('toolkit-updates-filter').children;
    assert.equal(options[0].textContent, 'All toolkit tools');
    assert.deepEqual(options.map(option => option.value), ['', ...order]);
  }
});

test('notification window filters files and retains exact timestamps and safe literal text', () => {
  const ui = loadWindow();
  const trigger = ui.element('toolkit-updates-trigger');
  assert.equal(trigger.attributes['aria-haspopup'], 'dialog');
  trigger.fire('click');
  const dialog = ui.element('toolkit-updates-dialog');
  assert.equal(dialog.open, true);
  const list = ui.element('toolkit-updates-list');
  assert.equal(list.children.length, 2);
  const [time, heading] = list.children[0].children;
  assert.equal(time.dateTime, fixture[0].timestamp);
  assert.ok(time.textContent.length > 10);
  assert.ok(time.title.includes(fixture[0].timestamp));
  assert.equal(heading.textContent, 'Newest <release>');
  const filter = ui.element('toolkit-updates-filter');
  const controls = dialog.children.find(child => child.className === 'tku-controls');
  const [label, count, markSeen] = controls.children;
  assert.equal(count.className, 'tku-count');
  assert.equal(label.textContent, 'Select Tool');
  assert.equal(label.htmlFor, filter.id);
  assert.deepEqual(label.children, [filter]);
  assert.equal(markSeen, ui.element('toolkit-updates-mark-seen'));
  for (const file of fixture[0].files) {
    const option = filter.children.find(child => child.value === file);
    const expected = decodedTitle(file) + (file === files[0] ? ' (this page)' : '');
    assert.equal(option.textContent, expected);
    assert.equal(option.title, file);
    assert.equal(option.attributes['aria-label'], `${expected} — ${file}`);
  }
  filter.value = files[1];
  filter.fire('change');
  assert.equal(list.children.length, 1);
  assert.ok(count.textContent.includes(decodedTitle(files[1])));
  const links = list.children[0].children.find(child => child.className === 'tku-files').children;
  assert.deepEqual(links.map(link => link.href), fixture[0].files.map(file => `./${file}`));
  assert.deepEqual(links.map(link => link.textContent), fixture[0].files.map(decodedTitle));
  assert.deepEqual(links.map(link => link.title), fixture[0].files);
  assert.equal(links[0].attributes['aria-label'], `${decodedTitle(files[0])} — ${files[0]}`);
  filter.value = 'no-history.html';
  filter.fire('change');
  assert.match(list.children[0].textContent, /No release notes/);
  assert.equal(ui.saved.size, 0, 'opening history must not mark unread entries as seen');
  ui.element('toolkit-updates-close').fire('click');
  assert.equal(dialog.open, false);
  assert.equal(ui.document.activeElement, trigger);
});

test('tool titles decode HTML entities without changing their filename targets', () => {
  const file = 'pcn_settings_decoder.html';
  const ui = loadWindow({ history: [{ ...fixture[0], files: [file] }] });
  const option = ui.element('toolkit-updates-filter').children.find(child => child.value === file);
  assert.equal(option.textContent, '75F Toolkit - PCN, CN & MSS Decoder');
  const article = ui.element('toolkit-updates-list').children[0];
  const link = article.children.find(child => child.className === 'tku-files').children[0];
  assert.equal(link.textContent, option.textContent);
  assert.equal(link.href, `./${file}`);
  assert.equal(link.title, file);
});

test('guide release notes link to the original tools rather than guide pages', () => {
  const ui = loadWindow({ guide: true });
  const article = ui.element('toolkit-updates-list').children[0];
  const links = article.children.find(child => child.className === 'tku-files').children;
  assert.deepEqual(links.map(link => link.href), fixture[0].files.map(file => `../tools/${file}`));
});

test('explicit seen state persists, detects later releases and syncs storage events', () => {
  const ui = loadWindow();
  const trigger = ui.element('toolkit-updates-trigger');
  assert.equal(trigger.children[0].textContent, '2 new');
  ui.element('toolkit-updates-mark-seen').fire('click');
  assert.deepEqual(JSON.parse(ui.saved.get(storageKey)), ['new', 'old']);
  assert.equal(trigger.children[0].hidden, true);
  assert.equal(ui.element('toolkit-updates-mark-seen').disabled, true);
  const next = loadWindow({ saved: ui.saved, history: [{ ...fixture[0], id: 'later' }, ...fixture] });
  assert.equal(next.element('toolkit-updates-trigger').children[0].textContent, '1 new');
  ui.saved.delete(storageKey);
  ui.listeners.get('storage')({ key: null });
  assert.equal(trigger.children[0].textContent, '2 new');
  ui.saved.set(storageKey, '["new","old"]');
  ui.listeners.get('storage')({ key: storageKey });
  assert.equal(trigger.children[0].hidden, true);
});

test('blocked or corrupt browser storage shows a warning without hiding release history', () => {
  for (const options of [{ failRead: true }, { saved: new Map([[storageKey, 'invalid']]) },
    { saved: new Map([[storageKey, '{"unexpected":true}']]) }]) {
    const ui = loadWindow(options);
    ui.element('toolkit-updates-trigger').fire('click');
    assert.equal(ui.element('toolkit-updates-dialog').open, true);
    assert.equal(ui.element('toolkit-updates-list').children.length, 2);
    assert.ok(ui.warnings.length > 0);
    assert.equal(ui.element('toolkit-updates-dialog').children[2].hidden, false);
  }
  const failedWrite = loadWindow({ failWrite: true });
  failedWrite.element('toolkit-updates-mark-seen').fire('click');
  assert.equal(failedWrite.element('toolkit-updates-trigger').children[0].hidden, false);
  assert.equal(failedWrite.element('toolkit-updates-mark-seen').disabled, false);
  assert.match(failedWrite.element('toolkit-updates-dialog').children[2].textContent, /could not be saved/);
});

test('backdrop clicks close the dialog but clicks inside do not; initialization is isolated', () => {
  const ui = loadWindow();
  const dialog = ui.element('toolkit-updates-dialog');
  ui.element('toolkit-updates-trigger').fire('click');
  dialog.fire('click', { clientX: 200, clientY: 200 });
  assert.equal(dialog.open, true);
  dialog.fire('click', { clientX: 1, clientY: 1 });
  assert.equal(dialog.open, false);
  ui.initialize();
  assert.equal(ui.document.body.children.filter(element => element.id === 'toolkit-updates-dialog').length, 1);
  assert.equal(loadWindow({ noNav: true }).element('toolkit-updates-trigger'), null);
  assert.doesNotThrow(() => vm.runInNewContext(`${runtime}\ninitializeToolkitUpdates([], []);`));
});
