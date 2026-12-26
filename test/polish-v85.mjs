// V85 回归测试：3D 建筑头顶产线进度条数据（己方/观战可见、严守敌军迷雾、低电与就绪态）+ 空闲产线宏观防爆钱提醒

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeBuildingProdHud } from '../src/render/entityHud.js';
import { collectTacticalAlerts } from '../src/render/ui.js';
import { BUILDINGS, buildTicks } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V85 Diegetic 3D Production Progress & Idle Facility Alert Tests:');

test('computeBuildingProdHud exposes live progress for friendly/spectator buildings and hides enemy production', () => {
  const { world } = createMatch({ seed: 8501 });
  const myYard = world.buildingsOf('player').find(b => b.type === 'yard');
  const foeYard = world.buildingsOf('enemy').find(b => b.type === 'yard');

  // 空队列返回 null
  assert.equal(computeBuildingProdHud(world, myYard), null);

  // 己方正在建造兵营：进度准确且不泄露敌军
  myYard.queue = ['barracks', 'power'];
  myYard.progress = Math.floor(buildTicks(BUILDINGS.barracks) * 0.5);
  foeYard.queue = ['barracks'];
  foeYard.progress = 50;

  const pHud = computeBuildingProdHud(world, myYard);
  assert.ok(pHud, 'producing friendly yard exposes prod HUD');
  assert.ok(pHud.pct >= 48 && pHud.pct <= 52, `expected ~50%, got ${pHud.pct}`);
  assert.equal(pHud.count, 2);
  assert.equal(pHud.ready, false);

  assert.equal(computeBuildingProdHud(world, foeYard), null, 'enemy production must never leak in non-spectator mode');

  // 观战模式可见敌方进度
  world.spectating = true;
  assert.ok(computeBuildingProdHud(world, foeYard), 'spectator mode can inspect enemy production');
  world.spectating = false;

  // 完工待放置态 → ready=true, pct=100
  myYard.progress = buildTicks(BUILDINGS.barracks);
  world.sides.player.placing = 'barracks';
  const rHud = computeBuildingProdHud(world, myYard);
  assert.equal(rHud.ready, true);
  assert.equal(rHud.pct, 100);
});

test('collectTacticalAlerts surfaces bilingual idleProd nudge when credits >= $1200 after 30s', () => {
  const { world } = createMatch({ seed: 8502 });
  const yard = world.buildingsOf('player')[0];
  const fac = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  assert.ok(fac, 'factory placed');
  world.credits.player = 2200;

  // 开局前 30s 不骚扰
  world.tickCount = 300;
  assert.equal(collectTacticalAlerts(world, true).some(a => a.kind === 'idleProd'), false);

  // 30s 后资金充裕且战车厂空闲 → 出现可点击提醒
  world.tickCount = 960;
  const enAlerts = collectTacticalAlerts(world, true);
  const idleEn = enAlerts.find(a => a.kind === 'idleProd');
  assert.ok(idleEn, 'idle factory alert shown after 30s with $2200');
  assert.equal(idleEn.tab, 'vehicles');
  assert.ok(!/[\u4e00-\u9fff]/.test(idleEn.label + idleEn.sub), 'EN idleProd alert must have zero CJK');

  const zhAlerts = collectTacticalAlerts(world, false);
  const idleZh = zhAlerts.find(a => a.kind === 'idleProd');
  assert.ok(idleZh?.label.includes('战车厂空闲'));

  // 一旦排产，提醒立刻消失
  fac.queue.push('cheetah');
  assert.equal(collectTacticalAlerts(world, true).some(a => a.kind === 'idleProd'), false);
});

console.log(`V85 passed (${passed} checks).`);
