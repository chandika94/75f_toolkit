const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'remote_ccu_logs_analyzer.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('function parseCcuInfoData'));
assert.ok(script);
const ctx = vm.createContext({ console, TextEncoder, TextDecoder, TextDecoderStream, setTimeout });
for (const name of ['finalizeValue', 'formatBytes', 'formatDurationMs', 'formatEntityDuration', 'parseEntityEnumEntries', 'formatEntityEnumValue', 'parseRebootData',
  'renderRebootPane', 'filterRebootTable', 'showCycleDetails', 'setupRebootChartTooltip', 'renderRebootCharts', 'parseCcuInfoData', 'escapeHtml', 'renderParentReferences', 'renderCcuTabletInfoSection',
  'hasBacnetData', 'bacnetText', 'bacnetRef', 'buildBacnetGroups', 'bacnetGroupLocation', 'bacnetLocationKey', 'bacnetExportRows', 'entityReferenceValues', 'buildEntityReferenceQuery', 'normalizeEntitySearchQuery', 'isEntityMarkerValue', 'entitySearchTags', 'parseEntityTagSearch', 'entitySearchField', 'matchesEntitySearch', 'getFilteredEntities',
  'setBacnetObjectsExpanded', 'scrollToBacnetObjectsTop', 'renderBacnetObjectsPanel', 'renderBacnetObjects',
  'openModal', 'inspectAlert', 'renderPaneContent', 'setUploadedFileName', 'parseUsbEventsData', 'renderUsbEventsTableRows', 'setAnrThreadsExpanded', 'parseOtaLogProgress', 'attachOtaLifecycle', 'otaElapsed', 'renderOtaTiming', 'renderOtaLogProgress', 'otaChartTimes', 'buildOtaProgressChart', 'openOtaProgressChart', 'setupOtaChartHover', 'parseEnergyEquipmentCaches', 'parseEnergyData', 'resolveIanaTimezone', 'formatSiteTime', 'renderEnergyEquipmentCaches', 'filterEnergyCaches', 'resetEnergyCacheFilters', 'renderEnergyAsAPane', 'escapeXml', 'colIndexToLetter', 'createZip', 'sanitizeSheetName', 'makeUniqueSheetNames', 'buildWorksheetXml', 'buildMultiSheetXlsxFile']) {
  const start = script.indexOf(`function ${name}(`);
  const end = script.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name);
  vm.runInContext(script.slice(start, end), ctx);
}

const scanStart = script.indexOf('async function scanOtaLogStream(');
vm.runInContext(script.slice(scanStart, script.indexOf('\n}', scanStart) + 2), ctx);
const rawStart = script.indexOf('function openOtaAlertRaw(');
vm.runInContext(script.slice(rawStart, script.indexOf('\n}', rawStart) + 2), ctx);
for (const name of ['attachOtaMetadata','renderOtaMetadata','otaRawButton','showOtaStreamProgress','collapseParsedDataSource']) {
  const start = script.indexOf(`function ${name}(`);
  vm.runInContext(script.slice(start,script.indexOf('\n}',start) + 2),ctx);
}

test('OTA scan summary remains in the header when successful parsing collapses the upload area', () => {
  const elements = {
    otaStreamProgress:{style:{},hidden:true},
    otaScanSummary:{hidden:true},
    inputCardBody:{style:{}},
    collapseInputBtn:{},
    inputToggleControls:{style:{}},
    toggleInputHeader:{style:{}}
  };
  const original = ctx.document;
  ctx.document = {getElementById:id => elements[id]};
  try {
    ctx.showOtaStreamProgress('manual.log',1024,{bytesRead:1024,attempts:5,done:true});
    assert.equal(elements.otaScanSummary.textContent,'1 KB / 1 KB • 100% • 5 OTA attempts tracked');
    assert.equal(elements.otaScanSummary.hidden,false);
    assert.equal(elements.otaStreamProgress.hidden,false);
    ctx.collapseParsedDataSource();
    assert.equal(elements.inputCardBody.style.display,'none');
    assert.equal(elements.collapseInputBtn.textContent,'▼');
    assert.equal(elements.inputToggleControls.style.display,'flex');
    assert.equal(elements.otaStreamProgress.hidden,true);
    assert.equal(elements.otaScanSummary.hidden,false);
    assert.match(script,/panel\.style\.marginTop = '12px'/);
  } finally { ctx.document = original; }
});

test('OTA raw inspection preserves original logcat lines and delayed persisted alert records', () => {
  const prefix = '11-12 21:00:';
  const initial = `${prefix}02.000  1769  6796 I CCU_ALERTS: Add Alert!  Alert{id=0, mTitle='FIRMWARE OTA UPDATE STARTED', mMessage='address:11804 with version 1 <original>', startTime=1000}`;
  const persisted = `${prefix}03.000  1769  2395 I CCU_ALERTS: Creating alert: Alert{id=164, mTitle='FIRMWARE OTA UPDATE STARTED', mMessage='address:11804 with version 1 <original>', startTime=1000}`;
  const reboot = `${prefix}04.000  1769  6208 I CCU_DEVICE: Reboot Alert: addr:11804 Node status: FIRMWARE_OTA - NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL`;
  const progress = ctx.parseOtaLogProgress([
    `${prefix}00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1`,
    `${prefix}01.000 1 1 I OTA_PROCESS: Starting to update device with address 11804`,
    initial,persisted,reboot
  ].join('\n'));
  assert.equal(progress.sessions[0].alerts[0].rawRecords.join('\n'),`${initial}\n${persisted}`);
  ctx.currentParsedDoc = {sections:{otaCache:{otaLogs:[{name:'manual.txt',progress}]}}};
  const original = ctx.openModal;
  let modal;
  ctx.openModal = (...args) => { modal = args; };
  try {
    ctx.openOtaAlertRaw(0,0,'alert',0);
    assert.equal(modal[2],`${initial}\n${persisted}`);
    assert.match(modal[1],/&lt;original&gt;/);
    assert.doesNotMatch(modal[1],/max-height|overflow:auto/);
    ctx.openOtaAlertRaw(0,0,'reboot',0);
    assert.equal(modal[2],reboot);
    assert.match(ctx.renderOtaTiming(progress.sessions[0],2,3),/openOtaAlertRaw\(2, 3, 'alert', 0\)/);
    assert.match(ctx.renderOtaTiming(progress.sessions[0],2,3),/openOtaAlertRaw\(2, 3, 'reboot', 0\)/);
  } finally {
    ctx.openModal = original;
    ctx.currentParsedDoc = null;
  }
});

test('OTA stream detection handles arbitrary filenames, chunk boundaries and a final unterminated line', async () => {
  const text = 'ordinary logcat line\r\n11-12 21:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210\r\n' +
    '11-12 21:14:11.848 1 1 I OTA_PROCESS: [STARTUP] Starting to update device with address 11804\r\n' +
    '11-12 21:14:18.583 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 25';
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream({start(controller) {
    for (let index = 0; index < bytes.length; index += 7) controller.enqueue(bytes.slice(index,index + 7));
    controller.close();
  }});
  const result = await ctx.scanOtaLogStream(stream);
  assert.equal(result.sessions.length,1);
  assert.equal(result.address,'11804');
  assert.equal(result.packet.percent,25);
  assert.equal((await ctx.scanOtaLogStream(new Blob(['ordinary logcat']).stream())).found,false);
  assert.equal((await ctx.scanOtaLogStream(new Blob([]).stream())).found,false);
});

test('OTA stream failures propagate instead of reporting a successful empty upload', async () => {
  const stream = new ReadableStream({start(controller) {controller.error(new Error('Read failure'));}});
  await assert.rejects(ctx.scanOtaLogStream(stream),/Read failure/);
});

test('OTA metadata retains all fields and signature representations from multiline logcat JSON', async () => {
  const payload = {messageType:'CCU_TO_CM_OVER_USB_FIRMWARE_METADATA',metadata:{deviceType:'IDRO',lengthInBytes:464568,majorVersion:2,minorVersion:210,signature:[0,126,151,255,-1],extra:{flag:true}},serverId:0,additional:'<original>'};
  const text = ['unrelated',
    '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210',
    ...JSON.stringify(payload,null,2).split('\n').map(part => `11-12 21:00:01.000 1 10 I CCU_SERIAL: ${part}`)
  ].join('\n');
  const result = await ctx.scanOtaLogStream(new Blob([text]).stream());
  const metadata = result.sessions[0].metadata;
  assert.equal(metadata.length,1);
  assert.equal(metadata[0].data.serverId,0);
  assert.equal(metadata[0].rawLineNumbers[0],3);
  const markup = ctx.renderOtaMetadata(result.sessions[0],0,0);
  assert.match(markup,/metadata.extra.flag/);
  assert.match(markup,/464568/);
  assert.match(markup,/Hex: 00 7E 97 FF FF/);
  assert.match(markup,/Signed decimal: 0, 126, -105, -1, -1/);
  assert.match(markup,/&lt;original&gt;/);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'metadata', 0\)/);
  assert.equal(ctx.otaElapsed('11-12 21:00:00.000','11-12 22:18:24.000'),'1h 18m 24s');
  assert.match(ctx.renderOtaTiming(result.sessions[0]),/<th>Time taken<\/th>/);
  assert.match(ctx.otaRawButton(0,0,'alert',0),/<svg/);
  assert.doesNotMatch(ctx.otaRawButton(0,0,'alert',0),/&lt;\/&gt;/);
});

test('OTA metadata reports incomplete payloads and does not discard malformed metadata', () => {
  const prefix = '11-12 21:00:01.000 1 10 I CCU_SERIAL: ';
  const start = '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1\n';
  const malformed = ctx.parseOtaLogProgress(start + ['{','"messageType":"X_FIRMWARE_METADATA",','"bad": nope','}'].map(line=>prefix+line).join('\n'));
  assert.match(malformed.sessions[0].metadata[0].error,/Invalid firmware metadata/);
  const incomplete = ctx.parseOtaLogProgress(start + ['{','"messageType":"X_FIRMWARE_METADATA",'].map(line=>prefix+line).join('\n'));
  assert.match(incomplete.sessions[0].metadata[0].error,/Incomplete/);
});

test('All OTA graph separates attempt series and includes node/stage/packet hover labels', () => {
  const history = [
    {timestamp:'11-12 21:00:00.000',address:'11804',seriesId:'0:0',stage:'CCU to CM',percent:0,current:0,total:100},
    {timestamp:'11-12 21:01:00.000',address:'11804',seriesId:'0:0',stage:'CCU to CM',percent:100,current:100,total:100},
    {timestamp:'11-12 21:02:00.000',address:'11802',seriesId:'0:1',stage:'CCU to CM',percent:0,current:0,total:100},
    {timestamp:'11-12 21:03:00.000',address:'11802',seriesId:'0:1',stage:'CCU to CM',percent:100,current:100,total:100}
  ];
  const chart = ctx.buildOtaProgressChart(history);
  assert.equal((chart.match(/<polyline/g) || []).length,2);
  assert.match(chart,/data-tooltip="11802 : CCU to CM : 100% \[Packet 100\/100\]"/);
  assert.match(chart,/height:362px/);
  assert.match(ctx.buildOtaProgressChart(history,null,ctx.otaChartTimes(history),1400),/viewBox="0 0 1400 360"/);
});

test('OTA top summary counts distinct nodes and shows total duration without transfer progress', () => {
  const session = (address,target,version,endedAt) => ({address,target,version,startedAt:'11-12 21:00:00.000',endedAt,history:[],found:true});
  const markup = ctx.renderOtaLogProgress([{name:'manual<log>.txt',progress:{sessions:[
    session('11804','IDROCONTROL','2.210','11-12 22:18:24.000'),
    session('11804','IDROCOM','1.0','11-12 21:00:53.000'),
    session('11802','IDROCONTROL','2.2',''),
    session('','UNKNOWN','', '')
  ]}}]);
  const summary = markup.slice(0,markup.indexOf('<strong>OTA attempt 1'));
  assert.match(summary,/2 devices \(distinct node addresses\)/);
  assert.match(summary,/4 OTA attempts tracked/);
  assert.match(summary,/2 attempts with recorded completion/);
  assert.match(summary,/1 attempts with unknown node address/);
  assert.match(summary,/<th>Total time taken<\/th>/);
  assert.match(summary,/1h 18m 24s/);
  assert.match(summary,/53s/);
  assert.match(summary,/Not available/);
  assert.match(summary,/IDROCOM/);
  assert.match(summary,/manual&lt;log&gt;\.txt/);
  assert.doesNotMatch(summary,/CCU to CM|CM to Device|Packet |<progress/);
});

test('OTA summary navigation targets exact attempts across multiple log sources', () => {
  const progress = {sessions:[{found:true,history:[]},{found:true,history:[]}]};
  const markup = ctx.renderOtaLogProgress([{name:'first.log',progress},{name:'second.log',progress}]);
  assert.match(markup,/id="otaSummary" tabindex="-1"/);
  for (const log of [0,1]) for (const attempt of [0,1]) {
    assert.ok(markup.includes(`href="#otaAttempt-${log}-${attempt}"`));
    assert.ok(markup.includes(`id="otaAttempt-${log}-${attempt}" tabindex="-1"`));
    assert.ok(markup.includes(`navigateOtaData('otaAttempt-${log}-${attempt}')`));
  }
  assert.equal((markup.match(/href="#otaSummary"/g) || []).length,4);
  assert.equal((markup.match(/>Top<\/a>/g) || []).length,4);
});

test('OTA time window uses a density brush with accessible handles instead of separate sliders', () => {
  const start = script.indexOf('function setupOtaTimeBrush(');
  const end = script.indexOf('\nfunction showOtaStreamProgress(',start);
  const source = script.slice(start,end);
  assert.match(source,/Time Window/);
  assert.match(source,/id="otaTimeBrush"/);
  assert.match(source,/role="slider"/);
  assert.match(source,/data-brush="window"/);
  assert.match(source,/drag\.mode === 'pan'/);
  assert.match(source,/pointercancel/);
  assert.match(source,/ArrowLeft/);
  assert.doesNotMatch(source,/type="range"|otaChartStart|otaChartEnd/);
});

test('OTA reports CM errors before packet transfer with failure time and original source line', async () => {
  const text = [
    '08-10 16:30:11.301 1705 16865 I OTA_PROCESS: Starting OTA update for device type CONTROL_MOTE_DEVICE_TYPE to version 5.6',
    '08-10 16:30:13.105 1705 16874 I OTA_PROCESS: Starting to update device with address 11799',
    'unrelated logcat',
    '08-10 16:30:13.480 1705 16877 I OTA_PROCESS: Error Report from CM_to_CCU : Error type : CCU_UPDATE_NODE_NOT_IN_DBASE Detail 11799',
    '08-10 16:30:13.480 1705 16877 I OTA_PROCESS: Error Detail from CM_to_CCU : 11799',
    '08-10 16:30:13.482 1705 16877 I OTA_PROCESS: Error Handling from CM_to_CCU: CCU update node not in database',
    '08-10 16:33:11.482 1705 16867 I CCU_OTA_PROCESS: OTA timeout check is running lastOTAUpdateTime :1786359611321'
  ].join('\n');
  const parsed = await ctx.scanOtaLogStream(new Blob([text]).stream());
  const session = parsed.sessions[0];
  assert.equal(session.outcome,'Failed');
  assert.equal(session.endedAt,'08-10 16:30:13.480');
  assert.equal(session.errors.length,3);
  assert.equal(session.errors[0].lineNumber,4);
  assert.equal(session.errors[0].code,'CCU_UPDATE_NODE_NOT_IN_DBASE');
  assert.equal(session.history.length,0);
  const markup = ctx.renderOtaLogProgress([{name:'failed.log',progress:parsed}]);
  assert.match(markup,/1 failed attempts/);
  assert.match(markup,/0 attempts with recorded completion/);
  assert.match(markup,/OTA failed/);
  assert.match(markup,/CCU_UPDATE_NODE_NOT_IN_DBASE/);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'error', 0\)/);
});

test('OTA streaming detects UTF-16 Android logcat uploads even when the BOM crosses chunks', async () => {
  const text = 'unrelated\r\n08-10 16:30:11.301 1 1 I OTA_PROCESS: Starting OTA update for device type CM to version 5.6\r\n08-10 16:30:13.480 1 1 I OTA_PROCESS: Error Report from CM_to_CCU : Error type : CCU_UPDATE_NODE_NOT_IN_DBASE Detail 11799';
  const bytes = Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')]);
  const stream = new ReadableStream({start(controller) {
    for (let index=0;index<bytes.length;index++) controller.enqueue(new Uint8Array(bytes.subarray(index,index+1)));
    controller.close();
  }});
  const parsed = await ctx.scanOtaLogStream(stream);
  assert.equal(parsed.sessions[0].outcome,'Failed');
  assert.equal(parsed.sessions[0].errors[0].lineNumber,3);
});
test('OTA failure detection excludes timer checks and resets between attempts', () => {
  const parsed = ctx.parseOtaLogProgress(`08-10 16:30:11.301 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1
08-10 16:30:12.000 1 1 I CCU_OTA_PROCESS: OTA timeout check is running
08-10 16:30:13.000 1 1 I OTA_PROCESS: [VALIDATION] Invalid firmware signature
08-10 16:31:11.301 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1
08-10 16:31:12.000 1 1 I CCU_OTA_PROCESS: OTA timeout stopOtaUpdateTimeoutTimer`);
  assert.equal(parsed.sessions[0].outcome,'Failed');
  assert.equal(parsed.sessions[0].errors.length,1);
  assert.equal(parsed.sessions[1].outcome,'Not recorded');
  assert.equal(parsed.sessions[1].errors.length,0);
});

test('OTA alert line numbers refer to the original streamed log rather than filtered evidence', async () => {
  const initial = "11-12 21:00:02.000 1 1 I CCU_ALERTS: Alert{id=0, mTitle='FIRMWARE OTA UPDATE STARTED', mMessage='address:11804 with version 1', startTime=1000}";
  const persisted = initial.replace('id=0','id=164');
  const reboot = '11-12 21:00:03.000 1 1 I CCU_DEVICE: Reboot Alert: addr:11804 Node status: FIRMWARE_OTA';
  const text = [
    'unrelated line', '',
    '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1',
    'other logcat message',
    '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 11804',
    initial, 'unrelated message', persisted, reboot
  ].join('\r\n');
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream({start(controller) {
    for (let index = 0; index < bytes.length; index += 7) controller.enqueue(bytes.slice(index,index + 7));
    controller.close();
  }});
  const progress = await ctx.scanOtaLogStream(stream);
  const session = progress.sessions[0];
  assert.equal(session.alerts[0].lineNumber,6);
  assert.equal(session.alerts[0].rawLineNumbers.join(','),'6,8');
  assert.equal(session.reboots[0].lineNumber,9);
  assert.match(ctx.renderOtaTiming(session),/Line 6/);
  assert.match(ctx.renderOtaTiming(session),/Line 9/);
  const original = ctx.openModal;
  let modal;
  ctx.currentParsedDoc = {sections:{otaCache:{otaLogs:[{name:'original.log',progress}]}}};
  ctx.openModal = (...args) => { modal = args; };
  try {
    ctx.openOtaAlertRaw(0,0,'alert',0);
    assert.match(modal[1],/Lines 6 to 8/);
    assert.match(modal[1],/intervening lines omitted/);
    assert.match(modal[1],/white-space:pre;/);
    assert.match(modal[1],/overflow-x:auto/);
    assert.match(modal[1],/Wrap text/);
    assert.match(modal[1],/Source: original.log/);
    assert.equal(modal[2],`${initial}\r\n${persisted}`.replace(/\r\n/g,'\n'));
  } finally {
    ctx.openModal = original;
    ctx.currentParsedDoc = null;
  }
});

test('OTA stream progress reports bytes, incremental attempts and the final count', async () => {
  const text = '11-12 21:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210\n' +
    '11-12 22:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210\n';
  const updates = [];
  await ctx.scanOtaLogStream(new Blob([text]).stream(), update => updates.push(update));
  assert.ok(updates.some(update => !update.done && update.attempts === 2));
  assert.equal(updates.at(-1).bytesRead,new TextEncoder().encode(text).length);
  assert.equal(updates.at(-1).attempts,2);
  assert.equal(updates.at(-1).done,true);
});

test('OTA stages follow the reporting thread without mixing packet requests and device status', () => {
  const result = ctx.parseOtaLogProgress(`11-12 21:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210
11-12 21:14:18.515 1 10 I OTA_PROCESS: [UPDATE] CM asks for packet 100 of 100
11-12 21:14:18.583 1 10 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 100
11-12 21:26:58.502 1 20 I CCU_SERIAL: Message Type: CmToCcuOtaStatus_t
11-12 21:26:58.503 1 20 I CCU_OTA_PROCESS: CM to Device process : State : 2 Data : 25
11-12 21:26:58.510 1 10 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : 100
11-12 21:26:58.526 1 20 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : 25
11-12 21:26:59.000 1 30 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : 50`);
  assert.equal(result.history[0].stage,'CCU to CM');
  assert.equal(result.history[1].stage,'CM to Device');
  assert.equal(result.history[2].stage,'CCU to CM');
  assert.equal(result.history.at(-1).stage,'Unclassified');
  const markup = ctx.renderOtaLogProgress([{name:'log',progress:result}]);
  assert.match(markup,/1 OTA attempts tracked/);
  assert.match(markup,/<td>CCU to CM<\/td><td>100%/);
  assert.match(markup,/<td>CM to Device<\/td><td>25%/);
  assert.ok(markup.indexOf('<td>CCU to CM') < markup.indexOf('<td>CM to Device'));
  assert.ok(markup.indexOf('<strong>Transfer progress') < markup.indexOf('<strong>OTA timing'));
  assert.match(markup,/<th>Reported status<\/th>/);
  assert.match(markup,/<strong>25%<\/strong>/);
});

test('OTA time zoom filters samples and preserves elapsed-time spacing and year rollover', () => {
  const history = [
    {timestamp:'12-31 23:59:00.000',percent:0,current:0,total:100,stage:'CCU to CM'},
    {timestamp:'01-01 00:00:00.000',percent:10,current:10,total:100,stage:'CM to Device'},
    {timestamp:'01-01 00:09:00.000',percent:100,current:100,total:100,stage:'CM to Device'}
  ];
  const times = ctx.otaChartTimes(history);
  assert.equal(times[1] - times[0],60000);
  assert.equal(times[2] - times[0],600000);
  const full = ctx.buildOtaProgressChart(history);
  assert.match(full,/data-chart-x="147\.5"/);
  const zoomed = ctx.buildOtaProgressChart(history,[times[1],times[2]],times);
  assert.equal((zoomed.match(/class="chart-hit-target"/g) || []).length,2);
  assert.doesNotMatch(zoomed,/12-31 23:59/);
  assert.match(zoomed,/2 \/ 3 samples/);
  assert.match(zoomed,/var\(--accent-teal\)/);
  assert.doesNotMatch(zoomed,/<title/);
  assert.match(ctx.buildOtaProgressChart([{percent:10,current:1,total:10}]),/time zoom unavailable/);
});

test('CM device state is retained without fabricating packet progress from non-transfer states', () => {
  const result = ctx.parseOtaLogProgress('11-12 21:26:58.503 1 20 I CCU_OTA_PROCESS: CM to Device process : State : 1 Data : 0');
  assert.equal(result.sessions.length,1);
  assert.equal(result.packet,null);
  assert.equal(result.deviceStatus.state,'1');
  const markup = ctx.renderOtaLogProgress([{name:'log',progress:result}]);
  assert.match(markup,/State 1, Data 0/);
  assert.doesNotMatch(markup,/<strong>0%/);
});

test('OTA lifecycle tracks transfer durations, delayed non-zero alerts and reboot per attempt', async () => {
  const line = (time,tag,message) => `11-12 ${time}.000 1 10 I ${tag}: ${message}`;
  const alert = (id,title,eventTime) => `Alert{id=${id}, mTitle='FIRMWARE OTA UPDATE ${title}', mMessage='Firmware update address:11804 with version 2.210', startTime=${eventTime}}`;
  const raw = [
    line('21:00:00','OTA_PROCESS','Starting OTA update for device type IDRO to version 2.210'),
    line('21:00:01','OTA_PROCESS','[STARTUP] Starting to update device with address 11804'),
    line('21:00:02','CCU_ALERTS',alert(0,'STARTED',1000)),
    line('21:00:03','OTA_PROCESS','CM asks for packet 0 of 100'),
    line('21:01:03','OTA_PROCESS','CM asks for packet 100 of 100'),
    line('21:01:04','CCU_SERIAL','Message Type: CmToCcuOtaStatus_t'),
    line('21:02:04','CCU_OTA_PROCESS','CM to Device process : State : 2 Data : 100'),
    line('21:02:05','CCU_DEVICE','Reboot Alert: addr:11804 Node status: FIRMWARE_OTA - NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL, cause:SOFTWARE_RESET'),
    line('21:02:06','CCU_ALERTS',alert(0,'ENDED',2000)),
    line('21:02:07','OTA_PROCESS','Starting OTA update for device type IDRO to version 2.210'),
    line('21:02:08','OTA_PROCESS','[STARTUP] Starting to update device with address 11804'),
    line('21:02:09','CCU_ALERTS',alert(164,'STARTED',1000)),
    line('21:02:10','CCU_ALERTS',alert(168,'ENDED',2000)),
    line('21:02:11','CCU_ALERTS',alert(168,'ENDED',2000)),
    line('21:02:12','CCU_DEVICE','Reboot Alert: addr:999 Node status: FIRMWARE_OTA')
  ].join('\n');
  const parsed = await ctx.scanOtaLogStream(new Blob([raw]).stream());
  assert.equal(parsed.sessions.length,2);
  const first = parsed.sessions[0];
  assert.equal(first.endedAt,'11-12 21:02:06.000');
  assert.equal(first.endSource,'Firmware OTA alert #168');
  assert.equal(first.alerts.length,2);
  assert.equal(first.alerts[0].id,164);
  assert.equal(first.reboots.length,1);
  assert.equal(first.stageTimes['CCU to CM'].startedAt,'11-12 21:00:03.000');
  assert.equal(first.stageTimes['CCU to CM'].endedAt,'11-12 21:01:03.000');
  assert.equal(ctx.otaElapsed(first.stageTimes['CM to Device'].startedAt,first.stageTimes['CM to Device'].endedAt),ctx.formatDurationMs(60000));
  assert.equal(parsed.sessions[1].alerts.length,0);
  assert.equal(parsed.sessions[1].endedAt,'');
  const markup = ctx.renderOtaTiming(first);
  assert.match(markup,/#164/);
  assert.match(markup,/#168/);
  assert.match(markup,/Reboot Alert:/);
  assert.match(markup,/Time taken/);
});

test('OTA timing does not treat last packet or download completion as completed firmware', () => {
  const parsed = ctx.parseOtaLogProgress(`12-31 23:59:00.000 1 10 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1
12-31 23:59:01.000 1 10 I OTA_PROCESS: CM asks for packet 0 of 100
01-01 00:00:01.000 1 10 I OTA_PROCESS: CM asks for packet 50 of 100
01-01 00:00:02.000 1 10 I CCU_DOWNLOAD: Received download complete
01-01 00:00:03.000 1 10 I CCU_ALERTS: Alert{id=0, mTitle='FIRMWARE OTA UPDATE ENDED', mMessage='address:999 with version 1', startTime=1000}`);
  const session = parsed.sessions[0];
  assert.equal(session.endedAt,'');
  assert.equal(session.stageTimes['CCU to CM'].endedAt,'');
  assert.equal(session.alerts.length,0);
  assert.equal(ctx.otaElapsed('12-31 23:59:01.000','01-01 00:00:01.000'),ctx.formatDurationMs(60000));
  assert.equal(ctx.otaElapsed('missing','missing'),'Not available');
  assert.match(ctx.renderOtaTiming(session),/completion not recorded/);
});

test('OTA lifecycle excludes unrelated resets and retains first stage start across duplicate packets', () => {
  const parsed = ctx.parseOtaLogProgress(`11-12 21:00:00.000 1 10 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1
11-12 21:00:01.000 1 10 I OTA_PROCESS: Starting to update device with address 11804
11-12 21:00:02.000 1 10 I OTA_PROCESS: CM asks for packet 0 of 100
11-12 21:00:03.000 1 10 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : 0
11-12 21:00:04.000 1 10 I CCU_DEVICE: Reboot Alert: addr:11804 Node status: None, cause:EXTERNAL_RESET
11-12 21:00:05.000 1 10 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 11804 : OTA_CCU_TO_CM_FIRMWARE_RECEIVED`);
  const session = parsed.sessions[0];
  assert.equal(session.history.length,1);
  assert.equal(session.stageTimes['CCU to CM'].startedAt,'11-12 21:00:02.000');
  assert.equal(session.stageTimes['CCU to CM'].endedAt,'11-12 21:00:05.000');
  assert.equal(session.reboots.length,0);
  assert.equal(session.endedAt,'');
});

test('analyzer search accepts pasted IDs and copied ID/reference expressions', () => {
  for (const value of ['  @Test-ID  ','test-id','"test-id"','id==@test-id',
    '(id=="test-id" or id==@test-id)','(id==\\"test-id\\" or id==@test-id)',
    '(roomRef==\\"test-id\\" or roomRef==@test-id)']) {
    assert.equal(ctx.normalizeEntitySearchQuery(value),'test-id',value);
  }
  assert.equal(ctx.normalizeEntitySearchQuery('BACnet ID'),'bacnet id');
  assert.equal(ctx.normalizeEntitySearchQuery(''),'');
});

test('pointRef copies include the referenced entity ID without changing other reference queries', () => {
  const id = '66ac99ce-8e31-4954-bade-366034fe9aa3';
  const query = `((pointRef==\\"${id}\\" or pointRef==@${id}) or (id==\\"${id}\\" or id==@${id}))`;
  assert.equal(ctx.buildEntityReferenceQuery('pointRef',`@${id}`),query);
  for (const entity of [{pointRef:`@${id}`},{raw:{pointRef:id}},{id:`@${id}`},{raw:{id}}]) {
    assert.equal(ctx.matchesEntitySearch(entity,query),true);
  }
  assert.equal(ctx.matchesEntitySearch({id:'@other',pointRef:'@other'},query),false);
  assert.equal(ctx.matchesEntitySearch({},query),false);
  assert.equal(ctx.buildEntityReferenceQuery('roomRef',`@${id}`),`(roomRef==\\"${id}\\" or roomRef==@${id})`);
  assert.ok(ctx.renderParentReferences({pointRef:id}).includes(ctx.escapeHtml(query)));
});

test('scheduleRef displays and copies a query matching the referenced schedule and referencing entities', () => {
  const id = 'b8ed52dd-6632-45d9-baff-a4f9dff6426d';
  const query = `((scheduleRef==\\"${id}\\" or scheduleRef==@${id}) or (id==\\"${id}\\" or id==@${id}))`;
  assert.equal(ctx.buildEntityReferenceQuery('scheduleRef', `@${id}`), query);
  for (const entity of [{scheduleRef:`@${id}`},{raw:{scheduleRef:id}},{id:`@${id}`},{raw:{id}}]) {
    assert.equal(ctx.matchesEntitySearch(entity,query),true);
  }
  assert.equal(ctx.matchesEntitySearch({id:'@other',scheduleRef:'@other'},query),false);
  for (const entity of [{scheduleRef:id},{raw:{scheduleRef:id}},{raw:{schedule_ref:id}}]) {
    const markup = ctx.renderParentReferences(entity);
    assert.match(markup, /data-entity-reference="scheduleRef"/);
    assert.ok(markup.includes(ctx.escapeHtml(query)));
    assert.ok(markup.includes(`copyParentReference('scheduleRef', '${id}'`));
  }
});

test('pointDefinitionRef is displayed and copied as a reference query', () => {
  const query = '(pointDefinitionRef==\\"definition-id\\" or pointDefinitionRef==@definition-id)';
  for (const entity of [{pointDefinitionRef:'@definition-id'},{raw:{point_definition_ref:'@definition-id'}}]) {
    const markup = ctx.renderParentReferences(entity);
    assert.match(markup,/data-entity-reference="pointDefinitionRef"/);
    assert.ok(markup.includes(ctx.escapeHtml(query)));
  }
  assert.equal(ctx.buildEntityReferenceQuery('pointDefinitionRef','@definition-id'),query);
  assert.equal(ctx.matchesEntitySearch({pointDefinitionRef:'@definition-id'},query),true);
});

test('special schedule and vacation references display and copy reference queries', () => {
  for (const [key, alias] of [['specialScheduleRef','special_schedule_ref'], ['vacationRef','vacation_ref']]) {
    const query = `(${key}==\\"reference-id\\" or ${key}==@reference-id)`;
    for (const entity of [{[key]:'@reference-id'}, {raw:{[alias]:'@reference-id'}}]) {
      const markup = ctx.renderParentReferences(entity);
      assert.match(markup,new RegExp(`data-entity-reference="${key}"`));
      assert.ok(markup.includes(ctx.escapeHtml(query)));
      assert.ok(markup.includes(`copyParentReference('${key}', 'reference-id'`));
    }
    assert.equal(ctx.buildEntityReferenceQuery(key,'@reference-id'),query);
    assert.equal(ctx.matchesEntitySearch({[key]:'@reference-id'},query),true);
  }
});

test('analyzer current values wrap in a bounded column instead of widening the entity table', () => {
  assert.match(html,/class="entity-current-value"[^>]*width: 220px; min-width: 200px; max-width: 260px;/);
  assert.match(html,/max-width: 232px; white-space: normal; overflow-wrap: anywhere;/);
  assert.match(html,/valHtml\.replace\(\/white-space: nowrap\/g, 'white-space: normal; overflow-wrap: anywhere'\)/);
});

test('inspection copy uses the supplied original data and refreshes on every dialog', () => {
  const elements = {
    detailsModal:{classList:{add(){}}},
    modalTitle:{}, modalBody:{innerText:'Visible details'},
    copyModalBtn:{}
  };
  let copied;
  ctx.document = {getElementById(id) { return elements[id]; }};
  ctx.copyText = (value, label) => { copied = {value,label}; };
  ctx.openModal('Entity','<pre>ignored</pre>','  original\nsource  ');
  elements.copyModalBtn.onclick();
  assert.equal(copied.value,'  original\nsource  ');
  assert.equal(copied.label,'Inspection data');
  ctx.openModal('Alert','<div>Visible details</div>');
  elements.copyModalBtn.onclick();
  assert.equal(copied.value,'Visible details');
});

test('USB events do not infer missing ports for CM4 or other devices', () => {
  for (const input of [
    '[ATTACHED] CM4 connected',
    JSON.stringify([{type:'ATTACHED',device:'CM4'}]),
    [{type:'ATTACHED',device:'CM4'}]
  ]) {
    const event = ctx.parseUsbEventsData(input).events[0];
    assert.ok(!event.port || event.port === 'N/A' || event.port === 'NA');
  }
  for (const input of [
    '[ATTACHED] CM4 port: /dev/ttyS1',
    JSON.stringify([{type:'ATTACHED',device:'CM4',port:'/dev/ttyS1'}]),
    [{type:'ATTACHED',device:'CM4',port:'/dev/ttyS1'}]
  ]) assert.equal(ctx.parseUsbEventsData(input).events[0].port,'/dev/ttyS1');
  const tbody = {};
  ctx.document = {getElementById(id) { return id === 'usbEventsTableBody' ? tbody : null; }};
  ctx.renderUsbEventsTableRows([
    {id:1,timestamp:'time',type:'EVENT',device:'Control Mote (CM4)',port:'N/A',details:'CM4',raw:'CM4'},
    {id:2,timestamp:'time',type:'EVENT',device:'USB',port:'N/A',details:'event',raw:'event'},
    {id:3,timestamp:'time',type:'EVENT',device:'CM4',port:'/dev/ttyS1',details:'CM4',raw:'CM4'}
  ]);
  assert.equal((tbody.innerHTML.match(/Not available/g) || []).length,2);
  assert.match(tbody.innerHTML,/\/dev\/ttyS1/);
  assert.doesNotMatch(tbody.innerHTML,/Internal TI|>Internal</);
});

test('OTA progress uses latest valid packet snapshot without mistaking downloads for completion', () => {
  const raw = `12-14 11:28:37.161 2798 16900 I OTA_PROCESS: Starting OTA update for device type CONTROL_MOTE_DEVICE_TYPE to version 6.6
12-14 11:28:38.329 2798 2798 I CCU_DOWNLOAD: Received download complete for 18 from -1 and -1
12-14 11:28:39.829 2798 16914 I OTA_PROCESS: [STARTUP] Starting to update device with address 11099
12-14 11:30:03.953 2798 17237 I CCU_OTA_PROCESS: totalPackets : 5649.0 currentRunningPacket : 1584
12-14 11:30:04.256 2798 17238 I CCU_OTA_PROCESS: totalPackets : 5649.0 currentRunningPacket : 1590`;
  const parsed = ctx.parseOtaLogProgress(raw);
  assert.equal(parsed.packet.current,'1590');
  assert.equal(parsed.history.length,2);
  assert.equal(parsed.packet.total,'5649.0');
  assert.equal(parsed.packet.timestamp,'12-14 11:30:04.256');
  assert.equal(parsed.address,'11099');
  assert.equal(parsed.target,'CONTROL_MOTE_DEVICE_TYPE');
  const html = ctx.renderOtaLogProgress([{name:'Renatus_<Logs>.txt',progress:parsed}]);
  assert.match(html,/28\.15%/);
  assert.match(html,/Packet 1590 \/ 5649/);
  assert.doesNotMatch(html,/Packet 1590 \/ 5649\.0/);
  assert.match(html,/Renatus_&lt;Logs&gt;\.txt/);
  assert.match(html,/openOtaProgressChart\(0, 0\)/);
  assert.match(html,/may not reflect the current live OTA state/);
  assert.doesNotMatch(html,/OTA complete/i);
  const reset = ctx.parseOtaLogProgress(raw + '\n12-14 11:31:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type OTHER to version 1.0');
  assert.equal(reset.packet,null);
  assert.equal(reset.history.length,0);
  assert.equal(reset.address,'');
  for (const counters of ['totalPackets : 0 currentRunningPacket : 0','totalPackets : 10 currentRunningPacket : 11','totalPackets : 10','totalPackets : 10 currentRunningPacket : -1']) {
    const result = ctx.parseOtaLogProgress(`12-14 11:30:04.256 1 1 I CCU_OTA_PROCESS: ${counters}`);
    assert.equal(result.packet.valid,false);
    assert.match(ctx.renderOtaLogProgress([{name:'log',progress:result}]),/Invalid or incomplete/);
  }
  assert.match(ctx.renderOtaLogProgress([]),/no OTA log file loaded/);
  assert.equal(ctx.parseOtaLogProgress('unrelated totalPackets : 100 currentRunningPacket : 50').found,false);
});

test('OTA logs retain separate histories for sequential device and firmware attempts', () => {
  const parsed = ctx.parseOtaLogProgress(`11-12 21:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type FIRMWARE_DEVICE_IDROCONTROL to version 2.210
11-12 21:14:11.848 1 1 I OTA_PROCESS: [STARTUP] Starting to update device with address 11804
11-12 21:14:18.583 1 1 I CCU_OTA_PROCESS: totalPackets : 14517.0 currentRunningPacket : 0
11-12 22:30:00.000 1 1 I CCU_OTA_PROCESS: totalPackets : 14517.0 currentRunningPacket : 14517
11-12 22:32:32.182 1 1 I OTA_PROCESS: Starting OTA update for device type FIRMWARE_DEVICE_IDROCOM to version 1.0
11-12 22:32:38.238 1 1 I OTA_PROCESS: [STARTUP] Starting to update device with address 11804
11-12 22:32:39.000 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 50
11-12 22:33:27.978 1 1 I OTA_PROCESS: [STARTUP] Starting to update device with address 11802
11-12 22:33:30.000 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 10`);
  assert.equal(parsed.sessions.length,3);
  assert.equal(parsed.sessions[0].address,'11804');
  assert.equal(parsed.sessions[0].history.length,2);
  assert.equal(parsed.sessions[0].packet.percent,100);
  assert.equal(parsed.sessions[1].target,'FIRMWARE_DEVICE_IDROCOM');
  assert.equal(parsed.sessions[1].history.length,1);
  assert.equal(parsed.sessions[2].address,'11802');
  assert.equal(parsed.sessions[2].packet.percent,10);
  const markup = ctx.renderOtaLogProgress([{name:'manual-log.txt',progress:parsed}]);
  assert.match(markup,/OTA attempt 3/);
  assert.match(markup,/openOtaProgressChart\(0, 2\)/);
});

test('OTA retries on the same device remain separate from earlier and mid-session evidence', () => {
  const start = '11-12 21:14:07.921 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.210';
  const node = '11-12 21:14:11.848 1 1 I OTA_PROCESS: [STARTUP] Starting to update device with address 11804';
  const packet = current => `11-12 21:14:18.583 1 1 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : ${current}`;
  const result = ctx.parseOtaLogProgress([packet(80),start,node,packet(50),start,node,packet(10)].join('\n'));
  assert.equal(result.sessions.length,3);
  assert.equal(result.sessions[0].target,'');
  assert.equal(result.sessions[0].address,'');
  assert.equal(result.sessions[0].packet.percent,80);
  assert.equal(result.sessions[1].address,'11804');
  assert.equal(result.sessions[1].packet.percent,50);
  assert.equal(result.sessions[2].address,'11804');
  assert.equal(result.sessions[2].packet.percent,10);
  assert.equal(result.sessions[2].history.length,1);
});

test('OTA progress graph preserves sample order, exposes accessible details, and resets per update', () => {
  const parsed = ctx.parseOtaLogProgress(`12-14 11:00:00.000 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 0
12-14 11:10:00.000 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 50
12-14 11:10:01.000 1 1 I CCU_OTA_PROCESS: totalPackets : 0 currentRunningPacket : 50
12-14 11:30:00.000 1 1 I CCU_OTA_PROCESS: totalPackets : 100.0 currentRunningPacket : 100`);
  assert.equal(parsed.history.length,3);
  const chart = ctx.buildOtaProgressChart(parsed.history);
  assert.equal((chart.match(/class="chart-hit-target"/g) || []).length,3);
  assert.match(chart,/11:10:00\.000.*50%.*Packet 50\/100/);
  assert.match(chart,/data-tooltip="Unknown node : Unclassified : 50% \[Packet 50\/100\]"/);
  assert.doesNotMatch(chart,/data-tooltip="[^"]*11:10:00/);
  assert.match(chart,/data-chart-time="12-14 11:10:00\.000"/);
  assert.match(chart,/class="ota-chart-hover"/);
  assert.match(chart,/Elapsed log time/);
  assert.doesNotMatch(chart,/<title/);
  assert.match(chart,/preserveAspectRatio="xMidYMid meet"/);
  assert.match(ctx.buildOtaProgressChart([parsed.history[0]]),/<circle/);
  assert.match(ctx.renderOtaLogProgress([{name:'empty',progress:ctx.parseOtaLogProgress('')}]),/disabled/);
});

test('OTA graph hover shows timestamp and crosshair for mouse and keyboard', () => {
  const element = () => ({attrs:{},style:{},setAttribute(key,value) { this.attrs[key] = value; }});
  const line = element(), circle = element(), background = element(), label = element();
  label.getComputedTextLength = () => 120;
  const parts = {line,circle,rect:background,text:label};
  const marker = {style:{},querySelector(selector) { return parts[selector]; }};
  const svg = {handlers:{},querySelector() { return marker; },addEventListener(type, handler) { this.handlers[type] = handler; }};
  ctx.setupOtaChartHover(svg);
  const target = {classList:{contains:() => true},dataset:{chartX:'250',chartY:'100',chartTime:'12-14 11:10:00.000'}};
  svg.handlers.pointermove({target});
  assert.equal(marker.style.display,'');
  assert.equal(line.attrs.x1,250);
  assert.equal(circle.attrs.cy,100);
  assert.equal(label.textContent,'12-14 11:10:00.000');
  svg.handlers.pointerleave();
  assert.equal(marker.style.display,'none');
  svg.handlers.focusin({target});
  assert.equal(marker.style.display,'');
  svg.handlers.focusout();
  assert.equal(marker.style.display,'none');
});

test('alert inspection expands conditional and definition items without nested scroll areas', () => {
  const alert = {index:4,title:'Rule',severity:'SEVERE',alertType:'CUSTOMER VISIBLE',emitter:'test',enabled:true,cleanedMessage:'Message',rawMessage:'Expression',conditionals:Array.from({length:25},(_, i) => ({condition:`condition-${i}`})),rawItem:{text:'long'.repeat(100)}};
  ctx.currentParsedDoc = {sections:{ccu_alerts:{parsed:{alerts:[alert]}}}};
  let content = '';
  const original = ctx.openModal;
  ctx.openModal = (title, body) => { content = body; };
  ctx.inspectAlert(4);
  ctx.openModal = original;
  const blocks = [...content.matchAll(/<pre style="([^"]*)">([\s\S]*?)<\/pre>/g)];
  assert.equal(blocks.length,2);
  for (const [, style] of blocks) {
    assert.doesNotMatch(style,/max-height|overflow:\s*auto/);
    assert.match(style,/white-space: pre-wrap/);
    assert.match(style,/overflow-wrap: anywhere/);
  }
  assert.match(blocks[0][2],/condition-24/);
  assert.ok(blocks[1][2].includes('long'.repeat(100)));
  ctx.currentParsedDoc = null;
});

test('crash dump stack traces expand and wrap without changing other trace views', () => {
  const style = html.match(/\.crash-card \.stack-trace-box,\s*\.anr-trace-box\s*\{([^}]*)\}/);
  assert.ok(style);
  assert.match(style[1],/max-height:\s*none/);
  assert.match(style[1],/overflow:\s*visible/);
  assert.match(style[1],/white-space:\s*pre-wrap/);
  assert.match(style[1],/overflow-wrap:\s*anywhere/);
  assert.match(script,/class="crash-card"[\s\S]*?class="stack-trace-box"/);
});

test('ANR main and worker thread stack traces both use expanded wrapping', () => {
  assert.match(script,/class="stack-trace-box anr-trace-box">\$\{escapeHtml\(p\.mainThread\.stack/);
  assert.match(script,/class="stack-trace-box anr-trace-box">\$\{escapeHtml\(t\.stack/);
});

test('ANR bulk controls expand and collapse only currently displayed threads', () => {
  const items = [true,false,true].map(open => ({
    open, arrow:{textContent:open ? '▲' : '▼'},
    classList:{toggle(name, value) { assert.equal(name,'open'); this.owner.open = value; }},
    querySelector() { return this.arrow; }
  }));
  items.forEach(item => { item.classList.owner = item; });
  const container = {querySelectorAll(selector) { assert.equal(selector,'.thread-item'); return items; }};
  ctx.document = {getElementById(id) { return id === 'threadsListContainer' ? container : null; }};
  ctx.setAnrThreadsExpanded(true);
  assert.ok(items.every(item => item.open && item.arrow.textContent === '▲'));
  ctx.setAnrThreadsExpanded(false);
  assert.ok(items.every(item => !item.open && item.arrow.textContent === '▼'));
  assert.match(script,/class="filter-toolbar anr-thread-toolbar"[\s\S]*?id="threadSearchInput"[\s\S]*?class="filter-group anr-thread-actions"[\s\S]*?Expand All[\s\S]*?Collapse All/);
});

test('preference and generic views show escaped file and section provenance without duplicating existing banners', () => {
  vm.runInContext(`const SECTION_CONFIG = {
    'a75f.io.renatus_preferences':{name:'CCU Preferences',icon:'P'},
    'ccu_sanity_report':{name:'Sanity Report',icon:'S'},
    'CCU_Info':{name:'CCU System Info',icon:'I'}
  };`,ctx);
  for (const name of ['renderRenatusPrefsPane','renderSanityReportPane','renderGenericPane','renderCcuInfoPane']) {
    ctx[name] = pane => { pane.innerHTML = '<div>Existing content</div>'; };
  }
  const pane = {innerHTML:'',insertAdjacentHTML(position,markup) { assert.equal(position,'afterbegin'); this.innerHTML = markup + this.innerHTML; }};
  for (const key of ['a75f.io.renatus_preferences','HyperstatFanMode','ccu_replace_status','replacing_ccu_info','ccu_replace_bacnet_config','dashboard']) {
    ctx.renderPaneContent(pane,key,{name:key,sourceFile:'folder/<prefs>.txt'});
    assert.match(pane.innerHTML,/Source:.*folder\/&lt;prefs&gt;\.txt/s);
    assert.ok(pane.innerHTML.includes(`>${key}</strong>`));
    assert.match(pane.innerHTML,/Existing content/);
  }
  ctx.renderPaneContent(pane,'ccu_sanity_report',{name:'ccu_sanity_report',sourceSection:'a75f.io.renatus_preferences',sourceFile:'prefs.txt'});
  assert.match(pane.innerHTML,/Section:.*a75f\.io\.renatus_preferences.*Item:.*ccu_sanity_report/s);
  ctx.renderPaneContent(pane,'CCU_Info',{name:'CCU_Info'});
  assert.equal(pane.innerHTML,'<div>Existing content</div>');
});

test('BACnet Config identifies the actual configuration and entity sources', () => {
  ctx.renderBacnetConfigPane = pane => { pane.innerHTML = '<div>Existing content</div>'; };
  const pane = {innerHTML:'',insertAdjacentHTML(position,markup) { this.innerHTML = markup + this.innerHTML; }};
  const config = {name:'BACnet_Config',sourceFile:'Renatus_Prefs.txt'};
  ctx.currentParsedDoc = {sections:{Renatus_Entity:{name:'Renatus_Entity_<writable>.txt',parsed:{entities:[]}}}};
  ctx.renderPaneContent(pane,'BACnet_Config',config);
  assert.match(pane.innerHTML,/Source:.*Renatus_Prefs\.txt.*Section:.*BACnet_Config/s);
  assert.match(pane.innerHTML,/BACnet objects source:.*Renatus_Entity_&lt;writable&gt;\.txt/s);

  ctx.currentParsedDoc.sections.Renatus_Entity = {name:'Renatus_Entity',sourceFile:'Renatus_Prefs.txt'};
  ctx.renderPaneContent(pane,'BACnet_Config',config);
  assert.match(pane.innerHTML,/BACnet objects source:.*Renatus_Prefs\.txt.*Section:.*Renatus_Entity/s);

  ctx.currentParsedDoc = {docType:'Standalone Renatus Entity & Writable Model',sections:{Renatus_Entity:{name:'Renatus_Entity_Writable.json',sourceFile:'actual.txt'}}};
  ctx.renderPaneContent(pane,'BACnet_Config',{name:'BACnet_Config',derivedFromEntities:true});
  assert.match(pane.innerHTML,/BACnet objects source:.*actual\.txt/s);
  assert.doesNotMatch(pane.innerHTML,/Section:|Renatus_Entity_Writable\.json|>Source:/);

  ctx.currentParsedDoc = {sections:{}};
  ctx.renderPaneContent(pane,'BACnet_Config',config);
  assert.doesNotMatch(pane.innerHTML,/BACnet objects source:/);
  ctx.currentParsedDoc = null;
});

test('energy equipment caches preserve nested records and resolve equipment and site time', () => {
  const raw = `# EquipmentMap
equipment_caches { key: "@point-1" value { nameplate_based_equipment_cache { base { consumption_point_i_d: "@point-1" last_calculation_timestamp: 1795178700000 retention_period: 15 unit: "kWh" } } } }
equipment_caches { key: "@point-2" value { external_equipment_cache { base { consumption_point_i_d: "@point-2" last_calculation_timestamp: 1795178700000 retention_period: 0 unit: "kWh" } last_cumulative_consumption: 2957423.0 } } }
equipment_caches { key: "@point-3" value { ct_based_equipment_cache { base { consumption_point_i_d: "@point-3" } total_current_readings: 0.15000000000000002 } } }`;
  const data = ctx.parseEnergyData(raw,'EnergyAsAFirstClassCitizenEvaluation.txt');
  assert.equal(data.records.length,3);
  assert.equal(data.records[1].cumulative,'2957423.0');
  assert.equal(data.records[1].retention,'0');
  assert.equal(data.records[2].currentReadings,'0.15000000000000002');
  assert.equal(data.records[0].cumulative,null);
  ctx.currentParsedDoc = {sections:{Renatus_Entity:{name:'Renatus_Entity_Writable.txt',parsed:{entities:[
    {id:'@point-1',dis:'Total <Energy>',equipRef:'@equip-1',siteRef:'@site-1'},
    {id:'equip-1',dis:'AHU 1',siteRef:'@site-1'},
    {id:'site-1',category:'site',tz:'America/New_York'}
  ]}}}};
  const pane = {};
  ctx.renderEnergyEquipmentCaches(pane,data);
  assert.match(pane.innerHTML,/AHU 1/);
  assert.match(pane.innerHTML,/Total &lt;Energy&gt;/);
  assert.match(pane.innerHTML,/America\/New_York/);
  assert.ok(pane.innerHTML.includes(ctx.formatSiteTime(new Date(1795178700000).toISOString(),'America/New_York')));
  assert.match(pane.innerHTML,/External \(Modbus \/ BACnet\)/);
  assert.match(pane.innerHTML,/2957423\.0 kWh/);
  assert.match(pane.innerHTML,/CT-based/);
  assert.match(pane.innerHTML,/0\.15000000000000002/);
  assert.equal((pane.innerHTML.match(/data-energy-cache-filter=/g) || []).length,8);
  assert.match(pane.innerHTML,/aria-label="Filter Raw"/);
  assert.doesNotMatch(pane.innerHTML,/15 days|Projected Energy Savings|SP Kallang/);
  ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities.push({id:'equip-1',dis:'Duplicate equipment'});
  ctx.renderEnergyEquipmentCaches(pane,data);
  assert.match(pane.innerHTML,/Not found \/ ambiguous/);
  assert.doesNotMatch(pane.innerHTML,/AHU 1/);
  ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[0].siteRef = '@missing-site';
  ctx.renderEnergyEquipmentCaches(pane,data);
  assert.match(pane.innerHTML,/UTC; site timezone unavailable/);
  ctx.currentParsedDoc = {sections:{}};
  ctx.renderEnergyEquipmentCaches(pane,data);
  assert.match(pane.innerHTML,/UTC; site timezone unavailable/);
  assert.match(pane.innerHTML,/Renatus entity data not loaded/);
  ctx.currentParsedDoc = null;
});

test('energy cache column filters combine case-insensitively and reset', () => {
  const inputs = Array.from({length:8},(_, index) => ({dataset:{energyCacheFilter:String(index)},value:''}));
  const rows = [
    {cells:['AHU','Point 1','Nameplate','Nov 1','15','kWh','—','raw alpha'].map(textContent => ({textContent}))},
    {cells:['AHU','Point 2','External','Nov 2','15','kWh','5','raw beta'].map(textContent => ({textContent}))},
    {cells:['Pump','Point 3','External','Nov 2','5','kWh','0','raw gamma'].map(textContent => ({textContent}))}
  ];
  const count = {}, empty = {};
  const card = {
    querySelectorAll(selector) { return selector === '[data-energy-cache-filter]' ? inputs : rows; },
    querySelector(selector) { return selector === '[data-energy-cache-count]' ? count : empty; }
  };
  const control = {closest() { return card; }};
  inputs[0].value = ' ahu ';
  inputs[2].value = 'EXTERNAL';
  ctx.filterEnergyCaches(control);
  assert.deepEqual(rows.map(row => row.hidden),[true,false,true]);
  assert.equal(count.textContent,'Showing 1 of 3 records');
  assert.equal(empty.hidden,true);
  inputs[7].value = 'missing';
  ctx.filterEnergyCaches(control);
  assert.equal(empty.hidden,false);
  assert.equal(count.textContent,'Showing 0 of 3 records');
  ctx.resetEnergyCacheFilters(control);
  assert.ok(inputs.every(input => input.value === ''));
  assert.ok(rows.every(row => !row.hidden));
  assert.equal(count.textContent,'Showing 3 of 3 records');
  assert.equal(empty.hidden,true);
});

test('energy cache parser reports incomplete data and preserves unknown cache types', () => {
  const raw = 'equipment_caches { key: "@x" value { custom_equipment_cache { base { unit: "kWh" } } } }\nequipment_caches { key: "@broken"';
  const parsed = ctx.parseEnergyData(raw,'energy.txt');
  assert.equal(parsed.records.length,1);
  assert.equal(parsed.records[0].cacheType,'custom_equipment_cache');
  assert.match(parsed.errors[0],/Incomplete equipment_caches block/);
  ctx.currentParsedDoc = {sections:{}};
  const pane = {};
  ctx.renderEnergyAsAPane(pane,{parsed});
  assert.match(pane.innerHTML,/role="alert"/);
  assert.match(pane.innerHTML,/custom_equipment_cache/);
  ctx.currentParsedDoc = null;
});

test('data source filename uses text content and clears when no file is selected', () => {
  const label = {};
  ctx.document = {getElementById(id) { return id === 'uploadedFileName' ? label : null; }};
  ctx.setUploadedFileName('<archive>.zip',1536);
  assert.equal(label.textContent,'File: <archive>.zip (1.5 KB)');
  assert.equal(label.hidden,false);
  ctx.setUploadedFileName('empty.txt',0);
  assert.equal(label.textContent,'File: empty.txt (0 B)');
  ctx.setUploadedFileName('');
  assert.equal(label.textContent,'');
  assert.equal(label.hidden,true);
});

test('entity search supports field equality and inequality including copied OR expressions', () => {
  const entity = {id:'@point',ccuRef:'@controller',_searchText:'point temperature bacnetid 123'};
  assert.equal(ctx.matchesEntitySearch(entity,'ccuRef==@controller'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'ccuRef!="controller"'),false);
  assert.equal(ctx.matchesEntitySearch(entity,'(ccuRef!=\\"controller\\" or ccuRef!=@controller)'),false);
  assert.equal(ctx.matchesEntitySearch(entity,'(ccuRef!=\\"different\\" or ccuRef!=@different)'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'(ccuRef=="controller" or ccuRef==@controller)'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'id==point'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'==bacnetId'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'!=bacnetId'),false);
  assert.equal(ctx.matchesEntitySearch(entity,'!=unknown'),true);
  assert.equal(ctx.matchesEntitySearch(entity,'temperature'),false);
  assert.equal(ctx.matchesEntitySearch(entity,'==temperature'),true);
  assert.equal(ctx.matchesEntitySearch({},'ccuRef!=@controller'),true);
});

test('entity tag expressions require exact tags and support AND and OR', () => {
  const both = {markers:['diag','equip'],_searchText:'point'};
  assert.equal(ctx.matchesEntitySearch(both,'(diag and equip)'),true);
  assert.equal(ctx.matchesEntitySearch(both,'( DIAG AND equip )'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['diag']},'(diag and equip)'),false);
  assert.equal(ctx.matchesEntitySearch({tags:['diagnostic','equip']},'(diag and equip)'),false);
  assert.equal(ctx.matchesEntitySearch({_searchText:'diag equip'},'(diag and equip)'),false);
  assert.equal(ctx.matchesEntitySearch({raw:{tags:['diag','equip']}},'(diag and equip)'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['room']},'(diag and equip or room)'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['diag']},'(diag or equip)'),true);
});

test('profile and equip merge marker fields with partial explicit tag lists', () => {
  for (const value of [true,'m:','M','marker','true',1,'',{}, {_kind:'marker'}]) {
    const raw = {id:'@profile',tags:['writable'],_markers:['diag'],profile:value,equip:value,equipRef:''};
    const entity = {id:'@profile',tags:['writable'],markers:['diag'],raw};
    for (const record of [raw,entity]) {
      assert.equal(ctx.matchesEntitySearch(record,'profile and equip'),true);
      assert.equal(ctx.matchesEntitySearch(record,'profile'),true);
      assert.deepEqual(Array.from(ctx.entitySearchTags(record)).sort(),['diag','equip','profile','writable']);
    }
  }
  assert.equal(ctx.matchesEntitySearch({raw:{profile:'m:',equipRef:'@equipment'}},'profile and equip'),false);
  assert.equal(ctx.matchesEntitySearch({raw:{profile:null,equip:'m:'}},'profile and equip'),false);
  assert.equal(ctx.matchesEntitySearch({_searchText:'profile equip'},'profile and equip'),false);
});

test('Boolean searches support populated value tags as well as markers', () => {
  const entity = {markers:['zone','equip'],raw:{profile:'HYPERSTATSPLIT_CPU',equip:true,bacnetId:102027}};
  for (const query of ['profile','profile and equip','(profile and equip)','equip and PROFILE',
    'profile and equip and not diag','equip and profile=="HYPERSTATSPLIT_CPU"']) {
    assert.equal(ctx.matchesEntitySearch(entity,query),true,query);
  }
  assert.equal(ctx.matchesEntitySearch(entity,'profile and not equip'),false);
  assert.equal(ctx.matchesEntitySearch(entity,'profile and equipRef'),false);
  assert.equal(ctx.matchesEntitySearch({markers:['equip'],_searchText:'profile'},'profile and equip'),false);
  assert.equal(ctx.matchesEntitySearch({markers:['equip'],raw:{profile:''}},'profile and equip'),true);
  assert.equal(ctx.matchesEntitySearch({markers:['equip'],raw:{profile:null}},'profile and equip'),false);
  assert.equal(ctx.matchesEntitySearch({tags:['point'],raw:{bacnetId:0,enabled:false}},'point and bacnetId and enabled'),true);
});

test('Renatus search highlights are shared and refresh after each table update', () => {
  assert.match(html,/highlightEntitySearch\(paneEl,currentView\)/);
  for (const view of ['entities','points','writable']) assert.ok(html.includes(`highlightEntitySearch(tbody,'${view}')`));
  assert.match(html,/data-entity-tag="\$\{escapeHtml\(t\)\}"/);
  assert.match(html,/data-entity-reference="\$\{r.key\}"/);
  assert.match(html,/highlightSearch: highlightEntitySearch/);
  assert.match(html,/class="btn btn-outline btn-sm copy-entity-id-btn"/);
  assert.match(html,/aria-label="Copy entity ID/);
});

test('tag search honors nested parentheses and AND precedence', () => {
  const query = 'mode and (conditioning or fan)';
  for (const tags of [['mode','conditioning'],['mode','fan'],['mode','conditioning','fan']]) {
    assert.equal(ctx.matchesEntitySearch({tags},query),true);
    assert.equal(ctx.matchesEntitySearch({tags},'((mode and conditioning) or (mode and fan))'),true);
  }
  for (const tags of [['conditioning'],['fan'],['mode'],['conditioning','fan']]) {
    assert.equal(ctx.matchesEntitySearch({tags},query),false);
  }
  assert.equal(ctx.matchesEntitySearch({tags:['mode','fan']},'MODE AND ((conditioning OR fan))'),true);
  for (const query of ['mode and (fan','mode and ()','mode (fan)','mode and fan)','and mode']) {
    assert.equal(ctx.parseEntityTagSearch(query),null,query);
  }
  assert.equal(ctx.parseEntityTagSearch('ccuRef==@id'),null);
});

test('tag search supports NOT for tags and parenthesized groups', () => {
  const query = '(version and writable and not diag)';
  assert.equal(ctx.matchesEntitySearch({tags:['version','writable']},query),true);
  for (const tags of [['version','writable','diag'],['version'],['writable'],[]]) {
    assert.equal(ctx.matchesEntitySearch({tags},query),false);
  }
  assert.equal(ctx.matchesEntitySearch({tags:['version','writable']},'version and not (diag or fan)'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['version','fan']},'version and not (diag or fan)'),false);
  assert.equal(ctx.matchesEntitySearch({tags:['diag']},'not not diag'),true);
  assert.equal(ctx.matchesEntitySearch({tags:[]},'NOT diag'),true);
  for (const query of ['version not diag','not','not ()','version and not']) {
    assert.equal(ctx.parseEntityTagSearch(query),null);
  }
});

test('bare reference keys require populated fields, not text mentioning the key', () => {
  assert.equal(ctx.matchesEntitySearch({roomRef:'@room'},'roomRef'),true);
  assert.equal(ctx.matchesEntitySearch({raw:{roomRef:'@room'}},'ROOMREF'),true);
  for (const roomRef of [undefined,null,'','null']) {
    assert.equal(ctx.matchesEntitySearch({roomRef,_searchText:'roomRef'},'roomRef'),false);
  }
  assert.equal(ctx.matchesEntitySearch({tags:['point'],roomRef:'@room'},'point and roomRef'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['point']},'point and roomRef'),false);
  assert.equal(ctx.matchesEntitySearch({raw:{bacnetId:0}},'bacnetId'),true);
  const shared = fs.readFileSync(path.join(__dirname,'..','scripts','ccu_entity_search.js'),'utf8').trim();
  assert.ok(script.replace(/\r\n/g,'\n').includes(shared.replace(/\r\n/g,'\n')));
});

test('mixed presence and field criteria exclude SYSTEM without including missing references', () => {
  for (const query of ['roomRef and roomRef!=SYSTEM','(roomRef and roomRef!=@SYSTEM)',
    'roomRef and roomRef!="SYSTEM"','point and (roomRef and not roomRef==SYSTEM)']) {
    assert.equal(ctx.matchesEntitySearch({tags:['point'],roomRef:'@room-id'},query),true,query);
    for (const roomRef of ['SYSTEM','@SYSTEM','s:@SYSTEM','',null,undefined]) {
      assert.equal(ctx.matchesEntitySearch({tags:['point'],roomRef},query),false,`${query}: ${roomRef}`);
    }
  }
  assert.equal(ctx.matchesEntitySearch({tags:['point'],roomRef:'@room-id'},'point and roomRef==@room-id'),true);
  assert.equal(ctx.matchesEntitySearch({tags:['point'],roomRef:'@room-id'},'point and roomRef==@other'),false);
  assert.equal(ctx.matchesEntitySearch({tags:['point'],raw:{dis:'Room A'}},'point and dis=="Room A"'),true);
});

test('reference labels use full keys and bare searches do not match reference key substrings', () => {
  const keys = ['siteRef','organizationRef','ccuRef','gatewayRef','floorRef','roomRef','equipRef','deviceRef','pointRef','scheduleRef','pointDefinitionRef','specialScheduleRef','vacationRef'];
  const entity = Object.fromEntries(keys.map(key => [key,'@parent-id']));
  const markup = ctx.renderParentReferences(entity);
  for (const key of keys) {
    assert.ok(markup.includes(`>${key}:</span>`),key);
    const needle = key.slice(0,-3);
    const record = {[key]:'@parent-id',_searchText:`point ${key} @parent-id`};
    if (needle !== 'point') assert.equal(ctx.matchesEntitySearch(record,needle),false,key);
    assert.equal(ctx.matchesEntitySearch(record,key),true,key);
    assert.equal(ctx.matchesEntitySearch(record,`${key}==@parent-id`),true,key);
  }
  assert.equal(ctx.matchesEntitySearch({equipRef:'@parent-id',_searchText:'equip equipRef @parent-id'},'equip'),false);
  assert.equal(ctx.matchesEntitySearch({equipRef:'@parent-id',_searchText:'point equipRef @parent-id'},'!=equip'),true);
  assert.equal(ctx.matchesEntitySearch({equipRef:'@parent-id',_searchText:'point equipRef @parent-id'},'parent-id'),false);
  assert.equal(ctx.matchesEntitySearch({equipRef:'@parent-id'},'equipRef==@parent-id'),true);
  assert.equal(ctx.matchesEntitySearch({equipRef:'@parent-id',tags:['point']},'point and equip'),false);
});
test('Renatus enum values show their index and corresponding label without changing source values', () => {
  const entity = {raw:{enum:'s:Off,Occupied,Energy saving'}};
  assert.equal(ctx.formatEntityEnumValue(entity,0),'0 (Off)');
  assert.equal(ctx.formatEntityEnumValue(entity,'1'),'1 (Occupied)');
  assert.equal(ctx.formatEntityEnumValue(entity,'n:2'),'2 (Energy saving)');
  assert.equal(ctx.formatEntityEnumValue(entity,'"1"'),'1 (Occupied)');
  const sparse = {raw:{enum:'None=0,Current TX=42,Discharge Air Temperature=14,Auto=105'}};
  assert.equal(ctx.formatEntityEnumValue(sparse,14),'14 (Discharge Air Temperature)');
  assert.equal(ctx.formatEntityEnumValue(sparse,42),'42 (Current TX)');
  assert.equal(ctx.formatEntityEnumValue(sparse,105),'105 (Auto)');
  assert.equal(ctx.formatEntityEnumValue(sparse,2),'2');
  assert.equal(ctx.formatEntityEnumValue({raw:{enum:'s:Heating=2,Cooling=0'}},0),'0 (Cooling)');
  assert.equal(ctx.formatEntityEnumValue({raw:{enum:['Off','On']}},1),'1 (On)');
  assert.equal(ctx.formatEntityEnumValue({raw:{enum:{0:'Off',3:'Auto'}}},3),'3 (Auto)');
  assert.equal(ctx.formatEntityEnumValue({raw:{allowedValues:[{index:5,value:'Auto'}]}},5),'5 (Auto)');
  for (const value of [8,-1,1.5,'not numeric',null,undefined]) {
    assert.equal(ctx.formatEntityEnumValue(entity,value),value == null ? '' : String(value));
  }
  assert.equal(ctx.formatEntityEnumValue({raw:{}},1),'1');
  assert.equal(ctx.formatEntityEnumValue({raw:{enum:'Off,,Auto'}},1),'1');
  assert.equal(entity.raw.enum,'s:Off,Occupied,Energy saving');
});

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
