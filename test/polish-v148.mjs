import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

// 1. Alt+S / selectArmyUnits({ siegeOnly: true }) selects Siege Artillery & Specialists exclusively
{
  const { world } = createMatch({ seed: 14801, map: 'plains' });
  const tank = world.addUnit('player', 'cheetah', 20, 20);
  const mlrs = world.addUnit('player', 'mlrs', 40, 40);
  const sniper = world.addUnit('player', 'sniper', 44, 42);
  const eng = world.addUnit('player', 'engineer', 46, 44);

  const input = Object.create(Input.prototype);
  input.world = world;
  input.game = { selection: new Set([tank.id]), userPlay: false, userCam: false, minimap: { pingFocus() {} } };
  input.cam = { x: 10, y: 10 };
  input.sound = { play() {} };
  input.updateCursorState = () => {};

  assert.equal(input.selectArmyUnits({ siegeOnly: true }), true);
  assert.equal(input.game.selection.size, 3, 'selects MLRS, Sniper & Engineer');
  assert.equal(input.game.selection.has(mlrs.id), true);
  assert.equal(input.game.selection.has(sniper.id), true);
  assert.equal(input.game.selection.has(eng.id), true);
  assert.equal(input.game.selection.has(tank.id), false, 'regular tank excluded from Siege/Specialist selection');

  // Double-press centers camera on centroid
  assert.equal(input.selectArmyUnits({ siegeOnly: true }), true);
  assert.ok(Math.abs(input.cam.x - (40 + 44 + 46) / 3) < 0.2, 'double-press focuses siege/specialist centroid');
}

// 2. Pro Tactical Chords reference list is complete & zero-CJK in EN
{
  assert.ok(PRO_CHORD_SHORTCUTS.length >= 12);
  for (const c of PRO_CHORD_SHORTCUTS) {
    assert.ok(c.keys && c.zh && c.en);
    assert.equal(/[\u4e00-\u9fff]/.test(c.en), false, `EN chord label zero-CJK: ${c.en}`);
  }
  assert.ok(PRO_CHORD_SHORTCUTS.some(c => /Alt\+S/.test(c.keys)), 'includes Alt+S');
  assert.ok(PRO_CHORD_SHORTCUTS.some(c => /Alt\+E/.test(c.keys)), 'includes Alt+E');
  assert.ok(PRO_CHORD_SHORTCUTS.some(c => /Alt\+H/.test(c.keys)), 'includes Alt+H');
}

console.log('V148 Alt+S Siege/Specialists & Pro Tactical Chords sheet PASS');
