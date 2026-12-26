import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { collectDistinctAlerts } from '../src/render/input.js';
import { buildOrderCompareHtml } from '../src/render/scoreboard.js';
import { setLang } from '../src/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V121: collectDistinctAlerts merges overlapping alerts within 10 tiles and prioritizes newest distinct hotspots', () => {
  const alerts = [
    { side: 'player', x: 10, y: 10 },
    { side: 'player', x: 12, y: 11 }, // duplicate near (10,10)
    { side: 'player', x: 40, y: 40 },
    { side: 'enemy', x: 80, y: 80 },  // filtered out
    { side: 'player', x: 42, y: 39 }, // duplicate near (40,40)
    { side: 'player', x: 70, y: 20 },
  ];
  const spots = collectDistinctAlerts(alerts, a => a.side === 'player', 10, 5);
  assert.equal(spots.length, 3, 'collapses 5 player alerts across 3 fronts into 3 distinct hotspots');
  assert.deepEqual({ x: spots[0].x, y: spots[0].y }, { x: 70, y: 20 }, 'newest hotspot first');
  assert.deepEqual({ x: spots[1].x, y: spots[1].y }, { x: 42, y: 39 }, 'second newest hotspot');
  assert.deepEqual({ x: spots[2].x, y: spots[2].y }, { x: 12, y: 11 }, 'oldest distinct hotspot');
});

test('V121: World records deterministic buildLog milestones, survives snapshot, and renders bilingual buildOrderCompareHtml', () => {
  const m = createMatch({ seed: 12101, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  w.tickCount = 25 * TICK_RATE;
  w.addBuilding('player', 'barracks', yard.tx + 5, yard.ty);
  w.tickCount = 60 * TICK_RATE;
  w.addBuilding('player', 'factory', yard.tx + 5, yard.ty + 3);
  w.addBuilding('enemy', 'barracks', Math.max(2, eYard.tx - 5), eYard.ty);
  w.tickCount = 135 * TICK_RATE;
  w.addUnit('player', 'titan', yard.x + 6, yard.y);
  // Duplicate barracks should not spam buildLog
  w.addBuilding('player', 'barracks', yard.tx + 8, yard.ty);

  const playerEntries = w.buildLog.filter(x => x.side === 'player');
  assert.deepEqual(playerEntries.map(x => x.item), ['barracks', 'factory', 'titan']);
  assert.equal(playerEntries[0].tick, 25 * TICK_RATE);

  // Snapshot roundtrip preserves buildLog
  const restored = deserializeMatch(serializeMatch(m, { modeKey: 'classic' })).match.world;
  assert.equal(restored.buildLog.length, w.buildLog.length);

  // Bilingual HTML check (EN zero CJK)
  setLang('en');
  try {
    const enHtml = buildOrderCompareHtml(w, 'player', 'enemy', true);
    assert.ok(enHtml.includes('TECH & BUILD-ORDER TIMING'));
    assert.ok(enHtml.includes('00:25') && enHtml.includes('Barracks') && enHtml.includes('Aegis Titan'));
    assert.ok(!HAS_CJK.test(enHtml), `EN build order HTML zero CJK: ${enHtml}`);
  } finally {
    setLang('zh');
  }
  const zhHtml = buildOrderCompareHtml(w, 'player', 'enemy', false);
  assert.ok(zhHtml.includes('科技攀升与建造时序复盘') && zhHtml.includes('00:25'));
});
