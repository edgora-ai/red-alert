// L2 Reusable 3D Render Toolkit Barrel — Pure Three.js Rendering Primitives (Zero Red Alert Imports)

export { GroundDecalBatch } from './decalBatch.js';
export { optimizeStaticMeshes, DEFAULT_DYNAMIC_NODE_PATTERN } from './meshOptimizer.js';
export { PostFX } from './postfx.js';
export { Particles } from './particles.js';
export { RtsCameraController } from './rtsCamera.js';
export { GltfAssetCache, normalizeGlbScene, markSharedTemplate, cloneInstanceMaterial, disposeTemplate } from './gltfAssetCache.js';
export { createWorldFog, updateWorldFog, applyWorldFog, disposeWorldFog } from './worldFogShader.js';
export {
  hash2,
  vnoise,
  fbm,
  tileNoise,
  clamp01,
  smoothstep,
  blurScalarField,
  sampleBilinearField,
  sampleHeightGrid,
  buildNormalTextureFromHeight,
} from './terrainHeightfield.js';
export { disposeObject3D, createDisposableBag } from './sceneDisposal.js';
export { InstancedModelBatch, InstancedModelBatcher } from './instancedBatcher.js';
export { InstancedHealthBarBatch } from './healthBarBatch.js';
