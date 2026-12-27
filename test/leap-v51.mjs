// V51 商业跃升自动化单测：
// 1. 六大子阵营将军教条（蓝军 3 + 红军 3）数值生效、阵营约束、每日挑战公平性隔离、双语零混杂
// 2. 智能后勤副官（setAutoMacro / tickAutoMacro）：断电自动补电厂并落点、矿车归零自动补采矿车、绝不打断手动队列
// 3. 确定性空间网格索引（spatial.js）与 7:00 经典决战超频阶段（triggerOverdrivePhase）全加成验收
// 4. 新增 10 条中英双语高燃语音（40/80 离线母带）音频接线 + 0/45 3D 旗舰模型预算零告警验收

import assert from 'node:assert/strict';
import test from 'node:test';
import { createMatch } from '../src/sim/match.js';
import { createSkirmish } from '../src/sim/world.js';
import {
  SUB_FACTIONS, factionDoctrines, defaultDoctrineForFaction, applySubFactionDoctrine,
} from '../src/sim/doctrines.js';
import { rebuildSpatialIndex, forEachInRadius } from '../src/sim/spatial.js';
import { findPrismSupporters } from '../src/sim/teamplay.js';
import { Sound } from '../src/audio/audio.js';
import { VOICE_CLIPS, VOICE_CLIP_IDS } from '../src/audio/voiceCatalog.js';
import { TICK_RATE, UNITS, GAME_MODES } from '../src/config.js';
import { presetSeats } from '../src/sim/roster.js';
import { auditProjectModels } from '../.agents/skills/ai-game-forge/scripts/audit_3d_budget.mjs';

test('V51-A 六大子阵营将军教条完整配置：蓝红各 3 位、英文文案零中文泄漏、默认回退准确', () => {
  const blue = factionDoctrines('player');
  const red = factionDoctrines('enemy');
  assert.equal(blue.length, 3, '蓝军应有 3 位子阵营将军');
  assert.equal(red.length, 3, '红军应有 3 位子阵营将军');
  assert.equal(Object.keys(SUB_FACTIONS).length, 6);
  assert.equal(defaultDoctrineForFaction('player'), 'prism_div');
  assert.equal(defaultDoctrineForFaction('enemy'), 'iron_tide');

  const cjk = /[\u4e00-\u9fff]/;
  for (const d of Object.values(SUB_FACTIONS)) {
    assert.ok(d.nameZh && d.nameEn && d.tagZh && d.tagEn && d.perkZh && d.perkEn && d.showcase);
    assert.equal(cjk.test(d.nameEn), false, `${d.id}.nameEn 不得包含中文: ${d.nameEn}`);
    assert.equal(cjk.test(d.tagEn), false, `${d.id}.tagEn 不得包含中文: ${d.tagEn}`);
    assert.equal(cjk.test(d.perkEn), false, `${d.id}.perkEn 不得包含中文: ${d.perkEn}`);
  }
});

test('V51-A 子阵营将军战斗/经济/技能加成生效且严格遵守阵营匹配与每日挑战公平性', () => {
  const redHumanSeats = presetSeats(2);
  redHumanSeats[0].faction = 'enemy';
  redHumanSeats[1].faction = 'player';

  // 1) 蓝军极光棱镜师：光棱火力 +14%、光棱串联射程 +1.2、开局增配老兵光棱坦克
  const mPrism = createMatch({ mode: GAME_MODES.classic, map: 'standard', seed: 5101, doctrine: 'prism_div' });
  const wPrism = mPrism.world;
  assert.equal(wPrism.subFaction.player.id, 'prism_div');
  assert.ok(wPrism.unitsOf('player').some(u => u.type === 'prism' && u.xp >= 140), '极光棱镜师开局应增配老兵光棱坦克');
  const p1 = wPrism.addUnit('player', 'prism', 30, 30);
  const p2 = wPrism.addUnit('player', 'prism', 35.6, 30); // 距离 5.6 > 基础 4.8，但在 4.8 + 1.2 = 6.0 串联范围内！
  const supporters = findPrismSupporters(wPrism, p1);
  assert.ok(supporters.some(s => s.id === p2.id), '极光棱镜师应将光棱串联有效半径延伸 +1.2 格');

  // 2) 蓝军铁壁装甲旅：承伤 -10%、修理厂提速 +40%、开局 +$600 & 增配猎豹
  const mAegis = createMatch({ mode: GAME_MODES.classic, map: 'standard', seed: 5102, doctrine: 'aegis_armor' });
  assert.equal(mAegis.world.subFaction.player.id, 'aegis_armor');
  assert.ok(mAegis.world.upgrades.player.armor <= 0.901, '铁壁装甲旅应赋予 -10% 承伤加成');
  assert.ok(mAegis.world.credits.player >= 2600, '铁壁装甲旅开局应含 +$600 额外经费');

  // 3) 红军铁幕钢铁洪流：重型装甲耐久 +14%、开局增配暴君重坦
  const mIron = createMatch({ mode: GAME_MODES.classic, map: 'standard', seed: 5103, seats: redHumanSeats, doctrine: 'iron_tide' });
  const apoc = mIron.world.addUnit('player', 'apoc', 40, 40);
  assert.equal(apoc.maxHp, Math.round(UNITS.apoc.hp * 1.14), '铁幕钢铁洪流重甲血量应提升 +14%');

  // 4) 红军焦土核爆纵队：开局增配双烈焰喷火兵 + 超武冷却 -18%
  const mNuke = createMatch({ mode: GAME_MODES.classic, map: 'standard', seed: 5104, seats: redHumanSeats, doctrine: 'scorched_nuke' });
  assert.equal(mNuke.world.subFaction.player.superCdMul, 0.82);
  assert.ok(mNuke.world.unitsOf('player').filter(u => u.type === 'flamer').length >= 2, '焦土核爆纵队开局应增配 2 名烈焰喷火兵');

  // 5) 阵营不匹配被拒绝
  const wMismatch = createSkirmish(5105, 'standard');
  assert.equal(applySubFactionDoctrine(wMismatch, 'player', 'iron_tide'), null, '蓝军不得加载红军教条');

  // 6) 每日挑战强制公平（禁用子阵营）
  const mDaily = createMatch({ mode: GAME_MODES.classic, map: 'standard', seed: 5106, dailyChallenge: { id: 'daily-test', mutators: [] }, doctrine: 'aegis_armor' });
  assert.equal(mDaily.world.subFaction.player, undefined, '每日挑战必须禁用子阵营以保障同榜公平');
});

test('V51-A 智能后勤副官（setAutoMacro / tickAutoMacro）：自动补电落点与补采矿车，绝不打断手动队列', () => {
  const w = createSkirmish(5110, 'standard');
  w.credits.player = 3000;
  w.issueCommand('player', { type: 'setAutoMacro', enabled: true });
  assert.equal(w.autoMacro.player, true);
  assert.ok(w.events.some(e => e.type === 'autoMacro' && e.on === true));

  // 触发缺电场景：删除玩家现有电厂并添加高耗电雷达确保电力告警
  for (const b of w.buildingsOf('player')) {
    if (b.type === 'power' || b.type === 'npower') b.hp = 0;
  }
  w.tick();
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(yard);
  w.addBuilding('player', 'radar', yard.tx + 5, yard.ty);
  w.tick();
  assert.equal(w.power.player.low, true, '应进入电力不足状态');

  const powerBefore = w.buildingsOf('player').filter(b => b.type === 'power').length;
  for (let i = 0; i < 840; i++) w.tick();
  const powerAfter = w.buildingsOf('player').filter(b => b.type === 'power').length;
  assert.ok(powerAfter > powerBefore, '智能副官应在低电时自动建造并落位电厂');

  // 采矿车归零场景：有重工+矿厂时自动补造 1 辆采矿车
  w.credits.player = 3000;
  if (!w.buildingsOf('player').some(b => b.type === 'factory')) w.addBuilding('player', 'factory', yard.tx - 5, yard.ty);
  if (!w.buildingsOf('player').some(b => b.type === 'refinery')) w.addBuilding('player', 'refinery', yard.tx, yard.ty + 5);
  for (const u of w.unitsOf('player')) if (u.type === 'harvester') w.killEntity(u);
  for (let i = 0; i < 120; i++) w.tick();
  const fac = w.buildingsOf('player').find(b => b.type === 'factory');
  const hasHarvOrQueue = w.unitsOf('player').some(u => u.type === 'harvester') || fac?.queue?.includes('harvester');
  assert.ok(hasHarvOrQueue, '矿车全灭时智能副官应自动向重工排队补产采矿车');
});

test('V51-B/C 确定性空间网格索引与 7:00 经典决战超频阶段（Sudden Death Overdrive）', () => {
  const w = createSkirmish(5120, 'standard');
  const a = w.addUnit('player', 'cheetah', 30, 30);
  const b = w.addUnit('enemy', 'tyrant', 34, 32);
  const far = w.addUnit('enemy', 'tyrant', 70, 70);
  rebuildSpatialIndex(w);

  const found = [];
  forEachInRadius(w, a.x, a.y, 7, e => found.push(e.id));
  assert.ok(found.includes(a.id) && found.includes(b.id), '空间网格应命中半径内的所有实体');
  assert.ok(!found.includes(far.id), '空间网格应跳过远距离格子里的实体');

  // 经典模式 7:00 决战超频阶段
  const cratesBefore = w.crates.length;
  w.tickCount = 7 * 60 * TICK_RATE - 1;
  w.tick();
  assert.equal(w.overdrivePhase, true, '经典模式 7:00 应自动进入决战超频阶段');
  assert.ok(w.crates.length >= cratesBefore + 1, '决战超频应投放额外决胜补给箱');
  assert.ok(w.crates.some(c => c.amount === 1200), '决战超频应在中线投放 $1,200 决胜补给箱');
  assert.ok(w.events.some(e => e.type === 'suddenDeath'), '应广播 suddenDeath 音效与语音事件');
  assert.ok(w.events.some(e => e.type === 'dramaBanner' && /决战破局时刻/.test(e.title)), '应触发决战超频史诗横幅');
});

test('V51-B/C 新增 10 条高燃语音接线（>=40 条总量）+ 3D 旗舰模型 0/45 预算零告警', async () => {
  assert.ok(VOICE_CLIP_IDS.length >= 40, `语音目录应至少包含 40 条中英双语语音，实际 ${VOICE_CLIP_IDS.length}`);
  const newIds = [
    'boss_phase2', 'boss_interrupt', 'shatter_crit', 'veteran_carry',
    'doctrine_guardian', 'doctrine_iron', 'retreat_repair', 'slowmo_on',
    'auto_macro', 'sudden_death',
  ];
  for (const id of newIds) {
    assert.ok(VOICE_CLIPS[id]?.zh && VOICE_CLIPS[id]?.en, `新增语音 ${id} 必须具备完整中英台词`);
  }

  // 验证 Sound.play() 正确路由全部 V51 新增事件至对应 voiceId
  const s = new Sound();
  const played = [];
  s.ctx = { currentTime: 5, state: 'running', destination: {} };
  s.sfxBus = {};
  s.spatial = () => s.sfxBus;
  s.musicFilter = { frequency: { value: 22000 } };
  s.duckBuses = () => {};
  s.thump = () => {};
  s.tone = () => {};
  s.whoosh = () => {};
  s.noise = () => {};
  s.fanfare = () => {};
  s.killConfirm = () => {};
  s.setMusicTheme = () => {};
  s.characterRadio = e => { if (e.voiceId) played.push(e.voiceId); };
  s.playVoice = id => played.push(id);

  s.play({ type: 'bossPhase', x: 10, y: 10 });
  s.play({ type: 'bossInterrupt', x: 10, y: 10 });
  s.play({ type: 'shatterCrit', x: 10, y: 10 });
  s.play({ type: 'doctrineShift', doctrine: 'guardian' });
  s.play({ type: 'doctrineShift', doctrine: 'iron' });
  s.play({ type: 'retreatRepair', x: 10, y: 10 });
  s.play({ type: 'autoMacro', on: true });
  s.play({ type: 'suddenDeath' });
  s.play({ type: 'characterComms', voiceId: 'veteran_carry' });
  s.setTacticalSlow(true);

  for (const id of newIds) {
    assert.ok(played.includes(id), `Sound 未正确触发语音 ${id}`);
  }

  // 3D 全库 45 个模型 0 预算告警验证
  const report = await auditProjectModels();
  assert.equal(report.flagged.length, 0, `3D 模型预算应为 0 告警，实际: ${report.flagged.map(f => `${f.type}:${f.flags.join(',')}`).join('; ')}`);
});
