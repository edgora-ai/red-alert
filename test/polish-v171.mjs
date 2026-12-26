// V171: 1–9 编队栏 prodState='hold' 暂挂态区分 + 底部指挥坞单选 [⏸ HOLD] / ⚡ EMP Ns / 🛡 IRON Ns 读秒遥测
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computeControlGroupSummary, formatDockSingleStatus } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V171: 绑定产线的编队在全部排队建筑 ON HOLD 时准确报告 prodState="hold"，恢复后回到 "busy"', () => {
  const w = createSkirmish(17101, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const fac = w.addBuilding('player', 'factory', yard.x + 5, yard.y);
  w.credits.player = 5000;
  w.issueCommand('player', { type: 'produce', item: 'cheetah', n: 1 });
  const groups = { '4': [fac.id] };

  let s = computeControlGroupSummary(w, groups, new Set([fac.id]), 'player')[0];
  assert.equal(s.prodState, 'busy');

  w.issueCommand('player', { type: 'toggleHoldProd', id: fac.id });
  s = computeControlGroupSummary(w, groups, new Set([fac.id]), 'player')[0];
  assert.equal(s.prodState, 'hold', 'Paused queued factory reports hold instead of busy');

  w.issueCommand('player', { type: 'toggleHoldProd', id: fac.id });
  s = computeControlGroupSummary(w, groups, new Set([fac.id]), 'player')[0];
  assert.equal(s.prodState, 'busy');
});

test('V171: formatDockSingleStatus 实时呈现 [⏸ HOLD]、⚡ EMP Ns 与 🛡 IRON Ns，EN 零中文残留', () => {
  const w = createSkirmish(17102, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  yard.prodPaused = true;
  const yEn = formatDockSingleStatus(w, yard, true);
  const yZh = formatDockSingleStatus(w, yard, false);
  assert.ok(yEn.title.includes('[⏸ HOLD]'));
  assert.ok(yZh.title.includes('[⏸暂挂]'));
  assert.equal(CJK.test(`${yEn.title} ${yEn.meta}`), false);

  const titan = w.addUnit('player', 'titan', yard.x + 3, yard.y);
  titan.stun = Math.round(TICK_RATE * 2.5);
  titan.ironCurtain = Math.round(TICK_RATE * 4.1);
  const tEn = formatDockSingleStatus(w, titan, true);
  const tZh = formatDockSingleStatus(w, titan, false);
  assert.ok(tEn.meta.includes('⚡ EMP 3s') && tEn.meta.includes('🛡 IRON 5s'));
  assert.ok(tZh.meta.includes('⚡ EMP瘫痪 3s') && tZh.meta.includes('🛡 铁幕 5s'));
  assert.equal(CJK.test(`${tEn.title} ${tEn.meta}`), false);
});
