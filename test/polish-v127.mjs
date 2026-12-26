import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, WEAPONS, ECON, BUILDINGS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computeHoverRangeVisual } from '../src/render/tacticalUx.js';
import { buildHoverCardData } from '../src/render/ui.js';

test('V127: hover threat & support range rings compute exact effective range and strictly obey Fog of War', () => {
  const w = createSkirmish(12701, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // Visible enemy Tesla Coil projects crimson threat range ring matching exact effectiveRange
  const foeCoil = w.addBuilding('enemy', 'tesla', yard.tx + 6, yard.ty);
  w.updateFog();
  const vis = computeHoverRangeVisual(w, foeCoil);
  assert.ok(vis, 'visible enemy turret returns threat ring');
  assert.equal(vis.kind, 'hostileWeapon');
  assert.equal(vis.colorHex, 0xff4b42);
  assert.equal(vis.radius, WEAPONS.teslaW.range);

  // EMP-stunned enemy turret dims to amber offline ring
  foeCoil.stun = 40;
  const visStun = computeHoverRangeVisual(w, foeCoil);
  assert.equal(visStun.kind, 'hostileOffline');
  assert.equal(visStun.colorHex, 0xd49b42);
  foeCoil.stun = 0;

  // Hover card includes RNG tag matching threat ring
  const hc = buildHoverCardData(w, foeCoil, true);
  assert.ok(hc.tags.some(t => t.text.includes(`RNG ${WEAPONS.teslaW.range}`)), `hover tags: ${JSON.stringify(hc.tags)}`);

  // Fog-hidden enemy turret NEVER leaks a range ring!
  const hiddenFoe = w.addBuilding('enemy', 'prism_tower', w.w - 4, w.h - 4);
  w.updateFog();
  assert.equal(computeHoverRangeVisual(w, hiddenFoe), null, 'fogged enemy must not leak threat range ring');

  // Support structures: Repair Bay, Hospital, and explosive Fuel Depot project exact radius rings
  const repair = w.addBuilding('player', 'repair', yard.tx + 3, yard.ty + 3);
  const repVis = computeHoverRangeVisual(w, repair);
  assert.equal(repVis.kind, 'repair');
  assert.equal(repVis.radius, ECON.repair.radius);

  const depot = w.addBuilding('neutral', 'fuel_depot', yard.tx + 4, yard.ty - 3);
  const depVis = computeHoverRangeVisual(w, depot);
  assert.equal(depVis.kind, 'blast');
  assert.equal(depVis.radius, BUILDINGS.fuel_depot.blastRadius);
});
