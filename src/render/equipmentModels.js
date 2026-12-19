// PR #10 商业级常规主力载具、无人机、基地核心建筑与防御炮塔精雕 CAD 模型库
// 与 heroModels.js 同源工艺：双段倒角装甲 (ExtrudeGeometry bevel)、车削曲面 (LatheGeometry)、
// 实体管线与冷却管道 (TubeGeometry)、反应装甲块、车长遥控武器站与多材质 PBR 高光。
// 严格兼容 UnitBatches 合批（批处理单位首网格恒为 MeshStandardMaterial 且不依赖共享 map）。

import * as THREE from '../../vendor/three.module.min.js';
import { armorPbr } from './textures.js';
import { PAINT_HEX } from '../sim/roster.js';

const DARK = 0x181d24;
const GUNMETAL = 0x2a333f;
const CHROME = 0xc2d2e2;
const COPPER = 0xd48a3e;

function eqPalette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  const paintHex = isP ? 0x1b62b8 : isE ? 0xb5261e : (PAINT_HEX[side] ?? 0xb89c54);
  const accentHex = isP ? 0x38ecff : isE ? 0xff4a24 : (PAINT_HEX[side] ?? 0xffd268);
  const deepHex = isP ? 0x20354b : isE ? 0x451c1d : new THREE.Color(paintHex).multiplyScalar(0.32).getHex();
  const darkPaintHex = isP ? 0x103d75 : isE ? 0x6b1714 : new THREE.Color(paintHex).multiplyScalar(0.54).getHex();
  return {
    paint: paintHex,
    paintDark: darkPaintHex,
    trim: isP ? 0xaec2d4 : isE ? 0xd49b62 : 0xc8be9c,
    deep: deepHex,
    steel: 0x526376,
    carbon: 0x151e28,
    ink: 0x0e151f,
    glass: isP ? 0x0f3652 : isE ? 0x421814 : 0x1c2a38,
    accentHex,
    amberHex: 0xffa430,
    redHex: 0xff3b22,
  };
}

function pbr(color, o = {}) {
  const useWear = !o.em && !o.map && !o.noWear && (o.metal ?? 0.38) >= 0.22 && (o.metal ?? 0.38) <= 0.86;
  const armor = useWear ? armorPbr() : null;
  const isBareMetal = (o.metal ?? 0.38) >= 0.64;
  return new THREE.MeshStandardMaterial({
    color: o.map ? 0xffffff : color,
    map: o.map ?? null,
    normalMap: armor?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: armor?.roughnessMap ?? null,
    roughness: o.rough ?? (armor ? (isBareMetal ? 0.44 : 0.64) : 0.48),
    metalness: o.metal ?? (armor ? 0.38 : 0.38),
    emissive: o.em ?? 0x000000,
    emissiveIntensity: o.emi ?? 1,
    transparent: o.alpha !== undefined,
    opacity: o.alpha ?? 1,
    envMapIntensity: o.env ?? (isBareMetal ? 1.05 : 0.85),
    side: o.side ?? THREE.FrontSide,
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
  const bevel = o.bevel ?? Math.min(0.022, depth * 0.22);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.82,
    bevelSegments: o.seg ?? 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth * 0.5);
  return place(new THREE.Mesh(geo, mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

function bevelBox(w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  const hw = w * 0.5, hh = h * 0.5;
  const ch = Math.min(o.chamfer ?? Math.min(w, h) * 0.14, hw * 0.44, hh * 0.44);
  const pts = [
    [-hw + ch, -hh], [hw - ch, -hh], [hw, -hh + ch], [hw, hh - ch],
    [hw - ch, hh], [-hw + ch, hh], [-hw, hh - ch], [-hw, -hh + ch],
  ];
  return bevelPlate(pts, Math.max(0.01, d - (o.bevel ?? 0.014) * 1.4), mat, {
    bevel: o.bevel ?? Math.min(0.015, w * 0.12, h * 0.12, d * 0.18),
    x, y, z, ...o,
  });
}

function lathePart(pairs, mat, o = {}) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  return place(new THREE.Mesh(new THREE.LatheGeometry(pts, o.seg ?? 22), mat), o.x ?? 0, o.y ?? 0, o.z ?? 0, o);
}

function pipeTube(points, radius, mat, o = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return place(new THREE.Mesh(new THREE.TubeGeometry(curve, o.tubular ?? 12, radius, o.radial ?? 7, false), mat), 0, 0, 0, o);
}

function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 14, 1, !!o.open), mat), x, y, z, o);
}

function box(w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, o);
}

function sph(r, mat, x = 0, y = 0, z = 0, o = {}) {
  return place(new THREE.Mesh(new THREE.SphereGeometry(r, o.seg ?? 14, o.hseg ?? 10), mat), x, y, z, o);
}

// 车削精雕主炮管（热护套 + 抽烟装置凸鼓 + 炮口制退器，带后坐挂点 baseX）
function cadBarrel(len, r, x, y, z, matGun, matDark, matAccent = null) {
  const g = new THREE.Group();
  const pairs = [
    [r * 1.15, -len * 0.50],
    [r * 1.12, -len * 0.22],
    [r * 1.38, -len * 0.16], // 抽烟装置（Bore Evacuator）
    [r * 1.38,  len * 0.04],
    [r * 0.96,  len * 0.08],
    [r * 0.88,  len * 0.40],
    [r * 1.35,  len * 0.43], // 炮口制退器
    [r * 1.35,  len * 0.50],
    [r * 0.65,  len * 0.50],
  ];
  g.add(lathePart(pairs, matGun, { seg: 12, rz: -Math.PI / 2 }));
  g.add(cyl(r * 1.48, r * 1.48, len * 0.09, matDark, len * 0.46, 0, 0, { seg: 8, rz: -Math.PI / 2 }));
  if (matAccent) {
    g.add(box(len * 0.24, r * 0.55, r * 0.55, matAccent, len * 0.22, r * 0.95, 0, { noShadow: true }));
  }
  g.position.set(x, y, z);
  g.userData.baseX = x;
  return g;
}

// 重型越野车轮（轮胎面 + 金属轮毂 + 中心轴帽）
function cadWheel(r, w, x, z, matTire, matHub) {
  const g = new THREE.Group();
  g.add(cyl(r, r, w, matTire, 0, 0, 0, { seg: 12, rx: Math.PI / 2 }));
  g.add(cyl(r * 0.56, r * 0.56, w * 1.08, matHub, 0, 0, 0, { seg: 8, rx: Math.PI / 2 }));
  g.position.set(x, r, z);
  return g;
}

// ================= 1. 猎豹 II 主战坦克（cheetah）& 暴君双管重坦（tyrant） =================
export function buildCadTank(side, heavy = false) {
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.64, metal: 0.36 });
  const mDeep = pbr(p.deep, { rough: 0.68, metal: 0.34 });
  const mTrim = pbr(p.trim, { rough: 0.56, metal: 0.44 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.68 });
  const mGun = pbr(GUNMETAL, { rough: 0.34, metal: 0.80 });
  const mDark = pbr(DARK, { rough: 0.78, metal: 0.24, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 1.35, rough: 0.25, metal: 0.1, noWear: true });
  const mTail = pbr(p.redHex, { em: p.redHex, emi: 1.35, rough: 0.25, metal: 0.1, noWear: true });

  const g = new THREE.Group();
  const hullW = heavy ? 0.62 : 0.50;
  const trackZ = heavy ? 0.37 : 0.305;

  // 1) 斜切楔形复合成型主车体（作为首网格满足 UnitBatches 首材质 emissive 要求）
  const hullPts = heavy
    ? [[-0.56, 0.10], [0.46, 0.10], [0.60, 0.20], [0.54, 0.32], [0.22, 0.36], [-0.52, 0.35], [-0.58, 0.24]]
    : [[-0.52, 0.10], [0.44, 0.10], [0.58, 0.19], [0.48, 0.31], [0.16, 0.34], [-0.48, 0.33], [-0.54, 0.22]];
  g.add(bevelPlate(hullPts, hullW, mPaint, { bevel: 0.018 }));
  // 上车体深色复合盖甲 + 后部发动机散热格栅百叶
  g.add(bevelBox(0.74, 0.06, hullW * 0.84, mDeep, -0.06, 0.355, 0, { bevel: 0.01 }));
  for (let gi = 0; gi < 3; gi++) {
    g.add(box(0.065, 0.032, hullW * 0.66, mDark, -0.44 + gi * 0.095, 0.382, 0));
  }
  // 首上防滑斜装甲板 + 暴君首上反应装甲块
  g.add(bevelBox(0.24, 0.04, hullW * 0.72, heavy ? mSteel : mDeep, 0.36, 0.31, 0, { rz: -0.36, bevel: 0.008 }));
  if (heavy) {
    for (const ez of [-0.14, 0, 0.14]) {
      g.add(bevelBox(0.16, 0.045, 0.11, mDark, 0.37, 0.33, ez, { rz: -0.36, bevel: 0.005 }));
    }
  }
  for (const s of [-1, 1]) {
    // 履带包体 + 5 组金属负重轮毂 + 侧裙反应装甲块（ERA）
    const trkPts = [[-0.54, 0.03], [0.54, 0.03], [0.59, 0.17], [0.52, 0.24], [-0.52, 0.24], [-0.58, 0.16]];
    g.add(bevelPlate(trkPts, heavy ? 0.15 : 0.12, mDark, { z: s * trackZ, bevel: 0.012 }));
    for (let wi = 0; wi < 5; wi++) {
      const wx = -0.38 + wi * 0.19;
      g.add(cyl(0.056, 0.056, heavy ? 0.17 : 0.14, mSteel, wx, 0.095, s * trackZ, { seg: 8, rx: Math.PI / 2 }));
    }
    g.add(bevelBox(heavy ? 1.06 : 0.98, 0.13, 0.042, mPaint, 0, 0.24, s * (trackZ + (heavy ? 0.072 : 0.058)), { bevel: 0.009 }));
    g.add(bevelBox(0.84, 0.065, 0.032, heavy ? mSteel : mTrim, 0.02, 0.27, s * (trackZ + (heavy ? 0.086 : 0.068)), { bevel: 0.006 }));
    if (heavy) {
      // 暴君重坦外挂独立反应装甲砖块阵列（ERA）
      for (const ex of [-0.30, -0.06, 0.18, 0.40]) {
        g.add(bevelBox(0.16, 0.075, 0.028, mDeep, ex, 0.245, s * (trackZ + 0.105), { bevel: 0.005 }));
      }
    }
    // 前大灯与后部警示尾灯
    g.add(box(0.05, 0.035, 0.07, mGlow, 0.54, 0.24, s * (trackZ - 0.02), { noShadow: true }));
    g.add(box(0.03, 0.032, 0.07, mTail, -0.55, 0.25, s * (trackZ - 0.02), { noShadow: true }));
  }

  // 2) 独立旋转低矮楔形炮塔（复合成型侧颊 + 车长 RWS 遥控武器站 + 烟雾弹发射筒 + 周视光镜）
  const tur = new THREE.Group();
  tur.position.set(heavy ? -0.04 : -0.02, 0.37, 0);
  const turPts = heavy
    ? [[-0.38, 0.0], [0.24, 0.0], [0.36, 0.06], [0.28, 0.18], [-0.32, 0.19], [-0.41, 0.10]]
    : [[-0.33, 0.0], [0.22, 0.0], [0.34, 0.05], [0.23, 0.16], [-0.27, 0.17], [-0.36, 0.08]];
  tur.add(bevelPlate(turPts, heavy ? 0.48 : 0.38, mPaint, { bevel: 0.016 }));
  // 厚重斜切炮盾（Mantlet）+ 炮塔两侧楔形附加复合装甲颊 + 烟雾弹发射组
  tur.add(bevelBox(heavy ? 0.16 : 0.14, heavy ? 0.13 : 0.11, heavy ? 0.32 : 0.20, mSteel, heavy ? 0.28 : 0.26, 0.088, 0, { bevel: 0.009 }));
  for (const s of [-1, 1]) {
    const cheekZ = s * (heavy ? 0.255 : 0.205);
    tur.add(bevelBox(heavy ? 0.50 : 0.44, 0.11, 0.068, heavy ? mSteel : mDeep, -0.02, 0.09, cheekZ, { ry: s * -0.14, bevel: 0.008 }));
    tur.add(cyl(0.018, 0.018, 0.08, mGun, 0.16, 0.135, s * (heavy ? 0.24 : 0.19), { seg: 6, rz: -0.95, ry: s * 0.35 }));
  }
  // 炮塔尾舱（储物篮）+ 车长舱盖 + 周视激光观瞄仪 + RWS 遥控机枪
  tur.add(bevelBox(0.18, 0.11, heavy ? 0.40 : 0.32, mDeep, -0.35, 0.11, 0, { bevel: 0.008 }));
  tur.add(cyl(0.088, 0.098, 0.048, mSteel, -0.06, 0.195, -0.075, { seg: 10 }));
  tur.add(box(0.075, 0.058, 0.075, mGun, 0.08, 0.195, 0.085));
  tur.add(box(0.028, 0.028, 0.052, mGlow, 0.118, 0.20, 0.085, { noShadow: true }));
  // 车长遥控武器站（RWS）小枪管
  tur.add(cyl(0.012, 0.014, 0.20, mDark, 0.04, 0.235, -0.075, { seg: 6, rz: -Math.PI / 2 }));
  // 双通信鞭状天线
  tur.add(cyl(0.006, 0.008, 0.36, mDark, -0.31, 0.34, -0.15, { seg: 5 }));

  // 车削精雕主炮（暴君双联 125mm 加长重炮 / 猎豹单联热护套滑膛炮）
  const guns = heavy
    ? [cadBarrel(0.80, 0.040, 0.50, 0.09, -0.105, mGun, mDark), cadBarrel(0.80, 0.040, 0.50, 0.09, 0.105, mGun, mDark)]
    : [cadBarrel(0.78, 0.036, 0.50, 0.084, 0, mGun, mDark)];
  tur.add(...guns);
  tur.userData.barrels = guns;
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

// ================= 2. 猎手 6×6 防空突击车（hunter） =================
export function buildCadHunter(side) {
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.62, metal: 0.36 });
  const mDeep = pbr(p.deep, { rough: 0.66, metal: 0.34 });
  const mTrim = pbr(p.trim, { rough: 0.54, metal: 0.46 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.66 });
  const mDark = pbr(DARK, { rough: 0.82, metal: 0.18, noWear: true });
  const mGlass = pbr(p.glass, { rough: 0.14, metal: 0.82, em: p.accentHex, emi: 0.35, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.1, noWear: true });
  const mTip = pbr(p.amberHex, { em: p.amberHex, emi: 1.8, noWear: true });

  const g = new THREE.Group();
  // 楔形 6×6 防地雷反伏击装甲车身（首网格为 MeshStandardMaterial）
  const hullPts = [[-0.48, 0.11], [0.38, 0.11], [0.52, 0.19], [0.44, 0.33], [0.22, 0.37], [-0.46, 0.36], [-0.50, 0.24]];
  g.add(bevelPlate(hullPts, 0.42, mPaint, { bevel: 0.016 }));
  // 前倾斜装甲挡风玻璃 + 防撞牛栏 + 车顶装甲边护
  g.add(box(0.14, 0.07, 0.34, mGlass, 0.38, 0.30, 0, { rz: -0.52 }));
  g.add(bevelBox(0.56, 0.05, 0.36, mDeep, -0.10, 0.375, 0, { bevel: 0.008 }));
  g.add(box(0.05, 0.09, 0.42, mSteel, 0.52, 0.17, 0));
  for (const s of [-1, 1]) {
    g.add(box(0.04, 0.03, 0.07, mGlow, 0.50, 0.22, s * 0.15, { noShadow: true }));
    for (const wx of [-0.30, 0.0, 0.30]) g.add(cadWheel(0.105, 0.075, wx, s * 0.245, mDark, mSteel));
  }
  // 旋转防空导弹炮塔：双联四单元斜倾防空发射箱 + 顶部微雷达条 + 机炮
  const tur = new THREE.Group();
  tur.position.set(-0.08, 0.40, 0);
  tur.add(bevelBox(0.28, 0.11, 0.22, mSteel, 0, 0.055, 0, { bevel: 0.008 }));
  tur.add(box(0.05, 0.05, 0.28, mTrim, -0.02, 0.15, 0)); // 顶部追踪雷达横条
  tur.add(cyl(0.018, 0.022, 0.34, mDark, 0.24, 0.06, 0, { seg: 8, rz: -Math.PI / 2 }));
  for (const s of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(0.02, 0.10, s * 0.17);
    pod.rotation.z = 0.28;
    pod.add(bevelBox(0.32, 0.14, 0.11, mPaint, 0, 0, 0, { bevel: 0.008 }));
    pod.add(box(0.03, 0.10, 0.08, mTip, 0.165, 0, 0, { noShadow: true }));
    tur.add(pod);
  }
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

// ================= 3. 驮马重型采矿车（harvester） =================
export function buildCadHarvester(side) {
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.62, metal: 0.36 });
  const mDeep = pbr(p.deep, { rough: 0.66, metal: 0.34 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.66 });
  const mTrim = pbr(p.trim, { rough: 0.54, metal: 0.44 });
  const mDark = pbr(DARK, { rough: 0.80, metal: 0.22, noWear: true });
  const mChrome = pbr(CHROME, { rough: 0.22, metal: 0.88, noWear: true });
  const mGlass = pbr(p.glass, { rough: 0.12, metal: 0.85, em: p.amberHex, emi: 0.35, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.2, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.0, noWear: true });

  const g = new THREE.Group();
  // 重型矿卡下底盘
  g.add(bevelBox(1.06, 0.14, 0.54, mDeep, 0, 0.17, 0, { bevel: 0.014 }));
  // 前置斜切装甲驾驶室 + 宽视野发光挡风玻璃
  const cabPts = [[0.18, 0.22], [0.54, 0.22], [0.58, 0.30], [0.48, 0.44], [0.22, 0.45]];
  g.add(bevelPlate(cabPts, 0.48, mPaint, { bevel: 0.015 }));
  g.add(box(0.14, 0.10, 0.42, mGlass, 0.49, 0.36, 0, { rz: -0.45 }));
  g.add(box(0.06, 0.04, 0.44, mAmber, 0.55, 0.26, 0, { noShadow: true }));

  // 前部关节式旋转破碎矿铲 + 液压推杆 + 等离子采掘光头
  g.add(bevelBox(0.18, 0.13, 0.60, mSteel, 0.64, 0.12, 0, { bevel: 0.01 }));
  g.add(cyl(0.068, 0.068, 0.56, mDark, 0.72, 0.095, 0, { seg: 10, rx: Math.PI / 2 })); // 旋转破碎滚筒
  g.add(box(0.04, 0.04, 0.46, mGlow, 0.69, 0.18, 0, { noShadow: true }));
  for (const s of [-1, 1]) {
    g.add(pipeTube([[0.46, 0.22, s * 0.22], [0.62, 0.16, s * 0.25]], 0.022, mChrome));
    // 两侧镀铬双排气管
    g.add(cyl(0.026, 0.030, 0.38, mChrome, 0.20, 0.48, s * 0.25, { seg: 8 }));
    // 6 只巨型矿卡越野轮胎
    for (const wx of [-0.38, -0.04, 0.36]) g.add(cadWheel(0.125, 0.092, wx, s * 0.30, mDark, mSteel));
  }

  // 后部重型加强筋自卸矿斗（两侧倒角装甲护板 + 外肋）
  g.add(bevelBox(0.70, 0.20, 0.54, mSteel, -0.20, 0.34, 0, { bevel: 0.014 }));
  for (const s of [-1, 1]) {
    g.add(bevelBox(0.72, 0.06, 0.06, mTrim, -0.20, 0.46, s * 0.25, { bevel: 0.008 }));
  }
  // 满载高纯金晶矿簇（随 load 平滑显隐）
  const ore = new THREE.Group();
  ore.position.set(-0.20, 0.44, 0);
  ore.visible = false;
  ore.add(box(0.56, 0.08, 0.42, pbr(0x3a3228, { rough: 0.92, metal: 0.1, noWear: true }), 0, 0.02, 0));
  const mGoldA = pbr(0xf2c852, { rough: 0.2, metal: 0.78, em: 0xe8b030, emi: 0.75, noWear: true });
  const mGoldB = pbr(0xffe07a, { rough: 0.2, metal: 0.78, em: 0xffc842, emi: 0.85, noWear: true });
  for (const [ox, oz, h, rz, m] of [[0.14, 0.08, 0.20, 0.2, mGoldA], [-0.14, -0.06, 0.18, -0.25, mGoldB], [0, 0.02, 0.24, 0.08, mGoldB], [-0.04, 0.12, 0.15, 0.3, mGoldA]]) {
    ore.add(cyl(0.012, 0.065, h, m, ox, h * 0.5, oz, { seg: 6, rz }));
  }
  g.add(ore);
  g.userData.oreFill = ore;
  return g;
}

// ================= 4. 重型基地车 MCV（mcv） =================
export function buildCadMcv(side) {
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.62, metal: 0.36 });
  const mDeep = pbr(p.deep, { rough: 0.66, metal: 0.36 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.68 });
  const mTrim = pbr(p.trim, { rough: 0.54, metal: 0.44 });
  const mDark = pbr(DARK, { rough: 0.80, metal: 0.22, noWear: true });
  const mCrane = pbr(0xd8a234, { rough: 0.45, metal: 0.42 });
  const mGlass = pbr(p.glass, { rough: 0.12, metal: 0.85, em: p.accentHex, emi: 0.45, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.2, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.4, noWear: true });

  const g = new THREE.Group();
  g.add(bevelBox(1.28, 0.16, 0.62, mDeep, 0, 0.20, 0, { bevel: 0.016 }));
  // 前置全景指挥桥
  const bridgePts = [[0.24, 0.26], [0.64, 0.26], [0.68, 0.35], [0.56, 0.50], [0.26, 0.50]];
  g.add(bevelPlate(bridgePts, 0.54, mPaint, { bevel: 0.016 }));
  g.add(box(0.14, 0.10, 0.46, mGlass, 0.59, 0.41, 0, { rz: -0.45 }));
  // 背部折叠模块化建造厂舱体 + 黄色折叠吊臂 + 能源反应核
  g.add(bevelBox(0.84, 0.24, 0.56, mSteel, -0.20, 0.39, 0, { bevel: 0.014 }));
  g.add(bevelBox(0.70, 0.09, 0.44, mPaint, -0.22, 0.54, 0, { bevel: 0.01 }));
  g.add(bevelBox(0.68, 0.07, 0.09, mCrane, -0.18, 0.62, 0.14, { bevel: 0.008 }));
  g.add(cyl(0.09, 0.10, 0.14, mTrim, -0.18, 0.61, -0.11, { seg: 12 }));
  g.add(cyl(0.055, 0.055, 0.16, mGlow, -0.18, 0.62, -0.11, { seg: 10, noShadow: true }));
  for (const s of [-1, 1]) {
    g.add(box(0.68, 0.03, 0.03, mGlow, -0.20, 0.46, s * 0.295, { noShadow: true }));
    g.add(box(0.05, 0.04, 0.10, mAmber, 0.64, 0.29, s * 0.18, { noShadow: true }));
    for (const wx of [-0.46, -0.15, 0.16, 0.48]) g.add(cadWheel(0.135, 0.095, wx, s * 0.34, mDark, mSteel));
  }
  const beacon = sph(0.052, mAmber, -0.50, 0.65, 0, { seg: 10, noShadow: true });
  g.add(beacon);
  g.userData.bob = { obj: beacon, y: 0.65 };
  return g;
}

// ================= 5. 幻影光学隐身坦克（mirage） & 极光悬浮坦克（aurora） =================
export function buildCadMirage(side, treeMaker) {
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.60, metal: 0.38 });
  const mDeep = pbr(p.deep, { rough: 0.64, metal: 0.38 });
  const mTrim = pbr(p.trim, { rough: 0.54, metal: 0.48 });
  const mDark = pbr(DARK, { rough: 0.78, metal: 0.24, noWear: true });
  const mGlow = pbr(0x88f4ff, { em: 0x57ecff, emi: 2.4, noWear: true });

  const g = new THREE.Group();
  const tank = new THREE.Group();
  // PL-01 隐身多面削角棱体车体
  const hullPts = [[-0.46, 0.10], [0.42, 0.10], [0.54, 0.18], [0.42, 0.28], [-0.40, 0.29], [-0.48, 0.20]];
  tank.add(bevelPlate(hullPts, 0.46, mDeep, { bevel: 0.015 }));
  for (const s of [-1, 1]) {
    tank.add(bevelBox(0.92, 0.12, 0.10, mDark, 0, 0.12, s * 0.26, { bevel: 0.01 }));
    tank.add(bevelBox(0.86, 0.11, 0.045, mPaint, 0, 0.21, s * 0.30, { bevel: 0.008 }));
    tank.add(box(0.04, 0.025, 0.08, mGlow, 0.46, 0.21, s * 0.18, { noShadow: true }));
  }
  const tur = new THREE.Group();
  tur.position.set(0, 0.30, 0);
  const turPts = [[-0.26, 0], [0.22, 0], [0.28, 0.05], [0.16, 0.14], [-0.22, 0.14], [-0.30, 0.06]];
  tur.add(bevelPlate(turPts, 0.32, mTrim, { bevel: 0.012 }));
  // 光学热射折射炮管护罩 + 蓝宝石透镜发射头
  tur.add(cyl(0.045, 0.058, 0.44, mPaint, 0.26, 0.06, 0, { seg: 6, rz: -Math.PI / 2 }));
  tur.add(sph(0.058, mGlow, 0.49, 0.06, 0, { seg: 12, noShadow: true }));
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
  const p = eqPalette(side);
  const mPaint = pbr(p.paint, { rough: 0.58, metal: 0.42 });
  const mDeep = pbr(p.deep, { rough: 0.64, metal: 0.40 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.68 });
  const mTrim = pbr(p.trim, { rough: 0.52, metal: 0.48 });
  const mPadGlow = pbr(p.accentHex, { em: p.accentHex, emi: 1.45, noWear: true });
  const mPrism = pbr(p.accentHex, { em: p.accentHex, emi: 2.0, noWear: true });

  const g = new THREE.Group();
  const hullPts = [[-0.48, 0.16], [0.42, 0.16], [0.56, 0.20], [0.42, 0.29], [-0.42, 0.30]];
  g.add(bevelPlate(hullPts, 0.38, mPaint, { bevel: 0.015 }));
  for (const s of [-1, 1]) {
    // 两侧流线悬浮反重力推进浮筒 + 底部克制等离子气垫光带
    const podPts = [[-0.50, 0.10], [0.46, 0.10], [0.58, 0.15], [0.44, 0.23], [-0.46, 0.23]];
    g.add(bevelPlate(podPts, 0.15, mDeep, { z: s * 0.28, bevel: 0.014 }));
    g.add(box(0.76, 0.026, 0.10, mPadGlow, 0, 0.085, s * 0.28, { noShadow: true }));
    g.add(bevelBox(0.68, 0.04, 0.05, mTrim, 0, 0.25, s * 0.31, { bevel: 0.006 }));
  }
  const tur = new THREE.Group();
  tur.position.set(-0.02, 0.31, 0);
  tur.add(bevelBox(0.42, 0.11, 0.36, mSteel, 0, 0.055, 0, { bevel: 0.012 }));
  tur.add(bevelBox(0.28, 0.04, 0.24, mDeep, -0.02, 0.12, 0, { bevel: 0.006 }));
  tur.add(cyl(0.024, 0.032, 0.48, mSteel, 0.28, 0.08, 0, { seg: 8, rz: -Math.PI / 2 }));
  tur.add(cyl(0.016, 0.018, 0.46, mPadGlow, 0.30, 0.095, 0, { seg: 8, rz: -Math.PI / 2, noShadow: true }));
  const prism = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.135, 0), mPrism), 0, 0.22, 0, { noShadow: true });
  tur.add(prism);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = prism;
  return g;
}

// ================= 6. 幽灵涵道无人机（ghost）& 死神隐身察打无人机（reaper） =================
export function buildCadGhost(side) {
  const p = eqPalette(side);
  const mBody = pbr(p.carbon, { rough: 0.40, metal: 0.62 });
  const mPaint = pbr(p.paint, { rough: 0.38, metal: 0.56 });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.2, noWear: true });
  const mBlade = pbr(0x141a22, { alpha: 0.65, rough: 0.3, metal: 0.5, noWear: true });

  const g = new THREE.Group();
  g.add(bevelBox(0.32, 0.09, 0.24, mBody, 0, 0.02, 0, { bevel: 0.012 }));
  g.add(bevelBox(0.22, 0.05, 0.16, mPaint, 0.02, 0.075, 0, { bevel: 0.008 }));
  g.add(box(0.06, 0.035, 0.10, mGlow, 0.16, 0.02, 0, { noShadow: true }));
  g.add(sph(0.055, mBody, 0.10, -0.065, 0, { seg: 10 })); // 光电转塔
  const rotors = [];
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    g.add(box(0.22, 0.025, 0.038, mBody, dx * 0.17, 0.03, dz * 0.16, { ry: dx * dz * -0.78 }));
    // 涵道风扇圆环护罩 + 旋转双叶桨组 + 电机轴帽
    const duct = place(new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.018, 7, 16), mPaint), dx * 0.27, 0.055, dz * 0.26, { rx: Math.PI / 2 });
    const rg = new THREE.Group();
    rg.position.set(dx * 0.27, 0.062, dz * 0.26);
    rg.add(cyl(0.115, 0.115, 0.006, mBlade, 0, 0, 0, { seg: 12, noShadow: true }));
    rg.add(box(0.21, 0.010, 0.026, mBody, 0, 0.006, 0, { noShadow: true }));
    rg.add(box(0.026, 0.010, 0.21, mBody, 0, 0.006, 0, { noShadow: true }));
    rg.add(cyl(0.022, 0.026, 0.022, mGlow, 0, 0.010, 0, { seg: 8, noShadow: true }));
    rotors.push(rg);
    g.add(duct, rg);
  }
  g.userData.rotors = rotors;
  return g;
}

export function buildCadReaper(side) {
  const p = eqPalette(side);
  const mBody = pbr(0x7c8c9c, { rough: 0.38, metal: 0.58 });
  const mPaint = pbr(p.paint, { rough: 0.38, metal: 0.54 });
  const mDark = pbr(DARK, { rough: 0.55, metal: 0.45, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 1.7, noWear: true });
  const mRed = pbr(p.redHex, { em: p.redHex, emi: 1.35, noWear: true });

  const g = new THREE.Group();
  // 车削流线型隐身吸波灰察打无人机机身
  const fuse = [[0.005, -0.34], [0.052, -0.22], [0.068, 0.0], [0.064, 0.22], [0.042, 0.34], [0.005, 0.38]];
  g.add(lathePart(fuse, mBody, { seg: 16, rz: -Math.PI / 2 }));
  g.add(bevelBox(0.24, 0.058, 0.095, mPaint, 0.10, 0.058, 0, { bevel: 0.01 })); // 阵营涂装卫星通信整流罩
  // 展弦比优雅的后掠主翼 + 翼尖阵营识别涂装带 + V 尾
  const wingPts = [[0.08, 0], [0.0, 0.52], [-0.10, 0.52], [-0.08, 0], [-0.10, -0.52], [0.0, -0.52]];
  g.add(bevelPlate(wingPts, 0.022, mBody, { rx: Math.PI / 2, y: 0.015, bevel: 0.005 }));
  for (const s of [-1, 1]) {
    g.add(box(0.09, 0.028, 0.14, mPaint, -0.05, 0.020, s * 0.42)); // 翼尖阵营涂装识别带
    g.add(bevelBox(0.14, 0.018, 0.16, mPaint, -0.26, 0.07, s * 0.08, { rx: s * 0.65, rz: 0.25, bevel: 0.004 }));
    // 翼下双联地狱火空地导弹
    g.add(cyl(0.017, 0.017, 0.16, mDark, 0.02, -0.055, s * 0.22, { seg: 8, rz: -Math.PI / 2 }));
    g.add(cyl(0.004, 0.017, 0.045, mRed, 0.12, -0.055, s * 0.22, { seg: 8, rz: -Math.PI / 2 }));
  }
  g.add(cyl(0.036, 0.044, 0.06, mGlow, -0.34, 0, 0, { seg: 10, rz: -Math.PI / 2, noShadow: true })); // 尾部喷口微光
  // 尾部三叶推进螺旋桨（绕 X 轴高速旋转）
  const prop = new THREE.Group();
  prop.position.set(-0.37, 0, 0);
  prop.userData.spinAxis = 'x';
  for (let i = 0; i < 3; i++) {
    prop.add(box(0.010, 0.18, 0.022, mDark, 0, 0, 0, { rx: (i / 3) * Math.PI, noShadow: true }));
  }
  g.add(prop);
  g.userData.rotors = [prop];
  const turret = new THREE.Group();
  turret.position.set(0.22, -0.068, 0);
  turret.add(sph(0.048, mDark, 0, 0, 0, { seg: 10 }));
  turret.add(box(0.03, 0.025, 0.035, mGlow, 0.035, 0, 0, { noShadow: true }));
  g.add(turret);
  g.userData.turret = turret;
  return g;
}

// ================= 7. 基地核心建筑与防御炮塔 CAD 精雕升级 =================

export function buildCadYard(side, slab) {
  const p = eqPalette(side);
  const g = slab(3, 3, side);
  const mPaint = pbr(p.paint, { rough: 0.44, metal: 0.46 });
  const mDeep = pbr(p.deep, { rough: 0.50, metal: 0.48 });
  const mTrim = pbr(p.trim, { rough: 0.38, metal: 0.50 });
  const mSteel = pbr(p.steel, { rough: 0.44, metal: 0.64 });
  const mDark = pbr(DARK, { rough: 0.68, metal: 0.36, noWear: true });
  const mCrane = pbr(0xd8a234, { rough: 0.46, metal: 0.44 });
  const mGlass = pbr(p.glass, { rough: 0.12, metal: 0.85, em: p.accentHex, emi: 0.55, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.2, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.2, noWear: true });

  // 主堡垒双段斜角重装底座 + 东西装甲翼楼
  g.add(bevelBox(2.48, 0.56, 2.08, mDeep, 0, 0.36, -0.14, { bevel: 0.035 }));
  for (const s of [-1, 1]) {
    g.add(bevelBox(0.68, 0.72, 1.88, mPaint, s * 0.92, 0.48, -0.16, { bevel: 0.03 }));
    g.add(bevelBox(0.56, 0.14, 1.62, mTrim, s * 0.92, 0.88, -0.16, { bevel: 0.02 }));
    g.add(box(0.46, 0.045, 0.12, mGlow, s * 0.92, 0.97, 0.62, { noShadow: true }));
    // 外置弯曲工业冷却管线
    g.add(pipeTube([[s * 1.18, 0.25, -0.85], [s * 1.24, 0.58, -0.35], [s * 1.16, 0.80, 0.25]], 0.042, mSteel));
  }
  // 中央高耸指挥桥楼 + 全景发光舰桥窗 + 双屋顶冷却排风井
  g.add(bevelBox(1.24, 0.56, 0.96, mSteel, 0, 0.92, -0.44, { bevel: 0.028 }));
  g.add(bevelBox(1.16, 0.14, 0.90, mTrim, 0, 1.24, -0.44, { bevel: 0.02 }));
  g.add(box(0.96, 0.16, 0.08, mGlass, 0, 1.04, 0.04));
  g.add(box(1.06, 0.05, 0.06, mGlow, 0, 0.88, 0.04, { noShadow: true }));
  for (const x of [-0.34, 0.34]) {
    g.add(cyl(0.16, 0.18, 0.10, mDark, x, 1.32, -0.44, { seg: 12 }));
    g.add(cyl(0.11, 0.11, 0.12, mSteel, x, 1.33, -0.44, { seg: 10 }));
  }
  // 正面重型液压闸门拱框
  g.add(bevelBox(1.22, 0.56, 0.32, mSteel, 0, 0.36, 0.88, { bevel: 0.022 }));
  g.add(box(0.96, 0.44, 0.08, mDark, 0, 0.31, 1.02));
  g.add(box(1.02, 0.055, 0.09, mAmber, 0, 0.56, 1.02, { noShadow: true }));

  // 旋转桁架重型建造吊臂（主塔 + 格子桁臂 + 配重块 + 吊钩）
  const crane = new THREE.Group();
  crane.position.set(0.96, 0.24, 0.98);
  crane.add(cyl(0.075, 0.105, 1.22, mCrane, 0, 0.61, 0, { seg: 8 }));
  crane.add(bevelBox(1.56, 0.085, 0.095, mCrane, 0.56, 1.18, 0, { bevel: 0.01 }));
  crane.add(pipeTube([[0, 1.34, 0], [1.18, 1.20, 0]], 0.015, mDark)); // 斜拉钢索
  crane.add(bevelBox(0.28, 0.16, 0.18, mSteel, -0.28, 1.18, 0, { bevel: 0.012 }));
  crane.add(cyl(0.016, 0.016, 0.28, mDark, 1.12, 1.02, 0, { seg: 6 }));
  crane.add(bevelBox(0.13, 0.11, 0.12, mDark, 1.12, 0.86, 0, { bevel: 0.01 }));
  g.add(crane);
  // 顶部通信塔与闪烁航标灯
  g.add(cyl(0.016, 0.026, 0.62, mSteel, -0.96, 1.24, -0.92, { seg: 6 }));
  g.add(sph(0.05, mAmber, -0.96, 1.56, -0.92, { seg: 8, noShadow: true }));
  g.userData.spin = { obj: crane, speed: 0.18 };
  return g;
}

export function buildCadPower(side, slab) {
  const p = eqPalette(side);
  const g = slab(2, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.48 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.68 });
  const mCopper = pbr(COPPER, { rough: 0.30, metal: 0.82 });
  const mDark = pbr(DARK, { rough: 0.68, metal: 0.35, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.4, noWear: true });

  g.add(bevelBox(1.62, 0.34, 1.38, mDeep, 0, 0.25, 0.10, { bevel: 0.025 }));
  // 双联车削大型燃气涡轮发电机 + 铜线感应环 + 发光能源槽
  for (const z of [-0.14, 0.38]) {
    g.add(cyl(0.20, 0.22, 0.84, mSteel, -0.26, 0.50, z, { seg: 14, rz: Math.PI / 2 }));
    for (const x of [-0.46, -0.26, -0.06]) g.add(cyl(0.225, 0.225, 0.06, mCopper, x, 0.50, z, { seg: 14, rz: Math.PI / 2 }));
    g.add(box(0.62, 0.045, 0.06, mGlow, -0.26, 0.71, z, { noShadow: true }));
  }
  // 右侧变压配电室 + 双烟囱
  g.add(bevelBox(0.58, 0.48, 1.04, mPaint, 0.46, 0.44, 0.12, { bevel: 0.022 }));
  for (const x of [-0.38, 0.38]) {
    g.add(cyl(0.13, 0.17, 0.88, mSteel, x, 0.54, -0.52, { seg: 12 }));
    g.add(cyl(0.16, 0.16, 0.08, mDark, x, 0.98, -0.52, { seg: 12 }));
    g.add(cyl(0.155, 0.155, 0.05, mGlow, x, 0.78, -0.52, { seg: 12, noShadow: true }));
  }
  // 屋顶高速旋转涡轮排风扇
  const vent = new THREE.Group();
  vent.position.set(0.46, 0.72, 0.32);
  vent.add(cyl(0.16, 0.18, 0.08, mDark, 0, 0, 0, { seg: 12 }));
  for (let i = 0; i < 4; i++) {
    vent.add(box(0.26, 0.018, 0.055, mSteel, 0, 0.048, 0, { ry: (i / 4) * Math.PI }));
  }
  g.add(vent);
  g.userData.spin = { obj: vent, speed: 2.8 };
  g.userData.smokeStacks = [{ x: -0.38, y: 1.04, z: -0.52 }, { x: 0.38, y: 1.04, z: -0.52 }];
  return g;
}

export function buildCadNPower(side, slab) {
  const p = eqPalette(side);
  const g = slab(3, 3, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.50, metal: 0.48 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.66 });
  const mConc = pbr(0x9eaab5, { rough: 0.78, metal: 0.14 });
  const mCopper = pbr(COPPER, { rough: 0.30, metal: 0.84 });
  const mDark = pbr(DARK, { rough: 0.68, metal: 0.36, noWear: true });
  const mCore = pbr(0x58ffd2, { em: 0x4affc8, emi: 1.9, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 1.6, noWear: true });

  g.add(bevelBox(2.40, 0.42, 1.86, mDeep, 0, 0.29, 0.28, { bevel: 0.032 }));
  g.add(bevelBox(1.18, 0.44, 1.24, mPaint, 0.58, 0.56, 0.46, { bevel: 0.028 }));

  // 真·双曲面 28 段车削核电冷却塔（标志性细腰收口曲线 + 顶口切伦科夫青光）
  const towerPts = [
    [0.72, 0.0], [0.64, 0.24], [0.54, 0.52], [0.46, 0.80],
    [0.44, 1.02], [0.47, 1.22], [0.51, 1.34], [0.46, 1.34],
  ];
  g.add(lathePart(towerPts, mConc, { seg: 26, x: -0.58, y: 0.08, z: -0.52 }));
  g.add(cyl(0.56, 0.60, 0.08, mAmber, -0.58, 0.48, -0.52, { seg: 22, noShadow: true }));
  g.add(cyl(0.42, 0.42, 0.06, mCore, -0.58, 1.32, -0.52, { seg: 18, noShadow: true }));

  // 弯曲铜钢冷却管线连接反应堆穹顶与双曲冷却塔
  g.add(pipeTube([[0.18, 0.72, 0.22], [-0.08, 0.96, -0.10], [-0.42, 0.76, -0.34]], 0.068, mCopper));
  g.add(pipeTube([[0.12, 0.54, 0.44], [-0.18, 0.68, 0.14], [-0.48, 0.56, -0.22]], 0.056, mSteel));

  // 右侧聚变反应球核 + 反向旋转磁约束能量双环
  g.add(cyl(0.46, 0.52, 0.18, mDark, 0.58, 0.80, 0.48, { seg: 18 }));
  const coreGlow = sph(0.28, mCore, 0.58, 1.02, 0.48, { seg: 16, noShadow: true });
  const ring1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.036, 8, 24), new THREE.MeshBasicMaterial({ color: 0x58ffd2 })), 0.58, 1.02, 0.48, { rx: Math.PI / 2, noShadow: true });
  const ring2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.026, 8, 22), new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.85 })), 0.58, 1.02, 0.48, { noShadow: true });
  g.add(coreGlow, ring1, ring2);
  g.userData.spinRings = [ring1, ring2];
  g.userData.smokeStacks = [{ x: -0.58, y: 1.44, z: -0.52 }];
  return g;
}

export function buildCadRefinery(side, slab) {
  const p = eqPalette(side);
  const g = slab(3, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.44, metal: 0.46 });
  const mDeep = pbr(p.deep, { rough: 0.50, metal: 0.46 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.66 });
  const mCopper = pbr(COPPER, { rough: 0.32, metal: 0.78 });
  const mDark = pbr(DARK, { rough: 0.70, metal: 0.34, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.2, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 1.9, noWear: true });

  g.add(bevelBox(2.50, 0.30, 1.24, mDeep, 0, 0.22, 0.26, { bevel: 0.025 }));
  g.add(bevelBox(1.12, 0.46, 0.92, mPaint, 0.64, 0.46, 0.28, { bevel: 0.024 }));
  g.add(box(0.86, 0.05, 0.06, mGlow, 0.64, 0.58, 0.76, { noShadow: true }));

  // 三座车削穹顶精炼储矿罐 + 顶部输矿金属管桥
  const siloPts = [[0.25, 0], [0.26, 0.62], [0.22, 0.76], [0.10, 0.84], [0.005, 0.86]];
  for (const x of [-0.84, 0, 0.84]) {
    g.add(lathePart(siloPts, mSteel, { seg: 16, x, y: 0.08, z: -0.46 }));
    g.add(cyl(0.275, 0.275, 0.06, mAmber, x, 0.62, -0.46, { seg: 16, noShadow: true }));
  }
  g.add(pipeTube([[-0.84, 0.82, -0.46], [0, 0.88, -0.46], [0.84, 0.82, -0.46]], 0.048, mCopper));
  g.add(pipeTube([[-0.62, 0.62, 0.28], [-0.40, 0.76, -0.10], [0, 0.78, -0.44]], 0.052, mSteel));

  // 重型斜倾碎矿漏斗 + 深色粉碎口 + 钢架门框 + 熔炼炉橙红格栅
  const hopper = cyl(0.46, 0.22, 0.50, mCopper, -0.62, 0.56, 0.32, { seg: 8 });
  g.add(hopper);
  g.add(cyl(0.38, 0.38, 0.04, mDark, -0.62, 0.80, 0.32, { seg: 8 }));
  g.add(pipeTube([[-1.04, 0.34, 0.32], [-0.94, 0.88, 0.32], [-0.30, 0.88, 0.32], [-0.20, 0.34, 0.32]], 0.032, mSteel));
  g.add(box(0.56, 0.10, 0.08, mAmber, -0.62, 0.24, 0.78, { noShadow: true }));
  g.add(bevelBox(1.10, 0.08, 0.14, mDark, -0.62, 0.14, 0.82, { bevel: 0.01 }));
  const beacon = sph(0.055, pbr(p.redHex, { em: p.redHex, emi: 2.4, noWear: true }), 0, 1.02, -0.46, { seg: 8, noShadow: true });
  g.add(beacon);
  g.userData.bob = { obj: beacon, y: 1.02 };
  return g;
}

export function buildCadBarracks(side, slab) {
  const p = eqPalette(side);
  const g = slab(2, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.44, metal: 0.48 });
  const mDeep = pbr(p.deep, { rough: 0.50, metal: 0.46 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.64 });
  const mTrim = pbr(p.trim, { rough: 0.38, metal: 0.52 });
  const mDark = pbr(DARK, { rough: 0.72, metal: 0.32, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.1, noWear: true });

  // 加强拱形装甲兵营掩体（侧向扶壁肋拱 + 装甲防爆大门）
  const archPts = [[-0.78, 0.08], [0.78, 0.08], [0.74, 0.44], [0.54, 0.68], [-0.54, 0.68], [-0.74, 0.44]];
  g.add(bevelPlate(archPts, 1.24, mDeep, { z: -0.06, bevel: 0.03 }));
  for (const z of [-0.50, -0.06, 0.38]) {
    g.add(bevelPlate(archPts, 0.12, mPaint, { z, sx: 1.04, sy: 1.04, bevel: 0.015 }));
  }
  g.add(bevelBox(0.92, 0.11, 0.88, mSteel, 0, 0.74, -0.06, { bevel: 0.018 }));
  // 屋顶双联战术换气扇井 + 居中阵营顶梁
  g.add(bevelBox(0.24, 0.06, 0.76, mPaint, 0, 0.82, -0.06, { bevel: 0.01 }));
  for (const x of [-0.28, 0.28]) {
    g.add(cyl(0.12, 0.14, 0.07, mDark, x, 0.81, -0.06, { seg: 10 }));
    g.add(cyl(0.08, 0.08, 0.08, mTrim, x, 0.82, -0.06, { seg: 8 }));
  }
  // 前置装甲门楼 + 发光战术灯条 + 阵营旗杆
  g.add(bevelBox(0.86, 0.46, 0.32, mSteel, 0, 0.30, 0.62, { bevel: 0.02 }));
  g.add(box(0.44, 0.34, 0.08, mDark, 0, 0.25, 0.76));
  g.add(box(0.68, 0.045, 0.06, mGlow, 0, 0.50, 0.77, { noShadow: true }));
  g.add(cyl(0.024, 0.032, 0.88, mSteel, 0.62, 0.52, 0.56, { seg: 8 }));
  g.add(box(0.32, 0.17, 0.025, mGlow, 0.78, 0.84, 0.56, { noShadow: true }));
  return g;
}

export function buildCadFactory(side, slab) {
  const p = eqPalette(side);
  const g = slab(3, 3, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.48 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.66 });
  const mTrim = pbr(p.trim, { rough: 0.36, metal: 0.54 });
  const mDark = pbr(DARK, { rough: 0.70, metal: 0.34, noWear: true });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.2, noWear: true });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.0, noWear: true });

  // 宽体龙门装配机库 + 3 道重型钢拱屋肋
  g.add(bevelBox(2.50, 0.54, 1.98, mDeep, 0, 0.35, -0.10, { bevel: 0.034 }));
  for (const x of [-0.78, 0, 0.78]) {
    g.add(bevelBox(0.48, 0.36, 1.76, mSteel, x, 0.76, -0.10, { bevel: 0.025 }));
    g.add(bevelBox(0.36, 0.09, 1.56, mPaint, x, 0.96, -0.10, { bevel: 0.015 }));
  }
  // 两侧弯曲工业供油管与双排烟囱
  for (const s of [-1, 1]) {
    g.add(pipeTube([[s * 1.16, 0.24, 0.52], [s * 1.24, 0.62, -0.05], [s * 1.02, 0.88, -0.68]], 0.048, mSteel));
    g.add(cyl(0.11, 0.14, 0.62, mSteel, s * 0.96, 0.88, -0.82, { seg: 10 }));
    g.add(cyl(0.135, 0.135, 0.07, mDark, s * 0.96, 1.19, -0.82, { seg: 10 }));
  }
  // 宽敞出车闸口 + 顶部亮带
  g.add(bevelBox(2.14, 0.20, 0.28, mTrim, 0, 0.68, 0.88, { bevel: 0.02 }));
  g.add(box(1.12, 0.48, 0.08, mDark, 0, 0.30, 0.96));
  g.add(box(1.92, 0.05, 0.06, mGlow, 0, 0.74, 1.02, { noShadow: true }));
  g.add(box(1.16, 0.055, 0.07, mAmber, 0, 0.56, 0.98, { noShadow: true }));

  // 屋顶圆形全息投影环 + 悬浮旋转精雕全息坦克投影
  const padRing = place(new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.032, 8, 24), new THREE.MeshBasicMaterial({ color: p.accentHex })), 0, 1.04, -0.08, { rx: Math.PI / 2, noShadow: true });
  g.add(padRing);
  const holo = new THREE.Group();
  holo.position.set(0, 1.38, -0.08);
  const hMat = new THREE.MeshBasicMaterial({ color: p.accentHex, wireframe: true, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
  holo.add(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.46), hMat));
  const hTur = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.15, 0.30), hMat);
  hTur.position.set(-0.04, 0.15, 0);
  const hGun = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.58, 6), hMat);
  hGun.rotation.z = -Math.PI / 2; hGun.position.set(0.36, 0.16, 0);
  holo.add(hTur, hGun);
  g.add(holo);
  g.userData.spin = { obj: holo, speed: 0.95 };
  g.userData.smokeStacks = [{ x: -0.96, y: 1.24, z: -0.82 }, { x: 0.96, y: 1.24, z: -0.82 }];
  return g;
}

export function buildCadRadar(side, slab) {
  const p = eqPalette(side);
  const g = slab(2, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.48 });
  const mTrim = pbr(p.trim, { rough: 0.36, metal: 0.56 });
  const mSteel = pbr(p.steel, { rough: 0.40, metal: 0.68 });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.3, noWear: true });

  // 八角斜切通讯掩体 + 侧面机房散热模块
  g.add(cyl(0.68, 0.80, 0.42, mDeep, 0, 0.28, 0, { seg: 8 }));
  g.add(cyl(0.50, 0.62, 0.24, mPaint, 0, 0.58, 0, { seg: 8 }));
  g.add(cyl(0.65, 0.65, 0.05, mGlow, 0, 0.48, 0, { seg: 8, noShadow: true }));
  g.add(cyl(0.11, 0.16, 0.38, mSteel, 0, 0.82, 0, { seg: 10 }));

  // 水平旋转转台（挂接 renderer.js 全息雷达扫描光锥）+ 仰角 21° 车削抛物面凹面锅
  const spinHead = new THREE.Group();
  spinHead.position.set(0, 1.04, 0);
  const dish = new THREE.Group();
  const bowlPts = [[0.01, 0], [0.16, 0.03], [0.32, 0.11], [0.46, 0.24], [0.50, 0.26], [0.46, 0.19], [0.16, -0.02], [0.01, -0.04]];
  dish.add(lathePart(bowlPts, mTrim, { seg: 20, rz: -Math.PI / 2 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    dish.add(pipeTube([[0.18, Math.cos(a) * 0.36, Math.sin(a) * 0.36], [0.44, 0, 0]], 0.014, mSteel));
  }
  dish.add(sph(0.068, mGlow, 0.45, 0, 0, { seg: 10, noShadow: true }));
  dish.rotation.z = 0.36;
  spinHead.add(dish);
  g.add(spinHead);
  g.userData.spin = { obj: spinHead, speed: 1.35 };
  return g;
}

export function buildCadTesla(side, slab) {
  const p = eqPalette(side);
  const g = slab(1, 1, side);
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.50 });
  const mSteel = pbr(p.steel, { rough: 0.40, metal: 0.68 });
  const mCopper = pbr(COPPER, { rough: 0.26, metal: 0.86 });
  const mInsul = pbr(0x8a4838, { rough: 0.42, metal: 0.28 });
  const mOrb = pbr(0x88e8ff, { em: 0x62d8ff, emi: 2.9, noWear: true });

  g.add(cyl(0.36, 0.46, 0.24, mDeep, 0, 0.18, 0, { seg: 8 }));
  // 车削阶梯陶瓷绝缘主柱 + 三级粗铜电感线圈
  const mastPts = [[0.18, 0], [0.16, 0.18], [0.13, 0.22], [0.14, 0.42], [0.11, 0.46], [0.10, 0.68], [0.08, 0.74]];
  g.add(lathePart(mastPts, mInsul, { seg: 16, y: 0.24 }));
  for (let i = 0; i < 3; i++) {
    g.add(place(new THREE.Mesh(new THREE.TorusGeometry(0.24 - i * 0.045, 0.036, 10, 22), mCopper), 0, 0.40 + i * 0.18, 0, { rx: Math.PI / 2 }));
    const a = (i / 3) * Math.PI * 2 + 0.4;
    g.add(pipeTube([[Math.cos(a) * 0.34, 0.22, Math.sin(a) * 0.34], [Math.cos(a) * 0.26, 0.58, Math.sin(a) * 0.26], [Math.cos(a) * 0.14, 0.82, Math.sin(a) * 0.14]], 0.022, mSteel));
  }
  const orb = sph(0.19, mOrb, 0, 1.08, 0, { seg: 16, noShadow: true });
  const arcRing1 = place(new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.020, 6, 20), new THREE.MeshBasicMaterial({ color: 0x7ef7ff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.08, 0, { noShadow: true });
  const arcRing2 = place(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.016, 6, 18), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false })), 0, 1.08, 0, { rx: Math.PI / 2, noShadow: true });
  g.add(orb, arcRing1, arcRing2);
  g.userData.bob = { obj: orb, y: 1.08 };
  g.userData.orb = orb;
  g.userData.spinRings = [arcRing1, arcRing2];
  return g;
}

export function buildCadLaser(side, slab) {
  const p = eqPalette(side);
  const g = slab(1, 1, side);
  const mPaint = pbr(p.paint, { rough: 0.40, metal: 0.54 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.50 });
  const mSteel = pbr(p.steel, { rough: 0.38, metal: 0.70 });
  const mCopper = pbr(COPPER, { rough: 0.28, metal: 0.82 });
  const mCrystal = pbr(0x7df9ff, { em: 0x57ecff, emi: 2.6, noWear: true });

  g.add(cyl(0.38, 0.46, 0.24, mDeep, 0, 0.18, 0, { seg: 8 }));
  g.add(cyl(0.26, 0.34, 0.18, mPaint, 0, 0.36, 0, { seg: 8 }));
  // 三爪弧形高能聚焦托架 + 铜电容翼片
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    g.add(pipeTube([
      [Math.cos(a) * 0.34, 0.24, Math.sin(a) * 0.34],
      [Math.cos(a) * 0.28, 0.54, Math.sin(a) * 0.28],
      [Math.cos(a) * 0.18, 0.76, Math.sin(a) * 0.18],
    ], 0.032, mSteel));
    g.add(box(0.05, 0.16, 0.08, mCopper, Math.cos(a) * 0.30, 0.42, Math.sin(a) * 0.30, { ry: -a }));
  }
  const crystal = place(new THREE.Mesh(new THREE.OctahedronGeometry(0.20, 0), mCrystal), 0, 0.68, 0, { noShadow: true });
  g.add(crystal);
  g.userData.bob = { obj: crystal, y: 0.68 };
  return g;
}

export function buildCadSam(side, slab) {
  const p = eqPalette(side);
  const g = slab(1, 1, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.48 });
  const mTrim = pbr(p.trim, { rough: 0.38, metal: 0.56 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.68 });
  const mRed = pbr(p.redHex, { em: p.redHex, emi: 1.8, noWear: true });

  g.add(cyl(0.38, 0.46, 0.22, mDeep, 0, 0.17, 0, { seg: 8 }));
  g.add(cyl(0.28, 0.34, 0.16, mPaint, 0, 0.34, 0, { seg: 8 }));
  // 四联斜倾爱国者方管防空发射箱 + 弹头警示红尖
  for (const [dx, dz] of [[-0.15, -0.15], [-0.15, 0.15], [0.15, -0.15], [0.15, 0.15]]) {
    const pod = new THREE.Group();
    pod.position.set(dx, 0.52, dz);
    pod.rotation.x = dz * 1.1;
    pod.rotation.z = -dx * 1.1;
    pod.add(bevelBox(0.14, 0.52, 0.14, mTrim, 0, 0, 0, { bevel: 0.01 }));
    pod.add(cyl(0.02, 0.055, 0.10, mRed, 0, 0.29, 0, { seg: 8, noShadow: true }));
    g.add(pod);
  }
  const radar = new THREE.Group();
  radar.position.set(0, 0.74, 0);
  radar.add(cyl(0.028, 0.038, 0.12, mSteel, 0, 0, 0, { seg: 8 }));
  radar.add(bevelBox(0.36, 0.04, 0.11, mTrim, 0, 0.07, 0, { bevel: 0.006 }));
  g.add(radar);
  g.userData.spin = { obj: radar, speed: 2.0 };
  return g;
}

export function buildCadRailgun(side, slab) {
  const p = eqPalette(side);
  const g = slab(1, 1, side);
  const mPaint = pbr(p.paint, { rough: 0.40, metal: 0.54 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.50 });
  const mSteel = pbr(p.steel, { rough: 0.38, metal: 0.72 });
  const mCopper = pbr(COPPER, { rough: 0.28, metal: 0.85 });
  const mGlow = pbr(p.amberHex, { em: p.amberHex, emi: 2.5, noWear: true });

  g.add(cyl(0.40, 0.48, 0.24, mDeep, 0, 0.18, 0, { seg: 8 }));
  g.add(cyl(0.32, 0.36, 0.14, mSteel, 0, 0.34, 0, { seg: 10 }));
  const tur = new THREE.Group();
  tur.position.set(-0.08, 0.40, 0);
  tur.add(bevelBox(0.48, 0.22, 0.44, mPaint, -0.04, 0.12, 0, { bevel: 0.018 }));
  // 重型平行双轨电磁炮导轨 + 铜电磁加速段 + 轨心等离子光条
  for (const s of [-1, 1]) {
    tur.add(bevelBox(0.92, 0.085, 0.075, mSteel, 0.40, 0.18, s * 0.095, { rz: 0.16, bevel: 0.009 }));
    tur.add(box(0.54, 0.095, 0.04, mCopper, 0.32, 0.17, s * 0.13, { rz: 0.16 }));
  }
  tur.add(box(0.76, 0.042, 0.065, mGlow, 0.42, 0.18, 0, { rz: 0.16, noShadow: true }));
  // 侧面火控光学传感器舱
  tur.add(bevelBox(0.18, 0.10, 0.10, mDeep, 0.06, 0.26, 0.16, { bevel: 0.008 }));
  tur.add(box(0.03, 0.055, 0.06, mGlow, 0.15, 0.26, 0.16, { noShadow: true }));
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

export function buildCadRepair(side, slab) {
  const p = eqPalette(side);
  const g = slab(2, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.42, metal: 0.50 });
  const mDeep = pbr(p.deep, { rough: 0.48, metal: 0.48 });
  const mSteel = pbr(p.steel, { rough: 0.40, metal: 0.68 });
  const mAmber = pbr(p.amberHex, { em: p.amberHex, emi: 2.0, noWear: true });
  const mGlow = pbr(0x7df9ff, { em: 0x57ecff, emi: 2.6, noWear: true });

  // 四角重型龙门柱 + 顶部斜切装甲桁架天车梁
  for (const [px, pz] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]]) {
    g.add(bevelBox(0.24, 0.68, 0.24, mSteel, px, 0.40, pz, { bevel: 0.016 }));
    g.add(box(0.26, 0.055, 0.26, mAmber, px, 0.62, pz, { noShadow: true }));
  }
  for (const pz of [-0.76, 0.76]) {
    g.add(bevelBox(1.86, 0.14, 0.20, mDeep, 0, 0.76, pz, { bevel: 0.014 }));
    g.add(bevelBox(1.66, 0.06, 0.14, mPaint, 0, 0.85, pz, { bevel: 0.008 }));
  }
  for (const px of [-0.76, 0.76]) {
    g.add(bevelBox(0.18, 0.12, 1.66, mSteel, px, 0.75, 0, { bevel: 0.012 }));
  }
  // 中央旋转维修悬臂与等离子焊接头
  const arm = new THREE.Group();
  arm.position.set(0, 0.78, 0);
  arm.add(bevelBox(1.56, 0.09, 0.16, mSteel, 0, 0.04, 0, { bevel: 0.01 }));
  arm.add(cyl(0.08, 0.11, 0.22, mPaint, 0, 0.14, 0, { seg: 10 }));
  const head = new THREE.Group();
  head.add(bevelBox(0.20, 0.12, 0.20, mDeep, 0, -0.09, 0, { bevel: 0.01 }));
  head.add(cyl(0.048, 0.036, 0.11, mGlow, 0, -0.19, 0, { seg: 10, noShadow: true }));
  arm.add(head);
  g.add(arm);
  g.userData.spin = { obj: arm, speed: 0.65 };
  g.userData.bob = { obj: head, y: 0 };
  return g;
}

export function buildCadOutpost(side, slab) {
  const p = eqPalette(side);
  const g = slab(2, 2, side);
  const mPaint = pbr(p.paint, { rough: 0.44, metal: 0.48 });
  const mDeep = pbr(p.deep, { rough: 0.50, metal: 0.46 });
  const mSteel = pbr(p.steel, { rough: 0.42, metal: 0.66 });
  const mTrim = pbr(p.trim, { rough: 0.38, metal: 0.54 });
  const mCopper = pbr(COPPER, { rough: 0.30, metal: 0.82 });
  const mGlow = pbr(p.accentHex, { em: p.accentHex, emi: 2.2, noWear: true });

  // 前线补给站：重装掩体舱 + 双卧式能源储罐 + 瞭望通讯塔
  g.add(bevelBox(1.56, 0.30, 1.24, mDeep, 0, 0.22, 0.16, { bevel: 0.024 }));
  g.add(bevelBox(0.92, 0.38, 0.96, mPaint, 0.28, 0.48, 0.18, { bevel: 0.022 }));
  g.add(bevelBox(0.76, 0.10, 0.78, mTrim, 0.28, 0.71, 0.18, { bevel: 0.015 }));
  g.add(box(0.68, 0.045, 0.05, mGlow, 0.28, 0.56, 0.68, { noShadow: true }));
  for (const x of [-0.48, -0.16]) {
    g.add(cyl(0.15, 0.15, 0.72, mCopper, x, 0.46, 0.24, { seg: 12, rx: Math.PI / 2 }));
  }
  // 左后高耸瞭望通讯塔 + 顶部发光信标环
  g.add(bevelBox(0.46, 0.96, 0.46, mSteel, -0.54, 0.58, -0.48, { bevel: 0.02 }));
  g.add(bevelBox(0.54, 0.20, 0.54, mTrim, -0.54, 1.12, -0.48, { bevel: 0.016 }));
  g.add(box(0.58, 0.055, 0.58, mGlow, -0.54, 1.12, -0.48, { noShadow: true }));
  g.add(cyl(0.016, 0.024, 0.56, mSteel, 0.66, 0.94, -0.50, { seg: 6 }));
  return g;
}
