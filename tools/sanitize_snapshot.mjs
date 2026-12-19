// Turns a saved live page (Playwright page.content() of a public shared chat) into a small test fixture:
// drops scripts, styles, SVG, iframes, inline data, comments and the consent banner, keeps the first N turns,
// and replaces the author's name in screen-reader labels ("Adam said:") with "User".
// Usage: node tools/sanitize_snapshot.mjs <site: chatgpt|claude|gemini> <in.html> <out.html> [turns=6]
import { parseHTML } from 'linkedom'; import fs from 'node:fs';
const [site, inp, out, turnsArg] = process.argv.slice(2); const N = +(turnsArg || 6);
const { document } = parseHTML(fs.readFileSync(inp, 'utf8'));
for (const e of [...document.querySelectorAll('script, style, link, noscript, iframe, svg, template, object, [data-testid^="consent"]')]) e.remove();
for (const e of [...document.querySelectorAll('meta')]) if (!e.hasAttribute('charset')) e.remove();
const walk = n => { for (const c of [...n.childNodes]) { if (c.nodeType === 8) c.remove(); else if (c.nodeType === 1) walk(c); } };
walk(document);
for (const e of document.querySelectorAll('*')) {
  for (const a of [...e.attributes]) {
    if (a.name === 'style' || a.name.startsWith('on') || a.name === 'jslog' || a.name === 'srcset' || a.name === 'data-payload' ||
      (a.name === 'src' && a.value.startsWith('data:')) || a.value.length > 2000) e.removeAttribute(a.name);
  }
}
const TURNS = { chatgpt: '[data-message-role]', claude: 'article[data-transcript-row]', gemini: 'share-turn-viewer' };
const turns = [...document.querySelectorAll(TURNS[site])];
turns.slice(N).forEach(t => t.remove());
for (const e of document.querySelectorAll('.sr-only, h3, h4, h5'))
  if (e.children.length === 0) e.textContent = e.textContent.replace(/^\s*[\p{L}.' -]{1,40} said:/u, m => /you said|chatgpt said|claude/i.test(m) ? m : 'User said:');
let html = '<!doctype html>\n' + document.documentElement.outerHTML;
html = html.replace(/\n\s*\n+/g, '\n');
fs.writeFileSync(out, html);
console.log(out, (html.length / 1024).toFixed(0) + ' KB', `turns kept ${Math.min(N, turns.length)}/${turns.length}`);
