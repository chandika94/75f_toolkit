const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'remote_ccu_logs_analyzer.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(source => source.includes('function parseCcuInfoData'));
assert.ok(script);
const ctx = vm.createContext({ console, TextEncoder });
for (const name of ['finalizeValue', 'formatBytes', 'formatDurationMs', 'formatEntityDuration', 'parseEntityEnumEntries', 'formatEntityEnumValue', 'parseRebootData',
  'renderRebootPane', 'filterRebootTable', 'showCycleDetails', 'setupRebootChartTooltip', 'renderRebootCharts', 'parseCcuInfoData', 'escapeHtml', 'renderParentReferences', 'renderCcuTabletInfoSection',
  'hasBacnetData', 'bacnetText', 'bacnetRef', 'buildBacnetGroups', 'bacnetGroupLocation', 'bacnetLocationKey', 'bacnetExportRows', 'entityReferenceValues', 'buildEntityReferenceQuery', 'normalizeEntitySearchQuery', 'isEntityMarkerValue', 'entitySearchTags', 'parseEntityTagSearch', 'entitySearchField', 'matchesEntitySearch', 'getFilteredEntities',
  'setBacnetObjectsExpanded', 'scrollToBacnetObjectsTop', 'renderBacnetObjectsPanel', 'renderBacnetObjects',
  'openModal', 'inspectAlert', 'renderPaneContent', 'setUploadedFileName', 'parseUsbEventsData', 'renderUsbEventsTableRows', 'setAnrThreadsExpanded', 'parseEnergyEquipmentCaches', 'parseEnergyData', 'resolveIanaTimezone', 'formatSiteTime', 'renderEnergyEquipmentCaches', 'filterEnergyCaches', 'resetEnergyCacheFilters', 'renderEnergyAsAPane', 'escapeXml', 'colIndexToLetter', 'createZip', 'sanitizeSheetName', 'makeUniqueSheetNames', 'buildWorksheetXml', 'buildMultiSheetXlsxFile']) {
  const start = script.indexOf(`function ${name}(`);
  const end = script.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name);
  vm.runInContext(script.slice(start, end), ctx);
}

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
