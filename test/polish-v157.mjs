import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { enterGarrison } from '../src/sim/garrison.js';

test('V157: Normal/Hard AI evacuates garrisoned Urban Bunker when a hostile Flamer closes in and focus-fires it', () => {
  const { world, commanders } = createMatch({ mode: 'classic', map: 'urban', difficulty: 'normal', seed: 15701 });
  const ai = commanders.find(a => a.side === 'enemy');
  assert.ok(ai, 'enemy AI exists');

  const eYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  const bunker = world.addBuilding('enemy', 'bunker_civ', eYard.tx - 6, eYard.ty);
  const r1 = world.addUnit('enemy', 'rifle', bunker.x + 0.5, bunker.y + 0.5);
  const r2 = world.addUnit('enemy', 'rocket', bunker.x + 0.6, bunker.y + 0.5);
  assert.equal(enterGarrison(world, r1, bunker), true);
  assert.equal(enterGarrison(world, r2, bunker), true);
  assert.equal(bunker.garrison.length, 2);

  // Place a hostile player Flamer within 4 tiles of AI's occupied bunker
  const flamer = world.addUnit('player', 'flamer', bunker.x - 3.5, bunker.y);
  ai.garrisonCd = 0;
  ai.manageUrbanGarrison();

  assert.equal(bunker.garrison.length, 0, 'AI evacuates bunker before Flamer roasts garrison');
  const rescued = world.unitsOf('enemy').filter(u => (u.type === 'rifle' || u.type === 'rocket') && Math.hypot(u.x - bunker.x, u.y - bunker.y) <= 5);
  assert.ok(rescued.length >= 2, 'evacuated troops deploy safely outside bunker');
  assert.ok(rescued.some(u => u.order?.type === 'attack' && u.targetId === flamer.id), 'rescued squad immediately focus-fires the Flamer');
});

test('V157: Normal/Hard AI bails out of critical-HP (<28%) Urban Bunker before collapse', () => {
  const { world, commanders } = createMatch({ mode: 'classic', map: 'urban', difficulty: 'hard', seed: 15702 });
  const ai = commanders.find(a => a.side === 'enemy');
  const eYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  const bunker = world.addBuilding('enemy', 'bunker_civ', eYard.tx - 6, eYard.ty);
  const r1 = world.addUnit('enemy', 'rifle', bunker.x + 0.5, bunker.y + 0.5);
  assert.equal(enterGarrison(world, r1, bunker), true);

  bunker.hp = Math.round(bunker.maxHp * 0.20);
  ai.garrisonCd = 0;
  ai.manageUrbanGarrison();

  assert.equal(bunker.garrison.length, 0, 'AI evacuates critical-HP bunker before destruction');
});
