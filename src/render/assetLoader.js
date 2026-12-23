// M2 / V46 商业级资产管线：GLB 模型异步加载器 + TeamMask 阵营涂装着色 + 军工微磨损 PBR 注入 + 离线纹理管理
// 设计原则：
// 1. 零外部 CDN 依赖：全部从本地 assets/ 目录加载；
// 2. 自动无痛回退：任何未配置 GLB 或加载中/Node 测试环境，瞬时回退到高精度 PBR 程序化模型，零阻塞、零报错；
// 3. 统一尺度与朝向规范：GLB 规范化为 y=0 落地、车头朝 +X、1 单位 = 1 瓦片，自动挂载 Turret / Barrel / PrismCore / PumpArm 骨骼。

import * as THREE from '../../vendor/three.module.min.js';
import { GLTFLoader } from '../../vendor/three-addons/GLTFLoader.js';
import { PAINT_HEX } from '../sim/roster.js';
import { armorPbr } from './textures.js';

let _manifest = null;
const _gltfCache = new Map();
const _loader = typeof window !== 'undefined' ? new GLTFLoader() : null;

const GLB_TEAM_ACCENT = {
  player: 0x48f2ff,
  enemy: 0xff5a28,
  neutral: 0xffcc48,
};

export async function loadManifest() {
  if (_manifest) return _manifest;
  if (typeof fetch !== 'function' || typeof window === 'undefined') {
    _manifest = { version: 1, terrain: {}, models: { units: {}, buildings: {}, props: {} } };
    return _manifest;
  }
  try {
    const res = await fetch('assets/manifest.json');
    if (res.ok) _manifest = await res.json();
  } catch { /* 无网络或测试环境回退空清单 */ }
  _manifest ??= { version: 1, terrain: {}, models: { units: {}, buildings: {}, props: {} } };
  return _manifest;
}

// TeamMask 涂装注入 + 军工拉丝微磨损 PBR 表面细节增强（按材质名自动映射八席阵营与中立涂装）
export function applyTeamPaint(root, paintKey) {
  const isNeutral = paintKey === 'neutral';
  const hex = isNeutral ? 0xd8c46a : (PAINT_HEX[paintKey] ?? 0x3b8eea);
  const accentHex = GLB_TEAM_ACCENT[paintKey] ?? hex;
  const col = new THREE.Color(hex);
  const accentCol = new THREE.Color(accentHex);
  const wear = typeof document !== 'undefined' ? armorPbr() : null;

  root.traverse(node => {
    if (!node.isMesh || !node.material) return;
    const matName = (node.material.name || '').toLowerCase();
    if (matName.includes('team') || matName.includes('paint')) {
      const m = node.material.clone();
      m.userData = { ...(m.userData || {}), shared: false };
      m.color.copy(col);
      if (wear) {
        m.normalMap = wear.normalMap;
        m.normalScale = new THREE.Vector2(0.28, 0.28);
        m.roughnessMap = wear.roughnessMap;
      }
      m.envMapIntensity = 1.05;
      node.material = m;
    } else if (matName.includes('emissive') || matName.includes('accent')) {
      const m = node.material.clone();
      m.userData = { ...(m.userData || {}), shared: false };
      m.color.copy(accentCol).lerp(new THREE.Color(0xffffff), 0.35);
      m.emissive?.copy(accentCol);
      m.emissiveIntensity = 2.15;
      node.material = m;
    } else if (wear && (matName.includes('steel') || matName.includes('gold') || matName.includes('armor'))) {
      const m = node.material.clone();
      m.userData = { ...(m.userData || {}), shared: false };
      m.normalMap = wear.normalMap;
      m.normalScale = new THREE.Vector2(0.24, 0.24);
      m.roughnessMap = wear.roughnessMap;
      m.envMapIntensity = matName.includes('gold') ? 1.25 : 0.98;
      node.material = m;
    }
    node.castShadow = true;
    node.receiveShadow = true;
  });
}

// 规范化加载的 GLB 场景并抽取标准子骨骼（Turret / Barrel / PrismCore / PumpArm）
export function normalizeModel(scene, spec = {}) {
  const group = new THREE.Group();
  const root = scene.clone(true);
  if (spec.scale) root.scale.setScalar(spec.scale);
  if (spec.rotateY) root.rotation.y = spec.rotateY;
  // 落地对齐 y = 0
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y)) root.position.y -= box.min.y;
  group.add(root);
  group.userData.glbAsset = true;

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

  return group;
}

function markSharedTemplate(scene) {
  scene.traverse(node => {
    if (!node.isMesh) return;
    if (node.geometry) node.geometry.userData = { ...(node.geometry.userData || {}), shared: true };
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) m.userData = { ...(m.userData || {}), shared: true };
    }
  });
}

// 预加载 manifest 中配置的 GLB（不阻塞首屏，加载完成后自动对后续新建实例生效）
export async function preloadModels(onProgress = null) {
  if (!_loader) return 0;
  const manifest = await loadManifest();
  const entries = [];
  for (const cat of ['units', 'buildings', 'props']) {
    for (const [key, spec] of Object.entries(manifest.models?.[cat] || {})) {
      if (spec?.url) entries.push({ id: `${cat}:${key}`, spec });
    }
  }
  let done = 0;
  await Promise.all(entries.map(async ({ id, spec }) => {
    try {
      const gltf = await _loader.loadAsync(spec.url);
      markSharedTemplate(gltf.scene);
      _gltfCache.set(id, { scene: gltf.scene, spec });
    } catch { /* 单项加载失败自动回退程序化模型 */ }
    done++;
    onProgress?.(done, entries.length);
  }));
  return _gltfCache.size;
}

// 同步查询已就绪的 GLB 模型克隆（未就绪返回 null，调用方立即回退程序化 PBR 模型）
export function getLoadedModel(category, type, paintKey) {
  const entry = _gltfCache.get(`${category}:${type}`);
  if (!entry) return null;
  const group = normalizeModel(entry.scene, entry.spec);
  if (paintKey) applyTeamPaint(group, paintKey);
  return group;
}

// 单元测试/离线调试直接注入已解析 GLB 场景
export function registerLoadedModel(category, type, scene, spec = {}) {
  markSharedTemplate(scene);
  _gltfCache.set(`${category}:${type}`, { scene, spec });
}

export function hasLoadedModel(category, type) {
  return _gltfCache.has(`${category}:${type}`);
}

export function getLoadedModelIds() {
  return [..._gltfCache.keys()];
}

export function clearAssetCache() {
  _gltfCache.clear();
}
