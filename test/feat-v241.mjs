import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input, APEX_STRIKE_TYPES, HERO_FLAGSHIP_TYPES } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V241: Alt+K selects Tier-3 Apex/Hero Strike Force cleanly excluding chaff & Shift+Alt+K isolates Heroes/Flagships', () => {
  for (const t of ['vanguard', 'volkov', 'titan', 'apoc', 'kirov', 'carrier']) {
    assert.ok(HERO_FLAGSHIP_TYPES.has(t) && APEX_STRIKE_TYPES.has(t));
  }
  const { world: w } = createMatch({ seed: 24101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const rifle = w.addUnit('player', 'rifle', yard.x + 3, yard.y);
  const cheetah = w.addUnit('player', 'cheetah', yard.x + 4, yard.y);
  const prism = w.addUnit('player', 'prism', yard.x + 5, yard.y);
  const titan = w.addUnit('player', 'titan', yard.x + 6, yard.y);
  const vanguard = w.addUnit('player', 'vanguard', yard.x + 7, yard.y);

  const pings = [];
  const cam = { x: 0, y: 0 };
  const game = { selection: new Set(), userPlay: false, userCam: false, minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) } };
  const inp = Object.create(Input.prototype);
  inp.world = w; inp.game = game; inp.cam = cam; inp.sound = { play: () => {} }; inp.clearTabPool = () => {};

  // Alt+K selects Prism + Titan + Vanguard (excludes cheap Rifle & Cheetah)
  const apex = inp.selectApexStrikeForce(false, true);
  assert.equal(apex.length, 3);
  assert.ok(game.selection.has(prism.id) && game.selection.has(titan.id) && game.selection.has(vanguard.id));
  assert.ok(!game.selection.has(rifle.id) && !game.selection.has(cheetah.id));
  assert.equal(pings[pings.length - 1].col, '#ffd866');

  // Shift+Alt+K isolates ONLY Heroes & Apex Flagships (Titan + Vanguard, excluding Prism Tank)
  const heroes = inp.selectApexStrikeForce(true, false);
  assert.equal(heroes.length, 2);
  assert.ok(game.selection.has(titan.id) && game.selection.has(vanguard.id) && !game.selection.has(prism.id));

  // Fallback: if no Tier-3 units exist, Alt+K selects Lv3 Elite Ace veterans so it remains valuable mid-game
  prism.dead = titan.dead = vanguard.dead = true;
  cheetah.level = 2;
  const fallbackAces = inp.selectApexStrikeForce(false, false);
  assert.equal(fallbackAces.length, 1);
  assert.equal(fallbackAces[0].id, cheetah.id);

  // Keybinds sheet documents Alt+K with zero EN CJK leaks
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+K');
  assert.ok(entry, 'Alt+K documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+K EN label has zero CJK leaks');
});
