import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { T, GAME_MODES, TICK_RATE } from '../src/config.js';
import { enterGarrison, evacuateGarrison, embarkUnit, unloadTransport } from '../src/sim/garrison.js';
import {
  unitCallsign, unitServiceRecord, EXHAUST_PROFILE, trackStyleForTile,
  pickUnitBark, StartledFlockSystem, ShellCasingSystem, WaterRippleSystem,
} from '../src/render/livingWorld.js';

test('单兵呼号、战果击杀计数与个人服役履历（含驻防/登艇跨载具继承与 EN 零中文校验）', () => {
  const { world: w } = createMatch({ seed: 2701, map: 'plains', mode: GAME_MODES.classic });
  w.tickCount = 30 * TICK_RATE;
  const heroTank = w.addUnit('player', 'cheetah', 30, 48);
  assert.equal(heroTank.bornTick, 30 * TICK_RATE);
  assert.equal(heroTank.kills, 0);

  // 击杀 3 名敌军 → 累计个人战果并推进履历评价
  for (let i = 0; i < 3; i++) {
    const foe = w.addUnit('enemy', 'rifle', 34 + i, 48);
    w.killEntity(foe, heroTank);
  }
  assert.equal(heroTank.kills, 3);
  w.tickCount = 155 * TICK_RATE; // 服役 02:05
  const zhRec = unitServiceRecord(heroTank, w.tickCount, false);
  const enRec = unitServiceRecord(heroTank, w.tickCount, true);
  assert.match(zhRec, /02:05/);
  assert.match(zhRec, /击毁 3 敌/);
  assert.match(zhRec, /百战精锐/);
  assert.equal(/[\u4e00-\u9fff]/.test(enRec), false, `EN service record must have zero CJK: ${enRec}`);
  assert.match(enRec, /02:05/);
  assert.match(enRec, /3 Kills/);

  // 战损低血状态 → 自动切换「伤痕累累 / Battle-Scarred」
  heroTank.hp = heroTank.maxHp * 0.2;
  assert.match(unitServiceRecord(heroTank, w.tickCount, false), /伤痕累累/);
  assert.match(unitServiceRecord(heroTank, w.tickCount, true), /Battle-Scarred/);

  // 登乘两栖登陆艇并抢滩卸载后，个人服役时间与战果完整继承
  const hover = w.addUnit('player', 'hovercraft', 30.5, 48.2);
  assert.equal(embarkUnit(w, heroTank, hover), true);
  const landed = unloadTransport(w, 'player', hover, false);
  assert.equal(landed.length, 1);
  assert.equal(landed[0].bornTick, 30 * TICK_RATE);
  assert.equal(landed[0].kills, 3);

  // 步兵驻防堡垒再撤出后，个人服役与战果同样完整保留
  const bunker = [...w.entities.values()].find(b => b.type === 'bunker_civ');
  const rifle = w.addUnit('player', 'rifle', bunker.x + 1.5, bunker.y);
  rifle.kills = 2;
  assert.equal(enterGarrison(w, rifle, bunker), true);
  const out = evacuateGarrison(w, 'player', bunker, false);
  assert.equal(out[0].kills, 2);
});

test('地形自适应车辙配色、机械尾气签名与战地故事微语全覆盖校验', () => {
  const mud = trackStyleForTile(T.GRASS, 'river', 'rain');
  const snow = trackStyleForTile(T.GRASS, 'standard', 'snow');
  const ore = trackStyleForTile(T.ORE, 'standard', 'clear');
  const ash = trackStyleForTile(T.GRASS, 'maze', 'clear');
  assert.notEqual(mud.tint, snow.tint);
  assert.notEqual(ore.tint, ash.tint);
  assert.ok(mud.opacity > 0.65, 'wet river mud leaves deep visible ruts');

  // 核心柴油/离子/磁暴载具均登记尾气签名
  assert.equal(EXHAUST_PROFILE.cheetah.kind, 'diesel');
  assert.equal(EXHAUST_PROFILE.apoc.kind, 'diesel');
  assert.equal(EXHAUST_PROFILE.prism.kind, 'ion');
  assert.equal(EXHAUST_PROFILE.volkov.kind, 'tesla');

  const cjk = /[\u4e00-\u9fff]/;
  for (const trig of ['lowHp', 'repaired', 'veteran', 'waterSkim']) {
    const zh = pickUnitBark(trig, 7, false);
    const en = pickUnitBark(trig, 7, true);
    assert.ok(zh?.text && en?.text);
    assert.equal(cjk.test(en.text), false, `EN bark leak for ${trig}: ${en.text}`);
  }
  assert.ok(unitCallsign({ kind: 'unit', type: 'titan', id: 12 }, true).includes('13'));
});

test('3D 惊飞林鸟群 / 抛射黄铜弹壳池 / 水面涟漪环池物理更新与回收零泄漏', () => {
  const scene = new THREE.Scene();
  const flock = new StartledFlockSystem(scene, 12);
  flock.flush(40, 0.2, 42, 6);
  const activeBirds0 = flock.birds.filter(b => b.g.visible).length;
  assert.equal(activeBirds0, 6);
  for (let i = 0; i < 10; i++) flock.update(0.1, i * 0.1);
  assert.ok(flock.birds.slice(0, 6).every(b => b.g.position.y > 1.4), 'startled birds ascend into sky');
  flock.reset();
  assert.equal(flock.birds.filter(b => b.g.visible).length, 0);

  const casings = new ShellCasingSystem(scene, 12);
  casings.eject(30, 0, 40, 0, 1.2);
  assert.equal(casings.pool.filter(c => c.m.visible).length, 1);
  for (let i = 0; i < 28; i++) casings.update(0.05);
  assert.ok(Number.isFinite(casings.pool[0].m.position.x));
  assert.ok(casings.pool[0].bounced, 'brass shell casing lands and bounces on ground');
  casings.reset();
  assert.equal(casings.pool.filter(c => c.m.visible).length, 0);

  const ripples = new WaterRippleSystem(scene, 10);
  ripples.spawn(48, 48, 0.3, 1.8, 1.0, 0.5);
  ripples.update(0.4);
  assert.ok(ripples.pool[0].m.scale.x > 0.8, 'water ripple expands outward');
  ripples.update(0.8);
  assert.equal(ripples.pool[0].m.visible, false, 'expired ripple hides cleanly');
});
