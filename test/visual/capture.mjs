// 视觉基线截图：用本机 Chrome 无头模式 + DevTools 协议，按固定种子抓取关键界面。
// 不依赖 npm 包（Node 22+ 自带 WebSocket）。改动前后各跑一次，对比同名截图即可。
// 用法：node test/visual/capture.mjs [输出目录] [--only 名称,名称]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const repoRoot = resolve(import.meta.dirname, '../..');
const root = process.argv.includes('--dist') ? join(repoRoot, 'dist') : repoRoot;
const outDir = resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : join(repoRoot, 'test/visual/out'));
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const chrome = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) throw new Error('找不到 Chrome，请设置 CHROME_PATH');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
let notFound = [];
const server = createServer((req, res) => {
  let path = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path = join(path, 'index.html');
  if (!path.startsWith(root) || !existsSync(path)) { notFound.push(req.url); return res.writeHead(404).end(); }
  res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(path));
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'ra-capture-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await new Promise(done => setTimeout(done, 100));
const port = readFileSync(portFile, 'utf8').split('\n')[0];
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(target => target.type === 'page');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(done => socket.addEventListener('open', done, { once: true }));
let nextId = 0;
const pending = new Map();
const events = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
  else if (message.method && events.has(message.method)) {
    const waiters = events.get(message.method);
    events.delete(message.method);
    for (const done of waiters) done(message.params);
  }
});
const once = method => new Promise(done => {
  const list = events.get(method) ?? [];
  list.push(done);
  events.set(method, list);
});
const send = (method, params = {}) => new Promise((done, fail) => {
  const id = ++nextId;
  pending.set(id, message => message.error ? fail(new Error(`${method}: ${message.error.message}`)) : done(message.result));
  socket.send(JSON.stringify({ id, method, params }));
});
const run = async expression => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
const frames = n => run(`new Promise(done => { let k = ${n}; const step = () => --k ? requestAnimationFrame(step) : done(); requestAnimationFrame(step); })`);

// 页面内快进：用临时 AI 代打真人席，避免真人侧挂机导致画面失真。
const fastForward = seconds => run(`(async () => {
  const { Commander } = await import('/src/sim/ai.js');
  const { match, world } = window.__dbg;
  const stand = world.humanSide ? new Commander(world, 'player', 'normal') : null;
  for (let t = 0; t < ${seconds} * 30 && !world.winner; t++) { match.tick(); stand?.tick(); }
  return world.tickCount;
})()`);
// 镜头对准当前交火最密集的位置。
const focusFight = () => run(`(() => {
  const { world, camera } = window.__dbg;
  const hot = world.alerts.length ? world.alerts : [...world.entities.values()].filter(e => e.targetId != null);
  if (!hot.length) return false;
  camera.x = hot.reduce((s, e) => s + e.x, 0) / hot.length;
  camera.y = hot.reduce((s, e) => s + e.y, 0) / hot.length;
  camera.dist = 20; return true;
})()`);

const shots = [
  { name: 'lobby', url: '?seed=2333', wait: 6 },
  { name: 'm6-lobby', url: '?seed=2333', wait: 10 },
  { name: 'lobby-red', url: '?seed=2333', prepare: `document.querySelector('.faction-btn[data-faction="enemy"]').click();`, wait: 6 },
  { name: 'roster', url: '?seed=2333', prepare: `document.getElementById('rosterBtn').click(); document.querySelector('[data-preset="4"]').click();`, wait: 4 },
  { name: 'classic-start', url: '?ff&seed=2333', wait: 8 },
  { name: 'm6-settings', url: '?ff&quality=medium&seed=2333', prepare: `(() => { const { world, ui } = window.__dbg; world.tick(); document.getElementById('gearBtn').click(); const chk = document.getElementById('fpsChk'); chk.checked = true; chk.onchange(); ui.update(); })()`, wait: 6 },
  { name: 'm6-runtime-switch', url: '?ff&quality=low&seed=2333', prepare: `(() => { const { world, ui } = window.__dbg; world.tick(); document.getElementById('gearBtn').click(); document.querySelector('.q-btn[data-quality="medium"]').click(); const chk = document.getElementById('fpsChk'); chk.checked = true; chk.onchange(); ui.update(); })()`, wait: 6 },
  { name: 'm5-battle', url: '?ff&seed=2333', prepare: `(() => { const { world, game, camera, ui, renderer } = window.__dbg; world.tick(); const y = world.buildingsOf('player')[0]; const tx = y.x + 5, ty = y.y + 1; const titan = world.addUnit('player', 'titan', tx, ty); titan.shield = 175; const mlrs = world.addUnit('player', 'mlrs', tx + 2.4, ty - 1.2); world.issueCommand('player', { type: 'deploy', ids: [mlrs.id] }); world.crates.push({ id: 99, x: tx + 1.8, y: ty + 2.2, drop: 0, maxDrop: 36, ttl: 1500, spawnTick: 1 }); world.powerCd.player.scan = 0; world.powerCd.player.emp = 0; game.selection = new Set([titan.id]); camera.x = tx + 1; camera.y = ty + 0.5; camera.dist = 14.5; renderer?.snapCamera?.(); ui.update(); })()`, wait: 6 },
  { name: 'classic-4min', url: '?ff&seed=2333', forward: 240, fight: true, wait: 8 },
  { name: 'tech-tab', url: '?ff&seed=2333', prepare: `document.querySelector('.tab[data-tab="tech"]').click();`, wait: 4 },
  // 星核自定义着色器在 SwiftShader CPU 软渲染 + 4x MSAA HalfFloat 后处理下极慢，无头抓图保留 ?lowfx
  { name: 'rift-start', url: '?lowfx&seed=2333', wait: 8 },
  { name: 'rift-modules', url: '?lowfx&seed=2333', prepare: `(() => { const { world, ui } = window.__dbg; world.rift.score.player = 600; world.tick(); ui.update(); })()`, wait: 6 },
  { name: 'rift-90s', url: '?lowfx&seed=2333', forward: 90, fight: true, wait: 8 },
  { name: 'result', url: '?ff&seed=2333', forward: 30, prepare: `(() => { const { world, ui } = window.__dbg; world.timeLimit = world.tickCount; world.checkWinner(); ui.update(); })()`, wait: 4 },
  { name: 'mobile-rift', url: '?lowfx&seed=2333', width: 844, height: 390, mobile: true, wait: 8 },
  // PR #6 英雄级 3D 模型与史诗玩法视觉验收图集
  { name: 'hero-hangar-titan', url: '?seed=2333', prepare: `document.querySelector('.mode-btn[data-mode="apex"]').click();`, wait: 8 },
  { name: 'hero-hangar-apoc', url: '?seed=2333', prepare: `document.querySelector('.faction-btn[data-faction="enemy"]').click(); document.querySelector('.sc-btn[data-showcase="apoc"]').click();`, wait: 8 },
  { name: 'hero-hangar-kirov', url: '?seed=2333', prepare: `document.querySelector('.faction-btn[data-faction="enemy"]').click(); document.querySelector('.sc-btn[data-showcase="kirov"]').click();`, wait: 8 },
  { name: 'hero-hangar-carrier', url: '?seed=2333', prepare: `document.querySelector('.faction-btn[data-faction="enemy"]').click(); document.querySelector('.sc-btn[data-showcase="carrier"]').click();`, wait: 8 },
  { name: 'hero-apex-battle', url: '?ff&mode=apex&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    for (let i = 0; i < 40; i++) world.tick();
    const y = world.buildingsOf('player')[0];
    const cx = y.x + 8, cy = y.y + 1;
    // 布置全明星旗舰决战阵型（拉开站位防空天航母遮挡天启重坦）
    const titan = world.unitsOf('player').find(u => u.type === 'titan') || world.addUnit('player', 'titan', cx - 3.6, cy + 0.6);
    titan.x = cx - 3.6; titan.y = cy + 0.6; titan.dir = -0.08; titan.shield = 250; titan.dropPod = 0; titan.skillCd = 0;
    const prism = world.unitsOf('player').find(u => u.type === 'prism') || world.addUnit('player', 'prism', cx - 5.2, cy - 2.0);
    prism.x = cx - 5.2; prism.y = cy - 2.0; prism.dir = 0.1; prism.dropPod = 0;
    const mlrs = world.unitsOf('player').find(u => u.type === 'mlrs') || world.addUnit('player', 'mlrs', cx - 5.0, cy + 3.2);
    mlrs.x = cx - 5.0; mlrs.y = cy + 3.2; mlrs.dir = -0.22; mlrs.dropPod = 0; mlrs.sieged = true;
    const gunship = world.unitsOf('player').find(u => u.type === 'gunship') || world.addUnit('player', 'gunship', cx - 2.2, cy - 2.8);
    gunship.x = cx - 2.2; gunship.y = cy - 2.8; gunship.dir = 0.18;
    const apoc = world.addUnit('enemy', 'apoc', cx + 2.8, cy + 0.3);
    apoc.dir = Math.PI + 0.1; apoc.juggernaut = 180;
    const kirov = world.addUnit('enemy', 'kirov', cx + 4.4, cy - 2.8);
    kirov.dir = Math.PI - 0.18;
    const carrier = world.addUnit('enemy', 'carrier', cx + 2.6, cy + 4.2);
    carrier.dir = Math.PI + 0.35;
    world.fx.push({ type: 'railbeam', side: 'player', x1: titan.x + 0.5, y1: titan.y, x2: apoc.x + 2.4, y2: apoc.y - 0.1, ttl: 24, max: 26 });
    world.fx.push({ type: 'swarmBeam', side: 'enemy', x1: carrier.x - 1.1, y1: carrier.y - 0.8, x2: titan.x, y2: titan.y, alt1: 2.7, alt2: 1.0, ttl: 16, max: 18 });
    world.fx.push({ type: 'swarmBeam', side: 'enemy', x1: carrier.x + 0.8, y1: carrier.y - 1.2, x2: prism.x, y2: prism.y, alt1: 2.8, alt2: 0.5, ttl: 16, max: 18 });
    world.superCd.player = 0;
    world.powerCd.player.scan = 0; world.powerCd.player.emp = 0;
    world.updateFog();
    game.selection = new Set([titan.id]);
    camera.x = cx + 0.2; camera.y = cy + 0.6; camera.dist = 16.5; camera.yaw = 0.36;
    renderer?.snapCamera?.();
    renderer?.render?.();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'hero-nuke-ion', url: '?ff&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const y = world.buildingsOf('player')[0];
    const cx = y.x + 7, cy = y.y + 1;
    const titan = world.addUnit('player', 'titan', cx - 5.4, cy + 3.4); titan.shield = 250; titan.dir = -0.35;
    const apoc = world.addUnit('enemy', 'apoc', cx + 5.4, cy + 3.4); apoc.juggernaut = 180; apoc.dir = Math.PI + 0.3;
    const carrier = world.addUnit('enemy', 'carrier', cx + 0.2, cy + 4.8); carrier.dir = -1.2;
    // 同时呈现蓝军「天基离子炮」与红军「战术核导弹 3D 蘑菇云 + 辐射区」双阵营终极史诗场面
    world.fx.push({ type: 'ionHit', side: 'player', x: cx - 3.8, y: cy - 1.0, r: 4.2, ttl: 34, max: 42 });
    world.fx.push({ type: 'nukeHit', side: 'enemy', x: cx + 3.8, y: cy - 0.6, r: 4.8, ttl: 66, max: 105 });
    world.fallouts.push({ side: 'enemy', x: cx + 3.8, y: cy - 0.6, r: 4.4, ttl: 320, max: 360 });
    world.upgrades.player.owned.add('super'); world.superCd.player = 0;
    world.updateFog();
    game.selection = new Set([titan.id]);
    camera.x = cx; camera.y = cy + 0.8; camera.dist = 23.0; camera.yaw = 0.32;
    renderer?.snapCamera?.();
    renderer?.render?.();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #7 战斗特效与战场环境细节专项近景验收
  { name: 'vfx-combat-closeup', url: '?ff&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const y = world.buildingsOf('player')[0];
    const cx = y.x + 7.5, cy = y.y + 1.5;
    // 蓝方钢铁突击群 + 持久坦克履带压痕 + 残血冒火载具 + 开炮车身后坐
    const cheetah = world.addUnit('player', 'cheetah', cx - 3.6, cy + 1.2); cheetah.dir = -0.15; cheetah.recoil = 4;
    const titan = world.addUnit('player', 'titan', cx - 4.2, cy - 1.4); titan.dir = 0.2; titan.shield = 250;
    const prism = world.addUnit('player', 'prism', cx - 2.6, cy + 3.0); prism.dir = -0.45;
    // 红方重装防线 + 磁暴线圈 + 燃烧残骸
    const apoc = world.addUnit('enemy', 'apoc', cx + 3.2, cy + 0.6); apoc.dir = Math.PI + 0.1; apoc.recoil = 5;
    const tyrant = world.addUnit('enemy', 'tyrant', cx + 2.8, cy - 2.2); tyrant.dir = Math.PI - 0.12; tyrant.hp = tyrant.maxHp * 0.3;
    const tesla = world.addBuilding('enemy', 'tesla', Math.floor(cx + 4), Math.floor(cy + 2));
    // 压出一串沿途坦克双轨履带印 + 留下一枚清晰可见的冷却熔岩裂纹弹坑
    for (let i = 1; i <= 6; i++) {
      renderer.stampTrack(cheetah.x - i * 0.82, cheetah.y + i * 0.12, cheetah.dir, 0.9);
      renderer.stampTrack(apoc.x + i * 0.85, apoc.y - i * 0.08, apoc.dir, 1.18);
    }
    renderer.spawnScorch(cx + 0.3, cy - 2.3, 2.35, true);
    // 触发 5 层复合陆地爆炸 + 冷却熔岩弹坑 + 炮口激尘 + 3D 立体多分支磁暴闪电 + 光棱束 + 飞驰带尾焰导弹 + 燃烧残骸
    world.fx.push({ type: 'boom', x: cx + 0.4, y: cy - 0.5, r: 1.45, ttl: 26, max: 26 });
    world.fx.push({ type: 'boom', x: cx - 0.6, y: cy + 1.8, r: 1.05, ttl: 24, max: 24 });
    world.fx.push({ type: 'muzzle', x: cheetah.x + 0.7, y: cheetah.y - 0.1, dir: cheetah.dir, big: true, alt: 0.45, ttl: 6, max: 6 });
    world.fx.push({ type: 'muzzle', x: apoc.x - 0.9, y: apoc.y + 0.1, dir: apoc.dir, big: true, alt: 0.55, ttl: 6, max: 6 });
    world.fx.push({ type: 'beam', side: 'enemy', x1: tesla.x, y1: tesla.y, x2: cheetah.x, y2: cheetah.y, alt1: 1.1, alt2: 0.45, color: '#62e8ff', jag: true, ttl: 12, max: 12 });
    world.fx.push({ type: 'beam', side: 'player', x1: prism.x + 0.4, y1: prism.y - 0.2, x2: apoc.x, y2: apoc.y, alt1: 0.55, alt2: 0.55, color: '#ffdf6b', ttl: 12, max: 12 });
    world.fx.push({ type: 'wreck', x: cx + 0.8, y: cy + 2.3, heavy: true, ttl: 260, max: 300 });
    world.projectiles.push(
      { x: cx - 1.2, y: cy - 1.2, tx: tyrant.x, ty: tyrant.y, totalDist: 6.5, alt0: 0.6, homing: true, splash: 1.4, dtype: 'explosive' },
      { x: cx + 1.0, y: cy - 1.6, tx: titan.x, ty: titan.y, totalDist: 6.2, alt0: 0.7, homing: true, splash: 1.4, dtype: 'explosive' },
      { x: cx - 0.8, y: cy + 0.2, tx: apoc.x, ty: apoc.y, totalDist: 5.5, alt0: 0.5, dtype: 'energy' },
    );
    world.updateFog();
    game.selection = new Set([cheetah.id, titan.id]);
    camera.x = cx; camera.y = cy + 0.4; camera.dist = 13.5; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    // CPU 同步特效并推进 0.16s 粒子演化（避免 SwiftShader 连续重复 4 次全帧 WebGL 渲染）
    renderer.animDt = 0.016;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncProjectiles();
    renderer.syncFx();
    // 补一次短距导弹位移，拉出清晰翻滚导弹尾烟与灼热尾焰火花
    for (const p of world.projectiles) {
      const dx = p.tx - p.x, dy = p.ty - p.y, len = Math.hypot(dx, dy) || 1;
      for (let s = 1; s <= 4; s++) {
        p.x += (dx / len) * 0.35; p.y += (dy / len) * 0.35;
        renderer.syncProjectiles();
      }
    }
    renderer.particles.update(0.15);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'vfx-env-river', url: '?ff&map=river&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 定位到晨雾河谷西侧桥梁 + 临岸金矿/松林/玄武岩，全图开视野以便近景验收水体焦散/岸线白沫/桥梁航标/矿晶反光
    const br = world.bridges?.[0] || { x: 20.5, width: 6 };
    const cx = br.x + 2.5, cy = 48;
    const lead = world.addUnit('player', 'apoc', br.x - 0.8, cy - 1.6); lead.dir = Math.PI / 2;
    const tank = world.addUnit('player', 'cheetah', br.x + 1.1, cy - 3.6); tank.dir = Math.PI / 2;
    const harv = world.addUnit('player', 'harvester', cx + 1.2, cy - 9.2); harv.dir = -0.6; harv.state = 'harvest';
    for (let i = 1; i <= 5; i++) renderer.stampTrack(br.x - 0.8, cy - 1.6 - i * 0.82, Math.PI / 2, 1.15);
    // 补一发落水炮弹激起水柱与双层扩散涟漪 + 触发一批河谷晨雾与金矿反光微粒
    world.fx.push({ type: 'boom', x: br.x + 6.4, y: 47.8, r: 1.0, ttl: 18, max: 18 });
    world.fog.fill(2);
    world.fogVersion++;
    camera.x = cx + 0.6; camera.y = cy - 2.6; camera.dist = 16.5; camera.yaw = 0.38;
    renderer?.snapCamera?.();
    renderer.animDt = 0.2;
    renderer.updateCamera();
    if (renderer.waterMat) renderer.waterMat.uniforms.uTime.value = 3.2;
    renderer.syncEntities();
    renderer.syncFx();
    for (let a = 0; a < 14; a++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    renderer.particles.update(0.18);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'vfx-base-living', url: '?ff&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const y = world.buildingsOf('player')[0];
    const cx = y.x + 2.0, cy = y.y - 1.2;
    const fac = world.addBuilding('player', 'factory', y.tx + 4, y.ty - 1);
    fac.queue.push('cheetah');
    const radar = world.addBuilding('player', 'radar', y.tx + 1, y.ty - 4);
    const pwr = world.addBuilding('player', 'power', y.tx - 3, y.ty - 3);
    pwr.hp = pwr.maxHp * 0.36; // 展示轻战损冒烟+电路打火细节
    const harv = world.unitsOf('player').find(u => u.type === 'harvester') || world.addUnit('player', 'harvester', cx + 4.5, cy + 2.0);
    harv.x = y.x + 5.6; harv.y = y.y + 3.2; harv.dir = 0.4; harv.state = 'harvest';
    const c1 = world.addUnit('player', 'cheetah', y.x + 1.8, y.y + 3.2); c1.dir = -0.35;
    const c2 = world.addUnit('player', 'apoc', y.x + 3.6, y.y + 2.4); c2.dir = -0.5;
    for (let i = 1; i <= 4; i++) renderer.stampTrack(c2.x - Math.cos(c2.dir) * i * 0.82, c2.y - Math.sin(c2.dir) * i * 0.82, c2.dir, 1.15);
    game.markers.push({ x: y.x + 6.2, y: y.y - 0.8, type: 'move', ttl: 24, max: 30 });
    world.fog.fill(2);
    world.fogVersion++;
    camera.x = cx + 1.2; camera.y = cy + 0.6; camera.dist = 15.2; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    renderer.animDt = 0.35;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncHelpers();
    renderer.syncFx();
    for (let a = 0; a < 10; a++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    renderer.particles.update(0.16);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #9 四张地图生态与专属地标专项验收（工业矿区 / 晨雾河谷钢拱桥 / 玄武峡谷 / 战火草原）
  { name: 'map-standard', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const out = [...world.entities.values()].find(e => e.kind === 'building' && e.type === 'outpost');
    const cx = out ? out.x : 38, cy = out ? out.y + 1.5 : 46;
    const t1 = world.addUnit('player', 'cheetah', cx - 2.6, cy + 3.2); t1.dir = -0.6;
    const t2 = world.addUnit('player', 'harvester', cx + 1.6, cy + 4.4); t2.dir = -1.2; t2.state = 'harvest';
    world.fog.fill(2); world.fogVersion++;
    camera.x = cx - 0.6; camera.y = cy + 1.0; camera.dist = 16.5; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    renderer.animDt = 0.25; renderer.updateCamera(); renderer.syncEntities(); renderer.syncFx();
    for (let a = 0; a < 10; a++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    renderer.particles.update(0.16); renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'map-maze', url: '?ff&map=maze&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 定位到地图上最密集的玄武岩峭壁山脊旁（同步展示六棱柱状玄武岩峰、峭壁层理熔岩赤缝、焦褐松林与赤核警示灯塔）
    let bestX = 48, bestY = 48, bestScore = -1;
    for (let ty = 18; ty < 78; ty += 3) {
      for (let tx = 18; tx < 78; tx += 3) {
        let rocks = 0, grass = 0;
        for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
          const t = world.tileAt(tx + dx, ty + dy);
          if (t === 2) rocks++;
          if (t === 0) grass++;
        }
        const score = rocks > 8 && grass > 20 ? rocks : -1;
        if (score > bestScore) { bestScore = score; bestX = tx; bestY = ty; }
      }
    }
    const findFree = (ox, oy) => {
      for (let r = 0; r < 10; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = bestX + ox + dx, y = bestY + oy + dy;
        if (world.inBounds(x, y) && world.tileAt(x, y) === 0 && world.bgrid[world.idx(x, y)] === -1) return [x + 0.5, y + 0.5];
      }
      return [bestX, bestY];
    };
    const [ax, ay] = findFree(3, 3);
    const [tx, ty] = findFree(-3, 3);
    const a1 = world.addUnit('enemy', 'apoc', ax, ay); a1.dir = -2.4;
    const c1 = world.addUnit('player', 'titan', tx, ty); c1.dir = -0.4; c1.shield = 250;
    world.fog.fill(2); world.fogVersion++;
    camera.x = bestX; camera.y = bestY + 0.5; camera.dist = 18.0; camera.yaw = 0.44;
    renderer?.snapCamera?.();
    renderer.animDt = 0.25; renderer.updateCamera(); renderer.syncEntities(); renderer.syncFx();
    for (let a = 0; a < 22; a++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    renderer.particles.update(0.22); renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'map-plains', url: '?ff&map=plains&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 聚焦战火草原中场 (48,48) 战略十字公路、断壁残垣、反坦克拒马与历史弹坑
    const c1 = world.addUnit('player', 'cheetah', 46.2, 49.4); c1.dir = -0.7;
    const c2 = world.addUnit('player', 'prism', 44.5, 50.8); c2.dir = -0.65;
    const e1 = world.addUnit('enemy', 'tyrant', 50.6, 46.4); e1.dir = 2.45;
    for (let i = 1; i <= 5; i++) renderer.stampTrack(c1.x - Math.cos(c1.dir) * i * 0.82, c1.y - Math.sin(c1.dir) * i * 0.82, c1.dir, 0.9);
    world.fog.fill(2); world.fogVersion++;
    camera.x = 48.0; camera.y = 48.0; camera.dist = 18.0; camera.yaw = 0.40;
    renderer?.snapCamera?.();
    renderer.animDt = 0.25; renderer.updateCamera(); renderer.syncEntities(); renderer.syncFx();
    for (let a = 0; a < 12; a++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    renderer.particles.update(0.18); renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #9 扩展：自然生态、时间光线、风雨雷电、瀑布雪山与动植物人物实拍图集
  { name: 'scenic-waterfall-dawn', url: '?ff&map=river&tod=dawn&weather=mist&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const wf = renderer.scenic?.waterfalls?.[0] || { x: 31, z: 44 };
    // 把一只梅花鹿群与白天鹅安排在瀑布河畔观赏区，直观验收瀑布/雪松/垂柳/天鹅/睡莲/鹿群/丁达尔晨光
    if (renderer.scenic?.deer?.[0]) {
      const d = renderer.scenic.deer[0];
      d.x = wf.x - 4.2; d.z = 40.6; d.homeX = d.x; d.homeZ = d.z; d.dir = 0.6; d.speed = 0;
    }
    if (renderer.scenic?.deer?.[1]) {
      const d = renderer.scenic.deer[1];
      d.x = wf.x - 3.1; d.z = 41.2; d.homeX = d.x; d.homeZ = d.z; d.dir = 2.1; d.speed = 0;
    }
    if (renderer.scenic?.swans?.[0]) {
      renderer.scenic.swans[0].cx = wf.x + 2.8; renderer.scenic.swans[0].cz = 47.4;
    }
    if (renderer.scenic?.swans?.[1]) {
      renderer.scenic.swans[1].cx = wf.x - 2.6; renderer.scenic.swans[1].cz = 48.0;
    }
    world.fog.fill(2); world.fogVersion++;
    camera.x = wf.x - 0.8; camera.y = wf.z + 1.6; camera.dist = 15.8; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.22; renderer.animTime = 4.2;
    renderer.updateCamera();
    if (renderer.waterMat) renderer.waterMat.uniforms.uTime.value = 4.2;
    renderer.syncEntities();
    for (let k = 0; k < 6; k++) renderer.scenic?.update(0.18, 4.2 + k * 0.18);
    renderer.particles.update(0.24);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'scenic-thunderstorm', url: '?ff&map=standard&tod=dusk&weather=rain&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    const y = world.buildingsOf('player')[0];
    const c1 = world.addUnit('player', 'apoc', y.x + 4.2, y.y + 1.8); c1.dir = -0.35;
    const c2 = world.addUnit('player', 'cheetah', y.x + 2.2, y.y + 3.0); c2.dir = -0.5;
    world.fog.fill(2); world.fogVersion++;
    camera.x = y.x + 2.5; camera.y = y.y + 0.8; camera.dist = 16.5; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    renderer.animDt = 0.05; renderer.animTime = 2.0;
    renderer.updateCamera();
    renderer.syncEntities();
    // 触发一道划破暮色暴风雨夜空的 3D 锯齿天际闪电 + 打开设置浮窗展示实时天时/天气切换
    renderer.scenic?.triggerLightning(y.x + 5.8, y.y - 2.5);
    renderer.scenic?.update(0.02, 2.0);
    renderer.particles.update(0.08);
    document.getElementById('gearBtn')?.click();
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'scenic-snow-meadow', url: '?ff&map=plains&tod=dawn&weather=snow&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 晨光飘雪战火草原：白雪皑皑的十字公路、断壁残垣、林间鹿群与飘飞雪花
    if (renderer.scenic?.deer?.length >= 3) {
      const pts = [[46.8, 46.2, 0.4], [47.9, 45.6, 2.2], [45.6, 47.0, -0.5]];
      pts.forEach(([x, z, dir], i) => {
        const d = renderer.scenic.deer[i];
        d.x = x; d.z = z; d.homeX = x; d.homeZ = z; d.dir = dir; d.speed = 0;
      });
    }
    const c1 = world.addUnit('player', 'cheetah', 51.6, 50.8); c1.dir = -2.35;
    world.fog.fill(2); world.fogVersion++;
    camera.x = 48.2; camera.y = 47.8; camera.dist = 16.8; camera.yaw = 0.38;
    renderer?.snapCamera?.();
    renderer.animDt = 0.16; renderer.animTime = 3.0;
    renderer.updateCamera();
    renderer.syncEntities();
    for (let k = 0; k < 28; k++) { renderer.scenic.weatherFxT = 0; renderer.scenic.update(0.12, 3.0 + k * 0.12); }
    renderer.particles.update(0.5);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #10 常规主力装备、无人机与全套基地建筑/防御炮塔 CAD 近景验收
  { name: 'eq-armor-lineup', url: '?ff&map=plains&tod=day&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 清除原有单位，在战火草原开阔平地 (30,66) 排布盟军（蓝钢）与红军（锈红）全套升级主力装备近景阅兵阵
    for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.killEntity(e);
    const cx = 33.5, cy = 61.5;
    const alliedRow = [
      ['cheetah', -5.4, 1.3], ['hunter', -3.2, 1.3], ['mirage', -1.0, 1.3],
      ['aurora', 1.2, 1.3], ['harvester', 3.5, 1.3], ['mcv', 5.9, 1.3],
    ];
    for (const [t, dx, dz] of alliedRow) {
      const u = world.addUnit('player', t, cx + dx, cy + dz);
      u.dir = 0.55;
      if (t === 'mirage') u.cloak = 90; // 现形展示隐身坦克本体
      if (t === 'harvester') u.load = 300; // 满载金矿晶体
    }
    const redRow = [
      ['tyrant', -5.2, -1.6], ['cheetah', -2.9, -1.6], ['hunter', -0.7, -1.6],
      ['harvester', 1.7, -1.6], ['mcv', 4.3, -1.6],
    ];
    for (const [t, dx, dz] of redRow) {
      const u = world.addUnit('enemy', t, cx + dx, cy + dz);
      u.dir = 0.55;
      if (t === 'harvester') u.load = 300;
    }
    // 空中盘旋升级版幽灵四涵道无人机与死神隐身察打无人机（错开地面载具位置，轮廓完整）
    const g1 = world.addUnit('player', 'ghost', cx - 3.6, cy - 3.3); g1.dir = 0.55;
    const r1 = world.addUnit('player', 'reaper', cx + 0.4, cy - 3.5); r1.dir = 0.55;
    const r2 = world.addUnit('enemy', 'reaper', cx + 3.6, cy - 3.5); r2.dir = 0.55;
    world.fog.fill(2); world.fogVersion++;
    camera.x = cx + 1.0; camera.y = cy - 0.6; camera.dist = 13.0; camera.yaw = 0.24;
    renderer?.snapCamera?.();
    renderer.animDt = 0.25; renderer.animTime = 2.6;
    renderer.updateCamera();
    renderer.syncEntities();
    // 再推进一帧让 oreFill 满载金晶完全平滑展开
    renderer.animDt = 0.5;
    renderer.syncEntities();
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'eq-base-complex', url: '?ff&map=plains&tod=day&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    // 在开阔草坪 (28,64) 构建完整升级版 CAD 军事基地建筑群与全套防御炮塔阵地
    const bx = 28, by = 64;
    const layout = [
      ['player', 'yard', bx - 4, by - 4],
      ['player', 'factory', bx, by - 4],
      ['player', 'npower', bx + 4, by - 4],
      ['player', 'refinery', bx - 4, by],
      ['player', 'radar', bx, by],
      ['player', 'power', bx + 3, by],
      ['player', 'barracks', bx + 6, by],
      ['player', 'repair', bx - 4, by + 3],
      ['player', 'outpost', bx - 1, by + 3],
      ['player', 'tesla', bx + 2, by + 3],
      ['player', 'laser', bx + 4, by + 3],
      ['player', 'sam', bx + 6, by + 3],
      ['player', 'railgun', bx + 8, by + 3],
    ];
    for (const [side, type, tx, ty] of layout) {
      const b = world.addBuilding(side, type, tx, ty);
      if (b && type === 'factory') b.queue.push('cheetah');
      if (b && type === 'railgun') b.dir = 0.4;
    }
    const harv = world.addUnit('player', 'harvester', bx - 2.4, by + 2.1); harv.dir = -0.7; harv.load = 300;
    const tank = world.addUnit('player', 'cheetah', bx + 0.5, by + 2.0); tank.dir = 0.45;
    world.fog.fill(2); world.fogVersion++;
    camera.x = bx + 2.8; camera.y = by + 0.4; camera.dist = 15.8; camera.yaw = 0.34;
    renderer?.snapCamera?.();
    renderer.animDt = 0.22; renderer.animTime = 2.8;
    renderer.updateCamera();
    renderer.syncEntities();
    // 跳过建造脚手架过渡动画，直接展示已落成的完整精雕基地与满载采矿车
    for (const rec of renderer.meshMap.values()) {
      if (rec.buildFx) { renderer.disposeBuildFx(rec); rec.buildProg = undefined; }
    }
    renderer.animDt = 0.45;
    renderer.syncEntities();
    renderer.particles.update(0.16);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #11 全武器专属战斗特效 + 载具殉爆/建筑连环毁伤/EMP 穹顶电弧实拍验收
  { name: 'vfx-weapons-showcase', url: '?ff&map=plains&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.killEntity(e);
    const cx = 48, cy = 48;
    // 左翼盟军多兵种矩阵 → 右翼红军重装与基地靶标，展示全武器差异化光束/高抛导弹/轨炮马赫环/等离子球/基洛夫航弹
    const prism = world.addUnit('player', 'prism', cx - 6.2, cy - 2.6); prism.dir = 0.08;
    const aurora = world.addUnit('player', 'aurora', cx - 6.0, cy - 0.4); aurora.dir = 0.04;
    const mirage = world.addUnit('player', 'mirage', cx - 5.8, cy + 1.8); mirage.dir = -0.05; mirage.cloak = 90;
    const mlrs = world.addUnit('player', 'mlrs', cx - 7.8, cy + 3.6); mlrs.dir = -0.35; mlrs.sieged = true;
    const longsw = world.addUnit('player', 'longsword', cx - 7.8, cy - 4.4); longsw.dir = 0.35; longsw.sieged = true;
    const gunship = world.addUnit('player', 'gunship', cx - 4.4, cy + 3.8); gunship.dir = -0.32;
    const titan = world.addUnit('player', 'titan', cx - 4.2, cy - 4.2); titan.dir = 0.25; titan.shield = 250;

    const apoc = world.addUnit('enemy', 'apoc', cx + 3.6, cy - 2.2); apoc.dir = Math.PI;
    const tyrant1 = world.addUnit('enemy', 'tyrant', cx + 3.8, cy + 0.1); tyrant1.dir = Math.PI;
    const tyrant2 = world.addUnit('enemy', 'tyrant', cx + 3.4, cy + 2.4); tyrant2.dir = Math.PI;
    const tesla = world.addBuilding('enemy', 'tesla', cx + 5, cy - 5);
    const kirov = world.addUnit('enemy', 'kirov', cx + 1.2, cy - 5.0); kirov.dir = Math.PI * 0.85;

    // 1) 4 种截然不同的高能光束（光棱双螺旋 / 极光螺旋粒子 / 幻影热浪伏击 / 磁暴分叉闪电）+ 狙击音爆环
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: prism.x + 0.5, y1: prism.y, x2: apoc.x, y2: apoc.y, alt1: 0.6, alt2: 0.55, color: '#d8ff88', ttl: 12, max: 12 });
    world.fx.push({ type: 'beam', weapon: 'beam', side: 'player', x1: aurora.x + 0.5, y1: aurora.y, x2: tyrant1.x, y2: tyrant1.y, alt1: 0.55, alt2: 0.5, color: '#3ef0ff', ttl: 12, max: 12 });
    world.fx.push({ type: 'beam', weapon: 'mirageW', side: 'player', x1: mirage.x + 0.5, y1: mirage.y, x2: tyrant2.x, y2: tyrant2.y, alt1: 0.48, alt2: 0.45, color: '#ffd878', twin: true, ttl: 12, max: 12 });
    world.fx.push({ type: 'beam', weapon: 'teslaW', side: 'enemy', x1: tesla.x, y1: tesla.y, x2: titan.x, y2: titan.y, alt1: 1.15, alt2: 0.9, color: '#72dcff', jag: true, ttl: 12, max: 12 });
    world.fx.push({ type: 'tracer', weapon: 'sniperW', side: 'player', x1: cx - 5.5, y1: cy + 3.2, x2: tyrant2.x, y2: tyrant2.y - 0.3, alt1: 0.45, alt2: 0.45, color: '#fff4b8', ttl: 10, max: 10 });

    // 2) 高抛巡航导弹 + 3 枚火箭炮齐射弧线 + 泰坦高速轨炮马赫环 + 浮空炮艇等离子球 + 基洛夫重型航弹
    world.projectiles.push(
      { x: longsw.x + 2.8, y: longsw.y + 1.0, tx: apoc.x + 0.8, ty: apoc.y - 0.2, weapon: 'cruise', side: 'player', homing: true, alt0: 0.6, totalDist: 12.2 },
      { x: mlrs.x + 2.6, y: mlrs.y - 0.8, tx: tyrant1.x + 0.4, ty: tyrant1.y + 0.4, weapon: 'mlrsW', side: 'player', homing: true, alt0: 0.55, totalDist: 11.8 },
      { x: mlrs.x + 4.1, y: mlrs.y - 1.3, tx: tyrant1.x + 0.6, ty: tyrant1.y - 0.3, weapon: 'mlrsW', side: 'player', homing: true, alt0: 0.55, totalDist: 11.8 },
      { x: titan.x + 3.2, y: titan.y + 0.8, tx: apoc.x, ty: apoc.y, weapon: 'titanW', side: 'player', homing: true, alt0: 1.1, totalDist: 8.2 },
      { x: gunship.x + 3.4, y: gunship.y - 1.0, tx: tyrant2.x, ty: tyrant2.y, weapon: 'plasmaW', side: 'player', homing: false, alt0: 1.65, totalDist: 8.2 },
      { x: kirov.x - 0.6, y: kirov.y + 0.6, tx: cx - 0.8, ty: cy - 3.6, weapon: 'kirovW', side: 'enemy', homing: false, alt0: 2.2, totalDist: 2.6 },
    );

    // 3) 对应专属炮口焰与专属命中（等离子内爆 + 轨炮穿甲 + 温压爆炸）
    world.fx.push(
      { type: 'muzzle', weapon: 'titanW', x: titan.x + 0.8, y: titan.y + 0.2, dir: titan.dir, big: true, alt: 1.1, ttl: 6, max: 6 },
      { type: 'muzzle', weapon: 'mlrsW', x: mlrs.x + 0.5, y: mlrs.y - 0.2, dir: mlrs.dir, big: true, alt: 0.65, ttl: 6, max: 6 },
      { type: 'boom', weapon: 'plasmaW', x: tyrant2.x + 1.2, y: tyrant2.y + 0.6, r: 0.9, ttl: 16, max: 16 },
      { type: 'boom', weapon: 'railW', dir: 0.25, x: apoc.x + 0.5, y: apoc.y - 0.6, r: 0.7, ttl: 16, max: 16 },
      { type: 'boom', weapon: 'cruise', x: cx + 1.4, y: cy + 3.6, r: 1.55, ttl: 18, max: 18 },
    );

    world.fog.fill(2); world.fogVersion++;
    camera.x = cx - 0.4; camera.y = cy - 0.2; camera.dist = 16.2; camera.yaw = 0.22;
    renderer?.snapCamera?.();
    renderer.animDt = 0.02; renderer.animTime = 3.4;
    renderer.updateCamera();
    renderer.syncEntities();
    // 推进弹丸 6 小步，拉出高抛导弹烟迹弧与轨炮空中马赫激波环
    for (let s = 0; s < 6; s++) {
      for (const p of world.projectiles) {
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy) || 1;
        p.x += (dx / d) * 0.42; p.y += (dy / d) * 0.42;
      }
      renderer.syncProjectiles();
    }
    renderer.syncFx();
    renderer.particles.update(0.14);
    renderer.debris?.update(0.14, renderer.particles);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'vfx-destruction-cinematic', url: '?ff&map=plains&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.tick();
    for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.killEntity(e);
    const cx = 48, cy = 48;
    // 1) 重坦弹药架殉爆（高压垂直火柱 + 炮塔飞天翻滚拖烟 + 燃烧残骸 + 3D 红热弹片崩飞）
    world.fx.push(
      { type: 'wreck', x: cx - 2.6, y: cy + 1.0, heavy: true, ttl: 500, max: 600 },
      { type: 'turretPop', x: cx - 2.6, y: cy + 1.0, side: 'enemy', ttl: 42, max: 52 },
      { type: 'boom', x: cx - 2.6, y: cy + 1.0, r: 1.35, ttl: 16, max: 16 },
    );
    // 2) 敌方基地建筑连环二次殉爆（3×3 建筑残骸 + 延迟内爆 + 漫天碎甲与熔岩坑）
    world.fx.push({ type: 'boom', x: cx + 2.8, y: cy - 1.4, r: 2.1, bw: 3, bh: 3, ttl: 18, max: 18 });
    // 3) EMP 3D 线框电穹顶 + 6 条贴地辐射闪电触须 + 泰坦能量护盾受击弹火花
    const titan = world.addUnit('player', 'titan', cx - 4.4, cy - 2.0); titan.dir = 0.25; titan.shield = 220;
    const t1 = world.addUnit('enemy', 'tyrant', cx + 1.8, cy + 2.4); t1.dir = -2.6; t1.stun = 60;
    const t2 = world.addUnit('enemy', 'cheetah', cx + 3.4, cy + 1.8); t2.dir = -2.8; t2.stun = 60;
    world.fx.push(
      { type: 'emp', x: cx + 2.4, y: cy + 2.2, r: 3.6, ttl: 24, max: 28 },
      { type: 'shieldHit', x: titan.x, y: titan.y, r: 1.3, ttl: 12, max: 12 },
    );
    world.fog.fill(2); world.fogVersion++;
    camera.x = cx + 0.4; camera.y = cy + 0.4; camera.dist = 13.8; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.04; renderer.animTime = 4.0;
    renderer.updateCamera();
    renderer.syncEntities();
    // 推进 0.24s：让炮塔飞到最高点、弹片四散腾空、建筑二次连环内爆恰好引爆！
    for (let s = 0; s < 6; s++) {
      renderer.animDt = 0.04;
      renderer.syncFx();
      renderer.particles.update(0.04);
    }
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #12 装备成长可视进化（Lv3 王牌光环/晋升金柱/强化光束）+ 分材质受击（跳弹/建筑粉尘/复合甲）+ 战役 EVA 戏剧演出
  { name: 'prog-elite-impacts', url: '?ff&map=plains&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer, drama } = window.__dbg;
    world.tick();
    for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.killEntity(e);
    const cx = 48, cy = 48;
    // 升级我方全军科技（精准弹药 + 聚焦透镜 + 复合装甲），直观验收成长进化效果
    world.upgrades.player.owned.add('ap');
    world.upgrades.player.owned.add('lens');
    world.upgrades.enemy.owned.add('composite');

    // 左翼：3 台 Lv3 精英王牌（旋转 8 翼金环 + 单台优雅渐隐晋升光幕 + 三螺旋进化光束 + 赤金穿甲箭弹）
    const acePrism = world.addUnit('player', 'prism', cx - 4.4, cy - 2.0); acePrism.dir = 0.08; world.addXp(acePrism, 700); acePrism.flash = 0;
    const aceTank = world.addUnit('player', 'cheetah', cx - 4.6, cy + 0.6); aceTank.dir = 0.04; world.addXp(aceTank, 700);
    const aceTitan = world.addUnit('player', 'titan', cx - 4.2, cy + 3.0); aceTitan.dir = -0.15; aceTitan.shield = 250; world.addXp(aceTitan, 700); aceTitan.flash = 0;
    const rifle = world.addUnit('player', 'rifle', cx - 1.4, cy + 2.4); rifle.dir = 0.0;

    // 右翼：敌方重坦（复合甲偏导+跳弹擦射）与敌方混凝土兵营（灰白混凝土粉尘+崩飞石块）
    const eTyrant = world.addUnit('enemy', 'tyrant', cx + 2.6, cy + 0.6); eTyrant.dir = Math.PI; eTyrant.hp = eTyrant.maxHp * 0.34;
    const eApoc = world.addUnit('enemy', 'apoc', cx + 2.4, cy - 2.0); eApoc.dir = Math.PI;
    const eBld = world.addBuilding('enemy', 'barracks', cx + 3, cy + 3);

    // 清掉开局批量晋升堆叠光柱，只保留 aceTank 一道精致渐隐晋升金幕 + 全部四类分材质受击与进化火力
    world.fx.length = 0;
    world.fx.push(
      { type: 'promote', x: aceTank.x, y: aceTank.y, level: 2, side: 'player', ttl: 24, max: 30 },
      { type: 'beam', weapon: 'prismW', vet: 2, techBoost: 'lens', side: 'player', x1: acePrism.x + 0.5, y1: acePrism.y, x2: eApoc.x - 0.3, y2: eApoc.y, alt1: 0.6, alt2: 0.55, color: '#d8ff88', ttl: 12, max: 12 },
      { type: 'tracer', weapon: 'mg', side: 'player', x1: rifle.x + 0.3, y1: rifle.y, x2: eTyrant.x - 0.5, y2: eTyrant.y + 0.15, alt1: 0.35, alt2: 0.44, color: '#ffe9a8', ttl: 8, max: 8 },
      { type: 'hitMat', x: eTyrant.x - 0.55, y: eTyrant.y + 0.15, alt: 0.52, armor: 'heavy', mult: 0.4, dtype: 'bullet', dir: -0.35, vet: 0, comp: true, ttl: 8, max: 8 },
      { type: 'hitMat', x: eApoc.x - 0.4, y: eApoc.y, alt: 0.65, armor: 'heavy', mult: 1.35, dtype: 'energy', dir: 0.08, vet: 2, comp: false, ttl: 8, max: 8 },
      { type: 'hitMat', x: eBld.x - 0.6, y: eBld.y - 0.3, alt: 0.72, armor: 'building', mult: 1.0, dtype: 'shell', dir: 0.2, vet: 1, comp: false, ttl: 8, max: 8 },
    );
    world.projectiles.push(
      { x: aceTank.x + 2.2, y: aceTank.y, tx: eTyrant.x, ty: eTyrant.y, weapon: 'cannon', vet: 2, techBoost: 'ap', side: 'player', alt0: 0.46, totalDist: 7.4 },
    );
    drama?.consumeEvents(world.events, world);
    world.events.length = 0;

    world.fog.fill(2); world.fogVersion++;
    camera.x = cx - 0.2; camera.y = cy + 0.5; camera.dist = 13.8; camera.yaw = 0.24;
    renderer?.snapCamera?.();
    renderer.animDt = 0.04; renderer.animTime = 3.2;
    renderer.updateCamera();
    renderer.syncEntities();
    for (let s = 0; s < 4; s++) {
      world.projectiles[0].x += 0.38;
      renderer.syncProjectiles();
    }
    renderer.syncFx();
    renderer.particles.update(0.10);
    renderer.debris?.update(0.10, renderer.particles);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  { name: 'prog-campaign-drama', url: '?ff&mission=bridge_hold&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer, drama, match } = window.__dbg;
    world.tick();
    // 触发第 I 幕《晨雾桥头》高潮剧情节拍：援军轨道空降 + 雷暴闪电 + EVA 全息战情播报 + 金色警报横幅 + 阶段 2 目标条！
    world.stats.player.kills = 4;
    match.campaign?.tick();
    drama?.consumeEvents(world.events, world);
    world.events.length = 0;
    const bridgeX = world.bridges?.[0]?.x ?? 20.5;
    world.fog.fill(2); world.fogVersion++;
    camera.x = bridgeX + 0.6; camera.y = 55.2; camera.dist = 16.5; camera.yaw = 0.32;
    renderer?.snapCamera?.();
    renderer.animDt = 0.06; renderer.animTime = 3.6;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.scenic?.triggerLightning(bridgeX + 4.2, 51.0);
    renderer.scenic?.update(0.03, 3.6);
    renderer.particles.update(0.12);
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #14 大厅布局重构 + 三幕战役简报卡 + 机库 3D 检视与参数卡片 + 商业战后结算评级页
  { name: 'lobby-campaign-dossier', url: '?seed=2333', prepare: `(() => {
    document.querySelector('.mode-btn[data-mode="campaign"]').click();
    document.querySelector('.mission-btn[data-mission="obsidian_core"]').click();
  })()`, wait: 8 },
  { name: 'lobby-prism-hangar', url: '?seed=2333', prepare: `(() => {
    document.querySelector('.sc-btn[data-showcase="prism"]').click();
  })()`, wait: 8 },
  { name: 'debrief-victory-rank', url: '?ff&mission=bridge_hold&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, ui, renderer } = window.__dbg;
    world.tickCount = 30 * 312;
    world.stats.player = { kills: 31, lost: 5, killsValue: 21400, mined: 26800, built: 14, superFired: 1, spent: 22900 };
    world.stats.enemy = { kills: 5, lost: 31, killsValue: 3400, mined: 18200, built: 11, superFired: 0, spent: 17400 };
    world.rewards.streak.best = 5;
    world.winner = 'player';
    world.winReason = '成功守住河谷双桥并摧毁红军北岸指挥部';
    ui.overlayShown = false;
    ui.update();
    renderer.render();
    game.paused = true;
  })()`, wait: 3 },
  // PR #15 玩法刺激正反馈 + 连杀悬赏 + 战术狂热满格 + 战中战术三选一 + 支线悬赏达成 + 角色全息通讯
  { name: 'gameplay-thrill-choice', url: '?ff&mission=bridge_hold&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer, drama, match } = window.__dbg;
    world.tick();
    world.addBuilding('player', 'outpost', 40, 72);
    world.stats.player.kills = 5;
    world.rewards.surge = 100;
    match.campaign?.tick();
    world.events.push({ type: 'combo', count: 5, label: '钢铁洪流', bounty: 600, tier: 4 });
    drama?.consumeEvents(world.events, world);
    world.events.length = 0;
    const bridgeX = world.bridges?.[0]?.x ?? 20.5;
    world.fog.fill(2); world.fogVersion++;
    camera.x = bridgeX + 0.5; camera.y = 55.6; camera.dist = 16.2; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.05; renderer.animTime = 3.8;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.scenic?.triggerLightning(bridgeX + 4.4, 50.5);
    renderer.scenic?.update(0.03, 3.8);
    renderer.particles.update(0.12);
    renderer.render();
    game.paused = false; ui.update();
    game.paused = true;
  })()`, wait: 2 },
  // PR #16 商业化收口：荣誉勋章墙弹窗 + 大厅续局入口 + 新手 90 秒互动引导
  { name: 'lobby-career-medals', url: '?seed=2333', prepare: `(() => {
    localStorage.setItem('fw-career-v1', JSON.stringify({
      wins: 6, matches: 8, bestCombo: 6,
      missionRanks: { bridge_hold: 'S', obsidian_core: 'A' },
      medals: ['first_win', 'ace_rank', 'combo_king', 'act1_clear', 'act2_clear', 's_legend'],
    }));
    document.getElementById('careerBadge')?.click();
  })()`, wait: 6 },
  { name: 'gameplay-onboarding', url: '?ff&onboard&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { game, ui, renderer, onboarding } = window.__dbg;
    onboarding?.start();
    onboarding?.advance(); // 停在第 2 步：高亮右侧建造栏 + 左下 90s 特训引导卡
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 3 },
  // PR #17 商业级双语配音与质感拟音：英文模式大厅（三幕战役 + 机库遥测）+ 局内语音/语言/存档设置抽屉
  { name: 'lobby-en-i18n', url: '?seed=2333&lang=en', prepare: `(() => {
    document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
    document.querySelector('.sc-btn[data-showcase="titan"]')?.click();
  })()`, wait: 4 },
  { name: 'gameplay-settings-vo', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { game, ui, renderer } = window.__dbg;
    document.getElementById('gearBtn')?.click();
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #18 商业品质收口：全英文局内 HUD + 1-9 编队栏 + 实时己方/敌塔 3D 射程圈 + 自定义快捷键弹窗
  { name: 'gameplay-en-hud-groups', url: '?ff&lang=en&mission=bridge_hold&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, input, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const pYard = world.buildingsOf('player')[0];
    const bx = (pYard?.x ?? 18) + 8, by = (pYard?.y ?? 78) - 8;
    const mlrs = world.addUnit('player', 'mlrs', bx, by);
    mlrs.sieged = true;
    const enemyTurret = world.addBuilding('enemy', 'laser', Math.floor(bx + 7), Math.floor(by - 5));
    game.selection = new Set([mlrs.id]);
    game.hoverId = enemyTurret?.id ?? null;
    input.groups['3'] = [mlrs.id];
    camera.x = bx + 2.5; camera.y = by - 1.5; camera.dist = 20; camera.yaw = 0.36;
    renderer?.snapCamera?.();
    renderer.render();
    game.paused = true;
    ui.lastGroupKey = '';
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-keybinds-modal', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { game, ui, renderer } = window.__dbg;
    game.onOpenKeybinds?.();
    renderer.render();
    game.paused = true; ui.update();
  })()`, wait: 2 },
  // PR #19 无尽生存肉鸽波次 + 确定性录像回放与分享码系统专项视觉验收
  { name: 'gameplay-survival-draft', url: '?ff&mode=survival&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, match, camera, ui, renderer } = window.__dbg;
    const dir = match.survival;
    world.issueCommand('player', { type: 'nextWave' });
    for (const e of world.unitsOf('enemy')) world.killEntity(e, world.unitsOf('player')[0]);
    match.tick();
    const p1 = world.rewards.pendingChoice?.options?.[0]?.id;
    if (p1) world.issueCommand('player', { type: 'pickChoice', id: p1 });
    world.issueCommand('player', { type: 'nextWave' });
    for (const e of world.unitsOf('enemy')) world.killEntity(e, world.unitsOf('player')[0]);
    match.tick();
    const p2 = world.rewards.pendingChoice?.options?.[0]?.id;
    if (p2) world.issueCommand('player', { type: 'pickChoice', id: p2 });
    world.issueCommand('player', { type: 'nextWave' }); // 第 3 波 Boss 压境
    // 同时弹出肉鸽 3 选 1 卡片用于版式叠加检验（展示 #survivalHUD + 叠层强化 + 三选一卡片与指挥坞零遮挡）
    dir.offerWavePerks(3);
    world.fog.fill(2); world.fogVersion++;
    const pYard = world.buildingsOf('player')[0];
    camera.x = (pYard?.x ?? 18) + 6; camera.y = (pYard?.y ?? 78) - 4; camera.dist = 22; camera.yaw = 0.42;
    renderer?.setTimeOfDay?.('dusk');
    renderer?.setWeather?.('rain');
    renderer?.snapCamera?.();
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-replay-bar', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { world, game } = window.__dbg;
    const seats = world.seats.map(({ slot, role, difficulty, faction, team, color, spawn }) => ({
      slot, role, difficulty, faction, team, color, spawn,
    }));
    const armedIds = world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
    const rp = {
      v: 1, id: 'rp_visual_qa', recordedAt: Date.now(), endTick: 240,
      config: { seed: 2333, map: 'standard', modeKey: 'classic', fund: 5000, graceMul: 1, limit: 0, mission: null, seats },
      commands: [
        [10, 'player', { type: 'produce', item: 'power' }],
        [15, 'player', { type: 'attackmove', ids: armedIds, x: 46, y: 46 }],
      ],
      meta: { label: '经典遭遇战', modeKey: 'classic', map: 'standard', clock: '00:08', winner: null, kills: 12, lost: 2, wave: 0, cmdCount: 2 },
    };
    game.startReplay(rp);
    const dbg = window.__dbg;
    dbg.replayPlayer.seekToTick(150);
    const lead = dbg.world.unitsOf('player').find(u => u.weapon) || dbg.world.buildingsOf('player')[0];
    if (lead) { dbg.camera.x = lead.x + 2; dbg.camera.y = lead.y - 2; dbg.camera.dist = 22; }
    document.getElementById('rpSpeedBtn')?.click(); // 切到 2× 展示多倍速状态
    const scrub = document.getElementById('rpScrub');
    if (scrub) scrub.value = '625';
    const clock = document.getElementById('rpClock');
    if (clock) clock.textContent = '00:05 / 00:08';
    dbg.renderer?.snapCamera?.();
    dbg.renderer?.render?.();
    dbg.game.paused = true;
    dbg.ui.update();
  })()`, wait: 2 },
  { name: 'lobby-replay-archive', url: '?seed=2333', prepare: `(() => {
    document.querySelector('.mode-btn[data-mode="survival"]')?.click();
    localStorage.setItem('fw-replays-v1', JSON.stringify([
      {
        v: 1, id: 'rp_demo_surv', recordedAt: Date.now(), endTick: 5400,
        config: { seed: 2333, map: 'standard', modeKey: 'survival', fund: 6000, graceMul: 1, limit: 0, mission: null, seats: [] },
        commands: [],
        meta: { label: '无尽生存', modeKey: 'survival', map: 'standard', clock: '03:00', winner: 'enemy', kills: 64, lost: 9, wave: 6, cmdCount: 48 },
      },
      {
        v: 1, id: 'rp_demo_skirmish', recordedAt: Date.now() - 300000, endTick: 7200,
        config: { seed: 4040, map: 'river', modeKey: 'classic', fund: 5000, graceMul: 1, limit: 0, mission: null, seats: [] },
        commands: [],
        meta: { label: '经典遭遇战', modeKey: 'classic', map: 'river', clock: '04:00', winner: 'player', kills: 38, lost: 11, wave: 0, cmdCount: 82 },
      },
    ]));
    document.getElementById('replayBtn')?.click();
  })()`, wait: 4 },
  // PR #20 局域网联机与人机对战专项视觉验收（2v2 双人打电脑建房界面 + 局内顶栏锁步遥测与战况）
  { name: 'lobby-lan-room', url: '?seed=2333', prepare: `(() => {
    window.__dbg?.lanLobby?.openWithPreviewRoom({
      code: 'A7K2',
      hostId: 'c1',
      status: 'lobby',
      config: { map: 'river', modeKey: 'classic', fund: 5000, graceMul: 1, limit: 'auto' },
      seats: [
        { index: 0, kind: 'human', clientId: 'c1', name: 'Alpha', ready: true, difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0 },
        { index: 1, kind: 'human', clientId: 'c2', name: 'Bravo', ready: true, difficulty: 'normal', faction: 'enemy', team: 1, color: 'green', spawn: 0 },
        { index: 2, kind: 'ai', clientId: null, name: '', ready: true, difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0 },
        { index: 3, kind: 'ai', clientId: null, name: '', ready: true, difficulty: 'hard', faction: 'player', team: 2, color: 'gold', spawn: 0 },
      ],
      chat: [
        { from: 'SYSTEM', text: '房间 A7K2 已创建 · 可自由混合添加局域网真人与 AI 机器人' },
        { from: 'Alpha', text: '我走蓝军光棱控桥，Bravo 出红军天启顶前排！' },
        { from: 'Bravo', text: '收到，准备就绪，随时开战！' },
      ],
    });
  })()`, wait: 4 },
  { name: 'gameplay-lan-hud', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, ui, renderer } = window.__dbg;
    const badge = document.getElementById('lanHudBadge');
    if (badge) { badge.hidden = false; badge.textContent = '🌐 局域网 · 8ms · 同步'; }
    const diff = document.getElementById('diffBadge');
    if (diff) diff.textContent = '局域网 [A7K2] · 经典歼灭';
    world.messages.push({ side: 'player', text: '🌐 局域网联机 [A7K2] 已开战！4 席（2 真人 + 2 AI 机器人）确定性帧同步就绪', ttl: 240 });
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #21 物理打击手感与电影级首屏专项视觉验收（建筑展开激光框 + 侧背暴击 + 重坦碾压 + 旗舰残片解体 / 电影首屏动态曳光）
  { name: 'gameplay-tactile-combat', url: '?ff&map=standard&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const y = world.buildingsOf('player')[0];
    const cx = (y?.x ?? 18) + 8, cy = (y?.y ?? 78) - 6;
    // 1) 刚放置的激光防御塔处于 50% 机械展开态 + 全息激光扫描框
    const tower = world.addBuilding('player', 'laser', Math.floor(cx - 4), Math.floor(cy + 1));
    tower.buildAnim = 12; tower.maxBuildAnim = 24;
    world.fx.push({ type: 'buildUnfold', x: tower.x, y: tower.y, w: tower.w, h: tower.h, side: 'player', ttl: 12, max: 24 });
    // 2) 蓝方猎豹绕后侧背暴击红方暴君（橙金穿甲火花扇 + ⚡ 侧背暴击! 飘字）
    const flanker = world.addUnit('player', 'cheetah', cx - 1.4, cy - 2.6); flanker.dir = 0.25; flanker.recoil = 4;
    const victim = world.addUnit('enemy', 'tyrant', cx + 1.8, cy - 1.8); victim.dir = 0.1; victim.hp = victim.maxHp * 0.45;
    world.fx.push({ type: 'flankCrit', x: victim.x, y: victim.y, dir: Math.PI + 0.25, ttl: 12, max: 14 });
    world.fx.push({ type: 'text', text: '⚡ 侧背暴击!', color: '#ffae38', x: victim.x, y: victim.y - 0.6, ttl: 42, max: 48 });
    // 3) 泰坦重装碾压敌步兵（碾压尘环 + 碾压! 飘字）
    const titan = world.addUnit('player', 'titan', cx - 0.6, cy + 2.1); titan.dir = 0.1; titan.shield = 250;
    world.fx.push({ type: 'crush', x: titan.x + 0.5, y: titan.y + 0.1, side: 'player', ttl: 12, max: 16 });
    world.fx.push({ type: 'text', text: '碾压!', color: '#ffbe4d', x: titan.x + 0.5, y: titan.y - 0.5, ttl: 40, max: 48 });
    // 4) 敌方天启旗舰解体：3D 翻滚金属残片 + 灼烧火焰
    world.fx.push({ type: 'shatter', x: cx + 3.8, y: cy + 1.2, r: 1.4, side: 'enemy', ttl: 30, max: 42 });
    world.fx.push({ type: 'boom', x: cx + 3.8, y: cy + 1.2, r: 1.6, ttl: 14, max: 16 });
    game.selection = new Set([flanker.id, titan.id]);
    camera.x = cx + 0.4; camera.y = cy; camera.dist = 14.5; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    renderer.animDt = 0.08;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.14);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'lobby-cinema-backdrop', url: '?seed=2333', prepare: `(() => {
    document.querySelector('.mode-btn[data-mode="apex"]')?.click();
    document.querySelector('.sc-btn[data-showcase="titan"]')?.click();
  })()`, wait: 5 },
  // PR #22 18 卡肉鸽流派构筑 + 9 节点指挥官天赋工坊 + 每日同种子战区挑战专项视觉验收
  { name: 'lobby-talent-workshop', url: '?seed=2333', prepare: `(() => {
    localStorage.setItem('fw-career-v1', JSON.stringify({
      wins: 9, matches: 12, bestCombo: 6, bestSurvivalWave: 7,
      survivalBoard: [{ wave: 7, kills: 86, score: 11240, faction: 'player', at: Date.now() }],
      missionRanks: { bridge_hold: 'S', obsidian_core: 'A' },
      medals: ['first_win', 'ace_rank', 'combo_king', 'act1_clear', 'survival_5'],
      merit: 420,
      talents: { off_fire: 2, off_flank: 1, def_fund: 3, def_armor: 1, tac_cd: 2, tac_perk: 1 },
      dailyRecords: {},
    }));
    document.getElementById('careerBadge')?.click();
  })()`, wait: 4 },
  { name: 'gameplay-roguelike-synergy', url: '?ff&mode=survival&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, match, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const y = world.buildingsOf('player')[0];
    const cx = (y?.x ?? 18) + 9, cy = (y?.y ?? 78) - 6;
    // 激活双质变流派核心：焦土铝热燃烧弹 + 全军光棱折射链
    world.survivalMods.napalm = true;
    world.survivalMods.prismChain = 2;
    world.survivalState.perks = ['perk_napalm', 'perk_prism_chain', 'perk_bounty_hunter'];
    // 战场上铺开 2 处灼热橙金铝热火海 + 敌军重坦群 + 连锁光棱多跳激光束
    world.fallouts.push({ side: 'player', x: cx + 2.2, y: cy - 1.2, r: 2.3, ttl: 115, max: 135, fire: true, dps: 28 });
    world.fallouts.push({ side: 'player', x: cx - 1.4, y: cy + 2.0, r: 2.1, ttl: 105, max: 135, fire: true, dps: 28 });
    const prism = world.addUnit('player', 'prism', cx - 3.6, cy - 0.6); prism.dir = 0.1;
    const titan = world.addUnit('player', 'titan', cx - 2.8, cy + 1.8); titan.dir = -0.15; titan.shield = 250;
    const e1 = world.addUnit('enemy', 'apoc', cx + 2.2, cy - 1.2); e1.hp = e1.maxHp * 0.52; e1.dir = Math.PI;
    const e2 = world.addUnit('enemy', 'tyrant', cx + 4.3, cy + 0.4); e2.hp = e2.maxHp * 0.65; e2.dir = Math.PI;
    const e3 = world.addUnit('enemy', 'tyrant', cx + 3.4, cy - 3.1); e3.hp = e3.maxHp * 0.58; e3.dir = Math.PI;
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: prism.x, y1: prism.y, x2: e1.x, y2: e1.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: e1.x, y1: e1.y, x2: e2.x, y2: e2.y, color: '#9cf6ff', ttl: 9, max: 9 });
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: e2.x, y1: e2.y, x2: e3.x, y2: e3.y, color: '#d2fbff', ttl: 8, max: 8 });
    world.fx.push({ type: 'boom', x: e1.x, y: e1.y, r: 1.5, ttl: 12, max: 14 });
    world.fx.push({ type: 'text', text: '+$400', color: '#ffe066', x: e1.x, y: e1.y - 0.9, ttl: 40, max: 42 });
    // 弹出含金色质变流派核心词条的肉鸽三选一浮层
    match.survival.offerWavePerks(3);
    game.selection = new Set([prism.id, titan.id]);
    camera.x = cx + 0.6; camera.y = cy - 0.2; camera.dist = 17.5; camera.yaw = 0.42;
    renderer?.setTimeOfDay?.('dusk');
    renderer?.snapCamera?.();
    renderer.animDt = 0.14;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.18);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #23 可破坏跨河大桥（断桥坠河 + 桥头维修小屋）与战略高地/油井/科技卫星站专项视觉验收
  { name: 'gameplay-bridge-collapse', url: '?ff&map=river&tod=dawn&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer, drama } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const br = world.bridges[0];
    // 桥面上放 2 台敌重坦后引爆炸毁大桥 → 断桥残垣 + 落水水花 + 桥头维修小屋 + 工程兵驰援
    world.addUnit('enemy', 'tyrant', br.x - 0.6, 47.4);
    world.addUnit('enemy', 'apoc', br.x + 0.8, 49.0);
    const bomber = world.addUnit('player', 'prism', br.x - 2.6, 54.4); bomber.dir = -1.2;
    const bomber2 = world.addUnit('player', 'cheetah', br.x - 0.8, 55.0); bomber2.dir = -1.5;
    const southHut = world.entities.get(br.hutIds?.[1]);
    const eng = world.addUnit('player', 'engineer', (southHut?.x ?? br.x + 3) + 1.2, (southHut?.y ?? 52.5) + 1.4);
    eng.dir = -2.4;
    // 手动触发断桥爆破态
    br.hp = 0; br.broken = true;
    const x0 = Math.floor(br.x - br.width / 2), x1 = x0 + Math.round(br.width) - 1;
    for (let ty = 44; ty <= 51; ty++) for (let tx = x0; tx <= x1; tx++) world.tiles[world.idx(tx, ty)] = 3;
    world.terrainVersion++;
    for (const u of [...world.entities.values()]) {
      if (u.kind === 'unit' && u.side === 'enemy' && Math.abs(u.x - br.x) <= 3 && u.y >= 44 && u.y <= 52) {
        world.fx.push({ type: 'waterSplash', x: u.x, y: u.y, r: 1.7, ttl: 24, max: 24 });
        world.fx.push({ type: 'text', text: '🌊 落水!', color: '#7eeeff', x: u.x, y: u.y - 0.6, ttl: 55, max: 55 });
        world.killEntity(u, bomber);
      }
    }
    world.fx.push({ type: 'boom', x: br.x, y: 48, r: 2.2, ttl: 16, max: 20 });
    world.fx.push({ type: 'shatter', x: br.x, y: 48, r: 1.6, side: 'neutral', ttl: 30, max: 38 });
    drama?.showBanner?.('💥 大桥炸毁！2 支过桥部队坠河', '派工程兵点击桥头「桥梁维修小屋」可立即重建通车', 'danger');
    game.selection = new Set([eng.id]);
    camera.x = br.x + 0.8; camera.y = 49.0; camera.dist = 16.5; camera.yaw = 0.36;
    renderer?.snapCamera?.();
    renderer.animDt = 0.12;
    renderer.updateCamera();
    renderer.syncBridges();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.16);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-highground-tech', url: '?ff&map=standard&tod=day&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    // 高地台地 (30, 35) 部署光棱坦克 + 电磁轨道炮塔（展现高地 +0.88m 地形差、绿色 +15% 射程扩张环与 [⛰高地] 标识）
    const prism = world.addUnit('player', 'prism', 30.5, 35.5); prism.dir = 0.35;
    world.addBuilding('player', 'railgun', 29, 34);
    // 山脚平地展示己方已占领的战略油井（游梁抽油机 + 🛢 +$75）与科技卫星站（大型深空旋转抛物面天线碟）
    const derrick = world.addBuilding('player', 'derrick', 35, 37);
    const uplink = world.addBuilding('player', 'uplink', 35, 32);
    if (derrick) world.fx.push({ type: 'text', text: '🛢 +$75', color: '#ffd866', x: derrick.x, y: derrick.y - 1.1, ttl: 70, max: 80 });
    if (uplink) world.fx.push({ type: 'text', text: '🛰 卫星站上线!', color: '#6df2ff', x: uplink.x, y: uplink.y - 1.1, ttl: 70, max: 95 });
    const foe = world.addUnit('enemy', 'tyrant', 36.8, 40.4); foe.dir = -2.2;
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: prism.x, y1: prism.y, x2: foe.x, y2: foe.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    game.selection = new Set([prism.id]);
    camera.x = 32.8; camera.y = 35.8; camera.dist = 16.0; camera.yaw = 0.42;
    renderer?.snapCamera?.();
    renderer.animDt = 0.14;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.12);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #24 职业 RTS 右键拖拽战术阵型全息预览 + 两大阵营史诗特种英雄（光棱指挥官 vs 磁暴突击英雄）专项视觉验收
  { name: 'gameplay-formation-preview', url: '?ff&map=plains&tod=day&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, input, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const cx = 48, cy = 54;
    const ids = [];
    const spawn = (type, dx, dy) => {
      const u = world.addUnit('player', type, cx + dx, cy + dy);
      u.dir = -Math.PI / 2;
      ids.push(u.id);
      return u;
    };
    // 混合多兵种编队（重坦前排 + 英雄/光棱/步兵中排 + 火箭炮后排 + 炮艇空军护航）
    spawn('titan', -1.8, 4.2);
    spawn('cheetah', 0.2, 4.5);
    spawn('cheetah', 2.2, 4.3);
    spawn('vanguard', -0.4, 5.4);
    spawn('prism', -2.4, 5.6);
    spawn('prism', 1.8, 5.5);
    spawn('rifle', -1.0, 6.2);
    spawn('rifle', 0.9, 6.1);
    spawn('mlrs', -1.6, 7.1);
    spawn('mlrs', 1.4, 7.2);
    spawn('gunship', 0.0, 6.8);
    // 远端布置一支敌军装甲纵队，体现战术展开的真实战场语义
    for (const [dx, dy] of [[-2.5, -7.5], [0, -8.2], [2.5, -7.4]]) {
      const e = world.addUnit('enemy', 'tyrant', cx + dx, cy + dy);
      e.dir = Math.PI / 2;
    }
    game.selection = new Set(ids);
    camera.x = cx; camera.y = cy + 0.8; camera.dist = 19.5; camera.yaw = 0.22;
    renderer?.snapCamera?.();
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.render();
    // 真实模拟按住 Alt + 右键横向拉出凹形包抄战线（触发全息分色槽位 + 前线光带 + 朝向箭头）
    const rect = input.cv.getBoundingClientRect();
    input.onDown({ button: 2, clientX: rect.left + rect.width * 0.24, clientY: rect.top + rect.height * 0.44, shiftKey: false, ctrlKey: false, altKey: true });
    input.onMove({ clientX: rect.left + rect.width * 0.68, clientY: rect.top + rect.height * 0.42, ctrlKey: false, altKey: true });
    renderer.animDt = 0.06;
    renderer.syncHelpers();
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-faction-heroes', url: '?ff&map=plains&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const cx = 48, cy = 48;
    // 蓝军史诗英雄「光棱指挥官」+ 周围受益于 +15% 攻速光环的友军
    const vg = world.addUnit('player', 'vanguard', cx - 2.3, cy + 0.3); vg.dir = -0.05;
    const b1 = world.addUnit('player', 'cheetah', cx - 4.6, cy - 1.5); b1.dir = 0.2; b1.overclock = 120;
    const b2 = world.addUnit('player', 'prism', cx - 4.8, cy + 2.0); b2.dir = -0.25; b2.overclock = 120;
    // 红军史诗英雄「磁暴突击英雄」+ 周围受益于 -15% 减伤光环的友军
    const vk = world.addUnit('enemy', 'volkov', cx + 2.3, cy - 0.2); vk.dir = Math.PI - 0.05; vk.ironCurtain = 90;
    const r1 = world.addUnit('enemy', 'tyrant', cx + 4.7, cy - 1.6); r1.dir = Math.PI + 0.2; r1.hp = r1.maxHp * 0.62; r1.stun = 36;
    const r2 = world.addUnit('enemy', 'tyrant', cx + 4.6, cy + 1.8); r2.dir = Math.PI - 0.2; r2.hp = r2.maxHp * 0.58; r2.stun = 36;
    // 两大英雄同时爆发终极技对轰：光棱超载新星 + 聚焦双联光棱束 vs 高压磁暴风暴 + 锯齿电弧落雷
    world.fx.push({ type: 'prismNova', side: 'player', x: vg.x, y: vg.y, r: 4.8, ttl: 24, max: 26, shake: 0.25 });
    world.fx.push({ type: 'beam', weapon: 'vanguardW', side: 'player', x1: vg.x, y1: vg.y, x2: vk.x, y2: vk.y, alt1: 0.78, alt2: 0.78, color: '#7ef9ff', ttl: 14, max: 14, twin: true });
    world.fx.push({ type: 'beam', weapon: 'vanguardW', side: 'player', x1: vg.x, y1: vg.y, x2: r1.x, y2: r1.y, alt1: 0.78, alt2: 0.5, color: '#8afaff', ttl: 13, max: 14, twin: true });
    world.fx.push({ type: 'text', text: '✦ 光棱超载新星 ×3', color: '#7ef9ff', x: vg.x, y: vg.y - 1.1, ttl: 60, max: 68 });
    world.fx.push({ type: 'teslaStorm', side: 'enemy', x: vk.x, y: vk.y, r: 5.2, ttl: 26, max: 28, shake: 0.28 });
    world.fx.push({ type: 'beam', weapon: 'volkovW', side: 'enemy', x1: vk.x, y1: vk.y, x2: b1.x, y2: b1.y, alt1: 0.85, alt2: 0.5, color: '#ff9044', ttl: 15, max: 16, jag: true });
    world.fx.push({ type: 'beam', weapon: 'volkovW', side: 'enemy', x1: vk.x, y1: vk.y, x2: b2.x, y2: b2.y, alt1: 0.85, alt2: 0.5, color: '#ff9044', ttl: 15, max: 16, jag: true });
    world.fx.push({ type: 'text', text: '⚡ 高压磁暴风暴 ×3', color: '#ff9a4a', x: vk.x, y: vk.y - 1.1, ttl: 60, max: 68 });
    // 同时切到步兵页签并选中光棱指挥官，一次性检验 3D 英雄卡图标、唯一英雄锁、被动光环信息与底部 [W] 终极技按钮
    ui.setTab('infantry');
    game.selection = new Set([vg.id]);
    camera.x = cx; camera.y = cy + 0.1; camera.dist = 13.6; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.12;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.14);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #25 城市巷战驻防清楼（混凝土堡垒 6 槽驻军 + 烈焰喷火兵喷火清楼）与两栖气垫登陆艇跨河抢滩专项视觉验收
  { name: 'gameplay-urban-garrison', url: '?ff&map=standard&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const bunkers = [...world.entities.values()].filter(b => b.type === 'bunker_civ' && !b.dead);
    const b = bunkers[0];
    // 敌方 4 名步兵进驻城市战术堡垒（亮红射击孔 + 头顶 4/6 红色驻军格点）
    b.side = 'enemy';
    b.hp = Math.round(b.maxHp * 0.72);
    b.garrison = [
      { id: 9901, type: 'rifle', side: 'enemy', hp: 120, maxHp: 120, level: 0, xp: 0, weapon: 'mg', dmgMul: 1, cooldown: 0 },
      { id: 9902, type: 'rifle', side: 'enemy', hp: 120, maxHp: 120, level: 0, xp: 0, weapon: 'mg', dmgMul: 1, cooldown: 0 },
      { id: 9903, type: 'rocket', side: 'enemy', hp: 100, maxHp: 100, level: 0, xp: 0, weapon: 'rpg', dmgMul: 1, cooldown: 0 },
      { id: 9904, type: 'rocket', side: 'enemy', hp: 100, maxHp: 100, level: 0, xp: 0, weapon: 'rpg', dmgMul: 1, cooldown: 0 },
    ];
    // 蓝军 2 名烈焰喷火兵抵近喷射高压烈焰清楼 + 侧翼幽灵狙击手远射狙杀 + 猎豹坦克压阵
    const f1 = world.addUnit('player', 'flamer', b.x - 2.6, b.y + 1.0); f1.dir = Math.atan2(b.y - f1.y, b.x - f1.x);
    const f2 = world.addUnit('player', 'flamer', b.x - 1.8, b.y + 2.4); f2.dir = Math.atan2(b.y - f2.y, b.x - f2.x);
    const snp = world.addUnit('player', 'sniper', b.x - 4.4, b.y - 1.8); snp.dir = Math.atan2(b.y - snp.y, b.x - snp.x);
    const esc = world.addUnit('player', 'cheetah', b.x - 4.5, b.y + 2.6); esc.dir = -0.35;
    // 烈焰喷射柱 + 堡垒燃烧残焰 + 敌方射击孔反击弹道 + 醒目清楼飘字
    world.fx.push({ type: 'flameJet', weapon: 'flameW', side: 'player', x1: f1.x, y1: f1.y, x2: b.x - 0.3, y2: b.y + 0.1, ttl: 12, max: 12 });
    world.fx.push({ type: 'flameJet', weapon: 'flameW', side: 'player', x1: f2.x, y1: f2.y, x2: b.x + 0.1, y2: b.y + 0.4, ttl: 12, max: 12 });
    world.fx.push({ type: 'carpetFlame', x: b.x, y: b.y, r: 1.5, ttl: 24, max: 26 });
    world.fx.push({ type: 'tracer', weapon: 'sniperW', side: 'player', x1: snp.x, y1: snp.y, x2: b.x, y2: b.y, color: '#fff3a8', ttl: 4, max: 4 });
    world.fx.push({ type: 'text', text: '🔥 烈焰清楼 ×2!', color: '#ff7a2e', x: b.x, y: b.y - 2.25, ttl: 55, max: 58 });
    // 切至步兵页签并选中烈焰喷火兵，一屏检验 3D 卡片、堡垒模型、喷火兵外骨骼与清楼特效
    ui.setTab('infantry');
    game.selection = new Set([f1.id]);
    camera.x = b.x - 1.0; camera.y = b.y + 0.7; camera.dist = 13.8; camera.yaw = 0.36;
    renderer?.snapCamera?.();
    renderer.animDt = 0.10;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.10);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-amphibious-raid', url: '?ff&map=river&tod=dawn&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    // 中段开阔水域 (x=47, y=44..51)：两艘蓝军气垫突击登陆艇横渡河道奇袭北岸油井！
    const hWater = world.addUnit('player', 'hovercraft', 46.2, 47.6);
    hWater.dir = -Math.PI / 2 + 0.18;
    hWater.path = [{ x: 47.0, y: 42.5 }]; hWater.pathi = 0;
    hWater.cargo = [
      { id: 9801, type: 'cheetah', side: 'player', hp: 320, maxHp: 320, weight: 2 },
      { id: 9802, type: 'cheetah', side: 'player', hp: 320, maxHp: 320, weight: 2 },
      { id: 9803, type: 'flamer', side: 'player', hp: 165, maxHp: 165, weight: 1 },
      { id: 9804, type: 'rifle', side: 'player', hp: 120, maxHp: 120, weight: 1 },
    ];
    const hBeach = world.addUnit('player', 'hovercraft', 50.2, 43.4);
    hBeach.dir = -Math.PI / 2 - 0.12;
    hBeach.cargo = [
      { id: 9805, type: 'rifle', side: 'player', hp: 120, maxHp: 120, weight: 1 },
      { id: 9806, type: 'rocket', side: 'player', hp: 100, maxHp: 100, weight: 1 },
    ];
    // 先锋抢滩下艇部队正在展开冲击北岸红军守卫！
    const t1 = world.addUnit('player', 'cheetah', 48.2, 41.8); t1.dir = -1.4;
    const t2 = world.addUnit('player', 'flamer', 51.6, 41.6); t2.dir = -1.7;
    const foe = world.addUnit('enemy', 'tyrant', 49.4, 38.4); foe.dir = 1.6;
    world.fx.push({ type: 'waterSplash', x: hWater.x, y: hWater.y + 0.9, r: 1.5, ttl: 20, max: 24 });
    world.fx.push({ type: 'text', text: '🚤 两栖抢滩 ×4!', color: '#7ef9ff', x: hBeach.x + 0.6, y: hBeach.y - 2.25, ttl: 55, max: 60 });
    // 切至载具页签并滚至底部展示气垫突击登陆艇 3D 卡片，同时选中满载气垫登陆艇展示 6/6 载员格点与「卸载 [D]」
    ui.setTab('vehicles');
    const grid = document.getElementById('grid');
    if (grid) grid.scrollTop = 999;
    game.selection = new Set([hWater.id]);
    camera.x = 48.2; camera.y = 44.8; camera.dist = 16.5; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.12;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.particles.update(0.14);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #26 团战 4 向信号轮盘 + 元素连携（光棱充能折射 ×3 + 超导破甲）与职业微操（战术烟幕 + 来袭红圈预警 + 倒车/散兵指挥坞）专项视觉验收
  { name: 'gameplay-teamplay-combos', url: '?ff&map=plains&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const cx = 48, cy = 48;
    // 3 台蓝军光棱坦克三角编队触发「✦ 光棱充能 ×3!」汇聚能源馈送束
    const pLead = world.addUnit('player', 'prism', cx - 3.0, cy + 0.4); pLead.dir = 0;
    const pSup1 = world.addUnit('player', 'prism', cx - 5.4, cy - 1.6); pSup1.dir = 0.6;
    const pSup2 = world.addUnit('player', 'prism', cx - 5.4, cy + 2.4); pSup2.dir = -0.6;
    // 被 EMP 瘫痪的敌方天启重坦触发「⚡ 超导破甲!」+ 感生电弧跳击两台护卫暴君
    const apoc = world.addUnit('enemy', 'apoc', cx + 2.4, cy + 0.4); apoc.dir = Math.PI; apoc.stun = 60; apoc.hp = apoc.maxHp * 0.54;
    const t1 = world.addUnit('enemy', 'tyrant', cx + 4.8, cy - 1.6); t1.dir = Math.PI; t1.hp = t1.maxHp * 0.65;
    const t2 = world.addUnit('enemy', 'tyrant', cx + 4.8, cy + 2.4); t2.dir = Math.PI; t2.hp = t2.maxHp * 0.62;
    // 光棱汇聚束 + 主折射束 + 超导破甲冲击波 + 二次感生电弧
    world.fx.push({ type: 'prismLink', side: 'player', x1: pSup1.x, y1: pSup1.y, x2: pLead.x, y2: pLead.y, ttl: 11, max: 11 });
    world.fx.push({ type: 'prismLink', side: 'player', x1: pSup2.x, y1: pSup2.y, x2: pLead.x, y2: pLead.y, ttl: 11, max: 11 });
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: pLead.x, y1: pLead.y, x2: apoc.x, y2: apoc.y, color: '#7ef9ff', ttl: 11, max: 11, twin: true });
    world.fx.push({ type: 'superconduct', side: 'player', x: apoc.x, y: apoc.y, r: 2.5, ttl: 16, max: 16 });
    world.fx.push({ type: 'beam', side: 'player', x1: apoc.x, y1: apoc.y, x2: t1.x, y2: t1.y, color: '#7ef9ff', ttl: 10, max: 10, jag: true });
    world.fx.push({ type: 'beam', side: 'player', x1: apoc.x, y1: apoc.y, x2: t2.x, y2: t2.y, color: '#7ef9ff', ttl: 10, max: 10, jag: true });
    world.fx.push({ type: 'text', text: '✦ 光棱充能 ×3!', color: '#7ef9ff', x: pLead.x - 0.8, y: pLead.y - 2.1, ttl: 50, max: 52 });
    world.fx.push({ type: 'text', text: '⚡ 超导破甲!', color: '#ffe46b', x: apoc.x + 0.4, y: apoc.y - 2.2, ttl: 52, max: 54 });
    // 3D 团战进攻信号光柱 + Alt+左键 4 向战术信号轮盘展开态
    world.issueCommand('player', { type: 'ping', kind: 'attack', x: apoc.x + 1.4, y: apoc.y - 2.9 });
    const pw = document.getElementById('pingWheel');
    if (pw) {
      pw.hidden = false;
      pw.style.left = '25%';
      pw.style.top = '34%';
      pw.querySelectorAll('.pw-seg').forEach(s => s.classList.toggle('active', s.dataset.ping === 'attack'));
    }
    game.selection = new Set([pLead.id, pSup1.id, pSup2.id]);
    camera.x = cx; camera.y = cy; camera.dist = 15.6; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.12;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.syncHelpers();
    renderer.particles.update(0.14);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  { name: 'gameplay-pro-micro-smoke', url: '?ff&map=plains&tod=day&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const cx = 48, cy = 48;
    // 蓝军装甲编队释放「💨 战术烟幕!」遮蔽掩护，同时侧翼猎豹执行倒车护前甲退离红色超武/炮击预警圈！
    const c1 = world.addUnit('player', 'cheetah', cx - 2.4, cy + 0.6); c1.dir = 0.05;
    const c2 = world.addUnit('player', 'titan', cx - 3.6, cy - 1.2); c2.dir = 0.12; c2.shield = 250;
    const c3 = world.addUnit('player', 'cheetah', cx - 0.8, cy + 3.4); c3.dir = -0.35; // 倒车保持前甲迎敌
    c3.order = { type: 'move', x: cx - 5.5, y: cy + 5.2, reverse: true };
    world.issueCommand('player', { type: 'smoke', ids: [c1.id] });
    // 敌方高威胁战术核打击 + 远程火箭弹来袭红色地面预警圈（供玩家按 X 一键散兵 / U 倒车规避）
    world.strikes.push({ side: 'enemy', x: cx + 2.6, y: cy - 0.6, delay: 26, maxDelay: 50, isNuke: true });
    world.projectiles.push({
      x: cx + 7.2, y: cy + 3.2, tx: cx + 1.8, ty: cy + 3.1,
      speed: 0.35, weapon: 'cruise', side: 'enemy', homing: false, alt0: 2.0, dir: Math.PI, totalDist: 10,
    });
    const foe1 = world.addUnit('enemy', 'apoc', cx + 6.8, cy - 0.4); foe1.dir = Math.PI;
    const foe2 = world.addUnit('enemy', 'mlrs', cx + 8.0, cy + 2.4); foe2.dir = Math.PI;
    // 友军 3D 集结协防信号光柱
    world.issueCommand('player', { type: 'ping', kind: 'defend', x: cx - 3.8, y: cy + 3.4 });
    game.selection = new Set([c1.id, c2.id, c3.id]);
    camera.x = cx + 0.4; camera.y = cy + 0.6; camera.dist = 16.5; camera.yaw = 0.26;
    renderer?.snapCamera?.();
    renderer.animDt = 0.14;
    renderer.updateCamera();
    renderer.syncEntities();
    renderer.syncFx();
    renderer.syncHelpers();
    renderer.particles.update(0.18);
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #27 活态世界与战场微故事（地形自适应持久车辙/柴油尾气/战损漏油电焊/抛射黄铜弹壳/惊飞林鸟/水面涟漪/单兵呼号履历）
  { name: 'gameplay-living-world', url: '?ff&map=river&tod=dawn&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    world.tickCount = 138 * 30; // 02:18 战局时长以展现完整单兵服役履历
    const cx = 48, cy = 53.6;
    // 1) 主角老兵猎豹坦克（满勋章 + 4 杀战果 + 蜿蜒深色泥地双轨车辙 + 启动柴油黑烟 + 炮塔抛射黄铜弹壳）
    const ace = world.addUnit('player', 'cheetah', cx - 1.2, cy - 0.6);
    ace.bornTick = 0; ace.kills = 4; ace.level = 2; ace.dir = -0.32;
    ace.path = [{ x: cx + 3.0, y: cy - 1.6 }]; ace.pathi = 0;
    for (let i = 1; i <= 10; i++) {
      const a = -0.32 - i * 0.045;
      renderer.stampTrack(ace.x - i * 0.50 * Math.cos(a), ace.y - i * 0.50 * Math.sin(a), a, 0.96, { sharp: i === 5 || i === 6 });
    }
    // 炮塔侧甩出 5 枚闪亮黄铜弹壳 + 排气管滚滚柴油启动尾气
    for (let k = 0; k < 5; k++) renderer.casings?.eject?.(ace.x + 0.1, 0.05, ace.y, ace.dir, 1.35);
    world.fx.push({ type: 'muzzle', weapon: 'cannon', x: ace.x + 0.6, y: ace.y - 0.2, dir: ace.dir, big: true, ttl: 4, max: 4 });
    // 2) 战损残血重坦拖着漏油黑渍与浓黑引擎烟返回修理厂（蓝白电焊维修火花 + 战地微语）
    const repairBay = world.addBuilding('player', 'repair', Math.floor(cx - 5), Math.floor(cy + 1));
    repairBay.buildAnim = 0; // 已建成的修理厂，直接展开电焊维修
    const hurt = world.addUnit('player', 'tyrant', cx - 3.0, cy + 1.5);
    hurt.bornTick = 300; hurt.kills = 2; hurt.hp = hurt.maxHp * 0.28; hurt.dir = Math.PI - 0.2;
    hurt.path = [{ x: repairBay.x, y: repairBay.y }]; hurt.pathi = 0;
    for (let i = 1; i <= 6; i++) {
      renderer.stampTrack(hurt.x + i * 0.52, hurt.y + i * 0.12, hurt.dir, 1.12, { oil: i % 2 === 0 });
    }
    world.fx.push({ type: 'text', text: '装甲见底，请求支援！', color: '#ffae66', x: hurt.x - 0.4, y: hurt.y - 2.0, ttl: 55, max: 62 });
    // 3) 河畔林木惊飞 7 只真实比例的小巧林鸟（结伴斜掠过水面 + 地面柔和飞影），仅在天鹅游弋尾迹处泛起极淡自然水纹（不再乱铺 5 个荧光圈！）
    renderer.flock?.flush?.(cx + 1.6, 0.35, cy - 2.3, 7, -0.58);
    renderer.flock?.update?.(0.52, 0.65, (x, z) => Math.max(-0.20, renderer.terrainField ? renderer.terrainField.heightAt(x, z) : 0));
    const swan0 = renderer.scenic?.swans?.[0];
    if (swan0?.mesh?.visible) {
      renderer.waterRipples?.spawn?.(swan0.mesh.position.x, swan0.mesh.position.z, 0.32, 1.15, 1.4, 0.24);
      renderer.waterRipples?.update?.(0.38);
    }
    // 推进数帧使柴油启动尾气、战损黑烟、蓝白电焊火花与抛壳弹壳饱满可见
    game.selection = new Set([ace.id]);
    camera.x = cx - 0.6; camera.y = cy - 0.6; camera.dist = 13.8; camera.yaw = 0.26;
    renderer?.snapCamera?.();
    renderer.animDt = 0.12;
    renderer.updateCamera();
    renderer.syncEntities();
    // 强制触发主角猎豹坦克启动瞬间的涡轮黑烟
    const aceRec = renderer.meshMap.get(ace.id);
    if (aceRec) { aceRec._wasMoving = false; aceRec.exT = 0; }
    for (let f = 0; f < 5; f++) {
      hurt.hp = Math.min(hurt.maxHp, hurt.hp + 2);
      renderer.syncEntities();
      renderer.syncFx();
      renderer.casings?.update?.(0.05);
      renderer.particles.update(0.09);
    }
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #28 深度物理战场互动（实车炭化残骸 + 真实焦木树桩走廊 + 有机尖焰林火动态照明）+ 活态人物电台肖像通讯与战友羁绊档案
  { name: 'gameplay-wildfire-stories', url: '?ff&map=standard&tod=dusk&weather=clear&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, camera, ui, renderer, drama } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    world.tickCount = 185 * 30;
    // 在地图中寻找真实的茂密树林边缘（T.TREE === 1），东侧大片林海、西侧开阔草地（T.GRASS === 0）
    let fx = 46, fy = 52;
    outer: for (let ty = 26; ty < 68; ty++) {
      for (let tx = 26; tx < 68; tx++) {
        if (
          world.tileAt(tx, ty) === 1 && world.tileAt(tx + 1, ty) === 1 && world.tileAt(tx + 2, ty) === 1
          && world.tileAt(tx, ty + 1) === 1 && world.tileAt(tx + 1, ty + 1) === 1
          && world.tileAt(tx - 1, ty) === 0 && world.tileAt(tx - 2, ty) === 0 && world.tileAt(tx - 3, ty) === 0
        ) {
          fx = tx; fy = ty;
          break outer;
        }
      }
    }
    // 1) 边缘 2 格树林烧毁坍塌为 3D 焦黑树桩、倒伏焦木与炭化灰床；紧邻深林 4 格燃起有机尖焰山火 + 动态暖色点光照明
    for (const [bx, by] of [[fx, fy], [fx, fy + 1]]) {
      if (world.tileAt(bx, by) === 1) {
        world.tiles[world.idx(bx, by)] = 0;
        world.burnedTrees.add(bx + ',' + by);
      }
    }
    for (const [tx, ty] of [[fx + 1, fy], [fx + 1, fy + 1], [fx + 2, fy], [fx + 2, fy + 1]]) {
      if (world.tileAt(tx, ty) === 1) {
        world.wildfires.push({ key: tx + ',' + ty, tx, ty, side: 'player', ttl: 150, max: 210, spreadCd: 30 });
      }
    }
    // 2) 两名烈焰喷火兵烧穿林缘 + 老兵主角猎豹坦克（带战友羁绊、绝境生还勋章与真实战局记忆）压进焦木新通路
    const f1 = world.addUnit('player', 'flamer', fx - 1.5, fy - 0.7); f1.dir = 0.22;
    const f2 = world.addUnit('player', 'flamer', fx - 1.3, fy + 1.9); f2.dir = -0.24;
    world.fx.push({ type: 'flameJet', weapon: 'flameW', side: 'player', x1: f1.x, y1: f1.y, x2: fx + 1.3, y2: fy + 0.1, ttl: 12, max: 12 });
    const heroTank = world.addUnit('player', 'cheetah', fx - 0.1, fy + 0.55);
    heroTank.bornTick = 120; heroTank.kills = 5; heroTank.level = 2; heroTank.miracleMedal = true; heroTank.dir = 0.08; heroTank.overclock = 120;
    heroTank.bondPartner = { id: 8801, nameZh: '陆沉舟中尉', nameEn: 'Lt. Chen', kia: true };
    heroTank.memories = [
      { clock: '01:36', zh: '与陆沉舟中尉并肩击毁暴君重坦', en: 'Destroyed Tyrant alongside Lt. Chen' },
      { clock: '02:54', zh: '目睹陆沉舟中尉殉职，誓死冲锋复仇', en: 'Witnessed Lt. Chen fall; swore vengeance' },
    ];
    // 3) 2 台克隆实车炭化 3D 坦克残骸（敌暴君/天启歪斜炮塔 + 炽红穿甲裂口 + 浓黑机油烟 + 纤细军用四角框）+ 工程兵现场拆解
    world.wrecks.push(
      { id: 901, x: fx - 2.9, y: fy + 2.3, unitType: 'tyrant', side: 'enemy', value: 240, ttl: 900, max: 1080 },
      { id: 902, x: fx - 3.6, y: fy - 1.6, unitType: 'apoc', side: 'enemy', value: 420, ttl: 880, max: 1080 },
    );
    const eng = world.addUnit('player', 'engineer', fx - 4.3, fy + 2.5); eng.dir = -0.15;
    // 4) 克制极简收益数字 + 左上角实战人物无线电肖像通讯（绝不堆砌廉价大字 Emoji 飘字！）
    world.fx.push({ type: 'text', text: '+$240', color: '#ffd866', x: fx - 2.9, y: fy + 1.2, ttl: 42, max: 48 });
    world.events.push({
      type: 'characterComms',
      speaker: 'armor',
      tone: 'danger',
      callsignZh: '周铁山军士 · 猎豹II主战坦克',
      callsignEn: 'Sgt. Zhou · Cheetah II MBT',
      titleZh: '战友殉职 · 穿林火线复仇',
      titleEn: 'COMRADE FALLEN · FOREST BREACH',
      lineZh: '“老陆的车组没能走出这片林子……全连引擎超频，碾过焦木，替他撕开敌军侧翼！”',
      lineEn: '"Lt. Chen never made it out of those woods... Full overdrive—roll through the embers and break their flank!"',
    });
    drama?.consumeEvents(world.events, world);
    world.events.length = 0;
    game.selection = new Set([heroTank.id]);
    camera.x = fx - 0.5; camera.y = fy + 0.5; camera.dist = 14.2; camera.yaw = 0.28;
    renderer?.snapCamera?.();
    renderer.animDt = 0.14;
    renderer.updateCamera();
    for (let f = 0; f < 8; f++) {
      renderer.animTime = (renderer.animTime || 1.2) + 0.14;
      renderer.syncEntities();
      renderer.syncWildfiresAndWrecks();
      renderer.scenic?.update?.(0.14, renderer.animTime);
      renderer.syncFx();
      renderer.particles.update(0.12);
    }
    renderer.render();
    game.paused = true;
    ui.update();
  })()`, wait: 2 },
  // PR #28 战后英雄纪念碑（MVP 军用肖像 + 个人战局记忆 + 悼念阵亡战友条）+ 战役编年史时间轴专项视觉验收
  { name: 'gameplay-mvp-chronicle', url: '?ff&mission=bridge_hold&quality=medium&seed=2333', prepare: `(() => {
    const { world, game, ui, renderer } = window.__dbg;
    world.tickCount = 30 * 324;
    world.stats.player = { kills: 36, lost: 6, killsValue: 24800, mined: 29400, built: 16, superFired: 1, spent: 25100 };
    world.stats.enemy = { kills: 6, lost: 36, killsValue: 4100, mined: 19600, built: 12, superFired: 0, spent: 18400 };
    const vg = world.addUnit('player', 'vanguard', 32, 68);
    vg.kills = 9; vg.level = 2; vg.miracleMedal = true; vg.bornTick = 600;
    vg.memories = [
      { clock: '02:25', zh: '重伤濒危之际抢修归队〔死里逃生〕', en: 'Survived critical hull failure and rejoined the line' },
      { clock: '04:45', zh: '浴血封王，晋升 Lv3 战区王牌', en: 'Promoted to Lv3 Theater Ace' },
    ];
    world.fallenHeroes = [
      { id: 8801, type: 'cheetah', side: 'player', kills: 4, level: 1, bornTick: 300, diedTick: 6810, miracleMedal: false, kia: true, portrait: 'armor', persona: { zh: '陆沉舟中尉', en: 'Lt. Chen', bioZh: '', bioEn: '' } },
      { id: 8802, type: 'flamer', side: 'player', kills: 3, level: 1, bornTick: 900, diedTick: 7620, miracleMedal: false, kia: true, portrait: 'infantry', persona: { zh: '夏晚晴中士', en: 'Cpl. Xia', bioZh: '', bioEn: '' } },
    ];
    world.chronicle = [
      { tick: 1920, clock: '01:04', kind: 'wildfire', zh: '林区燃起熊熊山火，树林焚毁后开辟出新的装甲穿插走廊！', en: 'A roaring wildfire burned open a new tank corridor!' },
      { tick: 4350, clock: '02:25', kind: 'miracle', zh: '林澈上校 · 光棱统帅 绝境生还并满血重返前线，获颁「死里逃生」勋章！', en: 'Col. Lin survived critical hull failure (Miracle Survivor)!' },
      { tick: 6810, clock: '03:47', kind: 'revenge', zh: '陆沉舟中尉 壮烈殉职（生前击毁 4 敌），激发周围 5 名战友誓死复仇！', en: 'Lt. Chen fell in battle (4 kills), inspiring 5 comrades into vengeance!' },
      { tick: 8550, clock: '04:45', kind: 'ace', zh: '林澈上校 · 光棱统帅（光棱指挥官）浴血封王，晋升 Lv3 战区王牌！', en: 'Col. Lin promoted to Lv3 Theater Ace!' },
    ];
    world.winner = 'player';
    world.winReason = '守住河谷双桥并击溃红军北岸集团军';
    ui.overlayShown = false;
    ui.update();
    renderer.render();
    game.paused = true;
  })()`, wait: 3 },
  { name: 'gameplay-prologue-hotdrop', url: '?ff&mission=first_contact&quality=medium&seed=1091', prepare: `(() => {
    const { world, renderer, ui, game, drama } = window.__dbg;
    const hero = world.unitsOf('player').find(u => u.type === 'vanguard');
    const bunker = world.buildingsOf('enemy').find(b => b.type === 'bunker_civ');
    const fx = hero ? (bunker ? (hero.x + bunker.x) * 0.5 : hero.x + 3) : 36;
    const fy = hero ? (bunker ? (hero.y + bunker.y) * 0.5 : hero.y - 3) : 60;
    if (hero) {
      game.selection.clear();
      game.selection.add(hero.id);
    }
    const playerUnits = world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
    if (playerUnits.length && bunker) world.issueCommand('player', { type: 'attackmove', ids: playerUnits, x: bunker.x, y: bunker.y });
    for (let i = 0; i < 95; i++) {
      world.tick();
      drama?.consumeEvents?.(world.events, world);
      world.events.length = 0;
    }
    drama?.showEva?.({
      speaker: 'hero',
      callsign: '光棱指挥官「星穹一号」',
      tone: 'gold',
      title: '破晓突击 · 武器全开',
      text: '光棱阵列已充能完毕！喷火组压制前方地堡，工程师顺手抢修路旁残骸！',
    }, 9);
    renderer.cam.x = fx; renderer.cam.y = fy;
    renderer.cam.dist = 20;
    ui.update();
    renderer.render();
    game.paused = true;
  })()`, wait: 3 },
  { name: 'gameplay-urban-ruins', url: '?ff&mission=urban_purge&quality=medium&seed=6104', prepare: `(() => {
    const { world, renderer, ui, game, drama } = window.__dbg;
    for (let i = 0; i < 96; i++) {
      for (let j = 0; j < 96; j++) world.fog[world.idx(j, i)] = 2;
    }
    world.fogVersion++;
    const units = world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
    if (units.length) world.issueCommand('player', { type: 'attackmove', ids: units, x: 48, y: 48 });
    for (let i = 0; i < 65; i++) {
      world.tick();
      drama?.consumeEvents?.(world.events, world);
      world.events.length = 0;
    }
    renderer.cam.x = 46; renderer.cam.y = 49;
    renderer.cam.dist = 25;
    ui.update();
    renderer.render();
    game.paused = true;
  })()`, wait: 1 },
  { name: 'gameplay-arctic-citadel', url: '?ff&mission=arctic_citadel&quality=medium&seed=9502', prepare: `(() => {
    const { world, renderer, ui, game, drama } = window.__dbg;
    for (let i = 0; i < 96; i++) {
      for (let j = 0; j < 96; j++) world.fog[world.idx(j, i)] = 2;
    }
    world.fogVersion++;
    const titan = world.unitsOf('player').find(u => u.type === 'titan');
    const apoc = world.unitsOf('enemy').find(u => u.type === 'apoc');
    if (titan) { titan.x = 43.5; titan.y = 55.5; }
    if (apoc) { apoc.x = 52.5; apoc.y = 43.5; }
    const units = world.unitsOf('player').filter(u => u.weapon).map(u => u.id);
    if (units.length) world.issueCommand('player', { type: 'attackmove', ids: units, x: 52, y: 44 });
    for (let i = 0; i < 55; i++) {
      world.tick();
      drama?.consumeEvents?.(world.events, world);
      world.events.length = 0;
    }
    renderer.cam.x = 48; renderer.cam.y = 50;
    renderer.cam.dist = 27;
    ui.update();
    renderer.render();
    game.paused = true;
  })()`, wait: 1 },
  { name: 'lobby-p2p-multiplayer', url: '?mode=campaign&quality=medium', prepare: `(() => {
    const { lanLobby } = window.__dbg;
    document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
    lanLobby?.openP2pTab?.();
    const out = document.getElementById('p2pOfferOut');
    if (out) out.value = 'FWP1:eyJzZHAiOiJ2PTBcclxuby0tIDEgMSBJTklQNCIsImhvc3ROYW1lIjoi6Iul5Li7QWxwaGEiLCJjb25maWciOnsibWFwIjoidXJiYW4iLCJwcmVzZXQiOiJjb29wMnYyIn19';
    const copyBtn = document.getElementById('p2pCopyLinkBtn');
    if (copyBtn) copyBtn.disabled = false;
  })()`, wait: 1 },
  { name: 'lobby-en-p2p', url: '?lang=en&quality=medium', prepare: `(() => {
    const { lanLobby } = window.__dbg;
    lanLobby?.openP2pTab?.();
  })()`, wait: 1 },
  { name: 'gameplay-tactical-depth-v31', url: '?ff&map=urban&quality=medium&seed=7311', prepare: `(() => {
    const { world, renderer, ui, game } = window.__dbg;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) world.fog[world.idx(x, y)] = 2;
    world.fogVersion++;
    renderer.setTimeOfDay('dusk');
    const cx = 48, cy = 48;
    // 防御塔与地堡黄昏探照灯 + 战地油料弹药堆 + 前线工程师电弧焊修泰坦 + 选中猎豹重甲方向弧 + 3D 飘字
    const laser = world.addBuilding('player', 'laser', 43, 50);
    if (laser) laser.dir = -0.45;
    const depotA = world.addBuilding('neutral', 'fuel_depot', 50, 45);
    const depotB = world.addBuilding('neutral', 'fuel_depot', 52, 45);
    const titan = world.addUnit('player', 'titan', 46.2, 49.4);
    if (titan) { titan.hp = 540; titan.dir = -0.35; }
    const eng = world.addUnit('player', 'engineer', 44.6, 50.1);
    if (eng && titan) world.issueCommand('player', { type: 'fieldRepair', ids: [eng.id], targetId: titan.id });
    const tankSel = world.addUnit('player', 'cheetah', 48.0, 51.0);
    if (tankSel) { tankSel.dir = -0.55; game.selection.clear(); game.selection.add(tankSel.id); }
    const foe = world.addUnit('enemy', 'tyrant', 50.8, 46.8);
    if (foe) { foe.hp = 240; foe.dir = 0.6; }
    // 推进 8 帧让工程师焊修弧光与探照灯就位，并注入连锁殉爆与侧背暴击特效展示全套反馈
    for (let i = 0; i < 8; i++) { world.tick(); world.events.length = 0; }
    world.fx.push({ type: 'fuelBlast', x: 51.0, y: 45.2, r: 4.2, chain: true, side: 'player', ttl: 26, max: 26 });
    world.fx.push({ type: 'flankCrit', x: 50.8, y: 46.8, dir: 2.3, ttl: 16, max: 16 });
    if (eng && titan) world.fx.push({ type: 'weldArc', x1: eng.x, y1: eng.y, x2: titan.x, y2: titan.y, side: 'player', ttl: 12, max: 12 });
    renderer.cam.x = cx; renderer.cam.y = cy + 0.8;
    renderer.cam.dist = 18.5;
    renderer.snapCamera();
    ui.update();
    renderer.render();
    renderer.render();
    game.paused = true;
  })()`, wait: 2 },
  { name: 'gameplay-mines-hospital-v32', url: '?ff&map=river&quality=medium&seed=7322', prepare: `(() => {
    const { world, renderer, ui, game } = window.__dbg;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) world.fog[world.idx(x, y)] = 2;
    world.fogVersion++;
    renderer.setTimeOfDay('dawn');
    // 展示战地野战医院 + 步兵院区三倍速绿光治疗 + 工程师布设潜伏雷场 + 敌坦踩雷断履 + 西桥动态折断坠河水花
    const br = world.bridges?.[0];
    const bx = br ? br.x : 20.5;
    const hosp = world.addBuilding('player', 'hospital', Math.floor(bx) + 4, 53);
    const eng = world.addUnit('player', 'engineer', bx + 1.8, 54.5);
    if (eng) {
      eng.dir = -1.5;
      world.issueCommand('player', { type: 'deploy', ids: [eng.id] });
      game.selection.clear();
      game.selection.add(eng.id);
    }
    const r1 = world.addUnit('player', 'rifle', bx + 4.2, 56.2);
    const r2 = world.addUnit('player', 'flamer', bx + 6.4, 55.6);
    if (r1) r1.hp = 68;
    if (r2) r2.hp = 85;
    const foeTank = world.addUnit('enemy', 'tyrant', bx - 1.2, 52.8);
    if (foeTank) { foeTank.hp = 290; foeTank.dir = 1.4; }
    // 同步渲染让桥体存在，随后触发西桥坍塌并推进 ~0.45s 捕捉断板坠河瞬间
    renderer.cam.x = bx + 2.4; renderer.cam.y = 51.6;
    renderer.cam.dist = 19.5;
    renderer.snapCamera();
    renderer.render();
    if (br) br.broken = true;
    renderer.animDt = 0.05;
    for (let i = 0; i < 8; i++) renderer.syncBridges();
    world.fx.push({ type: 'mineBlast', x: bx - 1.2, y: 52.8, r: 2.3, side: 'player', ttl: 20, max: 20 });
    world.fx.push({ type: 'healPulse', x: bx + 4.2, y: 56.2, ttl: 14, max: 14 });
    world.fx.push({ type: 'healPulse', x: bx + 6.4, y: 55.6, ttl: 14, max: 14 });
    ui.update();
    renderer.render();
    renderer.render();
    game.paused = true;
  })()`, wait: 2 },
  { name: 'gameplay-pro-rts-ux-v33', url: '?ff&map=river&quality=medium&seed=7333', prepare: `(() => {
    const { world, renderer, ui, game } = window.__dbg;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) world.fog[world.idx(x, y)] = 2;
    world.fogVersion++;
    renderer.setTimeOfDay('day');
    // 展示：混编部队多选战术胶囊 + 悬停油料堆 4.2 格橙色爆破圈 + 断履敌坦琥珀六角减速环 + 攻击红线/焊修绿线 + 气垫船尾流白沫水花
    const bx = 46;
    const depot = world.addBuilding('neutral', 'fuel_depot', bx + 2, 54);
    const mlrs = world.addUnit('player', 'mlrs', bx - 3.5, 57.5);
    if (mlrs) { mlrs.sieged = true; mlrs.dir = -0.5; }
    const tank1 = world.addUnit('player', 'cheetah', bx - 1.2, 56.8);
    const tank2 = world.addUnit('player', 'cheetah', bx + 0.4, 57.8);
    if (tank1) tank1.hp = 290;
    const eng = world.addUnit('player', 'engineer', bx - 2.4, 58.2);
    const foe = world.addUnit('enemy', 'tyrant', bx + 3.2, 53.5);
    if (foe) { foe.hp = 360; foe.cripple = 48; foe.dir = 2.4; }
    const hover = world.addUnit('player', 'hovercraft', bx - 0.5, 48.2);
    if (hover) { hover.dir = 0.25; hover.path = [{ x: bx + 8, y: 49 }]; hover.pathi = 0; }
    if (tank1 && foe) tank1.order = { type: 'attack', targetId: foe.id };
    if (tank2 && foe) tank2.order = { type: 'attack', targetId: foe.id };
    if (eng && tank1) eng.order = { type: 'fieldRepair', targetId: tank1.id };
    game.selection.clear();
    for (const u of [mlrs, tank1, tank2, eng]) if (u) game.selection.add(u.id);
    if (depot) game.hoverId = depot.id;
    renderer.cam.x = bx; renderer.cam.y = 53.5;
    renderer.cam.dist = 22.5;
    renderer.snapCamera();
    renderer._qTick = 9;
    ui.update();
    for (let i = 0; i < 6; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  { name: 'gameplay-airstrike-harvester-v34', url: '?ff&map=standard&quality=medium&seed=7341', prepare: `(() => {
    const { world, renderer, ui, game } = window.__dbg;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) world.fog[world.idx(x, y)] = 2;
    world.fogVersion++;
    renderer.setTimeOfDay('dawn');
    world.powerCd.player.airstrike = 0;
    const bx = 46, by = 52;
    // 满载金晶矿车 + 正在采矿金光星火 + 双机超音速精导空袭低空掠过 + 喀秋莎饱和炮击发烟圈 + 底栏 3 支援技能槽 (F2/F3/F4)
    const harvFull = world.addUnit('player', 'harvester', bx - 3.6, by + 2.2);
    if (harvFull) { harvFull.load = 700; harvFull.dir = -0.35; }
    const harvMine = world.addUnit('player', 'harvester', bx - 5.2, by + 3.8);
    if (harvMine) { harvMine.load = 420; harvMine.harvest = { state: 'loading', timer: 40 }; harvMine.dir = 0.4; }
    const foe1 = world.addUnit('enemy', 'tyrant', bx + 1.5, by - 1.2);
    const foe2 = world.addUnit('enemy', 'apoc', bx + 3.4, by - 2.4);
    if (foe1) foe1.hp = 380;
    if (foe2) foe2.hp = 820;
    world.fx.push({ type: 'airstrikeJet', side: 'player', x: bx + 2.0, y: by - 1.5, dir: -0.55, ttl: 28, max: 52 });
    world.fx.push({ type: 'boom', x: bx + 0.8, y: by - 0.8, r: 2.3, ttl: 14, max: 16 });
    world.fx.push({ type: 'barrageFlare', side: 'enemy', x: bx - 1.0, y: by + 4.4, r: 4.4, ttl: 42, max: 58 });
    renderer.cam.x = bx; renderer.cam.y = by + 0.6;
    renderer.cam.dist = 22.5;
    renderer.snapCamera();
    ui.update();
    for (let i = 0; i < 6; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  { name: 'debrief-timeline-v34', url: '?ff&map=standard&quality=medium&seed=7342', prepare: `(() => {
    const { world, ui, game } = window.__dbg;
    const tA = world.sides.player.team;
    const tB = world.sides.enemy.team;
    // 合成一段跌宕起伏的 6 分钟战后时间轴与击毁战报，直接展示商业级 SVG 曲线复盘结算页
    world.timeline = [
      { t: 0, teams: { [tA]: { army: 3200, mined: 0, kills: 0 }, [tB]: { army: 3200, mined: 0, kills: 0 } } },
      { t: 60, teams: { [tA]: { army: 5400, mined: 4200, kills: 800 }, [tB]: { army: 6100, mined: 4600, kills: 450 } } },
      { t: 120, teams: { [tA]: { army: 8200, mined: 9800, kills: 2900 }, [tB]: { army: 9400, mined: 10200, kills: 2400 } } },
      { t: 180, teams: { [tA]: { army: 11800, mined: 16400, kills: 6200 }, [tB]: { army: 10900, mined: 15800, kills: 5100 } } },
      { t: 240, teams: { [tA]: { army: 15400, mined: 23500, kills: 11800 }, [tB]: { army: 8200, mined: 21000, kills: 7800 } } },
      { t: 300, teams: { [tA]: { army: 18600, mined: 31200, kills: 18900 }, [tB]: { army: 3800, mined: 24800, kills: 9400 } } },
      { t: 360, teams: { [tA]: { army: 20400, mined: 36800, kills: 24600 }, [tB]: { army: 0, mined: 25600, kills: 10200 } } },
    ];
    world.tickCount = 360 * 30;
    world.stats.player = { kills: 38, lost: 14, killsValue: 24600, mined: 36800, built: 29, superFired: 1, spent: 34200 };
    world.stats.enemy = { kills: 14, lost: 38, killsValue: 10200, mined: 25600, built: 24, superFired: 0, spent: 26800 };
    const ace = world.addUnit('player', 'cheetah', 30, 48);
    if (ace) { ace.kills = 11; ace.level = 2; }
    world.winner = world.teamOf('player');
    world.winReason = '全歼敌军';
    ui.update();
    game.paused = true;
  })()`, wait: 2 },
  // PR #35 循环造兵 ([D]) + 前线红橙色攻击集结点 + 高空飞行器 3D 地面投影/垂直高度标线 + 低电/EMP 离线炮塔闪电标牌
  { name: 'gameplay-macro-air-v35', url: '?ff&map=plains&quality=medium&seed=7351', prepare: `(() => {
    const { world, ui, game, renderer } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x + 8 : 34, by = yard ? yard.y : 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    world.credits.player = 6400;
    const fac = world.addBuilding('player', 'factory', Math.floor(bx - 4), Math.floor(by - 1));
    const laser = world.addBuilding('player', 'laser', Math.floor(bx + 2), Math.floor(by - 3));
    const tesla = world.addBuilding('enemy', 'tesla', Math.floor(bx + 6), Math.floor(by + 2));
    if (fac) {
      fac.repeatLoop = true;
      fac.queue = ['cheetah', 'cheetah'];
      fac.progress = 260;
      fac.rally = { x: bx + 6.5, y: by - 0.8, attackMove: true };
      game.selection = new Set([fac.id]);
    }
    if (laser) laser.stun = 120; // EMP 离线警示闪电
    world.power.enemy.low = true; // 红军磁暴塔低电离线警示闪电（同时带受损血条校验无重叠）
    if (tesla) tesla.hp = tesla.maxHp * 0.72;
    const kirov = world.addUnit('enemy', 'kirov', bx + 2.4, by + 3.2);
    if (kirov) kirov.dir = -2.55;
    const gunship = world.addUnit('player', 'gunship', bx - 1.2, by + 3.8);
    if (gunship) { gunship.dir = -0.32; }
    const tank = world.addUnit('player', 'cheetah', bx + 0.6, by + 0.4);
    if (tank) { tank.dir = -0.18; tank.order = { type: 'attackmove', x: bx + 6.5, y: by - 0.8 }; }
    renderer.cam.x = bx + 1.2; renderer.cam.y = by + 1.0;
    renderer.cam.dist = 20.5;
    renderer.snapCamera();
    ui.update();
    for (let i = 0; i < 6; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #36 防空 SAM 真高度雪白拦截尾迹 + 凌空近炸破片云 + F4 空袭地面红圈预警 + 升级小地图雷达翼标/预警圈 + 右上角警报胶囊栏
  { name: 'gameplay-radar-aa-v36', url: '?ff&map=plains&quality=medium&seed=7361', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x + 8 : 34, by = yard ? yard.y : 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    const sam1 = world.addBuilding('player', 'sam', Math.floor(bx - 4), Math.floor(by + 2));
    const sam2 = world.addBuilding('player', 'sam', Math.floor(bx - 2), Math.floor(by - 4));
    const hunter = world.addUnit('player', 'hunter', bx - 3.6, by - 0.5);
    const titan = world.addUnit('player', 'titan', bx - 5.2, by + 0.6);
    const kirov = world.addUnit('enemy', 'kirov', bx + 2.8, by - 0.6);
    if (kirov) { kirov.dir = Math.PI - 0.2; kirov.hp = kirov.maxHp * 0.72; }
    const harv = world.unitsOf('player').find(u => u.type === 'harvester');
    if (harv) { harv.order = { type: 'idle' }; harv.harvest = { state: 'idle', timer: 0 }; }
    world.power.player.low = true;
    // 安排 2 枚真高度爬升 SAM 拦截导弹 + 凌空近炸破片云 + F4 精导空袭 3D 地面收缩红圈 + 野火林带
    world.projectiles.push(
      { x: bx - 1.2, y: by + 0.9, tx: kirov.x, ty: kirov.y, totalDist: 7.4, alt0: 0.95, alt1: 2.2, weapon: 'samW', side: 'player', speed: 0.5, targetId: kirov.id, homing: true, dmgMul: 1, srcId: sam1?.id || 0, dir: -0.22 },
      { x: bx + 0.2, y: by - 2.3, tx: kirov.x, ty: kirov.y, totalDist: 6.2, alt0: 0.95, alt1: 2.2, weapon: 'samW', side: 'player', speed: 0.5, targetId: kirov.id, homing: true, dmgMul: 1, srcId: sam2?.id || 0, dir: 0.35 },
      { x: bx - 0.4, y: by - 0.5, tx: kirov.x, ty: kirov.y, totalDist: 6.5, alt0: 0.35, alt1: 2.2, weapon: 'aamissile', side: 'player', speed: 0.45, targetId: kirov.id, homing: true, dmgMul: 1, srcId: hunter?.id || 0, dir: 0.0 },
    );
    world.fx.push({ type: 'boom', weapon: 'samW', x: kirov.x - 0.7, y: kirov.y + 0.2, alt: 2.2, r: 0.85, ttl: 12, max: 12 });
    world.airStrikes.push(
      { kind: 'airstrike', side: 'enemy', x: bx - 0.8, y: by + 2.8, delay: 14, maxDelay: 28, splash: 2.4, dmg: 145 },
      { kind: 'airstrike', side: 'enemy', x: bx + 1.2, y: by + 1.8, delay: 20, maxDelay: 32, splash: 2.4, dmg: 145 },
    );
    world.wildfires.push({ tx: Math.floor(bx + 6), ty: Math.floor(by - 5), ttl: 240 }, { tx: Math.floor(bx + 7), ty: Math.floor(by - 5), ttl: 240 });
    renderer.cam.x = bx - 0.4; renderer.cam.y = by + 0.4;
    renderer.cam.dist = 20.0;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 8; i++) {
      // 微推进导弹留出清晰雪白高空拉烟弧线
      for (const p of world.projectiles) {
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
        if (d > 0.7) { p.x += (dx / d) * 0.24; p.y += (dy / d) * 0.24; }
      }
      renderer.animDt = 0.05;
      renderer.render();
    }
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #37 修理厂全息焊修光束 + 精炼厂卸矿熔金涌动 + 建筑 3D 生产进度浮条 (∞ 循环/队列) + 左下角悬停侦察卡片 (#hoverCard)
  { name: 'gameplay-diegetic-hover-v37', url: '?ff&map=plains&quality=medium&seed=7371', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x + 8 : 34, by = yard ? yard.y : 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    world.addBuilding('player', 'npower', Math.floor(bx - 7), Math.floor(by - 4));
    const fac = world.addBuilding('player', 'factory', Math.floor(bx - 4), Math.floor(by - 2));
    const bar = world.addBuilding('player', 'barracks', Math.floor(bx - 6), Math.floor(by + 2));
    const rep = world.addBuilding('player', 'repair', Math.floor(bx + 1), Math.floor(by + 2));
    const ref = world.addBuilding('player', 'refinery', Math.floor(bx + 2), Math.floor(by - 3));
    if (fac) { fac.repeatLoop = true; fac.queue = ['cheetah', 'cheetah', 'cheetah']; fac.progress = 310; }
    if (bar) { bar.queue = ['rocket', 'rifle']; bar.progress = 140; }
    const woundedTank = world.addUnit('player', 'cheetah', rep.x + 1.8, rep.y + 0.4);
    if (woundedTank) { woundedTank.hp = woundedTank.maxHp * 0.56; woundedTank.dir = -2.4; }
    const harv = world.addUnit('player', 'harvester', ref.x + 1.9, ref.y + 0.5);
    if (harv) { harv.load = 650; harv.dir = -2.7; }
    const enemyApoc = world.addUnit('enemy', 'apoc', bx + 5.8, by + 1.2);
    if (enemyApoc) { enemyApoc.hp = enemyApoc.maxHp * 0.68; enemyApoc.kills = 5; enemyApoc.level = 1; enemyApoc.dir = Math.PI; }
    // 悬停敌方天启重坦 → 触发左下角非侵入式战术侦察卡片 (#hoverCard)
    game.hoverId = enemyApoc?.id ?? null;
    if (woundedTank) game.selection = new Set([woundedTank.id]);
    // 同步注入修理厂焊修光束 + 精炼厂卸矿熔金流光 + 飘字入账
    world.fx.push(
      { type: 'repair', side: 'player', x: woundedTank.x, y: woundedTank.y, x1: rep.x, y1: rep.y, ttl: 9, max: 9 },
      { type: 'oreDeposit', side: 'player', x: ref.x, y: ref.y, hx: harv.x, hy: harv.y, gain: 700, ttl: 15, max: 16 },
      { type: 'text', text: '+$700', color: '#ffd866', x: ref.x, y: ref.y - 0.8, ttl: 68, max: 80 },
    );
    renderer.cam.x = bx + 0.8; renderer.cam.y = by + 0.4;
    renderer.cam.dist = 19.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.04; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #38 经典红警全局超级武器倒计时条 (#swTimers) + 战略油井抽油机/阵营控制环/金波收益 + 野战医院 6 格医疗波 + 科技卫星站小地图图标
  { name: 'gameplay-sw-landmarks-v38', url: '?ff&map=plains&quality=medium&seed=7381', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const bx = 46, by = 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    // 双方同时解锁超级武器 → 左上角亮起经典红警双边倒计时条（蓝军天基离子炮就绪 + 红军战术核导弹 00:12 脉冲红警！）
    world.upgrades.player.owned.add('super');
    world.upgrades.enemy.owned.add('super');
    world.superCd.player = 0;
    world.superCd.enemy = 12 * 30;
    const derrick = world.addBuilding('player', 'derrick', bx - 4, by - 2);
    const hosp = world.addBuilding('player', 'hospital', bx + 2, by + 1);
    const uplink = world.addBuilding('player', 'uplink', bx - 3, by + 4);
    const neutDerrick = world.addBuilding('neutral', 'derrick', bx + 6, by - 3);
    const r1 = world.addUnit('player', 'rifle', hosp.x - 1.9, hosp.y + 1.2);
    const r2 = world.addUnit('player', 'rocket', hosp.x + 2.0, hosp.y + 1.1);
    const tank = world.addUnit('player', 'cheetah', bx - 0.5, by + 0.2);
    if (r1) r1.hp = r1.maxHp * 0.65;
    if (r2) r2.hp = r2.maxHp * 0.58;
    if (tank) { tank.dir = -0.25; game.selection = new Set([tank.id]); }
    // 同步触发油井收益金波 + 野战医院 6 格翠绿医疗脉冲波 + 步兵急救光环
    world.fx.push(
      { type: 'landmarkPulse', kind: 'derrick', side: 'player', x: derrick.x, y: derrick.y, r: 2.8, ttl: 14, max: 20 },
      { type: 'text', text: '🛢 +$75', color: '#ffd866', x: derrick.x, y: derrick.y - 0.9, ttl: 70, max: 80 },
      { type: 'landmarkPulse', kind: 'hospital', side: 'player', x: hosp.x, y: hosp.y, r: 5.5, ttl: 15, max: 24 },
      { type: 'healPulse', x: r1.x, y: r1.y, ttl: 12, max: 14 },
      { type: 'healPulse', x: r2.x, y: r2.y, ttl: 12, max: 14 },
    );
    renderer.cam.x = bx + 0.4; renderer.cam.y = by + 0.6;
    renderer.cam.dist = 20.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #39 补给箱 3D 金色全息空投天柱 + 外扩波环 + 左中侧实时可点击战地编年简报栏 (#battleTicker)
  { name: 'gameplay-ticker-crate-v39', url: '?ff&map=plains&tod=dusk&quality=medium&seed=7391', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const bx = 46, by = 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    world.tickCount = 195 * 30; // 03:15 实战时刻
    // 2 只战术补给箱（1 只已落地闪耀金色全息天柱，1 只正撑降落伞空投下降）
    world.crates.push(
      { id: 901, x: bx - 1.8, y: by + 3.6, drop: 0, maxDrop: 36, ttl: 900 },
      { id: 902, x: bx + 4.2, y: by - 1.2, drop: 14, maxDrop: 36, ttl: 900 },
    );
    const t1 = world.addUnit('player', 'cheetah', bx - 3.6, by + 1.8);
    const t2 = world.addUnit('player', 'prism', bx - 4.4, by - 0.4);
    const foe = world.addUnit('enemy', 'tyrant', bx + 4.8, by + 2.2);
    if (t1) { t1.dir = -0.35; t1.level = 2; }
    if (t2) { t2.dir = 0.25; }
    if (foe) { foe.dir = Math.PI - 0.3; }
    if (t1 && t2) game.selection = new Set([t1.id, t2.id]);
    // 注入 3 条近期可点击战地编年简报
    world.chronicle.push(
      { tick: world.tickCount - 180, clock: '03:09', kind: 'capture', zh: '成功占领战略油井（启采奖金 +$500）！', en: 'Captured strategic Oil Derrick (+$500 bonus)!', x: bx - 4, y: by - 2 },
      { tick: world.tickCount - 90, clock: '03:12', kind: 'ace', zh: '陆沉舟中尉（猎豹II主战坦克）晋升 Lv3 战区王牌！', en: 'Lt. Chen promoted to Lv3 Theater Ace!', x: bx - 3.6, y: by + 1.8 },
      { tick: world.tickCount - 15, clock: '03:14', kind: 'crate', zh: '战术补给箱空投至中场（×2），速派部队抢夺！', en: 'Tactical supply crate drop inbound (×2) — race to secure it!', x: bx - 0.8, y: by + 0.6 },
    );
    renderer.cam.x = bx + 0.4; renderer.cam.y = by + 0.4;
    renderer.cam.dist = 19.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #40A 光学潜伏识别环 (伪装树幻影坦克/狙击手) + 选中老兵 XP 晋升金条 + 悬停光学隐形状态标签
  { name: 'gameplay-stealth-xp-v40', url: '?ff&map=plains&quality=medium&seed=7401', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const bx = 42, by = 48;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.fog.fill(2); world.fogVersion++;
    const mirage1 = world.addUnit('player', 'mirage', bx - 2.2, by + 0.5);
    const mirage2 = world.addUnit('player', 'mirage', bx + 0.4, by - 1.8);
    const sniper = world.addUnit('player', 'sniper', bx - 0.6, by + 2.4);
    const foe = world.addUnit('enemy', 'tyrant', bx + 4.8, by + 0.2);
    if (mirage1) { mirage1.cloak = 0; mirage1.xp = 480; mirage1.level = 1; mirage1.kills = 4; mirage1.dir = -0.1; }
    if (mirage2) { mirage2.cloak = 0; mirage2.xp = 190; mirage2.level = 0; mirage2.dir = 0.35; }
    if (sniper) { sniper.cloak = 0; sniper.dir = -0.25; }
    if (foe) { foe.dir = Math.PI; }
    if (mirage1) game.selection = new Set([mirage1.id]);
    if (mirage2) game.hoverId = mirage2.id;
    renderer.cam.x = bx + 0.6; renderer.cam.y = by + 0.5;
    renderer.cam.dist = 17.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #40B 电竞级观战顶部双边实时战况对比播报条 (#casterBar) — 资金/现役军力/战果/在产产线与拔河占比条
  { name: 'gameplay-caster-bar-v40', url: '?ff&map=plains&quality=medium&seed=7402', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const bx = 46, by = 48;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const tx = Math.floor(bx + dx), ty = Math.floor(by + dy);
      if (world.inBounds(tx, ty)) world.tiles[world.idx(tx, ty)] = 0;
    }
    world.spectating = true;
    world.observing = true;
    world.fog.fill(2); world.fogVersion++;
    world.credits.player = 4250; world.credits.enemy = 3180;
    world.stats.player.killsValue = 12400; world.stats.enemy.killsValue = 9600;
    const facP = world.addBuilding('player', 'factory', bx - 7, by - 2);
    if (facP) { facP.queue = ['prism', 'cheetah']; facP.progress = 260; }
    const facE = world.addBuilding('enemy', 'factory', bx + 7, by + 2);
    if (facE) { facE.queue = ['apoc', 'kirov']; facE.progress = 340; }
    const b1 = world.addUnit('player', 'titan', bx - 2.6, by + 0.2);
    const b2 = world.addUnit('player', 'prism', bx - 3.6, by - 1.6);
    const b3 = world.addUnit('player', 'cheetah', bx - 2.8, by + 2.0);
    const r1 = world.addUnit('enemy', 'apoc', bx + 2.8, by + 0.4);
    const r2 = world.addUnit('enemy', 'tyrant', bx + 3.6, by - 1.4);
    if (b1) b1.dir = 0.05; if (b2) b2.dir = 0.25; if (b3) b3.dir = -0.25;
    if (r1) r1.dir = Math.PI; if (r2) r2.dir = Math.PI + 0.2;
    world.fx.push({ type: 'beam', weapon: 'prismW', vet: 2, side: 'player', x1: b2.x + 0.4, y1: b2.y, x2: r2.x - 0.3, y2: r2.y, alt1: 0.65, alt2: 0.55, color: '#9bff88', ttl: 10, max: 12 });
    renderer.cam.x = bx; renderer.cam.y = by;
    renderer.cam.dist = 20.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #41A 高清全息建造网格外廓 (syncBuildZone) + 3D 矿晶开采渐进缩减对比 + 3D 防御塔全息幽灵放置预览
  { name: 'gameplay-ore-grid-v41', url: '?ff&map=standard&quality=medium&seed=7411', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x : 18, by = yard ? yard.y : 48;
    world.fog.fill(2); world.fogVersion++;
    // 准备放置激光防御塔 → 亮起高清全息建造网格 + 发光外廓 + 3D 放置幽灵与绿色射程圈
    world.sides.player.placing = 'laser';
    game.mouseTile = { tx: Math.floor(bx + 4), ty: Math.floor(by - 2) };
    // 演示右侧矿区真实开采渐进缩减：一半矿晶采至 25% 残簇，边缘数格采空清场，远端保留 100% 满晶
    let minedN = 0;
    for (const rec of renderer.oreLookup || []) {
      const tx = rec.idx % world.w, ty = Math.floor(rec.idx / world.w);
      if (Math.hypot(tx - bx, ty - by) < 16) {
        if (minedN % 3 === 0) { world.ore[rec.idx] = 0; world.tiles[rec.idx] = 0; }
        else if (minedN % 3 === 1) { world.ore[rec.idx] = Math.round(rec.maxOre * 0.22); }
        minedN++;
      }
    }
    world.terrainVersion++;
    renderer.syncOreDepletion(true);
    renderer.cam.x = bx + 4.8; renderer.cam.y = by + 1.2;
    renderer.cam.dist = 20.5;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #41B 升级版 F1 指挥官手册：全套职业快捷键 + 武器护甲克制速查矩阵
  { name: 'ui-codex-help-v41', url: '?ff&map=standard&quality=medium&seed=7412', prepare: `(() => {
    const { ui, game } = window.__dbg;
    ui.update();
    document.getElementById('helpPanel')?.classList.remove('hidden');
    game.paused = true;
  })()`, wait: 2 },
  // PR #42 全局在产产线监视带 (#prodStrip) + 3D 采矿车金色晶矿抽取激光光束与地面熔金环
  { name: 'gameplay-prod-mining-v42', url: '?ff&map=standard&quality=medium&seed=7421', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x : 18, by = yard ? yard.y : 48;
    world.fog.fill(2); world.fogVersion++;
    // 补齐 4 大生产建筑并配置四线并发：建造厂就绪、兵营排队、车厂循环造兵、雷达科研，同时切换到载具页突出跨页监视价值
    const bar = world.addBuilding('player', 'barracks', Math.floor(bx + 4), Math.floor(by - 3));
    const fac = world.addBuilding('player', 'factory', Math.floor(bx + 4), Math.floor(by + 3));
    const rad = world.addBuilding('player', 'radar', Math.floor(bx - 3), Math.floor(by - 4));
    if (yard) { yard.queue = ['laser']; yard.progress = 9999; world.sides.player.placing = 'laser'; }
    if (bar) { bar.queue = ['rocket', 'rocket']; bar.progress = 42; }
    if (fac) { fac.queue = ['cheetah', 'prism', 'titan']; fac.progress = 72; fac.repeatLoop = true; }
    if (rad) { rad.queue = ['ap']; rad.progress = 110; }
    // 找到基地附近两处不同金矿格，布置 2 台采矿车各自正面精准抽取不同金晶簇（绝不光束重叠）
    const oreCandidates = [];
    for (const rec of renderer.oreLookup || []) {
      const tx = rec.idx % world.w, ty = Math.floor(rec.idx / world.w);
      if (world.ore[rec.idx] > 400) oreCandidates.push({ tx, ty, d: Math.hypot(tx - bx, ty - by) });
    }
    oreCandidates.sort((a, b) => a.d - b.d);
    const t1 = oreCandidates[0] || { tx: Math.floor(bx + 8), ty: Math.floor(by + 2) };
    const t2 = oreCandidates.find(c => Math.hypot(c.tx - t1.tx, c.ty - t1.ty) >= 2.6 && Math.hypot(c.tx - t1.tx, c.ty - t1.ty) <= 4.2)
      || { tx: t1.tx + 2, ty: t1.ty + 2 };
    const ox1 = t1.tx + 0.5, oy1 = t1.ty + 0.5;
    const ox2 = t2.tx + 0.5, oy2 = t2.ty + 0.5;
    const h1 = world.unitsOf('player').find(u => u.type === 'harvester') || world.addUnit('player', 'harvester', ox1 - 1.0, oy1 - 0.15);
    h1.x = ox1 - 1.02; h1.y = oy1 - 0.15; h1.dir = Math.atan2(oy1 - h1.y, ox1 - h1.x); h1.load = 340;
    h1.harvest = { state: 'loading', tx: t1.tx, ty: t1.ty };
    const h2 = world.addUnit('player', 'harvester', ox2 - 0.85, oy2 + 0.65);
    h2.dir = Math.atan2(oy2 - h2.y, ox2 - h2.x); h2.load = 210;
    h2.harvest = { state: 'loading', tx: t2.tx, ty: t2.ty };
    ui.setTab('vehicles');
    game.selection = new Set([h1.id]);
    renderer.cam.x = (ox1 + ox2) * 0.5 - 0.3; renderer.cam.y = (oy1 + oy2) * 0.5 + 0.1;
    renderer.cam.dist = 13.4;
    renderer.cam.yaw = 0.45;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 6; i++) { renderer.animDt = 0.06; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #43 建筑自修 3D 金翠扳手浮标 + 集火目标 3D 猩红四翼锁敌框 + 小地图 Alt+1..4 书签图钉与选中高亮
  { name: 'gameplay-target-lock-repair-v43', url: '?ff&map=standard&quality=medium&seed=7431', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x : 18, by = yard ? yard.y : 48;
    world.fog.fill(2); world.fogVersion++;
    // 1) 前线激光塔与建造厂受损并开启按 R 自修 → 头顶悬浮经典红警 3D 金翠扳手浮标 + 焊花
    if (yard) { yard.hp = Math.round(yard.maxHp * 0.66); yard.repairSelf = true; }
    const tower = world.addBuilding('player', 'laser', Math.floor(bx + 5), Math.floor(by - 2));
    if (tower) { tower.hp = Math.round(tower.maxHp * 0.52); tower.repairSelf = true; }
    // 2) 我方精锐装甲群选中并右键集火来袭天启重坦 & 暴君坦克 → 敌军脚下亮起 3D 猩红四翼旋转锁敌准星框
    const p1 = world.addUnit('player', 'prism', bx + 6.2, by + 1.4);
    const p2 = world.addUnit('player', 'titan', bx + 5.2, by + 3.4);
    const p3 = world.addUnit('player', 'cheetah', bx + 7.2, by + 3.8);
    const foeApoc = world.addUnit('enemy', 'apoc', bx + 11.8, by + 0.6);
    foeApoc.hp = Math.round(foeApoc.maxHp * 0.72); foeApoc.dir = Math.PI - 0.15;
    const foeTyrant = world.addUnit('enemy', 'tyrant', bx + 11.0, by + 3.6);
    foeTyrant.hp = Math.round(foeTyrant.maxHp * 0.80); foeTyrant.dir = Math.PI + 0.12;
    p1.dir = Math.atan2(foeApoc.y - p1.y, foeApoc.x - p1.x);
    p2.dir = Math.atan2(foeApoc.y - p2.y, foeApoc.x - p2.x);
    p3.dir = Math.atan2(foeTyrant.y - p3.y, foeTyrant.x - p3.x);
    p1.order = { type: 'attack', targetId: foeApoc.id };
    p2.order = { type: 'attack', targetId: foeApoc.id };
    p3.order = { type: 'attack', targetId: foeTyrant.id };
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: p1.x, y1: p1.y, x2: foeApoc.x, y2: foeApoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    // 3) 写入 3 个 Alt+1..3 镜头书签并在小地图展示金色编号图钉 + 选中单位亮白青环
    game.camBookmarks = { '1': { x: bx, y: by }, '2': { x: 48, y: 48 }, '3': { x: 76, y: 24 } };
    game.selection = new Set([p1.id, p2.id, p3.id]);
    renderer.cam.x = bx + 6.6; renderer.cam.y = by + 1.4;
    renderer.cam.dist = 16.2;
    renderer.cam.yaw = 0.38;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 3; i++) { renderer.animDt = 0.06; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #44A 商业级超武轨道瞄准标尺 (3D 天顶指引柱+旋转象限括弧) + 顶部 #aimBanner 实时锁定计数 + 小地图半径映射
  { name: 'gameplay-super-aim-v44', url: '?ff&map=standard&quality=medium&seed=7441', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const foeYard = world.buildingsOf('enemy')[0];
    const ex = foeYard ? foeYard.x : 76, ey = foeYard ? foeYard.y : 22;
    world.fog.fill(2); world.fogVersion++;
    world.upgrades.player.owned.add('super');
    world.superCd.player = 0;
    // 敌方基地前沿部署重装装甲群，将离子炮瞄准标尺精准罩在敌阵中央
    world.addUnit('enemy', 'apoc', ex - 2.6, ey + 2.4);
    world.addUnit('enemy', 'tyrant', ex + 2.1, ey + 2.8);
    world.addUnit('enemy', 'tyrant', ex - 0.4, ey + 3.6);
    world.addUnit('enemy', 'mlrs', ex + 3.2, ey + 0.6);
    game.superTargeting = true;
    game.mouseTile = { tx: Math.floor(ex), ty: Math.floor(ey + 2) };
    renderer.cam.x = ex; renderer.cam.y = ey + 2.2;
    renderer.cam.dist = 23.0;
    renderer.cam.yaw = 0.40;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 3; i++) { renderer.animDt = 0.06; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #44B F4 精导空袭 3D 航向打击走廊标尺 + 顶部火控锁定横幅 + 小地图覆盖半径预览
  { name: 'gameplay-power-aim-v44', url: '?ff&map=standard&quality=medium&seed=7442', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const cx = 56, cy = 44;
    world.fog.fill(2); world.fogVersion++;
    world.powerCd.player.airstrike = 0;
    world.addUnit('enemy', 'apoc', cx - 0.9, cy - 0.4);
    world.addUnit('enemy', 'tyrant', cx + 1.2, cy + 0.7);
    world.addUnit('enemy', 'mlrs', cx + 0.5, cy - 1.5);
    world.addUnit('enemy', 'rocket', cx - 1.3, cy + 1.1);
    game.powerTarget = 'airstrike';
    game.mouseTile = { tx: cx, ty: cy };
    renderer.cam.x = cx; renderer.cam.y = cy;
    renderer.cam.dist = 16.5;
    renderer.cam.yaw = 0.42;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 3; i++) { renderer.animDt = 0.06; renderer.render(); }
  })()`, wait: 1 },
  // PR #45 多建筑并行 3D 集结旗杆信标（翠绿行军集结 + 橙红攻击集结 + 贴地抛物弧线）+ 顶栏电网实时遥测浮卡
  { name: 'gameplay-rally-telemetry-v45', url: '?ff&map=standard&quality=medium&seed=7451', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const yard = world.buildingsOf('player')[0];
    const bx = yard ? yard.x : 18, by = yard ? yard.y : 48;
    world.fog.fill(2); world.fogVersion++;
    world.addBuilding('player', 'power', Math.floor(bx - 3), Math.floor(by - 4));
    world.addBuilding('player', 'laser', Math.floor(bx + 4), Math.floor(by - 4));
    const bar = world.addBuilding('player', 'barracks', Math.floor(bx + 4), Math.floor(by + 1));
    const fac = world.addBuilding('player', 'factory', Math.floor(bx + 2), Math.floor(by + 5));
    world.tick();
    if (bar) { bar.rally = { x: bx + 11.4, y: by - 1.2, attackMove: false }; bar.queue = ['rocket', 'rifle']; bar.progress = 38; }
    if (fac) { fac.rally = { x: bx + 12.6, y: by + 4.4, attackMove: true }; fac.queue = ['cheetah', 'prism']; fac.progress = 64; fac.repeatLoop = true; }
    // 同时添加巡逻青色与特种金色语义确认信标
    game.markers.push({ x: bx + 9.4, y: by - 3.0, type: 'patrol', ttl: 20, max: 30 });
    game.markers.push({ x: bx + 8.6, y: by + 2.0, type: 'special', ttl: 20, max: 30 });
    game.selection = new Set([bar?.id, fac?.id].filter(Boolean));
    renderer.cam.x = bx + 7.2; renderer.cam.y = by + 1.5;
    renderer.cam.dist = 17.5;
    renderer.cam.yaw = 0.40;
    renderer.snapCamera();
    ui.update();
    // 触发顶栏电力条实时遥测悬停浮卡展示
    const pw = document.getElementById('powerWrap');
    if (pw) {
      const r = pw.getBoundingClientRect();
      pw.onmouseenter?.({ clientX: Math.round(r.left + 20), clientY: Math.round(r.bottom + 8) });
    }
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 3; i++) { renderer.animDt = 0.06; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #46 质变升级 A/B 对照实景：暮色重装决战（双层泛光 + CAS 锐化 + 屏幕冲击波畸变 + 暮色 HDR 环境反射 + GLB 混合模型 + 泰坦接地）
  { name: 'gameplay-leap-showcase-v46', url: '?ff&map=standard&tod=dusk&quality=medium&seed=7461', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const cx = 48, cy = 48;
    world.fog.fill(2); world.fogVersion++;
    const titan = world.addUnit('player', 'titan', cx - 3.6, cy + 1.2);
    const prism = world.addUnit('player', 'prism', cx - 2.6, cy - 1.5);
    const cheetah = world.addUnit('player', 'cheetah', cx - 1.6, cy + 2.5);
    const apoc = world.addUnit('enemy', 'apoc', cx + 3.4, cy - 0.3);
    const tyrant = world.addUnit('enemy', 'tyrant', cx + 2.6, cy + 2.2);
    const kirov = world.addUnit('enemy', 'kirov', cx + 4.4, cy - 2.6);
    titan.shield = 250; titan.hp = titan.maxHp * 0.88;
    apoc.hp = apoc.maxHp * 0.64; tyrant.hp = tyrant.maxHp * 0.74;
    titan.dir = -0.15; prism.dir = 0.18; cheetah.dir = -0.35;
    apoc.dir = Math.PI + 0.12; tyrant.dir = Math.PI - 0.14; kirov.dir = Math.PI + 0.25;
    titan.order = { type: 'attack', targetId: apoc.id };
    prism.order = { type: 'attack', targetId: apoc.id };
    // 强火光交锋 + 燃料堆连环爆轰（新版将触发屏幕空间径向冲击波色散 + 双层 HDR 泛光）
    world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: prism.x, y1: prism.y, x2: apoc.x, y2: apoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    world.fx.push({ type: 'beam', weapon: 'railW', side: 'player', x1: titan.x, y1: titan.y, x2: apoc.x, y2: apoc.y, color: '#8ef8ff', ttl: 10, max: 10 });
    world.fx.push({ type: 'fuelBlast', x: cx + 1.2, y: cy + 0.4, r: 3.4, side: 'player', chain: true, ttl: 18, max: 18 });
    world.fx.push({ type: 'boom', x: cx + 1.2, y: cy + 0.4, r: 2.2, ttl: 16, max: 18, shake: 0.7 });
    game.selection = new Set([titan.id, prism.id, cheetah.id]);
    renderer.cam.x = cx + 0.3; renderer.cam.y = cy + 0.2;
    renderer.cam.dist = 15.2;
    renderer.cam.yaw = 0.44;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 3; i++) { renderer.animDt = 0.05; renderer.render(); }
    renderer.postfx?.update?.(0.14);
    renderer.render();
    game.paused = true;
  })()`, wait: 2 },
  // PR #46B 真实二进制 .glb 混合资产管线暮色近景展示：盟军/红军八席阵营涂装光棱坦克 (.glb) + 占领态油井 (.glb 摇臂抽油机) + 接地泰坦六边力场 + 3D 体积黑体火球
  { name: 'gameplay-glb-hybrid-v46', url: '?ff&map=plains&tod=dusk&quality=medium&seed=7462', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const cx = 44, cy = 48;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const tx = Math.floor(cx + dx), ty = Math.floor(cy + dy);
      if (world.inBounds(tx, ty)) { world.tiles[world.idx(tx, ty)] = 0; world.ore[world.idx(tx, ty)] = 0; }
    }
    world.fog.fill(2); world.fogVersion++;
    const derrick = world.addBuilding('player', 'derrick', cx - 1, cy - 4);
    const pBlue = world.addUnit('player', 'prism', cx - 1.4, cy + 1.4);
    const pBlue2 = world.addUnit('player', 'prism', cx - 3.6, cy + 2.2);
    const titan = world.addUnit('player', 'titan', cx - 3.6, cy - 1.2);
    const pRed = world.addUnit('enemy', 'prism', cx + 3.2, cy + 0.6);
    const apoc = world.addUnit('enemy', 'apoc', cx + 4.4, cy - 1.6);
    if (titan) { titan.shield = 250; titan.dir = -0.1; }
    if (pBlue) pBlue.dir = -0.18;
    if (pBlue2) pBlue2.dir = -0.25;
    if (pRed) pRed.dir = Math.PI + 0.16;
    if (apoc) apoc.dir = Math.PI - 0.1;
    if (pBlue && pRed) {
      world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: pBlue.x + 0.5, y1: pBlue.y, x2: pRed.x - 0.4, y2: pRed.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
      world.fx.push({ type: 'fuelBlast', x: cx + 1.8, y: cy - 0.6, r: 3.4, side: 'player', chain: true, ttl: 18, max: 18 });
    }
    game.selection = new Set([pBlue?.id, pBlue2?.id, titan?.id].filter(Boolean));
    renderer.cam.x = cx + 0.4; renderer.cam.y = cy - 0.2;
    renderer.cam.dist = 13.4;
    renderer.cam.yaw = 0.48;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    renderer.postfx?.update?.(0.12);
    renderer.render();
    // 验证实时上屏实体的 .glb 资产加载标记
    const glbEntities = [derrick, pBlue, pBlue2, pRed].filter(e => e && renderer.meshMap.get(e.id)?.group?.userData?.glbAsset);
    if (glbEntities.length < 4) {
      window.__errors = window.__errors || [];
      window.__errors.push('GLB_NOT_ACTIVE: expected 4 live GLB entities, got ' + glbEntities.length);
    }
    game.paused = true;
  })()`, wait: 2 },
  // PR #47A 三核灵魂实机：Boss 二阶段地面红圈蓄力预警 + 0.25x 战术子弹时间框 + 顶栏动态防空反制胶囊 + 智能意图光标 + 破甲悬停卡
  { name: 'gameplay-combat-ux-v47', url: '?ff&map=plains&tod=dusk&quality=medium&seed=7471', prepare: `(() => {
    const { world, ui, game, renderer, minimap, input } = window.__dbg;
    const cx = 44, cy = 48;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const tx = Math.floor(cx + dx), ty = Math.floor(cy + dy);
      if (world.inBounds(tx, ty)) { world.tiles[world.idx(tx, ty)] = 0; world.ore[world.idx(tx, ty)] = 0; }
    }
    world.fog.fill(2); world.fogVersion++;
    const yard = world.buildingsOf('player')[0];
    if (yard) world.addBuilding('player', 'factory', Math.floor(yard.x + 4), Math.floor(yard.y));
    const prism = world.addUnit('player', 'prism', cx - 3.0, cy + 1.2);
    const cheetah = world.addUnit('player', 'cheetah', cx - 3.6, cy - 1.2);
    if (cheetah) cheetah.hp = Math.round(cheetah.maxHp * 0.34);
    const bossApoc = world.addUnit('enemy', 'apoc', cx + 2.6, cy + 0.2);
    const kirov = world.addUnit('enemy', 'kirov', cx + 4.8, cy - 2.4);
    if (bossApoc) {
      bossApoc.isBoss = true;
      bossApoc.bossPhase = 2;
      bossApoc.maxShield = 180;
      bossApoc.shield = 165;
      bossApoc.shred = 3;
      bossApoc.shredT = 120;
      bossApoc.hp = Math.round(bossApoc.maxHp * 0.44);
      bossApoc.dir = Math.PI;
      bossApoc.telegraph = { kind: 'apocSalvo', x: cx - 1.0, y: cy + 0.6, r: 3.2, ttl: 24, max: 54, dmg: 120, dtype: 'shell' };
    }
    if (prism && bossApoc) {
      prism.dir = -0.15;
      world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: prism.x + 0.5, y1: prism.y, x2: bossApoc.x - 0.5, y2: bossApoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    }
    game.selection = new Set([prism?.id, cheetah?.id].filter(Boolean));
    game.hoverId = bossApoc?.id ?? null;
    game.tacticalSlow = true;
    document.body.classList.add('tactical-slow');
    renderer.cam.x = cx + 0.4; renderer.cam.y = cy + 0.1;
    renderer.cam.dist = 14.8;
    renderer.cam.yaw = 0.45;
    renderer.snapCamera();
    // 展示上下文智能意图光标（集火打断 Boss 蓄力！）
    if (input?._syncSmartIntentDom) {
      input._syncSmartIntentDom({
        kind: 'interrupt', cursor: 'attack', tone: 'cyan', icon: '⚡',
        label: '集火 / EMP 打断蓄力!', sub: '瘫痪可打断大招并附加破甲×2',
      }, 680, 415);
    }
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #47B 故事核实机：跨幕王牌连队空降 + 沃尔科夫记忆反制电台 + 仁帅/铁腕双路线交互抉择窗
  { name: 'gameplay-story-carry-v47', url: '?ff&map=river&tod=dusk&quality=medium&seed=7472', prepare: `(() => {
    const { world, ui, game, renderer, minimap, drama } = window.__dbg;
    const cx = 24, cy = 54;
    world.fog.fill(2); world.fogVersion++;
    const ace = world.addUnit('player', 'prism', cx - 1.5, cy + 0.8);
    if (ace) {
      ace.carriedVeteran = true;
      ace.missionsServed = 3;
      ace.kills = 11;
      ace.customPersona = { zh: '陆沉舟中尉', en: 'Lt. Chen', bioZh: '曾守卫河谷双桥三天三夜，从不抛弃侧翼战友。', bioEn: 'Held twin bridges 72h.', portrait: 'armor' };
      world.addXp(ace, 680);
      ace.dir = -0.5;
    }
    const titan = world.addUnit('player', 'titan', cx + 1.8, cy + 1.4);
    if (titan) { titan.shield = 250; titan.dir = -0.6; }
    game.selection = new Set([ace?.id, titan?.id].filter(Boolean));
    // 触发仁帅 vs 铁腕双路线互动抉择 + 沃尔科夫记忆点名全息电台
    world.rewards.pendingChoice = {
      title: '✦ 第 I 幕高潮 · 河谷路线抉择',
      subtitle: '保桥护民（仁帅）或铁拳强破（铁腕）将跨幕改变后续增援与双线结局',
      options: [
        { id: 'guardian_shield', doctrine: 'guardian', tag: '🛡 仁帅 · 保桥护民', name: '护桥光棱与抢修组', nameEn: 'Guardian · Preserve Bridges', desc: '空降老兵光棱 + 焊修工程师 + 全军 35% 急救 + $600（仁帅路线 +1）', tone: 'cyan' },
        { id: 'iron_barrage', doctrine: 'iron', tag: '⚔ 铁腕 · 铁拳碾压', name: '强攻泰坦与全军狂热', nameEn: 'Iron · Scorched Breakthrough', desc: '轨道空降老兵泰坦 + 全军 14s 超频狂热 + 超武 -25s（铁腕路线 +1）', tone: 'amber' },
        { id: 'drop_prism', tag: '光棱破甲', name: '空投双老兵光棱', nameEn: 'Twin Veteran Prisms', desc: '前线再空降 2 台老兵光棱坦克，撕碎敌方重甲与塔群', tone: 'gold' },
      ],
    };
    drama?.showEva?.({
      speaker: 'hero_soviet',
      callsign: '沃尔科夫元帅 · 宿敌加密频段',
      tone: 'danger',
      title: '沃尔科夫 · 宿敌档案锁定',
      text: '又是那个叫「陆沉舟中尉」的漏网王牌？我的近卫反制编队已就位，今天就把你们的连队一起埋在河谷！',
    }, 10);
    renderer.cam.x = cx; renderer.cam.y = cy;
    renderer.cam.dist = 15.2;
    renderer.cam.yaw = 0.42;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #48A 大厅「战役连队档案」：展示仁帅跨幕路线增益、已通关卡 ✓ 标记与存活王牌老兵连队名册
  { name: 'lobby-campaign-dossier-v48', url: '?seed=4801', prepare: `(() => {
    localStorage.setItem('future-war-campaign-story-v1', JSON.stringify({
      version: 1,
      doctrine: 'guardian',
      guardianPts: 2,
      ironPts: 0,
      lastWinStyle: 'prism',
      completedMissions: ['first_contact', 'bridge_hold'],
      choices: {},
      veterans: [
        { callsignZh: '陆沉舟中尉', callsignEn: 'Lt. Lu Chenzhou', type: 'prism', portrait: 'armor', level: 2, xp: 700, kills: 14, missionsServed: 3 },
        { callsignZh: '林若岚少尉', callsignEn: 'Ens. Lin Ruolan', type: 'titan', portrait: 'hero_ally', level: 1, xp: 340, kills: 8, missionsServed: 2 },
      ],
      memorial: [{ callsignZh: '赵烈班长', callsignEn: 'Sgt. Zhao Lie', unitType: 'flamer', kills: 6, missionId: 'bridge_hold' }],
    }));
    document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
    document.querySelector('.mission-btn[data-mission="obsidian_core"]')?.click();
  })()`, wait: 5 },
  // PR #48B 3D 战场状态可读性大跃升：Boss 二阶段红环 + 头顶 ☠P2/🔥×3/▼压制/★T3 实时微章 + 红圈 3D 倒计时标签 + 破甲爆裂飘字
  { name: 'gameplay-v48-combat-readability', url: '?ff&map=standard&tod=dusk&quality=medium&seed=7482', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const cx = 42, cy = 48;
    world.fog.fill(2); world.fogVersion++;
    const acePrism = world.addUnit('player', 'prism', cx - 3.2, cy + 0.8);
    if (acePrism) {
      acePrism.carriedVeteran = true;
      acePrism.missionsServed = 3;
      acePrism.kills = 14;
      acePrism.level = 2;
      acePrism.xp = 680;
      acePrism.customPersona = { zh: '陆沉舟中尉', en: 'Lt. Lu', bioZh: '王牌光棱车长', bioEn: 'Ace Prism', portrait: 'armor' };
      acePrism.dir = -0.15;
    }
    const pinnedRifle = world.addUnit('player', 'rifle', cx - 1.2, cy + 2.3);
    if (pinnedRifle) { pinnedRifle.suppressed = 85; pinnedRifle.hp = Math.round(pinnedRifle.maxHp * 0.65); pinnedRifle.dir = -0.2; }
    const bossApoc = world.addUnit('enemy', 'apoc', cx + 2.6, cy - 0.1);
    if (bossApoc) {
      bossApoc.isBoss = true;
      bossApoc.bossPhase = 2;
      bossApoc.maxShield = 180;
      bossApoc.shield = 140;
      bossApoc.shred = 3;
      bossApoc.shredT = 120;
      bossApoc.hp = Math.round(bossApoc.maxHp * 0.42);
      bossApoc.dir = Math.PI;
      bossApoc.telegraph = { kind: 'apocSalvo', x: cx - 0.9, y: cy + 0.7, r: 3.1, ttl: 33, max: 54, dmg: 120, dtype: 'shell', labelZh: '聚变齐射蓄力', labelEn: 'FUSION SALVO' };
    }
    if (acePrism && bossApoc) {
      world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: acePrism.x + 0.5, y1: acePrism.y, x2: bossApoc.x - 0.5, y2: bossApoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
      world.fx.push({ type: 'shatterCrit', x: bossApoc.x, y: bossApoc.y, dir: 0, ttl: 14, max: 16 });
    }
    game.selection = new Set([acePrism?.id, pinnedRifle?.id].filter(Boolean));
    renderer.cam.x = cx + 0.3; renderer.cam.y = cy + 0.3;
    renderer.cam.dist = 14.2;
    renderer.cam.yaw = 0.42;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #49 左侧英雄与跨幕王牌快选栏（含危急一键撤修按钮 + 破甲/大招微标）+ 战术雷达 Boss 红圈/二阶段环/王牌金菱
  { name: 'gameplay-ace-radar-v49', url: '?ff&map=river&tod=dawn&quality=medium&seed=7491', prepare: `(() => {
    const { world, ui, game, renderer, minimap, drama } = window.__dbg;
    const cx = 24, cy = 54;
    world.fog.fill(2); world.fogVersion++;
    const carryPrism = world.addUnit('player', 'prism', cx - 2.6, cy + 0.8);
    if (carryPrism) {
      carryPrism.carriedVeteran = true;
      carryPrism.missionsServed = 3;
      carryPrism.level = 2;
      carryPrism.xp = 700;
      carryPrism.kills = 14;
      carryPrism.customPersona = { zh: '陆沉舟中尉', en: 'Lt. Lu', portrait: 'armor' };
      carryPrism.dir = -0.35;
    }
    const carryTitan = world.addUnit('player', 'titan', cx - 0.6, cy + 2.2);
    if (carryTitan) {
      carryTitan.carriedVeteran = true;
      carryTitan.missionsServed = 2;
      carryTitan.level = 1;
      carryTitan.xp = 320;
      carryTitan.kills = 9;
      carryTitan.hp = Math.round(carryTitan.maxHp * 0.34);
      carryTitan.shield = 60;
      carryTitan.shred = 2;
      carryTitan.shredT = 110;
      carryTitan.skillCd = 0;
      carryTitan.customPersona = { zh: '林若岚少尉', en: 'Ens. Lin', portrait: 'hero_ally' };
      carryTitan.dir = -0.45;
    }
    const vanguard = world.addUnit('player', 'vanguard', cx + 1.8, cy + 1.4);
    if (vanguard) {
      vanguard.kills = 6;
      vanguard.skillCd = 0;
      vanguard.dir = -0.55;
    }
    const bossApoc = world.addUnit('enemy', 'apoc', cx + 2.8, cy - 3.6);
    if (bossApoc) {
      bossApoc.isBoss = true;
      bossApoc.bossPhase = 2;
      bossApoc.maxShield = 180;
      bossApoc.shield = 155;
      bossApoc.shred = 2;
      bossApoc.shredT = 100;
      bossApoc.hp = Math.round(bossApoc.maxHp * 0.45);
      bossApoc.dir = Math.PI * 0.7;
      bossApoc.telegraph = { kind: 'apocSalvo', x: cx - 0.4, y: cy + 1.6, r: 3.0, ttl: 34, max: 54, dmg: 110, dtype: 'shell', labelZh: '聚变齐射蓄力', labelEn: 'FUSION SALVO' };
    }
    drama?.setObjective?.('第 I 幕', '晨雾桥头', 2, 3, '守住河谷双桥，击溃沃尔科夫近卫天启！', '支线：占领河谷中立补给站（+$1,200）', false);
    game.selection = new Set([carryPrism?.id].filter(Boolean));
    renderer.cam.x = cx + 0.3; renderer.cam.y = cy - 0.2;
    renderer.cam.dist = 15.2;
    renderer.cam.yaw = 0.42;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #50A 顶置电影级 Boss 旗舰血条 + 实时蓄力打断读条 + 一键 EMP 打断按钮实机验收
  { name: 'gameplay-bossbar-v50', url: '?ff&map=standard&tod=dusk&quality=medium&seed=7501', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    const cx = 42, cy = 48;
    world.fog.fill(2); world.fogVersion++;
    world.powerCd.player.emp = 0;
    const acePrism = world.addUnit('player', 'prism', cx - 3.0, cy + 1.0);
    if (acePrism) {
      acePrism.carriedVeteran = true; acePrism.missionsServed = 3; acePrism.level = 2; acePrism.xp = 700; acePrism.kills = 15;
      acePrism.customPersona = { zh: '陆沉舟中尉', en: 'Lt. Lu', portrait: 'armor' };
      acePrism.dir = -0.15;
    }
    const bossApoc = world.addUnit('enemy', 'apoc', cx + 2.6, cy - 0.2);
    if (bossApoc) {
      bossApoc.isBoss = true;
      bossApoc.bossPhase = 2;
      bossApoc.maxShield = 180;
      bossApoc.shield = 138;
      bossApoc.shred = 3;
      bossApoc.shredT = 120;
      bossApoc.hp = Math.round(bossApoc.maxHp * 0.43);
      bossApoc.dir = Math.PI;
      bossApoc.telegraph = { kind: 'apocSalvo', x: cx - 1.0, y: cy + 0.8, r: 3.1, ttl: 24, max: 54, dmg: 120, dtype: 'shell', labelZh: '聚变齐射蓄力', labelEn: 'FUSION SALVO' };
    }
    if (acePrism && bossApoc) {
      world.fx.push({ type: 'beam', weapon: 'prismW', side: 'player', x1: acePrism.x + 0.5, y1: acePrism.y, x2: bossApoc.x - 0.5, y2: bossApoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    }
    game.selection = new Set([acePrism?.id].filter(Boolean));
    renderer.cam.x = cx + 0.3; renderer.cam.y = cy + 0.2;
    renderer.cam.dist = 14.5;
    renderer.cam.yaw = 0.42;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #50B 战后结算「战术微操高光 + 复盘教练 + 仁帅结局与跨幕英灵碑」实机验收
  { name: 'debrief-tactical-v50', url: '?ff&map=river&tod=dawn&quality=medium&seed=7502', prepare: `(() => {
    const { world, ui, game, renderer } = window.__dbg;
    world.tickCount = 360 * 30;
    world.stats.player.kills = 42;
    world.stats.player.lost = 6;
    world.stats.player.killsValue = 18400;
    world.stats.player.mined = 14200;
    world.stats.player.built = 12;
    world.stats.player.flankCrits = 7;
    world.stats.player.shatters = 4;
    world.stats.player.interrupts = 2;
    world.stats.player.suppressions = 5;
    world.stats.player.retreats = 3;
    world.stats.enemy.kills = 6;
    world.stats.enemy.killsValue = 3800;
    world.stats.enemy.mined = 9800;
    world.timeline = [
      { t: 0, teams: { 1: { army: 1200, kills: 0 }, 2: { army: 1400, kills: 0 } } },
      { t: 120, teams: { 1: { army: 4200, kills: 3600 }, 2: { army: 3800, kills: 1200 } } },
      { t: 240, teams: { 1: { army: 8800, kills: 11200 }, 2: { army: 4600, kills: 2900 } } },
      { t: 360, teams: { 1: { army: 12400, kills: 18400 }, 2: { army: 800, kills: 3800 } } },
    ];
    world.campaignState = { missionId: 'bridge_hold', act: '第 I 幕', name: '晨雾桥头', stage: 3, total: 3 };
    world.campaignProfile = {
      version: 1, doctrine: 'guardian', guardianPts: 2, ironPts: 0, completedMissions: ['first_contact', 'bridge_hold'],
      veterans: [
        { callsignZh: '陆沉舟中尉', callsignEn: 'Lt. Lu', type: 'prism', portrait: 'armor', level: 2, kills: 16, missionsServed: 3 },
        { callsignZh: '林若岚少尉', callsignEn: 'Ens. Lin', type: 'titan', portrait: 'hero_ally', level: 2, kills: 11, missionsServed: 2 },
      ],
      memorial: [{ callsignZh: '赵烈班长', callsignEn: 'Sgt. Zhao', unitType: 'flamer', kills: 6, missionId: 'bridge_hold' }],
    };
    world.winner = 'player';
    world.winReason = '全歼沃尔科夫河谷军团';
    ui.overlayShown = false;
    renderer.render();
    ui.update();
    game.paused = true;
  })()`, wait: 2 },
  // PR #51A 大厅六大子阵营将军选择条 + 实时 3D 机库旗舰联动验收
  { name: 'lobby-doctrines-v51', url: '?seed=5101', prepare: `(() => {
    document.querySelector('.mode-btn[data-mode="classic"]')?.click();
    document.querySelector('.doc-btn[data-doctrine="aegis_armor"]')?.click();
  })()`, wait: 6 },
  // PR #51B 决战超频阶段 + 智能后勤副官激活 + 瘦身后 0/45 预算微轮廓光旗舰同屏验收
  { name: 'gameplay-v51-overdrive-adjutant', url: '?ff&map=plains&tod=dusk&quality=medium&seed=7512&doctrine=aegis_armor', prepare: `(() => {
    const { world, ui, game, renderer, minimap, drama } = window.__dbg;
    const cx = 48, cy = 48;
    world.fog.fill(2); world.fogVersion++;
    world.issueCommand('player', { type: 'setAutoMacro', enabled: true });
    world.tickCount = 7 * 60 * 30 - 1;
    world.tick();
    const titan = world.addUnit('player', 'titan', cx - 2.6, cy + 0.8);
    if (titan) { titan.dir = -0.1; titan.level = 2; titan.shield = 220; }
    const carrier = world.addUnit('player', 'carrier', cx - 4.0, cy - 2.1);
    if (carrier) { carrier.dir = 0.08; }
    const apoc = world.addUnit('enemy', 'apoc', cx + 2.1, cy + 0.4);
    if (apoc) { apoc.dir = Math.PI - 0.1; apoc.shred = 3; apoc.shredT = 90; }
    const kirov = world.addUnit('enemy', 'kirov', cx + 2.8, cy - 2.3);
    if (kirov) { kirov.dir = Math.PI + 0.12; }
    if (titan && apoc) {
      world.fx.push({ type: 'beam', weapon: 'railW', side: 'player', x1: titan.x + 0.5, y1: titan.y, x2: apoc.x - 0.5, y2: apoc.y, color: '#6df2ff', ttl: 10, max: 10, twin: true });
    }
    game.selection = new Set([titan?.id].filter(Boolean));
    drama?.consumeEvents?.(world.events.splice(0), world);
    renderer.cam.x = cx + 0.4; renderer.cam.y = cy - 0.2;
    renderer.cam.dist = 15.8;
    renderer.cam.yaw = 0.36;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #52 红警灵魂骚套路同屏验收：⚙×2 废料改装泰坦 + 英雄超频充能激光塔电弧 + 破门劫车策反天启 + 敌方王牌 💰悬赏 + 敌方宿敌将军全息呛声
  { name: 'gameplay-v52-tricks-rivals', url: '?ff&map=plains&tod=day&quality=medium&seed=7521&doctrine=aegis_armor', prepare: `(() => {
    const { world, ui, game, renderer, minimap, drama } = window.__dbg;
    const cx = 48, cy = 48;
    world.fog.fill(2); world.fogVersion++;
    const titan = world.addUnit('player', 'titan', cx - 2.6, cy + 1.0);
    if (titan) { titan.dir = -0.15; titan.level = 2; titan.scrapLevel = 2; titan.shield = 250; }
    const hijackedApoc = world.addUnit('player', 'apoc', cx + 0.6, cy + 1.2);
    if (hijackedApoc) { hijackedApoc.dir = 0.25; hijackedApoc.hijacked = true; hijackedApoc.hp = Math.round(hijackedApoc.maxHp * 0.55); }
    const vanguard = world.addUnit('player', 'vanguard', cx - 2.4, cy - 1.9);
    const laser = world.addBuilding('player', 'laser', cx - 0.6, cy - 2.2);
    if (laser) { laser.overcharged = 18; }
    if (vanguard && laser) {
      world.fx.push({ type: 'prismLink', side: 'player', x1: vanguard.x, y1: vanguard.y, x2: laser.x, y2: laser.y, ttl: 12, max: 12 });
    }
    const aceFoe = world.addUnit('enemy', 'tyrant', cx + 3.4, cy - 1.0);
    if (aceFoe) { aceFoe.dir = Math.PI - 0.2; aceFoe.level = 2; aceFoe.shred = 2; aceFoe.shredT = 90; }
    world.wrecks.push({ id: 9521, x: cx - 0.9, y: cy + 2.5, unitType: 'tyrant', side: 'enemy', value: 260, ttl: 900, max: 900 });
    world.fx.push({ type: 'text', text: '⚡ 劫车成功 · 天启重坦!', color: '#ffe066', x: hijackedApoc.x, y: hijackedApoc.y - 1.1, ttl: 90, max: 90 });
    drama?.showBanner?.('gold', '⚡ 破门劫车 · 策反「天启重坦」!', 'EMP 瘫痪后工程师强行接管 · 战地废料改装 ⚙×2 与英雄超频炮塔全面就位！', 8);
    drama?.showEva?.({
      speaker: 'enemy', tone: 'danger',
      callsign: '☢ 敌方宿敌 · 焦土核爆纵队',
      title: '敌方指挥官确认：焦土核爆纵队（延长破甲 · 核武提速）',
      text: '「可恶！你竟然敢派工程师当面劫走我的天启重坦？核弹井已经开始倒计时了！」',
    }, 8);
    game.selection = new Set([titan?.id].filter(Boolean));
    renderer.cam.x = cx + 0.3; renderer.cam.y = cy + 0.1;
    renderer.cam.dist = 14.8;
    renderer.cam.yaw = 0.38;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 4; i++) { renderer.animDt = 0.05; renderer.render(); }
    game.paused = true;
  })()`, wait: 2 },
  // PR #53 面向对象活体世界引擎验收：连点泰坦彩蛋吐槽 + 爆炸震弯周边林木落叶惊鸟 + 矿晶共鸣金星 + 水柱喷泉涟漪 + 地勤欢呼
  { name: 'gameplay-v53-living-actors', url: '?ff&map=river&tod=dawn&quality=medium&seed=7531', prepare: `(() => {
    const { world, ui, game, renderer, minimap } = window.__dbg;
    world.fog.fill(2); world.fogVersion++;
    const y = world.buildingsOf('player')[0];
    const cx = y ? y.x + 2.5 : 22, cy = y ? y.y - 1.5 : 74;
    const titan = world.addUnit('player', 'titan', cx - 1.2, cy + 0.6);
    if (titan) { titan.dir = 0.35; titan.level = 2; titan.shield = 240; }
    renderer.syncEntities();
    // 1) 连续 3 次点选泰坦触发经典红警彩蛋微语 + 弹性响应
    const lctx = renderer.livingContext();
    if (titan) {
      for (let i = 0; i < 3; i++) {
        lctx.animTime = 8 + i * 0.4;
        renderer.livingActors.onEntitySelected(titan, lctx);
      }
      game.selection = new Set([titan.id]);
    }
    // 2) 精选视野内分布舒朗的树木/矿晶/地勤各自互动（零重叠），并在林缘引爆小爆炸展示树冠受迫弯折、飞叶与林鸟惊飞
    let pokedTree = null;
    let bestTreeD = Infinity;
    for (const actor of renderer.livingActors.actors.values()) {
      if (actor.kind !== 'foliage') continue;
      const d = Math.hypot(actor.x - (cx + 4.8), actor.z - (cy - 3.6));
      if (d < bestTreeD && d < 8) { bestTreeD = d; pokedTree = actor; }
    }
    if (pokedTree) pokedTree.onPoke(lctx);

    let pokedOre = null;
    let bestOreD = Infinity;
    for (const actor of renderer.livingActors.actors.values()) {
      if (actor.kind !== 'ore') continue;
      const d = Math.hypot(actor.x - (cx + 5.2), actor.z - (cy + 3.2));
      if (d < bestOreD && d < 14) { bestOreD = d; pokedOre = actor; }
    }
    if (pokedOre) pokedOre.onPoke(lctx);

    let pokedCrew = null;
    for (const actor of renderer.livingActors.actors.values()) {
      if (actor.kind === 'crew' && Math.hypot(actor.x - cx, actor.z - cy) < 10) { pokedCrew = actor; break; }
    }
    if (pokedCrew) pokedCrew.onPoke(lctx);

    const boomX = pokedTree ? pokedTree.x + 1.2 : cx + 5.2;
    const boomZ = pokedTree ? pokedTree.z - 0.8 : cy - 3.4;
    renderer.livingActors.dispatchEvent({ type: 'boom', x: boomX, z: boomZ, radius: 6.5, big: true }, lctx);
    renderer.cam.x = cx + 0.5; renderer.cam.y = cy;
    renderer.cam.dist = 15.2;
    renderer.cam.yaw = 0.38;
    renderer.snapCamera();
    ui.update();
    if (minimap) { minimap.frame = 0; minimap.update(renderer); }
    for (let i = 0; i < 6; i++) {
      renderer.animDt = 0.05;
      renderer.animTime += 0.05;
      renderer.render();
    }
    game.paused = true;
  })()`, wait: 2 },
];

mkdirSync(outDir, { recursive: true });
await send('Page.enable');
await send('Runtime.enable');
const report = [];
try {
  for (const shot of shots) {
    if (only && !only.includes(shot.name)) continue;
    try {
    await send('Emulation.setDeviceMetricsOverride', { width: shot.width ?? 1440, height: shot.height ?? 900, deviceScaleFactor: 1, mobile: !!shot.mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!shot.mobile });
    const loaded = once('Page.loadEventFired');
    const t0 = Date.now();
    await send('Page.navigate', { url: base + shot.url });
    await loaded;
    const loadMs = Date.now() - t0;
    for (let i = 0; i < 100 && !await run('Boolean(window.__dbg)').catch(() => false); i++) await new Promise(done => setTimeout(done, 100));
    await run('window.__dbg?.renderer?.assetsReady').catch(() => {});
    await frames(2);
    if (shot.forward) await fastForward(shot.forward);
    if (shot.fight) await focusFight();
    if (shot.prepare) await run(shot.prepare);
    await frames(shot.wait ?? 3);
    const errors = await run('(window.__errors || []).join(" | ")');
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
    writeFileSync(join(outDir, `${shot.name}.jpg`), Buffer.from(data, 'base64'));
    const miss = notFound.length ? `  404=[${notFound.join(',')}]` : '';
    notFound = [];
    report.push(`${shot.name}.jpg (${loadMs}ms)${miss}${errors ? `  ⚠ ${errors}` : ''}`);
    } catch (error) {
      report.push(`${shot.name}  ✖ ${error.message}`);
      process.exitCode = 1;
    }
    console.log(report.at(-1));
  }
} finally {
  socket.close();
  const exited = new Promise(done => browser.once('exit', done));
  browser.kill();
  await exited;
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
