const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pi_loop_simulator.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]);

function loadSimulator() {
  const ctx = vm.createContext({ console, Math, Number, Boolean, String, Array, Object, JSON });
  for (const s of scripts) {
    new vm.Script(s);
    vm.runInContext(s, ctx);
  }
  return ctx;
}

function baseCfg(overrides = {}) {
  return {
    primaryEngine: 'CCU_GENERIC_PI',
    compareEngine: 'NONE',
    kp: 0.5,
    ki: 0.5,
    pSpread: 2.0,
    iTimeout: 30,
    tickSec: 60,
    intScale: 10,
    minOut: 0,
    maxOut: 100,
    invert: false,
    midpoint: false,
    allowNegCum: true,
    allowNegProp: true,
    firmwareQuirks: false,
    relay1Enable: false,
    r1On: 50,
    r1Off: 25,
    relay2Enable: false,
    r2On: 80,
    r2Off: 60,
    ...overrides
  };
}

test('HTML script compiles cleanly and defines all 8 PI engines and presets', () => {
  const ctx = loadSimulator();
  const engines = vm.runInContext('PI_ENGINES', ctx);
  const presets = vm.runInContext('PI_PRESETS', ctx);
  assert.equal(Object.keys(engines).length, 8);
  assert.ok(presets.length >= 8);
});

test('CCU GenericPIController matches exact Java step math and midpoint scaling', () => {
  const ctx = loadSimulator();
  const cfg = baseCfg({ primaryEngine: 'CCU_GENERIC_PI', kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 15 });
  const st = ctx.createControllerState('CCU_GENERIC_PI', cfg);

  // SP=74, PV=70 -> error=4, limited=2.0 -> P=1.0, I=1.0/15, CV=1 + 1/15 -> out% = (1+1/15)*100/2 = 53.333...
  const r1 = ctx.stepPiEngine(st, 74, 70, cfg);
  assert.equal(r1.limitedError, 2.0);
  assert.equal(r1.pTerm, 1.0);
  assert.ok(Math.abs(r1.cumulativeError - (1 / 15)) < 1e-9);
  assert.ok(Math.abs(r1.outputPct - ((1 + 1 / 15) * 50)) < 1e-9);

  // Midpoint mode at zero error gives exactly 50%
  const midCfg = baseCfg({ primaryEngine: 'CCU_GENERIC_PI', midpoint: true });
  const midSt = ctx.createControllerState('CCU_GENERIC_PI', midCfg);
  const rMid = ctx.stepPiEngine(midSt, 72, 72, midCfg);
  assert.equal(rMid.outputPct, 50);
});

test('CCU SystemPILoopController resets negative cumulative error and clamps [0, 100]', () => {
  const ctx = loadSimulator();
  const cfg = baseCfg({ primaryEngine: 'CCU_SYSTEM_PI', kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 10 });
  const st = ctx.createControllerState('CCU_SYSTEM_PI', cfg);

  // First negative error -> cumErr = -1/10 = -0.1, output clamped to 0
  const r1 = ctx.stepPiEngine(st, 70, 72, cfg);
  assert.ok(Math.abs(r1.cumulativeError - (-0.1)) < 1e-9);
  assert.equal(r1.outputPct, 0);

  // Next positive error while cumErr < 0 -> does NOT add to -0.1, resets cumErr to +0.1
  const r2 = ctx.stepPiEngine(st, 72, 70, cfg);
  assert.ok(Math.abs(r2.cumulativeError - 0.1) < 1e-9);
});

test('CM4 picontrol_loop.c matches exact C integer truncation, clamping, and >=50 rounding', () => {
  const ctx = loadSimulator();
  // pSpread=2.0 * scale 10 = 20, kp=0.5->50, ki=0.5->50, iTimeout=15
  const cfg = baseCfg({ primaryEngine: 'CM4_PICONTROL', kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 15, intScale: 10 });
  const st = ctx.createControllerState('CM4_PICONTROL', cfg);

  // SP=72.0 (720), PV=70.5 (705) -> error=15 -> error_percent=15*100/20=75
  // prop=75*50=3750, cum=0 + (75*50)/15 = 250 -> sum=4000 -> cv=40
  const r1 = ctx.stepPiEngine(st, 72.0, 70.5, cfg);
  assert.equal(r1.limitedError, 15);
  assert.equal(r1.pTerm, 3750);
  assert.equal(r1.cumulativeError, 250);
  assert.equal(r1.outputPct, 40);

  // Rounding check: SP=72.0 (720), PV=71.9 (719) -> error=1 -> error_percent=5 -> prop=250, cum=250 + 250/15(16)=266
  // sum = 516 -> 516 % 100 = 16 (<50) -> cv = 5
  const r2 = ctx.stepPiEngine(st, 72.0, 71.9, cfg);
  assert.equal(r2.cv, 5);
  assert.equal(r2.outputPct, 5);
});

test('Commonv1 sn_profile_generic_pi.c handles polarity, zero-error quirk, and signed vs uint16 quirk', () => {
  const ctx = loadSimulator();
  // Non-inverted in sn_profile_generic_pi.c is PV - SP (opposite of CCU)
  const cleanCfg = baseCfg({
    primaryEngine: 'SN_GENERIC_PI',
    kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 30, tickSec: 30, intScale: 10,
    invert: false, midpoint: false, firmwareQuirks: false
  });
  const stClean = ctx.createControllerState('SN_GENERIC_PI', cleanCfg);
  const r1 = ctx.stepPiEngine(stClean, 72.0, 74.0, cleanCfg); // PV - SP = +20
  assert.equal(r1.error, 20);
  assert.ok(r1.outputPct > 45);

  // With firmwareQuirks=true, hitting error == 0 wipes cumulativeError to 0
  const quirkCfg = baseCfg({
    primaryEngine: 'SN_GENERIC_PI',
    kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 30, tickSec: 30, intScale: 10,
    invert: false, midpoint: false, firmwareQuirks: true
  });
  const stQuirk = ctx.createControllerState('SN_GENERIC_PI', quirkCfg);
  const q1 = ctx.stepPiEngine(stQuirk, 72.0, 74.0, quirkCfg);
  assert.ok(q1.cumulativeError > 0);
  const q2 = ctx.stepPiEngine(stQuirk, 72.0, 72.0, quirkCfg);
  assert.equal(q2.cumulativeError, 0);
  assert.match(q2.note, /Zero-error quirk/);
});

test('Commonv1 sn_profile_vav.c, DAB, and SmartNode lighting engines execute cleanly', () => {
  const ctx = loadSimulator();

  const vavCfg = baseCfg({ primaryEngine: 'SN_VAV_PI', kp: 0.5, ki: 0.5, pSpread: 200, iTimeout: 30, tickSec: 1, intScale: 1 });
  const vavSt = ctx.createControllerState('SN_VAV_PI', vavCfg);
  const v1 = ctx.stepPiEngine(vavSt, 400, 200, vavCfg);
  assert.equal(v1.error, 200);
  assert.equal(v1.outputPct, 50);

  const dabCfg = baseCfg({ primaryEngine: 'SN_DAB_PI', kp: 0.5, ki: 0.5, pSpread: 2.0, iTimeout: 30, intScale: 10, minOut: 40, maxOut: 80 });
  const dabSt = ctx.createControllerState('SN_DAB_PI', dabCfg);
  const d1 = ctx.stepPiEngine(dabSt, 72.0, 74.0, dabCfg);
  assert.ok(d1.mappedAnalog >= 60 && d1.mappedAnalog <= 80);

  const lightCfg = baseCfg({ primaryEngine: 'SN_LIGHTING_PI', kp: 0.3, ki: 0.7, iTimeout: 15, intScale: 1 });
  const lightSt = ctx.createControllerState('SN_LIGHTING_PI', lightCfg);
  const l1 = ctx.stepPiEngine(lightSt, 500, 0, lightCfg);
  assert.ok(Math.abs(l1.outputPct - (30 + 70 / 15)) < 1e-6);
});

test('Relay hysteresis holds state inside deadband and trips only at thresholds', () => {
  const ctx = loadSimulator();
  const cfg = baseCfg({
    primaryEngine: 'CCU_GENERIC_PI',
    kp: 0.5, ki: 0.0, pSpread: 2.0,
    relay1Enable: true, r1On: 40, r1Off: 20
  });
  const st = ctx.createControllerState('CCU_GENERIC_PI', cfg);

  const rLow = ctx.stepPiEngine(st, 72.5, 72.0, cfg); // 12.5% -> OFF
  assert.equal(rLow.relay1, false);

  const rMid1 = ctx.stepPiEngine(st, 73.2, 72.0, cfg); // 30% -> still OFF (below 40)
  assert.equal(rMid1.relay1, false);

  const rHigh = ctx.stepPiEngine(st, 74.0, 72.0, cfg); // 50% -> ON (>= 40)
  assert.equal(rHigh.relay1, true);

  const rHold = ctx.stepPiEngine(st, 73.2, 72.0, cfg); // 30% -> holds ON (above 20)
  assert.equal(rHold.relay1, true);

  const rDrop = ctx.stepPiEngine(st, 72.5, 72.0, cfg); // 12.5% -> OFF (<= 20)
  assert.equal(rDrop.relay1, false);
});

test('Closed-loop plant simulation, log parser, metrics, and CSV export work end-to-end', () => {
  const ctx = loadSimulator();
  const cfg = baseCfg({ primaryEngine: 'CCU_GENERIC_PI', compareEngine: 'CM4_PICONTROL' });
  const res = ctx.runClosedLoopSimulation(cfg, {
    totalTicks: 60, sp1: 72.0, pvInit: 68.0, ambient: 65.0, plantGain: 12.0, tau: 8,
    spStepTick: 0, sp2: 72.0, distTick: 0, distAmt: 0, deadtime: 1
  });
  assert.equal(res.rows.length, 60);
  assert.equal(res.compareRows.length, 60);
  const lastErr = Math.abs(res.rows[59].sp - res.rows[59].pv);
  assert.ok(lastErr < 0.5, `Expected convergence toward SP, got err=${lastErr}`);

  const parsed = ctx.parseReplayInput([
    '# comment',
    'PlcProfile, processVariable: 75.5, targetValue: 72.0',
    'target = 720 measured = 740',
    '72.0, 73.5'
  ].join('\n'));
  assert.equal(parsed.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed[0])), { pv: 75.5, sp: 72.0 });
  assert.deepEqual(JSON.parse(JSON.stringify(parsed[1])), { sp: 720, pv: 740 });
  assert.deepEqual(JSON.parse(JSON.stringify(parsed[2])), { sp: 72.0, pv: 73.5 });

  const csv = ctx.buildCsvExport(res.rows, res.compareRows);
  const csvLines = csv.split('\n');
  assert.equal(csvLines.length, 61);
  assert.ok(csvLines[0].includes('compareOutputPct'));

  const summary = ctx.explainCyclePlainEnglish(res.rows[0], cfg);
  assert.match(summary, /P contributes/);
  assert.match(summary, /Output =/);
});

test('all 8 toolkit HTML files cross-link to pi_loop_simulator.html in suite-nav-bar', () => {
  const htmlFiles = [
    'haystack_domain_points_decoder.html',
    'haystack_domain_models_comparison.html',
    'remote_ccu_logs_analyzer.html',
    'smartnode_regular_update_decoder.html',
    'pcn_settings_decoder.html',
    'timezone_comparison.html',
    'recommended_versions.html',
    'pi_loop_simulator.html'
  ];
  for (const file of htmlFiles) {
    const content = fs.readFileSync(path.join(__dirname, '..', 'tools', file), 'utf8');
    assert.ok(content.includes('./pi_loop_simulator.html'), `${file} missing suite-nav-bar link to pi_loop_simulator.html`);
    assert.ok(content.includes('suite-nav-bar'), `${file} missing suite-nav-bar`);
  }
});
