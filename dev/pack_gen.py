# -*- coding: utf-8 -*-
"""从原版材质包_1.12.2.zip 生成 minecraft/textures.js（PACK_TEX：tile 下标 → data URI）
预处理：草顶/杂草灰度染色、草侧檐部绿色重映射、树叶灰度染色（保留透明孔洞→cutout 镂空，树冠浓密由建网格 LEAVES 不剔叶保证）、水/冰/门透明像素压平、床毯/床脚裁剪。
另生成拼图预览 %TEMP%\\mc_preview_atlas_pack.png 供视觉核对。"""
import base64, io, os, zipfile
from PIL import Image

ZIP = r'C:\Users\26585\Desktop\原版材质包_1.12.2.zip'
WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_JS = os.path.join(WS, 'textures.js')
TMP = os.environ['TEMP']

# tile 下标 → (zip 内路径, 处理指令)
# 处理: None=原样 / ('tint',(r,g,b))=低饱和灰按亮度乘色 / ('green',)=草侧绿像素重映射
#       ('flatten',)=透明像素压平到不透明中位色 / ('crop',(x0,y0,x1,y1)) 先裁剪再按上述处理
MAP = {
    0:  ('blocks/grass_top.png', 'tint', (150, 210, 90)),
    1:  ('blocks/grass_side.png', 'green', None),
    2:  ('blocks/dirt.png', 'lit', 1.32),   # r229：泥土提亮 1.32×（与草侧泥土部分 green_remap 的 1.32× 统一，消除「泥土块偏暗、草侧泥土亮」不一致）
    3:  ('blocks/stone.png', None, None),
    4:  ('blocks/cobblestone.png', None, None),
    5:  ('blocks/sand.png', 'soft', 0.7),
    6:  ('blocks/planks_oak.png', None, None),
    7:  ('blocks/log_oak.png', None, None),
    8:  ('blocks/log_oak_top.png', None, None),
    9:  ('blocks/leaves_oak.png', 'leafop', (112, 170, 72)),  # r236：树叶不透明化——染色+孔洞填深绿（原版 Fast/See-Through-off 语义），根除看透地面
    10: ('blocks/glass.png', None, None),
    11: ('blocks/brick.png', None, None),
    12: ('blocks/water_still.png', 'crop0', None),
    13: ('blocks/bedrock.png', None, None),
    14: ('blocks/stonebrick.png', None, None),
    15: ('blocks/gravel.png', None, None),
    16: ('blocks/snow.png', None, None),
    17: ('blocks/obsidian.png', None, None),
    # 18 荧石：程序化原版式斑驳（makeTile case 18），不用包图
    19: ('blocks/sandstone_normal.png', None, None),
    20: ('blocks/coal_ore.png', None, None),
    21: ('blocks/iron_ore.png', None, None),
    22: ('blocks/log_birch.png', 'soft', 0.5),
    23: ('blocks/log_birch_top.png', None, None),
    24: ('blocks/leaves_birch.png', 'leafop', (142, 188, 96)),  # r236：桦树叶不透明化（染色+孔洞填深绿）
    25: ('blocks/log_spruce.png', None, None),
    26: ('blocks/log_spruce_top.png', None, None),
    27: ('blocks/leaves_spruce.png', 'leafop', (86, 128, 82)),  # r236：云杉树叶不透明化（染色+孔洞填深绿）
    28: ('items/apple.png', None, None),
    29: ('items/porkchop_raw.png', None, None),
    # 30 火把图标：r229 改用程序化 makeTile case 30（黄色→淡黄火焰头），不再用原版 torch_on.png（偏橙）——用户要求火把头黄色基调
    31: ('blocks/door_wood_lower.png', 'flatten', None),
    33: ('blocks/wool_colored_white.png', None, None),
    34: ('items/beef_raw.png', None, None),
    35: ('items/mutton_raw.png', None, None),
    38: ('blocks/crafting_table_top.png', None, None),
    39: ('blocks/crafting_table_side.png', None, None),
    40: ('blocks/furnace_side.png', None, None),
    41: ('blocks/furnace_front_off.png', None, None),
    42: ('blocks/furnace_front_on.png', None, None),
    45: ('blocks/gold_ore.png', None, None),
    46: ('blocks/redstone_ore.png', None, None),
    47: ('blocks/diamond_ore.png', None, None),
    48: ('items/stick.png', None, None),
    49: ('items/coal.png', None, None),
    52: ('items/iron_ingot.png', None, None),
    53: ('items/gold_ingot.png', None, None),
    54: ('items/diamond.png', None, None),
    55: ('items/redstone_dust.png', None, None),
    56: ('items/leather.png', None, None),
    57: ('items/chicken_raw.png', None, None),
    58: ('items/porkchop_cooked.png', None, None),
    59: ('items/beef_cooked.png', None, None),
    60: ('items/chicken_cooked.png', None, None),
    61: ('items/wood_pickaxe.png', None, None),
    62: ('items/stone_pickaxe.png', None, None),
    63: ('items/iron_pickaxe.png', None, None),
    64: ('items/diamond_pickaxe.png', None, None),
    65: ('items/wood_axe.png', None, None),
    66: ('items/stone_axe.png', None, None),
    67: ('items/iron_axe.png', None, None),
    68: ('items/diamond_axe.png', None, None),
    69: ('items/wood_shovel.png', None, None),
    70: ('items/stone_shovel.png', None, None),
    71: ('items/iron_shovel.png', None, None),
    72: ('items/diamond_shovel.png', None, None),
    73: ('items/wood_sword.png', None, None),
    74: ('items/stone_sword.png', None, None),
    75: ('items/iron_sword.png', None, None),
    76: ('items/diamond_sword.png', None, None),
    77: ('items/leather_helmet.png', 'debg', (154, 110, 64)),
    78: ('items/iron_helmet.png', None, None),
    79: ('items/diamond_helmet.png', None, None),
    80: ('items/leather_chestplate.png', 'debg', (154, 110, 64)),
    81: ('items/iron_chestplate.png', None, None),
    82: ('items/diamond_chestplate.png', None, None),
    83: ('items/leather_leggings.png', 'debg', (154, 110, 64)),
    84: ('items/iron_leggings.png', None, None),
    85: ('items/diamond_leggings.png', None, None),
    86: ('items/leather_boots.png', 'debg', (154, 110, 64)),
    87: ('items/iron_boots.png', None, None),
    88: ('items/diamond_boots.png', None, None),
    89: ('blocks/sandstone_top.png', None, None),
    90: ('blocks/sandstone_bottom.png', None, None),
    91: ('blocks/door_wood_upper.png', None, None),
    99: ('items/mutton_cooked.png', None, None),
    100: ('items/rotten_flesh.png', None, None),
    101: ('items/feather.png', None, None),

    104: ('entity/bed/red.png', 'cropfl', (32, 0, 48, 16)),
    105: ('blocks/tallgrass.png', 'tintn', (119, 171, 47)),
    106: ('blocks/flower_rose.png', None, None),
    107: ('blocks/flower_dandelion.png', None, None),
    108: ('blocks/cactus_side.png', 'tintfl', (126, 166, 66)),
    110: ('items/seeds_wheat.png', None, None),
    124: ('blocks/door_wood_lower.png', 'croprs', (0, 0, 4, 16)),   # 门侧边：门纹理左缘 4px 竖纹放大（不再用正面纹理压扁）
    125: ('items/door_wood.png', None, None),                        # 门物品图标（原版）

    127: ('entity/bed/red.png', 'cropfl', (0, 38, 16, 54)),          # 床侧面：毯面侧带 16×16（不再压扁顶视图）
    111: ('blocks/snow.png', None, None),
    113: ('blocks/snow.png', None, None),
    114: ('blocks/ice.png', 'flatten', None),
    115: ('items/flint.png', None, None),
    116: ('items/apple_golden.png', None, None),
    117: ('items/flint_and_steel.png', None, None),
    118: ('items/shears.png', None, None),
    122: ('blocks/furnace_top.png', None, None),

    184: ('blocks/grass_path_top.png', None, None),    # r222 草径顶（村庄小径）
    185: ('blocks/grass_path_side.png', None, None),   # r222 草径侧（原版干草檐+泥土，仅全局提亮，与草地一致）
    186: ('blocks/sea_lantern.png', None, None),       # r223 海晶灯（原版 sea_lantern，光源方块装饰贴图）
    187: ('blocks/bookshelf.png', None, None),         # r223 书架侧面（原版 bookshelf 书脊）
    188: ('blocks/hay_block_side.png', None, None),    # r223 干草捆侧面（原版 hay_block_side 秸秆）
    189: ('blocks/hay_block_top.png', None, None),     # r223 干草捆顶/底（原版 hay_block_top 秸秆+捆带）
    190: ('blocks/soul_sand.png', None, None),         # r223 灵魂沙（原版 soul_sand 表情纹理）
    192: ('blocks/pumpkin_side.png', None, None),      # r224 南瓜侧（原版 pumpkin_side 竖棱）
    193: ('blocks/pumpkin_top.png', None, None),       # r224 南瓜顶/底（原版 pumpkin_top 瓜蒂）
    194: ('blocks/pumpkin_face_on.png', None, None),   # r224 南瓜灯（原版 pumpkin_face_on 雕刻脸）
    195: ('blocks/jukebox_side.png', None, None),      # r224 唱片机侧（原版 jukebox_side 木纹）
    196: ('blocks/jukebox_top.png', None, None),       # r224 唱片机顶（原版 jukebox_top 喇叭圆）
    197: ('blocks/gold_block.png', None, None),          # r226 金块（原版 gold_block）
    198: ('blocks/iron_block.png', None, None),          # r226 铁块（原版 iron_block）
    199: ('blocks/diamond_block.png', None, None),       # r226 钻石块（原版 diamond_block）
    200: ('blocks/coal_block.png', None, None),          # r226 煤块（原版 coal_block）
    201: ('blocks/prismarine_bricks.png', None, None),   # r226 海晶砖（原版 prismarine_bricks）
    202: ('blocks/cobblestone_mossy.png', None, None),   # r226 苔石（原版 cobblestone_mossy）
    203: ('blocks/mob_spawner.png', None, None),         # r227 刷怪笼（原版 mob_spawner 铁笼；cutout 镂空由程序化 case 203 兜底）
    204: ('items/sugar.png', None, None),               # r238 糖（原版 items/sugar 白底砂糖颗粒；物品图标透明底）
    # ---- r232 自绘材质 → 原版 1.12.2 贴图（用户要求：桌面材质包优先、尽可能更换）----
    32:  ('blocks/planks_oak.png', None, None),            # 橡木栅栏（原版栅栏模型即橡木木板材质）
    129: ('blocks/farmland_dry.png', None, None),          # 耕地
    130: ('blocks/wheat_stage_0.png', None, None),         # 小麦幼苗
    131: ('blocks/wheat_stage_4.png', None, None),         # 小麦中期
    132: ('blocks/wheat_stage_7.png', None, None),         # 成熟小麦
    134: ('blocks/lava_still.png', 'crop0', None),         # 岩浆（动画条首帧）
    135: ('blocks/reeds.png', None, None),                 # 芦苇
    136: ('blocks/flower_blue_orchid.png', None, None),    # 蓝花（原版蓝兰花）
    137: ('blocks/wool_colored_orange.png', None, None),   # 橙羊毛（营火移除后 137 归羊毛；原 case137 营火顶为死代码）
    138: ('blocks/wool_colored_magenta.png', None, None),  # 品红羊毛
    139: ('blocks/wool_colored_light_blue.png', None, None), # 淡蓝羊毛
    140: ('blocks/wool_colored_yellow.png', None, None),   # 黄色羊毛
    141: ('blocks/wool_colored_lime.png', None, None),     # 黄绿羊毛（lime）
    142: ('blocks/wool_colored_pink.png', None, None),     # 粉红色羊毛
    143: ('blocks/wool_colored_gray.png', None, None),     # 灰色羊毛
    144: ('blocks/wool_colored_silver.png', None, None),   # 淡灰羊毛（原版 silver）
    145: ('blocks/wool_colored_cyan.png', None, None),     # 青色羊毛
    146: ('blocks/wool_colored_purple.png', None, None),   # 紫色羊毛
    147: ('blocks/wool_colored_blue.png', None, None),     # 蓝色羊毛
    148: ('blocks/wool_colored_brown.png', None, None),    # 棕色羊毛
    149: ('blocks/wool_colored_green.png', None, None),    # 绿色羊毛
    150: ('blocks/wool_colored_red.png', None, None),      # 红色羊毛
    151: ('blocks/wool_colored_black.png', None, None),    # 黑色羊毛
    152: ('items/compass_00.png', None, None),             # 指南针（原版罗盘首帧）
    153: ('items/map_empty.png', None, None),              # 地图（原版空地图）
    155: ('items/wheat.png', None, None),                  # 小麦（物品）
    156: ('items/bread.png', None, None),                  # 面包
    157: ('items/string.png', None, None),                 # 线
    158: ('items/bone.png', None, None),                   # 骨头
    159: ('items/gunpowder.png', None, None),              # 火药
    160: ('items/arrow.png', None, None),                  # 箭
    162: ('items/fishing_rod_uncast.png', None, None),     # 钓鱼竿
    163: ('items/bucket_empty.png', None, None),           # 空桶
    164: ('items/bucket_water.png', None, None),           # 水桶
    165: ('items/bucket_lava.png', None, None),            # 岩浆桶
    166: ('items/dye_powder_red.png', None, None),         # 红染料（原版 dye_powder_red）
    167: ('items/dye_powder_yellow.png', None, None),      # 黄染料
    168: ('items/dye_powder_green.png', None, None),       # 绿染料
    169: ('items/dye_powder_blue.png', None, None),        # 蓝染料
    170: ('blocks/ladder.png', None, None),                # 梯子
    171: ('blocks/tnt_side.png', None, None),              # TNT（单 tile 定义，顶/底共用侧贴图）
    172: ('items/dye_powder_white.png', None, None),       # 骨粉（原版骨粉即白色染料粉贴图）
    173: ('items/egg.png', None, None),                    # 鸡蛋
    176: ('blocks/stone_slab_top.png', None, None),        # 平滑石头（原版 smooth stone 即石半砖顶贴图）
    182: ('blocks/redstone_lamp_off.png', None, None),     # 红石灯（灭）
    183: ('blocks/redstone_lamp_on.png', None, None),      # 红石灯（亮）
    191: ('blocks/flower_pot.png', 'flatten', None),       # 花盆（压平透明防盆壁破洞）
}

def median_opaque(px):
    rs, gs, bs = [], [], []
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a >= 250: rs.append(r); gs.append(g); bs.append(b)
    if not rs: return (120, 90, 50)
    rs.sort(); gs.sort(); bs.sort()
    return (rs[len(rs) // 2], gs[len(gs) // 2], bs[len(bs) // 2])

def tint_gray(im, col):
    px = im.load()
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a == 0: continue
            sat = max(r, g, b) - min(r, g, b)
            if sat <= 16:
                lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
                px[x, y] = (min(255, round(col[0] * lum)), min(255, round(col[1] * lum)), min(255, round(col[2] * lum)), a)
    return im

def tint_norm(im, col):
    """按图内 p95 亮度归一化染色（灰度贴图利用率更高，颜色更鲜亮）"""
    px = im.load()
    vis = []
    lums = []
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a == 0: continue
            sat = max(r, g, b) - min(r, g, b)
            if sat <= 16:
                vis.append((x, y))
                lums.append(0.299 * r + 0.587 * g + 0.114 * b)
    if not vis: return im
    ref = sorted(lums)[max(0, int(len(lums) * 0.95) - 1)] or 1
    for x, y in vis:
        r, g, b, a = px[x, y]
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        px[x, y] = (min(255, round(col[0] * lum / ref)), min(255, round(col[1] * lum / ref)), min(255, round(col[2] * lum / ref)), a)
    return im

def leaf_opaque(im, col):
    """r236：树叶不透明化——透明孔洞填深绿（原版 Fast/See-Through-off 语义：叶缝呈深绿而非透视）。
    保留染色后的叶色 variance（叶感），孔洞填暗一档的深绿（叶丛阴影/纵深），根除从上往下看穿透地面，同时保持浓密体积感。"""
    px = im.load()
    import random as _r
    _r.seed(col[0] * 7 + col[1] * 3 + col[2] + 13)
    base = (round(col[0] * 0.45), round(col[1] * 0.45), round(col[2] * 0.45))
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a < 128:   # 透明/半透明孔洞 → 填深绿（带轻微抖动，避免死板平色、保留叶丛阴影感）
                j = _r.randint(-9, 9)
                px[x, y] = (max(0, min(255, base[0] + j)), max(0, min(255, base[1] + j)), max(0, min(255, base[2] + j)), 255)
    return im

def soften(im, k=0.55):
    """对比度软化：向可见像素均值收敛（白桦树皮的黑色斑纹太花时用）"""
    px = im.load()
    vis = [px[x, y] for y in range(im.height) for x in range(im.width) if px[x, y][3] > 0]
    if not vis: return im
    m = tuple(sum(c[i] for c in vis) / len(vis) for i in range(3))
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0: continue
            px[x, y] = (round(m[0] + (r - m[0]) * k), round(m[1] + (g - m[1]) * k), round(m[2] + (b - m[2]) * k), a)
    return im

def lift(im, gamma=1.22):
    """整体提亮（gamma 抬升中间调）：材质包原图偏暗、颜色偏深"""
    px = im.load()
    inv = 1.0 / gamma
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            px[x, y] = (round(255 * (r / 255) ** inv), round(255 * (g / 255) ** inv), round(255 * (b / 255) ** inv), a)
    return im

def green_remap(im):
    px = im.load()
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a == 0: continue
            if g > r and g > b and g > 60:
                lum = (0.3 * r + 0.6 * g + 0.1 * b) / 136.0
                px[x, y] = (min(255, round(132 * lum)), min(255, round(206 * lum)), min(255, round(70 * lum)), a)
            else:
                # 草侧泥土部分提亮（之前太暗沉）
                px[x, y] = (min(255, round(r * 1.32)), min(255, round(g * 1.32)), min(255, round(b * 1.32)), a)
    return im

def leaves_fill(im, col):
    """染色归一后按确定性哈希填掉 ~86% 的孔洞（原版树叶孔洞集中且只占一两成，太多会像透视）"""
    im = tint_norm(im, col)
    px = im.load()
    vis = [px[x, y] for y in range(16) for x in range(16) if px[x, y][3] > 0]
    if not vis: return im
    m = tuple(round(sum(c[i] for c in vis) / len(vis)) for i in range(3))
    for y in range(16):
        for x in range(16):
            r, g, b, a = px[x, y]
            if a == 0:
                h = (x * 73856093) ^ (y * 19349663)
                if h % 100 >= 14:
                    px[x, y] = (m[0], m[1], m[2], 255)
    return im

def scale_px(im, f):
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            px[x, y] = (min(255, round(r * f)), min(255, round(g * f)), min(255, round(b * f)), a)
    return im

# 逐 tile 追加提亮（全局 lift 之后仍偏暗的：草/石类/矿石/黑曜石）与压暗（雪原过曝）
EXTRA_GAMMA = {0: 1.16, 1: 1.10, 2: 1.16, 3: 1.12, 4: 1.10, 13: 1.08, 14: 1.08, 15: 1.06,
               17: 1.55, 20: 1.12, 21: 1.12, 34: 1.12, 35: 1.12, 36: 1.12,
               45: 1.10, 46: 1.10, 47: 1.10, 102: 1.35, 104: 1.15, 108: 1.2, 1: 1.16}
FORCE_OPAQUE = {108}   # 仙人掌贴图强制不透明（alphaTest 孔洞会造成「透视」）
DARK_SCALE = {16: 0.86, 111: 0.86, 113: 0.86}

def flatten(im):
    px = im.load()
    w, h = im.size
    has_t = any(px[x, y][3] < 255 for y in range(h) for x in range(w))
    if not has_t: return im, False
    bg = median_opaque(px)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 255:
                t = a / 255.0
                px[x, y] = (round(r * t + bg[0] * (1 - t)), round(g * t + bg[1] * (1 - t)), round(b * t + bg[2] * (1 - t)), 255)
    return im, True

def debg(im):
    # 物品图标去底：从四角洪水填充把背景透明化，剩余精灵像素强制不透明（原版图标样式）
    from collections import deque
    px = im.load(); w, h = im.size
    q = deque(); seen = set()
    for sx, sy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if px[sx, sy][3] > 0 and (sx, sy) not in seen:
            seen.add((sx, sy)); q.append((sx, sy))
    while q:
        x, y = q.popleft(); px[x, y] = (0, 0, 0, 0)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and px[nx, ny][3] > 0:
                seen.add((nx, ny)); q.append((nx, ny))
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0: px[x, y] = (r, g, b, 255)
    return im

def leafproc(im, arg):
    # 不透明密叶贴图（程序化板式：基色噪点 + 暗叶簇 + 亮叶像素，无孔洞、不发黑）
    import random as _r
    _r.seed(arg[0] * 7 + arg[1] * 3 + 13)
    out = Image.new('RGBA', (16, 16))
    p = out.load()
    for y in range(16):
        for x in range(16):
            r = _r.random()
            if r < 0.16:
                c = (arg[0] - 22, arg[1] - 30, arg[2] - 18)     # 暗叶簇
            elif r < 0.30:
                c = (arg[0] + 16, arg[1] + 20, arg[2] + 12)     # 亮叶
            elif r < 0.38:
                c = (arg[0] - 8, arg[1] - 10, arg[2] - 6)
            else:
                c = arg
            p[x, y] = (c[0], c[1], c[2], 255)
    return out

zf = zipfile.ZipFile(ZIP)
entries = {e.filename: e for e in zf.infolist()}

out = {}
flattened, missing = [], []
tiles = []
for tile, (path, op, arg) in sorted(MAP.items()):
    full = 'assets/minecraft/textures/' + path
    if full not in entries:
        missing.append((tile, path)); continue
    im = Image.open(io.BytesIO(zf.read(full))).convert('RGBA')
    note = ''
    if op == 'crop':
        im = im.crop(arg); note = 'crop%s' % (arg,)
    elif op == 'cropfl':
        im = im.crop(arg); note = 'crop%s+flatten' % (arg,)
    elif op == 'crop0':
        im = im.crop((0, 0, 16, 16)); note = 'first-frame'
    if op == 'tint':
        im = tint_gray(im, arg); note += ' tint%s' % (arg,)
    elif op == 'green':
        im = green_remap(im); note += ' green-remap'
    elif op == 'flatten':
        im, did = flatten(im)
        if did: note += ' flattened'; flattened.append(tile)
    elif op == 'cropfl':
        im, did = flatten(im)
        if did: flattened.append(tile)
    elif op == 'soft':
        im = soften(im, arg or 0.55); note += ' soft'
    elif op == 'lit':
        im = scale_px(im, arg or 1.0); note += ' lit×%s' % (arg,)   # r229：线性提亮（泥土等偏暗材质统一提亮用）
    elif op == 'tintn':
        im = tint_norm(im, arg); note += ' tint-norm'
    elif op == 'leafop':
        im = tint_norm(im, arg)
        im = leaf_opaque(im, arg); note += ' leaf-opaque'
    elif op == 'tintnfl':
        im = tint_norm(im, arg)
        im, did = flatten(im)
        if did: flattened.append(tile)
        note += ' tint-norm+flatten'
    elif op == 'tintfl':
        im = tint_gray(im, arg)
        im, did = flatten(im)
        if did: flattened.append(tile)
        note += ' tint+flatten'
    elif op == 'leaves':
        im = leaves_fill(im, arg); note += ' leaves-fill'
    elif op == 'leafproc':
        im = leafproc(im, arg); note += ' leaf-proc'
    elif op == 'croprs':
        im = im.crop(arg).resize((16, 16), Image.NEAREST); note += ' crop-resize'
    elif op == 'bedicon':
        src = im.crop(arg).transpose(Image.ROTATE_90).resize((16, 8), Image.NEAREST)
        base = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
        base.paste(src, (0, 4), src)
        im = base; note += ' bed-icon'
    elif op == 'debg':
        im = tint_norm(im, arg)
        im = debg(im); note += ' tint+debg'
    if tile in FORCE_OPAQUE:
        _p = im.load()
        for _y in range(im.height):
            for _x in range(im.width):
                _r, _g, _b, _a = _p[_x, _y]
                _p[_x, _y] = (_r, _g, _b, 255)
    im = lift(im)   # 所有贴图统一提亮（材质包原图偏暗）
    if tile in EXTRA_GAMMA:
        im = lift(im, EXTRA_GAMMA[tile])
    if tile in DARK_SCALE:
        im = scale_px(im, DARK_SCALE[tile])
    buf = io.BytesIO(); im.save(buf, 'PNG')
    uri = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
    out[tile] = uri
    tiles.append((tile, im.copy(), note))

# 123：自绘玻璃（原版风格：1px 外框 + 2px 斜高光 + 中心全透明，边框不叠内圈避免显厚）
_g = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
_gp = _g.load()
for _i in range(16):
    _gp[_i, 0] = (234, 244, 246, 255)      # 上边亮
    _gp[0, _i] = (234, 244, 246, 255)      # 左边亮
    _gp[_i, 15] = (188, 210, 216, 255)     # 下边暗（立体）
    _gp[15, _i] = (188, 210, 216, 255)     # 右边暗
for _i in range(2):   # 斜向高光：每条 2px（原版玻璃反光尺度）
    _gp[4 + _i, 4 + _i] = (226, 240, 244, 230)
    _gp[9 + _i, 9 + _i] = (226, 240, 244, 200)
_buf = io.BytesIO(); _g.save(_buf, 'PNG')
out[123] = 'data:image/png;base64,' + base64.b64encode(_buf.getvalue()).decode()
tiles.append((123, _g.copy(), 'procedural-glass'))

# 写 textures.js
lines = ['// 由 dev/pack_gen.py 从 原版材质包_1.12.2.zip（Mojang 官方 1.12.2 贴图）生成——请勿手改。',
         '// PACK_TEX：图集 tile 下标 → data URI；game.js 在程序化图集之上叠加这些原版贴图。',
         'const PACK_TEX = {']
for tile, uri in sorted(out.items()):
    lines.append('%d: "%s",' % (tile, uri))
lines.append('};')

# r238：精致树叶贴图套（PACK_TEX_LEAF_FANCY）——原版镂空（孔洞保留），game.js leavesFancy 开时用；与 PACK_TEX 同源同生成
FANCY_LEAF = {9: ('blocks/leaves_oak.png', (112, 170, 72)), 24: ('blocks/leaves_birch.png', (142, 188, 96)), 27: ('blocks/leaves_spruce.png', (86, 128, 82))}
fancy_out = {}
for _tile, (_path, _col) in FANCY_LEAF.items():
    _full = 'assets/minecraft/textures/' + _path
    if _full not in entries: continue
    _im = Image.open(io.BytesIO(zf.read(_full))).convert('RGBA')
    _im = tint_norm(_im, _col)   # 染色但保留孔洞（cutout 镂空）
    _im = lift(_im)
    if _tile in EXTRA_GAMMA: _im = lift(_im, EXTRA_GAMMA[_tile])
    if _tile in DARK_SCALE: _im = scale_px(_im, DARK_SCALE[_tile])
    _buf = io.BytesIO(); _im.save(_buf, 'PNG')
    fancy_out[_tile] = 'data:image/png;base64,' + base64.b64encode(_buf.getvalue()).decode()
fancy_lines = ['// r238：精致树叶贴图套（原版镂空，孔洞保留）——game.js leavesFancy 开时用；与 PACK_TEX 同源（dev/pack_gen.py 生成）。',
               'const PACK_TEX_LEAF_FANCY = {']
for _tile, _uri in sorted(fancy_out.items()):
    fancy_lines.append('%d: "%s",' % (_tile, _uri))
fancy_lines.append('};')
with open(OUT_JS, 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines) + '\n' + '\n'.join(fancy_lines) + '\n')
print('written %s: %d tiles, %d bytes' % (OUT_JS, len(out), os.path.getsize(OUT_JS)))
print('flattened tiles:', flattened)
if missing: print('MISSING:', missing)

# 拼图预览（每行 12 个、4x、带下标）
cols = 12; scale = 4
rows = (len(tiles) + cols - 1) // cols
sheet = Image.new('RGBA', (cols * 16 * scale, rows * (16 * scale + 12)), (40, 40, 40, 255))
from PIL import ImageDraw
d = ImageDraw.Draw(sheet)
for idx, (tile, im, note) in enumerate(tiles):
    sx, sy = (idx % cols) * 16 * scale, (idx // cols) * (16 * scale + 12)
    sheet.paste(im.resize((16 * scale, 16 * scale), Image.NEAREST), (sx, sy + 12))
    d.text((sx + 2, sy + 1), str(tile), fill=(255, 255, 0, 255))
sheet.save(os.path.join(TMP, 'mc_preview_atlas_pack.png'))
print('preview saved:', os.path.join(TMP, 'mc_preview_atlas_pack.png'), 'order:', [t for t, _, _ in tiles])
