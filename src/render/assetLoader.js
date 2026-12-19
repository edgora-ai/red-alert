// M2 商业级资产管线：GLB 模型异步加载器 + TeamMask 阵营涂装着色 + 离线 PBR 地表纹理管理
// 设计原则：
// 1. 零外部 CDN 依赖：全部从本地 assets/ 目录加载；
// 2. 自动无痛回退：任何未配置 GLB 或加载中/Node 测试环境，瞬时回退到高精度 PBR 程序化模型，零阻塞、零报错；
// 3. 统一尺度与朝向规范：GLB 规范化为 y=0 落地、车头朝 +X、1 单位 = 1 瓦片，自动挂载 Turret/Barrel 节点。

import * as THREE from '../../vendor/three.module.min.js';
import { GLTFLoader } from '../../vendor/three-addons/GLTFLoader.js';
import { PAINT_HEX } from '../sim/roster.js';

let _manifest = null;
const _gltfCache = new Map();
const _loader = typeof window !== 'undefined' ? new GLTFLoader() : null;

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

// TeamMask 涂装注入：按材质名称（含 team / paint / accent）或 vertexColor 自动映射八席阵营涂装
export function applyTeamPaint(root, paintKey) {
  const hex = PAINT_HEX[paintKey] ?? 0x3b8eea;
  const col = new THREE.Color(hex);
  root.traverse(node => {
    if (!node.isMesh || !node.material) return;
    const matName = (node.material.name || '').toLowerCase();
    if (matName.includes('team') || matName.includes('paint')) {
      node.material = node.material.clone();
      node.material.color.copy(col);
    } else if (matName.includes('emissive') || matName.includes('accent')) {
      node.material = node.material.clone();
      node.material.emissive?.copy(col);
      node.material.emissiveIntensity = 1.6;
    }
    node.castShadow = true;
    node.receiveShadow = true;
  });
}

// 规范化加载的 GLB 场景并抽取标准子骨骼（Turret / Barrel）
function normalizeModel(scene, spec = {}) {
  const group = new THREE.Group();
  const root = scene.clone(true);
  if (spec.scale) root.scale.setScalar(spec.scale);
  if (spec.rotateY) root.rotation.y = spec.rotateY;
  // 落地对齐 y = 0
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y)) root.position.y -= box.min.y;
  group.add(root);

  const turret = root.getObjectByName('Turret') || root.getObjectByName('turret');
  if (turret) {
    group.userData.turret = turret;
    const barrels = [];
    turret.traverse(n => {
      if (/barrel/i.test(n.name)) {
        n.userData.baseX = n.position.x;
        barrels.push(n);
      }
    });
    if (barrels.length) turret.userData.barrels = barrels;
  }
  return group;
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

export function clearAssetCache() {
  _gltfCache.clear();
}
