// V185: 底部指挥坞多选建筑集群精准摘要 (formatDockMultiStatus) + 暂挂建筑上下文按钮直切 RESUME [Alt+P]
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { formatDockMultiStatus } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V185: 多选建筑集群显示 STRUCTURES ×N 与暂挂/断电/产线摘要（绝不误显 Combat 0），多选部队显示伤兵计数', () => {
  const w = createSkirmish(18501, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const f1 = w.addBuilding('player', 'factory', yard.x + 5, yard.y);
  const f2 = w.addBuilding('player', 'factory', yard.x + 9, yard.y);
  f1.prodPaused = true;
  f2.poweredOff = true;

  const bEn = formatDockMultiStatus(w, [f1, f2], true);
  const bZh = formatDockMultiStatus(w, [f1, f2], false);
  assert.equal(bEn.title, 'STRUCTURES ×2');
  assert.ok(bEn.meta.includes('⏸ Hold 1') && bEn.meta.includes('⏻ Off 1') && bEn.meta.includes('Prod 2'));
  assert.equal(bEn.meta.includes('Combat 0'), false);
  assert.equal(CJK.test(`${bEn.title} ${bEn.meta}`), false);
  assert.equal(bZh.title, '建筑集群 ×2');

  const t1 = w.addUnit('player', 'cheetah', yard.x + 3, yard.y + 3);
  const t2 = w.addUnit('player', 'titan', yard.x + 4, yard.y + 3);
  t1.hp = Math.round(t1.maxHp * 0.4);
  const uEn = formatDockMultiStatus(w, [t1, t2], true);
  assert.equal(uEn.title, 'SQUAD ×2');
  assert.ok(uEn.meta.includes('Combat 2') && uEn.meta.includes('Hurt 1'));
  assert.equal(CJK.test(`${uEn.title} ${uEn.meta}`), false);
});
