// 忠实事件探针：DOM 桩支持「多个同类型 handler + 父子冒泡 + closest + mousedown→mouseup→click 顺序」，
// 用来复现真实浏览器里的点击路径（smoke/probe 桩件每类型只保留最后一个 handler，看不到顺序问题）。
import { readFileSync } from 'node:fs';

let fakeNow = 0;
globalThis.performance = { now: () => fakeNow };

function mkEl(id, cls = '') {
  const el = {
    id, className: cls, style: {}, dataset: {}, children: [], parent: null,
    handlers: {},                              // 每个类型保留全部 handler（真实浏览器行为）
    textContent: '', value: '', checked: false, width: 0, height: 0, title: '',
    classList: {
      _s: new Set(cls ? cls.split(' ') : []),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); }, has(c) { return this._s.has(c); },
    },
    addEventListener(t, fn) { (this.handlers[t] ||= []).push(fn); },
    removeEventListener() {},
    appendChild(c) { this.children.push(c); c.parent = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
    setAttribute(k, v) { this.dataset[k] = v; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 40 }),
    closest(sel) {
      let n = this;
      while (n) {
        if (sel.startsWith('#') ? n.id === sel.slice(1) : sel.startsWith('.') ? n.classList.contains(sel.slice(1)) : n.tagName === sel) return n;
        n = n.parent;
      }
      return null;
    },
    getContext: () => ({
      fillRect() {}, clearRect() {}, fillStyle: '', strokeStyle: '', lineWidth: 1, imageSmoothingEnabled: true,
      beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {}, rect() {}, arc() {}, ellipse() {},
      setLineDash() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {}, strokeRect() {},
      createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 10 }),
    }),
    requestPointerLock() { doc.pointerLockElement = this; dispatch(doc, 'pointerlockchange', {}); },
    focus() {}, blur() {}, scrollTop: 0, offsetWidth: 100, offsetHeight: 40,
  };
  Object.defineProperty(el, 'innerHTML', { get() { return ''; }, set(v) { if (v === '') { for (const c of el.children) c.parent = null; el.children = []; } } });
  return el;
}

const cache = {};
const doc = {
  handlers: {}, pointerLockElement: null, body: mkEl('body'), documentElement: mkEl('html'),
  getElementById(id) { return cache[id] ||= mkEl(id); },
  createElement(tag) { const e = mkEl('', ''); e.tagName = tag; return e; },
  addEventListener(t, fn) { (this.handlers[t] ||= []).push(fn); },
  querySelectorAll(sel) {
    if (sel === '#creativeTabs .ctab') {
      const tabs = ['all', 'build', 'tools', 'food', 'deco'].map(t => { const e = mkEl('', 'ctab'); e.dataset.tab = t; cache['tab_' + t] = e; return e; });
      return tabs;
    }
    return [];
  },
  querySelector: () => mkEl(''),
  exitPointerLock() { doc.pointerLockElement = null; dispatch(doc, 'pointerlockchange', {}); },
  write() {},
};
globalThis.document = doc;

function dispatch(target, type, ev = {}) {
  const e = { type, target, button: 0, shiftKey: false, ctrlKey: false, clientX: 200, clientY: 150, movementX: 0, movementY: 0, repeat: false, code: '', preventDefault() {}, stopPropagation() {}, ...ev };
  const hs = target.handlers[type] || [];
  for (const fn of hs) fn(e);
  let p = target.parent;
  while (p) { for (const fn of (p.handlers[type] || [])) fn(e); p = p.parent; }
  for (const fn of (doc.handlers[type] || [])) fn(e);
}

// ---------- Three / Audio / 存储桩 ----------
// ---------- Three / Audio / 存储桩 ----------
const ATTR = class {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / (itemSize || 1); }
  setXY(i, x, y) { this.array[i * 2] = x; this.array[i * 2 + 1] = y; }
  setXYZ(i, x, y, z) { this.array[i * 3] = x; this.array[i * 3 + 1] = y; this.array[i * 3 + 2] = z; }
  getX(i) { return this.array[i * this.itemSize]; }
};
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
    this.attributes = { uv: new ATTR(new Float32Array(48), 2), color: new ATTR(new Float32Array(72), 3), position: new ATTR(new Float32Array(72), 3) };
  }
  dispose() {}
  setAttribute(name, a) { this.attributes[name] = a; }
  getAttribute(name) { return this.attributes[name]; }
  setIndex() {}
};
const ANY = class {
  constructor(a, b, c) {
    this.position = new V3(); this.rotation = { x: 0, y: 0, z: 0, order: 'YXZ', set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.scale = new V3(1, 1, 1);
    this.userData = {}; this.children = []; this.visible = true; this.geometry = new GEO(a, b, c);
    this.material = typeof a === 'object' && a ? a : {};
    if (!this.material.color) this.material.color = { set() { return this; }, setHex() { return this; }, getHex: () => 0xffffff };
    if (!this.material.userData) this.material.userData = {};
    this.color = { set() { return this; }, setHex() { return this; }, getHex: () => 0xffffff };
    this.fog = { color: this.color, density: 0 };
    this.parameters = { width: a, height: b, depth: c };
    this.image = mkEl('img'); this.domElement = mkEl('canvas');
    this.target = { position: new V3() };
    this.traverse = fn => fn(this);
    this.setIndex = () => {};
    this.setPixelRatio = () => {}; this.setSize = () => {}; this.render = () => {};
    this.capabilities = { isWebGL2: true };
    this.domElement = mkEl('canvas');
  }
  add(o) { this.children.push(o); return o; }
};
const THREE = new Proxy({}, { get: (t, k) => { if (k === 'Vector3') return V3; if (k === 'Float32BufferAttribute') return ATTR; if (k === 'BufferGeometry') return GEO; if (k === 'BoxGeometry' || k === 'PlaneGeometry') return GEO; return ANY; } });
globalThis.THREE = THREE;
const audioParam = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const audioNode = () => ({ connect: () => audioNode(), start() {}, stop() {}, gain: audioParam(), frequency: audioParam(), Q: audioParam(), type: 'sine', buffer: null });
globalThis.AudioContext = class { constructor() { this.sampleRate = 44100; this.destination = audioNode(); this.state = 'running'; this.currentTime = 0; } resume() {} createGain() { return audioNode(); } createOscillator() { return audioNode(); } createBufferSource() { return audioNode(); } createBiquadFilter() { return audioNode(); } createBuffer(ch, len) { return { length: len, getChannelData: () => new Float32Array(len) }; } };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.indexedDB = { open: () => ({ result: {}, then() {} }) };
globalThis.fetch = async () => ({ ok: false, text: async () => '' });
globalThis.location = { href: 'http://localhost/minecraft/index.html' };
globalThis.window = globalThis;
globalThis.addEventListener = (t, fn) => { (doc.handlers[t] ||= []).push(fn); };
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1200; globalThis.innerHeight = 800; globalThis.devicePixelRatio = 1;
globalThis.confirm = () => true;
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {};
let rafQueue = [];
globalThis.requestAnimationFrame = cb => rafQueue.push(cb);

// ---------- 按真实 index.html 搭出背包面板的父子结构 ----------
const invOverlay = mkEl('invOverlay');
const invPanel = mkEl('invPanel'); invOverlay.appendChild(invPanel);
cache.invOverlay = invOverlay; cache.invPanel = invPanel;
const creativeLabel = mkEl('creativeLabel'); invPanel.appendChild(creativeLabel);
const creativeTabs = mkEl('creativeTabs'); invPanel.appendChild(creativeTabs);
const creativeSearch = mkEl('creativeSearch'); invPanel.appendChild(creativeSearch);
const creativeScroll = mkEl('creativeScroll'); invPanel.appendChild(creativeScroll);
const creativeInv = mkEl('creativeInv'); creativeScroll.appendChild(creativeInv);
cache.creativeLabel = creativeLabel; cache.creativeTabs = creativeTabs; cache.creativeSearch = creativeSearch; cache.creativeScroll = creativeScroll; cache.creativeInv = creativeInv;
for (const id of ['mainInv', 'hotbarInv', 'armorRow', 'craftGrid', 'craftOut', 'invCloseBtn', 'recipeBtn', 'cursorItem', 'itemTip']) invPanel.appendChild(cache[id] ||= mkEl(id));
cache.cursorItem.parent = doc.body;                                  // 光标图标挂在 body 上（与真实页面一致）
const game = mkEl('game', ''); cache.game = game; doc.body.appendChild(game);
cache.overlay = mkEl('overlay'); cache.overlay.style.display = 'flex';
for (const id of ['startBtn', 'saveBtn', 'loadBtn', 'dayBtn', 'resetBtn', 'ovTitle', 'modeSurvival', 'modeCreative', 'modeLabel', 'modeDesc', 'respawnBtn', 'deathOverlay', 'sleepFade', 'fatal', 'toast', 'hotbar', 'hotbarLabel', 'hint', 'worldInfo', 'healthBar', 'hungerBar', 'oxygenBar', 'armorBar', 'modeInfo', 'dayLabel', 'fpsLabel']) cache[id] ||= mkEl(id);
cache.hotbar.parent = doc.body;

const code = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
globalThis.__mcReady = null;
eval(code);
const mc = globalThis.__mc;

function pump(n) {
  for (let i = 0; i < n; i++) {
    fakeNow += 50;
    const q = rafQueue; rafQueue = [];
    for (const cb of q) cb(fakeNow);
  }
}
pump(10);

// 游戏开始：点「开始游戏」按钮（真实路径）
dispatch(cache.startBtn, 'click', { button: 0 });
pump(5);
if (!mc.startedRef?.()) console.log('(started 未导出，跳过)');

// 按 E 打开背包（真实键盘路径）
dispatch(doc, 'keydown', { code: 'KeyE', repeat: false });
pump(2);
console.log('invOpen =', mc.invOpenRef(), ' overlay.display =', cache.overlay.style.display);
console.log('创造模式 =', mc.creativeRef(), '（默认应为 true，否则创造面板不显示格子）');
console.log('创造面板格子数 =', cache.creativeInv.children.length);

const slot = cache.creativeInv.children[0];
if (!slot) { console.log('FAIL: 创造面板没有格子'); process.exit(1); }
console.log('格子 handler 类型 =', Object.keys(slot.handlers).join(','), ' className =', slot.className);
console.log('格子父链 =', slot.parent?.id, '<-', slot.parent?.parent?.id, '<-', slot.parent?.parent?.parent?.id);

// 真实浏览器顺序：mousemove（进入格子）→ mousedown → mouseup → click
dispatch(slot, 'mousemove', { clientX: 210, clientY: 160 });
dispatch(slot, 'mouseenter', { clientX: 210, clientY: 160 });
dispatch(slot, 'mousedown', { button: 0, clientX: 210, clientY: 160 });
dispatch(slot, 'mouseup', { button: 0, clientX: 210, clientY: 160 });
dispatch(slot, 'click', { button: 0, clientX: 210, clientY: 160 });
pump(2);
console.log('点击后 cursor =', JSON.stringify(mc.cursorRef()));
console.log('cursorItem display =', cache.cursorItem.style.display, 'left =', cache.cursorItem.style.left, 'top =', cache.cursorItem.style.top);
console.log('cursorItem 内容数 =', cache.cursorItem.children.length);

if (!mc.cursorRef()) { console.log('FAIL: 点击创造格子后光标物品为空'); process.exit(1); }
console.log('OK: 创造物品栏点击路径通过');
