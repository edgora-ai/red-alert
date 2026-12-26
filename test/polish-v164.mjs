import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeEffectiveBuildTimeSec } from '../src/render/ui.js';

test('V164: computeEffectiveBuildTimeSec reflects multi-factory boost, low-power slowdown & Turbo Build mutator', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 16401 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  world.addBuilding('player', 'power', yard.tx - 3, yard.ty);
  world.addBuilding('player', 'barracks', yard.tx + 4, yard.ty);
  world.addBuilding('player', 'factory', yard.tx + 4, yard.ty + 4);

  // Single online War Factory -> 1.0x
  const single = computeEffectiveBuildTimeSec(world, 'player', 'cheetah');
  assert.equal(single.rate, 1);
  assert.equal(single.effSec, single.baseSec);

  // Add 2nd War Factory -> +35% speed (1.35x)!
  world.addBuilding('player', 'factory', yard.tx + 8, yard.ty + 4);
  const dual = computeEffectiveBuildTimeSec(world, 'player', 'cheetah');
  assert.equal(dual.lines, 2);
  assert.equal(dual.rate, 1.35);
  assert.ok(dual.effSec < single.baseSec, 'dual factory reduces effective build time');

  // Low Power halves build rate
  world.power.player.low = true;
  const lowPwr = computeEffectiveBuildTimeSec(world, 'player', 'power');
  assert.equal(lowPwr.lowPower, true);
  assert.equal(lowPwr.rate, 0.5);
  assert.equal(lowPwr.effSec, lowPwr.baseSec * 2);

  // Turbo Build mutator stacks cleanly
  world.power.player.low = false;
  world.prodSpeedMul = 1.6;
  const turbo = computeEffectiveBuildTimeSec(world, 'player', 'power');
  assert.equal(turbo.rate, 1.6);
  assert.ok(turbo.effSec < turbo.baseSec);
});
