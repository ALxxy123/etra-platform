#!/usr/bin/env python3
"""Styleframes + storyboard boards from real frames.

    node scripts/render.mjs --format h --cut 68 --dpr 2 --stills $(python3 scripts/keyvisuals.py --times) --out work/kv
    node scripts/render.mjs --format v --cut 68 --stills $(python3 scripts/keyvisuals.py --times) --out work/kv
    python3 scripts/keyvisuals.py
"""
import glob, os, sys
from PIL import Image, ImageDraw, ImageFont
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = [(4.4, '01-simulator-freeze', '00:04 The simulator freezes'), (5.6, '02-shatter', '00:05 Beyond the simulation'),
         (8.5, '03-infrastructure', '00:08 ETRA infrastructure'), (15.5, '04-real-servers', '00:15 3 Cisco IOL devices boot'),
         (20.0, '05-real-commands', '00:20 Real Cisco CLI'), (24.5, '06-ospf-full', '00:24 OSPF neighbor FULL'),
         (27.5, '07-graded', '00:27 Graded 100/100'), (34.5, '08-subnetting', '00:34 IP & Subnetting'),
         (38.4, '09-security', '00:38 STP · BPDU Guard'), (40.2, '10-troubleshooting', '00:40 Troubleshooting'),
         (45.0, '11-days', '00:45 5 days · 15 hours'), (49.5, '12-three-tier', '00:49 Three-Tier build'),
         (52.6, '13-network-live', '00:52 Enterprise network'), (65.0, '14-end-card', '01:05 End card')]
if '--times' in sys.argv:
    print(','.join(str(t) for t, _, _ in SHOTS)); sys.exit()
fp = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = ImageFont.truetype(fp, 24) if os.path.exists(fp) else ImageFont.load_default()
os.makedirs(f'{R}/key-visuals', exist_ok=True)
for fmt, tag, cols, tw in (('h', '16x9', 4, 460), ('v', '9x16', 7, 250)):
    ims = []
    for t, n, _ in SHOTS:
        f = glob.glob(f'{R}/work/kv/68-{fmt}-{t:05.2f}.png')
        if not f: continue
        im = Image.open(f[0]).convert('RGB')
        if fmt == 'h' and im.width > 1920: im.save(f'{R}/key-visuals/{tag}_4K_{n}.jpg', quality=90, optimize=True)
        else: im.save(f'{R}/key-visuals/{tag}_{n}.jpg', quality=88, optimize=True)
        ims.append((im, n))
    if not ims: continue
    pad, lab = 22, 44; th = int(ims[0][0].height * tw / ims[0][0].width); rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * (tw + pad) + pad, rows * (th + lab + pad) + pad + 64), (12, 9, 20)); d = ImageDraw.Draw(sheet)
    d.text((pad, 22), f'ETRA Enterprise Networking Fundamentals Bootcamp · Storyboard {tag} · 68s', fill=(255, 255, 255), font=font)
    labels = {n: l for _, n, l in SHOTS}
    for i, (im, n) in enumerate(ims):
        x = pad + (i % cols) * (tw + pad); y = 64 + pad + (i // cols) * (th + lab + pad)
        d.text((x, y + 8), labels[n], fill=(182, 130, 217), font=font); sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y + lab))
    sheet.save(f'{R}/key-visuals/storyboard-{tag}.png', optimize=True)
print('key visuals →', f'{R}/key-visuals')
