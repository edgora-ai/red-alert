import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeBuildingRepairHaloSpec } from '../src/render/renderer.js';

test('V282: computeBuildingRepairHaloSpec drives fog-safe 3D emerald holographic scan halo for self-repairing buildings', () => {
  const { world: w } = createMatch({ seed: 28201, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  // Full HP or not repairing -> null
  assert.equal(computeBuildingRepairHaloSpec(w, yard), null);
  yard.hp = Math.round(yard.maxHp * 0.55);
  assert.equal(computeBuildingRepairHaloSpec(w, yard), null);

  // Friendly self-repairing damaged building -> emerald halo spec
  yard.repairSelf = true;
  const spec = computeBuildingRepairHaloSpec(w, yard);
  assert.ok(spec, 'Self-repairing damaged friendly Yard emits halo spec');
  assert.equal(spec.colorHex, 0x3cf8b8);
  assert.ok(spec.radius >= 1.8 && spec.progress > 0.4 && spec.progress < 0.7);

  // Enemy self-repairing building must NEVER leak internal repair status to player
  eYard.hp = Math.round(eYard.maxHp * 0.5);
  eYard.repairSelf = true;
  assert.equal(computeBuildingRepairHaloSpec(w, eYard), null, 'Enemy self-repair status must not leak');

  // Spectator CAN see enemy repair halo
  w.spectating = true;
  assert.ok(computeBuildingRepairHaloSpec(w, eYard), 'Spectator sees enemy self-repair halo');
});
