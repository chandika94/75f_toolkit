const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const sources = ['scripts\\ccu_entity_search.js', 'tools\\remote_ccu_logs_analyzer.html',
    'tools\\ccu_logs_comparison.html'];
const entity = {
  id: '48638144-e52a-4b91-a2e7-40904b3403ee',
  dis: 'Clough Elementary-defaultSystemEquip-Equip Schedule Status',
  markers: ['point', 'writable', 'scheduleStatus', 'sp', 'system'],
  raw: {
    point: 'm:', writable: 'm:', scheduleStatus: 'm:', sp: 'm:', system: 'm:',
    dis: 'Clough Elementary-defaultSystemEquip-Equip Schedule Status',
    domainName: 'equipScheduleStatus', roomRef: 'SYSTEM', group: '99', kind: 'Str'
  },
  _searchText: 'Clough Elementary-defaultSystemEquip-Equip Schedule Status equipScheduleStatus scheduleStatus'
};

test('analyzer and comparison align entity search/category controls independently of count text', () => {
  for (const file of sources.slice(1)) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /class="filter-toolbar entity-filter-toolbar"/);
    assert.match(html, /class="entity-filter-search"/);
    assert.match(html, /class="entity-filter-category">\s*<select id="entityCategorySelect"/);
    assert.match(html, /\.entity-filter-toolbar\s*\{[^}]*align-items:\s*flex-start/);
    assert.match(html, /\.entity-filter-category\s*\{[^}]*flex-direction:\s*column/);
    assert.match(html, /\.entity-filter-category \.filter-select\s*\{[^}]*width:\s*100%/);
  }
  const comparison = fs.readFileSync(path.join(root, 'tools', 'ccu_logs_comparison.html'), 'utf8');
  assert.match(comparison, /\.entity-filter-category \.filter-select\s*\{[^}]*height:\s*36px/);
});

for (const source of sources) {
  test(`${source}: plain searches match exact fields/tags, not quoted values or substrings`, () => {
    const content = fs.readFileSync(path.join(root, source), 'utf8');
    const shared = content.slice(content.indexOf('function buildEntityReferenceQuery('),
      content.indexOf('function highlightEntitySearch(') < 0 ? undefined :
        content.indexOf('function highlightEntitySearch('));
    const ctx = vm.createContext({});
    vm.runInContext(shared, ctx);
    for (const query of ['schedule', 'Schedule', 'equipScheduleStatus', 'Clough',
      '99', 'Str', '"Schedule"', 'Schedule Status']) {
      assert.equal(ctx.matchesEntitySearch(entity, query), false, query);
    }
    for (const query of ['', 'point', 'writable', 'SYSTEM', 'scheduleStatus', 'SCHEDULESTATUS',
      'domainName', 'roomRef', 'scheduleStatus and point', 'point and not schedule',
      'domainName=="equipScheduleStatus"', 'dis=="Clough Elementary-defaultSystemEquip-Equip Schedule Status"',
      'roomRef==SYSTEM']) {
      assert.equal(ctx.matchesEntitySearch(entity, query), true, query);
    }
    assert.equal(ctx.matchesEntitySearch({raw:{schedule:'m:'}}, 'schedule'), true);
    assert.equal(ctx.matchesEntitySearch(entity, 'schedule or diag'), false);
    assert.equal(ctx.matchesEntitySearch(entity, 'schedule', 'schedule changed in Delta'), false);
    assert.equal(ctx.matchesEntitySearch(entity, 'dis=="other"'), false);
    assert.equal(ctx.matchesEntitySearch(entity, '==Clough'), true);
  });
}
