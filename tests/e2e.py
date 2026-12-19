"""End-to-end in real Chrome (Chrome for Testing, full build: the headless shell can't load extensions).
claude.ai, chatgpt.com and gemini.google.com are mapped to a local HTTPS server that serves the hand-written fixtures,
so the real manifest's content-script matches are exercised. Checks: capture from all three sites, a streamed
reply updates the stored chat, panel search, folder + tag, Markdown/ZIP export, backup, import, pause setting.
Run: CHROME=~/.cache/cft/chrome-linux64/chrome python3 tests/e2e.py"""
import asyncio, os, sys, ssl, json, tempfile, threading, http.server, pathlib, subprocess, zipfile, io, shutil
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = str(ROOT / 'extension'); FX = ROOT / 'tests' / 'fixtures'
CHROME = os.environ.get('CHROME', os.path.expanduser('~/.cache/cft/chrome-linux64/chrome'))
PAGES = {'claude.ai': 'claude.html', 'chatgpt.com': 'chatgpt.html', 'gemini.google.com': 'gemini.html'}
# Live shared-chat pages (captured 19 Dec 2026) served at chat URLs, and one broken page (a "future layout").
LIVE = {'/c/6b22e5b4-2a58-83ed-91be-4444a5280c13': 'live/chatgpt-share-code.html',
        '/chat/769f5a96-b558-4401-a92c-09876cc39bc5': 'live/claude-share-code.html',
        '/app/8c88c9c5dc150000': 'live/gemini-share-code.html'}
BROKEN = '/c/dead0000-0000-4000-8000-00000000beef'

def serve():
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            host = (self.headers.get('Host') or '').split(':')[0]
            path = self.path.split('?')[0]
            f = LIVE.get(path) or PAGES.get(host)
            body = (FX / f).read_bytes() if f else b'no'
            if path == BROKEN: body = (FX / LIVE['/c/6b22e5b4-2a58-83ed-91be-4444a5280c13']).read_bytes().replace(b'data-message-role=', b'data-x-role=').replace(b'data-user-message', b'data-x-user')
            self.send_response(200 if f else 404); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.end_headers(); self.wfile.write(body)
    d = tempfile.mkdtemp()
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test', '-keyout', f'{d}/k.pem', '-out', f'{d}/c.pem'], check=True, capture_output=True)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(f'{d}/c.pem', f'{d}/k.pem')
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

async def until(page, expr, tries=100):
    for _ in range(tries):
        if await page.evaluate("() => { try { return !!(" + expr + "); } catch (e) { return false; } }"): return
        await asyncio.sleep(0.1)
    raise AssertionError('timed out: ' + expr)

async def main(shots):
    srv = serve(); port = srv.server_port
    rules = ','.join(f'MAP {h} 127.0.0.1:{port}' for h in PAGES)
    ud = tempfile.mkdtemp()
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(ud, executable_path=CHROME, headless=True, accept_downloads=True, viewport={'width': 1280, 'height': 800},
            args=['--headless=new', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', f'--host-resolver-rules={rules}', '--ignore-certificate-errors', '--no-sandbox'])
        try:
            await run(ctx, shots)
        finally:
            await ctx.close()
    shutil.rmtree(ud, ignore_errors=True)
    print('e2e OK')

async def run(ctx, shots):
    sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
    ext = sw.url.split('/')[2]
    count = lambda: sw.evaluate("async () => (await CA.db.all()).length")
    async def wait_count(n):
        for _ in range(100):
            if await count() >= n: return
            await asyncio.sleep(0.1)
        raise AssertionError(f'expected {n} chats, have {await count()}')
    # 1. capture on the three sites
    urls = ['https://chatgpt.com/c/6760a1b2-0c3d-8000-9e4f-123456789abc', 'https://claude.ai/chat/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b', 'https://gemini.google.com/app/a1b2c3d4e5f60718']
    pages = []
    for i, u in enumerate(urls):
        pg = await ctx.new_page(); await pg.goto(u); pages.append(pg); await wait_count(i + 1)
    chats = await sw.evaluate("async () => (await CA.db.all())")
    by = {c['assistant']: c for c in chats}
    assert by['chatgpt']['title'] == 'Sourdough hydration math' and len(by['chatgpt']['messages']) == 4, by['chatgpt']
    assert '```python' in by['chatgpt']['messages'][1]['text']
    assert by['claude']['title'] == 'Rust lifetimes explained' and by['gemini']['title'] == 'Trip plan Ghent weekend'
    print('capture: 3 sites OK')
    # 2. a reply streams in -> stored chat updated, no duplicate
    await pages[1].evaluate("""() => { const d = document.createElement('div'); d.innerHTML = '<div data-testid="user-message"><p>One more?</p></div><div class="font-claude-response"><p>Sure: <strong>done</strong>.</p></div>';
      document.querySelector('.flex-1').append(d); }""")
    for _ in range(60):
        c = await sw.evaluate("async () => (await CA.db.get('claude:0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b')).messages.length")
        if c == 6: break
        await asyncio.sleep(0.1)
    assert c == 6, c; assert await count() == 3
    print('streaming update OK')
    # 3. panel: search, folder, tag, export
    panel = await ctx.new_page(); await panel.goto(f'chrome-extension://{ext}/panel.html?tab')
    await until(panel, "document.getElementById('count').textContent.startsWith('3 of 3')")
    await panel.fill('#q', 'lifetim'); await until(panel, "document.querySelectorAll('#list .item').length === 1")
    assert 'Rust lifetimes' in await panel.text_content('#list .item .title')
    await panel.fill('#q', 'hydration python'); await until(panel, "document.querySelector('#list .item .title')?.textContent.includes('Sourdough')")
    await panel.fill('#q', ''); await until(panel, "document.querySelectorAll('#list .item').length === 3")
    panel.once('dialog', lambda d: None)
    await panel.click('.chip.add'); await panel.fill('#dlgIn', 'Kitchen'); await panel.click('#dlgOk')
    await panel.wait_for_selector('.chip:has-text("Kitchen")')
    await panel.click('.item:has-text("Sourdough") .title'); await panel.wait_for_selector('.item.open .detail')
    await panel.select_option('.item.open .detail select', label='Kitchen')
    await until(panel, "document.querySelector('.item.open .meta')?.textContent.includes('Kitchen')")
    await panel.fill('.item.open .detail input', 'bread, Baking'); await panel.press('.item.open .detail input', 'Tab')
    await until(panel, "document.querySelector('.item.open .meta')?.textContent.includes('#baking')")
    async with panel.expect_download() as dl: await panel.click('.item.open .detail button:has-text("Export .md")')
    md = open(await (await dl.value).path(), encoding='utf8').read()
    assert md.startswith('---\ntitle: "Sourdough hydration math"\nassistant: ChatGPT\n') and 'folder: "Kitchen"' in md and '  - "baking"' in md and '## ChatGPT' in md, md[:400]
    assert (await dl.value).suggested_filename == 'Sourdough hydration math.md'
    async with panel.expect_download() as dl: await panel.click('#exportAll')
    z = zipfile.ZipFile(await (await dl.value).path()); names = sorted(z.namelist())
    assert names == ['Kitchen/Sourdough hydration math.md', 'Unfiled/Rust lifetimes explained.md', 'Unfiled/Trip plan Ghent weekend.md'], names
    assert z.testzip() is None
    print('panel: search, folder, tags, .md and .zip export OK')
    # 4. backup -> wipe -> import backup, then import the demo backup and the official exports
    async with panel.expect_download() as dl: await panel.click('#backup')
    backup = await (await dl.value).path()
    await panel.click('summary'); await panel.click('#wipe'); await panel.click('#wipe')
    await until(panel, "document.getElementById('count').textContent.startsWith('0 of 0')")
    await panel.set_input_files('#file', backup)
    await until(panel, "document.getElementById('count').textContent.startsWith('3 of 3')")
    assert 'Kitchen' in await panel.text_content('#folders')
    for f, n in [('chatgpt-export.json', 4), ('claude-export.json', 5), ('demo-backup.json', 17)]:
        await panel.set_input_files('#file', str(FX / f))
        await until(panel, f"document.getElementById('count').textContent.startsWith('{n} of {n}')")
    print('backup / wipe / import (backup, ChatGPT export, Claude export) OK')
    # 5. filters and bulk: assistant filter, select all, bulk tag
    await panel.select_option('#fAssistant', 'gemini'); await until(panel, "document.getElementById('count').textContent.startsWith('4 of 17')")
    await panel.check('#selAll'); await panel.fill('#bulkTag', 'g'); await panel.press('#bulkTag', 'Enter')
    await panel.select_option('#fAssistant', ''); await panel.select_option('#fTag', 'g')
    await until(panel, "document.getElementById('count').textContent.startsWith('4 of 17')")
    await panel.select_option('#fTag', ''); await panel.click('#bulkClear')
    print('filters and bulk tag OK')
    # 6. pause capture for ChatGPT: a new ChatGPT chat is not stored
    await panel.uncheck('[data-cap="chatgpt"]'); await asyncio.sleep(0.3)
    pg = await ctx.new_page(); await pg.goto('https://chatgpt.com/c/ffff0000-1111-2222-3333-444455556666'); await asyncio.sleep(2.5)
    assert await count() == 17, 'paused site was captured'
    await panel.check('[data-cap="chatgpt"]'); await pg.reload(); await wait_count(18)
    print('pause setting OK')
    # 7. live shared-chat markup (Dec 2026) captured on the three sites
    for i, path in enumerate(LIVE):
        host = 'chatgpt.com' if path.startswith('/c/') else 'claude.ai' if path.startswith('/chat/') else 'gemini.google.com'
        pg = await ctx.new_page(); await pg.goto(f'https://{host}{path}'); await wait_count(19 + i)
    chats = {c['title']: c for c in await sw.evaluate("async () => (await CA.db.all())")}
    for t, n, code in [('Assemblaggio mecha modulare', 4, '```json'), ('SLC Motion Clone Project', 4, '```bash'), ('オンライン対戦バグ修正報告', 2, '```javascript')]:
        assert t in chats and len(chats[t]['messages']) == n, (t, chats.get(t))
        assert code in '\n'.join(m['text'] for m in chats[t]['messages']), t
    print('live markup: ChatGPT, Claude, Gemini captured OK')
    # 8. an unreadable chat page: banner with a copyable report in the panel, cleared by the next good capture
    bad = await ctx.new_page(); await bad.goto('https://chatgpt.com' + BROKEN)
    for _ in range(150):
        f = await sw.evaluate("async () => await CA.db.meta('lastFailure', null)")
        if f: break
        await asyncio.sleep(0.1)
    assert f and f['site'] == 'chatgpt' and f['messages'] == 0 and f['counts']['[data-message-role]'] == 0, f
    await until(panel, "!document.getElementById('fail').hidden")
    assert "Couldn't read your ChatGPT chat." in await panel.text_content('#failMsg')
    rep = await panel.text_content('#failText')
    assert rep.startswith("Chat Almanac ") and "couldn't read a ChatGPT chat" in rep.split("\n")[0] and 'mecha' not in rep and 'dead0000' not in rep, rep
    assert await count() == 21
    if shots: await panel.screenshot(path='/tmp/ca-fail-banner.png')
    await pages[0].reload()  # a good ChatGPT capture clears the failure
    for _ in range(60):
        if not await sw.evaluate("async () => await CA.db.meta('lastFailure', null)"): break
        await asyncio.sleep(0.1)
    # same chat, nothing new: store() still clears the failure before merging
    await until(panel, "document.getElementById('fail').hidden")
    print('unreadable page: failure banner + report, cleared on next capture OK')

asyncio.run(main('--shots' in sys.argv))
