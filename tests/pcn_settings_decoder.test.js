const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'pcn_settings_decoder.html'), 'utf8');
const source = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(m => m[1]).find(s => s.includes('function decodeSinglePacket'));

function loadDecoder() {
  const ctx = vm.createContext({ TextDecoder, TextEncoder, console, performance, setTimeout });
  for (const match of source.matchAll(/^function (\w+)\(/gm)) {
    const end = source.indexOf('\n}', match.index) + 2;
    vm.runInContext(source.slice(match.index, end), ctx);
  }
  for (const name of ['PCN_MESSAGE_TYPES', 'CONNECT_OPERATIONS', 'MONTH_NAME_TO_IDX', 'LOG_MONTH_NAMES',
    'PCN_VALID_BYTE0', 'REGISTER_TYPES', 'PROFILE_MAP_2', 'RS485_BAUD', 'RS485_PARITY', 'RS485_STOP_BITS',
    'RS485_BAUD_SHORT', 'RS485_PARITY_SHORT', 'RS485_STOP_SHORT']) {
    const match = source.match(new RegExp(`const ${name} = [\\s\\S]*?;\\r?\\n`));
    assert.ok(match, name);
    vm.runInContext(match[0], ctx);
  }
  vm.runInContext(`let parsedSession = null; let registerGroupMode = 'pair2';
    let floatEndianMode = 'ABCD'; let connectTransactionTypes = null; let connectChangesOnly = false;
    const manualPairOverrides = new Map();`, ctx);
  return ctx;
}

function lifecycleLine(tag, body, time = '20:00:00.100', thread = 2331) {
  return `12-06 ${time} 1546 ${thread} I ${tag}: ${body}`;
}

test('lifecycle parser supports every requested tag and preserves exact OTA failures', () => {
  const ctx = loadDecoder();
  const lines = [
    lifecycleLine('appalive', 'App has been running for 123 minutes'),
    lifecycleLine('otaCache', '3201100 New request saved'),
    lifecycleLine('seqCache', '3201100 has been removed from request map'),
    lifecycleLine('OTA_PROCESS', '[UPDATE] [FAILED] [Node Address:3201] Skipping sequence update due to RF Signal Dead'),
    lifecycleLine('CCU_LOW_CODE', 'Is Alive? false For device id: @00000000-0000-0000-0000-000000000001'),
    lifecycleLine('CONNECT_NODE', 'Delivery time updated for device @00000000-0000-0000-0000-000000000002'),
    lifecycleLine('CCU_SEQUENCE_APPLY', 'Removed devices: [00000000-0000-0000-0000-000000000001]'),
    lifecycleLine('CCU_DOWNLOAD', 'Download completed for ID: 24'),
    lifecycleLine('CCU_PCN', 'Connect Modules completed'),
    lifecycleLine('CCU_OTA_PROCESS', 'OTA Error: 50 register limit reached for Protocol Converter Node')
  ];
  const raw = ctx.extractMessagesFromInput(lines.join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  assert.equal(model.events.length, lines.length);
  assert.equal(model.errors.length, 2);
  const limit = model.errors.find(event => event.message.includes('50 register'));
  assert.equal(limit.message, 'OTA Error: 50 register limit reached for Protocol Converter Node');
  assert.equal(limit.targets[0].label, 'CCU / unassociated device');
  assert.equal(model.events.find(event => event.tag === 'otaCache').nodeAddress, null);
  assert.equal(model.events.find(event => event.tag === 'seqCache').status, 'queue-removed');
  assert.equal(model.events.find(event => event.tag === 'appalive').metadata.uptimeMinutes, 123);
  assert.equal(model.events.find(event => event.tag === 'CCU_DOWNLOAD').category, 'download');
  assert.notEqual(model.events.find(event => event.tag === 'CCU_PCN').status, 'completed');
  assert.match(ctx.buildLifecycleCsv(model.errors), /50 register limit reached/);
});

test('timeout checks, cache cleanup and historical alerts are not failed OTA or live reboots', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    lifecycleLine('OTA_PROCESS', 'OTA timeout check is running'),
    lifecycleLine('OTA_PROCESS', 'stopOtaUpdateTimeoutTimer'),
    lifecycleLine('seqCache', 'Shared preferences sequence cleared successfully'),
    lifecycleLine('CCU_ALERTS', '{"historical":"Node: 3201 Device Rebooted"}'),
    lifecycleLine('OTA_PROCESS', 'Error parsing node reboot message: missing reboot data'),
    lifecycleLine('OTA_PROCESS', 'Node: 3201 Device :FIRMWARE_DEVICE_SMART_NODE Device Rebooted')
  ].join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  assert.equal(model.errors.length, 1);
  assert.equal(model.events.filter(event => event.category === 'reboot' && event.status === 'observed').length, 1);
  assert.equal(model.events.some(event => event.tag === 'CCU_ALERTS'), false);
});

test('sequence metadata survives interleaved threads, streaming boundaries and truncated EOF', async () => {
  const ctx = loadDecoder();
  const header = [
    lifecycleLine('CCU_SERIAL', '"lwMeshAddress" : 3201,'),
    lifecycleLine('CCU_SERIAL', '"messageType" : "CCU_TO_CM_OVER_USB_SEQUENCE_METADATA",'),
    lifecycleLine('CCU_SERIAL', '"lengthInBytes" : 2262,'),
    lifecycleLine('CCU_SERIAL', '"name" : [69, 78, 86, 0],'),
    lifecycleLine('CCU_SERIAL', '[71, 129, 12, 0, 0, 109, 0, 0, 0]', '20:00:00.100', 8888),
    lifecycleLine('CCU_SERIAL', '"sequenceId" : 65535,'),
    lifecycleLine('CCU_SERIAL', `"signature" : [${Array(32).fill(205).join(',')}],`),
    lifecycleLine('CCU_SERIAL', '"slaveId" : 100'),
    lifecycleLine('CCU_SERIAL', '"lwMeshAddress" : 3203,', '20:00:00.200'),
    lifecycleLine('CCU_SERIAL', '"messageType" : "CCU_TO_CM_OVER_USB_SEQUENCE_METADATA",', '20:00:00.200'),
    lifecycleLine('CCU_SERIAL', '"lengthInBytes" : 10,', '20:00:00.200')
  ];
  const text = 'x'.repeat(4 * 1024 * 1024 - 260) + '\n' + header.join('\n');
  const paste = ctx.extractMessagesFromInput(text);
  const metadata = paste.telemetryEvents.filter(event => event.kind === 'lifecycle' && event.metadata);
  assert.equal(metadata.length, 2);
  assert.equal(metadata[0].nodeAddress, 3201);
  assert.equal(metadata[0].slaveId, 100);
  assert.equal(metadata[0].metadata.name, 'ENV');
  assert.equal(metadata[0].metadata.signature, 'cd'.repeat(32));
  assert.equal(metadata[0].metadata.incomplete, false);
  assert.equal(metadata[1].metadata.incomplete, true);
  assert.equal(metadata[1].nodeAddress, 3203);
  assert.equal(paste.length, 1, 'metadata arrays do not become spurious PCN packets');
  const fallback = [], scanCtx = {};
  text.split('\n').forEach((line, index) => {
    const event = ctx.parseLogcatTelemetryLine(line, index + 1, scanCtx);
    if (event) fallback.push(event);
    else ctx.parseLogcatLineFast(line, index + 1, scanCtx);
  });
  assert.equal(JSON.stringify(fallback), JSON.stringify(paste.telemetryEvents));
  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const messages = [];
    const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: message => messages.push(message) } });
    vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
    await worker.self.onmessage({ data: input });
    const result = messages.find(message => message.type === 'done');
    assert.ok(result);
    assert.equal(JSON.stringify(result.telemetryEvents), JSON.stringify(paste.telemetryEvents));
    assert.equal(result.packets.length, paste.length);
  }
});

test('malformed metadata and sequence apply structures surface explicit parser errors', () => {
  const ctx = loadDecoder();
  const scanCtx = {};
  const event = ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SERIAL',
    '"messageType" : "CCU_TO_CM_OVER_USB_SEQUENCE_METADATA",'), 1, scanCtx);
  ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SERIAL', '"signature" : [1, 999],'), 2, scanCtx);
  assert.match(event.metadata.warning, /Invalid signature/);
  assert.equal(event.metadata.incomplete, true);
  ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SERIAL', '}'), 3, scanCtx);
  ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SERIAL', '"name" : [88],'), 4, scanCtx);
  assert.equal(event.metadata.name, undefined, 'a closed incomplete metadata block cannot consume another message');
  for (const body of ['{broken', '{"appliedData":null}', '{"appliedData":{"appliedData":[{"entitiesAdded":{},"entitiesRemoved":[]}]}}']) {
    const applied = ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SEQUENCE_APPLY',
      'Handle entitiesApplied jsonObject: ' + body), 3, {});
    assert.equal(applied.status, 'error');
    assert.match(applied.metadata.warning, /Malformed entitiesApplied JSON/);
  }
});

test('device references distinguish same-slave PCN modules and Connect Nodes in lifecycle events', () => {
  const ctx = loadDecoder();
  const module = pcnModuleEvidence(3201, 2, 400);
  const direct = '@00000000-0000-0000-0000-000000000500';
  const raw = ctx.extractMessagesFromInput([
    ...module.lines,
    lifecycleLine('Room_DB', `HayStackEntity(allEntries={${direct}={id:${direct} addr:"3202" domainName:"connectNodeDevice"}})`),
    lifecycleLine('CCU_LOW_CODE', 'Is Alive? false For device id: @00000000-0000-0000-0000-000000000401'),
    lifecycleLine('CONNECT_NODE', `Delivery time updated for device ${direct}`),
    lifecycleLine('OTA_PROCESS', 'PcnConnectNode: 3201 Device :FIRMWARE_DEVICE_CONNECT_MODULE Server Id 2 Device Rebooted')
  ].join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  const moduleEvent = model.events.find(event => event.tag === 'CCU_LOW_CODE');
  assert.match(moduleEvent.targets[0].label, /PCN 3201 Connect Module 2/);
  const nodeEvent = model.events.find(event => event.tag === 'CONNECT_NODE');
  assert.match(nodeEvent.targets[0].label, /Connect Node 3202/);
  assert.notEqual(moduleEvent.targets[0].nodeAddress, nodeEvent.targets[0].nodeAddress);
  const reboot = model.events.find(event => event.category === 'reboot');
  assert.equal(reboot.nodeAddress, 3201);
  assert.match(reboot.targets[0].source, /server ID may be OTA context/);
});

test('equipment recreation is linked only with logged same-zone/model or same-device/model evidence', () => {
  const ctx = loadDecoder();
  const room = '@00000000-0000-0000-0000-000000000600';
  const oldDevice = '@00000000-0000-0000-0000-000000000601';
  const newDevice = '@00000000-0000-0000-0000-000000000602';
  const roomLine = lifecycleLine('Room_DB', `HayStackEntity(allEntries={${room}={id:${room} room dis:"11_SNv2_PCN"}})`);
  const deviceLine = id => lifecycleLine('Room_DB',
    `HayStackEntity(allEntries={${id}={id:${id} addr:"3201" domainName:"pcnDevice" roomRef:"${room}" pcn}})`);
  const raw = ctx.extractMessagesFromInput([
    roomLine, deviceLine(oldDevice), deviceLine(newDevice),
    lifecycleLine('CCU_SEQUENCE_APPLY', `Deleted existing equip for deviceId: ${oldDevice.slice(1)} with model: abc123`, '20:01:00.000'),
    lifecycleLine('CCU_SEQUENCE_APPLY', `Created equip: abc123 v0.0.1 name: accontroller for deviceId: ${newDevice.slice(1)}`, '20:02:00.000'),
    lifecycleLine('CCU_SEQUENCE_APPLY', `Created equip: def456 v0.0.1 name: different for deviceId: ${newDevice.slice(1)}`, '20:03:00.000')
  ].join('\n'));
  const events = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle.events;
  assert.equal(events[0].status, 'removed');
  assert.equal(events[1].status, 're-paired');
  assert.equal(events[1].metadata.repairEvidence, 'Same logged zone and model');
  assert.equal(events[1].metadata.previousDeviceRefs[0], oldDevice);
  assert.match(events[1].targets[0].label, /11_SNv2_PCN/);
  assert.equal(events[2].status, 'added');
});

test('nested sequence apply tracks explicit added/removed IDs and links shared sequence downloads', () => {
  const ctx = loadDecoder();
  const evidence = pcnModuleEvidence(3201, 2, 700);
  const id = '00000000-0000-0000-0000-000000000700', seqId = '00000000-0000-0000-0000-000000000799';
  const appliedData = JSON.stringify({ appliedData: [{ finalEntities: [id], entitiesRemoved: [], entitiesAdded: [id] }], seqId });
  const raw = ctx.extractMessagesFromInput([
    ...evidence.lines,
    lifecycleLine('CCU_SEQUENCE_APPLY', 'Handle entitiesApplied jsonObject: ' + JSON.stringify({ appliedData })),
    lifecycleLine('CCU_DOWNLOAD', `Starting download of file https://updates.example/file?seqId=${seqId}`)
  ].join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  assert.equal(model.events.find(event => event.category === 'equipment').status, 'added');
  assert.match(model.events.find(event => event.category === 'download').targets[0].label, /PCN 3201/);
  assert.match(model.events.find(event => event.category === 'download').targets[0].source, /Shared logged sequence ID/);
});

test('uptime and lifecycle events are chronological and duplicate overlap does not create false resets', () => {
  const ctx = loadDecoder();
  const first = lifecycleLine('appalive', 'Running for 100 minutes', '20:00:00.000');
  const second = lifecycleLine('appalive', 'Running for 110 minutes', '20:10:00.000');
  const reset = lifecycleLine('appalive', 'Running for 2 minutes', '20:20:00.000');
  const raw = ctx.extractMessagesFromInput([first, second, first, reset].join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  assert.equal(model.duplicateCount, 1);
  assert.equal(model.events.filter(event => event.status === 'warning').length, 1);
  assert.match(model.events.find(event => event.status === 'warning').message, /CCU app uptime reset.*Not a device reboot/);
  assert.deepEqual(Array.from(model.events, event => event.timestamp), [
    '06-Dec 20:00:00.000', '06-Dec 20:10:00.000', '06-Dec 20:20:00.000', '06-Dec 20:20:00.000'
  ]);
});

test('coverage reports sequence response gaps independently of continued diagnostics and deduplicates frames', () => {
  const ctx = loadDecoder();
  const read = request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2);
  const next = request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 4, 2);
  const diag = request(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, 2);
  const lines = [
    log(read, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :', '150'),
    log(next, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '200'),
    log(next, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '300'),
    log(diag, 'sendRequestAndLockComm READ_DIAGNOSTIC_INFO', '400'),
    log(frame(ctx, [2, 4, 94, ...Array(94).fill(0)]), 'handleModbusResponse :', '450'),
    log(next, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '300')
  ];
  const raw = ctx.extractMessagesFromInput(lines.join('\n'));
  const model = ctx.buildSessionFromDecodedPackets(Array.from(raw, packet => ctx.decodeSinglePacket(packet)), raw.telemetryEvents).lifecycle;
  const sequence = model.coverage.find(group => group.operation === 'READ_SEQUENCE_REG_INFO');
  const diagnostic = model.coverage.find(group => group.operation === 'READ_DIAGNOSTIC_INFO');
  assert.equal(sequence.requestCount, 3);
  assert.equal(sequence.responseCount, 1);
  assert.equal(sequence.requestOnlyStreak, 2);
  assert.equal(sequence.count, 4);
  assert.equal(sequence.lastValidResponse, '06-Dec 20:00:00.150');
  assert.equal(diagnostic.lastValidResponse, '06-Dec 20:00:00.450');
  assert.equal(diagnostic.requestOnlyStreak, 0);
  assert.match(model.events.find(event => event.category === 'coverage').message, /Other operation responses do not recover these values/);
});

test('valid operation-inferred responses are counted without claiming a matched request', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    lifecycleLine('CCU_SERIAL_CONNECT', 'Point Info: @point, 2, 40000', '20:00:00.100'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :', '150'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received', '20:00:00.151'),
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '200')
  ].join('\n'));
  const decoded = Array.from(raw, packet => ctx.decodeSinglePacket(packet));
  assert.equal(decoded[0].connect.valid, true);
  assert.equal(decoded[0].connect.matched, false);
  const coverage = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents).lifecycle.coverage[0];
  assert.equal(coverage.responseCount, 1);
  assert.equal(coverage.inferredResponseCount, 1);
  assert.equal(coverage.requestOnlyStreak, 1);
});

test('explicit Connect lock timeouts mark requests and late responses as communication issues', () => {
  const ctx = loadDecoder();
  const read = request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2);
  const raw = ctx.extractMessagesFromInput([
    log(read, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock lock :ConnectModbusSerialComm 8'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock Timeout :ConnectModbusSerialComm 8', '20:00:01.200'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :').replace('20:00:00.100', '20:00:01.300'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received SerialMessage [slaveId=2]', '20:00:01.310')
  ].join('\n'));
  const decoded = Array.from(raw, packet => ctx.decodeSinglePacket(packet));
  assert.equal(decoded.length, 2);
  assert.equal(decoded[0].connect.timeout.elapsedMs, 1100);
  assert.equal(ctx.summarizeConnectTransaction([decoded[0]]).status, 'Request timed out');
  assert.equal(decoded[1].connect.matched, false);
  assert.equal(decoded[1].connect.valid, true, 'communication anomalies do not invalidate properly decoded bytes');
  assert.equal(decoded[1].connect.previousRequest.timedOut, true);
  assert.ok(decoded[1].fields.some(field => field.name === 'communicationStatus'));
  const session = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents);
  const unmatched = session.devicesMap.get('connect:2').snapshots[1].transaction;
  assert.equal(unmatched.status, 'Unmatched response');
  assert.equal(unmatched.communicationWarning, true);
  const coverage = session.lifecycle.coverage[0];
  assert.equal(coverage.timeoutCount, 1);
  assert.equal(coverage.matchedResponseCount, 0);
  assert.equal(coverage.unmatchedResponseCount, 1);
  assert.equal(coverage.requestOnlyStreak, 1, 'inferred/late responses do not clear unanswered request streaks');
  assert.equal(coverage.lastTimeout, '06-Dec 20:00:01.200');
  const events = session.lifecycle.events;
  assert.equal(events.filter(event => event.metadata.communicationIssue === 'timeout').length, 1);
  const late = events.find(event => event.metadata.communicationIssue === 'late-response');
  assert.match(late.message, /Potential communication issue/);
  assert.deepEqual(Array.from(late.targets[0].deviceKeys), ['connect:2']);
  const timeout = events.find(event => event.metadata.communicationIssue === 'timeout');
  assert.equal(timeout.status, 'error');
  assert.deepEqual(Array.from(timeout.targets[0].deviceKeys), ['connect:2']);
  assert.match(ctx.buildLifecycleCsv([timeout, late]), /communication lock timed out/);
});

test('inferred responses remain visible but are flagged rather than counted as solicited transactions', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    log(frame(ctx, [2, 3, 4, ...floats([1])]), 'handleModbusResponse :', '150'),
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '200'),
    log(frame(ctx, [2, 3, 4, ...floats([2])]), 'handleModbusResponse :').replace('20:00:00.100', '20:00:02.500'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received SerialMessage [slaveId=2]', '20:00:02.510')
  ].join('\n'));
  const decoded = Array.from(raw, packet => ctx.decodeSinglePacket(packet));
  const model = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents).lifecycle;
  const coverage = model.coverage[0];
  assert.equal(coverage.requestCount, 2);
  assert.equal(coverage.responseCount, 2);
  assert.equal(coverage.matchedResponseCount, 1);
  assert.equal(coverage.inferredResponseCount, 1);
  assert.equal(coverage.unmatchedResponseCount, 1);
  assert.equal(coverage.timeoutCount, 0, 'elapsed time without explicit timeout log does not count as a confirmed lock timeout');
  assert.equal(coverage.requestOnlyStreak, 1);
  assert.ok(model.events.some(event => event.metadata.communicationIssue === 'late-response'));
});

test('response-only operation reports and timeout-only logs are retained without invented requests or slaves', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock Timeout :ConnectModbusSerialComm 8', '20:00:01.200'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received SerialMessage [slaveId=2]', '20:00:02.000'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'OTA timeout check is running', '20:00:03.000')
  ].join('\n'));
  assert.equal(raw.length, 0);
  assert.equal(raw.telemetryEvents.length, 2);
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  assert.equal(model.events[0].metadata.slaveId, null);
  assert.equal(model.events[0].metadata.operation, 'READ_SEQUENCE_REG_INFO');
  assert.equal(model.events[1].metadata.communicationIssue, 'response-without-request');
  assert.match(model.events[1].message, /device-initiated traffic is not proven/);
  assert.equal(model.events[1].metadata.slaveId, 2);
  assert.equal(model.coverage.length, 0);
});

test('healthy Connect responses do not generate communication issues and timeout association requires the sending thread', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :', '150'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received SerialMessage [slaveId=2]', '20:00:00.160'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock Timeout :ConnectModbusSerialComm 8', '20:00:01.200', 9999)
  ].join('\n'));
  const decoded = Array.from(raw, packet => ctx.decodeSinglePacket(packet));
  assert.equal(decoded[0].connect.timeout, undefined);
  const model = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents).lifecycle;
  assert.equal(model.coverage[0].matchedResponseCount, 1);
  assert.equal(model.coverage[0].unmatchedResponseCount, 0);
  assert.equal(model.coverage[0].timeoutCount, 0);
  assert.equal(model.events.filter(event => event.metadata.communicationIssue).length, 1);
  assert.equal(model.events.find(event => event.metadata.communicationIssue).metadata.requestLine, undefined);
});

test('duplicate communication evidence is collapsed and wrong-slave responses cannot satisfy a request', () => {
  const ctx = loadDecoder();
  const timeout = lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock Timeout :ConnectModbusSerialComm 8', '20:00:01.200');
  const batch = [
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    timeout,
    log(frame(ctx, [3, 3, 4, ...floats([10])]), 'handleModbusResponse :').replace('20:00:00.100', '20:00:01.300')
  ];
  const raw = ctx.extractMessagesFromInput([...batch, ...batch].join('\n'));
  const decoded = Array.from(raw, packet => ctx.decodeSinglePacket(packet));
  const model = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents).lifecycle;
  const slave2 = model.coverage.find(group => group.deviceKey === 'connect:2');
  const slave3 = model.coverage.find(group => group.deviceKey === 'connect:3');
  assert.equal(slave2.timeoutCount, 1);
  assert.equal(slave2.matchedResponseCount, 0);
  assert.equal(slave3.unmatchedResponseCount, 1);
  assert.equal(model.events.filter(event => event.metadata.communicationIssue === 'timeout').length, 1);
  assert.equal(model.events.filter(event => event.metadata.communicationIssue === 'response-without-request').length, 1);
  assert.equal(model.events.find(event => event.metadata.communicationIssue === 'timeout').duplicateCount, 2);
});

test('worker, paste and fallback agree on timeouts and unrequested response reports across log chunks', async () => {
  const ctx = loadDecoder();
  const requestLine = log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO');
  const text = requestLine + '\n' + 'x'.repeat(4 * 1024 * 1024) + '\n' + [
    lifecycleLine('CCU_SERIAL_CONNECT', 'CommLock Timeout :ConnectModbusSerialComm 8', '20:00:01.200'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :').replace('20:00:00.100', '20:00:01.300'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_SEQUENCE_REG_INFO response received SerialMessage [slaveId=2]', '20:00:01.310'),
    lifecycleLine('CCU_SERIAL_CONNECT', 'READ_DIAGNOSTIC_INFO response received SerialMessage [slaveId=2]', '20:00:03.000')
  ].join('\n');
  const paste = ctx.extractMessagesFromInput(text);
  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const messages = [];
    const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: message => messages.push(message) } });
    vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
    await worker.self.onmessage({ data: input });
    const result = messages.find(message => message.type === 'done');
    assert.ok(result);
    assert.equal(JSON.stringify(result.telemetryEvents), JSON.stringify(paste.telemetryEvents));
    assert.deepEqual(JSON.parse(JSON.stringify(result.packets)), JSON.parse(JSON.stringify(Array.from(paste))));
  }
  const scanStart = source.indexOf('async function scanInBackground');
  vm.runInContext(source.slice(scanStart, source.indexOf('\n// --- Protobuf Low-Level', scanStart)), ctx);
  ctx.Blob = Blob;
  ctx.URL = { createObjectURL: () => 'fallback', revokeObjectURL() {} };
  ctx.Worker = class { constructor() { throw new Error('Worker unavailable for fallback regression'); } };
  const fallback = await ctx.scanInBackground({ file: new Blob([text]) }, () => {});
  assert.equal(JSON.stringify(fallback.telemetryEvents), JSON.stringify(paste.telemetryEvents));
  assert.deepEqual(JSON.parse(JSON.stringify(fallback.packets)), JSON.parse(JSON.stringify(Array.from(paste))));
});

test('point identity remapping resets register comparisons and emits a sequence change', () => {
  const ctx = loadDecoder();
  const decoded = manyTransactions(ctx, [
    { op: 'READ_SEQUENCE_REG_INFO', start: 40000, count: 2, data: floats([10]), slave: 2 },
    { op: 'READ_SEQUENCE_REG_INFO', start: 40000, count: 2, data: floats([99]), slave: 2 }
  ]);
  decoded[1].connect.values[0].pointId = '@old';
  decoded[3].connect.values[0].pointId = '@new';
  const session = ctx.buildSessionFromDecodedPackets(decoded);
  const comparison = session.devicesMap.get('connect:2').snapshots[1].connectComparison;
  assert.equal(comparison.remappedCount, 1);
  assert.equal(comparison.changes.length, 0);
  assert.match(ctx.formatConnectComparison(comparison), /baseline reset/);
  assert.equal(session.lifecycle.events.some(event => event.message.includes('point mapping(s) changed')), true);
});

test('reboot writes retain RTU packets and distinguish request, acknowledgement and observed reboot', () => {
  const ctx = loadDecoder();
  const req = request(ctx, 'CONNECT_MODULE_REBOOT_WRITE', 60000, 1, 2, [0x72, 0xD1]);
  const raw = ctx.extractMessagesFromInput([
    log(req, 'sendRequestAndLockComm CONNECT_MODULE_REBOOT_WRITE'),
    log(frame(ctx, req.slice(0, 6)), 'handleModbusResponse :', '150'),
    lifecycleLine('OTA_PROCESS', 'Node: 3202 Device :FIRMWARE_DEVICE_CONNECT_NODE Device Rebooted', '20:01:00.000')
  ].join('\n'));
  assert.equal(raw.length, 2);
  const events = ctx.buildSessionFromDecodedPackets(Array.from(raw, packet => ctx.decodeSinglePacket(packet)), raw.telemetryEvents).lifecycle.events;
  assert.deepEqual(Array.from(events.filter(event => event.category === 'reboot'), event => event.status), ['requested', 'acknowledged', 'observed']);
});

test('lifecycle filters isolate targets, combine event types and include exact time boundaries', () => {
  const ctx = loadDecoder();
  const raw = ctx.extractMessagesFromInput([
    lifecycleLine('OTA_PROCESS', 'Node: 3201 Device Rebooted', '20:00:00.000'),
    lifecycleLine('OTA_PROCESS', 'Node: 3202 Device Rebooted', '20:01:00.000'),
    lifecycleLine('CCU_OTA_PROCESS', 'OTA Error: 50 register limit reached for Protocol Converter Node', '20:02:00.000')
  ].join('\n'));
  const model = ctx.buildSessionFromDecodedPackets([], raw.telemetryEvents).lifecycle;
  const start = ctx.parseTimestampMs('06-Dec 20:01:00.000'), end = ctx.parseTimestampMs('06-Dec 20:02:00.000');
  assert.equal(ctx.filterLifecycleEvents(model.events, { start, end }).length, 2);
  assert.equal(ctx.filterLifecycleEvents(model.events, { categories: ['reboot'] }).length, 2);
  assert.equal(ctx.filterLifecycleEvents(model.events, { categories: [] }).length, 0);
  assert.equal(ctx.filterLifecycleEvents(model.events, { targetLabel: 'Node 3202' }).length, 1);
  assert.equal(ctx.filterLifecycleEvents(model.events, { errorsOnly: true, query: '50 register' }).length, 1);
  assert.equal(model.errors.length, 1, 'ordinary filters do not erase the global error list');
  assert.equal(model.events.length, 3);
});

test('PCN sequence diagnostic changes and counter resets stay under their RF parent/slave', () => {
  const ctx = loadDecoder();
  const makePacket = (seq, runCount, status, errorCode, crc = 'match') => ({
    seq, timestamp: `06-Dec 20:00:0${seq}.000`, lineNumber: seq, nodeAddress: 3201,
    crcVerification: { status: crc }, protoSummary: { entries: [
      { slaveID: 2, seqRunCount: runCount, seqStatus: status, seqErrorCode: errorCode, isConnected: true },
      { slaveID: 0, seqRunCount: 0, seqStatus: 0, seqErrorCode: 0 }
    ] }
  });
  const session = { packets: [makePacket(1, 10, 0, 0), makePacket(2, 12, 1, 5),
    makePacket(3, 1, 1, 0), makePacket(4, 0, 1, 9, 'mismatch')], devicesMap: new Map() };
  const model = ctx.buildLifecycleModel(session, []);
  assert.equal(model.events.length, 4);
  assert.equal(model.errors.length, 1);
  const reset = model.events.find(event => event.status === 'warning');
  assert.match(reset.message, /PCN sequence run counter reset: 12.*1.*not proof of reboot/);
  assert.equal(reset.targets[0].label, 'PCN 3201 / Modbus slave 2');
  assert.equal(model.events.some(event => event.targets[0].label.includes('slave 0')), false);
});

test('PCN transmitted sequence metadata records explicit previous-to-current changes', () => {
  const ctx = loadDecoder();
  const event = (name, length, signature, timestamp, lineNumber) => ({
    kind: 'lifecycle', category: 'sequence', status: 'requested', tag: 'CCU_SERIAL', timestamp,
    lineNumber, nodeAddress: 3201, slaveId: 100, deviceRefs: [], message: 'SEQUENCE_METADATA',
    metadata: { name, lengthInBytes: length, signature, incomplete: false }
  });
  const model = ctx.buildLifecycleModel({ packets: [], devicesMap: new Map() }, [
    event('PCN_v6', 2262, 'old', '06-Dec 20:00:00.000', 1),
    event('PCN_v7', 2177, 'new', '06-Dec 20:01:00.000', 2)
  ]);
  assert.equal(model.events[1].metadata.changes.length, 3);
  assert.equal(model.events[1].metadata.changes.find(change => change.field === 'name').previous, 'PCN_v6');
  assert.equal(model.events[1].metadata.previousMetadataLine, 1);
});

test('simultaneous sequence metadata for different nodes is not collapsed as duplicate evidence', () => {
  const ctx = loadDecoder(), scanCtx = {};
  const events = [];
  for (const [address, thread] of [[3201, 1111], [3203, 2222]]) {
    for (const body of [`"lwMeshAddress" : ${address},`,
      '"messageType" : "CCU_TO_CM_OVER_USB_SEQUENCE_METADATA",', '"lengthInBytes" : 10,']) {
      const event = ctx.parseLogcatTelemetryLine(lifecycleLine('CCU_SERIAL', body, '20:00:00.000', thread), events.length + 1, scanCtx);
      if (event) events.push(event);
    }
  }
  const model = ctx.buildSessionFromDecodedPackets([], events).lifecycle;
  assert.equal(model.events.length, 2);
  assert.deepEqual(Array.from(model.events, event => event.nodeAddress), [3201, 3203]);
  const validation = ctx.parseLogcatTelemetryLine(lifecycleLine('OTA_PROCESS',
    '[VALIDATION] Found sequence update in cache, addresses: [3201, 3203]'), 20, {});
  const grouped = ctx.buildSessionFromDecodedPackets([], [validation]).lifecycle.events[0];
  assert.deepEqual(Array.from(grouped.targets, target => target.nodeAddress), [3201, 3203]);
  const online = ctx.parseLogcatTelemetryLine(lifecycleLine('OTA_PROCESS',
    'server Id is 100 and Is Device Online for address 3201 ? true'), 21, {});
  assert.equal(online.slaveId, 100);
});

function frame(ctx, data) {
  const crc = ctx.calculateModbusCrc(data);
  return [...data, crc & 255, crc >> 8];
}

test('PCN log packets cannot be mistaken for Connect RTU slaves on a coincidental CRC', () => {
  const ctx = loadDecoder();
  const bytes = frame(ctx, [110, 4, 0, 0, 0, 1]);
  assert.equal(ctx.isConnectRtuFrame(bytes), true);
  const packet = ctx.parseLogcatLineFast(
    `12-06 20:00:00.100 1546 2331 I CCU_SERIAL: [${bytes.join(', ')}]`, 1, {});
  assert.equal(packet.protocol, 'pcn');
  assert.equal(ctx.decodeSinglePacket(packet).kind, 'regSettings110');
  assert.equal(ctx.decodeSinglePacket(packet).connect, undefined);
  const nonFrame = frame(ctx, [108, 4, 50, 0, 1, 2, 3, 4]);
  assert.equal(ctx.isConnectRtuFrame(nonFrame), false);
  assert.equal(ctx.decodeSinglePacket({ bytes: nonFrame }).connect, undefined);
});

test('device groups separate RF node addresses from direct Modbus slave IDs', () => {
  const ctx = loadDecoder();
  assert.notEqual(ctx.deviceTransportGroup('3201'), ctx.deviceTransportGroup('connect:2'));
  assert.match(ctx.deviceTransportGroup('3201'), /PCN RF/);
  assert.equal(ctx.deviceTransportGroup('connect:2'), 'Unclassified ConnectModbus traffic');
  assert.equal(ctx.deviceTransportGroup('connect:2', { kind: 'connectNode' }), 'Connect Modbus slaves (Connect Nodes)');
  assert.equal(ctx.deviceTransportGroup('_unknown'), 'Unaddressed / Raw');
});

test('Connect transaction operation filters support all, one, multiple and no types', () => {
  const ctx = loadDecoder();
  const snapshots = ['READ_SEQUENCE_REG_INFO', 'READ_DIAGNOSTIC_INFO', 'CONNECT_NODE_WRITE']
    .map((operation, index) => ({ index, hasValueChanges: index !== 1, burstPackets: [{ connect: { operation } }] }));
  assert.equal(ctx.filterConnectTransactions(snapshots, null), snapshots);
  assert.deepEqual(ctx.filterConnectTransactions(snapshots, new Set(['READ_DIAGNOSTIC_INFO'])).map(s => s.index), [1]);
  assert.deepEqual(ctx.filterConnectTransactions(snapshots,
    new Set(['READ_SEQUENCE_REG_INFO', 'CONNECT_NODE_WRITE'])).map(s => s.index), [0, 2]);
  assert.equal(ctx.filterConnectTransactions(snapshots, new Set()).length, 0);
  assert.equal(ctx.filterConnectTransactions(snapshots, new Set(['TEST_OPERATION'])).length, 0);
  assert.deepEqual(ctx.filterConnectTransactions(snapshots, null, true).map(s => s.index), [0, 2]);
  assert.deepEqual(ctx.filterConnectTransactions(snapshots,
    new Set(['READ_DIAGNOSTIC_INFO', 'CONNECT_NODE_WRITE']), true).map(s => s.index), [2]);
  assert.equal(snapshots.length, 3);
});

test('worker and fallback progress report separate PCN and Connect counts for files and pasted logs', async () => {
  const ctx = loadDecoder();
  const pcn = '12-06 20:00:00.010 1546 2331 I CCU_SERIAL: [110, 129, 12, 40, 2, 2, 64, 156, 65, 156]';
  const text = [pcn, 'x'.repeat(4 * 1024 * 1024),
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :', '150')].join('\n');
  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const messages = [];
    const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: message => messages.push(message) } });
    vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
    await worker.self.onmessage({ data: input });
    const progress = messages.filter(message => message.type === 'progress');
    assert.deepEqual(JSON.parse(JSON.stringify(progress[0].counts)), { pcn: 1, connect: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(progress.at(-1).counts)), { pcn: 1, connect: 2 });
    assert.equal(progress.at(-1).found, 3);
    assert.equal(progress.at(-1).pct, 100);
    assert.deepEqual(JSON.parse(JSON.stringify(messages.find(message => message.type === 'done').counts)), { pcn: 1, connect: 2 });
  }
  const scanStart = source.indexOf('async function scanInBackground');
  vm.runInContext(source.slice(scanStart, source.indexOf('\n// --- Protobuf Low-Level', scanStart)), ctx);
  ctx.Blob = Blob;
  ctx.URL = { createObjectURL: () => 'test-worker', revokeObjectURL() {} };
  ctx.Worker = class { constructor() { throw new Error('Worker unavailable for fallback regression'); } };
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const updates = [];
    const result = await ctx.scanInBackground(input, (pct, lines, found, counts) => updates.push({ pct, lines, found, counts }));
    assert.deepEqual(JSON.parse(JSON.stringify(result.counts)), { pcn: 1, connect: 2 });
    assert.equal(updates.at(-1).pct, 100);
    assert.equal(updates.at(-1).found, result.packets.length);
    assert.deepEqual(JSON.parse(JSON.stringify(updates.at(-1).counts)), { pcn: 1, connect: 2 });
  }
  assert.equal(ctx.formatScanMessageCounts({ pcn: 1, connect: 2 }), '1 PCN msgs • 2 Connect Modbus msgs');
});

test('replacement file uploads clear stale state, reveal progress and ignore superseded scans', async () => {
  const ctx = loadDecoder();
  const classList = () => {
    const values = new Set(['collapsed']);
    return { add: value => values.add(value), remove: value => values.delete(value),
      contains: value => values.has(value), toggle(value, force) {
        if (force) values.add(value); else values.delete(value);
      } };
  };
  for (const name of ['decodedWorkspace', 'devicesCard', 'revisionsCard', 'pcnSettingsCard',
    'correlatedCard', 'headerActions', 'btnToggleInput', 'inputCardBody', 'fileLoadedBanner', 'scanProgressWrap']) {
    ctx[name] = { classList: classList() };
  }
  for (const name of ['badgeMsgCount', 'badgeDetectedMode', 'badgeStatus', 'scanProgressLabel',
    'scanProgressPct', 'scanProgressFill', 'headerSummaryPill', 'fileBannerName', 'fileBannerStats']) {
    ctx[name] = { textContent: '', style: {} };
  }
  Object.assign(ctx, { modeSelect: { value: 'auto' }, hexInput: { value: 'old text' }, activeScanId: 0,
    loadedFileMeta: { name: 'old.log' }, currentTelemetryEvents: [{ kind: 'old' }], activeTelemetryModel: { old: true },
    showToast() {} });
  vm.runInContext('parsedSession = { old: true }; let activePacketIndex = 0; let currentMsgPage = 0;', ctx);
  const scans = [];
  ctx.scanInBackground = (input, progress) => new Promise((resolve, reject) => scans.push({ input, progress, resolve, reject }));
  ctx.finalizeDecodedSession = (packets, collapse, label) => {
    ctx.completedFile = label;
    ctx.inputCardBody.classList.toggle('collapsed', collapse);
    vm.runInContext('parsedSession = { loaded: true }', ctx);
  };
  const start = source.indexOf('async function handleLogFile');
  vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2), ctx);
  const result = { packets: [{ connect: {} }], counts: { pcn: 0, connect: 1 },
    telemetryEvents: [], lines: 10, elapsedMs: 5 };
  const first = ctx.handleLogFile({ name: 'first.log', size: 10 });
  assert.equal(ctx.loadedFileMeta, null);
  assert.equal(ctx.activeTelemetryModel, null);
  assert.equal(ctx.currentTelemetryEvents.length, 0);
  assert.equal(vm.runInContext('parsedSession', ctx), null);
  assert.equal(ctx.inputCardBody.classList.contains('collapsed'), false);
  scans[0].resolve(result);
  await first;
  assert.equal(ctx.inputCardBody.classList.contains('collapsed'), true);
  const second = ctx.handleLogFile({ name: 'second.log', size: 20 });
  assert.equal(ctx.inputCardBody.classList.contains('collapsed'), false);
  assert.equal(ctx.loadedFileMeta, null);
  assert.equal(vm.runInContext('parsedSession', ctx), null);
  scans[1].progress(50, 5, 1, { pcn: 0, connect: 1 });
  assert.match(ctx.scanProgressPct.textContent, /0 PCN msgs.*1 Connect Modbus msgs/);
  const third = ctx.handleLogFile({ name: 'third.log', size: 30 });
  scans[1].progress(99, 9, 1, { pcn: 0, connect: 1 });
  assert.match(ctx.scanProgressLabel.textContent, /third.log/);
  scans[1].resolve(result);
  await second;
  assert.equal(ctx.loadedFileMeta, null);
  scans[2].resolve(result);
  await third;
  assert.equal(ctx.completedFile, 'third.log');
  assert.equal(ctx.loadedFileMeta.name, 'third.log');
  assert.match(ctx.fileBannerStats.textContent, /0 PCN msgs.*1 Connect Modbus msgs/);
});

function floats(values) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeFloatBE(v, i * 4));
  return [...b];
}

function request(ctx, op, start, count, slave = 98, data = []) {
  const fc = vm.runInContext(`CONNECT_OPERATIONS.${op}.fc`, ctx);
  return frame(ctx, [slave, fc, start >> 8, start & 255, count >> 8, count & 255,
    ...(fc === 16 ? [data.length, ...data] : [])]);
}

function log(bytes, suffix, ms = '100') {
  return `12-06 20:00:00.${ms} 1546 2331 D CCU_SERIAL_CONNECT: ${suffix} ${bytes.map(b => b.toString(16).padStart(2, '0')).join(' ')}`;
}

function transaction(ctx, op, start, count, data, slave = 98) {
  const req = request(ctx, op, start, count, slave, data);
  const fc = req[1];
  const res = frame(ctx, fc === 16 ? req.slice(0, 6) : [slave, fc, data.length, ...data]);
  const packets = ctx.extractMessagesFromInput([
    log(req, `sendRequestAndLockComm ${op}`),
    log(res, 'handleModbusResponse :', '150')
  ].join('\n'));
  return packets.map(p => ctx.decodeSinglePacket(p));
}

function manyTransactions(ctx, entries) {
  const lines = [];
  for (const { op, start, count, data, slave = 98, requestOnly = false, invalidResponse = false } of entries) {
    const req = request(ctx, op, start, count, slave, data);
    lines.push(log(req, `sendRequestAndLockComm ${op}`));
    if (!requestOnly) {
      const res = frame(ctx, req[1] === 16 ? req.slice(0, 6) : [slave, req[1], data.length, ...data]);
      if (invalidResponse) res[3] ^= 1;
      lines.push(log(res, 'handleModbusResponse :', '150'));
    }
  }
  return Array.from(ctx.extractMessagesFromInput(lines.join('\n')), p => ctx.decodeSinglePacket(p));
}

function pcnModuleEvidence(parentAddress, slaveId, offset, register = 40002) {
  const ref = n => `@00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const parent = ref(offset), module = ref(offset + 1), equip = ref(offset + 2), point = ref(offset + 3);
  return {
    point,
    lines: [
      `12-06 20:00:00.010 1546 2331 I Room_DB: HayStackEntity(Id=${parent.slice(1)}, allEntries={${parent}={id:${parent} addr:"${parentAddress}" domainName:"pcnDevice" pcn}})`,
      `12-06 20:00:00.020 1546 2331 I Room_DB: HayStackEntity(Id=${module.slice(1)}, allEntries={${module}={id:${module} addr:"${slaveId}" deviceRef:"${parent}" connectModule domainName:"connectNodeDevice"}})`,
      `12-06 20:00:00.030 1546 2331 I Room_DB: HayStackEntity(Id=${equip.slice(1)}, allEntries={${equip}={bacnetType:"device" id:${equip} deviceRef:"${module}" group:"${slaveId}" profile:"CONNECTNODE" connectModule}})`,
      `12-06 20:00:00.040 1546 2331 I CCU_MESSAGING: updated {id=${point}, equipRef=${equip}, group=${slaveId}, registerNumber=${register}, connectModule=marker}`
    ]
  };
}

function pcnPointWrite(point, value, ms, thread = 2331) {
  return `12-06 20:00:00.${ms} 1546 ${thread} I CCU_HS: PointWrite- ${point} : ${value}`;
}

test('a matching slave ID alone does not classify direct ConnectModbus traffic as a PCN module', async () => {
  const ctx = loadDecoder();
  const text = [
    '12-06 20:00:00.050 1546 2331 I CCU_SERIAL: [71, 129, 12, 0, 0, 109, 0, 0, 0, 8, 12, 18, 0, 26, 4, 8, 100, 16, 1, 26, 4, 8, 2, 16, 1]',
    '12-06 20:00:00.055 1546 2331 I CCU_SERIAL: [110, 129, 12, 40, 3, 2, 64, 156, 65, 156, 4, 2, 64, 156, 65, 156]',
    '12-06 20:00:00.060 1546 2331 I CCU_SERIAL: [110, 131, 12, 40, 27, 2, 64, 156, 65, 156, 108, 2, 64, 156, 65, 156, 143, 2, 64, 156, 65, 156, 247, 2, 64, 156, 65, 156]',
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    log(frame(ctx, [2, 3, 4, ...floats([10])]), 'handleModbusResponse :', '150'),
    log(request(ctx, 'CONNECT_NODE_WRITE', 40002, 2, 108, floats([80.1])), 'sendRequestAndLockComm CONNECT_NODE_WRITE', '200'),
    log(request(ctx, 'CONNECT_NODE_WRITE', 40002, 2, 143, floats([74.3])), 'sendRequestAndLockComm CONNECT_NODE_WRITE', '300'),
    log(request(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, 2), 'sendRequestAndLockComm READ_DIAGNOSTIC_INFO', '400'),
    log(frame(ctx, [2, 4, 94, ...Array(94).fill(0)]), 'handleModbusResponse :', '450'),
    '12-06 20:00:00.500 1546 1546 I ProfileTypes: Points:[{connectAddress=3202, group=2, profile=CONNECTNODE, connectModule=marker}, {deviceRef=@pcn-device, group=108, profile=CONNECTNODE, connectModule=marker}, {deviceRef=@pcn-device, group=143, profile=CONNECTNODE, connectModule=marker}]'
  ].join('\n');
  const paste = ctx.extractMessagesFromInput(text);
  const decoded = Array.from(paste, p => ctx.decodeSinglePacket(p));
  const session = ctx.buildSessionFromDecodedPackets(decoded, paste.telemetryEvents);
  const node = session.devicesMap.get('connect:2');
  assert.equal(node.identity.kind, 'connectNode');
  assert.equal(node.identity.nodeAddress, 3202);
  assert.deepEqual(Array.from(node.identity.pcnNodeAddresses), [3201]);
  assert.equal(ctx.deviceDisplayName(node.nodeKey, node.identity), 'Connect Node 3202 (slave 2)');
  assert.equal(ctx.deviceTransportGroup(node.nodeKey, node.identity), 'Connect Modbus slaves (Connect Nodes)');
  const nodeRows = ctx.correlateSingleNodeState(node.nodeKey, node.snapshots[0].state);
  assert.equal(nodeRows[0].nodeAddress, 3202);
  assert.equal(nodeRows[0].slaveId, 2);
  assert.match(ctx.buildCorrelatedRegisterCsv(nodeRows, true), /Connect Node address 3202, RTU slave 2/);
  assert.match(ctx.describeDeviceIdentity(node.identity), /configuration of PCN node 3201.*not merged/);
  assert.deepEqual(Array.from(session.devicesMap.get('3201').identity.configuredSlaveIds), [2, 3, 4, 100]);
  assert.equal(session.devicesMap.get('3201').packets.some(p => p.connect), false);
  ctx.session = session;
  vm.runInContext('parsedSession = session', ctx);
  session.activeNodeKey = 'connect:2';
  const telemetry = ctx.buildTelemetryModel(session, paste.telemetryEvents);
  assert.equal(telemetry.diagPoints[0].nodeAddress, 3202);
  assert.equal(telemetry.diagPoints[0].entries[0].slaveID, 2);
  assert.deepEqual(Array.from(session.devicesMap.get('3203').identity.configuredSlaveIds), [27, 108, 143, 247]);
  assert.equal(session.devicesMap.get('3203').packets.some(p => p.connect), false);
  for (const slave of [108, 143]) {
    const direct = session.devicesMap.get(`connect:${slave}`);
    assert.equal(direct.identity.kind, 'unclassified');
    assert.deepEqual(Array.from(direct.identity.pcnNodeAddresses), [3203]);
    assert.equal(direct.identity.nodeAddress, null);
    assert.equal(ctx.deviceTransportGroup(direct.nodeKey, direct.identity), 'Unclassified ConnectModbus traffic');
    assert.equal(ctx.deviceDisplayName(direct.nodeKey, direct.identity), `ConnectModbus slave ${slave} (Connect Node address not logged)`);
    assert.doesNotMatch(ctx.deviceDisplayName(direct.nodeKey, direct.identity), /PCN/);
    assert.match(ctx.describeDeviceIdentity(direct.identity), /configuration of PCN node 3203.*not merged/);
    assert.equal(direct.packets[0].deviceIdentity, direct.identity);
    assert.equal(direct.snapshots[0].connectComparison.status, 'initial');
  }

  const fallbackPackets = [], fallbackEvents = [], scanCtx = { seenPointNames: new Set() };
  text.split('\n').forEach((line, i) => {
    const event = ctx.parseLogcatTelemetryLine(line, i + 1, scanCtx);
    if (event) fallbackEvents.push(event);
    else {
      const packet = ctx.parseLogcatLineFast(line, i + 1, scanCtx);
      if (packet) fallbackPackets.push(packet);
    }
  });
  assert.equal(JSON.stringify(fallbackEvents), JSON.stringify(paste.telemetryEvents));
  assert.equal(JSON.stringify(fallbackPackets), JSON.stringify(Array.from(paste, ({ seq, ...packet }) => packet)));

  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const messages = [];
    const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: msg => messages.push(msg) } });
    vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
    await worker.self.onmessage({ data: input });
    const result = messages.find(m => m.type === 'done');
    assert.equal(JSON.stringify(result.telemetryEvents), JSON.stringify(paste.telemetryEvents));
    const workerSession = ctx.buildSessionFromDecodedPackets(
      Array.from(result.packets, p => ctx.decodeSinglePacket(p)), result.telemetryEvents);
    for (const key of session.deviceOrder) {
      assert.equal(JSON.stringify(workerSession.devicesMap.get(key).identity), JSON.stringify(session.devicesMap.get(key).identity));
    }
  }
});

test('direct writes with a complete point reference chain are attributed to the intended PCN module only', async () => {
  const ctx = loadDecoder();
  const a = pcnModuleEvidence(3203, 108, 100);
  const b = pcnModuleEvidence(3203, 143, 200);
  const c = pcnModuleEvidence(3201, 2, 300);
  const makeWrite = (slave, value) => request(ctx, 'CONNECT_NODE_WRITE', 40002, 2, slave, floats([value]));
  const nodeWrite = makeWrite(2, 20), moduleWrite = makeWrite(2, 10), write108 = makeWrite(108, 80.1);
  const write143 = makeWrite(143, 74.3);
  const text = [
    ...a.lines, ...b.lines, ...c.lines,
    '12-06 20:00:00.050 1546 1546 I ProfileTypes: Points:[{connectAddress=3202, group=2, profile=CONNECTNODE}]',
    log(request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 2), 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO', '100'),
    log(frame(ctx, [2, 3, 4, ...floats([5])]), 'handleModbusResponse :', '150'),
    pcnPointWrite(c.point, 10, '180'),
    log(moduleWrite, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '200'),
    log(frame(ctx, moduleWrite.slice(0, 6)), 'handleModbusResponse :', '250'),
    log(nodeWrite, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '300'),
    pcnPointWrite(a.point, 80.1, '350'),
    log(write108, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '400'),
    pcnPointWrite(b.point, 74.3, '450'),
    log(write143, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '500'),
    log(frame(ctx, write143.slice(0, 6)), 'handleModbusResponse :', '550')
  ].join('\n');
  const raw = ctx.extractMessagesFromInput(text);
  const decoded = Array.from(raw, p => ctx.decodeSinglePacket(p));
  const session = ctx.buildSessionFromDecodedPackets(decoded, raw.telemetryEvents);
  const connectNode = session.devicesMap.get('connect:2');
  assert.equal(connectNode.identity.kind, 'connectNode');
  assert.equal(connectNode.identity.nodeAddress, 3202);
  assert.equal(connectNode.packets.length, 3);
  assert.equal(connectNode.packets.at(-1).connect.values[0].val, 20);
  for (const [parent, slave, count] of [[3201, 2, 2], [3203, 108, 1], [3203, 143, 2]]) {
    const key = `connect:pcn:${parent}:${slave}`;
    const dev = session.devicesMap.get(key);
    assert.equal(dev.identity.kind, 'pcnModuleWrite');
    assert.equal(dev.packets.length, count);
    assert.equal(ctx.deviceDisplayName(key, dev.identity), `PCN ${parent} Connect Module ${slave} (direct write)`);
    assert.equal(ctx.deviceTransportGroup(key, dev.identity), ctx.deviceTransportGroup(String(parent)));
    assert.match(ctx.describeDeviceIdentity(dev.identity), /direct ConnectModbus serial channel, not as a PCN RF packet/);
    assert.match(ctx.describeDeviceIdentity(dev.identity), /acknowledgement is required/);
    assert.equal(dev.packets[0].connect.intendedPcnModule.parentPcnAddress, parent);
    assert.equal(dev.snapshots.length, 1);
    assert.equal(dev.snapshots[0].burstPackets.length, count);
    assert.equal(dev.snapshots[0].transaction.verified, count === 2);
  }

  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  for (const input of [{ text }, { file: new Blob([text]) }]) {
    const messages = [];
    const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: msg => messages.push(msg) } });
    vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
    await worker.self.onmessage({ data: input });
    const result = messages.find(m => m.type === 'done');
    assert.equal(JSON.stringify(result.telemetryEvents), JSON.stringify(raw.telemetryEvents));
    const workerSession = ctx.buildSessionFromDecodedPackets(
      Array.from(result.packets, p => ctx.decodeSinglePacket(p)), result.telemetryEvents);
    assert.deepEqual(Array.from(workerSession.deviceOrder), Array.from(session.deviceOrder));
    for (const key of session.deviceOrder) {
      assert.equal(JSON.stringify(workerSession.devicesMap.get(key).identity), JSON.stringify(session.devicesMap.get(key).identity));
    }
  }

  const noEvidence = ctx.buildSessionFromDecodedPackets(decoded, []);
  assert.ok(noEvidence.devicesMap.has('connect:108'));
  assert.equal(noEvidence.devicesMap.has('connect:pcn:3203:108'), false);
});

test('PCN module write attribution requires an unambiguous chain and matching thread, time, register, value and CRC', () => {
  const ctx = loadDecoder();
  const evidence = pcnModuleEvidence(3203, 108, 400);
  const req = request(ctx, 'CONNECT_NODE_WRITE', 40002, 2, 108, floats([80.1]));
  const requestLine = log(req, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '500');
  const matchingWrite = pcnPointWrite(evidence.point, 80.1, '450');
  const classify = lines => {
    const raw = ctx.extractMessagesFromInput(lines.join('\n'));
    return ctx.buildSessionFromDecodedPackets(Array.from(raw, p => ctx.decodeSinglePacket(p)), raw.telemetryEvents);
  };
  assert.ok(classify([...evidence.lines, matchingWrite, requestLine]).devicesMap.has('connect:pcn:3203:108'));
  assert.ok(classify([...evidence.lines.slice(1), matchingWrite, requestLine]).devicesMap.has('connect:108'));
  assert.ok(classify([...evidence.lines, pcnPointWrite(evidence.point, 80.1, '450', 2332), requestLine]).devicesMap.has('connect:108'));
  assert.ok(classify([...evidence.lines, pcnPointWrite(evidence.point, 80.2, '450'), requestLine]).devicesMap.has('connect:108'));
  const staleWrite = pcnPointWrite(evidence.point, 80.1, '450').replace('20:00:00', '19:59:58');
  assert.ok(classify([...evidence.lines, staleWrite, requestLine]).devicesMap.has('connect:108'));
  const wrongRegister = log(request(ctx, 'CONNECT_NODE_WRITE', 40004, 2, 108, floats([80.1])),
    'sendRequestAndLockComm CONNECT_NODE_WRITE', '500');
  assert.ok(classify([...evidence.lines, matchingWrite, wrongRegister]).devicesMap.has('connect:108'));
  const corrupt = [...req]; corrupt[corrupt.length - 1] ^= 1;
  assert.ok(classify([...evidence.lines, matchingWrite,
    log(corrupt, 'sendRequestAndLockComm CONNECT_NODE_WRITE', '500')]).devicesMap.has('connect:108'));
  const conflicting = evidence.lines[0].replace('addr:"3203"', 'addr:"3201"');
  assert.ok(classify([...evidence.lines, conflicting, matchingWrite, requestLine]).devicesMap.has('connect:108'));
});

test('missing, incomplete and conflicting device identities stay unclassified without guessing addresses', () => {
  const ctx = loadDecoder();
  const packets = transaction(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, floats([1]), 2);
  const unknown = ctx.buildSessionFromDecodedPackets(packets).devicesMap.get('connect:2');
  assert.equal(unknown.identity.kind, 'unclassified');
  assert.equal(unknown.identity.nodeAddress, null);
  assert.equal(ctx.deviceDisplayName(unknown.nodeKey, unknown.identity), 'ConnectModbus slave 2 (Connect Node address not logged)');
  assert.match(ctx.describeDeviceIdentity(unknown.identity), /no CONNECTNODE connectAddress\/group record/);
  assert.equal(ctx.parseConnectDeviceIdentityLine('{group=2, profile=CONNECTNODE, connectModule=marker}', 1), null);
  assert.equal(ctx.parseConnectDeviceIdentityLine('{connectAddress=3202, group=3202, profile=CONNECTNODE}', 1), null);
  assert.equal(ctx.parseConnectDeviceIdentityLine('{connectAddress=3202, group=2, profile=PCN}', 1), null);
  const scanCtx = {};
  const first = ctx.parseConnectDeviceIdentityLine('{"connectAddress":3202,"group":"2","profile":"CONNECTNODE"}', 1, scanCtx);
  assert.equal(ctx.parseConnectDeviceIdentityLine('{"connectAddress":3202,"group":"2","profile":"CONNECTNODE"}', 2, scanCtx), null);
  const second = ctx.parseConnectDeviceIdentityLine('{connectAddress=3302, group=2, profile=CONNECTNODE}', 3, scanCtx);
  const conflict = ctx.buildSessionFromDecodedPackets(packets, [first, second]).devicesMap.get('connect:2');
  assert.equal(conflict.identity.kind, 'unclassified');
  assert.equal(conflict.identity.nodeAddress, null);
  assert.match(ctx.deviceDisplayName(conflict.nodeKey, conflict.identity), /conflicting Connect Node addresses/);
  assert.match(ctx.describeDeviceIdentity(conflict.identity), /conflicting Connect Node addresses 3202\/3302/);
  const pcnPackets = [3201, 3203].map(address => ctx.decodeSinglePacket({
    protocol: 'pcn', bytes: [110, address & 255, address >> 8, 40, 2, 2, 64, 156, 65, 156]
  }));
  const ambiguousParent = ctx.buildSessionFromDecodedPackets([...pcnPackets, ...packets]).devicesMap.get('connect:2');
  assert.equal(ambiguousParent.identity.kind, 'unclassified');
  assert.match(ctx.describeDeviceIdentity(ambiguousParent.identity), /configuration of PCN node 3201\/3203/);
  const withPcn = ctx.buildSessionFromDecodedPackets([...pcnPackets, ...packets], [first]).devicesMap.get('connect:2');
  assert.equal(withPcn.identity.kind, 'connectNode');
  assert.equal(withPcn.identity.nodeAddress, 3202);
});

test('PCN server settings do not infer module or external-equipment type from slave IDs', () => {
  const ctx = loadDecoder();
  assert.equal(ctx.describePcnServer(100), 'Slave 100 (PCN native)');
  for (const id of [2, 3, 4, 27, 108, 143, 247]) {
    assert.equal(ctx.describePcnServer(id), `Slave ${id} (device type not specified)`);
  }
  const settings = ctx.decodeSinglePacket({
    protocol: 'pcn', bytes: [71, 129, 12, 0, 0, 109, 0, 0, 0, 8, 12, 18, 0, 26, 4, 8, 4, 16, 1]
  });
  const field = settings.fields.find(f => f.name === 'connectConfiguration_t[0]');
  assert.match(field.decodedVal, /Slave 4 \(device type not specified\)/);
  assert.doesNotMatch(field.decodedVal, /Connect Module/);
});

test('HTML scripts and shared worker compile', () => {
  for (const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
  const ctx = loadDecoder();
  const start = source.indexOf('const LOG_WORKER_SRC =');
  const end = source.indexOf('\nasync function scanInBackground', start);
  vm.runInContext(source.slice(start, end), ctx);
  new vm.Script(vm.runInContext('LOG_WORKER_SRC', ctx));
});

test('all 13 Connect operations decode with the CCU ranges and data widths', () => {
  const ctx = loadDecoder();
  const ops = vm.runInContext('CONNECT_OPERATIONS', ctx);
  assert.equal(Object.keys(ops).length, 13);
  for (const [op, spec] of Object.entries(ops)) {
    const start = spec.start ?? 40000;
    const count = spec.count ?? 2;
    const data = spec.type === 'float' ? floats(Array(count / 2).fill(1.5)) : Array(count * 2).fill(0);
    if (spec.type === 'reboot') data.splice(0, 2, 0x72, 0xD1);
    const [req, res] = transaction(ctx, op, start, count, data);
    assert.equal(req.connect.valid, true, `${op}: ${req.connect.issues}`);
    assert.equal(res.connect.valid, true, `${op}: ${res.connect.issues}`);
    assert.equal(res.connect.start, start);
    assert.equal(res.connect.count, count);
    assert.equal(req.crcVerification.status, 'match');
    assert.equal(res.crcVerification.status, 'match');
    const payload = spec.fc === 16 ? req : res;
    if (spec.type === 'float') {
      assert.equal(payload.connect.values.length, count / 2, op);
      assert.equal(payload.connect.values[0].val, 1.5);
      assert.equal(payload.connect.values[0].endReg, start + 1);
    } else if (spec.type !== 'diagnostic') {
      assert.equal(payload.connect.values.length, count, op);
    }
    if (spec.fc === 16) assert.equal(res.connect.values.length, 0, 'Acknowledgement is not a readback');
  }
});

test('all Connect operations compare mapped read responses or requested write values', () => {
  const ctx = loadDecoder();
  const operations = vm.runInContext('CONNECT_OPERATIONS', ctx);
  for (const [op, spec] of Object.entries(operations)) {
    const start = spec.start ?? 40000;
    const count = spec.count ?? 2;
    let before = spec.type === 'float' ? floats(Array(count / 2).fill(0)) : Array(count * 2).fill(0);
    let after = before.slice();
    if (spec.type === 'float') after = floats([10, ...Array(count / 2 - 1).fill(0)]);
    else if (spec.type === 'diagnostic') after[3] = 10;
    else if (spec.type === 'reboot') before = after = [0x72, 0xD1];
    else after[1] = 10;
    const packets = manyTransactions(ctx, [
      { op, start, count, data: before }, { op, start, count, data: after }
    ]);
    const dev = ctx.buildSessionFromDecodedPackets(packets).devicesMap.get('connect:98');
    assert.equal(dev.snapshots.length, 2, op);
    const [initial, next] = dev.snapshots;
    assert.equal(initial.connectComparison.status, 'initial', op);
    assert.equal(next.connectComparison.valueSource, spec.fc === 16 ? 'requested write' : 'read response', op);
    if (spec.type === 'reboot') {
      assert.equal(next.connectComparison.status, 'unchanged', op);
      assert.equal(dev.changeCount, 0, op);
      continue;
    }
    assert.equal(next.connectComparison.status, 'changed', op);
    assert.equal(next.connectComparison.changes.length, 1, op);
    assert.equal(next.connectComparison.changes[0].reg, start, op);
    assert.equal(next.connectComparison.changes[0].previousValue, 0, op);
    assert.equal(next.connectComparison.changes[0].currentValue, spec.type === 'sensor' ? 1 : 10, op);
    assert.equal(dev.changeCount, 1, op);
    const rows = ctx.correlateSingleNodeState(dev.nodeKey, next.state);
    assert.equal(rows.filter(row => row.change).length, 1, op);
    assert.equal(rows.find(row => row.change).change.reg, start, op);
  }
});

test('sequence changes use the previous valid same-operation response for the same slave', () => {
  const ctx = loadDecoder();
  const seq = (values, slave = 98, extra = {}) => ({
    op: 'READ_SEQUENCE_REG_INFO', start: 40000, count: 6, data: floats(values), slave, ...extra
  });
  const packets = manyTransactions(ctx, [
    seq([0, 0, 0]),
    { op: 'READ_SEQUENCE_ERROR_LINE_INFO', start: 60691, count: 3, data: [0, 1, 0, 0, 0, 0] },
    seq([7, 7, 7], 97),
    seq([0, 10, 0]),
    seq([0, 10, 0]),
    seq([0, 20, 0], 98, { invalidResponse: true }),
    seq([0, 0, 0], 98, { requestOnly: true }),
    seq([0, 11, 0])
  ]);
  const session = ctx.buildSessionFromDecodedPackets(packets);
  const dev = session.devicesMap.get('connect:98');
  const seqSnaps = dev.snapshots.filter(s => s.burstPackets[0].connect.operation === 'READ_SEQUENCE_REG_INFO');
  assert.deepEqual(Array.from(seqSnaps, s => s.connectComparison.status),
    ['initial', 'changed', 'unchanged', 'unavailable', 'unavailable', 'changed']);
  const change = seqSnaps[1].connectComparison.changes[0];
  assert.equal(change.regLabel, 'R40002-40003');
  assert.equal(change.previousValue, 0);
  assert.equal(change.currentValue, 10);
  assert.ok(seqSnaps[1].changes.some(c => c.text.includes('R40002-40003') && c.text.includes('0 → 10')));
  const rows = ctx.correlateSingleNodeState(dev.nodeKey, seqSnaps[1].state);
  assert.equal(rows.filter(row => row.change).length, 1);
  assert.equal(rows.find(row => row.change).registerNum, '40002-40003');
  const lastChange = seqSnaps[5].connectComparison.changes[0];
  assert.equal(lastChange.previousValue, 10);
  assert.equal(lastChange.currentValue, 11);
  assert.equal(session.devicesMap.get('connect:97').snapshots[0].connectComparison.status, 'initial');
  assert.equal(ctx.filterConnectTransactions(dev.snapshots, new Set(['READ_SEQUENCE_REG_INFO']), true).length, 2);
  const csv = ctx.buildCorrelatedRegisterCsv(rows, true);
  assert.match(csv, /ChangeFromPrevious/);
  assert.match(csv, /Changed: 0 → 10/);
  assert.doesNotMatch(ctx.buildCorrelatedRegisterCsv(rows, false), /ChangeFromPrevious/);
});

test('Connect comparison handles changed ranges, raw-only changes and signed zero', () => {
  const ctx = loadDecoder();
  const seq = (start, values) => ({
    op: 'READ_SEQUENCE_REG_INFO', start, count: values.length * 2, data: floats(values)
  });
  const packets = manyTransactions(ctx, [
    seq(40000, [1, 2]), seq(40002, [3, 4]), seq(40020, [9])
  ]);
  const snaps = ctx.buildSessionFromDecodedPackets(packets).devicesMap.get('connect:98').snapshots;
  assert.equal(snaps[1].connectComparison.comparedCount, 1);
  assert.equal(snaps[1].connectComparison.addedCount, 1);
  assert.equal(snaps[1].connectComparison.missingCount, 1);
  assert.equal(snaps[1].connectComparison.changes[0].reg, 40002);
  assert.equal(snaps[1].connectComparison.changes[0].previousValue, 2);
  assert.equal(snaps[1].connectComparison.changes[0].currentValue, 3);
  assert.equal(snaps[2].connectComparison.status, 'no-overlap');
  assert.equal(snaps[2].connectComparison.changes.length, 0);
  assert.match(ctx.formatConnectComparison(snaps[2].connectComparison), /No overlapping registers/);

  const before = Array(94).fill(0);
  for (const [i, byte] of [...Buffer.from('Name')].entries()) before[36 + i] = byte;
  const after = before.slice();
  after[57] = 1;
  const diagnostic = ctx.buildSessionFromDecodedPackets(manyTransactions(ctx, [
    { op: 'READ_DIAGNOSTIC_INFO', start: 60600, count: 47, data: before },
    { op: 'READ_DIAGNOSTIC_INFO', start: 60600, count: 47, data: after }
  ])).devicesMap.get('connect:98').snapshots[1].connectComparison.changes[0];
  assert.equal(diagnostic.reg, 60618);
  assert.equal(diagnostic.rawOnly, true);
  assert.match(ctx.formatConnectChangeDetails(diagnostic), /Raw bytes changed:.*decoded value unchanged/);

  const zeroSnaps = ctx.buildSessionFromDecodedPackets(manyTransactions(ctx, [
    seq(40000, [0]), seq(40000, [-0])
  ])).devicesMap.get('connect:98').snapshots;
  const zeroChange = zeroSnaps[1].connectComparison.changes[0];
  assert.equal(Object.is(zeroChange.currentValue, -0), true);
  assert.equal(ctx.formatConnectChangeDetails(zeroChange), 'Changed: 0 → -0');
});

test('request-only writes compare requested values without claiming readback', () => {
  const ctx = loadDecoder();
  const entry = value => ({
    op: 'CONNECT_NODE_WRITE', start: 40000, count: 2, data: floats([value]), requestOnly: true
  });
  const dev = ctx.buildSessionFromDecodedPackets(manyTransactions(ctx, [entry(0), entry(10)]))
    .devicesMap.get('connect:98');
  const next = dev.snapshots[1];
  assert.equal(next.transaction.verified, false);
  assert.match(next.transaction.detail, /requested, not confirmed/);
  assert.equal(next.connectComparison.valueSource, 'requested write');
  assert.equal(next.connectComparison.changes[0].currentValue, 10);
  assert.match(ctx.formatConnectComparison(next.connectComparison), /previous requested write/);
});

test('Connect comparisons follow value-packet order when responses are interleaved', () => {
  const ctx = loadDecoder();
  const laterResponse = transaction(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, floats([10]));
  const earlierResponse = transaction(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, floats([0]));
  const packets = [laterResponse[0], earlierResponse[0], earlierResponse[1], laterResponse[1]];
  packets.forEach((packet, index) => { packet.lineNumber = packet.seq = index + 1; });
  laterResponse[0].connect.requestLine = laterResponse[1].connect.requestLine = 1;
  earlierResponse[0].connect.requestLine = earlierResponse[1].connect.requestLine = 2;
  const snapshots = ctx.buildDeviceSnapshots('connect:98', packets).snapshots;
  assert.equal(snapshots[1].connectComparison.status, 'initial');
  assert.equal(snapshots[0].connectComparison.status, 'changed');
  assert.equal(snapshots[0].connectComparison.previousSeq, 3);
  assert.equal(snapshots[0].connectComparison.changes[0].previousValue, 0);
  assert.equal(snapshots[0].connectComparison.changes[0].currentValue, 10);
});

test('sensor bus uses single signed registers and scales only temperature/humidity', () => {
  const ctx = loadDecoder();
  const data = Array(25).fill([0, 123]).flat();
  data.splice(10, 2, 0xFF, 0x9C);
  const [, res] = transaction(ctx, 'READ_SENSOR_BUS_VALUES', 60037, 25, data);
  assert.equal(res.connect.values[0].val, 12.3);
  assert.equal(res.connect.values[2].val, 123);
  assert.equal(res.connect.values[5].val, -10);
  assert.equal(res.connect.values[24].name, 'Sensor bus Pressure 4');
  assert.equal(res.connect.values[24].reg, 60061);
});

test('diagnostic metadata, signed int32 counts and separate error-line registers', () => {
  const ctx = loadDecoder();
  const data = Buffer.alloc(94);
  data.writeInt32BE(123456, 0);
  for (let i = 0; i < 16; i++) data[4 + i] = i;
  data.write('Sequence Alpha', 36);
  data.writeInt32BE(70000, 80);
  data.writeInt16BE(15, 84);
  data.writeInt16BE(40, 86);
  data.writeInt16BE(2, 88);
  data.writeInt16BE(5, 90);
  const [, res] = transaction(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, [...data], 97);
  const at = reg => res.connect.values.find(v => v.reg === reg);
  assert.equal(at(60600).val, 123456);
  assert.equal(at(60602).val, '000102030405060708090A0B0C0D0E0F');
  assert.equal(at(60618).val, 'Sequence Alpha');
  assert.equal(at(60640).val, 70000);
  assert.equal(res.protoSummary.entries[0].seqMaxRunTime, 40);
  assert.equal(at(60690), undefined);
  ctx.session = ctx.buildSessionFromDecodedPackets([res]);
  vm.runInContext('parsedSession = session', ctx);
  const diagnosticModel = ctx.buildTelemetryModel(ctx.session, []);
  assert.equal(diagnosticModel.diagPoints.length, 1);
  assert.equal(diagnosticModel.diagPoints[0].entries[0].seqRunCount, 70000);
  const [, lines] = transaction(ctx, 'READ_SEQUENCE_ERROR_LINE_INFO', 60691, 3, [0, 12, 0, 23, 0, 34], 97);
  assert.deepEqual(Array.from(lines.connect.values, v => v.reg), [60691, 60692, 60693]);
  assert.deepEqual(Array.from(lines.connect.values, v => v.val), [12, 23, 34]);
});

test('missing/stale/wrong-slave requests, exceptions, CRC and malformed frames are explicit', () => {
  const ctx = loadDecoder();
  const req = request(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16);
  const res = frame(ctx, [98, 4, 32, ...floats(Array(8).fill(1))]);
  const parse = text => Array.from(ctx.extractMessagesFromInput(text), p => ctx.decodeSinglePacket(p));
  const standalone = ctx.decodeConnectPacket({ bytes: res }, 'response');
  assert.equal(standalone.connect.valid, false);
  assert.equal(standalone.connect.values[0].reg, null);
  assert.match(standalone.connect.issues.join(' '), /request context/);
  for (const response of [
    log(res, 'handleModbusResponse :', '150').replace('20:00:00', '20:00:02'),
    log(frame(ctx, [97, 4, 32, ...floats(Array(8).fill(1))]), 'handleModbusResponse :')
  ]) {
    const packets = parse(`${log(req, 'sendRequestAndLockComm READ_UNIVERSAL_INPUT_MAPPED_VALUES')}\n${response}`);
    assert.equal(packets[1].connect.matched, false);
    assert.equal(packets[1].connect.inferred, true);
    assert.match(packets[1].connect.operationSource, /^Function code and register count; fixed/);
  }
  const ambiguous = parse(`${log(req, 'sendRequestAndLockComm READ_UNIVERSAL_INPUT_MAPPED_VALUES')}\n${log(frame(ctx, [98, 4, 4, 0, 1, 0, 2]), 'handleModbusResponse :').replace('20:00:00', '20:00:02')}`)[1];
  assert.equal(ambiguous.connect.valid, false);
  assert.equal(ambiguous.connect.start, undefined);
  const exception = parse(`${log(req, 'sendRequestAndLockComm READ_UNIVERSAL_INPUT_MAPPED_VALUES')}\n${log(frame(ctx, [98, 132, 2]), 'handleModbusResponse :', '150')}`)[1];
  assert.equal(exception.connect.exception, true);
  assert.match(exception.connect.issues.join(' '), /Illegal data address/);
  const corrupt = res.slice();
  corrupt[4] ^= 1;
  const badCrc = parse(`${log(req, 'sendRequestAndLockComm READ_UNIVERSAL_INPUT_MAPPED_VALUES')}\n${log(corrupt, 'handleModbusResponse :', '150')}`)[1];
  assert.equal(badCrc.crcVerification.status, 'mismatch');
  assert.equal(badCrc.connect.valid, false);
  const short = frame(ctx, [98, 4, 2, 0, 0]);
  const badSize = parse(`${log(req, 'sendRequestAndLockComm READ_UNIVERSAL_INPUT_MAPPED_VALUES')}\n${log(short, 'handleModbusResponse :', '150')}`)[1];
  assert.match(badSize.connect.issues.join(' '), /count mismatch/);
  for (const bytes of [[], [98], [98, 4], [98, 4, 32]]) {
    assert.equal(ctx.decodeConnectPacket({ bytes }, 'response').connect.valid, false);
  }
});

test('responses whose request lines were dropped are attributed from the CCU operation log', async () => {
  const ctx = loadDecoder();
  const at = (ms, text) => `12-05 16:42:00.${ms}  1546  6092 I CCU_SERIAL_CONNECT: ${text}`;
  const hex = bytes => bytes.map(b => b.toString(16).padStart(2, '0')).join(' ');
  const points = [40000, 40002, 40004].map((reg, i) => at('100', `Point Info: @p${i}, 2, ${reg}`));
  const seqReq = request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 6, 2);
  const seqRes = frame(ctx, [2, 3, 12, ...floats([10, 0, 2.5])]);
  const diagReq = request(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, 2);
  const diagRes = frame(ctx, [2, 4, 94, 0, 0, 0x0b, 0xde, ...Array(90).fill(0)]);
  const errRes = frame(ctx, [2, 4, 6, 0, 7, 0, 0, 0, 0]);
  const text = [
    ...points, at('110', `sendRequestAndLockComm READ_SEQUENCE_REG_INFO ${hex(seqReq)}`),
    at('150', `handleModbusResponse : ${hex(seqRes)}`), at('150', 'CommLock unlock :ConnectModbusSerialComm 8'),
    // next cycle: Point Info for 40002 dropped by logcat and no request line
    points[0], points[2], at('300', `handleModbusResponse : ${hex(seqRes)}`),
    at('300', 'READ_SEQUENCE_REG_INFO response received SerialMessage [...]'),
    // diagnostic request logged, but the dropped error-line request's response arrives first
    at('400', `sendRequestAndLockComm READ_DIAGNOSTIC_INFO ${hex(diagReq)}`),
    at('450', `handleModbusResponse : ${hex(errRes)}`), at('450', 'CommLock unlock :ConnectModbusSerialComm 12'),
    at('600', `handleModbusResponse : ${hex(diagRes)}`), at('600', 'CommLock unlock :ConnectModbusSerialComm 7')
  ].join('\n');
  const decoded = Array.from(ctx.extractMessagesFromInput(text), p => ctx.decodeSinglePacket(p));
  const responses = decoded.filter(p => p.connect.direction === 'response');
  assert.deepEqual(Array.from(responses, p => p.connect.operation),
    ['READ_SEQUENCE_REG_INFO', 'READ_SEQUENCE_REG_INFO', 'READ_SEQUENCE_ERROR_LINE_INFO', 'READ_DIAGNOSTIC_INFO']);
  assert.ok(responses.every(p => p.connect.valid), JSON.stringify(responses.map(p => p.connect.issues)));
  assert.match(responses[0].connect.operationSource, /confirmed by CCU operation log/);
  assert.match(responses[1].connect.operationSource, /CCU operation log; range from the previous logged sequence request/);
  assert.equal(JSON.stringify(responses[1].connect.values.map(v => [v.reg, v.pointId, v.val])), JSON.stringify([[40000, '@p0', 10], [40002, '@p1', 0], [40004, '@p2', 2.5]]));
  assert.equal(JSON.stringify(responses[2].connect.values.map(v => [v.reg, v.val])), '[[60691,7],[60692,0],[60693,0]]');
  assert.equal(responses[3].connect.matched, true);
  assert.equal(responses[3].connect.values.find(v => v.reg === 60600).val, 3038);
  const dev = ctx.buildSessionFromDecodedPackets(decoded.map((p, i) => ({ ...p, seq: i + 1 }))).devicesMap.get('connect:2');
  assert.ok(dev.snapshots.every(s => s.transaction.verified), JSON.stringify(dev.snapshots.map(s => s.transaction)));
  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  const messages = [];
  const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: msg => messages.push(msg) } });
  vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
  await worker.self.onmessage({ data: { text } });
  const paste = ctx.extractMessagesFromInput(text);
  assert.equal(JSON.stringify(messages.find(m => m.type === 'done').packets.map(p => p.connect)), JSON.stringify(Array.from(paste, p => p.connect)));
});

test('write acknowledgement mismatches and incorrect reboot commands remain warnings', () => {
  const ctx = loadDecoder();
  const req = request(ctx, 'CONNECT_MODULE_REBOOT_WRITE', 60000, 1, 98, [0x72, 0xD1]);
  const badAck = frame(ctx, [98, 16, 0xEA, 0x61, 0, 1]);
  const packets = ctx.extractMessagesFromInput(`${log(req, 'sendRequestAndLockComm CONNECT_MODULE_REBOOT_WRITE')}\n${log(badAck, 'handleModbusResponse :', '150')}`);
  assert.match(ctx.decodeSinglePacket(packets[1]).connect.issues.join(' '), /acknowledgement address/);
  const [bad] = transaction(ctx, 'CONNECT_MODULE_REBOOT_WRITE', 60000, 1, [0, 1]);
  assert.match(bad.connect.issues.join(' '), /0x72D1/);
});

test('float pairs remain combined for zero values and reject non-finite payloads', () => {
  const ctx = loadDecoder();
  const [, zero] = transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, floats(Array(8).fill(0)));
  assert.equal(zero.connect.values.length, 8);
  assert.equal(zero.connect.values[0].type, 'float32');
  assert.equal(zero.connect.values[0].val, 0);
  const [, bad] = transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, floats([NaN, ...Array(7).fill(0)]));
  assert.equal(bad.connect.valid, false);
  assert.match(bad.connect.issues.join(' '), /Non-finite float32/);
});

test('paste, worker and fallback scanner agree on mixed logs and dynamic point IDs', async () => {
  const ctx = loadDecoder();
  const req = request(ctx, 'READ_SEQUENCE_REG_INFO', 40000, 2, 97);
  const res = frame(ctx, [97, 3, 4, ...floats([-2.5])]);
  const text = [
    '12-06 20:00:00.090 1546 2331 D CCU_SERIAL_CONNECT: Point Info: @abc-123, 97, 40000',
    log(req, 'sendRequestAndLockComm READ_SEQUENCE_REG_INFO'),
    '12-06 20:00:00.120 1546 2331 I CCU_SERIAL: [110, 129, 12, 40, 100, 2, 64, 156, 65, 156]',
    log(res, 'handleModbusResponse :', '150')
  ].join('\n');
  const paste = ctx.extractMessagesFromInput(text);
  assert.equal(paste.length, 3);
  const decoded = Array.from(paste, p => ctx.decodeSinglePacket(p));
  assert.match(decoded[2].connect.values[0].name, /@abc-123/);
  assert.equal(decoded[1].nodeAddress, 3201);
  assert.equal(decoded[1].kind, 'regSettings110');
  ctx.applyConnectPointNames(decoded, [{ kind: 'pointName', pointId: '@abc-123', dis: 'site>room-sequence-Supply Air Temperature' }]);
  assert.equal(decoded[2].connect.values[0].name, 'Supply Air Temperature');
  assert.equal(decoded[2].fields.find(f => f.category === 'Register Values').name, 'Supply Air Temperature');
  const scanCtx = { seenPointNames: new Set() };
  const fallback = text.split('\n').map((line, i) => ctx.parseLogcatLineFast(line, i + 1, scanCtx)).filter(Boolean);
  assert.equal(JSON.stringify(fallback), JSON.stringify(Array.from(paste, ({ seq, ...p }) => p)));
  const start = source.indexOf('const LOG_WORKER_SRC =');
  vm.runInContext(source.slice(start, source.indexOf('\nasync function scanInBackground', start)), ctx);
  const messages = [];
  const worker = vm.createContext({ TextDecoder, performance, self: { postMessage: msg => messages.push(msg) } });
  vm.runInContext(vm.runInContext('LOG_WORKER_SRC', ctx), worker);
  await worker.self.onmessage({ data: { text } });
  const result = messages.find(m => m.type === 'done');
  assert.equal(result.packets.length, 3);
  assert.equal(JSON.stringify(result.packets[2].connect), JSON.stringify(paste[2].connect));
});

test('Connect slaves isolate from PCN nodes across snapshots, filters and telemetry', () => {
  const ctx = loadDecoder();
  const data = floats(Array(8).fill(2.5));
  const packets = [...transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, data),
    ...transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, data, 97)];
  packets.forEach((p, i) => { p.seq = i + 1; });
  const session = ctx.buildSessionFromDecodedPackets(packets);
  assert.deepEqual(Array.from(session.deviceOrder), ['connect:97', 'connect:98']);
  ctx.session = session;
  vm.runInContext('parsedSession = session', ctx);
  const dev = ctx.getActiveDevice();
  assert.equal(dev.snapshots.length, 1);
  assert.equal(ctx.getDeviceScopedMessages(dev, dev.snapshots[0], 'read').length, 2);
  assert.equal(ctx.getDeviceScopedMessages(dev, dev.snapshots[0], 'write').length, 0);
  const rows = ctx.correlateSingleNodeState(dev.nodeKey, dev.snapshots[0].state);
  assert.equal(rows.length, 8);
  assert.equal(rows[0].registerNum, '60200-60201');
  const model = ctx.buildTelemetryModel(session, []);
  assert.equal(model.regSeries.length, 8);
  assert.equal(model.regSeries[0].points.length, 1);
  assert.match(model.regSeries[0].label, /^S97 /);
  assert.equal(model.regSeries[0].latest, 2.5);
});

test('unaddressed PCN telemetry remains accessible alongside Connect-only packets', () => {
  const ctx = loadDecoder();
  const packets = transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, floats(Array(8).fill(1)));
  const events = [
    { kind: 'pointName', pointId: '@old', dis: 'site>room-equip-UI1 - Voltage' },
    { kind: 'pointName', pointId: '@new', dis: 'site>room-equip-UI1 - Voltage' },
    { kind: 'regValue', pointId: '@old', reg: 40000, val: 1, rawVal: 1, deviceType: 'PCN_NATIVE_DEVICE', lineNumber: 10 },
    { kind: 'regValue', pointId: '@new', reg: 40000, val: 2, rawVal: 2, deviceType: 'PCN_NATIVE_DEVICE', lineNumber: 200 }
  ];
  const session = ctx.buildSessionFromDecodedPackets(packets, events);
  assert.ok(session.deviceOrder.includes('_unknown'));
  ctx.session = session;
  vm.runInContext("parsedSession = session; parsedSession.activeNodeKey = '_unknown'", ctx);
  const model = ctx.buildTelemetryModel(session, events);
  assert.equal(model.regSeries.length, 1);
  assert.equal(model.regSeries[0].points.length, 2);
  assert.equal(model.regSeries[0].label, 'R40000–40001 • UI1 - Voltage');
  assert.equal(model.regSeries[0].pointIds.length, 2);
  vm.runInContext("parsedSession.activeNodeKey = 'connect:98'", ctx);
  assert.equal(ctx.buildTelemetryModel(session, events).regSeries.length, 8);
});

function telemetryFixture() {
  const entry = (n) => ({
    slaveID: 100, isConnected: n !== 1, seqLastRunTime: n, seqMaxRunTime: n * 2,
    seqRunCount: n, seqErrorCode: n === 1 ? 1 : 0, seqErrorLine1: 0, seqErrorLine2: 0, seqErrorLine3: 0
  });
  const points = [0, 1, 2].map(n => ({ tsMs: n * 600000, ts: `sample${n}`, val: n * 10 }));
  return {
    diagPoints: points.map((p, n) => ({ ...p, lqi: 100 + n, rssi: -50, entries: [entry(n)] })),
    diagSlaves: [100], slaveStatsMap: new Map(),
    cycleEvents: points.map(p => ({ ...p, status: 'ok', detail: 'Processed' })),
    heartbeatEvents: points,
    regSeries: [{ key: 'CONNECT|98|60200', label: 'Connect UI1', reg: 60200, deviceType: 'CONNECT Read',
      pointId: '--', min: 0, max: 20, latest: 20, distinct: new Set([0, 10, 20]), points }]
  };
}

test('Connect register table separates wire words, decoded floats, slots and address spaces', () => {
  const ctx = loadDecoder();
  const read = transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, floats(Array(8).fill(2.5)));
  const readRows = ctx.correlateSingleNodeState('connect:98', { connectPackets: read });
  assert.equal(readRows.length, 8);
  assert.equal(readRows[0].wordVal, '[16416, 0]');
  assert.match(readRows[0].pairHint, /UI 1: 2\.5 \(float32, big-endian\)/);
  assert.equal(readRows[0].slotIndex, '0..1');
  assert.equal(readRows[1].slotIndex, '2..3');
  assert.equal(readRows[0].registerNum, '60200-60201');
  assert.equal(readRows[0].regType, 'Input / float32');
  assert.equal(readRows[0].roleLabel, 'READ (FC04)');
  assert.equal(readRows[0].canPairNext, false);
  const write = transaction(ctx, 'WRITE_UNIVERSAL_INPUT_MAPPING_CONFIG', 60200, 8, Array(8).fill([0, 3]).flat());
  const writeRows = ctx.correlateSingleNodeState('connect:98', { connectPackets: write });
  assert.equal(writeRows.length, 8);
  assert.equal(writeRows[0].wordVal, '[3]');
  assert.equal(writeRows[0].slotIndex, '0');
  assert.equal(writeRows[0].registerNum, '60200');
  assert.equal(writeRows[0].regType, 'Holding / int16');
  assert.equal(writeRows[0].roleLabel, 'CONFIG WRITE (FC16)');
  assert.equal(ctx.summarizeConnectTransaction(write).status, 'Write acknowledged');
});

test('Connect raw hex wraps in both tables without changing bytes or PCN styling', () => {
  const ctx = loadDecoder();
  const data = Buffer.alloc(94);
  for (let i = 0; i < 16; i++) data[4 + i] = 0xA0 + i;
  const packets = transaction(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, [...data], 100);
  packets.forEach((p, i) => { p.seq = i + 1; });
  const response = packets[1];
  ctx.session = ctx.buildSessionFromDecodedPackets(packets);
  const snapshot = ctx.session.devicesMap.get('connect:100').snapshots[0];
  ctx.session.correlatedRows = ctx.correlateSingleNodeState('connect:100', snapshot.state);
  vm.runInContext('parsedSession = session', ctx);

  const classList = () => {
    const classes = new Set();
    return {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); }
    };
  };
  const registerTable = { classList: classList() };
  const fieldsTable = { classList: classList() };
  const elements = {
    'correlated-table': registerTable,
    'decoded-table': fieldsTable,
    'connect-register-notice': { classList: classList() },
    'correlated-title': {},
    'revisions-title': {},
    'revision-filter-group': { classList: classList() },
    'connect-transaction-filters': { classList: classList() },
    'connect-changes-filter': { classList: classList() },
    'connect-changes-only': {},
    'connect-transaction-options': {}
  };
  const registerRows = [];
  const fieldRows = [];
  ctx.document = {
    getElementById: id => elements[id],
    querySelectorAll: () => [],
    createElement: () => ({ dataset: {}, addEventListener() {} })
  };
  ctx.regGroupModeSelect = { classList: classList() };
  ctx.floatEndianModeSelect = { classList: classList() };
  ctx.correlatedCard = { classList: classList() };
  ctx.correlatedTsBadge = { style: {} };
  ctx.correlatedCrcBadge = {};
  ctx.correlatedTableBody = { appendChild: row => registerRows.push(row) };
  ctx.revisionsCard = { classList: classList() };
  ctx.splitOverview = { classList: classList() };
  ctx.revisionsCountBadge = {};
  ctx.revisionList = {};
  ctx.currentCorrRoleFilter = 'all';
  ctx.tableBody = { appendChild: row => fieldRows.push(row) };
  ctx.currentSearchTerm = '';
  ctx.currentCategoryFilter = 'all';
  ctx.activeFieldCount = {};

  const hex = 'A0 A1 A2 A3 A4 A5 A6 A7 A8 A9 AA AB AC AD AE AF';
  ctx.renderCorrelatedTable();
  const identity = registerRows.find(row => row.innerHTML.includes('Sequence metadata identity'));
  assert.ok(identity.innerHTML.includes(`class="col-hex connect-hex">${hex}</td>`));
  assert.doesNotMatch(identity.innerHTML, /\(PCN\)/);
  assert.equal(registerTable.classList.contains('connect-register-table'), true);

  vm.runInContext('connectChangesOnly = true', ctx);
  ctx.applyConnectTransactionFilters();
  assert.equal(ctx.revisionList.textContent, 'No transactions match the selected filters.');
  assert.match(elements['connect-register-notice'].textContent, /previously selected transaction/);
  vm.runInContext('connectChangesOnly = false', ctx);
  ctx.renderCorrelatedTable();
  assert.doesNotMatch(elements['connect-register-notice'].textContent, /previously selected transaction/);

  ctx.renderFieldsTable(response);
  const field = fieldRows.find(row => row.dataset.fieldName === 'Sequence metadata identity');
  assert.ok(field.innerHTML.includes(`class="col-hex connect-hex" title="${hex}"`));
  assert.equal(fieldsTable.classList.contains('connect-fields-table'), true);
  assert.match(html, /\.col-hex\.connect-hex\s*\{[^}]*white-space:\s*normal\s*;/);

  fieldRows.length = 0;
  ctx.renderFieldsTable({ ...response, connect: null });
  assert.equal(fieldsTable.classList.contains('connect-fields-table'), false);
  assert.ok(fieldRows.find(row => row.dataset.fieldName === 'Sequence metadata identity')
    .innerHTML.includes(`class="col-hex" title="${hex}"`));
  ctx.session.devicesMap.set('3201', { nodeKey: '3201', snapshots: [] });
  ctx.session.activeNodeKey = '3201';
  ctx.session.correlatedRows = [{ ...ctx.session.correlatedRows[0], source: 'pcn' }];
  registerRows.length = 0;
  ctx.renderCorrelatedTable();
  assert.match(registerRows[0].innerHTML, /\(PCN\)/);
  ctx.session.correlatedRows = [];
  ctx.renderCorrelatedTable();
  assert.equal(registerTable.classList.contains('connect-register-table'), false);
});

test('unmatched and invalid Connect responses are raw-only, not mapped or selected over validated data', () => {
  const ctx = loadDecoder();
  const valid = transaction(ctx, 'READ_UNIVERSAL_INPUT_MAPPED_VALUES', 60200, 16, floats(Array(8).fill(2.5)));
  const unknown = ctx.decodeConnectPacket({ bytes: frame(ctx, [98, 4, 2, 255, 255]), seq: 3, lineNumber: 30 }, 'response');
  assert.equal(unknown.connect.values[0].val, 65535);
  assert.equal(unknown.connect.values[0].type, 'uint16');
  assert.match(unknown.connect.values[0].name, /unmapped/);
  assert.equal(ctx.correlateSingleNodeState('connect:98', { connectPackets: [unknown] }).length, 0);
  assert.equal(ctx.summarizeConnectTransaction([unknown]).status, 'Validation warning');
  valid.forEach((p, i) => { p.seq = i + 1; });
  const session = ctx.buildSessionFromDecodedPackets([...valid, unknown]);
  const dev = session.devicesMap.get('connect:98');
  assert.equal(session.activeSnapshotIdx, 0);
  assert.equal(dev.snapshots[1].transaction.verified, false);
  assert.equal(dev.snapshots[0].hasSettingsChange, false);
  assert.equal(dev.cfgPackets.length, 0);
  const standaloneRequest = { ...valid[0], lineNumber: undefined,
    connect: { ...valid[0].connect, requestLine: undefined } };
  const standaloneResponse = { ...unknown, lineNumber: undefined };
  assert.equal(ctx.buildDeviceSnapshots('connect:98', [standaloneRequest, standaloneResponse]).snapshots.length, 2);
});

test('Connect diagnostics never render as PCN settings, and request-only writes remain unconfirmed', () => {
  const ctx = loadDecoder();
  const diagnostic = transaction(ctx, 'READ_DIAGNOSTIC_INFO', 60600, 47, Array(94).fill(0));
  const session = ctx.buildSessionFromDecodedPackets(diagnostic);
  ctx.session = session;
  vm.runInContext('parsedSession = session', ctx);
  let collapsed = false;
  ctx.pcnSettingsCard = { classList: { add(name) { collapsed = name === 'collapsed'; } } };
  assert.doesNotThrow(() => ctx.renderPcnSettingsCard());
  assert.equal(collapsed, true);
  const write = transaction(ctx, 'WRITE_ANALOG_OUTPUT_MAPPED_VALUES', 60356, 8, floats(Array(4).fill(5)));
  const summary = ctx.summarizeConnectTransaction([write[0]]);
  assert.equal(summary.verified, false);
  assert.equal(summary.status, 'Request only');
  assert.match(summary.detail, /requested, not confirmed/);
  const rows = ctx.correlateSingleNodeState('connect:98', { connectPackets: [write[0]] });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].roleLabel, 'REQUESTED WRITE (FC16)');
  assert.equal(ctx.correlateSingleNodeState('connect:98', { connectPackets: [write[1]] }).length, 0);
});

test('time bounds include Connect-only register samples and duration presets use the latest sample', () => {
  const ctx = loadDecoder();
  const model = telemetryFixture();
  model.diagPoints = [];
  model.cycleEvents = [];
  model.heartbeatEvents = [];
  assert.deepEqual({ ...ctx.getTelemetryTimeBounds(model) }, { start: 0, end: 1200000 });
  assert.deepEqual({ ...ctx.resolveTelemetryTimeRange(model, { mode: 'duration', duration: 300000 }) },
    { start: 900000, end: 1200000 });
  assert.deepEqual({ ...ctx.resolveTelemetryTimeRange(model, { mode: 'all' }) }, { start: 0, end: 1200000 });
  model.regSeries = [];
  assert.equal(ctx.getTelemetryTimeBounds(model), null);
});

test('time filtering is inclusive, recomputes summaries and does not mutate the full model', () => {
  const ctx = loadDecoder();
  const model = telemetryFixture();
  const selected = ctx.filterTelemetryTimeRange(model, { start: 0, end: 600000 });
  assert.equal(selected.diagPoints.length, 2);
  assert.equal(selected.cycleEvents.length, 2);
  assert.equal(selected.heartbeatEvents.length, 2);
  assert.equal(selected.regSeries[0].max, 10);
  assert.equal(selected.regSeries[0].latest, 10);
  assert.equal(selected.regSeries[0].distinct.size, 2);
  const stats = selected.slaveStatsMap.get(100);
  assert.equal(stats.frames, 2);
  assert.equal(stats.connectedCount, 1);
  assert.equal(stats.maxRunTime, 2);
  assert.equal(stats.errorEvents, 1);
  assert.equal(model.regSeries[0].points.length, 3);
  assert.equal(model.regSeries[0].max, 20);
  const empty = ctx.filterTelemetryTimeRange(model, { start: 1300000, end: 1400000 });
  assert.equal(empty.regSeries.length, 0);
  assert.equal(empty.diagPoints.length, 0);
  assert.equal(empty.slaveStatsMap.size, 0);
  assert.equal(ctx.filterTelemetryTimeRange(model, null), model);
});

test('custom time inputs preserve log-clock milliseconds and reject invalid calendar dates', () => {
  const ctx = loadDecoder();
  const value = '2026-12-06T20:00:00.125';
  const ms = ctx.parseChartTimeInput(value);
  assert.equal(ms, Date.UTC(2026, 11, 6, 20, 0, 0, 125));
  assert.equal(ctx.formatChartTimeInput(ms), value);
  assert.equal(ctx.parseChartTimeInput('2026-12-06T20:00'), Date.UTC(2026, 11, 6, 20));
  assert.equal(ctx.parseChartTimeInput('2026-02-30T20:00'), null);
  assert.equal(ctx.parseChartTimeInput(''), null);
  assert.equal(ctx.parseChartTimeInput('invalid'), null);
});

test('all six dashboard graphs share the selected window, including sparse series', () => {
  const ctx = loadDecoder();
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', style: {}, innerHTML: '', textContent: '', listeners: {},
      addEventListener(event, fn) { this.listeners[event] = fn; },
      checkValidity() { return true; }, appendChild() {}
    });
    return elements.get(id);
  };
  ctx.document = { getElementById: element, createElement: () => element(Symbol()) };
  ctx.model = telemetryFixture();
  ctx.model.regSeries[0].shortDis = 'Room <Temperature>';
  ctx.model.regSeries[0].fullDis = 'Zone Room Temperature';
  ctx.configs = [];
  vm.runInContext(`let activeTelemetryModel = model;
    let chartTimeSelection = { mode: 'duration', duration: 300000 };
    let activeDiagSlaveFilter = 'all'; let currentRegChartMode = 'all';
    const diagSlaveFiltersEl = document.getElementById('diag-slave-filters');
    const chartsSpanBadge = document.getElementById('charts-span-badge');
    const telemetryKpiGrid = document.getElementById('telemetry-kpi-grid');
    const telemetrySummaryBody = document.getElementById('telemetry-summary-body');
    const telemetryTableBadge = document.getElementById('telemetry-table-badge');
    const CHART_COLORS = ['blue'];
    drawTimeSeriesChart = (id, tooltip, legend, config) => configs.push({ id, config });`, ctx);
  ctx.renderTelemetryDashboard();
  assert.equal(ctx.configs.length, 6);
  for (const { config } of ctx.configs) {
    assert.equal(config.timeRange.start, 900000);
    assert.equal(config.timeRange.end, 1200000);
    for (const s of config.series) {
      assert.ok(s.points.every(p => p.tsMs >= 900000 && p.tsMs <= 1200000));
    }
  }
  assert.match(element('telemetry-kpi-grid').innerHTML, /1 Diag/);
  assert.match(html, /#telemetry-summary-table\s+\.col-name\s*\{\s*font-weight:\s*normal;\s*\}/);
  const summaryHtml = element('telemetry-summary-body').innerHTML;
  assert.match(summaryHtml, /Room &lt;Temperature&gt;/);
  assert.match(summaryHtml, /Zone Room Temperature/);
  assert.doesNotMatch(summaryHtml, /<strong>/);
  assert.match(summaryHtml, /Slave 100 \(PCN\)/);
  assert.equal(element('chart-time-duration').value, '300000');
  const start = source.indexOf("document.getElementById('chart-time-duration').addEventListener");
  const end = source.indexOf("document.getElementById('btn-export-telemetry-csv').addEventListener", start);
  vm.runInContext(source.slice(start, end), ctx);
  const notices = [];
  ctx.showToast = msg => notices.push(msg);
  element('chart-time-start').value = ctx.formatChartTimeInput(0);
  element('chart-time-end').value = ctx.formatChartTimeInput(600000);
  element('btn-chart-time-apply').listeners.click();
  assert.equal(vm.runInContext('chartTimeSelection.end', ctx), 600000);
  assert.equal(ctx.configs.at(-1).config.series[0].points.length, 2);
  element('btn-chart-time-next').listeners.click();
  assert.equal(vm.runInContext('chartTimeSelection.start', ctx), 600000);
  assert.equal(vm.runInContext('chartTimeSelection.end', ctx), 1200000);
  element('btn-chart-time-prev').listeners.click();
  assert.equal(vm.runInContext('chartTimeSelection.start', ctx), 0);
  element('chart-time-end').value = element('chart-time-start').value;
  element('btn-chart-time-apply').listeners.click();
  assert.equal(notices.length, 1);
  assert.equal(vm.runInContext('chartTimeSelection.end', ctx), 600000);
  element('chart-time-duration').listeners.change({ target: { value: '300000' } });
  assert.equal(ctx.configs.at(-1).config.series[0].points.length, 1);
  element('btn-chart-time-reset').listeners.click();
  assert.equal(ctx.configs.at(-1).config.series[0].points.length, 3);
  assert.equal(element('btn-chart-time-prev').disabled, true);
});
