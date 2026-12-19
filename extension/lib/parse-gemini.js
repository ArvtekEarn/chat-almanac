// Gemini (gemini.google.com) page parser.
// Checked 19 Dec 2026 on public shared chats (gemini.google.com/share/…, tests/fixtures/live/) and a real logged-in
// test (passed). Gemini's Angular app renders each prompt as <user-query> (text in .query-text-line, a hidden
// "You said" label before it) and each answer in <message-content> (.markdown inside). In the app the answer is wrapped
// in <model-response>; on shared pages there is no <model-response>, only <response-container>. Deep Research shares
// have no turns at all: just one <message-content>. Citation chips and code-block headers are dropped by htmlToMd.
// Title: the selected conversation in the side list (app); the page's <h1> (shared pages).
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  function answer(el) {
    const contents = [...el.querySelectorAll('message-content')];
    if (!contents.length) return CA.htmlToMd(el);
    return contents.map(c => CA.htmlToMd(c.querySelector('.markdown') || c)).filter(Boolean).join('\n\n');
  }
  const P = CA.parsers.gemini = {
    name: 'Gemini',
    match: u => /^https:\/\/gemini\.google\.com\//.test(u),
    convId: u => { const p = new URL(u).pathname, s = /^\/share\/([0-9a-f]{8,})/i.exec(p); return s ? 'share-' + s[1] : (/\/app\/([0-9a-f]{8,})/i.exec(p) || /\/gem\/[^/]+\/([0-9a-f]{8,})/i.exec(p) || [])[1] || null; },
    url: id => id.startsWith('share-') ? `https://gemini.google.com/share/${id.slice(6)}` : `https://gemini.google.com/app/${id}`,
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      const push = (role, text) => {
        if (!text) return;
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
      };
      for (const el of doc.querySelectorAll('user-query, model-response, response-container')) {
        const t = el.tagName.toLowerCase();
        if (t === 'response-container' && el.closest('model-response')) continue;
        if (t === 'user-query') {
          const lines = el.querySelectorAll('.query-text-line');
          push('user', lines.length ? [...lines].map(l => l.textContent.trim()).join('\n').trim()
            : CA.htmlToMd(el.querySelector('.query-text') || el));
        } else push('assistant', answer(el));
      }
      if (!messages.length) for (const c of doc.querySelectorAll('message-content')) push('assistant', CA.htmlToMd(c.querySelector('.markdown') || c));
      const sel = doc.querySelector('.conversation.selected .conversation-title, [data-test-id="conversation"].selected .conversation-title');
      let title = sel ? sel.textContent.trim() : '';
      if (!title) { const h = doc.querySelector('h1.headline'); title = h ? h.textContent.trim() : ''; }
      if (!title) { title = (doc.title || '').replace(/^‎/, '').trim(); if (/^(google )?gemini\b/i.test(title)) title = ''; }
      return { assistant: 'gemini', convId, url: P.url(convId), title, messages };
    },
  };
})();
