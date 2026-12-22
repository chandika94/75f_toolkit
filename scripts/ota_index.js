(function (root) {
  'use strict';
  async function create() {
    if (!root.indexedDB) throw new Error('Local timeline indexing requires IndexedDB. Enable browser site storage and retry.');
    const name = `75f-ota-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await new Promise((resolve,reject) => {
      const request = root.indexedDB.open(name,1);
      request.onupgradeneeded = () => request.result.createObjectStore('chunks');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const chunks = [];
    let batch = [], batchBytes = 0, queuedBytes = 0, pending = Promise.resolve();
    const write = (role,file,records) => {
      if (!records.length) return;
      const bytes = records.reduce((sum,record) => sum + record.raw.length * 2,0);
      if (queuedBytes + bytes > 128 * 1024 * 1024) {
        throw new Error('Timeline indexing could not keep up with archive extraction. Extract the archive and analyze its log files directly.');
      }
      queuedBytes += bytes;
      const id = chunks.length;
      chunks.push({id,role,file,count:records.length,keyCount:records.reduce((n,r) => n + (r.key ? 1 : 0),0)});
      pending = pending.then(() => new Promise((resolve,reject) => {
        const tx = db.transaction('chunks','readwrite');
        tx.objectStore('chunks').put(records,id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Timeline storage transaction aborted.'));
      })).finally(() => { queuedBytes -= bytes; });
      pending.catch(() => {});
    };
    const flush = async (role,file) => {
      if (batch.length) { write(role,file,batch); batch = []; batchBytes = 0; }
      await pending;
    };
    const read = id => new Promise((resolve,reject) => {
      const request = db.transaction('chunks','readonly').objectStore('chunks').get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return {
      push(role,file,event) {
        batch.push(event);
        batchBytes += event.raw.length * 2;
        if (batch.length >= 512 || batchBytes >= 1024 * 1024) { write(role,file,batch); batch = []; batchBytes = 0; }
      },
      write,
      flush,
      async query(mode,search,offset,limit,cancelled = () => false) {
        await pending;
        const rows = [];
        let total = 0;
        for (const chunk of chunks) {
          if (cancelled()) return {rows:[],total:0};
          const count = mode === 'all' ? chunk.count : chunk.keyCount;
          if (!search && (total + count <= offset || rows.length >= limit)) { total += count; continue; }
          const records = await read(chunk.id);
          if (!records) throw new Error('A timeline index chunk is missing.');
          for (const event of records) {
            if (mode !== 'all' && !event.key) continue;
            if (search && !`${chunk.role} ${chunk.file} ${event.raw}`.toLowerCase().includes(search)) continue;
            if (total >= offset && rows.length < limit) rows.push({...event,role:chunk.role,file:chunk.file});
            total++;
          }
        }
        return {rows,total};
      },
      async close() {
        try { await pending; } finally {
          db.close();
          await new Promise((resolve,reject) => {
            const request = root.indexedDB.deleteDatabase(name);
            request.onsuccess = resolve;
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error('Timeline index cleanup was blocked.'));
          });
        }
      }
    };
  }
  root.OtaIndex = {create};
})(typeof globalThis !== 'undefined' ? globalThis : this);
