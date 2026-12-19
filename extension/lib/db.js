// IndexedDB storage (extension origin only: nothing leaves the browser). Stores: chats (by id), meta (by key).
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('chat-almanac', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('chats', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'key' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function tx(store, mode, fn) {
    const t = (await open()).transaction(store, mode);
    const done = new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    const out = await fn(t.objectStore(store)); await done; return out;
  }
  CA.db = {
    all: () => tx('chats', 'readonly', s => req(s.getAll())),
    get: id => tx('chats', 'readonly', s => req(s.get(id))),
    putMany: list => tx('chats', 'readwrite', s => Promise.all(list.map(c => req(s.put(c))))),
    put: c => CA.db.putMany([c]),
    delMany: ids => tx('chats', 'readwrite', s => Promise.all(ids.map(id => req(s.delete(id))))),
    clear: () => Promise.all([tx('chats', 'readwrite', s => req(s.clear())), tx('meta', 'readwrite', s => req(s.clear()))]),
    meta: async (key, dflt) => { const r = await tx('meta', 'readonly', s => req(s.get(key))); return r ? r.value : dflt; },
    setMeta: (key, value) => tx('meta', 'readwrite', s => req(s.put({ key, value }))),
  };
  CA.DEFAULT_SETTINGS = { capture: { claude: true, chatgpt: true, gemini: true } };
})();
