import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectMinimapBridgeStates } from '../src/render/minimap.js';

test('V235: collectMinimapBridgeStates classifies intact / damaged / broken bridges and obeys Fog-of-War', () => {
  const { world: w } = createMatch({ seed: 23501, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  assert.ok(w.bridges.length >= 2, 'river map has at least two strategic bridges');

  // Under unexplored shroud at tick 0, fogged bridges stay hidden
  for (const br of w.bridges) {
    const midY = Math.floor(((br.yStart ?? 44) + (br.yEnd ?? 51)) / 2);
    w.fog[w.idx(Math.floor(br.x), midY)] = 0;
  }
  assert.equal(collectMinimapBridgeStates(w).length, 0, 'unexplored bridges hidden by fog');

  // Reveal all bridges via full-vision toggle or exploration
  for (const br of w.bridges) {
    const midY = Math.floor(((br.yStart ?? 44) + (br.yEnd ?? 51)) / 2);
    w.fog[w.idx(Math.floor(br.x), midY)] = 1;
  }
  const intactStates = collectMinimapBridgeStates(w);
  assert.equal(intactStates.length, w.bridges.length);
  assert.ok(intactStates.every(s => s.status === 'intact'), 'healthy explored bridges classify as intact');

  // Damage bridge 0 below 55% HP and break bridge 1
  w.bridges[0].hp = Math.floor(w.bridges[0].maxHp * 0.42);
  w.bridges[1].hp = 0;
  w.bridges[1].broken = true;
  const mixed = collectMinimapBridgeStates(w);
  assert.equal(mixed.find(s => s.id === w.bridges[0].id)?.status, 'damaged', '<55% HP bridge classifies as damaged');
  assert.equal(mixed.find(s => s.id === w.bridges[1].id)?.status, 'broken', 'destroyed bridge classifies as broken');
  assert.equal(mixed.find(s => s.id === w.bridges[1].id)?.hpPct, 0);
});
