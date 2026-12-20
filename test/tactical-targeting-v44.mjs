// PR #44 商业级火控瞄准套件回归测试：
// 1) buildAimBannerData 实时计算超武/支援技能杀伤圈内可见目标数（绝不泄露战争迷雾隐藏敌军），涵盖全瞄准态、EN 零中文与 #aimBanner DOM 唯一
// 2) Renderer.syncHelpers 升级 3D 超武瞄准标尺（蓝军离子炮青蓝 vs 红军核弹猩红分色、贴合地形高程、天顶指引柱）与 F4 航向走廊
// 3) Minimap 在超武/支援瞄准态同步渲染虚线半径圆与白色十字准星

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, ECON, POWERS } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { buildAimBannerData } from '../src/render/ui.js';
import { Minimap } from '../src/render/minimap.js';

function makeCanvasStub() {
  const calls = [];
  const ctx = new Proxy({
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    createLinearGradient: () => ({ addColorStop() {} }),
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args) => { calls.push({ fn: prop, args, fillStyle: target.fillStyle, strokeStyle: target.strokeStyle }); };
    },
  });
  return {
    calls,
    cv: { width: 192, height: 192, getContext: () => ctx, addEventListener() {}, removeEventListener() {} },
  };
}

test('buildAimBannerData 实时锁定杀伤圈可见目标且严防迷雾泄露，双语 EN 零中文且 #aimBanner DOM 唯一', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/id="aimBanner"/g) || []).length, 1, 'index.html declares unique #aimBanner');

  const w = createSkirmish(4401, 'plains', GAME_MODES.classic);
  // 全图置暗，仅点亮 (50, 50) 附近视野，测试迷雾外敌军不被计入
  w.fog.fill(0);
  for (let ty = 46; ty <= 54; ty++) {
    for (let tx = 46; tx <= 54; tx++) w.fog[w.idx(tx, ty)] = 2;
  }
  w.fogVersion++;

  const visibleFoe1 = w.addUnit('enemy', 'tyrant', 50.5, 50.5);
  const visibleFoe2 = w.addUnit('enemy', 'apoc', 52.0, 50.5);
  const fogHiddenFoe = w.addUnit('enemy', 'tyrant', 55.5, 50.5); // 在超武半径 7 内，但位于迷雾中！
  assert.ok(visibleFoe1 && visibleFoe2 && fogHiddenFoe);

  const game = { superTargeting: true, powerTarget: null, mouseTile: { tx: 50, ty: 50 } };
  const supZh = buildAimBannerData(w, game, null, false);
  assert.equal(supZh.mode, 'super');
  assert.equal(supZh.hits, 2, 'counts ONLY visible hostiles inside superweapon blast radius (no fog leak)');
  assert.equal(supZh.hot, true);

  const supEn = buildAimBannerData(w, game, null, true);
  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(supEn.title + supEn.badge + supEn.hint), false, 'EN superweapon aim banner zero CJK');

  // F3 EMP 仅统计载具与防御塔，不误计普通步兵
  w.addUnit('enemy', 'rifle', 50.2, 50.2);
  game.superTargeting = false;
  game.powerTarget = 'emp';
  const empEn = buildAimBannerData(w, game, null, true);
  assert.equal(empEn.hits, 2, 'EMP target count excludes infantry and counts vehicles/turrets only');
  assert.equal(cjk.test(empEn.title + empEn.badge + empEn.hint), false, 'EN EMP aim banner zero CJK');

  // F4 精导空袭统计所有可见敌军（含步兵）
  game.powerTarget = 'airstrike';
  const airEn = buildAimBannerData(w, game, null, true);
  assert.equal(airEn.hits, 3, 'Airstrike counts all visible hostiles (vehicles + infantry) inside radius');
  assert.equal(cjk.test(airEn.title + airEn.badge + airEn.hint), false, 'EN Airstrike aim banner zero CJK');

  // 攻击移动 & 选址部署模式双语检查
  game.powerTarget = null;
  const atkEn = buildAimBannerData(w, game, { attackMove: true }, true);
  assert.equal(atkEn.mode, 'attackmove');
  assert.equal(cjk.test(atkEn.title + atkEn.badge + atkEn.hint), false);

  w.sides.player.placing = 'laser';
  const placeEn = buildAimBannerData(w, game, null, true);
  assert.equal(placeEn.mode, 'place');
  assert.equal(cjk.test(placeEn.title + placeEn.badge + placeEn.hint), false);

  // 观战态自动隐藏
  w.humanSide = null;
  assert.equal(buildAimBannerData(w, game, null, false), null, 'hidden in observer mode');
});

test('Renderer.syncHelpers 构建阵营分色 3D 超武标尺与 F4 航向走廊，并贴合高地地形高程', () => {
  const w = createSkirmish(4402, 'plains', GAME_MODES.classic);
  const scene = new THREE.Scene();
  const game = { superTargeting: true, powerTarget: null, mouseTile: { tx: 42, ty: 44 }, selection: new Set(), hoverId: null };
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, world: w, game, animTime: 1.5,
    terrainField: { heightAt: () => 1.2 },
    syncBuildZone() {}, syncMarkers() {}, syncFormationPreview() {}, syncTeamPings() {},
    syncSmokeClouds() {}, syncDangerTelegraphs() {}, syncWildfiresAndWrecks() {}, syncOreDepletion() {},
    syncQueueLines() {}, syncRangeRings() {},
  });

  // 1) 蓝军天基离子炮瞄准标尺（青蓝色 + 高地高程 1.2 + 0.09）
  fakeRenderer.syncHelpers();
  assert.ok(fakeRenderer.superAimRing && fakeRenderer.superAimRing.visible);
  assert.ok(Math.abs(fakeRenderer.superAimRing.position.y - 1.29) < 0.001, 'superweapon reticle conforms to plateau height');
  assert.equal(fakeRenderer.superAimRing.userData.priMat.color.getHex(), 0x5ef2ff, 'Allied Ion Cannon reticle uses orbital cyan');

  // 2) 切换红军阵营 → 自动切换核打击猩红 + 琥珀金预警分色
  w.sides.player.faction = 'enemy';
  fakeRenderer.syncHelpers();
  assert.equal(fakeRenderer.superAimRing.userData.priMat.color.getHex(), 0xff5a36, 'Soviet Tactical Nuke reticle uses hazard crimson');

  // 3) 切换至 F4 精导空袭 → 超武标尺隐藏、F4 支援标尺与航向走廊显形并按 POWERS.airstrike.radius 缩放
  game.superTargeting = false;
  game.powerTarget = 'airstrike';
  fakeRenderer.syncHelpers();
  assert.equal(fakeRenderer.superAimRing.visible, false);
  assert.ok(fakeRenderer.powerAimRing && fakeRenderer.powerAimRing.visible);
  assert.equal(fakeRenderer.powerAimRing.userData.runway.visible, true, 'F4 airstrike shows directional bomber approach corridor');
  assert.ok(Math.abs(fakeRenderer.powerAimRing.scale.x - POWERS.airstrike.radius) < 0.25);

  // 4) 切换至 F2 卫星扫描 → 航向走廊自动隐藏
  game.powerTarget = 'scan';
  fakeRenderer.syncHelpers();
  assert.equal(fakeRenderer.powerAimRing.userData.runway.visible, false, 'F2 scan hides strike corridor');
});

test('Minimap 在超武与支援瞄准态同步渲染虚线半径圈与十字准星', context => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = { createElement: () => makeCanvasStub().cv };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  context.after(() => { globalThis.document = prevDoc; globalThis.window = prevWin; });

  const w = createSkirmish(4403, 'plains', GAME_MODES.classic);
  const game = { superTargeting: true, powerTarget: null, mouseTile: { tx: 48, ty: 48 }, selection: new Set() };
  const { cv, calls } = makeCanvasStub();
  const mm = new Minimap(cv, w, { x: 48, y: 48 }, game);
  mm.update(null);
  mm.destroy();

  const expectedR = ECON.super.radius * (192 / w.w);
  const aimArc = calls.find(c => c.fn === 'arc' && Math.abs(c.args[2] - expectedR) < 0.5);
  assert.ok(aimArc, 'minimap draws superweapon targeting radius arc');
  assert.ok(calls.some(c => c.fn === 'stroke' && c.strokeStyle === '#5ef2ff'), 'minimap strokes targeting circle in orbital cyan');
  assert.ok(calls.some(c => c.fn === 'stroke' && c.strokeStyle === '#ffffff'), 'minimap draws crisp white center crosshair');
});
