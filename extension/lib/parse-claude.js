// Claude (claude.ai) page parser.
// Checked 19 Dec 2026 on a public shared chat (claude.ai/share/…, tests/fixtures/live/) and a real logged-in test
// (passed with the user-message + font-claude-response selectors). User turns: [data-testid="user-message"].
// Assistant turns: [data-testid="assistant-message"] / [data-cds="AssistantMessage"] (Dec 2026), .font-claude-response
// / .font-claude-message (older). The answer text sits in .standard-markdown blocks; tool-use status rows, attachments,
// screen-reader headings and toolbars carry data-find-omitted and are dropped.
// Title: document.title "<title> - Claude"; on shared pages document.title is just "Claude" and the title is an <h1>.
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  const USER = '[data-testid="user-message"]';
  const ASSISTANT = '[data-testid="assistant-message"], [data-cds="AssistantMessage"], .font-claude-response, .font-claude-message';
  const SEL = USER + ', ' + ASSISTANT;
  const DROP = '[data-find-omitted], [data-testid$="-actions"], [data-testid="message-actions"], [data-cds="TurnStatus"]';
  function body(el) {
    const blocks = [...el.querySelectorAll('.standard-markdown, .progressive-markdown')]
      .filter((b, i, all) => !all.some(o => o !== b && o.contains(b)) && !b.closest(DROP));
    const parts = blocks.length ? blocks : [el];
    return parts.map(b => {
      const c = b.cloneNode(true);
      for (const d of [...c.querySelectorAll(DROP)]) d.remove();
      return CA.htmlToMd(c);
    }).filter(Boolean).join('\n\n');
  }
  const P = CA.parsers.claude = {
    name: 'Claude',
    match: u => /^https:\/\/claude\.ai\//.test(u),
    convId: u => { const p = new URL(u).pathname, s = /^\/share\/([0-9a-f-]{8,})/i.exec(p); return s ? 'share-' + s[1] : (/\/chat\/([0-9a-f-]{8,})/i.exec(p) || [])[1] || null; },
    url: id => id.startsWith('share-') ? `https://claude.ai/share/${id.slice(6)}` : `https://claude.ai/chat/${id}`,
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      for (const el of doc.querySelectorAll(SEL)) {
        if (el.parentElement && el.parentElement.closest(SEL)) continue; // keep the outermost match only
        const role = el.matches(USER) ? 'user' : 'assistant';
        const text = role === 'user' ? CA.htmlToMd(el) : body(el); if (!text) continue;
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
      }
      let title = (doc.title || '').replace(/\s*[-–—|]\s*Claude\s*$/i, '').trim();
      if (/^claude$/i.test(title)) title = '';
      if (!title) { const b = doc.querySelector('[data-testid="chat-title-button"], [data-testid="chat-menu-trigger"]'); title = b ? b.textContent.trim() : ''; }
      if (!title) { const h = [...doc.querySelectorAll('h1')].map(h => h.textContent.trim()).find(t => t && !/^claude$/i.test(t)); title = h || ''; }
      return { assistant: 'claude', convId, url: P.url(convId), title, messages };
    },
  };
})();
