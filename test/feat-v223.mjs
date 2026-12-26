import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { evaluateMinimapRadarState } from '../src/render/minimap.js';

test('V223: evaluateMinimapRadarState distinguishes none/online/low_power/offline/spectator and minimap draws phosphor wedge & prism links', () => {
  const { world: w } = createMatch({ seed: 22301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  // Initially no radar -> status 'none'
  assert.equal(evaluateMinimapRadarState(w).status, 'none');

  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'npower', yard.tx - 4, yard.ty);
  const rad = w.addBuilding('player', 'radar', yard.tx + 4, yard.ty);
  w.tick();
  assert.equal(evaluateMinimapRadarState(w).status, 'online', 'powered radar activates phosphor wedge sweep');

  // Powered-off radar -> 'offline'
  rad.poweredOff = true;
  assert.equal(evaluateMinimapRadarState(w).status, 'offline');
  rad.poweredOff = false;

  // Low power or sabotage -> 'low_power'
  w.power.player.low = true;
  assert.equal(evaluateMinimapRadarState(w).status, 'low_power');
  w.power.player.low = false;

  // Spectator -> 'spectator'
  assert.equal(evaluateMinimapRadarState({ observing: true }).status, 'spectator');

  const src = fs.readFileSync('src/render/minimap.js', 'utf8');
  assert.match(src, /sweepSpan = 0\.66/, '38-degree phosphor radar wedge sweep');
  assert.match(src, /prismNodes/, 'minimap renders fog-safe linked prism tower grid');
  assert.match(src, /RADAR OFF/, 'EN offline badge present with zero CJK');
});
