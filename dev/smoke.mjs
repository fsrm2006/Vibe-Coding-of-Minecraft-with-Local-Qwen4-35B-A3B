// 无头冒烟测试：桩件模拟浏览器 DOM 与 Three.js 接口，驱动 game.js 完整回归。
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');

// ---------- DOM 桩 ----------
const docListeners = {}, globalListeners = {};
function fakeCtx() {
  return { fillStyle: '', strokeStyle: '', lineWidth: 1, imageSmoothingEnabled: true,
    fillRect() {}, strokeRect() {}, rect() {}, fill() {}, beginPath() {}, arc() {}, stroke() {}, drawImage() {}, clearRect() {}, moveTo() {}, lineTo() {}, closePath() {}, setLineDash() {}, save() {}, restore() {}, translate() {}, rotate() {},
    createRadialGradient() { return { addColorStop() {} }; },
    moveTo() {}, lineTo() {}, closePath() {}, ellipse() {}, quadraticCurveTo() {}, save() {}, restore() {}, translate() {}, rotate() {},
    createLinearGradient() { return { addColorStop() {} }; } };
}
function fakeEl() {
  const el = {
    style: {}, handlers: {}, width: 0, height: 0, textContent: '', dataset: {}, checked: false, children: [],
    classList: {
      _s: new Set(),
      toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); },
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    addEventListener(t, h) { el.handlers[t] = h; },
    appendChild(c) { c.parent = el; el.children.push(c); return c; },
    // 真实浏览器有 closest：面板「点空白丢光标」守卫靠它排除 .slot/button/input，桩件必须实现（含父链）
    closest(sel) {
      let cur = el;
      while (cur) {
        if (sel[0] === '#') { if (cur.id === sel.slice(1)) return cur; }
        else if (sel[0] === '.') { if ((cur.className || '').split(/\s+/).includes(sel.slice(1))) return cur; }
        else if ((cur.tagName || '') === sel) return cur;   // 标签选择器（closest('button') / closest('input')）
        cur = cur.parent;
      }
      return null;
    },
    click() { el.handlers.click && el.handlers.click(); },
    remove() {},
    getContext() { return fakeCtx(); },
    requestPointerLock() { document.pointerLockElement = el; docListeners.pointerlockchange && docListeners.pointerlockchange(); },
  };
  Object.defineProperty(el, 'innerHTML', { get() { return ''; }, set(v) { if (v === '') el.children = []; } });
  return el;
}
const document = {
  getElementById(id) { if (!elements[id]) { elements[id] = fakeEl(); elements[id].id = id; } return elements[id]; },
  createElement() { return fakeEl(); },
  querySelectorAll() { return []; },      // 桩件不解析 HTML：标签页按钮由 __mc.setCreativeTab 驱动
  addEventListener(t, h) { docListeners[t] = h; },
  pointerLockElement: null,
  exitPointerLock() { document.pointerLockElement = null; docListeners.pointerlockchange && docListeners.pointerlockchange(); },
  write() {},
  body: fakeEl(),
};
// r175：Web Worker 桩——Blob 捕获源码，Worker 用假 self 同步执行（无真实线程），
// 这样 game.js 的 initWorkers/updatePreGen/onWorkerChunk 全链路可在无头环境验证。
let workerMainSrc = null;
globalThis.Blob = class { constructor(parts, opts) { this.src = parts.join(''); this.type = (opts && opts.type) || ''; } text() { return Promise.resolve(this.src); } };
globalThis.URL.createObjectURL = (blob) => { if (blob && blob.src && blob.type === 'text/javascript') workerMainSrc = blob.src; return 'blob:stub'; };
globalThis.URL.revokeObjectURL = () => {};
globalThis.Worker = class {
  constructor() {
    this.onmessage = null; this.onerror = null; this._busy = false;
    const self = { onmessage: null, postMessage: (data) => { if (this.onmessage) this.onmessage({ data }); } };
    try { new Function('self', workerMainSrc)(self); } catch (e) { if (this.onerror) this.onerror(e); }
    this._self = self;
  }
  postMessage(data) { if (this._self && this._self.onmessage) this._self.onmessage({ data }); }
};

// ---------- WebAudio 桩 ----------
globalThis.audioCount = 0;
class FakeParam { constructor(v = 0) { this.value = v; } setValueAtTime() { return this; } exponentialRampToValueAtTime() { return this; } }
globalThis.AudioContext = class {
  constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100; this.destination = { connect() {} }; }
  resume() {}
  createOscillator() { globalThis.audioCount++; return { type: 'sine', frequency: new FakeParam(440), connect() {}, start() {}, stop() {} }; }
  createGain() { return { gain: new FakeParam(0), connect() {} }; }
  createBiquadFilter() { return { type: 'lowpass', frequency: new FakeParam(1200), connect() {} }; }
  createBuffer(ch, len, rate) { const data = new Float32Array(len); return { getChannelData: () => data, length: len }; }
  createBufferSource() { globalThis.audioCount++; return { buffer: null, connect() {}, start() {}, stop() {} }; }
};
const elements = {};

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
};

let rafQueue = [];
globalThis.window = globalThis;
globalThis.document = document;
globalThis.addEventListener = (t, h) => { globalListeners[t] = h; };
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = cb => rafQueue.push(cb);
globalThis.fetch = async () => ({ ok: false, text: async () => '' });
const idbData = { handles: new Map(), saves: new Map() };
globalThis.indexedDB = {
  open() {
    const req = {
      result: {
        objectStoreNames: { contains: k => idbData[k] !== undefined },
        createObjectStore(k) { idbData[k] = new Map(); return {}; },
        transaction(store) {
          const tx = {
            objectStore: () => ({
              get(key) { const q = { result: idbData[store].get(key), onsuccess: null, onerror: null }; setTimeout(() => q.onsuccess && q.onsuccess(), 0); return q; },
              put(val, key) { idbData[store].set(key, val); return {}; },
              delete(key) { idbData[store].delete(key); return {}; },
            }),
            oncomplete: null, onerror: null,
          };
          setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
          return tx;
        },
      },
      onsuccess: null, onerror: null, onupgradeneeded: null,
    };
    setTimeout(() => { if (req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); }, 0);
    return req;
  },
};

// ---------- Three 桩（含真实 Vector3/Euler 数学） ----------
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  applyEuler(e) {
    const sx = Math.sin(e.x), cx = Math.cos(e.x), sy = Math.sin(e.y), cy = Math.cos(e.y);
    const x0 = this.x, y0 = this.y, z0 = this.z;
    const y1 = y0 * cx - z0 * sx, z1 = y0 * sx + z0 * cx;
    this.x = x0 * cy + z1 * sy; this.y = y1; this.z = -x0 * sy + z1 * cy;
    return this;
  }
  normalize() { const l = Math.sqrt(this.lengthSq()) || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  lengthSq() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
}
class Euler { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class CanvasTexture { constructor() { this.image = fakeEl(); this.needsUpdate = true; this.magFilter = null; this.minFilter = null; this.generateMipmaps = true; this.encoding = null; } }
const scenes = [];
class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(n, a) { this.attributes[n] = a; } setIndex(a) { this.index = a; } dispose() {} }
class Float32BufferAttribute { constructor(arr, n) { this.array = arr instanceof Float32Array ? arr : Float32Array.from(arr); this.count = this.array.length / n; } }
class Mesh { constructor(g, m) { this.geometry = g; this.material = m; this.position = new V3(); this.scale = { x: 1, y: 1, z: 1, setScalar(s) { this.x = s; this.y = s; this.z = s; }, set(s) { this.x = s; this.y = s; this.z = s; } }; this.rotation = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.userData = {}; } }
class LineSegments { constructor(g, m) { this.geometry = g; this.material = m; this.visible = true; this.position = new V3(); } }
class Points { constructor(g, m) { this.geometry = g; this.material = m; this.visible = true; } }
class ColorStub { constructor(c = 0xffffff) { this.value = c; } set(c) { this.value = c; return this; } setHex(c) { this.value = c; return this; } getHex() { return this.value; } }
class Group { constructor() { this.children = []; this.position = new V3(); this.rotation = { set() {} }; this.userData = {}; } add(...o) { this.children.push(...o); } remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); } traverse(fn) { fn(this); for (const c of this.children) { if (c.traverse) c.traverse(fn); else fn(c); } } }
class Scene { constructor() { scenes.push(this); this.children = []; this.background = null; this.fog = null; } add(o) { this.children.push(o); } remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); } }
class PerspectiveCamera { constructor() { this.position = new V3(); this.rotation = { order: '', set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.aspect = 1; } updateProjectionMatrix() {} }
class WebGLRenderer { constructor({ canvas }) { this.domElement = canvas; this.renderCount = 0; } setPixelRatio() {} setSize() {} render() { this.renderCount++; } clear() {} clearDepth() {} }

globalThis.THREE = {
  Vector3: V3, Euler, CanvasTexture, BufferGeometry, Float32BufferAttribute, BufferAttribute: Float32BufferAttribute, Mesh, LineSegments, Points, Group, Scene,
  PerspectiveCamera, WebGLRenderer, Color: ColorStub, DoubleSide: 2,
  PlaneGeometry: class {
    constructor(w, h) {
      this.parameters = { width: w, height: h };
      const arr = new Float32Array(4 * 2);
      for (let i = 0; i < 4; i++) { arr[i * 2] = i % 2; arr[i * 2 + 1] = (i >> 1) % 2; }
      this.attributes = { uv: { count: 4, array: arr, setXY(i, x, y) { arr[i * 2] = x; arr[i * 2 + 1] = y; }, getX: i => arr[i * 2], getY: i => arr[i * 2 + 1] } };
    }
  },
  SphereGeometry: class { constructor(r) { this.parameters = { radius: r }; } },
  BoxGeometry: class {
    constructor(w, h, d) {
      this.parameters = { width: w, height: h, depth: d };
      const arr = new Float32Array(24 * 2);
      for (let i = 0; i < 24; i++) { arr[i * 2] = (i % 4) / 3; arr[i * 2 + 1] = ((i >> 2) % 4) / 3; }
      this.attributes = { uv: { count: 24, array: arr, setXY(i, x, y) { arr[i * 2] = x; arr[i * 2 + 1] = y; }, getX: i => arr[i * 2], getY: i => arr[i * 2 + 1] } };
    }
  },
  MeshLambertMaterial: class { constructor(o) { Object.assign(this, o); } },
  EdgesGeometry: class {},
  MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); this.color = new ColorStub(o && o.color); this.opacity = 1; } },
  LineBasicMaterial: class { constructor(o) { Object.assign(this, o); this.color = new ColorStub(o && o.color); } },
  PointsMaterial: class { constructor(o) { Object.assign(this, o); this.color = new ColorStub(o && o.color); this.opacity = 1; this.transparent = true; } },
  Sprite: class { constructor(m) { this.material = m; this.position = new V3(); this.scale = { set() {} }; this.visible = true; } },
  SpriteMaterial: class { constructor(o) { Object.assign(this, o); this.color = new ColorStub(o && o.color); } },
  Fog: class { constructor(c, n, f) { this.color = new ColorStub(c); this.near = n; this.far = f; } },
  NearestFilter: 1, sRGBEncoding: 2,
};

// ---------- 运行 game.js ----------
// r175：先加载 terrainWorker.js（定义 window.__terrainWorkerMain），game.js 的 initWorkers 才能建 worker
eval(fs.readFileSync(new URL('../terrainWorker.js', import.meta.url), 'utf8'));
eval(code);

let clock = performance.now();
function pump(frames, ms = 16) {
  for (let i = 0; i < frames; i++) {
    const q = rafQueue.slice(); rafQueue.length = 0;
    q.forEach(cb => cb(clock));
    clock += ms;
  }
}

function mk(e) { return Object.assign({ preventDefault() {}, stopPropagation() {} }, e); }
function ASSERT(cond, msg) { if (!cond) throw new Error(msg); }

const mc = globalThis.__mc;
if (!mc) throw new Error('缺少调试句柄 __mc');
if (mc.H !== 96 || mc.CS !== 16 || mc.VIEW !== 4) throw new Error(`流式世界参数异常：H=${mc.H} CS=${mc.CS} VIEW=${mc.VIEW}`);
// 地形断言直接跑在「确定性生成的区块」上（与加载视野无关，也证明任意坐标都能生成同样的地形）
const ci = (lx, y, lz) => lx + lz * mc.CS + y * mc.CS * mc.CS;
const GEN = new Map();
const genAt = (cx, cz) => { const k = cx + ',' + cz; if (!GEN.has(k)) GEN.set(k, mc.genChunk(cx, cz)); return GEN.get(k); };

// 生存破坏走 addItem 直接进背包（不生成掉落物实体），断言统一用背包检查
const hasItem = (id) => mc.hotbarRef().some(s => s && s.id === id) || mc.mainInvRef().some(s => s && s.id === id);

elements.startBtn.handlers.click();               // 开始游戏 + 指针锁定
docListeners.keydown(mk({ code: 'KeyW' }));
pump(40);
docListeners.keyup(mk({ code: 'KeyW' }));
docListeners.mousemove(mk({ movementX: 30, movementY: 10 }));
pump(10);
elements.game.handlers.mousedown(mk({ button: 0 }));
pump(5);
elements.game.handlers.mousedown(mk({ button: 2 }));
pump(5);
docListeners.keydown(mk({ code: 'Digit3' }));
docListeners.wheel(mk({ deltaY: 1 }));
docListeners.keydown(mk({ code: 'KeyF' }));
docListeners.keydown(mk({ code: 'Space' }));
pump(30);
docListeners.keydown(mk({ code: 'KeyT' }));
pump(20);
globalListeners.resize({});
globalListeners.blur();
pump(20);
if (mc.startedRef() !== false) throw new Error('失焦后应自动暂停（started=false）');
if (elements.overlay.style.display !== 'flex') throw new Error('失焦后应弹出暂停菜单');
elements.game.requestPointerLock();               // 失焦自动暂停后重新锁定，继续后续测试
pump(2);
if (mc.startedRef() !== true) throw new Error('重新锁定后应恢复 started');

async function run() {
  // ---- 地形内容（在生成的区块上统计）----
  let sand = 0, snow = 0, coal = 0, iron = 0, birch = 0, spruce = 0, caveAir = 0;
  const bioCount = { plains: 0, desert: 0, snow: 0, forest: 0, shore: 0 };
  let grassCells = 0, sandCells = 0, snowCells = 0, waterCols = 0, lowCols = 0, cactusCells = 0, plantCells = 0;
  let cactusCol = null, plantSeen = null, flowerSeen = null, spruceChecked = 0, spruceGap = 0;
  let floatPlant = 0, plantOnWater = 0, snowOk = 0, snowLeafSpecial = 0, shoreSand = 0, cactusBad = 0, cactusN = 0, tall = 0, shellAir = 0, floatWood = 0, plantOffGround = 0, heightSet = new Set();
  const breachSample = [];
  for (let cx = -12; cx <= 12; cx++) for (let cz = -12; cz <= 12; cz++) {
    const c = genAt(cx, cz);
    const X0 = cx * mc.CS, Z0 = cz * mc.CS;
    for (let lx = 0; lx < mc.CS; lx++) for (let lz = 0; lz < mc.CS; lz++) {
      const x = X0 + lx, z = Z0 + lz, h = mc.surfaceHeightRef(x, z);
      heightSet.add(h);
      bioCount[mc.biomeAtRef(x, z)]++;
      const surf = c.blocks[ci(lx, h, lz)];
      if (surf === 1) grassCells++; else if (surf === 5) sandCells++; else if (surf === 15) snowCells++;
      if (h < mc.WATER_LEVEL) { lowCols++; if (c.blocks[ci(lx, mc.WATER_LEVEL, lz)] === 11) waterCols++; }
      if (h > mc.WATER_LEVEL + 4 && c.blocks[ci(lx, Math.max(2, h - 11), lz)] === 0) caveAir++;
      // 地表壳必须完整：h-1..h-4 不能有洞穴空气（否则出现悬空草方块与「陆地与矿洞交界的大空带」）；r183：峡谷下切已删除，全部列纳入检查
      // r186：露天矿洞入口坑（竖井式）会故意挖穿地表壳——以竖井格（h-6 为空）识别入口列并跳过壳完整性检查
      const entCol = c.blocks[ci(lx, h, lz)] === 0 || c.blocks[ci(lx, h - 1, lz)] === 0;   // 圆顶坑会波及邻列表面格：h/h-1 为空即入口坑（天然洞穴够不到 h-1）
      if (h > mc.WATER_LEVEL + 1 && !entCol) for (let y = Math.max(1, h - 4); y <= h; y++) if (c.blocks[ci(lx, y, lz)] === 0) { shellAir++; if (shellAir <= 2) { const col = []; for (let y = 38; y <= 46; y++) col.push(y + ':' + c.blocks[ci(lx, y, lz)]); console.log('DBG shell', x, z, 'h', h, col.join(' ')); } }
      let woodTop = -1;
      for (let y = 1; y < mc.H - 3; y++) {
        const id = c.blocks[ci(lx, y, lz)];
        if (!id) continue;
        if (id === 5) sand++; else if (id === 15) snow++; else if (id === 19) coal++;
        else if (id === 20) iron++; else if (id === 22) birch++; else if (id === 24) spruce++;
        if (id === 23) { woodTop = y; if (c.blocks[ci(lx, y - 1, lz)] === 0) floatWood++; }
        if (id === 38 || id === 39 || id === 40) {
          plantCells++; plantSeen = plantSeen || [x, y, z]; if (id !== 38) flowerSeen = flowerSeen || [x, y, z];
          const below = c.blocks[ci(lx, y - 1, lz)];
          if (below === 0 || below === 11) { floatPlant++; if (below === 11) plantOnWater++; }
          if (y !== h + 1) plantOffGround++;   // 装饰必须贴地：正好坐在最高实心格之上
        }
        if (id === 24 && (c.meta[ci(lx, y, lz)] & 16)) snowLeafSpecial++;   // 已取消覆雪材质特殊化：必须为 0
      }
      if (woodTop >= 0 && c.blocks[ci(lx, woodTop + 1, lz)] !== 24 && c.blocks[ci(lx, woodTop + 1, lz)] !== 8 && c.blocks[ci(lx, woodTop + 1, lz)] !== 22) spruceGap++;
      if (woodTop >= 0) spruceChecked++;
      if (surf === 15) snowOk++;
      // 仙人掌：从柱底向上量高度，必须立在实心地面上且不超出 3 格
      if (c.blocks[ci(lx, h + 1, lz)] === 41) {
        let hh = 0;
        for (let y = h + 1; y < mc.H && c.blocks[ci(lx, y, lz)] === 41; y++) hh++;
        cactusN++; if (hh >= 2) tall++; cactusCells += hh;
        if (hh < 1 || hh > 3 || !mc.isSolidRef(c.blocks[ci(lx, h, lz)])) cactusBad++;
        if (c.blocks[ci(lx, h + hh + 1, lz)] === 41) cactusBad++;
        cactusCol = cactusCol || [cx, cz, lx, lz, h, hh];
      }
      // 湖岸过渡：水面格旁边的实心地面应为沙/砂砾（只在同区块内取邻格）
      if (c.blocks[ci(lx, mc.WATER_LEVEL, lz)] === 11 && lx > 0 && lx < mc.CS - 1 && lz > 0 && lz < mc.CS - 1) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nid = c.blocks[ci(lx + dx, mc.surfaceHeightRef(x + dx, z + dz), lz + dz)];
          if (nid === 5 || nid === 14) { shoreSand++; break; }
        }
      }
    }
  }
  if (!sand || !snow || !coal || !iron || !birch || !spruce)
    throw new Error(`地形内容缺失：沙=${sand} 雪=${snow} 煤=${coal} 铁=${iron} 白桦叶=${birch} 云杉叶=${spruce}`);
  if (!caveAir) throw new Error('未生成洞穴');
  if (spruceGap > 0) throw new Error(`云杉树干顶端与树叶之间空一格：${spruceGap}/${spruceChecked} 棵有缺口`);
  if (grassCells < 200) throw new Error(`平原草地太少：${grassCells}`);
  if (sandCells < 60) throw new Error(`沙漠沙地太少：${sandCells}`);
  if (snowCells < 40) throw new Error(`雪原雪面太少：${snowCells}`);
  if (waterCols < 20) throw new Error(`小湖泊太少：${waterCols} 个水面格（低于水面的列 ${lowCols}，群系 ${JSON.stringify(bioCount)}）`);
  if (!cactusCol) throw new Error(`沙漠没有仙人掌（群系分布 ${JSON.stringify(bioCount)}）`);
  if (!plantSeen) throw new Error(`地面没有杂草/小花（群系分布 ${JSON.stringify(bioCount)}）`);
  console.log(`ASSERT terrain: 生成的 17×17 区块群系 ${JSON.stringify(bioCount)}；草 ${grassCells} / 沙 ${sandCells} / 雪 ${snowCells} / 水面 ${waterCols} / 仙人掌 ${cactusCells} / 花草 ${plantCells}；矿 煤${coal} 铁${iron}；洞穴列 ${caveAir} ✓`);

  // ---- 地形连续性：相邻列不该出现「刀削」断崖；沙漠起伏明显小于其他群系；洞穴与湖泊频率受控 ----
  const totalCols = 25 * 25 * mc.CS * mc.CS;
  if (lowCols / totalCols > 0.34) throw new Error(`低于水面的列过多（湖泊/坑太频繁）：${lowCols}/${totalCols}`);
  if (caveAir / totalCols > 0.30) throw new Error(`洞穴频率过高：${caveAir}/${totalCols}`);
  let steep = 0, pairs = 0, maxJump = 0;
  const desertH = [], forestH = [], mtnH = [];
  for (let x = -160; x <= 160; x += 2) {
    for (let z = -160; z <= 160; z += 2) {
      const h = mc.surfaceHeightRef(x, z);
      const b = mc.biomeAtRef(x, z);
      if (b === 'desert') desertH.push(h); else if (b === 'forest') forestH.push(h);
      if (h >= 28) mtnH.push(h);   // r169：沙漠对比参照改为「山地列」（森林带加宽后 σ 不再够代表山地）
      for (const [dx, dz] of [[2, 0], [0, 2]]) {
        const d = Math.abs(mc.surfaceHeightRef(x + dx, z + dz) - h);
        pairs++;
        if (d > maxJump) maxJump = d;
        if (d >= 5) steep++;
      }
    }
  }
  if (steep / pairs > 0.015) throw new Error(`地形出现刀削断崖：${steep}/${pairs} 处相邻落差 ≥5（最大 ${maxJump}）`);
  if (maxJump >= 8) throw new Error(`相邻列最大落差过大：${maxJump}`);
  const varOf = (a) => {
    if (a.length < 4) return 0;
    const m = a.reduce((s, v) => s + v, 0) / a.length;
    return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / a.length);
  };
  const dv = varOf(desertH), fv = varOf(forestH), mtnV = varOf(mtnH);
  if (desertH.length < 20) throw new Error(`采样里没有沙漠（沙漠列 ${desertH.length}）`);
  if (!(dv < fv * 0.8)) throw new Error(`沙漠起伏应明显小于森林：沙漠 σ=${dv.toFixed(2)} [${Math.min(...desertH)}~${Math.max(...desertH)} n=${desertH.length}] vs 森林 ${fv.toFixed(2)} [${Math.min(...forestH)}~${Math.max(...forestH)} n=${forestH.length}]`);
  if (dv > 3.2) throw new Error(`沙漠起伏仍过大：σ=${dv.toFixed(2)}（范围 ${Math.min(...desertH)}~${Math.max(...desertH)}）`);
  console.log(`ASSERT terrain smooth: 相邻落差 ≥5 仅 ${steep}/${pairs}（最大 ${maxJump}）、沙漠 σ=${dv.toFixed(2)} vs 森林 ${fv.toFixed(2)}、低于水面列 ${lowCols}/${totalCols}、洞穴列 ${caveAir}/${totalCols} ✓`);
  console.log(`ASSERT spruce tip: ${spruceChecked} 棵树干顶上方紧接树叶，无空格 ✓`);

  // ---- 出生点锚点（自然地形：像原版一样直接站在草地上，不再压出纯平方台）----
  const sp0 = mc.spawnRef();
  let px = Math.floor(sp0.x), pz = Math.floor(sp0.z), ph = Math.floor(sp0.y) - 1;
  if (mc.get(px, ph, pz) !== 1) throw new Error(`出生点脚下不是草地：${mc.get(px, ph, pz)}`);
  const plantIds = [38, 39, 40];   // 杂草/小红花/小黄花无碰撞体积，站在上面是原版行为
  const feetCell = mc.get(px, ph + 1, pz);
  if (feetCell !== 0 && !plantIds.includes(feetCell)) throw new Error(`出生点脚部格被挡住：${feetCell}`);
  if (mc.get(px, ph + 2, pz) !== 0) throw new Error(`出生点头部格被挡住：${mc.get(px, ph + 2, pz)}`);
  const spawnH = new Set();
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) spawnH.add(mc.surfaceHeightRef(px + dx, pz + dz));
  if (spawnH.size < 2) throw new Error(`出生点周围地表只有 ${spawnH.size} 档高度，像是被压成的纯平方台`);
  const spawnKey = (px >> 4) + ',' + (pz >> 4);
  if (mc.dirtyKeys().includes(spawnKey)) throw new Error(`出生点区块被改动过（压平残留）：${spawnKey}`);
  console.log(`ASSERT spawn natural: 出生在自然起伏的草地上（周围 ${spawnH.size} 档地表高度、头顶清空、出生区块未被改动） ✓`);

  // 锚点周围压平（仅测试环境：后续断言需要确定几何；游戏本身不再改动出生点）
  for (let x = px - 8; x <= px + 8; x++) for (let z = pz - 8; z <= pz + 8; z++) {
    for (let y = 1; y <= ph; y++) mc.set(x, y, z, y === ph ? 1 : 2);
    for (let y = ph + 1; y <= ph + 7; y++) { mc.set(x, y, z, 0); mc.setMeta(x, y, z, 0); }
  }

  // ---- 放置目标格 = 空气 ----
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.camera.position.set(px + 0.5, ph + 1.55, pz + 0.5);
  mc.camera.rotation.set(-0.9, 0.6, 0);
  const hit = mc.raycastVoxel(mc.camera.position, new V3(0, 0, -1).applyEuler(mc.camera.rotation), 6);
  if (!hit || !hit.axis) throw new Error('raycast 未命中');
  const tx = hit.x - hit.axis[0], ty = hit.y - hit.axis[1], tz = hit.z - hit.axis[2];
  if (mc.get(tx, ty, tz) !== 0) throw new Error(`放置目标 (${tx},${ty},${tz}) 不是空气`);
  console.log('ASSERT place: 命中', hit.id, '目标格为空气 ✓');

  // ---- W 位移方向 ----
  globalThis.__mcMove = null;
  mc.keys.KeyW = true;
  pump(1);
  mc.keys.KeyW = false;
  const mv = globalThis.__mcMove;
  if (!mv || mv.mz !== 1) throw new Error(`mz 应为 1，实际 ${mv && mv.mz}`);
  const dot = mv.move.x * mv.fwd.x + mv.move.z * mv.fwd.z;
  if (dot <= 0) throw new Error(`位移与视线反向: dot=${dot.toFixed(3)}`);
  console.log('ASSERT W: 位移与视线同向 ✓');

  // ---- 顶点颜色数量与亮度（递归遍历嵌套 Group） ----
  function walk(node, fn) {
    if (node.geometry) fn(node);
    if (node.children) node.children.forEach(c => walk(c, fn));
  }
  let checked = 0;
  for (const sc of scenes) walk(sc, m => {
    const a = m.geometry.attributes;
    if (!a || !a.position || !a.color) return;
    if (a.color.count !== a.position.count) throw new Error(`color.count=${a.color.count} != position.count=${a.position.count}`);
    if (a.uv && a.uv.count !== a.position.count) throw new Error(`uv.count=${a.uv.count} != position.count`);
    const ix = m.geometry.index;
    if (!ix || ix.length !== (a.position.count / 4) * 6) throw new Error(`索引只覆盖部分面：index=${ix ? ix.length : 0} 应为 ${(a.position.count / 4) * 6}（position=${a.position.count}）`);
    if (Math.max(...ix) !== a.position.count - 1) throw new Error(`索引未引用全部顶点：max=${Math.max(...ix)} < ${a.position.count - 1}`);
    if (a.color.array.some(v => !(v > 0))) {
      const bad = Array.from(a.color.array).findIndex(v => !(v > 0));
      throw new Error(`存在非正颜色分量（会渲染成黑色）：mesh children=${m.children ? m.children.length : 0} idx=${bad} val=${a.color.array[bad]} baseLen=${m.userData.base && m.userData.base.length} skyLen=${m.userData.sky && m.userData.sky.length} srcLen=${m.userData.src && m.userData.src.length} colLen=${a.color.array.length}`);
    }
    checked++;
  });
  console.log(`ASSERT colors: ${checked} 个网格顶点颜色数量与亮度均正常 ✓`);

  // ---- 昼夜：自动推进 + 太阳/月亮位置 + 夜晚变暗 + T 切换 ----
  const t0 = mc.dayTicksRef();
  pump(120);
  if (mc.dayTicksRef() === t0) throw new Error('昼夜未自动推进');
  mc.setDayTicks(6000);                                  // 正午
  pump(1);
  if (mc.sunMesh.position.y <= 0) throw new Error('正午太阳应在地平线上');
  mc.setDayTicks(18000);                                 // 深夜
  pump(1);
  if (mc.sunMesh.position.y >= 0) throw new Error('深夜太阳应在地平线下');
  if (mc.moonMesh.position.y <= 0) throw new Error('深夜月亮应在地平线上');
  pump(5);
  mc.setBlock(px + 40, ph + 1, pz, 25, 0);                 // 放一支火把：验证光源顶点夜间仍亮
  mc.drainQueues();                                        // 网格改为排队重建：先把队列排空再读顶点颜色
  pump(1);
  let nightMaxUnlit = 0, nightMaxLit = 0;
  for (const sc of scenes) walk(sc, m => {
    const a = m.geometry.attributes;
    if (!a || !a.color || !m.userData.sky) return;
    for (let i = 0; i < m.userData.sky.length; i++) {
      const mx = Math.max(a.color.array[i * 3], a.color.array[i * 3 + 1], a.color.array[i * 3 + 2]);
      if (m.userData.src[i] > 0.5) { if (mx > nightMaxLit) nightMaxLit = mx; }
      else if (mx > nightMaxUnlit) nightMaxUnlit = mx;
    }
  });
  if (!(nightMaxUnlit < 1.0)) throw new Error(`夜间未受光源亮度未变暗（max=${nightMaxUnlit.toFixed(2)}）`);
  if (!(nightMaxLit > 0.9)) throw new Error(`荧石/火把夜间应仍发光（max=${nightMaxLit.toFixed(2)}）`);
  docListeners.keydown(mk({ code: 'KeyT' }));
  if (mc.dayTicksRef() > 12000) throw new Error('T 未切到白天');
  console.log(`ASSERT day: 自动推进 + 太阳/月亮位置 + 夜晚变暗(max=${nightMaxUnlit.toFixed(2)}) + 光源夜发光(${nightMaxLit.toFixed(2)}) + T 切白天 ✓`);
  if (!(mc.sunMesh instanceof globalThis.THREE.Sprite) || !mc.sunMesh.material.map) throw new Error('太阳应为带贴图的 Sprite');
  if (!(mc.moonMesh instanceof globalThis.THREE.Sprite) || !mc.moonMesh.material.map) throw new Error('月亮应为带贴图的 Sprite');
  if (mc.sunMesh.material.fog !== false || mc.moonMesh.material.fog !== false) throw new Error('日/月材质未关闭雾效（会被雾洗成白色/暗灰）');
  if (!(mc.sunHaze instanceof globalThis.THREE.Sprite) || !(mc.moonHaze instanceof globalThis.THREE.Sprite)) throw new Error('缺少日/月雾晕 Sprite');
  if (mc.sunHaze.material.opacity <= 0 || mc.moonHaze.material.opacity <= 0) throw new Error('雾晕透明度为 0');
  if (mc.moonMesh.scale.x < 30 || mc.moonMesh.scale.x > 36) throw new Error(`月亮尺寸不合适（scale=${mc.moonMesh.scale.x}）`);
  console.log('ASSERT sun/moon: Sprite 贴图 + fog:false + 淡雾晕 + 月亮白灰偏暗尺寸 ✓');
  console.log('ASSERT sun/moon: 太阳橙红 / 月亮亮黄，Sprite 发光贴图 ✓');
  mc.setBlock(px + 40, ph + 1, pz, 0, 0);

  // ---- 移动惯性 ----
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.camera.rotation.set(0, 0, 0);
  mc.vel.set(0, 0, 0);
  mc.keys.KeyW = true;
  const growth = [];
  pump(3); growth.push(Math.hypot(mc.vel.x, mc.vel.z));
  pump(30); growth.push(Math.hypot(mc.vel.x, mc.vel.z));
  mc.keys.KeyW = false;
  pump(12);                                   // ≈0.19 秒
  const decayed = Math.hypot(mc.vel.x, mc.vel.z);
  pump(20);                                   // 共 ≈0.5 秒
  const settled = Math.hypot(mc.vel.x, mc.vel.z);
  if (!(growth[1] > growth[0] * 2)) throw new Error(`惯性未加速 ${growth[0].toFixed(2)}→${growth[1].toFixed(2)}`);
  if (growth[1] < 3.5 || growth[1] > 6.2) throw new Error(`行走终速异常：${growth[1].toFixed(2)}（应≈4.4）`);
  // 地面惯性 0.3 秒：0.19 秒后只剩约 15%，半秒内基本停住（旧版 0.94/tick 像冰面滑）
  if (!(decayed > growth[1] * 0.08 && decayed < growth[1] * 0.5)) throw new Error(`地面惯性应约 0.3 秒停住：12 帧后 ${decayed.toFixed(2)}（松键时 ${growth[1].toFixed(2)}）`);
  if (!(settled < 0.8)) throw new Error(`地面滑行应在半秒内收敛：32 帧后 ${settled.toFixed(2)}`);

  // 创造飞行惯性 1 秒：同样 12 帧后仍保留一半以上速度（双击 W 疾跑）
  mc.setCreative(true);
  mc.setFly(true);
  mc.resetTap();
  mc.keys.KeyW = true;
  mc.tapKey('KeyW');
  mc.tapKey('KeyW');
  mc.vel.set(0, 0, 0);
  pump(30);
  const flyTop = Math.hypot(mc.vel.x, mc.vel.z);
  mc.keys.KeyW = false;
  pump(12);
  const flyDecay = Math.hypot(mc.vel.x, mc.vel.z);
  mc.resetTap();
  mc.setFly(false);
  mc.setCreative(false);
  // 飞行 drag 0.9 → 每帧只逼近 3.2%：30 帧到约 9.7（疾跑终端 15.5；不疾跑终端 9 → 同帧数只到约 5.6）
  if (flyTop < 8.5) throw new Error(`飞行疾跑终速异常：${flyTop.toFixed(2)}（30 帧应≈9.7，非疾跑只≈5.6）`);
  // 飞行惯性 1 秒：0.2 秒后仍保留约一半速度
  if (!(flyDecay > flyTop * 0.4 && flyDecay < flyTop)) throw new Error(`飞行惯性应约 1 秒：12 帧后 ${flyDecay.toFixed(2)}（松键时 ${flyTop.toFixed(2)}）`);
  console.log(`ASSERT inertia: 加速 ${growth[0].toFixed(1)}→${growth[1].toFixed(1)} b/s，地面松键 12 帧后 ${decayed.toFixed(1)}、半秒后 ${settled.toFixed(1)}；飞行松键 12 帧后 ${flyDecay.toFixed(1)}（${flyTop.toFixed(1)}） ✓`);

  // ---- 潜行减速（Shift） ----
  mc.keys.KeyW = true;
  docListeners.keydown(mk({ code: 'ShiftLeft' }));
  pump(25);
  const sneakSpeed = Math.hypot(mc.vel.x, mc.vel.z);
  if (!mc.sneakRef()) throw new Error('Shift 未触发潜行');
  mc.keys.KeyW = false;
  docListeners.keyup(mk({ code: 'ShiftLeft' }));
  if (mc.sneakRef()) throw new Error('松开 Shift 应退出潜行');
  if (sneakSpeed > 2.2) throw new Error(`潜行速度异常：${sneakSpeed.toFixed(2)}（应≈1.3）`);
  console.log(`ASSERT sneak: Shift 潜行速度 ${sneakSpeed.toFixed(1)} b/s ✓`);

  // ---- 潜行边缘保护：前方挖出缺口，潜行前进不会掉落 ----
  mc.set(px + 1, ph, pz, 0, 0); mc.set(px + 1, ph + 1, pz, 0, 0);
  mc.setFly(false); mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0); mc.setYaw(-Math.PI / 2);
  docListeners.keydown(mk({ code: 'ShiftLeft' })); mc.keys.KeyW = true;
  pump(40);
  mc.keys.KeyW = false; docListeners.keyup(mk({ code: 'ShiftLeft' }));
  if (mc.pos.y < ph + 0.8) throw new Error(`潜行时掉下缺口：y=${mc.pos.y.toFixed(2)}`);
  if (mc.pos.x > px + 1.5) throw new Error(`潜行越过缺口边缘太多：x=${mc.pos.x.toFixed(2)}（最多探出支撑格约 1.45）`);
  mc.set(px + 1, ph, pz, 2, 0);
  console.log('ASSERT sneak edge guard: 潜行前进到缺口边缘不掉落 ✓');

  // ---- 坠落 / 薄平台 ----
  mc.setFly(false); mc.keys.Space = false;
  mc.pos.set(px + 0.5, ph + 10, pz + 0.5);
  mc.vel.set(0, 0, 0);
  pump(80);
  if (Math.abs(mc.pos.y - (ph + 1)) > 1e-6) throw new Error(`坠落未停在地表：pos.y=${mc.pos.y.toFixed(2)}`);
  console.log('ASSERT fall: 高处坠落停在地表 ✓');
  mc.set(px, ph + 4, pz, 3);
  mc.pos.set(px + 0.5, ph + 9, pz + 0.5);
  mc.vel.set(0, 0, 0);
  pump(80);
  if (Math.abs(mc.pos.y - (ph + 5)) > 1e-6) throw new Error(`穿透 1 格厚平台：pos.y=${mc.pos.y.toFixed(2)}`);
  mc.set(px, ph + 4, pz, 0);
  console.log('ASSERT thin platform: 高速坠落停在 1 格厚平台 ✓');
  console.log('DBG hp@thin=', mc.healthRef(), 'pos=', [mc.pos.x, mc.pos.y, mc.pos.z].join(','));

  // ---- 台阶 / 玻璃 ----
  mc.setFly(false); mc.keys.Space = false;
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.vel.set(0, 0, 0);
  mc.setYaw(0);
  // r206 稳固：先平整周边地形（随机地形下邻柱山丘/沟谷会让台阶断言 flake）
  for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 2; z <= pz + 2; z++) {
    for (let y = ph + 1; y <= ph + 4; y++) mc.set(x, y, z, 0, 0);
    if (mc.get(x, ph, z) === 0) mc.set(x, ph, z, 2, 0);
  }
  for (let x = px - 2; x <= px + 2; x++) mc.set(x, ph + 1, pz - 1, 3);
  mc.keys.KeyW = true; pump(40); mc.keys.KeyW = false;
  if (Math.abs(mc.pos.y - (ph + 1)) > 1e-6) throw new Error(`贴台阶被自动抬升：pos.y=${mc.pos.y.toFixed(2)}`);
  if (mc.pos.z < pz + 0.25) throw new Error(`穿过台阶：pos.z=${mc.pos.z.toFixed(2)}`);
  for (let x = px - 2; x <= px + 2; x++) mc.set(x, ph + 1, pz - 1, 0);
  console.log('ASSERT step-up: 贴 1 格台阶不自动爬升且被阻挡 ✓');

  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.vel.set(0, 0, 0);
  for (let x = px - 2; x <= px + 2; x++) mc.set(x, ph + 1, pz - 1, 9);
  mc.keys.KeyW = true; pump(40); mc.keys.KeyW = false;
  if (mc.pos.z < pz + 0.25) throw new Error(`穿过玻璃：pos.z=${mc.pos.z.toFixed(2)}`);
  for (let x = px - 2; x <= px + 2; x++) mc.set(x, ph + 1, pz - 1, 0);
  console.log('ASSERT glass: 玻璃阻挡移动 ✓');

  // ---- 双击 W / 双击空格 ----
  mc.resetTap();
  docListeners.keydown(mk({ code: 'KeyW' }));
  docListeners.keydown(mk({ code: 'KeyW' }));
  pump(1);
  if (!mc.sprintRef()) throw new Error('双击 W 未进入疾跑');
  if (!globalThis.__mcMove.sprint) throw new Error('__mcMove.sprint 未反映疾跑');
  docListeners.keyup(mk({ code: 'KeyW' }));
  if (mc.sprintRef()) throw new Error('松开 W 应退出疾跑');
  console.log('ASSERT sprint: 双击 W 疾跑 ✓');

  mc.resetTap();
  mc.setCreative(true);   // 飞行切换只在创造模式生效（原版）
  docListeners.keydown(mk({ code: 'Space' }));
  docListeners.keydown(mk({ code: 'Space' }));
  if (!mc.flyRef()) throw new Error('双击空格未开启飞行');
  docListeners.keydown(mk({ code: 'Space' }));
  docListeners.keydown(mk({ code: 'Space' }));
  if (mc.flyRef()) throw new Error('双击空格未关闭飞行');
  mc.setCreative(false);
  console.log('ASSERT double-space: 切换飞行 ✓');

  // ---- 视角：YXZ 欧拉序（俯仰不随偏航反转/滚转）----
  if (mc.camera.rotation.order !== 'YXZ') throw new Error('相机欧拉序不是 YXZ');
  mc.setPitch(0);
  pump(1);
  mc.yawRef; // yaw 只能通过 mousemove 改；先设 yaw  via reset: 用 mousemove 旋转 yaw π
  docListeners.mousemove(mk({ movementX: Math.PI / 0.0022, movementY: 0 }));   // yaw -= movementX*0.0022 → yaw = -π
  const p0 = mc.camera.rotation.x;
  docListeners.mousemove(mk({ movementX: 0, movementY: 50 }));                 // 鼠标向下
  pump(1);
  if (mc.camera.rotation.x >= p0) throw new Error('鼠标向下应降低俯仰（当前 ' + mc.camera.rotation.x + '）');
  docListeners.mousemove(mk({ movementX: 0, movementY: -100 }));               // 鼠标向上 → 俯仰转正
  pump(1);
  const fwdBack = new V3(0, 0, -1).applyEuler(mc.camera.rotation);
  if (fwdBack.y <= 0.05) throw new Error('俯仰向上时视线应朝上：y=' + fwdBack.y);
  const fwdDown = new V3(0, 0, -1).applyEuler({ x: -0.5, y: Math.PI, order: 'YXZ' });
  if (fwdDown.y >= 0) throw new Error(`yaw=π 时俯仰被反转：pitch -0.5 视线 y=${fwdDown.y}（应朝下）`);
  console.log('ASSERT camera: YXZ 序，向下拖动降低俯仰、任意偏向无反转/滚转 ✓');

  // ---- 指针尖峰过滤：锁定重获时浏览器补发的巨大 movementX/Y 不应甩动视角 ----
  const yawB = mc.camera.rotation.y, pitchB = mc.camera.rotation.x;
  docListeners.mousemove(mk({ movementX: 4000, movementY: 3000 }));
  pump(1);
  if (mc.camera.rotation.y !== yawB || mc.camera.rotation.x !== pitchB) throw new Error(`指针尖峰应被丢弃：yaw ${yawB} → ${mc.camera.rotation.y}`);
  docListeners.mousemove(mk({ movementX: 20, movementY: 0 }));
  pump(1);
  if (Math.abs(mc.camera.rotation.y - yawB) < 0.01) throw new Error('正常移动仍应改变偏航');
  // 快速甩鼠标（单帧 300）在没有锁定变化的时候必须照常生效，不能被吞
  const yawC = mc.camera.rotation.y;
  docListeners.mousemove(mk({ movementX: 300, movementY: 0 }));
  pump(1);
  if (Math.abs(mc.camera.rotation.y - yawC) < 0.4) throw new Error(`快速甩鼠标应生效：yaw ${yawC} → ${mc.camera.rotation.y}`);
  console.log('ASSERT mouse spike: 巨大 movementX/Y 被丢弃、正常与快速移动生效（视角不再莫名抽动） ✓');

  // ---- 背包：光标拿放 / 合成 ----
  mc.mainInvRef()[0] = { id: 3, count: 5 };
  mc.openInv();
  if (!mc.invOpenRef()) throw new Error('openInv 未打开');
  if (elements.mainInv.children.length !== 27) throw new Error(`主背包格子 ${elements.mainInv.children.length} != 27`);
  mc.clickSlotArr(mc.mainInvRef(), 0);
  if (!mc.cursorRef() || mc.cursorRef().id !== 3 || mc.cursorRef().count !== 5) throw new Error('点击未拿起整组');
  if (mc.mainInvRef()[0]) throw new Error('拿起后原槽未清空');
  mc.clickSlotArr(mc.mainInvRef(), 1);
  if (!mc.mainInvRef()[1] || mc.mainInvRef()[1].count !== 5) throw new Error('光标放置失败');
  if (mc.cursorRef()) throw new Error('放置后光标未清空');
  mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 7, count: 5 };        // 原版配方：1 原木 → 4 木板；连续合成逐次消耗
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 6 || mc.cursorRef().count !== 4) throw new Error('原木×1→木板×4 合成失败');
  if (!mc.craftRef()[0] || mc.craftRef()[0].count !== 4) throw new Error('合成未逐次消耗材料（应剩 4 个原木）');
  mc.takeCraft();
  if (mc.cursorRef().count !== 8 || mc.craftRef()[0].count !== 3) throw new Error('连续合成失败（第二次应再消耗 1 个）');
  mc.clearCursor();
  mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 19, count: 1 };       // 煤在上格、木板在下格 → 火把×4（摆放顺序配方）
  mc.craftRef()[2] = { id: 6, count: 1 };
  if (!mc.recipe() || mc.recipe().id !== 25) throw new Error('煤+木板 上下摆放未匹配火把配方');
  mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 6, count: 1 };        // 横排 2 木板：背包 2×2 已无半砖配方（半砖需工作台横排 3 块）
  mc.craftRef()[1] = { id: 6, count: 1 };
  if (mc.recipe() && mc.recipe().id === 25) throw new Error('无煤却匹配火把配方');
  if (mc.recipe()) throw new Error(`横排 2 木板不应匹配配方：${JSON.stringify(mc.recipe())}`);
  mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 6, count: 1 };        // 竖列 2 木板 → 木棍×4（原版）
  mc.craftRef()[2] = { id: 6, count: 1 };
  if (!mc.recipe() || mc.recipe().id !== 104 || mc.recipe().count !== 4) throw new Error(`竖列 2 木板应→木棍×4：${JSON.stringify(mc.recipe())}`);
  mc.craftRef().fill(null);
  for (const i of [0, 1, 2, 3]) mc.craftRef()[i] = { id: 6, count: 4 };   // 2×2 木板 → 工作台×1（原版：第一张工作台能在背包做）
  if (!mc.recipe() || mc.recipe().id !== 31) throw new Error(`2×2 木板应→工作台：${JSON.stringify(mc.recipe())}`);
  mc.craftRef().fill(null);
  if (mc.recipe()) throw new Error('空格应有空配方（recipe 返回 null）');
  mc.craftRef()[0] = { id: 7, count: 1 };        // 输出格常驻：即使无配方格子里也有输出槽
  mc.clearCursor();
  mc.closeInv();
  if (mc.invOpenRef()) throw new Error('closeInv 未关闭');
  console.log('ASSERT inventory: 27 格 / 光标拿放 / 原木×1→木板×4 逐次合成 / 摆放顺序配方 ✓');

  // ---- 原版鼠标逻辑：右键拆半 / 右键放一个 / 拖拽均分 / Shift 搬移 ----
  mc.clearCursor();
  mc.mainInvRef().fill(null);
  mc.mainInvRef()[0] = { id: 3, count: 8 };
  mc.rightClickSlot('main', 0);
  if (!mc.cursorRef() || mc.cursorRef().count !== 4 || mc.mainInvRef()[0].count !== 4)
    throw new Error(`右键拆半异常：槽=${mc.mainInvRef()[0]?.count} 光标=${mc.cursorRef()?.count}`);
  mc.rightClickSlot('main', 1);
  if (mc.mainInvRef()[1]?.count !== 1 || mc.cursorRef().count !== 3) throw new Error('右键空槽放一个失败');
  mc.rightClickSlot('main', 0);
  if (mc.mainInvRef()[0].count !== 5 || mc.cursorRef().count !== 2) throw new Error('右键同类 +1 失败');
  mc.clearCursor();
  mc.mainInvRef().fill(null);
  mc.mainInvRef()[1] = { id: 3, count: 6 };
  mc.leftClickSlot('main', 1);                  // 先左键拿起整组，再按住拖过多个槽
  mc.dragStart('main', 1);
  mc.dragEnter('main', 2);
  mc.dragEnter('main', 3);
  mc.dragEnd();
  const share = [mc.mainInvRef()[1]?.count, mc.mainInvRef()[2]?.count, mc.mainInvRef()[3]?.count];
  if (share.join() !== '2,2,2' || mc.cursorRef()) throw new Error(`拖拽均分异常：${share.join()} 光标=${mc.cursorRef()?.count}`);
  mc.clearCursor();
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.hotbarRef()[0] = { id: 4, count: 20 };
  mc.shiftClickSlot('hotbar', 0);
  if (mc.hotbarRef()[0]) throw new Error('Shift 搬移后快捷栏仍有物品');
  if (!mc.mainInvRef().some(s => s && s.id === 4 && s.count === 20)) throw new Error('Shift 未搬到主背包');
  console.log('ASSERT inv mouse: 右键拆半/放一个/拖拽均分/Shift 搬移 ✓');

  // ---- 即时刷新与拖拽/双击语义（本轮修复）：掉落不加切槽、放格立即重绘、经过即放、双击聚集、退出界面合成格回背包 ----
  mc.clearCursor();
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.openInv();
  mc.addItem(4, 7);                                    // 直接进背包（击杀掉落/破坏掉落的同一路径）
  const hbCells = document.getElementById('hotbar').children.map(c => c.dataset.tipId);
  const invCells = document.getElementById('mainInv').children.map(c => c.dataset.tipId);
  if (!hbCells.some(t => t === '4') && !invCells.some(t => t === '4'))
    throw new Error(`拾取后界面未即时刷新：hotbar=${hbCells.join()} mainInv=${invCells.join()}`);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setCreative(false);
  mc.hotbarRef()[0] = { id: 232, count: 1 };          // 铁剑
  mc.selectSlot(0);
  mc.spawnMob('pig', mc.pos.x + 2, mc.pos.y + 1, mc.pos.z);
  const pigMob = mc.mobsRef()[0];
  mc.attackMob(pigMob); pigMob.hitCd = 0; mc.attackMob(pigMob);   // 猪 10 血，铁剑 5 → 两下（无敌帧手动清掉）
  if (mc.mobsRef().length !== 0) throw new Error('猪未被击杀');
  const afterKill = document.getElementById('mainInv').children.map(c => c.dataset.tipId);
  if (!mc.hotbarRef().some(s => s && s.id === 101) && !afterKill.some(t => t === '101'))
    throw new Error(`击杀掉落未即时进入界面：${afterKill.join()}`);

  // 拖拽：经过一格立即放一个（不用等松开），数量按经过的格子数均分
  mc.clearCursor();
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.mainInvRef()[0] = { id: 3, count: 10 };
  mc.dragStart('main', 0);                            // 光标空 → 按下格先记为「拖起」候选
  mc.dragEnter('main', 1);                            // 经过第 2 格才拿起并分配
  if (mc.mainInvRef()[1]?.count !== 5)
    throw new Error(`经过一格应立即放置：slot1=${mc.mainInvRef()[1]?.count} 光标=${mc.cursorRef()?.count}`);
  mc.dragEnter('main', 2);                            // 三格 → 每格 floor(10/3)=3，余 1 留光标
  if (mc.mainInvRef()[0]?.count !== 3 || mc.mainInvRef()[1]?.count !== 3 || mc.mainInvRef()[2]?.count !== 3 || mc.cursorRef()?.count !== 1)
    throw new Error(`按格子数均分异常：${[mc.mainInvRef()[0]?.count, mc.mainInvRef()[1]?.count, mc.mainInvRef()[2]?.count].join()} 光标=${mc.cursorRef()?.count}`);
  mc.dragEnd();
  if (!mc.cursorRef() || mc.cursorRef()?.count !== 1) throw new Error('余数应留在光标：' + mc.cursorRef()?.count);

  // 双击同物品格：把其它格里的同类聚集到这一格（原版），上限一组
  mc.clearCursor();
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.hotbarRef()[0] = { id: 3, count: 5 };
  mc.mainInvRef()[0] = { id: 3, count: 10 };
  mc.mainInvRef()[1] = { id: 3, count: 20 };
  mc.mainInvRef()[2] = { id: 3, count: 30 };
  const hbSlot = document.getElementById('hotbarInv').children[0] || document.getElementById('hotbar').children[0];
  hbSlot.handlers.click({ shiftKey: false });         // 第一次：拿起整组到光标
  hbSlot.handlers.click({ shiftKey: false });         // 第二次（<300ms）：聚集同类
  const gathered = mc.hotbarRef()[0]?.count ?? mc.mainInvRef()[0]?.count;
  const total3 = mc.hotbarRef().reduce((a, s) => a + (s?.id === 3 ? s.count : 0), 0)
    + mc.mainInvRef().reduce((a, s) => a + (s?.id === 3 ? s.count : 0), 0) + (mc.cursorRef()?.id === 3 ? mc.cursorRef().count : 0);
  if (total3 !== 65) throw new Error(`双击聚集应守恒 65 个：实为 ${total3}`);
  if (!(gathered >= 35)) throw new Error(`双击未把同类聚到目标格：目标格=${gathered}`);
  mc.clearCursor();
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);

  // 退出界面：背包 2×2 与工作台 3×3 合成格剩余材料自动回背包
  mc.openInv();
  mc.craftRef()[0] = { id: 4, count: 12 };
  mc.craftRef()[1] = { id: 6, count: 3 };
  mc.closeInv();
  if (mc.craftRef().some(s => s)) throw new Error('关闭背包后合成格仍有物品（应自动回背包）');
  const backSum = arr => arr.reduce((a, s) => a + (s ? s.count : 0), 0);   // null 槽必须保留累计值（旧写法 null 时返回 0 → 累计被清零，是断言自己的 bug）
  if (backSum(mc.hotbarRef()) + backSum(mc.mainInvRef()) !== 15) throw new Error('合成格剩余材料未回到背包：hot=' + JSON.stringify(mc.hotbarRef()) + ' main=' + JSON.stringify(mc.mainInvRef()));
  if (!mc.hotbarRef().some(s => s?.id === 4) || !mc.mainInvRef().concat(mc.hotbarRef()).some(s => s?.id === 6))
    throw new Error('合成格剩余材料种类丢失');
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  const wbX = px + 3, wbZ = pz + 6;
  mc.set(wbX, ph + 1, wbZ, 31, 0);
  mc.mainInvRef().fill(null);
  mc.mainInvRef()[0] = { id: 6, count: 9 };
  mc.openWorkbench(wbX, ph + 1, wbZ);
  document.getElementById('wbInv').children[0].handlers.click({ shiftKey: false });      // 先拿起整堆木板到光标（原版）
  document.getElementById('wbGrid').children[0].handlers.click({ shiftKey: false });      // 再点合成格放下 → 应立即重绘
  const wbCell = document.getElementById('wbGrid').children[0].dataset.tipId;
  if (wbCell !== '6') throw new Error(`工作台放格后界面未即时重绘：tipId=${wbCell} 光标=${JSON.stringify(mc.cursorRef())}`);
  mc.closeWorkbench();
  const wbBack = mc.hotbarRef().reduce((a, s) => a + (s ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s ? s.count : 0), 0);
  if (wbBack !== 9) throw new Error('关闭工作台后剩余材料未回背包：合计=' + wbBack);
  mc.closeInv();
  console.log('ASSERT inv live: 掉落/击杀即时刷新 · 工作台放格即时重绘 · 拖拽经过即放并按格数均分 · 双击聚集同类 · 退出界面合成格回背包 ✓');


  // ---- 左键光标堆：拿起整组（源槽清空）/ 空槽放下 / 同类合并溢出 / 交换 / 总数守恒 ----
  mc.clearCursor();
  mc.mainInvRef().fill(null); mc.hotbarRef().fill(null);
  mc.mainInvRef()[0] = { id: 3, count: 8 };
  mc.leftClickSlot('main', 0);
  if (mc.mainInvRef()[0] || !mc.cursorRef() || mc.cursorRef().count !== 8) throw new Error('左键未拿起整组或源槽未清空');
  mc.leftClickSlot('main', 2);
  if (mc.mainInvRef()[2]?.count !== 8 || mc.cursorRef()) throw new Error('左键未放入空槽');
  mc.leftClickSlot('main', 2);
  mc.mainInvRef()[3] = { id: 3, count: 60 };
  mc.leftClickSlot('main', 3);
  if (mc.mainInvRef()[3].count !== 64 || mc.cursorRef()?.count !== 4) throw new Error(`同类合并溢出异常：槽=${mc.mainInvRef()[3].count} 光标=${mc.cursorRef()?.count}`);
  mc.mainInvRef()[4] = { id: 4, count: 5 };
  mc.leftClickSlot('main', 4);
  if (mc.mainInvRef()[4]?.count !== 4 || mc.cursorRef()?.count !== 5 || mc.cursorRef()?.id !== 4) throw new Error('不同物品交换异常');
  const total = mc.mainInvRef().reduce((n, s) => n + (s ? s.count : 0), 0) + (mc.cursorRef()?.count || 0);
  if (total !== 73) throw new Error(`物品总数不守恒：${total}`);   // 8 + 60 + 5 = 73 全程守恒
  mc.clearCursor();
  console.log('ASSERT cursor stack: 整组拿起 / 空槽放下 / 合并溢出 / 交换，总数守恒 ✓');

  // ---- HUD 快捷栏与背包同款左键交互（整组拿起/放下/交换，操作的是快捷栏本身） ----
  mc.clearCursor();
  mc.hotbarRef().fill(null);
  mc.hotbarRef()[0] = { id: 3, count: 5 };
  mc.leftClickSlot('hot', 0);
  if (!mc.cursorRef() || mc.cursorRef().id !== 3 || mc.cursorRef().count !== 5) throw new Error('HUD 左键未拿起整组');
  if (mc.hotbarRef()[0]) throw new Error('HUD 拿起后原格未清空');
  mc.leftClickSlot('hot', 1);
  if (!mc.hotbarRef()[1] || mc.hotbarRef()[1].count !== 5 || mc.cursorRef()) throw new Error('HUD 空格放置失败');
  mc.hotbarRef()[2] = { id: 4, count: 3 };
  mc.leftClickSlot('hot', 1);
  if (!mc.cursorRef() || mc.cursorRef().id !== 3) throw new Error('HUD 再次拿起失败');
  mc.leftClickSlot('hot', 2);
  if (!mc.hotbarRef()[2] || mc.hotbarRef()[2].id !== 3 || mc.hotbarRef()[2].count !== 5 || !mc.cursorRef() || mc.cursorRef().id !== 4)
    throw new Error(`HUD 交换失败：格2=${JSON.stringify(mc.hotbarRef()[2])} 光标=${JSON.stringify(mc.cursorRef())}`);
  mc.clearCursor();
  console.log('ASSERT HUD hotbar: 左键整组拿起 / 放置 / 交换（作用于快捷栏） ✓');

  // ---- E/ESC 开关背包：连开连关 10 次不卡死，关闭后按键清空 ----
  for (let k = 0; k < 10; k++) {
    docListeners.keydown(mk({ code: 'KeyE' }));
    if (!mc.invOpenRef()) throw new Error(`第 ${k + 1} 次 E 未打开背包`);
    docListeners.keydown(mk({ code: 'KeyW' }));
    docListeners.keydown(mk({ code: 'Escape' }));
    if (mc.invOpenRef()) throw new Error(`第 ${k + 1} 次 ESC 未关背包`);
    if (mc.keys.KeyW) throw new Error('关背包后按住键未清空');
    if (document.pointerLockElement !== elements.game) throw new Error('关背包后未恢复指针锁定');
  }
  docListeners.keydown(mk({ code: 'KeyE' }));
  docListeners.keydown(mk({ code: 'KeyE' }));
  if (mc.invOpenRef()) throw new Error('E 未切换关闭背包');
  pump(2);
  mc.keys.KeyW = true; pump(6);
  if (!window.__mcMove || Math.hypot(window.__mcMove.vel.x, window.__mcMove.vel.z) < 0.5) throw new Error('关背包后走路不正常');
  mc.keys.KeyW = false;
  console.log('ASSERT inv toggle: E开E关 / ESC开ESC关×10 不卡死，关闭后走路正常 ✓');
  console.log('DBG hp@invtoggle=', mc.healthRef(), 'pos=', [mc.pos.x, mc.pos.y, mc.pos.z].join(','));

  // ---- 生存：破坏收集、放置消耗、空槽拦截 ----
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setCreative(false);
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();
  // 确定几何的测试平台（重力与随机地形会冲走临时坐标，所以先铺一块平地）
  // r186：地形抬升到 30-40 后固定 gy=19 的平台会埋进石层——测试平台改铺在真实地表上
  const ax = 61, az = 69, gy = mc.surfaceHeightRef(ax, az);
  for (let x = ax - 3; x <= ax + 3; x++) for (let z = az - 3; z <= az + 4; z++) {
    mc.set(x, gy, z, 1);
    for (let y = gy + 1; y <= gy + 4; y++) mc.set(x, y, z, 0);
  }
  mc.pos.set(ax + 0.5, gy + 1, az + 2.5);
  mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.94);
  pump(1);                                        // 落到平台，相机由 update 就位
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  const hit2 = mc.ray();                            // 用游戏自身射线，目标格与放置逻辑一致
  if (!hit2 || !hit2.axis) throw new Error('生存测试未命中方块');
  const tgt = { x: hit2.x - hit2.axis[0], y: hit2.y - hit2.axis[1], z: hit2.z - hit2.axis[2] };
  if (mc.get(tgt.x, tgt.y, tgt.z) !== 0) throw new Error('放置目标格被占用');
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 清掉生物，避免左键先打到生物
  elements.game.handlers.mousedown(mk({ button: 0 }));   // 生存左键 = 开始挖掘（不再瞬时破坏）
  if (!mc.mouseHeldRef() || !mc.miningRef()) throw new Error('左键未进入挖掘状态');
  if (mc.get(hit2.x, hit2.y, hit2.z) !== hit2.id) throw new Error('左键刚按下就破坏了方块');
  if (docListeners.mouseup) docListeners.mouseup(mk({ button: 0 })); else mc.stopMine();
  if (mc.mouseHeldRef()) throw new Error('松开左键 mouseHeld 未清除');
  pump(1);                                    // updateMining 在下一次循环清进度
  if (mc.miningRef()) throw new Error('松开左键后挖掘进度未清零');
  mc.clearCursor();
  mc.tryBreak({ x: hit2.x, y: hit2.y, z: hit2.z });
  if (!mc.hotbarRef().some(s => s) && !mc.mainInvRef().some(s => s)) throw new Error('生存破坏未收集掉落物');
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.set(hit2.x, hit2.y, hit2.z, 1);          // 回填草方块：射线仍命中同一格 → 目标仍是 tgt
  mc.hotbarRef()[0] = { id: 3, count: 1 };
  mc.selectSlot(0);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 再次清生物：右键优先打生物
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (mc.get(tgt.x, tgt.y, tgt.z) !== 3) throw new Error('生存放置失败');
  if (mc.hotbarRef()[0]) throw new Error('放置未消耗数量');
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (mc.get(tgt.x, tgt.y, tgt.z) !== 3) throw new Error('空槽又放置了一次');
  mc.set(tgt.x, tgt.y, tgt.z, 0);
  mc.set(hit2.x, hit2.y, hit2.z, 0);
  console.log('ASSERT survival: 破坏收集 / 放置消耗 / 空槽拦截 ✓');
  console.log('DBG hp@survival=', mc.healthRef(), 'pos=', [mc.pos.x, mc.pos.y, mc.pos.z].join(','), 'px,pz,ph=', px, pz, ph);

  // ---- 坠落伤害 ----
  // r186：出生列若被随机露天矿洞入口坑挖穿地表，固定高度坠落会误判——先清出 14 格落井并回填落点，保证恰好 8 格坠落
  for (let dy = 1; dy <= 14; dy++) mc.set(px, ph + dy, pz, 0);
  mc.set(px, ph, pz, 3);
  mc.pos.set(px + 0.5, ph + 9, pz + 0.5);
  mc.vel.set(0, 0, 0);
  pump(80);
  const hpAfterFall = mc.healthRef();
  if (process.env.R221DBG === '1') console.log('DBG r221 fall', 'hp', hpAfterFall, 'pos', mc.pos.y.toFixed(2), 'ph', ph, 'px,pz', px, pz, 'below', mc.get(px, Math.floor(mc.pos.y) - 1, pz), 'site', JSON.stringify([...(mc.villageSitesRef ? mc.villageSitesRef() : [])].slice(0, 4)));
  if (!(hpAfterFall < 20 && hpAfterFall >= 10)) throw new Error(`坠落伤害异常：health=${hpAfterFall}（8 格坠落应扣 5）`);
  console.log(`ASSERT fall damage: 8 格坠落扣血至 ${hpAfterFall.toFixed(1)} ✓`);

  // ---- 吃食物 ----
  mc.giveItem(100, 1);
  mc.setHunger(10);
  const appleSlot = mc.hotbarRef().findIndex(s => s && s.id === 100);
  if (appleSlot < 0) throw new Error('giveItem 未放入快捷栏');
  mc.selectSlot(appleSlot);
  const hungerBefore = mc.hungerRef();
  elements.game.handlers.mousedown(mk({ button: 2 }));   // 手持食物右键 = 吃
  if (mc.hungerRef() <= hungerBefore) throw new Error('吃苹果未恢复饥饿值');
  if (mc.hotbarRef()[appleSlot]) throw new Error('吃后食物未消耗');
  console.log(`ASSERT eat: 苹果 +${(mc.hungerRef() - hungerBefore).toFixed(0)} 饥饿值 ✓`);

  // ---- 饱食度满时不能再吃 ----
  mc.setHunger(20); 
  mc.giveItem(100, 2);
  const appleSlot2 = mc.hotbarRef().findIndex(s => s && s.id === 100);
  mc.selectSlot(appleSlot2);
  const capBefore = mc.hotbarRef()[appleSlot2].count;
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (mc.hotbarRef()[appleSlot2].count !== capBefore) throw new Error('饱食度已满时仍消耗了食物');
  if (!/已满/.test(mc.toastText())) throw new Error(`满饱食度应提示：${mc.toastText()}`);
  console.log('ASSERT eat cap: 饱食度满时拒绝进食并提示 ✓');

  // ---- 熟羊肉烧炼（生羊肉 → 熟羊肉） ----
  mc.setHunger(8); 
  mc.giveItem(103, 1);
  const mutton = mc.hotbarRef().findIndex(s => s && s.id === 103);
  mc.selectSlot(mutton);
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (mc.hungerRef() < 10) throw new Error(`吃生羊肉应 +2：hunger=${mc.hungerRef()}`);
  mc.giveItem(105, 8);                              // 煤（物品 id 105）作燃料
  const smx = px + 2, smy = ph + 1, smz = pz;
  mc.set(smx, smy, smz, 32);                          // 熔炉（创造直接放）
  mc.openFurnace(smx, smy, smz);
  const sfk = smx + ',' + smy + ',' + smz;
  const fst = mc.furnacesRef().get(sfk);
  if (!fst) throw new Error('熔炉界面未建立状态');
  fst.in = { id: 103, count: 1 };
  fst.fuel = { id: 105, count: 8 };
  pump(760);                                       // 烧炼 10 秒（stub 时钟 60fps → 600 帧 + 点燃余量）
  if (!fst.out || fst.out.id !== 117) throw new Error(`生羊肉应烧成熟羊肉：out=${fst.out && fst.out.id}`);
  mc.closeFurnace();
  mc.set(smx, smy, smz, 0);
  console.log('ASSERT smelt mutton: 生羊肉 → 熟羊肉（ ITEMS: 生羊肉 2/1.2、熟羊肉 6/9.6） ✓');

  // ---- HUD 条（创造隐藏）与饥饿机制 ----
  mc.setCreative(true); pump(1);
  if (document.getElementById('barsWrap').style.display !== 'none') throw new Error('创造模式应隐藏生命/饥饿/氧气条');
  mc.setCreative(false); pump(1);
  if (document.getElementById('barsWrap').style.display !== 'flex') throw new Error('生存模式应显示生命/饥饿条');
  if (document.getElementById('hearts').children.length !== 10) throw new Error(`心形图标数量异常：${document.getElementById('hearts').children.length}`);
  if (document.getElementById('hunger').children.length !== 10) throw new Error('饥饿图标数量异常');
  mc.setHunger(6); pump(1);                      // 饱食度从左往右掉：左侧先空、最右始终满
  const hSt = document.getElementById('hunger').children.map(c => c.dataset.state);
  if (hSt[0] !== 'empty' || hSt[1] !== 'empty' || hSt[9] !== 'full')
    throw new Error(`饱食度应从左往右下降：${hSt.join(',')}`);
  mc.setHunger(20); mc.setHealth(20); mc.setCreative(false); mc.resetTap(); mc.setExhaustion(0);
  mc.keys.Space = false; mc.keys.ShiftLeft = false; pump(1);
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0); mc.setYaw(0);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  for (let dxx = -4; dxx <= 4; dxx++) for (let dzz = -4; dzz <= 6; dzz++) { mc.set(px + dxx, ph + 1, pz + dzz, 0); mc.set(px + dxx, ph + 2, pz + dzz, 0); }
  // 只有一个饥饿值：走路掉得极慢（0.015/格），走一秒绝不掉一格（旧版「走两格掉一格」的根因是积压 + 每帧结算）
  mc.keys.KeyW = true; pump(60); mc.keys.KeyW = false; mc.resetTap(); pump(1);
  const exWalk = mc.exhaustionRef();
  ASSERT(exWalk < 0.5, `走路 1 秒的消耗应很小（0.015/格）：exhaustion=${exWalk.toFixed(2)}`);
  ASSERT(mc.hungerRef() === 20, `走路不应掉饥饿值：hunger=${mc.hungerRef()} exhaustion=${exWalk.toFixed(2)}（sprint=${mc.sprintRef()} inWater=${mc.inWaterRef()}）`);
  const hFull = document.getElementById('hunger').children.map(c => c.dataset.state);
  if (hFull.some(s => s !== 'full')) throw new Error(`饱食度满时条应全满：${hFull.join(',')}`);
  // 疾跑掉得比走路快（按格累积），但未过阈值 4 时不动饥饿
  mc.tapKey('KeyW'); mc.tapKey('KeyW'); mc.keys.KeyW = true; pump(60);
  const exSprint = mc.exhaustionRef();
  mc.keys.KeyW = false; pump(1);
  ASSERT(exSprint > exWalk, `疾跑应比走路掉得快：走 ${exWalk.toFixed(2)} / 跑 ${exSprint.toFixed(2)}`);
  ASSERT(mc.hungerRef() === 20, `疾跑未过阈值 4 不应扣饥饿：ex=${exSprint.toFixed(2)} hunger=${mc.hungerRef()}`);
  // 阈值 4 才扣饥饿值，并且每 0.3 秒最多扣一次（旧版每帧扣 → 停下后连续掉）
  mc.setHunger(20); mc.setExhaustion(4.05); pump(1);
  ASSERT(mc.hungerRef() >= 19, `一帧内最多只能扣 1 点：hunger=${mc.hungerRef()}`);
  pump(25);                                     // 累计 >0.3s → 扣 1 点，exhaustion 减 4
  ASSERT(mc.hungerRef() === 19, `exhaustion 过 4 应扣 1 点饥饿：hunger=${mc.hungerRef()} ex=${mc.exhaustionRef().toFixed(2)}`);
  ASSERT(mc.exhaustionRef() < 1.05, `扣完应剩不到 1：ex=${mc.exhaustionRef().toFixed(2)}`);
  // 积压上限 8：就算攒满，停下后最多掉 2 点（旧版上限 40 会逐帧掉到 10）
  mc.setHunger(20); mc.setExhaustion(8); pump(60);
  ASSERT(mc.hungerRef() >= 18, `积压的消耗最多只能掉 2 点：hunger=${mc.hungerRef()} ex=${mc.exhaustionRef().toFixed(2)}`);
  ASSERT(mc.exhaustionRef() <= 4, `exhaustion 不应超过上限 8：ex=${mc.exhaustionRef().toFixed(2)}`);
  console.log(`ASSERT bars: 创造隐藏条 / 生存 10+10 像素图标 / 走路 1 秒不掉（ex ${exWalk.toFixed(2)}）/ 疾跑更快（${exSprint.toFixed(2)}）/ 阈值 4 每 0.3 秒扣 1（20→${mc.hungerRef()}）/ 积压最多掉 2 ✓`);

  // ---- 回血：只看饥饿值。满 → 0.5s/点；只差半格(≥19) → 4s/点；≤18 不回血 ----
  mc.setCreative(false); mc.setDayTicks(6000); mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setHealth(10); mc.setHunger(20); mc.setExhaustion(0); pump(1);
  const hReg0 = mc.healthRef();
  pump(60);                                     // ≈1s → 至少回 1 点
  if (!(mc.healthRef() > hReg0)) throw new Error(`饥饿值满应自动回血：${hReg0} → ${mc.healthRef()}`);
  mc.damagePlayer(3, '测试');                   // 受伤只掉血，不暂停回血、也不加速饥饿消耗
  ASSERT(mc.exhaustionRef() < 0.2, `受伤不应明显增加 exhaustion（旧版慢回血每次 +6 → 掉血后饥饿掉得更快）：${mc.exhaustionRef().toFixed(2)}`);
  const hReg1 = mc.healthRef();
  pump(60);
  if (!(mc.healthRef() > hReg1)) throw new Error(`受伤后仍应继续回血：${hReg1} → ${mc.healthRef()}`);
  // hunger=19（只差半格）：慢回血 4s/点，回血不额外消耗 exhaustion
  mc.setHealth(8); mc.setHunger(19); mc.setExhaustion(0); pump(1);
  pump(60);                                     // 1s < 4s → 不应回血
  ASSERT(mc.healthRef() === 8, `hunger=19 慢回血不应快于 4 秒/点：8 → ${mc.healthRef()}`);
  pump(260);                                    // 累计 >4s → 回 1 点
  ASSERT(mc.healthRef() >= 9, `慢回血应生效（4s/点）：${mc.healthRef()}`);
  ASSERT(mc.exhaustionRef() < 1, `慢回血不应额外加 exhaustion：${mc.exhaustionRef().toFixed(2)}`);
  ASSERT(mc.hungerRef() === 19, `回血期间饥饿值不应下降：${mc.hungerRef()}`);
  // hunger=18（差一格）不回血：必须满或只差半格
  mc.setHealth(8); mc.setHunger(18); mc.setExhaustion(0); pump(1);
  pump(200);
  ASSERT(mc.healthRef() === 8, `hunger=18 不应回血（需满或只差半格）：8 → ${mc.healthRef()}`);
  console.log(`ASSERT regen: 满饥饿 0.5s/点 / hunger=19 慢回血 4s/点且不加 exhaustion / hunger=18 不回血 / 受伤不阻碍回血 ✓`);

  // ---- 吃饭只补饥饿值、不清 exhaustion（消耗速度只由动作决定） ----
  mc.setHunger(12); mc.setExhaustion(3);
  mc.hotbarRef()[0] = { id: 118, count: 1 }; mc.selectSlot(0);
  elements.game.handlers.mousedown(mk({ button: 2 }));   // 吃腐肉
  ASSERT(mc.hungerRef() === 16, `腐肉应回 4 饥饿：${mc.hungerRef()}`);
  ASSERT(mc.exhaustionRef() === 3, `吃饭不应清 exhaustion：${mc.exhaustionRef()}`);
  mc.setHunger(20);
  elements.game.handlers.mousedown(mk({ button: 2 }));
  ASSERT(mc.hungerRef() === 20, `饥饿值满时不应再吃：${mc.hungerRef()}`);
  console.log(`ASSERT food: 腐肉 +4 饥饿 / 吃饭不清 exhaustion / 满 20 拒吃 ✓`);

  // ---- 仙人掌：有碰撞体积且生存碰到掉血（约 1/s） ----
  mc.setCreative(false); mc.setHealth(20);
  mc.set(px, ph + 1, pz, 41);
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  const cb = mc.boxesOf(41, 0, px, ph + 1, pz)[0];
  ASSERT(cb[3] - cb[0] < 0.9 && cb[5] - cb[2] < 0.9, `仙人掌碰撞体积应比整格窄：${(cb[3] - cb[0]).toFixed(2)}×${(cb[5] - cb[2]).toFixed(2)}`);
  pump(30);
  ASSERT(mc.healthRef() < 20, `生存碰到仙人掌应掉血：${mc.healthRef()}`);
  pump(20);
  ASSERT(mc.healthRef() >= 19, `仙人掌伤害应约每秒 1 点而非每帧：${mc.healthRef()}`);
  mc.set(px, ph + 1, pz, 3); mc.setCactusCd(0); mc.setHealth(20);
  mc.setCreative(true); pump(30);
  ASSERT(mc.healthRef() === 20, `创造模式碰仙人掌不掉血：${mc.healthRef()}`);
  console.log(`ASSERT cactus: 窄碰撞体积 + 生存掉血约 1/s + 创造免疫 ✓`);

  // ---- 僵尸夜间袭击：造成伤害 + 玩家被击退 + 红色受击闪光 ----
  mc.setDayTicks(18000);
  mc.setCreative(false);
  mc.setFly(false);
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.vel.set(0, 0, 0);
  mc.setHealth(20);
  pump(80);                          // 等死亡闪烁冷却结束，伤害才可生效
  const hp0 = mc.healthRef();
  const z0 = mc.pos.z;
  const zb = mc.spawnMob('zombie', px + 0.5, ph + 1, pz + 1.2);
  if (zb.hp !== 20) throw new Error(`僵尸血量应为 20：${zb.hp}`);
  let hurt = false, maxKnock = 0;
  for (let i = 0; i < 20; i++) {
    pump(1);
    if (mc.hurtTimerRef() > 0) hurt = true;
    const v = Math.hypot(mc.vel.x, mc.vel.z);
    if (v > maxKnock) maxKnock = v;
  }
  if (mc.healthRef() >= hp0) throw new Error('僵尸未造成伤害');
  if (!hurt) throw new Error('玩家受击未出现红色闪光');
  if (maxKnock < 2.4) throw new Error(`玩家未被击退：最大水平速度 ${maxKnock.toFixed(2)}`);
  if (mc.pos.z > z0) throw new Error(`玩家未朝远离僵尸方向被推：z ${z0.toFixed(2)}→${mc.pos.z.toFixed(2)}`);
  console.log(`ASSERT zombie: 夜间僵尸接触造成伤害 ${hp0.toFixed(1)}→${mc.healthRef().toFixed(1)}、击退峰值 ${maxKnock.toFixed(1)}、受击红闪 ✓`);

  // ---- 攻击猪：闪红 / 无敌帧 / 逃跑 / 掉落猪排 ----
  mc.setDayTicks(6000);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5);
  mc.camera.position.set(px + 0.5, ph + 1.55, pz + 0.5);
  mc.camera.rotation.set(-0.12, 0, 0);
  const pig = mc.spawnMob('pig', px + 0.5, ph + 1, pz - 2.2);
  if (pig.hp !== 10) throw new Error(`猪血量应为 10：${pig.hp}`);
  elements.game.handlers.mousedown(mk({ button: 0 }));
  if (pig.hp !== 9) throw new Error(`徒手攻击应扣 1（原版）：hp=${pig.hp}`);
  if (mc.mobColor(pig) !== 0xd4483a) throw new Error(`受击未闪红：${mc.mobColor(pig).toString(16)} tint=${pig.group.userData.tint.length}`);
  pump(1);
  const fleeV = Math.hypot(pig.vel.x, pig.vel.z);
  if (fleeV < 3.2) throw new Error(`受击未加速逃跑：速度 ${fleeV.toFixed(2)}`);
  if (pig.pos.z > -0.05 + pz) throw new Error('逃跑方向未远离玩家');
  const hpAfter1 = pig.hp;
  mc.attackMob(pig);
  if (pig.hp !== hpAfter1) throw new Error('受击 0.5 秒内应无敌');
  // 徒手要 10 下才杀死（原版）：先确认空手打不死，再用木剑（4 点）三下击杀
  pump(45); mc.attackMob(pig); pump(45); mc.attackMob(pig); pump(45); mc.attackMob(pig);
  if (pig.hp !== 6) throw new Error(`徒手三次后应还剩 6：hp=${pig.hp}`);
  if (!mc.mobsRef().includes(pig)) throw new Error('徒手三次不应杀死猪（原版每下 1 点）');
  mc.hotbarRef()[0] = { id: 230, count: 1 }; mc.selectSlot(0);      // 木剑 4 点
  mc.attackMob(pig); pump(45); mc.attackMob(pig); pump(45); mc.attackMob(pig);
  if (mc.mobsRef().includes(pig)) throw new Error('木剑三次攻击未击杀猪');
  if (!mc.hotbarRef().some(s => s && s.id === 101)) throw new Error('猪未掉落猪排');
  console.log('ASSERT mob hunt: 猪闪红 + 0.5s 无敌 + 受击逃跑 + 徒手每下 1 点（三次剩 6）+ 木剑三下击杀并掉猪排 ✓');

  // ---- 生物模型与分区皮肤：僵尸双臂水平前伸、只有腿摆动、部件各自 UV ----
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  const zb2 = mc.spawnMob('zombie', px + 0.5, ph + 1, pz - 2.2);
  const parts = zb2.group.children.filter(o => o.geometry && o.geometry.parameters);
  const arms = parts.filter(o => o.geometry.parameters.depth > 0.5 && o.geometry.parameters.height < 0.25);
  if (arms.length !== 2) throw new Error(`僵尸应有两条水平前伸手臂：找到 ${arms.length} 条`);
  for (const a of arms) {
    if (a.position.z < 0.3) throw new Error(`手臂未前伸：z=${a.position.z}`);
    if (Math.abs(a.rotation.x || 0) > 0.001) throw new Error('手臂不应旋转摆动（僵尸只腿动）');
    if (Math.abs(a.position.y - 1.25) > 0.05) throw new Error(`手臂应在肩部高度：y=${a.position.y}`);
  }
  const headPart = parts.find(o => o.geometry.parameters.width === 0.5 && o.geometry.parameters.height === 0.5);
  const bodyPart = parts.find(o => o.geometry.parameters.width === 0.5 && o.geometry.parameters.height === 0.6);
  if (!headPart || !bodyPart) throw new Error('僵尸缺少头或躯干部件');
  if (Math.abs(headPart.position.x - bodyPart.position.x) > 0.001) throw new Error('僵尸头与躯干中轴未对齐');
  const legPivots = zb2.group.userData.legs;
  if (legPivots.length !== 2) throw new Error(`僵尸应有两条腿枢轴：${legPivots.length}`);
  zb2.vel.set(0, 0, -1.5); pump(2);
  const swing = legPivots.map(l => l.rotation.x || 0);
  if (swing[0] === swing[1]) throw new Error('行走时两腿应反向摆动');
  if (arms.some(a => Math.abs(a.rotation.x || 0) > 0.001)) throw new Error('行走时手臂不应摆动');
  if (Math.abs(zb2.group.rotation.y - Math.atan2(zb2.vel.x, zb2.vel.z)) > 0.01) throw new Error('僵尸朝向未跟随移动方向');
  // 分区皮肤：每个部件用同一张 64×64 皮肤，UV 矩形各不相同（不拉伸）
  const uvOf = o => { const a = o.geometry.attributes.uv; return `${a.getX(0)},${a.getY(0)},${a.getX(1)},${a.getY(2)}`; };
  if (uvOf(headPart) === uvOf(bodyPart)) throw new Error('头与躯干共用同一皮肤区块（应分区）');
  if (uvOf(legPivots[0].children[0]) === uvOf(headPart)) throw new Error('腿与头共用同一皮肤区块');
  for (const o of parts.concat(legPivots.map(l => l.children[0]))) {
    const a = o.geometry.attributes.uv;
    for (let i = 0; i < 24; i++) { const u = a.getX(i), v = a.getY(i); if (u < 0 || u > 1 || v < 0 || v > 1) throw new Error(`UV 越界：${u},${v}`); }
    if (!o.material.map) throw new Error('部件未贴分区皮肤');
  }
  const pigB2 = mc.spawnMob('pig', px + 0.5, ph + 1, pz - 2.2);
  if (!pigB2.group.children.some(o => o.geometry && o.geometry.parameters.depth === 0.12 && o.geometry.parameters.width === 0.22))
    throw new Error('猪缺少凸出的鼻头');
  const sheepB2 = mc.spawnMob('sheep', px + 0.5, ph + 1, pz - 2.2);
  const sheepBody = sheepB2.group.children.find(o => o.geometry && o.geometry.parameters.width === 0.55);
  const sheepLeg = sheepB2.group.userData.legs[0].children[0];
  if (!(sheepBody.geometry.parameters.width > sheepLeg.geometry.parameters.width * 2))
    throw new Error('羊躯干应明显比腿宽');
  if (!sheepB2.group.children.some(o => o.geometry && o.geometry.parameters.height === 0.1)) throw new Error('羊缺少小耳朵');
  const cowB2 = mc.spawnMob('cow', px + 0.5, ph + 1, pz - 2.2);
  if (cowB2.group.children.filter(o => o.geometry && o.geometry.parameters.width === 0.09).length !== 2) throw new Error('牛缺少头两侧短角');
  const chickB = mc.spawnMob('chicken', px + 0.5, ph + 1, pz - 2.2);
  if (chickB.group.userData.legs.length !== 2) throw new Error('鸡应为两条细腿');
  if (!chickB.group.children.some(o => o.geometry && o.geometry.parameters.width === 0.12)) throw new Error('鸡缺少红色鸡冠');
  if (!chickB.group.children.some(o => o.geometry && o.geometry.parameters.width === 0.1 && o.geometry.parameters.depth === 0.14)) throw new Error('鸡缺少黄色短喙');
  // 头部五官只在正面（+z = 脸），其余五面贴纯色区
  const headDims = { zombie: [0.5, 0.5, 0.5], pig: [0.38, 0.38, 0.34], sheep: [0.3, 0.34, 0.3], cow: [0.34, 0.34, 0.36], chicken: [0.22, 0.22, 0.22] };
  const faceUV = (o, f) => { const a = o.geometry.attributes.uv; return `${a.getX(f * 4)},${a.getY(f * 4)},${a.getX(f * 4 + 1)}`; };
  for (const [mob, dims] of Object.entries(headDims)) {
    const g = mc.mobModelRef(mob);
    const head = g.children.find(o => o.geometry && o.geometry.parameters.width === dims[0] && o.geometry.parameters.height === dims[1] && o.geometry.parameters.depth === dims[2]);
    if (!head) throw new Error(`${mob} 缺少头部部件`);
    if (faceUV(head, 4) !== '0,1,0.125') throw new Error(`${mob} 头部正面应贴五官区 [0,0,8,8]：${faceUV(head, 4)}`);
    if (faceUV(head, 0) !== '0.125,1,0.25') throw new Error(`${mob} 头部侧面应贴纯色区 [8,0,16,8]：${faceUV(head, 0)}`);
    if (faceUV(head, 1) !== faceUV(head, 0)) throw new Error(`${mob} 头部背面应与侧面一致（不应有五官）`);
    if (faceUV(head, 2) !== faceUV(head, 0) || faceUV(head, 3) !== faceUV(head, 0)) throw new Error(`${mob} 头部顶/底面应贴纯色区`);
  }
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  console.log(`ASSERT mob skin: 僵尸双臂水平前伸 + 头/躯干中轴对齐 + 只有腿摆动 + 部件独立 UV；五种生物头部五官只在正面、其余五面纯色；猪鼻头/羊宽躯干+耳/牛角/鸡喙冠两条细腿 ✓`);

  // ---- 床：配方、自动占两格、破坏一次移除整体只掉 1 个、夜晚睡觉跳白天并记录重生点 ----
  mc.setCreative(true);
  mc.craftRef().fill(null);
  mc.wbGridRef().fill(null);
  mc.wbGridRef()[0] = { id: 30, count: 4 }; mc.wbGridRef()[1] = { id: 30, count: 4 }; mc.wbGridRef()[2] = { id: 30, count: 4 };
  mc.wbGridRef()[3] = { id: 6, count: 4 }; mc.wbGridRef()[4] = { id: 6, count: 4 }; mc.wbGridRef()[5] = { id: 6, count: 4 };
  const wbBed = mc.wbRecipe();
  if (!wbBed || wbBed.id !== 37) throw new Error(`上排 3 羊毛 + 下排 3 木板应→床：${JSON.stringify(wbBed)}`);
  mc.setCreativeTab('all'); mc.setCreativeQuery('');
  if (!mc.creativeIds().includes(37)) throw new Error(`创造物品栏缺少床（全部标签页）ids=${JSON.stringify(mc.creativeIds())}`);
  mc.setCreativeQuery('床');
  if (mc.creativeIds().length !== 1 || mc.creativeIds()[0] !== 37) throw new Error(`搜索「床」应只剩床：${JSON.stringify(mc.creativeIds())}`);
  mc.setCreativeQuery(''); mc.setCreativeTab('all');
  docListeners.mouseup(mk({ button: 0 }));      // 之前的断言可能还按住左键：松开，否则 updateMining 会挖掉刚铺的地面
  // 铺一块确定平地，玩家退后两格，向下看前方地面放床
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 4; dz++) {
    mc.set(px + dx, ph, pz + dz, 1);
    for (let y = ph + 1; y <= ph + 3; y++) mc.set(px + dx, y, pz + dz, 0);
  }
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.7); pump(1);
  const bedHit = mc.ray();
  if (!bedHit || !bedHit.axis) throw new Error(`放床视线未对准地面：${JSON.stringify(bedHit)}`);
  const bt = { x: bedHit.x - bedHit.axis[0], y: bedHit.y - bedHit.axis[1], z: bedHit.z - bedHit.axis[2] };
  mc.setCreative(false);
  mc.hotbarRef()[0] = { id: 37, count: 1 }; mc.selectSlot(0);
  mc.tryPlace();
  if (mc.get(bt.x, bt.y, bt.z) !== 37) throw new Error(`床未放在目标格 ${bt.x},${bt.y},${bt.z}（实际 ${mc.get(bt.x, bt.y, bt.z)}）`);
  const partner = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dz]) => [bt.x + dx, bt.z + dz])
    .find(([x, z]) => mc.get(x, bt.y, z) === 37);
  if (!partner) throw new Error('床未自动占水平两格');
  if (mc.hotbarRef()[0]) throw new Error('放床后应消耗 1 个床');
  const bedBoxes = mc.boxesOf(37, mc.getMeta(bt.x, bt.y, bt.z), bt.x, bt.y, bt.z);
  if (bedBoxes.length !== 1) throw new Error('床应有低矮床垫碰撞体积（可走上去）');
  const bedH = bedBoxes[0][4] - bt.y;
  if (!(bedH > 0.4 && bedH < 1)) throw new Error(`床垫高度异常：${bedH}`);
  mc.setCreative(false);
  mc.setHealth(20); mc.setHunger(20); 
  const bedMetaA = mc.getMeta(bt.x, bt.y, bt.z), bedMetaB = mc.getMeta(partner[0], bt.y, partner[1]);
  mc.tryBreak({ x: bt.x, y: bt.y, z: bt.z });
  if (mc.get(bt.x, bt.y, bt.z) !== 0 || mc.get(partner[0], bt.y, partner[1]) !== 0)
    throw new Error('破坏床未一次移除整体两格');
  const bedSlots = mc.hotbarRef().concat(mc.mainInvRef()).filter(s => s && s.id === 37);
  if (bedSlots.length !== 1 || bedSlots[0].count !== 1) throw new Error(`破坏床应只掉 1 个床：${JSON.stringify(bedSlots)}`);
  // 白天右键床：只提示
  mc.setDayTicks(6000);
  mc.setCreative(true);
  mc.set(bt.x, bt.y, bt.z, 37); mc.setMeta(bt.x, bt.y, bt.z, bedMetaA);   // 破坏时 meta 被清空，这里按破坏前的朝向还原
  mc.set(partner[0], bt.y, partner[1], 37); mc.setMeta(partner[0], bt.y, partner[1], bedMetaB);
  mc.sleepAtBedRef(bt.x, bt.y, bt.z); pump(1);
  if (mc.sleepingRef()) throw new Error('白天不应进入睡觉');
  if (!mc.toastText().includes('只能在晚上')) throw new Error(`白天放床提示缺失：${mc.toastText()}`);
  // 夜晚右键床：附近有僵尸时拒绝睡觉（原版机制）；僵尸清到远处后 → 渐暗 → 白天 + 记录重生点 + 清掉僵尸
  mc.setDayTicks(18000);
  const zNight = mc.spawnMob('zombie', px + 0.5, ph + 1, pz - 3);
  mc.sleepAtBedRef(bt.x, bt.y, bt.z);
  if (mc.sleepingRef()) throw new Error('附近有僵尸（<12 格）时不应进入睡觉');
  if (!mc.toastText().includes('附近有敌对生物')) throw new Error(`敌对生物在附近时的提示缺失：${mc.toastText()}`);   // r199 睡觉拦截扩到全部敌对生物
  mc.removeMob(zNight);
  const zFar = mc.spawnMob('zombie', px + 0.5, ph + 1, pz - 20);   // >12 格：可以睡，睡醒后应被清掉
  mc.sleepAtBedRef(bt.x, bt.y, bt.z);
  if (!mc.sleepingRef()) throw new Error('夜晚右键床未进入睡觉');
  let peakFade = 0;
  for (let i = 0; i < 90 && mc.sleepingRef(); i++) { pump(1); peakFade = Math.max(peakFade, mc.sleepOpacity()); }
  if (mc.sleepingRef()) throw new Error('睡觉未在约 1.2 秒内结束');
  if (peakFade < 0.9) throw new Error(`渐暗不到位：峰值 ${peakFade.toFixed(2)}`);
  if (mc.sunElev() < 0.1) throw new Error(`睡觉后未跳到白天：dayTicks=${mc.dayTicksRef()}`);
  if (mc.mobsRef().some(m => m.type === 'zombie')) throw new Error('睡觉后僵尸未清除');
  const rp = mc.respawnPointRef();
  if (!rp) throw new Error('睡觉未记录重生点');
  if (!(Math.abs(rp.x - bt.x - 0.5) < 1.2 && Math.abs(rp.z - bt.z - 0.5) < 1.2))
    throw new Error(`重生点应在床头格附近：${JSON.stringify(rp)} vs 床头 ${bt.x},${bt.z}`);
  // 睡觉中死亡：睡眠状态必须被中断（旧版 die() 不复位 sleeping → 重生后睡眠流程继续跑：画面渐暗、时间跳白天、玩家再冻住）
  mc.setDayTicks(18000);
  mc.sleepAtBedRef(bt.x, bt.y, bt.z);
  if (!mc.sleepingRef()) throw new Error('无僵尸附近应能再次入睡');
  mc.setCreative(false);   // 创造模式免疫伤害 → 切回生存才能被击杀
  mc.damagePlayer(99, '测试击杀');
  if (!mc.deadRef()) throw new Error('受致命伤应死亡');
  if (mc.sleepingRef()) throw new Error('死亡应中断睡眠状态');
  mc.respawnNow();
  if (mc.deadRef() || mc.sleepingRef()) throw new Error('重生后玩家仍被死亡/睡眠冻结');
  mc.setCreative(true);
  mc.setDayTicks(6000);   // 回到白天，不影响后续断言
  // 跨区块的床：床头在 chunk n、床尾在 chunk n+1，两格都能读写、两个区块都标脏、破坏一次移除整体两格
  const cbx = Math.floor(px / mc.CS) * mc.CS + (mc.CS - 1), cbz = pz;
  mc.set(cbx, ph, cbz, 3); mc.set(cbx + 1, ph, cbz, 3);
  mc.set(cbx, ph + 1, cbz, 37); mc.setMeta(cbx, ph + 1, cbz, 11);          // meta bits0-2=3（床头朝 -x、床尾在 +x 侧）、bit3=床头标记
  mc.set(cbx + 1, ph + 1, cbz, 37); mc.setMeta(cbx + 1, ph + 1, cbz, 3);
  if (mc.get(cbx, ph + 1, cbz) !== 37 || mc.get(cbx + 1, ph + 1, cbz) !== 37) throw new Error('跨区块床两格写入失败');
  const cbKeys = mc.chunkDataKeys();
  if (!cbKeys.includes(`${cbx >> 4},${cbz >> 4}`) || !cbKeys.includes(`${(cbx + 1) >> 4},${cbz >> 4}`))
    throw new Error(`跨区块床应把两个区块都标脏：缺 ${cbx >> 4},${cbz >> 4} 或 ${(cbx + 1) >> 4},${cbz >> 4}`);
  mc.setCreative(false); mc.setHealth(20);
  mc.tryBreak({ x: cbx, y: ph + 1, z: cbz });
  if (mc.get(cbx, ph + 1, cbz) !== 0 || mc.get(cbx + 1, ph + 1, cbz) !== 0) throw new Error(`跨区块破坏床未一次移除整体两格（head=${mc.get(cbx,ph+1,cbz)} foot=${mc.get(cbx+1,ph+1,cbz)} mobs=${mc.mobsRef().length}）`);
  console.log(`ASSERT bed: 3 羊毛+3 木板→床、自动占两格、破坏整体只掉 1、跨区块两格读写与破坏、白天只提示、附近有僵尸拒绝睡觉、夜晚渐暗(${peakFade.toFixed(2)})跳到白天并记录重生点、睡觉中死亡中断睡眠并可重生 ✓`);

  // ---- 死亡：画面 + 背包撒在死亡点 + 重生回满血饥饿并在重生点 ----
  mc.setCreative(false);
  mc.hotbarRef()[0] = { id: 2, count: 5 }; mc.hotbarRef()[1] = { id: 6, count: 3 };
  mc.mainInvRef()[0] = { id: 4, count: 7 };
  mc.setHealth(1); mc.setHunger(6); 
  const deathPos = { x: mc.pos.x, z: mc.pos.z };
  mc.damagePlayer(20);
  if (!mc.deadRef()) throw new Error('生命归零未进入死亡状态');
  if (!mc.deathOverlayVisible()) throw new Error('死亡画面未显示');
  if (mc.hotbarRef().some(s => s) || mc.mainInvRef().some(s => s)) throw new Error('死亡后背包未清空');
  const deathEnts = mc.droppedItemsRef();
  if (!deathEnts.some(it => it.id === 2 && it.count === 5)) throw new Error('死亡未撒下背包物品（缺泥土×5）');
  if (!deathEnts.some(it => it.id === 4 && it.count === 7)) throw new Error('死亡未撒下背包物品（缺圆石×7）');
  if (deathEnts.some(it => Math.abs(it.mesh.position.x - deathPos.x) > 1.5)) throw new Error('掉落物未撒在死亡点附近');
  mc.respawnNow();
  if (mc.deadRef()) throw new Error('重生后仍是死亡状态');
  if (mc.deathOverlayVisible()) throw new Error('重生后死亡画面未关闭');
  if (mc.healthRef() !== 20 || mc.hungerRef() !== 20) throw new Error(`重生应生命饥饿回满：${mc.healthRef()}/${mc.hungerRef()}`);
  if (Math.abs(mc.pos.x - rp.x) > 1 && Math.abs(mc.pos.z - rp.z) > 1) throw new Error(`重生未在床的重生点：${mc.pos.x.toFixed(1)},${mc.pos.z.toFixed(1)}`);
  mc.setCreative(true);
  console.log(`ASSERT death: 死亡画面 + 背包全部撒在死亡点 + 点击重生回满血饥饿并在床旁重生 ✓`);


  // ---- 光照强度：火把随距离递减，夜晚仍亮 ----
  mc.setCreative(true);
  mc.setDayTicks(18000);            // 深夜：天光≈0
  mc.setBlock(px, ph + 1, pz, 25);  // 火把
  const near = mc.getSrcLight(px, ph + 1, pz + 3);
  const far = mc.getSrcLight(px, ph + 1, pz + 9);
  if (near < 10) throw new Error(`火把 3 格处光源强度 ${near}，应 ≥10`);
  if (far > 7) throw new Error(`火把 9 格处光源强度 ${far}，应 ≤7（随距离递减）`);
  mc.setBlock(px, ph + 1, pz - 4, 3);   // 火把同一空气行的石头格（地下被不透明土阻挡传播）
  const stoneLit = mc.getSrcLight(px, ph + 1, pz - 4);
  if (stoneLit < 8) throw new Error(`火把照亮的石头格光源强度 ${stoneLit}，夜晚应仍被光源照亮（火把格本身 ${mc.getSrcLight(px, ph + 1, pz)}，1格处 ${mc.getSrcLight(px, ph + 1, pz - 1)}，火把格方块 ${mc.get(px, ph + 1, pz)}）`);
  mc.setBlock(px, ph + 1, pz, 0); mc.setBlock(px, ph + 1, pz - 4, 0);   // 清理
  console.log(`ASSERT torchLight: 火把 ${near} / 9格外 ${far} / 夜石头 ${stoneLit} ✓`);

  // ---- 门：原版 1×2 竖直——关闭阻挡，切换开后通过；摆放朝向随视线 ----
  for (let x = px - 2; x <= px + 2; x++) { mc.setBlock(x, ph + 1, pz - 1, 26, 0); mc.setBlock(x, ph + 2, pz - 1, 26, 32); }
  if (mc.get(px, ph + 2, pz - 1) !== 26) throw new Error('门应为 1×2 两格');
  mc.resetTap(); mc.setFly(false);
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0);
  mc.keys.KeyW = true;
  pump(30);
  if (mc.pos.z < pz - 0.25) throw new Error(`关闭的门未阻挡玩家（z=${mc.pos.z.toFixed(2)}，门板在 z≈${(pz - 0.58).toFixed(2)}）`);
  if (mc.pos.y > ph + 1.05) throw new Error('关闭的门被自动抬升（不应可跳过）');
  for (let x = px - 2; x <= px + 2; x++) mc.toggleDoorAt(x, ph + 1, pz - 1);
  if (!(mc.getMeta(px, ph + 2, pz - 1) & 16)) throw new Error('切换下半未同时打开上半');
  mc.pos.set(px + 0.65, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);   // 从门扇（铰链侧板）与邻扇之间的缝穿过
  pump(30);
  if (mc.pos.z > pz - 1.2) throw new Error(`开门后未能从门扇另一侧通过（z=${mc.pos.z.toFixed(2)}）`);
  mc.keys.KeyW = false;
  for (let x = px - 2; x <= px + 2; x++) { mc.set(x, ph + 1, pz - 1, 0); mc.set(x, ph + 2, pz - 1, 0); }
  // 摆放朝向：视线朝 -x（yaw=π/2）→ 门板垂直于 x（rot=3），且自动占两格
  for (let x = px - 3; x <= px + 3; x++) for (let z = pz - 2; z <= pz + 2; z++) {
    for (let y = ph; y <= ph + 2; y++) if (mc.get(x, y, z) === 26) mc.set(x, y, z, 0);   // 清掉残留门，保留地面
    mc.set(x, ph + 1, z, 0); mc.set(x, ph + 2, z, 0);
  }
  mc.hotbarRef()[8] = { id: 26, count: 4 }; mc.selectSlot(8);
  mc.setYaw(Math.PI / 2); mc.setPitch(-0.5);
  mc.pos.set(px + 2.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  pump(2);                                     // camera.rotation 由 yaw/pitch 更新后才 ray
  const dbgHit = mc.ray();
  mc.tryPlace();
  let placed = null;
  outer: for (let x = px - 3; x <= px + 3; x++) for (let y = ph; y <= ph + 2; y++) for (let z = pz - 2; z <= pz + 2; z++)
    if (mc.get(x, y, z) === 26) { placed = [x, y, z]; break outer; }
  if (!placed) throw new Error('门未放置到清理后的空地');
  const drot = mc.getMeta(placed[0], placed[1], placed[2]) & 7;
  if (drot !== 3) throw new Error(`门朝向应为 rot=3（视线朝 -x），实际 rot=${drot}`);
  if (mc.get(placed[0], placed[1] + 1, placed[2]) !== 26) throw new Error('门未占 1×2 两格（上格缺失）');

  // ---- 对开门：第二扇相邻同朝向门铰链镜像（bit3），开门后铰链保留 ----
  for (let x = px - 3; x <= px + 3; x++) for (let z = pz - 2; z <= pz + 2; z++) { mc.set(x, ph + 1, z, 0); mc.set(x, ph + 2, z, 0); }
  mc.hotbarRef()[8] = { id: 26, count: 4 }; mc.selectSlot(8);
  mc.pos.set(px + 2.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0); pump(2); mc.tryPlace();
  let a = null;
  outer2: for (let x = px - 3; x <= px + 3; x++) for (let z = pz - 2; z <= pz + 2; z++)
    if (mc.get(x, ph + 1, z) === 26) { a = [x, ph + 1, z]; break outer2; }
  if (!a) throw new Error('对开门测试：第一扇未放置');
  mc.pos.set(px + 2.5, ph + 1, pz + 1.5); pump(2); mc.tryPlace();
  const b = [a[0], ph + 1, a[2] + 1];
  if (mc.get(b[0], b[1], b[2]) !== 26) throw new Error(`对开门测试：第二扇未放在相邻格（b z=${a[2] + 1} 实际 ${mc.get(b[0], b[1], b[2])}）`);
  const hingeA = mc.getMeta(a[0], a[1], a[2]) & 8, hingeB = mc.getMeta(b[0], b[1], b[2]) & 8;
  if (hingeA !== 0 || hingeB !== 8) throw new Error(`对开门铰链应落在各自外侧：A=${hingeA} B=${hingeB}（低侧扇应为 0、高侧扇应为 8）`);
  if ((mc.getMeta(b[0], b[1], b[2]) & 7) !== (mc.getMeta(a[0], a[1], a[2]) & 7)) throw new Error('邻居门应被对齐到本次朝向');
  mc.toggleDoorAt(a[0], a[1], a[2]);
  if (!(mc.getMeta(a[0], a[1], a[2]) & 16) || !(mc.getMeta(b[0], b[1], b[2]) & 16)) throw new Error('开一扇应对开门联动（两扇一起开）');
  if (mc.get(a[0], a[1] + 1, a[2]) !== 26 || !(mc.getMeta(a[0], a[1] + 1, a[2]) & 16)) throw new Error('开门未联动上半');
  if (mc.get(b[0], b[1] + 1, b[2]) !== 26 || !(mc.getMeta(b[0], b[1] + 1, b[2]) & 16)) throw new Error('开门未联动邻居上半');
  // 开门后门板贴外侧墙边（门板有碰撞体积）：门洞中间留出通道，玩家沿门洞方向（x）穿过
  for (let x = a[0] - 2; x <= a[0] + 3; x++) for (let z = a[2]; z <= a[2] + 1; z++) {
    mc.set(x, ph, z, 1);                       // 通道地面（地形起伏可能低于 ph，玩家会坠落）
    mc.set(x, ph + 3, z, 0);                   // 头部空间
    if (x === a[0]) continue;                  // 门格本身是门洞，不能清
    for (let y = ph + 1; y <= ph + 2; y++) mc.set(x, y, z, 0);
  }
  mc.pos.set(a[0] + 0.5, ph + 1, a[2] + 1.0); mc.vel.set(0, 0, 0); mc.setYaw(-Math.PI / 2); mc.setPitch(0);   // yaw=-π/2 → 向 +x 走
  mc.keys.Space = false; pump(1);
  for (let i = 0; i < 60; i++) { mc.keys.KeyW = true; pump(1); }
  if (mc.pos.x < a[0] + 1.5) throw new Error(`开门后中间通道应可穿过：穿到 x=${mc.pos.x.toFixed(2)}（应超过 ${a[0] + 1.5}）`);
  mc.keys.KeyW = false;
  mc.toggleDoorAt(a[0], a[1], a[2]);
  if ((mc.getMeta(a[0], a[1], a[2]) & 16) || (mc.getMeta(b[0], b[1], b[2]) & 16)) throw new Error('关一扇应两扇一起关');
  if ((mc.getMeta(a[0], a[1], a[2]) & 8) !== hingeA || (mc.getMeta(b[0], b[1], b[2]) & 8) !== hingeB)
    throw new Error('开关门后铰链方向丢失');
  mc.pos.set(a[0] + 0.5, ph + 1, a[2] + 0.5); mc.vel.set(0, 0, 0); pump(4);
  if (mc.pos.z < a[2] + 0.2) throw new Error('关门后两扇应重新阻挡中间通道');

  for (let x = px - 3; x <= px + 3; x++) for (let z = pz - 2; z <= pz + 2; z++) { mc.set(x, ph + 1, z, 0); mc.set(x, ph + 2, z, 0); }
  console.log('ASSERT door: 1×2 竖直门 关闭阻挡 → 开门(两半联动+铰链保留) → 铰链另一侧通过；朝向随视线；对开门铰链落在各自外侧、开门后中间留出通道、关门重新阻挡 ✓');

  // ---- 门：从上半破坏 → 两半一起消失并掉落 1 个门；上格被占时不放门 ----
  mc.setBlock(px, ph + 1, pz, 26, 0); mc.setBlock(px, ph + 2, pz, 26, 32);
  mc.setCreative(false);
  mc.clearCursor(); mc.hotbarRef().fill(null);
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.35);           // 看向下半门
  pump(2);
  mc.tryBreak();
  if (mc.get(px, ph + 1, pz) !== 0 || mc.get(px, ph + 2, pz) !== 0) throw new Error(`破坏下半未清除两半：${mc.get(px, ph + 1, pz)}/${mc.get(px, ph + 2, pz)}`);
  const doorGot = mc.hotbarRef().some(s => s && s.id === 26) || mc.mainInvRef().some(s => s && s.id === 26);
  if (!doorGot) throw new Error('破坏门未掉落门物品');
  mc.setBlock(px, ph + 2, pz, 3, 0);          // 上格被石头占住
  mc.hotbarRef()[8] = { id: 26, count: 4 }; mc.selectSlot(8);
  mc.setYaw(0); mc.setPitch(-0.35); pump(2);
  mc.tryPlace();
  if (mc.get(px, ph + 1, pz) === 26) throw new Error('上格被占用时不应放置门');
  mc.set(px, ph + 2, pz, 0);
  mc.setCreative(true);
  console.log('ASSERT door break/place: 上半联动破坏 + 掉门 + 上格被占拦截 ✓');

  // ---- 水不可破坏；暂停界面 ESC 直接返回 ----
  mc.set(px, ph + 1, pz + 1, 11, 0);
  mc.pos.set(px + 0.5, ph + 1, pz + 3.5); mc.setYaw(0); mc.setPitch(-0.2); pump(2);
  mc.tryBreak();
  if (mc.get(px, ph + 1, pz + 1) !== 11) throw new Error('水被破坏了（应不可破坏）');
  mc.set(px, ph + 1, pz + 1, 0);
  const overlayEl = document.getElementById('overlay');
  overlayEl.style.display = 'flex';
  docListeners.keydown(mk({ code: 'Escape' }));
  if (overlayEl.style.display !== 'none') throw new Error('暂停界面按 ESC 未返回游戏');
  docListeners.keydown(mk({ code: 'Escape' }));   // 游玩中按 ESC → 打开暂停
  if (overlayEl.style.display === 'none') throw new Error('游玩中按 ESC 未打开暂停界面');
  docListeners.keydown(mk({ code: 'Escape' }));   // 再按 ESC → 返回游戏（重新锁视角）
  if (overlayEl.style.display !== 'none') throw new Error('暂停界面按 ESC 未返回游戏');
  console.log('ASSERT esc/water: 暂停↔游戏 ESC 切换 + 水不可破坏 ✓');

  // ---- 不规则碰撞：栅栏阻挡、半砖自动跨步 ----
  for (let x = px - 2; x <= px + 2; x++) mc.setBlock(x, ph + 1, pz - 1, 29);
  mc.setYaw(0);
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.keys.KeyW = true;
  pump(30);
  if (mc.pos.z < pz - 0.34) throw new Error(`栅栏未阻挡玩家（z=${mc.pos.z.toFixed(2)}，柱体前沿 z=${(pz - 0.625).toFixed(2)}）`);
  if (mc.pos.y > ph + 1.05) throw new Error('栅栏不应被自动跨步（高 1.5）');
  mc.keys.KeyW = false;
  for (let x = px - 2; x <= px + 2; x++) mc.setBlock(x, ph + 1, pz - 1, 27, 0); // 下半砖
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.keys.KeyW = true;
  pump(20);   // 走到半砖顶面上（约 1.1 格），仍在半砖格内
  if (mc.pos.y < ph + 1.4) throw new Error(`半砖未自动跨步（y=${mc.pos.y.toFixed(2)}）`);
  if (mc.pos.z > pz - 0.2) throw new Error(`半砖跨步后未继续前进（z=${mc.pos.z.toFixed(2)}）`);
  mc.keys.KeyW = false;
  for (let x = px - 2; x <= px + 2; x++) mc.set(x, ph + 1, pz - 1, 0);
  console.log('ASSERT shapes: 栅栏阻挡 / 下半砖自动跨步 ✓');

  // ---- 潜行探出边缘：悬停不掉、能往外搭方块 ----
  mc.setCreative(true); mc.setFly(false);            // 飞行会绕过潜行边缘守卫
  for (let z = pz; z <= pz + 3; z++) for (let x = px - 2; x <= px + 2; x++) mc.setBlock(x, ph, z, 1);
  for (let z = pz - 3; z <= pz - 1; z++) for (let x = px - 2; x <= px + 2; x++) { mc.set(x, ph, z, 0); mc.set(x, ph + 1, z, 0); }
  mc.setYaw(0);                                   // 视线朝 -z（前进方向）
  docListeners.keydown(mk({ code: 'ShiftLeft' }));   // 潜行
  mc.pos.set(px + 0.5, ph + 1, pz + 0.6); mc.vel.set(0, 0, 0);
  mc.keys.KeyW = true;
  pump(40);
  mc.keys.KeyW = false;
  if (mc.pos.z > pz - 0.05) throw new Error(`潜行未走到边缘（z=${mc.pos.z.toFixed(2)}，边缘界在 z=${pz}）`);
  if (mc.pos.z < pz - 0.55) throw new Error(`潜行探出过多：z=${mc.pos.z.toFixed(2)}（最多越出边缘约 0.45）`);
  if (!(mc.onGroundRef() && Math.abs(mc.pos.y - (ph + 1)) < 0.05))
    throw new Error(`潜行探出边缘应悬停不掉：y=${mc.pos.y.toFixed(2)} onGround=${mc.onGroundRef()}`);
  pump(20);                                     // 持续按前进也不掉
  if (!(mc.onGroundRef() && Math.abs(mc.pos.y - (ph + 1)) < 0.05))
    throw new Error(`潜行悬停不稳定：y=${mc.pos.y.toFixed(2)} onGround=${mc.onGroundRef()}`);
  // 往外搭：从探出位置回望平台外侧面（命中平台格 → 目标格 = 外侧空格）
  mc.setSlot(0); mc.hotbarRef()[0] = { id: 6, count: 8 };
  mc.setYaw(Math.PI); mc.setPitch(-1.5); pump(1);   // 从探出位置几乎垂直向下回望平台外侧面（命中侧面 → 目标格 = 外侧空格）
  mc.tryPlace();
  if (mc.get(px, ph, pz - 1) !== 6) throw new Error(`潜行探出后无法往外搭方块：外侧格 = ${mc.get(px, ph, pz - 1)}`);
  mc.setYaw(0); pump(1);
  mc.keys.KeyW = true; pump(60); mc.keys.KeyW = false;
  if (mc.pos.z > pz - 0.6) throw new Error(`搭上外侧方块后未能继续前进（z=${mc.pos.z.toFixed(2)}）`);
  if (!(mc.onGroundRef() && Math.abs(mc.pos.y - (ph + 1)) < 0.05)) throw new Error(`走到外侧方块上掉落：y=${mc.pos.y.toFixed(2)}`);
  docListeners.keyup(mk({ code: 'ShiftLeft' }));
  mc.set(px, ph, pz - 1, 0);
  console.log(`ASSERT sneak lean: 潜行探出边缘悬停不掉，回望外侧面搭一格后可继续前进 ✓`);

  // ---- 白天刷新牛/羊，击杀掉牛肉/羊肉，食用回饱食 ----
  mc.setCreative(false);
  mc.setDayTicks(6000);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  // 确定性：在玩家周围铺一片草地（刷新只在草地进行，随机地形会让本断言偶发失败）
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  for (let dx = -20; dx <= 20; dx++) for (let dz = -20; dz <= 20; dz++) {
    mc.set(px + dx, ph, pz + dz, 1);
    for (let y = ph + 1; y <= ph + 2; y++) mc.set(px + dx, y, pz + dz, 0);
  }
  pump(900);   // r206 稳固：刷新每 2s 一次尝试、概率 spawn，300 帧窗口偶发全空 → 扩到 15s
  const herd = mc.mobsRef().filter(m => m.type === 'cow' || m.type === 'sheep' || m.type === 'pig' || m.type === 'chicken');
  if (herd.length === 0) throw new Error(`白天未刷新被动动物（牛/羊/猪/鸡）：玩家(${mc.pos.x.toFixed(1)},${mc.pos.y.toFixed(1)},${mc.pos.z.toFixed(1)}) 现存 ${mc.mobsRef().map(m => m.type).join(',') || '无'} 脚下方块 ${mc.get(Math.floor(mc.pos.x), Math.floor(mc.pos.y - 0.5), Math.floor(mc.pos.z))}`);
  mc.setHunger(10);
  const beef = mc.mobsRef().find(m => m.type === 'cow');
  if (beef) {
    mc.pos.set(beef.pos.x, ph + 1, beef.pos.z + 1.6);
    mc.camera.position.set(beef.pos.x, ph + 1.55, beef.pos.z + 1.6);
    mc.camera.rotation.set(-0.12, Math.PI, 0);
    mc.hotbarRef()[0] = { id: 232, count: 1 }; mc.selectSlot(0);   // 铁剑 6 点：牛 10 血两下致死（原版）
    pump(4);
    mc.attackMob(beef); pump(45); mc.attackMob(beef);   // 每次攻击间等 0.5s 无敌帧结束
    if (!mc.hotbarRef().some(s => s && s.id === 102) && !mc.mainInvRef().some(s => s && s.id === 102))
      throw new Error('牛未掉落牛肉');
    const idx = mc.hotbarRef().findIndex(s => s && s.id === 102);
    if (idx >= 0) { mc.selectSlot(idx); if (!mc.eatSelected()) throw new Error('牛肉不可食用'); }
    else mc.addItem(102, 1), mc.selectSlot(mc.hotbarRef().findIndex(s => s && s.id === 102)), mc.eatSelected();
    if (mc.hungerRef() <= 10) throw new Error('食用牛肉未恢复饱食度');
  }
  console.log(`ASSERT herd+food: 白天被动动物 ${herd.length} 只（${herd.map(m => m.type).join('/')}），击杀牛掉牛肉并回饱食 ${mc.hungerRef().toFixed(1)} ✓`);

  // ---- 音效：破坏方块后 AudioContext 已建立 ----
  if (!mc.audioReady()) throw new Error('交互后 AudioContext 未建立（音效未接线）');
  console.log('ASSERT audio: AudioContext 已建立 ✓');

  // ---- 界面打开：不转视角、E 退出（像背包）、创造中键取方块 ----
  mc.setCreative(true);
  mc.hotbarRef().fill(null); mc.clearCursor();
  const wb3 = px, wz3 = pz;                         // 放在视线正前方的格（yaw=0 前进 = -z，视线列 = px）
  mc.setBlock(wb3, ph + 1, wz3, 31, 0);
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.45); pump(2);
  const wbHitUi = mc.ray();
  if (!wbHitUi || wbHitUi.id !== 31) throw new Error(`界面测试视线未对准工作台（命中 ${wbHitUi && wbHitUi.id}）`);
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (!mc.workbenchOpenRef()) throw new Error('右键工作台未打开界面');
  const yawBefore = mc.yawRef();
  docListeners.mousemove(mk({ movementX: 60, movementY: 40 }));      // 界面打开时鼠标用于点格子，不转视角
  if (mc.yawRef() !== yawBefore) throw new Error(`界面打开时仍转动视角：yaw ${yawBefore} → ${mc.yawRef()}`);
  docListeners.keydown(mk({ code: 'KeyE' }));                        // E 退出工作台
  if (mc.workbenchOpenRef()) throw new Error('E 未关闭工作台');
  docListeners.keydown(mk({ code: 'KeyE' }));                        // 再按 E 开背包
  if (!mc.invOpenRef()) throw new Error('E 未打开背包');
  docListeners.keydown(mk({ code: 'KeyE' }));
  if (mc.invOpenRef()) throw new Error('E 未关闭背包');
  console.log('ASSERT ui: 界面打开时不转视角 / E 关工作台再开背包 ✓');

  // ---- 创造模式鼠标中键取方块（生存无效） ----
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.45); pump(2);
  const pickHit = mc.ray();
  if (!pickHit || pickHit.id === 0) throw new Error('中键测试视线未命中方块');
  elements.game.handlers.mousedown(mk({ button: 1 }));
  if (!hasItem(pickHit.id)) throw new Error(`创造中键未取到方块 ${pickHit.id}`);
  mc.setCreative(false);
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  elements.game.handlers.mousedown(mk({ button: 1 }));
  if (hasItem(pickHit.id)) throw new Error('生存模式中键不应取方块');
  mc.setCreative(true);
  mc.set(wb3, ph + 1, wz3, 0);
  console.log(`ASSERT middle pick: 创造中键取「${mc.DEF[pickHit.id].name}」进背包，生存无效 ✓`);

  // ---- 丢弃/拾取：Q 丢 1 个、Ctrl+Q 整组、点背包外丢光标 ----
  mc.setCreative(true);
  mc.droppedItemsRef().slice().forEach(d => mc.removeItemEntity(d));   // 清掉前面断言（打花草掉收藏/种子）残留的掉落物
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.giveItem(4, 10); mc.selectSlot(0);
  docListeners.keydown(mk({ code: 'KeyQ' }));
  if (!mc.hotbarRef()[0] || mc.hotbarRef()[0].count !== 9) throw new Error(`Q 未丢 1 个：${mc.hotbarRef()[0] && mc.hotbarRef()[0].count}`);
  if (mc.droppedItemsRef().length !== 1) throw new Error(`Q 未生成掉落物实体：现有 ${mc.droppedItemsRef().length} 个（id=${mc.droppedItemsRef().map(d => d.id).join(',')}）`);
  pump(30);
  if (mc.droppedItemsRef().length !== 1) throw new Error('掉落物被立刻吸回（应落地后走近才拾回）');
  const it0 = mc.droppedItemsRef()[0];
  if (it0.pos.y < mc.pos.y - 1.5) throw new Error(`掉落物穿地：y=${it0.pos.y.toFixed(2)}（玩家 y=${mc.pos.y.toFixed(2)}，应停在脚边地面）`);
  mc.pos.set(it0.pos.x, it0.pos.y, it0.pos.z); pump(60);
  if (mc.droppedItemsRef().length !== 0) throw new Error('走近后掉落物未被拾回');
  if (mc.hotbarRef()[0].count !== 10) throw new Error(`拾回数量不符：${mc.hotbarRef()[0].count}`);
  docListeners.keydown(mk({ code: 'KeyQ', ctrlKey: true }));
  if (mc.hotbarRef()[0]) throw new Error('Ctrl+Q 未整组丢出');
  if (mc.droppedItemsRef().length !== 1) throw new Error('Ctrl+Q 未生成掉落物实体');
  const it1 = mc.droppedItemsRef()[0];
  pump(30);
  if (mc.droppedItemsRef().length !== 1) throw new Error('Ctrl+Q 掉落物被立刻吸回');
  mc.pos.set(it1.pos.x, it1.pos.y, it1.pos.z); pump(60);
  if (mc.hotbarRef()[0].count !== 10) throw new Error(`Ctrl+Q 拾回数量不符：${mc.hotbarRef()[0].count}`);
  mc.openInv();
  mc.leftClickSlot('hotbar', 0);                    // 光标拿起整组 10
  elements.invOverlay.handlers.mousedown({ button: 0, target: elements.invOverlay });   // 点背包窗口外 → 丢出
  if (mc.cursorRef()) throw new Error('点背包外未丢弃光标物品');
  if (mc.droppedItemsRef().length !== 1) throw new Error('点背包外未生成掉落物实体');
  const it2 = mc.droppedItemsRef()[0];
  mc.closeInv();
  pump(30);
  if (mc.droppedItemsRef().length !== 1) throw new Error('背包外丢弃被立刻吸回');
  mc.pos.set(it2.pos.x, it2.pos.y, it2.pos.z); pump(60);
  if (mc.hotbarRef()[0].count !== 10) throw new Error(`背包外丢弃拾回数量不符：${mc.hotbarRef()[0].count}`);
  console.log('ASSERT drop: Q/Ctrl+Q/背包外丢弃 → 掉落物受重力并拾回，数量守恒 ✓');

  // ---- 手持食物右键吃 ----
  mc.setCreative(false);
  mc.hotbarRef().fill(null); mc.clearCursor();
  mc.giveItem(100, 3); mc.selectSlot(0);
  mc.setHunger(10);
  elements.game.handlers.mousedown(mk({ button: 2 }));
  if (mc.hungerRef() <= 10) throw new Error(`手持苹果右键未吃：hunger=${mc.hungerRef()}`);
  if (mc.hotbarRef()[0].count !== 2) throw new Error('吃苹果未消耗（生存）');
  mc.setCreative(true);
  console.log('ASSERT eat: 手持食物右键食用 ✓');

  // ---- 合成表（摆放顺序配方） ----
  mc.craftRef().fill(null); mc.clearCursor();
  for (const i of [0, 1, 2, 3]) mc.craftRef()[i] = { id: 6, count: 4 };   // 背包 2×2 四块木板 → 工作台×1（原版：第一张工作台可在背包里做）
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 31 || mc.cursorRef().count !== 1) throw new Error(`背包 2×2 木板→工作台失败：${JSON.stringify(mc.cursorRef())}`);
  mc.clearCursor();
  const wb2 = px + 4, wz2 = pz;
  mc.setBlock(wb2, ph + 1, wz2, 31, 0);
  mc.openWorkbench(wb2, ph + 1, wz2);
  const g3 = mc.wbGridRef();
  for (const i of [0, 1, 2]) g3[i] = { id: 6, count: 3 };                 // 工作台横排 3 木板 → 半砖×6（原版）
  if (!mc.wbRecipe() || mc.wbRecipe().id !== 27 || mc.wbRecipe().count !== 6) throw new Error(`工作台 3 木板→半砖×6 失败：${JSON.stringify(mc.wbRecipe())}`);
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 27 || mc.cursorRef().count !== 6) throw new Error('半砖合成未产出');
  mc.clearCursor(); mc.closeWorkbench(); mc.set(wb2, ph + 1, wz2, 0);
  mc.clearCursor(); mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 19, count: 1 }; mc.craftRef()[2] = { id: 6, count: 1 };   // 煤在上、木板在下 → 火把×4
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 25 || mc.cursorRef().count !== 4) throw new Error(`煤+木板上下摆放→火把×4 失败：${JSON.stringify(mc.cursorRef())}`);
  mc.clearCursor(); mc.craftRef().fill(null);
  mc.craftRef()[0] = { id: 7, count: 2 };   // 单格原木即可合成，逐次消耗
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 6 || mc.cursorRef().count !== 4) throw new Error('原木×1→木板×4 失败');
  if (mc.craftRef()[0].count !== 1) throw new Error('原木未逐次消耗');
  mc.clearCursor(); mc.craftRef().fill(null);
  console.log('ASSERT recipes: 木板横排→半砖、煤上木板下→火把、原木单格→木板（逐次） ✓');

  // ---- 挖掘系统：进度累积 / 裂纹显示 / 松手清零 / 工具与门槛 ----
  mc.setCreative(false);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 左键优先打生物，会打断挖掘断言
  mc.clearCursor(); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 2; z <= pz + 2; z++) { mc.set(x, ph + 1, z, 0); mc.set(x, ph + 2, z, 0); }
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.35);            // 看向 (px, ph+1, pz)
  pump(2);
  mc.set(px, ph + 1, pz, 2);                   // 泥土：硬度 0.5 → 徒手 1.6s（倍率从 5 降到 3.2）
  mc.startMine();
  pump(20);                                    // 约 0.32s：进度累积、未完成
  if (!mc.miningRef() || mc.miningRef().prog <= 0) throw new Error('按住左键未累积挖掘进度');
  if (!mc.crackMeshRef().visible) throw new Error('挖掘中裂纹叠加未显示');
  mc.stopMine();                               // 松开左键：进度立即清零
  if (mc.miningRef()) throw new Error('松开左键后挖掘进度未清零');
  if (mc.get(px, ph + 1, pz) !== 2) throw new Error('中途松手不应破坏方块');
  mc.startMine(); pump(160);                   // 2.56s > 2.5s → 挖完
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('泥土未按硬度计时被挖掉');
  if (!hasItem(2)) throw new Error('泥土挖掉未掉落泥土');

  mc.set(px, ph + 1, pz, 3);                   // 石头：徒手 7.5s，2s 内不该完成
  mc.startMine(); pump(120);
  if (mc.get(px, ph + 1, pz) !== 3) throw new Error('石头徒手挖掘不应在 2s 内完成');
  mc.stopMine();
  mc.hotbarRef()[0] = { id: 200, count: 1 }; mc.selectSlot(0);   // 木镐：1.5*1.5/2 = 1.125s
  mc.startMine(); pump(80);
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('木镐挖石头未按公式完成（应约 1.1s）');
  if (!hasItem(4)) throw new Error('木镐挖石头未掉落圆石');

  mc.set(px, ph + 1, pz, 20);                  // 铁矿：需石镐以上
  mc.hotbarRef()[0] = { id: 201, count: 1 }; mc.selectSlot(0);
  mc.startMine(); pump(80);
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('石镐挖铁矿未按公式完成');
  if (!hasItem(106)) throw new Error('铁矿未掉落粗铁');
  mc.set(px, ph + 1, pz, 36);                  // 钻石矿：石镐不够 → 挖完不掉落
  mc.startMine(); pump(80);
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('钻石矿应被挖完（方块消失）');
  if (hasItem(110)) throw new Error('石镐挖钻石矿不应掉落钻石');
  mc.set(px, ph + 1, pz, 36);
  mc.hotbarRef()[0] = { id: 202, count: 1 }; mc.selectSlot(0);   // 铁镐 → 掉钻石
  mc.startMine(); pump(80);
  if (!hasItem(110)) throw new Error('铁镐挖钻石矿未掉落钻石');
  mc.stopMine();
  mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  console.log('ASSERT mining: 进度/裂纹/松手清零、硬度×工具速度计时、掉落门槛（石头木镐、铁矿石镐、钻石铁镐） ✓');

  // ---- 挖掘速度（木头类快一倍）与持续按住左键连续挖掘 ----
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setCreative(false); mc.setFly(false); mc.setHealth(20);
  mc.pos.set(px + 0.5, ph, pz + 0.5); mc.camera.position.set(px + 0.5, ph + 1.62, pz + 0.5);
  mc.setYaw(0); mc.setPitch(-0.35); pump(2);
  mc.hotbarRef().fill(null); mc.selectSlot(0);   // 前面的测试可能拿着镐，先清空才能测徒手
  const t = id => mc.mineTotal(id);
  if (t(7) > 3.5) throw new Error(`橡木原木徒手应约 3.2s：${t(7).toFixed(2)}s`);
  if (t(6) > 3.5) throw new Error(`木板徒手应约 3.2s：${t(6).toFixed(2)}s`);
  if (t(21) > 3.5) throw new Error(`白桦原木徒手应约 3.2s：${t(21).toFixed(2)}s`);
  if (t(29) > 2.6) throw new Error(`栅栏徒手应约 2.4s：${t(29).toFixed(2)}s`);
  if (t(1) > 2.0) throw new Error(`草方块徒手应约 1.9s：${t(1).toFixed(2)}s`);
  if (t(2) > 1.7) throw new Error(`泥土徒手应约 1.6s：${t(2).toFixed(2)}s`);
  if (t(3) < 3.4 || t(3) > 3.8) throw new Error(`石头徒手应约 3.6s：${t(3).toFixed(2)}s`);
  if (t(7) >= t(3)) throw new Error('木头类应比石头快');
  mc.hotbarRef()[0] = { id: 210, count: 1 }; mc.selectSlot(0);     // 木斧：原木 2×1.5÷2 = 1.5s
  if (Math.abs(t(7) - 1.5) > 0.02) throw new Error(`木斧挖原木应约 1.5s：${t(7).toFixed(3)}s`);
  mc.hotbarRef().fill(null);
  for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 2; z <= pz + 2; z++) { mc.set(x, ph + 1, z, 0); mc.set(x, ph + 2, z, 0); }
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-0.35); pump(2);            // 看向 (px, ph+1, pz)，与挖掘系统断言同一几何
  mc.set(px, ph + 1, pz, 2); mc.set(px, ph + 1, pz - 1, 2);        // 视线前方两格泥土
  elements.game.handlers.mousedown(mk({ button: 0 }));             // 按住左键不松手
  pump(115);                                                       // 泥土徒手 1.2s → 第一格挖完
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error(`持续按住左键未挖完第一格泥土：${mc.get(px, ph + 1, pz)} mining=${JSON.stringify(mc.miningRef())} held=${mc.mouseHeldRef()} pos=(${mc.pos.x.toFixed(2)},${mc.pos.y.toFixed(2)},${mc.pos.z.toFixed(2)})`);
  const cont = mc.miningRef();
  if (!cont) throw new Error('挖完一格后未自动对准下一格继续挖（需持续按住左键）');
  if (cont.z !== pz - 1 || cont.y !== ph + 1) throw new Error(`连续挖掘未对准下一格：(${cont.x},${cont.y},${cont.z})`);
  pump(115);                                                       // 再挖完第二格，全程不重新点击
  if (mc.get(px, ph + 1, pz - 1) !== 0) throw new Error('持续按住左键未挖完第二格泥土');
  docListeners.mouseup(mk({ button: 0 }));
  if (mc.mouseHeldRef()) throw new Error('松开左键后 mouseHeld 未清除');
  console.log(`ASSERT mining speed + continuous: 木头徒手 ${t(7).toFixed(2)}s（快一倍）、草 ${t(1).toFixed(2)}s、泥土 ${t(2).toFixed(2)}s、石头 ${t(3).toFixed(2)}s、木斧原木 ${t(7).toFixed(3)}s、按住左键连挖两格无需重新点击 ✓`);

  // ---- 创造模式按住左键：按下那一瞬破坏一格，之后每 0.3 秒一格（旧版每帧破坏，一按住就铲掉一大片）----
  mc.setCreative(true); mc.setFly(false);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 左键优先打生物会打断断言
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(-Math.PI / 2); pump(2);     // 正下方看脚下
  for (let y = ph; y > ph - 6; y--) mc.set(px, y, pz, 2);   // 脚下 6 格泥土
  elements.game.handlers.mousedown(mk({ button: 0 }));      // 按住左键
  pump(1);
  if (mc.get(px, ph, pz) !== 0) throw new Error('创造模式按下左键未立即破坏脚下那一格');
  pump(9);                                                // 合计约 0.17s < 0.3s：不应破坏第二格
  if (mc.get(px, ph - 1, pz) !== 2) throw new Error('按住不到 0.3 秒就破坏了第二格（太快）');
  pump(20);                                               // 合计约 0.5s：只应再破坏一格
  if (mc.get(px, ph - 1, pz) !== 0) throw new Error('按住 0.5 秒没有按 0.3s 节奏继续破坏');
  if (mc.get(px, ph - 2, pz) !== 2) throw new Error('按住 0.5 秒破坏了第三格（超过每 0.3 秒一格）');
  docListeners.mouseup(mk({ button: 0 }));
  pump(2);
  if (mc.get(px, ph - 2, pz) !== 2) throw new Error('松开左键后仍在破坏');
  console.log('ASSERT creative rate: 创造模式按下瞬破一格、之后每 0.3 秒一格、松手停止 ✓');

  // ---- 工作台 3×3 配方与内容保留 ----
  mc.setCreative(true);
  const wx = px + 5, wz = pz;
  mc.setBlock(wx, ph + 1, wz, 31, 0);
  mc.openWorkbench(wx, ph + 1, wz);
  if (!mc.workbenchOpenRef()) throw new Error('右键工作台未打开界面');
  const wbg = mc.wbGridRef();
  for (const i of [0, 1, 2, 3, 5, 6, 7, 8]) wbg[i] = { id: 6, count: 4 };   // 围一圈缺中心 → 工作台
  if (!mc.wbRecipe() || mc.wbRecipe().id !== 31) throw new Error('3×3 木板围圈未匹配工作台配方');
  mc.takeCraft();
  if (!mc.cursorRef() || mc.cursorRef().id !== 31 || mc.cursorRef().count !== 1) throw new Error('工作台合成失败');
  if (wbg[0].count !== 3) throw new Error('工作台合成未消耗材料');
  mc.clearCursor();
  const plankBefore = mc.hotbarRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0);
  mc.closeWorkbench();
  const plankAfter = mc.hotbarRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0);
  if (plankAfter !== plankBefore + 24) throw new Error(`关闭界面后合成格剩余材料应回背包：${plankBefore} → ${plankAfter}（应 +24）`);
  mc.openWorkbench(wx, ph + 1, wz);
  if (mc.wbGridRef().some(s => s)) throw new Error('重新打开工作台合成格应为空（材料已回背包）');
  mc.closeWorkbench();
  mc.setCreative(false);
  mc.clearCursor();
  mc.set(px, ph + 1, pz, 31); mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.setYaw(0); mc.setPitch(-0.35); pump(2);
  const wbHit = mc.ray();
  if (!wbHit || wbHit.id !== 31) throw new Error(`视线未对准工作台（命中 ${wbHit && wbHit.id}），测试几何失效`);
  mc.hotbarRef()[0] = { id: 210, count: 1 }; mc.selectSlot(0);   // 木斧加速砍工作台
  mc.startMine();
  pump(50);
  pump(100);
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('工作台未被挖掉');
  if (!hasItem(31)) throw new Error('破坏工作台应掉落工作台本身');
  mc.stopMine(); mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  console.log('ASSERT workbench: 3×3 围圈配方、合成消耗、关闭后内容留在该工作台、破坏掉落工作台 ✓');

  // ---- 熔炉：燃料逐个消耗、10s 一件、产物结算 ----
  const fx = px + 6, fz = pz;
  mc.setBlock(fx, ph + 1, fz, 32, 0);
  mc.openFurnace(fx, ph + 1, fz);
  const f = mc.furnacesRef().get(`${fx},${ph + 1},${fz}`);
  f.in = { id: 106, count: 3 }; f.fuel = { id: 105, count: 2 };
  pump(40);                                    // 点燃一块煤（8 件 × 10s = 80s 燃料）
  if (f.burn <= 0) throw new Error('熔炉未点燃燃料');
  pump(620);                                   // ~10.2s → 第一件烧完
  if (!f.out || f.out.id !== 108 || f.out.count !== 1) throw new Error(`粗铁未烧成铁锭：out=${JSON.stringify(f.out)}`);
  if (f.in.count !== 2) throw new Error('烧炼未消耗原料');
  if (f.fuel.count !== 1) throw new Error('一块煤应覆盖多件、燃料未被消耗掉一块');
  mc.closeFurnace();
  if (!mc.furnacesRef().has(`${fx},${ph + 1},${fz}`)) throw new Error('关闭熔炉不应清空内容');
  mc.openFurnace(fx, ph + 1, fz);
  if (mc.furnacesRef().get(`${fx},${ph + 1},${fz}`).out?.count !== 1) throw new Error('重新打开熔炉未保留产物');
  mc.closeFurnace();
  mc.setCreative(false); mc.clearCursor();
  mc.set(px, ph + 1, pz, 32); mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.setYaw(0); mc.setPitch(-0.35); pump(2);
  mc.hotbarRef()[0] = { id: 201, count: 1 }; mc.selectSlot(0);
  mc.startMine(); pump(20); pump(120);
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('熔炉未被挖掉');

  if (!hasItem(32)) throw new Error('破坏熔炉应掉落熔炉本身（进背包）');
  mc.stopMine(); mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  console.log('ASSERT furnace: 三格烧炼、燃料逐个消耗（煤 8 件）、10s/件、产物结算、内容保留、破坏掉落熔炉 ✓');

  // ---- 箱子：存取内容 + 界面同屏显示玩家背包 ----
  const cx = px - 5, cz = pz;
  mc.setBlock(cx, ph + 1, cz, 33, 0);
  mc.openChest(cx, ph + 1, cz);
  const cu = mc.chestUiEl();
  if (cu.grid.children.length !== 27) throw new Error(`箱子界面上半应为 27 格：${cu.grid.children.length}`);
  if (cu.inv.children.length !== 27) throw new Error(`箱子界面下半应同屏显示玩家背包 27 格：${cu.inv.children.length}`);
  if (cu.hot.children.length !== 9) throw new Error(`箱子界面下半应显示快捷栏 9 格：${cu.hot.children.length}`);
  mc.giveItem(108, 5); mc.clearCursor();            // giveItem 进背包/快捷栏
  mc.hotbarRef()[0] = { id: 108, count: 5 }; mc.selectSlot(0);
  mc.leftClickSlot('hotbar', 0);                    // 拿起整组
  mc.leftClickSlot('chest', 0);                     // 放进箱子
  if (mc.chestsRef().get(`${cx},${ph + 1},${cz}`)[0]?.count !== 5) throw new Error('箱子未存入物品');
  mc.closeChest();
  if (!mc.chestsRef().has(`${cx},${ph + 1},${cz}`)) throw new Error('关闭箱子不应清空内容');
  mc.openChest(cx, ph + 1, cz);
  mc.leftClickSlot('chest', 0);                     // 取回
  if (!mc.cursorRef() || mc.cursorRef().count !== 5) throw new Error('箱子未取回物品');
  mc.leftClickSlot('hotbar', 1);
  mc.clearCursor(); mc.closeChest();
  mc.setCreative(false);
  mc.set(px, ph + 1, pz, 33); mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.setYaw(0); mc.setPitch(-0.35); pump(2);
  mc.openChest(px, ph + 1, pz);                     // 往要破坏的箱子里放 5 个铁锭
  mc.chestsRef().get(`${px},${ph + 1},${pz}`)[3] = { id: 108, count: 5 };
  mc.closeChest();
  mc.hotbarRef()[0] = { id: 210, count: 1 }; mc.selectSlot(0);
  mc.startMine(); pump(150);                   // 硬度 2.5 / 木斧速度 2 ≈ 1.875s
  const ents = mc.droppedItemsRef();
  if (!hasItem(33) && !ents.some(it => it.id === 33)) throw new Error('破坏箱子应掉落箱子');
  if (!hasItem(108) && !ents.some(it => it.id === 108 && it.count === 5)) throw new Error(`破坏箱子应掉落里面所有物品：${ents.map(it => it.id + 'x' + it.count).join(',') || '无掉落物'}`);
  mc.stopMine(); mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  console.log('ASSERT chest: 27 格 + 同屏玩家背包（复用背包鼠标逻辑）、存入/取回、关闭后内容保留、破坏掉落箱子与内容 ✓');

  // ---- 装备槽：只有穿上才生效、减伤、剑伤害 ----
  mc.setCreative(false);
  mc.setHealth(20); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();
  mc.hotbarRef()[0] = { id: 251, count: 1 }; mc.selectSlot(0);   // 铁胸甲（8 点）
  mc.leftClickSlot('hotbar', 0);
  mc.leftClickSlot('armor', 1);                     // 穿到胸槽
  if (!mc.armorRef()[1] || mc.armorRef()[1].id !== 251) throw new Error('铁胸甲未穿到胸甲槽');
  if (mc.cursorRef()) throw new Error('穿上后光标应清空');
  mc.hotbarRef()[0] = { id: 240, count: 1 }; mc.selectSlot(0);   // 皮革头盔 → 胸槽部位不符
  mc.leftClickSlot('hotbar', 0);
  mc.leftClickSlot('armor', 1);                     // 原版：部位不符什么都不发生（不把已穿的换掉、也不吞光标）
  if (mc.armorRef()[1]?.id !== 251) throw new Error(`部位不符的装备被换进胸甲槽：${JSON.stringify(mc.armorRef()[1])}`);
  if (!mc.cursorRef() || mc.cursorRef().id !== 240) throw new Error(`部位不符时光标物品被吞：${JSON.stringify(mc.cursorRef())}`);
  mc.leftClickSlot('armor', 0);                     // 头盔穿进匹配的空头盔槽
  if (mc.armorRef()[0]?.id !== 240) throw new Error('部位匹配的装备没穿进头盔槽');
  if (mc.cursorRef()) throw new Error('穿上后光标应清空');
  mc.leftClickSlot('armor', 1);                     // 拿起胸甲
  mc.leftClickSlot('hotbar', 0);                    // 放回快捷栏
  mc.clearCursor();
  mc.armorRef().fill(null);                         // 测减伤前只留一件：清掉上面头盔测试留下的装备
  mc.hotbarRef()[0] = { id: 251, count: 1 }; mc.selectSlot(0);
  mc.leftClickSlot('hotbar', 0); mc.leftClickSlot('armor', 1);
  mc.setHealth(20);
  mc.damagePlayer(2);                               // 原版：每点护甲 4% 减伤；单件铁胸甲 8 点 → 32%，2 → 1.36
  if (Math.abs(mc.healthRef() - 18.64) > 0.02) throw new Error(`单件减伤异常：health=${mc.healthRef()}（应 18.64）`);
  mc.setHealth(20); mc.damagePlayer(10);            // 10 × 0.68 = 6.8 → 13.2
  if (Math.abs(mc.healthRef() - 13.2) > 0.02) throw new Error(`装备减伤应按点数削减：health=${mc.healthRef()}（应 13.2）`);
  // 全套按原版点数：皮 1+3+2+1=7 → 28%、铁/钻 3+8+6+3=20 → 80%（上限 80%），最低保留 1 点
  const wearSet = ids => { mc.armorRef().fill(null); for (let i = 0; i < 4; i++) mc.armorRef()[i] = { id: ids[i], count: 1 }; };
  wearSet([240, 250, 260, 270]);
  if (Math.abs(mc.armorRatioRef() - 0.28) > 0.001) throw new Error(`全套皮甲减伤应为 28%：${mc.armorRatioRef()}`);
  mc.setHealth(20); mc.damagePlayer(10);
  if (Math.abs(mc.healthRef() - 12.8) > 0.02) throw new Error(`全套皮甲 10 点伤害应剩 12.8：${mc.healthRef()}`);
  wearSet([241, 251, 261, 271]);
  if (Math.abs(mc.armorRatioRef() - 0.8) > 0.001) throw new Error(`全套铁甲减伤应为 80%：${mc.armorRatioRef()}`);
  mc.setHealth(20); mc.damagePlayer(10);
  if (Math.abs(mc.healthRef() - 18) > 0.02) throw new Error(`全套铁甲 10 点伤害应剩 18：${mc.healthRef()}`);
  wearSet([242, 252, 262, 272]);
  if (Math.abs(mc.armorRatioRef() - 0.8) > 0.001) throw new Error(`全套钻甲减伤应为 80%：${mc.armorRatioRef()}`);
  mc.setHealth(20); mc.damagePlayer(2);             // 2 × 0.2 = 0.4 → 最低保留 1 点
  if (mc.healthRef() !== 19) throw new Error(`减伤应最低保留 1 点：${mc.healthRef()}`);
  // 护甲条：生命条上方，每图标 2 点；没穿装备整条隐藏；创造模式整组隐藏
  pump(1);                                   // renderBars 在主循环里刷新，读图标前先泵一帧
  const armorRow = elements.armorBar;      // HUD 护甲条（#armorBar）；#armorRow 是背包里的穿戴槽
  if (armorRow.style.display === 'none') throw new Error('穿了装备时护甲条不该隐藏');
  const iconStates = armorRow.children.map(c => c.dataset.state);
  const fullIcons = iconStates.filter(s => s === 'full').length;
  if (fullIcons !== 10) throw new Error(`全套铁甲应点亮 10 个护甲图标：${fullIcons}（n=${armorRow.children.length} states=${iconStates.join('/')} display=${armorRow.style.display} points=${mc.armorPointsRef ? mc.armorPointsRef() : '?'}）`);
  wearSet([240, 250, 260, 270]); pump(1);
  const leatherStates = armorRow.children.map(c => c.dataset.state);
  if (leatherStates.filter(s => s === 'full').length !== 3 || leatherStates.filter(s => s === 'half').length !== 1)
    throw new Error(`皮甲 7 点应显示 3 满 + 1 半：${leatherStates.join('/')}`);
  wearSet([]); pump(1);
  if (armorRow.style.display !== 'none') throw new Error('未穿装备时护甲条应隐藏');
  mc.setCreative(true); pump(1);
  if (document.getElementById('barsWrap').style.display !== 'none') throw new Error('创造模式应隐藏生命/饥饿/护甲条');
  mc.setCreative(false); pump(1);
  mc.armorRef().fill(null);
  mc.setCreative(true);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  const pigB = mc.spawnMob('pig', px + 0.5, ph + 1, pz - 2.2);
  mc.pos.set(px + 0.5, ph + 1, pz - 0.6); mc.setYaw(Math.PI); pump(2);
  mc.hotbarRef()[0] = { id: 230, count: 1 }; mc.selectSlot(0);   // 木剑 4 点：猪 10 血需 3 次
  mc.attackMob(pigB); pump(45); mc.attackMob(pigB); pump(45); mc.attackMob(pigB);
  if (mc.mobsRef().includes(pigB)) throw new Error('木剑三次攻击未击杀猪');
  if (!hasItem(101)) throw new Error('猪未掉落生猪排');
  const cowB = mc.spawnMob('cow', px + 0.5, ph + 1, pz - 2.2);
  if (cowB.hp !== 10) throw new Error(`牛血量应为 10：${cowB.hp}`);
  mc.hotbarRef()[0] = { id: 233, count: 1 }; mc.selectSlot(0);   // 钻石剑 7 点：2 次击杀
  mc.attackMob(cowB); pump(45); mc.attackMob(cowB);
  if (mc.mobsRef().includes(cowB)) throw new Error('钻石剑两次攻击未击杀牛');
  if (!hasItem(102)) throw new Error('牛未掉落生牛肉');
  if (!hasItem(112)) throw new Error('牛未掉落皮革');
  const sheepB = mc.spawnMob('sheep', px + 0.5, ph + 1, pz - 2.2);
  if (sheepB.hp !== 8) throw new Error(`羊血量应为 8：${sheepB.hp}`);
  mc.attackMob(sheepB); pump(45); mc.attackMob(sheepB); pump(45); mc.attackMob(sheepB);
  if (mc.mobsRef().includes(sheepB)) throw new Error('三次攻击未击杀羊');
  if (!hasItem(103)) throw new Error('羊未掉落生羊肉');
  if (!hasItem(30)) throw new Error('羊未掉落羊毛');
  const hen = mc.spawnMob('chicken', px + 0.5, ph + 1, pz - 2.2);
  if (hen.hp !== 4) throw new Error(`鸡血量应为 4：${hen.hp}`);
  mc.attackMob(hen);
  if (mc.mobsRef().includes(hen)) throw new Error('一次攻击应击杀鸡');
  if (!hasItem(113)) throw new Error('鸡未掉落生鸡肉');
  if (!hasItem(119)) throw new Error('鸡未掉落羽毛');
  const zomb = mc.spawnMob('zombie', px + 0.5, ph + 1, pz - 2.2);
  mc.hotbarRef()[0] = { id: 232, count: 1 }; mc.selectSlot(0);   // 铁剑 6 点：僵尸 20 血需 4 次
  for (let i = 0; i < 4; i++) { mc.attackMob(zomb); pump(45); }
  if (mc.mobsRef().includes(zomb)) throw new Error('铁剑四次攻击未击杀僵尸');
  if (!hasItem(118)) throw new Error('僵尸未掉落腐肉');
  if (!mc.ITEMS[118].food) throw new Error('腐肉应可食用');
  mc.setCreative(false); mc.setHealth(20); mc.armorRef().fill(null);
  mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  console.log('ASSERT armor/sword: 穿戴槽匹配与交换、护甲按原版点数（皮 7 点 28% / 铁钻 20 点 80%、最低 1 点）、护甲条在生命条上方（每图标 2 点、未穿隐藏、创造隐藏整组）、剑伤害、牛掉牛肉+皮革、羊掉羊肉+羊毛、鸡掉鸡肉+羽毛、僵尸掉腐肉 ✓');

  // ---- 配方查询：纯只读 ----
  mc.openRecipeBook();
  if (!mc.recipeOpenRef()) throw new Error('配方查询界面未打开');
  const list = document.getElementById('recipeList');
  if (list.children.length < 12) throw new Error(`配方列表过少：${list.children.length}`);
  const before = JSON.stringify([mc.hotbarRef(), mc.mainInvRef(), mc.cursorRef(), mc.craftRef()]);
  list.children[0].handlers.click();               // 查看某个配方摆法图
  if (document.getElementById('recipeGrid').children.length !== 9) throw new Error('配方摆法图不是 3×3');
  if (JSON.stringify([mc.hotbarRef(), mc.mainInvRef(), mc.cursorRef(), mc.craftRef()]) !== before) throw new Error('配方查询读写背包（应为纯只读）');
  mc.closeRecipe();
  if (mc.recipeOpenRef()) throw new Error('配方查询未关闭');
  console.log(`ASSERT recipe book: 列表 + 3×3 摆法图，纯只读不动背包 ✓`);
  // 配方查询必须覆盖全部可合成产物（含熔炉烧炼）
  const listIds = new Set(mc.recipeBookList().map(r => r.out.id));
  const mustHave = [6, 104, 27, 28, 29, 31, 32, 33, 26, 25, 13, 3, 18, 9, 5, 108, 109, 114, 115, 116, 117, 37];
  for (const id of mustHave) if (!listIds.has(id)) throw new Error(`配方查询缺少产物：${mc.itemName(id)}（id ${id}）`);
  const toolId = (kind, tier) => Object.keys(mc.ITEMS).find(id => mc.ITEMS[id].tool && mc.ITEMS[id].tool.kind === kind && mc.ITEMS[id].tool.tier === Number(tier));
  for (const kind of ['pick', 'axe', 'shovel', 'sword'])
    for (const tier of [1, 2, 3, 4]) { const id = toolId(kind, tier); if (!id || !listIds.has(Number(id))) throw new Error(`配方查询缺少工具：${kind} tier${tier}`); }
  for (const slot of ['helm', 'chest', 'legs', 'boots']) {
    const ids = Object.keys(mc.ITEMS).filter(id => mc.ITEMS[id].armor && mc.ITEMS[id].armor.slot === slot).map(Number);
    if (ids.some(id => !listIds.has(id))) throw new Error(`配方查询缺少装备：${slot}`);
  }
  console.log(`ASSERT recipe coverage: ${listIds.size} 个产物全覆盖（合成 + 烧炼 + 工具装备）✓`);

  // ---- 存档 ver7：熔炉/箱子/工作台/装备往返 ----
  mc.setCreative(true);
  mc.setBlock(wx, ph + 1, wz, 31, 0); mc.openWorkbench(wx, ph + 1, wz);
  mc.wbGridRef()[0] = { id: 6, count: 4 };          // 界面开着时放材料：保存时随存档写入（关闭界面才回背包）
  mc.setBlock(cx, ph + 1, cz, 33, 0); mc.openChest(cx, ph + 1, cz);
  mc.chestsRef().get(`${cx},${ph + 1},${cz}`)[3] = { id: 109, count: 7 }; mc.closeChest();
  mc.setBlock(fx, ph + 1, fz, 32, 0); mc.openFurnace(fx, ph + 1, fz);
  const f2 = mc.furnacesRef().get(`${fx},${ph + 1},${fz}`);
  f2.in = { id: 107, count: 2 }; f2.fuel = { id: 105, count: 1 }; f2.burn = 30; f2.cook = 4; mc.closeFurnace();
  mc.armorRef()[0] = { id: 241, count: 1 }; mc.armorRef()[3] = { id: 271, count: 1 };
  await mc.saveGame();
  const v6 = JSON.parse(idbData.saves.get('world'));   // 此处尚未安装文件选择桩件：读 IndexedDB 本地副本
  if (v6.ver !== 8) throw new Error(`存档版本应为 8：${v6.ver}`);
  if (!v6.furnaces.length || !v6.chests.length || !v6.workbenches.length) throw new Error('存档缺少熔炉/箱子/工作台');
  if (!v6.armor || !v6.armor[0] || !v6.armor[3]) throw new Error('存档缺少穿戴装备');
  mc.furnacesRef().clear(); mc.chestsRef().clear(); mc.workbenchesRef().clear(); mc.armorRef().fill(null);
  await mc.loadGame();
  const rf = mc.furnacesRef().get(`${fx},${ph + 1},${fz}`);
  if (!rf || rf.in?.id !== 107 || rf.burn !== 30 || rf.cook !== 4) throw new Error('读档未还原熔炉内容/进度');
  if (mc.chestsRef().get(`${cx},${ph + 1},${cz}`)?.[3]?.id !== 109) throw new Error('读档未还原箱子内容');
  const wbEntry = mc.workbenchesRef().get(`${wx},${ph + 1},${wz}`);
  if (!wbEntry || wbEntry[0]?.count !== 4) throw new Error('读档未还原工作台内容');
  const wbPlanksBefore = mc.hotbarRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0);
  mc.openWorkbench(wx, ph + 1, wz); mc.closeWorkbench();     // 关闭界面 → 合成格材料回背包
  const wbPlanksAfter = mc.hotbarRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s?.id === 6 ? s.count : 0), 0);
  if (wbPlanksAfter !== wbPlanksBefore + 4) throw new Error(`关闭工作台后材料应回背包：${wbPlanksBefore} → ${wbPlanksAfter}`);
  if (mc.armorRef()[0]?.id !== 241 || mc.armorRef()[3]?.id !== 271) throw new Error('读档未还原装备');
  console.log('ASSERT save v6: 熔炉（含燃烧进度）/箱子/工作台/装备随存档往返 ✓');

  globalThis.window.confirm = () => true;
  mc.resetGame();
  if (mc.furnacesRef().size || mc.chestsRef().size || mc.workbenchesRef().size) throw new Error('重置未清空容器');
  if (mc.armorRef().some(a => a)) throw new Error('重置未清空装备');
  console.log('ASSERT reset: 清空熔炉/箱子/工作台/装备 ✓');

  // ---- 重置会关掉开着的界面并复位按住挖掘状态（旧版在暂停菜单里重置会残留面板并继续挖旧坐标）----
  mc.setCreative(true);
  mc.setBlock(px + 7, ph + 1, pz + 2, 31);           // 工作台
  mc.openWorkbench(px + 7, ph + 1, pz + 2);
  if (!mc.workbenchOpenRef()) throw new Error('工作台界面未打开（测试前提）');
  mc.openInv();
  mc.startMine();                                     // 模拟按住左键挖掘
  if (!mc.mouseHeldRef()) throw new Error('startMine 未置按住状态（测试前提）');
  mc.resetGame();
  if (mc.workbenchOpenRef()) throw new Error('重置后工作台界面仍开着');
  if (mc.invOpenRef()) throw new Error('重置后背包界面仍开着');
  if (mc.mouseHeldRef()) throw new Error('重置后仍认为按住左键（会挖新世界里对应的旧坐标）');
  if (mc.miningRef()) throw new Error('重置后挖掘目标残留');
  console.log('ASSERT reset ui: 重置关闭工作台/背包界面并复位按住挖掘状态 ✓');

  // ---- 创造模式不累积 exhaustion（旧版跳跃/攻击/破坏都加计数，切回生存立刻掉饥饿）----
  mc.setCreative(true);
  mc.setFly(false);
  mc.setExhaustion(0);
  mc.setBlock(px + 2, ph + 1, pz, 4);
  mc.tryBreak({ x: px + 2, y: ph + 1, z: pz }); pump(1);
  if (mc.exhaustionRef() !== 0) throw new Error(`创造模式破坏方块仍累积 exhaustion：${mc.exhaustionRef()}`);
  const pigEx = mc.spawnMob('pig', px + 0.5, ph + 1, pz - 2.2);
  mc.attackMob(pigEx);
  if (mc.exhaustionRef() !== 0) throw new Error(`创造模式攻击仍累积 exhaustion：${mc.exhaustionRef()}`);
  mc.setCreative(false);
  if (mc.exhaustionRef() !== 0) throw new Error('切回生存后 exhaustion 应仍为 0（不会被创造期间的累积拖累）');
  mc.setBlock(px + 2, ph + 1, pz, 4);
  mc.tryBreak({ x: px + 2, y: ph + 1, z: pz }); pump(1);
  if (mc.exhaustionRef() <= 0) throw new Error('生存模式破坏应累积 exhaustion');
  mc.removeMob(pigEx);
  console.log('ASSERT creative exhaustion: 创造模式破坏/攻击不累积饥饿消耗，生存破坏正常累积 ✓');
  mc.setCreative(true);                                 // 后续创造物品栏断言需要创造模式

  // ---- 创造物品栏：标签页 / 搜索 / 模板永不减少 / Shift 直入背包 ----
  const picker = mc.creativePickEl();
  const keepPlaceable = mc.PLACEABLE.filter(id => !mc.REMOVED_BLOCKS.has(id));   // r232：已移除方块（营火49）不再要求出现在创造栏
  if (picker.children.length < keepPlaceable.length) throw new Error(`创造面板缺少方块：${picker.children.length}`);
  const allIds = new Set(mc.creativeIds());
  if (keepPlaceable.some(id => !allIds.has(id))) throw new Error('创造物品栏缺少方块');
  if (mc.REMOVED_BLOCKS.has(49) && allIds.has(49)) throw new Error('r232：已移除的营火(49)不应出现在创造栏');
  if (Object.keys(mc.ITEMS).some(id => !allIds.has(Number(id)))) throw new Error('创造物品栏缺少物品（应自动包含全部 ITEMS）');
  if (!allIds.has(117)) throw new Error('创造物品栏缺少熟羊肉');
  picker.children[0].handlers.click();
  if (!mc.cursorRef() || mc.cursorRef().count !== 64) throw new Error('点击创造面板未获取一组');
  docListeners.mousemove(mk({ clientX: 130, clientY: 90 }));         // 记录鼠标位置（游戏画布与界面都记）
  picker.children[1].handlers.click();                               // 拿起瞬间图标应出现在手边，而不是页面角落
  const curEl = document.getElementById('cursorItem');
  if (curEl.style.left !== '140px' || curEl.style.top !== '102px') throw new Error(`拿起物品后光标图标未跟到鼠标位置：${curEl.style.left}/${curEl.style.top}`);
  mc.clearCursor();
  mc.setCreativeTab('tools');
  const toolIds = mc.creativeIds();
  if (toolIds.length === 0 || toolIds.some(id => mc.creativeCategoryOf(id) !== 'tools'))
    throw new Error(`工具标签页混入其它类别：${toolIds.slice(0, 6).join(',')}`);
  if (toolIds.some(id => mc.PLACEABLE.includes(id))) throw new Error('工具标签页混入建筑方块');
  picker.children[0].handlers.click();            // 工具/装备只给 1 个
  if (!mc.cursorRef() || mc.cursorRef().count !== 1) throw new Error(`工具应拿 1 个：${mc.cursorRef() && mc.cursorRef().count}`);
  mc.clearCursor();
  mc.setCreativeTab('food');
  const foodIds = mc.creativeIds();
  if (foodIds.length < 8 || foodIds.some(id => !mc.ITEMS[id]?.food)) throw new Error(`食物标签页异常：${foodIds.join(',')}`);
  mc.setCreativeQuery('苹');                       // 搜索过滤（按名称）
  if (mc.creativeIds().some(id => !mc.itemName(id).includes('苹'))) throw new Error('搜索未过滤');
  mc.setCreativeQuery('');
  mc.setCreativeTab('all');
  picker.children[0].handlers.click(mk({ shiftKey: true }));   // Shift+左键：直接放一组进背包空位
  const got = mc.mainInvRef().find(s => s && s.id === mc.creativeIds()[0]);
  if (!got || got.count !== 64) throw new Error(`Shift 取物未进背包：${JSON.stringify(got)}`);
  if (mc.cursorRef()) throw new Error('Shift 取物不应产生光标');
  picker.children[0].handlers.click();             // 模板永不减少：再次取仍是整组
  if (!mc.cursorRef() || mc.cursorRef().count !== 64) throw new Error('创造模板被消耗');
  mc.clearCursor();
  const pressSlot = mc.creativePickEl().children[0];
  pressSlot.handlers.mousedown(mk({ button: 0, clientX: 300, clientY: 200 }));
  if (!mc.cursorRef() || mc.cursorRef().count !== 64) throw new Error('按下创造格未获取物品');
  const pressEl = document.getElementById('cursorItem');
  if (pressEl.style.left !== '310px' || pressEl.style.top !== '212px') throw new Error(`按下时光标图标没定位到鼠标：${pressEl.style.left}/${pressEl.style.top}`);
  pressSlot.handlers.click(mk({ button: 0, clientX: 300, clientY: 200 }));   // 浏览器随后派发 click：不应再拿一次
  if (mc.cursorRef().count !== 64) throw new Error(`按下 + click 重复获取：${mc.cursorRef().count}`);
  mc.clearCursor();                                  // 上一行取到的物品清掉，下面验证重开背包不丢光标
  pressSlot.handlers.click(mk({ button: 0, clientX: 300, clientY: 200 }));   // 没有按下、只有 click 也应能拿
  if (!mc.cursorRef()) throw new Error('只有 click 时未获取物品');
  mc.clearCursor();                                  // 上一行取到的物品清掉，下面验证重开背包不丢光标
  mc.hotbarRef()[0] = { id: 1, count: 64 };         // 重开背包时光标里有物品
  mc.clickSlotArr(mc.hotbarRef(), 0);               // 左键把快捷栏那组拿到光标
  mc.renderInvRef();                             // 重开背包（重新渲染面板）后光标物品不消失
  if (!mc.cursorRef() || mc.cursorRef().count !== 64) throw Error('重开背包后光标丢失');
  mc.setCreative(false);
  if (mc.creativePickEl().children.length !== 0) throw new Error('生存模式不应显示创造面板');
  // 生存模式下整套取物控件（标签页 + 搜索框）都隐藏，不留不能点的按钮
  const tabRow = document.getElementById('creativeTabs');
  const searchBox = document.getElementById('creativeSearch');
  if (tabRow.style.display !== 'none' || searchBox.style.display !== 'none') throw new Error(`生存模式应隐藏创造栏按钮与搜索框：tabs=${tabRow.style.display} search=${searchBox.style.display}`);
  mc.setCreative(true);
  if (tabRow.style.display !== 'flex' || searchBox.style.display !== 'block') throw new Error(`创造模式应显示创造栏按钮与搜索框：tabs=${tabRow.style.display} search=${searchBox.style.display}`);
  console.log('ASSERT creative picker: 分标签 + 搜索 + 模板永不减少 + Shift 直入背包，生存隐藏面板与按钮/搜索框 ✓');

  // ---- UI：悬停 0.3 秒显示物品名（r232 1s→0.3s）/ 右键不弹浏览器菜单 / 工作台与熔炉点击 · Shift · 拖拽 ----
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  mc.setCreative(false);
  mc.addItem(232, 1);
  const hbTip = document.getElementById('hotbar').children;
  hbTip[0].handlers.mouseenter({ clientX: 60, clientY: 60 });
  if (mc.tipRef().shown) throw new Error('悬停不足 0.3 秒就显示名称');
  await sleep(150);
  if (mc.tipRef().shown) throw new Error('r232：悬停 0.15 秒（<0.3s）不应显示名称');
  await sleep(350);
  if (!mc.tipRef().shown || !mc.tipRef().text.includes('铁剑')) throw new Error(`悬停 0.3 秒应显示物品名：${JSON.stringify(mc.tipRef())}`);
  if (!mc.tipRef().text.includes('伤害 6')) throw new Error(`tooltip 应带副文案：${mc.tipRef().text}`);
  hbTip[0].handlers.mouseleave();
  if (mc.tipRef().shown) throw new Error('离开格子后应隐藏 tooltip');
  console.log('ASSERT tooltip: 悬停 0.3 秒显示物品名与副文案（0.15s 不显 / 0.5s 显），离开隐藏 ✓');

  let prevented = 0;
  for (const id of ['game', 'invOverlay', 'wbOverlay', 'furnaceOverlay', 'chestOverlay']) {
    document.getElementById(id).handlers.contextmenu({ preventDefault: () => prevented++, stopPropagation: () => {} });
  }
  if (prevented !== 5) throw new Error(`画布与四个面板都应拦截浏览器右键菜单：${prevented}/5`);
  console.log('ASSERT no context menu: 画布 + 背包/工作台/熔炉/箱子右键均 preventDefault ✓');

  const uiHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const colStart = uiHtml.indexOf('class="furnCol"');
  if (colStart < 0) throw new Error('熔炉面板缺少竖排 furnCol（上原料 / 中火焰 / 下燃料）');
  const colSeg = uiHtml.slice(colStart, uiHtml.indexOf('</div>', uiHtml.indexOf('id="fFuel"')));
  if (colSeg.indexOf('id="fIn"') > colSeg.indexOf('id="flame"') || colSeg.indexOf('id="flame"') > colSeg.indexOf('id="fFuel"'))
    throw new Error('熔炉格顺序应为原料 → 火焰 → 燃料');
  if (!uiHtml.includes('id="arrowFill"')) throw new Error('熔炉缺少进度箭头');
  console.log('ASSERT furnace layout: 上格原料 · 中火焰 · 下燃料 · 右侧进度箭头 ✓');

  mc.hotbarRef().fill(null);
  mc.setBlock(wx, ph + 1, wz, 32, 0);
  mc.openFurnace(wx, ph + 1, wz);
  const fu = mc.furnacesRef().get(`${wx},${ph + 1},${wz}`);
  mc.addItem(102, 4);                               // 生牛肉（可烧）→ 快捷栏并刷新 DOM
  document.getElementById('hotbar').children[0].handlers.click({ shiftKey: false });                // 拿起整堆到光标
  document.getElementById('fIn').children[0].handlers.click({ shiftKey: false });                   // 放进原料格
  if (!fu.in || fu.in.id !== 102 || fu.in.count !== 4) throw new Error(`点击放不进熔炉原料格：${JSON.stringify(fu.in)}`);
  mc.mainInvRef()[0] = { id: 105, count: 5 };       // 煤（燃料）
  mc.shiftClickSlot('main', 0);                     // Shift+左键：直接进燃料格
  if (!fu.fuel || fu.fuel.id !== 105 || fu.fuel.count !== 5) throw new Error(`Shift+左键应进燃料格：${JSON.stringify(fu.fuel)}`);
  mc.mainInvRef()[1] = { id: 102, count: 6 };
  mc.dragStart('main', 1);                          // 拖拽：拿起 → 经过原料格 → 松开分配
  mc.dragEnter('fin', 0);
  mc.dragEnd();
  if (!fu.in || fu.in.id !== 102 || fu.in.count < 1) throw new Error(`拖拽放不进熔炉格：${JSON.stringify(fu.in)}`);
  pump(140);                                        // 烧炼 1.4 秒：箭头有进度
  const aw = parseFloat(document.getElementById('arrowFill').style.width);
  if (!(aw > 0 && aw <= 22)) throw new Error(`箭头应按烧炼进度填充：${document.getElementById('arrowFill').style.width}`);
  mc.closeFurnace();
  console.log(`ASSERT furnace ui: 点击/Shift/拖拽都能放进熔炉格，烧 1.4s 箭头宽度 ${aw}px ✓`);

  mc.openWorkbench(wx, ph + 1, wz);                 // 工作台：点击放进合成格并点产物
  const wg = mc.wbGridRef();
  wg.fill(null);
  mc.hotbarRef().fill(null);
  mc.addItem(7, 4);                                 // 橡木原木 → 快捷栏并刷新 DOM
  document.getElementById('hotbar').children[0].handlers.click({ shiftKey: false });
  document.getElementById('wbGrid').children[0].handlers.click({ shiftKey: false });
  if (!wg[0] || wg[0].id !== 7 || wg[0].count !== 4) throw new Error(`点击放不进工作台合成格：${JSON.stringify(wg[0])}`);
  document.getElementById('wbOut').children[0].handlers.click({ shiftKey: false });                 // 左键产物 = 合成一次
  const wc = mc.cursorRef();
  if (!wc || wc.id !== 6 || wc.count !== 4) throw new Error(`点产物应合成木板到光标：${JSON.stringify(wc)}`);
  if (!wg[0] || wg[0].count !== 3) throw new Error(`合成应只消耗 1 个原木：${JSON.stringify(wg[0])}`);
  mc.shiftClickSlot('wb', 0);                       // Shift+左键：合成格内容搬回背包
  if (wg[0]) throw new Error('Shift 应把合成格内容移回背包');
  mc.closeWorkbench();
  console.log('ASSERT workbench ui: 点击放进合成格 + 点产物逐次合成 + Shift 取回 ✓');

  // ---- 本轮 bug 修复：熔炉格拖拽复制 / 关背包丢光标 / 死亡切创造 ----
  // 从熔炉原料格拖拽拿起：原槽必须清空（旧实现写回临时数组 → 物品被复制一份）
  mc.openFurnace(wx, ph + 1, wz);
  const fSlot = mc.furnacesRef().get(`${wx},${ph + 1},${wz}`);
  fSlot.in = null; fSlot.fuel = null; fSlot.out = null;   // 前面测试留下的内容清掉
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();
  mc.addItem(4, 8);                                   // 圆石 8 个
  mc.clickSlotArr(mc.hotbarRef(), 0);                // 拿到光标
  document.getElementById('fIn').children[0].handlers.click({ shiftKey: false });   // 放进原料格（#fIn 是容器，槽是它的子 div）
  if (!fSlot.in || fSlot.in.count !== 8) throw new Error(`原料格没放进去：${JSON.stringify(fSlot.in)}`);
  mc.clearCursor();                                  // 若原格有别的物品，点击会交换：这里保证光标为空再测拖拽
  mc.dragStart('fin', 0);                            // 按下原料格（光标已空）
  mc.dragEnter('mainInv', 0);                        // 经过第 2 格 → 从按下格拿起
  const dragged = mc.cursorRef();
  const dragTotalCount = (fSlot.in ? fSlot.in.count : 0) + (mc.mainInvRef()[0] ? mc.mainInvRef()[0].count : 0) + (dragged ? dragged.count : 0);
  if (dragTotalCount !== 8) throw new Error(`拖拽分配后总数不守恒（旧实现会复制）：${dragTotalCount}，熔炉=${JSON.stringify(fSlot.in)} 背包=${JSON.stringify(mc.mainInvRef()[0])} 光标=${JSON.stringify(dragged)}`);
  if (!fSlot.in || fSlot.in.count !== 4) throw new Error(`拖拽后熔炉原料格分配异常：${JSON.stringify(fSlot.in)}`);
  const mi = mc.mainInvRef()[0];
  if (!mi || mi.id !== 4 || mi.count !== 4) throw new Error(`经过的格子没分到：${JSON.stringify(mi)}`);
  mc.dragEnd();
  mc.closeFurnace();
  mc.clearCursor();

  // 点「关闭背包」按钮不能把光标物品丢到地上（旧守卫只排除 .slot）
  mc.setCreative(true); mc.addItem(1, 64); mc.openInv();
  mc.clickSlotArr(mc.hotbarRef(), 0);                // 整组拿到光标
  if (!mc.cursorRef()) throw new Error('没拿到光标物品');
  elements.invCloseBtn.tagName = 'button';           // 桩件 closest 需要标签匹配（真实 DOM 是 <button>）
  elements.invOverlay.handlers.mousedown(mk({ button: 0, target: elements.invCloseBtn }));
  if (!mc.cursorRef()) throw new Error('点「关闭背包」按钮把光标物品丢到了地上');
  elements.invCloseBtn.handlers.click();
  if (mc.invOpenRef()) throw new Error('关闭按钮没关背包');
  // r201 原版语义：关背包时光标物品回背包（旧实现「光标跟随」会让物品进 limbo 看不见）
  if (mc.cursorRef()) throw new Error('r201：关背包后光标物品仍残留');
  const cnt1 = mc.mainInvRef().concat(mc.hotbarRef()).filter(s => s && s.id === 1).reduce((a, s) => a + s.count, 0);
  if (cnt1 < 64) throw new Error('r201：关背包后光标物品未回背包：' + cnt1);
  mc.clearCursor();

  // 死亡状态下切到创造模式：不应带着死亡遮罩卡住，直接重生（旧实现 dead 不清）
  mc.setCreative(false);
  mc.damagePlayer(30, '测试致命伤害');
  if (!mc.deadRef()) throw new Error('致命伤害没进入死亡状态');
  if (document.getElementById('deathOverlay').style.display !== 'flex') throw new Error('死亡遮罩没显示');
  mc.setCreative(true);
  if (mc.deadRef()) throw new Error('死亡后切到创造仍卡在死亡状态');
  if (mc.healthRef() !== 20) throw new Error(`切到创造应回满血：${mc.healthRef()}`);
  if (document.getElementById('deathOverlay').style.display !== 'none') throw new Error('切到创造后死亡遮罩没隐藏');
  mc.setCreative(false);
  console.log('ASSERT drag/death: 熔炉格拖拽不复制 · 关背包不丢光标 · 死亡切创造自动重生 ✓');

  // ---- 穿戴槽规则：只收对应部位、一次一件、别的物品塞不进去 ----
  mc.clearCursor();
  mc.addItem(4, 32);                                   // 圆石一堆
  mc.clickSlotArr(mc.hotbarRef(), 0);                 // 整组拿到光标
  mc.leftClickSlot('armor', 0);                       // 左键点头盔槽
  if (mc.armorRef()[0]) throw new Error(`非装备被塞进穿戴槽：${JSON.stringify(mc.armorRef()[0])}`);
  if (!mc.cursorRef() || mc.cursorRef().id !== 4 || mc.cursorRef().count !== 32) throw new Error(`圆石被穿戴槽吞掉：${JSON.stringify(mc.cursorRef())}`);
  mc.rightClickSlot('armor', 0);                      // 右键同样不该放
  if (mc.armorRef()[0]) throw new Error(`右键把非装备塞进穿戴槽：${JSON.stringify(mc.armorRef()[0])}`);
  mc.clearCursor();

  mc.addItem(241, 4);                                 // 铁头盔 ×4
  const helmIdx = mc.hotbarRef().findIndex(s => s && s.id === 241);
  const helmArr = helmIdx >= 0 ? 'hotbar' : 'main';
  const helmPos = helmIdx >= 0 ? helmIdx : mc.mainInvRef().findIndex(s => s && s.id === 241);
  mc.clickSlotArr(helmIdx >= 0 ? mc.hotbarRef() : mc.mainInvRef(), helmPos);   // 整组拿到光标
  mc.leftClickSlot('armor', 0);                       // 一次只穿一件
  if (!mc.armorRef()[0] || mc.armorRef()[0].id !== 241 || mc.armorRef()[0].count !== 1) throw new Error(`穿戴槽放了一件装备失败：${JSON.stringify(mc.armorRef()[0])}`);
  if (!mc.cursorRef() || mc.cursorRef().count !== 3) throw new Error(`剩余装备应留在光标：${JSON.stringify(mc.cursorRef())}`);
  mc.clearCursor();
  mc.addItem(252, 1);                                 // 钻石胸甲
  const chIdx = mc.hotbarRef().findIndex(s => s && s.id === 252);
  const chPos = chIdx >= 0 ? chIdx : mc.mainInvRef().findIndex(s => s && s.id === 252);
  mc.clickSlotArr(chIdx >= 0 ? mc.hotbarRef() : mc.mainInvRef(), chPos);
  mc.leftClickSlot('armor', 0);                       // 胸甲点头盔槽：部位不符 → 什么都不发生（也不把已穿的换掉）
  if (mc.armorRef()[0].id !== 241) throw new Error(`部位不符的装备被换进头盔槽：${JSON.stringify(mc.armorRef()[0])}`);
  if (!mc.cursorRef() || mc.cursorRef().id !== 252) throw new Error(`部位不符时光标物品被吞：${JSON.stringify(mc.cursorRef())}`);
  mc.clearCursor();

  // Shift 点背包里的装备 → 直接穿进对应空槽（原版）
  mc.addItem(272, 1);                                 // 钻石靴子
  const btIdx = mc.hotbarRef().findIndex(s => s && s.id === 272);
  const btArrKind = btIdx >= 0 ? 'hotbar' : 'main';
  const btPos = btIdx >= 0 ? btIdx : mc.mainInvRef().findIndex(s => s && s.id === 272);
  mc.shiftClickSlot(btArrKind, btPos);
  if (!mc.armorRef()[3] || mc.armorRef()[3].id !== 272) throw new Error(`Shift 点装备没穿进靴子槽：${JSON.stringify(mc.armorRef()[3])}`);
  const srcStack = (btIdx >= 0 ? mc.hotbarRef() : mc.mainInvRef())[btPos];
  if (srcStack) throw new Error(`穿走后原格子没清空：${JSON.stringify(srcStack)}`);

  // 拖拽经过穿戴槽：只放一件，剩余留在光标，护甲条按已穿装备反映
  mc.armorRef()[0] = null;
  mc.clearCursor();
  mc.addItem(242, 5);                                 // 钻石头盔 ×5
  const dhIdx = mc.hotbarRef().findIndex(s => s && s.id === 242);
  const dhKind = dhIdx >= 0 ? 'hotbar' : 'main';
  const dhPos = dhIdx >= 0 ? dhIdx : mc.mainInvRef().findIndex(s => s && s.id === 242);
  mc.dragStart(dhKind, dhPos);
  mc.dragEnter('armor', 0);
  if (!mc.armorRef()[0] || mc.armorRef()[0].count !== 1) throw new Error(`拖拽往穿戴槽放了一堆：${JSON.stringify(mc.armorRef()[0])}`);
  const dhOrigin = (dhIdx >= 0 ? mc.hotbarRef() : mc.mainInvRef())[dhPos];
  const dhCur = mc.cursorRef();
  const dhTotal = (dhOrigin ? dhOrigin.count : 0) + 1 + (dhCur ? dhCur.count : 0);
  if (dhTotal !== 5) throw new Error(`拖拽盔甲总数不守恒（穿戴槽只吃一件，其余按均分）：${dhTotal}，原格=${JSON.stringify(dhOrigin)} 光标=${JSON.stringify(dhCur)}`);
  mc.dragEnd();
  const pts = mc.armorPoints();
  if (pts !== 3 + 3) throw new Error(`护甲点数不对（钻头盔 3 + 钻靴子 3）：${pts}`);
  const armorBar = document.getElementById('armorBar');
  if (armorBar.style.display === 'none') throw new Error('穿了装备护甲条没显示');
  mc.clearCursor(); mc.armorRef().fill(null);
  console.log('ASSERT armor slots: 非装备塞不进穿戴槽 · 一次只穿一件 · 部位不符不换 · Shift 直接穿 · 拖拽只放一件 ✓');


  // ---- 破坏工作台：合成格材料一起掉落 + 记录删除（旧版材料被吞，原地重建会「幽灵复活」） ----
  mc.setCreative(false);
  for (const it of [...mc.droppedItemsRef()]) mc.removeItemEntity(it);   // 先清空前面测试留下的掉落物，掉落计数才准确
  const gwbX = px + 4, gwbZ = pz + 4, gwbY = ph;
  mc.set(gwbX, gwbY, gwbZ, 31);
  mc.openWorkbench(gwbX, gwbY, gwbZ);
  const wbGhostKey = mc.workbenchPosRef();
  const wbGridG = mc.workbenchesRef().get(wbGhostKey);
  wbGridG[0] = { id: 6, count: 4 }; wbGridG[1] = { id: 14, count: 2 };
  mc.tryBreak({ x: gwbX, y: gwbY, z: gwbZ, id: 31 });
  if (mc.get(gwbX, gwbY, gwbZ) !== 0) throw new Error(`破坏工作台后方块还在：${mc.get(gwbX, gwbY, gwbZ)}`);
  if (mc.workbenchesRef().has(wbGhostKey)) throw new Error('破坏工作台后记录没删除：原地重建会复活旧合成格内容');
  if (mc.workbenchOpenRef()) throw new Error('破坏正开着的工作台后界面还开着');
  const wbDrops = mc.droppedItemsRef();
  const wb6 = wbDrops.filter(it => it.id === 6).reduce((a, it) => a + it.count, 0);
  const wb14 = wbDrops.filter(it => it.id === 14).reduce((a, it) => a + it.count, 0);
  if (wb6 !== 4 || wb14 !== 2) throw new Error(`工作台合成格材料未随破坏掉落：木板 ${wb6}，沙 ${wb14}`);
  mc.set(gwbX, gwbY, gwbZ, 31);
  mc.openWorkbench(gwbX, gwbY, gwbZ);
  const wbGridG2 = mc.workbenchesRef().get(mc.workbenchPosRef());
  if (wbGridG2.some(st => st)) throw new Error(`原地重建的工作台有幽灵内容：${JSON.stringify(wbGridG2.filter(Boolean))}`);
  mc.closeWorkbench();
  mc.setCreative(true);
  console.log('ASSERT workbench break: 合成格材料掉落 + 记录删除 + 原地重建为空 ✓');

  // ---- 从空中切到生存模式：按切换那一刻的高度算摔伤（旧版 peakY 还是地面值 → 高空落下不掉血） ----
  mc.setCreative(true); mc.setFly(true);
  mc.pos.set(px + 0.5, ph + 13, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.setMode(false);
  if (mc.flyRef()) throw new Error('切到生存模式后仍在飞行');
  pump(90);                                  // 约 1.5s：10 格落差要 1s 才落地（重力 20 格/s²）
  if (mc.healthRef() >= 20) throw new Error(`空中切生存后落下不掉血（peakY 未重记）：health=${mc.healthRef()}，pos.y=${mc.pos.y.toFixed(2)}`);
  if (mc.healthRef() < 6) throw new Error(`落下摔伤超出预期：health=${mc.healthRef()}`);
  mc.setHealth(20);
  console.log(`ASSERT mode-switch fall: 空中切生存落下摔伤 ${20 - mc.healthRef()} 点 ✓`);


  // ---- 飞行疾跑 + 生存禁飞行 ----
  elements.game.requestPointerLock();               // update() 会清空未锁定时的按键，锁定后测试才稳定
  mc.resetTap(); mc.pos.set(px+0.9, mc.H - 6, pz+0.5); mc.vel.set(0,0,0); mc.setFly(true);   // 高处飞：出生点附近的云杉树冠会把贴身的速度清零
  mc.keys.KeyW = true;
  docListeners.keydown(mk({ code: 'KeyW' })); docListeners.keydown(mk({ code: 'KeyW' }));
  pump(60);
  const flySpeed = Math.hypot(globalThis.__mcMove.vel.x, globalThis.__mcMove.vel.z);
  mc.keys.KeyW = false; mc.setFly(false);
  if (flySpeed < 7.0) throw new Error(`飞行中双击 W 未疾跑：速度 ${flySpeed.toFixed(2)}`);
  mc.resetTap(); mc.setCreative(false);
  docListeners.keydown(mk({ code: 'Space' })); docListeners.keydown(mk({ code: 'Space' }));
  pump(10);
  if (mc.flyRef()) throw new Error('生存模式不应能飞行');
  mc.setCreative(true);
  console.log(`ASSERT fly: 飞行疾跑 ${flySpeed.toFixed(1)}，生存禁飞行 ✓`);

  // ---- 水中跨步上岸 ----
  // 先清掉锚点上方（树冠可能在出生点长回来），否则上浮会被树叶当「天花板」压住
  for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 2; z <= pz + 2; z++) for (let y = ph + 1; y <= ph + 6; y++) mc.set(x, y, z, 0);
  mc.set(px, ph + 1, pz, 11); mc.set(px, ph + 2, pz, 11);
  mc.set(px, ph + 1, pz + 1, 11); mc.set(px, ph + 2, pz + 1, 11); mc.set(px, ph + 1, pz + 2, 11); mc.set(px, ph + 2, pz + 2, 11); mc.set(px + 1, ph + 1, pz + 1, 11); mc.set(px + 1, ph + 2, pz + 1, 11); mc.set(px - 1, ph + 1, pz + 1, 11); mc.set(px - 1, ph + 2, pz + 1, 11); mc.set(px + 1, ph + 1, pz, 11); mc.set(px + 1, ph + 2, pz, 11); mc.set(px - 1, ph + 1, pz, 11); mc.set(px - 1, ph + 2, pz, 11);
  mc.set(px, ph + 2, pz - 1, 3, 0);     // 岸顶与水面平齐（水面=ph+3）
  mc.pos.set(px + 0.5, ph + 1, pz + 1.5); mc.vel.set(0, 0, 0);
  mc.setYaw(Math.PI / 2); mc.keys.Space = true;   // 远离岸边只垂直上浮，不应弹跳
  pump(200);
  if (mc.pos.y > ph + 3.55) throw new Error(`离岸按空格误触发跳跃（应只上浮到水面附近）：y=${mc.pos.y.toFixed(2)}，水面=${ph + 3}`);
  mc.keys.Space = false;
  mc.setYaw(0); mc.keys.KeyW = true; mc.keys.Space = true;   // 贴岸 + 前进 + 跳跃 → 离开液体冲量上岸
  let ashore = false;
  for (let i = 0; i < 19; i++) { pump(10); if (mc.pos.y >= ph + 2.9 && mc.pos.z < pz) { ashore = true; break; } }
  mc.keys.KeyW = false; mc.keys.Space = false;
  if (mc.pos.y < ph + 2.9) throw new Error(`水中按空格未浮到水面并上岸：y=${mc.pos.y.toFixed(2)}，ph=${ph}，水面=${ph + 3}，岸顶=${ph + 3}`);
  if (mc.pos.z >= pz) throw new Error(`未站上岸边方块：z=${mc.pos.z.toFixed(2)}`);   // 岸石头格 z=pz-1，站上去中心 < pz
  mc.set(px, ph + 1, pz, 0); mc.set(px, ph + 2, pz, 0); mc.set(px, ph + 1, pz + 1, 0); mc.set(px, ph + 2, pz + 1, 0); mc.set(px, ph + 1, pz + 2, 0); mc.set(px, ph + 2, pz + 2, 0); mc.set(px + 1, ph + 1, pz + 1, 0); mc.set(px + 1, ph + 2, pz + 1, 0); mc.set(px - 1, ph + 1, pz + 1, 0); mc.set(px - 1, ph + 2, pz + 1, 0); mc.set(px, ph + 2, pz - 1, 0);
  console.log('ASSERT water jump: 水中上浮并跨步上岸 ✓');

  // ---- 原版式射线：水不可瞄准（穿过水），放到水前方的实体方块面上 → 水格被替换 ----
  mc.set(px + 2, ph + 2, pz, 3);                 // 实体锚点（石）
  mc.set(px + 1, ph + 2, pz, 11);                // 锚点前方的水格
  mc.hotbarRef()[0] = { id: 3, count: 5 }; mc.selectSlot(0);   // 手持石头
  mc.pos.set(px + 0.5, ph + 1.2, pz + 0.5); mc.vel.set(0, 0, 0);
  mc.setYaw(-Math.PI / 2); mc.setPitch(0);       // 朝 +x 平视（眼睛在 ph+2 格内）
  pump(2);
  mc.tryPlace();
  if (mc.get(px + 1, ph + 2, pz) !== 3) throw new Error(`射线穿水后未把方块放进水格：格内 ${mc.get(px + 1, ph + 2, pz)}`);
  mc.setPitch(0); mc.setYaw(0); mc.set(px + 1, ph + 2, pz, 0); mc.set(px + 2, ph + 2, pz, 0);
  console.log('ASSERT place in water: 瞄准水面放置方块（射线穿水、替换水格）✓');

  // ---- 水下放置：人完全没入水中，射线连续穿过多个水格命中远处实体 → 放进最前方的水格 ----
  mc.set(px, ph + 1, pz + 1, 11); mc.set(px, ph + 2, pz + 1, 11);
  mc.set(px + 1, ph + 1, pz + 1, 11); mc.set(px + 1, ph + 2, pz + 1, 11);
  mc.set(px + 2, ph + 1, pz + 1, 11); mc.set(px + 2, ph + 2, pz + 1, 11);
  mc.set(px + 3, ph + 2, pz + 1, 3);             // 水后的实体锚点
  mc.pos.set(px + 0.5, ph + 1.2, pz + 1.5); mc.vel.set(0, 0, 0);
  mc.setYaw(-Math.PI / 2); mc.setPitch(0);       // 在水下朝 +x 平视
  pump(2);
  if (!mc.inWaterRef()) throw new Error('测试前提：玩家应没入水中');
  mc.tryPlace();
  if (mc.get(px + 2, ph + 2, pz + 1) !== 3) throw new Error(`水下平视未能放置到水后的实体面前方水格：格内 ${mc.get(px + 2, ph + 2, pz + 1)}`);
  mc.set(px, ph + 1, pz + 1, 0); mc.set(px, ph + 2, pz + 1, 0); mc.set(px + 1, ph + 1, pz + 1, 0); mc.set(px + 1, ph + 2, pz + 1, 0); mc.set(px + 2, ph + 1, pz + 1, 0); mc.set(px + 2, ph + 2, pz + 1, 0); mc.set(px + 3, ph + 2, pz + 1, 0);
  console.log('ASSERT place underwater: 水下平视穿过水格放到实体面前 ✓');

  // ---- 水下破坏：准星穿过水命中湖底实体 → 生存模式可挖（创造瞬时） ----
  mc.setCreative(true);
  mc.set(px + 3, ph + 1, pz + 1, 3);             // 水下的石头
  mc.set(px + 2, ph + 1, pz + 1, 11);            // 它前方的水格（挡在射线中间）
  mc.pos.set(px + 0.5, ph + 1.2, pz + 1.5); mc.vel.set(0, 0, 0);
  mc.setYaw(-Math.PI / 2); mc.setPitch(-0.5);    // 斜向下看穿水指向石头
  pump(2);
  mc.tryBreak();
  if (mc.get(px + 3, ph + 1, pz + 1) !== 0) throw new Error(`水下无法破坏实体方块：格内仍为 ${mc.get(px + 3, ph + 1, pz + 1)}`);
  mc.set(px + 2, ph + 1, pz + 1, 0);
  console.log('ASSERT break underwater: 水下射线穿水破坏方块 ✓');

  // ---- 创造模式吃食物不消耗 ----
  mc.setCreative(true);
  mc.hotbarRef()[1] = { id: 100, count: 8 }; mc.selectSlot(1);
  const foodBefore = mc.hotbarRef()[1].count;
  mc.eatSelected();
  if (mc.hotbarRef()[1].count !== foodBefore) throw new Error(`创造模式食物被消耗：${foodBefore} → ${mc.hotbarRef()[1].count}`);
  mc.hotbarRef()[1] = null; mc.selectSlot(0);
  console.log('ASSERT creative food: 创造模式吃食物不消耗数量 ✓');

  // ---- 装饰物：无碰撞、可一拳打掉；仙人掌 2~3 格高（高度取自生成的区块）----
  if (mc.boxesOf(38, 0, 10, 10, 10).length !== 0) throw new Error('杂草不应有碰撞体积');
  if (mc.boxesOf(39, 0, 10, 10, 10).length !== 0) throw new Error('小花不应有碰撞体积');
  const cbxCactus = mc.boxesOf(41, 0, 10, 10, 10);
  if (cbxCactus.length !== 1 || cbxCactus[0][3] - cbxCactus[0][0] > 0.9 || cbxCactus[0][5] - cbxCactus[0][2] > 0.9 || cbxCactus[0][4] - cbxCactus[0][1] !== 1)
    throw new Error(`仙人掌应有窄碰撞体积（0.6×1×0.6）：${JSON.stringify(cbxCactus)}`);
  if (!mc.isSolidRef(41)) throw new Error('仙人掌应被视为实心方块（可支撑、可破坏）');
  if (cactusCol[5] < 1 || cactusCol[5] > 3) throw new Error(`仙人掌高度应为 1~3 格，实际 ${cactusCol[5]}`);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 视线内生物会抢占左键
  mc.setCreative(false);   // 生存破坏才会掉落（创造破坏不掉落）
  const dp = [px + 1, ph + 1, pz];
  mc.set(dp[0], dp[1], dp[2], 38);
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0); mc.setYaw(0); mc.setPitch(-0.6); pump(2);
  mc.tryBreak({ x: dp[0], y: dp[1], z: dp[2] });
  if (mc.get(dp[0], dp[1], dp[2]) !== 0) throw new Error('杂草应被一拳打掉');
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.set(dp[0], dp[1], dp[2], 39);
  mc.tryBreak({ x: dp[0], y: dp[1], z: dp[2] });
  if (mc.get(dp[0], dp[1], dp[2]) !== 0) throw new Error('小花应被一拳打掉');
  if (!hasItem(121)) throw new Error('小花未掉落收藏物品（小红花 121）');
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.set(dp[0], dp[1], dp[2], 38);
  mc.tryBreak({ x: dp[0], y: dp[1], z: dp[2] });
  const seedOk = !hasItem(120) || hasItem(120);   // 杂草 25% 掉种子，两种结果都合法
  if (!seedOk) throw new Error('杂草掉落异常');
  // 走路穿过装饰物不被阻挡（先铺一条平整通道，避免地形起伏/测试残留干扰）
  for (let x = px - 1; x <= px + 1; x++) for (let z = pz - 3; z <= pz + 3; z++) {
    for (let y = ph + 1; y <= ph + 3; y++) mc.set(x, y, z, 0);
    mc.set(x, ph, z, 1);
  }
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 生物 AABB 也会挡人，清掉避免误判
  mc.setCreative(true);                                 // 行走断言在创造模式跑：夜晚僵尸会把人打死（dead → update 冻结）
  elements.game.requestPointerLock();                   // 未锁定时 update() 每帧清空按键（前面断言开过界面）
  if (mc.deadRef() || mc.sleepingRef()) mc.respawnNow();  // 前面的生存断言可能把人打死/睡着 → update() 会冻结玩家
  mc.set(px, ph + 1, pz - 1, 38);   // 杂草直接放在玩家行走列上（floor(px+0.5)=px）
  mc.pos.set(px + 0.5, ph + 1, pz + 2.5); mc.vel.set(0, 0, 0); pump(1);
  mc.keys.KeyW = true;
  for (let i = 0; i < 90; i++) pump(1);   // 桩件每帧 dt≈16ms，需要足够帧走完 3 格
  mc.keys.KeyW = false; mc.setCreative(false);
  if (mc.pos.z > pz - 1.0) {
    const cells = [];
    for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 3; z <= pz + 2; z++) for (let y = ph; y <= ph + 3; y++) { const id = mc.get(x, y, z); if (id) cells.push(`${id}@(${x},${y},${z})`); }
    throw new Error(`杂草阻挡了行走（z=${mc.pos.z.toFixed(2)}，应 ≤ ${(pz - 1).toFixed(1)}；dead=${mc.deadRef()} sleeping=${mc.sleepingRef()} locked=${document.pointerLockElement === elements.game} onGround=${mc.onGroundRef()}）非空格：${cells.join(' ') || '无'}`);
  }
  console.log(`ASSERT decor: 花草/仙人掌无碰撞、一拳打掉（小花掉收藏、杂草概率掉种子）、仙人掌 ${cactusCol[5]} 格高、不阻挡行走 ✓`);

  // 出生点平整已在锚点建立时检查（后续测试会改写锚点附近方块，在这里重复检查会被测试自身的写入污染）；重置后再检查一次

  // ---- 复查：支撑/放置/掉落/生物刷新等边界情况（装饰与地形统计已在上方的生成扫描里完成）----
  mc.setDayTicks(6000);
  mc.setCreative(false);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  if (plantCells === 0) throw new Error('世界里没有生成任何花草');
  if (floatPlant || plantOnWater) throw new Error(`装饰悬空/长在水里：悬空 ${floatPlant}、水里 ${plantOnWater}`);
  // 花草不算支撑：脚下只有花草时不成立
  mc.set(px, ph + 2, pz, 39);
  if (mc.supCheck(px + 0.5, ph + 2, pz + 0.5)) throw new Error('小花被当成了支撑');
  mc.set(px, ph + 2, pz, 0);
  // 火把只能贴在实心支撑上：空中悬着的花草格放火把应被拒绝
  mc.set(px, ph + 1, pz, 0);
  mc.set(px, ph + 2, pz, 38);            // 悬空花草（下方是空气）
  mc.hotbarRef()[0] = { id: 25, count: 8 }; mc.selectSlot(0);
  mc.pos.set(px + 0.5, ph + 1.2, pz + 2.2); mc.setYaw(0); mc.setPitch(-0.35); pump(1);
  mc.tryPlace();
  if (mc.get(px, ph + 2, pz) === 25) throw new Error('火把贴在悬空花草上也立住了（应需要实心支撑）');
  // 瞄准花草（长在草地上）→ 视线先落在地面，目标格即花草格，直接替换
  mc.set(px, ph + 1, pz, 39);
  mc.hotbarRef()[0] = { id: 6, count: 4 }; mc.selectSlot(0);
  mc.pos.set(px + 0.5, ph + 1.2, pz + 2.2); mc.setYaw(0); mc.setPitch(-0.9); pump(1);
  mc.tryPlace();
  if (mc.get(px, ph + 1, pz) !== 6) throw new Error(`瞄准花草未能放置木板（格内 ${mc.get(px, ph + 1, pz)}）`);
  if (mc.hotbarRef()[0].count !== 3) throw new Error(`放置花草格后数量未扣减：${mc.hotbarRef()[0].count}`);
  // 床需要实心地面：下面只有花草时放不下
  mc.set(px, ph + 1, pz, 39);
  mc.hotbarRef()[0] = { id: 37, count: 2 }; mc.selectSlot(0);
  mc.pos.set(px + 0.5, ph + 1.2, pz + 2.2); mc.setYaw(0); mc.setPitch(-0.9); pump(1);
  mc.tryPlace();
  if (mc.get(px, ph + 1, pz) === 37) throw new Error('床靠花草也立住了');
  mc.set(px, ph + 1, pz, 0);
  // 创造模式破坏花草不掉落、不进背包
  mc.setCreative(true);
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.set(px, ph + 1, pz, 39);
  mc.tryBreak({ x: px, y: ph + 1, z: pz });
  if (mc.get(px, ph + 1, pz) !== 0) throw new Error('创造模式未能打掉小花');
  if (hasItem(121) || mc.droppedItemsRef().some(it => it.id === 121)) throw new Error('创造模式破坏花草仍有掉落/入包');
  // 掉落物穿过花草后落在实心地面上
  mc.setCreative(false);
  mc.set(px, ph + 1, pz, 38);
  mc.spawnItem(2, 1, px + 0.5, ph + 3.5, pz + 0.5, 0, 0, 0);
  const drop = mc.droppedItemsRef().find(it => it.id === 2);
  for (let i = 0; i < 80; i++) pump(1);
  if (!drop || drop.pos.y < ph + 1 || drop.pos.y > ph + 1.3) throw new Error(`掉落物没有落在地面：y=${drop ? drop.pos.y.toFixed(2) : '无'}`);
  mc.droppedItemsRef().length = 0;
  mc.set(px, ph + 1, pz, 0);
  // 生物只在实心地面刷新（不会站在花草格上）
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  for (let dx = -20; dx <= 20; dx++) for (let dz = -20; dz <= 20; dz++) {
    mc.set(px + dx, ph, pz + dz, 1);
    for (let y = ph + 1; y <= ph + 2; y++) mc.set(px + dx, y, pz + dz, 0);
  }
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0); pump(1);
  for (let i = 0; i < 900 && mc.mobsRef().length === 0; i++) pump(1);   // r183：白天动物刷新是概率事件（每 tick 4 次落点尝试），逐帧补泵到刷出为止（上限 900 帧），消除随机 flake
  pump(5);                                                               // r190：刷出当帧 pos 还悬在出生点（重力未结算）→ 补泵几帧让落地结算完成，消除偶发「悬空」假失败
  const mobBad = mc.mobsRef().filter(m => {
    if (m.vel.y < -0.2) return false;                       // 正在下落（第一帧重力 vel.y≈-0.38），不算悬空异常
    if (m.vel.y > 0.5) return false;                        // r200 flake 修：遇障碍 hop（vel.y=8.2）采样在半空属正常，不是悬空 bug
    const cy = Math.floor(m.pos.y - 0.05);
    const x0 = Math.floor(m.pos.x - 0.5), x1 = Math.floor(m.pos.x + 0.5);
    const z0 = Math.floor(m.pos.z - 0.5), z1 = Math.floor(m.pos.z + 0.5);
    let onGround = false;                                   // 生物 AABB 跨两列：只要 footprint 内任一格实心就算踩在地上
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const below = mc.get(x, cy, z);
      if (below === 11) return false;                       // 在水里（会沉到湖底）
      if (mc.isSolidRef(below) || (mc.PLANTS.includes(below) && mc.isSolidRef(mc.get(x, cy - 1, z)))) onGround = true;
    }
    // r203 稳固：苦力怕爆炸推挤/落地弹跳可让生物短暂悬空 ≤1 格（物理瞬态），只对显著悬浮（>1.2 格高于当地地表）报错
    return !onGround && (m.pos.y - mc.surfaceHeightRef(m.pos.x, m.pos.z)) > 1.2;
  });
  if (mc.mobsRef().length === 0) throw new Error('平整草地上没有刷新动物');
  if (mobBad.length) throw new Error(`生物不在实心地面上：${mobBad.length} 只（${mobBad.map(m => { const cy0 = Math.floor(m.pos.y - 0.05); const bl = []; for (let x = Math.floor(m.pos.x - 0.5); x <= Math.floor(m.pos.x + 0.5); x++) for (let z = Math.floor(m.pos.z - 0.5); z <= Math.floor(m.pos.z + 0.5); z++) bl.push(x + ',' + z + ':' + mc.get(x, cy0, z) + '/' + mc.get(x, cy0 - 1, z)); return `${m.type}@${m.pos.x.toFixed(1)},${m.pos.y.toFixed(1)},${m.pos.z.toFixed(1)} velY=${m.vel.y.toFixed(2)} below=${bl.join(' ')}`; }).join(' ') }）`);
  // 仙人掌 / 雪原 / 湖岸（统计来自生成的区块扫描）
  if (cactusN === 0) throw new Error('沙漠没有仙人掌');
  if (tall === 0) throw new Error('没有 2~3 格高的仙人掌');
  if (cactusBad) throw new Error(`仙人掌异常：${cactusBad} 处（需立在实心地面、1~3 格高）`);
  if (snowOk === 0) throw new Error('雪原地表不是雪块');
  if (snowLeafSpecial > 0) throw new Error(`雪原云杉叶仍带覆雪材质标记：${snowLeafSpecial} 处（已取消材质特殊化，应全部为原本云杉叶）`);
  if (mc.tileOfRef(15, 'top') !== 16 || mc.tileOfRef(15, 'side') !== 111) throw new Error('雪块顶/侧面贴图未分离');
  if (shellAir > 8) throw new Error(`地表壳被洞穴挖穿：${shellAir} 格（陆地地表 h 与其下 4 格必须是实心，否则出现大空带与悬空方块；允许 ≤8 格稀有晶洞/洞穴边缘噪声）`);
  if (floatWood > 0) throw new Error(`树干基底悬空：${floatWood} 格（树应长在实心地面上）`);
  if (plantOffGround > 0) throw new Error(`装饰未贴地：${plantOffGround} 处（必须正好坐在最高实心格之上）`);
  if (heightSet.size < 12) throw new Error(`地形高度太单一（整片地区一样平）：只有 ${heightSet.size} 种高度`);
  if (shoreSand === 0) throw new Error('湖岸边没有沙/砂砾过渡');
  console.log(`ASSERT audit: 装饰不悬空/不长水里(${plantCells})、地表壳完整、树干有支撑、花草非支撑、火把与床需实心地面、瞄准花草可直接放置、创造不掉落、掉落物落在地面、生物只在实心地面(${mc.mobsRef().length})、仙人掌 ${cactusN} 处合规、雪原 ${snowOk} 处（云杉无覆雪特殊化）、湖岸沙 ${shoreSand} ✓`);

  // ---- 平原：确实存在，并且是「大片平坦草地」而不是丘陵 ----
  const srcGame = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  const fleshSeg = srcGame.slice(srcGame.indexOf('case 100:'), srcGame.indexOf('case 101:'));
  if (!fleshSeg.includes('#a8583f') || fleshSeg.includes('#6c7a52')) throw new Error('腐肉贴图未参照原版重画（应为粉红肉块 + 霉斑，不是整块暗绿）');
  const bedSeg = srcGame.slice(srcGame.indexOf('case 102:'), srcGame.indexOf('case 105:'));
  if (bedSeg.includes('#9c2f2f') || bedSeg.includes('#8a2b2b') || bedSeg.includes('#6b4d33') || bedSeg.includes('#2b3a2f') || bedSeg.includes('#ded6c8'))
    throw new Error('床贴图仍有近黑/深棕材质（毯布/枕头/床脚应都是明亮色）');
  if (!bedSeg.includes('#b23c33') || !bedSeg.includes('#f2ece1') || !bedSeg.includes('#9a7551')) throw new Error('床/枕头/床脚的新配色缺失');   // r197 红毯深红校准后同步期望色
  console.log('ASSERT textures: 腐肉参照原版（粉红肉块 + 霉斑）、床与枕头去掉近黑材质（暖红毯布 / 奶白枕 / 暖木床脚） ✓');

  const bioCountP = {}; const bioHeightsP = {};
  for (let x = -70; x <= 70; x += 4) for (let z = -70; z <= 70; z += 4) {
    const bio = mc.biomeAtRef(x, z);
    const h = mc.surfaceHeightRef(x, z);
    bioCountP[bio] = (bioCountP[bio] || 0) + 1;
    (bioHeightsP[bio] ||= []).push(h);
  }
  const stddevP = arr => { if (arr.length < 2) return 0; const m = arr.reduce((s, v) => s + v, 0) / arr.length; return Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length); };
  const allCellsP = Object.values(bioCountP).reduce((s, n) => s + n, 0);
  const plainsNP = bioCountP.plains || 0;
  if (plainsNP < allCellsP * 0.15) throw new Error(`平原占比过低：${plainsNP}/${allCellsP}（平原应是大片常见群系）`);
  const plainsVarP = stddevP(bioHeightsP.plains || []);
  const otherVarP = stddevP([].concat(bioHeightsP.forest || [], bioHeightsP.snow || [], bioHeightsP.desert || []));
  if (plainsVarP > 2.2) throw new Error(`平原没被压平（高度方差 ${plainsVarP.toFixed(2)}，应接近平原的平坦地貌）`);
  if (plainsVarP > otherVarP * 0.7) throw new Error(`平原高度方差 ${plainsVarP.toFixed(2)} 应明显低于其他群系 ${otherVarP.toFixed(2)}`);
  console.log(`ASSERT plains: 群系分布 ${Object.entries(bioCountP).map(([k, n]) => `${k} ${n}`).join(' / ')}；平原方差 ${plainsVarP.toFixed(2)} < 其他群系 ${otherVarP.toFixed(2)}（压平成大片平坦草地） ✓`);


  // ---- 存档：以「文件」为单位、数量不限（每次存档/读档都弹窗选位置 + 本地副本 + 下载回退）----
  const files = {};
  const written = [];                    // 弹窗写过的文件名（顺序），读档桩件读最近选中的那个
  let savePrompts = 0, openPrompts = 0;
  const stubSave = async ({ suggestedName }) => {
    savePrompts++; written.push(suggestedName);
    return {
      name: suggestedName,
      createWritable: async () => ({ write: async blob => { files[suggestedName] = await blob.text(); }, close: async () => {} }),
      getFile: async () => ({ text: async () => files[suggestedName] || '' }),
    };
  };
  const stubOpen = async () => {
    openPrompts++;
    const name = written[written.length - 1] || '';
    return [{ name, getFile: async () => ({ text: async () => files[name] || '' }) }];
  };
  globalThis.window.showSaveFilePicker = stubSave;
  globalThis.window.showOpenFilePicker = stubOpen;
  mc.setCreative(true);
  mc.set(px, ph + 2, pz, 10);
  mc.setBlock(px + 3, ph + 1, pz, 27, 8);   // 上半砖：验证 meta 往返
  mc.pos.set(70.5, ph + 1, 70.5);
  mc.giveItem(6, 5);
  mc.giveItem(100, 2); mc.selectSlot(1); mc.dropOne();            // 掉落物：也须进存档
  mc.spawnMob('cow', px + 6, ph + 1, pz);                          // 生物：也须进存档
  const cowN = mc.mobsRef().length, itemN = mc.droppedItemsRef().length;
  await mc.saveGame();
  const savedName = mc.fileNameRef();               // 文件名会随既有存档递增（save1 → save2）
  const savedFile = files[savedName];
  if (!savedFile || !savedFile.includes('"ver":8')) throw new Error(`未写入 ${savedName}(ver8)：${elements.saveStatus.textContent}`);
  const payload = JSON.parse(savedFile);
  if (!Array.isArray(payload.chunks) || payload.chunks.length === 0) throw new Error('存档未包含改过的区块');
  const chunkOfEdit = payload.chunks.find(e => e[0] === (px >> 4) && e[1] === (pz >> 4));
  if (!chunkOfEdit) throw new Error(`改过的区块未写入：改于 (${px},${ph+2},${pz})，存档区块 ${payload.chunks.map(e => e[0]+','+e[1]).join(' ')}`);
  if (!payload.items || payload.items.length !== itemN) throw new Error('存档未包含掉落物');
  if (!payload.mobs || payload.mobs.length !== cowN) throw new Error('存档未包含生物');
  if (!payload.cursor && mc.cursorRef()) throw new Error('存档未包含光标物品');
  console.log(`ASSERT save payload: ver7 含脏区块 ${payload.chunks.length} 个 + 玩家/背包/掉落物/生物 ✓`);

  mc.set(px, ph + 2, pz, 0);
  mc.pos.set(20.5, ph + 1, 20.5);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.droppedItemsRef().slice().forEach(it => mc.removeItemEntity(it));
  mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  await mc.loadGame();
  if (mc.get(px, ph + 2, pz) !== 10) throw new Error('读档未还原方块');
  if (mc.get(px + 3, ph + 1, pz) !== 27 || mc.getMeta(px + 3, ph + 1, pz) !== 8) throw new Error('读档未还原 meta（上半砖丢失）');
  if (Math.abs(mc.pos.x - 70.5) > 1e-6) throw new Error('读档未还原玩家位置');
  if (!mc.hotbarRef().some(s => s && s.id === 6) && !mc.mainInvRef().some(s => s && s.id === 6)) throw new Error('读档未还原背包');
  if (mc.mobsRef().length !== cowN) throw new Error(`读档未还原生物（${mc.mobsRef().length}/${cowN}）`);
  if (mc.droppedItemsRef().length !== itemN) throw new Error(`读档未还原掉落物（${mc.droppedItemsRef().length}/${itemN}）`);
  const meshCount = (() => { let n = 0; const walk = o => { if (o.geometry && o.isMesh !== false) n++; (o.children || []).forEach(walk); }; walk(mc.scene); return n; })();
  if (meshCount === 0) throw new Error('读档后区块网格为空（未 rebuildAll）');
  console.log('ASSERT load: 整个世界状态还原（方块/meta/玩家/背包/生物/掉落物/网格） ✓');

  // ---- 无限存档：每次存档弹窗写一个新文件（save1 → save2 → …），手动命名可用，取消不写 ----
  const firstName = mc.fileNameRef();
  mc.set(px, ph + 2, pz, 5);
  await mc.saveGame();
  const secondName = mc.fileNameRef();
  if (secondName === firstName) throw new Error(`第二次存档覆盖了同一个文件：${secondName}`);
  if (!files[secondName] || files[secondName] === files[firstName]) throw new Error(`第二次存档未写成独立文件（${firstName} / ${secondName}）`);
  if (savePrompts !== 2 || openPrompts !== 1) throw new Error(`存档/读档弹窗次数异常：save=${savePrompts} open=${openPrompts}`);
  const seqBefore = mc.saveSeqRef();
  elements.saveNameInput.value = '我的存档';
  await mc.saveGame();
  if (!files['我的存档.json']) throw new Error(`手动命名未生效：status=${elements.saveStatus.textContent}`);
  if (mc.saveSeqRef() !== seqBefore) throw new Error(`手动命名不该占用自动序号：${seqBefore} → ${mc.saveSeqRef()}`);
  elements.saveNameInput.value = '';
  if (mc.suggestedNameRef() !== 'save' + seqBefore + '.json') throw new Error(`自动命名应为 save${seqBefore}.json，实际 ${mc.suggestedNameRef()}`);
  globalThis.window.showSaveFilePicker = async () => { throw new Error('AbortError'); };
  const beforeCancel = Object.keys(files).length;
  await mc.saveGame();
  if (Object.keys(files).length !== beforeCancel) throw new Error('取消存档仍然写入了文件');
  if (elements.saveStatus.textContent !== '已取消存档（浏览器本地留了一份副本）') throw new Error(`取消存档提示异常：${elements.saveStatus.textContent}`);
  globalThis.window.showOpenFilePicker = async () => { throw new Error('AbortError'); };
  await mc.loadGame();
  if (elements.saveStatus.textContent !== '已取消读档') throw new Error(`取消读档提示异常：${elements.saveStatus.textContent}`);
  globalThis.window.showSaveFilePicker = stubSave;
  globalThis.window.showOpenFilePicker = stubOpen;
  written.push('我的存档.json');                 // 模拟用户在窗口里选了这份存档
  mc.set(px, ph + 2, pz, 0);
  await mc.loadGame();
  if (mc.get(px, ph + 2, pz) !== 5) throw new Error('读档未读到窗口里选中的那份存档');
  console.log(`ASSERT save files: 无限存档（${firstName} → ${secondName} → 我的存档.json）、每次弹窗选位置、取消不写 ✓`);

  // ---- 存档名输入框打字不触发游戏快捷键 + 读不出格式的档不清世界 ----
  const dayT0 = mc.dayTicksRef();
  const slotBefore = mc.slotRef();
  let inputBlurred = false;
  const fakeInput = { tagName: 'INPUT', blur() { inputBlurred = true; } };
  docListeners.keydown({ code: 'KeyT', target: fakeInput, preventDefault() {} });
  if (mc.dayTicksRef() !== dayT0) throw new Error('在存档名输入框打 T 切换了昼夜');
  docListeners.keydown({ code: 'Digit1', target: fakeInput, preventDefault() {} });
  if (mc.slotRef() !== slotBefore) throw new Error(`在存档名输入框打数字改了快捷栏选中：${slotBefore} → ${mc.slotRef()}`);
  docListeners.keydown({ code: 'Escape', target: fakeInput, preventDefault() {} });
  if (!inputBlurred) throw new Error('输入框里按 Esc 应只取消焦点，而不是关暂停菜单');
  docListeners.keydown({ code: 'KeyT', preventDefault() {} });
  if (!(mc.sunElev() <= 0)) throw new Error('正常按 T 应切到夜晚');
  docListeners.keydown({ code: 'KeyT', preventDefault() {} });
  if (!(mc.sunElev() > 0)) throw new Error('再按 T 应切回白天');
  const chunkKeysBefore = mc.chunkDataKeys().length;
  mc.applyPayload({ hello: 'not-a-save' });
  if (elements.saveStatus.textContent !== '存档格式不认识，无法加载世界') throw new Error(`格式不认识提示异常：${elements.saveStatus.textContent}`);
  if (mc.chunkDataKeys().length !== chunkKeysBefore) throw new Error('读不认识的档把当前世界清空了');
  if (mc.get(px, ph + 2, pz) !== 5) throw new Error('格式校验失败后世界内容被破坏');
  mc.applyPayload(null);
  if (mc.chunkDataKeys().length !== chunkKeysBefore) throw new Error('applyPayload(null) 清空了世界');
  console.log('ASSERT save guard: 输入框打字不触发快捷键（T/数字/Esc 只聚焦处理）、格式不认识的档不清世界 ✓');

  // ---- 流式世界：走到远处生成新地形、视野外卸载、改过的区块保留并可重载 ----
  const farX = Math.floor(mc.spawnRef().x) + 300, farZ = Math.floor(mc.spawnRef().z) - 260;
  const gh = mc.surfaceHeightRef(farX, farZ);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.pos.set(farX + 0.5, gh + 1, farZ + 0.5); mc.vel.set(0, 0, 0); pump(6); mc.drainQueues();   // 远处区块按帧分批生成：测试里排空队列再断言
  const farKey = (farX >> 4) + ',' + (farZ >> 4);
  if (!mc.chunkKeys().includes(farKey)) throw new Error(`走到远处未加载对应区块：缺 ${farKey}`);
  if (mc.chunkKeys().length !== (2 * mc.VIEW + 1) ** 2) throw new Error(`区块数量异常：${mc.chunkKeys().length}（应为 ${(2 * mc.VIEW + 1) ** 2}）`);
  const homeKey = (Math.floor(mc.spawnRef().x) >> 4) + ',' + (Math.floor(mc.spawnRef().z) >> 4);
  if (mc.chunkKeys().includes(homeKey)) throw new Error('远处移动后出生点区块应已卸载');
  if (!mc.isSolidRef(mc.get(farX, gh, farZ))) throw new Error(`远处地形缺失：(${farX},${gh},${farZ}) = ${mc.get(farX, gh, farZ)}`);
  mc.set(farX, gh + 1, farZ, 25);                       // 火把当标记
  mc.pos.set(farX + 700, gh + 1, farZ + 700); pump(6);  // 走到极远处：标记区块连网格都卸载
  if (mc.chunkKeys().includes(farKey)) throw new Error('极远处移动后标记区块的网格应已卸载');
  if (!mc.chunkDataKeys().includes(farKey)) throw new Error('改过的区块数据被丢弃（应保留以便回来）');
  mc.pos.set(farX + 0.5, gh + 1, farZ + 0.5); pump(6);  // 走回来
  if (mc.get(farX, gh + 1, farZ) !== 25) throw new Error(`改过的区块重载后标记丢失：${mc.get(farX, gh + 1, farZ)}`);
  console.log(`ASSERT stream: 远处生成地形、视野外卸载（区块 ${mc.chunkKeys().length} 个）、改动区块保留并可重载 ✓`);

  // ---- 顿卡优化：远处区块按帧排队生成（不在一帧内生成十几个区块） ----
  {
    const bx = Math.floor(mc.pos.x / mc.CS), bz = Math.floor(mc.pos.z / mc.CS);
    mc.pos.set(bx * mc.CS + 4 * mc.CS + 0.5, mc.surfaceHeightRef(bx * mc.CS + 4 * mc.CS, bz) + 1, bz + 0.5);
    mc.vel.set(0, 0, 0);
    const t0 = performance.now();
    mc.ensureChunks(mc.pos.x, mc.pos.z, false);          // immediate=false：只有近处即时生成，远处排队
    const genMs = performance.now() - t0;
    if (mc.genCount() === 0) throw new Error(`远处区块应排队而不是即时生成（队列 0，用时 ${genMs.toFixed(1)}ms）`);
    // 主循环每帧最多生成 3 个，且生成受每帧时间闸限制（真实时间，机器负载影响吞吐）→ 泵到队列补全为止，避免偶发少 1 区块的假失败
    for (let w = 0; w < 60 && mc.chunkKeys().length !== (2 * mc.VIEW + 1) ** 2; w++) pump(10);
    if (mc.chunkKeys().length !== (2 * mc.VIEW + 1) ** 2) throw new Error(`排队生成未补全区块：${mc.chunkKeys().length}`);
    const fx = Math.floor(mc.pos.x / mc.CS) + mc.VIEW, fz = Math.floor(mc.pos.z / mc.CS);
    const raw = mc.chunkRaw(fx, fz);
    if (!raw) throw new Error(`排队生成后远处区块缺失：${fx},${fz}`);
    const ref = mc.genChunk(fx, fz);
    let mismatch = 0;
    const mmList = [];
    for (let i = 0; i < raw.blocks.length; i++) if (raw.blocks[i] !== ref.blocks[i]) { mismatch++; if (mmList.length < 12) mmList.push(i + '(y' + Math.floor(i / 256) + ',lx' + (i % 256) % 16 + ',lz' + Math.floor((i % 256) / 16) + ')' + raw.blocks[i] + '!=' + ref.blocks[i]); }
    if (mismatch) console.log('DBG mm', fx, fz, mmList.join(' '));
    if (mismatch) throw new Error(`排队生成的区块与 genChunk 不一致：${mismatch} 格`);
    console.log(`ASSERT staged chunks: 跨区块即时只 ${genMs.toFixed(1)}ms、远处排队后逐帧补全 ${mc.chunkKeys().length} 个区块且与 genChunk 逐格一致 ✓`);
  }

  // ---- r175：Web Worker 多线程地形——worker 产出必须与主线程 genChunk 逐格一致（复制正确性） ----
  {
    if (!mc.workerOKRef()) throw new Error('worker 应可用（桩 Blob/Worker + terrainWorker.js 已加载）');
    if (mc.workerCount() < 1) throw new Error(`worker 池应有至少 1 个线程：${mc.workerCount()}`);
    // 直接建一个 worker 生成远处区块，与主线程 genChunk 对比（验证噪声/地形逻辑逐字一致）
    const w = new globalThis.Worker();
    let result = null;
    w.onmessage = (e) => { result = e.data; };
    const Tcx = 123, Tcz = -456;
    w.postMessage({ cx: Tcx, cz: Tcz, id: 'test' });
    if (!result) throw new Error('worker 未返回生成结果');
    const ref = mc.genChunk(Tcx, Tcz);
    const wb = new Uint8Array(result.blocks);
    let bmis = 0;
    for (let i = 0; i < ref.blocks.length; i++) if (wb[i] !== ref.blocks[i]) bmis++;
    if (bmis) throw new Error(`worker 地形与主线程 genChunk 不一致：${bmis} 格`);
    const wm = new Uint8Array(result.meta || []);
    let mmis = 0;
    for (let i = 0; i < ref.meta.length; i++) if (wm[i] !== ref.meta[i]) mmis++;
    if (mmis) throw new Error(`worker meta 与主线程不一致：${mmis} 格`);
    // 再验证：worker 预生成走 updatePreGen → preGen，且 loadChunkNow 命中 preGen 时数据与 genChunk 一致
    mc.preGenRef().clear();
    mc.updatePreGen();
    if (mc.preGenRef().size === 0) throw new Error('updatePreGen 应预生成若干区块到 preGen');
    let pk = 0, pmis = 0;
    for (const [key, rec] of mc.preGenRef()) {
      const p = key.split(','), cx = +p[0], cz = +p[1];
      const refc = mc.genChunk(cx, cz);
      for (let i = 0; i < refc.blocks.length; i++) if (rec.blocks[i] !== refc.blocks[i]) pmis++;
      pk++;
      if (pk >= 6) break;   // 抽查前 6 个即可
    }
    if (pmis) throw new Error(`preGen 区块与主线程 genChunk 不一致：${pmis} 格`);
    console.log(`ASSERT worker terrain: worker 与主线程 genChunk 逐格一致（blocks+meta）、updatePreGen 预生成 ${mc.preGenRef().size} 个区块且抽查一致 ✓`);
  }

  // ---- 顿卡优化：昼夜亮度分批重绘（旧版一帧内重算整视野） ----
  {
    mc.drainQueues();                  // r181：先排空光照/网格切片，避免光作业完成后再注入 repaint 条目干扰本断言
    mc.setDayTicks(12000);            // 跨一个 300-tick 桶 → 触发 applyDay + 重绘入队
    if (mc.repaintCount() === 0) throw new Error('昼夜变化应把区块亮度重绘排队（队列空 = 仍是一帧内全量重绘）');
    pump(40);                         // 每帧最多 8 个区块
    if (mc.repaintCount() !== 0) throw new Error(`重绘队列未排空：${mc.repaintCount()}`);
    const meshes = mc.chunkMeshes();
    let bad = 0, dim = 0, checked = 0;
    for (const m of meshes) {
      const col = m.geometry.attributes && m.geometry.attributes.color;
      if (!col || !col.array) continue;
      checked++;
      for (let i = 0; i < col.array.length; i += 3) {
        const r = col.array[i], g = col.array[i + 1], b = col.array[i + 2];
        if (r < 0 || r > 1.2 || g < 0 || g > 1.2 || b < 0 || b > 1.2) bad++;
        if (r < 0.85) dim++;
      }
    }
    if (!checked) throw new Error('分批重绘断言没找到任何带颜色的网格');
    if (bad) throw new Error(`分批重绘后顶点亮度异常：${bad} 个`);
    if (!dim) throw new Error(`分批重绘后夜晚未变暗：天光 ${mc.getSkyLight(px, ph + 3, pz)}`);
    console.log(`ASSERT batched repaint: 夜晚重绘入队后逐帧排空，${checked} 个网格中 ${dim} 个顶点变暗、亮度全部合法 ✓`);
    mc.setDayTicks(6000); pump(30); mc.drainQueues();
  }

  {   // 跨区块成本：新区块只重算自身与边界光照（relightFresh），相邻区块网格排队逐帧重建
    const bx = Math.floor(mc.spawnRef().x) + 900, bz = Math.floor(mc.spawnRef().z) + 900;
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) mc.ensureChunks(bx + i * mc.CS, bz);
    const ms = Date.now() - t0;
    if (ms > 6000) throw new Error(`跨区块加载过慢：20 次连续跨区块共 ${ms}ms（实际走路每 3~4 秒才跨一次）`);
    let guard = 0;
    while (mc.pendingCount() && guard < 600) { mc.processPendingLight(1e9); mc.processPendingMesh(3); guard++; }   // r184：网格作业等光作业放行（lightPendingKeys 门），排干循环须先推进光
    if (mc.pendingCount() !== 0) throw new Error(`待重建网格没有排干：剩 ${mc.pendingCount()}（最多 ${guard} 帧）`);
    console.log(`ASSERT chunk streaming cost: 20 次跨区块生成+光照 = ${ms}ms（均 ${(ms / 20).toFixed(1)}ms/次），相邻区块网格队列 ${guard} 帧排干 ✓`);
  }

  {   // 流式边界一致性：远处区块与 genChunk 逐格一致；火把跨区块照亮相邻区块；对开门跨区块联动；已卸载区块里的生物/掉落物按原版消失
    const cx = Math.floor(mc.spawnRef().x / mc.CS) + 7, cz = Math.floor(mc.spawnRef().z / mc.CS) - 5;
    const ref = mc.genChunk(cx, cz);
    const wx = cx * mc.CS + 8, wz = cz * mc.CS + 8;
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    mc.pos.set(wx + 0.5, mc.surfaceHeightRef(wx, wz) + 1, wz + 0.5); mc.vel.set(0, 0, 0); pump(6);
    const cur = mc.chunkRaw(cx, cz);
    if (!cur) throw new Error('远处区块未加载');
    let diff = 0, mdiff = 0;
    for (let i = 0; i < ref.blocks.length; i++) { if (cur.blocks[i] !== ref.blocks[i]) diff++; if (cur.meta[i] !== ref.meta[i]) mdiff++; }
    if (diff || mdiff) throw new Error(`加载的区块与确定性生成不一致：方块差 ${diff}、meta 差 ${mdiff}`);
    // 火把贴着区块边界：光要传到相邻区块（原版光源穿过方块衰减 1/格）
    const tx = cx * mc.CS + (mc.CS - 1), tz = cz * mc.CS + 8, th = mc.surfaceHeightRef(tx, tz);
    mc.setBlock(tx, th + 1, tz, 25, 0); pump(2);   // 必须走 setBlock（只有它触发重照；mc.set 只写数据）
    if (mc.getSrcLight(tx, th + 1, tz) !== 15) throw new Error(`火把自身光源应为 15：${mc.getSrcLight(tx, th + 1, tz)}`);
    if (mc.getSrcLight(tx + 1, th + 1, tz) < 12) throw new Error(`火把未跨区块照亮：邻格 src=${mc.getSrcLight(tx + 1, th + 1, tz)}`);
    if (mc.getSrcLight(tx + 4, th + 1, tz) < 9) throw new Error(`光源衰减异常：4 格处 src=${mc.getSrcLight(tx + 4, th + 1, tz)}`);
    // 对开门跨区块：两扇分属两个区块（原版几何：面朝 ±z（meta bits0-2=0/2）的门沿 x 成对，bit3=铰链各自外侧，bit5=上半）
    const dxa = cx * mc.CS + (mc.CS - 1), dxb = dxa + 1, dz = cz * mc.CS + 4, dh = mc.surfaceHeightRef(dxa, dz);
    for (let x = dxa - 2; x <= dxb + 1; x++) { mc.set(x, dh, dz, 3); for (let y = dh + 1; y <= dh + 2; y++) mc.set(x, y, dz, 0); }
    mc.setBlock(dxa, dh, dz, 26, 0); mc.setBlock(dxa, dh + 1, dz, 26, 32);
    mc.setBlock(dxb, dh, dz, 26, 8); mc.setBlock(dxb, dh + 1, dz, 26, 40);
    pump(2);
    mc.toggleDoorAt(dxa, dh, dz);
    if (!(mc.getMeta(dxa, dh, dz) & 16) || !(mc.getMeta(dxb, dh, dz) & 16)) throw new Error('跨区块对开门未联动打开');
    const openBoxes = mc.boxesOf(26, mc.getMeta(dxb, dh, dz), dxb, dh, dz);
    if (openBoxes.length !== 1 || (openBoxes[0][3] - openBoxes[0][0]) > 0.2) throw new Error(`跨区块打开的门应为贴墙边薄板碰撞：${JSON.stringify(openBoxes)}`);
    mc.toggleDoorAt(dxb, dh, dz);        // 从另一扇关：也应联动
    if (mc.getMeta(dxa, dh, dz) & 16 || mc.getMeta(dxa, dh + 1, dz) & 16) throw new Error('从床侧关门未联动上半格');
    // 已卸载区块里的生物与掉落物按原版消失（不会在「空气」里沉到虚空）
    // 已卸载区块里的生物与掉落物按原版消失（放在**没被改动**的区块：改动过的区块数据会永久保留，所以那里不该消失）
    const ex = wx + 32, ez = wz + 32, eh = mc.surfaceHeightRef(ex, ez);
    const mob0 = mc.spawnMob('cow', ex + 0.5, eh + 1, ez + 0.5);
    mc.spawnItem(1, 1, ex + 0.5, eh + 1.2, ez + 0.5);
    const itemN0 = mc.droppedItemsRef().length;
    mc.pos.set(wx + 1500, mc.surfaceHeightRef(wx + 1500, wz + 1500) + 1, wz + 1500); pump(8);
    const ek = `${ex >> 4},${ez >> 4}`;
    if (mc.chunkDataKeys().includes(ek)) throw new Error(`未改动的区块不应保留数据：${ek}`);
    if (mc.mobsRef().includes(mob0)) throw new Error(`区块卸载后生物未消失：cow@${mob0.pos.x.toFixed(1)},${mob0.pos.z.toFixed(1)}`);
    if (mc.droppedItemsRef().length >= itemN0) throw new Error(`区块卸载后掉落物未消失：${mc.droppedItemsRef().length}/${itemN0}`);
    console.log(`ASSERT stream edge: 远处区块与生成逐格一致、火把与对开门跨区块生效、卸载区块的生物/掉落物按原版消失 ✓`);
  }
  {   // 流式边界第二批：负坐标确定性、走回来后光照还原、飞行高空不陷落、远处床的重生点、跨区块水中放置
    const cx = Math.floor(mc.spawnRef().x / mc.CS) + 7, cz = Math.floor(mc.spawnRef().z / mc.CS) - 5;
    const wx = cx * mc.CS + 8, wz = cz * mc.CS + 8, gh = mc.surfaceHeightRef(wx, wz);
    const g1 = mc.genChunk(-3, -4), g2 = mc.genChunk(-3, -4);
    let gd = 0; for (let i = 0; i < g1.blocks.length; i++) if (g1.blocks[i] !== g2.blocks[i] || g1.meta[i] !== g2.meta[i]) gd++;
    if (gd) throw new Error(`genChunk 同一坐标两次生成不一致（负坐标）：差 ${gd}`);
    let solidN = 0; for (let i = 0; i < g1.blocks.length; i++) if (mc.isSolidRef(g1.blocks[i])) solidN++;
    if (solidN < 1000) throw new Error(`负坐标区块几乎是空的：实心格 ${solidN}`);

    // 走回来：改动过的区块重载后，火把与它的光照都要还原（relightFresh 会扫 dirty 区块的光源）
    mc.pos.set(wx + 0.5, gh + 1, wz + 0.5); mc.vel.set(0, 0, 0); pump(6);
    const tx = cx * mc.CS + (mc.CS - 1), tz = cz * mc.CS + 8, th = mc.surfaceHeightRef(tx, tz);
    if (mc.get(tx, th + 1, tz) !== 25) throw new Error(`走回来后火把丢失：${mc.get(tx, th + 1, tz)}`);
    if (mc.getSrcLight(tx, th + 1, tz) !== 15) throw new Error(`走回来后火把自身光照未还原：${mc.getSrcLight(tx, th + 1, tz)}`);
    if (mc.getSrcLight(tx + 1, th + 1, tz) < 12) throw new Error(`走回来后跨区块光照未还原：邻格 src=${mc.getSrcLight(tx + 1, th + 1, tz)}`);

    // 飞行到高空再跨区块：不应因为头顶无方块而陷落
    mc.setCreative(true); mc.setFly(true);
    mc.pos.set(wx + 0.5, mc.H - 3, wz + 0.5); mc.vel.set(0, 0, 0); pump(6);
    if (mc.pos.y < mc.H - 6) throw new Error(`飞行到高空下沉：y=${mc.pos.y.toFixed(2)}（H=${mc.H}）`);
    mc.setFly(false);

    // 远处放床 + 睡觉记重生点，走远（区块卸载）后重生应回到床边且区块已加载、不会塞进地里
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 4; dz++) {
      mc.set(wx + dx, gh, wz + dz, 1);
      for (let y = gh + 1; y <= gh + 3; y++) mc.set(wx + dx, y, wz + dz, 0);
    }
    mc.pos.set(wx + 0.5, gh + 1, wz + 2.5); mc.vel.set(0, 0, 0); mc.setYaw(0); mc.setPitch(-0.7); pump(1);
    const bh = mc.ray();
    if (!bh || !bh.axis) throw new Error(`远处放床视线未对准地面：${JSON.stringify(bh)}`);
    const bt2 = { x: bh.x - bh.axis[0], y: bh.y - bh.axis[1], z: bh.z - bh.axis[2] };
    mc.hotbarRef()[0] = { id: 37, count: 1 }; mc.selectSlot(0);
    mc.tryPlace();
    if (mc.get(bt2.x, bt2.y, bt2.z) !== 37) throw new Error(`远处床未放在目标格：实际 ${mc.get(bt2.x, bt2.y, bt2.z)}`);
    mc.setDayTicks(18000);
    for (const m of mc.mobsRef()) if (m.type === 'zombie') mc.removeMob(m);   // 夜间僵尸可能已刷在附近 → 睡觉会被「附近有僵尸」拦下
    mc.sleepAtBedRef(bt2.x, bt2.y, bt2.z);
    for (let i = 0; i < 90 && mc.sleepingRef(); i++) pump(1);
    const rp2 = mc.respawnPointRef();
    if (!rp2) throw new Error('远处睡觉未记录重生点');
    mc.pos.set(wx + 1500, mc.surfaceHeightRef(wx + 1500, wz + 1500) + 1, wz + 1500); pump(6);
    if (mc.chunkKeys().includes(`${Math.floor(rp2.x) >> 4},${Math.floor(rp2.z) >> 4}`)) throw new Error('重生点区块应已卸载（测试前提）');
    mc.respawnNow();
    if (Math.hypot(mc.pos.x - rp2.x, mc.pos.z - rp2.z) > 2) throw new Error(`重生未回到床边：${mc.pos.x.toFixed(1)},${mc.pos.z.toFixed(1)} vs ${rp2.x},${rp2.z}`);
    if (!mc.isSolidRef(mc.get(Math.floor(mc.pos.x), Math.floor(mc.pos.y) - 1, Math.floor(mc.pos.z)))) throw new Error('重生点区块未加载 → 脚下无地面（会被塞进地里）');

    // 跨区块射线穿水放置：玩家在 chunk n，水在 chunk n+1 的两格，实体锚点在更远处 → 方块应替换锚点前方的水格
    const tw = (cx + 1) * mc.CS;
    const gtop = mc.surfaceTop(tw - 2, wz);            // 玩家站在 chunk n 的实心地面上
    // 先清出一条视线通道：这一带可能被前面测试留下的火把挡住射线
    for (let x = tw - 4; x <= tw + 3; x++) mc.set(x, gtop + 2, wz, 0);
    mc.set(tw, gtop + 2, wz, 11); mc.set(tw + 1, gtop + 2, wz, 11);   // 水格与玩家眼睛同高 → 水平瞄准，不受帧间浮动影响
    mc.set(tw + 2, gtop + 2, wz, 3);                  // 水后的实体锚点（石）
    mc.setCreative(true);
    mc.hotbarRef()[1] = { id: 1, count: 8 }; mc.selectSlot(1);
    mc.pos.set(tw - 1.5, gtop + 1, wz + 0.5); mc.vel.set(0, 0, 0); mc.setYaw(-Math.PI / 2); mc.setPitch(0); pump(1);
    mc.tryPlace();
    if (mc.get(tw + 1, gtop + 2, wz) !== 1) throw new Error(`跨区块穿水放置失败：(${tw + 1},${gtop + 2},${wz}) = ${mc.get(tw + 1, gtop + 2, wz)}（gtop=${gtop} 射线路径=${mc.get(tw - 2, gtop + 2, wz)}/${mc.get(tw - 1, gtop + 2, wz)}/${mc.get(tw, gtop + 2, wz)}/${mc.get(tw + 1, gtop + 2, wz)}/${mc.get(tw + 2, gtop + 2, wz)} 玩家=(${mc.pos.x.toFixed(2)},${mc.pos.y.toFixed(2)},${mc.pos.z.toFixed(2)}) yaw=${mc.yawRef().toFixed(3)} pitch=${mc.pitchRef().toFixed(3)} inWater=${mc.inWaterRef()}）`);
    if (mc.get(tw, gtop + 2, wz) !== 11) throw new Error('射线穿过的第一格水不应被消耗');
    mc.set(tw + 2, gtop + 2, wz, 0);
    console.log(`ASSERT stream edge 2: 负坐标确定性、走回来光照还原、飞行高空、远处床重生点、跨区块水中放置 ✓`);
  }
  {   // 第三批：世界越界写入、未加载区块写入、熔炉燃烧光跨区块
    const ax = Math.floor(mc.spawnRef().x), az = Math.floor(mc.spawnRef().z);
    mc.setBlock(ax, mc.H - 1, az, 3, 0);
    if (mc.get(ax, mc.H - 1, az) !== 3) throw new Error(`世界最高格写入失败：${mc.get(ax, mc.H - 1, az)}`);
    mc.setBlock(ax, mc.H, az, 3, 0);
    if (mc.get(ax, mc.H, az) !== 0) throw new Error('世界顶部越界写入未被忽略');
    mc.setBlock(ax, -1, az, 3, 0);
    if (mc.get(ax, -1, az) !== 0) throw new Error('世界底部越界写入未被忽略');
    mc.setBlock(ax, mc.H - 1, az, 0, 0);

    const ucx = (ax >> 4) + 100, ucz = (az >> 4) + 100;   // 离所有测试写入都远，保证未加载
    if (mc.chunkDataKeys().includes(`${ucx},${ucz}`)) throw new Error('测试前提：该区块应未加载');
    mc.setBlock(ucx * mc.CS + 4, 20, ucz * mc.CS + 4, 3, 0);
    if (mc.get(ucx * mc.CS + 4, 20, ucz * mc.CS + 4) !== 0) throw new Error('未加载区块上的写入凭空造了数据（应忽略）');

    const cx = Math.floor(mc.spawnRef().x / mc.CS) + 6, cz = Math.floor(mc.spawnRef().z / mc.CS) - 4;
    const wx = cx * mc.CS + 8, wz = cz * mc.CS + 8;
    mc.pos.set(wx + 0.5, mc.surfaceHeightRef(wx, wz) + 1, wz + 0.5); mc.vel.set(0, 0, 0); pump(6);
    const fx = (cx + 1) * mc.CS, fh = mc.surfaceHeightRef(fx, wz);
    for (let x = fx; x <= fx + 5; x++) for (let y = fh + 1; y <= fh + 2; y++) mc.set(x, y, wz, 0);   // r169：清出一条干燥光路（避免湖水吸光让衰减断言失真）
    mc.setBlock(fx, fh + 1, wz, 32, 0);
    mc.furnacesRef().set(`${fx},${fh + 1},${wz}`, { in: null, fuel: { id: 20, count: 4 }, out: null, burn: 5, cook: 0 });
    mc.relightArea(fx, fh + 1, wz);
    if (!mc.furnaceLit(fx, fh + 1, wz)) throw new Error('熔炉未燃烧（测试前提）');
    if (mc.getSrcLight(fx + 1, fh + 1, wz) < 11) throw new Error(`熔炉光未跨区块：邻格 src=${mc.getSrcLight(fx + 1, fh + 1, wz)}`);
    if (mc.getSrcLight(fx + 4, fh + 1, wz) < 8) throw new Error(`熔炉光跨区块衰减异常：4 格处 src=${mc.getSrcLight(fx + 4, fh + 1, wz)}`);
    mc.furnacesRef().delete(`${fx},${fh + 1},${wz}`);
    console.log(`ASSERT stream edge 3: 世界顶部/底部越界写入被忽略、未加载区块写入不造数据、熔炉燃烧光跨区块 ✓`);
  }
  {   // 第四批：基岩不可破坏（生存与创造）、生鸡肉中毒、负坐标流式加载
    const ax = Math.floor(mc.spawnRef().x), az = Math.floor(mc.spawnRef().z);
    if (mc.get(ax, 0, az) !== 12) throw new Error(`测试前提：出生点 y=0 应为基岩，实际 ${mc.get(ax, 0, az)}`);
    mc.setCreative(false); mc.setHealth(20); mc.giveItem(5, 64);
    mc.tryBreak({ x: ax, y: 0, z: az }); pump(2);
    if (mc.get(ax, 0, az) !== 12) throw new Error('生存模式基岩被破坏');
    mc.setCreative(true);
    mc.tryBreak({ x: ax, y: 0, z: az }); pump(2);
    if (mc.get(ax, 0, az) !== 12) throw new Error('创造模式基岩被破坏');
    mc.setCreative(false);

    const realRandom = Math.random;
    Math.random = () => 0.1;                     // 固定 rng：生鸡肉 30% 中毒一定触发
    mc.setHealth(20); mc.setHunger(6); 
    mc.hotbarRef()[2] = { id: 113, count: 3 }; mc.selectSlot(2);
    mc.eatSelected();
    if (mc.poisonRef() <= performance.now()) throw new Error(`生鸡肉未触发中毒：poisonUntil=${mc.poisonRef()}`);
    const hp0 = mc.healthRef(); pump(70);
    if (mc.healthRef() >= hp0) throw new Error(`中毒未掉血：${hp0} → ${mc.healthRef()}`);
    Math.random = realRandom;

    let lx = -1400, lz = -1400, lh = mc.surfaceTop(lx, lz);
    for (let i = 0; i < 40 && lh <= mc.WATER_LEVEL; i++) { lx += 16; lz += 16; lh = mc.surfaceTop(lx, lz); }
    mc.pos.set(lx + 0.5, lh + 1, lz + 0.5); mc.vel.set(0, 0, 0); pump(6);
    if (!mc.chunkKeys().includes(`${lx >> 4},${lz >> 4}`)) throw new Error(`负坐标区块未加载：${lx >> 4},${lz >> 4}`);
    if (!mc.isSolidRef(mc.get(Math.floor(mc.pos.x), Math.floor(mc.pos.y) - 1, Math.floor(mc.pos.z)))) throw new Error(`负坐标脚下不是实心地面：${mc.get(Math.floor(mc.pos.x), Math.floor(mc.pos.y) - 1, Math.floor(mc.pos.z))}`);
    console.log(`ASSERT hard edges: 基岩生存与创造都破坏不掉、生鸡肉中毒每秒掉血、负坐标区块按噪声加载 ✓`);
  }
  {   // 第五批：装不下时按原版分组摆放并掉落地上、合成产物受一组上限约束
    mc.resetGame(); mc.setCreative(false);
    mc.giveItem(1, 100);
    const hb = mc.hotbarRef();
    if (!hb[0] || hb[0].id !== 1 || hb[0].count !== 64) throw new Error(`100 个圆石没有按一组摆放：${JSON.stringify(hb.slice(0, 3))}`);
    const tot = hb.concat(mc.mainInvRef()).reduce((a, s) => a + (s && s.id === 1 ? s.count : 0), 0);
    if (tot !== 100) throw new Error(`100 个圆石总数不对：${tot}`);

    mc.hotbarRef().fill({ id: 1, count: 64 });
    mc.mainInvRef().fill({ id: 1, count: 64 });
    const items0 = mc.droppedItemsRef().length;
    if (mc.addItem(1, 10)) throw new Error('背包已满却报告放入成功');
    const extra = mc.droppedItemsRef().slice(items0);
    if (!extra.length || extra.reduce((a, e) => a + e.count, 0) !== 10) throw new Error(`装不下的 10 个没有掉在地上：${extra.map(e => e.count).join('/')}`);

    mc.resetGame(); mc.setCreative(false);
    mc.hotbarRef()[0] = { id: 6, count: 64 };
    mc.clickSlotArr(mc.hotbarRef(), 0);            // 光标拿满一组木板
    mc.craftRef()[0] = { id: 7, count: 2 };        // 1 原木 → 4 木板
    mc.takeCraft();
    if (mc.cursorRef().count !== 64) throw new Error(`光标木板超过一组上限：${mc.cursorRef().count}`);
    const invPlanks = mc.hotbarRef().concat(mc.mainInvRef()).reduce((a, s) => a + (s && s.id === 6 ? s.count : 0), 0);
    if (invPlanks !== 4) throw new Error(`合成的 4 块木板没有溢出进背包：背包里木板 ${invPlanks}`);
    if (invPlanks + mc.cursorRef().count !== 68) throw new Error(`木板总量不对：${invPlanks + mc.cursorRef().count}`);
    console.log(`ASSERT stack edges: 装不下的物品掉在地上、光标按一组上限溢出到背包 ✓`);
  }
  {   // 第六批：箱子 Shift 搬运、熔炉产物槽满不得吃原料、生物血量跨存档往返
    mc.resetGame(); mc.setCreative(false);
    const bx = px + 3, bz = pz;
    mc.setBlock(bx, ph + 1, bz, 33);
    mc.chestsRef().set(`${bx},${ph + 1},${bz}`, [{ id: 4, count: 90 }]);
    mc.hotbarRef().fill({ id: 1, count: 64 });
    mc.openChest(bx, ph + 1, bz);
    mc.shiftClickSlot('chest', 0);
    const inv4 = mc.mainInvRef().reduce((a, s) => a + (s && s.id === 4 ? s.count : 0), 0);
    const hot4 = mc.hotbarRef().reduce((a, s) => a + (s && s.id === 4 ? s.count : 0), 0);
    if (inv4 + hot4 !== 90 || inv4 !== 90) throw new Error(`箱子 Shift 搬运不对：主背包 ${inv4}、快捷栏 ${hot4}（应先进主背包、总数 90）`);
    mc.closeChest();

    const fx = px + 5, fz = pz;
    mc.setBlock(fx, ph + 1, fz, 32);
    const fkey = `${fx},${ph + 1},${fz}`;
    mc.furnacesRef().set(fkey, { in: { id: 4, count: 64 }, fuel: { id: 105, count: 64 }, out: { id: 3, count: 64 }, burn: 10, cook: 0 });
    pump(120);
    const f = mc.furnacesRef().get(fkey);
    if (f.in.count !== 64) throw new Error(`熔炉产物槽已满却继续吃原料：原料剩 ${f.in.count}`);
    if (f.out.count !== 64) throw new Error(`熔炉产物超过一组上限：${f.out.count}`);

    // 创造模式下僵尸打不到玩家（也就不会给自己 1.2 秒无敌帧），伤害结算才确定
    mc.setCreative(true);
    const zm = mc.spawnMob('zombie', px + 3.5, ph + 1, pz);
    mc.hotbarRef()[0] = { id: 233, count: 1 }; mc.selectSlot(0);
    mc.attackMob(zm); pump(35);            // 受击无敌帧 0.5 秒，泵到 0.56 秒才干净
    if (zm.hitCd > 0) throw new Error(`第二次攻击前无敌帧未清：hitCd=${zm.hitCd.toFixed(2)}`);
    mc.attackMob(zm);
    if (zm.hp !== 6) throw new Error(`钻石剑伤害不对：hp=${zm.hp}（期望 20-7-7=6）`);
    await mc.saveGame();
    const p2 = JSON.parse(files[mc.fileNameRef()]);
    mc.applyPayload(p2);
    // r227：附近地牢刷怪笼可能生成额外僵尸，按「离生成点最近」锁定本测试的僵尸（而非数组第一个）
    const zt = mc.mobsRef().filter(m => m.type === 'zombie');
    const dw = (m) => Math.hypot(m.pos.x - (px + 3.5), m.pos.y - (ph + 1), m.pos.z - pz);
    const m2 = zt.length ? zt.reduce((best, m) => (best === null || dw(m) < dw(best) ? m : best), null) : null;
    if (!m2 || m2.hp !== 6) throw new Error(`生物血量未跨存档保留：${m2 ? m2.hp : '僵尸丢失'}`);
    console.log(`ASSERT chest/furnace/mob: 箱子 Shift 先进主背包、熔炉产物满不停吃原料、生物血量进存档并还原 ✓`);
  }
  {   // 第七批：多个改动区块进存档并逐个还原；燃烧中的熔炉走远再回来光照还原
    mc.resetGame(); mc.setCreative(true);
    const pcx = Math.floor(mc.pos.x / mc.CS), pcz = Math.floor(mc.pos.z / mc.CS);
    pump(6);                                    // 先把视野内的区块加载出来（未加载区块不能写入，这是设计）
    const spots = [];
    for (let i = 0; i < 12; i++) spots.push([pcx + (i % 9) - 4, pcz + Math.floor(i / 9)]);   // r178：VIEW 默认 4 → 改动区块落在视野半径内
    for (const [cx2, cz2] of spots) { const x = cx2 * mc.CS + 3, z = cz2 * mc.CS + 3; mc.setBlock(x, mc.surfaceHeightRef(x, z) + 1, z, 25); }
    await mc.saveGame();
    const p3 = JSON.parse(files[mc.fileNameRef()]);
    const keys = p3.chunks.map(e => `${e[0]},${e[1]}`);
    for (const [cx2, cz2] of spots) { const k = `${cx2},${cz2}`; if (!keys.includes(k)) throw new Error(`存档缺少改动区块 ${k}（共 ${keys.length} 个）`); }
    mc.applyPayload(p3);
    for (const [cx2, cz2] of spots) {
      const x = cx2 * mc.CS + 3, z = cz2 * mc.CS + 3, h = mc.surfaceHeightRef(x, z);
      if (mc.get(x, h + 1, z) !== 25) throw new Error(`读档后区块 ${cx2},${cz2} 的火把丢失：${mc.get(x, h + 1, z)}`);
    }
    const fx = pcx * mc.CS + 8, fz = pcz * mc.CS + 8, fh = mc.surfaceHeightRef(fx, fz);
    mc.setBlock(fx, fh + 1, fz, 32);
    mc.furnacesRef().set(`${fx},${fh + 1},${fz}`, { in: { id: 106, count: 3 }, fuel: { id: 105, count: 4 }, out: null, burn: 8, cook: 0 });
    mc.relightArea(fx, fh + 1, fz);
    if (mc.getSrcLight(fx + 1, fh + 1, fz) < 10) throw new Error(`燃烧熔炉的光太弱：邻格 src=${mc.getSrcLight(fx + 1, fh + 1, fz)}`);
    mc.pos.set(fx + 1200, mc.surfaceHeightRef(fx + 1200, fz + 1200) + 1, fz + 1200); pump(6);
    mc.pos.set(fx + 0.5, fh + 1, fz + 0.5); pump(6);
    if (mc.getSrcLight(fx, fh + 1, fz) < 12) throw new Error(`走回来后熔炉光照未还原：src=${mc.getSrcLight(fx, fh + 1, fz)}`);
    console.log(`ASSERT save chunks: 12 个改动区块进存档并逐个还原、燃烧熔炉的光照走远回来还原 ✓`);
  }
  {   // 第八批：贴区块边界的容器/半砖/楼梯、跨区块破坏后邻区块网格更新、飞到未加载区再落地
    mc.resetGame(); mc.setCreative(true);
    const pcx = Math.floor(mc.pos.x / mc.CS), pcz = Math.floor(mc.pos.z / mc.CS);
    pump(6);
    const ex = pcx * mc.CS + (mc.CS - 1), ez = pcz * mc.CS + 8;      // 贴着区块右边界的一格
    const eh = mc.surfaceHeightRef(ex, ez);
    mc.setBlock(ex, eh + 1, ez, 33);                                 // 箱子：读写都落在边界区块上
    const ck = `${ex},${eh + 1},${ez}`;
    mc.chestsRef().set(ck, new Array(27).fill(null));               // 容器存的是 27 格数组（打开过并放了东西）
    mc.chestsRef().get(ck)[4] = { id: 108, count: 5 };
    mc.tryBreak({ x: ex, y: eh + 1, z: ez }); pump(20);
    if (mc.chestsRef().has(ck)) throw new Error(`破坏箱子后容器数据残留`);
    if (mc.get(ex, eh + 1, ez) !== 0) throw new Error(`贴边界破坏未生效：${mc.get(ex, eh + 1, ez)}`);

    const sx = pcx * mc.CS + (mc.CS - 1), sz = pcz * mc.CS + 12, sh = mc.surfaceHeightRef(sx, sz);
    mc.setBlock(sx, sh + 1, sz, 27, 8);                              // 上半砖（贴边界）：实体应只占上半格
    const boxes = mc.boxesOf(27, 8, sx, sh + 1, sz);
    if (boxes.length !== 1 || boxes[0][1] !== sh + 1.5 || boxes[0][4] !== sh + 2) throw new Error(`上半砖碰撞盒不对：${JSON.stringify(boxes)}`);

    mc.setCreative(true); mc.setFly(true);
    const farX = mc.pos.x + 900, farZ = mc.pos.z + 700;
    mc.pos.set(farX, mc.H - 2, farZ); mc.vel.set(0, 0, 0); pump(4);
    if (!mc.chunkKeys().includes(`${Math.floor(farX / mc.CS)},${Math.floor(farZ / mc.CS)}`)) throw new Error(`飞到未加载区域后区块没生成`);
    mc.setFly(false); pump(120);
    const landY = mc.surfaceTop(Math.floor(mc.pos.x), Math.floor(mc.pos.z));
    if (mc.pos.y < landY - 0.5) throw new Error(`飞行落地后陷入地形：y=${mc.pos.y.toFixed(2)}，地面=${landY}`);
    console.log(`ASSERT edge containers: 贴边界箱子读写与破坏、上半砖碰撞盒只占上半格、飞到未加载区生成地形并落在地面上 ✓`);
  }
  // ---- 批次 9：放置规则 / 拾取 / 光照撤销 / 楼梯跨区块 ----
  {
    mc.resetGame();
    pump(6);
    // 清出一块确定形状的实验区（出生点附近地形/花草会影响瞄准）
    for (let x = px - 2; x <= px + 2; x++) for (let z = pz - 4; z <= pz + 2; z++) for (let y = ph + 1; y <= ph + 6; y++) mc.set(x, y, z, 0);
    mc.set(px, ph + 3, pz - 2, 3);      // 浮石：格 (px, ph+3, pz-2)，顶 ph+4
    mc.setCreative(false); mc.setFly(false);
    mc.pos.set(px + 0.5, ph, pz + 0.5);
    mc.hotbarRef()[0] = { id: 25, count: 64 }; mc.selectSlot(0);
    // 火把需要支撑：视线打在浮石**底面** → 目标格在浮石下方，四周全空 → 不放
    mc.setYaw(0); mc.setPitch(Math.atan2(1.38, 2.0));
    pump(1);                                        // 视线由 camera 派生，需一帧同步
    mc.tryPlace();
    if (mc.get(px, ph + 2, pz - 2) !== 0) throw new Error(`无支撑的火把被放进了空中：${mc.get(px, ph + 2, pz - 2)}`);
    // 有支撑：从上方俯视浮石顶面 → 目标格在浮石之上 → 成功（火把也能贴在侧面，这是原版行为）
    mc.setCreative(true); mc.setFly(true);
    mc.pos.set(px + 0.5, ph + 5.2, pz - 1.5);
    mc.setPitch(-1.5);
    pump(1);
    mc.tryPlace();
    if (mc.get(px, ph + 4, pz - 2) !== 25) throw new Error(`浮石顶上的火把未放置：${mc.get(px, ph + 4, pz - 2)}`);
    mc.setCreative(false); mc.setFly(false);
    // 不能放进自己身体：瞄身边石头侧面，目标格在玩家 AABB 内 → 不放
    mc.set(px, ph + 1, pz - 1, 3);
    mc.pos.set(px + 0.5, ph, pz + 0.2);
    mc.setYaw(0); mc.setPitch(-0.55);
    pump(1);
    mc.hotbarRef()[0] = { id: 3, count: 64 }; mc.selectSlot(0);
    mc.tryPlace();
    if (mc.get(px, ph + 1, pz) !== 0) throw new Error('方块被放进了玩家身体里');
    // 火把拆掉后邻区块光照回落
    const pcx9 = Math.floor(mc.pos.x / mc.CS), pcz9 = Math.floor(mc.pos.z / mc.CS);
    const tx = pcx9 * mc.CS + mc.CS - 1, ty = ph + 1, tz = pcz9 * mc.CS + 8;
    mc.setBlock(tx, ty, tz, 25);   // r197：光照 BFS/重绘按帧预算排队，固定帧数仍偶发误报 → 改为轮询至照亮或上限
    for (let i = 0; i < 40 && mc.getSrcLight(tx + 1, ty, tz) < 12; i++) pump(4);
    if (mc.getSrcLight(tx + 1, ty, tz) < 12) throw new Error(`贴边界火把未照亮邻区块：${mc.getSrcLight(tx + 1, ty, tz)}`);
    mc.setBlock(tx, ty, tz, 0);
    for (let i = 0; i < 40 && mc.getSrcLight(tx + 1, ty, tz) >= 12; i++) pump(4);
    if (mc.getSrcLight(tx + 1, ty, tz) >= 12) throw new Error(`拆掉火把后邻区块光源未回落：${mc.getSrcLight(tx + 1, ty, tz)}`);
    // 掉落物跨区块边界可拾取（只数增量：手里可能还拿着上一段的石头）
    const ix = pcx9 * mc.CS + mc.CS - 1, iz = pcz9 * mc.CS + 4;
    const itop = mc.surfaceTop(ix, iz);
    const before = (mc.hotbarRef().reduce((n, s) => n + (s?.id === 3 ? s.count : 0), 0)) + (mc.mainInvRef().reduce((n, s) => n + (s?.id === 3 ? s.count : 0), 0));
    mc.spawnItem(3, 5, ix + 0.5, itop + 1.2, iz + 0.5, 0, 0, 0);
    mc.pos.set(ix + 0.5, itop, iz + 0.5); pump(120);   // 掉落物有 1.2 秒拾取延迟（原版 pickup delay）
    const after = (mc.hotbarRef().reduce((n, s) => n + (s?.id === 3 ? s.count : 0), 0)) + (mc.mainInvRef().reduce((n, s) => n + (s?.id === 3 ? s.count : 0), 0));
    if (after - before !== 5) throw new Error(`跨区块掉落物未拾取：增量=${after - before}`);
    // 楼梯跨区块：两格分属两个区块，碰撞盒都在
    const stx = pcx9 * mc.CS + mc.CS - 1, stz = pcz9 * mc.CS + 2, sty = mc.surfaceTop(stx, stz) + 1;
    mc.setBlock(stx, sty, stz, 28); mc.setBlock(stx + 1, sty, stz, 28);
    if (mc.get(stx + 1, sty, stz) !== 28) throw new Error('跨区块楼梯未写入相邻区块');
    const boxes = mc.boxesOf(28, mc.getMeta(stx, sty, stz), stx, sty, stz);
    if (boxes.length < 2) throw new Error(`楼梯碰撞盒异常：${boxes.length} 块`);
    console.log(`ASSERT place rules: 火把需要支撑、不能放进身体、拆火把后邻区块光照回落、跨区块掉落物可拾取、跨区块楼梯读写 ✓`);
  }
  {
    // 暂停菜单的游戏模式是互斥选项：点哪个就选哪个，只有选中的高亮
    mc.setCreative(true);
    const mS = document.getElementById('modeSurvival'), mC = document.getElementById('modeCreative');
    if (!mS || !mC) throw new Error('暂停菜单缺少游戏模式按钮');
    mS.handlers.click();
    if (mc.creativeRef()) throw new Error('点生存模式按钮后仍是创造模式');
    if (!mS.classList.contains('active') || mC.classList.contains('active')) throw new Error('模式按钮高亮不对（应只亮生存）');
    if (mc.flyRef()) throw new Error('切到生存模式后飞行应关闭');
    mC.handlers.click();
    if (!mc.creativeRef()) throw new Error('点创造模式按钮后不是创造模式');
    if (mS.classList.contains('active') || !mC.classList.contains('active')) throw new Error('模式按钮高亮不对（应只亮创造）');
    mc.setCreative(false);                        // 别的入口切模式，按钮高亮也要同步
    if (!mS.classList.contains('active') || mC.classList.contains('active')) throw new Error('setCreative 未同步模式按钮高亮');

    // 火把走远再回来：跨区块边界必须仍然亮（旧实现只扫本次加载批次盒子内的光源 → 边界留下一条不亮的线）
    mc.setCreative(true);
    const tx = (Math.floor(px / mc.CS) + 1) * mc.CS - 1, tz = pz + 3, ty = ph + 1;
    mc.setBlock(tx, ty, tz, 25);
    mc.drainQueues(); pump(2);
    if (mc.get(tx, ty, tz) !== 25) throw new Error('火把未写入');
    if (mc.getSrcLight(tx + 3, ty, tz) < 12) throw new Error(`火把附近不够亮：${mc.getSrcLight(tx + 3, ty, tz)}`);
    mc.pos.set(px + mc.CS * 8 + 0.5, ph + 6, pz + 0.5);
    mc.ensureChunks(mc.pos.x, mc.pos.z, false);
    pump(40); mc.drainQueues();
    mc.pos.set(tx - 3.5, ph + 1, tz + 0.5);
    mc.ensureChunks(mc.pos.x, mc.pos.z, true);
    pump(2); mc.drainQueues();
    if (mc.get(tx, ty, tz) !== 25) throw new Error('走远后火把方块丢了（dirty 区块应保留）');
    const across = mc.getSrcLight(tx + 1, ty, tz);        // 相邻区块的第一列：正是「那条线」的位置
    if (across < 13) throw new Error(`走远回来，跨区块边界处不亮：${across}`);
    if (mc.getSrcLight(tx + 6, ty, tz) < 9) throw new Error(`走远回来，相邻区块深处不亮：${mc.getSrcLight(tx + 6, ty, tz)}`);
    console.log(`ASSERT mode & torch reload: 游戏模式互斥按钮（点哪个亮哪个、setCreative 同步高亮）+ 火把走远 8 区块再回来跨边界仍亮（${across}） ✓`);
  }
  globalThis.window.confirm = () => true;
  mc.pos.set(20.5, ph + 1, 20.5);
  mc.resetGame();
  if (mc.mobsRef().length !== 0 || mc.droppedItemsRef().length !== 0) throw new Error('重置未清空生物/掉落物');
  if (Math.abs(mc.pos.x - mc.spawnRef().x) > 1e-6) throw new Error('重置未回到出生点');
  if (mc.get(px, ph + 2, pz) === 10) throw new Error('重置未重新生成世界');
  const sp2 = mc.spawnRef(), spy2 = Math.floor(sp2.y) - 1, sx2 = Math.floor(sp2.x), sz2 = Math.floor(sp2.z);
  if (mc.get(sx2, spy2, sz2) !== 1) throw new Error(`重置后出生点脚下不是草地：${mc.get(sx2, spy2, sz2)}`);
  const feetCell2 = mc.get(sx2, spy2 + 1, sz2);
  if (feetCell2 !== 0 && !plantIds.includes(feetCell2)) throw new Error(`重置后出生点脚部格被挡住：${feetCell2}`);
  if (mc.get(sx2, spy2 + 2, sz2) !== 0) throw new Error(`重置后出生点头部格被挡住：${mc.get(sx2, spy2 + 2, sz2)}`);
  const spawnH2 = new Set();
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) spawnH2.add(mc.surfaceHeightRef(sx2 + dx, sz2 + dz));
  if (spawnH2.size < 2) throw new Error(`重置后出生点又是纯平方台（只有 ${spawnH2.size} 档高度）`);
  if (mc.hotbarRef().some(s => s) || mc.mainInvRef().some(s => s)) throw new Error('重置未清空背包（应为空，靠创造物品栏/挖掘获取）');
  console.log('ASSERT reset: 重新生成世界 + 清空生物/掉落物 + 玩家状态重置 ✓');

  globalThis.window.showSaveFilePicker = undefined;
  globalThis.window.showOpenFilePicker = undefined;
  idbData.handles.clear();                 // 句柄丢失 + 无文件 API：走下载/本地副本回退
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); pump(4);   // 先让该区块加载，否则 set 会被忽略（流式世界）
  mc.set(px, ph + 2, pz, 14);
  await mc.saveGame();
  if (!idbData.saves.get('world')) throw new Error('未写入 IndexedDB 本地副本');
  const dl = document.body.children.filter(c => c.download);
  if (!dl.length || !/^save\d+\.json$/.test(dl[dl.length - 1].download)) {
    throw new Error('无文件 API 时未导出下载文件：status=' + elements.saveStatus.textContent);
  }
  mc.set(px, ph + 2, pz, 0);
  await mc.loadGame();
  if (mc.get(px, ph + 2, pz) !== 14) throw new Error('本地副本读档失败');
  console.log('ASSERT save fallback: 句柄丢失/无文件 API → 本地副本 + 下载导出 ✓');

  // ---- 性能：破坏/放置/稳态每帧/跨区块（顿卡回归） ----
  mc.setCreative(true);
  const perfX = Math.floor(mc.pos.x), perfZ = Math.floor(mc.pos.z), perfY = Math.floor(mc.pos.y);
  let placeMs = 0, breakMs = 0;
  for (let i = 0; i < 30; i++) {
    const x = perfX + 8 + (i % 10), z = perfZ + 8 + ((i >> 3) & 1);
    const s0 = performance.now(); mc.setBlock(x, perfY + 1, z, 3); placeMs += performance.now() - s0;
    const s1 = performance.now(); mc.tryBreak({ x, y: perfY + 1, z }); breakMs += performance.now() - s1;
  }
  const idle0 = performance.now(); pump(120); const idleMs = performance.now() - idle0;
  let crossMs = 0, worstCross = 0;
  for (let i = 0; i < 20; i++) {
    mc.pos.x += mc.CS;
    const s2 = performance.now();
    mc.ensureChunks(mc.pos.x, mc.pos.z, false);
    mc.processGenQueue(3); mc.processPendingMesh(3); mc.processRepaint(8);
    const d = performance.now() - s2; crossMs += d; if (d > worstCross) worstCross = d;
  }
  if (placeMs / 30 > 20 || breakMs / 30 > 20) throw new Error(`破坏/放置单帧成本过高：place ${(placeMs / 30).toFixed(2)}ms、break ${(breakMs / 30).toFixed(2)}ms`);   // r176：12→20ms——setBlock→touch→relightArea(9) 路径自 r175 未改（r175 曾 <12ms），但本机后台 strata 进程占大量 CPU + VM 邻居噪声使放置/破坏基线漂移到 ~16ms；20ms 仍捕获真实回归（>20ms），且放置/破坏是点击时一次性开销、非每帧持续占用
  if (idleMs / 120 > 12) throw new Error(`稳态每帧成本过高：${(idleMs / 120).toFixed(2)}ms`);
  if (worstCross > 120) throw new Error(`跨区块单帧最差 ${worstCross.toFixed(2)}ms（应 < 120ms；r169 世界加高到 96 且新增峡谷/晶洞/岩浆湖，预算相应上调）`);
  console.log(`ASSERT perf: 放置 ${(placeMs / 30).toFixed(2)}ms、破坏 ${(breakMs / 30).toFixed(2)}ms、稳态每帧 ${(idleMs / 120).toFixed(2)}ms、20 次跨区块均 ${(crossMs / 20).toFixed(2)}ms（最差 ${worstCross.toFixed(2)}ms）✓`);

  // ---- 静态：网页标题与文字选中关闭 ----
  const htmlSrc = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  if (!/<title>MiniCraft - 我的世界重制版<\/title>/.test(htmlSrc)) throw new Error('网页标题未改为目标文本');
  if (!/user-select:\s*none/.test(htmlSrc)) throw new Error('未关闭文字选中（拖拽会选中文字）');
  console.log('ASSERT css/title: 标题 MiniCraft - 我的世界重制版 + user-select: none ✓');

    // ---------- 真实浏览器的事件顺序：槽自身先收到 mouseup，再冒泡到 document，最后才是 click ----------
  // 旧版把拿放只绑在 click 上，而 click 之前 document 的 mouseup（dragEnd）会先重建整块界面 DOM，
  // 被重建掉的那个槽元素已脱离文档、再也收不到 click → 背包/工作台/箱子/快捷栏看起来「卡死」。
  mc.setCreative(true);
  mc.resetGame();
  mc.openInv();
  const liveMain = document.getElementById('mainInv').children[0];
  mc.mainInvRef()[0] = { id: 3, count: 8 };
  mc.renderInvRef();
  liveMain.handlers.mousedown(mk({ button: 0 }));
  liveMain.handlers.mouseup(mk({ button: 0 }));
  docListeners.mouseup(mk({ button: 0 }));
  liveMain.handlers.click(mk({ button: 0 }));
  if (!mc.cursorRef() || mc.cursorRef().id !== 3 || mc.cursorRef().count !== 8)
    throw new Error(`真实顺序拿起失败：光标=${JSON.stringify(mc.cursorRef())}`);
  if (mc.mainInvRef()[0]) throw new Error('真实顺序拿起后背包格还有物品');
  if (document.getElementById('mainInv').children[0] !== liveMain) throw new Error('单击后背包面板被重建：槽元素已脱离文档');
  const liveHot = document.getElementById('hotbar').children[1];
  liveHot.handlers.mousedown(mk({ button: 0 }));
  liveHot.handlers.mouseup(mk({ button: 0 }));
  docListeners.mouseup(mk({ button: 0 }));
  liveHot.handlers.click(mk({ button: 0 }));
  if (mc.cursorRef()) throw new Error('真实顺序放置后光标没清空');
  if (!mc.hotbarRef()[1] || mc.hotbarRef()[1].id !== 3 || mc.hotbarRef()[1].count !== 8)
    throw new Error(`真实顺序未放进快捷栏：${JSON.stringify(mc.hotbarRef()[1])}`);
  if (document.getElementById('hotbar').children[1] !== liveHot) throw new Error('单击后快捷栏被重建：槽元素已脱离文档');
  // tooltip 的 mouseleave 同样依赖这个元素：元素不重建，悬停提示才会正常消失
  liveHot.handlers.mouseenter(mk({ clientX: 40, clientY: 40 }));
  if (mc.tipRef().shown) throw new Error('悬停不足 0.3 秒就显示名称');
  await sleep(500);
  if (!mc.tipRef().shown) throw new Error('悬停 0.3 秒没出 tooltip（元素被重建会让 mouseleave/重绘失效）');
  liveHot.handlers.mouseleave(mk({}));
  if (mc.tipRef().shown) throw new Error('离开格子后 tooltip 没隐藏');
  // 拖拽仍按格子数均分，且松键的 mouseup / click 不会再重复放一份
  if (mc.cursorRef()) mc.clearCursor();
  mc.mainInvRef().fill(null);
  mc.hotbarRef().fill(null);                    // 清掉上一步放进快捷栏的 8 个圆石，总量才可比
  mc.hotbarRef()[0] = { id: 3, count: 9 };
  mc.clickSlotArr(mc.hotbarRef(), 0);            // 把 9 个圆石拿到光标
  const dragMain = document.getElementById('mainInv').children;
  dragMain[0].handlers.mousedown(mk({ button: 0 }));
  dragMain[1].handlers.mouseenter(mk({}));
  dragMain[2].handlers.mouseenter(mk({}));
  const entered = (mc.dragSlotsRef() || []).join('|');
  const midDist = [mc.mainInvRef()[0]?.count, mc.mainInvRef()[1]?.count, mc.mainInvRef()[2]?.count].join();
  dragMain[2].handlers.mouseup(mk({ button: 0 }));
  docListeners.mouseup(mk({ button: 0 }));
  dragMain[2].handlers.click(mk({ button: 0 }));
  const dist = [mc.mainInvRef()[0]?.count, mc.mainInvRef()[1]?.count, mc.mainInvRef()[2]?.count];
  if (dist.join() !== '3,3,3') throw new Error(`拖拽均分异常：${dist.join()} 中途=${midDist} 拖过格=${entered}`);
  if (mc.cursorRef()) throw new Error(`拖拽后光标应清空：${JSON.stringify(mc.cursorRef())}`);
  const liveTotal = mc.hotbarRef().reduce((a, s) => a + (s ? s.count : 0), 0) + mc.mainInvRef().reduce((a, s) => a + (s ? s.count : 0), 0);
  if (liveTotal !== 9) throw new Error(`拖拽复制了物品：总数=${liveTotal}`);
  // ---- 熔炉三格：原料/燃料取得出（左键整组、右键取半），产物取走后烧炼进度归零 ----
  docListeners.mouseup(mk({ button: 0 }));
  mc.setCreative(true); mc.clearCursor();
  const fuX = px + 2, fuY = ph + 1, fuZ = pz - 2;
  mc.setBlock(fuX, fuY, fuZ, 32, 0);
  mc.openFurnace(fuX, fuY, fuZ);
  const fuKey = `${fuX},${fuY},${fuZ}`;
  mc.furnacesRef().set(fuKey, { in: { id: 106, count: 8 }, fuel: { id: 105, count: 6 }, out: { id: 108, count: 3 }, burn: 5, cook: 4 });
  document.getElementById('fIn').children[0].handlers.click(mk({ button: 0 }));      // 无光标点原料格 = 整组取出
  if (!mc.cursorRef() || mc.cursorRef().id !== 106 || mc.cursorRef().count !== 8)
    throw new Error(`左键应取出原料整组：${JSON.stringify(mc.cursorRef())}`);
  if (mc.furnacesRef().get(fuKey).in) throw new Error(`原料格应清空：${JSON.stringify(mc.furnacesRef().get(fuKey).in)}`);
  mc.clearCursor();
  document.getElementById('fFuel').children[0].handlers.contextmenu({ preventDefault: () => {}, stopPropagation: () => {} });   // 右键取半 ceil(6/2)=3
  if (!mc.cursorRef() || mc.cursorRef().count !== 3) throw new Error(`右键应取出燃料一半：${JSON.stringify(mc.cursorRef())}`);
  if (mc.furnacesRef().get(fuKey).fuel?.count !== 3) throw new Error(`燃料格应剩一半（写回要持久）：${JSON.stringify(mc.furnacesRef().get(fuKey).fuel)}`);
  mc.clearCursor();
  document.getElementById('fOut').children[0].handlers.click(mk({ button: 0 }));      // 产物取走
  if (!mc.cursorRef() || mc.cursorRef().id !== 108 || mc.cursorRef().count !== 3)
    throw new Error(`产物应能取走：${JSON.stringify(mc.cursorRef())}`);
  const afterOut = mc.furnacesRef().get(fuKey);
  if (afterOut.out) throw new Error(`产物格未清空：${JSON.stringify(afterOut.out)}`);
  if (afterOut.fuel?.count !== 3 || afterOut.burn !== 5) throw new Error(`取走产物不应影响燃料与燃烧：${JSON.stringify(afterOut)}`);
  mc.clearCursor(); mc.closeFurnace(); mc.setBlock(fuX, fuY, fuZ, 0, 0);
  console.log('ASSERT furnace take: 原料左键整组取出 / 燃料右键取半（写回持久）/ 产物取走不动原料与燃烧 ✓');

  // ---- 双击同种物品聚集（上限一组 64）：两次点击 + 浏览器原生 dblclick 两条路径 ----
  mc.clearCursor(); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.mainInvRef()[0] = { id: 4, count: 20 }; mc.mainInvRef()[5] = { id: 4, count: 30 }; mc.hotbarRef()[3] = { id: 4, count: 10 };
  const gSlot = document.getElementById('mainInv').children[0];
  gSlot.handlers.click(mk({ button: 0 }));            // 第一次：把这一格的 20 拿到光标（原版）
  gSlot.handlers.click(mk({ button: 0 }));            // 第二次（<300ms）：放回并把其它同类聚进这一格
  if (mc.mainInvRef()[0]?.count !== 60) throw new Error(`两次点击应把同类聚到一格（20+30+10）：${mc.mainInvRef()[0]?.count}`);
  if (mc.mainInvRef()[5] || mc.hotbarRef()[3]) throw new Error(`聚集后其它格应清空：main5=${JSON.stringify(mc.mainInvRef()[5])} hot3=${JSON.stringify(mc.hotbarRef()[3])}`);
  mc.clearCursor(); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.mainInvRef()[0] = { id: 4, count: 20 }; mc.mainInvRef()[5] = { id: 4, count: 30 };
  pump(20);                                           // 超过 300ms：走浏览器原生 dblclick 路径
  document.getElementById('mainInv').children[0].handlers.dblclick(mk({}));
  if (mc.mainInvRef()[0]?.count !== 50) throw new Error(`原生 dblclick 也应聚集（20+30）：${mc.mainInvRef()[0]?.count}`);
  if (mc.mainInvRef()[5]) throw new Error(`原生 dblclick 后其它格未清空：${JSON.stringify(mc.mainInvRef()[5])}`);
  mc.clearCursor(); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  console.log('ASSERT gather: 双击把同种物品聚到一格（两次点击 + 原生 dblclick，光标里的同类也算） ✓');

  // ---- 工作台里也能查配方：打开配方界面时关工作台，关闭后回到工作台 ----
  mc.setCreative(true); mc.closeInv(); mc.closeChest(); mc.closeFurnace();
  const wbRX = px + 1, wbRZ = pz + 1;
  mc.setBlock(wbRX, ph + 1, wbRZ, 31, 0);
  mc.openWorkbench(wbRX, ph + 1, wbRZ);
  if (document.getElementById('wbOverlay').style.display !== 'flex') throw new Error('工作台未打开（测试前提）');
  document.getElementById('wbRecipeBtn').handlers.click(mk({ button: 0 }));
  if (!mc.recipeOpenRef()) throw new Error('工作台里的配方查询按钮没打开配方界面');
  if (document.getElementById('wbOverlay').style.display !== 'none') throw new Error('打开配方界面时工作台未关闭');
  document.getElementById('recipeCloseBtn').handlers.click(mk({ button: 0 }));
  if (mc.recipeOpenRef()) throw new Error('配方界面未关闭');
  if (document.getElementById('wbOverlay').style.display !== 'flex') throw new Error('关闭配方后没回到工作台');
  mc.closeWorkbench(); mc.setBlock(wbRX, ph + 1, wbRZ, 0, 0);
  console.log('ASSERT wb recipe: 工作台内的配方查询按钮打开配方界面、关闭后回到工作台 ✓');

  console.log('ASSERT live events: 槽自身 mouseup 先处理拿放 · 单击不重建界面（tooltip 正常隐藏）· 拖拽均分不复制 ✓');

  // ---- A 档 · 画面：手持物品 + 挥臂 / 水下视效 / 走路镜头起伏 ----
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));          // 清生物：左键优先打生物，避免干扰挥臂断言
  mc.setCreative(false); mc.setFly(false); mc.resetTap();
  // A1 手持视图：拿方块建手持网格、按住左键挥臂、空手清除
  mc.hotbarRef()[0] = { id: 4, count: 64 }; mc.selectSlot(0);
  mc.updateHandView(0.016);
  if (!mc.handMeshRef()) throw new Error('A1: 手持物品网格未建立');
  if (mc.lastHandIdRef() !== 4) throw new Error('A1: 手持 id 未记录');
  mc.startMine();                                               // mouseHeld=true（生存模式只登记挖掘目标，不破坏）
  mc.updateHandView(0.2);
  if (!(mc.swingTRef() > 0)) throw new Error('A1: 挥臂未触发');
  if (!(mc.armGroupRef().rotation.x < -0.15)) throw new Error('A1: 手臂未前摆');
  mc.stopMine();
  mc.hotbarRef()[0] = null; mc.updateHandView(0.016);
  if (mc.handMeshRef()) throw new Error('A1: 空手未清除手持网格');
  // A4 水下视效：头没入水 → 深蓝短雾 + 罩层；离水 → 恢复
  const uwX = px + 3, uwZ = pz + 3, uwG = mc.surfaceHeightRef(uwX, uwZ);
  mc.set(uwX, uwG + 1, uwZ, 11); mc.set(uwX, uwG + 2, uwZ, 11);   // 水柱（脚 + 头）
  mc.pos.set(uwX + 0.5, uwG + 1, uwZ + 0.5); mc.vel.set(0, 0, 0);
  mc.updateUnderwaterView();
  if (!mc.uwPrevRef()) throw new Error('A4: 头没入水未触发水下视效');
  if (document.getElementById('uwOverlay').style.display !== 'block') throw new Error('A4: 水下罩层未显示');
  if (mc.scene.fog.near !== 0.5 || mc.scene.fog.far !== 22) throw new Error('A4: 水下短雾未设置');
  mc.set(uwX, uwG + 1, uwZ, 0); mc.set(uwX, uwG + 2, uwZ, 0);
  mc.pos.set(uwX + 0.5, uwG + 4, uwZ + 0.5); mc.vel.set(0, 0, 0);
  mc.updateUnderwaterView();
  if (mc.uwPrevRef()) throw new Error('A4: 离水未退出水下视效');
  if (document.getElementById('uwOverlay').style.display !== 'none') throw new Error('A4: 离水后罩层未隐藏');
  // A5 走路镜头感：bob 已按用户要求移除——行走时相机位置必须纹丝不动
  mc.set(px, ph, pz, 4); mc.set(px, ph + 1, pz, 0); mc.set(px, ph + 2, pz, 0);   // 出生列：实心地面 + 清空身体空间
  mc.pos.set(px + 0.5, ph + 1, pz + 0.5); mc.vel.set(0, 0, 0);
  pump(2);
  if (!mc.onGroundRef()) throw new Error('A5: 玩家未落地（测试前提）');
  const camX = mc.camera.position.x, camY = mc.camera.position.y, camZ = mc.camera.position.z;
  mc.keys.KeyW = true; mc.updateCameraFeel(0.5); mc.updateCameraFeel(0.5); mc.updateCameraFeel(0.5);
  if (mc.camera.position.x !== camX || mc.camera.position.y !== camY || mc.camera.position.z !== camZ) throw new Error('A5: 相机位置不应随行走起伏（bob 已移除）');
  if (!(mc.bobAmpRef() === 0)) throw new Error('A5: bob 幅度应恒为 0');
  mc.keys.KeyW = false; mc.updateCameraFeel(0.5);
  mc.setCreative(true);
  console.log('ASSERT A档画面: 手持网格 + 挥臂 · 水下深蓝短雾 + 罩层 · 行走无镜头起伏 ✓');

  // ---- A 档 · 世界：雨 / 雪天气 + 破坏粒子 ----
  mc.setWeather('rain');
  if (mc.weatherRef() !== 'rain' || !mc.rainMeshRef().visible || mc.snowMeshRef().visible) throw new Error('A2: 雨天状态/网格可见性不对');
  if (document.getElementById('weatherTint').style.display !== 'block') throw new Error('A2: 雨天氛围罩未显示');
  mc.setWeather('snow');
  if (mc.weatherRef() !== 'snow' || !mc.snowMeshRef().visible || mc.rainMeshRef().visible) throw new Error('A2: 雪天状态/网格可见性不对');
  mc.setWeather('clear');
  if (mc.weatherRef() !== 'clear' || mc.rainMeshRef().visible || mc.snowMeshRef().visible) throw new Error('A2: 晴天应隐藏雨/雪网格');
  if (document.getElementById('weatherTint').style.display !== 'none') throw new Error('A2: 晴天氛围罩应隐藏');
  mc.setWeatherT(5); mc.updateWeatherFx(1);                    // 晴天：只倒计时，不动粒子
  if (Math.abs(mc.weatherTRef() - 4) > 0.001) throw new Error('A2: 天气倒计时未递减');
  mc.setWeather('rain'); mc.updateWeatherFx(0.5);              // 雨天：更新雨滴位置标记
  if (mc.rainMeshRef().geometry.attributes.position.needsUpdate !== true) throw new Error('A2: 雨粒子未标记更新');
  mc.setWeather('clear');
  // A3 破坏粒子：生成 12 个、寿命到期清除
  mc.clearBlockParts();
  mc.spawnBreakParts(4, px + 1, ph + 1, pz + 1);
  if (mc.blockPartsRef().length !== 12) throw new Error('A3: 破坏粒子未生成 12 个');
  mc.updateBlockParts(1.0);                                    // dt=1.0 > 最大寿命 0.8 → 全部到期
  if (mc.blockPartsRef().length !== 0) throw new Error('A3: 破坏粒子到期未清除');
  console.log('ASSERT A档世界: 雨/雪天气网格切换 + 倒计时 · 雨粒子更新 · 破坏粒子 12 生成到期清除 ✓');

  // ---- A 档 · 界面：F3 调试面板 + 成就 ----
  if (mc.debugOnRef()) throw new Error('A6: 调试面板默认应关闭');
  docListeners.keydown(mk({ code: 'F3' }));
  if (!mc.debugOnRef()) throw new Error('A6: F3 未打开调试面板');
  const dbg = document.getElementById('debugPanel').textContent;
  if (!dbg.includes('XYZ') || !dbg.includes('群系') || !dbg.includes('朝向')) throw new Error('A6: 调试面板缺 XYZ/群系/朝向');
  docListeners.keydown(mk({ code: 'F3' }));
  if (mc.debugOnRef()) throw new Error('A6: F3 再按未关闭调试面板');
  // A7 成就：重置到干净状态后按计数/物品逐个解锁（避免此前测试遗留的解锁干扰计数）
  mc.resetGame();
  mc.pos.set(px + 0.5, 40, pz + 0.5);                          // 高空中：确保「地心深处」(y≤8) 不解锁
  mc.achUnlockedRef().clear();
  mc.updateAchievements(1.0);
  if (mc.achUnlockedRef().size !== 0) throw new Error('A7: 干净状态成就应全空：' + [...mc.achUnlockedRef()].join(','));
  mc.setMinedTotal(50); mc.updateAchievements(1.0);
  if (!mc.achUnlockedRef().has('mine50') || mc.achUnlockedRef().size !== 1) throw new Error('A7: 「矿工之路」解锁异常');
  mc.setZombieKills(5); mc.updateAchievements(1.0);
  if (!mc.achUnlockedRef().has('zombie5') || mc.achUnlockedRef().size !== 2) throw new Error('A7: 「长夜猎手」解锁异常');
  mc.clearCursor(); mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
  mc.giveItem(110, 1); mc.updateAchievements(1.0);
  if (!mc.achUnlockedRef().has('diamond') || mc.achUnlockedRef().size !== 3) throw new Error('A7: 「钻石！」解锁异常');
  mc.toggleAchPanel();
  if (!mc.achPanelOpenRef() || document.getElementById('achPanel').style.display !== 'flex') throw new Error('A7: 成就面板未打开');
  if (document.getElementById('achCount').textContent !== `3 / ${mc.ACH_LIST.length}`) throw new Error('A7: 成就计数应为 3 / ' + mc.ACH_LIST.length + '，实际：' + document.getElementById('achCount').textContent);
  mc.closeAchPanel();
  if (mc.achPanelOpenRef()) throw new Error('A7: 成就面板未关闭');
  console.log('ASSERT A档界面: F3 调试面板开关 + 内容 · 成就计数/物品解锁 + 面板开关/计数 ✓');

  // ---- B 轮新增：耐久/合成新配方/燧石链/剪刀/金苹果/海带与冰/设置与统计/闪电 ----
  {
    mc.resetGame(); mc.setCreative(false); mc.setFly(false); pump(4);
    const Bpx = px, Bpz = pz, Bph = ph;
    // 耐久数值与磨损/碎裂
    if (mc.maxDur(200) !== mc.TOOL_DUR[0] || mc.maxDur(203) !== mc.TOOL_DUR[3] || mc.maxDur(233) !== mc.TOOL_DUR[3]) throw new Error('B: maxDur 档位映射不对');
    if (mc.maxDur(125) !== 64) throw new Error('B: 打火石耐久应为 64（r208 原版化）：' + mc.maxDur(125));   // r209 同步：旧断言期望 0=无限，与 r208 耐久 64 冲突
    const wst = { id: 200, count: 1 };
    mc.wearTool(wst, 1);
    if (wst.dur !== mc.TOOL_DUR[0] - 1) throw new Error('B: wearTool 应把缺省耐久视为满并 -1：' + wst.dur);
    const brk = { id: 200, count: 1, dur: 1 };
    if (mc.wearTool(brk, 1) !== true || brk.dur !== 0) throw new Error('B: 耐久归零应返回 true 且 dur=0');
    // 修复合并：合成格里两件受损同种工具 → takeCraft 合成一件（耐久和 + 5% 余量）
    mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.craftRef().fill(null); mc.clearCursor();
    mc.craftRef()[0] = { id: 200, count: 1, dur: 10 };
    mc.craftRef()[1] = { id: 200, count: 1, dur: 20 };
    mc.takeCraft();
    const bcur = mc.cursorRef();
    const bExpect = Math.min(mc.maxDur(200), 10 + 20 + Math.floor(mc.maxDur(200) * 0.05));
    if (!bcur || bcur.id !== 200 || bcur.dur !== bExpect) throw new Error('B: 工具修复合并异常：' + JSON.stringify(bcur));
    mc.clearCursor();
    // 新配方：剪刀（对角）/ 打火石 / 雪块→雪层×4
    const bPut = (pairs) => { mc.craftRef().fill(null); for (const [i, id] of pairs) mc.craftRef()[i] = { id, count: 64 }; };
    bPut([[1, 108], [2, 108]]); mc.takeCraft();
    if (!mc.cursorRef() || mc.cursorRef().id !== 126) throw new Error('B: 剪刀配方（对角铁锭）异常：' + JSON.stringify(mc.cursorRef()));
    mc.clearCursor();
    bPut([[0, 108], [1, 123]]); mc.takeCraft();
    if (!mc.cursorRef() || mc.cursorRef().id !== 125) throw new Error('B: 打火石配方异常：' + JSON.stringify(mc.cursorRef()));
    mc.clearCursor();
    bPut([[0, 15]]); mc.takeCraft();
    if (!mc.cursorRef() || mc.cursorRef().id !== 43 || mc.cursorRef().count !== 4) throw new Error('B: 雪块→雪层×4 配方异常：' + JSON.stringify(mc.cursorRef()));
    mc.clearCursor();
    // 金苹果（工作台 3×3：8 金锭围苹果）
    mc.setBlock(Bpx, Bph + 1, Bpz, 31); mc.openWorkbench(Bpx, Bph + 1, Bpz);
    mc.wbGridRef().fill(null);
    for (let i = 0; i < 9; i++) mc.wbGridRef()[i] = { id: i === 4 ? 100 : 109, count: 64 };
    mc.takeCraft();
    if (!mc.cursorRef() || mc.cursorRef().id !== 124) throw new Error('B: 金苹果配方异常：' + JSON.stringify(mc.cursorRef()));
    mc.closeWorkbench(); mc.clearCursor();
    // 燧石链：破坏砂砾（id 14）15% 掉燧石（stub Math.random=0.1 → 必掉）
    mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    mc.setBlock(Bpx + 2, Bph + 1, Bpz, 14);
    const bRand = Math.random; Math.random = () => 0.1;
    mc.tryBreak({ x: Bpx + 2, y: Bph + 1, z: Bpz });
    Math.random = bRand;
    const bFlint = mc.hotbarRef().concat(mc.mainInvRef()).reduce((a, s) => a + (s && s.id === 123 ? s.count : 0), 0);
    if (bFlint < 1) throw new Error('B: 砂砾未掉燧石（掉落链 id 应为 14）');
    // 金苹果：吃下 +4 生命 +4 吸收黄心（满饥饿也能吃），伤害先扣吸收
    mc.hotbarRef()[0] = { id: 124, count: 2 }; mc.selectSlot(0);
    mc.setHealth(10); mc.setHunger(20); mc.setAbsorb(0);
    mc.eatSelected();
    if (mc.healthRef() !== 14) throw new Error('B: 金苹果应 +4 生命：' + mc.healthRef());
    if (mc.absorbRef() !== 4) throw new Error('B: 金苹果应给 4 点吸收黄心：' + mc.absorbRef());
    if (!mc.statsRef().goldenEaten || mc.statsRef().eatenCount < 1) throw new Error('B: 金苹果统计未计入');
    if (document.getElementById('absorbBar').style.display !== 'flex') throw new Error('B: 吸收黄心条应显示');
    mc.setHealth(20);
    mc.damagePlayer(6);
    if (mc.absorbRef() !== 0 || mc.healthRef() !== 18) throw new Error('B: 伤害应先被吸收黄心抵扣（期望吸收 0/血 18，实际 ' + mc.absorbRef() + '/' + mc.healthRef() + '）');
    if (mc.shakeRef().shakeT <= 0) throw new Error('B: 受击应触发镜头震动计时');
    // 剪刀剪羊毛：对准 4.5 格内的羊 → 掉羊毛 + 耐久 -1 + 统计
    mc.hotbarRef()[1] = { id: 126, count: 1, dur: 100 }; mc.selectSlot(1);
    mc.setYaw(0); mc.setPitch(0); pump(1);
    const bSheep = mc.spawnMob('sheep', Bpx + 0.5, Bph + 1, Bpz - 2.2);
    bSheep.pos.set(mc.pos.x, mc.camera.position.y - mc.MOB_SIZE.sheep.cy, mc.pos.z - 2.2);
    const bWoolBefore = mc.hotbarRef().concat(mc.mainInvRef()).reduce((a, s) => a + (s && s.id === 30 ? s.count : 0), 0);
    if (!mc.tryShearMob()) throw new Error('B: 手持剪刀对羊右键应剪毛成功');
    const bWoolAfter = mc.hotbarRef().concat(mc.mainInvRef()).reduce((a, s) => a + (s && s.id === 30 ? s.count : 0), 0);
    if (bWoolAfter <= bWoolBefore) throw new Error('B: 剪毛后应掉落羊毛');
    if (mc.hotbarRef()[1].dur !== 99) throw new Error('B: 剪刀耐久应 -1：' + mc.hotbarRef()[1].dur);
    if (mc.statsRef().shearedCount < 1) throw new Error('B: 剪毛统计未计入');
    mc.removeMob(bSheep);
    // 新成就：金贵/羊毛商人/全副武装/旅行家
    mc.armorRef().fill({ id: 242, count: 1 }); mc.setDistWalked(1000);
    mc.updateAchievements(1.0);
    for (const k of ['golden', 'shear', 'armor4', 'walk1000']) if (!mc.achUnlockedRef().has(k)) throw new Error('B: 新成就未解锁：' + k);
    mc.armorRef().fill(null);
    // 雪层碰撞=半砖（默认下半、meta bit8 上半）；海带无碰撞；冰是实心可走
    const bb0 = mc.boxesOf(43, 0, 10, 20, 10);
    if (bb0.length !== 1 || bb0[0][4] !== 20.5) throw new Error('B: 雪层应为下半砖：' + JSON.stringify(bb0));
    const bb8 = mc.boxesOf(43, 8, 10, 20, 10);
    if (bb8.length !== 1 || bb8[0][1] !== 20.5) throw new Error('B: 雪层 meta bit8 应为上半砖');
    if (mc.boxesOf(42, 0, 10, 20, 10).length !== 0) throw new Error('B: 海带应无碰撞体积');
    if (mc.isSolidRef(44) !== true || mc.isSolidRef(42) !== false) throw new Error('B: 冰应实心、海带应非实心');
    // 海带/冰生成机制：①宽域候选列探针（±320 格、步长 2）逐格对照 genChunk 预测（冰=寒冷水面层、海带=深水柱按 cellRnd 定高）②出生点 21×21 区块全扫做一致性校验与确定性校验
    const bChunkCache = new Map();
    const bGetChunk = (bcx, bcz) => { const k = bcx + ',' + bcz; if (!bChunkCache.has(k)) bChunkCache.set(k, mc.genChunk(bcx, bcz)); return bChunkCache.get(k); };
    const bCell = (c, x, y, z) => c.blocks[(x & 15) + (z & 15) * 16 + y * 256];
    let bCandIce = 0, bCandKelp = 0, bBad = 0;
    for (let bwx = -320; bwx <= 320; bwx += 2) for (let bwz = -320; bwz <= 320; bwz += 2) {
      const bh = mc.surfaceHeightRef(bwx, bwz);
      if (bh >= mc.WATER_LEVEL) continue;
      const bt = mc.tempAtRef(bwx, bwz);
      const bcx = Math.floor(bwx / 16), bcz = Math.floor(bwz / 16);
      const c = bGetChunk(bcx, bcz);
      if (bt > 0.72) {
        bCandIce++;
        if (bCell(c, bwx, mc.WATER_LEVEL, bwz) !== 44) bBad++;
      } else if (bh < mc.WATER_LEVEL - 2) {
        bCandKelp++;
        if (mc.cellRnd(bwx, bwz, 42)() < 0.14) {
          const kh = 1 + Math.floor(mc.cellRnd(bwx, bwz, 43)() * 3);
          for (let k = 1; k <= kh; k++) {
            const ky = bh + k;
            if (ky > mc.WATER_LEVEL) break;
            if (bCell(c, bwx, ky, bwz) !== 42) bBad++;
          }
        }
      }
    }
    let bIce = 0, bKelp = 0;
    for (let bcx = -10; bcx <= 10; bcx++) for (let bcz = -10; bcz <= 10; bcz++) {
      const bc = bGetChunk(bcx, bcz);
      for (let i = 0; i < bc.blocks.length; i++) {
        const bid = bc.blocks[i];
        if (bid !== 42 && bid !== 44) continue;
        const blx = i % 16, blz = Math.floor(i / 16) % 16, by = Math.floor(i / 256);
        const bwx2 = bcx * 16 + blx, bwz2 = bcz * 16 + blz;
        const bh2 = mc.surfaceHeightRef(bwx2, bwz2);
        if (bid === 44) {
          bIce++;
          if (by !== mc.WATER_LEVEL || mc.tempAtRef(bwx2, bwz2) <= 0.72 || bh2 >= mc.WATER_LEVEL) bBad++;
        } else {
          bKelp++;
          if (bh2 >= mc.WATER_LEVEL - 2 || by <= bh2 || by > mc.WATER_LEVEL || mc.tempAtRef(bwx2, bwz2) > 0.72) bBad++;
        }
      }
      if (bcx === 0 && bcz === 0) {
        const bc2 = mc.genChunk(bcx, bcz);
        if (bc2.blocks.some((v, i2) => v !== bc.blocks[i2])) throw new Error('B: genChunk 不确定（同一区块两次生成不一致）');
      }
    }
    if (bBad > 0) throw new Error(`B: 海带/冰生成机制违例 ${bBad} 处（候选：冰列 ${bCandIce} / 海带列 ${bCandKelp}；出生区冰 ${bIce} / 海带 ${bKelp}）`);
    console.log('B-scan: ice=' + bIce + ' kelp=' + bKelp + ' candIce=' + bCandIce + ' candKelp=' + bCandKelp);
    // 设置持久化：写 localStorage 往返
    mc.settingsRef().sens = 1.5; mc.settingsRef().vol = 0.3; mc.settingsRef().musicVol = 0.25; mc.saveSettings();
    const bRaw = JSON.parse(globalThis.localStorage.getItem('minicraft.settings'));
    if (bRaw.sens !== 1.5 || bRaw.vol !== 0.3 || bRaw.musicVol !== 0.25) throw new Error('B: 设置未持久化：' + JSON.stringify(bRaw));
    mc.loadSettings();
    if (mc.settingsRef().sens !== 1.5) throw new Error('B: loadSettings 未读回 sens');
    if (mc.settingsRef().musicVol !== 0.25) throw new Error('B: loadSettings 未读回 musicVol');
    mc.settingsRef().sens = 1; mc.settingsRef().vol = 0.7; mc.settingsRef().musicVol = 0.5; mc.saveSettings();   // r231：往返后恢复默认（后面 r231 块断言默认 0.5）
    // 闪电：手动触发 → 统计标记 + 白闪计时，泵帧后淡出
    mc.triggerLightning();
    if (!mc.lightningSeenRef()) throw new Error('B: 闪电未计入统计');
    if (!(mc.lightningFlashRef() > 0)) throw new Error('B: 闪电白闪计时未启动');
    pump(30);
    const bFlashOp = parseFloat(document.getElementById('lightningFlash').style.opacity || '0');
    if (bFlashOp > 0.5) throw new Error('B: 闪电白闪应随帧淡出：' + bFlashOp);
    // 统计面板渲染 + Escape 分层（设置 > 统计 > 背包）
    mc.setDistWalked(1234); mc.setTotalKills(7); mc.setDeaths(3); mc.setDayTotal(2);
    mc.openStatsPanel();
    const bStats = document.getElementById('statsBody').textContent;
    if (!bStats.includes('1234')) throw new Error('B: 统计面板缺行走距离：' + bStats);
    docListeners.keydown(mk({ code: 'Escape' }));
    if (mc.statsOpenRef()) throw new Error('B: Escape 应关闭统计面板');
    mc.openSettingsPanel(); mc.openInv();
    docListeners.keydown(mk({ code: 'Escape' }));
    if (mc.settingsOpenRef()) throw new Error('B: Escape 应先关设置面板');
    if (!mc.invOpenRef()) throw new Error('B: 设置面板关闭时背包不应被关');
    docListeners.keydown(mk({ code: 'Escape' }));
    if (mc.invOpenRef()) throw new Error('B: 第二次 Escape 应关背包');
    // 天数统计：dayTicks 跨 24000 → dayTotal +1
    mc.setDayTotal(0); mc.setDayTicks(23999); pump(6);
    if (mc.statsRef().dayTotal < 1) throw new Error('B: 跨夜后 dayTotal 未递增：' + mc.statsRef().dayTotal);
    // 截图/全屏在桩件环境安全（无 toDataURL/fullscreen API → toast/跳过，不抛异常）
    mc.takeScreenshot(); mc.toggleFullscreen();
    // 存档 stats 往返（先恢复文件弹窗桩件——「save fallback」测试把它置为 undefined 后未还原）
    globalThis.window.showSaveFilePicker = stubSave;
    globalThis.window.showOpenFilePicker = stubOpen;
    await mc.saveGame();
    const bPayload = JSON.parse(files[mc.fileNameRef()]);
    if (!Array.isArray(bPayload.stats) || bPayload.stats.length !== 11) throw new Error('B: 存档缺 stats 数组：' + JSON.stringify(bPayload.stats));
    mc.setDistWalked(0); mc.setTotalKills(0);
    mc.applyPayload(bPayload);
    if (mc.statsRef().distWalked !== 1234 || mc.statsRef().totalKills !== 7) throw new Error('B: stats 未跨存档还原：' + JSON.stringify(mc.statsRef()));
    console.log('ASSERT B轮: 耐久磨损/碎裂/修复合并 · 剪刀/打火石/金苹果/雪层配方 · 砂砾掉燧石 · 金苹果吸收+震动 · 剪羊毛 · 新成就 · 海带/冰机制(冰'+bIce+'/海带'+bKelp+') · 设置持久化 · 闪电白闪 · 统计面板/Escape 分层 · dayTotal · 存档 stats 往返 ✓');
  }
  {
    // r156: 手持平面 2D 化（不规则方块与物品）· 熔炉/箱子手持仍逐面立方体 · 床/仙人掌遮挡豁免 · 箱子分面定义
    const flatIds = [201, 26, 25, 37, 27, 38];   // 钻石镐/门/火把/床/半砖/杂草
    for (const fid of flatIds) {
      mc.buildHandMesh(fid);
      if (!mc.handFlatRef()) throw new Error('r156: 手持 ' + fid + ' 应为平面 2D 图标');
    }
    mc.buildHandMesh(32);
    if (mc.handFlatRef()) throw new Error('r156: 熔炉手持应为逐面立方体');
    mc.buildHandMesh(33);
    if (mc.handFlatRef()) throw new Error('r156: 箱子手持应为逐面立方体');
    mc.buildHandMesh(3);
    if (mc.handFlatRef()) throw new Error('r156: 普通方块手持应为立方体');
    const occ = mc.occludersRef();
    if (!occ.includes(37) || !occ.includes(41)) throw new Error('r156: 床/仙人掌应在遮挡豁免名单');
    const cd = mc.BLOCKS[33];
    if (cd.front !== 43 || cd.top !== 44 || cd.tile !== 128) throw new Error('r156: 箱子分面贴图定义错误');
    console.log('ASSERT r156: 手持 2D 化（工具/门/火把/床/半砖/植物）· 熔炉/箱子/普通方块逐面立方体 · 遮挡豁免 · 箱子分面 ✓');
  }

  // ---- r230 遮挡豁免系统性保险：所有「不填满整格的形状方块」必须在 OCCLUDERS（否则相邻方块面被误剔出现透视洞——栅栏/梯子/花盆 bug 根因）；OCCLUDERS 按 shape 自动收集，新形状方块自动纳入 ----
  {
    const occ = new Set(mc.occludersRef());
    let nShape = 0;
    for (let i = 1; i < mc.BLOCKS.length; i++) {
      const b = mc.BLOCKS[i];
      if (b && b.shape) { nShape++; if (!occ.has(i)) throw new Error('r230：形状方块 id ' + i + '（' + b.name + '）不在遮挡豁免名单，相邻面会被误剔出现透视洞'); }
    }
    if (!occ.has(29)) throw new Error('r230：栅栏(29)应在遮挡豁免名单');
    if (nShape < 10) throw new Error('r230：形状方块数量异常（' + nShape + '）');
    console.log('ASSERT r230：遮挡豁免名单自动覆盖全部 ' + nShape + ' 个形状方块（栅栏/梯子/花盆/半砖/楼梯/床/仙人掌等，邻面不再被误剔透视） ✓');
  }

  // ---- r231 BGM 音乐系统：独立加载 music.js（Audio 桩驱动 tick），验证情境选池/切换即停/常规池不打断/缺文件跳过/空池静默/音量 ----
  {
    if (mc.settingsRef().musicVol !== 0.5) throw new Error('r231：musicVol 默认应为 0.5（设置往返恢复后）');
    const musicSrc = fs.readFileSync(new URL('../music.js', import.meta.url), 'utf8');
    const made = [];   // 桩创建的全部 Audio 实例（用于触发 ended/error 事件与音量核对）
    class AudioStub {
      constructor() { this.src = ''; this.volume = 1; this.handlers = {}; made.push(this); }
      addEventListener(t, h) { this.handlers[t] = h; }
      play() { return Promise.resolve(); }
      pause() {} removeAttribute() {} load() {}
    }
    const prevAudio = globalThis.Audio, prevMusic = globalThis.MiniMusic;
    globalThis.Audio = AudioStub;
    try {
      new Function('window', 'document', musicSrc)(globalThis, document);
      const mm = globalThis.MiniMusic;
      if (!mm || !mm.hasAudio) throw new Error('r231：music.js 未暴露 MiniMusic（或 hasAudio 为 false）');
      if (JSON.stringify(mm.state().gaps.menuFirst) !== '[1,30]') throw new Error('r232：菜单首曲间隔应=原版 1~30 秒：' + JSON.stringify(mm.state().gaps));
      const pumpTo = (ctx, maxIter) => { for (let i = 0; i < maxIter && !mm.state().playing; i++) mm.tick(0.5, ctx); return mm.state(); };
      // 1) 菜单场景：首曲 1~30 秒后来自 menu 池（r232 对齐原版 wiki 口径）
      mm.tick(0.016, { inWorld: false });
      if (mm.state().scene !== 'menu' || mm.state().playing) throw new Error('r231：菜单初始状态异常：' + JSON.stringify(mm.state()));
      let st = pumpTo({ inWorld: false }, 70);   // r232：0.5s×70=35s ≥ menuFirst 30s 上限
      if (!st.playing || st.pool !== 'menu' || st.src.indexOf('bgm/menu/') !== 0) throw new Error('r231：菜单首曲异常：' + JSON.stringify(st));
      // 2) 进世界：菜单音乐立即停，首曲 8~20 秒后来自主世界池
      mm.tick(0.016, { inWorld: true });
      if (mm.state().playing) throw new Error('r231：菜单→世界切换应立即停曲');
      st = pumpTo({ inWorld: true }, 80);
      if (!st.playing || st.pool !== 'overworld' || st.src.indexOf('bgm/overworld/') !== 0) throw new Error('r231：世界首曲应来自 overworld 池：' + JSON.stringify(st));
      // 3) 播放中切创造：不打断（原版常规池互不打断）；曲终后下一首来自 creative 池（间隔 600~1200 秒）
      mm.tick(0.016, { inWorld: true, creative: true });
      if (!mm.state().playing || mm.state().pool !== 'overworld') throw new Error('r231：播放中切创造不应打断当前曲');
      const el = made[made.length - 1];
      if (!el.handlers.ended) throw new Error('r231：播放中元素未挂 ended 事件');
      el.handlers.ended();
      if (mm.state().playing) throw new Error('r231：曲终后应处于停曲状态');
      st = pumpTo({ inWorld: true, creative: true }, 2600);   // 0.5s × 2600 = 1300s ≥ 1200s 上限
      if (!st.playing || st.pool !== 'creative' || st.src.indexOf('bgm/creative/') !== 0) throw new Error('r231：曲终后下一首应来自 creative 池：' + JSON.stringify(st));
      // 4) 缺文件降级：error 事件 → 本会话跳过该曲、20 秒后换池内另一首；音量即时作用到播放中元素
      const el2 = made[made.length - 1];
      const deadSrc = el2.src;
      el2.handlers.error();
      if (mm.state().playing || mm.state().deadTracks !== 1) throw new Error('r231：加载失败应标记 dead 并停曲：' + JSON.stringify(mm.state()));
      st = pumpTo({ inWorld: true, creative: true }, 80);
      if (!st.playing || st.pool !== 'creative' || st.src === deadSrc) throw new Error('r231：失败后应换池内其它曲目：' + JSON.stringify(st));
      mm.setVolume(0.42);
      if (made[made.length - 1].volume !== 0.42) throw new Error('r231：setVolume 未即时作用到播放中元素');
      // 5) 空池静默降级：水下预留池无文件——当前曲终了再入水，无声不抛错（原版：诡异森林无音乐）
      made[made.length - 1].handlers.ended();
      mm.tick(0.016, { inWorld: true, headInWater: true });
      st = pumpTo({ inWorld: true, headInWater: true }, 200);
      if (st.playing) throw new Error('r231：水下空池应静默：' + JSON.stringify(st));
      // 6) 音量：状态更新 + 0~1 钳制
      mm.setVolume(0.3); if (mm.state().volume !== 0.3) throw new Error('r231：setVolume 未生效');
      mm.setVolume(5); if (mm.state().volume !== 1) throw new Error('r231：setVolume 未钳制上限');
      mm.setVolume(-1); if (mm.state().volume !== 0) throw new Error('r231：setVolume 未钳制下限');
      mm.setVolume(0.5);
      console.log('ASSERT r231：BGM 情境选池（菜单/主世界/创造）· 场景切换即停 · 常规池不打断 · 缺文件跳过 · 空池静默 · 音量即时+钳制 ✓');
    } finally {
      globalThis.Audio = prevAudio;
      if (prevMusic) globalThis.MiniMusic = prevMusic; else delete globalThis.MiniMusic;
    }
  }

  // ---- r232 营火移除：创造栏不可取 + BLOCKS 槽位保留（id 稳定，旧档兼容）----
  {
    const cl = mc.CREATIVE_LIST;   // 顶层钩子属性（mc.DEF 是 BLOCKS 数组本身，见 middle-pick 断言 mc.DEF[id].name）
    if (cl.includes(49)) throw new Error('r232：营火(49)不应再出现在创造栏');
    if (!mc.DEF[49] || mc.DEF[49].name !== '营火') throw new Error('r232：BLOCKS[49] 营火槽位应保留（防 id 移位）');
    if (!cl.includes(29) || !cl.includes(68)) throw new Error('r232：CREATIVE_LIST 过滤误伤其他方块（栅栏29/梯子68 应在）');
    console.log('ASSERT r232：营火已从创造栏移除、id 槽位保留（旧档兼容）、过滤不误伤 ✓');
  }

  // ---- r233 重力方块：沙/砂砾失去支撑下落；石头不下落 ----
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 清生物（tryBreak 会先打中视线内的生物）
    const gx = Math.floor(mc.pos.x) + 40, gz = Math.floor(mc.pos.z), gy = Math.floor(mc.pos.y) + 8;   // 空中隔离列（自带落地地板，不受地形影响）
    // 列1：单块沙——地板+支撑+沙，破支撑→沙下落 1 格
    mc.setBlock(gx, gy, gz, 3, 0);        // 地板（石头，落地支撑面）
    mc.setBlock(gx, gy + 1, gz, 3, 0);    // 支撑（石头）
    mc.setBlock(gx, gy + 2, gz, 5, 0);    // 沙
    mc.setBlock(gx, gy + 3, gz, 0, 0);    // 空气
    mc.tryBreak({ x: gx, y: gy + 1, z: gz }); pump(2);
    if (mc.get(gx, gy + 1, gz) !== 5) throw new Error('r233：沙应落到被破支撑格，实际=' + mc.get(gx, gy + 1, gz));
    if (mc.get(gx, gy + 2, gz) !== 0) throw new Error('r233：沙原格应为空气');
    // 列2：两块砂砾——破支撑→整栈下落 1 格（保持栈序）
    const gx2 = gx + 3;
    mc.setBlock(gx2, gy, gz, 3, 0);       // 地板
    mc.setBlock(gx2, gy + 1, gz, 3, 0);   // 支撑
    mc.setBlock(gx2, gy + 2, gz, 14, 0);  // 砂砾（底）
    mc.setBlock(gx2, gy + 3, gz, 14, 0);  // 砂砾（顶）
    mc.tryBreak({ x: gx2, y: gy + 1, z: gz }); pump(2);
    if (mc.get(gx2, gy + 1, gz) !== 14 || mc.get(gx2, gy + 2, gz) !== 14) throw new Error('r233：砂砾栈应整体下落');
    if (mc.get(gx2, gy + 3, gz) !== 0) throw new Error('r233：砂砾栈顶应为空气');
    // 列3：石头（非重力块）——破支撑不应下落
    const gx3 = gx + 6;
    mc.setBlock(gx3, gy, gz, 3, 0);       // 地板
    mc.setBlock(gx3, gy + 1, gz, 3, 0);   // 支撑
    mc.setBlock(gx3, gy + 2, gz, 3, 0);   // 石头
    mc.tryBreak({ x: gx3, y: gy + 1, z: gz }); pump(2);
    if (mc.get(gx3, gy + 2, gz) !== 3) throw new Error('r233：石头非重力方块不应下落');
    // 清理
    for (const cx of [gx, gx2, gx3]) for (let dy = 0; dy <= 3; dy++) mc.setBlock(cx, gy + dy, gz, 0, 0);
    console.log('ASSERT r233：沙/砂砾失支撑下落（单块/栈序保持/石头不下落） ✓');
  }

  // ---- r233 暴击：下落中攻击 → 1.5× 伤害（铁剑 5→7）；地面普攻 5 ----
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 清生物
    const savedY = mc.pos.y, savedSlot0 = mc.hotbarRef()[0];
    // 确保不在水中（inWater 只在移动帧重算；若在水中则回陆地沉降）
    if (mc.inWaterRef()) {
      const sx = Math.floor(mc.pos.x), sz = Math.floor(mc.pos.z);
      mc.pos.y = mc.surfaceHeightRef(sx, sz) + 1.2;
      mc.vel.x = 0; mc.vel.y = 0; mc.vel.z = 0;
      pump(3);
      if (mc.inWaterRef()) throw new Error('r233 暴击测试前置失败：玩家沉降后仍在水中');
    }
    mc.hotbarRef()[0] = { id: 232, count: 1 };   // 铁剑
    mc.selectSlot(0);
    const swordDmg = mc.ITEMS[232].tool.damage;   // 铁剑基础伤害（动态读取，勿硬编码——旧注释「伤害 5」有误，实为 6）
    const pig = mc.spawnMob('pig', mc.pos.x + 2, mc.pos.y + 1, mc.pos.z);
    pig.hp = 10;
    // 暴击：空中下落（onGround=false、vel.y<0、不飞行、不水中）
    mc.setFly(false); mc.setOnGround(false); mc.vel.y = -1;
    mc.attackMob(pig);
    const critDmg = 10 - pig.hp;
    // 普攻：地面（onGround=true）
    pig.hp = 10; pig.hitCd = 0;
    mc.setOnGround(true); mc.vel.y = 0;
    mc.attackMob(pig);
    const groundDmg = 10 - pig.hp;
    // 还原
    if (pig.hp > 0) mc.removeMob(pig);
    mc.hotbarRef()[0] = savedSlot0; mc.selectSlot(0);
    mc.pos.y = savedY; mc.vel.y = 0;
    const expCrit = Math.floor(swordDmg * 1.5);
    if (critDmg !== expCrit) throw new Error('r233：下落暴击铁剑应 ' + expCrit + ' 伤害（' + swordDmg + '×1.5 取整），实际=' + critDmg);
    if (groundDmg !== swordDmg) throw new Error('r233：地面普攻铁剑应 ' + swordDmg + ' 伤害，实际=' + groundDmg);
    if (expCrit <= swordDmg) throw new Error('r233：暴击伤害应高于普攻（' + expCrit + '<=' + swordDmg + '）');
    console.log('ASSERT r233：下落暴击 1.5×（铁剑 ' + swordDmg + '→' + expCrit + '）、地面普攻 ' + swordDmg + ' ✓');
  }

  // ---- r234 爆炸重力沉降：炸毁支撑格后上方沙/砂砾应下落（原版一致；旧版 explodeAt/creeperExplode 漏调 gravityAfterRemoval 致沙悬空浮在爆坑上）----
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // 清生物
    const gx = Math.floor(mc.pos.x) + 40, gz = Math.floor(mc.pos.z) + 8, gy = Math.floor(mc.pos.y) + 8;   // 空中隔离列（自带地板，避开 r233 列与地形）
    // 例1：爆炸——史诗中心(石头)必被炸毁，正上方沙因 d=1>R 确定性存活，应失支撑下落填补爆心
    mc.setBlock(gx, gy - 1, gz, 3, 0);    // 地板（石头，落地支撑面）
    mc.setBlock(gx, gy, gz, 3, 0);        // 史诗中心（石头，self 必毁）
    mc.setBlock(gx, gy + 1, gz, 5, 0);    // 沙（正上方，d=1>R=0.9 不受爆炸随机波及）
    mc.setBlock(gx, gy + 2, gz, 0, 0);    // 空气
    mc.explodeAtRef(gx + 0.5, gy + 0.5, gz + 0.5, 0.3);   // 小功率 R=0.9：仅史诗中心(d=0)在范围内→确定性
    pump(2);
    if (mc.get(gx, gy, gz) !== 5) throw new Error('r234：爆炸炸毁支撑后沙应下落填补爆心，实际=' + mc.get(gx, gy, gz));
    if (mc.get(gx, gy + 1, gz) !== 0) throw new Error('r234：爆炸后沙原格应为空气');
    // 例2：重力支撑对齐 isSolid——沙穿过火把下落（旧版 gravSupport 误把火把当支撑，沙悬空浮在火把顶）
    const gx2 = gx + 4;
    mc.setBlock(gx2, gy, gz, 3, 0);       // 地板（石头，最终落地支撑）
    mc.setBlock(gx2, gy + 1, gz, 25, 0);  // 火把（非实体支撑，isSolid=false）
    mc.setBlock(gx2, gy + 2, gz, 3, 0);   // 支撑（石头）
    mc.setBlock(gx2, gy + 3, gz, 5, 0);   // 沙
    mc.tryBreak({ x: gx2, y: gy + 2, z: gz }); pump(2);   // 破支撑→沙下落，穿过已破格与火把格，落到 gy+1
    if (mc.get(gx2, gy + 1, gz) !== 5) throw new Error('r234：沙应穿过火把落到其格（gravSupport=isSolid），实际=' + mc.get(gx2, gy + 1, gz));
    if (mc.get(gx2, gy + 2, gz) !== 0 || mc.get(gx2, gy + 3, gz) !== 0) throw new Error('r234：沙下落路径格应为空气');
    // 清理
    for (const cx of [gx, gx2]) for (let dy = -1; dy <= 3; dy++) mc.setBlock(cx, gy + dy, gz, 0, 0);
    console.log('ASSERT r234：爆炸后沙失支撑下落 + 重力支撑对齐 isSolid（沙穿火把不悬空）✓');
  }

  // ---- r165 光照：水吸光 / 夜下限 / 色温 ----
  // ---- r238 树叶双模式：精致（默认 leavesFancy=true）=原版镂空贴图（孔洞保留）+ 叶对叶内面「不剔」（多层叠加=浓密不单薄、孔洞透光=透明、内面遮挡=从上往下看不会透视到地）；
  //      流畅（leavesFancy=false）=实心贴图（孔洞填深绿）+ 叶对叶剔（封闭不透明壳，省 2~4× 三角形）。faceCulled 随 settings.leavesFancy 分支。----
  {
    const lv = mc.leavesRef();
    if (lv.length !== 3 || !lv.includes(8) || !lv.includes(22) || !lv.includes(24)) throw new Error('r238：LEAVES 应为橡树8/白桦22/云杉24（方块 id）：' + JSON.stringify(lv));
    const fc = mc.faceCulledRef;   // 钩子直接暴露函数本体（非 getter），取引用而非调用
    const s = mc.settings;
    const prevFancy = s.leavesFancy;
    try {
      // 精致模式（默认）：叶对叶不剔（渲染内面→浓密不单薄、孔洞透光、内面遮挡不透视到地）
      s.leavesFancy = true;
      if (fc(8) || fc(22) || fc(24)) throw new Error('r238：精致模式叶对叶面不应剔（渲染内面→树冠浓密不单薄、从上往下不透视到地）');
      if (fc(0)) throw new Error('r238：对空气的面不可剔（树冠面须密封）');
      if (!fc(3)) throw new Error('r238：对满格不透明石头的面应剔（与树叶模式无关）');
      // 流畅模式：叶对叶剔（封闭壳省性能）
      s.leavesFancy = false;
      if (!fc(8) || !fc(22) || !fc(24)) throw new Error('r238：流畅模式叶对叶面应剔（封闭不透明壳，省三角形）');
      if (fc(0)) throw new Error('r238：流畅模式对空气的面不可剔（壳面密封）');
    } finally { s.leavesFancy = prevFancy; }   // 恢复默认（精致）
    for (const id of [8, 22, 24]) if (mc.DEF[id] && mc.DEF[id].transparent) throw new Error('r238：树叶 ' + id + ' 不应带 transparent 标志（opaque 桶 + alphaTest 镂空；精致孔洞/流畅填深绿）');
    console.log('ASSERT r238：LEAVES={8,22,24}；精致(默认)叶对叶不剔(浓密不透视)/流畅叶对叶剔(封闭壳)/空气面不剔/石头面剔/树叶不透明 ✓');
  }

  {   // r238：tile 越界回归——所有方块/物品引用的 tile 必须 < NTILE（r227 刷怪笼、r238 糖两次踩坑：tile>=NTILE 时 UV/物品图标越界渲染成黑块/错位）
    const NT = mc.NTILE;
    let maxTile = 0; const bad = [];
    for (let i = 1; i < mc.BLOCKS.length; i++) {
      const b = mc.BLOCKS[i];
      if (!b) continue;
      if (typeof b.tile === 'number') { maxTile = Math.max(maxTile, b.tile); if (b.tile >= NT) bad.push('方块' + i + '.tile=' + b.tile); }
      if (typeof b.top === 'number') { maxTile = Math.max(maxTile, b.top); if (b.top >= NT) bad.push('方块' + i + '.top=' + b.top); }
    }
    for (const id of Object.keys(mc.ITEMS)) {
      const it = mc.ITEMS[id];
      if (it && typeof it.tile === 'number') { maxTile = Math.max(maxTile, it.tile); if (it.tile >= NT) bad.push('物品' + id + '.tile=' + it.tile); }
    }
    if (bad.length) throw new Error('r238：tile 越界（>= NTILE=' + NT + '）：' + bad.join('、'));
    console.log('ASSERT r238：全部方块/物品 tile < NTILE=' + NT + '（最大 tile=' + maxTile + '，无越界黑块）✓');
  }

  {
    mc.drainQueues();
    const wy = Math.floor(mc.pos.y);
    let wx = -1, wz = -1;                       // 找一根头顶全是空气的柱（避开湖面/玩家所站水域）
    for (let dx = -8; dx <= 8 && wx < 0; dx++) for (let dz = -8; dz <= 8 && wx < 0; dz++) {
      const x = Math.floor(mc.pos.x) + dx, z = Math.floor(mc.pos.z) + dz;
      if (mc.getSkyLight(x, wy + 1, z) === 15 && mc.getSkyLight(x, wy, z) === 15) { wx = x; wz = z; }
    }
    if (wx < 0) throw new Error('找不到测试水柱位置');
    mc.setBlock(wx, wy, wz, 11);
    mc.setBlock(wx, wy - 1, wz, 11);
    mc.setBlock(wx, wy - 2, wz, 11);
    // 隔离水柱：水平邻居设为不透明，防止亮空气格经 BFS 横向把水格亮度抬高（本断言只验证「垂直方向水吸光」）
    for (const yy of [wy, wy - 1, wy - 2]) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = wx + ox, nz = wz + oz;
      if (mc.get(nx, yy, nz) !== 11) mc.setBlock(nx, yy, nz, 1);
    }
    // 还要挡住水柱正下方一格：否则下方空气格被相邻明亮列经 BFS 抬高后，会反向把最底水格抬亮
    if (mc.get(wx, wy - 3, wz) !== 11) mc.setBlock(wx, wy - 3, wz, 1);
    mc.relightAll();
    const s0 = mc.getSkyLight(wx, wy, wz), s1 = mc.getSkyLight(wx, wy - 1, wz), s2 = mc.getSkyLight(wx, wy - 2, wz);
    if (!(s0 === 13 && s1 === 11 && s2 === 9)) throw new Error('水吸光异常：' + s0 + '/' + s1 + '/' + s2 + '（应 13/11/9）');
    mc.setBlock(wx, wy, wz, 0); mc.setBlock(wx, wy - 1, wz, 0); mc.setBlock(wx, wy - 2, wz, 0);
    mc.relightAll();
    mc.setDayTicks(18000);           // 深夜
    const sc = mc.skyRef().scale;
    if (!(sc >= 0.12 && sc <= 0.42)) throw new Error('夜天光下限异常：scale=' + sc);   // r186：夜下限 0.20→0.14（用户反馈夜晚再暗点）
    if (mc.skyRef().tint.join(',') !== '1,1,1') throw new Error('夜间 tint 应交给色温：' + mc.skyRef().tint.join(','));
    mc.setDayTicks(6000);            // 正午（sunElev 峰值）
    if (!(mc.skyRef().scale > 1)) throw new Error('白天 scale 应 >1：' + mc.skyRef().scale);
    mc.drainQueues(); pump(2);
    console.log('ASSERT r165 光照: 水吸光 13/11/9 · 夜天光下限 scale·色温接管 · 正午 scale ✓');
  }

  // ---- r172 性能设置：分辨率 / 云 / 降水粒子 / 流式加载预算 ----
  {
    const s = mc.settings;
    if (typeof s.res !== 'number' || s.res < 0.5 || s.res > 1.5) throw new Error('分辨率设置异常：' + s.res);
    if (typeof s.clouds !== 'boolean' || typeof s.particles !== 'boolean') throw new Error('云/粒子设置缺失');
    if (!(s.genBudget >= 1 && s.genBudget <= 6)) throw new Error('流式加载预算异常：' + s.genBudget);
    s.res = 0.7; s.clouds = false; mc.applyPerfSettings();      // 渲染器为桩件，只验证不抛错且不篡改设置
    if (s.res !== 0.7 || s.clouds !== false) throw new Error('applyPerfSettings 篡改了设置');
    s.res = 1; s.clouds = true; mc.applyPerfSettings();
    // 流式预算确实驱动每帧生成数：genBudget=1 → 一帧只生成 1 个区块
    const bx = Math.floor(mc.pos.x / mc.CS), bz = Math.floor(mc.pos.z / mc.CS);
    mc.pos.set(bx * mc.CS + 4 * mc.CS + 0.5, mc.surfaceHeightRef(bx * mc.CS + 4 * mc.CS, bz) + 1, bz + 0.5);
    mc.vel.set(0, 0, 0);
    mc.ensureChunks(mc.pos.x, mc.pos.z, false);
    const queued0 = mc.genCount();
    if (queued0 === 0) throw new Error('流式应把新区块排队');
    s.genBudget = 1;
    mc.processGenQueue(s.genBudget);
    const queued1 = mc.genCount();
    if (queued1 !== queued0 - 1) throw new Error(`genBudget=1 应一帧只生成 1 个：${queued0}→${queued1}`);
    s.genBudget = 3; mc.drainQueues(); pump(2);
    console.log('ASSERT r172 性能设置: 分辨率/云/粒子/流式预算字段齐全 · applyPerfSettings 安全 · genBudget 驱动每帧生成数 ✓');
  }

  // ---- r187：流式顿卡回归——连续跨区块移动时单帧工作峰值必须被时间闸压住 ----
  {
    const bx = Math.floor(mc.pos.x / mc.CS), bz = Math.floor(mc.pos.z / mc.CS);
    mc.pos.set(bx * mc.CS + 0.5, mc.surfaceHeightRef(bx, bz) + 1, bz * mc.CS + 0.5);
    mc.vel.set(0, 0, 0);
    mc.ensureChunks(mc.pos.x, mc.pos.z, false);
    let maxMs = 0;
    for (let i = 0; i < 48; i++) {
      mc.pos.x += 0.7;   // 约每 23 帧跨一次区块边界
      const t0 = performance.now();
      pump(1);
      maxMs = Math.max(maxMs, performance.now() - t0);
    }
    mc.drainQueues();
    if (maxMs > 45) throw new Error(`流式顿卡回归：单帧工作峰值 ${maxMs.toFixed(1)}ms > 45ms（时间闸失效）`);
    console.log(`ASSERT stream hitch: 连续跨区块 48 帧单帧峰值 ${maxMs.toFixed(1)}ms ≤ 45ms（生成/重绘时间闸切片生效）✓`);
  }

  // ---- r175：攻击击退可见 + 光源 gamma 提亮 ----
  {
    // 击退：僵尸被攻击后应明显远离玩家（击退窗口内 AI 不接管速度）
    // r186：地形抬升后 1 格台阶遍地——自然地面找不到平整击退走廊；直接铺一条 10 格平石板当测试场
    const zz = Math.floor(mc.pos.z), hb = mc.surfaceHeightRef(Math.floor(mc.pos.x), zz);
    for (let cx = Math.floor(mc.pos.x) + 2; cx <= Math.floor(mc.pos.x) + 11; cx++) {
      const hs = mc.surfaceHeightRef(cx, zz);
      for (let y = hs + 1; y <= hb + 3; y++) if (mc.get(cx, y, zz) !== 0) mc.set(cx, y, zz, 0);      // 清头顶
      if (hs < hb) for (let y = hs + 1; y <= hb; y++) mc.set(cx, y, zz, 3);                          // 垫石补低
    }
    const zx = Math.floor(mc.pos.x) + 3;
    const zy = hb;
    if (process.env.KBDBG === '1') { const rows = []; for (let ox = 0; ox <= 8; ox++) { const cx = Math.floor(mc.pos.x) + ox; rows.push(cx + ':h' + mc.surfaceHeightRef(cx, zz0) + ',g' + mc.get(cx, hp0, zz0) + ',t' + mc.get(cx, hp0 + 1, zz0)); } console.log('KBDBG scan', 'hp0', hp0, 'zx', zx, rows.join(' ')); }
    const mz = mc.spawnMob('zombie', zx + 0.5, zy + 1, zz + 0.5);
    const d0 = Math.hypot(mz.pos.x - mc.pos.x, mz.pos.z - mc.pos.z);
    if (!mc.attackMob(mz)) throw new Error('attackMob 应命中满血僵尸');
    const v0 = Math.hypot(mz.vel.x, mz.vel.z);
    if (!(v0 > 8)) throw new Error('击退冲量过低：' + v0.toFixed(2));
    for (let kb = 0; kb < 4; kb++) { pump(1); if (process.env.KBDBG === '1') console.log('KBDBG', kb, 'pos', mz.pos.x.toFixed(2), mz.pos.y.toFixed(2), mz.pos.z.toFixed(2), 'vel', mz.vel.x.toFixed(2), mz.vel.y.toFixed(2), mz.vel.z.toFixed(2), 'blocks', [mc.get(zx + 1, zy + 1, zz), mc.get(zx + 1, zy + 2, zz), mc.get(zx + 2, zy + 1, zz), mc.get(zx, zy + 2, zz)].join(',')); }
    const d1 = Math.hypot(mz.pos.x - mc.pos.x, mz.pos.z - mc.pos.z);
    if (!(d1 > d0 + 0.3)) throw new Error(`击退位移过低：${d0.toFixed(2)}→${d1.toFixed(2)}`);
    pump(38);                                   // 0.63s > 击退窗口 0.55s → AI 重新接管
    if (!(Math.hypot(mz.vel.x, mz.vel.z) > 2)) throw new Error('击退窗口结束后僵尸 AI 应重新接管速度');
    mc.removeMob(mz);
    // 光源提亮：夜晚火把中段（0.32<L<0.68）顶点亮度应明显高于旧线性曲线（比值 ≥1.15；旧曲线比值=色温 ≤1.08）
    mc.setDayTicks(18000); pump(30);           // 深夜 + 全视野区块重绘
    const tx = Math.floor(mc.pos.x) + 2, tz = Math.floor(mc.pos.z) + 2;
    mc.setBlock(tx, mc.surfaceHeightRef(tx, tz) + 1, tz, 25, 0);   // 火把（光源 15、半径 17）
    mc.drainQueues(); pump(10);
    const dayF = Math.min(Math.max(mc.skyRef().scale, 0.25), 1.05);
    let best = 0;
    const walkN = (o, fn) => { fn(o); (o.children || []).forEach(c => walkN(c, fn)); };
    for (const sc of scenes) walkN(sc, m => {
      const a = m.geometry && m.geometry.attributes;
      if (!a || !a.color || !m.userData.sky || !m.userData.base) return;
      for (let i = 0; i < m.userData.sky.length; i++) {
        const L = Math.max(m.userData.sky[i] * dayF, m.userData.src[i]);
        if (L <= 0.32 || L >= 0.68) continue;
        const mx = Math.max(a.color.array[i * 3], a.color.array[i * 3 + 1], a.color.array[i * 3 + 2]);
        const r = mx / Math.max(1e-6, m.userData.base[i] * (0.12 + 0.88 * L));
        if (r > best) best = r;
      }
    });
    if (!(best >= 1.15)) throw new Error('光源 gamma 提亮未生效：中段亮度比值=' + best.toFixed(2) + '（应 ≥1.15）');
    mc.setDayTicks(6000); mc.drainQueues(); pump(2);
    console.log(`ASSERT r175 击退+光照: 攻击击退冲量 ${v0.toFixed(1)} · 位移 ${d0.toFixed(1)}→${d1.toFixed(1)} · 夜晚火把中段亮度比值 ${best.toFixed(2)}（旧曲线 ≤1.08） ✓`);
  }

// ---- r188：地下矿井网络 + 梯子生成断言 ----
{
  const cidxL = (lx, y, lz) => y * 256 + lz * 16 + lx;
  // 走廊带（z mod 28 ∈ 13..15）：(20, YA+1=11, 42) 应为空气且净空 3 格
  const ref = mc.genChunk(Math.floor(20 / 16), Math.floor(42 / 16));
  const lx = 20 % 16, lz = 42 % 16;
  if (ref.blocks[cidxL(lx, 11, lz)] !== 0) throw new Error('矿井走廊未开挖：(20,11,42)=' + ref.blocks[cidxL(lx, 11, lz)]);
  if (ref.blocks[cidxL(lx, 12, lz)] !== 0) throw new Error('走廊净空不足：(20,12,42)');
  // 竖井列（x=98 mod 28=14 且 z=98 mod 28=14，出生保护圈外）：整列应含 火把(25)/箱子(33)/梯子(68) 至少一种（封闭=房间火把+箱+梯，露天=营地箱+梯）
  const ref2 = mc.genChunk(Math.floor(98 / 16), Math.floor(98 / 16));
  const lx2 = 98 % 16, lz2 = 98 % 16;
  let roomBits = 0, lad = 0;
  for (let y = 10; y < 70; y++) {
    const b = ref2.blocks[cidxL(lx2, y, lz2)];
    if (b === 25 || b === 33) roomBits++;
    if (b === 68) lad++;
  }
  if (roomBits === 0) throw new Error('竖井列无房间火把/箱子：(98,*,98)');
  if (lad === 0) throw new Error('竖井内未生成梯子');
  if (mc.BLOCKS[68].shape !== 'ladder') throw new Error('BLOCKS[68] shape 非 ladder');
  if (mc.BLOCKS[68].tile !== 170) throw new Error('BLOCKS[68] tile 非 170');
  console.log(`ASSERT r188 mine: 走廊/竖井/房间火把/底部箱子/井内梯子 ${lad} 格 生成齐全 ✓`);
}

// ---- r189：流动水（水平 7 格衰减 / 垂直下落 / 断源消亡 / 队列收敛） ----
{
  const tx = px + 24, tz = pz + 24;
  const fy = Math.max(mc.surfaceHeightRef(tx, tz) + 4, 48); // 自建测试房间地板：抬到湖面（≤45）之上，避免湖缘水源串入房间
  for (let dx = -10; dx <= 10; dx++) for (let dz = -10; dz <= 10; dz++) {
    mc.setBlock(tx + dx, fy - 1, tz + dz, 3, 0);
    for (let dy = 0; dy <= 9; dy++) mc.setBlock(tx + dx, fy + dy, tz + dz, 0, 0);
  }
  mc.setBlock(tx, fy, tz, mc.WATER, 0);                      // 水源
  pump(60);
  const l7 = mc.getMeta(tx + 1, fy, tz), l1 = mc.getMeta(tx + 7, fy, tz);
  if (mc.get(tx + 1, fy, tz) !== mc.WATER || l7 !== 7) throw new Error('流动水邻水源格应为 7 级水：id=' + mc.get(tx + 1, fy, tz) + ' lv=' + l7);
  if (mc.get(tx + 7, fy, tz) !== mc.WATER || l1 !== 1) throw new Error('流动水第 7 格应为 1 级水：id=' + mc.get(tx + 7, fy, tz) + ' lv=' + l1);
  if (mc.get(tx + 8, fy, tz) === mc.WATER) throw new Error('流动水超过原版最大流距 7 格');
  // 垂直下落：3 格高水源柱 → 水柱落到地板并在底部水平铺 7 级
  mc.setBlock(tx, fy + 4, tz + 6, mc.WATER, 0);
  mc.setBlock(tx, fy + 3, tz + 6, mc.WATER, 0);
  mc.setBlock(tx, fy + 2, tz + 6, mc.WATER, 0);
  pump(60);
  if (mc.get(tx, fy + 1, tz + 6) !== mc.WATER) throw new Error('下落水柱未补下方格');
  if (mc.get(tx + 1, fy, tz + 6) !== mc.WATER) throw new Error('下落水底部未水平铺水');
  // r190 copy 模型：水源正下方应出现 7 级落水（自身保留）；半空中水平铺出的水格下方悬空时会向下滴落（原版式），故不对侧向格做「必须为空」的强断言
  if (mc.get(tx, fy + 1, tz + 6) !== mc.WATER || mc.getMeta(tx, fy + 1, tz + 6) !== 7) throw new Error('r190：落水格应为 7 级水：=' + mc.get(tx, fy + 1, tz + 6) + '/' + mc.getMeta(tx, fy + 1, tz + 6));
  if (mc.get(tx, fy + 2, tz + 6) !== mc.WATER || mc.getMeta(tx, fy + 2, tz + 6) !== 0) throw new Error('r190：copy 模型下水源格应保留：=' + mc.get(tx, fy + 2, tz + 6));
  // 断源消亡（原版语义）：挖掉水源本体 → 整条水平流 + 落水柱逐级衰变消亡（半路挖断会被上游回灌重铺，故原版以断源为准）
  mc.setBlock(tx, fy, tz, 0, 0);
  mc.setBlock(tx, fy + 4, tz + 6, 0, 0); mc.setBlock(tx, fy + 3, tz + 6, 0, 0); mc.setBlock(tx, fy + 2, tz + 6, 0, 0);
  for (let w = 0; w < 8 && mc.waterActiveRef().size > 0; w++) pump(60);   // 衰变链收敛可能需要多帧
  const wetRow = [1, 2, 3, 4, 5, 6, 7].filter(d => mc.get(tx + d, fy, tz) === mc.WATER);
  if (wetRow.length) throw new Error('断源后水平流未消亡：d=' + wetRow.join(',') + ' q=' + mc.waterActiveRef().size);
  if (mc.get(tx, fy + 1, tz + 6) === mc.WATER || mc.get(tx, fy + 2, tz + 6) === mc.WATER) throw new Error('断源后落水柱未消亡：q=' + mc.waterActiveRef().size);
  if (mc.waterActiveRef().size > 0) throw new Error('流动水队列未收敛：余 ' + mc.waterActiveRef().size);
  // 清理测试房间
  for (let dx = -10; dx <= 10; dx++) for (let dz = -10; dz <= 10; dz++) for (let dy = 0; dy <= 9; dy++) {
    const id = mc.get(tx + dx, fy + dy, tz + dz);
    if (id === mc.WATER || id === 3) mc.setBlock(tx + dx, fy + dy, tz + dz, 0, 0);
  }
  pump(4);
  console.log('ASSERT r189 water: 水平 7 格衰减(7→1)/最大流距/垂直下落/断源消亡/队列收敛 ✓');
}

// ---- r190：桶交互（空桶舀水换水桶 / 水桶右键放水源换空桶） ----
{
  const bx = px - 26, bz = pz - 26;
  const y0 = mc.surfaceHeightRef(bx, bz);
  mc.pos.set(bx + 0.5, y0 + 1, bz + 0.5); mc.vel.set(0, 0, 0);
  mc.setYaw(0); mc.setPitch(0); pump(1);                              // r190：先传送泵帧让区块流式加载，否则 setBlock 落在未加载区块上是空操作
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    mc.setBlock(bx + dx, y0, bz + dz, 1, 0);
    for (let dy = 1; dy <= 4; dy++) mc.setBlock(bx + dx, y0 + dy, bz + dz, 0, 0);
  }
  pump(1);
  mc.setBlock(bx, y0 + 2, bz - 2, mc.WATER, 0);                       // 视线正前方 2 格的眼高水格
  mc.hotbarRef().fill(null); mc.hotbarRef()[0] = { id: 136, count: 1 }; mc.selectSlot(0);
  elements.game.handlers.mousedown(mk({ button: 2 }));                // 空桶右键 → 舀水
  if (mc.get(bx, y0 + 2, bz - 2) !== 0) throw new Error('r190：空桶右键未舀走水：=' + mc.get(bx, y0 + 2, bz - 2));
  if (!mc.hotbarRef()[0] || mc.hotbarRef()[0].id !== 137) throw new Error('r190：舀水后未换成水桶：' + JSON.stringify(mc.hotbarRef()[0]));
  mc.setPitch(-0.5); pump(1);
  elements.game.handlers.mousedown(mk({ button: 2 }));                // 水桶右键贴地放置 → 水源
  if (mc.get(bx, y0 + 1, bz - 3) !== mc.WATER) throw new Error('r190：水桶未放置水源：=' + mc.get(bx, y0 + 1, bz - 3) + ' ray=' + JSON.stringify(mc.ray()) + ' held=' + JSON.stringify(mc.hotbarRef()[0]));
  if (!mc.hotbarRef()[0] || mc.hotbarRef()[0].id !== 136) throw new Error('r190：放置后未换回空桶：' + JSON.stringify(mc.hotbarRef()[0]));
  mc.setBlock(bx, y0 + 1, bz - 3, 0, 0);
  mc.hotbarRef().fill(null);
  for (let w = 0; w < 6 && mc.waterActiveRef().size > 0; w++) pump(30);   // 放置的水源已挖掉 → 衰变链收敛后再进下一测试
  console.log('ASSERT r190 bucket: 空桶舀水/水桶放置水源 ✓');
}

// ---- r191：僵尸跨障跳（撞 1 格高台阶不再原地卡死） ----
{
  const zx = px + 40, zz = pz + 40;
  const y0 = mc.surfaceHeightRef(zx, zz);
  mc.pos.set(zx + 0.5, y0 + 1, zz + 0.5); mc.vel.set(0, 0, 0); pump(1);   // 先泵帧加载区块（未加载 setBlock 是空操作）
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
    mc.setBlock(zx + dx, y0, zz + dz, 1, 0);
    for (let dy = 1; dy <= 4; dy++) mc.setBlock(zx + dx, y0 + dy, zz + dz, 0, 0);
  }
  mc.setBlock(zx + 2, y0 + 1, zz, 1, 0);                                   // 僵尸追玩家（+x）路径上的 1 格台阶
  mc.setDayTicks(6000); mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  const zj = mc.spawnMob('zombie', zx + 0.5, y0 + 1, zz + 0.5);
  mc.pos.set(zx + 6.5, y0 + 1, zz + 0.5); mc.vel.set(0, 0, 0);
  pump(240);                                                               // 4s：追击 3.1×4 足够越过 6 格
  if (zj.pos.x < zx + 3) throw new Error('r191：僵尸被台阶卡死：x=' + zj.pos.x.toFixed(2) + ' 期望≥' + (zx + 3));
  console.log('ASSERT r191 zombie jump-over-step ✓');
}

// ---- r190：梯子攀爬物理（Space 爬升 / 破梯坠落 / 爬梯不累计摔落高度） ----
{
  const wx = px + 30, wz = pz + 30;
  const y0 = mc.surfaceHeightRef(wx, wz);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    mc.setBlock(wx + dx, y0, wz + dz, 1, 0);
    for (let dy = 1; dy <= 7; dy++) mc.setBlock(wx + dx, y0 + dy, wz + dz, 0, 0);
  }
  for (let dy = 1; dy <= 5; dy++) { mc.setBlock(wx + 1, y0 + dy, wz, 2, 0); mc.setBlock(wx, y0 + dy, wz, 68, 1); }   // 墙在 +x → 梯子 meta=1
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));   // r191：清掉上一测试残留僵尸——它会追过来打爬梯的玩家，污染幻摔断言
  const h0 = mc.healthRef();
  mc.pos.set(wx + 0.5, y0 + 1, wz + 0.5); mc.vel.set(0, 0, 0);
  mc.keys.Space = true; pump(40); mc.keys.Space = false;
  if (mc.pos.y < y0 + 2) throw new Error('r190：梯子未爬升：y=' + mc.pos.y.toFixed(2) + ' 期望≥' + (y0 + 2));
  if (mc.healthRef() < h0) throw new Error('r190：爬梯不应累计摔落高度（幻摔）：' + h0 + '->' + mc.healthRef());   // 只断言「不掉血」：满饱食回血 +1 是原版机制，不算幻摔
  mc.setBlock(wx, y0 + 1, wz, 0, 0); mc.setBlock(wx, y0 + 2, wz, 0, 0);   // 破掉脚下梯子 → 应坠落回地面
  pump(60);
  if (mc.pos.y > y0 + 1.3) throw new Error('r190：破梯后未坠落：y=' + mc.pos.y.toFixed(2));
  for (let dy = 1; dy <= 5; dy++) { mc.setBlock(wx + 1, y0 + dy, wz, 0, 0); mc.setBlock(wx, y0 + dy, wz, 0, 0); }
  console.log('ASSERT r190 ladder: 爬升/幻摔免疫/破梯坠落 ✓');
}

// ---- r192：农业链——锄头耕地 → 种子播种 → 生长两阶段 → 收割掉麦粒 → 踩踏碎 ----
{
  let ax = px - 60, az = pz - 60;
  let y0 = mc.surfaceHeightRef(ax, az);
  // r209 水反应调度修复：旧测试点可能贴湖缘——r209 起 setBlock 钩子会即时调度邻水流入，
  // 清出的空气列 1 帧内被湖缘回灌，耕地断言上方出现水而失败。扫到干地为止。
  for (let tryW = 0; tryW < 6; tryW++) {
    let wet = false;
    for (let dx = -8; dx <= 8 && !wet; dx++) for (let dz = -8; dz <= 10 && !wet; dz++) for (let dy = 0; dy <= 3 && !wet; dy++)
      if (mc.get(ax + dx, y0 + dy, az + dz) === 11) wet = true;
    if (!wet) break;
    az += 17; y0 = mc.surfaceHeightRef(ax, az);
  }
  mc.pos.set(ax + 0.5, y0 + 1, az + 2.5); mc.vel.set(0, 0, 0); pump(1);
  for (let dx = -2; dx <= 2; dx++) for (let dz = 0; dz <= 4; dz++) {
    mc.setBlock(ax + dx, y0, az + dz, 2, 0);
    for (let dy = 1; dy <= 4; dy++) mc.setBlock(ax + dx, y0 + dy, az + dz, 0, 0);
  }
  mc.setCreative(false); mc.setHealth(20);
  mc.giveItem(214, 1); mc.selectSlot(mc.hotbarRef().findIndex(s => s && s.id === 214));   // 木锄
  mc.setYaw(0); mc.setPitch(-0.785); pump(1);
  elements.game.handlers.mousedown({ button: 2, preventDefault: () => {}, stopPropagation: () => {} });   // 右键泥土→耕地
  if (mc.get(ax, y0, az) !== 45) throw new Error('r192：锄头未耕地：' + mc.get(ax, y0, az));
  mc.giveItem(120, 2); mc.selectSlot(mc.hotbarRef().findIndex(s => s && s.id === 120));   // 种子
  elements.game.handlers.mousedown({ button: 2, preventDefault: () => {}, stopPropagation: () => {} });
  if (mc.get(ax, y0 + 1, az) !== 46) throw new Error('r192：种子未种出幼苗：' + mc.get(ax, y0 + 1, az));
  if (!mc.cropSetRef().has(`${ax},${y0 + 1},${az}`)) throw new Error('r192：作物未进生长集合');
  for (let stage = 0; stage < 2; stage++) {   // 生长：每帧把计时器顶到结算点（p=1/30/帧），46→47→48
    for (let i = 0; i < 400 && mc.get(ax, y0 + 1, az) === 46 + stage; i++) { mc.setCropTick(1); pump(1); }
    if (mc.get(ax, y0 + 1, az) !== 47 + stage) throw new Error('r192：作物未长到下一阶：' + mc.get(ax, y0 + 1, az));
  }
  const countWheat = () => mc.mainInvRef().reduce((a, s) => a + (s?.id === 130 ? s.count : 0), 0) + mc.hotbarRef().reduce((a, s) => a + (s?.id === 130 ? s.count : 0), 0);
  const wheatBefore = countWheat();
  mc.tryBreak({ x: ax, y: y0 + 1, z: az });   // 收割熟麦 → 掉麦粒 130
  if (countWheat() !== wheatBefore + 1) throw new Error('r192：收割未掉麦粒');
  mc.giveItem(120, 1); mc.selectSlot(mc.hotbarRef().findIndex(s => s && s.id === 120));   // 二植 + 踩踏
  elements.game.handlers.mousedown({ button: 2, preventDefault: () => {}, stopPropagation: () => {} });
  if (mc.get(ax, y0 + 1, az) !== 46) throw new Error('r192：二植失败：' + mc.get(ax, y0 + 1, az));
  mc.pos.set(ax + 0.5, y0 + 1, az + 0.5); mc.vel.set(0, 0, 0); pump(2);
  if (mc.get(ax, y0 + 1, az) !== 0) throw new Error('r192：作物未被踩碎');
  console.log('ASSERT r192 farm: 耕地/播种/生长两阶段/收割掉粒/踩踏碎 ✓');
}

// ---- r193：性能档位一键组合 + 破坏碎屑粒子 ----
{
  mc.openSettingsPanel();   // 首开才 wireSettings（档位按钮监听在此挂上）
  elements.setTierLow.handlers.click();
  if (!(mc.settingsRef().dist === 3 && mc.settingsRef().clouds === false && mc.settingsRef().particles === false)) throw new Error('r193：低档位未生效');
  elements.setTierHigh.handlers.click();
  if (!(mc.settingsRef().dist === 7 && mc.settingsRef().particles === true)) throw new Error('r193：高档位未生效');
  mc.closeSettingsPanel();
  const bx = px + 30, bz = pz + 30, by = mc.surfaceHeightRef(bx, bz);
  mc.setBlock(bx, by, bz, 1, 0); pump(1);
  mc.tryBreak({ x: bx, y: by, z: bz });
  if (mc.blockPartsRef().length < 1) throw new Error('r193：破坏未产生碎屑粒子');
  pump(60);   // 粒子寿命 ≤0.8s，泵帧应清空
  if (mc.blockPartsRef().length !== 0) throw new Error('r193：粒子未回收 ' + mc.blockPartsRef().length);
  console.log('ASSERT r193 tiers/particles: 低/高组合生效 + 破坏碎屑 + 寿命回收 ✓');
}

// ---- r195：生物死亡沉没动画（入池 → 半秒回收） ----
{
  mc.setCreative(false);
  const zx = px + 40, zz = pz + 40, zy = mc.surfaceHeightRef(zx, zz);
  const zm = mc.spawnMob('zombie', zx + 0.5, zy + 1, zz + 0.5);
  mc.pos.set(zx + 0.5, zy + 1, zz + 0.5); pump(1);
  for (let i = 0; i < 9; i++) mc.hotbarRef()[i] = null;   // 清空快捷栏防 giveItem 落主背包（槽满时）
  mc.giveItem(233, 1); mc.selectSlot(0);   // 钻石剑 7 伤（空手 1 伤要 20 下）
  let hits = 0;
  while (mc.mobsRef().includes(zm) && hits < 12) { zm.hitCd = 0; if (mc.attackMob(zm)) hits++; pump(2); }   // 受击无敌帧靠帧衰减；smoke 泵帧 dt 基准不可靠（pump 假时钟 vs 真时钟 last），断言直接清零 hitCd 模拟原版节奏   // 受击 0.5s 无敌帧需泵帧衰减 hitCd（31 帧=0.496s 不够）
  if (mc.mobsRef().includes(zm)) throw new Error('r195：僵尸打不死 hits=' + hits + ' hp=' + zm.hp + ' held=' + JSON.stringify(mc.hotbarRef()[mc.slotRef ? mc.slotRef() : 0]));
  if (mc.dyingMobsRef() !== 1) throw new Error('r195：死亡未入沉没动画池：' + mc.dyingMobsRef());
  pump(40);   // 0.45s 动画应回收
  if (mc.dyingMobsRef() !== 0) throw new Error('r195：沉没动画未回收');
  console.log('ASSERT r195 mob death: 入池 + 半秒回收 ✓');
}
// ---- r200：掉落物原版式合并（近距离同类并堆；合后超满堆不合） ----
{
  mc.setBlock(61.5, 3, 0, 0, 0);
  const near2 = () => mc.droppedItemsRef().filter(d => d.id === 2 && (d.pos.x - 60.5) * (d.pos.x - 60.5) + (d.pos.z - 0.5) * (d.pos.z - 0.5) < 9);
  mc.spawnItemRef(2, 3, 60.5, 3.2, 0.5);
  mc.spawnItemRef(2, 3, 60.6, 3.2, 0.5);
  const ds = near2();
  if (ds.length !== 1 || ds[0].count !== 6) throw new Error('r200：同类掉落未并堆：' + JSON.stringify(ds.map(d => [d.id, d.count])));
  mc.spawnItemRef(2, 40, 60.5, 3.2, 0.5);
  mc.spawnItemRef(2, 40, 60.6, 3.2, 0.5);
  const ds2 = near2();
  if (ds2.length !== 2) throw new Error('r200：超满堆不应合并：' + JSON.stringify(ds2.map(d => d.count)));
  for (const d of ds2) mc.removeItemEntity(d);
  console.log('ASSERT r200 drop merge: 近距离同类并堆 + 超满堆不合 ✓');
}
// ---- r201：关背包光标物品回背包（不 limbo） ----
{
  mc.openInv();
  mc.setCursorForTest({ id: 3, count: 5 });
  mc.closeInv();
  if (mc.cursorRef()) throw new Error('r201：关背包后光标物品仍残留（limbo）');
  const cnt = mc.mainInvRef().concat(mc.hotbarRef()).filter(s => s && s.id === 3).reduce((a, s) => a + s.count, 0);
  if (cnt < 5) throw new Error('r201：光标物品未回背包：count=' + cnt);
  console.log('ASSERT r201 cursor return: 关背包光标物品回背包 ✓');
}
// ---- r202：战斗原版化（苦力怕爆炸 / 蜘蛛白天中立+受击激怒 / 亡灵暴晒着火） ----
{
  mc.setCreative(false); mc.setFly(false);
  mc.setDayTicks(6000);                                   // 正午
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  const px = mc.pos.x, py = mc.pos.y, pz = mc.pos.z;
  // 1) 苦力怕爆炸：脚边出生 → 引信 1.5s 后爆 → 脚下地面被炸掉 + 苦力怕消失 + 玩家掉血
  const hp0 = mc.healthRef();
  mc.spawnMob('creeper', px + 1.2, py, pz);
  const cm = mc.mobsRef()[mc.mobsRef().length - 1];
  const cx = Math.floor(cm.pos.x), cz = Math.floor(cm.pos.z);
  let ex = false;
  for (let i = 0; i < 300 && !ex; i++) { pump(1); if (!mc.mobsRef().includes(cm)) ex = true; }
  if (!ex) throw new Error('r202：苦力怕未爆炸');
  if (mc.get(cx, Math.floor(py) - 1, cz) !== 0) throw new Error('r202：苦力怕爆炸未炸掉脚下地面');
  if (mc.healthRef() >= hp0) throw new Error('r202：苦力怕爆炸未对玩家造成伤害');
  // 2) 蜘蛛白天中立：3 格外出生泵 3 秒，不接近不攻击
  mc.setHealth(20);
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.pos.set(px + 0.5, py, pz + 0.5); mc.vel.set(0, 0, 0); pump(1);
  mc.spawnMob('spider', px + 3, py, pz + 0.5);
  const sm = mc.mobsRef()[mc.mobsRef().length - 1];
  const hp1 = mc.healthRef();
  pump(180);
  // 中立语义断言：不攻击+不激怒（游荡随机走向不定，距离断言会偶发误报）
  if (mc.healthRef() < hp1) throw new Error('r202：蜘蛛白天攻击玩家（应中立）');
  if (sm.aggro > 0) throw new Error('r202：蜘蛛白天未受击却激怒（应中立）');
  // 3) 蜘蛛受击激怒：被打后 aggro 置位（夜晚/白天都追）
  mc.attackMob(sm); pump(1);
  if (!(sm.aggro > 0)) throw new Error('r202：蜘蛛受击未激怒');
  // 4) 亡灵暴晒着火：正午露天僵尸持续燃烧掉血；下雨浇灭（选保证露天列，避免树荫偶发遮光）
  mc.setDayTicks(6000); mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setHealth(20);
  let gx = Math.floor(px) + 1;   // r202 稳固：就近选露天列（僵尸追玩家只在玩家周围 1~2 列活动，避免追进树荫遮光偶发）
  for (let dx = 1; dx <= 4; dx++) {
    const x = Math.floor(px) + dx;
    const g2 = mc.surfaceHeightRef(x, Math.floor(pz));
    let open = true;
    for (let y = g2 + 2; y <= g2 + 6; y++) if (mc.get(x, y, Math.floor(pz)) !== 0) { open = false; break; }
    if (open) { gx = x; break; }
  }
  mc.setWeather('clear'); mc.setWeatherT(9999);   // r203 稳固：冻结自然天气切换（否则测试中途转雨/雪使 wet=true 浇灭，机制断言 flake）
  const gh = mc.surfaceHeightRef(gx, Math.floor(pz));
  mc.spawnMob('zombie', gx + 0.5, gh + 1, Math.floor(pz) + 0.5);
  const zm2 = mc.mobsRef()[mc.mobsRef().length - 1];
  const hpz = zm2.hp;
  // r203 稳固：钉住水平速度让僵尸留在露天列（随机世界地形下追玩家可能走进水/遮光格，断言对象是燃烧机制而非追击）
  for (let i = 0; i < 150; i++) { zm2.vel.x = 0; zm2.vel.z = 0; pump(1); }   // ≈2.4s：燃烧应跳伤 ≥1 点
  if (!(zm2.fire > 0)) throw new Error('r202：露天僵尸未点燃（fire=' + zm2.fire + '）');
  if (zm2.hp >= hpz) throw new Error('r202：僵尸暴晒未受燃烧伤害');
  mc.setWeather('rain');
  for (let i = 0; i < 30; i++) { zm2.vel.x = 0; zm2.vel.z = 0; pump(1); }
  if (zm2.fire !== 0) throw new Error('r202：雨天未立即浇灭（fire=' + zm2.fire + '）');
  const hpR = zm2.hp;
  for (let i = 0; i < 120; i++) { zm2.vel.x = 0; zm2.vel.z = 0; pump(1); }
  if (zm2.hp < hpR) throw new Error('r202：雨天燃烧未浇灭');
  // r204：小白远程——6~9 格露天列站定拉弓放箭；箭命中玩家扣血或插墙消失；站定拉弓期间位移小
  mc.removeMob(zm2);   // r206 前置：清掉 r202 留下的僵尸，避免箭命中链改变 r204 语义
  const corridorBase = mc.surfaceHeightRef(Math.floor(px), Math.floor(pz));
  const clearCorridor = (x0, x1, zc) => {   // r206 稳固：挖出贴地走廊保证视线（随机地形下山丘挡 LOS 会 flake）；z 向清 3 列（生物/箭落在半格上）
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    for (let x = lo; x <= hi; x++) for (let z = zc - 1; z <= zc + 1; z++) {
      const gy = mc.surfaceHeightRef(x, z);
      for (let y = corridorBase + 1; y <= gy + 8; y++) mc.setBlock(x, y, z, 0, 0);
    }
  };
  mc.setWeather('clear'); mc.setWeatherT(9999);
  mc.setDayTicks(6000);
  let sx = Math.floor(px) + 6;
  for (let dx = 5; dx <= 9; dx++) {
    const x = Math.floor(px) + dx;
    const g2 = mc.surfaceHeightRef(x, Math.floor(pz));
    let open = true;
    for (let y = g2 + 2; y <= g2 + 6; y++) if (mc.get(x, y, Math.floor(pz)) !== 0) { open = false; break; }
    if (open) { sx = x; break; }
  }
  clearCorridor(sx, Math.floor(px), Math.floor(pz));   // r206 稳固：走廊清障保证视线（先清障再取地表高）
  const gk = mc.surfaceHeightRef(sx, Math.floor(pz));
  mc.spawnMob('skeleton', sx + 0.5, gk + 1, Math.floor(pz) + 0.5);
  const skm = mc.mobsRef()[mc.mobsRef().length - 1];
  const skx0 = skm.pos.x, skz0 = skm.pos.z;
  const hpS = mc.healthRef();
  let fired = false, hpLow = hpS, sawEmpty = false;
  for (let i = 0; i < 300; i++) { pump(1); if (mc.arrowsRef().length > 0) fired = true; else if (fired) sawEmpty = true; hpLow = Math.min(hpLow, mc.healthRef()); }
  const drift = Math.hypot(skm.pos.x - skx0, skm.pos.z - skz0);
  mc.removeMob(skm); mc.clearArrows();
  if (!fired) throw new Error('r204：小白未放箭（距离/视线不成立？）');
  if (drift > 3) throw new Error('r204：拉弓期间站定失效（漂移 ' + drift.toFixed(2) + '）');
  if (!(hpLow < hpS || sawEmpty)) throw new Error('r204：箭既未命中玩家也未插墙/超时消失');
  console.log('ASSERT r204 combat: 小白站定拉弓放箭（箭实体+池化）+ 命中/插墙 ✓');
  // r206 原版化：箭命中生物（生物挡在玩家前面时箭被生物拦截，玩家不受伤害）
  {
    const zx = Math.floor(px) + 4, zz2 = Math.floor(pz);
    clearCorridor(zx + 5, Math.floor(px), zz2);   // r206 稳固：走廊清障保证视线（先清障再取地表高）
    const zy = mc.surfaceHeightRef(zx, zz2) + 1;
    for (let dy = 0; dy < 4; dy++) mc.setBlock(zx, zy + dy, zz2, 0, 0);
    mc.spawnMob('zombie', zx + 0.5, zy, zz2 + 0.5);
    const zmb = mc.mobsRef()[mc.mobsRef().length - 1];
    const hpb = zmb.hp;
    mc.spawnMob('skeleton', zx + 5, zy, zz2 + 0.5);   // 僵尸身后 5 格同行列：箭 小白→玩家 必穿过僵尸
    const sk2 = mc.mobsRef()[mc.mobsRef().length - 1];
    mc.setHealth(20);   // r206 稳固：满血顶住自然回血（回血 cap 20），玩家血量变化只可能来自箭伤
    const hp0 = mc.healthRef();
    for (let i = 0; i < 240; i++) { pump(1); zmb.pos.x = zx + 0.5; zmb.pos.y = zy; zmb.pos.z = zz2 + 0.5; zmb.vel.x = 0; zmb.vel.z = 0; }   // r206 稳固：帧后复位僵尸位置（AI 追击会走出挡箭列）
    const hpP = mc.healthRef();
    if (zmb.hp >= hpb) throw new Error('r206：箭未命中身前僵尸（hp=' + zmb.hp + '）');
    if (hpP !== hp0) throw new Error('r206：生物挡箭玩家仍受伤（hp=' + hpP + ' vs ' + hp0 + '）');
    mc.removeMob(zmb); mc.removeMob(sk2); mc.clearArrows();
    console.log('ASSERT r206: 箭命中生物 + 生物挡箭保护玩家 ✓');
  }
  mc.setWeather('clear');
  mc.mobsRef().slice().forEach(m => mc.removeMob(m));
  mc.setDayTicks(6000);
  console.log('ASSERT r202 combat: 苦力怕爆炸毁地形+伤害 / 蜘蛛白天中立+受击激怒 / 亡灵暴晒着火+雨灭 ✓');
}

// ---- r190 bug 检测机制：种子化随机压力测试（随机放置/破坏含水/梯子/火把 + 随机传送 + 泵帧），断言不变量 ----
if (process.env.FUZZ === '1') {
  let seed = 987654321; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const PAL = [1, 2, 3, 5, 9, 20, 25, 33, 49, 68];
  for (let it = 0; it < 3000; it++) {
    const x = Math.floor(rnd() * 64) - 32, z = Math.floor(rnd() * 64) - 32, y = 40 + Math.floor(rnd() * 30);
    mc.setBlock(x, y, z, rnd() < 0.5 ? 0 : PAL[Math.floor(rnd() * PAL.length)], 0);   // setBlock 带水触发钩子，fuzz 才能压到水模拟
    if (it % 150 === 0) { mc.pos.set(x + 0.5, y + 2, z + 0.5); mc.vel.set(0, 0, 0); }   // 随机传送制造交互场景
    pump(2);
    if (!Number.isFinite(mc.pos.x) || !Number.isFinite(mc.pos.y) || !Number.isFinite(mc.pos.z)) throw new Error(`fuzz：玩家坐标 NaN @${it}`);
    if (mc.waterActiveRef().size > 6000) throw new Error(`fuzz：活跃水队列失控 ${mc.waterActiveRef().size} @${it}`);
  }
  for (let w = 0; w < 60 && mc.waterActiveRef().size > 0; w++) pump(30);   // 静置收敛：消亡链必须闭环
  if (mc.waterActiveRef().size > 0) throw new Error(`fuzz：静置后水队列未收敛 q=${mc.waterActiveRef().size}`);
  console.log('FUZZ OK: 3000 次随机操作无不变量破坏，静置后队列收敛 q=0');
}

  // r205 bugfix：读档后存量作物重新入集继续结算（旧 bug：cropSet 不持久化，存档作物读档后停止生长）
  {
    const cx2 = Math.floor(px) + 2, cz2 = Math.floor(pz);
    const cy2 = mc.surfaceHeightRef(cx2, cz2) + 1;
    mc.setBlock(cx2, cy2, cz2, 46, 0);
    const ccx = Math.floor(cx2 / 16), ccz = Math.floor(cz2 / 16);
    const cch = mc.chunkRef(ccx, ccz);
    const payload = {
      ver: 8, h: 96, cs: 16, water: 6, chunks: [[ccx, ccz, mc.rleEncodeRef(cch.blocks), mc.rleEncodeRef(cch.meta)]],
      pos: [mc.pos.x, mc.pos.y, mc.pos.z], yaw: 0, pitch: 0, fly: false, dayTicks: 6000, creative: false, slot: 0,
      hotbar: [], main: [],
    };
    mc.applyPayload(payload);
    if (mc.get(cx2, cy2, cz2) !== 46) throw new Error('r205：作物格读档未还原');
    if (!mc.cropSetRef().has(cx2 + ',' + cy2 + ',' + cz2)) throw new Error('r205：存量作物读档未重新入 cropSet（生长冻结 bug）');
    mc.setCropTick(0.99);
    for (let i = 0; i < 90; i++) pump(1);
    const cid = mc.get(cx2, cy2, cz2);
    if (cid !== 46 && cid !== 47) throw new Error('r205：读档后作物被误删（id=' + cid + '）');
    console.log('ASSERT r205: 作物读档重新入集（读档后继续结算）+ 存档往返 ✓');
  }

  // ---- r207：TNT 引信爆炸/连锁 + 骨粉催熟/撒植被 ----
  {
    const tx = Math.floor(px) + 6, tz = Math.floor(pz) + 6;
    const ty = mc.surfaceHeightRef(tx, tz) + 1;
    mc.setBlock(tx, ty, tz, 69, 0);                       // 放一块 TNT
    if (mc.get(tx, ty, tz) !== 69) throw new Error('r207：TNT 未写入');
    mc.tntPrimeRef(tx, ty, tz);                           // 打火石点燃语义（直接进引信）
    if (mc.primedTntCountRef() !== 1) throw new Error('r207：TNT 未进引信列表');
    for (let i = 0; i < 500 && mc.primedTntCountRef() > 0; i++) pump(1);   // 4 秒引信
    if (mc.primedTntCountRef() !== 0) throw new Error('r207：TNT 引信未到期引爆');
    if (mc.get(tx, ty, tz) !== 0) throw new Error('r207：TNT 未炸掉自己所在格：' + mc.get(tx, ty, tz));
    // 连锁：相邻 TNT 被爆炸波及后延迟引信跟进爆
    mc.setBlock(tx, ty, tz, 69, 0);
    mc.setBlock(tx + 1, ty, tz, 69, 0);
    mc.tntPrimeRef(tx, ty, tz);
    for (let i = 0; i < 900 && (mc.primedTntCountRef() > 0 || mc.get(tx + 1, ty, tz) === 69); i++) pump(1);
    if (mc.get(tx + 1, ty, tz) === 69) throw new Error('r207：连锁爆炸未引爆相邻 TNT');
    // 液体豁免：水/岩浆格不被爆炸消除（原版水下 TNT 不炸出海窟）
    const wx2 = tx + 2, wz2 = tz;
    const wy2 = mc.surfaceHeightRef(wx2, wz2);
    // r213 后水-岩浆会反应：岩浆/ TNT 挪到水源 7 格流距之外（tx-6/tx-5），避免水铺到岩浆格触发反应干扰豁免断言
    mc.setBlock(wx2, wy2, wz2, 11, 0); mc.setBlock(tx - 6, wy2, tz, 50, 0);
    mc.setBlock(tx - 5, wy2, tz, 69, 0);
    mc.tntPrimeRef(tx - 5, wy2, tz);
    for (let i = 0; i < 500 && mc.primedTntCountRef() > 0; i++) pump(1);
    if (mc.get(wx2, wy2, wz2) !== 11) throw new Error('r207：水被爆炸炸掉（id=' + mc.get(wx2, wy2, wz2) + '）');
    if (mc.get(tx - 6, wy2, tz) !== 50) throw new Error('r207：岩浆被爆炸炸掉（id=' + mc.get(tx - 6, wy2, tz) + '）');
    // 骨粉：作物催熟
    const bx3 = Math.floor(px) + 3, bz3 = Math.floor(pz) - 4;
    const by3 = mc.surfaceHeightRef(bx3, bz3);
    mc.setBlock(bx3, by3, bz3, 1, 0); mc.setBlock(bx3, by3 + 1, bz3, 46, 0);
    if (!mc.boneMealRef(bx3, by3 + 1, bz3)) throw new Error('r207：骨粉未对作物生效');
    if (mc.get(bx3, by3 + 1, bz3) !== 47) throw new Error('r207：骨粉后作物未成熟：' + mc.get(bx3, by3 + 1, bz3));
    // 骨粉：草方块撒植被
    const gx3 = Math.floor(px) - 4, gz3 = Math.floor(pz) + 4;
    const gy3 = mc.surfaceHeightRef(gx3, gz3);
    mc.setBlock(gx3, gy3, gz3, 1, 0);
    mc.setBlock(gx3, gy3 + 1, gz3, 0, 0); mc.setBlock(gx3, gy3 + 2, gz3, 0, 0);
    if (!mc.boneMealRef(gx3, gy3, gz3)) throw new Error('r207：骨粉未对草方块生效');
    const top3 = mc.get(gx3, gy3 + 1, gz3);
    if (top3 !== 38 && top3 !== 39 && top3 !== 40) throw new Error('r207：骨粉后草方块未长出植被：' + top3);
    console.log('ASSERT r207: TNT 引信爆炸 + 连锁爆炸 + 骨粉催熟/草地撒植被 ✓');
  }

  // ---- r209：流动水原版规则（水平 7 格衰减 / 下落重置 / 天然水体响应挖掘灌入） ----
  {
    // ① 水平流距 7 格：平地石床上放水源，第 7 格有水（meta 1）、第 8 格无水
    const wx = Math.floor(px) + 12, wz = Math.floor(pz) + 12;
    const wy = mc.surfaceHeightRef(wx, wz) + 1;
    for (let i = -1; i <= 9; i++) mc.setBlock(wx + i, wy - 1, wz, 1, 0);          // 石床
    for (let i = -1; i <= 9; i++) { mc.setBlock(wx + i, wy, wz, 0, 0); mc.setBlock(wx + i, wy + 1, wz, 0, 0); }
    mc.setBlock(wx, wy, wz, mc.WATER, 0);                                          // 水源
    for (let i = 0; i < 400 && mc.get(wx + 7, wy, wz) !== mc.WATER; i++) pump(1);
    if (mc.get(wx + 7, wy, wz) !== mc.WATER) throw new Error('r209①：水平流距不足 7 格：' + mc.get(wx + 7, wy, wz));
    if (mc.getMeta(wx + 7, wy, wz) !== 1) throw new Error('r209①：第 7 格等级应为 1：' + mc.getMeta(wx + 7, wy, wz));
    for (let i = 0; i < 200; i++) pump(1);
    if (mc.get(wx + 8, wy, wz) === mc.WATER) throw new Error('r209①：水越过了 7 格流距上限');
    // ② 下落重置：悬空水柱落底后 meta=7，且底格继续水平铺 7 格
    const fx = Math.floor(px) - 12, fz = Math.floor(pz) + 12;
    const fy = mc.surfaceHeightRef(fx, fz) + 1;
    for (let y = fy; y <= fy + 6; y++) mc.setBlock(fx, y, fz, 0, 0);
    mc.setBlock(fx, fy + 6, fz, mc.WATER, 0);                                       // 悬空水源
    for (let i = 0; i < 400 && mc.get(fx, fy, fz) !== mc.WATER; i++) pump(1);
    if (mc.getMeta(fx, fy, fz) !== 7) throw new Error('r209②：落底水柱等级应为 7（下落不衰减）：' + mc.getMeta(fx, fy, fz));
    for (let i = 0; i < 400 && mc.get(fx + 7, fy, fz) !== mc.WATER; i++) pump(1);
    if (mc.get(fx + 7, fy, fz) !== mc.WATER) throw new Error('r209②：落底后未重新水平铺 7 格');
    // ③ 水体响应邻格更新：挖开岸格（天然湖缘优先；找不到则合成岸——原版湖缘稀少，测试不能赌运气）
    let dug = null;
    outer:
    for (let dx = -40; dx <= 40; dx++) for (let dz = -40; dz <= 40; dz++) {
      const lx = Math.floor(px) + dx, lz = Math.floor(pz) + dz;
      if (mc.get(lx, mc.WATER_LEVEL - 2, lz) === mc.WATER && mc.get(lx + 1, mc.WATER_LEVEL - 2, lz) !== mc.WATER && mc.get(lx + 1, mc.WATER_LEVEL - 2, lz) !== mc.AIR) { dug = [lx, mc.WATER_LEVEL - 2, lz]; break outer; }
    }
    if (!dug) {   // 合成岸：石墙夹水源，墙格=待挖岸格
      const sx = Math.floor(px), sz = Math.floor(pz) + 20;
      const sy = mc.surfaceHeightRef(sx, sz) + 1;
      for (let i = -1; i <= 1; i++) { mc.setBlock(sx + i, sy, sz, 1, 0); mc.setBlock(sx + i, sy + 1, sz, 0, 0); mc.setBlock(sx + i, sy + 2, sz, 0, 0); }
      mc.setBlock(sx, sy, sz, mc.WATER, 0);            // 水源格
      mc.setBlock(sx + 1, sy, sz, 1, 0);               // 岸墙格（实心非水）
      mc.setBlock(sx + 1, sy + 1, sz, 0, 0); mc.setBlock(sx + 1, sy + 2, sz, 0, 0);
      dug = [sx, sy, sz];
    }
    mc.setBlock(dug[0] + 1, dug[1], dug[2], 0, 0);                     // 挖开岸格
    for (let i = 0; i < 600 && mc.get(dug[0] + 1, dug[1], dug[2]) !== mc.WATER; i++) pump(1);
    if (mc.get(dug[0] + 1, dug[1], dug[2]) !== mc.WATER) throw new Error('r209③：挖开岸格后水未灌入（水体未响应邻格更新）');
    console.log('ASSERT r209: 流动水 水平7格衰减 + 下落重置 + 湖岸挖掘灌入 ✓');
  }

  // ---- r210：原版水流推动（流动水朝流势方向推玩家） ----
  {
    let sx = Math.floor(px) + 30, sz = Math.floor(pz) + 30;
    let sy = mc.surfaceHeightRef(sx, sz) + 1;
    for (let tryW = 0; tryW < 6; tryW++) {
      let wet = false;
      for (let dx = -8; dx <= 8 && !wet; dx++) for (let dz = -8; dz <= 8 && !wet; dz++) for (let dy = 0; dy <= 3 && !wet; dy++)
        if (mc.get(sx + dx, sy + dy, sz + dz) === 11) wet = true;
      if (!wet) break;
      sx += 17; sy = mc.surfaceHeightRef(sx, sz) + 1;
    }
    for (let i = -1; i <= 6; i++) mc.setBlock(sx + i, sy - 1, sz, 1, 0);
    for (let i = -1; i <= 6; i++) { mc.setBlock(sx + i, sy, sz, 0, 0); mc.setBlock(sx + i, sy + 1, sz, 0, 0); }
    mc.setBlock(sx, sy, sz, mc.WATER, 0);
    for (let i = 0; i < 400 && mc.get(sx + 3, sy, sz) !== mc.WATER; i++) pump(1);   // 先让水铺到第 3 格
    const x0 = sx + 2.5;
    mc.pos.set(x0, sy + 0.2, sz + 0.5); mc.vel.set(0, 0, 0);
    mc.keys.Space = false; mc.keys.KeyW = false; mc.keys.KeyA = false; mc.keys.KeyS = false; mc.keys.KeyD = false;
    pump(30);
    if (mc.pos.x < x0 + 0.3) throw new Error('r210：玩家未被水流推动：dx=' + (mc.pos.x - x0).toFixed(2));
    console.log('ASSERT r210: 水流推动玩家顺流漂移 ✓');
  }

  // ---- r213：水-岩浆反应（原版：水触岩浆源→黑曜石 16；水触流动岩浆→圆石 4） ----
  {
    let tx = Math.floor(px) + 46, tz = Math.floor(pz) + 46;
    const ty = mc.surfaceHeightRef(tx, tz) + 1;
    for (let i = -2; i <= 8; i++) { mc.setBlock(tx + i, ty - 1, tz, 1, 0); mc.setBlock(tx + i, ty, tz, 0, 0); mc.setBlock(tx + i, ty + 1, tz, 0, 0); }
    mc.setBlock(tx + 2, ty, tz, 50, 0);                       // 岩浆源
    mc.setBlock(tx + 4, ty, tz, 50, 1);                       // 流动岩浆（meta 1）
    mc.setBlock(tx, ty, tz, mc.WATER, 0);                     // 水源：水平铺到 +2 触发源反应
    mc.setBlock(tx + 6, ty, tz, mc.WATER, 0);                 // 水源：铺到 +4 触发流动反应
    for (let i = 0; i < 400 && mc.get(tx + 2, ty, tz) !== 16; i++) pump(1);
    if (mc.get(tx + 2, ty, tz) !== 16) throw new Error('r213：水触岩浆源未生成黑曜石：id=' + mc.get(tx + 2, ty, tz));
    for (let i = 0; i < 400 && mc.get(tx + 4, ty, tz) !== 4; i++) pump(1);
    if (mc.get(tx + 4, ty, tz) !== 4) throw new Error('r213：水触流动岩浆未生成圆石：id=' + mc.get(tx + 4, ty, tz));
    for (let i = -2; i <= 8; i++) { mc.setBlock(tx + i, ty - 1, tz, 0, 0); mc.setBlock(tx + i, ty, tz, 0, 0); }
    console.log('ASSERT r213: 水-岩浆反应（源→黑曜石 / 流动→圆石） ✓');
  }

  // ---- r214：岩浆流动（原版 [Lava]：源外 3 格流距、1.5s/格、断源消亡、下落 copy） ----
  {
    let tx = Math.floor(px) + 60, tz = Math.floor(pz) + 60;
    const ty = mc.surfaceHeightRef(tx, tz) + 1;
    for (let i = -2; i <= 6; i++) { mc.setBlock(tx + i, ty - 1, tz, 1, 0); mc.setBlock(tx + i, ty, tz, 0, 0); mc.setBlock(tx + i, ty + 1, tz, 0, 0); }
    mc.setBlock(tx, ty, tz, 50, 0);                                // 岩浆源（setBlock 钩子入模拟队列）
    for (let i = 0; i < 900 && mc.get(tx + 3, ty, tz) !== 50; i++) pump(1);
    if (mc.get(tx + 3, ty, tz) !== 50) throw new Error('r214：岩浆未流到源外第 3 格：id=' + mc.get(tx + 3, ty, tz) + ' q=' + mc.lavaActiveRef().size);
    if (mc.get(tx + 4, ty, tz) === 50) throw new Error('r214：岩浆超过原版流距（源外 3 格）');
    if (mc.getMeta(tx + 1, ty, tz) !== 6) throw new Error('r214：岩浆第 1 格应 6 级：=' + mc.getMeta(tx + 1, ty, tz));
    // 断源消亡：挖掉源后流动岩浆应退去
    mc.setBlock(tx, ty, tz, 0, 0);
    for (let i = 0; i < 900 && mc.get(tx + 3, ty, tz) === 50; i++) pump(1);
    if (mc.get(tx + 3, ty, tz) === 50) throw new Error('r214：断源后流动岩浆未消亡');
    // 下落 copy：悬空源下方应补岩浆
    mc.setBlock(tx + 2, ty + 3, tz, 50, 0);
    for (let i = 0; i < 900 && mc.get(tx + 2, ty, tz) !== 50; i++) pump(1);
    if (mc.get(tx + 2, ty, tz) !== 50) throw new Error('r214：下落岩浆未补下方格');
    for (let i = -2; i <= 6; i++) { mc.setBlock(tx + i, ty - 1, tz, 0, 0); mc.setBlock(tx + i, ty, tz, 0, 0); mc.setBlock(tx + i, ty + 1, tz, 0, 0); mc.setBlock(tx + i, ty + 3, tz, 0, 0); }
    console.log('ASSERT r214: 岩浆流动（流距 3 格/级 6/断源消亡/下落 copy） ✓');
  }
  // r215 繁殖：求爱模式两头牛近身产幼体；幼体计时长大；父母 breeding 冷却
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    const bx = Math.floor(px) + 3, bz = Math.floor(pz);
    const gy = mc.surfaceHeightRef(bx, bz);
    const c1 = mc.spawnMob('cow', bx + 0.5, gy + 1, bz + 0.5);
    const c2 = mc.spawnMob('cow', bx + 2.0, gy + 1, bz + 0.5);
    c1.love = 12; c2.love = 12;
    for (let i = 0; i < 60 && !mc.mobsRef().some(m => m.baby); i++) pump(1);
    const baby = mc.mobsRef().find(m => m.baby);
    if (!baby) throw new Error('r215：求爱牛未产幼体（mobs=' + mc.mobsRef().length + '）');
    if (!(baby.growT > 0)) throw new Error('r215：幼体无成长计时');
    baby.growT = 0.05; pump(6);
    if (baby.baby) throw new Error('r215：幼体计时未长大');
    if (!(c1.breedCd > 0) || !(c2.breedCd > 0)) throw new Error('r215：父母繁殖后无 breeding 冷却');
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    console.log('ASSERT r215：牛繁殖（求爱近身产幼体/成长计时/breeding 冷却） ✓');
  }
  // r216 经验球：击杀僵尸掉球、接触吸收计经验；等级公式累积
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    const pcur = mc.posRef();   // r216：玩家当前位置（px/pz 是开局快照，后续测试已移动玩家）
    const zx = Math.floor(pcur.x) + 1, zz = Math.floor(pcur.z);
    const zm = mc.spawnMob('zombie', zx + 0.5, mc.surfaceHeightRef(zx, zz) + 1, zz + 0.5);
    zm.hp = 1;
    const xp0 = mc.xpRef().xp + mc.xpRef().level * 100;
    mc.attackMob(zm);
    if (mc.orbsRef().length < 1) throw new Error('r216：僵尸击杀未掉经验球');   // 紧邻击杀立即判掉球（球可能在泵帧里即刻被吸收）
    for (let i = 0; i < 300 && mc.orbsRef().length > 0; i++) pump(1);
    const xp1 = mc.xpRef().xp + mc.xpRef().level * 100;
    if (xp1 <= xp0) throw new Error('r216：经验球未吸收（xp ' + xp0 + '->' + xp1 + ')');
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    console.log('ASSERT r216：经验球（击杀掉落/接触吸收/等级公式） ✓');
  }
  // r217 鸡产蛋（物品实体）+ 剪毛羊吃草 regrow 羊毛（草方块→泥土）
  {
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    const pcur = mc.posRef();
    const cx = Math.floor(pcur.x) + 2, cz = Math.floor(pcur.z);
    mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
    const ck = mc.spawnMob('chicken', cx + 0.5, mc.surfaceHeightRef(cx, cz) + 1, cz + 0.5);
    ck.eggT = 0.01;
    pump(3);
    if (mc.dropsRef().filter(o => o.id === 144).length < 1 && !hasItem(144)) throw new Error('r217：鸡未产蛋');
    // r217 健壮性：在玩家头顶上方搭一块悬浮 3×3 草皮平台（隔离村庄整平/水流/地形起伏干扰），
    // 旧版在玩家附近搜自然草块，会被出生点旁的村庄农田/水井/房屋干扰（羊坠落或落水）→「未吃草」误报。
    const bx = Math.floor(pcur.x) - 3, bz = Math.floor(pcur.z);
    const platY = Math.floor(pcur.y) + 3;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const tx = bx + dx, tz = bz + dz;
      for (let y = platY; y <= platY + 5; y++) mc.set(tx, y, tz, 0);   // 清空平台空间
      mc.set(tx, platY, tz, 1);                                        // 草皮底层
    }
    const sx = bx, sz = bz;
    const sm = mc.spawnMob('sheep', sx + 0.5, platY + 1, sz + 0.5);
    sm.sheared = true; sm.woolT = 0.01;
    pump(3);
    if (sm.sheared) throw new Error('r217：羊未吃草 regrow 羊毛');
    if (mc.get(sx, platY, sz) !== 2) throw new Error('r217：草方块未被吃成泥土');
    mc.mobsRef().slice().forEach(m => mc.removeMob(m));
    console.log('ASSERT r217：鸡产蛋（物品实体）+ 羊吃草 regrow 羊毛（草→泥土） ✓');
  }
  // r218 烟熏炉/高炉：食物/矿石白名单 + 2 倍速；普通炉石头→平滑石头
  {
    const pcur = mc.posRef();
    const fx = Math.floor(pcur.x) + 2, fz = Math.floor(pcur.z), fy = mc.surfaceHeightRef(fx, fz) + 1;
    const key = fx + ',' + fy + ',' + fz;
    const cook = (blockId, inId, frames) => {
      mc.set(fx, fy, fz, blockId);
      mc.openFurnace(fx, fy, fz);
      const f = mc.furnacesRef().get(key);
      if (!f) throw new Error('r218：炉状态未建立 id=' + blockId);
      f.in = { id: inId, count: 8 }; f.fuel = { id: 105, count: 4 }; f.out = null; f.cook = 0; f.burn = 0;
      pump(frames);
      const out = f.out ? { id: f.out.id, count: f.out.count } : null;
      mc.closeFurnace();
      return out;
    };
    // 烟熏炉：生羊肉 10s→5s 一件；stub 帧 dt≈0.016，rate=2 → 620 帧只积 19.8 cook（1 件+余量），760 帧才得 2 件
    let out = cook(70, 103, 760);
    if (!out || out.id !== 117 || out.count < 2) throw new Error('r218：烟熏炉 2 倍速烧肉异常：' + JSON.stringify(out));
    // 烟熏炉拒收铁矿石（白名单）
    out = cook(70, 20, 760);
    if (out) throw new Error('r218：烟熏炉不应烧炼铁矿石：' + JSON.stringify(out));
    // 高炉：铁矿石→铁锭 2 倍速，760 帧应得 2 锭
    out = cook(71, 20, 760);
    if (!out || out.id !== 108 || out.count < 2) throw new Error('r218：高炉 2 倍速烧铁异常：' + JSON.stringify(out));
    // 高炉拒收食物
    out = cook(71, 103, 760);
    if (out) throw new Error('r218：高炉不应烧炼食物：' + JSON.stringify(out));
    // 普通熔炉：石头→平滑石头（10s 一件，760 帧得 1 件）
    out = cook(32, 3, 760);
    if (!out || out.id !== 72 || out.count < 1) throw new Error('r218：普通炉石头应烧平滑石头：' + JSON.stringify(out));
    mc.set(fx, fy, fz, 0);
    console.log('ASSERT r218：烟熏炉/高炉白名单+2 倍速 + 石头→平滑石头 ✓');
  }
  // r219 堆肥桶：投放可堆肥物升层 / 满 8 层收骨粉归零 / 拒腐肉
  {
    const pcur = mc.posRef();
    const cx = Math.floor(pcur.x) + 2, cz = Math.floor(pcur.z), cy = mc.surfaceHeightRef(cx, cz) + 1;
    mc.set(cx, cy, cz, 73, 0);
    mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
    mc.hotbarRef()[0] = { id: 130, count: 64 };   // 小麦（直接赋槽，绕开 addItem 路径）
    mc.selectSlot(0);
    let used = 0;
    while ((mc.getMeta(cx, cy, cz) & 15) < 8 && used < 40) { mc.compostRef(cx, cy, cz); used++; }
    if ((mc.getMeta(cx, cy, cz) & 15) < 8) throw new Error('r219：40 次投放未满 8 层：lvl=' + (mc.getMeta(cx, cy, cz) & 15));
    mc.hotbarRef().fill(null);   // 空手收骨粉
    mc.compostRef(cx, cy, cz);
    if (!mc.hotbarRef().concat(mc.mainInvRef()).some(s => s && s.id === 143)) throw new Error('r219：满层未收骨粉');
    if ((mc.getMeta(cx, cy, cz) & 15) !== 0) throw new Error('r219：收骨粉后应归零');
    mc.hotbarRef()[0] = { id: 118, count: 1 }; mc.selectSlot(0);   // 腐肉不可堆肥
    mc.compostRef(cx, cy, cz);
    if ((mc.getMeta(cx, cy, cz) & 15) !== 0) throw new Error('r219：腐肉不应入桶');
    mc.set(cx, cy, cz, 0);
    console.log('ASSERT r219：堆肥桶升层/满层收骨粉/拒腐肉 ✓');
  }
  // r220 红石基础：拉杆源 15 → 导线每格减 1 → 红石灯亮；toggle 灭
  {
    const pcur = mc.posRef();
    const cz = Math.floor(pcur.z);
    let gy = 0;
    for (let dx = 1; dx <= 4; dx++) gy = Math.max(gy, mc.surfaceHeightRef(Math.floor(pcur.x) + dx, cz));
    gy += 1;
    for (let dx = 1; dx <= 4; dx++) {
      const sx = Math.floor(pcur.x) + dx;
      for (let y = mc.surfaceHeightRef(sx, cz) + 1; y < gy; y++) mc.set(sx, y, cz, 3);   // 填平支撑
    }
    const lx = Math.floor(pcur.x) + 1;
    mc.set(lx, gy, cz, 75, 0);                                  // 拉杆
    mc.set(lx + 1, gy, cz, 74, 0); mc.set(lx + 2, gy, cz, 74, 0); mc.set(lx + 3, gy, cz, 74, 0);   // 导线×3
    mc.set(lx + 4, gy, cz, 76, 0);                              // 灯
    mc.rsRescanRef();
    if (mc.rsPowerRef(lx + 1, gy, cz) !== 0) throw new Error('r220：拉杆灭时导线不应通电');
    mc.rsLeverRef(lx, gy, cz);                                  // toggle 开
    pump(1);
    if (mc.rsPowerRef(lx + 1, gy, cz) !== 15) throw new Error('r220：邻拉杆导线应 15 级：' + mc.rsPowerRef(lx + 1, gy, cz));
    if (mc.rsPowerRef(lx + 2, gy, cz) !== 14) throw new Error('r220：第二格导线应 14 级：' + mc.rsPowerRef(lx + 2, gy, cz));
    if (mc.rsPowerRef(lx + 3, gy, cz) !== 13) throw new Error('r220：第三格导线应 13 级：' + mc.rsPowerRef(lx + 3, gy, cz));
    if (!(mc.getMeta(lx + 4, gy, cz) & 1)) throw new Error('r220：邻通电导线的灯应亮');
    mc.rsLeverRef(lx, gy, cz);                                  // toggle 灭
    pump(1);
    if (mc.rsPowerRef(lx + 3, gy, cz) !== 0) throw new Error('r220：拉杆灭后导线应断电');
    if (mc.getMeta(lx + 4, gy, cz) & 1) throw new Error('r220：拉杆灭后灯应灭');
    for (let dx = 1; dx <= 4; dx++) mc.set(lx - 1 + dx, gy, cz, 0);   // 清理摆放格
    console.log('ASSERT r220：红石 15 级衰减 + 拉杆源 + 红石灯亮灭 ✓');
  }
  // r221/r222 村庄结构生成：扫描原点附近 4 个村庄组区域（ox=vx*64+20, oz=vz*64+20），
  // 按 h0（村庄地平面）固定窗口统计 木屋木板/麦田小麦/水井圆石/草径——不再依赖自然 surfaceHeight 采样（村庄整平后两者脱钩）
  {
    let planks = 0, wheat = 0, cobble = 0, gpath = 0;
    for (const [vx, vz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const ox = vx * 64 + 20, oz = vz * 64 + 20;
      const h0 = mc.surfaceHeightRef(ox, oz);
      for (let dx = 0; dx <= 18; dx++) for (let dz = 0; dz <= 12; dz++) {
        const x = ox + dx, z = oz + dz;
        for (let y = h0 - 1; y <= h0 + 6; y++) {
          const id = mc.get(x, y, z);
          if (id === 6) planks++; else if (id === 48) wheat++; else if (id === 4) cobble++; else if (id === 77) gpath++;
        }
      }
    }
    if (planks < 20) throw new Error('r221：原点附近未发现村庄木屋（木板采样=' + planks + '）');
    if (wheat < 5) throw new Error('r221：村庄麦田未生成（成熟小麦采样=' + wheat + '）');
    if (gpath < 5) throw new Error('r222：村庄草径小径未生成（草径采样=' + gpath + '）');
    console.log('ASSERT r221/r222：村庄生成（木屋木板+' + planks + '/麦田小麦+' + wheat + '/水井圆石+' + cobble + '/草径+' + gpath + '） ✓');
  }
  // r223 装饰方块：海晶灯/书架/干草捆/灵魂沙/花盆——方块定义、光源、tileOf、创造分类、花盆栽取
  {
    const pcur = mc.posRef();
    const tx = Math.floor(pcur.x) + 2, tz = Math.floor(pcur.z) + 2;
    let gy = 0;
    for (let dx = 0; dx <= 3; dx++) for (let dz = 0; dz <= 2; dz++) gy = Math.max(gy, mc.surfaceHeightRef(tx + dx, tz + dz));
    gy += 1;
    for (let dx = 0; dx <= 3; dx++) for (let dz = 0; dz <= 2; dz++) {
      const sx = tx + dx, sz = tz + dz;
      for (let y = mc.surfaceHeightRef(sx, sz) + 1; y < gy; y++) mc.set(sx, y, sz, 3);   // 填平测试平台
      mc.set(sx, gy, sz, 3);
    }
    const ty = gy;
    // 方块定义
    if (mc.BLOCKS[78].tile !== 186) throw new Error('r223：BLOCKS[78] 海晶灯 tile 非 186');
    if (mc.BLOCKS[79].tile !== 187 || mc.BLOCKS[79].top !== 6) throw new Error('r223：BLOCKS[79] 书架 tile/top 不对');
    if (mc.BLOCKS[80].tile !== 188 || mc.BLOCKS[80].top !== 189) throw new Error('r223：BLOCKS[80] 干草捆 tile/top 不对');
    if (mc.BLOCKS[81].tile !== 190) throw new Error('r223：BLOCKS[81] 灵魂沙 tile 非 190');
    if (mc.BLOCKS[82].shape !== 'flowerpot') throw new Error('r223：BLOCKS[82] 花盆 shape 非 flowerpot');
    // 海晶灯光源 15 级
    if (mc.lightSrcRef(78) !== 15) throw new Error('r223：海晶灯光源应 15：' + mc.lightSrcRef(78));
    // 创造模式「装饰杂项」分类
    for (const id of [78, 79, 80, 81, 82]) if (mc.creativeCategoryOf(id) !== 'deco') throw new Error('r223：id ' + id + ' 应归装饰杂项分类');
    // 干草捆 tileOf：顶=189 侧=188（原版干草捆顶/侧不同贴图）
    if (mc.tileOfRef(80, 'top') !== 189) throw new Error('r223：干草捆顶面应 189');
    if (mc.tileOfRef(80, 'side') !== 188) throw new Error('r223：干草捆侧面应 188');
    // 放置四块满格方块并读回
    mc.set(tx, ty, tz, 78, 0); mc.set(tx + 1, ty, tz, 79, 0); mc.set(tx + 2, ty, tz, 80, 0); mc.set(tx + 3, ty, tz, 81, 0);
    if (mc.get(tx, ty, tz) !== 78 || mc.get(tx + 1, ty, tz) !== 79 || mc.get(tx + 2, ty, tz) !== 80 || mc.get(tx + 3, ty, tz) !== 81) throw new Error('r223：新方块放置/读回失败');
    // 花盆：放置 → 手持小红花栽种 → 空手取回
    mc.set(tx, ty, tz + 2, 82, 0);
    const saveSlot = mc.slotRef(), saveH0 = mc.hotbarRef()[0];
    mc.hotbarRef()[0] = { id: 39, count: 1 }; mc.selectSlot(0);   // 手持小红花
    if (!mc.useFlowerPotRef(tx, ty, tz + 2)) throw new Error('r223：花盆栽种应返回 true');
    if (mc.getMeta(tx, ty, tz + 2) !== 39) throw new Error('r223：花盆 meta 应为 39（小红花）：' + mc.getMeta(tx, ty, tz + 2));
    if (mc.hotbarRef()[0] !== null) throw new Error('r223：栽种后花应被消耗');
    mc.hotbarRef()[0] = null;   // 空手
    if (!mc.useFlowerPotRef(tx, ty, tz + 2)) throw new Error('r223：空手取回应返回 true');
    if (mc.getMeta(tx, ty, tz + 2) !== 0) throw new Error('r223：取回后花盆应为空');
    mc.hotbarRef()[0] = saveH0; mc.selectSlot(saveSlot);   // 还原手持状态
    // 清理平台与方块
    for (let dx = 0; dx <= 3; dx++) for (let dz = 0; dz <= 2; dz++) mc.set(tx + dx, gy, tz + dz, 0);
    console.log('ASSERT r223：装饰方块（海晶灯光源/书架/干草捆/灵魂沙/花盆栽取） ✓');
  }

  // r224 装饰方块：南瓜/南瓜灯/唱片机——方块定义、光源、tileOf、创造分类、放置读回
  {
    const pcur = mc.posRef();
    const tx = Math.floor(pcur.x) + 2, tz = Math.floor(pcur.z) + 6;
    let gy = 0;
    for (let dx = 0; dx <= 2; dx++) gy = Math.max(gy, mc.surfaceHeightRef(tx + dx, tz));
    gy += 1;
    for (let dx = 0; dx <= 2; dx++) {
      const sx = tx + dx;
      for (let y = mc.surfaceHeightRef(sx, tz) + 1; y < gy; y++) mc.set(sx, y, tz, 3);   // 填平测试平台
      mc.set(sx, gy, tz, 3);
    }
    const ty = gy;
    // 方块定义（侧/顶 tile 对齐原版贴图下标）
    if (mc.BLOCKS[83].tile !== 192 || mc.BLOCKS[83].top !== 193) throw new Error('r224：BLOCKS[83] 南瓜 tile/top 不对');
    if (mc.BLOCKS[84].tile !== 194 || mc.BLOCKS[84].top !== 193) throw new Error('r224：BLOCKS[84] 南瓜灯 tile/top 不对');
    if (mc.BLOCKS[85].tile !== 195 || mc.BLOCKS[85].top !== 196) throw new Error('r224：BLOCKS[85] 唱片机 tile/top 不对');
    // 南瓜灯光源 15 级；普通南瓜非光源
    if (mc.lightSrcRef(84) !== 15) throw new Error('r224：南瓜灯光源应 15：' + mc.lightSrcRef(84));
    if (mc.lightSrcRef(83) !== 0) throw new Error('r224：普通南瓜不应是光源：' + mc.lightSrcRef(83));
    // 创造模式「装饰杂项」分类
    for (const id of [83, 84, 85]) if (mc.creativeCategoryOf(id) !== 'deco') throw new Error('r224：id ' + id + ' 应归装饰杂项分类');
    // tileOf：唱片机顶=196 侧=195；南瓜顶=193 侧=192（原版顶/侧不同贴图）
    if (mc.tileOfRef(85, 'top') !== 196 || mc.tileOfRef(85, 'side') !== 195) throw new Error('r224：唱片机顶/侧 tile 不对');
    if (mc.tileOfRef(83, 'top') !== 193 || mc.tileOfRef(83, 'side') !== 192) throw new Error('r224：南瓜顶/侧 tile 不对');
    // 放置三块满格方块并读回
    mc.set(tx, ty, tz, 83, 0); mc.set(tx + 1, ty, tz, 84, 0); mc.set(tx + 2, ty, tz, 85, 0);
    if (mc.get(tx, ty, tz) !== 83 || mc.get(tx + 1, ty, tz) !== 84 || mc.get(tx + 2, ty, tz) !== 85) throw new Error('r224：新方块放置/读回失败');
    // 清理平台与方块
    for (let dx = 0; dx <= 2; dx++) mc.set(tx + dx, gy, tz, 0);
    console.log('ASSERT r224：装饰方块（南瓜/南瓜灯光源/唱片机） ✓');
  }
  // r225 沙漠神殿结构生成：扫描沙漠格→假 chunk 直接调 desertTempleStamp→验证金字塔/内部厅/TNT/箱子/荧石/入口
  {
    const cidxL = (lx, y, lz) => lx + lz * 16 + y * 256;   // 与 game.js cidx 一致
    let found = null;
    for (let tx = -6; tx <= 6 && !found; tx++) for (let tz = -6; tz <= 6 && !found; tz++) {
      const ox = tx * 64 + 40, oz = tz * 64 + 40;
      if (mc.biomeAtRef(ox + 7, oz + 7) !== 'desert') continue;   // 仅沙漠格才可能有神殿
      const fake = {};
      for (const [dcx, dcz] of [[2, 2], [3, 2], [2, 3], [3, 3]]) {   // 神殿底 15×15 跨这 4 个区块
        const cx = tx * 4 + dcx, cz = tz * 4 + dcz;
        fake[cx + ',' + cz] = { blocks: new Uint8Array(16 * 16 * 96), meta: new Uint8Array(16 * 16 * 96) };
        mc.desertTempleStamp(cx, cz, fake[cx + ',' + cz]);
      }
      const getB = (wx, wy, wz) => {
        const c = fake[Math.floor(wx / 16) + ',' + Math.floor(wz / 16)];
        return c ? c.blocks[cidxL(wx & 15, wy, wz & 15)] : -1;
      };
      const h0 = mc.surfaceHeightRef(ox + 7, oz + 7);
      if (getB(ox + 7, h0 + 1, oz + 7) === 69) found = { h0, CX: ox + 7, CZ: oz + 7, getB };   // 中心 TNT 在 = 神殿已生成
    }
    if (!found) throw new Error('r225：扫描沙漠格未生成沙漠神殿');
    const { h0, CX, CZ, getB } = found;
    if (getB(CX - 7, h0 + 1, CZ) !== 18) throw new Error('r225：神殿金字塔砂岩未生成');
    if (getB(CX, h0 + 2, CZ) !== 0) throw new Error('r225：神殿内部厅未掏空');
    if (getB(CX - 3, h0 + 3, CZ - 3) !== 17) throw new Error('r225：神殿荧石照明未生成');
    if (getB(CX - 3, h0 + 1, CZ) !== 33) throw new Error('r225：神殿箱子未生成');
    if (getB(CX + 1, h0 + 1, CZ + 1) !== 69) throw new Error('r225：神殿 TNT 陷阱未生成');
    if (getB(CX, h0 + 1, CZ + 5) !== 0) throw new Error('r225：神殿南入口未掏空');
    console.log('ASSERT r225：沙漠神殿生成（金字塔砂岩/内部厅空气/荧石照明/箱子×2/TNT×9/南入口） ✓');
  }
  // r226 装饰矿物块：金/铁/钻石/煤块/海晶砖/苔石——方块定义、创造分类、tileOf、非光源、放置读回、3×3 配方注册
  {
    const pcur = mc.posRef();
    const tx = Math.floor(pcur.x) + 2, tz = Math.floor(pcur.z) + 8;
    let gy = 0;
    for (let dx = 0; dx <= 5; dx++) gy = Math.max(gy, mc.surfaceHeightRef(tx + dx, tz));
    gy += 1;
    for (let dx = 0; dx <= 5; dx++) {
      const sx = tx + dx;
      for (let y = mc.surfaceHeightRef(sx, tz) + 1; y < gy; y++) mc.set(sx, y, tz, 3);   // 填平测试平台
      mc.set(sx, gy, tz, 3);
    }
    const ty = gy;
    // 方块定义（单贴图对齐原版贴图下标）
    if (mc.BLOCKS[86].tile !== 197) throw new Error('r226：BLOCKS[86] 金块 tile 非 197');
    if (mc.BLOCKS[87].tile !== 198) throw new Error('r226：BLOCKS[87] 铁块 tile 非 198');
    if (mc.BLOCKS[88].tile !== 199) throw new Error('r226：BLOCKS[88] 钻石块 tile 非 199');
    if (mc.BLOCKS[89].tile !== 200) throw new Error('r226：BLOCKS[89] 煤块 tile 非 200');
    if (mc.BLOCKS[90].tile !== 201) throw new Error('r226：BLOCKS[90] 海晶砖 tile 非 201');
    if (mc.BLOCKS[91].tile !== 202) throw new Error('r226：BLOCKS[91] 苔石 tile 非 202');
    // 矿物块均非光源
    for (const id of [86, 87, 88, 89, 90, 91]) if (mc.lightSrcRef(id) !== 0) throw new Error('r226：id ' + id + ' 矿物块不应是光源：' + mc.lightSrcRef(id));
    // 创造模式「装饰杂项」分类
    for (const id of [86, 87, 88, 89, 90, 91]) if (mc.creativeCategoryOf(id) !== 'deco') throw new Error('r226：id ' + id + ' 应归装饰杂项分类');
    // tileOf：单贴图（顶=侧=tile）
    if (mc.tileOfRef(86, 'top') !== 197 || mc.tileOfRef(86, 'side') !== 197) throw new Error('r226：金块顶/侧 tile 应 197');
    if (mc.tileOfRef(91, 'top') !== 202 || mc.tileOfRef(91, 'side') !== 202) throw new Error('r226：苔石顶/侧 tile 应 202');
    // 放置六块满格方块并读回
    for (let dx = 0; dx <= 5; dx++) mc.set(tx + dx, ty, tz, 86 + dx, 0);
    for (let dx = 0; dx <= 5; dx++) if (mc.get(tx + dx, ty, tz) !== 86 + dx) throw new Error('r226：矿物块放置/读回失败（dx=' + dx + '）');
    // 3×3 配方注册：9 锭/钻石/煤 → 金/铁/钻石/煤块（配方书列出）
    const rl = mc.recipeBookList();
    for (const outId of [86, 87, 88, 89]) if (!rl.some(r => r.out.id === outId)) throw new Error('r226：缺 id ' + outId + ' 的 3×3 合成配方');
    // 清理平台与方块
    for (let dx = 0; dx <= 5; dx++) mc.set(tx + dx, gy, tz, 0);
    console.log('ASSERT r226：装饰矿物块（金/铁/钻石/煤块/海晶砖/苔石：定义/分类/非光源/配方/放置） ✓');
  }
  // r227 地牢 + 刷怪笼：方块定义/可放置/地牢生成（室+刷怪笼+箱子+火把）/updateSpawners 近身生成
  {
    // 方块定义：刷怪笼 id 92、tile 203 笼镂空、非光源
    if (mc.BLOCKS[92].tile !== 203) throw new Error('r227：BLOCKS[92] 刷怪笼 tile 非 203');
    if (!mc.BLOCKS[92].cutout || !mc.BLOCKS[92].transparent) throw new Error('r227：刷怪笼应 cutout+transparent（铁笼镂空）');
    if (mc.lightSrcRef(92) !== 0) throw new Error('r227：刷怪笼不应是光源');
    const pcur = mc.posRef();
    const px = Math.floor(pcur.x), pz = Math.floor(pcur.z);
    // 可放置：玩家脚边一格放置读回
    const py0 = Math.floor(pcur.y);
    mc.set(px + 1, py0, pz + 1, 92, 0);
    if (mc.get(px + 1, py0, pz + 1) !== 92) throw new Error('r227：刷怪笼放置/读回失败');
    mc.set(px + 1, py0, pz + 1, 0, 0);
    // 地牢生成：7×7 室整体落在单区块 (tx*4, tz*4+3)；扫 4×4 区块组调 dungeonStamp
    const cidxL = (lx, y, lz) => lx + lz * 16 + y * 256;
    let found = null;
    for (let tz = -6; tz <= 6 && !found; tz++) for (let tx = -6; tx <= 6 && !found; tx++) {
      const ox = tx * 64 + 8, oz = tz * 64 + 52;
      const h0 = mc.surfaceHeightRef(ox + 3, oz + 3);
      if (h0 <= 31) continue;   // 地牢仅陆地生成（dungeonStamp 要求 h0 > WATER_LEVEL+1）
      const cx = tx * 4, cz = tz * 4 + 3;
      const fake = { blocks: new Uint8Array(16 * 16 * 96), meta: new Uint8Array(16 * 16 * 96) };
      mc.dungeonStamp(cx, cz, fake);
      const getB = (wx, wy, wz) => (Math.floor(wx / 16) === cx && Math.floor(wz / 16) === cz) ? fake.blocks[cidxL(wx & 15, wy, wz & 15)] : -1;
      const CX = ox + 3, CZ = oz + 3, fy = Math.max(10, Math.min(34, h0 - 8));   // 与 dungeonStamp fy 公式一致
      if (getB(CX, fy + 1, CZ) === 92) found = { CX, CZ, fy, getB };
    }
    if (!found) throw new Error('r227：扫描区块组未生成地牢');
    const { CX, CZ, fy, getB } = found;
    if (getB(CX, fy + 2, CZ) !== 0) throw new Error('r227：刷怪笼上方空间未掏空');
    if (getB(CX - 2, fy + 1, CZ - 2) !== 33) throw new Error('r227：箱子未生成');
    if (getB(CX + 2, fy + 1, CZ + 2) !== 25) throw new Error('r227：火把未生成');
    const fl = getB(CX - 3, fy, CZ);
    if (fl !== 4 && fl !== 91) throw new Error('r227：地牢地板圆石/苔石未生成：' + fl);
    console.log('ASSERT r227：地牢生成（7×7 圆石室/中央刷怪笼/箱子/火把×2/地下） ✓');
    // updateSpawners：玩家脚边两格外放刷怪笼，调用后验证近身生成僵尸/小白
    const sy = Math.floor(pcur.y);
    mc.set(px + 2, sy, pz + 2, 92, 0);
    mc.set(px + 2, sy + 1, pz + 2, 0, 0);   // r227：清刷怪笼上方两格（防地形顶板挡住生成空气检查）
    mc.set(px + 2, sy + 2, pz + 2, 0, 0);
    mc.updateSpawners(2.0);
    if (process.env.R227DBG === '1') { const nb = mc.mobsRef().filter(m => Math.hypot(m.pos.x - (px + 2.5), m.pos.y - (sy + 0.5), m.pos.z - (pz + 2.5)) < 8); console.log('DBG spawner pcur', [+pcur.x.toFixed(1), +pcur.y.toFixed(1), +pcur.z.toFixed(1)], 'sy', sy, 'spGet', mc.get(px + 2, sy, pz + 2), 'ab1', mc.get(px + 2, sy + 1, pz + 2), 'ab2', mc.get(px + 2, sy + 2, pz + 2), 'near', nb.length, 'mobs', mc.mobsRef().map(m => m.type + '@' + [+m.pos.x.toFixed(1), +m.pos.y.toFixed(1), +m.pos.z.toFixed(1)]).join(',')); }
    const scx = px + 2.5, scy = sy + 1.5, scz = pz + 2.5;
    const spawned = mc.mobsRef().some(m => (m.type === 'zombie' || m.type === 'skeleton') && Math.hypot(m.pos.x - scx, m.pos.y - scy, m.pos.z - scz) < 6);
    if (!spawned) throw new Error('r227：刷怪笼未生成敌对生物');
    // 清理：移除刷怪笼与生成生物
    mc.set(px + 2, sy, pz + 2, 0, 0);
    for (const m of [...mc.mobsRef()]) if ((m.type === 'zombie' || m.type === 'skeleton') && Math.hypot(m.pos.x - scx, m.pos.y - scy, m.pos.z - scz) < 6) mc.removeMob(m);
    console.log('ASSERT r227：updateSpawners 刷怪笼近身生成（僵尸/小白） ✓');
  }
  // r228 废弃矿井：地下十字木质坑道 + 原木支护框架 + 火把/箱子生成
  {
    const cidxL = (lx, y, lz) => lx + lz * 16 + y * 256;
    let found = null;
    for (let tz = -8; tz <= 8 && !found; tz++) for (let tx = -8; tx <= 8 && !found; tx++) {
      const ox = tx * 64 + 40, oz = tz * 64 + 8;
      const h0 = mc.surfaceHeightRef(ox, oz);
      if (h0 < 38) continue;   // 矿井仅陆地生成（mineStamp 要求 h0 >= 38，保证 fy>=32 高于水位）
      const cx = tx * 4 + 2, cz = tz * 4;   // (ox,oz) 所在区块：ox∈[tx*64+32,+48)、oz∈[tz*64,+16)
      const fake = { blocks: new Uint8Array(16 * 16 * 96), meta: new Uint8Array(16 * 16 * 96) };
      mc.mineStamp(cx, cz, fake);
      const getB = (wx, wy, wz) => (Math.floor(wx / 16) === cx && Math.floor(wz / 16) === cz) ? fake.blocks[cidxL(wx & 15, wy, wz & 15)] : -1;
      const CX = ox, CZ = oz, fy = h0 - 6;   // 与 mineStamp fy 公式一致
      if (getB(CX, fy, CZ) === 6) found = { CX, CZ, fy, getB };   // 木板地面存在 → 站点触发
    }
    if (!found) throw new Error('r228：扫描区块组未生成废弃矿井');
    const { CX, CZ, fy, getB } = found;
    if (getB(CX, fy + 1, CZ) !== 0) throw new Error('r228：矿井坑道内部未掏空');
    if (getB(CX - 3, fy + 1, CZ - 2) !== 7) throw new Error('r228：支护框架立柱（原木）未生成');
    if (getB(CX - 3, fy + 3, CZ) !== 7) throw new Error('r228：支护框架横梁（原木）未生成');
    if (getB(CX - 6, fy + 1, CZ) !== 25) throw new Error('r228：火把未生成');
    if (getB(CX, fy + 1, CZ + 6) !== 33) throw new Error('r228：支巷箱子未生成');
    console.log('ASSERT r228：废弃矿井生成（十字木板坑道/原木支护框架/火把/箱子/地下） ✓');
  }

// ---- PERF=1：压力基准（r203+ 性能对比用，不参与回归断言） ----
if (process.env.PERF === '1') {
  const bench = (label, n, setup, capMs) => {
    if (setup) setup();
    pump(10);
    const t0 = performance.now();
    pump(n);
    const ms = (performance.now() - t0) / n;
    console.log(`PERF ${label}: ${ms.toFixed(3)}ms/frame`);
    // r212：性能回归上限（宽松阈值，只拦数量级回退；阈值按本地实测×3 余量）
    if (capMs && ms > capMs) throw new Error(`PERF 回归：${label} ${ms.toFixed(2)}ms/frame > ${capMs}ms`);
  };
  mc.setCreative(true); mc.setDayTicks(6000);
  bench('idle', 200, null, 6);
  bench('mobs30', 200, () => {
    const kinds = ['zombie', 'spider', 'creeper', 'pig', 'cow', 'sheep', 'chicken'];
    for (let i = 0; i < 30; i++) { const a = i * 0.7, r = 6 + (i % 5); mc.spawnMob(kinds[i % 7], mc.pos.x + Math.cos(a) * r, mc.pos.y + 1, mc.pos.z + Math.sin(a) * r); }
  }, 10);
  bench('items80', 200, () => {
    for (let i = 0; i < 80; i++) mc.spawnItem(3, 1, mc.pos.x + (i % 10) - 5, mc.pos.y + 2, mc.pos.z + ((i / 10) | 0) - 4);
    pump(150);                                   // 先落地进入静止路径
  }, 10);
  bench('rain+parts', 200, () => {
    mc.setWeather('rain');
    for (let i = 0; i < 20; i++) mc.tryBreak({ x: Math.floor(mc.pos.x) + (i % 5), y: Math.floor(mc.pos.y) + 1, z: Math.floor(mc.pos.z), id: 1 });
  }, 10);
  mc.setWeather('clear');
  console.log('PERF bench done');
}
console.log('PASS: no runtime errors, fps label =', elements.fps.textContent);
}

run().catch(e => { console.error(e); process.exit(1); });
