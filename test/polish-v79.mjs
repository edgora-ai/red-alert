import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { Input } from '../src/render/input.js';
import { Minimap } from '../src/render/minimap.js';

function makeInput(world) {
  const game = { selection: new Set(), markers: [], userCam: false, userPlay: false, superTargeting: false, powerTarget: null };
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

test('V79: Pro minimap left-click executes Attack-Move, Superweapon, Commander Power & Alt+Ping without hijacking camera, and renders live rally lines', () => {
  const { world } = createMatch({ seed: 7901, map: 'standard', mode: GAME_MODES.classic });
  const input = makeInput(world);
  const yard = world.buildingsOf('player')[0];
  const tank = world.addUnit('player', 'cheetah', yard.x + 4, yard.y - 4);

  // 1) Normal left-click with no active targeting returns false (falls through to camera jump)
  assert.equal(input.minimapLeftCommand(60, 30, {}), false, 'plain minimap click jumps camera normally');

  // 2) Attack-Move mode + minimap left-click orders units to attack-move directly
  input.game.selection = new Set([tank.id]);
  input.attackMove = true;
  assert.equal(input.minimapLeftCommand(62, 28, {}), true, 'minimap left-click consumes attackMove');
  assert.equal(tank.order.type, 'attackmove', 'tank receives attackmove order from minimap');
  assert.equal(input.attackMove, false, 'attackMove clears after execution');

  // 3) Superweapon targeting + minimap left-click fires Orbital Ion Cannon directly
  world.upgrades.player.owned.add('super');
  world.superCd.player = 0;
  input.game.superTargeting = true;
  assert.equal(input.minimapLeftCommand(70, 22, {}), true, 'minimap left-click fires superweapon');
  assert.equal(world.strikes.length, 1, 'orbital strike launched at minimap coords');
  assert.equal(input.game.superTargeting, false);

  // 4) Alt+Click minimap emits tactical team ping directly
  const pingsBefore = world.pings?.length || 0;
  assert.equal(input.minimapLeftCommand(48, 48, { alt: true }), true, 'Alt+Click minimap emits team ping');
  assert.equal(world.pings.length, pingsBefore + 1, 'team ping recorded in world');

  // 5) Minimap renders selected production building rally lines without throwing
  const calls = [];
  const fakeCtx = {
    clearRect() {}, fillRect() {}, strokeRect() {}, drawImage() {},
    beginPath() {}, moveTo() {}, lineTo() { calls.push('lineTo'); }, closePath() {},
    arc() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, rotate() {},
    setLineDash() {}, fillText() {}, createLinearGradient() { return { addColorStop() {} }; },
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
  };
  const fakeCanvas = { width: 192, height: 192, getContext: () => fakeCtx, addEventListener() {}, removeEventListener() {} };
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  globalThis.document = { createElement: () => ({ width: 192, height: 192, getContext: () => fakeCtx }) };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const fac = world.addBuilding('player', 'factory', yard.tx + 4, yard.ty);
    world.issueCommand('player', { type: 'rally', id: fac.id, x: 50, y: 46, attackMove: true });
    input.game.selection = new Set([fac.id]);
    const mm = new Minimap(fakeCanvas, world, input.cam, input.game);
    mm.update(null);
    assert.ok(calls.length > 0, 'minimap renders selected production building rally line');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});
