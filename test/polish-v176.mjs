// V176: 侧栏建造卡 (computeBuildGridCardMeta) 排除手动断电建筑余电虚警 + 暂挂 ⏸ / 断电 ⏻ 徽章与进度条着色
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computeBuildGridCardMeta } from '../src/render/ui.js';

test('V176: 手动断电高耗电建筑后，侧栏余电 sparePower 同步恢复，不再误报 Low Pwr 虚警', () => {
  const w = createSkirmish(17601, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const radar = w.addBuilding('player', 'radar', yard.x + 5, yard.y); // -50⚡
  w.tick();
  const before = computeBuildGridCardMeta(w, 'player').sparePower;

  // 手动断电雷达站，余电应精确上升 +50⚡ 与 world.power 一致
  w.issueCommand('player', { type: 'togglePower', id: radar.id });
  w.tick();
  const after = computeBuildGridCardMeta(w, 'player').sparePower;
  assert.equal(after - before, 50);
  assert.equal(after, w.power.player.supply - w.power.player.demand);
});

test('V176: 产线暂挂/断电时 buildGridCardMeta 准确区分 holdState (active / hold / offline)', () => {
  const w = createSkirmish(17602, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const fac = w.addBuilding('player', 'factory', yard.x + 5, yard.y);
  w.credits.player = 6000;
  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 2 });

  assert.equal(computeBuildGridCardMeta(w, 'player').holdState.get('cheetah'), 'active');

  w.issueCommand('player', { type: 'toggleHoldProd', id: fac.id });
  const mHold = computeBuildGridCardMeta(w, 'player');
  assert.equal(mHold.holdState.get('cheetah'), 'hold');
  assert.equal(mHold.counts.get('cheetah'), 2);

  // 若另有第二座活跃工厂同时排产同款单位，整体仍为 active
  const fac2 = w.addBuilding('player', 'factory', yard.x + 9, yard.y);
  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 });
  assert.equal(computeBuildGridCardMeta(w, 'player').holdState.get('cheetah'), 'active');

  // 两座均断电时转为 offline
  w.issueCommand('player', { type: 'togglePower', ids: [fac.id, fac2.id] });
  assert.equal(computeBuildGridCardMeta(w, 'player').holdState.get('cheetah'), 'offline');
});
