import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/three-addons/GLTFLoader.js';
import { buildUnitModel, buildBuildingModel } from '../src/render/models.js';
import { optimizeStaticMeshes } from '../src/engine/render3d/meshOptimizer.js';
import { PostFX } from '../src/engine/render3d/postfx.js';
import {
  registerLoadedModel, getLoadedModel, hasLoadedModel, clearAssetCache,
} from '../src/render/assetLoader.js';
import { validateGlbBuffer } from '../.agents/skills/ai-game-forge/scripts/validate_glb_asset.mjs';

function countMeshes(root) {
  let n = 0;
  root.traverse(o => { if (o.isMesh) n++; });
  return n;
}

test('V46 静态子层级网格合并器 (optimizeStaticMeshes)：显著压降 Draw Call 且完整保留全部动画骨骼与泰坦接地枢轴', () => {
  const models = [
    ['apoc', 'enemy'],
    ['kirov', 'enemy'],
    ['tyrant', 'enemy'],
    ['titan', 'player'],
    ['cheetah', 'player'],
    ['yard', 'player'],
    ['factory', 'player'],
  ];
  let totalRaw = 0;
  let totalOpt = 0;
  for (const [type, side] of models) {
    const isBld = type === 'yard' || type === 'factory';
    const m = isBld ? buildBuildingModel(type, side) : buildUnitModel(type, side);
    const before = countMeshes(m);
    const hadTurret = !!m.userData.turret;
    const hadLegs = !!m.userData.legs;
    const hadShield = !!m.userData.shieldDome;
    optimizeStaticMeshes(m);
    const after = countMeshes(m);
    totalRaw += before;
    totalOpt += after;
    assert.ok(after < before, `${type} mesh count should drop (${before} -> ${after})`);
    if (hadTurret) assert.ok(m.userData.turret && m.userData.turret.parent, `${type} turret preserved`);
    if (hadLegs) assert.ok(Array.isArray(m.userData.legs) && m.userData.legs.length >= 2, `${type} legs preserved`);
    if (hadShield) {
      assert.ok(m.userData.shieldDome, `${type} shieldDome preserved`);
      m.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m);
      assert.ok(box.min.y >= -0.05 && box.min.y <= 0.05, `titan ground pivot flush (minY=${box.min.y.toFixed(3)})`);
    }
  }
  const reduction = (totalRaw - totalOpt) / totalRaw;
  assert.ok(reduction >= 0.45, `expected >=45% mesh reduction across key assets, got ${(reduction * 100).toFixed(1)}%`);
});

test('V46 次世代 PostFX 管线：双尺度 Bloom (半/四分分辨率)、CAS 微锐化与 GPU 冲击波色散触发衰减', () => {
  const mockRenderer = {
    capabilities: { isWebGL2: true },
    setRenderTarget() {},
    render() {},
  };
  const pfx = new PostFX(mockRenderer, false, 4);
  pfx.resize(1280, 720);
  assert.ok(pfx.rtScene && pfx.rtA && pfx.rtB && pfx.rtC && pfx.rtD, 'dual-scale bloom targets created');
  assert.equal(pfx.bw, 640);
  assert.equal(pfx.qw, 320);
  assert.ok(pfx.compMat.uniforms.bloomWide, 'wide bloom uniform wired');
  assert.ok(pfx.compMat.uniforms.casSharpness.value > 0.3, 'CAS sharpness active');

  // 触发 GPU 屏幕空间冲击波并校验时间推进与归零
  pfx.triggerShockwave(0.62, 0.48, 1.0, 0.40);
  assert.equal(pfx.shock.active, true);
  assert.ok(pfx.compMat.uniforms.shockAmp.value >= 0.99);
  assert.ok(Math.abs(pfx.compMat.uniforms.shockCenter.value.x - 0.62) < 1e-6);

  pfx.update(0.20);
  assert.equal(pfx.shock.active, true);
  assert.ok(pfx.shock.prog > 0.45 && pfx.shock.prog < 0.65);

  pfx.update(0.30);
  assert.equal(pfx.shock.active, false);
  assert.equal(pfx.compMat.uniforms.shockAmp.value, 0);

  // 降档至 lowfx 正确释放全部 5 个 RenderTarget
  pfx.setQuality(false, 0);
  assert.equal(pfx.rtC, null);
  assert.equal(pfx.rtD, null);
});

test('V46 真实二进制 .glb 商业资产管线：prism.glb 与 derrick.glb 通过严苛门禁 + GLTFLoader 解析 + TeamMask 八席涂装', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('assets/manifest.json'), 'utf8'));
  assert.equal(manifest.models?.units?.prism?.url, 'assets/models/prism.glb');
  assert.equal(manifest.models?.buildings?.derrick?.url, 'assets/models/derrick.glb');

  const prismBuf = fs.readFileSync(path.resolve('assets/models/prism.glb'));
  const derrickBuf = fs.readFileSync(path.resolve('assets/models/derrick.glb'));

  const vPrism = validateGlbBuffer(prismBuf, { maxTris: 3500, maxKb: 150, requireNodes: ['hull', 'Turret', 'Barrel', 'PrismCore'] });
  assert.equal(vPrism.ok, true, `prism.glb validation failed: ${vPrism.errors.join('; ')}`);
  assert.equal(vPrism.warnings.length, 0, `prism.glb warnings: ${vPrism.warnings.join('; ')}`);

  const vDerrick = validateGlbBuffer(derrickBuf, { maxTris: 3500, maxKb: 150, requireNodes: ['hull', 'PumpArm'] });
  assert.equal(vDerrick.ok, true, `derrick.glb validation failed: ${vDerrick.errors.join('; ')}`);
  assert.equal(vDerrick.warnings.length, 0, `derrick.glb warnings: ${vDerrick.warnings.join('; ')}`);

  // 用真实 GLTFLoader 解析并验证注册、阵营涂装与骨骼抽取
  const loader = new GLTFLoader();
  const parseGlb = buf => new Promise((res, rej) => {
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    loader.parse(ab, '', res, rej);
  });

  clearAssetCache();
  try {
    const [gPrism, gDerrick] = await Promise.all([parseGlb(prismBuf), parseGlb(derrickBuf)]);
    registerLoadedModel('units', 'prism', gPrism.scene, manifest.models.units.prism);
    registerLoadedModel('buildings', 'derrick', gDerrick.scene, manifest.models.buildings.derrick);

    assert.equal(hasLoadedModel('units', 'prism'), true);
    assert.equal(hasLoadedModel('buildings', 'derrick'), true);

    const bluePrism = buildUnitModel('prism', 'player');
    const redPrism = buildUnitModel('prism', 'enemy');
    assert.equal(bluePrism.userData.glbAsset, true);
    assert.ok(bluePrism.userData.turret, 'GLB Prism exposes articulated Turret');
    assert.ok(bluePrism.userData.turret.userData.barrels?.length >= 1, 'GLB Prism exposes recoiling Barrel');
    assert.ok(bluePrism.userData.prism, 'GLB Prism exposes spinning PrismCore');

    // 验证 TeamMask 动态涂装已区分盟军(蓝)与红军(红)且未污染模板
    const teamColorOf = root => {
      let hex = null;
      root.traverse(n => {
        if (n.isMesh && /team|paint/i.test(n.material?.name || '')) hex = n.material.color.getHex();
      });
      return hex;
    };
    const blueHex = teamColorOf(bluePrism);
    const redHex = teamColorOf(redPrism);
    assert.ok(blueHex && redHex && blueHex !== redHex, `team paint differs (${blueHex?.toString(16)} vs ${redHex?.toString(16)})`);

    // 验证油井摇臂与接地高度
    const derrick = getLoadedModel('buildings', 'derrick', 'player');
    assert.equal(derrick.userData.glbAsset, true);
    assert.ok(derrick.userData.pumpArm, 'GLB Oil Derrick exposes animated PumpArm');
    derrick.updateMatrixWorld(true);
    const dBox = new THREE.Box3().setFromObject(derrick);
    assert.ok(Math.abs(dBox.min.y) < 0.05, `GLB derrick rests flush on ground (minY=${dBox.min.y.toFixed(3)})`);

    // optimizeStaticMeshes 跳过共享 GLB 资产且不破坏其几何体
    optimizeStaticMeshes(bluePrism);
    assert.equal(bluePrism.userData.glbAsset, true);
  } finally {
    clearAssetCache();
  }
});
