import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { setLang } from '../src/i18n.js';
import { OnboardingCoach } from '../src/render/onboarding.js';
import { resultTable } from '../src/render/scoreboard.js';
import { DramaHUD } from '../src/render/drama.js';
import { UI } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V72: OnboardingCoach supports non-player humanSide, guards LAN/Replay credits against desync, and emits EN dramaBanner', () => {
  const m = createMatch({ seed: 7201, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  // Simulate a custom humanSide (e.g. 'enemy')
  w.humanSide = 'enemy';
  const memStore = new Map();
  const storage = { getItem: k => memStore.get(k) ?? null, setItem: (k, v) => memStore.set(k, v) };

  // 1) Progresses using dynamic meSide() rather than hardcoded 'player'
  const game = { selection: new Set([1]), isLan: false };
  const coach = new OnboardingCoach(game, w, { force: true, enabled: true, storage });
  assert.equal(coach.meSide(), 'enemy');
  assert.equal(coach.index, 0);
  const u = w.unitsOf('enemy').find(x => x.weapon);
  assert.ok(u, 'enemy seat has armed unit');
  u.order = { type: 'move', x: 40, y: 40 };
  coach.update();
  assert.equal(coach.index, 1, 'step 0 advances for non-player humanSide');

  // 2) LAN mode must NOT mutate w.credits (lockstep determinism guard)
  const credBeforeLan = w.credits.enemy;
  const lanCoach = new OnboardingCoach({ selection: new Set(), isLan: true }, w, { force: true, enabled: true, storage });
  lanCoach.complete();
  assert.equal(w.credits.enemy, credBeforeLan, 'LAN onboarding completion must not locally mutate credits');

  // 3) Replay mode must NOT mutate w.credits
  w.replaying = true;
  const repCoach = new OnboardingCoach({ selection: new Set(), isLan: false }, w, { force: true, enabled: true, storage });
  repCoach.complete();
  assert.equal(w.credits.enemy, credBeforeLan, 'Replay onboarding completion must not mutate credits');
  w.replaying = false;

  // 4) Single-player completion grants +$300 and emits EN-capable dramaBanner forwarded by DramaHUD
  const spCoach = new OnboardingCoach({ selection: new Set(), isLan: false }, w, { force: true, enabled: true, storage });
  w.events.length = 0;
  spCoach.complete();
  assert.equal(w.credits.enemy, credBeforeLan + 300, 'single-player onboarding grants +$300');
  const bannerEv = w.events.find(e => e.type === 'dramaBanner');
  assert.ok(bannerEv?.titleEn && bannerEv?.subEn, 'onboarding dramaBanner carries titleEn & subEn');

  setLang('en');
  try {
    const shown = [];
    const fakeDrama = {
      showBanner(level, title, sub, dur, enPair) { shown.push({ level, title, sub, enPair }); },
      showEva() {},
      setObjective() {},
      showCombo() {},
      renderer: null,
    };
    DramaHUD.prototype.consumeEvents.call(fakeDrama, [bannerEv], w);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].enPair?.titleEn, bannerEv.titleEn, 'DramaHUD forwards titleEn to showBanner');
    assert.equal(shown[0].enPair?.subEn, bannerEv.subEn, 'DramaHUD forwards subEn to showBanner');
  } finally {
    setLang('zh');
  }
});

test('V72: Debrief resultTable handles fallenHeroes without persona safely, passes world to seatName, and refreshes cleanly on ZH↔EN toggle', () => {
  const m = createMatch({ seed: 7202, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.winner = w.teamOf(w.humanSide);
  w.winReason = '歼灭';
  w.stats.player.kills = 14;
  w.stats.player.killsValue = 6800;
  w.stats.player.mined = 9200;
  w.stats.player.built = 12;
  // Inject both persona-style and flat nameEn/nameZh fallenHeroes entries
  w.fallenHeroes = [
    { side: 'player', persona: { zh: '铁砧-01', en: 'ANVIL-01' }, kills: 5, diedTick: 2400 },
    { side: 'player', nameZh: '雷神-07', nameEn: 'THOR-07', kills: 3, diedTick: 3600 },
  ];
  w.chronicle = [
    { clock: '02:10', zh: '我军突破敌方前哨防线', en: 'Allied vanguard breached the enemy forward line' },
  ];

  setLang('en');
  try {
    for (const reason of ['歼灭', '星核达标', '限时结算', '敌方基地全毁']) {
      w.winReason = reason;
      const htmlEn = resultTable(w);
      assert.ok(!CJK.test(htmlEn), `EN debrief resultTable for "${reason}" has zero CJK leaks, got: ${(htmlEn.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);
    }
    w.winReason = '歼灭';
    const htmlEn = resultTable(w);
    assert.ok(htmlEn.includes('YOU'), 'EN resultTable labels human seat as YOU');
    assert.ok(htmlEn.includes('ANVIL-01') && htmlEn.includes('THOR-07'), 'both fallenHeroes formats render cleanly in EN');
    assert.ok(!htmlEn.includes('undefined'), 'MVP card never renders literal "undefined" for missing unit type or bio');
    assert.ok(!htmlEn.includes('push for an S-Rank'), 'S-Rank victory coach tip does not tell an S-Rank winner to push for S-Rank');

    // Verify UI.renderDebriefOverlay refreshes an open overlay cleanly on language switch without re-recording career
    const makeEl = () => ({ textContent: '', innerHTML: '', className: '', hidden: false, dataset: {}, classList: { contains: () => false } });
    const mockUi = {
      world: w,
      overlayShown: true,
      _debriefOutcomeMeta: { meritEarned: 45, newlyUnlocked: [] },
      el: {
        overlay: makeEl(),
        overlayCrest: makeEl(),
        overlaySub: makeEl(),
        overlayText: makeEl(),
        overlayRank: makeEl(),
        overlayMerit: makeEl(),
        overlayMedals: makeEl(),
        nextMissionBtn: makeEl(),
        statsGrid: makeEl(),
      },
      renderDebriefOverlay: UI.prototype.renderDebriefOverlay,
    };
    mockUi.renderDebriefOverlay(w, mockUi._debriefOutcomeMeta);
    assert.ok(!CJK.test(mockUi.el.overlayText.textContent), 'EN overlayText has no CJK');
    assert.ok(!CJK.test(mockUi.el.overlaySub.textContent), 'EN overlaySub has no CJK');
    assert.ok(!CJK.test(mockUi.el.overlayMerit.innerHTML), 'EN overlayMerit has no CJK');
    assert.ok(mockUi.el.overlayMerit.innerHTML.includes('+45 WAR MERIT'));

    setLang('zh');
    mockUi.renderDebriefOverlay(w, mockUi._debriefOutcomeMeta);
    assert.ok(mockUi.el.overlayMerit.innerHTML.includes('+45 军功点'), 'toggling to ZH re-renders open debrief overlay');
    assert.ok(mockUi.el.statsGrid.innerHTML.includes('你'), 'ZH resultTable labels human seat as 你');
  } finally {
    setLang('zh');
  }
});
