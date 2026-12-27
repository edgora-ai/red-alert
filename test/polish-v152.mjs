import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { computeBuildingProdHud, computeEntityStatusChips } from '../src/render/entityHud.js';
import { collectProductionQueues } from '../src/ui/ui.js';
import { locText } from '../src/i18n/i18n.js';

test('V152: Classic ON HOLD freezes Construction Yard / Factory progress without canceling or powering off', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15201 });
  world.credits.player = 10000;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');

  // Queue a Power Plant on Construction Yard (cannot be powered off, CAN be put ON HOLD!)
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'power' }), true);
  for (let i = 0; i < 20; i++) world.tick();
  const progBefore = yard.progress;
  assert.ok(progBefore > 0, 'yard made build progress');

  const hBefore = computeWorldHash(world);
  assert.equal(world.issueCommand('player', { type: 'toggleHoldProd', id: yard.id }), true);
  assert.equal(yard.prodPaused, true);
  const hAfter = computeWorldHash(world);
  assert.notEqual(hBefore, hAfter, 'computeWorldHash mixes prodPaused state');

  // Step 40 ticks while ON HOLD -> progress & queue must stay frozen!
  for (let i = 0; i < 40; i++) world.tick();
  assert.equal(yard.progress, progBefore, 'progress stays 100% preserved while ON HOLD');
  assert.deepEqual(yard.queue, ['power'], 'queue preserved while ON HOLD');

  // Check 3D HUD, Status Chip, #prodStrip collector & EN message translation
  const prodHud = computeBuildingProdHud(world, yard);
  assert.equal(prodHud.paused, true);
  assert.equal(prodHud.onHold, true);
  assert.ok(computeEntityStatusChips(world, yard, true).some(c => c.text === '⏸HOLD'));
  const rows = collectProductionQueues(world, true);
  const yRow = rows.find(r => r.id === yard.id);
  assert.equal(yRow.onHold, true);
  assert.equal(yRow.paused, true);
  assert.equal(yRow.poweredOff, false);

  const lastMsg = world.messages[world.messages.length - 1]?.text || '';
  const enMsg = locText(lastMsg, true);
  assert.match(enMsg, /ON HOLD/i);
  assert.equal(/[\u4e00-\u9fff]/.test(enMsg), false, 'EN ON HOLD message has zero CJK');

  // Resume production -> progresses cleanly again
  assert.equal(world.issueCommand('player', { type: 'toggleHoldProd', id: yard.id }), true);
  assert.equal(yard.prodPaused, false);
  for (let i = 0; i < 15; i++) world.tick();
  assert.ok(yard.progress > progBefore, 'yard resumes production cleanly after unholding');
});

test('V152: Multi-Factory load-balancing skips ON HOLD factory and routes new orders to active sibling', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15202 });
  world.credits.player = 15000;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  world.addBuilding('player', 'power', yard.tx - 3, yard.ty);
  world.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  const fac1 = world.addBuilding('player', 'factory', yard.tx + 4, yard.ty + 4);
  const fac2 = world.addBuilding('player', 'factory', yard.tx + 8, yard.ty + 4);

  // Put fac1 ON HOLD
  assert.equal(world.issueCommand('player', { type: 'toggleHoldProd', id: fac1.id }), true);
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 2 }), true);

  assert.equal(fac1.queue.length, 0, 'paused fac1 should not receive new orders');
  assert.equal(fac2.queue.length, 2, 'active fac2 receives new orders');
});
