import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { pickPriorityAssaultTarget } from '../src/sim/ai.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V225: Normal/Hard AI prioritizes linked Prism Towers & Nuclear Reactors over low-value fillers, and [Alt+B] cycles Yards & MCVs', () => {
  const { world: w } = createMatch({ seed: 22501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Place a linked Prism Tower cluster and Nuclear Power Plant in front of player's base
  const p1 = w.addBuilding('player', 'prism_tower', pYard.tx + 8, pYard.ty);
  const p2 = w.addBuilding('player', 'prism_tower', pYard.tx + 12, pYard.ty);
  const np = w.addBuilding('player', 'npower', pYard.tx + 10, pYard.ty + 4);
  const origin = { x: pYard.x + 22, y: pYard.y + 2 };

  // Normal/Hard AI (diffMul >= 0.9) surgically targets the high-value linked Prism cluster or Nuclear Reactor
  const smartTarget = pickPriorityAssaultTarget(w, 'enemy', origin, 1.0);
  assert.ok(smartTarget && (smartTarget.id === p1.id || smartTarget.id === p2.id || smartTarget.id === np.id),
    `Normal/Hard AI prioritizes linked prism/npower (got ${smartTarget?.type})`);

  // Easy AI (diffMul < 0.9) stays forgiving and picks standard Yard
  const easyTarget = pickPriorityAssaultTarget(w, 'enemy', origin, 0.72);
  assert.equal(easyTarget?.id, pYard.id, 'Easy AI stays simple and targets standard Yard');

  // [Alt+B] cycles Construction Yards + expansion MCVs cleanly
  const mcv = w.addUnit('player', 'mcv', pYard.x + 15, pYard.y + 8);
  const cam = { x: 0, y: 0 };
  const pings = [];
  const game = { selection: new Set(), minimap: { pingFocus: (x, y) => pings.push([x, y]) } };
  const input = Object.create(Input.prototype);
  input.world = w;
  input.game = game;
  input.cam = cam;
  input.sound = { play() {} };

  const t1 = input.cycleBaseYards(true);
  assert.equal(t1?.id, pYard.id);
  assert.equal(cam.x, pYard.x);

  const t2 = input.cycleBaseYards(true);
  assert.equal(t2?.id, mcv.id, 'second Alt+B cycles cleanly to expansion MCV');
  assert.equal(cam.x, mcv.x);
  assert.equal(pings.length, 2);

  const chord = PRO_CHORD_SHORTCUTS.find(c => c.keys === 'Alt+B');
  assert.ok(chord && !/[\u4e00-\u9fff]/.test(chord.en));
});
