import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { collectStrategicHotspots, StrategicIconOverlay } from '../src/render/strategicIcons.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';

test('V217: [Alt+W] peels wounded units to retreat-repair while keeping healthy squad selected, and Strategic Zoom clusters fog-safe battle hotspots', () => {
  const { world: w } = createMatch({ seed: 21701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const healthy = w.addUnit('player', 'cheetah', yard.x + 12, yard.y);
  const hurt = w.addUnit('player', 'cheetah', yard.x + 13, yard.y);
  hurt.hp = Math.round(hurt.maxHp * 0.35);

  const game = { selection: new Set([healthy.id, hurt.id]), keys: new Set(), camBookmarks: [] };
  const input = Object.create(Input.prototype);
  input.world = w;
  input.game = game;
  input.sound = { play() {} };
  input.updateCursorState = () => {};

  // 1) Alt+W peels ONLY hurt unit to retreatRepair and keeps healthy unit selected
  const peeled = input.peelWoundedRetreat(0.55);
  assert.equal(peeled, 1, 'only 1 wounded unit peeled');
  assert.equal(game.selection.has(healthy.id), true, 'healthy frontline unit remains selected');
  assert.equal(game.selection.has(hurt.id), false, 'wounded unit removed from frontline selection');
  assert.equal(hurt.order?.reverse, true, 'wounded unit ordered to reverse-retreat for repair');

  // 2) PRO_CHORD_SHORTCUTS documents Alt+W / Alt+Q in EN (zero CJK) & ZH
  const chord = PRO_CHORD_SHORTCUTS.find(c => c.keys.includes('Alt+W'));
  assert.ok(chord && chord.keys.includes('Alt+Q'));
  assert.equal(/[\u4e00-\u9fff]/.test(chord.en), false);

  // 3) Strategic Zoom hotspot collector clusters nearby clashes and obeys Fog-of-War
  w.fog.fill(0);
  w.updateFog();
  const enemyHidden = w.addUnit('enemy', 'tyrant', 82, 82);
  enemyHidden.flash = 4; // fighting deep in unexplored black fog -> MUST NOT leak
  const visibleAlly = w.addUnit('player', 'prism', yard.x + 6, yard.y);
  visibleAlly.recoil = 3;
  w.strikes.push({ x: 48, y: 48, t: 60, max: 90, side: 'enemy', kind: 'nuke' });
  const hs = collectStrategicHotspots(w);
  assert.equal(hs.some(h => h.kind === 'super' && h.x === 48), true, 'superweapon strike hotspot appears');
  assert.equal(hs.some(h => Math.hypot(h.x - 82, h.y - 82) < 5), false, 'enemy clash in black fog MUST NOT leak');
  assert.equal(hs.some(h => h.kind === 'clash' && Math.hypot(h.x - visibleAlly.x, h.y - visibleAlly.y) < 3), true, 'visible allied clash hotspot appears');

  // 4) StrategicIconOverlay renders pooled hotspots at Strategic Zoom and resets cleanly
  const overlay = new StrategicIconOverlay(null);
  overlay.sync(w, game, 52, () => 0, 1.5);
  assert.equal(overlay.hotspotCount, hs.length);
  overlay.reset();
  assert.equal(overlay.hotspotCount, 0);
  assert.equal(overlay.hotspotPool.every(s => !s.g.visible), true);
});
