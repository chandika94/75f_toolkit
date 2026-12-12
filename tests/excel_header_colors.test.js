const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const exporters = [
  { file: 'timezone_comparison.html', column: 'colIndexToLetter', builder: 'buildMultiSheetXlsx' },
  { file: 'pcn_settings_decoder.html', column: 'colLetter', builder: 'buildMultiSheetXlsx' },
  { file: 'smartnode_regular_update_decoder.html', builder: 'buildXlsxFile' }
];

function zipEntries(bytes) {
  const buffer = Buffer.from(bytes);
  const entries = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + buffer.readUInt16LE(offset + 28);
    entries.set(buffer.toString('utf8', offset + 30, offset + 30 + nameLength),
      buffer.toString('utf8', start, start + size));
    offset = start + size;
  }
  return entries;
}

for (const { file, column, builder } of exporters) {
  test(`${file} exports a dark blue Excel header`, () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'tools', file), 'utf8');
    const context = vm.createContext({ TextEncoder });
    const names = ['escapeXml', 'createZip'];
    if (column) names.push(column, 'buildWorksheetXml');
    names.push(builder);
    for (const name of names) {
      const start = html.indexOf(`function ${name}(`);
      const end = html.indexOf('\n}', start) + 2;
      assert.ok(start >= 0 && end > start, `${file}: ${name}`);
      vm.runInContext(html.slice(start, end), context);
    }
    const bytes = column
      ? context[builder]([{ name: 'Example', headers: ['Header'], rows: [['Value']] }])
      : context[builder](['Header'], [['Value']]);
    const files = zipEntries(bytes);
    const styles = files.get('xl/styles.xml');
    const worksheet = files.get('xl/worksheets/sheet1.xml');
    const headerStyle = Number(worksheet.match(/<c r="A1" s="(\d+)"/)[1]);
    const xfs = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)[1].match(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g);
    const fillId = Number(xfs[headerStyle].match(/fillId="(\d+)"/)[1]);
    const fills = styles.match(/<fills\b[^>]*>([\s\S]*?)<\/fills>/)[1].match(/<fill>[\s\S]*?<\/fill>/g);
    assert.match(fills[fillId], /<fgColor rgb="FF1E3A8A"\/>/);
  });
}
