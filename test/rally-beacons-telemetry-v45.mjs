// PR #45 贴合高地地形战术遥测、多建筑 3D 集结旗杆信标与顶栏电力/经济实时悬浮卡片回归测试
// 1) syncMarkers 贴合地形高程并支持 4 色语义信标（move/attack/patrol/special）；syncQueueLines 翻越坡道采样不穿模
// 2) syncHelpers 支持同时选中多座生产建筑并行绘制 3D 集结旗杆信标与贴地抛物弧线（攻收集结橙红 / 行军集结翠绿）
// 3) buildPowerTooltipHtml / buildEconomyTooltipHtml 准确汇总发电/负荷/炮塔离线/矿车/油井被动产出，EN 零中文残留

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { buildPowerTooltipHtml, buildEconomyTooltipHtml } from '../src/render/ui.js';

test('syncMarkers 贴合高地地形高程并支持四色语义标记 (move/attack/patrol/special)', () => {
  const scene = new THREE.Scene();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene,
    markerPool: [],
    terrainField: { heightAt: (x) => (x >= 30 ? 0.95 : 0) },
    game: {
      paused: true,
      markers: [
        { x: 32, y: 40, type: 'patrol', ttl: 20, max: 30 },
        { x: 35, y: 42, type: 'special', ttl: 20, max: 30 },
        { x: 18, y: 40, type: 'move', ttl: 20, max: 30 },
      ],
    },
  });

  fakeRenderer.syncMarkers();
  assert.equal(fakeRenderer.markerPool.length, 3);
  assert.ok(Math.abs(fakeRenderer.markerPool[0].position.y - 1.02) < 0.001, 'patrol marker lifts onto plateau height');
  assert.equal(fakeRenderer.markerPool[0].material.color.getHex(), 0x5ef2ff, 'patrol marker uses electric cyan');
  assert.equal(fakeRenderer.markerPool[1].material.color.getHex(), 0xffd65c, 'special marker uses warm gold');
  assert.ok(Math.abs(fakeRenderer.markerPool[2].position.y - 0.07) < 0.001, 'flat ground marker keeps exact 0.07 height');
  assert.equal(fakeRenderer.markerPool[2].material.color.getHex(), 0x7ee787, 'move marker preserves emerald hex');
});

test('syncHelpers 多建筑并行渲染 3D 集结旗杆信标 (rallyPool) 并区分攻收集结与行军集结', () => {
  const w = createSkirmish(4502, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const bar = w.addBuilding('player', 'barracks', yard.x + 4, yard.y);
  const fac = w.addBuilding('player', 'factory', yard.x + 8, yard.y);
  bar.rally = { x: yard.x + 12, y: yard.y - 3, attackMove: false };
  fac.rally = { x: yard.x + 15, y: yard.y + 4, attackMove: true };

  const scene = new THREE.Scene();
  const game = { selection: new Set([bar.id, fac.id]), hoverId: null, mouseTile: null };
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, world: w, game, animTime: 1.4,
    terrainField: { heightAt: (x) => (x > yard.x + 10 ? 0.8 : 0) },
    syncBuildZone() {}, syncMarkers() {}, syncFormationPreview() {}, syncTeamPings() {},
    syncSmokeClouds() {}, syncDangerTelegraphs() {}, syncWildfiresAndWrecks() {}, syncOreDepletion() {},
    syncQueueLines() {}, syncRangeRings() {},
  });

  fakeRenderer.syncHelpers();
  assert.equal(fakeRenderer.rallyPool.length, 2, 'renders rally beacons for ALL selected production buildings');
  assert.equal(fakeRenderer.rallyPool[0].beacon.visible, true);
  assert.equal(fakeRenderer.rallyPool[1].beacon.visible, true);
  assert.equal(fakeRenderer.rallyPool[0].flagMat.color.getHex(), 0x5ef29e, 'move rally pennant is emerald');
  assert.equal(fakeRenderer.rallyPool[1].flagMat.color.getHex(), 0xff6e3a, 'attack-move rally pennant is orange-crimson');
  assert.ok(Math.abs(fakeRenderer.rallyPool[1].beacon.position.y - 0.8) < 0.001, 'rally flagpole plants cleanly on plateau height');

  // 取消选中 → 两个集结信标均隐藏
  game.selection.clear();
  fakeRenderer.syncHelpers();
  assert.equal(fakeRenderer.rallyPool[0].beacon.visible, false);
  assert.equal(fakeRenderer.rallyPool[1].beacon.visible, false);
});

test('顶栏电力网格与战区经济实时悬浮卡片 (buildPowerTooltipHtml / buildEconomyTooltipHtml) 精确统计且 EN 零中文', () => {
  const w = createSkirmish(4503, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', yard.x + 4, yard.y);
  w.addBuilding('player', 'laser', yard.x + 7, yard.y);
  w.addBuilding('player', 'derrick', yard.x + 4, yard.y + 5);
  w.tick();
  w.stats.player.mined = 4250;

  const pZh = buildPowerTooltipHtml(w, false);
  const pEn = buildPowerTooltipHtml(w, true);
  assert.ok(pZh.includes('基地电网遥测') && pZh.includes('燃气电厂') && pZh.includes('激光防御塔'));
  assert.ok(pEn.includes('BASE POWER GRID') && pEn.includes('Power Plant') && pEn.includes('Laser'));

  // 低电场景验证炮塔离线与产速 50% 告警
  w.power.player.demand = w.power.player.supply + 40;
  w.power.player.low = true;
  const pLowEn = buildPowerTooltipHtml(w, true);
  assert.ok(pLowEn.includes('LOW POWER') && pLowEn.includes('50%') && pLowEn.includes('OFFLINE'));

  const eZh = buildEconomyTooltipHtml(w, false);
  const eEn = buildEconomyTooltipHtml(w, true);
  assert.ok(eZh.includes('战区经济遥测') && eZh.includes('4,250') && eZh.includes('+$75 / 5s'));
  assert.ok(eEn.includes('WAR ECONOMY') && eEn.includes('4,250') && eEn.includes('+$75 / 5s'));

  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(pEn + pLowEn + eEn), false, 'EN power & economy hover popovers have zero CJK');
});
