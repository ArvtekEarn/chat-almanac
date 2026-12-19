// Reads the conversation that is open on the page (the DOM the user already sees) and sends it to the
// extension's own storage when it changes. It makes no network request and reads no other chat.
// If a chat page stays unreadable (no messages found, or the parser throws) while the page clearly shows a chat,
// it tells the background, which shows "!" on the toolbar icon and a banner with a copyable report in the panel.
(function () {
  if (!CA.parserFor(location.href) || globalThis.__caStarted) return;
  globalThis.__caStarted = true;
  let last = '', timer = null, emptySince = 0, reported = '', page = location.href;
  const FAIL_AFTER = 8000; // the page has been settled and still nothing readable
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; };
  const send = m => { try { return chrome.runtime.sendMessage(m).catch(() => { last = ''; }); } catch (e) { /* extension reloaded */ } };
  function fail(err) {
    const p = CA.parserFor(location.href);
    if (!p.convId(location.href)) return; // home page, new chat, settings: nothing to read
    if (page !== location.href) { page = location.href; emptySince = 0; } // moved to another chat in the app
    if (!emptySince) emptySince = Date.now();
    const bodyText = (document.body && document.body.innerText || '').length;
    if (Date.now() - emptySince < FAIL_AFTER || (bodyText < 400 && !err)) { later(FAIL_AFTER / 2); return; }
    if (reported === location.href) return;
    reported = location.href;
    send({ type: 'capture-failed', failure: { ...CA.diagnose(document, location.href, err), at: Date.now() } });
  }
  function run() {
    timer = null;
    let r; try { r = CA.parsePage(document, location.href); } catch (e) { fail(e); return; }
    if (!r || !r.messages.length) { fail(); return; }
    emptySince = 0; reported = '';
    const key = location.href + ':' + hash(JSON.stringify(r));
    if (key === last) return;
    last = key;
    send({ type: 'capture', chat: r });
  }
  function later(ms = 1200) { if (timer) clearTimeout(timer); timer = setTimeout(run, ms); }
  new MutationObserver(() => later()).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  later();
})();
