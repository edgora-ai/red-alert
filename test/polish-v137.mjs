import assert from 'node:assert/strict';
import { extractReplayHighlights, findAdjacentReplayHighlight } from '../src/sim/replay.js';
import { createMatch } from '../src/sim/match.js';
import { saveSnapshotToSlot, listSnapshotSlots } from '../src/sim/snapshot.js';
import { locMapName } from '../src/i18n/i18n.js';

// 1. Replay timeline highlights correctly match actual world command names (superstrike, nova, capture, hijack, forceFire)
{
  const replay = {
    v: 1,
    endTick: 3000,
    commands: [
      [200, 'player', { type: 'capture', ids: [1], targetId: 9 }],
      [600, 'player', { type: 'hijack', ids: [2], targetId: 12 }],
      [1100, 'player', { type: 'forceFire', ids: [3], x: 42, y: 55 }],
      [1700, 'player', { type: 'superstrike', x: 75, y: 20 }],
      [2300, 'player', { type: 'nova', x: 50, y: 50 }],
    ],
  };
  const markers = extractReplayHighlights(replay);
  assert.equal(markers.length, 5, 'all 5 highlight commands extracted');
  assert.deepEqual(
    markers.map(m => m.icon),
    ['🏴', '🔧', '💣', '☢', '✦'],
    'correct icons for capture, hijack, forceFire, superstrike, nova',
  );
  assert.equal(markers[3].kind, 'super', 'superstrike uses high-priority super marker');
  assert.equal(markers[3].x, 75);
  assert.equal(markers[3].y, 20);
  assert.equal(markers[4].labelEn, 'Star Nova', 'nova maps to Star Nova');

  // Adjacent highlight navigation ([ / ])
  assert.equal(findAdjacentReplayHighlight(markers, 0, 1)?.tick, 200, 'next from 0 -> 200');
  assert.equal(findAdjacentReplayHighlight(markers, 200, 1)?.tick, 600, 'next from 200 -> 600');
  assert.equal(findAdjacentReplayHighlight(markers, 2400, 1)?.tick, 200, 'next past end wraps to first');
  assert.equal(findAdjacentReplayHighlight(markers, 1700, -1)?.tick, 1100, 'prev from 1700 -> 1100');
  assert.equal(findAdjacentReplayHighlight(markers, 100, -1)?.tick, 2300, 'prev before first wraps to last');
}

// 2. listSnapshotSlots returns actual mapType (previously broken snap.map -> null) & locMapName localizes cleanly
{
  const mem = new Map();
  const storage = {
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: k => mem.delete(k),
  };
  const match = createMatch({ seed: 13701, map: 'arctic' });
  saveSnapshotToSlot('slot1', match, { x: 10, y: 10, dist: 20, yaw: 0.45 }, storage);
  const slots = listSnapshotSlots(storage);
  const s1 = slots.find(s => s.slotId === 'slot1');
  assert.equal(s1?.exists, true);
  assert.equal(s1?.map, 'arctic', 'listSnapshotSlots exposes snap.mapType cleanly');
  assert.equal(locMapName('arctic', '', true), 'Arctic Citadel');
  assert.equal(locMapName('arctic', '', false), '雪原要塞');
}

console.log('V137 replay highlights, adjacent nav & snapshot slot map readout PASS');
