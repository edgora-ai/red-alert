// M1/M2 商业级 3D 立体地形、真实扫描 CC0 PBR 多层混合地表、岸线泡沫水面与世界坐标战争迷雾
// 地表优先加载离线 Poly Haven CC0 512px 扫描 Diffuse/Normal PBR 贴图，同时保留零依赖程序化瞬时回退。

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { computeSideVisionGrid } from '../sim/visibility.js';

// ---------- 真实扫描 CC0 PBR 地表贴图异步加载（本地离线，加载完成后热切换，零首帧阻塞） ----------
let _scannedCache = null;
const _scannedListeners = new Set();
const _progressListeners = new Set();

function loadScannedTerrainTextures() {
  if (_scannedCache) return _scannedCache;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  const loader = new THREE.TextureLoader();
  const keys = ['grass', 'dirt', 'rock', 'concrete'];
  const total = keys.length * 2;
  const state = { ready: false, loaded: 0, total, promise: null, diff: {}, nor: {} };
  const bump = () => {
    state.loaded++;
    for (const fn of _progressListeners) fn(state.loaded, state.total);
  };
  const jobs = [];
  for (const k of keys) {
    const load = (url, srgb) => new Promise((resolve) => {
      loader.load(url, (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 8;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        bump();
        resolve(tex);
      }, undefined, () => { bump(); resolve(null); });
    });
    jobs.push(load(`assets/textures/terrain/${k}_diff.jpg`, true).then(t => { state.diff[k] = t; }));
    jobs.push(load(`assets/textures/terrain/${k}_nor.jpg`, false).then(t => { state.nor[k] = t; }));
  }
  state.promise = Promise.all(jobs).then(() => {
    state.ready = keys.every(k => state.diff[k] && state.nor[k]);
    if (state.ready) {
      for (const fn of _scannedListeners) fn(state);
      _scannedListeners.clear();
    }
    _progressListeners.clear();
    return state.ready;
  });
  _scannedCache = state;
  return state;
}

export function waitTerrainAssets(onProgress = null) {
  const s = loadScannedTerrainTextures();
  if (!s) {
    onProgress?.(1, 1);
    return Promise.resolve(false);
  }
  if (onProgress) {
    onProgress(s.loaded, s.total);
    if (s.loaded < s.total) _progressListeners.add(onProgress);
  }
  return s.promise;
}

// 四张地图独立美术生态主题（地表/水体色板均使用物理线性空间 RGB，避免 ACES/sRGB 编码后发白发灰）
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

function fbm(x, y, k = 0) {
  return vnoise(x, y, k) * 0.55 + vnoise(x * 2.03, y * 2.03, k + 17) * 0.30 + vnoise(x * 4.1, y * 4.1, k + 37) * 0.15;
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// ---------- 3D 高度场（只影响视觉高度，保持可通行格 y≈0，零寻路/碰撞回归） ----------
export function createTerrainField(world) {
  const w = world.w, h = world.h;
  const step = 0.5; // 每瓦片 2×2 采样（192×192）
  const gw = w * 2 + 1, gh = h * 2 + 1;

  // 先对瓦片做 3×3 距离与类型平滑场：水深场、岩山场、林地场、矿区场
  const waterF = new Float32Array(w * h);
  const rockF = new Float32Array(w * h);
  const treeF = new Float32Array(w * h);
  const oreF = new Float32Array(w * h);
  const highF = new Float32Array(w * h);
  const flatMask = new Uint8Array(w * h);

  // 桥梁路面、星核平台陆地区强制平地（y = 0），水格保持下凹、岩格保持隆起
  if (world.bridges) {
    for (const br of world.bridges) {
      const half = br.width / 2;
      for (let ty = 41; ty <= 55; ty++) {
        for (let tx = Math.floor(br.x - half); tx <= Math.ceil(br.x + half); tx++) {
          if (!world.inBounds(tx, ty)) continue;
          const t = world.tiles[world.idx(tx, ty)];
          if ((t === T.GRASS || t === T.ORE) && Math.abs(tx + 0.5 - br.x) <= half + 0.01) {
            flatMask[world.idx(tx, ty)] = 1;
          }
        }
      }
    }
  }
  if (world.rift) {
    for (const p of world.rift.sites) {
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const tx = Math.floor(p.x + dx), ty = Math.floor(p.y + dy);
          if (!world.inBounds(tx, ty) || dx * dx + dy * dy > 36) continue;
          const t = world.tiles[world.idx(tx, ty)];
          if (t === T.GRASS || t === T.ORE) flatMask[world.idx(tx, ty)] = 1;
        }
      }
    }
  }

  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const i = ty * w + tx;
      const t = world.tiles[i];
      if (t === T.WATER) waterF[i] = 1;
      else if (t === T.ROCK) rockF[i] = 1;
      else if (t === T.TREE) treeF[i] = 1;
      else if (t === T.ORE) oreF[i] = 1;
      else if (t === T.HIGH) highF[i] = 1;
    }
  }

  // 可分离高斯模糊平滑场（消除方块阶梯感，形成圆润自然河岸与山麓）
  const blur = (src, passes = 2) => {
    let a = src.slice(), b = new Float32Array(w * h);
    for (let pass = 0; pass < passes; pass++) {
      for (let ty = 0; ty < h; ty++) {
        const row = ty * w;
        for (let tx = 0; tx < w; tx++) {
          const l = Math.max(0, tx - 1), r = Math.min(w - 1, tx + 1);
          b[row + tx] = a[row + l] * 0.25 + a[row + tx] * 0.5 + a[row + r] * 0.25;
        }
      }
      for (let ty = 0; ty < h; ty++) {
        const u = Math.max(0, ty - 1) * w, m = ty * w, d = Math.min(h - 1, ty + 1) * w;
        for (let tx = 0; tx < w; tx++) {
          a[m + tx] = b[u + tx] * 0.25 + b[m + tx] * 0.5 + b[d + tx] * 0.25;
        }
      }
    }
    return a;
  };

  const sWater = blur(waterF, 1);
  const sRock = blur(rockF, 1);
  const sTree = blur(treeF, 1);
  const sOre = blur(oreF, 1);
  const sHigh = blur(highF, 1);

  const sampleField = (arr, x, y) => {
    const cx = Math.max(0, Math.min(w - 1.001, x - 0.5));
    const cy = Math.max(0, Math.min(h - 1.001, y - 0.5));
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = cx - x0, fy = cy - y0;
    const i00 = arr[y0 * w + x0], i10 = arr[y0 * w + x1];
    const i01 = arr[y1 * w + x0], i11 = arr[y1 * w + x1];
    return i00 + (i10 - i00) * fx + (i01 - i00) * fy + (i00 - i10 - i01 + i11) * fx * fy;
  };

  // 计算半格顶点的可通行权重：确保所有可通行/可建造格中心严格 y=0，不穿模不悬空；
  // 而在山体/水域边缘产生自然有机过渡（消除方块锯齿）。
  const isWalkableTile = (tx, ty) => {
    const cx = Math.max(0, Math.min(w - 1, tx));
    const cy = Math.max(0, Math.min(h - 1, ty));
    const i = cy * w + cx;
    if (flatMask[i]) return true;
    const t = world.tiles[i];
    return t === T.GRASS || t === T.ORE;
  };

  const heights = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    const y = gy * step;
    const isEdgeY = (gy & 1) === 0;
    const tyA = Math.max(0, Math.min(h - 1, Math.floor(y - 0.25)));
    const tyB = Math.max(0, Math.min(h - 1, Math.floor(y + 0.25)));
    for (let gx = 0; gx < gw; gx++) {
      const x = gx * step;
      const isEdgeX = (gx & 1) === 0;
      const txA = Math.max(0, Math.min(w - 1, Math.floor(x - 0.25)));
      const txB = Math.max(0, Math.min(w - 1, Math.floor(x + 0.25)));

      // 格中心只查本格，边界顶点取相邻 2/4 格均值
      let walkSum = 0, waterSum = 0, rockSum = 0, treeSum = 0, highSum = 0, flatAny = 0, cnt = 0;
      const xs = isEdgeX ? [txA, txB] : [Math.min(w - 1, Math.floor(x))];
      const ys = isEdgeY ? [tyA, tyB] : [Math.min(h - 1, Math.floor(y))];
      for (const ty of ys) {
        for (const tx of xs) {
          const i = ty * w + tx;
          const t = world.tiles[i];
          if (flatMask[i]) flatAny = 1;
          if (isWalkableTile(tx, ty)) walkSum++;
          if (t === T.WATER) waterSum++;
          if (t === T.ROCK) rockSum++;
          if (t === T.TREE) treeSum++;
          if (t === T.HIGH) highSum++;
          cnt++;
        }
      }
      const walkW = walkSum / cnt;
      const waterRaw = waterSum / cnt;
      const rockRaw = rockSum / cnt;
      const treeRaw = treeSum / cnt;
      const highRaw = highSum / cnt;
      const sw = sampleField(sWater, x, y);
      const sr = sampleField(sRock, x, y);
      const st = sampleField(sTree, x, y);

      let elev = 0;
      // 0) PR #23 战略高地台地（可通行与筑防，台顶平齐 +0.88m，边缘自动形成光滑坡道）
      if (highRaw > 0 && waterRaw === 0 && !flatAny) {
        elev = highRaw * 0.88;
      } else {
        // 1) 河床/湖泊自然下凹（中心 -0.74 ~ -0.94，岸线带大幅自然曲折沙湾过渡，彻底破除尺规直线！）
        const waterMix = Math.max(waterRaw, sw * (1 - walkW));
        if (waterMix > 0.04 && (!flatAny || waterRaw > 0.5)) {
          const wobble = (fbm(x * 0.14, y * 0.14, 11) - 0.5) * 0.34 + (fbm(x * 0.36, y * 0.36, 37) - 0.5) * 0.14;
          const basin = smoothstep(0.06, 0.86, waterMix + wobble * (1 - waterRaw * 0.85));
          elev -= basin * (0.76 + fbm(x * 0.15, y * 0.15, 19) * 0.20);
        }
        // 2) 岩石山体/玄武岩台地真实隆起（中心 +0.90 ~ +2.45，带阶梯层理与脊线）
        const rockMix = Math.max(rockRaw, sr * (1 - walkW));
        if (rockMix > 0.05 && !flatAny) {
          const ridge = 1 - Math.abs(fbm(x * 0.18, y * 0.18, 29) * 2 - 1);
          const coreBoost = smoothstep(0.45, 0.95, sr) * 0.72; // 多格岩群中央更高更巍峨
          const mesa = smoothstep(0.12, 0.92, rockMix);
          const rawH = mesa * (0.98 + ridge * 0.85 + coreBoost);
          const terraced = rawH * 0.74 + Math.floor(rawH * 2.2 + 0.35) / 2.2 * 0.26;
          elev += terraced;
        }
        // 3) 树林林下缓丘（纯不可通行格轻微隆起，增强森林立体感）
        if (treeRaw > 0.2 && walkW < 0.5 && !flatAny && waterRaw === 0) {
          elev += smoothstep(0.2, 0.95, treeRaw * 0.7 + st * 0.3) * (0.11 + fbm(x * 0.2, y * 0.2, 43) * 0.12);
        }
        // 严格守护可通行平地格中心与平坦掩码区域 y=0
        if (walkW >= 0.99 || (flatAny && waterRaw === 0)) elev = 0;
      }
      heights[gy * gw + gx] = elev;
    }
  }

  function heightAt(x, y) {
    // 地图外裙边：自然延续并向远处缓慢隆起山脉围边，彻底消除黑边虚空
    const outX = x < 0 ? -x : x > w ? x - w : 0;
    const outY = y < 0 ? -y : y > h ? y - h : 0;
    const outD = Math.hypot(outX, outY);
    const cx = Math.max(0, Math.min(w, x));
    const cy = Math.max(0, Math.min(h, y));
    const fx = cx / step, fy = cy / step;
    const x0 = Math.min(gw - 2, Math.floor(fx)), y0 = Math.min(gh - 2, Math.floor(fy));
    const tx = fx - x0, ty = fy - y0;
    const h00 = heights[y0 * gw + x0], h10 = heights[y0 * gw + x0 + 1];
    const h01 = heights[(y0 + 1) * gw + x0], h11 = heights[(y0 + 1) * gw + x0 + 1];
    let base = h00 + (h10 - h00) * tx + (h01 - h00) * ty + (h00 - h10 - h01 + h11) * tx * ty;
    if (outD > 0) {
      // 河谷左右边界保留水路延伸；其余边界外围自然过渡为起伏山地丘陵
      const isRiverEdge = world.mapType === 'river' && y >= 43 && y <= 53 && outX > 0;
      if (isRiverEdge) {
        base = Math.min(base, -0.78);
      } else {
        const rim = smoothstep(2.5, 24, outD);
        const ridge = 1 - Math.abs(fbm(x * 0.065, y * 0.065, 91) * 2 - 1);
        const hills = (0.55 + ridge * 2.45 + fbm(x * 0.14, y * 0.14, 107) * 0.9) * rim;
        base = base * (1 - rim * 0.85) + hills;
      }
    }
    return base;
  }

  return { w, h, step, gw, gh, heights, sWater, sRock, sTree, sOre, sHigh, sampleField, heightAt };
}

// ---------- 程序化 512px 无缝 PBR 贴图库（单次生成全局缓存） ----------
let _pbrCache = null;

function makeSeamlessNoiseTex(size, drawFn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  drawFn(ctx, size);
  return cv;
}

// 从高度图生成切线空间法线贴图（RGB）与粗糙度通道，赋予地表真实光照微凹凸
function buildNormalFromHeight(heightBuf, size, strength = 2.6) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x, y) => heightBuf[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      d[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// 周期性 value noise（保证 512×512 四方连续无缝平铺）
function tileNoise(u, v, period, seed) {
  const x = u * period, y = v * period;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const wx0 = ((x0 % period) + period) % period, wx1 = (wx0 + 1) % period;
  const wy0 = ((y0 % period) + period) % period, wy1 = (wy0 + 1) % period;
  const a = hash2(wx0, wy0, seed), b = hash2(wx1, wy0, seed);
  const c = hash2(wx0, wy1, seed), d = hash2(wx1, wy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function getTerrainPbrTextures() {
  if (_pbrCache) return _pbrCache;
  const S = 256; // 256px 四方连续，生成极快（<15ms）且平铺密度达 ~64px/瓦片
  const detailH = new Float32Array(S * S);
  const rockH = new Float32Array(S * S);

  // 1) 综合微细节贴图：R=草地/泥土明暗细节，G=岩石层理细节，B=工业混凝土板缝细节，A=微颗粒粗糙度
  const detailCv = makeSeamlessNoiseTex(S, (ctx) => {
    const img = ctx.createImageData(S, S);
    const d = img.data;
    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const g1 = tileNoise(u, v, 8, 3) * 0.45 + tileNoise(u, v, 24, 11) * 0.35 + tileNoise(u, v, 64, 23) * 0.20;
        const micro = (hash2(x, y, 71) - 0.5) * 0.14;
        const grassVal = clamp01(0.45 + (g1 - 0.5) * 0.65 + micro);

        // 岩石水平层理 + 碎裂纹
        const strata = Math.sin((v * 10 + tileNoise(u, v, 6, 31) * 1.8) * Math.PI * 2) * 0.5 + 0.5;
        const crag = tileNoise(u, v, 16, 41) * 0.55 + tileNoise(u, v, 48, 53) * 0.45;
        const rockVal = clamp01(0.28 + strata * 0.36 + crag * 0.42);

        // 工业混凝土预制板（4×4 分缝 + 污渍磨损）
        const cellX = (x % 64), cellY = (y % 64);
        const seam = (cellX < 2 || cellY < 2) ? -0.24 : (cellX === 2 || cellY === 2) ? 0.08 : 0;
        const stain = (tileNoise(u, v, 8, 67) - 0.5) * 0.22 + micro * 0.7;
        const concVal = clamp01(0.56 + seam + stain);

        detailH[y * S + x] = grassVal * 0.6 + concVal * 0.4;
        rockH[y * S + x] = rockVal;

        const i = (y * S + x) * 4;
        d[i] = Math.round(grassVal * 255);
        d[i + 1] = Math.round(rockVal * 255);
        d[i + 2] = Math.round(concVal * 255);
        d[i + 3] = Math.round(clamp01(0.75 + (g1 - 0.5) * 0.3) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  const detailTex = new THREE.CanvasTexture(detailCv);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.anisotropy = 4;

  const groundNormal = buildNormalFromHeight(detailH, S, 2.2);
  const rockNormal = buildNormalFromHeight(rockH, S, 3.6);

  _pbrCache = { detailTex, groundNormal, rockNormal };
  return _pbrCache;
}

// ---------- 世界坐标战争迷雾系统（384×384 柔边纹理 + 全着色器统一采样，根治 3D 装饰穿迷雾） ----------
export function createWorldFog(world) {
  const scale = 2; // 192×192 配合双线性滤波 + 3×3 柔和核，边缘平滑无锯齿且更新 <1ms
  const fw = world.w * scale, fh = world.h * scale;
  const cv = document.createElement('canvas');
  cv.width = fw; cv.height = fh;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(fw, fh);
  // 预分配平滑缓冲
  const tmpA = new Float32Array(world.w * world.h);
  const tmpB = new Float32Array(world.w * world.h);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false; // Canvas y=0 对应世界 z=0，必须关闭默认垂直翻转
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;

  const uniforms = {
    uFogMap: { value: tex },
    uFogWorldSize: { value: new THREE.Vector2(world.w, world.h) },
    uFogTime: { value: 0 },
  };
  const state = { cv, ctx, img, tmpA, tmpB, scale, fw, fh, tex, uniforms, lastVersion: -1 };
  updateWorldFog(state, world);
  return state;
}

export function updateWorldFog(fog, world) {
  const w = world.w, h = world.h;
  const { tmpA, tmpB, img, ctx, fw, fh, scale } = fog;
  // 把离散 0 / 1 / 2 转为连续可见度：0 -> 0.0（未探索）, 1 -> 0.5（已探索）, 2 -> 1.0（实时可见）
  // V80：观战/回放支持按 observerVision 实时切换指定阵营真实视野（零改写仿真 fog）
  const obsSide = (world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]
    ? world.observerVision
    : null;
  const srcFog = obsSide
    ? (world._obsGridTick === world.tickCount && world._obsGridSide === obsSide && world._obsGrid
      ? world._obsGrid
      : (world._obsGrid = computeSideVisionGrid(world, obsSide, world._obsGrid), world._obsGridTick = world.tickCount, world._obsGridSide = obsSide, world._obsGrid))
    : world.fog;
  for (let i = 0; i < w * h; i++) tmpA[i] = (world.replaying && !obsSide) ? 1.0 : srcFog[i] * 0.5;

  // 1 遍 3×3 高斯柔化，消除硬方块锯齿同时保留准确视野边界
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : 0, r = x + 1 < w ? x + 1 : w - 1;
      tmpB[row + x] = tmpA[row + l] * 0.22 + tmpA[row + x] * 0.56 + tmpA[row + r] * 0.22;
    }
  }
  for (let y = 0; y < h; y++) {
    const u = (y > 0 ? y - 1 : 0) * w, m = y * w, d = (y + 1 < h ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      tmpA[m + x] = tmpB[u + x] * 0.22 + tmpB[m + x] * 0.56 + tmpB[d + x] * 0.22;
    }
  }

  // 双线性升采样写入 192×192 纹理（R=柔化可见度 0..1，G=原始已探索标记，B=原始实时可见标记）
  const data = img.data;
  for (let py = 0; py < fh; py++) {
    const fy = (py + 0.5) / scale - 0.5;
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));
    const ty0 = Math.max(0, Math.min(h - 1, Math.floor((py + 0.5) / scale)));
    for (let px = 0; px < fw; px++) {
      const fx = (px + 0.5) / scale - 0.5;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx)));
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const v00 = tmpA[y0 * w + x0], v10 = tmpA[y0 * w + x1];
      const v01 = tmpA[y1 * w + x0], v11 = tmpA[y1 * w + x1];
      const smoothVis = v00 + (v10 - v00) * tx + (v01 - v00) * ty + (v00 - v10 - v01 + v11) * tx * ty;
      const raw = srcFog[ty0 * w + Math.max(0, Math.min(w - 1, Math.floor((px + 0.5) / scale)))];
      const idx = (py * fw + px) * 4;
      data[idx] = Math.round(clamp01(smoothVis) * 255);
      data[idx + 1] = raw >= 1 ? 255 : 0;
      data[idx + 2] = raw >= 2 ? 255 : 0;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  fog.tex.needsUpdate = true;
  fog.lastVersion = world.fogVersion;
}

// 给任意 MeshStandardMaterial / MeshBasicMaterial 注入世界坐标迷雾遮蔽（彻底杜绝 3D 岩石/矿石/树木穿迷雾发光）
// 可选 wind > 0 开启 GPU 微风摇曳动画（仅植被冠层/草簇使用，与 animTime 同步且暂停即冻结）
export function applyWorldFog(material, fogUniforms, options = {}) {
  const { terrain = false, hideUnexplored = true, wind = 0, windBase = -0.10, instanceAlpha = false } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFogMap = fogUniforms.uFogMap;
    shader.uniforms.uFogWorldSize = fogUniforms.uFogWorldSize;
    shader.uniforms.uFogTime = fogUniforms.uFogTime;

    let vShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${wind > 0 ? 'uniform float uFogTime;' : ''}
        ${instanceAlpha ? 'attribute float aAlpha;\nvarying float vInstanceAlpha;' : ''}
        varying vec3 vFowWorldPos;`);
    if (wind > 0) {
      vShader = vShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 windPhase = instanceMatrix[3].xz;
        #else
          vec2 windPhase = modelMatrix[3].xz;
        #endif
        float swayMask = smoothstep(${windBase.toFixed(3)}, ${(windBase + 0.24).toFixed(3)}, position.y);
        float gust = sin(uFogTime * 1.9 + windPhase.x * 0.43 + windPhase.y * 0.37)
          + 0.42 * sin(uFogTime * 3.4 + windPhase.x * 0.89 - windPhase.y * 0.57);
        transformed.x += gust * ${wind.toFixed(4)} * swayMask;
        transformed.z += cos(uFogTime * 1.55 + windPhase.x * 0.31 + windPhase.y * 0.51) * ${(wind * 0.65).toFixed(4)} * swayMask;`);
    }
    shader.vertexShader = vShader
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        ${instanceAlpha ? 'vInstanceAlpha = aAlpha;' : ''}
        vec4 fowWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fowWp = instanceMatrix * fowWp;
        #endif
        fowWp = modelMatrix * fowWp;
        vFowWorldPos = fowWp.xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFogMap;
        uniform vec2 uFogWorldSize;
        uniform float uFogTime;
        ${instanceAlpha ? 'varying float vInstanceAlpha;' : ''}
        varying vec3 vFowWorldPos;`)
      .replace('#include <tonemapping_fragment>', `
        ${instanceAlpha ? 'if (vInstanceAlpha <= 0.004) discard;\ngl_FragColor.a *= vInstanceAlpha;' : ''}
        vec2 fowUv = clamp(vFowWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        float fowVis = texture2D(uFogMap, fowUv).r;
        // 地图外裙边强制按远处暗区处理，融合天际雾
        float outDist = max(
          max(-vFowWorldPos.x, vFowWorldPos.x - uFogWorldSize.x),
          max(-vFowWorldPos.z, vFowWorldPos.z - uFogWorldSize.y)
        );
        float outFade = smoothstep(0.0, 10.0, outDist);
        float effVis = mix(fowVis, 0.22, outFade);
        // 0.0 未探索 -> 深邃战术暗蓝（物理线性值，避免经伽马提亮后发灰）；0.5 已探索 -> 冷灰可读；1.0 可见 -> 完整光照
        float explored = smoothstep(0.06, 0.44, effVis);
        float live = smoothstep(0.56, 0.90, effVis);
        vec3 darkShade = vec3(0.009, 0.017, 0.030);
        float shadeMul = mix(${hideUnexplored ? '0.06' : '0.13'}, mix(0.46, 1.0, live), explored);
        vec3 coolTint = mix(vec3(0.72, 0.84, 1.02), vec3(1.0), live);
        gl_FragColor.rgb = mix(darkShade, gl_FragColor.rgb * coolTint, shadeMul);
        ${terrain ? `
        // 实时视野前沿极淡战术微光 + 地图战术边界细线
        float frontier = smoothstep(0.54, 0.72, fowVis) * (1.0 - smoothstep(0.72, 0.90, fowVis)) * (1.0 - outFade);
        gl_FragColor.rgb += vec3(0.025, 0.095, 0.14) * frontier * 0.32;
        // 未探索区极淡地形战术等高格，避免死黑一片同时不泄露矿点/建筑
        float gridLine = max(
          1.0 - smoothstep(0.0, 0.024, abs(fract(vFowWorldPos.x * 0.125) - 0.5) * 2.0),
          1.0 - smoothstep(0.0, 0.024, abs(fract(vFowWorldPos.z * 0.125) - 0.5) * 2.0)
        );
        gl_FragColor.rgb += vec3(0.008, 0.020, 0.034) * gridLine * (1.0 - explored) * (1.0 - outFade) * 0.55;
        float borderBand = (1.0 - smoothstep(0.0, 0.22, abs(outDist - 0.08))) * step(-0.25, outDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.06, 0.14, 0.21), borderBand * 0.38);
        ` : ''}
        #include <tonemapping_fragment>`);
  };
  material.customProgramCacheKey = () => `world-fog-${terrain ? 't' : 'o'}-${hideUnexplored ? 'h' : 's'}-w${wind}-${windBase}-ia${instanceAlpha ? 1 : 0}`;
  return material;
}

// ---------- 256×256 地表 Splat 权重图（R=土路/岸沙, G=岩石/林下, B=工业混凝土地基, A=矿区焦土） ----------
function createSplatCanvas(world, field) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const w = world.w, h = world.h;

  for (let py = 0; py < S; py++) {
    const wy = (py + 0.5) / S * h;
    for (let px = 0; px < S; px++) {
      const wx = (px + 0.5) / S * w;
      const sw = field.sampleField(field.sWater, wx, wy);
      const sr = field.sampleField(field.sRock, wx, wy);
      const st = field.sampleField(field.sTree, wx, wy);
      const so = field.sampleField(field.sOre, wx, wy);
      const sh = field.sHigh ? field.sampleField(field.sHigh, wx, wy) : 0;

      // 岸线沙砾带（水陆交界） + 宏观干土纹理变化 + 战略高地斜坡石檐与战术平台混凝土
      const shore = smoothstep(0.04, 0.30, sw) * (1 - smoothstep(0.45, 0.85, sw));
      const dryPatch = smoothstep(0.56, 0.82, fbm(wx * 0.07, wy * 0.07, 5));
      const highRim = smoothstep(0.08, 0.48, sh) * (1 - smoothstep(0.62, 0.92, sh));
      const highPad = smoothstep(0.52, 0.86, sh);
      const dirt = clamp01(shore * 0.95 + dryPatch * 0.42 + st * 0.35 + highRim * 0.48);
      const rock = clamp01(smoothstep(0.08, 0.65, sr) + highRim * 0.72);
      const ore = clamp01(smoothstep(0.06, 0.62, so));

      const i = (py * S + px) * 4;
      d[i] = Math.round(dirt * 255);
      d[i + 1] = Math.round(rock * 255);
      d[i + 2] = Math.round(highPad * 205); // B 通道：高地战术台地 + 工业地基与道路
      d[i + 3] = Math.round(ore * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const scaleX = S / w, scaleY = S / h;
  // 星核争夺：绘制连接三座平台的工业公路与能量导轨路基
  if (world.rift) {
    const [s0, s1, s2] = world.rift.sites;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(0, 0, 210, 0.85)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6 * scaleX;
    for (const [a, b] of [[s0, s1], [s0, s2]]) {
      ctx.beginPath(); ctx.moveTo(a.x * scaleX, a.y * scaleY); ctx.lineTo(b.x * scaleX, b.y * scaleY); ctx.stroke();
    }
    for (const p of world.rift.sites) {
      const gr = ctx.createRadialGradient(p.x * scaleX, p.y * scaleY, 3.2 * scaleX, p.x * scaleX, p.y * scaleY, 6.4 * scaleX);
      gr.addColorStop(0, 'rgba(0, 0, 235, 0.92)');
      gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gr;
      ctx.fillRect((p.x - 6.6) * scaleX, (p.y - 6.6) * scaleY, 13.2 * scaleX, 13.2 * scaleY);
      // 十字四向装甲引道，强化星核竞技场轴线秩序感
      ctx.save();
      ctx.translate(p.x * scaleX, p.y * scaleY);
      ctx.rotate(Math.PI / 4);
      for (let k = 0; k < 4; k++) {
        const ramp = ctx.createLinearGradient(0, 4.2 * scaleX, 0, 12.5 * scaleX);
        ramp.addColorStop(0, 'rgba(0, 0, 220, 0.85)');
        ramp.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = ramp;
        ctx.fillRect(-1.55 * scaleX, 4.2 * scaleX, 3.1 * scaleX, 8.3 * scaleX);
        ctx.rotate(Math.PI / 2);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // 河谷桥梁引道 + 桥头战术检查站碎石广场
  if (world.bridges) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const br of world.bridges) {
      ctx.fillStyle = 'rgba(115, 0, 175, 0.78)';
      ctx.fillRect((br.x - br.width * 0.58) * scaleX, 38.5 * scaleY, br.width * 1.16 * scaleX, 19 * scaleY);
      // 桥头南北两端碾压集结坪
      for (const bz of [39.5, 56.5]) {
        const gr = ctx.createRadialGradient(br.x * scaleX, bz * scaleY, 0.8 * scaleX, br.x * scaleX, bz * scaleY, (br.width * 0.82) * scaleX);
        gr.addColorStop(0, 'rgba(165, 0, 95, 0.68)');
        gr.addColorStop(0.6, 'rgba(135, 0, 28, 0.42)');
        gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = gr;
        ctx.fillRect((br.x - br.width) * scaleX, (bz - br.width) * scaleY, br.width * 2 * scaleX, br.width * 2 * scaleY);
      }
    }
    ctx.restore();
  }

  // 战略补给干道：连接开局建造厂与最近桥头/中立补给站的自然微弯碎石土路（让地图拥有“手工布局感”）
  {
    const yards = [...world.entities.values()].filter(b => b.kind === 'building' && b.type === 'yard');
    const hubs = [
      ...(world.bridges ? world.bridges.flatMap(br => [{ x: br.x, y: 39.5 }, { x: br.x, y: 56.5 }]) : []),
      ...[...world.entities.values()].filter(b => b.kind === 'building' && b.type === 'outpost').map(o => ({ x: o.x, y: o.y })),
    ];
    if (yards.length && hubs.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const y of yards) {
        let best = null, bestD = 9999;
        for (const hub of hubs) {
          const d = Math.hypot(hub.x - y.x, hub.y - y.y);
          if (d > 6 && d < bestD && d < 46) { bestD = d; best = hub; }
        }
        if (!best) continue;
        const mx = (y.x + best.x) * 0.5, my = (y.y + best.y) * 0.5;
        const dx = best.x - y.x, dy = best.y - y.y, len = Math.hypot(dx, dy) || 1;
        const bend = ((y.x + y.y) % 2 === 0 ? 1 : -1) * Math.min(3.5, len * 0.12);
        const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
        ctx.strokeStyle = 'rgba(128, 0, 12, 0.36)';
        ctx.lineWidth = 3.6 * scaleX;
        ctx.beginPath(); ctx.moveTo(y.x * scaleX, y.y * scaleY); ctx.quadraticCurveTo(cx * scaleX, cy * scaleY, best.x * scaleX, best.y * scaleY); ctx.stroke();
        ctx.strokeStyle = 'rgba(182, 0, 22, 0.54)';
        ctx.lineWidth = 1.75 * scaleX;
        ctx.beginPath(); ctx.moveTo(y.x * scaleX, y.y * scaleY); ctx.quadraticCurveTo(cx * scaleX, cy * scaleY, best.x * scaleX, best.y * scaleY); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 战火草原专属：纵横贯穿中场 (48,48) 的战略十字碎石公路与中央集结广场
  if (world.mapType === 'plains' && !world.rift) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(135, 0, 18, 0.36)';
    ctx.lineWidth = 4.2 * scaleX;
    for (const [x1, y1, x2, y2] of [[18, 78, 78, 18], [26, 26, 70, 70]]) {
      ctx.beginPath(); ctx.moveTo(x1 * scaleX, y1 * scaleY); ctx.lineTo(x2 * scaleX, y2 * scaleY); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(190, 0, 32, 0.52)';
    ctx.lineWidth = 2.0 * scaleX;
    for (const [x1, y1, x2, y2] of [[18, 78, 78, 18], [26, 26, 70, 70]]) {
      ctx.beginPath(); ctx.moveTo(x1 * scaleX, y1 * scaleY); ctx.lineTo(x2 * scaleX, y2 * scaleY); ctx.stroke();
    }
    const gr = ctx.createRadialGradient(48 * scaleX, 48 * scaleY, 1.5 * scaleX, 48 * scaleX, 48 * scaleY, 6.2 * scaleX);
    gr.addColorStop(0, 'rgba(175, 0, 120, 0.72)');
    gr.addColorStop(0.6, 'rgba(145, 0, 38, 0.42)');
    gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gr;
    ctx.fillRect(41 * scaleX, 41 * scaleY, 14 * scaleX, 14 * scaleY);
    ctx.restore();
  }

  // 废墟都市专属：纵横柏油混凝土大道网格 + 中心市政广场（高辨识度城市街区地表）
  if (world.mapType === 'urban') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'butt';
    // 主干十字大道 + 外环街区路网（写入 B 通道 concrete）
    ctx.strokeStyle = 'rgba(72, 0, 220, 0.86)';
    ctx.lineWidth = 5.4 * scaleX;
    for (const [x1, y1, x2, y2] of [[48, 14, 48, 82], [14, 48, 82, 48]]) {
      ctx.beginPath(); ctx.moveTo(x1 * scaleX, y1 * scaleY); ctx.lineTo(x2 * scaleX, y2 * scaleY); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(92, 0, 185, 0.72)';
    ctx.lineWidth = 3.2 * scaleX;
    for (const [x1, y1, x2, y2] of [[31, 24, 31, 72], [65, 24, 65, 72], [24, 31, 72, 31], [24, 65, 72, 65]]) {
      ctx.beginPath(); ctx.moveTo(x1 * scaleX, y1 * scaleY); ctx.lineTo(x2 * scaleX, y2 * scaleY); ctx.stroke();
    }
    // 中心市政广场混凝土铺装
    ctx.fillStyle = 'rgba(65, 0, 215, 0.78)';
    ctx.fillRect(42 * scaleX, 42 * scaleY, 12 * scaleX, 12 * scaleY);
    ctx.restore();
  }

  // 开局为每座初始精炼厂与邻近矿区之间压出自然微弯碎石矿道 + 调头压实坪
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const b of world.entities.values()) {
    if (b.kind !== 'building' || b.type !== 'refinery') continue;
    let best = null, bestD = 9999;
    for (let ty = Math.max(0, Math.floor(b.y - 18)); ty < Math.min(h, Math.ceil(b.y + 18)); ty++) {
      for (let tx = Math.max(0, Math.floor(b.x - 18)); tx < Math.min(w, Math.ceil(b.x + 18)); tx++) {
        if (world.tiles[ty * w + tx] !== T.ORE) continue;
        const dd = (tx + 0.5 - b.x) ** 2 + (ty + 0.5 - b.y) ** 2;
        if (dd < bestD) { bestD = dd; best = { x: tx + 0.5, y: ty + 0.5 }; }
      }
    }
    if (best) {
      const mx = (b.x + best.x) * 0.5, my = (b.y + best.y) * 0.5;
      const dx = best.x - b.x, dy = best.y - b.y, len = Math.hypot(dx, dy) || 1;
      // 垂直方向轻微弯弧，打破僵硬直线感
      const cx = mx - (dy / len) * 1.4, cy = my + (dx / len) * 1.4;
      // 外圈柔和碎石路肩
      ctx.strokeStyle = 'rgba(135, 0, 18, 0.42)';
      ctx.lineWidth = 3.2 * scaleX;
      ctx.beginPath(); ctx.moveTo(b.x * scaleX, b.y * scaleY); ctx.quadraticCurveTo(cx * scaleX, cy * scaleY, best.x * scaleX, best.y * scaleY); ctx.stroke();
      // 内核高频碾压矿道
      ctx.strokeStyle = 'rgba(195, 0, 35, 0.65)';
      ctx.lineWidth = 1.65 * scaleX;
      ctx.beginPath(); ctx.moveTo(b.x * scaleX, b.y * scaleY); ctx.quadraticCurveTo(cx * scaleX, cy * scaleY, best.x * scaleX, best.y * scaleY); ctx.stroke();
      // 矿区前沿压实装载坪
      const gr = ctx.createRadialGradient(best.x * scaleX, best.y * scaleY, 0.5 * scaleX, best.x * scaleX, best.y * scaleY, 2.8 * scaleX);
      gr.addColorStop(0, 'rgba(165, 0, 16, 0.58)');
      gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gr;
      ctx.fillRect((best.x - 3) * scaleX, (best.y - 3) * scaleY, 6 * scaleX, 6 * scaleY);
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false; // Canvas y=0 对应世界 z=0，确保建筑混凝土地基/道路/矿床坐标精确对齐
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;

  const stamped = new Set();
  function stampBuildingPad(b) {
    if (!b || stamped.has(b.id)) return;
    stamped.add(b.id);
    const pad = b.w >= 3 ? 0.52 : 0.38;
    const x0 = (b.tx - pad) * scaleX, y0 = (b.ty - pad) * scaleY;
    const bw = (b.w + pad * 2) * scaleX, bh = (b.h + pad * 2) * scaleY;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 外圈宽碎石过渡带（让混凝土基座自然融入周边草地与土路，不再像贴在草地上的硬矩形地毯）
    const cx = b.x * scaleX, cy = b.y * scaleY, r = Math.max(bw, bh) * 0.78;
    const rim = ctx.createRadialGradient(cx, cy, r * 0.42, cx, cy, r * 1.28);
    rim.addColorStop(0, 'rgba(155, 0, 38, 0.72)');
    rim.addColorStop(0.55, 'rgba(115, 0, 14, 0.44)');
    rim.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rim;
    ctx.fillRect(cx - r * 1.35, cy - r * 1.35, r * 2.7, r * 2.7);
    // 圆角工业浇筑混凝土地基
    const cr = 0.35 * scaleX;
    ctx.fillStyle = 'rgba(0, 0, 218, 0.88)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x0, y0, bw, bh, cr) : ctx.rect(x0, y0, bw, bh);
    ctx.fill();
    ctx.restore();
    tex.needsUpdate = true;
  }

  for (const e of world.entities.values()) {
    if (e.kind === 'building') stampBuildingPad(e);
  }

  return { cv, ctx, tex, stampBuildingPad };
}

// ---------- 构建 3D 立体地形网格（含 [-38, w+38] 无缝延展外圈，零黑边） ----------
export function buildTerrainSystem(world, fogUniforms, lowfx = false) {
  const biome = getBiome(world.mapType);
  const field = createTerrainField(world);
  const splat = createSplatCanvas(world, field);
  const pbr = getTerrainPbrTextures();

  const pad = 38; // 外圈延伸 38 瓦片，覆盖最远斜视角边界
  // 非均匀网格分布：战区内（0..w）高密采样（~0.75 格），外裙用更宽步距延展 38 格，兼顾地形精度与 GPU/软渲帧率
  const innerSeg = lowfx ? 96 : 128;
  const skirtSeg = lowfx ? 8 : 12;
  const axisCoords = (span) => {
    const out = [];
    for (let i = 0; i < skirtSeg; i++) {
      const t = i / skirtSeg; // 0 .. <1，越远越疏
      out.push(-pad * Math.pow(1 - t, 1.45));
    }
    for (let i = 0; i <= innerSeg; i++) out.push((i / innerSeg) * span);
    for (let i = 1; i <= skirtSeg; i++) {
      const t = i / skirtSeg;
      out.push(span + pad * Math.pow(t, 1.45));
    }
    return out;
  };
  const xs = axisCoords(world.w);
  const zs = axisCoords(world.h);
  const cols = xs.length, rows = zs.length;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  let pOff = 0, uOff = 0;
  for (let iz = 0; iz < rows; iz++) {
    const wz = zs[iz];
    for (let ix = 0; ix < cols; ix++) {
      const wx = xs[ix];
      positions[pOff++] = wx;
      positions[pOff++] = field.heightAt(wx, wz);
      positions[pOff++] = wz;
      uvs[uOff++] = wx * 0.24;
      uvs[uOff++] = wz * 0.24;
    }
  }
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let iOff = 0;
  for (let iz = 0; iz < rows - 1; iz++) {
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[iOff++] = a; indices[iOff++] = c; indices[iOff++] = b;
      indices[iOff++] = b; indices[iOff++] = c; indices[iOff++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.04,
    normalMap: pbr.groundNormal,
    normalScale: new THREE.Vector2(1.18, 1.18),
  });

  // 启动离线 CC0 扫描 PBR 贴图加载（加载完成后立刻热切换至真实照片级地表与法线）
  const scanned = loadScannedTerrainTextures();
  const sharedUniforms = {
    uUseScanned: { value: scanned?.ready ? 1.0 : 0.0 },
    uGrassDiff: { value: scanned?.diff.grass ?? pbr.detailTex },
    uDirtDiff: { value: scanned?.diff.dirt ?? pbr.detailTex },
    uRockDiff: { value: scanned?.diff.rock ?? pbr.detailTex },
    uConcDiff: { value: scanned?.diff.concrete ?? pbr.detailTex },
    uGrassNor: { value: scanned?.nor.grass ?? pbr.groundNormal },
    uDirtNor: { value: scanned?.nor.dirt ?? pbr.groundNormal },
    uRockNor: { value: scanned?.nor.rock ?? pbr.rockNormal },
    uConcNor: { value: scanned?.nor.concrete ?? pbr.groundNormal },
  };
  const envUniforms = {
    uSnowLine: { value: biome.snowLine ?? 1.35 },
    uSnowCover: { value: 0.0 },
    uRainWet: { value: 0.0 },
  };
  if (scanned && !scanned.ready) {
    _scannedListeners.add((s) => {
      sharedUniforms.uGrassDiff.value = s.diff.grass;
      sharedUniforms.uDirtDiff.value = s.diff.dirt;
      sharedUniforms.uRockDiff.value = s.diff.rock;
      sharedUniforms.uConcDiff.value = s.diff.concrete;
      sharedUniforms.uGrassNor.value = s.nor.grass;
      sharedUniforms.uDirtNor.value = s.nor.dirt;
      sharedUniforms.uRockNor.value = s.nor.rock;
      sharedUniforms.uConcNor.value = s.nor.concrete;
      sharedUniforms.uUseScanned.value = 1.0;
    });
  }

  // 注入双尺度抗平铺真实 PBR 多层 Splatting + 4 层切线法线混合 + 陡坡岩壁 + 世界坐标迷雾
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSplat = { value: splat.tex };
    shader.uniforms.uDetail = { value: pbr.detailTex };
    shader.uniforms.uRockNormal = { value: pbr.rockNormal };
    Object.assign(shader.uniforms, sharedUniforms);
    shader.uniforms.uFogMap = fogUniforms.uFogMap;
    shader.uniforms.uFogWorldSize = fogUniforms.uFogWorldSize;
    shader.uniforms.uFogTime = fogUniforms.uFogTime;
    shader.uniforms.uGrassA = { value: new THREE.Vector3(...biome.grassA) };
    shader.uniforms.uGrassB = { value: new THREE.Vector3(...biome.grassB) };
    shader.uniforms.uDirt = { value: new THREE.Vector3(...biome.dirt) };
    shader.uniforms.uRock = { value: new THREE.Vector3(...biome.rock) };
    shader.uniforms.uConcrete = { value: new THREE.Vector3(...biome.concrete) };
    shader.uniforms.uOreBed = { value: new THREE.Vector3(...biome.oreBed) };
    shader.uniforms.uGrassTint = { value: new THREE.Vector3(...(biome.grassTint || [1, 1, 1])) };
    shader.uniforms.uDirtTint = { value: new THREE.Vector3(...(biome.dirtTint || [1, 1, 1])) };
    shader.uniforms.uRockTint = { value: new THREE.Vector3(...(biome.rockTint || [1, 1, 1])) };
    shader.uniforms.uConcTint = { value: new THREE.Vector3(...(biome.concTint || [1, 1, 1])) };
    shader.uniforms.uLavaGlow = { value: biome.lavaGlow ?? 0.0 };
    shader.uniforms.uArcticIce = { value: world.mapType === 'arctic' ? 1.0 : 0.0 };
    shader.uniforms.uSnowLine = envUniforms.uSnowLine;
    shader.uniforms.uSnowCover = envUniforms.uSnowCover;
    shader.uniforms.uRainWet = envUniforms.uRainWet;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTerrWorldPos;
        varying vec3 vTerrWorldNormal;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 terrWp = modelMatrix * vec4(transformed, 1.0);
        vTerrWorldPos = terrWp.xyz;
        vTerrWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uSplat;
        uniform sampler2D uDetail;
        uniform sampler2D uRockNormal;
        uniform float uUseScanned;
        uniform sampler2D uGrassDiff, uDirtDiff, uRockDiff, uConcDiff;
        uniform sampler2D uGrassNor, uDirtNor, uRockNor, uConcNor;
        uniform sampler2D uFogMap;
        uniform vec2 uFogWorldSize;
        uniform float uFogTime;
        uniform vec3 uGrassA, uGrassB, uDirt, uRock, uConcrete, uOreBed;
        uniform vec3 uGrassTint, uDirtTint, uRockTint, uConcTint;
        uniform float uLavaGlow, uArcticIce, uSnowLine, uSnowCover, uRainWet;
        varying vec3 vTerrWorldPos;
        varying vec3 vTerrWorldNormal;

        // 双尺度旋转抗平铺采样：近景保留 512px 真实草叶/碎石锐度，远景混入旋转大尺度消除方格重复感
        vec3 sampleLayer(sampler2D tex, vec2 p, float scale) {
          vec2 uvA = p * scale;
          vec2 uvB = (mat2(0.8, -0.6, 0.6, 0.8) * p) * (scale * 0.41) + vec2(0.37, 0.19);
          return mix(texture2D(tex, uvA).rgb, texture2D(tex, uvB).rgb, 0.34);
        }`)
      .replace('#include <map_fragment>', `
        vec2 mapUv = clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        vec4 sp = texture2D(uSplat, mapUv);
        float outDistM = max(
          max(-vTerrWorldPos.x, vTerrWorldPos.x - uFogWorldSize.x),
          max(-vTerrWorldPos.z, vTerrWorldPos.z - uFogWorldSize.y)
        );
        float inside = 1.0 - smoothstep(0.0, 2.5, outDistM);
        sp.b *= inside;
        sp.a *= inside;

        vec4 detNear = texture2D(uDetail, vTerrWorldPos.xz * 0.24);
        vec4 detFar = texture2D(uDetail, vTerrWorldPos.xz * 0.045 + vec2(0.37, 0.19));
        float macroMod = mix(0.78, 1.20, detFar.r);
        float slope = 1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0);
        float cliffW = clamp(sp.g + smoothstep(0.08, 0.34, slope) * 1.15 + smoothstep(0.45, 1.35, vTerrWorldPos.y) * 0.55, 0.0, 1.0);

        // 程序化瞬时兜底色层
        vec3 grassCol = mix(uGrassB, uGrassA, smoothstep(0.22, 0.78, detFar.r)) * mix(0.72, 1.28, detNear.r) * macroMod;
        vec3 dirtCol = uDirt * mix(0.72, 1.26, detNear.r * 0.65 + detFar.r * 0.35);
        vec3 rockCol = uRock * mix(0.62, 1.36, detNear.g) * mix(0.84, 1.16, detFar.g);
        vec3 concCol = uConcrete * mix(0.70, 1.24, detNear.b);

        // 真实扫描 CC0 512px PBR 贴图就绪后无缝切换（叠加大尺度冷暖地貌明暗过渡，消除大片草坪平淡感）
        if (uUseScanned > 0.5) {
          vec3 landscapeTint = mix(vec3(0.86, 0.96, 0.98), vec3(1.10, 1.03, 0.90), smoothstep(0.24, 0.78, detFar.r));
          vec3 sGrass = sampleLayer(uGrassDiff, vTerrWorldPos.xz, 0.23) * uGrassTint * landscapeTint * mix(0.76, 1.22, detFar.r) * 0.88;
          vec3 sDirt = sampleLayer(uDirtDiff, vTerrWorldPos.xz, 0.26) * uDirtTint * mix(0.80, 1.18, detFar.r) * 0.92;
          vec3 sRock = sampleLayer(uRockDiff, vTerrWorldPos.xz, 0.19) * uRockTint * mix(0.74, 1.24, detNear.g * 0.55 + detFar.g * 0.45) * 0.90;
          // 工业混凝土叠加预制板分缝与微磨损，强化军事基地基座质感
          vec3 sConc = texture2D(uConcDiff, vTerrWorldPos.xz * 0.26).rgb * uConcTint * mix(0.74, 1.14, detNear.b) * 0.86;
          grassCol = sGrass;
          dirtCol = sDirt;
          rockCol = sRock;
          concCol = sConc;
        }

        // 峭壁三平面感垂直岩层条带 + 荒山风化碎石过渡（中海拔荒石 → 高海拔积雪）
        float strataBand = 0.78 + 0.34 * sin(vTerrWorldPos.y * 8.6 + detNear.g * 3.8 + detFar.g * 2.2);
        rockCol *= mix(1.0, strataBand, smoothstep(0.06, 0.32, slope));
        float barrenScree = smoothstep(0.35, 1.05, vTerrWorldPos.y) * smoothstep(0.10, 0.36, slope);
        rockCol = mix(rockCol, mix(rockCol, dirtCol * vec3(0.76, 0.72, 0.68), 0.38), barrenScree);

        // 矿床焦土 + 晶体金矿闪光矿脉（阳光照射下呈现细碎金属矿脉微闪）
        float oreGrain = detNear.r * 0.58 + detFar.r * 0.42;
        vec3 oreCol = mix(uOreBed * mix(0.68, 1.32, oreGrain), dirtCol * vec3(0.68, 0.48, 0.28), uUseScanned * 0.55);
        float vein = smoothstep(0.60, 0.84, detNear.r * detFar.a * 1.28);
        float oreGlint = pow(0.5 + 0.5 * sin(uFogTime * 2.2 + vTerrWorldPos.x * 3.7 + vTerrWorldPos.z * 2.9), 4.0);
        oreCol = mix(oreCol, vec3(0.62, 0.44, 0.10) + vec3(0.32, 0.24, 0.06) * oreGlint, vein * 0.78);

        // 基于微高度差的锐利有机地表材质混合（碎石顺裂缝渗入草皮、混凝土边缘带自然风化侵蚀而非生硬矩形）
        float dirtW = clamp(smoothstep(0.16, 0.76, sp.r + (detNear.r - 0.5) * 0.26), 0.0, 0.94);
        float concNoise = (detNear.g - 0.5) * 0.26 + (detFar.r - 0.5) * 0.14;
        float concW = clamp(smoothstep(0.32, 0.66, sp.b + concNoise), 0.0, 0.95);
        vec3 albedo = mix(grassCol, dirtCol, dirtW);
        albedo = mix(albedo, oreCol, clamp(sp.a * 0.95, 0.0, 0.95));
        albedo = mix(albedo, rockCol, cliffW);
        albedo = mix(albedo, concCol, concW);

        // 工业基地混凝土地基风化压暗路缘（带微碎石磨损感）
        float padRim = smoothstep(0.24, 0.38, sp.b + concNoise * 0.6) * (1.0 - smoothstep(0.42, 0.58, sp.b + concNoise * 0.6));
        albedo *= 1.0 - padRim * 0.26;

        // 真实三段自然河滩地貌（平地草甸保持翠绿饱满，近水岸坡顺着大尺度河湾曲线有机渐变出暖沙卵石与湿泥水线！）
        float coveShift = sin(vTerrWorldPos.x * 0.24 + detFar.r * 3.2) * 0.065;
        float nearBank = smoothstep(0.010, -0.030, vTerrWorldPos.y + coveShift * smoothstep(0.18, -0.06, vTerrWorldPos.y));
        float shoreWarp = coveShift * 1.6 + (detFar.r - 0.5) * 0.24 + (detNear.r - 0.5) * 0.12;
        float bankH = vTerrWorldPos.y + shoreWarp * nearBank;
        // 沙砾滩带：从河岸坡顶 (-0.01) 柔和过渡到水线 (-0.22)；极地生态自动切换为冷蓝霜冰岸架而非暖黄河沙
        float beachMask = smoothstep(-0.005, -0.13, bankH) * nearBank * (1.0 - smoothstep(0.25, 0.55, concW));
        vec3 pebbleGrain = mix(vec3(0.42, 0.38, 0.31), vec3(0.60, 0.53, 0.42), smoothstep(0.25, 0.78, detNear.g));
        vec3 riverSand = mix(dirtCol * vec3(1.10, 1.02, 0.86), pebbleGrain, 0.44) * mix(0.82, 1.18, detNear.b);
        vec3 frostRim = mix(vec3(0.42, 0.55, 0.68), vec3(0.72, 0.84, 0.94), smoothstep(0.20, 0.82, detNear.g)) * mix(0.88, 1.12, detNear.b);
        albedo = mix(albedo, mix(riverSand, frostRim, uArcticIce), beachMask * 0.88);
        // 紧贴水线的潮湿深泥浸润带 / 冰湖寒蓝冰缘 + 湖床底色（透过透明浅水清晰可见）
        float wetBand = smoothstep(-0.08, -0.26, bankH) * nearBank;
        float wetShore = max(wetBand, uRainWet * 0.42);
        vec3 wetTint = mix(vec3(0.56, 0.54, 0.50), vec3(0.64, 0.76, 0.88), uArcticIce);
        albedo = mix(albedo, albedo * wetTint, wetShore);
        float submerged = smoothstep(-0.20, -0.45, vTerrWorldPos.y);
        vec3 bedCol = mix(vec3(0.13, 0.16, 0.14), vec3(0.08, 0.18, 0.28), uArcticIce);
        albedo = mix(albedo, bedCol * mix(0.75, 1.25, detNear.g), submerged * 0.58);

        // 高海拔雪山积雪覆盖 + 飘雪天气平地霜雪（顺微地形缝隙自然堆积，蓝白冷调反光）
        float upSlope = smoothstep(0.46, 0.86, vTerrWorldNormal.y + (detNear.r - 0.5) * 0.28);
        float peakSnow = smoothstep(uSnowLine - 0.18, uSnowLine + 0.46, vTerrWorldPos.y + (detFar.r - 0.5) * 0.35) * upSlope;
        float weatherSnow = uSnowCover * smoothstep(0.24, 0.72, detNear.r * 0.6 + detFar.r * 0.4) * (1.0 - smoothstep(0.04, -0.18, vTerrWorldPos.y)) * (1.0 - concW * 0.55);
        float snowMask = clamp(max(peakSnow, weatherSnow * 0.86), 0.0, 0.94);
        vec3 snowCol = vec3(0.68, 0.78, 0.88) * mix(0.90, 1.12, detNear.r);
        albedo = mix(albedo, snowCol, snowMask);

        // 山体高度微环境遮蔽 + 岩壁裂缝阴影 + 缓缓漂移的地表云隙光影（零过绘，随 animTime 流动且暂停冻结）
        float ao = mix(0.82, 1.14, smoothstep(-0.3, 1.6, vTerrWorldPos.y));
        albedo *= 1.0 - cliffW * (1.0 - detNear.g) * 0.18 * (1.0 - snowMask);
        vec2 cloudUvA = vTerrWorldPos.xz * 0.015 + vec2(uFogTime * 0.0042, uFogTime * 0.0018);
        vec2 cloudUvB = vTerrWorldPos.xz * 0.028 + vec2(-uFogTime * 0.0024, uFogTime * 0.0031);
        float cloudN = texture2D(uDetail, cloudUvA).r * 0.65 + texture2D(uDetail, cloudUvB).r * 0.35;
        float cloudShade = mix(0.82, 1.07, smoothstep(0.30, 0.72, cloudN));
        diffuseColor.rgb *= albedo * ao * cloudShade;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // 玄武峡谷峭壁深缝地热余烬微光（仅 maze 生态激活，低频呼吸发光，触发轻度 HDR Bloom）
        if (uLavaGlow > 0.5) {
          float crack = smoothstep(0.68, 0.90, (1.0 - texture2D(uDetail, vTerrWorldPos.xz * 0.24).g) * 1.15);
          float cliffMask = smoothstep(0.18, 0.50, 1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0)) * smoothstep(0.15, 0.75, vTerrWorldPos.y);
          float pulse = 0.76 + 0.24 * sin(uFogTime * 1.8 + vTerrWorldPos.x * 0.5 + vTerrWorldPos.z * 0.4);
          totalEmissiveRadiance += vec3(1.15, 0.24, 0.04) * crack * cliffMask * pulse * 0.85;
        }`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 nMapUv = clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
          vec4 nSp = texture2D(uSplat, nMapUv);
          float rockSlopeN = clamp(nSp.g + (1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0)) * 2.2 + smoothstep(0.35, 1.2, vTerrWorldPos.y) * 0.6, 0.0, 1.0);
          vec3 mapN;
          if (uUseScanned > 0.5) {
            vec3 nG = texture2D(uGrassNor, vTerrWorldPos.xz * 0.23).xyz;
            vec3 nD = texture2D(uDirtNor, vTerrWorldPos.xz * 0.26).xyz;
            vec3 nR = texture2D(uRockNor, vTerrWorldPos.xz * 0.19).xyz;
            vec3 nC = texture2D(uConcNor, vTerrWorldPos.xz * 0.26).xyz;
            vec3 nMix = mix(nG, nD, clamp(nSp.r, 0.0, 0.94));
            nMix = mix(nMix, nR, rockSlopeN);
            nMix = mix(nMix, nC, clamp(smoothstep(0.28, 0.64, nSp.b), 0.0, 0.96));
            mapN = nMix * 2.0 - 1.0;
          } else {
            mapN = mix(
              texture2D(normalMap, vNormalMapUv).xyz,
              texture2D(uRockNormal, vNormalMapUv * 0.65).xyz,
              rockSlopeN
            ) * 2.0 - 1.0;
          }
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec4 rSp = texture2D(uSplat, clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998)));
        float wetR = smoothstep(0.10, -0.22, vTerrWorldPos.y);
        float microR = texture2D(uDetail, vTerrWorldPos.xz * 0.24).a;
        roughnessFactor = clamp(mix(0.76, 0.96, microR), 0.18, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.64, clamp(rSp.b, 0.0, 1.0) * 0.68);
        roughnessFactor = mix(roughnessFactor, 0.44, clamp(rSp.a, 0.0, 1.0) * 0.5);
        roughnessFactor = mix(roughnessFactor, 0.20, max(wetR * 0.82, uRainWet * 0.74));`)
      .replace('#include <tonemapping_fragment>', `
        vec2 fowUv = clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        float fowVis = texture2D(uFogMap, fowUv).r;
        float outDist = max(
          max(-vTerrWorldPos.x, vTerrWorldPos.x - uFogWorldSize.x),
          max(-vTerrWorldPos.z, vTerrWorldPos.z - uFogWorldSize.y)
        );
        float outFade = smoothstep(0.0, 12.0, outDist);
        float effVis = mix(fowVis, 0.20, outFade);
        float explored = smoothstep(0.06, 0.44, effVis);
        float live = smoothstep(0.56, 0.90, effVis);
        vec3 darkShade = vec3(0.009, 0.017, 0.030);
        float shadeMul = mix(0.09, mix(0.46, 1.0, live), explored);
        vec3 coolTint = mix(vec3(0.72, 0.84, 1.02), vec3(1.0), live);
        gl_FragColor.rgb = mix(darkShade, gl_FragColor.rgb * coolTint, shadeMul);

        // 实时视野前沿极淡扫描微光
        float frontier = smoothstep(0.54, 0.72, fowVis) * (1.0 - smoothstep(0.72, 0.90, fowVis)) * (1.0 - outFade);
        gl_FragColor.rgb += vec3(0.025, 0.095, 0.14) * frontier * 0.30;

        // 未探索区极淡战术等高坐标网
        float gX = 1.0 - smoothstep(0.0, 0.022, abs(fract(vTerrWorldPos.x * 0.125) - 0.5) * 2.0);
        float gZ = 1.0 - smoothstep(0.0, 0.022, abs(fract(vTerrWorldPos.z * 0.125) - 0.5) * 2.0);
        float gridLine = max(gX, gZ);
        gl_FragColor.rgb += vec3(0.008, 0.020, 0.034) * gridLine * (1.0 - explored) * (1.0 - outFade) * 0.55;

        // 战场边界清晰但不刺眼的战术界标线
        float borderBand = (1.0 - smoothstep(0.0, 0.20, abs(outDist - 0.08))) * step(-0.22, outDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.06, 0.14, 0.21), borderBand * 0.40);
        #include <tonemapping_fragment>`);
  };
  mat.customProgramCacheKey = () => `terrain-pbr-${world.mapType || 'standard'}`;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false; // 山体已通过 3D 顶点法线+岩石法线贴图+谷底 AO 呈现立体明暗，省去阴影 Pass 双倍重绘
  return { mesh, field, splat, biome, envUniforms };
}

// ---------- 自然岸线泡沫水面（仅在水域及岸线缓冲格生成网格，省去 90%+ 空片元开销） ----------
export function buildWaterSurface(world, field, biome, fogUniforms) {
  let hasWater = false;
  for (let i = 0; i < world.tiles.length; i++) {
    if (world.tiles[i] === T.WATER) { hasWater = true; break; }
  }
  if (!hasWater) return null;

  const waterY = -0.22;
  const sub = 2; // 每瓦片 2×2 细分，岸线水深插值顺滑自然
  const pos = [];
  const depths = [];
  const idx = [];
  let vCount = 0;

  const emitCell = (x0, z0, x1, z1) => {
    const h00 = field.heightAt(x0, z0);
    const h10 = field.heightAt(x1, z0);
    const h01 = field.heightAt(x0, z1);
    const h11 = field.heightAt(x1, z1);
    const d00 = waterY - h00, d10 = waterY - h10, d01 = waterY - h01, d11 = waterY - h11;
    // 四个顶点全部高于水面 0.05 以上则完全在岸上，无需生成三角形
    if (d00 < -0.05 && d10 < -0.05 && d01 < -0.05 && d11 < -0.05) return;
    pos.push(x0, waterY, z0, x1, waterY, z0, x1, waterY, z1, x0, waterY, z1);
    depths.push(d00, d10, d11, d01);
    idx.push(vCount, vCount + 2, vCount + 1, vCount, vCount + 3, vCount + 2);
    vCount += 4;
  };

  // 仅遍历水域及其 1 格岸线邻域
  const w = world.w, h = world.h;
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      let nearWater = false;
      for (let dy = -1; dy <= 1 && !nearWater; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (world.tileAt(tx + dx, ty + dy) === T.WATER) { nearWater = true; break; }
        }
      }
      if (!nearWater) continue;
      for (let sy = 0; sy < sub; sy++) {
        const z0 = ty + sy / sub, z1 = ty + (sy + 1) / sub;
        for (let sx = 0; sx < sub; sx++) {
          const x0 = tx + sx / sub, x1 = tx + (sx + 1) / sub;
          emitCell(x0, z0, x1, z1);
        }
      }
    }
  }
  // 河谷地图左右边界外水路延续（一直延伸到 36 格外裙，视角无截断）
  if (world.mapType === 'river') {
    for (const [xa, xb] of [[-36, 0], [w, w + 36]]) {
      const stepsX = 12;
      for (let ix = 0; ix < stepsX; ix++) {
        const x0 = xa + (xb - xa) * (ix / stepsX);
        const x1 = xa + (xb - xa) * ((ix + 1) / stepsX);
        for (let z = 41; z < 55; z++) emitCell(x0, z, x1, z + 1);
      }
    }
  }
  if (!vCount) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setIndex(idx);

  const pbr = getTerrainPbrTextures();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color(...biome.waterShallow) },
      uDeep: { value: new THREE.Color(...biome.waterDeep) },
      uSkyReflect: { value: new THREE.Color(0.42, 0.64, 0.86) },
      uSunGlint: { value: new THREE.Color(1.0, 0.90, 0.72) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.65, 0.42).normalize() },
      uDetail: { value: null },
      uFogMap: { value: null },
      uFogWorldSize: { value: fogUniforms.uFogWorldSize.value.clone() },
    }]),
    vertexShader: /* glsl */`
      attribute float aDepth;
      varying vec3 vWorldPos;
      varying float vDepth;
      #include <fog_pars_vertex>
      void main() {
        vDepth = aDepth;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uShallow, uDeep, uSkyReflect, uSunGlint, uSunDir;
      uniform sampler2D uDetail;
      uniform sampler2D uFogMap;
      uniform vec2 uFogWorldSize;
      varying vec3 vWorldPos;
      varying float vDepth;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWorldPos.xz;
        // 顺河谷方向自然流动的多频水波 + 大尺度岸线有机曲折扰动（彻底打碎直线网格水岸！）
        float nFar = texture2D(uDetail, p * 0.065 + vec2(0.17, 0.31)).r;
        float nMid = texture2D(uDetail, p * 0.18 + vec2(0.41, -0.22)).g;
        vec2 uvA = p * 0.14 + vec2(-uTime * 0.036, uTime * 0.010);
        vec2 uvB = p * 0.27 + vec2(-uTime * 0.022, -uTime * 0.018);
        vec2 uvC = p * 0.40 + vec2(-uTime * 0.044, uTime * 0.015);
        float nA = texture2D(uDetail, uvA).r;
        float nB = texture2D(uDetail, uvB).r;
        float nC = texture2D(uDetail, uvC).g;
        float ripple = (nA * 0.55 + nB * 0.45);

        // 用大尺度河湾曲线 + 多频沙嘴扰动把直河岸真正揉弯成自然蜿蜒水湾
        float coveWave = sin(p.x * 0.24 + nFar * 3.2) * 0.14 + (nFar - 0.5) * 0.34 + (nMid - 0.5) * 0.14;
        float effDepth = vDepth + coveWave * (1.0 - smoothstep(0.0, 0.52, max(0.0, vDepth)));
        if (effDepth < 0.0) discard;

        // 写实深浅水色：清澈偏暖绿浅滩（透出湿润沙石河床）→ 沉静青灰深水河道（告别荧光塑料青边！）
        float depthK = smoothstep(0.03, 0.62, effDepth);
        vec3 naturalShallow = mix(uShallow * vec3(0.76, 0.84, 0.72), vec3(0.08, 0.18, 0.17), 0.35);
        vec3 col = mix(naturalShallow, uDeep * vec3(0.86, 0.96, 1.04), depthK);
        col *= mix(0.84, 1.18, ripple);

        // 浅水焦散网纹
        float shallowMask = smoothstep(0.02, 0.14, effDepth) * (1.0 - smoothstep(0.24, 0.55, effDepth));
        float causticNet = pow(clamp(nA * nB * 2.0, 0.0, 1.0), 3.4);
        col += vec3(0.12, 0.21, 0.19) * causticNet * shallowMask * 0.62;

        // PR #46 商业级菲涅尔天光晚霞反射 + 扰动水波法线斜阳碎金高光
        vec3 N = normalize(vec3((nA - nB) * 0.36 + (nC - 0.5) * 0.18, 1.0, (nC - nA) * 0.36 + (nB - 0.5) * 0.18));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.09 + 0.91 * pow(1.0 - ndv, 3.0);
        // 天光反射：深水处自然映照晨曦/晚霞/月色天际，波谷保持沉静深蓝层次
        col = mix(col, uSkyReflect * mix(0.75, 1.18, ripple), clamp(fresnel * (0.42 + 0.44 * depthK), 0.0, 0.74));
        // 双层太阳镜面碎金高光（宽幅暮光柔带 + 锐利跃动水波金点）
        vec3 H = normalize(L + V);
        float ndh = max(dot(N, H), 0.0);
        float broadSpec = pow(ndh, 14.0) * 0.32;
        float crispSpec = pow(ndh, 72.0) * 1.35 * smoothstep(0.45, 0.85, ripple);
        float sparkle = pow(smoothstep(0.76, 0.96, nA * nB * 1.48 + nC * 0.36), 3.0) * 0.62;
        col += uSunGlint * (broadSpec + crispSpec + sparkle) * (0.38 + 0.62 * depthK);

        // 克制破碎的自然水边微沫（随天光染色，黄昏呈暖杏泡沫而非冷灰）
        float shoreEdge = (1.0 - smoothstep(0.0, 0.075, effDepth)) * smoothstep(0.0, 0.018, effDepth);
        float lapWave = smoothstep(0.74, 0.98, sin(effDepth * 34.0 - uTime * 2.1 + nA * 5.2)) * (1.0 - smoothstep(0.02, 0.16, effDepth));
        float breakMask = smoothstep(0.46, 0.82, nA * 0.55 + nC * 0.45);
        float foam = clamp((shoreEdge * 0.55 + lapWave * 0.45) * breakMask, 0.0, 0.65);
        vec3 foamTint = mix(vec3(0.64, 0.70, 0.74), uSkyReflect * 1.15, 0.42);
        col = mix(col, foamTint, foam * 0.36);

        // 真正清澈透明的浅水过渡：水边 0% 无缝融进湿沙滩 → 浅滩半透明显露河床卵石 → 深水渐趋浑厚
        float alpha = smoothstep(0.0, 0.18, effDepth) * mix(0.32, 0.93, smoothstep(0.04, 0.56, effDepth));

        // 世界坐标战争迷雾同步压暗（物理线性值与地表完全一致）
        vec2 fowUv = clamp(p / uFogWorldSize, vec2(0.002), vec2(0.998));
        float fowVis = texture2D(uFogMap, fowUv).r;
        float outDist = max(max(-p.x, p.x - uFogWorldSize.x), max(-p.y, p.y - uFogWorldSize.y));
        float effVis = mix(fowVis, 0.20, smoothstep(0.0, 12.0, outDist));
        float explored = smoothstep(0.06, 0.44, effVis);
        float live = smoothstep(0.56, 0.90, effVis);
        float shadeMul = mix(0.09, mix(0.46, 1.0, live), explored);
        col = mix(vec3(0.009, 0.017, 0.030), col * mix(vec3(0.72, 0.84, 1.02), vec3(1.0), live), shadeMul);

        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // V71: 构造后再绑定共享纹理引用，避免 UniformsUtils.merge / ShaderMaterial 克隆 Texture 造成 WebGLTextures usedTimes>1 泄漏
  mat.uniforms.uDetail.value = pbr.detailTex;
  mat.uniforms.uFogMap = fogUniforms.uFogMap;
  mat.uniforms.uFogWorldSize = fogUniforms.uFogWorldSize;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  return { mesh, material: mat };
}
