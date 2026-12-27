// L2 Reusable 3D Terrain Heightfield Math & Seamless Procedural Normal Map Toolkit
// Pure Three.js + deterministic math utility — ZERO Red Alert imports or literals.
// Shared across any 3D RTS title (Red Alert, Dune RTS, etc.) for smooth heightfields & tileable PBR normals.

/** Deterministic 2D integer hash returning [0, 1). */
export function hash2(x, y, k = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(k | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth deterministic 2D value noise in [0, 1). */
export function vnoise(x, y, k = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, k), b = hash2(x0 + 1, y0, k);
  const c = hash2(x0, y0 + 1, k), d = hash2(x0 + 1, y0 + 1, k);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** 3-octave deterministic fractional Brownian motion in [0, 1). */
export function fbm(x, y, k = 0) {
  return vnoise(x, y, k) * 0.55
    + vnoise(x * 2.03, y * 2.03, k + 17) * 0.30
    + vnoise(x * 4.1, y * 4.1, k + 37) * 0.15;
}

/** 4-way seamless periodic value noise for tileable PBR terrain textures. */
export function tileNoise(u, v, period, seed) {
  const p = Math.max(1, period | 0);
  const x = u * p, y = v * p;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const wx0 = ((x0 % p) + p) % p, wx1 = (wx0 + 1) % p;
  const wy0 = ((y0 % p) + p) % p, wy1 = (wy0 + 1) % p;
  const a = hash2(wx0, wy0, seed), b = hash2(wx1, wy0, seed);
  const c = hash2(wx0, wy1, seed), d = hash2(wx1, wy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(e0, e1, x) {
  if (e1 === e0) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Separable 3-tap [0.25, 0.5, 0.25] Gaussian field smoother over a w*h Float32Array.
 * Eliminates blocky tile stair-stepping along shorelines and cliffs.
 */
export function blurScalarField(src, w, h, passes = 2) {
  let a = src.slice();
  const b = new Float32Array(w * h);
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
}

/** Bilinear sampler over a tile-centered scalar field of size w*h. */
export function sampleBilinearField(arr, w, h, x, y) {
  if (!arr || !(w >= 1) || !(h >= 1)) return 0;
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const cx = Math.max(0, Math.min(Math.max(0, w - 1.001), sx - 0.5));
  const cy = Math.max(0, Math.min(Math.max(0, h - 1.001), sy - 0.5));
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = clamp01(cx - x0), fy = clamp01(cy - y0);
  const i00 = arr[y0 * w + x0], i10 = arr[y0 * w + x1];
  const i01 = arr[y1 * w + x0], i11 = arr[y1 * w + x1];
  return i00 + (i10 - i00) * fx + (i01 - i00) * fy + (i00 - i10 - i01 + i11) * fx * fy;
}

/** Bilinear height sampler over a sub-tile heightfield Float32Array (gw x gh at spacing `step`). */
export function sampleHeightGrid(heights, gw, gh, step, w, h, x, y) {
  if (!heights || !(gw >= 1) || !(gh >= 1) || !(step > 0)) return 0;
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const maxX = Math.min(Number.isFinite(w) ? w : (gw - 1) * step, (gw - 1) * step);
  const maxY = Math.min(Number.isFinite(h) ? h : (gh - 1) * step, (gh - 1) * step);
  const cx = Math.max(0, Math.min(maxX, sx));
  const cy = Math.max(0, Math.min(maxY, sy));
  const fx = cx / step, fy = cy / step;
  const x0 = Math.max(0, Math.min(gw - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(gh - 1, Math.floor(fy)));
  const x1 = Math.min(gw - 1, x0 + 1);
  const y1 = Math.min(gh - 1, y0 + 1);
  const tx = clamp01(fx - x0), ty = clamp01(fy - y0);
  const h00 = heights[y0 * gw + x0], h10 = heights[y0 * gw + x1];
  const h01 = heights[y1 * gw + x0], h11 = heights[y1 * gw + x1];
  return h00 + (h10 - h00) * tx + (h01 - h00) * ty + (h00 - h10 - h01 + h11) * tx * ty;
}

/**
 * Generates a tileable tangent-space Normal Texture from a square height Float32Array.
 * Safe in headless Node environments (falls back to THREE.DataTexture when `document` or 2D canvas context is absent).
 */
export function buildNormalTextureFromHeight(THREE, heightBuf, size, strength = 2.6, anisotropy = 4) {
  const rgba = new Uint8Array(size * size * 4);
  const at = (x, y) => heightBuf[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      rgba[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      rgba[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      rgba[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      rgba[i + 3] = 255;
    }
  }
  const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (cv) cv.width = cv.height = size;
  const ctx = cv?.getContext?.('2d') || null;
  if (!ctx) {
    const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }
  const img = ctx.createImageData(size, size);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}
