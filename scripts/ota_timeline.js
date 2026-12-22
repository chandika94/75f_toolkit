(function (root) {
  'use strict';

  const maxLine = 4 * 1024 * 1024;
  const interesting = /(?:^|[^a-z0-9])(?:fw|firmware|packet|pkt|metadata|meta_data|meta data|75f)(?=$|[^a-z0-9])|bootloader|hmac|(?:image|flash).*(?:valid|invalid|copy|load|launch|fail)|(?:validating|launching|loaded image)/i;
  const importantBoot = /bootloader|hmac|(?:image|flash).*(?:valid|invalid|copy|load|launch|fail|metadata|region)|(?:validating|launching|loaded image)|reset cause|^\s*(?:Ver|Len|Sig)\s*:/i;

  function isMilestone(raw) {
    const text = raw.replace(/^\s*\[[^\]]+\]\s*/, '');
    if (/firmware packet request(?:_|\s+new\s+size)/i.test(text)) return false;
    if (/\b(?:packet|pkt)\b/i.test(text) && !/\b(?:start|finish|complete|success|fail|error|abort)\w*\b/i.test(text)) return false;
    return /bootloader|hmac|metadata|meta_data|meta data|final sequence number|(?:image|flash).*(?:valid|invalid|copy|load|launch|fail)|(?:validating|launching|loaded image)|\b(?:fw|firmware|ota)\b.*\b(?:start|finish|complete|success|fail|error|abort)\w*\b|75f\s+.*\(v/i.test(text);
  }

  const lifecycleHint = /firmware|update|verosense|sensor|ota|type|version|packet|image|spi flash|reset cause|hmac/i;
  const cap = (list, item, limit) => { if (list.length < limit) list.push(item); };
  const evidenceOf = (timestamp, lineNumber, raw) => ({timestamp, lineNumber, raw});

  function createDeviceParser(options = {}) {
    const events = [], boots = [], transfers = [], deviceMetadata = [], reboots = [], sensorVersions = [], appBanners = [];
    let totalMatches = 0, filteredMatches = 0, boot = null, metadata = '', latestPacket = null, transfer = null, currentRecord = null, pendingMetadata = null;
    let sensorType = null, pendingSpiCheck = null;
    const newTransfer = (timestamp, lineNumber, raw, meta) => ({timestamp, lineNumber, raw, finalSequence:null, latestRequest:null, metadata:meta,
      deviceType:meta?.fields?.['Device Type'] ?? null, version:meta?.fields?.Version ?? null, length:meta?.fields?.Length ?? null,
      received:null, corrupt:[], corruptCount:0, resends:0, lastPacket:null, verified:null, verifyFailed:null, complete:null,
      relay:null, interruptedBy:null, supersededBy:null, skipped:null, samples:[], sampleCount:0, sampleStride:1});
    const addSample = (target, sample) => {
      target.sampleCount++;
      if (target.sampleCount % target.sampleStride === 0) target.samples.push(sample);
      if (target.samples.length > 2000) {
        target.samples = target.samples.filter((_, index) => index % 2 === 1);
        target.sampleStride *= 2;
      }
    };
    const transferDone = item => item && (item.complete || item.verified || item.verifyFailed || item.skipped || item.relay?.ended);
    function lifecycle(text, timestamp, lineNumber, line) {
      const already = text.match(/FW Version \(([^)]+)\) already on device/i);
      if (already) {
        const meta = pendingMetadata && lineNumber - pendingMetadata.lineNumber <= 256 ? pendingMetadata : null;
        if (transfer && !transferDone(transfer)) transfer.supersededBy = evidenceOf(timestamp, lineNumber, line);
        const skipped = newTransfer(timestamp, lineNumber, line, meta);
        skipped.version = skipped.version || already[1];
        skipped.skipped = evidenceOf(timestamp, lineNumber, line);
        cap(transfers, skipped, 10000);
        transfer = null; pendingMetadata = null;
        return;
      }
      const type = text.match(/^\s*(?:SensorType|ServerType)\s*:\s*(\d+)\s*$/i);
      if (type) { sensorType = {type:type[1], lineNumber}; return; }
      const reported = text.match(/^\s*FirmwareVersion\s*:\s*(\d+(?:\.\d+)+)\s*$/i);
      if (reported && sensorType && lineNumber - sensorType.lineNumber <= 8) {
        cap(sensorVersions, {deviceType:sensorType.type, version:reported[1], timestamp, lineNumber, raw:line}, 20000);
        sensorType = null;
        return;
      }
      if (boot) {
        const spi = text.match(/Validating SPI Flash Image\s+Addr\s*:\s*(0x[0-9a-f]+)/i);
        if (spi) { pendingSpiCheck = {address:spi[1], timestamp, lineNumber, raw:line, ok:null}; boot.spiChecks.push(pendingSpiCheck); }
        if (/System Flash Image INVALID/i.test(text)) boot.systemInvalid = evidenceOf(timestamp, lineNumber, line);
        if (/System Flash Image VALID/i.test(text)) boot.systemValid = true;
        const region = text.match(/^\s*(Primary|Fallback) SPI flash region\s*:\s*([AB])/i);
        if (region) boot[`${region[1].toLowerCase()}Region`] = region[2].toUpperCase();
        if (/Copy SPI Flash Image/i.test(text)) boot.copied = evidenceOf(timestamp, lineNumber, line);
        const loaded = text.match(/Loaded image from (primary|fallback) SPI flash/i);
        if (loaded) boot.loadedFrom = {slot:loaded[1].toLowerCase(), timestamp, lineNumber, raw:line};
        const cause = text.match(/^\s*Reset Cause\s*:\s*([A-Z][A-Z0-9_]+)/);
        if (cause && !boot.resetCause) boot.resetCause = cause[1];
      }
      if (!transfer) return;
      const received = text.match(/handleFirmwarePackage:\s*received:\s*(\d+)/i) || text.match(/FIRMWARE PACKET REQUEST_\d+\s+(\d+)\s*:/i);
      if (received) { const value = Number(received[1]); if (transfer.received === null || value > transfer.received) transfer.received = value; return; }
      const corrupt = text.match(/Packet\s+(\d+)\s+Corrupt/i);
      if (corrupt) { transfer.corruptCount++; cap(transfer.corrupt, {sequence:Number(corrupt[1]), timestamp, lineNumber, raw:line}, 200); return; }
      if (/Resending Firmware Packet Request/i.test(text)) { transfer.resends++; return; }
      if (/receivedLastPacket\s*:\s*1\b/i.test(text)) { transfer.lastPacket ||= evidenceOf(timestamp, lineNumber, line); return; }
      if (/Image verification passed/i.test(text)) { transfer.verified ||= evidenceOf(timestamp, lineNumber, line); return; }
      if (/(?:image )?verification (?:failed|failure|error)/i.test(text)) { transfer.verifyFailed ||= evidenceOf(timestamp, lineNumber, line); return; }
      if (/FIRMWARE UPDATE[^:]*:\s*Update Complete/i.test(text)) { transfer.complete ||= evidenceOf(timestamp, lineNumber, line); return; }
      if (/Switching to Sensor OTA|Selecting \w+ for OTA/i.test(text)) {
        transfer.relay ||= {started:evidenceOf(timestamp, lineNumber, line), latest:null, ended:null, samples:[], sampleCount:0, sampleStride:1};
        return;
      }
      if (transfer.relay && !transfer.relay.ended) {
        const relaySequence = text.match(/OTA sequence value\s*:\s*(\d+)/i);
        if (relaySequence) {
          const sample = {sequence:Number(relaySequence[1]), timestamp, lineNumber, raw:line};
          if (!transfer.relay.latest || sample.sequence !== transfer.relay.latest.sequence) addSample(transfer.relay, sample);
          transfer.relay.latest = sample;
          return;
        }
        if (/OTA Status\s*:\s*0\b/i.test(text) && transfer.relay.latest) transfer.relay.ended = evidenceOf(timestamp, lineNumber, line);
      }
    }
    function push(line, lineNumber) {
      const timestamp = line.match(/^\s*\[((?:\d{4}-\d\d-\d\d)[ T]\d\d:\d\d:\d\d(?:\.\d+)?)\]/)?.[1] ||
        line.match(/(?:\d{4}-\d\d-\d\d|\d\d-\d\d)\s+\d\d:\d\d:\d\d(?:\.\d+)?/)?.[0] || '';
      const text = line.replace(/^\s*\[[^\]]+\][ \t]?/, '');
      if (options.timelineOnly) {
        if (interesting.test(text) || (options.role === 'ccu' && root.OtaAndroidParser?.otaStreamIsEvidence(line))) {
          totalMatches++;
          const matches = (options.mode === 'all' || isMilestone(line)) &&
            (!options.search || `${options.role || ''} ${options.file || ''} ${line}`.toLowerCase().includes(options.search));
          if (matches) {
            if (filteredMatches >= (options.offset || 0) && events.length < (options.limit ?? 100)) events.push({timestamp,lineNumber,raw:line});
            filteredMatches++;
          }
        }
        return;
      }
      if (currentRecord) {
        const field = currentRecord.kind === 'reboot'
          ? text.match(/^\s+([A-Za-z][\w]*)\s*=\s*(.*?)\s*$/)
          : text.match(/^\s+(Device Type|Version|Length|Signature|CM Support for 96 bytes)\s*:\s*(.*?)\s*$/i);
        if (field && currentRecord.rawRecords.length < 64) {
          currentRecord.fields[field[1]] = field[2];
          currentRecord.rawRecords.push(line);
          currentRecord.rawLineNumbers.push(lineNumber);
        } else currentRecord = null;
      }
      if (/^\s*FIRMWARE METADATA:\s*$/i.test(text)) {
        if (deviceMetadata.length >= 10000) throw new Error('More than 10,000 firmware metadata records; split the log into smaller files.');
        currentRecord = {kind:'metadata', timestamp, lineNumber, fields:{}, rawRecords:[line], rawLineNumbers:[lineNumber]};
        deviceMetadata.push(currentRecord);
        pendingMetadata = currentRecord;
      } else if (/^\s*DEVICE REBOOT:\s*$/i.test(text)) {
        if (reboots.length >= 10000) throw new Error('More than 10,000 device reboot records; split the log into smaller files.');
        currentRecord = {kind:'reboot', timestamp, lineNumber, fields:{}, rawRecords:[line], rawLineNumbers:[lineNumber]};
        reboots.push(currentRecord);
      }
      const finalSequence = text.match(/\bFIRMWARE UPDATE:\s*Final Sequence Number\s*:\s*(\d+)/i);
      if (finalSequence) {
        if (transfers.length >= 10000) throw new Error('More than 10,000 firmware transfer records; split the log into smaller files.');
        const final = Number(finalSequence[1]);
        if (!Number.isSafeInteger(final)) throw new Error(`Invalid final sequence number at line ${lineNumber}.`);
        const nearbyMetadata = pendingMetadata && lineNumber - pendingMetadata.lineNumber <= 256 ? pendingMetadata : null;
        if (transfer && !transferDone(transfer)) transfer.supersededBy = evidenceOf(timestamp, lineNumber, line);
        transfer = newTransfer(timestamp, lineNumber, line, nearbyMetadata);
        transfer.finalSequence = final;
        transfers.push(transfer);
        pendingMetadata = null;
      }
      const request = text.match(/\bFIRMWARE PACKET REQUEST\s+NEW\s+SIZE\s+\d+\s*:\s*\[(\d+)\]/i) ||
        text.match(/\bRequesting Firmware Packet\s+(\d+)/i);
      if (transfer && request) {
        const sequence = Number(request[1]);
        if (Number.isSafeInteger(sequence)) {
          const sample = {sequence, timestamp, lineNumber, raw:line};
          transfer.latestRequest = sample;
          addSample(transfer, sample);
        }
      } else if (lifecycleHint.test(text)) lifecycle(text, timestamp, lineNumber, line);
      const packet = text.match(/\b(?:packet|pkt)\s*(?:number|no\.?|#|:|=)?\s*(\d+)\s*(?:of|\/)\s*(\d+)\b/i);
      if (packet) {
        const current = Number(packet[1]), total = Number(packet[2]);
        if (Number.isSafeInteger(current) && Number.isSafeInteger(total) && total > 0 && current >= 0 && current <= total) {
          latestPacket = {current, total, timestamp, lineNumber, raw:line};
        }
      }
      if (/75F\s+.*bootloader\s*\(v/i.test(text)) {
        if (transfer && !transferDone(transfer)) transfer.interruptedBy = evidenceOf(timestamp, lineNumber, line);
        transfer = null;
        pendingMetadata = null;
        if (boots.length >= 10000) throw new Error('More than 10,000 bootloader sessions; split the log into smaller files.');
        boot = {lineNumber, timestamp, raw:line, metadata:{}, validations:[], events:[], application:null, launch:false,
          spiChecks:[], systemInvalid:null, systemValid:false, copied:null, loadedFrom:null, resetCause:null};
        boots.push(boot);
        metadata = '';
        pendingSpiCheck = null;
      }
      if (boot) {
        const heading = text.match(/^\s*(BOOTLOADER|SYS FLASH IMAGE|SPI FLASH IMAGE [AB])\s+METADATA\s*$/i);
        if (heading) {
          metadata = heading[1].toUpperCase();
          boot.metadata[metadata] = {};
        } else if (metadata) {
          const field = text.match(/^\s*(Ver|Len|Sig)\s*:\s*(.*?)\s*$/i);
          if (field) boot.metadata[metadata][field[1].toLowerCase()] = field[2];
          else if (text.trim()) metadata = '';
        }
        if (/Launching Application Image/i.test(text)) boot.launch = true;
        const hmac = text.match(/^\s*(Calc|Stored)\s+HMAC\s*:\s*(0x[0-9a-f]+)\s*$/i);
        if (hmac && hmac[1].toLowerCase() === 'calc') {
          boot.validations.push({calculated:hmac[2], timestamp, lineNumber});
        } else if (hmac && boot.validations.length) {
          const validation = boot.validations.at(-1);
          if (!validation.stored) {
            validation.stored = hmac[2];
            validation.matches = validation.calculated.toLowerCase() === hmac[2].toLowerCase();
            validation.storedLineNumber = lineNumber;
            if (pendingSpiCheck && pendingSpiCheck.ok === null && validation.lineNumber > pendingSpiCheck.lineNumber) {
              pendingSpiCheck.ok = validation.matches;
              pendingSpiCheck = null;
            }
          }
        }
      }
      const app = text.match(/\b75F\s+([A-Za-z0-9_-]+)\s*\(v([\d]+(?:\.[\d]+)+)\)/i);
      if (app && !/bootloader/i.test(app[1])) {
        const banner = {name:app[1], version:app[2], timestamp, lineNumber, raw:line, boot:null};
        if (boot && boot.launch && !boot.application) { boot.application = banner; banner.boot = boot.lineNumber; }
        cap(appBanners, banner, 10000);
      }
      if (boot) {
        if (importantBoot.test(text)) {
          if (!boot.application) boot.lastEventLine = lineNumber;
          if (boot.events.length < 200) boot.events.push({timestamp, lineNumber, raw:line});
          else boot.omittedEvents = (boot.omittedEvents || 0) + 1;
        }
      }
      if (interesting.test(text) || (options.role === 'ccu' && root.OtaAndroidParser?.otaStreamIsEvidence(line))) {
        totalMatches++;
        if (options.onMatch) options.onMatch({timestamp,lineNumber,raw:line,key:isMilestone(line)});
      } else if (boot && /^\s*(?:Ver|Len|Sig)\s*:/.test(text) && metadata) {
        totalMatches++;
      }
    }
    return {push, finish:() => {
      for (const item of boots) {
        const last = item.application ? item.application.lineNumber + 12 : (item.lastEventLine || item.lineNumber) + 4;
        item.endLineNumber = Math.min(last, item.lineNumber + 600);
      }
      for (const item of transfers) {
        if (item.latestRequest && item.samples.at(-1)?.lineNumber !== item.latestRequest.lineNumber) item.samples.push(item.latestRequest);
      }
      for (const item of transfers) {
        if (item.relay?.latest && item.relay.samples.at(-1)?.lineNumber !== item.relay.latest.lineNumber) item.relay.samples.push(item.relay.latest);
      }
      return {events, boots, transfers, deviceMetadata, reboots, sensorVersions, appBanners, latestPacket, totalMatches, filteredMatches};
    }};
  }

  async function scanDeviceStream(stream, onProgress, options) {
    const parser = createDeviceParser(options), reader = stream.getReader();
    let decoder, prefix = new Uint8Array(0), pending = '', lineNumber = 0, bytesRead = 0, update = 0;
    // Byte offsets of every Nth line start, so a viewer can later seek into a plain file instead of rereading it.
    const checkpointEvery = options?.checkpointEvery || 5000, checkpoints = [{line:1, offset:0}];
    let newlines = 0, wide = false;
    const consume = line => {
      lineNumber++;
      if (line.length > maxLine) throw new Error(`Line ${lineNumber} exceeds 4 MB.`);
      line = line.replace(/\r$/, '');
      parser.push(line, lineNumber);
      if (options?.onLine) options.onLine(line,lineNumber);
    };
    try {
      while (true) {
        if (options?.signal?.aborted) throw new Error('Timeline scan cancelled.');
        const {value, done} = await reader.read();
        if (done) break;
        if (!wide) {
          for (let at = value.indexOf(10); at !== -1; at = value.indexOf(10, at + 1)) {
            if (++newlines % checkpointEvery === 0) checkpoints.push({line:newlines + 1, offset:bytesRead + at + 1});
          }
        }
        bytesRead += value.byteLength;
        let bytes = value;
        if (!decoder) {
          const combined = new Uint8Array(prefix.length + value.length);
          combined.set(prefix); combined.set(value, prefix.length); prefix = combined;
          if (prefix.length < 3) continue;
          decoder = new TextDecoder(prefix[0] === 255 && prefix[1] === 254 ? 'utf-16le' :
            prefix[0] === 254 && prefix[1] === 255 ? 'utf-16be' : 'utf-8');
          if (decoder.encoding !== 'utf-8') { wide = true; checkpoints.length = 1; }
          bytes = prefix; prefix = new Uint8Array(0);
        }
        pending += decoder.decode(bytes, {stream:true});
        let start = 0, end;
        while ((end = pending.indexOf('\n', start)) !== -1) {
          consume(pending.slice(start, end)); start = end + 1;
        }
        pending = pending.slice(start);
        if (pending.length > maxLine) throw new Error(`Line ${lineNumber + 1} exceeds 4 MB.`);
        if (options?.flush) await options.flush();
        if (onProgress && Date.now() - update > 100) {
          update = Date.now(); onProgress({bytesRead, lineNumber});
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      pending += decoder ? decoder.decode() : new TextDecoder().decode(prefix);
      if (pending) consume(pending);
      if (options?.flush) await options.flush();
      return {...parser.finish(), checkpoints:wide ? null : checkpoints};
    } catch (error) {
      await reader.cancel(error);
      throw error;
    } finally { reader.releaseLock(); }
  }

  function timestampKey(value) {
    const [whole, fraction = ''] = value.replace('T', ' ').split('.');
    return `${whole}.${fraction.padEnd(9, '0')}`;
  }

  // Reads lines [from, to] (1-based, inclusive) from a stream, skipping earlier lines on raw bytes.
  async function readLines(stream, from, to, firstLine = 1) {
    const reader = stream.getReader(), out = [];
    let line = firstLine, decoder = new TextDecoder('utf-8'), pending = '', collecting = from <= firstLine;
    try {
      while (line <= to) {
        const {value, done} = await reader.read();
        if (done) break;
        let bytes = value;
        if (!collecting) {
          let at = -1;
          for (let i = bytes.indexOf(10); i !== -1; i = bytes.indexOf(10, i + 1)) {
            if (++line === from) { at = i; break; }
          }
          if (at === -1) continue;
          collecting = true;
          bytes = bytes.subarray(at + 1);
        }
        pending += decoder.decode(bytes, {stream:true});
        let start = 0, end;
        while (line <= to && (end = pending.indexOf('\n', start)) !== -1) {
          out.push({n:line++, text:pending.slice(start, end).replace(/\r$/, '')});
          start = end + 1;
        }
        pending = pending.slice(start);
      }
      if (line <= to && collecting && (pending += decoder.decode())) out.push({n:line, text:pending.replace(/\r$/, '')});
    } finally {
      reader.cancel().catch(() => {});
    }
    return out;
  }

  const api = {createDeviceParser, scanDeviceStream, readLines, timestampKey, isMilestone};
  root.OtaTimeline = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
