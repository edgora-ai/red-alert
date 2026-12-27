import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { setLang } from '../src/i18n/i18n.js';
import { buildDebriefInsights, buildDebriefInsightsHtml, resultTable } from '../src/ui/scoreboard.js';

test('V275: buildDebriefInsights surfaces commendations, coaching hotkeys, HTML strip, and zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 27501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const rivalSide = w.seats.find(s => s.side !== 'player').side;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // Scenario A: Dominant Victory with Elite Trade ROI, Eco Lead, surviving Lv2 Ace & Scrap-Forged hull
  w.winner = w.teamOf('player');
  w.stats.player.killsValue = 9600;
  w.stats.player.spent = 5200;
  w.stats.player.mined = 8400;
  w.stats[rivalSide].mined = 4100;
  const aceTank = w.addUnit('player', 'prism', yard.x + 5, yard.y + 5);
  aceTank.level = 2;
  aceTank.scrapLevel = 2;
  w.addBuilding('player', 'derrick', yard.x + 9, yard.y + 4, true);

  const winEn = buildDebriefInsights(w, 'player', rivalSide, true);
  assert.ok(winEn.length >= 2 && winEn.length <= 3, `Expected 2-3 win insights, got ${winEn.length}`);
  assert.ok(winEn.some(i => i.id === 'trade_master' && i.tone === 'gold'), 'Expected trade_master gold insight');
  assert.ok(winEn.some(i => i.id === 'eco_lead' && i.tone === 'green'), 'Expected eco_lead green insight');
  assert.ok(winEn.some(i => i.id === 'veteran_core' && i.tone === 'cyan'), 'Expected veteran_core cyan insight');
  for (const item of winEn) {
    assert.equal(/[\u4e00-\u9fff]/.test(item.title + item.detail), false, `EN insight leaked CJK: ${item.title} ${item.detail}`);
  }

  // Verify EN HTML output inside resultTable has .dt-insights and zero CJK
  setLang('en');
  try {
    const html = resultTable(w, 'army');
    assert.ok(html.includes('dt-insights'), 'resultTable must include .dt-insights strip');
    assert.ok(html.includes('Elite Trade ROI'), 'resultTable must include trade insight title');
    const stripHtml = buildDebriefInsightsHtml(w, 'player', rivalSide, true);
    assert.equal(/[\u4e00-\u9fff]/.test(stripHtml), false, `EN debrief insights HTML leaked CJK: ${stripHtml}`);
  } finally {
    setLang('zh');
  }

  // Scenario B: Defeat with Trade Deficit & Eco Lag -> actionable hotkey coaching
  w.winner = w.teamOf(rivalSide);
  w.stats.player.killsValue = 1800;
  w.stats.player.spent = 4500;
  w.stats.player.mined = 1900;
  w.stats[rivalSide].mined = 5200;
  aceTank.dead = true;
  for (const u of w.unitsOf('player')) {
    if (u.type === 'harvester') u.dead = true;
  }

  const lossEn = buildDebriefInsights(w, 'player', rivalSide, true);
  assert.ok(lossEn.some(i => i.id === 'trade_deficit' && i.tone === 'warn' && i.detail.includes('[Alt+J]')), 'Expected [Alt+J] trade deficit coaching');
  assert.ok(lossEn.some(i => i.id === 'eco_lag' && i.tone === 'warn' && i.detail.includes('[Shift+Alt+I]')), 'Expected [Shift+Alt+I] eco lag coaching');
  assert.ok(lossEn.some(i => i.id === 'counter_macro' && i.detail.includes('[Shift+Alt+S]')), 'Expected [Shift+Alt+S] counter coaching');

  const lossZh = buildDebriefInsights(w, 'player', rivalSide, false);
  assert.ok(lossZh.some(i => i.id === 'trade_deficit' && /[\u4e00-\u9fff]/.test(i.title)), 'Expected ZH trade_deficit title');
});
