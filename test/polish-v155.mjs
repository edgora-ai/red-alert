import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { resolveSmartIntent } from '../src/render/tacticalUx.js';

test('V155: Smart Intent resolves Repair Bay for wounded vehicles & skips powered-off/healthy units', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15501 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const bay = world.addBuilding('player', 'repair', yard.tx + 5, yard.ty);
  const tank = world.addUnit('player', 'cheetah', yard.x + 2, yard.y + 4);
  const rifle = world.addUnit('player', 'rifle', yard.x + 2.5, yard.y + 4);

  // Full-HP tank -> no repairBay intent
  assert.equal(resolveSmartIntent(world, [tank], bay, bay.x, bay.y, { en: true }), null);

  // Wounded tank -> crisp Repair Bay intent (zero EN CJK)
  tank.hp = Math.round(tank.maxHp * 0.5);
  const enIntent = resolveSmartIntent(world, [tank, rifle], bay, bay.x, bay.y, { en: true });
  assert.equal(enIntent?.kind, 'repairBay');
  assert.equal(enIntent?.tone, 'green');
  assert.match(enIntent?.label, /Repair at Bay \(1\)/);
  assert.equal(/[\u4e00-\u9fff]/.test(enIntent.label + enIntent.sub), false);

  const zhIntent = resolveSmartIntent(world, [tank], bay, bay.x, bay.y, { en: false });
  assert.match(zhIntent?.label, /进厂维修/);

  // Powered-off Repair Bay -> no repairBay intent
  bay.poweredOff = true;
  assert.equal(resolveSmartIntent(world, [tank], bay, bay.x, bay.y, { en: true }), null);
});

test('V155: Smart Intent resolves Field Hospital (+18 HP/s) for wounded infantry only', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15502 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const hosp = world.addBuilding('player', 'hospital', yard.tx + 6, yard.ty);
  const rifle = world.addUnit('player', 'rifle', yard.x + 2, yard.y + 4);
  const tank = world.addUnit('player', 'cheetah', yard.x + 3, yard.y + 4);

  // Wounded tank does not trigger Field Hospital infantry triage
  tank.hp = Math.round(tank.maxHp * 0.5);
  assert.equal(resolveSmartIntent(world, [tank], hosp, hosp.x, hosp.y, { en: true }), null);

  // Wounded infantry -> crisp Field Hospital intent (EN & ZH)
  rifle.hp = Math.round(rifle.maxHp * 0.5);
  const enIntent = resolveSmartIntent(world, [rifle], hosp, hosp.x, hosp.y, { en: true });
  assert.equal(enIntent?.kind, 'fieldHospital');
  assert.equal(enIntent?.tone, 'green');
  assert.match(enIntent?.label, /Field Hospital \(1\)/);
  assert.equal(/[\u4e00-\u9fff]/.test(enIntent.label + enIntent.sub), false);

  const zhIntent = resolveSmartIntent(world, [rifle], hosp, hosp.x, hosp.y, { en: false });
  assert.match(zhIntent?.label, /野战医院急救/);
});
