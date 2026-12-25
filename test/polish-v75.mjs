import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { updateCombat } from '../src/sim/combat.js';

test('V75: BAR Convoy Speed-Matching throttles fast units to slowest squadmate during matchSpeed orders and restores full speed individually', () => {
  const { world } = createMatch({ seed: 7501, map: 'plains', mode: GAME_MODES.classic });
  // Clear default units for clean physics comparison
  for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.entities.delete(e.id);

  const fast = world.addUnit('player', 'cheetah', 30, 50);
  const slow = world.addUnit('player', 'titan', 30, 52);
  assert.ok(fast.speed > slow.speed, 'cheetah is faster than titan');

  // Issue Ctrl+Right-Click convoy move
  world.issueCommand('player', { type: 'move', ids: [fast.id, slow.id], x: 58, y: 50, matchSpeed: true });
  assert.equal(fast.order.convoySpeed, slow.speed, 'fast cheetah stores convoySpeed equal to slowest unit');
  assert.equal(slow.order.convoySpeed, slow.speed, 'titan stores same convoySpeed');

  const f0 = fast.x, s0 = slow.x;
  for (let i = 0; i < 30; i++) world.tick();
  const fastDist = Math.hypot(fast.x - f0, fast.y - 50);
  const slowDist = Math.hypot(slow.x - s0, slow.y - 52);
  assert.ok(Math.abs(fastDist - slowDist) < 0.45, `convoy squad advances together (fast=${fastDist.toFixed(2)}, slow=${slowDist.toFixed(2)})`);

  // Issuing a normal individual move immediately restores full cheetah speed
  world.issueCommand('player', { type: 'move', ids: [fast.id], x: 75, y: 50, matchSpeed: false });
  assert.equal(fast.order.convoySpeed, undefined, 'normal order clears convoySpeed');
});

test('V75: Anti-Overkill target splitting diverts homing volleys away from already-doomed targets without affecting manual focus-fire', () => {
  const { world } = createMatch({ seed: 7502, map: 'plains', mode: GAME_MODES.classic });
  for (const e of [...world.entities.values()]) if (e.kind === 'unit') world.entities.delete(e.id);

  // Two rocket soldiers (homing missiles, 38 dmg) vs two low-HP enemy riflemen (20 HP each)
  const r1 = world.addUnit('player', 'rocket', 40, 48);
  const r2 = world.addUnit('player', 'rocket', 40, 50);
  const e1 = world.addUnit('enemy', 'rifle', 45, 48);
  const e2 = world.addUnit('enemy', 'rifle', 45.2, 50);
  e1.hp = 20;
  e2.hp = 20;
  r1.order = { type: 'hold' };
  r2.order = { type: 'hold' };
  r1.cooldown = 0; r2.cooldown = 0;
  r1.scanCd = 0; r2.scanCd = 0;

  // Same tick: r1 locks & fires a lethal homing missile at e1; r2 sees e1 is doomed and splits fire to e2!
  updateCombat(world, r1);
  updateCombat(world, r2);

  assert.equal(world.projectiles.length, 2, 'both rocket soldiers fired');
  const targets = new Set(world.projectiles.map(p => p.targetId));
  assert.equal(targets.size, 2, 'anti-overkill splits lethal homing missiles across both targets instead of overkilling one');

  // Manual focus-fire (order === 'attack') still respects player explicit target!
  world.projectiles.length = 0;
  const e3 = world.addUnit('enemy', 'apoc', 46, 49);
  e3.hp = 20;
  r1.order = { type: 'attack', targetId: e3.id }; r1.targetId = e3.id; r1.cooldown = 0;
  r2.order = { type: 'attack', targetId: e3.id }; r2.targetId = e3.id; r2.cooldown = 0;
  world.tickCount++;
  updateCombat(world, r1);
  updateCombat(world, r2);
  assert.ok(world.projectiles.every(p => p.targetId === e3.id), 'explicit attack focus-fire still concentrates on commanded target');
});
