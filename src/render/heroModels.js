// 次时代英雄级 3D 军事模型库：高对比装甲轮廓、变形机构、能量护盾穹顶、蜂群无人机与发光反应核心
// 所有模型统一规范：原点为中心、y=0 落地（空中单位按中心悬停）、车头朝 +X、1 单位 = 1 瓦片

import * as THREE from '../../vendor/three.module.min.js';
import { Shell } from './falcon.js';
import { armorPbr, hazard } from './textures.js';
import { PAINT_HEX } from '../sim/roster.js';

const DARK = 0x1a1f26;
const METAL = 0x3b4450;

function heroPalette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  const accentHex = isP ? 0x38e8ff : isE ? 0xff4c29 : (PAINT_HEX[side] ?? 0xffd268);
  return {
    paint: isP ? 0x1678e2 : isE ? 0xc92c22 : (PAINT_HEX[side] ?? 0xb89c54),
    trim: isP ? 0xdbe9f2 : isE ? 0xf2a25c : 0xe4d9b5,
    deep: isP ? 0x264463 : isE ? 0x5c2220 : 0x465260,
    steel: 0x5a6d82,
    carbon: 0x151e29,
    ink: 0x0e1824,
    accentHex,
    light: new THREE.Color(accentHex).multiplyScalar(2.8),
    amber: new THREE.Color(0xff9c38).multiplyScalar(2.4),
    hotRed: new THREE.Color(0xff3824).multiplyScalar(2.6),
  };
}

function pbrMat(color, o = {}) {
  const useWear = !o.em && !o.map && !o.noWear && (o.metal ?? 0.35) >= 0.15;
  const armor = useWear ? armorPbr() : null;
  return new THREE.MeshStandardMaterial({
    color: o.map ? 0xffffff : color,
    map: o.map ?? null,
    normalMap: armor?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughnessMap: armor?.roughnessMap ?? null,
    roughness: o.rough ?? (armor ? 0.72 : 0.45),
    metalness: o.metal ?? (armor ? 0.48 : 0.35),
    emissive: o.em ?? 0x000000,
    emissiveIntensity: o.emi ?? 1,
    transparent: o.alpha !== undefined,
    opacity: o.alpha ?? 1,
    envMapIntensity: 0.95,
  });
}

function mesh(geo, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, o.basic
    ? new THREE.MeshBasicMaterial({
        color, transparent: o.alpha !== undefined, opacity: o.alpha ?? 1,
        side: o.side ?? THREE.FrontSide, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: o.depthWrite ?? true, wireframe: !!o.wire,
      })
    : pbrMat(color, o));
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = !o.basic && !o.noShadow;
  m.receiveShadow = !o.basic;
  return m;
}

// 基洛夫标志性鲨鱼嘴+凶眼机首纹理（Canvas 程序绘制，离线零依赖）
let _sharkTex = null;
function sharkMouthTexture() {
  if (_sharkTex) return _sharkTex;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#3a424d';
  c.fillRect(0, 0, 256, 128);
  // 装甲拼接线
  c.strokeStyle = '#20262e'; c.lineWidth = 3;
  for (let x = 32; x < 256; x += 48) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 128); c.stroke(); }
  // 血红鲨鱼大口 + 锯齿白牙
  c.fillStyle = '#b91c1c';
  c.beginPath();
  c.moveTo(28, 72); c.quadraticCurveTo(128, 54, 228, 72);
  c.quadraticCurveTo(128, 122, 28, 72); c.fill();
  c.fillStyle = '#f8fafc';
  for (let i = 0; i < 8; i++) {
    const x = 44 + i * 22;
    c.beginPath(); c.moveTo(x, 68); c.lineTo(x + 9, 89); c.lineTo(x + 18, 68); c.fill();
    c.beginPath(); c.moveTo(x + 4, 102); c.lineTo(x + 11, 86); c.lineTo(x + 18, 102); c.fill();
  }
  // 怒目金红战斗眼
  for (const sx of [78, 178]) {
    c.fillStyle = '#ffdf4d';
    c.beginPath(); c.ellipse(sx, 40, 20, 10, sx < 128 ? 0.25 : -0.25, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111';
    c.beginPath(); c.arc(sx, 40, 5.5, 0, Math.PI * 2); c.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharkTex = tex;
  return tex;
}

export function isHeroSharedTexture(tex) {
  return !!tex && tex === _sharkTex;
}

// ================= 1. 泰坦重型机甲（高耸重装双足突击机甲 + 双联电磁轨道炮 + 3D 能量护盾穹顶） =================
export function buildHeroTitan(side) {
  const { paint, trim, deep, steel, carbon, ink, accentHex, light, amber } = heroPalette(side);
  const g = new THREE.Group();

  // 双足反关节重装机械腿（抬高至 ~1.55 格气场，压倒普通主战坦克）
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(-0.04, 0.92, s * 0.34);
    const thigh = new Shell(), tlit = new Shell();
    thigh.panel(carbon, [[-.11, -.02, 0, .13, .11], [.14, -.02, 0, .13, .11]]);
    thigh.panel(deep, [[-.12, -.24, 0, .2, .13], [.16, -.22, 0, .2, .13]]);
    thigh.panel(paint, [[-.09, -.16, s * .03, .11, .14], [.16, -.12, s * .03, .1, .14]]);
    thigh.panel(trim, [[.08, -.28, 0, .08, .12], [.18, -.24, 0, .06, .11]]); // 护膝斜甲
    tlit.panel(light, [[.14, -.15, s * .06, .035, .025], [.18, -.15, s * .06, .035, .025]]);
    hip.add(thigh.mesh(), tlit.mesh(true));

    const knee = new THREE.Group();
    knee.position.set(0.05, -0.45, 0);
    const shin = new Shell();
    shin.panel(steel, [[-.09, .02, 0, .09, .1], [.12, .02, 0, .09, .1]]);
    shin.panel(carbon, [[-.12, -.22, 0, .22, .11], [.11, -.22, 0, .22, .11]]);
    shin.panel(paint, [[-.06, -.2, s * .03, .14, .12], [.13, -.18, s * .03, .14, .12]]);
    // 宽体三趾机械稳定足
    shin.panel(DARK, [[-.22, -.44, 0, .055, .17], [.26, -.44, 0, .055, .18]]);
    shin.panel(steel, [[.12, -.41, -.1, .04, .055], [.29, -.44, -.11, .03, .045]]);
    shin.panel(steel, [[.12, -.41, .1, .04, .055], [.29, -.44, .11, .03, .045]]);
    knee.add(shin.mesh());
    hip.add(knee);
    g.add(hip);
    legs.push({ hip, knee });
  }
  g.userData.legs = legs;

  // 腰部液压转盘
  g.add(mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 10), carbon, -0.02, 0.96, 0));
  g.add(mesh(new THREE.TorusGeometry(0.27, 0.032, 6, 16), accentHex, -0.02, 0.96, 0, { rx: Math.PI / 2, basic: true }));

  // 装甲躯干 + 高达式肩翼护盾 + V 字指挥天线 + 电磁轨道炮臂
  const tur = new THREE.Group();
  tur.position.set(0, 1.12, 0);
  const torso = new Shell(), tlit = new Shell();
  torso.panel(ink, [[-.38, .08, 0, .22, .32], [.3, .1, 0, .25, .34], [.44, .06, 0, .15, .24]]);
  torso.panel(paint, [[-.34, .24, 0, .18, .35], [.26, .26, 0, .2, .34], [.42, .16, 0, .12, .23]]);
  torso.panel(trim, [[-.28, .4, 0, .05, .28], [.22, .4, 0, .05, .26]]);
  // 头部装甲与发光全景目镜
  torso.panel(carbon, [[-.12, .48, 0, .11, .14], [.14, .48, 0, .11, .14], [.22, .46, 0, .06, .1]]);
  torso.panel(trim, [[-.08, .56, 0, .045, .12], [.12, .55, 0, .04, .11]]);
  tlit.panel(light, [[.14, .48, 0, .035, .13], [.23, .47, 0, .025, .1]]);
  // 胸口能量反应核心框
  tlit.panel(light, [[.34, .19, 0, .075, .12], [.45, .17, 0, .06, .1]]);
  // 双翼巨型肩甲 + 肩载火箭巢 + 背后双跃迁推进器
  for (const s of [-1, 1]) {
    torso.panel(paint, [[-.28, .38, s * .42, .14, .14], [.12, .44, s * .44, .16, .15], [.24, .32, s * .4, .09, .11]]);
    torso.panel(trim, [[-.24, .52, s * .45, .04, .13], [.16, .56, s * .47, .04, .13]]);
    tlit.panel(light, [[.06, .48, s * .54, .025, .03], [.22, .38, s * .5, .022, .028]]);
    // 肩部 6 联装微型导弹巢
    torso.panel(steel, [[-.32, .56, s * .34, .09, .1], [-.02, .58, s * .34, .09, .1]]);
    tlit.panel(amber, [[-.01, .58, s * .34, .06, .07], [.03, .58, s * .34, .05, .06]]);
    // 背后双跃迁喷口
    torso.panel(carbon, [[-.52, .22, s * .18, .12, .11], [-.32, .28, s * .18, .14, .12]]);
    tlit.panel(light, [[-.56, .2, s * .18, .085, .075], [-.5, .21, s * .18, .085, .075]]);
  }
  tur.add(torso.mesh(), tlit.mesh(true));

  // 头顶 V 字指挥天线翼
  for (const s of [-1, 1]) {
    const fin = mesh(new THREE.BoxGeometry(0.03, 0.28, 0.04), trim, 0.14, 0.64, s * 0.11, { rx: s * 0.55, rz: -0.35 });
    tur.add(fin);
  }

  // 双臂重型双导轨电磁轨道炮（带发光电磁加速线圈）
  const barrels = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.32, 0.08, s * 0.44);
    arm.userData.baseX = 0.32;
    arm.add(mesh(new THREE.BoxGeometry(0.42, 0.16, 0.18), steel, -0.06, 0, 0));
    arm.add(mesh(new THREE.BoxGeometry(0.86, 0.045, 0.05), carbon, 0.44, 0.05, 0));
    arm.add(mesh(new THREE.BoxGeometry(0.86, 0.045, 0.05), carbon, 0.44, -0.05, 0));
    // 发光电磁加速导轨核心与 3 道磁环
    arm.add(mesh(new THREE.BoxGeometry(0.76, 0.032, 0.032), accentHex, 0.42, 0, 0, { basic: true }));
    for (const rx of [0.22, 0.44, 0.66]) {
      arm.add(mesh(new THREE.BoxGeometry(0.04, 0.14, 0.12), trim, rx, 0, 0));
    }
    tur.add(arm);
    barrels.push(arm);
  }
  tur.userData.barrels = barrels;

  // 胸口旋转能量核心八面体
  const core = mesh(new THREE.OctahedronGeometry(0.14), accentHex, 0.36, 0.18, 0, { em: accentHex, emi: 2.6 });
  tur.add(core);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;

  // 真实 3D 偏导能量护盾穹顶（由 renderer 随 titan.shield > 0 动态显隐与脉冲）
  const shieldDome = new THREE.Group();
  shieldDome.position.set(0, 0.92, 0);
  const domeShell = mesh(new THREE.IcosahedronGeometry(1.12, 1), 0x4ef0ff, 0, 0, 0, {
    basic: true, alpha: 0.11, add: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const domeWire = mesh(new THREE.IcosahedronGeometry(1.13, 1), 0x7ef8ff, 0, 0, 0, {
    basic: true, alpha: 0.34, add: true, depthWrite: false, wire: true,
  });
  shieldDome.add(domeShell, domeWire);
  shieldDome.userData = { domeShell, domeWire };
  g.add(shieldDome);
  g.userData.shieldDome = shieldDome;

  return g;
}

// ================= 2. 天启突击坦克（四履带巨兽重坦 + 破城撞角铲 + 双联巨炮 + 核融推进器） =================
export function buildHeroApoc(side) {
  const { paint, trim, deep, steel, carbon, ink, light, amber, hotRed } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();

  // 中央超厚重斜甲主车体
  hull.panel(ink, [[-.72, .22, 0, .17, .4], [.52, .22, 0, .17, .42], [.76, .24, 0, .09, .34]]);
  hull.panel(deep, [[-.68, .36, 0, .12, .48], [.46, .36, 0, .14, .46], [.78, .28, 0, .07, .32]]);
  hull.panel(paint, [[-.56, .46, 0, .065, .38], [.38, .45, 0, .065, .36]]);

  // 四履带独立装甲荚（标志性猛犸/天启四履带轮廓！）
  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-1, 1]) {
      const z = sz * 0.52;
      hull.panel(DARK, [[sx - .3, .14, z, .07, .12], [sx - .22, .15, z, .14, .14], [sx + .22, .15, z, .14, .14], [sx + .31, .18, z, .07, .11]]);
      hull.panel(steel, [[sx - .29, .29, z, .08, .14], [sx + .29, .29, z, .08, .14]]);
      hull.panel(paint, [[sx - .22, .34, z, .055, .135], [sx + .22, .34, z, .055, .135]]);
      if (sx > 0) lights.panel(light, [[sx + .24, .32, z, .035, .07], [sx + .32, .28, z, .02, .05]]);
    }
  }
  // 车尾双核融反应推进器（超载冲锋时炽热喷焰）
  for (const s of [-1, 1]) {
    hull.panel(carbon, [[-.86, .32, s * .24, .12, .14], [-.66, .34, s * .24, .14, .15]]);
    lights.panel(hotRed, [[-.9, .32, s * .24, .09, .1], [-.82, .32, s * .24, .09, .1]]);
  }
  g.add(hull.mesh(), lights.mesh(true));

  // 车首锯齿破城撞角铲（Hazard 警示条 + 5 枚钢刺）
  g.add(mesh(new THREE.BoxGeometry(0.18, 0.24, 1.18), carbon, 0.84, 0.19, 0, { rz: 0.25 }));
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.12, 1.16), 0xffffff, 0.91, 0.24, 0, { map: hazard(), rz: 0.25 }));
  for (let i = -2; i <= 2; i++) {
    g.add(mesh(new THREE.ConeGeometry(0.065, 0.26, 4), trim, 0.98, 0.12, i * 0.24, { rz: -Math.PI / 2 }));
  }

  // 超重型棱角堡垒炮塔 + 180mm 双联重炮 + 双肩垂直防空导弹发射箱
  const tur = new THREE.Group();
  tur.position.set(-0.08, 0.54, 0);
  const crown = new Shell(), tlit = new Shell();
  crown.panel(ink, [[-.48, .05, 0, .1, .34], [.34, .05, 0, .095, .31]]);
  crown.panel(paint, [[-.44, .16, 0, .13, .32], [.28, .15, 0, .12, .29], [.4, .09, 0, .07, .2]]);
  crown.panel(trim, [[-.32, .29, 0, .035, .24], [.18, .26, 0, .03, .2]]);
  tlit.panel(light, [[-.34, .19, 0, .035, .33], [.2, .18, 0, .035, .3]]);
  for (const s of [-1, 1]) {
    crown.panel(steel, [[-.44, .24, s * .34, .11, .11], [-.06, .28, s * .34, .11, .11]]);
    tlit.panel(amber, [[-.05, .28, s * .34, .08, .08], [-.01, .28, s * .34, .07, .07]]);
  }
  tur.add(crown.mesh(), tlit.mesh(true));

  const barrels = [];
  for (const s of [-1, 1]) {
    const gun = new THREE.Group();
    gun.position.set(0.42, 0.1, s * 0.14);
    gun.userData.baseX = 0.42;
    gun.add(mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.96, 10), METAL, 0.24, 0, 0, { rz: -Math.PI / 2 }));
    gun.add(mesh(new THREE.BoxGeometry(0.18, 0.12, 0.12), carbon, 0.68, 0, 0)); // 重型炮口制退器
    gun.add(mesh(new THREE.BoxGeometry(0.45, 0.025, 0.025), 0xff5a36, 0.3, 0.055, 0, { basic: true }));
    tur.add(gun);
    barrels.push(gun);
  }
  tur.userData.barrels = barrels;
  g.add(tur);
  g.userData.turret = tur;

  // 超载冲锋火焰护盾（仅 u.juggernaut > 0 时点亮）
  const overdriveFx = new THREE.Group();
  for (const s of [-1, 1]) {
    const flame = mesh(new THREE.ConeGeometry(0.18, 0.95, 8), 0xff4820, -1.28, 0.32, s * 0.24, {
      rz: Math.PI / 2, basic: true, alpha: 0.85, add: true, depthWrite: false,
    });
    overdriveFx.add(flame);
  }
  const ramGlow = mesh(new THREE.TorusGeometry(0.88, 0.06, 6, 24), 0xff5522, 0.1, 0.22, 0, {
    rx: Math.PI / 2, basic: true, alpha: 0.72, add: true, depthWrite: false,
  });
  overdriveFx.add(ramGlow);
  overdriveFx.visible = false;
  g.add(overdriveFx);
  g.userData.overdriveFx = overdriveFx;

  return g;
}

// ================= 3. 基洛夫重型飞艇（鲨鱼嘴重装飞艇 + 巨型螺旋桨引擎舱 + 装甲投弹吊舱） =================
export function buildHeroKirov(side) {
  const { paint, trim, deep, steel, carbon, ink, light, amber, hotRed } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();

  // 放大 1.35x 重型飞艇气囊（分段钢骨肋甲 + 暗红/阵营脊背）
  hull.panel(steel, [[-1.78, 0, 0, .2, .18], [-1.15, .04, 0, .58, .54], [.22, .05, 0, .68, .64], [1.28, .02, 0, .5, .48], [1.82, 0, 0, .14, .14]]);
  hull.panel(paint, [[-1.05, .52, 0, .18, .44], [.28, .6, 0, .2, .48], [1.22, .4, 0, .14, .36]]);
  // 外部重型加强钢肋环
  for (const rx of [-0.75, -0.1, 0.55]) {
    hull.panel(carbon, [[rx - .06, .04, 0, .69, .65], [rx + .06, .04, 0, .69, .65]]);
  }
  // 巨大十字装甲尾翼
  hull.panel(paint, [[-1.72, .56, 0, .38, .055], [-1.12, .5, 0, .24, .06]]);
  hull.panel(carbon, [[-1.7, -.42, 0, .26, .055], [-1.18, -.36, 0, .18, .06]]);
  for (const s of [-1, 1]) {
    hull.panel(paint, [[-1.72, .06, s * .62, .055, .36], [-1.12, .06, s * .56, .065, .28]]);
    lights.panel(hotRed, [[-1.02, .12, s * .64, .045, .055], [1.14, .12, s * .58, .045, .055]]);
  }
  // 底部重装甲投弹指挥吊舱 + 炽热炉火视窗
  hull.panel(ink, [[-.44, -.72, 0, .17, .2], [.62, -.72, 0, .17, .2], [.8, -.68, 0, .11, .15]]);
  hull.panel(paint, [[-.32, -.62, 0, .09, .22], [.54, -.62, 0, .09, .22]]);
  lights.panel(amber, [[-.26, -.7, 0, .055, .21], [.56, -.7, 0, .055, .21]]);
  lights.panel(hotRed, [[.05, -.86, 0, .035, .14], [.35, -.86, 0, .035, .14]]); // 弹舱红光
  g.add(hull.mesh(), lights.mesh(true));

  // 标志性鲨鱼嘴+凶眼机首涂装锥体
  const nose = mesh(new THREE.CylinderGeometry(0.18, 0.52, 0.72, 16, 1, true), 0xffffff, 1.38, 0.02, 0, {
    map: sharkMouthTexture(), rz: -Math.PI / 2, rough: 0.55, metal: 0.3,
  });
  g.add(nose);

  // 双侧巨型吊挂涡桨引擎舱 + 发光喷焰 + 旋转螺旋桨盘
  const rotors = [];
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.12, 0.08, 0.42), carbon, -0.78, -0.26, s * 0.58));
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.58, 12), deep, -0.78, -0.28, s * 0.84, { rz: -Math.PI / 2 }));
    g.add(mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 18), trim, -1.08, -0.28, s * 0.84, { ry: Math.PI / 2 }));
    const prop = new THREE.Group();
    prop.position.set(-1.1, -0.28, s * 0.84);
    prop.userData.spinAxis = 'x';
    for (let i = 0; i < 3; i++) {
      const blade = mesh(new THREE.BoxGeometry(0.02, 0.72, 0.09), 0xd8a642, 0, 0, 0, { rx: (i / 3) * Math.PI });
      prop.add(blade);
    }
    prop.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.015, 16), 0x1a1e24, 0, 0, 0, { rz: -Math.PI / 2, basic: true, alpha: 0.35 }));
    g.add(prop);
    rotors.push(prop);
    // 引擎尾焰
    g.add(mesh(new THREE.ConeGeometry(0.12, 0.55, 8), 0xff6b2b, -1.36, -0.28, s * 0.84, {
      rz: Math.PI / 2, basic: true, alpha: 0.65, add: true, depthWrite: false,
    }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 4. 空天航母「陨星」（双分叉前甲板旗舰 + 四反重力光环 + 6 架实时盘旋 3D 拦截无人机） =================
export function buildHeroCarrier(side) {
  const { paint, trim, deep, steel, carbon, ink, accentHex, light, amber } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();

  // 中央星舰母体与后掠双主翼
  hull.panel(ink, [[-1.85, 0, 0, .18, .52], [.65, .02, 0, .22, .68], [1.25, .02, 0, .14, .44]]);
  hull.panel(deep, [[-1.72, .16, 0, .14, .56], [.55, .2, 0, .16, .62], [1.1, .12, 0, .1, .38]]);
  // 双分叉前甲板起降跑道（星际战舰级霸气剪影！）
  for (const s of [-1, 1]) {
    hull.panel(steel, [[.35, .14, s * .42, .1, .2], [1.95, .1, s * .38, .08, .16], [2.2, .06, s * .34, .04, .08]]);
    hull.panel(paint, [[.45, .22, s * .42, .045, .16], [1.85, .16, s * .38, .035, .13]]);
    lights.panel(light, [[.55, .25, s * .42, .02, .03], [1.88, .19, s * .38, .02, .025]]);
    // 宽体后掠翼
    hull.panel(paint, [[-1.65, .1, s * .78, .08, .36], [-.2, .12, s * .98, .08, .44], [.75, .08, s * .62, .05, .2]]);
    hull.panel(trim, [[-1.55, .16, s * .92, .03, .22], [-.25, .18, s * 1.15, .03, .26]]);
    lights.panel(light, [[-1.5, .13, s * 1.12, .03, .045], [.2, .13, s * 1.24, .03, .045]]);
    // 舰尾双巨型主推进喷口
    hull.panel(carbon, [[-2.02, .08, s * .32, .15, .18], [-1.72, .1, s * .32, .17, .2]]);
    lights.panel(light, [[-2.08, .08, s * .32, .11, .14], [-1.96, .08, s * .32, .11, .14]]);
  }
  // 偏置装甲舰岛 + 发光舰桥视窗
  hull.panel(paint, [[-.3, .48, .3, .22, .2], [.45, .48, .3, .2, .18]]);
  hull.panel(trim, [[-.22, .68, .3, .05, .16], [.36, .66, .3, .05, .15]]);
  lights.panel(amber, [[.38, .54, .3, .04, .16], [.48, .54, .3, .035, .15]]);
  g.add(hull.mesh(), lights.mesh(true));

  // 中央主反应核心 + 四组反重力发光悬停环
  const core = mesh(new THREE.OctahedronGeometry(0.28), accentHex, -0.1, 0.38, 0, { em: accentHex, emi: 2.5 });
  g.add(core);
  g.userData.prism = core;

  const rotors = [];
  for (const [ex, ez] of [[-1.15, -0.68], [-1.15, 0.68], [0.25, -0.78], [0.25, 0.78]]) {
    g.add(mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.14, 14), carbon, ex, -0.1, ez));
    const ring = mesh(new THREE.TorusGeometry(0.32, 0.045, 8, 20), accentHex, ex, -0.16, ez, {
      rx: Math.PI / 2, basic: true, alpha: 0.85, add: true, depthWrite: false,
    });
    ring.userData.spinAxis = 'z';
    g.add(ring);
    rotors.push(ring);
  }
  g.userData.rotors = rotors;

  // 6 架真实 3D 发光微缩拦截无人机（在 renderer.js 中实时沿 3D 轨道环绕航母盘旋/俯冲！）
  const orbitDrones = [];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Group();
    const wing = new Shell(), dlit = new Shell();
    wing.panel(trim, [[-.14, 0, 0, .03, .18], [.18, 0, 0, .025, .04]]);
    wing.panel(paint, [[-.08, .02, 0, .03, .1], [.12, .01, 0, .02, .05]]);
    dlit.panel(light, [[-.18, 0, 0, .02, .05], [-.1, 0, 0, .02, .04]]);
    d.add(wing.mesh(), dlit.mesh(true));
    d.userData = { phase: (i / 6) * Math.PI * 2, radius: 1.55 + (i % 2) * 0.45, alt: (i % 3 - 1) * 0.38 };
    g.add(d);
    orbitDrones.push(d);
  }
  g.userData.orbitDrones = orbitDrones;
  return g;
}

// ================= 5. 浮空炮艇「晨曦」（前掠翼双体科幻炮艇 + 双等离子炮舱 + 双离子尾焰） =================
export function buildHeroGunship(side) {
  const { paint, trim, deep, steel, carbon, ink, accentHex, light } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();

  hull.panel(ink, [[-.72, 0, 0, .14, .22], [.16, .04, 0, .2, .29], [.84, -.02, 0, .08, .13]]);
  hull.panel(paint, [[-.62, .16, 0, .1, .2], [.2, .19, 0, .12, .24], [.7, .06, 0, .05, .13]]);
  hull.panel(0x1688b2, [[.1, .23, 0, .1, .17], [.58, .1, 0, .05, .12]]); // 玻璃双座舱盖
  hull.panel(trim, [[-.44, .25, 0, .035, .16], [.12, .26, 0, .035, .16]]);
  for (const s of [-1, 1]) {
    // 锐利前掠翼 + 翼尖发光导轨
    hull.panel(deep, [[-.56, .06, s * .34, .07, .22], [.24, .02, s * .56, .06, .28], [.64, -.03, s * .42, .035, .12]]);
    hull.panel(trim, [[-.42, .1, s * .48, .03, .14], [.28, .06, s * .72, .03, .16]]);
    lights.panel(light, [[.08, .06, s * .76, .024, .036], [.54, 0, s * .56, .02, .03]]);
    // 机腹双等离子重炮舱
    hull.panel(steel, [[-.1, -.16, s * .3, .08, .085], [.48, -.16, s * .3, .065, .07]]);
    lights.panel(light, [[.44, -.16, s * .3, .055, .055], [.58, -.16, s * .3, .04, .04]]);
    // 尾部涵道离子引擎喷口
    hull.panel(carbon, [[-.82, .06, s * .24, .09, .1], [-.6, .08, s * .24, .11, .11]]);
    lights.panel(light, [[-.88, .06, s * .24, .065, .075], [-.78, .06, s * .24, .065, .075]]);
  }
  g.add(hull.mesh(), lights.mesh(true));

  const rotors = [];
  for (const s of [-1, 1]) {
    const r = mesh(new THREE.TorusGeometry(0.24, 0.032, 8, 18), accentHex, -0.58, 0.04, s * 0.42, {
      rx: Math.PI / 2, basic: true, alpha: 0.85, add: true, depthWrite: false,
    });
    r.userData.spinAxis = 'z';
    g.add(r);
    rotors.push(r);
    // 离子尾焰锥
    g.add(mesh(new THREE.ConeGeometry(0.09, 0.65, 8), accentHex, -1.16, 0.06, s * 0.24, {
      rz: Math.PI / 2, basic: true, alpha: 0.72, add: true, depthWrite: false,
    }));
  }
  g.userData.rotors = rotors;
  return g;
}

// ================= 6. 光棱坦克（三环反向旋转全息晶体折射炮塔） =================
export function buildHeroPrism(side) {
  const { paint, trim, deep, steel, carbon, ink } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();
  hull.panel(ink, [[-.5, .17, 0, .1, .26], [.42, .17, 0, .1, .26], [.56, .18, 0, .06, .2]]);
  hull.panel(deep, [[-.48, .28, 0, .08, .31], [.36, .28, 0, .08, .29], [.54, .23, 0, .045, .2]]);
  for (const s of [-1, 1]) {
    const z = s * .29;
    hull.panel(DARK, [[-.5, .13, z, .1, .085], [.48, .13, z, .1, .085]]);
    hull.panel(paint, [[-.44, .25, z, .075, .095], [.44, .25, z, .075, .095]]);
    hull.panel(trim, [[.32, .3, z, .035, .085], [.52, .25, z, .025, .065]]);
    lights.panel(new THREE.Color(0xbfff9f).multiplyScalar(2.4), [[.42, .28, z, .025, .055], [.54, .24, z, .016, .04]]);
  }
  g.add(hull.mesh(), lights.mesh(true));

  const tur = new THREE.Group();
  tur.position.set(-0.02, 0.37, 0);
  const crown = new Shell(), tlit = new Shell();
  crown.panel(steel, [[-.26, .06, 0, .07, .22], [.22, .06, 0, .065, .2]]);
  crown.panel(trim, [[-.18, .13, 0, .04, .16], [.15, .12, 0, .035, .14]]);
  tlit.panel(new THREE.Color(0xbfff9f).multiplyScalar(2.5), [[.1, .2, 0, .028, .034], [.58, .2, 0, .02, .024]]);
  tur.add(crown.mesh(), tlit.mesh(true));

  // 中央主晶体 + 双反向旋转全息聚焦环
  const core = mesh(new THREE.OctahedronGeometry(0.19), 0xc8ffb0, 0.06, 0.28, 0, { em: 0xbfff9f, emi: 2.5 });
  const ring1 = mesh(new THREE.TorusGeometry(0.28, 0.022, 6, 20), 0x9bffd0, 0.06, 0.28, 0, { basic: true, alpha: 0.85, add: true, depthWrite: false });
  const ring2 = mesh(new THREE.TorusGeometry(0.22, 0.018, 6, 18), 0xd8ff9c, 0.06, 0.28, 0, { rx: Math.PI / 2, basic: true, alpha: 0.85, add: true, depthWrite: false });
  tur.add(core, ring1, ring2);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = core;
  g.userData.spinRings = [ring1, ring2];
  return g;
}

// ================= 7. 可变形架设载具（雷霆火箭炮 & 长剑导弹车：D 键展开 4 液压支腿 + 发射架昂起 52°） =================
export function buildHeroArtillery(side, isLongsword = false) {
  const { paint, trim, deep, steel, carbon, ink, light, amber } = heroPalette(side);
  const g = new THREE.Group();
  const hull = new Shell(), lights = new Shell();

  hull.panel(ink, [[-.58, .17, 0, .085, .27], [.52, .17, 0, .085, .27]]);
  hull.panel(deep, [[.2, .32, 0, .14, .25], [.48, .31, 0, .13, .24], [.6, .25, 0, .07, .2]]);
  hull.panel(paint, [[.22, .42, 0, .045, .22], [.45, .41, 0, .045, .2]]);
  hull.panel(0x132b40, [[.46, .35, 0, .06, .2], [.57, .3, 0, .045, .17]]); // 装甲驾驶窗
  hull.panel(steel, [[-.56, .26, 0, .065, .25], [.18, .26, 0, .065, .25]]);
  for (const s of [-1, 1]) {
    hull.panel(trim, [[.2, .3, s * .25, .032, .024], [.48, .3, s * .25, .032, .024]]);
    lights.panel(light, [[.54, .24, s * .15, .024, .04], [.6, .22, s * .15, .016, .03]]);
  }
  g.add(hull.mesh(), lights.mesh(true));

  // 八轮重型越野轮胎
  for (const x of [-0.4, -0.14, 0.14, 0.38]) {
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), DARK, x, 0.11, s * 0.28, { rx: Math.PI / 2 }));
    }
  }

  // 4 条可展开液压稳定支腿（renderer 按 u.sieged 平滑展开扎入地面！）
  const siegeLegs = [];
  for (const [lx, lz] of [[-0.44, 0.26], [-0.44, -0.26], [0.16, 0.26], [0.16, -0.26]]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.18, lz);
    const dir = Math.sign(lz);
    leg.add(mesh(new THREE.BoxGeometry(0.08, 0.06, 0.34), trim, 0, 0, dir * 0.17));
    leg.add(mesh(new THREE.BoxGeometry(0.14, 0.04, 0.14), amber.getHex(), 0, -0.14, dir * 0.32));
    leg.userData = { dir };
    g.add(leg);
    siegeLegs.push(leg);
  }
  g.userData.siegeLegs = siegeLegs;

  // 发射炮塔 + 可仰起发射架
  const tur = new THREE.Group();
  tur.position.set(-0.2, 0.32, 0);
  const launcher = new THREE.Group();
  launcher.rotation.z = 0.32;
  const pod = new Shell(), plit = new Shell();
  if (isLongsword) {
    pod.panel(trim, [[-.28, .08, 0, .14, .14], [.44, .08, 0, .14, .14]]);
    pod.panel(0xd93829, [[.44, .08, 0, .135, .135], [.64, .08, 0, .035, .035]]);
    plit.panel(light, [[.1, .21, 0, .025, .1], [.36, .21, 0, .025, .1]]);
  } else {
    pod.panel(steel, [[-.28, .15, 0, .16, .22], [.28, .15, 0, .16, .22]]);
    pod.panel(paint, [[-.24, .29, 0, .045, .2], [.24, .29, 0, .045, .2]]);
    pod.panel(ink, [[.27, .15, 0, .135, .19], [.32, .15, 0, .135, .19]]);
    plit.panel(amber, [[.31, .17, 0, .09, .15], [.34, .17, 0, .07, .13]]);
    plit.panel(light, [[-.22, .33, 0, .022, .1], [-.06, .33, 0, .022, .1]]);
  }
  launcher.add(pod.mesh(), plit.mesh(true));
  tur.add(launcher);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.launcher = launcher;
  return g;
}
