import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeTabSubgroupState } from '../src/render/ui.js';

test('V156: computeTabSubgroupState returns null for full pool & exposes prioritized subgroups when Tab subset active', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15601 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const t1 = world.addUnit('player', 'cheetah', yard.x + 4, yard.y + 4);
  const t2 = world.addUnit('player', 'cheetah', yard.x + 5, yard.y + 4);
  const s1 = world.addUnit('player', 'sniper', yard.x + 6, yard.y + 4);
  const m1 = world.addUnit('player', 'mlrs', yard.x + 7, yard.y + 4);
  const pool = [t1.id, t2.id, s1.id, m1.id];

  // Full selection -> null (no redundant breadcrumb!)
  assert.equal(computeTabSubgroupState(world, new Set(pool), pool, true), null);

  // Focus sniper subgroup -> shows MLRS (siege prio 2), Sniper (specialist prio 3), Cheetah (vehicle prio 4)
  const stEn = computeTabSubgroupState(world, new Set([s1.id]), pool, true);
  assert.ok(stEn, 'subgroup breadcrumb active for strict subset');
  assert.equal(stEn.poolCount, 4);
  assert.equal(stEn.activeType, 'sniper');
  assert.deepEqual(stEn.types.map(t => t.type), ['mlrs', 'sniper', 'cheetah']);
  assert.equal(stEn.types.find(t => t.type === 'sniper').active, true);
  assert.equal(stEn.types.find(t => t.type === 'cheetah').count, 2);
  assert.equal(/[\u4e00-\u9fff]/.test(JSON.stringify(stEn)), false, 'EN Tab breadcrumb has zero CJK');

  // Dead units drop from poolCount cleanly
  t2.dead = true;
  const stAfter = computeTabSubgroupState(world, new Set([s1.id]), pool, false);
  assert.equal(stAfter.poolCount, 3);
  assert.equal(stAfter.types.find(t => t.type === 'cheetah').count, 1);
});
