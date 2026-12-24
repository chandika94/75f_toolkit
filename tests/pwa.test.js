const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const runtime = read('pwa\\install.js');

test('all tools and guides share one installable manifest and valid local assets', () => {
  assert.equal(fs.readdirSync(root).filter(file => file.endsWith('.html')).length, 0);
  const identities = new Set();
  for (const dir of ['tools', 'guides']) {
    for (const file of fs.readdirSync(path.join(root, dir)).filter(file => file.endsWith('.html'))) {
      const html = read(path.join(dir, file));
      const manifests = [...html.matchAll(/<link rel="manifest" href="([^"]+)">/g)];
      assert.equal(manifests.length, 1, file);
      const manifestFile = path.resolve(root, dir, manifests[0][1]);
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      const url = new URL(manifests[0][1], `https://example.org/toolkit/${dir}/${file}`);
      assert.equal(new URL(manifest.start_url, url).href, 'https://example.org/toolkit/tools/haystack_domain_points_decoder.html');
      assert.equal(new URL(manifest.scope, url).pathname, '/toolkit/');
      assert.equal(manifest.display, 'standalone');
      assert.deepEqual([manifest.theme_color, manifest.background_color], ['#E5561A', '#E5561A']);
      assert.ok(manifest.name.length);
      identities.add(url.href);
      assert.match(html, /<meta name="theme-color" content="#E5561A">/);
      assert.match(html, /rel="apple-touch-icon"/);
      for (const size of [192, 512]) {
        const icon = manifest.icons.find(icon => icon.sizes === `${size}x${size}`);
        const data = fs.readFileSync(path.resolve(path.dirname(manifestFile), icon.src));
        assert.equal(data.readUInt32BE(16), size);
        assert.equal(data.readUInt32BE(20), size);
        assert.match(icon.src, /^app-icon-/);
        assert.equal(icon.type, 'image/png');
        assert.match(icon.purpose, /\bmaskable\b/);
      }
      if (dir === 'tools') assert.ok(html.includes(runtime.trim()), file);
      else assert.match(html, /src="\.\.\/pwa\/install.js" defer/);
    }
  }
  assert.equal(identities.size, 1);
});

test('generated PWA assets are fresh and deterministic', () => {
  execFileSync(process.execPath, ['scripts\\build_pwa.js', '--check'], { cwd: root });
});

function installUi(options = {}) {
  const listeners = new Map(), docListeners = new Map(), registrations = [], errors = [], alerts = [];
  const storage = options.storage || new Map();
  const nav = { children: [], prepend(child) { this.children.unshift(child); } };
  const body = { children: [], append(child) { this.children.push(child); } };
  const document = {
    readyState: options.loading ? 'loading' : 'complete', body,
    querySelector: () => nav,
    getElementById: id => body.children.find(child => child.id === id),
    addEventListener: (name, callback) => docListeners.set(name, callback),
    createElement: () => ({
      listeners: new Map(), attributes: {},
      addEventListener(name, callback) { this.listeners.set(name, callback); },
      setAttribute(name, value) { this.attributes[name] = value; }
    })
  };
  const location = new URL(options.url || 'https://example.org/subpath/tools/ccu_logs_comparison.html');
  vm.runInNewContext(runtime, {
    document, URL,
    window: {
      location, isSecureContext: options.insecure ? false : true,
      addEventListener: (name, fn) => listeners.set(name, fn),
      alert: message => alerts.push(message),
      matchMedia: () => ({ matches: !!options.standalone }),
      localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key)
      }
    },
    navigator: { serviceWorker: { register(url, config) {
      registrations.push([url.href, config.scope]);
      return options.failure ? Promise.reject(new Error('Registration denied')) : Promise.resolve();
    } } },
    console: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args) }
  });
  return { listeners, docListeners, registrations, errors, alerts, document, nav };
}

test('installation captures early prompts, preserves subpaths and handles prompt lifecycle', async () => {
  for (const folder of ['tools', 'guides']) {
    const ui = installUi({ loading: true, url: `https://example.org/subpath/${folder}/ccu_logs_comparison.html` });
    assert.equal(ui.nav.children.length, 0);
    let prevented = false, prompted = 0;
    ui.listeners.get('beforeinstallprompt')({
      preventDefault() { prevented = true; },
      async prompt() { prompted++; },
      userChoice: Promise.resolve({ outcome: 'accepted' })
    });
    assert.equal(prevented, true);
    ui.document.readyState = 'complete';
    ui.docListeners.get('DOMContentLoaded')();
    assert.deepEqual(ui.registrations, [['https://example.org/subpath/sw.js', '/subpath/']]);
    const button = ui.nav.children[0];
    assert.equal(button.className, 'suite-install-btn');
    assert.equal(button.hidden, false);
    await button.listeners.get('click')();
    assert.equal(prompted, 1);
    await button.listeners.get('click')();
    assert.match(ui.alerts.pop(), /browser has not offered an install prompt/);
    ui.listeners.get('appinstalled')();
    assert.equal(button.hidden, true);
  }
});

test('install state is shared between pages and cleared when the browser offers installation again', () => {
  const storage = new Map();
  const first = installUi({ storage });
  const other = installUi({ storage, url: 'https://example.org/subpath/tools/json_data_explorer.html' });
  first.listeners.get('appinstalled')();
  other.listeners.get('storage')({ key: '75f_toolkit_installed:/subpath/' });
  assert.equal(first.nav.children[0].hidden, true);
  assert.equal(other.nav.children[0].hidden, true);
  const later = installUi({ storage, url: 'https://example.org/subpath/guides/index.html' });
  assert.equal(later.nav.children[0].hidden, true);
  later.listeners.get('beforeinstallprompt')({ preventDefault() {} });
  assert.equal(later.nav.children[0].hidden, false);
  other.listeners.get('storage')({ key: '75f_toolkit_installed:/subpath/' });
  assert.equal(other.nav.children[0].hidden, false);
  const differentDeployment = installUi({ storage, url: 'https://example.org/other/tools/json_data_explorer.html' });
  assert.equal(differentDeployment.nav.children[0].hidden, false);
});

test('standalone app hides installation across subsequent pages', () => {
  const storage = new Map();
  const app = installUi({ storage, standalone: true });
  assert.equal(app.nav.children[0].hidden, true);
  const browser = installUi({ storage });
  assert.equal(browser.nav.children[0].hidden, true);
});

test('file-based standalone use does not register a worker and registration failures are visible', async () => {
  const file = installUi({ url: 'file:///toolkit/tools/ccu_logs_comparison.html' });
  assert.equal(file.registrations.length, 0);
  await file.nav.children[0].listeners.get('click')();
  assert.match(file.alerts[0], /local toolkit server/);
  assert.doesNotThrow(() => vm.runInNewContext(runtime, {}));
  const ui = installUi({ failure: true });
  await Promise.resolve();
  assert.equal(ui.errors.length, 1);
  assert.match(ui.document.body.children[0].textContent, /Registration denied/);
  assert.equal(ui.document.body.children[0].attributes.role, 'status');
});

test('install prompt failures are reported', async () => {
  const ui = installUi();
  ui.listeners.get('beforeinstallprompt')({
    preventDefault() {},
    async prompt() { throw new Error('Prompt failed'); }
  });
  await ui.nav.children[0].listeners.get('click')();
  assert.match(ui.document.body.children[0].textContent, /Prompt failed/);
});

test('worker precaches the deployed suite, serves offline pages and never intercepts logs or APIs', async () => {
  const listeners = new Map(), entries = new Map(), deleted = [], added = [];
  let offline = false, claimed = false, skipped = false;
  const fetched = [];
  const cache = {
    async addAll(requests) {
      for (const { url, cache: mode } of requests) {
        assert.equal(mode, 'no-cache', 'an update never stores files from the browser cache');
        added.push(url);
        entries.set(url, `offline:${url}`);
      }
    },
    async put(request, response) { entries.set(request.url, response); },
    async match(request) { return entries.get(request.url); }
  };
  vm.runInNewContext(read('sw.js'), {
    URL, Request: function (url, options) { return { url, ...options }; }, self: {
      async skipWaiting() { skipped = true; },
      registration: { scope: 'https://example.org/subpath/' },
      addEventListener: (name, fn) => listeners.set(name, fn),
      clients: { async claim() { claimed = true; } }
    },
    caches: {
      async open() { return cache; },
      async keys() { return ['75f-toolkit-old', 'unrelated-app']; },
      async delete(key) { deleted.push(key); }
    },
    async fetch(request, options) {
      fetched.push([request.url, options?.cache]);
      if (offline) throw new Error('Offline');
      return { ok: true, clone: () => 'updated' };
    }
  });
  let pending;
  listeners.get('install')({ waitUntil(value) { pending = value; } });
  await pending;
  assert.ok(added.includes('https://example.org/subpath/tools/ccu_logs_comparison.html'));
  assert.ok(added.includes('https://example.org/subpath/guides/index.html'));
  assert.ok(added.some(url => url.includes('guides/images/')));
  for (const url of added) {
    assert.ok(fs.existsSync(path.join(root, ...new URL(url).pathname.slice('/subpath/'.length).split('/'))), url);
  }
  listeners.get('activate')({ waitUntil(value) { pending = value; } });
  await pending;
  assert.deepEqual(deleted, ['75f-toolkit-old']);
  assert.equal(claimed, true);
  assert.equal(skipped, true, 'an update takes over without closing every tab');
  for (const [destination, mode] of [['document', 'no-cache'], ['script', 'no-cache'], ['image', undefined]]) {
    listeners.get('fetch')({ request: { method: 'GET', url: added[0], destination }, respondWith(value) { pending = value; } });
    assert.equal((await pending).ok, true);
    assert.deepEqual(fetched.pop(), [added[0], mode], `${destination}: pages are checked with the server`);
  }
  entries.set(added[0], `offline:${added[0]}`);
  offline = true;
  listeners.get('fetch')({
    request: { method: 'GET', url: added[0] },
    respondWith(value) { pending = value; }
  });
  assert.equal(await pending, `offline:${added[0]}`);
  for (const url of ['https://example.org/artifact', 'https://api.example.org/token',
    'https://example.org/subpath/customer.log']) {
    listeners.get('fetch')({ request: { method: 'GET', url },
      respondWith() { assert.fail(`must not intercept ${url}`); } });
  }
  listeners.get('fetch')({ request: { method: 'POST', url: added[0] },
    respondWith() { assert.fail('must not intercept POST'); } });
});
