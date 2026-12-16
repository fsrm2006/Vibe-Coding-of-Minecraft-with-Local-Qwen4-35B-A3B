// r191 bug-check：静态交叉审计（DOM id / uiSound 键 / 调用未定义函数）
import { readFileSync } from 'node:fs';
const g = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const h = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// 1) game.js 引用的 DOM id 是否都存在于 index.html
const ids = new Set([...g.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]));
const htmlIds = new Set([...h.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const missing = [...ids].filter(i => !htmlIds.has(i));
console.log('DOM ids referenced:', ids.size, 'missing in index.html:', missing.join(', ') || 'none');

// 2) uiSound.X 调用 vs 定义
const uiStart = g.indexOf('const uiSound');
const uiBlock = g.slice(uiStart, g.indexOf('};', uiStart));
const uiKeys = new Set([...uiBlock.matchAll(/^\s{2}(\w+):/gm)].map(m => m[1]));
const uiCalls = new Set([...g.matchAll(/uiSound\.(\w+)\(/g)].map(m => m[1]));
console.log('uiSound keys:', [...uiKeys].join(','), '| missing:', [...uiCalls].filter(k => !uiKeys.has(k)).join(', ') || 'none');

// 3) 顶层 function 调用 vs 定义（粗筛：游戏主文件内裸调用且全文件无定义无赋值）
const defs = new Set([...g.matchAll(/function\s+(\w+)\s*\(/g)].map(m => m[1]));
for (const m of g.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:\([^)]*\)\s*=>|function|\w+\s*=>)/g)) defs.add(m[1]);
for (const m of g.matchAll(/(\w+)\s*:\s*(?:\([^)]*\)\s*=>|function\s*\()/g)) defs.add(m[1]);
const calls = new Set([...g.matchAll(/(?<![\w.])(\w+)\s*\(/g)].map(m => m[1]));
const builtins = new Set(['if','for','while','switch','catch','function','return','typeof','new','delete','void','await','Set','Map','Array','Object','String','Number','Boolean','JSON','Math','Date','Promise','parseInt','parseFloat','isNaN','isFinite','setTimeout','setInterval','clearTimeout','clearInterval','requestAnimationFrame','cancelAnimationFrame','console','Error','TypeError','fetch','Blob','URL','Uint8Array','Float32Array','Int32Array','Uint32Array','Uint16Array','ArrayBuffer','DataView','TextEncoder','TextDecoder','encodeURIComponent','decodeURIComponent','structuredClone','queueMicrotask','alert','confirm','prompt','matchMedia','getComputedStyle','import','export','super','this','do','else','try','in','of','instanceof','case','yield','async','function','class','extends','throw','else']);
const undef = [...calls].filter(c => !defs.has(c) && !builtins.has(c) && !/^[A-Z]/.test(c));
console.log('possibly-undefined calls:', undef.join(', ') || 'none');
