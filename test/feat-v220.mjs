import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectSupportTetherSpecs } from '../src/render/tacticalUx.js';

test('V220: collectSupportTetherSpecs builds fog-safe 3D Prism Tower relay links, Repair Bay lasers & Field Hospital bio-heal tethers', () => {
  const { world: w } = createMatch({ seed: 22001, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Add 2 powered Prism Towers within 7.8 tiles + 1 powered Repair Bay + 1 owned Hospital
  const p1 = w.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty);
  const p2 = w.addBuilding('player', 'prism_tower', yard.tx + 8, yard.ty);
  const rep = w.addBuilding('player', 'repair', yard.tx + 4, yard.ty + 4);
  const hosp = w.addBuilding('player', 'hospital', yard.tx + 9, yard.ty + 4);
  w.power.player.low = false;

  const dmgTank = w.addUnit('player', 'cheetah', rep.x + 1.5, rep.y);
  dmgTank.hp = Math.round(dmgTank.maxHp * 0.5);
  const dmgInf = w.addUnit('player', 'rifle', hosp.x + 2.0, hosp.y);
  dmgInf.hp = Math.round(dmgInf.maxHp * 0.4);
  w.updateFog();

  const specs = collectSupportTetherSpecs(w);
  assert.equal(specs.some(s => s.kind === 'prismRelay'), true, 'linked Prism Towers emit prismRelay tether');
  assert.equal(specs.some(s => s.kind === 'repairTether' && s.targetRing === true), true, 'Repair Bay emits welding tether to wounded tank');
  assert.equal(specs.some(s => s.kind === 'healTether' && s.targetRing === true), true, 'Hospital emits bio-heal tether to wounded infantry');

  // Powered-off Prism Tower breaks its relay link
  p2.poweredOff = true;
  assert.equal(collectSupportTetherSpecs(w).some(s => s.kind === 'prismRelay'), false, 'powered-off Prism Tower breaks relay link');
  p2.poweredOff = false;

  // Enemy tethers in unexplored black fog must NOT leak
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'prism_tower', eYard.tx - 4, eYard.ty);
  w.addBuilding('enemy', 'prism_tower', eYard.tx - 8, eYard.ty);
  w.fog.fill(0);
  w.updateFog();
  const visiblePrismLinks = collectSupportTetherSpecs(w).filter(s => s.kind === 'prismRelay');
  assert.equal(visiblePrismLinks.length, 1, 'enemy Prism Tower relay in black fog does not leak');

  const renSrc = fs.readFileSync('src/render/renderer.js', 'utf8');
  const bfSrc = fs.readFileSync('src/render/battlefieldOverlays.js', 'utf8');
  assert.match(renSrc, /syncSupportTethers\(w\)/);
  assert.match(bfSrc, /getOverlayGeos\(renderer, 'supportTether'\)/);
  assert.match(renSrc, /if \(this\.supportTetherPool\) for \(const item of this\.supportTetherPool\) item\.g\.visible = false;/);
});
