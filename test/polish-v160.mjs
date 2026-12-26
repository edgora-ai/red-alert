import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { classifyMinimapBuildingGlyph } from '../src/render/minimap.js';

test('V160: Minimap distinguishes occupied vs empty Urban Bunkers and ON HOLD vs Powered Off producers with fog safety', () => {
  const { world } = createMatch({ mode: 'classic', map: 'urban', seed: 16001 });
  const bunker = [...world.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ');
  assert.ok(bunker, 'urban map spawns bunker_civ');

  assert.equal(classifyMinimapBuildingGlyph(world, bunker), 'bunker_empty');
  bunker.side = 'player';
  bunker.garrison = [{ id: 1, type: 'rifle', hp: 100, maxHp: 120 }];
  assert.equal(classifyMinimapBuildingGlyph(world, bunker), 'bunker_occupied');

  // Friendly yard ON HOLD -> 'on_hold'
  const pYard = world.buildingsOf('player').find(b => b.type === 'yard');
  assert.equal(classifyMinimapBuildingGlyph(world, pYard), 'standard');
  pYard.prodPaused = true;
  assert.equal(classifyMinimapBuildingGlyph(world, pYard), 'on_hold');

  // Powered-off wins over ON HOLD
  const pFac = world.addBuilding('player', 'factory', pYard.tx + 5, pYard.ty);
  pFac.prodPaused = true;
  pFac.poweredOff = true;
  assert.equal(classifyMinimapBuildingGlyph(world, pFac), 'powered_off');

  // Enemy ON HOLD / Powered Off MUST NOT leak in live play, but shows in replay!
  const eYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  eYard.prodPaused = true;
  assert.equal(classifyMinimapBuildingGlyph(world, eYard), 'standard', 'enemy prodPaused hidden in live play');
  world.replaying = true;
  assert.equal(classifyMinimapBuildingGlyph(world, eYard), 'on_hold', 'enemy prodPaused visible in replay');
});
