// V86 回归测试：选中编队悬停敌军实时克制/跳弹/防空倍率判定 + #hoverCard & #smartIntent 双语零 CJK 验证

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { evaluateSquadMatchup, resolveSmartIntent } from '../src/render/tacticalUx.js';
import { buildHoverCardData } from '../src/render/ui.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V86 Squad Counter Matchup Hover Readability Tests:');

test('evaluateSquadMatchup distinguishes counter (130%), heavy ricochet (40%), and cannot-hit-air cleanly', () => {
  const { world } = createMatch({ seed: 8601 });
  const yard = world.buildingsOf('player')[0];
  const rifle = world.addUnit('player', 'rifle', yard.x + 2, yard.y - 2);
  const tank = world.addUnit('player', 'cheetah', yard.x + 3, yard.y - 2);
  const hunter = world.addUnit('player', 'hunter', yard.x + 4, yard.y - 2);
  const foeTank = world.addUnit('enemy', 'tyrant', yard.x + 7, yard.y - 2);
  const foeKirov = world.addUnit('enemy', 'kirov', yard.x + 8, yard.y - 2);
  world.updateFog();

  // 1) 步兵打敌重坦 → 40% 跳弹提示
  const mRicEn = evaluateSquadMatchup(world, [rifle], foeTank, { en: true });
  assert.equal(mRicEn.kind, 'weak');
  assert.equal(mRicEn.pct, 40);
  assert.ok(/RICOCHET 40%/i.test(mRicEn.label));
  assert.ok(!/[\u4e00-\u9fff]/.test(mRicEn.label), 'EN ricochet matchup must have zero CJK');

  const mRicZh = evaluateSquadMatchup(world, [rifle], foeTank, { en: false });
  assert.ok(mRicZh.label.includes('跳弹 40%'));

  // 2) 防空猎手打敌基洛夫 → 130% 强克制
  const mAaEn = evaluateSquadMatchup(world, [hunter], foeKirov, { en: true });
  assert.equal(mAaEn.kind, 'strong');
  assert.equal(mAaEn.pct, 130);
  assert.ok(/COUNTER 130%/i.test(mAaEn.label));
  assert.ok(!/[\u4e00-\u9fff]/.test(mAaEn.label), 'EN counter matchup must have zero CJK');

  // 3) 纯地面主战坦克悬停敌基洛夫 → 无法对空
  const mNoAaEn = evaluateSquadMatchup(world, [tank], foeKirov, { en: true });
  assert.equal(mNoAaEn.kind, 'cannotHit');
  assert.equal(mNoAaEn.tone, 'danger');
  assert.ok(/NO ANTI-AIR/i.test(mNoAaEn.label));
  assert.ok(!/[\u4e00-\u9fff]/.test(mNoAaEn.label));

  // #smartIntent 同步给出防空警示
  const noAaIntent = resolveSmartIntent(world, [tank], foeKirov, foeKirov.x, foeKirov.y, { en: true });
  assert.equal(noAaIntent?.kind, 'noAA');
  assert.ok(!/[\u4e00-\u9fff]/.test(noAaIntent.label + noAaIntent.sub));

  // #hoverCard 附带 matchup chip（均势 100% 隐藏以免冗余）
  const hcWeak = buildHoverCardData(world, foeTank, true, [rifle]);
  assert.equal(hcWeak?.matchup?.kind, 'weak');
  const hcEven = buildHoverCardData(world, foeTank, true, [tank]);
  assert.equal(hcEven?.matchup, null, '100% even matchup stays clean without clutter chip');
});

console.log(`V86 passed (${passed} checks).`);
