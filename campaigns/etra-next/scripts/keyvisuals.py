#!/usr/bin/env python3
"""Styleframes + storyboard board from stills in work/kv."""
import glob, os
from PIL import Image, ImageDraw, ImageFont
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = [('01-hook', '00:03 The box opens'), ('02-search', '00:07 A door of light'), ('03-gifts-page', '00:11 etra.sa/gifts'), ('04-gift-form', '00:15 Gift form'),
         ('05-delivered', '00:19 «وصلتك هدية»'), ('06-morph', '00:23 Card → phone'), ('07-install', '00:29 Icon in 3D'), ('08-home', '00:31 Home screen'),
         ('09-duo', '00:38 Two features'), ('10-end', '00:48 End card')]
fp = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = ImageFont.truetype(fp, 24) if os.path.exists(fp) else ImageFont.load_default()
os.makedirs(f'{R}/key-visuals', exist_ok=True)
files = sorted(glob.glob(f'{R}/work/' + os.environ.get('KV_DIR', 'kv') + '/50-v-*.png')); ims = []
for f, (n, _) in zip(files, SHOTS):
    im = Image.open(f).convert('RGB'); im.save(f'{R}/key-visuals/9x16_{n}.jpg', quality=88, optimize=True); ims.append(im)
tw, cols, pad, lab = 300, 5, 22, 44; th = int(ims[0].height * tw / ims[0].width); rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (tw + pad) + pad, rows * (th + lab + pad) + pad + 64), (12, 9, 20)); d = ImageDraw.Draw(sheet)
d.text((pad, 22), 'ETRA — The Next Experience · Storyboard 9:16 · 50s', fill=(255, 255, 255), font=font)
for i, (im, (_, l)) in enumerate(zip(ims, SHOTS)):
    x = pad + (i % cols) * (tw + pad); y = 64 + pad + (i // cols) * (th + lab + pad)
    d.text((x, y + 8), l, fill=(182, 130, 217), font=font); sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y + lab))
sheet.save(f'{R}/key-visuals/storyboard-9x16.png', optimize=True); print('key visuals →', f'{R}/key-visuals')
