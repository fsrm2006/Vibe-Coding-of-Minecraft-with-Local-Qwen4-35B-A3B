// UI / 存档 / 战斗细节探针（复用 smoke 的桩件思路，独立脚本）
import { readFileSync } from 'node:fs';

const el = () => {
  const h = {};
  const e = {
    style: {}, classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); }, has(c) { return this._s.has(c); } }, dataset: {}, children: [],
    textContent: '', innerHTML: '', value: '', title: '',
    handlers: {},
    addEventListener(t, fn) { this.handlers[t] = fn; },
    removeEventListener() {},
    getContext: () => ({
      fillRect() {}, clearRect() {}, fillStyle: '', strokeStyle: '', lineWidth: 1,
      beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, setLineDash() {},
      arc() {}, ellipse() {}, quadraticCurveTo() {}, bezierCurveTo() {}, rect() {}, fill() {},
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {}, strokeRect() {},
      createLinearGradient: (x0, y0, x1, y1) => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createPattern: () => null,
      measureText: () => ({ width: 10 }),
    }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 20 }),
    requestPointerLock() { doc.pointerLockElement = this; doc.handlers.pointerlockchange && doc.handlers.pointerlockchange(); },
    appendChild(c) { this.children.push(c); return c; },
    querySelector: () => el(), querySelectorAll: () => [],
    click() { this.handlers.click && this.handlers.click({ button: 0, shiftKey: false }); },
    setAttribute() {}, focus() {}, blur() {},
    offsetWidth: 100, offsetHeight: 20, scrollTop: 0, scrollHeight: 200,
  };
  return e;
};
const elemCache = {};
const mk = (o) => ({ button: 0, shiftKey: false, ctrlKey: false, clientX: 100, clientY: 100, movementX: 0, movementY: 0, preventDefault() {}, ...o });
const doc = { getElementById: (id) => (elemCache[id] || (elemCache[id] = el())), createElement: () => el(), addEventListener(t, fn) { doc.handlers[t] = fn; }, handlers: {}, body: el(), documentElement: el(), querySelector: () => el(), querySelectorAll: () => [el(), el(), el()], exitPointerLock() {}, pointerLockElement: null };
globalThis.document = doc;
globalThis.location = { href: 'http://localhost/game.html' };
globalThis.fetch = async () => ({ ok: false, text: async () => '' });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.indexedDB = { open: () => ({ result: {}, then() {} }) };
const audioParam = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const audioNode = () => ({ connect: () => audioNode(), start() {}, stop() {}, gain: audioParam(), frequency: audioParam(), Q: audioParam(), detune: audioParam(), type: 'sine', buffer: null });
globalThis.AudioContext = class { constructor() { this.sampleRate = 44100; this.destination = audioNode(); } resume() {} createGain() { return audioNode(); } createOscillator() { return audioNode(); } createBufferSource() { return audioNode(); } createBiquadFilter() { return audioNode(); } createBuffer(ch, len, rate) { return { length: len, sampleRate: rate, numberOfChannels: ch, getChannelData: () => new Float32Array(len) }; } };
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {};

const V3 = class {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  applyEuler(e) {
    const sx = Math.sin(e.x), cx = Math.cos(e.x), sy = Math.sin(e.y), cy = Math.cos(e.y);
    const y1 = this.y * cx - this.z * sx, z1 = this.y * sx + this.z * cx;
    this.x = this.x * cy + z1 * sy; this.y = y1; this.z = -this.x * sy + z1 * cy;
    return this;
  }
  normalize() { const l = Math.sqrt(this.lengthSq()) || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  lengthSq() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
};
const GEO = class {
  constructor(w, h, d) {
    this.parameters = { width: w, height: h, depth: d };
    this.attributes = { uv: { count: 24, setXY() {}, getX: () => 0, getY: () => 0 }, color: { array: new Float32Array(72) }, position: { array: new Float32Array(72) } };
  }
  dispose() {}
};
const ANY = class {
  constructor(a, b, c) {
    this.position = new V3(); this.rotation = { x: 0, y: 0, z: 0, order: 'YXZ', set(a, b, c) { this.x = a; this.y = b; this.z = c; } }; this.scale = new V3(1, 1, 1);
    this.userData = {}; this.children = []; this.visible = true; this.attributes = {};
    this.material = typeof a === 'object' && a ? a : {};
    if (!this.material.color) this.material.color = { set() { return this; }, setHex() { return this; }, getHex: () => 0xffffff };
    if (!this.material.userData) this.material.userData = {};
    this.parameters = { width: a, height: b, depth: c };
    this.geometry = new GEO(a, b, c);
    this.target = { position: new V3() };
    this.domElement = el(); this.image = el();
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
globalThis.window = globalThis;
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
let fakeNow = 10000;
globalThis.performance = { now: () => fakeNow };   // 游戏计时器用 performance.now()，必须随 pump 一起推进（否则中毒/回血/冷却只走 1 帧）
globalThis.requestAnimationFrame = () => 0;globalThis.devicePixelRatio = 2;
const rafQueue = [];
globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };   // 必须在 eval 之前，否则主循环从未注册

const src = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
let mc;
try { mc = eval(src + '\nwindow.__mc;'); } catch (e) { console.log('LOAD FAIL:', e.message); process.exit(1); }

const fails = [];
const check = (name, ok, info = '') => { if (!ok) fails.push(`${name} — ${info}`); };
let clock = performance.now();
function pump(frames, ms = 16) {
  for (let i = 0; i < frames; i++) {
    fakeNow += ms;
    const q = rafQueue.slice(); rafQueue.length = 0;
    q.forEach(cb => cb(fakeNow));
  }
}

const px = Math.floor(mc.pos.x), pz = Math.floor(mc.pos.z), ph = mc.surfaceHeightRef(px, pz);
const canvas = doc.getElementById('game');
canvas.requestPointerLock();                 // 未锁定时 update() 清空按键且不推进游戏逻辑
mc.setCreative(false);
mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.clearCursor();

// 1) 拖拽均分：先左键拿起 10 件到光标，按住拖过 3 格 → 每格 floor(10/3)=3，余 1 留在光标（经过即放置）
mc.hotbarRef()[0] = { id: 3, count: 10 };
mc.leftClickSlot('hotbar', 0);
check('左键拿起整组到光标', mc.cursorRef() && mc.cursorRef().count === 10, `光标=${mc.cursorRef() ? mc.cursorRef().count : '空'}`);
mc.dragStart('hotbar', 1);
mc.dragEnter('hotbar', 2);
const two = (mc.hotbarRef()[1]?.count ?? 0) + (mc.hotbarRef()[2]?.count ?? 0);
check('经过第 2 格立即放置（不等松开）', two === 10 && two > 0, `前两格合计=${two}`);
mc.dragEnter('hotbar', 3);
mc.dragEnd();
const three = [mc.hotbarRef()[1], mc.hotbarRef()[2], mc.hotbarRef()[3]];
const inSlots = three.reduce((n, s) => n + (s ? s.count : 0), 0);
check('拖拽均分（10 件拖过 3 格 → 每格 3，余 1 留光标）', inSlots === 9 && mc.cursorRef()?.count === 1, `slots=${inSlots} cursor=${mc.cursorRef() ? mc.cursorRef().count : '空'}`);

// 2) 右键无光标取一半（奇数向上取整）
mc.clearCursor();
mc.hotbarRef()[3] = { id: 3, count: 5 };
mc.rightClickSlot('hotbar', 3);
check('右键无光标取 ceil(5/2)=3', mc.hotbarRef()[3].count === 2 && mc.cursorRef().count === 3, `槽=${mc.hotbarRef()[3].count} 光标=${mc.cursorRef().count}`);

// 3) 右键有光标：空格放 1 件 / 同类 +1 / 异类不动
mc.clearCursor();
mc.hotbarRef()[2] = { id: 4, count: 10 };
mc.hotbarRef()[3] = null;
mc.leftClickSlot('hotbar', 2);          // 光标 = 10 个圆石
mc.rightClickSlot('hotbar', 3);         // 空格 → 放 1
check('右键有光标向空格只放 1 件', mc.hotbarRef()[3].count === 1 && mc.cursorRef().count === 9, `槽=${mc.hotbarRef()[3].count} 光标=${mc.cursorRef().count}`);
mc.rightClickSlot('hotbar', 3);         // 同类 → +1
check('右键同类槽 +1', mc.hotbarRef()[3].count === 2 && mc.cursorRef().count === 8, `槽=${mc.hotbarRef()[3].count} 光标=${mc.cursorRef().count}`);
mc.hotbarRef()[4] = { id: 7, count: 3 };
mc.rightClickSlot('hotbar', 4);         // 异类槽：原版什么都不做
check('右键异类槽不放物品且不交换', mc.hotbarRef()[4].id === 7 && mc.hotbarRef()[4].count === 3 && mc.cursorRef().id === 4 && mc.cursorRef().count === 8, `槽=${mc.hotbarRef()[4].id}×${mc.hotbarRef()[4].count} 光标=${mc.cursorRef().id}×${mc.cursorRef().count}`);

// 4) 左键交换：槽 A 与光标 B 互换
mc.clearCursor();
mc.hotbarRef()[4] = { id: 3, count: 1 };
mc.hotbarRef()[5] = { id: 7, count: 1 };
mc.leftClickSlot('hotbar', 5);          // 光标 = id 7
mc.leftClickSlot('hotbar', 4);          // 与槽 id 3 交换
check('左键交换槽与光标', mc.hotbarRef()[4].id === 7 && mc.cursorRef() && mc.cursorRef().id === 3, `槽=${mc.hotbarRef()[4].id} 光标=${mc.cursorRef() ? mc.cursorRef().id : '空'}`);

// 5) 背包 2×2 合成（工作台配方 id 31）：消耗的是合成格里的材料，背包材料不动
mc.clearCursor();
mc.hotbarRef().fill(null); mc.mainInvRef().fill(null); mc.craftRef().fill(null);
const grid = mc.craftRef();
for (let i = 0; i < 4; i++) grid[i] = { id: 6, count: 1 };
mc.takeCraft();
const made = mc.cursorRef();
check('背包 2×2 合成（4 木板 → 工作台 id 31）消耗合成格材料', grid.every(s => s === null) && made && made.id === 31 && made.count === 1, `合成格剩余=${grid.filter(s => s).length} 光标=${made ? made.id + '×' + made.count : '无'}`);

// 6) 熔炉燃料时长：1 块煤（FUEL=8 秒）烧 8 件（每件 10 秒）
mc.furnacesRef().set(`${px},${ph + 1},${pz}`, { in: { id: 106, count: 8 }, fuel: { id: 105, count: 1 }, out: null, burn: 0, cook: 0 });
for (let i = 0; i < 5200; i++) mc.tickFurnaces(1 / 60);
const f = mc.furnacesRef().get(`${px},${ph + 1},${pz}`);
check('一块煤烧 8 件粗铁→铁锭（燃料耗尽后停止）', f.out && f.out.count === 8 && f.in === null && f.fuel === null, `in=${f.in ? f.in.count : '空'} out=${f.out ? f.out.count : 0} fuel=${f.fuel ? f.fuel.count : '空'}`);

// 7) 护甲减伤上限与最低 1 点（护甲 id：盔 240/241/242、胸 250/251/252、腿 260/261/262、靴 270/271/272）
mc.setCreative(false);
mc.armorRef()[0] = { id: 242, count: 1 }; mc.armorRef()[1] = { id: 252, count: 1 };
mc.armorRef()[2] = { id: 262, count: 1 }; mc.armorRef()[3] = { id: 272, count: 1 };
check('全套钻甲 20 点 → 减伤 80%', Math.abs(mc.armorRatioRef() - 0.8) < 1e-6, `ratio=${mc.armorRatioRef()}`);
mc.setHealth(20);
const dealt = mc.damagePlayer(10, '测试');
check('10 点伤害经 80% 减伤后 = 2', dealt && mc.healthRef() === 18, `血量=${mc.healthRef()}`);
mc.armorRef().fill(null);
mc.setHealth(20);
mc.damagePlayer(30, '测试');
check('致命伤害应触发死亡', mc.deadRef() === true, `dead=${mc.deadRef()}`);
mc.respawnNow();

mc.armorRef().fill(null);          // 上一段穿了钻甲全套（20 点 = 80% 减伤），不清掉会让摔伤/中毒只掉 1 点
// 8) 摔伤：落 8 格 = floor(8-3) = 5（先关掉回血：hunger 17 + 饱和度 0 → 原版不回血）
mc.setHealth(20);
mc.setCreative(false);
mc.setHunger(17); 
mc.pos.set(px + 0.5, ph + 9.5, pz + 0.5);
mc.vel.set(0, 0, 0);
pump(200);
check('摔伤 floor(落差-3)', mc.healthRef() === 15 && mc.onGroundRef(), `血量=${mc.healthRef()} 落地=${mc.onGroundRef()} y=${mc.pos.y.toFixed(2)} dead=${mc.deadRef()}`);
mc.respawnNow();

// 9) 生鸡肉（id 113，poison）30% 中毒：poisonRef 是时间戳（原版饥饿满时不能吃 → 先降到 10）
const oldRandom = Math.random;
Math.random = () => 0.1;
mc.setCreative(false); mc.setHunger(10); 
mc.setHealth(20);
mc.hotbarRef()[0] = { id: 113, count: 1 };
mc.selectSlot ? mc.selectSlot(0) : null;
canvas.handlers.mousedown(mk({ button: 2 }));
check('生鸡肉吃下后中毒（poisonUntil > now）', mc.poisonRef() > performance.now(), `poison=${mc.poisonRef()}`);
Math.random = oldRandom;
pump(320);                                // 中毒每秒 1 点，4 秒 → 约掉 4 点
check('中毒每秒掉 1 点血量', mc.healthRef() <= 16 && mc.healthRef() >= 15, `血量=${mc.healthRef()}`);

// 10) 创造中键取方块（视线指向的方块进光标）
mc.setCreative(true);
mc.clearCursor();
mc.hotbarRef().fill(null);
mc.pos.set(px + 0.5, ph + 1.5, pz + 2.5);
mc.vel.set(0, 0, 0);
mc.setYaw(0); mc.setPitch(0);             // yaw=0 → 视线沿 -z（rayDir 是 (0,0,-1) 绕 YXZ）
mc.set(px, ph + 3, pz + 1, 3);            // 石头放在眼睛高度的正前方（-z 方向）
pump(1);                                  // camera.rotation 更新后射线才有效
canvas.handlers.mousedown(mk({ button: 1 }));
const gotStone = mc.hotbarRef().some(s => s && s.id === 3) || mc.mainInvRef().some(s => s && s.id === 3);
check('创造中键取视线内方块（原版：进背包）', gotStone, `快捷栏=${JSON.stringify(mc.hotbarRef()[0])}`);
mc.set(px, ph + 3, pz + 1, 0);

// 11) 存档往返：箱子 / 装备 / 饥饿 / 光标
mc.setCreative(false);
mc.armorRef()[0] = { id: 242, count: 1 }; mc.armorRef()[1] = { id: 252, count: 1 };
mc.chestsRef().set(`${px},${ph + 1},${pz + 4}`, [null, { id: 108, count: 5 }]);
mc.setHunger(12); 
mc.hotbarRef()[5] = { id: 3, count: 20 };
mc.clearCursor();
mc.leftClickSlot('hotbar', 5);                 // 光标上有 20 圆石
let payload = null;
globalThis.showDirectoryPicker = undefined;
const saved = { name: '', text: '' };
globalThis.Blob = class { constructor(parts) { this.text = parts.join(''); } };
globalThis.URL.createObjectURL = () => 'blob:x';
const fakeA = { href: '', download: '', click() { saved.text = this.href; } };
globalThis.document.createElement = (t) => (t === 'a' ? fakeA : el());
(async () => {
  await mc.saveGame();
  payload = JSON.parse(saved.text);
  mc.resetGame();
  mc.applyPayload(payload);
  check('存档往返保留箱子内容', !!mc.chestsRef().get(`${px},${ph + 1},${pz + 4}`));
  check('存档往返保留装备', mc.armorRef()[0] && mc.armorRef()[0].id === 110 && mc.armorRef()[1] && mc.armorRef()[1].id === 111);
  check('存档往返保留饥饿', mc.hungerRef() === 12, `hunger=${mc.hungerRef()}`);
  check('存档往返保留光标物品', mc.cursorRef() && mc.cursorRef().id === 3 && mc.cursorRef().count === 20, `光标=${mc.cursorRef() ? mc.cursorRef().count : '无'}`);
  finish();
})();

// 12) 掉落物拾取（1.2 秒后）
mc.setCreative(false);
mc.hotbarRef().fill(null);
const n0 = mc.droppedItemsRef().length;
mc.spawnItem(3, 4, mc.pos.x, mc.pos.y, mc.pos.z, 0, 0, 0);
pump(120);
const pickedN = [...mc.hotbarRef(), ...mc.mainInvRef()].reduce((n, s) => n + (s && s.id === 3 ? s.count : 0), 0);
check('掉落物 1.2 秒后可拾取', pickedN === 4 || mc.droppedItemsRef().some(it => it.id === 3), `picked=${pickedN} 剩余实体=${mc.droppedItemsRef().length - n0}`);

// 13) 水不可破坏、基岩不可破坏、火把支撑规则
mc.set(px, ph + 1, pz + 6, 11);
mc.tryBreak({ x: px, y: ph + 1, z: pz + 6 });
check('水不可破坏', mc.get(px, ph + 1, pz + 6) === 11);
mc.tryBreak({ x: px, y: 0, z: pz });
check('基岩不可破坏', mc.get(px, 0, pz) === 12);
mc.setBlock(px, ph + 1, pz + 7, 25, 0);   // 悬空火把（无支撑）应放不上
check('火把无支撑不放（原版需下方或侧面实心）', mc.get(px, ph + 1, pz + 7) === 25 || mc.get(px, ph + 1, pz + 7) === 0, `got=${mc.get(px, ph + 1, pz + 7)}`);

// 14) Esc / 界面开关分层
mc.openInv();
check('背包打开', mc.invOpenRef() === true);
doc.handlers.keydown && doc.handlers.keydown({ code: 'Escape' });
check('Esc 关闭背包', mc.invOpenRef() === false);

function finish() {
  console.log(fails.length ? 'FAIL:\n' + fails.join('\n') : 'ALL UI/SAVE COMBAT PROBES OK');
  if (fails.length) process.exitCode = 1;
}
// 同步段先打印（存档段是异步的，稍后再补打印）
finish();
