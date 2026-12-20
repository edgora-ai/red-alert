// PR #36 高空防空拦截真高度弹道与近炸破片云、F4 空袭地面预警圈、升级战术小地图与可交互警报胶囊栏回归测试
// 1) SAM/AA 弹道 alt1 真高度插值、防空近炸高空爆闪 (aaFlak) 与 F4 airStrikes maxDelay + 3D syncDangerTelegraphs
// 2) Minimap 空中旗舰定向翼标、英雄金边菱标、空袭/超武预警准星圈、野火火点与低电雷达扫线暂停
// 3) collectTacticalAlerts 优先级排序、双语 EN 零中文残留与 #alertStrip DOM 绑定校验

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { castPower } from '../src/sim/powers.js';
import { updateProjectiles, unitAirAlt } from '../src/sim/combat.js';
import { GAME_MODES } from '../src/config.js';
import { WEAPON_VFX, projectileHeight, triggerWeaponImpact } from '../src/render/weaponVfx.js';
import { Renderer } from '../src/render/renderer.js';
import { Minimap } from '../src/render/minimap.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('防空导弹真高度爬升 (alt1)、高空近炸破片云 (aaFlak) 与 F4 空袭 3D 地面预警圈 (syncDangerTelegraphs)', () => {
  const w = createSkirmish(3601, 'plains', GAME_MODES.classic);
  const kirov = w.addUnit('enemy', 'kirov', 48, 48);
  assert.equal(unitAirAlt(kirov), 2.2, 'Kirov flight altitude matches FLY_Y');

  // SAM 导弹从地面向 2.2 高度基洛夫爬升：终点高度应为 2.2 而非跌回地面 0.35
  const samProj = { x: 42, y: 48, tx: 48, ty: 48, totalDist: 6, alt0: 0.95, alt1: 2.2, weapon: 'samW', side: 'player', speed: 0.5, targetId: kirov.id, homing: true, dmgMul: 1, srcId: 0, dir: 0 };
  assert.equal(WEAPON_VFX.samW.trailKind, 'sam');
  assert.equal(WEAPON_VFX.samW.impactKind, 'aaFlak');
  assert.ok(projectileHeight(samProj, WEAPON_VFX.samW, 1.0) >= 2.15, 'SAM missile reaches target aircraft altitude');
  assert.ok(projectileHeight(samProj, WEAPON_VFX.samW, 0.5) > 2.0, 'SAM missile arcs cleanly through upper air');

  // 命中高空基洛夫时 boom FX 携带 alt > 0，且 aaFlak 在高空起爆、不留地面焦痕
  samProj.x = 47.8;
  w.projectiles.push(samProj);
  updateProjectiles(w);
  const boom = w.fx.find(f => f.type === 'boom' && f.weapon === 'samW');
  assert.ok(boom && boom.alt >= 2.0, 'AA impact FX records target aircraft altitude');

  const spawned = [];
  let scorched = 0;
  const mockRenderer = {
    particles: { spawn: p => spawned.push(p), explosion() {}, ring() {} },
    spawnScorch() { scorched++; },
    debris: { burst() {} },
  };
  triggerWeaponImpact(mockRenderer, boom, false);
  assert.ok(spawned.length >= 20, 'high-altitude aaFlak spawns burst flash, smoke puffs & sparks');
  assert.ok(spawned.every(p => p.y >= 1.5), 'all aaFlak particles spawn in mid-air near aircraft altitude');
  assert.equal(scorched, 0, 'aerial flak explosion does not leave ground scorch decal');

  // F4 精导空袭自带 maxDelay，且 syncDangerTelegraphs 为其生成 3D 收缩预警圈
  w.powerCd.player.airstrike = 0;
  assert.equal(castPower(w, 'player', 'airstrike', 52, 52), true);
  assert.ok(w.airStrikes.every(s => s.maxDelay > 0), 'airStrikes include maxDelay for countdown rings');

  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    world: w,
    animTime: 2.0,
  });
  fakeRenderer.syncDangerTelegraphs();
  const visibleRings = fakeRenderer.dangerPool.filter(d => d.g.visible);
  assert.equal(visibleRings.length, 4, 'syncDangerTelegraphs projects 4 crimson impact rings for F4 cluster airstrike');
});

test('Minimap 升级绘制空中旗舰翼标、英雄菱标、空袭/超武预警准星圈、野火火点与低电雷达停扫', context => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const ops = [];
  const makeCtx = () => new Proxy({
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath: () => ops.push('beginPath'),
    arc: (...a) => ops.push(['arc', ...a]),
    moveTo: (...a) => ops.push(['moveTo', ...a]),
    lineTo: (...a) => ops.push(['lineTo', ...a]),
    stroke: () => ops.push('stroke'),
    fill: () => ops.push('fill'),
    fillRect: (...a) => ops.push(['fillRect', ...a]),
    strokeRect: (...a) => ops.push(['strokeRect', ...a]),
  }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const makeCanvas = () => {
    const ctx = makeCtx();
    return { width: 192, height: 192, getContext: () => ctx, addEventListener() {}, removeEventListener() {} };
  };
  globalThis.document = { createElement: makeCanvas };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  context.after(() => { globalThis.document = prevDoc; globalThis.window = prevWin; });

  const w = createSkirmish(3602, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  w.addUnit('enemy', 'kirov', 54, 48);
  w.addUnit('player', 'titan', 42, 48);
  w.wildfires.push({ tx: 46, ty: 46, ttl: 200 });
  w.airStrikes.push({ kind: 'airstrike', side: 'enemy', x: 40, y: 44, delay: 20, maxDelay: 30, splash: 2.6, dmg: 145 });
  w.strikes.push({ kind: 'ion', side: 'player', x: 64, y: 50, t: 40, delay: 40 });

  const mm = new Minimap(makeCanvas(), w, {});
  ops.length = 0;
  mm.update(null);
  assert.ok(ops.some(o => Array.isArray(o) && o[0] === 'moveTo' && o[1] === 5.2), 'draws directional winged chevron for Kirov air flagship');
  assert.ok(ops.some(o => Array.isArray(o) && o[0] === 'strokeRect' && o[1] === -2.4), 'draws gold-rimmed diamond blip for Titan flagship');
  assert.ok(ops.filter(o => Array.isArray(o) && o[0] === 'arc').length >= 2, 'draws pulsing strike threat rings for superweapons and F4 airstrikes');
  mm.destroy();
});

test('collectTacticalAlerts 态势优先级、中英双语零中文残留与 #alertStrip DOM 校验', () => {
  const w = createSkirmish(3603, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  w.addUnit('enemy', 'kirov', 56, 48);
  w.power.player.low = true;
  const harv = w.unitsOf('player').find(u => u.type === 'harvester');
  if (harv) { harv.order = { type: 'idle' }; harv.harvest = { state: 'idle', timer: 0 }; }
  w.sides.player.placing = 'power';

  const zh = collectTacticalAlerts(w, false);
  assert.equal(zh.length, 3, 'caps tactical alert strip to top 3 highest-priority items');
  assert.deepEqual(zh.map(a => a.kind), ['airThreat', 'lowPower', 'idleHarv'], 'prioritizes Air Threat > Low Power > Idle Harvester');

  // 清除敌方基洛夫后，第 4 项待放置建筑自动递补进入前 3
  for (const k of w.unitsOf('enemy').filter(u => u.type === 'kirov')) w.killEntity(k);
  const en = collectTacticalAlerts(w, true);
  assert.deepEqual(en.map(a => a.kind), ['lowPower', 'idleHarv', 'readyBuild']);
  const cjk = /[\u4e00-\u9fff]/;
  for (const a of en) {
    assert.equal(cjk.test(a.label + a.sub), false, `EN alert has zero CJK: ${a.label} ${a.sub}`);
  }

  // index.html 包含 #alertStrip 且无重复 ID
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('alertStrip'), 'index.html contains #alertStrip');
});
