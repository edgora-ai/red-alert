// V84 回归测试：科技树前置一键跳转解析（深层链式追溯根前置建筑 + 所属建造页定位 + 已解锁项放行）

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { resolvePrereqJumpTarget } from '../src/render/ui.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V84 Tech-Tree Prerequisite Quick-Jump Tests:');

test('clicking a locked deep-tech unit walks up the prerequisite chain to the root buildable building', () => {
  const { world } = createMatch({ seed: 8401 });
  // 开局只有建造厂 + 精炼厂 + 电厂，没有兵营/战车厂/雷达/核电
  // 点选泰坦（需要 factory + radar + npower）→ 沿前置链一路追溯到当前立刻可造的「兵营」
  const jumpTitan = resolvePrereqJumpTarget(world, 'player', 'titan');
  assert.ok(jumpTitan, 'locked titan should produce a prerequisite jump target');
  assert.equal(jumpTitan.tab, 'buildings');
  assert.equal(jumpTitan.buildable, true, 'root prerequisite must be immediately buildable');
  assert.equal(jumpTitan.actionItem, 'barracks', 'missing factory -> barracks should resolve to buildable barracks');

  // 点选战车工厂（直接需要兵营）→ 指向兵营
  const jumpFactory = resolvePrereqJumpTarget(world, 'player', 'factory');
  assert.equal(jumpFactory?.missing, 'barracks');
  assert.equal(jumpFactory?.actionItem, 'barracks');
  assert.equal(jumpFactory?.tab, 'buildings');
});

test('unlocked items or insufficient-funds-only items return null (do not hijack normal produce)', () => {
  const { world } = createMatch({ seed: 8402 });
  // 电厂已解锁
  assert.equal(resolvePrereqJumpTarget(world, 'player', 'power'), null, 'unlocked building returns null');

  // 钱不够但前置满足的兵营也返回 null（交由正常资金不足提示处理）
  world.credits.player = 50;
  assert.equal(resolvePrereqJumpTarget(world, 'player', 'barracks'), null, 'insufficient funds only should return null');
});

console.log(`V84 passed (${passed} checks).`);
