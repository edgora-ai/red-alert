import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, T } from '../src/config.js';
import { Input } from '../src/input/input.js';
import { setLang, locText } from '../src/i18n/i18n.js';

function makeInput(world) {
  const game = { selection: new Set(), markers: [], userCam: false, userPlay: false };
  const cam = { x: 20, y: 76, dist: 22, yaw: 0.45 };
  const sound = { unlock() {}, play() {}, setSetting() {} };
  const input = Object.create(Input.prototype);
  Object.assign(input, {
    game, world, cam, sound, renderer: null,
    groups: {}, camBookmarks: {}, keys: new Set(),
    attackMove: false, patrolMode: false, reverseMode: false,
    updateCursorState() {},
    pickAt() { return null; },
  });
  return input;
}

test('V73: Pro Control Groups bind production buildings, support Ctrl+Shift+N steal, and right-clicking ore passes expansion coords to cmdHarvest', () => {
  const { world } = createMatch({ seed: 7301, map: 'standard', mode: GAME_MODES.classic });
  const input = makeInput(world);

  // 1) Bind production building (yard / factory) into Control Group #5 via Ctrl+5
  const yard = world.buildingsOf('player')[0];
  assert.ok(yard, 'player starts with yard');
  input.game.selection = new Set([yard.id]);
  input.onKey({ key: '5', code: 'Digit5', ctrlKey: true, preventDefault() {} }, true);
  assert.deepEqual(input.groups['5'], [yard.id], 'Ctrl+5 binds production building into group 5');

  // Clear selection and recall group 5
  input.game.selection.clear();
  assert.equal(input.selectControlGroup('5', false), true);
  assert.ok(input.game.selection.has(yard.id), 'pressing 5 re-selects building group');

  // 2) Control Group Steal (Ctrl+Shift+2) detaches units from group 1 cleanly
  const u1 = world.addUnit('player', 'cheetah', yard.x + 3, yard.y - 3);
  const u2 = world.addUnit('player', 'cheetah', yard.x + 5, yard.y - 3);
  const u3 = world.addUnit('player', 'prism', yard.x + 7, yard.y - 3);
  input.game.selection = new Set([u1.id, u2.id, u3.id]);
  input.onKey({ key: '1', code: 'Digit1', ctrlKey: true, preventDefault() {} }, true);
  assert.deepEqual(input.groups['1'], [u1.id, u2.id, u3.id]);

  // Steal u3 into group 2
  input.game.selection = new Set([u3.id]);
  input.onKey({ key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true, preventDefault() {} }, true);
  assert.deepEqual(input.groups['2'], [u3.id], 'Ctrl+Shift+2 assigns u3 to group 2');
  assert.deepEqual(input.groups['1'], [u1.id, u2.id], 'Ctrl+Shift+2 detaches u3 from group 1');

  // Verify EN localization of steal toast
  setLang('en');
  try {
    const stealMsg = world.messages.find(m => m.text.includes('夺取编入'));
    assert.ok(stealMsg, 'steal emits toast message');
    assert.ok(!/[\u4e00-\u9fff]/.test(locText(stealMsg.text)), 'steal toast translates cleanly to EN');
  } finally {
    setLang('zh');
  }

  // 3) Right-clicking a distant ore patch with a Harvester passes (wx, wy) to cmdHarvest -> sets prefX/prefY!
  const harv = world.unitsOf('player').find(u => u.type === 'harvester');
  assert.ok(harv, 'player has harvester');
  let oreX = -1, oreY = -1;
  for (let ty = 10; ty < world.h - 10 && oreX < 0; ty++) {
    for (let tx = 10; tx < world.w - 10; tx++) {
      if (world.tileAt(tx, ty) === T.ORE && Math.hypot(tx - yard.x, ty - yard.y) > 12) {
        oreX = tx + 0.5; oreY = ty + 0.5; break;
      }
    }
  }
  assert.ok(oreX > 0, 'map has distant expansion ore patch');
  input.game.selection = new Set([harv.id]);
  input.rightCommand(oreX, oreY, false);
  assert.equal(Math.floor(harv.harvest.prefX), Math.floor(oreX), 'right-click ore stores expansion prefX');
  assert.equal(Math.floor(harv.harvest.prefY), Math.floor(oreY), 'right-click ore stores expansion prefY');
});
