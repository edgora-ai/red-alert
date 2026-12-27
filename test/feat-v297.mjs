import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { enterGarrison } from '../src/sim/garrison.js';
import { computeGarrisonFortressSpec } from '../src/render/renderer.js';

test('V297: computeGarrisonFortressSpec drives fog-safe 3D overwatch kill-zone rings for occupied Urban Bunkers', () => {
  const { world: w } = createMatch({ seed: 29701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  // Empty neutral bunker -> null
  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 6, yard.ty + 5);
  w.updateFog();
  assert.equal(computeGarrisonFortressSpec(w, bunker), null);

  // Friendly garrisoned bunker -> electric cyan overwatch ring with +2.2 range bonus
  const rifle = w.addUnit('player', 'rifle', bunker.x - 1, bunker.y);
  assert.equal(enterGarrison(w, rifle, bunker), true);
  w.updateFog();
  const allySpec = computeGarrisonFortressSpec(w, bunker);
  assert.ok(allySpec, 'Occupied friendly bunker emits overwatch ring');
  assert.equal(allySpec.hostile, false);
  assert.equal(allySpec.colorHex, 0x4af2ff);
  assert.ok(allySpec.radius >= 7.5 && allySpec.occupants === 1);

  // Visible hostile garrisoned bunker -> pulsing crimson threat ring
  const foeBunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 10, yard.ty + 5);
  const foeRifle = w.addUnit('enemy', 'rifle', foeBunker.x + 1, foeBunker.y);
  assert.equal(enterGarrison(w, foeRifle, foeBunker), true);
  w.updateFog();
  const foeSpec = computeGarrisonFortressSpec(w, foeBunker);
  assert.ok(foeSpec, 'Visible hostile occupied bunker emits crimson threat ring');
  assert.equal(foeSpec.hostile, true);
  assert.equal(foeSpec.colorHex, 0xff503c);

  // Fog-hidden hostile bunker in enemy base must NOT leak
  const hiddenBunker = w.addBuilding('neutral', 'bunker_civ', eYard.tx - 5, eYard.ty - 5);
  const hiddenRifle = w.addUnit('enemy', 'rifle', hiddenBunker.x, hiddenBunker.y);
  enterGarrison(w, hiddenRifle, hiddenBunker);
  w.updateFog();
  assert.equal(computeGarrisonFortressSpec(w, hiddenBunker), null, 'Fog-hidden enemy bunker must not leak');
});
