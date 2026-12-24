const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'recommended_versions.html'), 'utf8');
const slice = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  assert.ok(a > 0 && b > a, from);
  return html.slice(a, b);
};

function load({ envKey = 'staging', enabled = true, writes = true, liveEnabled = false, token = 'jwt', respond } = {}) {
  const calls = [];
  const context = vm.createContext({
    URLSearchParams, Date,
    state: { staging: { envKey, enabled, writes, liveEnabled, log: [] }, envBaseUrls: { staging: 'https://prod.invalid' } },
    getEffectiveToken: () => token,
    document: { getElementById: () => ({ value: 'INTERNAL' }) },
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      return respond ? respond() : { ok: true, status: 200, text: async () => '{"id":"1"}' };
    }
  });
  vm.runInContext(slice('  const ENV_CONFIGS', '  const LS_EXTRACT_SNIPPET') +
    slice('  function parseVersionSegments(', '  function sanitizeReleaseNotesHtml(') +
    slice('  const ANDROID_TARGETS', '  // Staging: UI'), context);
  return { context, calls };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('writes are refused, without a request, unless staging, write mode and a token are all present', async () => {
  for (const [options, message] of [
    [{ enabled: false }, /management is turned off/], [{ writes: false }, /Write operations are turned off/], [{ token: '' }, /Staging token/]
  ]) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const { context, calls } = load(options);
      await assert.rejects(context.stagingRequest(method, '/artifact/1', {}), message);
      assert.equal(calls.length, 0);
    }
  }
  const { context, calls } = load({ writes: false });
  await context.stagingRequest('GET', '/artifact', { query: { type: 'ANDROID', regionId: '' } });
  assert.equal(calls[0].url, 'https://version-management-api.staging.service.75f.io/artifact?type=ANDROID');
  assert.equal(context.state.staging.log.length, 0);
});

test('writes always go to the fixed staging host and are logged without the token', async () => {
  const { context, calls } = load();
  await context.stagingRequest('PUT', '/bundle/b1', { body: { name: 'x' } });
  assert.equal(calls[0].url, 'https://version-management-api.staging.service.75f.io/bundle/b1');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].body, '{"name":"x"}');
  assert.equal(calls[0].headers['75f-application'], 'INTERNAL');
  assert.equal(calls[0].headers.Authorization, 'Bearer jwt');
  assert.equal(context.state.staging.log[0].status, 200);
  assert.doesNotMatch(JSON.stringify(context.state.staging.log), /jwt/);
  assert.equal((html.match(/method: 'GET'|init\)/g) || []).length, 3, 'stagingRequest is the only writer');
});

test('204, API errors and lost responses are reported distinctly', async () => {
  const run = respond => load({ respond }).context.stagingRequest('DELETE', '/artifact/1');
  assert.equal(await run(() => ({ ok: true, status: 204, text: async () => '' })), null);
  await assert.rejects(run(() => ({ ok: false, status: 400, text: async () => '{"message":"on a bundle"}' })), /HTTP 400: on a bundle/);
  await assert.rejects(run(() => ({ ok: false, status: 403, text: async () => '' })), /admin user/);
  await assert.rejects(run(() => { throw new Error('Failed to fetch'); }), err => err.uncertain && /may or may not/.test(err.message));
});

const firmware = {
  id: 'a1', target: 'HYPERSTAT_SPLIT', type: 'FIRMWARE', status: 'AVAILABLE', versionString: '106.4', releaseNotes: '<p>a</p>\r\n<p>b</p>',
  associatedArtifacts: [{ target: 'HYPERLITE', id: 'h' }, { target: 'CONNECT_MODULE', id: 'c' }, { target: 'MYSENSE', id: 'm' }]
};
const values = {
  version: '106.4', minRequiredVersion: '', fileSizeMB: '1.5', status: 'AVAILABLE', minRequiredBundleId: '',
  releaseNotes: '<p>a</p>\r\n<p>b</p>', associated: { HYPERLITE: 'h', CONNECT_MODULE: 'c', MYSENSE: 'm' }, syncToCarrier: true, syncToAiroverse: false
};

test('artifact update sends the complete record and keeps extra associations', () => {
  const { body, errors } = load().context.buildArtifactBody(values, firmware);
  assert.deepEqual(plain(errors), []);
  assert.deepEqual(plain(body), {
    version: { major: 106, minor: 4 }, minRequiredVersion: null, fileSizeMB: 1.5,
    associatedArtifacts: [{ target: 'HYPERLITE', id: 'h' }, { target: 'CONNECT_MODULE', id: 'c' }, { target: 'MYSENSE', id: 'm' }],
    minRequiredBundleId: null, syncToCarrier: true, syncToAiroverse: false, releaseNotes: firmware.releaseNotes, status: 'AVAILABLE'
  });
});

test('artifact create maps status to flags and omits notes for Android', () => {
  const { body, errors } = load().context.buildArtifactBody({ ...values, target: 'CCU', version: '3.2.1', minRequiredVersion: '3.1', status: 'RECOMMENDED', associated: {} });
  assert.deepEqual(plain(errors), []);
  assert.equal(body.recommended, true);
  assert.equal(body.latestBeta, false);
  assert.equal('status' in body, false);
  assert.equal('releaseNotes' in body, false);
  assert.deepEqual(plain(body.version), { major: 3, minor: 2, patch: 1 });
  assert.deepEqual(plain(body.minRequiredVersion), { major: 3, minor: 1 });
});

test('artifact and bundle validation catches the documented 400 cases', () => {
  const { context } = load();
  const { errors } = context.buildArtifactBody({ ...values, target: 'IDRO_CONTROL', version: '1', fileSizeMB: '', releaseNotes: ' ', associated: {} });
  for (const pattern of [/Version must be/, /File size/, /Release notes/, /IDROCORE/, /IDROCOMM/]) assert.match(errors.join('\n'), pattern);
  assert.match(context.buildArtifactBody({ ...values, version: '1.10', minRequiredVersion: '1.10' }, firmware).errors.join(), /lower than/);
  assert.deepEqual(plain(context.buildArtifactBody({ ...values, version: '1.10', minRequiredVersion: '1.9' }, firmware).errors), []);
  const bundle = context.buildBundleBody({ name: ' B ', description: '', status: 'LATEST_BETA', releaseNotes: 'n', components: { CCU: 'c' } });
  assert.match(bundle.errors.join(), /CM version/);
  assert.equal(bundle.body.name, 'B');
  assert.equal(bundle.body.latestBeta, true);
  assert.equal(bundle.body.bacArtifactId, null);
});

test('API console lists active operations only and hides headers and sync-only fields', () => {
  const { context } = load();
  const spec = { paths: {
    '/version/{id}': { delete: { parameters: [{ in: 'path', name: 'id', required: true }, { in: 'header', name: 'api-key' }, { in: 'query', name: 'syncedByEmail' }] } },
    '/version/all': { get: { deprecated: true } },
    '/version/update': { patch: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/V' } } } } } }
  }, components: { schemas: { V: { type: 'object', properties: { major: { type: 'integer' }, note: { type: ['string', 'null'] }, syncedBy: { type: 'object' } } } } } };
  const ops = context.listActiveOperations(spec);
  assert.deepEqual(plain(ops.map(o => `${o.method} ${o.path}`)), ['DELETE /version/{id}', 'PATCH /version/update']);
  assert.deepEqual(plain(ops[0].params.map(p => p.name)), ['id']);
  assert.deepEqual(plain(context.sampleFromSchema(ops[1].bodySchema, spec)), { major: 0, note: null });
});

test('write mode is never persisted and staging stays out of the production environments', () => {
  assert.doesNotMatch(slice('  function savePreferences(', '  function applyBridgeTokensResult('), /staging\.writes/);
  assert.doesNotMatch(slice('  const ENV_CONFIGS', '  // Kept out of ENV_CONFIGS'), /staging|qa/);
});

test('dialogs stay usable after a successful send, and an unknown outcome blocks a blind resend', async () => {
  const elements = {};
  const element = () => ({ textContent: '', innerHTML: '', className: '', disabled: false, value: '', hidden: true, addEventListener() {}, querySelector: () => null,
    classList: { add() { this.owner.hidden = true; }, remove() { this.owner.hidden = false; }, toggle(_, on) { this.owner.hidden = on; } } });
  const get = id => {
    if (!elements[id]) { elements[id] = element(); elements[id].classList.owner = elements[id]; }
    return elements[id];
  };
  let outcome = async () => ({});
  const sent = [];
  const context = vm.createContext({
    URLSearchParams, stagingEl: get, testEnv: () => ({ label: 'QA', defaultBaseUrl: 'https://qa.test' }), escapeHtml: String, showToast() {},
    renderStaging() {}, loadStaging: async () => {}, stagingRequest: async (...args) => { sent.push(args); return outcome(); }
  });
  vm.runInContext('let stagingFlow = null;' + slice('  function showStagingModalError(', '  function verifyUnchanged('), context);
  const flow = { title: 'x', build: () => ({ request: { method: 'DELETE', path: '/artifact/1' }, typed: 'CCU 1.0' }) };
  context.openStagingFlow(flow);
  assert.equal(get('btn-staging-next').disabled, true, 'typed confirmation is required');
  await context.sendStagingFlow();
  assert.equal(sent.length, 1);
  assert.equal(get('staging-modal').hidden, true);
  context.openStagingFlow(flow);
  assert.equal(get('btn-staging-cancel').disabled, false);
  outcome = async () => { throw Object.assign(new Error('lost'), { uncertain: true }); };
  await Promise.all([context.sendStagingFlow(), context.sendStagingFlow()]);
  assert.equal(sent.length, 2, 'a second click while sending is ignored');
  assert.equal(get('btn-staging-next').disabled, true);
  assert.equal(get('btn-staging-cancel').disabled, false);
  context.closeStagingFlow();
  assert.equal(get('staging-modal').hidden, true);
});

test('bridge fills the staging token only while staging is enabled', () => {
  for (const enabled of [true, false]) {
    const input = { value: '' };
    const context = vm.createContext({
      state: { staging: { envKey: 'qa', enabled }, envTokens: { prod: '', staging: '', qa: '' }, activeJwtInspectEnv: 'prod' },
      ENV_CONFIGS: [{ key: 'prod', label: 'Prod' }], normalizeToken: String, stagingEl: () => input, showToast() {},
      savePreferences() {}, renderPerEnvTokenInputs() {}, renderStagingTokenBadge() {}, refreshTokenViews() {}
    });
    vm.runInContext(slice('  const TEST_ENVS', '  const LS_EXTRACT_SNIPPET') +
      slice('  function applyBridgeTokensResult(', '  function updateBridgeStatusBadge('), context);
    context.applyBridgeTokensResult({ byEnv: { staging: { token: 's' }, qa: { token: 'q' }, prod: { token: 'p' } } });
    assert.equal(context.state.envTokens.staging, enabled ? 's' : '');
    assert.equal(context.state.envTokens.qa, enabled ? 'q' : '');
    assert.equal(input.value, enabled ? 'q' : '', 'the input shows the selected environment');
    assert.equal(context.state.activeJwtInspectEnv, 'prod');
  }
});

test('QA requests use the QA host and token, and unknown saved environments fall back to staging', async () => {
  const { context, calls } = load({ envKey: 'qa' });
  let asked;
  context.getEffectiveToken = key => { asked = key; return 'jwt'; };
  await context.stagingRequest('DELETE', '/artifact/1');
  assert.equal(calls[0].url, 'https://version-management-api.qa.service.75f.io/artifact/1');
  assert.equal(asked, 'qa');
  assert.equal(context.state.staging.log[0].env, 'QA');
  const fallback = load({ envKey: 'prod' });
  await fallback.context.stagingRequest('DELETE', '/artifact/1');
  assert.match(fallback.calls[0].url, /\/\/version-management-api\.staging\./);
});

test('environment cannot change while a record is open or loading; switching turns writes off', () => {
  const run = (flow, actionsRunning) => {
    const staging = { envKey: 'staging', writes: true, actionsRunning, spec: {} };
    const context = vm.createContext({ state: { staging, envTokens: { qa: 'q' } }, stagingFlow: flow, stagingEl: () => ({}),
      clearStagingData() {}, savePreferences() {}, renderStaging() {}, reuseComparisonData() {}, restoreManagedData() {}, showToast() {} });
    context.testTokenKey = () => staging.envKey;
    vm.runInContext(slice('  const stagingBusy', '  function wireStaging('), context);
    context.switchTestEnv('qa');
    return staging;
  };
  assert.equal(run({}, 0).envKey, 'staging');
  assert.equal(run(null, 1).envKey, 'staging');
  const switched = run(null, 0);
  assert.equal(switched.envKey, 'qa');
  assert.equal(switched.writes, false);
  assert.equal(switched.spec, null);
});

test('notes keep their stored format, and unedited notes are returned unchanged', () => {
  const { context } = load();
  const html = '<p class="x">a</p>\n<p>"b"</p>';
  const encoded = ' ' + JSON.stringify(html).replace(/</g, '\\u003c') + '\n';
  assert.deepEqual(plain(context.decodeNotes(encoded)), { html, encoded: true });
  assert.equal(context.encodeNotes(html, encoded, false), encoded);
  assert.equal(context.encodeNotes('<p>new</p>', encoded, false), '"<p>new</p>"');
  assert.equal(context.encodeNotes(html, html, true), html);
  assert.equal(context.encodeNotes('<p>"q"</p>', html, true), '<p>"q"</p>');
  assert.equal(context.encodeNotes('<p>n</p>', undefined, true), '"<p>n</p>"');
  assert.equal(context.encodeNotes('<p>n</p>', undefined, false), '<p>n</p>');
  assert.equal(context.encodeNotes(' ', encoded, true), '');
  assert.equal(context.decodeNotes('"<p a=\\"1\\">\nraw</p>"').html, '<p a="1">\nraw</p>', 'invalid JSON quoting still opens');
});

test('version lists sort newest first and block deprecated versions, except one already linked', () => {
  const context = vm.createContext({ compareVersions: (a, b) => a.localeCompare(b, undefined, { numeric: true }) });
  vm.runInContext(slice('  function versionChoices(', '  const VERSION_STATUS_LABELS'), context);
  const list = [{ id: 'a', versionString: '5.2.0', status: 'DEPRECATED' }, { id: 'b', versionString: '5.10.0', status: 'RECOMMENDED' }, { id: 'c', versionString: '5.1.0', status: 'DEPRECATED' }];
  const pick = current => plain(context.versionChoices(list, current)).map(x => [x.id, x.disabled]);
  assert.deepEqual(pick(undefined), [['b', false], ['a', true], ['c', true]]);
  assert.deepEqual(pick({ id: 'c', versionString: '5.1.0' }), [['b', false], ['a', true], ['c', false]]);
  assert.deepEqual(plain(context.versionChoices(list, { id: 'z', versionString: '4.0.0' }))[0], { id: 'z', version: '4.0.0', status: '', disabled: false });
});

test('associated targets follow the newest artifact, and the documented list when there is none', () => {
  const { context } = load();
  assert.deepEqual(plain(context.requiredAssociations('MYSTAT_SPLIT')), ['MYSENSE', 'CONNECT_MODULE']);
  const parts = list => list.map(target => ({ target, id: target }));
  context.state.results = { staging: { MYSTAT_SPLIT: { artifacts: [
    { associatedArtifacts: parts(['MYSENSE', 'CONNECT_MODULE']), lastUpdatedBy: { timestamp: '2025-01-01T00:00:00Z' } },
    { associatedArtifacts: parts(['MYSENSE_SPLIT', 'CONNECT_MODULE']), lastUpdatedBy: { timestamp: '2026-01-01T00:00:00Z' } }
  ] }, CM: { artifacts: [{ associatedArtifacts: parts(['X']) }] } } };
  assert.deepEqual(plain(context.requiredAssociations('MYSTAT_SPLIT')), ['MYSENSE_SPLIT', 'CONNECT_MODULE']);
  assert.deepEqual(plain(context.requiredAssociations('CM')), [], 'optional links stay optional');
});

test('All Artifacts groups list a target with its parts and each part on its own', () => {
  const context = vm.createContext({ ENV_CONFIGS: [{ key: 'prod', label: '75F Prod' }, { key: 'carrier', label: 'Carrier' }],
    REQUIRED_ASSOCIATIONS: { IDRO_CONTROL: ['IDROCORE', 'IDROCOMM'], MYSTAT_SPLIT: ['MYSENSE'] } });
  vm.runInContext(slice('  function targetFamilies(', '  let artifactGroupKeys') + slice('  function groupByTarget(', '  // Target -> rows matching'), context);
  const a = (envKey, target, versionString, parts = [], status = 'AVAILABLE') => ({ envKey, target, versionString, status, associatedArtifacts: parts.map(t => ({ target: t })) });
  const rows = [a('prod', 'CONNECT_MODULE', '6.1'), a('prod', 'MYSTAT_SPLIT', '1.2', ['MYSENSE_SPLIT', 'CONNECT_MODULE'], 'RECOMMENDED'), a('prod', 'CM', '1.0'),
    a('carrier', 'HYPERSTAT_SPLIT', '2.0', ['HYPERLITE', 'CONNECT_MODULE'], 'RECOMMENDED'), a('carrier', 'HYPERLITE', '3.0'), a('carrier', 'CONNECT_MODULE', '6.0'), a('prod', 'MYSENSE_SPLIT', '1.2')];
  const families = context.targetFamilies(rows);
  assert.deepEqual(plain([...families]), [['HYPERSTAT_SPLIT', ['CONNECT_MODULE', 'HYPERLITE']], ['MYSTAT_SPLIT', ['CONNECT_MODULE', 'MYSENSE_SPLIT']]]);
  const idro = ['IDRO_CONTROL', 'IDROCORE', 'IDROCOMM'];
  assert.deepEqual(plain([...context.targetFamilies([a('prod', 'IDRO_CONTROL', '1.0', ['IDROCORE', 'IDROCOMM'])])]), [['IDRO_CONTROL', ['IDROCOMM', 'IDROCORE']]]);
  assert.deepEqual(plain([...context.targetFamilies(idro.map(t => a('prod', t, '1.0')))]), [['IDRO_CONTROL', ['IDROCOMM', 'IDROCORE']]], 'also when no version lists its parts');
  assert.equal(context.targetFamilies([a('prod', 'IDROCORE', '1.0')]).size, 0);
  const names = nodes => plain(nodes.map(n => (n.children.length ? [n.name, n.children.map(c => c.name)] : n.name)));
  assert.deepEqual(names(context.artifactGroupTree(rows, { env: false, target: true }, families)), [
    ['HYPERSTAT_SPLIT', ['HYPERSTAT_SPLIT', 'CONNECT_MODULE', 'HYPERLITE']], ['MYSTAT_SPLIT', ['MYSTAT_SPLIT', 'CONNECT_MODULE', 'MYSENSE_SPLIT']],
    'CM', 'CONNECT_MODULE', 'HYPERLITE', 'MYSENSE_SPLIT']);
  const byEnv = context.artifactGroupTree(rows, { env: true, target: true }, families);
  assert.deepEqual(names(byEnv[1].children), [['HYPERSTAT_SPLIT', ['HYPERSTAT_SPLIT', 'CONNECT_MODULE', 'HYPERLITE']], 'CONNECT_MODULE', 'HYPERLITE']);
  assert.deepEqual(names(context.artifactGroupTree(rows, { env: true, target: false }, families)), ['75F Prod', 'Carrier']);
  const keys = n => [n.key, ...n.children.flatMap(keys)], all = byEnv.flatMap(keys);
  assert.equal(new Set(all).size, all.length, 'every group opens on its own');
  const colors = context.targetColors(families);
  assert.equal(new Set(colors.values()).size, 5);
  assert.equal(colors.has('CM'), false);
  const rec = (envKey, v) => a(envKey, 'X', v, [], 'RECOMMENDED');
  assert.equal(context.recommendedSummary([rec('prod', '1.2'), rec('carrier', '1.2')]), 'Recommended v1.2');
  assert.equal(context.recommendedSummary([rec('prod', '1.2'), rec('carrier', '1.1')]), 'Recommended 75F Prod v1.2, Carrier v1.1');
  assert.equal(context.recommendedSummary([rec('prod', '1.2'), a('carrier', 'X', '1.1')]), 'Recommended 75F Prod v1.2');
});

test('release notes keep readable colors and drop the rest', () => {
  const context = vm.createContext({});
  vm.runInContext(slice('  function readableNoteColors(', '  function sanitizeReleaseNotesHtml('), context);
  const pick = (c, b) => plain(Object.values(context.readableNoteColors(c, b)));
  assert.deepEqual(pick('rgb(208, 2, 27)', 'rgb(255, 241, 118)'), ['rgb(208, 2, 27)', 'rgb(255, 241, 118)']);
  assert.deepEqual(pick('red', ''), ['red', '']);
  assert.deepEqual(pick('white', ''), ['', '']);
  assert.deepEqual(pick('rgb(255, 255, 255)', 'rgb(20, 20, 20)'), ['rgb(255, 255, 255)', 'rgb(20, 20, 20)']);
  assert.deepEqual(pick('', 'rgb(20, 20, 20)'), ['', '']);
  assert.deepEqual(pick('rgb(30, 30, 30)', 'rgb(20, 20, 20)'), ['', '']);
  assert.deepEqual(pick('inherit', 'transparent'), ['', '']);
});

test('the notes toolbar only makes web or mail links and sensible tables', () => {
  const context = vm.createContext({});
  vm.runInContext(slice('  function notesLinkUrl(', '  // Returns the cell to put the cursor in'), context);
  const link = context.notesLinkUrl;
  assert.equal(link(' https://75f.io/a '), 'https://75f.io/a');
  assert.equal(link('75f.io/a'), 'https://75f.io/a');
  assert.equal(link('localhost:8000/a'), 'https://localhost:8000/a');
  assert.equal(link('mailto:a@example.com'), 'mailto:a@example.com');
  for (const bad of ['', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'java\nscript:x', 'a b']) assert.equal(link(bad), '', bad);
  const count = (rows, columns, tag) => context.notesTableHtml(rows, columns).split(`<${tag}>`).length - 1;
  assert.deepEqual([count(3, 2, 'tr'), count(3, 2, 'th'), count(3, 2, 'td')], [3, 2, 4]);
  assert.deepEqual([count('', -4, 'tr'), count(999, 999, 'tr'), count(1, 999, 'th')], [1, 50, 12]);
});

test('the notes editor frame can never run scripts', () => {
  assert.match(html, /<iframe title="Release notes editor" sandbox="allow-same-origin"><\/iframe>/);
});

test('loading reports progress per finished request, counts bytes, and clears when done', async () => {
  const els = {};
  const pending = [];
  const context = vm.createContext({
    TextDecoder, Date, Math, clearInterval, setInterval,
    state: { staging: {}, results: {}, bundleResults: {} },
    testEnv: () => ({ key: 'staging', label: 'Staging' }), renderStaging() {},
    stagingEl: id => (els[id] ||= { style: {}, classList: { toggle(_, on) { els[id].hidden = on; } }, setAttribute(k, v) { this[k] = v; } }),
    stagingRequest: (m, path, opts) => new Promise((resolve, reject) => pending.push({ resolve, reject, opts }))
  });
  vm.runInContext('let stagingLoadId = 0;' + slice('  async function readTextWithProgress(', '  function parseVersionInput(') +
    slice('  function renderStagingProgress(', '  function applyStagingWriteState(') +
    slice('  async function loadStaging(', '  async function fetchFreshStagingRecord('), context);
  const load = context.loadStaging();
  assert.equal(pending.length, 3);
  pending[0].opts.onBytes(1048576);
  pending[0].resolve([{ target: 'CCU' }]);
  await new Promise(setImmediate);
  assert.equal(els['btn-staging-load'].textContent, 'Loading 33%');
  assert.equal(els['staging-progress-fill'].style.width, '33%');
  assert.match(els['staging-progress-stats'].textContent, /^33% • 1 of 3 requests • 1\.0 MB received/);
  pending[1].reject(new Error('HTTP 500'));
  await new Promise(setImmediate);
  assert.match(els['staging-progress-steps'].textContent, /Android artifacts ✓.*Firmware artifacts ✗.*Bundles…/);
  pending[2].resolve([]);
  await load;
  context.renderStagingProgress();
  assert.equal(context.state.staging.progress, null);
  assert.equal(els['staging-progress'].hidden, true);
  assert.equal(els['btn-staging-load'].textContent, 'Load Staging Data');
  assert.match(context.state.staging.error, /Firmware artifacts: HTTP 500/);

  // Multi-byte characters split across chunks must survive.
  const bytes = Buffer.from('["é✓"]');
  let received = 0;
  const stream = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
  assert.equal(await context.readTextWithProgress(stream, n => { received += n; }), '["é✓"]');
  assert.equal(received, bytes.length);
});

function bulk(artifacts, request, bundles = []) {
  const sent = [];
  const context = vm.createContext({ stagingArtifacts: () => artifacts, stagingBundles: () => bundles,
    BUNDLE_COMPONENTS: [{ dto: 'ccuArtifact' }, { dto: 'cmArtifact' }],
    stagingRequest: async (method, path, opts) => {
      if (method === 'DELETE') sent.push(path);
      return request ? request(method, path, opts, sent) : (method === 'GET' ? artifacts.map(a => ({ ...a })) : null);
    } });
  vm.runInContext(slice('  const artifactUsers', '  function openStagingBulkDelete('), context);
  const run = (records, shouldStop = () => false) =>
    context.deleteStagingRecords(records.map(record => ({ kind: 'artifact', record })), { shouldStop, onUpdate() {} }).then(r => Array.from(r, x => x.state));
  return { context, sent, run };
}
const art = (id, links = [], timestamp = 't') => ({ id, target: id, associatedArtifacts: links.map(l => ({ id: l })), lastUpdatedBy: { timestamp } });

test('bulk delete removes linking artifacts first and survives circular links', () => {
  const items = [art('CORE'), art('COMM'), art('IDRO', ['CORE', 'COMM']), art('A', ['B']), art('B', ['A'])];
  const order = Array.from(bulk(items).context.orderForDelete(items), r => r.id);
  assert.equal(order.length, 5);
  assert.ok(order.indexOf('IDRO') < order.indexOf('CORE') && order.indexOf('IDRO') < order.indexOf('COMM'));
});

test('bulk delete continues past a rejected record and skips changed or missing ones', async () => {
  const items = [art('1'), art('2'), art('3'), art('4')];
  const { sent, run } = bulk(items, (method, path) => {
    if (method === 'GET') return [art('1'), art('2', [], 'newer'), art('4')];
    if (path === '/artifact/1') throw Object.assign(new Error('HTTP 400'), { status: 400 });
    return null;
  });
  assert.deepEqual(await run(items), ['failed', 'failed', 'failed', 'deleted']);
  assert.deepEqual(sent, ['/artifact/1', '/artifact/4']);
});

test('bulk delete stops on request, lost connection, 401 and 403', async () => {
  const items = [art('1'), art('2'), art('3')];
  for (const [error, state] of [[{ uncertain: true, connectionLost: true }, 'unknown'], [{ status: 401 }, 'failed'], [{ status: 403 }, 'failed']]) {
    const { sent, run } = bulk(items, method => {
      if (method === 'GET') return items;
      throw Object.assign(new Error('x'), error);
    });
    assert.deepEqual(await run(items), [state, 'not attempted', 'not attempted']);
    assert.equal(sent.length, 1);
  }
  const stopped = bulk(items);
  assert.deepEqual(await stopped.run(items, () => stopped.sent.length === 2), ['deleted', 'deleted', 'not attempted']);
});

test('Used By lists every bundle and artifact that links to an artifact', () => {
  const context = vm.createContext({ state: {
    bundleResults: { staging: { ok: true, bundles: [
      { id: 'b1', name: 'One', ccuArtifact: { id: 'ccu' }, cmArtifact: { id: 'cm' } }, { id: 'b2', name: 'Two', ccuArtifact: { id: 'ccu' }, homeArtifact: null }] }, prod: null },
    results: { staging: { IDRO: { artifacts: [{ id: 'idro', target: 'IDRO', versionString: '1.0', associatedArtifacts: [{ id: 'cm' }] }] }, CCU: { artifacts: [{ id: 'ccu' }] } } }
  } });
  vm.runInContext(slice('  const BUNDLE_COMPONENTS', '  // The only function that talks to') +
    slice('  function artifactUsageIndex(', '  function openArtifactModal('), context);
  const names = (env, id) => Array.from(context.artifactUsageIndex(env).get(id) || [], u => u.name);
  assert.deepEqual(names('staging', 'ccu'), ['One', 'Two']);
  assert.deepEqual(names('staging', 'cm'), ['One', 'IDRO v1.0']);
  assert.deepEqual(names('staging', 'idro'), []);
  assert.deepEqual(names('prod', 'ccu'), []);
});

test('bundles using the selected artifacts are only included on request, and are deleted first', async () => {
  const bundle = (id, ccu, cm) => ({ id, name: id, ccuArtifact: { id: ccu }, cmArtifact: cm && { id: cm }, lastUpdatedBy: { timestamp: 't' } });
  const items = [art('1'), art('2'), art('other')];
  const bundles = [bundle('b1', '1', '2'), bundle('b2', '1', 'other'), bundle('unrelated', 'other')];
  const { context, sent } = bulk(items, (method, path) => {
    if (method === 'DELETE') return null;
    return path.startsWith('/bundle/') ? bundles.find(b => path.endsWith(b.id)) : items;
  }, bundles);
  const ids = list => Array.from(list, x => `${x.kind}/${x.record.id}`);
  const picked = items.slice(0, 2);
  assert.deepEqual(ids(context.bulkDeleteItems('artifact', picked, false)), ['artifact/1', 'artifact/2']);
  const all = context.bulkDeleteItems('artifact', picked, true);
  assert.deepEqual(ids(all), ['bundle/b1', 'bundle/b2', 'artifact/1', 'artifact/2']);
  await context.deleteStagingRecords(all, { shouldStop: () => false, onUpdate() {} });
  assert.deepEqual(sent, ['/bundle/b1', '/bundle/b2', '/artifact/1', '/artifact/2']);
});

test('a finished bulk delete closes from its enabled Done button and never runs again', async () => {
  const els = {};
  const element = () => { const cls = new Set(); return { style: {}, disabled: false, focus() {}, addEventListener() {}, querySelector: () => null, parentElement: { classList: { add() {} } },
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c) } }; };
  const get = id => (els[id] ||= element());
  let runs = 0;
  const context = vm.createContext({ URLSearchParams, stagingEl: get, document: { querySelector: () => ({ scrollIntoView() {} }) }, escapeHtml: String, showToast() {}, renderStaging() {},
    testEnv: () => ({ label: 'Staging', defaultBaseUrl: '' }), loadStaging: async () => {}, state: { staging: { selected: new Set(['1']) } },
    deleteStagingRecords: async (items, { onUpdate }) => { runs++; const r = items.map(() => ({ state: 'deleted' })); onUpdate(r); return r; } });
  vm.runInContext('let stagingFlow = null;' + slice('  function showStagingModalError(', '  function verifyUnchanged(') +
    slice('  async function runStagingBulkDelete(', '  function openStagingSync('), context);
  const flow = { title: '', build: () => ({ request: { method: 'DELETE', path: '/x' }, typed: 'DELETE 1', run: f => context.runStagingBulkDelete(f, [{ kind: 'artifact', record: { id: '1' } }]) }) };
  context.openStagingFlow(flow);
  await context.sendStagingFlow();
  assert.equal(get('btn-staging-next').textContent, 'Done');
  assert.equal(get('btn-staging-next').disabled, false);
  assert.equal(get('btn-staging-cancel').classList.contains('collapsed'), true);
  await context.sendStagingFlow();
  assert.equal(runs, 1);
  assert.equal(get('staging-modal').classList.contains('collapsed'), true);
  context.openStagingFlow(flow);
  assert.equal(get('btn-staging-cancel').classList.contains('collapsed'), false, 'Cancel is back for the next dialog');
  assert.equal(get('btn-staging-next').disabled, true);
});

test('grouping orders targets by name and keeps the newest-first row order', () => {
  const context = vm.createContext({});
  vm.runInContext(slice('  function groupByTarget(', '  // Target -> rows matching'), context);
  const rows = [['CM', 3], ['BAC', 2], ['CM', 1], ['CCU', 0]].map(([target, n]) => ({ target, n }));
  assert.deepEqual(JSON.parse(JSON.stringify([...context.groupByTarget(rows)].map(([t, list]) => [t, list.map(x => x.n)]))),
    [['BAC', [2]], ['CCU', [0]], ['CM', [3, 1]]]);
});

test('production needs its own switch, uses the matching fixed host and shares the page token', async () => {
  for (const [key, host] of [['prod', 'prod'], ['carrier', 'carrier'], ['airoverse', 'airoverse']]) {
    const off = load({ envKey: `${key}-live` });
    await assert.rejects(off.context.stagingRequest('DELETE', '/artifact/1'), /Production is turned off/);
    assert.equal(off.calls.length, 0);
    const readOnly = load({ envKey: `${key}-live`, liveEnabled: true, writes: false });
    await assert.rejects(readOnly.context.stagingRequest('DELETE', '/artifact/1'), /Write operations are turned off/);
    const on = load({ envKey: `${key}-live`, liveEnabled: true });
    let asked;
    on.context.getEffectiveToken = k => { asked = k; return 'jwt'; };
    await on.context.stagingRequest('DELETE', '/artifact/1');
    assert.equal(on.calls[0].url, `https://version-management-api.${host}.service.75f.io/artifact/1`);
    assert.equal(asked, key);
  }
});

test('production requests leave out the sync fields that only staging and QA accept', () => {
  const artifact = { target: 'CM', version: '1.2', minRequiredVersion: '', fileSizeMB: '5', releaseNotes: 'n', status: 'AVAILABLE' };
  const bundle = { name: 'b', description: 'd', releaseNotes: 'n', status: 'AVAILABLE', components: { CCU: '1', CM: '2' } };
  for (const [envKey, expected] of [['staging', true], ['prod-live', false]]) {
    const { context } = load({ envKey });
    for (const { body, errors } of [context.buildArtifactBody(artifact, null), context.buildBundleBody(bundle, null)]) {
      assert.equal(errors.length, 0);
      assert.equal('syncToCarrier' in body, expected);
      assert.equal('syncToAiroverse' in body, expected);
    }
  }
});

test('every production write is confirmed with the environment name, and production is never restored on load', () => {
  const els = {};
  const get = id => (els[id] ||= { focus() {}, addEventListener() {}, querySelector: () => null, classList: { add() {}, remove() {}, toggle() {} } });
  let live = true;
  const context = vm.createContext({ URLSearchParams, stagingEl: get, escapeHtml: String, renderStaging() {}, showToast() {},
    testEnv: () => ({ label: live ? 'Carrier' : 'QA', live, defaultBaseUrl: '' }) });
  vm.runInContext('let stagingFlow = null;' + slice('  function showStagingModalError(', '  function verifyUnchanged(') + ';globalThis.plan = () => stagingFlow.plan;', context);
  const open = typed => { context.openStagingFlow({ title: 'x', build: () => ({ request: { method: 'PUT', path: '/x', body: {} }, typed }) }); return context.plan(); };
  assert.equal(open('').typed, 'Carrier');
  assert.equal(open('DELETE 7').typed, 'Carrier DELETE 7');
  assert.match(open('').warnings[0], /live Carrier data/);
  assert.equal(get('btn-staging-next').disabled, true);
  live = false;
  assert.equal(open('').typed, '');
  assert.match(html, /state\.staging\.envKey = testEnv\(\)\.live \? TEST_ENVS\[0\]\.key : testEnv\(\)\.key;/);
  assert.doesNotMatch(slice('  function savePreferences(', '  function applyBridgeTokensResult('), /liveEnabled/);
});

test('turning production or management off leaves production completely, unless an action is running', () => {
  const run = (action, busy) => {
    const staging = { envKey: 'prod-live', enabled: true, liveEnabled: true, writes: true, actionsRunning: busy ? 1 : 0 };
    const box = {};
    const context = vm.createContext({ state: { staging, envTokens: {} }, stagingFlow: null, stagingEl: () => ({}),
      TEST_ENVS: [{ key: 'staging' }], testEnv: () => ({ key: staging.envKey, live: staging.envKey.endsWith('-live') }), testTokenKey: () => 'x',
      clearStagingData() {}, savePreferences() {}, showToast() {}, reuseComparisonData() {}, restoreManagedData() {}, renderStaging() { box.live = staging.liveEnabled; box.enabled = staging.enabled; } });
    vm.runInContext(slice('  const stagingBusy', '  function wireStaging('), context);
    context[action](false);
    assert.deepEqual(box, { live: staging.liveEnabled, enabled: staging.enabled }, 'the checkboxes show the real state');
    return [staging.envKey, staging.enabled, staging.liveEnabled, staging.writes];
  };
  assert.deepEqual(run('setLiveEnabled', false), ['staging', true, false, false]);
  assert.deepEqual(run('setManagementEnabled', false), ['staging', false, false, false]);
  assert.deepEqual(run('setLiveEnabled', true), ['prod-live', true, true, true]);
  assert.deepEqual(run('setManagementEnabled', true), ['prod-live', true, true, true]);
});

// Real fetch, load and sharing code for Carrier, with only rendering and the network replaced.
function sharing({ region = '', base, fetching = false, respond } = {}) {
  const urls = [];
  const els = { 'input-region-id': { value: region }, 'select-app-header': { value: 'INTERNAL' } };
  const db = { artifacts: [{ id: '1', target: 'CCU', type: 'ANDROID', status: 'RECOMMENDED' }, { id: '2', target: 'CM', type: 'FIRMWARE', status: 'AVAILABLE' }], bundles: [{ id: 'b', name: 'B1', status: 'RECOMMENDED' }] };
  const host = 'https://version-management-api.carrier.service.75f.io';
  const state = {
    targets: ['BAC', 'CCU', 'CM'], fullTargets: new Set(['carrier']), pendingShares: [], fetching,
    envEnabled: { carrier: true }, envBaseUrls: { carrier: base || host }, envStatus: { carrier: { phase: 'idle' } },
    results: { carrier: {} }, bundleResults: { carrier: null },
    staging: { envKey: 'carrier-live', enabled: true, liveEnabled: true, writes: true, log: [], view: 'artifacts', dataNote: '' }
  };
  const context = vm.createContext({ URLSearchParams, Date, Math, performance, setInterval, clearInterval, state,
    getEffectiveToken: () => 'jwt', document: { getElementById: id => (els[id] ||= {}) },
    renderStaging() {}, renderStagingInPlace() {}, renderStagingProgress() {}, renderEnvCards() {}, renderAllDataViews() {}, updateTargetSelectors() {}, stagingBusy: () => false,
    fetch: async (url, init) => {
      urls.push(`${init.method} ${url}`);
      const custom = respond?.(url, init);
      if (custom) return custom;
      const q = new URL(url).searchParams;
      const data = url.includes('/bundle') ? db.bundles : db.artifacts.filter(a => (!q.get('type') || a.type === q.get('type')) && (!q.get('target') || a.target === q.get('target')));
      return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) };
    } });
  vm.runInContext(slice('  const ENV_CONFIGS', '  const LS_EXTRACT_SNIPPET') + slice('  function comparisonSource(', '  async function runPool(') +
    slice('  const savedData', '  async function startFetch(') + slice('  function createEmptyEnvStatus(', '  // =====') +
    slice('  const ANDROID_TARGETS', '  // Staging: UI') + 'let stagingLoadId = 0;' + slice('  function groupByTarget(', '  // Target -> rows') +
    slice('  const lastShared', '  async function fetchFreshStagingRecord('), context);
  const compare = async (targets = state.targets) => {
    for (const t of targets) state.results.carrier[t] = await context.fetchSingleTarget('carrier', t);
    await context.fetchBundlesForEnv('carrier');
  };
  const shown = () => Object.values(state.results.carrier).flatMap(r => Array.from(r.artifacts, a => a.id)).sort().join();
  return { context, state, urls, db, compare, shown, els };
}

test('a production load also fills the comparison tabs, without extra requests', async () => {
  const s = sharing();
  s.db.artifacts.push({ id: '3', target: 'NEW_TARGET', type: 'FIRMWARE', status: 'AVAILABLE' });
  await s.context.loadStaging();
  assert.equal(s.urls.length, 3);
  assert.equal(s.shown(), '1,2,3');
  assert.equal(s.state.results.carrier.BAC.ok, true, 'a target without artifacts counts as fetched');
  assert.ok(s.state.targets.includes('NEW_TARGET'));
  assert.equal(s.state.bundleResults.carrier.bundles.length, 1);
  const { phase, totalArtifacts, recommendedCount, bundleCount, recommendedBundleName } = s.state.envStatus.carrier;
  assert.deepEqual([phase, totalArtifacts, recommendedCount, bundleCount, recommendedBundleName], ['done', 3, 1, 1, 'B1']);
  assert.match(s.state.staging.dataNote, /Comparison tabs updated too/);
  assert.equal(s.context.reuseComparisonData(), true, 'returning to this environment needs no request');
});

test('a write expires the shared data, and the reload after it updates the comparison tabs', async () => {
  const s = sharing();
  await s.compare();
  assert.equal(s.context.reuseComparisonData(), true);
  await s.context.stagingRequest('DELETE', '/artifact/2');
  assert.equal(s.context.reuseComparisonData(), false);
  s.db.artifacts.pop();
  await s.context.loadStaging();
  assert.equal(s.shown(), '1');
  // The user moves to another environment before the reload finishes.
  s.db.artifacts.pop();
  const load = s.context.loadStaging();
  vm.runInContext('stagingLoadId++', s.context);
  await load;
  assert.equal(s.shown(), '');
});

test('Manage Versions reuses only a complete, unfiltered comparison fetch from the default host', async () => {
  const full = sharing();
  await full.compare();
  const before = full.urls.length;
  assert.equal(full.context.reuseComparisonData(), true);
  assert.equal(full.urls.length, before);
  assert.equal(full.state.staging.loaded, true);
  assert.equal(full.state.results['carrier-live'].CCU.artifacts[0].id, '1');

  const partial = sharing();
  await partial.compare(['CCU']);
  assert.equal(partial.context.reuseComparisonData(), false);
  const unknownTargets = sharing();
  await unknownTargets.compare();
  unknownTargets.state.fullTargets.clear();
  assert.equal(unknownTargets.context.reuseComparisonData(), false);
  for (const options of [{ region: '3' }, { base: 'https://other.invalid' }]) {
    const s = sharing(options);
    await s.compare();
    assert.equal(s.context.reuseComparisonData(), false);
    s.state.results.carrier = {};
    await s.context.loadStaging();
    assert.equal(s.shown(), '', 'filtered comparison data is not replaced');
    assert.match(s.state.staging.dataNote, /not updated/);
  }
  const off = sharing();
  await off.compare();
  off.state.staging.liveEnabled = false;
  assert.equal(off.context.reuseComparisonData(), false);
});

test('sharing waits for a running fetch, and a failed load leaves the comparison as it was', async () => {
  const busy = sharing({ fetching: true });
  await busy.context.loadStaging();
  assert.equal(busy.shown(), '');
  busy.state.fetching = false;
  busy.context.finishSharing();
  assert.equal(busy.shown(), '1,2');

  let fail = false;
  const s = sharing({ respond: url => fail && url.includes('/bundle') && { ok: false, status: 500, text: async () => '' } });
  await s.compare();
  fail = true;
  await s.context.loadStaging();
  assert.equal(s.shown(), '1,2');
  assert.equal(s.state.bundleResults.carrier.ok, true);
  assert.match(s.state.staging.dataNote, /not updated because loading failed/);
});

async function fetchAll(fail = () => null, targets = ['BAC', 'CCU', 'CM', 'ITM']) {
  const calls = [];
  const db = [['1', 'CCU', 'ANDROID', 'RECOMMENDED'], ['2', 'CM', 'FIRMWARE', 'AVAILABLE'], ['3', 'ITM', 'FIRMWARE', 'RECOMMENDED'], ['4', 'NEW', 'ANDROID', 'AVAILABLE']]
    .map(([id, target, type, status]) => ({ id, target, type, status }));
  const state = { targets, envStatus: { prod: {} }, results: {}, bundleResults: {}, envBaseUrls: { prod: 'https://x.invalid' }, staging: { log: [] } };
  const context = vm.createContext({ URLSearchParams, performance, Date, Math, state, ENV_CONFIGS: [{ key: 'prod' }],
    ANDROID_TARGETS: ['BAC', 'CCU', 'HOME', 'REMOTE'], getEffectiveToken: () => 'jwt', renderEnvCards() {}, updateTargetSelectors() {},
    document: { getElementById: id => ({ value: id === 'input-region-id' ? '7' : '6' }) },
    fetch: async url => {
      const q = new URL(url).searchParams;
      const call = url.includes('/bundle') ? 'bundle' : q.get('target') || q.get('type');
      calls.push(call);
      assert.equal(q.get('regionId'), '7');
      const bad = fail(call);
      if (bad instanceof Error) throw bad;
      if (bad?.body !== undefined) return { ok: true, status: 200, json: async () => bad.body };
      if (bad) return { ok: false, status: bad, statusText: '', text: async () => '' };
      return { ok: true, status: 200, json: async () => (call === 'bundle' ? [] : db.filter(a => [a.type, a.target].includes(call))) };
    } });
  vm.runInContext(slice('  function comparisonSource(', '  async function startFetch(') + slice('  function groupByTarget(', '  // Target -> rows'), context);
  const full = [...targets];
  await context.fetchEnvironment('prod', full, true);
  const ids = Object.fromEntries(Object.entries(state.results.prod).map(([k, r]) => [k, r.ok ? Array.from(r.artifacts, a => a.id).join() : r.status]));
  return { calls, state, ids, status: state.envStatus.prod, context };
}

test('Fetch All sends one request per artifact type plus bundles', async () => {
  const { calls, ids, status, state } = await fetchAll();
  assert.deepEqual(calls.sort(), ['ANDROID', 'FIRMWARE', 'bundle']);
  assert.deepEqual(ids, { BAC: '', CCU: '1', CM: '2', ITM: '3', NEW: '4' });
  assert.ok(state.targets.includes('NEW'), 'targets missing from the list are shown too');
  assert.deepEqual([status.phase, status.doneCount, status.totalCount, status.totalArtifacts, status.recommendedCount, status.notes.length], ['done', 3, 3, 4, 2, 0]);
});

test('a failed batch falls back to single requests for its own targets only', async () => {
  for (const failure of [500, 504, new Error('Failed to fetch'), { body: { message: 'odd' } }]) {
    const { calls, ids, status } = await fetchAll(call => call === 'FIRMWARE' && failure);
    assert.deepEqual(calls.sort(), ['ANDROID', 'CM', 'FIRMWARE', 'ITM', 'bundle']);
    assert.deepEqual(ids, { BAC: '', CCU: '1', CM: '2', ITM: '3', NEW: '4' });
    assert.deepEqual([status.phase, status.doneCount, status.totalCount, status.totalArtifacts, status.errorMsg], ['done', 5, 5, 4, '']);
    assert.match(status.notes.join(), /^FIRMWARE batch failed \(.+\): fetched its 2 targets one by one\.$/);
  }
  const one = await fetchAll(call => (call === 'FIRMWARE' || call === 'ITM') && 503);
  assert.deepEqual(one.ids, { BAC: '', CCU: '1', CM: '2', ITM: 503, NEW: '4' });
  assert.match(one.status.errorMsg, /^\[ITM\] HTTP 503/);
});

test('a rejected token is reported without single retries, and cancel stops the fallback', async () => {
  for (const code of [401, 403]) {
    const { calls, ids, status } = await fetchAll(() => code);
    assert.equal(calls.length, 3);
    assert.deepEqual(ids, { BAC: code, CCU: code, CM: code, ITM: code });
    assert.equal(status.phase, 'error');
  }
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  await assert.rejects(fetchAll(call => (call === 'bundle' ? null : abort)), { name: 'AbortError' });
});

test('a single-target fetch still sends one target request', async () => {
  const { context, calls, state } = await fetchAll();
  calls.length = 0;
  await context.fetchEnvironment('prod', ['CM'], false);
  assert.deepEqual(calls, ['CM']);
  assert.equal(state.results.prod.CCU.artifacts.length, 1, 'other targets stay');
});

// A page refresh: a new page that reads what the previous one saved.
function savedPages() {
  const disk = new Map();
  const store = { put: e => disk.set(e.key, structuredClone(e)), clear: () => disk.clear(), getAll: () => [...disk.values()].map(e => structuredClone(e)) };
  return { disk, open(options) {
    const page = sharing(options);
    page.context.testStore = async (mode, work) => work(store);
    vm.runInContext('useSavedStore = testStore', page.context);
    return page;
  } };
}

test('a page refresh shows the last fetched versions without any request, and Manage Versions reuses them', async () => {
  const { disk, open } = savedPages();
  const first = open();
  await first.compare();
  first.state.envStatus.carrier = { phase: 'done', totalArtifacts: 2, recommendedCount: 1 };
  first.context.saveComparison('carrier');
  assert.equal(disk.size, 1);
  assert.doesNotMatch(JSON.stringify([...disk]), /jwt|Bearer/, 'tokens are not saved');
  const next = open();
  next.state.targets = ['OTHER'];
  next.state.fullTargets.clear();
  await next.context.restoreSavedData();
  assert.equal(next.shown(), '1,2');
  assert.deepEqual([...next.state.targets], ['BAC', 'CCU', 'CM']);
  assert.equal(next.state.envStatus.carrier.totalArtifacts, 2);
  assert.match(next.els['global-fetch-status'].textContent, /^Showing saved data from /);
  assert.equal(next.context.reuseComparisonData(), true);
  assert.equal(next.state.staging.fromSaved, true, 'a delete reloads first');
  assert.deepEqual(next.urls, []);
});

test('saved data is kept when a fetch fails, and never mixed between settings', async () => {
  const { disk, open } = savedPages();
  const page = open();
  await page.compare();
  for (const phase of ['error', 'aborted', 'fetching']) {
    page.state.envStatus.carrier.phase = phase;
    page.context.saveComparison('carrier');
  }
  assert.equal(disk.size, 0);
  page.state.envStatus.carrier.phase = 'done';
  page.els['input-region-id'].value = '7';
  page.context.saveComparison('carrier');
  assert.equal(disk.size, 0, 'region-filtered data is not saved');
  page.els['input-region-id'].value = '';
  page.context.saveComparison('carrier');
  const other = open({ base: 'https://custom.example' });
  await other.context.restoreSavedData();
  assert.equal(other.shown(), '', 'another endpoint does not show it');
  const unticked = open();
  unticked.state.envEnabled.carrier = false;
  await unticked.context.restoreSavedData();
  assert.equal(unticked.shown(), '');
});

test('a production load in Manage Versions replaces the saved copy, and staging data is saved too', async () => {
  const { disk, open } = savedPages();
  const page = open();
  await page.context.loadStaging();
  assert.equal(disk.size, 1);
  page.db.artifacts[0].status = 'AVAILABLE';
  await page.context.loadStaging();
  assert.equal([...disk.values()][0].results.CCU.artifacts[0].status, 'AVAILABLE');
  const staging = open();
  staging.state.staging.envKey = 'staging';
  staging.state.envBaseUrls.staging = '';
  await staging.context.loadStaging();
  assert.ok(disk.has('managed|staging'));
  const next = open();
  next.state.staging.envKey = 'staging';
  await next.context.restoreSavedData();
  assert.deepEqual([next.state.staging.loaded, next.state.staging.fromSaved, next.urls.length], [true, true, 0]);
  assert.match(next.state.staging.dataNote, /^Showing saved Staging data from /);
});

test('deleting reloads saved data first', async () => {
  const log = [];
  const context = vm.createContext({ state: { staging: { fromSaved: true, loaded: true, expandedGroups: new Set() } }, testEnv: () => ({ label: 'QA' }),
    loadStaging: async () => { log.push('load'); context.state.staging.fromSaved = false; }, stagingArtifacts: () => [{ id: '1' }], stagingBundles: () => [],
    fetchFreshStagingRecord: async (kind, r) => r, openStagingDelete: () => log.push('delete'), openStagingBulkDelete: () => log.push('bulk'), openArtifactForm: () => log.push('edit') });
  vm.runInContext(slice('  async function runStagingAction(', '  function clearStagingData('), context);
  await context.runStagingAction('delete-artifact', '1');
  await context.runStagingAction('bulk-delete');
  context.state.staging.fromSaved = true;
  await context.runStagingAction('edit-artifact', '1');
  assert.deepEqual(log, ['load', 'delete', 'bulk', 'edit']);
});

// The real edit-from-comparison code, with rendering, loading and the form replaced.
function comparisonEdit({ token = 'jwt', reuse = true, staging = {} } = {}) {
  const log = [];
  const els = {};
  const el = id => (els[id] ||= { value: '', classList: { toggle() {} }, scrollIntoView() {}, focus() { log.push('focus ' + id); }, querySelector: () => null });
  const state = { activeTab: 'artifacts', envTokens: {}, staging: { envKey: 'staging', enabled: false, liveEnabled: false, writes: false, loaded: false, actionsRunning: 0,
    selected: new Set(), expandedGroups: new Set(), origin: null, ...staging } };
  const context = vm.createContext({ state, stagingEl: el, stagingFlow: null, modalReturnAction: null, Event: class {}, escapeHtml: String,
    window: { scrollY: 420, scrollTo: (x, y) => log.push(`scroll ${y}`) }, document: { querySelector: () => null, querySelectorAll: () => [], getElementById: el },
    closeModal() {}, openArtifactModal: (...a) => log.push(['artifact popup', ...a]), openBundleModal: (...a) => log.push(['bundle popup', ...a]), showToast: m => log.push(m), savePreferences() {}, clearStagingData() { state.staging.loaded = false; }, applyStagingWriteState() {},
    getEffectiveToken: () => token, reuseComparisonData: () => (state.staging.loaded = reuse), restoreManagedData: () => false, loadStaging: async () => { log.push('load'); state.staging.loaded = true; },
    stagingArtifacts: () => [{ id: 'a1' }], stagingBundles: () => [{ id: 'b1' }],
    renderStaging() {}, renderStagingTokenBadge() {}, runStagingAction: async (action, id) => { log.push(`${action} ${id} writes=${state.staging.writes} env=${state.staging.envKey}`); } });
  vm.runInContext(slice('  const ENV_CONFIGS', '  const LS_EXTRACT_SNIPPET') + slice('  function switchTab(', '  function renderKpis(') + slice('  const stagingBusy', '  function wireStaging('), context);
  return { context, state, log, els };
}

test('an edit icon opens that record in production with writes on, and Back restores the previous state', async () => {
  const { context, state, log, els } = comparisonEdit();
  await context.manageFromComparison({ verb: 'edit', kind: 'artifact', envKey: 'carrier', id: 'a1', target: 'CCU', name: 'CCU v1' });
  assert.deepEqual(log, ['edit-artifact a1 writes=true env=carrier-live'], 'already fetched data is reused');
  assert.deepEqual([state.activeTab, state.staging.enabled, state.staging.liveEnabled, state.staging.view, els['staging-search'].value], ['staging', true, true, 'artifacts', 'a1']);
  context.returnToComparison();
  assert.deepEqual([state.activeTab, state.staging.writes, state.staging.origin, els['staging-search'].value], ['artifacts', false, null, '']);
  assert.equal(log.at(-1), 'scroll 420');
});

test('an edit started in a details popup returns to that popup, and an edit from a list does not open one', async () => {
  const back = () => {};
  for (const [kind, id, popup] of [['artifact', 'a1', ['artifact popup', 'prod', 'BAC', 'a1', back]], ['bundle', 'b1', ['bundle popup', 'prod', 'b1', back]]]) {
    const { context, state, log, els } = comparisonEdit();
    context.modalReturnAction = back;
    await context.manageFromComparison({ verb: 'edit', kind, envKey: 'prod', id, target: 'BAC', name: 'BAC v6.1.0', fromPopup: true });
    context.renderStagingOrigin();
    assert.match(els['staging-origin'].innerHTML, new RegExp(`← Back to ${kind} details`));
    context.returnToComparison();
    assert.deepEqual(log.at(-1), popup);
    assert.deepEqual([state.activeTab, state.staging.writes], ['artifacts', false]);
  }
  const { context, log } = comparisonEdit();
  await context.manageFromComparison({ verb: 'edit', kind: 'artifact', envKey: 'prod', id: 'a1', target: 'BAC', name: 'BAC v6.1.0' });
  context.returnToComparison();
  assert.ok(!log.some(Array.isArray));
});

test('an edit from the comparison loads missing data, asks for a missing token, and never opens a vanished record', async () => {
  const bundle = { verb: 'edit', kind: 'bundle', envKey: 'prod', id: 'b1', name: 'bundle B' };
  let run = comparisonEdit({ reuse: false });
  await run.context.manageFromComparison(bundle);
  assert.deepEqual(run.log, ['load', 'edit-bundle b1 writes=true env=prod-live']);
  run = comparisonEdit({ reuse: false, token: '' });
  await run.context.manageFromComparison(bundle);
  assert.match(run.log[0], /Add a 75F Prod token/);
  assert.equal(run.log[1], 'focus staging-token-input');
  run = comparisonEdit();
  await run.context.manageFromComparison({ ...bundle, id: 'gone' });
  assert.deepEqual(run.log, ['bundle B is no longer in 75F Prod.']);
  run = comparisonEdit();
  await run.context.manageFromComparison({ verb: 'create', kind: 'artifact', envKey: 'ALL' });
  assert.match(run.log[0], /Choose an environment/);
  assert.equal(run.state.staging.enabled, false, 'nothing is turned on without an environment');
});

test('leaving Manage Versions during an edit is refused while a change is open, and turns writes off otherwise', async () => {
  const { context, state, log } = comparisonEdit();
  await context.manageFromComparison({ verb: 'edit', kind: 'bundle', envKey: 'airoverse', id: 'b1', name: 'bundle B' });
  state.staging.actionsRunning = 1;
  context.switchTab('matrix');
  assert.equal(state.activeTab, 'staging');
  assert.match(log.at(-1), /Finish or cancel/);
  state.staging.actionsRunning = 0;
  context.switchTab('matrix');
  assert.deepEqual([state.activeTab, state.staging.writes, state.staging.origin], ['matrix', false, null]);
});
