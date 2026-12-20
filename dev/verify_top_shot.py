# -*- coding: utf-8 -*-
"""r238 俯视图金块透视定量核验：统计截图中「金色像素」（金块平台标记，亮黄）。
金块只在树冠正下方 YB 层；俯视图任何金色像素 = 树冠透视漏光。绿色树叶不含黄，故金色计数≈透视量。"""
import os
from PIL import Image

p = os.path.join(os.environ['TEMP'], 'mc_leaves_top2.png')
im = Image.open(p).convert('RGB')
px = im.load()
w, h = im.size
gold = 0
gold_xy = []
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        # 金块亮黄：R 高、G 中高、B 低（排除绿色树叶 G>=R 或蓝色水/天空 B 高）
        if r > 190 and g > 150 and b < 110 and r >= g:
            gold += 1
            if len(gold_xy) < 40: gold_xy.append((x, y))
print(f'图像 {w}x{h}，金色（透视漏光）像素：{gold} / {w*h} = {100*gold/(w*h):.4f}%')
if gold_xy:
    xs = [t[0] for t in gold_xy]; ys = [t[1] for t in gold_xy]
    print(f'金色像素分布范围 x[{min(xs)},{max(xs)}] y[{min(ys)},{max(ys)}]（前 40 个坐标）')
else:
    print('未发现金色像素 → 树冠完全遮挡金块平台，无透视到地 ✓')

# 裁剪树冠中心放大 4x 供目检
cx, cy = w // 2, h // 2
box = (cx - 130, cy - 110, cx + 130, cy + 110)
crop = im.crop(box).resize((260 * 4, 220 * 4), Image.NEAREST)
out = os.path.join(os.environ['TEMP'], 'mc_leaves_top2_zoom.png')
crop.save(out)
print('zoom saved:', out)
