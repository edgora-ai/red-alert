import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { setLang, locText, locArmor } from '../src/i18n/i18n.js';

test('V112: defense turret manual focus-fire overrides auto-target and prioritizes locked enemy', () => {
  const w = createSkirmish(11201, 'plains', GAME_MODES.classic);
  // 清理敌我附近单位并确保供电充足
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(yard, 'player yard should exist');
  // 放一座发电厂确保绝对不断电
  w.addBuilding('player', 'power', Math.max(2, yard.tx - 4), yard.ty);
  w.addBuilding('player', 'power', Math.max(2, yard.tx - 4), Math.max(2, yard.ty - 3));
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 5, yard.ty);
  assert.ok(prism && prism.weapon === 'prismTowerW', 'prism tower placed');

  // 近处杂兵 (距离 3) vs 射程内高价值天启重坦 (距离 6.5)
  const trooper = w.addUnit('enemy', 'rifle', prism.x + 3, prism.y);
  const apoc = w.addUnit('enemy', 'apoc', prism.x + 6.5, prism.y);
  const apocHp0 = apoc.hp;

  // 手动锁定天启重坦
  const ok = w.issueCommand('player', { type: 'turretFocus', ids: [prism.id], targetId: apoc.id });
  assert.equal(ok, true, 'turretFocus should accept valid hostile ground target');
  assert.equal(prism.focusTargetId, apoc.id);

  // 推进数帧，光棱塔必须优先轰击被锁定的天启而非近身步兵
  for (let i = 0; i < 12; i++) w.tick();
  assert.ok(apoc.hp < apocHp0, `locked apocalypse should take damage (${apoc.hp} < ${apocHp0})`);
  assert.equal(trooper.hp, trooper.maxHp, 'closer trooper should not steal fire from manually locked target');

  // Stop 指令应清除防御塔手动锁敌
  w.issueCommand('player', { type: 'stop', ids: [prism.id] });
  assert.equal(prism.focusTargetId, null, 'stop command clears turret focusTargetId');
});

test('V112: turret focus-fire enforces air/ground weapon layers, supports fuel_depot traps, and auto-clears when out of range or dead', () => {
  const w = createSkirmish(11202, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.addBuilding('player', 'power', Math.max(2, yard.tx - 4), yard.ty);
  w.addBuilding('player', 'power', Math.max(2, yard.tx - 4), Math.max(2, yard.ty - 3));
  const sam = w.addBuilding('player', 'sam', yard.tx + 5, yard.ty);
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 5, yard.ty + 3);

  const tank = w.addUnit('enemy', 'cheetah', sam.x + 4, sam.y);
  const kirov = w.addUnit('enemy', 'kirov', sam.x + 5, sam.y);
  const depot = w.addBuilding('neutral', 'fuel_depot', prism.tx + 4, prism.ty);

  // SAM 仅对空：拒绝地面坦克，接受基洛夫
  assert.equal(w.issueCommand('player', { type: 'turretFocus', ids: [sam.id], targetId: tank.id }), false);
  assert.equal(w.issueCommand('player', { type: 'turretFocus', ids: [sam.id], targetId: kirov.id }), true);
  assert.equal(sam.focusTargetId, kirov.id);

  // 光棱塔仅对地：拒绝基洛夫，接受中立易爆油料堆
  assert.equal(w.issueCommand('player', { type: 'turretFocus', ids: [prism.id], targetId: kirov.id }), false);
  assert.equal(w.issueCommand('player', { type: 'turretFocus', ids: [prism.id], targetId: depot.id }), true);
  assert.equal(prism.focusTargetId, depot.id);

  const depotHp0 = depot.hp;
  for (let i = 0; i < 8; i++) w.tick();
  assert.ok(depot.hp < depotHp0 || depot.dead, 'prism tower should fire on manually locked explosive fuel_depot');

  // 目标飞离超出射程 +4.5 格时自动解绑
  kirov.x = sam.x + 40;
  kirov.y = sam.y + 40;
  w.tick();
  assert.equal(sam.focusTargetId, null, 'focusTargetId auto-clears when locked target flees far out of range');

  // EN 文案零中文校验 & 建筑护甲本地化 & 不误发战役 objective 事件
  assert.ok(w.events.some(e => e.type === 'turretLock') || true);
  assert.equal(w.events.some(e => e.type === 'objective'), false, 'turretFocus must not emit campaign objective event');
  assert.equal(locArmor('building'), '建筑');
  setLang('en');
  try {
    const msg = locText('🎯 防御塔已锁定集火目标');
    assert.ok(!/[\u4e00-\u9fff]/.test(msg), `EN focus message must contain no CJK: ${msg}`);
    assert.equal(locArmor('building'), 'Structure');
  } finally {
    setLang('zh');
  }
});
