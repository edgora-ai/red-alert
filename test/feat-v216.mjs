import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectSuperChargeSpireSpecs } from '../src/render/tacticalUx.js';

test('V216: diegetic 3D Superweapon charge spires obey Fog-of-War, trigger within <=25s or READY, and damaged building smoke obeys groundY', () => {
  const { world: w } = createMatch({ seed: 21601, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  // Without 'super' upgrade -> no spires
  assert.deepEqual(collectSuperChargeSpireSpecs(w), []);

  // Grant player & enemy 'super' upgrade; player has 10s left, enemy is READY in unexplored fog
  w.upgrades.player.owned.add('super');
  w.upgrades.enemy.owned.add('super');
  w.superCd.player = 10 * TICK_RATE;
  w.superCd.enemy = 0;
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'radar', pYard.tx + 4, pYard.ty);
  w.fog.fill(0);
  w.updateFog();

  const specs = collectSuperChargeSpireSpecs(w);
  assert.equal(specs.length, 1, 'only visible allied spire appears; enemy base in fog must NOT leak');
  assert.equal(specs[0].side, 'player');
  assert.equal(specs[0].isNuke, false);
  assert.equal(specs[0].ready, false);
  assert.ok(specs[0].chargePct > 0.5 && specs[0].chargePct < 0.7, '10s left on 25s window -> ~60% charge');

  // When enemy base is revealed, enemy Soviet Nuke READY spire appears with isNuke: true
  w.fog.fill(2);
  const bothSpecs = collectSuperChargeSpireSpecs(w);
  assert.equal(bothSpecs.length, 2, 'revealed enemy superweapon spire renders');
  const enemySpec = bothSpecs.find(s => s.side === 'enemy');
  assert.ok(enemySpec && enemySpec.isNuke === true && enemySpec.ready === true && enemySpec.chargePct === 1);

  // Disabled when noSuperweapons mutator is active
  w.noSuperweapons = true;
  assert.deepEqual(collectSuperChargeSpireSpecs(w), []);

  // Renderer checks: shared spire geometries, reset hiding, and high-ground groundY on damaged building/tank smoke
  const renSrc = fs.readFileSync('src/render/renderer.js', 'utf8');
  const animSrc = fs.readFileSync('src/render/entityAnimation.js', 'utf8');
  const bfSrc = fs.readFileSync('src/render/battlefieldOverlays.js', 'utf8');
  assert.match(renSrc, /syncSuperChargeSpires\(w\)/);
  assert.match(bfSrc, /getOverlayGeos\(renderer, 'superSpire'\)/);
  assert.match(renSrc, /if \(this\.superSpirePool\) for \(const item of this\.superSpirePool\) item\.g\.visible = false;/);
  assert.match(animSrc, /y: groundY \+ rec\.topY \* 0\.8/);
});
