# Gera os ícones da app a partir do logotipo TIHLO (python tools/make-icons.py)
from PIL import Image, ImageDraw
import os
out = os.path.join(os.path.dirname(__file__), '..', 'icons')
def logo(size, pad, bg):
    S = size * 4; im = Image.new('RGBA', (S, S), bg); d = ImageDraw.Draw(im)
    u = (S - 2 * pad * 4) / 100; o = pad * 4
    P = lambda x, y: (o + x * u, o + y * u)
    circ = Image.new('L', (S, S), 0); ImageDraw.Draw(circ).ellipse([*P(4, 4), *P(96, 96)], fill=255)
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ld = ImageDraw.Draw(layer)
    ld.ellipse([*P(4, 4), *P(96, 96)], fill='#b5d4fb')
    ld.ellipse([*P(24, 74), *P(84, 118)], fill='#0b6cf2')
    clipped = Image.new('RGBA', (S, S), (0, 0, 0, 0)); clipped.paste(layer, (0, 0), circ)
    im.alpha_composite(clipped); d = ImageDraw.Draw(im)
    hole = bg if bg[3] else (255, 255, 255, 255)
    d.line([P(38, 60), P(14, 84)], fill=hole, width=int(10 * u)); r = 5 * u
    d.ellipse([P(14, 84)[0] - r, P(14, 84)[1] - r, P(14, 84)[0] + r, P(14, 84)[1] + r], fill=hole)
    d.ellipse([*P(31, 23), *P(73, 65)], fill=hole)
    d.ellipse([*P(38, 30), *P(66, 58)], fill='#0b6cf2')
    return im.resize((size, size), Image.LANCZOS)
W = (255, 255, 255, 255)
logo(192, 14, W).save(os.path.join(out, 'icon-192.png'))
logo(512, 38, W).save(os.path.join(out, 'icon-512.png'))
logo(512, 90, W).save(os.path.join(out, 'icon-maskable-512.png'))
logo(180, 14, W).convert('RGB').save(os.path.join(out, 'apple-touch-icon.png'))
logo(64, 2, (0, 0, 0, 0)).save(os.path.join(out, 'favicon.png'))
print('ok')
