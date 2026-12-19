// Reads the conversation that is open on the page (the DOM the user already sees) and sends it to the
// extension's own storage when it changes. It makes no network request and reads no other chat.
(function () {
  if (!CA.parserFor(location.href)) return;
  let last = '', timer = null;
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; };
  function run() {
    timer = null;
    let r; try { r = CA.parsePage(document, location.href); } catch (e) { return; }
    if (!r || !r.messages.length) return;
    const key = location.href + ':' + hash(JSON.stringify(r));
    if (key === last) return;
    last = key;
    try { chrome.runtime.sendMessage({ type: 'capture', chat: r }).catch(() => { last = ''; }); } catch (e) { /* extension reloaded */ }
  }
  const later = () => { if (timer) clearTimeout(timer); timer = setTimeout(run, 1200); };
  new MutationObserver(later).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  later();
})();
