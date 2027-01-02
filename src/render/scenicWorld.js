// 自然生态、时间光线、天气雷电、3D 飞瀑、丁达尔景光与活态动植物/人物系统
// 纯渲染装饰层：严守战争迷雾、暂停完全冻结、换局完整回收 GPU 资源、零外部 CDN 依赖。

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { getBiome, hash2, applyWorldFog } from './terrain.js';
import { makeDeer, makeSwan, makeCrew, makeSnowPine, makeWillow } from './models.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { isEn } from '../i18n/i18n.js';
import { WildlifeActor, BaseCrewActor } from './livingActors.js';
import { optimizeStaticMeshes } from '../engine/render3d/meshOptimizer.js';

export const TIME_PRESETS = {
  dawn: {
    id: 'dawn', label: '晨光',
    sunOffset: [28, 16, 16], sunColor: 0xffcfa0, sunMul: 0.96,
    hemiSky: 0x9ec6eb, hemiGround: 0x382b24, hemiMul: 0.98,
    rimColor: 0x8cd8ff, rimMul: 1.05,
    skyZenith: [0.09, 0.21, 0.42], skyHorizon: [0.68, 0.56, 0.48], skyGround: [0.06, 0.07, 0.08],
    fogTint: 0x8ca2b4, fogMul: 1.15,
    beamColor: 0xffe0a8, beamAlpha: 0.14, headlightAlpha: 0.30, fireflies: false,
  },
  day: {
    id: 'day', label: '晴昼',
    sunOffset: [25, 24, 14], sunColor: 0xfff0d6, sunMul: 1.04,
    hemiSky: 0xa4cef0, hemiGround: 0x2d3224, hemiMul: 1.0,
    rimColor: 0x7ac6ff, rimMul: 1.0,
    skyZenith: null, skyHorizon: null, skyGround: null,
    fogTint: null, fogMul: 1.0,
    beamColor: 0xfff0c8, beamAlpha: 0.09, headlightAlpha: 0.22, fireflies: false,
  },
  dusk: {
    id: 'dusk', label: '暮色',
    sunOffset: [-26, 12, 18], sunColor: 0xff9244, sunMul: 1.24,
    hemiSky: 0x5c74b8, hemiGround: 0x241822, hemiMul: 0.78,
    rimColor: 0x7cb8ff, rimMul: 1.38,
    skyZenith: [0.06, 0.10, 0.26], skyHorizon: [0.76, 0.38, 0.24], skyGround: [0.05, 0.04, 0.07],
    fogTint: 0x4f3e56, fogMul: 1.08,
    beamColor: 0xffa65e, beamAlpha: 0.18, headlightAlpha: 0.40, fireflies: true,
  },
  night: {
    id: 'night', label: '夜战',
    sunOffset: [-20, 22, -16], sunColor: 0x9ac4f8, sunMul: 0.56,
    hemiSky: 0x4c70a4, hemiGround: 0x162230, hemiMul: 1.05,
    rimColor: 0x6ac4ff, rimMul: 1.65,
    skyZenith: [0.018, 0.038, 0.095], skyHorizon: [0.085, 0.14, 0.25], skyGround: [0.014, 0.022, 0.034],
    fogTint: 0x1e3048, fogMul: 1.18,
    beamColor: 0x86c2ff, beamAlpha: 0.08, headlightAlpha: 0.64, fireflies: true,
  },
};

export const WEATHER_PRESETS = {
  clear: { id: 'clear', label: '晴朗', fogMul: 1.0, sunMul: 1.0, rainWet: 0.0, snowCover: 0.0 },
  mist:  { id: 'mist',  label: '晨雾', fogMul: 1.42, sunMul: 0.92, rainWet: 0.15, snowCover: 0.0 },
  rain:  { id: 'rain',  label: '雷雨', fogMul: 1.55, sunMul: 0.64, rainWet: 1.0, snowCover: 0.0 },
  snow:  { id: 'snow',  label: '飘雪', fogMul: 1.35, sunMul: 0.86, rainWet: 0.0, snowCover: 0.82 },
};

// 3D 动态飞流瀑布着色器（高速倾泻水帘 + 顶缘亮沫 + 底端白雾 + 世界迷雾严格同步）
function makeWaterfallMaterial(fogUniforms) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uLightMul: { value: new THREE.Color(0.92, 0.96, 1.0) },
      uFogMap: { value: null },
      uFogWorldSize: fogUniforms.uFogWorldSize,
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vWp;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uLightMul;
      uniform sampler2D uFogMap;
      uniform vec2 uFogWorldSize;
      varying vec2 vUv;
      varying vec3 vWp;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
      }

      void main() {
        // 向下奔腾双层半透明水流丝带（随天时受光着色，杜绝黄昏/夜晚自发光过曝成奶白条）
        float n1 = noise(vec2(vUv.x * 11.0, vUv.y * 4.5 + uTime * 3.4));
        float n2 = noise(vec2(vUv.x * 22.0 + 3.1, vUv.y * 7.5 + uTime * 5.2));
        float streak = smoothstep(0.32, 0.88, n1 * 0.62 + n2 * 0.38);
        float edgeFade = smoothstep(0.0, 0.20, vUv.x) * smoothstep(1.0, 0.80, vUv.x);
        float topCrest = smoothstep(0.78, 1.0, vUv.y) * 0.52;
        float botSplash = (1.0 - smoothstep(0.0, 0.24, vUv.y)) * 0.62;

        vec3 aqua = vec3(0.15, 0.42, 0.54);
        vec3 foam = vec3(0.68, 0.78, 0.84);
        vec3 col = mix(aqua, foam, clamp(streak * 0.72 + topCrest + botSplash, 0.0, 1.0)) * uLightMul;
        float alpha = edgeFade * clamp(0.46 + streak * 0.30 + topCrest * 0.22 + botSplash * 0.20, 0.0, 0.76);

        vec2 fowUv = clamp(vWp.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        float vis = texture2D(uFogMap, fowUv).r;
        float explored = smoothstep(0.06, 0.44, vis);
        float live = smoothstep(0.56, 0.90, vis);
        col = mix(vec3(0.009, 0.017, 0.030), col * mix(vec3(0.72, 0.84, 1.02), vec3(1.0), live), mix(0.06, mix(0.46, 1.0, live), explored));
        gl_FragColor = vec4(col, alpha * smoothstep(0.04, 0.22, vis));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // V71: 构造后再共享 uFogMap 引用，避免 ShaderMaterial/UniformsUtils.clone 复制 Texture 导致 WebGLTextures usedTimes>1 永不释放
  mat.uniforms.uFogMap = fogUniforms.uFogMap;
  return mat;
}

// 瀑底翻滚浪花环着色器
function makePlungePoolMaterial(fogUniforms) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uLightMul: { value: new THREE.Color(0.92, 0.96, 1.0) },
      uFogMap: { value: null },
      uFogWorldSize: fogUniforms.uFogWorldSize,
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vWp;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uLightMul;
      uniform sampler2D uFogMap;
      uniform vec2 uFogWorldSize;
      varying vec2 vUv;
      varying vec3 vWp;
      void main() {
        vec2 d = (vUv - 0.5) * 2.0;
        float r = length(d);
        if (r > 1.0) discard;
        float ang = atan(d.y, d.x);
        float waves = 0.5 + 0.5 * sin(r * 18.0 - uTime * 5.2 + sin(ang * 5.0) * 0.9);
        float core = 1.0 - smoothstep(0.0, 0.50, r);
        float ring = smoothstep(0.45, 0.88, waves) * (1.0 - smoothstep(0.25, 0.96, r));
        float alpha = clamp((core * 0.68 + ring * 0.52) * (1.0 - smoothstep(0.72, 1.0, r)), 0.0, 0.72);
        vec3 col = mix(vec3(0.32, 0.54, 0.64), vec3(0.72, 0.80, 0.86), core * 0.75 + ring * 0.35) * uLightMul;
        vec2 fowUv = clamp(vWp.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        float vis = texture2D(uFogMap, fowUv).r;
        float explored = smoothstep(0.06, 0.44, vis);
        float live = smoothstep(0.56, 0.90, vis);
        col = mix(vec3(0.009, 0.017, 0.030), col, mix(0.08, mix(0.48, 1.0, live), explored));
        gl_FragColor = vec4(col, alpha * smoothstep(0.05, 0.25, vis));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.uniforms.uFogMap = fogUniforms.uFogMap;
  return mat;
}

// 丁达尔斜射景光着色器（柔和体积光束，零硬边，不干扰战场清晰度）
function makeSunbeamMaterial(fogUniforms) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xffe0a8) },
      uOpacity: { value: 0.13 },
      uFogMap: { value: null },
      uFogWorldSize: fogUniforms.uFogWorldSize,
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vWp;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpacity;
      uniform vec3 uColor;
      uniform sampler2D uFogMap;
      uniform vec2 uFogWorldSize;
      varying vec2 vUv;
      varying vec3 vWp;
      void main() {
        float hFade = sin(vUv.x * 3.14159);
        hFade = pow(max(0.0, hFade), 1.6);
        float vFade = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
        float shafts = 0.62 + 0.38 * sin(vUv.x * 16.0 + uTime * 0.35) * cos(vUv.x * 9.0 - uTime * 0.2);
        vec2 fowUv = clamp(vWp.xz / uFogWorldSize, vec2(0.002), vec2(0.998));
        float vis = smoothstep(0.20, 0.80, texture2D(uFogMap, fowUv).r);
        float a = hFade * vFade * shafts * uOpacity * vis;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.uniforms.uFogMap = fogUniforms.uFogMap;
  return mat;
}

export class ScenicWorld {
  constructor(renderer) {
    this.r = renderer;
    this.group = new THREE.Group();
    this.r.scene.add(this.group);
    this.tod = 'day';
    this.weather = 'clear';
    this.userPinnedTod = false;
    this.userPinnedWeather = false;
    this.waterfalls = [];
    this.sunbeams = [];
    this.deer = [];
    this.swans = [];
    this.crew = [];
    this.rainLines = null;
    this.rainDrops = [];
    this.lightningBolt = null;
    this.lightningLight = null;
    this.lightningFlash = 0;
    this.lightningCd = 3.5;
    this.weatherFxT = 0;
    this.moteFxT = 0;
    this.waterfallFxT = 0;
    this.envUniforms = null;
  }

  // 统一自然呼吸风场：全图烟雾、尾气、落叶花粉、林火与水雾同向阵风律动
  getWind(animTime = 0) {
    const gust = 0.72 + 0.38 * Math.sin(animTime * 0.42) + 0.18 * Math.sin(animTime * 1.15 + 1.3);
    const angle = 0.28 + Math.sin(animTime * 0.19) * 0.18;
    const base = this.weather === 'rain' ? 1.55 : this.weather === 'snow' ? 1.25 : 0.82;
    const strength = base * gust;
    return { x: Math.cos(angle) * strength, z: Math.sin(angle) * strength, strength };
  }

  disposeGroup() {
    while (this.group.children.length) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      ch.traverse(o => {
        if (o.isMesh || o.isLine || o.isLineSegments) {
          if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
          for (const m of mats) {
            if (!m) continue;
            if (m.map && !m.map.userData?.shared) m.map.dispose();
            if (!m.userData?.shared) m.dispose();
          }
        }
      });
    }
    this.waterfalls.length = 0;
    this.iceFloes = [];
    this.sunbeams.length = 0;
    this.deer.length = 0;
    this.swans.length = 0;
    this.crew.length = 0;
    this.rainLines = null;
    this.rainDrops.length = 0;
    this.lightningBolt = null;
    this.lightningLight = null;
  }

  dispose() {
    this.disposeGroup();
    if (this.group) this.r?.scene?.remove?.(this.group);
    this.world = null;
    this.field = null;
    this.fogUniforms = null;
    this.envUniforms = null;
  }

  rebuild(world, field, fogUniforms, envUniforms) {
    this.disposeGroup();
    this.world = world;
    this.field = field;
    this.fogUniforms = fogUniforms;
    this.envUniforms = envUniforms;
    const biome = getBiome(world.mapType);
    if (!this.userPinnedTod) this.tod = biome.defaultTod || 'day';
    if (!this.userPinnedWeather) this.weather = biome.defaultWeather || 'clear';

    this.buildWaterfalls();
    this.buildIceFloes();
    if (!this.r.lowfx) this.buildSunbeams();
    this.buildWeatherRig();
    this.buildActors();
    this.applyEnvironment();
  }

  setTimeOfDay(tod, pinned = true) {
    if (!TIME_PRESETS[tod]) return;
    this.tod = tod;
    if (pinned) this.userPinnedTod = true;
    this.applyEnvironment();
  }

  setWeather(weather, pinned = true) {
    if (!WEATHER_PRESETS[weather]) return;
    this.weather = weather;
    if (pinned) this.userPinnedWeather = true;
    this.applyEnvironment();
  }

  // 实时同步时段光影、天空穹顶、雾效、地表积雪/雨湿、景光光柱与车灯亮度
  applyEnvironment() {
    const r = this.r;
    const w = this.world;
    if (!w) return;
    const biome = getBiome(w.mapType);
    const tp = TIME_PRESETS[this.tod] || TIME_PRESETS.day;
    const wp = WEATHER_PRESETS[this.weather] || WEATHER_PRESETS.clear;

    // 同步地形着色器雪线与雨湿 uniform（保留极地等低雪线生态不被雪天上推）
    if (this.envUniforms) {
      const baseSnowLine = biome.snowLine ?? 1.35;
      this.envUniforms.uSnowLine.value = this.weather === 'snow' ? Math.min(baseSnowLine, 0.35) : baseSnowLine;
      this.envUniforms.uSnowCover.value = wp.snowCover;
      this.envUniforms.uRainWet.value = wp.rainWet;
    }

    // 同步太阳/半球/轮廓光
    if (r.sun) {
      const sunCol = new THREE.Color(this.tod === 'day' ? biome.sunColor : tp.sunColor);
      if (this.weather === 'rain') sunCol.lerp(new THREE.Color(0x9bb2c8), 0.45);
      r.sun.color.copy(sunCol);
      r.sun.intensity = biome.sunIntensity * tp.sunMul * wp.sunMul;
      r._sunOffset = tp.sunOffset;
    }
    if (r.hemi) {
      r.hemi.color.setHex(this.tod === 'day' ? biome.hemiSky : tp.hemiSky);
      r.hemi.groundColor.setHex(this.tod === 'day' ? biome.hemiGround : tp.hemiGround);
      r.hemi.intensity = biome.hemiIntensity * tp.hemiMul * (this.weather === 'rain' ? 0.85 : 1.0);
    }
    if (r.rim) {
      r.rim.color.setHex(tp.rimColor);
      r.rim.intensity = (w.mapType === 'maze' ? 0.85 : 0.72) * tp.rimMul;
    }
    if (r.scene?.fog) {
      const fogCol = new THREE.Color(tp.fogTint ?? biome.fogColor);
      if (this.weather === 'rain') fogCol.lerp(new THREE.Color(0x283645), 0.55);
      else if (this.weather === 'snow') fogCol.lerp(new THREE.Color(0x889eb2), 0.48);
      else if (this.weather === 'mist') fogCol.lerp(new THREE.Color(0x9ab8c8), 0.38);
      r.scene.fog.color.copy(fogCol);
      this._baseFogDensity = biome.fogDensity * tp.fogMul * wp.fogMul;
      r.scene.fog.density = this._baseFogDensity * ((w.blizzardTicks || 0) > 0 ? 1.38 : 1);
    }
    if (r.skyMat) {
      r.skyMat.uniforms.uZenith.value.set(...(tp.skyZenith ?? biome.skyZenith));
      r.skyMat.uniforms.uHorizon.value.set(...(tp.skyHorizon ?? biome.skyHorizon));
      r.skyMat.uniforms.uGround.value.set(...(tp.skyGround ?? biome.skyGround));
      if (this.weather === 'rain') {
        r.skyMat.uniforms.uHorizon.value.multiplyScalar(0.58);
        r.skyMat.uniforms.uZenith.value.multiplyScalar(0.55);
      }
    }
    // 同步动态四时段 HDR PMREM 环境反射贴图（金属装甲实时映出黄昏晚霞/极夜月辉）
    r.updateEnvironmentForTod?.(this.tod);
    // 同步动态水面菲涅尔天光反射与斜阳碎金高光
    if (r.waterMat?.uniforms?.uSkyReflect) {
      const wEnv = ({
        day:   { sky: [0.42, 0.66, 0.88], glint: [1.0, 0.92, 0.76] },
        dawn:  { sky: [0.82, 0.56, 0.48], glint: [1.15, 0.78, 0.52] },
        dusk:  { sky: [0.86, 0.42, 0.28], glint: [1.35, 0.68, 0.30] },
        night: { sky: [0.14, 0.26, 0.46], glint: [0.58, 0.78, 1.05] },
      })[this.tod] || { sky: [0.42, 0.66, 0.88], glint: [1.0, 0.92, 0.76] };
      const rMul = this.weather === 'rain' ? 0.55 : 1.0;
      r.waterMat.uniforms.uSkyReflect.value.set(wEnv.sky[0] * rMul, wEnv.sky[1] * rMul, wEnv.sky[2] * rMul);
      r.waterMat.uniforms.uSunGlint.value.set(wEnv.glint[0] * rMul, wEnv.glint[1] * rMul, wEnv.glint[2] * rMul);
      const so = tp.sunOffset || [25, 24, 14];
      r.waterMat.uniforms.uSunDir.value.set(so[0], so[1], so[2]).normalize();
    }
    // 瀑布与瀑底水潭着色器随天时天气受光着色（杜绝夜晚/黄昏水帘过曝发光）
    const wfTint = ({
      day: [0.94, 0.98, 1.02],
      dawn: [0.90, 0.76, 0.72],
      dusk: [0.76, 0.58, 0.54],
      night: [0.42, 0.56, 0.78],
    })[this.tod] || [0.94, 0.98, 1.02];
    const rainDim = this.weather === 'rain' ? 0.78 : 1.0;
    for (const wf of this.waterfalls) {
      wf.fallMat?.uniforms?.uLightMul?.value?.set(wfTint[0] * rainDim, wfTint[1] * rainDim, wfTint[2] * rainDim);
      wf.poolMat?.uniforms?.uLightMul?.value?.set(wfTint[0] * rainDim, wfTint[1] * rainDim, wfTint[2] * rainDim);
    }
    // 丁达尔景光随天时天气平滑调整
    const beamOpacity = this.weather === 'rain' ? 0.0 : tp.beamAlpha * (this.weather === 'mist' ? 1.35 : 1.0);
    for (const sb of this.sunbeams) {
      sb.mesh.visible = beamOpacity > 0.01;
      sb.mat.uniforms.uColor.value.setHex(tp.beamColor);
      sb.mat.uniforms.uOpacity.value = beamOpacity;
    }
    // 雨丝显隐
    if (this.rainLines) this.rainLines.visible = this.weather === 'rain';
    // 更新所有已存在载具的车灯亮度（暮色/夜战/雷雨自动加亮探照灯！）
    const hlAlpha = Math.min(0.68, tp.headlightAlpha + (this.weather === 'rain' ? 0.14 : 0));
    r._headlightAlpha = hlAlpha;
    if (r._headlightBatchMat) r._headlightBatchMat.opacity = hlAlpha;
    for (const rec of r.meshMap?.values() ?? []) {
      if (rec.headlight?.material) rec.headlight.material.opacity = hlAlpha;
    }
    // V65 同步地形/天气扬尘与建造烟尘色板（暴雨溅起湿泥雾、极地雪原踢起雪雾、废墟都市扬起水泥灰尘）
    if (r.particles?.setDustPalette) {
      if (this.weather === 'rain') r.particles.setDustPalette(0x6b7c8a, 0x3b4854, 0.26);
      else if (this.weather === 'snow' || w.mapType === 'arctic') r.particles.setDustPalette(0xdff2ff, 0x9ac2dc, 0.30);
      else if (w.mapType === 'urban') r.particles.setDustPalette(0x7c828d, 0x484d56, 0.26);
      else if (w.mapType === 'maze') r.particles.setDustPalette(0x6e594b, 0x3e322a, 0.26);
      else r.particles.setDustPalette(0x766a58, 0x453e33, 0.24);
    }
  }

  // ---------- 3D 动态飞流瀑布（河谷/湖畔峭壁崖台 + 奔腾水帘着色器 + 翻滚瀑底浪花） ----------
  buildWaterfalls() {
    const w = this.world;
    if (!this.fogUniforms) return;
    const spots = [];
    if (w.mapType === 'river') {
      // 在河谷北岸找两处避开桥梁与建筑的自然景观崖位（西桥东侧 + 东桥西侧）
      const candidates = [
        { x: (w.bridges?.[0]?.x ?? 20.5) + 10.5, z: 43.2, faceZ: 1 },
        { x: (w.bridges?.[1]?.x ?? 74.5) - 10.5, z: 43.2, faceZ: 1 },
      ];
      for (const c of candidates) {
        const tx = Math.floor(c.x), ty = Math.floor(c.z);
        if (w.inBounds(tx, ty) && w.bgrid[w.idx(tx, ty)] === -1 && w.tileAt(tx, ty + 2) === T.WATER) {
          spots.push(c);
        }
      }
    } else if (w.mapType === 'standard' || w.mapType === 'plains' || w.mapType === 'arctic') {
      // 在非河谷图寻找湖泊北岸一处可建瀑布崖景的水岸
      for (let ty = 22; ty < 72 && !spots.length; ty += 2) {
        for (let tx = 22; tx < 72 && !spots.length; tx += 2) {
          if (w.tileAt(tx, ty) !== T.WATER && w.tileAt(tx, ty + 1) === T.WATER && w.tileAt(tx, ty + 2) === T.WATER
            && w.tileAt(tx - 1, ty + 1) === T.WATER && w.tileAt(tx + 1, ty + 1) === T.WATER
            && w.bgrid[w.idx(tx, ty)] === -1 && w.bgrid[w.idx(tx, ty - 1)] === -1) {
            spots.push({ x: tx + 0.5, z: ty + 0.2, faceZ: 1 });
          }
        }
      }
    }
    if (!spots.length) return;

    const fallMat = makeWaterfallMaterial(this.fogUniforms);
    const poolMat = makePlungePoolMaterial(this.fogUniforms);
    const cliffMat = new THREE.MeshStandardMaterial({
      color: w.mapType === 'arctic' ? 0x5c7b96 : 0x3b4448,
      roughness: w.mapType === 'arctic' ? 0.72 : 0.90,
      metalness: w.mapType === 'arctic' ? 0.12 : 0.08,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x2c4e32, roughness: 0.94, metalness: 0.02, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xd8e8f4, roughness: 0.72, metalness: 0.04, flatShading: true });
    if (this.fogUniforms) {
      applyWorldFog(cliffMat, this.fogUniforms);
      applyWorldFog(mossMat, this.fogUniforms);
      applyWorldFog(snowMat, this.fogUniforms);
    }

    for (const s of spots) {
      const g = new THREE.Group();
      g.position.set(s.x, 0, s.z);

      // 多层阶梯峭壁瀑布崖台（主崖后收让出正面垂直跌水崖壁，顶部盖雪与苍苔，水帘完全清晰外露）
      const cliffMain = new THREE.Mesh(new THREE.DodecahedronGeometry(1.65, 0), cliffMat);
      cliffMain.scale.set(1.55, 1.32, 0.62);
      cliffMain.position.set(0, 1.12, -1.05);
      cliffMain.castShadow = true; cliffMain.receiveShadow = true;
      const sideL = new THREE.Mesh(new THREE.DodecahedronGeometry(1.12, 0), cliffMat);
      sideL.scale.set(0.95, 1.28, 0.78);
      sideL.position.set(-1.68, 0.88, -0.42);
      sideL.castShadow = true;
      const sideR = new THREE.Mesh(new THREE.DodecahedronGeometry(1.06, 0), cliffMat);
      sideR.scale.set(0.92, 1.18, 0.75);
      sideR.position.set(1.64, 0.82, -0.38);
      sideR.castShadow = true;
      const mossCap = new THREE.Mesh(new THREE.DodecahedronGeometry(1.18, 0), w.mapType === 'arctic' ? snowMat : mossMat);
      mossCap.scale.set(1.52, 0.28, 0.68);
      mossCap.position.set(0, 2.28, -1.05);
      // 崖顶汇水泉口（明亮清澈水流涌出崖沿）
      const topPool = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.9), poolMat);
      topPool.rotation.x = -Math.PI / 2;
      topPool.position.set(0, 2.38, -0.38);
      topPool.renderOrder = 4;
      g.add(cliffMain, sideL, sideR, mossCap, topPool);
      if (w.mapType === 'river' || w.mapType === 'arctic') {
        const snowPeak = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), snowMat);
        snowPeak.scale.set(1.48, 0.42, 0.65);
        snowPeak.position.set(-0.35, 2.62, -1.28);
        const snowSide = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), snowMat);
        snowSide.scale.set(1.15, 0.35, 0.62);
        snowSide.position.set(1.18, 2.36, -1.08);
        g.add(snowPeak, snowSide);
        // 崖顶积雪寒松清晰矗立于雪峰两侧 + 瀑畔垂柳拂水（先 L2 顶点色合批再绑定世界战争迷雾着色器）
        const fogTree = tree => {
          if (!tree) return tree;
          optimizeStaticMeshes(tree);
          if (!this.fogUniforms) return tree;
          tree.traverse(m => {
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
            for (const mat of mats) if (mat) applyWorldFog(mat, this.fogUniforms);
          });
          return tree;
        };
        const sp1 = fogTree(makeSnowPine()); sp1.position.set(-1.65, 1.85, -0.78); sp1.scale.setScalar(1.38);
        const sp2 = fogTree(makeSnowPine()); sp2.position.set(1.55, 1.75, -0.82); sp2.scale.setScalar(1.26);
        const sp3 = fogTree(makeSnowPine()); sp3.position.set(-0.85, 2.48, -1.42); sp3.scale.setScalar(1.15);
        g.add(sp1, sp2, sp3);
        if (w.mapType !== 'arctic') {
          const wil = fogTree(makeWillow()); wil.position.set(2.55, 0.02, 0.12); wil.scale.setScalar(1.45);
          g.add(wil);
        }
      }

      // 主飞流弯曲水帘 + 外层轻纱飞沫幕（完整悬垂于峭壁正前方，从 y=2.36 直落 y=-0.20 河面！）
      const buildCurtain = (width, zPush) => {
        const sheetGeo = new THREE.PlaneGeometry(width, 2.66, 8, 10);
        const posAttr = sheetGeo.attributes.position;
        for (let i = 0; i < posAttr.count; i++) {
          const py = posAttr.getY(i);
          const topK = (py + 1.33) / 2.66; // 0=水潭底 1=崖顶
          // 抛物线自然前倾弧面：从崖顶 z=-0.12 流畅倾泻至河面 z=+0.78
          const arcZ = (1 - topK * topK) * 0.92 + Math.sin(topK * Math.PI) * 0.18 + zPush;
          posAttr.setZ(i, arcZ);
        }
        sheetGeo.computeVertexNormals();
        const m = new THREE.Mesh(sheetGeo, fallMat);
        m.position.set(0, 1.08, -0.05);
        m.renderOrder = 5;
        return m;
      };
      const sheetMain = buildCurtain(2.05, 0.0);
      const sheetVeil = buildCurtain(1.55, 0.14);

      // 瀑底翻滚浪花水潭
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.9), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, -0.17, 1.05);
      pool.renderOrder = 3;

      g.add(sheetMain, sheetVeil, pool);
      optimizeStaticMeshes(g);
      this.group.add(g);
      this.waterfalls.push({ g, x: s.x, z: s.z + 1.05, fallMat, poolMat });
    }
  }

  // ---------- 极地冰湖自然碎裂浮冰（不规则折线冰排 + 伴生碎冰屑 + 半透明冰蓝浸水裙边，严禁规则正多边形！） ----------
  buildIceFloes() {
    const w = this.world;
    if (!w || w.mapType !== 'arctic') return;
    const edgeWater = [];
    for (let ty = 37; ty <= 59; ty++) {
      for (let tx = 37; tx <= 59; tx++) {
        if (w.tileAt(tx, ty) !== T.WATER) continue;
        // 挑靠近冰湖岸线 1–3 格处的水域，让自然碎裂冰排顺岸漂浮、湖心留出深邃开阔蓝水
        let landDist = 99;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (w.tileAt(tx + dx, ty + dy) !== T.WATER) {
              landDist = Math.min(landDist, Math.hypot(dx, dy));
            }
          }
        }
        if (landDist >= 1.4 && landDist <= 2.9) {
          edgeWater.push([tx + 0.5, ty + 0.5]);
        }
      }
    }
    if (!edgeWater.length) return;
    const topMat = new THREE.MeshStandardMaterial({
      color: 0xd4eaf9, roughness: 0.48, metalness: 0.06, flatShading: true,
    });
    const shelfMat = new THREE.MeshStandardMaterial({
      color: 0x4f92b8, roughness: 0.34, metalness: 0.12, transparent: true, opacity: 0.68, flatShading: true,
    });
    if (this.fogUniforms) {
      applyWorldFog(topMat, this.fogUniforms);
      applyWorldFog(shelfMat, this.fogUniforms);
    }
    const makeFracturedSlab = (seed, rx, rz, thick, ptsN = 9) => {
      const sh = new THREE.Shape();
      for (let k = 0; k < ptsN; k++) {
        const ang = (k / ptsN) * Math.PI * 2 + (hash2(seed, k, 13) - 0.5) * 0.28;
        const rMul = 0.52 + hash2(seed, k, 29) * 0.68;
        const px = Math.cos(ang) * rx * rMul;
        const py = Math.sin(ang) * rz * rMul;
        if (k === 0) sh.moveTo(px, py);
        else sh.lineTo(px, py);
      }
      sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.03, bevelSegments: 1 });
      geo.rotateX(-Math.PI / 2);
      return geo;
    };

    this.iceFloes = [];
    const chosen = [];
    for (let i = 0; i < edgeWater.length && chosen.length < 7; i++) {
      const [bx, bz] = edgeWater[(i * 7 + 3) % edgeWater.length];
      if (chosen.some(([cx, cz]) => Math.hypot(cx - bx, cz - bz) < 4.2)) continue;
      chosen.push([bx, bz]);
    }
    for (let i = 0; i < chosen.length; i++) {
      const [bx, bz] = chosen[i];
      const rx = 0.65 + hash2(i, 1, 71) * 0.75;
      const rz = 0.42 + hash2(i, 2, 71) * 0.52;
      const g = new THREE.Group();
      const shelf = new THREE.Mesh(makeFracturedSlab(i * 17 + 1, rx * 1.18, rz * 1.18, 0.05, 8), shelfMat);
      shelf.position.y = -0.04;
      const cap = new THREE.Mesh(makeFracturedSlab(i * 17 + 1, rx, rz, 0.065, 8), topMat);
      cap.position.y = -0.005;
      g.add(shelf, cap);
      // 伴生 2 块不规则碎冰屑（打破孤立几何块感）
      for (let s = 0; s < 2; s++) {
        const sAng = hash2(i, s, 91) * Math.PI * 2;
        const sDist = Math.max(rx, rz) * (0.95 + hash2(i, s, 103) * 0.65);
        const shard = new THREE.Mesh(makeFracturedSlab(i * 31 + s + 5, 0.16 + hash2(i, s, 41) * 0.22, 0.12 + hash2(i, s, 43) * 0.16, 0.045, 6), topMat);
        shard.position.set(Math.cos(sAng) * sDist, -0.01, Math.sin(sAng) * sDist);
        shard.rotation.y = hash2(i, s, 53) * 6.28;
        g.add(shard);
      }
      g.position.set(bx, -0.20, bz);
      g.rotation.y = hash2(i, 9, 61) * Math.PI * 2;
      this.group.add(g);
      this.iceFloes.push({ mesh: g, baseY: -0.20, phase: i * 1.17, rotBase: g.rotation.y });
    }
  }

  // ---------- 丁达尔斜射景光（Crepuscular God-Rays：流光穿林掠瀑，赏心悦目） ----------
  buildSunbeams() {
    if (!this.fogUniforms) return;
    const spots = [];
    for (const wf of this.waterfalls) spots.push({ x: wf.x, z: wf.z, w: 5.5, h: 16 });
    if (this.world.bridges) {
      for (const br of this.world.bridges) spots.push({ x: br.x + 2, z: 48, w: 6.2, h: 17 });
    }
    spots.push({ x: 48, z: 48, w: 7.0, h: 18 }, { x: 26, z: 66, w: 6.0, h: 16 }, { x: 68, z: 28, w: 6.0, h: 16 });
    for (const s of spots.slice(0, 6)) {
      const mat = makeSunbeamMaterial(this.fogUniforms);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      mesh.position.set(s.x, s.h * 0.42, s.z);
      mesh.rotation.y = 0.58;
      mesh.rotation.z = -0.34;
      mesh.renderOrder = 6;
      this.group.add(mesh);
      this.sunbeams.push({ mesh, mat });
    }
  }

  // ---------- 3D 风雨雨丝系统 + 3D 立体分叉天际雷电与爆闪光源 ----------
  buildWeatherRig() {
    const COUNT = this.r.lowfx ? 140 : 420;
    const pos = new Float32Array(COUNT * 6);
    this.rainDrops = [];
    for (let i = 0; i < COUNT; i++) {
      this.rainDrops.push({
        ox: (Math.random() - 0.5) * 34,
        oy: Math.random() * 14,
        oz: (Math.random() - 0.5) * 34,
        spd: 17 + Math.random() * 8,
        len: 0.78 + Math.random() * 0.48,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xc8e8ff, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.frustumCulled = false;
    this.rainLines.renderOrder = 12;
    this.rainLines.visible = this.weather === 'rain';
    this.group.add(this.rainLines);

    // 雷雨天顶闪电光源（仅雨天启用，移动端默认不常驻第 4 盏 DirectionalLight 节省片元光照循环）
    if (!this.r?._mobileOptimized) {
      this.lightningLight = new THREE.DirectionalLight(0xbce4ff, 0);
      this.lightningLight.position.set(12, 36, -12);
      this.group.add(this.lightningLight);
    } else {
      this.lightningLight = { intensity: 0, position: new THREE.Vector3(12, 36, -12) };
    }
    this.lightningBolt = new THREE.Group();
    this.lightningBolt.visible = false;
    this.group.add(this.lightningBolt);
  }

  clearLightningBolt() {
    if (!this.lightningBolt) return;
    while (this.lightningBolt.children.length) {
      const ch = this.lightningBolt.children[0];
      this.lightningBolt.remove(ch);
      ch.geometry?.dispose();
      ch.material?.dispose();
    }
  }

  triggerLightning(cx = null, cz = null) {
    const cam = this.r.viewCam || this.r.cam || { x: 48, y: 48 };
    const lx = cx ?? (cam.x + (Math.random() - 0.5) * 14);
    const lz = cz ?? (cam.y - 4 + (Math.random() - 0.5) * 12);
    const baseGy = this.field ? Math.max(0, this.field.heightAt(lx, lz) || 0) : 0;
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      pts.push(new THREE.Vector3(
        lx + (Math.random() - 0.5) * 2.4 * Math.sin(k * Math.PI),
        baseGy + 17.5 * (1 - k) + 0.1,
        lz + (Math.random() - 0.5) * 2.4 * Math.sin(k * Math.PI),
      ));
    }
    this.clearLightningBolt();
    const stretchSeg = (pA, pB, rad, color, baseO) => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(rad, rad, 1, 6, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: baseO, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      const mid = pA.clone().add(pB).multiplyScalar(0.5);
      m.position.copy(mid);
      m.scale.y = pA.distanceTo(pB);
      m.lookAt(pB);
      m.rotateX(Math.PI / 2);
      m.renderOrder = 13;
      m.userData.baseO = baseO;
      this.lightningBolt.add(m);
    };
    for (let i = 0; i < pts.length - 1; i++) {
      stretchSeg(pts[i], pts[i + 1], 0.065, 0xffffff, 0.98);
      stretchSeg(pts[i], pts[i + 1], 0.24, 0x62d4ff, 0.52);
    }
    // 两条撕裂天际的分叉雷枝
    for (const idx of [2, 5]) {
      let cur = pts[idx].clone();
      const ang = idx === 2 ? 0.55 : -2.35;
      for (let s = 0; s < 3; s++) {
        const nxt = new THREE.Vector3(
          cur.x + Math.cos(ang) * (1.2 + Math.random() * 0.7),
          Math.max(baseGy + 0.2, cur.y - (1.8 + Math.random() * 1.1)),
          cur.z + Math.sin(ang) * (1.2 + Math.random() * 0.7),
        );
        stretchSeg(cur, nxt, 0.036, 0xe8faff, 0.85);
        stretchSeg(cur, nxt, 0.13, 0x52c4ff, 0.42);
        cur = nxt;
      }
    }
    this.lightningBolt.visible = true;
    this.lightningFlash = 0.36;
    if (this.lightningLight) this.lightningLight.intensity = 6.8;
    // V197: 渲染层雷电仅负责视觉粒子、光照与空间雷声，严禁从 Math.random rAF 反向改写模拟层（雷暴磁暴超频已移至 sim/environment.js 确定性驱动）
    this.r.particles?.impact?.(lx, lz, 0xa8ecff, true);
    this.r.particles?.ring?.(lx, lz, 0.2, 2.2, 0x9ce8ff, 0.32);
    this.r?.livingActors?.dispatchEvent?.({ type: 'lightning', x: lx, z: lz, radius: 14 }, this.r.livingContext());
    this.pendingThunder = { x: lx, y: lz };
  }

  // ---------- 活态野生动物（林间梅花鹿群 + 河面游弋白天鹅）与基地地勤/桥头哨兵人物 ----------
  buildActors() {
    const w = this.world;
    const heightAt = (x, z) => this.field ? this.field.heightAt(x, z) : 0;
    const yards = [...w.entities.values()].filter(e => e.kind === 'building' && e.type === 'yard');

    // 1) 林间与草原梅花鹿群（3 组共 7~9 只，远离基地，非火山图）
    if (w.mapType !== 'maze') {
      let groups = 0;
      for (let ty = 12; ty < w.h - 12 && groups < 3; ty += 9) {
        for (let tx = 12; tx < w.w - 12 && groups < 3; tx += 11) {
          const idx = w.idx(tx, ty);
          if (w.tiles[idx] !== T.GRASS || w.bgrid[idx] !== -1) continue;
          if (yards.some(y => Math.hypot(y.x - tx, y.y - ty) < 15)) continue;
          if (w.bridges?.some(br => Math.abs(tx - br.x) < 5 && Math.abs(ty - 48) < 10)) continue;
          const h = hash2(tx, ty, 311);
          if (h < 0.72) continue;
          groups++;
          for (let m = 0; m < 3; m++) {
            const dx = tx + 0.5 + (m - 1) * 1.1, dz = ty + 0.5 + (m % 2) * 0.9;
            if (!w.inBounds(Math.floor(dx), Math.floor(dz)) || w.tileAt(Math.floor(dx), Math.floor(dz)) !== T.GRASS) continue;
            const mesh = optimizeStaticMeshes(makeDeer(m === 0));
            const sc = m === 0 ? 1.15 : 0.95;
            mesh.scale.setScalar(sc);
            mesh.position.set(dx, heightAt(dx, dz), dz);
            this.group.add(mesh);
            const rec = {
              mesh, x: dx, z: dz, homeX: dx, homeZ: dz, dir: h * 6.28 + m,
              speed: 0, stateT: 1 + m * 1.2, phase: m * 1.9 + groups,
            };
            this.deer.push(rec);
            this.r?.livingActors?.register(new WildlifeActor({ species: 'deer', x: dx, z: dz, ref: rec }));
          }
        }
      }
    }

    // 2) 河面与湖湾游弋白天鹅（优先河谷桥畔及湖泊中心）
    const waterPools = [];
    if (w.mapType === 'river') {
      const b0 = w.bridges?.[0]?.x ?? 20.5, b1 = w.bridges?.[1]?.x ?? 74.5;
      waterPools.push([b0 + 7.5, 48.2], [b0 - 7.5, 47.6], [48, 48], [b1 - 7.5, 48.4], [b1 + 7.5, 47.8]);
    } else {
      for (let ty = 18; ty < w.h - 18 && waterPools.length < 4; ty += 5) {
        for (let tx = 18; tx < w.w - 18 && waterPools.length < 4; tx += 5) {
          if (w.tileAt(tx, ty) === T.WATER && w.tileAt(tx + 1, ty) === T.WATER && w.tileAt(tx - 1, ty) === T.WATER) {
            waterPools.push([tx + 0.5, ty + 0.5]);
          }
        }
      }
    }
    for (let i = 0; i < waterPools.length; i++) {
      const [wx, wz] = waterPools[i];
      if (!w.inBounds(Math.floor(wx), Math.floor(wz)) || w.tileAt(Math.floor(wx), Math.floor(wz)) !== T.WATER) continue;
      const mesh = optimizeStaticMeshes(makeSwan());
      mesh.scale.setScalar(1.22);
      mesh.position.set(wx, -0.205, wz);
      this.group.add(mesh);
      const srec = { mesh, cx: wx, cz: wz, rx: 1.45, rz: 0.95, spd: 0.24 + (i % 3) * 0.06, phase: i * 1.7 };
      this.swans.push(srec);
      this.r?.livingActors?.register(new WildlifeActor({ species: 'swan', x: wx, z: wz, ref: srec }));
    }

    // 3) 基地地勤人物与河谷桥头哨兵（在停机坪与桥肩外侧慢步巡检、挥动荧光棒；支持高地基地）
    const addCrew = (x1, z1, x2, z2, role) => {
      if (!w.inBounds(Math.floor(x1), Math.floor(z1))) return;
      const t0 = w.tileAt(Math.floor(x1), Math.floor(z1));
      if (t0 !== T.GRASS && t0 !== T.HIGH) return;
      const mesh = optimizeStaticMeshes(makeCrew(role));
      mesh.scale.setScalar(1.38);
      mesh.position.set(x1, heightAt(x1, z1), z1);
      this.group.add(mesh);
      const crec = { mesh, x1, z1, x2, z2, t: Math.random(), dirSign: 1, spd: 0.14 + Math.random() * 0.06, phase: Math.random() * 6 };
      this.crew.push(crec);
      this.r?.livingActors?.register(new BaseCrewActor({ x: x1, z: z1, ref: crec }));
    };
    for (const y of yards) {
      addCrew(y.x - 2.2, y.y + 2.2, y.x + 1.8, y.y + 2.2, 'tech');
      addCrew(y.x + 2.3, y.y - 1.8, y.x + 2.3, y.y + 1.4, 'sentry');
    }
    if (w.bridges) {
      for (const br of w.bridges) {
        addCrew(br.x - br.width * 0.5 - 0.85, 39.2, br.x - br.width * 0.5 - 0.85, 40.6, 'sentry');
        addCrew(br.x + br.width * 0.5 + 0.85, 55.2, br.x + br.width * 0.5 + 0.85, 56.6, 'tech');
      }
    }
  }

  // PR #28 点击野生动物或基地地勤触发活态生态微故事交互
  pickActor(wx, wz) {
    const en = isEn();
    for (const d of this.deer) {
      if (d.mesh.visible && Math.hypot(d.x - wx, d.z - wz) < 1.35) {
        return {
          kind: 'deer', x: d.x, y: d.z,
          bark: en ? '🦌 Startled Forest Deer!' : '🦌 林间梅花鹿警觉抬头！',
          story: en
            ? '🦌 Valley Deer: These herds grazed these meadows long before the war arrived. Shellfire sends them fleeing deep into the woods.'
            : '🦌 河谷梅花鹿：在炮火降临前它们已在这片草甸栖息十年；一旦炮声响起便惊慌逃入林深处。',
        };
      }
    }
    for (const s of this.swans) {
      const a = s.angle ?? s.phase;
      const sx = s.cx + Math.cos(a) * s.rx, sz = s.cz + Math.sin(a * 0.5) * s.rz;
      if (s.mesh.visible && Math.hypot(sx - wx, sz - wz) < 1.45) {
        return {
          kind: 'swan', x: sx, y: sz,
          bark: en ? '🦢 River Swan glides away' : '🦢 白天鹅掠水泛起涟漪',
          story: en
            ? '🦢 River Swan: Calmly gliding across the river bend — until amphibious hovercrafts churn the water.'
            : '🦢 河湾白天鹅：悠然游弋在河谷碧波间，每逢气垫登陆艇或炮火临近便振翅避让。',
        };
      }
    }
    for (const c of this.crew) {
      const cx = c.x1 + (c.x2 - c.x1) * c.t, cz = c.z1 + (c.z2 - c.z1) * c.t;
      if (c.mesh.visible && Math.hypot(cx - wx, cz - wz) < 1.35) {
        return {
          kind: 'crew', x: cx, y: cz,
          bark: en ? '👷 "Bring those tanks home safe!"' : '👷 “伙计们，平安开回来！”',
          story: en
            ? '👷 Base Ground Crew: "Just finished welding track pins on Cheetah #3. Hope the whole platoon makes it back tonight."'
            : '👷 基地地勤技师：“刚给前线猎豹补完履带销钉，希望今晚所有车组都能平安凯旋。”',
        };
      }
    }
    return null;
  }

  // PR #27 爆炸/炮击环境联动：惊散附近鹿群（飞奔扬尘）、驱散河面天鹅（水面涟漪）、触发基地地勤奔跑隐蔽
  notifyExplosion(x, z, r = 1.2) {
    const panicR = 13 + r * 2;
    for (const d of this.deer) {
      if (Math.hypot(d.x - x, d.z - z) < panicR) {
        d.dir = Math.atan2(d.z - z, d.x - x) + (Math.random() - 0.5) * 0.45;
        d.speed = 2.65;
        d.stateT = 2.6;
        this.r.particles?.dust?.(d.x, d.z);
      }
    }
    for (const s of this.swans) {
      const a = (this.r.animTime || 0) * s.spd + s.phase;
      const sx = s.cx + Math.cos(a) * s.rx, sz = s.cz + Math.sin(a * 0.5) * s.rz;
      if (Math.hypot(sx - x, sz - z) < panicR) {
        s.spookT = 3.2;
        this.r.waterRipples?.spawn?.(sx, sz, 0.25, 1.8, 1.2, 0.55);
      }
    }
    for (const c of this.crew) {
      const cx = c.x1 + (c.x2 - c.x1) * c.t, cz = c.z1 + (c.z2 - c.z1) * c.t;
      if (Math.hypot(cx - x, cz - z) < 16) c.alertT = 5.5;
    }
  }

  // ---------- 帧更新（暂停时 dt=0 完全冻结） ----------
  update(dt, animTime) {
    const w = this.world;
    if (!w) return;
    const isSeen = (x, z) => {
      const tx = Math.floor(x), ty = Math.floor(z);
      return w.inBounds(tx, ty) && (w.observing || w.replaying || w.fog[w.idx(tx, ty)] === 2);
    };
    const heightAt = (x, z) => this.field ? Math.max(0, this.field.heightAt(x, z) || 0) : 0;

    // 1) 瀑布着色器推进 + 瀑底水雾微粒
    for (const wf of this.waterfalls) {
      wf.fallMat.uniforms.uTime.value = animTime;
      wf.poolMat.uniforms.uTime.value = animTime;
    }
    if (dt > 0 && this.waterfalls.length && (this.waterfallFxT -= dt) <= 0) {
      this.waterfallFxT = 0.16;
      for (const wf of this.waterfalls) {
        if (!isSeen(wf.x, wf.z)) continue;
        this.r.particles?.spawn?.({
          layer: 'smoke',
          x: wf.x + (Math.random() - 0.5) * 1.4, y: 0.05 + Math.random() * 0.3, z: wf.z + (Math.random() - 0.5) * 0.7,
          vx: (Math.random() - 0.5) * 0.55, vy: 0.45 + Math.random() * 0.45, vz: 0.35 + Math.random() * 0.4,
          life: 1.4 + Math.random() * 0.7, size: 0.55, sizeEnd: 1.55,
          col0: 0xe6f8ff, col1: 0xaad4e6, alpha: 0.28, drag: 0.7,
        });
        this.r.particles?.spawn?.({
          layer: 'spark',
          x: wf.x + (Math.random() - 0.5) * 1.3, y: 0.12 + Math.random() * 0.45, z: wf.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.9, vy: 0.9 + Math.random() * 1.1, vz: 0.4 + Math.random() * 0.5,
          life: 0.45, size: 0.14, sizeEnd: 0.02, col0: 0xffffff, col1: 0x9ce8ff, alpha: 0.82, grav: -3.2,
        });
      }
    }

    // 2) 丁达尔景光缓慢脉动 + 极地浮冰轻柔起伏漂移
    for (const sb of this.sunbeams) sb.mat.uniforms.uTime.value = animTime;
    for (const floe of this.iceFloes || []) {
      floe.mesh.position.y = floe.baseY + Math.sin(animTime * 1.35 + floe.phase) * 0.028;
      floe.mesh.rotation.y = floe.rotBase + Math.sin(animTime * 0.32 + floe.phase) * 0.08;
      floe.mesh.rotation.z = Math.sin(animTime * 1.05 + floe.phase) * 0.035;
    }

    // 3) 3D 风雨雨丝 + 雷雨闪电 + 飘雪 / 晨雾 / 彩蝶与萤火虫
    const cam = this.r.viewCam || this.r.cam || { x: 48, y: 48, dist: 20 };
    if (this.weather === 'rain' && this.rainLines) {
      const pos = this.rainLines.geometry.attributes.position.array;
      const windX = 4.6, windZ = 1.6;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i];
        if (dt > 0) {
          d.oy -= d.spd * dt;
          d.ox += windX * dt;
          d.oz += windZ * dt;
          if (d.oy < 0) { d.oy += 14; d.ox = (Math.random() - 0.5) * 34; d.oz = (Math.random() - 0.5) * 34; }
        }
        const x = cam.x + d.ox, y = d.oy, z = cam.y + d.oz;
        const off = i * 6;
        pos[off] = x; pos[off + 1] = y; pos[off + 2] = z;
        pos[off + 3] = x - windX * 0.055 * d.len;
        pos[off + 4] = y + d.len;
        pos[off + 5] = z - windZ * 0.055 * d.len;
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;

      // 定时天空闪电
      if (dt > 0 && (this.lightningCd -= dt) <= 0) {
        this.lightningCd = 4.5 + Math.random() * 5.0;
        this.triggerLightning();
      }
    }
    // 闪电爆闪统一衰减（支持雷雨与峡谷离子风暴跨天气触发）
    if (this.lightningFlash > 0) {
      if (dt > 0) this.lightningFlash = Math.max(0, this.lightningFlash - dt);
      const k = this.lightningFlash / 0.36;
      if (this.lightningLight) this.lightningLight.intensity = k * k * 6.8;
      if (this.lightningBolt) {
        for (const ch of this.lightningBolt.children) ch.material.opacity = (ch.userData.baseO ?? 0.9) * k;
        if (k <= 0.02) this.lightningBolt.visible = false;
      }
    } else if (this.lightningLight) {
      this.lightningLight.intensity = 0;
      if (this.lightningBolt) this.lightningBolt.visible = false;
    }

    // 天气环境粒子（雨滴水花 / 漫天雪花 / 晨雾飘带 / 随生态精准匹配的冰晶、废墟余烬、火山灰或林间落叶与萤火虫，全部贴合真实 3D 地形高度！）
    const wind = this.getWind(animTime);
    if (dt > 0 && (this.moteFxT -= dt) <= 0 && this.weather !== 'rain') {
      this.moteFxT = 0.20;
      const mx = cam.x + (Math.random() - 0.5) * 24 - wind.x * 1.8;
      const mz = cam.y + (Math.random() - 0.5) * 24 - wind.z * 1.8;
      if (isSeen(mx, mz)) {
        const mgy = heightAt(mx, mz);
        const mt = this.world?.mapType;
        if (mt === 'arctic' || this.weather === 'snow') {
          this.r.particles?.spawn?.({
            layer: 'spark',
            x: mx, y: mgy + 0.65 + Math.random() * 2.1, z: mz,
            vx: wind.x * (1.25 + Math.random() * 0.5),
            vy: -0.22 - Math.random() * 0.20,
            vz: wind.z * (1.25 + Math.random() * 0.5),
            life: 2.2 + Math.random() * 1.2,
            size: 0.085, sizeEnd: 0.04,
            col0: 0xebf8ff, col1: 0x9cd2f0, alpha: 0.62,
          });
        } else if (mt === 'urban' || mt === 'maze') {
          const ember = mt === 'maze' || this.tod === 'dusk' || this.tod === 'night';
          const isEmber = ember && Math.random() < 0.42;
          this.r.particles?.spawn?.({
            layer: 'spark',
            x: mx, y: mgy + 0.45 + Math.random() * 1.8, z: mz,
            vx: wind.x * (0.9 + Math.random() * 0.45),
            vy: isEmber ? (0.32 + Math.random() * 0.25) : (-0.12 + (Math.random() - 0.5) * 0.14),
            vz: wind.z * (0.9 + Math.random() * 0.45),
            life: 2.0 + Math.random() * 1.4,
            size: isEmber ? 0.09 : 0.10, sizeEnd: isEmber ? 0.025 : 0.06,
            col0: isEmber ? 0xffa652 : 0x7a808a, col1: isEmber ? 0xd94820 : 0x454a52,
            alpha: isEmber ? 0.78 : 0.42,
          });
        } else {
          const isLeaf = this.world?.tileAt(Math.floor(mx), Math.floor(mz)) === T.TREE || Math.random() < 0.35;
          const leafCol = mt === 'plains' ? 0xd9a84a : this.tod === 'dusk' ? 0xe69f56 : 0x7cb35c;
          this.r.particles?.spawn?.({
            layer: 'spark',
            x: mx, y: mgy + (isLeaf ? 1.4 : 0.5) + Math.random() * 1.8, z: mz,
            vx: wind.x * (0.95 + Math.random() * 0.45),
            vy: isLeaf ? (-0.28 - Math.random() * 0.18) : (0.08 + (Math.random() - 0.5) * 0.14),
            vz: wind.z * (0.95 + Math.random() * 0.45),
            life: 2.8 + Math.random() * 1.6,
            size: isLeaf ? 0.11 : 0.08,
            sizeEnd: isLeaf ? 0.09 : 0.03,
            col0: isLeaf ? leafCol : (this.tod === 'dusk' ? 0xffdfa0 : 0xfff5d6),
            col1: isLeaf ? 0x6b4c28 : 0xffe4a8,
            alpha: isLeaf ? 0.65 : 0.46,
          });
        }
      }
    }
    const inBlizzard = (this.world?.blizzardTicks || 0) > 0;
    const inIonStorm = (this.world?.ionStormTicks || 0) > 0;
    if (this.r.scene?.fog && this._baseFogDensity) {
      const targetFog = this._baseFogDensity * (inBlizzard ? 1.38 : inIonStorm ? 1.18 : 1);
      this.r.scene.fog.density += (targetFog - this.r.scene.fog.density) * Math.min(1, dt * 2.5);
    }
    // V97 峡谷离子风暴 3D 大气闪电与浮升紫青电火花
    if (inIonStorm && dt > 0) {
      this._ionBoltT = (this._ionBoltT ?? 0.4) - dt;
      if (this._ionBoltT <= 0) {
        this._ionBoltT = 2.1 + Math.random() * 1.6;
        this.triggerLightning?.(cam.x + (Math.random() - 0.5) * 18, cam.y + (Math.random() - 0.5) * 18);
      }
      this._ionSparkT = (this._ionSparkT ?? 0) - dt;
      if (this._ionSparkT <= 0) {
        this._ionSparkT = 0.065;
        const ix = cam.x + (Math.random() - 0.5) * 24, iz = cam.y + (Math.random() - 0.5) * 24;
        if (isSeen(ix, iz)) {
          this.r.particles?.spawn?.({
            layer: 'spark', x: ix, y: heightAt(ix, iz) + 0.4 + Math.random() * 2.2, z: iz,
            vx: (Math.random() - 0.5) * 1.4, vy: 1.4 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 1.4,
            life: 0.55 + Math.random() * 0.35, size: 0.14, sizeEnd: 0.03,
            col0: 0xb68aff, col1: 0x56f0ff, alpha: 0.92,
          });
        }
      }
    }
    if (dt > 0 && (this.weatherFxT -= dt) <= 0) {
      this.weatherFxT = inBlizzard ? 0.022 : this.weather === 'snow' ? 0.045 : this.weather === 'rain' ? 0.06 : 0.18;
      const sx = cam.x + (Math.random() - 0.5) * 26;
      const sz = cam.y + (Math.random() - 0.5) * 26;
      if (isSeen(sx, sz)) {
        const sgy = heightAt(sx, sz);
        if (this.weather === 'snow' || inBlizzard) {
          this.r.particles?.spawn?.({
            layer: 'spark', x: sx, y: sgy + 7.5 + Math.random() * 4, z: sz,
            vx: wind.x * (inBlizzard ? 2.4 : 0.85) + (Math.random() - 0.5) * (inBlizzard ? 1.2 : 0.5),
            vy: (inBlizzard ? -2.65 : -1.55) - Math.random() * 0.65,
            vz: wind.z * (inBlizzard ? 2.4 : 0.85) + (Math.random() - 0.5) * (inBlizzard ? 1.2 : 0.5),
            life: inBlizzard ? 2.4 + Math.random() * 0.9 : 3.6 + Math.random() * 1.4,
            size: inBlizzard ? 0.125 : 0.095, sizeEnd: 0.075,
            col0: 0xffffff, col1: 0xd8f0ff, alpha: inBlizzard ? 0.95 : 0.88,
          });
          if (inBlizzard) {
            this.r.particles?.spawn?.({
              layer: 'smoke', x: sx, y: sgy + 0.35, z: sz,
              vx: wind.x * 2.6, vy: 0.18, vz: wind.z * 2.6,
              life: 1.5, size: 1.1, sizeEnd: 2.3, col0: 0xeaf6ff, col1: 0xc2dced, alpha: 0.16,
            });
          }
        } else if (this.weather === 'rain') {
          this.r.particles?.spawn?.({
            layer: 'spark', x: sx, y: sgy + 0.08, z: sz,
            vx: (Math.random() - 0.5) * 0.8, vy: 0.8 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.8,
            life: 0.22, size: 0.11, sizeEnd: 0.02, col0: 0xd8f2ff, col1: 0x7eb8d8, alpha: 0.7, grav: -6.5,
          });
        } else if (this.weather === 'mist') {
          this.r.particles?.spawn?.({
            layer: 'smoke', x: sx, y: sgy + 0.25 + Math.random() * 0.8, z: sz,
            vx: wind.x * 0.65 + 0.15, vy: 0.06, vz: wind.z * 0.65,
            life: 3.2 + Math.random() * 1.6, size: 1.4, sizeEnd: 3.0,
            col0: 0xe6f4fa, col1: 0xbad4e2, alpha: 0.14,
          });
        } else {
          // 晴朗天气：暮色/夜战飘飞微光萤火虫，晨光/晴昼飘飞随风起伏的花间彩蝶（极地地图不刷夏季彩蝶）
          const tp = TIME_PRESETS[this.tod] || TIME_PRESETS.day;
          if (tp.fireflies && this.world?.mapType !== 'arctic') {
            this.r.particles?.spawn?.({
              layer: 'spark', x: sx, y: sgy + 0.35 + Math.random() * 1.2, z: sz,
              vx: wind.x * 0.25 + (Math.random() - 0.5) * 0.45, vy: 0.18 + Math.random() * 0.2, vz: wind.z * 0.25 + (Math.random() - 0.5) * 0.45,
              life: 2.0 + Math.random() * 1.2, size: 0.14, sizeEnd: 0.04,
              col0: 0xe8ff78, col1: 0x76ff4d, alpha: 0.88,
            });
          } else if (this.world?.mapType !== 'arctic' && this.world?.mapType !== 'urban' && this.world?.mapType !== 'maze') {
            const bCol = [0xffde68, 0xffeef6, 0x9ce2ff][Math.floor(Math.random() * 3)];
            this.r.particles?.spawn?.({
              layer: 'spark', x: sx, y: sgy + 0.45 + Math.random() * 1.1, z: sz,
              vx: wind.x * 0.45 + (Math.random() - 0.5) * 0.9, vy: 0.12 + (Math.random() - 0.5) * 0.35, vz: wind.z * 0.45 + (Math.random() - 0.5) * 0.9,
              life: 1.6 + Math.random() * 1.0, size: 0.12, sizeEnd: 0.09,
              col0: bCol, col1: 0xffffff, alpha: 0.78,
            });
          }
        }
      }
    }

    // 4) 活态动物与基地人物同步（严守战争迷雾，零透视；邻近单位扫描 0.2s 节流避开 4v4 O(N*M) 热点）
    let doActorScan = false;
    if (dt > 0) {
      this._actorScanT = (this._actorScanT ?? 0) - dt;
      if (this._actorScanT <= 0) {
        this._actorScanT = 0.2;
        doActorScan = true;
      }
    }
    const visibleUnits = doActorScan ? [] : null;
    if (visibleUnits) {
      const bypassFog = !!(w.observing || w.replaying);
      for (const e of w.entities.values()) {
        if (e.kind !== 'unit' || e.dead) continue;
        if (!bypassFog && !visibleToPlayer(w, e)) continue;
        visibleUnits.push(e);
      }
    }

    for (const d of this.deer) {
      d.mesh.visible = isSeen(d.x, d.z);
      if (!d.mesh.visible) continue;
      if (dt > 0) {
        // 检测附近军用单位：有坦克靠近则敏捷慢跑避让（每 0.2s 扫描）
        let threat = null;
        if (visibleUnits) {
          for (const e of visibleUnits) {
            if (Math.hypot(e.x - d.x, e.y - d.z) < 4.8) { threat = e; break; }
          }
        }
        if (threat) {
          d.dir = Math.atan2(d.z - threat.y, d.x - threat.x);
          d.speed = 1.65;
          d.stateT = 1.4;
        } else if ((d.stateT -= dt) <= 0) {
          d.stateT = 2.0 + Math.random() * 3.0;
          if (d.speed > 0.1) d.speed = 0;
          else {
            d.dir = Math.atan2(d.homeZ - d.z, d.homeX - d.x) + (Math.random() - 0.5) * 2.2;
            d.speed = 0.48;
          }
        }
        if (d.speed > 0) {
          const nx = d.x + Math.cos(d.dir) * d.speed * dt;
          const nz = d.z + Math.sin(d.dir) * d.speed * dt;
          if (w.inBounds(Math.floor(nx), Math.floor(nz)) && w.tileAt(Math.floor(nx), Math.floor(nz)) === T.GRASS && w.bgrid[w.idx(Math.floor(nx), Math.floor(nz))] === -1) {
            d.x = nx; d.z = nz;
          } else { d.speed = 0; d.dir += Math.PI * 0.7; }
        }
      }
      d.mesh.position.set(d.x, heightAt(d.x, d.z), d.z);
      d.mesh.rotation.y = -d.dir;
      const { legs, neck } = d.mesh.userData;
      if (d.speed > 0.05) {
        const stride = animTime * (d.speed > 1 ? 12 : 6) + d.phase;
        legs.forEach((l, i) => { l.rotation.z = Math.sin(stride + (i < 2 ? 0 : Math.PI) + (i % 2) * 0.8) * 0.45; });
        neck.rotation.z = -0.06;
      } else {
        legs.forEach(l => { l.rotation.z *= 0.85; });
        // 悠闲低头吃草动作
        neck.rotation.z = -0.35 - Math.sin(animTime * 2.4 + d.phase) * 0.16;
      }
    }

    for (const s of this.swans) {
      if (dt > 0 && (s.spookT || 0) > 0) s.spookT = Math.max(0, s.spookT - dt);
      const speedMul = (s.spookT || 0) > 0 ? 2.4 : 1;
      s.angle = (s.angle ?? s.phase) + dt * s.spd * speedMul;
      const a = s.angle;
      const x = s.cx + Math.cos(a) * s.rx;
      const z = s.cz + Math.sin(a * 0.5) * s.rz;
      s.mesh.visible = isSeen(x, z);
      if (!s.mesh.visible) continue;
      // 躲避靠近的武装两栖登陆艇（每 0.2s 扫描）
      if (visibleUnits && !(s.spookT > 0)) {
        for (const e of visibleUnits) {
          if (e.type === 'hovercraft' && Math.hypot(e.x - x, e.y - z) < 4.2) {
            s.spookT = 2.6;
            break;
          }
        }
      }
      const vx = -Math.sin(a) * s.rx * s.spd * speedMul;
      const vz = Math.cos(a * 0.5) * s.rz * s.spd * 0.5 * speedMul;
      s.mesh.position.set(x, -0.205 + Math.sin(animTime * (speedMul > 1 ? 6.5 : 2.8) + s.phase) * 0.016, z);
      s.mesh.rotation.y = -Math.atan2(vz, vx);
      // 游弋尾波涟漪
      if (dt > 0 && (s.ripT = (s.ripT ?? Math.random()) - dt) <= 0) {
        s.ripT = speedMul > 1 ? 0.35 : 0.95;
        this.r.waterRipples?.spawn?.(x, z, 0.20, speedMul > 1 ? 1.5 : 0.95, 1.35, 0.34);
      }
    }

    for (const c of this.crew) {
      if (dt > 0) {
        if ((c.alertT || 0) > 0) c.alertT = Math.max(0, c.alertT - dt);
        const pace = (c.alertT || 0) > 0 ? 2.2 : 1;
        c.t += c.dirSign * c.spd * pace * dt;
        if (c.t >= 1) { c.t = 1; c.dirSign = -1; }
        else if (c.t <= 0) { c.t = 0; c.dirSign = 1; }
      }
      const x = c.x1 + (c.x2 - c.x1) * c.t;
      const z = c.z1 + (c.z2 - c.z1) * c.t;
      c.mesh.visible = isSeen(x, z);
      if (!c.mesh.visible) continue;
      // 附近有己方装甲车经过时停步挥动荧光引导棒致意（每 0.2s 扫描并缓存）
      if (visibleUnits) {
        c._marshaling = false;
        for (const e of visibleUnits) {
          if (e.path && Math.hypot(e.x - x, e.y - z) < 4.5) {
            c._marshaling = true;
            c._marshalYaw = -Math.atan2(e.y - z, e.x - x);
            break;
          }
        }
      }
      const marshaling = !!c._marshaling;
      c.mesh.position.set(x, heightAt(x, z), z);
      c.mesh.rotation.y = marshaling
        ? (c._marshalYaw ?? 0)
        : -Math.atan2((c.z2 - c.z1) * c.dirSign, (c.x2 - c.x1) * c.dirSign);
      const { legs, arm } = c.mesh.userData;
      const strideRate = (c.alertT || 0) > 0 ? 15 : 7.5;
      const walk = animTime * strideRate + c.phase;
      legs[0].rotation.z = marshaling ? 0 : Math.sin(walk) * 0.42;
      legs[1].rotation.z = marshaling ? 0 : -Math.sin(walk) * 0.42;
      arm.rotation.x = marshaling
        ? Math.sin(animTime * 11 + c.phase) * 0.85 - 0.55
        : Math.sin(animTime * 4.5 + c.phase) * 0.45 - 0.35;
    }
  }
}
