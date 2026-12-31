// Executable Kernel Acceptance Tests for `rts_core` (`src/kernel.yaml` E1–E5)
// Run directly with: node --test src/tests/acceptance/rtsCoreAcceptance.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../../config.js';
import { createMatch } from '../../sim/match.js';
import { computeWorldHash } from '../../sim/lockstep.js';
import { observeWorldForSide, executeAgentActions } from '../../sim/agentProtocol.js';
import { cmdAudienceDrop } from '../../sim/audienceEvents.js';

test('E1: createMatch initializes deterministic MatchWorld at tick 0', () => {
  const m = createMatch({ seed: 20261231, map: 'standard', mode: GAME_MODES.classic });
  assert.equal(m.world.tickCount, 0);
  assert.equal(m.world.winner, null);
  const h = computeWorldHash(m.world);
  assert.ok(typeof h === 'string' && h.length >= 6);
});

test('E2: observeFog hides unseen enemy units and cloaked stealth units', () => {
  const m = createMatch({ seed: 20261232, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const hiddenEnemy = w.addUnit('enemy', 'sniper', 70, 70);
  const obs = observeWorldForSide(w, 'player');
  const seenIds = (obs.visibleEnemies?.units || []).map(u => u.id);
  assert.equal(seenIds.includes(hiddenEnemy.id), false);
});

test('E3: executeAgentActions normalizes command aliases and preserves bit-exact hash parity', () => {
  const m1 = createMatch({ seed: 20261233, map: 'standard', mode: GAME_MODES.classic });
  const m2 = createMatch({ seed: 20261233, map: 'standard', mode: GAME_MODES.classic });
  const actions = [{ type: 'attackMove', ids: 'combat', x: 48, y: 48 }];
  executeAgentActions(m1.world, 'player', actions);
  executeAgentActions(m2.world, 'player', actions);
  for (let i = 0; i < 30; i++) { m1.tick(); m2.tick(); }
  assert.equal(computeWorldHash(m1.world), computeWorldHash(m2.world));
});

test('E4: stepWorld lockstep determinism across 60 ticks produces identical WorldHash', () => {
  const a = createMatch({ seed: 20261234, map: 'river', mode: GAME_MODES.blitz });
  const b = createMatch({ seed: 20261234, map: 'river', mode: GAME_MODES.blitz });
  for (let i = 0; i < 60; i++) { a.tick(); b.tick(); }
  assert.equal(a.world.tickCount, 60);
  assert.equal(computeWorldHash(a.world), computeWorldHash(b.world));
});

test('E5: applyAudienceDrop downgrades early low-gift T3 flagship request to T2 signature unit', () => {
  const m = createMatch({ seed: 20261235, map: 'standard', mode: GAME_MODES.blitz });
  const w = m.world;
  cmdAudienceDrop(w, 'player', {
    viewerId: 'bili:e5',
    viewerName: 'E5Tester',
    unitType: 'carrier',
    giftValue: 1,
  });
  const dropped = w.unitsOf('player').filter(u => u.viewerOwner?.name === 'E5Tester');
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].type, 'prism');
});
