import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { resolveUnitStanceBadge } from '../src/render/renderer.js';
import { Input, STRATEGIC_LANDMARK_TYPES } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V233: 3D Unit Stance Badges distinguish Hold-Fire vs Hold-Ground while never leaking enemy stance', () => {
  const { world: w } = createMatch({ seed: 23301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const sniper = w.addUnit('player', 'sniper', yard.x + 4, yard.y);
  const tank = w.addUnit('player', 'tyrant', yard.x + 6, yard.y);
  const enemy = w.addUnit('enemy', 'tyrant', yard.x + 9, yard.y);

  // Default guard stance -> no badge clutter
  assert.equal(resolveUnitStanceBadge(sniper, w), null);
  assert.equal(resolveUnitStanceBadge(tank, w), null);

  // Hold-ground stance shows 'hold'
  tank.stance = 'hold';
  assert.equal(resolveUnitStanceBadge(tank, w), 'hold');

  // Hold-fire overrides hold-ground (higher urgency so players never forget muted ambush units)
  sniper.stance = 'hold';
  sniper.holdFire = true;
  assert.equal(resolveUnitStanceBadge(sniper, w), 'holdFire');

  // Enemy unit in holdFire / hold NEVER leaks its stance badge to player
  enemy.holdFire = true;
  enemy.stance = 'hold';
  assert.equal(resolveUnitStanceBadge(enemy, w), null, 'enemy unit stance never leaks to player');

  // Spectator with full vision (observerVision = null) CAN see all stances for broadcast clarity
  const specW = { spectating: true, observerVision: null, localSide: 'player', allied: (a, b) => a === b };
  assert.equal(resolveUnitStanceBadge(enemy, specW), 'holdFire', 'unfiltered spectator sees unit stance badges');
});

test('V233: Alt+L cycles visible Strategic Landmarks prioritizing neutral/uncaptured & obeys Fog-of-War', () => {
  for (const t of ['derrick', 'uplink', 'hospital', 'bridge_hut', 'outpost']) {
    assert.ok(STRATEGIC_LANDMARK_TYPES.has(t), `${t} included in landmark cycle`);
  }

  const { world: w } = createMatch({ seed: 23302, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Place 3 visible landmarks right around player's base: 1 allied, 1 enemy, 1 neutral
  const bAlly = w.addBuilding('player', 'hospital', yard.tx + 5, yard.ty);
  const bEnemy = w.addBuilding('enemy', 'uplink', yard.tx + 8, yard.ty);
  const bNeutral = w.addBuilding('neutral', 'derrick', yard.tx + 5, yard.ty + 4);
  w.tick();

  const pings = [];
  const cam = { x: 0, y: 0 };
  const inp = Object.create(Input.prototype);
  inp.world = w;
  inp.cam = cam;
  inp.game = { userCam: false, minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) } };
  inp.sound = { play: () => {} };

  // First Alt+L jumps to neutral derrick (priority 0) with golden ping
  const first = inp.cycleStrategicLandmarks(false);
  assert.ok(first, 'found visible strategic landmark');
  assert.equal(first.side, 'neutral', 'neutral uncaptured landmark prioritized first');
  assert.equal(cam.x, first.x);
  assert.equal(pings[pings.length - 1].col, '#ffe066', 'neutral landmark uses golden ping');

  // Cycling with uncapturedOnly=true (Shift+Alt+L) skips allied hospital
  const seenUncaptured = new Set();
  for (let i = 0; i < 6; i++) {
    const t = inp.cycleStrategicLandmarks(true);
    if (t) seenUncaptured.add(t.id);
  }
  assert.ok(!seenUncaptured.has(bAlly.id), 'Shift+Alt+L skips already-owned allied landmarks');
  assert.ok(seenUncaptured.has(bNeutral.id) && seenUncaptured.has(bEnemy.id), 'Shift+Alt+L visits both neutral & enemy visible landmarks');

  // Keybinds cheat sheet includes Alt+L with zero EN CJK leaks
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+L');
  assert.ok(entry, 'Alt+L documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+L EN copy has zero CJK leaks');
});
