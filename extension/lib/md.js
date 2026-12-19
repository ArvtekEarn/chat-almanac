// HTML -> Markdown for chat messages (headings, lists, code blocks, tables, links). Works on any DOM
// (the browser's, or linkedom in tests). Classic script: sets globalThis.CA.htmlToMd.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  const SKIP = new Set(['BUTTON', 'SVG', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'TEXTAREA', 'SELECT',
    // Gemini: citation chips and footnote numbers, icons, icon buttons
    'SOURCE-FOOTNOTE', 'SOURCES-CAROUSEL-INLINE', 'SOURCES-CAROUSEL', 'SOURCE-INLINE-CHIP', 'MAT-ICON', 'GEM-ICON', 'GEM-ICON-BUTTON']);
  const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'FIGURE', 'DETAILS', 'SUMMARY']);
  const tag = n => (n.tagName || '').toUpperCase();
  // Hidden for everyone (hidden, aria-hidden), screen-reader-only labels ("You said:", "Claude responded: …"), code-block
  // headers (language name + Copy button) and per-message toolbars.
  const HIDDEN_CLASS = /\b(sr-only|cdk-visually-hidden|code-block-decoration)\b/;
  const isHidden = n => n.getAttribute && (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true' || HIDDEN_CLASS.test(n.getAttribute('class') || '')
    || n.hasAttribute('data-message-actions') || n.hasAttribute('data-chrome') /* Claude code-block language label */ || n.getAttribute('role') === 'toolbar');

  function codeLang(pre) {
    const code = pre.querySelector('code') || pre;
    const m = /(?:language|lang)-([\w+#.-]+)/.exec((code.getAttribute && code.getAttribute('class')) || '');
    if (m) return m[1];
    const at = a => (pre.getAttribute && pre.getAttribute(a)) || (code.getAttribute && code.getAttribute(a)) || '';
    const dl = at('data-language') || at('data-code-language');
    return /^(text|plaintext)$/i.test(dl) ? '' : dl;
  }
  function fence(text) { let f = '```'; while (text.includes(f)) f += '`'; return f; }

  function children(n, ctx) { let s = ''; for (const c of n.childNodes) s += conv(c, ctx); return s; }
  function list(n, ctx, ordered) {
    const depth = ctx.depth || 0; let i = parseInt(n.getAttribute('start') || '1', 10) || 1; let out = '';
    for (const li of n.childNodes) {
      if (tag(li) !== 'LI') continue;
      const mark = ordered ? `${i++}. ` : '- ';
      const body = children(li, { ...ctx, depth: depth + 1 }).replace(/\n{3,}/g, '\n\n').trim();
      const pad = ' '.repeat(mark.length);
      out += mark + body.split('\n').map((l, k) => (k && l ? pad + l : l)).join('\n') + '\n';
    }
    return depth ? '\n' + out : '\n\n' + out + '\n';
  }
  function table(n, ctx) {
    const rows = [...n.querySelectorAll('tr')].map(tr => [...tr.childNodes].filter(c => /^T[HD]$/.test(tag(c)))
      .map(c => children(c, ctx).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()));
    if (!rows.length) return '';
    const w = Math.max(...rows.map(r => r.length));
    const line = r => '| ' + Array.from({ length: w }, (_, k) => r[k] || '').join(' | ') + ' |';
    return '\n\n' + [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n') + '\n\n';
  }
  function conv(n, ctx) {
    if (n.nodeType === 3) return ctx.pre ? n.textContent : n.textContent.replace(/\s+/g, ' ');
    if (n.nodeType !== 1 || SKIP.has(tag(n)) || isHidden(n)) return '';
    const t = tag(n);
    if (!ctx.pre && /\bwhitespace-pre(-wrap|-line)?\b/.test(n.getAttribute('class') || '')) ctx = { ...ctx, pre: true };
    if (/^H[1-6]$/.test(t)) return '\n\n' + '#'.repeat(+t[1]) + ' ' + children(n, ctx).trim() + '\n\n';
    if (t === 'BR') return '\n';
    if (t === 'HR') return '\n\n---\n\n';
    if (t === 'STRONG' || t === 'B') { const s = children(n, ctx); return s.trim() ? `**${s.trim()}**` : s; }
    if (t === 'EM' || t === 'I') { const s = children(n, ctx); return s.trim() ? `*${s.trim()}*` : s; }
    if (t === 'DEL' || t === 'S') return `~~${children(n, ctx).trim()}~~`;
    if (t === 'CODE') { const s = n.textContent; const b = s.includes('`') ? '``' : '`'; return b + s + b; }
    // A code-block wrapper ("bash code" group on Claude): keep only the code, not its language label or buttons.
    if (n.getAttribute('role') === 'group' && /\bcode$/i.test(n.getAttribute('aria-label') || '') && n.querySelector('pre'))
      return [...n.querySelectorAll('pre')].map(p => conv(p, ctx)).join('');
    if (t === 'PRE') {
      const code = (n.querySelector('code') || n).textContent.replace(/\n$/, '');
      const f = fence(code); return '\n\n' + f + codeLang(n) + '\n' + code + '\n' + f + '\n\n';
    }
    if (t === 'A') { const s = children(n, ctx).trim(); const h = n.getAttribute('href') || ''; return h && !h.startsWith('javascript:') && s ? `[${s}](${h})` : s; }
    if (t === 'IMG') { const src = n.getAttribute('src') || ''; return src.startsWith('http') ? `![${n.getAttribute('alt') || ''}](${src})` : ''; }
    if (t === 'UL' || t === 'OL') return list(n, ctx, t === 'OL');
    if (t === 'TABLE') return table(n, ctx);
    if (t === 'BLOCKQUOTE') return '\n\n' + children(n, ctx).trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n';
    if (n.getAttribute('data-d-component') === 'badge') return ' ' + children(n, ctx).trim() + ' '; // ChatGPT inline chips
    if (BLOCK.has(t)) return '\n\n' + children(n, ctx).trim() + '\n\n';
    return children(n, ctx);
  }
  // Tidy outside code fences only: no trailing spaces, no space at line start after a block break, max one blank line.
  function tidy(md) {
    let inFence = null; const out = [];
    for (let line of md.split('\n')) {
      const f = /^(`{3,})/.exec(line.trimStart());
      if (inFence) { out.push(line); if (f && line.trim() === inFence) inFence = null; continue; }
      if (f) { inFence = f[1]; out.push(line); continue; }
      line = line.replace(/[ \t]+$/, '').replace(/(\S) {2,}/g, '$1 ');
      if (!/^ +(?:[-*] |\d+\. |> )/.test(line) && !/^ {2,}\S/.test(line)) line = line.trimStart();
      out.push(line);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  CA.htmlToMd = function (node) { return node ? tidy(conv(node, { depth: 0 })) : ''; };
})();
