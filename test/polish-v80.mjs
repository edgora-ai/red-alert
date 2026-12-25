import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { visibleToPlayer, computeSideVisionGrid } from '../src/sim/visibility.js';
import { Input } from '../src/render/input.js';
import { UI } from '../src/render/ui.js';
import { setLang } from '../src/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

test('V80: Esports replay/spectator observerVision filters Fog-of-War cleanly per team without mutating sim fog, and V/N hotkeys & caster bar work cleanly in EN', () => {
  const { world } = createMatch({ seed: 8001, map: 'standard', mode: GAME_MODES.classic });
  world.replaying = true;
  const fogSnap = Uint8Array.from(world.fog);
  const playerUnit = world.unitsOf('player')[0];
  const enemyUnit = world.unitsOf('enemy')[0];
  assert.ok(playerUnit && enemyUnit);

  // 1) Default god vision (observerVision = null) sees both sides
  world.observerVision = null;
  assert.equal(visibleToPlayer(world, playerUnit), true);
  assert.equal(visibleToPlayer(world, enemyUnit), true);

  // 2) Switching to 'player' perspective hides distant enemy unit while keeping sim world.fog untouched!
  world.observerVision = 'player';
  assert.equal(visibleToPlayer(world, playerUnit), true, 'player perspective sees own units');
  assert.equal(visibleToPlayer(world, enemyUnit), false, 'player perspective hides distant enemy units in fog');
  assert.deepEqual(world.fog, fogSnap, 'observerVision never mutates deterministic sim world.fog');

  // 3) Switching to 'enemy' perspective flips visibility cleanly
  world.observerVision = 'enemy';
  assert.equal(visibleToPlayer(world, enemyUnit), true, 'enemy perspective sees enemy units');
  assert.equal(visibleToPlayer(world, playerUnit), false, 'enemy perspective hides distant player units');

  const grid = computeSideVisionGrid(world, 'enemy');
  assert.equal(grid[world.idx(Math.floor(enemyUnit.x), Math.floor(enemyUnit.y))], 2);
  assert.equal(grid[world.idx(Math.floor(playerUnit.x), Math.floor(playerUnit.y))], 0);

  // 4) Hotkeys V (cycle vision) and N (jump to active combat hotspot) work in replay mode
  const input = Object.create(Input.prototype);
  Object.assign(input, {
    game: { selection: new Set(), userCam: false, userPlay: false },
    world, cam: { x: 10, y: 10, dist: 24, yaw: 0.45 },
    sound: { unlock() {}, play() {} },
    groups: {}, camBookmarks: {}, keys: new Set(),
    updateCursorState() {},
  });
  world.observerVision = null;
  input.onKey({ key: 'v', code: 'KeyV', preventDefault() {} }, true);
  assert.equal(world.observerVision, 'player', 'V cycles observerVision null -> player');
  input.onKey({ key: 'v', code: 'KeyV', preventDefault() {} }, true);
  assert.equal(world.observerVision, 'enemy', 'V cycles observerVision player -> enemy');
  input.onKey({ key: 'v', code: 'KeyV', preventDefault() {} }, true);
  assert.equal(world.observerVision, null, 'V cycles observerVision enemy -> null (ALL)');

  world.strikes.push({ x: 64, y: 32, t: 40, max: 90, side: 'player', kind: 'ion' });
  input.onKey({ key: 'n', code: 'KeyN', preventDefault() {} }, true);
  assert.equal(input.cam.x, 64);
  assert.equal(input.cam.y, 32, 'N jumps spectator camera to highest-priority active hotspot');

  // 5) Caster bar renders Vision Switcher button + tech count in EN with zero CJK leaks
  setLang('en');
  try {
    const casterBar = { hidden: true, innerHTML: '' };
    world.observerVision = 'player';
    const mockUi = { world, el: { casterBar }, _casterSig: '', updateCasterBar: UI.prototype.updateCasterBar };
    mockUi.updateCasterBar();
    assert.equal(casterBar.hidden, false);
    assert.ok(casterBar.innerHTML.includes('cb-vis-btn'), 'casterBar renders vision toggle button');
    assert.ok(casterBar.innerHTML.includes('T1 FOG'), 'casterBar shows active T1 FOG state');
    assert.ok(!CJK.test(casterBar.innerHTML), `EN casterBar has zero CJK leaks: ${(casterBar.innerHTML.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);
  } finally {
    setLang('zh');
  }
});
