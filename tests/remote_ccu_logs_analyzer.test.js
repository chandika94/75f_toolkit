const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'remote_ccu_logs_analyzer.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('function parseCcuInfoData'));
assert.ok(script);
const ctx = vm.createContext({ console, TextEncoder });
for (const name of ['finalizeValue', 'formatBytes', 'formatDurationMs', 'formatEntityDuration', 'parseRebootData',
  'renderRebootPane', 'filterRebootTable', 'showCycleDetails', 'setupRebootChartTooltip', 'renderRebootCharts', 'parseCcuInfoData', 'escapeHtml', 'renderCcuTabletInfoSection',
  'hasBacnetData', 'bacnetText', 'bacnetRef', 'buildBacnetGroups', 'bacnetGroupLocation', 'bacnetLocationKey', 'bacnetExportRows', 'getFilteredEntities',
  'setBacnetObjectsExpanded', 'scrollToBacnetObjectsTop', 'renderBacnetObjectsPanel', 'renderBacnetObjects',
  'escapeXml', 'colIndexToLetter', 'createZip', 'sanitizeSheetName', 'makeUniqueSheetNames', 'buildWorksheetXml', 'buildMultiSheetXlsxFile']) {
  const start = script.indexOf(`function ${name}(`);
  const end = script.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name);
  vm.runInContext(script.slice(start, end), ctx);
}

test('reboot durations are formatted in milliseconds across summary, table and details', () => {
  const parsed = ctx.parseRebootData([
    '1 - Reboot Started: 2026-04-06 23:01:05',
    '2 - Reboot Completed: 2026-04-06 23:01:36',
    '3 - Reboot Started: 2026-04-07 23:01:05',
    '4 - Reboot Completed: 2026-04-07 23:03:10',
    '5 - Reboot Started: 2026-04-08 23:01:05'
  ].join('\n'));
  const table = {};
  const count = {};
  const pane = {};
  let modalContent = '';
  ctx.currentParsedDoc = { sections: { rebootDataCache: { parsed } } };
  ctx.document = { getElementById: id => id === 'rebootTableBody' ? table : id === 'rebootFilterCount' ? count : null };
  ctx.formatDateFriendly = () => 'date';
  ctx.setTimeout = () => {};
  ctx.openModal = (_, content) => { modalContent = content; };
  ctx.renderRebootPane(pane, { parsed });
  assert.match(pane.innerHTML, /Periodic Reboot Cycles & History/);
  assert.match(pane.innerHTML, /Range: 31s - 2m 5s/);
  assert.match(pane.innerHTML, /Fastest: 31s/);
  assert.match(pane.innerHTML, /Longest: 2m 5s/);
  assert.match(table.innerHTML, />31s<\/td>/);
  assert.match(table.innerHTML, />2m 5s<\/td>/);
  assert.match(table.innerHTML, />—<\/td>/);
  ctx.showCycleDetails(1);
  assert.match(modalContent, /31s \(31 seconds\)/);
  ctx.showCycleDetails(2);
  assert.match(modalContent, /2m 5s \(125 seconds\)/);
  ctx.showCycleDetails(3);
  assert.match(modalContent, /Duration:<\/span><span class="info-value">N\/A/);
  assert.equal(ctx.formatDurationMs(0), '0s');
  assert.equal(ctx.formatDurationMs(3600000), '60m 0s');
  assert.equal(ctx.formatEntityDuration(125), '2m 5s');
  assert.equal(ctx.formatEntityDuration(0), 'Indefinite (0s)');
});

test('reboot charts expose accessible hover targets and tooltips for each plotted cycle', () => {
  const parsed = ctx.parseRebootData([
    '1 - Reboot Started: 2026-04-06 23:01:05',
    '2 - Reboot Completed: 2026-04-06 23:01:36',
    '3 - Reboot Started: 2026-04-07 23:01:05',
    '4 - Reboot Completed: 2026-04-07 23:03:10'
  ].join('\n'));
  const chart = () => {
    const tooltip = { hidden: true, style: {}, offsetWidth: 100, offsetHeight: 25 };
    const parentElement = { clientWidth: 500, clientHeight: 240, querySelector: () => tooltip, getBoundingClientRect: () => ({ left: 10, top: 20 }) };
    return { clientWidth: 468, clientHeight: 208, parentElement, tooltip, addEventListener() {}, removeEventListener() {} };
  };
  const duration = chart(), interval = chart();
  ctx.currentParsedDoc = { sections: { rebootDataCache: { parsed } } };
  ctx.document = { getElementById: id => id === 'rebootDurationSvg' ? duration : interval };
  ctx.renderRebootCharts();
  assert.equal((duration.innerHTML.match(/class="chart-hit-target"/g) || []).length, 2);
  assert.equal((interval.innerHTML.match(/class="chart-hit-target"/g) || []).length, 1);
  assert.match(duration.innerHTML, /data-tooltip="Cycle #1: 31s"/);
  assert.match(interval.innerHTML, /data-tooltip="Cycle #2: 1\.0 days/);
  const target = { getAttribute: () => 'Cycle #1: 31s', getBoundingClientRect: () => ({ left: 20, top: 30, width: 40, height: 100 }) };
  duration.rebootTooltipHandlers.pointermove({ target, clientX: 490, clientY: 250 });
  assert.equal(duration.tooltip.textContent, 'Cycle #1: 31s');
  assert.equal(duration.tooltip.hidden, false);
  assert.equal(duration.tooltip.style.left, '400px');
  assert.equal(duration.tooltip.style.top, '215px');
  duration.rebootTooltipHandlers.pointerleave();
  assert.equal(duration.tooltip.hidden, true);
  duration.rebootTooltipHandlers.focusin({ target });
  assert.equal(duration.tooltip.hidden, false);
  duration.rebootTooltipHandlers.focusout();
  assert.equal(duration.tooltip.hidden, true);
});

test('CCU information keeps numeric-looking tablet fields searchable and identifiers intact', () => {
  const parsed = ctx.parseCcuInfoData([
    'Tablet Serial Number: 001234567890123456789',
    'Kernel Version: 123',
    'Build Number: 0042',
    'SELinux Status: false',
    'Hardware Chipset: 99',
    'Build Type: 0'
  ].join('\n'));
  assert.equal(parsed.tabletInfo.serialNumber, '001234567890123456789');
  assert.equal(parsed.summary.serialNumber, '001234567890123456789');
  assert.equal(parsed.entries['Tablet Serial Number'], '001234567890123456789');
  assert.equal(parsed.entries['Kernel Version'], 123);
  assert.equal(parsed.tabletInfo.buildNumber, '0042');
  assert.equal(parsed.tabletInfo.selinuxStatus, 'false');
  const markup = ctx.renderCcuTabletInfoSection(parsed.tabletInfo, parsed.summary);
  assert.match(markup, /data-search="001234567890123456789"/);
  assert.match(markup, /data-search="false"/);
  assert.match(markup, /data-search="99"/);
});

test('BACnet groups use equipment references, preserve zero identifiers and retain unmatched objects', () => {
  const entities = [
    { id: '@room', dis: 'Room One', category: 'room', raw: {} },
    { id: '@one', dis: 'Device One', roomRef: 'r:@room', raw: { bacnetType: 's:device', bacnetId: 0 } },
    { id: '@two', dis: 'Device Two', raw: { bacnetType: 'device', bacnetId: 2 } },
    { id: '@point', dis: 'Point', equipRef: 'r:@ONE', raw: { bacnetId: 0, bacnetType: 'analogInput', lastModifiedDateTime: '2026-01-01', lastModifiedBy: 'Operator', domainName: 'example', minVal: 0, maxVal: 100, incrementVal: 0.5, group: 'control', unit: 'C' } },
    { id: '@lost', dis: 'Unmatched', equipRef: '@missing', raw: { bacnetId: 42 } },
    { id: '@typed', dis: 'Type only', raw: { bacnetType: 'binaryInput' } },
    { id: '@other', raw: { bacnetId: null } }
  ];
  const groups = ctx.buildBacnetGroups(entities);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].objects[0].id, '@point');
  assert.equal(groups[0].room.dis, 'Room One');
  assert.equal(groups[1].room, null);
  assert.equal(groups[1].objects.length, 0);
  assert.equal(groups[2].objects.length, 2);
  const rows = ctx.bacnetExportRows(groups);
  assert.equal(rows.length, 6);
  assert.equal(rows[1][6], '0');
  assert.equal(rows[2][6], '0');
  assert.equal(rows[2][9], 'Operator');
  assert.deepEqual(Array.from(rows[2].slice(10, 16)), ['example', '0', '100', '0.5', 'control', 'C']);
  assert.equal(rows[4][2], 'Unassigned');
  vm.runInContext("let entityPaginationState = { entities: { search: '', category: 'bacnet' } };", ctx);
  assert.equal(ctx.getFilteredEntities({ entities }).length, 5);
  assert.equal(ctx.hasBacnetData(entities[6]), false);
});

test('BACnet grouping does not assign objects to ambiguous duplicate device ids', () => {
  const groups = ctx.buildBacnetGroups([
    { id: '@same', dis: 'First', raw: { bacnetType: 'device' } },
    { id: '@same', dis: 'Second', raw: { bacnetType: 'device' } },
    { id: '@point', equipRef: '@same', raw: { bacnetId: 1 } }
  ]);
  assert.equal(groups[0].objects.length, 0);
  assert.equal(groups[1].objects.length, 0);
  assert.equal(groups[2].objects[0].id, '@point');
});

test('BACnet header counts rooms, equipment and objects independently of selection', () => {
  const entities = [
    { id: '@room', dis: 'Room', category: 'room', raw: { bacnetType: 'device' } },
    { id: '@equip', dis: 'Equipment', category: 'equip', roomRef: '@room', raw: { bacnetType: 'device' } },
    { id: '@system', dis: 'System', category: 'equip', raw: { bacnetType: 'device' } },
    { id: '@point', equipRef: '@equip', raw: { bacnetId: 0 } },
    { id: '@orphan', equipRef: '@missing', raw: { bacnetType: 'analogInput' } },
    { id: '@other', raw: {} }
  ];
  ctx.currentParsedDoc = { sections: { Renatus_Entity: { parsed: { entities } } } };
  let markup = ctx.renderBacnetObjectsPanel();
  assert.match(markup, /1 rooms/);
  assert.match(markup, /2 equipment/);
  assert.match(markup, /2 objects/);
  assert.match(markup, /0 CCU/);
  assert.doesNotMatch(markup, /3 devices/);
  ctx.currentParsedDoc = null;
  markup = ctx.renderBacnetObjectsPanel();
  assert.match(markup, /0 rooms/);
  assert.match(markup, /0 equipment/);
  assert.match(markup, /0 objects/);
  assert.match(markup, /0 CCU/);
});

test('BACnet system profiles resolve CCU references and report distinct CCUs and profiles', () => {
  const entities = [
    { id: '@ccu1', dis: 'CCU <One>', category: 'ccu', raw: {} },
    { id: '@ccu2', dis: 'CCU Two', category: 'ccu', raw: {} },
    { id: '@system1', dis: 'System One', category: 'equip', roomRef: '@SYSTEM', raw: { bacnetType: 'device', ccuRef: 'r:@ccu1', domainName: 'Profile & One', sourceModelVersion: '1.0' } },
    { id: '@system2', dis: 'System Two', category: 'equip', roomRef: 'r:@SYSTEM', raw: { bacnetType: 'device', ccuRef: '@ccu1', domainName: 'Profile & One', sourceModelVersion: '1.0' } },
    { id: '@system3', dis: 'System Three', category: 'equip', roomRef: '@SYSTEM', raw: { bacnetType: 'device', ccuRef: '@ccu2', domainName: 'Other', sourceModelVersion: '2' } },
    { id: '@point1', equipRef: '@system1', raw: { bacnetId: 1 } },
    { id: '@point2', equipRef: '@system2', raw: { bacnetId: 2 } }
  ];
  const container = {};
  const select = { value: 'all' };
  ctx.currentParsedDoc = { sections: { Renatus_Entity: { parsed: { entities } } } };
  ctx.document = { getElementById: id => id === 'bacnetObjectsBody' ? container : select };
  const groups = ctx.buildBacnetGroups(entities);
  assert.equal(ctx.bacnetGroupLocation(groups[0]), 'CCU: CCU <One>');
  assert.equal(ctx.bacnetExportRows(groups)[1][0], 'CCU: CCU <One>');
  assert.match(ctx.renderBacnetObjectsPanel(), /2 CCU/);
  ctx.renderBacnetObjects();
  assert.match(container.innerHTML, /CCU: CCU &lt;One&gt;/);
  assert.match(container.innerHTML, /2 equipment.*2 objects.*Profile: Profile &amp; One \| Version: 1\.0<\/span>/);
  assert.match(container.innerHTML, /CCU: CCU Two/);
  assert.doesNotMatch(container.innerHTML, /Unresolved room: @SYSTEM/);
  select.value = '0';
  ctx.renderBacnetObjects();
  assert.match(container.innerHTML, /1 equipment.*1 objects.*Profile: Profile &amp; One \| Version: 1\.0<\/span>/);
  assert.doesNotMatch(container.innerHTML, /CCU Two/);
  entities[2].raw.ccuRef = '@missing';
  assert.equal(ctx.bacnetGroupLocation(ctx.buildBacnetGroups(entities)[0]), 'CCU (unresolved: @missing)');
});

test('BACnet devices retain their room hierarchy and unresolved room references', () => {
  const groups = ctx.buildBacnetGroups([
    { id: '@room', dis: 'Room', category: 'room', raw: { bacnetType: 'device', bacnetId: 1 } },
    { id: '@equip', dis: 'Equipment', category: 'equip', roomRef: '@room', raw: { bacnetType: 'device', bacnetId: 2 } },
    { id: '@point', dis: 'Point', equipRef: '@equip', raw: { bacnetType: 'analogInput', bacnetId: 3 } },
    { id: '@missing', dis: 'Other equipment', roomRef: '@missing-room', raw: { bacnetType: 'device', bacnetId: 4 } },
    { id: '@system', dis: 'System', raw: { bacnetType: 'device', bacnetId: 5 } }
  ]);
  assert.equal(groups[0].room, groups[0].device);
  assert.equal(groups[1].room, groups[0].device);
  assert.equal(groups[1].objects[0].id, '@point');
  const rows = ctx.bacnetExportRows(groups);
  assert.equal(rows[3][0], 'Room');
  assert.equal(rows[3][2], 'Equipment');
  assert.equal(rows[4][0], 'Unresolved room');
  assert.equal(rows[4][1], '@missing-room');
  assert.equal(rows[5][0], '');
});

test('BACnet room headers count displayed equipment and objects without counting device rows', () => {
  const entities = [
    { id: '@room', dis: 'Room One', category: 'room', raw: { bacnetType: 'device' } },
    { id: '@room2', dis: 'Room Two', category: 'room', raw: { bacnetType: 'device' } },
    { id: '@equip1', dis: 'Equip One', category: 'equip', roomRef: '@room', raw: { bacnetType: 'device', domainName: 'Profile A', sourceModelVersion: '1' } },
    { id: '@equip2', dis: 'Equip Two', category: 'equip', roomRef: '@room', raw: { bacnetType: 'device', domainName: 'Profile B', sourceModelVersion: '2' } },
    { id: '@point1', equipRef: '@equip1', raw: { bacnetId: 0 } },
    { id: '@point2', equipRef: '@equip2', raw: { bacnetType: 'analogInput' } },
    { id: '@point3', equipRef: '@room', raw: { bacnetId: 3 } },
    { id: '@orphan', equipRef: '@missing', raw: { bacnetId: 4 } }
  ];
  const container = {};
  const select = { value: 'all' };
  ctx.currentParsedDoc = { sections: { Renatus_Entity: { parsed: { entities } } } };
  ctx.document = { getElementById: id => id === 'bacnetObjectsBody' ? container : select };
  const header = name => container.innerHTML.match(new RegExp(`<summary[^>]*><span class="card-title">${name}</span>[\\s\\S]*?</summary>`))[0];
  ctx.renderBacnetObjects();
  assert.match(header('Room One'), /2 equipment.*3 objects/);
  assert.match(header('Room One'), /Profile: Profile A \| Version: 1<\/span>/);
  assert.match(header('Room One'), /Profile: Profile B \| Version: 2<\/span>/);
  assert.match(header('Room Two'), /0 equipment.*0 objects/);
  assert.match(header('Unassigned objects'), /0 equipment.*1 objects/);
  select.value = '2';
  ctx.renderBacnetObjects();
  assert.match(header('Room One'), /1 equipment.*1 objects/);
  assert.doesNotMatch(header('Room One'), /Profile B/);
  assert.doesNotMatch(container.innerHTML, /Room Two/);
});

test('BACnet controls expand only displayed branches and scroll to the panel below sticky navigation', () => {
  const branches = [{ open: true }, { open: true }, { open: true }];
  const panel = { getBoundingClientRect: () => ({ top: 400 }) };
  const nav = { getBoundingClientRect: () => ({ height: 60 }) };
  let scrolled;
  ctx.document = {
    getElementById: id => id === 'bacnetObjectsBody' ? { querySelectorAll: selector => {
      assert.equal(selector, 'details');
      return branches;
    } } : panel,
    querySelector: () => nav
  };
  ctx.getComputedStyle = () => ({ position: 'sticky' });
  ctx.window = { scrollY: 100, scrollTo: options => { scrolled = options; } };
  ctx.setBacnetObjectsExpanded(false);
  assert.ok(branches.every(branch => !branch.open));
  ctx.setBacnetObjectsExpanded(true);
  assert.ok(branches.every(branch => branch.open));
  ctx.scrollToBacnetObjectsTop();
  assert.equal(scrolled.top, 432);
  assert.equal(scrolled.behavior, 'smooth');
  ctx.getComputedStyle = () => ({ position: 'static' });
  ctx.scrollToBacnetObjectsTop();
  assert.equal(scrolled.top, 492);
});

test('BACnet hierarchy uses uncapped tables and a responsive toolbar', () => {
  assert.match(html, /#bacnetObjectsBody \.bacnet-object-table\s*\{[^}]*max-height:\s*none;[^}]*overflow-x:\s*auto/);
  assert.match(html, /#bacnetObjectsPanel\s*\{[^}]*overflow:\s*visible/);
  assert.match(html, /class="bacnet-toolbar-field"[\s\S]*?id="bacnetDeviceSelect"[\s\S]*?class="bacnet-toolbar-actions"/);
  assert.match(html, /\.bacnet-toolbar-actions\s*\{[^}]*margin-left:\s*auto/);
  assert.match(html, /class="bacnet-scroll-top"[\s\S]*?scrollToBacnetObjectsTop/);
});

test('BACnet Excel export includes all rows or only the selected device without a network library', async () => {
  const start = script.indexOf('function exportBacnetExcel(');
  const end = script.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);
  vm.runInContext('let currentParsedDoc;', ctx);
  vm.runInContext(script.slice(start, end), ctx);
  const entities = [
    { id: '@one', dis: 'One', raw: { bacnetType: 'device', bacnetId: 1 } },
    { id: '@point', dis: 'Point', equipRef: '@one', raw: { bacnetType: 'analogInput', bacnetId: 0 } },
    { id: '@two', dis: 'Two', raw: { bacnetType: 'device', bacnetId: 2 } }
  ];
  ctx.currentEntities = entities;
  vm.runInContext("currentParsedDoc = { sections: { Renatus_Entity: { parsed: { entities: currentEntities } } } };", ctx);
  let value = 'all';
  let blob;
  let fileName;
  ctx.document = { getElementById: () => ({ value }), createElement: () => ({
    set href(v) {}, set download(v) { fileName = v; }, click() {}
  }) };
  ctx.showToast = () => {};
  ctx.Blob = Blob;
  ctx.URL = { createObjectURL: data => { blob = data; return 'blob:local'; }, revokeObjectURL() {} };
  ctx.setTimeout = () => {};
  const worksheet = async () => {
    const bytes = Buffer.from(await blob.arrayBuffer());
    let offset = 0;
    while (bytes.readUInt32LE(offset) === 0x04034b50) {
      const size = bytes.readUInt32LE(offset + 18);
      const nameLength = bytes.readUInt16LE(offset + 26);
      const extraLength = bytes.readUInt16LE(offset + 28);
      const name = bytes.toString('utf8', offset + 30, offset + 30 + nameLength);
      const dataStart = offset + 30 + nameLength + extraLength;
      if (name === 'xl/worksheets/sheet1.xml') return bytes.toString('utf8', dataStart, dataStart + size);
      offset = dataStart + size;
    }
    assert.fail('Worksheet not found');
  };
  await ctx.exportBacnetExcel();
  let xml = await worksheet();
  assert.equal((xml.match(/<row /g) || []).length, 4);
  assert.match(xml, /incrementVal/);
  assert.match(xml, /Point/);
  assert.equal(fileName, 'bacnet_objects.xlsx');
  value = '1';
  await ctx.exportBacnetExcel();
  xml = await worksheet();
  assert.equal((xml.match(/<row /g) || []).length, 2);
  assert.match(xml, />Two</);
  assert.doesNotMatch(xml, />Point</);
});

test('CCU information handles numeric and string JSON fields and serial aliases', () => {
  for (const raw of [
    { serialNumber: 123456, kernelVersion: 5, buildNumber: 42, selinuxStatus: false, hardwareChipset: 99, buildType: 0 },
    JSON.stringify({ serialNumber: '000123', kernelVersion: 5, buildNumber: 42, selinuxStatus: false, hardwareChipset: 99, buildType: 0 })
  ]) {
    const parsed = ctx.parseCcuInfoData(raw);
    assert.equal(parsed.summary.serialNumber, typeof raw === 'string' ? '000123' : '123456');
    assert.doesNotThrow(() => ctx.renderCcuTabletInfoSection(parsed.tabletInfo, parsed.summary));
  }
  const alternate = ctx.parseCcuInfoData('serial: 00001234');
  assert.equal(alternate.summary.serialNumber, '00001234');
  assert.equal(alternate.entries.serial, '00001234');
  assert.equal(alternate.tabletInfo.serialNumber, 'N/A');
});
