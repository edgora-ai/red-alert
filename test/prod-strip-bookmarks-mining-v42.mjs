// PR #42 全局在产产线监视带 (#prodStrip)、3D 采矿车金色抽取光束 (mineBeam) 与职业 RTS Alt+1..4 镜头书签回归测试
// 1) collectProductionQueues 跨页汇总建造厂(就绪)/兵营/战车工厂(循环)/雷达(研发) 4 条产线，双语零中文且 #prodStrip DOM 唯一
// 2) Renderer 为正在开采的采矿车渲染 3D 金色晶矿抽取光束与地面熔金环，返航/空闲自动隐藏，阵亡完整回收
// 3) Input.onKey 支持 Shift+Alt+1..4 (含 macOS e.key='¡'/e.code='Digit1') 保存镜头书签、Alt+1..4 瞬移（含观战态）与 EN 零中文

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, BUILDINGS, buildTicks } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { collectProductionQueues } from '../src/render/ui.js';
import { Input } from '../src/render/input.js';
import { translateZhToEn, helpManualHtml } from '../src/i18nCatalog.js';

test('collectProductionQueues 跨页汇总四产线（含就绪/循环/进度）、双语零中文且 #prodStrip DOM 唯一', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/id="prodStrip"/g) || []).length, 1, 'index.html declares unique #prodStrip');

  const w = createSkirmish(4201, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const bar = w.addBuilding('player', 'barracks', yard.x + 4, yard.y);
  const fac = w.addBuilding('player', 'factory', yard.x + 8, yard.y);
  const rad = w.addBuilding('player', 'radar', yard.x + 4, yard.y + 4);

  // 1) 建造厂：激光塔就绪待放
  yard.queue = ['laser'];
  yard.progress = buildTicks(BUILDINGS.laser);
  w.sides.player.placing = 'laser';
  // 2) 兵营：2 名火箭兵队列中
  bar.queue = ['rocket', 'rocket'];
  bar.progress = 30;
  // 3) 战车工厂：循环造兵开启
  fac.queue = ['cheetah', 'cheetah', 'prism'];
  fac.progress = 45;
  fac.repeatLoop = true;
  // 4) 雷达：研发穿甲弹头
  rad.queue = ['ap'];
  rad.progress = 60;

  const zh = collectProductionQueues(w, false);
  assert.equal(zh.length, 4, 'aggregates all 4 active production lines across tabs');
  assert.deepEqual(zh.map(r => r.bType), ['yard', 'barracks', 'factory', 'radar'], 'sorted in B -> N -> C -> K tab order');
  assert.equal(zh[0].ready, true);
  assert.equal(zh[0].pct, 100);
  assert.equal(zh[1].count, 2);
  assert.equal(zh[2].loop, true);
  assert.equal(zh[2].count, 3);
  assert.equal(zh[3].tab, 'tech');

  const en = collectProductionQueues(w, true);
  const cjk = /[\u4e00-\u9fff]/;
  for (const r of en) {
    assert.equal(cjk.test(r.name), false, `EN production strip name has zero CJK: ${r.name}`);
  }

  // 观战态或结算态隐藏
  w.humanSide = null;
  assert.equal(w.observing, true);
  assert.deepEqual(collectProductionQueues(w, false), [], 'hidden in observer mode');
});

test('Renderer 为采矿中矿车渲染 3D 金色晶矿抽取光束 (mineBeam)，离矿隐藏、阵亡释放', () => {
  const w = createSkirmish(4202, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', 34, 48);
  harv.harvest = { state: 'loading', tx: 35, ty: 48 };
  harv.load = 180;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(harv.x, 18, harv.y + 12);
  cam3.lookAt(harv.x, 0, harv.y);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    contactTex,
    animTime: 1.5, animDt: 0, cam: { dist: 20 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const rec = fakeRenderer.meshMap.get(harv.id);
  assert.ok(rec?.mineBeam && rec.mineBeam.visible, 'active harvesting Harvester renders 3D golden extraction beam');
  assert.ok(rec.mineBeam.userData.outer && rec.mineBeam.userData.core && rec.mineBeam.userData.ring, 'beam includes outer plasma cone, bright core, and ground ring');

  // 满载返航 → 光束自动隐藏
  harv.harvest.state = 'toRefinery';
  fakeRenderer.syncEntities();
  assert.equal(rec.mineBeam.visible, false, 'extraction beam hides when returning to refinery');

  // 阵亡销毁 → 完整从实体分组移除并释放
  const group = rec.group;
  w.killEntity(harv);
  fakeRenderer.syncEntities();
  assert.equal(rec.mineBeam, null, 'disposeEntity clears mineBeam reference');
  assert.equal(scene.children.includes(group), false, 'destroyed Harvester removed from scene');
});

test('Input Alt+1..4 镜头位置书签：兼容 macOS e.code、支持观战态与 EN 零中文', () => {
  const w = createSkirmish(4203, 'plains', GAME_MODES.classic);
  const cam = { x: 24.5, y: 52.0, dist: 20, yaw: 0.35 };
  const game = { selection: new Set(), keybinds: {}, userCam: false };
  const fakeInput = Object.assign(Object.create(Input.prototype), {
    world: w,
    game,
    cam,
    keys: new Set(),
    groups: {},
    camBookmarks: {},
    sound: { play() {}, unlock() {} },
    updateCursorState() {},
  });

  // 未设书签按 Alt+1 给出引导提示且不移动镜头
  fakeInput.onKey({ key: '¡', code: 'Digit1', altKey: true, preventDefault() {} }, true);
  assert.equal(cam.x, 24.5);
  const emptyMsg = w.messages.at(-1)?.text || '';
  assert.ok(emptyMsg.includes('#1'), 'prompts when pressing unset bookmark');
  const enEmpty = translateZhToEn(emptyMsg);
  assert.equal(/[\u4e00-\u9fff]/.test(enEmpty), false, `EN empty bookmark prompt zero CJK: ${enEmpty}`);

  // Shift+Alt+1（模拟 macOS 特殊字符 key='⁄', code='Digit1'）保存镜头位置
  fakeInput.onKey({ key: '⁄', code: 'Digit1', altKey: true, shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual(fakeInput.camBookmarks['1'], { x: 24.5, y: 52.0 });
  const savedMsg = w.messages.at(-1)?.text || '';
  const enSaved = translateZhToEn(savedMsg);
  assert.ok(enSaved.includes('Camera bookmark #1'), `EN saved bookmark prompt translated: ${enSaved}`);
  assert.equal(/[\u4e00-\u9fff]/.test(enSaved), false, 'EN saved bookmark prompt zero CJK');

  // 拖屏到别处，甚至切换到观战模式，Alt+1 依旧一键瞬移回 (24.5, 52.0)
  cam.x = 78.0; cam.y = 14.0;
  w.humanSide = null;
  assert.equal(w.observing, true);
  fakeInput.onKey({ key: '¡', code: 'Digit1', altKey: true, preventDefault() {} }, true);
  assert.equal(cam.x, 24.5);
  assert.equal(cam.y, 52.0);
  assert.equal(game.userCam, true);

  // 手册文档含 Alt+1–4 且 EN 零中文
  const helpEn = helpManualHtml('en');
  assert.ok(helpEn.includes('Alt+1–4') && helpEn.includes('Camera Bookmarks'));
  assert.equal(/[\u4e00-\u9fff]/.test(helpEn), false, 'EN manual has zero CJK');
});
