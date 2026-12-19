import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import os from 'node:os';
import { parseHTML } from 'linkedom';
const here = import.meta.dirname; const lib = path.join(here, '../extension/lib');
for (const f of ['md.js', 'parse-chatgpt.js', 'parse-claude.js', 'parse-gemini.js', 'search.js', 'export.js', 'model.js', 'capture.js']) await import(path.join(lib, f));
const CA = globalThis.CA;
const doc = name => parseHTML(fs.readFileSync(path.join(here, 'fixtures', name), 'utf8')).document;

test('ChatGPT parser: roles, merged markdown, code language, title', () => {
  const r = CA.parsers.chatgpt.parse(doc('chatgpt.html'), 'https://chatgpt.com/c/6760a1b2-0c3d-8000-9e4f-123456789abc');
  assert.equal(r.convId, '6760a1b2-0c3d-8000-9e4f-123456789abc'); assert.equal(r.title, 'Sourdough hydration math');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(r.messages[0].text, 'I have 500 g flour and 350 g water.\nWhat is the hydration?');
  const a = r.messages[1].text;
  assert.match(a, /^Hydration is \*\*water ÷ flour\*\*:/);
  assert.match(a, /- 350 \/ 500 = `0.70`\n- So \*70 %\* hydration\n  - a classic country loaf/);
  assert.match(a, /```python\ndef hydration\(water, flour\):\n    return water \/ flour \* 100\n```/);
  assert.ok(!a.includes('Copy code'), 'code header buttons dropped');
  assert.match(a, /\| Flour \| Water \|\n\| --- \| --- \|\n\| 500 \| 350 \|/);
  assert.match(a, /\[this guide\]\(https:\/\/example.org\/bread\)/);
  assert.ok(!r.messages.some(m => /You said|Copy$/.test(m.text)));
});
test('ChatGPT parser: no conversation id (new chat page) -> null; old domain and GPT paths', () => {
  assert.equal(CA.parsers.chatgpt.parse(doc('chatgpt.html'), 'https://chatgpt.com/'), null);
  assert.equal(CA.parsers.chatgpt.convId('https://chat.openai.com/g/g-abc/c/1234abcd-ef'), '1234abcd-ef');
  assert.ok(CA.parsers.chatgpt.match('https://chat.openai.com/c/x'));
});
test('Claude parser: outermost matches only, title from document.title', () => {
  const r = CA.parsers.claude.parse(doc('claude.html'), 'https://claude.ai/chat/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b');
  assert.equal(r.title, 'Rust lifetimes explained');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(r.messages[0].text, "Why does my function need 'a here?");
  assert.match(r.messages[1].text, /1\. The compiler needs to know \*\*which\*\* input it borrows from\.\n\n?2\. Elision/);
  assert.match(r.messages[1].text, /```rust\nfn first<'a>\(x: &'a str, y: &str\) -> &'a str \{ x \}\n```/);
  assert.match(r.messages[1].text, /> Lifetimes describe, they don't extend\./);
  assert.ok(!/Retry|Copy/.test(r.messages[1].text));
  assert.equal(r.messages[3].text, "Same idea: `struct Ref<'a>(&'a str);`");
  assert.equal(r.url, 'https://claude.ai/chat/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b');
});
test('Gemini parser: custom elements, query lines, sidebar title', () => {
  const r = CA.parsers.gemini.parse(doc('gemini.html'), 'https://gemini.google.com/app/a1b2c3d4e5f60718');
  assert.equal(r.title, 'Trip plan Ghent weekend');
  assert.equal(r.messages[0].text, 'Plan a weekend in Ghent\nwith two kids');
  assert.match(r.messages[1].text, /^### Saturday\n\n- \*\*Gravensteen\*\* castle \(kids love it\)\n- Boat tour on the Leie\n\n### Sunday\n\nSint-Pietersplein market, then a waffle\.$/);
});
test('capture dispatcher picks the parser by URL and ignores other sites', () => {
  assert.equal(CA.parsePage(doc('gemini.html'), 'https://gemini.google.com/app/a1b2c3d4e5f60718').assistant, 'gemini');
  assert.equal(CA.parsePage(doc('gemini.html'), 'https://example.com/app/a1b2c3d4e5f60718'), null);
});

test('merge: new capture, longer capture replaces, shorter one keeps stored text, no-op returns null', () => {
  const cap = { assistant: 'claude', convId: 'x1', url: 'https://claude.ai/chat/x1', title: 'T', messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' }] };
  const a = CA.mergeCapture(null, cap, 1000);
  assert.equal(a.id, 'claude:x1'); assert.equal(a.created, 1000); assert.deepEqual(a.tags, []);
  assert.equal(CA.mergeCapture(a, cap, 2000), null);
  const shorter = CA.mergeCapture({ ...a, folder: 'f', tags: ['k'] }, { ...cap, messages: cap.messages.slice(1) }, 3000);
  assert.equal(shorter, null);
  const longer = CA.mergeCapture({ ...a, folder: 'f', tags: ['k'] }, { ...cap, title: 'T2', messages: [...cap.messages, { role: 'user', text: 'more' }] }, 4000);
  assert.equal(longer.messages.length, 3); assert.equal(longer.folder, 'f'); assert.deepEqual(longer.tags, ['k']); assert.equal(longer.updated, 4000); assert.equal(longer.created, 1000);
  const streaming = CA.mergeCapture(a, { ...cap, messages: [cap.messages[0], { role: 'assistant', text: 'hello, world' }] }, 5000);
  assert.equal(streaming.messages[1].text, 'hello, world');
});
test('folders and tags', () => {
  let f = CA.addFolder([], ' Work '); f = CA.addFolder(f, ''); assert.equal(f.length, 1); assert.equal(f[0].name, 'Work');
  f = CA.renameFolder(f, f[0].id, 'Job'); assert.equal(f[0].name, 'Job');
  const chats = [{ id: 'a', folder: f[0].id, assistant: 'claude', tags: ['x'] }, { id: 'b', folder: null, assistant: 'gemini', tags: [] }];
  const d = CA.deleteFolder(f, chats, f[0].id); assert.equal(d.folders.length, 0); assert.deepEqual(d.changed.map(c => [c.id, c.folder]), [['a', null]]);
  assert.deepEqual(CA.parseTagInput('#Recipes, bread  Bread, two words'), ['recipes', 'bread', 'two', 'words']);
  assert.deepEqual(CA.filterChats(chats, { folder: '__none' }).map(c => c.id), ['b']);
  assert.deepEqual(CA.filterChats(chats, { assistant: 'claude', tag: 'x' }).map(c => c.id), ['a']);
});

test('search: AND, prefix, accents, title boost, remove', () => {
  const ix = new CA.Index();
  const chats = [
    { id: '1', title: 'Sourdough hydration', messages: [{ role: 'user', text: 'flour and water ratio' }] },
    { id: '2', title: 'Café budget', messages: [{ role: 'user', text: 'Sourdough is mentioned once here, with coffee' }] },
    { id: '3', title: 'Rust', messages: [{ role: 'assistant', text: 'lifetimes and borrow checker' }], tags: ['work'] },
  ];
  chats.forEach(c => ix.add(c));
  assert.deepEqual(ix.search('sourdough').map(r => r.id), ['1', '2']);
  assert.deepEqual(ix.search('sour wat').map(r => r.id), ['1']);
  assert.deepEqual(ix.search('cafe').map(r => r.id), ['2']);
  assert.deepEqual(ix.search('borrow lifetime').map(r => r.id), ['3']);
  assert.deepEqual(ix.search('work').map(r => r.id), ['3']);
  assert.deepEqual(ix.search('zzz'), []); assert.equal(ix.search('  '), null);
  ix.remove('1'); assert.deepEqual(ix.search('sourdough').map(r => r.id), ['2']);
  ix.add({ ...chats[1], title: 'x', messages: [] }); assert.deepEqual(ix.search('sourdough'), []);
  assert.match(CA.snippet(chats[1], 'coffee'), /coffee/);
});
test('search: 3,000 chats index and query fast', () => {
  const ix = new CA.Index(); const t0 = Date.now();
  for (let i = 0; i < 3000; i++) ix.add({ id: 'c' + i, title: 'Chat ' + i, messages: [{ role: 'user', text: `word${i % 97} lorem ipsum dolor sit amet ${'x'.repeat(i % 7)} topic${i % 13}` }] });
  const r = ix.search('topic5 word1'); const ms = Date.now() - t0;
  assert.ok(r.length > 0 && ms < 3000, `${ms} ms`);
});

test('markdown export: frontmatter for Obsidian/Notion, folder, tags, roles', () => {
  const c = { id: 'chatgpt:1', assistant: 'chatgpt', convId: '1', url: 'https://chatgpt.com/c/1', title: 'He said "hi": a/b?', created: Date.UTC(2026, 11, 19, 9), updated: Date.UTC(2026, 11, 19, 10),
    tags: ['bread', 'x y'], messages: [{ role: 'user', text: 'Q' }, { role: 'assistant', text: 'A\n\n```js\n1\n```' }] };
  const md = CA.toMarkdown(c, 'Kitchen');
  assert.equal(md.split('---\n')[1], 'title: "He said \\"hi\\": a/b?"\nassistant: ChatGPT\ndate: 2026-12-19\nupdated: 2026-12-19T10:00:00.000Z\nurl: "https://chatgpt.com/c/1"\nfolder: "Kitchen"\ntags:\n  - "bread"\n  - "x y"\nsource: chat-almanac\n');
  assert.match(md, /# He said "hi": a\/b\?\n\n## You\n\nQ\n\n## ChatGPT\n\nA\n\n```js\n1\n```\n$/);
  assert.equal(CA.fileName(c), 'He said hi a b.md');
  assert.equal(CA.fileName({ messages: [] }), 'Untitled chat.md');
  const used = new Set(); assert.equal(CA.uniqueName(used, 'a.md'), 'a.md'); assert.equal(CA.uniqueName(used, 'a.md'), 'a (2).md');
});
test('zip: crc32 and a ZIP that unzip accepts, with folders and UTF-8 names', () => {
  assert.equal(CA.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const chats = [
    { id: 'a', assistant: 'claude', title: 'Café ünïcode', url: 'u', created: 0, updated: Date.now(), messages: [{ role: 'user', text: 'é' }], tags: [], folder: 'f1' },
    { id: 'b', assistant: 'gemini', title: 'Café ünïcode', url: 'u', created: 0, updated: Date.now(), messages: [{ role: 'user', text: 'x' }], tags: [], folder: 'f1' },
    { id: 'c', assistant: 'chatgpt', title: 'Loose', url: 'u', created: 0, updated: Date.now(), messages: [{ role: 'user', text: 'y' }], tags: [] },
  ];
  const zip = CA.exportZip(chats, [{ id: 'f1', name: 'Work/Stuff' }]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')); const f = path.join(dir, 'x.zip'); fs.writeFileSync(f, zip);
  execFileSync('unzip', ['-q', '-t', f]);
  execFileSync('python3', ['-I', '-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', f, path.join(dir, 'out')]); // honours the UTF-8 flag
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['Unfiled', 'Work Stuff']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out', 'Work Stuff')).sort(), ['Café ünïcode (2).md', 'Café ünïcode.md']);
  assert.match(fs.readFileSync(path.join(dir, 'out', 'Work Stuff', 'Café ünïcode.md'), 'utf8'), /folder: "Work\/Stuff"/);
});

test('import: ChatGPT official export follows the current branch and skips hidden/tool messages', () => {
  const r = CA.parseImport(fs.readFileSync(path.join(here, 'fixtures/chatgpt-export.json'), 'utf8'));
  assert.equal(r.kind, 'chatgpt-export'); assert.equal(r.chats.length, 1);
  const c = r.chats[0]; assert.equal(c.id, 'chatgpt:6750aaaa-bbbb-8000-cccc-000000000001'); assert.equal(c.title, 'Tax deadline Belgium');
  assert.deepEqual(c.messages, [{ role: 'user', text: 'When is the tax deadline?' }, { role: 'assistant', text: 'Usually **end of June** for paper, mid-July online.' }]);
  assert.equal(c.created, 1765000000500);
});
test('import: Claude official export, content blocks, empty chats dropped', () => {
  const r = CA.parseImport(fs.readFileSync(path.join(here, 'fixtures/claude-export.json'), 'utf8'));
  assert.equal(r.kind, 'claude-export'); assert.equal(r.chats.length, 1);
  assert.deepEqual(r.chats[0].messages[1], { role: 'assistant', text: 'Coffee steam rises\n\ninbox wakes before I do' });
});
test('backup round trip and merge keeps folders and tags', () => {
  const chats = [{ id: 'claude:1', assistant: 'claude', convId: '1', url: 'u', title: 'A', messages: [{ role: 'user', text: 'a' }], created: 5, updated: 5, folder: 'F', tags: ['t1'] }];
  const back = CA.parseImport(JSON.stringify(CA.backupPayload(chats, [{ id: 'F', name: 'Work' }])));
  assert.equal(back.kind, 'backup'); assert.deepEqual(back.chats, chats);
  const existing = [{ ...chats[0], folder: null, tags: ['t0'], messages: [] }];
  const m = CA.mergeImport(existing, back, [{ id: 'G', name: 'Work' }]);
  assert.equal(m.updated, 1); assert.equal(m.added, 0); assert.deepEqual(m.folders, [{ id: 'G', name: 'Work' }]);
  assert.equal(m.changed[0].folder, 'G'); assert.deepEqual(m.changed[0].tags, ['t0', 't1']); assert.equal(m.changed[0].messages.length, 1);
  assert.equal(CA.mergeImport(m.changed, back, m.folders).changed.length, 0);
  assert.throws(() => CA.parseImport('{"x":1}'), /Unknown file/); assert.throws(() => CA.parseImport('nope'), /Not a JSON/);
});
