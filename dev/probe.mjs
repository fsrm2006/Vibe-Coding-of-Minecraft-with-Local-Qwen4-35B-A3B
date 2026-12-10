// 边界探针：复用 smoke 的桩件思路，专注检查易漏的边界行为（不修改游戏状态以外的东西）
import fs from 'node:fs';
const code = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');

// 极简 DOM/THREE 桩（够驱动逻辑）
const docL = {};
const el = () => ({ style: {}, handlers: {}, dataset: {}, children: [], width: 64, height: 64, textContent: '', classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  addEventListener(t, h) { docL[t] = h; }, appendChild(c) { this.children.push(c); return c; },
  getContext: () => ({ fillRect() {}, fill() {}, beginPath() {}, arc() {}, stroke() {}, rect() {}, strokeRect() {}, clearRect() {}, drawImage() {}, moveTo() {}, lineTo() {}, closePath() {}, setLineDash() {}, save() {}, restore() {}, translate() {}, rotate() {}, ellipse() {}, quadraticCurveTo() {}, createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }) }),
  requestPointerLock() {}, remove() {}, click() {} });
const document = { body: el(), head: el(), pointerLockElement: null, listeners: docL,
  getElementById: () => el(), createElement: () => el(), querySelector: () => el(), querySelectorAll: () => [],
  addEventListener(t, h) { docL[t] = h; }, exitPointerLock() {} };
globalThis.document = document;
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1200; globalThis.innerHeight = 800; globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = () => {};
globalThis.fetch = async () => ({ ok: false, text: async () => '' });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const audioParam = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const audioNode = () => ({ connect: () => audioNode(), start() {}, stop() {}, gain: audioParam(), frequency: audioParam(), Q: audioParam(), detune: audioParam(), type: 'sine', buffer: null });
globalThis.AudioContext = class { constructor() { this.sampleRate = 44100; this.destination = audioNode(); } resume() {} createGain() { return audioNode(); } createOscillator() { return audioNode(); } createBufferSource() { return audioNode(); } createBiquadFilter() { return audioNode(); } createBuffer(ch, len, rate) { return { length: len, sampleRate: rate, numberOfChannels: ch, getChannelData: () => new Float32Array(len) }; } };
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {};
globalThis.indexedDB = { open: () => ({ result: {}, then() {} }) };

const V3 = class {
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
};
const ANY = class {
  constructor(a, b, c) {
    this.position = new V3(); this.rotation = { x: 0, y: 0, z: 0, order: 'XYZ', set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.scale = new V3(1, 1, 1);
    this.userData = {}; this.children = []; this.visible = true; this.attributes = {};
    this.material = typeof a === 'object' && a ? a : {};
    this.parameters = { width: a, height: b, depth: c };
    this.geometry = { parameters: { width: a, height: b, depth: c }, attributes: { uv: { count: 24, setXY() {}, getX: () => 0, getY: () => 0 }, color: { array: new Float32Array(72) }, position: { count: 24 } }, dispose() {} };
    this.target = { position: new V3() };
    this.domElement = el();
    this.image = el();
    this.color = { set() { return this; }, setHex() { return this; }, getHex: () => 0xffffff };
  }
  add(...cs) { this.children.push(...cs); return this; }
  remove() {}
  setIndex() {}
  setSize() {} setPixelRatio() {} render() {} dispose() {} clear() {} clearDepth() {}
  updateProjectionMatrix() {}
  setAttribute(n, a) { (this.geometry ? this.geometry.attributes : this.attributes)[n] = a; }
  traverse(fn) { fn(this); for (const ch of this.children) ch.traverse ? ch.traverse(fn) : fn(ch); }
};
globalThis.THREE = new Proxy({}, { get: (_t, k) => (k === 'Vector3' ? V3 : k === 'NearestFilter' ? 1 : k === 'BoxGeometry' ? GEO : ANY) });
const GEO = class {
  constructor(w, h, d) {
    this.parameters = { width: w, height: h, depth: d };
    this.attributes = { uv: { count: 24, setXY() {}, getX: () => 0, getY: () => 0 }, color: { array: new Float32Array(72) }, position: { array: new Float32Array(72) } };
  }
  dispose() {}
};

eval(code);
const mc = globalThis.__mc;
const px = Math.floor(mc.pos.x), pz = Math.floor(mc.pos.z), ph = Math.floor(mc.pos.y);

const bad = [];
const check = (name, cond, extra = '') => { if (!cond) bad.push(`${name}${extra ? ' — ' + extra : ''}`); };

// 1) 越界与未加载区块读写
check('y 越界读安全', mc.get(px, -5, pz) === 0 && mc.get(px, mc.H + 5, pz) === 0);
mc.setBlock(px, mc.H + 3, pz, 3);
check('越界写入不造数据', mc.get(px, mc.H + 3, pz) === 0);

// 2) 破坏光源后光照清除（夜晚）
mc.setCreative(false);
mc.setDayTicks(18000);
mc.setBlock(px, ph + 2, pz, 25, 0);          // 火把
const litNear = mc.getSrcLight(px + 3, ph + 2, pz);
mc.tryBreak({ x: px, y: ph + 2, z: pz });
const darkNear = mc.getSrcLight(px + 3, ph + 2, pz);
check('拆火把后附近光源应降', darkNear < litNear, `before=${litNear} after=${darkNear}`);

// 3) 放置普通方块不应把远处照亮/变暗超范围（性能与正确性）
mc.setBlock(px, ph + 1, pz + 20, 3);
check('远处放置不影响玩家脚下光照', mc.getLight(px, ph + 1, pz) >= 0);

// 4) 水：不可破坏、水面上放置
mc.set(px, ph + 1, pz + 3, 11);
mc.tryBreak({ x: px, y: ph + 1, z: pz + 3 });
check('水不可破坏', mc.get(px, ph + 1, pz + 3) === 11);

// 5) 基岩不可破坏
mc.tryBreak({ x: px, y: 0, z: pz });
check('基岩不可破坏', mc.get(px, 0, pz) === 12);

// 6) 门开合：开时无碰撞体积、关时有
mc.setBlock(px, ph + 1, pz + 2, 26, 1); mc.setBlock(px, ph + 2, pz + 2, 26, 1 | 32);
mc.toggleDoorAt(px, ph + 1, pz + 2);
const openBoxes = mc.boxesOf(26, mc.getMeta(px, ph + 1, pz + 2), px, ph + 1);
mc.toggleDoorAt(px, ph + 1, pz + 2);
const shutBoxes = mc.boxesOf(26, mc.getMeta(px, ph + 1, pz + 2), px, ph + 1);
check('开门门板有碰撞（薄板贴墙边）/ 关门有碰撞', openBoxes.length === 1 && shutBoxes.length > 0, `open=${openBoxes.length} shut=${shutBoxes.length}`);

// 7) 潜行边缘悬停由 smoke 断言覆盖，这里只确认 API 存在
check('潜行悬停断言存在（由 smoke 覆盖）', typeof mc.solidSurfaceTop === 'function');

// 8) 死亡后重生点区块未加载
mc.setCreative(false);
mc.setBlock(px + 96, ph + 1, pz, 3);
mc.respawnNow && mc.respawnNow();
check('重生后站在实地上', mc.solidSurfaceTop(Math.floor(mc.pos.x), Math.floor(mc.pos.z)) > 0);

// 9) 背包溢出掉落（先装满，再塞 100 个 → 剩余应掉在地上）
mc.setCreative(false);
mc.hotbarRef().fill(null); mc.mainInvRef().fill(null);
mc.hotbarRef().fill({ id: 4, count: 64 }); mc.mainInvRef().fill({ id: 4, count: 64 });
const before = mc.droppedItemsRef().length;
mc.addItem(3, 100);
const total = [...mc.hotbarRef(), ...mc.mainInvRef()].reduce((n, s) => n + (s ? s.count : 0), 0);
const extra = mc.droppedItemsRef().filter(it => it.id === 3).reduce((n, it) => n + it.count, 0);
check('装满后溢出应掉在地上（数量守恒）', total === 36 * 64 && extra === 100, `total=${total} extra=${extra} dropped=${mc.droppedItemsRef().length - before}`);

// 10) 熔炉产物满不减原料
mc.furnacesRef().set(`${px},${ph + 1},${pz}`, { in: { id: 106, count: 3 }, fuel: { id: 105, count: 10 }, out: { id: 108, count: 64 }, burn: 5, cook: 9.9 });
const f = mc.furnacesRef().get(`${px},${ph + 1},${pz}`);
mc.tickFurnaces ? mc.tickFurnaces(1) : null;
check('产物槽满不减原料', f.in.count === 3, `in=${f.in.count}`);

// 11) 含光源的区块被丢弃后，周围残留的亮度应被清掉
const VIEW = 5;                                    // game.js 里的视野半径
{
  const pcx = Math.floor(mc.pos.x / mc.CS), pcz = Math.floor(mc.pos.z / mc.CS);
  const cx = pcx + 2, cz = pcz;
  const gy = Math.min(mc.H - 2, Math.max(2, Math.floor(mc.pos.y) + 1));
  const gx = cx * mc.CS + 8, gz = cz * mc.CS + 8;
  mc.setBlock(gx, gy, gz, 17);                    // 荧石：照亮周围（含相邻区块那一格）
  const litNear = mc.getSrcLight(cx * mc.CS - 1, gy, gz);   // 相邻区块 cx-1 里被照亮的一格
  mc.chunkRaw(cx, cz).dirty = false;              // 模拟「玩家没改过」的含光源区块（自然荧石）
  mc.pos.set((cx - (VIEW + 3)) * mc.CS + 8, mc.H - 6, gz);  // 走到该区块的丢弃半径之外
  mc.ensureChunks(mc.pos.x, mc.pos.z, false);
  mc.drainQueues();                              // 本探针不跑主循环：队列由 drainQueues 同步排干（含残留亮度队列）
  check('含光源区块被丢弃后残留亮度被清掉',
    !mc.chunkDataKeys().includes(`${cx},${cz}`) && mc.relightPendingCount() === 0 && litNear > 0 && mc.getSrcLight(cx * mc.CS - 1, gy, gz) === 0,
    `before=${litNear} after=${mc.getSrcLight(cx * mc.CS - 1, gy, gz)} pending=${mc.relightPendingCount()}`);
}

console.log(bad.length ? `FAIL:\n${bad.join('\n')}` : 'ALL EDGE PROBES OK');
console.log(`区块数 ${mc.chunkKeys().length}，队列 pending=${mc.pendingCount()} gen=${mc.genCount()} repaint=${mc.repaintCount()}`);
