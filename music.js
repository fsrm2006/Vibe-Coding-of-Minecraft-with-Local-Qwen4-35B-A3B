// ---------- r231 背景音乐系统（原版式：情境选池 + 随机间隔 + 音量可调 + 缺文件静默降级） ----------
// 引擎自包含、独立加载（index.html 在 game.js 之前引入本文件）：
//   · game.js 主循环每帧调 MiniMusic.tick(dt, ctx)，ctx = { inWorld, creative, headInWater }（boss/end/nether/credits 为预留位）；
//   · game.js 用 MiniMusic.setVolume(settings.musicVol) 注入音乐音量（与音效主音量独立，设置面板可调、localStorage 持久化）。
// 曲目文件放 bgm/<池名>/*.mp3（相对路径，file:// 与 http:// 均可加载）。
// 健壮性：曲目文件缺失/解码失败 → 本会话跳过该曲并告警一次；整池为空 → 静默（原版「诡异森林无音乐」同款降级），全程不抛错。
// 自动播放策略：浏览器拦截 play()（NotAllowedError）时等首次用户交互（pointerdown/keydown）自动重试；无头环境（无 Audio）整体 no-op。
(function () {
  'use strict';
  const HAS_AUDIO = typeof Audio === 'function';
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const rand = ab => ab[0] + Math.random() * (ab[1] - ab[0]);

  // 曲目清单（池 → 相对路径）。加曲目：把文件放进对应子目录，再在这里加一行即可。
  // boss/end/nether/underwater 是原版池预留位——MiniCraft 暂无对应内容，空池 = 静默降级。
  const MANIFEST = {
    menu: ['bgm/menu/beginning.mp3'],
    overworld: [
      'bgm/overworld/chris.mp3', 'bgm/overworld/clark.mp3', 'bgm/overworld/danny.mp3',
      'bgm/overworld/door.mp3', 'bgm/overworld/dry_hands.mp3', 'bgm/overworld/haggstrom.mp3',
      'bgm/overworld/living_mice.mp3', 'bgm/overworld/mice_on_venus.mp3', 'bgm/overworld/minecraft.mp3',
      'bgm/overworld/sweden.mp3', 'bgm/overworld/wet_hands.mp3', 'bgm/overworld/equinoxe.mp3',
    ],
    creative: ['bgm/creative/aria_math.mp3', 'bgm/creative/subwoofer_lullaby.mp3'],
    credits: ['bgm/credits/alpha.mp3'],
    boss: [], end: [], nether: [], underwater: [],
  };
  // 间隔表（秒，原版口径 minecraft.wiki/w/Music）：菜单首曲 1~30s（r232 对齐原版）/ 入世界首曲 8~20s（原版曲间为 10~20 分钟；首曲取短=即时反馈+可测试，偏离已在报告注明）/ 菜单曲间 30~90s / 世界曲间 600~1200s（=原版 10~20 分钟）
  const GAP = { menuFirst: [1, 30], worldFirst: [8, 20], menu: [30, 90], world: [600, 1200] };
  const RETRY_GAP = 20;       // 曲目加载失败后的重试间隔（秒）：池里可能还有别的文件
  const EMPTY_GAP = 60;       // 空池重试间隔（秒）：万一之后补了文件
  const BLOCKED_RETRY = 3;    // 自动播放被拦后的温和重试间隔（秒）

  let vol = 0.5;               // 音乐音量（0~1，game.js 从 settings.musicVol 注入）
  let cur = null, curSrc = ''; // 当前播放的 audio 元素与曲目路径
  let curPool = '';            // 当前曲目所属池
  let curScene = null;         // 当前场景：'menu' | 'world'（null = 未初始化）
  let lastSrc = '';            // 上一首（池内 ≥2 曲时避免连重复）
  let nextIn = Infinity;       // 距下次选曲的秒数
  const scenePlays = { menu: 0, world: 0 };   // 各场景已播次数（决定用「首曲」还是「曲间」间隔）
  let gesturePending = false;  // 自动播放被拦：等用户交互
  const dead = new Set();      // 本会话加载失败的曲目（跳过）
  let warned = false;

  // 原版优先级：结尾 > 龙战 > 末地 > 下界 > 水下 > 创造 > 主世界；不在世界 = 菜单
  function poolFor(ctx) {
    if (!ctx.inWorld) return 'menu';
    if (ctx.credits) return 'credits';
    if (ctx.boss) return 'boss';
    if (ctx.inEnd) return 'end';
    if (ctx.inNether) return 'nether';
    if (ctx.headInWater) return 'underwater';
    if (ctx.creative) return 'creative';
    return 'overworld';
  }
  const sceneOf = pool => (pool === 'menu' ? 'menu' : 'world');

  function arm(scene) {
    const first = scenePlays[scene] === 0;
    nextIn = rand(scene === 'menu' ? (first ? GAP.menuFirst : GAP.menu) : (first ? GAP.worldFirst : GAP.world));
  }
  function stopNow() {
    if (!cur) return;
    const a = cur; cur = null; curSrc = '';
    try { a.pause(); a.removeAttribute('src'); a.load(); } catch (e) { /* 忽略 */ }
  }
  function tryPlay(pool, scene) {
    const list = (MANIFEST[pool] || []).filter(s => !dead.has(s));
    if (!list.length) { nextIn = EMPTY_GAP; scenePlays[scene]++; return; }   // 空池：静默降级，定期重试
    let src = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && src === lastSrc) src = list[(list.indexOf(src) + 1) % list.length];
    lastSrc = src;
    const a = new Audio();
    a.src = src; a.volume = vol; a.preload = 'auto';
    a.addEventListener('error', () => {
      if (cur !== a) return;                       // 已被停止/替换：忽略过期事件
      cur = null; curSrc = ''; dead.add(src);
      if (!warned) { warned = true; console.warn('[music] 曲目加载失败（本会话跳过）：' + src + ' —— 请检查 bgm/ 目录与 music.js 清单'); }
      nextIn = RETRY_GAP;
    });
    a.addEventListener('ended', () => {
      if (cur !== a) return;
      cur = null; curSrc = '';
      scenePlays[scene]++;
      nextIn = rand(scene === 'menu' ? GAP.menu : GAP.world);   // 原版口径：曲终后等 10~20 分钟再放下一首
    });
    cur = a; curPool = pool; curSrc = src;
    const p = a.play();
    if (p && p.catch) p.catch(err => {
      if (cur !== a) return;
      cur = null; curSrc = '';
      if (err && err.name === 'NotSupportedError') { dead.add(src); nextIn = RETRY_GAP; return; }
      gesturePending = true; nextIn = BLOCKED_RETRY;   // NotAllowedError：等用户交互再试
    });
  }

  // 每帧驱动：dt 秒；ctx = { inWorld, creative, headInWater, ...（预留） }
  function tick(dt, ctx) {
    if (!HAS_AUDIO || !(dt > 0)) return;
    ctx = ctx || {};
    const pool = poolFor(ctx);
    const scene = sceneOf(pool);
    if (scene !== curScene) {          // 菜单↔世界切换：立即停并重排（原版：进世界菜单音乐停；世界内常规池互不打断）
      stopNow();
      curScene = scene;
      arm(scene);
      return;
    }
    if (cur) return;                   // 播放中：不打断（下一首才按当前情境选池）
    nextIn -= dt;
    if (nextIn <= 0) tryPlay(pool, scene);
  }

  function setVolume(v) {
    vol = clamp01(Number(v) || 0);
    if (cur) { try { cur.volume = vol; } catch (e) { /* 忽略 */ } }
  }
  function onGesture() {
    if (!gesturePending) return;
    gesturePending = false;
    if (!cur && nextIn > 0.5) nextIn = 0.1;   // 用户已交互：立刻重试播放
  }
  try {
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
  } catch (e) { /* 无 document 的环境：忽略 */ }

  (typeof window !== 'undefined' ? window : globalThis).MiniMusic = {
    tick, setVolume, stopNow,
    state: () => ({ playing: !!cur, src: curSrc, pool: curPool, scene: curScene, nextIn: nextIn === Infinity ? -1 : nextIn, deadTracks: dead.size, gesturePending, volume: vol, gaps: GAP }),   // r232：暴露间隔表供测试断言
    manifest: MANIFEST,
    hasAudio: HAS_AUDIO,
  };
})();
