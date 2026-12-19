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

// ---- Live shared-chat pages, captured 19 Dec 2026 with Chromium for Testing (no login), sanitized with
// tools/sanitize_snapshot.mjs. Shared pages differ from the logged-in app (no sidebar, other title source), but the
// message markup is the same renderer; see tests/fixtures/live/README.md.
const live = name => doc('live/' + name);
const noLabels = (r, re) => assert.ok(!r.messages.some(m => re.test(m.text)), 'screen-reader labels / toolbars dropped');
const C_URL = 'https://chatgpt.com/c/6b22e5b4-2a58-83ed-91be-4444a5280c13';
test('live ChatGPT share (Dec 2026 layout): data-message-role turns, user line breaks, code fences', () => {
  const P = CA.parsers.chatgpt; const d = live('chatgpt-share-code.html');
  assert.equal(P.turns(d).how, 'data-message-role');
  const r = P.parse(d, C_URL);
  assert.equal(r.title, 'Assemblaggio mecha modulare');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.match(r.messages[0].text, /^sto lavorando ad un progetto di gioco con dei mecha/);
  assert.match(r.messages[0].text, /\n- creare file del mecha intero\n- creare i singoli file/, 'prompt keeps its line breaks');
  const a = r.messages[1].text;
  assert.match(a, /^Per un gioco in stile Armored Core/);
  assert.match(a, /\n1\. Componenti funzionali: torso/);
  assert.match(a, /```\nROOT\n└── pelvis\n/, 'plain-text code block, no "text" language');
  assert.match(r.messages.map(m => m.text).join('\n'), /```json\n\{\n  "id": "arm_heavy_001"/);
  noLabels(r, /You said:|ChatGPT said:|^Copy$/m);
});
test('live ChatGPT shares: two more conversations (tables, headings, images, inline badges)', () => {
  const r = CA.parsers.chatgpt.parse(live('chatgpt-share-design.html'), C_URL);
  assert.equal(r.title, 'Design Windows Makeover'); assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.match(r.messages[1].text, /^# ⚡ Windows 11 Cyberpunk Makeover/);
  assert.match(r.messages[1].text, /\| Software \| Purpose \|\n\| --- \| --- \|\n\| Rainmeter \| Futuristic desktop widgets and HUD \|/);
  assert.match(r.messages[1].text, /Lightweight setup Windows 11 Cyberpunk aesthetic/);
  const s = CA.parsers.chatgpt.parse(live('chatgpt-share-interview.html'), C_URL);
  assert.equal(s.title, 'SSB Technical Interview Prep'); assert.deepEqual(s.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.match(s.messages[0].text, /^Ssc tech 68 technical interview prep\./);
  assert.match(s.messages[1].text, /^Understood\. For your SSC Tech 68 SSB technical interview/);
  noLabels(s, /You said:|ChatGPT said:/);
});
const CL_URL = 'https://claude.ai/chat/39946df9-7dda-4cd7-9cc3-209f0ff742a2';
test('live Claude shares: assistant-message testid, tool-status rows dropped, title from <h1>', () => {
  const r = CA.parsers.claude.parse(live('claude-share-lock.html'), CL_URL);
  assert.equal(r.title, 'Lock icon for motor controls');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant'].slice(0, r.messages.length));
  assert.ok(r.messages.length >= 5);
  assert.match(r.messages[0].text, /^I have an html file that works to control a lego WeDo hub\./);
  assert.match(r.messages[1].text, /^I’ll look at your file first.*\n\nI added a lock button/s);
  assert.match(r.messages[1].text, /\*\*How it works\*\*\n\n- The button sits/);
  assert.match(r.messages[1].text, /a `motorLocked` state object, `setLock`\/`toggleLock` functions/);
  noLabels(r, /Ran \d+ command|Read \d+ files|Claude responded|User said|Adam said|Show message actions/);
  const s = CA.parsers.claude.parse(live('claude-share-audit.html'), CL_URL);
  assert.equal(s.title, 'GitHub repo security audit'); assert.deepEqual(s.messages.map(m => m.role), ['user', 'assistant']);
  assert.match(s.messages[0].text, /3 columns:\nScriptname,exact code/, 'prompt keeps its line breaks');
  assert.match(s.messages[1].text, /\| Script name \| Exact code that causes the problem \| What the flaw really means \|\n\| --- \| --- \| --- \|/);
  noLabels(s, /Ran 75 commands|Claude responded/);
});
const G_URL = 'https://gemini.google.com/app/0d59863c1d9d0000';
test('live Gemini shares: <response-container> without <model-response>, citations dropped, code language, <h1> title', () => {
  const r = CA.parsers.gemini.parse(live('gemini-share-rfid.html'), G_URL);
  assert.equal(r.title, '金屬鎖櫃適用 RFID 鑰匙管理');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  assert.equal(r.messages[0].text, '鎖櫃是金屬的是不是就不能用rfid來保管鑰匙啊');
  assert.equal(r.messages[2].text, '也不用很高級啦\n比如說在每把鑰匙的鑰匙圈上面掛晶片\n這樣拿離開時可以顯示借走之類的');
  assert.match(r.messages[1].text, /^\*\*完全可以，金屬鎖櫃/);
  assert.match(r.messages[1].text, /\n### 常見的 RFID 鑰匙保管方案\n/);
  noLabels(r, /You said|Auto-ID 自動科技|Opens in a new window/);
  const c = CA.parsers.gemini.parse(live('gemini-share-code.html'), G_URL);
  assert.equal(c.title, 'オンライン対戦バグ修正報告'); assert.deepEqual(c.messages.map(m => m.role), ['user', 'assistant']);
  assert.match(c.messages[1].text, /```javascript\n\/\/ 166行目付近\nsocket\.on\('update_room_state'/);
  noLabels(c, /Copy code|Download code|^JavaScript$/m);
});
test('live Gemini Deep Research share: no turns, the report is read as one answer', () => {
  const r = CA.parsers.gemini.parse(live('gemini-share-deep-research.html'), G_URL);
  assert.equal(r.messages.length, 1); assert.equal(r.messages[0].role, 'assistant');
  assert.match(r.messages[0].text, /```typescript\nimport/);
});
test('unreadable chat page: diagnose() counts the markup it looked for, the report holds no chat text', () => {
  const d = live('chatgpt-share-code.html');
  for (const a of ['data-message-role', 'data-user-message-bubble', 'data-chatgpt-assistant-response', 'data-response-body']) for (const el of [...d.querySelectorAll('[' + a + ']')]) el.removeAttribute(a); // a future layout
  assert.equal(CA.parsers.chatgpt.parse(d, C_URL).messages.length, 0);
  const f = CA.diagnose(d, C_URL);
  assert.equal(f.site, 'chatgpt'); assert.equal(f.messages, 0); assert.equal(f.path, '/c/:id');
  assert.equal(f.counts['[data-message-role]'], 0); assert.ok(f.counts['[data-assistant-markdown-root]'] >= 2);
  const rep = CA.failureReport({ ...f, at: Date.UTC(2026, 11, 19) }, '0.1.1', 'test-UA');
  assert.match(rep, /^Chat Almanac 0\.1\.1: couldn't read a ChatGPT chat\n/);
  assert.match(rep, /\[data-message-role\]=0/); assert.match(rep, /browser: test-UA/);
  assert.ok(!/mecha|Armored|6b22e5b4/i.test(rep), 'no chat text, no conversation id');
  assert.equal(CA.diagnose(d, 'https://example.com/c/abc12345'), null);
  const g = CA.diagnose(live('claude-share-lock.html'), 'https://claude.ai/chat/39946df9-7dda-4cd7-9cc3-209f0ff742a2');
  assert.ok(g.messages >= 5); assert.equal(g.error, '');
});
test('htmlToMd: data-code-language, hidden elements and Gemini code headers', () => {
  const { document: d } = parseHTML('<div><span hidden>secret</span><p>Hi</p><div class="code-block-decoration"><span>Python</span></div><pre><code data-code-language="python">x = 1</code></pre><pre><code data-code-language="text">plain</code></pre></div>');
  assert.equal(CA.htmlToMd(d.querySelector('div')), 'Hi\n\n```python\nx = 1\n```\n\n```\nplain\n```');
});
test('live Claude share with code: fenced blocks with language, no "bash" label or Copy button', () => {
  const r = CA.parsers.claude.parse(live('claude-share-code.html'), CL_URL);
  assert.equal(r.title, 'SLC Motion Clone Project'); assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  const a = r.messages[3].text;
  assert.match(a, /\*\*Step 2: Add Core Dependencies\*\*\n\n```bash\nnpm install zustand @supabase\/supabase-js\nnpm install -D @types\/node\n```/);
  assert.match(a, /```bash\nnpx create-next-app@latest motion-slc/);
  assert.ok(!/^bash$/m.test(a) && !/Copy to clipboard/.test(a));
});
test('htmlToMd: Claude code-block variant seen live (caption label div before <pre>)', () => {
  const { document: d } = parseHTML('<div class="standard-markdown"><p>Setup:</p><div role="group" aria-label="bash code"><div><button aria-label="Copy to clipboard">c</button><span role="status" class="sr-only"></span></div><div class="text-secondary text-caption-regular">bash</div><div class="overflow-x-auto"><pre class="code-block__code"><span data-copy-unwrap=""><code class="language-bash">tailscale up\n</code></span></pre></div></div></div>');
  assert.equal(CA.htmlToMd(d.querySelector('div')), 'Setup:\n\n```bash\ntailscale up\n```');
});
test('ChatGPT parser: Dec 2026 logged-in layout (data-conversation-role, GPT path)', () => {
  const r = CA.parsers.chatgpt.parse(doc('chatgpt-dec26.html'), 'https://chatgpt.com/g/g-pIDhiring/c/69734757-b228-838c-aede-bbf74a03e150');
  assert.equal(r.convId, '69734757-b228-838c-aede-bbf74a03e150'); assert.equal(r.title, 'Hiring plan');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(r.messages[0].text, 'How many interviews per hire?');
  assert.match(r.messages[1].text, /Usually \*\*4 to 6\*\*\./); assert.match(r.messages[1].text, /- screen\n- onsite/);
  assert.ok(!r.messages[1].text.includes('Copy'));
  assert.equal(r.messages[3].text, 'About 10.');
});
test('ChatGPT parser: Dec 2026 layout without role attributes (markers only)', () => {
  const r = CA.parsers.chatgpt.parse(doc('chatgpt-dec26-norole.html'), 'https://chatgpt.com/c/69734757-b228-838c-aede-bbf74a03e150');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.match(r.messages[1].text, /Usually \*\*4 to 6\*\*\./); assert.equal(r.messages[3].text, 'About 10.');
});
test('ChatGPT parser: the real logged-in Dec 2026 shape (role on an empty sr-only h4 next to the bubble)', () => {
  const r = CA.parsers.chatgpt.parse(doc('chatgpt-dec26-h4.html'), 'https://chatgpt.com/c/69734757-b228-838c-aede-bbf74a03e150');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(r.messages[0].text, 'How many interviews per hire?');
  assert.match(r.messages[1].text, /Usually \*\*4 to 6\*\*\./); assert.ok(!/said:|Copy/.test(r.messages.map(m => m.text).join(' ')));
  assert.equal(r.messages[3].text, 'About 10.');
});

// ---- 0.2.0: long ChatGPT chats are virtualized (only on-screen turns are in the page): captures merge by position.
const M = (role, text, key) => (key ? { role, text, key } : { role, text });
const chat = n => Array.from({ length: n }, (_, i) => M(i % 2 ? 'assistant' : 'user', `message number ${i} with enough words in it to be real`, `t${i >> 1}:${i % 2 ? 'assistant' : 'user'}`));
const noKeys = ms => ms.map(({ role, text }) => ({ role, text }));
for (const [label, prep] of [['turn keys', x => x], ['no keys (text only)', noKeys]]) {
  test(`merge (${label}): scrolling a virtualized chat grows the stored chat and never shrinks it`, () => {
    const all = prep(chat(20)); const cap = ms => ({ assistant: 'chatgpt', convId: 'c1', url: 'https://chatgpt.com/c/c1', title: 'Long', messages: ms });
    let rec = CA.mergeCapture(null, cap(all.slice(12, 20)), 1);          // opened at the bottom
    rec = CA.mergeCapture(rec, cap(all.slice(6, 14)), 2) || rec;          // scrolled up: earlier turns appear
    assert.equal(rec.messages.length, 14); assert.deepEqual(rec.messages, all.slice(6, 20));
    rec = CA.mergeCapture(rec, cap(all.slice(0, 8)), 3) || rec;           // to the top
    assert.deepEqual(rec.messages, all);
    assert.equal(CA.mergeCapture(rec, cap(all.slice(8, 12)), 4), null);  // a middle window: nothing to write
    assert.equal(CA.mergeCapture(rec, cap(all.slice(0, 6)), 5), null);   // back at the top: still 20
    const more = prep([...chat(22)]);                                      // a new turn at the bottom, only the end on screen
    rec = CA.mergeCapture(rec, cap(more.slice(14, 22)), 6);
    assert.deepEqual(rec.messages, more);
  });
}
test('merge: a streaming reply in a virtualized window replaces the stored partial reply', () => {
  const all = chat(10); const old = { messages: all.slice(0, 9).concat([M('assistant', 'Draft **par', 't4:assistant')]) };
  const cap = { assistant: 'chatgpt', convId: 'c1', title: '', messages: all.slice(6, 10) };
  const r = CA.mergeMessages(old.messages, cap.messages);
  assert.equal(r.length, 10); assert.equal(r[9].text, all[9].text);
  // no keys: the last stored reply is matched by its role even if the rendered text changed shape
  const r2 = CA.mergeMessages(noKeys(old.messages), noKeys(all.slice(6, 10)));
  assert.equal(r2.length, 10); assert.equal(r2[9].text, all[9].text);
});
test('merge: repeated short prompts ("continue") do not misalign windows', () => {
  const ms = [M('user', 'continue'), M('assistant', 'part one of the long answer, quite long'), M('user', 'continue'), M('assistant', 'part two of the long answer, quite long')];
  const next = [M('user', 'continue'), M('assistant', 'part two of the long answer, quite long'), M('user', 'continue'), M('assistant', 'part three of the long answer, quite long')];
  assert.deepEqual(CA.mergeMessages(ms, next).map(m => m.text.slice(5, 9)), ['nue', 'one ', 'nue', 'two ', 'nue', 'thre']);
});
test('merge: no overlap or an edited prompt falls back to the longer list (never shrinks)', () => {
  const a = chat(6), b = noKeys(chat(6)).map(m => ({ ...m, text: m.text.replace('number', 'nr') }));
  assert.deepEqual(CA.mergeMessages(noKeys(a), b.slice(0, 3)), noKeys(a));
  assert.deepEqual(CA.mergeMessages(noKeys(a).slice(0, 2), b), b);
});
test('ChatGPT parser: turn keys from data-turn-key, and two scroll windows of one page merge into the whole chat', () => {
  const r = CA.parsers.chatgpt.parse(doc('chatgpt-dec26-h4.html'), 'https://chatgpt.com/c/69734757-b228-838c-aede-bbf74a03e150');
  assert.deepEqual(r.messages.map(m => m.key), ['t1:user', 't1:assistant', 't2:user', 't2:assistant']);
  const turn = i => `<div data-virtualized-turn data-turn-key="k${i}"><h4 data-conversation-role="user"></h4><div data-user-message-bubble>question ${i}</div>` +
    `<h4 data-conversation-role="assistant"></h4><div data-chatgpt-assistant-response><div data-response-body><p>answer ${i}</p></div></div></div>`;
  const page = (from, to) => parseHTML(`<html><head><title>Long - ChatGPT</title></head><body><main>${Array.from({ length: to - from }, (_, i) => turn(from + i)).join('')}</main></body></html>`).document;
  const url = 'https://chatgpt.com/c/69734757-b228-838c-aede-bbf74a03e150';
  let rec = CA.mergeCapture(null, CA.parsePage(page(30, 40), url), 1);
  for (const [a, b] of [[22, 32], [12, 24], [0, 14], [5, 9]]) rec = CA.mergeCapture(rec, CA.parsePage(page(a, b), url), 2) || rec;
  assert.equal(rec.messages.length, 80);
  assert.deepEqual(rec.messages.filter(m => m.role === 'user').map(m => m.text), Array.from({ length: 40 }, (_, i) => `question ${i}`));
  assert.ok(!CA.toMarkdown(rec).includes('k3:'), 'keys never reach the Markdown');
});

test('public shared chats are saved too, under share-<id>, linking back to the share page', () => {
  const cases = [
    ['chatgpt', 'chatgpt-share-code.html', 'https://chatgpt.com/share/6b22e5b4-2a58-83ed-91be-4444a5280c13'],
    ['claude', 'claude-share-lock.html', 'https://claude.ai/share/39946df9-7dda-4cd7-9cc3-209f0ff742a2'],
    ['gemini', 'gemini-share-rfid.html', 'https://gemini.google.com/share/0d59863c1d9d'],
  ];
  for (const [site, file, url] of cases) {
    const r = CA.parsers[site].parse(live(file), url);
    assert.ok(r, site); assert.equal(r.convId, 'share-' + url.split('/').pop(), site); assert.equal(r.url, url, site);
    assert.ok(r.messages.length >= 2 && r.title, site);
    assert.equal(CA.parserFor(url), CA.parsers[site]);
  }
  // app chat ids unchanged
  assert.equal(CA.parsers.chatgpt.convId('https://chatgpt.com/g/g-abc/c/69734757-b228-838c-aede-bbf74a03e150'), '69734757-b228-838c-aede-bbf74a03e150');
  assert.equal(CA.parsers.claude.url('39946df9-7dda-4cd7-9cc3-209f0ff742a2'), 'https://claude.ai/chat/39946df9-7dda-4cd7-9cc3-209f0ff742a2');
  assert.equal(CA.parsers.gemini.convId('https://gemini.google.com/app/8c88c9c5dc150000'), '8c88c9c5dc150000');
});
