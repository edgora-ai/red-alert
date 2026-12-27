// PR #41 3D 矿晶随开采动态缩减清场、高清全息建造网格外廓与 F1 武器护甲克制速查矩阵回归测试
// 1) buildDeco 建立 oreLookup + syncOreDepletion 按剩余矿量分阶缩放 3D 矿晶，采空后缩放归零清场
// 2) syncBuildZone 使用 6px/tile 高清画布 + NearestFilter + 发光外廓边界描边
// 3) helpManualHtml 同步 F4/Tab/Shift+1..9/循环造兵/攻击集结 与 DAMAGE_MULT 克制速查表，EN 零中文残留

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, T, ECON } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

test('3D 矿晶随开采实时缩减并在枯竭时清零矩阵 (syncOreDepletion)', () => {
  const w = createSkirmish(4101, 'plains', GAME_MODES.classic);
  const idx = w.idx(40, 48);
  w.tiles[idx] = T.ORE;
  w.ore[idx] = ECON.orePerTile;

  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const local = new THREE.Matrix4();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    world: w,
    oreLookup: [{
      idx, maxOre: ECON.orePerTile, meshes: [im], locals: [local], index: 0,
      x: 40.5, y: 0, z: 48.5, sx: 1, sy: 1, sz: 1, ry: 0, lastTier: 4,
    }],
  });

  // 1) 采至 25% → 矿晶缩至低矮残簇 (tier=1, sy = 0.42)
  w.ore[idx] = Math.round(ECON.orePerTile * 0.25);
  fakeRenderer.syncOreDepletion(true);
  assert.equal(fakeRenderer.oreLookup[0].lastTier, 1);
  const m1 = new THREE.Matrix4();
  im.getMatrixAt(0, m1);
  const scale1 = new THREE.Vector3().setFromMatrixScale(m1);
  assert.ok(scale1.y > 0.35 && scale1.y < 0.5, `depleted crystal shrinks visibly: sy=${scale1.y}`);

  // 2) 矿格采空 → 缩放矩阵归零清场 (tier=0)
  w.ore[idx] = 0;
  w.tiles[idx] = T.GRASS;
  fakeRenderer.syncOreDepletion(true);
  assert.equal(fakeRenderer.oreLookup[0].lastTier, 0);
  const m0 = new THREE.Matrix4();
  im.getMatrixAt(0, m0);
  const scale0 = new THREE.Vector3().setFromMatrixScale(m0);
  assert.equal(scale0.y, 0, 'exhausted ore tile hides 3D crystal completely');
});

test('syncBuildZone 构建 6px/tile 高清全息网格画布、NearestFilter 与发光外廓描边', context => {
  const prevDoc = globalThis.document;
  const rects = [];
  const ctx2d = {
    fillStyle: '',
    clearRect() {},
    fillRect(x, y, rw, rh) { rects.push({ x, y, rw, rh, style: this.fillStyle }); },
  };
  let createdW = 0, createdH = 0;
  globalThis.document = {
    createElement: () => ({
      set width(v) { createdW = v; }, get width() { return createdW; },
      set height(v) { createdH = v; }, get height() { return createdH; },
      getContext: () => ctx2d,
    }),
  };
  context.after(() => { globalThis.document = prevDoc; });

  const w = createSkirmish(4102, 'plains', GAME_MODES.classic);
  const scene = new THREE.Scene();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), { scene, world: w });

  fakeRenderer.syncBuildZone('power');
  assert.equal(createdW, w.w * 6, 'uses high-res 6px/tile placement grid canvas');
  assert.equal(createdH, w.h * 6);
  assert.equal(fakeRenderer.buildZoneTex.magFilter, THREE.NearestFilter, 'uses crisp NearestFilter for sharp grid edges');
  assert.equal(fakeRenderer.buildZonePlane.visible, true);
  assert.ok(rects.some(r => r.style.includes('0.96')), 'draws bright outer perimeter highlight along buildable boundary');

  fakeRenderer.syncBuildZone(null);
  assert.equal(fakeRenderer.buildZonePlane.visible, false);
});

test('F1 指挥官手册同步最新职业热键与武器护甲克制速查矩阵且 EN 零中文残留', () => {
  const zh = helpManualHtml('zh');
  assert.ok(zh.includes('F2 / F3 / F4') && zh.includes('Tab / Shift+Tab') && zh.includes('Shift+数字追加') && zh.includes('循环造兵'));
  assert.ok(zh.includes('武器与护甲克制速查矩阵') && zh.includes('130%') && zh.includes('150%'));

  const en = helpManualHtml('en');
  assert.ok(en.includes('F2 / F3 / F4') && en.includes('Tab / Shift+Tab') && en.includes('Shift+# append') && en.includes('Loop Production'));
  assert.ok(en.includes('ARMOR &amp; WEAPON COUNTER MATRIX') && en.includes('130%') && en.includes('150%'));
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'EN Field Manual has zero CJK characters');
});
