// V187: 1–9 编队栏 (#groupBar) 即时军工编制与实时战态/产线悬停卡 + EN 零中文门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { buildControlGroupTooltipHtml } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V187: buildControlGroupTooltipHtml 精准汇总作战编队构成、DPS、EMP/铁幕/受击与残血态，EN 零中文', () => {
  const w = createSkirmish(18701, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const titan = w.addUnit('player', 'titan', yard.x + 4, yard.y + 1);
  const tank1 = w.addUnit('player', 'cheetah', yard.x + 6, yard.y + 1);
  const tank2 = w.addUnit('player', 'cheetah', yard.x + 7, yard.y + 1);
  titan.ironCurtain = TICK_RATE * 6;
  tank1.stun = TICK_RATE * 3;
  tank2.hp = Math.round(tank2.maxHp * 0.35);
  tank2.flash = 6;
  tank2.level = 1;

  const htmlEn = buildControlGroupTooltipHtml(w, '1', [titan.id, tank1.id, tank2.id], true);
  assert.ok(htmlEn.includes('GROUP 1 · SQUAD') && htmlEn.includes('×3'));
  assert.ok(htmlEn.includes('UNDER FIRE (1)'));
  assert.ok(htmlEn.includes('EMP 1'));
  assert.ok(htmlEn.includes('Iron 1'));
  assert.ok(htmlEn.includes('Wounded 1'));
  assert.ok(htmlEn.includes('Cheetah II MBT ×2') && htmlEn.includes('Aegis Titan Mech ×1'));
  assert.equal(CJK.test(htmlEn), false, 'EN squad control group tooltip has zero CJK');

  const htmlZh = buildControlGroupTooltipHtml(w, '1', [titan.id, tank1.id, tank2.id], false);
  assert.ok(htmlZh.includes('第 1 编队 · 作战编队') && htmlZh.includes('受击警报'));
});

test('V187: buildControlGroupTooltipHtml 准确显示建筑群在产进度、暂挂 ON HOLD 与断电状态', () => {
  const w = createSkirmish(18702, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const fac1 = w.addBuilding('player', 'factory', yard.x + 5, yard.y);
  const fac2 = w.addBuilding('player', 'factory', yard.x + 9, yard.y);
  fac1.queue = ['cheetah'];
  fac1.progress = 30;
  fac2.queue = ['prism'];
  fac2.prodPaused = true;

  const htmlEn = buildControlGroupTooltipHtml(w, '4', [fac1.id, fac2.id], true);
  assert.ok(htmlEn.includes('GROUP 4 · STRUCTURES') && htmlEn.includes('×2'));
  assert.ok(htmlEn.includes('On Hold 1'));
  assert.ok(htmlEn.includes('Producing') && htmlEn.includes('Cheetah II MBT'));
  assert.equal(CJK.test(htmlEn), false, 'EN structure control group tooltip has zero CJK');

  // 全部暂挂时提示 [Alt+P] 一键续产
  fac1.prodPaused = true;
  const holdOnlyEn = buildControlGroupTooltipHtml(w, '4', [fac1.id, fac2.id], true);
  assert.ok(holdOnlyEn.includes('2 production line(s) ON HOLD') && holdOnlyEn.includes('[Alt+P]'));
  assert.equal(CJK.test(holdOnlyEn), false);
});
