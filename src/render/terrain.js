// M1/M2 商业级 3D 立体地形、真实扫描 CC0 PBR 多层混合地表、岸线泡沫水面与世界坐标战争迷雾
// 地表优先加载离线 Poly Haven CC0 512px 扫描 Diffuse/Normal PBR 贴图，同时保留零依赖程序化瞬时回退。

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { getObserverVisionGrid } from '../sim/visibility.js';
import {
  createWorldFog as createCoreWorldFog,
  updateWorldFog as updateCoreWorldFog,
  applyWorldFog,
  disposeWorldFog,
} from '../engine/render3d/worldFogShader.js';
import { BIOMES, getBiome, hash2, vnoise, fbm, clamp01, smoothstep } from './biomePalettes.js';
import { createTerrainField, getTerrainPbrTextures, packRoughnessTextures } from './terrainField.js';

export { applyWorldFog, disposeWorldFog, BIOMES, getBiome, hash2, vnoise, createTerrainField, getTerrainPbrTextures };

// ---------- 真实扫描 CC0 PBR 地表贴图异步加载（本地离线，加载完成后热切换，零首帧阻塞） ----------
let _scannedCache = null;
const _scannedListeners = new Set();
const _progressListeners = new Set();

function loadScannedTerrainTextures() {
  if (_scannedCache) return _scannedCache;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  const loader = new THREE.TextureLoader();
  const keys = ['grass', 'dirt', 'rock', 'concrete'];
  const total = keys.length * 3;
  const state = { ready: false, loaded: 0, total, promise: null, diff: {}, nor: {}, rough: {} };
  const bump = () => {
    state.loaded++;
    for (const fn of _progressListeners) fn(state.loaded, state.total);
  };
  const jobs = [];
  for (const k of keys) {
    const load = (url, srgb) => new Promise((resolve) => {
      loader.load(url, (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = (typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile')) ? 4 : 8;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        bump();
        resolve(tex);
      }, undefined, () => { bump(); resolve(null); });
    });
    jobs.push(load(`assets/textures/terrain/${k}_diff.jpg`, true).then(t => { state.diff[k] = t; }));
    jobs.push(load(`assets/textures/terrain/${k}_nor.jpg`, false).then(t => { state.nor[k] = t; }));
    jobs.push(load(`assets/textures/terrain/${k}_rough.jpg`, false).then(t => { state.rough[k] = t; }));
  }
  state.promise = Promise.all(jobs).then(() => {
    state.ready = keys.every(k => state.diff[k] && state.nor[k]);
    if (keys.every(k => state.rough[k])) {
      state.roughPack = packRoughnessTextures(state.rough);
      for (const k of keys) { state.rough[k]?.dispose?.(); delete state.rough[k]; }
    }
    state.roughReady = !!state.roughPack;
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

// ---------- 世界坐标战争迷雾系统（委托 L2 src/engine/render3d/worldFogShader.js，注入红警观战视角与 noFog 解析） ----------
export function resolveRedAlertFogGrid(world) {
  const obsSide = (world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]
    ? world.observerVision
    : null;
  const grid = obsSide ? getObserverVisionGrid(world, obsSide) : world.fog;
  return { grid, fullReveal: !!(world.noFog || ((world.replaying || world.spectating) && !obsSide)) };
}

export function createWorldFog(world) {
  return createCoreWorldFog(world, { scale: 2, resolveFogGrid: resolveRedAlertFogGrid });
}

export function updateWorldFog(fog, world) {
  return updateCoreWorldFog(fog, world, { resolveFogGrid: resolveRedAlertFogGrid });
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
    uUseRough: { value: scanned?.roughReady ? 1.0 : 0.0 },
    uFastTerrain: { value: lowfx ? 1.0 : 0.0 },
    uGrassDiff: { value: scanned?.diff.grass ?? pbr.detailTex },
    uDirtDiff: { value: scanned?.diff.dirt ?? pbr.detailTex },
    uRockDiff: { value: scanned?.diff.rock ?? pbr.detailTex },
    uConcDiff: { value: scanned?.diff.concrete ?? pbr.detailTex },
    uGrassNor: { value: scanned?.nor.grass ?? pbr.groundNormal },
    uDirtNor: { value: scanned?.nor.dirt ?? pbr.groundNormal },
    uRockNor: { value: scanned?.nor.rock ?? pbr.rockNormal },
    uConcNor: { value: scanned?.nor.concrete ?? pbr.groundNormal },
    uRoughPack: { value: scanned?.roughPack ?? pbr.detailTex },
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
      if (s.roughPack) { sharedUniforms.uRoughPack.value = s.roughPack; sharedUniforms.uUseRough.value = 1.0; }
      sharedUniforms.uUseScanned.value = 1.0;
    });
  }

  // 注入双尺度抗平铺真实 PBR 多层 Splatting + 4 层切线法线混合 + 陡坡岩壁 + 世界坐标迷雾
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSplat = { value: splat.tex };
    shader.uniforms.uDetail = { value: pbr.detailTex };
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
    const mapStyleMap = { standard: 0, river: 1, maze: 2, plains: 3, urban: 4, arctic: 5 };
    shader.uniforms.uMapStyle = { value: mapStyleMap[world.mapType] ?? 0 };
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
        uniform float uUseScanned, uUseRough, uFastTerrain;
        uniform sampler2D uGrassDiff, uDirtDiff, uRockDiff, uConcDiff;
        uniform sampler2D uGrassNor, uDirtNor, uRockNor, uConcNor;
        uniform sampler2D uRoughPack;
        uniform sampler2D uFogMap;
        uniform vec2 uFogWorldSize;
        uniform float uFogTime;
        uniform vec3 uGrassA, uGrassB, uDirt, uRock, uConcrete, uOreBed;
        uniform vec3 uGrassTint, uDirtTint, uRockTint, uConcTint;
        uniform float uLavaGlow, uArcticIce, uMapStyle, uSnowLine, uSnowCover, uRainWet;
        varying vec3 vTerrWorldPos;
        varying vec3 vTerrWorldNormal;

        // 双尺度抗平铺采样（移动端 uFastTerrain>0.5 自动退回单采样省 ~55% 片元带宽）
        vec4 sampleLayer4(sampler2D tex, vec2 p, float scale) {
          vec4 a = texture2D(tex, p * scale);
          if (uFastTerrain > 0.5) return a;
          vec2 uvB = (mat2(0.8, -0.6, 0.6, 0.8) * p) * (scale * 0.41) + vec2(0.37, 0.19);
          return mix(a, texture2D(tex, uvB), 0.34);
        }
        vec3 sampleLayer(sampler2D tex, vec2 p, float scale) { return sampleLayer4(tex, p, scale).rgb; }
        vec3 sampleNormalLayer(sampler2D tex, vec2 p, float scale) {
          vec3 nA = texture2D(tex, p * scale).xyz * 2.0 - 1.0;
          if (uFastTerrain > 0.5) return normalize(nA);
          vec3 nB = texture2D(tex, (mat2(0.8, -0.6, 0.6, 0.8) * p) * (scale * 0.41) + vec2(0.37, 0.19)).xyz * 2.0 - 1.0;
          nB.xy = mat2(0.8, 0.6, -0.6, 0.8) * nB.xy;
          return normalize(mix(nA, nB, 0.34));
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

        if (uUseScanned > 0.5) {
          vec3 landscapeTint = mix(vec3(0.86, 0.96, 0.98), vec3(1.10, 1.03, 0.90), smoothstep(0.24, 0.78, detFar.r));
          vec3 rawGrass = sampleLayer(uGrassDiff, vTerrWorldPos.xz, 0.23);
          float gLum = dot(rawGrass, vec3(0.299, 0.587, 0.114));
          vec3 sGrass = rawGrass * uGrassTint * landscapeTint * mix(0.76, 1.22, detFar.r) * 0.88;
          vec3 sDirt = sampleLayer(uDirtDiff, vTerrWorldPos.xz, 0.26) * uDirtTint * mix(0.80, 1.18, detFar.r) * 0.92;
          vec3 sRock = sampleLayer(uRockDiff, vTerrWorldPos.xz, 0.19) * uRockTint * mix(0.74, 1.24, detNear.g * 0.55 + detFar.g * 0.45) * 0.90;
          vec3 sConc = sampleLayer(uConcDiff, vTerrWorldPos.xz, 0.26) * uConcTint * mix(0.74, 1.14, detNear.b) * 0.86;
          if (uMapStyle > 1.5 && uMapStyle < 2.5) { // 玄武峡谷：火山红土+曜石岩
            sGrass = mix(vec3(0.14, 0.062, 0.036), vec3(0.30, 0.138, 0.072), smoothstep(0.14, 0.74, gLum * 0.75 + detFar.r * 0.35)) * mix(0.82, 1.22, detNear.r);
            sRock = mix(vec3(0.032, 0.034, 0.048), vec3(0.088, 0.084, 0.110), smoothstep(0.15, 0.82, dot(sRock, vec3(0.333))));
          } else if (uMapStyle > 2.5 && uMapStyle < 3.5) { // 战火草原：金秋麦浪扫风
            float windWave = 0.5 + 0.5 * sin(vTerrWorldPos.x * 0.16 + vTerrWorldPos.z * 0.11 + detFar.r * 3.8);
            sGrass = mix(sGrass, mix(vec3(0.14, 0.14, 0.048), vec3(0.28, 0.22, 0.068), smoothstep(0.18, 0.82, gLum * 0.65 + windWave * 0.45)), 0.68);
          } else if (uMapStyle > 3.5 && uMapStyle < 4.5) { // 废墟都市：暗灰碎砾废墟
            sGrass = mix(sGrass, mix(vec3(0.078, 0.086, 0.084), vec3(0.155, 0.156, 0.152), smoothstep(0.15, 0.80, gLum)), 0.62);
          } else if (uMapStyle > 4.5) { // 雪原要塞：风蚀冰川雪原
            float drift = 0.5 + 0.5 * sin(vTerrWorldPos.x * 0.28 - vTerrWorldPos.z * 0.16 + detFar.r * 4.2);
            sGrass = mix(vec3(0.46, 0.58, 0.72), vec3(0.76, 0.84, 0.92), smoothstep(0.12, 0.85, gLum * 0.4 + drift * 0.65)) * mix(0.92, 1.08, detNear.r);
            sDirt = mix(sDirt, vec3(0.32, 0.42, 0.54) * mix(0.84, 1.16, detNear.g), 0.72);
          }
          grassCol = sGrass; dirtCol = sDirt; rockCol = sRock; concCol = sConc;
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

        // 废墟都市专属：深碳柏油主干道 + 黄双虚线/白路缘/斑马线 + 广场石砖格线
        if (uMapStyle > 3.5 && uMapStyle < 4.5 && concW > 0.42) {
          float dxMain = abs(vTerrWorldPos.x - 48.0), dzMain = abs(vTerrWorldPos.z - 48.0);
          float inPlaza = step(42.2, vTerrWorldPos.x) * step(vTerrWorldPos.x, 53.8) * step(42.2, vTerrWorldPos.z) * step(vTerrWorldPos.z, 53.8);
          float onMainV = step(dxMain, 2.55) * step(14.0, vTerrWorldPos.z) * step(vTerrWorldPos.z, 82.0) * (1.0 - inPlaza);
          float onMainH = step(dzMain, 2.55) * step(14.0, vTerrWorldPos.x) * step(vTerrWorldPos.x, 82.0) * (1.0 - inPlaza);
          float onRingV = (step(abs(vTerrWorldPos.x - 31.0), 1.45) + step(abs(vTerrWorldPos.x - 65.0), 1.45)) * step(24.0, vTerrWorldPos.z) * step(vTerrWorldPos.z, 72.0);
          float onRingH = (step(abs(vTerrWorldPos.z - 31.0), 1.45) + step(abs(vTerrWorldPos.z - 65.0), 1.45)) * step(24.0, vTerrWorldPos.x) * step(vTerrWorldPos.x, 72.0);
          if (clamp(onMainV + onMainH + onRingV + onRingH, 0.0, 1.0) > 0.5) {
            albedo = mix(albedo, vec3(0.068, 0.074, 0.086) * mix(0.84, 1.18, detNear.b), 0.86);
            float centerLine = onMainV * (1.0 - smoothstep(0.08, 0.16, abs(dxMain - 0.14))) * step(0.42, fract(vTerrWorldPos.z * 0.42))
              + onMainH * (1.0 - smoothstep(0.08, 0.16, abs(dzMain - 0.14))) * step(0.42, fract(vTerrWorldPos.x * 0.42));
            float edgeLine = onMainV * (1.0 - smoothstep(0.05, 0.13, abs(dxMain - 2.15))) + onMainH * (1.0 - smoothstep(0.05, 0.13, abs(dzMain - 2.15)));
            albedo = mix(albedo, vec3(0.62, 0.46, 0.12), clamp(centerLine, 0.0, 1.0) * 0.82);
            albedo = mix(albedo, vec3(0.56, 0.60, 0.64), clamp(edgeLine * 0.55, 0.0, 1.0));
          } else if (inPlaza > 0.5) {
            float tile = max(1.0 - smoothstep(0.0, 0.06, abs(fract(vTerrWorldPos.x * 0.5) - 0.5) * 2.0), 1.0 - smoothstep(0.0, 0.06, abs(fract(vTerrWorldPos.z * 0.5) - 0.5) * 2.0));
            albedo = mix(albedo * 1.08, albedo * 0.62, tile * 0.65);
          }
        }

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
        // 玄武峡谷峭壁与谷底深缝地热熔岩余烬脉络（仅 maze 生态激活，触发轻度 HDR Bloom，一眼火山峡谷！）
        if (uLavaGlow > 0.5) {
          float crack = smoothstep(0.64, 0.88, (1.0 - texture2D(uDetail, vTerrWorldPos.xz * 0.24).g) * 1.18);
          float cliffMask = smoothstep(0.14, 0.46, 1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0)) * smoothstep(0.12, 0.70, vTerrWorldPos.y);
          float floorVein = smoothstep(0.76, 0.92, (1.0 - texture2D(uDetail, vTerrWorldPos.xz * 0.09 + vec2(0.17, 0.41)).r)) * (1.0 - smoothstep(0.0, 0.35, vTerrWorldPos.y));
          float pulse = 0.72 + 0.28 * sin(uFogTime * 1.8 + vTerrWorldPos.x * 0.5 + vTerrWorldPos.z * 0.4);
          totalEmissiveRadiance += vec3(1.22, 0.26, 0.04) * (crack * cliffMask * 0.95 + crack * floorVein * 0.42) * pulse;
        }`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 nMapUv = clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
          vec4 nSp = texture2D(uSplat, nMapUv);
          float rockSlopeN = clamp(nSp.g + (1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0)) * 2.2 + smoothstep(0.35, 1.2, vTerrWorldPos.y) * 0.6, 0.0, 1.0);
          vec3 mapN;
          if (uUseScanned > 0.5 && uFastTerrain < 0.5) {
            vec3 nG = sampleNormalLayer(uGrassNor, vTerrWorldPos.xz, 0.23);
            vec3 nD = nSp.r > 0.01 ? sampleNormalLayer(uDirtNor, vTerrWorldPos.xz, 0.26) : nG;
            vec3 nR = rockSlopeN > 0.01 ? sampleNormalLayer(uRockNor, vTerrWorldPos.xz, 0.19) : nG;
            vec3 nC = nSp.b > 0.28 ? sampleNormalLayer(uConcNor, vTerrWorldPos.xz, 0.26) : nG;
            vec3 nMix = mix(nG, nD, clamp(nSp.r, 0.0, 0.94));
            nMix = mix(nMix, nR, rockSlopeN);
            mapN = normalize(mix(nMix, nC, clamp(smoothstep(0.28, 0.64, nSp.b), 0.0, 0.96)));
          } else {
            mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(uRockNor, vNormalMapUv * 0.65).xyz, rockSlopeN) * 2.0 - 1.0;
          }
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec4 rSp = texture2D(uSplat, clamp(vTerrWorldPos.xz / uFogWorldSize, vec2(0.002), vec2(0.998)));
        float wetR = smoothstep(0.10, -0.22, vTerrWorldPos.y);
        if (uUseRough > 0.5 && uFastTerrain < 0.5) {
          vec4 rPack = sampleLayer4(uRoughPack, vTerrWorldPos.xz, 0.24);
          float rSlope = clamp(rSp.g + (1.0 - clamp(vTerrWorldNormal.y, 0.0, 1.0)) * 1.4, 0.0, 1.0);
          float rMix = mix(mix(rPack.r, rPack.g, clamp(rSp.r, 0.0, 0.94)), rPack.b, rSlope);
          rMix = mix(rMix, rPack.a, clamp(smoothstep(0.28, 0.64, rSp.b), 0.0, 0.96));
          roughnessFactor = clamp(mix(0.42, 0.98, rMix), 0.22, 1.0);
        } else {
          float microR = texture2D(uDetail, vTerrWorldPos.xz * 0.24).a;
          roughnessFactor = clamp(mix(0.76, 0.96, microR), 0.18, 1.0);
          roughnessFactor = mix(roughnessFactor, 0.64, clamp(rSp.b, 0.0, 1.0) * 0.68);
        }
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

  mat.userData.uFastTerrain = sharedUniforms.uFastTerrain;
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
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
