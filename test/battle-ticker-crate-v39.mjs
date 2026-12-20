// PR #39 实时可点击战地简报栏 (#battleTicker)、补给箱 3D 金色全息天柱与职业 RTS Shift+1..9 编队追加回归测试
// 1) recordChronicle 坐标持久化 + collectBattleTicker 近 14s 过滤/上限 3 条/双语零中文残留 + #battleTicker DOM 唯一性
// 2) syncCratesAndZones 为战术补给箱构建 3D 金色天柱 (beacon + beaconCore) 与外扩金波环 (ripple) 并随拾取完整回收
// 3) Input.onKey Shift+1..9（含真实键盘 e.code='Digit1', e.key='!'）无损追加新单位至编队并自动剔除阵亡与去重

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { recordChronicle, onUnitPromoted } from '../src/sim/chronicle.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { collectBattleTicker } from '../src/render/ui.js';
import { Renderer } from '../src/render/renderer.js';
import { Input } from '../src/render/input.js';

test('recordChronicle 坐标透传、collectBattleTicker 时效过滤与双语 EN 零中文校验及 #battleTicker DOM 完整性', () => {
  const w = createSkirmish(3901, 'plains', GAME_MODES.classic);
  w.tickCount = 100;
  recordChronicle(w, 'capture', { zh: '旧战报', en: 'Old event', x: 20, y: 20 });

  w.tickCount = 900; // 超过 14s (420 ticks) 窗口，旧战报自然淡出
  assert.equal(collectBattleTicker(w, false).length, 0, 'events older than 14s expire cleanly from live ticker');

  const ace = w.addUnit('player', 'cheetah', 44.2, 51.8);
  ace.level = 2;
  onUnitPromoted(w, ace);
  recordChronicle(w, 'crate', { zh: '战术补给箱空投至中场（×2）！', en: 'Tactical supply crate drop inbound (×2)!', x: 48.5, y: 48.5 });
  recordChronicle(w, 'capture', { zh: '成功占领战略油井（启采奖金 +$500）！', en: 'Captured strategic Oil Derrick (+$500 bonus)!', x: 36.0, y: 46.0 });
  recordChronicle(w, 'bridge', { zh: '跨河大桥坍塌！', en: 'Strategic bridge collapsed!', x: 48.0, y: 48.0 });

  const zh = collectBattleTicker(w, false);
  assert.equal(zh.length, 3, 'caps live battle ticker to 3 newest entries');
  assert.deepEqual(zh.map(r => r.kind), ['crate', 'capture', 'bridge'], 'ordered oldest-to-newest for the 3 newest items');
  assert.equal(zh[0].x, 48.5);
  assert.equal(zh[0].y, 48.5);

  const en = collectBattleTicker(w, true);
  const cjk = /[\u4e00-\u9fff]/;
  for (const r of en) {
    assert.equal(cjk.test(r.text + r.clock), false, `EN ticker row has zero CJK: ${r.text}`);
  }

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('battleTicker'), 'index.html contains #battleTicker');
});

test('syncCratesAndZones 为补给箱构建 3D 金色全息天柱与外扩波环，拾取后完整回收', () => {
  const w = createSkirmish(3902, 'plains', GAME_MODES.classic);
  w.crates.push({ id: 77, x: 48.5, y: 48.5, drop: 0, maxDrop: 36, ttl: 600 });

  const scene = new THREE.Scene();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene,
    world: w,
    animTime: 1.5,
  });
  fakeRenderer.syncCratesAndZones();
  const cg = fakeRenderer.crateMeshes.get(77);
  assert.ok(cg && cg.userData.beacon && cg.userData.beaconCore && cg.userData.ripple, 'crate spawns 3D golden sky-beacon, core & expanding radar ripple');
  assert.ok(scene.children.includes(cg));

  // 拾取清除补给箱 → 完整回收场景网格
  w.crates.length = 0;
  fakeRenderer.syncCratesAndZones();
  assert.equal(fakeRenderer.crateMeshes.has(77), false);
  assert.equal(scene.children.includes(cg), false);
});

test('Input.onKey Shift+1..9（含真实键盘 e.code="Digit1"）无损追加编队成员并去重剔除阵亡', () => {
  const w = createSkirmish(3903, 'plains', GAME_MODES.classic);
  const t1 = w.addUnit('player', 'cheetah', 30, 48);
  const t2 = w.addUnit('player', 'cheetah', 32, 48);
  const deadT = w.addUnit('player', 'rifle', 34, 48);
  w.killEntity(deadT);

  const game = { selection: new Set([t2.id]), keybinds: {} };
  const fakeInput = Object.assign(Object.create(Input.prototype), {
    world: w,
    game,
    keys: new Set(),
    groups: { '1': [t1.id, deadT.id] },
    sound: { play() {}, unlock() {} },
    updateCursorState() {},
  });

  // 模拟真实浏览器按下 Shift+1（e.key === '!', e.code === 'Digit1', shiftKey: true）
  fakeInput.onKey({ key: '!', code: 'Digit1', shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual(fakeInput.groups['1'], [t1.id, t2.id], 'Shift+1 appends t2 to Group 1 and prunes dead unit');
  assert.deepEqual([...game.selection], [t1.id, t2.id], 'selection updates to combined Group 1');

  // 再次 Shift+1 自动去重
  fakeInput.onKey({ key: '!', code: 'Digit1', shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual(fakeInput.groups['1'], [t1.id, t2.id], 'repeated Shift+1 does not duplicate unit IDs');
});
