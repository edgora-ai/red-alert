// V56 实机多场景深度体验优化回归单测
// 覆盖：
// 1. 左上角与顶部中央 HUD 动态栈布局（#swTimers × #aceSquadBar、#slowMoBanner × #aimBanner × #dramaBanner 零重叠）
// 2. DramaDirector.refreshLanguage() 局内中英切换即时重译正在播报的 EVA 电台/横幅，且通用训练/就绪消息 EN 零中文
// 3. 新手引导卡 OnboardingCoach 在战中三选一浮层 pendingChoice 弹出时自动暂避让位
// 4. 红军建造厂磁暴线圈优先排位 + 战役大厅 CSS 隐藏无效遭遇战控件校验

import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { setLang } from '../src/i18n.js';
import { translateZhToEn } from '../src/i18nCatalog.js';
import { BUILDINGS } from '../src/config.js';
import { layoutTopLeftHud, layoutTopCenterHud } from '../src/render/ui.js';
import { DramaHUD } from '../src/render/drama.js';
import { OnboardingCoach } from '../src/render/onboarding.js';
import { createSkirmish } from '../src/sim/world.js';

function makeBox(id, offsetHeight, hidden = false) {
  return { id, offsetHeight, hidden, style: {}, classList: { contains: () => false } };
}

test('V56-1 左上角与顶部中央 HUD 动态无重叠栈排布：超武×王牌栏、子弹时间×瞄准条×剧情横幅全组合零撞车', () => {
  const nodes = {
    campaignObj: makeBox('campaignObj', 28, true),
    campaignBonus: makeBox('campaignBonus', 23, true),
    swTimers: makeBox('swTimers', 58, false),
    evaComms: makeBox('evaComms', 96, true),
    aceSquadBar: makeBox('aceSquadBar', 49, false),
    slowMoBanner: makeBox('slowMoBanner', 28, false),
    aimBanner: makeBox('aimBanner', 44, false),
    dramaBanner: makeBox('dramaBanner', 52, false),
  };
  const doc = { getElementById: id => nodes[id] || null };

  // 场景 A：红军超武倒计时 + 王牌连队栏同时可见（EVA 已关闭）
  const leftA = layoutTopLeftHud(doc);
  assert.equal(leftA.swTimers, 12);
  assert.ok(leftA.aceSquadBar >= leftA.swTimers + 58 + 8, `王牌栏应排在超武倒计时下方不重叠: ${JSON.stringify(leftA)}`);

  // 场景 B：战役目标 + 支线 + 超武 + EVA + 王牌栏全开
  nodes.campaignObj.hidden = false;
  nodes.campaignBonus.hidden = false;
  nodes.evaComms.hidden = false;
  const leftB = layoutTopLeftHud(doc);
  assert.ok(leftB.campaignBonus >= leftB.campaignObj + 28 + 4);
  assert.ok(leftB.swTimers >= leftB.campaignBonus + 23 + 8);
  assert.ok(leftB.evaComms >= leftB.swTimers + 58 + 8);
  assert.ok(leftB.aceSquadBar >= leftB.evaComms + 96 + 8);

  // 场景 C：顶部中央 0.25x 子弹时间 + EMP 火控瞄准条 + 剧情横幅三者同屏零碰撞
  const ctr = layoutTopCenterHud(doc);
  assert.ok(ctr.aimBanner >= ctr.slowMoBanner + 28 + 6);
  assert.ok(ctr.dramaBanner >= ctr.aimBanner + 44 + 6);
});

test('V56-2 局内中英切换即时重译正在播报的 EVA 角色电台与顶栏训练/就绪消息，零中文残留', context => {
  context.after(() => setLang('zh'));
  setLang('zh');

  const els = {
    evaComms: { hidden: true, className: '', classList: { remove() {} } },
    evaPortrait: { innerHTML: '' },
    evaCallsign: { textContent: '' },
    evaTitle: { textContent: '' },
    evaText: { textContent: '' },
    dramaBanner: { hidden: true, className: '', classList: { remove() {} } },
    dramaTitle: { textContent: '' },
    dramaSub: { textContent: '' },
  };
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: id => els[id] || null };
  context.after(() => { globalThis.document = prevDoc; });

  const drama = new DramaHUD(null);
  drama.consumeEvents([{
    type: 'characterComms',
    speaker: 'air',
    callsignZh: '阿列克谢大尉 · 空天航母「陨星」',
    callsignEn: 'CAPT. ALEXEI · METEOR CARRIER',
    titleZh: '战区王牌 · 火力全面解放',
    titleEn: 'THEATER ACE · WEAPONS FREE',
    lineZh: '“炮管烧红也挡不住我们——指挥官，把最硬的敌方防线交给我来砸开！”',
    lineEn: '"Barrels glowing red — point me at their toughest bastion, Commander!"',
  }], null);
  assert.ok(els.evaCallsign.textContent.includes('阿列克谢'));

  // 局内一键切 EN 并调用 refreshLanguage()，正在显示的电台内容必须立刻全英文无汉字！
  setLang('en');
  drama.refreshLanguage();
  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(els.evaCallsign.textContent), false, els.evaCallsign.textContent);
  assert.equal(cjk.test(els.evaTitle.textContent), false, els.evaTitle.textContent);
  assert.equal(cjk.test(els.evaText.textContent), false, els.evaText.textContent);

  // 动态顶栏生产/遇袭消息 EN 零中文校验
  for (const zh of ['烈焰喷火兵 训练完成', '战车工厂 已就绪，点击地图放置', '精准弹药 研发完成！', '警告：我方部队遭到攻击！']) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN translation leaked CJK for "${zh}" -> "${en}"`);
  }
});

test('V56-3 新手特训卡在战中三选一浮层弹出时自动让位隐藏，红军磁暴线圈置前且战役大厅隐藏无效遭遇战控件', () => {
  const w = createSkirmish(5601, 'urban');
  const fakeCard = { hidden: false };
  const coach = Object.assign(Object.create(OnboardingCoach.prototype), {
    active: true, index: 0, world: w, game: { selection: new Set() }, card: fakeCard,
    initBuilt: 0, initPowers: 0, initKills: 0,
  });

  // 触发三选一浮层时新手卡自动暂避隐藏，选完后自动恢复
  w.rewards.pendingChoice = { title: 'test', options: [{ id: 'a' }] };
  coach.update();
  assert.equal(fakeCard.hidden, true, '三选一浮层显示时新手引导卡必须自动隐藏防重叠');

  w.rewards.pendingChoice = null;
  coach.update();
  assert.equal(fakeCard.hidden, false, '三选一关闭后新手引导卡应自动恢复可见');

  // 红军招牌防御塔磁暴线圈排在轨道炮塔与修理厂之前，一屏直达
  const produces = BUILDINGS.yard.produces;
  assert.ok(produces.indexOf('tesla') < produces.indexOf('railgun'), '红军磁暴线圈应排在轨道炮塔前，首屏可见');

  // 战役大厅 CSS 正确屏蔽无关的遭遇战地图/阵营/席位控件
  const depCss = fs.readFileSync(new URL('../css/deployment.css', import.meta.url), 'utf8');
  assert.ok(depCss.includes('#start.is-campaign .diff-row.maps') && depCss.includes('#start.is-campaign .diff-row.factions'));
});
