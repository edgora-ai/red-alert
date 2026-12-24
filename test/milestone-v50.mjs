import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { applyDamage } from '../src/sim/combat.js';
import { TACTIC_RULES } from '../src/sim/combatTactics.js';
import { collectActiveBoss } from '../src/render/ui.js';
import { buildTacticalDebrief, resultTable } from '../src/render/scoreboard.js';
import { createEmptyCampaignProfile, summarizeCampaignDossier } from '../src/sim/campaignCarry.js';
import { setLang } from '../src/i18n.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V50 顶置电影级 Boss 血条 (collectActiveBoss)：严守迷雾、蓄力读条、快速 EMP 与 EN 零中文', () => {
  const w = createSkirmish(5001, 'plains', GAME_MODES.classic);
  const boss = w.addUnit('enemy', 'apoc', 70, 26);
  boss.isBoss = true;
  boss.bossPhase = 2;
  boss.maxShield = 180;
  boss.shield = 140;
  boss.shred = 3;
  boss.hp = Math.round(boss.maxHp * 0.44);
  boss.telegraph = { kind: 'apocSalvo', x: 68, y: 28, r: 3.1, ttl: 27, max: 54, dmg: 120, dtype: 'shell', labelZh: '聚变齐射蓄力', labelEn: 'FUSION SALVO' };

  // 1) 迷雾遮蔽 Boss 时绝不泄露顶置血条！
  w.fog.fill(0); w.fogVersion++;
  assert.equal(collectActiveBoss(w, 'player', false), null, 'Fog-hidden Boss never appears in top Boss Bar');

  // 2) 视野揭开且 EMP 就绪 → 返回完整 Boss 数据与 canQuickEmp=true
  w.fog.fill(2); w.fogVersion++;
  w.powerCd.player.emp = 0;
  const zhBoss = collectActiveBoss(w, 'player', false);
  assert.ok(zhBoss, 'Visible Boss populates top Boss Bar');
  assert.equal(zhBoss.phase, 2);
  assert.equal(zhBoss.shred, 3);
  assert.equal(zhBoss.telegraph?.pct, 50);
  assert.equal(zhBoss.canQuickEmp, true, 'Quick-EMP button enabled when Boss charges and F3 EMP is ready');

  const enBoss = collectActiveBoss(w, 'player', true);
  assert.ok(!CJK_RE.test(`${enBoss.title} ${enBoss.telegraph.label}`), `EN Boss Bar has zero CJK: ${enBoss.title} ${enBoss.telegraph.label}`);
});

test('V50 战术微操计数 (world.stats) + 战后高光复盘教练 (buildTacticalDebrief) + EN 零中文', () => {
  const w = createSkirmish(5002, 'plains', GAME_MODES.classic);
  const prism = w.addUnit('player', 'prism', 30, 48);
  const rifle = w.addUnit('player', 'rifle', 31, 48);
  const foeInf = w.addUnit('enemy', 'rifle', 35, 48);
  const foeBoss = w.addUnit('enemy', 'apoc', 36, 48);
  foeBoss.isBoss = true;
  foeBoss.dir = 0; // 背朝 x=30 的我方光棱 → 触发侧背暴击

  // 1) 触发侧背暴击 + 满层破甲爆裂
  foeBoss.shred = TACTIC_RULES.shredMaxStacks;
  foeBoss.shredT = 100;
  applyDamage(w, foeBoss, 55, 'energy', prism);
  assert.ok(w.stats.player.flankCrits >= 1, 'Records flankCrit stat');
  assert.ok(w.stats.player.shatters >= 1, 'Records Armor Shatter stat');

  // 2) 触发火力压制
  for (let i = 0; i < 4; i++) applyDamage(w, foeInf, 15, 'bullet', rifle);
  assert.ok(w.stats.player.suppressions >= 1, 'Records suppression stat');

  // 3) 触发打断 Boss 蓄力
  foeBoss.telegraph = { kind: 'apocSalvo', x: 32, y: 48, r: 3.1, ttl: 40, max: 54, dmg: 100, dtype: 'shell' };
  foeBoss.stun = 30;
  w.tick();
  assert.ok(w.stats.player.interrupts >= 1, 'Records Boss interrupt stat');

  // 4) 触发一键伤撤
  prism.hp = Math.round(prism.maxHp * 0.30);
  w.issueCommand('player', { type: 'retreatRepair', ids: [prism.id] });
  assert.ok(w.stats.player.retreats >= 1, 'Records retreatRepair stat');

  // 5) 结算复盘（胜/负双态 & EN 零中文）
  w.winner = 'player';
  const tacWinZh = buildTacticalDebrief(w, 'player', false);
  assert.equal(tacWinZh.badges.length, 5, 'All 5 tactical mastery badges earned');
  const tacWinEn = buildTacticalDebrief(w, 'player', true);
  assert.ok(!CJK_RE.test(tacWinEn.coachTip + tacWinEn.badges.map(b => b.label).join(' ')), 'EN Victory debrief has zero CJK');

  w.winner = 'enemy';
  const tacLoseEn = buildTacticalDebrief(w, 'player', true);
  assert.ok(tacLoseEn.coachTip.length > 20 && !CJK_RE.test(tacLoseEn.coachTip), 'EN Defeat coach tip has zero CJK');
});

test('V50 跨幕英灵碑 (memorial) + 战役结算面板 (resultTable) 完整渲染且 EN 零中文', () => {
  const prof = createEmptyCampaignProfile();
  prof.doctrine = 'guardian';
  prof.guardianPts = 2;
  prof.veterans.push({ callsignZh: '陆沉舟中尉', callsignEn: 'Lt. Lu Chenzhou', type: 'prism', portrait: 'armor', level: 2, kills: 14, missionsServed: 3 });
  prof.memorial.push({ callsignZh: '赵烈班长', callsignEn: 'Sgt. Zhao Lie', unitType: 'flamer', kills: 6, missionId: 'bridge_hold' });

  const dosZh = summarizeCampaignDossier(prof, false);
  assert.equal(dosZh.memorial.length, 1);
  assert.equal(dosZh.memorial[0].missionName, '晨雾桥头');

  const dosEn = summarizeCampaignDossier(prof, true);
  assert.equal(dosEn.memorial[0].callsign, 'Sgt. Zhao Lie');
  assert.equal(dosEn.memorial[0].missionName, 'Misty Bridgehead');
  assert.ok(!CJK_RE.test(`${dosEn.memorial[0].callsign} ${dosEn.memorial[0].missionName}`), 'EN memorial entry has zero CJK');

  const w = createSkirmish(5003, 'plains', GAME_MODES.campaign);
  w.winner = 'player';
  w.campaignState = { missionId: 'bridge_hold', act: '第 I 幕', name: '晨雾桥头' };
  w.campaignProfile = prof;
  w.stats.player.flankCrits = 4;
  w.stats.player.shatters = 2;
  w.stats.player.interrupts = 1;

  setLang('en');
  try {
    const htmlEn = resultTable(w);
    assert.ok(htmlEn.includes('debrief-tactics') && htmlEn.includes('CAMPAIGN MEMORIAL') && htmlEn.includes('Sgt. Zhao Lie'),
      'EN resultTable renders tactical mastery strip & campaign memorial');
    assert.ok(!CJK_RE.test(htmlEn.replace(/<svg[\s\S]*?<\/svg>/g, '')), 'EN resultTable has zero CJK leaks');
  } finally {
    setLang('zh');
  }
});
