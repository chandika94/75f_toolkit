const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const {initializeToolkitSearchHighlights} = require('../scripts/toolkit_search_highlights.js');

const source = initializeToolkitSearchHighlights.toString();
const entitySearch = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'ccu_entity_search.js'), 'utf8');

function helper(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf('\n  }', start) + 4);
}

function context() {
  const ctx = vm.createContext({literal:(text,whole=false) => ({text,whole}), visible:() => true, excluded:'script,input'});
  vm.runInContext(entitySearch, ctx);
  vm.runInContext(helper('entityOperand') + '\n' + helper('termsFor'), ctx);
  return ctx;
}

test('literal searches preserve phrases, punctuation, casing and HTML-like data', () => {
  const ctx = context();
  for (const value of ['Node 3201', 'a+b[0].*', '<script>alert(1)</script>', 'CAFÉ']) {
    const terms = ctx.termsFor({value,tagName:'INPUT'});
    assert.equal(terms.length,1);
    assert.equal(terms[0].text,value);
    assert.equal(terms[0].whole,false);
  }
  assert.equal(ctx.termsFor({value:' ',tagName:'INPUT'}).length,0);
  assert.equal(ctx.termsFor({value:'ALL',tagName:'SELECT'}).length,0);
  assert.equal(ctx.termsFor({value:'node',disabled:true}).length,0);
});

test('entity expressions highlight positive fields and values without treating operators as text', () => {
  const ctx = context();
  const terms = query => Array.from(ctx.termsFor({value:query},'entity'), term => term.text);
  assert.deepEqual(terms('schedule and not disabled'),['schedule']);
  assert.deepEqual(terms('schedule or (equip and not disabled)'),['schedule','equip']);
  assert.deepEqual(terms('not (schedule or equip)'),[]);
  assert.deepEqual(terms('not not schedule'),['schedule']);
  assert.deepEqual(terms('not disabled!=true'),['disabled','true']);
  assert.deepEqual(terms('dis=="Lobby AHU"'),['dis','Lobby AHU']);
  assert.deepEqual(terms('roomRef==@room-123'),['roomRef','room-123']);
  assert.deepEqual(terms('disabled!=true'),[]);
  assert.deepEqual(terms('==Lobby AHU'),['Lobby AHU']);
  assert.deepEqual(terms('!=Lobby'),[]);
  assert.equal(ctx.termsFor({value:'schedule'},'entity')[0].whole,true);
});

test('status filter aliases highlight recorded matching statuses', () => {
  const terms = context().termsFor({value:'FAILED'},'messageStatus');
  assert.deepEqual(Array.from(terms,term => term.text),['FAILED','ERROR','TIMEOUT','DROPPED']);
});

test('category controls use displayed labels and inactive filter pills do not highlight', () => {
  const ctx = context();
  const terms = ctx.termsFor({value:'330',tagName:'SELECT',selectedOptions:[{textContent:'UTC+05:30 (2)'}]});
  assert.deepEqual(Array.from(terms,term => term.text),['330','UTC+05:30']);
  const button = {tagName:'BUTTON',dataset:{cat:'Network'},textContent:'Network',classList:{contains:() => false}};
  assert.equal(ctx.termsFor(button).length,0);
  button.classList.contains = () => true;
  assert.equal(ctx.termsFor(button)[0].text,'Network');
});

function findRanges(parts, terms) {
  const block = {};
  const nodes = parts.map(data => ({data,length:data.length,parentElement:{closest:selector => selector === 'script,input' ? null : block}}));
  const ctx = context();
  ctx.document = {
    createTreeWalker() {
      let index = 0;
      return {currentNode:null,nextNode() {this.currentNode=nodes[index++];return !!this.currentNode;}};
    },
    createRange() {
      return {
        setStart(node,offset) {this.startContainer=node;this.startOffset=offset;},
        setEnd(node,offset) {this.endContainer=node;this.endOffset=offset;}
      };
    }
  };
  ctx.NodeFilter = {SHOW_TEXT:4,FILTER_REJECT:2,FILTER_ACCEPT:1};
  vm.runInContext(helper('matchingRanges'),ctx);
  const ranges = ctx.matchingRanges({},terms);
  return Array.from(ranges, range => {
    const start = nodes.indexOf(range.startContainer), end = nodes.indexOf(range.endContainer);
    if (start === end) return nodes[start].data.slice(range.startOffset,range.endOffset);
    return nodes.slice(start,end+1).map((node,index) => node.data.slice(index ? 0 : range.startOffset,index === end-start ? range.endOffset : node.length)).join('');
  });
}

test('matching ranges are case-insensitive, literal and span nested formatting', () => {
  assert.deepEqual(findRanges(['Node ', '32', '01 and node 3201'],[{text:'node 3201'}]),['Node 3201','node 3201']);
  assert.deepEqual(findRanges(['a+b[0].* other aab0'],[{text:'a+b[0].*'}]),['a+b[0].*']);
  assert.deepEqual(findRanges(['<img src=x onerror=alert(1)>'],[{text:'<img'}]),['<img']);
  assert.deepEqual(findRanges(['CAFÉ café'],[{text:'café'}]),['CAFÉ','café']);
});

test('whole-tag matches exclude longer tags and overlapping matches are merged', () => {
  assert.deepEqual(findRanges(['schedule scheduleStatus schedule-history'],[{text:'schedule',whole:true}]),['schedule']);
  assert.deepEqual(findRanges(['firmware firmware'],[{text:'firm'},{text:'firmware'},{text:'ware'}]),['firmware','firmware']);
});

test('numeric winning-value filters highlight matching values, not the threshold text', () => {
  const terms = context().termsFor({id:'writableWinValText',value:'>72'});
  assert.deepEqual(findRanges(['71 72 73 80.5'],terms),['73','80.5']);
});

test('Renatus message inspection safely opens multiline JSON and copies the original data', () => {
  const html = fs.readFileSync(path.join(__dirname,'..','tools','remote_ccu_logs_analyzer.html'),'utf8');
  const body = {};
  const ctx = vm.createContext({document:{getElementById:() => body},currentParsedDoc:null});
  for (const name of ['escapeHtml','getMessagesTimezone','formatMessageSiteTime','messagesInSiteTimezone','formatMessageLatency','renderMessagesTableRows']) {
    const start = html.indexOf(`function ${name}(`);
    vm.runInContext(html.slice(start,html.indexOf('\n}',start)+2),ctx);
  }
  const raw = {payload:"Node's <literal> & \"quoted\" data\nSecond line"};
  ctx.renderMessagesTableRows([{id:1,direction:'RX',handlingStatus:'HANDLED',rawObj:raw,payload:raw.payload}]);
  const encoded = body.innerHTML.match(/onclick="([^"]*)" title="Inspect complete message JSON"/)?.[1];
  assert.ok(encoded);
  const action = encoded.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  let modal;
  ctx.openModal = (...args) => {modal=args;};
  vm.runInContext(action,ctx);
  assert.equal(modal[0],'Message #1 Payload');
  assert.ok(modal[1].includes('&lt;literal&gt;'));
  assert.equal(modal[2],JSON.stringify(raw,null,2));
});

test('every tool embeds the current shared highlighting runtime exactly once', () => {
  const tools = path.join(__dirname,'..','tools');
  for (const file of fs.readdirSync(tools).filter(file => file.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(tools,file),'utf8');
    const scripts = [...html.matchAll(/<script id="toolkit-search-highlights-script">([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length,1,file);
    assert.equal(scripts[0][1].trim(),`${source}\ninitializeToolkitSearchHighlights();`,file);
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]),file);
  }
});
