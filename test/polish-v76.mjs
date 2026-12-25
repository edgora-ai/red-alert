import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { StrategicIconOverlay, classifyStrategicRole, STRATEGIC_ZOOM_START } from '../src/render/strategicIcons.js';
import { Input } from '../src/render/input.js';

test('V76: StrategicIconOverlay classifies all roles, enforces Fog of War, stays hidden at tactical zoom, and toggles cleanly with O hotkey', () => {
  const { world } = createMatch({ seed: 7601, map: 'standard', mode: GAME_MODES.classic });

  // 1) Role classification accuracy
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'titan' }), 'hero');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'kirov' }), 'air');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'hunter' }), 'aa');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'prism' }), 'arty');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'cheetah' }), 'heavy');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'harvester' }), 'econ');
  assert.equal(classifyStrategicRole({ kind: 'unit', type: 'rifle' }), 'inf');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'yard' }), 'hq');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'sam' }), 'aa');
  assert.equal(classifyStrategicRole({ kind: 'building', type: 'laser' }), 'turret');

  // 2) Hidden at normal tactical zoom (< 40), visible at strategic zoom (56) and hides fogged enemy units
  const scene = new THREE.Scene();
  const overlay = new StrategicIconOverlay(scene);
  const yard = world.buildingsOf('player')[0];
  const enemyFar = world.addUnit('enemy', 'apoc', 84, 12);
  // Make sure enemyFar tile is fogged (unexplored = 0)
  world.fog[world.idx(Math.floor(enemyFar.x), Math.floor(enemyFar.y))] = 0;

  assert.equal(overlay.sync(world, { selection: new Set() }, STRATEGIC_ZOOM_START - 4), 0, 'zero icons rendered at normal tactical zoom');
  assert.equal(overlay.group.visible, false);

  const shown = overlay.sync(world, { selection: new Set([yard.id]) }, 56, () => 0.4);
  assert.ok(shown >= 2, `strategic zoom shows visible player entities (${shown})`);
  assert.equal(overlay.group.visible, true);

  // Confirm none of the positioned icons leaked the fogged enemy's coordinates
  for (let i = 0; i < shown; i++) {
    const sp = overlay.pool[i];
    assert.ok(Math.hypot(sp.position.x - enemyFar.x, sp.position.z - enemyFar.y) > 2, 'strategic icon never leaks fogged enemy unit');
  }

  overlay.reset();
  assert.equal(overlay.group.visible, false, 'reset hides strategic icon group cleanly');

  // 3) O hotkey toggles tactical <-> strategic zoom cleanly
  const input = Object.create(Input.prototype);
  Object.assign(input, {
    game: { selection: new Set(), userCam: false, userPlay: false },
    world, cam: { x: 20, y: 76, dist: 22, yaw: 0.45 },
    sound: { unlock() {}, play() {} },
    groups: {}, camBookmarks: {}, keys: new Set(),
    updateCursorState() {},
  });
  input.onKey({ key: 'o', code: 'KeyO', preventDefault() {} }, true);
  assert.equal(input.cam.dist, 56, 'pressing O snaps camera up to strategic overview (dist=56)');
  input.onKey({ key: 'o', code: 'KeyO', preventDefault() {} }, true);
  assert.equal(input.cam.dist, 22, 'pressing O again restores saved tactical zoom (dist=22)');
});
