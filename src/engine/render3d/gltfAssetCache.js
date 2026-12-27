// L2 Reusable 3D Render Toolkit — Generic GLB Asset Cache, Manifest Loader & Grounding Normalizer
// Zero game-specific literals, palettes, or bone names; games inject `extractRig` and `styleModel` hooks.

import * as THREE from '../../../vendor/three.module.min.js';
import { GLTFLoader } from '../../../vendor/three-addons/GLTFLoader.js';

const MATERIAL_TEX_SLOTS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap',
  'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap', 'lightMap', 'envMap',
];

export function markSharedTemplate(scene) {
  scene.traverse(node => {
    if (!node.isMesh) return;
    if (node.geometry) node.geometry.userData = { ...(node.geometry.userData || {}), shared: true };
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        m.userData = { ...(m.userData || {}), shared: true };
        for (const slot of MATERIAL_TEX_SLOTS) {
          const tex = m[slot];
          if (tex && tex.isTexture) {
            tex.userData = { ...(tex.userData || {}), shared: true };
          }
        }
      }
    }
  });
}

export function cloneInstanceMaterial(mat) {
  const cloned = mat.clone();
  cloned.userData = { ...(cloned.userData || {}), shared: false };
  return cloned;
}

export function disposeTemplate(scene) {
  if (!scene) return;
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  scene.traverse(node => {
    if (!node.isMesh) return;
    if (node.geometry) geos.add(node.geometry);
    if (node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of list) {
        mats.add(m);
        for (const slot of MATERIAL_TEX_SLOTS) {
          if (m[slot]?.isTexture) texs.add(m[slot]);
        }
      }
    }
  });
  for (const t of texs) t.dispose?.();
  for (const m of mats) m.dispose?.();
  for (const g of geos) g.dispose?.();
}

export function normalizeGlbScene(scene, spec = {}, { extractRig = null } = {}) {
  const group = new THREE.Group();
  const root = scene.clone(true);
  if (spec.scale) root.scale.setScalar(spec.scale);
  if (spec.rotateY) root.rotation.y = spec.rotateY;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y)) root.position.y -= box.min.y;
  group.add(root);
  group.userData.glbAsset = true;
  if (typeof extractRig === 'function') extractRig(root, group, spec);
  return group;
}

export class GltfAssetCache {
  constructor({
    manifestUrl = 'assets/manifest.json',
    categories = ['units', 'buildings', 'props'],
    extractRig = null,
    styleModel = null,
    loader = null,
  } = {}) {
    this.manifestUrl = manifestUrl;
    this.categories = categories;
    this.extractRig = extractRig;
    this.styleModel = styleModel;
    this.loader = loader || (typeof window !== 'undefined' ? new GLTFLoader() : null);
    this._manifest = null;
    this._cache = new Map();
    this._preloadPromise = null;
  }

  async loadManifest() {
    if (this._manifest) return this._manifest;
    const emptyModels = {};
    for (const cat of this.categories) emptyModels[cat] = {};
    if (typeof fetch !== 'function' || typeof window === 'undefined') {
      this._manifest = { version: 1, terrain: {}, models: emptyModels };
      return this._manifest;
    }
    try {
      const res = await fetch(this.manifestUrl);
      if (res.ok) this._manifest = await res.json();
    } catch { /* offline/headless fallback */ }
    this._manifest ??= { version: 1, terrain: {}, models: emptyModels };
    return this._manifest;
  }

  async preload(onProgress = null) {
    if (!this.loader) return 0;
    if (this._preloadPromise) {
      const n = await this._preloadPromise;
      onProgress?.(n, n);
      return n;
    }
    this._preloadPromise = (async () => {
      const manifest = await this.loadManifest();
      const entries = [];
      for (const cat of this.categories) {
        for (const [key, spec] of Object.entries(manifest.models?.[cat] || {})) {
          if (spec?.url) entries.push({ id: `${cat}:${key}`, spec });
        }
      }
      let done = 0;
      await Promise.all(entries.map(async ({ id, spec }) => {
        if (!this._cache.has(id)) {
          try {
            const gltf = await this.loader.loadAsync(spec.url);
            markSharedTemplate(gltf.scene);
            this._cache.set(id, { scene: gltf.scene, spec });
          } catch { /* graceful procedural fallback */ }
        }
        done++;
        onProgress?.(done, entries.length);
      }));
      return this._cache.size;
    })();
    try {
      return await this._preloadPromise;
    } finally {
      this._preloadPromise = null;
    }
  }

  get(category, type, styleKey = null, { extractRig = this.extractRig, styleModel = this.styleModel } = {}) {
    const entry = this._cache.get(`${category}:${type}`);
    if (!entry) return null;
    const group = normalizeGlbScene(entry.scene, entry.spec, { extractRig });
    if (styleKey && typeof styleModel === 'function') styleModel(group, styleKey, entry.spec);
    return group;
  }

  register(category, type, scene, spec = {}) {
    const key = `${category}:${type}`;
    const prev = this._cache.get(key);
    if (prev && prev.scene !== scene) disposeTemplate(prev.scene);
    markSharedTemplate(scene);
    this._cache.set(key, { scene, spec });
  }

  has(category, type) {
    return this._cache.has(`${category}:${type}`);
  }

  listIds() {
    return [...this._cache.keys()];
  }

  clear() {
    for (const entry of this._cache.values()) disposeTemplate(entry.scene);
    this._cache.clear();
    this._preloadPromise = null;
  }

  dispose() {
    this.clear();
    this._manifest = null;
  }
}
