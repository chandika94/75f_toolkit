(function (root) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function raw(record, source = record) {
    const lines = record.rawRecords || (record.raw ? [record.raw] : []);
    const numbers = record.rawLineNumbers || [record.lineNumber];
    if (!lines.length) return '';
    const evidence = {lines,numbers,role:source?.role,file:source?.file};
    return `<button type="button" class="raw-evidence" data-ota-evidence="${esc(JSON.stringify(evidence))}" aria-label="View original log lines" title="View original log lines"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg></button>`;
  }
  function metadata(record, source = record) {
    const data = record.data || record.fields;
    return `<details><summary>Firmware metadata · ${esc(record.timestamp || 'time not recorded')}</summary>${raw(record,source)}
      ${record.error ? `<p class="error">${esc(record.error)}</p>` :
        `<pre class="metadata-content">${esc(JSON.stringify(data ?? {}, null, 2))}</pre>`}</details>`;
  }
  function chart(title, samples, metric, limit) {
    const valid = samples.filter(sample => Number.isFinite(sample.value) && sample.timestamp);
    if (!valid.length) return '';
    const times = OtaAndroidParser.otaChartTimes(valid.map(sample => ({timestamp:sample.timestamp.replace('T',' ')})));
    if (times.some(time => time === null)) return `<p class="muted">${esc(title)}: timestamps are incomplete; graph unavailable.</p>`;
    const indexes = valid.length > 1000 ? Array.from({length:1000}, (_,i) => Math.round(i * (valid.length - 1) / 999)) : valid.map((_,i) => i);
    const selected = indexes.map(i => ({...valid[i], time:times[i]})).sort((a,b) => a.time - b.time);
    const min = times.reduce((a,b) => Math.min(a,b), Infinity), max = times.reduce((a,b) => Math.max(a,b), -Infinity);
    const maximum = limit || valid.reduce((a,b) => Math.max(a,b.value), 1);
    const x = time => 55 + (max === min ? .5 : (time - min) / (max - min)) * 820;
    const y = value => 205 - Math.max(0, Math.min(1, value / maximum)) * 170;
    const groups = new Map();
    for (const point of selected) {
      if (!groups.has(point.series)) groups.set(point.series,[]);
      groups.get(point.series).push(point);
    }
    const colors = ['#3b82f6','#14b8a6','#f59e0b','#e879f9','#ef4444'];
    const graph = [...groups].map(([name, points], index) => {
      const color = colors[index % colors.length];
      return `<polyline points="${points.map(point => `${x(point.time)},${y(point.value)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>` +
        points.map(point => `<circle cx="${x(point.time)}" cy="${y(point.value)}" r="3" fill="${color}" tabindex="0"><title>${esc(`${name} · ${point.timestamp} · ${metric}: ${point.value}${point.lineNumber ? ` · line ${point.lineNumber}` : ''}`)}</title></circle>`).join('');
    }).join('');
    return `<details class="progress-chart"><summary>${esc(title)}</summary>
      <p class="muted">${esc(metric)} over recorded time. ${selected.length < valid.length ? `Showing ${selected.length} of ${valid.length} recorded samples. ` : ''}Hover or focus a point for details.</p>
      <div class="chart-scroll"><svg viewBox="0 0 900 250" role="img" aria-label="${esc(title)}">
      <line x1="55" y1="35" x2="55" y2="205" stroke="currentColor"/><line x1="55" y1="205" x2="875" y2="205" stroke="currentColor"/>
      <text x="50" y="40" text-anchor="end" fill="currentColor">${maximum}</text><text x="50" y="209" text-anchor="end" fill="currentColor">0</text>${graph}
      <text x="55" y="235" fill="currentColor">${esc(selected[0].timestamp)}</text><text x="875" y="235" text-anchor="end" fill="currentColor">${esc(selected.at(-1).timestamp)}</text></svg></div>
      <p>${[...groups.keys()].map((name,index) => `<span style="color:${colors[index % colors.length]}">●</span> ${esc(name)}`).join(' &nbsp; ')}</p></details>`;
  }
  function attemptDetails(attempt, contentOnly = false) {
    const evidence = [...(attempt.startEvidence || []), ...(attempt.history || []), ...(attempt.statuses || []),
      ...(attempt.errors || []), ...(attempt.alerts || []), ...(attempt.reboots || []), ...(attempt.metadata || []), ...(attempt.sensors || []),
      ...Object.values(attempt.stageTimes || {}).flatMap(item => [item.startEvidence, item.lastEvidence, item.endEvidence].filter(Boolean))];
    const time = value => {
      const record = value && evidence.find(item => item.timestamp === value || item.rawRecords?.some(line => line.includes(value)));
      return `${record ? raw(record) : ''} ${esc(value || 'Not recorded')}`;
    };
    const stages = Object.entries(attempt.stageTimes || {}).map(([stage, item]) =>
      `<tr><td>${esc(stage)}</td><td>${time(item.startedAt)}</td><td>${time(item.lastAt)}</td><td>${time(item.endedAt)}</td></tr>`).join('');
    const lifecycle = [
      ...(attempt.statuses || []).map(item => ({...item,label:'Status'})),
      ...(attempt.errors || []).map(item => ({...item,label:'Error'})),
      ...(attempt.alerts || []).map(item => ({...item,label:item.title || 'Alert'})),
      ...(attempt.reboots || []).map(item => ({...item,label:'Reboot'}))
    ].sort((a,b) => (a.lineNumber ?? Infinity) - (b.lineNumber ?? Infinity));
    const rows = lifecycle.map(item => `<tr><td>${raw(item)} ${esc(item.timestamp || 'Not recorded')}</td><td>${esc(item.label)}</td><td>${esc(item.message || item.code || '')}</td></tr>`).join('');
    const samples = (attempt.history || []).filter(item => item.valid && Number.isFinite(item.percent))
      .map(item => ({timestamp:item.timestamp,value:item.percent,series:item.stage || 'Unclassified',lineNumber:item.lineNumber}));
    const sensors = (attempt.sensors || []).flatMap(sensor => (sensor.history || []).filter(item => Number.isFinite(item.packet))
      .map(item => ({timestamp:item.timestamp,value:item.packet,series:`Sensor ${sensor.address || 'unknown'}`,lineNumber:item.lineNumber})));
    const content = `
      <p>Start: ${time(attempt.startedAt)} · End: ${time(attempt.endedAt)}</p>
      ${(attempt.metadata || []).map(record => metadata(record,attempt)).join('') || '<p class="muted">Firmware metadata not recorded for this attempt.</p>'}
      ${stages ? `<h4>Transfer stages</h4><div class="table-wrap"><table><thead><tr><th>Stage</th><th>Started</th><th>Last seen</th><th>Completed</th></tr></thead><tbody>${stages}</tbody></table></div>` : ''}
      ${chart('OTA transfer progress',samples,'Progress (%)',100)}
      ${chart('Sensor packet progression',sensors,'Packet number')}
      ${rows ? `<details><summary>Major events (${lifecycle.length})</summary><div class="table-wrap"><table><thead><tr><th>Time / raw</th><th>Event</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table></div></details>` : ''}`;
    return contentOnly ? content : `<details class="attempt-detail"><summary>OTA details, metadata and progress graph</summary>${content}</details>`;
  }
  function transferDetails(transfer, contentOnly = false, index = null) {
    const samples = (transfer.samples || []).map(item => ({timestamp:item.timestamp,value:item.sequence,series:'Requested sequence',lineNumber:item.lineNumber}));
    const content = `
      ${transfer.metadata ? `<p class="muted">Nearby metadata from the same file; confirm it belongs to this transfer.</p>${metadata(transfer.metadata,transfer)}` : '<p class="muted">No nearby firmware metadata recorded before this transfer.</p>'}
      ${samples.length && index !== null ? `<button type="button" class="raw-evidence" data-transfer-chart="${index}" aria-label="View requested firmware sequence graph" title="View requested firmware sequence graph"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 3v18h18M6 16l5-5 4 3 6-8"/></svg></button> Requested firmware sequence over time` : '<p class="muted">No requested firmware sequence samples recorded.</p>'}
      <p class="muted">Requests may repeat or exceed the final sequence; this graph does not establish receipt or completion. ${(transfer.sampleCount || 0) > samples.length ? `${samples.length} of ${transfer.sampleCount} requests retained for the graph.` : ''}</p>
      ${transfer.latestRequest ? `${raw(transfer.latestRequest,transfer)} Latest request: ${esc(transfer.latestRequest.timestamp)}` : ''}`;
    return contentOnly ? content : `<details><summary>Metadata and progress graph</summary>${content}</details>`;
  }
  function rebootRow(item) {
    const fields = item.fields || {};
    const version = prefix => fields[`${prefix}MajorFirmwareVersion`] !== undefined && fields[`${prefix}MinorFirmwareVersion`] !== undefined
      ? `${fields[`${prefix}MajorFirmwareVersion`]}.${fields[`${prefix}MinorFirmwareVersion`]}` : 'Not recorded';
    return `<tr><td>${raw(item)} ${esc(item.timestamp || 'Not recorded')}</td><td>${esc(item.role.toUpperCase())} · ${esc(item.file)}:${item.lineNumber}</td>
      <td>${esc(fields.address || 'Not recorded')}</td><td>${esc(version('masterDevice'))}</td><td>${esc(version('slaveDevice'))}</td>
      <td>${esc(fields.rebootCause || 'Not recorded')}</td></tr>`;
  }
  root.OtaDetails = {raw, metadata, chart, attemptDetails, transferDetails, rebootRow};
  if (typeof module !== 'undefined') module.exports = root.OtaDetails;
})(typeof globalThis !== 'undefined' ? globalThis : this);
