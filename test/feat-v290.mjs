import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeFuelDepotHazardSpec } from '../src/render/renderer.js';

test('V290: computeFuelDepotHazardSpec shows fog-safe ambush & critical-fuse 3D blast rings for Volatile Fuel Depots', () => {
  const { world: w } = createMatch({ seed: 29001, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  const depot = w.addBuilding('neutral', 'fuel_depot', yard.tx + 6, yard.ty + 5);
  w.updateFog();

  // Idle intact depot with no nearby hostiles -> null (zero visual clutter)
  assert.equal(computeFuelDepotHazardSpec(w, depot), null);

  // Visible hostile tank enters blast radius -> amber ambush ring
  const foeTank = w.addUnit('enemy', 'tyrant', depot.x + 2.2, depot.y);
  w.updateFog();
  const amb = computeFuelDepotHazardSpec(w, depot);
  assert.ok(amb, 'Visible hostile inside fuel depot blast radius triggers ambush ring');
  assert.equal(amb.kind, 'ambush');
  assert.equal(amb.colorHex, 0xffa624);
  assert.equal(amb.foesInBlast, 1);

  // Critical HP <= 55% or chain fuse -> rapid crimson blast ring
  depot.hp = Math.round(depot.maxHp * 0.48);
  const crit = computeFuelDepotHazardSpec(w, depot);
  assert.equal(crit.kind, 'critical');
  assert.equal(crit.colorHex, 0xff4622);
  assert.ok(crit.pulseHz > amb.pulseHz);

  // Fog-hidden depot in enemy base must NEVER leak
  foeTank.dead = true;
  const hiddenDepot = w.addBuilding('neutral', 'fuel_depot', eYard.tx - 4, eYard.ty - 4);
  hiddenDepot.hp = Math.round(hiddenDepot.maxHp * 0.3);
  w.updateFog();
  assert.equal(computeFuelDepotHazardSpec(w, hiddenDepot), null, 'Fog-hidden fuel depot must not leak');
});
