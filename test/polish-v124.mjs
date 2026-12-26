import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, UNITS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';

test('V124: Shift+Right-Click batch cancel (×5) preserves in-progress front slots and refunds 100%', () => {
  const w = createSkirmish(12401, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const fac1 = w.addBuilding('player', 'factory', yard.tx + 4, yard.ty);
  const fac2 = w.addBuilding('player', 'factory', yard.tx + 4, yard.ty + 4);
  w.credits.player = 10000;

  // Queue 6 Cheetah tanks on fac1 while fac2 is offline (then turn fac2 online to test dual-factory priority)
  fac2.poweredOff = true;
  const cost = UNITS.cheetah.cost;
  const startCredits = w.credits.player;
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 5 }), true);
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 }), true);
  assert.equal(fac1.queue.length, 6);
  assert.equal(w.credits.player, startCredits - cost * 6);

  // Advance fac1's active front slot to 95 ticks
  fac1.progress = 95;

  // Batch cancel ×5 removes all 5 waiting tail slots and keeps fac1's 95-tick active tank untouched!
  const ok = w.issueCommand('player', { type: 'cancelProduce', item: 'cheetah', n: 5 });
  assert.equal(ok, true);
  assert.equal(fac1.queue.length, 1, 'front active slot preserved');
  assert.equal(fac1.progress, 95, 'active build progress must be 100% preserved');
  assert.equal(w.credits.player, startCredits - cost, 'all 5 cancelled slots refunded 100%');

  // Re-enable fac2: if two producers both have active front slots, batch cancel removes the lower-progress one first
  fac2.poweredOff = false;
  fac2.queue = ['cheetah'];
  fac2.progress = 12;
  assert.equal(w.issueCommand('player', { type: 'cancelProduce', item: 'cheetah', n: 1 }), true);
  assert.equal(fac2.queue.length, 0, 'lower-progress active producer cancelled first');
  assert.equal(fac2.progress, 0);
  assert.equal(fac1.queue.length, 1, 'higher-progress active producer preserved');
  assert.equal(fac1.progress, 95);

  // Powering off fac1 routes new orders cleanly to online fac2
  fac1.poweredOff = true;
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 }), true);
  assert.equal(fac2.queue.length, 1, 'new production routes to online War Factory when primary is powered off');

  // Cancelling a ready-to-place building still clears placing and refunds
  const yardStart = w.credits.player;
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'power', n: 1 }), true);
  yard.progress = 9999;
  w.sides.player.placing = 'power';
  assert.equal(w.issueCommand('player', { type: 'cancelProduce', item: 'power', n: 5 }), true);
  assert.equal(w.sides.player.placing, null, 'placing cleared on cancel');
  assert.equal(w.credits.player, yardStart, 'building fully refunded');
});
