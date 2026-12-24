'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const EXTENSION_DIR = path.join(__dirname, '..', 'token_bridge_extension');
const background = fs.readFileSync(path.join(EXTENSION_DIR, 'background.js'), 'utf8');
const popup = fs.readFileSync(path.join(EXTENSION_DIR, 'popup.js'), 'utf8');
const bridge = fs.readFileSync(path.join(EXTENSION_DIR, 'bridge_content.js'), 'utf8');

test('bridge refreshes visible tabs, suppresses overlapping scans and propagates updated tokens', () => {
  const windowEvents = {};
  const documentEvents = {};
  const posted = [];
  const callbacks = [];
  let tick;
  const document = {
    visibilityState: 'visible',
    addEventListener(name, listener) { documentEvents[name] = listener; }
  };
  const context = vm.createContext({
    document,
    window: {
      location: { pathname: '/recommended_versions.html' },
      postMessage(message) { posted.push(message); },
      addEventListener(name, listener) { windowEvents[name] = listener; }
    },
    chrome: {
      runtime: {
        getManifest() { return { version: '1.0.6' }; },
        sendMessage(message, callback) { callbacks.push(callback); },
        onMessage: { addListener() {} }
      }
    },
    setInterval(callback, delay) { assert.equal(delay, 5000); tick = callback; },
    setTimeout() { return 1; },
    clearTimeout() {}
  });
  vm.runInContext(bridge, context);
  tick();
  windowEvents.focus();
  assert.equal(callbacks.length, 1);
  callbacks[0]({ ok: true, byEnv: { prod: { token: 'first' } } });
  assert.equal(posted.at(-1).automatic, true);
  document.visibilityState = 'hidden';
  tick();
  assert.equal(callbacks.length, 1);
  document.visibilityState = 'visible';
  documentEvents.visibilitychange();
  callbacks[1]({ ok: true, byEnv: { prod: { token: 'renewed' } } });
  assert.equal(posted.at(-1).payload.byEnv.prod.token, 'renewed');
});

function createContext(overrides = {}) {
  const token = `header.${Buffer.from(JSON.stringify({
    exp: Math.floor(Date.now() / 1000) + 3600,
    email: 'test@example.invalid'
  })).toString('base64url')}.signature`;
  const chrome = {
    runtime: { lastError: undefined, getManifest: () => ({ version: '9.8.7' }) },
    tabs: {
      query(options, callback) {
        assert.equal(typeof callback, 'function');
        callback([{ id: 1, url: 'https://altius.75f.io/heatmap' }]);
      },
      sendMessage(id, message, callback) { callback({ ok: true }); }
    },
    scripting: {
      executeScript(options, callback) {
        assert.equal(typeof callback, 'function');
        assert.equal(options.world, undefined);
        callback([{ result: { found: true, token, key: 'bearer_token', storage: 'localStorage' } }]);
      }
    }
  };
  const context = vm.createContext({
    chrome, URL, Date, atob, setTimeout, clearTimeout, document: {},
    ...overrides
  });
  vm.runInContext(background, context);
  return context;
}

test('callback-only APIs return all portals with JWT metadata', async () => {
  const context = createContext();
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.equal(Object.keys(result.byEnv).length, 5);
  assert.equal(result.byEnv.prod.status, 'ok');
  assert.equal(result.byEnv.prod.email, 'test@example.invalid');
  assert.equal(result.byEnv.carrier.status, 'tab_not_open');
  assert.equal(result.byEnv.airoverse.status, 'tab_not_open');
  assert.equal(result.byEnv.staging.origin, 'https://internal-staging.75f.io');
  assert.equal(result.byEnv.qa.origin, 'https://internal-qa.75f.io');
});

test('expired JWTs are not marked valid', async () => {
  const context = createContext();
  const token = `header.${Buffer.from('{"exp":1}').toString('base64url')}.signature`;
  context.chrome.scripting.executeScript = (options, callback) =>
    callback([{ result: { found: true, token } }]);
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.equal(result.byEnv.prod.status, 'expired');
});

test('runtime permission errors are shown for the failing portal', async () => {
  const context = createContext();
  context.chrome.scripting.executeScript = (options, callback) => {
    context.chrome.runtime.lastError = { message: 'Cannot access contents of the page' };
    callback();
    context.chrome.runtime.lastError = undefined;
  };
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.equal(result.byEnv.prod.status, 'script_error');
  assert.match(result.byEnv.prod.error, /Cannot access contents/);
  assert.equal(result.byEnv.carrier.status, 'tab_not_open');
});

test('discarded tabs produce an actionable error', async () => {
  const context = createContext();
  context.chrome.tabs.query = (options, callback) =>
    callback([{ id: 1, url: 'https://altius.75f.io/', discarded: true }]);
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.equal(result.byEnv.prod.status, 'script_error');
  assert.match(result.byEnv.prod.error, /discarded/);
});

test('push reports acknowledged deliveries and individual tab failures', async () => {
  const context = createContext();
  context.chrome.tabs.query = (options, callback) => callback([
    { id: 1, url: 'file:///toolkit/recommended_versions.html' },
    { id: 2, url: 'https://example.invalid/recommended_versions.html' },
    { id: 3, url: 'https://example.invalid/other.html?recommended_versions.html' }
  ]);
  context.chrome.tabs.sendMessage = (id, message, callback) => {
    if (id === 2) context.chrome.runtime.lastError = { message: 'Receiving end does not exist' };
    callback({ ok: true });
    context.chrome.runtime.lastError = undefined;
  };
  const result = await vm.runInContext('pushTokensToToolTabs({ byEnv: {} })', context);
  assert.equal(result.pushedCount, 1);
  assert.equal(result.pushErrors.length, 1);
  assert.match(result.pushErrors[0], /Receiving end does not exist/);
});

test('popup shows five cards before a stalled query and displays the timeout', async () => {
  let expire;
  const elements = Object.fromEntries(['ext-version', 'env-list', 'status-line', 'btn-refresh', 'btn-push'].map(id => [id, {
    innerHTML: '', textContent: '', disabled: false,
    addEventListener() {},
    querySelectorAll() { return []; }
  }]));
  const context = createContext({
    document: { getElementById(id) { return elements[id]; } },
    setTimeout(callback) { expire = callback; return 1; },
    clearTimeout() {}
  });
  context.chrome.tabs.query = () => {};
  vm.runInContext(popup, context);
  assert.equal((elements['env-list'].innerHTML.match(/class="env-item"/g) || []).length, 5);
  assert.equal(elements['status-line'].textContent, 'Querying browser tabs...');
  assert.equal(elements['ext-version'].textContent, 'v9.8.7');
  assert.match(fs.readFileSync(path.join(EXTENSION_DIR, 'popup.html'), 'utf8'), /id="ext-version"/);
  expire();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements['status-line'].textContent, /Query browser tabs timed out/);
  assert.equal((elements['env-list'].innerHTML.match(/Read Error/g) || []).length, 5);
  assert.equal(elements['btn-refresh'].disabled, false);
});

test('stalled injection times out without hiding other portal results', async () => {
  let expire;
  const context = createContext({
    setTimeout(callback) { expire = callback; return 1; },
    clearTimeout() {}
  });
  context.chrome.scripting.executeScript = () => {};
  const pending = vm.runInContext('extractAllPortalTokens()', context);
  await Promise.resolve();
  await Promise.resolve();
  expire();
  const result = await pending;
  assert.equal(result.byEnv.prod.status, 'script_error');
  assert.match(result.byEnv.prod.error, /Read 75F Prod tab 1 timed out/);
  assert.equal(result.byEnv.carrier.status, 'tab_not_open');
});

test('frozen (Edge sleeping) tabs are skipped instead of stalling', async () => {
  const context = createContext();
  let injected = 0;
  context.chrome.tabs.query = (options, callback) =>
    callback([{ id: 1, url: 'https://altius.75f.io/', frozen: true }]);
  context.chrome.scripting.executeScript = () => { injected++; };
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.equal(injected, 0);
  assert.equal(result.byEnv.prod.status, 'script_error');
  assert.match(result.byEnv.prod.error, /sleeping/);
});

test('a stalled portal tab does not block a responsive tab of the same portal', async () => {
  const context = createContext();
  const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`;
  context.chrome.tabs.query = (options, callback) => callback([
    { id: 1, url: 'https://altius.75f.io/old', lastAccessed: 1 },
    { id: 2, url: 'https://altius.75f.io/heatmap', active: true, lastAccessed: 2 }
  ]);
  const order = [];
  context.chrome.scripting.executeScript = (options, callback) => {
    order.push(options.target.tabId);
    if (options.target.tabId === 2) callback([{ result: { found: true, token } }]);
  };
  const result = await vm.runInContext('extractAllPortalTokens()', context);
  assert.deepEqual(order, [2, 1]);
  assert.equal(result.byEnv.prod.status, 'ok');
});

test('downloadable token_bridge_extension.zip matches the extension sources', () => {
  const { buildPackage, listPackageFiles, OUTPUT_PATH } = require(path.join(EXTENSION_DIR, 'build_package.js'));
  const files = listPackageFiles();
  assert.ok(files.includes('manifest.json'));
  assert.ok(!files.includes('bridge.test.js'));
  assert.ok(fs.existsSync(OUTPUT_PATH), 'Run: node token_bridge_extension\\build_package.js');
  assert.ok(buildPackage().equals(fs.readFileSync(OUTPUT_PATH)),
    'token_bridge_extension.zip is stale. Run: node token_bridge_extension\\build_package.js');
});
