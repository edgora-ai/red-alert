// V57 星核争夺 / 无尽生存 / 极地战役实机体验优化回归单测
// 覆盖：
// 1. layoutTopCenterHud 在星核争夺 (#objective) 与无尽生存 (#survivalHUD) 场景下自动把子弹时间/瞄准/剧情横幅下移，零碰撞
// 2. 星核争夺 #riftHUD 全组件（比分牌/区域状态/白隼技能/快建键/模组三选一）英文模式零中文残留
// 3. 敌方王牌猎头赏金与战役六幕开幕顶栏动态广播 EN 零中文残留

import assert from 'node:assert/strict';
import test from 'node:test';
import { setLang } from '../src/i18n/i18n.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { UI, layoutTopCenterHud } from '../src/ui/ui.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';

function makeBox(id, offsetHeight, hidden = false) {
  return { id, offsetHeight, hidden, style: {}, classList: { contains: () => false } };
}

test('V57-1 顶部中央动态栈在星核争夺与无尽生存下完整避让比分牌与波次牌，零撞车', () => {
  // 场景 A：星核争夺（#objective 54px）+ 0.25x 子弹时间 + 剧情横幅
  const riftNodes = {
    riftHUD: makeBox('riftHUD', 854, false),
    objective: makeBox('objective', 54, false),
    slowMoBanner: makeBox('slowMoBanner', 26, false),
    dramaBanner: makeBox('dramaBanner', 52, false),
  };
  const rTops = layoutTopCenterHud({ getElementById: id => riftNodes[id] || null });
  assert.ok(rTops.slowMoBanner >= 60, `星核模式下子弹时间横幅应排在比分牌下方: ${JSON.stringify(rTops)}`);
  assert.ok(rTops.dramaBanner >= rTops.slowMoBanner + 26 + 6, `剧情横幅应排在子弹时间下方: ${JSON.stringify(rTops)}`);

  // 场景 B：无尽生存（#survivalHUD 含词条高 74px）+ 波次捷报 #dramaBanner
  const survNodes = {
    survivalHUD: makeBox('survivalHUD', 74, false),
    dramaBanner: makeBox('dramaBanner', 52, false),
  };
  const sTops = layoutTopCenterHud({ getElementById: id => survNodes[id] || null });
  assert.ok(sTops.dramaBanner >= sTops.survivalHUD + 74 + 8, `无尽生存波次横幅应排在波次牌下方不遮挡召波按钮: ${JSON.stringify(sTops)}`);
});

test('V57-2 星核争夺 #riftHUD 切换英文模式零中文残留（比分牌/区域/白隼/技能/快建/模组）', context => {
  context.after(() => setLang('zh'));
  setLang('en');

  const w = createSkirmish(5701, 'standard', GAME_MODES.rift);
  w.sides.player.placing = 'power';
  w.rift.pendingModule = { player: { tier: 1, choices: ['doubleBlink', 'shockField', 'nanoField'] } };

  const mkEl = () => ({
    textContent: '', innerHTML: '', hidden: false, disabled: false, title: '',
    style: { setProperty() {} },
    classList: { toggle() {} },
    parentElement: { style: { setProperty() {} }, title: '' },
    appendChild(child) { this.innerHTML += child.textContent || child.innerHTML || ''; },
  });
  const el = {};
  for (const k of ['leftTeam', 'rightTeam', 'blueScore', 'redScore', 'siteName', 'shiftTime',
    'pilotLabel', 'fieldLabel', 'rallyLabel', 'quickBuildLabel', 'pilotHp', 'readyBuilding',
    'blinkName', 'blinkState', 'fieldState', 'novaName', 'novaState', 'rallyState', 'modulePicker', 'moduleBadges']) {
    el[k] = mkEl();
  }
  const actions = { pilot: mkEl(), placeNearBase: mkEl(), blink: mkEl(), field: mkEl(), nova: mkEl(), rally: mkEl() };
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => mkEl(),
    getElementById: () => null,
  };
  context.after(() => { globalThis.document = prevDoc; });

  const fakeUi = Object.assign(Object.create(UI.prototype), {
    world: w, el, actions,
    game: { paused: false, blinkTarget: false, novaTarget: false },
    input: { placeFailedUntil: -1 },
    lastModuleOfferKey: '', lastModuleBadgesKey: '',
  });
  fakeUi.updateRift();

  const cjk = /[\u4e00-\u9fff]/;
  for (const [k, node] of Object.entries(el)) {
    assert.equal(cjk.test(node.textContent), false, `#riftHUD.${k} leaked CJK in EN: "${node.textContent}"`);
    assert.equal(cjk.test(node.innerHTML), false, `#riftHUD.${k} HTML leaked CJK in EN: "${node.innerHTML}"`);
  }
  assert.equal(el.leftTeam.textContent, 'YOU');
  assert.equal(el.pilotLabel.textContent, 'Falcon');
  assert.equal(el.quickBuildLabel.textContent, 'Deploy Base');
  assert.equal(el.readyBuilding.textContent, 'Power Plant');
});

test('V57-3 敌方王牌猎头赏金与六幕战役开幕顶栏广播 EN 零中文残留', () => {
  const cjk = /[\u4e00-\u9fff]/;
  const samples = [
    '💰 猎杀敌方王牌 +$320!（额外充能战术狂热）',
    '🔥 战术狂热已充能 100%！按 T 键激活全军 10 秒超频爆发与急救！',
    '🎯 序章《破晓突围》· 突袭前沿指挥所',
    '🎯 第 V 幕《极地决战》· 抢占雪原高地，击溃沃尔科夫极地近卫天启与英雄小队',
  ];
  for (const zh of samples) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN leak for "${zh}" -> "${en}"`);
  }
});
