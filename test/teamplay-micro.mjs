import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { GAME_MODES, WEAPONS } from '../src/config.js';
import { applyDamage, fire, updateCombat } from '../src/sim/combat.js';
import { COMBO_RULES, SMOKE_RULES, isInSmoke } from '../src/sim/teamplay.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { Input } from '../src/input/input.js';

test('团战 4 向信号与 AI 队友实时响应合流 + 盟友 $500 军费应急援助校验', () => {
  const seats = presetSeats(4, true, 'normal', false);
  const match = createMatch({ seed: 2601, map: 'plains', mode: GAME_MODES.classic, seats });
  const w = match.world;
  const allySide = w.sideIds.find(s => s !== 'player' && w.allied('player', s));
  const enemySide = w.sideIds.find(s => w.hostile('player', s));
  assert.ok(allySide && enemySide);

  // 给 AI 盟友放置一支战斗小队
  const aTank = w.addUnit(allySide, 'cheetah', 30, 30);
  // 玩家发出进攻战术信号
  assert.equal(w.issueCommand('player', { type: 'ping', kind: 'attack', x: 52, y: 48 }), true);
  assert.equal(w.pings.length, 1);
  assert.equal(w.pings[0].kind, 'attack');
  // 15 tick 限频防刷屏
  assert.equal(w.issueCommand('player', { type: 'ping', kind: 'defend', x: 40, y: 40 }), false);

  // 推进 25 tick 让 AI 盟友响应信号并调兵合流
  for (let i = 0; i < 25; i++) match.tick();
  assert.equal(aTank.order?.type, 'attackmove', 'Allied AI redirects combat squad to player ping');
  assert.ok(Math.hypot(aTank.order.x - 52, aTank.order.y - 48) < 2, 'Allied AI targets ping coordinates');

  // 盟友军费援助：成功转给队友，拒绝转给敌军或余额不足
  const p0 = w.credits.player, a0 = w.credits[allySide];
  assert.equal(w.issueCommand('player', { type: 'transfer', toSide: allySide, amount: 500 }), true);
  assert.equal(w.credits.player, p0 - 500);
  assert.equal(w.credits[allySide], a0 + 500);
  assert.equal(w.issueCommand('player', { type: 'transfer', toSide: enemySide, amount: 500 }), false);
  assert.equal(w.issueCommand('player', { type: 'transfer', toSide: 'player', amount: 500 }), false);
  w.credits.player = 200;
  assert.equal(w.issueCommand('player', { type: 'transfer', toSide: allySide, amount: 500 }), false);
});

test('元素团战连携：「⚡ 超导破甲」(+35% 爆伤+感生电弧) 与跨队友「✦ 光棱充能折射」(+25%/台)', () => {
  const seats = presetSeats(4, true, 'normal', false);
  const { world: w } = createMatch({ seed: 2602, map: 'plains', mode: GAME_MODES.classic, seats });
  const allySide = w.sideIds.find(s => s !== 'player' && w.allied('player', s));
  const enemySide = w.sideIds.find(s => w.hostile('player', s));

  // 1) 超导破甲测试：对照普通目标 vs EMP/磁暴瘫痪目标被重炮命中
  const shooter = w.addUnit('player', 'tyrant', 40, 48);
  const normalTarget = w.addUnit(enemySide, 'apoc', 44, 48); normalTarget.dir = Math.PI;
  const stunnedTarget = w.addUnit(enemySide, 'apoc', 44, 52); stunnedTarget.dir = Math.PI; stunnedTarget.stun = 60;
  const nearFoe = w.addUnit(enemySide, 'tyrant', 45.8, 52);
  const nHp0 = normalTarget.hp, sHp0 = stunnedTarget.hp, nearHp0 = nearFoe.hp;

  applyDamage(w, normalTarget, 68, 'shell', shooter, { noFlank: true });
  applyDamage(w, stunnedTarget, 68, 'shell', shooter, { noFlank: true });

  const dmgNormal = nHp0 - normalTarget.hp;
  const dmgSuper = sHp0 - stunnedTarget.hp;
  assert.ok(Math.abs(dmgSuper - dmgNormal * COMBO_RULES.superconductDmgMul) < 0.05,
    `Superconduct shatter must deal 1.35x damage: ${dmgSuper} vs ${dmgNormal}`);
  assert.ok(nearFoe.hp < nearHp0, 'Superconduct discharges secondary electric arc to nearby enemy');
  assert.ok(w.fx.some(f => f.type === 'superconduct'));

  // 2) 跨队友光棱充能折射测试：单台光棱 vs 1+2(队友)光棱串联增伤 +50%
  const soloPrism = w.addUnit('player', 'prism', 20, 60);
  const soloFoe = w.addUnit(enemySide, 'apoc', 25, 60);
  const soloHp0 = soloFoe.hp;
  fire(w, soloPrism, WEAPONS.prismW, soloFoe);
  const soloDmg = soloHp0 - soloFoe.hp;

  const leadPrism = w.addUnit('player', 'prism', 60, 60);
  w.addUnit(allySide, 'prism', 58, 59); // 队友光棱 1
  w.addUnit(allySide, 'prism', 58, 61); // 队友光棱 2
  const linkedFoe = w.addUnit(enemySide, 'apoc', 65, 60);
  const linkHp0 = linkedFoe.hp;
  fire(w, leadPrism, WEAPONS.prismW, linkedFoe);
  const linkDmg = linkHp0 - linkedFoe.hp;
  assert.ok(Math.abs(linkDmg - soloDmg * 1.5) < 0.1,
    `3 linked Prisms (including teammate) must deal 1.50x damage: ${linkDmg} vs ${soloDmg}`);
  assert.ok(w.fx.filter(f => f.type === 'prismLink').length >= 2, 'emits prismLink feeder beams');
});

test('装甲倒车护前甲 (reverse) 保持前甲迎敌免遭 1.45× 侧背暴击 + 一键散兵 (scatter)', () => {
  const match = createMatch({ seed: 2603, map: 'plains', mode: GAME_MODES.classic });
  const w = match.world;
  const tank = w.addUnit('player', 'cheetah', 48, 48);
  tank.dir = 0; // 初始朝东

  // 向西倒车退防 (x=42, y=48)：车体应向西移动，但车头依然保持朝东 (+x)！
  assert.equal(w.issueCommand('player', { type: 'reverse', ids: [tank.id], x: 42, y: 48 }), true);
  for (let i = 0; i < 15; i++) match.tick();
  assert.ok(tank.x < 47.2, `tank reversed westward: x=${tank.x}`);
  const frontDiff = Math.abs(Math.atan2(Math.sin(tank.dir - 0), Math.cos(tank.dir - 0)));
  assert.ok(frontDiff < 0.15, `tank kept front armor facing east while reversing: dir=${tank.dir}`);

  // 从东面追击开火的敌方暴君只能打中正面装甲，绝不触发 1.45× 侧背暴击
  const pursuer = w.addUnit('enemy', 'tyrant', 52, 48);
  const hp0 = tank.hp;
  applyDamage(w, tank, 68, 'shell', pursuer);
  assert.equal(hp0 - tank.hp, 68, 'reversing tank avoids 1.45x rear flank crit');

  // 一键散兵测试：4 台紧凑聚集的单位执行 scatter 后向四周放射状展开
  const squad = [
    w.addUnit('player', 'rifle', 30.0, 50.0),
    w.addUnit('player', 'rifle', 30.3, 50.1),
    w.addUnit('player', 'rocket', 30.1, 50.4),
    w.addUnit('player', 'cheetah', 30.4, 50.3),
  ];
  const avgDist = arr => {
    const cx = arr.reduce((s, u) => s + u.x, 0) / arr.length;
    const cy = arr.reduce((s, u) => s + u.y, 0) / arr.length;
    return arr.reduce((s, u) => s + Math.hypot(u.x - cx, u.y - cy), 0) / arr.length;
  };
  const spread0 = avgDist(squad);
  assert.equal(w.issueCommand('player', { type: 'scatter', ids: squad.map(u => u.id) }), true);
  for (let i = 0; i < 40; i++) match.tick();
  const spread1 = avgDist(squad);
  assert.ok(spread1 > spread0 + 1.2, `scatter spreads squad outward: ${spread1.toFixed(2)} > ${spread0.toFixed(2)}`);
});

test('载具战术烟雾弹 (smoke)：遮蔽索敌、打断追踪导弹锁定、烟内减伤 25% 且可被卫星扫描识破', () => {
  const { world: w } = createMatch({ seed: 2604, map: 'plains', mode: GAME_MODES.classic });
  const tank = w.addUnit('player', 'cheetah', 45, 48);
  const foe = w.addUnit('enemy', 'tyrant', 49.5, 48); // 4.5 格距离（在射程 5.5 内，大于烟雾近身半径 2.6）
  // 模拟一枚锁定我方坦克的敌方追踪导弹
  const missile = { x: 48, y: 48, tx: tank.x, ty: tank.y, targetId: tank.id, side: 'enemy', weapon: 'apocW', homing: true, speed: 0.55 };
  w.projectiles.push(missile);

  assert.equal(w.issueCommand('player', { type: 'smoke', ids: [tank.id] }), true);
  assert.ok(isInSmoke(w, tank.x, tank.y), 'smoke cloud spawned at tank position');
  assert.equal(missile.homing, false, 'smoke breaks enemy homing missile lock');
  assert.equal(tank.smokeCd, SMOKE_RULES.cooldown);

  // 4.5 格外的敌军无法自动锁定烟幕中的坦克
  foe.targetId = null; foe.scanCd = 0;
  updateCombat(w, foe);
  assert.equal(foe.targetId, null, 'enemy outside 2.6 tiles cannot acquire unit in smoke');

  // 烟幕内受到远程直击伤害减免 25%
  const hp0 = tank.hp;
  applyDamage(w, tank, 100, 'shell', foe);
  assert.equal(hp0 - tank.hp, 75, 'unit inside smoke takes 0.75x ranged damage');

  // 若敌方开启卫星扫描覆盖烟幕，则可识破并重新索敌
  w.scans.push({ side: 'enemy', x: tank.x, y: tank.y, r: 6, ttl: 120, max: 120 });
  foe.scanCd = 0;
  updateCombat(w, foe);
  assert.equal(foe.targetId, tank.id, 'satellite scan reveals unit hidden inside smoke');
});

test('Input Alt+左键轮盘信号、X 散兵/变卖双态切换与 EN 双语零中文校验', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const wheelEl = { hidden: true, style: {}, querySelectorAll: () => [] };
  const stubEl = {
    style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  globalThis.document = { getElementById: id => id === 'pingWheel' ? wheelEl : stubEl };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const { world: w } = createMatch({ seed: 2605, map: 'plains', mode: GAME_MODES.classic });
    const u = w.addUnit('player', 'cheetah', 30, 48);
    const game = { selection: new Set([u.id]), markers: [], paused: false };
    const cam = { x: 30, y: 48, dist: 24, yaw: 0 };
    const sound = { unlock() {}, play() {} };
    const renderer = { vw: 800, vh: 600, screenToTile: (sx, sy) => ({ x: 20 + sx / 40, y: 40 + sy / 40 }) };
    const input = new Input(game, stubEl, w, cam, sound, renderer);

    // Alt + 左键向下拖动选择「紧急协防」并释放信号
    input.onDown({ button: 0, altKey: true, clientX: 300, clientY: 300 });
    assert.equal(wheelEl.hidden, false);
    input.onMove({ clientX: 300, clientY: 350 });
    input.onUp({ button: 0, clientX: 300, clientY: 350 });
    assert.equal(wheelEl.hidden, true);
    assert.equal(w.pings.length, 1);
    assert.equal(w.pings[0].kind, 'defend');

    // 选中单位按 X → 一键散兵而非变卖
    input.onKey({ key: 'x' }, true);
    assert.equal(u.order?.type, 'move');
    input.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }

  const cjk = /[\u4e00-\u9fff]/;
  for (const zh of [
    '⚡ 超导破甲!',
    '💨 战术烟幕!',
    '✦ 光棱充能 ×3!',
    '+$500 盟友援助',
    '💰 已向「3 · 普通 AI」划拨应急军费 $500！',
    '战术烟雾弹冷却中（18s）',
    '📡 [我方] 战术信号：进攻集火',
    '🤝 [3 · 普通 AI] 收到，6 支部队装甲纵队正赶往信号点合流进攻！',
  ]) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN leak for "${zh}" -> "${en}"`);
  }
});
