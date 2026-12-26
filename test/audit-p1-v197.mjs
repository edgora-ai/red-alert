import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { computeTurningPointRewindTick } from '../src/render/scoreboard.js';
import { presetSeats } from '../src/sim/roster.js';
import { issuePing } from '../src/sim/teamplay.js';

test('V197-1: 模拟层确定性初始化/推进天象与雷暴超频，渲染层零反向改写模拟态', () => {
  const river = createMatch({ seed: 19701, map: 'river', mode: GAME_MODES.classic });
  assert.equal(river.world.weather, 'mist', '河谷图在纯模拟层即默认晨雾');

  const arctic = createMatch({ seed: 19702, map: 'arctic', mode: GAME_MODES.classic });
  assert.equal(arctic.world.weather, 'snow', '雪原图在纯模拟层即默认飘雪');

  const camp = createMatch({ seed: 19703, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  assert.equal(camp.world.weather, 'mist', '第 I 幕战役开局即同步模拟层天气');

  // 验证雷雨天气下模拟层确定性雷暴充能可复现且双实例严格一致
  const m1 = createMatch({ seed: 19709, map: 'standard', mode: GAME_MODES.classic });
  const m2 = createMatch({ seed: 19709, map: 'standard', mode: GAME_MODES.classic });
  for (const m of [m1, m2]) {
    m.world.weather = 'rain';
    m.world.addUnit('enemy', 'volkov', 48.5, 48.5);
  }
  let chargedTick = -1;
  for (let i = 0; i < 1500; i++) {
    m1.world.tick();
    m2.world.tick();
    const v1 = m1.world.unitsOf('enemy').find(u => u.type === 'volkov');
    const v2 = m2.world.unitsOf('enemy').find(u => u.type === 'volkov');
    assert.equal(v1?.overclock || 0, v2?.overclock || 0, `tick ${i} 确定性雷暴充能双实例完全一致`);
    if ((v1?.overclock || 0) > 0 && chargedTick < 0) chargedTick = i;
  }
  assert.ok(chargedTick >= 0, '模拟层暴雨期间应对磁暴单位触发确定性雷暴超频');

  // 静态断言：renderer.js 与 scenicWorld.js 不再反向改写模拟层天气或触发模拟层雷击
  const rendererSrc = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const scenicSrc = fs.readFileSync(new URL('../src/render/scenicWorld.js', import.meta.url), 'utf8');
  assert.ok(!rendererSrc.includes('w.weather = this.scenic.weather'), 'renderer.js 严禁反向覆盖 w.weather');
  assert.ok(!scenicSrc.includes('onWorldLightning('), 'scenicWorld.js 严禁从 rAF 随机数调用 onWorldLightning');
});

test('V197-2: snapshot 完整往返保留 AI 性格/冷却、经济/核爆告警、战术信号、断电精确剩余帧并清空幽灵加成', () => {
  const seats = presetSeats(2, false, 'hard', false);
  seats[1].personality = 'guerrilla';
  seats[1].name = 'ShadowViper';
  const match = createMatch({
    seed: 19712, map: 'standard', mode: GAME_MODES.classic, seats,
    campaignProfile: null,
  });
  const w = match.world;
  const ai = match.commanders[0];
  assert.equal(ai.personality.id, 'guerrilla');

  // 写入各项待持久化状态
  ai.escortN = 3;
  ai.garrisonCd = 4;
  ai.smokeCheckCd = 7;
  ai.harvEvadeCd = 11;
  ai.baseRepairCd = 6;
  ai.saboteurCd = 5;
  ai.transportSaveCd = 7;
  ai.lastTauntTick = 320;
  ai._ackedPingId = 9;
  ai._handledStealthTick = 210;

  w.lastMineTick = { player: 420, enemy: 390 };
  w.strikeAlarm = { x: 24, y: 72, ttl: 88, kind: 'nuke' };
  w.powerSabotage = { enemy: 175 };
  w.lastStealthAlert = { enemy: { x: 30, y: 40, tick: 210 } };
  w._bossAlerted = new Set(['apoc', 'kirov']);
  w._rivalAnnounced = true;
  w._rivalIntroSent = true;
  w._onboardBonusClaimed = true;
  w.xpBonusMul = null;
  w.flankBonus = null;
  issuePing(w, 'player', 'attack', 50, 50);

  const snap = serializeMatch(match);
  assert.equal(snap.xpBonusMul, null);
  assert.equal(snap.flankBonus, null);
  const restored = deserializeMatch(snap);
  assert.ok(restored?.match, 'snapshot 应成功反序列化');

  const rw = restored.match.world;
  const rai = restored.match.commanders[0];
  assert.equal(rai.personality.id, 'guerrilla', 'AI 指挥官性格应完整恢复为对应配置对象');
  assert.equal(typeof rai.personality.callsignEn, 'string', 'AI personality 须为完整对象而非裸字符串');
  assert.equal(rw.sides.enemy.name, 'ShadowViper', '席位名称应保留');
  assert.equal(rai.escortN, 3);
  assert.equal(rai.garrisonCd, 4);
  assert.equal(rai.smokeCheckCd, 7);
  assert.equal(rai.harvEvadeCd, 11);
  assert.equal(rai.baseRepairCd, 6);
  assert.equal(rai.saboteurCd, 5);
  assert.equal(rai.transportSaveCd, 7);
  assert.equal(rai.lastTauntTick, 320);
  assert.equal(rai._ackedPingId, 9);
  assert.equal(rai._handledStealthTick, 210);

  assert.equal(rw.lastMineTick?.player, 420);
  assert.equal(rw.strikeAlarm?.ttl, 88);
  assert.equal(rw.strikeAlarm?.kind, 'nuke');
  assert.equal(rw.powerSabotage?.enemy, 175, '读档重算电力不得扣除 1 tick 断电倒计时');
  assert.equal(rw.power.enemy.low, true, '读档后敌方应立即处于断电状态');
  assert.equal(rw.pings.length, 1);
  assert.equal(rw._nextPingId, w._nextPingId);
  assert.equal(rw.lastStealthAlert?.enemy?.tick, 210);
  assert.ok(rw._bossAlerted.has('apoc') && rw._bossAlerted.has('kirov'));
  assert.equal(rw._rivalAnnounced, true);
  assert.equal(rw._rivalIntroSent, true);
  assert.equal(rw._onboardBonusClaimed, true);
  assert.equal(rw.xpBonusMul, null, '缺失 xpBonusMul 时不得残留幽灵加成');
  assert.equal(rw.flankBonus, null, '缺失 flankBonus 时不得残留幽灵加成');

  // 战役 volkovMemoryPlan 往返验证
  const campMatch = createMatch({
    seed: 19715, map: 'river', mode: GAME_MODES.campaign, mission: 'obsidian_core',
    campaignProfile: { doctrine: 'iron', guardianPts: 0, ironPts: 2, completedMissions: ['bridge_hold'], choices: [], veterans: [], memorial: [] },
  });
  campMatch.campaign.volkovMemoryPlan = { counterUnit: 'apoc', titleZh: '测试记忆', lineZh: '测试' };
  const campRestored = deserializeMatch(serializeMatch(campMatch));
  assert.deepEqual(campRestored.match.campaign.volkovMemoryPlan, campMatch.campaign.volkovMemoryPlan, '战役 volkovMemoryPlan 应完整往返');
});

test('V197-3: computeTurningPointRewindTick 在真实 World 实例中按数字 seat.team 命中真实转折点', () => {
  const match = createMatch({ seed: 19720, map: 'plains', mode: GAME_MODES.classic });
  const w = match.world;
  // 真实 World 的 world.teams 为 ['player', 'enemy'] 字符串，而 recordTimelineSample 以数字 team (1/2) 为键
  assert.equal(typeof w.teamOf('player'), 'string');
  assert.equal(typeof w.sides.player.team, 'number');

  w.tickCount = 120 * TICK_RATE;
  w.timeline = [
    { t: 0, teams: { 1: { army: 1500, mined: 0, kills: 0 }, 2: { army: 1500, mined: 0, kills: 0 } } },
    { t: 30, teams: { 1: { army: 2100, mined: 1000, kills: 300 }, 2: { army: 2050, mined: 950, kills: 250 } } },
    { t: 60, teams: { 1: { army: 2600, mined: 2200, kills: 700 }, 2: { army: 2500, mined: 2100, kills: 650 } } },
    // t=90s 发生巨大战局逆转（不是默认 55% 中点 66s！）
    { t: 90, teams: { 1: { army: 400, mined: 2500, kills: 800 }, 2: { army: 4600, mined: 3400, kills: 3100 } } },
    { t: 120, teams: { 1: { army: 0, mined: 2600, kills: 800 }, 2: { army: 4800, mined: 4100, kills: 3600 } } },
  ];

  const info = computeTurningPointRewindTick(w, { endTick: 120 * TICK_RATE }, 10);
  assert.ok(info, '真实 World 应算出转折点回溯信息');
  assert.equal(info.source, 'turningPoint', '必须命中真实 turningPoint 而非回退 midpoint');
  assert.equal(info.turnSec, 90, '应精准定位 t=90s 的真实转折点');
  assert.equal(info.tick, 80 * TICK_RATE, '应回溯到转折点前 10s（80s）');
  assert.equal(info.clock, '01:20');
});
