// 低多边形军事装备模型库：基础几何体 + 程序化蒙皮（面板/铆钉/混凝土/迷彩）
// 所有模型以原点为中心、y=0 落地、车头朝 +x；1 单位 = 1 瓦片

import * as THREE from '../../vendor/three.module.min.js';
import { falcon, Shell } from './falcon.js';
import {
  buildHeroTitan, buildHeroApoc, buildHeroKirov, buildHeroCarrier,
  buildHeroGunship, buildHeroPrism, buildHeroArtillery,
} from './heroModels.js';
import { metalPanel, concrete, camo, hazard, planks, armorPbr } from './textures.js';
import { getLoadedModel } from './assetLoader.js';
import { PAINTS, PAINT_HEX } from '../sim/roster.js';

// 阵营涂装：玩家藏青钢 / 红军锈红钢 / 中立沙金，炮塔顶部与细节用阵营亮色
export const SIDE_COLORS = { ...Object.fromEntries(Object.entries(PAINTS).map(([key, paint]) => [key, paint.color])), neutral: '#d8c46a' };
const HULL = { player: 0x3a5f82, enemy: 0x7d3d33, neutral: 0x8a7a5c };
const ACCENT = { ...PAINT_HEX, neutral: 0xd8c46a };
for (const [key, color] of Object.entries(PAINT_HEX)) HULL[key] ??= new THREE.Color(color).multiplyScalar(.28).getHex();
const DARK = 0x22262b;   // 履带/轮胎
const METAL = 0x3a4048;  // 炮管等深色金属

// 统一次世代装甲配色（与白隼/猎豹/暴君/建造厂同源，自发光乘数触发 HDR Bloom）
function palette(side) {
  const isP = side === 'player', isE = side === 'enemy';
  return {
    paint: isP ? 0x1676d6 : isE ? 0xcc3222 : PAINT_HEX[side] ?? 0xb89c54,
    trim: isP ? 0xc7dae2 : isE ? 0xf59855 : 0xe4d9b5,
    deep: HULL[side],
    steel: 0x536479,
    carbon: 0x17212c,
    ink: 0x132031,
    ivory: 0xc9d7df,
    light: new THREE.Color(isP ? 0x47f4ff : isE ? 0xff5021 : PAINT_HEX[side] ?? 0xffd268).multiplyScalar(2.4),
    amber: new THREE.Color(0xff9a38).multiplyScalar(2.0),
  };
}

// 蒙皮纹理单例（懒生成，clone 调整平铺）
let _metal, _conc, _camo, _haz, _plk;
function tex(t, rx = 1, ry = 1) {
  const c = t.clone();
  c.needsUpdate = true;
  c.repeat.set(rx, ry);
  return c;
}
export function skin(kind) {
  _metal ??= metalPanel();
  _conc ??= concrete();
  _camo ??= camo();
  _haz ??= hazard();
  _plk ??= planks();
  return { metal: _metal, conc: _conc, camo: _camo, haz: _haz, planks: _plk }[kind];
}

function mat(color, o = {}) {
  const useArmor = !o.map && !o.em && !o.noWear && (o.metal ?? 0.22) >= 0.14;
  const armor = useArmor ? armorPbr() : null;
  return new THREE.MeshStandardMaterial({
    color: o.map ? 0xffffff : color,
    map: o.map ?? null,
    normalMap: o.normalMap ?? (armor?.normalMap ?? null),
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: armor?.roughnessMap ?? null,
    roughness: o.rough ?? (armor ? 0.78 : 0.62),
    metalness: o.metal ?? (armor ? 0.34 : 0.22),
    flatShading: o.flat ?? !armor,
    emissive: o.em ?? 0x000000, emissiveIntensity: o.emi ?? 1,
    transparent: o.alpha !== undefined, opacity: o.alpha ?? 1,
    envMapIntensity: armor ? 0.88 : 0.55,
  });
}
function box(w, h, d, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 12), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true;
  if (o.rx) m.rotation.x = o.rx;
  if (o.rz) m.rotation.z = o.rz;
  return m;
}
function sph(r, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, o.seg ?? 12, o.seg ?? 10), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
function oct(r, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(r), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
function cone(r, h, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, o.seg ?? 10), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
// 沿 +x 的炮管（带后坐动画挂点）
function barrel(len, r, x, y, z) {
  const g = new THREE.Group();
  g.add(cyl(r * 0.85, r, len, METAL, 0, 0, 0, { rz: -Math.PI / 2 }));
  g.add(cyl(r * 1.4, r * 1.4, len * 0.14, DARK, len * 0.46, 0, 0, { rz: -Math.PI / 2 })); // 炮口制退器
  g.position.set(x, y, z);
  g.userData.baseX = x;
  return g;
}
function wheels(r, width, xs, z) {
  const g = new THREE.Group();
  for (const x of xs) for (const s of [-1, 1])
    g.add(cyl(r, r, width, DARK, x, r, s * z, { rx: Math.PI / 2, seg: 10 }));
  return g;
}

// ================= 车辆 =================

// 遥控武器站（现代坦克标配车长机枪塔）
function rws(x, y, z) {
  const g = new THREE.Group();
  g.add(box(0.07, 0.05, 0.07, METAL, 0, 0.025, 0));
  g.add(box(0.12, 0.015, 0.02, 0x2a2f36, 0.04, 0.05, 0));
  g.position.set(x, y, z);
  return g;
}
// 通信天线
function antenna(x, y, z, h = 0.3) {
  const g = new THREE.Group();
  g.add(cyl(0.006, 0.006, h, 0x1a1e24, 0, h / 2, 0));
  g.add(sph(0.015, 0x1a1e24, 0, h, 0));
  g.position.set(x, y, z);
  return g;
}
// 履带行走装置：履带体 + 5 组负重轮 + 前后主/诱导轮
function trackAssembly(len, cx, z) {
  const g = new THREE.Group();
  g.add(box(len, 0.14, 0.09, DARK, cx, 0.11, z));
  const n = 5;
  for (let i = 0; i < n; i++) {
    const x = cx - len / 2 + (i + 0.5) * (len / n);
    g.add(cyl(0.072, 0.072, 0.13, 0x33383f, x, 0.1, z + 0.02, { rx: Math.PI / 2, seg: 10 }));
  }
  g.add(cyl(0.055, 0.055, 0.11, METAL, cx + len / 2 - 0.05, 0.14, z + 0.02, { rx: Math.PI / 2, seg: 8 }));
  g.add(cyl(0.055, 0.055, 0.11, METAL, cx - len / 2 + 0.05, 0.14, z + 0.02, { rx: Math.PI / 2, seg: 8 }));
  return g;
}

function cheetah(side) { return vanguard(side, false); }
function tyrant(side) { return vanguard(side, true); }

function vanguard(side, heavy) {
  const g = new THREE.Group(), tur = new THREE.Group();
  const hull = new Shell(), crown = new Shell(), lights = new Shell();
  const { paint, trim, steel, carbon, deep, light } = palette(side);
  hull.panel(carbon, [[-.47,.16,0,.12,.24],[.32,.15,0,.115,.255],[.52,.17,0,.057,.21]]);
  hull.panel(deep, [[-.46,.265,0,.068,.33],[-.18,.28,0,.11,.31],[.26,.26,0,.09,.3],[.52,.21,0,.04,.19]]);
  const width = heavy ? .34 : .286;
  for (const s of [-1, 1]) {
    const z = s * width;
    hull.panel(DARK, [[-.51,.13,z,.046,.077],[-.415,.119,z,.106,.094],[.412,.119,z,.106,.094],[.525,.15,z,.044,.071]]);
    for (let i = 0; i < 7; i++) {
      const x = -.42 + i * .128;
      hull.panel(steel, [[x,.123,z*1.31,.061,.009],[x+.078,.123,z*1.31,.061,.009]]);
    }
    hull.panel(steel, [[-.5,.225,z,.065,.091],[.36,.215,z,.063,.104],[.55,.195,z,.045,.064]]);
    for (let i = 0; i < 3; i++) {
      const x = -.49 + .282 * i;
      hull.panel(i === 0 ? deep : paint, [[x,.245,z,.067,.098],[x+.185,.25,z,.082,.106],[x+.269,.238,z,.065,.094]]);
    }
    hull.panel(heavy ? carbon : trim, [[.35,.242,z,.09,.1],[.49,.243,z,.077,.09],[.574,.208,z,.024,.054]]);
    hull.panel(trim, [[.29,.304,z,.035,.091],[.337,.295,z,.032,.09]]);
    lights.panel(light, [[.484,.278,z,.033,.071],[.557,.243,z,.011,.046]]);
    lights.panel(0xff5923, [[-.514,.24,z,.023,.06],[-.482,.242,z,.024,.06]]);
    for (let i = 0; i < 4; i++) {
      const x = -.45 + i * .044;
      hull.panel(carbon, [[x,.342,s*.108,.018,.084],[x+.021,.353,s*.108,.013,.084]]);
    }
    hull.panel(paint, [[.204,.342,s*.132,.019,.083],[.505,.246,s*.125,.019,.041]]);
    crown.panel(heavy ? paint : trim, [[-.303,.067,s*.172,.063,.052],[-.16,.086,s*.198,.084,.063],[.059,.071,s*.21,.081,.046],[.206,.041,s*.13,.033,.034]]);
  }
  crown.panel(carbon, [[-.33,.024,0,.06,.18],[.218,.024,0,.055,.153]]);
  crown.panel(paint, [[-.277,.082,0,.077,.148],[-.17,.109,0,.108,.181],[.056,.1,0,.094,.174],[.251,.048,0,.039,.115]]);
  crown.panel(heavy ? carbon : deep, [[-.25,.157,0,.053,.09],[-.158,.19,0,.044,.123],[.04,.168,0,.039,.081]]);
  crown.panel(trim, [[-.112,.221,0,.016,.119],[-.069,.216,0,.018,.106]]);
  crown.panel(steel, [[-.2,.198,.118,.036,.059],[-.08,.188,.118,.035,.061]]);
  crown.panel(light, [[-.09,.193,.118,.027,.052],[-.064,.194,.118,.024,.048]]);
  if (heavy) {
    for (const s of [-1, 1]) crown.panel(steel, [[-.37,.13,.232*s,.062,.066],[-.124,.146,.24*s,.069,.067],[.15,.071,.203*s,.039,.037]]);
    hull.panel(carbon, [[.23,.34,0,.035,.24],[.556,.247,0,.034,.18]]);
  }
  const guns = heavy ? [barrel(.64,.036,.42,.066,-.085), barrel(.64,.036,.42,.066,.085)] : [barrel(.62,.034,.422,.062,0)];
  tur.position.set(-.018, .345, 0);
  tur.add(crown.mesh(), ...guns);
  tur.userData.barrels = guns;
  g.add(hull.mesh(), lights.mesh(true), tur);
  g.userData.turret = tur;
  return g;
}

// 猎手弹炮合一：六轮次世代突击车 + 削面装甲底盘 + 双肩导弹发射箱
function hunter(side) {
  const { paint, trim, deep, steel, carbon, light } = palette(side);
  const g = new THREE.Group(), hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-.44,.14,0,.09,.22],[.34,.14,0,.09,.22],[.46,.16,0,.05,.17]]);
  hull.panel(deep, [[-.42,.24,0,.085,.23],[-.05,.27,0,.095,.24],[.3,.25,0,.08,.22],[.48,.19,0,.04,.16]]);
  hull.panel(paint, [[-.34,.31,0,.045,.19],[.18,.31,0,.045,.18],[.42,.24,0,.03,.13]]);
  hull.panel(trim, [[.22,.32,0,.025,.14],[.4,.26,0,.022,.1]]);
  for (const s of [-1, 1]) {
    hull.panel(steel, [[-.36,.22,s*.24,.065,.04],[.32,.22,s*.24,.065,.04]]);
    lights.panel(light, [[.41,.23,s*.14,.022,.038],[.47,.2,s*.12,.014,.028]]);
    lights.panel(0xff5522, [[-.44,.25,s*.14,.018,.035],[-.41,.25,s*.14,.018,.035]]);
  }
  g.add(hull.mesh(), lights.mesh(true));
  g.add(wheels(0.095, 0.065, [-0.26, 0, 0.26], 0.24));
  g.add(antenna(-0.34, 0.32, -0.14, 0.3));
  const tur = new THREE.Group(); tur.position.set(-0.04, 0.37, 0);
  const crown = new Shell(), tlit = new Shell();
  crown.panel(carbon, [[-.15,.03,0,.05,.12],[.14,.03,0,.05,.11]]);
  crown.panel(paint, [[-.12,.09,0,.045,.1],[.1,.08,0,.04,.09]]);
  tlit.panel(light, [[.06,.11,0,.016,.05],[.12,.1,0,.016,.04]]);
  for (const s of [-1, 1]) {
    crown.panel(steel, [[-.14,.07,s*.16,.065,.058],[.15,.12,s*.16,.065,.058]]);
    crown.panel(trim, [[-.12,.14,s*.16,.018,.045],[.12,.18,s*.16,.018,.045]]);
    tlit.panel(0xff8c38, [[.15,.12,s*.16,.042,.042],[.17,.12,s*.16,.035,.035]]);
  }
  tur.add(crown.mesh(), tlit.mesh(true));
  g.add(tur);
  g.userData.turret = tur;
  return g;
}

function mlrs(side) { return buildHeroArtillery(side, false); }
function longsword(side) { return buildHeroArtillery(side, true); }
function kirov(side) { return buildHeroKirov(side); }
function apoc(side) { return buildHeroApoc(side); }
function prism(side) { return buildHeroPrism(side); }
function titan(side) { return buildHeroTitan(side); }
function carrier(side) { return buildHeroCarrier(side); }
function gunship(side) { return buildHeroGunship(side); }

// 极光粒子束坦克：悬浮双浮筒底盘 + 发光引擎垫 + 充能棱镜炮塔
function aurora(side) {
  const { paint, trim, deep, steel, carbon, light } = palette(side);
  const g = new THREE.Group(), hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-.44,.19,0,.07,.24],[.38,.19,0,.07,.23],[.5,.17,0,.04,.16]]);
  hull.panel(paint, [[-.4,.26,0,.06,.22],[.3,.25,0,.055,.2],[.46,.21,0,.03,.13]]);
  for (const s of [-1, 1]) {
    hull.panel(deep, [[-.46,.14,s*.25,.075,.095],[.34,.14,s*.25,.075,.095],[.52,.13,s*.23,.04,.065]]);
    hull.panel(trim, [[-.32,.21,s*.26,.028,.075],[.32,.2,s*.26,.028,.075]]);
    lights.panel(light, [[-.34,.08,s*.25,.02,.075],[.36,.08,s*.25,.02,.075]]);
    lights.panel(light, [[.42,.17,s*.23,.02,.045],[.51,.15,s*.22,.012,.03]]);
  }
  g.add(hull.mesh(), lights.mesh(true));
  const tur = new THREE.Group(); tur.position.set(-0.02, 0.31, 0);
  const crown = new Shell(), tlit = new Shell();
  crown.panel(steel, [[-.2,.05,0,.06,.18],[.18,.05,0,.055,.16]]);
  crown.panel(trim, [[-.15,.1,0,.04,.13],[.12,.09,0,.035,.11]]);
  tlit.panel(light, [[.1,.09,0,.025,.025],[.45,.09,0,.018,.018]]);
  tur.add(crown.mesh(), tlit.mesh(true));
  const prism = oct(0.14, 0x7df9ff, 0, 0.21, 0, { em: 0x7df9ff, emi: 1.9 });
  tur.add(prism);
  g.add(tur);
  g.userData.turret = tur;
  g.userData.prism = prism;
  return g;
}

// 驮马无人采矿车：重型装甲矿车 + 发光车灯 + 宽体自卸货斗
function harvester(side) {
  const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
  const g = new THREE.Group(), hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-.52,.17,0,.08,.27],[.48,.17,0,.08,.26]]);
  hull.panel(deep, [[.24,.32,0,.14,.25],[.46,.3,0,.12,.23],[.54,.24,0,.065,.2]]);
  hull.panel(paint, [[.25,.42,0,.04,.22],[.44,.4,0,.035,.2]]);
  hull.panel(0x112536, [[.44,.34,0,.05,.2],[.52,.29,0,.04,.18]]);
  hull.panel(steel, [[-.5,.31,0,.13,.26],[.2,.31,0,.13,.26]]);
  for (const s of [-1, 1]) {
    hull.panel(trim, [[-.44,.38,s*.25,.035,.035],[.18,.38,s*.25,.035,.035]]);
    lights.panel(amber, [[.48,.24,s*.16,.024,.042],[.54,.22,s*.16,.018,.032]]);
    lights.panel(light, [[.3,.46,s*.14,.016,.03],[.36,.46,s*.14,.016,.03]]);
  }
  g.add(hull.mesh(), lights.mesh(true));
  // 重型前部矿铲斗 + 双排气烟囱 + 装甲货斗加强肋
  g.add(box(0.22, 0.05, 0.51, 0xffffff, 0.36, 0.23, 0, { map: tex(skin('haz'), 0.8, 0.4) }));
  g.add(box(0.14, 0.14, 0.56, carbon, 0.58, 0.12, 0, { rough: 0.6, metal: 0.5 }));
  g.add(box(0.08, 0.06, 0.54, steel, 0.64, 0.06, 0, { rough: 0.4, metal: 0.6 }));
  for (const s of [-1, 1]) {
    g.add(cyl(0.028, 0.032, 0.34, METAL, 0.20, 0.44, s * 0.22, { seg: 8 }));
    g.add(box(0.68, 0.05, 0.04, carbon, -0.15, 0.45, s * 0.24));
  }
  const ore = box(0.48, 0.07, 0.40, 0x3b332a, -0.15, 0.43, 0, { rough: 0.9, metal: 0.1, noWear: true });
  ore.visible = false;
  ore.add(cyl(0.014, 0.072, 0.18, 0xe8b944, 0.11, 0.09, 0.06, { seg: 5, em: 0xe8b944, emi: 0.45, noWear: true }));
  ore.add(cyl(0.012, 0.064, 0.16, 0xd8a332, -0.10, 0.08, -0.07, { seg: 5, em: 0xd8a332, emi: 0.45, noWear: true }));
  ore.add(cyl(0.010, 0.058, 0.20, 0xf6d87a, 0.01, 0.10, -0.01, { seg: 5, em: 0xf6d87a, emi: 0.55, noWear: true }));
  g.add(ore);
  g.add(wheels(0.115, 0.085, [-0.34, 0, 0.34], 0.28));
  g.userData.oreFill = ore;
  return g;
}

// 基地车 MCV：八轮超重型装甲平台 + 折叠模块化舱体 + 警示信标
function mcv(side) {
  const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
  const g = new THREE.Group(), hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-.62,.2,0,.1,.32],[.56,.2,0,.1,.3]]);
  hull.panel(deep, [[.3,.36,0,.15,.27],[.54,.34,0,.13,.25],[.62,.26,0,.07,.21]]);
  hull.panel(0x112536, [[.5,.38,0,.055,.22],[.6,.32,0,.045,.19]]);
  hull.panel(steel, [[-.56,.38,0,.14,.28],[.24,.36,0,.13,.28]]);
  hull.panel(paint, [[-.5,.48,0,.06,.24],[.16,.46,0,.06,.24]]);
  hull.panel(trim, [[-.44,.52,0,.025,.18],[-.1,.52,0,.025,.18]]);
  for (const s of [-1, 1]) {
    lights.panel(light, [[-.5,.42,s*.28,.025,.02],[.18,.42,s*.28,.025,.02]]);
    lights.panel(amber, [[.56,.26,s*.16,.024,.04],[.62,.24,s*.16,.018,.03]]);
  }
  g.add(hull.mesh(), lights.mesh(true));
  g.add(box(0.24, 0.05, 0.55, 0xffffff, 0.44, 0.27, 0, { map: tex(skin('haz'), 0.8, 0.4) }));
  const beacon = sph(0.045, 0xffc94d, -0.44, 0.59, 0, { em: 0xffc94d, emi: 2.2 });
  g.add(beacon);
  g.userData.bob = { obj: beacon, y: 0.59 };
  g.add(wheels(0.13, 0.09, [-0.44, -0.15, 0.15, 0.44], 0.33));
  return g;
}

// —— 超级进化：阵营专属与终极模型已迁至 heroModels.js，此处保留幻影坦克 ——

// 幻影坦克：隐身多面削角车体 + 树形伪装形态（renderer 按迷彩状态切换两个子组可见性）
function mirage(side) {
  const { paint, trim, deep, steel, carbon, light } = palette(side);
  const g = new THREE.Group();
  const tank = new THREE.Group(), hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-.4,.14,0,.08,.21],[.36,.14,0,.08,.2],[.48,.16,0,.04,.14]]);
  hull.panel(deep, [[-.38,.23,0,.07,.25],[.26,.23,0,.07,.24],[.46,.19,0,.035,.14]]);
  for (const s of [-1, 1]) {
    hull.panel(DARK, [[-.4,.11,s*.23,.085,.07],[.38,.11,s*.23,.085,.07]]);
    hull.panel(paint, [[-.34,.22,s*.23,.05,.07],[.34,.21,s*.22,.05,.065]]);
    lights.panel(light, [[.36,.22,s*.16,.018,.04],[.44,.2,s*.14,.012,.03]]);
  }
  tank.add(hull.mesh(), lights.mesh(true));
  const tur = new THREE.Group(); tur.position.set(0, 0.31, 0);
  const crown = new Shell();
  crown.panel(steel, [[-.22,.04,0,.06,.16],[.16,.04,0,.055,.14],[.24,.02,0,.03,.09]]);
  crown.panel(trim, [[-.15,.1,0,.025,.12],[.08,.09,0,.022,.1]]);
  tur.add(crown.mesh());
  tur.add(cyl(0.032, 0.038, 0.44, 0xdde2e8, 0.24, 0.05, 0, { rz: -Math.PI / 2 }));
  tur.add(sph(0.052, 0xc9f2ff, 0.46, 0.05, 0, { em: 0xc9f2ff, emi: 2.0 }));
  tank.add(tur);
  tank.userData.turret = tur;
  g.add(tank);
  const tree = makeTree();
  tree.scale.setScalar(1.25);
  tree.position.y = 0.05;
  g.add(tree);
  g.userData.tankGroup = tank;
  g.userData.treeGroup = tree;
  return g;
}

// 幽灵武装无人机：四旋翼 + 机腹光电球
function ghost(side) {
  const a = ACCENT[side];
  const g = new THREE.Group();
  g.add(box(0.26, 0.09, 0.26, 0x2c343e, 0, 0, 0));
  g.add(box(0.1, 0.05, 0.1, a, 0.14, 0, 0, { em: a, emi: 0.4 })); // 机头识别灯
  g.add(sph(0.05, 0x111418, 0.1, -0.07, 0));                      // 光电吊舱
  g.add(cyl(0.012, 0.012, 0.09, 0x1a1e24, -0.06, 0.1, -0.06));    // 传感天线
  for (const s of [-1, 1]) g.add(box(0.02, 0.05, 0.02, 0x1a1e24, 0.08, -0.09, s * 0.08)); // 起落架
  const rotors = [];
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    g.add(box(0.24, 0.02, 0.04, 0x3c444e, dx * 0.17, 0.03, dz * 0.17));
    const r = cyl(0.13, 0.13, 0.008, 0x181c22, dx * 0.26, 0.07, dz * 0.26, { alpha: 0.75 });
    rotors.push(r); g.add(r);
  }
  g.userData.rotors = rotors;
  return g;
}

// 死神察打一体无人机：固定翼 pusher 布局 + 阻力风向舵 + 挂载空地导弹 + 光电转塔
function reaper(side) {
  const h = HULL[side], a = ACCENT[side];
  const g = new THREE.Group();
  g.add(cyl(0.045, 0.06, 0.55, 0xdde2e8, 0, 0, 0, { rz: -Math.PI / 2 })); // 机身（银灰复合材料）
  g.add(sph(0.05, 0x9aa2ab, 0.28, 0, 0));                        // 卫星通信鼓包
  g.add(box(0.2, 0.02, 0.62, 0xc4cad2, -0.02, 0.02, 0));         // 平直主翼
  const wingL = box(0.2, 0.02, 0.18, 0xc4cad2, -0.14, 0.02, 0.28); // 外翼段后掠
  wingL.rotation.y = 0.35; g.add(wingL);
  const wingR = box(0.2, 0.02, 0.18, 0xc4cad2, -0.14, 0.02, -0.28);
  wingR.rotation.y = -0.35; g.add(wingR);
  // V 形尾翼
  for (const s of [-1, 1]) {
    const fin = box(0.12, 0.02, 0.14, 0xc4cad2, -0.26, 0.06, s * 0.07);
    fin.rotation.x = s * 0.7; fin.rotation.z = 0.3;
    g.add(fin);
  }
  const prop = cyl(0.09, 0.09, 0.015, 0x2c343e, -0.29, 0, 0, { rz: -Math.PI / 2, alpha: 0.5 }); // 尾推螺旋桨（旋转让模糊盘）
  g.add(prop);
  const turret = new THREE.Group(); turret.position.set(0.2, -0.07, 0);
  turret.add(sph(0.05, 0x111418, 0, 0, 0));                      // 光电转塔
  turret.add(box(0.03, 0.02, 0.03, a, 0.02, 0.03, 0, { em: a, emi: 0.5 }));
  g.add(turret);
  // 翼下挂架：两枚地狱火
  for (const s of [-1, 1]) {
    g.add(box(0.03, 0.04, 0.02, 0x3c444e, 0.02, -0.03, s * 0.22));
    g.add(cyl(0.018, 0.018, 0.13, 0xdde2e8, 0.02, -0.07, s * 0.22, { rz: -Math.PI / 2 }));
    g.add(cone(0.018, 0.04, 0xc0392b, 0.1, -0.07, s * 0.22, { rz: -Math.PI / 2 }));
  }
  g.userData.turret = turret;
  return g;
}

// ================= 步兵（次世代动力外骨骼单兵） =================

function infantry(type, side) {
  const { paint, trim, deep, steel, carbon, light } = palette(side);
  const g = new THREE.Group();
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0, 0.14, s * 0.036);
    hip.add(box(0.05, 0.14, 0.052, carbon, 0, -0.07, 0));
    hip.add(box(0.056, 0.05, 0.058, steel, 0.005, -0.05, 0));
    g.add(hip);
    legs.push({ hip });
  }
  g.userData.legs = legs;
  const suit = new Shell(), slit = new Shell();
  const bodyCol = type === 'sniper' ? 0x26382c : paint;
  suit.panel(deep, [[-.07,.19,0,.082,.082],[.07,.19,0,.082,.082]]); // 重型护胸底甲
  suit.panel(bodyCol, [[-.055,.22,0,.068,.075],[.065,.22,0,.068,.075]]);
  suit.panel(steel, [[-.105,.225,0,.065,.06],[-.05,.225,0,.065,.06]]); // 动力背包 + 散热棱
  suit.panel(type === 'engineer' ? 0xe5b842 : type === 'sniper' ? 0x26382c : carbon,
    [[-.048,.32,0,.056,.056],[.054,.32,0,.056,.056]]); // 深碳战术头盔（告别小白药丸感）
  suit.panel(bodyCol, [[-.03,.365,0,.018,.04],[.03,.365,0,.018,.04]]); // 盔顶阵营识别条
  for (const s of [-1, 1]) {
    suit.panel(steel, [[-.045,.265,s*.086,.038,.038],[.045,.265,s*.086,.038,.038]]); // 宽肩动力护甲
    suit.panel(bodyCol, [[-.025,.285,s*.088,.02,.034],[.025,.285,s*.088,.02,.034]]);
  }
  slit.panel(light, [[.046,.322,0,.018,.044],[.066,.322,0,.014,.036]]); // 发光战术目镜
  g.add(suit.mesh(), slit.mesh(true));
  const yaw = new THREE.Group(); yaw.position.y = 0.22;
  if (type === 'rocket') {
    yaw.add(cyl(0.032, 0.035, 0.28, steel, 0.06, 0.06, 0, { rz: -Math.PI / 2.4 }));
    yaw.add(box(0.05, 0.04, 0.04, 0xff8c38, 0.18, 0.1, 0, { em: 0xff8c38, emi: 1.5 }));
  } else if (type === 'sniper') {
    yaw.add(box(0.36, 0.024, 0.022, carbon, 0.18, 0.03, 0));
    yaw.add(cyl(0.015, 0.015, 0.055, 0x0d1015, 0.12, 0.062, 0, { rz: -Math.PI / 2 }));
    yaw.add(box(0.04, 0.014, 0.014, 0x47f4ff, 0.34, 0.032, 0, { em: 0x47f4ff, emi: 1.8 }));
  } else if (type === 'rifle') {
    yaw.add(box(0.22, 0.028, 0.026, steel, 0.11, 0.02, 0));
    yaw.add(box(0.05, 0.012, 0.014, 0x47f4ff, 0.18, 0.025, 0, { em: 0x47f4ff, emi: 1.4 }));
  } else {
    yaw.add(box(0.09, 0.065, 0.055, 0xffd866, 0.08, -0.04, 0, { em: 0xffc040, emi: 0.4 }));
  }
  g.add(yaw);
  g.userData.turret = yaw;
  return g;
}

// ================= 建筑（统一科幻削面底座 + Shell 装甲建筑群） =================

function slab(w, h, side) {
  const { carbon, light, steel } = palette(side);
  const g = new THREE.Group();
  // 贴地环境光遮蔽暗缘（让建筑扎实“钉”进工业混凝土地基，消除漂浮玩具感）
  const aoPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(w * 1.03, 0.028, h * 1.03),
    new THREE.MeshBasicMaterial({ color: 0x070d14, transparent: true, opacity: 0.52, depthWrite: false }),
  );
  aoPlinth.position.y = 0.014;
  g.add(aoPlinth);
  // 重型斜角钢混基座 + 混凝土预制台面 + 工业警示前沿条
  g.add(box(w * 0.97, 0.085, h * 0.97, carbon, 0, 0.042, 0, { rough: 0.58, metal: 0.48 }));
  g.add(box(w * 0.90, 0.095, h * 0.90, 0xffffff, 0, 0.048, 0, { map: tex(skin('conc'), w * 0.75, h * 0.75), rough: 0.82, metal: 0.08 }));
  g.add(box(w * 0.64, 0.098, 0.11, 0xffffff, 0, 0.050, h * 0.44, { map: tex(skin('haz'), Math.max(1, w * 0.8), 1), rough: 0.72, metal: 0.1 }));
  g.add(box(w * 0.88, 0.102, 0.06, ACCENT[side], 0, 0.052, h * 0.37, { em: ACCENT[side], emi: 1.05 }));
  // 四角重型固定锚栓柱
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(box(0.14, 0.13, 0.14, steel, sx * w * 0.44, 0.065, sz * h * 0.44, { rough: 0.45, metal: 0.55 }));
  }
  const marks = new Shell();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    marks.panel(light, [[sx * w * .44, .135, sz * h * .44, .016, .048], [sx * w * .38, .135, sz * h * .44, .016, .036]]);
  }
  g.add(marks.mesh(true));
  return g;
}

const BUILDING_BUILDERS = {
  yard(side) {
    const g = slab(3, 3, side);
    const shell = new Shell(), lights = new Shell();
    const steel = 0x495b69, ivory = 0xc5d4da, ink = 0x132031, paint = HULL[side];
    const strip = new THREE.Color(ACCENT[side]).multiplyScalar(2);
    shell.panel(ink, [[-1.3,.32,-.15,.25,.88],[-1,.39,-.15,.32,1.02],[.92,.39,-.15,.32,1.02],[1.27,.3,-.15,.22,.88]]);
    shell.panel(steel, [[-1.18,.62,-.25,.12,.73],[-.81,.65,-.25,.25,.88],[.67,.65,-.25,.25,.88],[1.18,.6,-.25,.15,.77]]);
    for (const s of [-1, 1]) {
      const x = s * .94;
      shell.panel(paint, [[x-.31,.49,-.19,.36,.89],[x,.51,-.19,.44,1.11],[x+.31,.49,-.19,.36,.89]]);
      for (const z of [-.97,.62]) {
        shell.panel(ivory, [[x-.31,.55,z,.38,.167],[x,.57,z,.45,.247],[x+.31,.55,z,.38,.167]]);
        lights.panel(strip, [[x-.17,1,z,.021,.056],[x+.17,1,z,.021,.056]]);
      }
      for (let i=0; i<5; i++) {
        const z = -.62 + i * .18;
        shell.panel(ink, [[x-.16,.911,z,.033,.053],[x+.16,.911,z,.033,.053]]);
      }
    }
    shell.panel(ink, [[-.66,1,-.48,.138,.32],[-.39,1.045,-.48,.18,.476],[.41,1.045,-.48,.18,.476],[.66,1,-.48,.138,.32]]);
    lights.panel(strip, [[-.56,1.06,-.46,.039,.427],[.56,1.06,-.46,.039,.427]]);
    shell.panel(ivory, [[-.64,1.16,-.465,.038,.394],[-.38,1.205,-.465,.06,.498],[.38,1.205,-.465,.06,.498],[.64,1.16,-.465,.038,.394]]);
    shell.panel(ACCENT[side], [[-.13,1.266,-.46,.015,.47],[.13,1.266,-.46,.015,.47]]);
    shell.panel(steel, [[-.65,.39,.845,.34,.144],[.65,.39,.845,.34,.144]]);
    lights.panel(strip, [[-.56,.733,.91,.033,.057],[.56,.733,.91,.033,.057]]);
    g.add(shell.mesh(), lights.mesh(true));
    g.add(box(.98,.46,.07,0xffffff,0,.324,1,{map:tex(skin('metal'),1,1)}));
    g.add(box(1.04,.079,.08,0xffffff,0,.57,1,{map:tex(skin('haz'),1.4,.5)}));
    const crane = new THREE.Group(); crane.position.set(.96, .27, 1.06);
    crane.add(cyl(0.07, 0.09, 1.15, 0xc8a03c, 0, 0.58, 0));
    crane.add(box(1.5, 0.07, 0.07, 0xc8a03c, 0.55, 1.12, 0));
    crane.add(box(0.2, 0.14, 0.14, 0x3c444e, -0.28, 1.12, 0));
    crane.add(box(0.1, 0.12, 0.1, METAL, 1.1, 0.9, 0));
    g.add(crane);
    // 顶部精密建筑构件：战术通信天线 + 双冷却排风口 + 顶角警告航标灯
    g.add(antenna(-0.98, 1.02, -0.96, 0.52));
    g.add(antenna(0.98, 1.02, -0.96, 0.36));
    for (const x of [-0.34, 0.34]) {
      g.add(cyl(0.15, 0.17, 0.08, ink, x, 1.24, -0.46, { seg: 10 }));
      g.add(cyl(0.11, 0.11, 0.09, steel, x, 1.245, -0.46, { seg: 8 }));
    }
    g.add(sph(0.045, 0xff9a38, -0.98, 1.54, -0.96, { em: 0xff9a38, emi: 2.0 }));
    g.userData.spin = { obj: crane, speed: 0.15 };
    return g;
  },
  power(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(2, 2, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.78,.28,.12,.22,.64],[.78,.28,.12,.22,.64]]);
    sh.panel(deep, [[-.68,.42,.12,.16,.58],[.68,.42,.12,.16,.58]]);
    sh.panel(steel, [[-.62,.54,.12,.06,.48],[.14,.54,.12,.06,.48]]);
    for (const z of [-.14, .36]) {
      sh.panel(carbon, [[-.6,.56,z,.05,.15],[.1,.56,z,.05,.15]]);
      lt.panel(light, [[-.52,.61,z,.028,.08],[.04,.61,z,.028,.08]]);
    }
    sh.panel(paint, [[.16,.44,.12,.18,.52],[.68,.44,.12,.18,.48]]);
    sh.panel(trim, [[.2,.61,.12,.03,.42],[.62,.61,.12,.03,.38]]);
    for (const x of [-0.36, 0.36]) {
      sh.panel(steel, [[x-.16,.52,-.5,.44,.16],[x+.16,.52,-.5,.44,.16]]);
      sh.panel(carbon, [[x-.15,.94,-.5,.06,.15],[x+.15,.94,-.5,.06,.15]]);
      lt.panel(light, [[x-.16,.76,-.5,.035,.165],[x+.16,.76,-.5,.035,.165]]);
    }
    g.add(sh.mesh(), lt.mesh(true));
    const vent = new THREE.Group(); vent.position.set(0.4, 0.66, 0.34);
    vent.add(cyl(0.14, 0.16, 0.08, carbon, 0, 0, 0));
    for (let i = 0; i < 3; i++) {
      const blade = box(0.22, 0.02, 0.06, 0xa8bac8, 0, 0.05, 0);
      blade.rotation.y = (i / 3) * Math.PI * 2;
      vent.add(blade);
    }
    g.add(vent);
    g.userData.spin = { obj: vent, speed: 2.6 };
    g.userData.smokeStacks = [{ x: -0.36, y: 1.0, z: -0.5 }, { x: 0.36, y: 1.0, z: -0.5 }];
    return g;
  },
  npower(side) {
    const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
    const g = slab(3, 3, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-1.18,.32,.42,.26,.78],[1.18,.32,.42,.26,.78]]);
    sh.panel(deep, [[-.95,.54,.46,.22,.68],[1.05,.54,.46,.22,.68]]);
    sh.panel(paint, [[.1,.72,.52,.14,.58],[1.05,.72,.52,.14,.58]]);
    sh.panel(trim, [[.2,.84,.52,.06,.48],[.96,.84,.52,.06,.48]]);
    lt.panel(light, [[-.88,.58,.46,.045,.71],[.05,.58,.46,.045,.71]]);
    lt.panel(new THREE.Color(0x6affb8).multiplyScalar(2.2), [[.32,.88,.52,.04,.35],[.82,.88,.52,.04,.35]]);
    g.add(sh.mesh(), lt.mesh(true));
    g.add(cyl(0.46, 0.64, 1.08, 0x9aa9b6, -0.55, 0.6, -0.55, { seg: 16 }));
    g.add(cyl(0.49, 0.49, 0.08, carbon, -0.55, 1.12, -0.55, { seg: 16 }));
    g.add(cyl(0.55, 0.58, 0.08, 0xffa038, -0.55, 0.36, -0.55, { em: 0xffa038, emi: 1.1, seg: 16 }));
    g.add(sph(0.38, trim, 0.58, 0.88, 0.52, { seg: 14 }));
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.036, 8, 22), new THREE.MeshBasicMaterial({ color: 0x58ffd2 }));
    ring1.rotation.x = Math.PI / 2;
    ring1.position.set(0.58, 0.88, 0.52);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 6, 20), new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.85 }));
    ring2.position.set(0.58, 0.88, 0.52);
    const coreGlow = sph(0.22, 0x62ffda, 0.58, 0.88, 0.52, { em: 0x58ffd2, emi: 2.6 });
    g.add(ring1, ring2, coreGlow);
    g.userData.spinRings = [ring1, ring2];
    g.userData.smokeStacks = [{ x: -0.55, y: 1.18, z: -0.55 }];
    return g;
  },
  refinery(side) {
    const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
    const g = slab(3, 2, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-1.25,.24,.36,.18,.48],[1.22,.24,.36,.18,.48]]);
    sh.panel(steel, [[-1.12,.38,.36,.14,.42],[1.1,.38,.36,.14,.42]]);
    sh.panel(paint, [[.15,.48,.36,.14,.38],[1.08,.48,.36,.14,.38]]);
    sh.panel(trim, [[.24,.6,.36,.045,.3],[1.0,.6,.36,.045,.3]]);
    lt.panel(light, [[.28,.54,.72,.035,.04],[.98,.54,.72,.035,.04]]);
    for (const x of [-0.82, 0, 0.82]) {
      sh.panel(steel, [[x-.24,.46,-.46,.38,.24],[x+.24,.46,-.46,.38,.24]]);
      sh.panel(deep, [[x-.22,.82,-.46,.07,.2],[x+.22,.82,-.46,.07,.2]]);
      lt.panel(amber, [[x-.25,.66,-.46,.035,.245],[x+.25,.66,-.46,.035,.245]]);
    }
    g.add(sh.mesh(), lt.mesh(true));
    const beacon = sph(0.05, 0xff6a5c, 0, 0.94, -0.46, { em: 0xff6a5c, emi: 2.2 });
    g.add(beacon);
    g.userData.bob = { obj: beacon, y: 0.94 };
    const hopper = cone(0.38, 0.52, 0xd8a83c, -0.62, 0.52, 0.38, { seg: 8 });
    hopper.rotation.x = Math.PI; g.add(hopper);
    g.add(box(1.1, 0.08, 0.06, 0xffffff, -0.58, 0.14, 0.82, { map: tex(skin('haz'), 1.5, 0.4) }));
    return g;
  },
  barracks(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(2, 2, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.76,.26,-.04,.2,.66],[.76,.26,-.04,.2,.66]]);
    sh.panel(deep, [[-.68,.44,-.06,.18,.6],[.68,.44,-.06,.18,.6]]);
    sh.panel(paint, [[-.56,.58,-.1,.1,.52],[.56,.58,-.1,.1,.52]]);
    sh.panel(trim, [[-.48,.66,-.1,.04,.44],[.48,.66,-.1,.04,.44]]);
    sh.panel(steel, [[-.44,.32,.6,.22,.16],[.44,.32,.6,.22,.16]]);
    lt.panel(light, [[-.48,.58,.46,.035,.04],[.48,.58,.46,.035,.04]]);
    lt.panel(light, [[-.26,.5,.68,.025,.05],[.26,.5,.68,.025,.05]]);
    g.add(sh.mesh(), lt.mesh(true));
    g.add(box(0.38, 0.34, 0.06, 0x0e1824, 0, 0.24, 0.72));
    g.add(cyl(0.025, 0.03, 0.8, steel, 0.58, 0.48, 0.52));
    g.add(box(0.28, 0.16, 0.02, ACCENT[side], 0.73, 0.78, 0.52, { em: ACCENT[side], emi: 0.9 }));
    return g;
  },
  factory(side) {
    const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
    const g = slab(3, 3, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-1.24,.34,-.08,.28,.96],[1.24,.34,-.08,.28,.96]]);
    sh.panel(deep, [[-1.12,.54,-.1,.22,.88],[1.12,.54,-.1,.22,.88]]);
    for (const x of [-0.74, 0, 0.74]) {
      sh.panel(steel, [[x-.26,.76,-.1,.15,.84],[x+.26,.76,-.1,.15,.84]]);
      sh.panel(paint, [[x-.18,.88,-.1,.05,.72],[x+.18,.88,-.1,.05,.72]]);
    }
    sh.panel(trim, [[-1.08,.62,.86,.1,.14],[1.08,.62,.86,.1,.14]]);
    lt.panel(light, [[-.96,.68,.95,.035,.06],[.96,.68,.95,.035,.06]]);
    lt.panel(amber, [[-.6,.54,.96,.03,.04],[.6,.54,.96,.03,.04]]);
    for (const x of [-0.95, 0.95]) {
      sh.panel(steel, [[x-.12,.86,-.78,.3,.12],[x+.12,.86,-.78,.3,.12]]);
    }
    g.add(sh.mesh(), lt.mesh(true));
    g.add(box(0.96, 0.44, 0.07, 0x0e1824, 0, 0.28, 0.96));
    g.add(box(1.06, 0.09, 0.09, 0xffffff, 0, 0.52, 0.96, { map: tex(skin('haz'), 1.4, 0.5) }));
    // 战车工厂顶部悬浮旋转全息坦克投影（科技感核心视觉锚点）
    const holo = new THREE.Group();
    holo.position.set(0, 1.32, -0.08);
    const hMat = new THREE.MeshBasicMaterial({ color: ACCENT[side], wireframe: true, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    holo.add(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.42), hMat));
    const hTur = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.28), hMat);
    hTur.position.set(-0.04, 0.14, 0);
    const hGun = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.52, 6), hMat);
    hGun.rotation.z = -Math.PI / 2; hGun.position.set(0.32, 0.15, 0);
    holo.add(hTur, hGun);
    g.add(holo);
    g.userData.spin = { obj: holo, speed: 0.95 };
    g.userData.smokeStacks = [{ x: -0.95, y: 1.15, z: -0.78 }, { x: 0.95, y: 1.15, z: -0.78 }];
    return g;
  },
  radar(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(2, 2, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.68,.24,0,.18,.64],[.68,.24,0,.18,.64]]);
    sh.panel(deep, [[-.52,.42,0,.16,.5],[.52,.42,0,.16,.5]]);
    sh.panel(paint, [[-.38,.56,0,.09,.38],[.38,.56,0,.09,.38]]);
    lt.panel(light, [[-.54,.44,0,.03,.52],[.54,.44,0,.03,.52]]);
    g.add(sh.mesh(), lt.mesh(true));
    g.add(cyl(0.1, 0.14, 0.42, steel, 0, 0.72, 0));
    const dish = new THREE.Group(); dish.position.set(0, 0.98, 0);
    const bowl = sph(0.44, trim, 0, 0, 0, { seg: 14 });
    bowl.scale.y = 0.42; dish.add(bowl);
    dish.add(cyl(0.03, 0.04, 0.34, steel, 0.22, 0.14, 0, { rz: -0.6 }));
    dish.add(sph(0.06, ACCENT[side], 0.35, 0.24, 0, { em: ACCENT[side], emi: 2.0 }));
    // 旋转全息雷达探测光锥
    const scanCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.35, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: ACCENT[side], transparent: true, opacity: 0.18, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    scanCone.rotation.z = -Math.PI / 2 - 0.12;
    scanCone.position.set(0.95, 0.48, 0);
    dish.add(scanCone);
    dish.rotation.z = -0.45;
    g.add(dish);
    g.userData.spin = { obj: dish, speed: 1.35 };
    return g;
  },
  repair(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(2, 2, side), sh = new Shell(), lt = new Shell();
    for (const [px, pz] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]]) {
      sh.panel(steel, [[px-.1,.36,pz,.3,.1],[px+.1,.36,pz,.3,.1]]);
      lt.panel(light, [[px-.11,.56,pz,.04,.11],[px+.11,.56,pz,.04,.11]]);
    }
    sh.panel(carbon, [[-.92,.68,0,.07,.92],[.92,.68,0,.07,.92]]);
    sh.panel(paint, [[-.76,.74,0,.04,.76],[.76,.74,0,.04,.76]]);
    g.add(sh.mesh(), lt.mesh(true));
    const arm = new THREE.Group(); arm.position.set(0, 0.74, 0);
    arm.add(cyl(0.07, 0.1, 0.28, steel, 0, 0.14, 0));
    const head = new THREE.Group();
    head.add(box(0.16, 0.1, 0.16, carbon, 0, -0.08, 0));
    head.add(cyl(0.04, 0.04, 0.08, 0x7df9ff, 0, -0.17, 0, { em: 0x7df9ff, emi: 2.4 }));
    arm.add(head);
    g.add(arm);
    g.userData.spin = { obj: arm, speed: 0.65 };
    g.userData.bob = { obj: head, y: 0 };
    return g;
  },
  tesla(side) {
    const { paint, deep, steel, carbon, light } = palette(side);
    const g = slab(1, 1, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.4,.2,0,.14,.4],[.4,.2,0,.14,.4]]);
    sh.panel(deep, [[-.28,.34,0,.1,.28],[.28,.34,0,.1,.28]]);
    lt.panel(light, [[-.32,.34,0,.025,.3],[.32,.34,0,.025,.3]]);
    g.add(sh.mesh(), lt.mesh(true));
    g.add(cyl(0.1, 0.15, 0.62, 0x9c5540, 0, 0.52, 0));
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.22 - i * 0.045, 0.03, 8, 18), mat(0xd8a848, { metal: 0.7, rough: 0.3 }));
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.38 + i * 0.17;
      g.add(r);
    }
    const orb = sph(0.18, 0x8fd4ff, 0, 1.04, 0, { em: 0x8fd4ff, emi: 2.8 });
    const arcRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.018, 6, 18), new THREE.MeshBasicMaterial({ color: 0x7ef7ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    arcRing1.position.y = 1.04;
    const arcRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.015, 6, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
    arcRing2.position.y = 1.04;
    arcRing2.rotation.x = Math.PI / 2;
    g.add(orb, arcRing1, arcRing2);
    g.userData.bob = { obj: orb, y: 1.04 };
    g.userData.orb = orb;
    g.userData.spinRings = [arcRing1, arcRing2];
    return g;
  },
  outpost(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(2, 2, side), sh = new Shell(), lt = new Shell();
    // 科幻前线能源中继站（替代旧木箱/沙土岗楼）
    sh.panel(carbon, [[-.76,.26,.16,.2,.58],[.8,.26,.16,.2,.58]]);
    sh.panel(steel, [[-.15,.4,.2,.22,.5],[.74,.4,.2,.22,.5]]);
    sh.panel(paint, [[-.08,.56,.2,.08,.44],[.68,.56,.2,.08,.44]]);
    sh.panel(trim, [[0,.64,.2,.04,.34],[.6,.64,.2,.04,.34]]);
    // 通讯瞭望塔
    sh.panel(deep, [[-.72,.58,-.46,.52,.22],[-.34,.58,-.46,.52,.22]]);
    sh.panel(trim, [[-.76,1.1,-.46,.16,.28],[-.3,1.1,-.46,.16,.28]]);
    lt.panel(light, [[-.77,1.1,-.46,.05,.29],[-.29,1.1,-.46,.05,.29]]);
    lt.panel(light, [[.04,.58,.66,.04,.04],[.62,.58,.66,.04,.04]]);
    g.add(sh.mesh(), lt.mesh(true));
    g.add(antenna(0.66, 0.66, -0.52, 0.55));
    return g;
  },
  laser(side) {
    const { paint, trim, deep, steel, carbon, light } = palette(side);
    const g = slab(1, 1, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.4,.2,0,.14,.4],[.4,.2,0,.14,.4]]);
    sh.panel(deep, [[-.3,.34,0,.12,.3],[.3,.34,0,.12,.3]]);
    sh.panel(paint, [[-.22,.44,0,.06,.22],[.22,.44,0,.06,.22]]);
    lt.panel(light, [[-.32,.32,0,.03,.32],[.32,.32,0,.03,.32]]);
    g.add(sh.mesh(), lt.mesh(true));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      g.add(box(0.06, 0.36, 0.06, steel, Math.cos(a) * 0.24, 0.34, Math.sin(a) * 0.24));
    }
    const crystal = oct(0.19, 0x7df9ff, 0, 0.64, 0, { em: 0x7df9ff, emi: 2.3 });
    g.add(crystal);
    g.userData.bob = { obj: crystal, y: 0.64 };
    return g;
  },
  sam(side) {
    const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
    const g = slab(1, 1, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.4,.18,0,.12,.4],[.4,.18,0,.12,.4]]);
    sh.panel(deep, [[-.3,.3,0,.1,.3],[.3,.3,0,.1,.3]]);
    lt.panel(light, [[-.32,.28,0,.025,.32],[.32,.28,0,.025,.32]]);
    g.add(sh.mesh(), lt.mesh(true));
    for (const [dx, dz] of [[-0.14, -0.14], [-0.14, 0.14], [0.14, -0.14], [0.14, 0.14]]) {
      const t = cyl(0.072, 0.072, 0.52, trim, dx, 0.46, dz);
      t.rotation.x = dz * 0.7; t.rotation.z = -dx * 0.7;
      g.add(t);
      g.add(cone(0.072, 0.11, 0xff4c38, dx - dx * 0.24, 0.69, dz - dz * 0.24, { em: 0xff4c38, emi: 0.8 }));
    }
    const radar = new THREE.Group(); radar.position.set(0, 0.66, 0);
    radar.add(cyl(0.025, 0.035, 0.09, steel, 0, 0, 0));
    radar.add(box(0.32, 0.025, 0.1, trim, 0, 0.05, 0));
    radar.add(box(0.025, 0.025, 0.32, trim, 0, 0.05, 0));
    g.add(radar);
    g.userData.spin = { obj: radar, speed: 1.8 };
    return g;
  },
  railgun(side) {
    const { paint, trim, deep, steel, carbon, light, amber } = palette(side);
    const g = slab(1, 1, side), sh = new Shell(), lt = new Shell();
    sh.panel(carbon, [[-.4,.2,0,.14,.4],[.4,.2,0,.14,.4]]);
    sh.panel(deep, [[-.32,.32,0,.1,.32],[.32,.32,0,.1,.32]]);
    g.add(sh.mesh(), lt.mesh(true));
    const tur = new THREE.Group(); tur.position.set(-0.08, 0.38, 0);
    const tsh = new Shell(), tlt = new Shell();
    tsh.panel(paint, [[-.28,.08,0,.1,.22],[.16,.12,0,.1,.18]]);
    tsh.panel(steel, [[.02,.14,-.1,.04,.045],[.82,.35,-.1,.035,.04]]);
    tsh.panel(steel, [[.02,.14,.1,.04,.045],[.82,.35,.1,.035,.04]]);
    tlt.panel(amber, [[.06,.16,0,.028,.055],[.78,.34,0,.022,.045]]);
    tur.add(tsh.mesh(), tlt.mesh(true));
    g.add(tur);
    g.userData.turret = tur;
    return g;
  },
};

// ================= 地表装饰（按四张地图生态定制：松林/阔叶/灌木/柱状玄武岩/晶簇矿脉与专属地标） =================

const FOLIAGE_PALETTE = {
  standard: {
    trunk: 0x3b2c1e,
    pine: [0x172c18, 0x203c20, 0x2c4e26, 0x3b602f],
    broad: [0x213d1f, 0x2d4f26, 0x1b341a, 0x385e2d, 0x274623],
    bush: [0x254020, 0x315229, 0x1e361a, 0x3e6232],
    grass: [0x3d542d, 0x4d6435, 0x5d6a3c],
  },
  river: {
    trunk: 0x362a20,
    pine: [0x112b20, 0x193f2c, 0x235438, 0x306a45],
    broad: [0x183d29, 0x245236, 0x133322, 0x2f6442, 0x1e4830],
    bush: [0x1c422c, 0x285639, 0x163624, 0x356947],
    grass: [0x2d5839, 0x3c6b45, 0x4c744d],
  },
  maze: {
    trunk: 0x292222,
    pine: [0x1c211d, 0x262c24, 0x32372a, 0x414432],
    broad: [0x252822, 0x343227, 0x1d201c, 0x423a29, 0x2c2b23],
    bush: [0x282b22, 0x363628, 0x1f221d, 0x453d2a],
    grass: [0x3b3d2d, 0x4b4731, 0x584a34],
  },
  plains: {
    trunk: 0x4a3824,
    pine: [0x2c401c, 0x3d5222, 0x566427, 0x74732d],
    broad: [0x4c5822, 0x6f6828, 0x3b481d, 0x8b6e2c, 0x5e5d24],
    bush: [0x445222, 0x5e6228, 0x36441c, 0x776b2d],
    grass: [0x58662e, 0x707434, 0x887d3c],
  },
};

function foliagePal(mapType) {
  return FOLIAGE_PALETTE[mapType] || FOLIAGE_PALETTE.standard;
}

// 战术寒带松（按地图生态自动切换翠绿/焦褐/金秋针叶配色）
export function makeTree(mapType = 'standard') {
  const pal = foliagePal(mapType);
  const g = new THREE.Group();
  const trunk = cyl(0.025, 0.058, 0.34, pal.trunk, 0, 0.16, 0, { seg: 7, rough: 0.95, metal: 0.0, noWear: true });
  g.add(trunk);
  const tiers = [
    { r: 0.25, h: 0.30, y: 0.34, x: 0.01, z: -0.01, col: pal.pine[0], tilt: 0.04 },
    { r: 0.21, h: 0.28, y: 0.50, x: -0.02, z: 0.015, col: pal.pine[1], tilt: -0.05 },
    { r: 0.16, h: 0.25, y: 0.65, x: 0.015, z: 0.01, col: pal.pine[2], tilt: 0.04 },
    { r: 0.10, h: 0.22, y: 0.78, x: 0, z: -0.01, col: pal.pine[3], tilt: -0.03 },
  ];
  for (const t of tiers) {
    const m = cone(t.r, t.h, t.col, t.x, t.y, t.z, { seg: 7, rough: 0.92, metal: 0.0, noWear: true });
    m.rotation.z = t.tilt;
    m.rotation.y = t.y * 4;
    g.add(m);
  }
  return g;
}
// 集群阔叶林木（按地图生态配色：河谷翠绿 / 草原金秋 / 峡谷焦橄榄）
export function makeTree2(mapType = 'standard') {
  const pal = foliagePal(mapType);
  const g = new THREE.Group();
  g.add(cyl(0.028, 0.062, 0.32, pal.trunk, 0, 0.15, 0, { seg: 7, rough: 0.95, metal: 0.0, noWear: true }));
  const branch = cyl(0.016, 0.028, 0.20, pal.trunk, 0.05, 0.28, 0.02, { seg: 6, rz: -0.52, rough: 0.95, metal: 0.0, noWear: true });
  g.add(branch);
  const lobes = [
    [0.17, pal.broad[0], 0, 0.40, 0, [1.18, 0.78, 1.1]],
    [0.14, pal.broad[1], 0.11, 0.45, 0.06, [1.05, 0.82, 1.05]],
    [0.13, pal.broad[2], -0.10, 0.38, -0.07, [1.12, 0.76, 1.08]],
    [0.12, pal.broad[3], 0.02, 0.53, -0.04, [1.08, 0.72, 1.02]],
    [0.10, pal.broad[4], -0.06, 0.48, 0.09, [0.95, 0.78, 1.12]],
  ];
  for (const [r, col, x, y, z, sc] of lobes) {
    const m = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 0),
      mat(col, { rough: 0.92, metal: 0.0, noWear: true, flat: true }),
    );
    m.position.set(x, y, z);
    m.scale.set(...sc);
    m.rotation.set(x * 3, y * 5, z * 4);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

// 3D 草簇/野灌丛（按地图生态配色）
export function makeGrassTuft(mapType = 'standard') {
  const cols = foliagePal(mapType).grass;
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.055, 0.24, 3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const m = new THREE.Mesh(bladeGeo, mat(cols[i % cols.length], { rough: 0.95, metal: 0.0, noWear: true, flat: true }));
    m.position.set(Math.cos(a) * 0.07, 0.10, Math.sin(a) * 0.07);
    m.rotation.set(Math.sin(a) * 0.32, a, -Math.cos(a) * 0.32);
    m.scale.set(0.8 + (i % 2) * 0.35, 0.75 + (i % 3) * 0.22, 0.55);
    g.add(m);
  }
  return g;
}

// 河岸芦苇与香蒲丛（紧贴水岸湿地生长，配合 GPU 微风摇曳，打破生硬岸线）
export function makeReeds() {
  const g = new THREE.Group();
  const stalkGeo = new THREE.CylinderGeometry(0.008, 0.018, 0.42, 4);
  const headGeo = new THREE.CylinderGeometry(0.022, 0.020, 0.10, 5);
  const stalkMatA = mat(0x3a522a, { rough: 0.92, metal: 0.0, noWear: true, flat: true });
  const stalkMatB = mat(0x4e6632, { rough: 0.92, metal: 0.0, noWear: true, flat: true });
  const headMat = mat(0x4f351e, { rough: 0.96, metal: 0.0, noWear: true, flat: true });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    const rad = 0.04 + (i % 3) * 0.055;
    const h = 0.78 + (i % 4) * 0.16;
    const stalk = new THREE.Mesh(stalkGeo, i % 2 ? stalkMatA : stalkMatB);
    stalk.position.set(Math.cos(a) * rad, 0.19 * h, Math.sin(a) * rad);
    stalk.scale.set(1, h, 1);
    stalk.rotation.set(Math.sin(a) * 0.24, a, -Math.cos(a) * 0.24);
    g.add(stalk);
    if (i < 3) {
      const tip = new THREE.Mesh(headGeo, headMat);
      tip.position.set(Math.cos(a) * (rad + 0.05), 0.34 * h, Math.sin(a) * (rad + 0.05));
      tip.rotation.copy(stalk.rotation);
      g.add(tip);
    }
  }
  return g;
}

// 低矮林缘灌木丛（按地图生态配色）
export function makeBush(mapType = 'standard') {
  const bc = foliagePal(mapType).bush;
  const g = new THREE.Group();
  const lobes = [
    [0.14, bc[0], 0, 0.10, 0, [1.22, 0.72, 1.12]],
    [0.11, bc[1], 0.10, 0.09, 0.05, [1.05, 0.68, 1.0]],
    [0.10, bc[2], -0.09, 0.08, -0.06, [1.1, 0.66, 1.05]],
    [0.09, bc[3], 0.02, 0.15, -0.03, [0.95, 0.62, 0.92]],
  ];
  for (const [r, col, x, y, z, sc] of lobes) {
    const m = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 0),
      mat(col, { rough: 0.94, metal: 0.0, noWear: true, flat: true }),
    );
    m.position.set(x, y, z);
    m.scale.set(...sc);
    m.rotation.set(x * 4, y * 7, z * 5);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

// 岸边/岩麓碎砾石群（微尺度地面碎石细节，显著强化近景自然过渡）
export function makePebbles() {
  const g = new THREE.Group();
  const stones = [
    [0.085, 0x5c6066, 0, 0.035, 0, [1.3, 0.55, 1.0]],
    [0.062, 0x4b4f56, 0.14, 0.026, 0.08, [1.1, 0.48, 0.9]],
    [0.055, 0x6b6d6e, -0.11, 0.024, -0.07, [1.2, 0.45, 1.15]],
    [0.045, 0x51545a, 0.06, 0.020, -0.13, [0.95, 0.52, 1.2]],
  ];
  for (const [r, col, x, y, z, sc] of stones) {
    const m = new THREE.Mesh(
      new THREE.DodecahedronGeometry(r, 0),
      mat(col, { rough: 0.94, metal: 0.04, noWear: true, flat: true }),
    );
    m.position.set(x, y, z);
    m.scale.set(...sc);
    m.rotation.set(x * 5, z * 7, y * 4);
    g.add(m);
  }
  return g;
}

// 战术混凝土防撞护墩（Jersey Barrier：倒梯形混凝土主体 + 顶缘琥珀警示反光条，用于桥头与前哨防线）
export function makeBarrier() {
  const g = new THREE.Group();
  g.add(box(0.56, 0.11, 0.22, 0x767a7d, 0, 0.055, 0, { rough: 0.92, metal: 0.06 }));
  g.add(box(0.54, 0.17, 0.12, 0x868b8e, 0, 0.17, 0, { rough: 0.88, metal: 0.08 }));
  g.add(box(0.55, 0.035, 0.13, 0xd8a234, 0, 0.265, 0, { rough: 0.55, metal: 0.18, em: 0x8c5a08, emi: 0.35 }));
  return g;
}

// 基地/桥头工业探照灯柱（深钢立杆 + 悬臂灯罩 + 高亮琥珀灯芯，点亮军事据点氛围）
export function makeLightPost() {
  const g = new THREE.Group();
  g.add(box(0.16, 0.06, 0.16, 0x3b444d, 0, 0.03, 0, { rough: 0.75, metal: 0.45 }));
  g.add(cyl(0.026, 0.038, 1.05, 0x45505c, 0, 0.54, 0, { seg: 6, rough: 0.52, metal: 0.55 }));
  g.add(box(0.24, 0.04, 0.06, 0x3a434e, 0.10, 1.06, 0, { rough: 0.5, metal: 0.6 }));
  g.add(box(0.14, 0.05, 0.10, 0xffe4a0, 0.18, 1.02, 0, { rough: 0.2, metal: 0.1, em: 0xffb84d, emi: 2.8 }));
  return g;
}

// ================= 战场道具（纯装饰，不占格） =================

// 弹药木箱
export function makeCrate() {
  const g = new THREE.Group();
  g.add(box(0.34, 0.26, 0.28, 0xffffff, 0, 0.13, 0, { map: tex(skin('planks'), 1, 1) }));
  g.add(box(0.36, 0.03, 0.3, 0x6a4e2c, 0, 0.06, 0));             // 竖向加固条
  g.add(box(0.36, 0.03, 0.3, 0x6a4e2c, 0, 0.22, 0));
  return g;
}
// 军绿油桶
export function makeBarrel() {
  const g = new THREE.Group();
  g.add(cyl(0.1, 0.1, 0.28, 0x5a6b4a, 0, 0.14, 0, { seg: 12 }));
  g.add(cyl(0.105, 0.105, 0.02, 0x3c4432, 0, 0.08, 0, { seg: 12 }));
  g.add(cyl(0.105, 0.105, 0.02, 0x3c4432, 0, 0.2, 0, { seg: 12 }));
  g.add(cyl(0.03, 0.03, 0.02, 0x2c343e, 0.05, 0.29, 0.03));
  return g;
}
// 沙袋掩体（3+2 叠层）
export function makeSandbags() {
  const g = new THREE.Group();
  const bag = (x, y, z) => {
    const b = sph(0.085, 0x9a8a62, x, y, z, { seg: 8 });
    b.scale.set(1.2, 0.5, 0.75);
    b.rotation.y = (Math.random() - 0.5) * 0.3;
    return b;
  };
  for (let i = 0; i < 3; i++) g.add(bag(-0.14 + i * 0.15, 0.05, 0));
  for (let i = 0; i < 2; i++) g.add(bag(-0.07 + i * 0.15, 0.13, 0.01));
  g.add(bag(0, 0.2, -0.01));
  return g;
}
// 岩石露头（按地图生态定制：玄武峡谷=六棱柱状玄武岩峰+熔岩暗缝 / 战火草原=暖色层叠砂岩 / 矿区与河谷=棱角花岗岩）
export function makeRock(mapType = 'standard') {
  const g = new THREE.Group();
  if (mapType === 'maze') {
    // 标志性六棱柱状玄武岩柱群（玄武峡谷专属地貌轮廓！）
    const cols = [
      [0.14, 0.68, 0, 0.34, 0, 0x2f313e],
      [0.12, 0.50, 0.17, 0.25, 0.09, 0x272936],
      [0.11, 0.44, -0.16, 0.22, 0.10, 0x383948],
      [0.10, 0.36, 0.04, 0.18, -0.17, 0x2a2c3a],
      [0.09, 0.28, -0.11, 0.14, -0.12, 0x3c3d4c],
    ];
    for (const [r, h, x, y, z, col] of cols) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.92, r, h, 6),
        mat(col, { rough: 0.86, metal: 0.14, noWear: true, flat: true }),
      );
      m.position.set(x, y, z);
      m.rotation.y = x * 5 + z * 3;
      m.castShadow = true;
      g.add(m);
    }
    // 岩底地热暗红余烬微缝（低调但极有辨识度）
    const seam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.22, 0.06, 6),
      mat(0xff5218, { rough: 0.4, metal: 0.1, em: 0xd93a0c, emi: 1.5, noWear: true, flat: true }),
    );
    seam.position.set(0.02, 0.04, 0.02);
    g.add(seam);
    return g;
  }
  const palette = mapType === 'plains'
    ? [0x7c705b, 0x675c4a, 0x8e8068]
    : mapType === 'river'
      ? [0x4c585a, 0x3d484b, 0x5c6a6b]
      : [0x525760, 0x41464e, 0x63696f];
  const main = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 0), mat(palette[0], { rough: 0.92, metal: 0.06, noWear: true, flat: true }));
  main.position.set(0, 0.15, 0);
  main.scale.set(1.28, 0.90, 1.06);
  main.rotation.set(0.2, 0.4, 0.15);
  main.castShadow = true;
  const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), mat(palette[1], { rough: 0.95, metal: 0.04, noWear: true, flat: true }));
  sub.position.set(0.19, 0.09, 0.11);
  sub.scale.set(1.14, 0.72, 0.95);
  sub.rotation.set(-0.3, 1.1, 0.2);
  sub.castShadow = true;
  const ridge = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), mat(palette[2], { rough: 0.90, metal: 0.06, noWear: true, flat: true }));
  ridge.position.set(-0.14, 0.10, -0.09);
  ridge.scale.set(1.05, 0.78, 1.15);
  ridge.rotation.set(0.4, -0.7, -0.2);
  ridge.castShadow = true;
  g.add(main, sub, ridge);
  return g;
}

// ================= 四张地图专属标志性 3D 地标（纯装饰，不占通行格） =================

// 工业矿区专属地标：废旧采矿储罐与钢桁矿运井架
export function makeMineDerrick() {
  const g = new THREE.Group();
  const steel = 0x4e5760, rust = 0x6e4a38;
  // 混凝土地基与卧式工业储油罐
  g.add(box(0.84, 0.08, 0.62, 0x686b6c, 0, 0.04, 0, { rough: 0.92 }));
  const tank = cyl(0.15, 0.15, 0.56, rust, -0.14, 0.24, 0.10, { seg: 10, rz: Math.PI / 2, rough: 0.72, metal: 0.42 });
  g.add(tank);
  g.add(box(0.06, 0.16, 0.22, steel, -0.30, 0.14, 0.10));
  g.add(box(0.06, 0.16, 0.22, steel, 0.02, 0.14, 0.10));
  // 钢桁井架四柱 + 顶梁 + 琥珀工业警示灯
  for (const [sx, sz] of [[0.14, -0.16], [0.36, -0.16], [0.14, 0.08], [0.36, 0.08]]) {
    g.add(box(0.045, 0.88, 0.045, steel, sx, 0.48, sz, { rough: 0.55, metal: 0.58 }));
  }
  g.add(box(0.28, 0.06, 0.30, 0x5c6770, 0.25, 0.92, -0.04, { rough: 0.5, metal: 0.6 }));
  g.add(box(0.26, 0.04, 0.26, 0xd8a234, 0.25, 0.52, -0.04, { rough: 0.55 }));
  g.add(cyl(0.045, 0.055, 0.10, 0xffc864, 0.25, 1.00, -0.04, { seg: 8, em: 0xff921e, emi: 2.6 }));
  return g;
}

// 玄武峡谷专属地标：装甲黑曜石隘口警示灯塔（红橙高亮导航信标）
export function makeCanyonPylon() {
  const g = new THREE.Group();
  g.add(cyl(0.18, 0.26, 0.22, 0x2e313d, 0, 0.11, 0, { seg: 6, rough: 0.85, metal: 0.35 }));
  g.add(cyl(0.08, 0.14, 1.05, 0x3b404e, 0, 0.70, 0, { seg: 6, rough: 0.58, metal: 0.55 }));
  g.add(cyl(0.14, 0.14, 0.08, 0x242832, 0, 1.15, 0, { seg: 6, rough: 0.5, metal: 0.65 }));
  // 炽红地热/航道警示晶核
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.13, 0),
    mat(0xff7838, { rough: 0.2, metal: 0.2, em: 0xff4c18, emi: 3.0, flat: true }),
  );
  core.position.set(0, 1.32, 0);
  g.add(core);
  return g;
}

// 战火草原专属地标 1：钢铁“捷克刺猬”反坦克拒马（经典战壕防线细节）
export function makeHedgehog() {
  const g = new THREE.Group();
  const m = mat(0x4c4842, { rough: 0.68, metal: 0.62 });
  for (const [rx, ry, rz] of [[0.78, 0, 0.55], [-0.78, 0.4, -0.55], [0.25, 1.1, -0.92]]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.055), m);
    beam.position.set(0, 0.20, 0);
    beam.rotation.set(rx, ry, rz);
    beam.castShadow = true;
    g.add(beam);
  }
  return g;
}

// 战火草原专属地标 2：炮火摧毁的断壁残垣（带钢筋露头与砖石碎块）
export function makeRuinedWall() {
  const g = new THREE.Group();
  g.add(box(0.86, 0.34, 0.16, 0x7c7466, 0, 0.17, 0, { rough: 0.94, metal: 0.04 }));
  g.add(box(0.38, 0.22, 0.15, 0x6f685b, -0.22, 0.42, 0, { rough: 0.95 }));
  g.add(box(0.18, 0.14, 0.14, 0x867d6e, 0.24, 0.36, 0, { rough: 0.95 }));
  // 外露钢筋与崩落碎砖
  g.add(cyl(0.012, 0.012, 0.24, 0x3b3835, -0.05, 0.48, 0, { seg: 4, rz: 0.35 }));
  g.add(cyl(0.012, 0.012, 0.20, 0x3b3835, 0.14, 0.40, 0.02, { seg: 4, rz: -0.42 }));
  g.add(box(0.16, 0.07, 0.14, 0x6c6558, 0.18, 0.035, 0.20, { rough: 0.95 }));
  g.add(box(0.12, 0.06, 0.12, 0x787062, -0.26, 0.03, -0.18, { rough: 0.95 }));
  return g;
}

// ================= 赏心悦目自然生态：雪松、水岸垂柳、野花草甸、荷叶睡莲、梅花鹿、白天鹅与基地地勤人物 =================

// 雪山寒松（高海拔山坡/雪景专属：深翠针叶冠叠覆洁白积雪顶）
export function makeSnowPine() {
  const g = new THREE.Group();
  g.add(cyl(0.026, 0.060, 0.34, 0x342a22, 0, 0.16, 0, { seg: 7, rough: 0.95, metal: 0.0, noWear: true }));
  const tiers = [
    [0.26, 0.30, 0.34, 0x183024],
    [0.21, 0.27, 0.50, 0x224231],
    [0.16, 0.24, 0.65, 0x2b503c],
    [0.10, 0.20, 0.78, 0x355e47],
  ];
  for (const [r, h, y, col] of tiers) {
    g.add(cone(r, h, col, 0, y, 0, { seg: 7, rough: 0.92, metal: 0.0, noWear: true }));
    // 上表面薄雪冠
    const cap = cone(r * 0.82, h * 0.48, 0xd8e8f4, 0, y + h * 0.28, 0, { seg: 7, rough: 0.72, metal: 0.04, noWear: true });
    g.add(cap);
  }
  return g;
}

// 水岸垂柳（柔和弯干 + 翠绿垂丝叶幕，紧贴河岸与湖湾轻拂水面）
export function makeWillow() {
  const g = new THREE.Group();
  const trunk = cyl(0.032, 0.068, 0.44, 0x4b3b28, 0, 0.21, 0, { seg: 7, rz: 0.12, rough: 0.94, metal: 0.0, noWear: true });
  g.add(trunk);
  const canopyCols = [0x2d5e32, 0x3a723d, 0x4b8546];
  // 丰盈圆润柳冠
  for (const [r, x, y, z, ci] of [[0.22, 0.04, 0.56, 0, 0], [0.18, 0.16, 0.50, 0.10, 1], [0.17, -0.10, 0.50, -0.09, 2], [0.15, 0.02, 0.64, -0.06, 1]]) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(canopyCols[ci], { rough: 0.90, metal: 0.0, noWear: true, flat: true }));
    m.position.set(x, y, z);
    m.scale.set(1.2, 0.78, 1.15);
    m.castShadow = true;
    g.add(m);
  }
  // 7 条柔垂柳丝帘
  const drapeMat = mat(0x467e42, { rough: 0.92, metal: 0.0, noWear: true, flat: true });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rad = 0.20 + (i % 2) * 0.06;
    const d = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.42, 4), drapeMat);
    d.rotation.x = Math.PI; // 尖端朝下轻垂
    d.position.set(0.04 + Math.cos(a) * rad, 0.34, Math.sin(a) * rad);
    g.add(d);
  }
  return g;
}

// 野花草甸（翠草底簇 + 金盏花/矢车菊/白雏菊，自然克制且赏心悦目）
export function makeWildflowers() {
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.045, 0.18, 3);
  const leafMat = mat(0x3b6232, { rough: 0.94, metal: 0.0, noWear: true, flat: true });
  const blooms = [0xffd858, 0x82ccff, 0xfff4e0, 0xffa8c2, 0xffe478];
  const flowerGeo = new THREE.OctahedronGeometry(0.032, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const r = 0.07 + (i % 2) * 0.07;
    const blade = new THREE.Mesh(bladeGeo, leafMat);
    blade.position.set(Math.cos(a) * r, 0.08, Math.sin(a) * r);
    blade.rotation.set(Math.sin(a) * 0.26, a, -Math.cos(a) * 0.26);
    g.add(blade);
    const fl = new THREE.Mesh(flowerGeo, mat(blooms[i], { rough: 0.65, metal: 0.0, em: blooms[i], emi: 0.22, noWear: true, flat: true }));
    fl.position.set(Math.cos(a) * (r + 0.025), 0.17 + (i % 2) * 0.04, Math.sin(a) * (r + 0.025));
    g.add(fl);
  }
  return g;
}

// 水上浮萍与荷花睡莲（点缀河湾与静谧湖面）
export function makeLilyPad() {
  const g = new THREE.Group();
  const padMat = mat(0x2c6e3b, { rough: 0.72, metal: 0.04, noWear: true });
  for (const [r, x, z, rot] of [[0.14, 0, 0, 0.4], [0.10, 0.18, 0.11, 2.2], [0.09, -0.14, 0.14, 4.1]]) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(r, 10, 0.25, Math.PI * 1.84), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = rot;
    pad.position.set(x, 0.015, z);
    g.add(pad);
  }
  // 一朵淡粉微光睡莲花
  const petalMat = mat(0xffc6da, { rough: 0.45, metal: 0.0, em: 0xff8cb4, emi: 0.35, noWear: true, flat: true });
  const lotus = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.065, 6), petalMat);
  lotus.rotation.x = Math.PI;
  lotus.position.set(0.01, 0.045, 0.01);
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), mat(0xffe066, { em: 0xffc830, emi: 0.6, noWear: true }));
  heart.position.set(0.01, 0.06, 0.01);
  g.add(lotus, heart);
  return g;
}

// 林间梅花鹿 / 草原羚羊（纯景观活态野生动物：可点头啃草、遇部队惊起慢跑）
export function makeDeer(stag = false) {
  const g = new THREE.Group();
  const coat = stag ? 0x9c6b42 : 0xb38252;
  const belly = 0xd9c2a0;
  const dark = 0x2f2218;
  // 躯干与白尾
  g.add(box(0.32, 0.14, 0.14, coat, 0, 0.25, 0, { rough: 0.9 }));
  g.add(box(0.06, 0.06, 0.06, 0xf2ece2, -0.17, 0.28, 0, { rough: 0.9 }));
  // 四条细腿（记录到 userData.legs 以便奔跑摆动）
  const legs = [];
  for (const [lx, lz] of [[0.11, -0.05], [0.11, 0.05], [-0.11, -0.05], [-0.11, 0.05]]) {
    const hip = new THREE.Group();
    hip.position.set(lx, 0.20, lz);
    const leg = box(0.032, 0.20, 0.032, belly, 0, -0.10, 0, { rough: 0.9 });
    const hoof = box(0.034, 0.03, 0.034, dark, 0, -0.19, 0);
    hip.add(leg, hoof);
    g.add(hip);
    legs.push(hip);
  }
  // 优雅脖颈与头角（userData.neck 用于低头吃草动画）
  const neck = new THREE.Group();
  neck.position.set(0.14, 0.30, 0);
  neck.add(box(0.075, 0.18, 0.075, coat, 0.04, 0.08, 0, { rough: 0.9 }));
  neck.add(box(0.12, 0.075, 0.072, coat, 0.09, 0.18, 0, { rough: 0.9 }));
  neck.add(box(0.03, 0.05, 0.02, coat, 0.05, 0.22, -0.045));
  neck.add(box(0.03, 0.05, 0.02, coat, 0.05, 0.22, 0.045));
  if (stag) {
    for (const sz of [-1, 1]) {
      const a1 = cyl(0.008, 0.012, 0.14, 0xd8cdb8, 0.06, 0.27, sz * 0.035, { seg: 4, rx: sz * 0.42, rz: -0.2 });
      const a2 = cyl(0.006, 0.009, 0.08, 0xd8cdb8, 0.09, 0.31, sz * 0.065, { seg: 4, rx: sz * 0.2, rz: 0.45 });
      neck.add(a1, a2);
    }
  }
  g.add(neck);
  g.userData = { legs, neck };
  return g;
}

// 河面游弋白天鹅（洁白流线体 + 弯曲长颈 + 橘黄嘴，漂浮于清澈河湾）
export function makeSwan() {
  const g = new THREE.Group();
  const white = 0xf4f8fc;
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mat(white, { rough: 0.58, metal: 0.02, noWear: true }));
  body.scale.set(1.45, 0.72, 0.88);
  body.position.set(0, 0.07, 0);
  const wingL = box(0.16, 0.06, 0.04, 0xe8eff6, -0.02, 0.11, -0.08, { rough: 0.6 });
  wingL.rotation.y = 0.15;
  const wingR = box(0.16, 0.06, 0.04, 0xe8eff6, -0.02, 0.11, 0.08, { rough: 0.6 });
  wingR.rotation.y = -0.15;
  const neck = cyl(0.022, 0.030, 0.16, white, 0.12, 0.16, 0, { seg: 6, rz: -0.25, rough: 0.55 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 5), mat(white, { rough: 0.55, noWear: true }));
  head.position.set(0.15, 0.24, 0);
  const beak = cone(0.018, 0.055, 0xff9224, 0.19, 0.235, 0, { seg: 5, rz: -Math.PI / 2 });
  g.add(body, wingL, wingR, neck, head, beak);
  return g;
}

// 基地活态地勤/桥头哨兵人物（高反光安全背心或军装 + 头盔 + 挥动指挥荧光棒/探照灯）
export function makeCrew(role = 'tech') {
  const g = new THREE.Group();
  const vest = role === 'tech' ? 0xf2b824 : 0x3b6ca8;
  const pants = 0x262d36;
  const legs = [];
  for (const lz of [-0.038, 0.038]) {
    const hip = new THREE.Group();
    hip.position.set(0, 0.13, lz);
    hip.add(box(0.048, 0.13, 0.048, pants, 0, -0.065, 0));
    g.add(hip);
    legs.push(hip);
  }
  g.add(box(0.08, 0.13, 0.12, vest, 0, 0.20, 0, { rough: 0.72 }));
  g.add(sph(0.048, role === 'tech' ? 0xf5d442 : 0x45586e, 0, 0.30, 0, { seg: 8 }));
  // 挥动荧光指挥棒（基地停机坪引导坦克/桥头执勤极有生机）
  const arm = new THREE.Group();
  arm.position.set(0.02, 0.24, 0.08);
  arm.add(box(0.035, 0.09, 0.035, vest, 0, -0.03, 0.02));
  const wand = cyl(0.011, 0.011, 0.11, 0xff9a2e, 0.03, 0.03, 0.04, { seg: 5, rz: -0.4, em: role === 'tech' ? 0xff9824 : 0x57e8ff, emi: 2.6 });
  arm.add(wand);
  g.add(arm);
  g.userData = { legs, arm };
  return g;
}
// 高纯金矿/泰伯利亚晶簇（暗黑玄武矿母座 + 7 支锐利多面金晶尖塔 + 矿脉微光核，近景极其出彩）
export function makeOre() {
  const g = new THREE.Group();
  const rockBase = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), mat(0x2f2924, { rough: 0.94, metal: 0.10, noWear: true, flat: true }));
  rockBase.position.set(0, 0.06, 0);
  rockBase.scale.set(1.40, 0.46, 1.30);
  const coreGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), mat(0xffc94d, { rough: 0.2, metal: 0.5, em: 0xffa824, emi: 0.95, noWear: true, flat: true }));
  coreGlow.position.set(0, 0.09, 0);
  coreGlow.scale.set(1.3, 0.45, 1.2);
  g.add(rockBase, coreGlow);
  const crystals = [
    [0.012, 0.072, 0.34, 0, 0.17, 0, 0.10, 0.2, -0.08, 0xf2c852, 0.68],
    [0.010, 0.058, 0.27, 0.12, 0.12, 0.06, 0.44, 1.1, -0.34, 0xffe07a, 0.78],
    [0.010, 0.054, 0.25, -0.11, 0.11, 0.08, -0.36, 2.2, 0.38, 0xe0a630, 0.58],
    [0.009, 0.048, 0.22, 0.05, 0.10, -0.12, -0.46, 0.6, -0.24, 0xffe48a, 0.82],
    [0.008, 0.042, 0.18, -0.09, 0.09, -0.08, 0.34, 1.8, 0.44, 0xd49626, 0.54],
    [0.007, 0.036, 0.16, 0.16, 0.07, -0.05, 0.56, 2.6, -0.52, 0xf8d464, 0.64],
    [0.007, 0.034, 0.15, -0.15, 0.07, 0.01, -0.54, 0.4, 0.48, 0xffe280, 0.72],
  ];
  for (const [rt, rb, h, x, y, z, rx, ry, rz, col, emi] of crystals) {
    const c = new THREE.Mesh(
      new THREE.CylinderGeometry(rt, rb, h, 6),
      mat(col, { rough: 0.18, metal: 0.78, em: col, emi, noWear: true, flat: true }),
    );
    c.position.set(x, y, z);
    c.rotation.set(rx, ry, rz);
    c.castShadow = true;
    g.add(c);
  }
  return g;
}

// 燃烧残骸（载具阵亡遗留）：炭化扭曲装甲车体 + 掀翻炮塔/歪斜驾驶室 + 炽热熔岩裂口 + 飞散碎甲板
export function makeWreck(heavy) {
  const g = new THREE.Group();
  const char = (w, h, d, x, y, z) => box(w, h, d, 0x1b1e23, x, y, z, { rough: 0.88, metal: 0.38 });
  if (heavy) {
    const hull = char(0.86, 0.18, 0.50, 0, 0.12, 0);
    hull.rotation.z = -0.06;
    g.add(hull);
    const skirt = char(0.76, 0.11, 0.08, 0.04, 0.08, 0.27);
    skirt.rotation.y = 0.12;
    g.add(skirt);
    const tur = char(0.38, 0.12, 0.38, -0.14, 0.25, 0.04);
    tur.rotation.z = 0.22; tur.rotation.y = 0.55; g.add(tur);      // 掀翻的炮塔
    const bend = char(0.56, 0.036, 0.036, 0.34, 0.21, 0.09);
    bend.rotation.z = 0.48; bend.rotation.y = 0.42; g.add(bend);   // 弯折炮管
  } else {
    g.add(char(0.72, 0.14, 0.44, 0, 0.10, 0));
    const cab = char(0.22, 0.18, 0.35, 0.30, 0.20, 0);
    cab.rotation.z = -0.25; g.add(cab);                            // 歪掉的驾驶室
  }
  // 散落焦黑碎甲片（地面细节叙事）
  for (const [dx, dz, ry, sc] of [[0.52, 0.28, 0.6, 1], [-0.48, -0.32, 1.9, 0.85], [0.22, -0.44, 2.4, 0.75]]) {
    const plate = char(0.22 * sc, 0.028, 0.14 * sc, dx, 0.03, dz);
    plate.rotation.y = ry; plate.rotation.z = 0.12;
    g.add(plate);
  }
  // 烧红发动机熔岩裂口（高自发光触发 HDR Bloom）
  for (const [ex, ey, ez, sx, sz, ry] of [[0.04, 0.19, 0.02, 0.16, 0.09, 0.4], [-0.18, 0.18, -0.08, 0.12, 0.06, 1.8], [0.20, 0.16, 0.10, 0.11, 0.05, 2.5]]) {
    const e = box(sx, 0.045, sz, 0xff7024, ex, ey, ez, { em: 0xff5a18, emi: 2.3 });
    e.rotation.y = ry;
    g.add(e);
  }
  return g;
}

// ================= 入口 =================

const UNIT_BUILDERS = { falcon, cheetah, tyrant, hunter, mlrs, longsword, aurora, reaper, harvester, mcv, ghost, titan, kirov, apoc, prism, mirage, carrier, gunship };

// 飞行单位悬停高度
const FLY_Y = { ghost: 1.05, reaper: 1.45, kirov: 2.2, gunship: 1.6, carrier: 2.8 };
const INFANTRY = new Set(['rifle', 'rocket', 'sniper', 'engineer']);

export function buildUnitModel(type, side) {
  const loaded = getLoadedModel('units', type, side);
  if (loaded) {
    if (FLY_Y[type]) loaded.position.y = FLY_Y[type];
    return loaded;
  }
  const g = (UNIT_BUILDERS[type] || (() => infantry(type, side)))(side);
  if (FLY_Y[type]) g.position.y = FLY_Y[type];
  g.scale.setScalar(type === 'falcon' ? .71 : INFANTRY.has(type) ? 1.48 : 1.16);
  return g;
}

export function buildBuildingModel(type, side) {
  const loaded = getLoadedModel('buildings', type, side);
  if (loaded) return loaded;
  const g = BUILDING_BUILDERS[type](side);
  // 建筑坐标对齐：模型中心在 footprint 中心
  return g;
}
