# -*- coding: utf-8 -*-
"""生成带网格线的箱子图集预览 + 床候选区域拼图"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.environ['TEMP'], 'mcpack_extract')
TMP = os.environ['TEMP']

chest = Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'chest', 'normal.png')).convert('RGBA')
big = chest.resize((256, 256), Image.NEAREST).convert('RGBA')
bg = Image.new('RGBA', (256, 256), (30, 30, 30, 255))
bg.alpha_composite(big)
d = ImageDraw.Draw(bg)
for i in range(0, 257, 64):  # 每 16px 原图 = 64px 放大图
    d.line([(i, 0), (i, 256)], fill=(0, 255, 0, 200), width=1)
    d.line([(0, i), (256, i)], fill=(0, 255, 0, 200), width=1)
bg.save(os.path.join(TMP, 'mc_preview_chest_grid.png'))
print('chest grid saved')

bed = Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'bed', 'red.png')).convert('RGBA')
cands = [(0, 0), (16, 0), (32, 0), (48, 0), (0, 16), (16, 16), (32, 16), (48, 16),
         (0, 32), (16, 32), (32, 32), (48, 32)]
sheet = Image.new('RGBA', (16 * 4 * 6, 16 * 4 * 2), (40, 40, 40, 255))
d2 = ImageDraw.Draw(sheet)
for idx, (cx, cy) in enumerate(cands):
    crop = bed.crop((cx, cy, cx + 16, cy + 16)).resize((64, 64), Image.NEAREST)
    sx, sy = (idx % 6) * 64, (idx // 6) * 64
    sheet.paste(crop, (sx, sy))
    d2.text((sx + 2, sy + 2), '%d:(%d,%d)' % (idx, cx, cy), fill=(255, 255, 0, 255))
sheet.save(os.path.join(TMP, 'mc_preview_bed_crops.png'))
print('bed crops saved: top row idx 0-5 at (0,0)(16,0)(32,0)(48,0)(0,16)(16,16); bottom row idx 6-11 at (32,16)(48,16)(0,32)(16,32)(32,32)(48,32)')
