import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

function makeInput(world) {
  const cam = { x: 10, y: 10, dist: 24 };
  const pings = [];
  const toasts = [];
  const game = {
    selection: new Set(),
    userPlay: false,
    userCam: false,
    minimap: { pingFocus: (x, y, c) => pings.push({ x, y, c }) },
    ui: { toast: (m) => toasts.push(m) },
  };
  const input = Object.create(Input.prototype);
  input.world = world;
  input.cam = cam;
  input.game = game;
  input.sound = { play() {} };
  input.clearTabPool = () => {};
  return { input, game, cam, pings, toasts };
}

test('V257: Alt+J selects globally wounded combat units prioritizing Aces/Heroes & Shift+Alt+J orders immediate retreat-repair', () => {
  const { world: w } = createMatch({ seed: 25701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'repair', yard.tx + 5, yard.ty);

  const healthy = w.addUnit('player', 'tyrant', yard.x + 12, yard.y + 4);
  const rookie = w.addUnit('player', 'cheetah', yard.x + 16, yard.y + 8);
  rookie.hp = Math.round(rookie.maxHp * 0.30);
  const acePrism = w.addUnit('player', 'prism', yard.x + 20, yard.y + 12);
  acePrism.level = 2;
  acePrism.hp = Math.round(acePrism.maxHp * 0.45);
  const hurtHarv = w.addUnit('player', 'harvester', yard.x + 8, yard.y + 8);
  hurtHarv.hp = Math.round(hurtHarv.maxHp * 0.40);

  const { input, game, cam, pings } = makeInput(w);

  // Alt+J selects ONLY wounded combat units (rookie + acePrism), excluding healthy tank & harvester, snapping camera to Lv2 Ace Prism first!
  const picked = input.selectWoundedCombatUnits(false, true);
  assert.equal(picked.length, 2);
  assert.equal(picked[0].id, acePrism.id, 'Lv2 Ace prioritized first over rookie cheetah');
  assert.equal(game.selection.has(healthy.id), false);
  assert.equal(game.selection.has(hurtHarv.id), false);
  assert.equal(cam.x, acePrism.x);
  assert.equal(cam.y, acePrism.y);
  assert.equal(pings[0].c, '#5effb8');

  // Shift+Alt+J immediately dispatches retreat-repair orders to all wounded combat units!
  const retreated = input.selectWoundedCombatUnits(true, true);
  assert.equal(retreated.length, 2);
  assert.ok(acePrism.order && acePrism.order.type !== 'idle', 'Ace Prism received retreat-repair order');
  assert.ok(rookie.order && rookie.order.type !== 'idle', 'Wounded Cheetah received retreat-repair order');

  // Keybind catalog synced & EN zero-CJK
  const kb = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+J');
  assert.ok(kb && /Shift/.test(kb.en) && /Shift/.test(kb.zh));
  assert.equal(/[\u4e00-\u9fff]/.test(kb.en), false);
});
