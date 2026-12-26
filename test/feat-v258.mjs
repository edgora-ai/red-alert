import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectSupportTetherSpecs } from '../src/render/tacticalUx.js';

test('V258: collectSupportTetherSpecs emits fog-safe 3D escort guard tethers for VIP Harvesters & selected bodyguards', () => {
  const { world: w } = createMatch({ seed: 25801, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.x + 5, yard.y + 5);
  const guard = w.addUnit('player', 'cheetah', harv.x + 2.5, harv.y + 1.0);
  w.issueCommand('player', { type: 'escort', ids: [guard.id], targetId: harv.id });

  // Enemy escort order should NEVER leak through friendly escort tethers
  const eHarv = w.unitsOf('enemy').find(u => u.type === 'harvester') || w.addUnit('enemy', 'harvester', eYard.x - 3, eYard.y - 3);
  const eGuard = w.addUnit('enemy', 'cheetah', eHarv.x - 2, eHarv.y);
  w.issueCommand('enemy', { type: 'escort', ids: [eGuard.id], targetId: eHarv.id });
  w.updateFog();

  // Unselected Harvester escort within 12 tiles renders subtle tether
  const subtleSpecs = collectSupportTetherSpecs(w, new Set()).filter(s => s.kind === 'escortTether');
  assert.equal(subtleSpecs.length, 1, 'friendly harvester escort emits subtle guard tether and enemy escort is excluded');
  assert.equal(subtleSpecs[0].subtle, true);

  // Selected escort or VIP renders highlighted non-subtle guard tether
  const hiSpecs = collectSupportTetherSpecs(w, new Set([guard.id])).filter(s => s.kind === 'escortTether');
  assert.equal(hiSpecs.length, 1);
  assert.equal(hiSpecs[0].subtle, false);
  assert.equal(hiSpecs[0].color, 0x38e8ff);
});
