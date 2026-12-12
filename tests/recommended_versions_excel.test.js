const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { TextEncoder } = require('node:util');
const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'recommended_versions.html'), 'utf8');
const start = html.indexOf('  // Zero-dependency XLSX ZIP generator');
const end = html.indexOf('\n  function copyMarkdownSummary()', start);
assert.ok(start !== -1 && end > start);

function unzipStored(bytes) {
  const buffer = Buffer.from(bytes);
  const files = new Map();
  let pos = 0;
  while (buffer.readUInt32LE(pos) === 0x04034b50) {
    const size = buffer.readUInt32LE(pos + 18);
    const nameLength = buffer.readUInt16LE(pos + 26);
    const extraLength = buffer.readUInt16LE(pos + 28);
    const name = buffer.toString('utf8', pos + 30, pos + 30 + nameLength);
    const dataStart = pos + 30 + nameLength + extraLength;
    files.set(name, buffer.toString('utf8', dataStart, dataStart + size));
    pos = dataStart + size;
  }
  assert.equal(buffer.readUInt32LE(pos), 0x02014b50, 'central directory follows local entries');
  return files;
}

function makeExport() {
  let download;
  const context = vm.createContext({
    TextEncoder, Uint8Array, Uint32Array, DataView, Blob,
    buildMatrixRows: () => [{
      target: 'CCU', typeLabel: 'ANDROID', parity: 'IN_SYNC', hasAnyArtifacts: true,
      perEnv: { prod: { primaryRec: { versionString: '6.5' } }, carrier: {}, airoverse: {} }
    }],
    getFlatArtifacts: () => [{
      envLabel: '75F Prod', target: 'CCU', versionString: '6.5', minRequiredVersionString: '1.0',
      filename: '  file & <name>_x000A_\u0001.apk  ', fileSizeMB: 121.5, id: '001234'
    }, { envLabel: 'Carrier', target: 'CM', versionString: '5.0', fileSizeMB: 0 }],
    getFlatBundles: () => [{ envLabel: '75F Prod', name: '6.2.5', status: 'RECOMMENDED' }],
    downloadBlob: (blob, filename) => { download = { blob, filename }; },
    showToast: () => {}
  });
  vm.runInContext(html.slice(start, end), context);
  context.exportXlsx();
  return download;
}

test('recommended versions workbook exports valid relationship metadata and typed values', async () => {
  const { blob, filename } = makeExport();
  assert.equal(filename, '75f_recommended_versions.xlsx');
  const files = unzipStored(await blob.arrayBuffer());
  const types = files.get('[Content_Types].xml');
  assert.match(types, /Extension="rels" ContentType="application\/vnd\.openxmlformats-package\.relationships\+xml"/);
  assert.doesNotMatch(types, /openxmlformats-officedocument\.relationships\+xml/);
  const workbook = files.get('xl/workbook.xml');
  for (const name of ['CCU Bundles', 'Recommended Matrix', 'Mismatches', 'All Artifacts']) {
    assert.ok(workbook.includes(`name="${name}"`), name);
  }
  const styles = files.get('xl/styles.xml');
  assert.match(styles, /<cellStyles count="1"><cellStyle name="Normal"/);
  assert.match(styles, /<patternFill patternType="solid"><fgColor rgb="FF1E3A8A"\/><\/patternFill><\/fill>/);
  const xml = files.get('xl/worksheets/sheet4.xml');
  assert.match(xml, /<c r="H2" s="0" t="n"><v>121\.5<\/v><\/c>/);
  assert.match(xml, /<c r="H3" s="0" t="n"><v>0<\/v><\/c>/);
  assert.match(xml, /<c r="E2" s="0" t="inlineStr"><is><t xml:space="preserve">6\.5<\/t>/);
  assert.match(xml, /<c r="K2" s="0" t="inlineStr"><is><t xml:space="preserve">001234<\/t>/);
  assert.match(xml, /  file &amp; &lt;name&gt;_x005F_x000A__x0001_\.apk  /);
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  assert.match(xml, /autoFilter ref="A1:K3"/);
  assert.match(xml, /<ignoredError sqref="E2:E3 F2:F3 K2:K3" numberStoredAsText="1"\/>/);
  assert.match(files.get('xl/worksheets/sheet2.xml'), /<ignoredError sqref="D2:D2 G2:G2 J2:J2" numberStoredAsText="1"\/>/);
  assert.doesNotMatch(files.get('xl/worksheets/sheet3.xml'), /ignoredErrors/);
  for (let i = 1; i <= 4; i++) {
    assert.doesNotMatch(files.get(`xl/worksheets/sheet${i}.xml`), /tabSelected="1"/);
  }
});

module.exports = { makeExport };
