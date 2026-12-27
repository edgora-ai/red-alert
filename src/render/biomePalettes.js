// Red Alert L4 Biome Aesthetic Palettes & Deterministic Value-Noise Helpers
// Extracted from `src/render/terrain.js` as a pure leaf module shared by terrain, scenicWorld & minimap.

import { T } from '../config.js';

// 六张地图独立美术生态主题（地表/水体色板均使用物理线性空间 RGB，避免 ACES/sRGB 编码后发白发灰）
export const BIOMES = {
  standard: {
    name: '工业矿区',
    bg: 0x0d151e,
    fogColor: 0x4b5c6b,
    fogDensity: 0.0019,
    skyZenith: [0.06, 0.16, 0.34],
    skyHorizon: [0.44, 0.50, 0.56],
    skyGround: [0.05, 0.07, 0.09],
    sunColor: 0xffe0b0,
    sunIntensity: 3.05,
    hemiSky: 0x8db6de,
    hemiGround: 0x2a231c,
    hemiIntensity: 0.68,
    fillColor: 0x8fb2d4,
    fillIntensity: 0.30,
    grassA: [0.115, 0.168, 0.068],
    grassB: [0.068, 0.112, 0.048],
    grassTint: [0.92, 1.04, 0.80],
    dirt: [0.225, 0.152, 0.082],
    dirtTint: [1.06, 0.96, 0.84],
    rock: [0.098, 0.108, 0.128],
    rockTint: [0.84, 0.88, 0.96],
    concrete: [0.148, 0.172, 0.200],
    concTint: [0.86, 0.92, 1.00],
    oreBed: [0.102, 0.056, 0.022],
    snowLine: 1.32,
    defaultTod: 'day',
    defaultWeather: 'clear',
    waterShallow: [0.032, 0.168, 0.215],
    waterDeep: [0.006, 0.026, 0.058],
    mini: { [T.GRASS]: '#425638', [T.TREE]: '#263d24', [T.ROCK]: '#555963', [T.WATER]: '#173d56', [T.ORE]: '#b9903d', [T.HIGH]: '#7a8862' },
  },
  river: {
    name: '晨雾河谷',
    bg: 0x0b1720,
    fogColor: 0x567185,
    fogDensity: 0.0018,
    skyZenith: [0.05, 0.19, 0.38],
    skyHorizon: [0.48, 0.60, 0.69],
    skyGround: [0.04, 0.08, 0.10],
    sunColor: 0xffedd0,
    sunIntensity: 3.0,
    hemiSky: 0x9ecae8,
    hemiGround: 0x203025,
    hemiIntensity: 0.70,
    fillColor: 0x9ec3e2,
    fillIntensity: 0.32,
    grassA: [0.078, 0.168, 0.082],
    grassB: [0.046, 0.116, 0.064],
    grassTint: [0.78, 1.08, 0.88],
    dirt: [0.195, 0.162, 0.096],
    dirtTint: [0.98, 0.96, 0.86],
    rock: [0.088, 0.115, 0.124],
    rockTint: [0.82, 0.94, 0.96],
    concrete: [0.152, 0.184, 0.208],
    concTint: [0.88, 0.96, 1.02],
    oreBed: [0.108, 0.062, 0.026],
    snowLine: 1.02,
    defaultTod: 'dawn',
    defaultWeather: 'mist',
    waterShallow: [0.026, 0.215, 0.272],
    waterDeep: [0.005, 0.034, 0.076],
    mini: { [T.GRASS]: '#38573f', [T.TREE]: '#203d27', [T.ROCK]: '#4f5e61', [T.WATER]: '#164965', [T.ORE]: '#be9842', [T.HIGH]: '#6c876e' },
  },
  maze: {
    name: '玄武峡谷',
    bg: 0x0e0f18,
    fogColor: 0x3b4052,
    fogDensity: 0.0021,
    skyZenith: [0.05, 0.08, 0.20],
    skyHorizon: [0.42, 0.33, 0.34],
    skyGround: [0.05, 0.05, 0.07],
    sunColor: 0xffc694,
    sunIntensity: 3.15,
    hemiSky: 0x7c90ba,
    hemiGround: 0x241d22,
    hemiIntensity: 0.66,
    fillColor: 0x8998bd,
    fillIntensity: 0.30,
    grassA: [0.098, 0.122, 0.084],
    grassB: [0.064, 0.082, 0.068],
    grassTint: [0.82, 0.86, 0.84],
    dirt: [0.188, 0.112, 0.076],
    dirtTint: [0.96, 0.82, 0.78],
    rock: [0.054, 0.060, 0.084],
    rockTint: [0.64, 0.68, 0.82],
    concrete: [0.128, 0.148, 0.178],
    concTint: [0.78, 0.84, 0.94],
    oreBed: [0.118, 0.054, 0.024],
    lavaGlow: 1.0,
    snowLine: 9.9,
    defaultTod: 'dusk',
    defaultWeather: 'clear',
    waterShallow: [0.024, 0.124, 0.178],
    waterDeep: [0.006, 0.019, 0.044],
    mini: { [T.GRASS]: '#40493e', [T.TREE]: '#29382a', [T.ROCK]: '#3f4352', [T.WATER]: '#153247', [T.ORE]: '#c49642', [T.HIGH]: '#6b7268' },
  },
  plains: {
    name: '战火草原',
    bg: 0x10181f,
    fogColor: 0x5d7282,
    fogDensity: 0.0017,
    skyZenith: [0.08, 0.21, 0.40],
    skyHorizon: [0.54, 0.60, 0.63],
    skyGround: [0.06, 0.07, 0.06],
    sunColor: 0xffebc6,
    sunIntensity: 3.1,
    hemiSky: 0xa5c8e4,
    hemiGround: 0x2e3121,
    hemiIntensity: 0.70,
    fillColor: 0xa5c3de,
    fillIntensity: 0.32,
    grassA: [0.138, 0.192, 0.074],
    grassB: [0.094, 0.145, 0.060],
    grassTint: [1.06, 1.08, 0.82],
    dirt: [0.255, 0.188, 0.092],
    dirtTint: [1.10, 1.00, 0.84],
    rock: [0.146, 0.146, 0.134],
    rockTint: [0.98, 0.96, 0.90],
    concrete: [0.168, 0.188, 0.202],
    concTint: [0.92, 0.94, 0.96],
    oreBed: [0.124, 0.074, 0.028],
    snowLine: 1.55,
    defaultTod: 'day',
    defaultWeather: 'clear',
    waterShallow: [0.030, 0.188, 0.232],
    waterDeep: [0.006, 0.030, 0.066],
    mini: { [T.GRASS]: '#4a5f3b', [T.TREE]: '#2e4727', [T.ROCK]: '#64645e', [T.WATER]: '#18445c', [T.ORE]: '#c69d43', [T.HIGH]: '#889464' },
  },
  urban: {
    name: '废墟都市',
    bg: 0x0f1621,
    fogColor: 0x4c5c70,
    fogDensity: 0.00175,
    skyZenith: [0.06, 0.13, 0.26],
    skyHorizon: [0.52, 0.45, 0.44],
    skyGround: [0.06, 0.08, 0.10],
    sunColor: 0xffdbb2,
    sunIntensity: 3.65,
    hemiSky: 0x9ec0e0,
    hemiGround: 0x35353a,
    hemiIntensity: 0.92,
    fillColor: 0x9eb8d8,
    fillIntensity: 0.50,
    grassA: [0.092, 0.124, 0.084],
    grassB: [0.064, 0.090, 0.068],
    grassTint: [0.84, 0.92, 0.82],
    dirt: [0.195, 0.175, 0.155],
    dirtTint: [0.96, 0.92, 0.88],
    rock: [0.135, 0.140, 0.152],
    rockTint: [0.92, 0.94, 0.98],
    concrete: [0.168, 0.184, 0.210],
    concTint: [0.92, 0.96, 1.02],
    oreBed: [0.112, 0.062, 0.025],
    snowLine: 9.9,
    defaultTod: 'dusk',
    defaultWeather: 'clear',
    waterShallow: [0.028, 0.140, 0.185],
    waterDeep: [0.006, 0.022, 0.048],
    mini: { [T.GRASS]: '#434c48', [T.TREE]: '#2c3a2e', [T.ROCK]: '#5e626d', [T.WATER]: '#1a364a', [T.ORE]: '#c29842', [T.HIGH]: '#767d85' },
  },
  arctic: {
    name: '雪原要塞',
    bg: 0x0d1a26,
    fogColor: 0x8aa8c0,
    fogDensity: 0.00175,
    skyZenith: [0.07, 0.22, 0.42],
    skyHorizon: [0.62, 0.72, 0.82],
    skyGround: [0.08, 0.12, 0.16],
    sunColor: 0xeaf4ff,
    sunIntensity: 3.15,
    hemiSky: 0xc2def4,
    hemiGround: 0x3b4d60,
    hemiIntensity: 0.78,
    fillColor: 0xb6d6f0,
    fillIntensity: 0.36,
    grassA: [0.48, 0.58, 0.68],
    grassB: [0.38, 0.48, 0.58],
    grassTint: [0.98, 1.06, 1.16],
    dirt: [0.28, 0.34, 0.42],
    dirtTint: [0.86, 0.96, 1.08],
    rock: [0.088, 0.114, 0.155],
    rockTint: [0.78, 0.90, 1.06],
    concrete: [0.185, 0.215, 0.258],
    concTint: [0.94, 1.00, 1.08],
    oreBed: [0.118, 0.074, 0.032],
    snowLine: -0.34,
    defaultTod: 'dawn',
    defaultWeather: 'snow',
    waterShallow: [0.052, 0.255, 0.345],
    waterDeep: [0.008, 0.044, 0.104],
    mini: { [T.GRASS]: '#9ab3c7', [T.TREE]: '#3c6166', [T.ROCK]: '#4f6278', [T.WATER]: '#1c5c82', [T.ORE]: '#d0a84c', [T.HIGH]: '#cee0ee' },
  },
};

export function getBiome(mapType) {
  return BIOMES[mapType] || BIOMES.standard;
}

// 确定性哈希与平滑噪声
export function hash2(x, y, k = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(k | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function vnoise(x, y, k = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, k), b = hash2(x0 + 1, y0, k);
  const c = hash2(x0, y0 + 1, k), d = hash2(x0 + 1, y0 + 1, k);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function fbm(x, y, k = 0) {
  return vnoise(x, y, k) * 0.55 + vnoise(x * 2.03, y * 2.03, k + 17) * 0.30 + vnoise(x * 4.1, y * 4.1, k + 37) * 0.15;
}

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
