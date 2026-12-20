// PR #43 经典建筑自修 3D 扳手浮标 (repairIcon)、集火目标 3D 猩红锁敌框 (targetLock) 与小地图书签图钉/选中高亮回归测试
// 1) Renderer 为开启自修且受损的己方建筑显示共享纹理 3D 金翠扳手标牌，满血或关修自动隐藏，敌方自修不泄露
// 2) Renderer 为当前选中友军明确集火的目标渲染 3D 猩红四翼旋转锁敌框，取消选中隐藏，阵亡完整释放场景网格
// 3) Minimap 绘制选中单位亮白青光环高亮与 Alt+1..4 黄金编号书签图钉，且 Input 保存书签同步写入 game.camBookmarks

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { Minimap } from '../src/render/minimap.js';
import { Input } from '../src/render/input.js';

function makeCanvasStub() {
  const calls = [];
  const ctx = new Proxy({
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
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

test('Renderer 建筑自修 3D 金翠扳手浮标 (repairIcon)：受损自修显示、满血/关修隐藏、敌方不泄露', context => {
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => makeCanvasStub().cv };
  context.after(() => { globalThis.document = prevDoc; });

  const w = createSkirmish(4301, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const myYard = w.buildingsOf('player')[0];
  const foeYard = w.buildingsOf('enemy')[0];
  myYard.hp = myYard.maxHp * 0.6;
  myYard.repairSelf = true;
  foeYard.hp = foeYard.maxHp * 0.5;
  foeYard.repairSelf = true;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(myYard.x, 18, myYard.y + 12);
  cam3.lookAt(myYard.x, 0, myYard.y);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {}, buildDust() {} },
    contactTex,
    animTime: 1.2, animDt: 0, cam: { dist: 20 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const myRec = fakeRenderer.meshMap.get(myYard.id);
  const foeRec = fakeRenderer.meshMap.get(foeYard.id);
  assert.ok(myRec?.repairIcon && myRec.repairIcon.visible, 'repairing friendly building displays 3D holo-wrench badge');
  assert.equal(myRec.repairIcon.material.map.userData.shared, true, 'wrench texture is marked shared for safe disposal');
  assert.ok(!foeRec?.repairIcon || !foeRec.repairIcon.visible, 'hostile building repair badge is not leaked to player');

  // 满血后扳手浮标自动隐藏
  myYard.hp = myYard.maxHp;
  fakeRenderer.syncEntities();
  assert.equal(myRec.repairIcon.visible, false, 'wrench badge hides automatically when building reaches full HP');
});

test('Renderer 集火目标 3D 猩红四翼锁敌准星框 (targetLock)：锁定高亮、脱选隐藏、阵亡释放', context => {
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => makeCanvasStub().cv, getElementById: () => null };
  context.after(() => { globalThis.document = prevDoc; });

  const w = createSkirmish(4302, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const ally = w.addUnit('player', 'prism', 38, 48);
  const foe = w.addUnit('enemy', 'apoc', 43, 48);
  ally.order = { type: 'attack', targetId: foe.id };

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(41, 18, 60);
  cam3.lookAt(41, 0, 48);
  const contactTex = new THREE.Texture();
  const game = { selection: new Set([ally.id]), hoverId: null };
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w, game,
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    contactTex,
    animTime: 2.0, animDt: 0, cam: { dist: 20 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const foeRec = fakeRenderer.meshMap.get(foe.id);
  assert.ok(foeRec?.targetLock && foeRec.targetLock.visible, 'explicitly focus-fired hostile renders 3D crimson target-lock bracket');
  assert.equal(foeRec.targetLock.children.length, 8, 'target-lock bracket has 4 crimson corner arcs + 4 radial ticks');

  // 取消选中我方单位 → 锁敌框立即隐藏
  game.selection.clear();
  fakeRenderer.syncEntities();
  assert.equal(foeRec.targetLock.visible, false, 'target-lock bracket hides when attacking squad is deselected');

  // 目标阵亡 → 完整从场景移除并释放
  game.selection.add(ally.id);
  fakeRenderer.syncEntities();
  const lockGroup = foeRec.targetLock;
  w.killEntity(foe);
  fakeRenderer.syncEntities();
  assert.equal(scene.children.includes(lockGroup), false, 'destroyed target removes targetLock from scene');
});

test('Minimap 绘制选中单位高亮与 Alt+1..4 黄金书签编号图钉，Input 保存同步 game.camBookmarks', context => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = { createElement: () => makeCanvasStub().cv, getElementById: () => null };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  context.after(() => { globalThis.document = prevDoc; globalThis.window = prevWin; });

  const w = createSkirmish(4303, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const tank = w.addUnit('player', 'cheetah', 30, 46);
  const cam = { x: 42, y: 50, dist: 20, yaw: 0.35 };
  const game = { selection: new Set([tank.id]), keybinds: {} };

  // Input 保存 2 个书签（1 号与 3 号）并同步到 game.camBookmarks
  const fakeInput = Object.assign(Object.create(Input.prototype), {
    world: w, game, cam, keys: new Set(), groups: {}, camBookmarks: {},
    sound: { play() {}, unlock() {} }, updateCursorState() {},
  });
  fakeInput.onKey({ key: '⁄', code: 'Digit1', altKey: true, shiftKey: true, preventDefault() {} }, true);
  cam.x = 72; cam.y = 26;
  fakeInput.onKey({ key: '‹', code: 'Digit3', altKey: true, shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual(game.camBookmarks['1'], { x: 42, y: 50 });
  assert.deepEqual(game.camBookmarks['3'], { x: 72, y: 26 });

  const { cv, calls } = makeCanvasStub();
  const mm = new Minimap(cv, w, cam, game);
  mm.update(null);
  mm.destroy();

  const selArcs = calls.filter(c => c.fn === 'arc' && c.fillStyle === '#ffffff' && c.strokeStyle === '#5eeeff');
  assert.ok(selArcs.length >= 1, 'minimap highlights selected squad with bright white-cyan ring');
  const pinTexts = calls.filter(c => c.fn === 'fillText' && c.fillStyle === '#ffe988').map(c => c.args[0]);
  assert.deepEqual(pinTexts, ['1', '3'], 'minimap renders numbered gold bookmark pins for saved Alt+1..4 slots');
});
