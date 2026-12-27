// V182: 普通/困难 AI 受袭残血矿车避险回厂 + 核心建筑受损自动挂机抢修（简单 AI 禁用）+ V179–V182 手册同步
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V182: 普通/困难 AI 在矿车受袭残血时主动避险回厂卸矿/撤修，并自动抢修受损建造厂；简单 AI 保持克制', () => {
  const w = createSkirmish(18201, 'plains', GAME_MODES.classic);
  const aiHard = new Commander(w, 'enemy', 'hard');
  const yard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'refinery', yard.x - 4, yard.y);
  w.credits.enemy = 2000;

  // 矿车载矿受袭残血 -> 自动触发 returnOre 逃离矿区
  const harv = w.unitsOf('enemy').find(u => u.type === 'harvester') || w.addUnit('enemy', 'harvester', yard.x - 10, yard.y - 6);
  harv.hp = Math.round(harv.maxHp * 0.45);
  harv.flash = 8;
  harv.load = 350;
  harv.harvest = { state: 'mining' };

  // 建造厂受损 <65% -> 自动开启 repairSelf
  yard.hp = Math.round(yard.maxHp * 0.5);
  yard.repairSelf = false;

  aiHard.manageHarvesterAndBaseSurvival();
  assert.equal(harv.harvest?.state, 'toRefinery', 'Hard AI pulls harassed loaded Harvester back to Refinery');
  assert.equal(yard.repairSelf, true, 'Hard AI self-repairs damaged Construction Yard');

  // 简单 AI 不触发抢修
  const wEasy = createSkirmish(18202, 'plains', GAME_MODES.classic);
  const aiEasy = new Commander(wEasy, 'enemy', 'easy');
  const eYard = wEasy.buildingsOf('enemy').find(b => b.type === 'yard');
  eYard.hp = Math.round(eYard.maxHp * 0.4);
  wEasy.credits.enemy = 2000;
  aiEasy.manageHarvesterAndBaseSurvival();
  assert.equal(!!eYard.repairSelf, false, 'Easy AI remains forgiving without auto base repair');
});

test('V182: Field Manual 完整同步 V179–V182 且 EN 零中文残留', () => {
  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(enManual.includes('V73–V150') && /V(18[2-9]|19\d|[2-9]\d\d)/.test(enManual));
  assert.ok(enManual.includes('Multi-Building Bulk Action Bar') && enManual.includes('Retreat Wounded'));
  assert.equal(CJK.test(enManual), false, 'EN manual V182 has zero CJK');
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑') && /V(18[2-9]|19\d|[2-9]\d\d)/.test(zhManual));
});
