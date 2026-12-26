import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, BUILDINGS, ECON, TERRAIN_RULES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { TRICK_RULES } from '../src/sim/tricks.js';
import { computeHoverRangeVisual, computePlacementSynergy } from '../src/render/tacticalUx.js';
import { UI, buildHoverCardData, layoutTopLeftHud } from '../src/render/ui.js';
import { OnboardingCoach } from '../src/render/onboarding.js';

test('V200-1: 720p HUD 防撞：#comboToast 排在 #alertStrip 下、#battleTicker 避让 #aceSquadBar、#onboardCard 避让 #groupBar 与星核模组选卡、#hoverCard 避让 #tacticalPicker', () => {
  const mk = (h, extra = {}) => ({ hidden: false, offsetHeight: h, offsetWidth: 240, style: {}, classList: { contains: () => false }, ...extra });
  const nodes = {
    canvasWrap: { clientWidth: 1022, clientHeight: 674 },
    bossBar: mk(74, { offsetWidth: 480, style: { top: '56px' } }),
    evaComms: mk(108),
    aceSquadBar: mk(230),
    alertStrip: mk(110),
    comboToast: mk(42),
    battleTicker: mk(86),
    onboardCard: mk(160),
    groupBar: mk(30),
  };
  const doc = { getElementById: id => nodes[id] || null };
  const tops = layoutTopLeftHud(doc);
  assert.ok(tops.comboToast >= tops.alertStrip + 110, `comboToast(${tops.comboToast}) 必须在 alertStrip(${tops.alertStrip}+110) 下方`);
  assert.equal(tops.onboardBottom, 118, '#groupBar 可见时 #onboardCard 必须抬升至 bottom=118px 防碰撞');
  assert.ok(tops.battleTickerHidden === true || (tops.battleTickerBottom < 205), '#aceSquadBar 压低时 #battleTicker 必须自动下移或暂隐避让');

  // updateHoverCard 在 #tacticalPicker 或 #modulePicker 打开时必须隐藏
  const w = createSkirmish(20001, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const fakeUi = Object.create(UI.prototype);
  fakeUi.world = w;
  fakeUi.game = { hoverId: yard.id, selection: new Set() };
  fakeUi.el = {
    hoverCard: { hidden: false, classList: { toggle() {} }, style: { setProperty() {} } },
    tacticalPicker: { hidden: false },
    modulePicker: { hidden: true },
  };
  fakeUi.updateHoverCard();
  assert.equal(fakeUi.el.hoverCard.hidden, true, '#tacticalPicker 展开时 #hoverCard 必须避让隐藏');

  // OnboardingCoach 在星核模组三选一期间也保持隐藏（绝不闪烁）
  const riftW = createSkirmish(20002, 'plains', GAME_MODES.rift);
  riftW.rift.pendingModule = { player: { choices: ['a', 'b', 'c'] } };
  const coach = Object.create(OnboardingCoach.prototype);
  coach.active = true;
  coach.index = 0;
  coach.world = riftW;
  coach.game = { selection: new Set() };
  coach.card = { hidden: false };
  coach.meSide = () => 'player';
  coach.update();
  assert.equal(coach.card.hidden, true, '星核模组三选一期间 #onboardCard 必须保持隐藏');
});

test('V200-2: 维修半径 (3.2t)、油料爆破半径 (4.2t) 与英雄超频半径 (3.8t) 与模拟层 100% 统一，且驻军堡垒悬停显真射程', () => {
  const w = createSkirmish(20003, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const repair = w.addBuilding('player', 'repair', yard.tx + 4, yard.ty);
  const depot = w.addBuilding('neutral', 'fuel_depot', yard.tx + 4, yard.ty - 3);
  const bunker = w.addBuilding('enemy', 'bunker_civ', yard.tx + 7, yard.ty);
  bunker.garrison = [{ id: 9901, type: 'rocket', hp: 90, maxHp: 90 }];
  w.updateFog();

  // 1) 修理厂悬停提示卡片显示真实 3.2 格而非过时的 4.5 格
  const hcEn = buildHoverCardData(w, repair, true);
  const hcZh = buildHoverCardData(w, repair, false);
  assert.ok(hcEn.note.includes(String(ECON.repair.radius)), `EN repair note uses exact ${ECON.repair.radius}: ${hcEn.note}`);
  assert.ok(!hcEn.note.includes('4.5'), 'EN repair note no longer claims stale 4.5 tiles');
  assert.ok(hcZh.note.includes(String(ECON.repair.radius)), `ZH repair note uses exact ${ECON.repair.radius}: ${hcZh.note}`);

  // 2) 油料堆悬停 3D 爆破圈严格等于 BUILDINGS.fuel_depot.blastRadius (4.2)
  const depRing = computeHoverRangeVisual(w, depot);
  assert.equal(depRing?.radius, BUILDINGS.fuel_depot.blastRadius, '油料堆悬停爆破圈必须严格为 4.2 格');

  // 3) 驻军敌方堡垒悬停 3D 射程环准确包含 +2.2 驻防射程加成
  const bkrRing = computeHoverRangeVisual(w, bunker);
  assert.ok(bkrRing && bkrRing.radius >= 5.5 + TERRAIN_RULES.garrison.rangeBonus - 0.01, `驻军堡垒悬停射程环准确: ${JSON.stringify(bkrRing)}`);

  // 4) 放置电磁/激光塔超频预览严格遵守 TRICK_RULES.overchargeRadius (3.8t)，4.8 格处绝不虚报！
  const van = w.addUnit('player', 'vanguard', yard.tx + 6.5, yard.ty + 6.5);
  const nearSyn = computePlacementSynergy(w, 'player', 'laser', yard.tx + 7, yard.ty + 7);
  assert.ok(nearSyn.overchargeLinks.some(l => l.id === van.id), '3.8 格内正常触发英雄超频预览');
  const farSyn = computePlacementSynergy(w, 'player', 'laser', yard.tx + 11, yard.ty + 7);
  assert.equal(farSyn.overchargeLinks.length, 0, `超出 TRICK_RULES.overchargeRadius (${TRICK_RULES.overchargeRadius}t) 绝不虚报超频`);

  // 5) 静态校验 ui.js 已修复 this.minimap?.pingFocus → this.game.minimap?.pingFocus
  const uiSrc = fs.readFileSync(new URL('../src/render/ui.js', import.meta.url), 'utf8');
  assert.ok(!uiSrc.includes('this.minimap?.pingFocus'), 'ui.js 不应存在悬空的 this.minimap?.pingFocus 调用');
});
