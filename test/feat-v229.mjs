import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input, DEFENSE_TURRET_TYPES } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

function makeInputHarness(w) {
  const pings = [];
  const cam = { x: 10, y: 10 };
  const game = {
    selection: new Set(),
    userPlay: false,
    userCam: false,
    markers: [],
    minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) },
  };
  const inp = Object.create(Input.prototype);
  inp.world = w;
  inp.game = game;
  inp.cam = cam;
  inp.sound = { play: () => {} };
  inp.clearTabPool = () => {};
  return { inp, game, cam, pings };
}

test('V229: Alt+T selects all online defense turrets for perimeter coverage & focus-fire, Shift+Alt+T triages damaged/offline turrets', () => {
  for (const t of ['laser', 'prism_tower', 'tesla', 'railgun', 'sam']) {
    assert.ok(DEFENSE_TURRET_TYPES.has(t), `${t} included in defense turret macro`);
  }

  const { world: w } = createMatch({ seed: 22901, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const me = w.localSide;
  // Provide abundant power so turrets are online
  w.addBuilding(me, 'npower', 12, 12);
  w.tick();

  const bLaser = w.addBuilding(me, 'laser', 18, 14);
  const bPrism = w.addBuilding(me, 'prism_tower', 22, 14);
  const bSam = w.addBuilding(me, 'sam', 20, 18);
  assert.ok(bLaser && bPrism && bSam, 'all three defense turret types spawned');

  const { inp, game, cam, pings } = makeInputHarness(w);

  // All healthy & online: Shift+Alt+T finds no problem turrets
  const noneIssues = inp.selectDefenseTurrets(true, true);
  assert.equal(noneIssues.length, 0, 'Shift+Alt+T returns empty when all turrets are healthy & online');

  // Alt+T selects all 3 online turrets (excluding Yard / Power Plant)
  const online = inp.selectDefenseTurrets(false, false);
  assert.equal(online.length, 3, 'Alt+T selects all 3 defense turrets');
  assert.ok(game.selection.has(bLaser.id) && game.selection.has(bPrism.id) && game.selection.has(bSam.id));
  assert.equal(cam.x, 10, 'single Alt+T does not force camera jump');
  assert.equal(pings[pings.length - 1].col, '#5ce8ff', 'online turret ping uses cyan');

  // Power off laser and damage SAM
  bLaser.poweredOff = true;
  bSam.hp = Math.floor(bSam.maxHp * 0.45);

  // Alt+T prefers online turrets (Prism + SAM; skips powered-off Laser)
  const onlineNow = inp.selectDefenseTurrets(false, true);
  assert.equal(onlineNow.length, 2, 'Alt+T prioritizes online turrets when some are powered off');
  assert.ok(game.selection.has(bPrism.id) && game.selection.has(bSam.id) && !game.selection.has(bLaser.id));
  assert.ok(Math.abs(cam.x - (bPrism.x + bSam.x) / 2) < 0.01, 'double-tap / panCamera centers on turret centroid');

  // Shift+Alt+T triages damaged SAM + powered-off Laser (excludes healthy online Prism)
  const triage = inp.selectDefenseTurrets(true, true);
  assert.equal(triage.length, 2, 'Shift+Alt+T isolates damaged & powered-off turrets');
  assert.ok(game.selection.has(bLaser.id) && game.selection.has(bSam.id) && !game.selection.has(bPrism.id));
  assert.equal(pings[pings.length - 1].col, '#ffaa3b', 'triage ping uses amber');

  // Fallback: if every turret is offline, Alt+T still selects all turrets so player can audit coverage & power them back on
  bPrism.poweredOff = true;
  bSam.poweredOff = true;
  const fallback = inp.selectDefenseTurrets(false, false);
  assert.equal(fallback.length, 3, 'Alt+T falls back to all defense turrets when none are online');

  // Keybinds cheat sheet includes Alt+T with clean EN copy
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+T');
  assert.ok(entry, 'Alt+T documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+T EN shortcut label has zero CJK leaks');
});
