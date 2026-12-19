// 手写后处理管线（vendor 仅含 three 核心，EffectComposer 等 addons 离线不可用）：
// HDR 场景 → 亮度提取 → 可分离高斯模糊 → 合成（Bloom + ACES 色调映射 + 冷暖分级 + 晕影 + 胶片颗粒）
// ?lowfx 时整条链路旁路，直接渲染（弱机/无头截图）

import * as THREE from '../../vendor/three.module.min.js';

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
void main() {
  vec3 c = texture2D(tex, vUv).rgb;
  float l = max(max(c.r, c.g), c.b) * 0.42 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.58;
  // 平滑软膝亮度提取：火光/激光/熔岩弹坑/水面碎阳柔滑溢出泛光，普通受光草地不发糊
  float knee = 0.26;
  float soft = clamp(l - threshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 0.0001);
  float contrib = max(soft, l - threshold) / max(l, 0.0001);
  gl_FragColor = vec4(c * contrib, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tex;
uniform vec2 dir; // (1/w, 0) 或 (0, 1/h)
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(tex, vUv).rgb * 0.227027;
  sum += (texture2D(tex, vUv + dir * 1.3846).rgb + texture2D(tex, vUv - dir * 1.3846).rgb) * 0.3162162;
  sum += (texture2D(tex, vUv + dir * 3.2308).rgb + texture2D(tex, vUv - dir * 3.2308).rgb) * 0.0702703;
  gl_FragColor = vec4(sum, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D scene;
uniform sampler2D bloom;
uniform float bloomStrength;
uniform float time;
uniform vec2 resolution;
varying vec2 vUv;

// Narkowicz ACES 近似（线性空间）
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 c = texture2D(scene, vUv).rgb;
  c += texture2D(bloom, vUv).rgb * bloomStrength;

  // 晕影：边缘轻压暗聚拢视线，不闷暗
  vec2 p = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.38, 0.98, length(p) * 1.24);
  c *= mix(0.80, 1.0, vig);

  // 冷暖电影级分级：冷钢阴影 + 暖金受光面，凸显金属边缘与爆炸火光层次
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * vec3(0.93, 0.99, 1.08), (1.0 - smoothstep(0.0, 0.48, lum)) * 0.26);
  c = mix(c, c * vec3(1.05, 1.00, 0.94), smoothstep(0.36, 0.92, lum) * 0.16);

  c = pow(aces(c * 0.98), vec3(1.0 / 2.2));
  // 中间调轻度饱和度提纯，让水体、植被、矿晶与能量特效更具商业张力
  float gLum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(gLum), c, 1.08), 0.0, 1.0);

  // 在线性空间加入等幅噪声会被伽马转换放大，尤其是战争迷雾的暗部。
  float g = fract(sin(dot(vUv * resolution + mod(time, 10.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(c + g * 0.0075, 1.0);
}`;

export class PostFX {
  constructor(threeRenderer, lowfx = false, msaa = 4) {
    this.r = threeRenderer;
    this.enabled = !lowfx;
    this.msaa = msaa;
    this.initialized = false;
    this.lastW = 2;
    this.lastH = 2;
    if (this.enabled) this.ensurePipeline();
  }

  ensurePipeline() {
    if (this.initialized) return;
    this.initialized = true;
    this.quadCam = new THREE.Camera();
    this.quadScene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quadScene.add(this.quad);
    this.quad.frustumCulled = false;

    const mk = (frag, uniforms = {}) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, uniforms,
    });
    this.brightMat = mk(BRIGHT_FRAG, { tex: { value: null }, threshold: { value: 0.80 } });
    this.blurMat = mk(BLUR_FRAG, { tex: { value: null }, dir: { value: new THREE.Vector2() } });
    this.compMat = mk(COMPOSITE_FRAG, {
      scene: { value: null }, bloom: { value: null }, bloomStrength: { value: 0.44 },
      time: { value: 0 }, resolution: { value: new THREE.Vector2(1, 1) },
    });

    this.halfFloat = this.r.capabilities.isWebGL2;
    this.blurDirH = new THREE.Vector2();
    this.blurDirV = new THREE.Vector2();
    this.createTargets(this.lastW, this.lastH);
  }

  setQuality(enabled, msaa = 4) {
    const wantSamples = this.r.capabilities.isWebGL2 ? msaa : 0;
    const changed = this.enabled !== enabled || this.msaa !== wantSamples;
    this.enabled = enabled;
    this.msaa = wantSamples;
    if (!enabled) {
      for (const t of [this.rtScene, this.rtA, this.rtB]) t?.dispose();
      this.rtScene = this.rtA = this.rtB = null;
      return;
    }
    this.ensurePipeline();
    if (changed || !this.rtScene) this.createTargets(this.lastW, this.lastH);
  }

  createTargets(w, h) {
    this.lastW = Math.max(2, Math.floor(w));
    this.lastH = Math.max(2, Math.floor(h));
    if (!this.initialized) return;
    for (const t of [this.rtScene, this.rtA, this.rtB]) t?.dispose();
    const type = this.halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const opts = { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true };
    const samples = this.r.capabilities.isWebGL2 ? this.msaa : 0;
    this.rtScene = new THREE.WebGLRenderTarget(this.lastW, this.lastH, { ...opts, samples });
    // bloom 用半分辨率
    this.bw = Math.max(1, this.lastW >> 1); this.bh = Math.max(1, this.lastH >> 1);
    const bopts = { ...opts, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(this.bw, this.bh, bopts);
    this.rtB = new THREE.WebGLRenderTarget(this.bw, this.bh, bopts);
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
    // 亮度提取
    this.brightMat.uniforms.tex.value = this.rtScene.texture;
    this.pass(this.brightMat, this.rtA);
    // 两次迭代的高斯模糊（横向→纵向），ping-pong（方向向量预分配，避免每帧 GC）
    for (let i = 0; i < 2; i++) {
      this.blurMat.uniforms.tex.value = this.rtA.texture;
      this.blurDirH.set(1 / this.bw, 0);
      this.blurMat.uniforms.dir.value = this.blurDirH;
      this.pass(this.blurMat, this.rtB);
      this.blurMat.uniforms.tex.value = this.rtB.texture;
      this.blurDirV.set(0, 1 / this.bh);
      this.blurMat.uniforms.dir.value = this.blurDirV;
      this.pass(this.blurMat, this.rtA);
    }
    // 合成到屏幕
    this.compMat.uniforms.scene.value = this.rtScene.texture;
    this.compMat.uniforms.bloom.value = this.rtA.texture;
    this.compMat.uniforms.time.value = timeSec;
    this.pass(this.compMat, null);
  }
}
