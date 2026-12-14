const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { deflateRawSync } = require('node:zlib');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'remote_ccu_logs_analyzer.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('async function unzipBuffer('));
const ctx = vm.createContext({ console, Blob, TextDecoder, TextEncoder, DecompressionStream, setTimeout });
vm.runInContext(script.slice(script.indexOf('const OTA_DEVICE_TYPE_DEFINITIONS'), script.indexOf('function toggleElementDisplay(')), ctx);
for (const name of ['unzipBuffer', 'readBoundedLogText', 'scanOtaLogStream', 'parseOtaLogProgress',
  'createOtaLogParser', 'createSensorOtaCollector', 'sensorAddressKey', 'attachOtaSensorTargets', 'createSensorInfoCollector', 'createOtaMetadataCollector', 'attachOtaSensorReports', 'decodeOtaNodeStatus', 'attachOtaLifecycle', 'otaChartTimes']) {
  const start = script.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), ctx);
}

const startLine = '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210\n';
const nodeLine = '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 11804\n';
const errorLine = '11-12 21:00:03.000 1 1 E OTA_PROCESS: Error Report from CM Error type : CCU_UPDATE_NODE_NOT_IN_DBASE\n';

function zipFixture(text, { method = 8, zip64 = false, declaredSize, localOffset = 0 } = {}) {
  const name = Buffer.from('manual.log');
  const data = Buffer.from(text);
  const compressed = method === 8 ? deflateRawSync(data) : data;
  const size = declaredSize ?? data.length;
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(method, 8);
  name.copy(local, 30);
  local.writeUInt16LE(name.length, 26);
  const extra = Buffer.alloc(zip64 ? 28 : 0);
  if (zip64) {
    extra.writeUInt16LE(1);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(BigInt(size), 4);
    extra.writeBigUInt64LE(BigInt(compressed.length), 12);
    extra.writeBigUInt64LE(BigInt(localOffset), 20);
  }
  const central = Buffer.alloc(46 + name.length + extra.length);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(zip64 ? 0xffffffff : compressed.length, 20);
  central.writeUInt32LE(zip64 ? 0xffffffff : size, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(extra.length, 30);
  central.writeUInt32LE(zip64 ? 0xffffffff : localOffset, 42);
  name.copy(central, 46);
  extra.copy(central, 46 + name.length);
  const cdOffset = localOffset + local.length + compressed.length;
  const zip64End = Buffer.alloc(zip64 ? 76 : 0);
  if (zip64) {
    zip64End.writeUInt32LE(0x06064b50);
    zip64End.writeBigUInt64LE(44n, 4);
    zip64End.writeBigUInt64LE(1n, 24);
    zip64End.writeBigUInt64LE(1n, 32);
    zip64End.writeBigUInt64LE(BigInt(central.length), 40);
    zip64End.writeBigUInt64LE(BigInt(cdOffset), 48);
    zip64End.writeUInt32LE(0x07064b50, 56);
    zip64End.writeBigUInt64LE(BigInt(cdOffset + central.length), 64);
    zip64End.writeUInt32LE(1, 72);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(zip64 ? 0xffff : 1, 8);
  end.writeUInt16LE(zip64 ? 0xffff : 1, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : central.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : cdOffset, 16);
  const contents = Buffer.concat([local, compressed, central, zip64End, end]);
  const requests = [];
  const archive = {
    size: localOffset + contents.length,
    stream() { throw new Error('The entire archive must not be streamed.'); },
    arrayBuffer() { throw new Error('The entire archive must not be buffered.'); },
    slice(from, to) {
      requests.push(to - from);
      assert.ok(to - from <= 65557, `Unexpected large archive read: ${to - from}`);
      const buffer = Buffer.alloc(to - from);
      const overlapStart = Math.max(from, localOffset);
      const overlapEnd = Math.min(to, localOffset + contents.length);
      if (overlapEnd > overlapStart) contents.copy(buffer, overlapStart - from, overlapStart - localOffset, overlapEnd - localOffset);
      return new Blob([buffer]);
    }
  };
  return { archive, contents, requests };
}

test('ZIP OTA entries stream stored and deflated content without buffering the archive', async () => {
  for (const method of [0, 8]) {
    const text = startLine + nodeLine + errorLine;
    const { archive, requests } = zipFixture(text, { method });
    const files = await ctx.unzipBuffer(archive);
    assert.equal(files.length, 1);
    assert.equal(files[0].name, 'manual.log');
    assert.equal(await files[0].readText(), text);
    const updates = [];
    const result = await files[0].readOtaProgress(update => updates.push(update));
    assert.equal(result.sessions[0].outcome, 'Failed');
    assert.equal(result.sessions[0].errors[0].lineNumber, 3);
    assert.equal(updates.at(-1).bytesRead, Buffer.byteLength(text));
    assert.ok(Math.max(...requests) <= 65557);
  }
});

test('diagnostic-only ZIP members stream UTF-16 Sensor Info without creating OTA attempts', async () => {
  const text = [
    '11-12 21:00:00.000 1 1 I CCU_SENSOR_OTA: Sensor Info for - Address: 10',
    '11-12 21:00:00.000 1 1 I CCU_SENSOR_OTA: Sensor Address: 01',
    'Sensor Type : 20','Sensor connection : 0','Sensor version : 2.1','Sensor serial number : 0000ab12'
  ].join('\n');
  const encoded = Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]);
  for (const method of [0,8]) {
    const files = await ctx.unzipBuffer(zipFixture(encoded,{method}).archive);
    const updates = [];
    const parsed = await files[0].readOtaProgress(update => updates.push(update));
    assert.equal(parsed.found,true);
    assert.equal(parsed.sessions.length,0);
    assert.equal(parsed.sensorInfo[0].typeCode,'20');
    assert.equal(parsed.sensorInfo[0].observations[0].serialNumber,'0000ab12');
    assert.equal(updates.at(-1).sensorInfoCount,1);
    assert.equal(updates.at(-1).attempts,0);
  }
});

test('repeated routine Sensor Info reports retain bounded evidence per unchanged sensor', async () => {
  const report = [
    '11-12 21:00:00.000 1 1 I CCU_SENSOR_OTA: Sensor Info for - Address: 10',
    '11-12 21:00:00.000 1 1 I CCU_SENSOR_OTA: Sensor Address: 01',
    'Sensor Type : 16','Sensor connection : 1','Sensor version : 2.1','Sensor serial number : 0000ab12',''
  ].join('\n');
  const bytes = new TextEncoder().encode(report);
  let count = 0;
  const parsed = await ctx.scanOtaLogStream(new ReadableStream({pull(controller) {
    if (count++ < 10000) controller.enqueue(bytes);
    else controller.close();
  }}));
  assert.equal(parsed.sensorInfo.length,1);
  assert.equal(parsed.sensorInfo[0].observations.length,1);
  assert.equal(parsed.sensorInfo[0].observations[0].reports,10000);
  assert.equal(parsed.sensorInfo[0].observations[0].rawRecords.length,6);
});

test('ZIP64 uses safe 64-bit sizes and offsets beyond 5 GB with range-only reads', async () => {
  const offset = 5 * 1024 ** 3;
  const { archive } = zipFixture(startLine + nodeLine, { zip64: true, localOffset: offset, declaredSize: offset + 123 });
  const files = await ctx.unzipBuffer(archive);
  assert.equal(files[0].uncompressedSize, offset + 123);
  assert.equal(files[0].dataOffset, offset + 30 + Buffer.byteLength('manual.log'));
  await assert.rejects(files[0].readText(), /too large.*64 MB/);
  await assert.rejects(files[0].readOtaProgress(), /size does not match/);
  const valid = await ctx.unzipBuffer(zipFixture(startLine + nodeLine, { zip64: true, localOffset: offset }).archive);
  assert.equal((await valid[0].readOtaProgress()).address, '11804');
});

test('ZIP reader rejects invalid/truncated archives and encrypted members explicitly', async () => {
  await assert.rejects(ctx.unzipBuffer(new Blob(['not a zip'])), /valid ZIP/);
  const { contents } = zipFixture(startLine);
  const encrypted = Buffer.from(contents);
  encrypted.writeUInt16LE(1, encrypted.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8);
  const files = await ctx.unzipBuffer(new Blob([encrypted]));
  await assert.rejects(files[0].readOtaProgress(), /Encrypted ZIP/);
  const broken = Buffer.from(contents);
  broken.writeUInt32LE(0xfffffffe, broken.length - 6);
  await assert.rejects(ctx.unzipBuffer(new Blob([broken])), /Invalid ZIP entry range/);
});

test('full-text inspection cancels before oversized members can fill memory', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ cancel() { cancelled = true; } });
  await assert.rejects(ctx.readBoundedLogText(stream, 5 * 1024 ** 3), /64 MB/);
  assert.equal(cancelled, true);
});

test('incremental OTA metadata discards unrelated serial JSON while preserving original source lines', async () => {
  const serial = body => `11-12 21:00:02.000 1 2 I CCU_SERIAL: ${body}\n`;
  const noise = serial('{') + serial('"messageType": "REGULAR_UPDATE",') + serial('"values": [1,2,3]') + serial('}');
  const metadata = serial('{') + serial('"messageType": "CCU_TO_CM_FIRMWARE_METADATA",') + serial('"version": 3') + serial('}');
  const result = await ctx.scanOtaLogStream(new Blob([startLine, nodeLine, noise.repeat(2000), metadata, errorLine]).stream());
  assert.equal(result.sessions[0].metadata.length, 1);
  assert.equal(result.sessions[0].metadata[0].rawLineNumbers[0], 8003);
  assert.equal(result.sessions[0].errors[0].lineNumber, 8007);
});

test('oversized individual logcat records fail explicitly and cancel the input stream', async () => {
  let cancelled = false;
  const chunk = new TextEncoder().encode('I OTA_PROCESS: ' + 'x'.repeat(65536 - 15));
  let count = 0;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(chunk); count++; },
    cancel() { cancelled = true; }
  });
  await assert.rejects(ctx.scanOtaLogStream(stream), /line 1 exceeds 4 MB/);
  assert.equal(cancelled, true);
  assert.ok(count < 70);
});

test('long non-logcat lines do not block preferences uploads or change source line numbers', async () => {
  const result = await ctx.scanOtaLogStream(new Blob(['x'.repeat(5 * 1024 * 1024), '\n', startLine, nodeLine, errorLine]).stream());
  assert.equal(result.sessions[0].errors[0].lineNumber, 4);
  assert.equal(result.sessions[0].outcome, 'Failed');
});

test('5+ GB streaming OTA scan retains exact evidence and bounded heap', {
  skip: process.env.RUN_LARGE_LOG_TESTS !== '1',
  timeout: 600000
}, async () => {
  const encoder = new TextEncoder();
  const serial = '11-12 21:00:02.000 1 2 I CCU_SERIAL: ';
  const noise = `${serial}{\n${serial}"messageType": "REGULAR_UPDATE",\n${serial}"value": "${'x'.repeat(8000)}"\n${serial}}\n`;
  const chunk = encoder.encode(noise.repeat(8));
  const repeats = Math.ceil(5.1 * 1024 ** 3 / chunk.length);
  let position = -1;
  const stream = new ReadableStream({
    pull(controller) {
      if (position === -1) controller.enqueue(encoder.encode(startLine + nodeLine));
      else if (position < repeats) controller.enqueue(chunk);
      else if (position === repeats) controller.enqueue(encoder.encode(errorLine));
      else controller.close();
      position++;
    }
  });
  let finalUpdate;
  let peakHeap = process.memoryUsage().heapUsed;
  const result = await ctx.scanOtaLogStream(stream, update => {
    finalUpdate = update;
    peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
  });
  assert.ok(finalUpdate.bytesRead > 5 * 1024 ** 3);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].errors[0].lineNumber, 3 + repeats * 8 * 4);
  assert.equal(result.sessions[0].outcome, 'Failed');
  assert.ok(peakHeap < 256 * 1024 ** 2, `Peak JS heap: ${peakHeap}`);
  console.log(`Scanned ${finalUpdate.bytesRead} bytes; peak JS heap ${Math.round(peakHeap / 1024 ** 2)} MB.`);
});
