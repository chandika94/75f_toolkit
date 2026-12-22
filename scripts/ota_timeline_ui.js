(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const roles = ['ccu','cm','device','sensor'];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let ccuLogs = [], page = 0, timelineRun = 0, timelineIndex, filterTimer;
  let model = null, view = null, viewerRun = 0;
  const sources = new Map();
  const sourceKey = (role, file) => `${role}\u0000${file}`;
  const pageSize = 100;

  // ---------- modal (same look and behaviour as the CCU Logs Analyzer) ----------
  const modal = $('otaModal');
  const closeModal = () => { modal.classList.remove('active'); viewerRun++; };
  window.OtaUiNotice = message => { $('error').textContent = message; };
  window.OtaUiModal = (title, body, copy) => {
    $('otaModalTitle').innerHTML = title;
    $('otaModalBody').innerHTML = body;
    const raw = $('otaModalBody').querySelector('#otaRawLogcatText');
    $('otaModalWrapControl').hidden = !raw;
    if (raw) {
      try { $('otaModalWrap').checked = localStorage.getItem('75f_ccu_logcat_wrap') === 'true'; }
      catch (error) { window.OtaUiNotice(`Could not read logcat wrap preference: ${error.message}`); }
      window.setOtaRawWrap($('otaModalWrap').checked, false);
    }
    $('otaModalCopy').onclick = async () => {
      const text = typeof copy === 'function' ? copy() : copy ?? $('otaModalBody').innerText;
      try { await navigator.clipboard.writeText(text); }
      catch (error) { window.OtaUiNotice(`Could not copy: ${error.message}`); }
    };
    modal.classList.add('active');
  };
  $('otaModalClose').addEventListener('click', closeModal);
  modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
  document.addEventListener?.('keydown', event => { if (event.key === 'Escape' && modal.classList.contains('active')) closeModal(); });
  $('otaModalWrap').addEventListener('change', event => window.setOtaRawWrap(event.target.checked));

  // ---------- log viewer with surrounding lines ----------
  function windowsFor(payload, extra) {
    const focus = (payload.focus || []).filter(Number.isSafeInteger).sort((a, b) => a - b);
    let windows = payload.range ? [[payload.range[0], payload.range[1]]] : [];
    let context = payload.context ?? 12;
    // keep very long match lists readable: shrink context until the total stays reasonable
    while (!payload.range && focus.length * (2 * context + 1) > 2500 && context > 1) context = Math.floor(context / 2);
    for (const n of focus) if (!windows.some(([a, b]) => n >= a && n <= b)) windows.push([n - context, n + context]);
    windows = windows.map(([a, b]) => [Math.max(1, a), b]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const item of windows) {
      const last = merged.at(-1);
      if (last && item[0] <= last[1] + 1) last[1] = Math.max(last[1], item[1]); else merged.push([...item]);
    }
    if (merged.length) { merged[0][0] = Math.max(1, merged[0][0] - extra.above); merged.at(-1)[1] += extra.below; }
    return merged;
  }
  async function readWindows(source, windows) {
    const lines = [];
    for (const [from, to] of windows) {
      if (lines.length && lines.at(-1).n >= from) continue;
      let stream, first = 1;
      if (source.blob && source.checkpoints?.length) {
        const checkpoint = source.checkpoints.filter(item => item.line <= from).at(-1) || {line:1, offset:0};
        stream = source.blob.slice(checkpoint.offset).stream(); first = checkpoint.line;
      } else stream = source.open();
      lines.push(...await OtaTimeline.readLines(stream, from, to, first));
    }
    return lines;
  }
  const highlight = text => escape(text).replace(/^(\s*\[?)((?:\d{4}-)?\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?)/, '$1<strong>$2</strong>');
  function renderLog(lines, windows, focus) {
    const marked = new Set(focus);
    let html = '', previous = null;
    for (const line of lines) {
      if (previous !== null && line.n > previous + 1) html += `<div class="log-gap">⋯ ${(line.n - previous - 1).toLocaleString()} lines not shown ⋯</div>`;
      html += `<div class="log-line${marked.has(line.n) ? ' focus' : ''}" data-line="${line.n}"><span class="ln">${line.n}</span><span class="tx">${highlight(line.text) || ' '}</span></div>`;
      previous = line.n;
    }
    return html;
  }
  async function openEvidence(payload) {
    const run = ++viewerRun;
    const source = sources.get(sourceKey(payload.role, payload.file));
    const focus = (payload.focus || []).filter(Number.isSafeInteger);
    const extra = {above:0, below:0};
    let shown = [], current = -1;
    const label = [payload.role?.toUpperCase(), payload.file].filter(Boolean).join(' · ');
    const draw = (lines, note) => {
      shown = lines;
      const first = lines[0]?.n, last = lines.at(-1)?.n;
      const nav = focus.length > 1 ? `<span class="log-nav"><span>${focus.length} matching lines</span>
        <button type="button" class="btn btn-outline btn-sm" data-log-jump="-1">◀ Previous</button><button type="button" class="btn btn-outline btn-sm" data-log-jump="1">Next ▶</button></span>` : '';
      $('otaModalBody').innerHTML = `<div class="log-meta"><span>Source: ${escape(label)}${first ? ` • Lines ${first.toLocaleString()}–${last.toLocaleString()}` : ''}${note ? ` • ${escape(note)}` : ''}</span>${nav}</div>
        ${source ? '<div class="log-more"><button type="button" class="btn btn-outline btn-sm" data-log-more="above">▲ 25 more lines above</button></div>' : ''}
        <div id="otaRawLogcatText" class="log-view">${renderLog(lines, null, focus)}</div>
        ${source ? '<div class="log-more"><button type="button" class="btn btn-outline btn-sm" data-log-more="below">▼ 25 more lines below</button></div>' : ''}`;
      window.setOtaRawWrap?.($('otaModalWrap').checked, false);
      const firstFocus = $('otaModalBody').querySelector('.log-line.focus');
      if (firstFocus && current < 0) firstFocus.scrollIntoView?.({block:'center'});
    };
    const recorded = focus.map((n, i) => ({n, text:payload.lines?.[i] ?? ''})).filter(line => line.text);
    window.OtaUiModal(escape(payload.title || 'Log lines'), '<p class="muted">Loading surrounding log lines…</p><div id="otaRawLogcatText"></div>',
      () => shown.map(line => line.text).join('\n'));
    const load = async () => {
      if (!source) { draw(recorded, 'surrounding lines cannot be reread from this source (7z archives are read once)'); return; }
      try {
        const lines = await readWindows(source, windowsFor(payload, extra));
        if (run === viewerRun) draw(lines.length ? lines : recorded);
      } catch (error) {
        if (run === viewerRun) draw(recorded, `could not reread the file (${error.message})`);
      }
    };
    $('otaModalBody').onclick = event => {
      const more = event.target.closest?.('[data-log-more]');
      if (more) { extra[more.dataset.logMore] += 25; load(); return; }
      const jump = event.target.closest?.('[data-log-jump]');
      if (!jump) return;
      const rows = [...$('otaModalBody').querySelectorAll('.log-line.focus')];
      if (!rows.length) return;
      rows[current]?.classList.remove('current');
      current = (current + Number(jump.dataset.logJump) + rows.length) % rows.length;
      rows[current].classList.add('current');
      rows[current].scrollIntoView?.({block:'center', behavior:'smooth'});
    };
    await load();
  }

  $('results').addEventListener('click', event => {
    const zoom = event.target.closest('[data-ota-zoom]');
    if (zoom) { focusOta(Number(zoom.dataset.otaZoom), true); return; }
    const focus = event.target.closest('[data-ota-focus]');
    if (focus) { focusOta(Number(focus.dataset.otaFocus), false); return; }
    const button = event.target.closest('button[data-ota-evidence]');
    if (!button) return;
    let evidence;
    try { evidence = JSON.parse(button.dataset.otaEvidence); }
    catch (error) {
      window.OtaUiNotice(`Could not open original log lines: ${error.message}`);
      return;
    }
    if (!evidence.focus) evidence = {...evidence, focus:evidence.numbers, title:'Original log lines'};
    openEvidence(evidence);
  });
  window.addEventListener('pagehide', event => {
    if (!event.persisted && timelineIndex) timelineIndex.close().catch(error => console.error('Timeline index cleanup failed:', error));
  });
  try { document.documentElement.dataset.theme = localStorage.getItem('75f_theme') || 'dark'; }
  catch (error) { console.warn('Theme preference unavailable:', error); }
  $('themeToggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('75f_theme', theme); } catch (error) { console.warn('Theme preference could not be saved:', error); }
  });
  window.addEventListener('storage', event => {
    if (event.key === '75f_theme') document.documentElement.dataset.theme = event.newValue === 'light' ? 'light' : 'dark';
  });

  // ---------- raw log line index ----------
  async function showTimeline() {
    if (!$('timelineDetails').open) return;
    const run = ++timelineRun;
    const search = $('filter').value.toLowerCase();
    $('timeline').innerHTML = '<tr><td colspan="3">Loading timeline…</td></tr>';
    $('prev').disabled = $('next').disabled = true;
    try {
      const {rows,total:found} = await timelineIndex.query($('eventMode').value,search,page * pageSize,pageSize,() => run !== timelineRun);
      if (run !== timelineRun) return;
      const count = Math.max(1, Math.ceil(found / pageSize));
      if (page >= count) { page = count - 1; return showTimeline(); }
      $('timeline').innerHTML = rows.map(event =>
        `<tr><td>${escape(event.timestamp || 'Not recorded')}</td><td>${OtaSummary.evidenceButton({role:event.role, file:event.file}, {focus:[event.lineNumber], lines:[event.raw]}, `Line ${event.lineNumber}`)} ${escape(event.role.toUpperCase())} · ${escape(event.file)} · ${event.lineNumber}</td><td><pre>${escape(event.raw)}</pre></td></tr>`).join('') || '<tr><td colspan="3">No matching evidence.</td></tr>';
      $('page').textContent = `Page ${page + 1} of ${count} · ${found.toLocaleString()} matching lines`;
      $('prev').disabled = page === 0;
      $('next').disabled = page + 1 >= count;
    } catch (error) {
      if (run !== timelineRun) return;
      console.error('Timeline scan failed:', error);
      $('timeline').innerHTML = `<tr><td colspan="3">Could not read the timeline: ${escape(error.message)}</td></tr>`;
      $('page').textContent = 'Timeline scan failed.';
    }
  }
  $('timelineDetails').addEventListener('toggle', () => { if ($('timelineDetails').open && timelineIndex) showTimeline(); else timelineRun++; });
  $('filter').addEventListener('input', () => {
    page = 0; timelineRun++;
    clearTimeout(filterTimer);
    filterTimer = setTimeout(showTimeline,200);
  });
  $('eventMode').addEventListener('change', () => { page = 0; showTimeline(); });
  $('prev').addEventListener('click', () => { page--; showTimeline(); });
  $('next').addEventListener('click', () => { page++; showTimeline(); });

  // ---------- tooltips ----------
  const tip = () => $('otaTip');
  function placeTip(text, x, y) {
    const el = tip();
    if (!el || !text) return;
    el.textContent = text;
    el.hidden = false;
    el.style.left = `${Math.min(x + 14, (window.innerWidth || 1200) - 340)}px`;
    el.style.top = `${Math.min(y + 16, (window.innerHeight || 900) - el.offsetHeight - 8)}px`;
  }
  const hideTip = () => { if (tip()) tip().hidden = true; };
  $('results').addEventListener('focusin', event => {
    const target = event.target.closest?.('[data-tip]');
    if (!target) return;
    const box = target.getBoundingClientRect();
    placeTip(target.dataset.tip, box.left + box.width / 2, box.top);
  });
  $('results').addEventListener('focusout', hideTip);

  // ---------- charts: shared time window, hover readout, drag to zoom ----------
  const full = () => model && OtaSummary.bounds(model);
  const current = () => view || full();
  function setView(min, max) {
    const all = full();
    if (!all) return;
    const span = Math.max(1000, max - min);
    min = Math.max(all.min, Math.min(min, all.max - span));
    max = Math.min(all.max, min + span);
    view = max - min >= all.max - all.min - 1 ? null : {min, max};
    drawCharts();
  }
  const pad = n => String(n).padStart(2, '0');
  const localInput = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
  function renderTimeWindow() {
    const all = full(), range = current();
    if (!all) { $('timeWindow').innerHTML = ''; return; }
    const days = [];
    for (let day = Math.floor(all.min / 864e5) * 864e5; day <= all.max; day += 864e5) days.push(day);
    const span = range.max - range.min;
    $('timeWindow').innerHTML = `<strong>Time window</strong>
      <button type="button" class="btn btn-outline btn-sm${view ? '' : ' active'}" data-window="all">All data</button>
      ${[[15,'15m'],[30,'30m'],[60,'1h'],[180,'3h'],[360,'6h'],[720,'12h'],[1440,'24h']].map(([m, label]) => `<button type="button" class="btn btn-outline btn-sm${view && Math.abs(span - m * 6e4) < 1000 ? ' active' : ''}" data-window-span="${m * 6e4}">${label}</button>`).join('')}
      ${days.length > 1 ? days.map(day => `<button type="button" class="btn btn-outline btn-sm" data-window-day="${day}">${new Date(day).toISOString().slice(5, 10)}</button>`).join('') : ''}
      <button type="button" class="btn btn-outline btn-sm" data-window-step="-1"${view ? '' : ' disabled'}>◀ Prev</button>
      <button type="button" class="btn btn-outline btn-sm" data-window-step="1"${view ? '' : ' disabled'}>Next ▶</button>
      <details><summary class="btn btn-outline btn-sm">Set exact time</summary><div>
        <label>From <input type="datetime-local" step="1" id="windowFrom" value="${localInput(range.min)}"></label>
        <label>To <input type="datetime-local" step="1" id="windowTo" value="${localInput(range.max)}"></label>
        <button type="button" class="btn btn-primary btn-sm" data-window="apply">Apply</button></div></details>
      <button type="button" class="btn btn-outline btn-sm" data-window="all"${view ? '' : ' disabled'}>Reset zoom</button>`;
  }
  $('timeWindow').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const range = current(), span = range.max - range.min;
    if (button.dataset.window === 'all') { view = null; drawCharts(); }
    else if (button.dataset.window === 'apply') {
      const from = Date.parse(`${$('windowFrom').value}Z`), to = Date.parse(`${$('windowTo').value}Z`);
      if (Number.isFinite(from) && Number.isFinite(to) && to > from) setView(from, to);
      else window.OtaUiNotice('Choose a "To" time after the "From" time.');
    } else if (button.dataset.windowSpan) setView(range.min, range.min + Number(button.dataset.windowSpan));
    else if (button.dataset.windowDay) setView(Number(button.dataset.windowDay), Number(button.dataset.windowDay) + 864e5);
    else if (button.dataset.windowStep) setView(range.min + Number(button.dataset.windowStep) * span, range.max + Number(button.dataset.windowStep) * span);
  });

  function attachChart(svg) {
    const kind = svg.dataset.chart;
    const min = Number(svg.dataset.min), max = Number(svg.dataset.max);
    const left = Number(svg.dataset.left), right = Number(svg.dataset.right), top = Number(svg.dataset.top);
    const crosshair = svg.querySelector('.ota-crosshair'), selection = svg.querySelector('.ota-selection');
    const local = event => {
      const box = svg.getBoundingClientRect();
      return {x:(event.clientX - box.left) * (svg.viewBox.baseVal.width / box.width), y:(event.clientY - box.top) * (svg.viewBox.baseVal.height / box.height)};
    };
    const timeAt = x => min + (Math.max(left, Math.min(right, x)) - left) / (right - left) * (max - min);
    let drag = null;
    svg.addEventListener('pointermove', event => {
      const {x, y} = local(event);
      if (drag) {
        const a = Math.max(left, Math.min(right, drag.x)), b = Math.max(left, Math.min(right, x));
        selection.style.display = '';
        selection.setAttribute('x', Math.min(a, b));
        selection.setAttribute('width', Math.abs(b - a));
        hideTip();
        return;
      }
      if (x < left || x > right) { crosshair.style.display = 'none'; hideTip(); return; }
      crosshair.style.display = '';
      crosshair.setAttribute('x1', x); crosshair.setAttribute('x2', x);
      const ms = timeAt(x);
      const mark = event.target.closest?.('[data-tip]');
      let text;
      if (kind === 'overview') text = `${OtaSummary.formatTime(ms)}\nDrag to choose a window, or click to centre it here.`;
      else if (kind === 'activity') {
        const lane = model.sources[Math.floor((y - top) / Number(svg.dataset.laneH))];
        text = mark ? `${mark.dataset.tip}` : OtaSummary.describeAt(model, ms, lane);
      } else text = mark ? mark.dataset.tip : OtaSummary.describeAt(model, ms);
      placeTip(text, event.clientX, event.clientY);
    });
    svg.addEventListener('pointerleave', () => { if (!drag) { crosshair.style.display = 'none'; hideTip(); } });
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      const {x} = local(event);
      if (x < left || x > right) return;
      drag = {x, pointer:event.pointerId};
      svg.setPointerCapture?.(event.pointerId);
    });
    const finish = event => {
      if (!drag) return;
      const {x} = local(event), from = drag.x;
      svg.releasePointerCapture?.(drag.pointer);
      drag = null;
      selection.style.display = 'none';
      if (Math.abs(x - from) >= 8) { setView(timeAt(Math.min(from, x)), timeAt(Math.max(from, x))); return; }
      // a plain click: open the OTA under the pointer, or recentre from the overview strip
      const target = document.elementFromPoint?.(event.clientX, event.clientY)?.closest?.('[data-ota-focus]');
      if (target && kind === 'activity') focusOta(Number(target.dataset.otaFocus), false);
      else if (kind === 'overview') { const range = current(), half = (range.max - range.min) / 2, at = timeAt(x); setView(at - half, at + half); }
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', () => { drag = null; selection.style.display = 'none'; });
    svg.addEventListener('dblclick', () => { view = null; drawCharts(); });
  }

  function chartWidth() {
    const width = $('chartsCard').clientWidth || 1140;
    return Math.max(760, Math.round(width - 40));
  }
  function drawCharts() {
    if (!model) return;
    const width = chartWidth();
    $('overviewChart').innerHTML = OtaSummary.renderOverview(model, view, width);
    $('activityChart').innerHTML = OtaSummary.renderActivityChart(model, view, width);
    $('progressChart').innerHTML = OtaSummary.renderProgressChart(model, view, width);
    const range = current();
    $('viewLabel').textContent = range ? `${view ? 'Zoomed to' : 'Showing'} ${OtaSummary.formatTime(range.min)} → ${OtaSummary.formatTime(range.max)}` : '';
    renderTimeWindow();
    for (const svg of $('chartsCard').querySelectorAll?.('svg[data-chart]') || []) attachChart(svg);
  }
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawCharts, 150); });

  function focusOta(number, zoom) {
    const ota = model?.otas.find(item => item.number === number);
    if (!ota) return;
    if (zoom && Number.isFinite(ota.startMs)) {
      const end = Math.max(ota.endMs ?? ota.startMs, ota.verifiedMs ?? 0, ota.startMs + 60000);
      const margin = Math.max(30000, (end - ota.startMs) * 0.06);
      setView(ota.startMs - margin, end + margin);
      $('chartsCard').scrollIntoView?.({behavior:'smooth', block:'start'});
      return;
    }
    const row = $(`ota-row-${number}`);
    if (!row) return;
    row.nextElementSibling?.querySelector('details')?.setAttribute('open', '');
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 1600);
    row.scrollIntoView?.({behavior:'smooth', block:'center'});
  }
  $('results').addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const focus = event.target.closest?.('g[data-ota-focus]');
    if (focus) { event.preventDefault(); focusOta(Number(focus.dataset.otaFocus), false); }
  });

  // ---------- analysis ----------
  $('analyze').addEventListener('click', async () => {
    const files = roles.flatMap(role => [...$(role).files].map(file => ({role,file})));
    $('error').textContent = '';
    if (!files.length) { $('error').textContent = 'Select at least one log file.'; return; }
    $('analyze').disabled = true;
    $('results').hidden = true;
    timelineRun++; page = 0; view = null; model = null;
    ccuLogs = [];
    sources.clear();
    window.OtaWorkspaceLogs = ccuLogs;
    const scannedFiles = [];
    try {
      if (timelineIndex) { await timelineIndex.close(); timelineIndex = null; }
      timelineIndex = await OtaIndex.create();
      let sourceCount = 0;
      for (const selected of files) {
        const role = selected.role;
        $('status').textContent = `Opening ${role.toUpperCase()}: ${selected.file.name}`;
        for await (const file of OtaArchives.sources(selected.file, role, update => {
          $('status').textContent = `Extracting ${role.toUpperCase()}: ${selected.file.name} / ${update.name} (${Math.min(100, Math.round(update.bytesRead / Math.max(1, update.size) * 100))}%)`;
        }, null, (name,records) => timelineIndex.write(role,name,records))) {
          sourceCount++;
          const progress = ({bytesRead}) => { $('status').textContent = `Reading ${role.toUpperCase()}: ${file.name} (${Math.min(100, Math.round(bytesRead / Math.max(1,file.size) * 100))}%)`; };
          const android = role === 'ccu' && !file.scanned ? OtaAndroidParser.createOtaLogParser() : null;
          const scanned = file.scanned || await OtaTimeline.scanDeviceStream(file.stream(), progress, {
            role, file:file.name,
            onMatch:event => timelineIndex.push(role,file.name,event),
            flush:() => timelineIndex.flush(role,file.name),
            onLine:android ? (line,number) => { if (OtaAndroidParser.otaStreamIsEvidence(line)) android.push(line,number); } : undefined
          });
          await timelineIndex.flush(role,file.name);
          // Remember how to reread this log for the line viewer (plain files seek by checkpoint; archive entries restream).
          if (!file.scanned && typeof file.stream === 'function') {
            sources.set(sourceKey(role, file.name), {blob:typeof file.slice === 'function' ? file : null, checkpoints:scanned.checkpoints, open:() => file.stream()});
          }
          scannedFiles.push({role, file:file.name, scanned});
          if (role === 'ccu') ccuLogs.push({name:file.name, progress:file.parsed || android.finish()});
        }
      }
      model = OtaSummary.build({files:scannedFiles, ccu:ccuLogs});
      $('summary').innerHTML = OtaSummary.renderSummary(model);
      $('otaCount').textContent = `(${model.otas.length})`;
      $('otaTable').innerHTML = OtaSummary.renderOtaTable(model);
      $('rebootCount').textContent = `(${model.reboots.length})`;
      $('rebootTable').innerHTML = OtaSummary.renderReboots(model);
      $('versionList').innerHTML = OtaSummary.renderVersions(model) || '<p class="muted">No running version was logged.</p>';
      const ccuMarkup = ccuLogs.some(log => log.progress.found) ? OtaAndroidParser.renderOtaLogProgress(ccuLogs) +
        OtaAndroidParser.renderOtaLogProgress(ccuLogs,'sequence') + OtaAndroidParser.renderSensorInfo(ccuLogs) +
        (ccuLogs.some(log => log.progress.resetAlerts?.length) ? OtaAndroidParser.renderResetEvents(ccuLogs) : '') : '';
      $('ccuSection').hidden = !ccuMarkup;
      $('ccuDetails').innerHTML = ccuMarkup;
      $('status').textContent = `Scanned ${sourceCount} log file(s) from ${files.length} selection(s).`;
      $('results').hidden = false;
      drawCharts();
      $('eventCount').textContent = '(indexed locally)';
      showTimeline();
    } catch (error) {
      console.error('OTA log analysis failed:', error);
      if (timelineIndex) {
        try { await timelineIndex.close(); } catch (cleanupError) { console.error('Timeline index cleanup failed:', cleanupError); }
        timelineIndex = null;
      }
      $('error').textContent = `Could not analyze logs: ${error.message}`;
      $('status').textContent = 'Analysis did not complete; no results are shown.';
    } finally { $('analyze').disabled = false; }
  });
})();
