// V167: 3D 头顶 ⚡EMP 瘫痪倒计时 & 🛡IRON 铁幕护甲倒计时状态微章（单位 + 建筑，按整数秒防抖重绘，EN 零中文残留）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { computeEntityStatusChips } from '../src/render/entityHud.js';

const CJK = /[\u4e00-\u9fff]/;

test('V167: EMP 瘫痪在单位与防御塔建筑上实时生成 ⚡EMP Ns / ⚡瘫痪 Ns 3D 状态微章', () => {
  const w = createSkirmish(16701, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const tank = w.addUnit('enemy', 'tyrant', yard.x + 6, yard.y);
  const turret = w.addBuilding('enemy', 'tesla', yard.x + 8, yard.y);
  tank.stun = Math.round(TICK_RATE * 3.4);   // 4s
  turret.stun = Math.round(TICK_RATE * 2.1); // 3s

  const uEn = computeEntityStatusChips(w, tank, true);
  const uZh = computeEntityStatusChips(w, tank, false);
  const bEn = computeEntityStatusChips(w, turret, true);
  const bZh = computeEntityStatusChips(w, turret, false);

  assert.equal(uEn[0].text, '⚡EMP 4s');
  assert.equal(uZh[0].text, '⚡瘫痪 4s');
  assert.equal(bEn[0].text, '⚡EMP 3s');
  assert.equal(bZh[0].text, '⚡瘫痪 3s');
  assert.equal(CJK.test(uEn.map(c => c.text).join(' ') + bEn.map(c => c.text).join(' ')), false);

  // 清除瘫痪后微章立即消失
  tank.stun = 0;
  turret.stun = 0;
  assert.equal(computeEntityStatusChips(w, tank, true).some(c => c.text.includes('EMP')), false);
  assert.equal(computeEntityStatusChips(w, turret, true).some(c => c.text.includes('EMP')), false);
});

test('V167: 铁幕保护在作战单位上生成 🛡IRON Ns / 🛡铁幕 Ns 微章，且 entityHud 严守零 w.spectating 约束', () => {
  const w = createSkirmish(16702, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const titan = w.addUnit('player', 'titan', yard.x + 4, yard.y);
  titan.ironCurtain = Math.round(TICK_RATE * 4.5); // 5s

  const enChips = computeEntityStatusChips(w, titan, true);
  const zhChips = computeEntityStatusChips(w, titan, false);
  assert.ok(enChips.some(c => c.text === '🛡IRON 5s'));
  assert.ok(zhChips.some(c => c.text === '🛡铁幕 5s'));
  assert.equal(CJK.test(enChips.map(c => c.text).join(' ')), false);

  // 双状态并存（同时被铁幕+EMP）时双徽章均输出且 EN 零中文
  titan.stun = Math.round(TICK_RATE * 1.2);
  const bothEn = computeEntityStatusChips(w, titan, true).map(c => c.text);
  assert.ok(bothEn.includes('⚡EMP 2s') && bothEn.includes('🛡IRON 5s'));

  const src = fs.readFileSync('src/render/entityHud.js', 'utf8');
  assert.equal(src.includes('w.spectating'), false, 'entityHud.js must never use w.spectating');
});
