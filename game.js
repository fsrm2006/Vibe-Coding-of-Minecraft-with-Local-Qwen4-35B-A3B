/* MiniCraft v3 — 简易我的世界（离线运行，依赖本地 three.min.js） */
(() => {
'use strict';
const THREE = window.THREE;
if (!THREE) {
  document.getElementById('fatal').textContent = '未找到 Three.js：请将 three.min.js 放到 index.html 同目录。';
  return;
}

// ---------- 工具 ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (x) => x * x * (3 - 2 * x);   // 0..1 缓入缓出：地形渐变混合用，避免硬阈值造成断崖
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 6682652633 + z * 2147483647) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0; h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
let WSEED = 0, WOFF = 0, WOFF2 = 0;   // r178：世界种子（偏移噪声采样坐标 → 不同种子生成不同但连贯的世界）
function setWorldSeed(s) { WSEED = s >>> 0; WOFF = (WSEED % 100003) * 0.31; WOFF2 = WOFF * 1.7; }
setWorldSeed(typeof process !== 'undefined' ? 0 : (Math.random() * 2147483647) | 0);   // r178：浏览器随机种子；headless 回归固定 0 保证确定性
function vnoise(x, z) {
  x += WOFF; z += WOFF2;   // r178：世界种子偏移
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const t = xf * xf * (3 - 2 * xf), s = zf * zf * (3 - 2 * zf);
  const a = hash3(xi, 0, zi), b = hash3(xi + 1, 0, zi), c = hash3(xi, 0, zi + 1), d = hash3(xi + 1, 0, zi + 1);
  return (a + (b - a) * t) * (1 - s) + (c + (d - c) * t) * s;
}
function fbm(x, z) { return vnoise(x, z) * 0.5 + vnoise(x * 2.3, z * 2.3) * 0.25 + vnoise(x * 4.7, z * 4.7) * 0.15 + vnoise(x * 9.1, z * 9.1) * 0.1; }
function vnoise3(x, y, z) {
  x += WOFF; y += WOFF * 0.5; z += WOFF2;   // r178：世界种子偏移
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const t = xf * xf * (3 - 2 * xf), s = yf * yf * (3 - 2 * yf), u = zf * zf * (3 - 2 * zf);
  const c000 = hash3(xi, yi, zi), c100 = hash3(xi + 1, yi, zi), c010 = hash3(xi, yi + 1, zi), c110 = hash3(xi + 1, yi + 1, zi);
  const c001 = hash3(xi, yi, zi + 1), c101 = hash3(xi + 1, yi, zi + 1), c011 = hash3(xi, yi + 1, zi + 1), c111 = hash3(xi + 1, yi + 1, zi + 1);
  const x00 = c000 + (c100 - c000) * t, x10 = c010 + (c110 - c010) * t;
  const x01 = c001 + (c101 - c001) * t, x11 = c011 + (c111 - c011) * t;
  const y0 = x00 + (x10 - x00) * s, y1 = x01 + (x11 - x01) * s;
  return y0 + (y1 - y0) * u;
}

// ---------- 程序化像素材质（方块 tile + 物品 tile + 装饰植物 tile 105~111 + 新内容 tile 112~118） ----------
const TILE = 16, NTILE = 205;   // r188：170→176；r218：→177；r219：→178；r220：→184；r222：→186（184=草径顶 185=草径侧）；r223：→192（186=海晶灯 187=书架 188=干草侧 189=干草顶 190=灵魂沙 191=花盆）；r224：→197（192=南瓜侧 193=南瓜顶 194=南瓜脸 195=唱片机侧 196=唱片机顶）；r226：→203（197金 198铁 199钻 200煤 201海晶砖 202苔石）；r227：→204（203=刷怪笼）；r238：→205（204=糖）
const villageSites = new Map();   // r221：村庄站点缓存（须早于顶部 ensureChunks 初始化，防 TDZ）
const templeSites = new Map();    // r225：沙漠神殿站点缓存（须早于顶部 ensureChunks 初始化，防 TDZ）
const dungeonSites = new Map();   // r227：地牢站点缓存（须早于顶部 ensureChunks 初始化，防 TDZ）
const mineSites = new Map();      // r228：废弃矿井站点缓存（须早于顶部 ensureChunks 初始化，防 TDZ）
function makeTile(kind) {
  const c = document.createElement('canvas'); c.width = c.height = TILE;
  const g = c.getContext('2d');
  const rnd = mulberry32(kind * 7919 + 13);
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const noiseFill = (base, variants) => {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++)
      px(x, y, variants[Math.floor(rnd() * variants.length)] || base);
  };
  // 染色羊毛（r169）：tile 137~151 直接按色表填充，省 15 个 case
  const WOOLC = {   // r198 材质校准③：染色羊毛对齐原版染料羊毛平均色（旧版系统性偏亮偏饱和）
    137: ['#ef7d1a', '#e06f0e', '#fb8b28'], 138: ['#bd44b3', '#ad34a3', '#cd54c3'], 139: ['#3fb3d9', '#31a3c9', '#4fc3e9'],
    140: ['#f5c531', '#e5b521', '#ffd541'], 141: ['#7fbf2d', '#6faf1d', '#8fcf3d'], 142: ['#d56f92', '#c55f82', '#e57fa2'],
    143: ['#5f5f5f', '#4f4f4f', '#6f6f6f'], 144: ['#a0a0a0', '#909090', '#b0b0b0'], 145: ['#159092', '#0f8082', '#25a0a2'],
    146: ['#8939b4', '#7929a4', '#9949c4'], 147: ['#3c44aa', '#2c349a', '#4c54ba'], 148: ['#7f5a3a', '#6f4a2a', '#8f6a4a'],
    149: ['#5ea532', '#4e9522', '#6eb542'], 150: ['#c22e2a', '#b21e1a', '#d23e3a'], 151: ['#20202a', '#10101a', '#30303a'],
  };
  if (WOOLC[kind]) { noiseFill(WOOLC[kind][0], WOOLC[kind]); return c; }
  // 工具：木棍柄 + 材质头（shape 0镐 1斧 2锹 3剑；tier 0木 1石 2铁 3钻）
  const TIER_HEAD = ['#8a6848', '#9a9a9a', '#d6d6d6', '#6fd6cf'];
  const TIER_HI = ['#a37e58', '#b4b4b4', '#f0f0f0', '#a8f0f0'];
  const TIER_LO = ['#6d5238', '#7f7f7f', '#a8a8a8', '#3fb6b6'];
  const drawTool = (shape, tier) => {
    g.clearRect(0, 0, 16, 16);
    g.fillStyle = '#7b5a3a';                                   // 木棍柄（右下斜杆）
    g.fillRect(7, 6, 2, 9); g.fillStyle = '#8f6b46'; g.fillRect(7, 8, 1, 5);
    const head = TIER_HEAD[tier], hi = TIER_HI[tier], lo = TIER_LO[tier];
    if (shape === 0) {                                        // 镐：横向双刃
      g.fillStyle = head; g.fillRect(3, 3, 10, 3);
      g.fillStyle = hi; g.fillRect(4, 3, 8, 1);
      g.fillStyle = lo; g.fillRect(3, 5, 10, 1);
      g.fillStyle = head; g.fillRect(2, 4, 2, 2); g.fillRect(12, 4, 2, 2);
    } else if (shape === 1) {                               // 斧：左侧斧刃
      g.fillStyle = head; g.fillRect(3, 3, 6, 5);
      g.fillStyle = hi; g.fillRect(4, 3, 4, 1);
      g.fillStyle = lo; g.fillRect(3, 7, 6, 1);
      g.fillStyle = head; g.fillRect(2, 4, 2, 3);
    } else if (shape === 2) {                               // 锹：方形铲头
      g.fillStyle = head; g.fillRect(5, 2, 6, 5);
      g.fillStyle = hi; g.fillRect(6, 2, 4, 1);
      g.fillStyle = lo; g.fillRect(5, 6, 6, 1);
    } else {                                                // 剑：竖直刃 + 护手
      g.fillStyle = head; g.fillRect(7, 1, 2, 9);
      g.fillStyle = hi; g.fillRect(7, 1, 1, 7);
      g.fillStyle = lo; g.fillRect(8, 4, 1, 6);
      g.fillStyle = '#5b4630'; g.fillRect(5, 10, 6, 2);
      g.fillStyle = '#7b5a3a'; g.fillRect(7, 12, 2, 3);
    }
  };
  // 装备：piece 0盔 1甲 2腿 3靴；tier 0皮革 1铁 2钻
  const ARMOR = [['#a0714a', '#b98a5e', '#7d5738'], ['#d8d8d8', '#f0f0f0', '#a8a8a8'], ['#5fd8d8', '#a8f0f0', '#3fb6b6']];
  const drawArmor = (piece, tier) => {
    g.clearRect(0, 0, 16, 16);
    const [base, hi, lo] = ARMOR[tier];
    if (piece === 0) {                                      // 头盔：弧形顶 + 两侧
      g.fillStyle = base; g.fillRect(3, 4, 10, 5);
      g.fillStyle = hi; g.fillRect(4, 4, 8, 2);
      g.fillStyle = lo; g.fillRect(3, 8, 10, 1);
      g.fillStyle = base; g.fillRect(2, 6, 2, 4); g.fillRect(12, 6, 2, 4);
    } else if (piece === 1) {                             // 胸甲：肩 + 躯干
      g.fillStyle = base; g.fillRect(2, 3, 12, 3);
      g.fillStyle = hi; g.fillRect(3, 3, 10, 1);
      g.fillStyle = base; g.fillRect(4, 6, 8, 7);
      g.fillStyle = lo; g.fillRect(4, 12, 8, 1);
      g.fillStyle = hi; g.fillRect(6, 7, 4, 3);
    } else if (piece === 2) {                             // 护腿：腰带 + 两条腿
      g.fillStyle = base; g.fillRect(3, 3, 10, 2);
      g.fillStyle = hi; g.fillRect(4, 3, 8, 1);
      g.fillStyle = base; g.fillRect(3, 5, 4, 8); g.fillRect(9, 5, 4, 8);
      g.fillStyle = lo; g.fillRect(3, 12, 4, 1); g.fillRect(9, 12, 4, 1);
    } else {                                              // 靴子：两只靴
      g.fillStyle = base; g.fillRect(3, 6, 4, 6); g.fillRect(9, 6, 4, 6);
      g.fillStyle = hi; g.fillRect(3, 6, 4, 1); g.fillRect(9, 6, 4, 1);
      g.fillStyle = lo; g.fillRect(2, 11, 6, 2); g.fillRect(8, 11, 6, 2);
    }
  };
  // 挖掘裂纹：stage 0..9，裂纹数量与深度递增
  const drawCrack = (stage) => {
    g.clearRect(0, 0, 16, 16);
    const n = 3 + stage * 3;
    g.strokeStyle = 'rgba(12, 12, 12, ' + (0.25 + stage * 0.06) + ')';
    g.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const x = rnd() * 16, y = rnd() * 16;
      g.beginPath(); g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 7, y + (rnd() - 0.5) * 7);
      g.stroke();
    }
    if (stage >= 6) {                                   // 后期出现大块剥落
      g.fillStyle = 'rgba(8, 8, 8, 0.35)';
      g.fillRect(Math.floor(rnd() * 12), Math.floor(rnd() * 12), 4, 3);
    }
  };
  switch (kind) {
    case 0: // 草顶
      noiseFill('#74b551', ['#7ec05e', '#69a44a', '#86c465', '#74b551']);   // r196 材质校准：对齐原版 grass_top 平均色/斑块
      for (let i = 0; i < 22; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#8fcb70');
      break;
    case 1: // 草侧面：上部绿檐 + 下部泥土
      noiseFill('#866043', ['#79553a', '#8f6b4a', '#97744f']);   // r196：原版 dirt 平均色（旧版偏粉偏亮）
      for (let x = 0; x < 16; x++) {
        const d = 2 + Math.floor(rnd() * 3);
        for (let y = 0; y < d; y++) px(x, y, ['#74b551', '#69a44a', '#7ec05e'][Math.floor(rnd() * 3)]);
      }
      break;
    case 2: noiseFill('#866043', ['#79553a', '#8f6b4a', '#97744f']); break;
    case 3: // 石头
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f', '#828282']);   // r196：原版 stone 平均灰（旧版过亮发白）
      for (let i = 0; i < 12; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#636363');
      // r211 美化：原版 stone 的软暗斑簇（2~3 像素团），替代纯散点
      for (let i = 0; i < 4; i++) { const sx = Math.floor(rnd() * 13), sy = Math.floor(rnd() * 13); g.fillStyle = 'rgba(99,99,99,0.55)'; g.fillRect(sx, sy, 2, 1); g.fillRect(sx + 1, sy + 1, 2, 1); }
      break;
    case 4: // 圆石
      noiseFill('#828282', ['#767676', '#8d8d8d']);   // r196：圆石基色随原版压暗
      // r211 美化：原版 cobblestone 是「砂浆缝包着圆石团」——实心石团+暗缝描边+团内高光，替代旧版空心圆圈
      for (let i = 0; i < 6; i++) {
        const cx = 2 + (i % 3) * 5 + Math.floor(rnd() * 2), cy = 2 + Math.floor(i / 3) * 7 + Math.floor(rnd() * 3);
        g.fillStyle = ['#8d8d8d', '#7a7a7a', '#959595'][Math.floor(rnd() * 3)];
        g.beginPath(); g.arc(cx, cy, 2.6 + rnd() * 1.2, 0, 6.28); g.fill();
        g.strokeStyle = '#565656'; g.lineWidth = 1;
        g.beginPath(); g.arc(cx, cy, 2.6 + rnd() * 0.2, 0, 6.28); g.stroke();
        g.fillStyle = '#a0a0a0'; g.fillRect(cx - 1, cy - 2, 2, 1);
      }
      break;
    case 5: noiseFill('#e3d9a0', ['#efe3ac', '#d9cd92', '#e6daa2']); break;   // r196：原版 sand 平均色
    case 6: // 木板
      noiseFill('#b8905f', ['#c19a68', '#ab8255']);
      // r211 美化：原版 planks 每板横纹+错缝竖接头+板内细木纹丝
      for (let y = 3, i = 0; y < 16; y += 4, i++) {
        g.fillStyle = '#8f6b44'; g.fillRect(0, y, 16, 1);
        g.fillStyle = '#a37c50'; g.fillRect(i % 2 ? 8 : 3, y - 3, 1, 3);
        g.fillStyle = '#c9a271';
        for (let k = 0; k < 3; k++) g.fillRect(1 + Math.floor(rnd() * 14), y - 3 + Math.floor(rnd() * 3), 2, 1);
      }
      break;
    case 7: // 原木侧面（树皮纵纹）
      noiseFill('#75543a', ['#826045', '#6a4c31', '#75543a']);   // r196：对齐原版 oak_log 树皮平均色
      for (let x = 1; x < 16; x += 3) { g.fillStyle = '#55402a'; g.fillRect(x, 0, 1, 16); }
      break;
    case 8: // 原木顶（年轮）
      noiseFill('#b08c56', ['#a5814d', '#bb9760']);   // r196：对齐原版 oak_log_top 平均色
      g.fillStyle = '#6b5131'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);   // r183：树皮描边
      g.strokeStyle = '#7a5c34';
      for (let r = 2; r < 8; r += 2) { g.beginPath(); g.arc(8, 8, r, 0, 6.28); g.stroke(); }
      g.fillStyle = '#63482c'; g.fillRect(7, 7, 2, 2);   // r183：中心髓心
      break;
    case 9: // 橡树叶
      noiseFill('#5c9a46', ['#4f873b', '#6fb257', '#416632']);   // r196：对齐原版 oak_leaves 平均色
      for (let i = 0; i < 24; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), rnd() > 0.5 ? '#315226' : '#82ba6e');
      break;
    case 10: // 玻璃
      // r211 美化+合并白边：边框像素只留在「整块玻璃轮廓」边——相连边由建网格 UV 内移 1.5px 剔除（game.js 玻璃 UV 分支）
      g.fillStyle = 'rgba(198,232,248,0.22)'; g.fillRect(0, 0, 16, 16);
      g.strokeStyle = 'rgba(232,247,255,0.8)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, 15, 15);
      g.strokeStyle = 'rgba(255,255,255,0.38)'; g.beginPath(); g.moveTo(3, 12); g.lineTo(12, 3); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.moveTo(5, 13); g.lineTo(13, 5); g.stroke();
      break;
    case 11: // 砖块
      // r211 美化：原版 bricks=砂浆底+错缝砖块（每砖微色差+顶缘高光），替代旧版整面噪点+细缝
      g.fillStyle = '#d8c9b8'; g.fillRect(0, 0, 16, 16);
      for (let row = 0; row < 4; row++) {
        for (let bx = (row % 2 ? -4 : 0); bx < 16; bx += 8) {
          g.fillStyle = ['#a8523d', '#9c4a38', '#b25c46'][Math.floor(rnd() * 3)];
          g.fillRect(bx, row * 4, 7, 3);
          g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(bx, row * 4, 7, 1);
        }
      }
      break;
    case 12: // 水
      noiseFill('#3f6fce', ['#4a7fdd', '#3765b8']);   // r196：对齐原版 water 平均蓝（旧版偏暗偏紫）
      for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x++) if ((x + y * 2) % 7 < 2) px(x, y, '#5b8ae0');
      break;
    case 13: // 基岩
      noiseFill('#3b3b3b', ['#2e2e2e', '#4a4a4a', '#565656']);
      break;
    case 14: // 石砖
      noiseFill('#8a8a8a', ['#828282', '#949494']);   // r196：石砖基色随原版 stone 压暗
      g.fillStyle = '#5f5f5f';
      for (let row = 0; row < 4; row++) { g.fillRect(0, row * 4 + 3, 16, 1); g.fillRect(row % 2 ? 7 : 11, row * 4, 1, 3); }
      break;
    case 15: // 砂砾
      noiseFill('#8f8979', ['#9b9484', '#847d6d', '#a8a08d']);
      for (let i = 0; i < 18; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#6f6758');
      break;
    case 16: // 雪
      noiseFill('#f4f7fa', ['#ffffff', '#e8eef4']);
      break;
    case 17: // 黑曜石
      noiseFill('#241f33', ['#2e2740', '#1c1728']);
      for (let i = 0; i < 10; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#4a3f66');
      break;
    case 18: {   // 荧石（r170 严格原版材质包 1.12.2：16×16 像素级复刻 glowstone.png）
      const PAL = ['#4f3810', '#726f49', '#7a5b2c', '#c08f46', '#ffbc5e', '#f9d49c', '#ffffff'];
      const G = ['4200004211144321', '2630143601425630', '2201210201103301', '1014221014210011',
        '0143553043201144', '0225665236001465', '1003554020112350', '1110240101421201',
        '4321020114320114', '6550101423630114', '2201111102320110', '0012014410201211',
        '1143010261014320', '1456501030143630', '1256320100122220', '1033220111100001'];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, PAL[+G[y][x]]);
      break;
    }
    case 19: // 砂岩
      noiseFill('#d8c48f', ['#cfba82', '#e2cf9c']);
      g.fillStyle = '#b9a271'; g.fillRect(0, 5, 16, 1); g.fillRect(0, 11, 16, 1);
      break;
    case 20: // 煤矿石
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f']);   // r196：矿石基底随 stone 校准
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); px(x, y, '#2b2b2b'); px(x + 1, y, '#333'); px(x, y + 1, '#242424'); }
      break;
    case 21: // 铁矿石
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f']);
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); px(x, y, '#c9a184'); px(x + 1, y, '#d6b096'); px(x, y + 1, '#b98a6c'); }
      break;
    case 22: // 白桦原木侧
      noiseFill('#e0d7ba', ['#ebe2c8', '#d3c9a8']);   // 暖奶油调：抵消天光冷色温带来的发灰感
      for (let i = 0; i < 5; i++) { const x = 1 + Math.floor(rnd() * 13); g.fillStyle = '#4a4238'; g.fillRect(x, Math.floor(rnd() * 12), 2, 3); }
      break;
    case 23: // 白桦原木顶
      noiseFill('#d6cba6', ['#e0d7ba', '#cbc09c']);
      // r183：年轮加对比 + 树皮描边 + 中心髓心——旧版环色过淡，远处/阴影下看不出切面与年轮
      g.fillStyle = '#8a7f5e'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      g.strokeStyle = '#7d7252'; g.lineWidth = 1; for (let r = 2; r < 8; r += 2) { g.beginPath(); g.arc(8, 8, r, 0, 6.28); g.stroke(); }
      g.fillStyle = '#6e6548'; g.fillRect(7, 7, 2, 2);
      break;
    case 24: // 白桦叶
      noiseFill('#6fa04f', ['#5f8e44', '#7dad5c', '#4f7a38']);
      for (let i = 0; i < 20; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), rnd() > 0.5 ? '#3c5c2c' : '#87b76e');
      break;
    case 25: // 云杉原木侧
      noiseFill('#4d3a24', ['#59452c', '#42311d']);
      for (let x = 1; x < 16; x += 3) { g.fillStyle = '#332518'; g.fillRect(x, 0, 1, 16); }
      break;
    case 26: // 云杉原木顶
      noiseFill('#7d6142', ['#8a6d4c', '#715539']);
      g.fillStyle = '#54402b'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      g.strokeStyle = '#54402b'; g.lineWidth = 1; for (let r = 2; r < 8; r += 2) { g.beginPath(); g.arc(8, 8, r, 0, 6.28); g.stroke(); }
      g.fillStyle = '#4a3826'; g.fillRect(7, 7, 2, 2);
      break;
    case 27: // 云杉叶
      noiseFill('#3d6b4a', ['#356042', '#487757', '#2c5238']);
      for (let i = 0; i < 20; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), rnd() > 0.5 ? '#22402c' : '#5a8563');
      break;
    case 28: // 苹果（物品图标）
      g.fillStyle = '#c8322e'; g.beginPath(); g.arc(8, 9, 5.5, 0, 6.28); g.fill();
      g.fillStyle = '#e05a4c'; g.beginPath(); g.arc(6, 7, 2.4, 0, 6.28); g.fill();
      g.fillStyle = '#4a7a34'; g.fillRect(8, 2, 1, 4); g.fillStyle = '#5f9542'; g.fillRect(9, 3, 3, 2);
      break;
    case 29: // 猪排（物品图标）
      g.fillStyle = '#e0a08a'; g.beginPath(); g.ellipse(8, 8, 5.6, 4.2, 0.35, 0, 6.28); g.fill();
      g.fillStyle = '#c77f68'; g.beginPath(); g.ellipse(8, 8, 3.6, 2.4, 0.35, 0, 6.28); g.fill();
      g.fillStyle = '#f3c9b2'; g.beginPath(); g.ellipse(6, 6, 1.8, 1.2, 0.35, 0, 6.28); g.fill();
      break;
    case 30: // 火把图标（r229：细木棍 + 黄色→淡黄火焰头，不再偏橙；手持/物品栏通用）
      g.fillStyle = '#7b5a3a'; g.fillRect(7, 7, 2, 9);
      g.fillStyle = '#8f6b46'; g.fillRect(7, 10, 1, 5);
      g.fillStyle = '#e9b41c'; g.fillRect(6, 3, 4, 5);
      g.fillStyle = '#f8d848'; g.fillRect(6, 4, 4, 3);
      g.fillStyle = '#fff3b0'; g.fillRect(7, 4, 2, 2);
      g.fillStyle = '#ffd255'; g.fillRect(6, 7, 4, 1);
      break;
    case 31: // 橡木门（外框 + 三块竖板 + 铰链与把手）
      noiseFill('#a97f52', ['#bb9166', '#93694a']);
      g.fillStyle = '#7b5a3c';
      g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); g.fillRect(0, 0, 2, 16); g.fillRect(14, 0, 2, 16);
      g.fillStyle = '#6f5236'; g.fillRect(5, 2, 1, 12); g.fillRect(10, 2, 1, 12);
      g.fillStyle = '#c9a87f';
      g.fillRect(2, 3, 3, 1); g.fillRect(6, 3, 4, 1); g.fillRect(11, 3, 3, 1);
      g.fillRect(2, 7, 3, 1); g.fillRect(6, 7, 4, 1); g.fillRect(11, 7, 3, 1);
      g.fillStyle = '#7c5d40';
      g.fillRect(2, 10, 3, 1); g.fillRect(6, 10, 4, 1); g.fillRect(11, 10, 3, 1);
      g.fillStyle = '#543b26'; g.fillRect(0, 4, 2, 2); g.fillRect(0, 10, 2, 2);   // 铰链（门板低侧）
      g.fillStyle = '#d9b98c'; g.fillRect(12, 7, 2, 2); g.fillStyle = '#6b4e31'; g.fillRect(12, 8, 1, 1);
      break;
    case 32: // 栅栏（木柱）
      noiseFill('#7d5c3d', ['#8d6b48', '#6b4e31']);
      g.fillStyle = '#5c452c'; g.fillRect(5, 0, 1, 16); g.fillRect(10, 0, 1, 16);
      g.fillStyle = '#95704a'; g.fillRect(6, 0, 4, 2);
      break;
    case 33: // 白色羊毛
      noiseFill('#e8e6e1', ['#f2f0ea', '#dcd9d2']);
      for (let i = 0; i < 24; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), rnd() > 0.5 ? '#f7f5f0' : '#d2cec6');
      break;
    case 34: // 牛肉（物品图标）
      g.fillStyle = '#9a4b34'; g.beginPath(); g.ellipse(8, 8, 5.8, 4.4, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#b5654a'; g.beginPath(); g.ellipse(8, 8, 3.8, 2.6, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#e8d8c8'; g.beginPath(); g.ellipse(10, 6, 1.6, 1, -0.3, 0, 6.28); g.fill();
      break;
    case 35: // 羊肉（物品图标）
      g.fillStyle = '#b87a62'; g.beginPath(); g.ellipse(8, 8, 5.4, 4, 0.4, 0, 6.28); g.fill();
      g.fillStyle = '#c98f74'; g.beginPath(); g.ellipse(8, 8, 3.4, 2.2, 0.4, 0, 6.28); g.fill();
      g.fillStyle = '#efdcc6'; g.beginPath(); g.ellipse(6, 7, 1.4, 1, 0.4, 0, 6.28); g.fill();
      break;
    case 36: // 火把棍（r185 美化：素浅木底 + 少量木纹深点与两条亮竖边，杆身不再发暗发黑）
      noiseFill('#a8815a', ['#b28a62', '#9c7650']);
      g.fillStyle = '#8a6844'; g.fillRect(5, 3, 1, 2); g.fillRect(9, 7, 1, 2); g.fillRect(6, 12, 1, 2);   // 少量木纹深点点缀
      g.fillStyle = '#c49a6e'; g.fillRect(2, 0, 1, 16); g.fillRect(13, 0, 1, 16);                          // 两条亮竖边提亮杆身
      break;
    case 37: // 火把火头（r229：黄色+淡黄基调——外圈金黄 → 中圈亮黄 → 核淡黄，不再偏橙红）
      g.fillStyle = '#e9b41c'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#f2c520'; g.fillRect(2, 2, 12, 12);
      g.fillStyle = '#f8d848'; g.fillRect(4, 4, 8, 8);
      g.fillStyle = '#fbe98a'; g.fillRect(6, 6, 4, 4);
      g.fillStyle = '#fff4c2'; g.fillRect(7, 7, 2, 2);
      break;
    case 38: // 工作台顶（台面 + 深色网格纹路）
      noiseFill('#b8905f', ['#c19a68', '#ab8255']);
      g.fillStyle = '#6e5236';
      for (let i = 2; i < 16; i += 4) { g.fillRect(i, 0, 1, 16); g.fillRect(0, i, 16, 1); }
      g.fillStyle = '#8f6b44'; g.fillRect(3, 3, 4, 4); g.fillRect(9, 9, 4, 4);
      break;
    case 39: // 工作台侧面（原木台面 + 工具图案：锯/斧）
      noiseFill('#8a6848', ['#95734f', '#7c5e3f']);
      g.fillStyle = '#6e5236'; g.fillRect(0, 0, 16, 3);
      g.fillStyle = '#c9a87f'; g.fillRect(0, 0, 16, 1);
      g.fillStyle = '#4f3a26';           // 锯柄
      g.fillRect(4, 6, 2, 8); g.fillStyle = '#b8b8b8'; g.fillRect(6, 6, 6, 2);   // 锯刃
      g.fillStyle = '#4f3a26';           // 斧
      g.fillRect(11, 7, 2, 7); g.fillStyle = '#cfcfcf'; g.fillRect(9, 7, 4, 3);
      break;
    case 40: // 熔炉侧面（石砖外壳）
      noiseFill('#8f8f8f', ['#9a9a9a', '#858585']);
      g.fillStyle = '#6d6d6d';
      for (let row = 0; row < 4; row++) g.fillRect(0, row * 4 + 3, 16, 1);
      break;
    case 41: // 熔炉正面（黑色炉口 + 石砖边）
      noiseFill('#8f8f8f', ['#9a9a9a', '#858585']);
      g.fillStyle = '#6d6d6d';
      for (let row = 0; row < 4; row++) g.fillRect(0, row * 4 + 3, 16, 1);
      g.fillStyle = '#1b1b1b'; g.fillRect(4, 6, 8, 7);
      g.fillStyle = '#2c2c2c'; g.fillRect(5, 7, 6, 5);
      break;
    case 42: // 熔炉正面（燃烧：炉口橙红发光）
      noiseFill('#8f8f8f', ['#9a9a9a', '#858585']);
      g.fillStyle = '#6d6d6d';
      for (let row = 0; row < 4; row++) g.fillRect(0, row * 4 + 3, 16, 1);
      g.fillStyle = '#2a1810'; g.fillRect(4, 6, 8, 7);
      g.fillStyle = '#ff8a30'; g.fillRect(5, 8, 6, 5);
      g.fillStyle = '#ffd27a'; g.fillRect(6, 9, 4, 3);
      break;
    case 43: // 箱子侧面/图标：竖纹木板 + 深色边框 + 灰金属锁扣（原版箱子样式）
      noiseFill('#a5805a', ['#b08c64', '#98754f']);
      g.fillStyle = '#8a6a46'; for (let i = 3; i < 16; i += 4) g.fillRect(i, 1, 1, 14);      // 竖纹板缝
      g.fillStyle = '#3d2c1c'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);   // 深色边框
      g.fillStyle = '#57432e'; g.fillRect(1, 7, 14, 1);                                      // 中部横缝
      g.fillStyle = '#c8c8d0'; g.fillRect(6, 6, 4, 4);                                      // 锁扣金属板
      g.fillStyle = '#8f8f9a'; g.fillRect(6, 8, 4, 2);
      g.fillStyle = '#2f2f36'; g.fillRect(7, 8, 2, 2);                                      // 锁孔
      break;
    case 44: // 箱子顶：横纹木板 + 深色边框
      noiseFill('#b08c64', ['#a5805a', '#bd9871']);
      g.fillStyle = '#98754f'; for (let i = 3; i < 16; i += 4) g.fillRect(1, i, 14, 1);
      g.fillStyle = '#3d2c1c'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      break;
    case 102: // 床毯（被子：红底 + 绗缝横排针脚 + 上缘高光，中间不再有木头）
      noiseFill('#b23c33', ['#be463c', '#9e342c']);   // r197：对齐原版红毯深红（旧版偏橙亮）
      g.fillStyle = '#932f27'; for (let i = 3; i < 16; i += 5) g.fillRect(0, i, 16, 1);   // 绗缝横排
      g.fillStyle = '#c05044'; g.fillRect(0, 0, 16, 2);
      g.fillStyle = '#cc5a4c'; for (let i = 2; i < 16; i += 5) g.fillRect(0, i + 1, 16, 1); // 针脚间高光
      break;
    case 126: // 床物品图标（横放顶视图：木框 + 红毯 + 白枕 + 枕毯分界一道）
      g.fillStyle = '#9a7551'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#b23c33'; g.fillRect(1, 1, 14, 14);
      g.fillStyle = '#c05044'; g.fillRect(1, 1, 14, 2);
      g.fillStyle = '#932f27'; g.fillRect(1, 12, 14, 3);
      g.fillStyle = '#f2ece1'; g.fillRect(1, 1, 4, 14);          // 枕头
      g.fillStyle = '#e3d8c6'; g.fillRect(1, 12, 4, 3);
      g.fillStyle = '#d8b79c'; g.fillRect(5, 1, 1, 14);           // 枕毯分界
      g.fillStyle = '#7f5d40'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      break;
    case 128: // 箱子侧面（无锁扣：竖纹木板 + 深色边框 + 中部横缝；锁扣只在正面 43）
      noiseFill('#a5805a', ['#b08c64', '#98754f']);
      g.fillStyle = '#8a6a46'; for (let i = 3; i < 16; i += 4) g.fillRect(i, 1, 1, 14);
      g.fillStyle = '#3d2c1c'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      g.fillStyle = '#57432e'; g.fillRect(1, 7, 14, 1);
      break;
    case 129: // 耕地（r169）：湿土 + 平行犁沟
      noiseFill('#7a5230', ['#86603a', '#6e4828']);
      g.fillStyle = '#5d3c20'; for (let i = 2; i < 16; i += 4) g.fillRect(0, i, 16, 1);
      g.fillStyle = '#967048'; for (let i = 4; i < 16; i += 4) g.fillRect(0, i, 16, 1);
      break;
    case 130: // 小麦幼苗（r169）：透明底 + 两三根嫩绿短苗
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#4f9c2d'; g.fillRect(3, 10, 1, 6); g.fillRect(8, 12, 1, 4); g.fillRect(12, 11, 1, 5);
      g.fillStyle = '#63b83a'; g.fillRect(4, 9, 1, 3); g.fillRect(12, 9, 1, 3);
      break;
    case 131: // 小麦中期（r169）：更高的绿茎
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#57a832'; g.fillRect(2, 6, 1, 10); g.fillRect(6, 4, 1, 12); g.fillRect(10, 6, 1, 10); g.fillRect(13, 8, 1, 8);
      g.fillStyle = '#6cc23e'; g.fillRect(3, 5, 1, 6); g.fillRect(10, 3, 1, 6);
      break;
    case 132: // 小麦成熟（r169）：金黄茎 + 穗
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#c9a227'; g.fillRect(2, 5, 1, 11); g.fillRect(6, 3, 1, 13); g.fillRect(10, 5, 1, 11); g.fillRect(13, 7, 1, 9);
      g.fillStyle = '#e8c545'; g.fillRect(1, 3, 3, 3); g.fillRect(5, 1, 3, 3); g.fillRect(9, 3, 3, 3); g.fillRect(12, 5, 3, 3);
      g.fillStyle = '#f5df6b'; g.fillRect(2, 2, 1, 1); g.fillRect(6, 1, 1, 1); g.fillRect(10, 2, 1, 1);
      break;
    case 133: // 营火侧面（r184：不透明原木堆叠侧壁——旧版透明底导致相邻面透视 + 十字板观感）
      g.fillStyle = '#6e4c2c'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#7d5834'; g.fillRect(0, 1, 16, 3); g.fillRect(0, 9, 16, 3);
      g.fillStyle = '#5a3d22'; g.fillRect(0, 4, 16, 1); g.fillRect(0, 8, 16, 1); g.fillRect(0, 12, 16, 1);
      g.fillStyle = '#8a6238'; g.fillRect(2, 2, 12, 1); g.fillRect(3, 10, 11, 1);
      g.fillStyle = '#4f371f'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1);
      break;
    case 137: // 营火顶面（r184：原版式俯视——外圈原木环 + 中心火口火苗；手持物品图标同步变正确）
      g.fillStyle = '#6e4c2c'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#5a3d22'; g.fillRect(0, 0, 16, 3); g.fillRect(0, 13, 16, 3); g.fillRect(0, 0, 3, 16); g.fillRect(13, 0, 3, 16);
      g.fillStyle = '#7d5834'; g.fillRect(3, 3, 10, 2); g.fillRect(3, 11, 10, 2); g.fillRect(3, 5, 2, 6); g.fillRect(11, 5, 2, 6);
      g.fillStyle = '#3d2c1c'; g.fillRect(5, 5, 6, 6);
      g.fillStyle = '#e8722a'; g.fillRect(6, 6, 4, 4); g.fillStyle = '#f5b03a'; g.fillRect(7, 7, 2, 2);
      break;
    case 134: // 岩浆（r174）：更亮的熔融橙红 + 白热裂纹 + 暗壳浮岩（发光感更强）
      noiseFill('#e8641a', ['#f5801f', '#d24e0c', '#ff9a3a']);
      g.fillStyle = '#ffe27a'; for (let i = 0; i < 7; i++) { const x = Math.floor(rnd() * 14), y = Math.floor(rnd() * 14); px(x, y, '#ffe27a'); px(x + 1, y, '#ffb43a'); }
      g.fillStyle = '#fff0b0'; for (let i = 0; i < 3; i++) { const x = Math.floor(rnd() * 15), y = Math.floor(rnd() * 15); px(x, y, '#fff0b0'); }
      g.fillStyle = '#8a3608'; for (let i = 0; i < 4; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); g.fillRect(x, y, 3, 1); }
      break;
    case 170: // 梯子（r188）：贴墙 cutout——双竖轨 + 三横档 + 轨侧暗边，透明底
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8a6238'; g.fillRect(2, 0, 2, 16); g.fillRect(12, 0, 2, 16);
      g.fillStyle = '#6e4c2c'; g.fillRect(2, 0, 1, 16); g.fillRect(13, 0, 1, 16);
      g.fillStyle = '#9a7242'; g.fillRect(4, 2, 8, 2); g.fillRect(4, 7, 8, 2); g.fillRect(4, 12, 8, 2);
      g.fillStyle = '#5a3d22'; g.fillRect(4, 3, 8, 1); g.fillRect(4, 8, 8, 1); g.fillRect(4, 13, 8, 1);
      break;
    case 178: // 红石粉（r220）：透明底 + 十字红线（亮度由顶点乘数调：灭 0.45 / 亮 1.5）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b32222'; g.fillRect(0, 6, 16, 4); g.fillRect(6, 0, 4, 16);
      g.fillStyle = '#d43a3a'; g.fillRect(0, 7, 16, 1); g.fillRect(7, 0, 1, 16);
      break;
    case 179: // 拉杆座（r220）：圆石座
      g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#6e6e6e'; g.fillRect(2, 2, 5, 4); g.fillRect(9, 6, 5, 4); g.fillRect(4, 10, 6, 4);
      g.fillStyle = '#a5a5a5'; g.fillRect(0, 0, 16, 1);
      break;
    case 180: // 拉杆杆-灭（r220）：透明底 + 灰杆 + 灰 knob
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8a8a8a'; g.fillRect(7, 4, 2, 10); g.fillRect(6, 2, 4, 3);
      break;
    case 181: // 拉杆杆-亮（r220）：亮杆 + 红 knob
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b8b8b8'; g.fillRect(7, 4, 2, 10); g.fillStyle = '#cc3322'; g.fillRect(5, 1, 6, 4);
      break;
    case 182: // 红石灯-灭（r220）：木棕 + 边框
      g.fillStyle = '#6e4c2c'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#5a3d22'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); g.fillRect(0, 0, 2, 16); g.fillRect(14, 0, 2, 16);
      g.fillStyle = '#7a5a32'; g.fillRect(3, 3, 10, 10);
      break;
    case 183: // 红石灯-亮（r220）：橙亮面 + 亮心
      g.fillStyle = '#e8a33d'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#ffd27a'; g.fillRect(2, 2, 12, 12);
      g.fillStyle = '#ffe9b8'; g.fillRect(5, 5, 6, 6);
      break;
    case 177: // 堆肥桶（r219）：木箱身 + 竖板纹 + 上下箍带（原版侧面风格简化）
      g.fillStyle = '#9a7242'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#7a5a32'; g.fillRect(3, 0, 1, 16); g.fillRect(7, 0, 1, 16); g.fillRect(11, 0, 1, 16);
      g.fillStyle = '#5c4322'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2);
      g.fillStyle = '#b8905c'; g.fillRect(0, 7, 16, 1);
      break;
    case 174: // 烟熏炉（r218）：灰身 + 原木横带 + 下口（原版侧面风格简化）
      g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#6e4c2c'; g.fillRect(0, 2, 16, 3); g.fillRect(0, 11, 16, 3);
      g.fillStyle = '#3a3a3a'; g.fillRect(4, 7, 8, 4);
      g.fillStyle = '#5c5c5c'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1);
      break;
    case 175: // 高炉（r218）：浅灰身 + 铁锭点缀 + 下口
      g.fillStyle = '#9aa0a6'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#d8d8d8'; g.fillRect(2, 3, 3, 2); g.fillRect(11, 3, 3, 2); g.fillRect(6, 12, 4, 2);
      g.fillStyle = '#3a3a3a'; g.fillRect(4, 7, 8, 4);
      g.fillStyle = '#7a8086'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1);
      break;
    case 176: // 平滑石头（r218）：均匀浅灰 + 边线（原版 smooth stone 风格）
      g.fillStyle = '#a8a8a8'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#8f8f8f'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16);
      g.fillStyle = '#bcbcbc'; g.fillRect(2, 2, 12, 12);
      break;
    case 173: // 鸡蛋（r217）：透明底 + 奶油色椭圆蛋 + 淡斑（原版物品图标风格）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8dcc4'; g.fillRect(5, 4, 6, 9); g.fillRect(4, 6, 8, 5); g.fillRect(6, 3, 4, 1); g.fillRect(6, 13, 4, 1);
      g.fillStyle = '#d8c8a8'; g.fillRect(5, 10, 6, 2); g.fillRect(6, 5, 2, 2);
      g.fillStyle = '#f4ecd8'; g.fillRect(6, 4, 3, 2);
      break;
    case 171: // TNT（r207）：红身 + 白带黑「TNT」字（原版侧面纹理）
      g.fillStyle = '#9e2b25'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#b8352c'; g.fillRect(0, 0, 16, 3); g.fillRect(0, 13, 16, 3);
      g.fillStyle = '#e8e4dc'; g.fillRect(0, 6, 16, 5);
      g.fillStyle = '#1c1c1c';
      g.fillRect(2, 7, 3, 1); g.fillRect(3, 8, 1, 2);                       // T
      g.fillRect(6, 7, 1, 3); g.fillRect(7, 8, 1, 1); g.fillRect(8, 7, 1, 3); // N
      g.fillRect(11, 7, 3, 1); g.fillRect(12, 8, 1, 2);                     // T
      break;
    case 172: // 骨粉（r207）：透明底 + 白色粉末堆（原版图标风格）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#f2f0e6'; g.fillRect(4, 9, 8, 3); g.fillRect(6, 7, 4, 2);
      g.fillStyle = '#d8d4c4'; g.fillRect(4, 11, 8, 1); g.fillRect(5, 6, 2, 1); g.fillRect(10, 8, 2, 1);
      break;
    case 135: // 甘蔗（r238 更名；r174 起程序化兜底，原版 reeds 贴图优先覆盖）：实心绿色茎柱 + 纵向纹理 + 节，满格高、堆叠相连不浮空
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#3f8f4a'; g.fillRect(4, 0, 8, 16);
      g.fillStyle = '#57ab60'; g.fillRect(5, 0, 2, 16); g.fillRect(9, 0, 1, 16);
      g.fillStyle = '#2f7038'; g.fillRect(4, 0, 1, 16); g.fillRect(11, 0, 1, 16);
      g.fillStyle = '#2f7038'; g.fillRect(4, 5, 8, 1); g.fillRect(4, 11, 8, 1);
      break;
    case 136: // 蓝花/矢车菊（r184 贴原版 16×16 sprite：蓝瓣横带 + 紫蓝花心（无黄心）+ 主茎通底 + 斜向叶）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#4d8f4d'; g.fillRect(7, 8, 2, 8);          // 主茎 2px 通底
      g.fillStyle = '#3a7a3a'; g.fillRect(7, 12, 1, 4);          // 茎深色边
      g.fillStyle = '#57a05f'; g.fillRect(4, 10, 2, 2); g.fillRect(5, 12, 2, 2);   // 左斜叶两片
      g.fillStyle = '#3a7a3a'; g.fillRect(4, 11, 1, 1); g.fillRect(5, 13, 1, 1);
      g.fillStyle = '#57a05f'; g.fillRect(9, 13, 1, 1);          // 右小叶
      g.fillStyle = '#6f9fe8'; g.fillRect(5, 4, 2, 1); g.fillRect(9, 4, 3, 1);     // 花头上排亮瓣
      g.fillStyle = '#3e68d8'; g.fillRect(3, 5, 2, 1); g.fillRect(6, 5, 2, 1); g.fillRect(9, 5, 4, 1);  // 中排横带（含左右突瓣）
      g.fillStyle = '#6f9fe8'; g.fillRect(5, 5, 1, 1); g.fillRect(8, 4, 1, 1);
      g.fillStyle = '#3e68d8'; g.fillRect(6, 6, 2, 1); g.fillRect(9, 6, 2, 1);     // 下排蓝瓣
      g.fillStyle = '#5f4fa0'; g.fillRect(8, 5, 1, 2); g.fillRect(8, 7, 1, 1);     // 紫蓝花心（原版特征，无黄心）
      break;
    case 152: // 指南针（r169）：红针 + 银环
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#c8c8c8'; g.fillRect(4, 2, 8, 12); g.fillRect(2, 4, 12, 8);
      g.fillStyle = '#e8e8e8'; g.fillRect(5, 3, 6, 10);
      g.fillStyle = '#3a3a3a'; g.fillRect(7, 4, 2, 8);
      g.fillStyle = '#d23f2e'; g.fillRect(7, 4, 2, 4);
      g.fillStyle = '#f0f0f0'; g.fillRect(7, 8, 2, 4);
      break;
    case 153: // 地图（r169）：羊皮纸 + 海岸线 + 红点
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#d8cfa8'; g.fillRect(2, 2, 12, 12);
      g.fillStyle = '#c8bf98'; g.fillRect(2, 2, 12, 1);
      g.fillStyle = '#7fa8c8'; g.fillRect(4, 8, 5, 4); g.fillRect(9, 4, 3, 3);
      g.fillStyle = '#9a8f68'; g.fillRect(6, 4, 1, 4); g.fillRect(7, 7, 4, 1);
      g.fillStyle = '#d23f2e'; g.fillRect(9, 9, 2, 2);
      break;
    case 154: // 生鱼（r169）：银蓝鱼身 + 尾鳍
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8fb8d8'; g.fillRect(3, 6, 8, 4); g.fillRect(4, 5, 6, 6);
      g.fillStyle = '#6f98b8'; g.fillRect(4, 5, 6, 2);
      g.fillStyle = '#8fb8d8'; g.fillRect(11, 5, 2, 6); g.fillRect(12, 4, 1, 8);
      g.fillStyle = '#202020'; g.fillRect(4, 6, 1, 1);
      break;
    case 155: // 小麦（r169）：金黄捆
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#d8b02c'; g.fillRect(4, 6, 8, 7);
      g.fillStyle = '#e8c545'; for (let i = 4; i < 12; i += 2) g.fillRect(i, 4, 1, 9);
      g.fillStyle = '#a8801c'; g.fillRect(4, 9, 8, 1);
      break;
    case 156: // 面包（r169）：烤色长条 + 割纹
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b87830'; g.fillRect(2, 5, 12, 7); g.fillRect(3, 4, 10, 9);
      g.fillStyle = '#d09048'; g.fillRect(3, 5, 10, 3);
      g.fillStyle = '#8a5820'; g.fillRect(5, 5, 1, 3); g.fillRect(8, 5, 1, 3); g.fillRect(11, 5, 1, 3);
      break;
    case 157: // 线（r169）：白色线圈
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8e8e8'; g.fillRect(5, 5, 6, 1); g.fillRect(4, 6, 1, 5); g.fillRect(11, 6, 1, 5); g.fillRect(5, 11, 6, 1);
      g.fillStyle = '#c8c8c8'; g.fillRect(6, 7, 4, 1); g.fillRect(7, 6, 1, 4);
      break;
    case 158: // 骨（r169）：白棒两端球
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8e4d8'; g.fillRect(4, 7, 8, 2); g.fillRect(3, 6, 2, 4); g.fillRect(11, 6, 2, 4);
      g.fillStyle = '#c8c4b8'; g.fillRect(4, 8, 8, 1);
      break;
    case 159: // 火药（r169）：灰堆
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#6a6a6a'; g.fillRect(4, 9, 8, 4); g.fillRect(5, 7, 6, 2);
      g.fillStyle = '#8a8a8a'; g.fillRect(6, 6, 2, 2); g.fillRect(9, 8, 2, 1);
      g.fillStyle = '#4a4a4a'; g.fillRect(5, 11, 2, 1); g.fillRect(9, 10, 2, 1);
      break;
    case 160: // 箭（r169）：杆 + 镞 + 羽
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8a6238'; g.fillRect(7, 3, 1, 10);
      g.fillStyle = '#c8c8c8'; g.fillRect(6, 1, 3, 3);
      g.fillStyle = '#e8e8e8'; g.fillRect(6, 12, 3, 1); g.fillRect(7, 13, 1, 2);
      break;
    case 161: // 锄（r169）：横刃 + 柄
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#7b5a3a'; g.fillRect(7, 4, 2, 10);
      g.fillStyle = '#9a9a9a'; g.fillRect(4, 3, 7, 2); g.fillStyle = '#c0c0c0'; g.fillRect(4, 3, 7, 1);
      break;
    case 162: // 钓鱼竿（r169）：斜杆 + 线
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8a6238'; g.fillRect(10, 2, 2, 2); g.fillRect(9, 4, 2, 2); g.fillRect(8, 6, 2, 2); g.fillRect(7, 8, 2, 2); g.fillRect(6, 10, 2, 4);
      g.fillStyle = '#e8e8e8'; g.fillRect(10, 4, 1, 6); g.fillRect(9, 10, 1, 2);
      break;
    case 163: // 桶（r169）：铁桶
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b8b8b8'; g.fillRect(4, 4, 8, 9); g.fillStyle = '#d8d8d8'; g.fillRect(4, 4, 8, 2);
      g.fillStyle = '#8a8a8a'; g.fillRect(4, 12, 8, 1); g.fillRect(5, 2, 6, 1);
      break;
    case 164: // 水桶（r169）：桶 + 蓝水面
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b8b8b8'; g.fillRect(4, 4, 8, 9); g.fillStyle = '#8a8a8a'; g.fillRect(4, 12, 8, 1);
      g.fillStyle = '#3f7fb8'; g.fillRect(5, 5, 6, 3); g.fillStyle = '#6fb0e0'; g.fillRect(5, 5, 6, 1);
      break;
    case 165: // 岩浆桶（r169）：桶 + 岩浆面
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b8b8b8'; g.fillRect(4, 4, 8, 9); g.fillStyle = '#8a8a8a'; g.fillRect(4, 12, 8, 1);
      g.fillStyle = '#d65a10'; g.fillRect(5, 5, 6, 3); g.fillStyle = '#f08428'; g.fillRect(5, 5, 6, 1);
      break;
    case 166: // 红染料
      g.clearRect(0, 0, 16, 16); g.fillStyle = '#c22e2a'; g.fillRect(5, 4, 6, 9); g.fillStyle = '#e04a46'; g.fillRect(5, 4, 6, 2);
      break;
    case 167: // 黄染料
      g.clearRect(0, 0, 16, 16); g.fillStyle = '#e8b81c'; g.fillRect(5, 4, 6, 9); g.fillStyle = '#f8d03c'; g.fillRect(5, 4, 6, 2);
      break;
    case 168: // 绿染料
      g.clearRect(0, 0, 16, 16); g.fillStyle = '#3f9c2d'; g.fillRect(5, 4, 6, 9); g.fillStyle = '#5fbc4d'; g.fillRect(5, 4, 6, 2);
      break;
    case 169: // 蓝染料
      g.clearRect(0, 0, 16, 16); g.fillStyle = '#2d4fb5'; g.fillRect(5, 4, 6, 9); g.fillStyle = '#4d6fd5'; g.fillRect(5, 4, 6, 2);
      break;
    case 45: // 金矿石（石头底 + 亮黄斑）
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f']);   // r197：矿石基底随 r196 stone 校准
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); px(x, y, '#ffd24a'); px(x + 1, y, '#ffe27a'); px(x, y + 1, '#e0a830'); }
      break;
    case 46: // 红石矿石（石头底 + 红斑）
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f']);
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); px(x, y, '#d63a30'); px(x + 1, y, '#e8524a'); px(x, y + 1, '#b02a22'); }
      break;
    case 47: // 钻石矿石（石头底 + 青蓝斑）
      noiseFill('#7d7d7d', ['#8a8a8a', '#6f6f6f']);
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * 13), y = Math.floor(rnd() * 13); px(x, y, '#5fd8d8'); px(x + 1, y, '#7ee6e6'); px(x, y + 1, '#3fb6b6'); }
      break;
    case 48: // 木棍（棕色细长）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#7b5a3a'; g.fillRect(7, 3, 2, 11);
      g.fillStyle = '#8f6b46'; g.fillRect(7, 4, 1, 6);
      g.fillStyle = '#684c30'; g.fillRect(8, 9, 1, 4);
      break;
    case 49: // 煤炭（黑色小块）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#2b2b2b'; g.beginPath(); g.ellipse(8, 9, 4.6, 3.8, 0.4, 0, 6.28); g.fill();
      g.fillStyle = '#454545'; g.beginPath(); g.ellipse(6, 7, 1.8, 1.4, 0.4, 0, 6.28); g.fill();
      break;
    case 50: // 粗铁（原矿碎块，米白浅棕）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8f8f8f'; g.beginPath(); g.ellipse(8, 9, 4.6, 3.6, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#c9a184'; g.fillRect(5, 6, 3, 3); g.fillStyle = '#d6b096'; g.fillRect(9, 8, 3, 2);
      break;
    case 51: // 粗金（原矿碎块，亮黄斑）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#8f8f8f'; g.beginPath(); g.ellipse(8, 9, 4.6, 3.6, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#ffd24a'; g.fillRect(5, 6, 3, 3); g.fillStyle = '#ffe27a'; g.fillRect(9, 8, 3, 2);
      break;
    case 52: // 铁锭（银灰长条）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#d8d8d8'; g.fillRect(4, 7, 8, 3);
      g.fillStyle = '#f0f0f0'; g.fillRect(5, 7, 6, 1);
      g.fillStyle = '#a8a8a8'; g.fillRect(4, 9, 8, 1);
      break;
    case 53: // 金锭（金黄长条）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8b83c'; g.fillRect(4, 7, 8, 3);
      g.fillStyle = '#ffe27a'; g.fillRect(5, 7, 6, 1);
      g.fillStyle = '#c09228'; g.fillRect(4, 9, 8, 1);
      break;
    case 54: // 钻石（青蓝晶体）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#5fd8d8'; g.beginPath(); g.moveTo(8, 4); g.lineTo(12, 8); g.lineTo(8, 12); g.lineTo(4, 8); g.closePath(); g.fill();
      g.fillStyle = '#a8f0f0'; g.beginPath(); g.moveTo(8, 5); g.lineTo(11, 8); g.lineTo(8, 9); g.closePath(); g.fill();
      g.fillStyle = '#3fb6b6'; g.beginPath(); g.moveTo(8, 10); g.lineTo(11, 8); g.lineTo(8, 12); g.closePath(); g.fill();
      break;
    case 55: // 红石粉（红色粉末）
      g.clearRect(0, 0, 16, 16);
      for (let i = 0; i < 26; i++) px(3 + Math.floor(rnd() * 10), 5 + Math.floor(rnd() * 8), rnd() > 0.4 ? '#d63a30' : '#b02a22');
      break;
    case 56: // 皮革（棕片）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#a0714a'; g.fillRect(4, 5, 8, 7);
      g.fillStyle = '#b98a5e'; g.fillRect(5, 6, 5, 4);
      g.fillStyle = '#7d5738'; g.fillRect(4, 11, 8, 1);
      break;
    case 57: // 生鸡肉（浅粉小块）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8c9b4'; g.beginPath(); g.ellipse(8, 8, 4.6, 3.4, 0.3, 0, 6.28); g.fill();
      g.fillStyle = '#f6e3d2'; g.beginPath(); g.ellipse(6, 6, 1.8, 1.2, 0.3, 0, 6.28); g.fill();
      break;
    case 58: // 熟猪排（棕红 + 焦边）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#a2543c'; g.beginPath(); g.ellipse(8, 8, 5.6, 4.2, 0.35, 0, 6.28); g.fill();
      g.fillStyle = '#c47a58'; g.beginPath(); g.ellipse(8, 8, 3.6, 2.4, 0.35, 0, 6.28); g.fill();
      g.fillStyle = '#6e3a26'; g.fillRect(4, 10, 8, 1);
      break;
    case 59: // 熟牛肉（深棕焦边）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#7a4330'; g.beginPath(); g.ellipse(8, 8, 5.8, 4.4, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#9d5c42'; g.beginPath(); g.ellipse(8, 8, 3.8, 2.6, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#54281a'; g.fillRect(4, 10, 8, 1);
      break;
    case 60: // 熟鸡肉（金黄焦边）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#b8814c'; g.beginPath(); g.ellipse(8, 8, 4.6, 3.4, 0.3, 0, 6.28); g.fill();
      g.fillStyle = '#d8a468'; g.beginPath(); g.ellipse(6, 6, 1.8, 1.2, 0.3, 0, 6.28); g.fill();
      g.fillStyle = '#7d5430'; g.fillRect(5, 9, 7, 1);
      break;
    case 99: // 熟羊肉（浅棕 + 焦边，比生羊肉颜色更深）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#a86a4a'; g.beginPath(); g.ellipse(8, 8, 5.4, 4, -0.25, 0, 6.28); g.fill();
      g.fillStyle = '#c98a66'; g.beginPath(); g.ellipse(8, 8, 3.4, 2.2, -0.25, 0, 6.28); g.fill();
      g.fillStyle = '#71402c'; g.fillRect(4, 10, 8, 1);
      break;
    case 100: // 腐肉（参照原版：粉红肉块 + 暗红肉纹 + 少量霉斑，不再是整块暗绿）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#a8583f'; g.beginPath(); g.ellipse(8, 8.4, 5.4, 4.0, 0.15, 0, 6.28); g.fill();
      g.fillStyle = '#c07355'; g.beginPath(); g.ellipse(7.2, 7.0, 3.2, 2.1, 0.15, 0, 6.28); g.fill();
      g.fillStyle = '#7c3f2b'; g.beginPath(); g.ellipse(10.4, 9.6, 2.6, 1.7, -0.3, 0, 6.28); g.fill();
      g.fillStyle = '#5f7647'; g.fillRect(5, 10, 2, 1); g.fillRect(11, 6, 2, 1); g.fillRect(8, 12, 2, 1);   // 霉斑
      g.fillStyle = '#4b2719'; g.fillRect(4, 11, 7, 1); g.fillRect(6, 8, 1, 1); g.fillRect(12, 9, 1, 1);     // 肉纹与缺口
      g.fillStyle = '#d59070'; g.fillRect(6, 5, 3, 1);                                                     // 顶面高光
      break;
    case 101: // 羽毛（白色细羽，斜向 + 羽轴）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#f2eee2'; g.beginPath(); g.ellipse(8, 8, 2.4, 5.4, 0.55, 0, 6.28); g.fill();
      g.fillStyle = '#ded8c6'; g.beginPath(); g.ellipse(8.6, 8.6, 1.4, 3.6, 0.55, 0, 6.28); g.fill();
      g.fillStyle = '#c9c2ad'; g.fillRect(6, 11, 2, 2);
      break;
    case 103: // 枕头（奶白布枕 + 柔和折痕；不透明底，避免 alphaTest 透光）
      g.fillStyle = '#f2ece1'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#faf6ee'; g.fillRect(1, 1, 14, 6);
      g.fillStyle = '#e3d8c6'; g.fillRect(0, 12, 16, 4); g.fillRect(7, 3, 1, 6);
      g.fillStyle = '#d8cbb6'; g.fillRect(0, 15, 16, 1);
      break;
    case 104: // 床脚（暖木色 + 柔和木纹；不透明底）
      g.fillStyle = '#9a7551'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#ad8862'; g.fillRect(2, 0, 4, 16); g.fillRect(10, 0, 3, 16);
      g.fillStyle = '#7f5d40'; g.fillRect(0, 6, 16, 1); g.fillRect(7, 0, 1, 16);
      g.fillStyle = '#c19b74'; g.fillRect(0, 0, 16, 1);
      break;
    case 105: // 杂草（透明底 + 几缕草叶，两片交叉面片用）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#5f8f3f'; g.fillRect(3, 6, 2, 10); g.fillRect(7, 4, 2, 12); g.fillRect(11, 7, 2, 9);
      g.fillStyle = '#79a952'; g.fillRect(3, 6, 1, 6); g.fillRect(7, 4, 1, 7); g.fillRect(11, 7, 1, 5);
      g.fillStyle = '#426b2c'; g.fillRect(5, 12, 2, 4); g.fillRect(9, 11, 2, 5);
      break;
    case 106: // 小红花（细茎 + 花瓣）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#4f7a36'; g.fillRect(7, 7, 2, 9);
      g.fillStyle = '#3f6329'; g.fillRect(5, 11, 2, 2); g.fillRect(9, 13, 2, 2);
      g.fillStyle = '#c8403a'; g.fillRect(5, 3, 6, 5);
      g.fillStyle = '#e05a4c'; g.fillRect(6, 4, 4, 3);
      g.fillStyle = '#f3e8c9'; g.fillRect(7, 5, 2, 2);
      break;
    case 107: // 小黄花（细茎 + 花瓣）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#4f7a36'; g.fillRect(7, 7, 2, 9);
      g.fillStyle = '#3f6329'; g.fillRect(5, 11, 2, 2); g.fillRect(9, 13, 2, 2);
      g.fillStyle = '#d9a72f'; g.fillRect(5, 3, 6, 5);
      g.fillStyle = '#f2c455'; g.fillRect(6, 4, 4, 3);
      g.fillStyle = '#fff3d0'; g.fillRect(7, 5, 2, 2);
      break;
    case 108: // 仙人掌（绿色柱体 + 浅色刺纹）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#3f7a4a'; g.fillRect(3, 0, 10, 16);
      g.fillStyle = '#57a05f'; g.fillRect(5, 0, 6, 16);
      g.fillStyle = '#2d5a36'; g.fillRect(3, 0, 1, 16); g.fillRect(12, 0, 1, 16);
      g.fillStyle = '#cfe3c9'; g.fillRect(4, 2, 1, 1); g.fillRect(10, 5, 1, 1); g.fillRect(6, 8, 1, 1); g.fillRect(9, 12, 1, 1);
      break;
    case 109: // 覆雪云杉叶（深绿叶 + 白色顶层）
      g.fillStyle = '#2f5438'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#3d6a45'; g.fillRect(2, 4, 5, 5); g.fillRect(9, 8, 5, 5);
      g.fillStyle = '#e9eef2'; g.fillRect(0, 0, 16, 4); g.fillRect(0, 4, 6, 2); g.fillRect(10, 4, 6, 2);
      break;
    case 110: // 种子（收藏用：浅褐小粒）
      g.fillStyle = '#c8b28a'; g.fillRect(6, 7, 4, 5);
      g.fillStyle = '#e2cfa9'; g.fillRect(7, 8, 2, 3);
      g.fillStyle = '#9a8763'; g.fillRect(6, 11, 4, 1);
      break;
    case 111: // 雪块侧面（白色 + 微蓝阴影，与白色顶面区分）
      noiseFill('#e6eef6', ['#f2f7fb', '#d6e2ee']);
      g.fillStyle = '#c9d8e6'; g.fillRect(0, 13, 16, 3);
      break;
    case 112: // 海带（透明底 + 绿色带状茎叶，十字面渲染）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#2e7d4f'; g.fillRect(6, 2, 2, 14); g.fillRect(9, 5, 2, 11);
      g.fillStyle = '#43a06a'; g.fillRect(6, 2, 1, 9); g.fillRect(9, 5, 1, 7);
      g.fillStyle = '#1f5c3a'; g.fillRect(4, 8, 2, 2); g.fillRect(11, 11, 2, 2); g.fillRect(4, 13, 2, 1);
      break;
    case 113: // 雪层（白色 + 微蓝雪粒，半砖高）
      noiseFill('#f2f7fb', ['#fbfdff', '#e2ecf5']);
      g.fillStyle = '#d3e0ec'; g.fillRect(0, 14, 16, 2);
      break;
    case 114: // 冰（淡蓝 + 白色裂纹）
      noiseFill('#a3cbe6', ['#b8daf0', '#92bedd']);
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(2, 3); g.lineTo(8, 8); g.lineTo(6, 14); g.moveTo(8, 8); g.lineTo(14, 6); g.stroke();
      break;
    case 115: // 燧石（深灰尖角石块）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#4a4a52'; g.beginPath(); g.moveTo(4, 10); g.lineTo(7, 4); g.lineTo(12, 6); g.lineTo(11, 12); g.closePath(); g.fill();
      g.fillStyle = '#6a6a75'; g.beginPath(); g.moveTo(6, 9); g.lineTo(8, 5); g.lineTo(10, 7); g.closePath(); g.fill();
      g.fillStyle = '#33333a'; g.fillRect(5, 11, 6, 1);
      break;
    case 116: // 金苹果（金果 + 高光 + 星点）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#e8b830'; g.beginPath(); g.ellipse(8, 9, 5.2, 5.0, 0, 0, 6.28); g.fill();
      g.fillStyle = '#f7d768'; g.beginPath(); g.ellipse(6.6, 7.6, 2.2, 1.8, 0.3, 0, 6.28); g.fill();
      g.fillStyle = '#6b4f2a'; g.fillRect(8, 3, 1, 2);
      g.fillStyle = '#4f8f3a'; g.fillRect(9, 3, 2, 1);
      g.fillStyle = '#fff3c0'; g.fillRect(3, 4, 1, 1); g.fillRect(12, 10, 1, 1); g.fillRect(2, 11, 1, 1);
      break;
    case 117: // 打火石（钢环 + 燧石击块）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#c8c8d0'; g.fillRect(4, 3, 7, 2); g.fillRect(4, 3, 2, 7);
      g.fillStyle = '#9a9aa5'; g.fillRect(4, 9, 2, 1);
      g.fillStyle = '#4a4a52'; g.fillRect(9, 9, 5, 4);
      g.fillStyle = '#6a6a75'; g.fillRect(10, 10, 2, 1);
      break;
    case 118: // 剪刀（双银刃 + 红柄）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#d8d8e0'; g.fillRect(5, 2, 2, 7); g.fillRect(9, 2, 2, 7);
      g.fillStyle = '#f0f0f5'; g.fillRect(5, 2, 1, 5); g.fillRect(9, 2, 1, 5);
      g.fillStyle = '#8a8a95'; g.fillRect(5, 8, 6, 2);
      g.fillStyle = '#c04b40'; g.fillRect(5, 10, 2, 4); g.fillRect(9, 10, 2, 4);
      break;
    case 61: case 62: case 63: case 64:   // 镐：木/石/铁/钻（木棍柄 + 材质头）
      drawTool(0, kind - 61); break;
    case 65: case 66: case 67: case 68:   // 斧
      drawTool(1, kind - 65); break;
    case 69: case 70: case 71: case 72:   // 锹
      drawTool(2, kind - 69); break;
    case 73: case 74: case 75: case 76:   // 剑
      drawTool(3, kind - 73); break;
    case 77: case 78: case 79:            // 头盔：皮革/铁/钻
      drawArmor(0, kind - 77); break;
    case 80: case 81: case 82:            // 胸甲
      drawArmor(1, kind - 80); break;
    case 83: case 84: case 85:            // 护腿
      drawArmor(2, kind - 83); break;
    case 86: case 87: case 88:            // 靴子
      drawArmor(3, kind - 86); break;
    case 89: case 90: case 91: case 92: case 93: case 94: case 95: case 96: case 97: case 98:
      drawCrack(kind - 89); break;      // 挖掘裂纹 10 阶段
    case 184: // 草径顶（r222）：泥土小径 + 草痕边缘（原版 grass_path_top 风格；PACK_TEX 原版贴图会覆盖）
      noiseFill('#8f6b4a', ['#7d5c3e', '#97744f', '#866043']);
      for (let i = 0; i < 14; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#6e4c2c');
      for (let i = 0; i < 9; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#74b551');
      break;
    case 185: // 草径侧（r222）：上缘草皮 + 下部泥土（原版 grass_path_side 风格）
      noiseFill('#866043', ['#79553a', '#8f6b4a', '#97744f']);
      for (let x = 0; x < 16; x++) {
        const d = 2 + Math.floor(rnd() * 2);
        for (let y = 0; y < d; y++) px(x, y, ['#74b551', '#69a44a', '#7ec05e'][Math.floor(rnd() * 3)]);
      }
      break;
    case 186: // 海晶灯（r223）：亮青白晶体网格（原版 sea_lantern 风格）
      noiseFill('#a8d8d8', ['#b8e4e4', '#98c8c8', '#c8f0f0']);
      for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
        if ((x + y) % 4 === 0) px(x, y, '#e0f8f8');
        if (x % 5 === 0 || y % 5 === 0) px(x, y, '#88c0c0');
      }
      break;
    case 187: // 书架（r223）：上下木板 + 中部彩色书脊（原版 bookshelf 风格）
      noiseFill('#b08850', ['#a07840', '#b89058']);
      for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
        if (y < 3 || y > 12) px(x, y, ['#b08850', '#a07840'][Math.floor(rnd() * 2)]);
        else px(x, y, ['#704020', '#884828', '#605030', '#786038'][Math.floor(rnd() * 4)]);
      }
      for (let y = 3; y <= 12; y++) { px(0, y, '#906838'); px(15, y, '#906838'); }
      break;
    case 188: // 干草捆侧（r223）：黄色秸秆（原版 hay_block_side 风格）
      noiseFill('#b8a038', ['#c8b040', '#a89030', '#d0b848']);
      for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) if (rnd() < 0.3) px(x, y, ['#a08828', '#c8b040'][Math.floor(rnd() * 2)]);
      break;
    case 189: // 干草捆顶（r223）：秸秆 + 两道捆带（原版 hay_block_top 风格）
      noiseFill('#b8a038', ['#c8b040', '#a89030']);
      for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) if (rnd() < 0.3) px(x, y, '#a08828');
      for (let x = 0; x < 16; x++) { px(x, 4, '#887020'); px(x, 11, '#887020'); }
      break;
    case 190: // 灵魂沙（r223）：棕色 + 深色表情（原版 soul_sand 风格）
      noiseFill('#4a3a30', ['#42342c', '#52423a']);
      for (let i = 0; i < 12; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#38291f');
      for (let x = 4; x <= 6; x++) px(x, 6, '#2e2018');
      for (let x = 9; x <= 11; x++) px(x, 6, '#2e2018');
      for (let x = 5; x <= 10; x++) px(x, 10, '#2e2018');
      break;
    case 191: // 花盆（r223）：陶土花盆（原版 flower_pot 风格）
      noiseFill('#8a5a48', ['#7e5040', '#966450']);
      for (let y = 5; y < 16; y++) for (let x = 3; x < 13; x++) px(x, y, ['#8a5a48', '#7e5040'][Math.floor(rnd() * 2)]);
      for (let x = 2; x < 14; x++) px(x, 4, '#966450');
      break;
    case 192: // 南瓜侧（r224）：橙底 + 竖向深棱（原版 pumpkin_side 风格；PACK_TEX 覆盖）
      noiseFill('#c8791c', ['#b96e14', '#d6852a']);
      for (let x = 0; x < 16; x += 4) for (let y = 0; y < 16; y++) px(x, y, '#a5620f');
      break;
    case 193: // 南瓜顶（r224）：橙 + 中央瓜蒂（原版 pumpkin_top 风格）
      noiseFill('#c8791c', ['#b96e14', '#d6852a']);
      for (let x = 0; x < 16; x += 4) for (let y = 0; y < 16; y++) px(x, y, '#a5620f');
      for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) px(x, y, ['#6e8f2e', '#7da13a'][Math.floor(rnd() * 2)]);
      break;
    case 194: // 南瓜灯脸（r224）：橙 + 雕刻三角眼与锯齿嘴（原版 pumpkin_face_on 风格）
      noiseFill('#c8791c', ['#b96e14', '#d6852a']);
      for (let x = 0; x < 16; x += 4) for (let y = 0; y < 16; y++) px(x, y, '#a5620f');
      for (let y = 4; y < 7; y++) { px(4, y, '#2e2018'); px(5, y, '#2e2018'); px(10, y, '#2e2018'); px(11, y, '#2e2018'); }
      for (let x = 4; x < 12; x++) { px(x, 9, '#2e2018'); px(x, 10, '#2e2018'); }
      for (let x = 5; x < 11; x += 2) px(x, 11, '#2e2018');
      break;
    case 195: // 唱片机侧（r224）：深棕木纹（原版 jukebox_side 风格）
      noiseFill('#5a3a22', ['#4e3218', '#664428']);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (rnd() < 0.3) px(x, y, '#4e3218');
      break;
    case 196: // 唱片机顶（r224）：深棕 + 中央喇叭圆（原版 jukebox_top 风格）
      noiseFill('#5a3a22', ['#4e3218', '#664428']);
      for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) if ((x - 7.5) * (x - 7.5) + (y - 7.5) * (y - 7.5) < 7) px(x, y, '#3a2412');
      break;
    case 197: noiseFill('#f6d43a', ['#e8c020', '#f8e868', '#d4a017']); break;   // r226 金块兜底（金锭黄）
    case 198: noiseFill('#d8d8d8', ['#c8c8c8', '#e8e8e8', '#b8b8b8']); break;   // r226 铁块兜底（铁白）
    case 199: noiseFill('#6fd6cf', ['#5fc6bf', '#7fe6df', '#4fb6af']); break;   // r226 钻石块兜底（钻石青）
    case 200: noiseFill('#3a3a3a', ['#2a2a2a', '#4a4a4a', '#222222']); break;   // r226 煤块兜底（煤黑）
    case 201: noiseFill('#5d8a7f', ['#4d7a6f', '#6d9a8f', '#3d6a5f']); break;   // r226 海晶砖兜底（海晶青绿）
    case 202: noiseFill('#6f7a5f', ['#5f6a4f', '#7f8a6f', '#4f5a3f']); break;   // r226 苔石兜底（苔藓绿灰）
    case 203: // 刷怪笼（r227）：铁笼 cutout——透明底 + 深灰竖栏 + 横档（原版 monster_spawner 笼子风格）
      g.clearRect(0, 0, 16, 16);
      g.fillStyle = '#3a3a44';
      for (const bx of [0, 4, 8, 12, 15]) g.fillRect(bx, 0, 1, 16);
      for (const by of [0, 7, 15]) g.fillRect(0, by, 16, 1);
      g.fillStyle = '#565660';
      for (const bx of [0, 4, 8, 12]) g.fillRect(bx, 0, 1, 16);
      break;
    case 204: // 糖（r238）：白底 + 细砂糖颗粒（原版 items/sugar 风格兜底；PACK_TEX 204 覆盖）
      noiseFill('#f2f2f2', ['#e8e8e8', '#ffffff', '#dcdcdc']);
      for (let i = 0; i < 12; i++) px(Math.floor(rnd() * 16), Math.floor(rnd() * 16), '#d0d0d0');
      break;
  }
  return c;
}
const atlas = document.createElement('canvas'); atlas.width = TILE * NTILE; atlas.height = TILE;
const actx = atlas.getContext('2d');
for (let i = 0; i < NTILE; i++) actx.drawImage(makeTile(i), i * TILE, 0);
const tex = new THREE.CanvasTexture(atlas);
tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
tex.encoding = THREE.sRGBEncoding;

// ---------- 原版材质包叠加（textures.js 的 PACK_TEX / PACK_TEX_LEAF_FANCY，由 dev/pack_gen.py 从 原版材质包_1.12.2.zip 生成） ----------
// 异步把原版 16×16 贴图覆盖到程序化图集的对应 tile；textures.js 缺失时（如无头测试只加载 game.js）自动保持程序化贴图。
// r238：树叶双套贴图——PACK_TEX=实心叶（流畅模式，孔洞填深绿）；PACK_TEX_LEAF_FANCY=精致叶（原版镂空，孔洞保留）。applyLeafTex() 按 settings.leavesFancy 切换。
const PACK = (typeof PACK_TEX !== 'undefined' && PACK_TEX) || null;
const PACK_LEAF_FANCY = (typeof PACK_TEX_LEAF_FANCY !== 'undefined' && PACK_TEX_LEAF_FANCY) || null;
const LEAF_TILE_IDS = [9, 24, 27];   // 树叶 tile：橡树/白桦/云杉（方块 id 8/22/24）；主 PACK 循环跳过这些，由 applyLeafTex() 统一处理
function applyLeafTex() {
  if (typeof Image === 'undefined' || (!PACK && !PACK_LEAF_FANCY)) return;
  const fancy = !!(settings && settings.leavesFancy) && !!PACK_LEAF_FANCY;
  for (const t of LEAF_TILE_IDS) {
    const src = fancy ? (PACK_LEAF_FANCY[t] || (PACK && PACK[t])) : (PACK && PACK[t]);
    if (!src) continue;
    const img = new Image();
    img.onload = () => { actx.clearRect(t * TILE, 0, TILE, TILE); actx.drawImage(img, t * TILE, 0); tex.needsUpdate = true; };
    img.src = src;
  }
}
if (PACK && typeof Image !== 'undefined') {
  for (const k of Object.keys(PACK)) {
    const i = +k;
    if (!(i >= 0 && i < NTILE) || !PACK[k] || LEAF_TILE_IDS.includes(i)) continue;   // r238：树叶 tile 交由 applyLeafTex（精致/流畅可切）
    const img = new Image();
    img.onload = () => { actx.clearRect(i * TILE, 0, TILE, TILE); actx.drawImage(img, i * TILE, 0); tex.needsUpdate = true; };
    img.src = PACK[k];
  }
}

// ---------- 方块定义 ----------
const AIR = 0;
const BLOCKS = [
  null,
  { name: '草方块', tile: 0, side: 1, bottom: 2, icon: 1 },
  { name: '泥土', tile: 2 },
  { name: '石头', tile: 3 },
  { name: '圆石', tile: 4 },
  { name: '沙子', tile: 5 },
  { name: '木板', tile: 6 },
  { name: '橡木原木', tile: 7, top: 8 },
  { name: '橡树树叶', tile: 9 },
  { name: '玻璃', tile: 123, transparent: true, cutout: true },
  { name: '砖块', tile: 11 },
  { name: '水', tile: 12, transparent: true },
  { name: '基岩', tile: 13 },
  { name: '石砖', tile: 14 },
  { name: '砂砾', tile: 15 },
  { name: '雪块', tile: 16, top: 16, side: 111 },   // 白色顶层 + 微蓝侧面
  { name: '黑曜石', tile: 17 },
  { name: '荧石', tile: 18, glow: true },
  { name: '砂岩', tile: 19, top: 89, bottom: 90 },
  { name: '煤矿石', tile: 20 },
  { name: '铁矿石', tile: 21 },
  { name: '白桦原木', tile: 22, top: 23 },
  { name: '白桦树叶', tile: 24 },
  { name: '云杉原木', tile: 25, top: 26 },
  { name: '云杉树叶', tile: 27 },
  { name: '火把', tile: 30, transparent: true, shape: 'torch' },
  { name: '橡木门', tile: 31, transparent: true, cutout: true, shape: 'door', icon: 125 },
  { name: '橡木半砖', tile: 6, vSide: [0.5, 1], shape: 'slab' },
  { name: '橡木楼梯', tile: 6, vSide: [0.5, 1], shape: 'stairs' },
  { name: '橡木栅栏', tile: 32, shape: 'fence' },
  { name: '白色羊毛', tile: 33 },
  { name: '工作台', tile: 39, top: 38 },
  { name: '熔炉', tile: 40, front: 41, top: 122, icon: 41 },
  { name: '箱子', tile: 128, front: 43, top: 44, icon: 43 },
  { name: '金矿石', tile: 45 },
  { name: '红石矿石', tile: 46 },
  { name: '钻石矿石', tile: 47 },
  { name: '床', tile: 102, shape: 'bed', icon: 126 },   // 水平两格：床头（枕）+ 床尾；meta bit3=床头标记，bits0-2=床头朝向
  { name: '杂草', tile: 105, transparent: true, shape: 'plant' },   // 两片交叉面片，无碰撞，一拳打掉
  { name: '小红花', tile: 106, transparent: true, shape: 'plant' },
  { name: '小黄花', tile: 107, transparent: true, shape: 'plant' },
  { name: '仙人掌', tile: 108, shape: 'cactus' }, // 2~3 格高柱体（接近满格宽），接触掉血；meta bit0=顶段
  { name: '海带', tile: 112, transparent: true, shape: 'plant' },   // 水下海带：十字面片、无碰撞、可手采
  { name: '雪层', tile: 113, transparent: true, shape: 'slab' },    // 半高雪板：碰撞同橡木半砖（boxesOf 'slab'）
  { name: '冰', tile: 114, transparent: true },                     // 半透明实心方块：冻结的湖面，可站走、可破坏
  { name: '耕地', tile: 129 },                                       // 锄头翻土：上种小麦（r169）
  { name: '小麦幼苗', tile: 130, transparent: true, shape: 'plant' },
  { name: '小麦中期', tile: 131, transparent: true, shape: 'plant' },
  { name: '小麦', tile: 132, transparent: true, shape: 'plant' },
  { name: '营火', tile: 133, top: 137, glow: true },                 // r232 已移除（用户要求）：不再生成、创造栏不可取；槽位/贴图保留仅为旧档渲染兼容
  { name: '岩浆', tile: 134, transparent: true, glow: true },        // 液体：接触掉血、光源 15（r169）
  { name: '甘蔗', tile: 135, transparent: true, shape: 'plant' },   // r238：按原版更名甘蔗（原版 reeds/sugarcane 同种植物；贴图本就是原版 reeds）
  { name: '蓝花', tile: 136, transparent: true, shape: 'plant' },
  { name: '橙色羊毛', tile: 137 }, { name: '品红羊毛', tile: 138 }, { name: '淡蓝羊毛', tile: 139 },
  { name: '黄色羊毛', tile: 140 }, { name: '黄绿羊毛', tile: 141 }, { name: '粉红羊毛', tile: 142 },
  { name: '灰色羊毛', tile: 143 }, { name: '淡灰羊毛', tile: 144 }, { name: '青色羊毛', tile: 145 },
  { name: '紫色羊毛', tile: 146 }, { name: '蓝色羊毛', tile: 147 }, { name: '棕色羊毛', tile: 148 },
  { name: '绿色羊毛', tile: 149 }, { name: '红色羊毛', tile: 150 }, { name: '黑色羊毛', tile: 151 },
  { name: '梯子', tile: 170, shape: 'ladder' },   // id 68（r188）：贴墙攀爬、无碰撞体积；cutout 单面片走 plants 组
  { name: 'TNT', tile: 171 },   // id 69（r207）：打火石右键点燃 4 秒引信白闪爆炸；爆炸波及邻近 TNT 延迟引信连锁
  { name: '烟熏炉', tile: 174 },   // id 70（r218）：食物烧炼 2 倍速、只收食物（原版 [Smoker] wikitext）
  { name: '高炉', tile: 175 },    // id 71（r218）：矿石/金属烧炼 2 倍速、只收原料金属与矿石（原版 [Blast Furnace] wikitext）
  { name: '平滑石头', tile: 176 },   // id 72（r218）：石头烧炼产物；高炉配方底排材料
  { name: '堆肥桶', tile: 177 },   // id 73（r219）：meta bits0-3=堆肥层 0~8；右键投放可堆肥物/满层收骨粉（原版 [Composter] wikitext）
  { name: '红石粉', tile: 178, shape: 'plant', transparent: true, cutout: true },   // id 74（r220）：导线 15 级衰减（原版 [Redstone Dust] wikitext）
  { name: '拉杆', tile: 179, shape: 'plant', transparent: true },   // id 75（r220）：电源（meta bit0=开）；右键 toggle
  { name: '红石灯', tile: 182 },   // id 76（r220）：消费者（meta bit0=亮；亮=183 贴图+自发光乘数）
  { name: '草径', tile: 184, side: 185, bottom: 2 },   // id 77（r222）：村庄小径（原版 grass_path 贴图；顶=184 侧=185 底=泥土 2）
  { name: '海晶灯', tile: 186 },   // id 78（r223）：光源方块 15 级（原版 [Sea Lantern]）；装饰照明
  { name: '书架', tile: 187, top: 6, bottom: 6 },   // id 79（r223）：装饰/附魔台周边（原版 [Bookshelf]）；侧面书脊、顶/底=木板（原版样式）
  { name: '干草捆', tile: 188, top: 189, bottom: 189 },   // id 80（r223）：农业装饰（原版 [Hay Bale]）；顶/底=干草顶 侧=干草侧
  { name: '灵魂沙', tile: 190 },   // id 81（r223）：下界主题装饰（原版 [Soul Sand]）；表情纹理
  { name: '花盆', tile: 191, shape: 'flowerpot' },   // id 82（r223）：装饰花盆（原版 [Flower Pot]）；meta=所栽花 block id（0 空）
  { name: '南瓜', tile: 192, top: 193, bottom: 193 },   // id 83（r224）：装饰南瓜（原版 [Pumpkin]）；侧=南瓜侧 顶/底=南瓜顶
  { name: '南瓜灯', tile: 194, top: 193, bottom: 193 },   // id 84（r224）：光源方块 15 级（原版 [Jack o'lantern]）；雕刻脸+发光
  { name: '唱片机', tile: 195, top: 196, bottom: 195 },   // id 85（r224）：音乐装饰（原版 [Jukebox]）；侧=唱片机侧 顶=唱片机顶
  { name: '金块', tile: 197 },   // id 86（r226）：装饰矿物块（原版 [Block of Gold]）；9 金锭 3×3 合成
  { name: '铁块', tile: 198 },   // id 87（r226）：装饰矿物块（原版 [Block of Iron]）；9 铁锭 3×3 合成
  { name: '钻石块', tile: 199 },   // id 88（r226）：装饰矿物块（原版 [Block of Diamond]）；9 钻石 3×3 合成
  { name: '煤块', tile: 200 },   // id 89（r226）：装饰矿物块（原版 [Block of Coal]）；9 煤炭 3×3 合成
  { name: '海晶砖', tile: 201 },   // id 90（r226）：海底遗迹装饰（原版 [Prismarine Bricks]）
  { name: '苔石', tile: 202 },   // id 91（r226）：遗迹/地牢装饰（原版 [Mossy Cobblestone]）；呼应沙漠神殿
  { name: '刷怪笼', tile: 203, transparent: true, cutout: true },   // id 92（r227）：地牢刷怪笼（铁笼 cutout；玩家靠近生成僵尸/小白）
];
const WATER = 11;
const tileOf = (def, dir) => (dir === 'top' ? (def.top ?? def.tile) : dir === 'bottom' ? (def.bottom ?? def.side ?? def.tile) : (def.side ?? def.tile));
const ITEMS = {
  // 食物：food = 饥饿值（1 点 = 半个鸡腿图标）；只有一个饥饿值，没有饱和度储备
  100: { name: '苹果', tile: 28, food: 4, sat: 2.4 }, 101: { name: '生猪排', tile: 29, food: 3, sat: 1.8 },
  102: { name: '生牛肉', tile: 34, food: 3, sat: 1.8 }, 103: { name: '生羊肉', tile: 35, food: 2, sat: 1.2 },
  104: { name: '木棍', tile: 48 }, 105: { name: '煤炭', tile: 49 },
  106: { name: '粗铁', tile: 50 }, 107: { name: '粗金', tile: 51 },
  108: { name: '铁锭', tile: 52 }, 109: { name: '金锭', tile: 53 },
  110: { name: '钻石', tile: 54 }, 111: { name: '红石粉', tile: 55 },
  112: { name: '皮革', tile: 56 }, 113: { name: '生鸡肉', tile: 57, food: 2, sat: 1.2, poison: true },
  114: { name: '熟猪排', tile: 58, food: 8, sat: 12.8 }, 115: { name: '熟牛肉', tile: 59, food: 8, sat: 12.8 },
  116: { name: '熟鸡肉', tile: 60, food: 6, sat: 7.2 }, 117: { name: '熟羊肉', tile: 99, food: 6, sat: 9.6 },
  118: { name: '腐肉', tile: 100, food: 4, sat: 0.8 },   // 原版腐肉：4 饥饿值、饱和度只有 0.8 119: { name: '羽毛', tile: 101 },
  120: { name: '种子', tile: 110 }, 121: { name: '小红花', tile: 106 }, 122: { name: '小黄花', tile: 107 },   // 杂草掉落 / 小花掉落：目前只作收藏
  123: { name: '燧石', tile: 115 },                                   // 砂砾 15% 掉落（原版式）
  124: { name: '金苹果', tile: 116, food: 4, sat: 9.6, golden: true }, // 吃下：+4 生命 +4 吸收黄心（先扣黄心）
  125: { name: '打火石', tile: 117, tool: { kind: 'steel', tier: 0, dur: 64 } }, // 铁锭+燧石合成；r208：右键点燃 TNT 消耗耐久 1（原版 64 耐久）
  126: { name: '剪刀', tile: 118, tool: { kind: 'shears', tier: 0, dur: 238 } }, // 右键羊剪羊毛
  127: { name: '指南针', tile: 152 },   // 指向出生点/床（r169）
  128: { name: '地图', tile: 153 },     // 打开探索小地图（r169）
  129: { name: '生鱼', tile: 154, food: 5, sat: 6 },
  130: { name: '小麦', tile: 155 },
  131: { name: '面包', tile: 156, food: 5, sat: 6 },
  132: { name: '线', tile: 157 },
  133: { name: '骨头', tile: 158 },
  134: { name: '火药', tile: 159 },
  135: { name: '箭', tile: 160 },
  136: { name: '空桶', tile: 163 },     // 右键水面/岩浆面取满（r169）
  137: { name: '水桶', tile: 164 },     // 右键放置水（r169）
  138: { name: '岩浆桶', tile: 165 },   // 右键放置岩浆（r169）
  139: { name: '红染料', tile: 166 },   // 右键羊毛染色（r169）
  140: { name: '黄染料', tile: 167 },
  141: { name: '绿染料', tile: 168 },
  142: { name: '蓝染料', tile: 169 },
  69: { name: 'TNT', tile: 171 },   // r207：TNT（方块 id 69 物品同号；打火石右键点燃）
  143: { name: '骨粉', tile: 172 },   // r207：骨粉（骨头合成；右键作物/草方块催熟/撒植被）
  144: { name: '鸡蛋', tile: 173, food: 2, sat: 0.3 },   // r217：鸡蛋（鸡产出；原版可投掷/1/8 孵小鸡，此处简化为可食用）
  51: { name: '甘蔗', tile: 135 },   // r238：甘蔗物品（与方块 id 51 同号，循 TNT 69 先例；破坏甘蔗掉此物品/右键种植/3 根竖排→糖）
  145: { name: '糖', tile: 204 },    // r238：糖（3 甘蔗竖排→1 糖，原版配方；材料物品，tile 204=原版 items/sugar.png）
  // 工具：kind 用途、tier 1木 2石 3铁 4钻（速度 2/4/6/8）；剑 damage 4/5/6/7
  200: { name: '木镐', tile: 61, tool: { kind: 'pick', tier: 1 } },
  201: { name: '石镐', tile: 62, tool: { kind: 'pick', tier: 2 } },
  202: { name: '铁镐', tile: 63, tool: { kind: 'pick', tier: 3 } },
  203: { name: '钻石镐', tile: 64, tool: { kind: 'pick', tier: 4 } },
  210: { name: '木斧', tile: 65, tool: { kind: 'axe', tier: 1 } },
  211: { name: '石斧', tile: 66, tool: { kind: 'axe', tier: 2 } },
  212: { name: '铁斧', tile: 67, tool: { kind: 'axe', tier: 3 } },
  213: { name: '钻石斧', tile: 68, tool: { kind: 'axe', tier: 4 } },
  220: { name: '木锹', tile: 69, tool: { kind: 'shovel', tier: 1 } },
  221: { name: '石锹', tile: 70, tool: { kind: 'shovel', tier: 2 } },
  222: { name: '铁锹', tile: 71, tool: { kind: 'shovel', tier: 3 } },
  223: { name: '钻石锹', tile: 72, tool: { kind: 'shovel', tier: 4 } },
  214: { name: '木锄', tile: 161, tool: { kind: 'hoe', tier: 1 } },   // 右键草/泥土 → 耕地（r169）
  215: { name: '石锄', tile: 161, tool: { kind: 'hoe', tier: 2 } },
  216: { name: '铁锄', tile: 161, tool: { kind: 'hoe', tier: 3 } },
  217: { name: '钻锄', tile: 161, tool: { kind: 'hoe', tier: 4 } },
  234: { name: '钓鱼竿', tile: 162, tool: { kind: 'rod', tier: 0 } }, // 右键水面抛竿（r169）
  230: { name: '木剑', tile: 73, tool: { kind: 'sword', tier: 1, damage: 4 } },
  231: { name: '石剑', tile: 74, tool: { kind: 'sword', tier: 2, damage: 5 } },
  232: { name: '铁剑', tile: 75, tool: { kind: 'sword', tier: 3, damage: 6 } },
  233: { name: '钻石剑', tile: 76, tool: { kind: 'sword', tier: 4, damage: 7 } },
  // 装备：slot 穿戴槽、points 防护点（每点减伤 4%，上限 80%）
  240: { name: '皮革头盔', tile: 77, armor: { slot: 'helm', points: 1, mat: 112 } },
  241: { name: '铁头盔', tile: 78, armor: { slot: 'helm', points: 3, mat: 108 } },
  242: { name: '钻石头盔', tile: 79, armor: { slot: 'helm', points: 3, mat: 110 } },
  250: { name: '皮革胸甲', tile: 80, armor: { slot: 'chest', points: 3, mat: 112 } },
  251: { name: '铁胸甲', tile: 81, armor: { slot: 'chest', points: 8, mat: 108 } },
  252: { name: '钻石胸甲', tile: 82, armor: { slot: 'chest', points: 8, mat: 110 } },
  260: { name: '皮革护腿', tile: 83, armor: { slot: 'legs', points: 2, mat: 112 } },
  261: { name: '铁护腿', tile: 84, armor: { slot: 'legs', points: 6, mat: 108 } },
  262: { name: '钻石护腿', tile: 85, armor: { slot: 'legs', points: 6, mat: 110 } },
  270: { name: '皮革靴子', tile: 86, armor: { slot: 'boots', points: 1, mat: 112 } },
  271: { name: '铁靴子', tile: 87, armor: { slot: 'boots', points: 3, mat: 108 } },
  272: { name: '钻石靴子', tile: 88, armor: { slot: 'boots', points: 3, mat: 110 } },
};
// 光源强度（原版式衰减）：荧石(id 17) 15、火把(id 25) 15；燃烧中的熔炉 13
const LIGHT_SRC = { 17: 15, 25: 15, 49: 15, 50: 15, 78: 15, 84: 15 };   // r183：营火 14→15；r223：海晶灯 15 级；r224：南瓜灯 15 级
// 熔炉与箱子按坐标存储状态（存档一并保存）
const furnaces = new Map();   // key "x,y,z" -> {in, fuel, out, burn, cook}
const chests = new Map();     // key "x,y,z" -> Array(27)
const cellKey = (x, y, z) => x + ',' + y + ',' + z;
const furnaceLit = (x, y, z) => { const f = furnaces.get(cellKey(x, y, z)); return f && f.burn > 0; };
// 本格光源值（燃烧熔炉动态发光）
const srcOf = (id, x, y, z) => id === 32 && furnaceLit(x, y, z) ? 15 : (LIGHT_SRC[id] || 0);   // r183：点燃熔炉 14→15
// 挖掘硬度与所需工具（仅生存模式生效）；min 为所需工具档位（0=任意）
const HARD = { 1: 0.6, 2: 0.5, 3: 1.5, 4: 1.5, 5: 0.5, 6: 2, 7: 2, 8: 0.2, 9: 0.3, 10: 2, 13: 1.5, 14: 0.6, 15: 0.2, 16: 10, 17: 1.5, 18: 1.5, 19: 3, 20: 3, 21: 2, 22: 0.2, 23: 2, 24: 0.2, 25: 0.3, 26: 2.5, 27: 1.5, 28: 1.5, 29: 1.5, 30: 0.5, 31: 2.5, 32: 3.5, 33: 2.5, 34: 3, 35: 3, 36: 3, 37: 0.25, 38: 0.05, 39: 0.05, 40: 0.05, 41: 0.4, 42: 0.05, 43: 0.2, 44: 0.5, 45: 0.5, 46: 0.05, 47: 0.05, 48: 0.05, 49: 2, 51: 0.05, 52: 0.05, 53: 0.6, 54: 0.6, 55: 0.6, 56: 0.6, 57: 0.6, 58: 0.6, 59: 0.6, 60: 0.6, 61: 0.6, 62: 0.6, 63: 0.6, 64: 0.6, 65: 0.6, 66: 0.6, 67: 0.6, 77: 0.6, 78: 1.5, 79: 1.5, 80: 0.5, 81: 0.5, 82: 1.5, 83: 1, 84: 1, 85: 2, 86: 4, 87: 4, 88: 5, 89: 4, 90: 3, 91: 2, 92: 5 };
const TOOL_FOR = { 3: 'pick', 4: 'pick', 10: 'pick', 13: 'pick', 14: 'shovel', 16: 'pick', 17: 'pick', 18: 'pick', 19: 'pick', 20: 'pick', 32: 'pick', 34: 'pick', 35: 'pick', 36: 'pick', 6: 'axe', 7: 'axe', 21: 'axe', 23: 'axe', 26: 'axe', 27: 'axe', 28: 'axe', 29: 'axe', 31: 'axe', 33: 'axe', 1: 'shovel', 2: 'shovel', 5: 'shovel', 77: 'shovel', 78: 'pick', 79: 'axe', 81: 'shovel', 83: 'axe', 84: 'axe', 85: 'axe', 86: 'pick', 87: 'pick', 88: 'pick', 89: 'pick', 90: 'pick', 91: 'pick', 92: 'pick' };
const MIN_TIER = { 3: 1, 4: 1, 13: 1, 16: 4, 19: 1, 20: 2, 32: 1, 34: 3, 35: 3, 36: 3, 86: 3, 87: 2, 88: 3, 89: 2, 90: 1, 91: 1, 92: 1 };   // 石头需木镐、铁矿需石镐、金/钻需铁镐、黑曜石需钻镐
const TOOL_SPEED = [2, 4, 6, 8];
// 工具耐久（原版式：木59/石131/铁250/钻791；剪刀 238；tier 0 或 dur 字段缺失=无限耐久）
const TOOL_DUR = [59, 131, 250, 791];
function maxDur(id) {
  const it = ITEMS[id];
  if (!it || !it.tool) return 0;
  if (it.tool.dur) return it.tool.dur;
  return it.tool.tier >= 1 && it.tool.tier <= 4 ? TOOL_DUR[it.tool.tier - 1] : 0;
}
// 耐久扣 n 点；旧存档/旧实例没有 dur 字段时视为满耐久。返回是否因此碎裂（调用方负责移除）
function wearTool(s, n) {
  if (!s || !maxDur(s.id)) return false;
  s.dur = (s.dur === undefined ? maxDur(s.id) : s.dur) - n;
  if (s.dur <= 0) { toast(itemName(s.id) + ' 损坏了！'); blip(180, 0.25, 'square', 0.07, 60); burst(0.25, 1200, 200, 0.2); }
  return s.dur <= 0;
}
// 掉落映射（原版式）：石头掉圆石、矿石掉物品、草掉泥土
const DROP_MAP = { 3: 4, 19: 105, 20: 106, 34: 107, 36: 110 };
const XP_ORE = { 19: 1, 20: 2, 34: 3, 35: 4, 36: 6 };   // r216 挖矿石经验：煤 1/铁 2/金 3/红石 4/钻石 6（原版区间取中值）
const SMELT = { 106: 108, 107: 109, 101: 114, 102: 115, 113: 116, 103: 117, 4: 3, 5: 9, 14: 5, 3: 72, 20: 108, 21: 109 };   // 粗铁→铁锭、粗金→金锭、生肉→熟肉（含羊肉）、圆石→石头、沙→玻璃、砂砾→沙；r218：石头→平滑石头、铁矿石→铁锭、金矿石→金锭（原版矿石烧炼补遗）
const FUEL = { 105: 8, 7: 4, 21: 4, 23: 4, 6: 1, 104: 0.5, 73: 1.5 };   // 每件燃料可烧制的件数（煤 8、原木 4、木板 1；r219 堆肥桶 1.5 同原版）
const SMELT_TIME = 10;                                          // 每件 10 秒
const SMELT_FOOD_IN = new Set([101, 102, 103, 113]);            // r218：烟熏炉只收生食物
const SMELT_ORE_IN = new Set([106, 107, 20, 21]);               // r218：高炉只收原料金属/矿石（原版亦收铁/金/链甲/铜工具护甲，本游戏未做金属装备回收）
const SLAB_ID = BLOCKS.findIndex(b => b && b.shape === 'slab');   // r219：堆肥桶配方用半砖 id（按 shape 查找，防 id 表移位）
const COMPOSTABLE = { 120: 0.3, 130: 0.65, 135: 0.5, 51: 0.5, 9: 0.3, 38: 0.65, 39: 0.65, 40: 0.65, 100: 0.65 };   // r219：可堆肥物→成功概率（原版子集：种子/小麦/甘蔗/树叶/花/苹果；首层必成功；r238：甘蔗 51 入列）
// 火把与花草装饰无碰撞体积，也不作为支撑（仙人掌有实体占格但碰撞体积为 0，见 boxesOf）
const PLANTS = [38, 39, 40, 42, 46, 47, 48, 51, 52];
const CACTUS = 41;                 // 仙人掌：有窄碰撞体积，且原版生存碰到会掉血
const isSolid = id => id !== AIR && id !== WATER && id !== 50 && id !== 25 && !PLANTS.includes(id);
const isOpaqueForAO = id => id !== AIR && !(BLOCKS[id] && BLOCKS[id].transparent);
const LEAVES = new Set([8, 22, 24]);   // 橡树(8)/白桦(22)/云杉(24)树叶【方块 id；对应贴图 tile 9/24/27，二者不同勿混】
// r238 树叶双模式（仿原版 fancy/fast；研究依据 MC-85132 / Forge#10389 / LeafCulling TECHNICAL.md）：
//   · 精致（leavesFancy=true，默认）：原版镂空贴图（孔洞保留）+ 叶对叶内面「不剔」→ 树冠多层叠加=浓密不单薄、孔洞透光=透明、内面遮挡=从上往下看不会透视到地（原版 Fancy 同语义）。代价：树叶三角形多（内面全渲染）。
//   · 流畅（leavesFancy=false）：实心贴图（孔洞填深绿）+ 叶对叶内面「剔」→ 封闭不透明壳（性能省 2~4× 三角形）。
// 旧 bug 根因（r235 前）：镂空贴图 + 剔叶面 = 最坏组合（孔洞对齐直接看穿到地）——本设计两种模式都避开它。
const faceCulled = nb => isOpaqueForAO(nb) && !OCCLUDERS.has(nb) && !(LEAVES.has(nb) && settings.leavesFancy);   // r238：精致模式叶对叶不剔（渲染内面→浓密/不透视）；流畅模式叶对叶剔（封闭壳）。settings 在建网格时已定义
// 不规则方块的 AABB 列表（单位格坐标 [x0,y0,z0,x1,y1,z1]）；门打开时无碰撞
function boxesOf(id, m, x, y, z) {
  const def = BLOCKS[id];
  if (!def || !def.shape) return [[x, y, z, x + 1, y + 1, z + 1]];
  switch (def.shape) {
    case 'slab':
      return m & 8 ? [[x, y + 0.5, z, x + 1, y + 1, z + 1]] : [[x, y, z, x + 1, y + 0.5, z + 1]];
    case 'stairs': {
      const rot = m & 7;   // 朝向：楼梯缺口方向
      const topHalf = [[x, y + 0.5, z, x + 1, y + 1, z + 1]];
      if (rot === 0) topHalf[0] = [x, y + 0.5, z + 0.5, x + 1, y + 1, z + 1];
      else if (rot === 1) topHalf[0] = [x + 0.5, y + 0.5, z, x + 1, y + 1, z + 1];
      else if (rot === 2) topHalf[0] = [x, y + 0.5, z, x + 1, y + 1, z + 0.5];
      else if (rot === 3) topHalf[0] = [x, y + 0.5, z, x + 0.5, y + 1, z + 1];
      return [[x, y, z, x + 1, y + 0.5, z + 1], topHalf[0]];
    }
    case 'door': {
      // meta：bits0-2 朝向 rot、bit3 铰链侧（0=切线低侧 / 1=高侧）、bit4 开、bit5 上半
      const rot = m & 7;
      if (m & 16) {
        // 打开：门板绕铰链旋转 90° 贴墙边，门板本身仍有碰撞体积（走过门洞中间不受影响）
        const hi = !!(m & 8);
        if (rot === 1 || rot === 3) { const z0 = hi ? z + 0.82 : z; return [[x, y, z0, x + 1, y + 1, z0 + 0.18]]; }
        const x0 = hi ? x + 0.82 : x; return [[x0, y, z, x0 + 0.18, y + 1, z + 1]];
      }
      if (rot === 1 || rot === 3) return [[x + 0.42, y, z, x + 0.58, y + 1, z + 1]];   // 关门：薄板满格宽，两扇并排时接缝贴合无间隙
      return [[x, y, z + 0.42, x + 1, y + 1, z + 0.58]];
    }
    case 'fence': return [[x + 0.375, y, z + 0.375, x + 0.625, y + 1, z + 0.625]];
    case 'flowerpot': return [[x + 0.3125, y, z + 0.3125, x + 0.6875, y + 0.375, z + 0.6875]];   // r223：花盆——底部中心小碰撞盒（陶土盆），花无碰撞
    case 'bed': return [[x, y, z, x + 1, y + 0.56, z + 1]];   // 床垫低矮（0.56 高），可自动跨步走上去
    case 'plant': return [];                                  // 杂草/小花：无碰撞，纯粹装饰
    case 'cactus': return [[x + 0.0625, y, z + 0.0625, x + 0.9375, y + 1, z + 0.9375]];   // 仙人掌：接近满格的碰撞体积（原版尺寸），并且碰到会掉血
    case 'torch': case 'ladder': return [];
  }
  return [[x, y, z, x + 1, y + 1, z + 1]];
}

// ---------- 世界：无限流式（按区块列存储，围绕玩家动态生成/卸载） ----------
const H = 96, CS = 16, WATER_LEVEL = 30;   // r186：海平面 13→30——地面抬到 30-40+，地面到基岩层纵深大幅加大（参照原版地下结构）；水平无限，区块 = 16×16×96
let VIEW = 4;                            // 玩家周围保留的区块半径（r178 默认 5→4 → 9×9 区块，降低每帧加载/网格压力；设置面板「渲染距离」可改 3~7）
const CLEN = CS * CS * H;
const cidx = (lx, y, lz) => lx + lz * CS + y * CS * CS;   // 区块内局部索引
const ck = (cx, cz) => cx + ',' + cz;
const CHUNKS = new Map();                  // "cx,cz" -> { blocks, meta, sky, src, dirty }
const chunkOf = (x, z) => CHUNKS.get(ck(x >> 4, z >> 4));
// r181：BFS/建网格热点里 chunkOf 每格都拼字符串键 + Map 查找；单条目 memo 在空间连贯的扫描里命中率极高。CHUNKS.delete/clear 三处失效。
let _coKey = '', _coVal = null;
const chunkOfM = (x, z) => { const k = (x >> 4) + ',' + (z >> 4); if (k === _coKey) return _coVal; _coKey = k; _coVal = CHUNKS.get(k); return _coVal; };
const coInvalidate = () => { _coKey = ''; _coVal = null; };
const inY = (y) => y >= 0 && y < H;                   // 越界 y 一律按「空 / 全天光」，避免 Uint8Array 越界读出 undefined（曾让 get(x, H, z) 变成 undefined）
const get = (x, y, z) => { const c = chunkOfM(x, z); return c && inY(y) ? c.blocks[cidx(x & 15, y, z & 15)] : AIR; };
const set = (x, y, z, v) => {
  if (y < 0 || y >= H) return;
  const c = chunkOf(x, z); if (!c) return;
  const i = cidx(x & 15, y, z & 15);
  if (c.blocks[i] !== v) { c.blocks[i] = v; c.dirty = true; }
};
const getMeta = (x, y, z) => { const c = chunkOf(x, z); return c && inY(y) ? c.meta[cidx(x & 15, y, z & 15)] : 0; };
const setMeta = (x, y, z, v) => {
  if (y < 0 || y >= H) return;
  const c = chunkOf(x, z); if (!c) return;
  const i = cidx(x & 15, y, z & 15);
  if (c.meta[i] !== v) { c.meta[i] = v; c.dirty = true; }
};
const getLight = (x, y, z) => { const c = chunkOf(x, z); return c && inY(y) ? Math.max(c.src[cidx(x & 15, y, z & 15)], c.sky[cidx(x & 15, y, z & 15)]) : 15; };
// 存档 RLE：方块/状态数据重复度高，压缩后 localStorage 放得下
function rleEncode(bytes) {
  const out = []; let run = 0, cur = bytes[0];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === cur && run < 255) run++;
    else { out.push(run, cur); run = 1; cur = bytes[i]; }
  }
  out.push(run, cur);
  return out;
}
function rleDecode(pairs, len) {
  const bytes = new Uint8Array(len); let p = 0;
  for (let i = 0; i + 1 < pairs.length && p < len; i += 2) {
    const run = pairs[i], val = pairs[i + 1];
    for (let k = 0; k < run && p < len; k++) bytes[p++] = val;
  }
  return bytes;
}

function tempAt(x, z) { return fbm(x * 0.016 + 90, z * 0.016 + 90); }   // 温湿度分布：群系分区与地形压平共用同一个噪声源
function basinAt(x, z) { return fbm(x * 0.018 + 160, z * 0.018 + 160); }  // 低频洼地噪声：渐变跨度大 → 湖泊/谷地坡度缓，不出现刀削边缘
const _shCache = new Map();   // r174：地形高度全局缓存——surfaceHeight 在 genChunk 里每列被调用 3+ 次（列循环/树候选/装饰），噪声重算很贵；地形是确定性的（固定噪声偏移、无种子）→ 缓存恒有效，无需随重置清空
function surfaceHeight(x, z) {
  const k = x + ',' + z;
  const hit = _shCache.get(k);
  if (hit !== undefined) return hit;
  const v = _shCalc(x, z);
  if (_shCache.size > 250000) _shCache.clear();   // 防止长会话无限增长
  _shCache.set(k, v);
  return v;
}
function _shCalc(x, z) {
  // 自然起伏：大范围丘陵 + 局部小起伏 + 山脊 + 高频微起伏（避免整片地区一样平）；低洼处挖成小湖泊
  const broad = fbm(x * 0.014, z * 0.014);
  const detail = fbm(x * 0.05 + 20, z * 0.05 + 20);
  const micro = fbm(x * 0.14 + 7, z * 0.14 + 7);
  const ridge = Math.pow(fbm(x * 0.045 + 40, z * 0.045 + 40), 1.7);   // 更低频更缓的山脊：旧 pow 2.2 + 0.08 频率会产生陡壁
  const basin = basinAt(x, z);
  const t = tempAt(x, z);
  let h = 30 + broad * 14 + detail * 5 + ridge * 13 + micro * 2.5;   // r186：地面基准 8→30（地面 30-40 格及以上，山脊可到 ~60）
  // 洼地只在 basin 较低时成湖（阈值 0.34 → 湖/坑频率大幅降低），并用 smoothstep 渐变混合而不是硬 min()：
  // 旧版 `h = Math.min(...)` 在 basin 跨过阈值的那一列直接跳水，边缘是垂直断崖（像被刀削）
  const lakeH = WATER_LEVEL - 1 + basin * 4 + micro * 1.5;   // r184：湖盆更浅（湖底离水面更近，断崖感减弱）
  const wDesert = smoothstep(clamp((0.40 - t) / 0.10, 0, 1));   // r169：沙漠压平在 t=0.30 前达满权重（沙漠带 t<0.31 内列基本全压平），混合带落在平原侧避免断崖
  const wPlains = smoothstep(clamp(1 - Math.abs(t - 0.455) / 0.14, 0, 1));
  if (basin < 0.34) {
    const k0 = clamp((0.34 - basin) / 0.32, 0, 1);   // r184：渐变跨度 0.22→0.32（湖岸缓坡更宽，减少「刀削」感）
    const k = smoothstep(k0) * (1 - wDesert * 0.9);   // 沙漠里几乎不挖湖（沙漠洼地会变成难看的深坑）
    h = h * (1 - k) + Math.min(h, lakeH) * k;
  }
  // 群系压平用**连续渐变权重**（不是按 t 的硬阈值分段）：旧写法在 t 跨过 0.33/0.58 的那一列突然压平，
  // 群系边界出现 ~10 格高的垂直断崖（用户说的「像被刀削」）
  if (wDesert > 0) h = h * (1 - wDesert) + (33 + (h - 33) * 0.12 + Math.pow(detail, 1.6) * 1.6) * wDesert;   // r186：沙漠基准 13→33 同步抬升
  if (wPlains > 0) h = h * (1 - wPlains) + (36 + (h - 36) * 0.28) * wPlains;   // r186：平原基准 18→36 同步抬升
  // 河流（r169）：低频脊状噪声切出蜿蜒河谷，挖到水面以下 → 长条河道贯串地形（河岸用 smoothstep 渐变，不是断崖）
  const dRiver = Math.abs(fbm(x * 0.009 + 500, z * 0.009 + 500) - 0.5);
  const wRiver = smoothstep(clamp(1 - dRiver / 0.14, 0, 1)) * (1 - wDesert);   // r184：河岸渐变带宽 0.10→0.14（过渡更自然）；沙漠里完全不切河（保持沙丘缓坡与 σ）
  if (wRiver > 0) h = h * (1 - wRiver) + Math.min(h, WATER_LEVEL - 3 + micro * 1.5) * wRiver;
  return clamp(Math.floor(h), 1, H - 12);
}
// 峡谷遮罩（r169）：另一条低频脊状噪声 → 地表下切峡谷（genChunk 逐列下挖，树/装饰跳过）
function biomeAt(x, z, h) {
  if (h <= WATER_LEVEL + 1) return 'shore';
  const t = tempAt(x, z);   // 温湿度阈值分区（r169：平原/森林占比调高——用户偏好；雪原只按温度，不再按高度）
  if (t > 0.72) return 'snow';
  if (t < 0.31) return 'desert';
  if (t > 0.52) return 'forest';
  return 'plains';
}
function biome(x, z) { return biomeAt(x, z, surfaceHeight(x, z)); }
function cave(x, y, z) { return vnoise3(x * 0.11, y * 0.16, z * 0.11) + vnoise3(x * 0.22, y * 0.3, z * 0.22) * 0.35; }
function surfaceTop(x, z) { let y = H - 1; while (y > 0 && get(x, y, z) === AIR) y--; return y; }
// 实心地面顶（花草等无碰撞装饰不算地面）：生物刷新与重生用这个，避免落在花草格上
function solidSurfaceTop(x, z) { let y = H - 1; while (y > 0 && !isSolid(get(x, y, z))) y--; return y; }

// 每个坐标的确定性随机源：同一坐标在任何生成顺序下都得到相同结果（流式生成的关键）
function cellRnd(x, z, salt) {
  return mulberry32(((x * 73856093) ^ (z * 19349663) ^ (salt * 83492791)) >>> 0);
}

// 生成一个区块列（16×16×64）。树木/矿脉的候选格遍历向外扩 3 格，只写落在本区块内的格子，
// 因此相邻区块各自补上自己那部分，整体与一次性生成一致，且与加载顺序无关。
function genChunk(cx, cz) {
  const X0 = cx * CS, Z0 = cz * CS;
  const blocks = new Uint8Array(CLEN), meta = new Uint8Array(CLEN);
  const sky = new Uint8Array(CLEN), src = new Uint8Array(CLEN);
  const inLocal = (x, z) => x >= X0 && x < X0 + CS && z >= Z0 && z < Z0 + CS;
  const put = (x, y, z, id, m) => {
    if (y < 0 || y >= H || !inLocal(x, z)) return;
    const i = cidx(x & 15, y, z & 15);
    blocks[i] = id; if (m) meta[i] = m;
  };
  const peek = (x, y, z) => {
    if (y < 0 || y >= H) return AIR;
    if (inLocal(x, z)) return blocks[cidx(x & 15, y, z & 15)];
    return AIR;   // 越界一律视为空气：put 受 inLocal 守卫，越界格本就不写入；统一 AIR 使生成与加载顺序无关（晶洞 r() 序列不再因邻块而分叉），也与后台 worker 一致
  };
  for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
    const x = X0 + lx, z = Z0 + lz;
    const h = surfaceHeight(x, z);
    const bio = biomeAt(x, z, h);
    for (let y = 0; y <= h; y++) {
      let id;
      if (y === 0) id = 12;                                  // 基岩
      else if (y === h) id = h >= 48 ? 15 : bio === 'desert' || bio === 'shore' ? 5 : bio === 'snow' ? 15 : h <= WATER_LEVEL ? 2 : 1;   // 雪顶（r186 雪线 44→48 配合抬高的地面）
      else if (y > h - 4) id = bio === 'desert' ? (y > h - 2 ? 5 : 18) : h >= 52 ? 3 : 2;   // r186：山体石头带阈值 40→52（抬升后普通地面不再误判石带）
      else id = 3;
      // 洞穴只在地表下 10 格以内开凿且阈值更高：地表壳（草/沙 + 4 格泥土）保持完整，
      // 不会出现「陆地与矿洞交界的大空带」/大坑，也不会有悬空的草方块与树。
      // r186：深层（y<24）另加一层低频大洞噪声（原版式深层洞穴大厅）
      if (bio !== 'shore' && y > 8 && y <= h - 10 && (cave(x, y, z) > 0.82 || (y < 24 && vnoise3(x * 0.07, y * 0.09, z * 0.07) > 0.74))) id = AIR;
      put(x, y, z, id, 0);
    }
    if (h < WATER_LEVEL) {
      for (let y = h + 1; y <= WATER_LEVEL; y++) put(x, y, z, WATER, 0);   // r183：峡谷删除后水下充水回到简单列填充
      // 寒冷区（雪群系温度带）湖面结冰：冰是可走方块，雪原的湖变成冰湖
      if (tempAt(x, z) > 0.72) put(x, WATER_LEVEL, z, 44, 0);
      // 深水海带：湖底往上长 1~3 格，只在水下（不超过水面）
      else if (h < WATER_LEVEL - 2 && cellRnd(x, z, 42)() < 0.14) {
        const kr = cellRnd(x, z, 43), kh = 1 + Math.floor(kr() * 3);
        for (let k = 1; k <= kh; k++) {
          const ky = h + k;
          if (ky > WATER_LEVEL || peek(x, ky, z) !== WATER) break;
          put(x, ky, z, 42, 0);
        }
      }
    }
  }
  // r186：少量露天矿洞入口——草地上少数「竖井式」入口坑（圆顶开口 + 竖直井筒直通下洞穴层），地表就能发现地下入口
  for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < X0 + CS + 3; z++) {
    const r = cellRnd(x, z, 77);
    if (r() >= 0.0035) continue;
    if (Math.abs(x) < 80 && Math.abs(z) < 80) continue;   // r186：出生点保护圈——入口坑不能挖穿出生列（rndSpawn 半径 ≤60，否则玩家出生即坠坑）
    const h = surfaceHeight(x, z);
    if (h <= WATER_LEVEL + 2) continue;
    const bio = biomeAt(x, z, h);
    if (bio === 'shore' || bio === 'desert') continue;
    for (let dy = -2; dy <= 0; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      if (dx * dx + dy * dy + dz * dz > 6.5) continue;
      if (h + dy < surfaceHeight(x + dx, z + dz)) continue;   // r186：不挖进更高邻列的地表之下（斜向圆顶会在坡上埋出空气口袋）
      put(x + dx, h + dy, z + dz, AIR, 0);
    }
    for (let yy = h - 6; yy >= h - 11 && yy > 6; yy--) put(x, yy, z, AIR, 0);   // 竖井直通下洞穴层
  }
  // r188 地下矿井网络：双层走廊网格（间距 G=28、3 宽通道）+ 交叉点竖井（半数改露天入口）+ 井内梯子 + 房间箱子 + 地表废弃营地。
  // 规则为全局坐标纯函数 → 每区块只改自己格、跨区块天然连续，无需区块间协商；地表壳留 8 格不挖穿
  const G = 28, YA = 10, YB = 22;
  const modG = v => ((v % G) + G) % G;
  const lootAt = (lx, ly, lz) => {   // 矿井 loot：火把/食物/木棍/煤 必有，铁锭常见，金锭稀有（原版式战利品感）
    const r = cellRnd(lx, lz, 93);
    const pool = [[25, 3 + Math.floor(r() * 4)], [100, 1 + Math.floor(r() * 3)], [131, 1 + Math.floor(r() * 3)], [104, 2 + Math.floor(r() * 5)], [105, 2 + Math.floor(r() * 4)]];
    if (r() < 0.4) pool.push([108, 1 + Math.floor(r() * 2)]);
    if (r() < 0.15) pool.push([109, 1]);
    const arr = Array(27).fill(null);
    let i = 0; for (const [id, n] of pool) arr[i++] = { id, count: n };
    chests.set(lx + ',' + ly + ',' + lz, arr);
  };
  for (let x = X0; x < X0 + CS; x++) for (let z = Z0; z < Z0 + CS; z++) {
    const mx = modG(x), mz = modG(z), h = surfaceHeight(x, z);
    const inX = mz >= 13 && mz <= 15, inZ = mx >= 13 && mx <= 15;   // 走廊带（3 宽）
    if (inX || inZ) for (const base of [YA, YB]) {
      for (let y = base; y <= base + 2; y++) {
        if (y > h - 8) continue;
        if (peek(x, y, z) === AIR) continue;
        put(x, y, z, AIR, 0);
      }
    }
    // 竖井列：网格交叉点，地表直通上走廊；半数改露天入口（3×3 漏斗 + 废弃营地）
    if (mx === 14 && mz === 14 && h > YB + 6 && !(Math.abs(x) < 80 && Math.abs(z) < 80)) {
      const open = cellRnd(x, z, 91)() < 0.5;
      for (let y = YA + 2; y <= h - 1; y++) put(x, y, z, AIR, 0);
      if (open) {
        // 有树/站立物的列不挖不整平：漏斗与平台会切树干基底（smoke「树干基底悬空」断言）
        const free = (fx, fz) => { const a = peek(fx, h + 1, fz); return a === AIR || a === WATER; };
        if (free(x, z)) {
          for (let dy = 0; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            if (!free(x + dx, z + dz)) continue;
            if (h + dy > surfaceHeight(x + dx, z + dz)) put(x + dx, h + dy, z + dz, AIR, 0);   // 漏斗不挖进更高邻列地表之下
          }
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {          // 营地平台：整平到中心高度草块 + 清空 3 格净空
            if (!free(x + dx, z + dz)) continue;
            put(x + dx, h, z + dz, 1, 0);
            for (let y = h + 1; y <= h + 3; y++) put(x + dx, y, z + dz, AIR, 0);
          }
          // r232：营火已移除（用户要求）——营地中心留空，仅保留平台与箱子战利品
          if (free(x + 1, z)) { put(x + 1, h + 1, z, 33, 0); lootAt(x + 1, h + 1, z); }   // 营地箱子
        }
      } else {
        put(x, YA + 1, z, 25, 0);                                   // 井下房间：走廊地面一支火把照明
        put(x, YA, z, 33, 0); lootAt(x, YA, z);                     // 房间箱子
      }
      // 井内梯子：+x 侧壁实体才贴（meta=1 墙在 +x），从走廊顶一直爬到井口下 4 格
      for (let y = YA + 2; y <= h - 4; y++) {
        if (peek(x, y, z) !== AIR) continue;
        const w = peek(x + 1, y, z);
        if (w !== AIR && w !== WATER && w !== 42) put(x, y, z, 68, 1);
      }
    }
  }
  // 矿脉成团（确定性：候选原点密度 + 由原点决定的走向；跨区块的矿团由两侧各自补齐）
  // r186：矿物按原版式深度带重新设计（地面 30-50 后整层重排）：煤浅层最常见、铁中层、金/红石深层、钻石最深层稀有
  const ORES = [[19, 0.024, 62, 18, 8], [20, 0.015, 48, 8, 6], [34, 0.006, 26, 4, 5], [35, 0.008, 18, 2, 6], [36, 0.0045, 12, 2, 4]];
  for (const [oreId, p, yMax, yMin, size] of ORES) {
    for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < Z0 + CS + 3; z++) {
      const r = cellRnd(x, z, oreId);
      if (r() >= p) continue;
      let ox = x, oz = z;
      let cy = clamp(yMin + Math.floor(r() * (yMax - yMin)), 1, yMax);
      const n = 1 + Math.floor(r() * size);
      for (let j = 0; j < n; j++) {
        if (peek(ox, cy, oz) === 3) put(ox, cy, oz, oreId, 0);
        const d = r();
        ox += d < 0.33 ? 1 : d < 0.66 ? -1 : 0;
        oz += d < 0.33 ? 0 : d < 0.66 ? 1 : -1;
        if (r() < 0.3) cy += r() < 0.5 ? 1 : -1;
        cy = clamp(cy, yMin, yMax);
      }
    }
  }
  // 晶洞（r169）：深层石层里稀有空腔，内壁荧石壳 + 中心荧石核，探险奖励点
  for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < X0 + CS + 3; z++) {
    const r = cellRnd(x, z, 88);
    if (r() >= 0.0016) continue;
    const rad = 2 + Math.floor(r() * 2);
    const hh = surfaceHeight(x, z);
    if (hh - 8 - rad < 6) continue;   // r186：地表太浅处不放晶洞（顶不破地表壳 h-4..h，邻列落差也留余量）
    const gy = clamp(12 + Math.floor(r() * 30), 8, hh - 8 - rad);   // r186：晶洞下移深层，地表下 ≥8 格
    const inner = (rad - 1.1) * (rad - 1.1);
    for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) for (let dz = -rad; dz <= rad; dz++) {
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > rad * rad) continue;
      const cur = peek(x + dx, gy + dy, z + dz);
      if (cur !== 3 && cur !== 19 && cur !== 20) continue;
      if (d2 <= inner) put(x + dx, gy + dy, z + dz, AIR, 0);
      else if (r() < 0.5) put(x + dx, gy + dy, z + dz, 17, 0);
    }
    if (peek(x, gy, z) === AIR) put(x, gy, z, 17, 0);
  }
  // 深层岩浆池（r174）：更低频、成片的大岩浆湖（中心深、边缘浅），不再零散点缀
  for (let x = X0 - 4; x < X0 + CS + 4; x++) for (let z = Z0 - 4; z < Z0 + CS + 4; z++) {
    const r = cellRnd(x, z, 99);
    if (r() >= 0.003) continue;                 // r177：再降概率（0.008→0.003）→ 矿洞岩浆更少
    const ly = 4 + Math.floor(r() * 4);         // 池面高度 y 4~7
    const n = 2 + Math.floor(r() * 3);          // r179：半径 2~4（岩浆池更小）
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > n * n) continue;
      const px = x + dx, pz = z + dz;
      const depth = d2 <= n * n * 0.35 ? 2 : 1;   // 中心 2 层、边缘 1 层 → 有深度的岩浆湖
      for (let k = 0; k < depth; k++) {
        const yy = ly - k;
        // 只填「下方有实心支撑的空气格」→ 岩浆在洞底铺成扁平湖，不嵌墙
        if (peek(px, yy, pz) === AIR && peek(px, yy - 1, pz) !== AIR) put(px, yy, pz, 50, 0);
      }
    }
  }
  // 树木：候选格向外扩 3 格，树冠溢出由相邻区块「按同一确定性重放」写入（与加载顺序无关）
  for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < Z0 + CS + 3; z++) {
    const h = surfaceHeight(x, z);
    const bio = biomeAt(x, z, h);
    if (bio === 'shore' || bio === 'desert' || h < WATER_LEVEL) continue;
    // r186：矿洞入口圆顶会挖掉候选列及其 ±2 邻列的地表——被挖列不种树（否则树干基底悬空）
    let carved = false;
    for (let dx = -2; dx <= 2 && !carved; dx++) for (let dz = -2; dz <= 2 && !carved; dz++) {
      const xc = x - dx, zc = z - dz;
      if (cellRnd(xc, zc, 77)() >= 0.0035) continue;
      if (Math.abs(xc) < 80 && Math.abs(zc) < 80) continue;
      const hc = surfaceHeight(xc, zc);
      if (hc <= WATER_LEVEL + 2) continue;
      const bb = biomeAt(xc, zc, hc);
      if (bb === 'shore' || bb === 'desert') continue;
      if (h < hc - 2 || h > hc) continue;   // 圆顶只挖候选列地表下 0..2 格：本列地表 h 须落在 [hc-2, hc]
      if (dx * dx + (h - hc) * (h - hc) + dz * dz > 6.5) continue;
      carved = true;
    }
    if (carved) continue;
    const r = cellRnd(x, z, 1);
    const density = bio === 'forest' ? 0.05 : bio === 'snow' ? 0.045 : 0.018;
    if (r() < density) plantTree(x, h, z, bio, r, put);
  }
  // 地面装饰（全部无碰撞、不参与逻辑，只负责好看）：平原杂草/小花、沙漠仙人掌
  for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
    const x = X0 + lx, z = Z0 + lz;
    const h = surfaceHeight(x, z);
    if (h <= WATER_LEVEL - 1 || peek(x, h + 1, z) !== AIR) continue;   // r169：水面岸线也纳入（甘蔗）
    const surface = peek(x, h, z);
    const r = cellRnd(x, z, 2);
    if (surface === 1) {
      const bio = biomeAt(x, z, h);
      const p = r();
      if (bio === 'plains' && p < 0.22) put(x, h + 1, z, r() < 0.7 ? 38 : (r() < 0.5 ? 39 : 40), 0);   // 平原：大片草 + 小红花/小黄花（原版平原特征）
      else if (bio === 'forest' && p < 0.07) put(x, h + 1, z, 38, 0);
      // r184：枯树分支删除（用户反馈：地表空树干太多，像烂树）；平原花草/沙漠仙人掌等其余装饰不变
    } else if (surface === 5 && biomeAt(x, z, h) === 'desert' && r() < 0.022) {
      const ht = 2 + (r() < 0.4 ? 1 : 0);            // 2~3 格高
      for (let k = 1; k <= ht; k++) {
        if (peek(x, h + k, z) !== AIR) break;
        put(x, h + k, z, 41, k === ht ? 1 : 0);
      }
    } else if (surface === 5 && h >= WATER_LEVEL - 1 && h <= WATER_LEVEL + 2 && r() < 0.06) {   // 甘蔗（r238 更名，r169 起为芦苇）：水边 1~3 格高
      const n = 1 + Math.floor(r() * 3);
      for (let k = 1; k <= n; k++) { if (peek(x, h + k, z) !== AIR) break; put(x, h + k, z, 51, 0); }
    } else if (surface === 15 && r() < 0.04) {   // 雪原蓝花（r169）
      put(x, h + 1, z, 52, 0);
    }
  }
  return { blocks, meta, sky, src, lights: collectLights(blocks), dirty: false };
}
// 区块内的光源格索引（荧石/火把/熔炉——熔炉是否点亮在播种时现算）。
// 有了这份列表，重照光照时不用再扫全部格子找光源，也不会漏掉盒子外的光源。
const isLightCell = (id) => !!LIGHT_SRC[id] || id === 32;
function collectLights(blocks) {
  const out = [];
  for (let i = 0; i < blocks.length; i++) if (isLightCell(blocks[i])) out.push(i);
  return out;
}
// 把所有已加载区块的光源作为种子（包括重照盒子之外的：光源能衰减 15 格，
// 只扫盒子内格子会在区块边界留下一条不亮的线）。入队到扁平数组，熔炉是否点亮在播种时现算。
function seedLights(qx, qy, qz, qv, qk) {
  for (const [key, c] of CHUNKS) {
    if (!c.lights) continue;
    const p = key.split(','), cx = +p[0], cz = +p[1];
    for (const i of c.lights) {
      const lx = i % CS, lz = Math.floor(i / CS) % CS, y = Math.floor(i / (CS * CS));
      const x = cx * CS + lx, z = cz * CS + lz;
      const s = srcOf(c.blocks[i], x, y, z);
      if (s > 0) { c.src[i] = s; qx.push(x); qy.push(y); qz.push(z); qv.push(s); qk.push(1); }
    }
  }
}
// 纯确定性放置：只按噪声/随机决定形状，不读现有方块 → 相邻区块重放同一棵树的候选时结果一致
function plantTree(x, h, z, bio, rnd, put) {
  const kind = bio === 'forest' ? (rnd() < 0.5 ? 'spruce' : 'oak') : bio === 'snow' ? 'spruce' : rnd() < 0.5 ? 'birch' : 'oak';
  const trunk = kind === 'spruce' ? 6 : kind === 'birch' ? 6 : 4 + Math.floor(rnd() * 2);
  const woodId = kind === 'spruce' ? 23 : kind === 'birch' ? 21 : 7;
  const leafId = kind === 'spruce' ? 24 : kind === 'birch' ? 22 : 8;
  const snowM = 0;   // 雪原不再做覆雪材质特殊化：云杉/白桦叶直接用原本贴图
  const top = h + trunk;
  for (let y = h + 1; y <= top; y++) put(x, y, z, woodId, 0);
  if (kind === 'spruce') {
    // 原版式云杉：锥形树冠 3 层 + 树冠中心盖住树干顶原木
    for (let t = top - 3; t <= top - 1; t++) {
      const r = t <= top - 2 ? 2 : 1;
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && rnd() < 0.5) continue;   // 只剪角
        put(x + dx, t, z + dz, leafId, snowM);
      }
    }
    put(x, top, z, leafId, snowM);                    // 树干顶被树叶覆盖（不再有直立单块顶尖叶）
  } else {
    for (let dy = -2; dy <= 1; dy++) {
      const r = dy < 1 ? 2 : 1;
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (dx === 0 && dz === 0 && dy <= 0) continue;
        put(x + dx, top + dy, z + dz, leafId, snowM);
      }
    }
    put(x, top + 2, z, leafId, snowM);
  }
}
// ---------- 光照：每格两个分量 sky / src（0..15，存在区块里） ----------
// sky 分量随昼夜衰减；src 分量（火把/荧石）不受昼夜影响，随距离每格 -1。
const MAX_LIGHT = 15;
const transparentAt = (x, y, z) => {
  const id = get(x, y, z);
  return id === AIR || (BLOCKS[id] && BLOCKS[id].transparent);
};
// 邻格光照（网格用）：未加载区块按全天光/无光源，避免 NaN 颜色
const skyAt = (x, y, z) => { const c = chunkOf(x, z); return c && inY(y) ? c.sky[cidx(x & 15, y, z & 15)] : MAX_LIGHT; };
const srcAt = (x, y, z) => { const c = chunkOfM(x, z); return c && inY(y) ? c.src[cidx(x & 15, y, z & 15)] : 0; };
// 重算光照：天光按整列自上而下穿透透明方块；光源 BFS 在给定水平框内的已加载区块中传播
function relightBox(x0, x1, z0, z1) {
  const cx0 = x0 >> 4, cx1 = x1 >> 4, cz0 = z0 >> 4, cz1 = z1 >> 4;
  const list = [];
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
    const c = CHUNKS.get(ck(cx, cz)); if (c) list.push([cx, cz, c]);
  }
  // 天光与光源种子合并成一趟（原来两趟 = 每格读两次）；队列用扁平数组，少掉每次 [x,y,z,v,kind] 分配
  const qx = [], qy = [], qz = [], qv = [], qk = [];
  for (const [cx, cz, c] of list) {
    const X0 = cx * CS, Z0 = cz * CS;
    for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
      const x = X0 + lx, z = Z0 + lz;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      let lv = MAX_LIGHT;
      for (let y = H - 1; y >= 0; y--) {
        const i = cidx(lx, y, lz);
        const id = c.blocks[i];
        if (id === AIR || (BLOCKS[id] && BLOCKS[id].transparent)) {
          if (id === WATER) lv = Math.max(0, lv - 2);   // 水吸光：天光列进入水格多衰减两级（水下/湖底变暗）
          c.sky[i] = lv;
          if (lv > 1) { qx.push(x); qy.push(y); qz.push(z); qv.push(lv); qk.push(0); }
        } else { lv = 0; c.sky[i] = 0; }
        c.src[i] = 0;                 // 光源统一由 seedLights 播种（盒子外的光源也要参与）
      }
    }
  }
  seedLights(qx, qy, qz, qv, qk);
  const DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];
  for (let qi = 0; qi < qx.length; qi++) {
    const v = qv[qi];
    if (v <= 1) continue;
    const x = qx[qi], y = qy[qi], z = qz[qi], kind = qk[qi];
    for (let d = 0; d < 6; d++) {
      const nx = x + DX[d], ny = y + DY[d], nz = z + DZ[d];
      if (ny < 0 || ny >= H || nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      const c = chunkOf(nx, nz); if (!c) continue;              // 未加载区块不参与
      if (kind === 0 && !transparentAt(nx, ny, nz)) continue;   // 天光不穿不透明方块；光源（火把/荧石）按原版穿过方块衰减
      const i = cidx(nx & 15, ny, nz & 15);
      const arr = kind === 0 ? c.sky : c.src;
      const nv2 = v - 1 - (get(nx, ny, nz) === WATER ? 1 : 0);  // 水吸光：光传入水格多衰减一级（湖底/水下更暗）
      if (nv2 > arr[i]) { arr[i] = nv2; qx.push(nx); qy.push(ny); qz.push(nz); qv.push(nv2); qk.push(kind); }
    }
  }
}
function relightArea(cx, cy, cz, R = 17) { relightBox(cx - R, cx + R, cz - R, cz + R); }
function relightAll() {
  // 全量重照前重建光源列表：读档还原与地形改写都走 set()（不经过 setBlock），列表必须重新收集
  for (const c of CHUNKS.values()) c.lights = collectLights(c.blocks);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const key of CHUNKS.keys()) {
    const p = key.split(','), cx = +p[0], cz = +p[1];
    if (cx < x0) x0 = cx; if (cx > x1) x1 = cx;
    if (cz < z0) z0 = cz; if (cz > z1) z1 = cz;
  }
  if (x0 > x1) return;
  relightBox(x0 * CS, x1 * CS + CS - 1, z0 * CS, z1 * CS + CS - 1);
}
// r181：relightFresh 拆三段，解决「跨区块帧顿卡」——旧版跨区块当帧把列扫描+环种子+全光源种子+BFS 一次跑完（10-20ms 尖峰）：
//   scanFreshColumnsG：新区块自身天光列扫描 + 自身光源种子（r185 起为生成器，每列 yield，光作业内切片）；
//   lightJobGen：边界环种子 + 所有已加载区块光源种子 + BFS 传播，生成器按帧切片；
//   光作业完成后重绘新区块与四邻（顶点光可能在传播完成前已被采样）。
function* scanFreshColumnsG(freshList) {   // r185：列扫描改生成器（每 lx 列 yield 一次）——旧版同步单趟 ~3ms/区块 是跨区块当帧顿卡源之一
  const seeds = [];
  for (const [cx, cz] of freshList) {
    const c = CHUNKS.get(ck(cx, cz)); if (!c) continue;
    const X0 = cx * CS, Z0 = cz * CS;
    for (let lx = 0; lx < CS; lx++) {
      for (let lz = 0; lz < CS; lz++) {
        let lv = MAX_LIGHT;
        for (let y = H - 1; y >= 0; y--) {
          const i = cidx(lx, y, lz), id = c.blocks[i];
          let sv;
          if (id === AIR || (BLOCKS[id] && BLOCKS[id].transparent)) { if (id === WATER) lv = Math.max(0, lv - 2); sv = lv; }   // 水吸光：与 relightBox 同规则
          else { lv = 0; sv = 0; }
          c.sky[i] = sv; c.src[i] = 0;
          if (sv > 1) seeds.push([X0 + lx, y, Z0 + lz, sv, 0]);
          const s = srcOf(id, X0 + lx, y, Z0 + lz);
          if (s > 0) { c.src[i] = s; seeds.push([X0 + lx, y, Z0 + lz, s, 1]); }
        }
      }
      yield;   // r185：一列切一片
    }
  }
  return seeds;
}
function* lightJobGen(job) {
  const { freshList } = job;
  const seeds = yield* job.seedIt;   // r185：列扫描委托进本生成器逐列 yield，光作业整体按帧切片
  let fx0 = Infinity, fx1 = -Infinity, fz0 = Infinity, fz1 = -Infinity;
  for (const [cx, cz] of freshList) { if (cx < fx0) fx0 = cx; if (cx > fx1) fx1 = cx; if (cz < fz0) fz0 = cz; if (cz > fz1) fz1 = cz; }
  const x0 = (fx0 - 2) * CS, x1 = (fx1 + 2) * CS + CS - 1, z0 = (fz0 - 2) * CS, z1 = (fz1 + 2) * CS + CS - 1;
  const fresh = new Set(freshList.map(([cx, cz]) => ck(cx, cz)));
  const q = seeds;
  for (const key of fresh) {                       // 1) 相邻区块：只取贴着新区块的一圈天光种子（天光可跨区块传播）
    const p = key.split(','), cx = +p[0], cz = +p[1];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = ck(cx + dx, cz + dz);
      if (fresh.has(nk)) continue;
      const nc = CHUNKS.get(nk); if (!nc) continue;
      const X0 = (cx + dx) * CS, Z0 = (cz + dz) * CS;
      if (X0 > x1 || X0 + CS - 1 < x0 || Z0 > z1 || Z0 + CS - 1 < z0) continue;
      if (dx !== 0) {
        const lx = dx > 0 ? CS - 1 : 0;
        for (let lz = 0; lz < CS; lz++) for (let y = 0; y < H; y++) { const i = cidx(lx, y, lz); if (nc.sky[i] > 1) q.push([X0 + lx, y, Z0 + lz, nc.sky[i], 0]); }
      } else {
        const lz = dz > 0 ? CS - 1 : 0;
        for (let lx = 0; lx < CS; lx++) for (let y = 0; y < H; y++) { const i = cidx(lx, y, lz); if (nc.sky[i] > 1) q.push([X0 + lx, y, Z0 + lz, nc.sky[i], 0]); }
      }
    }
  }
  for (const [key, c] of CHUNKS) {                 // 2) 光源种子：所有已加载区块的光源（含盒子外的——光源能衰减 15 格）
    if (fresh.has(key)) continue;
    const p = key.split(','), cx = +p[0], cz = +p[1];
    const X0 = cx * CS, Z0 = cz * CS;
    if (X0 - 16 > x1 || X0 + CS + 16 < x0 || Z0 - 16 > z1 || Z0 + CS + 16 < z0) continue;
    if (!c.lights) continue;
    for (const i of c.lights) {
      const lx = i % CS, lz = Math.floor(i / CS) % CS, y = Math.floor(i / (CS * CS));
      const x = X0 + lx, z = Z0 + lz;
      const s = srcOf(c.blocks[i], x, y, z);
      if (s > 0) { c.src[i] = s; q.push([x, y, z, s, 1]); }
    }
  }
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let qi = 0;
  while (qi < q.length) {
    const end = Math.min(q.length, qi + 8192);     // 3) BFS 传播按帧切片：每片 8192 个出队
    for (; qi < end; qi++) {
      const [x, y, z, v, kind] = q[qi];
      if (v <= 1) continue;
      for (const d of DIRS) {
        const nx = x + d[0], ny = y + d[1], nz = z + d[2];
        if (ny < 0 || ny >= H || nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
        const c = chunkOfM(nx, nz); if (!c) continue;
        if (kind === 0 && !transparentAt(nx, ny, nz)) continue;
        const i = cidx(nx & 15, ny, nz & 15);
        const arr = kind === 0 ? c.sky : c.src;
        const nv = v - 1 - (get(nx, ny, nz) === WATER ? 1 : 0);   // 水吸光：光传入水格多衰减一级（与 relightBox 同规则）
        if (nv > arr[i]) { arr[i] = nv; q.push([nx, ny, nz, nv, kind]); }
      }
    }
    yield;
  }
  return freshList;
}
const pendingLight = [];   // r181：待跑的光作业（新区块列表 + 已算好的自身种子）
let lightJobIt = null;
const lightPendingKeys = new Set();   // r184：光作业未完成的区块——网格作业暂缓开工：传播中途烘焙会把不完整光烘进顶点，
                                      // 而光完成后的 repaint 只重上色不重烘焙（paintMesh 读烘焙值），导致仙人掌下段等持久黑块
function enqueueLightJob(freshList) {
  if (!freshList.length) return;
  for (const [cx, cz] of freshList) lightPendingKeys.add(ck(cx, cz));
  pendingLight.push({ freshList, seedIt: scanFreshColumnsG(freshList) });   // r185：列扫描不再当帧同步跑完
}
function processPendingLight(msBudget) {
  const t0 = performance.now();
  while (true) {
    if (!lightJobIt) { if (!pendingLight.length) return; lightJobIt = lightJobGen(pendingLight.shift()); }
    const r = lightJobIt.next();
    if (r.done) {
      lightJobIt = null;
      for (const [cx, cz] of r.value) {          // 传播完成：重绘受影响网格（顶点光可能在传播中途被采样）
        lightPendingKeys.delete(ck(cx, cz));   // r184：光已就绪，放行对应网格作业
        repaintQueue.push(ck(cx, cz));
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nk = ck(cx + dx, cz + dz); if (chunkGroups.has(nk)) repaintQueue.push(nk); }
      }
      continue;
    }
    if (performance.now() - t0 >= msBudget) return;
  }
}

// ---------- 音效（WebAudio 合成，无外部文件） ----------
// ---------- 设置（localStorage 持久化；灵敏度和视场角 / 音量 / 渲染距离 / 震动 / 失焦自动暂停） ----------
const settings = { sens: 1, fov: 70, vol: 0.7, musicVol: 0.5, dist: 4, shake: true, autopause: true, res: 1, clouds: true, particles: true, genBudget: 2, leavesFancy: true };   // r231：musicVol = BGM 音量；r238：leavesFancy = 精致树叶（默认开=原版镂空浓密不透视；关=流畅实心剔叶面省性能）
let autoResScale = 1;   // r180：自适应渲染分辨率（fps 低自动降、回升自动升，保障流畅）
function loadSettings() {
  try {
    const raw = globalThis.localStorage.getItem('minicraft.settings');
    if (!raw) return;
    const p = JSON.parse(raw);
    if (typeof p.sens === 'number') settings.sens = clamp(p.sens, 0.4, 2.5);
    if (typeof p.fov === 'number') settings.fov = clamp(Math.round(p.fov), 60, 100);
    if (typeof p.vol === 'number') settings.vol = clamp(p.vol, 0, 1);
    if (typeof p.musicVol === 'number') settings.musicVol = clamp(p.musicVol, 0, 1);   // r231：BGM 音量
    if (typeof p.dist === 'number') settings.dist = clamp(Math.round(p.dist), 3, 7);
    if (typeof p.shake === 'boolean') settings.shake = p.shake;
    if (typeof p.autopause === 'boolean') settings.autopause = p.autopause;
    if (typeof p.res === 'number') settings.res = clamp(p.res, 0.5, 1.5);          // r172 渲染分辨率缩放（集显掉帧时调低）
    if (typeof p.clouds === 'boolean') settings.clouds = p.clouds;
    if (typeof p.particles === 'boolean') settings.particles = p.particles;
    if (typeof p.leavesFancy === 'boolean') settings.leavesFancy = p.leavesFancy;   // r238：精致树叶开关
    if (typeof p.genBudget === 'number') settings.genBudget = clamp(Math.round(p.genBudget), 1, 6);   // r172 每帧流式生成区块上限（调低更流畅、填充更慢）
  } catch (e) { /* 设置损坏时忽略，用默认值 */ }
}
function saveSettings() {
  try { globalThis.localStorage.setItem('minicraft.settings', JSON.stringify(settings)); } catch (e) {}
}
loadSettings();
applyLeafTex();   // r238：设置加载后按 leavesFancy 应用树叶贴图（精致=原版镂空/流畅=实心）；主 PACK 循环跳过叶 tile 交由此处统一处理
if (typeof window !== 'undefined' && window.MiniMusic) window.MiniMusic.setVolume(settings.musicVol);   // r231：注入 BGM 音量（music.js 先于本文件加载；无头环境无 MiniMusic 时跳过）
VIEW = settings.dist;
let weather = 'clear';   // r170 天气状态：clear/rain/snow/storm（暂停菜单可手动切换）

let ac = null, noiseBuf = null, masterGain = null;
function audio() {
  if (!ac) {
    try { ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)(); } catch (e) { return null; }
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.4, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    masterGain = ac.createGain();                       // 总音量（设置面板滑条实时生效）
    masterGain.gain.value = settings.vol;
    masterGain.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function blip(freq, dur, type = 'square', gain = 0.06, glideTo) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, a.currentTime + dur);
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g); g.connect(masterGain || a.destination);
  o.start(); o.stop(a.currentTime + dur + 0.02);
}
function burst(dur, from, to, gain = 0.22, filter = 1200) {
  const a = audio(); if (!a || !noiseBuf) return;
  const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
  s.buffer = noiseBuf;
  f.type = 'lowpass'; f.frequency.setValueAtTime(from, a.currentTime);
  f.frequency.exponentialRampToValueAtTime(to, a.currentTime + dur);
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  s.connect(f); f.connect(g); g.connect(masterGain || a.destination);
  s.start(); s.stop(a.currentTime + dur + 0.02);
}
const SFX_GROUP = {
  3: 'stone', 4: 'stone', 13: 'stone', 18: 'stone', 19: 'stone', 20: 'stone', 10: 'stone', 16: 'stone',
  1: 'dirt', 2: 'dirt', 15: 'dirt', 14: 'dirt', 5: 'sand', 17: 'sand',
  6: 'wood', 7: 'wood', 21: 'wood', 23: 'wood', 26: 'wood', 27: 'wood', 28: 'wood', 29: 'wood',
  8: 'grass', 22: 'grass', 24: 'grass', 9: 'glass', 30: 'wool', 25: 'wood',
  42: 'grass', 43: 'sand', 44: 'glass',
  12: 'stone', 31: 'wood', 32: 'stone', 33: 'wood', 35: 'stone', 37: 'wool', 45: 'dirt',   // r194：补齐功能方块的脚步/破坏音组
  38: 'grass', 39: 'grass', 40: 'grass', 41: 'grass', 46: 'grass', 47: 'grass', 48: 'grass', 49: 'wood', 68: 'wood',
  77: 'dirt',   // r222：草径脚步/破坏音同泥土
  78: 'glass', 79: 'wood', 80: 'grass', 81: 'sand', 82: 'stone',   // r223：海晶灯玻璃/书架木/干草草/灵魂沙沙/花盆石音组
  83: 'wood', 84: 'wood', 85: 'wood',   // r224：南瓜/南瓜灯/唱片机木音组
  86: 'stone', 87: 'stone', 88: 'stone', 89: 'stone', 90: 'stone', 91: 'stone', 92: 'stone',   // r226：金/铁/钻石/煤/海晶砖/苔石石音组；r227 刷怪笼
};
function playBreak(id) {
  const g = SFX_GROUP[id] || 'stone';
  if (g === 'glass') { blip(1400, 0.12, 'triangle', 0.05, 500); burst(0.16, 4000, 1200, 0.16); }
  else if (g === 'sand') burst(0.2, 900, 300, 0.18);
  else if (g === 'grass') { burst(0.14, 2200, 700, 0.12); blip(320, 0.08, 'triangle', 0.03); }
  else if (g === 'wool') burst(0.14, 600, 250, 0.12);
  else { blip(g === 'wood' ? 260 : 180, 0.12, 'square', 0.06, 90); burst(0.18, 2000, 500, 0.18); }
}
function playPlace(id) {
  const g = SFX_GROUP[id] || 'stone';
  if (g === 'glass') blip(1200, 0.1, 'triangle', 0.05, 900);
  else if (g === 'grass') blip(420, 0.09, 'triangle', 0.04, 300);
  else if (g === 'sand' || g === 'wool') burst(0.12, 700, 300, 0.14);
  else if (g === 'wood') blip(340, 0.1, 'square', 0.05, 220);
  else blip(220, 0.1, 'square', 0.05, 140);
}
let lastStepAt = 0;
function playStep(id) {
  const now = performance.now();
  if (now - lastStepAt < 320) return;
  lastStepAt = now;
  const g = SFX_GROUP[id] || 'dirt';
  if (g === 'sand') burst(0.09, 600, 250, 0.1);
  else if (g === 'stone') blip(150, 0.07, 'triangle', 0.04, 100);
  else if (g === 'glass') blip(1100, 0.06, 'triangle', 0.03);
  else burst(0.08, 1200, 400, 0.1);
}
const uiSound = {
  open: () => blip(660, 0.12, 'triangle', 0.05, 980),
  close: () => blip(980, 0.12, 'triangle', 0.05, 660),
  click: () => blip(880, 0.06, 'square', 0.04, 1150),
  hurt: () => { blip(200, 0.25, 'sawtooth', 0.09, 70); burst(0.2, 800, 300, 0.14); },
  eat: () => { blip(500, 0.08, 'triangle', 0.05, 700); setTimeout(() => blip(560, 0.08, 'triangle', 0.05, 760), 120); },
  door: () => blip(300, 0.16, 'triangle', 0.06, 180),
  splash: () => burst(0.3, 1600, 500, 0.18),
  pick: () => blip(820, 0.07, 'triangle', 0.05, 1040),
  drop: () => blip(430, 0.08, 'triangle', 0.05, 300),
  mob: () => blip(140, 0.3, 'sawtooth', 0.05, 90),
  place: () => blip(520, 0.09, 'triangle', 0.05, 380),   // r190 bugfix：锄头右键/桶交互引用了未定义的 uiSound.place → TypeError；补上（方块放置音走 playPlace）
  explode: () => { burst(0.5, 700, 40, 0.3); blip(90, 0.4, 'sawtooth', 0.12, 40); },   // r208 bug④：TNT 爆炸低频轰鸣+下坠音
};

// ---------- 面与区块网格（逐面亮度 + 顶点 AO） ----------
const FACES = [
  { dir: 'side',  norm: [1, 0, 0],  corners: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
  { dir: 'side',  norm: [-1, 0, 0], corners: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]] },
  { dir: 'top',   norm: [0, 1, 0],  corners: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]] },
  { dir: 'bottom',norm: [0, -1, 0], corners: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
  { dir: 'side',  norm: [0, 0, 1],  corners: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]] },
  { dir: 'side',  norm: [0, 0, -1], corners: [[1,0,0],[0,0,0],[0,1,0],[1,1,0]] },
];
const FACE_UV = [[0,1],[1,1],[1,0],[0,0]];
// 按面的朝向与角坐标推 UV：侧面贴图纵向永远等于世界 y（草方块的绿檐永远在上方，
// 不会随面的朝向旋转 90°）；顶/底面用 x/z 平面。旧的 FACE_UV 表把角序固定成
// [底,顶,顶,底]→v=[1,1,0,0]，等于把侧面贴图上下颠倒，所以草檐出现在底部。
function faceUV(f, c) {
  if (f.norm[1] !== 0) return [c[0], c[2]];            // 顶/底面
  return [f.norm[0] !== 0 ? c[2] : c[0], c[1]];        // 侧面：u = 水平轴，v = y
}
const shade = { '1,0,0': 0.86, '-1,0,0': 0.74, '0,1,0': 1.0, '0,-1,0': 0.62, '0,0,1': 0.94, '0,0,-1': 0.80 };
for (const f of FACES) f.shade = shade[f.norm.join(',')];   // r237：预计算每面亮度缓存到面对象——建网格热路径（pushSub/pushSubRot/pushKelpWater/主循环 4 处）每面一次的字符串拼接+哈希查找改为直接取属性；FACES 静态、载入时算一次
const AO_LEVELS = [0.6, 0.78, 0.92, 1.0];   // r181：0.42/0.68/0.86 → 软化——原版 AO 偏强，断面台阶处「表层亮下层黑」太突兀

let sky = { scale: 1, tint: [1, 1, 1] };
function faceAO(bx, by, bz, n) {
  // 顶点 AO：检查面外侧三邻居（两侧 + 角）
  const axes = [0, 1, 2].filter(a => n[a] === 0);
  const u = axes[0], v = axes[1];
  return corner => {
    const du = corner[u] === 0 ? -1 : 1, dv = corner[v] === 0 ? -1 : 1;
    const s1 = aoOcc(get(bx + n[0] + (u === 0 ? du : 0), by + n[1] + (u === 1 ? du : 0), bz + n[2] + (u === 2 ? du : 0)));
    const s2 = aoOcc(get(bx + n[0] + (v === 0 ? dv : 0), by + n[1] + (v === 1 ? dv : 0), bz + n[2] + (v === 2 ? dv : 0)));
    const cr = aoOcc(get(bx + n[0] + (u === 0 ? du : 0) + (v === 0 ? dv : 0), by + n[1] + (u === 1 ? du : 0) + (v === 1 ? dv : 0), bz + n[2] + (u === 2 ? du : 0) + (v === 2 ? dv : 0)));
    if (s1 && s2) return AO_LEVELS[0];
    return AO_LEVELS[3 - (s1 + s2 + cr)];
  };
}

// 不填满整格的形状方块（栅栏/半砖/楼梯/床/仙人掌/花盆等）一律不参与邻面遮挡剔除——否则相邻方块朝向它的表面被误剔出现洞、透视到地下。
// r230：由硬编码 {37,41}（仅床/仙人掌）改为按 shape 自动收集， fence(29)/楼梯(28)/花盆(82) 等遗漏不再发生；新加形状方块自动纳入。
const OCCLUDERS = new Set();
for (let _i = 1; _i < BLOCKS.length; _i++) if (BLOCKS[_i] && BLOCKS[_i].shape) OCCLUDERS.add(_i);
const aoOcc = (id) => isOpaqueForAO(id) && !OCCLUDERS.has(id);   // AO 同样豁免床/仙人掌（否则床底出现阴影状暗区）
const FN = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]];   // meta bits0-2 → 正面朝向向量
function pushSub(target, x0, y0, z0, x1, y1, z1, tile, glowMul, x, y, z, tiles6) {
  // 不规则方块：按 AABB 子盒绘制（光照取本格，不做 AO）；tiles6 按 FACES 序逐面贴图
  let fSky = skyAt(x, y, z) / MAX_LIGHT, fSrc = srcAt(x, y, z) / MAX_LIGHT;
  if (fSky === 0 && fSrc === 0) {   // 床/仙人掌这类不透明格自身天光为 0：取头顶+四侧开放处的最大光，避免整体发黑（多节仙人掌下段也能拿到光）
    const dirs = [[0, 1, 0], [0, 2, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1]];   // r181：兜底扩展——斜上/两格上/斜角都试，坡地旁侧全实心时仙人掌根部也能拿到地表光
    for (const d of dirs) {
      const sy = skyAt(x + d[0], y + d[1], z + d[2]) / MAX_LIGHT, ss = srcAt(x + d[0], y + d[1], z + d[2]) / MAX_LIGHT;
      if (sy > fSky) fSky = sy;
      if (ss > fSrc) fSrc = ss;
    }
  }
  for (let fi = 0; fi < FACES.length; fi++) {
    const f = FACES[fi];
    const t = tiles6 ? tiles6[fi] : tile;
    const base = f.shade * glowMul;
    for (let i = 0; i < 4; i++) {
      const c = f.corners[i];
      target.pos.push(x0 + (x1 - x0) * c[0], y0 + (y1 - y0) * c[1], z0 + (z1 - z0) * c[2]);
      target.uv.push((t * TILE + faceUV(f, c)[0] * TILE) / (NTILE * TILE), faceUV(f, c)[1]);
      target.base.push(clamp(base, 0.02, 1.15));
      target.sky.push(fSky);
      target.src.push(fSrc);
    }
  }
}

function pushKelpWater(target, x, y, z) {
  // r174 海带格水浸满：按水体渲染水立方，只画朝向「非水且非海带」邻居的面 → 与周围水连续、不双重混合出暗缝
  const fSky = skyAt(x, y, z) / MAX_LIGHT, fSrc = srcAt(x, y, z) / MAX_LIGHT;
  for (let fi = 0; fi < FACES.length; fi++) {
    const f = FACES[fi];
    const nb = get(x + f.norm[0], y + f.norm[1], z + f.norm[2]);
    if (nb === WATER || nb === 42) continue;   // 邻格是水/海带 → 内面剔除（与水体连成一片）
    const base = f.shade;
    for (let i = 0; i < 4; i++) {
      const c = f.corners[i];
      target.pos.push(x + c[0], y + c[1], z + c[2]);
      target.uv.push((12 * TILE + faceUV(f, c)[0] * TILE) / (NTILE * TILE), faceUV(f, c)[1]);
      target.base.push(clamp(base, 0.02, 1.15));
      target.sky.push(fSky);
      target.src.push(fSrc);
    }
  }
}

function pushSubRot(target, b, tile, glowMul, x, y, z, axis, ang, offX, offZ, offY) {
  // 火把等斜插小物：盒绕「枢轴点」旋转（贴墙斜插渲染）；offX/offZ/offZ/offY 把枢轴移到墙面插入点，
  // 盒的底面中心对齐枢轴 → 旋转后根部不动、始终贴在墙上，顶端朝开放侧倾出
  let fSky = skyAt(x, y, z) / MAX_LIGHT, fSrc = srcAt(x, y, z) / MAX_LIGHT;
  const px0 = x + 0.5 + (offX || 0), pz0 = z + 0.5 + (offZ || 0), py0 = y + (offY === undefined ? 0.02 : offY);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const rot = (c) => {
    const dx = b[0] + (b[3] - b[0]) * c[0] - px0;
    const dy = b[1] + (b[4] - b[1]) * c[1] - py0;
    const dz = b[2] + (b[5] - b[2]) * c[2] - pz0;
    if (axis === 'x') return [px0 + dx, py0 + dy * ca - dz * sa, pz0 + dy * sa + dz * ca];
    return [px0 + dx * ca - dy * sa, py0 + dx * sa + dy * ca, pz0 + dz];
  };
  for (let fi = 0; fi < FACES.length; fi++) {
    const f = FACES[fi];
    const base = f.shade * glowMul;
    for (let i = 0; i < 4; i++) {
      const c = f.corners[i], p = rot(c), uvv = faceUV(f, c);
      target.pos.push(p[0], p[1], p[2]);
      target.uv.push((tile * TILE + uvv[0] * TILE) / (NTILE * TILE), uvv[1]);
      target.base.push(clamp(base, 0.02, 1.15));
      target.sky.push(fSky);
      target.src.push(fSrc);
    }
  }
}

function pushPlantQuad(target, x, y, z, tile, h, w) {
  // 装饰植物：两片交叉面片（X 形），无碰撞；UV 用整张贴图（透明底）
  const fSky = skyAt(x, y, z) / MAX_LIGHT, fSrc = srcAt(x, y, z) / MAX_LIGHT;
  const cx = x + 0.5, cz = z + 0.5;
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const dx = w * Math.cos(a), dz = w * Math.sin(a);
    const u0 = (tile * TILE) / (NTILE * TILE), u1 = ((tile + 1) * TILE) / (NTILE * TILE);
    // UV 必须与顶点方向一致：底部顶点 v=0（贴图像素底部）、顶部顶点 v=1（像素顶部）
    // 贴图是按画布像素画的（画布 y=0 = 顶部），Three 的 flipY 让画布顶部对应 v=1，
    // 所以之前底部给 v=1 会让花草整体倒置。
    target.pos.push(cx - dx, y, cz - dz, cx + dx, y, cz + dz, cx + dx, y + h, cz + dz, cx - dx, y + h, cz - dz);
    target.uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    const base = 1.0;
    for (let i = 0; i < 4; i++) { target.base.push(base); target.sky.push(fSky); target.src.push(fSrc); }
  }
}

// 梯子面片（r188）：贴墙单面 quad（meta 墙向 0:-z 1:+x 2:+z 3:-x），离墙面 0.06 防 z-fighting；
// 绕序保证法线朝墙外（攀爬者一侧）；光照与花草同（base×sky×src），暗矿道里不靠火把就看不见
function pushLadderQuad(target, x, y, z, md, tile) {
  const fSky = skyAt(x, y, z) / MAX_LIGHT, fSrc = srcAt(x, y, z) / MAX_LIGHT;
  const t = 0.06, u0 = (tile * TILE) / (NTILE * TILE), u1 = ((tile + 1) * TILE) / (NTILE * TILE);
  let P;
  if (md === 0) P = [[x, y, z + t], [x + 1, y, z + t], [x + 1, y + 1, z + t], [x, y + 1, z + t]];          // 法线 +z
  else if (md === 2) P = [[x + 1, y, z + 1 - t], [x, y, z + 1 - t], [x, y + 1, z + 1 - t], [x + 1, y + 1, z + 1 - t]];   // 法线 -z
  else if (md === 3) P = [[x + t, y, z + 1], [x + t, y, z], [x + t, y + 1, z], [x + t, y + 1, z + 1]];      // 法线 +x
  else P = [[x + 1 - t, y, z], [x + 1 - t, y, z + 1], [x + 1 - t, y + 1, z + 1], [x + 1 - t, y + 1, z]];    // 法线 -x
  target.pos.push(...P[0], ...P[1], ...P[2], ...P[3]);
  target.uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
  for (let i = 0; i < 4; i++) { target.base.push(1.0); target.sky.push(fSky); target.src.push(fSrc); }
}

// 把一个区块列（16×16×64）画成网格：不透明 / 透明（水）/ 植物三组
function* buildChunkGen(cx, cz) {   // r181：生成器——每 lx 列 yield 一次，网格构建按帧切片
  const c = CHUNKS.get(ck(cx, cz));
  if (!c) return [];
  const opaque = { pos: [], uv: [], base: [], sky: [], src: [] };
    const translucent = { pos: [], uv: [], base: [], sky: [], src: [] };
  const plants = { pos: [], uv: [], base: [], sky: [], src: [] };
  const X0 = cx * CS, Z0 = cz * CS;
  for (let lx = 0; lx < CS; lx++) {
  for (let lz = 0; lz < CS; lz++)
  for (let y = 0; y < H; y++) {
    const id = c.blocks[cidx(lx, y, lz)];
    if (id === AIR) continue;
    const x = X0 + lx, z = Z0 + lz;
    const def = BLOCKS[id];
    if (def.shape) {
      if (def.shape === 'torch') {
        // 下方无支撑而某侧有支撑 → 斜插在墙上（绕格底枢轴转 45°、朝开放侧倾）；否则竖直
        let tilt = 0;
        if (!isSolid(get(x, y - 1, z))) {
          const nb = [[0, -1], [0, 1], [-1, 0], [1, 0]];   // 墙方向：-z/+z/-x/+x
          for (let i = 0; i < 4; i++) if (isSolid(get(x + nb[i][0], y, z + nb[i][1]))) { tilt = i + 1; break; }
        }
        const stick = [x + 0.44, y, z + 0.44, x + 0.56, y + 0.62, z + 0.56];
        const head = [x + 0.44, y + 0.62, z + 0.44, x + 0.56, y + 0.74, z + 0.56];
        if (!tilt) {
          // 木杆 0.12 宽到 0.62 高 + 黄色正方体火头 0.12 见方（上下同粗，头不是长方体）
          pushSub(opaque, stick[0], stick[1], stick[2], stick[3], stick[4], stick[5], 36, 0.9, x, y, z);
          pushSub(opaque, head[0], head[1], head[2], head[3], head[4], head[5], 37, 1.05, x, y, z);   // r185：火头辉光乘数 1.35→1.05——旧版乘完过曝成霓虹黄方块
        } else {
          // 斜插火把：枢轴放在墙面插入点、杆身底面对齐枢轴 → 旋转 40° 后根部仍贴墙、顶端朝开放侧倾出
          const A = Math.PI * 40 / 180;
          const cfg = [
            { ax: 'x', ang: A,  ox: 0,    oz: -0.48, p0: z - 0.04, p1: z + 0.08 },   // 墙在 -z
            { ax: 'x', ang: -A, ox: 0,    oz: 0.48,  p0: z + 0.92, p1: z + 1.04 },   // 墙在 +z
            { ax: 'z', ang: -A, ox: -0.48, oz: 0,    p0: x - 0.04, p1: x + 0.08 },   // 墙在 -x
            { ax: 'z', ang: A,  ox: 0.48, oz: 0,     p0: x + 0.92, p1: x + 1.04 },   // 墙在 +x
          ][tilt - 1];
          const by0 = y + 0.15;   // 插入点抬高：杆根贴墙中部偏下，不再贴地
          const stick = cfg.ax === 'x'
            ? [x + 0.44, by0, cfg.p0, x + 0.56, by0 + 0.62, cfg.p1]
            : [cfg.p0, by0, z + 0.44, cfg.p1, by0 + 0.62, z + 0.56];
          const head = cfg.ax === 'x'
            ? [x + 0.44, by0 + 0.62, cfg.p0, x + 0.56, by0 + 0.74, cfg.p1]
            : [cfg.p0, by0 + 0.62, z + 0.44, cfg.p1, by0 + 0.74, z + 0.56];
          pushSubRot(opaque, stick, 36, 0.9, x, y, z, cfg.ax, cfg.ang, cfg.ox, cfg.oz, by0);
          pushSubRot(opaque, head, 37, 1.05, x, y, z, cfg.ax, cfg.ang, cfg.ox, cfg.oz, by0);   // r185：同竖直火把，辉光乘数降到 1.05
        }
        continue;
      }
      if (def.shape === 'ladder') {
        pushLadderQuad(plants, x, y, z, getMeta(x, y, z) & 3, def.tile);
        continue;
      }
      if (id === 73) {   // r219 堆肥桶：空心木箱（四壁+底）+ 内部堆肥层（高度随 meta 层数）+ 满层骨粉面
        const lv = getMeta(x, y, z) & 15;
        const t = 0.09;
        pushSub(opaque, x, y, z, x + t, y + 1, z + 1, 177, 1, x, y, z);
        pushSub(opaque, x + 1 - t, y, z, x + 1, y + 1, z + 1, 177, 1, x, y, z);
        pushSub(opaque, x + t, y, z, x + 1 - t, y + 1, z + t, 177, 1, x, y, z);
        pushSub(opaque, x + t, y, z + 1 - t, x + 1 - t, y + 1, z + 1, 177, 1, x, y, z);
        pushSub(opaque, x, y, z, x + 1, y + 0.1, z + 1, 6, 0.6, x, y, z);
        if (lv > 0) {
          const h = 0.1 + lv * 0.09;
          pushSub(opaque, x + t, y + 0.1, z + t, x + 1 - t, y + h, z + 1 - t, lv >= 8 ? 172 : 2, lv >= 8 ? 1.1 : 0.8, x, y, z);
        }
        continue;
      }
      if (id === 74) {   // r220 红石粉：贴地细线 + 连接臂（邻导线/拉杆自动连接；无邻则十字）；亮度乘数随 power
        const pw = rsWirePower.get(rsKeyOf(x, y, z)) || 0;
        const lum = pw > 0 ? 1.5 : 0.45;
        const arms = [];
        for (const [dx, , dz] of RS_DIR4) { const nid = get(x + dx, y, z + dz); if (nid === 74 || nid === 75) arms.push([dx, dz]); }
        if (!arms.length) arms.push([1, 0], [-1, 0], [0, 1], [0, -1]);
        pushSub(opaque, x + 0.375, y, z + 0.375, x + 0.625, y + 0.06, z + 0.625, 178, lum, x, y, z);
        for (const [dx, dz] of arms) {
          if (dx > 0) pushSub(opaque, x + 0.5, y, z + 0.375, x + 1, y + 0.06, z + 0.625, 178, lum, x, y, z);
          else if (dx < 0) pushSub(opaque, x, y, z + 0.375, x + 0.5, y + 0.06, z + 0.625, 178, lum, x, y, z);
          else if (dz > 0) pushSub(opaque, x + 0.375, y, z + 0.5, x + 0.625, y + 0.06, z + 1, 178, lum, x, y, z);
          else pushSub(opaque, x + 0.375, y, z, x + 0.625, y + 0.06, z + 0.5, 178, lum, x, y, z);
        }
        continue;
      }
      if (id === 75) {   // r220 拉杆：圆石座 + 杆（knob 亮红=开）
        const on = getMeta(x, y, z) & 1;
        pushSub(opaque, x + 0.1875, y, z + 0.1875, x + 0.8125, y + 0.15, z + 0.8125, 179, 1, x, y, z);
        pushSub(opaque, x + 0.4375, y + 0.15, z + 0.4375, x + 0.5625, y + 0.65, z + 0.5625, on ? 181 : 180, on ? 1.3 : 1, x, y, z);
        continue;
      }
      if (id === 76) {   // r220 红石灯：灭/亮双贴图（亮=自发光乘数，同火把辉光语义）
        const lit = getMeta(x, y, z) & 1;
        pushSub(opaque, x, y, z, x + 1, y + 1, z + 1, lit ? 183 : 182, lit ? 1.25 : 1, x, y, z);
        continue;
      }
      if (def.shape === 'bed') {
        // 床（水平两格）：毯面 + 外侧两条床脚 + 床头白枕；两格各负责自己外侧的腿 → 整床共 4 条腿
        const m = getMeta(x, y, z);
        const rot = m & 7, alongX = rot === 1 || rot === 3, head = !!(m & 8);
        const sx = rot === 1 ? 1 : rot === 3 ? -1 : 0, sz = rot === 2 ? 1 : rot === 0 ? -1 : 0;
        pushSub(opaque, x, y + 0.30, z, x + 1, y + 0.52, z + 1, 102, 1, x, y, z, [127, 127, 102, 127, 127, 127]);
        const outerX = head ? (sx > 0 ? x + 1 : x) : (sx > 0 ? x : x + 1);
        const outerZ = head ? (sz > 0 ? z + 1 : z) : (sz > 0 ? z : z + 1);
        if (alongX) {
          const x0 = sx > 0 ? outerX - 0.14 : outerX, x1 = sx > 0 ? outerX : outerX + 0.14;
          pushSub(opaque, x0, y, z, x1, y + 0.30, z + 0.14, 104, 0.85, x, y, z);
          pushSub(opaque, x0, y, z + 0.86, x1, y + 0.30, z + 1, 104, 0.85, x, y, z);
        } else {
          const z0 = sz > 0 ? outerZ - 0.14 : outerZ, z1 = sz > 0 ? outerZ : outerZ + 0.14;
          pushSub(opaque, x, y, z0, x + 0.14, y + 0.30, z1, 104, 0.85, x, y, z);
          pushSub(opaque, x + 0.86, y, z0, x + 1, y + 0.30, z1, 104, 0.85, x, y, z);
        }
        if (head) {   // 枕头：外侧向内 0.34，略高于毯面
          if (alongX) {
            const px0 = sx > 0 ? outerX - 0.34 : outerX, px1 = sx > 0 ? outerX : outerX + 0.34;
            pushSub(opaque, px0, y + 0.52, z + 0.12, px1, y + 0.64, z + 0.88, 103, 1.05, x, y, z);
          } else {
            const pz0 = sz > 0 ? outerZ - 0.34 : outerZ, pz1 = sz > 0 ? outerZ : outerZ + 0.34;
            pushSub(opaque, x + 0.12, y + 0.52, pz0, x + 0.88, y + 0.64, pz1, 103, 1.05, x, y, z);
          }
        }
        continue;
      }
      if (def.shape === 'plant') {
        // 甘蔗/海带满格高（堆叠上下相连、不浮空不断裂）；其余花草接近一格高（原版尺寸）
        const pH = (id === 51 || id === 42) ? 1.0 : (def.tile === 105 ? 0.9 : 0.62);
        pushPlantQuad(plants, x, y, z, def.tile, pH, (def.tile === 105 || id === 51) ? 0.55 : 0.36);   // r238：甘蔗与草同宽 0.55（用户反馈原 0.36 偏小；高度 1.0 不变）
        if (id === 42) pushKelpWater(translucent, x, y, z);   // r174 海带格水浸满：按水体剔除内面，与周围水连续
        continue;
      }
      if (def.shape === 'cactus') {
        // 仙人掌：0.875 宽柱体（接近满格，原版尺寸），整格高一段；顶段（上方不是仙人掌）略亮，不依赖 meta（破坏半截后仍正确）
        pushSub(opaque, x + 0.0625, y, z + 0.0625, x + 0.9375, y + 1, z + 0.9375, 108, get(x, y + 1, z) === 41 ? 0.95 : 1.1, x, y, z);
        continue;
      }
      if (def.shape === 'flowerpot') {
        // r223：花盆——陶土盆（底部小 box，tile 191 程序化陶土）+ 所栽花（meta=花 block id，盆顶交叉面片）
        pushSub(opaque, x + 0.3125, y, z + 0.3125, x + 0.6875, y + 0.375, z + 0.6875, 191, 1, x, y, z);
        const fm = getMeta(x, y, z);
        if (fm && BLOCKS[fm]) pushPlantQuad(plants, x, y + 0.375, z, BLOCKS[fm].tile, 0.5, 0.3);
        continue;
      }
      if (id === 26 && (getMeta(x, y, z) & 16)) {
        // 打开的门：门板绕铰链（meta bit3）旋转 90° 平贴本格边缘渲染（原版开门有门板、只是无碰撞体积）
        const m = getMeta(x, y, z), rot = m & 7, hi = !!(m & 8);
        const t = (m & 32) ? 91 : 31;
        // 打开态同样分面：门面贴图在薄轴两侧、门边竖纹在其余面（与关闭态一致）
        if (rot === 1 || rot === 3) { const z0 = hi ? z + 0.82 : z; const tiles6 = FACES.map(f => Math.abs(f.norm[2]) === 1 ? t : (Math.abs(f.norm[1]) === 1 ? 36 : 124)); pushSub(opaque, x, y, z0, x + 1, y + 1, z0 + 0.18, t, 1, x, y, z, tiles6); }
        else { const x0 = hi ? x + 0.82 : x; const tiles6 = FACES.map(f => Math.abs(f.norm[0]) === 1 ? t : (Math.abs(f.norm[1]) === 1 ? 36 : 124)); pushSub(opaque, x0, y, z, x0 + 0.18, y + 1, z + 1, t, 1, x, y, z, tiles6); }
        continue;
      }
      const boxes = boxesOf(id, getMeta(x, y, z), x, y, z);
      const dTile = id === 26 ? ((getMeta(x, y, z) & 32) ? 91 : 31) : tileOf(def, 'side');   // 门：上半用门上半贴图、下半用门下半贴图（原版材质包 tile 91/31）
      if (id === 26) {
        // 门：前后（薄轴方向）=门面贴图，其余四面=门边竖纹（tile 124，原版门侧边样式，不再压扁门面）
        for (const b of boxes) {
          const thinX = (b[3] - b[0]) < (b[5] - b[2]);
          const tiles6 = FACES.map(f => {
            const isFront = thinX ? Math.abs(f.norm[0]) === 1 : Math.abs(f.norm[2]) === 1;
            if (isFront) return dTile;
            return Math.abs(f.norm[1]) === 1 ? 36 : 124;   // 顶/底窄边用素木条（不压缩门面纹理），侧边用门边竖纹
          });
          pushSub(opaque, b[0], b[1], b[2], b[3], b[4], b[5], dTile, 1, x, y, z, tiles6);
        }
        continue;
      }
      for (const b of boxes) pushSub(opaque, b[0], b[1], b[2], b[3], b[4], b[5], dTile, 1, x, y, z);
      continue;
    }
    const transparent = !!def.transparent;
    const target = (transparent && !def.cutout) ? translucent : opaque;   // cutout（玻璃/门）：alphaTest 镂空但进不透明桶，避免半透明幽灵感
    const jitter = 0.985 + hash3(x, y, z) * 0.03;   // r185：逐块亮度抖动 ±8%→±1.5%——旧版相邻草块侧面与泥土侧面因抖动忽明忽暗，断崖上「草与下面泥土的光线衔接」看着像断层
    for (const f of FACES) {
      const nb = get(x + f.norm[0], y + f.norm[1], z + f.norm[2]);
      if (faceCulled(nb)) continue;      // r238 剔面判定见 faceCulled()：满格不透明非叶邻居剔面；叶邻居随 leavesFancy 分支——精致(默认)叶对叶不剔（渲染内面→树冠浓密不单薄、孔洞透光、从上往下不透视到地），流畅叶对叶剔（封闭不透明壳省性能）；叶对空气面保留=树冠面密封
      if ((transparent && (nb === id || (id === WATER && nb === 42))) || (id === 10 && nb === 10)) continue;   // 水/冰同类不画内面；水朝向海带格也剔内面（海带格自己补水体积，避免双重混合暗缝）；玻璃-玻璃剔面
      let tile = tileOf(def, f.dir);
      if (id === 32 || id === 33 || id === 70 || id === 71) {   // 熔炉/箱子/烟熏炉/高炉：正面朝向随摆放（meta bits0-2），顶=专属顶贴图、其余=侧面（新加同类方块只需 def.front/top/tile）
        const fd = FN[getMeta(x, y, z) & 7];
        tile = (f.norm[0] === fd[0] && f.norm[2] === fd[2] && f.norm[1] === 0) ? def.front : (f.dir === 'top' ? def.top : def.tile);
      }
      const lit = id === 32 && furnaceLit(x, y, z);          // 燃烧中的熔炉：只有炉口换点燃贴图
      if (lit && tile === 41) tile = 42;
      const base = f.shade * jitter;
      const em = !!LIGHT_SRC[id] || lit;
      const glowMul = em ? 1.3 : 1;
      const nbPos = [x + f.norm[0], y + f.norm[1], z + f.norm[2]];
      const fSky = skyAt(nbPos[0], nbPos[1], nbPos[2]) / MAX_LIGHT;   // 未加载区块按全天光，避免 NaN 颜色
      const fSrc = srcAt(nbPos[0], nbPos[1], nbPos[2]) / MAX_LIGHT;
      const cornerAO = faceAO(x, y, z, f.norm);
      for (let i = 0; i < 4; i++) {
        const c = f.corners[i];
        const uv0 = faceUV(f, c);
        let u = uv0[0], v = uv0[1];
        if (def.vSide && f.dir === 'side') v = def.vSide[0] + c[1] * (def.vSide[1] - def.vSide[0]);   // 半砖/楼梯侧面：只取贴图上半带，避免整张贴到半高面被压扁
        if (id === 10) {   // 玻璃连续放置：某条边的邻居也是玻璃 → 该边 UV 内移一个像素宽，去掉两边接缝处的边框像素
          const uAx = f.norm[0] !== 0 ? 2 : 0, vAx = f.norm[1] !== 0 ? 2 : 1;
          const du = c[uAx] === 0 ? -1 : 1, dv = c[vAx] === 0 ? -1 : 1;
          if (get(x + (uAx === 0 ? du : 0), y + (uAx === 1 ? du : 0), z + (uAx === 2 ? du : 0)) === 10) u = c[uAx] === 0 ? 0.09375 : 0.90625;
          if (get(x + (vAx === 0 ? dv : 0), y + (vAx === 1 ? dv : 0), z + (vAx === 2 ? dv : 0)) === 10) v = c[vAx] === 0 ? 0.09375 : 0.90625;
        }
        target.pos.push(x + c[0], y + c[1], z + c[2]);
        target.uv.push((tile * TILE + u * TILE) / (NTILE * TILE), v);
        target.base.push(clamp(base * cornerAO(c) * glowMul, 0.02, 1.15)); // 面亮度（shade×AO×材质抖动），不含光照
        // 顶点光平滑（smooth lighting）：取共享该角的 4 个面内格（含本格）平均，消除硬光阶梯；只在建网格时算一次，重绘零额外成本
        const uAx2 = f.norm[0] !== 0 ? 2 : 0, vAx2 = f.norm[1] !== 0 ? 2 : 1;
        const du2 = c[uAx2] === 0 ? -1 : 1, dv2 = c[vAx2] === 0 ? -1 : 1;
        let sS = 0, sR = 0, nS = 0;
        for (let k = 0; k < 4; k++) {
          const o1 = (k & 1) ? du2 : 0, o2 = (k & 2) ? dv2 : 0;
          const cx2 = nbPos[0] + (uAx2 === 0 ? o1 : 0) + (vAx2 === 0 ? o2 : 0);
          const cy2 = nbPos[1] + (uAx2 === 1 ? o1 : 0) + (vAx2 === 1 ? o2 : 0);
          const cz2 = nbPos[2] + (uAx2 === 2 ? o1 : 0) + (vAx2 === 2 ? o2 : 0);
          // r186：角平均只计透明/空气格——旧版把固体格的 0 光也算进平均，竖直侧面恒比顶面暗一半，
          // 断崖上每级台阶侧面出现横向亮度断层（用户多次反馈的「侧面问题」真根因，与抖动无关）
          if (isOpaqueForAO(get(cx2, cy2, cz2))) continue;
          sS += skyAt(cx2, cy2, cz2);
          sR += srcAt(cx2, cy2, cz2);
          nS++;
        }
        target.sky.push(sS / Math.max(1, nS) / MAX_LIGHT);
        target.src.push(sR / Math.max(1, nS) / MAX_LIGHT);
      }
    }
  }
  yield;   // r181：每 lx 列 yield 一次——网格构建按帧切片，不再一帧跑完整区块
  }
  const out = [];
  for (const [data, mat] of [[opaque, opaqueMat], [translucent, translucentMat], [plants, plantMat]]) {
    if (!data.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
    const col = new Float32Array(data.base.length * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); // 与 position 数量一致（每顶点一组 RGB）
    const idxArr = [];                     // 索引必须覆盖全部顶点：每面 4 顶点 → 4*i 起（此前硬编码只覆盖前 2 面，地形只剩零散面）
    for (let i = 0; i < data.pos.length / 12; i++) {   // pos.length 是坐标数：每面 4 顶点 × 3 坐标 = 12
      const b = i * 4;
      idxArr.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    g.setIndex(idxArr);
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.base = data.base;
    mesh.userData.sky = data.sky;
    mesh.userData.src = data.src;
    out.push(mesh);
  }
  return out;
}
// r181：同步包装——rebuildAll/applyPayload/测试排干路径保持旧行为（一次跑完）
function buildChunk(cx, cz) { const it = buildChunkGen(cx, cz); let r = it.next(); while (!r.done) r = it.next(); return r.value; }

const scene = new THREE.Scene();
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(0xb8ddf0, 24, 80);
const opaqueMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, alphaTest: 0.1 });   // alphaTest 0.1（原版 cutout 阈值）：孔洞硬边裁掉、alpha 强制实心，不参与混合
const translucentMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false });
// 杂草/小花：透明底贴图 + alphaTest（不写深度，避免半透明排序问题），双面可见
const plantMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide ?? 2, depthWrite: true });   // r177：写深度 → 甘蔗等植物不再被其后的水覆盖成一层水

// 挖掘进度裂纹（10 阶段叠加贴图，覆盖在被挖方块上）
const crackTex = [];
for (let s = 0; s < 10; s++) {
  const c = document.createElement('canvas'); c.width = TILE; c.height = TILE;
  const cg = c.getContext('2d');
  const rnd = mulberry32(4000 + s);
  cg.lineWidth = 1;
  cg.strokeStyle = 'rgba(12,12,12,' + (0.25 + s * 0.06) + ')';
  for (let i = 0; i < 3 + s * 3; i++) {
    const x = rnd() * TILE, y = rnd() * TILE;
    cg.beginPath(); cg.moveTo(x, y); cg.lineTo(x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 8); cg.stroke();
  }
  if (s >= 6) {
    cg.fillStyle = 'rgba(8,8,8,0.35)';
    for (let i = 0; i < s - 5; i++) cg.fillRect(Math.floor(rnd() * 12), Math.floor(rnd() * 12), 4, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  crackTex.push(t);
}
const crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.005, 1.005, 1.005),
  new THREE.MeshBasicMaterial({ map: crackTex[0], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false }));
crackMesh.visible = false;
scene.add(crackMesh);
// r169：选中方块描边（黑色线框盒，跟随准星指向的方块，原版高亮效果）
const selMesh = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
  new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55, depthTest: true, fog: false }));
selMesh.visible = false;
scene.add(selMesh);

// ---------- 区块网格流式管理：围绕玩家加载/卸载 ----------
const chunkGroups = new Map();          // "cx,cz" -> THREE.Group（已建网格）
const pendingMesh = new Set();          // 光照变化波及的相邻区块网格，按帧分批重建（一次跨区块不几十毫秒卡住）
const genQueue = new Set();             // 视野内但离玩家较远的新区块，按帧分批生成（同上，避免跨区块顿卡）
// r175：Web Worker 多线程地形——genChunk 的噪声计算放到后台线程，主线程只取结果，消除「加载区块必卡」的尖峰。
const preGen = new Map();               // worker 预生成完成的区块：key -> { blocks, meta, lights }
const workerInFlight = new Map();       // 正在由 worker 生成的区块：key -> worker
const workers = [];                     // worker 池
let workerOK = false;                   // worker 不可用（旧浏览器/无 Blob/无 __terrainWorkerMain）→ 永远走主线程同步 genChunk
const pendingRelight = new Set();       // 被丢弃的含光源区块：周围区块要清掉残留亮度（每帧 1 个）
function processPendingRelight(budget = 1) {
  for (const key of pendingRelight) {
    pendingRelight.delete(key);
    const p = key.split(','), cx = +p[0], cz = +p[1];
    relightBox(cx * CS - 17, cx * CS + CS + 16, cz * CS - 17, cz * CS + CS + 16);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const nk = ck(cx + dx, cz + dz);
      if (chunkGroups.has(nk)) pendingMesh.add(nk);
    }
    if (pendingRelight.size >= budget) break;
  }
}
// r181：网格重建成切片作业——buildChunkGen 每 lx 列 yield；游戏内 processPendingMesh(budget, sliceMs)
// 在毫秒预算内把每个作业往前推一列（单区块网格原为 15-30ms 同步大块，跨区块一帧最多 3 个 → 顿卡主因之一）；
// sliceMs=0（测试排干/rebuildAll 等同步路径）时照旧一次跑完。
const meshJobs = new Map();   // key → { it }
function processPendingMesh(budget = 2, sliceMs = 0) {
  if (!pendingMesh.size && !meshJobs.size) return;
  const t0 = performance.now();
  const over = () => sliceMs > 0 && performance.now() - t0 >= sliceMs;
  const finish = (key, value) => {
    meshJobs.delete(key);
    const g = chunkGroups.get(key);
    if (!g) return;                       // 网格已卸载：丢弃作业结果
    for (const m of g.children) if (m.geometry && m.geometry.dispose) m.geometry.dispose();
    g.children.length = 0;
    g.add(...value);
    for (const m of g.children) paintMesh(m);
  };
  let done = 0;
  for (const [key, job] of [...meshJobs]) {          // 1) 推进已开始的作业
    if (done >= budget || over()) break;
    if (sliceMs > 0) {
      const r = job.it.next();
      if (r.done) { finish(key, r.value); done++; }
    } else {
      let r = job.it.next(); while (!r.done) r = job.it.next();
      finish(key, r.value); done++;
    }
  }
  if (!pendingMesh.size || done >= budget || over()) return;
  // 2) 开新作业：按离玩家远近取（Set 插入顺序会让脚下新区块晚几帧才建网格）
  const pcx = Math.floor(pos.x / CS), pcz = Math.floor(pos.z / CS);
  const items = [...pendingMesh].map(k => {
    const p = k.split(',');
    return { k, d: Math.abs(+p[0] - pcx) + Math.abs(+p[1] - pcz) };
  }).sort((a, b) => a.d - b.d);
  for (const it of items) {
    if (done >= budget || over() || meshJobs.size >= 3) break;
    if (lightPendingKeys.has(it.k)) continue;   // r184：光未完成先不建网格（留在队列下一帧再试），避免烘焙不完整光
    pendingMesh.delete(it.k);
    if (!CHUNKS.has(it.k)) continue;                 // 排队期间区块被卸载
    const p = it.k.split(',');
    const gIt = buildChunkGen(+p[0], +p[1]);
    if (sliceMs > 0) meshJobs.set(it.k, { it: gIt });
    else { let r = gIt.next(); while (!r.done) r = gIt.next(); finish(it.k, r.value); }
    done++;
  }
}
function rebuildChunk(cx, cz) {
  const key = ck(cx, cz);
  const g = chunkGroups.get(key);
  if (!g) return;
  for (const m of g.children) if (m.geometry && m.geometry.dispose) m.geometry.dispose();
  g.children.length = 0;
  g.add(...buildChunk(cx, cz));
  for (const m of g.children) paintMesh(m);
}
function rebuildAll() {
  for (const key of chunkGroups.keys()) {
    const p = key.split(',');
    rebuildChunk(+p[0], +p[1]);
  }
  applyLight(true);        // 载入/重置时立即重绘（测试与初始画面需要立刻看到正确亮度）
}
// 加载玩家周围 VIEW 半径内的区块；更远处的网格卸载，未修改的区块数据也丢弃（可确定性重新生成）
function ensureChunks(px, pz, immediate = true) {
  const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
  const fresh = [];
  for (let dx = -VIEW; dx <= VIEW; dx++) for (let dz = -VIEW; dz <= VIEW; dz++) {
    const cx = pcx + dx, cz = pcz + dz, key = ck(cx, cz);
    // r172：流式（immediate=false）时只当帧生成玩家脚下这一格——碰撞/视线要用它；其余（含周围一圈）全部排队逐帧生成。
    // 旧版当帧生成周围 3×3（最多 ~4 个新区块）+ 主循环再叠加 3 个 = 跨区块一帧 7 个 genChunk 的尖峰；改后峰值降到每帧 ~3 个，摊平顿卡。
    if (!(immediate || (dx === 0 && dz === 0))) {
      if (!CHUNKS.has(key) || !chunkGroups.has(key)) genQueue.add(key);
      continue;
    }
    loadChunkNow(cx, cz, fresh);
  }
  if (fresh.length) {                     // 新区块：天光/光源只按新区块与其边界重算（relightFresh），网格与相邻区块都排队逐帧更新
    enqueueLightJob(fresh);   // r181：列扫描同步 + BFS 传播按帧切片（旧版当帧全跑是跨区块顿卡主因）
    for (const [cx, cz] of fresh) {
      // r183：新区块不再连带重建四邻网格——邻块朝新区块的面要么被实心格埋住（不可见）、
      // 要么朝空气（本就应画），几何上无需重建；去掉每加载一区块 4 次整块 mesh 重建的卡顿源
      pendingMesh.add(ck(cx, cz));
    }
  }
  for (const [key, g] of chunkGroups) {
    const p = key.split(','), gx = +p[0], gz = +p[1];
    if (Math.abs(gx - pcx) > VIEW + 1 || Math.abs(gz - pcz) > VIEW + 1) {
      for (const m of g.children) if (m.geometry && m.geometry.dispose) m.geometry.dispose();
      scene.remove(g);
      chunkGroups.delete(key);
    }
  }
  for (const key of [...genQueue]) {
    const p = key.split(','), gx = +p[0], gz = +p[1];
    if (Math.abs(gx - pcx) > VIEW || Math.abs(gz - pcz) > VIEW) { genQueue.delete(key); deferSince.delete(key); }
  }
  for (const [key, c] of CHUNKS) {
    if (c.dirty) continue;                // 玩家改过的区块必须留着（否则改动丢失）
    const p = key.split(','), gx = +p[0], gz = +p[1];
    if (Math.abs(gx - pcx) > VIEW + 2 || Math.abs(gz - pcz) > VIEW + 2) {
      // 这个区块里的自然光源（荧石）消失了，周围还留着它的亮度 → 排队清一次（每帧 1 个，不顿卡）
      if (c.lights.length) pendingRelight.add(key);
      CHUNKS.delete(key);
    }
  }
  coInvalidate();   // r181：卸载了区块，chunkOfM 的单条目缓存可能指向已删记录
}
function loadChunkNow(cx, cz, freshList) {
  const key = ck(cx, cz);
  let fresh = false;
  if (!CHUNKS.has(key)) {
    // r175：优先用 worker 预生成好的区块数据（免主线程 genChunk 尖峰）；没有则同步生成（安全网，行为不变）
    const pre = preGen.get(key);
    if (pre) {
      preGen.delete(key);
      CHUNKS.set(key, { blocks: pre.blocks, meta: pre.meta, sky: new Uint8Array(CLEN), src: new Uint8Array(CLEN), lights: pre.lights, dirty: false });
    } else {
      CHUNKS.set(key, genChunk(cx, cz));
    }
    fresh = true; freshList.push([cx, cz]);
    if (fresh) villageStamp(cx, cz, CHUNKS.get(key));   // r221：村庄结构生成（确定性站点 + 模板盖章）
    if (fresh) desertTempleStamp(cx, cz, CHUNKS.get(key));   // r225：沙漠神殿结构生成（确定性站点 + 模板盖章）
    if (fresh) dungeonStamp(cx, cz, CHUNKS.get(key));   // r227：地牢结构生成（地下密石室 + 刷怪笼）
    if (fresh) mineStamp(cx, cz, CHUNKS.get(key));      // r228：废弃矿井结构生成（地下木质坑道 + 支护框架）
  }
  if (!chunkGroups.has(key)) {
    const g = new THREE.Group();
    scene.add(g);
    chunkGroups.set(key, g);
    if (!fresh) { g.add(...buildChunk(cx, cz)); for (const m of g.children) paintMesh(m); }
    else pendingMesh.add(key);   // 新区块只排队建网格（方块数据已在，碰撞与视线不受影响），把网格构建摊到后续帧
  }
}
// 远处区块按帧分批生成（每帧最多 budget 个），优先靠近玩家的
const deferSince = new Map();   // r181：genQueue 键被跳过等待 preGen 的帧计数（超 20 帧回退同步生成，worker 卡死兜底）
function processGenQueue(budget = 2, capMs = Infinity) {   // r177：3→2 → 移动时跨区块每帧生成尖峰更低；r187：主循环传 4ms 时间闸（慢机器上区块生成也不挤占帧预算）；显式排空/立即路径默认不设闸
  if (!genQueue.size) return;
  const t0 = performance.now();
  const pcx = Math.floor(pos.x / CS), pcz = Math.floor(pos.z / CS);
  const items = [...genQueue].map(k => {
    const p = k.split(',');
    return { k, cx: +p[0], cz: +p[1], d: Math.abs(+p[0] - pcx) + Math.abs(+p[1] - pcz) };
  }).sort((a, b) => (a.d - b.d) || (a.k < b.k ? -1 : 1));   // r187：同距按 key 定序——队列处理顺序完全确定，worker 派发与补派不再受 Set 迭代顺序影响
  const fresh = [];
  let n = 0;
  let skips = 0;
  for (const it of items) {
    if (performance.now() - t0 > capMs) break;   // r187：时间闸——本帧预算用完就留到下一帧，队列不积压也不挤帧
    // r181：worker 可用但预生成没就绪 → 先就地补派一个（同步桩立即送达；真 worker 异步、无害）；
    // 仍未就绪 → 本帧跳过、留在队列（主线程同步 genChunk 是跨区块顿卡主因之一）；
    // 安全阀：同一区块跳过超过 20 帧（worker 异常/卡死）回退同步生成，避免世界破洞
    if (!preGen.has(it.k) && workerOK) {
      dispatchWorker(it.cx, it.cz);
      if (!preGen.has(it.k)) {
        const d = (deferSince.get(it.k) || 0) + 1;
        deferSince.set(it.k, d);
        if (d <= 20) { skips++; continue; }
      }
    }
    deferSince.delete(it.k);
    genQueue.delete(it.k);
    loadChunkNow(it.cx, it.cz, fresh);
    if (++n >= budget) break;
  }
  if (fresh.length) {
    enqueueLightJob(fresh);   // r181：列扫描同步 + BFS 传播按帧切片（旧版当帧全跑是跨区块顿卡主因）
    for (const [cx, cz] of fresh) pendingMesh.add(ck(cx, cz));   // r184：不再连锁重建四邻网格（与 r183 updateChunks 路径同理：邻块面向新块的面要么埋在实体里要么本就应画）；边界光照变化由光作业完成后的 repaint 覆盖
  }
}
// ---------- r175：Web Worker 多线程地形生成 ----------
// genChunk（噪声/地形）是加载区块顿卡的主因。把它放到后台线程：worker 预生成玩家周围的区块填 preGen，
// loadChunkNow 命中 preGen 就直接用（主线程零 genChunk 开销）；没命中则回退同步 genChunk（行为不变的安全网）。
// worker 源码是自包含函数 __terrainWorkerMain（terrainWorker.js），用 toString() 序列化进 Blob——file:// 双击打开也能用。
function initWorkers() {
  if (workerOK || workers.length) return;                       // 只初始化一次
  if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof window.__terrainWorkerMain !== 'function') return;
  try {
    const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
    const n = Math.max(1, Math.min(3, hc - 1));                 // 1~3 个后台线程（留核心给主线程渲染/物理）
    for (let i = 0; i < n; i++) {
      const blob = new Blob(['(' + window.__terrainWorkerMain.toString() + ')()'], { type: 'text/javascript' });
      const url = URL.createObjectURL(blob);
      const w = new Worker(url);
      w.onmessage = (e) => onWorkerChunk(e.data);
      w.onerror = () => { workerOK = false; };                  // worker 出错 → 之后全部走主线程同步生成
      workers.push(w);
    }
    workerOK = true;
  } catch (e) { workerOK = false; }
}
function onWorkerChunk(data) {
  if (!data || !data.blocks) return;
  const key = ck(data.cx, data.cz);
  const blocks = new Uint8Array(data.blocks);                   // 兼容 ArrayBuffer（真 worker，转移后）与 Uint8Array（同步桩）
  const meta = new Uint8Array(data.meta || []);
  preGen.set(key, { blocks, meta, lights: collectLights(blocks) });
  const w = workerInFlight.get(key);
  if (w) { w._busy = false; workerInFlight.delete(key); }
}
function dispatchWorker(cx, cz) {   // r181：单个派发（updatePreGen 与 processGenQueue 补派共用）
  const key = ck(cx, cz);
  if (!workerOK || CHUNKS.has(key) || preGen.has(key) || workerInFlight.has(key)) return false;
  const w = workers.find(x => !x._busy);
  if (!w) return false;
  w._busy = true;
  workerInFlight.set(key, w);
  try { w.postMessage({ cx, cz, id: key, seed: WSEED }); }   // r178：世界种子传给 worker
  catch (e) { w._busy = false; workerInFlight.delete(key); workerOK = false; return false; }
  return true;
}
function updatePreGen() {
  if (!workerOK) return;
  const pcx = Math.floor(pos.x / CS), pcz = Math.floor(pos.z / CS);
  const R = VIEW + 4;                                           // r179：预生成到视野外四圈，跨区块前更大概率已就绪
  // 收集需要预生成的区块（CHUNKS 里没有、也不在 preGen/在途），按距玩家远近排序
  const cand = [];
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
    const cx = pcx + dx, cz = pcz + dz, key = ck(cx, cz);
    if (CHUNKS.has(key) || preGen.has(key) || workerInFlight.has(key)) continue;
    cand.push({ cx, cz, key, d: Math.max(Math.abs(dx), Math.abs(dz)) });
  }
  cand.sort((a, b) => a.d - b.d);
  let dispatched = 0;
  for (const c of cand) {
    if (dispatched >= 3) break;                        // 每帧最多派发 3 个（避免消息洪水）
    if (!dispatchWorker(c.cx, c.cz)) break;            // 无空闲 worker → 本帧停止派发
    dispatched++;
  }
  // 缓存淘汰：preGen 超过 48 个时丢掉最远的（玩家可能已走远）
  if (preGen.size > 48) {
    const arr = [...preGen.keys()].map(k => { const p = k.split(','); return { k, d: Math.abs(+p[0] - pcx) + Math.abs(+p[1] - pcz) }; }).sort((a, b) => b.d - a.d);
    for (let i = 0; i < arr.length - 48; i++) { const w = workerInFlight.get(arr[i].k); if (w) workerInFlight.delete(arr[i].k); preGen.delete(arr[i].k); }
  }
}

// ---------- 天空：太阳 / 月亮 / 星空 / 云 ----------
function makeSkyTexture() {
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
  return new THREE.CanvasTexture(cv);
}
function paintSky(elev) {
  // 水下视图时 scene.background 被换成纯色 Color（无 image 画布）：天空隐藏，跳过绘制防崩溃
  if (!scene.background || !scene.background.image) return;
  const dusk = clamp(1 - Math.abs(elev) * 4, 0, 1) * (elev > -0.2 ? 1 : 0.4);
  const day = clamp(elev, 0, 1);
  const zen = [127 + day * 0, 183, 255].map((v, i) => v);
  const nightZ = [12, 18, 44], dayZ = [104, 168, 245], duskZ = [236, 132, 82];
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const zenCol = mix(mix(nightZ, dayZ, day), duskZ, dusk * 0.55);
  const horCol = mix(mix([24, 34, 64], [168, 214, 246], day), [255, 176, 110], dusk * 0.75);
  const g = scene.background.image.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, `rgb(${zenCol[0]},${zenCol[1]},${zenCol[2]})`);
  grad.addColorStop(1, `rgb(${horCol[0]},${horCol[1]},${horCol[2]})`);
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  scene.background.needsUpdate = true;
  scene.fog.color.set(`rgb(${horCol[0]},${horCol[1]},${horCol[2]})`);
}

const skyGroup = new THREE.Group(); scene.add(skyGroup);
const hazeTex = (() => {                       // 淡淡的雾晕：给日/月加一层氛围光（不受雾计算影响）
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,246,228,.5)'); grd.addColorStop(.5, 'rgba(240,236,228,.22)'); grd.addColorStop(1, 'rgba(230,236,240,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const sunTex = (() => {                        // 贴近原版：淡黄渐变日面 + 黄色描边，不刺眼的红
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  const glow = g.createRadialGradient(48, 48, 10, 48, 48, 48);
  glow.addColorStop(0, 'rgba(255,236,196,.8)'); glow.addColorStop(.5, 'rgba(255,224,168,.32)'); glow.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 96, 96);
  const body = g.createRadialGradient(44, 44, 2, 48, 48, 26);
  body.addColorStop(0, '#fff8e4'); body.addColorStop(.6, '#ffeec2'); body.addColorStop(1, '#ffd888');
  g.fillStyle = body; g.beginPath(); g.arc(48, 48, 24, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#ffd873'; g.lineWidth = 2.5; g.beginPath(); g.arc(48, 48, 24, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(236,196,132,.35)';        // 极淡日面斑纹
  g.fillRect(52, 52, 6, 4); g.fillRect(38, 58, 5, 3); g.fillRect(56, 36, 4, 3);
  return new THREE.CanvasTexture(c);
})();
const sunMesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, fog: false }));
sunMesh.scale.set(44, 44, 1);
skyGroup.add(sunMesh);
const sunHaze = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazeTex, transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
sunHaze.scale.set(110, 110, 1);
skyGroup.add(sunHaze);
const moonTex = (() => {                       // 白灰基调、偏暗的月亮
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  const glow = g.createRadialGradient(48, 48, 9, 48, 48, 48);
  glow.addColorStop(0, 'rgba(236,240,244,.55)'); glow.addColorStop(.5, 'rgba(226,230,236,.22)'); glow.addColorStop(1, 'rgba(220,228,236,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 96, 96);
  const body = g.createRadialGradient(43, 43, 2, 48, 48, 23);
  body.addColorStop(0, '#f4f4ef'); body.addColorStop(.65, '#e2e2dc'); body.addColorStop(1, '#c6c6c0');
  g.fillStyle = body; g.beginPath(); g.arc(48, 48, 21, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(246,246,240,.65)'; g.lineWidth = 1.8; g.beginPath(); g.arc(48, 48, 21, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(150,150,146,.5)';         // 灰色月海/环形山
  g.beginPath(); g.arc(54, 52, 5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(42, 56, 3.5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(50, 38, 2.5, 0, Math.PI * 2); g.fill();
  return new THREE.CanvasTexture(c);
})();
const moonMesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false }));
moonMesh.scale.set(32, 32, 1);
skyGroup.add(moonMesh);
const moonHaze = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazeTex, transparent: true, opacity: 0.34, depthWrite: false, fog: false }));
moonHaze.scale.set(84, 84, 1);
skyGroup.add(moonHaze);
const starsGeo = new THREE.BufferGeometry();
{
  const rnd = mulberry32(777), arr = [];
  for (let i = 0; i < 320; i++) {
    const th = rnd() * Math.PI * 2, el = 0.15 + rnd() * 0.8;
    arr.push(Math.cos(th) * Math.cos(el) * 190, Math.sin(el) * 190, Math.sin(th) * Math.cos(el) * 190);
  }
  starsGeo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
}
const starsMat = new THREE.PointsMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
const stars = new THREE.Points(starsGeo, starsMat);
skyGroup.add(stars);

const clouds = new THREE.Group(); scene.add(clouds);
{
  const rnd = mulberry32(99);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(24 + rnd() * 22, 3, 14 + rnd() * 16), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0.62 }));
    m.position.set(rnd() * 150 - 40, 72 + rnd() * 12, rnd() * 150 - 40);   // r229：云层抬高（原 46-52 贴山太低 → 72-84 高空）
    clouds.add(m);
  }
}

// 昼夜：dayTicks 0..24000（原版一天 20 分钟）
let dayTicks = 3000;
let dayPaused = false;
const sunAngle = () => (dayTicks / 24000) * Math.PI * 2;
const sunElev = () => Math.sin(sunAngle());
function phaseOf(t) {
  const e = Math.sin((t / 24000) * Math.PI * 2);
  if (e > 0.45) return '白天';
  if (e > 0.05) return dayTicks < 12000 ? '黎明' : '黄昏';
  return '夜晚';
}
function applyDay() {
  const e = sunElev();
  const scale = clamp(0.30 + e * 0.85, 0.14, 1.05);   // r186：夜天光下限 0.20→0.14（用户反馈夜晚再暗一点；白天不受影响）
  const dusk = clamp(1 - Math.abs(e) * 2.5, 0, 1);   // 晨昏窗口加宽：晚霞/朝霞持续时间更长
  const tint = dusk > 0.05 ? [1 + dusk * 0.18, 1 - dusk * 0.08, 1 - dusk * 0.28] : [1, 1, 1];   // 夜冷改由 paintMesh 色温承担（天光分量偏冷），避免双重冷
  sky = { scale: scale * (weather === 'storm' ? 0.62 : weather === 'rain' ? 0.8 : 1), tint };   // r170 雨天/雷暴压暗天光
  paintSky(e);
  const dir = [Math.cos(sunAngle()) * 0.7, e, -0.25];
  const l = Math.hypot(dir[0], dir[1], dir[2]);
  sunMesh.position.set(dir[0] / l * 170, dir[1] / l * 170, dir[2] / l * 170);
  sunHaze.position.copy(sunMesh.position);
  moonMesh.position.set(-dir[0] / l * 170, -dir[1] / l * 170, -dir[2] / l * 170);
  moonHaze.position.copy(moonMesh.position);
  sunMesh.material.color.set(e > 0.5 ? 0xfff6e6 : 0xffd8ae);   // 淡黄→晨昏暖橙（不再偏红）
  sunHaze.material.opacity = e > 0.5 ? 0.5 : 0.38;
  moonMesh.material.color.set(e < 0 ? 0xe0e0e4 : 0xa0a0a4);     // 白灰基调，夜晚略亮一点点、白天很暗
  moonHaze.material.opacity = e < 0 ? 0.32 : 0.16;
  starsMat.opacity = clamp(-e * 2.2, 0, 0.85);
  stars.visible = starsMat.opacity > 0.02;
  clouds.children.forEach(m => { m.material.opacity = 0.25 + clamp(e, 0, 1) * 0.45; });
  scene.fog.near = 18 + (1 - sky.scale) * 8;
  scene.fog.far = 80 + (1 - sky.scale) * 30;
  applyLight();
  const ts = document.getElementById('timeSlider');   // 暂停菜单时间滑条同步（拖动中不覆盖用户操作）
  if (ts && document.activeElement !== ts) {
    ts.value = String(dayTicks);
    document.getElementById('timeLabel').textContent = '时间 ' + fmtClock(dayTicks);
  }
}
function fmtClock(t) { t = ((t % 24000) + 24000) % 24000; const hh = (Math.floor(t / 1000) + 6) % 24, mm = Math.floor((t % 1000) * 0.06); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); }
// 水下视效：深蓝短雾 + 隐藏日月星云 + 蓝色罩层；离水时恢复天空（原版水下观感）
let uwPrev = false, skyBgTex = null;
const uwBgColor = new THREE.Color(0x123055);
function updateUnderwaterView() {
  if (!skyBgTex) skyBgTex = scene.background;   // 首次调用时记下天空贴图
  const uw = started && headUnderwater();
  const el = document.getElementById('uwOverlay');
  if (uw) {
    if (!uwPrev) { uwPrev = true; skyGroup.visible = false; clouds.visible = false; scene.background = uwBgColor; if (el) el.style.display = 'block'; }
    scene.fog.color.set(0x1a3d6b); scene.fog.near = 0.5; scene.fog.far = 22;
  } else if (uwPrev) {
    uwPrev = false; skyGroup.visible = true; clouds.visible = true; scene.background = skyBgTex; if (el) el.style.display = 'none';
    applyDay();   // 恢复天空与雾（paintSky 重画天空贴图、applyDay 设 fog.near/far）
  }
}
function paintMesh(m) {
  const base = m.userData.base, skyv = m.userData.sky, srcv = m.userData.src;
  if (!base) return;   // 树叶内芯等静态顶点色网格不参与光照重绘
  const col = m.geometry.attributes.color.array;
  const dayF = clamp(sky.scale, 0.14, 1.05);   // r186：与 applyDay 夜下限同步 0.25→0.14
  for (let i = 0; i < base.length; i++) {
    const Ls = skyv[i] * dayF, Lr = srcv[i] * 1.3;    // 天光分量 / 光源分量分开；r183：光源分量 ×1.3（用户反馈光源方块发光强度偏低）
    const L = Math.pow(Math.max(Ls, Lr), 0.75);      // r186：gamma 0.70→0.75——夜晚/封闭空间再暗一点（中间调压暗）
    const b = clamp(base[i] * (0.06 + 0.94 * L), 0.02, 1.3);   // r186：环境光底 0.10→0.06——封闭矿洞更黑但不死黑
    const w = Lr + Ls;                                 // 色温：天光微冷、光源暖，按占比混合（冷度收敛避免白桦发灰）
    const tr = w > 0 ? (1.08 * Lr + 0.86 * Ls) / w : 1;
    const tg = w > 0 ? (0.96 * Lr + 0.93 * Ls) / w : 1;
    const tb = w > 0 ? (0.84 * Lr + 1.06 * Ls) / w : 1;
    col[i * 3] = Math.min(1.15, b * sky.tint[0] * tr); col[i * 3 + 1] = Math.min(1.15, b * sky.tint[1] * tg); col[i * 3 + 2] = Math.min(1.15, b * sky.tint[2] * tb);   // r169：最终顶点色钳制 ≤1.15（float32 存 1.2 会略超断言上限 1.2）
  }
  m.geometry.attributes.color.needsUpdate = true;
}
// applyLight 分批重绘：全视野逐顶点重算一次要几十毫秒，攒在一帧里做会「顿卡」，现在每帧只重绘几个区块
let repaintQueue = [];
function repaintChunk(key) {
  const g = chunkGroups.get(key);
  if (!g) return;
  for (const m of g.children) paintMesh(m);
}
function applyLight(immediate = false) {
  // 逐顶点颜色 = 烘焙亮度 × 当前昼夜光（不重建几何，避免闪烁/越界）
  repaintQueue = [...chunkGroups.keys()];
  if (immediate) processRepaint(1e9);
}
function processRepaint(budget = 10, capMs = Infinity) {   // r187：主循环传 4ms 时间闸——昼夜重绘在慢机器上也只吃 4ms/帧；显式排空/立即路径默认不设闸
  if (!repaintQueue.length) return;
  const t0 = performance.now();
  let n = 0;
  while (repaintQueue.length && n < budget && performance.now() - t0 < capMs) { repaintChunk(repaintQueue.shift()); n++; }
}
applyDay();

// ---------- 玩家 ----------
const PW = 0.3, PH = 1.8, EYE = 1.55;
let supX = 0, supZ = 0, standY = 0;   // 潜行时最近一次脚下有支撑的格子/高度（跨帧保持；探出边缘的上限按它算）
const pos = new THREE.Vector3();
const vel = new THREE.Vector3();        // 水平速度按原版加速度/阻力模型（单位/秒）
const _fwdV = new THREE.Vector3(), _rightV = new THREE.Vector3(), _eulY = new THREE.Euler(), _rayV = new THREE.Vector3();   // r212 perf：每帧热路径临时对象复用（移动基向量/视线方向零分配）
let onGround = false, fly = false, sprintTapped = false, sneak = false;
let sneakEye = 0;   // 潜行视角下沉量（平滑过渡）
const eyeY = () => pos.y + EYE - sneakEye;
let inWater = false;   // 水中时允许借浮力跨步上岸（collideAxis assist）
let yaw = 0, pitch = 0, started = false;
let everInWorld = false;   // r231：本会话是否进过世界——暂停菜单里 BGM 继续放世界情境（原版 1.21.6+：暂停音乐不停）
let lastSpacePress = -1e9, lastForwardPress = -1e9;
let peakY = 0, lastDamage = 1e9;
let wasWater = false;

let health = 20, hunger = 20, oxygen = 20, creative = true;
let exhaustion = 0, poisonUntil = 0, poisonTick = 0, regenTick = 0, exhPayTick = 0;   // 饥饿消耗计数（只扣饥饿值，没有饱和度）+ 中毒计时 + 回血计时 + 扣饥饿节流
let cactusCd = 0;                                                     // 仙人掌伤害冷却（原版约 1 次/秒）
let deathTimer = 0;
let hurtTimer = 0;
let absorb = 0;                                                       // 金苹果吸收黄心（0~8，受伤先扣这里）
// 走路镜头起伏已移除（用户反馈像整个世界在摇、看着晕）；只保留疾跑/水下/缩放 FOV 变化 + 受击屏幕震动（事件型，非走路 bob）
let bobT = 0, bobAmp = 0, curFov = 70;
let shakeT = 0, shakeAmp = 0;                                        // 受击震动剩余时间与幅度
let zoomHeld = false;                                                // 按住 C 缩放（FOV 收窄）
function updateCameraFeel(dt) {
  let fovT = settings.fov + (sprintTapped && !fly ? 7 : 0) + (inWater ? -3 : 0);   // 疾跑拉宽、水下收窄
  if (zoomHeld) fovT = Math.max(12, settings.fov * 0.32);            // 缩放：视野约 1/3
  const rate = zoomHeld ? 14 : 6;
  if (Math.abs(curFov - fovT) > 0.05) { curFov += (fovT - curFov) * Math.min(1, dt * rate); camera.fov = curFov; camera.updateProjectionMatrix(); }
  if (shakeT > 0) {                                                  // 受击震动：短促随机三轴偏移（幅度随剩余时间衰减）
    shakeT -= dt;
    const a = shakeAmp * Math.max(0, shakeT / 0.35);
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a;
    camera.position.z += (Math.random() - 0.5) * a;
  }
}

function boxOverlaps(p, w, h, b) {
  return p.x - w < b[3] && p.x + w > b[0] && p.y < b[4] && p.y + h > b[1] && p.z - w < b[5] && p.z + w > b[2];
}
const STEP_H = 0.62;
function collideAxis(p, v, w, h, axis, prev, assist = false) {
  const lo = { x: Math.floor(p.x - w), y: Math.floor(p.y), z: Math.floor(p.z - w) };
  const hi = { x: Math.floor(p.x + w - 1e-7), y: Math.floor(p.y + h - 1e-7), z: Math.floor(p.z + w - 1e-7) };
  const hitBoxes = [];
  for (let x = lo.x; x <= hi.x; x++) for (let y = lo.y; y <= hi.y; y++) for (let z = lo.z; z <= hi.z; z++) {
    const id = get(x, y, z);
    if (!isSolid(id)) continue;
    for (const b of boxesOf(id, getMeta(x, y, z), x, y, z)) {
      if (axis !== 'y' && b[4] <= p.y + 1e-6) continue;   // 顶面不高于脚高的盒子是「脚下的地面」，不该当墙（否则站在草方块上会被水平推回）
      if (boxOverlaps(p, w, h, b)) hitBoxes.push(b);
    }
  }
  if (axis === 'y') {
    for (const b of hitBoxes) {
      // 天花板：只有「本步起点时头顶还在盒底之下」才算真正的天花板；
      // 已经与侧面重叠的盒子（贴墙上升，如水中贴着岸石往上游）不该把人拉到盒底之下，否则永远浮不到水面
      if (v.y > 0 && prev !== undefined && prev + h <= b[1] + 1e-6) { p.y = Math.min(p.y, b[1] - h); v.y = 0; }   // 真正的天花板（起点时头顶还在盒底之下）
      else if (prev !== undefined && prev >= b[4] - 0.06) { p.y = b[4]; v.y = 0; onGround = true; }   // 本步起点在盒顶附近才向上推出（贴顶站立不掉穿；侧面不推出）
    }
    return -Infinity;
  }
  let stepTop = -Infinity;
  if (assist && !fly && onGround) {   // 仅地面自动跨台阶；水中靠「离开液体」冲量上岸，不做水中自动跨步（避免贴岸误弹）
    for (const b of hitBoxes) if (b[4] > p.y && b[4] - p.y <= STEP_H && b[4] > stepTop) stepTop = b[4];
  }
  if (stepTop > p.y) {
    const saved = p.y; p.y = stepTop;
    let free = true;
    for (const b of hitBoxes) if (boxOverlaps(p, w, h, b) && b[4] > p.y + 1e-6) free = false;   // 抬高后仍被更高的盒阻挡 → 不能跨步
    p.y = saved;
    if (free) { p.y = stepTop; return stepTop; }   // 跨过矮台阶：不推回，继续前进
  }
  for (const b of hitBoxes) {
    // 按最短穿透方向推出（此前按速度符号取 min/max，重叠盒在错误一侧时会把玩家穿过墙推到对面）
    if (axis === 'x') {
      const penNeg = (p.x + w) - b[0], penPos = b[3] - (p.x - w);
      if (penNeg < penPos) p.x -= penNeg; else p.x += penPos;
      v.x = 0;
    } else {
      const penNeg = (p.z + w) - b[2], penPos = b[5] - (p.z - w);
      if (penNeg < penPos) p.z -= penNeg; else p.z += penPos;
      v.z = 0;
    }
  }
  return -Infinity;
}
function hasSupport(x, y, z, w) {
  // 潜行防边沿：只检查「目标中心格」脚下是否有顶面 ≈ 脚下高度的实体（原版：前方脚下是空洞就停下）
  const cx = Math.floor(x), cz = Math.floor(z), cy = Math.floor(y - 0.05);
  const id = get(cx, cy, cz);
  if (!isSolid(id)) return false;
  for (const b of boxesOf(id, getMeta(cx, cy, cz), cx, cy, cz)) {
    if (b[4] <= y + 0.12 && b[4] >= y - 0.35 && x - w < b[3] && x + w > b[0] && z - w < b[5] && z + w > b[2]) return true;
  }
  return false;
}

function rndSpawn() { return Math.random(); }
// 挑一个草地出生点写入 v：只用噪声判断（此时区块还没加载），重置后重新挑
function pickSpawnInto(v) {
  for (let r = 0; r < 60; r++) {
    const x = Math.floor(rndSpawn() * r - r / 2), z = Math.floor(rndSpawn() * r - r / 2);
    const h = surfaceHeight(x, z);
    const bio = biomeAt(x, z, h); if ((bio === 'plains' || bio === 'forest') && h > WATER_LEVEL) { v.set(x + 0.5, h + 1, z + 0.5); return v; }   // r178：出生点偏好平原/森林
  }
  const h = Math.max(WATER_LEVEL + 1, surfaceHeight(0, 0));
  v.set(0.5, h + 1, 0.5);
  return v;
}
const SPAWN = pickSpawnInto(new THREE.Vector3());
pos.copy(SPAWN);
initWorkers();                       // r175：启动后台地形 worker（不可用时自动回退主线程同步生成）
ensureChunks(pos.x, pos.z);          // 先加载出生点周围的区块，再按自然地形落脚
// 像原版一样直接出生在自然地形上（不再压出一块纯平正方形地台）：只在被树/花草挡住或踩在水里时就近挪一格
function spawnClearAt(x, z) {
  const h = surfaceHeight(x, z);
  if (h <= WATER_LEVEL) return false;
  const ground = get(x, h, z);
  if (ground === AIR || ground === WATER) return false;
  const a = get(x, h + 1, z), b = get(x, h + 2, z);
  return (a === AIR || PLANTS.includes(a)) && (b === AIR || PLANTS.includes(b));
}
function settleSpawn() {
  const sx = Math.floor(SPAWN.x), sz = Math.floor(SPAWN.z);
  if (spawnClearAt(sx, sz)) return;
  for (let r = 1; r <= 16; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;   // 只扫外圈，越近越优先
      const x = sx + dx, z = sz + dz;
      if (spawnClearAt(x, z)) { SPAWN.set(x + 0.5, surfaceHeight(x, z) + 1, z + 0.5); return; }
    }
  }
}
settleSpawn();
relightAll();
pos.copy(SPAWN);
supX = Math.floor(pos.x); supZ = Math.floor(pos.z); standY = pos.y;   // 潜行支撑锚点随出生点重置

function spawnPoint() { return SPAWN.clone(); }

function playerCellWater() {
  const cx = Math.floor(pos.x), cz = Math.floor(pos.z);
  // 脚/胸/眼任一格在水中即算在水中（脚到水面时仍能借浮力与跨步上岸）
  return get(cx, Math.floor(pos.y), cz) === WATER || get(cx, Math.floor(pos.y + 0.9), cz) === WATER || get(cx, Math.floor(pos.y + EYE), cz) === WATER;
}
function headUnderwater() { return get(Math.floor(pos.x), Math.floor(pos.y + EYE), Math.floor(pos.z)) === WATER; }

// 装备减伤按原版：每一点防护点 = 4% 减伤（全套皮甲 7 点 = 28%、铁/钻 20 点 = 80%，上限 80%）
function armorPoints() {
  let p = 0;
  for (const s of armor) { const a = s && ITEMS[s.id] && ITEMS[s.id].armor; if (a) p += a.points; }
  return p;
}
function armorRatio() { return Math.min(0.8, armorPoints() * 0.04); }
function damagePlayer(amount, reason) {
  if (creative || dead) return false;         // deathTimer 只是伤害闪光的淡出计时，不是无敌帧
  let dmg = Math.max(1, amount * (1 - armorRatio()));   // 只有穿在 4 个穿戴槽里的护甲才生效，最低保留 1 点
  if (absorb > 0) {                          // 金苹果吸收黄心：伤害先扣黄心，扣完才掉血
    const a = Math.min(absorb, dmg);
    absorb -= a; dmg -= a;
  }
  health = Math.max(0, health - dmg);
  lastDamage = performance.now();
  exhaustion = Math.min(8, exhaustion + 0.1);
  uiSound.hurt();
  deathFlash(reason);
  hurtFlash();
  if (settings.shake) { shakeT = 0.35; shakeAmp = Math.min(0.4, 0.06 * Math.max(1, amount)); }   // 受击屏幕震动（事件型短促）
  if (health <= 0) die();
  renderBars();
  return true;
}
// 死亡：背包物品全部撒在死亡点（复用掉落物系统），显示死亡画面等待点击「重生」
let dead = false;
let respawnPoint = null;      // 睡过床记录的重生点（床头格中心），null = 出生点
let sleeping = false, sleepT = 0;
function die() {
  if (dead) return;
  dead = true;
  deaths++; absorb = 0;                       // 统计：死亡次数；吸收黄心死亡即清空（原版）
  // bug 修复：睡觉中被僵尸打死时 sleeping 仍是 true → 重生后睡眠流程继续跑（画面又渐暗、跳到白天、再冻住玩家）
  sleeping = false; sleepT = 0;
  { const sf = document.getElementById('sleepFade'); if (sf) sf.style.opacity = '0'; }
  mouseHeld = false; mining = null; crackMesh.visible = false;   // 停止挖掘（stopMine 只存在于调试句柄里，这里直接复位）
  const scatter = (st) => { if (!st) return; spawnItem(st.id, st.count, pos.x, pos.y + 0.7, pos.z, (Math.random() - 0.5) * 2.4, 1.6, (Math.random() - 0.5) * 2.4); };
  hotbar.forEach(scatter); mainInv.forEach(scatter); craft.forEach(scatter);
  hotbar.fill(null); mainInv.fill(null); craft.fill(null);
  if (cursor) { dropStack(cursor); cursor = null; renderCursor(); }
  updateHotbarDOM(); if (invOpenFlag) renderInv();
  renderBars();
  const el = document.getElementById('deathOverlay');
  if (el) el.style.display = 'flex';
  document.exitPointerLock();
}
// 玩家受击：红色全屏闪光 + 朝攻击反方向击退与轻微上抛（与生物受击一致）
function knockPlayerAway(mx, mz) {
  const dx = pos.x - mx, dz = pos.z - mz;
  const l = Math.hypot(dx, dz) || 1;
  vel.x += dx / l * 3.2; vel.z += dz / l * 3.2;
  vel.y = Math.max(vel.y, 2.6);
}
function deathFlash(reason) {
  const el = document.getElementById('deathFlash');
  el.textContent = reason; el.style.opacity = '1'; deathTimer = 1.2;
}
function hurtFlash() {
  const el = document.getElementById('hurtFlash');
  if (!el) return;
  el.style.opacity = '0.5'; hurtTimer = 0.5;
}
function respawn() {
  // 睡过床则用床的重生点（床头中心，落到该格地面之上），否则用出生点
  const rx = respawnPoint ? respawnPoint.x : SPAWN.x, rz = respawnPoint ? respawnPoint.z : SPAWN.z;
  ensureChunks(rx, rz);   // 重生点所在区块可能已卸载：先加载，否则地面高度按「未加载」算成 0 会把人塞进地里
  const p = respawnPoint
    ? new THREE.Vector3(respawnPoint.x, solidSurfaceTop(Math.floor(respawnPoint.x), Math.floor(respawnPoint.z)) + 1, respawnPoint.z)
    : spawnPoint();
  pos.copy(p); vel.set(0, 0, 0);
  health = 20; hunger = 20; oxygen = 20; exhaustion = 0; poisonUntil = 0; exhPayTick = 0; peakY = pos.y;   // 生命与饥饿回满
  absorb = 0;                             // 吸收黄心不跨重生保留
  dead = false;
  const el = document.getElementById('deathOverlay');
  if (el) el.style.display = 'none';
  renderBars(); updateHotbarDOM();
  if (started) gameEl.requestPointerLock();
}
// 夜晚右键床：画面渐暗 → 跳到白天，并记录重生点；白天右键只提示
function sleepAtBed(x, y, z) {
  if (sunElev() > 0.05) { toast('只能在晚上睡觉'); uiSound.click(); return; }
  // 原版：附近有敌对生物时不能睡觉（否则睡到一半被围殴致死）；r199：僵尸→全部敌对生物（骷髅/蜘蛛/苦力怕）
  for (const m of mobs) {
    if ((m.type === 'zombie' || m.type === 'skeleton' || m.type === 'spider' || m.type === 'creeper') && m.pos.distanceTo(pos) < 12) { toast('附近有敌对生物，不能睡觉'); uiSound.click(); return; }
  }
  const m = getMeta(x, y, z), rot = m & 7;
  const hx = rot === 1 ? 1 : rot === 3 ? -1 : 0, hz = rot === 2 ? 1 : rot === 0 ? -1 : 0;
  const head = (m & 8) ? [x, z] : [x + hx, z + hz];    // 点的是床尾格时，床头在其前方一格
  respawnPoint = { x: head[0] + 0.5, z: head[1] + 0.5 };
  sleptOnce = true;   // 成就「安稳入睡」
  sleepCount++;        // 统计：累计睡觉次数（成就「睡得香」用）
  sleeping = true; sleepT = 0;
  // bug 修复：睡觉时主循环仍会跑 updateMining → 按住左键右键床入睡后，睡着的状态下还在继续挖方块
  mouseHeld = false; mining = null; crackMesh.visible = false;
  const el = document.getElementById('sleepFade');
  if (el) el.style.opacity = '0';
  uiSound.close();
  document.exitPointerLock();
}

// ---- 钓鱼（r171）：右键钓竿抛竿，浮漂+鱼线，一段时间后钓上鱼 ----
let fishing = null, bobberMesh = null, fishLine = null;
function ensureFishingMeshes() {
  if (bobberMesh) return;
  // r185：浮漂改实体浮漂组（上红下白双色漂身 + 垂下的灰色细钩，原版样式）；场景无动态灯光，
  // 旧版 MeshLambertMaterial 红球在无灯场景渲染成黑球 → 全部换 MeshBasicMaterial
  bobberMesh = new THREE.Group();
  const floatTop = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd23f2e }));
  const floatBot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf0ece2 }));
  const hookRod = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.55, 0.02), new THREE.MeshBasicMaterial({ color: 0x9a9a9a }));
  hookRod.position.y = -0.32;
  bobberMesh.add(floatTop, floatBot, hookRod);
  bobberMesh.visible = false; scene.add(bobberMesh);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  fishLine = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.7 }));
  fishLine.frustumCulled = false; fishLine.visible = false; scene.add(fishLine);
}
function clearFishing() { fishing = null; if (bobberMesh) bobberMesh.visible = false; if (fishLine) fishLine.visible = false; }
function castFishing() {
  ensureFishingMeshes();
  if (fishing) { clearFishing(); return; }                       // 再右键 = 收竿
  const dir = rayDir();
  fishing = { p: new THREE.Vector3(pos.x + dir.x * 0.6, eyeY() + dir.y * 0.6, pos.z + dir.z * 0.6), v: new THREE.Vector3(dir.x * 9, dir.y * 9 + 2.5, dir.z * 9), phase: 'fly', t: 0 };
  bobberMesh.visible = true; fishLine.visible = true; uiSound.click();
}
function updateFishing(dt) {
  if (!fishing) return;
  const f = fishing;
  if (f.phase === 'fly') {
    f.v.y -= 18 * dt; f.p.addScaledVector(f.v, dt);
    if (get(Math.floor(f.p.x), Math.floor(f.p.y), Math.floor(f.p.z)) === WATER || f.p.y <= 4) { f.phase = 'float'; f.t = 4 + Math.random() * 8; }   // r185：等待 4-12 秒（旧版 2-7 秒太快，没钓鱼味）
  } else {
    f.t -= dt;
    // r191 bugfix：浮漂所在格不再是水（被舀走/挖掉）或玩家离开 >14 格 → 自动收竿，否则浮漂悬空白钓
    if (get(Math.floor(f.p.x), Math.floor(f.p.y), Math.floor(f.p.z)) !== WATER || f.p.distanceTo(pos) > 14) { clearFishing(); return; }
    if (f.t <= 0) {
      // r185 原版式渔获表：78% 鱼（25% 概率两条）/ 17% 杂物（木棍、线、腐肉、羽毛）/ 5% 一大群鱼（三条）
      const r = Math.random();
      if (r < 0.78) { addItem(129, Math.random() < 0.25 ? 2 : 1); toast('钓上了鱼！'); }
      else if (r < 0.95) {
        const j = Math.random();
        if (j < 0.3) { addItem(104, 1 + Math.floor(Math.random() * 2)); toast('钓上了木棍……'); }
        else if (j < 0.6) { addItem(132, 1 + Math.floor(Math.random() * 3)); toast('钓上了线……'); }
        else if (j < 0.8) { addItem(118, 1); toast('钓上了腐肉……'); }
        else { addItem(119, 1 + Math.floor(Math.random() * 2)); toast('钓上了羽毛……'); }
      } else { addItem(129, 3); toast('钓到一大群鱼！'); }
      uiSound.eat(); clearFishing(); return;
    }
  }
  bobberMesh.position.copy(f.p);
  const dir = rayDir();
  const lp = fishLine.geometry.attributes.position.array;
  lp[0] = pos.x + dir.x * 0.5; lp[1] = eyeY() - 0.15 + dir.y * 0.5; lp[2] = pos.z + dir.z * 0.5;
  lp[3] = f.p.x; lp[4] = f.p.y; lp[5] = f.p.z;
  fishLine.geometry.attributes.position.needsUpdate = true;
}

function update(dt) {
  updateFishing(dt);
  dayTicks += dt * 20;
  if (dayTicks >= 24000) { dayTicks -= 24000; dayTotal++; }   // 统计「生存天数」：跨越 24000 时 +1
  if (Math.floor(dayTicks / 300) !== lastDayTickBucket) { lastDayTickBucket = Math.floor(dayTicks / 300); applyDay(); }
  clouds.children.forEach(m => { m.position.x += dt * 1.1; if (m.position.x - pos.x > 110) m.position.x -= 220; else if (m.position.x - pos.x < -110) m.position.x += 220; if (m.position.z - pos.z > 110) m.position.z -= 220; else if (m.position.z - pos.z < -110) m.position.z += 220; });   // r229：云随风漂移 + 相对玩家回绕（环绕玩家存在但不随玩家平移）

  if (dead || sleeping) {              // 死亡画面 / 睡觉渐暗：冻结玩家，生物与时间继续
    if (sleeping) {
      sleepT += dt;
      const el = document.getElementById('sleepFade');
      if (el) el.style.opacity = String(clamp(sleepT / 1.2, 0, 1));
      if (sleepT >= 1.2) {
        sleeping = false; sleepT = 0;
        if (el) el.style.opacity = '0';
        dayTicks = 5000; lastDayTickBucket = -1; applyDay();   // 直接跳到白天
        for (const mm of mobs.filter(m => m.type === 'zombie')) removeMob(mm);
        toast('天亮了 · 重生点已记录');
        if (started) gameEl.requestPointerLock();
      }
    }
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0);
    camera.rotation.z = 0;   // 死亡/睡眠冻帧：清掉走路起伏留下的侧倾
    updateMobs(dt);
    updateArrows(dt);
    return;
  }

  const _sy = Math.sin(yaw), _cy = Math.cos(yaw);   // r212 perf：零分配基向量（直接三角展开，免 Euler 临时对象；等价于 applyEuler(Y)）
  const fwd = _fwdV.set(-_sy, 0, -_cy);
  const right = _rightV.set(_cy, 0, -_sy);
  const mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const mz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS ? 1 : 0);
  inWater = playerCellWater();   // 模块级：供 collideAxis 跨步判定使用
  if (inWater) waterFlowPush(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z), vel, dt, 8);   // r210：原版水流推动玩家

  let dirx = fwd.x * mz + right.x * mx, dirz = fwd.z * mz + right.z * mx;
  const dl = Math.hypot(dirx, dirz); if (dl > 1) { dirx /= dl; dirz /= dl; }
  const sprint = sprintTapped && !sneak && (mx !== 0 || mz !== 0);   // 飞行中双击 W 也可疾跑
  const terminal = fly ? (sprint ? 15.5 : 9) : inWater ? 1.7 : sneak ? 1.3 : sprint ? 5.6 : 4.4;
  const drag = fly || inWater ? 0.9 : 0.546;
  const rate = Math.min(1, dt * 20 * (1 - drag));
  if (dl > 0) {                 // 有按键输入：向终端速度逼近（原版加速曲线）
    vel.x += (dirx * terminal - vel.x) * rate;
    vel.z += (dirz * terminal - vel.z) * rate;
  } else {                      // 松键后：不再被「拉回 0」，而是按当前速度滑行一段再停（惯性）
    // 地面 0.94/tick ≈ 半速在 0.55 秒、约 1.9 秒停住；飞行 0.96/tick ≈ 停 2.6 秒；水中 0.92/tick
    // 松键后滑行：按「多少秒停住」做指数衰减（与帧率无关）。地面 0.3 秒（原版短滑行，不冰面）；飞行与水中 1 秒
    const glideSec = fly || inWater ? 1.0 : 0.3;
    const k = Math.pow(0.05, dt / glideSec);   // glideSec 后速度降到约 5%
    vel.x *= k; vel.z *= k;
  }
  window.__mcMove = { fwd, right, mx, mz, move: { x: vel.x * dt, z: vel.z * dt }, vel: { x: vel.x, y: vel.y, z: vel.z }, sprint };

  const cellIdL = get(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z));
  const onLadder = !fly && BLOCKS[cellIdL] && BLOCKS[cellIdL].shape === 'ladder';   // r188：中心格踩在梯子上 = 攀爬态

  if (fly) {
    vel.y = (keys.Space ? 1 : 0) * 6 - (sneak ? 1 : 0) * 6;   // 飞行：Space 上升，Shift（潜行）下降
  } else if (onLadder) {
    // 梯子（r188）：Space 爬升 / Shift 下爬 / 静止缓慢下滑；peakY 重置 → 爬梯不累计摔落高度
    vel.y = keys.Space ? 3.0 : (sneak ? -2.4 : -0.5);
  } else if (inWater) {
    // 原版式水中竖直：每 tick 按 drag 0.8 衰减（入水时的下落速度很快被吃掉），按跳跃＝上浮（每 tick +0.7 → 终端约 3.5 格/秒），不按则缓慢下沉（每 tick -0.4 → 约 -2 格/秒）
    vel.y *= Math.pow(0.8, dt * 20);
    if (keys.Space) vel.y = Math.min(vel.y + 0.7 * 20 * dt, 3.6);
    else vel.y = Math.min(vel.y - 0.4 * 20 * dt, -2.2);
  } else {
    // 「离开液体」判定：上一帧还在水里、本帧离开、按着跳跃且有水平动能、贴岸 → 向上初速度（≈0.3/tick），配合前进越过同高度岸沿
    const leavingWater = wasWater && dl > 0.1;
    const ax = Math.floor(pos.x + Math.sign(vel.x) * (PW + 0.5));
    const az = Math.floor(pos.z + Math.sign(vel.z) * (PW + 0.5));
    const nearShore = leavingWater && (isSolid(get(ax, Math.floor(pos.y), az)) || isSolid(get(ax, Math.floor(pos.y - 0.5), az)));
    if (keys.Space && (onGround || (leavingWater && nearShore))) { vel.y = leavingWater && !onGround ? 7 : 8.8; onGround = false; if (!creative) exhaustion += 0.1; }   // 原版：跳跃消耗 0.1 exhaustion（创造模式不消耗）
    vel.y = Math.max(vel.y - 24 * dt, -40);
  }
  if (inWater || onLadder) peakY = pos.y; else if (!fly) peakY = Math.max(peakY, pos.y);   // r169 bugfix：入水重置摔落高度，杜绝深水中 peakY 累计、出水着地「幻摔」扣血；r188：梯上同样重置

  const ticksTotal = Math.hypot(vel.x, vel.z) * dt;
  const steps = Math.max(1, Math.ceil(ticksTotal / 0.4));
  const sx = vel.x * dt / steps, sz = vel.z * dt / steps;
  const sneakGuard = sneak && !fly && !inWater;
  const prevOnGround = onGround;
  for (let i = 0; i < steps; i++) {
    if (sx !== 0) {
      if (sneakGuard && !hasSupport(pos.x + sx, pos.y, pos.z, PW)) {
        // 潜行探出边缘：中心最多越出支撑格边界 0.3（保持速度，探到极限就停；原版不会掉出边缘，能够到外侧搭方块）
        pos.x = sx > 0 ? Math.min(pos.x + sx, supX + 1.45) : Math.max(pos.x + sx, supX - 0.45);
      } else {
        pos.x += sx;
        const top = collideAxis(pos, vel, PW, PH, 'x', undefined, true);
        if (top > pos.y) pos.y = top;      // 自动上台阶（≤0.62，原版走路体验；用上一帧的 onGround）
        if (hasSupport(pos.x, pos.y, pos.z, PW)) { supX = Math.floor(pos.x); standY = pos.y; }
      }
    }
    if (sz !== 0) {
      if (sneakGuard && !hasSupport(pos.x, pos.y, pos.z + sz, PW)) {
        pos.z = sz > 0 ? Math.min(pos.z + sz, supZ + 1.45) : Math.max(pos.z + sz, supZ - 0.45);
      } else {
        pos.z += sz;
        const top = collideAxis(pos, vel, PW, PH, 'z', undefined, true);
        if (top > pos.y) pos.y = top;
        if (hasSupport(pos.x, pos.y, pos.z, PW)) { supZ = Math.floor(pos.z); standY = pos.y; }
      }
    }
  }
  onGround = false;
  const ysteps = Math.max(1, Math.ceil(Math.abs(vel.y) * dt / 0.4));
  for (let i = 0; i < ysteps; i++) {
    const prevY = pos.y;
    pos.y += vel.y * dt / ysteps;
    collideAxis(pos, vel, PW, PH, 'y', prevY);
    // r192 农业：踩踏判定——脚所在格是种在耕地上的小麦（未熟）→ 踩碎（原版：作物不抗踏，实体接触即碎）
    {
      const tx = Math.floor(pos.x), ty = Math.floor(pos.y), tz = Math.floor(pos.z);
      const tid = get(tx, ty, tz);
      if ((tid === 46 || tid === 47) && get(tx, ty - 1, tz) === 45) finishBreak({ x: tx, y: ty, z: tz, id: tid });
    }
  }
  if (hasSupport(pos.x, pos.y, pos.z, PW)) standY = pos.y;
  // 潜行探出边缘时悬停：脚下已无支撑但仍在潜行且上一帧着地 → 不掉下去（原版潜行不会掉出边缘）
  if (sneakGuard && prevOnGround && !hasSupport(pos.x, pos.y, pos.z, PW)) {
    pos.y = standY;
    vel.y = 0; onGround = true; peakY = pos.y;
  }
  pos.y = clamp(pos.y, 1, H - 1);              // 水平无限（流式世界），只限制纵向
  if (pos.y < -6) { pos.copy(spawnPoint()); vel.set(0, 0, 0); damagePlayer(2, '掉入虚空'); }
  if (onGround && dl > 0.15 && !fly && !inWater) {
    const gid = get(Math.floor(pos.x), Math.floor(pos.y - 0.1), Math.floor(pos.z)) || 2;
    playStep(gid);
    // 脚步扬尘：泥土/沙子/砂砾/雪层这类表面才扬尘（随机触发，3 粒小颗粒）
    if (Math.random() < 0.35 && (gid === 2 || gid === 5 || gid === 15 || gid === 43))
      spawnParts(pos.x, pos.y + 0.06, pos.z, tileAvgColor((BLOCKS[gid] || BLOCKS[2]).tile), 3, 0.5, 1.1);
  }
  if (inWater && !wasWater) { uiSound.splash(); spawnParts(pos.x, pos.y + 0.3, pos.z, 0x9fc8e8, 10, 0.9, 2.2); }   // 入水溅射
  wasWater = inWater;
  if (!fly && !inWater) distWalked += Math.hypot(vel.x, vel.z) * dt;   // 统计：累计行走距离

  // 原版仙人掌：身体与仙人掌 AABB 重叠即掉血（约 1 点 / 秒），生存模式下有效
  if (cactusCd > 0) cactusCd -= dt;
  if (!creative && !dead && cactusCd <= 0) {
    outer: for (let cx = Math.floor(pos.x - PW); cx <= Math.floor(pos.x + PW); cx++) {
      for (let cy = Math.floor(pos.y); cy <= Math.floor(pos.y + PH); cy++) {
        for (let cz = Math.floor(pos.z - PW); cz <= Math.floor(pos.z + PW); cz++) {
          const gid2 = get(cx, cy, cz);
          if (gid2 !== CACTUS && gid2 !== 50) continue;   // 仙人掌 + 岩浆（r169）
          const b = gid2 === 50 ? [cx, cy, cz, cx + 1, cy + 1, cz + 1] : boxesOf(CACTUS, 0, cx, cy, cz)[0];
          if (pos.x - PW < b[3] && pos.x + PW > b[0] && pos.y < b[4] && pos.y + PH > b[1] && pos.z - PW < b[5] && pos.z + PW > b[2]) {
            damagePlayer(gid2 === 50 ? 4 : 1, gid2 === 50 ? '被岩浆灼伤' : '被仙人掌扎伤');
            cactusCd = gid2 === 50 ? 0.5 : 1;             // 仙人掌约每秒一次、岩浆每秒两次
            break outer;
          }
        }
      }
    }
  }

  if (onGround) {
    const drop = peakY - pos.y;
    if (drop > 3 && !inWater && !fly) damagePlayer(Math.floor(drop - 3), '摔伤');
    peakY = pos.y;
  }

  if (!creative) {
    // 只有一个**饥饿值**（没有饱和度）：exhaustion 只在移动/跳跃/挖掘/攻击/受伤时按「格数或次数」累积，
    // 走路很慢（0.015/格 ≈ 走 66 格掉 1 点），疾跑 0.08/格 ≈ 跑 50 格掉 1 点，游泳 0.02/格。
    // 关键修复：旧版上限 40 且**每帧**都结算，冲刺攒下的存量会在停下后的连续帧里逐帧扣饥饿
    // （「走两格就掉一格」就是这个）；现在上限 8（最多欠 2 点）且每 0.3 秒最多扣一次。
    // 饥饿结算：**真正走过的格数** × 每格消耗。旧版用的是方向长度 dl（每帧都是 1），所以走路每秒 +0.9、
    // 攒满阈值就「走两格掉一格」——这是这条被反复反馈的根因。
    const moved = Math.hypot(vel.x, vel.z) * dt;
    if (inWater) exhaustion += moved * 0.02;
    else if (sprint) exhaustion += moved * 0.08;
    else if (mx !== 0 || mz !== 0) exhaustion += moved * (sneak ? 0.01 : 0.015);
    exhaustion = Math.min(8, exhaustion);
    exhPayTick += dt;
    if (exhaustion > 4 && exhPayTick > 0.3) { exhaustion -= 4; exhPayTick = 0; hunger = Math.max(0, hunger - 1); }
    if (poisonUntil > performance.now()) {                    // 生鸡肉中毒：每秒 1 点，持续 4 秒
      if (performance.now() - poisonTick > 1000) { poisonTick = performance.now(); damagePlayer(1, '生鸡肉不干净'); }
    }
    if (hunger <= 0 && performance.now() - lastDamage > 4000 && health > 1) damagePlayer(1, '饥饿');
    // 回血：**只看饥饿值**——满（20）每 0.5 秒回 1 点，只差半格（≥19）每 4 秒回 1 点，18 及以下不回血。
    // 血量本身不影响饥饿下降速度，回血也不额外消耗 exhaustion。
    if (health < 20 && hunger >= 19) {
      regenTick += dt;
      if (regenTick >= (hunger >= 20 ? 0.5 : 4)) { regenTick = 0; health = Math.min(20, health + 1); }
    } else regenTick = 0;
    if (headUnderwater()) { oxygen = Math.max(0, oxygen - dt * 1.67); if (oxygen <= 0 && performance.now() - lastDamage > 1000) damagePlayer(1, '溺水'); }   // r186：水下氧气消耗 2.5→1.67（÷1.5，掉得慢一点）
    else oxygen = Math.min(20, oxygen + dt * 5);
  } else oxygen = 20;

  if (deathTimer > 0) {
    deathTimer -= dt;
    const el = document.getElementById('deathFlash');
    el.style.opacity = String(clamp(deathTimer / 1.2, 0, 1));
  }
  if (hurtTimer > 0) {
    hurtTimer -= dt;
    const el = document.getElementById('hurtFlash');
    if (el) el.style.opacity = String(clamp(hurtTimer / 0.5, 0, 1) * 0.5);
  }

  skyGroup.position.copy(camera.position);
  sneakEye += ((sneak && !fly ? 0.16 : 0) - sneakEye) * Math.min(1, dt * 10);   // 潜行视角略微降低
  camera.position.set(pos.x, eyeY(), pos.z);
  camera.rotation.set(pitch, yaw, 0);
  updateCameraFeel(dt);   // 走路镜头起伏 + 疾跑/水下 FOV（在相机落位之后叠加，pos 每帧重设不累积）

  updateMobs(dt);
  updateArrows(dt);
  highlightTarget();
}
let lastDayTickBucket = -1;

// ---------- 生物（猪 / 僵尸） ----------
const mobs = [];
// ---------- r204：小白箭矢（原版：小白为远程攻击者）——箭实体+物理+命中判定，mesh 池化复用 ----------
const arrows = [];
const arrowPool = [];
function arrowMesh() {
  let a = arrowPool.pop();
  if (!a) {
    a = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0xd8d0c0 }));
    scene.add(a);
  }
  a.visible = true;
  return a;
}
function losToPlayer(m) {   // 视线判定：小白眼高到玩家胸高每 0.5 格采样，遇实心即看不见不能射
  const sx = m.pos.x, sy = m.pos.y + MOB_SIZE[m.type].h * 0.8, sz = m.pos.z;
  const tx = pos.x, ty = pos.y + 1.2, tz = pos.z;
  const l = Math.hypot(tx - sx, ty - sy, tz - sz);
  const steps = Math.max(1, Math.ceil(l / 0.5));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isSolid(get(Math.floor(sx + (tx - sx) * t), Math.floor(sy + (ty - sy) * t), Math.floor(sz + (tz - sz) * t)))) return false;
  }
  return true;
}
function spawnArrow(m) {
  const sx = m.pos.x, sy = m.pos.y + MOB_SIZE[m.type].h * 0.85, sz = m.pos.z;
  const dx = pos.x - sx, dy = pos.y + 1.2 - sy, dz = pos.z - sz;
  const l = Math.hypot(dx, dy, dz) || 1;
  const sp = 26;                                    // 箭速（格/秒）：快而平直的原版手感
  arrows.push({ pos: new THREE.Vector3(sx, sy, sz), vel: new THREE.Vector3(dx / l * sp, dy / l * sp, dz / l * sp), life: 6, mesh: arrowMesh(), shooter: m, grace: 0 });
}
function updateArrows(dt) {
  for (let i = arrows.length - 1; i >= 0; i--) {
    const a = arrows[i];
    a.life -= dt;
    a.vel.y -= 6 * dt;                              // 轻重力：弹道平直略带下坠
    a.pos.x += a.vel.x * dt; a.pos.y += a.vel.y * dt; a.pos.z += a.vel.z * dt;
    let dead = a.life <= 0;
    if (!dead && isSolid(get(Math.floor(a.pos.x), Math.floor(a.pos.y), Math.floor(a.pos.z)))) dead = true;   // 插墙消失
    if (!dead) for (const m of mobs) {                                    // r206 原版化：箭命中生物（3 伤 + 闪红），盒式判定贴近原版生物碰撞箱；跳过射手自己避免射出瞬间自命中
      if (m === a.shooter) continue;
      const ms = MOB_SIZE[m.type] || { w: 0.4, h: 1.5, cy: 0.8 };
      if (Math.abs(a.pos.y - (m.pos.y + ms.cy)) < ms.h * 0.5 + 0.3 &&
          Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z) < ms.w * 0.5 + 0.4) {
        m.hp -= 3; m.flashT = 0.5; mobTint(m, true);
        if (m.hp <= 0) startMobDeath(m);
        dead = true; break;
      }
    }
    if (!dead && Math.hypot(a.pos.x - pos.x, a.pos.y - (pos.y + 0.9), a.pos.z - pos.z) < 0.6) { damagePlayer(3, '被小白箭射死'); dead = true; }
    if (dead) { a.mesh.visible = false; arrowPool.push(a.mesh); arrows.splice(i, 1); }
    else {
      a.mesh.position.copy(a.pos);
      a.mesh.rotation.set(0, Math.atan2(-a.vel.z, a.vel.x), 0);   // 水平朝向（箭小且快，不模拟俯仰）
    }
  }
}
function clearArrows() { for (const a of arrows) { a.mesh.visible = false; arrowPool.push(a.mesh); } arrows.length = 0; }
const MOB_SIZE = { pig: { w: 0.58, h: 1.4, cy: 0.78 }, cow: { w: 0.62, h: 1.6, cy: 0.95 }, sheep: { w: 0.55, h: 1.5, cy: 0.85 }, chicken: { w: 0.3, h: 0.7, cy: 0.45 }, zombie: { w: 0.3, h: 1.9, cy: 1.0 }, creeper: { w: 0.4, h: 1.7, cy: 0.85 }, skeleton: { w: 0.3, h: 1.99, cy: 1.05 }, spider: { w: 0.7, h: 0.9, cy: 0.45 } };
const mSz = m => { const b = MOB_SIZE[m.type] || { w: 0.4, h: 1.5, cy: 0.8 }; return m.baby ? { w: b.w * 0.6, h: b.h * 0.6, cy: b.cy * 0.6 } : b; };   // r215 繁殖：幼体碰撞盒 0.6 倍
const MOB_SCALE = { pig: 1.3, cow: 1.25, sheep: 1.3, spider: 1.2 };   // 动物模型放大到原版体型（鸡不变）；蜘蛛宽而扁
// 生物皮肤：64×64 分区贴图，头 / 躯干 / 四肢各占独立区块，逐部件单独 UV，不拉伸
const MOB_SKINS = {};
function mobSkin(type) {
  if (MOB_SKINS[type]) return MOB_SKINS[type];
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const px = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const speckle = (x, y, w, h, col, n) => { for (let i = 0; i < n; i++) px(x + Math.floor(Math.random() * w), y + Math.floor(Math.random() * h), 1, 1, col); };
  g.clearRect(0, 0, 64, 64);
  if (type === 'zombie') {                       // 绿皮肤 + 深绿斑点、破旧青色短袖、深蓝紫长裤
    px(0, 0, 8, 8, '#5a7f4a'); speckle(0, 0, 8, 8, '#3f5c33', 14);
    px(2, 4, 1, 1, '#223020'); px(5, 4, 1, 1, '#223020');   // 眼睛（只在正面）
    px(8, 0, 8, 8, '#5a7f4a'); speckle(8, 0, 8, 8, '#3f5c33', 10);   // 头的侧面/后面：纯皮肤，无五官
    px(16, 16, 8, 12, '#3f6f6f'); speckle(16, 16, 8, 12, '#2c4a48', 10); px(16, 26, 8, 2, '#56807f');
    px(32, 16, 8, 16, '#5a7f4a'); px(40, 16, 8, 16, '#5a7f4a');
    px(32, 16, 8, 5, '#3f6f6f'); px(40, 16, 8, 5, '#3f6f6f');   // 短袖（上段青色）
    speckle(32, 21, 16, 11, '#3f5c33', 10);
    px(16, 32, 8, 16, '#3b3a55'); px(24, 32, 8, 16, '#3b3a55'); speckle(16, 32, 16, 16, '#2a2940', 12);
  } else if (type === 'pig') {                   // 粉色头：正面鼻吻 + 两个鼻孔 + 小眼睛，侧面纯粉色
    px(0, 0, 8, 8, '#e58887'); px(0, 1, 8, 1, '#d97b79');
    px(1, 4, 6, 4, '#f0a09c'); px(1, 4, 6, 1, '#e2938f');           // 鼻吻（浅色块）
    px(2, 5, 1, 2, '#7d4a44'); px(5, 5, 1, 2, '#7d4a44');           // 鼻孔（竖向，更像原版）
    px(2, 2, 1, 1, '#4a2f28'); px(5, 2, 1, 1, '#4a2f28');           // 眼睛
    px(8, 0, 8, 8, '#df807f'); px(8, 0, 8, 1, '#ce7372');           // 头侧/后：纯粉无五官
    px(16, 16, 16, 16, '#df807f'); px(16, 28, 16, 4, '#cf7a78'); speckle(16, 16, 16, 12, '#f5aeac', 8);
    px(32, 32, 8, 16, '#cf7a78'); px(40, 32, 8, 16, '#cf7a78');
    px(0, 56, 8, 8, '#f6b3ae');                                     // 鼻头凸块纯色
  } else if (type === 'sheep') {                 // 白色蓬松躯干（明显比腿宽）、灰头灰腿、小耳朵
    px(0, 0, 8, 8, '#c2b2a6'); px(0, 0, 8, 2, '#cbbba9');           // 额头稍亮（羊毛感）
    px(1, 5, 6, 3, '#cfc7b8'); px(2, 6, 1, 1, '#6b6055'); px(5, 6, 1, 1, '#6b6055');   // 浅色鼻端 + 鼻孔
    px(2, 3, 1, 1, '#4a463e'); px(5, 3, 1, 1, '#4a463e');           // 眼睛（只在正面）
    px(8, 0, 8, 8, '#b5a89a');                                     // 头侧/后：纯灰无五官
    px(16, 16, 16, 12, '#e4e4e4'); speckle(16, 16, 16, 12, '#f2f2f2', 18); px(16, 26, 16, 2, '#dcdcdc');
    px(32, 32, 8, 16, '#b5a89a'); px(40, 32, 8, 16, '#b5a89a');
    px(48, 0, 4, 3, '#b0a698');                                     // 耳朵区块（左右耳共用）
  } else if (type === 'cow') {                     // 棕色头 + 浅色鼻镜 + 白额斑，侧面纯棕
    px(0, 0, 8, 8, '#4a3d33'); px(1, 0, 3, 2, '#7d6249');           // 额头浅斑
    px(1, 5, 6, 3, '#e2b4a4'); px(2, 6, 1, 1, '#4a3327'); px(5, 6, 1, 1, '#4a3327');   // 鼻镜 + 鼻孔
    px(2, 2, 1, 1, '#221a14'); px(5, 2, 1, 1, '#221a14');           // 眼睛（只在正面）
    px(8, 0, 8, 8, '#453a2e');                                     // 头侧/后：纯棕无五官
    px(16, 16, 16, 16, '#4a3d33'); px(18, 18, 5, 5, '#efeae2'); px(25, 22, 6, 6, '#efeae2'); px(16, 29, 16, 3, '#e6e0d4');
    px(32, 32, 8, 16, '#382d24'); px(40, 32, 8, 16, '#382d24');
    px(48, 8, 6, 4, '#d8c9a8');                                     // 角区块
    px(8, 56, 8, 8, '#d99a8c');                                     // 鼻镜凸块纯色
  } else if (type === 'creeper') {                 // 苦力怕：深浅绿斑驳躯干、正面黑脸（两眼+嘴）、四腿
    px(0, 0, 8, 8, '#4a8f3f'); speckle(0, 0, 8, 8, '#2f6b2a', 12); speckle(0, 0, 8, 8, '#6fbf5f', 8);
    px(1, 2, 2, 2, '#101410'); px(5, 2, 2, 2, '#101410');           // 眼窝
    px(3, 5, 2, 1, '#101410'); px(2, 4, 1, 2, '#101410'); px(5, 4, 1, 2, '#101410');   // 嘴（凹形）
    px(8, 0, 8, 8, '#3f7f35'); speckle(8, 0, 8, 8, '#2f6b2a', 10);
    px(16, 16, 8, 12, '#4a8f3f'); speckle(16, 16, 8, 12, '#2f6b2a', 10); speckle(16, 16, 8, 12, '#6fbf5f', 6);
    px(24, 16, 8, 12, '#4a8f3f'); speckle(24, 16, 8, 12, '#2f6b2a', 10);
    px(32, 16, 8, 16, '#3f7f35'); px(40, 16, 8, 16, '#3f7f35'); speckle(32, 16, 16, 16, '#2f6b2a', 10);
    px(16, 32, 8, 16, '#4a8f3f'); px(24, 32, 8, 16, '#4a8f3f'); speckle(16, 32, 16, 16, '#2f6b2a', 10);
  } else if (type === 'skeleton') {                // 小白：灰白骨色躯干与四肢、正面黑眼窝+嘴
    px(0, 0, 8, 8, '#d8d8d2'); speckle(0, 0, 8, 8, '#b8b8b2', 8);
    px(1, 3, 2, 2, '#1a1a1a'); px(5, 3, 2, 2, '#1a1a1a');           // 眼窝
    px(3, 6, 2, 1, '#2a2a2a');                                       // 嘴
    px(8, 0, 8, 8, '#c8c8c2'); speckle(8, 0, 8, 8, '#a8a8a2', 8);
    px(16, 16, 8, 12, '#d0d0ca'); speckle(16, 16, 8, 12, '#b0b0aa', 8);   // 肋骨躯干
    px(16, 19, 8, 1, '#9a9a94'); px(16, 22, 8, 1, '#9a9a94'); px(16, 25, 8, 1, '#9a9a94');
    px(24, 16, 8, 12, '#d0d0ca'); speckle(24, 16, 8, 12, '#b0b0aa', 8);
    px(32, 16, 8, 16, '#c8c8c2'); px(40, 16, 8, 16, '#c8c8c2'); speckle(32, 16, 16, 16, '#a8a8a2', 8);   // 细臂
    px(16, 32, 8, 16, '#c8c8c2'); px(24, 32, 8, 16, '#c8c8c2'); speckle(16, 32, 16, 16, '#a8a8a2', 8);   // 细腿
  } else if (type === 'spider') {                  // 蜘蛛：深褐黑躯干、正面八只红眼、多腿
    px(0, 0, 8, 8, '#2a221c'); speckle(0, 0, 8, 8, '#1a1510', 10);
    px(1, 3, 1, 1, '#c22a1a'); px(3, 2, 1, 1, '#c22a1a'); px(5, 3, 1, 1, '#c22a1a'); px(6, 5, 1, 1, '#c22a1a');   // 红眼群
    px(2, 5, 1, 1, '#c22a1a'); px(4, 5, 1, 1, '#c22a1a');
    px(8, 0, 8, 8, '#241d16'); speckle(8, 0, 8, 8, '#1a1510', 8);
    px(16, 16, 16, 12, '#2a221c'); speckle(16, 16, 16, 12, '#1a1510', 12);   // 宽扁躯干
    px(16, 26, 16, 2, '#1a1510');
    px(32, 16, 8, 16, '#241d16'); px(40, 16, 8, 16, '#241d16'); speckle(32, 16, 16, 16, '#1a1510', 8);
    px(16, 32, 8, 16, '#241d16'); px(24, 32, 8, 16, '#241d16'); speckle(16, 32, 16, 16, '#1a1510', 8);
  } else {                                         // 鸡：白色圆胖身体、小翅膀、黄喙、红鸡冠与肉垂、黄细腿
    px(0, 0, 8, 8, '#e3e3e3'); px(0, 0, 8, 1, '#ededed');
    px(2, 2, 1, 1, '#3a332a'); px(5, 2, 1, 1, '#3a332a');           // 眼睛（只在正面）
    px(3, 5, 2, 3, '#e8b23a');                                     // 正面下方的喙色区
    px(8, 0, 8, 8, '#d8d8d8');                                     // 头侧/后：纯白无五官
    px(16, 16, 8, 12, '#e6e6e6'); speckle(16, 16, 8, 12, '#d4d4d4', 8);
    px(32, 16, 8, 8, '#d4d4d4'); px(40, 16, 8, 8, '#d4d4d4');   // 两侧翅膀
    px(32, 32, 4, 16, '#d9a63f'); px(36, 32, 4, 16, '#d9a63f');
    px(16, 56, 8, 8, '#e8b23a'); px(24, 56, 8, 8, '#d23f2e'); px(32, 56, 8, 8, '#c23626');  // 喙 / 鸡冠 / 肉垂纯色
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  MOB_SKINS[type] = tex;
  return tex;
}
// 给 BoxGeometry 的 6 个面统一贴上皮肤中的某个矩形（画布坐标，v 轴翻转）
function uvRect(geo, x0, y0, x1, y1) {
  const uv = geo.attributes.uv, s = 1 / 64;
  const a = x0 * s, b = x1 * s, top = 1 - y0 * s, bot = 1 - y1 * s;
  for (let i = 0; i < uv.count; i += 4) { uv.setXY(i, a, top); uv.setXY(i + 1, b, top); uv.setXY(i + 2, a, bot); uv.setXY(i + 3, b, bot); }
  uv.needsUpdate = true;
}
// 只贴某一个面（BoxGeometry 面序：0=+x 1=-x 2=+y 3=-y 4=+z 5=-z；本模型约定 +z = 脸）
function uvFace(geo, faceIdx, x0, y0, x1, y1) {
  const uv = geo.attributes.uv, s = 1 / 64;
  const a = x0 * s, b = x1 * s, top = 1 - y0 * s, bot = 1 - y1 * s;
  const i = faceIdx * 4;
  uv.setXY(i, a, top); uv.setXY(i + 1, b, top); uv.setXY(i + 2, a, bot); uv.setXY(i + 3, b, bot);
  uv.needsUpdate = true;
}
// 头部/鼻喙等部件：正面贴「有五官」的矩形，其余五面贴纯色矩形（原版皮肤就是这样分区的，
// 否则眼睛/鼻孔/喙会出现在四个或六个面上）
function mobFacePart(tex, w, h, d, faceRect, plainRect, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  for (let f = 0; f < 6; f++) {
    const r = f === 4 ? faceRect : plainRect;
    uvFace(geo, f, r[0], r[1], r[2], r[3]);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
  mesh.position.set(x, y, z);
  mesh.userData = { tintable: true, baseColor: 0xffffff };
  return mesh;
}
function mobPart(tex, w, h, d, rect, x, y, z, rotX) {
  const geo = new THREE.BoxGeometry(w, h, d);
  uvRect(geo, rect[0], rect[1], rect[2], rect[3]);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
  mesh.position.set(x, y, z);
  if (rotX) mesh.rotation.x = rotX;
  mesh.userData = { tintable: true, baseColor: 0xffffff };
  return mesh;
}
function mobLeg(tex, rect, w, len, x, hipY, z) {
  const pivot = new THREE.Group();                       // 腿绕髋部摆动（僵尸只有腿动，手臂固定前伸）
  pivot.position.set(x, hipY, z);
  pivot.add(mobPart(tex, w, len, w, rect, 0, -len / 2, 0));
  return pivot;
}
function mobModel(type) {
  const g = new THREE.Group();
  const tex = mobSkin(type);
  const legs = [];
  if (type === 'zombie') {                              // 与玩家同比例：头与躯干中轴对齐，双臂水平前伸
    g.add(mobPart(tex, 0.5, 0.6, 0.3, [16, 16, 24, 28], 0, 1.15, 0));
    g.add(mobFacePart(tex, 0.5, 0.5, 0.5, [0, 0, 8, 8], [8, 0, 16, 8], 0, 1.7, 0));   // 眼睛只在正面
    g.add(mobPart(tex, 0.2, 0.2, 0.6, [32, 16, 40, 24], -0.3, 1.25, 0.35));   // 左臂前伸
    g.add(mobPart(tex, 0.2, 0.2, 0.6, [40, 16, 48, 24], 0.3, 1.25, 0.35));    // 右臂前伸
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.2, 0.85, -0.14, 0.85, 0));
    legs.push(mobLeg(tex, [24, 32, 32, 48], 0.2, 0.85, 0.14, 0.85, 0));
  } else if (type === 'pig') {
    g.add(mobPart(tex, 0.5, 0.45, 0.62, [16, 16, 32, 32], 0, 0.62, 0));
    g.add(mobFacePart(tex, 0.38, 0.38, 0.34, [0, 0, 8, 8], [8, 0, 16, 8], 0, 0.72, 0.36));
    g.add(mobPart(tex, 0.22, 0.18, 0.12, [0, 56, 8, 64], 0, 0.66, 0.56));       // 凸出的粉色鼻头（纯色块，不带五官）
    const eye = (x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.05), new THREE.MeshBasicMaterial({ color: 0x4a2f28 })); m.position.set(x, 0.8, 0.52); g.add(m); };
    eye(-0.12); eye(0.12);
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.14, 0.4, -0.16, 0.4, 0.22));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.14, 0.4, 0.16, 0.4, 0.22));
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.14, 0.4, -0.16, 0.4, -0.22));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.14, 0.4, 0.16, 0.4, -0.22));
  } else if (type === 'sheep') {
    const torso = mobPart(tex, 0.55, 0.45, 0.7, [16, 16, 32, 28], 0, 0.72, 0);       // 蓬松躯干比腿明显宽
    g.add(torso); g.userData.torso = torso;   // r217：剪毛视觉引用（躯干缩比）
    g.add(mobFacePart(tex, 0.3, 0.34, 0.3, [0, 0, 8, 8], [8, 0, 16, 8], 0, 0.82, 0.42));
    g.add(mobPart(tex, 0.14, 0.1, 0.16, [48, 0, 52, 3], -0.2, 0.86, 0.36));
    g.add(mobPart(tex, 0.14, 0.1, 0.16, [48, 0, 52, 3], 0.2, 0.86, 0.36));    // 小耳朵（纯色）
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.14, 0.5, -0.16, 0.5, 0.24));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.14, 0.5, 0.16, 0.5, 0.24));
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.14, 0.5, -0.16, 0.5, -0.24));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.14, 0.5, 0.16, 0.5, -0.24));
  } else if (type === 'cow') {
    g.add(mobPart(tex, 0.5, 0.48, 0.68, [16, 16, 32, 32], 0, 0.78, 0));       // 棕白花斑 + 白腹部
    g.add(mobFacePart(tex, 0.34, 0.34, 0.36, [0, 0, 8, 8], [8, 0, 16, 8], 0, 0.84, 0.42));
    g.add(mobPart(tex, 0.26, 0.16, 0.12, [8, 56, 16, 64], 0, 0.76, 0.62));       // 鼻镜（纯色凸块）
    g.add(mobPart(tex, 0.09, 0.09, 0.24, [48, 8, 54, 12], -0.22, 1.02, 0.36, 0.35));
    g.add(mobPart(tex, 0.09, 0.09, 0.24, [48, 8, 54, 12], 0.22, 1.02, 0.36, 0.35));   // 头两侧短角
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.16, 0.55, -0.18, 0.55, 0.24));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.16, 0.55, 0.18, 0.55, 0.24));
    legs.push(mobLeg(tex, [32, 32, 40, 48], 0.16, 0.55, -0.18, 0.55, -0.24));
    legs.push(mobLeg(tex, [40, 32, 48, 48], 0.16, 0.55, 0.18, 0.55, -0.24));
  } else if (type === 'creeper') {                 // 苦力怕：无臂、高躯干、四腿、正面黑脸头
    g.add(mobFacePart(tex, 0.5, 0.5, 0.5, [0, 0, 8, 8], [8, 0, 16, 8], 0, 1.45, 0));
    g.add(mobPart(tex, 0.5, 0.75, 0.3, [16, 16, 24, 28], 0, 0.85, 0));
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.2, 0.5, -0.16, 0.5, 0.16));
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.2, 0.5, 0.16, 0.5, 0.16));
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.2, 0.5, -0.16, 0.5, -0.16));
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.2, 0.5, 0.16, 0.5, -0.16));
  } else if (type === 'skeleton') {                // 小白：细躯干+细臂+细腿、正面黑眼窝头
    g.add(mobFacePart(tex, 0.5, 0.5, 0.5, [0, 0, 8, 8], [8, 0, 16, 8], 0, 1.7, 0));
    g.add(mobPart(tex, 0.45, 0.6, 0.25, [16, 16, 24, 28], 0, 1.15, 0));
    g.add(mobPart(tex, 0.14, 0.6, 0.14, [32, 16, 40, 24], -0.3, 1.2, 0));
    g.add(mobPart(tex, 0.14, 0.6, 0.14, [40, 16, 48, 24], 0.3, 1.2, 0));
    legs.push(mobLeg(tex, [16, 32, 24, 48], 0.14, 0.8, -0.13, 0.85, 0));
    legs.push(mobLeg(tex, [24, 32, 32, 48], 0.14, 0.8, 0.13, 0.85, 0));
  } else if (type === 'spider') {                  // 蜘蛛：宽扁腹+头+八条细腿（两侧各四）
    g.add(mobPart(tex, 0.6, 0.5, 0.7, [16, 16, 32, 28], 0, 0.5, -0.25));       // 腹（向后）
    g.add(mobFacePart(tex, 0.4, 0.35, 0.4, [0, 0, 8, 8], [8, 0, 16, 8], 0, 0.5, 0.35));   // 头（向前=脸）
    for (let s = -1; s <= 1; s += 2) for (let i = 0; i < 4; i++) {
      const lz = 0.3 - i * 0.22;
      const leg = mobLeg(tex, [32, 16, 40, 24], 0.08, 0.6, s * 0.35, 0.45, lz);
      leg.rotation.z = s * 0.7;   // 向外斜撑
      legs.push(leg);
    }
  } else {                                          // chicken
    g.add(mobPart(tex, 0.34, 0.3, 0.42, [16, 16, 24, 28], 0, 0.45, 0));
    g.add(mobFacePart(tex, 0.22, 0.22, 0.22, [0, 0, 8, 8], [8, 0, 16, 8], 0, 0.62, 0.2));
    g.add(mobPart(tex, 0.1, 0.08, 0.14, [16, 56, 24, 64], 0, 0.6, 0.36));         // 黄色短喙（纯色凸块）
    g.add(mobPart(tex, 0.12, 0.1, 0.08, [24, 56, 32, 64], 0, 0.76, 0.18));        // 红色鸡冠（纯色）
    g.add(mobPart(tex, 0.07, 0.1, 0.06, [32, 56, 40, 64], 0, 0.5, 0.32));         // 喙下肉垂（纯色）
    g.add(mobPart(tex, 0.08, 0.22, 0.3, [32, 16, 40, 24], -0.2, 0.48, 0));
    g.add(mobPart(tex, 0.08, 0.22, 0.3, [40, 16, 48, 24], 0.2, 0.48, 0));     // 两侧小翅膀
    legs.push(mobLeg(tex, [32, 32, 36, 48], 0.06, 0.22, -0.08, 0.24, 0));
    legs.push(mobLeg(tex, [36, 32, 40, 48], 0.06, 0.22, 0.08, 0.24, 0));      // 两条黄色细腿
  }
  g.add(...legs);
  const tint = [];
  g.traverse(o => { if (o.userData && o.userData.tintable) tint.push(o); });
  g.userData.tint = tint;
  g.userData.legs = legs;
  return g;
}
// 受击闪红：身体与头部材质临时染红（原版是无独立血条、只闪红 + 无敌 0.5 秒）
const MOB_HP = { zombie: 20, pig: 10, cow: 10, sheep: 8, chicken: 4, creeper: 20, skeleton: 20, spider: 16 };
function mobTint(m, red) {
  const t = m.group.userData.tint || [];
  for (const mesh of t) mesh.material.color.setHex(red ? 0xd4483a : mesh.userData.baseColor);
}
function spawnMob(type, x, y, z) {
  const g = mobModel(type);
  const sc = MOB_SCALE[type] || 1;
  if (g.scale && g.scale.setScalar) g.scale.setScalar(sc);
  const m = { type, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: Math.random() * 6.28,
    hp: MOB_HP[type] ?? 10, wanderT: 0, hitCd: 0, atkCd: 0, flashT: 0, fleeT: 0, group: g,
    torso: (g.userData && g.userData.torso) || null };   // r169 bugfix：atkCd 与 hitCd 分离（原僵尸攻击复用 hitCd=1.2，导致玩家 1.2s 内无法反击）；r217：躯干引用
  if (type === 'chicken') m.eggT = 300 + Math.random() * 300;   // r217：原版 EggLayTime 6000~12000 ticks（5~10 分钟）
  scene.add(m.group); mobs.push(m); return m;
}
function makeBaby(m) {   // r215 繁殖：幼体 = 0.55 倍模型 + 成长计时（原版 20 分钟，此处 10 分钟）；喂小麦右键加速
  m.baby = true; m.growT = 600;
  const sc = (MOB_SCALE[m.type] || 1) * 0.55;
  if (m.group && m.group.scale && m.group.scale.setScalar) m.group.scale.setScalar(sc);
}
function removeMob(m) {
  scene.remove(m.group);
  const i = mobs.indexOf(m); if (i >= 0) mobs.splice(i, 1);
}
// r195：死亡沉没动画——先移出 mobs（不再更新/碰撞），模型缩小+下沉半秒后移除（原版死亡即消失的柔和版）
const dyingMobs = [];
function startMobDeath(m) {
  const i = mobs.indexOf(m); if (i >= 0) mobs.splice(i, 1);
  dyingMobs.push({ g: m.group, t: 0 });
}
function updateDyingMobs(dt) {
  for (let i = dyingMobs.length - 1; i >= 0; i--) {
    const d = dyingMobs[i]; d.t += dt;
    const s = Math.max(0.01, 1 - d.t / 0.45);
    if (d.g.scale && d.g.scale.set) d.g.scale.set(s, s, s);   // 桩件环境 Group 可能无 scale（spawnMob 同款守卫）
    d.g.position.y -= dt * 0.5;
    if (d.t >= 0.45) { scene.remove(d.g); dyingMobs.splice(i, 1); }
  }
}
function clearDyingMobs() { for (const d of dyingMobs) scene.remove(d.g); dyingMobs.length = 0; }
function mobSpawnTick() {
  const e = sunElev();
  const night = e < 0.05;
  const count = t => mobs.filter(m => m.type === t).length;
  if (night) {
    const kinds = ['zombie', 'zombie', 'creeper', 'skeleton', 'spider'];   // 夜晚敌对生物混合刷新（苦力怕/小白/蜘蛛）
    for (let att = 0; att < 3; att++) {
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      if (count(kind) >= (kind === 'zombie' ? 6 : 3)) continue;
      const ang = Math.random() * 6.28, r = 18 + Math.random() * 18;
      const x = Math.floor(pos.x + Math.cos(ang) * r), z = Math.floor(pos.z + Math.sin(ang) * r);
      const y = solidSurfaceTop(x, z);
      const head = MOB_SIZE[kind].h + 0.5;
      if (get(x, y, z) !== AIR && get(x, y + 1, z) === AIR && get(x, y + 1 + Math.floor(MOB_SIZE[kind].h), z) === AIR) { spawnMob(kind, x + 0.5, y + 1, z + 0.5); break; }   // r169 bugfix：净空检查改用顶部实际占据格（原 ceil(h+0.5) 跳过头部格，僵尸/骷髅/苦力怕头卡方块）
    }
  } else {
    for (let att = 0; att < 4; att++) {   // 每轮多次尝试草地落点，保证白天动物稳定刷新
      const pick = Math.random();
      const kind = pick < 0.4 ? 'cow' : pick < 0.7 ? 'sheep' : pick < 0.9 ? 'chicken' : 'pig';
      if (count(kind) >= 3) continue;   // 每类上限 3，避免时间长了动物过密
      const ang = Math.random() * 6.28, r = 12 + Math.random() * 24;
      const x = Math.floor(pos.x + Math.cos(ang) * r), z = Math.floor(pos.z + Math.sin(ang) * r);
      const y = solidSurfaceTop(x, z);
      if (get(x, y, z) === 1 && get(x, y + 1, z) === AIR && get(x, y + 2, z) === AIR) { spawnMob(kind, x + 0.5, y + 1, z + 0.5); break; }
    }
  }
  if (!night) for (const m of mobs.filter(m => m.type === 'zombie' && m.pos.distanceTo(pos) > 40)) removeMob(m);
  // r202：r169 的「白天露天 -3hp/tick」旧机制已被 updateMobs 的燃烧系统（fire 计时+雨浇灭+粒子）取代，删除避免双重扣血
  // 流式世界：离玩家太远的生物（可能已经走到卸载掉的区块里）直接移除，避免在「空气」中下沉
  for (const m of mobs.filter(m => m.pos.distanceTo(pos) > 72)) removeMob(m);
}
let mobSpawnT = 0;
// r202 原版化：苦力怕爆炸——半径内方块破坏（基岩豁免）+ 30% 概率掉物 + 玩家距离衰减伤害 + 烟/火粒子
function creeperExplode(m) {
  const cx = Math.floor(m.pos.x), cy = Math.floor(m.pos.y), cz = Math.floor(m.pos.z);
  const R = 2.6;
  const destroyed = [];   // r234：记录被炸毁的格子，爆炸后统一做重力沉降
  for (let x = cx - 3; x <= cx + 3; x++) for (let y = cy - 2; y <= cy + 2; y++) for (let z = cz - 3; z <= cz + 3; z++) {
    const id = get(x, y, z);
    if (id === 0 || id === 12) continue;   // 空气/基岩豁免
    if (Math.hypot(x - m.pos.x, y - m.pos.y, z - m.pos.z) > R) continue;
    setBlock(x, y, z, 0);
    destroyed.push([x, y, z]);
    if (Math.random() < 0.3) spawnItem(id, 1, x + 0.5, y + 0.5, z + 0.5);
  }
  for (const [gx2, gy2, gz2] of destroyed) gravityAfterRemoval(gx2, gy2, gz2);   // r234：爆炸后重力沉降（沙/砂砾失支撑下落，原版一致）
  touch(cx, cy, cz, 9);                    // 一次性重光照+网格队列（逐块 touch 会卡）
  const pd = Math.hypot(pos.x - m.pos.x, pos.y - m.pos.y, pos.z - m.pos.z);
  if (pd < 4.5) { damagePlayer(Math.max(1, Math.ceil(9 * (1 - pd / 4.5))), '被苦力怕炸死'); knockPlayerAway(m.pos.x, m.pos.z); }
  for (const om of [...mobs]) {
    if (om === m) continue;
    const od = om.pos.distanceTo(m.pos);
    if (od < 3.5) { om.hp -= Math.ceil(6 * (1 - od / 3.5)); if (om.hp <= 0) startMobDeath(om); }
  }
  spawnParts(m.pos.x, m.pos.y + 0.5, m.pos.z, 0xdddddd, 26, 2.4, 3.5);   // 烟
  spawnParts(m.pos.x, m.pos.y + 0.5, m.pos.z, 0xffa030, 14, 1.6, 4.0);   // 火
  removeMob(m);
}
// r207 TNT：引信列表 + 通用爆炸 explodeAt（TNT/连锁共用；原版：打火石右键点燃、4 秒引信白闪、爆炸波及连锁）
const primedTnt = new Map();
function primeTnt(x, y, z, fuse = 4.0) {
  const k = x + ',' + y + ',' + z;
  if (primedTnt.has(k)) return;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 1.02),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
  scene.add(mesh);
  primedTnt.set(k, { x, y, z, t: fuse, mesh });
}
function disposeTntMesh(mesh) { scene.remove(mesh); if (mesh.geometry && mesh.geometry.dispose) mesh.geometry.dispose(); if (mesh.material && mesh.material.dispose) mesh.material.dispose(); }   // stub 环境 geometry/material 无 dispose（smoke）
function clearPrimedTnt() { for (const p of primedTnt.values()) disposeTntMesh(p.mesh); primedTnt.clear(); }
function updatePrimedTnt(dt) {
  if (!primedTnt.size) return;
  for (const [k, p] of [...primedTnt]) {
    p.t -= dt;
    p.mesh.material.opacity = Math.floor(p.t * 6) % 2 === 0 ? 0.55 : 0.05;   // 引信白闪明暗（原版闪烁节奏）
    if (p.t <= 0) {
      primedTnt.delete(k); disposeTntMesh(p.mesh);
      explodeAt(p.x + 0.5, p.y + 0.5, p.z + 0.5, 4);
    }
  }
}
function spillContainer(id, x, y, z) {   // r208 bug②：容器被毁时内容散落一地并删记录（挖掘/爆炸共用语义；防孤儿 Map 与原地重建幽灵复活）
  const key = cellKey(x, y, z);
  const drop = st => { if (st) spawnItem(st.id, st.count, x + 0.5, y + 0.6, z + 0.5, (Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4); };
  if (id === 32 || id === 70 || id === 71) { const f = furnaces.get(key); if (f) { drop(f.in); drop(f.fuel); drop(f.out); furnaces.delete(key); } }   // r218：烟熏炉/高炉同熔炉散落
  else if (id === 33) { const c = chests.get(key); if (c) { for (const st of c) drop(st); chests.delete(key); } }
  else if (id === 31) { const g = workbenches.get(key); if (g) { for (const st of g) drop(st); workbenches.delete(key); } }
}
function explodeAt(ex, ey, ez, power) {
  const R = power + 0.6;
  const destroyed = [];   // r234：记录被炸毁的格子，爆炸后统一做重力沉降
  for (let x = Math.floor(ex - R); x <= Math.floor(ex + R); x++)
    for (let y = Math.floor(ey - R); y <= Math.floor(ey + R); y++)
      for (let z = Math.floor(ez - R); z <= Math.floor(ez + R); z++) {
        const id = get(x, y, z);
        if (id === 0 || id === 12 || id === WATER || id === 50) continue;   // 空气/基岩/液体豁免（原版：爆炸不消除水与岩浆，水下 TNT 不炸出海窟）
        if (id === 75) rsLevers.delete(rsKeyOf(x, y, z));      // r220：爆炸注销红石元件
        if (id === 76) rsLamps.delete(rsKeyOf(x, y, z));
        if (id === 74 || id === 75 || id === 76) rsDirty = true;
        const d = Math.hypot(x + 0.5 - ex, y + 0.5 - ey, z + 0.5 - ez);
        if (d > R) continue;
        const self = (x === Math.floor(ex) && y === Math.floor(ey) && z === Math.floor(ez));
        if (id === 69 && !self) { primeTnt(x, y, z, 0.4 + Math.random() * 1.2); continue; }   // 连锁：波及的 TNT 延迟进引信（爆心自己除外，避免无限自引）
        if (self || Math.random() < 0.8 - (d / R) * 0.5) {   // 爆心必炸；exposure 式越远越可能保留
          if (id === 26) { const up = getMeta(x, y, z) & 32; const py = y + (up ? -1 : 1); if (get(x, py, z) === 26) setBlock(x, py, z, 0); }   // r208 bug②：门整体炸毁（同挖掘语义）
          else if (id === 37) {   // r208 bug②：床整体炸毁（同挖掘语义）
            const rot = getMeta(x, y, z) & 7; const hx = rot === 1 ? 1 : rot === 3 ? -1 : 0, hz = rot === 2 ? 1 : rot === 0 ? -1 : 0;
            for (const s of [-1, 1]) { const qx = x + hx * s, qz = z + hz * s; if (get(qx, y, qz) === 37) setBlock(qx, y, qz, 0); }
          }
          if (id === 31 || id === 32 || id === 33 || id === 70 || id === 71) spillContainer(id, x, y, z);   // r208 bug②：容器内物品散落（同挖掘语义），避免孤儿 Map 残留/幽灵复活；r218 加变体炉
          setBlock(x, y, z, 0);
          destroyed.push([x, y, z]);
          if (Math.random() < 0.3) spawnItem(id, 1, x + 0.5, y + 0.5, z + 0.5);
        }
      }
  for (const [gx2, gy2, gz2] of destroyed) gravityAfterRemoval(gx2, gy2, gz2);   // r234：爆炸后重力沉降（沙/砂砾失支撑下落，原版一致）
  touch(Math.floor(ex), Math.floor(ey), Math.floor(ez), Math.ceil(R) + 2);
  const pd = Math.hypot(pos.x - ex, pos.y - ey, pos.z - ez);
  if (pd < R + 2) { if (damagePlayer(Math.max(1, Math.ceil(power * 2 * (1 - pd / (R + 2)))), '被 TNT 炸死')) knockPlayerAway(ex, ez); }   // r208 bug③：创意模式免击退（damagePlayer 返回 false）
  uiSound.explode();   // r208 bug④：爆炸音效（原版 TNT 有专属轰鸣）
  for (const om of [...mobs]) {
    const od = om.pos.distanceTo({ x: ex, y: ey, z: ez });
    if (od < R + 1.5) { om.hp -= Math.ceil(power * 1.5 * (1 - od / (R + 1.5))); if (om.hp <= 0) startMobDeath(om); }
  }
  spawnParts(ex, ey, ez, 0xdddddd, 40, 3.2, 4.5);   // 烟
  spawnParts(ex, ey, ez, 0xffa030, 22, 2.2, 5.0);   // 火
  shakeT = Math.max(shakeT, 0.5);
}
function useBoneMealAt(x, y, z) {
  const id = get(x, y, z);
  if (id === 46 && get(x, y + 1, z) === AIR) {   // 作物催熟（原版 2~5 阶段；本项目作物两阶段 → 直接成熟）
    setBlock(x, y, z, 47, 0); touch(x, y, z, 2);
    spawnParts(x + 0.5, y + 0.8, z + 0.5, 0x7ec850, 10, 0.9, 2.0);
    return true;
  }
  if (id === 1 && get(x, y + 1, z) === AIR) {   // 草方块：撒杂草/小花（原版骨粉草地行为）
    const r = Math.random();
    setBlock(x, y + 1, z, r < 0.7 ? 38 : (r < 0.85 ? 39 : 40), 0);
    touch(x, y + 1, z, 2);
    spawnParts(x + 0.5, y + 1.2, z + 0.5, 0x7ec850, 10, 0.9, 2.0);
    return true;
  }
  return false;
}

let spawnerT = 0;
function updateSpawners(dt) {   // r227 地牢刷怪笼：玩家靠近（<16 格）生成僵尸/小白，每笼上限 6，复用 spawnMob
  spawnerT -= dt;
  if (spawnerT > 0) return;
  spawnerT = 1.2;   // 每 1.2 秒扫描一次
  const px = Math.floor(pos.x), py = Math.floor(pos.y), pz = Math.floor(pos.z);
  const y0 = Math.max(1, py - 20), y1 = Math.min(H - 2, py + 6);
  for (let x = px - 16; x <= px + 16; x++) for (let z = pz - 16; z <= pz + 16; z++) for (let y = y0; y <= y1; y++) {
    if (get(x, y, z) !== 92) continue;
    if (Math.hypot(x + 0.5 - pos.x, y + 0.5 - pos.y, z + 0.5 - pos.z) > 16) continue;
    let near = 0;
    for (const m of mobs) if (Math.hypot(m.pos.x - (x + 0.5), m.pos.y - (y + 0.5), m.pos.z - (z + 0.5)) < 8) near++;
    if (near >= 6) continue;
    const sy = y + 1;
    if (get(x, sy, z) !== AIR || get(x, sy + 1, z) !== AIR) continue;
    spawnMob(Math.random() < 0.6 ? 'zombie' : 'skeleton', x + 0.5, sy, z + 0.5);
  }
}
function updateMobs(dt) {
  mobSpawnT += dt;
  if (mobSpawnT > 2) { mobSpawnT = 0; mobSpawnTick(); }
  updateSpawners(dt);
  const sunNow = sunElev();   // r203 perf：太阳高度每帧算一次（旧版每生物每帧各算一遍）
  for (const m of [...mobs]) {          // 所在区块已卸载：按原版一样让生物消失（否则会在「空气」里沉到虚空并永远追不上玩家）
    if (!chunkOf(Math.floor(m.pos.x), Math.floor(m.pos.z))) removeMob(m);
  }
  for (const m of mobs) {
    m.hitCd -= dt; m.atkCd = (m.atkCd || 0) - dt; m.kbT = (m.kbT || 0) - dt; m.wanderT -= dt; m.flashT -= dt; m.fleeT -= dt; m.aggro = (m.aggro || 0) - dt; m.roofT = (m.roofT || 0) - dt;
    m.love = (m.love || 0) - dt; m.breedCd = (m.breedCd || 0) - dt;   // r215 繁殖：求爱窗口与 breeding 冷却
    // r217 原版产出行为：成年鸡 5~10 分钟产蛋（物品实体+pop 声）；鸡空中 flap 慢落；剪毛羊吃草方块 regrow 羊毛
    if (m.type === 'chicken') {
      m.vel.y = Math.max(m.vel.y, -2.5);   // 慢落（原版鸡扇翅缓降、免疫摔落；本游戏生物本无摔落伤害）
      if (!m.baby) {
        m.eggT = (m.eggT ?? 300) - dt;
        if (m.eggT <= 0) {
          m.eggT = 300 + Math.random() * 300;
          spawnItem(144, 1, m.pos.x, m.pos.y + 0.6, m.pos.z, (Math.random() - 0.5) * 0.6, 1.4, (Math.random() - 0.5) * 0.6);
          if (pos.distanceTo(m.pos) < 16) blip(760, 0.09, 'sine', 0.05, 520);   // 原版 entity.chicken.egg pop 声
        }
      }
    } else if (m.type === 'sheep' && m.sheared) {
      if ((m.woolT || 0) > 0) m.woolT -= dt;
      else {
        const gx = Math.floor(m.pos.x), gz = Math.floor(m.pos.z), gy = Math.floor(m.pos.y) - 1;
        if (get(gx, gy, gz) === 1) { setBlock(gx, gy, gz, 2); m.sheared = false; if (m.torso) m.torso.scale.set(1, 1, 1); }   // 吃草方块→泥土（原版）+ 躯干恢复
      }
    }
    if (m.baby) { m.growT = (m.growT || 0) - dt; if (m.growT <= 0) { m.baby = false; const sc = MOB_SCALE[m.type] || 1; if (m.group && m.group.scale && m.group.scale.setScalar) m.group.scale.setScalar(sc); } }
    if (m.flashT <= 0 && m.flashT > -dt * 2) mobTint(m, false);
    if (m.kbT > 0) { m.vel.x *= 0.9; m.vel.z *= 0.9; }          // r175：击退窗口内 AI 不接管速度，冲量按摩擦衰减
    else if (m.type === 'zombie') {
      const dx = pos.x - m.pos.x, dz = pos.z - m.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 26) { m.yaw = Math.atan2(dz, dx); m.vel.x = Math.cos(m.yaw) * 3.1; m.vel.z = Math.sin(m.yaw) * 3.1; }   // r169 bugfix：追击方向改为朝向玩家（原 atan2(-dz,-dx) 使僵尸背离玩家逃跑）
      else { m.vel.x *= 0.8; m.vel.z *= 0.8; }
      if (d < 1.5 && m.atkCd <= 0 && !creative) {
        if (damagePlayer(2, '被僵尸攻击')) { m.atkCd = 1.2; knockPlayerAway(m.pos.x, m.pos.z); }   // r169 bugfix：攻击冷却走 atkCd，不再锁玩家反击（hitCd 仅受击无敌帧）
      }
    } else if (m.type === 'creeper') {
      // r202 原版化：苦力怕贴近玩家点燃引信（闪白膨胀感由 fuse 计时表达），1.5s 爆炸毁地形+范围伤害；玩家逃离开引信缓熄
      const dx = pos.x - m.pos.x, dz = pos.z - m.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 16) { m.yaw = Math.atan2(dz, dx); m.vel.x = Math.cos(m.yaw) * 2.6; m.vel.z = Math.sin(m.yaw) * 2.6; }
      else { m.vel.x *= 0.8; m.vel.z *= 0.8; }
      if (d < 2.2) { m.fuse = (m.fuse || 0) + dt; if (m.fuse >= 1.5) { creeperExplode(m); continue; } }
      else if (m.fuse > 0) m.fuse = Math.max(0, m.fuse - dt * 2);
    } else if (m.type === 'spider') {
      // r202 原版化：蜘蛛白天中立（被打才激怒 aggro），夜晚追击+近战
      const dx = pos.x - m.pos.x, dz = pos.z - m.pos.z;
      const d = Math.hypot(dx, dz);
      if ((m.aggro > 0 || sunNow <= 0.25) && d < 16 && !creative) {
        m.yaw = Math.atan2(dz, dx); m.vel.x = Math.cos(m.yaw) * 3.4; m.vel.z = Math.sin(m.yaw) * 3.4;
        if (d < 1.6 && m.atkCd <= 0) { if (damagePlayer(2, '被蜘蛛攻击')) { m.atkCd = 1.0; knockPlayerAway(m.pos.x, m.pos.z); } }
      } else if (m.fleeT > 0) {
        m.vel.x = Math.cos(m.yaw) * 3.6; m.vel.z = Math.sin(m.yaw) * 3.6;
      } else {
        if (m.wanderT <= 0) { m.wanderT = 2 + Math.random() * 4; m.yaw = Math.random() * 6.28; }
        m.vel.x = Math.cos(m.yaw) * 1.2; m.vel.z = Math.sin(m.yaw) * 1.2;
      }
    } else if (m.type === 'skeleton') {
      // r204 原版化：小白为远程攻击者——4~14 格且有视线时站定拉弓 0.7s 放箭；<4 格近身 melee 1 伤；其余游荡
      const dx = pos.x - m.pos.x, dz = pos.z - m.pos.z;
      const d = Math.hypot(dx, dz);
      m.shootT = (m.shootT || 0) - dt;
      if (d < 20 && !creative) {
        m.yaw = Math.atan2(dz, dx);
        if (d >= 4 && d <= 14 && losToPlayer(m)) {
          m.vel.x *= 0.5; m.vel.z *= 0.5;                          // 站定拉弓
          if (m.charge === undefined) { if (m.shootT <= 0) { m.charge = 0.7; m.shootT = 2.0; } }
          else { m.charge -= dt; if (m.charge <= 0) { m.charge = undefined; spawnArrow(m); } }
        } else {
          m.charge = undefined;
          if (d < 4) { m.vel.x = Math.cos(m.yaw) * 2.6; m.vel.z = Math.sin(m.yaw) * 2.6; if (d < 2 && m.atkCd <= 0) { if (damagePlayer(1, '被小白攻击')) m.atkCd = 1.2; } }
          else { m.vel.x = Math.cos(m.yaw) * 1.8; m.vel.z = Math.sin(m.yaw) * 1.8; }
        }
      } else if (m.fleeT > 0) {
        m.vel.x = Math.cos(m.yaw) * 3.6; m.vel.z = Math.sin(m.yaw) * 3.6;
      } else {
        if (m.wanderT <= 0) { m.wanderT = 2 + Math.random() * 4; m.yaw = Math.random() * 6.28; }
        m.vel.x = Math.cos(m.yaw) * 1.8; m.vel.z = Math.sin(m.yaw) * 1.8;
      }
    } else {
      // r215 繁殖（原版式）：手持小麦 8 格内吸引跟随；求爱模式找同类近身繁殖；幼体计时长大
      const heldB = hotbar[slot];
      const lure = heldB && heldB.id === 130 && m.pos.distanceTo(pos) < 8;
      if (m.fleeT > 0) {           // 受击后朝攻击反方向加速逃跑几秒
        m.vel.x = Math.cos(m.yaw) * 3.6; m.vel.z = Math.sin(m.yaw) * 3.6;
      } else if ((m.love || 0) > 0 && !m.baby) {
        const partner = mobs.find(o => o !== m && o.type === m.type && !o.baby && (o.love || 0) > 0 && o.pos.distanceTo(m.pos) < 4);
        if (partner && partner.pos.distanceTo(m.pos) < 2 && (m.breedCd || 0) <= 0 && (partner.breedCd || 0) <= 0) {
          const bx = (m.pos.x + partner.pos.x) / 2, bz = (m.pos.z + partner.pos.z) / 2;
          m.love = 0; partner.love = 0; m.breedCd = 60; partner.breedCd = 60;
          makeBaby(spawnMob(m.type, bx, m.pos.y, bz));
          spawnParts(bx, m.pos.y + 1.2, bz, 0xff88bb, 6, 0.5, 1.2);   // 爱心粒子（粉色）
          uiSound.click();
        } else {
          if (m.wanderT <= 0) { m.wanderT = 1 + Math.random() * 2; m.yaw = Math.random() * 6.28; }   // 无对象：随机游荡找对象
          m.vel.x = Math.cos(m.yaw) * 2.2; m.vel.z = Math.sin(m.yaw) * 2.2;
        }
      } else if (lure) {
        m.yaw = Math.atan2(pos.z - m.pos.z, pos.x - m.pos.x);   // 手持小麦：靠近玩家
        if (m.pos.distanceTo(pos) > 2.2) { m.vel.x = Math.cos(m.yaw) * 2.0; m.vel.z = Math.sin(m.yaw) * 2.0; } else { m.vel.x *= 0.8; m.vel.z *= 0.8; }
      } else {
        if (m.wanderT <= 0) { m.wanderT = 2 + Math.random() * 4; m.yaw = Math.random() * 6.28; }
        m.vel.x = Math.cos(m.yaw) * 1.8; m.vel.z = Math.sin(m.yaw) * 1.8;
      }
    }
    // r202 原版化：亡灵（僵尸/小白）白天暴晒着火持续掉血；水/雨/雪/雷暴浇灭；创造模式不触发（沙盒可控）
    if ((m.type === 'zombie' || m.type === 'skeleton') && !creative) {
      const bx = Math.floor(m.pos.x), by = Math.floor(m.pos.y), bz = Math.floor(m.pos.z);
      const wet = get(bx, by, bz) === WATER || get(bx, by + 1, bz) === WATER || weather === 'rain' || weather === 'snow' || weather === 'storm';
      // r203 perf：头顶屋顶扫描按生物缓存（0.4s 复查或换列即重算），避免每亡灵每帧 ~90 次 get()
      let skyOpen = sunNow > 0.25;
      if (skyOpen) {
        if (m.roofT === undefined || m.roofT <= 0 || m.roofX !== bx || m.roofZ !== bz || m.roofY !== by) {
          m.roofX = bx; m.roofZ = bz; m.roofY = by; m.roofT = 0.4; m.roof = false;
          for (let y = by + 2; y < H; y++) if (isSolid(get(bx, y, bz))) { m.roof = true; break; }
        }
        skyOpen = !m.roof;
      }
      if (wet) m.fire = 0;                                  // 原版：水/雨立即浇灭（不是缓熄）
      else if (skyOpen) m.fire = 8;
      else if (m.fire > 0) m.fire = Math.max(0, m.fire - dt);
      if (m.fire > 0) {
        if (Math.random() < dt * 12) spawnParts(m.pos.x, m.pos.y + MOB_SIZE[m.type].h * 0.7, m.pos.z, 0xff8020, 1, 0.3, 1.6);
        m.fireDmg = (m.fireDmg || 0) + dt;
        if (m.fireDmg >= 1) { m.fireDmg -= 1; m.hp -= 1; if (m.hp <= 0) { startMobDeath(m); continue; } }
      }
    }
    if (get(Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z)) === WATER) waterFlowPush(Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z), m.vel, dt, 6);   // r210：原版水流推动生物（弱于玩家）
    m.vel.y = Math.max(m.vel.y - 24 * dt, -30);
    const ms = mSz(m), h = ms.h, w = ms.w;
    const steps = Math.max(1, Math.ceil(Math.hypot(m.vel.x, m.vel.z) * dt / 0.4));
    const px0 = m.pos.x, pz0 = m.pos.z, vx0 = m.vel.x, vz0 = m.vel.z;   // r191：记录步进前位置/速度，检测「撞墙原地卡死」
    for (let i = 0; i < steps; i++) {
      m.pos.x += m.vel.x * dt / steps; collideMob(m, 'x', w, h);
      m.pos.z += m.vel.z * dt / steps; collideMob(m, 'z', w, h);
    }
    const ys = Math.max(1, Math.ceil(Math.abs(m.vel.y) * dt / 0.4));
    for (let i = 0; i < ys; i++) { const prevY = m.pos.y; m.pos.y += m.vel.y * dt / ys; collideMob(m, 'y', w, h, prevY); }
    // r191 bugfix：僵尸/动物撞 1 格高台阶或墙时速度被碰撞归零 → 原地卡死永远追不上（原版生物会跳障）；
    // 着地（本帧 vel.y 归零）且实际位移远小于意图位移（>25%）→ 给一个跳跃冲量越过台阶。
    // 阈值用意图位移的比例而非绝对值：慢速动物每帧意图位移本就只有 ~0.03，绝对阈值会误判平地行走为卡死。
    const dispH = Math.hypot(m.pos.x - px0, m.pos.z - pz0), intentH = Math.hypot(vx0, vz0) * dt;
    if (m.vel.y === 0 && intentH > 0.001 && dispH < intentH * 0.25) {
      const cyg = Math.floor(m.pos.y - 0.05);
      let grounded = false;
      for (let x = Math.floor(m.pos.x - w); x <= Math.floor(m.pos.x + w) && !grounded; x++)
        for (let z = Math.floor(m.pos.z - w); z <= Math.floor(m.pos.z + w); z++)
          if (isSolid(get(x, cyg, z))) { grounded = true; break; }
      if (grounded) m.vel.y = 8.2;
    }
    if (m.pos.y < -4) removeMob(m);
    m.group.position.copy(m.pos);
    const sp = Math.hypot(m.vel.x, m.vel.z);
    if (sp > 0.1) m.group.rotation.y = Math.atan2(m.vel.x, m.vel.z);   // 模型朝向 = 实际移动方向（+z 为脸）
    const legs = m.group.userData.legs || [];
    if (legs.length) {                                                  // 行走时只有腿摆动（僵尸双臂始终水平前伸）
      const sw = sp > 0.15 ? Math.sin(performance.now() / 1000 * 7) * 0.55 : 0.05;
      legs.forEach((l, i) => { l.rotation.x = (i % 2 === 0 ? sw : -sw); });
    }
  }
}
function collideMob(m, axis, w, h, prev) {
  const p = m.pos, v = m.vel;
  const lo = { x: Math.floor(p.x - w), y: Math.floor(p.y), z: Math.floor(p.z - w) };
  const hi = { x: Math.floor(p.x + w), y: Math.floor(p.y + h), z: Math.floor(p.z + w) };
  const overlaps = (cx, cy, cz) => p.x - w < cx + 1 && p.x + w > cx && p.y < cy + 1 && p.y + h > cy && p.z - w < cz + 1 && p.z + w > cz;
  for (let x = lo.x; x <= hi.x; x++) for (let y = lo.y; y <= hi.y; y++) for (let z = lo.z; z <= hi.z; z++) {
    if (!isSolid(get(x, y, z)) || !overlaps(x, y, z)) continue;
    if (axis === 'x') { if (v.x > 0) p.x = Math.min(p.x, x - w); else p.x = Math.max(p.x, x + 1 + w); v.x = 0; }
    else if (axis === 'z') { if (v.z > 0) p.z = Math.min(p.z, z - w); else p.z = Math.max(p.z, z + 1 + w); v.z = 0; }
    else {
      if (v.y > 0) { if (prev === undefined || prev + h <= y + 1 + 1e-6) { p.y = Math.min(p.y, y - h); v.y = 0; } }   // 只有起点时头顶还在方块底之下才算天花板
      else if (prev !== undefined && prev >= y + 1) { p.y = y + 1; v.y = 0; }   // 仅本步从方块顶面之上落入才向上推出
    }
  }
}

function raycastMob(origin, dir, maxDist) {
  let best = null, bestT = Infinity;
  for (const m of mobs) {
  const cx = m.pos.x, cy = m.pos.y + mSz(m).cy, cz = m.pos.z;
    const vx = cx - origin.x, vy = cy - origin.y, vz = cz - origin.z;
    const t = vx * dir.x + vy * dir.y + vz * dir.z;
    if (t < 0 || t > maxDist) continue;
    const px = vx - dir.x * t, py = vy - dir.y * t, pz = vz - dir.z * t;
    if (px * px + py * py + pz * pz < 0.7 * 0.7) { if (t < bestT) { bestT = t; best = m; } }
  }
  return best;
}
function dropMobLoot(m) {                          // r169：生物掉落统一入口（攻击与白天燃烧致死共用）
  spawnXPOrb(m.pos.x, m.pos.y + 0.6, m.pos.z, (m.type === 'zombie' || m.type === 'skeleton' || m.type === 'spider' || m.type === 'creeper') ? 5 : 2);   // r216：击杀经验球（敌对 5/被动 2）
  if (m.type === 'pig') addItem(101, 1 + (Math.random() < 0.5 ? 1 : 0));            // 生猪排 1~2
  else if (m.type === 'cow') { addItem(102, 1 + Math.floor(Math.random() * 3)); addItem(112, 1 + Math.floor(Math.random() * 2)); }   // 生牛肉 1~3 + 皮革 1~2
  else if (m.type === 'sheep') { addItem(103, 1); addItem(30, 1 + Math.floor(Math.random() * 2)); }   // 生羊肉 + 羊毛 1~2
  else if (m.type === 'chicken') { addItem(113, 1); addItem(119, 1); }              // 生鸡肉 + 羽毛
  else if (m.type === 'zombie') addItem(118, 1 + (Math.random() < 0.5 ? 1 : 0));    // 腐肉 1~2
  else if (m.type === 'creeper') addItem(134, Math.floor(Math.random() * 3));       // 火药 0~2
  else if (m.type === 'skeleton') { addItem(133, Math.floor(Math.random() * 3)); addItem(135, Math.floor(Math.random() * 3)); }   // 骨 0~2 + 箭 0~2
  else if (m.type === 'spider') addItem(132, Math.floor(Math.random() * 3));        // 线 0~2
}
function attackMob(m) {
  if (m.hitCd > 0) return false;                                 // 受击后 0.5 秒无敌（原版）
  const held = hotbar[slot];                                     // 手持剑按伤害值攻击；徒手 = 原版 1 点伤害
  const baseDmg = held && ITEMS[held.id] && ITEMS[held.id].tool && ITEMS[held.id].tool.kind === 'sword' ? ITEMS[held.id].tool.damage : 1;
  const crit = !onGround && !inWater && !fly && vel.y < -0.1;    // r233 原版暴击：下落中（不在地面/不游泳/不飞行）攻击 → 1.5× 伤害
  const dmg = crit ? Math.floor(baseDmg * 1.5) : baseDmg;
  m.hp -= dmg;
  if (crit) { spawnParts(m.pos.x, m.pos.y + 0.9, m.pos.z, 0xff5030, 8, 0.5, 1.3); blip(620, 0.07, 'square', 0.05, 320); }   // r233 暴击红橙粒子 + 高频音
  m.hitCd = 0.5; m.flashT = 0.5; mobTint(m, true);               // 身体闪红约 0.5 秒
  if (m.type === 'spider') m.aggro = 10;                          // r202 原版：蜘蛛白天中立，被打才激怒
  if (!creative) exhaustion = Math.min(8, exhaustion + 0.1);           // 攻击命中加 0.1（创造模式不消耗；上限 8 不积压）
  if (!creative) {                                                        // 工具耐久：命中 -1（损坏则清空槽位）
    const hs = hotbar[slot];
    if (hs && maxDur(hs.id) && wearTool(hs, 1)) { hotbar[slot] = null; updateHotbarDOM(); refreshInvUI(); }
  }
  const dx = m.pos.x - pos.x, dz = m.pos.z - pos.z;
  const l = Math.hypot(dx, dz) || 1;
  m.vel.x = dx / l * 13; m.vel.z = dz / l * 13; m.kbT = 0.55;      // r176：击退冲量 9→13、窗口 0.45→0.55s（位移更明显；窗口内 AI 不接管速度）
  m.vel.y = Math.max(m.vel.y, 5.4);                             // r176：上抛 4.6→5.4
  if (m.type !== 'zombie') { m.yaw = Math.atan2(dz, dx); m.fleeT = 2.5; }   // 被动动物受击加速逃跑
  if (m.type === 'zombie') uiSound.mob();
  else blip(420, 0.1, 'triangle', 0.05, 260);
  if (m.hp <= 0) {
    totalKills++;   // 统计：累计击杀数
    if (m.type === 'zombie') zombieKills++;   // 成就「长夜猎手」计数
    mobTint(m, false);
    startMobDeath(m);   // r195：死亡沉没动画（原瞬时 removeMob）
    dropMobLoot(m);
    return true;
  }
  return true;
}
// 剪刀剪羊毛（原版式）：手持剪刀右键 4.5 格内的羊 → 掉 1~3 个羊毛进背包，剪刀 -1 耐久
function tryShearMob() {
  const held = hotbar[slot];
  if (!held || !ITEMS[held.id] || !ITEMS[held.id].tool || ITEMS[held.id].tool.kind !== 'shears') return false;
  const mob = raycastMob(camera.position, rayDir(), 4.5);
  if (!mob || mob.type !== 'sheep' || !mob.group || mob.pos.distanceTo(camera.position) > 4.5) return false;
  const n = 1 + Math.floor(Math.random() * 3);
  addItem(30, n);
  shearedCount++;   // 统计：累计剪毛次数（成就「羊毛商人」）
  mob.sheared = true; mob.woolT = 90 + Math.random() * 150;   // r217：剪毛态 + regrow 计时（原版吃草 regrow；躯干缩比视觉）
  if (mob.torso) mob.torso.scale.set(0.8, 0.78, 0.82);
  if (!creative && wearTool(held, 1)) { hotbar[slot] = null; updateHotbarDOM(); refreshInvUI(); }
  uiSound.click(); blip(520, 0.09, 'triangle', 0.045, 320);
  return true;
}
// r215 繁殖：手持小麦右键被动动物 → 求爱模式（爱心粒子）；右键幼体 → 成长加速 10%；消耗 1 小麦
function tryBreedMob() {
  const held = hotbar[slot];
  if (!held || held.id !== 130) return false;
  const mob = raycastMob(camera.position, rayDir(), 4.5);
  if (!mob || mob.pos.distanceTo(camera.position) > 4.5) return false;
  if (mob.baby) mob.growT = Math.max(0, (mob.growT || 0) - 60);
  else { if ((mob.breedCd || 0) > 0 || (mob.love || 0) > 0) return false; mob.love = 12; }
  spawnParts(mob.pos.x, mob.pos.y + 1.1, mob.pos.z, 0xff88bb, 4, 0.4, 1.1);
  held.count--; if (held.count <= 0) hotbar[slot] = null;
  updateHotbarDOM(); refreshInvUI(); uiSound.click();
  return true;
}

// ---------- 射线 ----------
function raycastVoxel(origin, dir, maxDist) {
  let x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);
  const stepX = dir.x > 0 ? 1 : -1, stepY = dir.y > 0 ? 1 : -1, stepZ = dir.z > 0 ? 1 : -1;
  const tDeltaX = Math.abs(1 / dir.x), tDeltaY = Math.abs(1 / dir.y), tDeltaZ = Math.abs(1 / dir.z);
  let tMaxX = dir.x !== 0 ? ((stepX > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX) : Infinity;
  let tMaxY = dir.y !== 0 ? ((stepY > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY) : Infinity;
  let tMaxZ = dir.z !== 0 ? ((stepZ > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ) : Infinity;
  let t = 0, axis = null;
  while (t <= maxDist) {
    const id = get(x, y, z);
    // 命中实体格；水与空气一样「射线穿过」——原版行为：水不可被瞄准，
    //  underwater 里也能挖湖底/在水体后方的实体方块面上放置（放置目标格若是水则替换）。
    // 起始格 axis===null 时继续前进（相机嵌在方块/水里时不该把自家格当目标）
    if (id !== AIR && id !== WATER && axis !== null) return { x, y, z, id, axis };
    if (tMaxX < tMaxY && tMaxX < tMaxZ) { x += stepX; t = tMaxX; axis = [stepX, 0, 0]; tMaxX += tDeltaX; }
    else if (tMaxY < tMaxZ) { y += stepY; t = tMaxY; axis = [0, stepY, 0]; tMaxY += tDeltaY; }
    else { z += stepZ; t = tMaxZ; axis = [0, 0, stepZ]; tMaxZ += tDeltaZ; }
  }
  return null;
}
const rayDir = () => _rayV.set(0, 0, -1).applyEuler(camera.rotation);   // r212 perf：临时对象复用，准星每帧 ray() 零分配
const ray = () => raycastVoxel(camera.position, rayDir(), 6);

const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)), new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55 }));
scene.add(outline);
function highlightTarget() {
  const hit = ray();
  if (!hit) { outline.visible = false; return }
  outline.visible = true;
  outline.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
}

// ---------- 背包（原版式：27 格主背包 + 快捷栏 + 2x2 合成 + 光标） ----------
const hotbar = new Array(9).fill(null);   // 初始背包为空：创造模式从创造物品栏取，生存模式自己挖
const mainInv = new Array(27).fill(null);
const craft = new Array(4).fill(null);
let cursor = null, slot = 0;
let cursorPX = -1, cursorPY = -1;               // 最近一次鼠标位置：拿起物品时光标图标立刻出现在手边（旧版只在界面里移动过鼠标才有位置，刚拿起时图标出现在页面角落，看起来像「拿不到物品」）
const STACK = 64;
const NON_STACK = new Set([136, 137, 138]);   // r170：空/水/岩浆桶不可堆叠（原版行为）
const stackOf = (id) => NON_STACK.has(id) ? 1 : STACK;
// 可放置方块清单（按原始 id，不做索引压缩——旧写法会把基岩之后的 id 整体错位一格）
const PLACEABLE = BLOCKS.map((b, i) => (b && b.name !== '基岩' ? i : null)).filter(i => i !== null);

function itemName(id) { return BLOCKS[id] ? BLOCKS[id].name : (ITEMS[id] ? ITEMS[id].name : ''); }
function itemTile(id) { return BLOCKS[id] ? (BLOCKS[id].icon ?? BLOCKS[id].tile ?? BLOCKS[id].top) : ITEMS[id] ? ITEMS[id].tile : 0; }

function fitsItem(id, count) {   // r169 bugfix：整组能否全部入包（不修改状态）——拾取用，防止部分入包导致实体残留+掉剩余复制
  let room = 0;
  const cap = stackOf(id);
  for (const s of hotbar) { if (!s) room += cap; else if (s.id === id) room += cap - s.count; if (room >= count) return true; }
  for (const s of mainInv) { if (!s) room += cap; else if (s.id === id) room += cap - s.count; if (room >= count) return true; }
  return room >= count;
}
function addItem(id, count) {
  // 原版语义：先补满同类格，再按一组一组（STACK）占用空格；装不下的剩余掉在地上（创造模式直接丢弃）
  let left = count;
  const cap = stackOf(id);
  for (const s of hotbar) { if (!s || s.id !== id || s.count >= cap) continue; const add = Math.min(cap - s.count, left); s.count += add; left -= add; if (!left) { refreshInvUI(); return true; } }
  for (const s of mainInv) { if (!s || s.id !== id || s.count >= cap) continue; const add = Math.min(cap - s.count, left); s.count += add; left -= add; if (!left) { refreshInvUI(); return true; } }
  for (const arr of [hotbar, mainInv]) {
    while (left > 0) { const i = arr.findIndex(s => !s); if (i < 0) break; const add = Math.min(cap, left); arr[i] = { id, count: add }; left -= add; }
    if (!left) { refreshInvUI(); return true; }
  }
  if (left > 0 && !creative) spawnItem(id, left, pos.x, pos.y + 0.6, pos.z, (Math.random() - 0.5) * 0.6, 0.6, (Math.random() - 0.5) * 0.6);
  refreshInvUI();   // 部分进背包也要刷新（剩余已掉在地上）
  return false;
}
// 任何物品进出背包都立刻刷新界面（原版：击杀/破坏/拾取后不需要切槽位才看到）
function refreshInvUI() {
  updateHotbarDOM();
  renderCursor();
  if (invOpenFlag) renderInv();
  if (wbOpenFlag) renderWorkbenchUI();
  if (chestOpen) renderChestUI();
  if (furnaceOpen) renderFurnaceUI();
}
// 退出界面时把合成格里的剩余材料自动回背包（装不下掉在地上）：背包 2×2 与工作台 3×3 都回收
function returnGridContents(grid) {
  let changed = false;
  for (let i = 0; i < grid.length; i++) {
    const s = grid[i];
    if (!s) continue;
    addItem(s.id, s.count);
    grid[i] = null;
    changed = true;
  }
  if (changed) refreshInvUI();
}
function takeFromSlot(arr, i, n) {
  const s = arr[i]; if (!s || s.count < n) return false;
  s.count -= n; if (s.count <= 0) arr[i] = null;
  return true;
}

// 合成表（2×2 背包合成台，按格子摆放匹配；格序 TL,TR,BL,BR）
// 每次合成只消耗图案所需的量，剩余材料留在格内，可连续合成（5 个原木：点一次出 4 木板、消耗 1 个）
// ---------- 配方（图案：裁剪空白行/列后精确匹配；支持 2×2 背包与 3×3 工作台） ----------
const LOG_IDS = [7, 21, 23];
// 配方图案用嵌套行数组（消除扁平数组维度歧义：长度 2 既可能是 1×2 也可能是 2×1）
const RECIPES = [
  { p: [[7]], out: { id: 6, count: 4 } }, { p: [[21]], out: { id: 6, count: 4 } }, { p: [[23]], out: { id: 6, count: 4 } },   // 1 原木 → 木板×4
  { p: [[6, 6], [6, 6]], out: { id: 31, count: 1 } },                                                            // 工作台：4 木板 2×2（原版，背包即可合成第一张工作台）
  { p: [[6], [6]], out: { id: 104, count: 4 } },                                                                 // 木板竖列×2 → 木棍×4
  { p: [[6, 6, 6]], out: { id: 27, count: 6 } },                                                                 // 木板横排×3 → 半砖×6（原版，需工作台 3 格宽）
  { p: [[6], [6, 6]], out: { id: 28, count: 4 } },                                                               // 楼梯：3 木板 L 形 → 4（简化图案，工作台或背包均可）
  { p: [[6, 6, 6], [6, 6, null], [6, 6, null]], out: { id: 28, count: 4 } },                                     // 楼梯：6 木板阶梯形（原版摆法，需工作台）
  { p: [[6, 6], [104, 104], [6, 6]], out: { id: 29, count: 3 } },                                                // 栅栏：4 木板 + 2 木棍（原版，需工作台）
  { p: [[6], [7]], out: { id: 29, count: 3 } },                                                                  // 栅栏简化：木板 + 原木竖列
  { p: [[3, 3], [3, 3]], out: { id: 13, count: 4 } }, { p: [[4, 4], [4, 4]], out: { id: 3, count: 4 } }, { p: [[5, 5], [5, 5]], out: { id: 18, count: 4 } },   // 石头→石砖、圆石→石头、沙→砂岩
  { p: [[19], [104]], out: { id: 25, count: 4 } },                                                               // 火把：煤上 + 木棍下（原版）→ 4
  { p: [[19], [6]], out: { id: 25, count: 4 } },                                                                 // 火把简化：煤 + 木板
  // 3×3 工作台配方
  { p: [[6, 6, 6], [6, null, 6], [6, 6, 6]], out: { id: 31, count: 1 } },      // 工作台：8 木板围圈（等价图案）
  { p: [[4, 4, 4], [4, null, 4], [4, 4, 4]], out: { id: 32, count: 1 } },      // 熔炉：8 圆石围一圈
  { p: [[0, 7, 0], [7, 32, 7], [0, 7, 0]], out: { id: 70, count: 1 } },      // r218 烟熏炉：四原木围中心熔炉（原版 wikitext B1/A2/C2/B3）
  { p: [[108, 108, 108], [108, 32, 108], [72, 72, 72]], out: { id: 71, count: 1 } },   // r218 高炉：5 铁锭+熔炉+3 平滑石头（原版 wikitext）
  { p: [[109, 109, 109], [109, 109, 109], [109, 109, 109]], out: { id: 86, count: 1 } },   // r226 金块：9 金锭 3×3（原版）
  { p: [[108, 108, 108], [108, 108, 108], [108, 108, 108]], out: { id: 87, count: 1 } },   // r226 铁块：9 铁锭 3×3（原版）
  { p: [[110, 110, 110], [110, 110, 110], [110, 110, 110]], out: { id: 88, count: 1 } },   // r226 钻石块：9 钻石 3×3（原版）
  { p: [[105, 105, 105], [105, 105, 105], [105, 105, 105]], out: { id: 89, count: 1 } },   // r226 煤块：9 煤炭 3×3（原版）
  { p: [[SLAB_ID, 0, SLAB_ID], [SLAB_ID, 0, SLAB_ID], [SLAB_ID, SLAB_ID, SLAB_ID]], out: { id: 73, count: 1 } },   // r219 堆肥桶：7 半砖 U 形（原版 wikitext 配方）
  { p: [[6, 6, 6], [6, null, 6], [6, 6, null]], out: { id: 33, count: 1 } },   // 箱子：8 木板围一圈（缺角图案）
  { p: [[6, 6], [6, 6], [6, 6]], out: { id: 26, count: 2 } },                  // 门：6 木板 2×3 → 2 扇（原版）
  { p: [[30, 30, 30], [6, 6, 6]], out: { id: 37, count: 1 } },                 // 床：上排 3 羊毛 + 下排 3 木板 → 1 张床（原版，需工作台）
  { p: [[133]], out: { id: 143, count: 3 } },                                  // 骨粉：1 骨头 → 3 骨粉（原版）
  { p: [[134, 5, 134], [5, 134, 5], [134, 5, 134]], out: { id: 69, count: 1 } }, // TNT：四边中=沙×4、四角+中心=火药×5（原版 3×3）
  { p: [[104, 0, 104], [104, 0, 104], [104, 104, 104]], out: { id: 68, count: 3 } },   // 梯子（r188）：7 木棍 → 3 梯（原版配方，需工作台）
  // 新内容配方：剪刀（原版对角摆法 + 横排简化）、打火石、金苹果（工作台）、雪块→雪层
  { p: [[null, 108], [108, null]], out: { id: 126, count: 1 } },               // 剪刀：2 铁锭对角（原版）
  { p: [[108, 108]], out: { id: 126, count: 1 } },                             // 剪刀简化：2 铁锭横排
  { p: [[108, 123]], out: { id: 125, count: 1 } },                             // 打火石：铁锭 + 燧石
  { p: [[109, 109, 109], [109, 100, 109], [109, 109, 109]], out: { id: 124, count: 1 } },   // 金苹果：8 金锭围苹果（原版，需工作台）
  { p: [[15]], out: { id: 43, count: 4 } },                                    // 雪块 → 雪层×4
  { p: [[130, 130, 130]], out: { id: 131, count: 1 } },                        // 面包：3 小麦横排（r169，需工作台）
  { p: [[51], [51], [51]], out: { id: 145, count: 1 } },                        // 糖：3 甘蔗竖排（r238，原版配方，需工作台）
  { p: [[null, null, 132], [null, 132, 104], [104, null, null]], out: { id: 234, count: 1 } },   // 钓鱼竿：3 线 + 2 木棍（原版对角，r169）
  { p: [[108, null, 108], [null, 108, null]], out: { id: 136, count: 1 } },    // 桶：3 铁锭 V 形（原版，r169）
];
// 熔炉烧炼配方（只用于配方查询展示，不参与合成匹配）
const SMELT_RECIPES = Object.keys(SMELT).map(k => ({ smelt: true, p: [[Number(k)]], out: { id: SMELT[k], count: 1 } }));
// 工具/装备图案生成器：mat 材质 id（皮革 112 / 铁锭 108 / 钻石 110）
const TOOL_MAT = [108, 110];    // 工具材质按档位：木用木板? 原版木镐用木板——tier1 用木板 6
function toolRecipes() {
  const matByTier = [6, 4, 108, 110];   // 木=木板、石=圆石、铁=铁锭、钻=钻石
  const stick = 104;
  const out = [];
  for (const m of matByTier) {
    out.push({ p: [[m, m, m], [null, stick, null], [null, stick, null]], out: { id: 200 + matByTier.indexOf(m), count: 1 } });   // 镐
    out.push({ p: [[m, m, null], [m, stick, null], [null, stick, null]], out: { id: 210 + matByTier.indexOf(m), count: 1 } });   // 斧
    out.push({ p: [[null, m, null], [null, stick, null], [null, stick, null]], out: { id: 220 + matByTier.indexOf(m), count: 1 } }); // 锹
    out.push({ p: [[null, m, null], [null, m, null], [null, stick, null]], out: { id: 230 + matByTier.indexOf(m), count: 1 } });  // 剑
    out.push({ p: [[m, m, null], [null, stick, null], [null, stick, null]], out: { id: 214 + matByTier.indexOf(m), count: 1 } });   // 锄（r169）
  }
  const armorMats = [112, 108, 110];    // 皮革 / 铁 / 钻
  for (const m of armorMats) {
    out.push({ p: [[m, m, m], [m, null, m], [null, null, null]], out: { id: 240 + armorMats.indexOf(m), count: 1 } });            // 头盔 5
    out.push({ p: [[m, null, m], [m, m, m], [m, m, m]], out: { id: 250 + armorMats.indexOf(m), count: 1 } });                    // 胸甲 8
    out.push({ p: [[m, m, m], [m, null, m], [m, null, m]], out: { id: 260 + armorMats.indexOf(m), count: 1 } });                 // 护腿 7
    out.push({ p: [[null, null, null], [m, null, m], [m, null, m]], out: { id: 270 + armorMats.indexOf(m), count: 1 } });        // 靴子 4
  }
  return out;
}
RECIPES.push(...toolRecipes());
function trimMatrix(mat) {                               // 矩阵（行数组）裁剪到内容包围盒；图案用嵌套行数组，消除扁平数组维度歧义
  const idOf = v => v ? (typeof v === 'number' ? v : v.id) : null;   // 配方图案存方块 id 数字，背包/工作台格存 {id,count}
  let minR = Infinity, maxR = -1, minC = Infinity, maxC = -1;
  mat.forEach((row, r) => row.forEach((v, c) => {
    if (idOf(v) !== null) { minR = Math.min(minR, r); maxR = Math.max(maxR, r); minC = Math.min(minC, c); maxC = Math.max(maxC, c); }
  }));
  if (maxR < 0) return null;
  const rows = maxR - minR + 1, cols = maxC - minC + 1;
  const p = [];
  const cells = [];
  for (let r = 0; r < rows; r++) {
    const line = [];
    for (let c = 0; c < cols; c++) {
      const id = idOf(mat[minR + r][minC + c] ?? null);
      line.push(id);
      if (id !== null) cells.push({ id, r: minR + r, c: minC + c });   // r/c 为网格内绝对坐标，供消耗定位
    }
    p.push(line);
  }
  return { p, cells, rows, cols };
}
function matrixOf(grid, n) {                             // 扁平槽位数组 → n×n 矩阵
  const m = [];
  for (let r = 0; r < n; r++) m.push(grid.slice(r * n, r * n + n));
  return m;
}
function gridDim(grid) { return grid.length === 9 ? 3 : 2; }
function matchRecipe(grid, n) {
  const t = trimMatrix(matrixOf(grid, n));
  if (!t) return null;
  for (const r of RECIPES) {
    const rp = trimMatrix(r.p);
    if (!rp || rp.rows !== t.rows || rp.cols !== t.cols) continue;
    let ok = true;
    for (let i = 0; i < t.rows; i++) for (let j = 0; j < t.cols; j++) if (t.p[i][j] !== rp.p[i][j]) { ok = false; break; }
    if (ok) return { id: r.out.id, count: r.out.count, cells: t.cells };
  }
  return null;
}
function recipe() { return matchRecipe(craft, 2); }        // 背包 2×2
function wbRecipe() { return matchRecipe(wbGrid, 3); }     // 工作台 3×3
function doCraft(recipeResult, grid) {
  if (recipeResult.id === 31) craftedBench = true;   // 成就「工艺之道」：合成过工作台即算（放下也算）
  const n = gridDim(grid);
  for (const c of recipeResult.cells) {
    const i = c.r * n + c.c;
    if (grid[i]) { grid[i].count -= 1; if (grid[i].count <= 0) grid[i] = null; }
  }
  return { id: recipeResult.id, count: recipeResult.count };
}
function gridDim(grid) { return grid.length === 9 ? 3 : 2; }
// 修复合并（原版式）：恰好 2 件同名工具、各只有 1 个、且至少一件受损 → 合成 1 件（耐久相加 +5%，上限为满）
function tryRepairCraft(grid) {
  const stacks = grid.filter(Boolean);
  if (stacks.length !== 2 || stacks[0].id !== stacks[1].id) return false;
  if (stacks[0].count !== 1 || stacks[1].count !== 1) return false;   // 工具不可堆叠，count>1 不修
  const id = stacks[0].id; const mx = maxDur(id); if (!mx) return false;
  const d0 = stacks[0].dur === undefined ? mx : stacks[0].dur;
  const d1 = stacks[1].dur === undefined ? mx : stacks[1].dur;
  if (d0 >= mx && d1 >= mx) return false;                              // 都满耐久：无需修复
  for (let i = 0; i < grid.length; i++) grid[i] = null;
  const merged = { id, count: 1, dur: Math.min(mx, d0 + d1 + Math.floor(mx * 0.05)) };
  if (cursor) addItem(id, 1); else cursor = merged;
  renderCursor(); refreshInvUI(); uiSound.pick();
  return true;
}
function takeCraft() {
  const grid = wbOpenFlag ? wbGrid : craft;
  if (tryRepairCraft(grid)) return;   // 修复合并优先于配方匹配（两把受损工具不会被配方误吞）
  const r = wbOpenFlag ? wbRecipe() : recipe();
  if (!r) return;
  let made = doCraft(r, grid);
  if (cursor && cursor.id === made.id) {          // 光标同类：只能加到一组上限，超出的部分进背包（原版）
    const add = Math.min(STACK - cursor.count, made.count);
    cursor.count += add;
    if (made.count > add) addItem(made.id, made.count - add);
  } else if (!cursor) cursor = made;
  else addItem(made.id, made.count);
  renderCursor(); refreshInvUI();
}
function clickSlotArr(arr, i) {
  const s = arr[i];
  if (!cursor) { if (s) { cursor = s; arr[i] = null; } }
  else if (!s) { arr[i] = cursor; cursor = null; }
  else if (s.id === cursor.id) { const room = stackOf(s.id) - s.count; const put = Math.min(room, cursor.count); s.count += put; cursor.count -= put; if (cursor.count === 0) cursor = null; }
  else { arr[i] = cursor; cursor = s; }
  refreshInvUI();
}

// ---------- 原版式背包鼠标逻辑 ----------
const slotArray = kind => kind === 'craft' ? craft
  : kind === 'wb' ? wbGrid
  : kind === 'chest' ? (chestArr() || [])
  : kind === 'fin' ? [furn() ? furn().in : null]
  : kind === 'fuel' ? [furn() ? furn().fuel : null]
  : kind === 'fout' ? [furn() ? furn().out : null]
  : kind === 'armor' ? armor
  : (kind === 'hotbar' || kind === 'hot') ? hotbar : mainInv;
function furnaceSlot(field) { return furn() ? furn()[field] : null; }
function setFurnaceSlot(field, st) { if (furn()) furn()[field] = st; renderFurnaceUI(); }
function leftClickSlot(kind, i) {          // 左键：整组拿起 / 放下 / 同类合并 / 交换
  if (kind === 'out') return takeCraft();
  if (kind === 'fin' || kind === 'fuel') {
    const cur = furnaceSlot(kind === 'fin' ? 'in' : 'fuel');
    if (!cursor) { if (cur) { cursor = cur; setFurnaceSlot(kind === 'fin' ? 'in' : 'fuel', null); } }
    else if (!cur) { setFurnaceSlot(kind === 'fin' ? 'in' : 'fuel', cursor); cursor = null; }
    else if (cur.id === cursor.id) { const room = stackOf(cur.id) - cur.count; const put = Math.min(room, cursor.count); cur.count += put; cursor.count -= put; if (cursor.count === 0) cursor = null; setFurnaceSlot(kind === 'fin' ? 'in' : 'fuel', cur); }
    else { setFurnaceSlot(kind === 'fin' ? 'in' : 'fuel', cursor); cursor = cur; }
    refreshInvUI();
    return;
  }
  if (kind === 'fout') {                   // 输出格：只能取走（烧炼产物）
    const cur = furnaceSlot('out');
    if (cur) {
      if (!cursor) { cursor = cur; setFurnaceSlot('out', null); }
      else if (cursor.id === cur.id) { const room = stackOf(cursor.id) - cursor.count; const put = Math.min(room, cur.count); cursor.count += put; cur.count -= put; if (cur.count) setFurnaceSlot('out', cur); else setFurnaceSlot('out', null); }   // r169 bugfix：合并按上限封顶，余量留产物槽
      else { addItem(cur.id, cur.count); setFurnaceSlot('out', null); }
      renderCursor(); refreshInvUI();
    }
    return;
  }
  if (kind === 'armor') {                  // 穿戴槽：装备专用（同类才能放入，一槽只放一件；原版不允许把别的物品塞进穿戴槽）
    const cur = armor[i];
    const matches = cursor && ITEMS[cursor.id] && ITEMS[cursor.id].armor && ITEMS[cursor.id].armor.slot === ARMOR_SLOTS[i];
    if (!cursor) { if (cur) { armor[i] = null; cursor = cur; } }
    else if (matches) {
      armor[i] = { id: cursor.id, count: 1 };          // 一次只穿一件，剩余留在光标
      if (cur) cursor = cur;                            // 槽里已有装备 → 交换
      else { cursor.count--; if (cursor.count <= 0) cursor = null; }
    }
    renderCursor(); renderInv(); renderBars();   // 穿/脱装备立刻刷新护甲条（原版：护甲值随穿戴变化）
    if (wbOpenFlag) renderWorkbenchUI();
    return;
  }
  clickSlotArr(slotArray(kind), i);
}
function rightClickSlot(kind, i) {         // 右键：拿起一半 / 空槽放一个 / 同类 +1
  if (kind === 'out') {                    // 右键合成一次（原版：逐次合成），剩余材料保留
    const r = wbOpenFlag ? wbRecipe() : recipe(); if (!r) return;
    if (!cursor) cursor = { id: r.id, count: 1 };
    else if (cursor.id === r.id && cursor.count < stackOf(r.id)) cursor.count++;
    else return;
    const grid = wbOpenFlag ? wbGrid : craft;    // 工作台用 3×3 格（旧版只扣背包 2×2 → 工作台合成不消耗材料）
    const n = gridDim(grid);
    for (const c of r.cells) { const g = grid[c.r * n + c.c]; if (g) { g.count--; if (g.count <= 0) grid[c.r * n + c.c] = null; } }
    refreshInvUI(); return;
  }
  if (kind === 'armor') {                  // 穿戴槽右键：只放对应部位的一件，或脱下一件；别的物品塞不进去
    const cur = armor[i];
    const matches = cursor && ITEMS[cursor.id] && ITEMS[cursor.id].armor && ITEMS[cursor.id].armor.slot === ARMOR_SLOTS[i];
    if (matches && !cur) { armor[i] = { id: cursor.id, count: 1 }; cursor.count--; if (cursor.count <= 0) cursor = null; }
    else if (!cursor && cur) { cursor = cur; armor[i] = null; }
    renderCursor(); renderInv(); renderBars();
    return;
  }
  if (kind === 'fin' || kind === 'fuel' || kind === 'fout') {   // 熔炉三格右键：必须走 furnaceSlot/setFurnaceSlot，
    // 通用分支用的 slotArray('fin'|'fuel'|'fout') 返回临时数组，写回不持久 → 右键取半会「消失」
    const field = kind === 'fin' ? 'in' : kind === 'fuel' ? 'fuel' : 'out';
    const cur = furnaceSlot(field);
    if (cursor) {
      if (kind === 'fout') return;                       // 产物格只能取走
      if (!cur) { setFurnaceSlot(field, { id: cursor.id, count: 1 }); cursor.count--; if (!cursor.count) cursor = null; }
      else if (cur.id === cursor.id && cur.count < stackOf(cur.id)) { cur.count++; cursor.count--; if (!cursor.count) cursor = null; setFurnaceSlot(field, cur); }
    } else if (cur) {
      const take = Math.ceil(cur.count / 2);
      cursor = { id: cur.id, count: take }; cur.count -= take;
      setFurnaceSlot(field, cur.count ? cur : null);
    }
    renderCursor(); refreshInvUI(); return;
  }
  const arr = slotArray(kind);
  const s = arr[i];
  if (cursor) {
    if (!s) { arr[i] = { id: cursor.id, count: 1 }; cursor.count--; if (!cursor.count) cursor = null; }
    else if (s.id === cursor.id && s.count < stackOf(s.id)) { s.count++; cursor.count--; if (!cursor.count) cursor = null; }
  } else if (s) {
    const take = Math.ceil(s.count / 2);
    cursor = { id: s.id, count: take }; s.count -= take; if (!s.count) arr[i] = null;
  }
  refreshInvUI();
}
function shiftClickSlot(kind, i) {         // Shift 点击：快捷栏↔主背包快速搬移；箱子按原版先进主背包，主背包满了进快捷栏
  // 容器格（熔炉原料/燃料/产物、工作台 3×3）：Shift 点击把整堆搬回背包；空格 + 有光标 → 整堆放入（按容器规则）
  if (kind === 'fin' || kind === 'fuel' || kind === 'fout') {
    const f = furn(); if (!f) return;
    const field = kind === 'fin' ? 'in' : kind === 'fuel' ? 'fuel' : 'out';
    if (f[field]) {
      addItem(f[field].id, f[field].count);   // r169 bugfix：addItem 已接管整堆（入包+掉剩余），无论是否全入包都要清源槽，否则满包时源槽残留+地面掉一份=复制
      setFurnaceSlot(field, null); uiSound.pick();
      return;
    }
    if (cursor && (kind === 'fout' ? false : kind === 'fin' ? (SMELT[cursor.id] && furnaceAccepts(furnacePos, cursor.id)) : FUEL[cursor.id])) {   // r218：变体输入白名单
      setFurnaceSlot(field, cursor); cursor = null; renderCursor(); uiSound.pick();
    }
    return;
  }
  if (kind === 'wb' || kind === 'craft') {
    const arr = slotArray(kind);
    if (arr[i]) { addItem(arr[i].id, arr[i].count); arr[i] = null; renderInv(); if (wbOpenFlag) renderWorkbenchUI(); uiSound.pick(); return; }   // r169 bugfix：同熔炉，addItem 接管后必清源槽防复制
    if (cursor) { arr[i] = cursor; cursor = null; renderCursor(); renderInv(); if (wbOpenFlag) renderWorkbenchUI(); uiSound.pick(); }
    return;
  }
  // 打开熔炉时 Shift 点背包物品：可烧的进原料格、可燃的进燃料格（原版）
  if (furnaceOpen && (kind === 'main' || kind === 'hotbar' || kind === 'hot')) {
    const src = slotArray(kind); const s = src[i]; if (!s) return;
    const f = furn(); if (!f) return;
    const field = SMELT[s.id] ? 'in' : (FUEL[s.id] ? 'fuel' : null);
    if (!field) return;
    if (f[field] && f[field].id !== s.id) return;
    const room = f[field] ? STACK - f[field].count : STACK;
    const put = Math.min(room, s.count); if (put <= 0) return;
    f[field] = { id: s.id, count: (f[field] ? f[field].count : 0) + put };
    s.count -= put; if (s.count <= 0) src[i] = null;
    renderFurnaceUI(); renderInv(); updateHotbarDOM(); uiSound.pick();
    return;
  }
  // 打开工作台时 Shift 点背包物品：放进第一个空的合成格（原版没有这条，但用户要求「Shift 加左键把物品加到相应格子」）
  if (wbOpenFlag && (kind === 'main' || kind === 'hotbar' || kind === 'hot')) {
    const src = slotArray(kind); const s = src[i]; if (!s) return;
    const j = wbGrid.findIndex(x => !x);
    if (j < 0) return;
    const give = Math.min(s.count, STACK);
    wbGrid[j] = { id: s.id, count: give }; s.count -= give; if (s.count <= 0) src[i] = null;
    renderWorkbenchUI(); renderInv(); updateHotbarDOM(); uiSound.pick();
    return;
  }
  // 原版：Shift 点背包/快捷栏里的装备 → 直接穿进对应的空穿戴槽（装备只穿一件）
  if (kind === 'armor') {
    const cur = armor[i];
    if (!cur) return;
    addItem(cur.id, 1);   // r169 bugfix：addItem 接管后必清穿戴槽，否则满包时槽残留+地面掉一件=复制
    armor[i] = null; renderInv(); updateHotbarDOM(); renderBars(); uiSound.pick();
    return;
  }
  if ((kind === 'main' || kind === 'hotbar' || kind === 'hot')) {
    const srcA = slotArray(kind); const s0 = srcA[i];
    if (s0 && ITEMS[s0.id] && ITEMS[s0.id].armor) {
      const idx = ARMOR_SLOTS.indexOf(ITEMS[s0.id].armor.slot);
      if (idx >= 0 && !armor[idx]) {
        armor[idx] = { id: s0.id, count: 1 };
        s0.count--; if (s0.count <= 0) srcA[i] = null;
        renderInv(); updateHotbarDOM(); renderBars(); uiSound.pick();
        return;
      }
    }
  }
  const src = slotArray(kind);
  let s = src[i]; if (!s) return;
  const dsts = kind === 'hotbar' ? [mainInv] : kind === 'chest' ? [mainInv, hotbar] : [hotbar];
  for (const dst of dsts) {
    for (let j = 0; j < dst.length && s.count > 0; j++) {
      if (dst[j] && dst[j].id === s.id) { const put = Math.min(stackOf(s.id) - dst[j].count, s.count); dst[j].count += put; s.count -= put; if (!dst[j].count) dst[j] = null; }
    }
    for (let j = 0; j < dst.length && s.count > 0; j++) {
      if (!dst[j]) { const give = Math.min(s.count, STACK); dst[j] = { id: s.id, count: give }; s.count -= give; }
    }
  }
  src[i] = s.count > 0 ? s : null;
  renderInv(); updateHotbarDOM();
  if (chestOpen) renderChestUI();
}
let dragSlots = null;                      // 拖拽分配（原版：按住拖过多个槽，经过即分配）
let dragTotal = 0;                         // 本次拖拽开始时的总量（按经过格子数均分）
let dragId = -1;                           // 本次拖拽的物品 id（光标被分完后仍能继续按格子数重排）
let dragBase = null;                       // 每格原有数量（重排时不叠加多次 per）
let dragPickRef = null;                    // 按下时所在的格：拖到第 2 格才拿起（单击仍走 click 的拿放语义）
let dragJustPicked = false;                // 拖动中已拿起 → 随后的 click 不再把它放回去
function dragTarget(kind, i) {
  if (kind === 'fin' || kind === 'fuel') {
    const field = kind === 'fin' ? 'in' : 'fuel';
    return { get: () => furn() ? furn()[field] : null, set: st => { if (furn()) setFurnaceSlot(field, st); } };
  }
  if (kind === 'armor') return { get: () => armor[i], set: st => { armor[i] = st; } };
  const arr = slotArray(kind);
  return { get: () => arr[i], set: st => { arr[i] = st; } };
}
function dragStart(kind, i) {
  if (kind === 'out') return;   // r169 bugfix：产物格不在 dragStart 合成；交给 mouseup→leftClickSlot('out') 单次合成（原此处 takeCraft 后 mouseup 又 activate 再合成一次，双倍耗料）
  dragSlots = [kind + ':' + i];
  dragId = cursor ? cursor.id : (kind !== 'fout' && slotArray(kind)[i] ? slotArray(kind)[i].id : -1);
  dragTotal = cursor ? cursor.count : 0;
  dragBase = new Map();
  dragPickRef = !cursor && kind !== 'fout' && slotArray(kind)[i] ? kind + ':' + i : null;
  dragJustPicked = false;
}
// 拖动经过的每一格立刻放置一份并重绘（按下即拿起 + 经过即分配）；数量按经过的格子数均分，余数留在光标
function dragEnter(kind, i) {
  if (!dragSlots || kind === 'out' || kind === 'fout') return;
  const ref = kind + ':' + i;
  if (dragSlots.includes(ref)) return;
  dragSlots.push(ref);
  if (!cursor && dragPickRef && dragSlots.length >= 2) {          // 按下时的格：经过第 2 格才拿起（单击仍是 click 的拿放语义）
    const p = dragPickRef.split(':');
    const t = dragTarget(p[0], +p[1]);   // 熔炉格必须走 dragTarget：slotArray('fin'/'fuel') 返回临时数组，直接写回不会清空原槽（会凭空复制一份）
    cursor = t.get(); if (cursor) t.set(null);
    dragId = cursor.id; dragTotal = cursor.count; dragJustPicked = true;
    dragPickRef = null;                                   // 只拿起一次：之后光标分完了也不再从按下格重新拿
    renderCursor(); refreshInvUI();
  }
  if (dragId < 0 || dragTotal <= 0) return;
  if (!dragTotal) dragTotal = cursor ? cursor.count : 0;
  if (dragSlots.length < 2) return;
  const per = Math.floor(dragTotal / dragSlots.length);
  if (per <= 0) return;
  let given = 0;
  let armorTouched = false;
  for (const r of dragSlots) {
    const q = r.split(':');
    const t = dragTarget(q[0], +q[1]);
    const cur = t.get();
    if (q[0] === 'armor') {                 // 穿戴槽只收对应部位、只放一件（旧实现会把一堆盔甲或任意物品塞进穿戴槽）
      const it = ITEMS[dragId];
      if (!it || !it.armor || it.armor.slot !== ARMOR_SLOTS[+q[1]] || cur) continue;
      t.set({ id: dragId, count: 1 }); dragBase.set(r, 0); given += 1; armorTouched = true; continue;
    }
    if (cur && cur.id !== dragId) continue;                        // 异类格跳过（原版）
    const base = dragBase.has(r) ? dragBase.get(r) : (cur ? cur.count : 0);
    const add = Math.min(per, STACK - base);                       // r169 bugfix：按剩余容量封顶，防止同类格 base+per 超 64 凭空复制
    if (add <= 0) continue;
    if (!cur) t.set({ id: dragId, count: base + add });
    else { cur.count = base + add; t.set(cur); }
    dragBase.set(r, base);
    given += add;
  }
  const rest = dragTotal - given;
  if (rest > 0) {
    if (!cursor) cursor = { id: dragId, count: rest };
    else if (cursor.id === dragId) cursor.count = rest;
  } else if (cursor && cursor.id === dragId) cursor = null;
  renderCursor(); refreshInvUI();
  if (armorTouched) renderBars();           // 拖拽穿上的装备也要立刻反映护甲条
}
function dragEnd() {
  const dragged = dragSlots && dragSlots.length > 1;   // 只有真正拖过分过才重建界面
  dragSlots = null; dragTotal = 0; dragBase = null; dragId = -1; dragPickRef = null; dragJustPicked = false;
  // 单击（按下同一格再松开）绝不能重建 DOM：重建会让刚按下的槽元素脱离文档，
  // 后续的拿放（以及 tooltip）都落在已废弃的元素上 —— 背包/快捷栏看起来像「卡死」。
  if (dragged) { refreshInvUI(); renderCursor(); }
}

// ---------- 掉落物实体（丢弃的物品：小方块、受重力、靠近自动拾取） ----------
const droppedItems = [];
function spawnItem(id, count, x, y, z, vx = 0, vy = 0, vz = 0) {
  if (!id || count <= 0) return;
  // r200 原版式合并：近距离同类掉落物并成一堆（合后不超满堆才合，避免刷物；并入旧实体保留其拾取延迟）
  for (const o of droppedItems) {
    if (o.id !== id || o.count >= STACK) continue;
    const dx = o.pos.x - x, dy = o.pos.y - y, dz = o.pos.z - z;
    if (dx * dx + dy * dy + dz * dz < 0.36 && o.count + count <= STACK) { o.count += count; return; }
  }
  const tile = itemTile(id);
  const def0 = BLOCKS[id];
  const isCubeDrop = def0 && !def0.shape && id < 100;   // 普通方块掉落物保持立方体；2D 物品（工具/食物等）改「2D 加厚 3D」薄板
  let mesh;
  if (isCubeDrop) {
    const geo = new THREE.BoxGeometry(0.25, 0.25, 0.25);
    const uv = geo.attributes.uv;
    const u0 = tile / NTILE, u1 = (tile + 1) / NTILE;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), uv.getY(i));
    mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));   // 场景无动态灯光：用 Basic 材质才能显示方块纹理（Lambert 会全黑）
  } else {
    // 薄板：±z 大面=图标（alphaTest 镂空），四边=图标主色纯色（不再六面贴图、内部不发黑）
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.1);
    const uv = geo.attributes.uv;
    const u0 = tile / NTILE, u1 = (tile + 1) / NTILE;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), uv.getY(i));
    const sideMat = new THREE.MeshBasicMaterial({ color: tileAvgColor(tile) });
    const faceMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4 });
    mesh = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat]);
  }
  mesh.position.set(x, y + 0.125, z);
  scene.add(mesh);
  droppedItems.push({ id, count, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(vx, vy, vz), mesh, age: 0, onGround: false });
  if (droppedItems.length > 240) { const old = droppedItems.shift(); scene.remove(old.mesh); }
}
// ---------- r216 经验球（原版式：矿脉/击杀/烧炼掉落经验球，靠近吸引吸收；等级公式每级 7+2*level） ----------
const xpOrbs = [];
let xp = 0, xpLevel = 0;
let _xpGeo = null, _xpMat = null;
const xpNeed = l => 7 + 2 * l;
function spawnXPOrb(x, y, z, value) {
  if (xpOrbs.length >= 60) return;                       // 上限防刷怪场堆积
  if (!_xpGeo) { _xpGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16); _xpMat = new THREE.MeshBasicMaterial({ color: 0x9ff542 }); }
  const mesh = new THREE.Mesh(_xpGeo, _xpMat);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  xpOrbs.push({ pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.4, (Math.random() - 0.5) * 1.2), value, age: 0, mesh });
}
function removeXpOrb(i) { const o = xpOrbs[i]; scene.remove(o.mesh); xpOrbs.splice(i, 1); }
function clearXPOrbs() { for (const o of xpOrbs) scene.remove(o.mesh); xpOrbs.length = 0; }
function gainXP(n) {
  xp += n;
  while (xp >= xpNeed(xpLevel)) { xp -= xpNeed(xpLevel); xpLevel++; }
  updateXpDOM();
}
function updateXPOrbs(dt) {
  for (let i = xpOrbs.length - 1; i >= 0; i--) {
    const o = xpOrbs[i]; o.age += dt;
    if (o.age > 120 || o.pos.y < pos.y - 10) { removeXpOrb(i); continue; }   // 超时/落虚空消失
    const dx = pos.x - o.pos.x, dy = (pos.y + 1.2) - o.pos.y, dz = pos.z - o.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 3.5 && d > 0.001) { const k = 6 * dt / d; o.vel.x += dx * k; o.vel.y += dy * k; o.vel.z += dz * k; }   // 吸引（3.5 格内飞向玩家）
    o.vel.y = Math.max(o.vel.y - 12 * dt, -8);
    o.pos.x += o.vel.x * dt; o.pos.y += o.vel.y * dt; o.pos.z += o.vel.z * dt;
    if (d < 0.9) { gainXP(o.value); uiSound.click(); removeXpOrb(i); continue; }   // 接触吸收
    o.mesh.position.copy(o.pos);
    o.mesh.rotation.y += dt * 3;
  }
}
const xpWrapEl = typeof document !== 'undefined' ? document.getElementById('xpWrap') : null;
const xpLevelEl = typeof document !== 'undefined' ? document.getElementById('xpLevel') : null;
const xpFillEl = typeof document !== 'undefined' ? document.getElementById('xpFill') : null;
function updateXpDOM() {
  if (!xpWrapEl) return;
  xpWrapEl.style.display = creative ? 'none' : 'block';   // 原版：创造模式不显示经验条
  if (xpLevelEl) xpLevelEl.textContent = String(xpLevel);
  if (xpFillEl) xpFillEl.style.width = Math.round(Math.min(1, xp / xpNeed(xpLevel)) * 100) + '%';
}
const ITEM_AXES = ['x', 'y', 'z'];   // r203 perf：提到循环外，避免每掉落物每帧分配数组
function updateItems(dt) {
  for (let i = droppedItems.length - 1; i >= 0; i--) {
    const it = droppedItems[i];
    it.age += dt;
    if (it.age > 120) { scene.remove(it.mesh); droppedItems.splice(i, 1); continue; }
    if (!chunkOf(Math.floor(it.pos.x), Math.floor(it.pos.z))) {   // 所在区块已卸载：按原版一样让掉落物消失，避免在「空气」里一路沉到虚空
      scene.remove(it.mesh); droppedItems.splice(i, 1); continue;
    }
    const inWater = get(Math.floor(it.pos.x), Math.floor(it.pos.y + 0.1), Math.floor(it.pos.z)) === WATER;
    if (inWater) { it.vel.y = Math.min(it.vel.y + 6 * dt, 1.6); it.rest = false; }       // 水中漂浮上浮，不会沉底消失
    else if (!it.rest) { it.vel.y -= 16 * dt; if (it.vel.y < -40) it.vel.y = -40; }   // r203：静止期不累加重力速度
    // 简单碰撞：逐轴分步，落在方块顶面；r203 perf：静止掉落物走快速路径（跳过分步碰撞，仅拾取/浮动检查）
    it.onGround = false;
    if (!it.rest) {                                    // r203：rest 判定只在物理跑完后更新（块尾），静止期不重算防振荡
      for (const axis of ITEM_AXES) {
      const v = it.vel[axis];
      if (Math.abs(v) < 1e-4) continue;
      const n = Math.max(1, Math.ceil(Math.abs(v) * dt / 0.25));
      for (let s = 0; s < n; s++) {
        it.pos[axis] += v * dt / n;
        const cx = Math.floor(it.pos.x), cy = Math.floor(it.pos.y), cz = Math.floor(it.pos.z);
        for (let bx = cx - 1; bx <= cx + 1; bx++) for (let by = cy - 1; by <= cy + 1; by++) for (let bz = cz - 1; bz <= cz + 1; bz++) {
          const id = get(bx, by, bz);
          if (!isSolid(id)) continue;
          const boxes = boxesOf(id, getMeta(bx, by, bz), bx, by, bz);
          for (const b of boxes) {
            if (it.pos.x - 0.125 >= b[3] || it.pos.x + 0.125 <= b[0] || it.pos.y >= b[4] || it.pos.y + 0.25 <= b[1] || it.pos.z - 0.125 >= b[5] || it.pos.z + 0.125 <= b[2]) continue;   // AABB 严格相交（原写法把「贴在顶面」判成不相交→掉落物穿地消失）
            if (axis === 'y') { if (v < 0) { it.pos.y = b[4]; it.vel.y = 0; it.onGround = true; } else { it.pos.y = b[1] - 0.25; it.vel.y = 0; } }
            else if (axis === 'x') { it.pos.x = v < 0 ? b[3] + 0.125 : b[0] - 0.125; it.vel.x = 0; }
            else { it.pos.z = v < 0 ? b[5] + 0.125 : b[2] - 0.125; it.vel.z = 0; }
          }
        }
      }
    }
    if (it.onGround) {                                              // 落地后水平惯性很小：快速摩擦停下
      const k = 1 - Math.min(1, dt * 12);
      it.vel.x *= k; it.vel.z *= k;
      if (Math.abs(it.vel.x) < 0.05) it.vel.x = 0;
      if (Math.abs(it.vel.z) < 0.05) it.vel.z = 0;
    }
      it.rest = it.onGround && it.vel.x === 0 && it.vel.z === 0 && Math.abs(it.vel.y) < 1e-3;   // r203：静止判定（下一帧跳过物理）
    }
    if (it.pos.y < 0) { scene.remove(it.mesh); droppedItems.splice(i, 1); continue; }   // 掉出世界：直接清理（不留隐形实体）
    const dx = it.pos.x - pos.x, dy = it.pos.y - (pos.y + 0.5), dz = it.pos.z - pos.z;
    if (it.age > 1.2 && dx * dx + dy * dy + dz * dz < 0.9 * 0.9 && fitsItem(it.id, it.count) && addItem(it.id, it.count)) {   // r169 bugfix：仅整组放得下才拾取（原版整取整舍），杜绝部分入包刷物
      uiSound.pick();
      scene.remove(it.mesh); droppedItems.splice(i, 1);
      if (invOpenFlag) renderInv(); updateHotbarDOM();
      continue;
    }
    it.mesh.position.set(it.pos.x, it.pos.y + 0.125 + Math.sin(it.age * 2.5) * 0.03, it.pos.z);
    it.mesh.rotation.y = it.age * 1.6;
  }
}

// ---------- DOM ----------
const overlay = document.getElementById('overlay');
const invOverlay = document.getElementById('invOverlay');
const hudHint = document.getElementById('hint');
const worldInfo = document.getElementById('worldInfo');
const modeInfo = document.getElementById('modeInfo');
const fpsEl = document.getElementById('fps');
const hotbarLabel = document.getElementById('hotbarLabel');
const hotbarEl = document.getElementById('hotbar');
const mainEl = document.getElementById('mainInv');
const craftEl = document.getElementById('craftGrid');
const craftOutEl = document.getElementById('craftOut');
const cursorEl = document.getElementById('cursorItem');
const heartsEl = document.getElementById('hearts');
const hungerEl = document.getElementById('hunger');
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function toast(text) {                                 // 短暂提示（饱食已满、工具不对等）
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 2200);
}
const breathEl = document.getElementById('breath');
const barsWrap = document.getElementById('barsWrap');
// 工作台 / 熔炉 / 箱子 / 配方查询界面
const wbOverlay = document.getElementById('wbOverlay');
const wbGridEl = document.getElementById('wbGrid');
const wbOutEl = document.getElementById('wbOut');
const wbInvEl = document.getElementById('wbInv');
const wbHotEl = document.getElementById('wbHot');
const furnaceOverlay = document.getElementById('furnaceOverlay');
const fInEl = document.getElementById('fIn');
const fFuelEl = document.getElementById('fFuel');
const fOutEl = document.getElementById('fOut');
const flameEl = document.getElementById('flame');
const arrowEl = document.getElementById('arrow');
const arrowFillEl = document.getElementById('arrowFill');   // 熔炉进度箭头：按 cook/SMELT_TIME 从左到右填充
const fInvEl = document.getElementById('fInv');
const fHotEl = document.getElementById('fHot');
const chestOverlay = document.getElementById('chestOverlay');
const chestGridEl = document.getElementById('chestGrid');
const chestInvEl = document.getElementById('chestInv');
const chestHotEl = document.getElementById('chestHot');
const recipeOverlay = document.getElementById('recipeOverlay');
const recipeListEl = document.getElementById('recipeList');
const recipeGridEl = document.getElementById('recipeGrid');
const recipeInfoEl = document.getElementById('recipeInfo');
const armorEl = document.getElementById('armorRow');
const workbenches = new Map();   // cellKey → Array(9)（关闭界面后内容仍留在工作台上）
const ARMOR_SLOTS = ['helm', 'chest', 'legs', 'boots'];   // 穿戴槽顺序（与 ITEMS[x].armor.slot 对应）
const armor = [null, null, null, null];   // 头盔 / 胸甲 / 护腿 / 靴子

// 像素图标（生命/饥饿/氧气/护甲统一 9×9，尺寸一致、各排对齐）
const ICON_PX = {
  heart: [[1,0],[2,0],[4,0],[5,0],[0,1],[1,1],[2,1],[3,1],[4,1],[5,1],[6,1],[0,2],[1,2],[2,2],[3,2],[4,2],[5,2],[6,2],[0,3],[1,3],[2,3],[3,3],[4,3],[5,3],[6,3],[1,4],[2,4],[3,4],[4,4],[5,4],[2,5],[3,5],[4,5],[3,6]],
  absorb: [[1,0],[2,0],[4,0],[5,0],[0,1],[1,1],[2,1],[3,1],[4,1],[5,1],[6,1],[0,2],[1,2],[2,2],[3,2],[4,2],[5,2],[6,2],[0,3],[1,3],[2,3],[3,3],[4,3],[5,3],[6,3],[1,4],[2,4],[3,4],[4,4],[5,4],[2,5],[3,5],[4,5],[3,6]],   // 吸收黄心（与心形同像素）
  // r183：鸡腿与气泡重画到同一 7×7 包围盒（旧版鸡腿形状歪、气泡偏小导致两排不对齐）
  food:  [[3,0],[4,0],[5,0],[2,1],[3,1],[4,1],[5,1],[2,2],[3,2],[4,2],[5,2],[6,2],[2,3],[3,3],[4,3],[5,3],[6,3],[3,4],[4,4],[5,4],[6,4],[5,5],[6,5],[6,6],[7,6],[7,7]],
  bubble: [[3,0],[4,0],[5,0],[2,1],[3,1],[4,1],[5,1],[6,1],[2,2],[3,2],[4,2],[5,2],[6,2],[2,3],[3,3],[4,3],[5,3],[6,3],[2,4],[3,4],[4,4],[5,4],[6,4],[3,5],[4,5],[5,5]],
  armor: [[0,1],[1,1],[2,1],[3,1],[4,1],[5,1],[6,1],[0,2],[6,2],[0,3],[6,3],[1,4],[5,4],[2,5],[4,5],[3,6]],
};
const ICON_COLOR = { heart: '#e0362e', absorb: '#e8c84a', food: '#d8922f', bubble: '#9adcf5', armor: '#b8bfc6' };
const ICON_DIM = { heart: '#7a2b26', absorb: '#a08828', food: '#7d5728', bubble: '#5f7f95', armor: '#5c6670' };
function hudIcon(kind, state) {
  const c = document.createElement('canvas'); c.width = 9; c.height = 9;
  c.dataset.state = state;
  const g = c.getContext('2d');
  for (const [x, y] of ICON_PX[kind]) {
    g.fillStyle = state === 'empty' ? '#3b3b3b'
      : (state === 'half' && x >= 3) ? ICON_DIM[kind] : ICON_COLOR[kind];
    if (state === 'full' && (kind === 'heart' || kind === 'absorb') && x === 1 && y === 1) g.fillStyle = kind === 'heart' ? '#f28b82' : '#f7e08a';   // 原版高光像素
    g.fillRect(x + 1, y + 1, 1, 1);
  }
  return c;
}
const modeSurvivalBtn = document.getElementById('modeSurvival');
const modeCreativeBtn = document.getElementById('modeCreative');
const saveStatus = document.getElementById('saveStatus');

// 游戏模式是互斥选项（不是开关）：点哪个就切到哪个，选中的那个高亮
function renderModeButtons() {
  modeSurvivalBtn.classList.toggle('active', !creative);
  modeCreativeBtn.classList.toggle('active', creative);
}
function setMode(isCreative) {
  creative = isCreative;
  if (!isCreative) fly = false;                 // 离开创造模式就没有飞行
  peakY = pos.y;                                // 换模式时重记最高点：从空中切到生存后落下要按当前高度算摔伤（旧版 peakY 还是地面的值 → 不掉血）
  // 死亡状态下切到创造：创造模式不该带着死亡遮罩卡住，直接重生（生存模式切换保留死亡流程）
  if (isCreative && dead) respawn();
  renderModeButtons();
  updateHotbarDOM(); renderInv(); renderCursor(); renderBars();
}
renderModeButtons();                             // 初始状态：默认创造模式，按钮高亮对应

function iconCanvas(id, size) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
  g.drawImage(atlas, itemTile(id) * TILE, 0, TILE, TILE, 0, 0, size, size);
  return cv;
}
// 可聚集的槽位类型（穿戴槽与熔炉产物格不参与）
const gatherable = kind => kind === 'hotbar' || kind === 'hot' || kind === 'main' || kind === 'chest' || kind === 'wb';

// 原版双击聚集：连点同一格（<300ms）把当前界面里所有同类物品聚到这一格，上限一组
let lastClickRef = '', lastClickId = -1, lastClickAt = 0;
function gatherStack(kind, i) {
  if (!gatherable(kind) || kind === 'fout' || kind === 'out') return;
  const arr = slotArray(kind); const s = arr[i];
  if (!s || s.count >= stackOf(s.id)) return;
  if (cursor && cursor.id === s.id) {                 // 光标里的同类也一起聚进来（原版）
    const roomC = stackOf(s.id) - s.count;
    const moveC = Math.min(roomC, cursor.count);
    s.count += moveC; cursor.count -= moveC;
    if (cursor.count <= 0) cursor = null;
    refreshInvUI();
    if (s.count >= stackOf(s.id)) { uiSound.pick(); return; }
  }
  const sources = [hotbar, mainInv];
  if (chestOpen && chestArr()) sources.push(chestArr());
  if (wbOpenFlag) sources.push(wbGrid);
  if (invOpenFlag) sources.push(craft);
  for (const src of sources) {
    for (let j = 0; j < src.length; j++) {
      if (src === arr && j === i) continue;             // 目标格自己不算；**同一容器里的其它格也要聚**（原版如此）
      const t = src[j];
      if (!t || t.id !== s.id) continue;
      const room = stackOf(s.id) - s.count; if (room <= 0) break;
      const move = Math.min(room, t.count);
      s.count += move; t.count -= move; if (t.count <= 0) src[j] = null;
    }
  }
  refreshInvUI(); uiSound.pick();
}
function makeSlot(kind, i) {
  const el = document.createElement('div');
  el.className = 'slot'; el.dataset.kind = kind; el.dataset.index = String(i);
  // 拿放语义放在 mouseup 上（不是 click）：mouseup 会先派发到槽本身，再冒泡到 document 的 dragEnd。
  // 旧实现只绑 click，而 dragEnd 每次都重建整块界面 DOM —— 被重建掉的那个槽元素已脱离文档，
  // 浏览器不会把 click 派发给它，于是背包/工作台/箱子三个界面里「拿起」与「放下」全部失效。
  let activated = false;
  const activate = e => {
    if (dragJustPicked) { dragJustPicked = false; return; }   // 拖动中已拿起，松键不能再放回去
    const st = slotArray(kind)[i];
    const now = performance.now();
    const ref = kind + ':' + i;
    const canGather = gatherable(kind);
    // 双击同一格 = 原版聚集：第一次点击可能已经把整堆拿到光标，第二次点击放回再把其它同类聚进来
    if (!e.shiftKey && canGather && lastClickRef === ref && now - lastClickAt < 300 &&
        (st ? st.id === lastClickId : (cursor && cursor.id === lastClickId))) {
      const id = lastClickId;
      lastClickRef = ''; lastClickId = -1; lastClickAt = 0;
      if (!st && cursor && cursor.id === id) { slotArray(kind)[i] = cursor; cursor = null; }
      gatherStack(kind, i);
      return;
    }
    lastClickRef = ref; lastClickId = st ? st.id : -1; lastClickAt = now;
    if (e.shiftKey) return shiftClickSlot(kind, i);
    return leftClickSlot(kind, i);
  };
  el.addEventListener('mouseup', e => {
    if (e.button !== 0) return;
    activated = true;                          // 松键已处理（拖拽分配由 dragEnter 做完），随后的 click 一律吞掉
    if (dragSlots && dragSlots.length > 1) return;   // 真正拖过分过：不再触发拿放
    activate(e);
  });
  // click 只作兜底（某些环境不派发 mouseup，或测试直接派发 click）：mouseup 已经处理过就跳过
  el.addEventListener('click', e => {
    if (activated) { activated = false; return; }
    activate(e);
  });
  el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); rightClickSlot(kind, i); });
  // 浏览器原生 dblclick 也聚集（不依赖我们自己 300ms 的判定：慢速双击在真实浏览器里会错过 mouseup 那条路径）
  el.addEventListener('dblclick', () => {
    if (!gatherable(kind)) return;
    const st = slotArray(kind)[i];
    const id = st ? st.id : (cursor ? cursor.id : -1);
    if (id < 0) return;
    if (!st && cursor && cursor.id === id) { slotArray(kind)[i] = cursor; cursor = null; }
    lastClickRef = ''; lastClickId = -1; lastClickAt = 0;
    gatherStack(kind, i);
  });
  el.addEventListener('mousedown', e => { if (e.button === 0) dragStart(kind, i); });
  el.addEventListener('mouseenter', e => { dragEnter(kind, i); scheduleTip(el, e); });
  el.addEventListener('mousemove', e => moveTip(e));
  el.addEventListener('mouseleave', hideTip);
  return el;
}
// 悬停 0.3 秒显示物品名（r232 用户要求 1s→0.3s；原版 tooltip）：名称 + 副文案（食物回复 / 工具伤害 / 护甲点数 / 数量）
const tipEl = document.getElementById('itemTip');
let tipTimer = 0;
let tipPos = { x: 0, y: 0 };
const TOOL_KIND_NAME = { pick: '镐', axe: '斧', shovel: '锹', sword: '剑', shears: '剪刀', steel: '打火石' };
function tipText(id, count, dur) {
  const it = ITEMS[id];
  const name = itemName(id) || ('物品 ' + id);
  const sub = [];
  if (it && it.food) sub.push(it.golden ? '吃下：+4 生命与 4 点吸收黄心' : `回复 ${it.food} 饥饿值`);
  if (it && it.tool) {
    const mx = maxDur(id);
    sub.push(`${TOOL_KIND_NAME[it.tool.kind] || '工具'}${it.tool.damage ? ` · 伤害 ${it.tool.damage}` : ''}${mx && dur !== undefined ? ` · 耐久 ${Math.max(0, dur)}/${mx}` : ''}`);
  }
  if (it && it.armor) sub.push(`护甲 ${it.armor.points} 点 · ${it.armor.slot === 'helm' ? '头盔' : it.armor.slot === 'chest' ? '胸甲' : it.armor.slot === 'legs' ? '护腿' : '靴子'}`);
  if (it && it.smeltOut) sub.push(`可烧炼 → ${itemName(it.smeltOut)}`);
  if (count > 1) sub.push(`×${count}`);
  return { name, sub: sub.join(' · ') };
}
function scheduleTip(el, e) {
  clearTimeout(tipTimer);
  tipPos = { x: e.clientX, y: e.clientY };
  tipTimer = setTimeout(() => {
    const kind = el.dataset.kind;
    let id = el.dataset.tipId ? Number(el.dataset.tipId) : null;
    let count = el.dataset.tipCount ? Number(el.dataset.tipCount) : 1;
    let dur = el.dataset.tipDur !== '' && el.dataset.tipDur !== undefined ? Number(el.dataset.tipDur) : undefined;
    if (id === null) {
      const st = slotArray(kind)[+el.dataset.index];
      if (!st) { tipEl.style.display = 'none'; return; }
      id = st.id; count = st.count; dur = st.dur;
    }
    if (!id) { tipEl.style.display = 'none'; return; }
    const t = tipText(id, count, dur);
    tipEl.textContent = t.name + (t.sub ? ` · ${t.sub}` : '');   // 先写纯文本（测试桩件读取 textContent）
    tipEl.innerHTML = t.name + (t.sub ? `<div class="tipSub">${t.sub}</div>` : '');
    tipEl.style.display = 'block';
    placeTip();
  }, 300);   // r232：1s→0.3s（用户要求悬停 0.3 秒立刻显示名称）
}
function moveTip(e) { tipPos = { x: e.clientX, y: e.clientY }; if (tipEl.style.display === 'block') placeTip(); }
function placeTip() {
  const w = tipEl.offsetWidth || 160;
  tipEl.style.left = Math.min(window.innerWidth - w - 6, tipPos.x + 14) + 'px';
  tipEl.style.top = Math.min(window.innerHeight - 46, tipPos.y + 16) + 'px';
}
function hideTip() { clearTimeout(tipTimer); tipEl.style.display = 'none'; }
function renderSlot(el, stack) {
  el.innerHTML = '';
  el.dataset.tipId = stack ? String(stack.id) : '';
  el.dataset.tipCount = stack ? String(stack.count) : '0';
  el.dataset.tipDur = stack && maxDur(stack.id) && stack.dur !== undefined ? String(stack.dur) : '';
  if (!stack) return;
  el.appendChild(iconCanvas(stack.id, 30));
  const cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.textContent = String(stack.count);
  el.appendChild(cnt);
  const mx = maxDur(stack.id);                          // 工具耐久条：受损才显示（原版式，绿→黄→红）
  if (mx) {
    const d = stack.dur === undefined ? mx : stack.dur;
    if (d < mx) {
      const track = document.createElement('div'); track.className = 'durTrack';
      const fill = document.createElement('div'); fill.className = 'durFill';
      const pct = Math.max(0, d / mx);
      fill.style.width = (pct * 100) + '%';
      fill.style.background = pct > 0.5 ? '#4caf50' : pct > 0.25 ? '#ffc107' : '#f44336';
      track.appendChild(fill);
      el.appendChild(track);
    }
  }
}
// 创造物品栏：自动包含全部方块与全部物品（新增方块/物品后无需改这里）
const REMOVED_BLOCKS = new Set([49]);   // r232：已移除方块名单（营火=49；BLOCKS 槽位保留防 id 移位，旧档兼容）
const CREATIVE_LIST = [...new Set([...PLACEABLE, 12, ...Object.keys(ITEMS).map(Number)])].filter(id => !REMOVED_BLOCKS.has(id));   // 基岩(12) 创造可取（生存仍不可得）；r232 起过滤已移除方块
let creativeTab = 'all';                       // 创造物品栏标签页：all/build/tools/food/deco
let creativeQuery = '';                        // 搜索关键词（按名称实时过滤）
const CREATIVE_DECO = new Set([18, 25, 26, 27, 28, 29, 30, 31, 32, 33, 42, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91]);   // 42 海带归「装饰杂项」；r223：海晶灯/书架/干草捆/灵魂沙/花盆；r224：南瓜/南瓜灯/唱片机；r226：金/铁/钻石/煤块/海晶砖/苔石
function creativeCategory(id) {
  const it = ITEMS[id];
  if (it && it.tool) return 'tools';
  if (it && it.armor) return 'tools';
  if (it && it.food) return 'food';
  if (PLACEABLE.includes(id)) return CREATIVE_DECO.has(id) ? 'deco' : 'build';
  return 'deco';                               // 材料/杂物（木棍、煤、矿物、皮革等）
}
function creativeGiveCount(id) {
  const it = ITEMS[id];
  return it && (it.tool || it.armor) ? 1 : STACK;
}
function creativeFiltered() {
  const q = creativeQuery.trim();
  return CREATIVE_LIST.filter(id => (creativeTab === 'all' || creativeCategory(id) === creativeTab) && (!q || itemName(id).includes(q)));
}
// 面板槽位复用：槽元素只创建一次，之后只重画槽里的图标/数量（renderSlot 会清空槽内容）。
// 旧版每次刷新都 parent.innerHTML = '' 重建整块槽元素：玩家按下的那个槽已脱离文档，
// 浏览器不再给它派发 click / mouseleave → 背包、工作台、箱子、快捷栏的拿放全部失效、tooltip 卡住。
function slotRow(parent, kind, count) {
  if (parent.children.length !== count) {
    parent.innerHTML = '';
    for (let i = 0; i < count; i++) parent.appendChild(makeSlot(kind, i));
  }
  return parent.children;
}
function renderInv() {
  armor.forEach((s, i) => renderSlot(slotRow(armorEl, 'armor', 4)[i], s));
  const pv = document.getElementById('creativeInv');
  pv.innerHTML = '';
  document.getElementById('creativeLabel').style.display = creative ? 'block' : 'none';
  // 生存模式下整套创造取物控件（标签页 + 搜索框）都隐藏，而不是留着不能点的按钮
  const tabRow = document.getElementById('creativeTabs');
  const searchBox = document.getElementById('creativeSearch');
  if (tabRow) tabRow.style.display = creative ? 'flex' : 'none';
  if (searchBox) searchBox.style.display = creative ? 'block' : 'none';
  const trashBox = document.getElementById('trashSlot');
  if (trashBox) trashBox.style.display = creative ? 'flex' : 'none';
  if (creative) {
    for (const id of creativeFiltered()) {
      const el = document.createElement('div');
      el.className = 'slot'; el.dataset.tipId = String(id); el.dataset.tipCount = String(creativeGiveCount(id));
      el.addEventListener('mouseenter', e => scheduleTip(el, e));
      el.addEventListener('mousemove', e => moveTip(e));
      el.addEventListener('mouseleave', hideTip);
      el.appendChild(iconCanvas(id, 30));
      // 创造拿取：mousedown 与 click 都响应（某些浏览器在指针锁定切换时不派发 click），
      // 按下后紧跟的 click 用状态标记吞掉，保证一次按下只拿一次；没有按下的 click 仍能拿。
      let pressed = false;
      const take = (ev) => {
        if (ev && ev.clientX !== undefined) { cursorPX = ev.clientX; cursorPY = ev.clientY; }
        if (ev && ev.shiftKey) {                  // Shift+左键：直接放一组进背包空位（光标保持不动）
          const n = creativeGiveCount(id);
          for (const arr of [mainInv, hotbar]) {
            const i = arr.findIndex(s => !s);
            if (i >= 0) { arr[i] = { id, count: n }; break; }
          }
          renderInv(); updateHotbarDOM(); uiSound.click();
          return;
        }
        cursor = { id, count: creativeGiveCount(id) };   // 模板永不减少：只是复制一份到光标
        renderCursor(); renderInv(); uiSound.pick();
      };
      el.addEventListener('mousedown', (ev) => { if (ev.button === 0) { pressed = true; take(ev); } });
      el.addEventListener('click', (ev) => { if (pressed) { pressed = false; return; } take(ev); });
      pv.appendChild(el);
    }
  }
  for (let i = 0; i < 27; i++) renderSlot(slotRow(mainEl, 'main', 27)[i], mainInv[i]);
  for (let i = 0; i < 4; i++) renderSlot(slotRow(craftEl, 'craft', 4)[i], craft[i]);
  const r = recipe();
  renderSlot(slotRow(craftOutEl, 'out', 1)[0], r ? { id: r.id, count: r.count } : null);   // 输出格常驻：无配方时显示空格
  const hb = document.getElementById('hotbarInv');
  const hbs = slotRow(hb, 'hotbar', 9);
  for (let i = 0; i < 9; i++) { renderSlot(hbs[i], hotbar[i]); hbs[i].classList.toggle('sel', i === slot); }
  renderCursor();
}
function renderCursor() {
  cursorEl.innerHTML = '';
  if (!cursor) { cursorEl.style.display = 'none'; return; }
  cursorEl.style.display = 'block';
  if (cursorPX >= 0) { cursorEl.style.left = (cursorPX + 10) + 'px'; cursorEl.style.top = (cursorPY + 12) + 'px'; }
  cursorEl.appendChild(iconCanvas(cursor.id, 30));
  const cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.textContent = String(cursor.count);
  cursorEl.appendChild(cnt);
}
function updateHotbarDOM() {
  const els = slotRow(hotbarEl, 'hot', 9);   // HUD 快捷栏与背包内行为一致：无光标点击拿起整组、有光标点击放下/合并/交换、右键拆半、Shift 搬到主背包、拖拽均分
  for (let i = 0; i < 9; i++) {
    renderSlot(els[i], hotbar[i]);           // 统一走 renderSlot：图标 + 数量 + dataset.tipId（tooltip 与断言都靠它）
    els[i].classList.toggle('sel', i === slot);
  }
  hotbarLabel.textContent = hotbar[slot] ? itemName(hotbar[slot].id) : '空';
}
function selectSlot(i) {
  slot = clamp(i, 0, 8);
  updateHotbarDOM();
  if (invOpenFlag) renderInv();
}

let barsCache = { h: -1, hu: -1, ox: -1, b: false, cr: null, ap: -1, ab: -1 };
const armorRowEl = document.getElementById('armorBar');   // HUD 护甲条（生命条上方），与背包里的穿戴槽 #armorRow 不是同一个元素
const absorbRowEl = document.getElementById('absorbBar'); // 金苹果吸收黄心条（生命条上方、护甲条下方；无吸收时隐藏）
function renderBars() {
  if (creative !== barsCache.cr) { barsCache.cr = creative; barsWrap.style.display = creative ? 'none' : 'flex'; }
  if (creative) return;                // 创造模式隐藏生命/饥饿/氧气/护甲条
  const ap = armorPoints();            // 原版护甲条：只在穿了装备时出现，每个图标 2 点防护
  if (ap !== barsCache.ap) {
    barsCache.ap = ap;
    armorRowEl.innerHTML = '';
    armorRowEl.style.display = ap > 0 ? 'flex' : 'none';
    for (let i = 0; i < 10; i++) armorRowEl.appendChild(hudIcon('armor', ap >= 2 * (i + 1) ? 'full' : ap >= 2 * i + 1 ? 'half' : 'empty'));
  }
  const ab = Math.ceil(absorb);        // 吸收黄心（金苹果）：每个图标 2 点，从右侧开始显示
  if (ab !== barsCache.ab) {
    barsCache.ab = ab;
    absorbRowEl.innerHTML = '';
    absorbRowEl.style.display = ab > 0 ? 'flex' : 'none';
    const n = Math.ceil(ab / 2);
    for (let i = 0; i < n; i++) absorbRowEl.appendChild(hudIcon('absorb', ab >= 2 * (n - i) ? 'full' : 'half'));
  }
  if (Math.floor(health) !== barsCache.h) {
    barsCache.h = Math.floor(health);
    heartsEl.innerHTML = '';
    for (let i = 0; i < 10; i++) heartsEl.appendChild(hudIcon('heart', health >= 2 * (10 - i) ? 'full' : health >= 2 * (9 - i) + 1 ? 'half' : 'empty'));   // 最右侧心始终满，缺的部分从左侧空出
  }
  if (Math.floor(hunger) !== barsCache.hu) {
    barsCache.hu = Math.floor(hunger);
    hungerEl.innerHTML = '';
    // 饱食度从左往右掉：最左侧图标先变空，最右侧始终满
    for (let i = 0; i < 10; i++) {
      const amt = clamp(hunger - (9 - i) * 2, 0, 2);
      hungerEl.appendChild(hudIcon('food', amt >= 2 ? 'full' : amt >= 1 ? 'half' : 'empty'));
    }
  }
  const showBreath = headUnderwater() || oxygen < 20;
  if (showBreath !== barsCache.b || Math.floor(oxygen) !== barsCache.ox) {
    barsCache.b = showBreath; barsCache.ox = Math.floor(oxygen);
    breathEl.innerHTML = '';
    if (showBreath) for (let i = 0; i < 10; i++) breathEl.appendChild(hudIcon('bubble', oxygen >= 2 * (i + 1) ? 'full' : oxygen >= 2 * i + 1 ? 'half' : 'empty'));
  }
}

// ---------- 破坏 / 放置 ----------
// 破坏一个格子的完整结算（门两半、熔炉/箱子内容、原版掉落与工具门槛）
// ---------- 方块破坏粒子 ----------
const blockParts = [];
const partGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const partColorCache = {};
function tileAvgColor(tile) {                      // 取贴图主色（跳过透明像素），缓存
  if (partColorCache[tile] !== undefined) return partColorCache[tile];
  let col = 0x9a9a9a;
  try {
    const d = actx.getImageData(tile * TILE, 0, TILE, TILE).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 40) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (n) col = ((r / n) << 16 | (g / n) << 8 | (b / n)) & 0xffffff;
  } catch (e) { /* 桩件环境无 getImageData → 默认灰 */ }
  partColorCache[tile] = col;
  return col;
}
// r203 perf：粒子网格池——粒子死亡回池复用 mesh+material 对象，消除每次破坏/爆粒 new Mesh+Material 的分配与 GC 压力
const partPool = [];
function partMesh(color) {
  let mesh = partPool.pop();
  if (!mesh) mesh = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
  else { mesh.material.color.setHex(color); mesh.material.opacity = 1; }
  mesh.scale.set(0.55, 0.55, 0.55);   // r203：不用 setScalar（探针桩件 V3 无此方法，scale.set 全桩件/真实 THREE 通用）
  mesh.rotation.set(0, 0, 0);
  return mesh;
}
function spawnBreakParts(id, x, y, z) {
  const def = BLOCKS[id]; if (!def) return;
  const col = tileAvgColor(def.tile ?? tileOf(def, 'side'));
  for (let i = 0; i < 12; i++) {
    if (blockParts.length > 300) { const old = blockParts.shift(); scene.remove(old.mesh); }
    const mesh = partMesh(col);
    mesh.position.set(x + 0.15 + Math.random() * 0.7, y + 0.15 + Math.random() * 0.7, z + 0.15 + Math.random() * 0.7);
    scene.add(mesh);
    blockParts.push({ mesh, vx: (Math.random() - 0.5) * 3.2, vy: 1.5 + Math.random() * 2.5, vz: (Math.random() - 0.5) * 3.2, life: 0.5 + Math.random() * 0.3 });
  }
}
function updateBlockParts(dt) {
  for (let i = blockParts.length - 1; i >= 0; i--) {
    const p = blockParts[i];
    p.life -= dt;
    if (p.life <= 0) { scene.remove(p.mesh); partPool.push(p.mesh); blockParts.splice(i, 1); continue; }
    p.vy -= 14 * dt;
    p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
    p.mesh.material.opacity = Math.min(1, p.life * 2.5);
    p.mesh.rotation.x += dt * 7; p.mesh.rotation.y += dt * 5;
  }
}
function clearBlockParts() { for (const p of blockParts) { scene.remove(p.mesh); partPool.push(p.mesh); } blockParts.length = 0; }
// 通用小颗粒（脚步扬尘/入水溅射）：复用破坏粒子池，颗粒更小、寿命更短
function spawnParts(x, y, z, color, count, spread, up) {
  for (let i = 0; i < count; i++) {
    if (blockParts.length > 300) { const old = blockParts.shift(); scene.remove(old.mesh); }
    const mesh = partMesh(color);
    mesh.position.set(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread);
    scene.add(mesh);
    blockParts.push({ mesh, vx: (Math.random() - 0.5) * 1.6, vy: up * (0.6 + Math.random() * 0.8), vz: (Math.random() - 0.5) * 1.6, life: 0.3 + Math.random() * 0.25 });
  }
}

function finishBreak(cell) {
  const id = cell.id, x = cell.x, y = cell.y, z = cell.z;
  if (id === 12 || id === WATER || id === 50) return;   // 基岩/水/岩浆不可直接破坏（r169：岩浆用桶取）
  if (id === 75) rsLevers.delete(rsKeyOf(x, y, z));      // r220：红石网络注销（导线/灯由 BFS 经 get() 实时读，无需注销）
  if (id === 76) rsLamps.delete(rsKeyOf(x, y, z));
  if (id === 74 || id === 75 || id === 76) rsDirty = true;
  if (!creative) exhaustion = Math.min(8, exhaustion + 0.005);          // 破坏方块加 0.005（上限 8 不积压）
  if (!creative) {                                                        // 工具耐久：每挖一格 -1（档位不够也照样消耗）；损坏则清空槽位
    const hs = hotbar[slot];
    if (hs && maxDur(hs.id) && wearTool(hs, 1)) { hotbar[slot] = null; updateHotbarDOM(); refreshInvUI(); }
  }
  spawnBreakParts(id, x, y, z);   // 破坏粒子（门/床/熔炉/箱子/工作台/通用分支都覆盖）
  minedTotal++;   // 成就「矿工之路」计数
  if (id === 26) {                       // 门是 1×2：破坏任一半，两半一起消失并掉 1 个门
    const up = getMeta(x, y, z) & 32;
    setBlock(x, y, z, AIR, 0);
    const py = y + (up ? -1 : 1);
    if (get(x, py, z) === 26) setBlock(x, py, z, AIR, 0);   // 只清另一半，不误删相邻方块
    playBreak(id);
    if (!creative) addItem(26, 1);
    return;
  }
  if (id === 37) {                      // 床占水平两格：破坏任一半，两格一起移除并只掉 1 个床（复用门的整体逻辑）
    const rot = getMeta(x, y, z) & 7;
    const hx = rot === 1 ? 1 : rot === 3 ? -1 : 0, hz = rot === 2 ? 1 : rot === 0 ? -1 : 0;
    setBlock(x, y, z, AIR, 0);
    const partner = get(x - hx, y, z - hz) === 37 ? [x - hx, y, z - hz] : get(x + hx, y, z + hz) === 37 ? [x + hx, y, z + hz] : null;
    if (partner) setBlock(partner[0], partner[1], partner[2], AIR, 0);   // 只清另一半，不误删相邻方块
    playBreak(id);
    if (!creative) addItem(37, 1);
    return;
  }
  if (id === 32) {                      // 熔炉：掉落自身 + 里面所有物品（掉落物系统，散落在地上）
    const f = furnaces.get(cellKey(x, y, z));
    if (f) {
      for (const st of [f.in, f.fuel, f.out]) if (st) spawnItem(st.id, st.count, x + 0.5, y + 0.6, z + 0.5, (Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4);
      furnaces.delete(cellKey(x, y, z));
    }
  }
  if (id === 33) {                      // 箱子：掉落自身 + 里面所有物品（掉落物系统，散落在地上）
    const c = chests.get(cellKey(x, y, z));
    if (c) {
      for (const st of c) if (st) spawnItem(st.id, st.count, x + 0.5, y + 0.6, z + 0.5, (Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4);
      chests.delete(cellKey(x, y, z));
    }
  }
  if (id === 31) {                      // 工作台：合成格里的材料一起掉落，并删掉记录（旧版不删 → 材料凭空被吞，原地重建还会「幽灵复活」）
    const key = cellKey(x, y, z);
    const g = workbenches.get(key);
    if (g) {
      for (const st of g) if (st) spawnItem(st.id, st.count, x + 0.5, y + 0.6, z + 0.5, (Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4);
      workbenches.delete(key);
    }
    if (wbPos === key) { wbOpenFlag = false; wbPos = null; wbOverlay.style.display = 'none'; }
  }
  setBlock(x, y, z, AIR, 0);
  gravityAfterRemoval(x, y, z);   // r233：上方沙/砂砾失支撑下落（原版重力方块）
  playBreak(id);
  if (!creative) {
    const tool = heldTool();
    const min = MIN_TIER[id];
    if (min && !(tool && TOOL_FOR[id] === tool.kind && tool.tier >= min)) return;   // 工具不够：挖完不掉落
    const dropId = DROP_MAP[id] ?? (id === 1 ? 2 : id === 8 ? (Math.random() < 0.25 ? 100 : null) : (id === 24 || id === 22) ? null
      : id === 14 ? (Math.random() < 0.15 ? 123 : 14)                   // 砂砾：15% 掉燧石（原版式），否则掉砂砾
      : id === 38 ? (Math.random() < 0.25 ? 120 : null)          // 杂草：小概率掉种子（仅收藏）
      : id === 39 ? 121 : id === 40 ? 122                        // 小花：掉对应小花物品（仅收藏）
      : id === 45 ? 2 : id === 46 || id === 47 ? 120 : id === 48 ? 130   // 耕地掉泥土、未熟小麦掉种子、熟小麦掉麦粒（r169）
      : id);
    if (dropId === 35) addItem(111, 4 + Math.floor(Math.random() * 2));   // 红石矿掉 4~5 个红石粉
    else if (dropId) addItem(dropId, 1);
    if (id === 48) addItem(120, 1);                          // 熟小麦额外掉 1 种子（r169）
    if (XP_ORE[id]) spawnXPOrb(x + 0.5, y + 0.5, z + 0.5, XP_ORE[id]);   // r216：挖矿石给经验球（煤 1/铁 2/金 3/红石 4/钻石 6）
  }
}
// 瞬时破坏（创造模式与测试用）；可选传入格子（测试/脚本用），否则按视线射线
function tryBreak(cell) {
  const mob = raycastMob(camera.position, rayDir(), 4.5);
  if (mob && mob.group && mob.pos.distanceTo(camera.position) < 4.5) { attackMob(mob); return; }
  const hit = cell ? { x: cell.x, y: cell.y, z: cell.z, id: get(cell.x, cell.y, cell.z) } : ray();
  if (!hit || hit.id === AIR) return;
  finishBreak(hit);
}
// ---------- 挖掘（按住左键累积进度，仅生存模式） ----------
let mining = null;            // {x,y,z,id,prog,total}
let mouseHeld = false;
let creativeBreakT = 0;       // 创造模式按住左键的破坏计时：每 0.3 秒破坏一格
function heldTool() {
  const s = hotbar[slot];
  return s && ITEMS[s.id] && ITEMS[s.id].tool ? ITEMS[s.id].tool : null;
}
const WOOD_IDS = [6, 7, 21, 23, 26, 27, 28, 29, 31];   // 木头类：木板/橡木原木/白桦原木/云杉原木/门/半砖/楼梯/栅栏/工作台
function mineTotal(id) {      // 用对工具 = 硬度×1.5÷速度（与原版一致）；徒手/工具不对 = 硬度×2.4（木头类再快一倍）
  const hard = HARD[id] ?? 1;
  const tool = heldTool();
  if (tool && TOOL_FOR[id] === tool.kind) return hard * 1.5 / TOOL_SPEED[tool.tier - 1];
  return hard * 2.4 * (WOOD_IDS.includes(id) ? 0.5 : 1);
}
function startMine() {
  const mob = raycastMob(camera.position, rayDir(), 4.5);
  if (mob && mob.group && mob.pos.distanceTo(camera.position) < 4.5) { attackMob(mob); return; }
  const hit = ray();
  if (!hit || hit.id === 12 || hit.id === WATER || hit.id === 50) { mining = null; return; }
  if (creative) { finishBreak(hit); creativeBreakT = 0; return; }   // 创造模式：按下那一瞬破坏一格，之后每 0.3 秒一格
  mining = { x: hit.x, y: hit.y, z: hit.z, id: hit.id, prog: 0, total: mineTotal(hit.id) };
}
function updateMining(dt) {
  if (!mouseHeld) { mining = null; crackMesh.visible = false; return; }
  if (creative) {
    // 创造模式旧版每帧都破坏一格 → 一按住就铲掉一大片；现在按住左键每 0.3 秒破坏准星指到的那一格
    creativeBreakT += dt;
    if (creativeBreakT < 0.3) return;
    creativeBreakT = 0;
    const mob = raycastMob(camera.position, rayDir(), 4.5);
    if (mob && mob.group && mob.pos.distanceTo(camera.position) < 4.5) { attackMob(mob); return; }
    const hit = ray();
    if (hit && hit.id !== 12 && hit.id !== WATER) finishBreak(hit);
    return;
  }
  const hit = ray();                            // 原版：按住左键就挖准星指到的那一格
  if (!hit || !mining || hit.x !== mining.x || hit.y !== mining.y || hit.z !== mining.z || hit.id !== mining.id) {
    // 目标变了（或还没开始）不是「停止挖掘」，而是对准新格子重新开始 —— 旧版这里只清零，
    // 于是按住左键把准星移到另一个方块就再也不挖了
    mining = null; crackMesh.visible = false; startMine(); return;
  }
  mining.prog += dt;
  const stage = Math.min(9, Math.floor(mining.prog / mining.total * 10));
  crackMesh.material.map = crackTex[stage];
  crackMesh.position.set(mining.x + 0.5, mining.y + 0.5, mining.z + 0.5);
  crackMesh.visible = true;
  if (mining.prog >= mining.total) {
    finishBreak(mining);
    mining = null; crackMesh.visible = false;
    if (mouseHeld) startMine();   // 持续按住左键：破坏完立刻对准下一格继续挖（原版）
  }
}
function tryPlace() {
  const hit = ray();
  if (!hit || !hit.axis) return;
  const s = hotbar[slot];
  if (!s || !BLOCKS[s.id]) return;
  if (!creative && s.count <= 0) return;
  let tx, ty, tz;
  // 瞄准水面或花草（无碰撞装饰）→ 直接放进那一格（替换水/花草，原版风格）
  if (hit.id === WATER || hit.id === 38 || hit.id === 39 || hit.id === 40) { tx = hit.x; ty = hit.y; tz = hit.z; }
  else { tx = hit.x - hit.axis[0]; ty = hit.y - hit.axis[1]; tz = hit.z - hit.axis[2]; }
  const cur = get(tx, ty, tz);
  if (cur !== AIR && cur !== WATER && cur !== 38 && cur !== 39 && cur !== 40) return;
  if (tx < pos.x + PW && tx + 1 > pos.x - PW && ty < pos.y + PH && ty + 1 > pos.y && tz < pos.z + PW && tz + 1 > pos.z - PW) return; // 不能放进自己身体
  if (s.id === 25 && !isSolid(get(tx, ty - 1, tz)) && !isSolid(get(tx + 1, ty, tz)) && !isSolid(get(tx - 1, ty, tz)) && !isSolid(get(tx, ty, tz + 1)) && !isSolid(get(tx, ty, tz - 1))) return; // 火把需要支撑
  if ((s.id === 74 || s.id === 75) && ty > 0 && !isSolid(get(tx, ty - 1, tz))) return;   // r220：红石粉/拉杆需地面支撑（原版贴附语义）
  if (s.id === 82 && ty > 0 && !isSolid(get(tx, ty - 1, tz))) return;   // r223：花盆需地面支撑（原版花盆放地上）
  if (s.id === 51 && ty > 0 && ![1, 2, 5, 51].includes(get(tx, ty - 1, tz))) return;   // r238：甘蔗只能种在草/泥土/沙/甘蔗上（原版）
  let m = 0;
  if (s.id === 32 || s.id === 33 || s.id === 70 || s.id === 71) {         // 熔炉/箱子/变体炉：正面朝向玩家（原版摆放行为），meta bits0-2 = 0:+z 1:+x 2:-z 3:-x
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    m = fx < -0.5 ? 1 : fx > 0.5 ? 3 : fz < -0.5 ? 0 : 2;
  }
  if (s.id === 68) {                       // 梯子（r188）：只贴侧壁（点击面法线水平），meta = 墙方向 0:-z 1:+x 2:+z 3:-x
    if (hit.axis[1] !== 0) return;         // 顶/底面不贴
    const wx = -hit.axis[0], wz = -hit.axis[2];
    m = wz === -1 ? 0 : wx === 1 ? 1 : wz === 1 ? 2 : 3;
    if (!isSolid(get(tx + wx, ty, tz + wz))) return;   // 墙侧必须有实体方块支撑（原版）
  }
  if (BLOCKS[s.id] && BLOCKS[s.id].shape === 'slab' && sneak) m |= 8;   // r210：潜行放上半天半砖（原版摆放行为）
  if (s.id === 28) {   // r210：橡木楼梯朝向随摆放——抬高侧朝视线方向、开口侧朝玩家（原版）
    const fx2 = -Math.sin(yaw), fz2 = -Math.cos(yaw);
    m = fx2 > 0.5 ? 1 : fx2 < -0.5 ? 3 : fz2 > 0.5 ? 0 : 2;
  }
  if (s.id === 26) {                       // 橡木门：原版 1×2 竖直，朝向随摆放角度
    const curAbove = get(tx, ty + 1, tz);
    if (curAbove !== AIR && curAbove !== WATER) return;
    if (ty + 1 < pos.y + PH && ty + 2 > pos.y && tx < pos.x + PW && tx + 1 > pos.x - PW && tz < pos.z + PW && tz + 1 > pos.z - PW) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    m = fx > 0.5 ? 1 : fx < -0.5 ? 3 : fz > 0.5 ? 2 : 0;   // 门板正对玩家
    // 铰链：切线方向任意一侧已有门 → 两扇成对开门（镜像铰链、向中间开）；
    // 即使邻居朝向不同（从别的角度放的）也重新对齐到本次朝向，保证并排一定成对。
    const tanX = m === 0 || m === 2;
    const loX = tanX ? tx - 1 : tx, loZ = tanX ? tz : tz - 1;
    const hiX = tanX ? tx + 1 : tx, hiZ = tanX ? tz : tz + 1;
    const doorMeta = (x2, z2) => (get(x2, ty, z2) === 26 && !(getMeta(x2, ty, z2) & 32)) ? getMeta(x2, ty, z2) : null;
    const lo = doorMeta(loX, loZ), hi = doorMeta(hiX, hiZ);
    const partner = lo !== null ? [loX, loZ, lo] : hi !== null ? [hiX, hiZ, hi] : null;
    const partnerIsLow = lo !== null;
    if (partner) {
      m = (m & 7) | (partnerIsLow ? 8 : 0);              // 铰链落在各自外侧（高侧扇 hinge=8、低侧扇 hinge=0）→ 开门后门板贴左右两侧墙，中间留出通道
      const pRot = m & 7;                                // 邻居对齐到本扇朝向
      const pHinge = partnerIsLow ? 0 : 8;               // 邻居铰链在它自己的外侧（与本扇镜像）
      const pOpen = partner[2] & 16;
      setBlock(partner[0], ty, partner[1], 26, pRot | pHinge | pOpen);
      if (get(partner[0], ty + 1, partner[1]) === 26) setBlock(partner[0], ty + 1, partner[1], 26, pRot | pHinge | pOpen | 32);
    }
    setBlock(tx, ty + 1, tz, 26, m | 32);  // 上半（bit5=32 标记，铰链同步）
  }
  if (s.id === 37) {                       // 床：水平两格（床头 + 床尾），双格逻辑直接复用橡木门那套
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    m = fx > 0.5 ? 1 : fx < -0.5 ? 3 : fz > 0.5 ? 2 : 0;   // 床头正对玩家
    const hx = m === 1 ? 1 : m === 3 ? -1 : 0, hz = m === 2 ? 1 : m === 0 ? -1 : 0;
    const bx = tx - hx, bz = tz - hz;                       // 床尾格（在床头背后一格）
    const cur2 = get(bx, ty, bz);
    if (cur2 !== AIR && cur2 !== WATER) return;
    if (bx < pos.x + PW && bx + 1 > pos.x - PW && ty < pos.y + PH && ty + 1 > pos.y && bz < pos.z + PW && bz + 1 > pos.z - PW) return;
    if (ty > 0 && !isSolid(get(tx, ty - 1, tz))) return;    // 两格都需要地面支撑
    if (ty > 0 && !isSolid(get(bx, ty - 1, bz))) return;
    setBlock(bx, ty, bz, 37, m);                            // 床尾格（bit3 = 0）
  }
  setBlock(tx, ty, tz, s.id, s.id === 37 ? (m | 8) : m);   // 床头格带 bit3 标记
  if (s.id === 75) rsLevers.add(rsKeyOf(tx, ty, tz));      // r220：红石网络登记
  if (s.id === 76) rsLamps.add(rsKeyOf(tx, ty, tz));
  if (s.id === 74 || s.id === 75 || s.id === 76) updateRedstone();
  if (s.id === 26) uiSound.door(); else playPlace(s.id);
  if (swingT < 0) swingT = 0;   // 放置时手臂挥一次（单次挥动；swingT 在手持视图段定义，运行时已初始化）
  placedTotal++;   // 成就「建筑大师」计数
  if (!creative) { s.count -= 1; if (s.count <= 0) hotbar[slot] = null; updateHotbarDOM(); }
}
// ---------- 熔炉烧炼 ----------
// ---------- r192 农业：小麦作物随机 tick 生长（只有玩家种下的作物进 cropSet；成熟 46→47→48） ----------
const cropSet = new Set();
let cropTick = 0;
function tickCrops(dt) {
  cropTick += dt;
  if (cropTick < 1) return;                       // 每秒结算一次
  cropTick = 0;
  for (const key of cropSet) {
    const [x, y, z] = key.split(',').map(Number);
    const id = get(x, y, z);
    if (id !== 46 && id !== 47) { cropSet.delete(key); continue; }   // 已被挖/踩碎/收走
    if (get(x, y + 1, z) !== AIR) continue;        // 上方被堵不生长（原版：作物上方需有空格）
    if (Math.random() < 1 / 30) { setBlock(x, y, z, id + 1, 0); touch(x, y, z); }   // 平均每阶段 ~30 秒（原版约 20+ 分钟，游戏节奏压缩）
  }
}
function furnaceAccepts(key, id) {   // r218：变体炉输入白名单（UI 放入校验；tick 内另有同语义过滤）
  const [x, y, z] = key.split(',').map(Number);
  const bid = get(x, y, z);
  if (bid === 70) return SMELT_FOOD_IN.has(id);
  if (bid === 71) return SMELT_ORE_IN.has(id);
  return true;
}
function tickFurnaces(dt) {
  for (const [key, f] of furnaces) {
    const [x, y, z] = key.split(',').map(Number);
    const wasLit = f.burn > 0;
    const bid = get(x, y, z);                                       // r218：烟熏炉/高炉变体——2 倍速 + 输入白名单
    const rate = (bid === 70 || bid === 71) ? 2 : 1;
    const allow = bid === 70 ? SMELT_FOOD_IN.has(f.in ? f.in.id : 0) : bid === 71 ? SMELT_ORE_IN.has(f.in ? f.in.id : 0) : true;
    const smelt = (f.in && allow) ? SMELT[f.in.id] : undefined;
    // 原版：产物槽满了（或装着别的物品）就停止烧炼，不能吃掉原料
    const outRoom = f.out ? (f.out.id === smelt && f.out.count < STACK) : smelt !== undefined;
    // 原版：一块燃料点燃后会有持续的燃烧时间，燃料格空了也继续烧到火熄灭为止
    const canCook = smelt !== undefined && f.in && f.in.count > 0 && outRoom && (f.burn > 0 || (f.fuel && f.fuel.count > 0));
    if (canCook) {
      if (f.burn <= 0) {                     // 消耗一块燃料
        const fid = f.fuel.id;
        f.fuel.count -= 1;
        if (f.fuel.count <= 0) f.fuel = null;
        f.burn = (FUEL[fid] ?? 1) * SMELT_TIME;
        uiSound.click();
      }
      f.burn -= dt * rate;
      f.cook += dt * rate;
      if (f.cook >= SMELT_TIME && smelt !== undefined && f.in && f.in.count > 0) {
        f.cook = 0;
        f.in.count -= 1;
        if (f.in.count <= 0) f.in = null;
        if (f.out && f.out.id === smelt) f.out.count = Math.min(STACK, f.out.count + 1);
        else if (!f.out) f.out = { id: smelt, count: 1 };
        spawnXPOrb(x + 0.5, y + 0.8, z + 0.5, 1);   // r216：烧炼完成给经验球（原版每件烧炼给经验）
      }
    } else {
      f.burn = Math.max(0, f.burn - dt);     // 没原料/没燃料：火逐渐熄灭
      f.cook = 0;
    }
    if ((f.burn > 0) !== wasLit) touch(x, y, z);   // 炉口亮/灭时重建区块（贴图与发光）
    if (furnaceOpen && furnacePos === key) renderFurnaceUI();
  }
}
// ---------- 工作台 / 熔炉 / 箱子界面 ----------
let wbOpenFlag = false;
let wbGrid = Array(9).fill(null);
let wbPos = null;
let furnaceOpen = false;
let furnacePos = null;
let chestOpen = false;
let chestPos = null;
function furn() { return furnacePos ? furnaces.get(furnacePos) : null; }
function chestArr() { return chestPos ? chests.get(chestPos) : null; }

function openWorkbench(x, y, z) {
  if (wbPos && wbPos !== cellKey(x, y, z)) closeWorkbench();
  wbPos = cellKey(x, y, z);
  if (!workbenches.has(wbPos)) workbenches.set(wbPos, Array(9).fill(null));
  wbGrid = workbenches.get(wbPos);
  wbOpenFlag = true;
  invOverlay.style.display = 'none';
  wbOverlay.style.display = 'flex';
  renderWorkbenchUI();
  uiSound.open();
  document.exitPointerLock();
}
function closeWorkbench() {
  if (!wbOpenFlag) return;
  wbOpenFlag = false;
  wbPos = null;
  returnGridContents(wbGrid);                       // 合成格剩余材料自动回背包（需求：退出界面不留在工作台上）
  wbOverlay.style.display = 'none';
  if (cursor) { dropStack(cursor); cursor = null; renderCursor(); }
  if (started) gameEl.requestPointerLock();
  uiSound.close();
}
function renderWorkbenchUI() {
  for (let i = 0; i < 9; i++) renderSlot(slotRow(wbGridEl, 'wb', 9)[i], wbGrid[i]);
  renderSlot(slotRow(wbOutEl, 'out', 1)[0], wbRecipe() ? { id: wbRecipe().id, count: wbRecipe().count } : null);
  mainInv.forEach((s, i) => renderSlot(slotRow(wbInvEl, 'main', 27)[i], s));
  hotbar.forEach((s, i) => renderSlot(slotRow(wbHotEl, 'hotbar', 9)[i], s));
}
function openFurnace(x, y, z) {
  const key = cellKey(x, y, z);
  if (!furnaces.has(key)) furnaces.set(key, { in: null, fuel: null, out: null, burn: 0, cook: 0 });
  furnacePos = key; furnaceOpen = true;
  invOverlay.style.display = 'none';
  furnaceOverlay.style.display = 'flex';
  renderFurnaceUI();
  uiSound.open();
  document.exitPointerLock();
}
function closeFurnace() {
  if (!furnaceOpen) return;
  furnaceOpen = false;
  furnacePos = null;                               // 内容留在熔炉里（原版）：破坏熔炉方块时掉落全部
  furnaceOverlay.style.display = 'none';
  if (cursor) { dropStack(cursor); cursor = null; renderCursor(); }
  if (started) gameEl.requestPointerLock();
  uiSound.close();
}
function renderFurnaceUI() {
  const f = furn(); if (!f) return;
  renderSlot(slotRow(fInEl, 'fin', 1)[0], f.in);
  renderSlot(slotRow(fFuelEl, 'fuel', 1)[0], f.fuel);
  renderSlot(slotRow(fOutEl, 'fout', 1)[0], f.out);
  flameEl.classList.toggle('lit', f.burn > 0);
  flameEl.style.opacity = f.burn > 0 ? String(Math.min(1, f.burn / SMELT_TIME)) : '1';
  arrowFillEl.style.width = String(Math.round(Math.min(1, f.cook / SMELT_TIME) * 22)) + 'px';   // 原版：箭头从左到右逐渐填满
  mainInv.forEach((s, i) => renderSlot(slotRow(fInvEl, 'main', 27)[i], s));
  hotbar.forEach((s, i) => renderSlot(slotRow(fHotEl, 'hotbar', 9)[i], s));
}
function openChest(x, y, z) {
  const key = cellKey(x, y, z);
  if (!chests.has(key)) chests.set(key, Array(27).fill(null));
  chestPos = key; chestOpen = true;
  invOverlay.style.display = 'none';
  chestOverlay.style.display = 'flex';
  renderChestUI();
  uiSound.open();
  document.exitPointerLock();
}
function closeChest() {
  if (!chestOpen) return;
  chestOpen = false;
  chestPos = null;                                 // 内容留在箱子里（原版）：随存档保留，破坏箱子时掉落
  chestOverlay.style.display = 'none';
  if (cursor) { dropStack(cursor); cursor = null; renderCursor(); }
  if (started) gameEl.requestPointerLock();
  uiSound.close();
}
function renderChestUI() {
  const c = chestArr(); if (!c) return;
  c.forEach((s, i) => renderSlot(slotRow(chestGridEl, 'chest', 27)[i], s));
  mainInv.forEach((s, i) => renderSlot(slotRow(chestInvEl, 'main', 27)[i], s));
  hotbar.forEach((s, i) => renderSlot(slotRow(chestHotEl, 'hotbar', 9)[i], s));
}
// ---------- 配方查询界面（纯只读：不取物品、不填充、不读写背包） ----------
let recipeOpenFlag = false;
function recipeList() {                            // 可合成项：按输出物品去重（合成 + 熔炉烧炼都列出）
  const seen = new Set();
  const list = [];
  for (const r of RECIPES) { const k = 'c:' + r.out.id; if (seen.has(k)) continue; seen.add(k); list.push(r); }
  for (const r of SMELT_RECIPES) { const k = 's:' + r.out.id; if (seen.has(k)) continue; seen.add(k); list.push(r); }
  return list;
}
function openRecipeBook() {
  recipeOpenFlag = true;
  invOverlay.style.display = 'none';
  wbOverlay.style.display = 'none';               // 从工作台进入的：关闭后回到工作台
  recipeOverlay.style.display = 'flex';
  document.exitPointerLock();                     // 配方界面里鼠标要能点，且不转动视角
  recipeListEl.innerHTML = '';
  recipeList().forEach(r => {
    const b = document.createElement('button');
    b.textContent = itemName(r.out.id) + ' ×' + r.out.count + (r.smelt ? '（熔炉烧炼）' : '');
    b.addEventListener('click', () => { uiSound.click(); showRecipe(r); });
    recipeListEl.appendChild(b);
  });
  showRecipe(recipeList()[0]);
  uiSound.open();
}
function closeRecipe() {
  if (!recipeOpenFlag) return;
  recipeOpenFlag = false;
  recipeOverlay.style.display = 'none';
  if (invOpenFlag) { invOverlay.style.display = 'flex'; renderInv(); }   // 从背包进入的：关闭后回到背包
  else if (wbOpenFlag) { wbOverlay.style.display = 'flex'; renderWorkbenchUI(); }   // 从工作台进入的：关闭后回到工作台
  else if (started) gameEl.requestPointerLock();
  uiSound.close();
}
function showRecipe(r) {                           // 3×3 摆法图 + 材料名称（只展示，不操作背包）
  recipeGridEl.innerHTML = '';
  const rows = r.p.length, cols = Math.max(...r.p.map(row => row.length));
  for (let i = 0; i < 9; i++) {
    const el = document.createElement('div');
    el.className = 'slot';
    const rr = Math.floor(i / 3), cc = i % 3;
    const id = rr < rows && cc < cols ? r.p[rr][cc] : null;
    if (id !== null && id !== undefined) {
      el.appendChild(iconCanvas(id, 28));
      const cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.textContent = '1';
      el.appendChild(cnt);
    }
    recipeGridEl.appendChild(el);
  }
  const flat = r.p.flat().filter(v => v !== null && v !== undefined);
  const mats = [...new Set(flat)];
  let where;
  if (r.smelt) where = '需要熔炉：上格放原料、下格放燃料（每件 10 秒，煤可烧 8 件）';
  else where = rows === 3 ? '需要工作台（3×3 摆放）' : '背包 2×2 即可合成';
  recipeInfoEl.innerHTML = '<b>' + itemName(r.out.id) + ' ×' + r.out.count + '</b><br>' +
    mats.map(m => itemName(m) + ' ×' + flat.filter(v => v === m).length).join('、') +
    '<br><span style="opacity:.6">' + where + '</span>';
}
// ---------- r221 村庄结构生成：4×4 区块为一站点，哈希概率 50% + 平整草地条件；9×7 木屋（原木角柱/木板墙/平屋顶/门洞/玻璃窗）+ 5×3 麦田 ----------
function villageStamp(cx, cz, chunk) {
  const vx = Math.floor(cx / 4), vz = Math.floor(cz / 4);
  const sk = vx + ',' + vz;
  let site = villageSites.get(sk);
  if (site === undefined) {
    const rnd = mulberry32(((WSEED ^ (vx * 73856093) ^ (vz * 19349663)) >>> 0));
    site = rnd() < 0.5 ? { ox: vx * 64 + 20, oz: vz * 64 + 20, h0: 0 } : null;
    if (site) {
      const h0 = surfaceHeight(site.ox, site.oz);
      if (h0 <= WATER_LEVEL + 1) site = null;
      else site.h0 = h0;   // r221：去掉整平硬条件（自然微起伏必拒 → 村庄永不生成）；改为盖章时整平地表
    }
    villageSites.set(sk, site);
  }
  if (!site) return;
  const h0 = site.h0;
  const put = (x, y, z, id) => {
    if (x < cx * CS || x >= cx * CS + CS || z < cz * CS || z >= cz * CS + CS || y < 0 || y >= H) return;
    const i = cidx(x & 15, y, z & 15);
    chunk.blocks[i] = id; chunk.meta[i] = 0;
  };
  // r222：整平村庄地表到 h0（削高填低 + 草皮），保证房屋/小径/麦田落在平地上
  for (let dx = 0; dx <= 18; dx++) for (let dz = 0; dz <= 12; dz++) {
    const x = site.ox + dx, z = site.oz + dz;
    const th = surfaceHeight(x, z);
    if (th > h0) for (let y = h0 + 1; y <= th; y++) put(x, y, z, AIR);
    else if (th < h0) for (let y = th + 1; y < h0; y++) put(x, y, z, 2);
    put(x, h0, z, 1);
  }
  // ---- r222 完整村庄：木屋×3 + 中央水井 + 草径路网 + 路灯 + 围栏麦田 ----
  const house = (x0, z0, w, d, doorSide) => {   // 木屋：原木角柱+木板墙+平屋顶+门洞+玻璃窗（doorSide: n/s/w/e = 门朝向的墙）
    const x1 = x0 + w - 1, z1 = z0 + d - 1;
    for (let dx = x0; dx <= x1; dx++) for (let dz = z0; dz <= z1; dz++) {
      const per = dx === x0 || dx === x1 || dz === z0 || dz === z1;
      for (let y = h0 + 1; y <= h0 + 3; y++) put(dx, y, dz, per ? ((dx === x0 || dx === x1) && (dz === z0 || dz === z1) ? 7 : 6) : AIR);
      put(dx, h0 + 4, dz, 6);   // 平屋顶
    }
    const mx = x0 + (w >> 1), mz = z0 + (d >> 1);
    if (doorSide === 's') { put(mx, h0 + 1, z1, AIR); put(mx, h0 + 2, z1, AIR); put(x0 + 1, h0 + 2, z1, 9); put(x1 - 1, h0 + 2, z1, 9); }
    else if (doorSide === 'n') { put(mx, h0 + 1, z0, AIR); put(mx, h0 + 2, z0, AIR); put(x0 + 1, h0 + 2, z0, 9); put(x1 - 1, h0 + 2, z0, 9); }
    else if (doorSide === 'w') { put(x0, h0 + 1, mz, AIR); put(x0, h0 + 2, mz, AIR); }
    else { put(x1, h0 + 1, mz, AIR); put(x1, h0 + 2, mz, AIR); }
  };
  const well = (wx, wz) => {   // 中央水井：圆石围圈 + 中心水 + 四角栅栏柱 + 木板顶
    for (let dx = wx - 1; dx <= wx + 1; dx++) for (let dz = wz - 1; dz <= wz + 1; dz++) {
      const corner = (dx === wx - 1 || dx === wx + 1) && (dz === wz - 1 || dz === wz + 1);
      put(dx, h0 + 1, dz, (dx === wx && dz === wz) ? 11 : 4);
      if (corner) { put(dx, h0 + 2, dz, 29); put(dx, h0 + 3, dz, 29); }
      put(dx, h0 + 4, dz, 6);
    }
  };
  const farm = (fx0, fz0, fw, fd) => {   // 麦田：栅栏围圈 + 泥土 + 成熟小麦
    for (let dx = fx0; dx < fx0 + fw; dx++) for (let dz = fz0; dz < fz0 + fd; dz++) {
      const per = dx === fx0 || dx === fx0 + fw - 1 || dz === fz0 || dz === fz0 + fd - 1;
      if (per) put(dx, h0 + 1, dz, 29);
      else { put(dx, h0, dz, 2); put(dx, h0 + 1, dz, 48); }
    }
  };
  const lamp = (x, z) => { put(x, h0 + 1, z, 29); put(x, h0 + 2, z, 25); };   // 路灯：栅栏柱 + 火把
  const pathAt = (x, z) => put(x, h0, z, 77);   // 草径小径
  house(site.ox + 1, site.oz + 1, 6, 4, 's');    // 木屋 A：门朝南（向广场）
  house(site.ox + 12, site.oz + 1, 6, 4, 's');   // 木屋 B
  house(site.ox + 1, site.oz + 8, 5, 4, 'n');    // 木屋 C：门朝北
  well(site.ox + 9, site.oz + 6);                // 中央水井
  farm(site.ox + 11, site.oz + 8, 7, 5);         // 东南麦田（栅栏 + 15 格成熟小麦）
  // 草径路网：主街（东西，避开水井）+ 各房门 spur
  for (let dx = 2; dx <= 7; dx++) pathAt(site.ox + dx, site.oz + 6);
  for (let dx = 11; dx <= 16; dx++) pathAt(site.ox + dx, site.oz + 6);
  pathAt(site.ox + 4, site.oz + 5);    // A 房门 spur
  pathAt(site.ox + 15, site.oz + 5);   // B 房门 spur
  pathAt(site.ox + 3, site.oz + 7);    // C 房门 spur（向北接主街）
  // 路灯（广场四角，避开房屋/麦田）
  lamp(site.ox + 7, site.oz + 4); lamp(site.ox + 11, site.oz + 4);
  lamp(site.ox + 7, site.oz + 8); lamp(site.ox + 11, site.oz + 7);
}
// ---------- r225 沙漠神殿结构生成：4×4 区块一格哈希概率 25% + 沙漠生物群系 + 平坦条件；砂岩阶梯金字塔 + 内部厅（荧石照明/空箱子×2/9 TNT 陷阱）+ 南入口 ----------
function desertTempleStamp(cx, cz, chunk) {
  const tx = Math.floor(cx / 4), tz = Math.floor(cz / 4);
  const sk = tx + ',' + tz;
  let site = templeSites.get(sk);
  if (site === undefined) {
    const rnd = mulberry32(((WSEED ^ (tx * 26699977) ^ (tz * 69069 + 1)) >>> 0));   // 哈希种子与村庄不同源
    site = null;
    if (rnd() < 0.25) {
      const ox = tx * 64 + 40, oz = tz * 64 + 40;   // 偏离村庄（+20）防重叠
      const h0 = surfaceHeight(ox + 7, oz + 7);
      if (h0 > WATER_LEVEL + 1 && biomeAt(ox + 7, oz + 7, h0) === 'desert') site = { ox, oz, h0 };
    }
    templeSites.set(sk, site);
  }
  if (!site) return;
  const h0 = site.h0;
  const put = (x, y, z, id) => {
    if (x < cx * CS || x >= cx * CS + CS || z < cz * CS || z >= cz * CS + CS || y < 0 || y >= H) return;
    const i = cidx(x & 15, y, z & 15);
    chunk.blocks[i] = id; chunk.meta[i] = 0;
  };
  const CX = site.ox + 7, CZ = site.oz + 7;   // 15×15 底中心
  // 整平地表到 h0（沙面）
  for (let dx = 0; dx <= 14; dx++) for (let dz = 0; dz <= 14; dz++) {
    const x = site.ox + dx, z = site.oz + dz;
    const th = surfaceHeight(x, z);
    if (th > h0) for (let y = h0 + 1; y <= th; y++) put(x, y, z, 0);
    else if (th < h0) for (let y = th + 1; y < h0; y++) put(x, y, z, 5);
    put(x, h0, z, 5);
  }
  // 实体阶梯金字塔（5 层收分 + 顶盖）
  for (let i = 0; i < 5; i++) {
    const r = 7 - i, y = h0 + 1 + i;
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) put(CX + dx, y, CZ + dz, 18);
  }
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) put(CX + dx, h0 + 6, CZ + dz, 18);   // 顶盖
  // 内部厅：中央掏空 9×9×3（壁 3/2/1 块厚，顶 = 第 4 层）
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let y = h0 + 1; y <= h0 + 3; y++) put(CX + dx, y, CZ + dz, 0);
  // 南入口：1 宽 × 2 高通道（穿南壁入厅）
  for (let dz = 4; dz <= 7; dz++) { put(CX, h0 + 1, CZ + dz, 0); put(CX, h0 + 2, CZ + dz, 0); }
  // 荧石照明（厅顶四角，光源 15）
  put(CX - 3, h0 + 3, CZ - 3, 17); put(CX + 3, h0 + 3, CZ + 3, 17);
  put(CX - 3, h0 + 3, CZ + 3, 17); put(CX + 3, h0 + 3, CZ - 3, 17);
  // 空箱子×2（厅东西壁；内容随存档持久化，避免重载盖章重置）
  put(CX - 3, h0 + 1, CZ, 33);
  put(CX + 3, h0 + 1, CZ, 33);
  // 9 TNT 陷阱（厅底中央 3×3；惰性方块，挖掘正常掉落，仅打火石点燃/连锁才爆）
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) put(CX + dx, h0 + 1, CZ + dz, 69);
}
// ---------- r227 地牢：地下 7×7 密石室（圆石/苔石壳）+ 中央刷怪笼 + 箱子 + 火把（原版 [Dungeon] wikitext：地下发现、刷怪笼生成敌对生物） ----------
function dungeonStamp(cx, cz, chunk) {
  const tx = Math.floor(cx / 4), tz = Math.floor(cz / 4);
  const sk = tx + ',' + tz;
  let site = dungeonSites.get(sk);
  if (site === undefined) {
    const rnd = mulberry32(((WSEED ^ (tx * 26599977) ^ (tz * 69069 + 7)) >>> 0));   // 哈希种子与村庄/神殿不同源
    site = null;
    if (rnd() < 0.20) {
      const ox = tx * 64 + 8, oz = tz * 64 + 52;   // 偏离村庄(+20,+20)/神殿(+40,+40)防重叠
      const h0 = surfaceHeight(ox + 3, oz + 3);
      if (h0 > WATER_LEVEL + 1) {   // 地下地牢：陆地生成（水面以上），不沉海底
        const fy = Math.max(10, Math.min(34, h0 - 8));   // 地板：地表下 8 格，钳制 [10,34]
        site = { ox, oz, fy };
      }
    }
    dungeonSites.set(sk, site);
  }
  if (!site) return;
  const { ox, oz, fy } = site;
  const put = (x, y, z, id) => {
    if (x < cx * CS || x >= cx * CS + CS || z < cz * CS || z >= cz * CS + CS || y < 0 || y >= H) return;
    const i = cidx(x & 15, y, z & 15);
    chunk.blocks[i] = id; chunk.meta[i] = 0;
  };
  const CX = ox + 3, CZ = oz + 3;   // 7×7 室中心
  const rnd = mulberry32(((WSEED ^ (ox * 1013904223) ^ (oz * 69069 + 1)) >>> 0));
  const wall = () => (rnd() < 0.3 ? 91 : 4);   // 30% 苔石 / 70% 圆石（原版地牢混色）
  // 地板 + 天花板（7×7）
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    put(CX + dx, fy, CZ + dz, wall());
    put(CX + dx, fy + 4, CZ + dz, wall());
  }
  // 四壁（周边 fy+1..fy+3）
  for (let dy = 1; dy <= 3; dy++) for (let d = -3; d <= 3; d++) {
    put(CX + d, fy + dy, CZ - 3, wall()); put(CX + d, fy + dy, CZ + 3, wall());
    put(CX - 3, fy + dy, CZ + d, wall()); put(CX + 3, fy + dy, CZ + d, wall());
  }
  // 内部掏空（5×5×3 空气）
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 1; dy <= 3; dy++) put(CX + dx, fy + dy, CZ + dz, 0);
  // 刷怪笼（中央）+ 箱子（一角）+ 火把×2（两角，照明）
  put(CX, fy + 1, CZ, 92);
  put(CX - 2, fy + 1, CZ - 2, 33);
  put(CX + 2, fy + 1, CZ + 2, 25); put(CX - 2, fy + 1, CZ + 2, 25);
}
// ---------- r228 废弃矿井（abandoned mineshaft）：地下十字木质坑道 + 原木支护框架（原版 [Mineshaft] wikitext：橡木支撑/矿车轨道/战利品箱；本游戏无铁轨，以木框架+火把+箱子呈现） ----------
function mineStamp(cx, cz, chunk) {
  const tx = Math.floor(cx / 4), tz = Math.floor(cz / 4);
  const sk = tx + ',' + tz;
  let site = mineSites.get(sk);
  if (site === undefined) {
    const rnd = mulberry32(((WSEED ^ (tx * 33071) ^ (tz * 69173 + 31)) >>> 0));   // 哈希种子与村庄/神殿/地牢不同源
    site = null;
    if (rnd() < 0.22) {
      const ox = tx * 64 + 40, oz = tz * 64 + 8;   // 偏离村庄(+20,+20)/神殿(+40,+40)/地牢(+8,+52)防重叠
      const h0 = surfaceHeight(ox, oz);
      if (h0 >= 38) {                              // 足够海拔：坑道地板高于水位（fy>=32）且整体在地表下
        const fy = h0 - 6;                         // 坑道地板：地表下 6 格（顶 fy+3 仍低于地表 3 格，完全地下）
        site = { ox, oz, fy };
      }
    }
    mineSites.set(sk, site);
  }
  if (!site) return;
  const { ox, oz, fy } = site;
  const put = (x, y, z, id) => {
    if (x < cx * CS || x >= cx * CS + CS || z < cz * CS || z >= cz * CS + CS || y < 0 || y >= H) return;
    const i = cidx(x & 15, y, z & 15);
    chunk.blocks[i] = id; chunk.meta[i] = 0;
  };
  const CX = ox, CZ = oz;   // 坑道中心
  const carve = (x, z) => { put(x, fy, z, 6); for (let y = fy + 1; y <= fy + 3; y++) put(x, y, z, 0); };   // 木板地面 + 掏空 3 格高
  // 主巷（东西 x: CX-9..CX+9，z: CZ-2..CZ+2，宽 5）
  for (let x = CX - 9; x <= CX + 9; x++) for (let z = CZ - 2; z <= CZ + 2; z++) carve(x, z);
  // 支巷（南北 z: CZ-6..CZ+6，x: CX-1..CX+1，宽 3）
  for (let z = CZ - 6; z <= CZ + 6; z++) for (let x = CX - 1; x <= CX + 1; x++) carve(x, z);
  // 支护框架（Π 形：两侧原木柱 fy+1..fy+2 + 顶部原木横梁 fy+3），主巷每 3 格一榀（跳过中心十字与两端死头）
  const frameEW = (x) => {
    for (let y = fy + 1; y <= fy + 2; y++) { put(x, y, CZ - 2, 7); put(x, y, CZ + 2, 7); }
    for (let z = CZ - 2; z <= CZ + 2; z++) put(x, fy + 3, z, 7);
  };
  for (const dx of [-6, -3, 3, 6]) frameEW(CX + dx);
  // 火把 ×3（地面照明）+ 箱子 ×3（主巷两端 + 支巷北端）
  put(CX - 6, fy + 1, CZ, 25); put(CX + 3, fy + 1, CZ, 25); put(CX, fy + 1, CZ - 4, 25);
  put(CX - 9, fy + 1, CZ, 33); put(CX + 9, fy + 1, CZ, 33); put(CX, fy + 1, CZ + 6, 33);
}
// ---------- r220 红石基础：拉杆（源 15）/ 红石粉（导线 15 级衰减）/ 红石灯（消费者）（原版 [Redstone Dust] wikitext：信号 0~15、每格减 1、最大 15 格） ----------
const rsLevers = new Set(), rsLamps = new Set();
const rsWirePower = new Map();
let rsPrevPower = new Map();
let rsDirty = false;
const RS_DIR6 = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const RS_DIR4 = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
function rsKeyOf(x, y, z) { return x + ',' + y + ',' + z; }
function updateRedstone() {
  rsWirePower.clear();
  const q = [];
  for (const k of rsLevers) {
    const [x, y, z] = k.split(',').map(Number);
    if (get(x, y, z) === 75 && (getMeta(x, y, z) & 1)) q.push([x, y, z, 15, true]);
  }
  const seen = new Set();
  while (q.length) {
    const [x, y, z, p, isSrc] = q.shift();
    if (!isSrc && get(x, y, z) === 74) rsWirePower.set(rsKeyOf(x, y, z), Math.max(rsWirePower.get(rsKeyOf(x, y, z)) || 0, p));
    if (p <= 1) continue;
    for (const [dx, dy, dz] of RS_DIR6) {
      const nx = x + dx, ny = y + dy, nz = z + dz, nk = rsKeyOf(nx, ny, nz);
      if (seen.has(nk) || get(nx, ny, nz) !== 74) continue;
      seen.add(nk);
      q.push([nx, ny, nz, isSrc ? 15 : p - 1, false]);
    }
  }
  for (const k of rsLamps) {   // 灯：相邻通电导线或亮拉杆 → 亮
    const [x, y, z] = k.split(',').map(Number);
    let lit = false;
    for (const [dx, dy, dz] of RS_DIR6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (get(nx, ny, nz) === 74 && (rsWirePower.get(rsKeyOf(nx, ny, nz)) || 0) > 0) { lit = true; break; }
      if (get(nx, ny, nz) === 75 && (getMeta(nx, ny, nz) & 1)) { lit = true; break; }
    }
    if (lit !== !!(getMeta(x, y, z) & 1)) { setMeta(x, y, z, lit ? 1 : 0); touch(x, y, z); }
  }
  const allKeys = new Set([...rsWirePower.keys(), ...rsPrevPower.keys()]);   // 导线亮度重建：仅 power 变化的格 touch
  for (const k of allKeys) {
    if ((rsWirePower.get(k) || 0) !== (rsPrevPower.get(k) || 0)) { const [x, y, z] = k.split(',').map(Number); touch(x, y, z); }
  }
  rsPrevPower = new Map(rsWirePower);
}
function leverToggle(x, y, z) {
  setMeta(x, y, z, getMeta(x, y, z) ^ 1);
  uiSound.click();
  touch(x, y, z);
  updateRedstone();
}
function rescanRedstone() {
  rsLevers.clear(); rsLamps.clear();
  const px = Math.floor(pos.x), pz = Math.floor(pos.z);
  for (let x = px - 48; x <= px + 48; x++) for (let z = pz - 48; z <= pz + 48; z++) for (let y = 0; y < H; y++) {
    const id = get(x, y, z);
    if (id === 75) rsLevers.add(rsKeyOf(x, y, z));
    else if (id === 76) rsLamps.add(rsKeyOf(x, y, z));
  }
  updateRedstone();
}
function useComposter(x, y, z) {   // r219：右键堆肥桶——投放可堆肥物（首层必成功、其余按概率）/满 8 层收骨粉归零（原版 [Composter] wikitext）
  const lvl = getMeta(x, y, z) & 15;
  if (lvl >= 8) {
    setMeta(x, y, z, 0);
    addItem(143, 1);   // 背包满时 addItem 内部已掉落地（r219）
    blip(520, 0.12, 'sine', 0.06, 640);   // 原版 block.composter.ready
    touch(x, y, z);
    return true;
  }
  const held = hotbar[slot];
  const chance = held ? COMPOSTABLE[held.id] : undefined;
  if (chance === undefined) return false;
  if (lvl > 0 && Math.random() >= chance) { blip(240, 0.07, 'triangle', 0.04, 200); return true; }   // 投放成功但层数未加（原版概率语义）
  held.count -= 1; if (held.count <= 0) hotbar[slot] = null;
  setMeta(x, y, z, lvl + 1);
  blip(320, 0.08, 'triangle', 0.05, 380);   // 原版 block.composter.fill_success
  touch(x, y, z);
  refreshInvUI();   // 手持槽计数刷新（r219）
  return true;
}
const FLOWERPOT_PLANTS = new Set([38, 39, 40]);   // r223：花盆可栽植物（杂草/小红花/小黄花 block）
function useFlowerPot(x, y, z) {   // r223：右键花盆——空手取回所栽花 / 手持花栽种（meta=花 block id）
  const cur = getMeta(x, y, z);
  const held = hotbar[slot];
  if (cur) {
    if (!held) { addItem(cur, 1); setMeta(x, y, z, 0); uiSound.place(); touch(x, y, z); return true; }   // 空手取回
    return false;
  }
  if (held && FLOWERPOT_PLANTS.has(held.id)) {   // 手持花栽种
    held.count -= 1; if (held.count <= 0) hotbar[slot] = null;
    setMeta(x, y, z, held.id);
    uiSound.place(); touch(x, y, z); refreshInvUI();
    return true;
  }
  return false;
}
function toggleDoorAt(x, y, z) {
  if (get(x, y, z) !== 26) return false;
  const up = getMeta(x, y, z) & 32;
  const py = y + (up ? -1 : 1);
  const open = (getMeta(x, y, z) ^ 16) & 16;
  setMeta(x, y, z, (getMeta(x, y, z) & (7 | 8)) | open | (up ? 32 : 0));
  if (get(x, py, z) === 26) setMeta(x, py, z, (getMeta(x, py, z) & (7 | 8)) | open | (up ? 0 : 32));
  // 对开门：同切线方向的邻居门一起开/关（原版两扇联动）
  if (!up) {
    const rot = getMeta(x, y, z) & 7;
    const tanX = rot === 0 || rot === 2;
    const hinge = (getMeta(x, y, z) & 8) ? 1 : 0;
    const nx = tanX ? x + (hinge ? -1 : 1) : x, nz = tanX ? z : z + (hinge ? -1 : 1);
    if (get(nx, y, nz) === 26 && !(getMeta(nx, y, nz) & 32)) {
      setMeta(nx, y, nz, (getMeta(nx, y, nz) & (7 | 8)) | open);
      if (get(nx, y + 1, nz) === 26) setMeta(nx, y + 1, nz, (getMeta(nx, y + 1, nz) & (7 | 8)) | open | 32);
    }
  }
  touch(x, y, z);
  uiSound.door();
  return true;
}

// ---------- 区块重建（局部） ----------
function setBlock(x, y, z, v, m = 0) {
  const prev = get(x, y, z);
  set(x, y, z, v);
  setMeta(x, y, z, m);
  // 维护区块的光源列表：新增光源入列表、移除光源出列表（重照光照只扫这份列表）
  const lc = chunkOf(x, z);
  if (lc && inY(y)) {
    const i = cidx(x & 15, y, z & 15);
    if (isLightCell(prev)) {
      const p = lc.lights.indexOf(i);
      if (p >= 0) { lc.lights[p] = lc.lights[lc.lights.length - 1]; lc.lights.pop(); }
    }
    if (isLightCell(v)) lc.lights.push(i);
  }
  // 只有光源（荧石/火把/燃烧的熔炉）需要 17 格半径；普通方块放置/破坏的天光阴影在 9 格内就收敛
  touch(x, y, z, LIGHT_SRC[v] || LIGHT_SRC[prev] || (v === 32 || prev === 32) ? 17 : 9);
  // r189 流动水：水格变化（新增/移除）触发自身与六邻进入活跃队列（原版「邻格更新」驱动）
  if (v === WATER || prev === WATER) { waterTouched.add(wkey(x, y, z)); scheduleWaterAround(x, y, z); }
  else {   // r209：天然水体响应性——邻格被挖/被放时把相邻水格拉进模拟（原版「邻格更新」驱动水源灌入：挖开湖岸水会流进来）
    for (const d of WATER_DIR6) {
      const nx = x + d[0], ny = y + d[1], nz = z + d[2];
      if (get(nx, ny, nz) === WATER) { waterTouched.add(wkey(nx, ny, nz)); scheduleWaterAround(nx, ny, nz); }
    }
  }
  // r214 岩浆流动：岩浆格变化（新增/移除）或邻格岩浆被更新 → 拉进模拟队列（原版方块更新驱动；天然岩浆湖不模拟）
  if (v === 50 || prev === 50) { lavaTouched.add(lkey(x, y, z)); scheduleLavaAround(x, y, z); }
  else for (const d of WATER_DIR6) { const nx2 = x + d[0], ny2 = y + d[1], nz2 = z + d[2]; if (get(nx2, ny2, nz2) === 50) { lavaTouched.add(lkey(nx2, ny2, nz2)); scheduleLavaAround(nx2, ny2, nz2); } }
}
function touch(x, y, z, R = 17) {
  relightArea(x, y, z, R);                      // 光照变化会传到相邻区块（光源 14 级衰减）
  // 网格不再当帧重建（一次 3×3 重建几十毫秒，连续挖掘必顿卡）；进队列，按离玩家远近每帧重建 3 个，
  // 被改动的那个区块是最近的 → 同一帧内就会更新
  const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) pendingMesh.add(ck(cx + dx, cz + dz));
}

// ---------- r233 重力方块（原版：沙/砂砾下方失去支撑即下落；瞬时沉降、无下落实体、仅玩家挖掘触发，世界生成不触发） ----------
const GRAVITY_BLOCKS = new Set([5, 14]);                                          // 沙子(5) / 砂砾(14)
const gravSupport = isSolid;   // r234：重力支撑对齐 isSolid——沙/砂砾穿过火把(25)/植物下落、只落在实体方块上（原版一致；旧版漏排火把/植物导致沙悬空浮在火把上）
function dropGravityStack(x, yStart, z) {
  if (!inY(yStart) || !GRAVITY_BLOCKS.has(get(x, yStart, z))) return;
  let top = yStart;
  while (inY(top) && GRAVITY_BLOCKS.has(get(x, top, z))) top++;                   // 连续重力块栈 [yStart, top)
  let ly = yStart - 1;
  while (ly >= 0 && !gravSupport(get(x, ly, z))) ly--;                            // 落地支撑面 = 下方第一个承重块
  if (ly < 0) return;                                                             // 整列无支撑（理论不会：底部基岩），不落虚空
  const dropDist = yStart - (ly + 1);
  if (dropDist <= 0) return;                                                      // 已支撑
  const moved = [];
  for (let y = yStart; y < top; y++) moved.push([get(x, y, z), getMeta(x, y, z)]); // 自底向上捕获（保持栈序）
  for (let y = yStart; y < top; y++) setBlock(x, y, z, AIR, 0);                    // 清旧位（setBlock 联动水流/网格/光照）
  for (let i = 0; i < moved.length; i++) { const ny = ly + 1 + i; if (inY(ny)) setBlock(x, ny, z, moved[i][0], moved[i][1]); }
}
function gravityAfterRemoval(x, y, z) {
  if (!inY(y + 1) || !GRAVITY_BLOCKS.has(get(x, y + 1, z))) return;               // 仅当正上方是重力块才检查
  if (Math.floor(pos.x) === x && Math.floor(pos.z) === z && Math.floor(pos.y) <= y) return;   // 安全：玩家在本列下方→不落（防压身/卡死）
  dropGravityStack(x, y + 1, z);
}

// ---------- r189 流动水（参照原版设计：水源 + 水平等级 1..7 衰减 + 垂直下落；活跃队列 + 每帧预算） ----------
// meta 语义：0 = 水源（海洋/湖泊静态体，永不消亡）；1..7 = 流动水（数字越大离水源越近：邻水源格=7，第 7 格远=1，
// 1 级不再水平扩张——对应原版最大流距 7 格）；下落水柱格统一 7（下落不衰减）。
// 存活规则（原版溯源思路）：流动格仅当「上方是水」或「四水平邻格中有水位比自己大（水源记 8）」时存活，
// 否则变回空气并向邻格继续传播消亡链；水源格不受存活约束。
const waterActive = new Set();
const waterOrder = [];                 // FIFO 序：保证后入队的玩家操作（如断源消亡链）不被先入队的持续涌水插队饿死
let waterOrderIdx = 0;
// 只模拟「玩家触发过」的水体（放置/破坏水格及其扩散链）：天然海洋/湖永不入队——
// 否则天然湖缘的悬空落水会形成自持循环，既视觉 weird 又把每帧预算占满、饿死玩家水体的更新（严查 bug 轮根因）
const waterTouched = new Set();
const wkey = (x, y, z) => x + ',' + y + ',' + z;
function scheduleWater(x, y, z) {
  if (y < 0 || y >= H) return;
  if (!chunkOf(x, z)) return;                       // 未加载区块不模拟；加载后由 setBlock 钩子重新触发
  if (!waterTouched.has(wkey(x, y, z))) return;     // 未触发的水格不模拟
  const k = wkey(x, y, z);
  if (!waterActive.has(k)) { waterActive.add(k); waterOrder.push(k); }
}
function scheduleWaterAround(x, y, z) {
  scheduleWater(x, y, z);
  scheduleWater(x + 1, y, z); scheduleWater(x - 1, y, z);
  scheduleWater(x, y + 1, z); scheduleWater(x, y - 1, z);
  scheduleWater(x, y, z + 1); scheduleWater(x, y, z - 1);
}
const WATER_DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const WATER_DIR6 = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];   // r209：邻格更新六向
// r210：原版水流推动——流动水（meta>0）朝流势方向推实体（流源=meta 更高一级的邻格，推的方向背离它）；
// 上方水柱等级不低于本格时视为落水柱，改向下推。strength 为加速度（玩家 8、生物 6，手感调校）
function waterFlowPush(px, py, pz, vel, dt, strength) {
  const L = getMeta(px, py, pz);
  if (L <= 0) return;
  if (get(px, py + 1, pz) === WATER && getMeta(px, py + 1, pz) >= L) { vel.y = Math.max(vel.y - strength * 2 * dt, -6); return; }
  let sx = 0, sz = 0, bestLv = L;
  for (const d of WATER_DIR6) {
    if (d[1] !== 0) continue;
    const lv = getMeta(px + d[0], py, pz + d[2]);
    if (lv > bestLv) { bestLv = lv; sx = -d[0]; sz = -d[2]; }
  }
  if (sx || sz) { vel.x += sx * strength * dt; vel.z += sz * strength * dt; }
}
// 水体批量变化走轻量写：不逐格同步 relight（relightBox 是全列扫描，爆发期逐格跑必顿卡——性能红线），
// 改为把受影响区块记入脏集，每帧最多处理 1 个区块的重照；网格脏集并入 pendingMesh（本身逐帧限流）。
const waterDirtyChunks = new Set();
function waterRawSet(x, y, z, v, m) {
  if (v === WATER) waterTouched.add(wkey(x, y, z));   // 模拟自身写出的水格视为已触发（扩散链）
  set(x, y, z, v);
  setMeta(x, y, z, m);
  const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
  waterDirtyChunks.add(ck(cx, cz));
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) pendingMesh.add(ck(cx + dx, cz + dz));
  scheduleWaterAround(x, y, z);
}
// r213：水-岩浆反应（原版 [Obsidian] wiki：流动水触及岩浆源→黑曜石；水触及流动岩浆→圆石）。
// 两侧共用：水进岩浆格按岩浆 meta 定产物；岩浆进水管按水 meta 定产物。产物格走 waterRawSet 轻量写（脏区块+邻格水调度）。
function waterLavaReact(x, y, z, incoming) {
  const tgt = get(x, y, z);
  if (incoming === 'water' && tgt !== 50) return false;
  if (incoming === 'lava' && tgt !== WATER) return false;
  const out = getMeta(x, y, z) === 0 ? 16 : 4;   // 源（meta 0）→ 黑曜石；流动（meta>0）→ 圆石
  waterRawSet(x, y, z, out, 0);
  spawnParts(x + 0.5, y + 0.5, z + 0.5, '#c9c9c9', 8, 0.7, 1.1);   // 原版冷却蒸汽感的小颗粒
  return true;
}
function waterUpdate(x, y, z) {
  if (!waterTouched.has(wkey(x, y, z))) return;   // 天然水体不模拟
  if (get(x, y, z) !== WATER) return;
  const lv = getMeta(x, y, z);
  if (lv === 0) {                                   // 水源：水平四邻空气铺 7 级水 + 正下方空气下落；自身不再入队
    for (const [dx, dz] of WATER_DIR4) { const tid = get(x + dx, y, z + dz); if (tid === AIR) waterRawSet(x + dx, y, z + dz, WATER, 7); else if (tid === 50) waterLavaReact(x + dx, y, z + dz, 'water'); }
    const below = get(x, y - 1, z); if (below === AIR) waterRawSet(x, y - 1, z, WATER, 7); else if (below === 50) waterLavaReact(x, y - 1, z, 'water');
    return;
  }
  // 流动水：先判存活
  let sup = get(x, y + 1, z) === WATER;
  if (!sup) {
    for (const [dx, dz] of WATER_DIR4) {
      if (get(x + dx, y, z + dz) !== WATER) continue;
      const nl = getMeta(x + dx, y, z + dz);
      if ((nl === 0 ? 8 : nl) > lv) { sup = true; break; }
    }
  }
  if (lv === 0) return;   // 水源（海洋/湖/玩家源）永不消亡：原版语义，且避免天然水体被衰变链误删
  if (!sup) { waterRawSet(x, y, z, AIR, 0); return; }   // 消亡：邻格重新入队，衰变链继续
  if (get(x, y - 1, z) === AIR) {   // r190：下落＝向下复制一格（自身保留，原版 copy 语义；旧「整格下移」模型会抽空自身、打断水平补给链）
    waterRawSet(x, y - 1, z, WATER, 7);
    if (get(x, y + 1, z) === WATER) return;   // 水柱中段（上方有水）只向下pour不水平铺（原版下落水不铺张）；水柱收敛由消亡链保证
  } else if (get(x, y - 1, z) === 50) waterLavaReact(x, y - 1, z, 'water');   // r213：下落水触及岩浆→反应
  if (get(x, y + 1, z) === WATER && get(x, y - 1, z) === WATER) return;   // r190：柱体/水下（上下皆水）只传导不水平铺张——否则水柱填充满下方后中段会漏铺成「空气中的水幕」
  if (lv > 1) for (const [dx, dz] of WATER_DIR4) { const tid = get(x + dx, y, z + dz); if (tid === AIR) waterRawSet(x + dx, y, z + dz, WATER, lv - 1); else if (tid === 50) waterLavaReact(x + dx, y, z + dz, 'water'); }
}

// ---------- r214：岩浆流动（原版 [Lava] wiki：主世界流距源外 3 格、每格 30 tick≈1.5s、断源后流动岩浆消亡、下落 copy） ----------
const lavaActive = new Set(), lavaOrder = [];
let lavaOrderIdx = 0;
const lavaTouched = new Set();
let lavaClock = 0;
const lkey = (x, y, z) => x + ',' + y + ',' + z;
function scheduleLava(x, y, z) { const k = lkey(x, y, z); if (!lavaActive.has(k)) { lavaActive.add(k); lavaOrder.push(k); } }
function scheduleLavaAround(x, y, z) {
  scheduleLava(x, y, z);
  scheduleLava(x + 1, y, z); scheduleLava(x - 1, y, z);
  scheduleLava(x, y + 1, z); scheduleLava(x, y - 1, z);
  scheduleLava(x, y, z + 1); scheduleLava(x, y, z - 1);
}
function lavaRawSet(x, y, z, v, m) {
  if (v === 50) lavaTouched.add(lkey(x, y, z));   // 模拟自身写出的岩浆格视为已触发（扩散链）
  set(x, y, z, v); setMeta(x, y, z, m);
  const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
  waterDirtyChunks.add(ck(cx, cz));
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) pendingMesh.add(ck(cx + dx, cz + dz));
  scheduleLavaAround(x, y, z);
}
function lavaUpdate(x, y, z) {
  if (!lavaTouched.has(lkey(x, y, z))) return;   // 天然岩浆湖静态不模拟
  if (get(x, y, z) !== 50) return;
  const lv = getMeta(x, y, z);
  if (lv === 0) {                                   // 岩浆源：水平四邻空气铺 6 级 + 正下方空气下落 8 级；触水走反应
    for (const [dx, dz] of WATER_DIR4) { const tid = get(x + dx, y, z + dz); if (tid === AIR) lavaRawSet(x + dx, y, z + dz, 50, 6); else if (tid === WATER) waterLavaReact(x + dx, y, z + dz, 'lava'); }
    const below = get(x, y - 1, z); if (below === AIR) lavaRawSet(x, y - 1, z, 50, 7); else if (below === WATER) waterLavaReact(x, y - 1, z, 'lava');
    return;
  }
  // 流动岩浆：支撑判定（上方岩浆或邻格供给级更高：源按 8 计），断源消亡（原版 1.6.1：移除源后流动不再 lingering）
  let sup = get(x, y + 1, z) === 50;
  if (!sup) for (const [dx, dz] of WATER_DIR4) { if (get(x + dx, y, z + dz) === 50) { const nv = getMeta(x + dx, y, z + dz); if ((nv === 0 ? 8 : nv) > lv) { sup = true; break; } } }
  if (!sup) { lavaRawSet(x, y, z, AIR, 0); return; }
  const below = get(x, y - 1, z);
  if (below === AIR) lavaRawSet(x, y - 1, z, 50, 7);
  else if (below === WATER) waterLavaReact(x, y - 1, z, 'lava');
  if (get(x, y + 1, z) === 50 && get(x, y - 1, z) === 50) return;   // 柱体中段只向下传导
  if (lv > 2) for (const [dx, dz] of WATER_DIR4) { const tid = get(x + dx, y, z + dz); if (tid === AIR) lavaRawSet(x + dx, y, z + dz, 50, lv - 2); else if (tid === WATER) waterLavaReact(x + dx, y, z + dz, 'lava'); }
}
function updateLava(dt) {
  if (lavaActive.size === 0) return;
  lavaClock += dt;
  if (lavaClock < 1.5) return;                      // 原版 30 tick/格 ≈ 1.5 秒一步（比水慢一个量级）
  lavaClock = 0;
  let n = 0;
  while (lavaOrderIdx < lavaOrder.length) {
    const k = lavaOrder[lavaOrderIdx++];
    if (!lavaActive.has(k)) continue;
    lavaActive.delete(k);
    const p = k.split(',');
    lavaUpdate(+p[0], +p[1], +p[2]);
    if (++n >= 200) break;
  }
  if (lavaOrderIdx === lavaOrder.length) { lavaOrder.length = 0; lavaOrderIdx = 0; }
}
function updateWater() {
  if (waterActive.size === 0 && waterDirtyChunks.size === 0) return;
  const t0 = performance.now();
  let n = 0;
  while (waterOrderIdx < waterOrder.length) {      // FIFO：预算耗尽即 break，游标留到下一帧；整轮扫完才重置游标
    const k = waterOrder[waterOrderIdx++];
    if (!waterActive.has(k)) continue;             // 已被消亡/合并移除的过期条目
    waterActive.delete(k);
    const p = k.split(',');
    waterUpdate(+p[0], +p[1], +p[2]);
    if (++n >= 400 || performance.now() - t0 > 2.5) break;
  }
  if (waterOrderIdx === waterOrder.length) { waterOrder.length = 0; waterOrderIdx = 0; }
  if (waterDirtyChunks.size) {                      // 每帧 1 个区块重照（视觉滞后于水扩散可接受，原版光照亦非即时）
    const k = waterDirtyChunks.values().next().value;
    waterDirtyChunks.delete(k);
    const p = k.split(','), cx = +p[0], cz = +p[1];
    relightArea(cx * CS, 0, cz * CS, 9);
  }
}

// ---------- 昼夜切换 / 存档 ----------
function setDay(toDay) { dayTicks = toDay ? 5000 : 18000; lastDayTickBucket = -1; applyDay(); }

function b64encode(bytes) {
  let s = ''; const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
function b64decode(str) {
  const bin = atob(str); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
// 工具耐久随存档保存：受损工具序列化为三元组 [id, count, dur]，旧档两元组读回即满耐久（向后兼容）
const stacksToPairs = arr => arr.map(s => s ? (s.dur !== undefined ? [s.id, s.count, s.dur] : [s.id, s.count]) : null);
const pairsToStacks = arr => (Array.isArray(arr) ? arr : []).map(p => {
  // r191 健壮性：旧档/损坏档的非法物品 id 归空槽，count/dur 钳制——否则 iconCanvas/tooltip 读 undefined 直接崩（旧档 id 表随版本移位过）
  if (!Array.isArray(p) || !(ITEMS[p[0]] || BLOCKS[p[0]])) return null;   // 方块 id 也是合法槽位物品（ITEMS 只含非方块物品），校验必须两者都认
  const count = Math.max(1, Math.min(STACK, Math.floor(p[1]) || 1));
  const mx = maxDur(p[0]);
  const st = { id: p[0], count };
  if (mx) st.dur = Math.max(1, Math.min(mx, Math.floor(p[2] ?? mx) || mx));
  return st;
});

function idbOpen() {
  return new Promise((res, rej) => {
    const req = indexedDB.open('minicraft', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves');
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
// ---------- 存档载荷存储：IndexedDB（localStorage 配额 ~5MB 装不下 256³ 世界） ----------
async function idbPut(key, val) {
  const db = await idbOpen();
  db.transaction('saves', 'readwrite').objectStore('saves').put(val, key);
}
async function idbGet(key) {
  try {
    const db = await idbOpen();
    const q = db.transaction('saves').objectStore('saves').get(key);
    return await new Promise((res, rej) => { q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
  } catch (e) { return null; }
}
async function idbDel(key) {
  try {
    const db = await idbOpen();
    db.transaction('saves', 'readwrite').objectStore('saves').delete(key);
  } catch (e) { /* 忽略 */ }
}
// ---------- 存档：以「文件」为单位，无限个存档 ----------
// 每次存档都弹出系统窗口选择写入位置，每次读档都弹出窗口选择读取位置；不再用目录/槽位。
// 名字留空时按序号自动命名（save1.json → save2.json …），填了名字就用它（可手动命名）。
let saveSeq = Math.max(1, +(globalThis.localStorage.getItem('minicraft.saveSeq') || 1));
let lastSaveName = String(globalThis.localStorage.getItem('minicraft.lastSave') || '');
function saveNameTyped() {
  const el = document.getElementById('saveNameInput');
  return el ? String(el.value || '').trim() : '';
}
function suggestedSaveName() {              // 手动命名优先，否则自动 saveN.json
  const typed = saveNameTyped();
  if (typed) return /\.json$/i.test(typed) ? typed : typed + '.json';
  return 'save' + saveSeq + '.json';
}
function bumpSaveSeq() {                    // 只有自动命名才占用序号，手动命名不消耗
  if (!saveNameTyped()) { saveSeq++; globalThis.localStorage.setItem('minicraft.saveSeq', String(saveSeq)); }
}
function rememberSave(name) { if (name) { lastSaveName = name; globalThis.localStorage.setItem('minicraft.lastSave', name); } }
async function pickSaveFile(name) {         // 每次都弹窗口；用户取消返回 null
  if (!window.showSaveFilePicker) return null;
  try {
    return await window.showSaveFilePicker({ suggestedName: name, types: [{ description: '存档', accept: { 'application/json': ['.json'] } }] });
  } catch (e) { return null; }
}
async function pickOpenFile() {             // 每次都弹窗口；用户取消返回 null
  if (!window.showOpenFilePicker) return null;
  try {
    const [fh] = await window.showOpenFilePicker({ types: [{ description: '存档', accept: { 'application/json': ['.json'] } }] });
    return fh || null;
  } catch (e) { return null; }
}
function resetGame() {                    // 重置：重新生成世界 + 清空生物/掉落物/玩家状态
  rsLevers.clear(); rsLamps.clear(); rsWirePower.clear(); rsPrevPower = new Map(); rsDirty = false;   // r220：红石网络清空
  clearXPOrbs(); xp = 0; xpLevel = 0; updateXpDOM();   // r216：经验球/等级重置
  for (const g of chunkGroups.values()) scene.remove(g);   // 清空区块网格与数据（旧世界的建筑必须消失）
  chunkGroups.clear(); CHUNKS.clear(); pendingMesh.clear(); genQueue.clear(); pendingRelight.clear(); lightPendingKeys.clear(); repaintQueue = []; coInvalidate();
  preGen.clear();                              // r175：旧世界的预生成区块作废（worker 本身无状态，保留复用）
  for (const w of workerInFlight.values()) w._busy = false;
  workerInFlight.clear();
  hideInv(false); closeWorkbench(); closeFurnace(); closeChest(); closeRecipe(); closeAchPanel(); closeSettingsPanel(); closeStatsPanel();   // bug 修复：重置时必须关闭所有界面，否则面板残留（里面的格子还指向已清空的数据）且指针锁定状态错乱
  achUnlocked.clear(); minedTotal = placedTotal = zombieKills = 0; sleptOnce = false; craftedBench = false;   // 成就进度随重置清零
  distWalked = totalKills = deaths = dayTotal = eatenCount = shearedCount = screenshotCount = sleepCount = 0;   // 统计随重置清零
  seenRain = lightningSeen = goldenEaten = false; absorb = 0; zoomHeld = false; shakeT = 0;
  mouseHeld = false; mining = null; crackMesh.visible = false; dragEnd();          // bug 修复：挖掘与拖拽状态一并复位，否则重置后继续挖旧世界的坐标
  clearPrimedTnt();   // r207：重置清空引信中的 TNT（网格/计时一并释放）
  setWorldSeed(typeof process !== 'undefined' ? 0 : (Math.random() * 2147483647) | 0); _shCache.clear();   // r178：新世界随机种子
  pickSpawnInto(SPAWN);                        // 新世界重新挑出生点
  pos.copy(SPAWN);
  ensureChunks(pos.x, pos.z);                  // 先加载周围区块，再按自然地形落脚
  settleSpawn(); pos.copy(SPAWN);                // 与首次初始化一致：settleSpawn 若因被挡挪动 SPAWN，pos 必须跟随（否则重置后停在旧坐标、回不到真正出生点）
  ensureChunks(pos.x, pos.z);                    // settleSpawn 可能把出生点挪进相邻区块 → 按最终位置补载周围区块（幂等，只补缺的）
  for (const m of mobs) scene.remove(m.group); mobs.length = 0; clearArrows();
  for (const it of droppedItems) scene.remove(it.mesh); droppedItems.length = 0;
  clearBlockParts();
  clearDyingMobs();   // r195：重置/读档清死亡动画池
  supX = Math.floor(pos.x); supZ = Math.floor(pos.z); standY = pos.y;   // 潜行支撑锚点随出生点重置
  vel.set(0, 0, 0); yaw = 0; pitch = 0; fly = false;
  health = 20; hunger = 20; oxygen = 20; exhaustion = 0; poisonUntil = 0; regenTick = 0; exhPayTick = 0;
  dayTicks = 3000; lastDayTickBucket = -1;
  hotbar.fill(null);                       // 重置后背包为空（创造模式从创造物品栏取，生存模式自己挖）
  craft.fill(null);
  mainInv.fill(null); cursor = null; slot = 0;
  furnaces.clear(); chests.clear(); workbenches.clear(); armor.fill(null);
  clearFishing(); cropSet.clear();   // r192：重置清作物集合
  respawnPoint = null; dead = false; sleeping = false; sleepT = 0;   // 重生点与死亡/睡觉状态一并重置
  { const dov = document.getElementById('deathOverlay'); if (dov) dov.style.display = 'none'; }
  { const sf = document.getElementById('sleepFade'); if (sf) sf.style.opacity = '0'; }
  applyDay(); relightAll(); rebuildAll(); updateHotbarDOM(); renderInv(); renderCursor(); renderBars(); renderModeButtons();
  saveStatus.textContent = '已重置：全新世界、玩家与背包已清空';
}
async function saveGame() {
  let json;
  try {
    const dirty = [];                     // 只存玩家改过的区块，其余读档时按噪声重新生成
    for (const [key, c] of CHUNKS) {
      if (!c.dirty) continue;
      const kp = key.split(',');
      dirty.push([+kp[0], +kp[1], rleEncode(c.blocks), rleEncode(c.meta)]);
    }
    const payload = {
      ver: 8, h: H, cs: CS, water: WATER_LEVEL,
      chunks: dirty,
      pos: [pos.x, pos.y, pos.z], yaw, pitch, fly, dayTicks, creative, slot,
      spawn: [SPAWN.x, SPAWN.y, SPAWN.z],
    seed: WSEED,   // r178：世界种子（读档还原，保证后续新生成区块与旧世界一致）
      hotbar: stacksToPairs(hotbar), main: stacksToPairs(mainInv), cursor: cursor ? (cursor.dur !== undefined ? [cursor.id, cursor.count, cursor.dur] : [cursor.id, cursor.count]) : null,
      xp, xpl: xpLevel,   // r216：经验/等级入档
      health, hunger, oxygen,
      items: droppedItems.map(it => [it.id, it.count, it.pos.x, it.pos.y, it.pos.z, it.vel.x, it.vel.y, it.vel.z, it.age]),
      mobs: mobs.map(m => [m.type, m.pos.x, m.pos.y, m.pos.z, m.hp, m.baby ? 1 : 0, m.growT || 0, m.eggT ?? -1, m.woolT ?? -1, m.sheared ? 1 : 0]),   // r215：幼体标记与成长计时入档；r217：产蛋/ regrow/剪毛态入档
      furnaces: [...furnaces.entries()].map(([k, f]) => [k, stacksToPairs([f.in])[0], stacksToPairs([f.fuel])[0], stacksToPairs([f.out])[0], f.burn, f.cook]),
      chests: [...chests.entries()].map(([k, arr]) => [k, stacksToPairs(arr)]),
      workbenches: [...workbenches.entries()].map(([k, arr]) => [k, stacksToPairs(arr)]),
      armor: stacksToPairs(armor),
      respawn: respawnPoint ? [respawnPoint.x, respawnPoint.z] : null,   // 睡过床记录的重生点
      ach: [...achUnlocked],                                            // 已解锁成就
      achStats: [minedTotal, placedTotal, zombieKills, sleptOnce ? 1 : 0, craftedBench ? 1 : 0],
      stats: [Math.round(distWalked), totalKills, deaths, dayTotal, eatenCount, shearedCount, screenshotCount, sleepCount, seenRain ? 1 : 0, lightningSeen ? 1 : 0, goldenEaten ? 1 : 0],
    };
    json = JSON.stringify(payload);
  } catch (e) { saveStatus.textContent = '存档失败：' + e.message; return; }
  const name = suggestedSaveName();
  try {
    await idbPut('file:' + name, json);   // 浏览器内副本按文件名存：每个存档各自一份，数量不限
    await idbPut('world', json);          // 「最近一次」副本，供没有系统文件窗口的环境回退
  } catch (e) { /* IndexedDB 不可用（隐私模式等）：跳过本地副本，继续走系统窗口/下载 */ }
  if (window.showSaveFilePicker) {                // 有系统窗口：每次都弹窗选写入位置，取消不导出
    const file = await pickSaveFile(name);
    if (!file) { saveStatus.textContent = '已取消存档（浏览器本地留了一份副本）'; return; }
    try {
      const w = await file.createWritable();
      await w.write(new Blob([json], { type: 'application/json' }));
      await w.close();
      rememberSave(file.name || name);
      bumpSaveSeq();
      saveStatus.textContent = '已存档 → ' + (file.name || name);
      return;
    } catch (e) {
      saveStatus.textContent = '写入文件失败（' + e.message + '），已存入浏览器本地并导出下载';
      downloadJson(json, name);
      rememberSave(name);
      bumpSaveSeq();
      return;
    }
  }
  downloadJson(json, name);                       // 无系统窗口（如 file:// 打开）：导出下载文件
  rememberSave(name);
  bumpSaveSeq();
  saveStatus.textContent = '已存入浏览器本地并导出 ' + name + '（可用「读取存档文件」选它）';
}
function downloadJson(json, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name || 'world.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function pickJsonFile() {
  return new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) { res(null); return; }
      f.text().then(t => res(t), () => res(null));
    };
    // 用户在文件选择框里按「取消」时部分浏览器不派发 change，只派发 cancel → 不接住的话读档会一直挂起
    inp.addEventListener('cancel', () => res(null));
    document.body.appendChild(inp);
    inp.click();
  });
}
async function loadGame() {
  let json = null, srcName = '选中的文件';   // 状态栏显示真正读到的来源，而不是可能已过期的「最近存档名」
  if (window.showOpenFilePicker) {                // 有系统窗口：每次都弹窗选读取位置
    const file = await pickOpenFile();
    if (!file) { saveStatus.textContent = '已取消读档'; return; }
    try { json = await (await file.getFile()).text(); } catch (e) { json = null; }
    if (!json) { saveStatus.textContent = '读档失败：选中的文件读不出内容'; return; }
    srcName = file.name || srcName;
    rememberSave(file.name);
  } else {                                        // 无系统窗口：浏览器本地副本 → 旧版单档 → 最后才用文件选择框
    if (lastSaveName) { json = await idbGet('file:' + lastSaveName); if (json) srcName = lastSaveName; }
    if (!json) { json = await idbGet('world'); if (json) srcName = '浏览器副本（world）'; }
    if (!json) { json = globalThis.localStorage.getItem('minicraft.save'); if (json) srcName = '旧版单档'; }
    if (!json) { json = await pickJsonFile(); if (json) srcName = '选中的文件'; }
  }
  if (!json) { saveStatus.textContent = '没有可读取的存档'; return; }
  try {
    applyPayload(JSON.parse(json));
    saveStatus.textContent = '已读档：' + srcName;
  } catch (e) { saveStatus.textContent = '读档失败：' + e.message; }
}
function applyPayload(p) {
  // bug 修复：格式不认识时必须在清世界**之前**返回——旧版先把 chunkGroups/CHUNKS 全清了才发现
  // 读出的 JSON 不是存档（比如选错了文件），当前世界被整个清空、只剩提示文字
  // r186：ver 7 及更早的档地形参数（海平面 13）与新地形不兼容，直接拒绝而不是读出残缺世界
  if (p && p.ver !== undefined && p.ver < 8) { saveStatus.textContent = '旧存档版本过旧（r186 地形重做不兼容），请开新档'; return; }
  const okWorld = p && ((p.ver >= 8 && Array.isArray(p.chunks)) || (p.w && p.d && (p.h === H || p.h === 64)));   // r169：H 加高到 96 后旧 64 高固定档也放行（下面按旧高度补空气）
  if (!okWorld) { saveStatus.textContent = '存档格式不认识，无法加载世界'; return; }
  // 世界还原：ver ≥ 8 只还原改过的区块；旧版（ver ≤ 6）是固定世界，逐格转成区块
  for (const g of chunkGroups.values()) scene.remove(g);
  chunkGroups.clear(); CHUNKS.clear(); pendingMesh.clear(); genQueue.clear(); pendingRelight.clear(); lightPendingKeys.clear(); repaintQueue = []; coInvalidate();
  preGen.clear();                              // r175：旧世界的预生成区块作废（worker 本身无状态，保留复用）
  for (const w of workerInFlight.values()) w._busy = false;
  workerInFlight.clear();
  if (p.ver >= 7) {
    for (const ent of p.chunks || []) {
      const c = { blocks: rleDecode(ent[2], CLEN), meta: rleDecode(ent[3], CLEN), sky: new Uint8Array(CLEN), src: new Uint8Array(CLEN), lights: [], dirty: true };
      CHUNKS.set(ck(ent[0], ent[1]), c);
    }
  } else if (p.w && p.d && (p.h === H || p.h === 64)) {   // r169：H 加高到 96 后旧 64 高存档仍可读取（顶部补空气）
    const oldB = b64decode(p.blocks);
    const oldM = p.ver >= 4 ? rleDecode(p.meta, p.w * p.h * p.d) : new Uint8Array(p.w * p.h * p.d);
    for (let x = 0; x < p.w; x++) for (let z = 0; z < p.d; z++) {
      const key = ck(x >> 4, z >> 4);
      let c = CHUNKS.get(key);
      if (!c) { c = { blocks: new Uint8Array(CLEN), meta: new Uint8Array(CLEN), sky: new Uint8Array(CLEN), src: new Uint8Array(CLEN), lights: [], dirty: true }; CHUNKS.set(key, c); }
      for (let y = 0; y < H; y++) {
        const o = x + z * p.w + y * p.w * p.d, i = cidx(x & 15, y, z & 15);
        c.blocks[i] = y < p.h ? oldB[o] : 0; c.meta[i] = y < p.h ? oldM[o] : 0;
      }
    }
  }
  // r190：流动水（meta>0）不在存档触发集内（waterTouched 是运行期内存）→ 读档后按 meta 重新注入活跃队列，
  // 否则读档前流动的水会「冻结」（不受支撑也不消亡、不铺张）。天然水体全是 meta=0 水源，不会被误注入。
  waterTouched.clear();
  for (const [k0, c0] of CHUNKS) {
    const p0 = k0.split(','), cx0 = +p0[0], cz0 = +p0[1];
    for (let i = 0; i < CLEN; i++) {
      if (c0.blocks[i] === WATER && c0.meta[i] > 0) waterTouched.add(wkey(cx0 * CS + (i & 15), i >> 8, cz0 * CS + ((i >> 4) & 15)));
    }
  }
  for (const k1 of waterTouched) { const p1 = k1.split(','); scheduleWater(+p1[0], +p1[1], +p1[2]); }
  pos.set(p.pos[0], p.pos[1], p.pos[2]); vel.set(0, 0, 0);
  supX = Math.floor(pos.x); supZ = Math.floor(pos.z); standY = pos.y;   // 读档后重置潜行支撑锚点
  rescanRedstone();   // r220：读档后重建红石网络（拉杆/灯集合随世界重建）
  yaw = p.yaw; pitch = p.pitch; fly = !!p.fly;
  dayTicks = p.dayTicks ?? 3000; lastDayTickBucket = -1;
  creative = !!p.creative; slot = p.slot ?? 0;
  if (p.ver >= 3) { hotbar.splice(0, 9, ...pairsToStacks(p.hotbar)); mainInv.splice(0, 27, ...pairsToStacks(p.main)); }
  else { hotbar.splice(0, 9, ...[3,4,2,5,6,7,8,9,10].map(id => ({ id, count: 16 }))); mainInv.fill(null); }
  cursor = p.cursor ? (p.cursor.length > 2 ? { id: p.cursor[0], count: p.cursor[1], dur: p.cursor[2] } : { id: p.cursor[0], count: p.cursor[1] }) : null;
  health = p.health ?? 20; hunger = p.hunger ?? 20; oxygen = p.oxygen ?? 20;
  exhaustion = 0; poisonUntil = 0; regenTick = 0; exhPayTick = 0;   // 旧存档里的 saturation 字段直接忽略（只保留饥饿值）
  respawnPoint = Array.isArray(p.respawn) ? { x: p.respawn[0], z: p.respawn[1] } : null;   // 读档还原床的重生点
  achUnlocked.clear(); if (Array.isArray(p.ach)) for (const aid of p.ach) achUnlocked.add(aid);
  { const st = Array.isArray(p.achStats) ? p.achStats : null;   // 旧存档没有成就字段 → 全部归零
    minedTotal = st ? st[0] : 0; placedTotal = st ? st[1] : 0; zombieKills = st ? st[2] : 0;
    sleptOnce = st ? !!st[3] : false; craftedBench = st ? !!st[4] : false; }
  { const stt = Array.isArray(p.stats) ? p.stats : null;         // 旧存档没有统计字段 → 全部归零
    distWalked = stt ? stt[0] : 0; totalKills = stt ? stt[1] : 0; deaths = stt ? stt[2] : 0;
    dayTotal = stt ? stt[3] : 0; eatenCount = stt ? stt[4] : 0; shearedCount = stt ? stt[5] : 0;
    screenshotCount = stt ? stt[6] : 0; sleepCount = stt ? stt[7] : 0;
    seenRain = stt ? !!stt[8] : false; lightningSeen = stt ? !!stt[9] : false; goldenEaten = stt ? !!stt[10] : false; }
  absorb = 0; zoomHeld = false; shakeT = 0;                       // 吸收黄心不跨存档（读档即清零）
  dead = false; sleeping = false; sleepT = 0;
  clearFishing();                                                 // r191 bugfix：读档/重置后清掉旧浮漂与鱼线，否则残留mesh悬空且继续白钓
  cropSet.clear();                                                 // r192：读档清作物集合
  // r205 bugfix：cropSet 是运行期内存不持久化 → 扫描还原后的区块把存量作物格（46/47）重新注入集合，
  // 否则存档里的作物读档后永久停止生长（tickCrops 只结算集合内的格）
  for (const [k0, c0] of CHUNKS) {
    const p0 = k0.split(','), cx0 = +p0[0], cz0 = +p0[1];
    for (let i = 0; i < CLEN; i++) {
      if (c0.blocks[i] === 46 || c0.blocks[i] === 47) cropSet.add((cx0 * CS + (i & 15)) + ',' + (i >> 8) + ',' + (cz0 * CS + ((i >> 4) & 15)));
    }
  }
  { const dov = document.getElementById('deathOverlay'); if (dov) dov.style.display = 'none'; }
  { const sf = document.getElementById('sleepFade'); if (sf) sf.style.opacity = '0'; }
  if (typeof p.seed === 'number') { setWorldSeed(p.seed); _shCache.clear(); }   // r178：还原世界种子
  if (Array.isArray(p.spawn)) SPAWN.set(p.spawn[0], p.spawn[1], p.spawn[2]);
  // 掉落物与生物：整个世界的状态都要还原
  for (const m of mobs) scene.remove(m.group); mobs.length = 0; clearArrows();
  for (const it of droppedItems) scene.remove(it.mesh); droppedItems.length = 0;
  clearBlockParts();
  clearDyingMobs();   // r195：重置/读档清死亡动画池
  if (Array.isArray(p.items)) for (const a of p.items) {
    const it = spawnItem(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]);
    if (it) it.age = a[8] ?? 0;
  }
  if (Array.isArray(p.mobs)) for (const a of p.mobs) {
    const m = spawnMob(a[0], a[1], a[2], a[3]);
    if (m) {
      m.hp = a[4] ?? 10; if (a[5]) makeBaby(m), m.growT = a[6] || 600;   // r215：旧档五元组读回即成年
      if (a[7] >= 0) m.eggT = a[7];   // r217：产蛋计时（-1=未设，spawn 默认随机）
      if (a[8] >= 0) m.woolT = a[8];
      if (a[9]) { m.sheared = true; if (m.torso) m.torso.scale.set(0.8, 0.78, 0.82); }
    }
  }
  xp = p.xp || 0; xpLevel = p.xpl || 0; updateXpDOM();   // r216：经验/等级还原（旧档缺省 0）
  // ver 6：熔炉 / 箱子 / 工作台内容与穿戴装备还原
  furnaces.clear(); chests.clear(); workbenches.clear();
  if (p.ver >= 6) {
    if (Array.isArray(p.furnaces)) for (const [k, inS, fuelS, outS, burn, cook] of p.furnaces) {
      furnaces.set(k, { in: inS ? { id: inS[0], count: inS[1] } : null, fuel: fuelS ? { id: fuelS[0], count: fuelS[1] } : null, out: outS ? { id: outS[0], count: outS[1] } : null, burn: burn || 0, cook: cook || 0 });
    }
    if (Array.isArray(p.chests)) for (const [k, arr] of p.chests) chests.set(k, pairsToStacks(arr));
    if (Array.isArray(p.workbenches)) for (const [k, arr] of p.workbenches) workbenches.set(k, pairsToStacks(arr));
    if (Array.isArray(p.armor)) armor.splice(0, 4, ...pairsToStacks(p.armor));
    else armor.fill(null);
    if (furnaceOpen) renderFurnaceUI();
    if (chestOpen) renderChestUI();
    if (wbOpenFlag) renderWorkbenchUI();
    renderInv();
  } else armor.fill(null);
  renderModeButtons();
  applyDay();
  ensureChunks(pos.x, pos.z);   // 读档后按玩家位置重建周围区块（未改的部分重新按噪声生成）
  relightAll();                 // 先重算光照，再建网格（光照是逐顶点烘焙的）
  rebuildAll();                 // 方块数据变了：必须重建区块网格（读档后世界才会正确显示）
  updateHotbarDOM(); renderInv(); renderCursor(); renderBars();
}

// ---------- 输入 ----------
const keys = {};
let lockChangedAt = 0;             // 指针锁定状态变化的时刻：变化后短时间内浏览器可能补发累积的巨大 movement 值
document.addEventListener('pointerlockchange', () => {
  lockChangedAt = performance.now();
  if (dead || sleeping) { started = true; overlay.style.display = 'none'; return; }   // 死亡/睡觉时不弹暂停菜单
  const locked = document.pointerLockElement === document.getElementById('game');
  const anyUI = invOpenFlag || wbOpenFlag || furnaceOpen || chestOpen || recipeOpenFlag;
  started = locked || anyUI;      // 打开背包/工作台/熔炉/箱子/配方时世界继续运行（原版），关闭后能重新锁回指针
  if (started) everInWorld = true;   // r231：进过世界标记（BGM 情境判定用）
  overlay.style.display = locked || anyUI ? 'none' : 'flex';
  document.getElementById('ovTitle').textContent = locked ? '' : '已暂停 · MiniCraft';
  if (!locked) { Object.keys(keys).forEach(k => keys[k] = false); sprintTapped = false; sneak = false; }
  // 注意：这里绝不反向 requestPointerLock / 重开背包（否则与 hideInv 形成死循环）
});
document.getElementById('startBtn').addEventListener('click', () => { uiSound.click(); document.getElementById('game').requestPointerLock(); });
document.getElementById('saveBtn').addEventListener('click', () => { uiSound.click(); saveGame(); });
document.getElementById('loadBtn').addEventListener('click', () => { uiSound.click(); loadGame(); });
document.getElementById('dayBtn').addEventListener('click', () => { uiSound.click(); setDay(sunElev() <= 0); });
{   // 暂停菜单时间滑条：0..24000 对应一天，拖动即时改变昼夜
  const ts = document.getElementById('timeSlider');
  if (ts) ts.addEventListener('input', () => { dayTicks = +ts.value % 24000; lastDayTickBucket = -1; applyDay(); const tl = document.getElementById('timeLabel'); if (tl) tl.textContent = '时间 ' + fmtClock(dayTicks); });   // r169 bugfix：拖动滑条时同步更新时间标签（原 applyDay 在 activeElement===ts 时跳过 → 标签冻结）
}
document.getElementById('resetBtn').addEventListener('click', () => {
  uiSound.click();
  if (!confirm('重置游戏？将重新生成世界并清空背包、生物与掉落物。')) return;
  resetGame();
});
modeSurvivalBtn.addEventListener('click', () => { uiSound.click(); setMode(false); });
modeCreativeBtn.addEventListener('click', () => { uiSound.click(); setMode(true); });

const gameEl = document.getElementById('game');
gameEl.addEventListener('mousedown', e => {
  if (dead || sleeping) return;                               // 死亡画面 / 睡觉期间不挖掘、不放置
  if (invOpenFlag || wbOpenFlag || furnaceOpen || chestOpen || recipeOpenFlag || settingsOpenFlag || statsOpenFlag) return;   // 界面打开时不挖掘/放置
  if (!started) {                               // 解锁后点画面即可继续（ESC 暂停后也可用）
    if (overlay.style.display === 'none') gameEl.requestPointerLock();
    return;
  }
  e.preventDefault();
  if (e.button === 0) { mouseHeld = true; startMine(); }
  else if (e.button === 1) {                              // 中键：创造模式直接取指向的方块（生存模式无效）
    if (!creative) return;
    const hit = ray();
    if (!hit || hit.id === AIR || hit.id === WATER || hit.id === 12) return;
    if (!addItem(hit.id, 1)) spawnItem(hit.id, 1, pos.x, pos.y + 0.7, pos.z, 0, 1.2, 0);   // 装不下 → 掉在地上
    uiSound.pick(); updateHotbarDOM();
    if (invOpenFlag) renderInv();
    return;
  }
  else if (e.button === 2) {
    const held = hotbar[slot];
    if (held && ITEMS[held.id] && ITEMS[held.id].food) { eatSelected(); return; }   // 手持食物：右键吃
    if (tryShearMob()) return;                                  // 手持剪刀右键羊：剪羊毛
    if (tryBreedMob()) return;                                  // r215 手持小麦右键被动动物：求爱/幼体加速
    const hit = ray();
    if (hit && hit.id === 26 && toggleDoorAt(hit.x, hit.y, hit.z)) return;
    if (hit && hit.id === 73 && useComposter(hit.x, hit.y, hit.z)) return;   // r219：右键堆肥桶
    if (hit && hit.id === 82 && useFlowerPot(hit.x, hit.y, hit.z)) return;   // r223：右键花盆——栽种/取回花
    if (hit && hit.id === 75) { leverToggle(hit.x, hit.y, hit.z); return; }   // r220：右键拉杆 toggle
    if (hit && hit.id === 31) { openWorkbench(hit.x, hit.y, hit.z); return; }   // 右键打开工作台
    if (hit && (hit.id === 32 || hit.id === 70 || hit.id === 71)) { openFurnace(hit.x, hit.y, hit.z); return; }     // 右键打开熔炉/烟熏炉/高炉（r218）
    if (hit && hit.id === 33) { openChest(hit.x, hit.y, hit.z); return; }       // 右键打开箱子
    if (hit && hit.id === 37) { sleepAtBed(hit.x, hit.y, hit.z); return; }       // 右键床：夜晚睡觉并记录重生点
    // r190：桶交互（原版语义补完——此前 136/137/138 只有名字和图标、没有任何处理器，是死物品）：
    // 空桶右键舀水/岩浆：ray() 跳过水/岩浆（非固体），故用视线步进单独找液体格；舀满换成对应桶。
    // 水/岩浆桶右键放置：目标格规则同 tryPlace（水面/花草替换或贴面邻格、不能放进自己身体）。
    if (held && (held.id === 136 || held.id === 137 || held.id === 138)) {
      if (held.id === 136) {
        const dir = new V3(0, 0, -1).applyEuler(camera.rotation);
        for (let t = 0.2; t <= 5; t += 0.1) {
          const lx = Math.floor(camera.position.x + dir.x * t), ly = Math.floor(camera.position.y + dir.y * t), lz = Math.floor(camera.position.z + dir.z * t);
          const lid = get(lx, ly, lz);
          if (lid === WATER || lid === 50) {
            setBlock(lx, ly, lz, AIR, 0);                       // setBlock 钩子自动标记水触发/消亡链
            hotbar[slot] = { id: lid === WATER ? 137 : 138, count: 1 };
            uiSound.place(); updateHotbarDOM(); if (invOpenFlag) renderInv();
            return;
          }
          if (lid !== AIR && BLOCKS[lid] && isSolid(lid)) break;   // 被实体挡住 → 5 格内无液体
        }
      } else if (hit && hit.axis) {
        let bx2, by2, bz2;
        if (hit.id === WATER || hit.id === 38 || hit.id === 39 || hit.id === 40) { bx2 = hit.x; by2 = hit.y; bz2 = hit.z; }
        else { bx2 = hit.x - hit.axis[0]; by2 = hit.y - hit.axis[1]; bz2 = hit.z - hit.axis[2]; }
        const cur2 = get(bx2, by2, bz2);
        const lavaBucket = held.id === 138;
        // r213：水桶浇岩浆源→黑曜石/流动岩浆→圆石；岩浆桶倒水同理（产物按水 meta）
        if (!lavaBucket && cur2 === 50) {
          waterLavaReact(bx2, by2, bz2, 'water');
          hotbar[slot] = { id: 136, count: 1 }; uiSound.place(); updateHotbarDOM(); if (invOpenFlag) renderInv(); return;
        }
        if (cur2 !== AIR && cur2 !== WATER && cur2 !== 38 && cur2 !== 39 && cur2 !== 40) return;
        if (bx2 < pos.x + PW && bx2 + 1 > pos.x - PW && by2 < pos.y + PH && by2 + 1 > pos.y && bz2 < pos.z + PW && bz2 + 1 > pos.z - PW) return;
        if (lavaBucket && cur2 === WATER) waterLavaReact(bx2, by2, bz2, 'lava');
        else setBlock(bx2, by2, bz2, held.id === 137 ? WATER : 50, 0);
        hotbar[slot] = { id: 136, count: 1 };
        uiSound.place(); updateHotbarDOM(); if (invOpenFlag) renderInv();
        return;
      }
    }
    // r207：打火石右键 TNT 点燃（原版：打火石点燃、不消耗耐久）；骨粉右键作物/草加速生长
    if (hit && held && held.id === 125 && hit.id === 69) {   // r208：点燃消耗耐久 1，磨损坏则清槽（原版耐久 64）
      primeTnt(hit.x, hit.y, hit.z);
      const hs2 = hotbar[slot];
      if (hs2 && maxDur(hs2.id) && wearTool(hs2, 1)) { hotbar[slot] = null; updateHotbarDOM(); if (invOpenFlag) renderInv(); }
      uiSound.click(); return;
    }
    if (hit && held && held.id === 143 && useBoneMealAt(hit.x, hit.y, hit.z)) {
      hotbar[slot].count -= 1; if (hotbar[slot].count <= 0) hotbar[slot] = null;
      uiSound.place(); updateHotbarDOM(); if (invOpenFlag) renderInv();
      return;
    }
    const ht2 = heldTool();
    if (ht2 && ht2.kind === 'hoe' && hit && (hit.id === 1 || hit.id === 2) && get(hit.x, hit.y + 1, hit.z) === AIR) {   // r171 锄头右键草/泥→耕地
      setBlock(hit.x, hit.y, hit.z, 45, 0); uiSound.place(); return;
    }
    if (held && held.id === 120 && hit && hit.id === 45 && get(hit.x, hit.y + 1, hit.z) === AIR) {   // r192 农业：种子右键耕地→种小麦幼苗（原版种子只能种耕地）
      setBlock(hit.x, hit.y + 1, hit.z, 46, 0); cropSet.add(hit.x + ',' + (hit.y + 1) + ',' + hit.z);   // r192 键=作物格（tickCrops 按作物格结算）
      hotbar[slot].count -= 1; if (hotbar[slot].count <= 0) hotbar[slot] = null;
      uiSound.place(); updateHotbarDOM(); if (invOpenFlag) renderInv(); return;
    }
    if (ht2 && ht2.kind === 'rod') { castFishing(); return; }                    // r171 钓鱼竿右键抛竿/收竿
    tryPlace();
  }
});
document.addEventListener('mousemove', e => {
  cursorPX = e.clientX; cursorPY = e.clientY;   // 记录鼠标位置：拿起物品时光标图标立刻跟到手边
  if (!started) return;
  if (invOpenFlag || wbOpenFlag || furnaceOpen || chestOpen || recipeOpenFlag || settingsOpenFlag || statsOpenFlag) return;   // 界面打开时鼠标用于点格子，不转动视角
  // 偶发「视角莫名抽动」根因：指针锁定失去/重获（点界面、切标签页、鼠标移出画面）时浏览器会补发一个
  // 累积的巨大 movement 值，一帧内把视角甩到另一个方向。只在锁定刚变化的短窗口内丢弃这种尖峰，
  // 正常（含玩家快速甩鼠标）的移动量照常生效。
  const mx = e.movementX || 0, my = e.movementY || 0;
  if (Math.abs(mx) > 600 || Math.abs(my) > 600) return;   // 单帧不可能这么大：一定是异常补发
  if (performance.now() - lockChangedAt < 120 && (Math.abs(mx) > 150 || Math.abs(my) > 150)) return;
  yaw -= mx * 0.0022 * settings.sens;   // 灵敏度倍率（设置面板 0.4~2.5）
  pitch = clamp(pitch - my * 0.0022 * settings.sens, -1.53, 1.53);
});
document.addEventListener('wheel', e => { if (started && !(invOpenFlag || wbOpenFlag || furnaceOpen || chestOpen || recipeOpenFlag || achPanelOpenFlag || settingsOpenFlag || statsOpenFlag)) selectSlot(slot + (e.deltaY > 0 ? 1 : -1)); });   // r169 bugfix：任意面板打开时不切换快捷栏（原缺熔炉/箱子/工作台/配方/成就面板守卫）
document.addEventListener('mouseup', () => { dragEnd(); mouseHeld = false; });   // 拖拽分配在经过每格时就完成，松开只收尾；松开左键 → 挖掘进度清零

let invOpenFlag = false;
function openInv() {
  invOpenFlag = true;
  invOverlay.style.display = 'flex';
  overlay.style.display = 'none';               // 背包打开时不显示暂停菜单
  renderInv();
  uiSound.open();
  document.exitPointerLock();
}
function hideInv(requestLock) {
  invOpenFlag = false;
  invOverlay.style.display = 'none';
  uiSound.close();
  returnGridContents(craft);                        // 背包合成格剩余材料自动回背包
  // r201 bug 修：关背包时光标物品回背包（放不下才掉地上）——旧实现让物品「留在光标」，UI 一关就进 limbo 看不见也拿不回
  if (cursor) { if (!addItem(cursor.id, cursor.count)) dropStack(cursor); cursor = null; renderCursor(); }
  Object.keys(keys).forEach(k => keys[k] = false);   // 关闭背包时清空所有按住键
  sprintTapped = false; sneak = false; dragSlots = null;
  if (requestLock) document.getElementById('game').requestPointerLock();
}
function closeInv() { hideInv(true); }
document.getElementById('invCloseBtn').addEventListener('click', closeInv);
document.getElementById('respawnBtn').addEventListener('click', () => { uiSound.click(); respawn(); });
for (const b of document.querySelectorAll('#creativeTabs .ctab')) {
  b.addEventListener('click', () => {
    creativeTab = b.dataset.tab;
    for (const o of document.querySelectorAll('#creativeTabs .ctab')) o.classList.toggle('on', o === b);
    renderInv(); uiSound.click();
  });
}
document.getElementById('creativeSearch').addEventListener('input', (e) => { creativeQuery = e.target.value; renderInv(); });
// 创造物品栏销毁格：左键销毁光标整组、右键每次销毁 1 个（生存模式整组隐藏）
{
  const trashEl = document.getElementById('trashSlot');
  if (trashEl) {
    trashEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!cursor) return;
      const nm = itemName(cursor.id), n = cursor.count;
      cursor = null; uiSound.click(); toast('已销毁 ' + nm + ' ×' + n);
      renderCursor(); refreshInvUI();
    });
    trashEl.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!cursor) return;
      cursor.count--; if (cursor.count <= 0) cursor = null;
      uiSound.click(); renderCursor(); refreshInvUI();
    });
  }
}
document.getElementById('wbCloseBtn').addEventListener('click', () => { uiSound.close(); closeWorkbench(); });
document.getElementById('furnaceCloseBtn').addEventListener('click', () => { uiSound.close(); closeFurnace(); });
document.getElementById('chestCloseBtn').addEventListener('click', () => { uiSound.close(); closeChest(); });
document.getElementById('recipeCloseBtn').addEventListener('click', closeRecipe);
document.getElementById('recipeBtn').addEventListener('click', () => { uiSound.click(); openRecipeBook(); });
document.getElementById('achBtn').addEventListener('click', () => { uiSound.click(); toggleAchPanel(); });
document.getElementById('achCloseBtn').addEventListener('click', () => { uiSound.click(); closeAchPanel(); });
// 工作台里也能查配方：打开配方界面（关闭后回到工作台，见 closeRecipe）
document.getElementById('wbRecipeBtn').addEventListener('click', () => { uiSound.click(); openRecipeBook(); });
invOverlay.addEventListener('mousedown', e => {   // 点背包外的空白区域：丢弃光标物品（原版）
  if (e.button !== 0 || !cursor) return;
  // 按钮（关闭背包、创造标签页）与搜索框里的点击不是「点空白」，否则关界面时会把光标物品丢到地上
  if (e.target.closest && (e.target.closest('.slot') || e.target.closest('button') || e.target.closest('input') || e.target.closest('#trashSlot'))) return;   // r169 bugfix：销毁格排除出「点空白丢弃」判定（原落到 dropStack 丢到地上，销毁格自身 click 见空光标返回=物品永不销毁）
  dropStack(cursor); cursor = null; renderCursor();
});
// 光标物品跟随鼠标：背包、工作台、熔炉、箱子、配方查询面板都要跟（原来只跟背包，导致「点了没法放」的观感）
for (const ov of [invOverlay, wbOverlay, furnaceOverlay, chestOverlay, document.getElementById('recipeOverlay')]) {
  if (!ov) continue;
  ov.addEventListener('mousemove', e => {
    cursorPX = e.clientX; cursorPY = e.clientY;
    cursorEl.style.left = (e.clientX + 10) + 'px';
    cursorEl.style.top = (e.clientY + 12) + 'px';
  });
  ov.addEventListener('mousedown', e => {         // 点面板空白处：丢弃光标物品（与背包一致）
    if (e.button !== 0 || !cursor) return;
    if (e.target.closest && (e.target.closest('.slot') || e.target.closest('button') || e.target.closest('input') || e.target.closest('#trashSlot'))) return;   // r169 bugfix：销毁格不触发丢弃
    dropStack(cursor); cursor = null; renderCursor();
  });
  ov.addEventListener('contextmenu', e => e.preventDefault());   // 面板里右键一律用原版语义，不弹浏览器菜单
}
gameEl.addEventListener('contextmenu', e => e.preventDefault());   // 画布上右键是「放置/开门」，不能弹浏览器菜单
function dropStack(s) {
  // 丢出为世界掉落物实体：受重力、落地后玩家靠近才拾回（不会立刻吸回）
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  spawnItem(s.id, s.count, pos.x + fx * 1.1, pos.y + 0.7, pos.z + fz * 1.1, fx * 0.7, 1.4, fz * 0.7);
  uiSound.drop();
}
function dropOne() {                                    // Q：丢 1 个（光标优先，否则当前快捷栏槽）
  const s = cursor || hotbar[slot];
  if (!s) return;
  const fromCursor = !!cursor;
  spawnItem(s.id, 1, pos.x - Math.sin(yaw) * 1.1, pos.y + 0.7, pos.z - Math.cos(yaw) * 1.1, -Math.sin(yaw) * 0.7, 1.4, -Math.cos(yaw) * 0.7);
  uiSound.drop();
  if (fromCursor) { cursor.count--; if (cursor.count <= 0) cursor = null; renderCursor(); }
  else { s.count--; if (s.count <= 0) hotbar[slot] = null; updateHotbarDOM(); }
  if (invOpenFlag) renderInv();
}
function dropHotbarStack() {                           // Ctrl+Q：整组丢出当前快捷栏槽
  const s = hotbar[slot];
  if (!s) return;
  hotbar[slot] = null;
  dropStack(s);
  updateHotbarDOM();
  if (invOpenFlag) renderInv();
}

document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.code === 'KeyS') { e.preventDefault(); saveGame(); return; }
  if (e.ctrlKey && e.code === 'KeyL') { e.preventDefault(); loadGame(); return; }
  // bug 修复：在「存档名」输入框里打字时，按键不该触发游戏快捷键——
  // 旧版打 "test"/"night" 里的 T 会直接切换昼夜、数字键会改快捷栏选中、Esc 会直接关暂停菜单
  const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
  if (typing) { if (e.code === 'Escape') e.target.blur(); return; }
  keys[e.code] = true;
  if (e.repeat) return;
  if (dead || sleeping) return;               // 死亡画面 / 睡觉期间不响应键盘（重生用按钮点击）
  if (e.code.startsWith('Digit')) selectSlot(+e.code.slice(5) - 1);
  if (e.code === 'KeyT') setDay(sunElev() <= 0);            // 切换：白天↔夜晚
  if (e.code === 'Escape') {                    // 界面优先关闭：设置/统计 → 成就 → 配方 → 工作台 → 熔炉 → 箱子 → 背包 → 暂停菜单
    if (settingsOpenFlag) { closeSettingsPanel(); return; }
    if (statsOpenFlag) { closeStatsPanel(); return; }
    if (achPanelOpenFlag) { closeAchPanel(); return; }
    if (recipeOpenFlag) { closeRecipe(); return; }
    if (wbOpenFlag) { closeWorkbench(); return; }
    if (furnaceOpen) { closeFurnace(); return; }
    if (chestOpen) { closeChest(); return; }
    if (invOpenFlag) { hideInv(true); return; }
    if (overlay.style.display !== 'none') { uiSound.click(); overlay.style.display = 'none'; gameEl.requestPointerLock(); return; }
    overlay.style.display = 'flex'; document.exitPointerLock(); uiSound.click(); return;
  }
  if (e.code === 'KeyE') {                          // E：界面优先关闭（配方→工作台→熔炉→箱子→背包），否则开背包
    if (recipeOpenFlag) { closeRecipe(); return; }
    if (wbOpenFlag) { closeWorkbench(); return; }
    if (furnaceOpen) { closeFurnace(); return; }
    if (chestOpen) { closeChest(); return; }
    if (invOpenFlag) { closeInv(); return; }
    if (started) openInv();
    return;
  }
  if (e.code === 'KeyQ' && started) { if (e.ctrlKey) dropHotbarStack(); else dropOne(); return; }
  if (e.code === 'F3') { e.preventDefault(); debugOn = !debugOn; if (debugEl) debugEl.style.display = debugOn ? 'block' : 'none'; if (debugOn) updateDebugPanel(); uiSound.click(); return; }   // F3：调试信息
  if (e.code === 'F2') { e.preventDefault(); takeScreenshot(); return; }              // F2：截图（原版式，下载 PNG）
  if (e.code === 'F11') { e.preventDefault(); toggleFullscreen(); return; }           // F11：切换全屏
  if (e.code === 'KeyC') { zoomHeld = true; }                                          // 按住 C：缩放视野（keyup 解除）
  if (e.code === 'KeyL' && started) { toggleAchPanel(); return; }                                                                    // L：成就面板
  if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') sneak = true;
  const now = performance.now();
  if (e.code === 'KeyW' || e.code === 'ArrowUp') {                    // 双击 W = 疾跑（原版）
    if (now - lastForwardPress < 300) { sprintTapped = true; lastForwardPress = -1e9; }
    else lastForwardPress = now;
  }
  if (e.code === 'Space') {                                           // 双击空格 = 切换飞行
    if (invOpenFlag) return;
    if (now - lastSpacePress < 300) { if (creative) { fly = !fly; vel.y = 0; peakY = pos.y; } lastSpacePress = -1e9; }
    else lastSpacePress = now;
  }
});
document.addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') sprintTapped = false;
  if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') sneak = false;
  if (e.code === 'KeyC') zoomHeld = false;
});
function eatSelected() {
  const s = hotbar[slot];
  if (!s || !ITEMS[s.id] || !ITEMS[s.id].food) return false;      // 非食物：不吃（交给放置逻辑）
  const it = ITEMS[s.id];
  if (it.golden) {                                                // 金苹果：+4 生命 +4 吸收黄心，满饥饿也能吃（原版式）
    health = Math.min(20, health + 4);
    absorb = Math.min(8, absorb + 4);
    goldenEaten = true;                                          // 成就「金贵」
  } else if (hunger >= 20) { toast('饥饿值已满，不能再吃'); uiSound.click(); return false; }   // 满时不能进食
  hunger = Math.min(20, hunger + it.food);
  eatenCount++;   // 统计：累计进食次数（成就「美食家」用）
  // 只有一个饥饿值：吃饭不重置 exhaustion（消耗速度只由动作决定），也不存在饱和度储备
  if (it.poison && Math.random() < 0.3) { poisonUntil = performance.now() + 4000; poisonTick = 0; }  // 生鸡肉 30% 中毒（首跳立即：poisonTick=0 使第一秒内即扣血，与回归断言一致）
  if (!creative) { s.count -= 1; if (s.count <= 0) hotbar[slot] = null; }   // 创造模式食物也不消耗
  uiSound.eat();
  updateHotbarDOM(); renderBars();
  return true;
}
// 失焦处理：清按键；设置开启「失焦自动暂停」时直接弹出暂停菜单（死亡/睡觉/已有面板打开时不弹）
function handleBlur() {
  Object.keys(keys).forEach(k => keys[k] = false); sprintTapped = false; sneak = false;
  if (settings.autopause && started && !dead && !sleeping &&
      overlay.style.display === 'none' && !invOpenFlag && !wbOpenFlag && !furnaceOpen && !chestOpen && !recipeOpenFlag && !achPanelOpenFlag) {
    overlay.style.display = 'flex';
    document.exitPointerLock();
  }
}
window.addEventListener('blur', handleBlur);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1000);
camera.rotation.order = 'YXZ';   // 先偏航后俯仰（绕自身 X 轴），避免 XYZ 顺序造成俯仰反转/滚转
const renderer = new THREE.WebGLRenderer({ canvas: gameEl, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * settings.res * autoResScale);   // r172/r180：基准 min(dpr,1.5) × 设置缩放 × 自适应缩放
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;   // 手持视图分两趟渲染：每帧手动 clear
// r172：集中应用与性能相关的渲染设置（分辨率 / 云），设置面板改动或初始化时调用。
// 注意：rainMesh/snowMesh 在更下方才声明（TDZ），粒子可见性由 applyWeather 按 settings.particles 把关，这里不引用。
function applyPerfSettings() {
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * settings.res * autoResScale);
  renderer.setSize(innerWidth, innerHeight);
  clouds.visible = settings.clouds;
}
applyPerfSettings();

// ---------- 第一人称手持视图（独立场景+相机，主场景之后清深度再渲染） ----------
const handScene = new THREE.Scene();
const handCam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 10);
// 手臂以「肩」为轴心（轴心在屏幕右下角外），挥动时整条前臂绕肩摆，不会再露出悬空的后半截
const armGroup = new THREE.Group();
handScene.add(armGroup);
const sleeveMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.6), new THREE.MeshBasicMaterial({ color: 0x3a5f8a }));
sleeveMesh.position.set(0, 0.02, 0.12);          // 上臂：后端探出屏幕右下角（不可见），看起来接着身体
armGroup.add(sleeveMesh);
const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.62), new THREE.MeshBasicMaterial({ color: 0xc8956c }));
armMesh.position.set(0, 0, -0.42);               // 前臂
armGroup.add(armMesh);
const handItem = new THREE.Group();
handItem.position.set(-0.02, 0.24, -0.86);
armGroup.add(handItem);
armGroup.position.set(0.72, -0.85, -0.6);        // 肩点：屏幕右下角外
armGroup.rotation.set(-0.15, -0.1, 0.06);        // 手朝外（rotation.y 为负 = 指尖偏向屏幕右侧）
let swingT = -1, lastHandId = -2, handMesh = null;
const HAND_FLAT = new Set(['torch', 'door', 'bed', 'slab', 'stairs', 'plant', 'cactus', 'fence']);   // 手持改平面 2D 图标的形状（原版手持样式，杜绝六面错位）
let handFlat = false;
function buildHandMesh(id) {
  const tile = itemTile(id);
  const def = BLOCKS[id];
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
  const setUV = (geo, t) => {
    const u0 = t / NTILE, u1 = (t + 1) / NTILE, uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), uv.getY(i));
    return geo;
  };
  handFlat = !def || HAND_FLAT.has(def.shape);
  if (handFlat) {
    // 不规则方块（火把/门/床/半砖/楼梯/植物/仙人掌/栅栏）与物品：平面 2D 图标（原版手持样式）
    const m = new THREE.Mesh(setUV(new THREE.PlaneGeometry(0.7, 0.7), tile), mat);
    m.rotation.set(0, 0.42, 0);   // 只偏航不俯仰/滚转：图标不扁不斜
    return m;
  }

  if (def && def.front) {
    // 熔炉等多面方块手持：立方体逐面 UV（+x,-x,+y,-y,+z,-z），正面=炉口、顶=炉顶
    const mats = [def.side ?? def.tile, def.side ?? def.tile, def.top ?? def.tile, def.top ?? def.tile, def.front, def.side ?? def.tile];
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const uv = geo.attributes.uv;
    for (let f = 0; f < 6; f++) {
      const u0 = mats[f] / NTILE, u1 = (mats[f] + 1) / NTILE;
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), uv.getY(i));
    }
    const m = new THREE.Mesh(geo, mat);
    m.rotation.set(0.18, 0.62, 0);
    return m;
  }
  if (def) {
    // 普通方块手持：立方体 + 顶/侧/底分面 UV（原木等不再六面同贴）
    const mats = [tileOf(def, 'side'), tileOf(def, 'side'), tileOf(def, 'top'), tileOf(def, 'bottom'), tileOf(def, 'side'), tileOf(def, 'side')];
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const uv = geo.attributes.uv;
    for (let f = 0; f < 6; f++) {
      const u0 = mats[f] / NTILE, u1 = (mats[f] + 1) / NTILE;
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), uv.getY(i));
    }
    const m = new THREE.Mesh(geo, mat);
    m.rotation.set(0.18, 0.62, 0);
    return m;
  }
  // 物品（工具/食物等）：同样平面 2D 图标
  const m = new THREE.Mesh(setUV(new THREE.PlaneGeometry(0.7, 0.7), tile), mat);
  m.rotation.set(0, 0.42, 0);
  return m;
}
function updateHandItem() {
  const s = hotbar[slot];
  const id = s ? s.id : 0;
  if (id === lastHandId) return;
  lastHandId = id;
  if (handMesh) { handItem.remove(handMesh); handMesh = null; }
  if (id) { handMesh = buildHandMesh(id); handItem.add(handMesh); }
}
function updateHandView(dt) {
  updateHandItem();
  if (started && !dead && !sleeping) {
    if (mouseHeld) { if (swingT < 0) swingT = 0; swingT = (swingT + dt / 0.42) % 1; }          // 按住左键：持续挥动（挖掘/攻击）
    else if (swingT >= 0) { swingT += dt / 0.3; if (swingT >= 1) swingT = -1; }                 // 放置等：单次挥完收回
  } else swingT = -1;
  const sw = swingT >= 0 ? Math.sin(Math.min(1, swingT) * Math.PI) : 0;
  armGroup.rotation.x = -0.15 - sw * 0.55;        // 绕肩轴心摆动（幅度收敛，物品保持在屏幕内）
  armGroup.rotation.z = 0.06 + sw * 0.18;
  armGroup.position.y = -0.85 + sw * 0.10;
  armGroup.position.z = -0.6 - sw * 0.15;
}
addEventListener('resize', () => { handCam.aspect = innerWidth / innerHeight; handCam.updateProjectionMatrix(); });

// ---------- 天气：雨 / 雪 / 闪电 ----------
const RAIN_N = 700, SNOW_N = 500, WEATHER_R = 22;
let weatherT = 80, weatherClock = 0;
let lightningT = 0, lightningFlashT = 0;           // 雨天闪电：倒计时与白闪剩余时间
let rainMesh = null, snowMesh = null, rainPos = null, snowPos = null;
function resetRainDrop(arr, i, cx, cy, cz) {
  const x = cx + (Math.random() - 0.5) * WEATHER_R * 2, z = cz + (Math.random() - 0.5) * WEATHER_R * 2;
  const y = cy + 6 + Math.random() * 14;
  arr[i * 6] = x; arr[i * 6 + 1] = y; arr[i * 6 + 2] = z;
  arr[i * 6 + 3] = x; arr[i * 6 + 4] = y - 0.55; arr[i * 6 + 5] = z;   // 线段下端 → 雨丝
}
function resetSnowDrop(arr, i, cx, cy, cz) {
  arr[i * 3] = cx + (Math.random() - 0.5) * WEATHER_R * 2;
  arr[i * 3 + 1] = cy + 4 + Math.random() * 14;
  arr[i * 3 + 2] = cz + (Math.random() - 0.5) * WEATHER_R * 2;
}
function initPrecip() {
  rainPos = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) resetRainDrop(rainPos, i, pos.x, pos.y, pos.z);
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  rainMesh = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9db8d8, transparent: true, opacity: 0.45 }));
  rainMesh.frustumCulled = false; rainMesh.visible = false; scene.add(rainMesh);
  snowPos = new Float32Array(SNOW_N * 3);
  for (let i = 0; i < SNOW_N; i++) resetSnowDrop(snowPos, i, pos.x, pos.y, pos.z);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowMesh = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xf4f8ff, size: 0.14, transparent: true, opacity: 0.9 }));
  snowMesh.frustumCulled = false; snowMesh.visible = false; scene.add(snowMesh);
}
function applyWeather() {
  const wet = weather === 'rain' || weather === 'storm';
  if (rainMesh) rainMesh.visible = settings.particles && wet;       // r172：粒子开关（关掉省 draw call / 顶点更新）
  if (snowMesh) snowMesh.visible = settings.particles && weather === 'snow';
  setRainSound(wet);
  const wt = document.getElementById('weatherTint');       // 雨天氛围：压暗罩层（HUD z10 之下，只暗世界不暗界面）
  if (wt) {
    wt.style.display = weather === 'clear' ? 'none' : 'block';
    wt.style.background = weather === 'storm' ? 'rgba(8, 12, 26, .4)' : weather === 'rain' ? 'rgba(10, 16, 32, .26)' : weather === 'snow' ? 'rgba(200, 210, 226, .10)' : 'transparent';
  }
  syncWeatherBtns();
}
function syncWeatherBtns() {
  for (const pair of [['weatherClear', 'clear'], ['weatherRain', 'rain'], ['weatherStorm', 'storm']]) {
    const el = document.getElementById(pair[0]); if (el) el.classList.toggle('active', pair[1] === weather);
  }
}
let rainSrc = null, rainGain = null;
function setRainSound(on) {                       // 循环白噪声经带通 = 雨声嘶嘶（桩件环境失败则静默）
  const a = audio(); if (!a) return;
  try {
    if (on && !rainSrc) {
      rainSrc = a.createBufferSource();
      rainSrc.buffer = noiseBuf; rainSrc.loop = true;
      // 雨声 ≈ 宽带白噪声削掉低频轰鸣（highpass）再削掉刺耳高频（lowpass），比单纯低通更像雨
      const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420;
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      rainGain = a.createGain(); rainGain.gain.value = 0.0001;
      rainSrc.connect(hp); hp.connect(lp); lp.connect(rainGain); rainGain.connect(masterGain || a.destination);
      rainSrc.start();
      rainGain.gain.linearRampToValueAtTime(0.035, a.currentTime + 1.5);
    } else if (!on && rainSrc) {
      const s = rainSrc, g = rainGain; rainSrc = null; rainGain = null;
      if (g) { g.gain.linearRampToValueAtTime(0.0001, a.currentTime + 0.8); setTimeout(() => { try { s.stop(); } catch (e) {} }, 900); }
    }
  } catch (e) { rainSrc = null; rainGain = null; }
}
function triggerLightning() {                    // 闪电：全屏白闪 + 0.3~1.2 秒延迟的低频雷声（成就「雷霆之怒」）
  lightningSeen = true;
  lightningFlashT = 0.4;
  // r205 原版化：落点附近 3.5 格内生物受 5 伤 + 击退 + 闪红（原版闪电对生物近似秒杀，这里取温和值）
  const lx2 = pos.x + (Math.random() * 16 - 8), lz2 = pos.z + (Math.random() * 16 - 8);
  for (const m of mobs) {
    const ld = Math.hypot(m.pos.x - lx2, m.pos.z - lz2);
    if (ld < 3.5) {
      m.hp -= 5; m.flashT = 0.5; mobTint(m, true);
      const lk = ld || 1;
      m.vel.x += (m.pos.x - lx2) / lk * 3; m.vel.z += (m.pos.z - lz2) / lk * 3;
      if (m.hp <= 0) startMobDeath(m);
    }
  }
  const el = document.getElementById('lightningFlash');
  if (el) el.style.opacity = '0.85';
  try {
    setTimeout(() => { burst(1.4, 320, 45, 0.5); blip(52, 1.1, 'sine', 0.28, 30); }, 300 + Math.random() * 900);
  } catch (e) { /* 桩件环境无 setTimeout → 静默 */ }
}
function updateWeatherFx(dt) {
  weatherClock += dt;
  if (started) {
    weatherT -= dt;
    if (weatherT <= 0) {                         // 每 70~180 秒换一次天气；雪原更常下雪
      weatherT = 70 + Math.random() * 110;
      const r = Math.random();
      const snowy = biomeAt(Math.floor(pos.x), Math.floor(pos.z), Math.floor(pos.y)) === 'snow';
      weather = r < 0.5 ? 'clear' : r < 0.76 ? (snowy ? 'snow' : 'rain') : r < 0.86 && !snowy ? 'storm' : 'snow';   // r199：自然天气循环补雷暴档（原版有自然雷暴；旧版 storm 只能手动切）
      if (weather === 'rain' || weather === 'storm') seenRain = true;   // 成就「雨中漫步」：雨/雷暴都算经历雨天
      applyWeather();
      if (weather === 'rain' || weather === 'storm') lightningT = 8 + Math.random() * 15;   // 转雨/雷暴后 8~23 秒内落第一道闪电
    }
  }
  if ((weather === 'rain' || weather === 'storm') && started) {   // 雨/雷暴闪电：随机间隔触发白闪 + 延迟雷声
    lightningT -= dt;
    if (lightningT <= 0) { lightningT = 12 + Math.random() * 18; triggerLightning(); }
  }
  if (lightningFlashT > 0) {                     // 白闪淡出（0.4 秒）
    lightningFlashT -= dt;
    const el = document.getElementById('lightningFlash');
    if (el) el.style.opacity = String(Math.max(0, clamp(lightningFlashT / 0.4, 0, 1) * 0.85));
  }
  if ((weather === 'rain' || weather === 'storm') && rainMesh && rainMesh.visible) {
    const cy = pos.y;
    for (let i = 0; i < RAIN_N; i++) {
      if (rainPos[i * 6 + 1] < cy - 6) { resetRainDrop(rainPos, i, pos.x, cy, pos.z); continue; }
      rainPos[i * 6 + 1] -= 18 * dt; rainPos[i * 6 + 4] -= 18 * dt;
    }
    rainMesh.geometry.attributes.position.needsUpdate = true;
  } else if (weather === 'snow' && snowMesh && snowMesh.visible) {
    const cy = pos.y;
    for (let i = 0; i < SNOW_N; i++) {
      if (snowPos[i * 3 + 1] < cy - 6) { resetSnowDrop(snowPos, i, pos.x, cy, pos.z); continue; }
      snowPos[i * 3 + 1] -= 1.8 * dt;
      snowPos[i * 3] += Math.sin(weatherClock * 1.7 + i) * 0.5 * dt;   // 雪花飘摆
    }
    snowMesh.geometry.attributes.position.needsUpdate = true;
  }
  if (weather !== 'clear') { scene.fog.near = Math.min(scene.fog.near, 10); scene.fog.far = Math.min(scene.fog.far, 55); }   // 雨天能见度下降
}
initPrecip();   // 预建雨/雪网格（初始 weather=clear 不可见）

// ---------- 成就（L 键/暂停菜单按钮开面板；达成时顶部弹提示；进存档） ----------
let minedTotal = 0, placedTotal = 0, zombieKills = 0, sleptOnce = false, craftedBench = false;
// 统计计数（F3 旁的统计面板展示；部分进成就判定与存档）
let distWalked = 0, totalKills = 0, deaths = 0, dayTotal = 0, eatenCount = 0, shearedCount = 0;
let screenshotCount = 0, sleepCount = 0, seenRain = false, lightningSeen = false, goldenEaten = false;
const achUnlocked = new Set();
let achPanelOpenFlag = false, achT = 0, achToastTimer = 0;
function invHas(id) { return hotbar.some(s => s && s.id === id) || mainInv.some(s => s && s.id === id); }
function invHasAny(ids) { return ids.some(id => invHas(id)); }
function invHasStack(n) { return hotbar.concat(mainInv).some(s => s && s.count >= n); }
function invHasStoneTool() { for (const s of hotbar.concat(mainInv)) if (s && ITEMS[s.id] && ITEMS[s.id].tool && ITEMS[s.id].tool.tier === 2) return true; return false; }
const ACH_LIST = [
  { id: 'wood', name: '「获得木材」', desc: '获得第一块原木', check: () => invHasAny([6, 7, 21, 23]) },
  { id: 'bench', name: '「工艺之道」', desc: '合成一张工作台', check: () => craftedBench || invHas(31) },
  { id: 'stone', name: '「石器时代」', desc: '获得一件石质工具', check: invHasStoneTool },
  { id: 'mine50', name: '「矿工之路」', desc: '累计破坏 50 个方块', check: () => minedTotal >= 50 },
  { id: 'diamond', name: '「钻石！」', desc: '获得一颗钻石', check: () => invHas(110) },
  { id: 'zombie5', name: '「长夜猎手」', desc: '累计击杀 5 只僵尸', check: () => zombieKills >= 5 },
  { id: 'sleep', name: '「安稳入睡」', desc: '在床上睡一次一觉', check: () => sleptOnce },
  { id: 'deep', name: '「地心深处」', desc: '下到 Y≤8 的深洞', check: () => pos.y <= 8 },
  { id: 'stack64', name: '「囤积癖」', desc: '持有一组 64 个物品', check: () => invHasStack(64) },
  { id: 'build100', name: '「建筑大师」', desc: '累计放置 100 个方块', check: () => placedTotal >= 100 },
  { id: 'rain', name: '「雨中漫步」', desc: '经历一场雨天', check: () => seenRain },
  { id: 'thunder', name: '「雷霆之怒」', desc: '目睹一次闪电劈落', check: () => lightningSeen },
  { id: 'armor4', name: '「全副武装」', desc: '同时穿戴 4 件装备', check: () => armor.every(Boolean) },
  { id: 'photo', name: '「摄影师」', desc: '按 F2 截一张图', check: () => screenshotCount > 0 },
  { id: 'sleep3', name: '「睡得香」', desc: '累计睡满 3 觉', check: () => sleepCount >= 3 },
  { id: 'walk1000', name: '「旅行家」', desc: '累计行走 1000 格', check: () => distWalked >= 1000 },
  { id: 'gourmet', name: '「美食家」', desc: '累计吃下 10 份食物', check: () => eatenCount >= 10 },
  { id: 'shear', name: '「羊毛商人」', desc: '用剪刀剪一次羊毛', check: () => shearedCount >= 1 },
  { id: 'golden', name: '「金贵」', desc: '吃下一个金苹果', check: () => goldenEaten },
];
function renderAchPanel() {
  const p = document.getElementById('achPanel'); if (!p) return;
  p.style.display = achPanelOpenFlag ? 'flex' : 'none';
  if (!achPanelOpenFlag) return;
  const cnt = document.getElementById('achCount'); if (cnt) cnt.textContent = achUnlocked.size + ' / ' + ACH_LIST.length;
  const list = document.getElementById('achList'); if (!list) return;
  list.innerHTML = '';
  for (const a of ACH_LIST) {
    const un = achUnlocked.has(a.id);
    const row = document.createElement('div');
    row.className = 'achRow' + (un ? ' done' : '');
    row.textContent = (un ? '✔ ' : '○ ') + a.name + ' — ' + a.desc;
    list.appendChild(row);
  }
}
function toggleAchPanel() { achPanelOpenFlag = !achPanelOpenFlag; if (achPanelOpenFlag) { document.exitPointerLock(); uiSound.open(); } else uiSound.close(); renderAchPanel(); }
function closeAchPanel() { if (!achPanelOpenFlag) return; achPanelOpenFlag = false; uiSound.close(); renderAchPanel(); }
function showAchToast(a) {
  try {
    const t = document.getElementById('achToast'); if (!t) return;
    const ti = document.getElementById('achToastTitle'), de = document.getElementById('achToastDesc');
    if (ti) ti.textContent = '成就达成！' + a.name;
    if (de) de.textContent = a.desc;
    t.classList.add('show');
    clearTimeout(achToastTimer);
    achToastTimer = setTimeout(() => t.classList.remove('show'), 4500);
  } catch (e) { /* 桩件环境缺 classList/setTimeout → 静默 */ }
}
function updateAchievements(dt) {
  achT -= dt; if (achT > 0) return; achT = 1;   // 每秒检查一次
  for (const a of ACH_LIST) {
    if (achUnlocked.has(a.id)) continue;
    let ok = false; try { ok = a.check(); } catch (e) {}
    if (ok) { achUnlocked.add(a.id); showAchToast(a); uiSound.click(); if (achPanelOpenFlag) renderAchPanel(); }
  }
}

// ---------- F3 调试信息面板 ----------
let debugOn = false;
const debugEl = document.getElementById('debugPanel');
function facingName() {
  const deg = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;   // yaw=0 朝 -z（北）
  const names = ['正北 (-Z)', '东北', '正东 (+X)', '东南', '正南 (+Z)', '西南', '正西 (-X)', '西北'];
  return names[Math.round(deg / 45) % 8];
}
function updateDebugPanel() {
  if (!debugOn || !debugEl) return;
  const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
  const below = get(bx, by - 1, bz);
  const chunkX = Math.floor(bx / CS), chunkZ = Math.floor(bz / CS);
  debugEl.textContent = [
    'MiniCraft 调试（F3 关闭）',
    `XYZ: ${pos.x.toFixed(1)} / ${pos.y.toFixed(1)} / ${pos.z.toFixed(1)}`,
    `方块: ${bx} ${by} ${bz} · 脚下: ${BLOCKS[below] ? BLOCKS[below].name : '空气'}`,
    `区块: ${chunkX}, ${chunkZ} · 局部: ${bx & 15} ${by} ${bz & 15} · 已加载 ${CHUNKS.size} 块`,
    `群系: ${biomeAt(bx, bz, by)} · 朝向: ${facingName()}`,
    `时间: ${phaseOf(dayTicks)} (${dayTicks}) · 光照: 天 ${skyAt(bx, by, bz)} / 源 ${srcAt(bx, by, bz)}`,
    `模式: ${creative ? '创造' : '生存'}${fly ? ' · 飞行' : ''} · 天气: ${weather === 'clear' ? '晴' : weather === 'rain' ? '雨' : weather === 'storm' ? '雷暴' : '雪'}`,
    `实体: 生物 ${mobs.length} · 掉落物 ${droppedItems.length} · 粒子 ${blockParts.length} · ${fpsEl.textContent}`,
  ].join('\n');
}

// ---------- 截图 / 全屏 ----------
function takeScreenshot() {
  try {
    renderer.render(scene, camera);                            // 重画一帧（autoClear=false：先手动清再渲主场景与手持）
    renderer.clearDepth();
    if (started && !creative) renderer.render(handScene, handCam);
    const url = gameEl.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url; a.download = 'minicraft-' + Date.now() + '.png';
    document.body.appendChild(a); a.click();
    setTimeout(() => { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* 已移除 */ } }, 3000);
    screenshotCount++;                                        // 成就「摄影家」计数
    toast('截图已保存（F2 再按一次可继续拍）');
    uiSound.click();
  } catch (e) { toast('截图失败：' + (e && e.message ? e.message : e)); }
}
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen(); }
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  } catch (e) { /* 浏览器拒绝全屏（如权限策略）→ 静默忽略 */ }
}

// ---------- 设置面板 ----------
let settingsOpenFlag = false, statsOpenFlag = false, settingsWired = false;
function renderSettingsUI() {
  const g = id => document.getElementById(id);
  const setSens = g('setSens'), setFov = g('setFov'), setVol = g('setVol'), setDist = g('setDist');
  const setMV = g('setMusicVol');   // r231：BGM 音量滑条
  const setShake = g('setShake'), setAuto = g('setAutopause');
  const setRes = g('setRes'), setClouds = g('setClouds'), setParticles = g('setParticles'), setGen = g('setGen'), setLeavesFancy = g('setLeavesFancy');
  if (setSens) setSens.value = String(settings.sens);
  if (setFov) setFov.value = String(settings.fov);
  if (setVol) setVol.value = String(settings.vol);
  if (setMV) setMV.value = String(settings.musicVol);   // r231
  if (setDist) setDist.value = String(settings.dist);
  if (setShake) setShake.checked = settings.shake;
  if (setAuto) setAuto.checked = settings.autopause;
  if (setRes) setRes.value = String(settings.res);
  if (setClouds) setClouds.checked = settings.clouds;
  if (setParticles) setParticles.checked = settings.particles;
  if (setLeavesFancy) setLeavesFancy.checked = settings.leavesFancy;   // r238
  if (setGen) setGen.value = String(settings.genBudget);
  const v1 = g('setSensVal'), v2 = g('setFovVal'), v3 = g('setVolVal'), v4 = g('setDistVal');
  const v5 = g('setResVal'), v6 = g('setGenVal'), v7 = g('setMusicVolVal');   // r231：BGM 音量数值
  if (v1) v1.textContent = settings.sens.toFixed(1);
  if (v2) v2.textContent = settings.fov;
  if (v3) v3.textContent = Math.round(settings.vol * 100) + '%';
  if (v7) v7.textContent = Math.round(settings.musicVol * 100) + '%';   // r231
  if (v4) v4.textContent = settings.dist + ' 区块';
  if (v5) v5.textContent = Math.round(settings.res * 100) + '%';
  if (v6) v6.textContent = settings.genBudget + ' 个';
}
function wireSettings() {
  const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('input', fn); };
  bind('setSens', e => { settings.sens = clamp(Number(e.target.value) || 1, 0.4, 2.5); renderSettingsUI(); saveSettings(); });
  bind('setFov', e => { settings.fov = clamp(Math.round(Number(e.target.value) || 70), 60, 100); renderSettingsUI(); saveSettings(); });   // FOV 由主循环每帧平滑应用（:2214）
  bind('setVol', e => { settings.vol = clamp(Number(e.target.value), 0, 1); if (masterGain) masterGain.gain.value = settings.vol; renderSettingsUI(); saveSettings(); });
  bind('setMusicVol', e => { settings.musicVol = clamp(Number(e.target.value), 0, 1); if (typeof window !== 'undefined' && window.MiniMusic) window.MiniMusic.setVolume(settings.musicVol); renderSettingsUI(); saveSettings(); });   // r231：BGM 音量（与音效主音量独立）
  bind('setDist', e => { settings.dist = clamp(Math.round(Number(e.target.value) || 5), 3, 7); VIEW = settings.dist; ensureChunks(pos.x, pos.z, true); renderSettingsUI(); saveSettings(); });
  bind('setRes', e => { settings.res = clamp(Number(e.target.value) || 1, 0.5, 1.5); applyPerfSettings(); renderSettingsUI(); saveSettings(); });
  bind('setClouds', e => { settings.clouds = !!e.target.checked; applyPerfSettings(); saveSettings(); });
  bind('setParticles', e => { settings.particles = !!e.target.checked; applyWeather(); saveSettings(); });
  bind('setLeavesFancy', e => { settings.leavesFancy = !!e.target.checked; applyLeafTex(); rebuildAll(); saveSettings(); });   // r238：精致/流畅树叶——切贴图 + 重建网格（faceCulled 随 leavesFancy 变）
  bind('setGen', e => { settings.genBudget = clamp(Math.round(Number(e.target.value) || 3), 1, 6); renderSettingsUI(); saveSettings(); });
  // r193：性能档位一键组合（低/中/高）——改完单项仍可细调
  const applyTier = t => { Object.assign(settings, t); VIEW = settings.dist; ensureChunks(pos.x, pos.z, true); applyPerfSettings(); renderSettingsUI(); saveSettings(); uiSound.click(); };
  const tbL = document.getElementById('setTierLow'), tbM = document.getElementById('setTierMid'), tbH = document.getElementById('setTierHigh');
  if (tbL) tbL.addEventListener('click', () => applyTier({ dist: 3, res: 0.75, clouds: false, particles: false, genBudget: 1 }));
  if (tbM) tbM.addEventListener('click', () => applyTier({ dist: 5, res: 1, clouds: true, particles: true, genBudget: 2 }));
  if (tbH) tbH.addEventListener('click', () => applyTier({ dist: 7, res: 1.25, clouds: true, particles: true, genBudget: 3 }));
  bind('setShake', e => { settings.shake = !!e.target.checked; saveSettings(); });
  bind('setAutopause', e => { settings.autopause = !!e.target.checked; saveSettings(); });
}
function openSettingsPanel() {
  settingsOpenFlag = true; document.exitPointerLock(); uiSound.open();
  if (!settingsWired) { settingsWired = true; wireSettings(); }
  renderSettingsUI();
  const p = document.getElementById('settingsPanel'); if (p) p.style.display = 'flex';
}
function closeSettingsPanel() {
  if (!settingsOpenFlag) return;
  settingsOpenFlag = false; uiSound.close(); saveSettings();
  const p = document.getElementById('settingsPanel'); if (p) p.style.display = 'none';
}

// ---------- 统计面板 ----------
function renderStatsPanel() {
  const p = document.getElementById('statsPanel'); if (!p) return;
  p.style.display = statsOpenFlag ? 'flex' : 'none';
  if (!statsOpenFlag) return;
  const el = document.getElementById('statsBody'); if (!el) return;
  el.textContent = [
    `挖掘方块: ${minedTotal}`, `放置方块: ${placedTotal}`,
    `行走距离: ${Math.round(distWalked)} 格`, `击杀生物: ${totalKills}`,
    `死亡次数: ${deaths}`, `生存天数: ${dayTotal + 1} 天`,
    `进食次数: ${eatenCount}`, `剪毛次数: ${shearedCount}`,
    `截图次数: ${screenshotCount}`, `睡觉次数: ${sleepCount}`,
    `成就进度: ${achUnlocked.size} / ${ACH_LIST.length}`,
  ].join('\n');
}
function openStatsPanel() { statsOpenFlag = true; document.exitPointerLock(); uiSound.open(); renderStatsPanel(); }
function closeStatsPanel() { if (!statsOpenFlag) return; statsOpenFlag = false; uiSound.close(); renderStatsPanel(); }   // r186：关闭时同步隐藏面板 DOM（旧版只清 flag 不隐藏 → 面板永远挡在屏幕上占用指针，ESC 也「关不掉」）

// 暂停菜单 → 设置 / 统计 按钮
{
  const sb = document.getElementById('settingsBtn'); if (sb) sb.addEventListener('click', openSettingsPanel);
  for (const pair of [['weatherClear', 'clear'], ['weatherRain', 'rain'], ['weatherStorm', 'storm']]) {   // r170 天气单选栏
    const el = document.getElementById(pair[0]); if (el) el.addEventListener('click', () => { uiSound.click(); weather = pair[1]; applyWeather(); });
  }
  syncWeatherBtns();
  const tb = document.getElementById('statsBtn'); if (tb) tb.addEventListener('click', openStatsPanel);
  const sc = document.getElementById('settingsCloseBtn'); if (sc) sc.addEventListener('click', closeSettingsPanel);
  const tc = document.getElementById('statsCloseBtn'); if (tc) tc.addEventListener('click', closeStatsPanel);
}

// ---------- 主循环 ----------
let last = performance.now(), fpsT = 0, fpsCount = 0, uiT = 0;
let lastChunkX = Math.floor(pos.x / CS), lastChunkZ = Math.floor(pos.z / CS);
let shotFrames = 0;   // r238：截图模式帧计数
function loop(now) {
  if (window.__shotMode && ++shotFrames > 90) return;   // r238：截图模式（#shot=）渲染 90 帧后停止重排 → 页面 idle，headless --virtual-time-budget 才能收敛出截图（90 帧≈1.5s 虚拟时，留足 data-URI 贴图异步加载）；正常游玩不受影响（__shotMode 未定义）
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const uiPause = invOpenFlag || wbOpenFlag || furnaceOpen || chestOpen || recipeOpenFlag || achPanelOpenFlag || settingsOpenFlag || statsOpenFlag;
  if (started && !uiPause) update(dt);
  else { clouds.children.forEach(m => { m.position.x += dt * 1.1; if (m.position.x - pos.x > 110) m.position.x -= 220; else if (m.position.x - pos.x < -110) m.position.x += 220; if (m.position.z - pos.z > 110) m.position.z -= 220; else if (m.position.z - pos.z < -110) m.position.z += 220; }); skyGroup.position.copy(camera.position); }   // r229：云随风漂移 + 相对玩家回绕
  // 流式世界：玩家跨区块时加载新区块 / 卸载远处区块；云跟随玩家（无限地图下云不会消失）
  const pcx = Math.floor(pos.x / CS), pcz = Math.floor(pos.z / CS);
  if (pcx !== lastChunkX || pcz !== lastChunkZ) { lastChunkX = pcx; lastChunkZ = pcz; ensureChunks(pos.x, pos.z, false); }
  processGenQueue(settings.genBudget, 4);      // r172：每帧流式生成区块上限改为设置项（默认 3；调低更流畅、填充更慢）；r187：4ms 时间闸
  updatePreGen();                              // r175：后台线程预生成玩家周围区块（worker 可用时填 preGen，loadChunkNow 命中即用）
  processPendingLight(3);                      // r181：光传播（环种子+全光源+BFS）按帧切片——旧版跨区块当帧全跑 10-20ms
  processPendingMesh(2, 6);                    // r181：网格重建按 6ms 预算切片推进（旧版一帧最多 3 个整区块 15-30ms 同步）
  processPendingRelight(1);                    // 每帧清 1 个「含光源区块被丢弃」后周围残留的亮度
  processRepaint(6, 4);                        // r172：8→6，昼夜周期重绘摊得更平；r187：4ms 时间闸
  // r229：云不再每帧吸附玩家位置——改为随风漂移 + 相对玩家回绕（见 update/loop），云不随玩家平移
  if (started && !uiPause) { updateMining(dt); updateWater(); updateLava(dt); }   // r214：岩浆流动每帧驱动（内部 1.5s 步进）
  if (started && !uiPause) updateXPOrbs(dt);                     // r216：经验球吸引/吸收（暂停即停）
  // r169：准星选中方块描边跟随（界面打开/未开始时隐藏）
  if (started && !uiPause) {
    const selHit = ray();
    if (selHit) { selMesh.position.set(selHit.x + 0.5, selHit.y + 0.5, selHit.z + 0.5); selMesh.visible = true; }
    else selMesh.visible = false;
  } else selMesh.visible = false;
  if (started) tickFurnaces(dt);   // r191 bugfix：ESC 暂停菜单冻结熔炉燃烧/烧炼（原版暂停即停）；背包/工作台打开时世界不停仍继续
  if (started) updatePrimedTnt(dt);   // r207：TNT 引信倒计时（暂停即停，同熔炉）
  if (started) tickCrops(dt);      // r192：作物生长随世界 tick（暂停即停）
  if (rsDirty) { rsDirty = false; updateRedstone(); }   // r220：破坏/爆炸注销红石元件后帧末重算
  updateAchievements(dt);   // 成就每秒检查（暂停/界面打开时也继续，回到游戏即结算）
  // r231：BGM——原版式情境选池（菜单/主世界/创造/水下预留位）；暂停菜单继续放（everInWorld）；music.js 缺失时 no-op
  if (typeof window !== 'undefined' && window.MiniMusic) window.MiniMusic.tick(dt, { inWorld: started || everInWorld, creative: !!creative, headInWater: headUnderwater() });
  renderBars();                                   // 护甲条/生命条按缓存刷新：穿戴变化（含直接改数组）立即反映
  updateItems(dt);
  updateBlockParts(dt);   // 破坏粒子（重力 + 淡出）
  updateDyingMobs(dt);   // r195：生物死亡沉没动画
  updateUnderwaterView();   // 水下视效（进/出水切换 + 持续雾覆盖）
  updateWeatherFx(dt);   // 天气状态机 + 雨/雪粒子 + 雨天雾
  updateHandView(dt);   // 手持物品切换 + 挥臂动画
  renderer.clear();
  renderer.render(scene, camera);
  if (started) { renderer.clearDepth(); renderer.render(handScene, handCam); }   // 第一人称手持（清深度后叠在主场景上）
  fpsCount++; fpsT += dt;
  if (fpsT >= 0.5) { const f = fpsCount / fpsT; fpsEl.textContent = Math.round(f) + ' FPS'; fpsT = 0; fpsCount = 0;
    // r180：自适应渲染分辨率——fps 持续低则自动降分辨率保流畅，回升则恢复
    if (f < 45 && autoResScale > 0.6) { autoResScale = Math.max(0.6, autoResScale - 0.1); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * settings.res * autoResScale); }
    else if (f > 56 && autoResScale < 1) { autoResScale = Math.min(1, autoResScale + 0.1); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * settings.res * autoResScale); }
  }
  uiT += dt;
  if (uiT >= 0.25) {
    uiT = 0;
    renderBars();
    worldInfo.textContent = `坐标 ${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)} · ${phaseOf(dayTicks)}`;
    modeInfo.textContent = `${creative ? '创造模式' : '生存模式'}${fly ? ' · 飞行' : ''}${sneak ? ' · 潜行' : ''}${sprintTapped ? ' · 疾跑' : ''}`;
    updateDebugPanel();   // F3 面板每 0.25 秒刷新
  }
}
updateHotbarDOM(); renderInv(); renderBars();
requestAnimationFrame(loop);

// ---------- 调试句柄 ----------
window.__mc = {
  scene, camera,
  get, set, raycastVoxel, ray, rayDir, raycastMob, camera, pos, vel, keys,
  DEF: BLOCKS, ITEMS, PLACEABLE, CREATIVE_LIST, REMOVED_BLOCKS, WATER, WATER_LEVEL, H, CS, VIEW, surfaceTop,   // r232：CREATIVE_LIST/REMOVED_BLOCKS 钩子（营火移除断言）
  flyRef: () => fly, sprintRef: () => sprintTapped, sneakRef: () => sneak,
  setFly: v => { fly = v; vel.y = 0; },
  setOnGround: v => { onGround = v; },   // r233：测试钩子（暴击断言需置空中状态）
  inWaterRef: () => inWater,             // r233：测试钩子（暴击断言需确认不在水中）
  yawRef: () => yaw, pitchRef: () => pitch, setYaw: v => { yaw = v; }, setPitch: v => { pitch = v; },
  cropSetRef: () => cropSet, setCropTick: v => { cropTick = v; },   // r192：测试钩子（作物集合/生长计时器）
  rleEncodeRef: rleEncode, CLENRef: () => CLEN, chunkRef: (cx, cz) => CHUNKS.get(ck(cx, cz)),   // r205：测试钩子（存档往返构造 payload 用）
  settingsRef: () => settings,   // r193：测试钩子（设置；粒子池用既有 blockPartsRef）
  resetTap: () => { lastSpacePress = -1e9; lastForwardPress = -1e9; sprintTapped = false; sneak = false; },
  hotbarRef: () => hotbar, mainInvRef: () => mainInv, craftRef: () => craft, cursorRef: () => cursor, setCursorForTest: v => { cursor = v; renderCursor(); },
  slotRef: () => slot, setSlot: (i) => { slot = i; updateHotbarDOM(); },
  clearCursor: () => { cursor = null; renderCursor(); },
  slotRef: () => slot, selectSlot, addItem, giveItem: addItem, takeCraft, clickSlotArr, itemName,
  leftClickSlot, rightClickSlot, shiftClickSlot, dragStart, dragEnter, dragEnd, gatherStack, dragSlotsRef: () => dragSlots,
  dragTotalRef: () => dragTotal, dragIdRef: () => dragId, dragPickRefRef: () => dragPickRef,
  fileNameRef: () => lastSaveName, suggestedNameRef: () => suggestedSaveName(), saveSeqRef: () => saveSeq, resetGame, mobsRef: () => mobs, arrowsRef: () => arrows, recipe: () => recipe(),
  creativeRef: () => creative, setCreative: v => setMode(v), setMode,
  dropOne, dropHotbarStack, droppedItemsRef: () => droppedItems, removeItemEntity: it => { const i = droppedItems.indexOf(it); if (i >= 0) { scene.remove(it.mesh); droppedItems.splice(i, 1); } }, spawnItem, spawnItemRef: spawnItem, creativePickEl: () => document.getElementById('creativeInv'),
  setCreativeTab: (t) => { creativeTab = t; renderInv(); }, setCreativeQuery: (q) => { creativeQuery = q; renderInv(); },
  creativeIds: () => creativeFiltered(), creativeCategoryOf: (id) => creativeCategory(id), renderInvRef: () => renderInv(),
  spawnRef: () => SPAWN,
  surfaceHeightRef: (x, z) => surfaceHeight(x, z),
  biomeAtRef: (x, z) => biomeAt(x, z, surfaceHeight(x, z)),
  mobModelRef: (type) => mobModel(type),
  tempAtRef: (x, z) => tempAt(x, z),
  invOpenRef: () => invOpenFlag, openInv, closeInv,
  tryBreak, tryPlace, toggleDoorAt, spawnMob, removeMob, mobsRef: () => mobs, arrowsRef: () => arrows, clearArrows, dyingMobsRef: () => dyingMobs.length, attackMob, eatSelected,   // r195：死亡动画池钩子；r204：箭矢钩子
  compostRef: useComposter,   // r219：堆肥桶测试钩子
  rsPowerRef: (x, y, z) => rsWirePower.get(rsKeyOf(x, y, z)) || 0, rsLeverRef: leverToggle, rsRescanRef: rescanRedstone,   // r220：红石测试钩子
  desertTempleStamp,   // r225：测试钩子（假 chunk 直接调用沙漠神殿盖章验证结构）
  dungeonStamp, updateSpawners,   // r227：测试钩子（假 chunk 地牢盖章验证 + 刷怪笼生成验证）
  mineStamp,                      // r228：测试钩子（假 chunk 矿井盖章验证）
  spawnArrowRef: spawnArrow,   // r206：测试钩子（手动放箭验证箭-生物命中）
  healthRef: () => health, hungerRef: () => hunger, oxygenRef: () => oxygen, damagePlayer,
  armorRatioRef: () => armorRatio(), MOB_HP, MOB_SIZE, hurtTimerRef: () => hurtTimer, mobColor: m => m.group.children[0].material.color.getHex(),
  setHunger: v => { hunger = clamp(v, 0, 20); }, setHealth: v => { health = clamp(v, 0, 20); },
  exhaustionRef: () => exhaustion, poisonRef: () => poisonUntil, toastText: () => toastEl.textContent,
  setExhaustion: v => { exhaustion = clamp(v, 0, 8); }, regenTickRef: () => regenTick, cactusCdRef: () => cactusCd,
  setCactusCd: v => { cactusCd = v; },
  tapKey: code => {          // 模拟双击同一键（触发疾跑/飞行切换的判定）
    if (code === 'KeyW') { if (performance.now() - lastForwardPress < 300) { sprintTapped = true; lastForwardPress = -1e9; } else lastForwardPress = performance.now(); }
    else if (code === 'Space') { if (performance.now() - lastSpacePress < 300) { fly = !fly; lastSpacePress = -1e9; } else lastSpacePress = performance.now(); }
  },
  tipRef: () => ({ shown: tipEl.style.display === 'block', text: tipEl.textContent }),
  supCheck: (x, y, z) => hasSupport(x, y, z, PW),
  isSolidRef: isSolid, solidSurfaceTop, tileOfRef: (id, dir) => tileOf(BLOCKS[id], dir), BLOCKS, PLANTS,
  chunkMeshes: () => [...chunkGroups.values()].flatMap(g => g.children),
  chunkKeys: () => [...chunkGroups.keys()], chunkDataKeys: () => [...CHUNKS.keys()],
  chunkRaw: (cx, cz) => CHUNKS.get(ck(cx, cz)),
  dirtyKeys: () => [...CHUNKS.keys()].filter(k => CHUNKS.get(k).dirty),
  pendingCount: () => pendingMesh.size, processPendingMesh, processPendingLight,
  genCount: () => genQueue.size, processGenQueue, processRepaint, pendingMeshRef: () => pendingMesh, drainQueues: () => { processGenQueue(1e9); processPendingLight(1e9); processPendingMesh(1e9); processRepaint(1e9); processPendingRelight(1e9); },
  relightPendingCount: () => pendingRelight.size, processPendingRelight,
  repaintCount: () => repaintQueue.length,
  ensureChunks, genChunk, cellRnd,
  workerOKRef: () => workerOK, preGenRef: () => preGen, workerCount: () => workers.length, updatePreGen,
  dayTicksRef: () => dayTicks, setDayTicks: v => { dayTicks = v % 24000; lastDayTickBucket = -1; applyDay(); },
  sunElev, phaseOf, sunMesh, moonMesh, sunHaze, moonHaze,
  saveGame, loadGame, applyPayload,
  getLight, getSrcLight: (x, y, z) => srcAt(x, y, z), getSkyLight: (x, y, z) => skyAt(x, y, z), skyRef: () => sky,
  onGroundRef: () => onGround, inWaterRef: () => inWater, startedRef: () => started,
  relightAll, relightArea, relightBox, getMeta, setMeta, boxesOf, setBlock, waterActiveRef: () => waterActive, lavaActiveRef: () => lavaActive, lavaClockRef: () => lavaClock,   // r214：岩浆流动测试钩子
  audioReady: () => ac !== null,
  armorRef: () => armor, armorPoints, armorRatio, furnacesRef: () => furnaces, chestsRef: () => chests, workbenchesRef: () => workbenches,
  deadRef: () => dead, sleepingRef: () => sleeping, respawnPointRef: () => respawnPoint,
  sleepAtBedRef: (x, y, z) => sleepAtBed(x, y, z), respawnNow: () => respawn(),
  deathOverlayVisible: () => document.getElementById('deathOverlay').style.display !== 'none',
  sleepOpacity: () => parseFloat(document.getElementById('sleepFade').style.opacity || '0'),
  startMine: () => { mouseHeld = true; startMine(); }, mouseHeldRef: () => mouseHeld, miningRef: () => mining,
  stopMine: () => { mouseHeld = false; mining = null; crackMesh.visible = false; },
  updateMining, crackMeshRef: () => crackMesh, crackTexRef: () => crackTex, tickFurnaces, heldTool, furnaceLit,
  mineTotal, toolRecipes, trimMatrix, matchRecipe, recipeBookList: recipeList, showRecipe,
  workbenchOpenRef: () => wbOpenFlag, furnaceOpenRef: () => furnaceOpen, chestOpenRef: () => chestOpen, recipeOpenRef: () => recipeOpenFlag,
  wbGridRef: () => wbGrid, wbRecipe: () => wbRecipe(),
  workbenchPosRef: () => wbPos, chestPosRef: () => chestPos, furnacePosRef: () => furnacePos,
  openWorkbench, closeWorkbench, openFurnace, closeFurnace, openChest, closeChest, openRecipeBook, closeRecipe,
  chestUiEl: () => ({ grid: chestGridEl, inv: chestInvEl, hot: chestHotEl }),
  // A 档新增：手持视图 / 天气 / 破坏粒子 / 水下视效 / 镜头感 / F3 / 成就
  handSceneRef: () => handScene, handCamRef: () => handCam, armGroupRef: () => armGroup, handMeshRef: () => handMesh,
  handFlatRef: () => handFlat, occludersRef: () => [...OCCLUDERS],
  leavesRef: () => [...LEAVES], faceCulledRef: faceCulled, applyLeafTexRef: applyLeafTex, NTILE, TILE,   // r235：树叶集合 + 剔面判定；r238：树叶贴图切换 + 暴露 NTILE/TILE（tile 越界回归断言用）
  swingTRef: () => swingT, lastHandIdRef: () => lastHandId, buildHandMesh, updateHandView,
  weatherRef: () => weather, setWeather: w => { weather = w; applyWeather(); lightningT = (w === 'rain' || w === 'storm') ? 8 + Math.random() * 15 : 0; }, weatherTRef: () => weatherT, setWeatherT: v => { weatherT = v; },   // r214：进雨/雷暴后 8~23s 才落第一道闪电（原版语义；旧版 lightningT 初值 0 导致进雨帧立即雷击伤生物，测试 flake 根因）
  rainMeshRef: () => rainMesh, snowMeshRef: () => snowMesh, updateWeatherFx,
  blockPartsRef: () => blockParts, spawnBreakParts, updateBlockParts, clearBlockParts,
  uwPrevRef: () => uwPrev, updateUnderwaterView,
  bobAmpRef: () => bobAmp, curFovRef: () => curFov, updateCameraFeel,
  debugOnRef: () => debugOn, updateDebugPanel, debugElRef: () => debugEl,
  achUnlockedRef: () => achUnlocked, achStatsRef: () => ({ minedTotal, placedTotal, zombieKills, sleptOnce, craftedBench }),
  achPanelOpenRef: () => achPanelOpenFlag, toggleAchPanel, closeAchPanel, renderAchPanel, updateAchievements, ACH_LIST,
  setMinedTotal: v => { minedTotal = v; }, setZombieKills: v => { zombieKills = v; }, setPlacedTotal: v => { placedTotal = v; },
  // 本轮新增：设置/统计面板、截图/全屏、闪电、剪刀、耐久、金苹果吸收
  settings, settingsRef: () => settings, loadSettings, saveSettings, viewRef: () => VIEW,
  settingsOpenRef: () => settingsOpenFlag, statsOpenRef: () => statsOpenFlag,
  settings, applyPerfSettings, renderSettingsUI,
  openSettingsPanel, closeSettingsPanel, openStatsPanel, closeStatsPanel, renderStatsPanel,
  statsRef: () => ({ distWalked, totalKills, deaths, dayTotal, eatenCount, shearedCount, screenshotCount, sleepCount, seenRain, lightningSeen, goldenEaten }),
  setDistWalked: v => { distWalked = v; }, setEatenCount: v => { eatenCount = v; }, setShearedCount: v => { shearedCount = v; },
  setSleepCount: v => { sleepCount = v; }, setDayTotal: v => { dayTotal = v; }, setDeaths: v => { deaths = v; }, setTotalKills: v => { totalKills = v; },
  takeScreenshot, screenshotCountRef: () => screenshotCount, toggleFullscreen,
  triggerLightning, lightningSeenRef: () => lightningSeen, seenRainRef: () => seenRain, lightningFlashRef: () => lightningFlashT,
  tryShearMob, maxDur, wearTool, TOOL_DUR,
  absorbRef: () => absorb, setAbsorb: v => { absorb = v; renderBars(); },
  zoomHeldRef: () => zoomHeld, shakeRef: () => ({ shakeT, shakeAmp }),
  tntPrimeRef: primeTnt, primedTntCountRef: () => primedTnt.size, boneMealRef: useBoneMealAt, explodeAtRef: explodeAt,
  xpRef: () => ({ xp, level: xpLevel }), orbsRef: () => xpOrbs, spawnXPOrbRef: spawnXPOrb, posRef: () => pos,   // r216：经验测试钩子 + 玩家当前位置（smoke 用，px/pz 是开局快照）
  dropsRef: () => droppedItems,   // r217：掉落物实体钩子（鸡蛋验证）
  camRef: () => ({ p: [camera.position.x, camera.position.y, camera.position.z], r: [camera.rotation.x, camera.rotation.y, camera.rotation.order] }),   // r209 DBG：相机位姿（smoke 几何断言用）
  useFlowerPotRef: useFlowerPot, lightSrcRef: (id) => LIGHT_SRC[id] || 0,   // r223：花盆/光源测试钩子
};

// ---------- r235 截图验证模式（临时、hash 门控、不影响正常游玩） ----------
// #shot=side：出生点附近就近找一块干地建测试橡树，相机正东 7 格水平朝西看树冠侧面（验证树叶侧视浓度）
// #shot=top ：同一棵树，相机正上方俯视（验证树冠不透视到地面）
// 同步 setDay + relightAll + rebuildAll，保证首帧渲染前世界与测试树已完整光照/网格化。
(() => {
  const mm = /#shot=(side|top)/.exec((typeof location !== 'undefined' && location.hash) || '');
  if (!mm) return;
  try {
    setDay(true);                                          // 明亮白天（dayTicks=5000，sunElev 高位）
    // 受控测试场景：在出生点上方空中建「悬浮」测试树，完全不受地形/随机种子影响，几何可精确预测。
    // 结构：金块平台(5×5，id86 亮黄·透视标记) + 树干 + 树冠（下两层实心 5×5 与金块平台对齐、上两层切角/3×3 圆润）。
    // 俯视图判定：能看见金块 = 树冠有真实破洞透视到地（bug）；只看见树叶 = 树冠遮视（达标）。
    const bx = Math.floor(pos.x) + 8, bz = Math.floor(pos.z);
    const YB = solidSurfaceTop(bx, bz) + 12;               // 悬空于当地地表上方 12 格（避开地形/自然树干扰）
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) setBlock(bx + dx, YB, bz + dz, 86, 0);   // 金块平台 5×5
    for (let i = 1; i <= 5; i++) setBlock(bx, YB + i, bz, 7, 0);   // 树干：橡木原木 id7
    const L = (y, r, cut) => {
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (cut && Math.abs(dx) === r && Math.abs(dz) === r) continue;
        if (get(bx + dx, y, bz + dz) === 0) setBlock(bx + dx, y, bz + dz, 8, 0);   // 橡树树叶 id8，只填空气（保树干）
      }
    };
    L(YB + 5, 2, false);   // 实心 5×5（与金块平台投影对齐，无角隙）
    L(YB + 6, 2, false);   // 实心 5×5
    L(YB + 7, 2, true);    // 切四角 → 圆润过渡
    L(YB + 8, 1, false);   // 3×3 树冠顶
    relightAll();                                          // 同步全量光照（含测试树）
    rebuildAll();                                          // 同步全量网格化 + applyLight(true) 立即上色
    pendingMesh.clear();                                   // 已全量网格化，清队列防主循环重复重建
    const topY = YB + 8;
    if (mm[1] === 'top') {
      camera.position.set(bx + 0.5, topY + 8, bz + 0.5);
      camera.rotation.set(-Math.PI / 2, 0, 0);             // YXZ：pitch -90° = 垂直朝下看树冠顶（金块在正下方）
    } else {
      camera.position.set(bx + 6, YB + 6 + 0.5, bz + 0.5);
      camera.rotation.set(0, Math.PI / 2, 0);              // YXZ：yaw 90° = 朝西(-x)水平看树冠侧面（测浓度）
    }
    const ov = document.getElementById('overlay'); if (ov) ov.style.display = 'none';
    const ht = document.getElementById('hint'); if (ht) ht.style.display = 'none';
    started = false;                                       // 不跑物理，update 不会覆写相机位姿
    window.__shotMode = mm[1];
  } catch (e) { window.__shotError = String((e && e.stack) || e); }
})();
})();
