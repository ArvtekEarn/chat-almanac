// ChatGPT (chatgpt.com, chat.openai.com) page parser.
// UNVERIFIED against the live site (no logged-in account): selectors come from the public page structure as
// documented by open-source exporters up to mid-2026. Each turn carries data-message-author-role="user|assistant";
// the assistant text sits in a .markdown element, the user's typed text in a .whitespace-pre-wrap element.
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  const P = CA.parsers.chatgpt = {
    name: 'ChatGPT',
    match: u => /^https:\/\/(chatgpt\.com|chat\.openai\.com)\//.test(u),
    convId: u => (/\/c\/([0-9a-zA-Z-]{8,})/.exec(new URL(u).pathname) || [])[1] || null,
    url: id => `https://chatgpt.com/c/${id}`,
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      for (const el of doc.querySelectorAll('[data-message-author-role]')) {
        const role = el.getAttribute('data-message-author-role');
        if (role !== 'user' && role !== 'assistant') continue;
        if (el.parentElement && el.parentElement.closest('[data-message-author-role]')) continue; // nested
        const body = role === 'assistant' ? (el.querySelector('.markdown') || el) : (el.querySelector('.whitespace-pre-wrap') || el);
        const text = CA.htmlToMd(body); if (!text) continue;
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) prev.text += '\n\n' + text; else messages.push({ role, text });
      }
      let title = (doc.title || '').trim();
      if (!title || /^chatgpt$/i.test(title)) {
        const a = doc.querySelector(`nav a[href$="/c/${convId}"]`); title = a ? a.textContent.trim() : '';
      }
      return { assistant: 'chatgpt', convId, url: P.url(convId), title, messages };
    },
  };
})();
