// V179: 多选己方建筑批量控制栏 (collectMultiBuildingActions: ⏸ 暂挂 / 🔁 循环 / ⏻ 断电节能 / 🔧 维修) + EN 零中文
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectMultiBuildingActions } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V179: 多选战车工厂集群输出完整批量操作（暂挂/循环/断电/维修），混选单位时不误触发', () => {
  const w = createSkirmish(17901, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const f1 = w.addBuilding('player', 'factory', yard.x + 5, yard.y);
  const f2 = w.addBuilding('player', 'factory', yard.x + 9, yard.y);
  f1.hp = f1.maxHp * 0.6;
  w.credits.player = 6000;
  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 2 });

  // 混入单位时返回 null
  const tank = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 3);
  assert.equal(collectMultiBuildingActions(w, [f1, tank], true), null);

  const resEn = collectMultiBuildingActions(w, [f1, f2], true);
  const resZh = collectMultiBuildingActions(w, [f1, f2], false);
  assert.ok(resEn && resEn.header === 'Structures 2');
  assert.deepEqual(resEn.actions.map(a => a.kind), ['hold', 'loop', 'power', 'repair']);
  assert.ok(resEn.actions.find(a => a.kind === 'power').label.includes('-60⚡'));
  assert.equal(CJK.test(`${resEn.header} ${resEn.actions.map(a => `${a.label} ${a.tip}`).join(' ')}`), false);
  assert.ok(resZh.header === '建筑群 2');

  // 暂挂并断电后标签自动切换为 ▶ Resume / ⏻ Restore
  w.issueCommand('player', { type: 'toggleHoldProd', ids: [f1.id, f2.id] });
  const held = collectMultiBuildingActions(w, [f1, f2], true);
  assert.ok(held.actions.find(a => a.kind === 'hold').label.includes('▶ Resume'));
});
