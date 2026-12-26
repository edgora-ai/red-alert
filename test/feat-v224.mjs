import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { triggerWeaponMuzzle } from '../src/render/weaponVfx.js';
import { formatSeatStatusLine } from '../src/render/scoreboard.js';

test('V224: heavy ground muzzle triggers concussion dust ring respecting groundY, and Battle Roster hides enemy tech/army in Fog-of-War', () => {
  // 1) Heavy ground cannon on hill (gy = 1.5) spawns ground concussion ring + elevated dust
  const rings = [];
  const spawns = [];
  const mockParts = {
    ring: (...a) => rings.push(a),
    muzzle: () => {},
    spawn: (p) => spawns.push(p),
  };
  triggerWeaponMuzzle(mockParts, { x: 40, y: 40, dir: 0, weapon: 'hcannon', big: true }, 1.5);
  assert.equal(rings.length, 1, 'heavy tank cannon spawns concussion ring');
  assert.ok(spawns.some(p => p.layer === 'smoke' && Math.abs(p.y - 1.58) < 0.05), 'concussion dust respects terrain groundY');

  // Light rifleman does NOT spawn heavy concussion ring
  rings.length = 0;
  triggerWeaponMuzzle(mockParts, { x: 40, y: 40, dir: 0, weapon: 'mg', big: false }, 0);
  assert.equal(rings.length, 0, 'light rifle does not spawn heavy concussion ring');

  // 2) Battle Roster fog-safe formatting: allied seat shows T3/army/SW; hostile seat leaks ZERO tech/army/SW
  const { world: w } = createMatch({ seed: 22401, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  w.upgrades.enemy.owned.add('super');
  w.superCd.enemy = 0;
  const allyLineEn = formatSeatStatusLine(w, 'player', true);
  assert.match(allyLineEn, /T3 · ⚔\d+ · ⚡SW/, 'allied row shows Tech Tier, Army count & SW ready');
  assert.equal(/[\u4e00-\u9fff]/.test(allyLineEn), false);

  const enemyLineEn = formatSeatStatusLine(w, 'enemy', true);
  assert.equal(/T[123]|⚔|⚡SW/.test(enemyLineEn), false, 'hostile row MUST NOT leak enemy tech/army/SW in live play');
  assert.equal(/[\u4e00-\u9fff]/.test(enemyLineEn), false);

  // In Replay/Spectator mode, enemy row DOES expose full tech/army/SW telemetry
  w.replaying = true;
  const specEnemyEn = formatSeatStatusLine(w, 'enemy', true);
  assert.match(specEnemyEn, /T3 · ⚔\d+ · ⚡SW/, 'replay/spectator exposes full telemetry for all seats');
});
