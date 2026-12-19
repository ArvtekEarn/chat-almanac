"""Toolbar/store icons (16/32/48/128 px): indigo rounded square, white speech bubble with text lines (a chat 'almanac')."""
import sys
from PIL import Image, ImageDraw
def icon(s):
    S = 512; im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=110, fill=(59, 91, 219))
    d.rounded_rectangle([96, 110, 416, 350], radius=56, fill='white')
    d.polygon([(150, 330), (150, 420), (240, 340)], fill='white')
    for i, w in enumerate((240, 200, 150)):
        y = 165 + i * 55; d.rounded_rectangle([146, y, 146 + w, y + 26], radius=13, fill=(59, 91, 219))
    return im.resize((s, s), Image.LANCZOS)
out = sys.argv[1]
for s in (16, 32, 48, 128): icon(s).save(f'{out}/{s}.png')
