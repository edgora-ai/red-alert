import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, RIFT_MODULES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import {
  SURVIVAL_PERKS, SURVIVAL_SETS, applySurvivalPerk, computeSurvivalSets,
} from '../src/sim/survival.js';
import { applyDamage } from '../src/sim/combat.js';
import { DAILY_MUTATORS, evaluateDailyParMedal, getDailyChallenge } from '../src/sim/daily.js';
import { COMMANDER_KEYSTONES, MERIT_UNLOCKS } from '../src/sim/talents.js';
import {
  CAREER_MEDALS, loadCareer, saveCareer, recordMatchResult,
  unlockOrEquipKeystone, purchaseMeritUnlock, computeNearMissGoals,
  exportCommanderProfile, importCommanderProfile, saveCampaignProfile, loadCampaignProfile,
} from '../src/app/progression.js';
import { resultTable } from '../src/ui/scoreboard.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

test('P1.1: Survival 4 Archetype Set Evolutions (pyro/chain/swarm/orbital) activate real 2pc & 4pc effects', () => {
  assert.equal(Object.keys(SURVIVAL_SETS).length, 4);
  const match = createMatch({ seed: 6101, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;

  // Pyro 2pc & 4pc
  applySurvivalPerk(w, 'player', 'perk_napalm');
  applySurvivalPerk(w, 'player', 'perk_shrapnel');
  assert.equal(w.survivalMods.pyroSet, 1, '2 Pyro perks activate 2pc Pyro Set');
  applySurvivalPerk(w, 'player', 'perk_vampiric');
  applySurvivalPerk(w, 'player', 'perk_fire');
  assert.equal(w.survivalMods.pyroSet, 2, '4 Pyro perks activate 4pc Pyro Set');

  // Pyro 4pc drops an incendiary fire pool on every 3rd kill
  const killer = w.unitsOf('player')[0] || w.addUnit('player', 'cheetah', 30, 30);
  const falloutsBefore = w.fallouts.length;
  for (let i = 0; i < 3; i++) {
    const f = w.addUnit('enemy', 'rifle', 50 + i * 0.4, 50);
    w.killEntity(f, killer);
  }
  assert.ok(w.fallouts.length > falloutsBefore, '4pc Pyro spawns incendiary fire zone every 3 kills');

  // Chain 2pc adds +1 prismChain bounce & 4pc shreds armor on energy hit
  const baseChain = w.survivalMods.prismChain;
  applySurvivalPerk(w, 'player', 'perk_prism_chain');
  applySurvivalPerk(w, 'player', 'perk_tesla_emp');
  assert.equal(w.survivalMods.chainSet, 1, '2 Chain perks activate 2pc Chain Set');
  assert.equal(w.survivalMods.prismChain, baseChain + 3, 'prism_chain (+2) + Chain 2pc (+1) = +3 bounces');
  applySurvivalPerk(w, 'player', 'perk_armor');
  applySurvivalPerk(w, 'player', 'perk_turret');
  assert.equal(w.survivalMods.chainSet, 2, '4 Chain perks activate 4pc Chain Set');
  const dummy = w.addUnit('enemy', 'tyrant', 42, 42);
  applyDamage(w, dummy, 40, 'energy', killer, { noFlank: true });
  assert.ok((dummy.shred || 0) >= 1, '4pc Chain applies Armor Shred on energy hits');

  const sets = computeSurvivalSets(w.survivalState.perks);
  assert.equal(sets.find(s => s.id === 'pyro')?.tier, 2);
  assert.equal(sets.find(s => s.id === 'chain')?.tier, 2);
});

test('P1.2: Survival Perk Rerolls & Wave 5/10/15 Milestone Extraction Victory', () => {
  const match = createMatch({ seed: 6102, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;
  assert.equal(w.survivalState.rerollsLeft, 2, 'Survival starts with 2 free rerolls');

  match.survival.offerWavePerks(1);
  const firstIds = w.rewards.pendingChoice.options.map(o => o.id);
  assert.equal(w.issueCommand('player', { type: 'rerollChoice' }), true, 'rerollChoice succeeds with rerolls available');
  assert.equal(w.survivalState.rerollsLeft, 1, 'rerollsLeft decremented cleanly');
  const secondIds = w.rewards.pendingChoice.options.map(o => o.id);
  assert.equal(secondIds.length, 3);
  assert.notDeepEqual(secondIds, firstIds, 'Reroll offers fresh perk choices');

  // Cannot extract before Wave 5
  assert.equal(w.issueCommand('player', { type: 'survivalExtract' }), false, 'Cannot extract before clearing Wave 5');

  // Clearing Wave 5 enables Extraction Victory
  match.survival.wavesCleared = 5;
  match.survival.syncState();
  assert.equal(w.survivalState.canExtract, true);
  assert.equal(w.issueCommand('player', { type: 'survivalExtract' }), true, 'Extraction Victory succeeds at Wave 5+');
  assert.equal(w.winner, w.teamOf('player'), 'Extraction sets player team as winner');

  setLang('en');
  try {
    const enReason = locText(w.winReason);
    assert.equal(HAS_CJK.test(enReason), false, `EN extraction reason zero CJK: ${enReason}`);
  } finally {
    setLang('zh');
  }
});

test('P1.3: Survival balance fixes (EMP Boss DR/immunity, Orbital 4s forward lead, Shrapnel respects Iron Curtain)', () => {
  const match = createMatch({ seed: 6103, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;
  const laser = w.buildingsOf('player').find(b => b.type === 'laser') || w.addBuilding('player', 'laser', 25, 70);

  // 1) perk_tesla_emp Boss DR + 6s immunity window prevents permastun
  applySurvivalPerk(w, 'player', 'perk_tesla_emp');
  const boss = w.addUnit('enemy', 'apoc', laser.x + 2, laser.y);
  boss.isBoss = true;
  w.tickCount = 100;
  applyDamage(w, boss, 50, 'energy', laser, { noFlank: true });
  assert.equal(boss.stun, 12, 'Boss EMP stun capped at 0.4s (12t) micro-interrupt');
  assert.equal(boss._empImmuneUntil, 280, 'Boss gets 6.0s (180t) EMP immunity window');
  boss.stun = 0;
  w.tickCount = 140;
  applyDamage(w, boss, 50, 'energy', laser, { noFlank: true });
  assert.equal(boss.stun, 0, 'Repeated turret hits during Boss EMP immunity window cannot permastun');

  // 2) perk_orbital_barrage leads ahead with 4.0s (120t) countdown instead of 1.5s spawn-camping
  applySurvivalPerk(w, 'player', 'perk_orbital_barrage');
  match.survival.spawnWave(1);
  const strike = w.strikes.at(-1);
  assert.ok(strike && strike.t === 120 && strike.max === 120, `Orbital Barrage uses 4.0s (120t) countdown, got ${strike?.t}`);

  // 3) perk_shrapnel routes through applyDamage and respects Iron Curtain (70% dmg reduction)
  applySurvivalPerk(w, 'player', 'perk_shrapnel');
  const shielded = w.addUnit('enemy', 'tyrant', 55, 55);
  shielded.ironCurtain = 120;
  const hpBefore = shielded.hp;
  const fodder = w.addUnit('enemy', 'rifle', 55.6, 55);
  w.killEntity(fodder, w.unitsOf('player')[0]);
  const lost = hpBefore - shielded.hp;
  assert.ok(lost > 0 && lost < 25, `Shrapnel respects Iron Curtain instead of 45 true damage (actual lost=${lost})`);
});

test('P1.4: Rift module drafts unlock for trailing teams on lead threshold AND via time-axis fallback', () => {
  // Catch-up: when Team 1 hits 20 pts, trailing Team 2 (0 pts) ALSO unlocks Tier 1
  const m1 = createMatch({ seed: 6104, map: 'standard', mode: GAME_MODES.rift, seats: presetSeats(2, false, 'normal', false) });
  const w1 = m1.world;
  w1.rift.score.player = RIFT_MODULES.thresholds[0];
  w1.rift.score.enemy = 0;
  w1.tick();
  assert.ok(w1.rift.pendingModule.player, 'Leading player gets Tier 1 module offer');
  assert.equal(w1.rift.moduleTier.enemy, 1, 'Trailing enemy simultaneously catches up to Tier 1 module');
  assert.equal(w1.rift.modules.enemy.length, 1, 'Trailing AI equips catch-up module cleanly');

  // Time-axis: even in a 0-0 contested stalemate, hitting 65s unlocks Tier 1 for both sides
  const m2 = createMatch({ seed: 6105, map: 'standard', mode: GAME_MODES.rift, seats: presetSeats(2, false, 'normal', false) });
  const w2 = m2.world;
  w2.rift.score.player = 0;
  w2.rift.score.enemy = 0;
  w2.tickCount = RIFT_MODULES.timeThresholds[0];
  w2.tick();
  assert.ok(w2.rift.pendingModule.player, '0-0 stalemate unlocks Tier 1 module on 65s time axis');
  assert.equal(w2.rift.moduleTier.enemy, 1, 'Opponent also unlocks Tier 1 on time axis');
});

test('P1.5: Daily Challenge 12 mutators, Par Medals, Daily Streak & importCommanderProfile schema fix', () => {
  assert.equal(DAILY_MUTATORS.length, 12, 'Expanded Daily Mutator pool to 12');
  for (const m of DAILY_MUTATORS) {
    assert.equal(HAS_CJK.test(m.enName), false, `EN daily mutator name clean: ${m.id}`);
    assert.equal(HAS_CJK.test(m.enDesc), false, `EN daily mutator desc clean: ${m.id}`);
  }
  const d1 = getDailyChallenge('2026-12-20');
  const d2 = getDailyChallenge('2026-12-21');
  assert.equal(d1.parMedals.length, 4, 'Daily challenge provides Bronze/Silver/Gold/Ace par medals');

  const parGold = evaluateDailyParMedal(15000, 1.2);
  assert.equal(parGold.achieved?.id, 'gold');
  assert.equal(parGold.next?.id, 'ace');
  assert.ok(parGold.remaining > 0);

  // Consecutive daily streak + par medal rewards + round-trip backup schema preservation
  const store = makeMemoryStorage();
  const m1 = createMatch({ seed: d1.seed, map: d1.map, mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false), dailyChallenge: d1 });
  m1.world.survivalState.wavesCleared = 5;
  m1.world.survivalState.score = 12000;
  m1.world.winner = 'player';
  const r1 = recordMatchResult(m1.world, { grade: 'A' }, store);
  assert.equal(r1.career.dailyStreak, 1);
  assert.ok(r1.dailyStreakBonus >= 25, 'Day 1 daily awards streak bonus');
  assert.ok(r1.medalMerit > 0, 'Unlocked career medals award real merit bonus');

  const m2 = createMatch({ seed: d2.seed, map: d2.map, mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false), dailyChallenge: d2 });
  m2.world.survivalState.wavesCleared = 6;
  m2.world.survivalState.score = 14000;
  m2.world.winner = 'player';
  const r2 = recordMatchResult(m2.world, { grade: 'S' }, store);
  assert.equal(r2.career.dailyStreak, 2, 'Consecutive day increments dailyStreak to 2');

  // Seed veteran callsignZh/callsignEn and verify export -> import preserves ALL fields!
  saveCampaignProfile({
    doctrine: 'guardian',
    guardianPts: 2,
    ironPts: 0,
    completedMissions: ['first_contact'],
    veterans: [{ type: 'cheetah', name: '陆沉舟上尉', callsignZh: '陆沉舟上尉', callsignEn: 'Capt. Lu Chenzhou', level: 2, xp: 300, kills: 9, tours: 2 }],
    memorial: [{ type: 'rifle', name: '顾清寒', callsignZh: '顾清寒', callsignEn: 'Sgt. Gu Qinghan', kills: 4, mission: 'first_contact', missionName: '破晓突围' }],
  }, store);

  const cBefore = loadCareer(store);
  cBefore.merit = 1200;
  saveCareer(cBefore, store);
  unlockOrEquipKeystone('ks_skymaster', store);
  purchaseMeritUnlock('sink_reroll_1', store);

  const backupCode = exportCommanderProfile(store);
  const restoredStore = makeMemoryStorage();
  const imp = importCommanderProfile(backupCode, restoredStore);
  assert.equal(imp.ok, true);
  const cAfter = loadCareer(restoredStore);
  const campAfter = loadCampaignProfile(restoredStore);
  assert.equal(cAfter.dailyRecords['2026-12-20']?.wave, 5, 'Import preserves daily wave');
  assert.equal(cAfter.dailyRecords['2026-12-20']?.score, 12000, 'Import preserves daily score');
  assert.ok(cAfter.dailyRecords['2026-12-20']?.medal, 'Import preserves daily par medal');
  assert.equal(cAfter.dailyStreak, 2, 'Import preserves dailyStreak');
  assert.equal(cAfter.activeKeystone, 'ks_skymaster', 'Import preserves activeKeystone');
  assert.ok(cAfter.meritUnlocks.includes('sink_reroll_1'), 'Import preserves meritUnlocks');
  assert.equal(campAfter.veterans[0].callsignZh, '陆沉舟上尉', 'Import preserves veteran callsignZh');
  assert.equal(campAfter.veterans[0].callsignEn, 'Capt. Lu Chenzhou', 'Import preserves veteran callsignEn');
});

test('P1.6: Keystones (mutually exclusive tradeoffs), Merit Sinks, Near-Miss Teasers & Collapsible Debrief Analytics', () => {
  assert.equal(COMMANDER_KEYSTONES.length, 3);
  assert.equal(MERIT_UNLOCKS.length, 4);
  assert.ok(CAREER_MEDALS.every(m => m.reward > 0), 'Every career medal binds a real merit reward');

  const store = makeMemoryStorage();
  const c = loadCareer(store);
  c.merit = 1500;
  saveCareer(c, store);

  assert.equal(unlockOrEquipKeystone('ks_blitzkrieg', store).equipped, 'ks_blitzkrieg');
  assert.equal(unlockOrEquipKeystone('ks_skymaster', store).equipped, 'ks_skymaster', 'Equipping second keystone replaces first (mutually exclusive)');
  assert.equal(purchaseMeritUnlock('sink_reroll_1', store).ok, true);

  // Solo Survival applies ks_skymaster (-20% CD, +1 reroll, -$400 funds) + sink_reroll_1 (+1 reroll) -> 4 total rerolls!
  const cNow = loadCareer(store);
  const solo = createMatch({
    seed: 6106, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false),
    talents: cNow.talents,
    talentMeta: { keystone: cNow.activeKeystone, unlocks: cNow.meritUnlocks },
  });
  assert.equal(solo.world.survivalState.rerollsLeft, 4, 'Base 2 + ks_skymaster (+1) + sink_reroll_1 (+1) = 4 rerolls');
  assert.ok(solo.world.cdMul.player < 0.85, 'ks_skymaster reduces power & superweapon cooldown by 20%');
  assert.equal(solo.world.credits.player, 5600, 'ks_skymaster tradeoff deducts $400 starting credits');

  // Near-miss goal teasers & collapsible debrief analytics
  solo.world.survivalState.wavesCleared = 4;
  solo.world.winner = 'enemy';
  const goals = computeNearMissGoals(solo.world, cNow, false);
  assert.ok(goals.teasers.some(t => t.text.includes('第 5 波')), 'Survival wave 4 teases Wave 5 Extraction milestone');
  assert.ok(goals.affordable.length > 0, 'Lists affordable inline talent quick-upgrades');

  const html = resultTable(solo.world, 'army');
  assert.ok(html.includes('<details class="debrief-analytics">'), 'Deep debrief analytics wrapped in collapsible accordion');
  assert.ok(html.includes('<table>'), 'Detailed seat table remains intact inside collapsible analytics');
});

test('P1-B1..B4: Replay preserves talentMeta, prep-only extraction, retroactive set HP & full memorial/veteran import', async () => {
  const { attachReplayRecorder, createReplayPlayer } = await import('../src/sim/replay.js');
  const { serializeMatch, deserializeMatch } = await import('../src/sim/snapshot.js');
  const { BUILDINGS, UNITS } = await import('../src/config.js');

  // B2: Replay & Snapshot preserve talentMeta (ks_skymaster + sink_reroll_1) identically
  const meta = { keystone: 'ks_skymaster', unlocks: ['sink_reroll_1'] };
  const m = createMatch({
    seed: 6199, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false),
    talentMeta: meta,
  });
  const rec = attachReplayRecorder(m, { seed: 6199, map: 'standard', modeKey: 'survival', talentMeta: meta });
  for (let i = 0; i < 30; i++) m.tick();
  const snap = serializeMatch(m, { x: 20, y: 70, dist: 22, yaw: 0.45 });
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.metaBonuses?.keystone, 'ks_skymaster', 'Snapshot restores keystone');
  rec.stop();
  const rp = createReplayPlayer(rec.finalize());
  while (rp.world.tickCount < m.world.tickCount) rp.step();
  assert.equal(rp.world.survivalState.rerollsLeft, m.world.survivalState.rerollsLeft, 'Replay preserves keystone+sink rerolls');
  assert.equal(rp.world.credits.player, m.world.credits.player, 'Replay preserves keystone credit trade-off');

  // B4: Newly built defense turrets receive Chain 2pc +15% HP & newly hatched drones receive Swarm 4pc +35% HP
  applySurvivalPerk(m.world, 'player', 'perk_prism_chain');
  applySurvivalPerk(m.world, 'player', 'perk_tesla_emp');
  const yard = m.world.buildingsOf('player')[0];
  const newLaser = m.world.addBuilding('player', 'laser', yard.tx + 6, yard.ty - 4);
  assert.equal(newLaser.maxHp, Math.round(BUILDINGS.laser.hp * 1.15), 'Newly built turret gets Chain 2pc +15% HP');

  applySurvivalPerk(m.world, 'player', 'perk_drone_hatch');
  applySurvivalPerk(m.world, 'player', 'perk_auto_reinforce');
  applySurvivalPerk(m.world, 'player', 'perk_overclock_wave');
  applySurvivalPerk(m.world, 'player', 'perk_speed');
  const newDrone = m.world.addUnit('player', 'ghost', yard.x + 3, yard.y - 3);
  assert.equal(newDrone.maxHp, Math.round(UNITS.ghost.hp * 1.35), 'Newly built drone gets Swarm 4pc +35% HP');

  // B4: extractVictory blocked during active wave, succeeds in prep and emits win event
  m.survival.wavesCleared = 5;
  m.survival.phase = 'active';
  m.survival.syncState();
  assert.equal(m.world.issueCommand('player', { type: 'survivalExtract' }), false, 'Cannot cheese-extract mid-wave');
  m.survival.phase = 'prep';
  m.survival.syncState();
  m.world.events.length = 0;
  assert.equal(m.world.issueCommand('player', { type: 'survivalExtract' }), true, 'Extraction works cleanly during prep');
  assert.ok(m.world.events.some(e => e.type === 'win'), 'Extraction emits win event');

  // B3: importCommanderProfile preserves memorial unitType/missionId & veteran bio/bond/memories
  const store = makeMemoryStorage();
  saveCampaignProfile({
    doctrine: 'guardian', guardianPts: 2, ironPts: 0, completedMissions: ['first_contact'],
    veterans: [{
      type: 'cheetah', unitType: 'cheetah', name: '陆沉舟上尉', callsignZh: '陆沉舟上尉', callsignEn: 'Capt. Lu',
      bioZh: '装甲尖兵', bioEn: 'Armor spearhead', bondNameZh: '林澈', bondNameEn: 'Col. Lin',
      memories: [{ clock: '01:20', zh: '击毁敌方天启', en: 'Destroyed enemy Apoc' }],
      level: 2, xp: 300, kills: 7, tours: 2,
    }],
    memorial: [{ unitType: 'rifle', type: 'rifle', callsignZh: '顾清寒', callsignEn: 'Sgt. Gu', kills: 5, missionId: 'bridge_hold', missionName: '晨雾桥头' }],
  }, store);
  const code = exportCommanderProfile(store);
  const dst = makeMemoryStorage();
  assert.equal(importCommanderProfile(code, dst).ok, true);
  const restoredCamp = loadCampaignProfile(dst);
  assert.equal(restoredCamp.veterans[0].bioZh, '装甲尖兵');
  assert.equal(restoredCamp.veterans[0].bondNameZh, '林澈');
  assert.equal(restoredCamp.veterans[0].memories?.length, 1);
  assert.equal(restoredCamp.memorial[0].unitType, 'rifle');
  assert.equal(restoredCamp.memorial[0].missionId, 'bridge_hold');
});
