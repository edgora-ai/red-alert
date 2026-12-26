// V177: 单选详情栏 (#selinfo) 实时读秒战斗状态徽章（EMP / 铁幕 / 聚变冲锋 / 超频 / 暂挂 / 断电）+ EN 零中文门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectSelectionStatusBadges } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V177: collectSelectionStatusBadges 精准输出单位 EMP/铁幕/聚变冲锋/超频 读秒与建筑 ⏸ On Hold / ⏻ Powered Off', () => {
  const w = createSkirmish(17701, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const apoc = w.addUnit('player', 'apoc', yard.x + 4, yard.y);
  apoc.stun = Math.round(TICK_RATE * 2.2);
  apoc.ironCurtain = Math.round(TICK_RATE * 4.4);
  apoc.juggernaut = Math.round(TICK_RATE * 3.1);
  apoc.overclock = Math.round(TICK_RATE * 5.0);

  const enU = collectSelectionStatusBadges(w, apoc, true).map(b => b.text);
  const zhU = collectSelectionStatusBadges(w, apoc, false).map(b => b.text);
  assert.ok(enU.includes('⚡ EMP 3s'));
  assert.ok(enU.includes('🛡 Iron Curtain 5s (-70%)'));
  assert.ok(enU.includes('🔥 Fusion Rush 4s'));
  assert.ok(enU.includes('⚡ Overclock 5s'));
  assert.ok(zhU.includes('⚡ EMP 瘫痪 3s') && zhU.includes('🛡 铁幕 5s (-70%)'));
  assert.equal(CJK.test(enU.join(' ')), false);

  yard.prodPaused = true;
  assert.ok(collectSelectionStatusBadges(w, yard, true).some(b => b.text === '⏸ On Hold'));
  assert.ok(collectSelectionStatusBadges(w, yard, false).some(b => b.text === '⏸ 生产暂挂'));

  yard.poweredOff = true;
  const offEn = collectSelectionStatusBadges(w, yard, true).map(b => b.text);
  assert.ok(offEn.includes('⏻ Powered Off') && !offEn.includes('⏸ On Hold'));
  assert.equal(CJK.test(offEn.join(' ')), false);
});
