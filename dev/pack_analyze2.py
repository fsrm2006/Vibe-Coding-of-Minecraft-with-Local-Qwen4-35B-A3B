# -*- coding: utf-8 -*-
"""精细分析：bed.png 枕头区红色行分布；chest.png 每行可见 x 范围（找面板矩形）"""
import os
from PIL import Image

OUT = os.path.join(os.environ['TEMP'], 'mcpack_extract')
TMP = os.environ['TEMP']

bed = Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'bed', 'red.png')).convert('RGBA')
bp = bed.load()
print('=== bed.png 左上 16 宽区域逐行（找红色行）===')
for y in range(0, 20):
    row = []
    for x in range(0, 16):
        r, g, b, a = bp[x, y]
        if a == 0: row.append('.')
        elif r > 100 and g < 80 and b < 70: row.append('R')
        elif r > 150 and g > 140: row.append('W')
        else: row.append('o')
    print('y%02d %s' % (y, ''.join(row)))

chest = Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'chest', 'normal.png')).convert('RGBA')
cp = chest.load()
print('=== chest.png 逐行可见 x 范围 ===')
for y in range(0, 48):
    xs = [x for x in range(64) if cp[x, y][3] > 0]
    if not xs:
        print('y%02d empty' % y)
        continue
    # 找连续段
    segs = []
    s = xs[0]; prev = xs[0]
    for x in xs[1:]:
        if x != prev + 1:
            segs.append((s, prev)); s = x
        prev = x
    segs.append((s, prev))
    print('y%02d segs %s' % (y, segs))
