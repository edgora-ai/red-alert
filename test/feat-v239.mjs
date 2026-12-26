import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectMinimapSuperBeacons } from '../src/render/minimap.js';

test('V239: Minimap Superweapon Silo beacons track charging <=25s & READY facilities while obeying Fog-of-War', () => {
  const { world: w } = createMatch({ seed: 23901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('player', 'radar', pYard.tx + 4, pYard.ty);
  w.upgrades.player.owned.add('super');
  w.upgrades.enemy.owned.add('super');
  w.superCd.player = 40 * TICK_RATE;
  w.superCd.enemy = 0; // enemy Nuke READY, but enemy Yard is under unexplored shroud!
  w.tick();

  // Player >25s -> no beacon; Enemy under shroud -> NEVER leaks through fog!
  assert.equal(collectMinimapSuperBeacons(w).length, 0, 'far cooldown & shrouded enemy silo emit zero beacons');

  // Drop player Ion Cannon to 10s charging -> cyan ⚡ beacon appears
  w.superCd.player = 10 * TICK_RATE;
  const charging = collectMinimapSuperBeacons(w);
  assert.equal(charging.length, 1);
  assert.equal(charging[0].glyph, '⚡');
  assert.equal(charging[0].ready, false);
  assert.equal(charging[0].hostile, false);
  assert.ok(charging[0].chargePct > 0.5 && charging[0].chargePct < 0.7);

  // Reveal enemy yard -> hostile crimson ☢ READY beacon appears!
  w.fog[w.idx(Math.floor(eYard.x), Math.floor(eYard.y))] = 2;
  w.superCd.player = 0;
  const both = collectMinimapSuperBeacons(w);
  assert.equal(both.length, 2, 'both friendly Ion & revealed hostile Nuke beacons active');
  const foeBeacon = both.find(b => b.hostile);
  assert.ok(foeBeacon && foeBeacon.glyph === '☢' && foeBeacon.ready === true && foeBeacon.color === '#ff5a52');
});
