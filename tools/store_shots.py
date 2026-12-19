"""Store images from the real extension: fresh profile, demo data imported, side panel captured at 2x,
then composed into 1280x800 screenshots and a 440x280 promo tile (store/).
Run: python3 tools/store_shots.py"""
import asyncio, os, pathlib, tempfile, shutil, sys
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw, ImageFont
ROOT = pathlib.Path(__file__).resolve().parent.parent; EXT = str(ROOT / 'extension'); OUT = ROOT / 'store'
CHROME = os.environ.get('CHROME', os.path.expanduser('~/.cache/cft/chrome-linux64/chrome'))
FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'; BOLD = FONT.replace('Regular', 'Bold')

async def capture(tmp):
    ud = tempfile.mkdtemp()
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(ud, executable_path=CHROME, headless=True, device_scale_factor=2,
            args=['--headless=new', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-sandbox'])
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker'); ext = sw.url.split('/')[2]
        pg = await ctx.new_page(); await pg.set_viewport_size({'width': 400, 'height': 760})
        await pg.goto(f'chrome-extension://{ext}/panel.html'); await pg.wait_for_selector('#empty:not([hidden])')
        await pg.screenshot(path=f'{tmp}/empty.png')
        await pg.set_input_files('#file', str(ROOT / 'tests/fixtures/demo-backup.json')); await pg.wait_for_selector('#list .item')
        await pg.wait_for_timeout(3800)  # toast gone
        await pg.screenshot(path=f'{tmp}/list.png')
        await pg.fill('#q', 'plan'); await pg.wait_for_timeout(400); await pg.screenshot(path=f'{tmp}/search.png')
        await pg.fill('#q', ''); await pg.click('.chip:has-text("Learning")'); await pg.wait_for_timeout(200)
        await pg.click('.item:has-text("Rust lifetimes") .title'); await pg.wait_for_timeout(300); await pg.screenshot(path=f'{tmp}/detail.png')
        await ctx.close()
    shutil.rmtree(ud, ignore_errors=True)

def compose(tmp):
    W, H = 1280, 800; acc = (59, 91, 219)
    shots = [('list.png', 'All your AI chats in one private library', ['ChatGPT, Claude and Gemini, side by side', 'Saved as you read them, in this browser only', 'No account. No server. No analytics.']),
             ('search.png', 'One search box for every assistant', ['Full-text search across all your chats', 'Filter by assistant, folder or tag', 'Works offline: your data never leaves the browser']),
             ('detail.png', 'Folders, tags and clean Markdown export', ['Same folders and tags on all three assistants', 'Export one chat to .md, or everything as a ZIP', 'Frontmatter ready for Obsidian and Notion'])]
    big, mid, small = ImageFont.truetype(BOLD, 44), ImageFont.truetype(FONT, 26), ImageFont.truetype(BOLD, 20)
    for i, (f, head, lines) in enumerate(shots, 1):
        im = Image.new('RGB', (W, H), (246, 244, 239)); d = ImageDraw.Draw(im)
        panel = Image.open(f'{tmp}/{f}').convert('RGB').resize((420, 798), Image.LANCZOS)
        x0 = W - 420 - 70; d.rounded_rectangle([x0 - 8, -10, x0 + 428, H + 10], radius=16, fill=(210, 206, 198)); im.paste(panel, (x0, 1))
        d.text((80, 90), 'Chat Almanac', font=small, fill=acc)
        y = 140
        for part in wrap(head, big, 640, d): d.text((80, y), part, font=big, fill=(29, 29, 31)); y += 56
        y += 30
        for l in lines: d.ellipse([80, y + 10, 92, y + 22], fill=acc); d.text((108, y), l, font=mid, fill=(60, 60, 66)); y += 50
        d.text((80, H - 80), 'for ChatGPT, Claude & Gemini  ·  100% local', font=ImageFont.truetype(FONT, 20), fill=(107, 107, 112))
        im.save(OUT / f'screenshot-{i}.png')
    tile = Image.new('RGB', (440, 280), acc); d = ImageDraw.Draw(tile)
    icon = Image.open(ROOT / 'extension/icons/128.png').convert('RGBA').resize((84, 84)); tile.paste(icon, (32, 40), icon)
    d.text((132, 52), 'Chat Almanac', font=ImageFont.truetype(BOLD, 34), fill='white')
    d.text((132, 96), 'private search & folders', font=ImageFont.truetype(FONT, 19), fill=(225, 230, 255))
    d.text((32, 160), 'ChatGPT · Claude · Gemini', font=ImageFont.truetype(BOLD, 24), fill='white')
    d.text((32, 200), 'One search box. Markdown export.\n100% local: no account, no server.', font=ImageFont.truetype(FONT, 18), fill=(225, 230, 255), spacing=6)
    tile.save(OUT / 'promo-tile-440x280.png')
    Image.open(ROOT / 'extension/icons/128.png').save(OUT / 'store-icon-128.png')

def wrap(text, font, width, d):
    out, cur = [], ''
    for w in text.split():
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=font) > width and cur: out.append(cur); cur = w
        else: cur = t
    return out + [cur]

tmp = tempfile.mkdtemp(); asyncio.run(capture(tmp)); compose(tmp); shutil.copy(f'{tmp}/empty.png', OUT / 'panel-empty-state.png'); print('store images written')
