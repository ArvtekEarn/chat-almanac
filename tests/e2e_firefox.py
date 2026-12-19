"""End-to-end in real Firefox with the Firefox zip from build.sh, loaded as a temporary add-on through Firefox's remote
debugging protocol (what `web-ext run` and about:debugging do). Plain Firefox, no Playwright: Playwright's Firefox driver
can't see moz-extension:// pages and swallows their downloads, so the browser is driven from the add-on itself (tabs it
opens, JS run in its background page and library tab over the debugging protocol), and downloads are read from disk.
claude.ai, chatgpt.com and gemini.google.com go through a local proxy to a local HTTPS server (its test CA is imported into
the profile with certutil) serving the fixtures, so the real manifest's content-script matches and permissions are exercised.
Checks: install, capture on ChatGPT (old layout and the logged-in Dec 2026 layouts), Claude and Gemini, streamed reply update,
host permissions granted, sidebar manifest, the library (panel.html) with search, folder, tags, .md and .zip export saved by
Firefox, backup / wipe / import, filters and bulk tag, pause, live shared-chat markup, and with --live one real public share.
Needs: a Firefox >= 142 binary ($FIREFOX; default Playwright's, `python3 -m playwright install firefox`) and NSS certutil
($CERTUTIL or on PATH; Debian package libnss3-tools).
Run: python3 tests/e2e_firefox.py [--live] [--zip dist/chat-almanac-firefox-X.zip]"""
import asyncio, os, sys, ssl, json, tempfile, threading, http.server, pathlib, subprocess, zipfile, socket, shutil, select, time, glob
ROOT = pathlib.Path(__file__).resolve().parent.parent
FX = ROOT / 'tests' / 'fixtures'
VERSION = json.loads((ROOT / 'extension' / 'manifest.json').read_text())['version']
ZIP = sys.argv[sys.argv.index('--zip') + 1] if '--zip' in sys.argv else str(ROOT / 'dist' / f'chat-almanac-firefox-{VERSION}.zip')
ADDON_ID = "chat-almanac@arvtekearn"
PAGES = {'claude.ai': 'claude.html', 'chatgpt.com': 'chatgpt.html', 'gemini.google.com': 'gemini.html'}
# Path-specific fixtures: the logged-in ChatGPT Dec 2026 layouts, and live shared-chat markup served at chat URLs.
PATHS = {'/c/69734757-b228-838c-aede-bbf74a03e150': 'chatgpt-dec26-h4.html',
         '/g/g-pIDhiring/c/69734757-b228-838c-aede-bbf74a03e151': 'chatgpt-dec26.html',
         '/c/69734757-b228-838c-aede-bbf74a03e152': 'chatgpt-dec26-norole.html',
         '/c/6b22e5b4-2a58-83ed-91be-4444a5280c13': 'live/chatgpt-share-code.html',
         '/chat/769f5a96-b558-4401-a92c-09876cc39bc5': 'live/claude-share-code.html',
         '/app/8c88c9c5dc150000': 'live/gemini-share-code.html'}
BROKEN = '/c/dead0000-0000-4000-8000-00000000beef'  # the share markup with its role attributes renamed: a "future layout"
LIVE_SHARE = 'https://chatgpt.com/share/6b22e5b4-2a58-83ed-91be-4444a5280c13'
LOCAL = {'on': True, 'tunnels': []}  # the proxy tunnels the three hosts to the fixture server while on; to the real sites when off

CERTS = tempfile.mkdtemp()
def make_certs(d):
    """A throwaway CA (imported into the test profile) and a leaf for the three chat hosts."""
    run = lambda *a: subprocess.run(a, check=True, capture_output=True, cwd=d)
    run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Chat Almanac test CA', '-keyout', 'ca.key', '-out', 'ca.pem',
        '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign')
    run('openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=chatgpt.com', '-keyout', 'k.pem', '-out', 'r.csr')
    open(f'{d}/ext.cnf', 'w').write('subjectAltName=' + ','.join('DNS:' + h for h in PAGES) + '\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n')
    run('openssl', 'x509', '-req', '-in', 'r.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-out', 'leaf.pem', '-extfile', 'ext.cnf')
    open(f'{d}/c.pem', 'w').write(open(f'{d}/leaf.pem').read() + open(f'{d}/ca.pem').read())

def fixture_server():
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            host = (self.headers.get('Host') or '').split(':')[0]
            f = PATHS.get(self.path.split('?')[0]) or PAGES.get(host)
            body = (FX / f).read_bytes() if f else b'no'
            if self.path.split('?')[0] == BROKEN: f = 'x'; body = (FX / PATHS['/c/6b22e5b4-2a58-83ed-91be-4444a5280c13']).read_bytes().replace(b'data-message-role=', b'data-x-role=').replace(b'data-user-message', b'data-x-user')
            self.send_response(200 if f else 404); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.end_headers(); self.wfile.write(body)
    d = CERTS
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(f'{d}/c.pem', f'{d}/k.pem')
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

def connect_proxy(fixture_port):
    """HTTP CONNECT proxy: the three chat hosts go to the fixture server (while LOCAL is on), anything else to the internet."""
    def pipe(a, b):
        try:
            while True:
                r, _, _ = select.select([a, b], [], [], 60)
                if not r: break
                for s in r:
                    data = s.recv(65536)
                    if not data: return
                    (b if s is a else a).sendall(data)
        except OSError: pass
        finally: a.close(); b.close()
    def handle(c):
        try:
            head = b''
            while b'\r\n\r\n' not in head:
                chunk = c.recv(4096)
                if not chunk: c.close(); return
                head += chunk
            line = head.split(b'\r\n')[0].decode()
            method, target, _ = line.split(' ')
            if method != 'CONNECT': c.sendall(b'HTTP/1.1 405 No\r\n\r\n'); c.close(); return
            host, port = target.rsplit(':', 1)
            local = LOCAL['on'] and host in PAGES
            up = socket.create_connection(('127.0.0.1', fixture_port) if local else (host, int(port)), timeout=20)
            if local: LOCAL['tunnels'] += [c, up]
            c.sendall(b'HTTP/1.1 200 Connection established\r\n\r\n')
            pipe(c, up)
        except Exception: c.close()
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', 0)); s.listen(64)
    def loop():
        while True:
            c, _ = s.accept(); threading.Thread(target=handle, args=(c,), daemon=True).start()
    threading.Thread(target=loop, daemon=True).start()
    return s.getsockname()[1]


class RDP:
    """Firefox remote debugging protocol (what about:debugging and web-ext use). Packets are `length:json`.
    Used to install the zip as a temporary add-on and to run JS in the add-on's own pages: Playwright's Firefox
    can't open or see moz-extension:// pages, so the background page and the library tab are driven from here."""
    def __init__(self, port):
        for _ in range(100):
            try: self.s = socket.create_connection(('127.0.0.1', port), timeout=30); break
            except OSError: time.sleep(0.1)
        else: raise RuntimeError('no Firefox debugger server')
        self.buf = b''; self.targets = {}; self.recv()
    def recv(self, timeout=30):
        self.s.settimeout(timeout)
        while True:
            if b':' in self.buf:
                n, rest = self.buf.split(b':', 1)
                if len(rest) >= int(n):
                    self.buf = rest[int(n):]; m = json.loads(rest[:int(n)])
                    if m.get('type') == 'target-available-form': self.targets[m['target'].get('url') or ''] = m['target']['consoleActor']
                    return m
            self.buf += self.s.recv(1 << 20)
    def send(self, o): d = json.dumps(o).encode(); self.s.sendall(str(len(d)).encode() + b':' + d)
    def req(self, to, typ, **kw):
        self.send({'to': to, 'type': typ, **kw})
        while True:
            m = self.recv()
            if typ == 'evaluateJSAsync':
                if m.get('type') == 'evaluationResult': return m
            elif m.get('from') == to and m.get('type') in (None, typ) and m.get('type') != 'target-available-form': return m
    def target(self, part, tries=100):
        for _ in range(tries):
            for u, a in self.targets.items():
                if part in u: return a
            try: self.recv(timeout=0.2)
            except socket.timeout: pass
        raise AssertionError(f'no add-on page {part}: {list(self.targets)}')
    def ev(self, actor, js):
        """Runs JS (top-level await allowed) in an add-on page; returns the JSON value of the last expression."""
        m = self.req(actor, 'evaluateJSAsync', text=f'(async () => {{ try {{ return JSON.stringify(await (async () => {{ {js} }})()) ?? "null"; }} catch (e) {{ return JSON.stringify({{ __error: String(e) }}); }} }})()', mapped={'await': True})
        if m.get('hasException'): raise AssertionError(f"JS error: {m.get('exceptionMessage')} in {js[:200]}")
        if 'result' not in m: raise AssertionError(f'no result: {m}')
        r = m['result']
        if isinstance(r, dict) and r.get('type') == 'longString':
            r = self.req(r['actor'], 'substring', start=0, end=r['length'])['substring']
        v = json.loads(r)
        if isinstance(v, dict) and '__error' in v: raise AssertionError(f"JS error: {v['__error']} in {js[:200]}")
        return v

async def until(rdp, actor, expr, tries=100):
    for _ in range(tries):
        if rdp.ev(actor, f"try {{ return !!({expr}); }} catch (e) {{ return false; }}"): return
        await asyncio.sleep(0.1)
    raise AssertionError('timed out: ' + expr)

RESULTS = []
def ok(name): RESULTS.append((name, 'PASS')); print('PASS', name, flush=True)

def find_firefox():
    if os.environ.get('FIREFOX'): return os.environ['FIREFOX']
    c = sorted(glob.glob(os.path.expanduser('~/.cache/ms-playwright/firefox-*/firefox/firefox')))
    return c[-1] if c else shutil.which('firefox')

def find_certutil():
    c = os.environ.get('CERTUTIL') or shutil.which('certutil')
    assert c, 'no certutil: set CERTUTIL (Debian: libnss3-tools)'
    return c

PREFS = {'devtools.debugger.remote-enabled': True, 'devtools.debugger.prompt-connection': False, 'devtools.chrome.enabled': True,
         'browser.download.folderList': 2, 'browser.download.useDownloadDir': True,
         'browser.download.always_ask_before_handling_new_types': False, 'browser.download.start_downloads_in_tmp_dir': False,
         'browser.shell.checkDefaultBrowser': False, 'browser.aboutwelcome.enabled': False, 'browser.startup.page': 0,
         'datareporting.policy.dataSubmissionEnabled': False, 'toolkit.telemetry.reportingpolicy.firstRun': False,
         'app.update.disabledForTesting': True, 'network.proxy.type': 1, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.no_proxies_on': '',
         'network.proxy.allow_hijacking_localhost': True, 'security.OCSP.enabled': 0, 'network.http.http3.enable': False}

async def main(live):
    assert os.path.exists(ZIP), f'{ZIP} missing: run ./build.sh'
    ff, certutil = find_firefox(), find_certutil()
    assert ff and os.path.exists(ff), 'no Firefox: set FIREFOX'
    make_certs(CERTS)
    xpi = os.path.join(tempfile.mkdtemp(), 'chat-almanac.xpi'); shutil.copy(ZIP, xpi)
    srv = fixture_server(); proxy = connect_proxy(srv.server_port)
    so = socket.socket(); so.bind(('127.0.0.1', 0)); rdp_port = so.getsockname()[1]; so.close()
    dl, profile = tempfile.mkdtemp(), tempfile.mkdtemp()
    prefs = {**PREFS, 'browser.download.dir': dl, 'network.proxy.ssl_port': proxy}
    open(f'{profile}/user.js', 'w').write(''.join(f'user_pref({json.dumps(k)}, {json.dumps(v)});\n' for k, v in prefs.items()))
    subprocess.run([certutil, '-N', '-d', f'sql:{profile}', '--empty-password'], check=True, capture_output=True)
    subprocess.run([certutil, '-A', '-n', 'chat-almanac-test-ca', '-t', 'C,,', '-i', f'{CERTS}/ca.pem', '-d', f'sql:{profile}'], check=True, capture_output=True)
    version = subprocess.run([ff, '--version'], capture_output=True, text=True).stdout.strip()
    log = open(os.path.join(profile, 'firefox.log'), 'w')
    proc = subprocess.Popen([ff, '-headless', '-no-remote', '-profile', profile, '-start-debugger-server', str(rdp_port)], stdout=log, stderr=log)
    try:
        rdp = RDP(rdp_port)
        root = rdp.req('root', 'getRoot')
        r = rdp.req(root['addonsActor'], 'installTemporaryAddon', addonPath=xpi)
        assert r.get('addon', {}).get('id') == ADDON_ID, r
        desc = [a for a in rdp.req('root', 'listAddons')['addons'] if a['id'] == ADDON_ID][0]
        assert not desc.get('warnings'), desc['warnings']
        ok(f'temporary add-on install ({os.path.basename(ZIP)}, {version})')
        watcher = rdp.req(desc['actor'], 'getWatcher')['actor']
        rdp.req(watcher, 'watchTargets', targetType='frame')
        await run(rdp, dl, live)
    finally:
        proc.kill(); proc.wait()
        shutil.rmtree(profile, ignore_errors=True)
    print('\n'.join(f'{s}  {n}' for n, s in RESULTS)); print('e2e firefox OK')

async def run(rdp, dl, live):
    bg = rdp.target('_generated_background_page.html')
    assert rdp.ev(bg, "return typeof CA.db.all") == 'function'
    count = lambda: rdp.ev(bg, "return (await CA.db.all()).length")
    open_tab = lambda url: rdp.ev(bg, f"return (await browser.tabs.create({{ url: {json.dumps(url)} }})).id")
    close_tab = lambda tid: rdp.ev(bg, f"await browser.tabs.remove({tid}); return 1")
    async def wait_count(n, tries=150):
        for _ in range(tries):
            if count() >= n: return
            await asyncio.sleep(0.1)
        raise AssertionError(f'expected {n} chats, have {count()}')
    # 0. Firefox MV3: host permissions must be granted (since Firefox 127 at install); without them no content script runs.
    assert rdp.ev(bg, "return await browser.permissions.contains({ origins: browser.runtime.getManifest().host_permissions })"), 'host permissions not granted'
    man = rdp.ev(bg, "return browser.runtime.getManifest()")
    assert man['sidebar_action']['default_panel'].endswith('/panel.html') and not man.get('side_panel') and man['background'].get('scripts'), man
    assert rdp.ev(bg, "return typeof browser.sidebarAction.toggle === 'function'")
    ok('host permissions granted; event page + sidebar_action manifest')
    # 1. capture on the three sites (the fixtures the Chrome e2e uses)
    urls = ['https://chatgpt.com/c/6760a1b2-0c3d-8000-9e4f-123456789abc', 'https://claude.ai/chat/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b', 'https://gemini.google.com/app/a1b2c3d4e5f60718']
    tabs = []
    for i, u in enumerate(urls):
        tabs.append(open_tab(u)); await wait_count(i + 1)
    by = {c['assistant']: c for c in rdp.ev(bg, "return await CA.db.all()")}
    assert by['chatgpt']['title'] == 'Sourdough hydration math' and len(by['chatgpt']['messages']) == 4, by['chatgpt']
    assert '```python' in by['chatgpt']['messages'][1]['text']
    assert by['claude']['title'] == 'Rust lifetimes explained' and by['gemini']['title'] == 'Trip plan Ghent weekend'
    ok('capture: ChatGPT, Claude, Gemini fixtures')
    # 2. a reply streams in -> stored chat updated, no duplicate
    rdp.ev(bg, f"""await browser.scripting.executeScript({{ target: {{ tabId: {tabs[1]} }}, func: () => {{ const d = document.createElement('div');
      d.innerHTML = '<div data-testid="user-message"><p>One more?</p></div><div class="font-claude-response"><p>Sure: <strong>done</strong>.</p></div>';
      document.querySelector('.flex-1').append(d); }} }}); return 1""")
    for _ in range(60):
        c = rdp.ev(bg, "return (await CA.db.get('claude:0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b')).messages.length")
        if c == 6: break
        await asyncio.sleep(0.1)
    assert c == 6, c; assert count() == 3
    ok('streaming reply updates the stored chat')
    # 3. ChatGPT logged-in Dec 2026 layouts (h4 role, custom GPT URL, no role attributes)
    convs = ['69734757-b228-838c-aede-bbf74a03e150', '69734757-b228-838c-aede-bbf74a03e151', '69734757-b228-838c-aede-bbf74a03e152']
    for i, (path, conv) in enumerate(zip(['/c/' + convs[0], '/g/g-pIDhiring/c/' + convs[1], '/c/' + convs[2]], convs)):
        t = open_tab('https://chatgpt.com' + path); await wait_count(4 + i)
        c = rdp.ev(bg, f"return await CA.db.get('chatgpt:{conv}')")
        assert c and [m['role'] for m in c['messages']] == ['user', 'assistant', 'user', 'assistant'], (path, c)
        assert c['messages'][0]['text'] == 'How many interviews per hire?' and '**4 to 6**' in c['messages'][1]['text'] and c['messages'][3]['text'] == 'About 10.', c
        assert not any('said:' in m['text'] or 'Copy' in m['text'] for m in c['messages']), c
        close_tab(t)
    ok('capture: ChatGPT logged-in Dec 2026 layouts (h4 role, /g/ GPT URL, no role attributes)')
    rdp.ev(bg, f"await CA.db.delMany({json.dumps(['chatgpt:' + c for c in convs])}); return 1")
    assert count() == 3
    # 4. the library. Firefox shows panel.html in the sidebar (sidebar_action); sidebarAction.open() needs a user click,
    # so the same page is opened in a tab, as the panel's ⤢ button does.
    open_tab('panel.html?tab')
    P = rdp.target('panel.html?tab')
    js = lambda code: rdp.ev(P, code)
    wait = lambda expr: until(rdp, P, expr)
    H = """const $ = s => document.querySelector(s); const fire = (el, t) => el.dispatchEvent(new Event(t, { bubbles: true }));
      const byText = (s, t) => [...document.querySelectorAll(s)].find(e => e.textContent.includes(t));"""
    await wait("document.getElementById('count').textContent.startsWith('3 of 3')")
    ok('library opens (panel.html, 3 of 3)')
    search = lambda q: js(H + f"const i = $('#q'); i.value = {json.dumps(q)}; fire(i, 'input'); return 1")
    search('lifetim'); await wait("document.querySelectorAll('#list .item').length === 1")
    assert 'Rust lifetimes' in js("return document.querySelector('#list .item .title').textContent")
    search('hydration python'); await wait("document.querySelector('#list .item .title')?.textContent.includes('Sourdough')")
    search(''); await wait("document.querySelectorAll('#list .item').length === 3")
    ok('search')
    js(H + "$('.chip.add').click(); return 1"); await wait("document.getElementById('dlgIn')")
    js(H + "$('#dlgIn').value = 'Kitchen'; fire($('#dlgIn'), 'input'); $('#dlgOk').click(); return 1")
    await wait("[...document.querySelectorAll('.chip')].some(c => c.textContent.includes('Kitchen'))")
    js(H + "byText('.item', 'Sourdough').querySelector('.title').click(); return 1"); await wait("document.querySelector('.item.open .detail')")
    js(H + "const s = $('.item.open .detail select'); s.value = [...s.options].find(o => o.textContent === 'Kitchen').value; fire(s, 'change'); return 1")
    await wait("document.querySelector('.item.open .meta')?.textContent.includes('Kitchen')")
    js(H + "const i = $('.item.open .detail input'); i.value = 'bread, Baking'; fire(i, 'change'); return 1")
    await wait("document.querySelector('.item.open .meta')?.textContent.includes('#baking')")
    ok('folder + tags')
    async def download(click_js, name_start):
        before = set(os.listdir(dl)); js(H + click_js + "; return 1")
        for _ in range(100):
            new = [f for f in set(os.listdir(dl)) - before if not f.endswith('.part')]
            if new and os.path.getsize(os.path.join(dl, new[0])) > 0:
                await asyncio.sleep(0.3); assert new[0].startswith(name_start), new; return os.path.join(dl, new[0])
            await asyncio.sleep(0.1)
        raise AssertionError(f'no download for {name_start}: {os.listdir(dl)}')
    f = await download("byText('.item.open .detail button', 'Export .md').click()", 'Sourdough hydration math')
    md = open(f, encoding='utf8').read()
    assert os.path.basename(f) == 'Sourdough hydration math.md', f
    assert md.startswith('---\ntitle: "Sourdough hydration math"\nassistant: ChatGPT\n') and 'folder: "Kitchen"' in md and '  - "baking"' in md and '## ChatGPT' in md, md[:400]
    ok('Markdown export (.md file saved by Firefox)')
    z = zipfile.ZipFile(await download("$('#exportAll').click()", 'chat-almanac-all-')); names = sorted(z.namelist())
    assert names == ['Kitchen/Sourdough hydration math.md', 'Unfiled/Rust lifetimes explained.md', 'Unfiled/Trip plan Ghent weekend.md'], names
    assert z.testzip() is None
    ok('ZIP export (all)')
    # 5. backup -> wipe -> import backup, then the official exports and the demo backup (file input fed through DataTransfer)
    backup = await download("$('#backup').click()", 'chat-almanac-backup-')
    assert len(json.load(open(backup, encoding='utf8'))['chats']) == 3
    js(H + "$('summary').click(); $('#wipe').click(); return 1"); await asyncio.sleep(0.2); js(H + "$('#wipe').click(); return 1")
    await wait("document.getElementById('count').textContent.startsWith('0 of 0')")
    def import_file(path):
        text = open(path, encoding='utf8').read()
        js(H + f"const dt = new DataTransfer(); dt.items.add(new File([{json.dumps(text)}], {json.dumps(os.path.basename(path))}, {{ type: 'application/json' }})); const i = $('#file'); i.files = dt.files; fire(i, 'change'); return 1")
    import_file(backup)
    await wait("document.getElementById('count').textContent.startsWith('3 of 3')")
    assert 'Kitchen' in js("return document.getElementById('folders').textContent")
    for f, n in [('chatgpt-export.json', 4), ('claude-export.json', 5), ('demo-backup.json', 17)]:
        import_file(str(FX / f)); await wait(f"document.getElementById('count').textContent.startsWith('{n} of {n}')")
    ok('backup / wipe / import (own backup, ChatGPT export, Claude export, demo backup)')
    # 6. filters and bulk tag
    js(H + "const s = $('#fAssistant'); s.value = 'gemini'; fire(s, 'change'); return 1"); await wait("document.getElementById('count').textContent.startsWith('4 of 17')")
    js(H + "const a = $('#selAll'); a.checked = true; fire(a, 'change'); const t = $('#bulkTag'); t.value = 'g'; fire(t, 'change'); return 1")
    js(H + "let s = $('#fAssistant'); s.value = ''; fire(s, 'change'); s = $('#fTag'); s.value = 'g'; fire(s, 'change'); return 1")
    await wait("document.getElementById('count').textContent.startsWith('4 of 17')")
    js(H + "const s = $('#fTag'); s.value = ''; fire(s, 'change'); $('#bulkClear').click(); return 1")
    ok('filters and bulk tag')
    # 7. pause capture for ChatGPT
    js(H + "const b = $('[data-cap=\"chatgpt\"]'); b.checked = false; fire(b, 'change'); return 1"); await asyncio.sleep(0.3)
    t = open_tab('https://chatgpt.com/c/ffff0000-1111-2222-3333-444455556666'); await asyncio.sleep(3)
    assert count() == 17, 'paused site was captured'
    js(H + "const b = $('[data-cap=\"chatgpt\"]'); b.checked = true; fire(b, 'change'); return 1"); await asyncio.sleep(0.3)
    rdp.ev(bg, f"await browser.tabs.reload({t}); return 1"); await wait_count(18)
    ok('pause setting')
    # 8. live shared-chat markup (Dec 2026) on the three hosts; the open library refreshes by itself
    for i, path in enumerate(['/c/6b22e5b4-2a58-83ed-91be-4444a5280c13', '/chat/769f5a96-b558-4401-a92c-09876cc39bc5', '/app/8c88c9c5dc150000']):
        host = 'chatgpt.com' if path.startswith('/c/') else 'claude.ai' if path.startswith('/chat/') else 'gemini.google.com'
        open_tab(f'https://{host}{path}'); await wait_count(19 + i)
    chats = {c['title']: c for c in rdp.ev(bg, "return await CA.db.all()")}
    for t, n, code in [('Assemblaggio mecha modulare', 4, '```json'), ('SLC Motion Clone Project', 4, '```bash'), ('オンライン対戦バグ修正報告', 2, '```javascript')]:
        assert t in chats and len(chats[t]['messages']) == n, (t, chats.get(t))
        assert code in '\n'.join(m['text'] for m in chats[t]['messages']), t
    ok('live shared-chat markup (fixtures): ChatGPT, Claude, Gemini')
    await wait("document.getElementById('count').textContent.startsWith('21 of 21')")
    ok('open library refreshes on new captures')
    # 9. an unreadable chat page: banner with a copyable report in the library, cleared by the next good capture
    t = open_tab('https://chatgpt.com' + BROKEN)
    for _ in range(200):
        f = rdp.ev(bg, "return await CA.db.meta('lastFailure', null)")
        if f: break
        await asyncio.sleep(0.1)
    assert f and f['site'] == 'chatgpt' and f['messages'] == 0 and f['counts']['[data-message-role]'] == 0, f
    await wait("!document.getElementById('fail').hidden")
    assert "Couldn't read your ChatGPT chat." in js("return document.getElementById('failMsg').textContent")
    rep = js("return document.getElementById('failText').textContent")
    assert rep.startswith('Chat Almanac ') and 'Firefox' in rep and 'mecha' not in rep and 'dead0000' not in rep, rep
    assert count() == 21
    rdp.ev(bg, f"await browser.tabs.reload({tabs[0]}); return 1")
    await wait("document.getElementById('fail').hidden")
    ok('unreadable page: failure banner + report, cleared on next capture')
    # 10. one real public ChatGPT share, over the internet
    if live:
        LOCAL['on'] = False
        for s in LOCAL['tunnels']:
            try: s.close()
            except OSError: pass
        t = open_tab(LIVE_SHARE)
        key = 'chatgpt:share-' + LIVE_SHARE.rsplit('/', 1)[1]
        c = None
        for _ in range(450):
            c = rdp.ev(bg, f"return await CA.db.get('{key}')")
            if c: break
            await asyncio.sleep(0.1)
        if not c:
            f = rdp.ev(bg, "return await CA.db.meta('lastFailure', null)")
            info = rdp.ev(bg, f"return (await browser.scripting.executeScript({{ target: {{ tabId: {t} }}, func: () => [document.title, location.href, document.body.innerText.slice(0, 300)] }}))[0].result")
            raise AssertionError(f'live share not captured; page {info}; lastFailure {f}')
        roles = [m['role'] for m in c['messages']]
        assert len(roles) >= 2 and roles[0] == 'user' and 'assistant' in roles and c['title'], c
        print(f'   live share: "{c["title"]}", {len(roles)} messages, roles {roles[:6]}', flush=True)
        ok('live public ChatGPT share captured (chatgpt.com/share/…)')

asyncio.run(main('--live' in sys.argv))
