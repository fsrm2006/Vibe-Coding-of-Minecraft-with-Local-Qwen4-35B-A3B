// 临时探针：潜行探出边缘逐帧状态（交付前删除）
import fs from 'node:fs';
const code = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const stub = fs.readFileSync(new URL('./smoke.mjs', import.meta.url), 'utf8');
// 复用 smoke 的桩件前部（到 run() 之前），去掉 ESM import（eval 不支持）
const cut = stub.indexOf('eval(code);');
const head = stub.slice(0, cut).split('\n').filter(l => !l.startsWith('import') && !l.includes('import.meta')).join('\n');
const tail = stub.slice(stub.indexOf('let clock ='), stub.indexOf('const mc = globalThis.__mc'));
eval(head + '\n' + code + '\n' + tail);
const mc = globalThis.__mc;
const px = 51, pz = 45, ph = mc.surfaceTop(px, pz);
for (let z = pz; z <= pz + 3; z++) for (let x = px - 2; x <= px + 2; x++) mc.setBlock(x, ph, z, 1);
for (let z = pz - 3; z <= pz - 1; z++) for (let x = px - 2; x <= px + 2; x++) { mc.set(x, ph, z, 0); mc.set(x, ph + 1, z, 0); }
mc.setYaw(0);
docListeners.keydown(mk({ code: 'ShiftLeft' }));
mc.pos.set(px + 0.5, ph + 1, pz + 0.6); mc.vel.set(0, 0, 0);
mc.keys.KeyW = true;
for (let i = 0; i < 24; i++) {
  pump(1);
  console.log(i, 'z=' + mc.pos.z.toFixed(3), 'y=' + mc.pos.y.toFixed(3), 'vel.z=' + mc.vel.z.toFixed(3), 'onGround=' + mc.onGroundRef(), 'sneak=' + mc.sneakRef(), 'cell61=' + mc.get(px, ph, pz - 1), 'cell62=' + mc.get(px, ph, pz));
}
