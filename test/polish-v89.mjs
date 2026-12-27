// V89 回归测试：红军中期非对称精锐「磁暴步兵 (tesla_trooper)」与「恐怖自爆蜘蛛 (terror_drone)」
// 涵盖：阵营门、防碾压重甲、磁暴线圈超频充能、断履破甲钻爪、3D CAD 模型面数、武器 VFX/音效与 EN 零 CJK 校验

import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { applyDamage } from '../src/sim/combat.js';
import { updateTurretOvercharge } from '../src/sim/tricks.js';
import { buildUnitModel } from '../src/render/models.js';
import { getWeaponVfx } from '../src/render/weaponVfx.js';
import { EN_ITEMS } from '../src/i18n/i18nCatalog.js';
import { UNITS, WEAPONS, UPGRADES } from '../src/config.js';
import { WEAPON_SOUND_KEYS } from '../src/audio/audio.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V89 Soviet Asymmetric T2 Units (Tesla Trooper & Terror Drone) Tests:');

test('faction gates, prerequisites, and overload upgrade coverage for Tesla Trooper & Terror Drone', () => {
  const { world } = createMatch({ seed: 8901 });
  assert.equal(world.canProduce('player', 'tesla_trooper').reason, '阵营限定');
  assert.equal(world.canProduce('player', 'terror_drone').reason, '阵营限定');
  assert.equal(UNITS.tesla_trooper.side, 'enemy');
  assert.equal(UNITS.terror_drone.side, 'enemy');
  assert.ok(UPGRADES.overload.affects.includes('teslaInfW'), 'Tesla Overcharge tech boosts Tesla Troopers');
  assert.ok(WEAPON_SOUND_KEYS.includes('teslaInfW') && WEAPON_SOUND_KEYS.includes('droneClaw'), 'weapons registered in audio.js');
  assert.ok(EN_ITEMS.tesla_trooper && !/[\u4e00-\u9fff]/.test(EN_ITEMS.tesla_trooper));
  assert.ok(EN_ITEMS.terror_drone && !/[\u4e00-\u9fff]/.test(EN_ITEMS.terror_drone));
});

test('Tesla Trooper is immune to tank crush and overcharges allied Tesla Coils', () => {
  const { world } = createMatch({ seed: 8902 });
  const enemyYard = world.buildingsOf('enemy')[0];
  const tesla = world.addBuilding('enemy', 'tesla', enemyYard.tx - 2, enemyYard.ty);
  const trooper = world.addUnit('enemy', 'tesla_trooper', tesla.x + 1.4, tesla.y);
  const playerTank = world.addUnit('player', 'cheetah', trooper.x - 1.5, trooper.y);

  // 1) 重坦直穿磁暴步兵位置 → 磁暴步兵防碾压存活！
  playerTank.order = { type: 'move', x: trooper.x + 2, y: trooper.y };
  playerTank.path = [{ x: trooper.x + 2, y: trooper.y }];
  playerTank.pathi = 0;
  for (let i = 0; i < 40; i++) world.tick();
  assert.equal(trooper.dead, undefined, 'power-armored Tesla Trooper must survive tank crush');

  // 2) 磁暴步兵贴近己方磁暴线圈 → 触发高压超频充能（停电照常开火）
  world.tickCount = 6;
  updateTurretOvercharge(world);
  assert.ok((tesla.overcharged || 0) > 0, 'Tesla Trooper overcharges adjacent allied Tesla Coil');
});

test('Terror Drone applies 2s cripple slow + instant armor shred with high melee DPS', () => {
  const { world } = createMatch({ seed: 8903 });
  const drone = world.addUnit('enemy', 'terror_drone', 30, 30);
  const tank = world.addUnit('player', 'cheetah', 31.2, 30);
  assert.ok(UNITS.terror_drone.speed >= 3.2, 'Terror Drone must be ultra-fast flanker');
  applyDamage(world, tank, WEAPONS.droneClaw.dmg, 'shell', drone);
  assert.ok((tank.cripple || 0) >= 55, 'Terror Drone claw cripples enemy tanks');
  assert.ok((tank.shred || 0) >= 1, 'Terror Drone claw shreds heavy armor');
});

test('3D CAD models & weapon VFX build cleanly for both new Soviet units', () => {
  for (const type of ['tesla_trooper', 'terror_drone']) {
    const model = buildUnitModel(type, 'enemy');
    let meshes = 0;
    model.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 8, `${type} CAD model should have rich multi-part geometry (got ${meshes})`);
  }
  assert.equal(getWeaponVfx('teslaInfW').beamStyle, 'tesla');
  assert.equal(getWeaponVfx('droneClaw').kind, 'tracer');
});

console.log(`V89 passed (${passed} checks).`);
