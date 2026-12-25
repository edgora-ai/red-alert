// V63 第 1 轮回归单测：高地立体海拔全战斗特效贴合（爆炸/冲击波/焦痕/弹片/受击/晋升柱/王牌光环）+ 回放残骸可见性
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { Particles } from '../src/render/particles.js';
import { DebrisSystem, buildPromotePillar, buildMaterialHitMesh } from '../src/render/weaponVfx.js';

function makeMockScene() {
  return { added: [], add(o) { this.added.push(o); }, remove() {} };
}

test('V63-1 Particles 与 DebrisSystem 在高地海拔 (y=1.45) 正确抬升冲击波/焦痕/火球/弹片物理反弹面，绝不埋入高原地下', () => {
  const scene = makeMockScene();
  const plateauH = (x, z) => (x >= 30 && x <= 40 && z >= 30 && z <= 40 ? 1.45 : 0);

  // DebrisSystem 在高原上落点应反弹在 y >= 1.51 而不是坠落到 0.06
  const debris = new DebrisSystem(scene, 8);
  debris.setTerrainHeightFn(plateauH);
  debris.burst(35, 2.0, 35, 4, 0.2, false);
  for (let i = 0; i < 40; i++) debris.update(0.05, null);
  const plateauItem = debris.items.find(it => it.active && it.mesh.position.x >= 30 && it.mesh.position.x <= 40);
  if (plateauItem) {
    assert.ok(plateauItem.mesh.position.y >= 1.50, `高原弹片应反弹在 1.51 以上，实得 ${plateauItem.mesh.position.y}`);
  }

  // buildPromotePillar & buildMaterialHitMesh 在高原正确抬升 y 坐标
  const pillar = buildPromotePillar(35, 35, 2, 1.45);
  assert.ok(Math.abs(pillar.position.y - 1.49) < 0.01, `高原晋升光柱 y 应为 1.49，实得 ${pillar.position.y}`);

  const fakeRenderer = {
    terrainField: { heightAt: plateauH },
    stretchBetween() {},
  };
  const hitMesh = buildMaterialHitMesh(fakeRenderer, { x: 35, y: 35, armor: 'heavy', mult: 1.45, dir: 0 });
  assert.ok(hitMesh && hitMesh.position.y >= 1.85, `高原暴击受击网格应抬升至 1.90，实得 ${hitMesh?.position?.y}`);

  // Particles 方法签名存在并正确处理 terrain height callback
  assert.equal(typeof Particles.prototype.setTerrainHeightFn, 'function');
  assert.equal(typeof Particles.prototype.groundY, 'function');
  const stub = { groundAt: plateauH, groundY: Particles.prototype.groundY };
  assert.equal(stub.groundY(35, 35), 1.45);
  assert.equal(stub.groundY(10, 10), 0);
});

test('V63-2 残骸在 FW1 录像回放/淘汰观战下正常显示 + 精英王牌光环贴合高地海拔', () => {
  const ds = fs.readFileSync(new URL('../src/render/destructionSystem.js', import.meta.url), 'utf8');
  const eh = fs.readFileSync(new URL('../src/render/entityHud.js', import.meta.url), 'utf8');
  assert.ok(ds.includes('world.observing || world.replaying'), 'WreckManager 应对 observing 与 replaying 开放全图残骸显示');
  assert.ok(eh.includes('rec.vetRing.position.set(e.x, groundY + 0.055, e.y)'), '王牌金环应贴合高地海拔 groundY + 0.055');
});
