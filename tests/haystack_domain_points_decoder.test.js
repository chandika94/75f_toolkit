const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'haystack_domain_points_decoder.html'), 'utf8');

function loadExporter(state) {
  const context = vm.createContext({ TextEncoder, Blob, appState: state });
  for (const name of [
    'escapeXml', 'formatVersion', 'getCategoryLabel', 'colIndexToLetter', 'createZip',
    'sanitizeSheetName', 'makeUniqueSheetNames', 'buildWorksheetXml', 'buildMultiSheetXlsxFile',
    'buildPointsExportData', 'getExportData', 'buildAllModelPointsSheet',
    'buildCatalogWorkbookData', 'exportCatalogExcel', 'exportPointsExcel'
  ]) {
    const start = html.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, name);
    const end = html.indexOf('\n}', start) + 2;
    vm.runInContext(html.slice(start, end), context);
  }
  context.downloadBlob = (blob, filename) => { context.download = { blob, filename }; };
  context.showToast = (message, type) => { context.toast = { message, type }; };
  return context;
}

function point(index, domainName, overrides = {}) {
  return {
    index, name: domainName, domainName, category: 'SENSOR', kind: 'Number',
    constraintType: 'NONE', constraintSummary: '-', allowedValues: [], defaultDisplay: '0',
    unit: 'C', hisInterpolate: 'linear', bacnetType: null, bacnetId: null,
    configType: '-', conditionsText: '-', devicePointAssociation: null,
    rootTagNames: ['sensor'], tagNames: ['sensor'], description: '', id: `${domainName}-id`,
    ...overrides
  };
}

function zipEntries(buffer) {
  const bytes = Buffer.from(buffer);
  const entries = {};
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    entries[bytes.toString('utf8', nameStart, nameStart + nameLength)] =
      bytes.toString('utf8', dataStart, dataStart + size);
    offset = dataStart + size;
  }
  return entries;
}

test('catalog Excel export combines unfiltered points across models and retains individual sheets', async () => {
  const first = point(1, 'shared', { constraintType: 'MULTI_STATE',
    allowedValues: [{ index: 0, dis: 'Off', value: 'off' }, { index: 1, dis: 'On', value: 'on' }] });
  const second = point(2, 'temperature', { description: 'Room & supply' });
  const third = point(1, 'shared', { bacnetType: 'analogInput', bacnetId: 0 });
  const models = [
    { domainName: 'All Model Points', name: 'First model', modelType: 'PROFILE',
      version: { major: 1, minor: 2, patch: 3 }, fileName: 'first.json', id: 'model-1',
      decoded: { models: [{}], points: [first, second] } },
    { domainName: 'second', name: 'Second model', modelType: 'DEVICE',
      version: null, fileName: 'second.json', id: 'model-2',
      decoded: { models: [{}], points: [third] } },
    { domainName: 'empty', decoded: { models: [{}], points: [] } }
  ];
  const ctx = loadExporter({ archiveModels: models, archiveName: 'models.jar', versionsJson: null,
    models: [], points: [first, second], filteredPoints: [first] });
  const sheets = ctx.buildCatalogWorkbookData();
  assert.equal(sheets.length, 5);
  assert.equal(sheets[1].name, 'All Model Points');
  assert.equal(sheets[1].rows.length, 3);
  assert.deepEqual(Array.from(sheets[1].headers.slice(0, 7)),
    ['#', 'Model domainName', 'Model Name', 'Model Type', 'Model Version', 'Model File', 'Model ID']);
  assert.deepEqual(Array.from(sheets[1].rows[0].slice(0, 7)),
    [1, 'All Model Points', 'First model', 'PROFILE', 'v1.2.3', 'first.json', 'model-1']);
  assert.deepEqual(Array.from(sheets[1].rows[2].slice(0, 7)),
    [1, 'second', 'Second model', 'DEVICE', '-', 'second.json', 'model-2']);
  for (let i = 0; i < 3; i++) {
    const row = sheets[1].rows[i];
    const original = i < 2 ? sheets[2].rows[i] : sheets[3].rows[0];
    assert.deepEqual([row[0], ...row.slice(7)], Array.from(original));
    assert.equal(row.length, sheets[1].headers.length);
  }
  assert.equal(sheets[4].rows.length, 0);

  ctx.exportCatalogExcel();
  assert.equal(ctx.download.filename, 'models_models_catalog.xlsx');
  assert.match(ctx.toast.message, /3 points across 3 model sheets/);
  const entries = zipEntries(await ctx.download.blob.arrayBuffer());
  assert.match(entries['xl/workbook.xml'], /name="All Model Points"/);
  assert.match(entries['xl/workbook.xml'], /name="All Model Points_2"/);
  assert.match(entries['xl/worksheets/sheet2.xml'], /Room &amp; supply/);
  assert.match(entries['xl/worksheets/sheet2.xml'], /autoFilter ref="A1:Y4"/);
  assert.match(entries['xl/worksheets/sheet2.xml'], /0: Off \(off\)/);
});

test('catalog workbook includes points from a single-model fallback', () => {
  const pt = point(1, 'single');
  const ctx = loadExporter({ archiveModels: [], models: [{ domainName: 'one', name: 'One',
    modelType: 'MODEL', version: { major: 2 }, id: 'id-1' }], points: [pt], versionsJson: null });
  const sheets = ctx.buildCatalogWorkbookData();
  assert.equal(sheets.length, 3);
  assert.equal(sheets[1].rows.length, 1);
  assert.equal(sheets[1].rows[0][1], 'one');
  assert.equal(sheets[1].rows[0][5], 'one.json');
  assert.equal(sheets[2].rows.length, 1);
});

test('regular Excel export adds all model points only for multiple loaded models', async () => {
  const first = point(1, 'visible');
  const hidden = point(2, 'filtered-out');
  const other = point(1, 'other-model-point');
  const models = [
    { domainName: 'first', decoded: { points: [first, hidden] } },
    { domainName: 'second', decoded: { points: [other] } }
  ];
  const state = { archiveModels: models, models: [{ domainName: 'first' }],
    points: [first, hidden], filteredPoints: [first] };
  const ctx = loadExporter(state);
  const emptySheet = () => ({ headers: ['#'], rows: [] });
  ctx.getDependenciesSheetData = emptySheet;
  ctx.getBacnetSheetData = emptySheet;
  ctx.getModelTagsSheetData = emptySheet;
  ctx.exportPointsExcel();
  assert.equal(ctx.download.filename, 'first_decoded_points.xlsx');
  let entries = zipEntries(await ctx.download.blob.arrayBuffer());
  assert.match(entries['xl/workbook.xml'], /name="All Model Points"/);
  assert.doesNotMatch(entries['xl/worksheets/sheet1.xml'], /filtered-out|other-model-point/);
  assert.match(entries['xl/worksheets/sheet5.xml'], /filtered-out/);
  assert.match(entries['xl/worksheets/sheet5.xml'], /other-model-point/);
  assert.match(ctx.toast.message, /5 sheets \(1 filtered points\)/);

  state.archiveModels = [models[0]];
  ctx.exportPointsExcel();
  entries = zipEntries(await ctx.download.blob.arrayBuffer());
  assert.doesNotMatch(entries['xl/workbook.xml'], /name="All Model Points"/);
  assert.equal(entries['xl/worksheets/sheet5.xml'], undefined);
});
