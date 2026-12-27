import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, ECON } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeHarvesterOreFillState } from '../src/render/renderer.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V237: Harvester 3D ore bed fill scales proportionally from empty to full with rich >=85% shimmer', () => {
  const cap = ECON.loadAmount;
  const empty = computeHarvesterOreFillState(0, cap);
  const half = computeHarvesterOreFillState(cap * 0.5, cap);
  const full = computeHarvesterOreFillState(cap, cap);

  assert.equal(empty.scale, 0.001);
  assert.equal(empty.rich, false);
  assert.ok(half.scale > 0.65 && half.scale < 0.85, '50% load produces proportional mid-fill scale');
  assert.ok(half.scaleY > 0.6 && half.scaleY < 0.8, '50% load produces proportional mid-fill height');
  assert.equal(half.rich, false);
  assert.equal(full.scale, 1, '100% load fills hopper width completely');
  assert.ok(full.scaleY > 1.1, '100% load mounds ore visibly above hopper rim');
  assert.equal(full.rich, true, '>=85% load activates golden full-cargo shimmer');
  assert.ok(full.emissive > half.emissive, 'full load glows brighter than partial load');
});

test('V237: Alt+M selects loaded Hovercraft transports & Shift+Alt+M selects both loaded transports and garrisoned bunkers', () => {
  const { world: w } = createMatch({ seed: 23701, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const emptyHover = w.addUnit('player', 'hovercraft', yard.x + 3, yard.y + 3);
  const loadedHover = w.addUnit('player', 'hovercraft', yard.x + 6, yard.y + 3);
  loadedHover.cargo = [{ type: 'rifle', hp: 80, maxHp: 80, side: 'player' }];
  const emptyBunker = w.addBuilding('player', 'bunker_civ', yard.tx + 5, yard.ty - 3);
  const fullBunker = w.addBuilding('player', 'bunker_civ', yard.tx + 8, yard.ty - 3);
  fullBunker.garrison = [{ type: 'rifle', hp: 80, maxHp: 80, side: 'player' }];

  const pings = [];
  const cam = { x: 0, y: 0 };
  const game = { selection: new Set(), userPlay: false, userCam: false, minimap: { pingFocus: (x, y, col) => pings.push({ x, y, col }) } };
  const inp = Object.create(Input.prototype);
  inp.world = w; inp.game = game; inp.cam = cam; inp.sound = { play: () => {} }; inp.clearTabPool = () => {};

  // Alt+M prefers loaded hovercraft (ignores empty hovercraft & empty bunker)
  const res1 = inp.selectLoadedTransportsAndBunkers(false, true);
  assert.equal(res1.length, 1);
  assert.equal(res1[0].id, loadedHover.id);
  assert.ok(!game.selection.has(emptyHover.id));
  assert.equal(cam.x, loadedHover.x);
  assert.equal(pings[pings.length - 1].col, '#57e8ff');

  // Shift+Alt+M selects BOTH loaded hovercraft AND garrisoned bunker
  const resAll = inp.selectLoadedTransportsAndBunkers(true, false);
  assert.equal(resAll.length, 2);
  assert.ok(game.selection.has(loadedHover.id) && game.selection.has(fullBunker.id));
  assert.ok(!game.selection.has(emptyBunker.id));

  // If no loaded hovercraft exists, Alt+M falls back to garrisoned bunker
  loadedHover.cargo = [];
  const resFallback = inp.selectLoadedTransportsAndBunkers(false, false);
  assert.equal(resFallback.length, 1);
  assert.equal(resFallback[0].id, fullBunker.id);

  // Keybinds sheet documents Alt+M with zero EN CJK leaks
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+M');
  assert.ok(entry, 'Alt+M documented in PRO_CHORD_SHORTCUTS');
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false, 'Alt+M EN label has zero CJK leaks');
});
