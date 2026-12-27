import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V249: Alt+V selects Engineer Corps cleanly excluding combat units & Shift+Alt+V prioritizes idle Engineers', () => {
  const { world: w } = createMatch({ seed: 24901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const engIdle = w.addUnit('player', 'engineer', yard.x + 3, yard.y + 3);
  const engBusy = w.addUnit('player', 'engineer', yard.x + 6, yard.y + 3);
  engBusy.order = { type: 'capture', targetId: 999 };
  const sniper = w.addUnit('player', 'sniper', yard.x + 4, yard.y + 5);
  const mirage = w.addUnit('player', 'mirage', yard.x + 6, yard.y + 5);

  const pings = [];
  const cam = { x: 0, y: 0 };
  const game = { selection: new Set(), userPlay: false, userCam: false, minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) } };
  const inp = Object.create(Input.prototype);
  inp.world = w; inp.game = game; inp.cam = cam; inp.sound = { play: () => {} }; inp.clearTabPool = () => {};

  // Alt+V selects ALL friendly Engineers (excluding Snipers & Mirage Tanks)
  const allEng = inp.selectEngineers(false, true);
  assert.equal(allEng.length, 2);
  assert.ok(game.selection.has(engIdle.id) && game.selection.has(engBusy.id));
  assert.ok(!game.selection.has(sniper.id) && !game.selection.has(mirage.id));
  assert.equal(pings[pings.length - 1].col, '#4effb4', 'Engineer focus ping uses emerald');

  // Shift+Alt+V isolates ONLY idle Engineers without interrupting busy capturing Engineers!
  const idleOnly = inp.selectEngineers(true, true);
  assert.equal(idleOnly.length, 1);
  assert.equal(idleOnly[0].id, engIdle.id);
  assert.equal(cam.x, engIdle.x);

  // If every Engineer is busy, Shift+Alt+V gracefully falls back to all Engineers
  engIdle.order = { type: 'move', x: yard.x + 10, y: yard.y + 10 };
  const fallback = inp.selectEngineers(true, false);
  assert.equal(fallback.length, 2);

  // Keybinds sheet documents Alt+V with zero EN CJK leaks
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+V');
  assert.ok(entry, 'Alt+V documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+V EN copy has zero CJK leaks');
});
