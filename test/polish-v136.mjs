import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeControlGroupSummary } from '../src/render/ui.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';

// 1. Control group telemetry: underFire pulse + producer busy/idle/offline status
{
  const { world } = createMatch({ seed: 13601, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const tank = world.addUnit('player', 'cheetah', yard.x + 2, yard.y + 4);
  const enemy = world.addUnit('enemy', 'tyrant', tank.x + 2, tank.y);

  const groups = { '1': [tank.id], '4': [fac.id] };
  world.tickCount = 100;
  let list = computeControlGroupSummary(world, groups, new Set([tank.id]), 'player');
  assert.equal(list.length, 2);
  assert.equal(list[0].k, '1');
  assert.equal(list[0].underFire, false, 'calm tank group is not under fire');
  assert.equal(list[0].prodState, null, 'combat group has null prodState');
  assert.equal(list[1].k, '4');
  assert.equal(list[1].prodState, 'idle', 'empty online factory reports idle');

  // Tank takes damage -> underFire becomes true for 45 ticks
  world.onDamaged(tank, enemy);
  list = computeControlGroupSummary(world, groups, new Set(), 'player');
  assert.equal(list[0].underFire, true, 'group 1 flags underFire immediately after hit');

  // Advance 95 ticks -> underFire cools off
  world.tickCount = 195;
  tank.flash = 0;
  list = computeControlGroupSummary(world, groups, new Set(), 'player');
  assert.equal(list[0].underFire, false, 'underFire clears after 90-tick alert window');

  // Factory queues a tank -> prodState transitions idle -> busy -> offline
  fac.queue.push('cheetah');
  list = computeControlGroupSummary(world, groups, new Set(), 'player');
  assert.equal(list[1].prodState, 'busy', 'queued online factory reports busy');

  fac.poweredOff = true;
  list = computeControlGroupSummary(world, groups, new Set(), 'player');
  assert.equal(list[1].prodState, 'offline', 'powered-off producer group reports offline');
}

// 2. Snapshot persists & restores 1-9 control groups and camera bookmarks (pruning dead/foreign IDs)
{
  const match = createMatch({ seed: 13602, map: 'river' });
  const w = match.world;
  const myTank = w.unitsOf('player').find(u => u.type === 'cheetah') || w.addUnit('player', 'cheetah', 12, 12);
  const myYard = w.buildingsOf('player').find(b => b.type === 'yard');
  const enemyUnit = w.unitsOf('enemy')[0];
  const snap = serializeMatch(
    match,
    { x: 20, y: 24, dist: 22, yaw: 0.45 },
    {
      groups: { '1': [myTank.id, enemyUnit.id, 999999], '5': [myYard.id] },
      camBookmarks: { '5': { x: 18.5, y: 22.5 }, '6': { x: 74, y: 70 } },
    },
  );
  assert.deepEqual(snap.groups['1'], [myTank.id], 'serializer strips enemy & nonexistent entity IDs');
  assert.deepEqual(snap.groups['5'], [myYard.id], 'serializer retains friendly building group');
  assert.deepEqual(snap.camBookmarks['5'], { x: 18.5, y: 22.5 }, 'serializer keeps valid camera bookmark');

  const restored = deserializeMatch(snap);
  assert.ok(restored?.match, 'deserialized match cleanly');
  assert.deepEqual(restored.groups['1'], [myTank.id], 'restored group 1 survives snapshot round-trip');
  assert.deepEqual(restored.groups['5'], [myYard.id], 'restored group 5 survives snapshot round-trip');
  assert.deepEqual(restored.camBookmarks['6'], { x: 74, y: 70 }, 'restored camera bookmark F6 survives round-trip');
}

console.log('V136 control group alerts, prod status & snapshot persistence PASS');
