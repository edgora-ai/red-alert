// 次时代高精度 CAD 风格 3D 英雄模型库
// 核心技术：倒角挤出装甲板 (ExtrudeGeometry bevel)、32段车削曲面 (LatheGeometry)、
// 液压管线与桁架 (TubeGeometry)、独立机械内构骨架 + 自定义 GLSL 菲涅尔六边形全息护盾着色器
// 统一规范：原点为中心、地面单位 y=0 落地、车头朝 +X、1 单位 = 1 瓦片

import * as THREE from '../../vendor/three.module.min.js';
import { armorPbr } from './textures.js';
import { PAINT_HEX } from '../sim/roster.js';

const DARK = 0x181d24;
const GUNMETAL = 0x2c3540;
const CHROME = 0xb8c8d8;
const COPPER = 0xc97f3b;

function heroPalette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  const accentHex = isP ? 0x38ecff : isE ? 0xff4c29 : (PAINT_HEX[side] ?? 0xffd268);
  return {
    paint: isP ? 0x1a74d8 : isE ? 0xc82b22 : (PAINT_HEX[side] ?? 0xb89c54),
    paintDark: isP ? 0x11498a : isE ? 0x7c1c18 : 0x5c4c2a,
    trim: isP ? 0xdce8f2 : isE ? 0xe9b06e : 0xe4d9b5,
    deep: isP ? 0x243b54 : isE ? 0x4b1f20 : 0x3d4854,
    steel: 0x5d6e82,
    carbon: 0x18202a,
    ink: 0x0f1620,
    glass: isP ? 0x123850 : 0x3d1c16,
    accentHex,
    amberHex: 0xffa638,
    redHex: 0xff3b24,
  };
}

// 统一 PBR 军工金属材质工厂（高光倒角与粗糙度分层，配合环境贴图呈现真实金属质感）
function pbr(color, o = {}) {
  const useWear = !o.em && !o.map && !o.noWear && (o.metal ?? 0.45) >= 0.25 && (o.metal ?? 0.45) <= 0.85;
  const armor = useWear ? armorPbr() : null;
  return new THREE.MeshStandardMaterial({
    color: o.map ? 0xffffff : color,
    map: o.map ?? null,
    normalMap: armor?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughnessMap: armor?.roughnessMap ?? null,
    roughness: o.rough ?? (armor ? 0.52 : 0.42),
    metalness: o.metal ?? (armor ? 0.58 : 0.45),
    emissive: o.em ?? 0x000000,
    emissiveIntensity: o.emi ?? 1,
    transparent: o.alpha !== undefined,
    opacity: o.alpha ?? 1,
    envMapIntensity: o.env ?? 1.25,
    side: o.side ?? THREE.FrontSide,
  });
}

function glowMat(color, alpha = 1, add = false, side = THREE.FrontSide) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: alpha < 1 || add,
    opacity: alpha,
    blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !add && alpha >= 1,
    side,
  });
}

function place(m, x = 0, y = 0, z = 0, o = {}) {
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  if (o.sx !== undefined) m.scale.set(o.sx, o.sy ?? o.sx, o.sz ?? o.sx);
  m.castShadow = !o.noShadow;
  m.receiveShadow = !o.noReceive;
  return m;
}

// 1. 倒角挤出装甲板：2D 多边形沿 Z 居中挤出并生成真实双段倒角，消除低多边形硬方块感
function bevelPlate(pts, depth, mat, o = {}) {
  const shape = new THREE.Shape();
  pts.forEach(([px, py], i) => (i ? shape.lineTo(px, py) : shape.moveTo(px, py)));
  shape.closePath();
  const bevel = o.bevel ?? Math.min(0.028, depth * 0.22);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: o.seg ?? 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  // 盒式 UV 归一化，让微面板法线呈现细密航空拉丝纹理而非粗大格纹
  const uv = geo.attributes.uv;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.4, uv.getY(i) * 2.4);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

// 2. 高精度 32 段车削曲面（飞艇流线艇体 / 推进喷口 / 导弹弹体 / 锥形炮管）
function lathePart(pairs, mat, o = {}) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const geo = new THREE.LatheGeometry(pts, o.seg ?? 28);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

// 3. 实体三维曲线管件（液压油管 / 能量电缆 / 飞艇吊舱钢桁架）
function pipeTube(points, radius, mat, o = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, o.tubular ?? 14, radius, o.radial ?? 8, false);
  return place(new THREE.Mesh(geo, mat), 0, 0, 0, o);
}

// 4. 倒角长方体快捷封装（机甲/战车细节块全部走倒角）
function bevelBox(w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  const hw = w * 0.5, hh = h * 0.5;
  const ch = Math.min(o.chamfer ?? Math.min(w, h) * 0.14, hw * 0.45, hh * 0.45);
  const pts = [
    [-hw + ch, -hh], [hw - ch, -hh], [hw, -hh + ch], [hw, hh - ch],
    [hw - ch, hh], [-hw + ch, hh], [-hw, hh - ch], [-hw, -hh + ch],
  ];
  return bevelPlate(pts, Math.max(0.01, d - (o.bevel ?? 0.015) * 1.4), mat, {
    bevel: o.bevel ?? Math.min(0.018, w * 0.12, h * 0.12, d * 0.18),
    x, y, z, ...o,
  });
}

function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 16, 1, !!o.open), mat), x, y, z, o);
}

function sph(r, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.SphereGeometry(r, o.seg ?? 18, o.hseg ?? 12), mat), x, y, z, o);
}

// ================= 高清程序化共享贴图（基洛夫鲨鱼嘴 / 航母起降甲板 / 警戒条纹） =================
const SHARED_TEXTURES = new Set();
let _sharkTex = null;
let _deckTex = null;
let _hazardTex = null;

function registerShared(tex) {
  SHARED_TEXTURES.add(tex);
  return tex;
}

export function isHeroSharedTexture(tex) {
  return !!tex && SHARED_TEXTURES.has(tex);
}

// 高清 512×256 基洛夫装甲艇体 + 铆钉拼接 + 凶猛鲨鱼嘴与金红怒眼涂装
function kirovHullTexture() {
  if (_sharkTex) return _sharkTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const c = cv.getContext('2d');
  // 金属暗灰艇体底色（顶部略深、腹部略亮形成气动体积感）
  const bg = c.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#4a535e');
  bg.addColorStop(0.45, '#687482');
  bg.addColorStop(0.85, '#3b434e');
  bg.addColorStop(1, '#262c34');
  c.fillStyle = bg;
  c.fillRect(0, 0, 512, 512);
  // 装甲蒙皮拼接线与双排铆钉
  c.strokeStyle = 'rgba(18, 22, 28, 0.55)';
  c.lineWidth = 2;
  for (let y = 32; y < 512; y += 48) {
    c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke();
    c.fillStyle = 'rgba(20, 26, 32, 0.45)';
    for (let x = 12; x < 512; x += 24) c.fillRect(x, y - 5, 2.5, 2.5);
  }
  for (let x = 0; x < 512; x += 64) {
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke();
  }
  // 艇身两侧红/金装甲战纹条（中部）
  c.fillStyle = 'rgba(195, 38, 28, 0.85)';
  c.fillRect(0, 165, 512, 24);
  c.fillStyle = 'rgba(242, 184, 72, 0.9)';
  c.fillRect(0, 192, 512, 6);
  // 机首区域（Canvas y=0 为鼻尖，y 递增朝向艇尾）：先画前部血盆鲨鱼口，再在后上方画斜挑战斗凶眼！
  for (const cx of [128, 384]) {
    // 血红张开巨口（靠近鼻尖，弧线向两侧后掠）
    c.fillStyle = '#991212';
    c.beginPath();
    c.moveTo(cx - 86, 118);
    c.quadraticCurveTo(cx, 66, cx + 86, 118);
    c.quadraticCurveTo(cx, 102, cx - 86, 118);
    c.fill();
    c.strokeStyle = '#181414';
    c.lineWidth = 3;
    c.stroke();
    // 锐利锯齿白牙沿嘴缘排列
    c.fillStyle = '#f4f7fa';
    for (let i = -3; i <= 3; i++) {
      const tx = cx + i * 20;
      const arcY = 82 + Math.abs(i) * 8;
      c.beginPath(); c.moveTo(tx - 8, arcY); c.lineTo(tx, arcY + 18); c.lineTo(tx + 8, arcY); c.fill();
    }
    // 飞虎队式凶猛后斜战斗眼（位于鲨鱼口后上方）
    for (const dir of [-1, 1]) {
      c.save();
      c.translate(cx + dir * 48, 146);
      c.rotate(dir * 0.34);
      c.fillStyle = '#ffdf4d';
      c.beginPath(); c.ellipse(0, 0, 22, 8, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#111'; c.lineWidth = 2.5; c.stroke();
      c.fillStyle = '#c81d18';
      c.beginPath(); c.arc(dir * -6, -1, 5, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _sharkTex = registerShared(tex);
  return tex;
}

// 高清 512×256 空天航母起降甲板标线贴图（跑道中线、编号、弹射槽与防滑格纹）
function carrierDeckTexture() {
  if (_deckTex) return _deckTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#2b333d';
  c.fillRect(0, 0, 512, 256);
  // 装甲板缝
  c.strokeStyle = 'rgba(12, 16, 22, 0.65)';
  c.lineWidth = 2;
  for (let x = 0; x < 512; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 256); c.stroke(); }
  for (let y = 0; y < 256; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke(); }
  // 双黄边警戒线与白色跑道虚线中轴
  c.fillStyle = '#e8a832';
  c.fillRect(0, 14, 512, 8);
  c.fillRect(0, 234, 512, 8);
  c.fillStyle = '#e8f1fa';
  for (let x = 24; x < 480; x += 56) c.fillRect(x, 122, 32, 12);
  // 弹射起飞引导箭头
  c.strokeStyle = '#ffbc48';
  c.lineWidth = 5;
  for (let x = 140; x <= 420; x += 90) {
    c.beginPath(); c.moveTo(x - 24, 68); c.lineTo(x, 128); c.lineTo(x - 24, 188); c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  _deckTex = registerShared(tex);
  return tex;
}

function sharedHazardTexture() {
  if (_hazardTex) return _hazardTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#e0a518';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#1b1f25';
  for (let x = -128; x < 256; x += 36) {
    c.beginPath(); c.moveTo(x, 128); c.lineTo(x + 128, 0); c.lineTo(x + 146, 0); c.lineTo(x + 18, 128); c.closePath(); c.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  _hazardTex = registerShared(tex);
  return tex;
}

// ================= 自定义 GLSL 菲涅尔六边形全息能量护盾着色器 =================
function createHexShieldMaterial(colorHex = 0x45f2ff) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHit: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uHit;
      uniform vec3 uColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      float hexEdge(vec2 p) {
        p *= 10.5;
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.42, 0.495, d);
      }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float ndv = abs(dot(n, v));
        // 强菲涅尔边缘高光：中心近乎通透以展示内部精细机甲，边缘呈现锐利能量轮廓
        float fresnel = pow(1.0 - ndv, 2.35);
        // 球面极坐标六边形蜂巢格纹
        vec3 dir = normalize(vLocalPos);
        float phi = atan(dir.z, dir.x);
        float theta = acos(clamp(dir.y, -1.0, 1.0));
        float hex = hexEdge(vec2(phi * 1.45, theta * 1.45));
        // 向上流动的扫描脉冲波
        float scan = smoothstep(0.86, 1.0, sin(dir.y * 12.0 - uTime * 3.8) * 0.5 + 0.5);
        float rim = fresnel * 0.92 + hex * (0.14 + fresnel * 0.62) + scan * (0.12 + fresnel * 0.25);
        float hitBoost = uHit * (0.45 + hex * 0.65);
        float alpha = clamp(rim * 0.72 + hitBoost, 0.0, 0.92);
        vec3 col = mix(uColor, vec3(0.85, 0.98, 1.0), clamp(fresnel * 0.55 + scan * 0.4 + uHit * 0.6, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.25 + uHit * 0.9), alpha);
      }
    `,
  });
}

// ================= 1. 泰坦重型机甲（装甲核心 / 高达 MG 级精细内构 + 倒角外甲 + 全息六边形护盾） =================
export function buildHeroTitan(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.42, metal: 0.58 });
  const mPaintD = pbr(P.paintDark, { rough: 0.48, metal: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.36, metal: 0.52 });
  const mSteel = pbr(P.steel, { rough: 0.44, metal: 0.74 });
  const mFrame = pbr(GUNMETAL, { rough: 0.52, metal: 0.76, noWear: true });
  const mDark = pbr(DARK, { rough: 0.62, metal: 0.65, noWear: true });
  const mChrome = pbr(CHROME, { rough: 0.2, metal: 0.92, noWear: true, env: 1.5 });
  const mCopper = pbr(COPPER, { rough: 0.3, metal: 0.85, noWear: true });
  const mGlow = glowMat(P.accentHex);
  const mAmber = glowMat(P.amberHex);
  const mRed = pbr(0xd63226, { rough: 0.35, metal: 0.4, noWear: true });

  // 双足机械内构骨架 + 分层倒角装甲 + 裸露镀铬液压活塞
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(-0.04, 0.94, s * 0.32);

    // 髋关节球轴 + 发光伺服环
    hip.add(cyl(0.095, 0.095, 0.16, mFrame, 0, 0, -s * 0.05, { rx: Math.PI / 2 }));
    hip.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.014, 8, 18), mGlow), 0, 0, s * 0.06));
    // 大腿机械股骨内构 + 后侧镀铬液压推杆
    hip.add(cyl(0.068, 0.058, 0.42, mFrame, 0, -0.22, 0));
    hip.add(cyl(0.022, 0.022, 0.36, mChrome, -0.08, -0.22, s * 0.04, { rz: -0.14 }));
    hip.add(cyl(0.036, 0.036, 0.16, mSteel, -0.06, -0.14, s * 0.04, { rz: -0.14 }));
    // 大腿倒角倾斜前装甲板（浮雕式包覆内构，留出机械缝隙！）
    hip.add(bevelPlate([[-0.11, 0.04], [0.15, 0.08], [0.19, -0.28], [0.06, -0.4], [-0.12, -0.34]], 0.18, mPaint, { x: 0.01, y: -0.02, z: s * 0.015 }));
    hip.add(bevelPlate([[0.06, -0.02], [0.18, 0.02], [0.21, -0.22], [0.1, -0.28]], 0.13, mTrim, { x: 0.02, y: -0.01, z: s * 0.02 }));
    hip.add(bevelBox(0.18, 0.24, 0.05, mPaintD, 0.0, -0.2, s * 0.11));
    hip.add(bevelBox(0.12, 0.04, 0.02, mGlow, 0.04, -0.16, s * 0.138, { noShadow: true }));

    // 膝关节双轴伺服 + 尖锐裂甲护膝
    const knee = new THREE.Group();
    knee.position.set(0.04, -0.45, 0);
    knee.add(cyl(0.082, 0.082, 0.22, mFrame, 0, 0, 0, { rx: Math.PI / 2 }));
    knee.add(cyl(0.052, 0.052, 0.25, mSteel, 0, 0, 0, { rx: Math.PI / 2 }));
    knee.add(bevelPlate([[0.02, 0.14], [0.19, 0.05], [0.15, -0.12], [0.02, -0.08]], 0.14, mTrim, { x: 0.04, y: 0.01, z: 0 }));

    // 小腿内骨骼 + 两侧镀铬减震液压杆 + 倒角装甲护胫
    knee.add(cyl(0.062, 0.052, 0.42, mFrame, -0.02, -0.21, 0));
    knee.add(cyl(0.02, 0.02, 0.34, mChrome, -0.1, -0.2, 0, { rz: 0.12 }));
    knee.add(cyl(0.036, 0.036, 0.16, mSteel, -0.09, -0.28, 0, { rz: 0.12 }));
    knee.add(bevelPlate([[-0.12, -0.04], [0.14, -0.02], [0.11, -0.38], [-0.14, -0.34]], 0.19, mPaint, { x: 0, y: 0, z: s * 0.01 }));
    knee.add(bevelPlate([[0.04, -0.06], [0.16, -0.08], [0.13, -0.34], [0.02, -0.32]], 0.13, mPaintD, { x: 0.02, y: 0, z: 0 }));
    // 脚踝稳定护甲 + 三趾分体机械重足 + 后跟稳定爪
    knee.add(cyl(0.062, 0.068, 0.16, mFrame, -0.01, -0.42, 0, { rx: Math.PI / 2 }));
    knee.add(bevelPlate([[-0.22, -0.46], [0.18, -0.46], [0.14, -0.38], [-0.18, -0.38]], 0.24, mDark, { x: 0, y: -0.01, z: 0 }));
    for (const tz of [-0.09, 0.09]) {
      knee.add(bevelPlate([[0.08, -0.48], [0.31, -0.48], [0.27, -0.41], [0.08, -0.39]], 0.095, mSteel, { x: 0, y: 0, z: tz }));
    }
    knee.add(bevelPlate([[-0.3, -0.48], [-0.14, -0.48], [-0.12, -0.41], [-0.26, -0.43]], 0.14, mSteel, { x: 0, y: 0, z: 0 }));

    hip.add(knee);
    g.add(hip);
    legs.push({ hip, knee });
  }
  g.userData.legs = legs;

  // 骨盆装甲裙甲系统（中央前挡甲 + 双侧装甲裙板 + 裸露双腹部液压缸）
  const pelvis = new THREE.Group();
  pelvis.position.set(-0.02, 0.94, 0);
  pelvis.add(bevelBox(0.38, 0.18, 0.44, mFrame, 0, 0.02, 0));
  pelvis.add(bevelPlate([[0.08, 0.1], [0.26, 0.04], [0.22, -0.18], [0.06, -0.12]], 0.18, mTrim, { x: 0.02, y: 0, z: 0 }));
  for (const s of [-1, 1]) {
    pelvis.add(bevelPlate([[-0.16, 0.08], [0.16, 0.06], [0.12, -0.16], [-0.18, -0.14]], 0.06, mPaint, { x: 0, y: 0, z: s * 0.25, rx: s * 0.18 }));
    pelvis.add(cyl(0.024, 0.024, 0.22, mChrome, 0.08, 0.16, s * 0.11, { rz: -0.12 }));
  }
  pelvis.add(cyl(0.18, 0.22, 0.18, mDark, -0.02, 0.14, 0));
  pelvis.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 8, 24), mGlow), -0.02, 0.12, 0, { rx: Math.PI / 2, noShadow: true }));
  g.add(pelvis);

  // 上半身独立旋转炮塔躯干（高耸 V 型胸甲 + 凹陷反应炉 + 精致高达头雕 + 翅翼肩甲 + 背包推进器）
  const tur = new THREE.Group();
  tur.position.set(0, 1.16, 0);

  // 内骨架核心箱体 + 倒角斜切前胸装甲（左右双对称斜板形成深邃 V 字机甲胸廓！）
  tur.add(bevelBox(0.56, 0.42, 0.56, mFrame, -0.04, 0.18, 0));
  for (const s of [-1, 1]) {
    tur.add(bevelPlate([[-0.22, -0.02], [0.28, -0.02], [0.4, 0.14], [0.3, 0.36], [-0.18, 0.36]], 0.21, mPaint, { x: 0, y: 0.02, z: s * 0.18 }));
    tur.add(bevelPlate([[0.12, 0.16], [0.36, 0.14], [0.28, 0.35], [0.06, 0.34]], 0.16, mTrim, { x: 0.04, y: 0.03, z: s * 0.19 }));
    // 胸口散热百叶格栅（3 条细散热片）
    for (let i = 0; i < 3; i++) {
      tur.add(bevelBox(0.06, 0.022, 0.13, mDark, 0.35 - i * 0.015, 0.07 + i * 0.045, s * 0.19));
    }
  }
  // 胸口深凹弧光反应核心 + 双同心光环
  tur.add(cyl(0.14, 0.16, 0.08, mDark, 0.34, 0.2, 0, { rz: Math.PI / 2 }));
  tur.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 22), mGlow), 0.38, 0.2, 0, { ry: Math.PI / 2, noShadow: true }));
  const core = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), pbr(P.accentHex, { em: P.accentHex, emi: 2.8, rough: 0.15, metal: 0.2 })), 0.36, 0.2, 0, { noShadow: true });
  tur.add(core);

  // 精致机甲头雕（多面体护盔 + 凹陷发光全景目镜 + 额头传感器 + 锐利倒角 V 字天线）
  const head = new THREE.Group();
  head.position.set(0.08, 0.44, 0);
  head.add(cyl(0.075, 0.09, 0.09, mFrame, 0, -0.02, 0));
  head.add(bevelPlate([[-0.15, 0.01], [0.13, 0.01], [0.18, 0.09], [0.12, 0.2], [-0.12, 0.19], [-0.18, 0.1]], 0.22, mTrim, { x: 0, y: 0, z: 0 }));
  head.add(bevelBox(0.22, 0.08, 0.19, mPaint, -0.01, 0.17, 0));
  head.add(bevelBox(0.14, 0.07, 0.18, mDark, 0.09, 0.08, 0)); // 凹陷面罩
  head.add(bevelBox(0.06, 0.042, 0.19, mGlow, 0.155, 0.095, 0, { noShadow: true })); // 发光全景目镜
  head.add(bevelBox(0.07, 0.04, 0.05, mAmber, 0.11, 0.2, 0, { noShadow: true })); // 额头主传感器
  for (const s of [-1, 1]) {
    head.add(bevelPlate([[0, 0], [0.04, 0], [-0.04, 0.32], [-0.09, 0.28]], 0.022, mTrim, { x: 0.1, y: 0.16, z: s * 0.06, rx: s * 0.56, rz: -0.22 }));
  }
  tur.add(head);

  // 高耸分层翅翼肩甲 + 6 联装凹陷微导弹发射巢 + 喷射背包（带 2 座车削钟形推进喷口）
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(-0.02, 0.36, s * 0.44);
    sh.add(bevelPlate([[-0.26, -0.04], [0.22, -0.02], [0.28, 0.14], [0.06, 0.26], [-0.24, 0.2]], 0.24, mPaint, { x: 0, y: 0, z: 0 }));
    sh.add(bevelPlate([[-0.22, 0.12], [0.18, 0.14], [0.22, 0.25], [-0.16, 0.28]], 0.18, mTrim, { x: 0, y: 0.03, z: s * 0.04 }));
    sh.add(bevelBox(0.18, 0.032, 0.03, mGlow, 0.06, 0.14, s * 0.13, { noShadow: true }));
    // 肩载 6 联装导弹巢（真实凹陷发射管 + 红白弹头！）
    const pod = new THREE.Group();
    pod.position.set(-0.08, 0.31, -s * 0.06);
    pod.add(bevelBox(0.28, 0.16, 0.2, mSteel, 0, 0, 0));
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        pod.add(cyl(0.022, 0.022, 0.05, mDark, 0.13, -0.035 + r * 0.07, -0.055 + c * 0.055, { rz: Math.PI / 2 }));
        pod.add(sph(0.018, mRed, 0.15, -0.035 + r * 0.07, -0.055 + c * 0.055));
      }
    }
    sh.add(pod);
    tur.add(sh);

    // 喷射背包 + 车削钟形 Vernier 主推喷口 + 蓝白等离子尾焰
    tur.add(bevelBox(0.24, 0.36, 0.22, mPaintD, -0.36, 0.22, s * 0.19));
    tur.add(bevelPlate([[-0.18, -0.04], [0.04, 0.1], [-0.06, 0.44], [-0.26, 0.32]], 0.045, mTrim, { x: -0.38, y: 0.22, z: s * 0.28, ry: s * 0.25 }));
    const bell = lathePart([[0.05, 0], [0.095, 0.08], [0.115, 0.18], [0.085, 0.18], [0.04, 0.02]], mSteel, { x: -0.5, y: 0.16, z: s * 0.19, rz: Math.PI / 2 + 0.18, seg: 18 });
    tur.add(bell);
    tur.add(cyl(0.075, 0.02, 0.26, glowMat(P.accentHex, 0.85, true), -0.62, 0.13, s * 0.19, { rz: Math.PI / 2 + 0.18, noShadow: true }));
  }

  // 双臂重型双联电磁轨道炮（带机械肘关节、铜绕加速线圈、中置等离子导轨与弯曲能量电缆）
  const barrels = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.22, 0.08, s * 0.48);
    arm.userData.baseX = 0.22;
    arm.add(cyl(0.085, 0.085, 0.18, mFrame, -0.14, 0.06, 0, { rx: Math.PI / 2 }));
    arm.add(bevelPlate([[-0.22, -0.1], [0.24, -0.1], [0.3, 0.04], [0.22, 0.12], [-0.22, 0.1]], 0.19, mSteel, { x: 0.02, y: 0, z: 0 }));
    arm.add(bevelBox(0.32, 0.12, 0.22, mPaint, -0.02, 0.04, 0));
    // 上下双平行倒角电磁轨道（中空露出发光核心与 4 道铜制加速磁环！）
    arm.add(bevelBox(0.92, 0.052, 0.075, mFrame, 0.56, 0.062, 0));
    arm.add(bevelBox(0.92, 0.052, 0.075, mFrame, 0.56, -0.062, 0));
    arm.add(bevelBox(0.84, 0.028, 0.028, mGlow, 0.54, 0, 0, { noShadow: true }));
    for (const rx of [0.28, 0.46, 0.64, 0.82]) {
      arm.add(bevelBox(0.042, 0.165, 0.11, mCopper, rx, 0, 0));
    }
    arm.add(bevelBox(0.14, 0.17, 0.12, mTrim, 0.98, 0, 0)); // 炮口稳定磁箍
    // 连接背包与轨道炮的弯曲能量电缆（TubeGeometry）
    arm.add(pipeTube([[-0.48, 0.16, -s * 0.14], [-0.36, -0.08, s * 0.05], [-0.08, -0.06, s * 0.02]], 0.022, mDark, { tubular: 12 }));
    tur.add(arm);
    barrels.push(arm);
  }
  tur.userData.barrels = barrels;

  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;

  // 自定义 GLSL 菲涅尔六边形全息偏导护盾穹顶（中心通透展示机甲，边缘璀璨六边形能量网）
  const shieldMat = createHexShieldMaterial(P.accentHex);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(1.18, 36, 24), shieldMat);
  shieldDome.position.set(0.04, 0.96, 0);
  shieldDome.renderOrder = 10;
  shieldDome.userData = { shaderMat: shieldMat };
  g.add(shieldDome);
  g.userData.shieldDome = shieldDome;

  return g;
}

// ================= 2. 天启突击坦克（四履带巨兽重坦 + 16负重轮 + ERA反应装甲 + 180mm双联炮 + 8联VLS） =================
export function buildHeroApoc(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.44, metal: 0.54 });
  const mPaintD = pbr(P.paintDark, { rough: 0.5, metal: 0.6 });
  const mTrim = pbr(P.trim, { rough: 0.38, metal: 0.5 });
  const mSteel = pbr(P.steel, { rough: 0.45, metal: 0.72 });
  const mFrame = pbr(GUNMETAL, { rough: 0.54, metal: 0.75, noWear: true });
  const mDark = pbr(DARK, { rough: 0.72, metal: 0.45, noWear: true });
  const mChrome = pbr(CHROME, { rough: 0.22, metal: 0.9, noWear: true });
  const mGlow = glowMat(P.accentHex);
  const mRed = pbr(0xd63226, { rough: 0.35, metal: 0.4, noWear: true });
  const mHaz = pbr(0xffffff, { map: sharedHazardTexture(), rough: 0.55, metal: 0.2, noWear: true });

  // 中央倒角重装斜甲主车体 + 首上 6 块独立螺栓 ERA 反应装甲砖
  g.add(bevelPlate([[-0.76, 0.14], [0.54, 0.14], [0.84, 0.28], [0.52, 0.48], [-0.66, 0.48], [-0.82, 0.32]], 0.74, mPaintD, { x: 0, y: 0, z: 0 }));
  g.add(bevelPlate([[-0.62, 0.44], [0.46, 0.44], [0.68, 0.34], [0.46, 0.54], [-0.56, 0.54]], 0.62, mPaint, { x: 0, y: 0, z: 0 }));
  // 首上倾斜 ERA 反应装甲砖 + 凹陷驾驶员潜望镜
  for (let i = -2; i <= 2; i++) {
    g.add(bevelBox(0.16, 0.05, 0.11, mSteel, 0.64, 0.4, i * 0.125, { rz: -0.45 }));
  }
  g.add(bevelBox(0.14, 0.07, 0.16, mDark, 0.42, 0.53, 0));
  g.add(bevelBox(0.03, 0.03, 0.12, mGlow, 0.48, 0.53, 0, { noShadow: true }));
  // 后发动机散热百叶窗格栅
  for (let i = 0; i < 4; i++) {
    g.add(bevelBox(0.07, 0.04, 0.48, mDark, -0.58 + i * 0.1, 0.54, 0));
  }

  // 四履带独立装甲荚（每侧前后双独立履带荚 + 真实可见负重轮与驱动主动轮！）
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-1, 1]) {
      const pod = new THREE.Group();
      pod.position.set(sx, 0, sz * 0.52);
      // 履带内凹槽轮壳
      pod.add(bevelPlate([[-0.32, 0.08], [0.32, 0.08], [0.38, 0.22], [0.28, 0.31], [-0.28, 0.31], [-0.38, 0.22]], 0.24, mDark, { x: 0, y: 0, z: 0 }));
      // 4 枚清晰可见的钢制负重轮 + 前后齿状驱动轮
      for (const wx of [-0.24, -0.08, 0.08, 0.24]) {
        pod.add(cyl(0.085, 0.085, 0.26, mFrame, wx, 0.12, 0, { rx: Math.PI / 2, seg: 14 }));
        pod.add(cyl(0.042, 0.042, 0.28, mSteel, wx, 0.12, 0, { rx: Math.PI / 2, seg: 10 }));
      }
      // 倒角装甲翼子板侧裙（护住履带上半段）
      pod.add(bevelPlate([[-0.37, 0.22], [0.37, 0.22], [0.31, 0.38], [-0.31, 0.38]], 0.28, mPaint, { x: 0, y: 0, z: 0 }));
      pod.add(bevelBox(0.56, 0.06, 0.04, mTrim, 0, 0.34, sz * 0.14));
      if (sx > 0) pod.add(bevelBox(0.04, 0.05, 0.11, mGlow, 0.36, 0.31, 0, { noShadow: true }));
      g.add(pod);
    }
  }

  // 车首弯曲锯齿破城撞角铲（双液压举升推杆 + 警戒条纹 + 5 枚锻造钢锥刺）
  g.add(bevelPlate([[-0.06, 0.06], [0.06, 0.06], [0.12, 0.24], [0.02, 0.36], [-0.08, 0.32]], 1.24, mFrame, { x: 0.9, y: 0.01, z: 0 }));
  g.add(bevelBox(0.05, 0.12, 1.18, mHaz, 0.97, 0.24, 0, { rz: 0.28 }));
  for (let i = -2; i <= 2; i++) {
    g.add(lathePart([[0.052, 0], [0.036, 0.14], [0.004, 0.28]], mTrim, { x: 0.94, y: 0.11, z: i * 0.25, rz: -Math.PI / 2, seg: 8 }));
  }
  for (const s of [-1, 1]) {
    g.add(cyl(0.028, 0.028, 0.36, mChrome, 0.74, 0.22, s * 0.32, { rz: Math.PI / 2 - 0.18 }));
    // 车尾双核融喷口（32段车削钟形喷嘴）
    g.add(lathePart([[0.075, 0], [0.12, 0.1], [0.14, 0.24], [0.11, 0.24]], mSteel, { x: -0.94, y: 0.34, z: s * 0.22, rz: Math.PI / 2, seg: 18 }));
    g.add(cyl(0.095, 0.095, 0.04, glowMat(P.redHex), -0.95, 0.34, s * 0.22, { rz: Math.PI / 2, noShadow: true }));
  }

  // 重型多面铸造堡垒炮塔 + 180mm 锥形双联重炮 + 8联装凹陷VLS导弹巢 + 车长塔机枪
  const tur = new THREE.Group();
  tur.position.set(-0.06, 0.56, 0);
  tur.add(bevelPlate([[-0.52, 0.0], [0.36, 0.0], [0.46, 0.12], [0.32, 0.32], [-0.42, 0.34], [-0.56, 0.18]], 0.66, mPaint, { x: 0, y: 0, z: 0 }));
  tur.add(bevelPlate([[-0.38, 0.3], [0.26, 0.3], [0.18, 0.38], [-0.32, 0.38]], 0.5, mTrim, { x: 0, y: 0, z: 0 }));
  // 炮塔双颊斜挂反应装甲 + 发光瞄准槽
  for (const s of [-1, 1]) {
    tur.add(bevelBox(0.32, 0.18, 0.07, mPaintD, 0.14, 0.16, s * 0.36, { ry: s * -0.18 }));
    tur.add(bevelBox(0.24, 0.032, 0.025, mGlow, 0.08, 0.23, s * 0.39, { ry: s * -0.18, noShadow: true }));
    // 双肩 4 联装防空/反装甲 VLS 导弹发射箱（可见 4 枚猩红弹头！）
    const vls = new THREE.Group();
    vls.position.set(-0.18, 0.34, s * 0.38);
    vls.rotation.z = 0.22;
    vls.add(bevelBox(0.42, 0.2, 0.22, mSteel, 0, 0, 0));
    for (const py of [-0.045, 0.045]) {
      for (const pz of [-0.05, 0.05]) {
        vls.add(cyl(0.032, 0.032, 0.06, mDark, 0.2, py, pz, { rz: Math.PI / 2 }));
        vls.add(sph(0.026, mRed, 0.225, py, pz));
      }
    }
    tur.add(vls);
  }
  // 车长观测指挥塔 + 顶置遥控机枪 + 双通信鞭状天线
  tur.add(cyl(0.14, 0.16, 0.12, mFrame, -0.16, 0.42, -0.12));
  tur.add(bevelBox(0.22, 0.05, 0.06, mDark, -0.02, 0.5, -0.12));
  tur.add(cyl(0.014, 0.014, 0.28, mSteel, 0.14, 0.5, -0.12, { rz: Math.PI / 2 }));
  tur.add(cyl(0.008, 0.012, 0.62, mSteel, -0.44, 0.62, 0.22, { rz: 0.15 }));

  // 180mm 锥形双联主炮（车削炮管 + 抽烟装置 + 穿孔制退器 + 镀铬驻退机！）
  const barrels = [];
  for (const s of [-1, 1]) {
    const gun = new THREE.Group();
    gun.position.set(0.42, 0.14, s * 0.16);
    gun.userData.baseX = 0.42;
    gun.add(bevelBox(0.22, 0.18, 0.14, mFrame, -0.02, 0, 0));
    gun.add(lathePart([[0.064, 0], [0.058, 0.35], [0.072, 0.42], [0.072, 0.56], [0.052, 0.62], [0.042, 1.05]], mSteel, { x: 0.04, y: 0, z: 0, rz: -Math.PI / 2, seg: 16 }));
    gun.add(cyl(0.02, 0.02, 0.36, mChrome, 0.22, -0.06, 0, { rz: Math.PI / 2 })); // 镀铬液压驻退机
    gun.add(bevelBox(0.18, 0.13, 0.13, mDark, 1.08, 0, 0)); // 重型开孔制退器
    gun.add(bevelBox(0.38, 0.022, 0.022, glowMat(P.redHex), 0.58, 0.065, 0, { noShadow: true }));
    tur.add(gun);
    barrels.push(gun);
  }
  tur.userData.barrels = barrels;
  g.add(tur);
  g.userData.turret = tur;

  // 聚变冲锋火焰护盾（u.juggernaut > 0 激活）
  const overdriveFx = new THREE.Group();
  for (const s of [-1, 1]) {
    const flame = place(new THREE.Mesh(new THREE.ConeGeometry(0.19, 1.05, 14), glowMat(0xff4c1e, 0.88, true)), -1.42, 0.34, s * 0.22, { rz: Math.PI / 2, noShadow: true });
    overdriveFx.add(flame);
  }
  overdriveFx.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.055, 10, 32), glowMat(0xff5a22, 0.72, true)), 0.08, 0.24, 0, { rx: Math.PI / 2, noShadow: true }));
  overdriveFx.visible = false;
  g.add(overdriveFx);
  g.userData.overdriveFx = overdriveFx;

  return g;
}

// ================= 3. 基洛夫重型飞艇（32段丝滑曲面气囊 + 5道装甲肋环 + 高清鲨鱼嘴 + 桁架吊舱 + 挂弹舱） =================
export function buildHeroKirov(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.4, metal: 0.5 });
  const mPaintD = pbr(P.paintDark, { rough: 0.48, metal: 0.56 });
  const mTrim = pbr(P.trim, { rough: 0.35, metal: 0.55 });
  const mSteel = pbr(P.steel, { rough: 0.4, metal: 0.74 });
  const mFrame = pbr(GUNMETAL, { rough: 0.5, metal: 0.74, noWear: true });
  const mDark = pbr(DARK, { rough: 0.62, metal: 0.55, noWear: true });
  const mCopper = pbr(COPPER, { rough: 0.32, metal: 0.85, noWear: true });
  const mAmber = glowMat(P.amberHex);
  const mRed = pbr(0xd63226, { rough: 0.35, metal: 0.45, noWear: true });
  const mHull = pbr(0xffffff, { map: kirovHullTexture(), rough: 0.48, metal: 0.38, noWear: true });

  // 32 段丝滑流线型气囊（彻底取代 8 边形香肠！）
  const profile = [];
  const N = 22;
  for (let i = 0; i <= N; i++) {
    const t = i / N; // 0=尾尖(-1.88), 1=鼻尖(+1.88)
    const y = -1.88 + t * 3.76;
    // 经典水滴齐柏林气动曲线：前肥后收，视觉极具压迫感
    const r = Math.sin(Math.pow(t, 0.82) * Math.PI) * 0.72;
    profile.push([Math.max(0.015, r), y]);
  }
  g.add(lathePart(profile, mHull, { rz: -Math.PI / 2, seg: 32 }));

  // 4 道精准贴合艇体曲率方程的凸起铆接钢骨加强环（零悬空缝隙！）+ 顶部流线装甲脊背
  const kirovR = x => Math.sin(Math.pow((x + 1.88) / 3.76, 0.82) * Math.PI) * 0.72;
  for (const rx of [-1.12, -0.52, 0.08, 0.68]) {
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(kirovR(rx) + 0.012, 0.028, 10, 32), mFrame), rx, 0, 0, { ry: Math.PI / 2 }));
  }
  g.add(bevelPlate([[-1.25, 0.44], [-0.4, 0.69], [0.55, 0.69], [1.3, 0.44], [0.6, 0.79], [-0.5, 0.79]], 0.32, mPaint, { x: 0, y: 0, z: 0 }));
  // 机首金属系泊尖锥 + 鼻环
  g.add(lathePart([[0.18, 0], [0.14, 0.14], [0.05, 0.32], [0.01, 0.46]], mTrim, { x: 1.76, y: 0, z: 0, rz: -Math.PI / 2, seg: 20 }));

  // 4 片倒角十字重装甲尾翼 + 红金装饰条
  const finPts = [[-0.65, 0.08], [0.35, 0.04], [0.12, 0.66], [-0.58, 0.56]];
  g.add(bevelPlate(finPts, 0.065, mPaint, { x: -1.36, y: 0.36, z: 0 }));
  g.add(bevelPlate(finPts, 0.065, mPaintD, { x: -1.36, y: -0.36, z: 0, rx: Math.PI }));
  for (const s of [-1, 1]) {
    g.add(bevelPlate(finPts, 0.065, mPaint, { x: -1.36, y: 0, z: s * 0.36, rx: s * Math.PI / 2 }));
  }

  // 底部重装甲指挥与投弹吊舱（通过 4 根斜置钢桁架悬吊在气囊下方）
  const gondola = new THREE.Group();
  gondola.position.set(0.1, -0.88, 0);
  gondola.add(bevelPlate([[-0.74, -0.14], [0.76, -0.14], [0.92, 0.02], [0.68, 0.22], [-0.66, 0.22], [-0.82, 0.04]], 0.34, mFrame, { x: 0, y: 0, z: 0 }));
  gondola.add(bevelBox(1.18, 0.09, 0.38, mPaint, 0, 0.1, 0));
  // 驾驶桥多格炽热金黄视窗 + 尾部红尾灯
  for (let i = -2; i <= 2; i++) {
    gondola.add(bevelBox(0.11, 0.075, 0.39, mAmber, 0.28 + i * 0.15, 0.02, 0, { noShadow: true }));
  }
  gondola.add(bevelBox(0.12, 0.08, 0.26, mAmber, 0.84, 0.04, 0, { noShadow: true }));
  // 弹舱腹下可见 3 枚挂架重型航弹！
  for (const bx of [-0.32, 0, 0.32]) {
    gondola.add(lathePart([[0.01, 0], [0.065, 0.08], [0.065, 0.24], [0.03, 0.3]], mRed, { x: bx, y: -0.18, z: 0, rz: -Math.PI / 2, seg: 12 }));
  }
  g.add(gondola);
  // 4 根连接气囊与吊舱的斜钢桁架
  for (const sx of [-0.45, 0.55]) {
    for (const sz of [-1, 1]) {
      g.add(pipeTube([[sx, -0.68, sz * 0.15], [sx * 0.85, -0.34, sz * 0.42]], 0.026, mSteel, { tubular: 6 }));
    }
  }

  // 双侧吊挂流线涡桨引擎舱（32段车削整流罩 + 铜箍 + 4 叶掠角螺旋桨 + 尾焰）
  const rotors = [];
  for (const s of [-1, 1]) {
    g.add(bevelPlate([[-0.22, -0.05], [0.22, -0.05], [0.16, 0.06], [-0.16, 0.06]], 0.54, mFrame, { x: -0.68, y: -0.26, z: s * 0.64 }));
    g.add(lathePart([[0.09, 0], [0.17, 0.12], [0.18, 0.56], [0.11, 0.72]], mPaintD, { x: -0.98, y: -0.26, z: s * 0.94, rz: -Math.PI / 2, seg: 22 }));
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.042, 12, 28), mCopper), -1.04, -0.26, s * 0.94, { ry: Math.PI / 2 }));
    const prop = new THREE.Group();
    prop.position.set(-1.08, -0.26, s * 0.94);
    prop.userData.spinAxis = 'x';
    prop.add(lathePart([[0.06, 0], [0.04, 0.14], [0.005, 0.2]], mTrim, { rz: Math.PI / 2, seg: 12 }));
    for (let i = 0; i < 4; i++) {
      const blade = bevelPlate([[-0.015, 0.04], [0.015, 0.04], [0.05, 0.36], [-0.03, 0.38]], 0.016, mTrim, { rx: (i / 4) * Math.PI * 2 });
      prop.add(blade);
    }
    prop.add(cyl(0.38, 0.38, 0.01, glowMat(0x202630, 0.28), 0, 0, 0, { rz: Math.PI / 2, noShadow: true }));
    g.add(prop);
    rotors.push(prop);
    g.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.58, 12), glowMat(0xff6b28, 0.7, true)), -1.36, -0.26, s * 0.94, { rz: Math.PI / 2, noShadow: true }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 4. 空天航母「陨星」（双分叉带跑道贴图星舰甲板 + 4台内部涡扇反重力井 + 6架精雕隐身无人机） =================
export function buildHeroCarrier(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.4, metal: 0.56 });
  const mPaintD = pbr(P.paintDark, { rough: 0.48, metal: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.34, metal: 0.56 });
  const mSteel = pbr(P.steel, { rough: 0.42, metal: 0.72 });
  const mFrame = pbr(GUNMETAL, { rough: 0.52, metal: 0.75, noWear: true });
  const mDark = pbr(DARK, { rough: 0.62, metal: 0.58, noWear: true });
  const mDeck = pbr(0xffffff, { map: carrierDeckTexture(), rough: 0.58, metal: 0.35, noWear: true });
  const mGlass = pbr(P.glass, { rough: 0.14, metal: 0.85, noWear: true, env: 1.6 });
  const mGlow = glowMat(P.accentHex);
  const mAmber = glowMat(P.amberHex);

  // 星舰双层倒角中央母体（龙骨 + 上甲板）
  const bodyPts = [[-1.92, -0.46], [0.82, -0.66], [1.46, -0.34], [1.46, 0.34], [0.82, 0.66], [-1.92, 0.46]];
  g.add(bevelPlate(bodyPts, 0.24, mFrame, { x: 0, y: 0.0, z: 0, rx: Math.PI / 2, bevel: 0.04 }));
  const upperPts = [[-1.68, -0.38], [0.68, -0.54], [1.18, -0.26], [1.18, 0.26], [0.68, 0.54], [-1.68, 0.38]];
  g.add(bevelPlate(upperPts, 0.18, mPaintD, { x: 0, y: 0.18, z: 0, rx: Math.PI / 2, bevel: 0.032 }));

  // 双分叉前甲板弹射起降跑道（带跑道标线贴图 + 发光导轨边灯 + 侧装甲翼）
  for (const s of [-1, 1]) {
    const prowPts = [[0.24, s * 0.2], [2.05, s * 0.2], [2.32, s * 0.36], [1.96, s * 0.64], [0.18, s * 0.66]];
    g.add(bevelPlate(prowPts, 0.14, mPaint, { x: 0, y: 0.12, z: 0, rx: Math.PI / 2, bevel: 0.025 }));
    // 跑道起降面板（高清跑道贴图）
    g.add(bevelBox(1.66, 0.028, 0.32, mDeck, 1.15, 0.21, s * 0.42, { bevel: 0.005 }));
    g.add(bevelBox(1.52, 0.022, 0.026, mGlow, 1.16, 0.23, s * 0.24, { noShadow: true }));
    g.add(bevelBox(1.52, 0.022, 0.026, mGlow, 1.16, 0.23, s * 0.6, { noShadow: true }));

    // 双层后掠大型主翼 + 翼面散热百叶窗 + 翼尖航标灯
    const wingPts = [[-1.78, s * 0.42], [-0.45, s * 1.48], [0.35, s * 1.38], [0.84, s * 0.56]];
    g.add(bevelPlate(wingPts, 0.12, mPaint, { x: 0, y: 0.08, z: 0, rx: Math.PI / 2, bevel: 0.026 }));
    const wingTrim = [[-1.52, s * 0.64], [-0.44, s * 1.32], [0.16, s * 1.24], [0.46, s * 0.68]];
    g.add(bevelPlate(wingTrim, 0.06, mTrim, { x: 0, y: 0.15, z: 0, rx: Math.PI / 2, bevel: 0.015 }));
    g.add(bevelBox(0.55, 0.025, 0.035, mGlow, -0.1, 0.14, s * 1.38, { noShadow: true }));

    // 舰尾双车削巨型离子主推引擎喷口 + 内部喷嘴辉光
    g.add(lathePart([[0.16, 0], [0.22, 0.14], [0.24, 0.38], [0.18, 0.38]], mSteel, { x: -2.14, y: 0.06, z: s * 0.32, rz: Math.PI / 2, seg: 22 }));
    g.add(cyl(0.16, 0.04, 0.56, glowMat(P.accentHex, 0.8, true), -2.4, 0.06, s * 0.32, { rz: Math.PI / 2, noShadow: true }));
  }

  // 精雕偏置装甲舰岛上层建筑（双层斜甲舰桥 + 亮金观察窗 + 桁架雷达桅杆 + 通信抛物面锅）
  const island = new THREE.Group();
  island.position.set(-0.08, 0.28, 0.36);
  island.add(bevelPlate([[-0.56, 0], [0.58, 0], [0.48, 0.36], [-0.44, 0.36]], 0.32, mPaint, { x: 0, y: 0, z: 0 }));
  island.add(bevelPlate([[-0.38, 0.34], [0.44, 0.34], [0.34, 0.56], [-0.3, 0.56]], 0.24, mTrim, { x: 0, y: 0, z: 0 }));
  island.add(bevelBox(0.32, 0.08, 0.27, mAmber, 0.22, 0.43, 0, { noShadow: true })); // 发光主舰桥窗
  island.add(bevelBox(0.46, 0.06, 0.35, mGlass, 0.08, 0.22, 0));
  // 舰岛顶部双雷达桅杆与通讯锅
  island.add(cyl(0.02, 0.04, 0.42, mSteel, -0.14, 0.74, 0));
  island.add(bevelBox(0.06, 0.04, 0.32, mTrim, -0.14, 0.88, 0));
  island.add(lathePart([[0.01, 0], [0.1, 0.04], [0.14, 0.09]], mTrim, { x: 0.16, y: 0.64, z: -0.02, rz: -0.8, seg: 16 }));
  g.add(island);

  // 中央主反应核心八面体 + 外部保护光环
  const core = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), pbr(P.accentHex, { em: P.accentHex, emi: 2.6, rough: 0.12, metal: 0.2 })), -0.12, 0.36, -0.08, { noShadow: true });
  g.add(core);
  g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.026, 10, 24), mGlow), -0.12, 0.34, -0.08, { rx: Math.PI / 2, noShadow: true }));
  g.userData.prism = core;

  // 4 座嵌入式反重力涡扇引擎井（带旋转内部涡轮叶片 + 发光等离子悬停环！）
  const rotors = [];
  for (const [ex, ez] of [[-1.12, -0.78], [-1.12, 0.78], [0.22, -0.86], [0.22, 0.86]]) {
    g.add(cyl(0.33, 0.36, 0.14, mFrame, ex, -0.02, ez, { seg: 20 }));
    g.add(cyl(0.28, 0.28, 0.16, mDark, ex, -0.02, ez, { seg: 18 }));
    const fan = new THREE.Group();
    fan.position.set(ex, -0.06, ez);
    fan.userData.spinAxis = 'y';
    for (let i = 0; i < 6; i++) {
      fan.add(bevelBox(0.5, 0.016, 0.055, mSteel, 0, 0, 0, { ry: (i / 6) * Math.PI, rx: 0.22, bevel: 0.004 }));
    }
    fan.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.036, 10, 24), glowMat(P.accentHex, 0.88, true)), 0, -0.06, 0, { rx: Math.PI / 2, noShadow: true }));
    g.add(fan);
    rotors.push(fan);
  }
  g.userData.rotors = rotors;

  // 6 架精雕隐身微缩拦截无人机（倒角三角翼身 + 暗玻座舱盖 + 双垂尾 + 发光尾焰！）
  const orbitDrones = [];
  const droneWingPts = [[-0.18, -0.22], [0.24, 0], [-0.18, 0.22], [-0.1, 0]];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Group();
    d.add(bevelPlate(droneWingPts, 0.036, mTrim, { rx: Math.PI / 2, bevel: 0.008 }));
    d.add(bevelBox(0.24, 0.042, 0.09, mPaint, -0.02, 0.022, 0, { bevel: 0.008 }));
    d.add(sph(0.045, mGlass, 0.05, 0.045, 0, { sx: 1.5, sy: 0.65, sz: 0.8, seg: 10 }));
    for (const ts of [-1, 1]) {
      d.add(bevelBox(0.09, 0.07, 0.014, mPaintD, -0.13, 0.05, ts * 0.075, { rx: ts * 0.35, bevel: 0.003 }));
    }
    d.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 8), glowMat(P.accentHex, 0.9, true)), -0.24, 0.01, 0, { rz: Math.PI / 2, noShadow: true }));
    d.userData = { phase: (i / 6) * Math.PI * 2, radius: 1.65 + (i % 2) * 0.48, alt: (i % 3 - 1) * 0.38 };
    g.add(d);
    orbitDrones.push(d);
  }
  g.userData.orbitDrones = orbitDrones;
  return g;
}

// ================= 5. 浮空炮艇「晨曦」（倒角隐身前掠翼VTOL + 玻璃气泡座舱 + 双涵道倾转涡扇 + 机腹等离子炮） =================
export function buildHeroGunship(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.38, metal: 0.56 });
  const mPaintD = pbr(P.paintDark, { rough: 0.46, metal: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.32, metal: 0.54 });
  const mSteel = pbr(P.steel, { rough: 0.42, metal: 0.74 });
  const mFrame = pbr(GUNMETAL, { rough: 0.5, metal: 0.74, noWear: true });
  const mGlass = pbr(P.glass, { rough: 0.1, metal: 0.9, noWear: true, env: 1.7 });
  const mGlow = glowMat(P.accentHex);

  // 倒角隐身流线机身 + 曲面玻璃双座气泡舱盖
  g.add(bevelPlate([[-0.82, -0.16], [0.42, -0.24], [0.96, -0.08], [0.96, 0.08], [0.42, 0.24], [-0.82, 0.16]], 0.22, mPaint, { rx: Math.PI / 2, bevel: 0.032 }));
  g.add(bevelPlate([[-0.64, 0.08], [0.18, 0.14], [0.76, 0.02], [0.22, 0.26], [-0.56, 0.24]], 0.26, mTrim, { x: 0, y: 0.02, z: 0 }));
  g.add(sph(0.22, mGlass, 0.34, 0.18, 0, { sx: 1.7, sy: 0.62, sz: 0.78, seg: 18 }));

  const rotors = [];
  for (const s of [-1, 1]) {
    // 锐利前掠倒角主翼 + 机腹双管等离子炮舱
    const wPts = [[-0.48, s * 0.22], [0.34, s * 0.76], [0.68, s * 0.62], [0.22, s * 0.22]];
    g.add(bevelPlate(wPts, 0.07, mPaintD, { x: 0, y: 0.02, z: 0, rx: Math.PI / 2, bevel: 0.016 }));
    g.add(bevelBox(0.38, 0.02, 0.025, mGlow, 0.44, 0.04, s * 0.72, { ry: s * -0.4, noShadow: true }));
    g.add(cyl(0.065, 0.075, 0.56, mSteel, 0.22, -0.15, s * 0.32, { rz: Math.PI / 2 }));
    g.add(cyl(0.032, 0.032, 0.44, mFrame, 0.56, -0.15, s * 0.32, { rz: Math.PI / 2 }));
    g.add(sph(0.034, mGlow, 0.78, -0.15, s * 0.32, { noShadow: true }));
    // 双涵道倾转悬浮涡扇环 + 离子尾焰锥
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.042, 10, 22), mFrame), -0.58, 0.04, s * 0.48, { rx: Math.PI / 2 }));
    const fan = new THREE.Group();
    fan.position.set(-0.58, 0.04, s * 0.48);
    fan.userData.spinAxis = 'y';
    for (let i = 0; i < 4; i++) fan.add(bevelBox(0.4, 0.012, 0.045, mTrim, 0, 0, 0, { ry: (i / 4) * Math.PI, bevel: 0.003 }));
    fan.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 8, 20), glowMat(P.accentHex, 0.85, true)), 0, -0.02, 0, { rx: Math.PI / 2, noShadow: true }));
    g.add(fan);
    rotors.push(fan);
    g.add(lathePart([[0.06, 0], [0.095, 0.1], [0.1, 0.22]], mSteel, { x: -0.92, y: 0.06, z: s * 0.22, rz: Math.PI / 2, seg: 16 }));
    g.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.62, 10), glowMat(P.accentHex, 0.78, true)), -1.24, 0.06, s * 0.22, { rz: Math.PI / 2, noShadow: true }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 6. 光棱坦克（抛物面聚焦反射皿 + 三爪发射臂 + 折射晶体 + 反向全息环） =================
export function buildHeroPrism(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.4, metal: 0.56 });
  const mPaintD = pbr(P.paintDark, { rough: 0.48, metal: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.34, metal: 0.55 });
  const mSteel = pbr(P.steel, { rough: 0.42, metal: 0.74 });
  const mFrame = pbr(GUNMETAL, { rough: 0.52, metal: 0.75, noWear: true });
  const mDark = pbr(DARK, { rough: 0.68, metal: 0.45, noWear: true });

  // 倒角低矮隐身底盘 + 两侧履带与 4 对负重轮
  g.add(bevelPlate([[-0.56, 0.14], [0.46, 0.14], [0.62, 0.24], [0.42, 0.36], [-0.52, 0.36]], 0.56, mPaintD, { x: 0, y: 0, z: 0 }));
  for (const s of [-1, 1]) {
    g.add(bevelBox(1.06, 0.16, 0.16, mDark, 0, 0.14, s * 0.32));
    for (const wx of [-0.36, -0.12, 0.12, 0.36]) {
      g.add(cyl(0.075, 0.075, 0.18, mFrame, wx, 0.1, s * 0.32, { rx: Math.PI / 2, seg: 12 }));
    }
    g.add(bevelPlate([[-0.54, 0.22], [0.54, 0.22], [0.48, 0.34], [-0.48, 0.34]], 0.19, mPaint, { x: 0, y: 0, z: s * 0.32 }));
    g.add(bevelBox(0.14, 0.03, 0.09, glowMat(0xbfff9f), 0.52, 0.28, s * 0.32, { noShadow: true }));
  }

  // 精雕光学炮塔：抛物面反光皿 + 3 条弯曲聚焦臂 + 八面高透晶体 + 双反向聚焦环
  const tur = new THREE.Group();
  tur.position.set(-0.04, 0.38, 0);
  tur.add(cyl(0.24, 0.28, 0.14, mSteel, 0, 0.06, 0, { seg: 18 }));
  tur.add(lathePart([[0.04, 0], [0.22, 0.05], [0.3, 0.14], [0.28, 0.16], [0.16, 0.07]], mTrim, { x: -0.02, y: 0.26, z: 0, rz: -Math.PI / 2 + 0.15, seg: 24 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    tur.add(pipeTube([
      [0.02, 0.26 + Math.cos(a) * 0.22, Math.sin(a) * 0.22],
      [0.24, 0.28 + Math.cos(a) * 0.18, Math.sin(a) * 0.18],
      [0.52, 0.29 + Math.cos(a) * 0.08, Math.sin(a) * 0.08],
    ], 0.022, mFrame, { tubular: 10 }));
  }
  const core = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 1), pbr(0xd8ffb8, { em: 0xaaff90, emi: 2.8, rough: 0.08, metal: 0.2 })), 0.24, 0.28, 0, { noShadow: true });
  const ring1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.018, 8, 28), glowMat(0x9bffd0, 0.88, true)), 0.24, 0.28, 0, { noShadow: true });
  const ring2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.014, 8, 24), glowMat(0xd8ff9c, 0.88, true)), 0.24, 0.28, 0, { rx: Math.PI / 2, noShadow: true });
  tur.add(core, ring1, ring2);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;
  g.userData.spinRings = [ring1, ring2];
  return g;
}

// ================= 7. 可变形架设载具（雷霆 12 联火箭炮 & 长剑战术导弹车：4液压支腿 + 发射架 54° 昂起） =================
export function buildHeroArtillery(side, isLongsword = false) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.42, metal: 0.54 });
  const mPaintD = pbr(P.paintDark, { rough: 0.48, metal: 0.6 });
  const mTrim = pbr(P.trim, { rough: 0.36, metal: 0.52 });
  const mSteel = pbr(P.steel, { rough: 0.44, metal: 0.72 });
  const mFrame = pbr(GUNMETAL, { rough: 0.54, metal: 0.75, noWear: true });
  const mDark = pbr(DARK, { rough: 0.72, metal: 0.35, noWear: true });
  const mChrome = pbr(CHROME, { rough: 0.22, metal: 0.9, noWear: true });
  const mGlass = pbr(P.glass, { rough: 0.12, metal: 0.88, noWear: true, env: 1.5 });
  const mRed = pbr(0xd63226, { rough: 0.32, metal: 0.42, noWear: true });

  // 倒角八轮重型战术底盘 + 装甲驾驶室与全景深色玻璃风挡
  g.add(bevelBox(1.18, 0.14, 0.52, mFrame, -0.02, 0.18, 0));
  g.add(bevelPlate([[0.18, 0.22], [0.56, 0.22], [0.64, 0.32], [0.52, 0.48], [0.18, 0.48]], 0.48, mPaint, { x: 0, y: 0, z: 0 }));
  g.add(bevelBox(0.14, 0.12, 0.42, mGlass, 0.52, 0.38, 0, { rz: -0.42 }));
  g.add(bevelBox(0.28, 0.04, 0.38, mTrim, 0.34, 0.49, 0));
  for (const s of [-1, 1]) {
    g.add(bevelBox(0.03, 0.05, 0.09, glowMat(P.accentHex), 0.63, 0.26, s * 0.16, { noShadow: true }));
  }

  // 8 只带轮毂钢圈的重型越野轮胎
  for (const x of [-0.42, -0.15, 0.14, 0.4]) {
    for (const s of [-1, 1]) {
      g.add(cyl(0.12, 0.12, 0.09, mDark, x, 0.12, s * 0.29, { rx: Math.PI / 2, seg: 14 }));
      g.add(cyl(0.06, 0.06, 0.1, mSteel, x, 0.12, s * 0.29, { rx: Math.PI / 2, seg: 10 }));
    }
  }

  // 4 条可展开液压稳定支腿（外臂 + 镀铬液压活塞 + 宽大接地防滑脚掌）
  const siegeLegs = [];
  for (const [lx, lz] of [[-0.44, 0.27], [-0.44, -0.27], [0.15, 0.27], [0.15, -0.27]]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.18, lz);
    const dir = Math.sign(lz);
    leg.add(bevelBox(0.09, 0.065, 0.34, mTrim, 0, 0, dir * 0.17));
    leg.add(cyl(0.022, 0.022, 0.22, mChrome, 0, -0.07, dir * 0.31));
    leg.add(bevelBox(0.16, 0.045, 0.16, pbr(0xe8a832, { rough: 0.45, metal: 0.4 }), 0, -0.16, dir * 0.32));
    leg.userData = { dir };
    g.add(leg);
    siegeLegs.push(leg);
  }
  g.userData.siegeLegs = siegeLegs;

  // 旋转发射座 + 真实 12 管火箭炮巢 / 车削战略弹道导弹
  const tur = new THREE.Group();
  tur.position.set(-0.22, 0.28, 0);
  tur.add(cyl(0.2, 0.22, 0.1, mSteel, 0, 0.03, 0));
  const launcher = new THREE.Group();
  launcher.position.set(0, 0.1, 0);
  launcher.rotation.z = 0.32;
  if (isLongsword) {
    // 车削长剑战略弹道导弹 + 4 片尾翼 + 双液压举升杆
    launcher.add(bevelBox(0.74, 0.07, 0.24, mFrame, 0.02, -0.02, 0));
    launcher.add(lathePart([[0.008, 0], [0.11, 0.24], [0.12, 0.96], [0.095, 1.04]], mTrim, { x: 0.56, y: 0.14, z: 0, rz: Math.PI / 2, seg: 20 }));
    launcher.add(lathePart([[0.008, 0], [0.112, 0.24]], mRed, { x: 0.56, y: 0.14, z: 0, rz: Math.PI / 2, seg: 20 }));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      launcher.add(bevelBox(0.18, 0.14, 0.022, mPaint, -0.36, 0.14 + Math.cos(a) * 0.12, Math.sin(a) * 0.12, { rx: a, bevel: 0.004 }));
    }
  } else {
    // 12 联装凹陷火箭发射箱（3行×4列真实圆形管口与猩红弹头！）
    launcher.add(bevelBox(0.68, 0.34, 0.46, mPaintD, 0.04, 0.16, 0));
    launcher.add(bevelBox(0.62, 0.05, 0.42, mTrim, 0.04, 0.34, 0));
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const ry = 0.07 + r * 0.09, rz = -0.135 + c * 0.09;
        launcher.add(cyl(0.032, 0.032, 0.08, mDark, 0.36, ry, rz, { rz: Math.PI / 2, seg: 10 }));
        launcher.add(sph(0.024, mRed, 0.39, ry, rz, { seg: 8 }));
      }
    }
  }
  tur.add(launcher);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.launcher = launcher;
  return g;
}
