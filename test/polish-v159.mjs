import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { locText } from '../src/i18n/i18n.js';

test('V159: prioritizeQueue promotes waiting unit to next slot without losing active build progress', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15901 });
  world.credits.player = 20000;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  world.addBuilding('player', 'power', yard.tx - 3, yard.ty);
  world.addBuilding('player', 'radar', yard.tx - 3, yard.ty + 4);
  world.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  const fac = world.addBuilding('player', 'factory', yard.tx + 4, yard.ty + 4);

  world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 2 });
  world.issueCommand('player', { type: 'produce', item: 'hunter', n: 1 });
  world.issueCommand('player', { type: 'produce', item: 'mlrs', n: 1 });
  assert.deepEqual(fac.queue, ['cheetah', 'cheetah', 'hunter', 'mlrs']);

  // Advance active Cheetah build progress
  for (let i = 0; i < 30; i++) world.tick();
  const savedProg = fac.progress;
  assert.ok(savedProg > 10);

  // Right-click prioritize MLRS (index 3) -> jumps to index 1 while preserving slot 0 progress!
  assert.equal(world.issueCommand('player', { type: 'prioritizeQueue', buildingId: fac.id, index: 3 }), true);
  assert.deepEqual(fac.queue, ['cheetah', 'mlrs', 'cheetah', 'hunter']);
  assert.equal(fac.progress, savedProg, 'active build progress 100% preserved');

  // Verify EN message translation has zero CJK
  const raw = world.messages[world.messages.length - 1]?.text || '';
  const tr = locText(raw, true);
  assert.match(tr, /Prioritized next in queue: Thunder MLRS/);
  assert.equal(/[\u4e00-\u9fff]/.test(tr), false);

  // When slot 0 progress is 0, prioritizing jumps all the way to slot 0!
  fac.progress = 0;
  assert.equal(world.issueCommand('player', { type: 'prioritizeQueue', buildingId: fac.id, index: 3 }), true);
  assert.deepEqual(fac.queue, ['hunter', 'cheetah', 'mlrs', 'cheetah']);
});
