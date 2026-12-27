import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

function makeInput(world) {
  const cam = { x: 10, y: 10, dist: 24 };
  const game = { selection: new Set(), userPlay: false, userCam: false, minimap: { pingFocus() {} } };
  const input = Object.create(Input.prototype);
  input.world = world;
  input.cam = cam;
  input.game = game;
  input.sound = { play() {} };
  input.clearTabPool = () => {};
  input.updateCursorState = () => {};
  return { input, game };
}

test('V274: Shift+Alt+E selects idle-only Air Wing & Shift+Alt+S selects Siege Artillery only for fast [D] deployment', () => {
  const { world: w } = createMatch({ seed: 27401, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  const idleAir = w.addUnit('player', 'reaper', yard.x + 4, yard.y + 4);
  const busyAir = w.addUnit('player', 'gunship', yard.x + 6, yard.y + 4);
  busyAir.order = { type: 'attackmove', x: 50, y: 50 };

  const mlrs = w.addUnit('player', 'mlrs', yard.x + 8, yard.y + 6);
  const longsword = w.addUnit('player', 'longsword', yard.x + 10, yard.y + 6);
  const sniper = w.addUnit('player', 'sniper', yard.x + 12, yard.y + 6);
  const eng = w.addUnit('player', 'engineer', yard.x + 14, yard.y + 6);

  const { input, game } = makeInput(w);

  // Alt+E selects both air units; Shift+Alt+E selects ONLY idleAir
  input.selectArmyUnits({ airOnly: true, idleOnly: false });
  assert.equal(game.selection.size, 2);
  input.selectArmyUnits({ airOnly: true, idleOnly: true });
  assert.equal(game.selection.size, 1);
  assert.equal(game.selection.has(idleAir.id), true);
  assert.equal(game.selection.has(busyAir.id), false);

  // Alt+S selects all 4 specialists; Shift+Alt+S (artilleryOnly) selects ONLY mlrs + longsword
  input.selectArmyUnits({ siegeOnly: true, artilleryOnly: false });
  assert.equal(game.selection.size, 4);
  input.selectArmyUnits({ siegeOnly: true, artilleryOnly: true });
  assert.equal(game.selection.size, 2);
  assert.equal(game.selection.has(mlrs.id) && game.selection.has(longsword.id), true);
  assert.equal(game.selection.has(sniper.id) || game.selection.has(eng.id), false);

  // PRO_CHORD_SHORTCUTS synced & EN pure
  const eEntry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+E');
  const sEntry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+S');
  assert.ok(/Shift/.test(eEntry.en) && /Shift/.test(sEntry.en));
  assert.equal(/[\u4e00-\u9fff]/.test(eEntry.en + sEntry.en), false);
});
