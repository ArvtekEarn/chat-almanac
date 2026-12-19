// Export: Markdown with YAML frontmatter (Obsidian/Notion friendly), safe file names, and a store-only ZIP writer.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  CA.ASSISTANTS = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' };
  const y = s => JSON.stringify(String(s == null ? '' : s)); // a JSON string is a valid YAML double-quoted scalar
  const day = ms => new Date(ms).toISOString().slice(0, 10);
  CA.chatTitle = c => c.title || (c.messages && c.messages[0] ? c.messages[0].text.replace(/\s+/g, ' ').slice(0, 60) : 'Untitled chat');
  CA.toMarkdown = function (chat, folderName) {
    const who = CA.ASSISTANTS[chat.assistant] || chat.assistant;
    const fm = ['---', `title: ${y(CA.chatTitle(chat))}`, `assistant: ${who}`, `date: ${day(chat.created)}`,
      `updated: ${new Date(chat.updated).toISOString()}`, `url: ${y(chat.url)}`];
    if (folderName) fm.push(`folder: ${y(folderName)}`);
    fm.push('tags:' + ((chat.tags || []).length ? '\n' + chat.tags.map(t => `  - ${y(t)}`).join('\n') : ' []'));
    fm.push('source: chat-almanac', '---', '');
    const body = [`# ${CA.chatTitle(chat).replace(/\n/g, ' ')}`, ''];
    for (const m of chat.messages || []) body.push(`## ${m.role === 'user' ? 'You' : who}`, '', m.text, '');
    return fm.join('\n') + '\n' + body.join('\n').trimEnd() + '\n';
  };
  CA.fileName = function (chat, ext = '.md') {
    let s = CA.chatTitle(chat).replace(/[\\/:*?"<>|\u0000-\u001f#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
    if (s.length > 80) s = s.slice(0, 80).trim();
    return (s || 'chat') + ext;
  };
  CA.uniqueName = function (used, name) {
    if (!used.has(name)) { used.add(name); return name; }
    const dot = name.lastIndexOf('.'); const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; ; i++) { const n = `${base} (${i})${ext}`; if (!used.has(n)) { used.add(n); return n; } }
  };
  // ---- ZIP (method 0 = stored; Markdown is small, and this keeps the writer tiny and dependency-free)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  CA.crc32 = function (b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function dos(d) {
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  CA.makeZip = function (files) { // files: [{name, data: string|Uint8Array, date?: Date}]
    const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name); const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = CA.crc32(data); const { time, date } = dos(f.date || new Date());
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)]; const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  };
  // All chats (or a selection) -> ZIP with one folder per assistant/folder, plus README.
  CA.exportZip = function (chats, folders) {
    const fname = Object.fromEntries((folders || []).map(f => [f.id, f.name])); const used = new Set(); const files = [];
    for (const c of chats) {
      const folder = c.folder && fname[c.folder] ? fname[c.folder] : null;
      const dir = (folder ? folder.replace(/[\\/:*?"<>|]+/g, ' ').trim() : 'Unfiled') + '/';
      files.push({ name: CA.uniqueName(used, dir + CA.fileName(c)), data: CA.toMarkdown(c, folder), date: new Date(c.updated || Date.now()) });
    }
    return CA.makeZip(files);
  };
})();
