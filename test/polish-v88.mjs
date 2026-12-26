// V88 回归测试：兵种职能重塑（极光破盾减速破甲 / 长剑拆建 +45% / 晨曦与航母护盾与火力升级 / Easy AI 节奏梯度）

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { applyDamage } from '../src/sim/combat.js';
import { DIFFS, UNITS, WEAPONS, UNIT_SKILLS } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V88 Roster Balance, Flagship Shields & Easy AI Pacing Tests:');

test('aurora deals 2x damage vs shields and applies slow (cripple) + instant armor shred', () => {
  const { world } = createMatch({ seed: 8801 });
  const aurora = world.addUnit('player', 'aurora', 30, 30);
  const enemyTitan = world.addUnit('enemy', 'titan', 34, 30);
  const sh0 = enemyTitan.shield;
  applyDamage(world, enemyTitan, WEAPONS.beam.dmg, 'energy', aurora);

  const shieldLoss = sh0 - enemyTitan.shield;
  assert.ok(shieldLoss >= WEAPONS.beam.dmg * 1.9, `aurora beam should shred shields at 2x (${shieldLoss})`);
  assert.ok((enemyTitan.cripple || 0) >= 40, 'aurora beam should apply cripple slow');
  assert.ok((enemyTitan.shred || 0) >= 1, 'aurora beam should apply instant armor shred');
});

test('longsword cruise missile gets +45% siege bonus vs buildings', () => {
  const { world } = createMatch({ seed: 8802 });
  const ls = world.addUnit('player', 'longsword', 30, 30);
  const foeYard = world.buildingsOf('enemy')[0];
  const hp0 = foeYard.hp;
  applyDamage(world, foeYard, WEAPONS.cruise.dmg, 'missile', ls, { noFlank: true });
  const dmg = hp0 - foeYard.hp;
  const expected = WEAPONS.cruise.dmg * 0.9 * WEAPONS.cruise.buildingMul;
  assert.ok(Math.abs(dmg - expected) < 2, `longsword building damage ${dmg} should match ~${expected}`);
});

test('gunship & carrier spawn with energy shields, upgraded DPS, and carrier AA point-defense', () => {
  const { world } = createMatch({ seed: 8803 });
  const gs = world.addUnit('player', 'gunship', 30, 30);
  const cv = world.addUnit('enemy', 'carrier', 36, 30);
  assert.equal(gs.maxShield, UNIT_SKILLS.gunship.maxShield);
  assert.equal(cv.maxShield, UNIT_SKILLS.carrier.maxShield);
  assert.equal(WEAPONS.plasmaW.canAir, true, 'gunship plasma cannon can engage air targets');

  const gsDps = (WEAPONS.plasmaW.dmg * 30) / WEAPONS.plasmaW.cooldown;
  const cvDps = (WEAPONS.droneW.dmg * WEAPONS.droneW.burst * 30) / WEAPONS.droneW.cooldown;
  assert.ok(gsDps >= 75, `gunship DPS (${gsDps.toFixed(1)}) should feel flagship-grade`);
  assert.ok(cvDps >= 100, `carrier DPS (${cvDps.toFixed(1)}) should feel flagship-grade`);

  // 航母防空导弹减伤 28%
  const hunter = world.addUnit('player', 'hunter', 32, 30);
  cv.shield = 0;
  const hp0 = cv.hp;
  applyDamage(world, cv, WEAPONS.aamissile.dmg, 'missile', hunter, { noFlank: true });
  const taken = hp0 - cv.hp;
  const expected = WEAPONS.aamissile.dmg * 1.3 * UNIT_SKILLS.carrier.aaDmgMul;
  assert.ok(Math.abs(taken - expected) < 1, `carrier missile dmg ${taken} should apply point-defense ~${expected}`);
});

test('DIFFS preserves strict easy < normal < hard progression while accelerating Easy pace', () => {
  assert.ok(DIFFS.easy.waveCd0 > DIFFS.normal.waveCd0 && DIFFS.normal.waveCd0 > DIFFS.hard.waveCd0);
  assert.ok(DIFFS.easy.waveGap > DIFFS.normal.waveGap && DIFFS.normal.waveGap > DIFFS.hard.waveGap);
  assert.ok(DIFFS.easy.waveCd0 <= 8100, 'Easy first wave should not stall for 6 minutes');
});

console.log(`V88 passed (${passed} checks).`);
