// PR #35 兵营/车厂循环造兵、前线攻击集结点、高空投影/低电离线视觉标牌与战后 MVP 战斗优先级回归测试
// 1) Barracks / War Factory 无限循环造兵 (toggleLoop / deploy [D])：自动续排、资金不足平滑停机、唯一英雄豁免与快照持久化
// 2) 前线攻击移动集结点 (rally.attackMove)：新出厂作战单位自动执行 attackmove，普通集结点严格保持 { x, y }
// 3) pickMatchMvp 战斗单位优先权重（确保主战王牌优先于无武装采矿车）+ EN 译文零中文校验
// 4) Renderer 3D 高空投影/高度标线 (rec.airShadow) 与低电/EMP 炮塔离线闪电标牌 (rec.offlineIcon) 创建与回收

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { createSkirmish } from '../src/sim/world.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { pickMatchMvp } from '../src/sim/chronicle.js';
import { GAME_MODES, UNITS, buildTicks } from '../src/config.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';

test('兵营/战车工厂循环造兵 ([D]/toggleLoop)：资金充足自动续排、缺钱优雅停机、不循环唯一英雄并持久化快照', () => {
  const m = createMatch({ seed: 3501, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  w.addBuilding('player', 'npower', 16, 48); // 保证满电 100% 生产速度
  const fac = w.addBuilding('player', 'factory', 24, 48);
  const bar = w.addBuilding('player', 'barracks', 20, 48);
  // 移除初始矿车与敌方游走部队，精准校验循环造兵 2400 -> 1600 -> 800 -> 0 扣款与优雅停机
  for (const h of w.unitsOf('player').filter(u => u.type === 'harvester')) w.killEntity(h);
  for (const eu of w.unitsOf('enemy')) w.killEntity(eu);
  w.credits.player = 2400; // 足够造 3 台猎豹（800 × 3）

  // 1) 通过 deploy [D] 开启战车工厂循环造兵
  w.issueCommand('player', { type: 'deploy', ids: [fac.id] });
  assert.equal(fac.repeatLoop, true, 'deploy on factory toggles repeatLoop ON');

  // 快照持久化 repeatLoop 与攻击集结
  w.issueCommand('player', { type: 'rally', id: fac.id, x: 36, y: 48, attackMove: true });
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  const restFac = [...restored.match.world.entities.values()].find(e => e.id === fac.id);
  assert.equal(restFac?.repeatLoop, true, 'snapshot preserves repeatLoop flag');
  assert.equal(restFac?.rally?.attackMove, true, 'snapshot preserves attackMove rally flag');

  // 2) 排 1 台猎豹，自动循环再续排第 2 台、第 3 台；第 3 台完工时资金不足自动平滑停机不报错
  const initIds = new Set(w.unitsOf('player').map(u => u.id));
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'cheetah' }), true);
  assert.equal(w.credits.player, 1600);
  const tOne = buildTicks(UNITS.cheetah);
  for (let i = 0; i < tOne + 2; i++) w.tick();
  const spawned1 = w.unitsOf('player').filter(u => u.type === 'cheetah' && !initIds.has(u.id));
  assert.equal(spawned1.length, 1, 'first cheetah spawned');
  assert.equal(spawned1[0].order?.type, 'attackmove', 'unit spawned from attack-move rally receives attackmove order');
  assert.equal(fac.queue[0], 'cheetah', 'repeatLoop automatically requeues next cheetah');
  assert.equal(w.credits.player, 800, 'requeue deducts cheetah cost');

  // 推进完成第 2、3 台后资金归零，不再强排第 4 台
  for (let i = 0; i < tOne * 2 + 8; i++) w.tick();
  const spawnedAll = w.unitsOf('player').filter(u => u.type === 'cheetah' && !initIds.has(u.id));
  assert.equal(spawnedAll.length, 3, 'spawns 3 cheetahs total before stopping gracefully when credits run out');
  assert.equal(fac.queue.length, 0, 'queue empties cleanly when credits are insufficient');

  // 3) 唯一英雄（vanguard）绝不触发自动循环续排
  w.addBuilding('player', 'radar', 20, 44);
  w.addBuilding('player', 'npower', 24, 44);
  w.credits.player = 8000;
  w.issueCommand('player', { type: 'toggleLoop', id: bar.id });
  assert.equal(bar.repeatLoop, true);
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'vanguard' }), true);
  for (let i = 0; i < buildTicks(UNITS.vanguard) + 4; i++) w.tick();
  assert.equal(w.unitsOf('player').filter(u => u.type === 'vanguard').length, 1, 'unique hero spawns once');
  assert.equal(bar.queue.length, 0, 'repeatLoop never auto-requeues uniqueHero');

  // 4) 普通集结点严格保持 { x, y }，新单位走 move 指令
  w.issueCommand('player', { type: 'rally', id: bar.id, x: 35, y: 50 });
  assert.deepEqual(bar.rally, { x: 35, y: 50 });
  const r = w.spawnUnitNear('player', 'rifle', bar);
  assert.equal(r.order?.type, 'move');
});

test('pickMatchMvp 战斗单位优先级与循环/攻击集结 EN 译文零中文校验', () => {
  const w = createSkirmish(3502, 'plains', GAME_MODES.classic);
  const harv = w.unitsOf('player').find(u => u.type === 'harvester');
  assert.ok(harv, 'skirmish starts with a harvester');
  harv.level = 1;
  harv.miracleMedal = true;

  const tank = w.addUnit('player', 'cheetah', 32, 48);
  tank.kills = 1;

  const mvp = pickMatchMvp(w);
  assert.ok(mvp && mvp.id === tank.id && mvp.type === 'cheetah', 'armed combat unit beats unarmed harvester for Battle MVP');

  const cjk = /[\u4e00-\u9fff]/;
  for (const zh of [
    '🔁 战车工厂已开启循环造兵（资金充足时自动续排，按 D 关闭）',
    '兵营已关闭循环造兵',
    '⚔ 战车工厂已设为「攻击移动」前线集结点！',
  ]) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN leak for "${zh}" -> "${en}"`);
  }
});

test('Renderer 3D 高空投影标线 (airShadow) 与低电/EMP 离线炮塔闪电标牌 (offlineIcon) 创建与清理', context => {
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const ctx2d = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
    getImageData: (x, y, cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
  }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  globalThis.document = {
    createElement: () => ({ width: 64, height: 64, getContext: () => ctx2d }),
  };
  context.after(() => { globalThis.document = prevDoc; });

  const w = createSkirmish(3503, 'plains', GAME_MODES.classic);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) w.fog[w.idx(x, y)] = 2;
  const kirov = w.addUnit('enemy', 'kirov', 48, 48);
  const turret = w.addBuilding('player', 'laser', 40, 48);
  w.power.player.low = true;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(44, 18, 60);
  cam3.lookAt(44, 0, 48);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene,
    cam3,
    world: w,
    game: { selection: new Set([kirov.id]), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    contactTex,
    animTime: 1.5,
    animDt: 0,
    cam: { dist: 24 },
    vh: 900,
    flashEntity() {},
    syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const kRec = fakeRenderer.meshMap.get(kirov.id);
  const tRec = fakeRenderer.meshMap.get(turret.id);
  assert.ok(kRec?.airShadow && kRec.airShadow.visible, 'flying Kirov creates visible 3D ground shadow & altitude tether');
  assert.equal(kRec.airShadow.userData.tether.visible, true, 'Kirov shows vertical altitude tether');
  assert.ok(tRec?.offlineIcon && tRec.offlineIcon.visible, 'low-power laser turret displays 3D offline warning bolt');

  // 恢复供电且无 EMP → 离线闪电自动隐藏；EMP 命中 → 再次亮起
  w.power.player.low = false;
  fakeRenderer.syncEntities();
  assert.equal(tRec.offlineIcon.visible, false, 'offline bolt hides when power recovers');
  turret.stun = 60;
  fakeRenderer.syncEntities();
  assert.equal(tRec.offlineIcon.visible, true, 'EMP-stunned defense turret shows offline warning bolt');

  // 摧毁基洛夫后，3D 地面阴影与标线完整从场景回收
  w.killEntity(kirov);
  fakeRenderer.syncEntities();
  assert.equal(scene.children.includes(kRec.airShadow), false, 'destroyed aircraft removes airShadow from scene');
});
