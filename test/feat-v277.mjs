import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectSupportTetherSpecs } from '../src/render/tacticalUx.js';

test('V277: collectSupportTetherSpecs emits fog-safe 3D golden oreTransfer beam for unloading Harvesters', () => {
  const { world: w } = createMatch({ seed: 27701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  const ref = w.addBuilding('player', 'refinery', yard.tx + 6, yard.ty + 2);
  const harv = w.addUnit('player', 'harvester', ref.x - 2.2, ref.y + 0.4);
  harv.load = 650;
  harv.harvest = { state: 'unload', targetRef: ref.id };

  // Empty harvester should NOT emit oreTransfer beam
  const emptyHarv = w.addUnit('player', 'harvester', ref.x + 2.2, ref.y + 0.4);
  emptyHarv.load = 0;
  emptyHarv.harvest = { state: 'unload', targetRef: ref.id };

  // Fog-hidden enemy harvester unloading must NOT leak
  const eRef = w.addBuilding('enemy', 'refinery', eYard.tx - 6, eYard.ty);
  const eHarv = w.addUnit('enemy', 'harvester', eRef.x - 2.0, eRef.y);
  eHarv.load = 600;
  eHarv.harvest = { state: 'unload', targetRef: eRef.id };
  w.updateFog();

  const oreBeams = collectSupportTetherSpecs(w).filter(s => s.kind === 'oreTransfer');
  assert.equal(oreBeams.length, 1, 'Only visible loaded unloading Harvester emits oreTransfer beam');
  assert.equal(oreBeams[0].color, 0xffd046);
  assert.equal(oreBeams[0].x1, ref.x);
  assert.equal(oreBeams[0].y1, ref.y);
});
