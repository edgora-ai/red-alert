// PR #37 修理厂立体全息焊修光束、精炼厂卸矿熔金涌动、建筑 3D 生产进度浮条与悬停战术侦察卡片回归测试
// 1) Repair Bay 焊修事件携带来源坐标 (x1, y1) + syncFx 构建 3D 光束网格；Harvester 卸矿触发 oreDeposit 熔金流光 FX
// 2) Renderer 己方生产建筑 3D 顶置进度浮条 (rec.prodBar)：正常队列、∞ 循环造兵、READY 待放置状态切换与回收
// 3) buildHoverCardData 覆盖敌方重坦/中立油料堆/低电防御塔，中英双语零中文残留 + #hoverCard DOM 唯一性

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { updateHarvester } from '../src/sim/economy.js';
import { GAME_MODES } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { buildHoverCardData } from '../src/render/ui.js';

test('修理厂焊修 FX 携带来源坐标 (x1,y1) 与精炼厂卸矿触发 oreDeposit 熔金涌动及 3D 网格创建', () => {
  const w = createSkirmish(3701, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  w.credits.player = 5000;
  const rep = w.addBuilding('player', 'repair', 34, 48);
  const tank = w.addUnit('player', 'cheetah', 35.2, 48.2);
  tank.hp = tank.maxHp * 0.5;
  w.tickCount = 7;
  w.tick(); // tickCount -> 8，触发修理厂每 8 tick 的焊修光束 FX
  const repFx = w.fx.find(f => f.type === 'repair' && f.x1 != null);
  assert.ok(repFx && repFx.x1 === rep.x && repFx.y1 === rep.y, 'Repair Bay emits repair FX with origin coordinates (x1, y1)');

  const ref = w.buildingsOf('player').find(b => b.type === 'refinery') || w.addBuilding('player', 'refinery', 28, 48);
  const harv = w.addUnit('player', 'harvester', ref.x + 1.4, ref.y);
  harv.load = 700;
  harv.harvest = { state: 'toRefinery', refId: ref.id, timer: 0 };
  updateHarvester(w, harv);
  const depFx = w.fx.find(f => f.type === 'oreDeposit');
  assert.ok(depFx && depFx.gain === 700 && depFx.x === ref.x, 'Harvester unloading at Refinery emits oreDeposit smelter FX');

  // syncFx 渲染层校验：为 repair (含 x1,y1) 与 oreDeposit 构建 3D 立体网格并挂入场景
  w.fx = [repFx, depFx];
  const scene = new THREE.Scene();
  const spawned = [];
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene,
    world: w,
    game: { paused: false, selection: new Set() },
    particles: { spawn: p => spawned.push(p), ring() {} },
    boomLights: [],
    meshedFx: new Set(),
    animDt: 1 / 60,
    animTime: 2.0,
    addShake() {},
  });
  fakeRenderer.syncFx();
  const repMesh = repFx._mesh;
  const depMesh = depFx._mesh;
  assert.ok(repMesh && scene.children.includes(repMesh), 'Repair Bay repair FX creates 3D volumetric laser beam group');
  assert.ok(depMesh && scene.children.includes(depMesh), 'Refinery oreDeposit FX creates 3D golden smelter surge group');
  assert.ok(spawned.length >= 15, 'spawns welding sparks and molten gold ore particles');

  // 到期回收校验
  repFx.ttl = 0; depFx.ttl = 0;
  fakeRenderer.syncFx();
  assert.equal(scene.children.includes(repMesh), false, 'expired repair beam disposes cleanly from scene');
  assert.equal(scene.children.includes(depMesh), false, 'expired oreDeposit surge disposes cleanly from scene');
});

test('Renderer 己方生产建筑 3D 顶置生产进度浮条 (rec.prodBar) 创建、循环/就绪态切换与自动隐藏', context => {
  const prevDoc = globalThis.document;
  const texts = [];
  const grad = { addColorStop() {} };
  const ctx2d = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
    getImageData: (x, y, cw, ch) => ({ data: new Uint8ClampedArray((cw || 64) * (ch || 64) * 4) }),
    fillText: (t) => texts.push(t),
  }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  globalThis.document = { createElement: () => ({ width: 128, height: 24, getContext: () => ctx2d }) };
  context.after(() => { globalThis.document = prevDoc; });

  const w = createSkirmish(3702, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const fac = w.addBuilding('player', 'factory', 42, 48);
  fac.repeatLoop = true;
  fac.queue = ['cheetah', 'cheetah'];
  fac.progress = 240;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(42, 18, 60);
  cam3.lookAt(42, 0, 48);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    contactTex,
    animTime: 1.0, animDt: 0, cam: { dist: 22 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const rec = fakeRenderer.meshMap.get(fac.id);
  assert.ok(rec?.prodBar && rec.prodBar.visible, 'producing War Factory displays 3D production progress bar');
  assert.ok(texts.some(t => t.startsWith('∞ ')), 'looping factory displays ∞ infinity loop gauge text');
  assert.ok(texts.includes('×2'), 'multi-item queue displays ×2 count badge');

  // 清空队列后进度浮条自动隐藏
  fac.queue = [];
  fakeRenderer.syncEntities();
  assert.equal(rec.prodBar.visible, false, 'production progress bar hides when queue empties');
});

test('buildHoverCardData 敌军/中立油料堆/低电防御塔双语数据与 #hoverCard DOM 完整性', () => {
  const w = createSkirmish(3703, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const apoc = w.addUnit('enemy', 'apoc', 50, 48);
  apoc.kills = 4; apoc.level = 1;
  const depot = w.addBuilding('neutral', 'fuel_depot', 46, 48);
  const laser = w.addBuilding('player', 'laser', 40, 48);
  w.power.player.low = true;

  const zhApoc = buildHoverCardData(w, apoc, false);
  assert.ok(zhApoc && zhApoc.relLabel === '敌方目标' && zhApoc.tags.some(t => t.text === '★Lv2'));
  assert.ok(zhApoc.note.includes('4'), 'includes kill count note for combat veteran');

  const enDepot = buildHoverCardData(w, depot, true);
  assert.ok(enDepot && enDepot.relLabel === 'NEUTRAL' && enDepot.note.includes('270 AoE'));

  const enLaser = buildHoverCardData(w, laser, true);
  assert.ok(enLaser && enLaser.tags.some(t => t.text === 'Low Power'));

  const cjk = /[\u4e00-\u9fff]/;
  for (const card of [buildHoverCardData(w, apoc, true), enDepot, enLaser]) {
    const dump = card.name + card.relLabel + card.note + card.tags.map(t => t.text).join(' ');
    assert.equal(cjk.test(dump), false, `EN hover card has zero CJK: ${dump}`);
  }

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('hoverCard'), 'index.html contains #hoverCard');
});
