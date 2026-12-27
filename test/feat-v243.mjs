import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V243: Alt+N scrambles mobile AA units, Shift+Alt+N combines online AA turrets & unified right-click focus-fires incoming Kirov', () => {
  const { world: w } = createMatch({ seed: 24301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'npower', yard.tx - 4, yard.ty);
  const sam = w.addBuilding('player', 'sam', yard.tx + 5, yard.ty);
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 8, yard.ty); // ground-only turret -> excluded!
  const hunter = w.addUnit('player', 'hunter', yard.x + 3, yard.y + 3);
  const rpg = w.addUnit('player', 'rocket', yard.x + 4, yard.y + 3);
  const cheetah = w.addUnit('player', 'cheetah', yard.x + 5, yard.y + 3); // ground-only -> excluded!
  const kirov = w.addUnit('enemy', 'kirov', yard.x + 7, yard.y + 2);
  w.tick();

  const pings = [];
  const cam = { x: 0, y: 0 };
  const game = { selection: new Set(), userPlay: false, userCam: false, markers: [], minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) } };
  const inp = Object.create(Input.prototype);
  inp.world = w; inp.game = game; inp.cam = cam; inp.sound = { play: () => {} }; inp.clearTabPool = () => {};
  inp.selectedUnits = Input.prototype.selectedUnits;
  inp.selectedBuildings = Input.prototype.selectedBuildings;
  inp.pickAt = () => kirov;

  // Alt+N selects mobile AA units (Hunter + RPG, excludes ground-only Cheetah) and focuses incoming Kirov with red ping
  const mobile = inp.selectAntiAirForce(false, true);
  assert.ok(mobile.some(e => e.id === hunter.id) && mobile.some(e => e.id === rpg.id));
  assert.ok(!mobile.some(e => e.id === cheetah.id), 'ground-only tank excluded from AA scramble');
  assert.ok(!mobile.some(e => e.id === sam.id), 'single Alt+N keeps mobile AA distinct from static turrets');
  assert.equal(cam.x, kirov.x, 'panCamera focuses visible incoming enemy Kirov');
  assert.equal(pings[pings.length - 1].col, '#ff5a52', 'incoming air threat uses crimson alert ping');

  // Shift+Alt+N grabs BOTH mobile AA units AND online SAM battery (excluding ground-only Prism Tower)
  const combined = inp.selectAntiAirForce(true, false);
  assert.ok(combined.some(e => e.id === hunter.id) && combined.some(e => e.id === sam.id));
  assert.ok(!combined.some(e => e.id === prism.id), 'ground-only Prism Tower excluded from Shift+Alt+N');

  // Unified right-click with combined units + SAM selected locks BOTH unit attack AND turretFocus onto Kirov!
  inp.rightCommand(kirov.x, kirov.y, false, false);
  assert.equal(hunter.order?.type, 'attack');
  assert.equal(hunter.targetId, kirov.id);
  assert.equal(sam.focusTargetId, kirov.id, 'selected SAM battery locks onto Kirov alongside mobile AA');

  // Keybinds sheet documents Alt+N with zero EN CJK leaks
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+N');
  assert.ok(entry, 'Alt+N documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+N EN copy has zero CJK leaks');
});
