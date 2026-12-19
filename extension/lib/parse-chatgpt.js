// ChatGPT (chatgpt.com, chat.openai.com) page parser.
// Checked 19 Dec 2026 on 7 public shared chats (chatgpt.com/share/…, tests/fixtures/live/): the page is now built
// with atomic class names (x1abc…), so only data-attributes and ARIA are used. Each turn is
// <li data-message-role="user|assistant">; the answer sits in [data-assistant-markdown-root], the prompt in
// [data-user-message-copy]; code blocks are <pre><code data-code-language="…">. Older layouts (before Dec 2026:
// data-message-author-role + .markdown; data-turn articles; conversation-turn articles) stay as fallbacks.
// 19 Dec 2026, a real logged-in chatgpt.com (a GPT chat, /g/…/c/…) has none of those: turns are
// [data-conversation-role] with [data-user-message-bubble] / [data-chatgpt-assistant-response] > [data-response-body],
// and turns are virtualized ([data-virtualized-turn]): only the turns on screen are in the page.
(function () {
  const CA = globalThis.CA = globalThis.CA || {}; CA.parsers = CA.parsers || {};
  const ROLE_ATTRS = ['data-conversation-role', 'data-message-role', 'data-message-author-role', 'data-turn'];
  // Tried in this order; the first that is found in the turn wins.
  const ASSISTANT_BODY = ['[data-assistant-markdown-root]', '[data-response-body]', '[data-assistant-markdown]', '.markdown', '[data-message-content]'];
  const USER_BODY = ['[data-user-message-copy]', '[data-user-message-bubble]', '.whitespace-pre-wrap', '[data-user-message-bubble]'];
  const bodiesOf = (el, sels) => {
    for (const s of sels) {
      const all = [...el.querySelectorAll(s)];
      if (all.length) return all.filter(b => !all.some(o => o !== b && o.contains(b)));
    }
    return [el];
  };
  const roleWord = s => (/\b(user|assistant)\b/i.exec(s || '') || [])[1]?.toLowerCase()
    || (/you said/i.test(s || '') ? 'user' : /chatgpt said/i.test(s || '') ? 'assistant' : null);
  // When the role attribute's value isn't a plain user/assistant word, the turn's markers say it.
  const markerRole = el => el.matches('[data-user-message-bubble]') || el.querySelector('[data-user-message-bubble]') ? 'user'
    : el.matches('[data-chatgpt-assistant-response],[data-response-body]') || el.querySelector('[data-chatgpt-assistant-response],[data-response-body]') ? 'assistant' : null;
  // A stable id of the turn when the page gives one, so captures of different scroll windows can be merged by turn.
  const KEY_ATTRS = ['data-turn-key', 'data-turn-id', 'data-message-id'];
  const turnKey = el => {
    const k = el.closest(KEY_ATTRS.map(a => `[${a}]`).join(','));
    const v = k && KEY_ATTRS.map(a => k.getAttribute(a)).find(Boolean);
    if (v) return v;
    const t = el.closest('[data-testid^="conversation-turn-"]');
    return t ? t.getAttribute('data-testid') : null;
  };
  const P = CA.parsers.chatgpt = {
    name: 'ChatGPT',
    match: u => /^https:\/\/(chatgpt\.com|chat\.openai\.com)\//.test(u),
    // A public shared chat (/share/<id>) is saved too, under its own key 'share-<id>'.
    convId: u => { const p = new URL(u).pathname, s = /^\/share\/([0-9a-zA-Z-]{8,})/.exec(p); return s ? 'share-' + s[1] : (/\/c\/([0-9a-zA-Z-]{8,})/.exec(p) || [])[1] || null; },
    url: id => id.startsWith('share-') ? `https://chatgpt.com/share/${id.slice(6)}` : `https://chatgpt.com/c/${id}`,
    // Which strategy found the turns (for the "couldn't read this chat" report).
    turns(doc) {
      // Dec 2026 logged-in layout: data-conversation-role sits on an empty screen-reader <h4> ("You said:"), so the
      // bubbles and responses themselves are the turns. Used first whenever both kinds are on the page.
      const marked = [...doc.querySelectorAll('[data-user-message-bubble],[data-chatgpt-assistant-response],[data-response-body]')];
      const top = marked.filter(e => !marked.some(o => o !== e && o.contains(e)));
      const kinds = new Set(top.map(markerRole));
      if (kinds.has('user') && kinds.has('assistant')) return { how: 'markers', els: top, roleOf: markerRole };
      for (const a of ROLE_ATTRS) {
        const els = [...doc.querySelectorAll(`[${a}]`)];
        if (els.length) return { how: a, els, roleOf: el => roleWord(el.getAttribute(a)) || markerRole(el) };
      }
      // No role attribute at all: the user bubbles and assistant responses themselves, outermost, in page order.
      if (top.length) return { how: 'markers', els: top, roleOf: markerRole };
      const els = [...doc.querySelectorAll('article[data-testid^="conversation-turn"]')];
      return {
        how: 'conversation-turn', els,
        roleOf: el => roleWord(el.querySelector('[data-message-attribution],h4,h5,h6,.sr-only')?.getAttribute('aria-label'))
          || roleWord(el.querySelector('h4,h5,h6,.sr-only')?.textContent)
          || (/you said/i.test(el.textContent.slice(0, 40)) ? 'user' : 'assistant'),
      };
    },
    parse(doc, url) {
      const convId = P.convId(url); if (!convId) return null;
      const messages = [];
      const { els, roleOf } = P.turns(doc);
      for (const el of els) {
        const role = roleOf(el);
        if (role !== 'user' && role !== 'assistant') continue;
        const outer = el.parentElement && el.parentElement.closest(ROLE_ATTRS.map(a => `[${a}]`).join(','));
        if (outer && els.includes(outer)) continue; // nested inside a turn we already read
        const bodies = bodiesOf(el, role === 'assistant' ? ASSISTANT_BODY : USER_BODY);
        // The prompt is plain text kept with its line breaks (CSS pre-wrap with atomic class names we can't see).
        const md = b => role === 'user' && b.matches('[data-user-message-copy]') ? b.textContent.replace(/\s+$/, '').replace(/^\s*\n/, '') : CA.htmlToMd(b);
        const text = bodies.map(md).filter(Boolean).join('\n\n');
        if (!text) continue;
        const prev = messages[messages.length - 1];
        if (prev && prev.role === role) { prev.text += '\n\n' + text; continue; }
        const k = turnKey(el);
        messages.push(k ? { role, text, key: k + ':' + role } : { role, text });
      }
      let title = (doc.title || '').replace(/\s*[-–—|]\s*ChatGPT\s*$/i, '').trim();
      if (!title || /^chatgpt$/i.test(title)) {
        const a = doc.querySelector(`nav a[href$="/c/${convId}"]`); title = a ? a.textContent.trim() : '';
      }
      return { assistant: 'chatgpt', convId, url: P.url(convId), title, messages };
    },
  };
})();
