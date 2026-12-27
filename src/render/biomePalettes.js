// Red Alert L4 3D Biome Palette & Deterministic Value-Noise Bridge
// Delegates pure biome palettes to L3 `src/data/biomePalettes.js` and deterministic noise math to L2 `src/engine/render3d/terrainHeightfield.js`.

export { BIOMES, getBiome } from '../data/biomePalettes.js';
export { hash2, vnoise, fbm, clamp01, smoothstep } from '../engine/render3d/terrainHeightfield.js';
