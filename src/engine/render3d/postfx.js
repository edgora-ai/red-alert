// 手写商业级后处理管线（Dual-Scale Multi-Mip Bloom + AMD FidelityFX CAS 微锐化 + GPU 屏幕冲击波畸变/色散 + ACES + 冷暖电影分级）
// ?lowfx 时整条链路旁路，直接渲染（弱机/无头截图）

import * as THREE from '../../../vendor/three.module.min.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tex;
uniform float threshold;
varying vec2 vUv;
vec3 sanitizeHdr(vec3 v, float cap) {
  return vec3(
    (v.r >= 0.0 && v.r <= cap) ? v.r : (v.r > cap ? cap : 0.0),
    (v.g >= 0.0 && v.g <= cap) ? v.g : (v.g > cap ? cap : 0.0),
    (v.b >= 0.0 && v.b <= cap) ? v.b : (v.b > cap ? cap : 0.0)
  );
}
void main() {
  vec3 c = sanitizeHdr(texture2D(tex, vUv).rgb, 16.0);
  float l = max(max(c.r, c.g), c.b) * 0.40 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.60;
  // 平滑软膝亮度提取 + 高光能量柔限幅：避免火球叠加成死白棉团，保留熔岩橙金与能量青蓝的饱和色相
  float knee = 0.24;
  float soft = clamp(l - threshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 0.0001);
  float contrib = max(soft, l - threshold) / max(l, 0.0001);
  vec3 outC = sanitizeHdr(c * contrib, 4.0);
  float maxC = max(max(outC.r, outC.g), outC.b);
  if (maxC > 2.2) outC *= (2.2 / maxC);
  gl_FragColor = vec4(outC, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tex;
uniform vec2 dir; // (1/w, 0) 或 (0, 1/h)
varying vec2 vUv;
vec3 sanitizeHdr(vec3 v, float cap) {
  return vec3(
    (v.r >= 0.0 && v.r <= cap) ? v.r : (v.r > cap ? cap : 0.0),
    (v.g >= 0.0 && v.g <= cap) ? v.g : (v.g > cap ? cap : 0.0),
    (v.b >= 0.0 && v.b <= cap) ? v.b : (v.b > cap ? cap : 0.0)
  );
}
void main() {
  vec3 sum = sanitizeHdr(texture2D(tex, vUv).rgb, 4.0) * 0.227027;
  sum += (sanitizeHdr(texture2D(tex, vUv + dir * 1.3846).rgb, 4.0) + sanitizeHdr(texture2D(tex, vUv - dir * 1.3846).rgb, 4.0)) * 0.3162162;
  sum += (sanitizeHdr(texture2D(tex, vUv + dir * 3.2308).rgb, 4.0) + sanitizeHdr(texture2D(tex, vUv - dir * 3.2308).rgb, 4.0)) * 0.0702703;
  gl_FragColor = vec4(sanitizeHdr(sum, 4.0), 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D scene;
uniform sampler2D bloom;
uniform sampler2D bloomWide;
uniform float bloomStrength;
uniform float casSharpness;
uniform vec2 shockCenter;
uniform float shockProg;
uniform float shockAmp;
uniform float time;
uniform vec2 resolution;
varying vec2 vUv;

vec3 sanitizeHdr(vec3 v, float cap) {
  return vec3(
    (v.r >= 0.0 && v.r <= cap) ? v.r : (v.r > cap ? cap : 0.0),
    (v.g >= 0.0 && v.g <= cap) ? v.g : (v.g > cap ? cap : 0.0),
    (v.b >= 0.0 && v.b <= cap) ? v.b : (v.b > cap ? cap : 0.0)
  );
}

// Narkowicz ACES 近似（线性空间）
vec3 aces(vec3 x) {
  vec3 s = sanitizeHdr(x, 32.0);
  return clamp((s * (2.51 * s + 0.03)) / (s * (2.43 * s + 0.59) + 0.14), 0.0, 1.0);
}

// AMD FidelityFX CAS 5-Tap 对比度自适应微锐化：让装甲倒角、炮管接缝、履带、岩石纹理锐利立现且绝无黑边振铃
vec3 sampleCAS(vec2 uv, vec2 px) {
  vec3 e = sanitizeHdr(texture2D(scene, uv).rgb, 16.0);
  if (casSharpness <= 0.001) return e;
  vec3 b = sanitizeHdr(texture2D(scene, uv + vec2(0.0, -px.y)).rgb, 16.0);
  vec3 d = sanitizeHdr(texture2D(scene, uv + vec2(-px.x, 0.0)).rgb, 16.0);
  vec3 f = sanitizeHdr(texture2D(scene, uv + vec2(px.x, 0.0)).rgb, 16.0);
  vec3 h = sanitizeHdr(texture2D(scene, uv + vec2(0.0, px.y)).rgb, 16.0);
  vec3 mn = min(min(min(b, d), min(f, h)), e);
  vec3 mx = max(max(max(b, d), max(f, h)), e);
  vec3 amp = clamp(min(mn, max(vec3(0.0), 2.0 - mx)) / max(mx, vec3(0.0005)), 0.0, 1.0);
  amp = sqrt(max(vec3(0.0), amp));
  vec3 w = -amp * (0.145 * casSharpness);
  vec3 sharp = ((b + d + f + h) * w + e) / max(vec3(0.1), 1.0 + 4.0 * w);
  return sanitizeHdr(sharp, 16.0);
}

void main() {
  vec2 px = 1.0 / max(resolution, vec2(1.0));
  vec2 uv = vUv;
  float shockRing = 0.0;
  vec2 shockDir = vec2(0.0);

  // GPU 屏幕空间径向冲击波畸变 + 微色散（零 CPU 开销，重爆/超武瞬间空气扭曲与棱镜色散）
  if (shockAmp > 0.001 && shockProg > 0.0 && shockProg < 1.0) {
    float aspect = resolution.x / max(resolution.y, 1.0);
    vec2 delta = uv - shockCenter;
    vec2 deltaA = vec2(delta.x * aspect, delta.y);
    float dist = length(deltaA);
    float radius = 0.05 + shockProg * 0.56;
    float band = 0.036 + shockProg * 0.034;
    float wave = exp(-pow((dist - radius) / band, 2.0));
    float fade = (1.0 - shockProg) * (1.0 - shockProg * 0.30);
    shockRing = max(0.0, wave * fade * shockAmp);
    shockDir = dist > 0.0005 ? normalize(deltaA) / vec2(aspect, 1.0) : vec2(0.0);
    uv = clamp(uv - shockDir * shockRing * 0.028, vec2(0.001), vec2(0.999));
  }

  vec3 c = sampleCAS(uv, px);
  if (shockRing > 0.012) {
    float ca = shockRing * 0.0078;
    float rC = sanitizeHdr(texture2D(scene, clamp(uv + shockDir * ca, vec2(0.001), vec2(0.999))).rgb, 16.0).r;
    float bC = sanitizeHdr(texture2D(scene, clamp(uv - shockDir * ca, vec2(0.001), vec2(0.999))).rgb, 16.0).b;
    c = vec3(mix(c.r, rC, 0.85), c.g, mix(c.b, bC, 0.85));
    // 冲击波压缩波前锐利炽暖气浪折光
    c += vec3(0.42, 0.24, 0.12) * pow(max(shockRing, 0.0), 1.25) * 0.42;
  }

  // 双尺度电影级多级 Bloom：半分辨率紧致核心辉光 + 1/4 分辨率宽域大气光晕（严格防 NaN/Inf 污染）
  vec3 tightB = sanitizeHdr(texture2D(bloom, uv).rgb, 4.0);
  vec3 wideB = sanitizeHdr(texture2D(bloomWide, uv).rgb, 4.0);
  c = sanitizeHdr(c + (tightB * 0.58 + wideB * 0.56) * bloomStrength, 32.0);

  // 晕影：边缘轻压暗聚拢视线，不闷暗
  vec2 p = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.38, 0.98, length(p) * 1.24);
  c *= mix(0.78, 1.0, vig);

  // 冷暖电影级分级：深邃冷钢靛影 + 炽暖琥珀受光高光，强力拉开画面立体层次
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * vec3(0.86, 0.95, 1.12), (1.0 - smoothstep(0.0, 0.42, lum)) * 0.34);
  c = mix(c, c * vec3(1.09, 1.00, 0.90), smoothstep(0.34, 0.90, lum) * 0.24);

  c = pow(max(aces(c * 1.04), vec3(0.0)), vec3(1.0 / 2.2));
  // 电影微 S 曲线对比度 + 中间调饱和度提纯：去灰发通透，金属/火焰/水光质感瞬间跳出
  c = clamp(mix(c, c * c * (3.0 - 2.0 * c), 0.18), 0.0, 1.0);
  float gLum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(gLum), c, 1.12), 0.0, 1.0);

  // 在伽马空间叠加细腻胶片微粒，避免暗部战争迷雾放大噪点
  float g = fract(sin(dot(vUv * resolution + mod(time, 10.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(clamp(c + g * 0.0068, 0.0, 1.0), 1.0);
}`;

export const POSTFX_SHADERS = { bright: BRIGHT_FRAG, blur: BLUR_FRAG, composite: COMPOSITE_FRAG };

export class PostFX {
  constructor(threeRenderer, lowfx = false, msaa = 4) {
    this.r = threeRenderer;
    this.enabled = !lowfx;
    const maxS = threeRenderer?.capabilities?.maxSamples || 0;
    this.msaa = threeRenderer?.capabilities?.isWebGL2 ? Math.max(0, Math.min(msaa, maxS || msaa)) : 0;
    this.initialized = false;
    this.lastW = 2;
    this.lastH = 2;
    this.shock = { active: false, cx: 0.5, cy: 0.5, prog: 1, amp: 0, dur: 0.44 };
    if (this.enabled) this.ensurePipeline();
  }

  ensurePipeline() {
    if (this.initialized) return;
    this.initialized = true;
    this.quadCam = new THREE.Camera();
    this.quadScene = new THREE.Scene();

    const mk = (frag, uniforms = {}) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, uniforms,
    });
    this.brightMat = mk(BRIGHT_FRAG, { tex: { value: null }, threshold: { value: 0.84 } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.brightMat);
    this.quadScene.add(this.quad);
    this.quad.frustumCulled = false;
    this.blurMat = mk(BLUR_FRAG, { tex: { value: null }, dir: { value: new THREE.Vector2() } });
    this.compMat = mk(COMPOSITE_FRAG, {
      scene: { value: null },
      bloom: { value: null },
      bloomWide: { value: null },
      bloomStrength: { value: 0.42 },
      casSharpness: { value: 0.48 },
      shockCenter: { value: new THREE.Vector2(0.5, 0.5) },
      shockProg: { value: 1.0 },
      shockAmp: { value: 0.0 },
      time: { value: 0 },
      resolution: { value: new THREE.Vector2(1, 1) },
    });

    const ext = this.r?.extensions;
    const supportsFloatColor = !ext || typeof ext.has !== 'function'
      || ext.has('EXT_color_buffer_float')
      || ext.has('EXT_color_buffer_half_float');
    this.halfFloat = !!(this.r.capabilities.isWebGL2 && supportsFloatColor);
    this.blurDirH = new THREE.Vector2();
    this.blurDirV = new THREE.Vector2();
    this.createTargets(this.lastW, this.lastH);
  }

  triggerShockwave(uvX = 0.5, uvY = 0.5, strength = 0.85, duration = 0.44) {
    const amp = Math.max(0, Math.min(1.4, strength));
    if (amp <= 0.01) return;
    // 若已有更强且刚开始的冲击波则只增强幅度，否则接管波源
    if (this.shock.active && this.shock.prog < 0.25 && this.shock.amp > amp * 1.15) return;
    this.shock.active = true;
    this.shock.cx = Math.max(0.02, Math.min(0.98, uvX));
    this.shock.cy = Math.max(0.02, Math.min(0.98, uvY));
    this.shock.prog = 0.02;
    this.shock.amp = amp;
    this.shock.dur = Math.max(0.22, duration);
    if (this.compMat) {
      this.compMat.uniforms.shockCenter.value.set(this.shock.cx, this.shock.cy);
      this.compMat.uniforms.shockProg.value = this.shock.prog;
      this.compMat.uniforms.shockAmp.value = this.shock.amp;
    }
  }

  update(dt) {
    if (!this.shock.active) return;
    if (dt > 0) this.shock.prog += dt / this.shock.dur;
    if (this.shock.prog >= 1) {
      this.shock.active = false;
      this.shock.prog = 1;
      this.shock.amp = 0;
    }
    if (this.compMat) {
      this.compMat.uniforms.shockCenter.value.set(this.shock.cx, this.shock.cy);
      this.compMat.uniforms.shockProg.value = this.shock.prog;
      this.compMat.uniforms.shockAmp.value = this.shock.amp;
    }
  }

  setQuality(enabled, msaa = 4) {
    const maxS = this.r?.capabilities?.maxSamples || 0;
    const wantSamples = this.r.capabilities.isWebGL2 ? Math.max(0, Math.min(msaa, maxS || msaa)) : 0;
    const changed = this.enabled !== enabled || this.msaa !== wantSamples;
    this.enabled = enabled;
    this.msaa = wantSamples;
    if (!enabled) {
      for (const t of [this.rtScene, this.rtA, this.rtB, this.rtC, this.rtD]) t?.dispose();
      this.rtScene = this.rtA = this.rtB = this.rtC = this.rtD = null;
      if (this.brightMat) this.brightMat.uniforms.tex.value = null;
      if (this.blurMat) this.blurMat.uniforms.tex.value = null;
      if (this.compMat) {
        this.compMat.uniforms.scene.value = null;
        this.compMat.uniforms.bloom.value = null;
        this.compMat.uniforms.bloomWide.value = null;
      }
      return;
    }
    this.ensurePipeline();
    if (changed || !this.rtScene) this.createTargets(this.lastW, this.lastH);
  }

  createTargets(w, h) {
    this.lastW = Math.max(2, Math.floor(w));
    this.lastH = Math.max(2, Math.floor(h));
    if (!this.initialized) return;
    for (const t of [this.rtScene, this.rtA, this.rtB, this.rtC, this.rtD]) t?.dispose();
    const type = this.halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const opts = { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true };
    const maxS = this.r?.capabilities?.maxSamples || 0;
    const samples = this.r.capabilities.isWebGL2 ? Math.max(0, Math.min(this.msaa, maxS || this.msaa)) : 0;
    this.rtScene = new THREE.WebGLRenderTarget(this.lastW, this.lastH, { ...opts, samples });
    // Tier 1: 半分辨率紧致 Bloom
    this.bw = Math.max(1, this.lastW >> 1);
    this.bh = Math.max(1, this.lastH >> 1);
    // Tier 2: 1/4 分辨率宽域大气 Bloom
    this.qw = Math.max(1, this.lastW >> 2);
    this.qh = Math.max(1, this.lastH >> 2);
    const bopts = { ...opts, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(this.bw, this.bh, bopts);
    this.rtB = new THREE.WebGLRenderTarget(this.bw, this.bh, bopts);
    this.rtC = new THREE.WebGLRenderTarget(this.qw, this.qh, bopts);
    this.rtD = new THREE.WebGLRenderTarget(this.qw, this.qh, bopts);
    this.compMat.uniforms.resolution.value.set(this.lastW, this.lastH);
  }

  resize(w, h) {
    this.lastW = Math.max(2, Math.floor(w));
    this.lastH = Math.max(2, Math.floor(h));
    if (!this.enabled) return;
    this.ensurePipeline();
    this.createTargets(this.lastW, this.lastH);
  }

  pass(material, target) {
    this.quad.material = material;
    this.r.setRenderTarget(target);
    this.r.render(this.quadScene, this.quadCam);
  }

  // 返回场景离屏目标；整条链路在 end() 里合成
  begin() {
    return this.enabled ? this.rtScene : null;
  }

  end(timeSec) {
    if (!this.enabled) return;
    // 1. HDR 软膝亮度提取（半分辨率）
    this.brightMat.uniforms.tex.value = this.rtScene.texture;
    this.pass(this.brightMat, this.rtA);

    // 2. 半分辨率紧致高斯模糊（1 次迭代，保留锐利核心光斑）
    this.blurMat.uniforms.tex.value = this.rtA.texture;
    this.blurDirH.set(1 / this.bw, 0);
    this.blurMat.uniforms.dir.value = this.blurDirH;
    this.pass(this.blurMat, this.rtB);
    this.blurMat.uniforms.tex.value = this.rtB.texture;
    this.blurDirV.set(0, 1 / this.bh);
    this.blurMat.uniforms.dir.value = this.blurDirV;
    this.pass(this.blurMat, this.rtA);

    // 3. 1/4 分辨率降采样 + 2 次宽域高斯模糊（电影级柔润大气晕染）
    this.blurMat.uniforms.tex.value = this.rtA.texture;
    this.blurDirH.set(1.25 / this.qw, 0);
    this.blurMat.uniforms.dir.value = this.blurDirH;
    this.pass(this.blurMat, this.rtD);
    this.blurMat.uniforms.tex.value = this.rtD.texture;
    this.blurDirV.set(0, 1.25 / this.qh);
    this.blurMat.uniforms.dir.value = this.blurDirV;
    this.pass(this.blurMat, this.rtC);
    // 第二次宽域扩散
    this.blurMat.uniforms.tex.value = this.rtC.texture;
    this.blurDirH.set(1.65 / this.qw, 0);
    this.blurMat.uniforms.dir.value = this.blurDirH;
    this.pass(this.blurMat, this.rtD);
    this.blurMat.uniforms.tex.value = this.rtD.texture;
    this.blurDirV.set(0, 1.65 / this.qh);
    this.blurMat.uniforms.dir.value = this.blurDirV;
    this.pass(this.blurMat, this.rtC);

    // 4. 终极合成到屏幕（CAS 微锐化 + GPU 冲击波畸变色散 + 双级 Bloom + ACES + 冷暖电影分级）
    this.compMat.uniforms.scene.value = this.rtScene.texture;
    this.compMat.uniforms.bloom.value = this.rtA.texture;
    this.compMat.uniforms.bloomWide.value = this.rtC.texture;
    this.compMat.uniforms.shockCenter.value.set(this.shock.cx, this.shock.cy);
    this.compMat.uniforms.shockProg.value = this.shock.prog;
    this.compMat.uniforms.shockAmp.value = this.shock.amp;
    this.compMat.uniforms.time.value = timeSec;
    this.pass(this.compMat, null);
  }

  dispose() {
    for (const t of [this.rtScene, this.rtA, this.rtB, this.rtC, this.rtD]) t?.dispose?.();
    this.rtScene = this.rtA = this.rtB = this.rtC = this.rtD = null;
    if (this.quad) {
      this.quadScene?.remove?.(this.quad);
      this.quad.geometry?.dispose?.();
      this.quad = null;
    }
    this.brightMat?.dispose?.();
    this.blurMat?.dispose?.();
    this.compMat?.dispose?.();
    this.brightMat = this.blurMat = this.compMat = null;
    this.quadScene = this.quadCam = null;
    this.initialized = false;
    this.enabled = false;
  }
}
