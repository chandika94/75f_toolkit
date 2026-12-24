const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'recommended_versions.html'), 'utf8');
const start = html.indexOf('  // The panels differ in size');
const end = html.indexOf('\n  function openArtifactModal(', start);
assert.ok(start > 0 && end > start);

function render(results, invoke = 'openRecommendedBundleNotesModal()', summaries = {}) {
  const calls = [];
  let modal;
  const associatedHelper = html.slice(html.indexOf('  function packedFirmwareLabels('), html.indexOf('  function renderMatrixTable('));
  vm.runInNewContext(associatedHelper + html.slice(start, end) + `\n${invoke};`, {
    state: { bundleResults: results },
    ENV_CONFIGS: [{ key: 'prod', label: '75F Prod' }, { key: 'carrier', label: 'Carrier' },
      { key: 'airoverse', label: 'Airoverse' }],
    escapeHtml: value => String(value).replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    sanitizeReleaseNotesHtml(notes) {
      calls.push(notes);
      return notes ? '<p>Sanitized notes</p>' : '<span>No release notes provided.</span>';
    },
    getTargetSummaryForEnv(key, target) {
      assert.equal(target, 'CCU');
      return summaries[key] || { fetched: false };
    },
    openModal(...args) { modal = args; },
    document: {
      querySelector: () => ({ classList: { add() {} } }),
      getElementById: () => ({ querySelectorAll: () => [] })
    }
  });
  return { body: modal[2], title: modal[0], calls };
}

test('packed firmware uses associated artifact versions rather than standalone recommendations', () => {
  const start=html.indexOf('  function packedFirmwareLabels(');
  const end=html.indexOf('  function renderMatrixTable(',start);
  const context=vm.createContext({escapeHtml:value=>String(value).replace(/</g,'&lt;').replace(/>/g,'&gt;')});
  vm.runInContext(html.slice(start,end),context);
  const artifact={target:'HYPERSTAT_SPLIT',versionString:'106.4',associatedArtifacts:[
    {target:'HYPERLITE',versionString:'106.4'},{target:'CONNECT_MODULE',versionString:'6.1'}
  ]};
  const original=JSON.stringify(artifact);
  const markup=context.renderPackedFirmware(artifact);
  assert.doesNotMatch(markup,/Packed firmware/);
  assert.match(markup,/HYPERLITE: v106.4/);
  assert.match(markup,/CONNECT_MODULE: v6.1/);
  assert.equal(JSON.stringify(artifact),original);
  assert.equal(context.renderPackedFirmware({target:'MYSTATLITE'}),'');
  assert.match(context.renderPackedFirmware({associatedArtifacts:[{target:'<component>'}]}),/&lt;component&gt;: Version not provided/);
  assert.match(html,/\$\{renderPackedFirmware\(a\)\}/);
  assert.match(html,/\$\{renderPackedFirmware\(rec\)\}/);
  assert.match(html,/\$\{renderPackedFirmware\(art\)\}/);
  assert.match(html,/\$\{renderPackedFirmwareInline\(item\)\}<\/h3>/);
  assert.equal(context.renderPackedFirmwareInline(artifact).replace(/<[^>]+>/g,''),' [ HYPERLITE: v106.4 | CONNECT_MODULE: v6.1 ]');
  assert.match(html,/@media \(max-width: 1024px\) \{\s*\.packed-inline, \.packed-inline span \{ display: block;/);
  assert.equal(context.renderPackedFirmwareInline({target:'CCU'}),'');
  assert.equal(context.renderPackedFirmwareInline(null),'');
  assert.match(context.renderPackedFirmware({target:'MYSTATLITE',associatedArtifacts:[
    {target:'MYSTAT',versionString:'2.0'},{target:'CONNECT_MODULE',versionString:'6.2'}
  ]}),/MYSTAT: v2.0<\/div><div>CONNECT_MODULE: v6.2/);
});

test('Target Comparison refresh only fetches the open component in enabled environments', async () => {
  const sourceStart=html.indexOf('  async function refreshTargetComparison(');
  const sourceEnd=html.indexOf('  function openTargetCompareModal(',sourceStart);
  const calls=[],toasts=[];
  const other={ok:true,artifacts:[{id:'unchanged'}]};
  const state={fetching:false,envEnabled:{prod:true,carrier:true,airoverse:false},results:{prod:{OTHER:other}}};
  const button={disabled:false,setAttribute(){},removeAttribute(){}};
  let renders=0,reopens=0;
  const context=vm.createContext({
    state,ENV_CONFIGS:[{key:'prod',label:'Prod'},{key:'carrier',label:'Carrier'},{key:'airoverse',label:'Airoverse'}],
    getEffectiveToken:()=> 'token',
    fetchSingleTarget:async (...args)=>{calls.push(args);return {ok:true,artifacts:[{id:args[0]}]};},
    renderAllDataViews(){renders++;},saveComparison(){},finishSharing(){assert.equal(state.fetching,false);},
    openTargetCompareModal(target){assert.equal(target,'CCU');reopens++;},
    document:{getElementById:()=>button},
    showToast:(...args)=>toasts.push(args)
  });
  vm.runInContext(html.slice(sourceStart,sourceEnd),context);
  await context.refreshTargetComparison('CCU',button);
  assert.deepEqual(calls,[['prod','CCU'],['carrier','CCU']]);
  assert.equal(state.results.prod.OTHER,other);
  assert.equal(state.results.airoverse,undefined);
  assert.equal(renders,1);assert.equal(reopens,1);
  assert.equal(state.fetching,false);assert.equal(button.disabled,false);
  assert.equal(toasts.at(-1)[1],'success');
  context.getEffectiveToken=()=> '';
  await context.refreshTargetComparison('CCU',button);
  assert.equal(calls.length,2);
  assert.match(toasts.at(-1)[0],/Missing JWT/);
  context.getEffectiveToken=()=> 'token';
  context.fetchSingleTarget=async ()=>({ok:false,error:'HTTP 500',artifacts:[]});
  await context.refreshTargetComparison('CCU',button);
  assert.equal(toasts.at(-1)[1],'error');
  assert.match(toasts.at(-1)[0],/HTTP 500/);
  assert.equal(state.results.prod.OTHER,other);
  state.fetching=true;
  await context.refreshTargetComparison('CCU',button);
  assert.match(toasts.at(-1)[0],/current fetch/);
  assert.match(html,/refreshButton.addEventListener\('click', \(\) => refreshTargetComparison\(target, refreshButton\)\)/);
});

test('Target Comparison refresh appears beside Close and clears for other modals', () => {
  assert.match(html,/id="modal-header-actions"[^>]*><\/span>\s*<button[^>]*id="btn-modal-sync"[^>]*>[^<]*<\/button>\s*<button[^>]*id="btn-modal-wrap"[^>]*>[^<]*<\/button>\s*<button[^>]*id="btn-close-modal"/);
  assert.match(html,/function openModal\(title, subtitle, bodyHtml, headerActions = '', returnAction = null\)/);
  assert.match(html,/getElementById\('modal-header-actions'\)\.innerHTML = headerActions/);
  const source=html.slice(html.indexOf('  function openTargetCompareModal('),html.indexOf('// Exports (CSV'));
  assert.match(source,/\$\{colsHtml\}<\/div>`,\s*`<button[^>]*id="btn-refresh-target-comparison"/);
});

test('closing artifact notes returns to the parent Target Comparison before dismissing the modal', () => {
  const start=html.indexOf('  let modalReturnAction = null;');
  const end=html.indexOf('  // The panels differ in size',start);
  const elements=Object.fromEntries(['modal-title','modal-subtitle','modal-body','modal-header-actions','detail-modal'].map(id=>[id,{
    innerHTML:'',classList:{add(){this.hidden=true;},remove(){this.hidden=false;}}
  }]));
  const context=vm.createContext({synchronizePopupScroll(){},applyPopupView(){},document:{
    getElementById:id=>elements[id],
    querySelector:()=>({classList:{remove(){}}})
  }});
  vm.runInContext(html.slice(start,end),context);
  const comparison=()=>context.openModal('Target Comparison: HYPERSTAT_SPLIT','Comparison','versions','refresh');
  comparison();
  context.openModal('Notes','Artifact','notes','',comparison);
  context.closeModal();
  assert.equal(elements['modal-title'].textContent,'Target Comparison: HYPERSTAT_SPLIT');
  assert.equal(elements['modal-body'].innerHTML,'versions');
  assert.equal(elements['modal-header-actions'].innerHTML,'refresh');
  assert.equal(elements['detail-modal'].classList.hidden,false);
  context.closeModal();
  assert.equal(elements['detail-modal'].classList.hidden,true);
  comparison();
  context.openModal('Standalone notes','Artifact','notes');
  context.closeModal();
  assert.equal(elements['detail-modal'].classList.hidden,true);
  assert.match(html,/openArtifactModal\(envKey, t, id, \(\) => openTargetCompareModal\(target\)\)/);
  assert.match(html,/openArtifactModal\(ek, tgt, aid, \(\) => \{\s*openBundleModal\(envKey, bundleId, returnAction\);/);
});

test('comparison icons come before the row labels, not next to bundle versions', () => {
  assert.match(html, /data-open-bundle-notes="RECOMMENDED"[^>]*>\$\{ICONS\.compare\}<\/button>\s*<strong>Bundle Name &amp; Status<\/strong>/);
  assert.doesNotMatch(html, /<strong>\$\{escapeHtml\(rec.name \|\| rec.id\)\}<\/strong>\s*<button[^>]+data-open-bundle-notes/);
  assert.match(html, /data-bundle-artifact-notes=[^>]*>\$\{ICONS\.compare\}<\/button>\s*<strong>\$\{escapeHtml\(comp.label\)\}<\/strong>/);
  assert.match(html, /data-compare-artifact-notes=[^>]*>\$\{ICONS\.compare\}<\/button>\s*<strong[^>]*>\$\{escapeHtml\(row.target\)\}<\/strong>/);
  assert.match(html, /openBundleArtifactNotesComparison\(/);
  assert.match(html, /openArtifactNotesComparison\(btn.getAttribute/);
  assert.match(html, /btn.addEventListener\('click', openRecommendedBundleNotesModal\)/);
  assert.doesNotMatch(html, /<td><strong>Bundle Release Notes<\/strong>/);
  assert.match(html, /grid-template-columns: repeat\(3, minmax\(240px, 1fr\)\)/);
  assert.match(html, /\.bundle-notes-columns > section\s*\{[^}]*min-width: 0/);
  assert.match(html, /id="modal-title" style="font-size:15px/);
  assert.match(html, /\.bundle-notes-columns > section > h3\s*\{\s*font-size: 15px;/);
  assert.match(html, /\.bundle-notes-columns \.release-notes-frame\s*\{[^}]*flex: 1;[^}]*min-width: 0;[^}]*box-sizing: border-box/);
  assert.match(html, /\.bundle-notes-columns \.release-notes-frame table\s*\{[^}]*width: max-content;[^}]*min-width: 100%/);
  assert.match(html, /\.bundle-notes-columns \.release-notes-frame td\s*\{[^}]*white-space: nowrap;[^}]*overflow-wrap: normal/);
  assert.match(html, /\.modal-panel.bundle-notes-modal\s*\{[^}]*width: 95vw;[^}]*height: 95vh;/);
  assert.match(html, /classList.remove\('bundle-notes-modal'\)/);
});

test('popup scrolling moves all panels in both directions, clamps shorter ones, and can be turned off', () => {
  const context = vm.createContext({});
  vm.runInContext('const popupView = { sync: true, wrap: false };' + html.slice(html.indexOf('  function synchronizePopupScroll('), html.indexOf('  function applyPopupView(')) + ';this.view = popupView;', context);
  const panels = [300, 100, 0].map(max => {
    const at = { left: 0, top: 0 };
    const clamp = value => Math.max(0, Math.min(max, value));
    return {
      scrollWidth: 200 + max, clientWidth: 200, scrollHeight: 400 + max, clientHeight: 400,
      get scrollLeft() { return at.left; }, set scrollLeft(value) { at.left = clamp(value); },
      get scrollTop() { return at.top; }, set scrollTop(value) { at.top = clamp(value); },
      addEventListener(type, handler) { assert.equal(type, 'scroll'); this.onScroll = handler; }
    };
  });
  const at = () => panels.map(panel => [panel.scrollLeft, panel.scrollTop]);
  context.synchronizePopupScroll({ querySelectorAll: () => panels });
  Object.assign(panels[0], { scrollLeft: 180, scrollTop: 250 });
  panels[0].onScroll();
  assert.deepEqual(at(), [[180, 250], [100, 100], [0, 0]]);
  panels[1].onScroll();
  assert.deepEqual(at(), [[180, 250], [100, 100], [0, 0]], 'a clamped follower does not pull the source back');
  Object.assign(panels[1], { scrollLeft: 30, scrollTop: 40 });
  panels[1].onScroll();
  assert.deepEqual(at(), [[30, 40], [30, 40], [0, 0]]);
  panels[0].onScroll();
  context.view.sync = false;
  panels[0].scrollTop = 90;
  panels[0].onScroll();
  assert.deepEqual(at(), [[30, 90], [30, 40], [0, 0]], 'sync off leaves the others alone');
});

test('diagnostics and raw data share one Debug Info tab, and the environments card can collapse', () => {
  assert.deepEqual([...html.matchAll(/class="tab-btn[^"]*" data-tab="(\w+)"/g)].map(m => m[1]), ['matrix', 'bundles', 'artifacts', 'staging', 'debug']);
  const debug = html.slice(html.indexOf('id="tab-panel-debug"'), html.indexOf('id="tab-panel-staging"'));
  for (const id of ['debug-view-coverage', 'coverage-tbody', 'debug-view-raw', 'raw-json-output']) assert.ok(debug.includes(`id="${id}"`), id);
  assert.match(html, /id="btn-toggle-env-collapse" aria-expanded="true" aria-controls="env-card-body"/);
  assert.ok(html.indexOf('id="global-fetch-status"') < html.indexOf('id="env-card-body"'), 'status stays visible when collapsed');
});

test('bundled artifact popup compares components from recommended bundles, not standalone artifacts', () => {
  const results = {
    prod: { ok: true, bundles: [{ status:'RECOMMENDED', ccuArtifact:{ versionString:'1.2', releaseNotes:'bundle ccu' } }] },
    carrier: { ok: true, bundles: [{ status:'RECOMMENDED' }] },
    airoverse: { ok: false }
  };
  const { body, calls, title } = render(results, `openBundleArtifactNotesComparison('ccuArtifact','CCU App')`);
  assert.deepEqual(calls, ['bundle ccu']);
  assert.match(body, /75F Prod - 1\.2/);
  assert.match(body, /Not in bundle/);
  assert.match(body, /bundle fetch failed/);
  assert.match(title, /CCU App Release Notes/);
});

test('standalone target popup uses the selected target summaries and reports unavailable states', () => {
  const summaries = {
    prod: { fetched:true, ok:true, primaryRec:{versionString:'2.0',releaseNotes:'standalone notes'} },
    carrier: { fetched:true, ok:true, primaryRec:null },
    airoverse: { fetched:true, ok:false }
  };
  const { body, calls, title } = render({}, `openArtifactNotesComparison('CCU')`, summaries);
  assert.deepEqual(calls, ['standalone notes']);
  assert.match(body, /75F Prod - 2\.0/);
  assert.match(body, /No RECOMMENDED artifact/);
  assert.match(body, /artifact fetch failed/);
  assert.match(title, /CCU Release Notes/);
});

test('popup shows all three recommended bundles, names and sanitized notes side by side', () => {
  const keys = ['prod', 'carrier', 'airoverse'];
  const notes = ['Prod notes', '<script>unsafe()</script>', 'Airoverse notes'];
  const results = Object.fromEntries(keys.map((key, i) => [key, { ok: true, bundles: [
    { status: 'LATEST_BETA', releaseNotes: 'Do not show beta' },
    { status: 'RECOMMENDED', name: `<Bundle ${i}>`, releaseNotes: notes[i] }
  ] }]));
  const { body, title, calls } = render(results);
  assert.deepEqual(calls, notes);
  assert.equal((body.match(/<section>/g) || []).length, 3);
  for (const label of ['75F Prod', 'Carrier', 'Airoverse']) assert.ok(body.includes(label));
  assert.match(body, /<h3>75F Prod - &lt;Bundle 0&gt;<\/h3>/);
  assert.match(body, /<h3>Carrier - &lt;Bundle 1&gt;<\/h3>/);
  assert.doesNotMatch(body, /unsafe\(\)|Do not show beta/);
  assert.match(title, /Bundle Release Notes/);
});

test('popup distinguishes not-fetched, fetch-failed and missing-bundle environments', () => {
  const { body, calls } = render({ carrier: { ok: false }, airoverse: { ok: true, bundles: [] } });
  assert.match(body, /Not fetched/);
  assert.match(body, /Unavailable: bundle fetch failed/);
  assert.match(body, /No RECOMMENDED bundle/);
  assert.equal(calls.length, 0);
});

test('popup uses the existing missing-note message', () => {
  const { body, calls } = render({ prod: { ok: true, bundles: [{ status: 'RECOMMENDED', id: 'bundle-id' }] } });
  assert.deepEqual(calls, [undefined]);
  assert.match(body, /No release notes provided/);
  assert.match(body, /bundle-id/);
});
