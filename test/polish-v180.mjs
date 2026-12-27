// V180: 混编部队一键剥离撤修伤兵 (collectWoundedUnitIds + ↩ 按钮) + 多选建筑微操格右键直接触发挂机维修
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectWoundedUnitIds } from '../src/render/ui.js';

test('V180: collectWoundedUnitIds 精准筛选 <=50% 血量己方单位，排除健康单位、敌军与建筑', () => {
  const w = createSkirmish(18001, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  yard.hp = yard.maxHp * 0.3;
  const tOk = w.addUnit('player', 'cheetah', yard.x + 3, yard.y);
  const tHurt = w.addUnit('player', 'cheetah', yard.x + 4, yard.y);
  tHurt.hp = Math.round(tHurt.maxHp * 0.45);
  const foeHurt = w.addUnit('enemy', 'tyrant', yard.x + 6, yard.y);
  foeHurt.hp = Math.round(foeHurt.maxHp * 0.3);

  const ids = collectWoundedUnitIds(w, new Set([yard.id, tOk.id, tHurt.id, foeHurt.id]), 0.5);
  assert.deepEqual(ids, [tHurt.id]);

  // 确认 hudPanels / hudBindings 接线了 data-retreat-wounded 与建筑微操格右键 repairBuilding
  const panelSrc = fs.readFileSync('src/render/hudPanels.js', 'utf8');
  const bindSrc = fs.readFileSync('src/render/hudBindings.js', 'utf8');
  assert.ok(panelSrc.includes('data-retreat-wounded="1"') && bindSrc.includes("ent.kind === 'building'") && bindSrc.includes("type: 'repairBuilding'"));
});
