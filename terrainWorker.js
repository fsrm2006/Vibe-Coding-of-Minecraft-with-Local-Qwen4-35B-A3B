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
  const AIR = 0, WATER = 11, H = 96, CS = 16, WATER_LEVEL = 13;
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
    let h = 8 + broad * 14 + detail * 5 + ridge * 13 + micro * 2.5;
    const lakeH = WATER_LEVEL - 2 + basin * 6 + micro * 2;
    const wDesert = smoothstep(clamp((0.40 - t) / 0.10, 0, 1));
    const wPlains = smoothstep(clamp(1 - Math.abs(t - 0.455) / 0.14, 0, 1));
    if (basin < 0.34) {
      const k0 = clamp((0.34 - basin) / 0.22, 0, 1);
      const k = smoothstep(k0) * (1 - wDesert * 0.9);
      h = h * (1 - k) + Math.min(h, lakeH) * k;
    }
    if (wDesert > 0) h = h * (1 - wDesert) + (13 + (h - 13) * 0.12 + Math.pow(detail, 1.6) * 1.6) * wDesert;
    if (wPlains > 0) h = h * (1 - wPlains) + (18 + (h - 18) * 0.28) * wPlains;
    const dRiver = Math.abs(fbm(x * 0.009 + 500, z * 0.009 + 500) - 0.5);
    const wRiver = smoothstep(clamp(1 - dRiver / 0.10, 0, 1)) * (1 - wDesert);
    if (wRiver > 0) h = h * (1 - wRiver) + Math.min(h, WATER_LEVEL - 3 + micro * 1.5) * wRiver;
    return clamp(Math.floor(h), 1, H - 12);
  }
  function canyonAt(x, z) { const d = Math.abs(fbm(x * 0.006 + 700, z * 0.006 + 700) - 0.5); return smoothstep(clamp(1 - d / 0.004, 0, 1)); }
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
      const cw = canyonAt(x, z);
      const cDepth = cw > 0.05 ? Math.floor(1 + 2 * cw) : 0;
      for (let y = 0; y <= h; y++) {
        let id;
        if (y === 0) id = 12;
        else if (y === h) id = h >= 44 ? 15 : bio === 'desert' || bio === 'shore' ? 5 : bio === 'snow' ? 15 : h <= WATER_LEVEL ? 2 : 1;
        else if (y > h - 4) id = bio === 'desert' ? (y > h - 2 ? 5 : 18) : h >= 40 ? 3 : 2;
        else id = 3;
        if (bio !== 'shore' && y > 3 && y <= h - 9 && cave(x, y, z) > 0.84) id = AIR;
        if (cDepth && y > 3 && y >= h - cDepth) id = AIR;
        put(x, y, z, id, 0);
      }
      if (h < WATER_LEVEL - 1 && cellRnd(x, z, 61)() < 0.012) {
        const ph = 1 + Math.floor(cellRnd(x, z, 62)() * 3);
        for (let k = 0; k <= ph; k++) put(x, WATER_LEVEL + k, z, k === ph ? 15 : 3, 0);
      }
      if (h < WATER_LEVEL) {
        const wTop = cDepth ? Math.max(4, h - cDepth) : h + 1;
        for (let y = wTop; y <= WATER_LEVEL; y++) put(x, y, z, WATER, 0);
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
    const ORES = [[19, 0.020, 48, 4, 6], [20, 0.013, 22, 4, 5], [34, 0.005, 13, 3, 4], [35, 0.006, 16, 3, 5], [36, 0.004, 10, 2, 3]];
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
      if (hh - 5 - rad < 6) continue;
      const gy = clamp(10 + Math.floor(r() * 24), 8, hh - 5 - rad);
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
      if (bio === 'shore' || bio === 'desert' || h < WATER_LEVEL || canyonAt(x, z) > 0.02) continue;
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
        else if (bio !== 'desert' && p < 0.085) {
          const n = 2 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const ox = x + (k % 2), oz = z + Math.floor(k / 2);
            const hh = surfaceHeight(ox, oz);
            if (peek(ox, hh + 1, oz) === AIR) put(ox, hh + 1, oz, 4, 0);
          }
        }
        else if (p < 0.09 && r() < 0.3) {
          const n = 3 + Math.floor(r() * 2);
          for (let k = 1; k <= n; k++) { if (peek(x, h + k, z) !== AIR) break; put(x, h + k, z, 7, 0); }
        }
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
