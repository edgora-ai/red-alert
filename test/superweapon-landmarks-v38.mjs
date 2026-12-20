// PR #38 全局超级武器倒计时条 (#swTimers)、战略油井抽油动画/阵营控制环/运作脉冲波与小地图地标图标回归测试
// 1) collectSuperTimers：己方/敌方超武倒计时读秒、就绪置顶、紧迫预警态、双语零中文残留与 #swTimers DOM 校验
// 2) 油井游梁 pumpArm 占领启动往复动画、战略地标阵营控制环 rec.ctrlRing 及油井/医院 landmarkPulse 发射与回收
// 3) Minimap 战略油井金边菱标与科技卫星站青蓝信标圆环绘制

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { collectSuperTimers } from '../src/render/ui.js';
import { buildBuildingModel } from '../src/render/models.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { Minimap } from '../src/render/minimap.js';

test('collectSuperTimers 经典红警敌我超武全局倒计时排序、双语零中文残留与 #swTimers DOM 唯一性', () => {
  const w = createSkirmish(3801, 'plains', GAME_MODES.classic);
  assert.deepEqual(collectSuperTimers(w, false), [], 'hidden when no side owns superweapon');

  w.upgrades.player.owned.add('super');
  w.upgrades.enemy.owned.add('super');
  w.superCd.player = 0;
  w.superCd.enemy = 12 * TICK_RATE;

  const zh = collectSuperTimers(w, false);
  assert.equal(zh.length, 2);
  assert.equal(zh[0].mine, true);
  assert.equal(zh[0].ready, true);
  assert.equal(zh[0].clock, '就绪 [V]');
  assert.equal(zh[1].hostile, true);
  assert.equal(zh[1].urgent, true);
  assert.equal(zh[1].clock, '00:12');

  const en = collectSuperTimers(w, true);
  assert.equal(en[0].clock, 'READY [V]');
  assert.equal(en[1].clock, '00:12');
  const cjk = /[\u4e00-\u9fff]/;
  for (const t of en) {
    assert.equal(cjk.test(t.label + t.clock), false, `EN superweapon timer zero CJK: ${t.label} ${t.clock}`);
  }

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('swTimers'), 'index.html contains #swTimers');
});

test('战略油井 pumpArm 占领启动抽油、地标阵营控制环 rec.ctrlRing 与油井/野战医院 landmarkPulse 发射及回收', context => {
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const ctx2d = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
    getImageData: (x, y, cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
  }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  globalThis.document = { createElement: () => ({ width: 64, height: 14, getContext: () => ctx2d }) };
  context.after(() => { globalThis.document = prevDoc; });

  const derrickModel = buildBuildingModel('derrick', 'player');
  assert.ok(derrickModel.userData.pumpArm, 'Oil Derrick CAD model exposes animated pumpArm rocker beam');

  const w = createSkirmish(3802, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const derrick = w.addBuilding('player', 'derrick', 40, 48);
  const hosp = w.addBuilding('player', 'hospital', 46, 48);
  const soldier = w.addUnit('player', 'rifle', 47.2, 48.2);
  soldier.hp = soldier.maxHp * 0.4;

  // 触发油井收益与野战医院近距医疗波
  w.tickCount = 30;
  w.updateNeutralIncome();
  w.updateHospitals();
  const dPulse = w.fx.find(f => f.type === 'landmarkPulse' && f.kind === 'derrick');
  const hPulse = w.fx.find(f => f.type === 'landmarkPulse' && f.kind === 'hospital');
  assert.ok(dPulse && dPulse.x === derrick.x, 'owned Oil Derrick emits golden landmarkPulse on income payout');
  assert.ok(hPulse && hPulse.x === hosp.x && hPulse.r >= 5, 'active Field Hospital emits emerald landmarkPulse across healing ward');

  // Renderer 校验：ctrlRing 挂载、pumpArm 随时间摆动、landmarkPulse 构建 3D 光环并到期回收
  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(44, 18, 60);
  cam3.lookAt(44, 0, 48);
  const contactTex = new THREE.Texture();
  const spawned = [];
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { paused: false, selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn: p => spawned.push(p), dust() {}, chimney() {}, ring() {} },
    contactTex,
    boomLights: [],
    meshedFx: new Set(),
    animTime: 0.6, animDt: 1 / 60, cam: { dist: 22 }, vh: 900,
    flashEntity() {}, syncHeroAura() {}, addShake() {},
  });

  fakeRenderer.syncEntities();
  const dRec = fakeRenderer.meshMap.get(derrick.id);
  assert.ok(dRec?.ctrlRing, 'strategic landmark attaches faction control ring');
  const rot1 = dRec.group.userData.pumpArm.rotation.z;
  fakeRenderer.animTime = 1.4;
  fakeRenderer.syncEntities();
  const rot2 = dRec.group.userData.pumpArm.rotation.z;
  assert.notEqual(rot1, rot2, 'captured Oil Derrick pumpArm rocks smoothly over time');

  w.fx = [dPulse, hPulse];
  fakeRenderer.syncFx();
  const dm = dPulse._mesh, hm = hPulse._mesh;
  assert.ok(dm && scene.children.includes(dm) && hm && scene.children.includes(hm), 'landmarkPulse FX creates 3D expanding wave meshes');
  assert.ok(spawned.length >= 12, 'landmarkPulse emits golden and emerald rising motes');
  dPulse.ttl = 0; hPulse.ttl = 0;
  fakeRenderer.syncFx();
  assert.equal(scene.children.includes(dm), false);
  assert.equal(scene.children.includes(hm), false);
});

test('Minimap 战略油井金边菱标与科技卫星站青蓝信标圆环绘制', context => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const ops = [];
  const makeCtx = () => new Proxy({
    createLinearGradient: () => ({ addColorStop() {} }),
    strokeRect: (...a) => ops.push(['strokeRect', ...a]),
    arc: (...a) => ops.push(['arc', ...a]),
  }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const makeCanvas = () => {
    const ctx = makeCtx();
    return { width: 192, height: 192, getContext: () => ctx, addEventListener() {}, removeEventListener() {} };
  };
  globalThis.document = { createElement: makeCanvas };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  context.after(() => { globalThis.document = prevDoc; globalThis.window = prevWin; });

  const w = createSkirmish(3803, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  w.addBuilding('player', 'derrick', 40, 48);
  w.addBuilding('player', 'uplink', 48, 48);

  const mm = new Minimap(makeCanvas(), w, {});
  ops.length = 0;
  mm.update(null);
  assert.ok(ops.some(o => o[0] === 'strokeRect' && o[1] === -2.1), 'renders gold-rimmed diamond icon for Oil Derrick');
  assert.ok(ops.some(o => o[0] === 'arc' && o[3] === 2.7), 'renders cyan radar beacon ring for Tech Uplink');
  mm.destroy();
});
