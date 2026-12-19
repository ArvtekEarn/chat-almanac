// Claude (claude.ai) page parser.
// UNVERIFIED against the live site (no logged-in account): selectors from the public page structure as used by
// open-source exporters up to mid-2026. User turns: [data-testid="user-message"]; assistant turns: .font-claude-response
// (newer) or .font-claude-message (older). Title: document.title "<title> - Claude".
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  const SEL = '[data-testid="user-message"], .font-claude-response, .font-claude-message';
  const P = CA.parsers.claude = {
    name: 'Claude',
    match: u => /^https:\/\/claude\.ai\//.test(u),
    convId: u => (/\/chat\/([0-9a-f-]{8,})/i.exec(new URL(u).pathname) || [])[1] || null,
    url: id => `https://claude.ai/chat/${id}`,
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      for (const el of doc.querySelectorAll(SEL)) {
        if (el.parentElement && el.parentElement.closest(SEL)) continue; // keep the outermost match only
        const role = el.matches('[data-testid="user-message"]') ? 'user' : 'assistant';
        const text = CA.htmlToMd(el); if (!text) continue;
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
      }
      let title = (doc.title || '').replace(/\s*[-–—|]\s*Claude\s*$/i, '').trim();
      if (/^claude$/i.test(title)) title = '';
      if (!title) { const b = doc.querySelector('[data-testid="chat-title-button"], [data-testid="chat-menu-trigger"]'); title = b ? b.textContent.trim() : ''; }
      return { assistant: 'claude', convId, url: P.url(convId), title, messages };
    },
  };
})();
