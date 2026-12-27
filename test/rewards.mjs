import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { COMBO_WINDOW, SURGE_MAX, addSurge, offerTacticalChoice } from '../src/sim/rewards.js';
import { loadCareer, recordMatchResult } from '../src/app/progression.js';

function memStorage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
}

test('PR15 连杀递进悬赏、战术狂热爆发（Surge）与窗口重置', () => {
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  const killer = w.addUnit('player', 'titan', 24, 70);
  killer.hp = killer.maxHp * 0.5;
  killer.shield = 0;

  const creditsStart = w.credits.player;
  // 连续 5 次击杀：2杀+$120, 3杀+$240, 4杀+$400, 5杀+$600 = +$1,360
  for (let i = 0; i < 5; i++) {
    const foe = w.addUnit('enemy', 'tyrant', 30 + i, 70);
    w.killEntity(foe, killer);
  }
  assert.equal(w.rewards.streak.count, 5);
  assert.equal(w.rewards.streak.best, 5);
  assert.equal(w.credits.player - creditsStart, 120 + 240 + 400 + 600);
  assert.ok(w.events.some(e => e.type === 'combo' && e.count === 5 && e.label === '钢铁洪流'));

  // 超过连杀窗口后自动归零
  w.tickCount += COMBO_WINDOW + 2;
  w.tick();
  assert.equal(w.rewards.streak.count, 0);

  // 未满 100% 拒绝激活狂热；补满至 100% 后可激活全军超频 + 急救 + $400
  w.rewards.surge = 60;
  assert.equal(w.issueCommand('player', { type: 'surge' }), false);
  addSurge(w, 50);
  assert.equal(w.rewards.surge, SURGE_MAX);
  assert.ok(w.events.some(e => e.type === 'surgeReady'));

  const beforeSurgeCredits = w.credits.player;
  assert.equal(w.issueCommand('player', { type: 'surge' }), true);
  assert.equal(w.rewards.surge, 0);
  assert.equal(w.credits.player, beforeSurgeCredits + 400);
  assert.ok(killer.overclock >= 10 * TICK_RATE, '战术狂热应赋予全军 10 秒超频');
  assert.ok(killer.hp > killer.maxHp * 0.65 && killer.shield === killer.maxShield, '战术狂热应急救并回满护盾');
  assert.ok(w.events.some(e => e.type === 'surge'));
});

test('PR15 战中互动三选一（轨道空投精锐 / 超频急救 / 冷却跃迁）与 10 杀里程碑触发', () => {
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  const killer = w.addUnit('player', 'titan', 24, 70);
  for (let i = 0; i < 10; i++) {
    const foe = w.addUnit('enemy', 'rifle', 30 + (i % 4), 70 + Math.floor(i / 4));
    w.killEntity(foe, killer);
  }
  assert.ok(w.rewards.pendingChoice, '经典模式达成 10 杀应自动弹出战术三选一');
  const unitsBefore = w.unitsOf('player').length;
  assert.equal(w.issueCommand('player', { type: 'pickChoice', id: 'drop_elite' }), true);
  assert.equal(w.rewards.pendingChoice, null);
  assert.equal(w.unitsOf('player').length, unitsBefore + 2, '轨道增援应空投 2 台老兵单位');

  // 验证另外两项抉择（超频急救 + 冷却缩减）
  offerTacticalChoice(w, '测试', '测试');
  const credBefore = w.credits.player;
  assert.equal(w.issueCommand('player', { type: 'pickChoice', id: 'surge_ammo' }), true);
  assert.equal(w.credits.player, credBefore + 1000);

  offerTacticalChoice(w, '测试2', '测试2');
  w.powerCd.player.scan = 1000;
  w.superCd.player = 1000;
  assert.equal(w.issueCommand('player', { type: 'pickChoice', id: 'tech_rush' }), true);
  assert.equal(w.powerCd.player.scan, 400, '科技跃迁应缩减 60% 支援冷却');
  assert.equal(w.superCd.player, 400, '科技跃迁应缩减 60% 超武冷却');
});

test('PR15 三幕剧情战役进阶：支线悬赏、反派伏兵、电网瘫痪、互动抉择与 Boss 反扑', () => {
  // 第 I 幕：支线占领补给站 + 东桥伏兵 + 雷暴抉择 + 基地半血近卫天启反扑
  const act1 = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  const w1 = act1.world;
  w1.addBuilding('player', 'outpost', 40, 70);
  w1.tickCount = 18 * TICK_RATE;
  act1.campaign.tick();
  assert.equal(w1.campaignState.bonus.done, true, '占领补给站应达成第 I 幕支线悬赏');
  assert.ok(w1.events.some(e => e.type === 'eva' && e.speaker === 'enemy'), '18s 应触发沃尔科夫东桥嘲讽');

  w1.stats.player.kills = 4;
  act1.campaign.tick();
  assert.equal(w1.campaignState.stage, 2);
  assert.ok(w1.rewards.pendingChoice, '第 I 幕高潮应弹出互动战术三选一');

  const eYard1 = w1.buildingsOf('enemy').find(b => b.type === 'yard');
  eYard1.hp = eYard1.maxHp * 0.4;
  act1.campaign.tick();
  assert.equal(w1.campaignState.stage, 3, '敌方主基地半血以下应进入第 3 阶段 Boss 反扑');
  assert.ok(w1.unitsOf('enemy').some(u => u.type === 'apoc'), '近卫反扑应空投敌方老兵天启');

  // 第 II 幕：炸毁首座核电站 → 瘫痪全部磁暴线圈 6s + 3 分钟闪电支线奖金
  const act2 = createMatch({ seed: 4412, map: 'maze', mode: GAME_MODES.campaign, mission: 'obsidian_core' });
  const w2 = act2.world;
  const np = w2.buildingsOf('enemy').find(b => b.type === 'npower');
  assert.ok(np);
  w2.killEntity(np, null);
  w2.tickCount = 60 * TICK_RATE;
  act2.campaign.tick();
  assert.equal(w2.campaignState.bonus.done, true, '3 分钟内破核应达成闪电支线悬赏');
  const teslas = w2.buildingsOf('enemy').filter(b => b.type === 'tesla');
  assert.ok(teslas.length > 0 && teslas.every(b => b.stun >= 5 * TICK_RATE), '核电殉爆应瘫痪敌方全部磁暴线圈');

  // 第 III 幕：击坠旗舰触发支线缩减离子炮冷却 + 破晓王牌泰坦与三选一
  const act3 = createMatch({ seed: 8821, map: 'plains', mode: GAME_MODES.campaign, mission: 'orbital_endgame' });
  const w3 = act3.world;
  w3.superCd.player = 40 * TICK_RATE;
  const kirov = w3.unitsOf('enemy').find(u => u.type === 'kirov');
  w3.killEntity(kirov, null);
  w3.tickCount = 30 * TICK_RATE;
  act3.campaign.tick();
  assert.equal(w3.campaignState.bonus.done, true);
  assert.ok(w3.superCd.player <= 15 * TICK_RATE, '击坠旗舰应立即缩减离子炮 25s 冷却');
  assert.ok(w3.rewards.pendingChoice, '破晓总攻应弹出终局三选一');
});

test('PR15 持久化生涯进度、三幕最高评级保留与 7 枚成就勋章解锁', () => {
  const store = memStorage();
  const makeWin = (missionId, grade, combo = 1) => {
    const { world } = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: missionId });
    world.winner = 'player';
    world.rewards.streak.best = combo;
    const t = world.addUnit('player', 'cheetah', 22, 70);
    world.addXp(t, 700);
    return recordMatchResult(world, { grade }, store);
  };

  const r1 = makeWin('bridge_hold', 'B', 5);
  assert.equal(r1.career.missionRanks.bridge_hold, 'B');
  assert.ok(r1.newlyUnlocked.some(m => m.id === 'first_win'));
  assert.ok(r1.newlyUnlocked.some(m => m.id === 'combo_king'));
  assert.ok(r1.newlyUnlocked.some(m => m.id === 'act1_clear'));
  assert.ok(r1.newlyUnlocked.some(m => m.id === 'ace_rank'));

  // 同幕刷到 S 级应覆盖 B，之后再刷 A 级应保留历史最高 S
  const r1s = makeWin('bridge_hold', 'S', 2);
  assert.equal(r1s.career.missionRanks.bridge_hold, 'S');
  assert.ok(r1s.newlyUnlocked.some(m => m.id === 's_legend'));
  const r1a = makeWin('bridge_hold', 'A', 2);
  assert.equal(r1a.career.missionRanks.bridge_hold, 'S', '高评级 S 不应被较低的 A 覆盖');

  makeWin('obsidian_core', 'A', 3);
  const r3 = makeWin('orbital_endgame', 'S', 4);
  assert.ok(r3.newlyUnlocked.some(m => m.id === 'campaign_all'), '三幕全通应解锁终极未来统帅勋章');
  const reloaded = loadCareer(store);
  assert.equal(reloaded.medals.length, 7, '全部 7 枚勋章应持久化保存');
});
