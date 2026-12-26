import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { ENV_RULES, tickEnvironment } from '../src/sim/environment.js';
import { collectTheaterEventPill, layoutTopCenterHud } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V97: collectTheaterEventPill reports live Blizzard & Canyon Ion Storm countdown pills with zero EN CJK', () => {
  const m = createMatch({ seed: 9701, map: 'arctic', mode: GAME_MODES.classic });
  const w = m.world;
  assert.equal(collectTheaterEventPill(w, true), null, 'hidden when no dynamic storm is active');

  w.blizzardTicks = 11 * TICK_RATE;
  const blizEn = collectTheaterEventPill(w, true);
  assert.equal(blizEn.kind, 'blizzard');
  assert.equal(blizEn.clock, '11s');
  assert.ok(!CJK.test(blizEn.title + blizEn.effect), 'EN Blizzard pill has zero CJK leaks');
  const blizZh = collectTheaterEventPill(w, false);
  assert.ok(blizZh.title.includes('极地暴风雪'));

  w.blizzardTicks = 0;
  w.ionStormTicks = 9 * TICK_RATE;
  const ionEn = collectTheaterEventPill(w, true);
  assert.equal(ionEn.kind, 'ion');
  assert.equal(ionEn.clock, '9s');
  assert.ok(ionEn.effect.includes('+15%') && !CJK.test(ionEn.title + ionEn.effect), 'EN Ion Storm pill has zero CJK leaks');
  const ionZh = collectTheaterEventPill(w, false);
  assert.ok(ionZh.title.includes('峡谷离子风暴'));

  // Winner hides pill cleanly
  w.winner = 'player';
  assert.equal(collectTheaterEventPill(w, true), null, 'pill hides once match ends');
});

test('V97: Basin Rich Ore Surge emits tactical minimap alert & index.html contains unique #eventPill', () => {
  const m = createMatch({ seed: 9702, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.alerts.length = 0;
  w.tickCount = ENV_RULES.oreSurgeCycle;
  tickEnvironment(w, null);
  assert.ok(w.alerts.some(a => a.kind === 'crate'), 'Rich Ore Surge emits minimap radar alert ping');

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('eventPill'), 'index.html contains #eventPill');

  // Regression guard: #eventPill and #dramaBanner NEVER overlap in top-center HUD stack
  const mk = h => ({ hidden: false, offsetHeight: h, style: {} });
  const fakeDoc = {
    map: { eventPill: mk(28), dramaBanner: mk(54) },
    getElementById(id) { return this.map[id] || null; },
  };
  const tops = layoutTopCenterHud(fakeDoc);
  assert.ok(tops.dramaBanner >= tops.eventPill + 28 + 6, `#dramaBanner (${tops.dramaBanner}) must clear #eventPill (${tops.eventPill})`);
});
