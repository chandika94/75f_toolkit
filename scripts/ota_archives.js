(function (root) {
  'use strict';
  const isLogName = name => /(?:\.(?:txt|log|hex|logcat|out)(?:\.\d+)?|(?:^|\/)logcat)$/i.test(name) &&
    !name.replace(/\\/g, '/').split('/').some(part => part.startsWith('.') || part === '__MACOSX');
  const crcTable = Array.from({length:256}, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value >>> 0;
  });

  function sevenZipWorker() {
    let zip, entries = [], index = 0, errors = [];
    const path = '/input/logs.7z';
    const report = error => postMessage({type:'error', message:error.message || String(error)});
    self.onmessage = async ({data}) => {
      try {
        if (data.type === 'open') {
          const output = [];
          zip = await SevenZipWasmFactory({wasmBinary:data.binary, noInitialRun:true, noExitRuntime:true,
            print:line => output.push(String(line)), printErr:line => errors.push(String(line))});
          zip.FS.mkdir('/input');
          zip.FS.mount(zip.WORKERFS, {files:[{name:'logs.7z', size:data.file.size,
            slice:(start,end) => data.file.slice(start,end)}]}, '/input');
          const status = zip.callMain(['l','-slt','-ba','-bd','-sccUTF-8','-p-',path]);
          if (status !== 0) throw new Error(`Cannot list 7z archive: ${errors.join(' ') || `exit ${status}`}`);
          const names = new Set();
          for (const block of output.join('\n').split(/\r?\n\r?\n+/)) {
            const record = {};
            for (const line of block.split(/\r?\n/)) {
              const separator = line.indexOf(' = ');
              if (separator > 0) record[line.slice(0, separator)] = line.slice(separator + 3);
            }
            const name = record.Path?.replace(/\\/g, '/');
            if (!name || record.Attributes?.includes('D') || name.endsWith('/') ||
              name.split('/').some(part => part.startsWith('.') || part === '__MACOSX') ||
              !/(?:\.(?:txt|log|hex|logcat|out)(?:\.\d+)?|(?:^|\/)logcat)$/i.test(name)) continue;
            if (record.Encrypted === '+') throw new Error(`Encrypted 7z entry: ${name}`);
            const size = Number(record.Size);
            if (!Number.isSafeInteger(size) || size < 0 || names.has(name)) throw new Error(`Invalid or duplicate 7z entry: ${name}`);
            names.add(name);
            entries.push({name,size});
          }
          if (!entries.length) throw new Error('7z archive contains no supported log files.');
          postMessage({type:'ready', count:entries.length});
          return;
        }
        if (data.type !== 'next') return;
        if (index >= entries.length) { postMessage({type:'done'}); return; }
        const entry = entries[index++];
        let timelineBatch = [], timelineBytes = 0, emittedBytes = 0;
        const emitBatch = () => {
          if (timelineBatch.length) {
            emittedBytes += timelineBytes;
            if (emittedBytes > 128 * 1024 * 1024) throw new Error('This 7z entry has too much matching evidence to index safely. Extract the archive and analyze its log files directly.');
            postMessage({type:'timelineBatch', name:entry.name, records:timelineBatch});
          }
          timelineBatch = [];
          timelineBytes = 0;
        };
        const device = OtaTimeline.createDeviceParser({...data.timelineOptions, role:data.role, file:`${data.archiveName} / ${entry.name}`,
          onMatch:data.indexTimeline ? event => {
            timelineBatch.push(event); timelineBytes += event.raw.length * 2;
            if (timelineBatch.length >= 512 || timelineBytes >= 1024 * 1024) emitBatch();
          } : undefined});
        const android = data.role === 'ccu' && !data.timelineOptions?.timelineOnly ? OtaAndroidParser.createOtaLogParser() : null;
        const output = zip.FS.getStream(1), original = output.stream_ops;
        let decoder, prefix = new Uint8Array(0), pending = '', lineNumber = 0, bytes = 0, lastProgress = 0;
        const line = text => {
          if (text.length > 4 * 1024 * 1024) throw new Error(`Line ${lineNumber + 1} exceeds 4 MB.`);
          text = text.replace(/\r$/, '');
          device.push(text, ++lineNumber);
          if (android && OtaAndroidParser.otaStreamIsEvidence(text)) android.push(text, lineNumber);
        };
        const consume = chunk => {
          bytes += chunk.length;
          if (bytes > entry.size) throw new Error(`7z entry size exceeds its listing: ${entry.name}`);
          if (Date.now() - lastProgress >= 250) {
            lastProgress = Date.now();
            postMessage({type:'progress', name:entry.name, size:entry.size, bytesRead:bytes});
          }
          if (!decoder) {
            const combined = new Uint8Array(prefix.length + chunk.length);
            combined.set(prefix); combined.set(chunk, prefix.length); prefix = combined;
            if (prefix.length < 3) return;
            decoder = new TextDecoder(prefix[0] === 255 && prefix[1] === 254 ? 'utf-16le' :
              prefix[0] === 254 && prefix[1] === 255 ? 'utf-16be' : 'utf-8');
            chunk = prefix; prefix = new Uint8Array(0);
          }
          pending += decoder.decode(chunk, {stream:true});
          let start = 0, end;
          while ((end = pending.indexOf('\n', start)) !== -1) { line(pending.slice(start,end)); start = end + 1; }
          pending = pending.slice(start);
          if (pending.length > 4 * 1024 * 1024) throw new Error(`Line ${lineNumber + 1} exceeds 4 MB.`);
        };
        output.stream_ops = {...original, write(stream, buffer, offset, length) {
          consume(buffer.subarray(offset, offset + length)); return length;
        }};
        errors = [];
        let status;
        try { status = zip.callMain(['x','-so','-bd','-sccUTF-8','-p-','-spd',path,'--',entry.name]); }
        finally { output.stream_ops = original; }
        if (status !== 0) throw new Error(`Cannot extract ${entry.name}: ${errors.join(' ') || `exit ${status}`}`);
        if (bytes !== entry.size) throw new Error(`7z entry size mismatch: ${entry.name}`);
        pending += decoder ? decoder.decode() : new TextDecoder().decode(prefix);
        if (pending) line(pending);
        emitBatch();
        postMessage({type:'entry', name:entry.name, size:entry.size,
          scanned:device.finish(), parsed:android ? android.finish() : null});
      } catch (error) { report(error); }
    };
  }

  async function* sevenZipEntries(file, role, onProgress, timelineOptions, onTimelineBatch) {
    if (typeof Worker !== 'function' || typeof SevenZipWasm !== 'function') {
      throw new Error('7z extraction requires a browser with Web Worker support.');
    }
    const encoded = document.getElementById('sevenzip-wasm-base64')?.textContent?.trim();
    if (!encoded) throw new Error('The embedded 7z decoder is missing.');
    const binaryText = atob(encoded), binary = new Uint8Array(binaryText.length);
    for (let i = 0; i < binary.length; i++) binary[i] = binaryText.charCodeAt(i);
    const source = `var _scriptName; const SevenZipWasmFactory = ${SevenZipWasm.toString()};\n` +
      document.getElementById('ota-android-runtime').textContent + '\n' +
      document.getElementById('ota-timeline-runtime').textContent + `\n(${sevenZipWorker.toString()})();`;
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    let worker, abort;
    try {
      worker = new Worker(url);
      const receive = message => new Promise((resolve,reject) => {
        abort = () => { worker.terminate(); reject(new Error('Timeline scan cancelled.')); };
        if (timelineOptions?.signal?.aborted) { abort(); return; }
        timelineOptions?.signal?.addEventListener('abort', abort, {once:true});
        worker.onmessage = event => {
          if (event.data.type === 'progress') { if (onProgress) onProgress(event.data); return; }
          if (event.data.type === 'timelineBatch') {
            try { if (onTimelineBatch) onTimelineBatch(`${file.name} / ${event.data.name}`,event.data.records); }
            catch (error) {
              timelineOptions?.signal?.removeEventListener('abort', abort);
              reject(error);
            }
            return;
          }
          timelineOptions?.signal?.removeEventListener('abort', abort);
          if (event.data.type === 'error') reject(new Error(event.data.message));
          else resolve(event.data);
        };
        worker.onerror = event => {
          timelineOptions?.signal?.removeEventListener('abort', abort);
          reject(new Error(`7z worker failed: ${event.message}`));
        };
        worker.postMessage(message);
      });
      await receive({type:'open', file, binary:binary.buffer});
      while (true) {
        const {signal, ...workerOptions} = timelineOptions || {};
        const result = await receive({type:'next', role, timelineOptions:timelineOptions ? workerOptions : undefined, archiveName:file.name, indexTimeline:!!onTimelineBatch});
        if (result.type === 'done') break;
        yield {...result, name:`${file.name} / ${result.name}`};
      }
    } finally {
      if (abort) timelineOptions?.signal?.removeEventListener('abort', abort);
      if (worker) worker.terminate();
      URL.revokeObjectURL(url);
    }
  }

  async function* sources(file, role, onProgress, timelineOptions, onTimelineBatch) {
    const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const zip = header[0] === 0x50 && header[1] === 0x4b &&
      ((header[2] === 3 && header[3] === 4) || (header[2] === 5 && header[3] === 6));
    const seven = [0x37,0x7a,0xbc,0xaf,0x27,0x1c].every((v,i) => header[i] === v);
    if (seven) { yield* sevenZipEntries(file, role, onProgress, timelineOptions, onTimelineBatch); return; }
    if (zip) {
      const entries = (await OtaZipReader.unzipBuffer(file)).filter(entry => isLogName(entry.name));
      if (!entries.length) throw new Error('ZIP archive contains no supported log files.');
      if (new Set(entries.map(entry => entry.name)).size !== entries.length) throw new Error('ZIP archive contains duplicate log names.');
      for (const entry of entries) {
        const name = `${file.name} / ${entry.name}`;
        yield {name, size:entry.uncompressedSize, stream() {
          let total = 0, crc = 0xffffffff;
          return entry.openStream().pipeThrough(new TransformStream({
            transform(chunk, controller) {
              total += chunk.byteLength;
              if (total > entry.uncompressedSize) throw new Error(`ZIP entry exceeds its declared size: ${name}`);
              for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
              controller.enqueue(chunk);
            },
            flush() {
              if (total !== entry.uncompressedSize) throw new Error(`ZIP entry size mismatch: ${name}`);
              if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw new Error(`ZIP entry CRC mismatch: ${name}`);
            }
          }));
        }};
      }
      return;
    }
    if (/\.(zip|7z)$/i.test(file.name)) throw new Error(`Invalid archive signature: ${file.name}`);
    if (/\.(gz|rar|tar|bz2|xz)$/i.test(file.name) || (header[0] === 0x1f && header[1] === 0x8b)) {
      throw new Error(`Unsupported archive format: ${file.name}. Use ZIP or 7z.`);
    }
    yield file;
  }
  root.OtaArchives = {sources, isLogName, sevenZipWorker};
  if (typeof module !== 'undefined') module.exports = root.OtaArchives;
})(typeof globalThis !== 'undefined' ? globalThis : this);
