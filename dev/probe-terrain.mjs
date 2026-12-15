import { readFileSync } from 'node:fs';
const src = readFileSync('./terrainWorker.js', 'utf8');
globalThis.window = {}; globalThis.self = { postMessage: null, onmessage: null };
eval(src);
const main = globalThis.window.__terrainWorkerMain;
main();
const grab = (cx, cz, seed = 0) => new Promise(res => {
  globalThis.self.postMessage = (d) => res(d);
  globalThis.self.onmessage({ data: { cx, cz, seed } });
});
const d = await grab(27, -7);   // 图三 坐标 436,28,-99 → chunk(27,-7)
const ids = new Map();
// 重建表面图：每列最高非空气格
const H = 96, CS = 16;
const g = (x, y, z) => (y < 0 || y >= H) ? 0 : d.blocks[x + z * CS + y * CS * CS];
let out = [];
for (let lz = 0; lz < 16; lz++) {
  let line = '';
  for (let lx = 0; lx < 16; lx++) {
    const x = 27 * CS + lx, z = -7 * CS + lz;
    let top = -1;
    for (let y = H - 1; y >= 0; y--) if (g(x, y, z) !== 0) { top = y; break; }
    // 找表面下第一个空气（坑）：从顶往下数空气段
    let air = 0;
    for (let y = top; y >= 0; y--) { if (g(x, y, z) === 0) air++; else break; }
    line += String(top).padStart(3);
  }
  out.push(line);
}
console.log(out.join('\n'));
// 表面 id 图
let out2 = [];
for (let lz = 0; lz < 16; lz++) {
  let line = '';
  for (let lx = 0; lx < 16; lx++) {
    const x = 27 * CS + lx, z = -7 * CS + lz;
    let top = -1;
    for (let y = H - 1; y >= 0; y--) if (g(x, y, z) !== 0) { top = y; break; }
    line += String(g(x, top, z)).padStart(3);
  }
  out2.push(line);
}
console.log('SURFACE IDS'); console.log(out2.join('\n'));
