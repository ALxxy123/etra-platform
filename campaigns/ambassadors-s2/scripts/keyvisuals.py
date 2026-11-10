#!/usr/bin/env python3
"""Key visuals + storyboard boards from stills in work/kv (see README)."""
import glob, os
from PIL import Image, ImageDraw, ImageFont
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
names = ['01-hook', '02-opportunity', '03-reveal', '04-value', '05-peak', '06-cta']
labels = ['00:00 Hook', '00:05 Opportunity', '00:12.5 Reveal', '00:20 Value', '00:30 Emotional peak', '00:37.5 CTA']
fp = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = ImageFont.truetype(fp, 26) if os.path.exists(fp) else ImageFont.load_default()
os.makedirs(f'{R}/key-visuals', exist_ok=True)
for fmt, ar in (('v', '9x16'), ('h', '16x9')):
    files = sorted(glob.glob(f'{R}/work/kv/45-{fmt}-*.png'))
    ims = []
    for f, n in zip(files, names):
        im = Image.open(f).convert('RGB'); im.save(f'{R}/key-visuals/{ar}_{n}.jpg', quality=90, optimize=True); ims.append(im)
    tw = 360 if fmt == 'v' else 600
    th = int(ims[0].height * tw / ims[0].width); cols = 6 if fmt == 'v' else 3; rows = (6 + cols - 1) // cols
    pad, lab = 24, 48
    sheet = Image.new('RGB', (cols * (tw + pad) + pad, rows * (th + lab + pad) + pad + 70), (12, 9, 20)); d = ImageDraw.Draw(sheet)
    d.text((pad, 24), f'ETRA Ambassadors S2 — Storyboard {ar.replace("x", ":")} · 45s', fill=(255, 255, 255), font=font)
    for i, (im, l) in enumerate(zip(ims, labels)):
        x = pad + (i % cols) * (tw + pad); y = 70 + pad + (i // cols) * (th + lab + pad)
        d.text((x, y + 8), l, fill=(182, 130, 217), font=font); sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y + lab))
    sheet.save(f'{R}/key-visuals/storyboard-{ar}.png', optimize=True)
print('key visuals →', f'{R}/key-visuals')
