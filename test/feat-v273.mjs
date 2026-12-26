import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectSupportTetherSpecs } from '../src/render/tacticalUx.js';

test('V273: collectSupportTetherSpecs emits color-coded 3D engineer operation beams for capture, hijack & fieldRepair', () => {
  const { world: w } = createMatch({ seed: 27301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  const derrick = w.addBuilding('neutral', 'derrick', yard.tx + 6, yard.ty + 4);
  const engCap = w.addUnit('player', 'engineer', derrick.x - 2.0, derrick.y);
  engCap.order = { type: 'capture', targetId: derrick.id };

  const hurtTank = w.addUnit('player', 'tyrant', yard.x + 3, yard.y + 8);
  hurtTank.hp = Math.round(hurtTank.maxHp * 0.5);
  const engRep = w.addUnit('player', 'engineer', hurtTank.x + 1.8, hurtTank.y);
  engRep.order = { type: 'fieldRepair', targetId: hurtTank.id };

  const stunnedFoe = w.addUnit('enemy', 'apoc', yard.x + 9, yard.y + 8);
  stunnedFoe.stun = 60;
  const engHij = w.addUnit('player', 'engineer', stunnedFoe.x - 2.0, stunnedFoe.y);
  engHij.order = { type: 'hijack', targetId: stunnedFoe.id };

  // Fog-hidden enemy engineer must NOT leak
  const foeEng = w.addUnit('enemy', 'engineer', eYard.x - 2, eYard.y);
  foeEng.order = { type: 'fieldRepair', targetId: eYard.id };
  w.updateFog();

  const beams = collectSupportTetherSpecs(w).filter(s => s.kind === 'engineerBeam');
  assert.equal(beams.length, 3, 'all 3 visible friendly engineer ops emit beams; fog-hidden enemy engineer excluded');
  assert.equal(beams.find(b => b.subKind === 'capture')?.color, 0xffd85e);
  assert.equal(beams.find(b => b.subKind === 'fieldRepair')?.color, 0x4effc8);
  assert.equal(beams.find(b => b.subKind === 'hijack')?.color, 0xff6838);
});
