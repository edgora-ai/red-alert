// PR #33 指挥官精细微操与战场态势可读性回归测试：
// 1) computeSelectedRangeSpec：防御塔、架设/高地增益、驻防堡垒、野战医院 6 格急救圈、易爆油料堆 4.2 格爆破杀伤圈
// 2) Input.cycleSubgroup：职业 RTS Tab 混编兵种按战术优先级循环切换（英雄 > 旗舰 > 火炮 > 特种 > 装甲 > 步兵）并自动还原整编
// 3) Renderer.syncRangeRings & syncQueueLines：悬停油料堆热压圈、驻防地堡射程圈、分色指令连线（攻击红/焊修翠绿/占领金）

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { BUILDINGS, GAME_MODES, T, TERRAIN_RULES } from '../src/config.js';
import { computeSelectedRangeSpec, Renderer } from '../src/render/renderer.js';
import { Input } from '../src/render/input.js';

test('computeSelectedRangeSpec 精确覆盖油料堆爆破圈、驻防堡垒、野战医院、火炮架设与最小射程盲区', () => {
  const w = createSkirmish(3301, 'plains', GAME_MODES.classic);
  const depot = w.addBuilding('neutral', 'fuel_depot', 46, 46);
  const depSpec = computeSelectedRangeSpec(w, depot);
  assert.equal(depSpec.range, BUILDINGS.fuel_depot.blastRadius);
  assert.equal(depSpec.color, 0xff7a28);

  const hosp = w.addBuilding('player', 'hospital', 48, 48);
  const hospSpec = computeSelectedRangeSpec(w, hosp);
  assert.equal(hospSpec.range, TERRAIN_RULES.hospital.nearRadius);
  assert.equal(hospSpec.color, 0x4effb4);

  const mlrs = w.addUnit('player', 'mlrs', 40.5, 50.5);
  const baseSpec = computeSelectedRangeSpec(w, mlrs);
  assert.equal(baseSpec.minRange, 4);
  assert.equal(baseSpec.boosted, false);
  mlrs.sieged = true;
  const siegeSpec = computeSelectedRangeSpec(w, mlrs);
  assert.ok(siegeSpec.range > baseSpec.range + 2.0, 'sieged MLRS shows expanded range ring');
  assert.equal(siegeSpec.boosted, true);
  assert.equal(siegeSpec.color, 0xffd866);

  const bkr = w.addBuilding('player', 'bunker_civ', 52, 48);
  assert.equal(computeSelectedRangeSpec(w, bkr), null, 'empty bunker has no firing range ring');
  const rocket = w.addUnit('player', 'rocket', 52.5, 48.5);
  bkr.garrison = [rocket.id];
  const bkrSpec = computeSelectedRangeSpec(w, bkr);
  assert.ok(bkrSpec && bkrSpec.range >= 5.5 + TERRAIN_RULES.garrison.rangeBonus - 0.01);
});

test('Input.cycleSubgroup：Tab 按战术优先级循环筛选混编部队，末次还原整编', () => {
  const w = createSkirmish(3302, 'plains', GAME_MODES.classic);
  const hero = w.addUnit('player', 'vanguard', 44, 48);
  const mlrs = w.addUnit('player', 'mlrs', 45, 48);
  const eng = w.addUnit('player', 'engineer', 46, 48);
  const tank1 = w.addUnit('player', 'cheetah', 47, 48);
  const tank2 = w.addUnit('player', 'cheetah', 48, 48);
  const allIds = [hero.id, mlrs.id, eng.id, tank1.id, tank2.id];

  const game = { selection: new Set(allIds) };
  const fakeInput = Object.assign(Object.create(Input.prototype), {
    world: w,
    game,
    sound: { play() {} },
    updateCursorState() {},
  });

  // 第 1 次 Tab → 英雄 (vanguard)
  assert.equal(fakeInput.cycleSubgroup(1), true);
  assert.deepEqual([...game.selection], [hero.id]);
  // 第 2 次 Tab → 架设火炮 (mlrs)
  assert.equal(fakeInput.cycleSubgroup(1), true);
  assert.deepEqual([...game.selection], [mlrs.id]);
  // 第 3 次 Tab → 特种工程师 (engineer)
  assert.equal(fakeInput.cycleSubgroup(1), true);
  assert.deepEqual([...game.selection], [eng.id]);
  // 第 4 次 Tab → 主战坦克双编 (cheetah ×2)
  assert.equal(fakeInput.cycleSubgroup(1), true);
  assert.deepEqual([...game.selection].sort((a, b) => a - b), [tank1.id, tank2.id].sort((a, b) => a - b));
  // 第 5 次 Tab → 还原全部混编部队
  assert.equal(fakeInput.cycleSubgroup(1), true);
  assert.equal(game.selection.size, 5, 'wraps cleanly back to full mixed army selection');
});

test('Renderer syncRangeRings（悬停油料堆/野战医院）与 syncQueueLines（分色攻击/焊修战术连线）', () => {
  const w = createSkirmish(3303, 'plains', GAME_MODES.classic);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) w.fog[w.idx(x, y)] = 2;
  const depot = w.addBuilding('neutral', 'fuel_depot', 48, 48);
  const hosp = w.addBuilding('player', 'hospital', 42, 48);
  const tank = w.addUnit('player', 'cheetah', 44, 50);
  const eng = w.addUnit('player', 'engineer', 45, 50);
  const foe = w.addUnit('enemy', 'tyrant', 50, 50);
  tank.order = { type: 'attack', targetId: foe.id };
  eng.order = { type: 'fieldRepair', targetId: tank.id };

  const game = { selection: new Set([hosp.id, tank.id, eng.id]), hoverId: depot.id };
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    world: w,
    game,
  });

  fakeRenderer.syncRangeRings(game, w);
  const visibleRings = fakeRenderer.rrPool.filter(r => r.g.visible);
  assert.equal(visibleRings.length, 2, 'renders both selected Field Hospital heal ring and hovered Fuel Depot blast ring');
  assert.equal(visibleRings.some(r => r.ring.material.color.getHex() === 0xff7a28), true, 'hovered fuel depot renders orange blast radius ring');
  assert.equal(visibleRings.some(r => r.ring.material.color.getHex() === 0x4effb4), true, 'selected hospital renders emerald heal radius ring');

  // 触发 syncQueueLines（第 10 帧刷新）校验红/绿分色战术连线
  fakeRenderer._qTick = 9;
  fakeRenderer.syncQueueLines(game, w);
  const lines = fakeRenderer.qGroup.children.filter(c => c.isLine);
  assert.equal(lines.length, 2, 'draws both crimson attack lock line and emerald repair link line');
  assert.equal(lines.some(l => l.material === fakeRenderer._qAtkMat), true, 'attack order uses crimson tactical lock material');
  assert.equal(lines.some(l => l.material === fakeRenderer._qRepMat), true, 'fieldRepair order uses emerald repair link material');
});
