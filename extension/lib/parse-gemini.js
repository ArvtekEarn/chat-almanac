// Gemini (gemini.google.com) page parser.
// UNVERIFIED against the live site (no logged-in account): Gemini's Angular app renders each turn as custom
// elements <user-query> and <model-response>; the prompt text sits in .query-text, the answer in
// <message-content> (.markdown inside). Title: the selected conversation in the side list.
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  const P = CA.parsers.gemini = {
    name: 'Gemini',
    match: u => /^https:\/\/gemini\.google\.com\//.test(u),
    convId: u => (/\/app\/([0-9a-f]{8,})/i.exec(new URL(u).pathname) || /\/gem\/[^/]+\/([0-9a-f]{8,})/i.exec(new URL(u).pathname) || [])[1] || null,
    url: id => `https://gemini.google.com/app/${id}`,
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      for (const el of doc.querySelectorAll('user-query, model-response')) {
        const user = el.tagName.toLowerCase() === 'user-query';
        const body = user ? (el.querySelector('.query-text') || el)
          : (el.querySelector('message-content .markdown') || el.querySelector('message-content') || el);
        let text;
        if (user) {
          const lines = body.querySelectorAll('.query-text-line');
          text = lines.length ? [...lines].map(l => l.textContent.trim()).join('\n').trim() : CA.htmlToMd(body);
        } else text = CA.htmlToMd(body);
        if (!text) continue;
        const role = user ? 'user' : 'assistant';
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
      }
      const sel = doc.querySelector('.conversation.selected .conversation-title, [data-test-id="conversation"].selected .conversation-title');
      let title = sel ? sel.textContent.trim() : '';
      if (!title) { title = (doc.title || '').trim(); if (/^(google )?gemini$/i.test(title)) title = ''; }
      return { assistant: 'gemini', convId, url: P.url(convId), title, messages };
    },
  };
})();
