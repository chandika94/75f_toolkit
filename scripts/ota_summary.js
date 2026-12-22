(function (root) {
  'use strict';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const STATUS = {
    applied:{label:'Applied', icon:'✓', tone:'good'},
    'not-applied':{label:'Not applied', icon:'✗', tone:'bad'},
    failed:{label:'Failed', icon:'✗', tone:'bad'},
    interrupted:{label:'Interrupted', icon:'!', tone:'warn'},
    incomplete:{label:'Incomplete', icon:'…', tone:'warn'},
    waiting:{label:'Waiting', icon:'⏳', tone:'info'},
    unknown:{label:'Unverified', icon:'?', tone:'info'},
    skipped:{label:'Already on device', icon:'=', tone:'muted'}
  };
  const ROLE_LABEL = {ccu:'CCU', cm:'CM', device:'Device', sensor:'Sensor'};

  function parseTime(value, year) {
    const text = String(value || '').trim();
    let m = text.match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.(\d+))?/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], Number((m[7] || '0').slice(0, 3).padEnd(3, '0')));
    m = text.match(/^(\d\d)-(\d\d)\s+(\d\d):(\d\d):(\d\d)(?:\.(\d+))?/);
    if (m && year) return Date.UTC(year, +m[1] - 1, +m[2], +m[3], +m[4], +m[5], Number((m[6] || '0').slice(0, 3).padEnd(3, '0')));
    return null;
  }
  const pad = n => String(n).padStart(2, '0');
  function formatTime(ms, withDate = true) {
    if (!Number.isFinite(ms)) return 'time not logged';
    const d = new Date(ms);
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    return withDate ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${time}` : time;
  }
  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '—';
    const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? `${h}h ${pad(m)}m` : m ? `${m}m ${pad(sec)}s` : `${sec}s`;
  }
  const pct = (value, total) => Number.isFinite(value) && total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : null;
  const fmtPct = value => value === null || value === undefined ? '—' : `${value >= 99.95 ? 100 : value.toFixed(value < 10 ? 1 : 0)}%`;

  function deviceInfo(value) {
    if (value === null || value === undefined || value === '') return null;
    try { return root.OtaAndroidParser?.getOtaDeviceInfo?.(value) || null; } catch { return null; }
  }
  function targetName(type, fallback) {
    const info = deviceInfo(type);
    if (info && !info.isUnknown) return /^\d+$/.test(String(type)) ? `${info.deviceName} (type ${type})` : info.deviceName;
    if (type !== null && type !== undefined && type !== '') return /^\d+$/.test(String(type)) ? `Device type ${type}` : String(type);
    return fallback || 'Unknown target';
  }

  function runningOf(boot) {
    if (boot.application) return {name:boot.application.name, version:boot.application.version, source:'application banner'};
    if (boot.loadedFrom) {
      const region = boot.loadedFrom.slot === 'fallback' ? boot.fallbackRegion : boot.primaryRegion;
      const ver = region && boot.metadata?.[`SPI FLASH IMAGE ${region}`]?.ver;
      if (ver) return {name:'', version:ver, source:`SPI image ${region} loaded by bootloader`};
    }
    if (boot.launch && boot.systemValid && !boot.copied && boot.metadata?.['SYS FLASH IMAGE']?.ver) {
      return {name:'', version:boot.metadata['SYS FLASH IMAGE'].ver, source:'system image metadata'};
    }
    return null;
  }

  // evidence: {lineNumber, raw} or a record with rawRecords/rawLineNumbers; view: {range:[a,b], focus:[...], lines:[...], context}
  function step(timestamp, year, label, tone, evidence, detail, view = {}) {
    const focus = view.focus || evidence?.rawLineNumbers || (evidence?.lineNumber !== undefined && evidence?.lineNumber !== null ? [evidence.lineNumber] : []);
    const lines = view.lines || evidence?.rawRecords || (evidence?.raw ? String(evidence.raw).split('\n') : []);
    return {ms:parseTime(timestamp, year), timestamp, label, tone, detail:detail || '', lineNumber:focus[0] ?? null, raw:lines.join('\n'),
      evidence:{focus, lines, range:view.range || null, context:view.context ?? 12}};
  }
  const bootRange = boot => [Math.max(1, boot.lineNumber - 2), boot.endLineNumber || boot.lineNumber + 40];

  function deviceOta(transfer, ctx) {
    const {role, file, year, boots, sensorVersions, transfers} = ctx;
    const info = deviceInfo(transfer.deviceType);
    const relay = transfer.relay;
    const isSensor = Boolean(relay || info?.isSensor);
    const final = transfer.finalSequence;
    const reached = Math.max(transfer.received ?? -1, transfer.latestRequest?.sequence ?? -1);
    const downloadPct = transfer.skipped ? null : pct(reached, final);
    const relayPct = relay ? pct(relay.latest?.sequence ?? 0, final) : null;
    const ota = {
      source:'log', role, file, deviceType:transfer.deviceType, target:targetName(transfer.deviceType, isSensor ? 'Sensor' : 'This device'),
      isSensor, version:transfer.version || '', length:transfer.length || '', finalSequence:final,
      startedAt:transfer.metadata?.timestamp || transfer.timestamp, startMs:parseTime(transfer.metadata?.timestamp || transfer.timestamp, year),
      downloadPct, relayPct, corrupt:transfer.corruptCount || 0, resends:transfer.resends || 0, lineNumber:transfer.lineNumber,
      samples:[], steps:[], status:'unknown', headline:'', detail:''
    };
    const add = (...args) => ota.steps.push(step(...args));
    if (transfer.metadata) add(transfer.metadata.timestamp, year, `OTA triggered: metadata for ${ota.target}${ota.version ? ` v${ota.version}` : ''}`, 'info',
      transfer.metadata, ota.length ? `Image ${ota.length}` : '', {range:[Math.max(1, transfer.metadata.lineNumber - 6), Math.max(transfer.metadata.lineNumber + 8, transfer.lineNumber + 4)]});
    if (transfer.skipped) {
      add(transfer.skipped.timestamp, year, `Skipped: v${ota.version} is already on the device`, 'muted', transfer.skipped);
      ota.status = 'skipped';
      ota.headline = `v${ota.version} already installed — nothing transferred`;
      ota.endMs = ota.startMs;
      return ota;
    }
    add(transfer.timestamp, year, `Transfer started: ${final.toLocaleString()} packets to fetch`, 'info', transfer);
    for (const sample of transfer.samples) {
      const ms = parseTime(sample.timestamp, year);
      if (ms !== null) ota.samples.push({ms, pct:pct(sample.sequence, final), stage:isSensor ? 'Download to device' : 'Download'});
    }
    if (transfer.corruptCount) add(transfer.corrupt[0]?.timestamp, year, `${transfer.corruptCount} corrupt packet${transfer.corruptCount === 1 ? '' : 's'} re-requested`, 'warn', transfer.corrupt[0],
      transfer.corrupt.slice(0, 8).map(item => `#${item.sequence}`).join(', ') + (transfer.corruptCount > 8 ? ', …' : ''),
      {focus:transfer.corrupt.map(item => item.lineNumber), lines:transfer.corrupt.map(item => item.raw), context:4});
    const doneEvidence = transfer.lastPacket || transfer.verified || transfer.complete;
    if (transfer.lastPacket) add(transfer.lastPacket.timestamp, year, 'All packets received', 'good', transfer.lastPacket);
    if (transfer.verified) add(transfer.verified.timestamp, year, 'Image verification passed', 'good', transfer.verified);
    if (transfer.verifyFailed) add(transfer.verifyFailed.timestamp, year, 'Image verification failed', 'bad', transfer.verifyFailed);
    if (transfer.complete) add(transfer.complete.timestamp, year, 'Update complete — device rebooting', 'good', transfer.complete);
    const transferred = Boolean(doneEvidence) || (final > 0 && reached >= final);
    let endEvidence = transfer.complete || transfer.verified || transfer.lastPacket || transfer.latestRequest;

    if (relay) {
      add(relay.started.timestamp, year, `Forwarding image to ${ota.target}`, 'info', relay.started);
      for (const sample of relay.samples) {
        const ms = parseTime(sample.timestamp, year);
        if (ms !== null) ota.samples.push({ms, pct:pct(sample.sequence, final), stage:'Device to sensor'});
      }
      if (relay.ended) add(relay.ended.timestamp, year, `Sensor transfer finished at ${fmtPct(relayPct)}`, relayPct >= 99.9 ? 'good' : 'warn', relay.ended);
      endEvidence = relay.ended || relay.latest || endEvidence;
    }
    ota.endMs = parseTime(endEvidence?.timestamp, year) ?? ota.startMs;

    const percentText = fmtPct(relay ? relayPct : downloadPct);
    if (transfer.verifyFailed) {
      ota.status = 'failed';
      ota.headline = 'Downloaded image failed verification';
    } else if (!transferred || (relay && !relay.ended)) {
      const cut = transfer.interruptedBy || transfer.supersededBy;
      if (transfer.interruptedBy) add(transfer.interruptedBy.timestamp, year, 'Device rebooted during the transfer', 'bad', transfer.interruptedBy);
      if (transfer.supersededBy) add(transfer.supersededBy.timestamp, year, 'A new OTA started before this one finished', 'warn', transfer.supersededBy);
      ota.status = cut ? 'interrupted' : 'incomplete';
      ota.headline = transfer.interruptedBy ? `Stopped at ${percentText} — device rebooted` :
        transfer.supersededBy ? `Stopped at ${percentText} — replaced by a newer OTA` : `Still in progress when the log ends (${percentText})`;
      if (cut) ota.endMs = parseTime(cut.timestamp, year) ?? ota.endMs;
    } else if (isSensor) {
      const from = relay?.ended || doneEvidence;
      const next = transfers.find(item => item !== transfer && item.lineNumber > transfer.lineNumber && String(item.deviceType) === String(transfer.deviceType));
      const window = sensorVersions.filter(report => report.lineNumber > (from?.lineNumber ?? transfer.lineNumber) &&
        (!next || report.lineNumber < next.lineNumber) && (transfer.deviceType === null || String(report.deviceType) === String(transfer.deviceType)));
      const match = window.find(report => report.version === ota.version);
      if (match) {
        add(match.timestamp, year, `Sensor reports v${match.version}`, 'good', match);
        ota.status = 'applied';
        ota.headline = `Sensor is running v${match.version}`;
        ota.verifiedMs = parseTime(match.timestamp, year);
      } else if (window.length) {
        add(window.at(-1).timestamp, year, `Sensor still reports v${window.at(-1).version}`, 'bad', window.at(-1));
        ota.status = 'not-applied';
        ota.headline = `Transfer finished, but the sensor still reports v${window.at(-1).version}`;
      } else {
        ota.status = 'waiting';
        ota.headline = 'Transfer finished — no sensor version report after it';
      }
    } else {
      const boot = boots.find(item => item.lineNumber > (endEvidence?.lineNumber ?? transfer.lineNumber));
      const next = transfers.find(item => item !== transfer && item.lineNumber > transfer.lineNumber);
      if (!boot || (next && next.lineNumber < boot.lineNumber)) {
        ota.status = 'waiting';
        ota.headline = 'All packets transferred — no reboot logged yet';
      } else {
        const running = runningOf(boot);
        const failedSlot = boot.spiChecks?.find(check => check.ok === false);
        const inBoot = item => ({range:bootRange(boot), focus:[item.lineNumber]});
        add(boot.timestamp, year, `Rebooted${boot.resetCause ? ` (${boot.resetCause})` : ''}`, 'info', {lineNumber:boot.lineNumber, raw:boot.raw}, '', inBoot(boot));
        if (boot.systemInvalid) add(boot.systemInvalid.timestamp, year, 'Bootloader: installed image differs, checking the new image', 'info', boot.systemInvalid, '', inBoot(boot.systemInvalid));
        if (failedSlot) add(failedSlot.timestamp, year, `Bootloader rejected the new image (signature check failed at ${failedSlot.address})`, 'bad', failedSlot, '', inBoot(failedSlot));
        if (boot.copied) add(boot.copied.timestamp, year, 'Bootloader copied image into system flash', 'info', boot.copied, '', inBoot(boot.copied));
        if (boot.loadedFrom) add(boot.loadedFrom.timestamp, year, boot.loadedFrom.slot === 'fallback' ? 'Loaded the FALLBACK (previous) image' : 'Loaded the new image', boot.loadedFrom.slot === 'fallback' ? 'bad' : 'good', boot.loadedFrom, '', inBoot(boot.loadedFrom));
        if (running) add(boot.application?.timestamp || boot.timestamp, year, `Running ${running.name ? `${running.name} ` : ''}v${running.version}`,
          running.version === ota.version ? 'good' : 'bad', boot.application || {lineNumber:boot.lineNumber, raw:boot.raw}, `from ${running.source}`, inBoot(boot.application || boot));
        ota.rebootMs = parseTime(boot.timestamp, year);
        ota.verifiedMs = parseTime(boot.application?.timestamp || boot.timestamp, year);
        if (running && ota.version && running.version === ota.version) {
          ota.status = 'applied';
          ota.headline = `Running v${running.version} after reboot`;
        } else if (running && ota.version) {
          ota.status = 'not-applied';
          ota.headline = boot.loadedFrom?.slot === 'fallback' || failedSlot
            ? `New image rejected at boot — fell back to v${running.version}`
            : `Still running v${running.version} after reboot (expected v${ota.version})`;
        } else {
          ota.status = 'unknown';
          ota.headline = 'Rebooted, but the running version is not in the log';
        }
      }
    }
    ota.steps.sort((a, b) => (a.lineNumber ?? 0) - (b.lineNumber ?? 0));
    ota.durationMs = Number.isFinite(ota.endMs) && Number.isFinite(ota.startMs) ? ota.endMs - ota.startMs : null;
    return ota;
  }

  function ccuOta(session, log, year, index) {
    const history = (session.history || []).filter(item => item.valid !== false);
    let best = null;
    const samples = [];
    for (const item of history) {
      const value = pct(Number(item.current), Number(item.total));
      if (value === null) continue;
      if (best === null || value > best) best = value;
      const ms = parseTime(item.timestamp, year);
      if (ms !== null) samples.push({ms, pct:value, stage:item.stage || 'CCU transfer'});
    }
    const outcome = session.outcome || '';
    const reported = session.reportedFirmware || '';
    let status = 'incomplete', headline = `Transfer reached ${fmtPct(best)}`;
    if (/^Completed/.test(outcome)) {
      status = reported && session.version && reported !== session.version ? 'not-applied' : 'applied';
      headline = reported ? `CCU reports device now on v${reported}` : 'CCU reports the OTA completed';
    } else if (/^Failed/.test(outcome)) { status = 'failed'; headline = session.errors?.[0]?.message || session.errors?.[0]?.code || 'CCU reported an OTA failure'; }
    else if (/Conflicting/.test(outcome)) { status = 'unknown'; headline = 'CCU logs show conflicting success/failure evidence'; }
    else if (/Ended/.test(outcome)) { status = 'unknown'; headline = 'OTA ended; result not reported'; }
    const startMs = parseTime(session.startedAt, year);
    const endMs = parseTime(session.endedAt, year) ?? samples.at(-1)?.ms ?? startMs;
    const steps = [step(session.startedAt, year, `OTA requested by CCU${session.address ? ` for address ${session.address}` : ''}`, 'info', session.startEvidence?.[0])];
    for (const [stage, time] of Object.entries(session.stageTimes || {})) {
      if (time.startedAt) steps.push(step(time.startedAt, year, `${stage} started`, 'info', time.startEvidence));
      if (time.endedAt) steps.push(step(time.endedAt, year, `${stage} finished`, 'good', time.endEvidence));
    }
    for (const reboot of session.reboots || []) steps.push(step(reboot.timestamp, year, `Reboot reported${reboot.firmwareVersion ? ` (firmware v${reboot.firmwareVersion})` : ''}`, 'info', reboot));
    for (const error of session.errors || []) steps.push(step(error.timestamp, year, `Error: ${error.message || error.code || 'OTA failure'}`, 'bad', error));
    if (session.endedAt) steps.push(step(session.endedAt, year, `Ended: ${outcome || 'result not recorded'}`, STATUS[status].tone, session.completionEvidence));
    steps.sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0));
    const target = session.kind === 'sequence' ? 'Sequence file' : targetName(session.target, 'Unknown target');
    return {source:'ccu', role:'ccu', file:log.name, target, deviceType:session.target, isSensor:Boolean(session.isSensor), version:session.version || '',
      address:session.address || '', startedAt:session.startedAt, startMs, endMs, durationMs:Number.isFinite(endMs) && Number.isFinite(startMs) ? endMs - startMs : null,
      downloadPct:best, relayPct:null, corrupt:0, resends:0, samples, steps, status, headline, ccuIndex:index, finalSequence:null};
  }

  function guessYear(inputs) {
    for (const item of inputs.files || []) {
      for (const list of [item.scanned.boots, item.scanned.transfers, item.scanned.appBanners]) {
        const hit = (list || []).find(entry => /^\d{4}-/.test(entry.timestamp || ''));
        if (hit) return Number(hit.timestamp.slice(0, 4));
      }
    }
    return new Date().getUTCFullYear();
  }

  function build(inputs) {
    const year = guessYear(inputs);
    const otas = [], reboots = [], versions = [], sources = [];
    for (const item of inputs.files || []) {
      const {role, file, scanned} = item;
      const source = {role, file, key:`${role}\u0000${file}`, firstMs:null, lastMs:null};
      sources.push(source);
      const ctx = {role, file, year, boots:scanned.boots || [], sensorVersions:scanned.sensorVersions || [], transfers:scanned.transfers || []};
      for (const transfer of ctx.transfers) otas.push(deviceOta(transfer, ctx));
      let lastVersion = null;
      const restartList = [];
      for (const boot of ctx.boots) {
        const running = runningOf(boot);
        restartList.push({ms:parseTime(boot.timestamp, year), timestamp:boot.timestamp, lineNumber:boot.lineNumber, raw:boot.raw, role, file, range:bootRange(boot),
          cause:boot.resetCause || 'Not logged', running, kind:'Bootloader start',
          fallback:boot.loadedFrom?.slot === 'fallback', installed:Boolean(boot.copied)});
      }
      for (const banner of scanned.appBanners || []) {
        if (banner.boot) continue;
        restartList.push({ms:parseTime(banner.timestamp, year), timestamp:banner.timestamp, lineNumber:banner.lineNumber, raw:banner.raw, role, file,
          range:[Math.max(1, banner.lineNumber - 6), banner.lineNumber + 12],
          cause:'Not logged', running:{name:banner.name, version:banner.version, source:'application banner'}, kind:'Application start'});
      }
      if (!restartList.length) {
        let previous = null;
        for (const message of scanned.reboots || []) {
          const ms = parseTime(message.timestamp, year);
          const address = message.fields?.address || '';
          if (previous && previous.address === address && Number.isFinite(ms) && ms - previous.ms < 60000) continue;
          const major = message.fields?.masterDeviceMajorFirmwareVersion, minor = message.fields?.masterDeviceMinorFirmwareVersion;
          restartList.push({ms, timestamp:message.timestamp, lineNumber:message.lineNumber, raw:message.rawRecords?.join('\n'), role, file,
            range:[Math.max(1, message.lineNumber - 4), (message.rawLineNumbers?.at(-1) || message.lineNumber) + 6],
            cause:message.fields?.rebootCause || 'Not logged', running:major !== undefined ? {name:'', version:`${major}.${minor ?? 0}`, source:'reboot message'} : null,
            kind:`Reboot message${address ? ` (address ${address})` : ''}`});
          previous = {address, ms};
        }
      }
      restartList.sort((a, b) => a.lineNumber - b.lineNumber);
      for (const reboot of restartList) {
        if (reboot.running && reboot.running.version !== lastVersion) {
          versions.push({ms:reboot.ms, timestamp:reboot.timestamp, role, file, name:reboot.running.name, version:reboot.running.version, previous:lastVersion});
          reboot.versionChanged = lastVersion !== null;
          reboot.previousVersion = lastVersion;
          lastVersion = reboot.running.version;
        }
        reboots.push(reboot);
      }
      for (const ms of [...restartList.map(r => r.ms), ...otas.filter(o => o.file === file && o.role === role).flatMap(o => [o.startMs, o.endMs])]) {
        if (!Number.isFinite(ms)) continue;
        source.firstMs = source.firstMs === null ? ms : Math.min(source.firstMs, ms);
        source.lastMs = source.lastMs === null ? ms : Math.max(source.lastMs, ms);
      }
    }
    for (const log of inputs.ccu || []) {
      const source = {role:'ccu', file:log.name, key:`ccu\u0000${log.name}`, firstMs:null, lastMs:null};
      sources.push(source);
      (log.progress?.sessions || []).forEach((session, index) => otas.push(ccuOta(session, log, year, index)));
      for (const alert of log.progress?.resetAlerts || []) {
        reboots.push({ms:parseTime(alert.timestamp, year), timestamp:alert.timestamp, lineNumber:alert.lineNumber, raw:alert.rawRecords?.join('\n'), role:'ccu', file:log.name,
          focus:alert.rawLineNumbers, range:null,
          cause:alert.title === 'CM RESET' ? 'CM reset alert' : 'Device reboot alert', running:null,
          kind:`${alert.title}${alert.equipment ? ` · ${alert.equipment}` : alert.address ? ` · address ${alert.address}` : ''}`});
      }
      for (const ms of [...otas.filter(o => o.file === log.name && o.role === 'ccu').flatMap(o => [o.startMs, o.endMs]),
        ...reboots.filter(r => r.file === log.name && r.role === 'ccu').map(r => r.ms)]) {
        if (!Number.isFinite(ms)) continue;
        source.firstMs = source.firstMs === null ? ms : Math.min(source.firstMs, ms);
        source.lastMs = source.lastMs === null ? ms : Math.max(source.lastMs, ms);
      }
    }
    otas.sort((a, b) => (a.startMs ?? Infinity) - (b.startMs ?? Infinity));
    otas.forEach((ota, index) => { ota.number = index + 1; });
    // Link reboots that were caused by a finished OTA.
    for (const ota of otas) {
      if (!Number.isFinite(ota.rebootMs)) continue;
      const reboot = reboots.find(item => item.file === ota.file && item.role === ota.role && item.ms === ota.rebootMs);
      if (reboot) { reboot.ota = ota.number; ota.rebootIndex = reboots.indexOf(reboot); }
    }
    for (const reboot of reboots) {
      if (reboot.ota) continue;
      const during = otas.find(ota => ota.file === reboot.file && ota.role === reboot.role && ota.status === 'interrupted' && ota.endMs === reboot.ms);
      if (during) reboot.interruptedOta = during.number;
    }
    reboots.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity));
    const times = [...otas.flatMap(o => [o.startMs, o.endMs, o.verifiedMs]), ...reboots.map(r => r.ms)].filter(Number.isFinite);
    const range = times.length ? {min:Math.min(...times), max:Math.max(...times)} : null;
    const count = status => otas.filter(o => o.status === status).length;
    const causes = {};
    for (const reboot of reboots) causes[reboot.cause] = (causes[reboot.cause] || 0) + 1;
    return {otas, reboots, versions, sources:sources.filter(s => otas.some(o => o.file === s.file && o.role === s.role) || reboots.some(r => r.file === s.file && r.role === s.role)),
      range, causes, totals:{
        triggered:otas.length, applied:count('applied'), notApplied:count('not-applied') + count('failed'),
        open:count('interrupted') + count('incomplete') + count('waiting') + count('unknown'), skipped:count('skipped'),
        reboots:reboots.length, otaReboots:reboots.filter(r => r.ota).length, interruptedReboots:reboots.filter(r => r.interruptedOta).length
      }};
  }

  // ---------- rendering ----------
  const badge = status => `<span class="ota-badge ${STATUS[status].tone}">${STATUS[status].icon} ${esc(STATUS[status].label)}</span>`;
  const sourceLabel = item => `${ROLE_LABEL[item.role] || item.role} · ${item.file}`;
  const ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>';
  // Opens the log viewer: focus lines are highlighted, shown with `context` lines around them or the whole `range`.
  function evidenceButton(source, evidence, title) {
    const focus = (evidence?.focus || []).filter(Number.isSafeInteger);
    if (!focus.length && !evidence?.range) return '';
    const payload = {role:source.role, file:source.file, title:title || 'Log lines', focus, lines:evidence.lines || [], range:evidence.range || null, context:evidence.context ?? 12};
    return `<button type="button" class="raw-evidence" data-ota-evidence="${esc(JSON.stringify(payload))}" aria-label="View log lines" title="View log lines${focus.length > 1 ? ` (${focus.length} matches)` : ''}">${ICON}</button>`;
  }
  const rowEvidence = (r, title) => evidenceButton(r, {focus:r.focus || [r.lineNumber], lines:(r.raw || '').split('\n'), range:r.range, context:12}, title);

  function renderSummary(model) {
    const t = model.totals;
    const card = (value, label, sub, tone) => `<div class="ota-stat ${tone || ''}"><strong${typeof value === 'number' ? '' : ' class="text-value"'}>${value}</strong><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
    const causeText = Object.entries(model.causes).sort((a, b) => b[1] - a[1]).map(([cause, n]) => `${cause.replace(/_/g, ' ').toLowerCase()} ×${n}`).join(', ');
    const latest = new Map();
    for (const v of model.versions) latest.set(`${v.role}\u0000${v.file}`, v);
    const versionText = [...latest.values()].map(v => `${v.name ? `${v.name} ` : ''}v${v.version}`).join(', ');
    const cards = [
      card(t.triggered, 'OTAs triggered', t.skipped ? `${t.skipped} skipped (already installed)` : ''),
      card(t.applied, 'Applied', 'new version confirmed running', 'good'),
      card(t.notApplied, 'Not applied / failed', 'transferred but old version kept, or failed', t.notApplied ? 'bad' : ''),
      card(t.open, 'Interrupted / unconfirmed', 'stopped early or no result yet', t.open ? 'warn' : ''),
      card(t.reboots, 'Reboots', `${t.otaReboots} after an OTA${t.interruptedReboots ? ` · ${t.interruptedReboots} during an OTA` : ''}`),
      versionText ? card(esc(versionText), 'Latest running version', 'from the last boot in each log') : ''
    ].join('');
    const lines = model.otas.map(ota => `<li class="${STATUS[ota.status].tone}"><button type="button" class="link-btn" data-ota-focus="${ota.number}">#${ota.number}</button>
      ${badge(ota.status)} <span class="muted">${esc(formatTime(ota.startMs))}</span> <strong>${esc(ota.target)}${ota.version ? ` → v${esc(ota.version)}` : ''}</strong> — ${esc(ota.headline)}</li>`).join('');
    return `<div class="ota-stats">${cards}</div>
      ${causeText ? `<p class="muted">Reboot causes: ${esc(causeText)}.</p>` : ''}
      ${lines ? `<ul class="ota-headlines">${lines}</ul>` : '<p class="muted">No OTA was triggered in the selected logs.</p>'}`;
  }

  const TONE_COLOR = {good:'var(--accent-green)', bad:'var(--accent-red)', warn:'var(--accent-orange)', info:'var(--accent-primary)', muted:'var(--text-muted)'};
  const SERIES = ['#3b82f6', '#14b8a6', '#f59e0b', '#e879f9', '#ef4444', '#22c55e', '#a78bfa', '#f97316'];

  function niceTicks(min, max, width) {
    const span = Math.max(1, max - min), target = Math.max(2, Math.floor(width / 110));
    const steps = [1e3, 5e3, 15e3, 3e4, 6e4, 3e5, 6e5, 9e5, 18e5, 36e5, 72e5, 108e5, 216e5, 432e5, 864e5, 1728e5, 6048e5];
    const stepMs = steps.find(s => span / s <= target) || steps.at(-1);
    const ticks = [];
    for (let t = Math.ceil(min / stepMs) * stepMs; t <= max; t += stepMs) ticks.push(t);
    return {ticks, stepMs};
  }
  function tickLabel(ms, stepMs, first) {
    const d = new Date(ms);
    const day = `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const time = stepMs < 6e4 ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}` : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return stepMs >= 864e5 ? day : (first || (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) ? `${day} ${time}` : time);
  }

  // Full time range of the analysis, padded so the first and last marks are not on the edge.
  function bounds(model) {
    if (!model.range) return null;
    const pad0 = Math.max(60000, (model.range.max - model.range.min) * 0.02);
    return {min:model.range.min - pad0, max:model.range.max + pad0};
  }
  const overlay = (left, right, top, bottom) =>
    `<rect class="ota-selection" x="0" y="${top}" width="0" height="${bottom - top}" style="display:none"/>` +
    `<line class="ota-crosshair" x1="0" x2="0" y1="${top}" y2="${bottom}" style="display:none"/>`;

  function renderActivityChart(model, view, width = 1100) {
    const range = view || bounds(model);
    if (!range) return '<p class="muted">Times are missing from the logs, so the timeline cannot be drawn.</p>';
    const {min, max} = range;
    const left = 190, right = 20, laneH = 70, top = 26;
    const lanes = model.sources;
    const height = top + lanes.length * laneH + 28;
    const x = ms => left + (ms - min) / (max - min) * (width - left - right);
    const {ticks, stepMs} = niceTicks(min, max, width - left - right);
    let svg = ticks.map((t, i) => `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${height - 24}" class="grid"/><text x="${x(t)}" y="${height - 8}" text-anchor="middle">${esc(tickLabel(t, stepMs, i === 0))}</text>`).join('');
    lanes.forEach((lane, index) => {
      const y = top + index * laneH;
      const label = sourceLabel(lane);
      svg += `<rect x="0" y="${y}" width="${width}" height="${laneH}" class="${index % 2 ? 'lane-alt' : 'lane'}"/>`;
      svg += `<text x="8" y="${y + 22}" class="lane-label"><title>${esc(label)}</title>${esc(label.length > 26 ? `${label.slice(0, 25)}…` : label)}</text>`;
      if (lane.firstMs !== null) svg += `<line x1="${x(lane.firstMs)}" x2="${x(lane.lastMs)}" y1="${y + 34}" y2="${y + 34}" class="lane-span"/>`;
      for (const ota of model.otas.filter(o => o.file === lane.file && o.role === lane.role && Number.isFinite(o.startMs))) {
        const rawEnd = x(ota.endMs ?? ota.startMs);
        if (rawEnd < left || x(ota.startMs) > width - right) continue;
        const x1 = Math.max(left, x(ota.startMs)), x2 = Math.min(width - right, Math.max(rawEnd, x1 + 6));
        const color = TONE_COLOR[STATUS[ota.status].tone];
        const tip = `#${ota.number} ${ota.target}${ota.version ? ` → v${ota.version}` : ''}\n${STATUS[ota.status].label}: ${ota.headline}\n${formatTime(ota.startMs)} → ${formatTime(ota.endMs)} (${formatDuration(ota.durationMs)})`;
        svg += `<g class="ota-bar" data-ota-focus="${ota.number}" tabindex="0" role="button" data-tip="${esc(tip)}"><rect x="${x1}" y="${y + 22}" width="${x2 - x1}" height="24" rx="4" fill="${color}" fill-opacity=".28" stroke="${color}"/>`;
        const progress = ota.relayPct ?? ota.downloadPct;
        if (progress !== null && ota.status !== 'skipped') svg += `<rect x="${x1}" y="${y + 42}" width="${(x2 - x1) * progress / 100}" height="4" rx="2" fill="${color}"/>`;
        if (x2 - x1 > 46) svg += `<text x="${x1 + 5}" y="${y + 38}" class="bar-label">#${ota.number}${x2 - x1 > 120 && ota.version ? ` v${esc(ota.version)}` : ''}</text>`;
        svg += `</g>`;
      }
      let lastLabelX = -Infinity;
      for (const reboot of model.reboots.filter(r => r.file === lane.file && r.role === lane.role && Number.isFinite(r.ms))) {
        const rx = x(reboot.ms);
        if (rx < left || rx > width - right) continue;
        const tone = reboot.interruptedOta || reboot.fallback ? 'bad' : reboot.ota ? 'info' : 'warn';
        const tip = `Reboot ${formatTime(reboot.ms)}\nCause: ${reboot.cause}${reboot.running ? `\nRunning: ${reboot.running.name ? `${reboot.running.name} ` : ''}v${reboot.running.version}` : ''}${reboot.ota ? `\nAfter OTA #${reboot.ota}` : ''}${reboot.interruptedOta ? `\nInterrupted OTA #${reboot.interruptedOta}` : ''}`;
        svg += `<g class="reboot-mark" tabindex="0" data-tip="${esc(tip)}"><line x1="${rx}" x2="${rx}" y1="${y + 6}" y2="${y + laneH - 6}" stroke="${TONE_COLOR[tone]}" stroke-width="1.5"/><path d="M${rx - 4},${y + 4} L${rx + 4},${y + 4} L${rx},${y + 11} Z" fill="${TONE_COLOR[tone]}"/></g>`;
        if (reboot.versionChanged) {
          const crowded = rx - lastLabelX < 34;
          svg += `<text x="${rx + 3}" y="${y + laneH - (crowded ? 14 : 4)}" class="version-label">v${esc(reboot.running.version)}</text>`;
          lastLabelX = crowded ? lastLabelX : rx;
        }
      }
    });
    svg += overlay(left, width - right, top - 6, height - 24);
    return `<div class="chart-scroll"><svg class="ota-chart" data-chart="activity" data-min="${min}" data-max="${max}" data-left="${left}" data-right="${width - right}" data-top="${top}" data-lane-h="${laneH}"
      width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="OTA and reboot timeline">${svg}</svg></div>
      <div class="ota-legend"><span><i style="background:var(--accent-green)"></i>Applied</span><span><i style="background:var(--accent-red)"></i>Not applied / failed</span>
      <span><i style="background:var(--accent-orange)"></i>Interrupted / incomplete</span><span><i style="background:var(--accent-primary)"></i>Waiting / unverified</span>
      <span><b style="color:var(--accent-primary)">▼</b> Reboot after OTA</span><span><b style="color:var(--accent-orange)">▼</b> Other reboot</span><span><b style="color:var(--accent-red)">▼</b> Reboot during OTA / fallback boot</span>
      <span>Thin line under a bar = packets transferred</span></div>`;
  }

  function renderProgressChart(model, view, width = 1100) {
    const series = model.otas.filter(o => o.samples.length);
    if (!series.length) return '<p class="muted">No packet-level progress was logged.</p>';
    const {min, max} = view || bounds(model);
    const left = 190, right = 20, top = 12, height = 260, bottom = 26;
    const x = ms => left + (ms - min) / (max - min) * (width - left - right);
    const y = value => top + (1 - value / 100) * (height - top - bottom);
    const {ticks, stepMs} = niceTicks(min, max, width - left - right);
    let svg = [0, 25, 50, 75, 100].map(v => `<line x1="${left}" x2="${width - right}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('');
    svg += ticks.map((t, i) => `<text x="${x(t)}" y="${height - 8}" text-anchor="middle">${esc(tickLabel(t, stepMs, i === 0))}</text>`).join('');
    const legend = [];
    series.forEach((ota, index) => {
      const color = SERIES[index % SERIES.length];
      const stages = [...new Set(ota.samples.map(s => s.stage))];
      stages.forEach((stage, stageIndex) => {
        const all = ota.samples.filter(s => s.stage === stage);
        // keep one point either side of the window so lines run to the edges
        const first = Math.max(0, all.findIndex(s => s.ms >= min) - 1), lastIndex = all.findLastIndex(s => s.ms <= max);
        const points = lastIndex < 0 || all[first]?.ms > max ? [] : all.slice(first, Math.min(all.length, lastIndex + 2));
        if (!points.length) return;
        svg += `<polyline points="${points.map(p => `${x(p.ms).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2" ${stageIndex ? 'stroke-dasharray="5 4"' : ''}/>`;
        const last = points.at(-1);
        svg += `<circle cx="${x(last.ms)}" cy="${y(last.pct)}" r="4" fill="${color}" tabindex="0" data-tip="${esc(`#${ota.number} ${ota.target} · ${stage}\n${fmtPct(last.pct)} at ${formatTime(last.ms)}`)}"/>`;
      });
      legend.push(`<span><i style="background:${color}"></i>#${ota.number} ${esc(ota.target)}${ota.version ? ` v${esc(ota.version)}` : ''}${stages.length > 1 ? ' (dashed = device → sensor)' : ''}</span>`);
    });
    svg = `<defs><clipPath id="otaProgressClip"><rect x="${left}" y="0" width="${width - left - right}" height="${height}"/></clipPath></defs>` +
      svg.replace(/<polyline /g, '<polyline clip-path="url(#otaProgressClip)" ');
    svg += overlay(left, width - right, top, height - bottom);
    return `<div class="chart-scroll"><svg class="ota-chart" data-chart="progress" data-min="${min}" data-max="${max}" data-left="${left}" data-right="${width - right}" data-top="${top}"
      width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="OTA transfer progress over time">${svg}</svg></div><div class="ota-legend">${legend.join('')}</div>`;
  }

  function progressAt(samples, ms) {
    if (!samples.length || ms < samples[0].ms) return null;
    let lo = 0, hi = samples.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (samples[mid].ms <= ms) lo = mid; else hi = mid - 1; }
    const a = samples[lo], b = samples[lo + 1];
    if (!b) return a.pct;
    return a.pct + (b.pct - a.pct) * ((ms - a.ms) / Math.max(1, b.ms - a.ms));
  }

  // Plain-text description of what each log shows at a moment, for the chart crosshair.
  function describeAt(model, ms, lane) {
    const out = [formatTime(ms)];
    const lanes = lane ? [lane] : model.sources;
    for (const source of lanes) {
      const same = item => item.file === source.file && item.role === source.role;
      if (lanes.length > 1 || lane) out.push(`— ${sourceLabel(source)}`);
      const running = model.versions.filter(v => same(v) && v.ms <= ms).at(-1);
      if (running) out.push(`Running ${running.name ? `${running.name} ` : ''}v${running.version}`);
      const active = model.otas.filter(o => same(o) && o.startMs <= ms && ms <= (o.endMs ?? o.startMs));
      for (const ota of active) {
        const parts = [...new Set(ota.samples.map(sample => sample.stage))].map(stage => {
          const value = progressAt(ota.samples.filter(sample => sample.stage === stage), ms);
          return value === null ? null : `${stage.toLowerCase()} ${fmtPct(value)}`;
        }).filter(Boolean);
        out.push(`OTA #${ota.number} ${ota.target}${ota.version ? ` → v${ota.version}` : ''}${parts.length ? `: ${parts.join(', ')}` : ''}`);
      }
      if (!active.length) out.push('No OTA in progress');
      const reboot = model.reboots.filter(r => same(r) && r.ms <= ms).at(-1);
      if (reboot) out.push(`Last reboot ${formatTime(reboot.ms)} (${reboot.cause})`);
    }
    return out.join('\n');
  }

  function renderOverview(model, view, width = 1100) {
    const full = bounds(model);
    if (!full) return '';
    const left = 190, right = 20, height = 34;
    const x = ms => left + (ms - full.min) / (full.max - full.min) * (width - left - right);
    let svg = `<rect x="${left}" y="4" width="${width - left - right}" height="${height - 8}" rx="4" class="overview-bg"/>`;
    for (const ota of model.otas.filter(o => Number.isFinite(o.startMs))) {
      svg += `<rect x="${x(ota.startMs)}" y="10" width="${Math.max(3, x(ota.endMs ?? ota.startMs) - x(ota.startMs))}" height="14" rx="2" fill="${TONE_COLOR[STATUS[ota.status].tone]}" fill-opacity=".7"/>`;
    }
    for (const reboot of model.reboots.filter(r => Number.isFinite(r.ms))) svg += `<line x1="${x(reboot.ms)}" x2="${x(reboot.ms)}" y1="6" y2="${height - 6}" class="overview-reboot"/>`;
    const sel = view || full;
    svg += `<rect class="overview-window" x="${x(sel.min)}" y="2" width="${Math.max(4, x(sel.max) - x(sel.min))}" height="${height - 4}" rx="4"/>`;
    svg += `<text x="${left - 8}" y="${height / 2 + 4}" text-anchor="end">Full range</text>`;
    svg += overlay(left, width - right, 2, height - 2);
    return `<svg class="ota-chart ota-overview" data-chart="overview" data-min="${full.min}" data-max="${full.max}" data-left="${left}" data-right="${width - right}" data-top="2"
      width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Full time range; drag to choose a window">${svg}</svg>`;
  }

  function renderOtaTable(model) {
    if (!model.otas.length) return '<p class="muted">No OTA found. Device logs need firmware metadata / “Final Sequence Number” lines; CCU logs need CCU_OTA_PROCESS lines.</p>';
    const rows = model.otas.map(ota => {
      const progress = ota.status === 'skipped' ? '—' : ota.isSensor && ota.relayPct !== null
        ? `${fmtPct(ota.downloadPct)} to device<br>${fmtPct(ota.relayPct)} to sensor` : fmtPct(ota.downloadPct);
      const issues = [ota.corrupt ? `${ota.corrupt} corrupt` : '', ota.resends ? `${ota.resends.toLocaleString()} resends` : ''].filter(Boolean).join(' · ') || '—';
      const steps = ota.steps.map(s => `<li class="${s.tone}"><span class="step-time">${esc(formatTime(s.ms, true))}</span><span>${esc(s.label)}${s.detail ? ` <span class="muted">(${esc(s.detail)})</span>` : ''}</span>${evidenceButton(ota, s.evidence, `#${ota.number} · ${s.label}`)}</li>`).join('');
      return `<tr id="ota-row-${ota.number}" class="ota-row">
        <td>#${ota.number}</td>
        <td>${badge(ota.status)}<div class="headline">${esc(ota.headline)}</div></td>
        <td><strong>${esc(ota.target)}</strong>${ota.address ? `<div class="muted">address ${esc(ota.address)}</div>` : ''}</td>
        <td>${ota.version ? `v${esc(ota.version)}` : '—'}</td>
        <td>${esc(formatTime(ota.startMs))}</td>
        <td>${esc(formatDuration(ota.durationMs))}</td>
        <td>${progress}${ota.finalSequence ? `<div class="muted">${ota.finalSequence.toLocaleString()} packets</div>` : ''}</td>
        <td>${esc(issues)}</td>
        <td class="muted">${esc(sourceLabel(ota))}</td>
        <td><button type="button" class="link-btn" data-ota-zoom="${ota.number}">Zoom chart</button></td>
      </tr>
      <tr class="ota-steps-row"><td></td><td colspan="9"><details${ota.status === 'not-applied' || ota.status === 'failed' ? ' open' : ''}><summary>What happened (${ota.steps.length} steps)</summary><ol class="ota-steps">${steps}</ol></details></td></tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="ota-table"><thead><tr><th>#</th><th>Result</th><th>Target</th><th>Version</th><th>Started</th><th>Took</th><th>Progress</th><th>Packet issues</th><th>Log</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderReboots(model) {
    if (!model.reboots.length) return '<p class="muted">No reboots found.</p>';
    const rows = model.reboots.map((r, index) => {
      const note = r.ota ? `After OTA #${r.ota}` : r.interruptedOta ? `Interrupted OTA #${r.interruptedOta}` : '';
      return `<tr class="${r.fallback || r.interruptedOta ? 'bad' : ''}"><td>${index + 1}</td><td>${esc(formatTime(r.ms))} ${rowEvidence(r, `Reboot ${formatTime(r.ms)} · ${r.cause}`)}</td><td>${esc(r.cause)}</td>
        <td>${r.running ? `${esc(r.running.name ? `${r.running.name} ` : '')}v${esc(r.running.version)}${r.versionChanged ? ` <span class="ota-badge warn">changed from v${esc(r.previousVersion)}</span>` : ''}` : '<span class="muted">not logged</span>'}${r.fallback ? ' <span class="ota-badge bad">fallback image</span>' : ''}</td>
        <td>${esc(note) || '<span class="muted">—</span>'}</td><td class="muted">${esc(r.kind)} · ${esc(sourceLabel(r))}</td></tr>`;
    });
    const table = list => `<div class="table-wrap"><table class="ota-table"><thead><tr><th>#</th><th>Time</th><th>Reset cause</th><th>Running after boot</th><th>OTA link</th><th>Source</th></tr></thead><tbody>${list.join('')}</tbody></table></div>`;
    return rows.length > 25 ? table(rows.slice(0, 25)) + `<details><summary>Show ${rows.length - 25} more reboots</summary>${table(rows.slice(25))}</details>` : table(rows);
  }

  function renderVersions(model) {
    if (!model.versions.length) return '';
    return `<ol class="ota-versions">${model.versions.map(v => `<li><span class="step-time">${esc(formatTime(v.ms))}</span> ${esc(v.name ? `${v.name} ` : '')}<strong>v${esc(v.version)}</strong>${v.previous ? ` <span class="muted">(was v${esc(v.previous)})</span>` : ' <span class="muted">(first seen)</span>'} <span class="muted">· ${esc(sourceLabel(v))}</span></li>`).join('')}</ol>`;
  }

  const api = {build, bounds, describeAt, progressAt, renderOverview, evidenceButton, parseTime, formatTime, formatDuration, renderSummary, renderActivityChart, renderProgressChart, renderOtaTable, renderReboots, renderVersions, STATUS};
  root.OtaSummary = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
