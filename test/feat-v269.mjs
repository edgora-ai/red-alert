import test from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { findNearestDeployFootprint } from '../src/sim/world.js';

test('V269: MCV deploy auto-snaps 1-2 tiles around obstructed edge & repaired Harvesters auto-resume harvesting', () => {
  const { world: w } = createMatch({ seed: 26901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // 1) Smart MCV deploy auto-snap: place an MCV right next to a single rock tile blocking its center 3x3 pad
  const cx = yard.tx + 12, cy = yard.ty + 10;
  for (let dy = -3; dy <= 5; dy++) {
    for (let dx = -3; dx <= 5; dx++) {
      const i = w.idx(cx + dx, cy + dy);
      w.tiles[i] = T.GRASS;
      w.bgrid[i] = -1;
    }
  }
  // Block only the bottom-right corner of the exact centered 3x3 pad
  w.tiles[w.idx(cx + 1, cy + 1)] = T.ROCK;
  const snap = findNearestDeployFootprint(w, cx - 1, cy - 1, 3, 3, 2);
  assert.ok(snap, 'auto-snap finds adjacent legal 3x3 Construction Yard footprint');
  assert.ok(snap.tx !== cx - 1 || snap.ty !== cy - 1, 'shifted cleanly off obstructed rock corner');

  const mcv = w.addUnit('player', 'mcv', cx + 0.5, cy + 0.5);
  const yardsBefore = w.buildingsOf('player').filter(b => b.type === 'yard').length;
  w.issueCommand('player', { type: 'deploy', ids: [mcv.id] });
  const yardsAfter = w.buildingsOf('player').filter(b => b.type === 'yard').length;
  assert.equal(yardsAfter, yardsBefore + 1, 'MCV deploys smoothly via auto-snap instead of failing on 1 corner rock');

  // 2) Auto-resume harvesting when Repair Bay heals retreated Harvester back to >= 98% HP
  const bay = w.addBuilding('player', 'repair', yard.tx + 5, yard.ty + 4);
  const harv = w.addUnit('player', 'harvester', bay.x + 1.0, bay.y + 0.5);
  harv.hp = harv.maxHp - 2;
  harv.order = { type: 'move', x: bay.x, y: bay.y, reverse: true };
  harv.harvest = { state: 'idle', scanCd: 20 };
  w.credits.player = 5000;
  w.updateRepairPads();
  assert.ok(harv.hp >= harv.maxHp * 0.98, 'Repair Bay topped up harvester HP');
  assert.equal(harv.order?.type, 'harvest', 'repaired harvester automatically resumes harvesting instead of idling at Repair Bay');
  assert.equal(harv.harvest?.scanCd, 0);
});
