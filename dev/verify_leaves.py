# -*- coding: utf-8 -*-
"""r238 树叶验证：解析 textures.js，统计实心(PACK_TEX)与精致(PACK_TEX_LEAF_FANCY)树叶贴图的透明孔洞密度。
孔洞稀疏 => 精致模式多层树冠透视概率极低（浓密）；实心 0 孔 => 流畅模式封闭壳。"""
import re, base64, io, os
from PIL import Image

WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(WS, 'textures.js'), encoding='utf-8').read()

def grab(objname):
    m = re.search(r'const ' + objname + r' = \{(.*?)\n\};', src, re.S)
    if not m: return {}
    body = m.group(1)
    out = {}
    for tm in re.finditer(r'(\d+):\s*"data:image/png;base64,([^"]+)"', body):
        out[int(tm.group(1))] = tm.group(2)
    return out

solid = grab('PACK_TEX')
fancy = grab('PACK_TEX_LEAF_FANCY')

def alpha_stats(b64):
    im = Image.open(io.BytesIO(base64.b64decode(b64))).convert('RGBA')
    px = im.load()
    w, h = im.size
    trans = sum(1 for y in range(h) for x in range(w) if px[x, y][3] < 128)
    return trans, w * h

print('=== 树叶贴图孔洞密度（alpha<128 像素占比）===')
for t, name in [(9, '橡树'), (24, '白桦'), (27, '云杉')]:
    s = solid.get(t); f = fancy.get(t)
    if s:
        ts, tot = alpha_stats(s)
        print(f'  {name} tile{t} 实心 PACK_TEX:     孔洞 {ts}/{tot} = {100*ts/tot:.1f}%')
    if f:
        tf, tot2 = alpha_stats(f)
        print(f'  {name} tile{t} 精致 PACK_TEX_FANCY: 孔洞 {tf}/{tot2} = {100*tf/tot2:.1f}%')
    else:
        print(f'  {name} tile{t} 精致: MISSING')

# 透视概率估算：N 层树冠，每层顶+底面，射线穿过对齐孔洞才透视
print('\n=== 从上往下看 N 层树冠的透视（穿透）概率估算 ===')
for t, name in [(9, '橡树'), (24, '白桦'), (27, '云杉')]:
    f = fancy.get(t)
    if not f: continue
    tf, tot = alpha_stats(f)
    h = tf / tot
    for layers in (3, 4, 5):
        # 每层顶面+底面都需对齐孔洞 => h^(2*layers)
        p = h ** (2 * layers)
        print(f'  {name} 孔洞率 {100*h:.1f}%，{layers} 层树冠：单条垂直射线透视概率 ≈ {p*100:.4f}%')
