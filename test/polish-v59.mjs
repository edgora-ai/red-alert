// V59 第 2 轮回归单测：无缝 3D 超武着色器 + 全语义指令航线坐标/分色 + 星核观战血条判定修复
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { resolveOrderVisualPoint, resolveOrderLineStyle } from '../src/render/renderer.js';

test('V59-1 resolveOrderVisualPoint 与 resolveOrderLineStyle 完整覆盖倒车/劫车/修桥/驻防/攻移/巡逻全部指令', () => {
  const foe = { id: 77, x: 42, y: 28, dead: false };
  const deadFoe = { id: 78, x: 10, y: 10, dead: true };
  const world = {
    entities: new Map([[77, foe], [78, deadFoe]]),
    bridges: [{ id: 'br1', x: 30, y: 48, broken: true }, { id: 'br2', x: 60, y: 48, broken: false }],
  };

  // 倒车（reverseMoveUnits 生成的 move+reverse 与显式 reverse）均返回落点与 amber reverse 语义
  assert.deepEqual(resolveOrderVisualPoint(world, { type: 'move', x: 12, y: 18, reverse: true }), { x: 12, y: 18 });
  assert.equal(resolveOrderLineStyle({ type: 'move', x: 12, y: 18, reverse: true }), 'reverse');
  assert.deepEqual(resolveOrderVisualPoint(world, { type: 'reverse', x: 14, y: 20 }), { x: 14, y: 20 });
  assert.equal(resolveOrderLineStyle({ type: 'reverse', x: 14, y: 20 }), 'reverse');

  // 工程师劫车（hijack）追踪目标坐标并用 special 金色标示；死亡目标安全返回 null
  assert.deepEqual(resolveOrderVisualPoint(world, { type: 'hijack', targetId: 77 }), { x: 42, y: 28 });
  assert.equal(resolveOrderLineStyle({ type: 'hijack', targetId: 77 }), 'special');
  assert.equal(resolveOrderVisualPoint(world, { type: 'hijack', targetId: 78 }), null);

  // 断桥抢修（repairBridge）返回断桥坐标，炸桥（attackBridge）对已断桥返回 null
  assert.deepEqual(resolveOrderVisualPoint(world, { type: 'repairBridge', bridgeId: 'br1' }), { x: 30, y: 48 });
  assert.equal(resolveOrderLineStyle({ type: 'repairBridge', bridgeId: 'br1' }), 'special');
  assert.equal(resolveOrderVisualPoint(world, { type: 'attackBridge', bridgeId: 'br1' }), null);
  assert.deepEqual(resolveOrderVisualPoint(world, { type: 'attackBridge', bridgeId: 'br2' }), { x: 60, y: 48 });
  assert.equal(resolveOrderLineStyle({ type: 'attackBridge', bridgeId: 'br2' }), 'attack');

  // 常规攻移、焊修、进驻
  assert.equal(resolveOrderLineStyle({ type: 'attackmove', x: 1, y: 2 }), 'attack');
  assert.equal(resolveOrderLineStyle({ type: 'fieldRepair', targetId: 77 }), 'repair');
  assert.equal(resolveOrderLineStyle({ type: 'garrison', targetId: 77 }), 'special');
  assert.equal(resolveOrderLineStyle({ type: 'move', x: 1, y: 2 }), 'move');
});

test('V59-2 核爆蘑菇云改用 FrontSide 纯 3D 坐标无缝采样 + 离子炮菲涅尔穹顶 + entityHud 观战标志修正', () => {
  const fxSrc = fs.readFileSync(new URL('../src/render/fxPowersAndSupers.js', import.meta.url), 'utf8');
  const hud = fs.readFileSync(new URL('../src/render/entityHud.js', import.meta.url), 'utf8');
  assert.ok(fxSrc.includes('V59 电影级无缝 3D 体积湍流核爆蘑菇云 Shader'), 'nukeHit 应升级为 V59 无缝 FrontSide 着色器');
  assert.ok(fxSrc.includes('V59 菲涅尔等离子能量穹顶 Shader'), 'ionHit 穹顶应升级为 V59 菲涅尔柔边着色器');
  assert.equal(hud.includes('w.spectating'), false, 'entityHud.js 不应再引用不存在的 w.spectating 字段');
  assert.ok(hud.includes('!w.observing'), 'entityHud.js 应使用正确的 w.observing 观战标志');
});
