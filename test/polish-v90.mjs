import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import {
  TIMELINE_METRICS,
  buildTimelineSeries,
  buildTimelineChartHtml,
  buildPosterPayload,
  renderBattlePosterCanvas,
  resultTable,
} from '../src/ui/scoreboard.js';
import { setLang, getLang, dict } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

function makeMockCanvas() {
  const ops = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', globalAlpha: 1,
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillRect: (...a) => ops.push(['fillRect', ...a]),
    strokeRect: (...a) => ops.push(['strokeRect', ...a]),
    fillText: (t, ...a) => ops.push(['fillText', String(t), ...a]),
    beginPath: () => ops.push(['beginPath']),
    closePath: () => ops.push(['closePath']),
    moveTo: (...a) => ops.push(['moveTo', ...a]),
    lineTo: (...a) => ops.push(['lineTo', ...a]),
    arc: (...a) => ops.push(['arc', ...a]),
    fill: () => ops.push(['fill']),
    stroke: () => ops.push(['stroke']),
    save: () => ops.push(['save']),
    restore: () => ops.push(['restore']),
    setLineDash: () => ops.push(['setLineDash']),
  };
  return {
    width: 0,
    height: 0,
    ops,
    getContext: () => ctx,
    toDataURL: () => 'data:image/png;base64,MOCK',
  };
}

test('V90: buildTimelineSeries extracts army/mined/kills curves, peaks & turning point', () => {
  const m = createMatch({ seed: 9001, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.timeline = [
    { t: 0, teams: { 1: { army: 1200, mined: 0, kills: 0 }, 2: { army: 1400, mined: 0, kills: 0 } } },
    { t: 20, teams: { 1: { army: 1900, mined: 1200, kills: 400 }, 2: { army: 2100, mined: 1500, kills: 550 } } },
    { t: 40, teams: { 1: { army: 3800, mined: 2900, kills: 2100 }, 2: { army: 1600, mined: 2400, kills: 900 } } },
    { t: 60, teams: { 1: { army: 4400, mined: 4100, kills: 3600 }, 2: { army: 600, mined: 3100, kills: 1100 } } },
  ];

  for (const metric of TIMELINE_METRICS) {
    const s = buildTimelineSeries(w, 1, 2, metric);
    assert.ok(s, `series built for ${metric}`);
    assert.equal(s.metric, metric);
    assert.equal(s.points.length, 4);
    assert.ok(s.myPeak > 0, `${metric} has positive myPeak`);
    assert.ok(s.turningPoint, `${metric} detects turning point`);
  }

  const armyS = buildTimelineSeries(w, 1, 2, 'army');
  assert.equal(armyS.myPeak, 4400);
  assert.equal(armyS.rivalPeak, 2100);
  assert.equal(armyS.turningPoint.t, 40, 'army turning point catches the decisive crossover swing at t=40');
  assert.equal(armyS.turningPoint.favorMy, true);
});

test('V90: buildTimelineChartHtml renders interactive metric tabs, turning-point marker & zero EN CJK', () => {
  const m = createMatch({ seed: 9002, map: 'river', mode: GAME_MODES.classic });
  const w = m.world;
  w.timeline = [
    { t: 0, teams: { 1: { army: 1000, mined: 0, kills: 0 }, 2: { army: 1000, mined: 0, kills: 0 } } },
    { t: 30, teams: { 1: { army: 2400, mined: 1800, kills: 900 }, 2: { army: 1900, mined: 1400, kills: 450 } } },
    { t: 60, teams: { 1: { army: 3600, mined: 3400, kills: 2600 }, 2: { army: 1200, mined: 2100, kills: 800 } } },
  ];
  const myT = { team: 1, color: '#45b7ff' };
  const rivalT = { team: 2, color: '#ff6054' };

  for (const metric of TIMELINE_METRICS) {
    const enHtml = buildTimelineChartHtml(w, myT, rivalT, true, metric);
    assert.ok(enHtml.includes(`data-metric="${metric}"`), `EN chart tags active metric ${metric}`);
    assert.ok(enHtml.includes('class="dc-tabs"'), 'renders interactive metric tabs');
    assert.ok(enHtml.includes('class="dc-tp"'), 'renders turning point diamond marker');
    assert.ok(!CJK.test(enHtml), `EN chart for ${metric} has zero CJK leaks`);

    const zhHtml = buildTimelineChartHtml(w, myT, rivalT, false, metric);
    assert.ok(zhHtml.includes('class="dc-tabs"'), 'ZH chart renders metric tabs');
  }

  const prev = getLang();
  try {
    setLang('en');
    const tbl = resultTable(w, 'mined');
    assert.ok(tbl.includes('data-metric="mined"'), 'resultTable forwards selected metric to timeline chart');
    assert.ok(tbl.includes('ECONOMY & ORE HARVEST TIMELINE'), 'EN economy tab title rendered');
    assert.ok(!CJK.test(tbl), 'EN resultTable(w, "mined") has zero CJK leaks');
  } finally {
    setLang(prev);
  }
});

test('V90: buildPosterPayload & renderBattlePosterCanvas produce 1200x630 battle report poster with zero EN CJK', () => {
  const m = createMatch({ seed: 9003, map: 'arctic', mode: GAME_MODES.classic });
  const w = m.world;
  w.tickCount = 30 * 185;
  w.winner = 'player';
  w.winReason = '全歼敌方基地';
  w.stats.player.kills = 18;
  w.stats.player.lost = 4;
  w.stats.player.killsValue = 9400;
  w.stats.player.mined = 11200;
  w.stats.player.built = 12;
  w.timeline = [
    { t: 0, teams: { 1: { army: 1200, mined: 0, kills: 0 }, 2: { army: 1200, mined: 0, kills: 0 } } },
    { t: 90, teams: { 1: { army: 3200, mined: 5600, kills: 4200 }, 2: { army: 2600, mined: 4800, kills: 2100 } } },
    { t: 185, teams: { 1: { army: 5100, mined: 11200, kills: 9400 }, 2: { army: 300, mined: 7100, kills: 3200 } } },
  ];

  // Even when global language is ZH, passing en:true must yield zero CJK!
  const prev = getLang();
  try {
    setLang('zh');
    const mockCanvas = makeMockCanvas();
    const { payload } = renderBattlePosterCanvas(w, { en: true, replayCode: 'FW1:MOCKREPLAYCODE1234567890', canvas: mockCanvas });
    assert.equal(mockCanvas.width, 1200);
    assert.equal(mockCanvas.height, 630);
    assert.equal(payload.state, 'win');
    assert.ok(payload.subtitle.includes('ARCTIC CITADEL'), `poster subtitle includes full EN map name, got: ${payload.subtitle}`);
    assert.equal(payload.kpis.length, 4);
    assert.ok(payload.replayTag.startsWith('FW1:'));

    const allDrawnText = mockCanvas.ops.filter(o => o[0] === 'fillText').map(o => o[1]).join(' | ');
    assert.ok(allDrawnText.includes('OPERATION VICTORY'), 'poster draws victory headline');
    assert.ok(!CJK.test(allDrawnText), `EN poster canvas has zero CJK leaks, got: ${allDrawnText.match(/[\u4e00-\u9fff]+/g)?.join(',')}`);

    const zhPayload = buildPosterPayload(w, { en: false });
    assert.ok(zhPayload.title.includes('战役凯旋'), 'ZH poster builds localized victory title');
  } finally {
    setLang(prev);
  }

  // DOM + i18n check for #exportPosterBtn
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="exportPosterBtn"'), 'index.html includes #exportPosterBtn');
  assert.ok(dict('zh').exportPosterBtn && dict('en').exportPosterBtn, 'i18n defines exportPosterBtn for ZH & EN');
  assert.ok(!CJK.test(dict('en').exportPosterBtn), 'EN exportPosterBtn has zero CJK');
});
