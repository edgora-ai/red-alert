// Red Alert L4 GLB Asset Adapter
// Wraps pure L2 `GltfAssetCache` with Red Alert's TeamMask PBR palette & military rig bindings.

import * as THREE from '../../vendor/three.module.min.js';
import { GltfAssetCache, normalizeGlbScene, cloneInstanceMaterial } from '../engine/render3d/gltfAssetCache.js';
import { PAINT_HEX } from '../sim/roster.js';
import { armorPbr } from './textures.js';

const GLB_TEAM_ACCENT = {
  player: 0x48f2ff,
  enemy: 0xff5a28,
  neutral: 0xffcc48,
};

// 真实军工哑光涂装（与 equipmentModels / heroModels 保持一致，避免 GLB 载具出现亮蓝/亮白塑料玩具感）
const GLB_MILITARY_PAINT = {
  player: 0x24496e,
  enemy: 0x7e2721,
  neutral: 0x8f7c4a,
};

// TeamMask 涂装注入 + 军工拉丝微磨损 PBR 表面细节增强（按材质名自动映射八席阵营与中立涂装）
export function applyTeamPaint(root, paintKey) {
  const isNeutral = paintKey === 'neutral';
  const hex = isNeutral
    ? 0x8f7c4a
    : (GLB_MILITARY_PAINT[paintKey] ?? PAINT_HEX[paintKey] ?? 0x24496e);
  const accentHex = GLB_TEAM_ACCENT[paintKey] ?? hex;
  const col = new THREE.Color(hex);
  const accentCol = new THREE.Color(accentHex);
  const wear = typeof document !== 'undefined' ? armorPbr() : null;

  const styleOne = (orig) => {
    if (!orig) return orig;
    const matName = (orig.name || '').toLowerCase();
    if (matName.includes('team') || matName.includes('paint')) {
      const m = cloneInstanceMaterial(orig);
      m.color.copy(col);
      if (wear) {
        m.normalMap = wear.normalMap;
        m.normalScale = new THREE.Vector2(0.68, 0.68);
        m.roughnessMap = wear.roughnessMap;
      }
      m.roughness = 0.98;
      m.metalness = 0.26;
      m.envMapIntensity = 0.66;
      return m;
    }
    if (matName.includes('emissive') || matName.includes('accent')) {
      const m = cloneInstanceMaterial(orig);
      m.color.copy(accentCol).lerp(new THREE.Color(0xffffff), 0.25);
      m.emissive?.copy(accentCol);
      m.emissiveIntensity = 1.45;
      return m;
    }
    if (orig.isMeshStandardMaterial) {
      const m = cloneInstanceMaterial(orig);
      if (wear && !m.normalMap) {
        m.normalMap = wear.normalMap;
        m.normalScale = new THREE.Vector2(0.56, 0.56);
      }
      if (wear && !m.roughnessMap) {
        m.roughnessMap = wear.roughnessMap;
      }
      const isGold = matName.includes('gold');
      const isSteel = matName.includes('steel') || matName.includes('armor') || matName.includes('metal') || matName.includes('gun');
      // 压暗 GLB 原始偏白的塑料底色（如 prism.glb 白色车壳），对齐重型军工喷砂钛灰质感
      if (!isGold && m.color && (m.color.r + m.color.g + m.color.b) > 1.85) {
        m.color.multiplyScalar(0.58);
      }
      m.roughness = isGold ? 0.52 : (isSteel ? 0.78 : 0.92);
      m.metalness = isGold ? 0.84 : (isSteel ? 0.72 : Math.min(m.metalness ?? 0.32, 0.36));
      m.envMapIntensity = isGold ? 1.08 : (isSteel ? 0.86 : 0.68);
      return m;
    }
    return orig;
  };

  root.traverse(node => {
    if (!node.isMesh || !node.material) return;
    node.material = Array.isArray(node.material)
      ? node.material.map(styleOne)
      : styleOne(node.material);
    node.castShadow = true;
    node.receiveShadow = true;
  });
}

function extractRedAlertRig(root, group) {
  const turret = root.getObjectByName('Turret') || root.getObjectByName('turret');
  if (turret) {
    group.userData.turret = turret;
    const exactBarrel = turret.getObjectByName('Barrel') || turret.getObjectByName('barrel');
    const barrels = [];
    if (exactBarrel) {
      exactBarrel.userData.baseX = exactBarrel.position.x;
      barrels.push(exactBarrel);
    } else {
      turret.traverse(n => {
        if (/barrel/i.test(n.name) && n !== turret) {
          n.userData.baseX = n.position.x;
          barrels.push(n);
        }
      });
    }
    if (barrels.length) turret.userData.barrels = barrels;
  }

  const prism = root.getObjectByName('PrismCore') || root.getObjectByName('prismCore') || root.getObjectByName('prism');
  if (prism) group.userData.prism = prism;

  const pumpArm = root.getObjectByName('PumpArm') || root.getObjectByName('pumpArm');
  if (pumpArm) group.userData.pumpArm = pumpArm;
}

const redAlertAssetCache = new GltfAssetCache({
  manifestUrl: 'assets/manifest.json',
  categories: ['units', 'buildings', 'props'],
  extractRig: extractRedAlertRig,
  styleModel: applyTeamPaint,
});

export function normalizeModel(scene, spec = {}) {
  return normalizeGlbScene(scene, spec, { extractRig: extractRedAlertRig });
}

export function loadManifest() { return redAlertAssetCache.loadManifest(); }
export function preloadModels(onProgress = null) { return redAlertAssetCache.preload(onProgress); }
export function getLoadedModel(category, type, paintKey) { return redAlertAssetCache.get(category, type, paintKey); }
export function registerLoadedModel(category, type, scene, spec = {}) { redAlertAssetCache.register(category, type, scene, spec); }
export function clearModelCache() { redAlertAssetCache.clear(); }
export function hasLoadedModel(category, type) { return redAlertAssetCache.has(category, type); }
export function getLoadedModelIds() { return redAlertAssetCache.listIds(); }
export function clearAssetCache() { redAlertAssetCache.clear(); }
