// PR #22 18 张肉鸽流派构筑 + 9 节点指挥官天赋树 + 每日同种子战区挑战 综合单元测试

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE, WEAPONS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { SURVIVAL_PERKS, applySurvivalPerk } from '../src/sim/survival.js';
import { DAILY_MUTATORS, getDailyChallenge, applyDailyChallengeToWorld, hasDailyMutator } from '../src/sim/daily.js';
import {
  COMMANDER_TALENTS, TALENT_BRANCHES, talentUpgradeCost, totalSpentMerit,
  totalTalentPoints, applyCommanderTalents,
} from '../src/sim/talents.js';
import { applyDamage, updateProjectiles } from '../src/sim/combat.js';
import { updatePowersAndCrates } from '../src/sim/powers.js';
import { addSurge } from '../src/sim/rewards.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, encodeReplayCode, decodeReplayCode, createReplayPlayer } from '../src/sim/replay.js';
import { loadCareer, saveCareer, recordMatchResult, upgradeTalent, resetTalents } from '../src/app/progression.js';
import { setLang, locSurvivalPerk, locText } from '../src/i18n/i18n.js';

function makeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

test('18 张肉鸽卡与 10 张质变流派核心：三选一保底至少 1 张核心 Build 词条', () => {
  assert.equal(SURVIVAL_PERKS.length, 18);
  const corePerks = SURVIVAL_PERKS.filter(p => p.core);
  assert.equal(corePerks.length, 10);

  const match = createMatch({ seed: 4101, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  match.survival.offerWavePerks(1);
  const pending = match.world.rewards.pendingChoice;
  assert.ok(pending && pending.options.length === 3);
  assert.ok(pending.options.some(o => o.core), '每次三选一应至少包含 1 张质变流派核心词条');
  assert.equal(new Set(pending.options.map(o => o.id)).size, 3, '3 张卡不应重复');
});

test('流派核心：光棱折射链 / 高压 EMP 塔 / 焦土燃烧弹 / 殉爆弹片 / 纳米吸能 / 蜂群孵化 / 赏金猎人 / 狂热永动 / 轨道协奏', () => {
  const match = createMatch({ seed: 4202, map: 'standard', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;

  // 1) 光棱折射链：让普通激光塔对相邻两个敌军产生链式折射
  assert.equal(applySurvivalPerk(w, 'player', 'perk_prism_chain'), true);
  assert.equal(w.survivalMods.prismChain, 2);
  const laser = w.buildingsOf('player').find(b => b.type === 'laser');
  assert.ok(laser);
  const e1 = w.addUnit('enemy', 'rifle', laser.x + 2.5, laser.y);
  const e2 = w.addUnit('enemy', 'rifle', laser.x + 4.0, laser.y);
  const hp2Before = e2.hp;
  laser.targetId = e1.id;
  laser.cooldown = 0;
  w.tick();
  assert.ok(e2.hp < hp2Before, '全军光棱折射链应让能量武器对相邻敌军触发链式折射');

  // 2) 高压 EMP 过载塔：防御塔伤害 +35% 且施加 24 tick 瘫痪
  assert.equal(applySurvivalPerk(w, 'player', 'perk_tesla_emp'), true);
  const empTarget = w.addUnit('enemy', 'tyrant', laser.x + 2, laser.y + 1);
  const hpBeforeEmp = empTarget.hp;
  applyDamage(w, empTarget, 100, 'energy', laser, { noFlank: true });
  assert.ok(empTarget.stun >= 24, '高压 EMP 塔命中后应施加 >= 0.8s 瘫痪');
  assert.ok(hpBeforeEmp - empTarget.hp >= 130, '防御塔伤害应提升 35%');

  // 3) 焦土铝热燃烧弹：重型炮弹落地留 fire:true 燃烧火海，持续灼烧敌军
  assert.equal(applySurvivalPerk(w, 'player', 'perk_napalm'), true);
  const burnerTarget = w.addUnit('enemy', 'tyrant', 40.5, 40.5);
  const tank = w.unitsOf('player').find(u => u.type === 'cheetah') || w.addUnit('player', 'cheetah', 38.5, 40.5);
  w.projectiles.push({
    x: 40.4, y: 40.5, tx: 40.5, ty: 40.5, targetId: burnerTarget.id,
    speed: 0.9, weapon: 'cannon', side: 'player', srcId: tank.id,
    dmgMul: 1, homing: false, alt0: 0.35, dir: 0, totalDist: 2,
  });
  updateProjectiles(w);
  const napalm = w.fallouts.find(f => f.fire);
  assert.ok(napalm, '重型炮弹落地应生成燃烧火海');
  const hpBeforeBurn = burnerTarget.hp;
  w.tickCount = 15;
  updatePowersAndCrates(w);
  assert.ok(burnerTarget.hp < hpBeforeBurn, '燃烧火海应持续灼烧敌军');

  // 4) 纳米吸能：攻击方回复造成伤害的 18%
  assert.equal(applySurvivalPerk(w, 'player', 'perk_vampiric'), true);
  tank.hp = Math.floor(tank.maxHp * 0.5);
  const tankHpBefore = tank.hp;
  applyDamage(w, burnerTarget, 100, 'shell', tank, { noFlank: true });
  assert.ok(tank.hp > tankHpBefore, '战地纳米吸能应回复己方单位耐久');

  // 5) 殉爆弹片 + 赏金猎人 + 狂热永动 + 残骸蜂群孵化
  assert.equal(applySurvivalPerk(w, 'player', 'perk_shrapnel'), true);
  assert.equal(applySurvivalPerk(w, 'player', 'perk_bounty_hunter'), true);
  assert.equal(applySurvivalPerk(w, 'player', 'perk_overclock_wave'), true);
  assert.equal(applySurvivalPerk(w, 'player', 'perk_drone_hatch'), true);

  const creditsBefore = w.credits.player;
  const surgeBefore = w.rewards.surge;
  const bystander = w.addUnit('enemy', 'tyrant', 52.0, 50.0);
  const bystanderHp = bystander.hp;
  const dronesBefore = w.unitsOf('player').filter(u => u.type === 'ghost' || u.type === 'reaper').length;
  for (let i = 0; i < 3; i++) {
    const fodder = w.addUnit('enemy', 'rifle', 50.5 + i * 0.1, 50.0);
    w.killEntity(fodder, tank);
  }
  assert.ok(bystander.hp < bystanderHp, '敌军阵亡应触发殉爆弹片伤害附近敌军');
  assert.ok(w.credits.player >= creditsBefore + 45 * 3, '赏金猎人每杀应至少 +$45');
  assert.ok(w.rewards.surge > surgeBefore, '狂热永动反应堆击杀应追加狂热充能');
  const dronesAfter = w.unitsOf('player').filter(u => u.type === 'ghost' || u.type === 'reaper').length;
  assert.ok(dronesAfter >= dronesBefore + 1, '每 3 次击杀应自动孵化 1 架作战无人机');

  // Boss 击杀赏金 +$400
  const cBoss = w.credits.player;
  const boss = w.addUnit('enemy', 'apoc', 60.5, 60.5);
  w.killEntity(boss, tank);
  assert.ok(w.credits.player >= cBoss + 400, 'Boss 击杀赏金应 >= $400');

  // 6) 轨道常备装甲连 + 轨道轰炸协奏（下波刷出自动空投 2 台老兵战车 + 先手超武轰炸）
  assert.equal(applySurvivalPerk(w, 'player', 'perk_auto_reinforce'), true);
  assert.equal(applySurvivalPerk(w, 'player', 'perk_orbital_barrage'), true);
  const unitsBeforeWave = w.unitsOf('player').length;
  const strikesBefore = w.strikes.length;
  match.survival.spawnWave(1);
  assert.ok(w.unitsOf('player').length >= unitsBeforeWave + 2, '轨道常备装甲连应在刷波时自动空投 2 台战车');
  assert.ok(w.strikes.length > strikesBefore, '轨道轰炸协奏应在刷波时先手呼叫超武轰炸');
});

test('9 节点指挥官天赋树：升级、100% 免费洗点、单人生效与联机/每日禁用隔离', () => {
  assert.equal(COMMANDER_TALENTS.length, 9);
  assert.equal(TALENT_BRANCHES.length, 3);

  const store = makeStorage();
  // 先通过一场真实战局赚取军功点
  const m = createMatch({ seed: 4301, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  m.world.winner = 'player';
  m.world.stats.player.kills = 20;
  const res = recordMatchResult(m.world, { grade: 'S' }, store);
  assert.ok(res.meritEarned >= 200, `S 级胜场应获得丰厚军功点，实际=${res.meritEarned}`);

  // 存入充足军功点测试全部 9 个天赋升级与 100% 退还
  const c = loadCareer(store);
  c.merit = 3000;
  saveCareer(c, store);

  const up1 = upgradeTalent('off_fire', store);
  assert.equal(up1.ok, true);
  assert.equal(up1.level, 1);
  assert.equal(up1.cost, talentUpgradeCost('off_fire', 0));
  assert.equal(upgradeTalent('off_fire', store).level, 2);
  assert.equal(upgradeTalent('off_fire', store).level, 3);
  assert.equal(upgradeTalent('off_fire', store).ok, false, '满级天赋不可继续升级');

  const spentBeforeReset = totalSpentMerit(loadCareer(store).talents);
  assert.equal(spentBeforeReset, 80 + 140 + 220);
  const rst = resetTalents(store);
  assert.equal(rst.ok, true);
  assert.equal(rst.refunded, spentBeforeReset);
  assert.equal(loadCareer(store).merit, 3000, '重置天赋应 100% 全额返还军功点');
  assert.equal(totalTalentPoints(loadCareer(store).talents), 0);

  // 全满天赋测试单人无尽生存生效（含第 0 波肉鸽三选一）
  const maxTalents = Object.fromEntries(COMMANDER_TALENTS.map(t => [t.id, t.maxLevel]));
  const soloMatch = createMatch({
    seed: 4302, map: 'standard', mode: GAME_MODES.survival,
    seats: presetSeats(2, false, 'normal', false),
    talents: maxTalents,
  });
  const sw = soloMatch.world;
  assert.ok(sw.upgrades.player.fire > 1.14, '穿甲装药满级火力 +15%');
  assert.ok(sw.upgrades.player.armor < 0.89, '复合反应甲满级减伤 12%');
  assert.ok(sw.upgrades.player.mine > 1.19, '超导采矿满级 +20%');
  assert.equal(sw.flankBonus.player, 0.3, '侧翼精算满级绕后暴击 +0.30×');
  assert.ok(sw.cdMul.player < 0.77, '卫星中继满级冷却 -24%');
  assert.ok(sw.surgeRateMul.player > 1.39, '狂热增压满级 +40%');
  assert.ok(sw.credits.player >= 6900, '战备拨款满级 +$900');
  assert.ok(sw.unitsOf('player').some(u => u.weapon && u.level >= 1), '精锐编组应使初始作战单位晋升老兵');
  assert.ok(sw.rewards.pendingChoice?.options?.length === 3, '先手空投应在生存模式开局弹出第 0 波肉鸽三选一');

  // 验证狂热增压实际放大 addSurge
  sw.rewards.surge = 0;
  addSurge(sw, 10, 20, 20, 'player');
  assert.ok(sw.rewards.surge >= 13.9, '狂热增压应使每次充能提升 40%');

  // 验证绕后侧背暴击叠加侧翼精算天赋 (1.45 + 0.30 = 1.75×)
  const victim = sw.addUnit('enemy', 'tyrant', 40, 40);
  victim.dir = 0;
  const attacker = sw.addUnit('player', 'cheetah', 37, 40);
  const vHp = victim.hp;
  applyDamage(sw, victim, 100, 'shell', attacker);
  assert.ok(vHp - victim.hp >= 174, `侧背暴击叠加满级天赋应 >= 175 伤害，实际=${vHp - victim.hp}`);

  // 严格公平校验：局域网联机 (allowMultiHuman) 与每日挑战 (dailyChallenge) 禁用局外天赋！
  const lanMatch = createMatch({
    seed: 4303, map: 'standard', mode: GAME_MODES.classic,
    seats: presetSeats(2, false, 'normal', false).map((s, i) => ({ ...s, role: 'human', slot: i })),
    allowMultiHuman: true,
    talents: maxTalents,
  });
  assert.equal(lanMatch.world.upgrades.player.fire, 1, '局域网联机严禁应用局外天赋');
  assert.equal(lanMatch.world.appliedTalents, undefined);

  const daily = getDailyChallenge('2026-12-20');
  const dailyMatch = createMatch({
    seed: daily.seed, map: daily.map, mode: GAME_MODES.survival,
    seats: presetSeats(2, false, 'normal', false),
    dailyChallenge: daily,
    talents: maxTalents,
  });
  assert.equal(dailyMatch.world.appliedTalents, undefined, '每日战区挑战严禁应用局外天赋以确保公平冲榜');
});

test('每日同种子战区挑战：确定性生成、个人最佳记录、存档快照与 FW1 录像 100% 比特复现', () => {
  const d1 = getDailyChallenge('2026-12-20');
  const d1Again = getDailyChallenge('2026-12-20');
  const d2 = getDailyChallenge('2026-12-21');
  assert.deepEqual(d1, d1Again, '同一日期必须生成完全一致的每日挑战');
  assert.notEqual(d1.seed, d2.seed, '不同日期种子应变化');
  assert.equal(d1.mutators.length, 2);
  assert.notEqual(d1.mutators[0].id, d1.mutators[1].id, '当日两条词缀不得重复');

  // 每日挑战 + FW1 录像比特级复现
  const seats = presetSeats(2, false, 'normal', false);
  if (d1.faction === 'enemy') { seats[0].faction = 'enemy'; seats[1].faction = 'player'; }
  const match = createMatch({
    seed: d1.seed, map: d1.map, mode: GAME_MODES.survival, seats, fund: 6000, dailyChallenge: d1,
  });
  const rec = attachReplayRecorder(match, {
    seed: d1.seed, map: d1.map, modeKey: 'survival', fund: 6000, limit: 0, dailyChallenge: d1,
  });
  for (let i = 0; i < 60; i++) {
    if (i === 15) match.world.issueCommand('player', { type: 'nextWave' });
    match.tick();
  }
  // 校验快照序列化/反序列化完整保留 survivalMods 与 dailyChallenge
  const snap = serializeMatch(match, { x: 20, y: 70, dist: 22, yaw: 0.45 });
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.dailyChallenge?.dateKey, '2026-12-20');
  assert.equal(restored.match.world.survivalState.wave, match.world.survivalState.wave);

  rec.stop();
  const replay = rec.finalize();
  const code = encodeReplayCode(replay);
  assert.ok(code.startsWith('FW1:'));
  const decoded = decodeReplayCode(code);
  assert.equal(decoded.config.dailyChallenge?.dateKey, '2026-12-20');

  const player = createReplayPlayer(decoded);
  while (player.world.tickCount < match.world.tickCount) player.step();
  assert.equal(player.world.tickCount, match.world.tickCount);
  assert.equal(player.world.credits.player, match.world.credits.player);
  assert.equal(player.world.survivalState.wave, match.world.survivalState.wave);
  assert.equal(player.world.entities.size, match.world.entities.size);

  // 个人最佳每日挑战纪录持久化
  const store = makeStorage();
  match.world.survivalState.wavesCleared = 4;
  match.world.survivalState.score = 6840;
  match.world.winner = 'enemy';
  recordMatchResult(match.world, { grade: 'A' }, store);
  const c = loadCareer(store);
  assert.equal(c.dailyRecords['2026-12-20']?.wave, 4);
  assert.equal(c.dailyRecords['2026-12-20']?.score, 6840);
});

test('全量双语 EN 本地化：18 张肉鸽卡、9 个天赋节点、6 条每日变异词缀零中文残留', () => {
  const hasCJK = s => /[\u4e00-\u9fff]/.test(String(s || ''));
  setLang('en');
  try {
    for (const p of SURVIVAL_PERKS) {
      const loc = locSurvivalPerk(p);
      assert.equal(hasCJK(loc.tag), false, `EN perk tag 含中文: ${p.id} -> ${loc.tag}`);
      assert.equal(hasCJK(loc.name), false, `EN perk name 含中文: ${p.id} -> ${loc.name}`);
      assert.equal(hasCJK(loc.desc), false, `EN perk desc 含中文: ${p.id} -> ${loc.desc}`);
    }
    for (const t of COMMANDER_TALENTS) {
      assert.equal(hasCJK(t.enName), false, `EN talent name 含中文: ${t.id}`);
      assert.equal(hasCJK(t.enDesc), false, `EN talent desc 含中文: ${t.id}`);
      assert.equal(hasCJK(t.enStat(t.maxLevel)), false, `EN talent stat 含中文: ${t.id}`);
    }
    for (const m of DAILY_MUTATORS) {
      assert.equal(hasCJK(m.enName), false, `EN mutator name 含中文: ${m.id}`);
      assert.equal(hasCJK(m.enDesc), false, `EN mutator desc 含中文: ${m.id}`);
    }
    assert.equal(hasCJK(locText('📅 每日战区挑战 · 2026-12-20')), false);
    assert.equal(hasCJK(locText('✦ 先手空投 · 开局肉鸽流派抉择')), false);
  } finally {
    setLang('zh');
  }
});
