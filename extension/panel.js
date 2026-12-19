// Side panel / tab page: search, filters, folders, tags, preview, export, backup, import.
const api = globalThis.browser || chrome;
const $ = id => document.getElementById(id);
const S = { chats: new Map(), folders: [], settings: CA.DEFAULT_SETTINGS, index: new CA.Index(), q: '', assistant: '', folder: '', tag: '', sel: new Set(), open: null };
if (new URLSearchParams(location.search).has('tab')) document.body.classList.add('tab');

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
const fmtDate = ms => { const d = new Date(ms), now = new Date(); return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }); };
const folderName = id => (S.folders.find(f => f.id === id) || {}).name;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500); }
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type })); const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function ask(msg, value = '') {
  return new Promise(res => {
    const d = $('dlg'); $('dlgMsg').textContent = msg; $('dlgIn').value = value; d.returnValue = '';
    d.onclose = () => res(d.returnValue === 'ok' ? $('dlgIn').value.trim() : null); d.showModal(); $('dlgIn').select();
  });
}
function highlight(text, q) {
  const toks = CA.tokenize(q).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); if (!toks.length) return [text];
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${toks.join('|')})`, 'giu'); const out = []; let last = 0, m;
  while ((m = re.exec(text))) { const s = m.index + m[1].length; out.push(text.slice(last, s), h('mark', {}, m[2])); last = s + m[2].length; }
  out.push(text.slice(last)); return out;
}

async function save(list) { await CA.db.putMany(list); for (const c of list) { S.chats.set(c.id, c); S.index.add(c); } render(); }
async function saveFolders(f) { S.folders = f; await CA.db.setMeta('folders', f); render(); }

function visible() {
  const hits = S.index.search(S.q);
  let list = hits ? hits.map(r => S.chats.get(r.id)).filter(Boolean) : [...S.chats.values()].sort((a, b) => b.updated - a.updated);
  return CA.filterChats(list, { assistant: S.assistant, folder: S.folder, tag: S.tag });
}

function renderFolders() {
  const all = [...S.chats.values()]; const box = $('folders'); box.textContent = '';
  const chip = (id, label, n, extra = {}) => {
    const c = h('span', { class: 'chip' + (S.folder === id ? ' on' : ''), title: extra.title, onclick: () => { S.folder = S.folder === id && id ? '' : id; render(); } }, label, n != null ? h('small', {}, n) : null);
    if (extra.drop) {
      c.addEventListener('dragover', e => { e.preventDefault(); c.classList.add('drop'); });
      c.addEventListener('dragleave', () => c.classList.remove('drop'));
      c.addEventListener('drop', e => { e.preventDefault(); c.classList.remove('drop'); const ids = e.dataTransfer.getData('text/x-ids').split(',').filter(Boolean); moveTo(ids, id === '__none' ? null : id); });
    }
    if (extra.menu) c.addEventListener('dblclick', extra.menu);
    return c;
  };
  box.append(chip('', 'All', all.length), chip('__none', 'Unfiled', all.filter(c => !c.folder).length, { drop: true }));
  for (const f of S.folders) box.append(chip(f.id, '📁 ' + f.name, all.filter(c => c.folder === f.id).length,
    { drop: true, title: 'Drop chats here. Double-click to rename or delete.', menu: () => folderMenu(f) }));
  box.append(h('span', { class: 'chip add', onclick: async () => { const n = await ask('New folder name'); if (n) saveFolders(CA.addFolder(S.folders, n)); } }, '+ folder'));
  for (const sel of [$('bulkFolder')]) {
    sel.textContent = ''; sel.append(h('option', { value: '' }, 'Move to…'), h('option', { value: '__none' }, 'Unfiled'), ...S.folders.map(f => h('option', { value: f.id }, f.name)));
  }
}
async function folderMenu(f) {
  const n = await ask(`Rename folder "${f.name}" (empty the name to delete the folder; its chats become Unfiled)`, f.name);
  if (n === null) return;
  if (n) return saveFolders(CA.renameFolder(S.folders, f.id, n));
  const d = CA.deleteFolder(S.folders, [...S.chats.values()], f.id); if (S.folder === f.id) S.folder = '';
  await CA.db.putMany(d.changed); d.changed.forEach(c => S.chats.set(c.id, c)); saveFolders(d.folders);
}
async function moveTo(ids, folder) { await save(ids.map(id => ({ ...S.chats.get(id), folder }))); toast(`${ids.length} chat${ids.length > 1 ? 's' : ''} → ${folder ? folderName(folder) : 'Unfiled'}`); }

function item(c) {
  const open = S.open === c.id; const who = CA.ASSISTANTS[c.assistant];
  const snip = (S.q && CA.snippet(c, S.q)) || ((c.messages.find(m => m.role === 'user') || c.messages[0] || {}).text || '').slice(0, 200);
  const li = h('li', { class: 'item' + (open ? ' open' : ''), draggable: 'true', 'data-id': c.id },
    h('input', { type: 'checkbox', class: 'sel', checked: S.sel.has(c.id), onclick: e => { e.stopPropagation(); e.target.checked ? S.sel.add(c.id) : S.sel.delete(c.id); renderBulk(); } }),
    h('div', { class: 'main' },
      h('div', { class: 'row1' }, h('span', { class: 'badge b-' + c.assistant }, who), h('span', { class: 'title', title: CA.chatTitle(c) }, ...highlight(CA.chatTitle(c), S.q)), h('span', { class: 'date' }, fmtDate(c.updated))),
      h('div', { class: 'snip' }, ...highlight(snip, S.q)),
      (c.folder || (c.tags || []).length) ? h('div', { class: 'meta' }, c.folder ? '📁 ' + (folderName(c.folder) || '?') + '  ' : '', ...(c.tags || []).map(t => h('span', { class: 'tag' }, '#' + t))) : null,
      open ? detail(c) : null));
  li.addEventListener('click', e => { if (e.target.closest('.detail')) return; S.open = open ? null : c.id; render(); });
  li.addEventListener('dragstart', e => { const ids = S.sel.has(c.id) ? [...S.sel] : [c.id]; e.dataTransfer.setData('text/x-ids', ids.join(',')); e.dataTransfer.effectAllowed = 'move'; });
  return li;
}
function detail(c) {
  const who = CA.ASSISTANTS[c.assistant];
  const folderSel = h('select', { onchange: e => moveTo([c.id], e.target.value || null) }, h('option', { value: '' }, 'Unfiled'), ...S.folders.map(f => h('option', { value: f.id, selected: c.folder === f.id }, f.name)));
  const tagIn = h('input', { type: 'text', value: (c.tags || []).join(', '), placeholder: 'tags, comma separated', size: 18,
    onchange: e => save([{ ...c, tags: CA.parseTagInput(e.target.value) }]) });
  return h('div', { class: 'detail' },
    h('div', { class: 'tools' },
      h('a', { href: c.url, target: '_blank', rel: 'noopener' }, `Open in ${who} ↗`), folderSel, tagIn,
      h('button', { onclick: () => download(CA.fileName(c), CA.toMarkdown(c, folderName(c.folder)), 'text/markdown') }, 'Export .md'),
      h('button', { class: 'danger', onclick: async e => { if (e.target.dataset.sure) { await del([c.id]); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sure?'; } } }, 'Delete')),
    ...c.messages.map(m => h('div', { class: 'msg ' + m.role }, h('b', {}, m.role === 'user' ? 'You' : who), m.text)));
}
async function del(ids) { await CA.db.delMany(ids); for (const id of ids) { S.chats.delete(id); S.index.remove(id); S.sel.delete(id); } render(); toast(`Deleted ${ids.length}`); }

function renderBulk() {
  const n = [...S.sel].filter(id => S.chats.has(id)).length; $('bulk').hidden = !n; $('selCount').textContent = `${n} selected`;
}
function render() {
  renderFolders();
  const tags = CA.allTags([...S.chats.values()]); const ft = $('fTag'); ft.textContent = '';
  ft.append(h('option', { value: '' }, 'All tags'), ...tags.map(t => h('option', { value: t, selected: S.tag === t }, '#' + t)));
  if (S.tag && !tags.includes(S.tag)) S.tag = '';
  const list = visible(); const ul = $('list'); ul.textContent = '';
  const shown = list.slice(0, 300); ul.append(...shown.map(item));
  $('count').textContent = `${list.length} of ${S.chats.size} chats` + (list.length > shown.length ? ` (first ${shown.length} shown)` : '');
  const empty = $('empty'); empty.hidden = list.length > 0; empty.textContent = '';
  if (!S.chats.size) empty.append(h('p', {}, h('b', {}, 'No chats yet.')), h('p', {}, 'Open a conversation on chatgpt.com, claude.ai or gemini.google.com: it appears here and becomes searchable.'),
    h('p', {}, 'Have history already? Import… the conversations.json from your ChatGPT or Claude data export.'), h('p', { class: 'small' }, '🔒 Stored only in this browser. No account, no server, no analytics.'));
  else empty.append(h('p', {}, 'Nothing matches.'));
  $('selAll').checked = shown.length > 0 && shown.every(c => S.sel.has(c.id));
  renderBulk();
}

async function load() {
  const [chats, folders, settings] = await Promise.all([CA.db.all(), CA.db.meta('folders', []), CA.db.meta('settings', CA.DEFAULT_SETTINGS)]);
  S.chats = new Map(chats.map(c => [c.id, c])); S.folders = folders; S.settings = settings; S.index = new CA.Index(); chats.forEach(c => S.index.add(c));
  document.querySelectorAll('[data-cap]').forEach(b => (b.checked = settings.capture[b.dataset.cap] !== false));
  render(); showFailure();
}
// "Couldn't read this chat — report": the last chat page the parsers couldn't read (set by the background).
async function showFailure() {
  const f = await CA.db.meta('lastFailure', null); $('fail').hidden = !f; if (!f) return;
  $('failMsg').textContent = `Couldn't read your ${f.name} chat.`;
  $('failText').textContent = CA.failureReport(f, api.runtime.getManifest().version, navigator.userAgent);
}
$('failCopy').onclick = async () => {
  const t = $('failText').textContent;
  try { await navigator.clipboard.writeText(t); toast('Report copied.'); } catch (e) { $('failText').hidden = false; toast('Select the report below and copy it.'); }
};
$('failHide').onclick = async () => { await CA.db.setMeta('lastFailure', null); $('fail').hidden = true; };

let qt; $('q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value; S.open = null; render(); }, 120); });
$('fAssistant').onchange = e => { S.assistant = e.target.value; render(); };
$('fTag').onchange = e => { S.tag = e.target.value; render(); };
$('selAll').onchange = e => { const shown = visible().slice(0, 300); shown.forEach(c => (e.target.checked ? S.sel.add(c.id) : S.sel.delete(c.id))); render(); };
$('bulkClear').onclick = () => { S.sel.clear(); render(); };
$('bulkFolder').onchange = e => { if (!e.target.value) return; moveTo([...S.sel], e.target.value === '__none' ? null : e.target.value); };
$('bulkTag').onchange = e => { const add = CA.parseTagInput(e.target.value); e.target.value = ''; if (add.length) save([...S.sel].map(id => { const c = S.chats.get(id); return { ...c, tags: CA.normTags([...(c.tags || []), ...add]) }; })); };
$('bulkDelete').onclick = e => { if (e.target.dataset.sure) { delete e.target.dataset.sure; e.target.textContent = 'Delete'; del([...S.sel]); } else { e.target.dataset.sure = 1; e.target.textContent = `Delete ${S.sel.size}?`; } };
const stamp = () => new Date().toISOString().slice(0, 10);
$('bulkExport').onclick = () => {
  const list = [...S.sel].map(id => S.chats.get(id)).filter(Boolean);
  if (list.length === 1) download(CA.fileName(list[0]), CA.toMarkdown(list[0], folderName(list[0].folder)), 'text/markdown');
  else download(`chat-almanac-${list.length}-chats-${stamp()}.zip`, CA.exportZip(list, S.folders), 'application/zip');
};
$('exportAll').onclick = () => { if (!S.chats.size) return toast('Nothing to export yet.'); download(`chat-almanac-all-${stamp()}.zip`, CA.exportZip([...S.chats.values()], S.folders), 'application/zip'); };
$('backup').onclick = () => download(`chat-almanac-backup-${stamp()}.json`, JSON.stringify(CA.backupPayload([...S.chats.values()], S.folders)), 'application/json');
$('import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const imp = CA.parseImport(await f.text()); const m = CA.mergeImport([...S.chats.values()], imp, S.folders);
    await CA.db.putMany(m.changed); await CA.db.setMeta('folders', m.folders); await load();
    toast(`Imported (${imp.kind}): ${m.added} new, ${m.updated} updated.`);
  } catch (err) { toast(err.message); }
};
document.querySelectorAll('[data-cap]').forEach(b => (b.onchange = async () => { S.settings = { ...S.settings, capture: { ...S.settings.capture, [b.dataset.cap]: b.checked } }; await CA.db.setMeta('settings', S.settings); }));
$('wipe').onclick = async e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Click again: this deletes every saved chat'; return; } await CA.db.clear(); delete e.target.dataset.sure; e.target.textContent = 'Delete all saved chats'; await load(); toast('All data deleted.'); };
$('openTab').onclick = () => window.open(api.runtime.getURL('panel.html?tab'), '_blank');
api.runtime.onMessage.addListener(async msg => {
  if (msg && msg.type === 'failure') showFailure();
  if (msg && msg.type === 'changed') { const c = await CA.db.get(msg.id); if (c) { S.chats.set(c.id, c); S.index.add(c); clearTimeout(load.t); load.t = setTimeout(render, 150); } }
});
load();
