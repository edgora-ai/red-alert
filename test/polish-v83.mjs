// V83 回归测试：英雄连风格 3D 弹坑掩体战术环收集（步兵触发/迷雾隔离/占领高亮）+ 悬停意图引导（双语零 CJK）

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { stampCrater } from '../src/sim/terrainOps.js';
import { resolveSmartIntent, collectVisibleCraterCovers } from '../src/render/tacticalUx.js';
import { T } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V83 Crater Cover Visual Overlay & Hover Intent Tests:');

test('collectVisibleCraterCovers shows explored craters only when ground infantry is selected and flags occupied state', () => {
  const { world } = createMatch({ seed: 8301 });
  const yard = world.buildingsOf('player')[0];
  const nearX = yard.x + 4.5, nearY = yard.y - 2.5;
  const farX = 82.5, farY = 16.5;
  world.tiles[world.idx(Math.floor(nearX), Math.floor(nearY))] = T.GRASS;
  world.tiles[world.idx(Math.floor(farX), Math.floor(farY))] = T.GRASS;

  stampCrater(world, nearX, nearY, 2.4);
  stampCrater(world, farX, farY, 2.4);
  world.updateFog();
  world.fog[world.idx(Math.floor(farX), Math.floor(farY))] = 0; // 确保远端处于未探索迷雾

  const rifle = world.addUnit('player', 'rifle', nearX + 0.2, nearY);
  const tank = world.addUnit('player', 'cheetah', nearX - 1.0, nearY);

  // 只选载具不显示步兵弹坑掩体环
  assert.equal(collectVisibleCraterCovers(world, new Set([tank.id])).length, 0, 'tank selection should not highlight infantry crater covers');

  // 选中步兵：仅显示已探索弹坑，严守迷雾且正确标识已进驻
  const covers = collectVisibleCraterCovers(world, new Set([rifle.id]));
  assert.equal(covers.length, 1, 'unexplored crater must remain hidden behind fog of war');
  assert.equal(covers[0].occupied, true, 'crater containing selected infantry must be flagged occupied');

  // 移出弹坑后 occupied 为 false
  rifle.x = nearX + 6;
  const coversEmpty = collectVisibleCraterCovers(world, new Set([rifle.id]));
  assert.equal(coversEmpty.length, 1);
  assert.equal(coversEmpty[0].occupied, false);
});

test('resolveSmartIntent shows bilingual Crater Cover hint for infantry hovering a blast crater', () => {
  const { world } = createMatch({ seed: 8302 });
  const cx = 36.5, cy = 36.5;
  world.tiles[world.idx(36, 36)] = T.GRASS;
  stampCrater(world, cx, cy, 2.4);

  const rifle = world.addUnit('player', 'rifle', 32, 36);
  const tank = world.addUnit('player', 'cheetah', 32, 34);

  const tankIntent = resolveSmartIntent(world, [tank], null, cx, cy, { en: true });
  assert.equal(tankIntent, null, 'vehicles hovering crater should not trigger infantry cover intent');

  const enIntent = resolveSmartIntent(world, [rifle], null, cx, cy, { en: true });
  assert.equal(enIntent?.kind, 'craterCover');
  assert.ok(/Crater Cover/i.test(enIntent.label));
  assert.ok(!/[\u4e00-\u9fff]/.test(enIntent.label + enIntent.sub), 'EN crater hover intent must have zero CJK');

  const zhIntent = resolveSmartIntent(world, [rifle], null, cx, cy, { en: false });
  assert.equal(zhIntent?.kind, 'craterCover');
  assert.ok(zhIntent.label.includes('弹坑'));
});

console.log(`V83 passed (${passed} checks).`);
