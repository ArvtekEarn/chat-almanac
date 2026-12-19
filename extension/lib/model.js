// Pure data rules: merging captures, folders, tags, backups and imports of the official data exports.
// No storage here (db.js does IndexedDB), so all of it runs in node tests.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  CA.chatKey = (assistant, convId) => `${assistant}:${convId}`;
  CA.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // Merging the messages of a new capture into the stored ones, so a chat only grows.
  // ChatGPT virtualizes long chats (only the turns on screen are in the page), so a capture can be any window of the
  // chat: the top, the bottom, the middle. The two lists are aligned: by the turn key the page gives (key, e.g.
  // ChatGPT's data-turn-key + role) when both sides have one, else by role + text. Matching messages keep the longer text,
  // except the stored last message, which takes the new capture's text (a reply that was still streaming).
  // No overlap at all (or an edit that changed the conversation): the longer of the two wins, as before.
  const textLen = ms => ms.reduce((n, m) => n + (m.text || '').length, 0);
  function same(a, b, loose) {
    if (a.role !== b.role) return 0;
    if (a.key && b.key) return a.key === b.key ? 2 : 0;
    if (a.text === b.text) return 2;
    const x = a.text || '', y = b.text || '';
    if (x.length >= 20 && y.length >= 20 && (x.startsWith(y) || y.startsWith(x))) return 1; // streaming / cut off
    return loose ? 1 : 0;
  }
  // Best offset d (cap[i] sits at old[i + d]) where every overlapping pair matches and at least one matches strictly.
  function align(old, cap) {
    let best = null;
    for (let d = -(cap.length - 1); d <= old.length - 1; d++) {
      let n = 0, strict = 0, ok = true;
      for (let i = Math.max(0, -d); i < cap.length && i + d < old.length; i++) {
        const r = same(old[i + d], cap[i], i + d === old.length - 1);
        if (!r) { ok = false; break; }
        n++; if (r === 2) strict++;
      }
      if (ok && n && (strict || old.length === 1) && (!best || n > best.n || (n === best.n && strict > best.strict))) best = { d, n, strict };
    }
    return best;
  }
  CA.mergeMessages = function (old, cap) {
    old = old || []; cap = cap || [];
    if (!old.length) return cap; if (!cap.length) return old;
    const a = align(old, cap);
    if (!a) return cap.length > old.length || (cap.length === old.length && textLen(cap) >= textLen(old)) ? cap : old;
    const { d } = a; const out = [];
    for (let i = 0; i < -d; i++) out.push(cap[i]);                        // earlier turns the page just showed
    for (let j = 0; j < old.length; j++) {
      const i = j - d, o = old[j];
      if (i < 0 || i >= cap.length) { out.push(o); continue; }
      const c = cap[i];
      const keep = j === old.length - 1 || (c.text || '').length >= (o.text || '').length ? c : o;
      out.push(keep.key || !(c.key || o.key) ? keep : { ...keep, key: c.key || o.key });
    }
    for (let i = old.length - d; i < cap.length; i++) out.push(cap[i]);  // later turns
    return out;
  };

  // A capture from a page -> the stored record. Never loses text: see mergeMessages.
  CA.mergeCapture = function (old, cap, now) {
    const id = CA.chatKey(cap.assistant, cap.convId);
    if (!old) return { id, assistant: cap.assistant, convId: cap.convId, url: cap.url, title: cap.title || '',
      messages: cap.messages, created: now, updated: now, folder: null, tags: [], source: 'page' };
    const rec = { ...old, url: cap.url || old.url };
    if (cap.title) rec.title = cap.title;
    rec.messages = CA.mergeMessages(old.messages, cap.messages);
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
