// Full-text search over captured chats: an in-memory inverted index with prefix matching, AND semantics,
// title boost and tf-idf ranking. No dependency. Classic script: sets globalThis.CA.Index.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  const fold = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  CA.tokenize = s => (fold(s || '').match(/[\p{L}\p{N}]+/gu) || []).filter(t => t.length > 1 || /\d/.test(t));
  class Index {
    constructor() { this.post = new Map(); this.docs = new Map(); this.keys = null; }
    add(chat) {
      this.remove(chat.id);
      const tf = new Map(); const bump = (t, w) => tf.set(t, (tf.get(t) || 0) + w);
      for (const t of CA.tokenize(chat.title)) bump(t, 3);
      for (const m of chat.messages || []) for (const t of CA.tokenize(m.text)) bump(t, 1);
      for (const tg of chat.tags || []) for (const t of CA.tokenize(tg)) bump(t, 2);
      for (const [t, w] of tf) { let p = this.post.get(t); if (!p) { p = new Map(); this.post.set(t, p); this.keys = null; } p.set(chat.id, w); }
      this.docs.set(chat.id, [...tf.keys()]);
    }
    remove(id) {
      const toks = this.docs.get(id); if (!toks) return;
      for (const t of toks) { const p = this.post.get(t); p.delete(id); if (!p.size) { this.post.delete(t); this.keys = null; } }
      this.docs.delete(id);
    }
    expand(q) { // tokens starting with q (binary search in the sorted vocabulary)
      if (!this.keys) this.keys = [...this.post.keys()].sort();
      const k = this.keys; let lo = 0, hi = k.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (k[mid] < q) lo = mid + 1; else hi = mid; }
      const out = []; for (let i = lo; i < k.length && k[i].startsWith(q); i++) out.push(k[i]);
      return out;
    }
    // -> [{id, score}] best first. Empty query -> null (caller shows everything).
    search(query) {
      const qs = CA.tokenize(query); if (!qs.length) return null;
      const N = Math.max(1, this.docs.size); let acc = null;
      for (const q of qs) {
        const scores = new Map();
        for (const t of this.expand(q)) {
          const p = this.post.get(t); const idf = Math.log(1 + N / p.size); const exact = t === q ? 1.5 : 1;
          for (const [id, w] of p) scores.set(id, Math.max(scores.get(id) || 0, (1 + Math.log(w)) * idf * exact));
        }
        if (!acc) acc = scores;
        else { const next = new Map(); for (const [id, s] of acc) if (scores.has(id)) next.set(id, s + scores.get(id)); acc = next; }
        if (!acc.size) break;
      }
      return [...acc].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
    }
  }
  CA.Index = Index;
  // A short excerpt around the first query hit in the chat's messages.
  CA.snippet = function (chat, query, len = 140) {
    const qs = CA.tokenize(query); if (!qs.length) return '';
    for (const m of chat.messages || []) {
      const f = fold(m.text); let best = -1;
      for (const q of qs) { const re = new RegExp('(^|[^\\p{L}\\p{N}])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'); const r = re.exec(f); if (r && (best < 0 || r.index < best)) best = r.index + r[1].length; }
      if (best >= 0) {
        const start = Math.max(0, best - 40); const s = m.text.slice(start, start + len).replace(/\s+/g, ' ');
        return (start ? '…' : '') + s + (start + len < m.text.length ? '…' : '');
      }
    }
    return '';
  };
})();
