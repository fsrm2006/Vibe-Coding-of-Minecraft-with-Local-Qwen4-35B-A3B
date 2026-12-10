# -*- coding: utf-8 -*-
"""提取材质包所需贴图 + 分析草/高草灰度 + 生成预览图"""
import zipfile, os, io
from PIL import Image

ZIP = r'C:\Users\26585\Desktop\原版材质包_1.12.2.zip'
OUT = os.path.join(os.environ['TEMP'], 'mcpack_extract')
os.makedirs(OUT, exist_ok=True)

WANT = [
    # blocks
    'grass_top', 'grass_side', 'dirt', 'stone', 'cobblestone', 'sand', 'planks_oak',
    'log_oak', 'log_oak_top', 'leaves_oak', 'glass', 'brick', 'water_still', 'bedrock',
    'stonebrick', 'gravel', 'snow', 'obsidian', 'glowstone', 'sandstone_normal',
    'sandstone_top', 'sandstone_bottom', 'coal_ore', 'iron_ore', 'gold_ore',
    'redstone_ore', 'diamond_ore', 'log_birch', 'log_birch_top', 'leaves_birch',
    'log_spruce', 'log_spruce_top', 'leaves_spruce', 'wool_colored_white',
    'crafting_table_top', 'crafting_table_side', 'furnace_side', 'furnace_front_off',
    'furnace_front_on', 'door_wood_lower', 'door_wood_upper', 'torch_on',
    'tallgrass', 'flower_rose', 'flower_dandelion', 'cactus_side', 'ice',
    # items
    'apple', 'apple_golden', 'porkchop_raw', 'porkchop_cooked', 'beef_raw', 'beef_cooked',
    'mutton_raw', 'mutton_cooked', 'chicken_raw', 'chicken_cooked', 'rotten_flesh',
    'stick', 'coal', 'iron_ingot', 'gold_ingot', 'diamond', 'redstone_dust', 'leather',
    'feather', 'seeds_wheat', 'flint', 'flint_and_steel', 'shears',
    'wood_pickaxe', 'stone_pickaxe', 'iron_pickaxe', 'diamond_pickaxe',
    'wood_axe', 'stone_axe', 'iron_axe', 'diamond_axe',
    'wood_shovel', 'stone_shovel', 'iron_shovel', 'diamond_shovel',
    'wood_sword', 'stone_sword', 'iron_sword', 'diamond_sword',
    'leather_helmet', 'iron_helmet', 'diamond_helmet',
    'leather_chestplate', 'iron_chestplate', 'diamond_chestplate',
    'leather_leggings', 'iron_leggings', 'diamond_leggings',
    'leather_boots', 'iron_boots', 'diamond_boots',
]

z = zipfile.ZipFile(ZIP)
names = {n.split('/')[-1]: n for n in z.namelist()}
got, miss = [], []
for w in WANT:
    key = w + '.png'
    # blocks 优先，items 兜底
    pref = next((p for p in ('assets/minecraft/textures/blocks/', 'assets/minecraft/textures/items/')
                 if p + key in set(z.namelist())), None)
    if pref:
        with z.open(pref + key) as f:
            with open(os.path.join(OUT, key), 'wb') as o:
                o.write(f.read())
        got.append(w)
    else:
        miss.append(w)
print('extracted:', len(got), 'missing:', miss)

# water_still 首帧（16x512 动画条 → 顶部 16x16）
im = Image.open(os.path.join(OUT, 'water_still.png'))
print('water_still size:', im.size)
im.crop((0, 0, 16, 16)).save(os.path.join(OUT, 'water_frame0.png'))

# 灰度分析：grass_top / grass_side / tallgrass
for n in ('grass_top', 'grass_side', 'tallgrass'):
    im = Image.open(os.path.join(OUT, n + '.png')).convert('RGBA')
    px = list(im.getdata())
    vis = [p for p in px if p[3] > 0]
    gray = [p for p in vis if max(p[:3]) - min(p[:3]) <= 16]
    print(n, 'visible:', len(vis), 'low-sat(<=16):', len(gray),
          'meanRGB:', tuple(round(sum(p[i] for p in vis) / len(vis)) for i in range(3)))

def tint_gray(img, rgb):
    """低饱和像素按亮度乘以目标色；其余保留"""
    out = Image.new('RGBA', img.size)
    src = img.load(); dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = src[x, y]
            if a == 0:
                dst[x, y] = (r, g, b, 0); continue
            sat = max(r, g, b) - min(r, g, b)
            if sat <= 16:
                lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
                dst[x, y] = (min(255, int(rgb[0] * lum)), min(255, int(rgb[1] * lum)),
                             min(255, int(rgb[2] * lum)), a)
            else:
                dst[x, y] = (r, g, b, a)
    return out

# 预览：草系列（原图 vs 染色）
grass = Image.open(os.path.join(OUT, 'grass_top.png')).convert('RGBA')
grass_s = Image.open(os.path.join(OUT, 'grass_side.png')).convert('RGBA')
tg = Image.open(os.path.join(OUT, 'tallgrass.png')).convert('RGBA')
GRASS_C = (145, 189, 89)   # 平原草色
FOLIAGE_C = (119, 171, 47) # 平原叶绿
sheet = Image.new('RGBA', (16 * 6, 16), (40, 40, 40, 255))
tiles = [grass, tint_gray(grass, GRASS_C), grass_s, tint_gray(grass_s, GRASS_C), tg, tint_gray(tg, FOLIAGE_C)]
for i, t in enumerate(tiles):
    sheet.paste(t, (i * 16, 0), t)
sheet.resize((16 * 6 * 6, 16 * 6), Image.NEAREST).save(os.path.join(os.environ['TEMP'], 'mc_preview_grass.png'))
print('grass preview saved')

# 预览：箱子/床 图集（3x 放大）
z.extract('assets/minecraft/textures/entity/chest/normal.png', OUT)
z.extract('assets/minecraft/textures/entity/bed/red.png', OUT)
Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'chest', 'normal.png')).resize((192, 192), Image.NEAREST).save(os.path.join(os.environ['TEMP'], 'mc_preview_chest.png'))
Image.open(os.path.join(OUT, 'assets', 'minecraft', 'textures', 'entity', 'bed', 'red.png')).resize((192, 192), Image.NEAREST).save(os.path.join(os.environ['TEMP'], 'mc_preview_bed.png'))
print('chest/bed preview saved')
z.close()
