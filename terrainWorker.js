// 地形生成 Web Worker（r175）：把 genChunk 的噪声/地形计算放到后台线程，消除「加载区块必卡」的主线程顿卡。
// 整个 worker 逻辑封装在自包含函数 __terrainWorkerMain 里（不引用任何外部全局），
// 由 game.js 用 toString() 序列化进 Blob Worker —— 这样 file:// 直接双击打开也能用
// （new Worker('terrainWorker.js') 或 fetch 在 file:// 下会被 CORS 拦掉，Blob 不会）。
// ⚠ 这里的噪声/地形函数必须与 game.js 中的保持一致：地形是确定性的（固定噪声偏移、无种子），
//   两边对同一坐标必须算出同样的结果，否则区块之间会出现接缝。
// 与主线程 genChunk 的唯一差异：peek 越界格返回 AIR（worker 没有邻区块数据）。
//   这是安全的——put() 只写本区块的格子，越界格的 peek 结果只影响「会被 put 忽略」的格，
//   所以本区块的 blocks/meta 输出与主线程完全一致（矿脉/树/晶洞/岩浆的越界候选皆如此）。
window.__terrainWorkerMain = function () {
  const AIR = 0, WATER = 11, H = 96, CS = 16, WATER_LEVEL = 30;   // r186 同步主线程：海平面 30
  const CLEN = CS * CS * H;
  const cidx = (lx, y, lz) => lx + lz * CS + y * CS * CS;
  // ---------- 噪声（与 game.js 完全一致） ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smoothstep = (x) => x * x * (3 - 2 * x);
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hash3(x, y, z) {
    let h = (x * 374761393 + y * 6682652633 + z * 2147483647) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0; h = Math.imul(h, 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  let WSEED = 0, WOFF = 0, WOFF2 = 0;   // r178：世界种子（消息注入，与主线程一致）
  function setSeed(s) { WSEED = s >>> 0; WOFF = (WSEED % 100003) * 0.31; WOFF2 = WOFF * 1.7; }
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
  // ---------- 群系/地形（与 game.js 完全一致） ----------
  function tempAt(x, z) { return fbm(x * 0.016 + 90, z * 0.016 + 90); }
  function basinAt(x, z) { return fbm(x * 0.018 + 160, z * 0.018 + 160); }
  const _shCache = new Map();
  function surfaceHeight(x, z) {
    const k = x + ',' + z;
    const hit = _shCache.get(k);
    if (hit !== undefined) return hit;
    const v = _shCalc(x, z);
    if (_shCache.size > 250000) _shCache.clear();
    _shCache.set(k, v);
    return v;
  }
  function _shCalc(x, z) {
    const broad = fbm(x * 0.014, z * 0.014);
    const detail = fbm(x * 0.05 + 20, z * 0.05 + 20);
    const micro = fbm(x * 0.14 + 7, z * 0.14 + 7);
    const ridge = Math.pow(fbm(x * 0.045 + 40, z * 0.045 + 40), 1.7);
    const basin = basinAt(x, z);
    const t = tempAt(x, z);
    let h = 30 + broad * 14 + detail * 5 + ridge * 13 + micro * 2.5;   // r186 同步主线程：地面基准 30
    const lakeH = WATER_LEVEL - 1 + basin * 4 + micro * 1.5;   // r184 同步主线程：湖盆更浅
    const wDesert = smoothstep(clamp((0.40 - t) / 0.10, 0, 1));
    const wPlains = smoothstep(clamp(1 - Math.abs(t - 0.455) / 0.14, 0, 1));
    if (basin < 0.34) {
      const k0 = clamp((0.34 - basin) / 0.32, 0, 1);   // r184 同步主线程：湖岸渐变更宽
      const k = smoothstep(k0) * (1 - wDesert * 0.9);
      h = h * (1 - k) + Math.min(h, lakeH) * k;
    }
    if (wDesert > 0) h = h * (1 - wDesert) + (33 + (h - 33) * 0.12 + Math.pow(detail, 1.6) * 1.6) * wDesert;   // r186 同步主线程
    if (wPlains > 0) h = h * (1 - wPlains) + (36 + (h - 36) * 0.28) * wPlains;   // r186 同步主线程
    const dRiver = Math.abs(fbm(x * 0.009 + 500, z * 0.009 + 500) - 0.5);
    const wRiver = smoothstep(clamp(1 - dRiver / 0.14, 0, 1)) * (1 - wDesert);   // r184 同步主线程：河岸渐变更宽
    if (wRiver > 0) h = h * (1 - wRiver) + Math.min(h, WATER_LEVEL - 3 + micro * 1.5) * wRiver;
    return clamp(Math.floor(h), 1, H - 12);
  }
  function biomeAt(x, z, h) {
    if (h <= WATER_LEVEL + 1) return 'shore';
    const t = tempAt(x, z);
    if (t > 0.72) return 'snow';
    if (t < 0.31) return 'desert';
    if (t > 0.52) return 'forest';
    return 'plains';
  }
  function cave(x, y, z) { return vnoise3(x * 0.11, y * 0.16, z * 0.11) + vnoise3(x * 0.22, y * 0.3, z * 0.22) * 0.35; }
  function cellRnd(x, z, salt) {
    return mulberry32(((x * 73856093) ^ (z * 19349663) ^ (salt * 83492791)) >>> 0);
  }
  // ---------- 树（与 game.js plantTree 一致，只调用传入的 put） ----------
  function plantTree(x, h, z, bio, rnd, put) {
    const kind = bio === 'forest' ? (rnd() < 0.5 ? 'spruce' : 'oak') : bio === 'snow' ? 'spruce' : rnd() < 0.5 ? 'birch' : 'oak';
    const trunk = kind === 'spruce' ? 6 : kind === 'birch' ? 6 : 4 + Math.floor(rnd() * 2);
    const woodId = kind === 'spruce' ? 23 : kind === 'birch' ? 21 : 7;
    const leafId = kind === 'spruce' ? 24 : kind === 'birch' ? 22 : 8;
    const snowM = 0;
    const top = h + trunk;
    for (let y = h + 1; y <= top; y++) put(x, y, z, woodId, 0);
    if (kind === 'spruce') {
      for (let t = top - 3; t <= top - 1; t++) {
        const r = t <= top - 2 ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && rnd() < 0.5) continue;
          put(x + dx, t, z + dz, leafId, snowM);
        }
      }
      put(x, top, z, leafId, snowM);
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
  // ---------- genChunk（与 game.js 同逻辑；peek 越界返回 AIR；只产出 blocks/meta） ----------
  function genChunkWorker(cx, cz) {
    const X0 = cx * CS, Z0 = cz * CS;
    const blocks = new Uint8Array(CLEN), meta = new Uint8Array(CLEN);
    const inLocal = (x, z) => x >= X0 && x < X0 + CS && z >= Z0 && z < Z0 + CS;
    const put = (x, y, z, id, m) => {
      if (y < 0 || y >= H || !inLocal(x, z)) return;
      const i = cidx(x & 15, y, z & 15);
      blocks[i] = id; if (m) meta[i] = m;
    };
    const peek = (x, y, z) => {
      if (y < 0 || y >= H) return AIR;
      if (inLocal(x, z)) return blocks[cidx(x & 15, y, z & 15)];
      return AIR;               // worker 无邻区块数据：越界视为空气（见文件头说明，输出仍与主线程一致）
    };
    for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
      const x = X0 + lx, z = Z0 + lz;
      const h = surfaceHeight(x, z);
      const bio = biomeAt(x, z, h);
      for (let y = 0; y <= h; y++) {
        let id;
        if (y === 0) id = 12;
        else if (y === h) id = h >= 48 ? 15 : bio === 'desert' || bio === 'shore' ? 5 : bio === 'snow' ? 15 : h <= WATER_LEVEL ? 2 : 1;   // r186 同步主线程：雪线 48
        else if (y > h - 4) id = bio === 'desert' ? (y > h - 2 ? 5 : 18) : h >= 52 ? 3 : 2;   // r186 同步主线程：石带 52
        else id = 3;
        // r186 同步主线程：洞穴层 + 深层大洞
        if (bio !== 'shore' && y > 8 && y <= h - 10 && (cave(x, y, z) > 0.82 || (y < 24 && vnoise3(x * 0.07, y * 0.09, z * 0.07) > 0.74))) id = AIR;
        put(x, y, z, id, 0);
      }
      if (h < WATER_LEVEL) {
        for (let y = h + 1; y <= WATER_LEVEL; y++) put(x, y, z, WATER, 0);
        if (tempAt(x, z) > 0.72) put(x, WATER_LEVEL, z, 44, 0);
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
    // r186 同步主线程：少量露天矿洞入口（圆顶坑 + 竖井）
    for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < X0 + CS + 3; z++) {
      const r = cellRnd(x, z, 77);
      if (r() >= 0.0035) continue;
      if (Math.abs(x) < 80 && Math.abs(z) < 80) continue;   // r186 同步主线程：出生点保护圈（rndSpawn 半径 ≤60）
      const h = surfaceHeight(x, z);
      if (h <= WATER_LEVEL + 2) continue;
      const bio = biomeAt(x, z, h);
      if (bio === 'shore' || bio === 'desert') continue;
      for (let dy = -2; dy <= 0; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (dx * dx + dy * dy + dz * dz > 6.5) continue;
        if (h + dy < surfaceHeight(x + dx, z + dz)) continue;   // r186 同步主线程：不挖进更高邻列的地表之下
        put(x + dx, h + dy, z + dz, AIR, 0);
      }
      for (let yy = h - 6; yy >= h - 11 && yy > 6; yy--) put(x, yy, z, AIR, 0);
    }
    // r188 同步主线程：地下矿井网络（双层走廊网格 + 交叉竖井/露天入口 + 井内梯子 + 房间/营地箱子）；规则为全局坐标纯函数，跨区块天然连续
    const G = 28, YA = 10, YB = 22;
    const modG = v => ((v % G) + G) % G;
    for (let x = X0; x < X0 + CS; x++) for (let z = Z0; z < Z0 + CS; z++) {
      const mx = modG(x), mz = modG(z), h = surfaceHeight(x, z);
      const inX = mz >= 13 && mz <= 15, inZ = mx >= 13 && mx <= 15;
      if (inX || inZ) for (const base of [YA, YB]) {
        for (let y = base; y <= base + 2; y++) {
          if (y > h - 8) continue;
          if (peek(x, y, z) === AIR) continue;
          put(x, y, z, AIR, 0);
        }
      }
      if (mx === 14 && mz === 14 && h > YB + 6 && !(Math.abs(x) < 80 && Math.abs(z) < 80)) {
        const open = cellRnd(x, z, 91)() < 0.5;
        for (let y = YA + 2; y <= h - 1; y++) put(x, y, z, AIR, 0);
        if (open) {
          const free = (fx, fz) => { const a = peek(fx, h + 1, fz); return a === AIR || a === WATER; };
          if (free(x, z)) {
            for (let dy = 0; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
              if (!free(x + dx, z + dz)) continue;
              if (h + dy > surfaceHeight(x + dx, z + dz)) put(x + dx, h + dy, z + dz, AIR, 0);
            }
            for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
              if (!free(x + dx, z + dz)) continue;
              put(x + dx, h, z + dz, 1, 0);
              for (let y = h + 1; y <= h + 3; y++) put(x + dx, y, z + dz, AIR, 0);
            }
            // r232：营火已移除（同步主线程 genChunk）——营地中心留空，仅保留平台与箱子
            if (free(x + 1, z)) put(x + 1, h + 1, z, 33, 0);
          }
        } else {
          put(x, YA + 1, z, 25, 0);
          put(x, YA, z, 33, 0);
        }
        for (let y = YA + 2; y <= h - 4; y++) {
          if (peek(x, y, z) !== AIR) continue;
          const w = peek(x + 1, y, z);
          if (w !== AIR && w !== WATER && w !== 42) put(x, y, z, 68, 1);
        }
      }
    }
    // r186 同步主线程：矿物深度带重排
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
    for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < Z0 + CS + 3; z++) {
      const r = cellRnd(x, z, 88);
      if (r() >= 0.0016) continue;
      const rad = 2 + Math.floor(r() * 2);
      const hh = surfaceHeight(x, z);
      if (hh - 8 - rad < 6) continue;
      const gy = clamp(12 + Math.floor(r() * 30), 8, hh - 8 - rad);   // r186 同步主线程：晶洞下移深层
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
    for (let x = X0 - 4; x < X0 + CS + 4; x++) for (let z = Z0 - 4; z < Z0 + CS + 4; z++) {
      const r = cellRnd(x, z, 99);
      if (r() >= 0.003) continue;
      const ly = 4 + Math.floor(r() * 4);
      const n = 2 + Math.floor(r() * 3);   // r179：岩浆池更小
      for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > n * n) continue;
        const px = x + dx, pz = z + dz;
        const depth = d2 <= n * n * 0.35 ? 2 : 1;
        for (let k = 0; k < depth; k++) {
          const yy = ly - k;
          if (peek(px, yy, pz) === AIR && peek(px, yy - 1, pz) !== AIR) put(px, yy, pz, 50, 0);
        }
      }
    }
    for (let x = X0 - 3; x < X0 + CS + 3; x++) for (let z = Z0 - 3; z < Z0 + CS + 3; z++) {
      const h = surfaceHeight(x, z);
      const bio = biomeAt(x, z, h);
      if (bio === 'shore' || bio === 'desert' || h < WATER_LEVEL) continue;
      // r186 同步主线程：矿洞入口圆顶会挖掉候选列及邻列地表——被挖列不种树（树干基底悬空）
      let carved = false;
      for (let dx = -2; dx <= 2 && !carved; dx++) for (let dz = -2; dz <= 2 && !carved; dz++) {
        const xc = x - dx, zc = z - dz;
        if (cellRnd(xc, zc, 77)() >= 0.0035) continue;
        if (Math.abs(xc) < 80 && Math.abs(zc) < 80) continue;
        const hc = surfaceHeight(xc, zc);
        if (hc <= WATER_LEVEL + 2) continue;
        const bb = biomeAt(xc, zc, hc);
        if (bb === 'shore' || bb === 'desert') continue;
        if (h < hc - 2 || h > hc) continue;
        if (dx * dx + (h - hc) * (h - hc) + dz * dz > 6.5) continue;
        carved = true;
      }
      if (carved) continue;
      const r = cellRnd(x, z, 1);
      const density = bio === 'forest' ? 0.05 : bio === 'snow' ? 0.045 : 0.018;
      if (r() < density) plantTree(x, h, z, bio, r, put);
    }
    for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
      const x = X0 + lx, z = Z0 + lz;
      const h = surfaceHeight(x, z);
      if (h <= WATER_LEVEL - 1 || peek(x, h + 1, z) !== AIR) continue;
      const surface = peek(x, h, z);
      const r = cellRnd(x, z, 2);
      if (surface === 1) {
        const bio = biomeAt(x, z, h);
        const p = r();
        if (bio === 'plains' && p < 0.22) put(x, h + 1, z, r() < 0.7 ? 38 : (r() < 0.5 ? 39 : 40), 0);
        else if (bio === 'forest' && p < 0.07) put(x, h + 1, z, 38, 0);
        // r184：枯树分支删除（同步主线程；用户反馈地表空树干太多）
      } else if (surface === 5 && biomeAt(x, z, h) === 'desert' && r() < 0.022) {
        const ht = 2 + (r() < 0.4 ? 1 : 0);
        for (let k = 1; k <= ht; k++) {
          if (peek(x, h + k, z) !== AIR) break;
          put(x, h + k, z, 41, k === ht ? 1 : 0);
        }
      } else if (surface === 5 && h >= WATER_LEVEL - 1 && h <= WATER_LEVEL + 2 && r() < 0.06) {
        const n = 1 + Math.floor(r() * 3);
        for (let k = 1; k <= n; k++) { if (peek(x, h + k, z) !== AIR) break; put(x, h + k, z, 51, 0); }
      } else if (surface === 15 && r() < 0.04) {
        put(x, h + 1, z, 52, 0);
      }
    }
    return { blocks, meta };
  }
  // ---------- 消息处理 ----------
  self.onmessage = (e) => {
    const d = e.data || {};
    if (typeof d.seed === 'number') setSeed(d.seed);   // r178：同步世界种子
    const out = genChunkWorker(d.cx, d.cz);
    self.postMessage({ id: d.id, cx: d.cx, cz: d.cz, blocks: out.blocks, meta: out.meta }, [out.blocks.buffer, out.meta.buffer]);
  };
};
