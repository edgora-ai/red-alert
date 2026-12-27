import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/ui/ui.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V279: Idle Harvester alert carries ids for 1-click Auto-Mine & Shift+Alt+B selects all ConYards + MCVs simultaneously', () => {
  const { world: w } = createMatch({ seed: 27901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // 1) Idle Harvester alert + 1-click harvest dispatch
  const h1 = w.addUnit('player', 'harvester', yard.x + 5, yard.y + 4);
  const h2 = w.addUnit('player', 'harvester', yard.x + 7, yard.y + 4);
  h1.order = { type: 'idle' }; h1.harvest = { state: 'idle' };
  h2.order = { type: 'idle' }; h2.harvest = { state: 'idle' };

  const alertsEn = collectTacticalAlerts(w, true);
  const idleAl = alertsEn.find(a => a.kind === 'idleHarv');
  assert.ok(idleAl, 'Expected idleHarv alert');
  assert.equal(idleAl.ids.length >= 2, true, 'idleHarv alert tracks all idle harvester IDs');
  assert.ok(idleAl.sub.includes('MINE'), 'EN idleHarv sub mentions MINE');
  assert.equal(/[\u4e00-\u9fff]/.test(idleAl.label + idleAl.sub), false, 'EN idleHarv alert zero CJK');

  // Dispatching 1-click Auto-Mine transitions both idle harvesters back into harvest order & clears idleHarv alert
  w.issueCommand('player', { type: 'harvest', ids: idleAl.ids });
  w.tick();
  assert.equal(h1.order.type, 'harvest');
  assert.equal(h2.order.type, 'harvest');
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'idleHarv'), false, 'idleHarv alert clears after 1-click Auto-Mine');

  // 2) Shift+Alt+B selects ALL Yards + MCVs simultaneously
  const mcv = w.addUnit('player', 'mcv', yard.x + 9, yard.y + 5);
  const cam = { x: 10, y: 10 };
  const game = { selection: new Set(), userPlay: false, userCam: false, minimap: { pingFocus() {} } };
  const input = Object.create(Input.prototype);
  input.world = w; input.cam = cam; input.game = game; input.sound = { play() {} }; input.clearTabPool = () => {};

  input.cycleBaseYards(true, false);
  assert.equal(game.selection.size, 1, 'Alt+B single-press selects 1 hub');
  const all = input.cycleBaseYards(true, true);
  assert.equal(all.length, 2);
  assert.equal(game.selection.size, 2, 'Shift+Alt+B selects ALL Yards + MCVs');
  assert.equal(game.selection.has(yard.id) && game.selection.has(mcv.id), true);

  const bEntry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+B');
  assert.ok(/Shift/.test(bEntry.en) && /Shift/.test(bEntry.zh));
  assert.equal(/[\u4e00-\u9fff]/.test(bEntry.en), false);
});
