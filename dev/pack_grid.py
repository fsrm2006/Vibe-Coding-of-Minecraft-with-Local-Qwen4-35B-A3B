# -*- coding: utf-8 -*-
"""分析 chest/normal.png 与 bed/red.png 的 16x16 区域占用，输出网格文本"""
import os
from PIL import Image

OUT = os.path.join(os.environ['TEMP'], 'mcpack_extract')

def grid(path, label):
    im = Image.open(path).convert('RGBA')
    W, H = im.size
    px = im.load()
    print('=== %s (%dx%d) ===' % (label, W, H))
    for cy in range(0, H, 16):
        row = []
        for cx in range(0, W, 16):
            vis = 0; rs = gs = bs = 0; blk = 0
            for y in range(cy, min(cy + 16, H)):
                for x in range(cx, min(cx + 16, W)):
                    r, g, b, a = px[x, y]
                    if a > 0:
                        vis += 1; rs += r; gs += g; bs += b
                        if r + g + b < 90: blk += 1
            n = vis or 1
            row.append('%3d%% blk%2d (%3d,%3d,%3d)' % (vis * 100 // 256, blk * 100 // 256, rs // n, gs // n, bs // n))
        print('y%02d: ' % cy + ' | '.join(row))

grid(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'chest', 'normal.png'), 'chest normal')
grid(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'bed', 'red.png'), 'bed red')
