// 粒子特效系统：Three.js Points 三批次（加法光晕=火/能量，星芒火花=弹片/跳弹/电弧，有机云团=烟/尘/雾）
// + 序列帧火球、冲击波环与焦土贴花对象池。所有纹理由 Canvas 程序生成，离线可用。

import * as THREE from '../../../vendor/three.module.min.js';
import { applyInstanceAlphaHook } from './decalBatch.js';

function fallbackTex() {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext?.('2d');
  return x ? { c, x } : null;
}

function circleTex(soft = 0.5) {
  const ctx = makeCanvas(64, 64);
  if (!ctx) return fallbackTex();
  const { c, x } = ctx;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 26);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(soft, 'rgba(255,255,255,0.62)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 有机翻滚烟团贴图：多瓣交叠体积云廓 + 顶部受光微亮 / 底部自阴影，告别塑料圆点烟雾
function smokeCloudTex() {
  const S = 128;
  const ctx = makeCanvas(S, S);
  if (!ctx) return fallbackTex();
  const { c, x } = ctx;
  const lobes = [
    [64, 62, 34, 0.72, 245],
    [48, 56, 26, 0.58, 255],
    [80, 58, 25, 0.56, 250],
    [56, 76, 24, 0.55, 200],
    [74, 75, 23, 0.52, 196],
    [62, 46, 22, 0.52, 255],
    [44, 68, 20, 0.44, 212],
    [84, 68, 19, 0.42, 208],
  ];
  for (const [cx, cy, r, alpha, lum] of lobes) {
    const g = x.createRadialGradient(cx - r * 0.16, cy - r * 0.22, r * 0.08, cx, cy, r);
    g.addColorStop(0, `rgba(${lum},${lum},${lum},${alpha})`);
    g.addColorStop(0.55, `rgba(${Math.round(lum * 0.86)},${Math.round(lum * 0.85)},${Math.round(lum * 0.84)},${alpha * 0.58})`);
    g.addColorStop(1, 'rgba(180,180,180,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  }
  // 边缘轻度湍流缺口，让翻滚边缘自然碎散
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.35;
    const rx = 64 + Math.cos(a) * 44, ry = 64 + Math.sin(a) * 44;
    const g = x.createRadialGradient(rx, ry, 0, rx, ry, 16);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(rx, ry, 16, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 锐利星芒火花贴图：炽热白芯 + 十字衍射星芒 + 菱形外晕（跳弹/电弧/矿石反光/爆炸弹片专属）
function sparkStarTex() {
  const S = 64;
  const ctx = makeCanvas(S, S);
  if (!ctx) return fallbackTex();
  const { c, x } = ctx;
  x.translate(32, 32);
  // 紧致辉光核
  const halo = x.createRadialGradient(0, 0, 0, 0, 0, 22);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.24, 'rgba(255,255,255,0.82)');
  halo.addColorStop(0.58, 'rgba(255,255,255,0.22)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = halo;
  x.fillRect(-26, -26, 52, 52);
  // 锐利主十字芒 + 次斜芒
  for (const [rot, len, w, a] of [[0, 25, 2.8, 0.92], [Math.PI / 2, 25, 2.8, 0.92], [Math.PI / 4, 15, 1.8, 0.45], [-Math.PI / 4, 15, 1.8, 0.45]]) {
    x.save();
    x.rotate(rot);
    const g = x.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.42, `rgba(255,255,255,${a * 0.65})`);
    g.addColorStop(0.5, `rgba(255,255,255,${a})`);
    g.addColorStop(0.58, `rgba(255,255,255,${a * 0.65})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(-len, -w * 0.5, len * 2, w);
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 柔边羽化冲击波环贴图：锐利高亮前沿 + 向内渐隐气流尾迹 + 微弱放射能量纹（彻底告别硬边几何甜甜圈）
function shockwaveTex() {
  const S = 128;
  const ctx = makeCanvas(S, S);
  if (!ctx) return fallbackTex();
  const { c, x } = ctx;
  const g = x.createRadialGradient(64, 64, 28, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.06)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.93, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  // 细碎放射状气流扰动（让冲击波边缘有高速压缩空气质感）
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.08;
    const rx = 64 + Math.cos(a) * 53, ry = 64 + Math.sin(a) * 53;
    const dg = x.createRadialGradient(rx, ry, 0, rx, ry, 5 + (i % 3) * 2.5);
    dg.addColorStop(0, 'rgba(0,0,0,0.38)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = dg;
    x.beginPath(); x.arc(rx, ry, 8, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function scorchTex() {
  const ctx = makeCanvas(128, 128);
  if (!ctx) return fallbackTex();
  const { c, x } = ctx;
  const g = x.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(6,5,4,0.90)');
  g.addColorStop(0.45, 'rgba(12,9,6,0.62)');
  g.addColorStop(0.76, 'rgba(20,15,11,0.26)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  // 烧灼飞溅斑点与辐射裂痕
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + (i % 3) * 0.14, r = 18 + (i % 5) * 9;
    x.fillStyle = `rgba(10,8,5,${0.14 + (i % 4) * 0.05})`;
    x.beginPath();
    x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + (i % 5) * 1.3, 0, 7);
    x.fill();
  }
  return new THREE.CanvasTexture(c);
}

// 程序生成爆炸序列帧图集：10 帧电影级火球翻滚（刺目白核 → 炽橙湍流 → 深红暗烟消散）
function explosionAtlas() {
  const FR = 10, S = 160;
  const ctx = makeCanvas(S * FR, S);
  if (!ctx) return fallbackTex();
  const { c: cv, x: c } = ctx;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let f = 0; f < FR; f++) {
    const k = f / (FR - 1);
    const cx = f * S + S / 2, cy = S / 2;
    const R = S * (0.16 + 0.20 * Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.6));
    const canClip = !!(c.save && c.rect && c.clip && c.restore);
    if (canClip) {
      c.save();
      c.beginPath();
      c.rect(f * S, 0, S, S);
      c.clip();
    }
    // 外缘深红翻涌火团（严格约束在单帧安全半径内，零方形裁切硬边与跨帧渗色）
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2;
      const br = R * (0.20 + rnd() * 0.26) * (1 - k * 0.24);
      const maxRr = Math.max(2, S * 0.44 - br);
      const rr = Math.min(maxRr, Math.pow(rnd(), 0.58) * R * (0.36 + k * 0.64));
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr * (1 - k * 0.22);
      const hue = 48 - k * 44 - rnd() * 14;
      const light = 0.86 - k * 0.58 + rnd() * 0.09;
      const g = c.createRadialGradient(x, y, 0, x, y, Math.max(2, br));
      g.addColorStop(0, `hsla(${hue},98%,${light * 100}%,${0.84 * (1 - k * 0.72)})`);
      g.addColorStop(0.6, `hsla(${hue - 10},94%,${light * 60}%,${0.42 * (1 - k * 0.74)})`);
      g.addColorStop(1, `hsla(${hue - 18},90%,${light * 36}%,0)`);
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, br, 0, 7); c.fill();
    }
    // 耀眼白热核心（仅前 4 帧瞬亮，避免整团过曝成纯白球而掩盖火焰层次）
    if (k < 0.42) {
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.56);
      const kk = 1 - k / 0.42;
      g.addColorStop(0, `rgba(255,252,226,${0.92 * kk})`);
      g.addColorStop(0.45, `rgba(255,196,92,${0.58 * kk})`);
      g.addColorStop(1, 'rgba(255,112,20,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(cx, cy, R * 0.62, 0, 7); c.fill();
    }
    // 单帧边缘柔羽化罩：确保接近帧边界处 alpha 平滑归零，彻底消除爆炸方框边
    const prevComp = c.globalCompositeOperation;
    c.globalCompositeOperation = 'destination-in';
    const mask = c.createRadialGradient(cx, cy, S * 0.24, cx, cy, S * 0.48);
    mask.addColorStop(0, 'rgba(255,255,255,1)');
    mask.addColorStop(0.74, 'rgba(255,255,255,0.82)');
    mask.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = mask;
    c.fillRect?.(f * S, 0, S, S);
    if (canClip) c.restore();
    else c.globalCompositeOperation = prevComp || 'source-over';
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const VERT = /* glsl */`
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
attribute float aRot;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vRot;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(320.0, aSize * uScale / max(0.1, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform sampler2D map;
varying vec3 vColor;
varying float vAlpha;
varying float vRot;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float cs = cos(vRot), sn = sin(vRot);
  vec2 ruv = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs) + 0.5;
  vec4 t = texture2D(map, ruv);
  gl_FragColor = vec4(vColor * t.rgb, vAlpha * t.a);
  if (gl_FragColor.a < 0.004) discard;
}`;

class Layer {
  constructor(scene, max, blending, map, renderOrder) {
    this.max = max;
    this.wi = 0; // 满载环形覆写指针
    this.lastN = 0; // V204: 追踪上一帧活跃粒子数，空闲层跳过无效 GPU VBO 上传
    this.parts = [];
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.rot = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        map: { value: map },
        uScale: { value: 600 },
      },
      transparent: true, depthWrite: false, blending,
    });
    this.scene = scene;
    this.map = map;
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    scene.add(this.points);
  }

  dispose() {
    this.scene?.remove?.(this.points);
    this.geo?.dispose?.();
    this.mat?.dispose?.();
    this.map?.dispose?.();
    this.parts.length = 0;
  }
}

const _ringInstColor = new THREE.Color();

export class Particles {
  // budget：粒子总预算系数（?lowfx 弱机降档），环境粒子（尘/烟迹/烟囱）按比例抽稀
  constructor(scene, budget = 1) {
    this.scene = scene;
    this.budget = budget;
    this.dyn = 1; // 运行时动态降档系数（帧率自适应，setBudgetFactor 驱动）
    this.add = new Layer(scene, Math.max(400, Math.round(2200 * budget)), THREE.AdditiveBlending, circleTex(0.35), 8);
    this.sparks = new Layer(scene, Math.max(260, Math.round(1400 * budget)), THREE.AdditiveBlending, sparkStarTex(), 9);
    this.smoke = new Layer(scene, Math.max(200, Math.round(1250 * budget)), THREE.NormalBlending, smokeCloudTex(), 7);
    this.layers = [this.add, this.sparks, this.smoke];
    // GPU InstancedMesh 焦土贴花池（40 槽共用 1 次 Draw Call + 逐实例平滑透明度衰减）
    this.decalTex = scorchTex();
    this.decalGeo = new THREE.CircleGeometry(1, 22);
    this.decalAlphaArr = new Float32Array(40);
    this.decalAlphaAttr = new THREE.InstancedBufferAttribute(this.decalAlphaArr, 1).setUsage(THREE.DynamicDrawUsage);
    this.decalGeo.setAttribute('aAlpha', this.decalAlphaAttr);
    this.decalMat = new THREE.MeshBasicMaterial({ map: this.decalTex, transparent: true, depthWrite: false, opacity: 1 });
    applyInstanceAlphaHook(this.decalMat);
    this.decalInst = new THREE.InstancedMesh(this.decalGeo, this.decalMat, 40);
    this.decalInst.renderOrder = 2;
    this.decalInst.count = 0;
    this.decalInst.visible = false;
    this.decalInst.frustumCulled = false;
    this.decalInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.decalInst);
    this.decals = [];
    this.decalI = 0;
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Object3D();
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.015 + (i % 10) * 0.001;
      m.visible = false;
      m.material = { opacity: 0 };
      this.decals.push({ m, ttl: 0, max: 1, baseR: 1 });
    }
    // GPU InstancedMesh 冲击波环池（20 槽共用 1 次 Draw Call + 1 材质，加法混合下 RGB 乘以 alpha 数学等价）
    this.ringTex = shockwaveTex();
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      map: this.ringTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 1,
    });
    this.ringInst = new THREE.InstancedMesh(this.ringGeo, this.ringMat, 20);
    this.ringInst.renderOrder = 9;
    this.ringInst.count = 0;
    this.ringInst.visible = false;
    this.ringInst.frustumCulled = false;
    this.ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.ringInst);
    this.rings = [];
    this.ringI = 0;
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Object3D();
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.material = { color: new THREE.Color(0xffc890), opacity: 0 };
      this.rings.push({ m, ttl: 0, max: 1, r0: 0.3, r1: 2 });
    }
    // 爆炸序列帧精灵池（图集 UV 按帧切换，广告牌朝向相机）
    this.atlas = explosionAtlas();
    this.frames = [];
    for (let f = 0; f < 10; f++) {
      const geo = new THREE.PlaneGeometry(1, 1);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, (f + uv.getX(i)) / 10);
      }
      this.frames.push(geo);
    }
    this.sprites = [];
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(
        this.frames[0],
        new THREE.MeshBasicMaterial({ map: this.atlas, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
      );
      m.rotation.x = 0;
      m.visible = false;
      m.renderOrder = 10;
      scene.add(m);
      this.sprites.push({ m, t: 0, dur: 1, r: 1 });
    }
    this.spriteI = 0;
    this.cam = null;
    this.groundAt = null;
    this.dustCol0 = 0x766a58;
    this.dustCol1 = 0x453e33;
    this.dustAlpha = 0.24;
  }

  setTerrainHeightFn(fn) {
    this.groundAt = typeof fn === 'function' ? fn : null;
  }

  setDustPalette(col0 = 0x766a58, col1 = 0x453e33, alpha = 0.24) {
    this.dustCol0 = col0;
    this.dustCol1 = col1;
    this.dustAlpha = alpha;
  }

  groundY(x, z) {
    return this.groundAt ? Math.max(0, this.groundAt(x, z) || 0) : 0;
  }

  reset() {
    for (const layer of this.layers) {
      layer.parts.length = layer.wi = layer.lastN = 0;
      layer.geo.setDrawRange(0, 0);
    }
    for (const pool of [this.rings, this.decals, this.sprites]) {
      for (const entry of pool) entry.m.visible = false;
    }
    if (this.ringInst) { this.ringInst.count = 0; this.ringInst.visible = false; }
    if (this.decalInst) { this.decalInst.count = 0; this.decalInst.visible = false; }
    this.ringI = this.decalI = this.spriteI = 0;
  }

  _syncRingsInst() {
    if (!this.ringInst) return;
    let n = 0;
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.m.updateMatrix();
      this.ringInst.setMatrixAt(n, r.m.matrix);
      const a = Math.max(0, r.m.material.opacity ?? 0.72);
      const c = r.m.material.color;
      _ringInstColor.setRGB(c.r * a, c.g * a, c.b * a);
      this.ringInst.setColorAt(n, _ringInstColor);
      n++;
    }
    this.ringInst.count = n;
    this.ringInst.visible = n > 0;
    if (n > 0) {
      this.ringInst.instanceMatrix.needsUpdate = true;
      if (this.ringInst.instanceColor) this.ringInst.instanceColor.needsUpdate = true;
    }
  }

  _syncDecalsInst() {
    if (!this.decalInst) return;
    let n = 0;
    for (const d of this.decals) {
      if (!d.m.visible) continue;
      d.m.updateMatrix();
      this.decalInst.setMatrixAt(n, d.m.matrix);
      this.decalAlphaArr[n] = Math.max(0, d.m.material.opacity ?? 0.85);
      n++;
    }
    this.decalInst.count = n;
    this.decalInst.visible = n > 0;
    if (n > 0) {
      this.decalInst.instanceMatrix.needsUpdate = true;
      this.decalAlphaAttr.needsUpdate = true;
    }
  }

  setCamera(cam3) { this.cam = cam3; }

  // 帧率自适应降档：dyn<1 时全粒子按比例抽稀（single gate，爆炸略薄但不出戏）
  setBudgetFactor(f) { this.dyn = Math.max(0, Math.min(1, f)); }

  fireball(x, z, r, dur = 0.55, alt = null) {
    const s = this.sprites[this.spriteI++ % this.sprites.length];
    s.t = 0; s.dur = dur; s.r = r;
    const gy = this.groundY(x, z);
    s.m.position.set(x, alt != null ? alt : (gy + r * 0.48 + 0.24), z);
    s.m.visible = true;
  }

  setViewScale(hpx, fovDeg) {
    const s = hpx * 0.5 / Math.tan(fovDeg * Math.PI / 360);
    for (const layer of this.layers) layer.mat.uniforms.uScale.value = s;
  }

  spawn(o) {
    if (this.dyn < 1 && Math.random() > this.dyn) return; // 动态降档抽稀
    const layer = o.layer === 'smoke' ? this.smoke : o.layer === 'spark' ? this.sparks : this.add;
    const p = {
      x: o.x, y: o.y ?? 0.3, z: o.z,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      life: o.life, max: o.life,
      s0: o.size, s1: o.sizeEnd ?? o.size,
      c0: o.col0, c1: o.col1 ?? o.col0,
      a: o.alpha ?? 1,
      grav: o.grav || 0, drag: o.drag || 0,
      rot: o.rot ?? Math.random() * Math.PI * 2,
      spin: o.spin ?? (o.layer === 'smoke' ? (Math.random() - 0.5) * 1.4 : (Math.random() - 0.5) * 3.2),
      bounce: !!o.bounce,
    };
    // 预算满载时环形覆写最老粒子：shift 是 O(n)，满载风暴时每帧几十次 shift 会顶成尖刺
    if (layer.parts.length >= layer.max) {
      layer.parts[layer.wi % layer.max] = p;
      layer.wi = (layer.wi + 1) % layer.max;
    } else {
      layer.parts.push(p);
    }
  }

  ring(x, z, r0, r1, color, life = 0.45) {
    const r = this.rings[this.ringI++ % this.rings.length];
    r.m.position.set(x, this.groundY(x, z) + 0.065, z);
    r.m.scale.setScalar(r0);
    r.m.material.color.setHex(color);
    r.m.material.opacity = 0.72;
    r.r0 = r0; r.r1 = r1;
    r.ttl = r.max = life;
    r.m.visible = true;
    this._syncRingsInst();
  }

  scorch(x, z, r) {
    const d = this.decals[this.decalI++ % this.decals.length];
    const baseOff = d.baseY ?? (d.baseY = d.m.position.y);
    d.m.position.set(x, this.groundY(x, z) + baseOff, z);
    d.baseR = r;
    d.m.scale.setScalar(r);
    d.m.rotation.z = Math.random() * Math.PI * 2;
    d.m.material.opacity = 0.85;
    d.ttl = d.max = 40 + Math.random() * 15;
    d.m.visible = true;
    this._syncDecalsInst();
  }

  // ---------- 商业级 5 层复合战斗预设 ----------
  explosion(x, z, r = 0.6, inWater = false) {
    if (inWater) {
      // 水面命中：通透晶莹水花柱 + 水珠飞溅 + 双重扩散涟漪（克制核心叠加亮度防过曝成白团）
      this.spawn({ x, y: 0.35, z, life: 0.16, size: r * 1.45, sizeEnd: r * 2.2, col0: 0x9cd8ee, col1: 0x4288a8, alpha: 0.52 });
      for (let i = 0; i < Math.round(7 + r * 6); i++) {
        const a = Math.random() * Math.PI * 2, sp = (0.45 + Math.random() * 1.2) * r;
        this.spawn({
          layer: 'smoke', x, y: 0.12, z, vx: Math.cos(a) * sp, vy: 1.9 + Math.random() * 2.2, vz: Math.sin(a) * sp,
          life: 0.55 + Math.random() * 0.42, size: r * 0.42, sizeEnd: r * 1.18, col0: 0xaad2e4, col1: 0x5c8fa8, alpha: 0.42, grav: -4.2, drag: 1.1,
        });
      }
      for (let i = 0; i < Math.round(12 + r * 10); i++) {
        const a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 1.8) * r;
        this.spawn({
          layer: 'spark', x, y: 0.15, z, vx: Math.cos(a) * sp, vy: 2.6 + Math.random() * 3.1, vz: Math.sin(a) * sp,
          life: 0.45 + Math.random() * 0.35, size: 0.14, sizeEnd: 0.04, col0: 0xffffff, col1: 0x7fd6f5, alpha: 0.95, grav: -8.5,
        });
      }
      this.ring(x, z, 0.22, r * 2.5, 0xd8f4ff, 0.46);
      this.ring(x, z, 0.42, r * 3.4, 0x86d0eb, 0.72);
      return;
    }

    // 1) 短促高亮爆闪 + 10 帧层次感火球精灵（V63 贴合高地地形海拔，绝不埋入高原地下）
    const gy = this.groundY(x, z);
    this.fireball(x, z, r * 1.42, 0.52 + r * 0.12);
    this.spawn({ x, y: gy + 0.42, z, life: 0.08, size: r * 1.45, sizeEnd: r * 2.1, col0: 0xfff4c4, col1: 0xff7018, alpha: 0.92 });
    this.spawn({ layer: 'spark', x, y: gy + 0.48, z, life: 0.12, size: r * 1.65, sizeEnd: r * 0.35, col0: 0xffffff, col1: 0xffb848, alpha: 0.9 });

    // 2) 翻涌橙红火舌
    const nFire = Math.round(9 + r * 8);
    for (let i = 0; i < nFire; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.85 + Math.random() * 2.5) * r;
      this.spawn({
        x, y: gy + 0.28 + Math.random() * 0.38, z,
        vx: Math.cos(a) * sp, vy: 1.3 + Math.random() * 2.5, vz: Math.sin(a) * sp,
        life: 0.34 + Math.random() * 0.42, size: r * 0.42, sizeEnd: r * (0.95 + Math.random() * 0.7),
        col0: 0xffbe52, col1: 0x9e1804, alpha: 0.85, grav: -2.0, drag: 2.2,
      });
    }

    // 3) 物理反弹金属弹片星芒火花（飞射半径更宽、落地弹跳！）
    const nSpark = Math.round(16 + r * 16);
    for (let i = 0; i < nSpark; i++) {
      const a = Math.random() * Math.PI * 2, sp = (3.0 + Math.random() * 6.8) * Math.max(0.75, r);
      this.spawn({
        layer: 'spark', x: x + Math.cos(a) * r * 0.3, y: gy + 0.36, z: z + Math.sin(a) * r * 0.3,
        vx: Math.cos(a) * sp, vy: 2.8 + Math.random() * 5.4, vz: Math.sin(a) * sp,
        life: 0.42 + Math.random() * 0.52, size: 0.22 + Math.random() * 0.10, sizeEnd: 0.04,
        col0: 0xfff6c4, col1: 0xff520a, alpha: 1, grav: -11.5, drag: 0.55, bounce: true,
      });
    }

    // 4) 浓郁有机翻滚黑烟云柱 + 低空贴地激尘裙边（与火球形成强烈电影明暗对比）
    const nSmoke = Math.round(9 + r * 9);
    for (let i = 0; i < nSmoke; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.45 + Math.random() * 1.45) * r;
      this.spawn({
        layer: 'smoke', x: x + Math.cos(a) * r * 0.35, y: gy + 0.48 + Math.random() * 0.65, z: z + Math.sin(a) * r * 0.35,
        vx: Math.cos(a) * sp, vy: 1.05 + Math.random() * 1.55, vz: Math.sin(a) * sp,
        life: 1.35 + Math.random() * 1.35, size: r * 0.92, sizeEnd: r * (2.5 + Math.random() * 1.2),
        col0: 0x3b3632, col1: 0x151312, alpha: 0.64, grav: -0.35, drag: 1.05,
      });
    }
    const nDust = Math.round(6 + r * 6);
    for (let i = 0; i < nDust; i++) {
      const a = (i / nDust) * Math.PI * 2 + Math.random() * 0.35, sp = (1.9 + Math.random() * 1.6) * r;
      this.spawn({
        layer: 'smoke', x: x + Math.cos(a) * r * 0.45, y: gy + 0.14, z: z + Math.sin(a) * r * 0.45,
        vx: Math.cos(a) * sp, vy: 0.24 + Math.random() * 0.34, vz: Math.sin(a) * sp,
        life: 0.8 + Math.random() * 0.5, size: r * 0.55, sizeEnd: r * 1.65,
        col0: 0x766854, col1: 0x3c342b, alpha: 0.38, grav: -0.06, drag: 2.0,
      });
    }

    // 5) 双层羽化冲击波（瞬时暖金热浪 + 柔和扩散气压波）
    this.ring(x, z, 0.25, r * 2.0, 0xffe4a0, 0.24);
    this.ring(x, z, 0.38, r * 2.75, 0xff9442, 0.46);
    this.scorch(x, z, r * 1.4);
  }

  muzzle(x, z, dir, big, alt = 0.4) {
    this.fireball(x, z, big ? 0.62 : 0.34, 0.16, alt);
    // 锐利炮口星芒核心
    this.spawn({
      layer: 'spark', x, y: alt, z, life: 0.11, size: big ? 0.85 : 0.46, sizeEnd: 0.1,
      col0: 0xffffff, col1: 0xffb84d, alpha: 0.98,
    });
    // 出膛翻滚硝烟团
    for (let i = 0; i < (big ? 2 : 1); i++) {
      const a = dir + (Math.random() - 0.5) * 0.45;
      this.spawn({
        layer: 'smoke', x: x + Math.cos(dir) * 0.22, y: alt, z: z + Math.sin(dir) * 0.22,
        vx: Math.cos(a) * (1.4 + i * 0.7), vy: 0.28 + Math.random() * 0.2, vz: Math.sin(a) * (1.4 + i * 0.7),
        life: 0.52 + Math.random() * 0.25, size: big ? 0.22 : 0.14, sizeEnd: big ? 0.72 : 0.48,
        col0: 0xc2beb6, col1: 0x625e57, alpha: 0.34, drag: 2.6,
      });
    }
    // 定向出膛火星喷射
    for (let i = 0; i < (big ? 7 : 4); i++) {
      const a = dir + (Math.random() - 0.5) * 0.68, sp = 3.2 + Math.random() * 4.8;
      this.spawn({
        layer: 'spark', x, y: alt - 0.03, z, vx: Math.cos(a) * sp, vy: 0.5 + Math.random() * 1.2, vz: Math.sin(a) * sp,
        life: 0.14 + Math.random() * 0.14, size: big ? 0.14 : 0.10, sizeEnd: 0.03,
        col0: 0xfff2b2, col1: 0xff6a14, alpha: 1, grav: -5.5, bounce: big,
      });
    }
    // 重炮贴地炮口冲击波扬尘 + 侧向抛射黄铜弹壳跳弹（增强重型坦克开炮厚重机械手感）
    const gy = this.groundY(x, z);
    if (big && alt <= gy + 0.75) {
      this.ring(x + Math.cos(dir) * 0.2, z + Math.sin(dir) * 0.2, 0.14, 0.95, 0xffd28a, 0.2);
      for (let i = 0; i < 4; i++) {
        const a = dir + (i - 1.5) * 0.7 + (Math.random() - 0.5) * 0.3;
        this.spawn({
          layer: 'smoke', x: x + Math.cos(a) * 0.25, y: gy + 0.09, z: z + Math.sin(a) * 0.25,
          vx: Math.cos(a) * 1.5, vy: 0.18 + Math.random() * 0.2, vz: Math.sin(a) * 1.5,
          life: 0.52, size: 0.24, sizeEnd: 0.68, col0: 0x867864, col1: 0x4c4338, alpha: 0.26, drag: 2.5,
        });
      }
      // 侧向抛壳（黄铜壳在地上弹跳闪光）
      const ejectA = dir + Math.PI * 0.56 + (Math.random() - 0.5) * 0.24;
      for (let i = 0; i < 2; i++) {
        const sp = 1.4 + Math.random() * 1.1;
        this.spawn({
          layer: 'spark',
          x: x - Math.cos(dir) * 0.32, y: alt + 0.08, z: z - Math.sin(dir) * 0.32,
          vx: Math.cos(ejectA + i * 0.15) * sp, vy: 2.1 + Math.random() * 0.9, vz: Math.sin(ejectA + i * 0.15) * sp,
          life: 0.65 + Math.random() * 0.22, size: 0.11, sizeEnd: 0.08,
          col0: 0xffea94, col1: 0xb47f24, alpha: 0.96, grav: -11.5, drag: 0.35, bounce: true,
        });
      }
    }
  }

  impact(x, z, color = 0xffd080, energy = false) {
    const gy = this.groundY(x, z);
    this.spawn({ layer: 'spark', x, y: gy + 0.36, z, life: 0.12, size: energy ? 0.56 : 0.42, sizeEnd: 0.08, col0: 0xffffff, col1: color, alpha: 1 });
    this.spawn({ x, y: gy + 0.34, z, life: 0.12, size: 0.36, sizeEnd: 0.12, col0: color, alpha: 0.85 });
    const count = energy ? 7 : 6;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, sp = 2.4 + Math.random() * 3.4;
      this.spawn({
        layer: 'spark', x, y: gy + 0.3, z, vx: Math.cos(a) * sp, vy: 1.6 + Math.random() * 2.6, vz: Math.sin(a) * sp,
        life: 0.20 + Math.random() * 0.18, size: 0.12, sizeEnd: 0.03,
        col0: 0xffffff, col1: energy ? color : 0xff6814, alpha: 1, grav: -10.5, bounce: true,
      });
    }
    this.spawn({
      layer: 'smoke', x, y: gy + 0.24, z, vx: (Math.random() - 0.5) * 0.5, vy: 0.45, vz: (Math.random() - 0.5) * 0.5,
      life: 0.42, size: 0.16, sizeEnd: 0.48, col0: energy ? 0x8aa8bc : 0x7c7264, col1: 0x2a2622, alpha: 0.28, drag: 1.8,
    });
  }

  trail(x, z, kind = 'missile', y = null, color = 0xffc470) {
    if (this.budget < 1 && Math.random() > this.budget) return; // 低配抽稀环境粒子
    const py = y ?? (0.3 + Math.random() * 0.14);
    if (kind === 'plasma') {
      this.spawn({
        layer: 'spark', x, y: py, z,
        vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.25, vz: (Math.random() - 0.5) * 0.35,
        life: 0.22 + Math.random() * 0.14, size: 0.16, sizeEnd: 0.03,
        col0: 0xffffff, col1: color, alpha: 0.88,
      });
      return;
    }
    this.spawn({
      layer: 'smoke', x, y: py, z,
      vx: (Math.random() - 0.5) * 0.32, vy: 0.24 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.32,
      life: 0.68 + Math.random() * 0.48, size: 0.16, sizeEnd: 0.56 + Math.random() * 0.26,
      col0: 0xc2beb6, col1: 0x5c5954, alpha: 0.36, grav: -0.18, drag: 0.9,
    });
    if (kind === 'missile') {
      this.spawn({
        layer: 'spark', x, y: py, z,
        vx: (Math.random() - 0.5) * 0.45, vy: (Math.random() - 0.5) * 0.3, vz: (Math.random() - 0.5) * 0.45,
        life: 0.14 + Math.random() * 0.08, size: 0.15, sizeEnd: 0.03,
        col0: 0xfff2c0, col1: 0xff6a18, alpha: 0.9,
      });
    }
  }

  dust(x, z) {
    if (this.budget < 1 && Math.random() > this.budget) return; // 低配抽稀环境粒子
    this.spawn({
      layer: 'smoke', x, y: this.groundY(x, z) + 0.11, z,
      vx: (Math.random() - 0.5) * 0.42, vy: 0.28 + Math.random() * 0.32, vz: (Math.random() - 0.5) * 0.42,
      life: 0.56 + Math.random() * 0.4, size: 0.18, sizeEnd: 0.62 + Math.random() * 0.3,
      col0: this.dustCol0, col1: this.dustCol1, alpha: this.dustAlpha, grav: -0.08, drag: 1.3,
    });
  }

  buildDust(x, z, r) {
    const gy = this.groundY(x, z);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, rr = r * (0.3 + Math.random() * 0.5);
      this.spawn({
        layer: 'smoke', x: x + Math.cos(a) * rr, y: gy + 0.1, z: z + Math.sin(a) * rr,
        vx: Math.cos(a) * 1.25, vy: 0.4 + Math.random() * 0.5, vz: Math.sin(a) * 1.25,
        life: 0.85 + Math.random() * 0.6, size: 0.34, sizeEnd: 1.08 + Math.random() * 0.6,
        col0: this.dustCol0, col1: this.dustCol1, alpha: Math.min(0.42, this.dustAlpha + 0.12), grav: -0.1, drag: 2,
      });
    }
  }

  chimney(x, y, z) {
    if (this.budget < 1 && Math.random() > this.budget) return; // 低配抽稀环境粒子
    this.spawn({
      layer: 'smoke', x, y, z,
      vx: 0.28 + Math.random() * 0.22, vy: 0.58 + Math.random() * 0.32, vz: (Math.random() - 0.5) * 0.22,
      life: 1.7 + Math.random() * 1.2, size: 0.15, sizeEnd: 0.66 + Math.random() * 0.38,
      col0: 0xa2a09a, col1: 0x4e4e4a, alpha: 0.25, grav: -0.1, drag: 0.45,
    });
  }

  update(dt) {
    // 爆炸序列帧精灵推进（广告牌朝向相机）
    for (const s of this.sprites) {
      if (!s.m.visible) continue;
      s.t += dt;
      const k = s.t / s.dur;
      if (k >= 1) { s.m.visible = false; continue; }
      const f = Math.min(9, Math.floor(k * 10));
      s.m.geometry = this.frames[f];
      if (this.cam) s.m.quaternion.copy(this.cam.quaternion);
      s.m.scale.setScalar(s.r * (0.85 + k * 1.15));
      s.m.material.opacity = 1 - Math.max(0, k - 0.55) / 0.45;
    }
    for (const layer of this.layers) {
      const { parts, pos, col, size, alpha, rot, geo } = layer;
      let n = 0;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        if ((p.life -= dt) <= 0) {
          const last = parts.length - 1;
          if (i !== last) parts[i] = parts[last];
          parts.pop();
          continue;
        }
        const damp = Math.max(0, 1 - p.drag * dt);
        p.vx *= damp; p.vz *= damp; p.vy *= damp;
        p.vy += p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += p.spin * dt;
        const floorY = this.groundAt ? (this.groundY(p.x, p.z) + 0.05) : 0.05;
        if (p.y < floorY && p.grav < 0) {
          p.y = floorY;
          if (p.bounce && p.vy < -0.6) {
            p.vy = -p.vy * 0.42;
            p.vx *= 0.72;
            p.vz *= 0.72;
          } else {
            p.vy = 0;
          }
        }
        const k = 1 - p.life / p.max;
        pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
        col[n * 3] = (p.c0 >> 16 & 255) / 255 + (((p.c1 >> 16 & 255) / 255) - ((p.c0 >> 16 & 255) / 255)) * k;
        col[n * 3 + 1] = (p.c0 >> 8 & 255) / 255 + (((p.c1 >> 8 & 255) / 255) - ((p.c0 >> 8 & 255) / 255)) * k;
        col[n * 3 + 2] = (p.c0 & 255) / 255 + (((p.c1 & 255) / 255) - ((p.c0 & 255) / 255)) * k;
        size[n] = p.s0 + (p.s1 - p.s0) * k;
        alpha[n] = p.a * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
        rot[n] = p.rot;
        n++;
      }
      geo.setDrawRange(0, n);
      // V204: 空闲粒子层零 GPU 上传，活跃粒子层仅按活跃段 n * itemSize 上传 VBO，削减百 KB/帧无效带宽
      if (n > 0) {
        const attrs = [
          geo.attributes.position,
          geo.attributes.aColor,
          geo.attributes.aSize,
          geo.attributes.aAlpha,
          geo.attributes.aRot,
        ];
        for (const attr of attrs) {
          const count = n * attr.itemSize;
          if (typeof attr.clearUpdateRanges === 'function' && typeof attr.addUpdateRange === 'function') {
            attr.clearUpdateRanges();
            attr.addUpdateRange(0, count);
          } else if (attr.updateRange) {
            attr.updateRange.offset = 0;
            attr.updateRange.count = count;
          }
          attr.needsUpdate = true;
        }
      }
      layer.lastN = n;
    }
    // 冲击波环（羽化渐变渐隐，同步 GPU InstancedMesh）
    let ringsDirty = false;
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      ringsDirty = true;
      if ((r.ttl -= dt) <= 0) { r.m.visible = false; continue; }
      const k = 1 - r.ttl / r.max;
      r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * k);
      r.m.material.opacity = (1 - k) * (1 - k * 0.45) * 0.72;
    }
    if (ringsDirty) this._syncRingsInst();
    // 焦土贴花（逐实例透明度平滑淡出）
    let decalsDirty = false;
    for (const d of this.decals) {
      if (!d.m.visible) continue;
      if ((d.ttl -= dt) <= 0) { d.m.visible = false; decalsDirty = true; continue; }
      if (d.ttl < 8) {
        d.m.material.opacity = 0.85 * (d.ttl / 8);
        decalsDirty = true;
      }
    }
    if (decalsDirty) this._syncDecalsInst();
  }

  dispose() {
    for (const layer of this.layers || []) layer?.dispose?.();
    this.layers = [];
    this.add = this.sparks = this.smoke = null;
    if (this.decalInst) {
      this.scene?.remove?.(this.decalInst);
      this.decalInst.dispose?.();
      this.decalInst = null;
    }
    this.decalMat?.dispose?.();
    this.decalMat = null;
    this.decals = [];
    this.decalGeo?.dispose?.();
    this.decalGeo = null;
    this.decalTex?.dispose?.();
    this.decalTex = null;
    if (this.ringInst) {
      this.scene?.remove?.(this.ringInst);
      this.ringInst.dispose?.();
      this.ringInst = null;
    }
    this.ringMat?.dispose?.();
    this.ringMat = null;
    this.rings = [];
    this.ringGeo?.dispose?.();
    this.ringGeo = null;
    this.ringTex?.dispose?.();
    this.ringTex = null;
    for (const s of this.sprites || []) {
      this.scene?.remove?.(s.m);
      s.m?.material?.dispose?.();
    }
    this.sprites = [];
    for (const geo of this.frames || []) geo?.dispose?.();
    this.frames = [];
    this.atlas?.dispose?.();
    this.atlas = null;
  }
}
