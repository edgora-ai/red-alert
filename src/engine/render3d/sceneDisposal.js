// L2 Reusable 3D Scene Graph Disposal Utility — Pure Three.js (Zero Red Alert Imports)
// Safely disposes geometries, InstancedMesh buffers, materials & diffuse maps while respecting `userData.shared`
// and caller-owned shared pools (never destroys diffuse maps owned by shared materials).

/**
 * Recursively disposes GPU resources owned by a Three.js Object3D subtree.
 * @param {object} root Three.js Object3D
 * @param {object} [opts]
 * @param {Set<object>|null} [opts.sharedMaterials] Materials never to dispose (their textures are also preserved)
 * @param {Set<object>|null} [opts.sharedGeometries] Geometries never to dispose
 * @param {Set<object>|null} [opts.sharedTextures] Textures never to dispose
 * @param {(tex: object) => boolean} [opts.isSharedTexture] Optional predicate for externally pooled textures
 */
const PBR_TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap'];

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
    if (!node.isMesh && !node.isSprite && !node.isLine && !node.isLineSegments && !node.isPoints) return;

    if (node.isInstancedMesh) {
      node.dispose?.();
    }

    const mats = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
    const usesSharedMat = Boolean(sharedMaterials && mats.some(m => m && sharedMaterials.has(m)));

    const geo = node.geometry;
    if (
      !node.isSprite
      && !usesSharedMat
      && geo
      && !disposedGeos.has(geo)
      && !geo.userData?.shared
      && !(sharedGeometries && sharedGeometries.has(geo))
    ) {
      disposedGeos.add(geo);
      geo.dispose?.();
    }

    for (const mat of mats) {
      if (!mat || disposedMats.has(mat) || mat.userData?.shared || (sharedMaterials && sharedMaterials.has(mat))) continue;
      disposedMats.add(mat);
      for (const slot of PBR_TEXTURE_SLOTS) {
        const tex = mat[slot];
        if (
          tex
          && !disposedTexs.has(tex)
          && !tex.userData?.shared
          && !(sharedTextures && sharedTextures.has(tex))
          && !(isSharedTexture && isSharedTexture(tex))
        ) {
          disposedTexs.add(tex);
          tex.dispose?.();
        }
      }
      mat.dispose?.();
    }
  });
}

/**
 * Lightweight managed GPU/DOM resource registry for Renderer / Scene subsystems.
 * Guarantees idempotent, exception-safe teardown of tracked geometries, textures, materials, Object3Ds & callbacks.
 */
export function createDisposableBag() {
  const entries = [];
  const seen = new Set();

  function track(resource, customDispose = null) {
    if (!resource) return resource;
    if (seen.has(resource)) return resource;
    seen.add(resource);
    entries.push({ resource, customDispose });
    return resource;
  }

  function disposeAll() {
    const snapshot = entries.splice(0);
    seen.clear();
    for (let i = snapshot.length - 1; i >= 0; i--) {
      const { resource, customDispose } = snapshot[i];
      try {
        if (typeof customDispose === 'function') {
          customDispose(resource);
        } else if (typeof resource === 'function') {
          resource();
        } else if (typeof resource.dispose === 'function') {
          resource.dispose();
        } else if (typeof resource.traverse === 'function') {
          disposeObject3D(resource);
        }
      } catch (_) { /* keep draining remaining resources */ }
    }
  }

  return {
    track,
    disposeAll,
    get size() { return entries.length; },
  };
}
