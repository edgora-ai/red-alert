// V81 回归测试：英雄连风格弹坑战术掩体（减伤/抗压/无视喷火/快照保存）+ 重甲跳弹可读性飘字

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { splashDamage, applyDamage } from '../src/sim/combat.js';
import { CRATER_RULES, stampCrater, unitInCraterCover } from '../src/sim/terrainOps.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { computeEntityCombatStats } from '../src/render/ui.js';
import { formatFloatingCallout } from '../src/render/floatingText.js';
import { T, WEAPONS } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V81 Crater Tactical Cover & Ricochet Readability Tests:');

test('heavy splash stamps craters, merges nearby impacts, skips water/flame, and caps at 48', () => {
  const { world } = createMatch({ seed: 8101 });
  // 清空预设初始位置并挑一片空草地
  const cx = 36.5, cy = 36.5;
  world.tiles[world.idx(36, 36)] = T.GRASS;
  world.tiles[world.idx(30, 30)] = T.WATER;

  // 火焰溅射不留弹坑
  splashDamage(world, cx, cy, { dmg: 20, dtype: 'flame', splash: 2.2 }, null, 'enemy');
  assert.equal(world.craters.length, 0, 'flame splash should not stamp crater');

  // 水面不留弹坑
  assert.equal(stampCrater(world, 30.5, 30.5, 2.5), null, 'water tile should not receive crater');

  // 重炮溅射落坑并自动合并邻近坑洞
  splashDamage(world, cx, cy, { dmg: 80, dtype: 'shell', splash: 2.4 }, null, 'enemy');
  assert.equal(world.craters.length, 1, 'heavy shell splash should stamp a crater');
  const firstR = world.craters[0].r;
  splashDamage(world, cx + 0.5, cy + 0.3, { dmg: 120, dtype: 'shell', splash: 3.4 }, null, 'enemy');
  assert.equal(world.craters.length, 1, 'nearby blast should merge instead of stacking craters');
  assert.ok(world.craters[0].r > firstR, 'merged crater should expand to larger blast radius');

  // 上限 48 防止无限增长
  for (let i = 0; i < 60; i++) {
    const x = 10 + (i % 12) * 3.1;
    const y = 10 + Math.floor(i / 12) * 3.1;
    world.tiles[world.idx(Math.floor(x), Math.floor(y))] = T.GRASS;
    stampCrater(world, x, y, 2.0);
  }
  assert.ok(world.craters.length <= CRATER_RULES.maxCraters, `craters capped at ${CRATER_RULES.maxCraters}`);
});

test('crater cover protects ground infantry (-25% dmg, -35% suppression) but not tanks or vs flame', () => {
  const { world } = createMatch({ seed: 8102 });
  const cx = 34.5, cy = 34.5;
  world.tiles[world.idx(34, 34)] = T.GRASS;
  world.tiles[world.idx(42, 34)] = T.GRASS;
  stampCrater(world, cx, cy, 2.4);

  const infCover = world.addUnit('player', 'rifle', cx + 0.2, cy);
  const infOpen = world.addUnit('player', 'rifle', 42.5, 34.5);
  const tankInCrater = world.addUnit('player', 'cheetah', cx - 0.2, cy);
  const attacker = world.addUnit('enemy', 'rifle', cx + 3.0, cy);
  const flamer = world.addUnit('enemy', 'flamer', cx + 2.5, cy);

  assert.equal(unitInCraterCover(world, infCover), true, 'infantry in crater has cover');
  assert.equal(unitInCraterCover(world, infOpen), false, 'infantry outside crater has no cover');
  assert.equal(unitInCraterCover(world, tankInCrater), false, 'vehicles do not gain infantry crater cover');
  assert.equal(computeEntityCombatStats(world, infCover).inCraterCover, true);
  assert.equal(computeEntityCombatStats(world, infOpen).inCraterCover, false);

  // 普通子弹：弹坑内减伤 25% 且压制积累 -35%
  const hp0Cover = infCover.hp, hp0Open = infOpen.hp;
  applyDamage(world, infCover, 40, 'bullet', attacker);
  applyDamage(world, infOpen, 40, 'bullet', attacker);
  const dmgCover = hp0Cover - infCover.hp;
  const dmgOpen = hp0Open - infOpen.hp;
  assert.ok(Math.abs(dmgCover / dmgOpen - CRATER_RULES.dmgMul) < 0.02, `crater dmg ratio ${dmgCover}/${dmgOpen} should be ~0.75`);
  assert.ok(
    Math.abs((infCover.suppressionMeter / infOpen.suppressionMeter) - CRATER_RULES.suppressMul) < 0.02,
    `crater suppression ratio ${infCover.suppressionMeter}/${infOpen.suppressionMeter} should be ~0.65`,
  );

  // 喷火清场武器无视弹坑掩体！
  infCover.hp = infCover.maxHp;
  infOpen.hp = infOpen.maxHp;
  applyDamage(world, infCover, 30, 'flame', flamer);
  applyDamage(world, infOpen, 30, 'flame', flamer);
  assert.ok(Math.abs((infCover.maxHp - infCover.hp) - (infOpen.maxHp - infOpen.hp)) < 0.01, 'flame must ignore crater cover');
});

test('small-arms vs heavy armor emits throttled ricochet FX and clean bilingual EN/ZH callout', () => {
  const { world } = createMatch({ seed: 8103 });
  const rifle = world.addUnit('player', 'rifle', 30, 30);
  const enemyTank = world.addUnit('enemy', 'tyrant', 33, 30);
  world.fx.length = 0;

  applyDamage(world, enemyTank, WEAPONS.mg.dmg, 'bullet', rifle);
  const firstCount = world.fx.filter(f => f.type === 'ricochet').length;
  assert.equal(firstCount, 1, 'bullet vs heavy tank should emit ricochet FX');

  // 冷却内不刷屏
  world.tickCount += 10;
  applyDamage(world, enemyTank, WEAPONS.mg.dmg, 'bullet', rifle);
  assert.equal(world.fx.filter(f => f.type === 'ricochet').length, 1, 'ricochet FX should be throttled within 48 ticks');

  // 48 tick 后再次触发
  world.tickCount += 45;
  applyDamage(world, enemyTank, WEAPONS.mg.dmg, 'bullet', rifle);
  assert.equal(world.fx.filter(f => f.type === 'ricochet').length, 2, 'ricochet FX should re-trigger after cooldown');

  const enCallout = formatFloatingCallout('ricochet', null, 'en');
  const zhCallout = formatFloatingCallout('ricochet', null, 'zh');
  assert.ok(/RICOCHET/i.test(enCallout.text), 'EN ricochet callout present');
  assert.ok(!/[\u4e00-\u9fff]/.test(enCallout.text), 'EN ricochet callout must have zero CJK');
  assert.ok(zhCallout.text.includes('跳弹'), 'ZH ricochet callout present');
});

test('snapshot serialize/deserialize preserves world.craters deterministically', () => {
  const match = createMatch({ seed: 8104 });
  match.world.tiles[match.world.idx(38, 38)] = T.GRASS;
  stampCrater(match.world, 38.5, 38.5, 2.6);
  const snap = serializeMatch(match);
  assert.equal(snap.craters.length, 1);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.craters.length, 1);
  assert.deepEqual(restored.match.world.craters[0], snap.craters[0]);
});

console.log(`V81 passed (${passed} checks).`);
