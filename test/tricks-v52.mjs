// V52 红警灵魂骚套路与上瘾小巧思自动化单测：
// 1. 工程师破门劫车（EMP 瘫痪 / 残血重甲 / 敌方矿车直接策反，满血未瘫痪被拒）
// 2. 敌营渗透三连彩蛋（占敌矿厂窃库 25% / 占电厂令敌全基地短路断电 8s / 占兵营重工窃取 3 次天生 Lv1 老兵蓝图）
// 3. GLA 式战地废料吞噬改装（地面战车碾压残骸返现 + 回血 + 叠加 Lv1/Lv2 火力射速改装）
// 4. 英雄高压超频充能防御塔（沃尔科夫充能磁暴线圈 / 凌霄充能激光塔：断电照样开火 + 射程 +2 + 伤害 +35% + 额外电弧）
// 5. 补给箱双传说彩蛋（roll=4 全图卫星透视 18s；roll=5 跨阵营绝密原型机空投）+ 王牌猎头赏金 + 六大子阵营 AI 宿敌将军

import assert from 'node:assert/strict';
import test from 'node:test';
import { createMatch } from '../src/sim/match.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, TICK_RATE, UNITS, WEAPONS } from '../src/config.js';
import { canHijackTarget, TRICK_RULES } from '../src/sim/tricks.js';
import { effectiveRange, effectiveCooldown } from '../src/sim/combat.js';
import { applyCrateReward } from '../src/sim/powers.js';
import { spawnSalvageWreck } from '../src/sim/environment.js';
import { resolveSmartIntent } from '../src/ui/tacticalUx.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { Sound } from '../src/audio/audio.js';

test('V52-1 工程师破门劫车：EMP/磁暴瘫痪或残血重甲、敌方采矿车可瞬间策反接管，满血未瘫痪载具不可强劫', () => {
  const w = createSkirmish(5201, 'plains');
  const eng = w.addUnit('player', 'engineer', 40, 40);
  const apoc = w.addUnit('enemy', 'apoc', 41.2, 40);
  assert.equal(canHijackTarget(w, 'player', apoc), false, '满血未瘫痪天启不可直接强劫');

  // EMP 瘫痪后即可破门劫车！
  apoc.hp = 200;
  apoc.stun = 60;
  assert.equal(canHijackTarget(w, 'player', apoc), true, 'EMP 瘫痪天启应允许工程师劫持');
  w.issueCommand('player', { type: 'hijack', ids: [eng.id], targetId: apoc.id });
  w.tick();

  assert.equal(apoc.side, 'player', '天启重坦应策反归入玩家阵营');
  assert.equal(apoc.stun, 0, '劫车后应解除瘫痪立即参战');
  assert.ok(apoc.hp >= Math.round(apoc.maxHp * TRICK_RULES.hijackRestoreRatio), '劫车应紧急恢复至 48% 耐久');
  assert.equal(w.entities.has(eng.id), false, '工程师应进入驾驶舱并消耗');
  assert.ok(w.events.some(e => e.type === 'hijack' && e.unitType === 'apoc'));

  // 敌方采矿车即使满血未瘫痪也允许经典红警式偷车
  const harv = w.addUnit('enemy', 'harvester', 44, 44);
  assert.equal(canHijackTarget(w, 'player', harv), true, '敌方采矿车应可直接劫持');
});

test('V52-2 工程师占领敌方建筑三大红警渗透彩蛋：窃库 25% / 全基地短路断电 8s / 窃取老兵蓝图 ×3', () => {
  const w = createSkirmish(5202, 'plains');
  w.credits.enemy = 4000;
  w.credits.player = 1000;

  // 1) 占领敌方精炼厂 → 窃取 25% 军费（$1,000）
  const ref = w.addBuilding('enemy', 'refinery', 44, 44);
  ref.hp = ref.maxHp * 0.3;
  const eng1 = w.addUnit('player', 'engineer', ref.x - 1.5, ref.y);
  w.issueCommand('player', { type: 'capture', ids: [eng1.id], targetId: ref.id });
  for (let i = 0; i < 40; i++) w.tick();
  assert.equal(ref.side, 'player');
  assert.ok(w.credits.player >= 2000, '占领敌方矿厂应窃取 25% 敌库 (+$1,000)');
  assert.ok(w.credits.enemy <= 3000, '敌方金库应被扣除对应金额');

  // 2) 占领敌方电厂 → 令敌全基地短路断电 8s
  const pwr = w.addBuilding('enemy', 'power', 50, 44);
  pwr.hp = pwr.maxHp * 0.3;
  const eng2 = w.addUnit('player', 'engineer', pwr.x - 1.5, pwr.y);
  w.issueCommand('player', { type: 'capture', ids: [eng2.id], targetId: pwr.id });
  for (let i = 0; i < 40; i++) w.tick();
  assert.ok((w.powerSabotage?.enemy || 0) > 0, '占领敌电厂应触发敌营短路断电倒计时');
  assert.equal(w.power.enemy.low, true, '断电期间敌营必须处于低电状态');

  // 3) 占领敌方重工 → 窃取 3 次装甲老兵蓝图，己方下辆新坦克天生 Lv1 老兵
  const eFac = w.addBuilding('enemy', 'factory', 24, 62);
  eFac.hp = eFac.maxHp * 0.3;
  const eng3 = w.addUnit('player', 'engineer', eFac.x - 1.5, eFac.y);
  w.issueCommand('player', { type: 'capture', ids: [eng3.id], targetId: eFac.id });
  for (let i = 0; i < 40; i++) w.tick();
  assert.equal(w.stolenVet?.player?.veh, TRICK_RULES.sabotageVetCharges);

  eFac.hp = eFac.maxHp;
  w.credits.player = 5000;
  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 });
  const beforeIds = new Set(w.unitsOf('player').map(u => u.id));
  for (let i = 0; i < 480; i++) w.tick();
  const spawned = w.unitsOf('player').find(u => u.type === 'cheetah' && !beforeIds.has(u.id));
  assert.ok(spawned, '新猎豹应顺利出厂');
  assert.ok((spawned.level || 0) >= 1, '偷星蓝图产出的单位应天生晋升为 Lv1 老兵');
  assert.equal(w.stolenVet.player.veh, TRICK_RULES.sabotageVetCharges - 1);
});

test('V52-3 GLA 战地废料吞噬改装（最高 Lv2）+ 英雄高压充能防御塔（停电照常开火 + 射程+2）', () => {
  const w = createSkirmish(5203, 'plains');
  const tank = w.addUnit('player', 'cheetah', 40, 40);
  tank.hp = Math.round(tank.maxHp * 0.5);
  const cd0 = effectiveCooldown(w, tank, WEAPONS[tank.weapon]);
  const credits0 = w.credits.player;

  // 在坦克脚下刷 2 块重甲残骸 → 自动吞噬升至 Lv2 废料改装
  spawnSalvageWreck(w, { kind: 'unit', type: 'tyrant', side: 'enemy', x: 40.3, y: 40.2 });
  w.tick();
  assert.equal(tank.scrapLevel, 1, '首次吞噬残骸应升至 ⚙×1 改装');
  assert.ok(w.credits.player > credits0, '吞噬残骸应返还军费');
  assert.ok(tank.hp > Math.round(tank.maxHp * 0.5), '吞噬残骸应回血 12%');

  spawnSalvageWreck(w, { kind: 'unit', type: 'apoc', side: 'enemy', x: 40.2, y: 40.1 });
  w.tick();
  assert.equal(tank.scrapLevel, 2, '再次吞噬应升至最高 ⚙×2 改装');
  const cd2 = effectiveCooldown(w, tank, WEAPONS[tank.weapon]);
  assert.ok(cd2 < cd0, `废料改装 Lv2 应缩短攻击冷却 (${cd2} < ${cd0})`);

  // 沃尔科夫站磁暴线圈旁超频充能：即使全基地断电也能超远距离开火
  const tesla = w.addBuilding('enemy', 'tesla', 55, 55);
  const volkov = w.addUnit('enemy', 'volkov', 56.5, 55);
  assert.ok(tesla && volkov);
  const baseRange = effectiveRange(tesla, WEAPONS[tesla.weapon], w);
  w.powerSabotage = { enemy: 200 };
  for (let i = 0; i < 12; i++) w.tick();
  assert.ok((tesla.overcharged || 0) > 0, '沃尔科夫在旁应持续给磁暴线圈超频充能');
  assert.equal(w.power.enemy.low, true, '敌方处于断电状态');
  assert.ok(effectiveRange(tesla, WEAPONS[tesla.weapon], w) >= baseRange + TRICK_RULES.overchargeRangeBonus - 0.01, '超频磁暴线圈射程应 +2 格');

  // 放一个玩家靶标在超频射程内 → 断电照常劈出磁暴电弧！
  const dummy = w.addUnit('player', 'cheetah', tesla.x - (baseRange + 1.1), tesla.y);
  const hpBefore = dummy.hp;
  for (let i = 0; i < 60; i++) w.tick();
  assert.ok(dummy.hp < hpBefore, '超频磁暴线圈应无视断电照常击中超远距离目标');
});

test('V52-4 补给箱双传说彩蛋（全图透视 / 跨阵营原型机）、王牌猎头赏金、6 大 AI 宿敌将军与零中文 EN 校验', () => {
  const m = createMatch({ seed: 5204, map: 'plains', mode: GAME_MODES.classic, doctrine: 'aegis_armor' });
  const w = m.world;
  assert.ok(w.subFaction.enemy, '单人遭遇战 AI 应自动分配所属阵营的 V51 宿敌将军');

  // 推进 3.5 秒验证 AI 宿敌将军自报家门呛声电台
  for (let i = 0; i < 120; i++) m.tick();
  assert.ok(w.events.some(e => e.type === 'characterComms' && e.speaker === 'enemy') || w._rivalIntroSent, 'AI 宿敌将军应在开局 3 秒发出专属呛声电台');

  // 补给箱 roll=4 全图卫星透视 18s
  const picker = w.addUnit('player', 'cheetah', 48, 48);
  applyCrateReward(w, picker, { x: 48, y: 48 }, 4);
  assert.ok((w.mapReveal?.player || 0) > 0, 'roll=4 应开启 18s 全图卫星透视');
  assert.equal(w.fog[w.idx(12, 12)], 2, '全图透视期间地图任意角落应完全可见');

  // 补给箱 roll=5 蓝军偷渡红军绝密原型机
  const redProtoTypes = new Set(['apoc', 'tyrant', 'flamer']);
  applyCrateReward(w, picker, { x: 48, y: 48 }, 5);
  assert.ok(w.unitsOf('player').some(u => u.stolenPrototype && redProtoTypes.has(u.type)), 'roll=5 应空投对方阵营绝密原型机');

  // 击杀敌方 Lv2 王牌触发猎头悬赏赏金
  const aceFoe = w.addUnit('enemy', 'tyrant', 50, 50);
  w.addXp(aceFoe, 700);
  assert.ok(aceFoe.level >= 2);
  const creditsBefore = w.credits.player;
  w.killEntity(aceFoe, picker);
  assert.ok(w.credits.player >= creditsBefore + 320, '击杀敌方 Lv2+ 王牌应发放猎头悬赏赏金');

  // 智能悬停意图 + EN 手册零中文校验 + 新音效接线
  const eng = w.addUnit('player', 'engineer', 30, 30);
  const stunnedFoe = w.addUnit('enemy', 'apoc', 32, 30);
  stunnedFoe.stun = 50;
  const intentEn = resolveSmartIntent(w, [eng], stunnedFoe, 32, 30, { en: true });
  assert.equal(intentEn?.kind, 'hijack');
  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(intentEn.label + intentEn.sub), false, 'EN 劫车提示不得包含中文');
  assert.equal(cjk.test(helpManualHtml('en')), false, 'EN 指挥官手册 V52 条目不得包含中文');

  const s = new Sound();
  s.ctx = { currentTime: 5, state: 'running', destination: {} };
  s.sfxBus = {};
  s.spatial = () => s.sfxBus;
  s.noise = () => {}; s.tone = () => {}; s.fanfare = () => {};
  const voices = [];
  s.playVoice = id => voices.push(id);
  s.play({ type: 'hijack', x: 10, y: 10 });
  s.play({ type: 'scrapUpgrade', level: 2, x: 10, y: 10 });
  s.play({ type: 'aceBounty', amount: 500, x: 10, y: 10 });
  assert.ok(voices.includes('veh_ready'), 'hijack 应触发音频与语音回执');
});
