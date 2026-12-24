const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'remote_ccu_logs_analyzer.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('function parseCcuInfoData'));

const element = () => ({ style: {}, dataset: {}, innerHTML: '', textContent: '', classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {}, appendChild() {}, addEventListener() {}, insertAdjacentHTML() {}, querySelector: () => null, querySelectorAll: () => [] });
const nodes = { cfgTree: element(), cfgFilterStatus: element() };
const ctx = vm.createContext({
  console, setTimeout, clearTimeout, TextDecoder, TextEncoder, performance, URLSearchParams, location: { search: '' }, navigator: {},
  window: { addEventListener() {} }, localStorage: { getItem() {}, setItem() {}, removeItem() {} },
  document: { getElementById: id => nodes[id] || null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {},
    createElement: element, body: element(), documentElement: element() }
});
vm.runInContext(script, ctx);

// Synthetic dump: ids are short hex refs; nothing here is customer data.
const writable = (id, levels) => {
  const value = Array(17).fill(null), who = Array(17).fill(null), lastModifiedTime = Array(17).fill(null);
  for (const [level, v, w] of levels) { value[level - 1] = v; who[level - 1] = w; lastModifiedTime[level - 1] = 1797760000000; }
  return `WritableArray(Id=${id}, writablePoint=${JSON.stringify({ value, who, lastModifiedTime, duration: Array(17).fill(0) })})`;
};
const entity = (id, tags) => `HayStackEntity(Id=${id}, allEntries={@${id}={id:@${id} ${tags} siteRef:@a1}})`;
const zone = 'equipRef:@b2 floorRef:@c1 roomRef:@c2 ahuRef:@b1';
const dump = ['Entities',
  entity('a1', 'dis:"Demo" site'),
  entity('a2', 'dis:"CCU-A" ccu device'),
  entity('a3', 'dis:"CCU-B" ccu device'),
  entity('c1', 'dis:"Floor 1" floor'),
  entity('c2', 'dis:"Room 101" room floorRef:@c1'),
  entity('b1', 'dis:"Demo-SystemEquip" equip system ahu domainName:"dabStagedRtu" sourceModelVersion:"1.3.0" ccuRef:@a2 floorRef:@SYSTEM roomRef:@SYSTEM'),
  entity('b2', 'dis:"Demo-VAV-1001" equip zone vav profile:"vavReheat" domainName:"vavReheat" sourceModelVersion:"2.1.0" group:"1001" ahuRef:@b1 floorRef:@c1 roomRef:@c2'),
  entity('b3', 'dis:"Demo-VAV-1002" equip zone vav domainName:"vavReheat" sourceModelVersion:"2.0.4" group:"1002" ahuRef:@b1 floorRef:@c1 roomRef:@c2'),
  entity('e8', 'dis:"Demo-VAV-1002-zonePriority" point writable config enum:"none,low,normal,high" equipRef:@b3 floorRef:@c1 roomRef:@c2'),
  entity('d1', 'dis:"SN-1001" device smartnode addr:"1001" equipRef:@b2 floorRef:@c1 roomRef:@c2'),
  entity('e1', 'dis:"Demo-SystemEquip-conditioningMode" point writable config enum:"off,auto,coolonly,heatonly" equipRef:@b1 ccuRef:@a2 floorRef:@SYSTEM roomRef:@SYSTEM'),
  entity('e2', `dis:"Demo-VAV-1001-zonePriority" point writable config enum:"none,low,normal,high" ${zone}`),
  entity('e3', `dis:"Demo-VAV-1001-damperType" point writable config enum:"0-10V=0,MAT=2,Belimo=3" ${zone}`),
  entity('e4', `dis:"Demo-VAV-1001-damperSize" point writable config unit:"inch" ${zone}`),
  entity('e5', `dis:"Demo-VAV-1001-reheatType" point writable config enum:"none,analog" ${zone}`),
  entity('e6', 'dis:"SN-1001-thermistor1Type" point writable config enum:"10K Type 2=0,Generic 0-10V=2" deviceRef:@d1 equipRef:@b2 floorRef:@c1 roomRef:@c2'),
  entity('e7', `dis:"Demo-VAV-1001-desiredTemp" point writable sp temp ${zone}`),
  '', 'Writable Arrays',
  writable('e1', [[8, 1, 'ccu_installer'], [17, 0, 'Default']]),
  writable('e2', [[17, 3, 'Default']]),
  writable('e3', [[8, 2, 'facilisight'], [17, 0, 'Default']]),
  writable('e4', [[17, 8, 'Default']]),
  writable('e6', [[17, 2, 'Default']]),
  writable('e7', [[8, 72, 'user'], [17, 70, 'Default']]),
  writable('e8', [[17, 1, 'Default']])
].join('\n');
const parsed = ctx.parseEntitySection(dump, 'Renatus_Entity_Writable.txt').parsed;
const model = ctx.buildConfigDetails(parsed);
const tree = node => [...node.children.values()];
const byName = name => model.points.find(point => point.name === name && point.equip?.dis !== 'Demo-VAV-1002');

test('only config-marker points are collected, valued from the active writable-array level', () => {
  assert.equal(model.totals.points, 7);
  assert.equal(byName('desiredTemp'), undefined);
  assert.equal([...model.points.map(point => point.name)].sort().join(), 'conditioningMode,damperSize,damperType,reheatType,thermistor1Type,zonePriority,zonePriority');
  const mode = byName('conditioningMode').value;
  assert.equal(mode.value, '1');
  assert.equal(mode.level, 8);
  assert.equal(mode.who, 'ccu_installer');
  assert.equal(mode.changed, true);
  assert.equal(byName('zonePriority').value.level, 17);
  assert.equal(byName('zonePriority').value.changed, false);
  assert.equal(byName('reheatType').value.source, 'none');
  assert.deepEqual({ ...model.totals }, { points: 7, changed: 2, noValue: 1, enums: 6, equips: 3, devices: 1 });
});

test('enum values resolve to both the index and the enum value, including explicit indexes', () => {
  assert.equal(byName('conditioningMode').value.enumIndex, 1);
  assert.equal(byName('conditioningMode').value.enumLabel, 'auto');
  assert.equal(byName('damperType').value.enumLabel, 'MAT');
  assert.equal(byName('thermistor1Type').value.enumLabel, 'Generic 0-10V');
  assert.equal(byName('damperSize').value.options, null);
  assert.equal(JSON.stringify(byName('damperType').value.options.map(option => [option.index, option.label])), '[[0,"0-10V"],[2,"MAT"],[3,"Belimo"]]');
});

test('points are grouped CCU → Floor → Room → Equip → Device using refs, with ahuRef resolving the CCU', () => {
  const ccus = tree(model.root);
  assert.equal(JSON.stringify(ccus.map(node => [node.kind, node.label])), '[["ccu","CCU-A"]]');
  const systemEquip = tree(ccus[0]).find(node => node.kind === 'equip');
  const floor = tree(ccus[0]).find(node => node.kind === 'floor');
  assert.equal(tree(ccus[0]).length, 2);
  assert.equal(systemEquip.kind, 'equip');
  assert.equal(systemEquip.label, 'Demo-SystemEquip');
  assert.equal(floor.label, 'Floor 1');
  const [room] = tree(floor);
  assert.equal(room.label, 'Room 101');
  const equip = tree(room).find(node => node.label === 'Demo-VAV-1001');
  assert.equal(equip.label, 'Demo-VAV-1001');
  assert.equal(equip.ahu.dis, 'Demo-SystemEquip');
  assert.equal(equip.points.map(point => point.name).join(), 'zonePriority,damperType,damperSize,reheatType');
  const [device] = tree(equip);
  assert.equal(device.kind, 'device');
  assert.equal(device.points.map(point => point.name).join(), 'thermistor1Type');
  assert.equal(ccus[0].total, 7);
  assert.equal(equip.total, 5);
  assert.equal(equip.changed, 1);
});

test('the configuration pane starts collapsed, offers expand/collapse all and shows enum index and value', () => {
  vm.runInContext("currentParsedDoc = {sections:{Renatus_Entity:{parsed:__parsed}, Config_Details:{}}}; configDetailsState = {query:'', changedOnly:false};",
    Object.assign(ctx, { __parsed: parsed }));
  const pane = {};
  ctx.renderConfigDetailsPane(pane, vm.runInContext('currentParsedDoc.sections.Config_Details', ctx));
  assert.match(pane.innerHTML, /onclick="setConfigViewOpen\(true\)">Expand all</);
  assert.match(pane.innerHTML, /onclick="setConfigViewOpen\(false\)">Collapse all</);
  assert.match(pane.innerHTML, /data-config-view="tree" onclick="setConfigPref\('view', 'tree'\)">Hierarchy tree</);
  assert.match(pane.innerHTML, /data-config-view="tables" onclick="setConfigPref\('view', 'tables'\)">Tables</);
  const markup = nodes.cfgTree.innerHTML;
  assert.doesNotMatch(markup, /<details class="cfg-node[^"]*" open>/);
  assert.equal((markup.match(/<details class="cfg-node /g) || []).length, 7);
  assert.match(markup, /<span class="cfg-enum-index">1<\/span><span class="cfg-enum-label">auto<\/span>/);
  assert.match(markup, /<span class="cfg-enum-index">2<\/span><span class="cfg-enum-label">MAT<\/span>/);
  assert.match(markup, /No value in writable array/);
  assert.match(markup, /Served by <b>Demo-SystemEquip<\/b>/);
  assert.ok(markup.indexOf('CCU</span>') < markup.indexOf('Floor</span>'));
  assert.ok(markup.indexOf('Floor</span>') < markup.indexOf('Room</span>'));
  assert.ok(markup.indexOf('Room</span>') < markup.indexOf('Equip</span>\n      <span class="cfg-label">Demo-VAV-1001'));
  assert.equal(nodes.cfgFilterStatus.textContent, '7 config points');
});

test('search and the changed-only filter narrow the tree and open the matching branches', () => {
  vm.runInContext("configDetailsState = {query:'mat', changedOnly:false}; renderConfigTree();", ctx);
  let markup = nodes.cfgTree.innerHTML;
  assert.match(markup, /damperType/);
  assert.doesNotMatch(markup, /zonePriority/);
  assert.match(markup, /<details class="cfg-node cfg-equip" open>/);
  assert.equal(nodes.cfgFilterStatus.textContent, '1 of 7 config points match');
  vm.runInContext("configDetailsState = {query:'', changedOnly:true}; renderConfigTree();", ctx);
  markup = nodes.cfgTree.innerHTML;
  assert.match(markup, /conditioningMode/);
  assert.match(markup, /damperType/);
  assert.doesNotMatch(markup, /damperSize/);
  assert.equal(nodes.cfgFilterStatus.textContent, '2 of 7 config points match');
  vm.runInContext("configDetailsState = {query:'', changedOnly:false};", ctx);
});

test('the Configuration section is derived from entity data and listed after Renatus Entities', () => {
  assert.match(script, /'Config_Details': \{ name: 'Configuration', icon: '🧩', badgeType: 'points' \}/);
  assert.match(script, /'Renatus_Entity',\r?\n  'Config_Details',\r?\n  'BACnet_Config',/);
  assert.match(script, /if \(doc\.sections\['Renatus_Entity'\]\?\.parsed\?\.entities\?\.some\(isConfigEntity\)\) \{\r?\n\s+doc\.sections\['Config_Details'\] = \{ name: 'Config_Details', type: 'configDetails', entries: \{\}, derivedFromEntities: true \};/);
  assert.match(script, /\} else if \(key === 'Config_Details'\) \{\r?\n\s+renderConfigDetailsPane\(paneEl, secData\);/);
  // The cached model stays out of "Export JSON" (non-enumerable).
  assert.deepEqual(Array.from(vm.runInContext('Object.keys(currentParsedDoc.sections.Config_Details)', ctx)), []);
  assert.ok(vm.runInContext('currentParsedDoc.sections.Config_Details._configModel.totals.points', ctx) === 7);
});

const tables = ctx.buildConfigTables(model);
const vavTable = tables.find(table => table.key === 'vavReheat');
const run = code => vm.runInContext(code, ctx);
nodes.cfgTables = element();

test('tables view builds one table per equip profile with Node Address and Profile first', () => {
  assert.equal(tables.map(table => table.key).join(), 'dabStagedRtu,vavReheat');
  assert.equal([...vavTable.rows.values()].map(row => `${row.name}|${row.address}|${row.profile}|${row.version}`).sort().join(),
    'Demo-VAV-1001|1001|vavReheat|2.1.0,Demo-VAV-1002|1002|vavReheat|2.0.4');
  assert.equal([...vavTable.params.keys()].join(), 'zonePriority,damperType,damperSize,reheatType,device:thermistor1Type');
  const layout = ctx.configTableLayout(vavTable);
  assert.equal(layout.order.join(), '__address,__profile,zonePriority,damperType,damperSize,reheatType,device:thermistor1Type');
  assert.equal(layout.transposed, false);
  const row = vavTable.rows.get('b2');
  assert.equal(ctx.renderConfigTableCell(row, '__address'), '1001');
  assert.match(ctx.renderConfigTableCell(row, '__profile'), /vavReheat <span class="cfg-version">v2\.1\.0<\/span>/);
  assert.match(ctx.renderConfigTableCell(row, 'damperType'), /<span class="cfg-dot"[^>]*><\/span><span class="cfg-t-idx">2<\/span><span class="cfg-t-label ">MAT<\/span>/);
  assert.match(ctx.renderConfigTableCell(vavTable.rows.get('b3'), 'damperType'), /<span class="cfg-muted">-<\/span>/);
});

test('arranged, hidden, sorted and transposed layouts are saved per profile and restored', () => {
  run("currentParsedDoc = {sections:{Renatus_Entity:{parsed:__parsed}, Config_Details:{}}}; configDetailsState = {query:'', changedOnly:false}; configLayouts = new Map();");
  run("setConfigPref('view', 'tables')");
  assert.equal(run('configPrefs().view'), 'tables');
  run("openConfigTableEditor('vavReheat')");
  run("configEditorReorder(configEditDraft.order.indexOf('damperSize'), 2); configEditorToggle(configEditDraft.order.indexOf('reheatType'), false); saveConfigTableEditor();");
  run("toggleConfigTableSort('vavReheat', 'zonePriority'); toggleConfigTableSort('vavReheat', 'zonePriority'); toggleConfigTableTranspose('dabStagedRtu');");
  const saved = run("configLayouts.get('table:vavReheat')");
  assert.equal(saved.order.join(), '__address,__profile,damperSize,zonePriority,damperType,reheatType,device:thermistor1Type');
  assert.equal(Array.from(saved.hidden).join(), 'reheatType');
  assert.equal(JSON.stringify(saved.sort), '{"key":"zonePriority","dir":"desc"}');
  assert.equal(run("configLayouts.get('table:dabStagedRtu').transposed"), true);
  // Restored layouts drive the rendered tables (rows sorted by zonePriority desc: 1001 = 3, 1002 = 1).
  run('renderConfigTables()');
  const markup = nodes.cfgTables.innerHTML;
  const vavMarkup = markup.slice(markup.indexOf('data-config-table="vavReheat"'));
  assert.ok(vavMarkup.indexOf('Node Address') < vavMarkup.indexOf('damperSize') && vavMarkup.indexOf('damperSize') < vavMarkup.indexOf('zonePriority'));
  assert.doesNotMatch(vavMarkup, />reheatType</);
  assert.ok(vavMarkup.indexOf('Demo-VAV-1001') < vavMarkup.indexOf('Demo-VAV-1002'));
  assert.match(markup, /<table class="cfg-grid transposed">/);
  assert.match(vavMarkup, /<tr class="cfg-group-row"><td colspan="\d+">Floor 1 &gt; CCU-A<\/td><\/tr>/);
  run("setConfigPref('hierarchy', false); renderConfigTables();");
  assert.doesNotMatch(nodes.cfgTables.innerHTML, /cfg-group-row/);
  // Reset to default restores the original order and shows everything.
  run("openConfigTableEditor('vavReheat'); configEditorBulk('reset'); saveConfigTableEditor();");
  assert.equal(run("configLayouts.get('table:vavReheat').order.join()"), '__address,__profile,zonePriority,damperType,damperSize,reheatType,device:thermistor1Type');
  assert.equal(run("configLayouts.get('table:vavReheat').hidden.length"), 0);
  run("setConfigPref('hierarchy', true); setConfigPref('view', 'tree');");
});

test('CSV export follows the arranged layout with enum index and value', () => {
  run("configLayouts = new Map(); configDetailsState = {query:'', changedOnly:false};");
  const csv = ctx.buildConfigTableCsv(vavTable).split('\r\n');
  assert.equal(csv[0], 'Floor > CCU,Equip,Node Address,Profile,zonePriority,damperType,damperSize,reheatType,thermistor1Type (device)');
  assert.equal(csv[1], 'Floor 1 > CCU-A,Demo-VAV-1001,1001,vavReheat v2.1.0,3 (high),2 (MAT),8,,2 (Generic 0-10V)');
  assert.equal(csv[2], 'Floor 1 > CCU-A,Demo-VAV-1002,1002,vavReheat v2.0.4,1 (low),,,,');
});
