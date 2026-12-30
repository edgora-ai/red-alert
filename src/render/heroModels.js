// AAA 次时代精雕 CAD 英雄模型库（装甲核心 / 高达 / 星际母舰 / 赛博红警美学）
// 核心工艺：双段倒角装甲 (ExtrudeGeometry bevel)、32段车削曲面 (LatheGeometry)、
// 实体液压与管线 (TubeGeometry)、机甲羽翼光刃、全息前臂盾、热能激光瞄准线、
// 自定义 GLSL 菲涅尔六边形能量护盾与航母无人机光尾弧
// 统一规范：原点为中心、地面单位 y=0 落地、车头朝 +X、1 单位 = 1 瓦片

import * as THREE from '../../vendor/three.module.min.js';
import { armorPbr } from './textures.js';
import { hullPlatePbr } from './militaryTextures.js';
import { PAINT_HEX } from '../sim/roster.js';

const DARK = 0x171b21;
const GUNMETAL = 0x202730;
const CHROME = 0x92a0ac;
const COPPER = 0xad6b32;

function heroPalette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  const accentHex = isP ? 0x4ae8ff : isE ? 0xff4e26 : (PAINT_HEX[side] ?? 0xffd268);
  return {
    // 真实重型军工哑光涂装（海军岩板钢蓝 / 苏式氧化铁红 / 哑光钛灰 / 磷化枪钢），彻底消除塑料玩具感
    paint: isP ? 0x244a72 : isE ? 0x82251e : (PAINT_HEX[side] ?? 0x917e46),
    paintDark: isP ? 0x16293d : isE ? 0x421716 : 0x443921,
    trim: isP ? 0x9aa9b8 : isE ? 0xb38d67 : 0xb3aa90,
    deep: isP ? 0x1a2a3b : isE ? 0x331718 : 0x2f3842,
    steel: 0x435160,
    carbon: 0x161c24,
    ink: 0x0e131b,
    glass: isP ? 0x0e2f44 : 0x361512,
    accentHex,
    amberHex: 0xf29f32,
    redHex: 0xd43524,
    goldHex: 0xb89342,
  };
}

function pbr(color, o = {}) {
  const metal = o.metal ?? 0.34;
  const useWear = !o.em && !o.map && !o.noWear && metal >= 0.18 && metal <= 0.88;
  // 旗舰/英雄装甲直接复写 512px 军工焊接装甲板 PBR（深焊缝/铆钉/掉漆磨边/油渍流挂），与全军装备共用共享纹理缓存
  const hull = useWear && !o.plainWear ? hullPlatePbr(0xc8d0d8, 0xe8eef4, { rx: 1.15, ry: 1.15 }) : null;
  const armor = useWear && !hull ? armorPbr() : null;
  // 严禁给涂装装甲挂假自发光（rim）——保留真实定向光/背光面立体明暗与沉重钢铁重量感
  const emissive = o.em ?? 0x000000;
  const emissiveIntensity = o.em ? (o.emi ?? 1) : 1;
  const hasRoughMap = Boolean(hull?.roughnessMap || armor?.roughnessMap);
  return new THREE.MeshStandardMaterial({
    color: o.map ? 0xffffff : color,
    map: o.map ?? hull?.map ?? armor?.albedoMap ?? null,
    normalMap: hull?.normalMap ?? armor?.normalMap ?? null,
    normalScale: new THREE.Vector2(o.ns ?? (hull ? 0.86 : 0.44), o.ns ?? (hull ? 0.86 : 0.44)),
    roughnessMap: hull?.roughnessMap ?? armor?.roughnessMap ?? null,
    roughness: o.rough ?? (hasRoughMap ? 0.96 : 0.62),
    metalness: metal,
    emissive,
    emissiveIntensity,
    transparent: o.alpha !== undefined,
    opacity: o.alpha ?? 1,
    envMapIntensity: o.env ?? (metal > 0.72 ? 1.04 : 0.68),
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

function bevelPlate(pts, depth, mat, o = {}) {
  const shape = new THREE.Shape();
  pts.forEach(([px, py], i) => (i ? shape.lineTo(px, py) : shape.moveTo(px, py)));
  shape.closePath();
  const bevel = o.bevel ?? Math.min(0.024, depth * 0.2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: o.seg ?? 1,
    curveSegments: o.curve ?? 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  const uv = geo.attributes.uv;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.5, uv.getY(i) * 2.5);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

function lathePart(pairs, mat, o = {}) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const geo = new THREE.LatheGeometry(pts, o.seg ?? 14);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

function pipeTube(points, radius, mat, o = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, o.tubular ?? 7, radius, o.radial ?? 5, false);
  return place(new THREE.Mesh(geo, mat), 0, 0, 0, o);
}

function bevelBox(w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  const bev = o.bevel ?? Math.min(0.015, w * 0.12, h * 0.12, d * 0.18);
  if (bev <= 0.005 || Math.min(w, h, d) <= 0.055) {
    return place(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, o);
  }
  const hw = Math.max(0.004, w * 0.5 - bev), hh = Math.max(0.004, h * 0.5 - bev);
  const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  return bevelPlate(pts, Math.max(0.01, d - bev * 1.4), mat, {
    bevel: bev,
    x, y, z, ...o,
  });
}

function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 10, 1, !!o.open), mat), x, y, z, o);
}

function sph(r, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.SphereGeometry(r, o.seg ?? 10, o.hseg ?? 7), mat), x, y, z, o);
}

// ================= 高清程序化共享贴图 =================
const SHARED_TEXTURES = new Set();
let _sharkTex = null;
let _deckTex = null;
let _hazardTex = null;

function registerShared(tex) {
  if (tex) tex.userData = { ...(tex.userData || {}), shared: true };
  SHARED_TEXTURES.add(tex);
  return tex;
}

export function isHeroSharedTexture(tex) {
  return !!tex && SHARED_TEXTURES.has(tex);
}

// 赛博红警铁甲基洛夫艇体贴图：深钢装甲拼接、暗红战纹、冷酷金属鲨鱼獠牙与猩红战术光学裂眼
function kirovHullTexture() {
  if (_sharkTex) return _sharkTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const c = cv.getContext('2d');
  // 冷峻枪钢渐层装甲底色
  const bg = c.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#2a303a');
  bg.addColorStop(0.28, '#414b58');
  bg.addColorStop(0.62, '#353e4a');
  bg.addColorStop(1, '#1a2028');
  c.fillStyle = bg;
  c.fillRect(0, 0, 512, 512);
  // 装甲缝 + 铆钉点阵 + 高光斜切反光带
  c.strokeStyle = 'rgba(10, 14, 20, 0.75)';
  c.lineWidth = 2;
  for (let y = 28; y < 512; y += 44) {
    c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke();
    c.fillStyle = 'rgba(190, 210, 230, 0.16)';
    c.fillRect(0, y + 2, 512, 1.5);
    c.fillStyle = 'rgba(12, 16, 22, 0.65)';
    for (let x = 10; x < 512; x += 20) c.fillRect(x, y - 5, 2.5, 2.5);
  }
  for (let x = 0; x < 512; x += 64) {
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke();
  }
  // 血红重装战纹 + 金色军衔双线
  c.fillStyle = '#a81814';
  c.fillRect(0, 178, 512, 26);
  c.fillStyle = '#e8a838';
  c.fillRect(0, 208, 512, 4);
  c.fillRect(0, 171, 512, 3);
  // 机首区域（y=0 为鼻尖）：锐利凶狠金属鲨鱼獠牙 + 暗红裂隙电子凶眼
  for (const cx of [128, 384]) {
    // 暗黑装甲颚框
    c.fillStyle = '#141216';
    c.beginPath();
    c.moveTo(cx - 94, 126);
    c.quadraticCurveTo(cx, 54, cx + 94, 126);
    c.quadraticCurveTo(cx, 108, cx - 94, 126);
    c.fill();
    // 深猩红裂口内腔
    c.fillStyle = '#8b0e0e';
    c.beginPath();
    c.moveTo(cx - 84, 120);
    c.quadraticCurveTo(cx, 62, cx + 84, 120);
    c.quadraticCurveTo(cx, 103, cx - 84, 120);
    c.fill();
    // 锐利钢白尖牙（上下交错）
    c.fillStyle = '#e8eff6';
    for (let i = -4; i <= 4; i++) {
      const tx = cx + i * 18;
      const topY = 74 + Math.abs(i) * 8.5;
      c.beginPath(); c.moveTo(tx - 6.5, topY); c.lineTo(tx, topY + 22); c.lineTo(tx + 6.5, topY); c.fill();
    }
    // 赛博窄缝赤红光学怒眼（不再卡通，充满杀意！）
    for (const dir of [-1, 1]) {
      c.save();
      c.translate(cx + dir * 50, 142);
      c.rotate(dir * 0.42);
      c.fillStyle = '#12151a';
      c.beginPath();
      c.moveTo(-26, 0); c.lineTo(0, -10); c.lineTo(26, 0); c.lineTo(0, 7); c.closePath();
      c.fill();
      c.fillStyle = '#ff3818';
      c.beginPath();
      c.moveTo(-20, 0); c.lineTo(0, -6); c.lineTo(20, 0); c.lineTo(0, 4); c.closePath();
      c.fill();
      c.fillStyle = '#ffe48a';
      c.fillRect(-8, -2.5, 16, 4);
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

function carrierDeckTexture() {
  if (_deckTex) return _deckTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#222a34';
  c.fillRect(0, 0, 512, 256);
  c.strokeStyle = 'rgba(10, 14, 20, 0.72)';
  c.lineWidth = 2;
  for (let x = 0; x < 512; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 256); c.stroke(); }
  for (let y = 0; y < 256; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke(); }
  // 跑道边缘双橙警戒线 + 中央发光弹射轨槽
  c.fillStyle = '#f0a630';
  c.fillRect(0, 12, 512, 8);
  c.fillRect(0, 236, 512, 8);
  c.fillStyle = '#111820';
  c.fillRect(0, 110, 512, 36);
  c.fillStyle = '#ff9842';
  for (let x = 20; x < 490; x += 48) c.fillRect(x, 123, 28, 10);
  c.strokeStyle = '#ffd268';
  c.lineWidth = 5;
  for (let x = 130; x <= 430; x += 96) {
    c.beginPath(); c.moveTo(x - 24, 62); c.lineTo(x, 128); c.lineTo(x - 24, 194); c.stroke();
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
  c.fillStyle = '#e6a618';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#161a20';
  for (let x = -128; x < 256; x += 34) {
    c.beginPath(); c.moveTo(x, 128); c.lineTo(x + 128, 0); c.lineTo(x + 145, 0); c.lineTo(x + 17, 128); c.closePath(); c.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  _hazardTex = registerShared(tex);
  return tex;
}

// ================= 自定义 GLSL 精锐超薄菲涅尔六边形能量护盾（绝不发白糊掉内部机甲！） =================
function createHexShieldMaterial(colorHex = 0x38ecff) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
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
        p *= 13.5;
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.455, 0.495, d);
      }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float ndv = abs(dot(n, v));
        // PR #46 极锐利外轮廓菲涅尔：中心 96% 水晶全透零雾白，仅外缘亮起锋利电光六角力场
        float fresnel = pow(1.0 - ndv, 4.3);
        vec3 dir = normalize(vLocalPos);
        float phi = atan(dir.z, dir.x);
        float theta = acos(clamp(dir.y, -1.0, 1.0));
        float hex = hexEdge(vec2(phi * 1.5, theta * 1.5));
        float scan = smoothstep(0.94, 1.0, sin(dir.y * 15.0 - uTime * 3.8) * 0.5 + 0.5);
        float rim = fresnel * 0.62 + hex * (0.012 + fresnel * 0.56) + scan * (0.018 + fresnel * 0.24);
        float hitBoost = uHit * (0.07 + fresnel * 0.36 + hex * 0.22);
        float alpha = clamp(rim * 0.44 + hitBoost, 0.0, 0.56);
        vec3 col = mix(uColor, vec3(0.72, 0.96, 1.0), clamp(fresnel * 0.48 + scan * 0.28 + uHit * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col * (0.88 + uHit * 0.32), alpha);
      }
    `,
  });
}

// ================= 1. 泰坦重型机甲（高达自由/装甲核心级：四片高展弦比等离子光翼 + 巨型全息前臂盾 + 过肩电磁巨炮） =================
export function buildHeroTitan(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.68 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.64 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.76 });
  const mGold = pbr(P.goldHex, { rough: 0.38, metal: 0.86, noWear: true, env: 1.15 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.86, metal: 0.24, noWear: true, env: 0.54 });
  const mChrome = pbr(CHROME, { rough: 0.34, metal: 0.90, noWear: true, env: 1.15 });
  const mCopper = pbr(COPPER, { rough: 0.44, metal: 0.84, noWear: true, env: 1.04 });
  const mGlow = glowMat(P.accentHex);
  const mGlowSoft = glowMat(P.accentHex, 0.32, true, THREE.DoubleSide);
  const mThruster = glowMat(P.accentHex, 0.88, true);
  const mAmber = glowMat(P.amberHex);
  const mRed = pbr(0xa82a20, { rough: 0.78, metal: 0.24, noWear: true, env: 0.64 });

  // 修长英雄比例机械双足（微外八战斗站姿，高机动反关节 + 脚踝散热喷口）
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(-0.04, 1.04, s * 0.3);
    hip.rotation.x = s * 0.055; // 微外八英雄站姿

    hip.add(cyl(0.09, 0.09, 0.16, mFrame, 0, 0, -s * 0.05, { rx: Math.PI / 2 }));
    hip.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 6, 14), mGlow), 0, 0, s * 0.055, { noShadow: true }));
    // 股骨内构 + 液压缸
    hip.add(cyl(0.062, 0.054, 0.46, mFrame, 0, -0.24, 0));
    hip.add(cyl(0.022, 0.022, 0.38, mTrim, -0.078, -0.24, s * 0.036, { rz: -0.14 }));
    hip.add(cyl(0.036, 0.036, 0.17, mFrame, -0.06, -0.15, s * 0.036, { rz: -0.14 }));
    // 流线锐利斜切大腿护甲
    hip.add(bevelPlate([[-0.1, 0.04], [0.15, 0.09], [0.18, -0.32], [0.05, -0.44], [-0.11, -0.36]], 0.16, mPaint, { x: 0.01, y: -0.02, z: s * 0.012 }));
    hip.add(bevelPlate([[0.06, -0.02], [0.18, 0.04], [0.2, -0.24], [0.09, -0.3]], 0.12, mTrim, { x: 0.02, y: -0.01, z: s * 0.015 }));
    hip.add(bevelBox(0.14, 0.032, 0.02, mGlow, 0.04, -0.18, s * 0.105, { noShadow: true }));

    // 膝关节 + 锋利裂刃型高达护膝（向上挑起极具侵略性！）
    const knee = new THREE.Group();
    knee.position.set(0.04, -0.48, 0);
    knee.add(cyl(0.078, 0.078, 0.2, mFrame, 0, 0, 0, { rx: Math.PI / 2 }));
    knee.add(bevelPlate([[0.02, 0.2], [0.22, 0.06], [0.16, -0.14], [0.02, -0.08]], 0.12, mTrim, { x: 0.04, y: 0.02, z: 0 }));
    knee.add(bevelBox(0.04, 0.11, 0.03, mTrim, 0.18, 0.08, 0, { rz: -0.35 }));

    // 修长小腿骨架 + 外侧推进矢量喷口 + 尖头装甲战靴
    knee.add(cyl(0.056, 0.048, 0.48, mFrame, -0.02, -0.24, 0));
    knee.add(cyl(0.02, 0.02, 0.36, mTrim, -0.095, -0.24, 0, { rz: 0.12 }));
    knee.add(bevelPlate([[-0.12, -0.04], [0.14, -0.02], [0.1, -0.44], [-0.14, -0.4]], 0.18, mPaint, { x: 0, y: 0, z: s * 0.01 }));
    knee.add(bevelPlate([[0.04, -0.08], [0.16, -0.1], [0.12, -0.38], [0.02, -0.36]], 0.12, mFrame, { x: 0.02, y: 0, z: 0 }));
    // 小腿外侧推进喷口
    knee.add(bevelBox(0.14, 0.16, 0.07, mFrame, -0.04, -0.18, s * 0.12, { rx: s * 0.22 }));
    knee.add(bevelBox(0.08, 0.05, 0.03, mGlow, -0.08, -0.24, s * 0.145, { noShadow: true }));
    // 尖锐高机动装甲战靴 + 脚踝护板
    knee.add(cyl(0.058, 0.064, 0.15, mFrame, -0.01, -0.48, 0, { rx: Math.PI / 2 }));
    knee.add(bevelPlate([[-0.22, -0.54], [0.24, -0.54], [0.34, -0.5], [0.16, -0.42], [-0.18, -0.43]], 0.21, mFrame, { x: 0, y: 0, z: 0 }));
    knee.add(bevelPlate([[0.04, -0.5], [0.3, -0.5], [0.22, -0.43], [0.02, -0.42]], 0.15, mTrim, { x: 0, y: 0.01, z: 0 }));
    knee.add(bevelPlate([[-0.3, -0.54], [-0.14, -0.54], [-0.12, -0.46], [-0.26, -0.48]], 0.12, mFrame, { x: 0, y: 0, z: 0 }));

    hip.add(knee);
    g.add(hip);
    legs.push({ hip, knee });
  }
  g.userData.legs = legs;

  // 收腰液压腹节 + 分体四片式装甲裙甲（正前金色 V 字徽记！）
  const pelvis = new THREE.Group();
  pelvis.position.set(-0.02, 1.04, 0);
  pelvis.add(bevelBox(0.34, 0.16, 0.4, mFrame, 0, 0.02, 0));
  pelvis.add(bevelPlate([[0.08, 0.1], [0.26, 0.04], [0.2, -0.22], [0.06, -0.14]], 0.16, mTrim, { x: 0.02, y: 0, z: 0 }));
  pelvis.add(bevelBox(0.04, 0.09, 0.09, mGold, 0.24, -0.04, 0, { rx: Math.PI / 4 }));
  for (const s of [-1, 1]) {
    pelvis.add(bevelPlate([[-0.18, 0.08], [0.18, 0.06], [0.14, -0.2], [-0.2, -0.18]], 0.055, mPaint, { x: 0, y: 0, z: s * 0.24, rx: s * 0.2 }));
    pelvis.add(cyl(0.022, 0.022, 0.24, mTrim, 0.07, 0.17, s * 0.1, { rz: -0.12 }));
  }
  pelvis.add(cyl(0.15, 0.19, 0.2, mFrame, -0.02, 0.16, 0));
  pelvis.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 6, 16), mGlow), -0.02, 0.14, 0, { rx: Math.PI / 2, noShadow: true }));
  g.add(pelvis);

  // 上半身独立旋转炮塔躯干（高达自由级宽肩倒三角轮廓 + 4 片等离子羽翼推进器！）
  const tur = new THREE.Group();
  tur.position.set(0, 1.28, 0);

  tur.add(bevelBox(0.5, 0.38, 0.5, mFrame, -0.04, 0.16, 0));
  for (const s of [-1, 1]) {
    tur.add(bevelPlate([[-0.22, -0.02], [0.28, -0.02], [0.4, 0.14], [0.3, 0.34], [-0.18, 0.34]], 0.19, mPaint, { x: 0, y: 0.02, z: s * 0.17 }));
    tur.add(bevelPlate([[0.12, 0.16], [0.36, 0.14], [0.28, 0.33], [0.06, 0.32]], 0.15, mTrim, { x: 0.04, y: 0.03, z: s * 0.18 }));
    for (let i = 0; i < 3; i++) {
      tur.add(bevelBox(0.055, 0.02, 0.12, mGold, 0.34 - i * 0.015, 0.06 + i * 0.042, s * 0.18));
    }
  }
  // 胸口深凹弧光反应核心 + 双金青光环
  tur.add(cyl(0.13, 0.15, 0.08, mFrame, 0.34, 0.18, 0, { rz: Math.PI / 2 }));
  tur.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 6, 16), mGlow), 0.38, 0.18, 0, { ry: Math.PI / 2, noShadow: true }));
  const core = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 1), pbr(P.accentHex, { em: P.accentHex, emi: 3.2, rough: 0.1, metal: 0.2 })), 0.36, 0.18, 0, { noShadow: true });
  tur.add(core);

  // 锐利高达指挥官头雕（压低冷峻眉甲 + 炽亮双目光学眼 + 镀金阔展 V 字天线！）
  const head = new THREE.Group();
  head.position.set(0.08, 0.42, 0);
  head.add(cyl(0.068, 0.082, 0.09, mFrame, 0, -0.02, 0));
  head.add(bevelPlate([[-0.15, 0.01], [0.13, 0.01], [0.18, 0.09], [0.11, 0.21], [-0.13, 0.19], [-0.18, 0.1]], 0.2, mTrim, { x: 0, y: 0, z: 0 }));
  head.add(bevelBox(0.22, 0.08, 0.18, mPaint, -0.01, 0.17, 0));
  head.add(bevelBox(0.14, 0.065, 0.17, mFrame, 0.095, 0.08, 0));
  head.add(bevelBox(0.06, 0.036, 0.18, mGlow, 0.155, 0.095, 0, { noShadow: true }));
  head.add(bevelBox(0.08, 0.045, 0.05, mGold, 0.12, 0.19, 0));
  head.add(bevelBox(0.04, 0.035, 0.035, mAmber, 0.15, 0.19, 0, { noShadow: true }));
  for (const s of [-1, 1]) {
    // 锐利镀金双层 V 字指挥天线
    head.add(bevelPlate([[0, 0], [0.036, 0], [-0.03, 0.36], [-0.075, 0.31]], 0.018, mGold, { x: 0.11, y: 0.16, z: s * 0.05, rx: s * 0.62, rz: -0.24 }));
    head.add(bevelPlate([[0, 0], [0.025, 0], [-0.02, 0.22], [-0.055, 0.18]], 0.014, mTrim, { x: 0.12, y: 0.15, z: s * 0.04, rx: s * 0.92, rz: -0.18 }));
  }
  tur.add(head);

  // ★ 核心帅点 1：4 片超大展开高机动「自由式」等离子光翼推进翼（赋予压倒性霸气轮廓！）
  for (const s of [-1, 1]) {
    // 主肩甲 + 6 联装凹陷微导弹巢
    const sh = new THREE.Group();
    sh.position.set(-0.02, 0.34, s * 0.42);
    sh.add(bevelPlate([[-0.24, -0.04], [0.22, -0.02], [0.28, 0.14], [0.06, 0.26], [-0.24, 0.2]], 0.22, mPaint, { x: 0, y: 0, z: 0 }));
    sh.add(bevelPlate([[-0.22, 0.14], [0.18, 0.16], [0.24, 0.28], [-0.14, 0.3]], 0.17, mTrim, { x: 0, y: 0.02, z: s * 0.04 }));
    sh.add(bevelBox(0.18, 0.028, 0.03, mGlow, 0.06, 0.14, s * 0.125, { noShadow: true }));
    const pod = new THREE.Group();
    pod.position.set(-0.08, 0.3, -s * 0.05);
    pod.add(bevelBox(0.26, 0.14, 0.18, mFrame, 0, 0, 0));
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      pod.add(cyl(0.02, 0.02, 0.05, mFrame, 0.12, -0.03 + r * 0.06, -0.05 + c * 0.05, { rz: Math.PI / 2, seg: 6 }));
      pod.add(sph(0.016, mRed, 0.14, -0.03 + r * 0.06, -0.05 + c * 0.05, { seg: 6, hseg: 4 }));
    }
    sh.add(pod);
    tur.add(sh);

    // 背后双联羽翼推进翼（上主翼 + 下副翼 + 发光等离子光刃边翼！）
    const wingRoot = new THREE.Group();
    wingRoot.position.set(-0.34, 0.28, s * 0.2);
    wingRoot.add(bevelBox(0.22, 0.34, 0.2, mPaintD, 0, -0.06, 0));
    // 上主翼（大幅向斜上方与后方展开）
    const upperWing = new THREE.Group();
    upperWing.rotation.set(s * 0.58, s * -0.34, -0.45);
    upperWing.add(bevelPlate([[-0.12, 0], [0.1, 0], [-0.04, 1.05], [-0.28, 0.86]], 0.045, mPaint, { x: 0, y: 0, z: 0 }));
    upperWing.add(bevelPlate([[-0.06, 0.18], [0.06, 0.18], [-0.03, 0.92], [-0.14, 0.82]], 0.052, mTrim, { x: 0.01, y: 0, z: 0 }));
    // 等离子光刃能量翼膜（从金属翼刃向后迸射青蓝光刃！）
    upperWing.add(bevelPlate([[-0.22, 0.14], [-0.08, 0.14], [-0.16, 1.08], [-0.52, 0.72]], 0.012, mGlowSoft, { x: 0, y: 0, z: 0, bevel: 0, noShadow: true }));
    upperWing.add(bevelBox(0.022, 0.82, 0.022, mGlow, -0.14, 0.52, 0, { rz: 0.12, noShadow: true }));
    wingRoot.add(upperWing);
    // 下副翼（向斜下外展，形成 X 型高达光翼剪影！）
    const lowerWing = new THREE.Group();
    lowerWing.rotation.set(s * 1.18, s * -0.28, -0.62);
    lowerWing.add(bevelPlate([[-0.09, 0], [0.08, 0], [-0.02, 0.74], [-0.2, 0.62]], 0.036, mPaintD, { x: 0, y: 0, z: 0 }));
    lowerWing.add(bevelPlate([[-0.16, 0.12], [-0.05, 0.12], [-0.12, 0.76], [-0.36, 0.52]], 0.01, mGlowSoft, { x: 0, y: 0, z: 0, bevel: 0, noShadow: true }));
    wingRoot.add(lowerWing);
    // 车削钟形 Vernier 主推喷口 + 蓝白尾焰
    wingRoot.add(lathePart([[0.05, 0], [0.095, 0.08], [0.115, 0.18], [0.085, 0.18]], mFrame, { x: -0.18, y: -0.12, z: 0, rz: Math.PI / 2 + 0.18, seg: 12 }));
    wingRoot.add(cyl(0.072, 0.018, 0.34, mThruster, -0.34, -0.15, 0, { rz: Math.PI / 2 + 0.18, noShadow: true, seg: 8 }));
    tur.add(wingRoot);
  }

  // ★ 核心帅点 2：双臂重型电磁轨道炮 + 左侧巨型前臂「神盾」全息光能塔盾（不对称英雄感拉满！）
  const barrels = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.2, 0.06, s * 0.46);
    arm.userData.baseX = 0.2;
    arm.add(cyl(0.082, 0.082, 0.18, mFrame, -0.12, 0.06, 0, { rx: Math.PI / 2 }));
    arm.add(bevelPlate([[-0.2, -0.09], [0.22, -0.09], [0.28, 0.04], [0.2, 0.11], [-0.2, 0.09]], 0.18, mFrame, { x: 0.02, y: 0, z: 0 }));
    arm.add(bevelBox(0.3, 0.11, 0.21, mPaint, -0.02, 0.04, 0));
    // 右臂更长主轨道巨炮 / 左臂中段轨道炮 + 巨型外挂能量塔盾
    const len = s < 0 ? 1.12 : 0.88;
    arm.add(bevelBox(len, 0.048, 0.072, mFrame, 0.14 + len * 0.5, 0.06, 0));
    arm.add(bevelBox(len, 0.048, 0.072, mFrame, 0.14 + len * 0.5, -0.06, 0));
    arm.add(bevelBox(len - 0.08, 0.032, 0.032, mGlow, 0.14 + len * 0.5, 0, 0, { noShadow: true }));
    for (let cx = 0.3; cx < len; cx += 0.2) {
      arm.add(bevelBox(0.04, 0.16, 0.105, mCopper, cx, 0, 0));
    }
    arm.add(bevelBox(0.14, 0.17, 0.12, mTrim, 0.14 + len, 0, 0));
    // 左前臂挂载「神盾」镂空力场发射框架塔盾（外置轻盈镂空装甲骨架 + 透明全息六角力场，不遮挡机体胸口与主炮！）
    if (s > 0) {
      const buckler = new THREE.Group();
      buckler.position.set(0.16, 0.02, 0.20);
      buckler.rotation.set(0.10, -0.34, 0.06);
      // 镂空双轨合金盾骨（上下两道倾斜发射臂 + 中央弧光发生器）
      buckler.add(bevelPlate([[-0.12, -0.38], [0.12, -0.38], [0.16, -0.06], [0.10, 0.42], [-0.10, 0.42], [-0.16, -0.06]], 0.032, mPaint, { x: 0, y: 0, z: 0, bevel: 0.012 }));
      buckler.add(bevelBox(0.06, 0.56, 0.042, mTrim, 0, 0.02, 0.016));
      buckler.add(bevelBox(0.28, 0.055, 0.045, mFrame, 0, 0.18, 0.015));
      buckler.add(bevelBox(0.30, 0.055, 0.045, mFrame, 0, -0.16, 0.015));
      buckler.add(bevelBox(0.045, 0.28, 0.028, mCopper, 0, 0.04, 0.034));
      buckler.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 6, 14), mGlow), 0, 0.04, 0.032, { noShadow: true }));
      // 通透半透明能量盾膜（呈现科幻科技锋芒，零灰厚板遮挡感）
      const energyPts = [[-0.28, -0.46], [0.28, -0.46], [0.38, -0.12], [0.34, 0.36], [0, 0.54], [-0.34, 0.36], [-0.38, -0.12]];
      buckler.add(bevelPlate(energyPts, 0.008, mGlowSoft, { x: 0, y: 0, z: 0.038, bevel: 0, noShadow: true }));
      arm.add(buckler);
    }
    arm.add(pipeTube([[-0.44, 0.16, -s * 0.12], [-0.34, -0.08, s * 0.04], [-0.06, -0.05, s * 0.02]], 0.02, mFrame, { tubular: 6 }));
    tur.add(arm);
    barrels.push(arm);
  }
  tur.userData.barrels = barrels;

  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;

  // PR #46 底部齐平地面的锐利 GLSL 六边形菲涅尔护盾（球冠截切 y >= 0.04，彻底消除地下穿模与雾白光球）
  const shieldMat = createHexShieldMaterial(P.accentHex);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(1.30, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.78), shieldMat);
  shieldDome.position.set(0.02, 1.08, 0);
  shieldDome.renderOrder = 10;
  shieldDome.userData = { shaderMat: shieldMat };
  g.add(shieldDome);
  g.userData.shieldDome = shieldDome;

  return g;
}

// ================= 2. 天启四履带重坦（熔融反应堆散热槽 + 热能激光瞄准线 + 过热电磁炮箍 + 熔岩尖齿撞角） =================
export function buildHeroApoc(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.66 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.74 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.88, metal: 0.22, noWear: true, env: 0.52 });
  const mChrome = pbr(CHROME, { rough: 0.36, metal: 0.88, noWear: true, env: 1.12 });
  const mCopper = pbr(COPPER, { rough: 0.44, metal: 0.84, noWear: true, env: 1.04 });
  const mGlow = glowMat(P.accentHex);
  const mMolten = glowMat(0xff6b20);
  const mHeadlamp = glowMat(0xffe6a0);
  const mRedGlow = glowMat(P.redHex);
  const mRed = pbr(0xa82a20, { rough: 0.78, metal: 0.24, noWear: true, env: 0.64 });
  const mHaz = pbr(0xffffff, { map: sharedHazardTexture(), rough: 0.82, metal: 0.16, noWear: true, env: 0.58 });

  // 倒角斜甲主车体 + 首上 6 块独立螺栓 ERA 装甲 + 侧面炽热熔融反应堆散热格栅！
  g.add(bevelPlate([[-0.78, 0.14], [0.54, 0.14], [0.84, 0.28], [0.52, 0.48], [-0.68, 0.48], [-0.84, 0.32]], 0.74, mPaintD, { x: 0, y: 0, z: 0 }));
  g.add(bevelPlate([[-0.64, 0.44], [0.46, 0.44], [0.68, 0.34], [0.46, 0.54], [-0.58, 0.54]], 0.62, mPaint, { x: 0, y: 0, z: 0 }));
  for (let i = -2; i <= 2; i++) {
    g.add(bevelBox(0.16, 0.052, 0.11, mSteel, 0.64, 0.4, i * 0.125, { rz: -0.45 }));
  }
  g.add(bevelBox(0.14, 0.07, 0.16, mDark, 0.42, 0.53, 0));
  g.add(bevelBox(0.03, 0.032, 0.12, mGlow, 0.48, 0.53, 0, { noShadow: true }));
  // 后发动机舱发出炽热熔融橙光的散热百叶窗！
  g.add(bevelBox(0.36, 0.02, 0.44, mMolten, -0.44, 0.532, 0, { noShadow: true }));
  for (let i = 0; i < 5; i++) {
    g.add(bevelBox(0.045, 0.042, 0.48, mDark, -0.6 + i * 0.08, 0.548, 0));
  }

  // 四履带独立装甲荚 + 16 枚钢轮 + 外侧镀铬螺栓护裙 + 前置热能探照灯
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-1, 1]) {
      const pod = new THREE.Group();
      pod.position.set(sx, 0, sz * 0.53);
      pod.add(bevelPlate([[-0.32, 0.08], [0.32, 0.08], [0.38, 0.22], [0.28, 0.31], [-0.28, 0.31], [-0.38, 0.22]], 0.24, mDark, { x: 0, y: 0, z: 0 }));
      for (const wx of [-0.24, -0.08, 0.08, 0.24]) {
        pod.add(cyl(0.088, 0.088, 0.26, mFrame, wx, 0.12, 0, { rx: Math.PI / 2, seg: 10 }));
        pod.add(cyl(0.044, 0.044, 0.28, mChrome, wx, 0.12, 0, { rx: Math.PI / 2, seg: 8 }));
      }
      pod.add(bevelPlate([[-0.38, 0.22], [0.38, 0.22], [0.31, 0.38], [-0.31, 0.38]], 0.28, mPaint, { x: 0, y: 0, z: 0 }));
      pod.add(bevelBox(0.58, 0.055, 0.04, mTrim, 0, 0.34, sz * 0.145));
      // 履带荚外侧发光热能槽
      pod.add(bevelBox(0.28, 0.026, 0.02, mMolten, 0, 0.27, sz * 0.155, { noShadow: true }));
      if (sx > 0) pod.add(bevelBox(0.04, 0.052, 0.12, mHeadlamp, 0.36, 0.31, 0, { noShadow: true }));
      g.add(pod);
    }
  }

  // 车首弯曲锯齿破城撞角铲（高热赤红等离子尖齿 + 警戒条纹 + 双镀铬液压推杆！）
  g.add(bevelPlate([[-0.06, 0.06], [0.06, 0.06], [0.12, 0.24], [0.02, 0.36], [-0.08, 0.32]], 1.26, mFrame, { x: 0.9, y: 0.01, z: 0 }));
  g.add(bevelBox(0.05, 0.12, 1.2, mHaz, 0.97, 0.24, 0, { rz: 0.28 }));
  for (let i = -2; i <= 2; i++) {
    g.add(lathePart([[0.054, 0], [0.036, 0.16], [0.004, 0.3]], mSteel, { x: 0.94, y: 0.11, z: i * 0.25, rz: -Math.PI / 2, seg: 6 }));
    g.add(lathePart([[0.026, 0], [0.004, 0.12]], mMolten, { x: 1.13, y: 0.11, z: i * 0.25, rz: -Math.PI / 2, seg: 6, noShadow: true }));
  }
  for (const s of [-1, 1]) {
    g.add(cyl(0.028, 0.028, 0.36, mChrome, 0.74, 0.22, s * 0.32, { rz: Math.PI / 2 - 0.18 }));
    g.add(lathePart([[0.075, 0], [0.12, 0.1], [0.145, 0.26], [0.11, 0.26]], mSteel, { x: -0.95, y: 0.34, z: s * 0.22, rz: Math.PI / 2, seg: 12 }));
    g.add(cyl(0.1, 0.1, 0.04, mRedGlow, -0.96, 0.34, s * 0.22, { rz: Math.PI / 2, noShadow: true }));
  }

  // 重型多面堡垒炮塔 + 180mm 过热电磁助推双炮 + 8联装红头VLS + 激光瞄准束！
  const tur = new THREE.Group();
  tur.position.set(-0.06, 0.56, 0);
  tur.add(bevelPlate([[-0.54, 0.0], [0.36, 0.0], [0.46, 0.12], [0.32, 0.34], [-0.44, 0.36], [-0.58, 0.18]], 0.68, mPaint, { x: 0, y: 0, z: 0 }));
  tur.add(bevelPlate([[-0.38, 0.32], [0.26, 0.32], [0.18, 0.4], [-0.32, 0.4]], 0.52, mTrim, { x: 0, y: 0, z: 0 }));
  for (const s of [-1, 1]) {
    tur.add(bevelBox(0.34, 0.18, 0.07, mPaintD, 0.14, 0.16, s * 0.37, { ry: s * -0.18 }));
    tur.add(bevelBox(0.26, 0.034, 0.025, mMolten, 0.08, 0.23, s * 0.4, { ry: s * -0.18, noShadow: true }));
    const vls = new THREE.Group();
    vls.position.set(-0.18, 0.36, s * 0.39);
    vls.rotation.z = 0.24;
    vls.add(bevelBox(0.42, 0.21, 0.22, mSteel, 0, 0, 0));
    for (const py of [-0.048, 0.048]) for (const pz of [-0.052, 0.052]) {
      vls.add(cyl(0.032, 0.032, 0.06, mDark, 0.2, py, pz, { rz: Math.PI / 2 }));
      vls.add(sph(0.026, mRed, 0.225, py, pz));
    }
    tur.add(vls);
  }
  tur.add(cyl(0.14, 0.16, 0.12, mFrame, -0.16, 0.44, -0.12));
  tur.add(bevelBox(0.22, 0.05, 0.06, mDark, -0.02, 0.52, -0.12));
  tur.add(cyl(0.014, 0.014, 0.3, mSteel, 0.14, 0.52, -0.12, { rz: Math.PI / 2 }));
  tur.add(cyl(0.008, 0.012, 0.65, mChrome, -0.46, 0.66, 0.22, { rz: 0.15 }));
  // ★ 战术火控激光瞄准指示器（炮塔前缘向前射出暗红激光细束，一眼硬核！）
  tur.add(cyl(0.024, 0.024, 0.12, mDark, 0.42, 0.28, 0, { rz: Math.PI / 2 }));
  tur.add(cyl(0.007, 0.007, 1.45, glowMat(0xff3824, 0.65, true), 1.15, 0.28, 0, { rz: Math.PI / 2, noShadow: true }));

  const barrels = [];
  for (const s of [-1, 1]) {
    const gun = new THREE.Group();
    gun.position.set(0.42, 0.14, s * 0.16);
    gun.userData.baseX = 0.42;
    gun.add(bevelBox(0.24, 0.19, 0.15, mFrame, -0.02, 0, 0));
    gun.add(lathePart([[0.066, 0], [0.06, 0.35], [0.074, 0.42], [0.074, 0.56], [0.052, 0.62], [0.044, 1.1]], mSteel, { x: 0.04, y: 0, z: 0, rz: -Math.PI / 2, seg: 12 }));
    // 炮身 3 道赤热铜箍电磁助推环
    for (const cx of [0.34, 0.58, 0.82]) {
      gun.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.014, 6, 12), mCopper), cx, 0, 0, { ry: Math.PI / 2 }));
    }
    gun.add(cyl(0.022, 0.022, 0.38, mChrome, 0.22, -0.062, 0, { rz: Math.PI / 2 }));
    gun.add(bevelBox(0.2, 0.135, 0.135, mDark, 1.12, 0, 0));
    gun.add(bevelBox(0.42, 0.026, 0.026, mMolten, 0.62, 0.068, 0, { noShadow: true }));
    tur.add(gun);
    barrels.push(gun);
  }
  tur.userData.barrels = barrels;
  g.add(tur);
  g.userData.turret = tur;

  // 聚变冲锋火焰护盾（u.juggernaut > 0 激活）
  const overdriveFx = new THREE.Group();
  const mFlame = glowMat(0xff4c1e, 0.88, true);
  for (const s of [-1, 1]) {
    overdriveFx.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.1, 10), mFlame), -1.45, 0.34, s * 0.22, { rz: Math.PI / 2, noShadow: true }));
  }
  overdriveFx.add(place(new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.055, 6, 20), glowMat(0xff5a22, 0.72, true)), 0.08, 0.24, 0, { rx: Math.PI / 2, noShadow: true }));
  overdriveFx.visible = false;
  g.add(overdriveFx);
  g.userData.overdriveFx = overdriveFx;

  return g;
}

// ================= 3. 基洛夫重型飞艇（铁甲天空要塞：冷酷钢甲尖刺撞角 + 磁暴背脊柱 + 舷侧炮塔 + 炽热吊舱） =================
export function buildHeroKirov(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.66 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.74 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.86, metal: 0.24, noWear: true, env: 0.54 });
  const mCopper = pbr(COPPER, { rough: 0.44, metal: 0.84, noWear: true, env: 1.04 });
  const mAmber = glowMat(P.amberHex);
  const mHot = glowMat(0xff451e);
  const mPropBlur = glowMat(0x202630, 0.25);
  const mJetFlame = glowMat(0xff5a22, 0.78, true);
  const mRed = pbr(0xa82a20, { rough: 0.78, metal: 0.24, noWear: true, env: 0.64 });
  const mHull = pbr(0xffffff, { map: kirovHullTexture(), rough: 0.78, metal: 0.30, noWear: true, env: 0.70 });

  // 22 段丝滑曲面气囊（兼顾近赏光滑轮廓与 8k 旗舰三角预算）
  const kirovR = x => Math.sin(Math.pow(Math.max(0.001, Math.min(0.999, (x + 1.88) / 3.76)), 0.82) * Math.PI) * 0.72;
  const profile = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const y = -1.88 + (i / N) * 3.76;
    profile.push([Math.max(0.015, kirovR(y)), y]);
  }
  g.add(lathePart(profile, mHull, { rz: -Math.PI / 2, seg: 22 }));

  // 4 道精准贴合艇体曲率方程的铆接钢骨加强环 + 顶部流线装甲背脊 + 3 座背脊红光磁暴节！
  for (const rx of [-1.12, -0.52, 0.08, 0.68]) {
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(kirovR(rx) + 0.012, 0.03, 6, 20), mFrame), rx, 0, 0, { ry: Math.PI / 2 }));
  }
  g.add(bevelPlate([[-1.25, 0.44], [-0.4, 0.69], [0.55, 0.69], [1.28, 0.44], [0.58, 0.81], [-0.5, 0.81]], 0.3, mPaint, { x: 0, y: 0, z: 0 }));
  for (const tx of [-0.5, 0.05, 0.6]) {
    g.add(cyl(0.05, 0.075, 0.18, mCopper, tx, 0.86, 0));
    g.add(sph(0.055, mHot, tx, 0.96, 0, { noShadow: true }));
  }
  // ★ 冷峻枪钢破空撞角长矛 + 4 片倒刺避雷刃（取代普通黄圆锥！）
  g.add(lathePart([[0.22, 0], [0.16, 0.16], [0.06, 0.36], [0.008, 0.56]], mFrame, { x: 1.72, y: 0, z: 0, rz: -Math.PI / 2, seg: 14 }));
  g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 6, 14), mCopper), 1.82, 0, 0, { ry: Math.PI / 2 }));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.add(bevelBox(0.32, 0.09, 0.02, mSteel, 1.88, Math.cos(a) * 0.14, Math.sin(a) * 0.14, { rx: a, bevel: 0.004 }));
  }

  // 4 片倒角十字重装甲尾翼 + 双侧舷侧防空炮塔耳台
  const finPts = [[-0.68, 0.08], [0.35, 0.04], [0.12, 0.68], [-0.6, 0.58]];
  g.add(bevelPlate(finPts, 0.068, mPaint, { x: -1.36, y: 0.36, z: 0 }));
  g.add(bevelPlate(finPts, 0.068, mPaintD, { x: -1.36, y: -0.36, z: 0, rx: Math.PI }));
  for (const s of [-1, 1]) {
    g.add(bevelPlate(finPts, 0.068, mPaint, { x: -1.36, y: 0, z: s * 0.36, rx: s * Math.PI / 2 }));
    // 舷侧炮塔耳台（双管近防机炮！）
    g.add(bevelBox(0.32, 0.16, 0.16, mFrame, 0.32, -0.18, s * 0.72));
    g.add(cyl(0.016, 0.016, 0.32, mSteel, 0.54, -0.18, s * 0.74, { rz: Math.PI / 2 }));
  }

  // 底部重装甲指挥与投弹吊舱（炽热熔炉窗 + 4 根钢桁架 + 3 枚挂弹）
  const gondola = new THREE.Group();
  gondola.position.set(0.1, -0.88, 0);
  gondola.add(bevelPlate([[-0.76, -0.14], [0.78, -0.14], [0.94, 0.02], [0.68, 0.22], [-0.68, 0.22], [-0.84, 0.04]], 0.36, mFrame, { x: 0, y: 0, z: 0 }));
  gondola.add(bevelBox(1.22, 0.09, 0.4, mPaint, 0, 0.1, 0));
  for (let i = -2; i <= 2; i++) {
    gondola.add(bevelBox(0.11, 0.075, 0.41, mAmber, 0.28 + i * 0.15, 0.02, 0, { noShadow: true }));
  }
  gondola.add(bevelBox(0.12, 0.08, 0.28, mHot, 0.86, 0.04, 0, { noShadow: true }));
  for (const bx of [-0.34, 0, 0.34]) {
    gondola.add(lathePart([[0.01, 0], [0.068, 0.08], [0.068, 0.25], [0.03, 0.32]], mRed, { x: bx, y: -0.19, z: 0, rz: -Math.PI / 2, seg: 12 }));
  }
  g.add(gondola);
  for (const sx of [-0.46, 0.56]) for (const sz of [-1, 1]) {
    g.add(pipeTube([[sx, -0.68, sz * 0.15], [sx * 0.85, -0.34, sz * 0.42]], 0.028, mSteel, { tubular: 6 }));
  }

  // 双侧吊挂流线涡桨引擎舱（赤热铜箍 + 4 叶掠角桨 + 双层火焰喷流！）
  const rotors = [];
  for (const s of [-1, 1]) {
    g.add(bevelPlate([[-0.22, -0.05], [0.22, -0.05], [0.16, 0.06], [-0.16, 0.06]], 0.56, mFrame, { x: -0.68, y: -0.26, z: s * 0.64 }));
    g.add(lathePart([[0.09, 0], [0.175, 0.12], [0.185, 0.58], [0.115, 0.74]], mPaintD, { x: -0.98, y: -0.26, z: s * 0.94, rz: -Math.PI / 2, seg: 14 }));
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.044, 6, 18), mCopper), -1.04, -0.26, s * 0.94, { ry: Math.PI / 2 }));
    const prop = new THREE.Group();
    prop.position.set(-1.08, -0.26, s * 0.94);
    prop.userData.spinAxis = 'x';
    prop.add(lathePart([[0.062, 0], [0.042, 0.14], [0.005, 0.2]], mSteel, { rz: Math.PI / 2, seg: 10 }));
    for (let i = 0; i < 4; i++) {
      prop.add(bevelPlate([[-0.015, 0.04], [0.015, 0.04], [0.052, 0.37], [-0.03, 0.39]], 0.016, mTrim, { rx: (i / 4) * Math.PI * 2, bevel: 0 }));
    }
    prop.add(cyl(0.38, 0.38, 0.01, mPropBlur, 0, 0, 0, { rz: Math.PI / 2, noShadow: true, seg: 12 }));
    g.add(prop);
    rotors.push(prop);
    g.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.68, 8), mJetFlame), -1.4, -0.26, s * 0.94, { rz: Math.PI / 2, noShadow: true }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 4. 空天航母「陨星」（战列舰级上层甲板细节：4座近防双联炮塔 + 机库力场光幕 + 舰桥全息环 + 无人机光尾弧） =================
export function buildHeroCarrier(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.68 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.64 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.76 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.86, metal: 0.24, noWear: true, env: 0.54 });
  const mDeck = pbr(0xffffff, { map: carrierDeckTexture(), rough: 0.84, metal: 0.22, noWear: true, env: 0.64 });
  const mGlass = pbr(P.glass, { rough: 0.14, metal: 0.86, noWear: true, env: 1.25 });
  const mGlow = glowMat(P.accentHex);
  const mGlowSoft = glowMat(P.accentHex, 0.38, true, THREE.DoubleSide);
  const mIon = glowMat(P.accentHex, 0.86, true);
  const mAmber = glowMat(P.amberHex);

  // 星舰双层倒角中央母体 + 中部装甲散热脊骨
  const bodyPts = [[-1.94, -0.48], [0.84, -0.68], [1.46, -0.34], [1.46, 0.34], [0.84, 0.68], [-1.94, 0.48]];
  g.add(bevelPlate(bodyPts, 0.24, mFrame, { x: 0, y: 0.0, z: 0, rx: Math.PI / 2, bevel: 0.04 }));
  const upperPts = [[-1.7, -0.38], [0.7, -0.54], [1.18, -0.26], [1.18, 0.26], [0.7, 0.54], [-1.7, 0.38]];
  g.add(bevelPlate(upperPts, 0.18, mPaintD, { x: 0, y: 0.18, z: 0, rx: Math.PI / 2, bevel: 0.032 }));
  // ★ 中央分叉机库峡谷发光力场气密幕墙（星际母舰灵魂细节！）
  g.add(bevelBox(0.06, 0.2, 0.34, mGlowSoft, 1.38, 0.1, 0, { bevel: 0, noShadow: true }));
  // 背部 4 组阶梯式散热装甲肋条
  for (let i = 0; i < 4; i++) {
    g.add(bevelBox(0.12, 0.06, 0.56, mSteel, -1.36 + i * 0.24, 0.29, 0));
    g.add(bevelBox(0.05, 0.03, 0.42, mGlow, -1.36 + i * 0.24, 0.31, 0, { noShadow: true }));
  }

  // 双分叉前甲板弹射跑道 + 4 座双联装近防轨道炮塔（武装到牙齿！）
  for (const s of [-1, 1]) {
    const prowPts = [[0.24, s * 0.2], [2.08, s * 0.2], [2.36, s * 0.36], [1.98, s * 0.65], [0.18, s * 0.68]];
    g.add(bevelPlate(prowPts, 0.14, mPaint, { x: 0, y: 0.12, z: 0, rx: Math.PI / 2, bevel: 0.025 }));
    g.add(bevelBox(1.68, 0.028, 0.32, mDeck, 1.16, 0.21, s * 0.42, { bevel: 0.005 }));
    g.add(bevelBox(1.56, 0.022, 0.026, mGlow, 1.18, 0.23, s * 0.24, { noShadow: true }));
    g.add(bevelBox(1.56, 0.022, 0.026, mGlow, 1.18, 0.23, s * 0.6, { noShadow: true }));

    const wingPts = [[-1.8, s * 0.42], [-0.46, s * 1.52], [0.36, s * 1.4], [0.84, s * 0.56]];
    g.add(bevelPlate(wingPts, 0.12, mPaint, { x: 0, y: 0.08, z: 0, rx: Math.PI / 2, bevel: 0.026 }));
    const wingTrim = [[-1.54, s * 0.64], [-0.44, s * 1.35], [0.18, s * 1.26], [0.48, s * 0.68]];
    g.add(bevelPlate(wingTrim, 0.06, mTrim, { x: 0, y: 0.15, z: 0, rx: Math.PI / 2, bevel: 0.015 }));
    g.add(bevelBox(0.58, 0.026, 0.036, mGlow, -0.1, 0.14, s * 1.42, { noShadow: true }));

    // 双侧舰体肩部各装 2 座双联近防炮塔（共 4 座！）
    for (const [tx, tz] of [[-0.78, s * 0.52], [0.58, s * 0.72]]) {
      const pd = new THREE.Group();
      pd.position.set(tx, 0.24, tz);
      pd.add(cyl(0.08, 0.1, 0.07, mFrame, 0, 0, 0));
      pd.add(bevelBox(0.14, 0.07, 0.12, mSteel, 0, 0.06, 0));
      pd.add(cyl(0.012, 0.012, 0.22, mTrim, 0.14, 0.07, -0.03, { rz: Math.PI / 2 }));
      pd.add(cyl(0.012, 0.012, 0.22, mTrim, 0.14, 0.07, 0.03, { rz: Math.PI / 2 }));
      g.add(pd);
    }

    // 舰尾双车削巨型离子推进喷口 + 内部等离子尾焰
    g.add(lathePart([[0.16, 0], [0.23, 0.14], [0.25, 0.4], [0.19, 0.4]], mSteel, { x: -2.16, y: 0.06, z: s * 0.32, rz: Math.PI / 2, seg: 14 }));
    g.add(cyl(0.17, 0.04, 0.64, mIon, -2.44, 0.06, s * 0.32, { rz: Math.PI / 2, noShadow: true, seg: 10 }));
  }

  // 偏置装甲舰岛上层建筑 + 旋转舰桥全息战术指挥环
  const island = new THREE.Group();
  island.position.set(-0.08, 0.28, 0.36);
  island.add(bevelPlate([[-0.56, 0], [0.58, 0], [0.48, 0.36], [-0.44, 0.36]], 0.32, mPaint, { x: 0, y: 0, z: 0 }));
  island.add(bevelPlate([[-0.38, 0.34], [0.44, 0.34], [0.34, 0.58], [-0.3, 0.58]], 0.24, mTrim, { x: 0, y: 0, z: 0 }));
  island.add(bevelBox(0.34, 0.085, 0.27, mAmber, 0.22, 0.45, 0, { noShadow: true }));
  island.add(bevelBox(0.46, 0.06, 0.35, mGlass, 0.08, 0.22, 0));
  island.add(cyl(0.02, 0.04, 0.46, mSteel, -0.14, 0.78, 0));
  island.add(bevelBox(0.06, 0.04, 0.36, mTrim, -0.14, 0.94, 0));
  island.add(lathePart([[0.01, 0], [0.1, 0.04], [0.14, 0.09]], mTrim, { x: 0.16, y: 0.66, z: -0.02, rz: -0.8, seg: 12 }));
  const holoRing = place(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.015, 6, 18), mIon), -0.14, 0.92, 0, { rx: Math.PI / 2, noShadow: true });
  island.add(holoRing);
  g.add(island);

  // 中央主反应核心 + 双层反旋能量环
  const core = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), pbr(P.accentHex, { em: P.accentHex, emi: 2.9, rough: 0.1, metal: 0.2 })), -0.12, 0.36, -0.08, { noShadow: true });
  const ringCore = place(new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.024, 6, 18), mIon), -0.12, 0.34, -0.08, { rx: Math.PI / 2, noShadow: true });
  g.add(core, ringCore);
  g.userData.prism = core;
  g.userData.spinRings = [holoRing, ringCore];

  // 4 座嵌入式反重力涡扇引擎井
  const rotors = [];
  for (const [ex, ez] of [[-1.12, -0.8], [-1.12, 0.8], [0.22, -0.88], [0.22, 0.88]]) {
    g.add(cyl(0.33, 0.36, 0.14, mFrame, ex, -0.02, ez, { seg: 14 }));
    g.add(cyl(0.28, 0.28, 0.16, mDark, ex, -0.02, ez, { seg: 12 }));
    const fan = new THREE.Group();
    fan.position.set(ex, -0.06, ez);
    fan.userData.spinAxis = 'y';
    for (let i = 0; i < 6; i++) {
      fan.add(bevelBox(0.5, 0.016, 0.055, mSteel, 0, 0, 0, { ry: (i / 6) * Math.PI, rx: 0.22, bevel: 0 }));
    }
    fan.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.036, 6, 16), mIon), 0, -0.06, 0, { rx: Math.PI / 2, noShadow: true }));
    g.add(fan);
    rotors.push(fan);
  }
  g.userData.rotors = rotors;

  // 6 架精雕隐身微缩拦截无人机（附带弯曲发光尾迹弧，共享材质让每架仅 3 draw-call！）
  const orbitDrones = [];
  const droneWingPts = [[-0.18, -0.22], [0.24, 0], [-0.18, 0.22], [-0.1, 0]];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Group();
    d.add(bevelPlate(droneWingPts, 0.036, mTrim, { rx: Math.PI / 2, bevel: 0 }));
    d.add(bevelBox(0.24, 0.042, 0.09, mPaint, -0.02, 0.022, 0, { bevel: 0 }));
    d.add(sph(0.045, mPaint, 0.05, 0.045, 0, { sx: 1.5, sy: 0.65, sz: 0.8, seg: 8, hseg: 6 }));
    for (const ts of [-1, 1]) {
      d.add(bevelBox(0.09, 0.07, 0.014, mTrim, -0.13, 0.05, ts * 0.075, { rx: ts * 0.35, bevel: 0 }));
    }
    // 发光引擎尾锥 + 流光拖尾丝带（同 mIon 叠加材质由 meshOptimizer 合为单 mesh）
    d.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.28, 6), mIon), -0.3, 0.01, 0, { rz: Math.PI / 2, noShadow: true }));
    d.add(pipeTube([[-0.22, 0.01, 0], [-0.55, 0.0, 0.08], [-0.95, -0.02, 0.24]], 0.014, mIon, { tubular: 6, radial: 4, noShadow: true }));
    d.userData = { phase: (i / 6) * Math.PI * 2, radius: 1.68 + (i % 2) * 0.48, alt: (i % 3 - 1) * 0.38 };
    g.add(d);
    orbitDrones.push(d);
  }
  g.userData.orbitDrones = orbitDrones;
  return g;
}

// ================= 5. 浮空炮艇「晨曦」 =================
export function buildHeroGunship(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.96, metal: 0.28, env: 0.70 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.32, env: 0.64 });
  const mTrim = pbr(P.trim, { rough: 0.88, metal: 0.42, env: 0.76 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mGlass = pbr(P.glass, { rough: 0.14, metal: 0.86, noWear: true, env: 1.25 });
  const mGlow = glowMat(P.accentHex);
  const mFanGlow = glowMat(P.accentHex, 0.84, true);

  g.add(bevelPlate([[-0.82, -0.16], [0.42, -0.24], [0.96, -0.08], [0.96, 0.08], [0.42, 0.24], [-0.82, 0.16]], 0.22, mPaint, { rx: Math.PI / 2, bevel: 0.032 }));
  g.add(bevelPlate([[-0.64, 0.08], [0.18, 0.14], [0.76, 0.02], [0.22, 0.26], [-0.56, 0.24]], 0.26, mTrim, { x: 0, y: 0.02, z: 0 }));
  g.add(sph(0.22, mGlass, 0.34, 0.18, 0, { sx: 1.7, sy: 0.62, sz: 0.78, seg: 12, hseg: 8 }));

  const rotors = [];
  for (const s of [-1, 1]) {
    const wPts = [[-0.48, s * 0.22], [0.34, s * 0.76], [0.68, s * 0.62], [0.22, s * 0.22]];
    g.add(bevelPlate(wPts, 0.07, mPaintD, { x: 0, y: 0.02, z: 0, rx: Math.PI / 2, bevel: 0.016 }));
    g.add(bevelBox(0.38, 0.02, 0.025, mGlow, 0.44, 0.04, s * 0.72, { ry: s * -0.4, noShadow: true }));
    g.add(cyl(0.065, 0.075, 0.56, mSteel, 0.22, -0.15, s * 0.32, { rz: Math.PI / 2 }));
    g.add(cyl(0.032, 0.032, 0.44, mFrame, 0.56, -0.15, s * 0.32, { rz: Math.PI / 2 }));
    g.add(sph(0.034, mGlow, 0.78, -0.15, s * 0.32, { noShadow: true }));
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.042, 6, 16), mFrame), -0.58, 0.04, s * 0.48, { rx: Math.PI / 2 }));
    const fan = new THREE.Group();
    fan.position.set(-0.58, 0.04, s * 0.48);
    fan.userData.spinAxis = 'y';
    for (let i = 0; i < 4; i++) fan.add(bevelBox(0.4, 0.012, 0.045, mTrim, 0, 0, 0, { ry: (i / 4) * Math.PI, bevel: 0 }));
    fan.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 14), mFanGlow), 0, -0.02, 0, { rx: Math.PI / 2, noShadow: true }));
    g.add(fan);
    rotors.push(fan);
    g.add(lathePart([[0.06, 0], [0.095, 0.1], [0.1, 0.22]], mSteel, { x: -0.92, y: 0.06, z: s * 0.22, rz: Math.PI / 2, seg: 12 }));
    g.add(place(new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.66, 8), mFanGlow), -1.26, 0.06, s * 0.22, { rz: Math.PI / 2, noShadow: true }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 6. 光棱坦克 =================
export function buildHeroPrism(side) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.68 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.64 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.76 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.88, metal: 0.22, noWear: true, env: 0.52 });

  g.add(bevelPlate([[-0.56, 0.14], [0.46, 0.14], [0.62, 0.24], [0.42, 0.36], [-0.52, 0.36]], 0.56, mPaintD, { x: 0, y: 0, z: 0 }));
  for (const s of [-1, 1]) {
    g.add(bevelBox(1.06, 0.16, 0.16, mDark, 0, 0.14, s * 0.32));
    for (const wx of [-0.36, -0.12, 0.12, 0.36]) {
      g.add(cyl(0.075, 0.075, 0.18, mFrame, wx, 0.1, s * 0.32, { rx: Math.PI / 2, seg: 12 }));
    }
    g.add(bevelPlate([[-0.54, 0.22], [0.54, 0.22], [0.48, 0.34], [-0.48, 0.34]], 0.19, mPaint, { x: 0, y: 0, z: s * 0.32 }));
    g.add(bevelBox(0.14, 0.03, 0.09, glowMat(0xbfff9f), 0.52, 0.28, s * 0.32, { noShadow: true }));
  }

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
  const core = new THREE.Group();
  core.position.set(0.24, 0.28, 0);
  const innerPlasma = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.095, 0),
    pbr(0x38eeff, { em: 0x22d8ff, emi: 1.55, rough: 0.14, metal: 0.18, noWear: true }),
  );
  const outerGlassMat = new THREE.MeshStandardMaterial({
    color: 0x8ef6ff, emissive: 0x1a9bc8, emissiveIntensity: 0.45,
    roughness: 0.08, metalness: 0.16, flatShading: true,
    transparent: true, opacity: 0.56, envMapIntensity: 1.45,
  });
  const outerPrism = new THREE.Mesh(new THREE.OctahedronGeometry(0.162, 1), outerGlassMat);
  core.add(innerPlasma, outerPrism);
  const ring1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.017, 8, 28), glowMat(0x6ef2ff, 0.85, true)), 0.24, 0.28, 0, { noShadow: true });
  const ring2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.014, 8, 24), glowMat(0xa8f9ff, 0.82, true)), 0.24, 0.28, 0, { rx: Math.PI / 2, noShadow: true });
  tur.add(core, ring1, ring2);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;
  g.userData.spinRings = [ring1, ring2];
  return g;
}

// ================= 7. 可变形架设载具（雷霆 12 联火箭炮 & 长剑导弹车） =================
export function buildHeroArtillery(side, isLongsword = false) {
  const P = heroPalette(side);
  const g = new THREE.Group();

  const mPaint = pbr(P.paint, { rough: 0.98, metal: 0.26, env: 0.66 });
  const mPaintD = pbr(P.paintDark, { rough: 1.0, metal: 0.30, env: 0.62 });
  const mTrim = pbr(P.trim, { rough: 0.90, metal: 0.40, env: 0.74 });
  const mSteel = pbr(P.steel, { rough: 0.74, metal: 0.78, env: 0.96 });
  const mFrame = pbr(GUNMETAL, { rough: 0.66, metal: 0.84, plainWear: true, env: 1.02 });
  const mDark = pbr(DARK, { rough: 0.88, metal: 0.20, noWear: true, env: 0.50 });
  const mChrome = pbr(CHROME, { rough: 0.36, metal: 0.88, noWear: true, env: 1.12 });
  const mGlass = pbr(P.glass, { rough: 0.14, metal: 0.86, noWear: true, env: 1.20 });
  const mRed = pbr(0xa82a20, { rough: 0.78, metal: 0.24, noWear: true, env: 0.64 });
  const mGlow = glowMat(P.accentHex);
  const mPad = pbr(0xbd882c, { rough: 0.88, metal: 0.26, env: 0.65 });

  g.add(bevelBox(1.18, 0.14, 0.52, mFrame, -0.02, 0.18, 0));
  g.add(bevelPlate([[0.18, 0.22], [0.56, 0.22], [0.64, 0.32], [0.52, 0.48], [0.18, 0.48]], 0.48, mPaint, { x: 0, y: 0, z: 0 }));
  g.add(bevelBox(0.14, 0.12, 0.42, mGlass, 0.52, 0.38, 0, { rz: -0.42 }));
  g.add(bevelBox(0.28, 0.04, 0.38, mTrim, 0.34, 0.49, 0));
  for (const s of [-1, 1]) {
    g.add(bevelBox(0.03, 0.05, 0.09, mGlow, 0.63, 0.26, s * 0.16, { noShadow: true }));
  }

  for (const x of [-0.42, -0.15, 0.14, 0.4]) {
    for (const s of [-1, 1]) {
      g.add(cyl(0.12, 0.12, 0.09, mDark, x, 0.12, s * 0.29, { rx: Math.PI / 2, seg: 10 }));
      g.add(cyl(0.06, 0.06, 0.1, mSteel, x, 0.12, s * 0.29, { rx: Math.PI / 2, seg: 8 }));
    }
  }

  const siegeLegs = [];
  for (const [lx, lz] of [[-0.44, 0.27], [-0.44, -0.27], [0.15, 0.27], [0.15, -0.27]]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.18, lz);
    const dir = Math.sign(lz);
    leg.add(bevelBox(0.09, 0.065, 0.34, mTrim, 0, 0, dir * 0.17));
    leg.add(cyl(0.022, 0.022, 0.22, mChrome, 0, -0.07, dir * 0.31, { seg: 8 }));
    leg.add(bevelBox(0.16, 0.045, 0.16, mPad, 0, -0.16, dir * 0.32));
    leg.userData = { dir };
    g.add(leg);
    siegeLegs.push(leg);
  }
  g.userData.siegeLegs = siegeLegs;

  const tur = new THREE.Group();
  tur.position.set(-0.22, 0.28, 0);
  tur.add(cyl(0.2, 0.22, 0.1, mSteel, 0, 0.03, 0));
  const launcher = new THREE.Group();
  launcher.position.set(0, 0.1, 0);
  launcher.rotation.z = 0.32;
  if (isLongsword) {
    launcher.add(bevelBox(0.74, 0.07, 0.24, mFrame, 0.02, -0.02, 0));
    launcher.add(lathePart([[0.008, 0], [0.11, 0.24], [0.12, 0.96], [0.095, 1.04]], mTrim, { x: 0.56, y: 0.14, z: 0, rz: Math.PI / 2, seg: 14 }));
    launcher.add(lathePart([[0.008, 0], [0.112, 0.24]], mRed, { x: 0.56, y: 0.14, z: 0, rz: Math.PI / 2, seg: 14 }));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      launcher.add(bevelBox(0.18, 0.14, 0.022, mPaint, -0.36, 0.14 + Math.cos(a) * 0.12, Math.sin(a) * 0.12, { rx: a, bevel: 0 }));
    }
  } else {
    launcher.add(bevelBox(0.68, 0.34, 0.46, mPaintD, 0.04, 0.16, 0));
    launcher.add(bevelBox(0.62, 0.05, 0.42, mTrim, 0.04, 0.34, 0));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      const ry = 0.07 + r * 0.09, rz = -0.135 + c * 0.09;
      launcher.add(cyl(0.032, 0.032, 0.08, mDark, 0.36, ry, rz, { rz: Math.PI / 2, seg: 6 }));
      launcher.add(sph(0.024, mRed, 0.39, ry, rz, { seg: 6, hseg: 4 }));
    }
  }
  tur.add(launcher);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.launcher = launcher;
  return g;
}
