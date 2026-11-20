#!/usr/bin/env python3
"""Key visuals + storyboard boards from stills in work/kv (see README)."""
import glob, os
from PIL import Image, ImageDraw, ImageFont
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = [('01-hook', '00:01 Hook — the dot wakes'), ('02-line', '00:05 Dot → line'), ('03-idea', '00:09 Idea, built'),
         ('04-reveal', '00:12 Reveal'), ('05-gag', '00:19 "Can\'t draw?"'), ('06-infographic', '00:21 Infographic'),
         ('07-ai', '00:26 Canva + AI'), ('08-portfolio', '00:30 Portfolio'), ('09-certificate', '00:36 Daily review + certificate'), ('10-cta', '00:44 CTA')]
fp = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = ImageFont.truetype(fp, 24) if os.path.exists(fp) else ImageFont.load_default()
os.makedirs(f'{R}/key-visuals', exist_ok=True)
for fmt, ar in (('v', '9x16'), ('h', '16x9'), ('s', '1x1')):
    files = sorted(glob.glob(f'{R}/work/kv/45-{fmt}-*.png'))
    ims = []
    for f, (n, _) in zip(files, SHOTS):
        im = Image.open(f).convert('RGB'); im.save(f'{R}/key-visuals/{ar}_{n}.jpg', quality=88, optimize=True); ims.append(im)
    tw = {'v': 300, 'h': 520, 's': 380}[fmt]; cols = {'v': 5, 'h': 3, 's': 5}[fmt]
    th = int(ims[0].height * tw / ims[0].width); rows = (len(ims) + cols - 1) // cols; pad, lab = 22, 44
    sheet = Image.new('RGB', (cols * (tw + pad) + pad, rows * (th + lab + pad) + pad + 64), (12, 9, 20)); d = ImageDraw.Draw(sheet)
    d.text((pad, 22), f'ETRA Graphic Design Bootcamp — Storyboard {ar.replace("x", ":")} · 45s', fill=(255, 255, 255), font=font)
    for i, (im, (_, l)) in enumerate(zip(ims, SHOTS)):
        x = pad + (i % cols) * (tw + pad); y = 64 + pad + (i // cols) * (th + lab + pad)
        d.text((x, y + 8), l, fill=(182, 130, 217), font=font); sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y + lab))
    sheet.save(f'{R}/key-visuals/storyboard-{ar}.png', optimize=True)
print('key visuals →', f'{R}/key-visuals')
