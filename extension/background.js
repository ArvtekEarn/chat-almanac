// Receives captures from the content scripts and writes them to IndexedDB. No network, no analytics.
if (typeof importScripts === 'function' && !(globalThis.CA && globalThis.CA.db)) importScripts('lib/export.js', 'lib/model.js', 'lib/db.js');
const api = globalThis.browser || chrome;
let queue = Promise.resolve();
async function store(cap) {
  const settings = await CA.db.meta('settings', CA.DEFAULT_SETTINGS);
  if (!CA.ASSISTANTS_KEYS.includes(cap.assistant) || settings.capture[cap.assistant] === false) return { ok: false, reason: 'paused' };
  if (!cap.convId || !Array.isArray(cap.messages) || !cap.messages.length) return { ok: false, reason: 'empty' };
  const id = CA.chatKey(cap.assistant, cap.convId);
  const rec = CA.mergeCapture(await CA.db.get(id), cap, Date.now());
  if (!rec) return { ok: true, changed: false };
  await CA.db.put(rec);
  api.runtime.sendMessage({ type: 'changed', id }).catch(() => {}); // the panel, if open
  return { ok: true, changed: true };
}
api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'capture' && sender.tab) {
    const p = queue.then(() => store(msg.chat)); queue = p.catch(() => {});
    p.then(reply, e => reply({ ok: false, reason: String(e) }));
    return true;
  }
});
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
else if (api.sidebarAction) api.action.onClicked.addListener(() => api.sidebarAction.toggle());
