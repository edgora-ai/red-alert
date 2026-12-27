import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V221: [Alt+C] cycles damaged structures by severity & auto-repairs with Shift, and Minimap Alt+RMB issues quick Attack-Move filtering harvesters', () => {
  const { world: w } = createMatch({ seed: 22101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const pwr = w.addBuilding('player', 'power', yard.tx + 4, yard.ty);
  yard.hp = Math.round(yard.maxHp * 0.72);
  pwr.hp = Math.round(pwr.maxHp * 0.30);

  const pings = [];
  const cam = { x: 10, y: 10 };
  const game = {
    selection: new Set(),
    markers: [],
    minimap: { pingFocus: (x, y, c) => pings.push({ x, y, c }) },
  };
  const input = Object.create(Input.prototype);
  input.world = w;
  input.game = game;
  input.cam = cam;
  input.sound = { play() {} };

  // 1) First Alt+C picks the most severely damaged structure (power @ 30% HP), selects & pans camera
  const first = input.cycleDamagedBuilding(false);
  assert.equal(first?.id, pwr.id, 'selects lowest HP% damaged building first');
  assert.equal(game.selection.has(pwr.id), true);
  assert.equal(cam.x, pwr.x);
  assert.equal(pings.length, 1);

  // 2) Shift+Alt+C immediately enables self-repair on the selected damaged structure
  input.cycleDamagedBuilding(true);
  assert.equal(pwr.repairSelf, true, 'Shift+Alt+C triggers self-repair on damaged building');

  // 3) Next Alt+C cycles to the second damaged building (yard @ 72% HP)
  const second = input.cycleDamagedBuilding(false);
  assert.equal(second?.id, yard.id, 'cycles to next damaged building');

  // 4) Minimap Alt+RMB quick Attack-Move commands combat units while filtering out harvesters
  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.x + 2, yard.y + 2);
  const tank = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 3);
  game.selection = new Set([harv.id, tank.id]);
  const ok = input.minimapQuickAttackMove(64, 64, false, false);
  assert.equal(ok, true);
  assert.equal(tank.order?.type, 'attackmove', 'combat tank receives attackmove order');
  assert.notEqual(harv.order?.type, 'attackmove', 'harvester excluded from quick minimap attack-move');
  assert.equal(game.markers.some(m => m.type === 'attack' && m.x === 64), true);

  // 5) PRO_CHORD_SHORTCUTS documents Alt+C / Alt+RMB Map in EN (zero CJK)
  const chord = PRO_CHORD_SHORTCUTS.find(c => c.keys.includes('Alt+C'));
  assert.ok(chord && !/[\u4e00-\u9fff]/.test(chord.en));
});
