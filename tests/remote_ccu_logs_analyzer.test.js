const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'remote_ccu_logs_analyzer.html'), 'utf8');
test('large logs without OTA evidence show an informational completed-scan message', () => {
  assert.match(html,/showToast\('The entire file was scanned\. No OTA attempts, Sensor Info reports, DEVICE REBOOT or CM RESET alerts were found\.[^']*that limit does not apply to the OTA scan\.', 'info', 'File Loader'\)/);
});
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('function parseCcuInfoData'));
assert.ok(script);

test('preferences tab is initially selected when available, with system info as fallback', () => {
  const nodes = {
    sectionTabBar: {appendChild() {}},
    sectionNavWrapper: {style: {}},
    sectionPanesContainer: {style: {}, appendChild() {}}
  };
  let selected;
  const context = vm.createContext({
    document: {getElementById: id => nodes[id], createElement: () => ({setAttribute() {}})},
    renderPaneContent() {}, switchSectionTab: key => { selected = key; },
    escapeHtml: String
  });
  const configStart = script.indexOf('const SECTION_CONFIG =');
  const renderStart = script.indexOf('function renderSectionTabBar(');
  vm.runInContext(script.slice(configStart, renderStart), context);
  vm.runInContext(script.slice(renderStart, script.indexOf('\n}', renderStart) + 2), context);
  const prefs = {entries:{}}, info = {entries:{}}, bacnet = {entries:{}};
  context.renderSectionTabBar({CCU_Info:info, BACnet_Config:bacnet, 'a75f.io.renatus_preferences':prefs});
  assert.equal(selected, 'a75f.io.renatus_preferences');
  context.renderSectionTabBar({CCU_Info:info, BACnet_Config:bacnet});
  assert.equal(selected, 'CCU_Info');
  context.renderSectionTabBar({BACnet_Config:bacnet});
  assert.equal(selected, 'BACnet_Config');
});

test('facility location has one encoded map link between city and weather, or N/A if unavailable', () => {
  const context = vm.createContext({
    escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    filterMigrationFlags() {}, filterKvTable() {}, currentParsedDoc:null, formatLastTimeToken: () => 'N/A'
  });
  for (const name of ['renderMapsLink', 'renderRenatusPrefsPane']) {
    const start = script.indexOf(`function ${name}(`);
    vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), context);
  }
  const pane = {};
  const parsed = {address:'123 Main & 1st', city:'Eustis', state:'FL', outsideTemp:'N/A', outsidePrecip:'N/A', migrationFlags:[]};
  context.renderRenatusPrefsPane(pane, {parsed, entries:{}});
  const locationCard = pane.innerHTML.split('<!-- CCU System Status Card -->')[0];
  assert.match(locationCard, /Address:<\/span><span class="info-value">123 Main &amp; 1st<\/span>/);
  assert.match(locationCard, /City & State:<\/span><span class="info-value">Eustis, FL<\/span>/);
  assert.match(locationCard, /Facility Location:<\/span><span class="info-value">.*https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=123%20Main%20%26%201st%2C%20Eustis%2C%20FL/);
  assert.equal((locationCard.match(/maps\/search/g) || []).length, 1);
  assert.ok(locationCard.indexOf('City & State:') < locationCard.indexOf('Facility Location:'));
  assert.ok(locationCard.indexOf('Facility Location:') < locationCard.indexOf('Outside Ambient Temp:'));
  context.renderRenatusPrefsPane(pane, {parsed:{...parsed, address:'N/A', city:'', state:''}, entries:{}});
  assert.match(pane.innerHTML, /Facility Location:<\/span><span class="info-value">N\/A<\/span>/);
});

test('OTA Cache badge counts firmware summary attempts only when cache keys are absent', () => {
  const nodes = {
    sectionTabBar: {children: [], appendChild(child) { this.children.push(child); }},
    sectionNavWrapper: {style: {}},
    sectionPanesContainer: {style: {}, appendChild() {}}
  };
  const context = vm.createContext({
    document: {
      getElementById: id => nodes[id],
      createElement: () => ({setAttribute() {}})
    },
    renderPaneContent() {}, switchSectionTab() {},
    escapeHtml: value => String(value),
    getOtaDeviceInfo: () => ({deviceName: 'CM4'})
  });
  const configStart = script.indexOf('const SECTION_CONFIG =');
  const renderStart = script.indexOf('function renderSectionTabBar(');
  const summaryStart = script.indexOf('function getOtaSummaryAttempts(');
  vm.runInContext(script.slice(configStart, renderStart), context);
  for (const start of [renderStart, summaryStart]) {
    vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), context);
  }
  const badge = (entries, otaLogs, key = 'otaCache') => {
    nodes.sectionTabBar.children = [];
    context.renderSectionTabBar({[key]: {entries, otaLogs}});
    return nodes.sectionTabBar.children[0].innerHTML;
  };
  const logs = [
    {name: 'one', progress: {sessions: [{kind:'firmware'}, {kind:'sequence'}, {}]}},
    {name: 'two', progress: {sessions: [{kind:'firmware'}]}}
  ];
  assert.match(badge({}, logs), />3 attempts</);
  assert.match(badge({}, [{progress:{sessions:[{kind:'firmware'}]}}]), />1 attempt</);
  assert.match(badge({}, [{progress:{sessions:[{kind:'sequence'}]}}]), />0 keys</);
  assert.match(badge({}, []), />0 keys</);
  assert.match(badge({other: 'value'}, logs), />1 keys</);
  assert.match(badge({DEVICE_TYPE: 2}, logs), />CM4</);
  assert.match(badge({DEVICE_TYPE: -1}, logs), />Idle \(-1\)</);
  assert.match(badge({}, logs, 'seqCache'), />0 keys</);
});

test('copy trace includes displayed crash context and only the selected incident', async () => {
  const copied = [];
  const toasts = [];
  const context = vm.createContext({
    window: {}, navigator: {clipboard: {writeText: async text => copied.push(text)}},
    showToast: (...args) => toasts.push(args),
    escapeHtml: value => String(value),
    formatDateFriendly: value => `formatted ${value}`
  });
  for (const name of ['parseCrashData', 'renderCrashPane', 'copyText', 'formatCrashDetails', 'copyCrashTrace', 'copyAllCrashTraces']) {
    const start = script.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), context);
  }
  const parsed = context.parseCrashData({
    app_restart_cause: 'DEVICE_REBOOT', crash_message: 'Restarted',
    crash: ['2026-12-09 17:25:08'],
    crash1: 'First exception\n  at first()',
    crash2: 'Second exception\n  at second()\nCaused by: Root exception\n  at root()',
    crash3: 'Third exception\n  at third()'
  });
  const section = {sourceFile: 'Prefs.txt', name: 'crash_preference', parsed};
  const pane = {};
  context.renderCrashPane(pane, section);
  context.copyCrashTrace(1);
  await Promise.resolve();
  assert.equal(copied[0], [
    'Crash Dumps', 'Source: Prefs.txt', 'Section: crash_preference', '',
    'App Restart Cause: DEVICE_REBOOT', 'Last Crash: formatted 2026-12-09 17:25:08',
    'Restarted', '', 'CRASH2 - Crash Incident #2', 'Second exception',
    'Root Cause: Root exception', 'Call Stack:',
    'at second()\nCaused by: Root exception\n  at root()'
  ].join('\n'));
  assert.doesNotMatch(copied[0], /First exception/);
  assert.match(pane.innerHTML, /copyCrashTrace\(1\)/);
  assert.match(pane.innerHTML, /onclick="copyAllCrashTraces\(\)"/);
  context.copyAllCrashTraces();
  await Promise.resolve();
  assert.equal(copied[1], [
    'Crash Dumps', 'Source: Prefs.txt', 'Section: crash_preference', '',
    'App Restart Cause: DEVICE_REBOOT', 'Last Crash: formatted 2026-12-09 17:25:08',
    'Restarted', '', 'CRASH1 - Crash Incident #1', 'First exception',
    'Root Cause: First exception', 'Call Stack:', 'at first()', '',
    'CRASH2 - Crash Incident #2', 'Second exception',
    'Root Cause: Root exception', 'Call Stack:',
    'at second()\nCaused by: Root exception\n  at root()', '',
    'CRASH3 - Crash Incident #3', 'Third exception',
    'Root Cause: Third exception', 'Call Stack:', 'at third()'
  ].join('\n'));

  context.renderCrashPane(pane, {name: 'crash_preference', parsed: context.parseCrashData({crash1: 'Only exception'})});
  context.copyCrashTrace(0);
  await Promise.resolve();
  assert.match(copied[2], /Source: crash_preference\n\nApp Restart Cause: N\/A\nNo crash message/);
  assert.match(copied[2], /Root Cause: Only exception\nCall Stack:\nOnly exception$/);
  assert.doesNotMatch(copied[2], /Last Crash:/);
  context.copyAllCrashTraces();
  await Promise.resolve();
  assert.equal(copied[3], copied[2]);

  context.renderCrashPane(pane, {parsed: context.parseCrashData({})});
  assert.doesNotMatch(pane.innerHTML, /copyAllCrashTraces/);
  context.copyAllCrashTraces();
  assert.deepEqual(toasts.at(-1), ['No crash traces available to copy', 'warning']);

  context.renderCrashPane(pane, {parsed: null});
  context.copyCrashTrace(0);
  assert.equal(copied.length, 4);
  assert.deepEqual(toasts.at(-1), ['No crash trace available to copy', 'warning']);
  context.copyAllCrashTraces();
  assert.deepEqual(toasts.at(-1), ['No crash traces available to copy', 'warning']);
});

test('ANR details copy includes the watchdog and every thread without changing raw copy', async () => {
  const copied = [];
  const toasts = [];
  const context = vm.createContext({
    window: {}, navigator: {clipboard: {writeText: async text => copied.push(text)}},
    showToast: (...args) => toasts.push(args),
    escapeHtml: value => String(value),
    filterAnrThreads: () => {}
  });
  for (const name of ['parseAnrData', 'renderAnrPane', 'copyText', 'copyAnrDetails', 'copyRawAnr']) {
    const start = script.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), context);
  }
  const raw = 'Watchdog timeout\nCaused by: main (state = BLOCKED)\n  at main()\nCaused by: worker (state = RUNNABLE)\n  at worker()';
  const parsed = context.parseAnrData(raw, true, '2026-12-15 12:00');
  const pane = {};
  context.renderAnrPane(pane, {
    sourceFile: 'Prefs.txt', name: 'ccu_anr_traces', parsed,
    entries: {reported: true, time: '2026-12-15 12:00', traces: raw}
  });
  context.window._currentFilteredThreads = [parsed.threads[0]];
  context.copyAnrDetails();
  await Promise.resolve();
  assert.equal(copied[0], [
    'ANR Watchdogs', 'Source: Prefs.txt', 'Section: ccu_anr_traces', '',
    'Application Not Responding (ANR) Watchdog: Reported to Backend',
    'Time: 2026-12-15 12:00', 'Watchdog timeout', '',
    'Culprit Main UI Thread: main', 'State: BLOCKED', 'Top Call Site: at main()', 'at main()', '',
    'Deadlock / Blocked Threads Detected: main', '',
    'Thread Dump Explorer (2 Total Threads)', '',
    '#1 main - BLOCKED - 1 frames', 'main (state = BLOCKED)', 'at main()', '',
    '#2 worker - RUNNABLE - 1 frames', 'worker (state = RUNNABLE)', 'at worker()'
  ].join('\n'));
  assert.match(pane.innerHTML, /onclick="copyAnrDetails\(\)"/);
  assert.match(pane.innerHTML, /onclick="copyRawAnr\(\)"/);
  context.copyRawAnr();
  await Promise.resolve();
  assert.equal(copied[1], `- - - ccu_anr_traces\n\nreported: true\ntime: 2026-12-15 12:00\ntraces: ${raw}\n`);

  const minimal = context.parseAnrData('timeout\nCaused by: worker (state = WAITING)', false, '');
  context.renderAnrPane(pane, {name: 'ccu_anr_traces', parsed: minimal});
  context.copyAnrDetails();
  await Promise.resolve();
  assert.match(copied[2], /Watchdog: Unreported\ntimeout/);
  assert.match(copied[2], /worker - WAITING - 0 frames\nworker \(state = WAITING\)\nNo stack frames$/);
  assert.doesNotMatch(copied[2], /Time:|Culprit Main UI Thread:|Deadlock/);
  context.renderAnrPane(pane, {parsed: null});
  context.copyAnrDetails();
  assert.equal(copied.length, 3);
  assert.deepEqual(toasts.at(-1), ['No ANR details available to copy', 'warning']);
});

const ctx = vm.createContext({ console, TextEncoder, TextDecoder, TextDecoderStream, setTimeout });
vm.runInContext(script.slice(script.indexOf('const OTA_DEVICE_TYPE_DEFINITIONS'), script.indexOf('function toggleElementDisplay(')), ctx);
for (const name of ['finalizeValue', 'formatBytes', 'formatDurationMs', 'formatEntityDuration', 'parseEntityEnumEntries', 'formatEntityEnumValue', 'parseRebootData',
  'renderRebootPane', 'filterRebootTable', 'showCycleDetails', 'setupRebootChartTooltip', 'renderRebootCharts', 'parseCcuInfoData', 'escapeHtml', 'renderParentReferences', 'renderCcuTabletInfoSection',
  'hasBacnetData', 'bacnetText', 'bacnetRef', 'buildBacnetGroups', 'bacnetGroupLocation', 'bacnetLocationKey', 'bacnetExportRows', 'entityReferenceValues', 'buildEntityReferenceQuery', 'normalizeEntitySearchQuery', 'isEntityMarkerValue', 'entitySearchTags', 'parseEntityTagSearch', 'entitySearchField', 'matchesEntitySearch', 'getFilteredEntities',
  'setBacnetObjectsExpanded', 'scrollToBacnetObjectsTop', 'renderBacnetObjectsPanel', 'renderBacnetObjects',
  'openModal', 'inspectAlert', 'renderPaneContent', 'setUploadedFileName', 'parseAndroidLogcatLine', 'isUsbLogcatEvent', 'normalizePreferencesText', 'parsePrefsDocument', 'parseUsbEventsSection', 'parseUsbEventsData', 'parseUsbTimeForSort', 'renderUsbEventsTableRows', 'setAnrThreadsExpanded', 'parseOtaLogProgress', 'attachOtaLifecycle', 'otaElapsed', 'renderOtaTiming', 'getOtaSummaryAttempts', 'renderOtaLogProgress', 'otaChartTimes', 'buildOtaProgressChart', 'openOtaProgressChart', 'setupOtaChartHover', 'parseEnergyEquipmentCaches', 'parseEnergyData', 'resolveIanaTimezone', 'formatSiteTime', 'renderEnergyEquipmentCaches', 'filterEnergyCaches', 'resetEnergyCacheFilters', 'renderEnergyAsAPane', 'escapeXml', 'colIndexToLetter', 'createZip', 'sanitizeSheetName', 'makeUniqueSheetNames', 'buildWorksheetXml', 'buildMultiSheetXlsxFile']) {
  const start = script.indexOf(`function ${name}(`);
  const end = script.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name);
  vm.runInContext(script.slice(start, end), ctx);
}

const scanStart = script.indexOf('async function scanOtaLogStream(');
for (const name of ['getOtaSensorInfoChartHistory','renderSensorTimeline','formatSensorConnection','getOtaChartHistory','otaChartSampleDescription','getMessagesTimezone','formatMessageSiteTime','formatEpochMillisInTimezone','formatLastTimeToken','messagesInSiteTimezone','formatMessageLatency','getMessagesTimezoneSource','renderMessagesSiteContext','openMessagesSiteRaw','setMessagePayloadWrap','normalizeMessageStatus','parseMessagesData','formatEpochOrDate']) {
  const start = script.indexOf(`function ${name}(`);
  vm.runInContext(script.slice(start,script.indexOf('\n}',start)+2),ctx);
}

test('last time token excludes appended restrictions and uses site timezone with explicit fallback', () => {
  const context = vm.createContext({
    finalizeValue: ctx.finalizeValue,
    formatDateFriendly: () => 'date', filterMigrationFlags() {}, filterKvTable() {},
    formatLastTimeToken: ctx.formatLastTimeToken, escapeHtml: ctx.escapeHtml,
    currentParsedDoc: {sections:{Renatus_Entity:{parsed:{entities:[{category:'site',tz:'America/New_York'}]}}}}
  });
  for (const name of ['parseRenatusPrefsData', 'parseSectionData', 'renderMapsLink', 'renderRenatusPrefsPane']) {
    const start = script.indexOf(`function ${name}(`);
    vm.runInContext(script.slice(start, script.indexOf('\n}', start) + 2), context);
  }
  for (const suffix of ['\nApp Restrictions: AAAAAA==', ' App Restrictions: AAAAAA==', '']) {
    const section = context.parseSectionData('a75f.io.renatus_preferences', `city: Eustis\nlastTimeToken: 1796997612749${suffix}`);
    assert.equal(section.entries.lastTimeToken, 1796997612749);
    assert.equal(section.parsed.lastTimeToken, '1796997612749');
    assert.ok(section.rawText.includes(`1796997612749${suffix}`));
    const pane = {};
    context.renderRenatusPrefsPane(pane, section);
    assert.match(pane.innerHTML, /<div class="info-item" style="align-items: center;"><span class="info-label">Last Time Token:<\/span><span class="info-value" style="white-space: pre-line;">1796997612749\n\[.*America\/New_York\]<\/span>/);
    assert.doesNotMatch(pane.innerHTML, /App Restrictions/);
  }
  const invalid = context.parseSectionData('a75f.io.renatus_preferences', 'lastTimeToken: not-a-token\nunrecognized continuation');
  assert.equal(invalid.entries.lastTimeToken, 'not-a-token\nunrecognized continuation');
  const doc = zones => ({sections:{Renatus_Entity:{parsed:{entities:zones.map(tz => ({category:'site',tz}))}}}});
  const raw = '1796997612749';
  const utc = ctx.formatMessageSiteTime(raw, 'UTC');
  const ny = ctx.formatMessageSiteTime(raw, 'America/New_York');
  assert.equal(ctx.formatLastTimeToken(raw, doc(['America/New_York'])), `${raw}\n[${ny} America/New_York]`);
  assert.equal(ctx.formatLastTimeToken(raw, doc([])), `${raw}\n[${utc} UTC; site timezone unavailable or ambiguous]`);
  assert.equal(ctx.formatLastTimeToken(raw, doc(['America/New_York','Asia/Kolkata'])), `${raw}\n[${utc} UTC; site timezone unavailable or ambiguous]`);
  assert.equal(ctx.formatLastTimeToken(0, doc(['UTC'])), '0\n[1970-01-01 00:00:00.000 UTC]');
  assert.equal(ctx.formatLastTimeToken('1000000000', doc(['UTC'])), '1000000000\n[1970-01-12 13:46:40.000 UTC]');
  assert.equal(ctx.formatLastTimeToken('99999999999999999999', doc([])), '99999999999999999999 [invalid epoch milliseconds]');
  assert.equal(ctx.formatLastTimeToken('bogus', doc([])), 'bogus [invalid epoch milliseconds]');
  assert.equal(ctx.formatLastTimeToken('N/A', doc([])), 'N/A');
});

test('Kotlin Message records retain nested ids without becoming standalone JSON messages', () => {
  const record = 'Message(messageId=1796997370935-0, command=removeEntity, id=null, ids=[{"val":"cb9cda8e-2142-44dd-a82e-90e758c0e028"}], value=null, who=null, level=null, remoteCmdType=null, remoteCmdLevel=null, version=null, timeToken=1796997370935, receivedTime=1796997370299, handledTime=1796997370356, handlingStatus=true, retryCount=0, error=, autoCXStopTime=, autoCXState=0, loglevel=, sequenceId=null, target_id=d3a0f5b3-155b-4d2d-ace2-6883bd07241b, target_scope=CCU, bundle_id=null, duration=null, appliedData=null, targetDevice1=null, targetDevice2=null, deviceVersion1=null, deviceVersion2=null)';
  const parsed = ctx.parseMessagesData(record);
  assert.equal(parsed.totalMessages,1);
  const message = parsed.messages[0];
  assert.equal(message.timeToken,'1796997370935');
  assert.equal(message.receivedTime,'1796997370299');
  assert.equal(message.handledTime,'1796997370356');
  assert.equal(message.latencyMs,57);
  assert.equal(message.payload,record);
  assert.equal(message.raw,record);
  assert.equal(message.rawObj,undefined);
  const json = ctx.parseMessagesData('{"timeToken":1796997370935,"receivedTime":1796997370299,"handledTime":1796997370356,"ids":[{"val":"entity-id"}]}');
  assert.equal(json.messages[0].timeToken,1796997370935);
  assert.equal(json.messages[0].rawObj.ids[0].val,'entity-id');
});

test('message status counters normalize booleans and status aliases across text and JSON', () => {
  const records = [
    {handlingStatus:true}, {handlingStatus:false}, {handlingStatus:false,error:'Delivery failed'},
    {handlingStatus:'SUCCESS'}, {handlingStatus:'QUEUED'}, {handlingStatus:'TIMEOUT'}
  ];
  const inputs = [
    records, JSON.stringify(records),
    records.map((record,index) => `Message(timeToken=1796997370935, handlingStatus=${record.handlingStatus}, error=${record.error || ''}, retryCount=${index})`).join('\n')
  ];
  for (const input of inputs) {
    const parsed=ctx.parseMessagesData(input);
    assert.equal(parsed.summary.handledCount,2);
    assert.equal(parsed.summary.pendingCount,2);
    assert.equal(parsed.summary.failedCount,2);
    assert.deepEqual(Array.from(parsed.messages,message=>message.handlingStatus),['HANDLED','PENDING','FAILED','HANDLED','PENDING','FAILED']);
  }
});

test('message handling durations use units at exact thresholds', () => {
  for (const [milliseconds,expected] of [
    [0,'0 ms'],[999,'999 ms'],[1000,'1 s'],[1250,'1.25 s'],[59999,'59.999 s'],
    [60000,'1m 0s'],[1062195,'17m 42s'],[3599999,'59m 59s'],
    [3600000,'1h 0m 0s'],[86399999,'23h 59m 59s'],[86400000,'1d 0h 0m 0s']
  ]) assert.equal(ctx.formatMessageLatency(milliseconds),expected);
  assert.equal(ctx.formatMessageLatency(-1),'N/A');
});

test('message payload wrapping defaults on and persists independently from logcat wrapping', () => {
  const previousDocument=ctx.document,previousStorage=ctx.localStorage;
  const saved=new Map();
  const elements={
    detailsModal:{classList:{add(){}}},modalTitle:{},copyModalBtn:{},
    modalBody:{querySelector(selector){return this.innerHTML.includes(selector.slice(1)) ? {} : null;}},
    messageWrapControl:{},messageWrapCheckbox:{},messagePayloadText:{style:{}},otaRawWrapControl:{}
  };
  ctx.document={getElementById:id=>elements[id]};
  ctx.localStorage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
  try {
    ctx.openModal('Message','<pre id="messagePayloadText">raw</pre>','raw');
    assert.equal(elements.messageWrapControl.hidden,false);
    assert.equal(elements.messageWrapCheckbox.checked,true);
    assert.equal(elements.messagePayloadText.style.whiteSpace,'pre-wrap');
    ctx.setMessagePayloadWrap(false);
    assert.equal(saved.get('75f_ccu_message_payload_wrap'),'false');
    assert.equal(saved.has('75f_ccu_logcat_wrap'),false);
    ctx.openModal('Message','<pre id="messagePayloadText">raw</pre>','raw');
    assert.equal(elements.messageWrapCheckbox.checked,false);
    assert.equal(elements.messagePayloadText.style.whiteSpace,'pre');
    ctx.setMessagePayloadWrap(true);
    ctx.openModal('Message','<pre id="messagePayloadText">raw</pre>','raw');
    assert.equal(elements.messageWrapCheckbox.checked,true);
    ctx.openModal('Other','<pre>other</pre>');
    assert.equal(elements.messageWrapControl.hidden,true);
  } finally {ctx.document=previousDocument;ctx.localStorage=previousStorage;}
});

test('message timezone provenance identifies the entity file and site', () => {
  const previous=ctx.currentParsedDoc;
  try {
    ctx.currentParsedDoc={sections:{Renatus_Entity:{sourceFile:'Renatus_Entity_Writable_20261215.txt',parsed:{entities:[{category:'site',dis:'Test Site',id:'@site-1',tz:'Kolkata',raw:{geoCity:'Hyderabad',geoCountry:'India'}}]}}}};
    const source=ctx.getMessagesTimezoneSource();
    assert.equal(source.source,'Renatus_Entity_Writable_20261215.txt');
    assert.equal(source.siteNames[0],'Test Site');
    assert.equal(source.valid,true);
    assert.equal(source.siteDetails[0].name,'Test Site');
    assert.equal(source.siteDetails[0].id,'@site-1');
    assert.equal(source.siteDetails[0].location,'Hyderabad, India');
    assert.equal(source.siteDetails[0].timezone,ctx.resolveIanaTimezone('Kolkata'));
  } finally {ctx.currentParsedDoc=previous;}
});

test('message timezone icon inspects original site data without redundant banner fields', () => {
  const previous=ctx.currentParsedDoc, previousModal=ctx.openModal;
  const raw='HayStackEntity(id=@site-1, dis=Test <Site>, tz=Kolkata, organization=75F, geoCountry=India, geoCity=Hyderabad)';
  let modal;
  try {
    ctx.currentParsedDoc={sections:{Renatus_Entity:{sourceFile:'Renatus_Entity_Writable_test.txt',parsed:{entities:[
      {category:'equipment',id:'@equip-1'},
      {category:'site',id:'@site-1',dis:'Test <Site>',tz:'Kolkata',rawLine:raw}
    ]}}}};
    const markup=ctx.renderMessagesSiteContext();
    assert.match(markup,/Test &lt;Site&gt;/);
    assert.match(markup,/Timezone: <strong>[^<]+<\/strong> <button[^>]+onclick="openMessagesSiteRaw\(0\)"/);
    assert.doesNotMatch(markup,/Site ID:|Location:|Timestamp timezone:|Timezone field:/);
    assert.match(markup,/color:var\(--accent-teal\);">Renatus_Entity_Writable_test.txt/);
    ctx.openModal=(...args)=>{modal=args;};
    ctx.openMessagesSiteRaw(0);
    assert.equal(modal[0],'Raw site details');
    assert.equal(modal[2],raw);
    assert.match(modal[1],/Test &lt;Site&gt;/);
    assert.match(modal[1],/Renatus_Entity_Writable_test.txt/);
    for (const key of ['tz','dis','organization','geoCountry']) assert.match(modal[1],new RegExp(`>${key}</mark>`));
    assert.doesNotMatch(modal[1],/>geoCity<\/mark>/);
    delete ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[1].rawLine;
    ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[1].raw={tz:'Kolkata',dis:'Site <name>',organization:'75F',geoCountry:'India',description:'tz'};
    ctx.openMessagesSiteRaw(0);
    assert.equal((modal[1].match(/<mark /g)||[]).length,4);
    assert.equal(modal[2],JSON.stringify(ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[1].raw,null,2));
    const haystack='HayStackEntity(Id=site-1, allEntries={@site-1={tz:"Kuala_Lumpur" site geoCity:"Singapore" organization:"SP Kallang HQ" dis:"SP Kallang HQ" geoCountry:"Singapore" description:"dis: not a key organization: neither" }})';
    ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[1].rawLine=haystack;
    ctx.openMessagesSiteRaw(0);
    for (const key of ['tz','dis','organization','geoCountry']) assert.match(modal[1],new RegExp(`>${key}</mark>`));
    assert.equal((modal[1].match(/<mark /g)||[]).length,4);
    assert.equal(modal[2],haystack);
    assert.match(modal[1],/\ngeoCity:/);
    assert.match(modal[1],/&quot;Kuala_Lumpur&quot; \nsite \ngeoCity:/);
    for (const key of ['tz','dis','organization','geoCountry']) assert.match(modal[1],new RegExp(`\\n<mark[^>]*>${key}</mark>`));
    assert.match(modal[1],/description:&quot;dis: not a key organization: neither&quot;/);
  } finally {ctx.currentParsedDoc=previous;ctx.openModal=previousModal;}
});

test('message epochs use the site entity timezone with millisecond precision without mutating source', () => {
  const previous = ctx.currentParsedDoc;
  const epoch = Date.parse('2026-12-15T00:00:00.123Z');
  const original = {timeToken:epoch,receivedTime:String(epoch+1000),handledTime:epoch+2000,raw:'original'};
  try {
    ctx.currentParsedDoc = {sections:{Renatus_Entity:{parsed:{entities:[{category:'site',tz:'Kolkata'}]}}}};
    const formatted = ctx.messagesInSiteTimezone([original])[0];
    assert.equal(formatted.timeTokenFormatted,'2026-12-15 05:30:00.123');
    assert.equal(formatted.receivedTimeFormatted,'2026-12-15 05:30:01.123');
    assert.equal(formatted.handledTimeFormatted,'2026-12-15 05:30:02.123');
    assert.equal(formatted.timeToken,epoch);
    assert.equal(formatted.raw,'original');
    assert.equal(original.timeTokenFormatted,undefined);
    ctx.currentParsedDoc.sections.Renatus_Entity.parsed.entities[0] = {category:'site',raw:{tz:'America/New_York'}};
    assert.equal(ctx.formatMessageSiteTime(epoch,ctx.getMessagesTimezone()),'2026-12-14 19:00:00.123');
    assert.equal(ctx.formatMessageSiteTime(Date.parse('2026-07-15T00:00:00Z'),ctx.getMessagesTimezone()),'2026-07-14 20:00:00.000');
    assert.equal(ctx.formatMessageSiteTime('1797292800','Asia/Kolkata'),'2026-12-15 05:30:00.000');
    assert.equal(ctx.formatMessageSiteTime(String(epoch*1000),'Asia/Kolkata'),'2026-12-15 05:30:00.123');
    assert.equal(ctx.formatMessageSiteTime('N/A','UTC'),'N/A');
    assert.equal(ctx.formatMessageSiteTime('recorded text','UTC'),'recorded text');
  } finally {ctx.currentParsedDoc=previous;}
});

test('message timezone falls back to UTC for absent, invalid or ambiguous sites', () => {
  const previous = ctx.currentParsedDoc;
  try {
    for (const entities of [[],[{category:'site',tz:'invalid'}],[{category:'site',tz:'Asia/Kolkata'},{category:'site',tz:'Asia/Singapore'}]]) {
      ctx.currentParsedDoc = {sections:{Renatus_Entity:{parsed:{entities}}}};
      assert.equal(ctx.getMessagesTimezone(),'UTC');
      assert.equal(ctx.messagesInSiteTimezone([{timeToken:Date.parse('2026-12-15T00:00:00Z')}])[0].timeTokenFormatted,'2026-12-15 00:00:00.000');
    }
    assert.equal(ctx.messagesInSiteTimezone([{timeToken:'N/A',timeTokenFormatted:'2026-12-15 10:00:00'}])[0].timeTokenFormatted,'2026-12-15 10:00:00');
  } finally {ctx.currentParsedDoc=previous;}
});

vm.runInContext(script.slice(scanStart, script.indexOf('\n}', scanStart) + 2), ctx);
const rawStart = script.indexOf('function openOtaAlertRaw(');
vm.runInContext(script.slice(rawStart, script.indexOf('\n}', rawStart) + 2), ctx);
for (const name of ['decodeOtaMetadataName','setOtaDataExpanded','createOtaLogParser','createSensorOtaCollector','sensorAddressKey','formatSensorAddress','otaSensorAddresses','attachOtaSensorTargets','createSensorInfoCollector','renderSensorInfo','createOtaMetadataCollector','attachOtaSensorReports','decodeOtaNodeStatus','attachOtaMetadata','renderOtaMetadata','renderOtaSensorProgress','getOtaWorkspaceLogs','attachOtaLogsToDocument','renderOtaPane','otaRawButton','setOtaRawWrap','showOtaStreamProgress','collapseParsedDataSource']) {
  const start = script.indexOf(`function ${name}(`);
  vm.runInContext(script.slice(start,script.indexOf('\n}',start) + 2),ctx);
}

const errorFormatterStart = script.indexOf('function formatOtaErrorMessage(');
vm.runInContext(script.slice(errorFormatterStart,script.indexOf('\n}',errorFormatterStart) + 2),ctx);
const timestampFormatterStart = script.indexOf('function formatOtaTimestamp(');
vm.runInContext(script.slice(timestampFormatterStart,script.indexOf('\n}',timestampFormatterStart) + 2),ctx);
for (const name of ['getOtaTimestampEvidence','otaTimestampWithRaw','renderResetEvents']) {
  const start = script.indexOf(`function ${name}(`);
  vm.runInContext(script.slice(start,script.indexOf('\n}',start) + 2),ctx);
}

test('OTA transfer and summary timestamps link to their original source records', async () => {
  const start = otaLine(0,'OTA_PROCESS','Starting OTA update for device type IDRO to version 2.0');
  const packet = otaLine(1,'OTA_PROCESS','CM asks for packet 1 of 10');
  const end = otaLine(2,'OTA_PROCESS','CM asks for packet 10 of 10');
  const result = await ctx.scanOtaLogStream(new Blob([[start,packet,end].join('\n')]).stream());
  const session = result.sessions[0];
  const evidence = ctx.getOtaTimestampEvidence(session,'11-12 21:00:02.000');
  assert.equal(evidence.rawRecords.join('\n'),end);
  assert.equal(evidence.rawLineNumbers.join(','),'3');
  const markup = ctx.renderOtaLogProgress([{name:'ota.log',progress:result}]);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'timestamp', &quot;11-12 21:00:00\.000&quot;\)/);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'timestamp', &quot;11-12 21:00:01\.000&quot;\)/);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'timestamp', &quot;11-12 21:00:02\.000&quot;\)/);
  assert.doesNotMatch(ctx.otaTimestampWithRaw('12-01 00:00:00.000',session,0,0),/button/);
  const oldDoc = ctx.currentParsedDoc, oldModal = ctx.openModal;
  let modal;
  ctx.currentParsedDoc = {otaLogs:[{name:'ota.log',progress:result}]};
  ctx.openModal = (...args) => {modal = args;};
  try {
    ctx.openOtaAlertRaw(0,0,'timestamp','11-12 21:00:02.000');
    assert.equal(modal[2],end);
    assert.match(modal[1],/Line 3/);
  } finally {ctx.currentParsedDoc=oldDoc;ctx.openModal=oldModal;}
});

test('repeated sensor node statuses retain raw evidence for the latest transfer timestamp', async () => {
  const first = sensorHeader(1,10,'SENSOR_OTA_IN_PROGRESS');
  const last = sensorHeader(3,10,'SENSOR_OTA_IN_PROGRESS');
  const text = [
    otaMeta(0,16,10),first,
    sensorRow(2,'MY_SENSE','01','SERVER_UPDATE_IN_PROGRESS'),
    last
  ].join('\n');
  const parsed = await ctx.scanOtaLogStream(new Blob([text]).stream());
  const session = parsed.sessions[0];
  assert.equal(session.stageTimes['Device to Sensor'].lastAt,'11-12 21:00:03.000');
  const evidence = ctx.getOtaTimestampEvidence(session,'11-12 21:00:03.000');
  assert.ok(evidence.rawRecords.includes(last));
  assert.ok(evidence.rawLineNumbers.includes(4));
  const markup = ctx.renderOtaTiming(session,0,0);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'timestamp', &quot;11-12 21:00:03\.000&quot;\)/);
});

test('standalone DEVICE REBOOT and CM RESET alerts load without creating OTA attempts', async () => {
  const alert = (second,id,title,startTime) => otaLine(second,'CCU_ALERTS',
    `Creating alert to alerts-service: Alert{id=${id}, mTitle='${title}', equipId='node-entity', mMessage='Reset address:3201 slaveId:0 <details>', startTime=${startTime}, equipName='Site-pcnDevice-3201'}`);
  const first = alert(0,0,'DEVICE REBOOT',100);
  const text = [first,alert(1,20,'DEVICE REBOOT',100),alert(2,21,'CM RESET',200)].join('\n');
  for (const parsed of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
    assert.equal(parsed.found,true);
    assert.equal(parsed.sessions.length,0);
    assert.equal(parsed.resetAlerts.length,2);
    assert.equal(parsed.resetAlerts[0].id,20);
    assert.equal(parsed.resetAlerts[0].rawRecords.length,2);
    assert.equal(parsed.resetAlerts[0].timestamp,'11-12 21:00:00.000');
    const logs = [{name:'reset.log',progress:parsed}];
    const doc = {sections:{}};
    ctx.attachOtaLogsToDocument(doc,logs);
    assert.ok(doc.sections.resetEvents);
    assert.equal(doc.sections.otaCache,undefined);
    assert.equal(doc.sections.seqCache,undefined);
    const markup = ctx.renderResetEvents(logs);
    assert.match(markup,/DEVICE REBOOT/);
    assert.match(markup,/CM RESET/);
    assert.match(markup,/<td>3201<\/td><td>0<\/td>/);
    assert.match(markup,/&lt;details&gt;/);
    assert.match(markup,/openOtaAlertRaw\(0, 0, 'reset', 0\)/);
    const oldDoc=ctx.currentParsedDoc,oldModal=ctx.openModal;
    let modal;
    ctx.currentParsedDoc=doc;ctx.openModal=(...args)=>{modal=args;};
    try {ctx.openOtaAlertRaw(0,0,'reset',0);assert.ok(modal[2].startsWith(first));}
    finally {ctx.currentParsedDoc=oldDoc;ctx.openModal=oldModal;}
  }
});

test('reset alerts without an accepted operation are ignored even with alerts-service', async () => {
  const text = [
    otaLine(0,'CCU_ALERTS','Connected to alerts-service'),
    otaLine(1,'CCU_ALERTS',"Add Alert! Alert{id=1, mTitle='DEVICE REBOOT', mMessage='addr:99', startTime=123}"),
    otaLine(2,'CCU_ALERTS',"Add Alert! Alert{id=2, mTitle='CM RESET', mMessage='CM reset', startTime=124}"),
    otaLine(3,'CCU_ALERTS',"Add Alert! Alert{id=3, mTitle='DEVICE REBOOT', mMessage='addr:100"),
    otaLine(3,'CCU_ALERTS',", TransmissionSpeed: BPSK', startTime=125}"),
    otaLine(4,'CCU_ALERTS',"Updating alert on alerts-service: Alert{id=4, mTitle='CM RESET', mMessage='Creating alert', startTime=126}")
  ].join('\n');
  for (const parsed of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
    assert.equal(parsed.found,false);
    assert.equal(parsed.resetAlerts.length,0);
    assert.equal(parsed.sessions.length,0);
  }
});

test('reset alerts retain creating and expired-event operations but ignore service updates', async () => {
  const alert = (second,operation,title,startTime) => otaLine(second,'CCU_ALERTS',
    `${operation}: Alert{id=20, mTitle='${title}', equipId='node', mMessage='addr:99', startTime=${startTime}}`);
  const created = alert(0,'Creating alert to alerts-service','CM RESET',100);
  const fixed = alert(1,'Fixing expired event alert','CM RESET',100);
  const updated = alert(2,'Updating alert on alerts-service','CM RESET',100);
  const standalone = alert(3,'Fixing expired event alert','DEVICE REBOOT',200);
  const text = [created,fixed,updated,standalone].join('\n');
  for (const parsed of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
    assert.equal(parsed.resetAlerts.length,2);
    assert.deepEqual(Array.from(parsed.resetAlerts[0].rawRecords),[created,fixed]);
    assert.deepEqual(Array.from(parsed.resetAlerts[1].rawRecords),[standalone]);
    assert.equal(parsed.sessions.length,0);
  }
});

test('multiline device reboot alerts preserve every original line in streamed uploads', async () => {
  const lines = [
    otaLine(0,'CCU_ALERTS',"Fixing expired event alert: Alert{id=0, mTitle='DEVICE REBOOT', equipId='node', mMessage='Device reboot info - addr:99"),
    otaLine(0,'CCU_ALERTS',", TransmissionSpeed: BPSK', startTime=123, equipName='Site-controlMote-99'}")
  ];
  const parsed = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
  assert.equal(parsed.sessions.length,0);
  assert.equal(parsed.resetAlerts.length,1);
  assert.equal(parsed.resetAlerts[0].address,'99');
  assert.match(parsed.resetAlerts[0].message,/TransmissionSpeed: BPSK/);
  assert.equal(parsed.resetAlerts[0].rawRecords.join('\n'),lines.join('\n'));
});

test('OTA timestamps use theme-aware highlighting without highlighting missing values', () => {
  assert.match(ctx.formatOtaTimestamp('12-05 20:16:27.655'),/class="ota-timestamp"[^>]*color:var\(--accent-primary\)[^>]*>12-05 20:16:27\.655<\/span>/);
  assert.equal(ctx.formatOtaTimestamp(null),'Not recorded');
  assert.equal(ctx.formatOtaTimestamp(''),'Not recorded');
  assert.ok(ctx.formatOtaTimestamp('<time>').includes('&lt;time&gt;'));
});
const attemptExpansionStart = script.indexOf('function setOtaAttemptExpanded(');
vm.runInContext(script.slice(attemptExpansionStart,script.indexOf('\n}',attemptExpansionStart) + 2),ctx);

test('individual OTA expansion controls toggle only their attempt and all its nested sections', () => {
  const nested = [{open:false},{open:true}];
  const otherAttempt = {open:true};
  const attempt = {open:true,querySelectorAll(selector) {assert.equal(selector,'details');return nested;}};
  const button = {closest(selector) {assert.equal(selector,'details');return attempt;}};
  ctx.setOtaAttemptExpanded(button,false);
  assert.equal(attempt.open,false);
  assert.ok(nested.every(section=>!section.open));
  assert.equal(otherAttempt.open,true);
  ctx.setOtaAttemptExpanded(button,true);
  assert.equal(attempt.open,true);
  assert.ok(nested.every(section=>section.open));
  for (const kind of ['firmware','sequence']) {
    const markup = ctx.renderOtaLogProgress([{name:'ota.log',progress:{sessions:[{kind,history:[],stageTimes:{}}]}}],kind);
    const summary = markup.split('<details open')[1].split('</summary>')[0];
    assert.match(summary,/event\.stopPropagation\(\); event\.preventDefault\(\); setOtaAttemptExpanded\(this,true\)/);
    assert.match(summary,/setOtaAttemptExpanded\(this,false\)/);
    assert.match(summary,/margin-left:auto; flex-shrink:0; white-space:nowrap/);
    assert.match(summary,/class="ota-attempt-actions"/);
    assert.match(summary,/aria-label="View OTA progress graph"[^>]*><svg width="16" height="16"/);
    assert.match(summary,/>Expand<\/button>[\s\S]*>Collapse<\/button>[\s\S]*>Top<\/a>[\s\S]*aria-label="View OTA progress graph"/);
    assert.match(summary,/event\.preventDefault\(\); navigateOtaData/);
    assert.match(summary,/event\.preventDefault\(\); openOtaProgressChart/);
  }
});

test('OTA failures put the reason below bracketed log context without changing raw data', () => {
  const message = '[UPDATE] [FAILED] [Node Address:3201] Skipping sequence update due to RF Signal Dead';
  const formatted = '[UPDATE] [FAILED] [Node Address:3201]<br>Skipping sequence update due to RF Signal Dead';
  assert.equal(ctx.formatOtaErrorMessage(message),formatted);
  assert.equal(ctx.formatOtaErrorMessage('Plain failure'),'Plain failure');
  assert.equal(ctx.formatOtaErrorMessage('[UPDATE] [FAILED]'),'[UPDATE] [FAILED]');
  assert.equal(ctx.formatOtaErrorMessage('[FAILED] <script>bad</script>'),'[FAILED]<br>&lt;script&gt;bad&lt;/script&gt;');
  const session = {kind:'sequence',history:[],stageTimes:{},outcome:'Failed',errors:[{message,lineNumber:1}]};
  const markup = ctx.renderOtaLogProgress([{name:'ota.log',progress:{sessions:[session]}}],'sequence');
  assert.equal(markup.split(formatted).length - 1,2);
  assert.equal(session.errors[0].message,message);
});

const otaLine = (second, tag, body, thread = 1) => `11-12 21:00:${String(second).padStart(2,'0')}.000 1 ${thread} I ${tag}: ${body}`;
const otaMeta = (second, type, address, extra = {}) => otaLine(second,'CCU_SERIAL',JSON.stringify({
  messageType:'CCU_TO_CM_OVER_USB_FIRMWARE_METADATA',lwMeshAddress:address,
  metadata:{deviceType:type,majorVersion:2,minorVersion:1,lengthInBytes:320,...extra}
}));
const sensorHeader = (second, address, state, thread = 1) =>
  otaLine(second,'CCU_SENSOR_OTA',`Sensor OTA Update - Address: ${address}, Status: NODE_OTA_STATE_${state}`,thread);
const sensorRow = (second, type, address, state, {thread = 1, version = '2 1', error = 'NODE_STATUS_VALUE_FW_OTA_FAIL_REBOOT_INTERRUPTION', packet = 4} = {}) =>
  otaLine(second,'CCU_SENSOR_OTA',`Sensor Address: ${address}, Server Type: ${type}, Server Ota status: SERVER_OTA_STATE_${state}, Sequence number: ${packet}Node ota error code: ${error}Firmware version: major ${version}`,thread);

const sensorInfoLines = (second, host, {address = '01', type = '16', connection = '1', version = '2.1', serial = '0000ab12', thread = 1, bare = false} = {}) => [
  otaLine(second,'CCU_SENSOR_OTA',`Sensor Info for - Address: ${host}`,thread),
  otaLine(second,'CCU_SENSOR_OTA',`Sensor Address: ${address}`,thread),
  ...[`Sensor Type : ${type}`,`Sensor connection : ${connection}`,`Sensor version : ${version}`,`Sensor serial number : ${serial}`]
    .map(body => bare ? body : otaLine(second,'CCU_SENSOR_OTA',body,thread))
];

test('routine Sensor Info loads independently without creating OTA attempts and preserves raw fields', async () => {
  const lines = ['unrelated logcat',...sensorInfoLines(0,10,{bare:true})];
  const parsed = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
  assert.equal(parsed.found,true);
  assert.equal(parsed.sessions.length,0);
  assert.equal(parsed.sensorInfo.length,1);
  const sensor = parsed.sensorInfo[0];
  assert.equal(sensor.address,'10');
  assert.equal(sensor.sensorAddress,'01');
  assert.equal(sensor.typeCode,'16');
  assert.equal(sensor.observations[0].serialNumber,'0000ab12');
  assert.equal(sensor.observations[0].connection,'1');
  assert.equal(sensor.observations[0].version,'2.1');
  assert.deepEqual(Array.from(sensor.observations[0].rawLineNumbers),[2,3,4,5,6,7]);
  const logs = [{name:'normal.log',progress:parsed}];
  const doc = {sections:{}};
  ctx.attachOtaLogsToDocument(doc,logs);
  assert.ok(doc.sections.sensorDiagnostics);
  assert.equal(doc.sections.otaCache,undefined);
  assert.equal(doc.sections.seqCache,undefined);
  assert.equal(ctx.renderOtaLogProgress(logs),'');
  const markup = ctx.renderSensorInfo(logs);
  assert.match(markup,/MySense \(16\)/);
  assert.match(markup,/0000ab12/);
  assert.match(markup,/Connection \(recorded\)/);
  assert.match(markup,/do not establish OTA success/);
  assert.match(markup,/openOtaAlertRaw\(0, 0, 'sensorInfo', 0\)/);
  ctx.currentParsedDoc = doc;
  const original = ctx.openModal;
  let modal;
  ctx.openModal = (...args) => {modal = args;};
  try {
    ctx.openOtaAlertRaw(0,0,'sensorInfo',0);
    assert.equal(modal[2],lines.slice(1).join('\n'));
    assert.match(modal[1],/Lines 2 to 7/);
  } finally {ctx.openModal = original;ctx.currentParsedDoc = null;}
});

test('Sensor Info tracks changed connection, firmware and serial independently, collapsing identical reports', async () => {
  const parsed = await ctx.scanOtaLogStream(new Blob([[
    ...sensorInfoLines(0,10),
    ...sensorInfoLines(1,10),
    ...sensorInfoLines(2,10,{connection:'0'}),
    ...sensorInfoLines(3,10,{connection:'0',version:'2.2'}),
    ...sensorInfoLines(4,10,{connection:'0',version:'2.2',serial:'000000ff'})
  ].join('\n')]).stream());
  const states = parsed.sensorInfo[0].observations;
  assert.equal(states.length,4);
  assert.equal(states[0].reports,2);
  assert.equal(states[0].firstSeen,'11-12 21:00:00.000');
  assert.equal(states[0].lastSeen,'11-12 21:00:01.000');
  assert.equal(states[0].rawRecords.length,6);
  assert.match(states[0].rawRecords[0],/21:00:01/);
  assert.equal(states[1].connection,'0');
  assert.equal(states[2].version,'2.2');
  assert.equal(states[3].serialNumber,'000000ff');
  assert.match(ctx.renderSensorInfo([{name:'normal.log',progress:parsed}]),/Sensor Info history \(4 recorded states\)/);
});

test('Sensor Info stays distinct by host and hardware type with interleaved threads, unknown types and partial records', () => {
  const a = sensorInfoLines(0,10,{thread:11,type:'13',serial:'<original>'});
  const b = sensorInfoLines(1,20,{thread:22,type:'20'});
  const lines = a.flatMap((line,index) => [line,b[index]]);
  lines.push(...sensorInfoLines(2,10,{type:'250'}));
  lines.push(otaLine(3,'CCU_SENSOR_OTA','Sensor Info for - Address: 30'),otaLine(3,'CCU_SENSOR_OTA','Sensor Address: 02'));
  const parsed = ctx.parseOtaLogProgress(lines.join('\n'));
  assert.equal(parsed.sessions.length,0);
  assert.equal(parsed.sensorInfo.length,4);
  assert.equal(parsed.sensorInfo.find(sensor => sensor.address === '20').typeCode,'20');
  const markup = ctx.renderSensorInfo([{name:'normal.log',progress:parsed}]);
  assert.match(markup,/VeroSense/);
  assert.match(markup,/250/);
  assert.match(markup,/&lt;original&gt;/);
  assert.match(markup,/Not recorded/);
});

test('Sensor Info is linked to ordinary host OTA and target sensor OTA without implying installation success', () => {
  const parsed = ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,10),
    otaMeta(1,10,10),
    ...sensorInfoLines(2,10,{version:'2.2'}),
    otaMeta(3,16,10),
    ...sensorInfoLines(4,10,{version:'2.3'}),
    ...sensorInfoLines(4,10,{type:'20',address:'02'})
  ].join('\n'));
  assert.equal(parsed.sessions.length,2);
  assert.ok(parsed.sessions.every(session => session.outcome === 'Not recorded'));
  const markup = ctx.renderOtaLogProgress([{name:'mixed.log',progress:parsed}]);
  assert.equal((markup.match(/Related Sensor Info/g) || []).length,1);
  const second = markup.slice(markup.indexOf('id="otaAttempt-0-1"'));
  assert.match(second,/MySense/);
  assert.doesNotMatch(second,/VeroSense \(20\)/);
  assert.match(second,/2.3/);
  assert.match(second,/Independent reports across the source log/);
});

test('sensor OTA combines packet history and source-wide connection changes with exact raw links', () => {
  const parsed=ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,7906,{address:'0b',type:'20',connection:'1',serial:'sensor-original'}),
    otaMeta(1,20,7906),
    sensorHeader(2,7906,'SENSOR_OTA_IN_PROGRESS'),
    sensorRow(2,'VEROSENSE','0B','SERVER_UPDATE_IN_PROGRESS',{packet:12}),
    ...sensorInfoLines(4,7906,{address:'0b',type:'20',connection:'0',serial:'sensor-original'}),
    ...sensorInfoLines(5,7906,{address:'0b',type:'16',serial:'wrong-family'}),
    ...sensorInfoLines(6,7905,{address:'0b',type:'20',serial:'wrong-host'}),
    ...sensorInfoLines(7,7906,{address:'0b',type:'20',connection:'2',serial:'sensor-original'}),
    ...sensorInfoLines(8,7906,{address:'0b',type:'20',connection:'1',serial:'sensor-recovered'}),
    ...sensorInfoLines(9,7906,{address:'0c',type:'20',connection:'0',serial:'late-discovery'})
  ].join('\n'));
  const session=parsed.sessions[0];
  const logs=[{name:'combined.log',progress:parsed}];
  const original=JSON.stringify(parsed);
  const timeline=ctx.renderSensorTimeline(session,session.sensors[0],logs,0,0);
  assert.match(timeline,/<details open/);
  assert.match(timeline,/Sensor timeline \(5\)/);
  assert.match(timeline,/2 disconnect observation\(s\)/);
  assert.equal((timeline.match(/class="sensor-disconnect-row"/g)||[]).length,2);
  assert.match(timeline,/Sensor Info \(independent\)/);
  assert.match(timeline,/does not establish OTA success or the cause/);
  assert.match(timeline,/Packet/);
  assert.match(timeline,/0 \(Disconnected\)/);
  assert.match(timeline,/2 \(Disconnect hold\)/);
  assert.match(timeline,/sensor-recovered/);
  assert.doesNotMatch(timeline,/wrong-family|wrong-host|late-discovery/);
  const times=[...timeline.matchAll(/<tr(?: class="sensor-disconnect-row")?><td>[\s\S]*?<\/td><td>(?:OTA|Sensor Info \(independent\))<\/td>/g)]
    .map(match=>match[0].match(/11-12 21:00:\d{2}\.000/)[0]);
  assert.deepEqual(times,[
    '11-12 21:00:00.000','11-12 21:00:02.000','11-12 21:00:04.000',
    '11-12 21:00:07.000','11-12 21:00:08.000'
  ]);
  const infoIndex=parsed.sensorInfo.findIndex(info=>info.address==='7906'&&info.typeCode==='20'&&info.sensorAddress==='0b');
  assert.ok(timeline.includes(`openOtaAlertRaw(0, ${infoIndex}, 'sensorInfoFirst', 1)`));
  const markup=ctx.renderOtaLogProgress(logs);
  assert.doesNotMatch(markup,/Related Sensor Info/);
  assert.match(markup,/late-discovery/);
  assert.equal(JSON.stringify(parsed),original);
});

test('Sensor Info highlights disconnected and disconnect-hold rows even after recovery', () => {
  const parsed=ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,10,{connection:'0'}),
    ...sensorInfoLines(1,10,{connection:'2'}),
    ...sensorInfoLines(2,10,{connection:'1'})
  ].join('\n'));
  const markup=ctx.renderSensorInfo([{name:'sensor.log',progress:parsed}]);
  assert.match(markup,/Disconnect observed/);
  assert.match(markup,/<details open><summary>Sensor Info history/);
  assert.equal((markup.match(/class="sensor-disconnect-row"/g)||[]).length,2);
  assert.match(markup,/<tr class="sensor-disconnect-row"><td>0 \(Disconnected\)/);
  assert.match(markup,/<tr class="sensor-disconnect-row"><td>2 \(Disconnect hold\)/);
  assert.doesNotMatch(markup,/<tr class="sensor-disconnect-row"><td>1 \(Connected\)/);
  assert.match(html,/\.data-table tr\.sensor-disconnect-row > td\s*\{[^}]*background:/);
});

test('untagged Sensor Info fields separated by unrelated log lines do not attach to an older sensor', async () => {
  const parsed = await ctx.scanOtaLogStream(new Blob([[
    otaLine(0,'CCU_SENSOR_OTA','Sensor Info for - Address: 10'),
    otaLine(0,'CCU_SENSOR_OTA','Sensor Address: 01'),
    'unrelated message',
    'Sensor version : 9.9'
  ].join('\n')]).stream());
  assert.equal(parsed.sensorInfo[0].observations[0].version,undefined);
});

test('Device to Sensor has independent stage timing, packet history and sensor addresses from multiline OTA diagnostics', async () => {
  const parsed = await ctx.scanOtaLogStream(new Blob([[
    otaMeta(0,13,5902),
    sensorHeader(1,5902,'IMAGE_RECEIVED'),
    sensorHeader(2,5902,'SENSOR_OTA_IN_PROGRESS'),
    otaLine(2,'CCU_SENSOR_OTA','Sensor Address: 0a, Server Type: WIRED_POR_MULTISENSOR, Server Ota status: SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS,'),
    'Sequence number: 12',
    'Node ota error code: NODE_STATUS_VALUE_FW_OTA_FAIL_REBOOT_INTERRUPTION',
    'Firmware version: major 1 80',
    sensorHeader(3,5902,'SENSOR_OTA_IN_PROGRESS'),
    sensorRow(3,'WIRED_POR_MULTISENSOR','0A','SERVER_UPDATE_IN_PROGRESS',{packet:20}),
    sensorHeader(4,5902,'ALL_SENSORS_OTA_DONE'),
    sensorRow(4,'WIRED_POR_MULTISENSOR','0a','SERVER_UPDATE_PASS')
  ].join('\n')]).stream());
  const session = parsed.sessions[0];
  assert.equal(session.sensors.length,1);
  assert.equal(session.sensors[0].address,'0a');
  assert.equal(session.sensors[0].history.length,3);
  assert.equal(session.sensors[0].history[0].packet,12);
  assert.equal(session.sensors[0].history[1].packet,20);
  assert.equal(session.sensors[0].startedAt,'11-12 21:00:02.000');
  assert.equal(session.sensors[0].endedAt,'11-12 21:00:04.000');
  assert.equal(session.stageTimes['CM to Device'].endedAt,'11-12 21:00:01.000');
  assert.equal(session.stageTimes['Device to Sensor'].startedAt,'11-12 21:00:02.000');
  assert.equal(session.stageTimes['Device to Sensor'].endedAt,'11-12 21:00:04.000');
  assert.match(session.sensors[0].rawRecords.join('\n'),/Sequence number: 12/);
  const markup = ctx.renderOtaLogProgress([{name:'sensors.log',progress:parsed}]);
  assert.match(markup,/Host node: 5902/);
  assert.match(markup,/Sensor addresses: Hex: 0a \| Dec: 10/);
  assert.match(markup,/<th>Node Addr<\/th><th>Sensor Addr<\/th>/);
  assert.match(markup,/<td>Device to Sensor<\/td><td>Per-sensor status below/);
  assert.match(markup,/Sensor timeline \(3\)/);
  assert.ok(markup.indexOf('<td>CCU to CM') < markup.indexOf('<td>CM to Device'));
  assert.ok(markup.indexOf('<td>CM to Device') < markup.indexOf('<td>Device to Sensor'));
  assert.equal(session.history.length,0);
});

test('sensor addresses and serials can come from independent diagnostics without inventing OTA status', () => {
  const parsed = ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,10,{type:'13',address:'0a',serial:'000000aa'}),
    ...sensorInfoLines(0,20,{type:'13',address:'0b'}),
    ...sensorInfoLines(0,10,{type:'16',address:'0c'}),
    otaMeta(1,13,10),
    otaMeta(3,13,20),
    ...sensorInfoLines(4,10,{type:'13',address:'0d'})
  ].join('\n'));
  const session = parsed.sessions[0];
  assert.equal(session.sensorTargets.length,2);
  const markup = ctx.renderOtaLogProgress([{name:'sensors.log',progress:parsed}]);
  const attempt = markup.slice(markup.indexOf('id="otaAttempt-0-0"'),markup.indexOf('id="otaAttempt-0-1"'));
  assert.match(attempt,/Hex: 0a \| Dec: 10/);
  assert.match(attempt,/000000aa/);
  assert.match(attempt,/OTA status not recorded \(address from Sensor Info\)/);
  assert.doesNotMatch(attempt,/0b \(hex|0c \(hex/);
  assert.equal(session.outcome,'Not recorded');
  const merged = ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,10,{type:'13',address:'0a',serial:'000000aa'}),
    otaMeta(1,13,10),
    sensorHeader(2,10,'ALL_SENSORS_OTA_DONE'),
    sensorRow(2,'WIRED_POR_MULTISENSOR','0A','SERVER_UPDATE_PASS')
  ].join('\n')).sessions[0];
  assert.equal(merged.sensors[0].serialNumber,'000000aa');
  assert.equal((ctx.renderOtaSensorProgress(merged,0,0).match(/000000aa/g) || []).length,1);
});

test('firmware metadata timestamp and raw icon are adjacent in its summary without a duplicate timestamp row', () => {
  const session = ctx.parseOtaLogProgress(otaMeta(0,13,10)).sessions[0];
  const markup = ctx.renderOtaMetadata(session,2,3);
  const summary = markup.slice(0,markup.indexOf('</summary>'));
  assert.match(summary,/<\/button> <span[^>]*>11-12 21:00:00\.000<\/span>/);
  assert.match(summary,/openOtaAlertRaw\(2, 3, 'metadata', 0\)/);
  assert.match(summary,/event\.stopPropagation\(\); event\.preventDefault\(\);/);
  assert.equal((markup.match(/11-12 21:00:00\.000/g) || []).length,1);
  assert.equal((markup.match(/openOtaAlertRaw/g) || []).length,1);
  const repeated = ctx.renderOtaMetadata({...session,metadata:[...session.metadata,{...session.metadata[0],timestamp:'11-12 21:01:00.000'}]},2,3);
  assert.equal((repeated.match(/11-12 21:00:00\.000/g) || []).length,1);
  assert.equal((repeated.match(/11-12 21:01:00\.000/g) || []).length,1);
  assert.match(repeated,/openOtaAlertRaw\(2, 3, 'metadata', 1\)/);
  const outerSummary = repeated.slice(0,repeated.indexOf('</summary>'));
  assert.doesNotMatch(outerSummary,/openOtaAlertRaw|21:00:00/);
  for (const [index,time] of [[0,'21:00:00'],[1,'21:01:00']]) {
    const messageSummary = repeated.split(`<summary>Message ${index + 1} &bull; `)[1]?.split('</summary>')[0];
    assert.ok(messageSummary);
    assert.ok(messageSummary.includes(`openOtaAlertRaw(2, 3, 'metadata', ${index})`));
    assert.ok(messageSummary.includes(`</button> ${ctx.formatOtaTimestamp(`11-12 ${time}.000`)}`));
  }
  assert.doesNotMatch(repeated,/raw logcat in metadata header/);
});

test('OTA names decode byte arrays and hex while preserving ordinary names and raw metadata', () => {
  for (const name of [[82,111,111,109,0,65],'[82,111,111,109,0]','52 6f 6f 6d 00','0x52 0x6f 0x6f 0x6d 0x00']) {
    assert.equal(ctx.decodeOtaMetadataName(name),'Room');
    const metadata = {name};
    const original = JSON.stringify(metadata);
    const markup = ctx.renderOtaMetadata({metadata:[{timestamp:'now',data:{metadata}}]},0,0);
    assert.match(markup,/Room<\/td>/);
    assert.equal(JSON.stringify(metadata),original);
  }
  assert.equal(ctx.decodeOtaMetadataName('ENV Chamber Seq - PCN_v7'),'ENV Chamber Seq - PCN_v7');
  assert.equal(ctx.decodeOtaMetadataName([256]),'[256]');
  assert.equal(ctx.decodeOtaMetadataName([-61,-87,0]),'\u00e9');
});

test('OTA bulk controls expand and collapse every nested section in their own workspace', () => {
  const sections = [{open:false},{open:true},{open:false}];
  const button = {closest(selector) {
    assert.equal(selector,'[data-ota-workspace]');
    return {querySelectorAll(selector) {assert.equal(selector,'details');return sections;}};
  }};
  ctx.setOtaDataExpanded(button,true);
  assert.ok(sections.every(section => section.open));
  ctx.setOtaDataExpanded(button,false);
  assert.ok(sections.every(section => !section.open));
  for (const kind of ['firmware','sequence']) {
    const markup = ctx.renderOtaLogProgress([{name:'ota.log',progress:{sessions:[{kind,history:[],stageTimes:{}}]}}],kind);
    assert.match(markup,/data-ota-workspace/);
    assert.match(markup,/setOtaDataExpanded\(this,true\)/);
    assert.match(markup,/setOtaDataExpanded\(this,false\)/);
    assert.match(markup,/View all OTA progress<\/button>\s*<button[^>]*setOtaDataExpanded\(this,true\)[^>]*>Expand all<\/button>\s*<button[^>]*setOtaDataExpanded\(this,false\)/);
    assert.match(markup,/<details open[^>]*id="otaAttempt-0-0"/);
  }
});

test('diagnostic timestamps have exactly one raw icon linked to the specific status record', () => {
  const timestamp = '12-05 20:19:29.015';
  const markup = ctx.renderOtaTiming({stageTimes:{},statuses:[{
    timestamp,code:'SEQ_SUCCEEDED',message:'Sequence OTA update completed for Node: 3201',
    raw:`${timestamp} 1 1 I OTA_PROCESS: Sequence OTA update completed for Node: 3201`,lineNumber:806981
  }]},0,0);
  const diagnostic = markup.split('<summary>OTA diagnostic status timeline')[1];
  assert.equal((diagnostic.match(/openOtaAlertRaw/g) || []).length,1);
  assert.match(diagnostic,/openOtaAlertRaw\(0, 0, 'status', 0\)/);
  assert.match(diagnostic,/class="ota-timestamp"/);
});

test('OTA timeline interleaves alerts and reboots chronologically while retaining original raw indexes', () => {
  const session = {stageTimes:{},
    alerts:[
      {id:2,title:'SEQUENCE DOWNLOAD COMPLETE',timestamp:'12-05 20:19:29.047',lineNumber:30,message:'Done'},
      {id:1,title:'SEQUENCE DOWNLOAD STARTED',timestamp:'12-05 20:16:27.675',lineNumber:10,message:'Start'}
    ],
    reboots:[{timestamp:'12-05 20:19:28.990',lineNumber:20,message:'SN reboot packet',code:'NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL',firmwareVersion:'106.2'}]
  };
  const markup = ctx.renderOtaTiming(session,2,3);
  assert.match(markup,/<strong>OTA timeline<\/strong>/);
  assert.ok(markup.indexOf('SEQUENCE DOWNLOAD STARTED') < markup.indexOf('SN reboot packet'));
  assert.ok(markup.indexOf('SN reboot packet') < markup.indexOf('SEQUENCE DOWNLOAD COMPLETE'));
  assert.ok(markup.indexOf("openOtaAlertRaw(2, 3, 'alert', 1)") < markup.indexOf("openOtaAlertRaw(2, 3, 'reboot', 0)"));
  assert.doesNotMatch(markup,/Post-OTA reboot messages|<strong>OTA alerts/);
});

test('reboot timeline includes recorded node and slave IDs without inferring an SN slave ID', () => {
  for (const serverId of [undefined,null,0,100]) {
    const session = {stageTimes:{},serverId:100,reboots:[{
      timestamp:'12-06 20:28:26.533',address:'3201',serverId,message:'SN reboot packet; nodeStatus: 3'
    }]};
    const markup = ctx.renderOtaTiming(session);
    assert.match(markup,/Reboot Alert: Node address: 3201;/);
    if (serverId === undefined || serverId === null) assert.doesNotMatch(markup,/Slave ID:/);
    else assert.ok(markup.includes(`Slave ID: ${serverId};`));
  }
});

test('reboot timeline wraps messages without appending duplicate decoded fields', () => {
  const session = {stageTimes:{},reboots:[{
    timestamp:'12-06 18:59:45.953',lineNumber:10,message:'SN reboot packet',
    code:'NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL',firmwareVersion:'106.2'
  }]};
  const markup = ctx.renderOtaTiming(session);
  assert.doesNotMatch(markup,/<li>|Reported firmware:|NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL/);
  assert.match(markup,/table-layout:fixed; width:100%; min-width:720px/);
  assert.match(markup,/<td style="white-space:normal; overflow-wrap:anywhere;">Reboot Alert:/);
  assert.match(markup,/<td style="white-space:nowrap;">Line 10<\/td>/);
  assert.match(markup,/Reboot Alert: SN reboot packet/);
});

test('OTA evidence raw icons precede timestamps rather than variable-length messages', () => {
  const session = {
    stageTimes:{},
    alerts:[{id:1,title:'Alert',timestamp:'alert-time',message:'Alert message',lineNumber:2}],
    reboots:[{timestamp:'reboot-time',message:'Long reboot message',lineNumber:3}],
    statuses:[{timestamp:'status-time',message:'Status message',lineNumber:4}]
  };
  const markup = ctx.renderOtaTiming(session,2,3);
  for (const [kind,time] of [['alert','alert-time'],['reboot','reboot-time'],['status','status-time']]) {
    assert.match(markup,new RegExp(`openOtaAlertRaw\\(2, 3, '${kind}', 0\\)[^]*?</button> <span[^>]*>${time}</span>`));
  }
  assert.doesNotMatch(markup,/<th>Raw<\/th>/);
});

test('all component and hardware firmware enum values resolve without conflating their different ordinals', () => {
  const hardware = ['WIRELESS_RTH','SMART_NODE','CONTROL_MOTE','SMART_STAT','SMART_STAT_REMOTE','SMART_LITE',
    'SMART_STAT_BACK','HYPERSTAT','HELIONODE','HYPERSTAT_SPLIT','CONNECT_MODULE','HYPERSTAT_INTERFACE_BOARD',
    'MY_STAT','WIRED_MULTISENSOR','SMART_NODE2','WIRELESS_MULTISENSOR','MYSENSE','IDROCORE','IDROCORE_COM','MYSTAT_SPLIT','VEROSENSE'];
  for (const [ordinal,name] of hardware.entries()) {
    const type = `FIRMWARE_DEVICE_${name}`;
    assert.ok(ctx.resolveOtaFirmwareType(type),type);
    assert.equal(ctx.resolveOtaFirmwareType(ordinal,'device').enumConst,ctx.resolveOtaFirmwareType(type).enumConst);
    const session = ctx.parseOtaLogProgress(otaMeta(0,type,10)).sessions[0];
    assert.equal(session.metadata.length,1,type);
    assert.equal(session.target,ctx.resolveOtaFirmwareType(type).enumConst);
  }
  for (let type=0;type<=20;type++) {
    const session = ctx.parseOtaLogProgress(otaMeta(0,type,10)).sessions[0];
    assert.equal(session.target,ctx.resolveOtaFirmwareType(type).enumConst);
  }
  assert.equal(ctx.resolveOtaFirmwareType(7).enumConst,'DUMMY_DEVICE_TYPE');
  assert.equal(ctx.resolveOtaFirmwareType(7,'device').enumConst,'HYPER_STAT_DEVICE_TYPE');
  assert.equal(ctx.getOtaDeviceInfo(19).enumConst,'MYSTAT_SPLIT_DEVICE_TYPE');
  assert.equal(ctx.getOtaDeviceInfo(20).enumConst,'VEROSENSE');
  assert.equal(ctx.getOtaDeviceInfo(21).enumConst,'CONNECT_MODULE_SEQUENCE_TYPE');
  assert.equal(ctx.parseOtaLogProgress(otaMeta(0,250,10)).sessions[0].target,'250');
});

test('wired, wireless, MySense and VeroSense OTA retain every sensor and do not count default error fields as failures', async () => {
  for (const [type,name] of [[13,'WIRED_POR_MULTISENSOR'],[15,'WIRELESS_MULTISENSOR'],[16,'MY_SENSE'],[20,'VEROSENSE']]) {
    const lines = [
      otaMeta(0,type,10),
      sensorHeader(1,10,'SENSOR_OTA_IN_PROGRESS'),
      sensorRow(1,name,'01','SERVER_UPDATE_IN_PROGRESS'),
      sensorRow(1,name,'02','SERVER_UPDATE_IN_PROGRESS'),
      sensorHeader(2,10,'ALL_SENSORS_OTA_DONE'),
      sensorRow(2,name,'01','SERVER_UPDATE_PASS'),
      sensorRow(2,name,'02','SERVER_UPDATE_PASS')
    ];
    const parsed = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
    const session = parsed.sessions[0];
    assert.equal(parsed.sessions.length,1,name);
    assert.equal(session.sensors.length,2,name);
    assert.equal(session.errors.length,0,name);
    assert.equal(session.outcome,'Completed',name);
    assert.equal(session.endSource,'All reported target sensors passed');
    const markup = ctx.renderOtaLogProgress([{name:'sensors.log',progress:parsed}]);
    assert.ok(markup.indexOf('Firmware metadata') < markup.indexOf('Device to Sensor'));
    assert.match(markup,/no percentage is inferred/);
    assert.match(markup,/openOtaAlertRaw\(0, 0, 'sensor', 1\)/);
    assert.doesNotMatch(markup,/No firmware metadata|Latest event|Last recorded progress|<progress/);
  }
});

test('sensor failure, partial completion, disconnection and mismatched versions cannot be hidden by host success', () => {
  for (const [state,version,expected] of [
    ['SERVER_OTA_FAIL','2 1','Failed'],
    ['SERVER_UPDATE_IN_PROGRESS','2 1','Not recorded'],
    ['SERVER_UPDATE_PASS','1 9','Conflicting evidence']
  ]) {
    const session = ctx.parseOtaLogProgress([
      otaMeta(0,16,10),
      otaLine(1,'CCU_OTA_PROCESS','updateOtaStatusPoint updated 10 : NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL'),
      sensorHeader(2,10,'ALL_SENSORS_OTA_DONE'),
      sensorRow(2,'MY_SENSE','01','SERVER_UPDATE_PASS'),
      sensorRow(2,'MY_SENSE','02',state,{version,error:'NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_VERIFICATION'})
    ].join('\n')).sessions[0];
    assert.equal(session.outcome,expected,state);
    if (expected === 'Failed') assert.match(session.errors[0].message,/02.*IMAGE_VERIFICATION/);
  }
  const disconnected = ctx.parseOtaLogProgress([
    otaMeta(0,20,10),sensorHeader(1,10,'ALL_SENSORS_DISCONNECTED')
  ].join('\n')).sessions[0];
  assert.equal(disconnected.outcome,'Failed');
  assert.match(disconnected.errors[0].message,/All sensors disconnected/);
});

test('interleaved sensor hosts and sensor families in partial logs stay independent', async () => {
  const parsed = await ctx.scanOtaLogStream(new Blob([[
    sensorHeader(1,10,'ALL_SENSORS_OTA_DONE',11),
    sensorHeader(1,20,'SENSOR_OTA_IN_PROGRESS',22),
    sensorRow(1,'MY_SENSE','01','SERVER_UPDATE_PASS',{thread:11}),
    sensorRow(1,'WIRELESS_MULTISENSOR','01','SERVER_UPDATE_IN_PROGRESS',{thread:22}),
    sensorRow(1,'WIRED_POR_MULTISENSOR','02','SERVER_UPDATE_PASS',{thread:11}),
    sensorRow(1,'FUTURE_SENSOR','03','SERVER_OTA_FAIL',{thread:11})
  ].join('\n')]).stream());
  assert.equal(parsed.sessions.length,4);
  assert.equal(parsed.sessions.find(session => session.target === 'MySense').outcome,'Completed');
  assert.equal(parsed.sessions.find(session => session.target === 'WIRED_MULTI_SENSOR_V2').outcome,'Completed');
  assert.equal(parsed.sessions.find(session => session.address === '20').outcome,'Not recorded');
  assert.equal(parsed.sessions.find(session => session.target === 'FUTURE_SENSOR').outcome,'Failed');
});

test('sensor target families and same-node retries do not inherit another sensor result', () => {
  const parsed = ctx.parseOtaLogProgress([
    otaLine(0,'OTA_PROCESS','Starting OTA update for device type MySense to version 2.1'),
    otaLine(0,'OTA_PROCESS','Starting to update device with address 10'),
    sensorHeader(1,10,'ALL_SENSORS_OTA_DONE'),
    sensorRow(1,'MY_SENSE','01','SERVER_OTA_FAIL'),
    sensorRow(1,'WIRED_POR_MULTISENSOR','02','SERVER_UPDATE_PASS'),
    otaLine(2,'OTA_PROCESS','Starting OTA update for device type MySense to version 2.1'),
    otaLine(2,'OTA_PROCESS','Starting to update device with address 10'),
    sensorHeader(3,10,'ALL_SENSORS_OTA_DONE'),
    sensorRow(3,'MY_SENSE','01','SERVER_UPDATE_PASS')
  ].join('\n'));
  assert.equal(parsed.sessions.length,2);
  assert.equal(parsed.sessions[0].sensors.length,1);
  assert.equal(parsed.sessions[0].outcome,'Failed');
  assert.equal(parsed.sessions[1].outcome,'Completed');
});

test('sensor-only failure alerts and header-only disconnections remain detectable uploads', async () => {
  for (const body of [
    'Triggering Sensor OTA Fail Alert for deviceType: VEROSENSE, address: 10, serverId: 01, equipId: abc',
    'Sensor OTA Update - Address: 10, Status: NODE_OTA_STATE_ALL_SENSORS_DISCONNECTED'
  ]) {
    const parsed = await ctx.scanOtaLogStream(new Blob([otaLine(0,'CCU_SENSOR_OTA',body)]).stream());
    assert.equal(parsed.found,true);
    assert.equal(parsed.sessions.length,1);
    assert.equal(parsed.sessions[0].outcome,'Failed');
    assert.equal(parsed.sessions[0].errors[0].lineNumber,1);
  }
});

test('host reboot evidence remains with host firmware rather than an independently reported sensor attempt', () => {
  const parsed = ctx.parseOtaLogProgress([
    otaMeta(0,10,10),
    sensorHeader(1,10,'ALL_SENSORS_OTA_DONE'),
    sensorRow(1,'MY_SENSE','01','SERVER_UPDATE_PASS'),
    otaLine(2,'CCU_SERIAL',JSON.stringify({messageType:'CM_TO_CCU_OVER_USB_SN_REBOOT',smartNodeAddress:10,
      nodeStatus:1,smartNodeDeviceType:'FIRMWARE_DEVICE_CONNECT_MODULE',smartNodeMajorFirmwareVersion:2,smartNodeMinorFirmwareVersion:1}))
  ].join('\n'));
  assert.equal(parsed.sessions.length,2);
  assert.equal(parsed.sessions[0].reboots.length,1);
  assert.equal(parsed.sessions[0].outcome,'Completed');
  assert.equal(parsed.sessions[1].reboots.length,0);
  assert.equal(parsed.sessions[1].outcome,'Completed');
});

test('OTA summaries show individual attempt trigger timestamps for firmware and sequences', () => {
  for (const kind of ['firmware','sequence']) {
    const logs = [{name:'ota.log',progress:{sessions:[
      {kind,startedAt:'12-05 20:16:27.655',history:[],stageTimes:{}},
      {kind,startedAt:'12-06 20:25:31.991',history:[],stageTimes:{}},
      {kind,history:[],stageTimes:{}}
    ]}}];
    const summary = ctx.renderOtaLogProgress(logs,kind).split('<details open')[0];
    assert.match(summary,/<th>Triggered at \(log time\)<\/th><th>Total time taken<\/th>/);
    for (const timestamp of ['12-05 20:16:27.655','12-06 20:25:31.991','Not recorded']) {
      assert.ok(summary.includes(`<td style="white-space:nowrap;">${timestamp === 'Not recorded' ? timestamp : ctx.formatOtaTimestamp(timestamp)}</td>`));
    }
  }
});

test('sequence OTA summary shows slave IDs including zero and missing values only for sequences', () => {
  const sessions = [100,0,null,undefined].map(serverId => ({
    kind:'sequence',sequenceName:'Room',serverId,history:[],stageTimes:{}
  }));
  const logs = [{name:'ota.log',progress:{sessions}}];
  const summary = ctx.renderOtaLogProgress(logs,'sequence').split('<details open')[0];
  assert.match(summary,/<th>Sequence name<\/th><th>Slave ID<\/th>/);
  assert.match(summary,/<td>Room<\/td><td>100<\/td>/);
  assert.match(summary,/<td>Room<\/td><td>0<\/td>/);
  assert.equal((summary.match(/<td>Room<\/td><td>Not recorded<\/td>/g) || []).length,2);
  const firmware = ctx.renderOtaLogProgress([{name:'ota.log',progress:{sessions:[{kind:'firmware',serverId:100,history:[],stageTimes:{}}]}}]);
  assert.doesNotMatch(firmware,/<th>Slave ID<\/th>/);
});

test('sequence OTA summary shows each parsed name without adding a firmware name column', () => {
  const logs = [{name:'ota.log',progress:{sessions:[
    {kind:'sequence',sequenceName:'Room <A>',version:'42',history:[],stageTimes:{}},
    {kind:'sequence',version:'43',history:[],stageTimes:{}},
    {kind:'firmware',version:'2.0',history:[],stageTimes:{}}
  ]}}];
  const summary = ctx.renderOtaLogProgress(logs,'sequence').split('<details open')[0];
  assert.match(summary,/<th>Device type<\/th><th>Sequence name<\/th>/);
  assert.match(summary,/<td>Room &lt;A&gt;<\/td>/);
  assert.doesNotMatch(summary,/<th>Sequence ID<\/th>|<td>42<\/td>|<td>43<\/td>/);
  assert.doesNotMatch(ctx.renderOtaLogProgress(logs,'firmware'),/<th>Sequence name<\/th>/);
});

test('sequence alerts resolve equipName node addresses and retain raw records on the correct retry', async () => {
  const metadata = second => otaLine(second,'CCU_SERIAL',JSON.stringify({
    messageType:'CCU_TO_CM_OVER_USB_SEQUENCE_METADATA',lwMeshAddress:3201,
    metadata:{name:[82,111,111,109,0],sequenceId:65535,slaveId:100}
  }));
  const alert = (second,id,title,startTime,node = 3201) => otaLine(second,'CCU_ALERTS',
    `Alert{id=${id}, mTitle='${title}', mMessage='For Room has been pushed to Central Control Unit', startTime=${startTime}, equipName='Site-customControllerSmartNodeDevice-${node}'}`);
  const initial = alert(1,0,'SEQUENCE DOWNLOAD STARTED',100);
  const persisted = alert(2,303,'SEQUENCE DOWNLOAD STARTED',100);
  const text = [
    metadata(0),initial,persisted,
    alert(3,304,'SEQUENCE CCU TO CM COMPLETE',101),
    alert(4,305,'SEQUENCE CM DEVICE 10P',102),
    otaLine(5,'OTA_PROCESS','Sequence OTA update completed for Node: 3201'),
    otaLine(6,'OTA_PROCESS','sequenceRequest: Intent { SEQUENCE_UPDATE_START }',10),
    otaLine(7,'OTA_PROCESS','handleOtaUpdateStartRequest: called started a request',10),
    metadata(8),
    alert(9,310,'SEQUENCE DOWNLOAD STARTED',200),
    alert(10,303,'SEQUENCE DOWNLOAD STARTED',100),
    alert(11,999,'SEQUENCE DOWNLOAD STARTED',300,9999)
  ].join('\n');
  for (const parsed of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
    assert.equal(parsed.sessions.length,2);
    const [first,second] = parsed.sessions;
    assert.deepEqual(Array.from(first.alerts,a=>a.id),[303,304,305]);
    assert.deepEqual(Array.from(second.alerts,a=>a.id),[310]);
    assert.equal(first.alerts[0].timestamp,'11-12 21:00:01.000');
    assert.equal(first.alerts[0].rawRecords.length,3);
    assert.equal(first.alerts[0].rawRecords[0],initial);
    assert.equal(first.alerts[0].rawRecords[1],persisted);
    assert.equal(first.outcome,'Completed');
    assert.equal(second.outcome,'Not recorded');
    const markup = ctx.renderOtaTiming(first,0,0);
    assert.match(markup,/SEQUENCE DOWNLOAD STARTED/);
    assert.match(markup,/SEQUENCE CCU TO CM COMPLETE/);
    assert.match(markup,/openOtaAlertRaw\(0, 0, 'alert', 0\)/);
  }
});

test('OTA Started raw inspection retains bounded request/download evidence separately per retry', async () => {
  const first = otaLine(0,'OTA_PROCESS','Starting OTA update for device type IDRO to version 2.0');
  const download = otaLine(1,'CCU_DOWNLOAD','download started for firmware');
  const retry = otaLine(3,'OTA_PROCESS','Starting OTA update for device type IDRO to version 2.0');
  const text = [first,download,otaLine(2,'OTA_PROCESS','CM asks for packet 1 of 10'),retry].join('\n');
  const parsed = await ctx.scanOtaLogStream(new Blob([text]).stream());
  assert.equal(parsed.sessions.length,2);
  assert.equal(parsed.sessions[0].startEvidence[0].raw,first);
  assert.equal(parsed.sessions[0].startEvidence[1].raw,download);
  assert.equal(parsed.sessions[1].startEvidence[0].raw,retry);
  assert.match(ctx.renderOtaLogProgress([{name:'ota.log',progress:parsed}]),/Started: <button[^>]*openOtaAlertRaw\(0, 0, 'start', 0\)/);
  const originalModal = ctx.openModal;
  const originalDoc = ctx.currentParsedDoc;
  let modal;
  ctx.currentParsedDoc = {otaLogs:[{name:'ota.log',progress:parsed}]};
  ctx.openModal = (...args) => {modal = args;};
  try {
    ctx.openOtaAlertRaw(0,0,'start',0);
    assert.match(modal[0],/OTA start \/ download/);
    assert.match(modal[1],/Lines 1 to 2/);
    assert.equal(modal[2],`${first}\n${download}`);
    assert.match(modal[1],/<strong class="ota-timestamp" style="color:var\(--accent-primary\);">11-12 21:00:00\.000<\/strong>/);
    assert.match(modal[1],/<strong class="ota-timestamp" style="color:var\(--accent-primary\);">11-12 21:00:01\.000<\/strong>/);
  } finally {ctx.openModal = originalModal;ctx.currentParsedDoc = originalDoc;}
  const bounded = ctx.parseOtaLogProgress([first,...Array.from({length:100},()=>download)].join('\n'));
  assert.equal(bounded.sessions[0].startEvidence.length,32);
  const metadataOnly = ctx.parseOtaLogProgress(otaMeta(0,10,10));
  assert.ok(metadataOnly.sessions[0].startEvidence[0].rawRecords.length);
});

test('processed repeat sequence requests keep independent outcomes and ignore queued duplicates', async () => {
  const metadata = otaLine(2,'CCU_SERIAL',JSON.stringify({
    messageType:'CCU_TO_CM_OVER_USB_SEQUENCE_METADATA',lwMeshAddress:3201,
    metadata:{name:[82,111,111,109,0],sequenceId:65535,slaveId:100}
  }));
  const text = [
    otaLine(0,'OTA_PROCESS','sequenceRequest: Intent { SEQUENCE_UPDATE_START }',10),
    otaLine(1,'OTA_PROCESS','handleOtaUpdateStartRequest: called started a request',10),
    metadata,
    otaLine(3,'OTA_PROCESS','Sequence OTA update completed for Node: 3201'),
    otaLine(4,'OTA_PROCESS','sequenceRequest: Intent { SEQUENCE_UPDATE_START }',20),
    otaLine(5,'OTA_PROCESS','Sequence request added to queue:',20),
    otaLine(6,'OTA_PROCESS','Sequence request already present in queue. Skipping the request',20),
    otaLine(7,'OTA_PROCESS','handleOtaUpdateStartRequest: called started a request',20),
    metadata.replace('21:00:02','21:00:08'),
    otaLine(9,'OTA_PROCESS','Sequence OTA update completed for Node: 3201'),
    otaLine(10,'OTA_PROCESS','handleOtaUpdateStartRequest: called started a request',20),
    otaLine(11,'OTA_PROCESS','[UPDATE] [FAILED] [Node Address:3201] Skipping sequence update due to RF Signal Dead',20)
  ].join('\n');
  for (const parsed of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
    assert.equal(parsed.sessions.length,3);
    assert.deepEqual(Array.from(parsed.sessions,s=>s.outcome),['Completed','Completed','Failed']);
    assert.deepEqual(Array.from(parsed.sessions,s=>s.metadata.length),[1,1,0]);
    assert.deepEqual(Array.from(parsed.sessions,s=>s.kind),['sequence','sequence','sequence']);
    assert.equal(parsed.sessions[0].statuses.length,1);
    assert.equal(parsed.sessions[1].errors.length,0);
    assert.equal(parsed.sessions[2].statuses.length,0);
    assert.equal(parsed.sessions[0].metadata[0].timestamp,'11-12 21:00:02.000');
    assert.equal(parsed.sessions[1].metadata[0].timestamp,'11-12 21:00:08.000');
  }
});

test('repeated same-target metadata after completion starts a new attempt without request markers', () => {
  const first = otaMeta(0,10,10);
  const result = ctx.parseOtaLogProgress([
    first, first,
    otaLine(1,'OTA_PROCESS','[SUCCESSFUL]'),
    first.replace('21:00:00','21:00:02'),
    otaLine(3,'OTA_PROCESS','CM asks for packet 1 of 10')
  ].join('\n'));
  assert.equal(result.sessions.length,2);
  assert.equal(result.sessions[0].metadata.length,2);
  assert.equal(result.sessions[1].metadata.length,1);
  assert.equal(result.sessions[0].outcome,'Completed');
  assert.equal(result.sessions[1].outcome,'Not recorded');
});

test('sequence metadata starts independent node/server attempts with real sequence names and outcomes', async () => {
  const metadata = (second, serverId, sequenceId = 42) => otaLine(second,'CCU_SERIAL',JSON.stringify({
    messageType:'CCU_TO_CM_OVER_USB_SEQUENCE_METADATA',lwMeshAddress:10,
    metadata:{lengthInBytes:320,name:[82,111,111,109,0],sequenceId,slaveId:serverId}
  }));
  const parsed = await ctx.scanOtaLogStream(new Blob([[
    otaMeta(0,10,10),
    metadata(1,0),
    otaLine(2,'OTA_PROCESS','CM asks for packet 5 of 10'),
    otaLine(3,'CCU_OTA_PROCESS','CM to Device process : State : SEQUENCE_COPY_AVAILABLE Data : 0'),
    otaLine(4,'CCU_OTA_PROCESS','CM to Device process : State : SEQUENCE_UPDATE_COMPLETE Data : 10'),
    metadata(5,2),
    otaLine(6,'CCU_OTA_PROCESS','CM to Device process : State : SEQUENCE_UPDATE_FAILED Data : 0'),
    metadata(7,2,43),
    otaLine(8,'OTA_PROCESS','PcnConnectSequence OTA update completed for Node: 10Server Id 2')
  ].join('\n')]).stream());
  assert.equal(parsed.sessions.length,4);
  assert.equal(parsed.sessions[0].kind,'firmware');
  for (const session of parsed.sessions.slice(1)) {
    assert.equal(session.kind,'sequence');
    assert.equal(session.sequenceName,'Room');
    assert.equal(session.metadata.length,1);
  }
  assert.equal(parsed.sessions[1].outcome,'Completed');
  assert.equal(parsed.sessions[1].stageTimes['CCU to CM'].cached,true);
  assert.equal(parsed.sessions[1].serverId,0);
  assert.equal(parsed.sessions[2].outcome,'Failed');
  assert.equal(parsed.sessions[3].outcome,'Completed');
  assert.equal(parsed.sessions[3].version,'43');
  const doc = {sections:{seqCache:{entries:{NODE_ADDRESS:10}}}};
  const logs = [{name:'mixed.log',progress:parsed}];
  ctx.attachOtaLogsToDocument(doc,logs);
  assert.equal(doc.sections.seqCache.otaLogs,logs);
  assert.equal(doc.sections.otaCache.otaLogs,logs);
  const markup = ctx.renderOtaLogProgress(logs,'sequence');
  assert.match(markup,/3 OTA attempts tracked/);
  assert.match(markup,/href="#otaAttempt-0-3"/);
  assert.match(markup,/openOtaProgressChart\(-1, 0, 'sequence'\)/);
  assert.match(markup,/id="otaSequenceSummary"/);
  assert.match(markup,/href="#otaSequenceSummary"/);
  assert.ok(markup.indexOf('Sequence metadata') < markup.indexOf('<strong>Transfer progress'));
  assert.doesNotMatch(markup,/<th>Firmware version<\/th>/);
  ctx.currentParsedDoc = doc;
  const original = ctx.openModal;
  let modal;
  ctx.openModal = (...args) => { modal = args; };
  try {
    ctx.openOtaAlertRaw(0,3,'metadata',0);
    assert.match(modal[2],/"sequenceId":43/);
    ctx.setupOtaChartZoom = () => {};
    ctx.openOtaProgressChart(-1,0,'sequence');
    assert.match(modal[2],/5 \/ 10/);
  } finally {ctx.openModal = original;ctx.currentParsedDoc = null;}
});

test('sequence cancellation and nodeStatus are distinct from firmware success on the same host', () => {
  const parsed = ctx.parseOtaLogProgress([
    otaLine(0,'CCU_OTA_PROCESS','updateSequenceOtaStatusPoint updated 10 : SEQ_REQUEST_RECEIVED'),
    otaLine(1,'CCU_OTA_PROCESS','updateSequenceOtaStatusPoint updated 10 : SEQ_UPDATE_CANCELLED'),
    otaLine(2,'CCU_SERIAL',JSON.stringify({messageType:'CM_TO_CCU_OVER_USB_SN_REBOOT',smartNodeAddress:10,nodeStatus:1,smartNodeMajorFirmwareVersion:2,smartNodeMinorFirmwareVersion:1})),
    otaLine(3,'CCU_SERIAL',JSON.stringify({messageType:'CM_TO_CCU_OVER_USB_SN_REBOOT',smartNodeAddress:10,nodeStatus:51,smartNodeMajorFirmwareVersion:2,smartNodeMinorFirmwareVersion:1}))
  ].join('\n'));
  assert.equal(parsed.sessions.length,1);
  assert.equal(parsed.sessions[0].reboots.length,1);
  assert.equal(parsed.sessions[0].outcome,'Failed');
  assert.equal(parsed.sessions[0].reportedFirmware,undefined);
  assert.match(parsed.sessions[0].errors.map(error => error.code).join(','),/SEQ_UPDATE_CANCELLED.*IMAGE_VERIFICATION/);
});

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
  assert.equal(incomplete.sessions[0].outcome,'Failed');
  assert.equal(malformed.sessions[0].errors[0].code,'INVALID_OTA_METADATA');
  const metadataOnly = ctx.parseOtaLogProgress(['{','"messageType":"X_SEQUENCE_METADATA",'].map(line=>prefix+line).join('\n'));
  assert.equal(metadataOnly.found,true);
  assert.equal(metadataOnly.sessions[0].kind,'sequence');
  assert.equal(metadataOnly.sessions[0].outcome,'Failed');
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

test('Device to Sensor graphs retain independent sensor packet series and honest status milestones', () => {
  const session = {address:'5902',startedAt:'12-31 23:59:58.000',history:[
    {timestamp:'12-31 23:59:59.000',stage:'CM to Device',percent:100,current:100,total:100}
  ],sensors:['0a','0b'].map(address => ({address,type:'SENSOR',history:[
    {timestamp:'01-01 00:00:00.000',packet:12,state:'SERVER_UPDATE_IN_PROGRESS'},
    {timestamp:'01-01 00:00:01.000',packet:20,state:'SERVER_UPDATE_IN_PROGRESS'},
    {timestamp:'01-01 00:00:02.000',state:address === '0a' ? 'SERVER_UPDATE_PASS' : 'SERVER_OTA_FAIL',error:address === '0b' ? 'timeout' : ''}
  ]}))};
  const original=JSON.stringify(session);
  const history=ctx.getOtaChartHistory(session,'0:0');
  assert.equal(history.length,7);
  assert.equal(new Set(history.map(sample=>sample.seriesId)).size,3);
  assert.equal(ctx.otaChartTimes(history).at(-1)-ctx.otaChartTimes(history)[0],3000);
  const chart=ctx.buildOtaProgressChart(history);
  assert.equal((chart.match(/<polyline/g)||[]).length,3);
  assert.match(chart,/Sensor packet count/);
  assert.match(chart,/5902 : Device to Sensor : Packet 12 \(total not recorded\)\nAddr: 0a \(10\)\nType: SENSOR/);
  assert.match(chart,/Status: SERVER_OTA_FAIL\nError: timeout/);
  assert.match(chart,/Packet not recorded/);
  assert.doesNotMatch(chart,/NaN|undefined|Device to Sensor[^"]*%/);
  const targets=[...chart.matchAll(/class="chart-hit-target"[^>]*width="([^"]+)" height="([^"]+)"/g)];
  assert.equal(targets.length,7);
  assert.ok(targets.every(match=>Number(match[1])>0 && Number(match[2])>0));
  const times=ctx.otaChartTimes(history);
  assert.match(ctx.buildOtaProgressChart(history,[times[1],times[2]],times),/2 \/ 7 samples/);
  assert.equal(JSON.stringify(session),original);
});

test('Device to Sensor-only attempts enable individual and combined graphs and preserve workspace filtering', () => {
  const sensor={address:'0a',type:'SENSOR',history:[{timestamp:'12-15 01:00:00.000',packet:12,state:'IN_PROGRESS'}]};
  const firmware={kind:'firmware',address:'5902',history:[],sensors:[sensor],stageTimes:{}};
  const sequence={kind:'sequence',address:'1234',history:[{timestamp:'12-15 01:00:01.000',stage:'CCU to CM',current:1,total:10,percent:10}],stageTimes:{}};
  const logs=[{name:'sensor.log',progress:{sessions:[firmware,sequence]}},{name:'other.log',progress:{sessions:[firmware]}}];
  const markup=ctx.renderOtaLogProgress(logs);
  assert.doesNotMatch(markup,/<button[^>]*openOtaProgressChart[^>]*disabled/);
  const saved={getOtaWorkspaceLogs:ctx.getOtaWorkspaceLogs,setupOtaChartZoom:ctx.setupOtaChartZoom,openModal:ctx.openModal};
  let samples,copy;
  ctx.getOtaWorkspaceLogs=()=>logs;
  ctx.setupOtaChartZoom=history=>{samples=history;};
  ctx.openModal=(title,body,payload)=>{copy=payload;};
  try {
    ctx.openOtaProgressChart(0,0);
    assert.equal(samples.length,1);
    assert.match(copy,/Device to Sensor : Packet 12 \(total not recorded\)\nAddr: 0a \(10\)\nType: SENSOR/);
    assert.doesNotMatch(copy,/%/);
    ctx.openOtaProgressChart(-1,0,'firmware');
    assert.equal(samples.length,2);
    assert.equal(new Set(samples.map(sample=>sample.seriesId)).size,2);
    assert.ok(samples.every(sample=>sample.stage==='Device to Sensor'));
    ctx.openOtaProgressChart(-1,0,'sequence');
    assert.equal(samples.length,1);
    assert.equal(samples[0].address,'1234');
  } finally {Object.assign(ctx,saved);}
});

test('Sensor Info connection labels follow SensorState_t without treating its sentinel as a state', () => {
  for (const [value,expected] of [
    [0,'0 (Disconnected)'],['1','1 (Connected)'],[2,'2 (Disconnect hold)'],
    [3,'3'],['99','99'],[undefined,'Not recorded'],[null,'Not recorded']
  ]) assert.equal(ctx.formatSensorConnection(value),expected);
  const parsed=ctx.parseOtaLogProgress([
    ...sensorInfoLines(0,10,{connection:'0'}),
    ...sensorInfoLines(1,10,{connection:'1'}),
    ...sensorInfoLines(2,10,{connection:'2'})
  ].join('\n'));
  const markup=ctx.renderSensorInfo([{name:'sensor.log',progress:parsed}]);
  for (const state of ['0 (Disconnected)','1 (Connected)','2 (Disconnect hold)'])
    assert.ok(markup.includes(`<td>${state}</td>`));
  assert.equal(parsed.sensorInfo[0].observations[0].connection,'0');
});

test('firmware and sequence graph samples retain their own metadata device type and details', () => {
  const packet={timestamp:'12-15 01:00:00.000',stage:'CM to Device',current:5,total:10,percent:50};
  const firmware={address:'7906',target:'IDROCONTROL',version:'2.6',history:[packet],
    metadata:[{data:{metadata:{deviceType:'FIRMWARE_DEVICE_IDROCONTROL'}}}]};
  const sequence={kind:'sequence',address:'7905',target:'CONNECT_MODULE_SEQUENCE_TYPE',sequenceName:'Cooling',
    sequenceId:0,serverId:0,version:'0',history:[packet],metadata:[{data:{metadata:{deviceType:'FIRMWARE_DEVICE_HYPERSTAT'}}}]};
  for (const [session,type,detail] of [
    [firmware,'FIRMWARE_DEVICE_IDROCONTROL','OTA Firmware: 2.6'],
    [sequence,'FIRMWARE_DEVICE_HYPERSTAT','Sequence: Cooling\nSequence ID: 0\nSlave ID: 0']
  ]) {
    const original=JSON.stringify(session);
    const samples=ctx.getOtaChartHistory(session);
    assert.equal(samples[0].deviceType,type);
    const description=ctx.otaChartSampleDescription(samples[0]);
    assert.ok(description.includes(`\nDevice Type: ${type}\n${detail}`));
    assert.ok(ctx.buildOtaProgressChart(samples).includes(description));
    if (session.kind==='sequence') assert.doesNotMatch(description,/Firmware:/);
    assert.equal(JSON.stringify(session),original);
  }
  assert.equal(ctx.getOtaChartHistory({...firmware,metadata:[]})[0].deviceType,'IDROCONTROL');
  assert.equal(ctx.getOtaChartHistory({...firmware,metadata:[{data:{metadata:{deviceType:17}}}]})[0].deviceType,'FIRMWARE_DEVICE_IDROCONTROL');
  assert.doesNotMatch(ctx.otaChartSampleDescription(ctx.getOtaChartHistory({history:[packet]})[0]),/deviceType:|undefined|null/);
});

test('Sensor Info hover lane stays separate from coincident and adjacent OTA samples', () => {
  const history=[
    ...[0,1,2,3,4].map(second=>({timestamp:`12-15 01:00:0${second}.000`,stage:'CCU to CM',current:second,total:4,percent:second*25})),
    ...['0a','0b'].map(sensorAddress=>({timestamp:'12-15 01:00:02.000',stage:'Sensor Info',sensorAddress,connection:'0'})),
    {timestamp:'12-15 01:00:03.001',stage:'Sensor Info',sensorAddress:'0a',connection:'1'}
  ];
  const chart=ctx.buildOtaProgressChart(history);
  const targets=[...chart.matchAll(/<rect class="chart-hit-target" data-chart-lane="([^"]+)" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)]
    .map(([,lane,x,y,width,height])=>({lane,x:Number(x),y:Number(y),width:Number(width),height:Number(height)}));
  const info=targets.filter(target=>target.lane==='sensor-info');
  const ota=targets.filter(target=>target.lane==='ota');
  assert.equal(info.length,3);
  assert.equal(ota.length,5);
  assert.ok(info.every(target=>target.width>0&&target.height>0));
  assert.ok(ota.every(target=>target.y+target.height<Math.min(...info.map(target=>target.y))));
  assert.equal(info[0].x,info[1].x);
  assert.equal(info[0].y+info[0].height,info[1].y);
  assert.match(ctx.buildOtaProgressChart(history,[ctx.otaChartTimes(history)[2],ctx.otaChartTimes(history)[3]],ctx.otaChartTimes(history)),/data-chart-lane="sensor-info"/);
});

test('Sensor Info chart markers show connection transitions independently of OTA packet progress', () => {
  const session={kind:'firmware',target:'VEROSENSE',address:'7906',history:[],startedAt:'11-12 21:00:01.000'};
  const logs=[{name:'sensor.log',progress:{sessions:[session,{...session}],sensorInfo:[
    {address:'7906',sensorAddress:'0b',typeCode:'20',observations:[
      {firstSeen:'11-12 21:00:00.000',lastSeen:'11-12 21:00:01.000',connection:'1',version:'1.1',serialNumber:'000abc',reports:2},
      {firstSeen:'11-12 21:00:03.000',lastSeen:'11-12 21:00:03.000',connection:'0',version:'1.1',reports:1},
      {firstSeen:'11-12 21:00:04.000',lastSeen:'11-12 21:00:04.000',connection:'2',version:'1.1',reports:1},
      {firstSeen:'11-12 21:00:05.000',lastSeen:'11-12 21:00:05.000',connection:'1',version:'1.2',reports:1}
    ]},
    {address:'7905',sensorAddress:'0b',typeCode:'20',observations:[{connection:'0'}]},
    {address:'7906',sensorAddress:'0b',typeCode:'16',observations:[{connection:'0'}]}
  ]}}];
  const original=JSON.stringify(logs);
  const history=ctx.getOtaChartHistory(session,'0:0',logs,0);
  assert.equal(history.length,4);
  assert.ok(history.every(sample=>sample.stage==='Sensor Info'&&sample.percent===null&&sample.current===null));
  const chart=ctx.buildOtaProgressChart(history);
  assert.equal((chart.match(/class="sensor-info-chart-marker"/g)||[]).length,4);
  assert.equal((chart.match(/<polyline/g)||[]).length,0);
  assert.doesNotMatch(chart,/NaN|undefined|Sensor Info[^"]*Packet/);
  assert.match(chart,/Connection: 0 \(Disconnected\)/);
  assert.match(chart,/Current Firmware: 1.2/);
  assert.match(chart,/Serial: 000abc/);
  assert.match(chart,/Marker lane is not packet progress/);
  const times=ctx.otaChartTimes(history);
  assert.match(ctx.buildOtaProgressChart(history,[times[1],times[2]],times),/2 \/ 4 samples/);
  assert.doesNotMatch(ctx.renderOtaLogProgress(logs),/<button[^>]*openOtaProgressChart[^>]*disabled/);
  assert.equal(ctx.getOtaSensorInfoChartHistory({...session,kind:'sequence'},logs,0).length,0);
  const saved={getOtaWorkspaceLogs:ctx.getOtaWorkspaceLogs,setupOtaChartZoom:ctx.setupOtaChartZoom,openModal:ctx.openModal};
  let samples,copy;
  ctx.getOtaWorkspaceLogs=()=>logs;
  ctx.setupOtaChartZoom=history=>{samples=history;};
  ctx.openModal=(title,body,payload)=>{copy=payload;};
  try {
    ctx.openOtaProgressChart(0,0);
    assert.equal(samples.length,4);
    assert.match(copy,/Sensor Info \(independent diagnostics\)/);
    assert.match(copy,/Connection: 2 \(Disconnect hold\)/);
    assert.doesNotMatch(copy,/%|NaN|Packet/);
    ctx.openOtaProgressChart(-1,0,'firmware');
    assert.equal(samples.length,4);
    assert.equal(new Set(samples.map(sample=>sample.chartSampleId)).size,4);
  } finally {Object.assign(ctx,saved);}
  assert.equal(JSON.stringify(logs),original);
});

test('OTA sensor tooltips use labeled lines and compact hexadecimal/decimal addresses', () => {
  assert.equal(ctx.otaChartSampleDescription({
    address:'7906',stage:'Device to Sensor',current:2379,sensorAddress:'0B',sensorType:'VEROSENSE',
    version:'1.1',state:'SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS',error:'NODE_STATUS_VALUE_FW_OTA_FAIL_REBOOT_INTERRUPTION'
  }), [
    '7906 : Device to Sensor : Packet 2379 (total not recorded)',
    'Addr: 0b (11)',
    'Type: VEROSENSE',
    'Current Firmware: 1.1',
    'Status: SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS',
    'Error: NODE_STATUS_VALUE_FW_OTA_FAIL_REBOOT_INTERRUPTION'
  ].join('\n'));
  assert.match(html,/\.ota-chart-tooltip\s*\{[^}]*max-width: min\(520px, calc\(100% - 16px\)\);[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/);
});

test('OTA summary wraps long completion reasons without stretching the table', () => {
  const reason='updateOtaBundleStatusPoint: Final bundle status for node 7906 is OTA_HYPERSTAT_SPLIT_FAILED based on ConnectModuleStatus: OTA_REQUEST_RECEIVED and StatComponentStatus: NODE_STATUS_VALUE_FW_OTA_FAIL_INACTIVITY_TIMEOUT';
  const markup=ctx.renderOtaLogProgress([{name:'ota.log',progress:{sessions:[{
    address:'7906',history:[],outcome:'Failed',errors:[{message:reason}]
  }]}}]);
  assert.match(markup,/<th>Node Addr<\/th>/);
  assert.match(markup,/<div class="ota-summary-completion">Failed<div>/);
  assert.ok(markup.includes(reason));
  assert.match(html,/\.ota-summary-completion\s*\{[^}]*max-width: 360px;[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/);
});

test('OTA top summary counts distinct nodes and shows total duration without transfer progress', () => {
  const session = (address,target,version,endedAt) => ({address,target,version,startedAt:'11-12 21:00:00.000',endedAt,history:[],found:true});
  const markup = ctx.renderOtaLogProgress([{name:'manual<log>.txt',progress:{sessions:[
    session('11804','IDROCONTROL','2.210','11-12 22:18:24.000'),
    session('11804','IDROCOM','1.0','11-12 21:00:53.000'),
    session('11802','IDROCONTROL','2.2',''),
    session('','UNKNOWN','', '')
  ]}}]);
  const summary = markup.split('<details open')[0];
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

test('Connect Module validation-only requests and same-node retries keep separate firmware histories', async () => {
  const line = (time, tag, body) => `02-03 ${time} 1 10 I ${tag}: ${body}`;
  const metadata = JSON.stringify({messageType:'CCU_TO_CM_OVER_USB_FIRMWARE_METADATA',
    metadata:{deviceType:'CONNECT_MODULE_DEVICE_TYPE',majorVersion:2,minorVersion:0}},null,2)
    .split('\n').map(body => line('14:19:17.000','CCU_SERIAL',body));
  const request = time => [
    line(time,'OTA_PROCESS','[VALIDATION] Validating update instructions: ConnectModule_v2.0'),
    line(time,'CCU_OTA_PROCESS','updateOtaStatusPoint updated 4798 : OTA_REQUEST_RECEIVED 0.0'),
    line(time,'OTA_PROCESS','[STARTUP] Starting to update device with address 4798'),
    ...metadata
  ];
  const progress = await ctx.scanOtaLogStream(new Blob([[
    line('14:00:00.000','OTA_PROCESS','Error Report from CM_to_CCU : Error type : SETTINGS_REQUEST_DEVICE_NOT_IN_DBASE Detail 4720'),
    ...request('14:19:14.969'),
    ...request('15:31:30.417'),
    line('15:31:39.082','OTA_PROCESS','CM asks for packet 0 of 100'),
    line('17:00:42.499','CCU_OTA_PROCESS','CM to Device process : State : 1 Data : 0'),
    line('17:01:47.198','CCU_OTA_PROCESS','CM to Device process : State : 2 Data : 80'),
    ...request('19:34:37.447'),
    line('19:34:39.377','CCU_OTA_PROCESS','CM to Device process : State : 3 Data : 0'),
    line('19:35:00.000','CCU_OTA_PROCESS','totalPackets : 100 currentRunningPacket : 5')
  ].join('\n')]).stream());
  assert.equal(progress.sessions.length,3);
  for (const session of progress.sessions) {
    assert.equal(session.address,'4798');
    assert.equal(session.target,'CONNECT_MODULE_DEVICE_TYPE');
    assert.equal(session.version,'2.0');
    assert.equal(session.errors.length,0);
  }
  assert.equal(progress.sessions[0].startedAt,'02-03 14:19:14.969');
  assert.equal(progress.sessions[1].packet.percent,80);
  assert.equal(progress.sessions[2].packet.percent,5);
  assert.equal(progress.sessions[2].packet.stage,'CM to Device');
  assert.equal(progress.sessions[2].stageTimes['CCU to CM'].cached,true);
  assert.match(progress.sessions[1].warnings.join(' '),/newer OTA request/);
});

test('Connect Module result retains wrong-version ended alert and conflicting node/service evidence', () => {
  const result = ctx.parseOtaLogProgress([
    '02-03 19:34:37.447 1 10 I OTA_PROCESS: Starting OTA update for device type CONNECT_MODULE_DEVICE_TYPE to version 2.0',
    '02-03 19:34:39.158 1 10 I OTA_PROCESS: Starting to update device with address 4798',
    '02-03 19:34:39.377 1 10 I CCU_OTA_PROCESS: CM to Device process : State : 3 Data : 0',
    '02-03 21:40:18.770 1 10 I CCU_OTA_PROCESS: totalPackets : 100 currentRunningPacket : 100',
    '02-03 21:46:05.180 1 10 I CCU_DEVICE: Reboot Alert: addr:4798 Node status: , master_fw_ver:2.0, device type:FIRMWARE_DEVICE_CONNECT_MODULE',
    "02-03 21:46:05.281 1 10 I CCU_ALERTS: Alert{id=0, mTitle='FIRMWARE OTA UPDATE ENDED', mMessage='ended for ConnectModule address:4798 with version 0.0', startTime=123}",
    '02-03 21:46:05.286 1 10 I OTA_PROCESS: [UPDATE] [FAILED] [Node Address:4798] [PACKETS:-1] [TARGET: 2.0] [ACTUAL: 0.0]',
    '02-03 21:46:05.296 1 10 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 4798 : OTA_CM_TO_DEVICE_FAILED 23.0',
    '02-03 21:46:05.307 1 10 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 4798 : NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL 24.0',
    "02-03 21:46:57.260 1 10 I CCU_ALERTS: Alert{id=23, mTitle='FIRMWARE OTA UPDATE ENDED', mMessage='ended for ConnectModule address:4798 with version 0.0', startTime=123}"
  ].join('\n'));
  const session = result.sessions[0];
  assert.equal(session.outcome,'Conflicting evidence');
  assert.equal(session.alerts[0].id,23);
  assert.equal(session.alerts[0].version,'0.0');
  assert.equal(session.reportedFirmware,'2.0');
  assert.equal(session.errors.length,2);
  assert.equal(session.endedAt,'02-03 21:46:05.281');
  const markup = ctx.renderOtaLogProgress([{name:'connect.log',progress:result}]);
  assert.match(markup,/1 with conflicting evidence/);
  assert.match(markup,/Ended alert reports version 0.0/);
  assert.match(markup,/OTA diagnostic status timeline/);
  assert.match(markup,/NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL/);
  assert.match(markup,/Cached firmware copy available/);
});

test('OTA failures exclude benign protocol reports and errors for unrelated devices', () => {
  const header = '02-03 17:00:00.000 1 10 I ';
  const parsed = ctx.parseOtaLogProgress([
    'OTA_PROCESS: Starting OTA update for device type CM to version 2.0',
    'OTA_PROCESS: Starting to update device with address 4798',
    ...['FIRMWARE_IMAGE_VALID','PROTOCOL_ERROR_NONE','SETTINGS_REQUEST_DEVICE_NOT_IN_DBASE',
      'CONTROLS_REQUEST_DEVICE_NOT_IN_DBASE','REGULAR_UPDATE_DEVICE_NOT_IN_DBASE','REBOOT_DEVICE_NOT_IN_DBASE']
      .map(code => `OTA_PROCESS: Error Report from CM_to_CCU : Error type : ${code} Detail 4798`),
    'OTA_PROCESS: Error Report from CM_to_CCU : Error type : FIRMWARE_IMAGE_INVALID Detail 4720',
    'CCU_OTA_PROCESS: updateOtaStatusPoint updated 4720 : OTA_CM_TO_DEVICE_FAILED 23.0'
  ].map(body => header + body).join('\n'));
  assert.equal(parsed.sessions.length,1);
  assert.equal(parsed.sessions[0].errors.length,0);
  assert.equal(parsed.sessions[0].outcome,'Not recorded');
});

test('OTA node statuses decode all firmware failure reasons without treating other reboot causes as OTA', () => {
  for (let result = 0; result <= 7; result++) {
    const status = ctx.decodeOtaNodeStatus((result << 3) | 1);
    assert.equal(status.success,result === 0);
    assert.equal(status.failed,result > 0);
    assert.match(status.code,/^NODE_STATUS_VALUE_FW_OTA_/);
  }
  assert.equal(ctx.decodeOtaNodeStatus('0x31').code,'NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_VERIFICATION');
  assert.equal(ctx.decodeOtaNodeStatus(0),null);
  assert.equal(ctx.decodeOtaNodeStatus(2),null);
  assert.equal(ctx.decodeOtaNodeStatus(256),null);
  assert.equal(ctx.decodeOtaNodeStatus(null),null);
  assert.equal(ctx.decodeOtaNodeStatus(''),null);
  assert.equal(ctx.decodeOtaNodeStatus(3).type,'Sequence OTA');
  assert.equal(ctx.decodeOtaNodeStatus(11).code,'UNKNOWN_NODE_STATUS');
});

test('serial reboot hex decodes node, firmware and nodeStatus while preserving original raw lines', async () => {
  const bytes = Buffer.alloc(61);
  bytes[0] = 26; bytes.writeUInt16LE(4798,1);
  bytes[3] = 2; bytes[8] = 10; bytes[60] = 1;
  const lines = [
    '02-03 19:34:37.447 1 10 I OTA_PROCESS: Starting OTA update for device type CONNECT_MODULE_DEVICE_TYPE to version 2.0',
    '02-03 19:34:39.158 1 10 I OTA_PROCESS: Starting to update device with address 4798',
    '02-03 21:46:05.165 1 20 I CCU_SERIAL: Message Type: SnRebootIndicationMessage_t'
  ];
  for (let i=0;i<bytes.length;i+=16) lines.push(`02-03 21:46:05.166 1 20 I CCU_SERIAL: ${i === 0 ? 'Incoming Hexadecimal: ' : ''}${bytes.subarray(i,i+16).toString('hex').match(/../g).join(' ').toUpperCase()}`);
  const result = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
  const session = result.sessions[0];
  assert.equal(session.outcome,'Completed');
  assert.equal(session.reportedFirmware,'2.0');
  assert.equal(session.reboots[0].nodeStatus,1);
  assert.equal(session.reboots[0].rawLineNumbers.join(','),'3,4,5,6,7');
  assert.equal(session.reboots[0].rawRecords.join('\n'),lines.slice(2).join('\n'));
});

test('raw reboot inactivity timeout is tracked even when the service ignores that reboot', async () => {
  const bytes = Buffer.alloc(61);
  bytes[0] = 26; bytes.writeUInt16LE(4798,1);
  bytes[3] = 1; bytes[4] = 12; bytes[8] = 10; bytes[60] = 57;
  const lines = [
    '02-03 15:31:30.417 1 10 I OTA_PROCESS: Starting OTA update for device type CONNECT_MODULE_DEVICE_TYPE to version 2.0',
    '02-03 15:31:33.315 1 10 I OTA_PROCESS: Starting to update device with address 4798',
    '02-03 18:52:11.155 1 10 I CCU_OTA_PROCESS: CM to Device process : State : 2 Data : 15645',
    '02-03 19:01:13.211 1 20 I CCU_SERIAL: Message Type: SnRebootIndicationMessage_t'
  ];
  for (let i=0;i<bytes.length;i+=16) lines.push(`02-03 19:01:13.212 1 20 I CCU_SERIAL: ${i === 0 ? 'Incoming Hexadecimal: ' : ''}${bytes.subarray(i,i+16).toString('hex').match(/../g).join(' ').toUpperCase()}`);
  lines.push('02-03 19:01:13.329 1 30 I OTA_PROCESS: -1 != 4798');
  const parsed = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
  const session = parsed.sessions[0];
  assert.equal(session.outcome,'Failed');
  assert.equal(session.errors[0].code,'NODE_STATUS_VALUE_FW_OTA_FAIL_INACTIVITY_TIMEOUT');
  assert.equal(session.errors[0].lineNumber,4);
  assert.equal(session.reportedFirmware,'1.12');
  assert.equal(session.endedAt,'02-03 19:01:13.211');
});

test('JSON reboot versions follow embedded Connect Module versus standalone and PCN semantics', async () => {
  for (const [deviceType, pcn, expected] of [
    ['FIRMWARE_DEVICE_SMART_NODE',false,'2.0'],
    ['FIRMWARE_DEVICE_CONNECT_MODULE',false,'102.2'],
    ['FIRMWARE_DEVICE_SMART_NODE',true,'102.2']
  ]) {
    const data = {messageType:`CM_TO_CCU_OVER_USB_${pcn ? 'PCN' : 'SN'}_REBOOT`,smartNodeAddress:10,
      smartNodeMajorFirmwareVersion:102,smartNodeMinorFirmwareVersion:2,rtsMajorFirmwareVersion:2,rtsMinorFirmwareVersion:0,
      smartNodeDeviceType:deviceType,nodeStatus:1};
    const lines = [
      '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type CONNECT_MODULE_DEVICE_TYPE to version 2.0',
      '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10',
      ...JSON.stringify(data,null,2).split('\n').map(body => `11-12 21:00:02.000 1 2 I CCU_SERIAL: ${body}`)
    ];
    const result = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
    assert.equal(result.sessions[0].reportedFirmware,expected);
    assert.equal(result.sessions[0].reboots[0].decodedStatus.code,'NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL');
  }
});

test('PCN sequence reboot decodes nodeStatus before the trailing server ID', async () => {
  const bytes = Buffer.alloc(62);
  bytes.writeUInt16LE(10,1); bytes[3]=2; bytes[60]=51; bytes[61]=17;
  const lines = [
    '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type CONNECT_MODULE_SEQUENCE_TYPE to version 2.0',
    '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10',
    '11-12 21:00:02.000 1 2 I CCU_SERIAL: Message Type: PcnRebootIndicationMessage_t'
  ];
  for (let i=0;i<bytes.length;i+=16) lines.push(`11-12 21:00:02.001 1 2 I CCU_SERIAL: ${i === 0 ? 'Incoming Hexadecimal: ' : ''}${bytes.subarray(i,i+16).toString('hex').match(/../g).join(' ').toUpperCase()}`);
  const result = await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream());
  const session = result.sessions[0];
  assert.equal(session.reboots[0].decodedStatus.type,'Sequence OTA');
  assert.equal(session.reboots[0].nodeStatus,51);
  assert.equal(session.errors[0].code,'NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_VERIFICATION');
  assert.equal(session.outcome,'Failed');
});

test('SN and PCN sequence reboots report primary firmware consistently across hex, JSON and human-readable evidence', async () => {
  for (const pcn of [false,true]) {
    const bytes = Buffer.alloc(pcn ? 62 : 61);
    bytes.writeUInt16LE(3201,1);
    bytes[3]=106; bytes[4]=2; bytes[8]=1; bytes[60]=3;
    const lines = [
      otaLine(0,'OTA_PROCESS','Starting OTA update for device type CONNECT_MODULE_SEQUENCE_TYPE to version 42'),
      otaLine(1,'OTA_PROCESS','Starting to update device with address 3201'),
      otaLine(2,'CCU_SERIAL',`Message Type: ${pcn ? 'Pcn' : 'Sn'}RebootIndicationMessage_t`)
    ];
    for (let i=0;i<bytes.length;i+=16) lines.push(otaLine(2,'CCU_SERIAL',
      `${i === 0 ? 'Incoming Hexadecimal: ' : ''}${bytes.subarray(i,i+16).toString('hex').match(/../g).join(' ').toUpperCase()}`));
    lines.push(otaLine(3,'CCU_SERIAL',JSON.stringify({
      messageType:`CM_TO_CCU_OVER_USB_${pcn ? 'PCN' : 'SN'}_REBOOT`,smartNodeAddress:3201,
      smartNodeMajorFirmwareVersion:106,smartNodeMinorFirmwareVersion:2,rtsMajorFirmwareVersion:0,rtsMinorFirmwareVersion:0,
      smartNodeDeviceType:'FIRMWARE_DEVICE_SMART_NODE',nodeStatus:3,serverId:pcn ? 0 : undefined
    })));
    lines.push(otaLine(4,'CCU_DEVICE','Reboot Alert: addr:3201 Node status: SEQUENCE_OTA - NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL, master_fw_ver:106.2, device type:FIRMWARE_DEVICE_SMART_NODE'));
    const session = (await ctx.scanOtaLogStream(new Blob([lines.join('\n')]).stream())).sessions[0];
    assert.equal(session.reboots.length,3);
    assert.ok(session.reboots.every(event => event.firmwareVersion === '106.2'));
    assert.equal(session.outcome,'Completed');
    assert.equal(session.reportedFirmware,undefined);
    assert.equal(session.warnings.length,0);
    assert.doesNotMatch(ctx.renderOtaTiming(session),/Reported firmware: 0\.0/);
  }
});

test('secondary firmware selection is restricted to actual embedded communication firmware targets', () => {
  for (const target of ['CONNECT_MODULE_DEVICE_TYPE','FIRMWARE_DEVICE_IDROCOM','FIRMWARE_DEVICE_IDROCORE_COM','IDROCOM']) {
    const parsed = ctx.parseOtaLogProgress([
      otaLine(0,'OTA_PROCESS',`Starting OTA update for device type ${target} to version 2.0`),
      otaLine(1,'OTA_PROCESS','Starting to update device with address 10'),
      otaLine(2,'CCU_SERIAL',JSON.stringify({messageType:'CM_TO_CCU_OVER_USB_SN_REBOOT',smartNodeAddress:10,
        smartNodeMajorFirmwareVersion:106,smartNodeMinorFirmwareVersion:2,rtsMajorFirmwareVersion:2,rtsMinorFirmwareVersion:0,
        smartNodeDeviceType:'FIRMWARE_DEVICE_SMART_NODE',nodeStatus:1}))
    ].join('\n'));
    assert.equal(parsed.sessions[0].reportedFirmware,'2.0',target);
  }
});

test('same-node startup retries split without explicit starts and batch devices retain requested firmware', () => {
  const parsed = ctx.parseOtaLogProgress(`11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 2.0
11-12 21:00:00.001 1 1 I OTA_PROCESS: [VALIDATION] Validating update instructions: IDRO_v2.0
11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10
11-12 21:00:02.000 1 1 I OTA_PROCESS: CM asks for packet 10 of 100
11-12 21:00:03.000 1 1 I OTA_PROCESS: Starting to update device with address 10
11-12 21:00:04.000 1 1 I OTA_PROCESS: CM asks for packet 5 of 100
11-12 21:00:05.000 1 1 I OTA_PROCESS: Starting to update device with address 20
11-12 21:00:06.000 1 1 I OTA_PROCESS: CM asks for packet 1 of 100`);
  assert.equal(parsed.sessions.length,3);
  assert.equal(parsed.sessions[0].packet.percent,10);
  assert.equal(parsed.sessions[1].packet.percent,5);
  assert.equal(parsed.sessions[2].packet.percent,1);
  assert.equal(parsed.sessions[2].target,'IDRO');
  assert.equal(parsed.sessions[2].version,'2.0');
});

test('benign CM reports cannot lend their detail lines to an earlier OTA error', () => {
  const parsed = ctx.parseOtaLogProgress(`11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type CM to version 2.0
11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10
11-12 21:00:02.000 1 1 I OTA_PROCESS: Error Report from CM_to_CCU : Error type : FIRMWARE_IMAGE_INVALID Detail 10
11-12 21:00:03.000 1 1 I OTA_PROCESS: Error Report from CM_to_CCU : Error type : PROTOCOL_ERROR_NONE Detail 10
11-12 21:00:04.000 1 1 I OTA_PROCESS: Error Detail from CM_to_CCU : 10`);
  assert.equal(parsed.sessions[0].errors.length,1);
});

test('named device states, node failures and diagnostic-only success have explicit outcomes', () => {
  const base = [
    '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type IDRO to version 1.0',
    '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10'
  ];
  for (const code of ['OTA_TIMEOUT','OTA_CCU_TO_CM_FAILED','OTA_FIRMWARE_DOWNLOAD_FAILED',
    'NODE_STATUS_VALUE_FW_OTA_FAIL_REBOOT_INTERRUPTION','NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_SIZE',
    'NODE_STATUS_VALUE_FW_OTA_FAIL_EXT_FLASH_ERROR','NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_VERIFICATION',
    'NODE_STATUS_VALUE_FW_OTA_FAIL_NOT_FOR_ME_DEV_TYPE','NODE_STATUS_VALUE_FW_OTA_FAIL_NOT_FOR_ME_FW_VERSION',
    'NODE_STATUS_VALUE_FW_OTA_FAIL_INACTIVITY_TIMEOUT']) {
    const parsed = ctx.parseOtaLogProgress([...base,`11-12 21:00:02.000 1 1 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 10 : ${code}`].join('\n'));
    assert.equal(parsed.sessions[0].outcome,'Failed',code);
    assert.equal(parsed.sessions[0].errors[0].code,code);
  }
  const timeout = ctx.parseOtaLogProgress([...base,'11-12 21:00:02.000 1 1 I CCU_OTA_PROCESS: CM to Device process : State : CM_DEVICE_TIMEOUT Data : 0'].join('\n'));
  assert.equal(timeout.sessions[0].outcome,'Failed');
  const success = ctx.parseOtaLogProgress([...base,'11-12 21:00:02.000 1 1 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 10 : OTA_SUCCEEDED'].join('\n'));
  assert.equal(success.sessions[0].outcome,'Completed');
});

test('100 percent diagnostic milestones do not fabricate complete packet transfer or installation', () => {
  const parsed = ctx.parseOtaLogProgress(`11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type CM to version 2.0
11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10
11-12 21:00:02.000 1 1 I OTA_PROCESS: CM asks for packet 99 of 100
11-12 21:00:03.000 1 1 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 10 : OTA_CCU_TO_CM_PERCENT_COMPLETED_100
11-12 21:00:04.000 1 1 I CCU_OTA_PROCESS: CM to Device process : State : 2 Data : 99
11-12 21:00:05.000 1 1 I CCU_OTA_PROCESS: updateOtaStatusPoint updated 10 : OTA_CM_TO_DEVICE_PERCENT_COMPLETED_100`);
  assert.equal(parsed.sessions[0].stageTimes['CCU to CM'].endedAt,'');
  assert.equal(parsed.sessions[0].stageTimes['CM to Device'].endedAt,'');
  assert.equal(parsed.sessions[0].outcome,'Not recorded');
  assert.match(ctx.renderOtaTiming(parsed.sessions[0]),/99% or above/);
});

test('ended alerts alone are unverified and numeric reboot failures override generic ended records', () => {
  const lines = [
    '11-12 21:00:00.000 1 1 I OTA_PROCESS: Starting OTA update for device type CM to version 2.0',
    '11-12 21:00:01.000 1 1 I OTA_PROCESS: Starting to update device with address 10',
    "11-12 21:00:02.000 1 1 I CCU_ALERTS: Alert{id=3, mTitle='FIRMWARE OTA UPDATE ENDED', mMessage='address:10 with version 2.0', startTime=123}"
  ];
  assert.equal(ctx.parseOtaLogProgress(lines.join('\n')).sessions[0].outcome,'Ended (unverified)');
  lines.push('11-12 21:00:03.000 1 1 I CCU_DEVICE: Reboot Alert: addr:10 Node status: 49, cause:SOFTWARE_RESET');
  const failed = ctx.parseOtaLogProgress(lines.join('\n')).sessions[0];
  assert.equal(failed.outcome,'Failed');
  assert.equal(failed.errors[0].code,'NODE_STATUS_VALUE_FW_OTA_FAIL_IMAGE_VERIFICATION');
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
    assert.doesNotMatch(modal[1],/Wrap text/);
    assert.match(html,/id="otaRawWrapControl"[\s\S]*?id="messageWrapControl"[\s\S]*?Wrap text<\/label>\s*<button[^>]*id="copyModalBtn"/);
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

test('outgoing serial packets identify CCU-to-CM progress when request log lines are missing', async () => {
  for (const type of ['SEQUENCE_PACKET','FIRMWARE_PACKET','FIRMWARE_PACKET_LARGE']) {
    const text = [
      otaLine(0,'OTA_PROCESS',`Starting OTA update for device type ${type.startsWith('SEQUENCE') ? 'CONNECT_MODULE_SEQUENCE_TYPE' : 'IDRO'} to version 2.0`),
      otaLine(1,'OTA_PROCESS','CM to Device process : State : 2 Data : 10',20),
      otaLine(2,'CCU_SERIAL','{',17771),
      otaLine(2,'CCU_SERIAL','  "lwMeshAddress" : 3201,',17771),
      otaLine(2,'CCU_SERIAL',`  "messageType" : "CCU_TO_CM_OVER_USB_${type}",`,17771),
      otaLine(2,'CCU_SERIAL','  "sequenceNumber" : 67',17771),
      otaLine(2,'CCU_SERIAL','}',17771),
      otaLine(3,'CCU_OTA_PROCESS','totalPackets : 68.0 currentRunningPacket : 67',17771),
      otaLine(4,'CCU_OTA_PROCESS','totalPackets : 68.0 currentRunningPacket : 20',20),
      otaLine(5,'CCU_OTA_PROCESS','totalPackets : 68.0 currentRunningPacket : 21',30)
    ].join('\n');
    for (const result of [ctx.parseOtaLogProgress(text),await ctx.scanOtaLogStream(new Blob([text]).stream())]) {
      const session = result.sessions[0];
      assert.equal(session.history[0].stage,'CCU to CM',type);
      assert.equal(session.history[0].current,'67');
      assert.equal(Math.round(session.history[0].percent * 100) / 100,98.53);
      assert.equal(session.history[1].stage,'CM to Device');
      assert.equal(session.history[2].stage,'Unclassified');
      assert.equal(session.stageTimes['CCU to CM'].startedAt,'11-12 21:00:03.000');
    }
  }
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
  assert.match(markup,/<strong>Transfer progress and OTA timing<\/strong>/);
  assert.equal((markup.match(/<th>Transfer<\/th>/g) || []).length,1);
  assert.match(markup,/<th>Reported status<\/th><th>Start<\/th><th>End<\/th><th>Time taken<\/th>/);
  assert.match(markup,/<th>Reported status<\/th>/);
  assert.doesNotMatch(markup,/Last recorded progress|<progress/);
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
    modalTitle:{}, modalBody:{innerText:'Visible details',querySelector:() => null},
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

test('logcat wrap persists both values across inspections and hides for other inspection types', () => {
  const original = ctx.document;
  const originalStorage = ctx.localStorage;
  const saved = new Map();
  ctx.localStorage = {getItem:key => saved.get(key),setItem:(key,value) => saved.set(key,value)};
  const elements = {
    detailsModal:{classList:{add(){}}},
    modalTitle:{},
    modalBody:{querySelector(selector) {return selector === '#otaRawLogcatText' && this.innerHTML.includes('otaRawLogcatText') ? {} : null;}},
    otaRawWrapControl:{hidden:true},
    otaRawWrapCheckbox:{checked:true},
    copyModalBtn:{},
    otaRawLogcatText:{style:{}}
  };
  ctx.document = {getElementById:id => elements[id]};
  try {
    ctx.openModal('Raw Android logcat','<pre id="otaRawLogcatText">raw</pre>','raw');
    assert.equal(elements.otaRawWrapControl.hidden,false);
    assert.equal(elements.otaRawWrapCheckbox.checked,false);
    assert.equal(elements.otaRawLogcatText.style.whiteSpace,'pre');
    ctx.setOtaRawWrap(true);
    assert.equal(saved.get('75f_ccu_logcat_wrap'),'true');
    assert.equal(elements.otaRawLogcatText.style.whiteSpace,'pre-wrap');
    ctx.openModal('Entity','<pre>other</pre>');
    assert.equal(elements.otaRawWrapControl.hidden,true);
    ctx.openModal('Raw Android logcat','<pre id="otaRawLogcatText">raw</pre>','raw');
    assert.equal(elements.otaRawWrapCheckbox.checked,true);
    assert.equal(elements.otaRawLogcatText.style.overflowWrap,'anywhere');
    ctx.setOtaRawWrap(false);
    assert.equal(saved.get('75f_ccu_logcat_wrap'),'false');
    ctx.openModal('Raw Android logcat','<pre id="otaRawLogcatText">raw</pre>','raw');
    assert.equal(elements.otaRawWrapCheckbox.checked,false);
    assert.equal(elements.otaRawLogcatText.style.whiteSpace,'pre');
  } finally {ctx.document = original;ctx.localStorage = originalStorage;}
});

test('mixed Android logcat retains only explicit USB event records and their timestamps', () => {
  const log = (time,tag,message) => `12-14 ${time}  2760  2892 I ${tag}: ${message}`;
  const attached = log('16:10:20.075','UsbHostManager','USB device attached: CM4');
  const removed = log('19:44:31.523','UsbHostManager','Removed device at /dev/bus/usb/004/002: CM4');
  const detached = log('19:44:31.535','CCU_USB_EVENT','2026-12-14 19:44:31: CM is Detached - Product Name: CM4');
  const noise = [
    log('16:10:09.709','usbcore','registered new interface driver usbfs'),
    log('19:10:17.492','CCU_USB','USB watch dog pet.'),
    log('19:10:36.743','CCU_USB_MODBUS','MB Serial Port is not connected sleeping'),
    log('19:10:48.612','CCU_SERIAL_CONNECT','Point Info: @point, 2, 40000'),
    log('19:11:50.672','CCU_USB_CONNECT','Write MB data : [2, 4]'),
    log('19:12:00.000','ActivityManager','Task attached=false, transport: network'),
    log('19:12:01.000','CCU_CONFIG','equipRef==@equip siteRef==@site dis: config'),
    log('19:12:02.000','CCU_SERIAL','UsbDevice attached=true: node data'),
    log('19:12:03.000','UsbHostManager','UsbConfiguration[mId=1]'),
    'Unrelated continuation port: invalid'
  ];
  const text = [noise[0],attached,...noise.slice(1),removed,detached].join('\n');
  assert.equal(ctx.normalizePreferencesText(text,'android.log'),text);
  const doc = ctx.parsePrefsDocument(text);
  assert.equal(doc.docType,'Android Logcat');
  assert.deepEqual(Object.keys(doc.sections),['Renatus_USB_Events']);
  const section = doc.sections.Renatus_USB_Events;
  const parsed = section.parsed;
  assert.deepEqual(Array.from(parsed.events,event => event.raw),[attached,removed,detached]);
  assert.equal(parsed.totalEvents,3);
  assert.equal(parsed.summary.attachedCount,1);
  assert.equal(parsed.summary.detachedCount,2);
  assert.equal(parsed.summary.activePorts,'/dev/bus/usb/004/002');
  assert.equal(parsed.summary.cmLinkStatus,'Disconnected');
  assert.equal(parsed.events[2].timestamp,'12-14 19:44:31.535');
  assert.equal(section.rawText,[attached,removed,detached].join('\n'));
  assert.equal(ctx.parseUsbEventsData(noise.join('\n')).totalEvents,0);
  assert.deepEqual(Object.keys(ctx.parsePrefsDocument(noise.join('\n')).sections),[]);
  assert.ok(ctx.parseUsbTimeForSort(parsed.events[2].timestamp) > ctx.parseUsbTimeForSort(parsed.events[0].timestamp));
});

test('USB event parser preserves standalone text and JSON exports', () => {
  const text = '2026-12-14 19:10:00 [ATTACHED] CM4 port: /dev/ttyS1\n2026-12-14 19:11:00 [DETACHED] CM4 port: /dev/ttyS1';
  const parsed = ctx.parseUsbEventsData(text);
  assert.equal(parsed.totalEvents,2);
  assert.equal(parsed.summary.attachedCount,1);
  assert.equal(parsed.summary.detachedCount,1);
  assert.equal(parsed.rawText,text);
  assert.equal(parsed.events[1].timestamp,'2026-12-14 19:11:00');
  const json = ctx.parseUsbEventsData(JSON.stringify([{timestamp:'2026-12-14 19:10:00',type:'ATTACHED',device:'CM4'}]));
  assert.equal(json.events[0].type,'ATTACHED');
  assert.equal(json.events[0].device,'Control Mote (CM4)');
  assert.equal(json.summary.activePorts,'Not recorded');
  const yearLog = '2026-12-14 19:44:31.535 2760 2760 I CCU_USB_EVENT: CM is Detached - Product Name: CM4';
  assert.equal(ctx.parseUsbEventsData(yearLog).events[0].timestamp,'2026-12-14 19:44:31.535');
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
  assert.match(html,/<td>1590 \/ 5649<\/td>/);
  assert.doesNotMatch(html,/1590 \/ 5649\.0/);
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
  assert.equal(ctx.renderOtaLogProgress([{name:'empty',progress:ctx.parseOtaLogProgress('')}]),'');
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

test('page Top button yields to the visible BACnet Top button', () => {
  const start = html.indexOf('<script>', html.indexOf('<button id="pageScrollTop"'));
  const source = html.slice(start + '<script>'.length, html.indexOf('</script>', start));
  const windowHandlers = {}, documentHandlers = {}, buttonHandlers = {};
  const button = {addEventListener: (event, handler) => { buttonHandlers[event] = handler; }};
  let visible = true;
  let rect = {top: 650, bottom: 690, left: 700, right: 780};
  const bacnetButton = {
    getBoundingClientRect: () => rect,
    getClientRects: () => visible ? [rect] : []
  };
  let panelPresent = true, scrolled;
  const window = {
    scrollY: 400, innerHeight: 700, innerWidth: 800,
    addEventListener: (event, handler) => { windowHandlers[event] = handler; },
    scrollTo: options => { scrolled = options; },
    matchMedia: () => ({matches: false})
  };
  const document = {
    getElementById: () => button,
    querySelector: () => panelPresent ? bacnetButton : null,
    addEventListener: (event, handler) => { documentHandlers[event] = handler; }
  };
  vm.runInNewContext(source, {window, document});
  assert.equal(button.hidden, true);
  visible = false;
  documentHandlers.click();
  assert.equal(button.hidden, false);
  visible = true;
  rect = {top: 710, bottom: 750, left: 700, right: 780};
  windowHandlers.scroll();
  assert.equal(button.hidden, false);
  rect = {top: 650, bottom: 690, left: 700, right: 780};
  windowHandlers.resize();
  assert.equal(button.hidden, true);
  panelPresent = false;
  documentHandlers.click();
  assert.equal(button.hidden, false);
  buttonHandlers.click();
  assert.equal(scrolled.top, 0);
  assert.equal(scrolled.behavior, 'smooth');
  window.scrollY = 100;
  windowHandlers.scroll();
  assert.equal(button.hidden, true);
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
