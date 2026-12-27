import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { T, UNITS, BUILDINGS, WEAPONS, GAME_MODES, TERRAIN_RULES } from '../src/config.js';
import {
  canUnitGarrison, enterGarrison, evacuateGarrison,
  transportWeight, cargoUsed, canUnitEmbark, embarkUnit, unloadTransport,
} from '../src/sim/garrison.js';
import { applyDamage, fire } from '../src/sim/combat.js';
import { damageBridge } from '../src/sim/terrainOps.js';
import { findPath } from '../src/sim/pathfind.js';
import { buildUnitModel, buildBuildingModel } from '../src/render/models.js';
import { WEAPON_VFX } from '../src/render/weaponVfx.js';
import { WEAPON_SOUND_KEYS } from '../src/audio/audio.js';
import { EN_ITEMS, EN_STANCES, translateZhToEn } from '../src/i18n/i18nCatalog.js';

function makeWorld(map = 'standard', seed = 2501) {
  const m = createMatch({ seed, map, mode: GAME_MODES.classic });
  m.world.credits.player = 20000;
  m.world.credits.enemy = 20000;
  return m;
}

test('地图生成双对称城市战术堡垒：步兵进驻控场、+2.2 射程射击孔开火、35% 减伤与 [D] 一键撤离', () => {
  const m = makeWorld('standard', 2501);
  const w = m.world;
  const bunkers = [...w.entities.values()].filter(b => b.type === 'bunker_civ' && !b.dead);
  assert.equal(bunkers.length, 2, 'standard map spawns 2 urban garrison bunkers');
  const b = bunkers[0];
  assert.equal(b.side, 'neutral');

  // 步兵可进驻，工程兵和坦克不可进驻
  const r1 = w.addUnit('player', 'rifle', b.x + 2.2, b.y);
  const r2 = w.addUnit('player', 'rocket', b.x + 2.2, b.y + 0.8);
  const eng = w.addUnit('player', 'engineer', b.x + 2.5, b.y);
  const tank = w.addUnit('player', 'cheetah', b.x + 2.8, b.y);
  assert.equal(canUnitGarrison(r1, b), true);
  assert.equal(canUnitGarrison(r2, b), true);
  assert.equal(canUnitGarrison(eng, b), false);
  assert.equal(canUnitGarrison(tank, b), false);

  // 通过 cmdGarrison 指令让步兵奔赴并进驻
  assert.equal(w.issueCommand('player', { type: 'garrison', ids: [r1.id, r2.id], targetId: b.id }), true);
  for (let i = 0; i < 90; i++) m.tick();
  assert.equal(b.side, 'player', 'bunker flips to garrisoning side');
  assert.equal(b.garrison.length, 2);
  assert.equal(w.entities.has(r1.id), false, 'garrisoned infantry removed from open ground');

  // 不可变卖中立城市堡垒
  assert.equal(w.cmdSell('player', b.id), false);

  // 上限 6 名校验
  for (let i = 0; i < 4; i++) {
    const extra = w.addUnit('player', 'rifle', b.x + 1.5, b.y);
    assert.equal(enterGarrison(w, extra, b), true);
  }
  const seventh = w.addUnit('player', 'rifle', b.x + 1.5, b.y);
  assert.equal(canUnitGarrison(seventh, b), false);
  assert.equal(enterGarrison(w, seventh, b), false);
  assert.equal(b.garrison.length, 6);

  // 射击孔增程火力验证：普通突击兵射程 4.5，驻堡后射程 4.5 + 2.2 = 6.7，放一个 6.2 格外的敌军应被击中
  const foe = w.addUnit('enemy', 'tyrant', b.x + 6.0, b.y);
  const foeHp0 = foe.hp;
  for (let i = 0; i < 30; i++) m.tick();
  assert.ok(foe.hp < foeHp0, `garrisoned troops fire at extended range (+2.2): ${foe.hp} < ${foeHp0}`);

  // 掩体 35% 减伤校验（对比空堡垒 vs 驻防堡垒承受普通炮弹）
  const bEmpty = bunkers[1];
  bEmpty.side = 'player';
  const hpOcc0 = b.hp, hpEmp0 = bEmpty.hp;
  applyDamage(w, b, 100, 'shell', foe, { noFlank: true });
  applyDamage(w, bEmpty, 100, 'shell', foe, { noFlank: true });
  const dmgOcc = hpOcc0 - b.hp;
  const dmgEmp = hpEmp0 - bEmpty.hp;
  assert.ok(Math.abs(dmgOcc - dmgEmp * TERRAIN_RULES.garrison.dmgMul) < 0.01,
    `occupied bunker takes 0.65x shell damage: ${dmgOcc} vs ${dmgEmp}`);

  // 按 D（deploy）撤离全部 6 名驻军，堡垒归还中立
  w.issueCommand('player', { type: 'deploy', ids: [b.id] });
  assert.equal(b.garrison.length, 0);
  assert.equal(b.side, 'neutral');
});

test('烈焰喷火兵 & 幽灵狙击手清楼克制：无视掩体直接清除敌方驻军并迫使堡垒易手', () => {
  const m = makeWorld('standard', 2502);
  const w = m.world;
  const b = [...w.entities.values()].find(e => e.type === 'bunker_civ' && !e.dead);

  // 红方 3 名突击兵驻防堡垒
  for (let i = 0; i < 3; i++) {
    const s = w.addUnit('enemy', 'rifle', b.x + 1.5, b.y);
    enterGarrison(w, s, b);
  }
  assert.equal(b.side, 'enemy');
  assert.equal(b.garrison.length, 3);

  // 蓝军烈焰喷火兵一喷直接清除 2 名驻军，发射 flameJet 特效，并造成满额烈焰建筑伤害
  const flamer = w.addUnit('player', 'flamer', b.x - 2.5, b.y);
  const bHp0 = b.hp;
  fire(w, flamer, WEAPONS.flameW, b);
  assert.equal(b.garrison.length, 1, 'flamer clears 2 garrison occupants per burst');
  assert.ok(w.fx.some(f => f.type === 'flameJet'));
  assert.ok(b.hp < bHp0 - 30, 'flame deals full anti-building damage ignoring garrison cover');

  // 蓝军幽灵狙击手远程 8 格点杀最后 1 名驻军，堡垒立即清空归中立
  const sniper = w.addUnit('player', 'sniper', b.x - 7.5, b.y);
  fire(w, sniper, WEAPONS.sniperW, b);
  assert.equal(b.garrison.length, 0, 'sniper kills final garrisoned soldier');
  assert.equal(b.side, 'neutral', 'cleared bunker reverts to neutral');
});

test('两栖气垫登陆艇无视断桥横渡河道、6 格载员（步兵1/坦2）、深水禁卸与靠岸抢滩展开', () => {
  const m = makeWorld('river', 2503);
  const w = m.world;
  assert.equal(w.bridges.length, 2);

  // 炸毁全部两座河谷大桥，阻断所有常规陆军渡河路线
  for (const br of w.bridges) damageBridge(w, br, 9999);
  assert.ok(w.bridges.every(br => br.broken));

  // 普通猎豹坦克无法寻路穿过河道（y=55 → y=40）
  const landTank = w.addUnit('player', 'cheetah', 48, 55);
  const landPath = findPath(w, landTank.x, landTank.y, 48, 40, false, 4000, Math.SQRT1_2, false);
  const landEnd = landPath?.at(-1);
  assert.ok(!landEnd || landEnd.y > 50, 'regular tank cannot cross river with bridges destroyed');

  // 两栖气垫登陆艇可直穿开放水域抵达北岸！
  const hover = w.addUnit('player', 'hovercraft', 48, 55);
  const ampPath = findPath(w, hover.x, hover.y, 48, 40, false, 4000, Math.SQRT1_2, true);
  assert.ok(ampPath && ampPath.length > 0);
  assert.ok(ampPath.at(-1).y <= 41.5, `hovercraft crosses water directly to north bank (y=${ampPath.at(-1).y})`);

  // 载重规则校验：步兵=1、中型战车=2、泰坦/天启/MCV=不可登艇(0)
  assert.equal(transportWeight('rifle'), 1);
  assert.equal(transportWeight('flamer'), 1);
  assert.equal(transportWeight('cheetah'), 2);
  assert.equal(transportWeight('titan'), 0);
  assert.equal(transportWeight('mcv'), 0);

  // 登乘 2 步兵(2) + 2 猎豹(4) = 6/6 满载，再登第 5 个被拒
  const u1 = w.addUnit('player', 'rifle', 48.2, 55.2);
  const u2 = w.addUnit('player', 'flamer', 48.4, 55.2);
  const t1 = w.addUnit('player', 'cheetah', 48.5, 55.3);
  const t2 = w.addUnit('player', 'cheetah', 48.6, 55.4);
  const extra = w.addUnit('player', 'rifle', 48.7, 55.4);
  assert.equal(embarkUnit(w, u1, hover), true);
  assert.equal(embarkUnit(w, u2, hover), true);
  assert.equal(embarkUnit(w, t1, hover), true);
  assert.equal(embarkUnit(w, t2, hover), true);
  assert.equal(cargoUsed(hover), 6);
  assert.equal(canUnitEmbark(extra, hover), false);

  // 驶入深水河中央 (48, 48) 时禁止卸载
  hover.x = 48.5; hover.y = 48.0;
  assert.equal(w.tileAt(48, 48), T.WATER);
  assert.equal(unloadTransport(w, 'player', hover, false), false);
  assert.equal(hover.cargo.length, 4, 'cargo remains safely aboard in deep water');

  // 抵近北岸陆地 (48, 42.5) 后按 D 卸载：4 支部队全部成功抢滩展开！
  hover.x = 48.5; hover.y = 42.5;
  const landed = unloadTransport(w, 'player', hover, false);
  assert.equal(landed.length, 4, 'all 4 embarked units deploy onto north shore');
  assert.equal(hover.cargo.length, 0);
  assert.ok(landed.every(u => u.y <= 44.5), 'landed troops emerge on north bank');

  // 深水被击沉测试：载人登陆艇在河中央被毁 → 登艇部队随艇沉没且计入损失
  const doomed = w.addUnit('player', 'rifle', 48.5, 42.5);
  hover.x = 48.5; hover.y = 42.5;
  embarkUnit(w, doomed, hover);
  hover.x = 48.5; hover.y = 48.0;
  const lost0 = w.stats.player.lost;
  w.killEntity(hover);
  assert.equal(w.stats.player.lost, lost0 + 2, 'hovercraft + embarked unit both counted lost when sunk in deep water');
});

test('3D 城市堡垒 / 烈焰喷火兵 / 两栖登陆艇 CAD 模型、武器 VFX/音效与 EN 零中文校验', () => {
  for (const [kind, type, side] of [
    ['building', 'bunker_civ', 'neutral'],
    ['building', 'bunker_civ', 'player'],
    ['unit', 'flamer', 'player'],
    ['unit', 'hovercraft', 'enemy'],
  ]) {
    const m = kind === 'building' ? buildBuildingModel(type, side) : buildUnitModel(type, side);
    let meshes = 0;
    m.traverse(o => {
      if (!o.isMesh) return;
      meshes++;
      assert.ok(o.material, `${type} mesh must have material`);
    });
    assert.ok(meshes >= 14, `${type}(${side}) must have rich CAD geometry (got ${meshes})`);
    if (m.userData.spin) {
      assert.ok(Number.isFinite(m.userData.spin.speed), `${type} spin.speed must be finite`);
    }
    const sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    assert.ok(Number.isFinite(sz.x) && sz.x > 0.3 && sz.y > 0.5, `${type} finite bounding box: ${sz.x}×${sz.y}`);
  }

  assert.ok(WEAPON_VFX.flameW && WEAPON_VFX.hoverMg);
  assert.ok(WEAPON_SOUND_KEYS.includes('flameW') && WEAPON_SOUND_KEYS.includes('hoverMg'));

  const cjk = /[\u4e00-\u9fff]/;
  for (const k of ['flamer', 'hovercraft', 'bunker_civ']) {
    assert.ok(EN_ITEMS[k] && !cjk.test(EN_ITEMS[k]), `EN_ITEMS.${k}`);
  }
  assert.ok(EN_STANCES.garrison && !cjk.test(EN_STANCES.garrison));
  assert.ok(EN_STANCES.embark && !cjk.test(EN_STANCES.embark));
  for (const zh of [
    '🏰 堡垒已驻防!',
    '请驶近陆地海岸再卸载部队',
    '🔥 烈焰清楼 ×2!',
    '🎯 狙杀驻军 ×1',
    '🚤 两栖抢滩 ×4!',
    '🌊 3 支登艇部队沉没!',
    '🏰 6 名驻守步兵已撤出堡垒',
  ]) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN leak for "${zh}" -> "${en}"`);
  }
});
