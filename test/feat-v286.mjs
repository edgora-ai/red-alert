import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeOverclockAuraSpec } from '../src/render/renderer.js';

test('V286: computeOverclockAuraSpec distinguishes golden Tactical Surge vs electric-cyan Doctrine/Crate Overclock 3D auras', () => {
  const { world: w } = createMatch({ seed: 28601, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const tank = w.addUnit('player', 'prism', yard.x + 4, yard.y + 4);
  const inf = w.addUnit('player', 'rifle', yard.x + 6, yard.y + 4);

  // Normal non-overclocked units -> null
  assert.equal(computeOverclockAuraSpec(w, tank), null);
  assert.equal(computeOverclockAuraSpec(w, yard), null);

  // Doctrine / Crate Overclock -> electric cyan aura
  tank.overclock = 180;
  const oc = computeOverclockAuraSpec(w, tank);
  assert.equal(oc.kind, 'overclock');
  assert.equal(oc.colorHex, 0x42f0ff);
  assert.ok(oc.radius > 0.75);

  // Tactical Surge active -> molten gold surge aura with faster spin
  w.rewardsBySide.player.surgeActiveUntil = w.tickCount + 240;
  inf.overclock = 240;
  const surgeTank = computeOverclockAuraSpec(w, tank);
  const surgeInf = computeOverclockAuraSpec(w, inf);
  assert.equal(surgeTank.kind, 'surge');
  assert.equal(surgeTank.colorHex, 0xffae34);
  assert.ok(surgeTank.spinSpeed > oc.spinSpeed);
  assert.ok(surgeInf.radius < surgeTank.radius, 'Infantry overclock aura tighter than heavy armor');
});
