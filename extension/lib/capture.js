// Picks the parser for the current page, and builds a privacy-safe diagnostic when a chat page can't be read:
// only counts of the elements each parser looks for, never any chat text.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  CA.parserFor = url => Object.values(CA.parsers || {}).find(p => p.match(url)) || null;
  CA.parsePage = (doc, url) => { const p = CA.parserFor(url); return p ? p.parse(doc, url) : null; };
  const PROBES = {
    chatgpt: ['[data-conversation-role]', '[data-user-message-bubble]', '[data-chatgpt-assistant-response]', '[data-response-body]', '[data-virtualized-turn]', '[data-message-role]', '[data-message-author-role]', '[data-turn]', 'article[data-testid^="conversation-turn"]',
      '[data-assistant-markdown-root]', '.markdown', '[data-user-message-copy]', '.whitespace-pre-wrap', '[data-message-attribution]', 'pre'],
    claude: ['[data-testid="user-message"]', '[data-testid="assistant-message"]', '[data-cds="AssistantMessage"]', '.font-claude-response',
      '.font-claude-message', '.standard-markdown', '[data-transcript-row]', '[data-turn-key]', 'pre'],
    gemini: ['user-query', 'model-response', 'response-container', 'message-content', '.query-text-line', '.markdown',
      'share-turn-viewer', '.conversation.selected', 'code-block'],
  };
  CA.diagnose = (doc, url, err) => {
    const p = CA.parserFor(url); if (!p) return null;
    const site = Object.keys(CA.parsers).find(k => CA.parsers[k] === p);
    const counts = {};
    for (const s of PROBES[site] || []) { try { counts[s] = doc.querySelectorAll(s).length; } catch (e) { counts[s] = 'err'; } }
    // A shape of the path, without the conversation id: /c/:id, /g/:gpt/c/:id, /chat/:id, /app/:id
    const path = new URL(url).pathname.replace(/[0-9a-f]{8,}(-[0-9a-f]{4,})*/gi, ':id').replace(/\/g\/g-[^/]+/, '/g/:gpt');
    let r = null; try { r = p.parse(doc, url); } catch (e) { err = err || e; }
    return { site, name: p.name, path, title: !!(r && r.title), messages: r ? r.messages.length : 0,
      roles: r ? r.messages.map(m => m.role[0]).join('').slice(0, 40) : '', error: err ? String(err && err.message || err).slice(0, 200) : '', counts };
  };
  CA.failureReport = (f, version, ua) => [
    `Chat Almanac ${version || '?'}: couldn't read a ${f.name} chat`,
    `when: ${new Date(f.at || Date.now()).toISOString()}`, `page: ${f.path}`, `parsed: ${f.messages} messages ${f.roles ? '(' + f.roles + ')' : ''}, title ${f.title ? 'yes' : 'no'}`,
    f.error ? `error: ${f.error}` : null,
    'found on the page: ' + Object.entries(f.counts || {}).map(([s, n]) => `${s}=${n}`).join(', '),
    ua ? `browser: ${ua}` : null,
  ].filter(Boolean).join('\n');
})();
