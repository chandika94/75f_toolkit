const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'tools', 'ccu_logs_comparison.html'), 'utf8');
const app = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(script => script.includes('function buildComparison('));
assert.ok(app);
const elements = new Map();
const document = {
  handlers:{}, addEventListener(type, handler) { this.handlers[type] = handler; },
  documentElement: { dataset: {} },
  querySelectorAll() { return []; },
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, { handlers:{}, addEventListener(type, handler) { this.handlers[type] = handler; }, setAttribute(name, value) { this[name] = value; }, value: '', hidden: false });
    return elements.get(id);
  }
};
const analyzerParser = {
  SECTION_ORDER:['a75f.io.renatus_preferences','CCU_Info','BACnet_Config','Renatus_Messages'],
  SECTION_CONFIG:{'a75f.io.renatus_preferences':{name:'CCU Preferences',icon:'P'},CCU_Info:{name:'CCU System Info',icon:'i'},BACnet_Config:{name:'BACnet Config',icon:'B'},Renatus_Messages:{name:'Renatus Messages',icon:'M'}},
  formatLastTimeToken: (value, document) => `${value}\n[${document?.zone || 'UTC fallback'}]`,
  buildBacnetGroups: entities => entities,
  bacnetText: value => String(value || '').replace(/^[rs]:/, ''),
  bacnetRef: value => String(value || '').replace(/^[rs]:/, '').replace(/^@/, '').split(/\s+/)[0].toLowerCase()
};
const ctx = vm.createContext({ document, analyzerParser, localStorage: { getItem() {}, setItem() {} }, console });
const analyzerHtml = fs.readFileSync(path.join(root,'tools','remote_ccu_logs_analyzer.html'),'utf8');
const enumParserStart = analyzerHtml.indexOf('function parseEntityEnumEntries(');
vm.runInContext(analyzerHtml.slice(enumParserStart,analyzerHtml.indexOf('\n}',enumParserStart) + 2),ctx);
analyzerParser.entityComparisonRenderer = {enumEntries:ctx.parseEntityEnumEntries};
vm.runInContext(app, ctx);

test('release notes accurately describe analyzer screen coverage without claiming full parity', () => {
  const supported = Array.from(vm.runInContext('Object.keys(componentSections)', ctx));
  const match = analyzerHtml.match(/const SECTION_CONFIG = (\{[\s\S]*?\n\});/);
  const config = vm.runInNewContext(`(${match[1]})`);
  assert.equal(supported.length, 14);
  assert.equal(Object.keys(config).length, 28);
  assert.ok(supported.every(key => key in config));
  const release = JSON.parse(fs.readFileSync(path.join(root, 'toolkit_updates.json'), 'utf8'))
    .find(entry => entry.id === 'ccu-logs-comparison-235442b');
  assert.match(release.changes.join(' '), /14 of the analyzer's 25 component screens/);
  assert.match(release.changes.join(' '), /not full UI or feature parity/);
  assert.match(html, /<title>75F Toolkit - CCU Logs Comparison<\/title>/);
});

test('ZIP loading decodes analyzer companion files into separate document sections', async () => {
  const entries = [
    ['Renatus_Prefs.txt','preferences'], ['CCU_Info.txt','info'], ['Renatus_USB_Events.txt','usb'],
    ['Renatus_Messages.txt','messages'], ['EnergyAsAService.json','energy'], ['Renatus_Entity.json','entities']
  ].map(([name, text]) => ({name:`folder/${name}`, readText:async () => text}));
  const section = kind => (text, name) => ({parsed:{kind,text,name},entries:{}});
  const parser = {
    unzipBuffer:async () => entries, normalizePreferencesText:text => text,
    parsePrefsDocument:() => ({sections:{BACnet_Config:{parsed:{device:{id:1}}}}}),
    parseCcuInfoSection:section('info'), parseUsbEventsSection:section('usb'),
    parseMessagesSection:section('messages'), parseEnergySection:section('energy'),
    parseEntitySection:(text, name) => ({parsed:{entities:[{raw:{bacnetId:1}}],text,name},entries:{}}),
    hasBacnetData:() => true
  };
  const isolated = vm.createContext({document:{
    documentElement:{dataset:{}}, querySelectorAll(){return [];}, addEventListener(){},
    getElementById(){return {addEventListener(){},setAttribute(){},value:''};}
  }, analyzerParser:parser, localStorage:{getItem(){},setItem(){}}, console});
  vm.runInContext(app, isolated);
  const result = await isolated.loadArchive({name:'log.zip',arrayBuffer:async () => new ArrayBuffer(0)});
  assert.equal(result.document.sections.CCU_Info.parsed.kind, 'info');
  assert.equal(result.document.sections.Renatus_USB_Events.parsed.kind, 'usb');
  assert.equal(result.document.sections.Renatus_Messages.parsed.kind, 'messages');
  assert.equal(result.document.sections.EnergyAsA.parsed.kind, 'energy');
  assert.equal(result.document.sections.Renatus_Entity.parsed.entities.length, 1);
  assert.equal(result.config.device.id, 1);
  assert.equal(result.entities.length, 1);
  parser.parseMessagesSection = () => { throw new Error('invalid content'); };
  await assert.rejects(isolated.loadArchive({name:'log.zip',arrayBuffer:async () => new ArrayBuffer(0)}), /Could not decode Renatus_Messages.txt: invalid content/);
});

test('configuration comparisons distinguish values, missing keys and array order', () => {
  const result = ctx.buildComparison(
    { config: { zero: 0, gone: null, array: ['a', 'b'] } },
    { config: { zero: 1, added: false, array: ['b', 'a'] } }
  );
  const rows = Array.from(result.rows);
  assert.equal(rows.find(r => r.object === '$["zero"]').status, 'modified');
  assert.equal(rows.find(r => r.object === '$["gone"]').status, 'removed');
  assert.equal(rows.find(r => r.object === '$["added"]').status, 'added');
  assert.equal(rows.filter(r => r.object.includes('["array"]') && r.status === 'modified').length, 2);
  assert.match(result.warnings[0], /entity data is missing/i);
});

test('comparison handles more rows than the engine argument limit', () => {
  const config = {};
  for (let i = 0; i < 140000; i++) config[`key${i}`] = i;
  const result = ctx.buildComparison({config}, {config});
  assert.equal(result.rows.length, 140000);
  assert.equal(result.rows[139999].status, 'unchanged');
});

test('large entity comparisons do not spread hundreds of thousands of rows as arguments', () => {
  const raw = Object.fromEntries(Array.from({length:14}, (_, i) => [`field${i}`, i]));
  const entities = Array.from({length:10000}, (_, i) => ({raw:{...raw, id:`@entity${i}`}}));
  const log = {document:{sections:{Renatus_Entity:{parsed:{entities}}}}};
  const result = ctx.buildComparison(log, log);
  assert.equal(result.rows.filter(row => row.section === 'Renatus Entities').length, 160000);
});

test('Renatus comparisons ignore serialized source lines and classify entities once', () => {
  const record = (id,value,line) => ({id:`@${id}`,dis:id,category:'point',curVal:value,
    raw:{id:`@${id}`,dis:id,curVal:value,_rawLine:line}});
  const log = entities => ({document:{sections:{Renatus_Entity:{parsed:{entities}}}}});
  const result = ctx.buildComparison(
    log([record('changed',1,'old'),record('same',2,'old'),record('removed',3,'old')]),
    log([record('changed',9,'new'),record('same',2,'reformatted'),record('added',4,'new')])
  );
  const statuses = ctx.entityRecordStatuses(result.rows);
  assert.equal(statuses.size,4);
  assert.equal(statuses.get('Renatus Entities / changed'),'modified');
  assert.equal(statuses.get('Renatus Entities / same'),'unchanged');
  assert.equal(statuses.get('Renatus Entities / removed'),'removed');
  assert.equal(statuses.get('Renatus Entities / added'),'added');
  assert.ok(!result.rows.some(row => row.field.includes('_rawLine')));
});

test('Renatus status filters retain whole modified entities and selected columns', () => {
  vm.runInContext(`
    state.rows = [
      {section:'Renatus Entities',object:'Renatus Entities / one',field:'$["curVal"]',status:'modified',a:1,b:2},
      {section:'Renatus Entities',object:'Renatus Entities / one',field:'$["unit"]',status:'unchanged',a:'F',b:'F'},
      {section:'Renatus Entities',object:'Renatus Entities / two',field:'$["unit"]',status:'unchanged',a:'F',b:'F'}
    ];
    state.component = 'Renatus_Entity'; state.selectedFields = new Set();
    document.getElementById('sectionFilter').value = 'all';
    document.getElementById('statusFilter').value = 'modified';
    document.getElementById('search').value = '';
  `,ctx);
  assert.equal(ctx.filteredRows().length,2);
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Renatus Entities','$["unit"]'])]);`,ctx);
  assert.equal(ctx.filteredRows().length,1);
  const columns = ctx.entityComparisonColumns('entities');
  assert.deepEqual(Array.from(columns.filter(column => column.visible),column => column.title),
    ['Category & Entity ID','Display Name (dis)','Actions']);
  vm.runInContext(`state.rows = []; state.component = ''; state.selectedFields = new Set(); document.getElementById('statusFilter').value = 'all';`,ctx);
});

test('Renatus differences list every changed original key without humanizing names', () => {
  const rows = [
    {section:'Renatus Entities',object:'one',field:'$["curVal"]',status:'modified',a:1,b:2},
    {section:'Renatus Entities',object:'one',field:'$["rawData"]["sourceModelVersion"]',status:'modified',a:'old',b:'new'},
    {section:'Renatus Entities',object:'one',field:'$["unit"]',status:'removed',a:'F'},
    {section:'Renatus Entities',object:'one',field:'$["same"]',status:'unchanged',a:0,b:0}
  ];
  const differences = ctx.entityDifferenceRows(rows);
  assert.equal(differences.length,3);
  assert.deepEqual(Array.from(differences,row => ctx.entityDifferenceLabel(row.field)),
    ['curVal','rawData.sourceModelVersion','unit']);
  assert.equal(ctx.entityDifferenceLabel('$["key\\\"Name"]'),'key"Name');
  assert.equal(ctx.entityDifferenceLabel('$["values"][2]["curVal"]'),'values[2].curVal');
  const markup = differences.map(row => ctx.ccuComparisonEntry(row,ctx.entityDifferenceLabel(row.field))).join('');
  assert.equal((markup.match(/class="ccu-compare-entry"/g) || []).length,3);
  assert.match(markup,/sourceModelVersion/);
  assert.doesNotMatch(markup,/source Model Version|A:/);
});

test('Renatus priority-array deltas enumerate original level field names', () => {
  const row = {section:'Renatus Entities',object:'one',field:'$["priorityArray"]',status:'modified',
    a:[{level:8,value:1,who:'old'},{level:17,value:5}],
    b:[{level:8,value:2,who:'new'},{level:17,value:5}]};
  const differences = ctx.entityDifferenceRows([row]);
  assert.deepEqual(Array.from(differences,row => row.field),
    ['priorityArray[level=8].value','priorityArray[level=8].who']);
  assert.equal(differences[0].a,1);
  assert.equal(differences[0].b,2);
  assert.ok(ctx.entityComparisonColumns('entities').filter(column => column.visible)
    .every(column => !['Tags','Unit'].includes(column.title)));
  for (const view of ['points','writable']) {
    assert.ok(ctx.entityComparisonColumns(view).every(column => !column.fields.includes('unit')));
  }
});

test('Renatus enum deltas hide unchanged entries and match explicit indices', () => {
  const row = {section:'Renatus Entities',object:'one',field:'$["enum"]',status:'modified',
    a:'Cooling=0,Heating=2,OAO Damper=3,Old=9',b:'Cooling=0,Heating=2,Economizer Damper=3,New=10'};
  const differences = ctx.entityDifferenceRows([row]);
  assert.deepEqual(Array.from(differences,item => item.field),['enum[index=3]','enum[index=9]','enum[index=10]']);
  assert.equal(differences[0].a,'3 (OAO Damper)');
  assert.equal(differences[0].b,'3 (Economizer Damper)');
  assert.equal(differences[1].status,'removed');
  assert.equal(differences[2].status,'added');
  const positional = ctx.entityDifferenceRows([{...row,a:'Off,On,Auto',b:'Off,Occupied,Auto'}]);
  assert.equal(positional.length,1);
  assert.equal(positional[0].b,'1 (Occupied)');
  assert.equal(ctx.entityDifferenceRows([{...row,a:'On=1,Off=0',b:'Off=0,On=1'}]).length,0);
  assert.equal(ctx.entityDifferenceRows([{...row,a:'A=1,B=1',b:'C=1'}])[0].field,'$["enum"]');
  const added = ctx.entityDifferenceRows([{...row,status:'added',a:undefined,b:'Off=0,On=1'}]);
  assert.equal(added.length,2);
  assert.ok(added.every(item => item.status === 'added'));
  const markup = differences.map(item => ctx.ccuComparisonEntry(item,ctx.entityDifferenceLabel(item.field))).join('');
  assert.doesNotMatch(markup,/Cooling|Heating/);
  assert.match(markup,/Economizer Damper/);
});

test('Renatus subview searches index delta keys and before/after values without mutating records', () => {
  const entity = {id:'@point',dis:'Point',category:'point',isWritable:true,_searchText:'point temperature'};
  const rows = [
    {section:'Renatus Entities',object:'Renatus Entities / point',field:'$["bacnetId"]',status:'modified',a:123,b:456},
    {section:'Renatus Entities',object:'Renatus Entities / point',field:'$["sourceModelVersion"]',status:'modified',a:'previous-version',b:'current-version'}
  ];
  const result = ctx.entityComparisonSearchData({entities:[entity]},rows);
  for (const query of ['bacnetid','123','456','sourcemodelversion','previous-version','current-version','temperature']) {
    assert.ok(result.entities[0]._searchText.includes(query),query);
    assert.ok(result.writablePoints[0]._searchText.includes(query),query);
  }
  assert.equal(entity._searchText,'point temperature');
});

test('comparison search accepts copied IDs with a reference prefix or surrounding whitespace', () => {
  vm.runInContext(`
    state.component='Renatus_Entity'; state.selectedFields=new Set();
    state.rows=[{section:'Renatus Entities',object:'Renatus Entities / copied-id',field:'$["curVal"]',status:'modified',a:1,b:2}];
    document.getElementById('sectionFilter').value='all';
    document.getElementById('statusFilter').value='all';
    document.getElementById('search').value='  @copied-id  ';
  `,ctx);
  assert.equal(ctx.filteredRows().length,1);
  vm.runInContext(`state.component=''; state.rows=[]; document.getElementById('search').value='';`,ctx);
});

test('Renatus priority-level differences suppress duplicate activePriority deltas', () => {
  const rows = [
    {section:'Renatus Entities',object:'one',field:'$["activePriority"]["value"]',status:'modified',a:1,b:2},
    {section:'Renatus Entities',object:'one',field:'$["activePriority"]["lastModifiedTime"]',status:'modified',a:10,b:20},
    {section:'Renatus Entities',object:'one',field:'$["priorityArray"]',status:'modified',
      a:[{level:8,value:1,lastModifiedTime:10}],b:[{level:8,value:2,lastModifiedTime:20}]},
    {section:'Renatus Entities',object:'one',field:'$["dis"]',status:'modified',a:'Old',b:'New'}
  ];
  assert.deepEqual(Array.from(ctx.entityDifferenceRows(rows),row => row.field),
    ['priorityArray[level=8].value','priorityArray[level=8].lastModifiedTime','$["dis"]']);
  assert.equal(ctx.entityDifferenceRows(rows.slice(0,2)).length,2);
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Renatus Entities','$["priorityArray"]'])]);`,ctx);
  assert.equal(ctx.entityDifferenceRows(rows).length,2);
  vm.runInContext('state.selectedFields = new Set();',ctx);
  assert.match(html,/\.entity-current-value \* \{ white-space:normal !important; overflow-wrap:anywhere;/);
  assert.match(html,/\.entity-differences \.ccu-compare-value \.ccu-compact-delta \{ font-size:inherit; line-height:inherit;/);
});

test('embedded Renatus renderer reuses analyzer metrics and paginates its three views', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const isolatedDocument = {
    documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},
    getElementById(){return null;}
  };
  const real = vm.createContext({document:isolatedDocument,window:{addEventListener(){}},
    localStorage:{getItem(){},setItem(){}},console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const result = vm.runInContext(`
    const source = Array.from({length:126},(_,i) => ({id:'@point'+i,dis:'Point '+i,type:'point',
      writable:i===0,his:true,curVal:i,unit:'F'}));
    const parsed = analyzerParser.parseEntitySection(JSON.stringify(source),'entities.json').parsed;
    const pane = {};
    analyzerParser.entityComparisonRenderer.render(pane,parsed);
    const first = pane.innerHTML;
    analyzerParser.entityComparisonRenderer.actions.switchEntitySubView('points');
    analyzerParser.entityComparisonRenderer.render(pane,parsed,false);
    const points = pane.innerHTML;
    analyzerParser.entityComparisonRenderer.actions.switchEntitySubView('writable');
    analyzerParser.entityComparisonRenderer.render(pane,parsed,false);
    ({first,points,writable:pane.innerHTML,summary:analyzerParser.entityComparisonRenderer.summarize(parsed.entities,'entities.json',0)});
  `,real);
  assert.match(result.first,/Renatus Entities & Writable Priority Arrays Directory/);
  assert.equal((result.first.match(/class="metric-card/g) || []).length,8);
  assert.equal((result.first.match(/class="entity-item-row"/g) || []).length,50);
  assert.equal((result.points.match(/class="point-item-row"/g) || []).length,50);
  assert.equal((result.writable.match(/class="writable-item-row"/g) || []).length,1);
  assert.equal(result.summary.pointsCount,126);
  assert.equal(result.summary.writablePointsCount,1);
});

test('schedule references are parsed, rendered, searchable and retained in comparison filters', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser, real);
  const result = vm.runInContext(`(() => {
    const id = 'b8ed52dd-6632-45d9-baff-a4f9dff6426d';
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@point',dis:'Point',type:'point',scheduleRef:'@'+id},
      {id:'@other',dis:'Other',type:'point',schedule_ref:'@'+id},
      {id:'@'+id,dis:'Schedule',type:'schedule'},
      {id:'@unrelated',dis:'Unrelated',type:'point'}
    ]),'entities.json').parsed;
    const renderer = analyzerParser.entityComparisonRenderer;
    const query = renderer.referenceQuery('scheduleRef','@'+id);
    const pane = {};
    renderer.render(pane,parsed);
    const entitiesMarkup = pane.innerHTML;
    renderer.actions.switchEntitySubView('points');
    renderer.render(pane,parsed,false);
    return {parsed,query,entitiesMarkup,pointsMarkup:pane.innerHTML,
      matches:parsed.entities.map(entity => renderer.matchesSearch(entity,query))};
  })()`, real);
  const id = 'b8ed52dd-6632-45d9-baff-a4f9dff6426d';
  assert.equal(result.query, `((scheduleRef==\\"${id}\\" or scheduleRef==@${id}) or (id==\\"${id}\\" or id==@${id}))`);
  assert.equal(result.parsed.entities[0].scheduleRef.replace(/^@/, ''), id);
  assert.equal(result.parsed.entities[1].scheduleRef.replace(/^@/, ''), id);
  assert.deepEqual(Array.from(result.matches), [true,true,true,false]);
  assert.match(result.entitiesMarkup, /data-entity-reference="scheduleRef"/);
  assert.match(result.pointsMarkup, /data-entity-reference="scheduleRef"/);
  for (const field of ['scheduleRef','schedule_ref']) {
    vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Renatus Entities','$["${field}"]'])]);`,ctx);
    for (const view of ['entities','points']) {
      const title = view === 'entities' ? 'References' : 'Parent References';
      assert.equal(ctx.entityComparisonColumns(view).find(column => column.title === title).visible,true);
    }
  }
  vm.runInContext('state.selectedFields.clear()',ctx);
});

test('schedule and vacation rows use a wider merged cell while preserving references and other rows', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const markup = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@sched',dis:'Schedule',schedule:true,unoccupiedZoneSetback:5,scheduleGroup:2,temperatureMode:1,organization:'Mendon Upton Schools',reason:'those spaces needing extra time',siteRef:'@site',days:[{day:1,sthh:8,stmm:0,ethh:17,etmm:0}]},
      {id:'@vac',dis:'Vacation',vacation:true,schedule:true,organization:'<Facilities>',reason:'Annual closure',siteRef:'@site',range:{stdt:'2026-01-01',etdt:'2026-01-03'}},
      {id:'@point',dis:'Point',point:true,organization:'Not schedule metadata',siteRef:'@site',curVal:10,unit:'F'},
      {id:'@occupancy',dis:'Occupancy',building:true,occupancy:true,days:[{day:1,sthh:8,ethh:17}]}
    ]),'entities.json').parsed;
    const pane = {}; analyzerParser.entityComparisonRenderer.render(pane,parsed);
    return pane.innerHTML;
  })()`,real);
  const rows = [...markup.matchAll(/<tr class="entity-item-row[^"]*"[\s\S]*?<\/tr>/g)].map(match => match[0]);
  assert.equal(rows.length,4);
  for (const row of rows.slice(0,2)) {
    assert.match(row,/class="entity-item-row entity-schedule-row"/);
    assert.match(row,/class="entity-schedule-data" colspan="3"/);
    assert.match(row,/data-schedule-value/);
    assert.match(row,/data-schedule-references/);
    assert.match(row,/data-entity-reference="siteRef"/);
    assert.doesNotMatch(row,/max-width: 232px/);
  }
  assert.match(rows[0],/08:00 - 17:00/);
  assert.match(rows[0],/<div>unoccupiedZoneSetback - <strong>5<\/strong><\/div><div>scheduleGroup - <strong>2 \(Weekday \+ Weekend\)<\/strong><\/div><div>temperatureMode - <strong>1 \(Dual Setpoint Variable Deadband\)<\/strong><\/div><div>organization - <strong>Mendon Upton Schools<\/strong><\/div><div>reason - <strong>those spaces needing extra time<\/strong><\/div>/);
  assert.match(rows[1],/2026-01-01/);
  assert.match(rows[1],/<div data-schedule-value[^>]*><div><div>2026-01-01<\/div><div>2026-01-03<\/div><\/div>/);
  assert.match(rows[1],/<div>organization - <strong>&lt;Facilities&gt;<\/strong><\/div><div>reason - <strong>Annual closure<\/strong><\/div>/);
  assert.match(rows[3],/font-family: var\(--font-mono\); font-size: 11px;/);
  for (const row of rows.slice(2)) {
    assert.match(row,/class="entity-current-value"/);
    assert.doesNotMatch(row,/entity-schedule-data/);
    assert.doesNotMatch(row,/<div>organization -/);
  }
});

test('comparison field selection maps merged schedule cells without hiding actions or deltas', () => {
  const makeRow = () => {
    const value = {}, references = {};
    const cells = Array.from({length:6},() => ({classList:{add(){}}}));
    cells[3].querySelector = selector => selector === '[data-schedule-value]' ? value : references;
    return {cells,value,references,classList:{contains: name => name === 'entity-schedule-row'}};
  };
  for (const [field, expectedSpan, showValue, showRefs] of [
    ['',2,true,true], ['days',1,true,false], ['range',1,true,false],
    ['unoccupiedZoneSetback',1,true,false], ['scheduleGroup',1,true,false], ['temperatureMode',1,true,false],
    ['organization',1,true,false], ['reason',1,true,false], ['organizationRef',1,false,true],
    ['scheduleRef',1,false,true], ['pointDefinitionRef',1,false,true], ['point_definition_ref',1,false,true],
    ['specialScheduleRef',1,false,true], ['special_schedule_ref',1,false,true], ['vacationRef',1,false,true], ['vacation_ref',1,false,true],
    ['pointDefinitions',1,true,false], ['unit',0,false,false], ['dis',0,false,false]
  ]) {
    vm.runInContext(`state.selectedFields = new Set(${field ? `[JSON.stringify(['Renatus Entities','$["${field}"]'])]` : '[]'});`,ctx);
    const columns = ctx.entityComparisonColumns('entities');
    const row = makeRow();
    ctx.applyEntityComparisonColumns(row,columns,'entities');
    assert.equal(row.cells[3].hidden,expectedSpan === 0,field);
    assert.equal(row.cells[3].colSpan,Math.max(1,expectedSpan),field);
    assert.equal(row.value.hidden,!showValue,field);
    assert.equal(row.references.hidden,!showRefs,field);
    assert.equal(row.cells[4].hidden,false,field);
    assert.equal(row.cells[5].hidden,undefined,field);
  }
  vm.runInContext('state.selectedFields.clear()',ctx);
});

test('HayStackEntity schedule metadata preserves full quoted values in the shared renderer', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const markup = vm.runInContext(`(() => {
    const raw = 'HayStackEntity(Id=example, allEntries={example={id:@example dis:"School" organization:"Mendon Upton Schools" organizationRef:@org reason:"those spaces needing extra time" schedule scheduleGroup:2 temperatureMode:1 unoccupiedZoneSetback:5 days:[{day:1 sthh:6 ethh:18}]}})';
    const parsed = analyzerParser.parseEntitySection(raw,'entities.txt').parsed;
    const pane = {}; analyzerParser.entityComparisonRenderer.render(pane,parsed);
    return pane.innerHTML;
  })()`,real);
  assert.match(markup,/<div>organization - <strong>Mendon Upton Schools<\/strong><\/div><div>reason - <strong>those spaces needing extra time<\/strong><\/div>/);
  assert.match(markup,/<div>scheduleGroup - <strong>2 \(Weekday \+ Weekend\)<\/strong><\/div>/);
  assert.match(markup,/data-entity-reference="organizationRef"/);
});

test('special schedules render every date with range details and one final timestamp', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  real.raw = 'HayStackEntity(Id=example, allEntries={example={id:@example dis:"Special Event" lastModifiedDateTime:2026-11-29T17:45:49.637+00:00 UTC organization:"SIT_Vkc" range:{coolingUserLimitMax:85 coolingUserLimitMin:75 heatingUserLimitMax:80 coolingDeadband:2 etmm:45 coolVal:78 sthh:0.0 etdt:2026-12-05 heatingDeadband:2 ethh:23 heatVal:74 heatingUserLimitMin:70 stdt:2026-11-29 stmm:15} schedule shared special temp temperatureMode:0.0}})';
  const result = vm.runInContext(`(() => {
    const renderer = analyzerParser.entityComparisonRenderer;
    const parsed = analyzerParser.parseEntitySection(raw,'entities.txt').parsed;
    const pane = {}; renderer.render(pane,parsed);
    const inputs = [
      {id:'@single',schedule:true,special:true,range:{stdt:'2028-02-29',etdt:'2028-02-29',sthh:0,stmm:0,ethh:23,etmm:59,heatVal:0}},
      {id:'@invalid',schedule:true,special:true,range:{stdt:'2026-02-30',etdt:'2026-03-01'}},
      {id:'@large',schedule:true,special:true,range:{stdt:'2000-01-01',etdt:'2100-01-01'}},
      {id:'@ordinary',schedule:true,range:{stdt:'2026-01-01',etdt:'2026-01-02'}},
      {id:'@vac',vacation:true,schedule:true,range:{stdt:'2026-01-01',etdt:'2026-01-03'}}
    ];
    const json = analyzerParser.parseEntitySection(JSON.stringify(inputs),'entities.json').parsed;
    const jsonPane = {}; renderer.render(jsonPane,json);
    return {parsed,markup:pane.innerHTML,jsonMarkup:jsonPane.innerHTML};
  })()`,real);
  const content = result.markup.match(/<div data-schedule-value[^>]*>([\s\S]*?)<div style="margin-top: 6px;">/)[1];
  for (const date of ['2026-11-29','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05']) {
    assert.ok(content.includes(`${date} (00:15 - 23:45) (74 - 78) [70 - 80 (2) | 75 - 85 (2)]`),date);
  }
  assert.equal((content.match(/@Nov/g) || []).length,1);
  assert.match(content,/<div>2026-12-05 \(00:15 - 23:45\) \(74 - 78\) \[70 - 80 \(2\) \| 75 - 85 \(2\)\] @Nov[^<]+<\/div>/);
  assert.doesNotMatch(content,/No Schedule Events Configured/);
  assert.match(result.markup,/temperatureMode - <strong>0\.0 \(Dual Setpoint Fixed Deadband\)<\/strong>/);
  const rows = [...result.jsonMarkup.matchAll(/<tr class="entity-item-row[^"]*"[\s\S]*?<\/tr>/g)].map(match => match[0]);
  assert.match(rows[0],/2028-02-29 \(00:00 - 23:59\) heatVal: 0/);
  assert.match(rows[1],/invalid or missing date range/);
  assert.match(rows[2],/Showing 3660 of \d+ days/);
  assert.match(rows[3],/No Schedule Events Configured/);
  assert.match(rows[4],/2026-01-01/);
  assert.match(rows[4],/2026-01-03/);
});

test('special schedule displays midnight end and heat before cool on the timestamped date', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  real.raw = 'HayStackEntity(Id=example, allEntries={example={id:@example heating schedule lastModifiedDateTime:2026-12-12T18:10:48.387+00:00 UTC special organization:"SIT_Vkc" cooling range:{coolingUserLimitMax:90 coolingUserLimitMin:70 heatingUserLimitMax:70 coolingDeadband:0.5 etmm:0.0 coolVal:80 sthh:0.0 etdt:2026-12-12 heatingDeadband:0.5 ethh:24 heatVal:70 heatingUserLimitMin:60 stdt:2026-12-12 stmm:0.0} temperatureMode:1}})';
  const markup = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(raw,'entities.txt').parsed;
    const pane = {}; analyzerParser.entityComparisonRenderer.render(pane,parsed);
    return pane.innerHTML;
  })()`,real);
  assert.match(markup,/<div>2026-12-12 \(00:00 - 24:00\) \(70 - 80\) \[60 - 70 \(0\.5\) \| 70 - 90 \(0\.5\)\] @Dec[^<]+<\/div>/);
  assert.match(markup,/temperatureMode - <strong>1 \(Dual Setpoint Variable Deadband\)<\/strong>/);
  assert.match(markup,/organization - <strong>SIT_Vkc<\/strong>/);
});

test('schedule types preserve exact schedulable values and label incomplete fields', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const rows = vm.runInContext(`(() => {
    const values = {sthh:0,stmm:0,ethh:24,etmm:0,heatVal:70.5,coolVal:80.25,
      heatingUserLimitMin:60,heatingUserLimitMax:70,heatingDeadband:0.5,
      coolingUserLimitMin:70,coolingUserLimitMax:125,coolingDeadband:0};
    const range = {...values,stdt:'2026-12-12',etdt:'2026-12-12'};
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@normal',schedule:true,days:[{day:0,...values}]},
      {id:'@special',schedule:true,special:true,range},
      {id:'@vacation',schedule:true,vacation:true,range},
      {id:'@point-schedule',schedule:true,pointSchedule:true,pointDefinitions:[{dis:'Point',days:[{day:0,val:1,...values}]}]},
      {id:'@partial',schedule:true,days:[{day:1,sthh:8,heatVal:0,heatingDeadband:0.5,coolingUserLimitMin:70}]}
    ]),'entities.json').parsed;
    const pane = {}; analyzerParser.entityComparisonRenderer.render(pane,parsed);
    return [...pane.innerHTML.matchAll(/<tr class="entity-item-row[^"]*"[\\s\\S]*?<\\/tr>/g)].map(match=>match[0]);
  })()`,real);
  for (const row of Array.from(rows).slice(0,4)) {
    assert.ok(row.includes('(00:00 - 24:00) (70.5 - 80.25) [60 - 70 (0.5) | 70 - 125 (0)]'));
  }
  assert.match(rows[3],/Value - <strong>1<\/strong>/);
  assert.match(rows[4],/sthh: 8 heatVal: 0 heatingDeadband: 0\.5 coolingUserLimitMin: 70/);
  assert.doesNotMatch(rows[4],/NaN|undefined/);
});

test('point schedules parse nested Haystack and JSON definitions and render separate schedules', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const raw = String.raw`HayStackEntity(Id=sched, allEntries={sched={id:@sched point schedule pointSchedule dis:"Plant Override" organization:"SIT" reason:"Plant Override" pointDefinitions:[{days:[{day:0.0 sthh:7 stmm:0.0 ethh:19 etmm:0.0 val:1},{day:1 sthh:7 stmm:0 ethh:19 etmm:0 val:0}] dis:"Plant Override" id:@first unit:"en,m³/h,inH₂O,°F,cfm,bar,kWh" defaultValue:2 tags:"[override, plant]" query:"override and plant and schedulable and writable and point" scheduleGroup:3 builderType:"BUILDER"},{days:[{day:0 sthh:7 ethh:19 val:75}] dis:"Heating" id:@second unit:"°F" defaultValue:80 tags:"[shortDis]" query:"(shortDis == \"Building {Supply}\") and point" scheduleGroup:2 builderType:"BUILDER"}]}})`;
  real.raw = raw;
  const result = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(raw,'entities.txt').parsed;
    const pane = {}; analyzerParser.entityComparisonRenderer.render(pane,parsed);
    const input = [{id:'@json',schedule:true,pointSchedule:true,pointDefinitions:[{id:'@json-def',dis:'JSON',days:[{day:2,sthh:8,ethh:9,val:0}],defaultValue:0,tags:['a','b'],scheduleGroup:0}]}];
    const json = analyzerParser.parseEntitySection(JSON.stringify(input),'entities.json').parsed;
    const jsonPane = {}; analyzerParser.entityComparisonRenderer.render(jsonPane,json);
    return {parsed,markup:pane.innerHTML,jsonMarkup:jsonPane.innerHTML};
  })()`,real);
  const entity = result.parsed.entities[0];
  assert.equal(entity.category,'schedule');
  assert.equal(entity.pointDefinitions.length,2);
  assert.equal(entity.pointDefinitions[0].days.length,2);
  assert.equal(entity.pointDefinitions[1].query,'(shortDis == "Building {Supply}") and point');
  assert.match(result.markup,/ID - <strong>first<\/strong>/);
  assert.match(result.markup,/Query - <strong>override and plant and schedulable and writable and point<\/strong>/);
  assert.match(result.markup,/Tags - <strong>\[override, plant\]<\/strong>/);
  assert.match(result.markup,/Mon \(07:00 - 19:00\) Value - <strong>1<\/strong>/);
  assert.match(result.markup,/Tue \(07:00 - 19:00\) Value - <strong>0<\/strong>/);
  assert.match(result.markup,/Schedule Group - <strong>3 \(Everyday Schedule\)<\/strong>/);
  assert.match(result.markup,/border-top: 1px solid var\(--border-color\)/);
  assert.match(result.markup,/ID - <strong>second<\/strong>/);
  assert.match(result.jsonMarkup,/Default Value - <strong>0<\/strong>/);
  assert.match(result.jsonMarkup,/Tags - <strong>\[a, b\]<\/strong>/);
  assert.match(result.jsonMarkup,/Schedule Group - <strong>0 \(7 Day Schedule\)<\/strong>/);
});

test('point-definition references normalize and render in both entity and point views', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const result = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@a',point:true,pointDefinitionRef:'@def'},
      {id:'@b',point:true,point_definition_ref:'@def'}
    ]),'entities.json').parsed;
    const renderer = analyzerParser.entityComparisonRenderer;
    const pane = {}; renderer.render(pane,parsed);
    const entities = pane.innerHTML;
    renderer.actions.switchEntitySubView('points'); renderer.render(pane,parsed,false);
    return {parsed,entities,points:pane.innerHTML,match:parsed.entities.map(e => renderer.matchesSearch(e,'pointDefinitionRef==@def'))};
  })()`,real);
  assert.deepEqual(Array.from(result.match),[true,true]);
  assert.equal((result.entities.match(/data-entity-reference="pointDefinitionRef"/g) || []).length,2);
  assert.equal((result.points.match(/data-entity-reference="pointDefinitionRef"/g) || []).length,2);
  for (const entity of result.parsed.entities) assert.equal(entity.pointDefinitionRef,'@def');
  for (const field of ['pointDefinitionRef','point_definition_ref']) {
    vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Renatus Entities','$["${field}"]'])]);`,ctx);
    assert.equal(ctx.entityComparisonColumns('points').find(column => column.title === 'Parent References').visible,true);
  }
  vm.runInContext('state.selectedFields.clear()',ctx);
});

test('special schedule and vacation references normalize and render in both entity and point views', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const result = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@a',point:true,specialScheduleRef:'@special',vacationRef:'@vacation'},
      {id:'@b',point:true,special_schedule_ref:'@special',vacation_ref:'@vacation'}
    ]),'entities.json').parsed;
    const renderer = analyzerParser.entityComparisonRenderer;
    const pane = {}; renderer.render(pane,parsed);
    const entities = pane.innerHTML;
    renderer.actions.switchEntitySubView('points'); renderer.render(pane,parsed,false);
    return {parsed,entities,points:pane.innerHTML,
      match:parsed.entities.map(e => renderer.matchesSearch(e,'specialScheduleRef==@special and vacationRef==@vacation'))};
  })()`,real);
  assert.deepEqual(Array.from(result.match),[true,true]);
  for (const key of ['specialScheduleRef','vacationRef']) {
    assert.equal((result.entities.match(new RegExp(`data-entity-reference="${key}"`,'g')) || []).length,2);
    assert.equal((result.points.match(new RegExp(`data-entity-reference="${key}"`,'g')) || []).length,2);
    assert.ok(result.parsed.entities.every(entity => entity[key] === (key === 'vacationRef' ? '@vacation' : '@special')));
  }
  for (const field of ['specialScheduleRef','special_schedule_ref','vacationRef','vacation_ref']) {
    vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Renatus Entities','$["${field}"]'])]);`,ctx);
    assert.equal(ctx.entityComparisonColumns('points').find(column => column.title === 'Parent References').visible,true);
  }
  vm.runInContext('state.selectedFields.clear()',ctx);
});

test('Haystack and JSON list references render and search each member independently', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  real.raw = 'HayStackEntity(Id=example, allEntries={@example={id:@example room specialScheduleRef:[@first,@second] vacationRef:[@third,@fourth]}})';
  const result = vm.runInContext(`(() => {
    const renderer = analyzerParser.entityComparisonRenderer;
    const parsed = analyzerParser.parseEntitySection(raw,'entities.txt').parsed;
    const pane = {}; renderer.render(pane,parsed);
    const json = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@a',point:true,specialScheduleRef:['@first','@second'],vacationRef:['@third','@fourth']},
      {id:'@b',point:true,special_schedule_ref:'[@first, @second]',vacation_ref:'["@third","@fourth"]'},
      {id:'@empty',point:true,specialScheduleRef:[],vacationRef:'[]'},
      {id:'@bad',point:true,vacationRef:'[@broken'}
    ]),'entities.json').parsed;
    const jsonPane = {}; renderer.render(jsonPane,json);
    const entityView = jsonPane.innerHTML;
    renderer.actions.switchEntitySubView('points'); renderer.render(jsonPane,json,false);
    const query = renderer.referenceQuery('vacationRef','@fourth');
    return {parsed,markup:pane.innerHTML,json,entityView,points:jsonPane.innerHTML,query,
      match:json.entities.map(entity => renderer.matchesSearch(entity,query)),
      notMatch:json.entities.map(entity => renderer.matchesSearch(entity,'vacationRef!=@fourth')),
      presence:json.entities.map(entity => renderer.matchesSearch(entity,'vacationRef'))};
  })()`,real);
  assert.deepEqual(Array.from(result.parsed.entities[0].specialScheduleRef),['@first','@second']);
  assert.deepEqual(Array.from(result.parsed.entities[0].vacationRef),['@third','@fourth']);
  for (const [key, ids] of [['specialScheduleRef',['first','second']],['vacationRef',['third','fourth']]]) {
    assert.equal((result.markup.match(new RegExp(`data-entity-reference="${key}"`,'g')) || []).length,2);
    for (const id of ids) {
      assert.ok(result.markup.includes(`copyParentReference('${key}', '${id}'`));
      assert.ok(result.entityView.includes(`copyParentReference('${key}', '${id}'`));
      assert.ok(result.points.includes(`copyParentReference('${key}', '${id}'`));
    }
  }
  assert.deepEqual(Array.from(result.match),[true,true,false,false]);
  assert.deepEqual(Array.from(result.notMatch),[false,false,true,true]);
  assert.deepEqual(Array.from(result.presence),[true,true,false,true]);
  assert.match(result.entityView,/Unable to decode vacationRef/);
});

test('embedded parser preserves profile and equip markers alongside partial tag lists', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  const result = vm.runInContext(`(() => {
    const parsed = analyzerParser.parseEntitySection(JSON.stringify([
      {id:'@profile',dis:'Controller',tags:['diag'],_markers:['writable'],profile:'m:',equip:'m:'},
      {id:'@reference',dis:'Sensor',tags:['point'],profile:'m:',equipRef:'@profile'}
    ])).parsed;
    const renderer = analyzerParser.entityComparisonRenderer, pane = {};
    renderer.render(pane,parsed);
    return {category:parsed.entities[0].category,markers:parsed.entities[0].markers,
      matches:parsed.entities.map(entity => renderer.matchesSearch(entity,'profile and equip')),
      single:parsed.entities.map(entity => renderer.matchesSearch(entity,'profile')),markup:pane.innerHTML};
  })()`,real);
  assert.equal(result.category,'equip');
  assert.deepEqual(Array.from(result.markers).sort(),['diag','equip','profile','writable']);
  assert.deepEqual(Array.from(result.matches),[true,false]);
  assert.deepEqual(Array.from(result.single),[true,true]);
  assert.match(result.markup,/data-entity-tag="profile"/);
  assert.match(result.markup,/data-entity-tag="equip"/);
});

test('HayStackEntity value-tag presence combines with equipment markers', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},addEventListener(){},getElementById(){return null;}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  real.source = 'HayStackEntity(Id=test-equipment, allEntries={@test-equipment={bacnetType:"device" lastModifiedDateTime:2026-11-17T10:02:57.154+00:00 UTC tz:"New_York" roomRef:"@test-room" bacnetId:102027 dis:"Test-cpuecon-1020" zone profile:"HYPERSTATSPLIT_CPU" standalone cpu sourceModelVersion:"0.1.130" equip hyperstatsplit}})';
  const result = vm.runInContext(`(() => {
    const entity = analyzerParser.parseEntitySection(source).parsed.entities[0];
    const renderer = analyzerParser.entityComparisonRenderer;
    return {category:entity.category,profile:entity.raw.profile,
      combined:renderer.matchesSearch(entity,'profile and equip'),single:renderer.matchesSearch(entity,'profile'),
      absent:renderer.matchesSearch(entity,'profile and equipRef')};
  })()`,real);
  assert.equal(result.category,'equip');
  assert.equal(result.profile,'HYPERSTATSPLIT_CPU');
  assert.equal(result.combined,true);
  assert.equal(result.single,true);
  assert.equal(result.absent,false);
});

test('analyzer enum formatting is shared by comparison views, deltas and Excel', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},querySelectorAll(){return [];},querySelector(){return null;},addEventListener(){},
    getElementById(){return {value:'',addEventListener(){},setAttribute(){}};}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},
    console,TextDecoder,TextEncoder});
  vm.runInContext(parser,real);
  vm.runInContext(app,real);
  const result = vm.runInContext(`
    const makeEnumLog = (value,labels) => ({name:'synthetic.zip',document:{sections:{Renatus_Entity:
      analyzerParser.parseEntitySection(JSON.stringify([{id:'@enum',dis:'Mode',type:'point',writable:true,curVal:value,enum:labels}]),'entities.json')}}});
    state.A=makeEnumLog(14,'None=0,Discharge=14,Current TX=42'); state.B=makeEnumLog(42,'None=0,Discharge=14,Current sensor=42'); state.component='Renatus_Entity';
    state.rows=buildComparison(state.A,state.B).rows;
    const before=state.A.document.sections.Renatus_Entity.parsed.entities[0];
    const after=state.B.document.sections.Renatus_Entity.parsed.entities[0];
    const pane={};
    analyzerParser.entityComparisonRenderer.render(pane,state.B.document.sections.Renatus_Entity.parsed);
    const formatted=entityDifferenceRows(state.rows).map(row=>entityFormattedDifference(row,before,after));
    ({markup:pane.innerHTML,formatted,sheet:entityComparisonSheet(state.rows),
      sourceValue:after.curVal,canonical:state.rows.find(row=>row.field==='$["curVal"]')});
  `,real);
  assert.match(result.markup,/42 \(Current sensor\)/);
  const level = result.formatted.find(row => row.field === 'priorityArray[level=17].value');
  assert.equal(level.a,'14 (Discharge)');
  assert.equal(level.b,'42 (Current sensor)');
  assert.equal(result.canonical.a,14);
  assert.equal(result.canonical.b,42);
  assert.equal(result.sourceValue,42);
  assert.ok(result.sheet.rows[0].some(cell => cell.includes('42 (Current sensor)') && cell.includes('14 (Discharge)')));
});

test('flattening supports deep structures and reports circular data', () => {
  const root = {}, shared = {value:1};
  let node = root;
  for (let i = 0; i < 12000; i++) node = node.x = {};
  node.value = 42;
  assert.equal(Array.from(ctx.flatten(root).values())[0], 42);
  assert.equal(Array.from(ctx.flattenDecoded(root).values())[0], 42);
  assert.equal(ctx.flatten({a:shared,b:shared}).size, 2);
  root.loop = root;
  assert.throws(() => ctx.flatten(root), /Circular data cannot be compared/);
  assert.throws(() => ctx.flattenDecoded(root), /Circular data cannot be compared/);
});

test('object comparison matches names, highlights fields and reports additions and ambiguity', () => {
  const room = { dis: 'Room', raw: { dis: 'Room' } };
  const group = (name, value, points) => ({
    room, device: { dis: name, raw: { dis: name, bacnetType: 'device' } },
    objects: points.map(([dis, bacnetId]) => ({ dis, raw: { dis, bacnetType: 'analogInput', bacnetId } }))
  });
  const a = { entities: [group('Equip', 0, [['Point', 1], ['Old', 0], ['Duplicate', 2], ['Duplicate', 3]])] };
  const b = { entities: [group('Equip', 0, [['Point', 5], ['New', 0], ['Duplicate', 2]])] };
  const result = ctx.buildComparison(a, b);
  const rows = Array.from(result.rows);
  assert.ok(rows.some(r => r.object.endsWith('/ Point') && r.field === 'bacnetId' && r.status === 'modified' && r.a === 1 && r.b === 5));
  assert.ok(rows.some(r => r.object.endsWith('/ Old') && r.status === 'removed'));
  assert.ok(rows.some(r => r.object.endsWith('/ New') && r.field === 'bacnetId' && r.status === 'added' && r.b === 0));
  assert.ok(!rows.some(r => r.object.endsWith('/ Duplicate')));
  assert.ok(result.warnings.some(w => w.includes('duplicate')));
});

test('entities with fallback IDs instead of names are not matched', () => {
  const group = { room: { dis: 'Room', raw: { dis: 'Room' } }, device: { dis: 'Equip', raw: { dis: 'Equip', bacnetType: 'device' } }, objects: [{ dis: '@fallback', raw: { bacnetId: 1 } }] };
  const result = ctx.buildComparison({ entities: [group] }, { entities: [group] });
  assert.ok(result.warnings.some(w => w.includes('no display name')));
  assert.ok(!result.rows.some(r => r.object.includes('@fallback')));
  const added = { ...group, objects: [{ raw: { dis: 'New', bacnetId: 2 } }] };
  const incomplete = ctx.buildComparison({ entities: [group] }, { entities: [added] });
  assert.ok(!incomplete.rows.some(r => r.status === 'added' || r.status === 'removed'));
});

test('duplicate parent names suppress potentially false changes on both sides', () => {
  const room = { id: '@room', raw: { dis: 'Room' } };
  const group = id => ({ room, device: { id, raw: { dis: 'Equip', bacnetType: 'device' } }, objects: [{ raw: { dis: 'Point', bacnetId: 1 } }] });
  const result = ctx.buildComparison({ entities: [group('@one'), group('@two')] }, { entities: [group('@one')] });
  assert.equal(result.rows.length, 0);
  assert.ok(result.warnings.some(w => w.includes('ambiguous')));
});

test('stable IDs reveal renamed or moved rooms, equipment and points', () => {
  const group = (room, equip, point) => ({
    room: { id:'@room', raw:{ id:'@room', dis:room } },
    device: { id:'@equip', raw:{ id:'@equip', dis:equip, bacnetType:'device' } },
    objects: [{ id:'@point', raw:{ id:'@point', dis:point, bacnetId:1, bacnetType:'analogInput' } }]
  });
  const result = ctx.buildComparison(
    { entities:[group('Room A','Equipment A','Point A')] },
    { entities:[group('Room B','Equipment B','Point B')] }
  );
  for (const [field, before, after] of [['Room','Room A','Room B'],['Equipment','Equipment A','Equipment B'],['Point','Point A','Point B']]) {
    assert.ok(result.rows.some(row => row.field === field && row.a === before && row.b === after && row.status === 'modified'), field);
  }
  assert.ok(!result.rows.some(row => row.field === 'Object' && ['added','removed'].includes(row.status)));
});

test('duplicate IDs do not pair or become false name-based additions', () => {
  const group = points => ({ room:{ id:'@room', raw:{dis:'Room'} }, device:{ id:'@equip', raw:{dis:'Equip',bacnetType:'device'} }, objects:points.map(([id, dis]) => ({id, raw:{id, dis, bacnetId:1}})) });
  const result = ctx.buildComparison(
    {entities:[group([['@same','First'],['@same','Second']])]},
    {entities:[group([['@other','First']])]}
  );
  assert.ok(result.warnings.some(w => w.includes('duplicate entity ID')));
  assert.ok(!result.rows.some(row => row.object.endsWith('/ First')));
});

test('name fallback matches changed IDs and retains real additions and removals', () => {
  const group = (id, points) => ({
    room:{id:'@room', raw:{dis:'Room'}},
    device:{id, raw:{id, dis:'Equip', bacnetType:'device'}},
    objects:points.map(([pointId, dis, bacnetId]) => ({id:pointId, raw:{id:pointId, dis, bacnetId}}))
  });
  const result = ctx.buildComparison(
    {entities:[group('@old-equip', [['@old-point','Point',1],['@removed','Removed',2]])]},
    {entities:[group('@new-equip', [['@new-point','Point',3],['@added','Added',4]])]}
  );
  assert.ok(result.rows.some(row => row.object.endsWith('/ Point') && row.field === 'bacnetId' && row.status === 'modified'));
  assert.ok(result.rows.some(row => row.object.endsWith('/ Removed') && row.field === 'Object' && row.status === 'removed'));
  assert.ok(result.rows.some(row => row.object.endsWith('/ Added') && row.field === 'Object' && row.status === 'added'));
});

test('conflicting device and point IDs do not match or generate false changes', () => {
  const room = {id:'@room', raw:{dis:'Room'}};
  const a = {room, device:{id:'@shared',raw:{id:'@shared',dis:'Equip',bacnetType:'device'}}, objects:[]};
  const b = {room, device:{id:'@other',raw:{id:'@other',dis:'Equip',bacnetType:'device'}}, objects:[{id:'@shared',raw:{id:'@shared',dis:'Point',bacnetId:1}}]};
  const result = ctx.buildComparison({entities:[a]}, {entities:[b]});
  assert.ok(result.warnings.some(w => w.includes('conflicting device/object')));
  assert.ok(!result.rows.some(row => row.object.endsWith('/ Point') || row.status === 'modified'));
});

test('embedded parser detects renames and point moves', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  assert.ok(parser);
  const isolatedDocument = {
    documentElement:{dataset:{}}, querySelectorAll(){return [];}, addEventListener(){},
    getElementById(){return {addEventListener(){}, setAttribute(){}, value:''};}
  };
  const real = vm.createContext({document:isolatedDocument, window:{addEventListener(){}}, localStorage:{getItem(){},setItem(){}}, console, TextDecoder, TextEncoder});
  vm.runInContext(parser, real);
  vm.runInContext(app, real);
  const records = (room, equip, point) => [
    {id:'@room',dis:room,type:'room'},
    {id:'@equip',dis:equip,type:'equip',roomRef:'@room',bacnetType:'device'},
    {id:'@point',dis:point,type:'point',equipRef:'@equip',bacnetType:'analogInput',bacnetId:1}
  ];
  real.inputA = JSON.stringify(records('Old Room','Old Equip','Old Point'));
  real.inputB = JSON.stringify(records('New Room','New Equip','New Point'));
  const result = vm.runInContext(`buildComparison(
    {entities:analyzerParser.parseEntitySection(inputA).parsed.entities},
    {entities:analyzerParser.parseEntitySection(inputB).parsed.entities}
  )`, real);
  for (const [field, before, after] of [['Room','Old Room','New Room'],['Equipment','Old Equip','New Equip'],['Point','Old Point','New Point']]) {
    assert.ok(result.rows.some(row => row.field === field && row.a === before && row.b === after && row.status === 'modified'), field);
  }
  const moved = equipRef => [
    {id:'@room1',dis:'Room 1',type:'room'},
    {id:'@room2',dis:'Room 2',type:'room'},
    {id:'@equip1',dis:'Equip 1',type:'equip',roomRef:'@room1',bacnetType:'device'},
    {id:'@equip2',dis:'Equip 2',type:'equip',roomRef:'@room2',bacnetType:'device'},
    {id:'@point',dis:'Point',type:'point',equipRef,bacnetType:'analogInput',bacnetId:1}
  ];
  real.inputA = JSON.stringify(moved('@equip1'));
  real.inputB = JSON.stringify(moved('@equip2'));
  const moveResult = vm.runInContext(`buildComparison(
    {entities:analyzerParser.parseEntitySection(inputA).parsed.entities},
    {entities:analyzerParser.parseEntitySection(inputB).parsed.entities}
  )`, real);
  for (const [field, before, after] of [['Room','Room 1','Room 2'],['Equipment','Equip 1','Equip 2']]) {
    assert.ok(moveResult.rows.some(row => row.object.endsWith('/ Point') && row.field === field && row.a === before && row.b === after && row.status === 'modified'), field);
  }
  assert.ok(!moveResult.rows.some(row => row.object.endsWith('/ Point') && row.field === 'Object' && ['added','removed'].includes(row.status)));
});

test('unique IDs match even when parent names are duplicated', () => {
  const room = {id:'@room', raw:{dis:'Room'}};
  const group = (id, pointId, value) => ({room, device:{id,raw:{id,dis:'Equip',bacnetType:'device'}},
    objects:[{id:pointId,raw:{id:pointId,dis:'Point',bacnetId:value}}]});
  const result = ctx.buildComparison(
    {entities:[group('@a','@p1',1),group('@b','@p2',2)]},
    {entities:[group('@a','@p1',3),group('@b','@p2',2)]}
  );
  assert.ok(result.rows.some(row => row.field === 'bacnetId' && row.a === 1 && row.b === 3 && row.status === 'modified'));
  assert.ok(!result.rows.some(row => ['added','removed'].includes(row.status)));
});

test('missing source does not produce false additions or removals', () => {
  const result = ctx.buildComparison({ config: { id: 1 }, entities: [] }, {});
  assert.equal(result.rows.length, 0);
  assert.equal(result.warnings.length, 2);
});

test('diagnostic histories match stable timestamps instead of generated row numbers', () => {
  const document = (messages, events, cycles) => ({sections:{
    Renatus_Messages:{parsed:{messages}}, Renatus_USB_Events:{parsed:{events}}, rebootDataCache:{parsed:{cycles}}
  }});
  const result = ctx.buildComparison(
    {document:document([{id:1,timeToken:'100',payload:'old'},{id:2,timeToken:'200',payload:'same'}],
      [{id:1,timestamp:'2026-01-01 10:00:00',status:'INFO'}],
      [{cycleNumber:1,startTime:1000,completeTime:2000,status:'Normal'}])},
    {document:document([{id:1,timeToken:'200',payload:'same'},{id:2,timeToken:'100',payload:'new'}],
      [{id:4,timestamp:'2026-01-01 10:00:00',status:'ERROR'}],
      [{cycleNumber:2,startTime:1000,completeTime:2500,status:'Slow'}])}
  );
  assert.ok(result.rows.some(r => r.section === 'Renatus Messages' && r.field === 'payload' && r.a === 'old' && r.b === 'new' && r.status === 'modified'));
  assert.ok(result.rows.some(r => r.section === 'USB Events' && r.field === 'status' && r.status === 'modified'));
  assert.ok(result.rows.some(r => r.section === 'Reboot Cycles' && r.field === 'completeTime' && r.status === 'modified'));
  assert.ok(!result.rows.some(r => r.field === 'id' || r.field === 'cycleNumber' || r.field === 'Record'));
});

test('history ambiguity and missing sections never create false additions or removals', () => {
  const log = messages => ({document:{sections:{Renatus_Messages:{parsed:{messages}}}}});
  const result = ctx.buildComparison(
    log([{timeToken:'100',payload:'first'},{timeToken:'100',payload:'second'},{timeToken:'N/A',receivedTime:'N/A',payload:'unknown'}]),
    log([{timeToken:'100',payload:'changed'},{timeToken:'300',payload:'new'}])
  );
  assert.ok(result.warnings.some(w => w.includes('duplicated')));
  assert.ok(result.warnings.some(w => w.includes('without timestamps')));
  assert.ok(!result.rows.some(r => r.section === 'Renatus Messages'));
  const missing = ctx.buildComparison(log([{timeToken:'100'}]), {document:{sections:{}}});
  assert.ok(missing.warnings.some(w => w.includes('Renatus Messages is missing')));
  assert.ok(!missing.rows.some(r => r.section === 'Renatus Messages'));
  const added = ctx.buildComparison(log([]), log([{timeToken:'300',payload:'new'}]));
  assert.ok(added.rows.some(r => r.section === 'Renatus Messages' && r.field === 'Record' && r.status === 'added'));
});

test('message raw IDs take precedence over timestamps and ambiguous IDs are excluded', () => {
  const log = messages => ({document:{sections:{Renatus_Messages:{parsed:{messages}}}}});
  const result = ctx.buildComparison(
    log([{rawObj:{id:'stable'},timeToken:'100',payload:'old'}, {rawObj:{id:'duplicate'},timeToken:'200'}, {rawObj:{id:'duplicate'},timeToken:'300'}]),
    log([{rawObj:{id:'stable'},timeToken:'101',payload:'new'}, {rawObj:{id:'other'},timeToken:'200'}])
  );
  assert.ok(result.rows.some(r => r.field === 'payload' && r.a === 'old' && r.b === 'new' && r.status === 'modified'));
  assert.ok(result.warnings.some(w => w.includes('record ID(s) are duplicated')));
  assert.ok(!result.rows.some(r => r.object.endsWith('/ 200')));
  const noTime = ctx.buildComparison(log([{rawObj:{id:'same'},payload:'old'}]),log([{rawObj:{id:'same'},payload:'new'}]));
  assert.ok(noTime.rows.some(r => r.field === 'payload' && r.status === 'modified'));
});

test('history comparisons use actual analyzer-decoded USB, message and reboot records', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const doc = {documentElement:{dataset:{}},addEventListener(){},querySelectorAll(){return [];},
    getElementById(){return {addEventListener(){},setAttribute(){},value:''};}};
  const real = vm.createContext({document:doc,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},console,TextEncoder,TextDecoder});
  vm.runInContext(parser, real);
  vm.runInContext(app, real);
  const result = vm.runInContext(`(() => {
    const make = (status, completed) => ({document:{sections:{
      Renatus_USB_Events:analyzerParser.parseUsbEventsSection(JSON.stringify([{timestamp:'2026-01-01 10:00:00',type:'EVENT',status}])),
      Renatus_Messages:analyzerParser.parseMessagesSection(JSON.stringify([{timeToken:'100',handlingStatus:status,payload:'sample'}])),
      rebootDataCache:analyzerParser.parsePrefsDocument('1 - Reboot Started: 2026-01-01 10:00:00\\n2 - Reboot Completed: 2026-01-01 10:00:' + completed).sections.rebootDataCache
    }}});
    return buildComparison(make('INFO','01'),make('ERROR','02'));
  })()`, real);
  assert.ok(result.rows.some(r => r.section === 'USB Events' && r.field === 'status' && r.status === 'modified'));
  assert.ok(result.rows.some(r => r.section === 'Renatus Messages' && r.field === 'handlingStatus' && r.status === 'modified'));
  assert.ok(result.rows.some(r => r.section === 'Reboot Cycles' && r.field === 'durationMs' && r.status === 'modified'));
});

test('requested decoded components compare their own fields and stable entities', () => {
  const keys = ['CCU_Info','a75f.io.renatus_preferences','ccu_devsetting','ccu_sequences','system_settings','backfill_cache','ccu_sanity_report','HyperstatFanMode'];
  const make = value => {
    const sections = Object.fromEntries(keys.map(key => [key, {parsed:{summary:{value}, list:[value, 2]}, entries:{}}]));
    sections.Renatus_Entity = {parsed:{entities:[{raw:{id:'@entity',dis:'Point',value},priorityArray:[{level:1,value}]}]}};
    sections.ccu_alerts = {parsed:{alerts:[{rawItem:{_id:'alert'},title:'Alert',severity:value}]}};
    sections.rebootDataCache = {parsed:{cycles:[{startTime:1000,completeTime:value}]}};
    return {document:{sections}};
  };
  const result = ctx.buildComparison(make(1), make(2));
  for (const section of ['CCU System Info','CCU Preferences','Dev Settings','CCU Sequences','System Settings','Backfill Cache','Sanity Report','HyperStat Fan Mode','Renatus Entities','Predefined Alerts','Reboot Cycles']) {
    assert.ok(result.rows.some(row => row.section === section && row.status === 'modified'), section);
  }
  assert.ok(result.rows.some(row => row.section === 'Renatus Entities' && row.field.includes('priorityArray') && row.status === 'modified'));
  assert.ok(result.rows.some(row => row.section === 'System Settings' && row.object.includes('list') && row.status === 'modified'));
});

test('system info matches interfaces by name and properties by key', () => {
  const make = (interfaces, entries) => ({document:{sections:{CCU_Info:{parsed:{
    networkInfo:{interfaces}, entries,
    categories:{additional:{title:'Additional System Properties',items:Object.entries(entries).map(([key,value]) => ({key,value}))}}
  }}}}});
  const result = ctx.buildComparison(
    make([{name:'eth0',inetAddr:'old'}, {name:'wlan0',inetAddr:'same'}, {name:'old',inetAddr:'x'}], {'Example':'old','Gone':'x'}),
    make([{name:'wlan0',inetAddr:'same'}, {name:'eth0',inetAddr:'new'}, {name:'new',inetAddr:'y'}], {'Example':'new','Added':'y'})
  );
  const rows = Array.from(result.rows);
  assert.ok(rows.some(r => r.object === 'Network / eth0' && r.field === '$["inetAddr"]' && r.status === 'modified'));
  assert.ok(rows.some(r => r.object === 'Network / wlan0' && r.field === '$["inetAddr"]' && r.status === 'unchanged'));
  assert.ok(rows.some(r => r.object === 'Network / old' && r.field === 'Record' && r.status === 'removed'));
  assert.ok(rows.some(r => r.object === 'Network / new' && r.field === 'Record' && r.status === 'added'));
  assert.ok(rows.some(r => r.object === 'System properties' && r.field === 'Example' && r.status === 'modified'));
  assert.ok(rows.some(r => r.object === 'System properties' && r.field === 'Gone' && r.status === 'removed'));
  assert.ok(rows.some(r => r.object === 'System properties' && r.field === 'Added' && r.status === 'added'));
  assert.ok(!rows.some(r => r.object.includes('["categories"]') || r.object.includes('["interfaces"]')));
  const ambiguous = ctx.buildComparison(make([{name:'eth0'},{name:'eth0'},{name:''}], {}), make([{name:'eth0'},{name:'new'}], {}));
  assert.ok(ambiguous.warnings.some(w => /duplicate identities/.test(w)));
  assert.ok(ambiguous.warnings.some(w => /without stable IDs/.test(w)));
  assert.ok(!ambiguous.rows.some(r => r.object.startsWith('Network / ')));
});

test('network inline deltas do not repeat the displayed target value', () => {
  const row = {field:'$["inetAddr"]', status:'modified', a:'old', b:'new'};
  assert.equal(ctx.ccuNetworkDeltaText(row, true), 'old');
  assert.equal(ctx.ccuNetworkDeltaText(row, false), 'inet Addr: new ← old');
  assert.equal(ctx.ccuNetworkDeltaText({...row, status:'added', a:undefined}, true), 'Added in B');
  assert.equal(ctx.ccuNetworkDeltaText({...row, status:'removed', b:undefined}, false), 'inet Addr: Removed from A (old)');
});

test('compact analyzer deltas preserve values not displayed by the analyzer', () => {
  const row = {status:'modified',a:'old',b:'new'};
  assert.equal(ctx.ccuDeltaText(row, 'Version', true), 'old');
  assert.equal(ctx.ccuDeltaText(row, 'Hidden field', false), 'Hidden field: new ← old');
  assert.equal(ctx.ccuDeltaText({...row,status:'added',a:undefined}, 'Version', true), 'Added in B');
  assert.equal(ctx.ccuDeltaText({...row,status:'removed',b:undefined}, 'Version', false), 'Version: Removed from A (old)');
});

test('system info excludes duplicate derived summary and preserves secondary tablet fields', () => {
  const make = value => ({document:{sections:{CCU_Info:{parsed:{
    entries:{'Device Model':value}, categories:{device:{title:'Device',items:[{key:'Device Model',value}]}},
    summary:{deviceModel:value}, totalProperties:1, tabletInfo:{deviceModel:value},
    networkInfo:{interfaces:[]}
  }}}}});
  const result = ctx.buildComparison(make('Old model'), make('New model'));
  assert.ok(result.rows.some(row => row.object === '$["tabletInfo"]["deviceModel"]' && row.status === 'modified'));
  assert.ok(result.rows.some(row => row.object === 'System properties' && row.field === 'Device Model' && row.status === 'modified'));
  assert.ok(!result.rows.some(row => row.object.startsWith('$["summary"]') || row.object === '$["totalProperties"]' || row.object === '$["networkInfo"]'));
});

test('system info matches app processes and permissions without array-order changes', () => {
  const app = (norm, version, processes, permissions) => ({
    norm, name:norm, size:'1M', pids:processes.map(p => p.pid), processes,
    packageInfo:{versionName:version, runtimePermissions:permissions}, hiddenPackage:null
  });
  const process = (pid, rss) => ({pid, name:`process${pid}`, rss});
  const permission = (name, granted) => ({name, granted});
  const log = (apps, memoryDetails, output = '') => ({document:{sections:{CCU_Info:{parsed:{bundleApps:{apps,launcherStatus:{status:'Success'},mtklog:{path:'/sdcard/mtklog',raw:output}},memoryDetails}}}}});
  const before = log([
    app('one','1',[process('1','10'),process('2','20')],[permission('alpha',true),permission('beta',false)]),
    app('gone','1',[],[])
  ], {summary:{totalRam:'1G'},meminfo:{MemFree:{kb:100}},vmStat:{cpu:{us:'5'}}}, 'old output');
  const after = log([
    app('new','1',[],[]),
    app('one','2',[process('2','21'),process('1','10')],[permission('beta',true),permission('alpha',true)])
  ], {summary:{totalRam:'2G'},meminfo:{MemFree:{kb:200}},vmStat:{cpu:{us:'6'}}}, 'new output');
  const result = ctx.buildComparison(before, after), rows = Array.from(result.rows);
  assert.ok(rows.some(r => r.object === 'Bundle Apps / one' && r.field === '$["packageInfo"]["versionName"]' && r.status === 'modified'));
  assert.ok(rows.some(r => r.object.includes('Processes') && r.field === '$["rss"]' && r.status === 'modified' && r.a === '20' && r.b === '21'));
  assert.ok(rows.some(r => r.object.endsWith('Active permissions / beta') && r.field === '$["granted"]' && r.status === 'modified'));
  assert.ok(rows.some(r => r.object === 'Bundle Apps / one' && r.field === '$["pids"]' && r.status === 'unchanged'));
  assert.ok(rows.some(r => r.object === 'Bundle Apps / gone' && r.field === 'Record' && r.status === 'removed'));
  assert.ok(rows.some(r => r.object === 'Bundle Apps / new' && r.field === 'Record' && r.status === 'added'));
  assert.ok(rows.some(r => r.object === '$["memoryDetails"]["meminfo"]["MemFree"]["kb"]' && r.status === 'modified'));
  assert.ok(rows.some(r => r.object === '$["bundleApps"]["mtklog"]["output"]' && r.status === 'modified'));
  assert.ok(!rows.some(r => r.object.includes('["bundleApps"]["apps"]')));
  const duplicate = ctx.buildComparison(log([app('dup','1',[],[]),app('dup','2',[],[])], {}), log([app('dup','3',[],[])], {}));
  assert.ok(duplicate.warnings.some(w => /apps.*duplicate identities/.test(w)));
  assert.ok(!duplicate.rows.some(r => r.object.startsWith('Bundle Apps / dup')));
  const missing = ctx.buildComparison(log([app('','1',[],[])], {}), log([app('new','1',[],[])], {}));
  assert.ok(missing.warnings.some(w => /apps.*without stable IDs/.test(w)));
  assert.ok(!missing.rows.some(r => r.object === 'Bundle Apps / new'));
  const nested = ctx.buildComparison(
    log([app('one','1',[process('1','10'), process('1','20')],[permission('alpha',true),permission('alpha',false)])], {}),
    log([app('one','1',[process('1','11')],[permission('alpha',true)])], {})
  );
  assert.ok(nested.warnings.some(w => /Processes.*duplicate identities/.test(w)));
  assert.ok(nested.warnings.some(w => /Active permissions.*duplicate identities/.test(w)));
  assert.ok(!nested.rows.some(r => r.object.includes('Processes / ') || r.object.includes('Active permissions / ')));
});

test('missing bundle storage paths do not imply that an app is uninstalled', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const real = vm.createContext({document,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},console,TextEncoder,TextDecoder});
  vm.runInContext(parser, real);
  const result = vm.runInContext(`(() => {
    const data = analyzerParser.parseCcuInfoSection('Demo App size:\\ndu: /data/app/demo: No such file or directory').parsed;
    return {app: data.bundleApps.apps[0], rendered: analyzerParser.renderCcuBundleAppsSection(data.bundleApps)};
  })()`, real);
  assert.equal(result.app.size, 'Storage path not found');
  assert.equal(result.app.sizePath, '/data/app/demo');
  assert.equal(result.app.sizeExists, false);
  assert.match(result.rendered, /Storage path not found/);
  assert.match(result.rendered, /STATUS UNKNOWN/);
  assert.doesNotMatch(result.rendered, /NOT INSTALLED|Not installed/);
});

test('BACnet analyzer hierarchy keeps same-named records separate and groups removed records by A', () => {
  const rows = [
    {section:'Objects',object:'same',bacnetRecord:0,field:'Room',status:'unchanged',a:'Room',b:'Room'},
    {section:'Objects',object:'same',bacnetRecord:0,field:'Equipment',status:'unchanged',a:'Device',b:'Device'},
    {section:'Objects',object:'same',bacnetRecord:0,field:'Point',status:'unchanged',a:'Point',b:'Point'},
    {section:'Objects',object:'same',bacnetRecord:1,field:'Room',status:'removed',a:'Room'},
    {section:'Objects',object:'same',bacnetRecord:1,field:'Equipment',status:'removed',a:'Device'},
    {section:'Objects',object:'same',bacnetRecord:1,field:'Point',status:'removed',a:'Point'}
  ];
  const groups = ctx.bacnetComparisonGroups(rows);
  const records = groups.get('Room').get('Device');
  assert.equal(records.length, 2);
  assert.equal(records[0].get('Point').status, 'unchanged');
  assert.equal(records[1].get('Point').status, 'removed');
  const filtered = ctx.bacnetComparisonGroups([rows[5]], rows);
  assert.equal(filtered.get('Room').get('Device').length, 1);
  assert.equal(filtered.get('Room').get('Device')[0].get('Room').a, 'Room');
  assert.equal(filtered.get('Room').get('Device')[0].get('Point').status, 'removed');
});

test('BACnet summaries and status filters classify complete records rather than fields', () => {
  vm.runInContext(`state.component = 'BACnet_Config'; state.selectedFields.clear(); state.rows = [
    {section:'Objects',object:'Added',bacnetRecord:0,field:'Object',status:'added',b:'Present'},
    {section:'Objects',object:'Added',bacnetRecord:0,field:'Point',status:'added',b:'Added'},
    {section:'Objects',object:'Added',bacnetRecord:0,field:'unit',status:'added',b:'C'},
    {section:'Objects',object:'Modified',bacnetRecord:1,field:'Point',status:'unchanged',a:'Modified',b:'Modified'},
    {section:'Objects',object:'Modified',bacnetRecord:1,field:'unit',status:'removed',a:'C'},
    {section:'Objects',object:'Modified',bacnetRecord:1,field:'minVal',status:'added',b:0},
    {section:'Objects',object:'Unchanged',bacnetRecord:2,field:'Point',status:'unchanged',a:'Unchanged',b:'Unchanged'},
    {section:'Objects',object:'Removed',bacnetRecord:3,field:'Object',status:'removed',a:'Present'},
    {section:'Objects',object:'Removed',bacnetRecord:3,field:'Point',status:'removed',a:'Removed'},
    {section:'Configuration',object:'$["one"]',field:'',status:'modified',a:1,b:2},
    {section:'Configuration',object:'$["two"]',field:'',status:'modified',a:1,b:2}
  ]`, ctx);
  const statuses = ctx.bacnetRecordStatuses(ctx.componentRows());
  assert.deepEqual(Array.from(statuses.values()), ['added','modified','unchanged','removed']);
  document.getElementById('sectionFilter').value = 'all';
  document.getElementById('search').value = '';
  document.getElementById('comparisonMode').value = 'inline';
  document.getElementById('statusFilter').value = 'modified';
  ctx.render();
  assert.equal(ctx.filteredRows().filter(row => row.section === 'Objects').length, 3);
  assert.ok(ctx.filteredRows().filter(row => row.section === 'Objects').every(row => row.object === 'Modified'));
  assert.match(document.getElementById('summary').innerHTML, /kpi-value modified">1<\/div>.*?2 configuration fields/);
  document.getElementById('statusFilter').value = 'unchanged';
  assert.deepEqual(Array.from(ctx.filteredRows(), row => row.object), ['Unchanged']);
  document.getElementById('statusFilter').value = 'added';
  assert.ok(ctx.filteredRows().every(row => row.object === 'Added'));
  document.getElementById('comparisonMode').value = 'diff';
  document.getElementById('statusFilter').value = 'modified';
  assert.ok(ctx.filteredRows().every(row => row.status !== 'unchanged'));
  vm.runInContext('state.component = null', ctx);
});

test('BACnet hierarchy counts each displayed device or point once by its overall status', () => {
  const record = (...pairs) => new Map(pairs.map(([field,status]) => [field,{field,status}]));
  const records = [
    record(['Object','added'],['Point','added'],['unit','added']),
    record(['Point','unchanged'],['unit','added'],['minVal','removed']),
    record(['Point','unchanged'],['unit','unchanged']),
    record(['Object','removed'],['Point','removed'])
  ];
  assert.deepEqual({...ctx.bacnetGroupStatusCounts(records)}, {modified:1,added:1,removed:1,unchanged:1});
  assert.deepEqual({...ctx.bacnetGroupStatusCounts(records.slice(1,2))}, {modified:1,added:0,removed:0,unchanged:0});
  const badges = ctx.bacnetGroupStatusBadges(records);
  for (const status of ['modified','added','removed','unchanged']) assert.match(badges, new RegExp(`1 ${status}`));
});

test('BACnet equipment profile versions remain filterable comparison fields', () => {
  const group = version => ({
    room:{id:'@room',raw:{dis:'Room'}},
    device:{id:'@device',category:'equip',raw:{id:'@device',dis:'Device',bacnetType:'device',domainName:'profile',sourceModelVersion:version}},
    objects:[]
  });
  const result = ctx.buildComparison({entities:[group('1')]}, {entities:[group('2')]});
  const row = result.rows.find(item => item.field === 'sourceModelVersion');
  assert.equal(row.status, 'modified');
  assert.equal(row.a, '1');
  assert.equal(row.b, '2');
  assert.equal(row.bacnetGroup.version, '2');
});

test('section options are limited to the selected analyzer component', () => {
  vm.runInContext("state.component = 'BACnet_Config'", ctx);
  document.getElementById('sectionFilter').value = 'USB Events';
  ctx.updateSectionFilter();
  const options = document.getElementById('sectionFilter').innerHTML;
  assert.match(options, /BACnet configuration/);
  assert.match(options, /Exposed objects/);
  assert.doesNotMatch(options, /USB Events|Renatus Messages|Reboot Cycles/);
  assert.equal(document.getElementById('sectionFilter').value, 'all');
  vm.runInContext("state.component = 'Renatus_USB_Events'", ctx);
  ctx.updateSectionFilter();
  assert.match(document.getElementById('sectionFilter').innerHTML, /USB Events/);
  assert.doesNotMatch(document.getElementById('sectionFilter').innerHTML, /Exposed objects/);
  vm.runInContext('state.component = null', ctx);
});
test('BACnet selected fields restrict table and Excel columns while preserving identity', () => {
  vm.runInContext(`state.selectedFields.clear(); state.selectedFields.add(JSON.stringify(['Objects','unit']))`, ctx);
  assert.deepEqual(Array.from(ctx.bacnetComparisonColumns()), ['Point','unit']);
  const rows = ['Room','Equipment','Point','unit','bacnetId'].map(field => ({
    section:'Objects',object:'Point',field,status:'unchanged',a:field,b:field
  }));
  const sheet = ctx.bacnetComparisonSheet(rows, rows);
  assert.deepEqual(Array.from(sheet.headers), ['Room / CCU','Equipment / Device','Status','dis','unit']);
  assert.equal(sheet.rows[0].length, sheet.headers.length);
  vm.runInContext(`state.selectedFields.add(JSON.stringify(['Objects','bacnetId']))`, ctx);
  assert.deepEqual(Array.from(ctx.bacnetComparisonColumns()), ['Point','bacnetId','unit']);
  vm.runInContext('state.selectedFields.clear()', ctx);
});

test('BACnet Excel uses one row per record with inline changes and equipment selection', () => {
  const fields = [
    ['Room','Room','Room','unchanged'], ['Equipment','Device','Device','unchanged'],
    ['Point','Point','Point','unchanged'], ['unit','C','F','modified'],
    ['maxVal',10,20,'modified']
  ].map(([field,a,b,status]) => ({section:'Objects',object:'Point',bacnetRecord:0,field,a,b,status}));
  const other = fields.map(row => ({...row,object:'Other',bacnetRecord:1,
    ...(row.field === 'Equipment' ? {a:'Other device',b:'Other device'} : {})}));
  const all = [...fields,...other];
  const sheet = ctx.bacnetComparisonSheet(all, all);
  assert.equal(sheet.rows.length, 2);
  assert.equal(sheet.rows[0][2], 'modified');
  assert.equal(sheet.rows[0][sheet.headers.indexOf('unit')], 'C → F');
  assert.equal(sheet.rows[0][sheet.headers.indexOf('maxVal')], '10 → 20');
  assert.equal(sheet.cellStyles[0][sheet.headers.indexOf('unit')], 'modified');
  assert.equal(ctx.bacnetComparisonSheet(all, all, '1').rows.length, 1);
  assert.equal(ctx.bacnetComparisonSheet(all, all, '1').rows[0][1], 'Other device');
  const filtered = ctx.bacnetComparisonSheet([fields[3]], all);
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0][3], 'Point');
});

test('BACnet Excel identifies field additions, removals, renames and entire record changes', () => {
  vm.runInContext('state.selectedFields.clear()', ctx);
  const field = (record, name, a, b, status) => ({
    section:'Objects',object:`record ${record}`,bacnetRecord:record,field:name,a,b,status
  });
  const rows = [
    field(0,'Room','Old room','New room','modified'),
    field(0,'Equipment','Old device','New device','modified'),
    field(0,'Point','Old point','New point','modified'),
    field(0,'bacnetId',0,1,'modified'),
    field(0,'unit',undefined,'F','added'),
    field(0,'maxVal',10,undefined,'removed'),
    field(0,'minVal',0,0,'unchanged'),
    field(1,'Object',undefined,'Present','added'),
    field(1,'Room',undefined,'New room','added'),
    field(1,'Equipment',undefined,'New device','added'),
    field(1,'Point',undefined,'New point','added'),
    field(1,'bacnetId',undefined,2,'added'),
    field(2,'Object','Present',undefined,'removed'),
    field(2,'Room','Old room',undefined,'removed'),
    field(2,'Equipment','Old device',undefined,'removed'),
    field(2,'Point','Old point',undefined,'removed'),
    field(2,'bacnetId',3,undefined,'removed')
  ];
  const sheet = ctx.bacnetComparisonSheet(rows, rows);
  const modified = sheet.rows.find(row => row[2] === 'modified');
  assert.equal(modified[0], 'Old room → New room');
  assert.equal(modified[1], 'Old device → New device');
  assert.equal(modified[3], 'Old point → New point');
  assert.equal(modified[sheet.headers.indexOf('bacnetId')], '0 → 1');
  assert.equal(modified[sheet.headers.indexOf('unit')], '— → F');
  assert.equal(modified[sheet.headers.indexOf('maxVal')], '10 → —');
  assert.equal(modified[sheet.headers.indexOf('minVal')], '0');
  const added = sheet.rows.find(row => row[2] === 'added');
  const removed = sheet.rows.find(row => row[2] === 'removed');
  assert.equal(added[3], 'New point');
  assert.equal(added[sheet.headers.indexOf('bacnetId')], '2');
  assert.equal(removed[3], 'Old point');
  assert.equal(removed[sheet.headers.indexOf('bacnetId')], '3');
  assert.equal(sheet.cellStyles[sheet.rows.indexOf(modified)][sheet.headers.indexOf('unit')], 'added');
  assert.equal(sheet.cellStyles[sheet.rows.indexOf(modified)][sheet.headers.indexOf('maxVal')], 'removed');
});

test('BACnet field picker excludes unrelated component keys and clears their selections', () => {
  vm.runInContext(`state.component = 'BACnet_Config'; state.rows = [
    {section:'Configuration',object:'$["device"]["ipDeviceInstanceNum"]',field:''},
    {section:'Objects',object:'Point',field:'bacnetId'},
    {section:'USB Events',object:'Event',field:'timestamp'},
    {section:'CCU System Info',object:'$["tabletInfo"]["kernelVersion"]',field:''}
  ]; state.selectedFields.clear(); state.selectedFields.add(JSON.stringify(['USB Events','timestamp']))`, ctx);
  document.getElementById('fieldSearch').value = '';
  ctx.updateFieldFilter();
  const options = document.getElementById('fieldOptions').innerHTML;
  assert.match(options, /ipDeviceInstanceNum|bacnetId/);
  assert.doesNotMatch(options, /timestamp|kernelVersion/);
  assert.equal(vm.runInContext('state.selectedFields.size', ctx), 0);
  vm.runInContext('state.component = null', ctx);
});
test('network, memory and bundle apps expose analyzer renderers and focused filters', () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  const real = vm.createContext({document,window:{addEventListener(){}},localStorage:{getItem(){},setItem(){}},console,TextEncoder,TextDecoder});
  vm.runInContext(parser, real);
  const rendered = vm.runInContext(`(() => {
    const data = analyzerParser.parseCcuInfoSection('Build Number: sample\\nNetwork Configuration:\\neth0  Link encap:Ethernet\\n  inet addr:10.0.0.1  Bcast:10.0.0.255  Mask:255.255.255.0\\nMemory details:\\nMemTotal: 1024 kB\\nDemo App size:\\n1M /data/app/demo').parsed;
    return [analyzerParser.renderCcuMemorySection(data.memoryDetails), analyzerParser.renderCcuBundleAppsSection(data.bundleApps), analyzerParser.renderCcuNetworkSection(data.networkInfo)];
  })()`, real);
  assert.match(rendered[0], /RAM Allocation Breakdown/);
  assert.match(rendered[0], /Physical RAM/);
  assert.match(rendered[0], /Full \/proc\/meminfo Metrics/);
  assert.match(rendered[1], /Active System Packages/);
  assert.match(rendered[1], /ccu-app-header/);
  assert.match(rendered[2], /ccu-net-header/);
  assert.match(rendered[2], /inet addr/);
  assert.match(rendered[2], /RX Traffic/);
  document.getElementById('statusFilter').value = 'all';
  document.getElementById('sectionFilter').value = 'all';
  document.getElementById('search').value = '';
  vm.runInContext('state.selectedFields.clear()', ctx);
  assert.equal(ctx.ccuFullAnalyzerView(), true);
  document.getElementById('statusFilter').value = 'changes';
  assert.equal(ctx.ccuFullAnalyzerView(), false);
  document.getElementById('statusFilter').value = 'all';
  vm.runInContext(`state.selectedFields.add('field')`, ctx);
  assert.equal(ctx.ccuFullAnalyzerView(), false);
  vm.runInContext('state.selectedFields.clear()', ctx);
});

test('selecting the BACnet Room field selects only room records', () => {
  vm.runInContext(`state.component = 'BACnet_Config'; state.rows = [
    {section:'Objects',object:'Room',field:'Room',status:'unchanged',a:'Room',b:'Room',bacnetGroup:{recordCategory:'room'}},
    {section:'Objects',object:'Device',field:'Room',status:'unchanged',a:'Room',b:'Room',bacnetGroup:{recordCategory:'equip'}},
    {section:'Objects',object:'Point',field:'Room',status:'unchanged',a:'Room',b:'Room',bacnetGroup:{recordCategory:'point'}}
  ]; state.selectedFields.clear(); state.selectedFields.add(JSON.stringify(['Objects','Room']))`, ctx);
  document.getElementById('sectionFilter').value = 'all';
  document.getElementById('statusFilter').value = 'all';
  document.getElementById('search').value = '';
  assert.deepEqual(Array.from(ctx.filteredRows(), row => row.object), ['Room']);
  vm.runInContext('state.selectedFields.clear(); state.component = null', ctx);
});
test('inline and diff modes share component filtering and toggle default status', () => {
  vm.runInContext(`state.component = 'CCU_Info'; state.selectedFields.clear(); state.rows = [
    {section:'CCU System Info',object:'$["model"]',field:'',status:'modified',a:'Old',b:'New'},
    {section:'CCU System Info',object:'$["version"]',field:'',status:'unchanged',a:'1',b:'1'},
    {section:'System Settings',object:'$["other"]',field:'',status:'modified',a:'x',b:'y'}
  ]`, ctx);
  document.getElementById('sectionFilter').value = 'all';
  document.getElementById('search').value = '';
  const mode = document.getElementById('comparisonMode');
  mode.value = 'inline'; mode.handlers.change();
  assert.equal(document.getElementById('statusFilter').value, 'all');
  assert.match(document.getElementById('inlineRows').innerHTML, /New<span class="comparison-previous modified"[^>]*>Old<\/span>/);
  assert.doesNotMatch(document.getElementById('inlineRows').innerHTML, /Before:|After:/);
  assert.doesNotMatch(document.getElementById('inlineRows').innerHTML, /other/);
  assert.equal(document.getElementById('diffTable').hidden, true);
  mode.value = 'diff'; mode.handlers.change();
  assert.equal(document.getElementById('statusFilter').value, 'changes');
  assert.equal(document.getElementById('diffTable').hidden, false);
  assert.equal(ctx.filteredRows().length, 1);
  vm.runInContext('state.component = null', ctx);
});

test('generated analyzer parser stays synchronized', () => {
  require('node:child_process').execFileSync(process.execPath, [path.join(root, 'scripts', 'build_ccu_comparison_parser.js'), '--check'], { cwd: root });
});

test('comparison provides separate labeled ZIP upload, drop and clear controls', () => {
  for (const side of ['A', 'B']) {
    assert.match(html, new RegExp(`id="pane${side}"`));
    assert.match(html, new RegExp(`for="file${side}">📂 Upload ZIP`));
    assert.match(html, new RegExp(`id="file${side}" class="hidden-file-input" type="file" accept="\\.zip,application/zip"`));
    assert.match(html, new RegExp(`id="clear${side}"`));
  }
  assert.match(app, /event\.dataTransfer\.files\[0\]/);
  assert.match(app, /selectArchive\(side, null\)/);
});

test('input panel can be collapsed and reopened', () => {
  ctx.setInputsExpanded(false);
  assert.equal(document.getElementById('comparisonInputs').hidden, true);
  assert.equal(document.getElementById('toggleInputs')['aria-expanded'], 'false');
  ctx.setInputsExpanded(true);
  assert.equal(document.getElementById('comparisonInputs').hidden, false);
  assert.equal(document.getElementById('toggleInputs')['aria-expanded'], 'true');
});

test('comparison and export selection follow section, field, status and search filters', () => {
  vm.runInContext('state.component = null', ctx);
  vm.runInContext(`state.rows = [
    {section:'Configuration', object:'path', field:'', status:'modified', a:0, b:1},
    {section:'Objects', object:'room', field:'bacnetId', status:'added', a:undefined, b:2},
    {section:'Objects', object:'other', field:'unit', status:'unchanged', a:'C', b:'C'}
  ]`, ctx);
  document.getElementById('sectionFilter').value = 'Objects';
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Objects', 'bacnetId'])])`, ctx);
  document.getElementById('statusFilter').value = 'changes';
  document.getElementById('search').value = 'room';
  const rows = ctx.filteredRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].field, 'bacnetId');
  document.getElementById('search').value = 'no match';
  assert.equal(ctx.filteredRows().length, 0);
  document.getElementById('search').value = '';
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Objects', 'unit'])])`, ctx);
  assert.equal(ctx.filteredRows().length, 0);
  document.getElementById('statusFilter').value = 'all';
  assert.equal(ctx.filteredRows()[0].field, 'unit');
  vm.runInContext('state.selectedFields.clear()', ctx);
  document.getElementById('sectionFilter').value = 'all';
  assert.equal(ctx.filteredRows().length, 3);
});

test('component tabs follow analyzer order and isolate BACnet and other comparisons', () => {
  vm.runInContext(`state.A = {document:{sections:{Renatus_Messages:{},CCU_Info:{},BACnet_Config:{}}}};
    state.B = {document:{sections:{BACnet_Config:{},Renatus_Messages:{}}}};
    state.component = null;
    state.rows = [
      {section:'Configuration',object:'x',field:'',status:'modified',a:1,b:2},
      {section:'Objects',object:'room',field:'unit',status:'modified',a:'C',b:'F'},
      {section:'Renatus Messages',object:'message',field:'payload',status:'modified',a:'old',b:'new'}
    ]; state.selectedFields.clear();`, ctx);
  document.getElementById('sectionFilter').value = 'all';
  document.getElementById('statusFilter').value = 'all';
  document.getElementById('search').value = '';
  ctx.renderComponentTabs();
  const tabs = document.getElementById('componentTabs');
  assert.ok(tabs.innerHTML.indexOf('CCU System Info') < tabs.innerHTML.indexOf('BACnet Config'));
  assert.equal(vm.runInContext('state.component', ctx), 'BACnet_Config');
  assert.deepEqual(Array.from(ctx.filteredRows(), row => row.section), ['Configuration','Objects']);
  const button = {dataset:{component:'Renatus_Messages'}};
  tabs.contains = target => target === button;
  tabs.handlers.click({target:{closest:() => button},currentTarget:tabs});
  assert.deepEqual(Array.from(ctx.filteredRows(), row => row.section), ['Renatus Messages']);
  assert.match(document.getElementById('summary').innerHTML, /kpi-value modified">1/);
  button.dataset.component = 'CCU_Info';
  tabs.handlers.click({target:{closest:() => button},currentTarget:tabs});
  assert.equal(ctx.filteredRows().length, 0);
  assert.match(document.getElementById('componentNotice').textContent, /analyzer-style sections/);
  vm.runInContext('state.component = null', ctx);
});

test('component tabs default to preferences when present and preserve manual selections', () => {
  vm.runInContext(`state.A = {document:{sections:{CCU_Info:{}, BACnet_Config:{}, 'a75f.io.renatus_preferences':{}}}};
    state.B = {document:{sections:{CCU_Info:{}, BACnet_Config:{}}}};
    state.component = null; state.rows = []; state.selectedFields.clear();`, ctx);
  ctx.renderComponentTabs();
  assert.equal(vm.runInContext('state.component', ctx), 'a75f.io.renatus_preferences');
  const tabs = document.getElementById('componentTabs');
  assert.ok(tabs.innerHTML.indexOf('CCU Preferences') < tabs.innerHTML.indexOf('CCU System Info'));
  vm.runInContext(`state.component = 'CCU_Info'`, ctx);
  ctx.renderComponentTabs();
  assert.equal(vm.runInContext('state.component', ctx), 'CCU_Info');
  vm.runInContext(`state.component = 'CCU_Info'`, ctx);
  ctx.selectArchive('A', null);
  assert.equal(vm.runInContext('state.component', ctx), null);
});

test('preference token comparison formats each side using its own site without changing raw values', () => {
  vm.runInContext(`state.A = {document:{zone:'America/New_York', sections:{'a75f.io.renatus_preferences':{parsed:{lastTimeToken:'1796997612749'}}}}};
    state.B = {document:{zone:'Asia/Kolkata', sections:{'a75f.io.renatus_preferences':{parsed:{lastTimeToken:'1796997612750'}}}}}`, ctx);
  const row = vm.runInContext('buildComparison(state.A,state.B).rows', ctx).find(item => item.object === '$["lastTimeToken"]');
  assert.equal(row.status, 'modified');
  const formatted = ctx.formatComparisonRow(row);
  assert.equal(formatted.a, '1796997612749\n[America/New_York]');
  assert.equal(formatted.b, '1796997612750\n[Asia/Kolkata]');
  assert.equal(row.a, '1796997612749');
  assert.equal(ctx.formatComparisonRow({...row, b:undefined}).b, undefined);
  assert.equal(ctx.formatComparisonRow({...row, object:'$["city"]'}).a, row.a);
});

test('field picker searches, selects multiple fields, preserves sections, and clears unavailable selections', () => {
  vm.runInContext(`state.rows = [
    {section:'Configuration', object:'$["x<y"]', field:'', status:'modified'},
    {section:'Objects', object:'Room A', field:'unit', status:'unchanged'},
    {section:'Objects', object:'Room B', field:'unit', status:'added'},
    {section:'Objects', object:'Room B', field:'bacnetId', status:'modified'}
  ]`, ctx);
  const section = document.getElementById('sectionFilter');
  const options = document.getElementById('fieldOptions');
  const fieldSearch = document.getElementById('fieldSearch');
  section.value = 'all';
  fieldSearch.value = '';
  vm.runInContext('state.selectedFields.clear()', ctx);
  ctx.updateFieldFilter();
  assert.match(options.innerHTML, /Config: \$\[&quot;x&lt;y&quot;\]/);
  assert.equal((options.innerHTML.match(/Object: unit/g) || []).length, 1);
  const unit = JSON.stringify(['Objects', 'unit']), config = JSON.stringify(['Configuration', '$["x<y"]']);
  assert.equal(vm.runInContext(`state.fieldOptions.has(JSON.stringify(['Objects','unit']))`, ctx), true);
  options.handlers.change({target:{type:'checkbox',value:unit,checked:true}});
  assert.equal(vm.runInContext('state.selectedFields.size', ctx), 1);
  options.handlers.change({target:{type:'checkbox',value:config,checked:true}});
  assert.equal(document.getElementById('fieldSummary').textContent, '2 fields selected');
  fieldSearch.value = 'unit';
  fieldSearch.handlers.input();
  assert.match(options.innerHTML, /Object: unit/);
  assert.doesNotMatch(options.innerHTML, /Object: bacnetId/);
  assert.match(options.innerHTML, / checked/);
  section.value = 'Configuration';
  document.getElementById('statusFilter').value = 'all';
  document.getElementById('search').value = '';
  assert.equal(ctx.filteredRows().length, 1);
  section.value = 'Objects';
  assert.equal(ctx.filteredRows().length, 2);
  vm.runInContext(`state.rows = state.rows.filter(row => row.section !== 'Configuration')`, ctx);
  ctx.updateFieldFilter();
  assert.equal(document.getElementById('fieldSummary').textContent, '1 field selected');
  fieldSearch.value = '';
  document.getElementById('clearFields').handlers.click();
  assert.equal(document.getElementById('fieldSummary').textContent, 'All fields');
  assert.equal(ctx.filteredRows().length, 3);
});

test('hierarchy fields can be filtered like other object fields', () => {
  vm.runInContext(`state.rows = [
    {section:'Objects',object:'Room / Equip / Point',field:'Room',status:'modified',a:'Old',b:'Room'},
    {section:'Objects',object:'Room / Equip / Point',field:'Point',status:'modified',a:'Old',b:'Point'}
  ]`, ctx);
  document.getElementById('sectionFilter').value = 'Objects';
  vm.runInContext('state.selectedFields.clear()', ctx);
  document.getElementById('statusFilter').value = 'all';
  document.getElementById('search').value = '';
  ctx.updateFieldFilter();
  assert.match(document.getElementById('fieldOptions').innerHTML, /Object: Room/);
  assert.match(document.getElementById('fieldOptions').innerHTML, /Object: Point/);
  vm.runInContext(`state.selectedFields.add(JSON.stringify(['Objects', 'Point']))`, ctx);
  assert.equal(ctx.filteredRows().length, 1);
  assert.equal(ctx.filteredRows()[0].field, 'Point');
});

test('field picker closes outside and on Escape without clearing selections', () => {
  const picker = document.getElementById('fieldFilter');
  const summary = document.getElementById('fieldSummary');
  const inside = {}, outside = {};
  picker.contains = target => target === inside;
  summary.focus = () => { summary.focused = true; };
  vm.runInContext(`state.selectedFields = new Set(['selected'])`, ctx);
  picker.open = true;
  document.handlers.click({target:inside});
  assert.equal(picker.open, true);
  document.handlers.click({target:outside});
  assert.equal(picker.open, false);
  picker.open = true;
  picker.handlers.focusout({currentTarget:picker, relatedTarget:inside});
  assert.equal(picker.open, true);
  picker.handlers.focusout({currentTarget:picker, relatedTarget:outside});
  assert.equal(picker.open, false);
  picker.open = true;
  let prevented = false;
  picker.handlers.keydown({currentTarget:picker, key:'Escape', preventDefault(){prevented = true;}});
  assert.equal(picker.open, false);
  assert.equal(summary.focused, true);
  assert.equal(prevented, true);
  assert.equal(vm.runInContext('state.selectedFields.size', ctx), 1);
});

test('Excel export gives feedback, blocks repeats and recovers after failure', async () => {
  const timers = [], nodes = new Map(), downloads = [];
  let fail = false, calls = 0;
  const doc = {
    documentElement:{dataset:{}}, addEventListener(){}, querySelectorAll(){return [];},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, {addEventListener(){},setAttribute(name,value){this[name] = value;},value:''});
      return nodes.get(id);
    },
    createElement() { return {click(){downloads.push(this.download);},remove(){}}; },
    body:{appendChild(){}}
  };
  const parser = {buildMultiSheetXlsxFile(){calls++; if (fail) throw new Error('test failure'); return new Uint8Array([1]);}};
  const real = vm.createContext({document:doc, analyzerParser:parser, localStorage:{getItem(){},setItem(){}},
    console:{warn(){},error(){}}, Blob, URL:{createObjectURL(){return 'blob:test';},revokeObjectURL(){}},
    setTimeout(callback, delay){timers.push({callback,delay});}});
  vm.runInContext(app, real);
  vm.runInContext(`state.A = {name:'a.zip'}; state.B = {name:'b.zip'}; state.rows = []`, real);
  doc.getElementById('sectionFilter').value = 'all';
  doc.getElementById('statusFilter').value = 'all';
  const button = doc.getElementById('exportExcel');
  const pending = real.exportComparisonExcel();
  assert.equal(button.disabled, true);
  assert.equal(button['aria-busy'], 'true');
  assert.match(button.textContent, /Preparing/);
  await real.exportComparisonExcel();
  assert.equal(calls, 0);
  timers.shift().callback();
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(downloads.length, 1);
  assert.equal(button.disabled, true);
  assert.equal(doc.getElementById('exportStatus').textContent, 'Download started.');
  timers.find(timer => timer.delay === 1500).callback();
  await pending;
  assert.equal(button.disabled, false);
  assert.equal(button['aria-busy'], 'false');
  fail = true;
  const failed = real.exportComparisonExcel();
  timers.find(timer => timer.delay === 50 && timer !== undefined && timer !== null && timer.callback).callback();
  await failed;
  assert.equal(button.disabled, false);
  assert.match(doc.getElementById('error').textContent, /test failure/);
  assert.equal(doc.getElementById('exportStatus').textContent, 'Export failed.');
});

test('Excel export preserves status and affected-value colors and current filters', async () => {
  const parser = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('const analyzerParser = (() =>'));
  let downloaded, filename;
  const nodes = new Map();
  const exportDocument = {
    documentElement: {dataset:{}}, addEventListener(){},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, {addEventListener(){}, setAttribute(){}, value:'', selectedOptions:[{textContent:'All fields'}]});
      return nodes.get(id);
    },
    querySelectorAll() { return []; },
    createElement() { return {click(){ filename = this.download; }, remove(){}}; },
    body: {appendChild(){}}
  };
  const real = vm.createContext({
    document:exportDocument, window:{addEventListener(){}}, localStorage:{getItem(){},setItem(){}},
    URL:{createObjectURL(blob){ downloaded = blob; return 'blob:test'; }, revokeObjectURL(){}},
    Blob, TextDecoder, TextEncoder, console, setTimeout(callback, delay){ if (delay !== 1000) queueMicrotask(callback); }
  });
  vm.runInContext(parser, real);
  vm.runInContext(app, real);
  vm.runInContext(`state.A = {name:'a.zip'}; state.B = {name:'b.zip'}; state.warnings = ['Example warning'];
    state.rows = ['added','removed','modified','unchanged'].map(status => ({
      section:'Objects',object:'Room / Equip / Point',field:status,status,a:'before',b:'after'
    }));`, real);
  for (const [id, value] of [['sectionFilter','Objects'], ['fieldSearch',''], ['statusFilter','all'], ['search','']]) {
    exportDocument.getElementById(id).value = value;
  }
  real.updateFieldFilter();
  const unzip = async blob => {
    const bytes = Buffer.from(await blob.arrayBuffer());
    const files = new Map();
    for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
      const size = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26), extraLength = bytes.readUInt16LE(offset + 28);
      const start = offset + 30 + nameLength + extraLength;
      files.set(bytes.toString('utf8', offset + 30, offset + 30 + nameLength), bytes.toString('utf8', start, start + size));
      offset = start + size;
    }
    return files;
  };
  await real.exportComparisonExcel();
  assert.equal(filename, 'ccu_bacnet_comparison.xlsx');
  let files = await unzip(downloaded);
  const styles = files.get('xl/styles.xml');
  for (const color of ['FFD1FAE5','FF065F46','FFFEE2E2','FF991B1B','FFFEF3C7','FF92400E']) assert.ok(styles.includes(color), color);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  for (const [cell, style] of [['D2',3],['E2',0],['F2',3],['D3',4],['E3',4],['F3',0],['D4',5],['E4',5],['F4',5],['D5',0],['E5',0],['F5',0]]) {
    assert.match(sheet, new RegExp(`<c r="${cell}" s="${style}"`), cell);
  }
  assert.match(files.get('xl/worksheets/sheet2.xml'), /Example warning/);
  exportDocument.getElementById('statusFilter').value = 'modified';
  await real.exportComparisonExcel();
  files = await unzip(downloaded);
  assert.match(files.get('xl/worksheets/sheet1.xml'), /<c r="D2" s="5"/);
  assert.doesNotMatch(files.get('xl/worksheets/sheet1.xml'), /<row r="3"/);
  assert.match(files.get('xl/worksheets/sheet2.xml'), />modified<\/t>/);
  exportDocument.getElementById('statusFilter').value = 'all';
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Objects','added']), JSON.stringify(['Objects','modified'])])`, real);
  await real.exportComparisonExcel();
  files = await unzip(downloaded);
  const filtered = files.get('xl/worksheets/sheet1.xml');
  assert.match(filtered, /<c r="D2" s="3"/);
  assert.match(filtered, /<c r="D3" s="5"/);
  assert.doesNotMatch(filtered, /<row r="4"/);
  assert.match(files.get('xl/worksheets/sheet2.xml'), /Object: added\nObject: modified/);
  vm.runInContext(`state.component = 'BACnet_Config';
    state.selectedFields = new Set([JSON.stringify(['Objects','bacnetId'])]);
    state.rows = [
      {section:'Objects',object:'point',bacnetRecord:0,field:'Room',status:'unchanged',a:'Room',b:'Room'},
      {section:'Objects',object:'point',bacnetRecord:0,field:'Equipment',status:'unchanged',a:'Device',b:'Device'},
      {section:'Objects',object:'point',bacnetRecord:0,field:'Point',status:'unchanged',a:'Point',b:'Point'},
      {section:'Objects',object:'point',bacnetRecord:0,field:'bacnetId',status:'modified',a:101526,b:101527}
    ];`, real);
  await real.exportComparisonExcel();
  files = await unzip(downloaded);
  assert.match(files.get('xl/worksheets/sheet1.xml'), /<c r="E2" s="5"[^>]*>[\s\S]*?101526 → 101527<\/t>/);
  assert.match(files.get('xl/worksheets/sheet2.xml'), /Baseline \(A\) → Target \(B\)/);
});

test('highlight legend identifies each status with matching visual styling', () => {
  for (const [status, text] of [['added', 'Added in B'], ['removed', 'Removed from A'], ['modified', 'Modified'], ['unchanged', 'Unchanged']]) {
    assert.match(html, new RegExp(`class="legend-token ${status}"[^>]*>[^<]*${text}</button>`));
  }
  assert.match(html, /\[data-theme="light"\] \.added/);
  assert.match(html, /\[data-theme="light"\] \.removed/);
  assert.match(html, /\[data-theme="light"\] \.modified/);
});

test('status chips toggle filtering without clearing other filters', () => {
  vm.runInContext(`state.rows = [
    {section:'Objects',object:'Room A',field:'unit',status:'added',a:undefined,b:'C'},
    {section:'Objects',object:'Room B',field:'unit',status:'removed',a:'C',b:undefined},
    {section:'Configuration',object:'other',field:'',status:'added',a:undefined,b:1}
  ]`, ctx);
  document.getElementById('sectionFilter').value = 'Objects';
  vm.runInContext(`state.selectedFields = new Set([JSON.stringify(['Objects', 'unit'])])`, ctx);
  document.getElementById('search').value = '';
  document.getElementById('statusFilter').value = 'changes';
  ctx.toggleStatusFilter('added');
  assert.equal(document.getElementById('statusFilter').value, 'added');
  assert.equal(ctx.filteredRows().length, 1);
  ctx.toggleStatusFilter('added');
  assert.equal(document.getElementById('statusFilter').value, 'all');
  assert.equal(ctx.filteredRows().length, 2);
});
