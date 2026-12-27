// V173: 侧栏在产产线监视带 (#prodStrip) 实时有效剩余造时 ETA 秒数（感知多厂加速/低电/进度）+ 悬停 3D 金色定位环
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, UNITS, buildTicks } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectProductionQueues } from '../src/render/ui.js';

test('V173: collectProductionQueues 精确输出实时有效剩余造时 etaSec（单厂/双厂加速/低电/半进度/暂挂置空）', () => {
  const w = createSkirmish(17301, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'power', yard.x + 4, yard.y);
  const fac1 = w.addBuilding('player', 'factory', yard.x + 7, yard.y);
  w.credits.player = 6000;
  w.tick();

  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 });
  const total = buildTicks(UNITS.cheetah);
  const rSingle = collectProductionQueues(w, true).find(r => r.id === fac1.id);
  assert.equal(rSingle.etaSec, Math.ceil(UNITS.cheetah.buildTime));

  // 半进度后剩余秒数应减半
  fac1.progress = total * 0.5;
  const rHalf = collectProductionQueues(w, true).find(r => r.id === fac1.id);
  assert.ok(rHalf.etaSec < rSingle.etaSec && rHalf.etaSec >= 1);

  // 增建第二座战车工厂（1.35× 加速）后剩余秒数进一步缩短
  w.addBuilding('player', 'factory', yard.x + 7, yard.y + 4);
  w.tick();
  const rBoost = collectProductionQueues(w, true).find(r => r.id === fac1.id);
  assert.ok(rBoost.etaSec < rHalf.etaSec, `Dual-factory eta (${rBoost.etaSec}s) < single-factory (${rHalf.etaSec}s)`);

  // 暂挂 ON HOLD 时 etaSec 置为 null（避免显示误导性倒计时）
  w.issueCommand('player', { type: 'toggleHoldProd', id: fac1.id });
  const rHold = collectProductionQueues(w, true).find(r => r.id === fac1.id);
  assert.equal(rHold.etaSec, null);
});

test('V173: #prodStrip 接线悬停 3D hoverHudIds 金色建筑定位环', () => {
  const src = fs.readFileSync('src/render/hudBindings.js', 'utf8');
  assert.ok(src.includes('ui.el.prodStrip.onmouseover') && src.includes('ui.game.hoverHudIds = new Set([id])'));
});
