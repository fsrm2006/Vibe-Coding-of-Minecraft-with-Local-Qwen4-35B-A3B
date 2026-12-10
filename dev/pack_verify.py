# -*- coding: utf-8 -*-
"""校验 textures.js：解码每个 data URI，输出关键 tile 的平均色/透明数"""
import base64, io, os, re
from PIL import Image

WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(WS, 'textures.js'), encoding='utf-8').read()
tiles = dict(re.findall(r'(\d+): "data:image/png;base64,([^"]+)"', src))
print('parsed tiles:', len(tiles))
KEY = {0: '草顶(应亮绿)', 1: '草侧(檐绿+泥棕)', 3: '石头(应中灰提亮)', 4: '圆石',
       5: '沙(应柔和米黄)', 9: '橡叶(孔洞~25%)', 16: '雪块(应压暗不过曝)', 17: '黑曜石(应提亮)',
       20: '煤矿(应提亮)', 91: '门上半(窗洞应透明)', 114: '冰(应蓝不透明)', 122: '熔炉顶(应灰)'}
for t, name in sorted(KEY.items()):
    im = Image.open(io.BytesIO(base64.b64decode(tiles[str(t)]))).convert('RGBA')
    px = im.load()
    vis = [px[x, y] for y in range(16) for x in range(16) if px[x, y][3] > 0]
    holes = sum(1 for y in range(16) for x in range(16) if px[x, y][3] == 0)
    avg = tuple(round(sum(c[i] for c in vis) / len(vis)) for i in range(3)) if vis else None
    print('tile %3d %-24s 可见%3d/256 孔%3d 平均色%s' % (t, name, len(vis), holes, avg))
