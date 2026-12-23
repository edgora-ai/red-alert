import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, WEAPONS } from '../src/config.js';
import { applyDamage } from '../src/sim/combat.js';
import { TACTIC_RULES, scoreTargetPriority } from '../src/sim/combatTactics.js';
import {
  createEmptyCampaignProfile, recordDoctrineChoice, archiveMissionOutcome,
  buildVolkovMemoryPlan, buildEndingEpilogue,
} from '../src/sim/campaignCarry.js';
import { resolveSmartIntent, computeCounterAdvisor } from '../src/render/tacticalUx.js';
import { buildHoverCardData } from '../src/render/ui.js';
import { locSurvivalPerk, setLang } from '../src/i18n.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V47 战斗核 1：兵种克制权重索敌、步兵火力压制伏低、重甲 3 层熔甲破防与修理清除', () => {
  const w = createSkirmish(4701, 'plains', GAME_MODES.classic);
  const rocket = w.addUnit('player', 'rocket', 30, 48);
  const enemyInf = w.addUnit('enemy', 'rifle', 34.5, 48);
  const enemyTank = w.addUnit('enemy', 'apoc', 35.0, 48);

  // 反坦导弹兵面对距离几乎相同的步兵与重坦，按克制权重优先锁定重甲天启！
  const scoreInf = scoreTargetPriority(w, rocket, WEAPONS[rocket.weapon], enemyInf, 4.5, 1);
  const scoreTank = scoreTargetPriority(w, rocket, WEAPONS[rocket.weapon], enemyTank, 5.0, 1);
  assert.ok(scoreTank < scoreInf, `rocket prioritizes heavy tank (${scoreTank.toFixed(2)}) over infantry (${scoreInf.toFixed(2)})`);

  // 步兵遭受持续火力 → 触发火力压制伏低 (suppressed > 0)，移速下降
  const shooter = w.addUnit('player', 'rifle', 31, 48);
  for (let i = 0; i < 4; i++) applyDamage(w, enemyInf, 15, 'bullet', shooter);
  assert.ok((enemyInf.suppressed || 0) > 0, 'infantry enters suppressed state under sustained fire');

  // 重甲挨重炮/侧背命中 → 叠加破甲层数 (shred 1..3)，后续承伤显著抬升
  const baseHp = enemyTank.hp;
  applyDamage(w, enemyTank, 60, 'shell', rocket, { noFlank: true });
  assert.equal(enemyTank.shred, 1, 'heavy hit applies Armor Shred stack 1');
  const firstHitDmg = baseHp - enemyTank.hp;

  applyDamage(w, enemyTank, 60, 'shell', rocket, { noFlank: true });
  applyDamage(w, enemyTank, 60, 'shell', rocket, { noFlank: true });
  assert.equal(enemyTank.shred, TACTIC_RULES.shredMaxStacks, 'shred caps at 3 stacks');

  const preShred3Hp = enemyTank.hp;
  applyDamage(w, enemyTank, 60, 'shell', rocket, { noFlank: true });
  const shred3Dmg = preShred3Hp - enemyTank.hp;
  assert.ok(shred3Dmg > firstHitDmg * 1.25, `3-stack shred deals +30% bonus dmg (${shred3Dmg.toFixed(1)} vs ${firstHitDmg.toFixed(1)})`);
});

test('V47 战斗核 2：Boss 50% 二阶段觉醒、1.8s 地面蓄力预警、EMP 打断破甲×2 与一键伤车倒车撤修', () => {
  const w = createSkirmish(4702, 'plains', GAME_MODES.classic);
  const apoc = w.addUnit('enemy', 'apoc', 48, 48);
  const titan = w.addUnit('player', 'titan', 43, 48);
  apoc.isBoss = true;
  apoc.targetId = titan.id;
  apoc.hp = Math.round(apoc.maxHp * 0.45); // 跌破 50% 血量线

  // 推进一帧触发 Boss 二阶段觉醒
  w.tick();
  assert.equal(apoc.bossPhase, 2, 'Boss triggers Phase 2 below 50% HP');
  assert.ok((apoc.shield || 0) >= TACTIC_RULES.bossPhaseShield, 'Boss Phase 2 grants emergency overdrive shield');
  assert.ok(w.events.some(e => e.type === 'bossPhase'), 'emits bossPhase dramatic event');

  // 推进至 Boss 发起 1.8s 地面蓄力预警
  for (let i = 0; i < 20 && !apoc.telegraph; i++) w.tick();
  assert.ok(apoc.telegraph && apoc.telegraph.ttl > 0, 'Boss begins visible ground telegraph wind-up');

  // EMP / 磁暴瘫痪打断 Boss 蓄力 → 取消大招 + 破甲×2 + 120 额外震荡伤害！
  const hpBeforeInterrupt = apoc.hp + (apoc.shield || 0);
  apoc.stun = 30;
  w.tick();
  assert.equal(apoc.telegraph, null, 'EMP stun interrupts Boss telegraph charge');
  assert.ok((apoc.shred || 0) >= 2, 'Interrupting Boss applies 2 stacks of Armor Shred');
  assert.ok(w.events.some(e => e.type === 'bossInterrupt'), 'emits bossInterrupt event');
  assert.ok((apoc.hp + (apoc.shield || 0)) < hpBeforeInterrupt - 50, 'Interrupt inflicts shock damage');

  // 一键残血倒车撤修指令 (retreatRepair)：只撤离伤车并保持健康主力在前线
  const hurtTank = w.addUnit('player', 'cheetah', 44, 48);
  const healthyTank = w.addUnit('player', 'cheetah', 45, 48);
  hurtTank.hp = Math.round(hurtTank.maxHp * 0.30);
  const ok = w.issueCommand('player', { type: 'retreatRepair', ids: [hurtTank.id, healthyTank.id] });
  assert.equal(ok, true);
  assert.equal(hurtTank.order?.reverse, true, 'damaged tank executes reverse retreat preserving front armor');
  assert.notEqual(healthyTank.order?.reverse, true, 'healthy tank stays on frontline');
});

test('V47 交互核：上下文智能意图光标 (resolveSmartIntent) 与迷雾安全实时反制建议 (computeCounterAdvisor) + EN 零中文', () => {
  const w = createSkirmish(4703, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const tank = w.addUnit('player', 'cheetah', 40, 48);
  const eng = w.addUnit('player', 'engineer', 41, 49);
  const fuel = w.addBuilding('neutral', 'fuel_depot', 46, 48);
  const foeApoc = w.addUnit('enemy', 'apoc', 46, 52);
  foeApoc.dir = 0; // 背朝位于 x=40 的我方坦克 → 触发侧背 1.45x 提示！
  const hurtAlly = w.addUnit('player', 'prism', 42, 48);
  hurtAlly.hp = 120;

  const iFuel = resolveSmartIntent(w, [tank], fuel, fuel.x, fuel.y, { en: false });
  assert.equal(iFuel?.kind, 'detonate');

  const iFlank = resolveSmartIntent(w, [tank], foeApoc, foeApoc.x, foeApoc.y, { en: true });
  assert.equal(iFlank?.kind, 'flank');
  assert.ok(!CJK_RE.test(`${iFlank.label} ${iFlank.sub}`), 'EN smart intent has zero CJK');

  const iWeld = resolveSmartIntent(w, [eng], hurtAlly, hurtAlly.x, hurtAlly.y, { en: true });
  assert.equal(iWeld?.kind, 'weld');
  assert.ok(!CJK_RE.test(`${iWeld.label} ${iWeld.sub}`), 'EN weld intent has zero CJK');

  // 迷雾安全反制建议：未侦察到的敌方基洛夫绝不泄露；进入视野后立刻弹出防空建议！
  w.fog.fill(0); w.fogVersion++;
  const kirov = w.addUnit('enemy', 'kirov', 70, 20);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', Math.floor(yard.x - 4), Math.floor(yard.y));
  w.addBuilding('player', 'factory', Math.floor(yard.x + 4), Math.floor(yard.y));
  w.tick();
  const advFog = computeCounterAdvisor(w, 'player', { en: true });
  assert.notEqual(advFog?.id, 'airThreat', 'Advisor never leaks fog-hidden enemy air');

  // 暴露视野后立刻给出防空反制建议（且 EN 零中文）
  w.fog.fill(2); w.fogVersion++;
  const advSeen = computeCounterAdvisor(w, 'player', { en: true });
  assert.equal(advSeen?.id, 'airThreat');
  assert.ok(!CJK_RE.test(`${advSeen.text} ${advSeen.cta}`), 'EN counter advisor has zero CJK');

  // 悬停卡新增破甲/压制/跨幕老兵标签（EN 零中文）
  foeApoc.shred = 3;
  foeApoc.bossPhase = 2;
  hurtAlly.carriedVeteran = true;
  hurtAlly.missionsServed = 3;
  const hcFoe = buildHoverCardData(w, foeApoc, true);
  assert.ok(hcFoe.tags.some(t => /Shred|Phase 2/.test(t.text)));
  for (const t of hcFoe.tags) assert.ok(!CJK_RE.test(t.text), `hover tag EN zero-CJK: ${t.text}`);
  assert.ok(kirov);
});

test('V47 故事核：跨幕王牌老兵持久化继承、仁帅/铁腕路线抉择、沃尔科夫记忆反制与双线结局', () => {
  // 1. 第一幕（序章）练出王牌老兵并做出仁帅路线抉择
  let profile = createEmptyCampaignProfile();
  const m1 = createMatch({ seed: 4711, map: 'standard', mode: GAME_MODES.campaign, mission: 'first_contact', campaignProfile: profile });
  const w1 = m1.world;
  const ace = w1.unitsOf('player').find(u => u.type === 'vanguard') || w1.addUnit('player', 'prism', 30, 60);
  w1.addXp(ace, 700);
  ace.kills = 7;

  // 记录仁帅抉择
  recordDoctrineChoice(profile, 'first_contact', { id: 'guardian_shield', doctrine: 'guardian', name: '掩护护盾', nameEn: 'Guardian Shield' });
  assert.equal(profile.doctrine, 'guardian');

  // 战役胜出归档：提取跨幕王牌连队
  profile = archiveMissionOutcome(profile, w1, 'first_contact', true);
  assert.ok(profile.veterans.length >= 1, 'surviving veteran archived across missions');
  const leadVet = profile.veterans[0];
  assert.equal(leadVet.kills, 7);
  assert.equal(leadVet.missionsServed, 2);

  // 2. 启动第 I 幕《晨雾桥头》：跨幕老兵自动空降归位 + 仁帅被动 +$800 + 沃尔科夫记住王牌真名并派出针对单位！
  const m2 = createMatch({ seed: 4712, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold', fund: 6500, campaignProfile: profile });
  const w2 = m2.world;
  assert.ok(w2.credits.player >= 7300, `Guardian doctrine grants +$800 opening bonus (got ${w2.credits.player})`);
  const carried = w2.unitsOf('player').filter(u => u.carriedVeteran);
  assert.ok(carried.length >= 1, 'Carried veteran deployed into Act I');
  assert.equal(carried[0].customPersona.zh, leadVet.callsignZh, 'Carried veteran keeps exact identity across acts');
  assert.equal(carried[0].kills, 7, 'Carried veteran preserves cumulative kills');

  const vPlan = buildVolkovMemoryPlan('bridge_hold', profile);
  assert.ok(vPlan && vPlan.lineZh.includes(leadVet.callsignZh), 'Volkov remembers carried veteran by name');
  assert.ok(!CJK_RE.test(`${vPlan.titleEn} ${vPlan.lineEn}`), 'Volkov EN rival comms zero CJK');

  // 3. 双线结局评语校验（仁帅 vs 铁腕，中英双语零泄漏）
  const epGuardEn = buildEndingEpilogue(profile, true);
  assert.ok(epGuardEn.badge.includes('GUARDIAN'));
  assert.ok(!CJK_RE.test(`${epGuardEn.badge} ${epGuardEn.title} ${epGuardEn.text}`), 'Guardian EN epilogue zero CJK');

  const ironProfile = createEmptyCampaignProfile();
  recordDoctrineChoice(ironProfile, 'bridge_hold', { id: 'iron_barrage', doctrine: 'iron', name: '铁拳强攻', nameEn: 'Iron Barrage' });
  const epIronEn = buildEndingEpilogue(ironProfile, true);
  assert.ok(epIronEn.badge.includes('IRON'));
  assert.ok(!CJK_RE.test(`${epIronEn.badge} ${epIronEn.title} ${epIronEn.text}`), 'Iron EN epilogue zero CJK');

  // 校验新路线选项 EN 本地化零中文
  setLang('en');
  try {
    for (const id of ['guardian_shield', 'iron_barrage']) {
      const loc = locSurvivalPerk({ id, tag: '中文', name: '中文', desc: '中文' });
      assert.ok(!CJK_RE.test(`${loc.tag} ${loc.name} ${loc.desc}`), `${id} EN localization has zero CJK`);
    }
  } finally {
    setLang('zh');
  }
});
