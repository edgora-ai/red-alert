// Red Alert L4 3D Terrain Heightfield & Procedural Seamless PBR Micro-Detail Library
// Extracted from `src/render/terrain.js` for clean separation of heightfield math, PBR synthesis & terrain shaders.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import {
  hash2,
  fbm,
  tileNoise,
  clamp01,
  smoothstep,
  blurScalarField,
  sampleBilinearField,
  sampleHeightGrid,
  buildNormalTextureFromHeight,
} from '../engine/render3d/terrainHeightfield.js';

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

  // Delegated to L2 src/engine/render3d/terrainHeightfield.js (separable Gaussian blur + bilinear sampler)
  const sWater = blurScalarField(waterF, w, h, 1);
  const sRock = blurScalarField(rockF, w, h, 1);
  const sTree = blurScalarField(treeF, w, h, 1);
  const sOre = blurScalarField(oreF, w, h, 1);
  const sHigh = blurScalarField(highF, w, h, 1);

  const sampleField = (arr, x, y) => sampleBilinearField(arr, w, h, x, y);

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
    let base = sampleHeightGrid(heights, gw, gh, step, w, h, x, y);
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

// ---------- 程序化无缝 PBR 贴图库（单次生成全局缓存） ----------
let _pbrCache = null;

function makeSeamlessNoiseTex(size, drawFn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  drawFn(ctx, size);
  return cv;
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
  detailTex.userData = { shared: true };

  const groundNormal = buildNormalTextureFromHeight(THREE, detailH, S, 2.2);
  const rockNormal = buildNormalTextureFromHeight(THREE, rockH, S, 3.6);
  if (groundNormal) groundNormal.userData = { shared: true };
  if (rockNormal) rockNormal.userData = { shared: true };

  _pbrCache = { detailTex, groundNormal, rockNormal };
  return _pbrCache;
}

// Pack 4 grayscale terrain roughness maps (grass/dirt/rock/concrete) into 1 RGBA CanvasTexture
// to stay strictly within WebGL2's guaranteed 16 fragment texture image units (MAX_TEXTURE_IMAGE_UNITS).
export function packRoughnessTextures(roughMap) {
  if (typeof document === 'undefined' || !roughMap) return null;
  const imgs = ['grass', 'dirt', 'rock', 'concrete'].map(k => roughMap[k]?.image);
  if (imgs.some(im => !im || !im.width || !im.height)) return null;
  const S = Math.min(512, imgs[0].width || 512);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = S;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  const channels = imgs.map(im => {
    tctx.clearRect(0, 0, S, S);
    tctx.drawImage(im, 0, 0, S, S);
    return tctx.getImageData(0, 0, S, S).data;
  });
  const out = document.createElement('canvas');
  out.width = out.height = S;
  const octx = out.getContext('2d');
  const oimg = octx.createImageData(S, S);
  const od = oimg.data;
  for (let i = 0, n = S * S * 4; i < n; i += 4) {
    od[i] = channels[0][i];
    od[i + 1] = channels[1][i];
    od[i + 2] = channels[2][i];
    od[i + 3] = channels[3][i];
  }
  octx.putImageData(oimg, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData = { shared: true };
  return tex;
}
