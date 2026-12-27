// L2 Reusable 3D Scene Graph Disposal Utility — Pure Three.js (Zero Red Alert Imports)
// Safely disposes geometries, materials & diffuse maps while respecting `userData.shared` and caller-owned shared pools.

/**
 * Recursively disposes GPU resources owned by a Three.js Object3D subtree.
 * @param {object} root Three.js Object3D
 * @param {object} [opts]
 * @param {Set<object>|null} [opts.sharedMaterials] If provided, skips geometry disposal on Meshes and only disposes non-shared materials
 * @param {Set<object>|null} [opts.sharedGeometries] Geometries never to dispose
 * @param {Set<object>|null} [opts.sharedTextures] Textures never to dispose
 * @param {(tex: object) => boolean} [opts.isSharedTexture] Optional predicate for externally pooled textures
 */
export function disposeObject3D(root, opts = {}) {
  if (!root || typeof root.traverse !== 'function') return;
  const {
    sharedMaterials = null,
    sharedGeometries = null,
    sharedTextures = null,
    isSharedTexture = null,
  } = opts;

  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposedTexs = new Set();

  root.traverse(node => {
    if (!node.isMesh && !node.isSprite && !node.isLine && !node.isLineSegments) return;
    const mats = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);

    if (node.isMesh && sharedMaterials) {
      for (const mat of mats) {
        if (!mat || disposedMats.has(mat) || sharedMaterials.has(mat) || mat.userData?.shared) continue;
        disposedMats.add(mat);
        mat.dispose?.();
      }
      return;
    }

    const geo = node.geometry;
    if (!node.isSprite && geo && !disposedGeos.has(geo) && !geo.userData?.shared && !(sharedGeometries && sharedGeometries.has(geo))) {
      disposedGeos.add(geo);
      geo.dispose?.();
    }

    for (const mat of mats) {
      if (!mat || disposedMats.has(mat)) continue;
      const map = mat.map;
      if (
        map
        && !disposedTexs.has(map)
        && !map.userData?.shared
        && !(sharedTextures && sharedTextures.has(map))
        && !(isSharedTexture && isSharedTexture(map))
      ) {
        disposedTexs.add(map);
        map.dispose?.();
      }
      if (!mat.userData?.shared) {
        disposedMats.add(mat);
        mat.dispose?.();
      }
    }
  });
}
