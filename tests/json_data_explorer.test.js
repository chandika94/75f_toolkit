const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'tools', 'json_data_explorer.html'), 'utf8');

function loadCore() {
  const nodes = new Map();
  const createNode = () => ({
    value: '',
    disabled: false,
    addEventListener() {},
    classList: { toggle() {} },
    append() {},
    querySelector() { return createNode(); },
    replaceChildren() {},
    setAttribute() {},
    focus() {},
    setSelectionRange() {}
  });
  const document = {
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, createNode());
      return nodes.get(id);
    },
    createElement: createNode,
    addEventListener() {},
    head: { append() {} },
    documentElement: { dataset: {} }
  };
  const window = {};
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document,
    window,
    localStorage: { getItem() { return null; }, setItem() {} },
    Intl,
    JSON,
    Object,
    Array,
    String,
    Number,
    Map,
    Set,
    Blob: class {},
    URL: { createObjectURL() {}, revokeObjectURL() {} }
  });
  return window.JSONExplorerCore;
}

function loadUI(storage = new Map(), crypto = require('node:crypto').webcrypto) {
  class Element {
    constructor() {
      this.value = '';
      this.children = [];
      this.events = {};
      this.attributes = {};
      this.dataset = {};
      this.hidden = false;
      this.classes = new Set();
      this.classList = { toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name) };
      this.nodes = {};
    }
    addEventListener(name, callback) { this.events[name] = callback; }
    emit(name, event = {}) { return this.events[name]?.({ target: this, ...event }); }
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    querySelector(selector) { return this.nodes[selector] ||= new Element(); }
    querySelectorAll() { return []; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    contains(target) { return this === target || this.children.some(child => child.contains(target)); }
    focus() {}
    setSelectionRange() {}
  }
  const nodes = new Map();
  const document = {
    events: {},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, new Element());
      return nodes.get(id);
    },
    createElement() { return new Element(); },
    addEventListener(name, callback) { this.events[name] = callback; },
    emit(name, target) { this.events[name]?.({ target }); },
    head: new Element(),
    documentElement: { dataset: {} }
  };
  const window = {};
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document, window, localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, value); }
    },
    crypto, TextEncoder, Intl, JSON, Object, Array, String, Number, Map, Set, setTimeout
  });
  return { nodes, window, document };
}

function selectTimezone(nodes, name) {
  const search = nodes.get('timezone-search');
  search.value = name;
  search.emit('input');
  const choice = nodes.get('timezone-list').children.find(item => item.textContent.endsWith(` - ${name}`));
  assert.ok(choice, `Timezone not found: ${name}`);
  choice.emit('click');
}

function mockExcel(onSheet) {
  const encodeCell = ({ c }) => {
    let result = '';
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      result = String.fromCharCode(65 + (n - 1) % 26) + result;
    }
    return `${result}1`;
  };
  return {
    utils: {
      encode_cell: encodeCell,
      aoa_to_sheet(rows) {
        const sheet = {};
        rows[0].forEach((value, c) => { sheet[encodeCell({ c })] = { v: value }; });
        onSheet(rows, sheet);
        return sheet;
      },
      book_new() { return {}; },
      book_append_sheet() {}
    },
    writeFile() {}
  };
}

test('record detection selects root arrays and common nested record arrays', () => {
  const { findRecordArray } = loadCore();
  const rows = [{ id: 1 }, { id: 2 }];
  const rootArray = findRecordArray(rows);
  assert.equal(rootArray.records, rows);
  assert.equal(rootArray.path, '$');
  const dataArray = findRecordArray({ total: 2, data: rows });
  assert.equal(dataArray.records, rows);
  assert.equal(dataArray.path, '$.data');
  const resultsArray = findRecordArray({ results: rows });
  assert.equal(resultsArray.records, rows);
  assert.equal(resultsArray.path, '$.results');
  const objectRecord = findRecordArray({ value: 1, other: 2 });
  assert.equal(objectRecord.path, '$');
  assert.equal(objectRecord.records[0].value, 1);
  assert.equal(objectRecord.records[0].other, 2);
  assert.equal(findRecordArray({ 'data.items': [1] }).path, '$["data.items"]');
});

test('records panel is revealed only after a successful load and hidden on clear', () => {
  assert.match(html, /<section class="panel table-controls" id="records-panel"[^>]* hidden>/);
  const { nodes } = loadUI();
  const panel = nodes.get('records-panel');
  panel.hidden = true;
  nodes.get('json-input').value = '{bad';
  nodes.get('load-paste').emit('click');
  assert.equal(panel.hidden, true);
  nodes.get('json-input').value = '[]';
  nodes.get('load-paste').emit('click');
  assert.equal(panel.hidden, false);
  assert.equal(nodes.get('data-table').querySelector('tbody').children[0].children[0].textContent, 'No records in this section.');
  nodes.get('json-input').value = '{bad';
  nodes.get('load-paste').emit('click');
  assert.equal(panel.hidden, false);
  nodes.get('clear').emit('click');
  assert.equal(panel.hidden, true);
});

test('all JSON root types and mixed nested values render, including null and special keys', () => {
  const { nodes } = loadUI();
  const table = nodes.get('data-table');
  const load = value => {
    nodes.get('json-input').value = JSON.stringify(value);
    nodes.get('load-paste').emit('click');
  };
  for (const [value, expected] of [['hello', 'hello'], [42, '42'], [true, 'true'], [false, 'false'], [null, 'null'], [{}, '{}']]) {
    load(value);
    assert.equal(table.querySelector('tbody').children[0].children[0].textContent, expected);
  }
  load([null, '', 0, false, {}, [], { '$': 'property', nested: [true, null, {}, []] }]);
  const headers = table.querySelector('thead').children[0].children.map(th => th.children[0].textContent.replace(' ↕', ''));
  assert.ok(headers.includes('$'));
  assert.ok(headers.includes('["$"]'));
  assert.ok(headers.includes('nested[1]'));
  assert.ok(headers.includes('nested[2]'));
  assert.ok(headers.includes('nested[3]'));
  const rows = table.querySelector('tbody').children;
  assert.equal(rows[0].children[headers.indexOf('$')].textContent, 'null');
  assert.equal(rows[1].children[headers.indexOf('$')].textContent, '');
  assert.equal(rows[4].children[headers.indexOf('$')].textContent, '{}');
  assert.equal(rows[5].children[headers.indexOf('$')].textContent, '[]');
  assert.equal(rows[6].children[headers.indexOf('["$"]')].textContent, 'property');
  assert.equal(rows[6].children[headers.indexOf('nested[1]')].textContent, 'null');
  nodes.get('global-search').value = 'null';
  nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^2 matching of 7/);
});

test('preferred and sole arrays retain their default table while exposing every root field', () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify({ data: [{ id: 1 }], title: 'metadata', siblings: [{ value: 2 }] });
  nodes.get('load-paste').emit('click');
  const select = nodes.get('section-select');
  assert.equal(select.value, 'section:0');
  assert.match(nodes.get('summary').textContent, /1 records.*\$\.data$/);
  select.value = 'overview'; select.emit('change');
  assert.equal(nodes.get('data-table').querySelector('tbody').children[0].children[0].textContent, 'metadata');
  select.value = 'section:1'; select.emit('change');
  assert.match(nodes.get('summary').textContent, /\$\.siblings$/);
  select.value = 'original'; select.emit('change');
  const headers = nodes.get('data-table').querySelector('thead').children[0].children.map(th => th.children[0].textContent);
  assert.ok(headers.some(value => value.startsWith('data[0].id')));
  assert.ok(headers.some(value => value.startsWith('siblings[0].value')));
  nodes.get('json-input').value = JSON.stringify({ 'special.key': [1], title: 'single' });
  nodes.get('load-paste').emit('click');
  assert.match(nodes.get('summary').textContent, /\$\["special.key"\]$/);
  assert.equal(select.value, 'section:0');
  select.value = 'overview'; select.emit('change');
  assert.equal(nodes.get('data-table').querySelector('tbody').children[0].children[0].textContent, 'single');
});

test('numbers outside the safe range produce a visible warning instead of silent loss', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = '{"large":9007199254740993,"overflow":1e400}';
  nodes.get('load-paste').emit('click');
  assert.match(nodes.get('status').textContent, /safe numeric range/);
  assert.match(nodes.get('status').textContent, /original JSON/);
  const row = nodes.get('data-table').querySelector('tbody').children[0];
  assert.equal(row.children[1].textContent, 'Infinity');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[1][1], 'Infinity');
});

test('document view navigates wrapped objects, searches paths and values, and displays nested arrays', async () => {
  const { nodes, window } = loadUI();
  const data = { wrapper: { document: {
    overview: { title: 'Synthetic example', active: true },
    'items.list': [{ label: 'Alpha', nested: { code: 'needle' } }, { label: 'Beta', nested: { code: 'other' } }],
    empty: {}, count: 2
  } } };
  nodes.get('json-input').value = JSON.stringify(data);
  nodes.get('load-paste').emit('click');
  assert.equal(nodes.get('display-mode').value, 'document');
  assert.equal(nodes.get('document-global-controls').hidden, false);
  assert.equal(nodes.get('document-panel').hidden, false);
  assert.equal(nodes.get('records-panel').hidden, true);
  assert.match(nodes.get('document-description').textContent, /^\$\.wrapper\.document - Object/);
  assert.deepEqual(nodes.get('document-breadcrumb').children.map(child => child.textContent), ['$', '/', 'wrapper', '/', 'document']);
  const fields = nodes.get('document-fields').children;
  assert.ok(fields.some(field => field.textContent === 'count'));
  fields.find((field, index) => index > 0 && fields[index - 1].textContent === 'overview').children[0].children[1].emit('click');
  assert.match(nodes.get('document-description').textContent, /\$\.wrapper\.document\.overview/);
  assert.ok(nodes.get('document-fields').children.some(field => field.textContent === 'Synthetic example'));
  nodes.get('document-search').value = 'needle';
  nodes.get('document-search').emit('input');
  const result = nodes.get('document-results').children[0];
  assert.match(result.textContent, /\["items\.list"\]\[0\]\.nested\.code - needle/);
  result.emit('click');
  assert.match(nodes.get('document-description').textContent, /nested\.code - string/);
  assert.equal(nodes.get('document-fields').children[1].textContent, 'needle');
  nodes.get('document-search').value = 'items.list';
  nodes.get('document-search').emit('input');
  nodes.get('document-results').children[0].emit('click');
  assert.equal(nodes.get('records-panel').hidden, false);
  assert.match(nodes.get('summary').textContent, /^2 records.*\["items\.list"\]/);
  const headers = nodes.get('data-table').querySelector('thead').children[0].children;
  assert.ok(headers.some(th => th.children[0]?.textContent.startsWith('label ')));
  assert.equal(headers.some(th => th.children[0]?.textContent.startsWith('nested.code ')), false);
  nodes.get('global-search').value = 'needle'; nodes.get('global-search').emit('input');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 2);
  assert.equal(exported[1][0], 'Alpha');
  nodes.get('display-mode').value = 'table'; nodes.get('display-mode').emit('change');
  assert.equal(nodes.get('document-panel').hidden, true);
  assert.equal(nodes.get('document-global-controls').hidden, true);
  assert.match(nodes.get('summary').textContent, /^1 records.*\$$/);
  nodes.get('display-mode').value = 'document'; nodes.get('display-mode').emit('change');
  assert.equal(nodes.get('document-global-controls').hidden, false);
  assert.match(nodes.get('summary').textContent, /^2 records/);
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('view-switch').hidden, true);
  assert.equal(nodes.get('document-panel').hidden, true);
  assert.equal(nodes.get('document-global-controls').hidden, true);
});

test('document tree navigation, inline field expansion and back navigation work together', () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify({ wrap: { content: {
    profile: { name: 'Example', address: { city: 'Town' } },
    entries: [{ value: 1 }, { value: 2 }],
    disabled: false
  } } });
  nodes.get('load-paste').emit('click');
  assert.doesNotMatch(html, /id="document-section-search"/);
  assert.match(html, /<h2>Full navigation tree<\/h2>\s*<p[^>]*id="document-tree-status"/);
  assert.match(html, /\.document-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*3fr\)/);
  assert.match(html, /#document-tree\s*\{[^}]*width:\s*max-content/);
  assert.match(html, /#document-tree button\s*\{[^}]*white-space:\s*nowrap/);
  const tree = nodes.get('document-tree');
  const wrap = tree.children[1];
  wrap.open = true; wrap.emit('toggle');
  const content = wrap.children[1];
  content.open = true; content.emit('toggle');
  const profileBranch = content.children[1];
  const entriesBranch = content.children[2];
  profileBranch.children[0].children[0].emit('click', { preventDefault() {}, stopPropagation() {} });
  assert.match(nodes.get('document-description').textContent, /\.profile - Object/);
  nodes.get('document-back').emit('click');
  const fields = nodes.get('document-fields').children;
  const profile = fields.find((field, i) => i > 0 && fields[i - 1].textContent === 'profile').children[0];
  assert.equal(profile.children[0].children[0].textContent, 'profile');
  assert.equal(profile.children[0].children[1].textContent, 'Object (2 fields)');
  assert.equal(fields.find(field => field.textContent === 'entries').className, 'document-array-label');
  const entries = fields.find((field, i) => i > 0 && fields[i - 1].textContent === 'entries');
  assert.equal(entries.className, 'document-array-content');
  assert.equal(entries.children[0].textContent, 'entries');
  assert.equal(entries.children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(entries.children[1].textContent, 'Array (2) - Open');
  assert.notEqual(fields.find(field => field.textContent === 'disabled').className, 'document-array-label');
  profile.open = true; profile.emit('toggle');
  assert.ok(profile.children[2].children.some(child => child.textContent === 'name'));
  profile.children[1].emit('click');
  assert.match(nodes.get('document-description').textContent, /\.profile - Object/);
  nodes.get('document-back').emit('click');
  assert.match(nodes.get('document-description').textContent, /\.content - Object/);
  const currentFields = nodes.get('document-fields').children;
  currentFields.find((field, i) => i > 0 && currentFields[i - 1].textContent === 'entries').children[1].emit('click');
  assert.equal(nodes.get('records-panel').hidden, false);
  nodes.get('document-back').emit('click');
  entriesBranch.children[0].children[0].emit('click', { preventDefault() {}, stopPropagation() {} });
  assert.equal(nodes.get('records-panel').hidden, false);
  nodes.get('document-back').emit('click');
  assert.equal(nodes.get('records-panel').hidden, true);
});

test('document search limits matches and cancels pending searches when data changes', async () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify({ data: Array.from({ length: 600 }, (_, i) => ({ value: `match ${i}` })) });
  nodes.get('load-paste').emit('click');
  nodes.get('display-mode').value = 'document'; nodes.get('display-mode').emit('change');
  nodes.get('document-search').value = 'match';
  nodes.get('document-search').emit('input');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(nodes.get('document-results').children.length, 100);
  assert.match(nodes.get('document-search-status').textContent, /first 100 matches/);
  nodes.get('document-search').value = 'missing-value';
  nodes.get('document-search').emit('input');
  nodes.get('clear').emit('click');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(nodes.get('document-results').children.length, 0);
});

test('document field lists page through large objects without hiding later entries', () => {
  const { nodes } = loadUI();
  const object = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`field${i}`, i]));
  nodes.get('json-input').value = JSON.stringify(object);
  nodes.get('load-paste').emit('click');
  nodes.get('display-mode').value = 'document'; nodes.get('display-mode').emit('change');
  const fields = nodes.get('document-fields');
  assert.equal(fields.children.length, 202);
  fields.children.at(-1).children[0].emit('click');
  assert.ok(fields.children.some(child => child.textContent === 'field199'));
  fields.children.at(-1).children[0].emit('click');
  assert.equal(fields.children.length, 410);
  assert.equal(fields.children.at(-2).textContent, 'field204');
  assert.equal(fields.children.at(-1).textContent, '204');
});

test('document tree expand and collapse traverse lazy pages and preserve selection', async () => {
  const { nodes } = loadUI();
  const entries = Array.from({ length: 205 }, (_, i) => ({ nested: { value: i } }));
  nodes.get('json-input').value = JSON.stringify({ wrapper: { document: { entries, label: 'example' } } });
  nodes.get('load-paste').emit('click');
  const waitUntil = async message => {
    for (let i = 0; i < 100; i++) {
      if (nodes.get('document-tree-status').textContent === message) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(`Timed out waiting for ${message}`);
  };
  const tree = nodes.get('document-tree');
  const wrapper = tree.children[1];
  assert.equal(wrapper.children.length, 1);
  nodes.get('document-collapse-all').emit('click');
  assert.equal(wrapper.children.length, 1);
  nodes.get('document-expand-all').emit('click');
  await waitUntil('Document tree expanded.');
  const document = wrapper.children[1];
  const array = document.children[1];
  const entriesInTree = array.children.slice(1);
  assert.equal(entriesInTree.length, 205);
  assert.ok(wrapper.open && document.open && array.open);
  assert.ok(entriesInTree.every(entry => entry.open && entry.children[1].open));
  assert.match(nodes.get('document-description').textContent, /\$\.wrapper\.document/);
  nodes.get('document-collapse-all').emit('click');
  await waitUntil('Document tree collapsed.');
  assert.ok(!wrapper.open && !document.open && !array.open);
  assert.ok(entriesInTree.every(entry => !entry.open && !entry.children[1].open));
  nodes.get('document-expand-all').emit('click');
  nodes.get('document-collapse-all').emit('click');
  await waitUntil('Document tree collapsed.');
  assert.ok(entriesInTree.every(entry => !entry.open));
  nodes.get('json-input').value = JSON.stringify({ next: { inner: { result: 1 } } });
  nodes.get('load-paste').emit('click');
  nodes.get('document-expand-all').emit('click');
  await waitUntil('Document tree expanded.');
  assert.equal(tree.children.length, 2);
  assert.equal(tree.children[1].children[0].children[0].textContent, 'next');
});

test('document global controls also expand and collapse all inline fields, including later pages', async () => {
  const { nodes } = loadUI();
  const inner = Object.fromEntries(Array.from({ length: 105 }, (_, index) => [`field${index}`, { nested: { value: index } }]));
  nodes.get('json-input').value = JSON.stringify({ wrapper: { inner } });
  nodes.get('load-paste').emit('click');
  const fields = nodes.get('document-fields');
  const waitUntil = async message => {
    for (let i = 0; i < 300; i++) {
      if (nodes.get('document-tree-status').textContent === message) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(`Timed out waiting for ${message}`);
  };
  nodes.get('document-expand-all').emit('click');
  await waitUntil('Document tree expanded.');
  assert.equal(fields.children.length, 210);
  for (let i = 1; i < fields.children.length; i += 2) {
    const details = fields.children[i].children[0];
    assert.equal(details.open, true);
    assert.equal(details.children[2].children[1].children[0].open, true);
  }
  nodes.get('document-collapse-all').emit('click');
  await waitUntil('Document tree collapsed.');
  for (let i = 1; i < fields.children.length; i += 2) {
    const details = fields.children[i].children[0];
    assert.equal(details.open, false);
    assert.equal(details.children[2].children[1].children[0].open, false);
  }
  nodes.get('document-back').emit('click');
  nodes.get('document-expand-all').emit('click');
  nodes.get('document-back').emit('click');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(nodes.get('document-tree-status').textContent, '');
});

test('document object fields use compact full-width groups and global buttons use compact sizing', () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify({ wrapper: { object: { nested: { value: 1 }, scalar: 2 } } });
  nodes.get('load-paste').emit('click');
  const fields = nodes.get('document-fields').children;
  assert.equal(fields[0].className, 'document-object-label');
  assert.equal(fields[1].className, 'document-object-content');
  assert.match(html, /\.document-fields\s*\{[^}]*grid-template-columns:\s*minmax\(80px,\s*max-content\)\s+minmax\(120px,\s*1fr\)/);
  assert.match(html, /\.document-fields dt\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow-wrap:\s*normal/);
  assert.match(html, /\.document-array-title, \.document-object-title\s*\{[^}]*width:\s*max-content;[^}]*border:\s*1px solid var\(--border\);[^}]*border-radius:\s*6px;[^}]*color:\s*var\(--text\)/);
  assert.match(html, /\.document-fields > \.document-array-content\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center/);
  assert.match(html, /\.document-object-content > details\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(html, /\.document-object-content details > summary\s*\{[^}]*float:\s*left/);
  assert.match(html, /\.document-fields details > button\s*\{[^}]*margin-left:\s*\.4rem;[^}]*vertical-align:\s*middle/);
  assert.match(html, /\.document-fields > \.document-object-label, \.document-fields > \.document-object-content,[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(html, /\.document-fields details > \.document-fields\s*\{[^}]*width:\s*calc\(100% - 1\.25rem\);[^}]*margin-left:\s*1\.25rem/);
  assert.match(html, /\.view-switch \.actions button\s*\{[^}]*font-size:\s*\.775rem/);
});

test('keyed object detection is conservative and preserves keys without collisions', () => {
  const { isKeyedRecordObject, flattenKeyedRecords } = loadCore();
  const data = {
    alpha: { id: 'a', version: { major: 0, patch: 38 }, $key: 'own-a' },
    beta: { id: 'b', version: { major: 1, patch: 2 }, $key: 'own-b' },
    gamma: { id: 'c', version: { major: 0, patch: 3 }, $key: 'own-c' }
  };
  assert.equal(isKeyedRecordObject(data), true);
  const rows = flattenKeyedRecords(data);
  assert.equal(rows[0]['$key (2)'], 'alpha');
  assert.equal(rows[0].$key, 'own-a');
  assert.equal(rows[1]['version.patch'], 2);
  assert.equal(isKeyedRecordObject({ a: { x: 1 }, b: { y: 2 }, c: { z: 3 } }), false);
  assert.equal(isKeyedRecordObject({ a: { x: 1 }, b: { x: 2 }, metadata: 'value' }), false);
  assert.equal(isKeyedRecordObject({ a: { x: 1 }, b: { x: 2 } }), false);
  assert.equal(isKeyedRecordObject([{ id: 1 }, { id: 2 }, { id: 3 }]), false);
});

test('keyed record view switches reversibly, searches, exports and preserves column choices', async () => {
  const { nodes, window } = loadUI();
  const input = {
    alpha: { id: 'a', version: { major: 0, patch: 38 } },
    beta: { id: 'b', version: { major: 0, patch: 114 } },
    gamma: { id: 'c', version: { major: 1, patch: 85 } }
  };
  nodes.get('json-input').value = JSON.stringify(input);
  nodes.get('load-paste').emit('click');
  assert.equal(nodes.get('object-view-control').hidden, false);
  assert.equal(nodes.get('object-view').value, 'keyed');
  assert.match(nodes.get('summary').textContent, /^3 records · 4 columns · \$ \(keyed records\)/);
  const table = nodes.get('data-table');
  const headers = () => table.querySelector('thead').children[0].children;
  assert.deepEqual(headers().map(th => th.children[0].textContent.replace(' ↕', '')), ['$key', 'id', 'version.major', 'version.patch']);
  assert.equal(table.querySelector('tbody').children[0].children[0].textContent, 'alpha');
  nodes.get('global-search').value = 'beta';
  nodes.get('global-search').emit('input');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 2);
  assert.equal(exported[1][0], 'beta');
  assert.equal(exported[1][3], 114);
  const checkbox = nodes.get('column-list').children.find(item => item.children[1].textContent === 'id').children[0];
  checkbox.checked = false;
  checkbox.emit('change');
  nodes.get('object-view').value = 'original';
  nodes.get('object-view').emit('change');
  assert.match(nodes.get('summary').textContent, /^1 records/);
  assert.equal(nodes.get('global-search').value, '');
  assert.ok(headers().some(th => th.children[0].textContent.startsWith('alpha.version.patch')));
  nodes.get('object-view').value = 'keyed';
  nodes.get('object-view').emit('change');
  assert.equal(nodes.get('column-count').textContent, '3 / 4');
  assert.equal(headers().some(th => th.children[0].textContent.startsWith('id ')), false);
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('object-view-control').hidden, true);
});

test('keyed and original object views save separate file column preferences', async () => {
  const storage = new Map();
  const { nodes } = loadUI(storage);
  const input = nodes.get('file-input');
  const text = JSON.stringify({ a: { id: 1 }, b: { id: 2 }, c: { id: 3 } });
  const upload = async () => { input.files = [{ name: 'data.json', text: async () => text }]; await input.emit('change'); };
  await upload();
  const checkbox = nodes.get('column-list').children[0].children[0];
  checkbox.checked = false;
  checkbox.emit('change');
  nodes.get('object-view').value = 'original';
  nodes.get('object-view').emit('change');
  assert.equal(nodes.get('column-count').textContent, '3 / 3');
  await upload();
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
});

test('nested keyed records show contextual metadata, searchable details, filtering and exports', async () => {
  const { nodes, window } = loadUI();
  const data = {
    metadata: { mode: 'Example', decodedAt: '2026-10-31T14:11:35Z', tz: 'UTC' },
    parameters: {
      first: { offset: 2, category: 'Network', decodedValue: 'Ready', '$key': 'source', rawValue: { sensor: 'needle' } },
      'sensor[0]': { offset: 0, category: 'Sensors', decodedValue: 'Humidity', '$key': 'own', rawValue: { sensor: 'humid' } },
      third: { offset: 1, category: 'Network', decodedValue: 'Online', '$key': 'other', rawValue: 3 }
    }
  };
  nodes.get('json-input').value = JSON.stringify(data);
  nodes.get('load-paste').emit('click');
  const select = nodes.get('section-select');
  assert.equal(select.value, 'section:0');
  assert.match(nodes.get('summary').textContent, /^3 records.*\$\.parameters \(keyed records\)/);
  assert.equal(nodes.get('dataset-details').hidden, false);
  assert.deepEqual(nodes.get('dataset-fields').children.map(field => field.children.map(child => child.textContent)), [
    ['metadata.mode', 'Example'], ['metadata.decodedAt', '2026-10-31T14:11:35Z'], ['metadata.tz', 'UTC']
  ]);
  assert.equal(nodes.get('timezone-control').hidden, false);
  selectTimezone(nodes, 'Asia/Kolkata');
  assert.match(nodes.get('dataset-fields').children[1].children[1].textContent, /2026-10-31 19:41:35 GMT\+05:30/);
  const table = nodes.get('data-table');
  const headers = () => table.querySelector('thead').children[0].children;
  assert.ok(headers().some(th => th.children[0]?.textContent.startsWith('$key (2) ')));
  assert.ok(headers().some(th => th.children[0]?.textContent.startsWith('$key ')));
  assert.equal(headers().some(th => th.children[0]?.textContent.startsWith('rawValue.sensor ')), false);
  const firstDetails = table.querySelector('tbody').children[0].children[0].children[0];
  firstDetails.open = true; firstDetails.emit('toggle');
  assert.ok(firstDetails.children[1].children.some(child => child.children[0]?.textContent === 'rawValue: Object (1)'));
  nodes.get('global-search').value = 'needle'; nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 3/);
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 2);
  assert.equal(exported[1][0], 'first');
  assert.equal(exported[0].includes('rawValue.sensor'), false);
  nodes.get('clear-filters').emit('click');
  const category = headers().find(th => th.children[0]?.textContent.startsWith('category '));
  category.children[1].value = 'Sensors'; category.children[1].emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 3/);
  assert.equal(table.querySelector('tbody').children[0].children[1].textContent, 'sensor[0]');
  nodes.get('clear-filters').emit('click');
  const offset = headers().find(th => th.children[0]?.textContent.startsWith('offset '));
  offset.children[0].emit('click');
  assert.equal(table.querySelector('tbody').children[0].children[1].textContent, 'sensor[0]');
  select.value = 'overview'; select.emit('change');
  assert.equal(nodes.get('dataset-details').hidden, true);
  assert.ok(headers().some(th => th.children[0]?.textContent.startsWith('metadata.mode ')));
  assert.equal(headers().some(th => th.children[0]?.textContent.startsWith('parameters.')), false);
  select.value = 'original'; select.emit('change');
  assert.ok(headers().some(th => th.children[0]?.textContent.includes('parameters.first.offset')));
});

test('nested keyed collections coexist with arrays and retain per-section preferences', async () => {
  const storage = new Map();
  const { nodes } = loadUI(storage);
  const data = { data: [{ id: 7 }], metadata: { title: 'Context' }, 'a.b': { a: { x: 1 }, b: { x: 2 }, c: { x: 3 } }, other: { d: { y: 1 }, e: { y: 2 }, f: { y: 3 } } };
  const file = nodes.get('file-input');
  const upload = async () => { file.files = [{ name: 'data.json', text: async () => JSON.stringify(data) }]; await file.emit('change'); };
  await upload();
  const select = nodes.get('section-select');
  assert.equal(select.value, 'section:0');
  assert.deepEqual(select.children.map(option => option.value), ['overview', 'section:0', 'section:1', 'section:2', 'original']);
  select.value = 'section:1'; select.emit('change');
  assert.match(nodes.get('summary').textContent, /\$\["a.b"\] \(keyed records\)/);
  nodes.get('hide-all-columns').emit('click');
  select.value = 'section:2'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '2 / 2');
  await upload();
  select.value = 'section:1'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '0 / 2');
  select.value = 'section:2'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '2 / 2');
  nodes.get('json-input').value = JSON.stringify({ a: { p: { x: 1 }, q: { x: 2 }, r: { x: 3 } }, b: { p: { x: 4 }, q: { x: 5 }, r: { x: 6 } } });
  nodes.get('load-paste').emit('click');
  assert.equal(select.value, 'overview');
});

test('multi-collection objects expose compact, searchable sections and lazy nested details', async () => {
  const { nodes, window } = loadUI();
  const input = {
    name: 'Example profile', timeZone: 'UTC',
    tags: [{ name: 'cooling', kind: 'NUMBER', allowed: ['A', 'B'] }],
    points: [
      { name: 'Alpha', kind: 'NUMBER', defaultValue: 0, timestamp: 1768480245, configuration: { conditions: [{ tag: 'hidden-search-value' }] } },
      { name: 'Beta', kind: 'BOOL', defaultValue: false, configuration: { conditions: [] } }
    ],
    'other.items': [], labels: ['one', 'two']
  };
  nodes.get('json-input').value = JSON.stringify(input);
  nodes.get('load-paste').emit('click');
  const select = nodes.get('section-select');
  assert.equal(nodes.get('section-control').hidden, false);
  assert.equal(select.value, 'overview');
  assert.deepEqual(select.children.map(option => option.value), ['overview', 'section:0', 'section:1', 'section:2', 'section:3', 'original']);
  assert.match(nodes.get('summary').textContent, /\$ \(overview\)$/);
  select.value = 'section:1'; select.emit('change');
  assert.match(nodes.get('summary').textContent, /^2 records.*\$\.points$/);
  const table = nodes.get('data-table');
  const headers = () => table.querySelector('thead').children[0].children.map(th => th.children[0]?.textContent || th.textContent);
  assert.ok(headers().includes('Details'));
  assert.ok(headers().includes('timestamp (UTC) ↕'));
  assert.equal(headers().some(text => text.includes('configuration')), false);
  const details = table.querySelector('tbody').children[0].children[0].children[0];
  details.open = true; details.emit('toggle');
  const tree = details.children[1];
  const configuration = tree.children.find(child => child.children[0]?.textContent === 'configuration: Object (1)');
  assert.ok(configuration);
  configuration.open = true; configuration.emit('toggle');
  assert.equal(configuration.children[1].children[0].textContent, 'conditions: Array (1)');
  nodes.get('global-search').value = 'hidden-search-value';
  nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 2/);
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 2);
  assert.equal(exported[1][0], 'Alpha');
  assert.equal(exported[0].some(column => column.includes('configuration')), false);
  const checkbox = nodes.get('column-list').children.find(item => item.children[1].textContent === 'kind').children[0];
  checkbox.checked = false; checkbox.emit('change');
  select.value = 'section:0'; select.emit('change');
  assert.equal(nodes.get('global-search').value, '');
  assert.match(nodes.get('summary').textContent, /\$\.tags$/);
  select.value = 'section:1'; select.emit('change');
  assert.equal(headers().some(text => text.startsWith('kind ')), false);
  select.value = 'section:2'; select.emit('change');
  assert.match(nodes.get('summary').textContent, /\$\["other.items"\]$/);
  assert.equal(table.querySelector('tbody').children[0].children[0].textContent, 'No records in this section.');
  select.value = 'section:3'; select.emit('change');
  assert.equal(table.querySelector('tbody').children[0].children[1].textContent, 'one');
  select.value = 'original'; select.emit('change');
  assert.ok(headers().some(text => text.includes('points[0].configuration')));
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('section-control').hidden, true);
});

test('expand and collapse all control nested details only on the current page', () => {
  const { nodes } = loadUI();
  const input = {
    points: Array.from({ length: 26 }, (_, index) => ({ name: `Point ${index}`, nested: { list: [{ deep: { value: index } }] } })),
    tags: [{ name: 'tag' }]
  };
  nodes.get('json-input').value = JSON.stringify(input);
  nodes.get('load-paste').emit('click');
  const expand = nodes.get('expand-details');
  const collapse = nodes.get('collapse-details');
  assert.equal(expand.hidden, true);
  nodes.get('section-select').value = 'section:0';
  nodes.get('section-select').emit('change');
  assert.equal(expand.hidden, false);
  nodes.get('page-size').value = '25'; nodes.get('page-size').emit('change');
  const tbody = nodes.get('data-table').querySelector('tbody');
  const roots = () => tbody.children.map(row => row.children[0].children[0]);
  // Collapse should not populate a still-closed tree.
  collapse.emit('click');
  assert.equal(roots()[0].children[1].children.length, 0);
  // Restrict the page to a single match so that the synchronous batch covers every branch.
  nodes.get('global-search').value = 'Point 0'; nodes.get('global-search').emit('input');
  expand.emit('click');
  const root = roots()[0];
  const nested = root.children[1].children.find(child => child.children[0]?.textContent === 'nested: Object (1)');
  const list = nested.children[1];
  const item = list.children[1];
  const deep = item.children[1];
  assert.ok([root, nested, list, item, deep].every(detail => detail.open));
  assert.equal(deep.children[1].children[1].textContent, '0');
  collapse.emit('click');
  assert.ok([root, nested, list, item, deep].every(detail => !detail.open));
  expand.emit('click');
  assert.equal(nested.children.length, 2);
  nodes.get('global-search').value = 'not-found'; nodes.get('global-search').emit('input');
  assert.equal(expand.disabled, true);
  assert.equal(collapse.disabled, true);
  nodes.get('section-select').value = 'overview'; nodes.get('section-select').emit('change');
  assert.equal(expand.hidden, true);
  assert.equal(collapse.hidden, true);
});

test('bulk detail expansion is batched, cancellable, and resets on page changes', async () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify({
    points: Array.from({ length: 26 }, (_, index) => ({ name: `Point ${index}`, nested: { list: [{ deep: { value: index } }] } })),
    tags: []
  });
  nodes.get('load-paste').emit('click');
  nodes.get('section-select').value = 'section:0'; nodes.get('section-select').emit('change');
  nodes.get('page-size').value = '25'; nodes.get('page-size').emit('change');
  const roots = () => nodes.get('data-table').querySelector('tbody').children.map(row => row.children[0].children[0]);
  const pause = () => new Promise(resolve => setTimeout(resolve, 25));
  nodes.get('expand-details').emit('click');
  await pause();
  assert.equal(roots().length, 25);
  assert.ok(roots().every(root => root.open && root.children[1].children.find(child => child.children[0]?.textContent === 'nested: Object (1)').open));
  nodes.get('collapse-details').emit('click');
  await pause();
  assert.ok(roots().every(root => !root.open));
  nodes.get('expand-details').emit('click');
  nodes.get('collapse-details').emit('click');
  await pause();
  assert.ok(roots().every(root => !root.open));
  nodes.get('next-page').emit('click');
  assert.equal(roots().length, 1);
  assert.equal(Boolean(roots()[0].open), false);
  nodes.get('expand-details').emit('click');
  assert.equal(roots()[0].open, true);
  nodes.get('previous-page').emit('click');
  assert.ok(roots().every(root => !root.open));
});

test('collection column preferences remain distinct for each section and file', async () => {
  const storage = new Map();
  const { nodes } = loadUI(storage);
  const file = nodes.get('file-input');
  const text = JSON.stringify({ title: 'Profile', tags: [{ name: 'tag', nested: { value: 1 } }], points: [{ name: 'point', nested: { value: 2 } }] });
  const upload = async () => { file.files = [{ name: 'profile.json', text: async () => text }]; await file.emit('change'); };
  const select = nodes.get('section-select');
  await upload();
  select.value = 'section:0'; select.emit('change');
  nodes.get('show-all-columns').emit('click');
  select.value = 'section:1'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
  await upload();
  select.value = 'section:0'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '2 / 2');
  select.value = 'section:1'; select.emit('change');
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
});

test('flattening supports nested objects, arrays, empty values and primitive records', () => {
  const { flattenRecord, stringifyCell } = loadCore();
  const row = flattenRecord({
    timestamp: '2026-01-01',
    site: { siteId: 'site-1', siteName: 'Clough' },
    tags: [{ name: 'school' }],
    optional: null,
    metadata: {}
  });
  assert.equal(row.timestamp, '2026-01-01');
  assert.equal(row['site.siteId'], 'site-1');
  assert.equal(row['site.siteName'], 'Clough');
  assert.equal(row['tags[0].name'], 'school');
  assert.equal(row.optional, null);
  assert.equal(row.metadata, '{}');
  assert.equal(flattenRecord('value').$, 'value');
  assert.equal(stringifyCell(false), 'false');
  assert.equal(stringifyCell(null), '');
});

test('nested arrays expose every indexed field without conflating special keys or empty values', () => {
  const { flattenRecord, filterAndSortRows } = loadCore();
  const rows = [
    flattenRecord({
      displayData: { changeLabels: [
        { fieldLabel: 'Version', beforeLabel: '1', afterLabel: '2' },
        { fieldLabel: 'Mode', beforeLabel: 'off', afterLabel: 'on', nested: [{ value: 7 }] }
      ] },
      'site.name': 'literal', site: { name: 'nested' }, empty: [], emptyObject: {}
    }),
    flattenRecord({ displayData: { changeLabels: [{ fieldLabel: 'Temperature', beforeLabel: '3' }] } })
  ];
  assert.equal(rows[0]['displayData.changeLabels[0].fieldLabel'], 'Version');
  assert.equal(rows[0]['displayData.changeLabels[1].afterLabel'], 'on');
  assert.equal(rows[0]['displayData.changeLabels[1].nested[0].value'], 7);
  assert.equal(rows[0]['["site.name"]'], 'literal');
  assert.equal(rows[0]['site.name'], 'nested');
  assert.equal(rows[0].empty, '[]');
  assert.equal(rows[0].emptyObject, '{}');
  const columns = Object.keys(rows[0]);
  const filtered = filterAndSortRows(rows, columns, '', new Map([['displayData.changeLabels[0].fieldLabel', 'version']]), null);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]['displayData.changeLabels[1].fieldLabel'], 'Mode');
});

test('global and column filters combine with reversible numeric sorting', () => {
  const { filterAndSortRows } = loadCore();
  const rows = [
    { 'site.siteName': 'Clough Elementary', count: 10 },
    { 'site.siteName': 'Clough Elementary Annex', count: 2 },
    { 'site.siteName': 'Other School', count: 1 },
    { count: 3 }
  ];
  const filters = new Map([['site.siteName', 'elementary']]);
  const ascending = filterAndSortRows(rows, ['site.siteName', 'count'], 'clough', filters,
    { column: 'count', direction: 1 });
  assert.deepEqual(ascending.map(row => row.count), [2, 10]);
  const descending = filterAndSortRows(rows, ['site.siteName', 'count'], 'clough', filters,
    { column: 'count', direction: -1 });
  assert.deepEqual(descending.map(row => row.count), [10, 2]);
  assert.equal(rows[0].count, 10, 'sorting leaves the source records unchanged');
});

test('Zulu timestamps use selected timezone and DST while retaining precision and invalid values', () => {
  const { parseZulu, formatTimestamp, filterAndSortRows } = loadCore();
  const formatter = zone => new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset'
  });
  assert.equal(formatTimestamp('2026-01-15T12:30:45.123456Z', formatter('Asia/Kolkata')), '2026-01-15 18:00:45.123456 GMT+05:30');
  assert.equal(formatTimestamp('2026-07-15T12:30:45Z', formatter('America/New_York')), '2026-07-15 08:30:45 GMT-04:00');
  assert.equal(formatTimestamp('2026-01-15T12:30:45Z', formatter('America/New_York')), '2026-01-15 07:30:45 GMT-05:00');
  assert.equal(formatTimestamp('2026-02-30T12:30:45Z', formatter('UTC')), '2026-02-30T12:30:45Z');
  assert.equal(parseZulu('2026-01-15T12:30:45+00:00'), null);
  const rows = [{ t: '2026-01-15T12:30:45.1Z' }, { t: '2026-01-15T12:30:45.01Z' }];
  const sorted = filterAndSortRows(rows, ['t'], '', new Map(), { column: 't', direction: 1 });
  assert.equal(sorted[0].t, '2026-01-15T12:30:45.01Z');
  const filtered = filterAndSortRows(rows, ['t'], '18:00:45', new Map(), null, value => formatTimestamp(value, formatter('Asia/Kolkata')));
  assert.equal(filtered.length, 2);
});

test('prefixed date/time fields display, filter, sort and export without altering source values', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify([
    { createdDateTime: 't:2025-09-23T17:32:36.326Z', name: 't:keep', date: 't:2025-09-23', nested: { eventTime: 't:invalid' } },
    { createdDateTime: '2024-06-20T15:12:29.091Z', name: 'other', date: null, nested: { eventTime: null } }
  ]);
  nodes.get('load-paste').emit('click');
  const table = nodes.get('data-table');
  const body = table.querySelector('tbody');
  assert.equal(nodes.get('timezone-control').hidden, false);
  assert.equal(body.children[0].children[0].textContent, '2025-09-23T17:32:36.326Z');
  assert.equal(body.children[0].children[0].title, 'Original: t:2025-09-23T17:32:36.326Z');
  assert.equal(body.children[0].children[1].textContent, 't:keep');
  assert.equal(body.children[0].children[2].textContent, '2025-09-23');
  assert.equal(body.children[0].children[3].textContent, 'invalid');
  table.querySelector('thead').children[0].children[0].children[0].emit('click');
  assert.equal(body.children[0].children[0].textContent, '2024-06-20T15:12:29.091Z');
  selectTimezone(nodes, 'Asia/Kolkata');
  assert.equal(body.children[1].children[0].textContent, '2025-09-23 23:02:36.326 GMT+05:30');
  nodes.get('global-search').value = '23:02:36';
  nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 2/);
  const filter = table.querySelector('thead').children[0].children[0].children[1];
  filter.value = 't:2025';
  filter.emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 2/);
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[0][0], 'createdDateTime [display: Asia/Kolkata]');
  assert.equal(exported[1][0], '2025-09-23 23:02:36.326 GMT+05:30');
  assert.equal(exported[1][1], 't:keep');
  assert.equal(exported[1][2], '2025-09-23');
  assert.equal(exported[1][3], 'invalid');
});

test('epoch detection limits conversion to plausible seconds or milliseconds in time-related fields', () => {
  const { isTimeColumn, epochToZulu, addEpochColumns, flattenRecord, filterAndSortRows, formatTimestamp } = loadCore();
  for (const name of ['timestamp', 'event.createdAt', 'created_at', 'timeMillis', 'epoch', 'events[0].eventTime', '["logged date"]']) {
    assert.equal(isTimeColumn(name), true, name);
  }
  for (const name of ['id', 'runtime', 'duration', 'timestampId', 'timeout', 'time.count']) {
    assert.equal(isTimeColumn(name), false, name);
  }
  assert.equal(epochToZulu(1768480245), '2026-01-15T12:30:45.000Z');
  assert.equal(epochToZulu('1768480245123'), '2026-01-15T12:30:45.123Z');
  assert.equal(epochToZulu(1768480245.123), '2026-01-15T12:30:45.123Z');
  assert.equal(epochToZulu(946684800), '2000-01-01T00:00:00.000Z');
  assert.equal(epochToZulu(4102444799999), '2099-12-31T23:59:59.999Z');
  for (const value of [null, true, '2026-01-15', '1e9', -1, 0, 946684799, 4102444800, 1700000000000000]) {
    assert.equal(epochToZulu(value), null, String(value));
  }
  const rows = [
    flattenRecord({ timestamp: 1768480245, id: 1768480245, createdAt: '1768480245123', timestampId: 1768480245 }),
    flattenRecord({ timestamp: 'invalid', createdAt: null, id: 1 })
  ];
  const columns = addEpochColumns(rows, Object.keys(rows[0]));
  assert.ok(columns.includes('timestamp (UTC)'));
  assert.ok(columns.includes('createdAt (UTC)'));
  assert.equal(columns.includes('id (UTC)'), false);
  assert.equal(columns.includes('timestampId (UTC)'), false);
  assert.equal(rows[0]['timestamp (UTC)'], '2026-01-15T12:30:45.000Z');
  assert.equal(rows[0]['createdAt (UTC)'], '2026-01-15T12:30:45.123Z');
  assert.equal(rows[1]['timestamp (UTC)'], undefined);
  assert.equal(rows[0].timestamp, 1768480245);
  const collisionRows = [{ timestamp: 1768480245, 'timestamp (UTC)': 'original' }];
  const collisionColumns = addEpochColumns(collisionRows, ['timestamp', 'timestamp (UTC)']);
  assert.ok(collisionColumns.includes('timestamp (UTC 2)'));
  assert.equal(collisionRows[0]['timestamp (UTC)'], 'original');
  const nested = [
    flattenRecord({ events: [{ eventTime: Date.parse('2026-07-15T12:30:45Z') }] }),
    flattenRecord({ events: [{ eventTime: Date.parse('2026-01-15T12:30:45Z') / 1000 }] })
  ];
  const nestedColumns = addEpochColumns(nested, Object.keys(nested[0]));
  const derived = 'events[0].eventTime (UTC)';
  assert.ok(nestedColumns.includes(derived));
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset'
  });
  assert.match(formatTimestamp(nested[0][derived], formatter), /08:30:45\.000 GMT-04:00/);
  assert.match(formatTimestamp(nested[1][derived], formatter), /07:30:45\.000 GMT-05:00/);
  const sorted = filterAndSortRows(nested, nestedColumns, '', new Map(), { column: derived, direction: 1 });
  assert.equal(sorted[0][derived], '2026-01-15T12:30:45.000Z');
  const filtered = filterAndSortRows(nested, nestedColumns, '', new Map([[derived, '08:30']]), null,
    value => formatTimestamp(value, formatter));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0][derived], '2026-07-15T12:30:45.000Z');
});

test('epoch companion columns participate in timezone display, filters and Excel export', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify([
    { eventTime: 1768480245123, id: 1768480245123 },
    { eventTime: '1768480246', id: 2 },
    { eventTime: null, id: 3 }
  ]);
  nodes.get('load-paste').emit('click');
  const table = nodes.get('data-table');
  const header = table.querySelector('thead').children[0].children.map(cell => cell.children[0].textContent);
  const derivedIndex = header.findIndex(name => name.startsWith('eventTime (UTC)'));
  assert.equal(derivedIndex, 1);
  const body = table.querySelector('tbody');
  assert.equal(body.children[0].children[derivedIndex].textContent, '2026-01-15T12:30:45.123Z');
  assert.equal(body.children[2].children[derivedIndex].textContent, '');
  selectTimezone(nodes, 'Asia/Kolkata');
  assert.equal(body.children[0].children[derivedIndex].textContent, '2026-01-15 18:00:45.123 GMT+05:30');
  nodes.get('global-search').value = '18:00:45';
  nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 3/);
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[1][0], 1768480245123);
  assert.equal(exported[0][derivedIndex], 'eventTime (UTC) [display: Asia/Kolkata]');
  assert.equal(exported[1][derivedIndex], '2026-01-15 18:00:45.123 GMT+05:30');
});

test('Excel exports timestamps in the selected timezone with labeled headers', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify([
    { time: '2026-01-15T12:30:45Z', 'time [display: America/New_York]': 'original', epochTime: 1768480245, number: 42, mixed: 'not a timestamp' },
    { time: '2026-07-15T12:30:45Z', 'time [display: America/New_York]': 'original 2', epochTime: 1784118645, number: 43, mixed: '2026-01-15T12:30:45Z' }
  ]);
  nodes.get('load-paste').emit('click');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[0][0], 'time [display: UTC / Zulu]');
  assert.equal(exported[1][0], '2026-01-15T12:30:45Z');
  selectTimezone(nodes, 'America/New_York');
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[0][0], 'time [display: America/New_York]');
  assert.equal(exported[0][1], '["time [display: America/New_York]"]');
  assert.equal(exported[1][0], '2026-01-15 07:30:45 GMT-05:00');
  assert.equal(exported[2][0], '2026-07-15 08:30:45 GMT-04:00');
  const epochIndex = exported[0].indexOf('epochTime');
  const derivedIndex = exported[0].indexOf('epochTime (UTC) [display: America/New_York]');
  assert.equal(exported[1][epochIndex], 1768480245);
  assert.equal(exported[1][derivedIndex], '2026-01-15 07:30:45.000 GMT-05:00');
  assert.equal(exported[1][exported[0].indexOf('number')], 42);
  const mixedIndex = exported[0].indexOf('mixed [display: America/New_York]');
  assert.equal(exported[1][mixedIndex], 'not a timestamp');
  assert.equal(exported[2][mixedIndex], '2026-01-15 07:30:45 GMT-05:00');
  nodes.get('global-search').value = 'original 2';
  nodes.get('global-search').emit('input');
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 2);
  assert.equal(exported[1][0], '2026-07-15 08:30:45 GMT-04:00');
});

test('all rows option renders every filtered record and timezone changes affect display and filtering', () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = JSON.stringify(Array.from({ length: 60 }, (_, i) => ({
    timestamp: '2026-01-15T12:30:45.123Z', id: i
  })));
  nodes.get('load-paste').emit('click');
  const body = nodes.get('data-table').querySelector('tbody');
  assert.equal(body.children.length, 50);
  nodes.get('page-size').value = 'all';
  nodes.get('page-size').emit('change');
  assert.equal(body.children.length, 60);
  assert.equal(nodes.get('page-label').textContent, 'Page 1 of 1');
  selectTimezone(nodes, 'Asia/Kolkata');
  assert.equal(body.children[0].children[0].textContent, '2026-01-15 18:00:45.123 GMT+05:30');
  assert.equal(body.children[0].children[0].title, 'Original: 2026-01-15T12:30:45.123Z');
  nodes.get('global-search').value = '18:00:45';
  nodes.get('global-search').emit('input');
  assert.match(nodes.get('result-count').textContent, /^60 matching of 60/);
  selectTimezone(nodes, 'UTC');
  assert.match(nodes.get('result-count').textContent, /^0 matching of 60/);
});

test('loading collapses input and column controls preserve hidden filters while excluding hidden Excel fields', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify({ data: [
    { displayData: { changeLabels: [{ fieldLabel: 'version', afterLabel: 'new' }] } },
    { displayData: { changeLabels: [{ fieldLabel: 'mode', afterLabel: 'on' }] } }
  ] });
  nodes.get('load-paste').emit('click');
  assert.equal(nodes.get('input-body').hidden, true);
  assert.equal(nodes.get('toggle-input').attributes['aria-expanded'], 'false');
  const table = nodes.get('data-table');
  const headers = () => table.querySelector('thead').children[0].children;
  const label = 'displayData.changeLabels[0].fieldLabel';
  const filter = headers().find(cell => cell.children[0].textContent.startsWith(label)).children[1];
  filter.value = 'version';
  filter.emit('input');
  assert.match(nodes.get('result-count').textContent, /^1 matching of 2/);
  const column = nodes.get('column-list').children.find(item => item.children[1].textContent === label);
  column.children[0].checked = false;
  column.children[0].emit('change');
  assert.equal(headers().some(cell => cell.children[0].textContent.startsWith(label)), false);
  assert.match(nodes.get('hidden-state').textContent, /hidden column filter/);
  assert.match(nodes.get('result-count').textContent, /^1 matching of 2/);
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported[0].includes(label), false);
  assert.equal(exported.length, 2);
  nodes.get('hide-all-columns').emit('click');
  assert.match(table.querySelector('tbody').children[0].children[0].textContent, /All columns are hidden/);
  assert.equal(nodes.get('export-xlsx').disabled, true);
  assert.equal(nodes.get('export-csv').disabled, false);
  nodes.get('show-all-columns').emit('click');
  assert.ok(headers().some(cell => cell.children[0].textContent.startsWith(label)));
  nodes.get('toggle-input').emit('click');
  assert.equal(nodes.get('input-body').hidden, false);
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('input-body').hidden, false);
  assert.equal(nodes.get('column-count').textContent, '0 / 0');
});

test('Excel exports the current sorted and filtered page with only visible columns', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify(Array.from({ length: 75 }, (_, id) => ({
    id, group: id < 60 ? 'keep' : 'skip', hidden: `secret ${id}`
  })));
  nodes.get('load-paste').emit('click');
  const table = nodes.get('data-table');
  const headers = () => table.querySelector('thead').children[0].children;
  headers()[0].children[0].emit('click');
  headers()[0].children[0].emit('click');
  nodes.get('global-search').value = 'keep';
  nodes.get('global-search').emit('input');
  const hidden = nodes.get('column-list').children.find(item => item.children[1].textContent === 'hidden').children[0];
  hidden.checked = false;
  hidden.emit('change');
  nodes.get('next-page').emit('click');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  await nodes.get('export-xlsx').emit('click');
  assert.deepEqual(Array.from(exported[0]), ['id', 'group']);
  assert.equal(exported.length, 11);
  assert.equal(exported[1][0], 9);
  assert.equal(exported[10][0], 0);
  nodes.get('page-size').value = 'all';
  nodes.get('page-size').emit('change');
  await nodes.get('export-xlsx').emit('click');
  assert.equal(exported.length, 61);
  assert.equal(exported[1][0], 59);
  assert.equal(exported[60][0], 0);
});

test('Excel sizes visible columns and row heights from the exported snapshot', async () => {
  const { nodes, window } = loadUI();
  nodes.get('json-input').value = JSON.stringify([
    { short: 'x', description: 'A reasonably long value', multiline: 'one\ntwo\nthree', hidden: 'x'.repeat(200) },
    { short: 'y', description: 'z', multiline: 'single', hidden: 'y' }
  ]);
  nodes.get('load-paste').emit('click');
  const checkbox = nodes.get('column-list').children.find(item => item.children[1].textContent === 'hidden').children[0];
  checkbox.checked = false;
  checkbox.emit('change');
  let sheet;
  window.XLSX = mockExcel((rows, result) => { sheet = result; });
  await nodes.get('export-xlsx').emit('click');
  assert.deepEqual(Array.from(sheet['!cols'], col => col.wch), [12, 27, 13]);
  assert.deepEqual(Array.from(sheet['!rows'], row => row.hpt), [26, 52, 20]);
  for (const address of ['A1', 'B1', 'C1']) {
    assert.equal(sheet[address].s.fill.fgColor.rgb, 'FF1E3A8A');
    assert.equal(sheet[address].s.font.color.rgb, 'FFFFFFFF');
    assert.equal(sheet[address].s.font.bold, true);
  }
});

test('Excel captures the view before the library finishes loading', async () => {
  const { nodes, window, document } = loadUI();
  nodes.get('json-input').value = '[{"timestamp":"2026-01-15T12:30:45Z","id":1}]';
  nodes.get('load-paste').emit('click');
  selectTimezone(nodes, 'Asia/Kolkata');
  const pending = nodes.get('export-xlsx').emit('click');
  selectTimezone(nodes, 'UTC');
  nodes.get('hide-all-columns').emit('click');
  let exported;
  window.XLSX = mockExcel(rows => { exported = rows; });
  document.head.children[0].onload();
  await pending;
  assert.equal(exported[0][0], 'timestamp [display: Asia/Kolkata]');
  assert.equal(exported[1][0], '2026-01-15 18:00:45 GMT+05:30');
  assert.equal(exported[1][1], 1);
  assert.equal(nodes.get('export-xlsx').disabled, true);
});

test('column picker stays open inside and closes on outside click or Escape', () => {
  const { nodes, document } = loadUI();
  nodes.get('json-input').value = '[{"a":1,"b":2}]';
  nodes.get('load-paste').emit('click');
  const picker = nodes.get('column-picker');
  const list = nodes.get('column-list');
  picker.append(list);
  picker.open = true;
  const checkbox = list.children[0].children[0];
  document.emit('click', checkbox);
  checkbox.checked = false;
  checkbox.emit('change');
  assert.equal(picker.open, true);
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
  document.emit('click', nodes.get('global-search'));
  assert.equal(picker.open, false);
  picker.open = true;
  picker.emit('keydown', { key: 'Escape' });
  assert.equal(picker.open, false);
});

test('file column visibility persists by content and does not apply to a different file', async () => {
  const storage = new Map();
  const { nodes } = loadUI(storage);
  const input = nodes.get('file-input');
  const first = JSON.stringify([{ a: 1, b: 2 }]);
  const upload = async (text, name = 'data.json') => {
    input.files = [{ name, text: async () => text }];
    await input.emit('change');
  };
  await upload(first);
  let options = nodes.get('column-list').children;
  options[0].children[0].checked = false;
  options[0].children[0].emit('change');
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
  await upload(JSON.stringify([{ a: 3, b: 4 }]));
  assert.equal(nodes.get('column-count').textContent, '2 / 2');
  await upload(first, 'renamed.json');
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
  options = nodes.get('column-list').children;
  assert.equal(options[0].children[0].checked, false);
  nodes.get('show-all-columns').emit('click');
  await upload(first);
  assert.equal(nodes.get('column-count').textContent, '2 / 2');
  nodes.get('hide-all-columns').emit('click');
  await upload(first);
  assert.equal(nodes.get('column-count').textContent, '0 / 2');
  const reopened = loadUI(storage);
  reopened.nodes.get('file-input').files = [{ name: 'data.json', text: async () => first }];
  await reopened.nodes.get('file-input').emit('change');
  assert.equal(reopened.nodes.get('column-count').textContent, '0 / 2');
});

test('file preferences restore hidden epoch companion columns', async () => {
  const { nodes } = loadUI();
  const input = nodes.get('file-input');
  const text = '[{"timestamp":1768480245}]';
  const upload = async () => {
    input.files = [{ name: 'data.json', text: async () => text }];
    await input.emit('change');
  };
  await upload();
  const checkbox = nodes.get('column-list').children.find(item => item.children[1].textContent === 'timestamp (UTC)').children[0];
  checkbox.checked = false;
  checkbox.emit('change');
  await upload();
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
  assert.equal(nodes.get('column-list').children[1].children[0].checked, false);
});

test('unavailable storage is reported and does not prevent file loading', async () => {
  const storage = new Map();
  storage.get = () => { throw new Error('storage blocked'); };
  storage.set = () => { throw new Error('storage blocked'); };
  const { nodes } = loadUI(storage);
  nodes.get('file-input').files = [{ name: 'data.json', text: async () => '[{"a":1,"b":2}]' }];
  await nodes.get('file-input').emit('change');
  assert.match(nodes.get('summary').textContent, /^1 records/);
  assert.match(nodes.get('status').textContent, /Could not restore saved column visibility: storage blocked/);
  const checkbox = nodes.get('column-list').children[0].children[0];
  checkbox.checked = false;
  checkbox.emit('change');
  assert.match(nodes.get('status').textContent, /could not be saved in browser storage: storage blocked/);
  assert.equal(nodes.get('column-count').textContent, '1 / 2');
});

test('a later load supersedes an earlier file read', async () => {
  const { nodes } = loadUI();
  let resolveFirst;
  nodes.get('file-input').files = [{ name: 'first.json', text: () => new Promise(resolve => { resolveFirst = resolve; }) }];
  const first = nodes.get('file-input').emit('change');
  nodes.get('json-input').value = '[{"new":1}]';
  nodes.get('load-paste').emit('click');
  resolveFirst('[{"old":1}]');
  await first;
  const header = nodes.get('data-table').querySelector('thead').children[0].children[0].children[0].textContent;
  assert.match(header, /^new/);
});

test('empty pasted JSON prompts for input without clearing loaded data', () => {
  const { nodes } = loadUI();
  nodes.get('json-input').value = '[{"value":1}]';
  nodes.get('load-paste').emit('click');
  nodes.get('json-input').value = ' \n\t ';
  nodes.get('load-paste').emit('click');
  assert.equal(nodes.get('input-body').hidden, false);
  assert.match(nodes.get('status').textContent, /Paste JSON.*Parse JSON.*choose a JSON file/);
  assert.equal(nodes.get('status').classes.has('error'), true);
  assert.match(nodes.get('summary').textContent, /^1 records/);
  assert.equal(nodes.get('data-table').querySelector('tbody').children[0].children[0].textContent, '1');
  nodes.get('json-input').value = '{bad';
  nodes.get('load-paste').emit('click');
  assert.match(nodes.get('status').textContent, /^Invalid JSON:/);
});

test('wrap control toggles and timezone search orders choices by offset and name', () => {
  assert.match(html, /<button id="toggle-wrap"[^>]*aria-pressed="false"/);
  const { nodes } = loadUI();
  const table = nodes.get('data-table');
  const button = nodes.get('toggle-wrap');
  assert.equal(table.classes.has('wrap-cells'), false);
  button.emit('click');
  assert.equal(table.classes.has('wrap-cells'), true);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  button.emit('click');
  assert.equal(table.classes.has('wrap-cells'), false);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  const zones = nodes.get('timezone-list').children.map(option => option.textContent);
  assert.equal(zones[0], 'Original (UTC / Zulu)');
  assert.ok(zones.includes('(UTC+05:30) - Asia/Kolkata'));
  assert.ok(zones.includes('(UTC+00:00) - UTC'));
  assert.ok(zones.some(zone => zone.endsWith(' (Browser local)')));
  const offset = label => {
    const match = /^\(UTC([+-])(\d{2}):(\d{2})(?::(\d{2}))?\) - (.+)$/.exec(label);
    assert.ok(match, label);
    return { seconds: (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] || 0)), name: match[5] };
  };
  const sorted = zones.slice(1).map(offset);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i - 1].seconds < sorted[i].seconds ||
      (sorted[i - 1].seconds === sorted[i].seconds && sorted[i - 1].name.localeCompare(sorted[i].name) <= 0));
  }
  const search = nodes.get('timezone-search');
  search.value = 'utc+05:30';
  search.emit('input');
  assert.ok(nodes.get('timezone-list').children.length > 0);
  assert.ok(nodes.get('timezone-list').children.every(option => option.textContent.includes('UTC+05:30')));
  search.value = 'not-a-zone';
  search.emit('input');
  assert.equal(nodes.get('timezone-list').children[0].textContent, 'No matching timezones.');
  selectTimezone(nodes, 'Asia/Kolkata');
  assert.equal(nodes.get('timezone-selected').textContent, '(UTC+05:30) - Asia/Kolkata');
});

test('timezone selection persists and opening the menu clears the search', () => {
  const storage = new Map();
  const { nodes } = loadUI(storage);
  selectTimezone(nodes, 'Asia/Kolkata');
  const reopened = loadUI(storage).nodes;
  assert.equal(reopened.get('timezone-selected').textContent, '(UTC+05:30) - Asia/Kolkata');
  reopened.get('timezone-search').value = 'old query';
  reopened.get('timezone-picker').open = true;
  reopened.get('timezone-picker').emit('toggle');
  assert.equal(reopened.get('timezone-search').value, '');
  assert.ok(reopened.get('timezone-list').children.length > 1);
  assert.equal(reopened.get('timezone-list').children[0].textContent, '(UTC+05:30) - Asia/Kolkata');
  assert.equal(reopened.get('timezone-list').children[0].getAttribute('aria-pressed'), 'true');
  assert.equal(reopened.get('timezone-list').children[1].textContent, 'Original (UTC / Zulu)');
  reopened.get('timezone-search').value = 'New_York';
  reopened.get('timezone-search').emit('input');
  assert.ok(reopened.get('timezone-list').children.every(option => option.textContent.includes('New_York')));
});

test('timezone control appears only for supported timestamps in loaded records', () => {
  const { nodes } = loadUI();
  assert.match(html, /id="timezone-control" hidden/);
  const load = value => {
    nodes.get('json-input').value = JSON.stringify(value);
    nodes.get('load-paste').emit('click');
  };
  load([{ name: 'Example', count: 1768480245, timestamp: 'invalid' }]);
  assert.equal(nodes.get('timezone-control').hidden, true);
  load([{ nested: { events: [{ recorded: '2026-01-15T12:30:45Z' }] } }]);
  assert.equal(nodes.get('timezone-control').hidden, false);
  load([{ createdAt: '1768480245' }]);
  assert.equal(nodes.get('timezone-control').hidden, false);
  load([{ timestamp: 0 }]);
  assert.equal(nodes.get('timezone-control').hidden, true);
  load([{ createdDateTime: 't:2024-06-20T15:12:29.091Z' }]);
  assert.equal(nodes.get('timezone-control').hidden, false);
  load([{ name: 't:2024-06-20T15:12:29.091Z' }]);
  assert.equal(nodes.get('timezone-control').hidden, true);
  load([{ time: '2026-01-15T12:30:45Z' }]);
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('timezone-control').hidden, true);
});

test('timezone summary detects nested timezone fields and counts each record once', () => {
  const { isTimezoneColumn, summarizeTimezones, flattenRecord } = loadCore();
  for (const name of ['tz', 'siteTZ', 'timeZone', '["time zone"]', 'settings.time_zone',
    'timezone[0].name', 'tz.offset', 'utcOffset', 'gmt_offset']) {
    assert.equal(isTimezoneColumn(name), true, name);
  }
  for (const name of ['zone', 'zoneId', 'runtime', 'time', 'timezoneSettings.label', 'timestamp']) {
    assert.equal(isTimezoneColumn(name), false, name);
  }
  const rows = [
    flattenRecord({ tz: 'Asia/Kolkata', timeZone: 'Asia/Kolkata', settings: { 'time zone': ['UTC', 'UTC'] }, zone: 'HVAC' }),
    flattenRecord({ timezone: { name: 'Asia/Kolkata', offset: '+05:30' }, siteTZ: 'Unknown/Zone' }),
    flattenRecord({ timezone: null, tz: '' })
  ];
  const values = summarizeTimezones(rows, flattenRecord({ timeZone: 'UTC', tz: 'Browser/Local' }));
  const byName = new Map(values.map(value => [value.value, value]));
  assert.equal(byName.get('Asia/Kolkata').count, 2);
  assert.equal(byName.get('UTC').count, 1);
  assert.equal(byName.get('UTC').metadata, true);
  assert.equal(byName.get('Browser/Local').count, 0);
  assert.equal(byName.get('Browser/Local').metadata, true);
  assert.equal(byName.get('+05:30').count, 1);
  assert.equal(byName.get('Unknown/Zone').count, 1);
  assert.equal(byName.has('HVAC'), false);
});

test('detected timezone summary updates on load and clear independently of filters', () => {
  const { nodes } = loadUI();
  const load = value => {
    nodes.get('json-input').value = JSON.stringify(value);
    nodes.get('load-paste').emit('click');
  };
  load({ tz: 'UTC', data: [
    { tz: 'Asia/Kolkata', timezone: 'Asia/Kolkata', label: 'first' },
    { timezone: 'UTC', label: 'second' },
    { label: 'third' }
  ] });
  assert.equal(nodes.get('detected-timezones').hidden, false);
  assert.equal(nodes.get('timezone-control').hidden, true);
  assert.equal(nodes.get('detected-timezone-count').textContent, '(2)');
  const items = () => nodes.get('detected-timezone-list').children;
  assert.equal(items()[0].children[0].textContent, 'Asia/Kolkata');
  assert.equal(items()[0].children[1].textContent, ' - 1 record');
  assert.equal(items()[1].children[0].textContent, 'UTC');
  assert.equal(items()[1].children[1].textContent, ' - 1 record · dataset metadata');
  nodes.get('global-search').value = 'first';
  nodes.get('global-search').emit('input');
  assert.equal(items().length, 2);
  load([{ name: 'no timezone' }]);
  assert.equal(nodes.get('detected-timezones').hidden, true);
  assert.equal(items().length, 0);
  load([{ timezone: 'UTC' }]);
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('detected-timezones').hidden, true);
  assert.equal(items().length, 0);
});

test('compact toolbar keeps search information and actions together', () => {
  assert.match(html, /<div class="panel-heading">[\s\S]*?<h2 id="input-title">[\s\S]*?id="status"[\s\S]*?id="summary"[\s\S]*?id="file-input"[\s\S]*?id="load-paste"[\s\S]*?id="clear"[\s\S]*?id="toggle-input"/);
  assert.match(html, /<div class="search-line">[\s\S]*?id="global-search"[\s\S]*?id="result-count"[\s\S]*?<\/div>\s*<\/div>/);
  assert.match(html, /<p class="hint toolbar-note">Showing all rows can slow large datasets\.<\/p>/);
  assert.match(html, /\.toolbar-note\s*\{[^}]*flex:\s*0 0 100%/);
  assert.match(html, /id="clear-filters"[^>]*>Clear filters<\/button>/);
  assert.match(html, /id="export-xlsx"[^>]*>📥 Export Excel \(\.xlsx\)<\/button>/);
  assert.match(html, /id="export-csv"[^>]*>Export CSV<\/button>/);
  assert.doesNotMatch(html, /Export filtered (?:Excel|CSV)/);
  assert.match(html, /<textarea id="json-input" aria-label="Paste JSON"/);
  assert.match(html, /id="load-paste"[^>]*>Parse JSON<\/button>/);
  assert.match(html, /placeholder="Enter any valid JSON value\."/);
  const { nodes } = loadUI();
  nodes.get('clear').emit('click');
  assert.equal(nodes.get('status').textContent, 'Processed locally in your browser.');
  assert.match(html, /\.pagination \.page-actions\s*\{[^}]*align-items:\s*center/);
});

test('explorer renders dynamic columns safely and CSV exports all filtered rows', () => {
  assert.match(html, /td\.textContent = displayCell\(row\[column\], column\)/);
  assert.match(html, /state\.filtered\.map\(row => state\.columns\.map/);
  assert.match(html, /state\.filtered\.length/);
  assert.match(html, /selected\.records\.map\(flattenRecord\)/);
});
