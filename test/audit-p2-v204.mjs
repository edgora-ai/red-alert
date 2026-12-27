import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { buildSignatureBeam, buildEmpDomeAndTendrils, buildMaterialHitMesh } from '../src/render/weaponVfx.js';
import { Particles } from '../src/engine/render3d/particles.js';

const fakeStretch = {
  stretchBetween(m, p1, p2) {
    m.position.addVectors(p1, p2).multiplyScalar(0.5);
    m.scale.y = p1.distanceTo(p2);
  },
};

test('V204-1: buildSignatureBeam / buildEmpDomeAndTendrils / ricochet 复用 userData.shared 单位几何体，单发零 Cylinder/Torus 分配风暴', () => {
  const p1 = new THREE.Vector3(10, 0.5, 10);
  const p2 = new THREE.Vector3(16, 0.5, 14);
  const styles = [
    { type: 'beam', jag: true, vet: 2, color: 0x72dcff },
    { type: 'beam', weapon: 'prismW', color: 0xd4ff84 },
    { type: 'beam', weapon: 'beam', color: 0x3ef0ff },
    { type: 'beam', weapon: 'mirageW', color: 0xffa838 },
    { type: 'tracer', weapon: 'sniperW', color: 0xfff8d4 },
    { type: 'beam', color: 0x57ecff },
    { type: 'tracer', color: 0xffe9a8 },
  ];
  const geosA = new Set();
  const geosB = new Set();
  for (const fx of styles) {
    const gA = buildSignatureBeam(fakeStretch, fx, p1, p2, null);
    const gB = buildSignatureBeam(fakeStretch, fx, p1, p2, null);
    gA.traverse(o => {
      if (o.isMesh && (o.geometry?.type === 'CylinderGeometry' || o.geometry?.type === 'TorusGeometry')) {
        assert.equal(o.geometry.userData?.shared, true, `${fx.weapon || fx.type} 圆柱/环几何体必须标记 userData.shared=true`);
        geosA.add(o.geometry);
      }
    });
    gB.traverse(o => {
      if (o.isMesh && (o.geometry?.type === 'CylinderGeometry' || o.geometry?.type === 'TorusGeometry')) {
        geosB.add(o.geometry);
      }
    });
  }
  assert.ok(geosA.size > 0 && geosA.size <= 6, `全样式光束共享单位圆柱/圆环几何体池应极小 (实际=${geosA.size})`);
  for (const g of geosB) assert.ok(geosA.has(g), '二次开火必须 100% 复用同一 shared 几何体实例');

  // EMP 触须与重甲跳弹针复用 shared 几何体
  const emp = buildEmpDomeAndTendrils(fakeStretch, 12, 12, 4.5);
  let empSharedCyl = 0;
  emp.traverse(o => {
    if (o.isMesh && o.geometry?.type === 'CylinderGeometry') {
      assert.equal(o.geometry.userData?.shared, true);
      empSharedCyl++;
    }
  });
  assert.ok(empSharedCyl >= 48, 'EMP 6 触须 × 4 段 × 双层全部复用 shared 圆柱几何体');

  const hit1 = buildMaterialHitMesh(fakeStretch, { x: 10, y: 10, mult: 0.4, armor: 'heavy', vet: 1, dir: 0 });
  const hit2 = buildMaterialHitMesh(fakeStretch, { x: 10, y: 10, mult: 0.4, armor: 'heavy', vet: 1, dir: 0 });
  const n1 = hit1.children.find(c => c.geometry?.type === 'CylinderGeometry');
  const n2 = hit2.children.find(c => c.geometry?.type === 'CylinderGeometry');
  assert.ok(n1 && n1.geometry === n2.geometry && n1.geometry.userData?.shared === true, '跳弹针复用 shared 几何体');

  // disposeFxMesh 严禁销毁 shared 几何体
  const fxSrc = fs.readFileSync(new URL('../src/render/fxSync.js', import.meta.url), 'utf8');
  assert.ok(fxSrc.includes('if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();'),
    'disposeFxMesh 必须保护 userData.shared 共享几何体');
});

test('V204-2: Particles.update 空闲层跳过 GPU 上传，活跃层按活跃粒子段 n * itemSize 裁剪 updateRanges', () => {
  // 在 Node 中提供极简 2D Canvas 桩以实例化 Particles
  const origDoc = globalThis.document;
  const noopGrad = () => ({ addColorStop() {} });
  const fakeCtx = {
    createRadialGradient: noopGrad,
    createLinearGradient: noopGrad,
    fillRect() {}, beginPath() {}, arc() {}, fill() {}, save() {}, restore() {}, translate() {}, rotate() {},
    set fillStyle(_) {}, set globalCompositeOperation(_) {},
  };
  globalThis.document = {
    createElement: () => ({ width: 64, height: 64, getContext: () => fakeCtx }),
  };
  try {
    const scene = new THREE.Scene();
    const parts = new Particles(scene, 0.5);
    // 清除构造时的初始 version，记录空闲帧上传次数
    const initVersions = parts.layers.map(l => l.geo.attributes.position.version);
    parts.update(0.016);
    parts.update(0.016);
    for (let i = 0; i < parts.layers.length; i++) {
      assert.equal(parts.layers[i].geo.attributes.position.version, initVersions[i],
        '空闲粒子层连续 update() 严禁触发无效 needsUpdate GPU 上传');
    }

    // 仅在 sparks 层生成 3 个粒子 → 仅 sparks 层上传，且 updateRange 精确限制为 3 * itemSize
    for (let k = 0; k < 3; k++) {
      parts.spawn({ layer: 'spark', x: k, y: 1, z: k, life: 1.0, size: 0.2, col0: 0xffffff, alpha: 1 });
    }
    const vBefore = parts.layers.map(l => l.geo.attributes.position.version);
    parts.update(0.016);
    assert.equal(parts.add.geo.attributes.position.version, vBefore[0], '未生成的 add 层仍零上传');
    assert.equal(parts.smoke.geo.attributes.position.version, vBefore[2], '未生成的 smoke 层仍零上传');
    assert.equal(parts.sparks.geo.attributes.position.version, vBefore[1] + 1, '活跃 sparks 层正常上传');
    const posAttr = parts.sparks.geo.attributes.position;
    const sizeAttr = parts.sparks.geo.attributes.aSize;
    assert.deepEqual(posAttr.updateRanges, [{ start: 0, count: 9 }], 'position VBO 仅上传 3 × 3 = 9 floats');
    assert.deepEqual(sizeAttr.updateRanges, [{ start: 0, count: 3 }], 'aSize VBO 仅上传 3 × 1 = 3 floats');
  } finally {
    globalThis.document = origDoc;
  }
});
