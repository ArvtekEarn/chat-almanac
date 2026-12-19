// Receives captures from the content scripts and writes them to IndexedDB. No network, no analytics.
if (typeof importScripts === 'function' && !(globalThis.CA && globalThis.CA.db)) importScripts('lib/export.js', 'lib/model.js', 'lib/db.js');
const api = globalThis.browser || chrome;
let queue = Promise.resolve();
async function store(cap) {
  const settings = await CA.db.meta('settings', CA.DEFAULT_SETTINGS);
  if (!CA.ASSISTANTS_KEYS.includes(cap.assistant) || settings.capture[cap.assistant] === false) return { ok: false, reason: 'paused' };
  if (!cap.convId || !Array.isArray(cap.messages) || !cap.messages.length) return { ok: false, reason: 'empty' };
  const id = CA.chatKey(cap.assistant, cap.convId);
  await clearFailure(cap.assistant);
  const rec = CA.mergeCapture(await CA.db.get(id), cap, Date.now());
  if (!rec) return { ok: true, changed: false };
  await CA.db.put(rec);
  api.runtime.sendMessage({ type: 'changed', id }).catch(() => {}); // the panel, if open
  return { ok: true, changed: true };
}
// A chat page the parser couldn't read: keep the last failure for the panel's banner, mark the tab's icon.
async function clearFailure(site) {
  const f = await CA.db.meta('lastFailure', null);
  if (f && f.site === site) { await CA.db.setMeta('lastFailure', null); api.runtime.sendMessage({ type: 'failure' }).catch(() => {}); }
}
async function recordFailure(f, tabId) {
  const settings = await CA.db.meta('settings', CA.DEFAULT_SETTINGS);
  if (!f || settings.capture[f.site] === false) return;
  await CA.db.setMeta('lastFailure', f);
  api.action.setBadgeBackgroundColor({ tabId, color: '#c92a2a' }).catch(() => {});
  api.action.setBadgeText({ tabId, text: '!' }).catch(() => {});
  api.action.setTitle({ tabId, title: `Chat Almanac couldn't read this ${f.name} chat. Open the panel to copy a report.` }).catch(() => {});
  api.runtime.sendMessage({ type: 'failure' }).catch(() => {});
}
api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'capture-failed' && sender.tab) { recordFailure(msg.failure, sender.tab.id).then(() => reply({ ok: true }), () => reply({ ok: false })); return true; }
  if (msg && msg.type === 'capture' && sender.tab) {
    const p = queue.then(() => store(msg.chat)).then(r => { if (r.ok) { api.action.setBadgeText({ tabId: sender.tab.id, text: '' }).catch(() => {}); api.action.setTitle({ tabId: sender.tab.id, title: 'Open Chat Almanac' }).catch(() => {}); } return r; });
    queue = p.catch(() => {});
    p.then(reply, e => reply({ ok: false, reason: String(e) }));
    return true;
  }
});
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
else if (api.sidebarAction) api.action.onClicked.addListener(() => api.sidebarAction.toggle());
// Chrome only adds content scripts to pages loaded after install: add them to chat tabs already open,
// so a chat captured on install or update needs no reload. content.js guards against running twice.
if (api.scripting && api.runtime.onInstalled) api.runtime.onInstalled.addListener(async () => {
  const cs = api.runtime.getManifest().content_scripts[0];
  for (const tab of await api.tabs.query({ url: cs.matches })) {
    api.scripting.executeScript({ target: { tabId: tab.id }, files: cs.js }).catch(() => {});
  }
});
