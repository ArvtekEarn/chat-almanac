// Pure data rules: merging captures, folders, tags, backups and imports of the official data exports.
// No storage here (db.js does IndexedDB), so all of it runs in node tests.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  CA.chatKey = (assistant, convId) => `${assistant}:${convId}`;
  CA.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // A capture from a page -> the stored record. Never loses text: a shorter capture (long chat partly loaded,
  // or the page still rendering) keeps the longer stored messages.
  CA.mergeCapture = function (old, cap, now) {
    const id = CA.chatKey(cap.assistant, cap.convId);
    if (!old) return { id, assistant: cap.assistant, convId: cap.convId, url: cap.url, title: cap.title || '',
      messages: cap.messages, created: now, updated: now, folder: null, tags: [], source: 'page' };
    const rec = { ...old, url: cap.url || old.url };
    if (cap.title) rec.title = cap.title;
    const longer = cap.messages.length > old.messages.length ||
      (cap.messages.length === old.messages.length && cap.messages.map(m => m.text).join('').length >= old.messages.map(m => m.text).join('').length);
    if (longer) rec.messages = cap.messages;
    const changed = rec.title !== old.title || JSON.stringify(rec.messages) !== JSON.stringify(old.messages);
    if (changed) rec.updated = now;
    return changed || rec.url !== old.url ? rec : null; // null = nothing to write
  };

  CA.normTags = list => [...new Set((list || []).map(t => String(t).trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase()).filter(Boolean))].slice(0, 30);
  CA.parseTagInput = s => CA.normTags(String(s || '').split(/[,\s]+/));

  CA.addFolder = (folders, name) => { name = String(name || '').trim(); if (!name) return folders; return [...folders, { id: CA.uid(), name }]; };
  CA.renameFolder = (folders, id, name) => folders.map(f => (f.id === id && String(name).trim() ? { ...f, name: String(name).trim() } : f));
  CA.deleteFolder = (folders, chats, id) => ({ folders: folders.filter(f => f.id !== id),
    changed: chats.filter(c => c.folder === id).map(c => ({ ...c, folder: null })) });

  CA.filterChats = function (chats, { assistant, folder, tag } = {}) {
    return chats.filter(c => (!assistant || c.assistant === assistant) &&
      (!folder || (folder === '__none' ? !c.folder : c.folder === folder)) && (!tag || (c.tags || []).includes(tag)));
  };
  CA.allTags = chats => [...new Set(chats.flatMap(c => c.tags || []))].sort();

  CA.backupPayload = (chats, folders) => ({ app: 'chat-almanac', version: 1, exported: new Date().toISOString(), folders, chats });

  // ---- Imports: our backup, ChatGPT's official export (conversations.json), Claude's official export (conversations.json)
  function fromChatGPT(conv) {
    const map = conv.mapping || {}; const msgs = []; let node = conv.current_node; const seen = new Set();
    if (!node || !map[node]) node = Object.keys(map).find(k => !(map[k].children || []).length);
    while (node && map[node] && !seen.has(node)) { seen.add(node); const m = map[node].message; if (m) msgs.push(m); node = map[node].parent; }
    msgs.reverse();
    const messages = [];
    for (const m of msgs) {
      const role = m.author && m.author.role; if (role !== 'user' && role !== 'assistant') continue;
      if (m.metadata && m.metadata.is_visually_hidden_from_conversation) continue;
      const c = m.content || {}; if (c.content_type && !/^(text|multimodal_text)$/.test(c.content_type)) continue;
      const text = (c.parts || []).filter(p => typeof p === 'string').join('\n').trim(); if (!text) continue;
      const prev = messages[messages.length - 1];
      if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
    }
    const convId = conv.conversation_id || conv.id; if (!convId || !messages.length) return null;
    const created = conv.create_time ? conv.create_time * 1000 : Date.now();
    return { id: CA.chatKey('chatgpt', convId), assistant: 'chatgpt', convId, url: `https://chatgpt.com/c/${convId}`,
      title: conv.title || '', messages, created, updated: conv.update_time ? conv.update_time * 1000 : created, folder: null, tags: [], source: 'export' };
  }
  function fromClaude(conv) {
    const messages = [];
    for (const m of conv.chat_messages || []) {
      const role = m.sender === 'human' ? 'user' : m.sender === 'assistant' ? 'assistant' : null; if (!role) continue;
      let text = (m.text || '').trim();
      if (!text && Array.isArray(m.content)) text = m.content.filter(p => p.type === 'text').map(p => p.text).join('\n\n').trim();
      if (!text) continue;
      const prev = messages[messages.length - 1];
      if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
    }
    if (!conv.uuid || !messages.length) return null;
    const created = Date.parse(conv.created_at) || Date.now();
    return { id: CA.chatKey('claude', conv.uuid), assistant: 'claude', convId: conv.uuid, url: `https://claude.ai/chat/${conv.uuid}`,
      title: conv.name || '', messages, created, updated: Date.parse(conv.updated_at) || created, folder: null, tags: [], source: 'export' };
  }
  const validChat = c => c && typeof c.id === 'string' && CA.ASSISTANTS_KEYS.includes(c.assistant) && Array.isArray(c.messages);
  CA.ASSISTANTS_KEYS = ['claude', 'chatgpt', 'gemini'];
  // -> {kind, chats, folders}; throws on anything else.
  CA.parseImport = function (text) {
    let d; try { d = JSON.parse(text); } catch { throw new Error('Not a JSON file.'); }
    if (d && d.app === 'chat-almanac' && Array.isArray(d.chats)) {
      const chats = d.chats.filter(validChat).map(c => ({ folder: null, tags: [], ...c, tags: CA.normTags(c.tags) }));
      const folders = (d.folders || []).filter(f => f && f.id && f.name);
      return { kind: 'backup', chats, folders };
    }
    if (Array.isArray(d) && d.length && d[0] && d[0].mapping) return { kind: 'chatgpt-export', chats: d.map(fromChatGPT).filter(Boolean), folders: [] };
    if (Array.isArray(d) && d.length && d[0] && Array.isArray(d[0].chat_messages)) return { kind: 'claude-export', chats: d.map(fromClaude).filter(Boolean), folders: [] };
    throw new Error('Unknown file: expected a Chat Almanac backup, or conversations.json from a ChatGPT or Claude data export.');
  };
  // Merge imported chats into what is stored: the longer conversation wins, folders and tags are kept and combined.
  CA.mergeImport = function (existing, imp, folders) {
    const byId = new Map(existing.map(c => [c.id, c])); const outFolders = [...folders];
    const fmap = {};
    for (const f of imp.folders || []) {
      const same = outFolders.find(x => x.id === f.id || x.name === f.name);
      if (same) fmap[f.id] = same.id; else { outFolders.push({ id: f.id, name: f.name }); fmap[f.id] = f.id; }
    }
    const changed = []; let added = 0, updated = 0;
    for (const c of imp.chats) {
      const inc = { ...c, folder: c.folder ? fmap[c.folder] || null : null };
      const old = byId.get(c.id);
      if (!old) { changed.push(inc); added++; continue; }
      const rec = { ...old, tags: CA.normTags([...(old.tags || []), ...(inc.tags || [])]), folder: old.folder || inc.folder,
        title: old.title || inc.title, created: Math.min(old.created || Infinity, inc.created || Infinity) };
      if (inc.messages.length > old.messages.length) rec.messages = inc.messages;
      if (JSON.stringify(rec) !== JSON.stringify(old)) { changed.push(rec); updated++; }
    }
    return { changed, folders: outFolders, added, updated };
  };
})();
