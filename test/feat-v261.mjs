import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeBuildingPowerAlertSpec } from '../src/render/renderer.js';

test('V261: computeBuildingPowerAlertSpec distinguishes EMP, Sabotage, Low Power & Powered Off without leaking enemy internal grid', () => {
  const { world: w } = createMatch({ seed: 26101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  const laser = w.addBuilding('player', 'laser', yard.tx + 5, yard.ty);
  const foeLaser = w.addBuilding('enemy', 'laser', eYard.tx - 5, eYard.ty);

  // Healthy grid -> null
  w.power.player.low = false;
  assert.equal(computeBuildingPowerAlertSpec(w, laser), null);

  // Low power -> amber warning beacon (unless hero-overcharged!)
  w.power.player.low = true;
  assert.equal(computeBuildingPowerAlertSpec(w, laser)?.kind, 'low_power');
  laser.overcharged = 30;
  assert.equal(computeBuildingPowerAlertSpec(w, laser), null, 'overcharged turret ignores low-power blackout');
  laser.overcharged = 0;

  // Sabotage blackout -> urgent crimson beacon
  w.powerSabotage = { player: 120 };
  assert.equal(computeBuildingPowerAlertSpec(w, laser)?.kind, 'sabotage');
  w.powerSabotage = { player: 0 };

  // Manual poweredOff -> calm slate standby beacon
  laser.poweredOff = true;
  assert.equal(computeBuildingPowerAlertSpec(w, laser)?.kind, 'powered_off');
  laser.poweredOff = false;

  // Enemy low power NEVER leaks internally, whereas EMP stun IS visible on enemy buildings
  w.power.enemy.low = true;
  foeLaser.poweredOff = true;
  assert.equal(computeBuildingPowerAlertSpec(w, foeLaser), null, 'enemy poweredOff/lowPower never leaks');
  foeLaser.stun = 60;
  assert.equal(computeBuildingPowerAlertSpec(w, foeLaser)?.kind, 'emp', 'EMP stun beacon visible on enemy turret');
});
