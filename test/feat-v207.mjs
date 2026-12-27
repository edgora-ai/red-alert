import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { stampCrater } from '../src/sim/terrainOps.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { Renderer } from '../src/render/renderer.js';
import { Sound } from '../src/audio/audio.js';
import { GAME_MODES } from '../src/config.js';

test('V207-1: stampCrater 确定性记录 createdAt、派发 craterFormed 事件并支持存档快照无损往返', () => {
  const m = createMatch({ seed: 20701, mapKey: 'plains', modeKey: 'classic' });
  const w = m.world;
  w.tickCount = 320;
  w.events.length = 0;
  const cr = stampCrater(w, 44.2, 44.8, 2.4);
  assert.ok(cr && cr.createdAt === 320, '新弹坑必须确定性记录 createdAt 帧号');
  assert.equal(w.events.some(e => e.type === 'craterFormed' && e.x === cr.x && e.y === cr.y), true,
    '大型弹坑形成应派发 craterFormed 声效事件');

  // 快照往返保留 createdAt 与半径
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.craters.length, 1);
  assert.equal(restored.match.world.craters[0].createdAt, 320);

  // audio.play('craterFormed') 无异常
  const s = new Sound();
  assert.doesNotThrow(() => s.play({ type: 'craterFormed', x: cr.x, y: cr.y, r: cr.r }));
});

test('V207-2: syncPersistentCraters 严守战争迷雾（未探明黑雾隐藏、已探明显示）、新坑余烬 15s 冷却、复用 shared 几何体零泄漏', () => {
  const w = createSkirmish(20702, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // 基地旁（已探明可见）弹坑 + 遥远黑雾（fog=0）弹坑
  w.tickCount = 100;
  const visCr = stampCrater(w, yard.x + 2, yard.y + 2, 2.4);
  const fogCr = stampCrater(w, 85, 85, 2.6);
  w.updateFog();
  assert.equal(w.fog[w.idx(Math.floor(fogCr.x), Math.floor(fogCr.y))], 0, '远端测试弹坑处于黑雾中');

  const fakeR = {
    scene: new THREE.Scene(),
    animTime: 1.0,
    terrainField: { heightAt: () => 1.5 },
    _getCraterTex: () => null,
  };
  Renderer.prototype.syncPersistentCraters.call(fakeR, w);
  assert.equal(fakeR.craterMeshPool.length, 1, '黑雾中弹坑严禁生成/暴露 3D 弹坑网格');
  const item = fakeR.craterMeshPool[0];
  assert.equal(item.g.visible, true);
  assert.equal(item.g.position.y, 1.5, '3D 弹坑严格贴合高地 groundY');
  assert.equal(item.ember.visible, true, '新砸出的弹坑前 15s 显示余烬微光');
  assert.equal(fakeR._craterPitGeo.userData.shared, true);
  assert.equal(fakeR._craterBermGeo.userData.shared, true);
  assert.equal(fakeR._craterEmberGeo.userData.shared, true);

  // 经过 500 tick（>15s）余烬冷却熄灭，弹坑本体仍持久保留作为掩体地形伤痕；未选步兵调用 syncCraterCoverOverlay 不得隐藏 3D 弹坑
  w.tickCount = 620;
  Renderer.prototype.syncPersistentCraters.call(fakeR, w);
  Renderer.prototype.syncCraterCoverOverlay.call(fakeR, { selection: new Set() }, w);
  assert.equal(item.g.visible, true, '未选步兵时持久 3D 弹坑不得被 syncCraterCoverOverlay 隐藏');
  assert.equal(item.ember.visible, false, '15s 后弹坑余烬自然冷却熄灭');
  assert.ok(visCr.r >= 1.5);
});
