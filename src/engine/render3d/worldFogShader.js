// L2 Reusable 3D Render Toolkit — GPU World-Space Fog-of-War Texture & Material Shader Hook
// Zero game-specific literals or imports; depends strictly on vendor Three.js.

import * as THREE from '../../../vendor/three.module.min.js';

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

export function createWorldFog(world, { scale = 2, resolveFogGrid = null } = {}) {
  const fw = world.w * scale;
  const fh = world.h * scale;
  const tmpA = new Float32Array(world.w * world.h);
  const tmpB = new Float32Array(world.w * world.h);

  let cv = null;
  let ctx = null;
  let img = null;
  let tex = null;

  if (typeof document !== 'undefined') {
    cv = document.createElement('canvas');
    cv.width = fw;
    cv.height = fh;
    ctx = cv.getContext?.('2d') || null;
  }
  if (ctx) {
    img = ctx.createImageData(fw, fh);
    tex = new THREE.CanvasTexture(cv);
  } else {
    img = { data: new Uint8Array(fw * fh * 4) };
    tex = new THREE.DataTexture(img.data, fw, fh);
  }
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;

  const uniforms = {
    uFogMap: { value: tex },
    uFogWorldSize: { value: new THREE.Vector2(world.w, world.h) },
    uFogTime: { value: 0 },
  };
  const state = { cv, ctx, img, tmpA, tmpB, scale, fw, fh, tex, uniforms, lastVersion: -1, resolveFogGrid };
  updateWorldFog(state, world);
  return state;
}

export function updateWorldFog(fog, world, { resolveFogGrid = fog.resolveFogGrid } = {}) {
  const w = world.w;
  const h = world.h;
  const { tmpA, tmpB, img, ctx, fw, fh, scale } = fog;
  const resolved = typeof resolveFogGrid === 'function'
    ? resolveFogGrid(world)
    : { grid: world.fog, fullReveal: !!world.noFog };
  const srcFog = resolved?.grid || world.fog;
  const fullReveal = !!resolved?.fullReveal;

  for (let i = 0; i < w * h; i++) {
    tmpA[i] = fullReveal ? 1.0 : (srcFog ? srcFog[i] * 0.5 : 1.0);
  }

  // 1-pass separable 3×3 Gaussian blur for smooth non-blocky fog edges
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : 0;
      const r = x + 1 < w ? x + 1 : w - 1;
      tmpB[row + x] = tmpA[row + l] * 0.22 + tmpA[row + x] * 0.56 + tmpA[row + r] * 0.22;
    }
  }
  for (let y = 0; y < h; y++) {
    const u = (y > 0 ? y - 1 : 0) * w;
    const m = y * w;
    const d = (y + 1 < h ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      tmpA[m + x] = tmpB[u + x] * 0.22 + tmpB[m + x] * 0.56 + tmpB[d + x] * 0.22;
    }
  }

  // Bilinear upsample into fog texture (R=smooth visibility 0..1, G=explored, B=live visible)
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
      const v00 = tmpA[y0 * w + x0];
      const v10 = tmpA[y0 * w + x1];
      const v01 = tmpA[y1 * w + x0];
      const v11 = tmpA[y1 * w + x1];
      const smoothVis = v00 + (v10 - v00) * tx + (v01 - v00) * ty + (v00 - v10 - v01 + v11) * tx * ty;
      const raw = srcFog ? srcFog[ty0 * w + Math.max(0, Math.min(w - 1, Math.floor((px + 0.5) / scale)))] : 2;
      const idx = (py * fw + px) * 4;
      data[idx] = Math.round(clamp01(smoothVis) * 255);
      data[idx + 1] = raw >= 1 ? 255 : 0;
      data[idx + 2] = raw >= 2 ? 255 : 0;
      data[idx + 3] = 255;
    }
  }
  if (ctx) ctx.putImageData(img, 0, 0);
  fog.tex.needsUpdate = true;
  fog.lastVersion = world.fogVersion ?? fog.lastVersion;
}

export function disposeWorldFog(fog) {
  if (!fog) return;
  fog.tex?.dispose?.();
  fog.tex = null;
}

/**
 * Inject world-space Fog-of-War shading (plus optional foliage wind & instanced alpha) into any Three.js material.
 */
export function applyWorldFog(material, fogUniforms, options = {}) {
  const {
    terrain = false,
    hideUnexplored = true,
    wind = 0,
    windBase = -0.10,
    instanceAlpha = false,
    darkShade = [0.009, 0.017, 0.030],
    frontierColor = [0.025, 0.095, 0.14],
  } = options;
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
        float outDist = max(
          max(-vFowWorldPos.x, vFowWorldPos.x - uFogWorldSize.x),
          max(-vFowWorldPos.z, vFowWorldPos.z - uFogWorldSize.y)
        );
        float outFade = smoothstep(0.0, 10.0, outDist);
        float effVis = mix(fowVis, 0.22, outFade);
        float explored = smoothstep(0.06, 0.44, effVis);
        float live = smoothstep(0.56, 0.90, effVis);
        vec3 darkShade = vec3(${darkShade[0].toFixed(3)}, ${darkShade[1].toFixed(3)}, ${darkShade[2].toFixed(3)});
        float shadeMul = mix(${hideUnexplored ? '0.06' : '0.13'}, mix(0.46, 1.0, live), explored);
        vec3 coolTint = mix(vec3(0.72, 0.84, 1.02), vec3(1.0), live);
        gl_FragColor.rgb = mix(darkShade, gl_FragColor.rgb * coolTint, shadeMul);
        ${terrain ? `
        float frontier = smoothstep(0.54, 0.72, fowVis) * (1.0 - smoothstep(0.72, 0.90, fowVis)) * (1.0 - outFade);
        gl_FragColor.rgb += vec3(${frontierColor[0].toFixed(3)}, ${frontierColor[1].toFixed(3)}, ${frontierColor[2].toFixed(3)}) * frontier * 0.32;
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
