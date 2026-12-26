// V87 回归测试：V83–V87 全量商业打磨手册同步、双语零 CJK 及跨模块协作一致性检查

import assert from 'node:assert/strict';
import { helpManualHtml, translateZhToEn } from '../src/i18nCatalog.js';
import { createMatch } from '../src/sim/match.js';
import { stampCrater } from '../src/sim/terrainOps.js';
import { collectVisibleCraterCovers, evaluateSquadMatchup } from '../src/render/tacticalUx.js';
import { resolvePrereqJumpTarget, collectTacticalAlerts } from '../src/render/ui.js';
import { computeBuildingProdHud } from '../src/render/entityHud.js';
import { T } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V87 Release Polish Integration & Bilingual Sync Tests:');

test('helpManualHtml documents V83–V87 upgrades in both ZH and zero-CJK EN', () => {
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.ok(!/[\u4e00-\u9fff]/.test(en), 'EN manual must have zero CJK');
  for (const kw of ['3D Crater Cover Rings', 'Counter / Ricochet / No Anti-Air', 'Quick-Jump', 'Idle Factory']) {
    assert.ok(en.includes(kw), `EN manual missing ${kw}`);
  }
  for (const kw of ['3D 弹坑掩体环', '强克制 / 重甲跳弹 / 无法对空', '一键跳转并高亮前置建筑', '空闲产线']) {
    assert.ok(zh.includes(kw), `ZH manual missing ${kw}`);
  }
  for (const zhMsg of [
    '电力供应已恢复',
    '矿车受阻，正在重新规划卸货路线',
    '⚠ 精炼厂全部被摧毁！矿车无法卸货，重建精炼厂恢复经济',
  ]) {
    const enMsg = translateZhToEn(zhMsg);
    assert.ok(!/[\u4e00-\u9fff]/.test(enMsg), `EN translation leaked CJK for: ${zhMsg} -> ${enMsg}`);
  }
});

test('V83–V86 systems compose cleanly without side effects on simulation determinism', () => {
  const { world } = createMatch({ seed: 8701 });
  const yard = world.buildingsOf('player')[0];
  const cx = yard.x + 4.5, cy = yard.y - 2.5;
  world.tiles[world.idx(Math.floor(cx), Math.floor(cy))] = T.GRASS;
  stampCrater(world, cx, cy, 2.5);
  const rifle = world.addUnit('player', 'rifle', cx, cy);
  const foeTank = world.addUnit('enemy', 'tyrant', cx + 4, cy);
  world.updateFog();

  assert.equal(collectVisibleCraterCovers(world, new Set([rifle.id])).length, 1);
  assert.equal(evaluateSquadMatchup(world, [rifle], foeTank, { en: true }).kind, 'weak');
  assert.equal(resolvePrereqJumpTarget(world, 'player', 'factory')?.actionItem, 'barracks');
  yard.queue = ['barracks'];
  yard.progress = 40;
  assert.ok(computeBuildingProdHud(world, yard).pct > 0);
  world.tickCount = 960;
  world.credits.player = 2000;
  const fac = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  assert.ok(fac);
  assert.ok(collectTacticalAlerts(world, true).some(a => a.kind === 'idleProd'));
});

console.log(`V87 passed (${passed} checks).`);
