// PR #23 可破坏跨河桥梁 + 战略高地射程视野压制 + 战略油井/科技卫星站 综合单元测试

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { BUILDINGS, ECON, GAME_MODES, T, TERRAIN_RULES, WEAPONS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { createSkirmish } from '../src/sim/world.js';
import { presetSeats } from '../src/sim/roster.js';
import { applyDamage, effectiveRange, splashDamage } from '../src/sim/combat.js';
import { castPower } from '../src/sim/powers.js';
import { bridgeAt, damageBridge, entityOnHighGround, hasTechUplink } from '../src/sim/terrainOps.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, createReplayPlayer, decodeReplayCode, encodeReplayCode } from '../src/sim/replay.js';
import { createTerrainField } from '../src/render/terrain.js';
import { buildBuildingModel } from '../src/render/models.js';
import { Renderer } from '../src/render/renderer.js';
import { locItemName, locText, setLang } from '../src/i18n/i18n.js';

test('可破坏跨河大桥：轰炸炸毁、过桥重坦瞬间落水、飞行单位不受影响、工程兵抵达维修小屋重建通车', () => {
  const riftWorld = createSkirmish(2333, 'river', GAME_MODES.rift);
  assert.equal(riftWorld.bridges[0].destructible, false, '星核模式桥梁应保持不可摧毁');

  const match = createMatch({ seed: 5101, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;
  const br = w.bridges[0];
  assert.equal(br.destructible, true);
  assert.equal(br.broken, false);
  assert.equal(br.hp, TERRAIN_RULES.bridge.hp);
  assert.equal(br.hutIds.length, 2, '每座可破坏桥梁两岸应各配 1 座桥梁维修小屋');

  // 桥梁维修小屋不可摧毁（防锁死河谷图）
  const southHut = w.entities.get(br.hutIds[1]);
  assert.equal(southHut.type, 'bridge_hut');
  const hutHp0 = southHut.hp;
  applyDamage(w, southHut, 9999, 'shell', null);
  assert.equal(southHut.hp, hutHp0);
  assert.ok(!southHut.dead);

  // 桥面上放置 2 辆敌方重坦 + 1 架悬停无人机
  const t1 = w.addUnit('enemy', 'tyrant', br.x, 47.5);
  const t2 = w.addUnit('enemy', 'apoc', br.x, 49.0);
  const air = w.addUnit('enemy', 'ghost', br.x, 48.0);
  const killer = w.unitsOf('player').find(u => u.weapon) || w.addUnit('player', 'cheetah', br.x, 54.5);
  const killsBefore = w.stats.player.kills;

  // 炮火轰炸与直接 attackBridge 指令均可对桥体造成伤害
  assert.equal(bridgeAt(w, br.x, 48)?.id, br.id);
  w.issueCommand('player', { type: 'attackBridge', ids: [killer.id], bridgeId: br.id });
  assert.equal(killer.order.type, 'attackBridge');
  splashDamage(w, br.x, 48, { dmg: 600, dtype: 'shell', splash: 2.0 }, killer, 'player');
  assert.ok(br.hp < br.maxHp && !br.broken);

  // 彻底炸毁大桥：桥格变水、桥上地面重坦瞬间落水阵亡、飞行单位安然无恙
  damageBridge(w, br, br.hp + 100, killer);
  assert.equal(br.broken, true);
  assert.equal(w.tileAt(Math.floor(br.x), 48), T.WATER, '断桥河面格必须恢复为不可通行水域');
  assert.equal(w.isBlocked(Math.floor(br.x), 48), true);
  assert.equal(t1.dead, true, '桥面地面单位必须坠河阵亡');
  assert.equal(t2.dead, true, '桥面天启重坦必须坠河阵亡');
  assert.ok(!air.dead, '空中悬停单位不受断桥影响');
  assert.ok(w.stats.player.kills >= killsBefore + 2, '炸桥坠河击杀应计入玩家战报');
  assert.ok(w.fx.some(f => f.type === 'waterSplash'), '断桥坠河应产出水花特效');

  // 快照保存与读档应完整保留断桥状态与水域阻挡
  const snap = serializeMatch(match, { x: br.x, y: 48, dist: 20, yaw: 0.4 });
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.bridges[0].broken, true);
  assert.equal(restored.match.world.tileAt(Math.floor(br.x), 48), T.WATER);

  // 派工程师前往南岸维修小屋重建大桥
  const eng = w.addUnit('player', 'engineer', southHut.x, southHut.y + 1.0);
  w.issueCommand('player', { type: 'capture', ids: [eng.id], targetId: southHut.id });
  for (let i = 0; i < 40 && br.broken; i++) w.tick();
  assert.equal(br.broken, false, '工程师抵达维修小屋后应重建大桥');
  assert.equal(br.hp, br.maxHp);
  assert.equal(w.tileAt(Math.floor(br.x), 48), T.GRASS, '修复后桥面格应恢复通行');
  assert.equal(w.isBlocked(Math.floor(br.x), 48), false);
  assert.equal(w.entities.has(eng.id), false, '工程师完成修桥后应消耗');
  assert.equal(southHut.side, 'neutral', '维修小屋保持中立归属，可反复使用');
});

test('战略高地台地：3D 高度场平滑抬升 +15% 射程 / +12% 俯射伤害 / +2 格视野且支持筑防', () => {
  for (const mapType of ['standard', 'river', 'maze', 'plains']) {
    const w = createSkirmish(5201, mapType, GAME_MODES.classic);
    const field = createTerrainField(w);
    let highCount = 0;
    let sampleHigh = null;
    for (let ty = 0; ty < w.h; ty++) {
      for (let tx = 0; tx < w.w; tx++) {
        if (w.tileAt(tx, ty) === T.HIGH) {
          highCount++;
          const h = field.heightAt(tx + 0.5, ty + 0.5);
          assert.ok(h > 0.72 && h < 1.05, `${mapType} 高地台顶 (${tx},${ty}) 高度应在 0.88 左右，实际=${h}`);
          if (!sampleHigh) sampleHigh = { tx, ty };
        }
      }
    }
    assert.ok(highCount >= 20, `${mapType} 应生成对称战术高地台地`);
  }

  const w = createSkirmish(5202, 'standard', GAME_MODES.classic);
  // 找一处高地格与一处平地格
  let hx = 30, hy = 35;
  assert.equal(w.tileAt(hx, hy), T.HIGH);
  const lowX = hx + 4, lowY = hy;
  w.tiles[w.idx(lowX, lowY)] = T.GRASS;

  const highTank = w.addUnit('player', 'cheetah', hx + 0.5, hy + 0.5);
  const lowTank = w.addUnit('player', 'cheetah', lowX + 0.5, lowY + 0.5);
  const flyer = w.addUnit('player', 'ghost', hx + 0.5, hy + 0.5);
  assert.equal(entityOnHighGround(w, highTank), true);
  assert.equal(entityOnHighGround(w, lowTank), false);
  assert.equal(entityOnHighGround(w, flyer), false, '飞行单位不受地面高地加成');

  // 1) +15% 射程校验
  const baseRange = effectiveRange(lowTank, WEAPONS.cannon, w);
  const highRange = effectiveRange(highTank, WEAPONS.cannon, w);
  assert.ok(highRange > baseRange * 1.14, `高地射程应 +15% (${baseRange} -> ${highRange})`);

  // 2) +12% 俯射伤害校验（高打低 vs 平打平，正面射击避免绕后暴击干扰）
  const foeA = w.addUnit('enemy', 'tyrant', lowX + 0.5, lowY + 2.5);
  foeA.dir = -Math.PI / 2;
  const hpA0 = foeA.hp;
  applyDamage(w, foeA, 100, 'shell', highTank);
  const dmgHigh = hpA0 - foeA.hp;

  const foeB = w.addUnit('enemy', 'tyrant', lowX + 0.5, lowY + 2.5);
  foeB.dir = -Math.PI / 2;
  const hpB0 = foeB.hp;
  applyDamage(w, foeB, 100, 'shell', lowTank);
  const dmgFlat = hpB0 - foeB.hp;
  assert.ok(dmgHigh > dmgFlat * 1.11, `高地俯射伤害应比平地高 12% (${dmgFlat} -> ${dmgHigh})`);

  // 3) +2 格视野校验
  const isolated = createSkirmish(5203, 'plains', GAME_MODES.classic);
  for (const e of [...isolated.entities.values()]) if (e.side === 'player') isolated.entities.delete(e.id);
  isolated.tiles[isolated.idx(40, 40)] = T.HIGH;
  isolated.addUnit('player', 'rifle', 40.5, 40.5); // 基础 sight = 5, 高地 sight = 7
  isolated.fog.fill(0);
  isolated.updateFog();
  assert.equal(isolated.fog[isolated.idx(47, 40)], 2, '高地应使 5 格视野步兵看清 7 格外目标');

  // 4) 允许在高地筑防
  const yard = w.addBuilding('player', 'power', hx - 2, hy);
  assert.ok(yard);
  assert.equal(w.canPlace('player', 'laser', hx, hy), true, '战略高地应支持修建防御炮塔');
});

test('战略油井 (derrick) 与科技卫星站 (uplink)：占领奖金、被动产钱、冷却 -20%、移速 +10% 与 3D 模型', () => {
  const match = createMatch({ seed: 5301, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const w = match.world;
  const derrick = [...w.entities.values()].find(e => e.type === 'derrick');
  const uplink = [...w.entities.values()].find(e => e.type === 'uplink');
  assert.ok(derrick && derrick.side === 'neutral', '标准图应生成中立战略油井');
  assert.ok(uplink && uplink.side === 'neutral', '标准图应生成中央科技卫星站');

  // 占领战略油井：立即获 +$500，且每个中立收益周期产 +$75
  const c0 = w.credits.player;
  const eng1 = w.addUnit('player', 'engineer', derrick.x, derrick.y + 1.5);
  w.issueCommand('player', { type: 'capture', ids: [eng1.id], targetId: derrick.id });
  for (let i = 0; i < 45 && derrick.side === 'neutral'; i++) w.tick();
  assert.equal(derrick.side, 'player');
  assert.ok(w.credits.player >= c0 + BUILDINGS.derrick.captureBonus, '首占油井应奖励 +$500');
  const cBeforeIncome = w.credits.player;
  w.updateNeutralIncome();
  assert.equal(w.credits.player, cBeforeIncome + TERRAIN_RULES.derrick.income, '油井应每周期稳定产出 +$75');

  // 占领科技卫星站：hasTechUplink=true，支援技能冷却 -20% & 移速 +10%
  assert.equal(hasTechUplink(w, 'player'), false);
  const eng2 = w.addUnit('player', 'engineer', uplink.x, uplink.y + 1.5);
  w.issueCommand('player', { type: 'capture', ids: [eng2.id], targetId: uplink.id });
  for (let i = 0; i < 45 && uplink.side === 'neutral'; i++) w.tick();
  assert.equal(uplink.side, 'player');
  assert.equal(hasTechUplink(w, 'player'), true);

  w.powerCd.player.scan = 0;
  assert.equal(castPower(w, 'player', 'scan', 48, 48), true);
  assert.ok(w.powerCd.player.scan <= Math.round(65 * 30 * 0.80) + 1, '持有卫星站应使指挥官技能冷却 -20%');

  // 3 款新增 CAD 3D 建筑模型 & 动画字段有限性校验（严防 spin.speed / bob.y 错拼导致 NaN 消失）
  for (const [type, prop] of [['derrick', 'bob'], ['uplink', 'spin'], ['bridge_hut', 'spin']]) {
    const g = buildBuildingModel(type, 'player');
    let meshes = 0;
    g.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 8, `建筑 ${type} 应具备多层 CAD 细节，实际=${meshes}`);
    assert.ok(g.userData[prop]?.obj, `建筑 ${type} 应具备 ${prop}.obj 动画挂点`);
    if (g.userData.spin) assert.ok(Number.isFinite(g.userData.spin.speed), `${type} spin.speed 必须为有限数字`);
    if (g.userData.bob) assert.ok(Number.isFinite(g.userData.bob.y), `${type} bob.y 必须为有限数字`);
  }

  // 验证 Renderer 断桥可视化热切换
  const rw = createSkirmish(5302, 'river', GAME_MODES.classic);
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    terrainLayers: [],
  });
  fakeRenderer.buildBridges(rw);
  assert.equal(fakeRenderer.bridgeVisuals.length, 2);
  assert.equal(fakeRenderer.bridgeVisuals[0].intact[0].visible, true);
  assert.equal(fakeRenderer.bridgeVisuals[0].ruined[0].visible, false);
  rw.bridges[0].broken = true;
  fakeRenderer.syncBridges();
  assert.equal(fakeRenderer.bridgeVisuals[0].intact[0].visible, false, '断桥后完整桥面应隐藏');
  assert.equal(fakeRenderer.bridgeVisuals[0].ruined[0].visible, true, '断桥后残垣钢梁应显形');
});

test('可破坏桥梁 FW1 确定性录像比特复现 & EN 双语零中文泄漏', () => {
  const match = createMatch({ seed: 5401, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const rec = attachReplayRecorder(match, { seed: 5401, map: 'river', modeKey: 'classic', fund: 5000, limit: 0 });
  const tank = match.world.unitsOf('player').find(u => u.weapon);
  for (let i = 0; i < 40; i++) {
    if (i === 5 && tank) match.world.issueCommand('player', { type: 'attackBridge', ids: [tank.id], bridgeId: 0 });
    match.tick();
  }
  rec.stop();
  const code = encodeReplayCode(rec.finalize());
  const player = createReplayPlayer(decodeReplayCode(code));
  while (player.world.tickCount < match.world.tickCount) player.step();
  assert.equal(player.world.bridges[0].hp, match.world.bridges[0].hp, '录像回放桥体剩余血量应 100% 比特一致');

  const hasCJK = s => /[\u4e00-\u9fff]/.test(String(s || ''));
  setLang('en');
  try {
    for (const id of ['derrick', 'uplink', 'bridge_hut']) {
      assert.equal(hasCJK(locItemName(id, BUILDINGS[id].name)), false, `EN building ${id} 含中文`);
    }
    for (const phrase of [
      '🌊 落水!', '🔧 大桥修复通车!', '💥 河谷大桥炸毁！渡河通道已切断',
      '💥 大桥炸毁！3 支过桥部队坠河', '🛢 油井启用 +$500',
    ]) {
      assert.equal(hasCJK(locText(phrase)), false, `EN 译文含中文: ${phrase} -> ${locText(phrase)}`);
    }
  } finally {
    setLang('zh');
  }
});
