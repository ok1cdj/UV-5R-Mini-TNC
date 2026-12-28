# SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
"""Draws the icon: a TNC's lamps over the two tones of Bell 202. Needs Pillow.   python3 tests/icon.py"""
import math
import os
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
N = 2048
LAMPS = '#54e08d', '#ff6250', '#ffb52e'
im = Image.new('RGB', (N, N), '#21383c')
glow = Image.new('RGB', (N, N), '#000000')
g = ImageDraw.Draw(glow)
for i, c in enumerate(LAMPS):
    x, y, r = N * (.31 + .19 * i), N * .34, N * .062
    g.ellipse((x - 1.5 * r, y - 1.5 * r, x + 1.5 * r, y + 1.5 * r), fill=c)
halo = glow.filter(ImageFilter.GaussianBlur(N * .035)).point(lambda v: v * .45)
im = ImageChops.add(im, halo)
d = ImageDraw.Draw(im)
for i, c in enumerate(LAMPS):
    x, y, r = N * (.31 + .19 * i), N * .34, N * .062
    d.ellipse((x - r, y - r, x + r, y + r), fill=c)
phase, a, b, last = 0, int(N * .17), int(N * .83), None
for x in range(a, b, 2):                       # 1200 Hz, then 2200 Hz, without a jump
    phase += 2 * math.pi * (1.5 if x < N * .5 else 2.75) * 2 / (N * .33)
    y = N * .645 - math.sin(phase) * N * .115
    d.ellipse((x - 30, y - 30, x + 30, y + 30), fill='#e3ebe5')
    if last:
        d.line((*last, x, y), fill='#e3ebe5', width=60)
    last = (x, y)
for size, to in ((512, 'docs/icon-512.png'), (192, 'docs/icon-192.png'), (32, 'docs/icon-32.png'), (512, 'softtnc/softtnc.png')):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(HERE, '..', to), optimize=True)
