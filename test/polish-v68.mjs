import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { SURVIVAL_PERKS, applySurvivalPerk } from '../src/sim/survival.js';
import { getDailyChallenge } from '../src/sim/daily.js';
import { setLang, locText, locSurvivalPerk } from '../src/i18n/i18n.js';
import { layoutTopCenterHud, layoutTopLeftHud } from '../src/ui/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V68-HUD: 720p Survival/Boss top HUD anti-collision keeps #bossBar below #survivalHUD and #evaComms clear of #dramaBanner', () => {
  const mk = (id, w, h, hidden = false) => ({ id, hidden, offsetWidth: w, offsetHeight: h, style: {}, classList: { contains: () => false } });
  const map = {
    canvasWrap: { clientWidth: 1028 },
    survivalHUD: mk('survivalHUD', 284, 36, false),
    bossBar: mk('bossBar', 460, 74, false),
    dramaBanner: mk('dramaBanner', 410, 66, false),
    evaComms: mk('evaComms', 368, 108, false),
  };
  const doc = { getElementById: id => map[id] || null };
  const cTops = layoutTopCenterHud(doc);
  assert.ok(cTops.bossBar >= cTops.survivalHUD + 36, `bossBar (${cTops.bossBar}) must stack below survivalHUD (${cTops.survivalHUD})`);
  assert.ok(cTops.dramaBanner >= cTops.bossBar + 74, `dramaBanner stacks cleanly below bossBar`);
  const lTops = layoutTopLeftHud(doc);
  assert.ok(lTops.evaComms >= cTops.dramaBanner + 66, `720p evaComms (${lTops.evaComms}) clears intrusive center banners (${cTops.dramaBanner + 66})`);
});

test('V68: Survival Boss waves mark isBoss=true, free turret drops protect power, unpicked perks queue cleanly, and EN has zero CJK', () => {
  const m = createMatch({ seed: 6801, map: 'standard', mode: GAME_MODES.survival, fund: 6000 });
  const w = m.world;

  // 1) Wave 3 Boss wave marks Apocalypse Boss with isBoss=true & bossSkillCd > 0
  m.survival.spawnWave(3);
  const boss = w.unitsOf('enemy').find(u => u.type === 'apoc');
  assert.ok(boss, 'Wave 3 spawns Apocalypse flagship');
  assert.equal(boss.isBoss, true, 'Wave 3 Boss flagship must have isBoss=true for Boss Bar, Phase 2 & EMP Interrupt');
  assert.ok(boss.bossSkillCd > 0, 'Wave 3 Boss initializes bossSkillCd for red-ring telegraphs');

  // 2) perk_turret prevents low-power blackout by deploying complimentary power plant when margin < 90
  w.power.player = { supply: 100, demand: 80, low: false };
  const powerBefore = w.buildingsOf('player').filter(b => b.type === 'power').length;
  applySurvivalPerk(w, 'player', 'perk_turret');
  const powerAfter = w.buildingsOf('player').filter(b => b.type === 'power').length;
  assert.ok(powerAfter > powerBefore, 'perk_turret auto-deploys complimentary power generator when power margin < 90');

  // 3) Unpicked perk cards queue cleanly instead of getting clobbered on rapid wave clears
  w.rewards.pendingChoice = null;
  m.survival.offerWavePerks(1);
  assert.ok(w.rewards.pendingChoice?.title.includes('第 1 波'), 'Wave 1 perk choice active');
  m.survival.offerWavePerks(2);
  assert.ok(w.rewards.pendingChoice?.title.includes('第 1 波'), 'Wave 2 choice waits in queue without overwriting Wave 1');
  assert.equal(m.survival.queuedPerkWaves.length, 1);
  const pick1 = w.rewards.pendingChoice.options[0].id;
  w.issueCommand('player', { type: 'pickChoice', id: pick1 });
  assert.equal(w.rewards.pendingChoice, null);
  m.survival.tick();
  assert.ok(w.rewards.pendingChoice?.title.includes('第 2 波'), 'Queued Wave 2 perk picker immediately opens after picking Wave 1');

  // 4) Daily Challenge with fortress_free stays powered & emits EN banner fields
  let fortressDate = null;
  for (let d = 1; d <= 31; d++) {
    const dk = `2026-12-${String(d).padStart(2, '0')}`;
    const ch = getDailyChallenge(dk);
    if (ch.mutatorIds.includes('fortress_free')) { fortressDate = ch; break; }
  }
  assert.ok(fortressDate, 'Found a daily challenge with fortress_free mutator');
  const md = createMatch({ mode: GAME_MODES.survival, dailyChallenge: fortressDate });
  md.world.tick();
  assert.equal(md.world.power.player.low, false, 'fortress_free Daily Challenge starts powered (not blacked out)');
  const banner = md.world.events.find(e => e.type === 'dramaBanner' && e.titleEn);
  assert.ok(banner && !CJK.test(banner.titleEn) && !CJK.test(banner.subEn), 'Daily Challenge banner includes clean EN titleEn & subEn');

  // 5) 100% EN zero-CJK parity across all 18 perks, activation fx texts & wave banners
  setLang('en');
  try {
    for (const p of SURVIVAL_PERKS) {
      const lp = locSurvivalPerk(p);
      assert.ok(!CJK.test(lp.tag) && !CJK.test(lp.name) && !CJK.test(lp.desc), `EN perk ${p.id} clean`);
    }
    const testLines = [
      '火力超载 +18%!', '纳米复合甲 +15% 减伤!', '+$1,400 · 采矿 +25%',
      '涡轮增压 +18% · 冷却减半', '超武已解禁 · 10s 就绪!', '★ 全军光棱折射链激活!',
      '★ 防御塔高压 EMP 过载!', '★ 焦土铝热燃烧弹就绪!', '★ 敌军殉爆弹片连锁!',
      '★ 战地纳米吸能 18%!', '★ 残骸蜂群孵化启动!', '★ 轨道常备装甲连就绪!',
      '★ 狂热永动反应堆激活!', '★ 赏金猎人 +$45/杀!', '★ 轨道轰炸协奏激活!',
      '抢先召波 +$250', '⚠ 第 3 波 · BOSS 终极重装压境！', '第 2 波敌军进攻！',
      '10 个作战单位从 2 路逼近防线', '12 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！',
      '✦ 第 1 波击退 · 赏金 +$470', '✦ 第 1 波清场 · 肉鸽强化三选一',
    ];
    for (const s of testLines) {
      const tr = locText(s);
      assert.ok(!CJK.test(tr), `Survival EN leak: "${s}" -> "${tr}"`);
    }
  } finally {
    setLang('zh');
  }
});
