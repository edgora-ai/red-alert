// PR #10 商业级军工硬表面 CAD 模型库（全套 9 款主力载具/无人机 + 13 栋基地核心建筑与防御炮塔）
// 核心工艺：
// - sculptPlan：任意 XZ 多边形斜甲成型 + 顶部收口/外扩锥度 + 双段倒角 + 自动三向无拉伸世界 UV
// - archVault：弧形拱顶钢肋机库成型；LatheGeometry 车削炮管/双曲冷却塔/抛物面雷达锅/储罐
// - TubeGeometry 实体液压杆、冷却管线、桁架吊臂；militaryTextures.js 多通道焊接装甲/铸钢/混凝土/履带/百叶 PBR
// - 严格兼容 UnitBatches 合批（批处理单位首网格恒为 MeshStandardMaterial，含 emissive 与有限 color）

import * as THREE from '../../vendor/three.module.min.js';
import { armorPbr } from './textures.js';
import {
  hullPlatePbr, industrialSteelPbr, concreteBunkerPbr, treadPbr, slatVentPbr,
} from './militaryTextures.js';
import { PAINT_HEX } from '../sim/roster.js';

const DARK = 0x171b21;
const GUNMETAL = 0x20262e;
const CHROME = 0x8e9ba6;
const COPPER = 0xa86832;
const CRANE_YEL = 0xb5822a;

function eqPalette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  // 真实军工哑光涂装（高辨识度海军钢蓝 / 苏式氧化铁锈红，兼顾暗夜/火山图轮廓对比）
  const paintHex = isP ? 0x2f608e : isE ? 0x862b23 : (PAINT_HEX[side] ?? 0x8f7c4a);
  const accentHex = isP ? 0x48dcff : isE ? 0xff5a2c : (PAINT_HEX[side] ?? 0xffcc5c);
  const deepHex = isP ? 0x1e3348 : isE ? 0x381c1c : new THREE.Color(paintHex).multiplyScalar(0.36).getHex();
  const trimHex = isP ? 0xa2b3c4 : isE ? 0xb48e6c : 0xa39a82;
  return {
    paint: paintHex,
    deep: deepHex,
    trim: trimHex,
    steel: 0x424e5b,
    steelDark: 0x252d36,
    carbon: 0x171d24,
    glass: isP ? 0x103147 : isE ? 0x361715 : 0x1c2a36,
    accentHex,
    amberHex: 0xeb9428,
    redHex: 0xd93826,
  };
}

function liftTintHex(hex, mul = 1.0) {
  if (mul === 1) return hex;
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * mul));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * mul));
  const b = Math.min(255, Math.round((hex & 255) * mul));
  return (r << 16) | (g << 8) | b;
}

// ---------- 材质工厂（共享中性灰度焊接装甲/铸钢 PBR + 物理校准哑光漆/锻造枪钢，彻底根除塑料玩具质感） ----------
function makeMats(side) {
  const p = eqPalette(side);
  // 全阵营共享 1 套中性灰白焊接装甲 PBR 与 1 套中性铸钢 PBR：既保留 512px 铆钉/焊缝/法线/粗糙度，又允许 L2 meshOptimizer 按顶点色合批成单 Draw Call
  const hullTex = hullPlatePbr(0xc8d0d8, 0xe8eef4, { rx: 1.05, ry: 1.05 });
  const steelTex = industrialSteelPbr(0xc8d0d8, { rx: 1.25, ry: 1.25 });
  const concTex = concreteBunkerPbr(0x828786, { rx: 1.2, ry: 1.2 });
  const treadTex = treadPbr();
  const ventTex = slatVentPbr();
  const wear = armorPbr();

  // Three.js 最终粗糙度 = roughness * roughnessMap.g；绑定已校准的 roughnessMap(~0.82) 时，材质 roughness 保持 ~0.95-1.0，杜绝双重相乘变光滑塑料！
  const textured = (hex, tex, o = {}) => new THREE.MeshStandardMaterial({
    color: tex?.map ? (o.preColored ? 0xffffff : liftTintHex(hex, o.tintLift ?? 1.0)) : hex,
    map: tex?.map ?? null,
    normalMap: tex?.normalMap ?? wear?.normalMap ?? null,
    normalScale: new THREE.Vector2(o.ns ?? 0.85, o.ns ?? 0.85),
    roughnessMap: tex?.roughnessMap ?? wear?.roughnessMap ?? null,
    roughness: o.rough ?? 0.96,
    metalness: o.metal ?? 0.24,
    envMapIntensity: o.env ?? 0.68,
  });

  const plain = (hex, o = {}) => new THREE.MeshStandardMaterial({
    color: hex,
    normalMap: o.noWear ? null : (wear?.normalMap ?? null),
    normalScale: new THREE.Vector2(o.ns ?? 0.36, o.ns ?? 0.36),
    roughnessMap: o.noWear ? null : (wear?.roughnessMap ?? null),
    roughness: o.rough ?? (o.noWear ? 0.56 : 0.78),
    metalness: o.metal ?? 0.58,
    emissive: o.em ?? 0x000000,
    emissiveIntensity: o.emi ?? 1,
    transparent: o.alpha !== undefined,
    opacity: o.alpha ?? 1,
    envMapIntensity: o.env ?? 0.85,
    side: o.side ?? THREE.FrontSide,
  });

  return {
    p,
    hullTex,
    steelTex,
    // 哑光 CARC 军工烤漆（金属度 0.22-0.28 + 有效粗糙度 ~0.80，仅磨损边沿 0.28 泛钢光）
    paint: textured(p.paint, hullTex, { rough: 0.98, metal: 0.24, ns: 0.92, env: 0.65 }),
    deep: textured(p.deep, hullTex, { rough: 1.0, metal: 0.28, ns: 0.86, env: 0.62 }),
    trim: textured(p.trim, hullTex, { rough: 0.92, metal: 0.38, ns: 0.78, env: 0.74 }),
    // 重型喷砂铸钢与暗钢骨架（高金属度 + 缎面粗糙度 ~0.62，与哑光漆面形成强质感对比）
    steel: textured(p.steel, hullTex, { rough: 0.76, metal: 0.76, ns: 0.88, env: 0.95 }),
    steelDark: textured(p.steelDark, hullTex, { rough: 0.82, metal: 0.72, ns: 0.86, env: 0.88 }),
    conc: textured(0x828786, concTex, { rough: 0.98, metal: 0.08, ns: 0.92, env: 0.50, preColored: true }),
    tread: textured(DARK, treadTex, { rough: 0.94, metal: 0.22, ns: 1.0, env: 0.52, preColored: true }),
    vent: textured(0x1b222a, ventTex, { rough: 0.86, metal: 0.45, ns: 1.0, env: 0.65, preColored: true }),
    // 磷化锻造枪钢炮管（有效粗糙度 0.62*0.78=0.48，真实重炮冷钢质感）
    gun: plain(GUNMETAL, { rough: 0.62, metal: 0.86, env: 1.05, ns: 0.42 }),
    dark: plain(DARK, { rough: 0.96, metal: 0.16, env: 0.52 }),
    chrome: plain(CHROME, { rough: 0.44, metal: 0.88, env: 1.08 }),
    copper: plain(COPPER, { rough: 0.54, metal: 0.84, env: 1.02 }),
    crane: textured(CRANE_YEL, hullTex, { rough: 0.92, metal: 0.24, ns: 0.84, env: 0.66 }),
    glass: plain(p.glass, { rough: 0.16, metal: 0.82, em: p.accentHex, emi: 0.18, noWear: true, env: 1.15 }),
    // 克制式战术微光（绝不使用宽大塑料霓虹灯条，只做细小光学瞄具/信号灯）
    glow: plain(p.accentHex, { em: p.accentHex, emi: 1.15, rough: 0.24, metal: 0.15, noWear: true }),
    energy: plain(p.accentHex, { em: p.accentHex, emi: 1.55, rough: 0.20, metal: 0.10, noWear: true }),
    amber: plain(p.amberHex, { em: p.amberHex, emi: 1.25, rough: 0.24, metal: 0.15, noWear: true }),
    red: plain(p.redHex, { em: p.redHex, emi: 1.15, rough: 0.24, metal: 0.15, noWear: true }),
    plain,
    textured,
  };
}

// ---------- 硬表面雕塑几何工具 ----------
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

// 为任意多面体自动生成世界比例三向投影 UV（确保斜面/倒角/弧面贴图绝不拉伸）
function applyBoxUVs(geo, uvScale = 0.85) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * uvScale + 0.5;
      uv[i * 2 + 1] = z * uvScale + 0.5;
    } else if (ax >= az) {
      uv[i * 2] = z * uvScale + 0.5;
      uv[i * 2 + 1] = y * uvScale + 0.5;
    } else {
      uv[i * 2] = x * uvScale + 0.5;
      uv[i * 2 + 1] = y * uvScale + 0.5;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// 打破“直来直去”的核心原语：按水平 XZ 任意多边形轮廓垂直挤出，支持顶面收口/外扩斜甲 + 双段倒角 + 三向世界 UV
function sculptPlan(xzPts, height, mat, o = {}) {
  const shape = new THREE.Shape();
  xzPts.forEach(([px, pz], i) => (i ? shape.lineTo(px, -pz) : shape.moveTo(px, -pz)));
  shape.closePath();
  const bevel = o.bevel ?? Math.min(0.022, height * 0.20);
  const coreH = Math.max(0.01, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: o.seg ?? 2,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);
  // 基准底面落至 y = 0
  geo.translate(0, bevel, 0);

  const tsX = o.topScaleX ?? o.topScale ?? 1;
  const tsZ = o.topScaleZ ?? o.topScale ?? 1;
  const shiftX = o.topShiftX ?? 0;
  if (tsX !== 1 || tsZ !== 1 || shiftX !== 0) {
    let cx = 0, cz = 0;
    for (const [px, pz] of xzPts) { cx += px; cz += pz; }
    cx /= xzPts.length; cz /= xzPts.length;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(0, Math.min(1, y / (height || 1)));
      const sx = 1 + (tsX - 1) * t;
      const sz = 1 + (tsZ - 1) * t;
      pos.setX(i, cx + (pos.getX(i) - cx) * sx + shiftX * t);
      pos.setZ(i, cz + (pos.getZ(i) - cz) * sz);
    }
  }
  applyBoxUVs(geo, o.uvScale ?? 0.9);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

// 侧剖面（XY 轮廓）沿 Z 轴挤出（适合履带包体、弧形穹顶机库与楔形侧甲）
function sculptSide(xyPts, depth, mat, o = {}) {
  const shape = new THREE.Shape();
  xyPts.forEach(([px, py], i) => (i ? shape.lineTo(px, py) : shape.moveTo(px, py)));
  shape.closePath();
  const bevel = o.bevel ?? Math.min(0.02, depth * 0.16);
  const coreD = Math.max(0.01, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreD,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: o.seg ?? 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -coreD * 0.5);
  applyBoxUVs(geo, o.uvScale ?? 0.9);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

// 八角斜切底座/甲板多边形生成器
function octPts(hx, hz, ch = Math.min(hx, hz) * 0.28) {
  return [
    [-hx + ch, -hz], [hx - ch, -hz], [hx, -hz + ch], [hx, hz - ch],
    [hx - ch, hz], [-hx + ch, hz], [-hx, hz - ch], [-hx, -hz + ch],
  ];
}

function lathePart(pairs, mat, o = {}) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  return place(new THREE.Mesh(new THREE.LatheGeometry(pts, o.seg ?? 22), mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

function pipeTube(points, radius, mat, o = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return place(new THREE.Mesh(new THREE.TubeGeometry(curve, o.tubular ?? 14, radius, o.radial ?? 8, false), mat), 0, 0, 0, o);
}

function strut(a, b, r, mat) {
  const p1 = new THREE.Vector3(...a), p2 = new THREE.Vector3(...b);
  const dir = p2.clone().sub(p1);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), mat);
  m.position.copy(p1).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 14, 1, !!o.open), mat), x, y, z, o);
}

function box(w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (!o.rawUv) applyBoxUVs(geo, o.uvScale ?? 0.9);
  return place(new THREE.Mesh(geo, mat), x, y, z, o);
}

function sph(r, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.SphereGeometry(r, o.seg ?? 14, o.hseg ?? 10), mat), x, y, z, o);
}

// 车削精雕重型主炮（热护套分段 + 抽烟装置凸鼓 + 炮口制退器开孔 + 基准传感头）
function cadBarrel(len, r, x, y, z, mGun, mDark, mSteel) {
  const g = new THREE.Group();
  const pairs = [
    [r * 1.25, -len * 0.50],
    [r * 1.18, -len * 0.24],
    [r * 1.48, -len * 0.18], // 抽烟装置 Bore Evacuator
    [r * 1.48,  len * 0.04],
    [r * 1.00,  len * 0.08],
    [r * 0.92,  len * 0.40],
    [r * 1.42,  len * 0.43], // 多腔炮口制退器
    [r * 1.42,  len * 0.50],
    [r * 0.62,  len * 0.50],
  ];
  g.add(lathePart(pairs, mGun, { seg: 14, rz: -Math.PI / 2 }));
  g.add(cyl(r * 1.56, r * 1.56, len * 0.075, mDark, len * 0.46, 0, 0, { seg: 8, rz: -Math.PI / 2 }));
  g.add(box(len * 0.05, r * 0.7, r * 0.35, mSteel, len * 0.46, r * 1.35, 0)); // 炮口基准传感器
  g.position.set(x, y, z);
  g.userData.baseX = x;
  return g;
}

// 深花纹重型越野车轮（胎冠 + 凹陷轮辋 + 金属六孔轮毂 + 中央轴头）
function cadWheel(r, w, x, z, mTire, mHub, mDark) {
  const g = new THREE.Group();
  g.add(cyl(r, r, w, mTire, 0, 0, 0, { seg: 14, rx: Math.PI / 2 }));
  g.add(cyl(r * 0.64, r * 0.64, w * 1.06, mDark, 0, 0, 0, { seg: 10, rx: Math.PI / 2 }));
  g.add(cyl(r * 0.46, r * 0.46, w * 1.14, mHub, 0, 0, 0, { seg: 8, rx: Math.PI / 2 }));
  g.add(cyl(r * 0.18, r * 0.18, w * 1.22, mDark, 0, 0, 0, { seg: 6, rx: Math.PI / 2 }));
  g.position.set(x, r, z);
  return g;
}

// =========================================================================
// 1. 猎豹 II 主战坦克 (cheetah — 豹 2A7 箭头楔形复合装甲)
//    & 暴君双管重坦 (tyrant — 重型六角破甲炮塔 + 倾斜 ERA + 双外挂副油箱)
// =========================================================================
export function buildCadTank(side, heavy = false) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const trackZ = heavy ? 0.37 : 0.305;

  // 1) 首网格（MeshStandardMaterial，兼容 UnitBatches 受击闪光）：斜角收口复合成型车体（打破矩形！）
  const hullXZ = heavy
    ? [[-0.56, -0.28], [0.36, -0.32], [0.60, -0.22], [0.60, 0.22], [0.36, 0.32], [-0.56, 0.28]]
    : [[-0.52, -0.24], [0.34, -0.26], [0.58, -0.17], [0.58, 0.17], [0.34, 0.26], [-0.52, 0.24]];
  g.add(sculptPlan(hullXZ, 0.24, M.paint, { y: 0.11, topScaleX: 0.88, topScaleZ: 0.84, topShiftX: -0.04, bevel: 0.018 }));
  // 上车体暗钢防滑甲板 + 独立百叶散热窗 + 驾驶舱潜望镜凸包
  g.add(sculptPlan(octPts(heavy ? 0.44 : 0.40, heavy ? 0.24 : 0.20, 0.08), 0.045, M.deep, { y: 0.34, x: -0.08, topScale: 0.92, bevel: 0.008 }));
  g.add(box(0.24, 0.025, heavy ? 0.38 : 0.30, M.vent, -0.34, 0.388, 0, { rawUv: true }));
  g.add(sculptPlan(octPts(0.11, 0.09, 0.03), 0.05, M.steelDark, { y: 0.31, x: 0.34, z: -0.08, topScale: 0.72, bevel: 0.006 }));

  // 2) 履带总成 + 6 组双排负重轮 + 前后主/诱导轮 + 斜切侧裙板 + 泥板
  for (const s of [-1, 1]) {
    const trkXY = [[-0.56, 0.04], [0.55, 0.04], [0.61, 0.17], [0.53, 0.24], [-0.52, 0.24], [-0.60, 0.16]];
    g.add(sculptSide(trkXY, heavy ? 0.16 : 0.125, M.tread, { z: s * trackZ, bevel: 0.012, uvScale: 1.4 }));
    for (let wi = 0; wi < 6; wi++) {
      const wx = -0.42 + wi * 0.168;
      g.add(cyl(0.052, 0.052, heavy ? 0.18 : 0.145, M.steel, wx, 0.095, s * trackZ, { seg: 8, rx: Math.PI / 2 }));
      g.add(cyl(0.024, 0.024, heavy ? 0.19 : 0.155, M.dark, wx, 0.095, s * trackZ, { seg: 6, rx: Math.PI / 2 }));
    }
    // 倾斜复合侧裙 + 斜角前泥板
    const skirtXY = [[-0.54, 0.18], [0.52, 0.18], [0.58, 0.26], [0.46, 0.30], [-0.52, 0.30]];
    g.add(sculptSide(skirtXY, 0.045, M.paint, { z: s * (trackZ + (heavy ? 0.082 : 0.066)), bevel: 0.008 }));
    // 暴君：侧裙 4 块 20° 斜倾反应装甲（ERA）+ 后部外挂卧式圆柱副油箱！
    if (heavy) {
      for (const ex of [-0.30, -0.08, 0.14, 0.36]) {
        g.add(box(0.15, 0.085, 0.036, M.steelDark, ex, 0.245, s * (trackZ + 0.115), { rx: s * 0.22 }));
      }
      g.add(cyl(0.068, 0.068, 0.26, M.deep, -0.60, 0.30, s * 0.17, { seg: 12, rx: Math.PI / 2 }));
      g.add(cyl(0.072, 0.072, 0.03, M.steel, -0.60, 0.30, s * 0.17, { seg: 10, rx: Math.PI / 2 }));
    } else {
      // 猎豹：楔形前部附加装甲颊护板
      g.add(box(0.24, 0.09, 0.035, M.trim, 0.34, 0.255, s * (trackZ + 0.09), { ry: s * -0.16 }));
    }
    // 精致微型战术前大灯与暗红尾灯（非大块霓虹条）
    g.add(box(0.03, 0.026, 0.055, M.glow, 0.56, 0.26, s * (trackZ - 0.02), { noShadow: true }));
    g.add(box(0.022, 0.024, 0.048, M.red, -0.57, 0.27, s * (trackZ - 0.02), { noShadow: true }));
  }

  // 3) 真正打破矩形的独立旋转炮塔！
  const tur = new THREE.Group();
  tur.position.set(heavy ? -0.04 : -0.02, 0.37, 0);
  if (heavy) {
    // 暴君：宽体六角重装破甲炮塔 + 两侧 28° 斜切重装反应甲颊 + 双管摇架护盾
    const turXZ = [[-0.36, -0.22], [0.06, -0.28], [0.34, -0.18], [0.34, 0.18], [0.06, 0.28], [-0.36, 0.22]];
    tur.add(sculptPlan(turXZ, 0.19, M.paint, { topScaleX: 0.84, topScaleZ: 0.78, bevel: 0.018 }));
    tur.add(sculptPlan(octPts(0.11, 0.16, 0.03), 0.13, M.steel, { x: 0.30, y: 0.02, topScale: 0.82, bevel: 0.01 }));
    for (const s of [-1, 1]) {
      // 侧颊楔形 ERA 阵
      tur.add(box(0.28, 0.11, 0.055, M.steelDark, 0.08, 0.095, s * 0.265, { ry: s * -0.34, rx: s * 0.24 }));
      tur.add(box(0.22, 0.09, 0.045, M.trim, -0.18, 0.095, s * 0.265, { ry: s * 0.14 }));
    }
  } else {
    // 猎豹 II：经典豹 2A7 尖锐箭头楔形复合装甲炮塔（Arrowhead Composite Turret！）
    const turXZ = [[-0.36, -0.17], [0.08, -0.23], [0.38, -0.07], [0.38, 0.07], [0.08, 0.23], [-0.36, 0.17]];
    tur.add(sculptPlan(turXZ, 0.17, M.paint, { topScaleX: 0.84, topScaleZ: 0.80, topShiftX: -0.02, bevel: 0.016 }));
    // 左右箭头尖楔外挂模块化复合附加甲
    for (const s of [-1, 1]) {
      const wedge = [[0.06, s * 0.18], [0.39, s * 0.06], [0.33, s * 0.15], [0.04, s * 0.26]];
      tur.add(sculptPlan(s > 0 ? wedge : wedge.slice().reverse(), 0.13, M.deep, { y: 0.015, topScale: 0.86, bevel: 0.01 }));
    }
    tur.add(sculptPlan(octPts(0.09, 0.10, 0.025), 0.11, M.steel, { x: 0.32, y: 0.02, topScale: 0.80, bevel: 0.008 }));
  }

  // 炮塔尾舱镂空储物栏 + 两侧 4 联烟雾弹发射筒 + 车长周视光瞄 + RWS 遥控武器站 + 双通信天线
  tur.add(sculptPlan(octPts(0.11, heavy ? 0.19 : 0.15, 0.03), 0.10, M.steelDark, { x: -0.38, y: 0.04, topScale: 0.92, bevel: 0.008 }));
  tur.add(pipeTube([[-0.44, 0.15, -0.15], [-0.49, 0.15, -0.15], [-0.49, 0.15, 0.15], [-0.44, 0.15, 0.15]], 0.011, M.steel));
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      tur.add(cyl(0.014, 0.016, 0.075, M.gun, 0.08 + k * 0.04, 0.13, s * (heavy ? 0.25 : 0.21), { seg: 6, rz: -0.85, ry: s * 0.42 }));
    }
  }
  tur.add(cyl(0.082, 0.095, 0.046, M.steel, -0.07, 0.195, -0.075, { seg: 12 }));
  tur.add(cyl(0.048, 0.056, 0.068, M.steelDark, 0.06, 0.20, 0.08, { seg: 8 }));
  tur.add(box(0.022, 0.026, 0.044, M.glow, 0.095, 0.208, 0.08, { noShadow: true }));
  tur.add(cyl(0.011, 0.013, 0.22, M.dark, 0.04, 0.235, -0.075, { seg: 6, rz: -Math.PI / 2 })); // RWS 机枪
  tur.add(cyl(0.005, 0.008, 0.38, M.dark, -0.34, 0.34, -0.14, { seg: 5 }));
  tur.add(cyl(0.005, 0.007, 0.28, M.dark, -0.34, 0.29, 0.14, { seg: 5 }));

  const guns = heavy
    ? [cadBarrel(0.82, 0.040, 0.52, 0.09, -0.105, M.gun, M.dark, M.steel), cadBarrel(0.82, 0.040, 0.52, 0.09, 0.105, M.gun, M.dark, M.steel)]
    : [cadBarrel(0.80, 0.036, 0.52, 0.085, 0, M.gun, M.dark, M.steel)];
  tur.add(...guns);
  tur.userData.barrels = guns;
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

// =========================================================================
// 2. 猎手 6×6 铠甲弹炮合一防空车 (hunter — 尖首 V 形防雷装甲车 + 筒式导弹 + 曲面扫描雷达)
// =========================================================================
export function buildCadHunter(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 尖首六边形防雷装甲车体（首网格为 MeshStandardMaterial，彻底告别方形盒子！）
  const hullXZ = [[-0.50, -0.19], [0.24, -0.23], [0.54, -0.11], [0.54, 0.11], [0.24, 0.23], [-0.50, 0.19]];
  g.add(sculptPlan(hullXZ, 0.24, M.paint, { y: 0.12, topScaleX: 0.86, topScaleZ: 0.78, topShiftX: -0.04, bevel: 0.016 }));
  // 前部斜窗装甲护眉 + 嵌入式深蓝/暗红防弹风挡 + 前部钢管防撞牛栏
  g.add(sculptPlan([[-0.18, -0.17], [0.26, -0.17], [0.40, -0.11], [0.40, 0.11], [0.26, 0.17], [-0.18, 0.17]], 0.07, M.deep, { y: 0.34, topScale: 0.84, bevel: 0.009 }));
  g.add(box(0.11, 0.068, 0.26, M.glass, 0.39, 0.31, 0, { rz: -0.58 }));
  g.add(pipeTube([[0.50, 0.14, -0.17], [0.56, 0.20, -0.14], [0.56, 0.20, 0.14], [0.50, 0.14, 0.17]], 0.014, M.steel));
  g.add(box(0.22, 0.025, 0.26, M.vent, -0.32, 0.365, 0, { rawUv: true }));

  // 6 只深胎纹重型越野车轮 + 斜切轮眉挡泥板
  for (const s of [-1, 1]) {
    g.add(box(0.03, 0.026, 0.055, M.glow, 0.51, 0.23, s * 0.13, { noShadow: true }));
    g.add(box(0.02, 0.024, 0.048, M.red, -0.51, 0.25, s * 0.14, { noShadow: true }));
    for (const wx of [-0.32, 0.0, 0.30]) {
      g.add(cadWheel(0.108, 0.078, wx, s * 0.245, M.tread, M.steel, M.dark));
      g.add(box(0.20, 0.028, 0.085, M.steelDark, wx, 0.245, s * 0.24)); // 独立轮拱护眉
    }
  }

  // 铠甲式开放防空炮塔：八角基座 + 双联 30mm 速射机炮 + 两侧 4 联圆柱防空导弹筒 + 曲面格栅搜索雷达
  const tur = new THREE.Group();
  tur.position.set(-0.08, 0.40, 0);
  tur.add(cyl(0.14, 0.17, 0.12, M.steel, 0, 0.06, 0, { seg: 8 }));
  // 双联长管速射防空机炮
  for (const s of [-1, 1]) {
    tur.add(cyl(0.012, 0.016, 0.40, M.gun, 0.24, 0.08, s * 0.05, { seg: 8, rz: -Math.PI / 2 }));
    // 圆柱 4 联装防空导弹发射管束（取代旧版方块！）
    const pod = new THREE.Group();
    pod.position.set(0.0, 0.11, s * 0.18);
    pod.rotation.z = 0.34;
    pod.add(sculptPlan(octPts(0.14, 0.065, 0.02), 0.13, M.steelDark, { y: -0.065, bevel: 0.006 }));
    for (const [dy, dz] of [[-0.032, -0.028], [-0.032, 0.028], [0.032, -0.028], [0.032, 0.028]]) {
      pod.add(cyl(0.024, 0.024, 0.36, M.trim, 0.02, dy, dz, { seg: 8, rz: -Math.PI / 2 }));
      pod.add(cyl(0.008, 0.022, 0.04, M.amber, 0.21, dy, dz, { seg: 8, rz: -Math.PI / 2, noShadow: true }));
    }
    tur.add(pod);
  }
  // 顶部弧形条状搜索雷达板 + 光电追踪球
  tur.add(cyl(0.025, 0.032, 0.10, M.steelDark, -0.04, 0.15, 0, { seg: 8 }));
  const radarArc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.055, 10, 1, true, -0.85, 1.7),
    M.trim,
  );
  radarArc.position.set(-0.08, 0.21, 0);
  radarArc.rotation.y = Math.PI / 2;
  tur.add(radarArc);
  tur.add(sph(0.045, M.dark, 0.10, 0.15, 0, { seg: 8 }));
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

// =========================================================================
// 3. 驮马重型工业采矿车 (harvester — 外扩梯形重卡矿斗 + 液压颚式破碎铲 + 双镀铬排气)
// =========================================================================
export function buildCadHarvester(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 工业重卡大梁底盘
  g.add(sculptPlan(octPts(0.54, 0.26, 0.06), 0.11, M.steelDark, { y: 0.12, bevel: 0.012 }));
  // 前置斜切收口装甲驾驶室 + 车顶防滚护笼 + 嵌入式风挡
  const cabXZ = [[0.14, -0.25], [0.46, -0.24], [0.58, -0.17], [0.58, 0.17], [0.46, 0.24], [0.14, 0.25]];
  g.add(sculptPlan(cabXZ, 0.25, M.paint, { y: 0.22, topScaleX: 0.80, topScaleZ: 0.84, topShiftX: -0.04, bevel: 0.015 }));
  g.add(box(0.12, 0.095, 0.34, M.glass, 0.49, 0.36, 0, { rz: -0.52 }));
  // 驾驶室前防撞钢架 + 顶置琥珀色工程警示灯
  g.add(pipeTube([[0.18, 0.47, -0.18], [0.44, 0.47, -0.18], [0.44, 0.47, 0.18], [0.18, 0.47, 0.18]], 0.012, M.steel));
  g.add(cyl(0.036, 0.042, 0.048, M.amber, 0.30, 0.495, 0, { seg: 8, noShadow: true }));

  // 前部关节式重型颚式破碎采矿铲 + 带刀齿旋转滚筒 + 双液压推杆 + 两侧输矿软管
  const scoopXZ = [[0.54, -0.32], [0.70, -0.34], [0.76, -0.26], [0.76, 0.26], [0.70, 0.34], [0.54, 0.32]];
  g.add(sculptPlan(scoopXZ, 0.12, M.steel, { y: 0.05, topScale: 1.06, bevel: 0.01 }));
  g.add(cyl(0.072, 0.072, 0.56, M.tread, 0.72, 0.10, 0, { seg: 12, rx: Math.PI / 2 })); // 齿状破碎滚筒
  for (const z of [-0.22, -0.11, 0, 0.11, 0.22]) {
    g.add(cyl(0.088, 0.088, 0.025, M.chrome, 0.72, 0.10, z, { seg: 6, rx: Math.PI / 2 })); // 破碎齿环
  }
  for (const s of [-1, 1]) {
    g.add(pipeTube([[0.42, 0.26, s * 0.24], [0.58, 0.22, s * 0.28], [0.68, 0.14, s * 0.28]], 0.024, M.chrome));
    g.add(pipeTube([[0.48, 0.16, s * 0.28], [0.22, 0.30, s * 0.31], [-0.08, 0.44, s * 0.28]], 0.026, M.copper)); // 侧面输矿导管
    // 双镀铬高竖排气管 + 防烫护罩
    g.add(cyl(0.024, 0.028, 0.42, M.chrome, 0.15, 0.48, s * 0.25, { seg: 8 }));
    g.add(cyl(0.036, 0.036, 0.18, M.steelDark, 0.15, 0.46, s * 0.25, { seg: 8 }));
    // 6 只巨型矿卡深纹越野胎
    for (const wx of [-0.38, -0.04, 0.36]) g.add(cadWheel(0.13, 0.095, wx, s * 0.305, M.tread, M.steel, M.dark));
  }

  // 后部外扩梯形重型自卸矿斗（上宽下窄 topScale = 1.18，彻底打破长方体盒子！）+ 外侧结构加强工字肋 + 警示护边
  const bedXZ = [[-0.56, -0.23], [0.14, -0.23], [0.14, 0.23], [-0.56, 0.23]];
  g.add(sculptPlan(bedXZ, 0.23, M.steel, { y: 0.22, topScaleX: 1.10, topScaleZ: 1.22, bevel: 0.015 }));
  // 矿斗外侧 3 道斜向结构加强肋条 + 顶部黄色工业护沿
  for (const rx of [-0.46, -0.21, 0.04]) {
    for (const s of [-1, 1]) {
      g.add(box(0.042, 0.22, 0.042, M.steelDark, rx, 0.34, s * 0.265, { rx: s * -0.18 }));
    }
  }
  for (const s of [-1, 1]) {
    g.add(box(0.76, 0.036, 0.045, M.crane, -0.21, 0.46, s * 0.275));
  }
  // 满载高纯金晶矿簇（随 load 平滑显隐）
  const ore = new THREE.Group();
  ore.position.set(-0.21, 0.44, 0);
  ore.visible = false;
  ore.add(sculptPlan(octPts(0.32, 0.22, 0.06), 0.08, M.plain(0x3a3228, { rough: 0.92, metal: 0.1, noWear: true }), { topScale: 0.85, bevel: 0.01 }));
  const mGoldA = M.plain(0xf2c852, { rough: 0.22, metal: 0.78, em: 0xe8b030, emi: 0.72, noWear: true });
  const mGoldB = M.plain(0xffe07a, { rough: 0.20, metal: 0.80, em: 0xffc842, emi: 0.85, noWear: true });
  for (const [ox, oz, h, rz, m] of [[0.15, 0.08, 0.22, 0.22, mGoldA], [-0.15, -0.06, 0.20, -0.24, mGoldB], [0, 0.02, 0.27, 0.08, mGoldB], [-0.04, 0.12, 0.16, 0.32, mGoldA]]) {
    ore.add(cyl(0.012, 0.068, h, m, ox, h * 0.5, oz, { seg: 6, rz }));
  }
  g.add(ore);
  g.userData.oreFill = ore;
  return g;
}

// =========================================================================
// 4. 重型基地车 MCV (mcv — 8×8 超重型特种工程底盘 + 双圆柱液压罐 + 折叠桁架吊臂 + 铰接展开侧翼)
// =========================================================================
export function buildCadMcv(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 8×8 重型特种大梁底盘 + 前部防撞牛栏
  g.add(sculptPlan(octPts(0.66, 0.30, 0.08), 0.13, M.steelDark, { y: 0.14, bevel: 0.014 }));
  g.add(pipeTube([[0.64, 0.18, -0.22], [0.71, 0.24, -0.18], [0.71, 0.24, 0.18], [0.64, 0.18, 0.22]], 0.016, M.steel));

  // 前置尖鼻全景指挥桥（斜向收口，绝非方砖！）
  const cabXZ = [[0.20, -0.27], [0.54, -0.25], [0.68, -0.16], [0.68, 0.16], [0.54, 0.25], [0.20, 0.27]];
  g.add(sculptPlan(cabXZ, 0.24, M.paint, { y: 0.26, topScaleX: 0.80, topScaleZ: 0.82, topShiftX: -0.05, bevel: 0.016 }));
  g.add(box(0.13, 0.095, 0.38, M.glass, 0.58, 0.40, 0, { rz: -0.50 }));
  g.add(cyl(0.012, 0.016, 0.24, M.steel, 0.34, 0.58, -0.16, { seg: 6 })); // 指挥桥通讯天线

  // 后部多层次折叠模块化建造厂总成（彻底打破单一方块！）：
  // - 两侧铰接式斜折建造厂展开翼甲 + 中央双联卧式高压圆柱液压罐 + 折叠黄色桁架吊臂 + 后置发电机散热舱
  g.add(sculptPlan(octPts(0.42, 0.24, 0.06), 0.18, M.deep, { x: -0.22, y: 0.26, topScale: 0.90, bevel: 0.012 }));
  for (const s of [-1, 1]) {
    // 两侧斜向收折的建造厂液压装甲翼门（带铜液压油管）
    g.add(box(0.70, 0.17, 0.055, M.paint, -0.22, 0.42, s * 0.26, { rx: s * -0.24 }));
    g.add(box(0.56, 0.04, 0.045, M.crane, -0.22, 0.34, s * 0.295));
    // 双联卧式圆柱压力储罐（醒目工业机械曲线！）
    g.add(cyl(0.088, 0.088, 0.56, M.steel, -0.24, 0.52, s * 0.12, { seg: 14, rz: Math.PI / 2 }));
    for (const bx of [-0.42, -0.24, -0.06]) {
      g.add(cyl(0.094, 0.094, 0.032, M.copper, bx, 0.52, s * 0.12, { seg: 12, rz: Math.PI / 2 }));
    }
    // 8 只巨型越野重胎
    for (const wx of [-0.48, -0.16, 0.16, 0.48]) g.add(cadWheel(0.135, 0.095, wx, s * 0.345, M.tread, M.steel, M.dark));
    g.add(box(0.03, 0.028, 0.06, M.amber, 0.66, 0.30, s * 0.16, { noShadow: true }));
  }
  // 顶部折叠开放式 A 字黄色工程吊臂桁架
  g.add(strut([-0.54, 0.58, -0.08], [0.16, 0.66, -0.04], 0.018, M.crane));
  g.add(strut([-0.54, 0.58, 0.08], [0.16, 0.66, 0.04], 0.018, M.crane));
  g.add(strut([-0.54, 0.58, -0.08], [-0.20, 0.62, 0.06], 0.012, M.steel));
  g.add(strut([-0.20, 0.62, 0.06], [0.16, 0.66, -0.04], 0.012, M.steel));
  g.add(box(0.18, 0.14, 0.38, M.vent, -0.58, 0.38, 0, { rawUv: true }));
  // 顶部能源核警示信标
  const beacon = sph(0.048, M.amber, -0.52, 0.66, 0, { seg: 10, noShadow: true });
  g.add(beacon);
  g.userData.bob = { obj: beacon, y: 0.66 };
  return g;
}

// =========================================================================
// 5. 幻影隐身坦克 (mirage — 菱形隐身棱体车体 + 多环折射热射炮 + 树形伪装)
//    & 极光悬浮坦克 (aurora — 尖首双体悬浮推进浮筒 + 双叉磁轨棱镜塔)
// =========================================================================
export function buildCadMirage(side, treeMaker) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const tank = new THREE.Group();

  // PL-01 隐身多面菱形削角车体（强收口 0.72 彻底消除垂直箱壁！）
  const hullXZ = [[-0.50, -0.18], [-0.14, -0.32], [0.32, -0.26], [0.56, -0.10], [0.56, 0.10], [0.32, 0.26], [-0.14, 0.32], [-0.50, 0.18]];
  tank.add(sculptPlan(hullXZ, 0.21, M.deep, { y: 0.10, topScaleX: 0.78, topScaleZ: 0.72, bevel: 0.014 }));
  for (const s of [-1, 1]) {
    const trkXY = [[-0.46, 0.03], [0.46, 0.03], [0.50, 0.14], [-0.50, 0.14]];
    tank.add(sculptSide(trkXY, 0.10, M.tread, { z: s * 0.25, bevel: 0.008 }));
    // 隐身雷达吸波折面侧甲板
    tank.add(box(0.74, 0.10, 0.035, M.paint, 0, 0.19, s * 0.295, { rx: s * 0.32 }));
  }
  tank.add(box(0.18, 0.022, 0.24, M.vent, -0.30, 0.312, 0, { rawUv: true }));

  // 隐身削角棱体炮塔 + 多环光学聚焦透镜炮管
  const tur = new THREE.Group();
  tur.position.set(0.02, 0.30, 0);
  const turXZ = [[-0.30, -0.14], [0.06, -0.20], [0.30, -0.09], [0.30, 0.09], [0.06, 0.20], [-0.30, 0.14]];
  tur.add(sculptPlan(turXZ, 0.15, M.trim, { topScale: 0.70, bevel: 0.012 }));
  tur.add(cyl(0.044, 0.060, 0.46, M.paint, 0.28, 0.065, 0, { seg: 6, rz: -Math.PI / 2 }));
  for (const rx of [0.22, 0.34, 0.44]) {
    tur.add(cyl(0.062, 0.062, 0.028, M.steel, rx, 0.065, 0, { seg: 8, rz: -Math.PI / 2 }));
  }
  tur.add(sph(0.056, M.energy, 0.52, 0.065, 0, { seg: 12, noShadow: true }));
  tank.add(tur);
  tank.userData.turret = tur;
  g.add(tank);

  const tree = treeMaker();
  tree.scale.setScalar(1.25);
  tree.position.y = 0.05;
  g.add(tree);
  g.userData.tankGroup = tank;
  g.userData.treeGroup = tree;
  return g;
}

export function buildCadAurora(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 流线尖首双体悬浮推进浮筒（Catamaran Hover-Nacelles）+ 底部环形反重力涡轮喷口
  const hullXZ = [[-0.48, -0.18], [0.24, -0.22], [0.54, -0.08], [0.54, 0.08], [0.24, 0.22], [-0.48, 0.18]];
  g.add(sculptPlan(hullXZ, 0.14, M.paint, { y: 0.18, topScaleX: 0.84, topScaleZ: 0.78, bevel: 0.014 }));
  for (const s of [-1, 1]) {
    const podXZ = [[-0.54, -0.08], [0.30, -0.10], [0.62, -0.02], [0.62, 0.02], [0.30, 0.10], [-0.54, 0.08]];
    g.add(sculptPlan(podXZ, 0.14, M.deep, { y: 0.10, z: s * 0.28, topScaleX: 0.88, topScaleZ: 0.76, bevel: 0.012 }));
    // 浮筒顶部镀铬导流鳍 + 底部双环形反重力发光喷口
    g.add(box(0.58, 0.032, 0.032, M.trim, -0.02, 0.255, s * 0.29));
    for (const tx of [-0.28, 0.24]) {
      g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.018, 6, 14), M.glow), tx, 0.095, s * 0.28, { rx: Math.PI / 2, noShadow: true }));
    }
    g.add(pipeTube([[-0.42, 0.22, s * 0.18], [-0.14, 0.26, s * 0.26], [0.20, 0.22, s * 0.24]], 0.018, M.copper));
  }
  // 雕刻八角棱镜炮塔 + 双弯曲磁轨聚焦臂托举悬浮八面体晶核
  const tur = new THREE.Group();
  tur.position.set(-0.02, 0.31, 0);
  tur.add(sculptPlan(octPts(0.22, 0.19, 0.07), 0.11, M.steel, { topScale: 0.76, bevel: 0.012 }));
  for (const s of [-1, 1]) {
    tur.add(pipeTube([[-0.12, 0.09, s * 0.14], [0.06, 0.22, s * 0.15], [0.46, 0.10, s * 0.05]], 0.020, M.trim));
  }
  tur.add(cyl(0.018, 0.026, 0.50, M.gun, 0.28, 0.09, 0, { seg: 8, rz: -Math.PI / 2 }));
  tur.add(cyl(0.010, 0.012, 0.48, M.glow, 0.30, 0.105, 0, { seg: 8, rz: -Math.PI / 2, noShadow: true }));
  const prism = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.125, 0), M.energy), 0, 0.22, 0, { noShadow: true });
  tur.add(prism);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = prism;
  return g;
}

// =========================================================================
// 6. 幽灵四涵道无人机 (ghost) & 死神隐身察打无人机 (reaper)
// =========================================================================
export function buildCadGhost(side) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const bodyXZ = [[-0.20, -0.10], [0.08, -0.14], [0.24, -0.06], [0.24, 0.06], [0.08, 0.14], [-0.20, 0.10]];
  g.add(sculptPlan(bodyXZ, 0.09, M.steelDark, { y: -0.02, topScale: 0.78, bevel: 0.01 }));
  g.add(sculptPlan(octPts(0.12, 0.08, 0.03), 0.045, M.paint, { y: 0.065, x: 0.02, topScale: 0.74, bevel: 0.008 }));
  g.add(box(0.04, 0.028, 0.07, M.glow, 0.23, 0.025, 0, { noShadow: true }));
  g.add(sph(0.055, M.dark, 0.10, -0.065, 0, { seg: 10 }));
  const mBlade = M.plain(0x141a22, { alpha: 0.55, rough: 0.3, metal: 0.5, noWear: true });
  const rotors = [];
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    g.add(strut([dx * 0.08, 0.03, dz * 0.08], [dx * 0.24, 0.055, dz * 0.23], 0.018, M.steel));
    const duct = place(new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.020, 8, 18), M.paint), dx * 0.28, 0.058, dz * 0.27, { rx: Math.PI / 2 });
    const rg = new THREE.Group();
    rg.position.set(dx * 0.28, 0.065, dz * 0.27);
    rg.add(cyl(0.115, 0.115, 0.006, mBlade, 0, 0, 0, { seg: 12, noShadow: true }));
    rg.add(box(0.21, 0.010, 0.024, M.steelDark, 0, 0.006, 0, { noShadow: true }));
    rg.add(box(0.024, 0.010, 0.21, M.steelDark, 0, 0.006, 0, { noShadow: true }));
    rg.add(cyl(0.022, 0.026, 0.022, M.glow, 0, 0.010, 0, { seg: 8, noShadow: true }));
    rotors.push(rg);
    g.add(duct, rg);
  }
  g.userData.rotors = rotors;
  return g;
}

export function buildCadReaper(side) {
  const M = makeMats(side);
  const mBody = M.textured(0x748394, M.hullTex, { rough: 0.56, metal: 0.46 });
  const g = new THREE.Group();
  const fuse = [[0.005, -0.36], [0.054, -0.22], [0.072, 0.0], [0.066, 0.22], [0.044, 0.34], [0.005, 0.40]];
  g.add(lathePart(fuse, mBody, { seg: 16, rz: -Math.PI / 2 }));
  g.add(sculptPlan(octPts(0.13, 0.05, 0.025), 0.052, M.paint, { x: 0.10, y: 0.04, topScale: 0.70, bevel: 0.008 }));
  const wingPts = [[0.10, 0], [-0.01, 0.55], [-0.11, 0.55], [-0.08, 0], [-0.11, -0.55], [-0.01, -0.55]];
  g.add(sculptSide(wingPts, 0.022, mBody, { rx: Math.PI / 2, y: 0.015, bevel: 0.005 }));
  for (const s of [-1, 1]) {
    g.add(box(0.095, 0.028, 0.14, M.paint, -0.05, 0.020, s * 0.43));
    g.add(box(0.14, 0.018, 0.17, M.paint, -0.27, 0.075, s * 0.085, { rx: s * 0.65, rz: 0.25 }));
    g.add(cyl(0.017, 0.017, 0.17, M.dark, 0.02, -0.056, s * 0.23, { seg: 8, rz: -Math.PI / 2 }));
    g.add(cyl(0.004, 0.017, 0.045, M.red, 0.125, -0.056, s * 0.23, { seg: 8, rz: -Math.PI / 2 }));
  }
  g.add(cyl(0.034, 0.044, 0.06, M.glow, -0.35, 0, 0, { seg: 10, rz: -Math.PI / 2, noShadow: true }));
  const prop = new THREE.Group();
  prop.position.set(-0.38, 0, 0);
  prop.userData.spinAxis = 'x';
  for (let i = 0; i < 3; i++) {
    prop.add(box(0.010, 0.19, 0.022, M.dark, 0, 0, 0, { rx: (i / 3) * Math.PI, noShadow: true }));
  }
  g.add(prop);
  g.userData.rotors = [prop];
  const turret = new THREE.Group();
  turret.position.set(0.22, -0.07, 0);
  turret.add(sph(0.048, M.dark, 0, 0, 0, { seg: 10 }));
  turret.add(box(0.028, 0.022, 0.032, M.glow, 0.036, 0, 0, { noShadow: true }));
  g.add(turret);
  g.userData.turret = turret;
  return g;
}

// =========================================================================
// 7. 基地核心建筑与防御炮塔（全套 13 栋：八角斜甲地基 + 弧形拱顶机库 + 镂空钢桁架吊臂）
// =========================================================================

// 工业八角切角钢筋混凝土地基（取代呆板方框霓虹底座，扎实嵌入式军工基座）
export function buildCadSlab(w, h, side) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const hx = w * 0.485, hz = h * 0.485;
  const ch = Math.min(w, h) * 0.14;
  // 贴地深色 AO 阴影缘（消除浮空感）
  const aoShape = new THREE.Shape();
  octPts(hx * 1.05, hz * 1.05, ch * 1.1).forEach(([px, pz], i) => (i ? aoShape.lineTo(px, -pz) : aoShape.moveTo(px, -pz)));
  aoShape.closePath();
  const aoGeo = new THREE.ShapeGeometry(aoShape);
  aoGeo.rotateX(-Math.PI / 2);
  const ao = new THREE.Mesh(aoGeo, new THREE.MeshBasicMaterial({ color: 0x060b10, transparent: true, opacity: 0.56, depthWrite: false }));
  ao.position.y = 0.012;
  g.add(ao);
  // 重型斜边铸钢外框地基 + 浇筑军工混凝土台面（带法线与雨水污渍质感）
  g.add(sculptPlan(octPts(hx, hz, ch), 0.088, M.steelDark, { y: 0.004, topScale: 0.96, bevel: 0.016, uvScale: 0.7 }));
  g.add(sculptPlan(octPts(hx * 0.93, hz * 0.93, ch * 0.92), 0.042, M.conc, { y: 0.056, topScale: 0.99, bevel: 0.008, uvScale: 0.75 }));
  // 前沿克制式工业黄色防撞坡道 + 细窄阵营涂装识别线（绝非刺眼霓虹大灯条）
  g.add(box(w * 0.56, 0.036, 0.11, M.crane, 0, 0.082, hz * 0.88));
  g.add(box(w * 0.62, 0.024, 0.036, M.paint, 0, 0.094, hz * 0.74));
  // 四角八角铸钢固定锚桩 + 微型战术位置灯点
  const bx = hx - ch * 0.52, bz = hz - ch * 0.52;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(cyl(0.068, 0.092, 0.13, M.steel, sx * bx, 0.072, sz * bz, { seg: 8 }));
    g.add(cyl(0.026, 0.026, 0.024, M.glow, sx * bx, 0.145, sz * bz, { seg: 6, noShadow: true }));
  }
  return g;
}

// 1) 建造厂 (yard — 非对称多层斜甲指挥堡垒 + 开放钢桁架旋转塔吊 + 双立式副储罐 + 弯管)
export function buildCadYard(side, slab) {
  const M = makeMats(side);
  const g = slab(3, 3, side);

  // 八角斜切混凝土/重钢主堡垒底座（斜向收口 0.88，拒绝直上直下！）
  g.add(sculptPlan(octPts(1.24, 1.08, 0.30), 0.56, M.deep, { y: 0.08, z: -0.10, topScale: 0.90, bevel: 0.032 }));
  // 东西两侧斜坡式重装护翼 + 顶部散热百叶 + 弯曲钢制冷却管线
  for (const s of [-1, 1]) {
    g.add(sculptPlan(octPts(0.36, 0.90, 0.12), 0.72, M.paint, { x: s * 0.88, y: 0.08, z: -0.14, topScaleX: 0.84, topScaleZ: 0.90, bevel: 0.026 }));
    g.add(box(0.34, 0.032, 0.88, M.vent, s * 0.88, 0.81, -0.22, { rawUv: true }));
    g.add(pipeTube([[s * 1.16, 0.24, -0.82], [s * 1.24, 0.56, -0.30], [s * 1.14, 0.78, 0.30]], 0.044, M.copper));
  }
  // 中央八角斜倾指挥桥楼 + 嵌入式装甲观景窗 + 双圆柱通风塔
  g.add(sculptPlan(octPts(0.64, 0.50, 0.16), 0.56, M.steel, { y: 0.62, z: -0.40, topScale: 0.84, bevel: 0.024 }));
  g.add(sculptPlan(octPts(0.52, 0.40, 0.12), 0.14, M.trim, { y: 1.16, z: -0.40, topScale: 0.86, bevel: 0.016 }));
  g.add(box(0.76, 0.15, 0.08, M.glass, 0, 0.98, 0.02));
  g.add(box(0.84, 0.04, 0.05, M.glow, 0, 0.84, 0.04, { noShadow: true }));
  for (const x of [-0.26, 0.26]) {
    g.add(cyl(0.14, 0.17, 0.12, M.steelDark, x, 1.32, -0.40, { seg: 12 }));
    g.add(cyl(0.09, 0.09, 0.14, M.vent, x, 1.33, -0.40, { seg: 10 }));
  }
  // 左后双立式能源压力罐 + 斜拉通讯格栅塔
  for (const z of [-0.88, -0.50]) {
    g.add(cyl(0.18, 0.20, 0.74, M.steel, -1.04, 0.46, z, { seg: 12 }));
    g.add(sph(0.18, M.trim, -1.04, 0.83, z, { seg: 10 }));
  }
  // 正面斜切防爆闸门拱框 + 黄色工业警示门楣
  g.add(sculptPlan(octPts(0.62, 0.22, 0.08), 0.54, M.steelDark, { y: 0.08, z: 0.88, topScale: 0.88, bevel: 0.02 }));
  g.add(box(0.88, 0.42, 0.08, M.vent, 0, 0.30, 1.02, { rawUv: true }));
  g.add(box(0.96, 0.065, 0.09, M.crane, 0, 0.55, 1.01));

  // 开放式钢桁架旋转重型建造塔吊（4 根斜拉塔柱 + 立体三角桁架臂 + 驾驶室 + 滑轮吊钩！）
  const crane = new THREE.Group();
  crane.position.set(0.96, 0.12, 0.96);
  crane.add(cyl(0.14, 0.18, 0.20, M.steelDark, 0, 0.10, 0, { seg: 8 }));
  for (const [sx, sz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) {
    crane.add(strut([sx, 0.18, sz], [sx * 0.72, 1.32, sz * 0.72], 0.018, M.crane));
  }
  crane.add(strut([-0.08, 0.25, -0.08], [0.07, 0.75, 0.07], 0.012, M.steel));
  crane.add(strut([0.08, 0.75, -0.08], [-0.06, 1.25, 0.06], 0.012, M.steel));
  // 立体三角桁架吊臂
  crane.add(strut([-0.34, 1.24, -0.07], [1.22, 1.24, 0], 0.020, M.crane));
  crane.add(strut([-0.34, 1.24, 0.07], [1.22, 1.24, 0], 0.020, M.crane));
  crane.add(strut([-0.10, 1.44, 0], [1.22, 1.24, 0], 0.018, M.crane));
  crane.add(strut([0, 1.48, 0], [-0.34, 1.24, 0], 0.014, M.dark));
  crane.add(sculptPlan(octPts(0.14, 0.11, 0.03), 0.18, M.steelDark, { x: -0.32, y: 1.15, bevel: 0.01 })); // 配重块
  crane.add(cyl(0.014, 0.014, 0.34, M.dark, 1.06, 1.04, 0, { seg: 6 }));
  crane.add(sculptPlan(octPts(0.08, 0.07, 0.02), 0.10, M.crane, { x: 1.06, y: 0.80, bevel: 0.008 }));
  g.add(crane);

  g.add(cyl(0.016, 0.026, 0.64, M.steel, -0.96, 1.22, -0.90, { seg: 6 }));
  g.add(sph(0.048, M.amber, -0.96, 1.56, -0.90, { seg: 8, noShadow: true }));
  g.userData.spin = { obj: crane, speed: 0.18 };
  return g;
}

// 2) 燃气电厂 (power — 双联大型铜线圈燃气涡轮机 + 弯曲排气管 + 锥形双烟囱 + 涡轮风罩)
export function buildCadPower(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  g.add(sculptPlan(octPts(0.84, 0.72, 0.18), 0.30, M.conc, { y: 0.08, z: 0.08, topScale: 0.92, bevel: 0.022 }));
  // 双联大直径车削燃气涡轮发电机 + 铜感线圈 + 弯曲蒸汽排气管直连双烟囱！
  for (const z of [-0.12, 0.38]) {
    g.add(cyl(0.21, 0.23, 0.86, M.steel, -0.26, 0.50, z, { seg: 16, rz: Math.PI / 2 }));
    for (const x of [-0.48, -0.26, -0.04]) {
      g.add(cyl(0.238, 0.238, 0.058, M.copper, x, 0.50, z, { seg: 16, rz: Math.PI / 2 }));
    }
    g.add(box(0.54, 0.032, 0.045, M.glow, -0.26, 0.72, z, { noShadow: true }));
    g.add(pipeTube([[-0.38, 0.54, z], [-0.44, 0.74, z - 0.20], [-0.38, 0.56, -0.52]], 0.042, M.steelDark));
  }
  // 右侧斜切配电控制房 + 圆形涡轮换气罩
  g.add(sculptPlan(octPts(0.32, 0.54, 0.10), 0.50, M.paint, { x: 0.46, y: 0.18, z: 0.12, topScale: 0.86, bevel: 0.02 }));
  // 双锥形工业烟囱 + 顶部冷却扩散圈
  for (const x of [-0.38, 0.38]) {
    const stackPts = [[0.18, 0], [0.15, 0.50], [0.13, 0.82], [0.16, 0.92], [0.12, 0.92]];
    g.add(lathePart(stackPts, M.steel, { seg: 14, x, y: 0.14, z: -0.54 }));
    g.add(cyl(0.165, 0.175, 0.055, M.copper, x, 0.72, -0.54, { seg: 14 }));
  }
  const vent = new THREE.Group();
  vent.position.set(0.46, 0.71, 0.30);
  vent.add(cyl(0.18, 0.20, 0.09, M.steelDark, 0, 0, 0, { seg: 12 }));
  for (let i = 0; i < 4; i++) {
    vent.add(box(0.28, 0.018, 0.055, M.trim, 0, 0.052, 0, { ry: (i / 4) * Math.PI }));
  }
  g.add(vent);
  g.userData.spin = { obj: vent, speed: 2.8 };
  g.userData.smokeStacks = [{ x: -0.38, y: 1.08, z: -0.54 }, { x: 0.38, y: 1.08, z: -0.54 }];
  return g;
}

// 3) 核电站 (npower — 浇筑混凝土双曲冷却塔 + 环周斜撑 + 法兰铜冷管 + 磁约束聚变球核)
export function buildCadNPower(side, slab) {
  const M = makeMats(side);
  const g = slab(3, 3, side);
  const mCore = M.plain(0x52ffd0, { em: 0x3ef5be, emi: 1.85, noWear: true });

  g.add(sculptPlan(octPts(1.22, 0.96, 0.28), 0.38, M.deep, { y: 0.08, z: 0.24, topScale: 0.92, bevel: 0.028 }));
  g.add(sculptPlan(octPts(0.60, 0.62, 0.16), 0.44, M.paint, { x: 0.56, y: 0.36, z: 0.44, topScale: 0.86, bevel: 0.024 }));
  g.add(box(0.44, 0.032, 0.58, M.vent, -0.56, 0.48, 0.68, { rawUv: true }));

  // 28 段浇筑混凝土真·双曲面冷却塔 + 6 根底部斜向混凝土加强扶壁柱
  const towerPts = [
    [0.74, 0.0], [0.65, 0.24], [0.54, 0.54], [0.46, 0.82],
    [0.44, 1.04], [0.47, 1.24], [0.52, 1.38], [0.46, 1.38],
  ];
  g.add(lathePart(towerPts, M.conc, { seg: 28, x: -0.58, y: 0.08, z: -0.52 }));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.add(strut(
      [-0.58 + Math.cos(a) * 0.78, 0.10, -0.52 + Math.sin(a) * 0.78],
      [-0.58 + Math.cos(a) * 0.58, 0.52, -0.52 + Math.sin(a) * 0.58],
      0.036, M.steelDark,
    ));
  }
  g.add(cyl(0.56, 0.60, 0.075, M.crane, -0.58, 0.50, -0.52, { seg: 24 }));
  g.add(cyl(0.41, 0.41, 0.06, mCore, -0.58, 1.34, -0.52, { seg: 18, noShadow: true }));

  // 双弯曲主冷却管道 + 铜法兰接头
  g.add(pipeTube([[0.18, 0.72, 0.22], [-0.08, 0.98, -0.10], [-0.42, 0.78, -0.34]], 0.072, M.copper));
  g.add(pipeTube([[0.12, 0.54, 0.44], [-0.18, 0.70, 0.14], [-0.48, 0.58, -0.22]], 0.058, M.steel));

  // 右侧聚变约束笼（4 根斜弧支架 + 聚变核心 + 双反向旋转能环）
  g.add(cyl(0.48, 0.54, 0.18, M.steelDark, 0.56, 0.82, 0.46, { seg: 18 }));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    g.add(pipeTube([
      [0.56 + Math.cos(a) * 0.46, 0.84, 0.46 + Math.sin(a) * 0.46],
      [0.56 + Math.cos(a) * 0.48, 1.12, 0.46 + Math.sin(a) * 0.48],
      [0.56 + Math.cos(a) * 0.22, 1.32, 0.46 + Math.sin(a) * 0.22],
    ], 0.024, M.steel));
  }
  const coreGlow = sph(0.27, mCore, 0.56, 1.04, 0.46, { seg: 16, noShadow: true });
  const ring1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.032, 8, 24), new THREE.MeshBasicMaterial({ color: 0x52ffd0 })), 0.56, 1.04, 0.46, { rx: Math.PI / 2, noShadow: true });
  const ring2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.022, 8, 22), new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.85 })), 0.56, 1.04, 0.46, { noShadow: true });
  g.add(coreGlow, ring1, ring2);
  g.userData.spinRings = [ring1, ring2];
  g.userData.smokeStacks = [{ x: -0.58, y: 1.46, z: -0.52 }];
  return g;
}

// 4) 矿石精炼厂 (refinery — 三穹顶储矿罐 + 输矿传送栈桥 + 门架式碎矿漏斗 + 熔炼炉)
export function buildCadRefinery(side, slab) {
  const M = makeMats(side);
  const g = slab(3, 2, side);

  g.add(sculptPlan(octPts(1.26, 0.64, 0.18), 0.28, M.deep, { y: 0.08, z: 0.24, topScale: 0.92, bevel: 0.024 }));
  g.add(sculptPlan(octPts(0.56, 0.46, 0.14), 0.46, M.paint, { x: 0.64, y: 0.22, z: 0.26, topScale: 0.86, bevel: 0.022 }));
  g.add(box(0.54, 0.032, 0.36, M.vent, 0.64, 0.69, 0.26, { rawUv: true }));

  const siloPts = [[0.26, 0], [0.27, 0.62], [0.22, 0.78], [0.10, 0.86], [0.005, 0.88]];
  for (const x of [-0.84, 0, 0.84]) {
    g.add(lathePart(siloPts, M.steel, { seg: 18, x, y: 0.08, z: -0.46 }));
    g.add(cyl(0.282, 0.282, 0.055, M.crane, x, 0.62, -0.46, { seg: 18 }));
  }
  g.add(pipeTube([[-0.84, 0.84, -0.46], [0, 0.90, -0.46], [0.84, 0.84, -0.46]], 0.048, M.copper));
  // 斜向全封闭输矿传送廊桥（从破碎漏斗直通中央储矿罐）
  g.add(strut([-0.62, 0.44, 0.32], [0.0, 0.76, -0.44], 0.085, M.steelDark));
  g.add(pipeTube([[-0.62, 0.62, 0.28], [-0.36, 0.78, -0.10], [0, 0.80, -0.44]], 0.048, M.copper));

  // 八角碎矿大漏斗 + 龙门钢架 + 熔炼炉橙光散热窗
  g.add(cyl(0.46, 0.22, 0.50, M.copper, -0.62, 0.56, 0.32, { seg: 8 }));
  g.add(cyl(0.38, 0.38, 0.04, M.dark, -0.62, 0.80, 0.32, { seg: 8 }));
  g.add(pipeTube([[-1.04, 0.34, 0.32], [-0.94, 0.90, 0.32], [-0.30, 0.90, 0.32], [-0.20, 0.34, 0.32]], 0.032, M.steel));
  g.add(box(0.56, 0.09, 0.08, M.amber, -0.62, 0.24, 0.78, { noShadow: true }));
  g.add(box(1.10, 0.08, 0.14, M.crane, -0.62, 0.14, 0.82));
  const beacon = sph(0.052, M.red, 0, 1.04, -0.46, { seg: 8, noShadow: true });
  g.add(beacon);
  g.userData.bob = { obj: beacon, y: 1.04 };
  return g;
}

// 5) 装甲兵营 (barracks — 斜面八角装甲地堡 + 防爆门楼 + 屋顶通讯碟与涡轮风机 + 旗杆)
export function buildCadBarracks(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  // 八角强斜面装甲堡垒（topScale = 0.74 展现硬核战地掩体斜面！）
  g.add(sculptPlan(octPts(0.84, 0.74, 0.24), 0.56, M.conc, { y: 0.08, z: -0.06, topScale: 0.76, bevel: 0.026 }));
  // 三道弧形/梯形外包钢甲加强拱肋
  const ribXY = [[-0.82, 0.08], [0.82, 0.08], [0.70, 0.48], [0.48, 0.68], [-0.48, 0.68], [-0.70, 0.48]];
  for (const z of [-0.46, -0.06, 0.34]) {
    g.add(sculptSide(ribXY, 0.12, M.paint, { z, bevel: 0.015 }));
  }
  // 屋顶观测掩体 + 双圆形装甲换气扇 + 迷你战术雷达天线
  g.add(sculptPlan(octPts(0.46, 0.40, 0.12), 0.14, M.steel, { y: 0.64, z: -0.06, topScale: 0.84, bevel: 0.014 }));
  for (const x of [-0.22, 0.22]) {
    g.add(cyl(0.11, 0.13, 0.08, M.steelDark, x, 0.80, -0.06, { seg: 10 }));
    g.add(cyl(0.075, 0.075, 0.09, M.vent, x, 0.81, -0.06, { seg: 8 }));
  }
  // 前置斜切防爆闸门掩体 + 嵌入式观测射孔
  g.add(sculptPlan(octPts(0.44, 0.22, 0.08), 0.46, M.steelDark, { y: 0.08, z: 0.60, topScale: 0.86, bevel: 0.018 }));
  g.add(box(0.44, 0.34, 0.08, M.dark, 0, 0.25, 0.76));
  g.add(box(0.56, 0.036, 0.05, M.glow, 0, 0.50, 0.76, { noShadow: true }));
  // 军旗杆 + 微微斜扬旗帜
  g.add(cyl(0.022, 0.030, 0.94, M.steel, 0.64, 0.55, 0.56, { seg: 8 }));
  g.add(box(0.32, 0.17, 0.022, M.paint, 0.80, 0.88, 0.56, { ry: 0.18 }));
  return g;
}

// 6) 战车工厂 (factory — 真·圆弧穹顶钢拱机库 + 悬挑出车雨棚 + 弯管双烟囱 + 全息坦克投影台)
export function buildCadFactory(side, slab) {
  const M = makeMats(side);
  const g = slab(3, 3, side);

  // 真·圆弧形钢拱大型重工机库（彻底告别矩形砖块屋顶！）
  const vaultShape = new THREE.Shape();
  vaultShape.moveTo(-1.24, 0.08);
  vaultShape.lineTo(1.24, 0.08);
  vaultShape.lineTo(1.20, 0.46);
  vaultShape.absarc(0, 0.26, 1.22, 0.16, Math.PI - 0.16, false);
  vaultShape.lineTo(-1.24, 0.08);
  const vaultGeo = new THREE.ExtrudeGeometry(vaultShape, {
    depth: 1.84, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2, curveSegments: 16,
  });
  vaultGeo.translate(0, 0, -1.04);
  applyBoxUVs(vaultGeo, 0.75);
  g.add(place(new THREE.Mesh(vaultGeo, M.deep), 0, 0, 0));

  // 4 道突出于弧形屋面的重型彩绘钢拱加强肋！
  const ribShape = new THREE.Shape();
  ribShape.moveTo(-1.28, 0.08);
  ribShape.lineTo(1.28, 0.08);
  ribShape.lineTo(1.24, 0.48);
  ribShape.absarc(0, 0.28, 1.26, 0.16, Math.PI - 0.16, false);
  ribShape.lineTo(-1.28, 0.08);
  const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
    depth: 0.13, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.014, bevelSegments: 2, curveSegments: 16,
  });
  ribGeo.translate(0, 0, -0.065);
  applyBoxUVs(ribGeo, 0.85);
  for (const rz of [-0.90, -0.36, 0.18, 0.72]) {
    g.add(place(new THREE.Mesh(ribGeo, rz === -0.36 || rz === 0.18 ? M.paint : M.steel), 0, 0, rz));
  }

  // 两侧弯曲工业供油管 + 外置液压储罐 + 锥形双排烟囱
  for (const s of [-1, 1]) {
    g.add(cyl(0.14, 0.14, 0.86, M.copper, s * 1.24, 0.26, 0.16, { seg: 12, rx: Math.PI / 2 }));
    g.add(pipeTube([[s * 1.22, 0.34, 0.42], [s * 1.28, 0.68, -0.08], [s * 1.04, 0.96, -0.72]], 0.048, M.steel));
    g.add(cyl(0.105, 0.145, 0.72, M.steelDark, s * 0.98, 0.94, -0.84, { seg: 12 }));
    g.add(cyl(0.14, 0.14, 0.06, M.copper, s * 0.98, 1.24, -0.84, { seg: 12 }));
  }

  // 正面悬挑斜角出车门廊 + 深凹黑暗车库内腔 + 警示门梁
  g.add(sculptPlan(octPts(1.06, 0.24, 0.10), 0.18, M.trim, { y: 0.62, z: 0.92, topScale: 0.90, bevel: 0.018 }));
  g.add(box(1.16, 0.50, 0.12, M.dark, 0, 0.32, 0.94));
  g.add(box(1.22, 0.065, 0.08, M.crane, 0, 0.58, 0.99));
  g.add(box(1.48, 0.036, 0.05, M.glow, 0, 0.72, 1.12, { noShadow: true }));

  // 穹顶高位圆形全息平台 + 旋转线框坦克投影
  g.add(cyl(0.52, 0.58, 0.10, M.steelDark, 0, 1.54, -0.08, { seg: 16 }));
  const padRing = place(new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.028, 8, 24), new THREE.MeshBasicMaterial({ color: M.p.accentHex })), 0, 1.60, -0.08, { rx: Math.PI / 2, noShadow: true });
  g.add(padRing);
  const holo = new THREE.Group();
  holo.position.set(0, 1.88, -0.08);
  const hMat = new THREE.MeshBasicMaterial({ color: M.p.accentHex, wireframe: true, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
  holo.add(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.46), hMat));
  const hTur = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.15, 0.30), hMat);
  hTur.position.set(-0.04, 0.15, 0);
  const hGun = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.58, 6), hMat);
  hGun.rotation.z = -Math.PI / 2; hGun.position.set(0.36, 0.16, 0);
  holo.add(hTur, hGun);
  g.add(holo);
  g.userData.spin = { obj: holo, speed: 0.95 };
  g.userData.smokeStacks = [{ x: -0.98, y: 1.32, z: -0.84 }, { x: 0.98, y: 1.32, z: -0.84 }];
  return g;
}

// 7) 雷达站 (radar — 斜坡八角电子掩体 + 侧置空调冷却组 + 水平转台 + 21° 车削抛物面凹面雷达锅)
export function buildCadRadar(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  g.add(sculptPlan(octPts(0.82, 0.82, 0.28), 0.42, M.deep, { y: 0.08, topScale: 0.84, bevel: 0.024 }));
  g.add(sculptPlan(octPts(0.56, 0.56, 0.18), 0.24, M.paint, { y: 0.48, topScale: 0.82, bevel: 0.018 }));
  // 外置散热主机箱与弯曲铜信号电缆
  g.add(box(0.30, 0.24, 0.38, M.vent, -0.64, 0.24, 0.26, { rawUv: true }));
  g.add(pipeTube([[-0.56, 0.36, 0.26], [-0.46, 0.60, 0.14], [-0.14, 0.72, 0.04]], 0.026, M.copper));
  g.add(cyl(0.62, 0.64, 0.036, M.glow, 0, 0.49, 0, { seg: 8, noShadow: true }));
  g.add(cyl(0.11, 0.18, 0.38, M.steel, 0, 0.86, 0, { seg: 12 }));

  const spinHead = new THREE.Group();
  spinHead.position.set(0, 1.06, 0);
  const dish = new THREE.Group();
  const bowlPts = [[0.01, 0], [0.16, 0.03], [0.32, 0.11], [0.46, 0.24], [0.51, 0.27], [0.46, 0.19], [0.16, -0.02], [0.01, -0.04]];
  dish.add(lathePart(bowlPts, M.trim, { seg: 22, rz: -Math.PI / 2 }));
  dish.add(cyl(0.12, 0.16, 0.16, M.steelDark, -0.08, 0, 0, { seg: 10, rz: -Math.PI / 2 })); // 背面伺服马达鼓包
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    dish.add(pipeTube([[0.18, Math.cos(a) * 0.38, Math.sin(a) * 0.38], [0.45, 0, 0]], 0.014, M.steel));
  }
  dish.add(sph(0.068, M.energy, 0.46, 0, 0, { seg: 10, noShadow: true }));
  dish.rotation.z = 0.36;
  spinHead.add(dish);
  g.add(spinHead);
  g.userData.spin = { obj: spinHead, speed: 1.35 };
  return g;
}

// 8) 磁暴线圈 (tesla — 八角防爆基座 + 阶梯陶瓷绝缘柱 + 3 级粗铜线圈 + 弧形导流柱 + 等离子电弧球)
export function buildCadTesla(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);
  const mInsul = M.textured(0x7c4134, M.steelTex, { rough: 0.46, metal: 0.34 });
  const mOrb = M.plain(0x88e8ff, { em: 0x58d2ff, emi: 2.3, noWear: true });

  g.add(sculptPlan(octPts(0.46, 0.46, 0.16), 0.24, M.deep, { y: 0.08, topScale: 0.80, bevel: 0.018 }));
  const mastPts = [[0.19, 0], [0.16, 0.18], [0.13, 0.22], [0.145, 0.42], [0.11, 0.46], [0.10, 0.68], [0.08, 0.74]];
  g.add(lathePart(mastPts, mInsul, { seg: 18, y: 0.26 }));
  for (let i = 0; i < 3; i++) {
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.245 - i * 0.045, 0.036, 10, 24), M.copper), 0, 0.42 + i * 0.18, 0, { rx: Math.PI / 2 }));
    const a = (i / 3) * Math.PI * 2 + 0.4;
    g.add(pipeTube([[Math.cos(a) * 0.36, 0.22, Math.sin(a) * 0.36], [Math.cos(a) * 0.27, 0.60, Math.sin(a) * 0.27], [Math.cos(a) * 0.14, 0.84, Math.sin(a) * 0.14]], 0.024, M.steel));
  }
  const orb = sph(0.185, mOrb, 0, 1.10, 0, { seg: 16, noShadow: true });
  const arcRing1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.018, 6, 20), new THREE.MeshBasicMaterial({ color: 0x7ef7ff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.10, 0, { noShadow: true });
  const arcRing2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.015, 6, 18), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.10, 0, { rx: Math.PI / 2, noShadow: true });
  g.add(orb, arcRing1, arcRing2);
  g.userData.bob = { obj: orb, y: 1.10 };
  g.userData.orb = orb;
  g.userData.spinRings = [arcRing1, arcRing2];
  return g;
}

// 9) 激光防御塔 (laser — 斜面八角聚能塔座 + 三爪弧形铜散热聚焦托架 + 悬浮棱镜)
export function buildCadLaser(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);
  const mCrystal = M.plain(0x7df9ff, { em: 0x52e4ff, emi: 2.2, noWear: true });

  g.add(sculptPlan(octPts(0.46, 0.46, 0.16), 0.24, M.deep, { y: 0.08, topScale: 0.82, bevel: 0.018 }));
  g.add(sculptPlan(octPts(0.34, 0.34, 0.12), 0.18, M.paint, { y: 0.30, topScale: 0.78, bevel: 0.014 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    g.add(pipeTube([
      [Math.cos(a) * 0.35, 0.24, Math.sin(a) * 0.35],
      [Math.cos(a) * 0.29, 0.56, Math.sin(a) * 0.29],
      [Math.cos(a) * 0.18, 0.78, Math.sin(a) * 0.18],
    ], 0.032, M.steel));
    g.add(box(0.055, 0.18, 0.085, M.copper, Math.cos(a) * 0.31, 0.42, Math.sin(a) * 0.31, { ry: -a }));
  }
  const crystal = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), mCrystal), 0, 0.68, 0, { noShadow: true });
  g.add(crystal);
  g.userData.bob = { obj: crystal, y: 0.68 };
  return g;
}

// 9.5) 蓝军专属光棱防御塔 (prism_tower — 八角阶梯聚光基座 + 镀铬棱镜塔柱 + 三臂反射镜架 + 悬空双环主棱晶)
export function buildCadPrismTower(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);
  const mPrism = M.plain(0xb8fbff, { em: 0x52ecff, emi: 2.6, noWear: true });
  const mMirror = M.plain(0xdaf4ff, { rough: 0.14, metal: 0.92, noWear: true });

  g.add(sculptPlan(octPts(0.47, 0.47, 0.16), 0.24, M.deep, { y: 0.08, topScale: 0.80, bevel: 0.018 }));
  g.add(sculptPlan(octPts(0.32, 0.32, 0.10), 0.24, M.paint, { y: 0.30, topScale: 0.72, bevel: 0.014 }));
  g.add(cyl(0.11, 0.16, 0.56, M.steel, 0, 0.66, 0, { seg: 10 }));
  g.add(cyl(0.19, 0.13, 0.10, M.trim, 0, 0.92, 0, { seg: 8 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    g.add(pipeTube([
      [Math.cos(a) * 0.34, 0.26, Math.sin(a) * 0.34],
      [Math.cos(a) * 0.24, 0.74, Math.sin(a) * 0.24],
      [Math.cos(a) * 0.20, 1.08, Math.sin(a) * 0.20],
    ], 0.026, M.steel));
    g.add(box(0.04, 0.22, 0.14, mMirror, Math.cos(a) * 0.24, 1.06, Math.sin(a) * 0.24, { ry: -a, rz: 0.22 }));
  }
  const crystal = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), mPrism), 0, 1.16, 0, { sy: 1.45, noShadow: true });
  const ring1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.016, 6, 22), new THREE.MeshBasicMaterial({ color: 0x8ef8ff, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.16, 0, { rx: Math.PI / 2, noShadow: true });
  const ring2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.014, 6, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.76, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.16, 0, { rx: Math.PI / 3, noShadow: true });
  g.add(crystal, ring1, ring2);
  g.userData.bob = { obj: crystal, y: 1.16 };
  g.userData.prism = crystal;
  g.userData.spinRings = [ring1, ring2];
  return g;
}

// 10) 防空导弹阵地 (sam — 八角防爆底座 + 4 联斜倾爱国者圆/方管发射筒 + 旋转条状搜索雷达)
export function buildCadSam(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);

  g.add(sculptPlan(octPts(0.46, 0.46, 0.16), 0.22, M.deep, { y: 0.08, topScale: 0.82, bevel: 0.018 }));
  g.add(sculptPlan(octPts(0.34, 0.34, 0.12), 0.16, M.paint, { y: 0.28, topScale: 0.80, bevel: 0.014 }));
  for (const [dx, dz] of [[-0.15, -0.15], [-0.15, 0.15], [0.15, -0.15], [0.15, 0.15]]) {
    const pod = new THREE.Group();
    pod.position.set(dx, 0.52, dz);
    pod.rotation.x = dz * 1.15;
    pod.rotation.z = -dx * 1.15;
    pod.add(sculptPlan(octPts(0.072, 0.072, 0.022), 0.52, M.trim, { y: -0.26, bevel: 0.009 }));
    pod.add(cyl(0.078, 0.078, 0.04, M.steelDark, 0, 0.18, 0, { seg: 8 }));
    pod.add(cyl(0.018, 0.052, 0.10, M.red, 0, 0.29, 0, { seg: 8, noShadow: true }));
    g.add(pod);
  }
  const radar = new THREE.Group();
  radar.position.set(0, 0.74, 0);
  radar.add(cyl(0.028, 0.038, 0.12, M.steel, 0, 0, 0, { seg: 8 }));
  radar.add(sculptPlan(octPts(0.18, 0.055, 0.02), 0.042, M.trim, { y: 0.05, bevel: 0.006 }));
  g.add(radar);
  g.userData.spin = { obj: radar, speed: 2.0 };
  return g;
}

// 11) 电磁轨道炮塔 (railgun — 斜坡八角重炮堡 + 箭头形重装炮塔 + 平行双轨铜电磁加速段)
export function buildCadRailgun(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);

  g.add(sculptPlan(octPts(0.48, 0.48, 0.17), 0.24, M.deep, { y: 0.08, topScale: 0.80, bevel: 0.018 }));
  g.add(cyl(0.32, 0.36, 0.12, M.steelDark, 0, 0.36, 0, { seg: 12 }));
  const tur = new THREE.Group();
  tur.position.set(-0.08, 0.40, 0);
  const turXZ = [[-0.28, -0.20], [0.10, -0.24], [0.28, -0.14], [0.28, 0.14], [0.10, 0.24], [-0.28, 0.20]];
  tur.add(sculptPlan(turXZ, 0.22, M.paint, { topScale: 0.82, bevel: 0.016 }));
  tur.add(box(0.16, 0.12, 0.28, M.vent, -0.26, 0.12, 0, { rawUv: true }));
  for (const s of [-1, 1]) {
    tur.add(box(0.94, 0.085, 0.072, M.steel, 0.42, 0.18, s * 0.095, { rz: 0.15 }));
    tur.add(box(0.56, 0.096, 0.042, M.copper, 0.34, 0.17, s * 0.132, { rz: 0.15 }));
  }
  tur.add(box(0.76, 0.036, 0.052, M.amber, 0.42, 0.18, 0, { rz: 0.15, noShadow: true }));
  tur.add(sculptPlan(octPts(0.09, 0.06, 0.02), 0.09, M.steelDark, { x: 0.06, y: 0.22, z: 0.16, topScale: 0.80, bevel: 0.006 }));
  tur.add(box(0.024, 0.048, 0.05, M.glow, 0.15, 0.265, 0.16, { noShadow: true }));
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

// 12) 无人修理厂 (repair — 4 根内倾 A 字液压龙门臂 + 交叉弧形钢拱桁架 + 悬浮等离子机械焊头)
export function buildCadRepair(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  // 彻底打破“四根方柱”：4 组向内倾斜 15° 的 A 字重型龙门液压支柱 + 角落工具储舱
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    g.add(sculptPlan(octPts(0.18, 0.18, 0.06), 0.22, M.steelDark, { x: sx * 0.78, y: 0.08, z: sz * 0.78, topScale: 0.82, bevel: 0.014 }));
    g.add(strut([sx * 0.78, 0.24, sz * 0.78], [sx * 0.56, 0.86, sz * 0.56], 0.055, M.steel));
    g.add(strut([sx * 0.78, 0.22, sz * 0.58], [sx * 0.58, 0.82, sz * 0.56], 0.026, M.crane));
  }
  // 顶部双交叉弧形钢拱天车桥（TubeGeometry 曲线钢拱！）
  g.add(pipeTube([[-0.58, 0.84, -0.58], [0, 1.04, 0], [0.58, 0.84, 0.58]], 0.048, M.paint));
  g.add(pipeTube([[0.58, 0.84, -0.58], [0, 1.04, 0], [-0.58, 0.84, 0.58]], 0.048, M.paint));
  // 地面黄色修车泊位导引线
  for (const s of [-1, 1]) {
    g.add(box(1.10, 0.02, 0.06, M.crane, 0, 0.10, s * 0.44));
  }
  // 中央旋转维修悬臂与等离子焊接头
  const arm = new THREE.Group();
  arm.position.set(0, 0.96, 0);
  arm.add(cyl(0.14, 0.16, 0.14, M.steelDark, 0, 0.06, 0, { seg: 10 }));
  arm.add(strut([-0.52, -0.02, 0], [0.52, -0.02, 0], 0.032, M.steel));
  const head = new THREE.Group();
  head.add(sculptPlan(octPts(0.11, 0.11, 0.03), 0.14, M.deep, { y: -0.20, topScale: 0.84, bevel: 0.008 }));
  head.add(cyl(0.046, 0.032, 0.12, M.energy, 0, -0.26, 0, { seg: 10, noShadow: true }));
  arm.add(head);
  g.add(arm);
  g.userData.spin = { obj: arm, speed: 0.65 };
  g.userData.bob = { obj: head, y: 0 };
  return g;
}

// 13) 前线补给站 (outpost — 斜坡八角补给掩体 + 双卧式铜油罐 + 开放钢桁架瞭望哨塔)
export function buildCadOutpost(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  // 斜坡八角掩体主体 + 双卧式卧装高压油罐
  g.add(sculptPlan(octPts(0.78, 0.62, 0.20), 0.28, M.deep, { y: 0.08, z: 0.14, topScale: 0.90, bevel: 0.022 }));
  g.add(sculptPlan(octPts(0.46, 0.48, 0.14), 0.36, M.paint, { x: 0.28, y: 0.32, z: 0.18, topScale: 0.80, bevel: 0.018 }));
  g.add(box(0.46, 0.032, 0.34, M.vent, 0.28, 0.69, 0.18, { rawUv: true }));
  for (const x of [-0.50, -0.18]) {
    g.add(cyl(0.145, 0.145, 0.72, M.copper, x, 0.46, 0.24, { seg: 14, rx: Math.PI / 2 }));
    for (const z of [0.04, 0.44]) g.add(cyl(0.155, 0.155, 0.036, M.steelDark, x, 0.46, z, { seg: 12, rx: Math.PI / 2 }));
  }
  // 左后开放四柱锥形钢桁架瞭望塔（打破呆板方柱！）+ 八角观瞄哨楼
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    g.add(strut([-0.54 + sx * 0.22, 0.12, -0.48 + sz * 0.22], [-0.54 + sx * 0.14, 0.98, -0.48 + sz * 0.14], 0.024, M.steel));
  }
  g.add(strut([-0.74, 0.20, -0.68], [-0.40, 0.92, -0.34], 0.014, M.steelDark));
  g.add(strut([-0.34, 0.20, -0.68], [-0.68, 0.92, -0.34], 0.014, M.steelDark));
  g.add(sculptPlan(octPts(0.28, 0.28, 0.09), 0.22, M.trim, { x: -0.54, y: 0.96, z: -0.48, topScale: 1.06, bevel: 0.014 }));
  g.add(box(0.44, 0.065, 0.44, M.glass, -0.54, 1.08, -0.48));
  g.add(sculptPlan(octPts(0.30, 0.30, 0.10), 0.075, M.steelDark, { x: -0.54, y: 1.18, z: -0.48, topScale: 0.72, bevel: 0.01 }));
  g.add(sph(0.045, M.amber, -0.54, 1.28, -0.48, { seg: 8, noShadow: true }));
  g.add(cyl(0.016, 0.024, 0.54, M.steel, 0.62, 0.90, -0.48, { seg: 6 }));
  return g;
}

// 14) 战略油井 (derrick — 钢桁架石油钻塔 + 双储油罐 + 上下往复游梁式抽油机)
export function buildCadDerrick(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  // 钻井基座与管道歧管
  g.add(sculptPlan(octPts(0.76, 0.72, 0.18), 0.18, M.deep, { y: 0.08, topScale: 0.92, bevel: 0.02 }));
  // 双铜金立式储油罐
  for (const [x, z] of [[-0.50, 0.42], [-0.50, -0.34]]) {
    g.add(cyl(0.24, 0.25, 0.58, M.copper, x, 0.44, z, { seg: 14 }));
    g.add(cyl(0.26, 0.26, 0.05, M.steelDark, x, 0.72, z, { seg: 14 }));
    g.add(cyl(0.26, 0.26, 0.04, M.paint, x, 0.52, z, { seg: 14 }));
  }
  g.add(box(0.54, 0.08, 0.08, M.steel, -0.14, 0.34, 0.04));

  // 四柱高耸锥形钻塔（标志性红警油井剪影）
  const cx = 0.28, cz = 0.02;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    g.add(strut([cx + sx * 0.42, 0.18, cz + sz * 0.42], [cx + sx * 0.15, 1.56, cz + sz * 0.15], 0.030, M.steel));
  }
  // 交叉斜拉加强筋
  g.add(strut([cx - 0.38, 0.28, cz - 0.38], [cx + 0.22, 1.12, cz - 0.22], 0.016, M.steelDark));
  g.add(strut([cx + 0.38, 0.28, cz + 0.38], [cx - 0.22, 1.12, cz + 0.22], 0.016, M.steelDark));
  g.add(strut([cx - 0.32, 0.85, cz + 0.32], [cx + 0.18, 1.48, cz + 0.18], 0.016, M.paint));
  // 顶部天车平台与旋转发光信标
  g.add(box(0.42, 0.07, 0.42, M.steelDark, cx, 1.56, cz));
  g.add(box(0.32, 0.10, 0.32, M.paint, cx, 1.64, cz));
  const crown = new THREE.Group();
  crown.position.set(cx, 1.72, cz);
  crown.add(box(0.24, 0.05, 0.06, M.crane, 0, 0.04, 0));
  crown.add(sph(0.08, M.energy, 0, 0.10, 0, { seg: 10, noShadow: true }));
  g.add(crown);
  g.userData.spin = { obj: crown, speed: 1.8 };

  // 工业黄黑游梁式抽油机（清晰可见的磕头机机械臂 + 上下往复钻杆套筒）
  const beam = new THREE.Group();
  beam.position.set(cx, 0.94, cz);
  beam.rotation.z = -0.18;
  beam.add(box(0.96, 0.10, 0.14, M.crane, 0, 0, 0));
  beam.add(box(0.18, 0.36, 0.22, M.amber, 0.48, -0.06, 0));
  beam.add(cyl(0.038, 0.038, 0.72, M.chrome, 0.48, -0.44, 0, { seg: 8 }));
  beam.add(box(0.22, 0.24, 0.22, M.steelDark, -0.46, -0.06, 0));
  g.add(beam);
  g.userData.pumpArm = beam;
  const collar = cyl(0.11, 0.11, 0.16, M.amber, cx, 0.56, cz, { seg: 10 });
  g.add(collar);
  g.userData.bob = { obj: collar, y: 0.56 };
  return g;
}

// 15) 科技卫星站 (uplink — 八角电磁遥测掩体 + 车削双抛物面深空卫星天线 + 发光全息环)
export function buildCadUplink(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  // 八角双层装甲基座 + 发光能量环带
  g.add(sculptPlan(octPts(0.82, 0.82, 0.24), 0.26, M.deep, { y: 0.08, topScale: 0.90, bevel: 0.022 }));
  g.add(sculptPlan(octPts(0.56, 0.56, 0.18), 0.28, M.paint, { y: 0.32, topScale: 0.84, bevel: 0.018 }));
  g.add(cyl(0.62, 0.64, 0.04, M.glow, 0, 0.34, 0, { seg: 8, noShadow: true }));
  g.add(box(0.54, 0.04, 0.54, M.vent, 0, 0.61, 0, { rawUv: true }));
  // 四角能量中继立柱
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    g.add(cyl(0.06, 0.085, 0.70, M.steel, sx * 0.62, 0.44, sz * 0.62, { seg: 8 }));
    g.add(sph(0.055, M.energy, sx * 0.62, 0.84, sz * 0.62, { seg: 8, noShadow: true }));
  }

  // 旋转大型深空抛物面卫星碟（LatheGeometry 实体车削抛物面锅 + 三脚馈源 + 发光中继球）
  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, 0.72, 0);
  dishPivot.add(cyl(0.18, 0.24, 0.34, M.steelDark, 0, 0.16, 0, { seg: 12 }));
  const dishTilt = new THREE.Group();
  dishTilt.position.set(0, 0.46, 0);
  dishTilt.rotation.z = 0.45;
  const bowlPts = [[0.01, 0], [0.20, 0.04], [0.42, 0.14], [0.62, 0.30], [0.70, 0.36], [0.63, 0.24], [0.22, -0.02], [0.01, -0.05]];
  dishTilt.add(lathePart(bowlPts, M.chrome, { seg: 24 }));
  dishTilt.add(cyl(0.71, 0.69, 0.04, M.paint, 0, 0.34, 0, { seg: 24 }));
  dishTilt.add(cyl(0.36, 0.36, 0.03, M.glow, 0, 0.16, 0, { seg: 18, noShadow: true }));
  // 三脚馈源杆与高能发射球
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    dishTilt.add(strut([Math.cos(a) * 0.50, 0.24, Math.sin(a) * 0.50], [0, 0.78, 0], 0.024, M.steel));
  }
  dishTilt.add(sph(0.11, M.energy, 0, 0.80, 0, { seg: 10, noShadow: true }));
  dishPivot.add(dishTilt);
  g.add(dishPivot);
  g.userData.spin = { obj: dishPivot, speed: 1.15 };
  return g;
}

// 16) 桥梁维修小屋 (bridge_hut — 1×1 钢甲值班亭 + 绞盘电缆 + 旋转琥珀警示灯)
export function buildCadBridgeHut(side, slab) {
  const M = makeMats(side);
  const g = slab(1, 1, side);

  g.add(sculptPlan(octPts(0.38, 0.36, 0.10), 0.36, M.steel, { y: 0.08, topScale: 0.94, bevel: 0.014 }));
  g.add(box(0.62, 0.10, 0.58, M.crane, 0, 0.44, 0));
  g.add(box(0.42, 0.14, 0.06, M.glass, 0, 0.30, 0.34));
  g.add(box(0.42, 0.14, 0.06, M.glass, 0, 0.30, -0.34));
  // 侧面钢缆绞盘滚筒
  g.add(cyl(0.11, 0.11, 0.22, M.copper, 0.36, 0.22, 0, { seg: 10, rz: Math.PI / 2 }));
  // 顶部警示桅杆与旋转警示灯
  const beacon = new THREE.Group();
  beacon.position.set(0, 0.52, 0);
  beacon.add(cyl(0.035, 0.045, 0.28, M.steelDark, 0, 0.14, 0, { seg: 8 }));
  beacon.add(box(0.24, 0.07, 0.07, M.amber, 0, 0.28, 0));
  beacon.add(sph(0.085, M.amber, 0, 0.34, 0, { seg: 8, noShadow: true }));
  g.add(beacon);
  g.userData.spin = { obj: beacon, speed: 2.8 };
  return g;
}

// ================= PR #24 阵营史诗特种英雄动力外骨骼 =================

// 17) 蓝军光棱指挥官 (vanguard — 高机动光棱外骨骼 + 聚焦光棱长枪 + 双肩晶体棱镜 + 轨道指挥环)
export function buildCadVanguard(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 双足动力外骨骼腿部 + 护膝 + 重型战术靴
  for (const s of [-1, 1]) {
    g.add(box(0.18, 0.08, 0.12, M.steelDark, 0.02, 0.04, s * 0.13));
    g.add(cyl(0.055, 0.068, 0.28, M.steel, 0, 0.21, s * 0.13, { seg: 8 }));
    g.add(box(0.08, 0.09, 0.09, M.paint, 0.055, 0.30, s * 0.13));
    g.add(cyl(0.062, 0.056, 0.22, M.deep, 0, 0.43, s * 0.13, { seg: 8 }));
  }

  // 骨盆与倾斜棱镜动力胸甲
  g.add(box(0.24, 0.10, 0.34, M.steelDark, 0, 0.54, 0));
  g.add(sculptPlan(octPts(0.18, 0.21, 0.06), 0.34, M.paint, { y: 0.58, topScale: 1.08, bevel: 0.015 }));
  g.add(box(0.10, 0.16, 0.22, M.chrome, 0.16, 0.76, 0));
  // 胸口光棱反应堆核心
  g.add(cyl(0.075, 0.075, 0.05, M.steelDark, 0.20, 0.76, 0, { seg: 12, rz: Math.PI / 2 }));
  g.add(sph(0.062, M.energy, 0.22, 0.76, 0, { seg: 10, noShadow: true }));

  // 双肩重型装甲电容肩甲 + 紧凑折射棱镜细片（金属护壳为主，避免大块塑料发光块）
  for (const s of [-1, 1]) {
    g.add(sculptPlan(octPts(0.12, 0.12, 0.04), 0.16, M.paint, { y: 0.78, topScale: 0.86, bevel: 0.01, x: -0.02, z: s * 0.28 }));
    g.add(box(0.055, 0.24, 0.045, M.gun, -0.08, 0.95, s * 0.28));
    g.add(box(0.035, 0.14, 0.025, M.glow, -0.08, 1.00, s * 0.305));
  }

  // 战术防弹头盔 + 窄缝光学护目镜 + 指挥双天线
  g.add(sph(0.125, M.steelDark, 0.02, 1.01, 0, { seg: 12 }));
  g.add(box(0.14, 0.042, 0.17, M.glass, 0.095, 1.01, 0));
  g.add(box(0.145, 0.018, 0.15, M.glow, 0.10, 1.01, 0, { noShadow: true }));
  g.add(cyl(0.012, 0.016, 0.22, M.gun, -0.04, 1.15, -0.09, { seg: 6 }));
  g.add(cyl(0.010, 0.014, 0.16, M.gun, -0.04, 1.12, 0.09, { seg: 6 }));

  // 背部紧凑型重钢聚能背包 + 悬浮旋转指挥细环
  g.add(box(0.16, 0.32, 0.28, M.steelDark, -0.20, 0.76, 0));
  g.add(cyl(0.042, 0.042, 0.24, M.gun, -0.27, 0.76, -0.08, { seg: 8 }));
  g.add(cyl(0.042, 0.042, 0.24, M.gun, -0.27, 0.76, 0.08, { seg: 8 }));
  g.add(cyl(0.046, 0.046, 0.032, M.glow, -0.27, 0.84, -0.08, { seg: 8, noShadow: true }));
  g.add(cyl(0.046, 0.046, 0.032, M.glow, -0.27, 0.84, 0.08, { seg: 8, noShadow: true }));
  const halo = new THREE.Group();
  halo.position.set(-0.08, 1.18, 0);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 18), M.energy);
  ring.rotation.x = Math.PI / 2;
  halo.add(ring);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    halo.add(sph(0.024, M.glow, Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16, { seg: 6, noShadow: true }));
  }
  g.add(halo);
  g.userData.spin = { obj: halo, speed: 2.1 };

  // 右手聚焦光棱长枪（深色磷化枪钢机匣与枪管 + 细环光棱聚焦箍）
  g.add(box(0.32, 0.08, 0.09, M.steelDark, 0.22, 0.72, 0.26));
  g.add(cyl(0.034, 0.042, 0.56, M.gun, 0.52, 0.74, 0.26, { seg: 10, rz: Math.PI / 2 }));
  for (const fx of [0.36, 0.54, 0.70]) {
    g.add(cyl(0.048, 0.048, 0.022, M.energy, fx, 0.74, 0.26, { seg: 10, rz: Math.PI / 2, noShadow: true }));
  }
  g.add(sph(0.038, M.energy, 0.82, 0.74, 0.26, { seg: 8, noShadow: true }));

  // 左臂六边形复合装甲偏导盾（重钢盾框 + 紧凑中心能量发射核心）
  g.add(box(0.24, 0.075, 0.08, M.steelDark, 0.16, 0.72, -0.26));
  g.add(cyl(0.19, 0.19, 0.038, M.steelDark, 0.28, 0.74, -0.34, { seg: 6, rx: Math.PI / 2 }));
  g.add(cyl(0.14, 0.14, 0.042, M.paint, 0.28, 0.74, -0.345, { seg: 6, rx: Math.PI / 2 }));
  g.add(cyl(0.055, 0.055, 0.048, M.glow, 0.28, 0.74, -0.352, { seg: 6, rx: Math.PI / 2, noShadow: true }));

  return g;
}

// 18) 红军磁暴突击英雄 (volkov — 重型铁幕磁暴动力甲 + 双联铜绕磁暴背塔 + 重型便携磁暴炮)
export function buildCadVolkov(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 重型铁幕宽距动力腿 + 液压踝甲
  for (const s of [-1, 1]) {
    g.add(box(0.24, 0.10, 0.16, M.steelDark, 0.02, 0.05, s * 0.16));
    g.add(cyl(0.075, 0.092, 0.30, M.steelDark, 0, 0.23, s * 0.16, { seg: 8 }));
    g.add(box(0.12, 0.11, 0.13, M.paint, 0.07, 0.32, s * 0.16));
    g.add(cyl(0.082, 0.074, 0.24, M.deep, 0, 0.45, s * 0.16, { seg: 8 }));
  }

  // 重装甲躯干 + 倾斜铸钢胸甲 + 猩红熔炉散热缝
  g.add(box(0.30, 0.12, 0.42, M.steelDark, 0, 0.56, 0));
  g.add(sculptPlan(octPts(0.24, 0.26, 0.07), 0.38, M.paint, { y: 0.60, topScale: 1.06, bevel: 0.018 }));
  g.add(box(0.12, 0.18, 0.28, M.steelDark, 0.20, 0.79, 0));
  g.add(box(0.04, 0.07, 0.18, M.amber, 0.25, 0.80, 0));

  // 超重型双肩弧形护甲 + 金属铆边
  for (const s of [-1, 1]) {
    g.add(sculptPlan(octPts(0.16, 0.15, 0.05), 0.22, M.paint, { y: 0.82, topScale: 0.82, bevel: 0.014, x: 0, z: s * 0.33 }));
    g.add(box(0.18, 0.05, 0.18, M.steelDark, 0, 1.04, s * 0.33));
  }

  // 铁穹重装甲头盔 + 猩红横条目镜
  g.add(cyl(0.135, 0.155, 0.18, M.steelDark, 0.02, 1.04, 0, { seg: 10 }));
  g.add(sph(0.135, M.paint, 0.02, 1.11, 0, { seg: 10 }));
  g.add(box(0.16, 0.055, 0.20, M.red, 0.11, 1.05, 0));

  // 背部双联高压磁暴发电塔（铜线圈 + 绝缘环 + 顶球电弧发射器）
  g.add(box(0.24, 0.38, 0.38, M.steelDark, -0.24, 0.80, 0));
  for (const s of [-1, 1]) {
    g.add(cyl(0.075, 0.088, 0.36, M.copper, -0.26, 1.04, s * 0.16, { seg: 10 }));
    for (const ry of [0.96, 1.06, 1.16]) {
      g.add(cyl(0.105, 0.105, 0.026, M.chrome, -0.26, ry, s * 0.16, { seg: 10 }));
    }
    g.add(sph(0.075, M.amber, -0.26, 1.25, s * 0.16, { seg: 10, noShadow: true }));
  }

  // 背部旋转磁暴电容环
  const coilHalo = new THREE.Group();
  coilHalo.position.set(-0.26, 1.25, 0);
  const cRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 6, 18), M.amber);
  cRing.rotation.x = Math.PI / 2;
  coilHalo.add(cRing);
  coilHalo.add(sph(0.036, M.red, 0.19, 0, 0, { seg: 6, noShadow: true }));
  coilHalo.add(sph(0.036, M.red, -0.19, 0, 0, { seg: 6, noShadow: true }));
  g.add(coilHalo);
  g.userData.spin = { obj: coilHalo, speed: -2.5 };

  // 右臂便携重型磁暴炮（粗管 + 铜感应环 + 双电极放电叉）
  g.add(box(0.36, 0.14, 0.14, M.steelDark, 0.24, 0.74, 0.32));
  g.add(cyl(0.068, 0.078, 0.54, M.gun, 0.56, 0.74, 0.32, { seg: 10, rz: Math.PI / 2 }));
  for (const cx of [0.42, 0.58, 0.72]) {
    g.add(cyl(0.095, 0.095, 0.038, M.copper, cx, 0.74, 0.32, { seg: 10, rz: Math.PI / 2 }));
  }
  g.add(sph(0.068, M.amber, 0.86, 0.74, 0.32, { seg: 8, noShadow: true }));

  // 左臂重型动力铁拳护手
  g.add(box(0.32, 0.13, 0.14, M.steelDark, 0.22, 0.72, -0.32));
  g.add(box(0.16, 0.15, 0.16, M.paint, 0.42, 0.72, -0.32));
  g.add(box(0.05, 0.09, 0.12, M.amber, 0.50, 0.72, -0.32));

  return g;
}

// ================= PR #25 城市巷战驻防堡垒 / 烈焰喷火兵 / 两栖气垫突击登陆艇 =================

// 19) 城市战术堡垒 (bunker_civ — 2×2 双层钢筋混凝土野战堡垒 + 四向射击孔 + 沙袋胸墙 + 驻防阵列信标)
export function buildCadBunkerCiv(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);
  const occupied = side !== 'neutral';

  // 一层倾斜厚壁钢筋混凝土主堡体
  g.add(sculptPlan(octPts(0.84, 0.84, 0.18), 0.62, M.conc, { y: 0.08, topScale: 0.93, bevel: 0.022 }));
  // 四角重型钢筋加固立柱
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.22, 0.68, 0.22, M.steelDark, sx * 0.68, 0.42, sz * 0.68));
      g.add(box(0.26, 0.10, 0.26, M.paint, sx * 0.68, 0.76, sz * 0.68));
    }
  }
  // 二层指挥观察碉堡与顶层胸墙女墙
  g.add(sculptPlan(octPts(0.62, 0.62, 0.12), 0.44, M.conc, { y: 0.70, topScale: 0.95, bevel: 0.018 }));
  g.add(box(1.06, 0.12, 0.12, M.steel, 0, 1.18, 0.52));
  g.add(box(1.06, 0.12, 0.12, M.steel, 0, 1.18, -0.52));
  g.add(box(0.12, 0.12, 1.06, M.steel, 0.52, 1.18, 0));
  g.add(box(0.12, 0.12, 1.06, M.steel, -0.52, 1.18, 0));

  // 四向防弹射击孔（中立时深暗玻璃；被驻防后点亮阵营战术射界灯条！）
  const slitMat = occupied ? M.glow : M.dark;
  for (const s of [-1, 1]) {
    g.add(box(0.08, 0.15, 0.72, M.steelDark, s * 0.80, 0.48, 0));
    g.add(box(0.09, 0.07, 0.58, slitMat, s * 0.82, 0.48, 0));
    g.add(box(0.72, 0.15, 0.08, M.steelDark, 0, 0.48, s * 0.80));
    g.add(box(0.58, 0.07, 0.09, slitMat, 0, 0.48, s * 0.82));
    // 二层高位射击孔
    g.add(box(0.07, 0.11, 0.48, slitMat, s * 0.61, 0.94, 0));
    g.add(box(0.48, 0.11, 0.07, slitMat, 0, 0.94, s * 0.61));
  }
  // 正面重型钢质防爆门 + 顶部沙袋掩体块
  g.add(box(0.10, 0.36, 0.32, M.steelDark, 0.82, 0.26, 0));
  g.add(box(0.12, 0.06, 0.38, M.crane, 0.82, 0.45, 0));

  // 顶部通信天线与旋转战术雷达哨灯
  g.add(cyl(0.04, 0.055, 0.46, M.steelDark, -0.22, 1.38, -0.22, { seg: 8 }));
  const mast = new THREE.Group();
  mast.position.set(0.18, 1.24, 0.18);
  mast.add(cyl(0.035, 0.045, 0.36, M.chrome, 0, 0.18, 0, { seg: 8 }));
  mast.add(box(0.32, 0.16, 0.04, M.paint, 0.16, 0.28, 0));
  mast.add(sph(0.075, occupied ? M.energy : M.amber, 0, 0.40, 0, { seg: 8, noShadow: true }));
  g.add(mast);
  g.userData.spin = { obj: mast, speed: occupied ? 1.6 : 0.45 };
  return g;
}

// 20) 烈焰喷火兵 (flamer — 防热重甲步兵 + 双联铜橙加压燃料罐 + 高压喷火枪)
export function buildCadFlamer(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 防热重甲双腿与护膝
  for (const s of [-1, 1]) {
    g.add(box(0.16, 0.07, 0.11, M.steelDark, 0.01, 0.035, s * 0.11));
    g.add(cyl(0.052, 0.062, 0.26, M.steelDark, 0, 0.19, s * 0.11, { seg: 8 }));
    g.add(box(0.08, 0.08, 0.09, M.paint, 0.045, 0.28, s * 0.11));
    g.add(cyl(0.056, 0.052, 0.18, M.deep, 0, 0.38, s * 0.11, { seg: 8 }));
  }
  // 隔热厚甲躯干 + 胸前耐火板
  g.add(sculptPlan(octPts(0.17, 0.19, 0.05), 0.32, M.paint, { y: 0.47, topScale: 1.04, bevel: 0.012 }));
  g.add(box(0.09, 0.16, 0.20, M.steel, 0.15, 0.64, 0));
  // 隔热全罩头盔 + 琥珀防火目镜
  g.add(sph(0.115, M.steelDark, 0.01, 0.88, 0, { seg: 10 }));
  g.add(box(0.13, 0.06, 0.17, M.amber, 0.085, 0.88, 0));

  // 背部标志性双联加压铜橙凝固汽油燃料罐 + 警示环
  for (const s of [-1, 1]) {
    g.add(cyl(0.078, 0.078, 0.38, M.copper, -0.20, 0.68, s * 0.10, { seg: 10 }));
    g.add(cyl(0.084, 0.084, 0.04, M.crane, -0.20, 0.78, s * 0.10, { seg: 10 }));
    g.add(sph(0.072, M.red, -0.20, 0.89, s * 0.10, { seg: 8 }));
  }

  // 双手紧握重型高压喷火枪 + 枪口长明点火火苗球
  g.add(box(0.28, 0.09, 0.10, M.steelDark, 0.22, 0.60, 0.20));
  g.add(cyl(0.042, 0.052, 0.48, M.gun, 0.48, 0.61, 0.20, { seg: 10, rz: Math.PI / 2 }));
  g.add(cyl(0.068, 0.058, 0.12, M.copper, 0.68, 0.61, 0.20, { seg: 10, rz: Math.PI / 2 }));
  g.add(sph(0.055, M.amber, 0.77, 0.61, 0.20, { seg: 8, noShadow: true }));
  g.add(box(0.22, 0.07, 0.08, M.steelDark, 0.16, 0.59, -0.18));

  return g;
}

// 21) 两栖气垫突击登陆艇 (hovercraft — LCAC 充气橡胶气垫裙 + 抢滩跳板甲板 + 双涵道推进风扇 + 自卫机炮塔)
export function buildCadHovercraft(side) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 充气黑胶气垫裙围（宽大稳重，浮于水面与陆地）
  g.add(sculptPlan(octPts(0.92, 0.58, 0.20), 0.24, M.tread, { y: 0.03, topScale: 0.94, bevel: 0.025 }));
  // 主装甲甲板与两侧阵营涂装舷墙
  g.add(sculptPlan(octPts(0.84, 0.50, 0.14), 0.14, M.steel, { y: 0.25, topScale: 0.98, bevel: 0.014 }));
  for (const s of [-1, 1]) {
    g.add(box(1.36, 0.18, 0.13, M.paint, -0.04, 0.44, s * 0.42));
    g.add(box(1.22, 0.05, 0.04, M.crane, -0.04, 0.54, s * 0.46));
  }
  // 船首可放下式装甲抢滩跳板（+x 船头）
  const ramp = box(0.28, 0.07, 0.68, M.trim, 0.84, 0.34, 0);
  ramp.rotation.z = -0.35;
  g.add(ramp);
  g.add(box(0.05, 0.09, 0.64, M.crane, 0.95, 0.30, 0));

  // 中央载具/步兵敞开式登艇货舱防滑地板
  g.add(box(0.92, 0.04, 0.62, M.steelDark, 0.08, 0.40, 0));

  // 右舷装甲驾驶室（带前倾观景窗 + 航电桅杆）
  g.add(sculptPlan(octPts(0.28, 0.16, 0.05), 0.28, M.paint, { y: 0.48, topScale: 0.86, bevel: 0.012, x: 0.10, z: 0.34 }));
  g.add(box(0.08, 0.11, 0.22, M.glass, 0.36, 0.64, 0.34));
  g.add(cyl(0.018, 0.022, 0.26, M.chrome, 0.06, 0.86, 0.34, { seg: 6 }));
  g.add(sph(0.042, M.glow, 0.06, 1.00, 0.34, { seg: 8, noShadow: true }));

  // 左舷双联速射自卫机炮塔
  const turret = new THREE.Group();
  turret.position.set(0.18, 0.54, -0.34);
  turret.add(cyl(0.14, 0.16, 0.14, M.steelDark, 0, 0.07, 0, { seg: 10 }));
  turret.add(cyl(0.024, 0.028, 0.36, M.gun, 0.22, 0.09, -0.04, { seg: 8, rz: Math.PI / 2 }));
  turret.add(cyl(0.024, 0.028, 0.36, M.gun, 0.22, 0.09, 0.04, { seg: 8, rz: Math.PI / 2 }));
  g.add(turret);
  g.userData.turret = turret;

  // 尾部双联大型涵道推进风扇（标志性 LCAC 轮廓 + 涵道内发光推进环）
  const rotorPivot = new THREE.Group();
  rotorPivot.position.set(-0.62, 0.62, 0);
  for (const s of [-1, 1]) {
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.048, 8, 18), M.steelDark);
    shroud.rotation.y = Math.PI / 2;
    shroud.position.set(-0.64, 0.62, s * 0.26);
    g.add(shroud);
    g.add(cyl(0.055, 0.055, 0.18, M.paint, -0.64, 0.62, s * 0.26, { seg: 8, rz: Math.PI / 2 }));
    g.add(box(0.03, 0.34, 0.06, M.chrome, -0.64, 0.62, s * 0.26));
    g.add(box(0.03, 0.06, 0.34, M.chrome, -0.64, 0.62, s * 0.26));
    // 尾部垂直双舵翼
    g.add(box(0.16, 0.28, 0.04, M.paint, -0.82, 0.62, s * 0.26));
  }
  // 顶部雷达扫频杆旋转
  const radarBar = new THREE.Group();
  radarBar.position.set(0.06, 0.84, 0.34);
  radarBar.add(box(0.24, 0.035, 0.04, M.chrome, 0, 0, 0));
  g.add(radarBar);
  g.userData.spin = { obj: radarBar, speed: 3.4 };

  return g;
}

// 22) 战地油料弹药堆 (fuel_depot — 1×1 钢制防爆托盘 + 4 桶深红/警戒橙压筋钢制油桶 + 军火箱 + 闪烁红色爆燃警示灯)
export function buildCadFuelDepot(side, slab) {
  const M = makeMats(side);
  const g = new THREE.Group();

  // 紧凑工业钢制防爆托盘底座 + 四周黄黑警戒边缘（无厚重混凝土块，更像前线空投/路边堆放）
  g.add(sculptPlan(octPts(0.45, 0.45, 0.08), 0.09, M.steelDark, { y: 0, topScale: 0.96, bevel: 0.01 }));
  g.add(box(0.84, 0.035, 0.06, M.crane, 0, 0.095, 0.40));
  g.add(box(0.84, 0.035, 0.06, M.crane, 0, 0.095, -0.40));
  g.add(box(0.06, 0.035, 0.74, M.crane, 0.40, 0.095, 0));
  g.add(box(0.06, 0.035, 0.74, M.crane, -0.40, 0.095, 0));

  const drumRed = new THREE.MeshStandardMaterial({ color: 0xb8221a, roughness: 0.42, metalness: 0.56 });
  const drumOrg = new THREE.MeshStandardMaterial({ color: 0xd9561a, roughness: 0.44, metalness: 0.52 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xf2d24b, roughness: 0.50, metalness: 0.25 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x4b5839, roughness: 0.68, metalness: 0.22 });
  const strobeMat = new THREE.MeshStandardMaterial({
    color: 0xff3b24,
    emissive: new THREE.Color(0xff2c18),
    emissiveIntensity: 2.2,
    roughness: 0.25,
    metalness: 0.1,
  });

  // 3 桶竖置 55 加仑压筋钢制油桶 + 1 桶斜置钢桶（双加强压筋环 + 顶部注油口盖 + 醒目警戒腰带）
  const drums = [
    [-0.18, -0.17, drumRed, 0.44],
    [0.16, -0.16, drumOrg, 0.44],
    [-0.17, 0.16, drumRed, 0.44],
  ];
  for (const [dx, dz, mat, h] of drums) {
    g.add(cyl(0.145, 0.145, h, mat, dx, 0.10 + h * 0.5, dz, { seg: 14 }));
    g.add(cyl(0.153, 0.153, 0.03, M.steelDark, dx, 0.10 + h * 0.28, dz, { seg: 14 }));
    g.add(cyl(0.153, 0.153, 0.03, M.steelDark, dx, 0.10 + h * 0.72, dz, { seg: 14 }));
    g.add(cyl(0.149, 0.149, 0.075, bandMat, dx, 0.10 + h * 0.5, dz, { seg: 14 }));
    // 顶部卷边盖与注油阀
    g.add(cyl(0.148, 0.148, 0.025, M.steel, dx, 0.10 + h + 0.01, dz, { seg: 14 }));
    g.add(cyl(0.026, 0.026, 0.03, M.chrome, dx + 0.06, 0.10 + h + 0.025, dz - 0.03, { seg: 8 }));
  }

  // 右前角堆叠军火炮弹箱（橄榄绿钢箱 + 黄边锁扣 + 1 枚倾斜高爆红头弹壳）
  g.add(box(0.32, 0.22, 0.24, crateMat, 0.17, 0.21, 0.18));
  g.add(box(0.34, 0.03, 0.26, M.steelDark, 0.17, 0.32, 0.18));
  g.add(box(0.24, 0.04, 0.04, bandMat, 0.17, 0.21, 0.305));

  // 顶部红色易爆危险闪烁信标（低矮工业杆 + 发光红灯，玩家/AI 远程一眼识别可引爆陷阱）
  g.add(cyl(0.022, 0.03, 0.34, M.steelDark, -0.34, 0.27, -0.34, { seg: 8 }));
  const strobe = sph(0.068, strobeMat, -0.34, 0.47, -0.34, { seg: 10, noShadow: true });
  g.add(strobe);
  g.userData.strobe = strobe;

  return g;
}

// 23) 战地野战医院 (hospital — 2×2 白色轻装医疗方舱 + 救护入口雨篷 + 屋顶起降圈与发光十字医疗信标)
export function buildCadHospital(side, slab) {
  const M = makeMats(side);
  const g = slab(2, 2, side);

  const medWhite = new THREE.MeshStandardMaterial({ color: 0xdde5ec, roughness: 0.46, metalness: 0.24 });
  const medCross = new THREE.MeshStandardMaterial({
    color: 0xff3c4c,
    emissive: new THREE.Color(0xff2838),
    emissiveIntensity: 1.5,
    roughness: 0.3,
    metalness: 0.1,
  });
  const medMint = new THREE.MeshStandardMaterial({
    color: 0x52ffb8,
    emissive: new THREE.Color(0x2ce89a),
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.1,
  });

  // 主体白色医疗方舱 + 阵营色腰线装饰带 + 底部深钢基座
  g.add(sculptPlan(octPts(0.84, 0.78, 0.18), 0.18, M.steelDark, { y: 0.08, topScale: 0.96, bevel: 0.016 }));
  g.add(sculptPlan(octPts(0.76, 0.70, 0.16), 0.48, medWhite, { y: 0.24, topScale: 0.94, bevel: 0.018 }));
  g.add(box(1.48, 0.08, 1.38, M.paint, 0, 0.56, 0));

  // 四侧柔和发光病房观察窗 + 前方救护入口雨篷与进出通道
  for (const s of [-1, 1]) {
    g.add(box(0.88, 0.12, 0.04, medMint, -0.05, 0.44, s * 0.70));
  }
  g.add(box(0.32, 0.06, 0.62, M.steel, 0.80, 0.48, 0));
  g.add(cyl(0.032, 0.032, 0.40, M.chrome, 0.92, 0.28, -0.26, { seg: 8 }));
  g.add(cyl(0.032, 0.032, 0.40, M.chrome, 0.92, 0.28, 0.26, { seg: 8 }));
  g.add(box(0.08, 0.30, 0.40, M.glass, 0.74, 0.28, 0));

  // 屋顶立体发光红十字停机标志 + 旋转全息翡翠医疗信标
  const pad = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.035, 8, 24), M.steelDark);
  pad.rotation.x = Math.PI / 2;
  pad.position.y = 0.74;
  g.add(pad);
  g.add(box(0.56, 0.045, 0.16, medCross, 0, 0.75, 0));
  g.add(box(0.16, 0.045, 0.56, medCross, 0, 0.75, 0));

  const beacon = new THREE.Group();
  beacon.position.set(-0.46, 0.76, -0.42);
  beacon.add(cyl(0.045, 0.055, 0.36, M.steelDark, 0, 0.18, 0, { seg: 8 }));
  beacon.add(box(0.24, 0.07, 0.07, medMint, 0, 0.42, 0));
  beacon.add(box(0.07, 0.24, 0.07, medMint, 0, 0.42, 0));
  g.add(beacon);
  g.userData.spin = { obj: beacon, speed: 1.9 };

  return g;
}

// 24) V89 红军磁暴步兵 (tesla_trooper — 绝缘重甲动力外骨骼 + 背部高压磁暴线圈双电容环 + 便携双叉电弧发射器)
export function buildCadTeslaTrooper(side) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const arcGlow = new THREE.MeshStandardMaterial({
    color: 0x7ee8ff, emissive: new THREE.Color(0x42c8ff), emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.1,
  });

  // 绝缘重甲双腿与厚装甲靴（免疫坦克碾压的厚重下盘）
  for (const s of [-1, 1]) {
    g.add(box(0.20, 0.09, 0.14, M.steelDark, 0.01, 0.045, s * 0.13));
    g.add(cyl(0.068, 0.078, 0.28, M.steelDark, 0, 0.21, s * 0.13, { seg: 8 }));
    g.add(box(0.11, 0.10, 0.12, M.paint, 0.04, 0.31, s * 0.13));
    g.add(cyl(0.072, 0.064, 0.20, M.deep, 0, 0.42, s * 0.13, { seg: 8 }));
  }
  // 宽厚绝缘动力装甲躯干 + 双重弧形肩甲
  g.add(sculptPlan(octPts(0.22, 0.24, 0.06), 0.36, M.paint, { y: 0.50, topScale: 1.06, bevel: 0.015 }));
  g.add(box(0.11, 0.18, 0.24, M.steel, 0.18, 0.68, 0));
  for (const s of [-1, 1]) {
    g.add(sculptPlan(octPts(0.12, 0.13, 0.04), 0.14, M.paint, { y: 0.78, topScale: 0.85, x: 0.0, z: s * 0.27 }));
    g.add(cyl(0.036, 0.036, 0.05, M.copper, 0.0, 0.92, s * 0.27, { seg: 8 }));
  }
  // 穹顶磁暴防护头盔 + 发光蓝青护目镜
  g.add(sph(0.13, M.steelDark, 0.02, 0.96, 0, { seg: 10 }));
  g.add(box(0.14, 0.065, 0.18, arcGlow, 0.10, 0.96, 0));
  // 背部标志性便携高压磁暴塔（铜芯 + 双电晕环 + 发光电弧顶球）
  g.add(cyl(0.075, 0.09, 0.52, M.copper, -0.24, 0.82, 0, { seg: 10 }));
  for (const ry of [0.84, 0.96]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 6, 16), M.chrome);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(-0.24, ry, 0);
    g.add(ring);
  }
  g.add(sph(0.075, arcGlow, -0.24, 1.12, 0, { seg: 10, noShadow: true }));
  // 右臂重型双叉磁暴发射枪
  g.add(box(0.32, 0.11, 0.11, M.steelDark, 0.24, 0.65, 0.24));
  g.add(cyl(0.035, 0.045, 0.44, M.copper, 0.52, 0.66, 0.24, { seg: 8, rz: Math.PI / 2 }));
  g.add(sph(0.058, arcGlow, 0.76, 0.66, 0.24, { seg: 8, noShadow: true }));

  return g;
}

// 25) V89 红军恐怖自爆蜘蛛 (terror_drone — 极速四足猩红机械蛛 + 发光复眼核心 + 锯齿破甲前钳)
export function buildCadTerrorDrone(side) {
  const M = makeMats(side);
  const g = new THREE.Group();
  const eyeRed = new THREE.MeshStandardMaterial({
    color: 0xff4228, emissive: new THREE.Color(0xff2a14), emissiveIntensity: 2.4, roughness: 0.2, metalness: 0.1,
  });

  // 扁平低矮的六边形机械蛛核心舱（轮廓极具压迫感与速度感）
  g.add(sculptPlan(octPts(0.34, 0.26, 0.10), 0.19, M.paint, { y: 0.24, topScale: 0.82, bevel: 0.016 }));
  g.add(sculptPlan(octPts(0.24, 0.18, 0.07), 0.11, M.steelDark, { y: 0.42, topScale: 0.72, bevel: 0.012 }));
  // 前部猩红侦察复眼 + 顶部旋转电击转子
  g.add(sph(0.072, eyeRed, 0.30, 0.36, 0, { seg: 10, noShadow: true }));
  const core = new THREE.Group();
  core.position.set(-0.04, 0.54, 0);
  core.add(cyl(0.09, 0.11, 0.07, M.steel, 0, 0, 0, { seg: 8 }));
  core.add(box(0.24, 0.03, 0.05, M.crane, 0, 0.03, 0));
  core.add(box(0.05, 0.03, 0.24, M.crane, 0, 0.03, 0));
  g.add(core);
  g.userData.spin = { obj: core, speed: 6.5 };

  // 4 条外展锐角高机动机械蛛足（关节+接地爪）
  const legAngles = [0.62, 2.35, -0.62, -2.35];
  for (const ang of legAngles) {
    const leg = new THREE.Group();
    leg.position.set(Math.cos(ang) * 0.20, 0.30, Math.sin(ang) * 0.20);
    leg.rotation.y = -ang;
    const upper = box(0.30, 0.055, 0.055, M.steelDark, 0.14, 0.06, 0);
    upper.rotation.z = 0.38;
    const lower = box(0.36, 0.048, 0.048, M.gun, 0.33, -0.11, 0);
    lower.rotation.z = -1.12;
    const knee = sph(0.045, M.paint, 0.27, 0.11, 0, { seg: 6 });
    leg.add(upper, knee, lower);
    g.add(leg);
  }
  // 前部双联锯齿破甲钻爪（专切坦克履带与采矿车）
  for (const s of [-1, 1]) {
    const claw = box(0.34, 0.05, 0.06, M.chrome, 0.44, 0.26, s * 0.16);
    claw.rotation.y = -s * 0.32;
    g.add(claw);
  }

  return g;
}
