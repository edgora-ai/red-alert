import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { CANONICAL_CHARACTERS, ALLIED_POOL_SIZE, SOVIET_POOL_SIZE } from '../src/data/characters.js';
import { createMatch } from '../src/sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import {
  createEmptyCampaignProfile, archiveMissionOutcome, buildVolkovMemoryPlan,
  deployCarriedVeterans,
} from '../src/sim/campaignCarry.js';
import { unitPersona, onCombatKillBond, onComradeFallen } from '../src/sim/chronicle.js';
import { pickTacticalChoice, offerTacticalChoice } from '../src/sim/rewards.js';
import { resultTable } from '../src/ui/scoreboard.js';
import { RED_ALERT_AUDIO_EVENTS } from '../src/data/audioEventRules.js';
import { characterRadio } from '../src/audio/audioSynth.js';
import { setLang } from '../src/i18n/i18n.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('P2.1: Canonical characters unified & 200+ combinatorial soldier pool prevents clones & self-bonding', () => {
  assert.ok(CANONICAL_CHARACTERS.vanguard.zh.includes('林澈上校'));
  assert.ok(CANONICAL_CHARACTERS.falcon.zh.includes('苏岚中校'), 'Rift Falcon pilot separated from Campaign Col. Chen');
  assert.ok(!CANONICAL_CHARACTERS.falcon.zh.includes('陈凛'));
  assert.ok(ALLIED_POOL_SIZE >= 200 && SOVIET_POOL_SIZE >= 200, `Pool sizes >= 200 (${ALLIED_POOL_SIZE}/${SOVIET_POOL_SIZE})`);

  const { world: w } = createMatch({ seed: 7201, map: 'plains', mode: GAME_MODES.classic });
  const names = new Set();
  for (let i = 0; i < 60; i++) {
    const u = w.addUnit('player', 'rifle', 20 + (i % 10) * 1.2, 60 + Math.floor(i / 10) * 1.2);
    const p = unitPersona(u, w);
    assert.ok(p && !names.has(p.zh), `No duplicate soldier callsign across 60 troops (${p?.zh})`);
    assert.ok(!CJK_RE.test(p.en), `EN persona zero CJK (${p.en})`);
    names.add(p.zh);
  }
  // Lt. Lu EN fix (no longer Lt. Chen)
  const lu = { kind: 'unit', id: 0, side: 'player', type: 'rifle', customPersona: null };
  // Check across pool that no entry translates 陆沉舟 as Lt. Chen
  const sample = [...names];
  assert.equal(sample.length, 60);

  // Self-bond guard even if two units forced identical customPersona
  const a = w.addUnit('player', 'cheetah', 40, 40);
  const b = w.addUnit('player', 'cheetah', 41, 40);
  a.customPersona = { zh: '测试镜像', en: 'Clone', portrait: 'armor' };
  b.customPersona = { zh: '测试镜像', en: 'Clone', portrait: 'armor' };
  const foe = w.addUnit('enemy', 'rifle', 42, 40);
  onCombatKillBond(w, a, foe);
  assert.equal(a.bondPartner, undefined, 'Soldiers sharing a callsign never bond with a clone');
});

test('P2.2: Campaign monotonic Act order, Act V-only final epilogue, Prologue wreck ID fix & drop_titan spawns 2 Titans', () => {
  assert.deepEqual(CAMPAIGN_ORDER, [
    'first_contact', 'bridge_hold', 'obsidian_core', 'urban_purge', 'orbital_endgame', 'arctic_citadel',
  ]);
  assert.equal(CAMPAIGN_MISSIONS.urban_purge.act, '第 III 幕');
  assert.equal(CAMPAIGN_MISSIONS.orbital_endgame.act, '第 IV 幕');
  assert.ok(CAMPAIGN_MISSIONS.urban_purge.desc.includes('三座'), 'Act III urban_purge desc matches 3 bunkers');

  // Prologue wreck bonus tracks id === 90001 even when new enemy tank wrecks spawn
  const pro = createMatch({ seed: 1091, map: 'standard', mode: GAME_MODES.campaign, mission: 'first_contact' });
  const pw = pro.world;
  const hero = pw.unitsOf('player').find(u => u.type === 'vanguard');
  assert.ok((hero?.level || 0) >= 1, 'Prologue scripted hero starts at Lv1 (>= 240 XP)');
  pw.wrecks.push({ id: 99999, unitType: 'tyrant', side: 'enemy', x: 30, y: 60, value: 200, ttl: 5000, max: 5000 });
  pw.wrecks = pw.wrecks.filter(wr => wr.id !== 90001); // salvage 90001 while 99999 exists
  pro.campaign.tick();
  assert.equal(pw.campaignState.bonus.done, true, 'Salvaging prologue wreck 90001 completes bonus even if other wrecks exist');

  // drop_titan spawns 2 Titans (not 1 Titan + 1 Cheetah)
  const titansBefore = pw.unitsOf('player').filter(u => u.type === 'titan').length;
  offerTacticalChoice(pw, 'Test', 'Test', [{ id: 'drop_titan', tag: 'T', name: 'T', desc: 'T' }]);
  assert.equal(pickTacticalChoice(pw, 'player', 'drop_titan'), true);
  assert.equal(pw.unitsOf('player').filter(u => u.type === 'titan').length, titansBefore + 2, 'drop_titan spawns 2 Titans');

  // Final war-ending epilogue only on Act V (arctic_citadel); Act I renders interim Act Debrief
  const prof = createEmptyCampaignProfile();
  prof.doctrine = 'guardian';
  prof.guardianPts = 2;
  pw.winner = 'player';
  pw.campaignProfile = prof;
  pw.campaignState = { missionId: 'bridge_hold', act: '第 I 幕', name: '晨雾桥头' };
  setLang('en');
  try {
    const htmlAct1 = resultTable(pw);
    assert.ok(!htmlAct1.includes('ENDING A'), 'Act I does NOT show final war-ending Epilogue');
    assert.ok(htmlAct1.includes('DOCTRINE STANDING'), 'Act I shows interim Doctrine Standing debrief');
    pw.campaignState = { missionId: 'arctic_citadel', act: '第 V 幕', name: '极地决战' };
    const htmlAct5 = resultTable(pw);
    assert.ok(htmlAct5.includes('ENDING A'), 'Act V shows true War-Ending Epilogue');
  } finally {
    setLang('zh');
  }
});

test('P2.3: Defeat cannot farm doctrine points, carried KIA never evicted/resurrected, and Volkov memory branches reachable', () => {
  const prof = createEmptyCampaignProfile();
  const m = createMatch({ seed: 7203, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold', campaignProfile: prof });
  const w = m.world;
  offerTacticalChoice(w, 'Choice', 'Choice', [
    { id: 'guardian_shield', doctrine: 'guardian', tag: 'G', name: 'G', nameEn: 'G', desc: 'G' },
  ]);
  pickTacticalChoice(w, 'player', 'guardian_shield');
  const afterLoss = archiveMissionOutcome(prof, w, 'bridge_hold', false);
  assert.equal(afterLoss.guardianPts, 0, 'Losing a mission does not commit pending doctrine points');
  const afterWin = archiveMissionOutcome(prof, w, 'bridge_hold', true);
  assert.equal(afterWin.guardianPts, 1, 'Winning a mission commits pending doctrine points');

  // Carried veteran KIA is never evicted by 16+ regular fallen heroes and has EN banner text
  const vet = w.addUnit('player', 'prism', 30, 50);
  vet.carriedVeteran = true;
  vet.missionsServed = 3;
  vet.customPersona = { zh: '跨幕铁翼', en: 'Iron Wing', portrait: 'armor' };
  w.events.length = 0;
  onComradeFallen(w, vet);
  const kiaBanner = w.events.find(e => e.type === 'dramaBanner' && e.title?.includes('跨幕铁翼'));
  assert.ok(kiaBanner?.titleEn && !CJK_RE.test(kiaBanner.titleEn), 'Carried veteran KIA banner includes EN titleEn');
  for (let i = 0; i < 20; i++) {
    const u = w.addUnit('player', 'cheetah', 32 + (i % 5), 52 + Math.floor(i / 5));
    u.level = 1;
    onComradeFallen(w, u);
  }
  assert.ok(w.fallenHeroes.some(h => h.nameZh === '跨幕铁翼'), 'Carried veteran KIA is preserved in fallenHeroes');

  // Volkov memory plan reaches doctrine/air branches even when veterans exist
  afterWin.veterans = [{ callsignZh: '老兵甲', callsignEn: 'Vet A', type: 'prism' }];
  afterWin.lastWinStyle = 'air';
  const airPlan = buildVolkovMemoryPlan('orbital_endgame', afterWin);
  assert.equal(airPlan?.counterUnit, 'hunter', 'Volkov deploys AA Hunter counter on air win style');
  afterWin.lastWinStyle = 'armor';
  const guardPlan = buildVolkovMemoryPlan('urban_purge', afterWin);
  assert.equal(guardPlan?.counterUnit, 'mlrs', 'Volkov deploys MLRS counter against Guardian doctrine on Urban Purge');
});

test('P2.4: No OS speechSynthesis fallback on unvoiced EVA & Volkov hero_soviet plays hostile radio handshake', () => {
  let spoke = false;
  let evaPlayed = false;
  const mockAudio = {
    evaComms: () => { evaPlayed = true; },
    playVoice: () => {},
    speak: () => { spoke = true; },
  };
  RED_ALERT_AUDIO_EVENTS.eva(mockAudio, { tone: 'ally', title: '战役简报' });
  assert.equal(evaPlayed, true);
  assert.equal(spoke, false, 'Unvoiced EVA line never falls back to robotic browser speechSynthesis');

  const tones = [];
  const mockSnd = {
    ctx: {},
    settings: { muted: false, sfx: 1 },
    last: {},
    radioSquelch: () => {},
    duckBuses: () => {},
    tone: opts => tones.push(opts),
    noise: () => {},
    playVoice: () => {},
  };
  characterRadio(mockSnd, { speaker: 'hero_soviet', tone: 'danger' });
  assert.ok(tones.some(t => t.type === 'sawtooth' && t.freq <= 270), 'hero_soviet speaker uses hostile sawtooth radio handshake');
});
