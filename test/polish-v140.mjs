import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { UNITS, buildTicks } from '../src/config.js';

// 1. Shift×5 across 2 online War Factories distributes 3 + 2 in parallel instead of dumping 5 onto Factory #1!
{
  const { world } = createMatch({ seed: 14001, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac1 = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const fac2 = world.addBuilding('player', 'factory', yard.tx + 10, yard.ty);
  world.credits.player = 20000;

  assert.equal(world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 5 }), true);
  assert.equal(fac1.queue.length, 3, 'factory 1 receives 3 of 5 tanks');
  assert.equal(fac2.queue.length, 2, 'factory 2 receives 2 of 5 tanks in parallel');

  // Next single order routes to lighter factory 2 (bringing both to 3)
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'hunter', n: 1 }), true);
  assert.equal(fac2.queue.at(-1), 'hunter', 'next order balances onto lighter factory 2');
}

// 2. Remaining-time balancing: a factory working on a heavy MLRS vs an empty factory routes new orders to the faster queue
{
  const { world } = createMatch({ seed: 14002, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac1 = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const fac2 = world.addBuilding('player', 'factory', yard.tx + 10, yard.ty);
  world.addBuilding('player', 'radar', yard.tx + 5, yard.ty + 4);
  world.credits.player = 20000;

  fac1.queue = ['mlrs'];
  fac1.progress = 0; // long remaining ticks
  fac2.queue = ['hunter'];
  fac2.progress = Math.round(buildTicks(UNITS.hunter) * 0.8); // almost done!
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 }), true);
  assert.equal(fac2.queue.length, 2, 'cheetah routes to fac2 because its remaining queue ticks are far lower');
  assert.equal(fac1.queue.length, 1);

  // Powered-off factory is skipped during load-balancing
  fac2.poweredOff = true;
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 }), true);
  assert.equal(fac1.queue.length, 2, 'powered-off fac2 is excluded from load-balancing');
}

// 3. Dual Barracks parallel infantry queue load-balancing
{
  const { world } = createMatch({ seed: 14003, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const bar1 = world.buildingsOf('player').find(b => b.type === 'barracks') || world.addBuilding('player', 'barracks', yard.tx + 4, yard.ty - 3);
  const bar2 = world.addBuilding('player', 'barracks', yard.tx + 8, yard.ty - 3);
  world.credits.player = 10000;
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'rifle', n: 4 }), true);
  assert.equal(bar1.queue.length, 2, 'barracks 1 gets 2 riflemen');
  assert.equal(bar2.queue.length, 2, 'barracks 2 gets 2 riflemen');
}

console.log('V140 multi-factory & multi-barracks parallel load-balancing PASS');
