// V188: 小地图悬停实时情报升级（在产进度/暂挂/断电、防御塔与修理厂、英雄/旗舰、矿车矿载 + 敌方迷雾与隐私零泄露）
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, ECON, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { resolveMinimapHoverLabel } from '../src/render/minimap.js';

const CJK = /[\u4e00-\u9fff]/;

test('V188: 己方生产建筑/修理厂/防御塔悬停显示实时产线、ON HOLD、断电与耐久，敌方建筑绝不泄露队列或暂挂态', () => {
  const w = createSkirmish(18801, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const fac = w.addBuilding('player', 'factory', yard.x + 8, yard.y);
  fac.queue = ['cheetah', 'prism'];
  fac.progress = 80;

  const prodEn = resolveMinimapHoverLabel(w, fac.x, fac.y, true);
  assert.ok(prodEn.includes('War Factory') && prodEn.includes('Cheetah II MBT') && prodEn.includes('+1'));
  assert.equal(CJK.test(prodEn), false);

  fac.prodPaused = true;
  const holdEn = resolveMinimapHoverLabel(w, fac.x, fac.y, true);
  assert.ok(holdEn.includes('ON HOLD'));
  assert.equal(CJK.test(holdEn), false);

  fac.poweredOff = true;
  const offEn = resolveMinimapHoverLabel(w, fac.x, fac.y, true);
  assert.ok(offEn.includes('Powered Off'));
  assert.equal(CJK.test(offEn), false);

  // 可见敌方工厂绝不泄露其队列、暂挂或断电内部态，仅允许展示公开的 EMP / 受损 HP
  const foeFac = w.addBuilding('enemy', 'factory', yard.x + 18, yard.y - 14);
  foeFac.queue = ['apoc'];
  foeFac.prodPaused = true;
  foeFac.poweredOff = true;
  foeFac.hp = Math.round(foeFac.maxHp * 0.5);
  const scout = w.addUnit('player', 'sniper', foeFac.x - 2, foeFac.y);
  scout.holdFire = true;
  for (let i = 0; i < 8; i++) w.tick();
  const foeEn = resolveMinimapHoverLabel(w, foeFac.x, foeFac.y, true);
  assert.ok(foeEn && foeEn.includes('Enemy War Factory') && /HP \d+%/.test(foeEn), `Got: ${foeEn}`);
  assert.equal(foeEn.includes('ON HOLD'), false, 'Never leaks enemy hold state');
  assert.equal(foeEn.includes('Powered Off'), false, 'Never leaks enemy offline state');
  assert.equal(foeEn.includes('Apocalypse'), false, 'Never leaks enemy production queue');
  assert.equal(CJK.test(foeEn), false);
});

test('V188: 小地图悬停可见英雄/空中旗舰（含 EMP/铁幕）与矿车实时载矿百分比，迷雾内敌方旗舰不泄露', () => {
  const w = createSkirmish(18802, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const kirov = w.addUnit('enemy', 'kirov', yard.x + 3, yard.y - 3);
  kirov.stun = TICK_RATE * 4;
  for (let i = 0; i < 8; i++) w.tick();
  const kEn = resolveMinimapHoverLabel(w, kirov.x, kirov.y, true);
  assert.ok(kEn && kEn.includes('Enemy Kirov Airship') && kEn.includes('EMP'), `Got: ${kEn}`);
  assert.equal(CJK.test(kEn), false);

  // 迷雾深处的敌方旗舰返回 null
  const hiddenKirov = w.addUnit('enemy', 'kirov', w.w - 8, 8);
  assert.equal(resolveMinimapHoverLabel(w, hiddenKirov.x, hiddenKirov.y, true), null);

  // 远离建筑的己方矿车显示实时载矿率
  const harv = w.addUnit('player', 'harvester', yard.x + 16, yard.y - 16);
  harv.load = Math.round(ECON.loadAmount * 0.72);
  harv.harvest = { state: 'harvesting' };
  for (let i = 0; i < 8; i++) w.tick();
  const hEn = resolveMinimapHoverLabel(w, harv.x, harv.y, true);
  assert.ok(hEn && hEn.includes('Friendly') && /Ore \d+%/.test(hEn), `Got: ${hEn}`);
  assert.equal(CJK.test(hEn), false);
});
