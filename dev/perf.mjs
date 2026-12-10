// 性能探针：单次破坏/放置、稳态每帧成本、跨区块成本（复用 smoke 桩件）
import './stub.mjs';
await import('../game.js');
const mc = globalThis.__mc;
const t0 = () => performance.now();

// 破坏/放置成本（含 relightArea + 排队）
mc.setCreative(true);
const px = Math.floor(mc.pos.x), pz = Math.floor(mc.pos.z), ph = Math.floor(mc.pos.y);
let bt = 0, pt = 0;
for (let i = 0; i < 30; i++) {
  const x = px + i % 10, z = pz + 6 + (i >> 3), y = ph + 1;
  const s = t0(); mc.setBlock(x, y, z, 3); pt += t0() - s;
  const s2 = t0(); mc.finishBreak(mc.cellRef ? mc.cellRef(x, y, z) : { x, y, z, id: 3 }); bt += t0() - s2;
}
console.log(`place x30: ${(pt / 30).toFixed(2)}ms/次  break x30: ${(bt / 30).toFixed(2)}ms/次`);

// 稳态每帧：跑 200 帧空转（玩家不动）
let frame = 0;
for (let i = 0; i < 200; i++) { const s = t0(); mc.stepFrame ? mc.stepFrame() : mc.tick(16); frame += t0() - s; }
console.log(`idle frame avg: ${(frame / 200).toFixed(2)}ms`);

// 跨区块：连续横向走 20 个区块
let ct = 0, worst = 0;
for (let i = 0; i < 20; i++) {
  mc.pos.x += mc.CS;
  const s = t0();
  mc.ensureChunks(mc.pos.x, mc.pos.z, false);
  mc.processGenQueue(3); mc.processPendingMesh(3); mc.processRepaint(8);
  const d = t0() - s; ct += d; if (d > worst) worst = d;
}
console.log(`cross x20: total ${ct.toFixed(0)}ms, avg ${(ct / 20).toFixed(2)}ms, worst ${worst.toFixed(2)}ms`);
