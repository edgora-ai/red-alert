import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Input } from '../src/render/input.js';

function makeMockInput(w) {
  const game = { selection: new Set(), selectBox: null, userPlay: false };
  const fakeInput = Object.create(Input.prototype);
  fakeInput.world = w;
  fakeInput.game = game;
  fakeInput.sound = { play() {}, unlock() {} };
  fakeInput.selboxEl = { style: {} };
  fakeInput.renderer = { vw: 1280, vh: 720, livingActors: null };
  fakeInput.canvasPos = e => ({ cx: e.clientX, cy: e.clientY, px: e.clientX, py: e.clientY });
  fakeInput.s2t = (x, y) => ({ x, y });
  fakeInput.onScreen = () => true;
  return fakeInput;
}

test('V116: box-select falls back to friendly defense turrets when no units are in box, while keeping combat-first priority when units exist', () => {
  const w = createSkirmish(11601, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const p1 = w.addBuilding('player', 'prism_tower', yard.tx + 12, yard.ty);
  const p2 = w.addBuilding('player', 'prism_tower', yard.tx + 14, yard.ty);

  const inp = makeMockInput(w);
  // Box over the 2 Prism Towers (no units inside) -> selects both turrets!
  inp.dragStart = { x: 0, y: 0, shift: false };
  inp.game.selectBox = { x0: p1.x - 1, y0: p1.y - 1, x1: p2.x + 1, y1: p2.y + 1 };
  inp.onUp({ button: 0, clientX: p2.x + 1, clientY: p2.y + 1 });
  assert.equal(inp.game.selection.size, 2, 'selects both Prism Towers when box contains turrets only');
  assert.ok(inp.game.selection.has(p1.id) && inp.game.selection.has(p2.id));

  // Add a combat unit + harvester inside the same box -> combat-first selects ONLY the tank (not harvester or turrets)
  const tank = w.addUnit('player', 'cheetah', p1.x + 0.5, p1.y);
  const harv = w.addUnit('player', 'harvester', p2.x - 0.5, p2.y);
  inp.dragStart = { x: 0, y: 0, shift: false };
  inp.game.selectBox = { x0: p1.x - 1, y0: p1.y - 1, x1: p2.x + 1, y1: p2.y + 1 };
  inp.onUp({ button: 0, clientX: p2.x + 1, clientY: p2.y + 1 });
  assert.deepEqual([...inp.game.selection], [tank.id], 'combat-first box select excludes harvester and turrets when combat unit is inside');
  assert.ok(!inp.game.selection.has(harv.id));
});

test('V116: Ctrl+Click and double-click on a friendly building selects all on-screen buildings of the same type', () => {
  const w = createSkirmish(11602, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const p1 = w.addBuilding('player', 'prism_tower', yard.tx + 8, yard.ty);
  const p2 = w.addBuilding('player', 'prism_tower', yard.tx + 11, yard.ty);
  const sam = w.addBuilding('player', 'sam', yard.tx + 14, yard.ty);

  const inp = makeMockInput(w);
  inp.pickAt = () => p1;

  // Ctrl+Click selects all on-screen Prism Towers (excludes SAM)
  inp.dragStart = { x: p1.x, y: p1.y, shift: false };
  inp.onUp({ button: 0, clientX: p1.x, clientY: p1.y, ctrlKey: true });
  assert.equal(inp.game.selection.size, 2);
  assert.ok(inp.game.selection.has(p1.id) && inp.game.selection.has(p2.id));
  assert.ok(!inp.game.selection.has(sam.id));

  // Double-click also selects all on-screen Prism Towers
  inp.game.selection.clear();
  inp.dragStart = { x: p1.x, y: p1.y, shift: false };
  inp.onUp({ button: 0, clientX: p1.x, clientY: p1.y });
  assert.deepEqual([...inp.game.selection], [p1.id]);
  inp.dragStart = { x: p1.x, y: p1.y, shift: false };
  inp.onUp({ button: 0, clientX: p1.x, clientY: p1.y });
  assert.equal(inp.game.selection.size, 2, 'double-click expands to all on-screen Prism Towers');
});
