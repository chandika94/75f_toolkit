const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Readable} = require('node:stream');
const {test} = require('node:test');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const timeline = require('../scripts/ota_timeline.js');
const android = require('../scripts/ota_android_parser.generated.js');
const archives = require('../scripts/ota_archives.js');
const details = require('../scripts/ota_details.js');
const summary = require('../scripts/ota_summary.js');
global.OtaAndroidParser = android;

const bootLog = `[2026-12-15 01:12:05.448] 75F Platform-V2-Bootloader(v1.5)
[2026-12-15 01:12:05.448] SYS FLASH IMAGE METADATA
[2026-12-15 01:12:05.448] Ver : 2.6
[2026-12-15 01:12:05.448] Len : 493120
[2026-12-15 01:12:05.448] Sig : 0xABC
[2026-12-15 01:12:05.448] SPI FLASH IMAGE A METADATA
[2026-12-15 01:12:05.448] Ver : 2.5
[2026-12-15 01:12:05.448] SPI FLASH IMAGE B METADATA
[2026-12-15 01:12:05.448] Ver : 2.6
[2026-12-15 01:12:05.498] System Flash Image INVALID
[2026-12-15 01:12:06.622] Copy SPI Flash Image Addr:0x00100000 Len:493120 to System Flash
[2026-12-15 01:17:30.284] Validating System Flash Image
[2026-12-15 01:17:30.829] Calc   HMAC: 0xABC
[2026-12-15 01:17:30.829] Stored HMAC: 0xABC
[2026-12-15 01:17:30.829] Loaded image from primary SPI flash address 0x00100000
[2026-12-15 01:17:30.829] Launching Application Image
[2026-12-15 01:17:31.188] 75F TFCU-CORE(v2.6)`;

const t = (time, text) => `[2026-12-16 ${time}] ${text}`;
const otaBoot = (time, cause, extra) => [
  t(time, '75F Platform-V2-Bootloader(v1.5)'), t(time, `Reset Cause:${cause}`),
  t(time, 'SPI FLASH IMAGE A METADATA'), t(time, 'Ver : 2.6'), t(time, 'SPI FLASH IMAGE B METADATA'), t(time, 'Ver : 2.5'), ...extra];
const otaLog = [
  t('00:00:00.000', 'FIRMWARE METADATA:'), t('00:00:00.000', '  Device Type: 20'), t('00:00:00.000', '  Version: 1.200'), t('00:00:00.000', '  Length: 100 bytes'),
  t('00:00:00.100', 'FIRMWARE UPDATE: Final Sequence Number:4'),
  t('00:00:01.000', 'FIRMWARE PACKET REQUEST NEW SiZE 96: [2]'),
  t('00:00:01.500', 'FIRMWARE UPDATE: Packet 2 Corrupt. Requesting Again.'),
  t('00:00:01.600', 'FIRMWARE UPDATE: Packet 3 Corrupt. Requesting Again.'),
  t('00:00:02.000', 'FIRMWARE PACKET REQUEST NEW SiZE 96: [4]'),
  t('00:00:02.100', 'handleFirmwarePackage: received: 4 expected: 4'),
  t('00:00:02.200', 'FirmwareUpdate_receivedLastPacket: 1'),
  t('00:00:02.300', 'POR OTA: Switching to Sensor OTA'),
  t('00:00:03.000', 'Verosense OTA sequence value: 2'), t('00:00:04.000', 'Verosense OTA sequence value: 4'),
  t('00:00:05.000', ' Verosense OTA Status : 0'),
  t('00:00:06.000', '  SensorType: 20'), t('00:00:06.000', '  FirmwareVersion: 1.200'),
  t('01:00:00.000', 'FIRMWARE METADATA:'), t('01:00:00.000', '  Device Type: 17'), t('01:00:00.000', '  Version: 2.6'),
  t('01:00:00.100', 'FIRMWARE UPDATE: Final Sequence Number:10'),
  t('01:00:01.000', 'FIRMWARE UPDATE: Requesting Firmware Packet 10'),
  t('01:00:02.000', 'FIRMWARE UPDATE MANAGER: Image verification passed'),
  t('01:00:03.000', 'FIRMWARE UPDATE MANAGER: Update Complete - rebooting'),
  ...otaBoot('01:00:10.000', 'SOFTWARE_RESET', [
    t('01:00:10.000', 'System Flash Image INVALID'), t('01:00:10.000', 'Primary SPI flash region: A'), t('01:00:10.000', 'Fallback SPI flash region: B'),
    t('01:00:10.000', 'Validating SPI Flash Image Addr:0x00000000 Len:10'), t('01:00:11.000', 'Calc   HMAC: 0xAA'), t('01:00:11.000', 'Stored HMAC: 0xBB'),
    t('01:00:11.000', 'Validating SPI Flash Image Addr:0x00100000 Len:10'), t('01:00:12.000', 'Calc   HMAC: 0xCC'), t('01:00:12.000', 'Stored HMAC: 0xCC'),
    t('01:00:12.000', 'Copy SPI Flash Image Addr:0x00100000 Len:10 to System Flash'),
    t('01:00:13.000', 'Loaded image from fallback SPI flash address 0x00100000'), t('01:00:13.000', 'Launching Application Image'),
    t('01:00:13.500', '75F TFCU-CORE(v2.5)')]),
  t('02:00:00.000', 'FIRMWARE METADATA:'), t('02:00:00.000', '  Device Type: 17'), t('02:00:00.000', '  Version: 2.5'),
  t('02:00:00.000', 'FIRMWARE UPDATE: FW Version (2.5) already on device'),
  t('03:00:00.000', 'FIRMWARE METADATA:'), t('03:00:00.000', '  Device Type: 17'), t('03:00:00.000', '  Version: 2.6'),
  t('03:00:00.100', 'FIRMWARE UPDATE: Final Sequence Number:10'),
  t('03:00:01.000', 'FIRMWARE UPDATE: Requesting Firmware Packet 5'),
  ...otaBoot('03:00:05.000', 'EXTERNAL_RESET_PIN_RESET', [t('03:00:05.000', 'System Flash Image VALID'), t('03:00:05.000', 'Launching Application Image'), t('03:00:05.500', '75F TFCU-CORE(v2.5)')]),
  t('04:00:00.000', 'FIRMWARE METADATA:'), t('04:00:00.000', '  Device Type: 17'), t('04:00:00.000', '  Version: 2.5'),
  t('04:00:00.100', 'FIRMWARE UPDATE: Final Sequence Number:10'),
  t('04:00:01.000', 'FIRMWARE UPDATE: Requesting Firmware Packet 10'),
  t('04:00:02.000', 'FIRMWARE UPDATE MANAGER: Image verification passed'),
  t('04:00:03.000', 'FIRMWARE UPDATE MANAGER: Update Complete - rebooting'),
  ...otaBoot('04:00:10.000', 'SOFTWARE_RESET', [t('04:00:10.000', 'System Flash Image INVALID'), t('04:00:10.000', 'Primary SPI flash region: B'),
    t('04:00:12.000', 'Copy SPI Flash Image Addr:0x00100000 Len:10 to System Flash'),
    t('04:00:13.000', 'Loaded image from primary SPI flash address 0x00100000'), t('04:00:13.000', 'Launching Application Image')])
].join('\n');

test('OTA summary counts triggers, outcomes after reboot, sensor relays and reboots', async () => {
  const scanned = await timeline.scanDeviceStream(Readable.toWeb(Readable.from([Buffer.from(otaLog)])));
  const model = summary.build({files:[{role:'device', file:'device.log', scanned}], ccu:[]});
  assert.deepEqual(model.otas.map(ota => [ota.target, ota.version, ota.status]), [
    ['VeroSense (type 20)', '1.200', 'applied'],
    ['IdroCore (type 17)', '2.6', 'not-applied'],
    ['IdroCore (type 17)', '2.5', 'skipped'],
    ['IdroCore (type 17)', '2.6', 'interrupted'],
    ['IdroCore (type 17)', '2.5', 'applied']
  ]);
  const [sensor, fallback, , interrupted, recovered] = model.otas;
  assert.equal(sensor.corrupt, 2);
  assert.equal(sensor.relayPct, 100);
  assert.ok(sensor.samples.some(sample => sample.stage === 'Device to sensor'));
  assert.match(fallback.headline, /rejected at boot — fell back to v2\.5/);
  assert.ok(fallback.steps.some(step => step.tone === 'bad' && /signature check failed at 0x00000000/.test(step.label)));
  assert.match(interrupted.headline, /Stopped at 50%.*rebooted/);
  assert.match(recovered.headline, /Running v2\.5 after reboot/);
  assert.equal(model.totals.triggered, 5);
  assert.equal(model.totals.applied, 2);
  assert.equal(model.totals.notApplied, 1);
  assert.equal(model.totals.reboots, 3);
  assert.equal(model.totals.otaReboots, 2);
  assert.equal(model.totals.interruptedReboots, 1);
  assert.deepEqual(model.causes, {SOFTWARE_RESET:2, EXTERNAL_RESET_PIN_RESET:1});
  assert.equal(model.reboots[0].fallback, true);
  assert.equal(model.reboots[2].running.version, '2.5');
  assert.match(summary.renderSummary(model), /OTAs triggered/);
  assert.match(summary.renderActivityChart(model), /data-ota-focus="2"/);
  assert.match(summary.renderOtaTable(model), /Loaded the FALLBACK/);
  const corruptStep = sensor.steps.find(step => /corrupt/.test(step.label));
  assert.deepEqual(corruptStep.evidence.focus, [7, 8]);
  const rebootStep = fallback.steps.find(step => step.label.startsWith('Rebooted'));
  const banner = otaLog.split('\n').findIndex(line => line.includes('75F TFCU-CORE(v2.5)')) + 1;
  assert.ok(rebootStep.evidence.range[0] < rebootStep.lineNumber && rebootStep.evidence.range[1] >= banner, 'reboot evidence spans bootloader through application banner');
  assert.deepEqual(model.reboots[0].range, rebootStep.evidence.range);
  assert.match(summary.describeAt(model, sensor.startMs + 2000), /OTA #1 VeroSense \(type 20\) → v1\.200: download to device 100%/);
  assert.match(summary.renderOverview(model), /data-chart="overview"/);
  assert.equal(summary.formatDuration(3723000), '1h 02m');
  assert.equal(summary.parseTime('12-16 01:00:00.5', 2026), Date.UTC(2026, 11, 16, 1, 0, 0, 500));
});

test('checkpoints let the log viewer seek to any line and read windows of context', async () => {
  const text = Array.from({length:12000}, (_, i) => `line ${i + 1} ✓`).join('\r\n');
  const scanned = await timeline.scanDeviceStream(new Blob([text]).stream(), null, {checkpointEvery:1000});
  assert.equal(scanned.checkpoints.length, 12);
  const checkpoint = scanned.checkpoints.filter(item => item.line <= 9995).at(-1);
  const blob = new Blob([text]);
  const lines = await timeline.readLines(blob.slice(checkpoint.offset).stream(), 9995, 10002, checkpoint.line);
  assert.deepEqual(lines.map(line => line.n), [9995, 9996, 9997, 9998, 9999, 10000, 10001, 10002]);
  assert.equal(lines[0].text, 'line 9995 ✓');
  const tail = await timeline.readLines(blob.stream(), 11999, 12005);
  assert.deepEqual(tail.map(line => line.text), ['line 11999 ✓', 'line 12000 ✓']);
});

test('reboot messages stand in for reboots when a log has no bootloader output', () => {
  const parser = timeline.createDeviceParser();
  ['[2026-12-15 01:00:00.000] DEVICE REBOOT:', '[2026-12-15 01:00:00.000]   address = 7', '[2026-12-15 01:00:00.000]   masterDeviceMajorFirmwareVersion = 2',
    '[2026-12-15 01:00:00.000]   masterDeviceMinorFirmwareVersion = 6', '[2026-12-15 01:00:00.000]   rebootCause = 0x40 ()',
    '[2026-12-15 01:00:09.000] DEVICE REBOOT:', '[2026-12-15 01:00:09.000]   address = 7'].forEach((line, i) => parser.push(line, i + 1));
  const model = summary.build({files:[{role:'cm', file:'cm.log', scanned:parser.finish()}], ccu:[]});
  assert.equal(model.reboots.length, 1);
  assert.equal(model.reboots[0].running.version, '2.6');
  assert.equal(model.reboots[0].cause, '0x40 ()');
});

test('bootloader metadata, recovery and application version remain separate evidence', async () => {
  const result = await timeline.scanDeviceStream(Readable.toWeb(Readable.from([Buffer.from(bootLog)])));
  assert.equal(result.boots.length, 1);
  const boot = result.boots[0];
  assert.equal(boot.metadata['SYS FLASH IMAGE'].ver, '2.6');
  assert.equal(boot.metadata['SPI FLASH IMAGE A'].ver, '2.5');
  assert.equal(boot.metadata['SPI FLASH IMAGE B'].ver, '2.6');
  assert.equal(boot.application.version, '2.6');
  assert.equal(boot.validations[0].matches, true);
  assert.equal(boot.application.lineNumber, 17);
  assert.ok(boot.events.some(event => event.raw.includes('System Flash Image INVALID')));
  assert.ok(boot.events.some(event => event.raw.includes('Loaded image from primary')));
  const rawPage = await timeline.scanDeviceStream(new Blob([bootLog]).stream(), null, {timelineOnly:true,mode:'all',offset:0,limit:100});
  assert.ok(rawPage.events.some(event => event.raw.includes('Stored HMAC')));
  assert.equal(boot.systemInvalid.lineNumber, 10);
  assert.equal(boot.loadedFrom.slot, 'primary');
  assert.ok(boot.copied);
});

test('bootloader application banners before launch or after a new boot are not attributed to the old boot', () => {
  const parser = timeline.createDeviceParser();
  [
    '75F Platform-V2-Bootloader(v1.5)', '75F TFCU-CORE(v2.6)',
    'Launching Application Image', '75F Platform-V2-Bootloader(v1.5)', '75F TFCU-CORE(v2.6)'
  ].forEach((line, i) => parser.push(line, i + 1));
  const boots = parser.finish().boots;
  assert.equal(boots.length, 2);
  assert.equal(boots[0].application, null);
  assert.equal(boots[1].application, null);
});

test('large scans retain summaries without raw lines and read late timeline pages on demand', async () => {
  const text = `${'firmware data\n'.repeat(50001)}packet 15 of 20\n${bootLog}`;
  const bytes = Buffer.from(text, 'utf16le');
  const result = await timeline.scanDeviceStream(Readable.toWeb(Readable.from([
    Buffer.from([255]), Buffer.concat([Buffer.from([254]), bytes.subarray(0, 7)]), bytes.subarray(7)
  ])));
  assert.equal(result.events.length,0);
  assert.ok(result.totalMatches > 50001);
  assert.equal(result.latestPacket.current, 15);
  assert.equal(result.latestPacket.total, 20);
  assert.equal(result.boots[0].application.version, '2.6');
  const page = await timeline.scanDeviceStream(new Blob([text]).stream(), null,
    {timelineOnly:true,mode:'all',offset:50001,limit:3});
  assert.equal(page.events.length,3);
  assert.match(page.events[0].raw,/packet 15 of 20/);
  assert.ok(page.filteredMatches > 50001);
});

test('more than 500,000 matches use bounded timeline pages without truncation', () => {
  const summary = timeline.createDeviceParser();
  const page = timeline.createDeviceParser({timelineOnly:true,mode:'all',offset:599990,limit:10});
  for (let i = 0; i < 600010; i++) {
    const line = `firmware packet ${i}`;
    summary.push(line, i + 1);
    page.push(line, i + 1);
  }
  assert.equal(summary.finish().events.length, 0);
  const result = page.finish();
  assert.equal(result.filteredMatches, 600010);
  assert.equal(result.events.length, 10);
  assert.equal(result.events[0].lineNumber, 599991);
  assert.equal(result.events.at(-1).lineNumber, 600000);
});

test('device transfer summaries distinguish requested sequences from completion and reset at boot', () => {
  const parser = timeline.createDeviceParser();
  [
    '[2026-12-15 21:16:23.098] FIRMWARE UPDATE: Final Sequence Number:5297',
    '[2026-12-15 21:16:25.275] FIRMWARE UPDATE: Requesting Firmware Packet 0',
    '[2026-12-15 21:16:35.464] FIRMWARE PACKET REQUEST NEW SiZE 96: [9]',
    '[2026-12-15 21:16:35.529] FIRMWARE PACKET REQUEST_96 9: aa bb',
    '[2026-12-15 22:00:00.000] 75F Platform-V2-Bootloader(v1.5)',
    '[2026-12-15 22:00:01.000] FIRMWARE PACKET REQUEST NEW SIZE 96: [12]',
    '[2026-12-15 22:01:00.000] FIRMWARE UPDATE: Final Sequence Number:5303',
    '[2026-12-15 22:01:01.000] FIRMWARE PACKET REQUEST NEW SIZE 96: [3]'
  ].forEach((line,index) => parser.push(line,index + 1));
  const {transfers} = parser.finish();
  assert.equal(transfers.length,2);
  assert.equal(transfers[0].finalSequence,5297);
  assert.equal(transfers[0].latestRequest.sequence,9);
  assert.equal(transfers[1].latestRequest.sequence,3);
  assert.equal(timeline.isMilestone('FIRMWARE PACKET REQUEST NEW SIZE 96: [9]'),false);
  assert.equal(timeline.isMilestone('FIRMWARE UPDATE: Final Sequence Number:5297'),true);
  assert.equal(timeline.isMilestone('System Flash Image INVALID'),true);
  const unrelated = timeline.createDeviceParser();
  unrelated.push('A hexadecimal address 0x12375f123 is not an OTA event',1);
  assert.equal(unrelated.finish().events.length,0);
});

test('device metadata, reboot messages and graph samples preserve source evidence', () => {
  const parser = timeline.createDeviceParser();
  [
    '[2026-12-15 01:00:00.000] FIRMWARE METADATA:',
    '[2026-12-15 01:00:00.000]   Device Type: 20',
    '[2026-12-15 01:00:00.000]   Version: 2.6',
    '[2026-12-15 01:00:00.000]   Length: 100 bytes',
    '[2026-12-15 01:00:01.000] FIRMWARE UPDATE: Final Sequence Number:3',
    '[2026-12-15 01:00:02.000] FIRMWARE PACKET REQUEST NEW SIZE 96: [0]',
    '[2026-12-15 01:00:04.000] FIRMWARE PACKET REQUEST NEW SIZE 96: [3]',
    '[2026-12-15 01:01:00.000] DEVICE REBOOT:',
    '[2026-12-15 01:01:00.000]   address = 7907',
    '[2026-12-15 01:01:00.000]   masterDeviceMajorFirmwareVersion = 2',
    '[2026-12-15 01:01:00.000]   masterDeviceMinorFirmwareVersion = 6',
    '[2026-12-15 01:01:00.000]   rebootCause = 0x10 ()',
    '[2026-12-15 01:01:00.000] Unrelated line'
  ].forEach((line,i) => parser.push(line,i + 1));
  const result = parser.finish();
  assert.equal(result.transfers[0].metadata.fields.Version,'2.6');
  assert.deepEqual(result.transfers[0].samples.map(item => item.sequence),[0,3]);
  assert.equal(result.reboots[0].fields.rebootCause,'0x10 ()');
  assert.equal(result.reboots[0].rawLineNumbers.at(-1),12);
  assert.match(details.transferDetails(result.transfers[0],false,0), /Requested firmware sequence over time/);
  assert.match(details.transferDetails(result.transfers[0]), /&quot;Version&quot;: &quot;2\.6&quot;/);
  assert.match(details.rebootRow({...result.reboots[0],file:'device.log',role:'device'}), /2\.6/);
  const distant = timeline.createDeviceParser();
  distant.push('[2026-12-15 01:00:00.000] FIRMWARE METADATA:',1);
  distant.push('[2026-12-15 01:01:00.000] FIRMWARE UPDATE: Final Sequence Number:3',300);
  assert.equal(distant.finish().transfers[0].metadata,null);
});

test('generated Android parser remains synchronized and detects OTA progress', () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build_ota_android_parser.js'), '--check']);
  const text = [
    '2026-12-15 01:00:00 123 456 I CCU_OTA_PROCESS: Starting OTA update for device type SMART_NODE_DEVICE_TYPE to version 2.6',
    '2026-12-15 01:00:01 123 456 I CCU_OTA_PROCESS: CM asks for packet 10 of 10'
  ].join('\n');
  const result = android.parseOtaLogProgress(text);
  assert.equal(result.sessions[0].packet.percent, 100);
  assert.notEqual(result.sessions[0].outcome, 'Completed');
});

test('reused Android parser handles firmware metadata and sensor OTA reports', async () => {
  const line = (time, tag, body) => `2026-12-15 01:00:${time}.000 1 1 I ${tag}: ${body}`;
  const text = [
    line('00','CCU_SERIAL',JSON.stringify({messageType:'CCU_TO_CM_OVER_USB_FIRMWARE_METADATA',lwMeshAddress:10,metadata:{deviceType:1,majorVersion:2,minorVersion:6,lengthInBytes:320}})),
    line('01','CCU_SENSOR_OTA','Sensor OTA Update - Address: 10, Status: NODE_OTA_STATE_UPDATE_IN_PROGRESS'),
    line('02','CCU_SENSOR_OTA','Sensor Address: 0a, Server Type: WIRED_POR_MULTISENSOR, Server Ota status: SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS, Sequence number: 4Node ota error code: NONE Firmware version: major 2 6')
  ].join('\n');
  const result = await android.scanOtaLogStream(new Blob([text]).stream());
  assert.ok(result.sessions.some(session => session.metadata?.length));
  assert.ok(result.sessions.some(session => session.sensors?.some(sensor => sensor.address === '0a')));
  const session = result.sessions.find(item => item.metadata?.length);
  const rendered = details.attemptDetails(session);
  assert.match(rendered, /Firmware metadata/);
  assert.match(rendered, /&quot;lengthInBytes&quot;: 320/);
  assert.match(rendered, /View original log lines/);
});

test('CCU renderer shares attempt details, source-specific evidence and graph controls', () => {
  const line = (time,body) => `2026-12-15 01:00:${time}.000 1 1 I CCU_OTA_PROCESS: ${body}`;
  const progress = android.parseOtaLogProgress([
    line('00','Starting OTA update for device type SMART_NODE_DEVICE_TYPE to version 2.6'),
    line('01','CM asks for packet 1 of 10'),
    line('02','CM asks for packet 5 of 10')
  ].join('\n'));
  const html = android.renderOtaLogProgress([{name:'first.log',progress},{name:'second.log',progress}]);
  assert.match(html,/View all OTA progress/);
  assert.match(html,/openOtaProgressChart\(0, 0\)/);
  assert.match(html,/openOtaProgressChart\(1, 0\)/);
  assert.match(html,/openOtaAlertRaw\(0, 0/);
  assert.match(html,/openOtaAlertRaw\(1, 0/);
  assert.match(html,/first\.log/);
  assert.match(html,/second\.log/);
});

test('device request chart uses the shared graph with sequence values rather than completion percentages', () => {
  const history = [
    {timestamp:'2026-12-15 01:00:00.000',stage:'Device packet requests',current:0,finalSequence:3,lineNumber:11},
    {timestamp:'2026-12-15 01:00:01.000',stage:'Device packet requests',current:4,finalSequence:3,lineNumber:12}
  ];
  const html = android.buildOtaProgressChart(history);
  assert.match(html,/Requested firmware sequence by recorded sample/);
  assert.match(html,/Requested firmware sequence: 4/);
  assert.match(html,/Reported final sequence: 3/);
  assert.match(html,/Source line: 12/);
  assert.match(html,/does not confirm receipt or installation/);
  assert.doesNotMatch(html,/>[0-9]+%<\/text>|NaN|CCU to CM/);
  assert.match(html,/chart-hit-target/);
  const markup = details.transferDetails({samples:[{timestamp:history[0].timestamp,sequence:0}],sampleCount:1},true,7);
  assert.match(markup,/data-transfer-chart="7"/);
  assert.doesNotMatch(markup,/<polyline/);
});

test('device request graph fits the vertical axis to the selected time window', () => {
  const history = [0,1000,1200,5200].map((current,index) => ({
    timestamp:`2026-12-15 01:00:0${index}.000`,stage:'Device packet requests',current,finalSequence:5297
  }));
  const times = android.otaChartTimes(history);
  const axes = html => [...html.matchAll(/text-anchor="end">(\d+)<\/text>/g)].map(match => Number(match[1]));
  const positions = html => [...html.matchAll(/data-chart-y="([^"]+)"/g)].map(match => Number(match[1]));
  const full = android.buildOtaProgressChart(history);
  assert.deepEqual(axes(full),[0,1324,2649,3973,5297]);
  const zoom = android.buildOtaProgressChart(history,[times[1],times[2]],times);
  assert.deepEqual(axes(zoom),[990,1045,1100,1155,1210]);
  assert.ok(positions(zoom)[0] - positions(zoom)[1] > 250);
  const single = android.buildOtaProgressChart(history,[times[1],times[1] + 1],times);
  assert.deepEqual(axes(single),[998,999,1000,1001,1002]);
  assert.doesNotMatch(single,/NaN|Infinity/);
  const empty = android.buildOtaProgressChart(history,[times[1] + 1,times[2] - 1],times);
  assert.match(empty,/No samples in this time range/);
  assert.doesNotMatch(empty,/NaN|Infinity/);
  const all = android.buildOtaProgressChart(history,[times[0],times.at(-1)],times);
  assert.deepEqual(axes(all),axes(full));
});

test('device evidence uses a compact button and opens the original lines in a closable modal', async () => {
  const record = {rawRecords:['first <value>', 'second "value"'],rawLineNumbers:[3,5]};
  const markup = details.raw(record,{role:'device',file:'archive.zip / device.log'});
  assert.match(markup,/^<button type="button" class="raw-evidence"/);
  assert.match(markup,/<svg width="16" height="16"/);
  assert.doesNotMatch(markup,/<details|📄|first <value>/);
  const encoded = markup.match(/data-ota-evidence="([^"]+)"/)[1];
  const payload = JSON.parse(encoded.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
  assert.deepEqual(payload,{lines:record.rawRecords,numbers:[3,5],role:'device',file:'archive.zip / device.log'});

  const elements = new Map();
  const classList = () => { const set = new Set(); return {add:v => set.add(v), remove:v => set.delete(v), contains:v => set.has(v), toggle:(v, on) => on ? set.add(v) : set.delete(v)}; };
  const document = {documentElement:{dataset:{}},getElementById(id) {
    if (!elements.has(id)) elements.set(id,{handlers:{},style:{},classList:classList(),innerHTML:'',querySelector(selector) { return selector === '#otaRawLogcatText' ? {} : null; },querySelectorAll() { return []; },
      addEventListener(name,fn) { this.handlers[name] = fn; }});
    return elements.get(id);
  }};
  let wrap;
  const window = {addEventListener() {},setOtaRawWrap(value) { wrap = value; }};
  const sandbox = {document,window,console,setTimeout,clearTimeout,OtaSummary:summary,localStorage:{getItem(){ return 'true'; },setItem(){}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'ota_timeline_ui.js'),'utf8'),sandbox);
  const button = {dataset:{otaEvidence:JSON.stringify(payload)}};
  document.getElementById('results').handlers.click({target:{closest(selector) { return selector.includes('data-ota-evidence') ? button : null; }}});
  await new Promise(resolve => setTimeout(resolve, 0));
  const modal = document.getElementById('otaModal');
  assert.equal(modal.classList.contains('active'),true);
  const body = document.getElementById('otaModalBody').innerHTML;
  assert.match(body,/DEVICE · archive\.zip \/ device\.log/);
  assert.match(body,/class="log-line focus" data-line="3"/);
  assert.match(body,/first &lt;value&gt;/);
  assert.match(body,/2 matching lines/);
  assert.equal(wrap,true);
  modal.handlers.click({target:{}});
  assert.equal(modal.classList.contains('active'),true, 'clicks inside the card keep the viewer open');
  modal.handlers.click({target:modal});
  assert.equal(modal.classList.contains('active'),false, 'clicking the backdrop closes the viewer');
  window.OtaUiModal('t','b');
  document.getElementById('otaModalClose').handlers.click();
  assert.equal(modal.classList.contains('active'),false);
});

test('attempt details show timestamped stages, raw evidence and percentage progression', () => {
  const line = (time, body) => `2026-12-15 01:00:${time}.000 123 456 I CCU_OTA_PROCESS: ${body}`;
  const result = android.parseOtaLogProgress([
    line('00','Starting OTA update for device type SMART_NODE_DEVICE_TYPE to version 2.6'),
    line('01','CM asks for packet 1 of 10'),
    line('02','CM asks for packet 5 of 10')
  ].join('\n'));
  const html = details.attemptDetails(result.sessions[0]);
  assert.match(html, /Transfer stages/);
  assert.match(html, /OTA transfer progress/);
  assert.match(html, /01:00:02\.000/);
  assert.match(html, /CM asks for packet 1 of 10/);
  assert.match(html, /<svg/);
});

test('timestamp keys order fractional seconds', () => {
  assert.ok(timeline.timestampKey('2026-12-15 01:00:00') < timeline.timestampKey('2026-12-15T01:00:00.1'));
  assert.equal(timeline.timestampKey('2026-12-15T01:00:00'), timeline.timestampKey('2026-12-15 01:00:00.000'));
});

test('timeline index preserves source order, pagination, filtering and storage failures', async () => {
  const data = new Map();
  let deleted = false, fail = false, reads = 0;
  const db = {
    createObjectStore() {},
    close() {},
    transaction() {
      const tx = {objectStore() { return {
        put(value,key) { queueMicrotask(() => { if (fail) { tx.error = new Error('quota exceeded'); tx.onerror(); } else { data.set(key,structuredClone(value)); tx.oncomplete(); } }); },
        get(key) { const request = {}; reads++; queueMicrotask(() => { request.result = data.get(key); request.onsuccess(); }); return request; }
      }; }};
      return tx;
    }
  };
  const indexedDB = {
    open() { const request = {result:db}; queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); }); return request; },
    deleteDatabase() { const request = {}; queueMicrotask(() => { deleted = true; request.onsuccess(); }); return request; }
  };
  const context = {indexedDB,console};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'ota_index.js'), 'utf8'),context);
  const index = await context.OtaIndex.create();
  index.push('device','a.log',{raw:'firmware start',lineNumber:1,key:true});
  index.push('device','a.log',{raw:'packet 1',lineNumber:2,key:false});
  await index.flush('device','a.log');
  index.write('sensor','b.hex',[{raw:'firmware finish',lineNumber:8,key:true}]);
  await index.flush('sensor','b.hex');
  const all = await index.query('all','',1,1);
  assert.equal(all.total,3);
  assert.equal(all.rows[0].raw,'packet 1');
  const before = reads;
  const later = await index.query('key','',1,1);
  assert.equal(later.rows[0].file,'b.hex');
  assert.equal(reads - before,1);
  const search = await index.query('all','sensor b.hex',0,10);
  assert.equal(search.total,1);
  assert.equal(search.rows[0].lineNumber,8);
  await index.close();
  assert.equal(deleted,true);
  const broken = await context.OtaIndex.create();
  fail = true;
  broken.push('device','bad.log',{raw:'packet',key:false});
  await assert.rejects(broken.flush('device','bad.log'),/quota exceeded/);
  await assert.rejects(broken.close(),/quota exceeded/);
});

test('UI requires a file and summarizes OTAs, reboots and versions across role inputs', async () => {
  const elements = new Map();
  const document = {documentElement:{dataset:{}}, getElementById(id) {
    if (!elements.has(id)) elements.set(id, {files:[],value:'',hidden:false,disabled:false,handlers:{},innerHTML:'',textContent:'',
      addEventListener(name, fn) { this.handlers[name] = fn; }});
    return elements.get(id);
  }};
  const mockFile = (name, content) => {
    const blob = new Blob([content]);
    Object.defineProperty(blob, 'name', {value:name});
    return blob;
  };
  const index = {push(){},write(){},async flush(){},async close(){},async query(){return {rows:[],total:0};}};
  const sandbox = {document, window:{addEventListener() {}}, OtaIndex:{async create(){return index;}}, OtaDetails:details, OtaArchives:archives,
    OtaTimeline:timeline, OtaAndroidParser:android, OtaSummary:summary, console, setTimeout, localStorage:{getItem(){},setItem(){}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'ota_timeline_ui.js'), 'utf8'), sandbox);
  await document.getElementById('analyze').handlers.click();
  assert.match(document.getElementById('error').textContent, /at least one/);
  document.getElementById('device').files = [mockFile('device.txt', otaLog)];
  document.getElementById('sensor').files = [mockFile('sensor.txt', 'packet 2 of 4')];
  document.getElementById('ccu').files = [mockFile('ccu.txt', [
    '2026-12-15 01:00:00.000 1 1 I CCU_SENSOR_OTA: Sensor OTA Update - Address: 10, Status: NODE_OTA_STATE_UPDATE_IN_PROGRESS',
    '2026-12-15 01:00:01.000 1 1 I CCU_SENSOR_OTA: Sensor Address: 0a, Server Type: WIRED_POR_MULTISENSOR, Server Ota status: SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS, Sequence number: 4Node ota error code: NONE Firmware version: major 2 6'
  ].join('\n'))];
  await document.getElementById('analyze').handlers.click();
  assert.equal(document.getElementById('error').textContent, '');
  assert.equal(document.getElementById('results').hidden, false);
  const summaryHtml = document.getElementById('summary').innerHTML;
  assert.match(summaryHtml, /OTAs triggered/);
  assert.match(summaryHtml, /New image rejected at boot — fell back to v2\.5/);
  assert.match(document.getElementById('otaTable').innerHTML, /Loaded the FALLBACK \(previous\) image/);
  assert.match(document.getElementById('rebootTable').innerHTML, /fallback image/);
  assert.match(document.getElementById('activityChart').innerHTML, /<svg class="ota-chart"/);
  assert.match(document.getElementById('progressChart').innerHTML, /polyline/);
  assert.equal(document.getElementById('ccuSection').hidden, false);
  assert.match(document.getElementById('eventCount').textContent, /indexed locally/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ota_logs_analyzer.html'), 'utf8');
  assert.match(html, /<h2>OTA summary<\/h2>/);
  assert.match(html, /<summary>Raw log lines/);
  assert.match(html, /<option value="key">Key events<\/option>/);
  assert.doesNotMatch(html, /id="attemptSelect"|id="version"/);
});

test('ZIP entries are streamed independently with names, sizes and CRC validation', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ota_logs_analyzer.html'), 'utf8');
  const script = html.match(/<script id="ota-zip-runtime">([\s\S]*?)<\/script>/)[1];
  global.OtaZipReader = vm.runInNewContext(`${script}\nOtaZipReader`, {Blob, DataView, TextDecoder, Number, BigInt, Uint8Array});
  const crc = bytes => {
    let value = 0xffffffff;
    for (const byte of bytes) {
      value ^= byte;
      for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
    return (value ^ 0xffffffff) >>> 0;
  };
  const local = [], central = [];
  let offset = 0;
  for (const [filename, text] of [['one.log','packet 1 of 2'], ['folder/two.hex','packet 2 of 2'], ['skip.png','image']]) {
    const name = Buffer.from(filename), data = Buffer.from(text);
    const a = Buffer.alloc(30), b = Buffer.alloc(46), sum = crc(data);
    a.writeUInt32LE(0x04034b50); a.writeUInt16LE(20,4); a.writeUInt32LE(sum,14); a.writeUInt32LE(data.length,18); a.writeUInt32LE(data.length,22); a.writeUInt16LE(name.length,26);
    b.writeUInt32LE(0x02014b50); b.writeUInt16LE(20,4); b.writeUInt16LE(20,6); b.writeUInt32LE(sum,16); b.writeUInt32LE(data.length,20); b.writeUInt32LE(data.length,24); b.writeUInt16LE(name.length,28); b.writeUInt32LE(offset,42);
    local.push(a,name,data); central.push(b,name); offset += a.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), tail = Buffer.alloc(22);
  tail.writeUInt32LE(0x06054b50); tail.writeUInt16LE(3,8); tail.writeUInt16LE(3,10); tail.writeUInt32LE(directory.length,12); tail.writeUInt32LE(offset,16);
  const bytes = Buffer.concat([...local,directory,tail]);
  const file = new Blob([bytes]); Object.defineProperty(file, 'name', {value:'logs.zip'});
  const results = [];
  for await (const source of archives.sources(file,'device')) results.push([source.name, (await timeline.scanDeviceStream(source.stream())).latestPacket.current]);
  assert.deepEqual(results, [['logs.zip / one.log',1],['logs.zip / folder/two.hex',2]]);
  const corrupt = Buffer.from(bytes); corrupt[30 + Buffer.byteLength('one.log')] ^= 1;
  const broken = new Blob([corrupt]); Object.defineProperty(broken,'name',{value:'bad.zip'});
  await assert.rejects(async () => { for await (const source of archives.sources(broken,'device')) await timeline.scanDeviceStream(source.stream()); }, /CRC mismatch/);
  delete global.OtaZipReader;
});

test('embedded 7z worker streams nested text entries and isolates parser state', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ota_logs_analyzer.html'), 'utf8');
  const runtime = html.match(/<script id="sevenzip-wasm-runtime">([\s\S]*?)<\/script>/)[1];
  const binary = Buffer.from(html.match(/<script type="application\/octet-stream" id="sevenzip-wasm-base64">([\s\S]*?)<\/script>/)[1].replace(/\s/g,''),'base64');
  const mod = {exports:{}};
  new Function('module','exports','require','__filename','__dirname',runtime)(mod,mod.exports,require,__filename,__dirname);
  const factory = mod.exports;
  const writer = await factory({wasmBinary:Uint8Array.from(binary).buffer,noInitialRun:true,noExitRuntime:true,print(){},printErr(){}});
  writer.FS.mkdir('/fixture'); writer.FS.mkdir('/fixture/nested');
  const ccu = '2026-12-15 01:00:00 123 456 I CCU_OTA_PROCESS: Starting OTA update for device type SMART_NODE_DEVICE_TYPE to version 2.6\n' +
    '2026-12-15 01:00:01 123 456 I CCU_OTA_PROCESS: CM asks for packet 1 of 2\n';
  writer.FS.writeFile('/fixture/first.log', new TextEncoder().encode(ccu));
  writer.FS.writeFile('/fixture/nested/second.hex', new Uint8Array([255,254,...Buffer.from('packet 2 of 2\n','utf16le')]));
  writer.FS.chdir('/fixture');
  assert.equal(writer.callMain(['a','-t7z','-ms=on','logs.7z','first.log','nested/second.hex']),0);
  const bytes = Buffer.from(writer.FS.readFile('/fixture/logs.7z'));
  const file = {size:bytes.length,slice(start,end) {
    const part = bytes.subarray(start,end);
    return {size:part.length,bytes:part};
  }};
  const messages = [];
  const sandbox = {TextDecoder,TextEncoder,Uint8Array,console,URL,WorkerGlobalScope:{},
    FileReaderSync:class { readAsArrayBuffer(blob) { return blob.bytes.buffer.slice(blob.bytes.byteOffset,blob.bytes.byteOffset + blob.bytes.byteLength); } },
    self:{location:{href:'file:///worker.js'}},postMessage:message => messages.push(message)};
  vm.createContext(sandbox);
  const code = `var _scriptName; const SevenZipWasmFactory = ${factory.toString()};\n` +
    html.match(/<script id="ota-android-runtime">([\s\S]*?)<\/script>/)[1] +
    html.match(/<script id="ota-timeline-runtime">([\s\S]*?)<\/script>/)[1] +
    `\n(${archives.sevenZipWorker.toString()})();`;
  vm.runInContext(code,sandbox);
  await sandbox.self.onmessage({data:{type:'open',file,binary:Uint8Array.from(binary).buffer}});
  assert.equal(messages.at(-1).type,'ready',messages.at(-1).message);
  const entries = [];
  for (let i = 0; i < 2; i++) {
    await sandbox.self.onmessage({data:{type:'next',role:'ccu',indexTimeline:true,archiveName:'archive.7z'}});
    assert.equal(messages.at(-1).type,'entry',messages.at(-1).message);
    const batch = messages.find(message => message.type === 'timelineBatch' && message.name === messages.at(-1).name);
    assert.ok(batch?.records.length);
    if (i === 0) {
      const expected = await android.scanOtaLogStream(new Blob([ccu]).stream());
      assert.equal(messages.at(-1).parsed.sessions[0].packet.current, expected.sessions[0].packet.current);
    }
    entries.push([messages.at(-1).name,messages.at(-1).scanned.latestPacket.current]);
  }
  assert.deepEqual(entries,[['first.log',1],['nested/second.hex',2]]);
  await sandbox.self.onmessage({data:{type:'next',role:'device'}});
  assert.equal(messages.at(-1).type,'done');
});
