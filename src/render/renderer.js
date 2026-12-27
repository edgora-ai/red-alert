// Three.js 3D 渲染器：透视相机 + 3D 立体 PBR 地形 + 世界坐标迷雾 + HDR 后处理 + 粒子特效
// 地形/水面/迷雾由 terrain.js 驱动（纯程序化 PBR 贴图，零外部 CDN 依赖），实体为真实 3D 网格

import * as THREE from '../../vendor/three.module.min.js';
import { T, TICK_RATE, UNITS, BUILDINGS, UPGRADES, WEAPONS, ECON, POWERS, HERO_SKILLS, TERRAIN_RULES, buildTicks } from '../config.js';
import { getLang } from '../i18n.js';
import { visibleToPlayer, hasFullVision, isMirageDisguisedTree } from '../sim/visibility.js';
import { effectiveRange } from '../sim/combat.js';
import { entityOnHighGround } from '../sim/terrainOps.js';
import { cargoUsed } from '../sim/garrison.js';
import { isMineVisibleTo } from '../sim/mines.js';
import { PING_KINDS } from '../sim/teamplay.js';
import { computePlacementSynergy, computeHoverRangeVisual, computeHeroAuraAndSkillRings, collectSuperChargeSpireSpecs, collectSupportTetherSpecs } from './tacticalUx.js';
import {
  EXHAUST_PROFILE, trackStyleForTile, pickUnitBark, makeArchedBirdWingGeometry,
  StartledFlockSystem, ShellCasingSystem, WaterRippleSystem,
} from './livingWorld.js';
import {
  LivingWorldRegistry, FoliageActor, OreCrystalActor, PropActor,
} from './livingActors.js';
import {
  WreckManager, updateTurretPopFx, ConstructionRigSystem, buildUrbanRoadOverlay,
} from './destructionSystem.js';
import { FloatingTextSystem } from './floatingText.js';
import { UnitBatches } from './unitBatches.js';
import {
  buildUnitModel, buildBuildingModel, makeTree, makeTree2, makeGrassTuft, makeReeds, makeBush, makePebbles,
  makeShoreBoulder, makeDriftwood,
  makeBarrier, makeLightPost, makeRock, makeOre, makeCrate, makeBarrel, makeSandbags, makeWreck,
  makeMineDerrick, makeCanyonPylon, makeHedgehog, makeRuinedWall, makeUrbanRuinB, makeBurnedCar,
  makeSnowPine, makeWillow, makeWildflowers, makeLilyPad, SIDE_COLORS, applyColorblindPalette,
} from './models.js';
import { ScenicWorld } from './scenicWorld.js';
import {
  getWeaponVfx, createProjectilePool, updateProjectileVisual, buildSignatureBeam,
  triggerWeaponMuzzle, triggerWeaponImpact, spawnCookoffJet, DebrisSystem,
  createMachRingPool, buildEmpDomeAndTendrils,
  triggerMaterialHit, buildMaterialHitMesh, buildPromotePillar, getEliteHaloTexture,
} from './weaponVfx.js';
import { isHeroSharedTexture } from './heroModels.js';
import { PostFX } from './postfx.js';
import { Particles } from './particles.js';
import { animateFalcon } from './falcon.js';
import { RiftScene } from './riftScene.js';
import { syncEntityHud, computeBuildingProdHud } from './entityHud.js';
import { StrategicIconOverlay } from './strategicIcons.js';
import { collectVisibleCraterCovers } from './tacticalUx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { locText, isEn } from '../i18n.js';
import {
  getBiome, hash2, createTerrainField, createWorldFog, updateWorldFog,
  applyWorldFog, buildTerrainSystem, buildWaterSurface, waitTerrainAssets,
} from './terrain.js';
import { preloadModels, hasLoadedModel } from './assetLoader.js';
import { optimizeStaticMeshes } from './meshOptimizer.js';
import { getQualityPreset, resolveQualityTier } from '../platform.js';

export { SIDE_COLORS };

// V59 指令航线坐标与语义配色纯函数（与 syncQueueLines 共享，确保所有微操/劫车/倒车/修桥/驻防指令均有清晰可读航线）
export function resolveOrderVisualPoint(world, o) {
  if (!o) return null;
  if (o.type === 'move' || o.type === 'attackmove' || o.type === 'reverse' || o.type === 'forceFire' || o.type === 'unloadAt') {
    return Number.isFinite(o.x) && Number.isFinite(o.y) ? { x: o.x, y: o.y } : null;
  }
  if (o.type === 'patrol') return { x: o.leg ? o.x2 : o.x1, y: o.leg ? o.y2 : o.y1 };
  if (o.type === 'attack' || o.type === 'capture' || o.type === 'hijack' || o.type === 'fieldRepair' || o.type === 'garrison' || o.type === 'embark' || o.type === 'escort') {
    const t = o.targetId != null ? world?.entities?.get?.(o.targetId) : null;
    return t && !t.dead ? { x: t.x, y: t.y } : null;
  }
  if (o.type === 'attackBridge' || o.type === 'repairBridge') {
    const br = world?.bridges?.find?.(b => b.id === o.bridgeId);
    if (!br) return null;
    if (o.type === 'attackBridge' && br.broken) return null;
    return { x: br.x, y: br.y ?? 48 };
  }
  return null;
}

export function resolveOrderLineStyle(o) {
  if (!o) return 'move';
  const ot = o.type;
  if (ot === 'attack' || ot === 'attackBridge' || ot === 'attackmove' || ot === 'forceFire') return 'attack';
  if (ot === 'reverse' || (ot === 'move' && o.reverse)) return 'reverse';
  if (ot === 'fieldRepair') return 'repair';
  if (ot === 'patrol' || ot === 'escort') return 'patrol';
  if (ot === 'capture' || ot === 'hijack' || ot === 'garrison' || ot === 'embark' || ot === 'repairBridge' || ot === 'unloadAt') return 'special';
  return 'move';
}

// PR #33 单选单位/防御塔/驻防堡垒/野战医院/修理厂/油料堆爆炸半径计算（与 syncRangeRings 共用）
export function computeSelectedRangeSpec(world, e) {
  if (!world || !e || e.dead) return null;
  if (e.kind === 'building' && BUILDINGS[e.type]?.explosiveTrap) {
    return { range: BUILDINGS[e.type].blastRadius || 4.2, minRange: 0, boosted: false, color: 0xff7a28 };
  }
  if (e.kind === 'building' && e.type === 'bunker_civ' && e.garrison?.length > 0) {
    let maxR = 4.5;
    for (const item of e.garrison) {
      // V60：b.garrison 存储的是驻军快照对象（单位进驻时已移出 world.entities），兼容对象与旧 ID 两种形态
      const g = (item && typeof item === 'object') ? item : world.entities.get(item);
      const r = g?.weapon ? (WEAPONS[g.weapon]?.range || 4.5) : 4.5;
      if (r > maxR) maxR = r;
    }
    return { range: maxR + TERRAIN_RULES.garrison.rangeBonus, minRange: 0, boosted: true, color: 0xffd866 };
  }
  if (e.weapon && WEAPONS[e.weapon]) {
    const wp = WEAPONS[e.weapon];
    const range = effectiveRange(e, wp, world);
    const boosted = range > wp.range + 0.05;
    const color = wp.airOnly ? 0x80d8ff : boosted ? 0xffd866 : 0x5ef6ff;
    return { range, minRange: wp.minRange || 0, boosted, color };
  }
  if (e.kind === 'building' && BUILDINGS[e.type]?.fieldHospital) {
    return { range: TERRAIN_RULES.hospital.nearRadius, minRange: 0, boosted: false, color: 0x4effb4 };
  }
  if (e.kind === 'building' && BUILDINGS[e.type]?.repair) {
    return { range: ECON.repair.radius, minRange: 0, boosted: false, color: 0x6df2ff };
  }
  return null;
}

const TOP_Y = { yard: 1.5, power: 1.2, npower: 1.35, refinery: 1.1, barracks: 1.0, factory: 1.2, radar: 1.4, laser: 1.0, sam: 1.0, railgun: 1.0, repair: 1.0, outpost: 1.4, derrick: 1.85, uplink: 1.55, bridge_hut: 0.95, bunker_civ: 1.65, fuel_depot: 0.92, hospital: 1.55, prism_tower: 1.45, tesla: 1.1 };
const FLY_Y = { ghost: 1.05, reaper: 1.45, kirov: 2.2, gunship: 1.6, carrier: 2.8 }; // 与 models.js 保持一致
// 履带/轮式载具行驶时悬挂晃动
const TRACKED = new Set(['cheetah', 'tyrant', 'hunter', 'mlrs', 'longsword', 'harvester', 'mcv', 'apoc', 'prism', 'mirage']);

function contactTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#030810df'); g.addColorStop(.47, '#03112195'); g.addColorStop(1, '#00000000');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

// 弹坑焦痕贴图：外圈压实弹坑唇缘 + 焦黑凹陷坑底 + 辐射状碎屑飞溅纹（战场留痕质感）
function scorchTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  // 弹坑翻土外环微亮唇缘
  const rim = c.createRadialGradient(64, 64, 24, 64, 64, 58);
  rim.addColorStop(0, 'rgba(32, 25, 18, 0)');
  rim.addColorStop(0.58, 'rgba(54, 42, 30, 0.34)');
  rim.addColorStop(0.84, 'rgba(26, 20, 15, 0.16)');
  rim.addColorStop(1, 'rgba(26, 20, 15, 0)');
  c.fillStyle = rim;
  c.fillRect(0, 0, 128, 128);
  // 中心焦黑深坑
  const g = c.createRadialGradient(64, 64, 3, 64, 64, 54);
  g.addColorStop(0, 'rgba(4, 3, 3, 0.94)');
  g.addColorStop(0.32, 'rgba(13, 10, 8, 0.78)');
  g.addColorStop(0.62, 'rgba(28, 22, 17, 0.42)');
  g.addColorStop(1, 'rgba(28, 22, 17, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  // 辐射焦痕与冲击碎裂纹
  c.strokeStyle = 'rgba(8, 6, 5, 0.56)';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + (i % 3) * 0.14;
    c.lineWidth = 1.4 + (i % 3) * 0.7;
    c.beginPath();
    c.moveTo(64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8);
    c.lineTo(64 + Math.cos(a) * (36 + (i % 4) * 6), 64 + Math.sin(a) * (36 + (i % 4) * 6));
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 冷却熔岩弹坑贴图：爆炸瞬间白热核心 + 橙红灼烧裂隙（随 4.2s 平滑冷却熄灭，触发 HDR Bloom）
function moltenTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 2, 64, 64, 50);
  g.addColorStop(0, 'rgba(255, 242, 185, 0.98)');
  g.addColorStop(0.24, 'rgba(255, 146, 38, 0.82)');
  g.addColorStop(0.55, 'rgba(210, 48, 8, 0.36)');
  g.addColorStop(1, 'rgba(120, 14, 0, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  // 炽热熔岩放射裂纹
  c.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.2;
    const len = 22 + (i % 4) * 8;
    const lg = c.createLinearGradient(64, 64, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
    lg.addColorStop(0, 'rgba(255, 246, 200, 0.95)');
    lg.addColorStop(0.55, 'rgba(255, 118, 22, 0.72)');
    lg.addColorStop(1, 'rgba(200, 32, 6, 0)');
    c.strokeStyle = lg;
    c.lineWidth = 2.6 - (i % 3) * 0.5;
    c.beginPath();
    c.moveTo(64 + Math.cos(a) * 4, 64 + Math.sin(a) * 4);
    const midA = a + ((i % 2) ? 0.16 : -0.16);
    c.quadraticCurveTo(
      64 + Math.cos(midA) * len * 0.55, 64 + Math.sin(midA) * len * 0.55,
      64 + Math.cos(a) * len, 64 + Math.sin(a) * len,
    );
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 战术桥梁纹理：预制钢筋混凝土板缝 + 双车道胎印磨痕 + 钢质伸缩缝 + 黄黑路缘警示带（告别纯灰平滑板）
function bridgeDeckTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const c = cv.getContext('2d');
  // 沥青混凝土底色与细微颗粒噪点
  c.fillStyle = '#6f716d';
  c.fillRect(0, 0, 256, 512);
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3600; i++) {
    const v = 90 + Math.floor(rnd() * 44);
    c.fillStyle = `rgba(${v},${v + 1},${v - 2},0.22)`;
    c.fillRect(rnd() * 256, rnd() * 512, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  // 左右人行/钢护栏路缘带 + 斜纹警示条
  for (const sx of [0, 232]) {
    c.fillStyle = '#4c535a';
    c.fillRect(sx, 0, 24, 512);
    c.fillStyle = '#b8943e';
    for (let y = 0; y < 512; y += 32) c.fillRect(sx === 0 ? 19 : 233, y + 6, 4, 18);
  }
  // 双车道重型装甲碾压深色车辙带
  for (const lx of [76, 180]) {
    const g = c.createLinearGradient(lx - 26, 0, lx + 26, 0);
    g.addColorStop(0, 'rgba(32,34,32,0)');
    g.addColorStop(0.5, 'rgba(30,32,30,0.28)');
    g.addColorStop(1, 'rgba(32,34,32,0)');
    c.fillStyle = g;
    c.fillRect(lx - 26, 0, 52, 512);
  }
  // 桥梁钢质横向伸缩缝 + 铆钉点
  for (let y = 64; y < 512; y += 64) {
    c.fillStyle = 'rgba(26,30,34,0.65)';
    c.fillRect(22, y, 212, 3);
    c.fillStyle = 'rgba(170,178,184,0.28)';
    c.fillRect(22, y + 3, 212, 2);
  }
  // 磨损中线双黄虚线
  c.fillStyle = 'rgba(214, 178, 78, 0.72)';
  for (let y = 20; y < 512; y += 64) {
    c.fillRect(123, y, 4, 34);
    c.fillRect(129, y, 4, 34);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// 装甲履带压痕贴图：双轨人字形履带齿印（重型战车行进时留于泥土草地）
function trackTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  for (const ty of [10, 40]) {
    c.fillStyle = 'rgba(18, 14, 10, 0.34)';
    c.fillRect(6, ty, 52, 14);
    c.fillStyle = 'rgba(10, 8, 6, 0.62)';
    for (let x = 8; x < 54; x += 7) {
      c.fillRect(x, ty + 1, 4, 12);
    }
  }
  // 左右两端自然淡出，拼接连续无断层
  c.globalCompositeOperation = 'destination-in';
  const fade = c.createLinearGradient(0, 0, 64, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.2, 'rgba(0,0,0,1)');
  fade.addColorStop(0.8, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 载具车头双束战术探照灯投影贴图（沿 +X 车头方向丝滑渐隐归零，绝无硬矩形裁边）
function headlightTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const c = cv.getContext('2d');
  for (const cy of [20, 44]) {
    const g = c.createLinearGradient(4, cy, 122, cy);
    g.addColorStop(0, 'rgba(255,252,238,0.82)');
    g.addColorStop(0.24, 'rgba(255,246,220,0.42)');
    g.addColorStop(0.62, 'rgba(255,238,196,0.12)');
    g.addColorStop(1, 'rgba(255,230,180,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(4, cy - 2.5);
    c.lineTo(122, cy - 20);
    c.lineTo(122, cy + 20);
    c.lineTo(4, cy + 2.5);
    c.closePath();
    c.fill();
  }
  // 边缘柔化蒙版：上下与最右端平滑归零，融合地面毫无生硬边框
  c.globalCompositeOperation = 'destination-in';
  const mask = c.createRadialGradient(28, 32, 6, 46, 32, 74);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.55, 'rgba(0,0,0,0.85)');
  mask.addColorStop(0.86, 'rgba(0,0,0,0.22)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = mask;
  c.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 雷达全息扫描光锥贴图：中心亮芯 → 向外径向羽化消散 + 扫描前沿锐利亮线（真实体积光感）
function radarSweepTexture() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.52)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  // 同心雷达距离刻度微弧
  c.strokeStyle = 'rgba(255,255,255,0.28)';
  c.lineWidth = 1.5;
  for (const r of [24, 42]) {
    c.beginPath(); c.arc(64, 64, r, 0, Math.PI * 2); c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 商业级战术选中/悬停准星贴图：四段弧形角标 + 刻度齿 + 柔和内晕（纯白底，配合 material.color 任意着阵营/敌我色）
function reticleTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.translate(64, 64);
  const glow = c.createRadialGradient(0, 0, 38, 0, 0, 62);
  glow.addColorStop(0, 'rgba(255,255,255,0)');
  glow.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = glow;
  c.beginPath(); c.arc(0, 0, 62, 0, Math.PI * 2); c.fill();
  // 细内环
  c.strokeStyle = 'rgba(255,255,255,0.45)';
  c.lineWidth = 2;
  c.beginPath(); c.arc(0, 0, 50, 0, Math.PI * 2); c.stroke();
  // 四段加粗战术角标弧 + 外伸准星刻度
  c.strokeStyle = 'rgba(255,255,255,0.96)';
  c.lineWidth = 5;
  c.lineCap = 'butt';
  for (let i = 0; i < 4; i++) {
    const a0 = i * (Math.PI / 2) + 0.24;
    const a1 = a0 + Math.PI / 2 - 0.48;
    c.beginPath(); c.arc(0, 0, 55, a0, a1); c.stroke();
    const mid = i * (Math.PI / 2);
    c.beginPath();
    c.moveTo(Math.cos(mid) * 48, Math.sin(mid) * 48);
    c.lineTo(Math.cos(mid) * 61, Math.sin(mid) * 61);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// V270: 重伤飞行器（<50% 引擎黑烟与坠落火星，<28% 双发火尾）与危损建筑（<45% 建筑火舌与浓烟柱）3D 战损动态参数解算
export function computeBattleDamageTrailSpec(e) {
  if (!e || e.dead || !(e.maxHp > 0)) return null;
  const hpFrac = e.hp / e.maxHp;
  if (e.kind === 'unit' && UNITS[e.type]?.fly) {
    if (hpFrac >= 0.50) return null;
    const critical = hpFrac < 0.28;
    const heavy = e.type === 'kirov' || e.type === 'carrier' || e.type === 'gunship';
    return {
      kind: 'airBurn',
      critical,
      heavy,
      interval: critical ? 0.055 : 0.11,
      smokeSize: heavy ? 0.64 : 0.38,
      flameSize: heavy ? 0.52 : 0.32,
      flameChance: critical ? 0.94 : 0.60,
    };
  }
  if (e.kind === 'building') {
    if (hpFrac >= 0.45) return null;
    const critical = hpFrac < 0.24;
    const heavy = (e.w || 2) >= 3;
    return {
      kind: 'bldBurn',
      critical,
      heavy,
      interval: critical ? 0.065 : 0.14,
      smokeSize: heavy ? 0.68 : 0.44,
      flameSize: critical ? 0.54 : 0.34,
      flameChance: critical ? 0.95 : 0.68,
    };
  }
  return null;
}

// V265: 天基离子炮 / 战术核导弹 3D 地面倒计时全息警示与轨道锁定激光束参数解算（区分电青离子 / 猩红核爆，中英零残留）
export function buildSuperStrikeTelegraphSpec(st, en = false) {
  if (!st) return null;
  const isIon = st.kind === 'ion';
  const rem = Math.max(0, st.t ?? st.delay ?? 0);
  const frac = 1 - Math.min(1, rem / Math.max(1, ECON.super.delay));
  const remSec = Math.max(0.1, rem / TICK_RATE).toFixed(1);
  return {
    isSuperStrike: true,
    isIon,
    x: st.x,
    y: st.y,
    r: ECON.super.radius,
    frac,
    remSec,
    outerHex: isIon ? 0x4ef6ff : 0xff3b28,
    innerHex: isIon ? 0xc2fbff : 0xffd24a,
    fillHex: isIon ? 0x26b8e8 : 0xff2818,
    strokeCss: isIon ? '#5ef6ff' : '#ff5844',
    bgCss: isIon ? 'rgba(6, 26, 38, 0.92)' : 'rgba(38, 8, 10, 0.92)',
    label: en
      ? (isIon ? `⚡ ION STRIKE ${remSec}s · SCATTER [X]` : `☢ NUKE IMPACT ${remSec}s · SCATTER [X]`)
      : (isIon ? `⚡ 离子炮锁定 ${remSec}s · 散兵 [X]` : `☢ 战术核爆 ${remSec}s · 散兵 [X]`),
  };
}

// V261: 建筑供电/断电/EMP 瘫痪 3D 顶置菱形警示信标参数解算（严守迷雾隐私：仅己方/友军/观战显低电与手动断电，EMP 瘫痪敌我皆可见）
export function computeBuildingPowerAlertSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building') return null;
  if ((e.stun || 0) > 0) {
    return { kind: 'emp', colorHex: 0x5ef6ff, pulseHz: 11.0, bobAmp: 0.10 };
  }
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  if (e.poweredOff) {
    return { kind: 'powered_off', colorHex: 0x8ea4ba, pulseHz: 2.2, bobAmp: 0.03 };
  }
  const def = BUILDINGS[e.type];
  const needsPower = !!e.weapon || ((def?.power || 0) < 0 && e.type !== 'yard');
  if (!needsPower || (e.overcharged || 0) > 0) return null;
  if ((w.powerSabotage?.[e.side] || 0) > 0) {
    return { kind: 'sabotage', colorHex: 0xff3b30, pulseHz: 12.0, bobAmp: 0.11 };
  }
  if (w.power?.[e.side]?.low) {
    return { kind: 'low_power', colorHex: 0xffa62b, pulseHz: 7.5, bobAmp: 0.08 };
  }
  return null;
}

// V282: 建筑激活自修（repairSelf）3D 翡翠全息扫描环与基座光环参数解算（严守迷雾隐私：仅己方/友军/观战可见，杜绝敌军自修状态泄密）
export function computeBuildingRepairHaloSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building' || !e.repairSelf) return null;
  if (!(e.maxHp > 0) || e.hp >= e.maxHp - 0.1) return null;
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  const footprint = Math.max(e.w || BUILDINGS[e.type]?.w || 2, e.h || BUILDINGS[e.type]?.h || 2);
  return {
    colorHex: 0x3cf8b8,
    scanHex: 0x9cffea,
    radius: +(footprint * 0.56 + 0.32).toFixed(2),
    progress: Math.max(0, Math.min(1, e.hp / e.maxHp)),
    sweepHz: 0.55,
  };
}

// V286: 战术狂热（Tactical Surge 金焰六角超频环）与子阵营协议/补给超频（电青六角超频环）3D 地面光环解算
export function computeOverclockAuraSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit' || !((e.overclock || 0) > 0)) return null;
  const slot = w.rewardsBySide?.[e.side] ?? (e.side === w.localSide ? w.rewards : null);
  const surgeUntil = slot?.surgeActiveUntil || 0;
  const isSurge = surgeUntil > (w.tickCount || 0);
  const rad = UNITS[e.type]?.inf ? 0.54 : (UNITS[e.type]?.fly ? 0.92 : 0.84);
  return {
    kind: isSurge ? 'surge' : 'overclock',
    colorHex: isSurge ? 0xffae34 : 0x42f0ff,
    arcHex: isSurge ? 0xffe478 : 0xb8fbff,
    radius: rad,
    spinSpeed: isSurge ? 3.4 : 2.5,
  };
}

// V290: 易爆油罐/燃料库（explosiveTrap）实时 3D 伏击引爆圈与危损引信预警圈（严守迷雾：仅统计玩家可见敌军，杜绝穿雾探测）
export function computeFuelDepotHazardSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building') return null;
  const def = BUILDINGS[e.type];
  if (!def?.explosiveTrap) return null;
  if (!visibleToPlayer(w, e)) return null;
  const blastR = def.blastRadius || 4.2;
  let foesInBlast = 0;
  for (const u of w.entities?.values?.() || []) {
    if (u.dead || u.kind !== 'unit' || UNITS[u.type]?.fly) continue;
    if (!w.hostile?.(w.localSide, u.side)) continue;
    if (!visibleToPlayer(w, u)) continue;
    if (Math.hypot(u.x - e.x, u.y - e.y) <= blastR) foesInBlast++;
  }
  const critical = (e._chainFuse || 0) > 0 || (e.maxHp > 0 && e.hp <= e.maxHp * 0.55);
  if (critical) {
    return { kind: 'critical', colorHex: 0xff4622, innerHex: 0xffb84d, radius: blastR, pulseHz: 14.0, foesInBlast };
  }
  if (foesInBlast > 0) {
    return { kind: 'ambush', colorHex: 0xffa624, innerHex: 0xffe066, radius: blastR, pulseHz: 6.8, foesInBlast };
  }
  return null;
}

// V294: 英雄/旗舰大招充能就绪（HERO_SKILLS & skillCd<=0 & 非瘫痪）3D 皇家双菱纹章光环（严守迷雾隐私：不泄露敌方大招 CD）
export function computeHeroUltReadySpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit') return null;
  const spec = HERO_SKILLS[e.type];
  if (!spec || (e.skillCd || 0) > 0 || (e.stun || 0) > 0) return null;
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  const isEnemyFac = w.sides?.[e.side]?.faction === 'enemy';
  const radius = UNITS[e.type]?.fly ? 1.42 : (e.type === 'titan' || e.type === 'apoc' ? 1.24 : 0.96);
  return {
    colorHex: isEnemyFac ? 0xff743c : 0x56f4ff,
    starHex: 0xffe46b,
    radius,
    skillId: spec.id || e.type,
  };
}

// V297: 驻军城市战术堡垒（bunker_civ）防穿雾 3D 射界警戒圈与堡垒基座菱环（友军电青 / 敌军猩红威胁圈，一眼避开敌军火力堡垒）
export function computeGarrisonFortressSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building' || e.type !== 'bunker_civ') return null;
  if (e.side === 'neutral' || !(e.garrison?.length > 0)) return null;
  if (!visibleToPlayer(w, e)) return null;
  let maxRng = 5.5;
  for (const g of e.garrison) {
    const r = WEAPONS[g.weapon]?.range || 0;
    if (r > maxRng) maxRng = r;
  }
  const bonus = BUILDINGS.bunker_civ?.garrisonRangeBonus ?? TERRAIN_RULES.garrison?.rangeBonus ?? 2.2;
  const isHostile = !!(w.hostile?.(w.localSide, e.side) && !w.spectating && !w.replaying);
  const isRed = isHostile || ((w.spectating || w.replaying) && w.sides?.[e.side]?.faction === 'enemy');
  return {
    hostile: isHostile,
    colorHex: isRed ? 0xff503c : 0x4af2ff,
    baseHex: isRed ? 0xff9a44 : 0x86f8ff,
    radius: +(maxRng + bonus).toFixed(2),
    occupants: e.garrison.length,
    cap: BUILDINGS.bunker_civ?.garrisonCap || 6,
  };
}

// V256: 战斗破甲易伤（Armor Shred ×1-3 熔裂碎弧，满 3 层猩红爆闪提示可引爆破甲）与步兵火力压制（Suppressed 琥珀压制弧）3D 参数解算
export function computeDebuffVisualSpec(e) {
  if (!e || e.dead || e.kind !== 'unit') return null;
  const shred = e.shred || 0;
  if (shred >= 1) {
    const stacks = Math.min(3, shred);
    return {
      kind: 'shred',
      stacks,
      shatterReady: stacks >= 3,
      colorHex: stacks >= 3 ? 0xff2818 : (stacks === 2 ? 0xff6220 : 0xffa632),
      pulseHz: stacks >= 3 ? 12.0 : 7.2,
      spin: stacks >= 3 ? -2.2 : -1.25,
      radiusMul: stacks >= 3 ? 1.24 : 1.14,
    };
  }
  if ((e.suppressed || 0) > 0) {
    return {
      kind: 'suppressed',
      stacks: 1,
      shatterReady: false,
      colorHex: 0xffa038,
      pulseHz: 6.2,
      spin: 0.72,
      radiusMul: 1.08,
    };
  }
  return null;
}

// V251: 战地废料改装（Scrap Lv1/Lv2 锻金八角光环）与英雄/教义高压超频防御塔（双层逆旋高压电弧环）3D 参数解算
export function computeUpgradeAuraSpec(e) {
  if (!e || e.dead) return null;
  if (e.kind === 'building' && (e.overcharged || 0) > 0) {
    return {
      kind: 'overcharge',
      level: 1,
      primaryHex: 0x5ef6ff,
      accentHex: 0xbefbff,
      sparkCol0: 0xffffff,
      sparkCol1: 0x3ec8ff,
      elevated: true,
      spin: 1.95,
      radiusMul: 1.06,
    };
  }
  if (e.kind === 'unit' && (e.scrapLevel || 0) > 0) {
    const lv = Math.min(2, e.scrapLevel);
    return {
      kind: 'scrap',
      level: lv,
      primaryHex: lv >= 2 ? 0xffe46b : 0xffaa33,
      accentHex: lv >= 2 ? 0xff9c24 : 0xffd26a,
      sparkCol0: 0xfff5c0,
      sparkCol1: lv >= 2 ? 0xff8c1a : 0xd47818,
      elevated: lv >= 2,
      spin: lv >= 2 ? 1.55 : 0.95,
      radiusMul: lv >= 2 ? 1.38 : 1.28,
    };
  }
  return null;
}

// V248: 战术补给箱 3D 降落伞空投运动学解算（13.5 格高空缓降风摆 → 着陆扬尘 → 伞衣侧倾收拢淡出）
export function computeParachuteDropPose(progress, groundY = 0) {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  if (p < 0.78) {
    const k = p / 0.78;
    const ease = 1 - Math.pow(1 - k, 1.65);
    return {
      y: groundY + 0.35 + (1 - ease) * 13.15,
      swayZ: Math.sin(k * Math.PI * 3.5) * (1 - k * 0.75) * 0.24,
      canopyScaleY: 1,
      opacity: 0.94,
      landed: false,
    };
  }
  const c = Math.min(1, Math.max(0, (p - 0.78) / 0.22));
  return {
    y: groundY + 0.35,
    swayZ: 0.62 * c,
    canopyScaleY: Math.max(0.22, 1 - c * 0.78),
    opacity: p >= 0.999 ? 0 : Math.max(0, (1 - c) * 0.92),
    landed: true,
  };
}

// V247: 己方/友军潜行单位（幻影坦克/幽灵狙击手）是否正遭敌方反隐侦测或卫星扫描识破（绝不泄露敌军潜行态；区分自身安全区开火破隐）
export function isFriendlyStealthExposed(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit' || !UNITS[e.type]?.stealth) return false;
  const canSee = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSee) return false;
  // 仅当受到敌方外部反隐源（敌方卫星扫描覆盖 或 敌方单位近距 <= ECON.cloak.near 反隐）时判定为 EXPOSED；
  // 即使敌方扫描已触发 updateScans 将 e.cloak 置为 18 仍保持告警，而己方在安全区单纯开火破隐不会误报。
  for (const sc of w.scans || []) {
    if (w.hostile(e.side, sc.side) && Math.hypot(e.x - sc.x, e.y - sc.y) <= sc.r) return true;
  }
  const near = ECON.cloak?.near ?? 2.6;
  for (const u of w.entities?.values?.() || []) {
    if (u.dead || !w.hostile(e.side, u.side)) continue;
    if (Math.hypot(u.x - e.x, u.y - e.y) <= near) return true;
  }
  return false;
}

// V244: 红警经典 3D 铁幕/聚变冲锋暗红黑耀无敌力场罩配色与参数解析（共享单位几何体，零显存泄漏）
export function computeIronCurtainVisualSpec(e) {
  if (!e || e.dead) return null;
  const hasIron = (e.ironCurtain || 0) > 0;
  const hasJug = (e.juggernaut || 0) > 0;
  if (!hasIron && !hasJug) return null;
  const isJuggernaut = !hasIron && hasJug;
  return {
    active: true,
    isJuggernaut,
    shellHex: isJuggernaut ? 0xff4c24 : 0xd8182e,
    wireHex: isJuggernaut ? 0xffb84d : 0xff3b52,
    ringHex: isJuggernaut ? 0xff7a28 : 0xff2840,
    sparkCol0: isJuggernaut ? 0xffe8a8 : 0xffc8c8,
    sparkCol1: isJuggernaut ? 0xd93810 : 0x8c0818,
  };
}

// V240: 温压弹/基洛夫航弹/巡航导弹/喷火兵落点持续 3D 凝固汽油燃烧区（10 槽有界复用共享几何体，自动邻域合并防堆叠）
export function createBurningPatchState(x, y, r = 1.6, duration = 6.5) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x,
    y,
    r: Math.max(0.9, Math.min(3.6, r || 1.6)),
    age: 0,
    duration: Math.max(3.5, Math.min(9.0, duration || 6.5)),
    fireT: 0,
    smokeT: 0,
  };
}

// V237: 采矿车 3D 矿斗黄金比例填充与满载闪耀遥测（0% 隐去，2%–100% 矿堆平滑升高，>=85% 触发高值满载金光）
export function computeHarvesterOreFillState(load, cap = ECON.loadAmount) {
  const max = Math.max(1, cap || ECON.loadAmount || 600);
  const ratio = Math.max(0, Math.min(1, (load || 0) / max));
  if (ratio <= 0.02) {
    return { ratio: 0, scale: 0.001, scaleY: 0.001, rich: false, emissive: 0.35 };
  }
  const scale = +(0.46 + ratio * 0.54).toFixed(3);
  const scaleY = +(0.24 + ratio * 0.92).toFixed(3);
  const rich = ratio >= 0.85;
  const emissive = rich ? 1.55 : +(0.45 + ratio * 0.65).toFixed(2);
  return { ratio, scale, scaleY, rich, emissive };
}

// V233: 己方作战单位 3D 战术姿态微章解析（静默停火 holdFire 优先于 固守阵地 hold，严守战争迷雾绝不泄露敌军姿态）
export function resolveUnitStanceBadge(e, w) {
  if (!e || e.dead || e.kind !== 'unit' || !e.weapon) return null;
  const isObs = !!(w?.spectating || w?.replaying);
  const pov = isObs && w?.observerVision && w?.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
  const canSee = (isObs && !w?.observerVision) || (w?.allied ? w.allied(pov, e.side) : e.side === pov);
  if (!canSee) return null;
  if (e.holdFire) return 'holdFire';
  if (e.stance === 'hold') return 'hold';
  return null;
}

// V232: 超级武器打击后持续 3D 核辐射余辉场 / 离子化残能场配置（池化复用共享几何体，零显存泄漏）
export const SUPER_AFTERMATH_CONFIG = {
  nuke: { duration: 22, innerHex: 0x7cff52, outerHex: 0x26e668, ringHex: 0xc8ff48, emberCol0: 0xd8ff78, emberCol1: 0x22d958, radiusMul: 0.92, sparkRate: 0.14 },
  ion:  { duration: 18, innerHex: 0x62f6ff, outerHex: 0x1b8cff, ringHex: 0xcafbff, emberCol0: 0xffffff, emberCol1: 0x2ae6ff, radiusMul: 0.88, sparkRate: 0.12 },
};
export function createSuperAftermathState(kind, x, y, r = 4.2) {
  const cfg = SUPER_AFTERMATH_CONFIG[kind];
  if (!cfg) return null;
  return {
    kind,
    x,
    y,
    r: Math.max(2.2, (r || 4.2) * cfg.radiusMul),
    age: 0,
    duration: cfg.duration,
    sparkT: 0,
    cfg,
  };
}

// V231: 重型悬停/旋翼飞行器（武装炮艇/空天航母/基洛夫）3D 地面下洗尘环与水面喷雾浪环参数（生态地形自适应）
export const DOWNWASH_AIRCRAFT = {
  gunship: { interval: 0.14, radius: 1.35, puffs: 4, speed: 2.4, rippleMax: 2.45, rippleAlpha: 0.46, puffSize: 0.24, puffEnd: 0.68 },
  carrier: { interval: 0.16, radius: 2.15, puffs: 5, speed: 3.1, rippleMax: 3.45, rippleAlpha: 0.56, puffSize: 0.34, puffEnd: 0.96 },
  kirov:   { interval: 0.20, radius: 1.85, puffs: 4, speed: 2.3, rippleMax: 2.95, rippleAlpha: 0.48, puffSize: 0.30, puffEnd: 0.88 },
};
export function computeAircraftDownwashSpec(type, overWater = false, mapId = 'plains') {
  const base = DOWNWASH_AIRCRAFT[type];
  if (!base) return null;
  if (overWater) {
    return { ...base, overWater: true, ripple: true, col0: 0xeafcff, col1: 0x60c8e8, alpha: 0.54 };
  }
  const palette = mapId === 'arctic'
    ? { col0: 0xf0f8ff, col1: 0xaac8e2, alpha: 0.48 }
    : (mapId === 'canyon' || mapId === 'basin')
      ? { col0: 0xe2c79f, col1: 0x9b7a52, alpha: 0.42 }
      : mapId === 'urban'
        ? { col0: 0xc2c6cc, col1: 0x686e76, alpha: 0.38 }
        : { col0: 0xd6cab0, col1: 0x887d68, alpha: 0.40 };
  return { ...base, overWater: false, ripple: false, ...palette };
}

// V228: 全防御炮塔夜战/黄昏/雨雾探照灯支持列表（补齐光棱塔与防空导弹阵地）与配色解析
export const SEARCHLIGHT_TURRET_TYPES = new Set(['laser', 'railgun', 'tesla', 'prism_tower', 'sam', 'bunker_civ']);
export function resolveSearchlightColor(type, side, faction) {
  if (faction === 'enemy') {
    if (type === 'prism_tower') return 0xff9a68;
    if (type === 'sam') return 0xffc864;
    return 0xffb978;
  }
  if (side === 'neutral') return 0xffe4a8;
  if (type === 'prism_tower') return 0x7efaff;
  if (type === 'sam') return 0x6effa8;
  return 0x9ceeff;
}

export class Renderer {
  constructor(canvas, world, camera, game) {
    this.cv = canvas;
    this.world = world;
    this.cam = camera;      // {x, y(目标点瓦片), dist, yaw}
    this.viewCam = { x: camera.x, y: camera.y, dist: camera.dist, yaw: camera.yaw };
    this._snapCam = true;
    this.game = game;
    this.meshMap = new Map(); // id → {group, bar, ring, topY, kind, ...}
    this.boomLights = [];
    this.markerPool = [];
    this.meshedFx = new Set();
    this.fpsN = 0;
    this.contactTex = contactTexture();
    this.scorchTex = scorchTexture();
    this.moltenTex = moltenTexture();
    this.trackTex = trackTexture();
    this.headlightTex = headlightTexture();
    this.radarSweepTex = radarSweepTexture();
    this.headlightGeo = new THREE.PlaneGeometry(1.95, 1.15);
    this.searchlightGeo = new THREE.PlaneGeometry(3.4, 1.55);
    this.reticleTex = reticleTexture();
    this.scorchPool = [];
    this.scorchCursor = 0;
    this.moltenPool = [];
    this.moltenCursor = 0;
    this.trackPool = [];
    this.trackCursor = 0;
    this.ambientT = 0;
    this.iconCache = new Map();
    this.assetsReady = Promise.all([
      waitTerrainAssets(),
      preloadModels().then(count => {
        if (count > 0) this.upgradeLoadedGlbEntities();
        return count;
      }),
    ]);
    this.lastFogTick = -1;
    this.lastT = performance.now();
    this.trauma = 0;        // 相机震动能量
    this.trailMap = new Map(); // 弹道对象 → 上一帧位置（烟迹用）

    // M6 高/中/低三档画质与性能自适应（?lowfx / ?quality= 优先，其次用户存档与硬件自动分级）
    this.qualityTier = resolveQualityTier();
    this.quality = getQualityPreset(this.qualityTier);
    const lowfx = !this.quality.postfx;
    this.lowfx = lowfx;
    this.fps = 60;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality.msaa > 0 });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.dprCap));
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; // 色调映射在后处理里做 ACES
    // V114: WebGL 上下文丢失/恢复守护（自动暂停战局并展示恢复横幅，恢复后无缝续播）
    this.contextLost = false;
    this._onContextLost = e => this.handleContextLost(e);
    this._onContextRestored = () => this.handleContextRestored();
    this.cv?.addEventListener?.('webglcontextlost', this._onContextLost, false);
    this.cv?.addEventListener?.('webglcontextrestored', this._onContextRestored, false);

    this.scene = new THREE.Scene();
    this.unitBatches = new UnitBatches(this.scene, this.contactTex);
    this.scene.background = new THREE.Color(0x0d1117);
    this.scene.fog = new THREE.FogExp2(0x93a8bc, 0.0042);

    this.cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    this.ray = new THREE.Raycaster();

    // 灯光：天空半球 + 斜阳主光（投影）+ 相机侧柔补光 + 冷色逆光轮廓灯（拉出战车/建筑倒角金属高光）
    this.hemi = new THREE.HemisphereLight(0xbcd3ea, 0x3a4531, 0.92);
    this.scene.add(this.hemi);
    this.scene.add(new THREE.AmbientLight(0x46525e, 0.24));
    this.fill = new THREE.DirectionalLight(0xbfd4e8, 0.38);
    this.scene.add(this.fill);
    this.rim = new THREE.DirectionalLight(0x7cc8ff, 0.72);
    this.scene.add(this.rim);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.45);
    this.sun.castShadow = this.quality.shadows;
    this.sun.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.far = 140;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sun, this.sunTarget);
    this.sun.target = this.sunTarget;
    this.rim.target = this.sunTarget;

    this.terrainLayers = []; // 世界地形层（setWorld 换绑时整体重建）
    this.buildSky();
    this.buildEnvironment();
    this.buildFogPlane();
    this.buildGround();
    this.buildWater();
    this.buildClouds();
    this.buildSkyBirds();
    this.livingActors = new LivingWorldRegistry();
    this._livingWinCelebrated = false;
    this.buildDeco();
    this.buildGhost();

    this.particles = new Particles(this.scene, this.quality.particleBudget);
    this.particles.setCamera(this.cam3);
    this.debris = new DebrisSystem(this.scene, 64);
    const groundAtFn = (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0);
    this.particles.setTerrainHeightFn(groundAtFn);
    this.debris.setTerrainHeightFn(groundAtFn);
    this.machRings = createMachRingPool(this.scene, 28);
    this.flock = new StartledFlockSystem(this.scene, 28);
    this.casings = new ShellCasingSystem(this.scene, 48);
    this.waterRipples = new WaterRippleSystem(this.scene, 40);
    this.wrecksMgr = new WreckManager(this.scene);
    this.constructRigs = new ConstructionRigSystem(this.scene);
    this.floatText = new FloatingTextSystem(this.scene);
    this.strategicIcons = new StrategicIconOverlay(this.scene);
    this.secondaryBooms = [];
    this.scenic = new ScenicWorld(this);
    this.scenic.rebuild(this.world, this.terrainField, this.worldFog?.uniforms, this.terrainEnvUniforms);
    this.postfx = new PostFX(this.renderer, !this.quality.postfx, this.quality.msaa);

    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 14, 1.8);
      l.visible = false;
      this.scene.add(l);
      this.boomLights.push(l);
    }

    this.resize();
  }

  // ---------- 天空穹顶（随地图生态主题切换天顶/地平线/大气色） ----------
  buildSky() {
    const b = getBiome(this.world.mapType);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSun: { value: new THREE.Vector3(0.45, 0.72, 0.2).normalize() },
        uZenith: { value: new THREE.Vector3(...b.skyZenith) },
        uHorizon: { value: new THREE.Vector3(...b.skyHorizon) },
        uGround: { value: new THREE.Vector3(...b.skyGround) },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uSun, uZenith, uHorizon, uGround;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
          // 地平线以下柔和过渡到生态地面暗色，与 38 格地形外裙无缝衔接
          col = mix(uGround, col, smoothstep(-0.22, 0.03, d.y));
          float sd = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.0, 0.86, 0.58) * (pow(sd, 360.0) * 1.45 + pow(sd, 9.0) * 0.20) * smoothstep(-0.08, 0.06, d.y);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.skyMat = mat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 14), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  applyBiome(biome) {
    if (this.scene) {
      this.scene.background?.setHex(biome.bg);
      if (this.scene.fog) {
        this.scene.fog.color.setHex(biome.fogColor);
        this.scene.fog.density = biome.fogDensity;
      }
    }
    if (this.skyMat) {
      this.skyMat.uniforms.uZenith.value.set(...biome.skyZenith);
      this.skyMat.uniforms.uHorizon.value.set(...biome.skyHorizon);
      this.skyMat.uniforms.uGround.value.set(...biome.skyGround);
    }
    if (this.sun) {
      this.sun.color.setHex(biome.sunColor);
      this.sun.intensity = biome.sunIntensity;
    }
    if (this.hemi) {
      this.hemi.color.setHex(biome.hemiSky);
      this.hemi.groundColor.setHex(biome.hemiGround);
      this.hemi.intensity = biome.hemiIntensity;
    }
    if (this.fill) {
      this.fill.color.setHex(biome.fillColor);
      this.fill.intensity = biome.fillIntensity;
    }
    if (this.rim) {
      const map = this.world?.mapType || 'standard';
      this.rim.color.setHex(map === 'maze' ? 0x9fa8ff : map === 'river' ? 0x8de2ff : map === 'arctic' ? 0xc2ebff : map === 'urban' ? 0xffc694 : 0x7ac6ff);
      this.rim.intensity = (map === 'maze' || map === 'arctic') ? 0.86 : 0.72;
    }
  }

  // ---------- 四时段动态 HDR PMREM 环境反射（晨曦玫瑰金/晴昼天青/黄昏熔金/夜战冷月，赋予金属装甲真实天际反射） ----------
  buildEnvironment(tod = 'day') {
    if (this.lowfx) return null;
    this._envCache ??= new Map();
    const key = tod in { dawn: 1, day: 1, dusk: 1, night: 1 } ? tod : 'day';
    if (this._envCache.has(key)) {
      const cached = this._envCache.get(key);
      const tex = cached?.texture || cached;
      this.scene.environment = tex;
      this._envTod = key;
      return tex;
    }
    const PRESETS = {
      day: {
        zenith: [0.18, 0.36, 0.66], horizon: [0.76, 0.85, 0.95], ground: [0.14, 0.16, 0.15],
        sunCol: [2.6, 2.25, 1.65], rimCol: [0.45, 0.88, 1.38],
        sunDir: [25, 23, 14], rimDir: [-24, 15, -18],
      },
      dawn: {
        zenith: [0.24, 0.24, 0.48], horizon: [1.06, 0.64, 0.50], ground: [0.16, 0.14, 0.14],
        sunCol: [3.1, 1.88, 1.08], rimCol: [0.48, 0.76, 1.32],
        sunDir: [26, 13, 18], rimDir: [-22, 16, -16],
      },
      dusk: {
        zenith: [0.14, 0.16, 0.38], horizon: [1.22, 0.56, 0.28], ground: [0.12, 0.10, 0.12],
        sunCol: [3.45, 1.52, 0.62], rimCol: [0.36, 0.72, 1.52],
        sunDir: [-24, 11, 20], rimDir: [22, 16, -18],
      },
      night: {
        zenith: [0.04, 0.08, 0.19], horizon: [0.16, 0.28, 0.50], ground: [0.04, 0.06, 0.09],
        sunCol: [1.45, 1.88, 2.55], rimCol: [0.22, 0.78, 1.28],
        sunDir: [-18, 26, -16], rimDir: [20, 14, 18],
      },
    };
    try {
      const p = PRESETS[key];
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const geo = new THREE.SphereGeometry(50, 28, 18);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const zenith = new THREE.Color(...p.zenith);
      const horizon = new THREE.Color(...p.horizon);
      const ground = new THREE.Color(...p.ground);
      const sunCol = new THREE.Color(...p.sunCol);
      const rimCol = new THREE.Color(...p.rimCol);
      const sunDir = new THREE.Vector3(...p.sunDir).normalize();
      const rimDir = new THREE.Vector3(...p.rimDir).normalize();
      const dir = new THREE.Vector3();
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        dir.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
        if (dir.y >= 0) c.copy(horizon).lerp(zenith, Math.pow(dir.y, 0.60));
        else c.copy(horizon).lerp(ground, Math.min(1, -dir.y * 2.8));
        const sd = Math.max(0, dir.dot(sunDir));
        const rd = Math.max(0, dir.dot(rimDir));
        c.addScaledVector(sunCol, Math.pow(sd, 22) * 1.15 + Math.pow(sd, 4.5) * 0.22);
        c.addScaledVector(rimCol, Math.pow(rd, 9) * 0.42);
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(geo, mat));
      const rt = pmrem.fromScene(envScene, 0.035);
      const tex = rt.texture;
      geo.dispose();
      mat.dispose();
      pmrem.dispose();
      this._envCache.set(key, rt);
      this.scene.environment = tex;
      this._envTod = key;
      return tex;
    } catch { return null; /* 环境反射失败不影响渲染 */ }
  }

  updateEnvironmentForTod(tod = 'day') {
    if (this.lowfx || this.quality?.envMap === false) return;
    if (this._envTod === tod && this.scene.environment) return;
    this.buildEnvironment(tod);
  }

  // PR #46 3D 爆炸点投影到屏幕 UV 触发 GPU 冲击波畸变 + 轻度视觉顿帧（纯表现层，零影响 sim 确定性）
  triggerShockwaveAt(wx, wy, wz, strength = 0.85, hitStopSec = 0) {
    if (this.cam3 && this.postfx?.triggerShockwave) {
      this._projVec ??= new THREE.Vector3();
      this._projVec.set(wx, wy, wz).project(this.cam3);
      const uvX = this._projVec.x * 0.5 + 0.5;
      const uvY = this._projVec.y * 0.5 + 0.5;
      if (this._projVec.z < 1.0 && uvX > -0.25 && uvX < 1.25 && uvY > -0.25 && uvY < 1.25) {
        this.postfx.triggerShockwave(uvX, uvY, strength);
      }
    }
    if (hitStopSec > 0 && !this.game?.paused) {
      this.hitStopT = Math.min(0.06, Math.max(this.hitStopT || 0, hitStopSec));
    }
  }

  // ---------- 3D 立体地形 + PBR 多层混合地表 + 38 格外裙（无黑边虚空） ----------
  buildGround() {
    const w = this.world;
    if (!this.worldFog) this.worldFog = createWorldFog(w);
    const { mesh, field, splat, biome, envUniforms } = buildTerrainSystem(w, this.worldFog.uniforms, this.lowfx);
    this.terrainField = field;
    this.terrainSplat = splat;
    this.terrainEnvUniforms = envUniforms;
    this.applyBiome(biome);
    this.scene.add(mesh);
    this.terrainLayers.push(mesh);
  }

  // ---------- 动态岸线泡沫水面（按 3D 河床真实水深着色 + 岸边白浪 + 世界迷雾） ----------
  buildWater() {
    const w = this.world;
    this.waterMat = null;
    if (!this.worldFog) this.worldFog = createWorldFog(w);
    const field = this.terrainField ?? createTerrainField(w);
    const water = buildWaterSurface(w, field, getBiome(w.mapType), this.worldFog.uniforms);
    if (!water) return;
    this.waterMat = water.material;
    this.scene.add(water.mesh);
    this.terrainLayers.push(water.mesh);
  }

  // ---------- 云影层（半透明云团缓慢漂移，赋予战场时间流逝感） ----------
  buildClouds() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    const c = cv.getContext('2d');
    let seed = 91;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 34; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 36 + rnd() * 100;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.32 + rnd() * 0.2})`);
      g.addColorStop(0.6, `rgba(255,255,255,${0.12 * (1 - rnd() * 0.5)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.055, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(this.world.w / 2, 14.5, this.world.h / 2);
    m.renderOrder = 3;
    m.visible = this.quality.clouds;
    this.cloudMat = mat;
    this.cloudMesh = m;
    this.scene.add(m);
  }

  // ---------- 高空盘旋飞鸟群（真实比例多段弧翼 + 远空轻薄雾色剪影 + 绝不贴镜头穿帮） ----------
  buildSkyBirds() {
    if (this.lowfx) return;
    this.skyBirds = [];
    const wingGeo = makeArchedBirdWingGeometry();
    const bodyGeo = new THREE.SphereGeometry(0.020, 6, 4);
    bodyGeo.scale(0.85, 0.75, 2.4);
    const birdMat = new THREE.MeshStandardMaterial({
      color: 0x56626e, roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide, transparent: true, opacity: 0.68,
    });
    const w = this.world;
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      const left = new THREE.Mesh(wingGeo, birdMat);
      const right = new THREE.Mesh(wingGeo, birdMat);
      right.scale.x = -1;
      g.add(body, left, right);
      g.scale.setScalar(0.82 + (i % 3) * 0.10);
      g.renderOrder = 4;
      this.scene.add(g);
      this.skyBirds.push({
        g, left, right,
        cx: w.w * (0.24 + (i % 3) * 0.25),
        cz: w.h * (0.24 + Math.floor(i / 3) * 0.48),
        rad: 7.5 + (i % 3) * 3.8,
        alt: 4.2 + (i % 4) * 0.55,
        spd: 0.15 + (i % 3) * 0.032,
        phase: i * 1.15,
        flapSpd: 9.5 + (i % 3) * 1.2,
      });
    }
  }

  syncSkyBirds() {
    if (!this.skyBirds?.length) return;
    const t = this.animTime ?? 0;
    for (const b of this.skyBirds) {
      const a = t * b.spd + b.phase;
      const x = b.cx + Math.cos(a) * b.rad;
      const z = b.cz + Math.sin(a) * b.rad * 0.82;
      const vx = -Math.sin(a) * b.rad;
      const vz = Math.cos(a) * b.rad * 0.82;
      b.g.position.set(x, b.alt + Math.sin(t * 0.7 + b.phase) * 0.28, z);
      b.g.rotation.order = 'YXZ';
      b.g.rotation.y = Math.atan2(vx, vz);
      b.g.rotation.z = -0.26; // 盘旋滑翔时柔和向内压坡
      const glide = 0.5 + 0.5 * Math.sin(t * 0.85 + b.phase * 1.7);
      const flap = glide > 0.55 ? Math.sin(t * b.flapSpd + b.phase * 2.1) * 0.42 : 0.10;
      b.left.rotation.z = flap;
      b.right.rotation.z = -flap;
    }
  }

  // 世界坐标战争迷雾纹理（所有地表/水面/装饰着色器统一采样，根治 3D 物体穿迷雾发光）
  buildFogPlane() {
    this.worldFog?.tex?.dispose();
    this.worldFog = createWorldFog(this.world);
    this.lastFogTick = this.world.fogVersion;
  }

  updateFogTexture() {
    if (!this.worldFog) return;
    updateWorldFog(this.worldFog, this.world);
  }

  // ---------- 地表装饰（贴合 3D 地形高度 + 统一采样世界坐标迷雾） ----------
  buildDeco() {
    const w = this.world;
    const heightAt = (x, z) => this.terrainField ? this.terrainField.heightAt(x, z) : 0;
    const trees = [], trees2 = [], rocks = [], urbanTowers = [], ores = [];
    this.treeLookup = new Map();
    this._hiddenTrees = new Set();
    this.oreLookup = [];
    this._oreSyncTick = -999;
    for (let ty = 0; ty < w.h; ty++)
      for (let tx = 0; tx < w.w; tx++) {
        const t = w.tiles[w.idx(tx, ty)];
        const seed = hash2(tx, ty, 31);
        const s2 = hash2(tx, ty, 57);
        if (t === T.TREE) {
          const x = tx + 0.25 + seed * 0.5, z = ty + 0.25 + s2 * 0.5;
          const bucket = seed > 0.46 ? trees2 : trees;
          bucket.push({ x, y: heightAt(x, z), z, sx: 0.85 + seed * 0.55, sy: 0.85 + s2 * 0.55, sz: 0.85 + seed * 0.55, ry: seed * 6.28, key: `${tx},${ty}` });
        } else if (t === T.ROCK && seed > (w.mapType === 'maze' ? 0.42 : w.mapType === 'urban' ? 0.20 : 0.50)) {
          // 立体山体已由高度场塑造，玄武峡谷点缀六棱柱玄武岩，废墟都市点缀残破混凝土断楼，雪原要塞点缀覆雪冰岩
          const x = tx + 0.22 + seed * 0.56, z = ty + 0.22 + s2 * 0.56;
          const isBasalt = w.mapType === 'maze';
          const isUrbanRuin = w.mapType === 'urban';
          const targetBucket = (isUrbanRuin && s2 > 0.48) ? urbanTowers : rocks;
          targetBucket.push({
            x, y: heightAt(x, z) - (isUrbanRuin ? 0.04 : isBasalt ? 0.10 : 0.14), z,
            sx: isUrbanRuin ? (1.02 + seed * 0.42) : (0.78 + seed * 0.72),
            sy: isUrbanRuin ? (1.05 + s2 * 1.15) : isBasalt ? (0.85 + s2 * 0.95) : (0.52 + s2 * 0.65),
            sz: isUrbanRuin ? (1.02 + hash2(tx, ty, 83) * 0.38) : (0.75 + hash2(tx, ty, 83) * 0.7),
            rx: (isBasalt || isUrbanRuin) ? 0 : (s2 - 0.5) * 0.35,
            ry: isUrbanRuin ? (Math.floor(seed * 4) * Math.PI * 0.5) : (seed * 6.28),
            rz: (isBasalt || isUrbanRuin) ? 0 : (hash2(tx, ty, 97) - 0.5) * 0.35,
          });
        } else if (t === T.ORE && seed > 0.36) {
          const x = tx + 0.25 + seed * 0.5, z = ty + 0.25 + s2 * 0.5;
          const sc = 0.72 + seed * 0.58;
          const idx = w.idx(tx, ty);
          ores.push({ x, y: heightAt(x, z), z, sx: sc, sy: sc, sz: sc, ry: seed * 6.28, idx, maxOre: Math.max(1, w.ore[idx] || ECON.orePerTile) });
        }
      }
    const dummy = new THREE.Object3D();
    const inst = (modelOrFn, list, fogOpts = null, trackKeys = false) => {
      if (!list.length) return;
      const model = typeof modelOrFn === 'function' ? modelOrFn() : modelOrFn;
      const meshes = [];
      model.traverse(m => { if (m.isMesh) meshes.push(m); });
      const created = [];
      const locals = [];
      for (let mi = 0; mi < meshes.length; mi++) {
        const src = meshes[mi];
        const opts = fogOpts && (fogOpts.skipFirst ? mi > 0 : true) ? fogOpts.opts : undefined;
        if (this.worldFog) applyWorldFog(src.material, this.worldFog.uniforms, opts);
        const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
        im.castShadow = true;
        im.receiveShadow = true;
        const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
        locals.push(local);
        list.forEach((p, i) => {
          dummy.position.set(p.x, p.y ?? 0, p.z);
          dummy.scale.set(p.sx ?? p.s ?? 1, p.sy ?? p.s ?? 1, p.sz ?? p.s ?? 1);
          dummy.rotation.set(p.rx ?? 0, p.ry ?? p.r ?? 0, p.rz ?? 0);
          dummy.updateMatrix();
          // 保留部件在模型内的相对位置
          im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
        });
        this.scene.add(im);
        this.terrainLayers.push(im);
        created.push(im);
      }
      if (trackKeys === true) {
        list.forEach((p, i) => {
          if (p.key) this.treeLookup.set(p.key, { meshes: created, index: i });
          this.livingActors?.register(new FoliageActor({
            x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
            meshes: created, locals, index: i, variant: 'tree', tileKey: p.key || null,
          }));
        });
      } else if (trackKeys === 'ore') {
        list.forEach((p, i) => {
          this.oreLookup.push({
            idx: p.idx, maxOre: p.maxOre, meshes: created, locals, index: i,
            x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx, sy: p.sy, sz: p.sz, ry: p.ry ?? 0, lastTier: 4,
          });
          this.livingActors?.register(new OreCrystalActor({
            x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? 1, sy: p.sy ?? 1, sz: p.sz ?? 1, ry: p.ry ?? 0,
            meshes: created, locals, index: i, tileIdx: p.idx,
          }));
        });
      } else if (trackKeys === 'willow' || trackKeys === 'snowPine' || trackKeys === 'bush' || trackKeys === 'reeds') {
        list.forEach((p, i) => {
          this.livingActors?.register(new FoliageActor({
            x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
            meshes: created, locals, index: i, variant: trackKeys,
          }));
        });
      } else if (trackKeys === 'lamp' || trackKeys === 'barrel' || trackKeys === 'crate' || trackKeys === 'pylon') {
        list.forEach((p, i) => {
          this.livingActors?.register(new PropActor({
            x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
            meshes: created, locals, index: i, propKind: trackKeys,
          }));
        });
      }
    };
    const mapType = w.mapType || 'standard';
    const treeWind = this.lowfx ? null : { skipFirst: true, opts: { wind: 0.024, windBase: -0.16 } };
    inst(() => makeTree(mapType), trees, treeWind, true);
    inst(() => makeTree2(mapType), trees2, treeWind, true);
    inst(() => makeRock(mapType), rocks);
    inst(() => makeUrbanRuinB(), urbanTowers);
    inst(() => makeOre(), ores, null, 'ore');
    // 战场道具：弹药箱/油桶/沙袋 + 水岸芦苇香蒲/垂柳/荷叶睡莲/野花草甸/林缘灌木/碎砾石/雪山寒松 + 桥头与前哨战术防线（纯装饰，不占格）
    const props = [[], [], []];
    const reeds = [], bushes = [], pebbles = [], shoreBoulders = [], driftwood = [], barriers = [], lamps = [];
    const willows = [], wildflowers = [], lilyPads = [], snowPines = [];
    const onBridge = (x, z) => w.bridges?.some(br => Math.abs(x - br.x) < br.width * 0.65 && z >= 39 && z <= 57);
    for (let ty = 2; ty < w.h - 2; ty++)
      for (let tx = 2; tx < w.w - 2; tx++) {
        const idx = w.idx(tx, ty);
        const curTile = w.tiles[idx];
        const seed = hash2(tx, ty, 99);
        const s2 = hash2(tx, ty, 193);
        const cx = tx + 0.24 + seed * 0.52, cz = ty + 0.24 + s2 * 0.52;
        const onBr = onBridge(cx, cz);

        // 平静浅水湾点缀翠绿浮萍与淡粉睡莲（严格避开桥区）
        if (curTile === T.WATER && !onBr && mapType !== 'maze' && mapType !== 'arctic' && seed > 0.90) {
          let nearBank = false;
          for (let dy = -1; dy <= 1 && !nearBank; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (w.tileAt(tx + dx, ty + dy) !== T.WATER) { nearBank = true; break; }
          }
          if (nearBank) lilyPads.push({ x: cx, y: -0.205, z: cz, sx: 0.95 + s2 * 0.45, sy: 1, sz: 0.95 + s2 * 0.45, ry: seed * 6.28 });
          continue;
        }
        // 高海拔岩石山脊点缀积雪寒松（仅河谷与矿区高坡）
        if (curTile === T.ROCK && (mapType === 'river' || mapType === 'standard' || mapType === 'arctic') && seed > (mapType === 'arctic' ? 0.55 : 0.72)) {
          const rh = heightAt(cx, cz);
          if (rh > 0.85) snowPines.push({ x: cx, y: rh - 0.08, z: cz, sx: 0.95 + s2 * 0.5, sy: 1.0 + seed * 0.55, sz: 0.95 + s2 * 0.5, ry: seed * 6.28 });
          continue;
        }
        if (curTile !== T.GRASS || w.bgrid[idx] !== -1) continue;
        if (w.rift?.sites.some(p => Math.hypot(p.x - tx, p.y - ty) < 5.5)) continue;
        let nearWater = false, nearRock = false, nearTree = false, nearOre = false;
        let wdx = 0, wdz = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nt = w.tileAt(tx + dx, ty + dy);
            if (nt === T.WATER) { nearWater = true; wdx += dx; wdz += dy; }
            else if (nt === T.ROCK) nearRock = true;
            else if (nt === T.TREE) nearTree = true;
            else if (nt === T.ORE) nearOre = true;
          }
        }
        const wLen = Math.hypot(wdx, wdz) || 1;
        wdx /= wLen; wdz /= wLen;

        // 水岸芦苇香蒲（推近至真实湿沙滩水边，成簇错落分布）、湿润河滩卵石巨石、风化浮木与翠绿垂柳
        if (nearWater && !onBr) {
          const shoreX = tx + 0.5 + wdx * (0.34 + (seed - 0.5) * 0.28) + (s2 - 0.5) * 0.34;
          const shoreZ = ty + 0.5 + wdz * (0.34 + (seed - 0.5) * 0.28) + (seed - 0.5) * 0.34;
          if (mapType !== 'arctic' && seed > 0.36) {
            const sc = 0.78 + s2 * 0.58;
            reeds.push({ x: shoreX, y: heightAt(shoreX, shoreZ) - 0.02, z: shoreZ, sx: sc, sy: sc * (0.88 + seed * 0.38), sz: sc, ry: seed * 6.28 });
          }
          // 半浸浅水的自然河滩卵石群（打碎笔直水际线）
          if (s2 > 0.54) {
            const bx = tx + 0.5 + wdx * (0.48 + seed * 0.26) + (s2 - 0.5) * 0.38;
            const bz = ty + 0.5 + wdz * (0.48 + seed * 0.26) + (seed - 0.5) * 0.38;
            const bsc = 0.75 + seed * 0.78;
            shoreBoulders.push({ x: bx, y: heightAt(bx, bz) - 0.04, z: bz, sx: bsc, sy: bsc * (0.72 + s2 * 0.36), sz: bsc, ry: (seed * 11 + s2 * 7) % 6.28 });
          }
          // 偶发搁浅沙岸的风化浮木
          if (mapType !== 'maze' && mapType !== 'arctic' && seed > 0.87 && s2 < 0.45) {
            const dx2 = tx + 0.5 + wdx * 0.36, dz2 = ty + 0.5 + wdz * 0.36;
            driftwood.push({ x: dx2, y: heightAt(dx2, dz2) - 0.01, z: dz2, sx: 0.85 + s2 * 0.6, sy: 0.9, sz: 0.85 + s2 * 0.6, ry: Math.atan2(wdz, wdx) + (seed - 0.5) * 1.1 });
          }
          // 湿沙滩近水碎砾石（顺着河滩铺展而非退回草坪深处）
          if (s2 > 0.36) {
            const px = tx + 0.5 + wdx * (0.18 + seed * 0.32) + (s2 - 0.5) * 0.42;
            const pz = ty + 0.5 + wdz * (0.18 + seed * 0.32) + (seed - 0.5) * 0.42;
            const psc = 0.82 + seed * 0.75;
            pebbles.push({ x: px, y: heightAt(px, pz) - 0.01, z: pz, sx: psc, sy: psc * 0.8, sz: psc, ry: seed * 6.28 });
          }
        }
        if (nearWater && !onBr && mapType !== 'maze' && mapType !== 'arctic' && seed > 0.88 && s2 > 0.45) {
          const sc = 1.02 + seed * 0.48;
          willows.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: s2 * 6.28 });
        }
        if (nearWater && !onBr && mapType === 'arctic' && seed > 0.86 && s2 > 0.42) {
          const sc = 0.96 + seed * 0.44;
          snowPines.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc * 1.08, sz: sc, ry: s2 * 6.28 });
        }
        // 阳光草甸与河岸野花丛（非火山/雪原/废墟都市图，点缀缤纷微光花朵，赏心悦目）
        if (!onBr && mapType !== 'maze' && mapType !== 'arctic' && mapType !== 'urban' && !nearOre && ((nearWater && s2 > 0.72) || (nearTree && s2 > 0.82) || s2 > 0.972)) {
          const sc = 0.85 + seed * 0.55;
          wildflowers.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: seed * 6.28 });
        }
        // 林缘/岩麓低矮灌木丛
        if (!onBr && ((nearTree && seed > 0.68) || (nearRock && seed > 0.78) || (!nearWater && seed > 0.986))) {
          const sc = 0.72 + s2 * 0.58;
          bushes.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: s2 * 6.28 });
        }
        // 岩麓/矿床边缘碎砾石
        if (!onBr && !nearWater && ((nearRock && s2 > 0.62) || (nearOre && s2 > 0.68))) {
          const sc = 0.75 + seed * 0.65;
          pebbles.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: seed * 6.28 });
        }

        if (tx < 26 && ty > 70) continue;   // 玩家出生区留白
        if (tx > 70 && ty < 26) continue;   // 敌方出生区留白
        if (onBr) continue;
        if (seed > 0.99 && seed <= 0.994) {
          const x = tx + 0.3 + seed * 0.4, z = ty + 0.3 + ((seed * 53) % 1) * 0.4;
          props[0].push({ x, y: heightAt(x, z), z, s: 1, ry: seed * 6.28 });
        } else if (seed > 0.994 && seed <= 0.997) {
          const x = tx + 0.35 + (seed * 7 % 1) * 0.3, z = ty + 0.35 + ((seed * 71) % 1) * 0.3;
          props[1].push({ x, y: heightAt(x, z), z, s: 1, ry: seed * 6.28 });
        } else if (seed > 0.985 && seed <= 0.99) {
          const x = tx + 0.5, z = ty + 0.5;
          props[2].push({ x, y: heightAt(x, z), z, s: 1, ry: (seed * 100) % 6.28 });
        }
      }

    // 河谷桥头军事哨卡情景化微景（防撞护墩 + 探照灯柱 + 沙袋/木箱/油桶，紧贴桥肩外侧不阻挡通行）
    if (w.bridges) {
      for (const br of w.bridges) {
        for (const bz of [40.1, 55.9]) {
          const dirSign = bz < 48 ? -1 : 1;
          for (const sideSign of [-1, 1]) {
            const px = br.x + sideSign * (br.width * 0.5 + 0.75);
            const pz = bz + dirSign * 0.35;
            if (!w.inBounds(Math.floor(px), Math.floor(pz))) continue;
            const py = heightAt(px, pz);
            barriers.push({ x: px, y: py, z: pz, s: 1.0, ry: sideSign * 0.38 });
            lamps.push({ x: px + sideSign * 0.45, y: py, z: pz - dirSign * 0.4, s: 0.95, ry: sideSign > 0 ? Math.PI : 0 });
            if (sideSign < 0) props[2].push({ x: px - 0.55, y: py, z: pz + dirSign * 0.55, s: 1.05, ry: 0.22 });
            else {
              props[0].push({ x: px + 0.52, y: py, z: pz + dirSign * 0.48, s: 0.95, ry: 0.4 });
              props[1].push({ x: px + 0.85, y: py, z: pz + dirSign * 0.25, s: 1.0, ry: 1.1 });
            }
          }
        }
      }
    }

    // 初始建造厂与中立补给站外围工业道具（探照灯柱 + 防撞墩 + 补给箱，营造真实军营秩序感）
    for (const b of w.entities.values()) {
      if (b.kind !== 'building' || (b.type !== 'yard' && b.type !== 'outpost')) continue;
      const rX = b.w * 0.5 + 0.85, rZ = b.h * 0.5 + 0.85;
      const spots = [
        [b.x - rX, b.y - rZ, 0.75],
        [b.x + rX, b.y + rZ, -2.35],
      ];
      for (const [lx, lz, rot] of spots) {
        const tx = Math.floor(lx), ty = Math.floor(lz);
        if (!w.inBounds(tx, ty) || w.tiles[w.idx(tx, ty)] !== T.GRASS || w.bgrid[w.idx(tx, ty)] !== -1) continue;
        const py = heightAt(lx, lz);
        lamps.push({ x: lx, y: py, z: lz, s: 0.92, ry: rot });
        barriers.push({ x: lx + (lx < b.x ? 0.55 : -0.55), y: py, z: lz, s: 0.88, ry: 0 });
      }
    }

    // 四图专属标志性 3D 地标布置（严选空地且避开通行主路与建筑占位）
    const derricks = [], pylons = [], hedgehogs = [], ruins = [], burnedCars = [];
    const freeSpot = (x, z) => {
      const tx = Math.floor(x), ty = Math.floor(z);
      return w.inBounds(tx, ty) && w.tiles[w.idx(tx, ty)] === T.GRASS && w.bgrid[w.idx(tx, ty)] === -1
        && !onBridge(x, z) && !w.rift?.sites.some(p => Math.hypot(p.x - x, p.y - z) < 6.5);
    };
    const outposts = [...w.entities.values()].filter(b => b.kind === 'building' && b.type === 'outpost');
    if (mapType === 'standard') {
      // 工业矿区：中立补给站旁布置采矿井架与储油罐工业地标
      for (const o of outposts) {
        const dx = o.x < 48 ? -2.2 : 2.2, dz = o.y < 48 ? -1.8 : 1.8;
        if (freeSpot(o.x + dx, o.y + dz)) {
          derricks.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.32, ry: o.x < 48 ? 0.3 : Math.PI + 0.3 });
        }
      }
      for (const [mx, mz, ry] of [[24.5, 62.5, 0.5], [71.5, 33.5, 3.6]]) {
        if (freeSpot(mx, mz)) derricks.push({ x: mx, y: heightAt(mx, mz), z: mz, s: 1.22, ry });
      }
    } else if (mapType === 'maze') {
      // 玄武峡谷：补给站与峡谷隘口布设黑曜石赤核警示灯塔
      for (const o of outposts) {
        for (const [dx, dz] of [[-2.0, -2.0], [2.0, 2.0]]) {
          if (freeSpot(o.x + dx, o.y + dz)) {
            pylons.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.15, ry: dx > 0 ? 0.6 : 2.4 });
          }
        }
      }
      for (const [px, pz] of [[44.5, 48.5], [51.5, 48.5], [30.5, 55.5], [65.5, 40.5]]) {
        if (freeSpot(px, pz)) pylons.push({ x: px, y: heightAt(px, pz), z: pz, s: 1.12, ry: 0.4 });
      }
    } else if (mapType === 'plains' && !w.rift) {
      // 战火草原：中央十字路口四周布置反坦克拒马、战壕沙袋与炮毁断壁残垣
      const ringSpots = [
        [43.2, 43.2, 0.78], [52.8, 43.2, -0.78], [43.2, 52.8, -0.78], [52.8, 52.8, 0.78],
      ];
      for (const [rx, rz, rot] of ringSpots) {
        if (freeSpot(rx, rz)) ruins.push({ x: rx, y: heightAt(rx, rz), z: rz, s: 1.25, ry: rot });
        if (freeSpot(rx + (rx < 48 ? -1.1 : 1.1), rz)) {
          hedgehogs.push({ x: rx + (rx < 48 ? -1.1 : 1.1), y: heightAt(rx, rz), z: rz, s: 1.15, ry: rot + 0.3 });
        }
        if (freeSpot(rx, rz + (rz < 48 ? -1.1 : 1.1))) {
          props[2].push({ x: rx, y: heightAt(rx, rz), z: rz + (rz < 48 ? -1.1 : 1.1), s: 1.1, ry: rot });
        }
      }
      for (const o of outposts) {
        for (const [dx, dz] of [[-2.1, 1.5], [2.1, -1.5]]) {
          if (freeSpot(o.x + dx, o.y + dz)) {
            hedgehogs.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.1, ry: dx * 0.5 });
          }
        }
      }
      // 战火草原中场点缀数枚冷却后的历史弹坑遗痕（呼应「战火草原」叙事）
      for (const [cx, cz, cr] of [[45.4, 46.2, 2.2], [50.8, 49.6, 2.4], [47.2, 51.4, 1.8], [51.6, 44.8, 1.9]]) {
        if (freeSpot(cx, cz)) this.spawnScorch(cx, cz, cr, false);
      }
    } else if (mapType === 'urban') {
      const roadOverlay = buildUrbanRoadOverlay(w, heightAt, this.worldFog?.uniforms);
      if (roadOverlay) {
        this.scene.add(roadOverlay);
        this.terrainLayers.push(roadOverlay);
      }
      // 废墟都市：沿主干大道密布街灯、断壁残垣、混凝土路障与反坦克拒马
      for (const pos of [26, 36, 43, 53, 60, 70]) {
        for (const [lx, lz] of [[pos, 45.2], [pos, 50.8], [45.2, pos], [50.8, pos]]) {
          if (freeSpot(lx, lz)) lamps.push({ x: lx, y: heightAt(lx, lz), z: lz, s: 1.05, ry: 0 });
        }
      }
      for (const [rx, rz, rot] of [
        [43.4, 43.4, 0.0], [52.6, 43.4, 1.57], [43.4, 52.6, -1.57], [52.6, 52.6, 3.14],
        [33.5, 44.5, 0.0], [62.5, 51.5, 3.14], [44.5, 33.5, 1.57], [51.5, 62.5, -1.57],
      ]) {
        if (freeSpot(rx, rz)) ruins.push({ x: rx, y: heightAt(rx, rz), z: rz, s: 1.32, ry: rot });
        if (freeSpot(rx + 1.1, rz)) barriers.push({ x: rx + 1.1, y: heightAt(rx + 1.1, rz), z: rz, s: 0.96, ry: rot });
        if (freeSpot(rx - 1.1, rz + 0.8)) hedgehogs.push({ x: rx - 1.1, y: heightAt(rx - 1.1, rz + 0.8), z: rz + 0.8, s: 1.08, ry: rot + 0.4 });
      }
      for (const [cx, cz, cr] of [[46.0, 48.2, 2.0], [50.2, 46.8, 1.9], [36.5, 48.0, 1.7], [59.5, 48.0, 1.7]]) {
        if (freeSpot(cx, cz)) this.spawnScorch(cx, cz, cr, false);
      }
      // 沿废墟都市主干道路肩停放的烧毁民用残车（纯装饰，不阻挡通行）
      for (const [vx, vz, vrot] of [
        [37.6, 45.6, 0.22], [58.4, 50.4, 3.35], [45.6, 37.8, 1.72], [50.4, 58.2, -1.42],
        [31.8, 38.6, 1.52], [64.2, 57.4, -1.65], [39.0, 64.4, 0.14], [57.0, 31.6, 3.05],
      ]) {
        if (freeSpot(vx, vz)) burnedCars.push({ x: vx, y: heightAt(vx, vz), z: vz, s: 1.25, ry: vrot });
      }
    } else if (mapType === 'arctic') {
      // 雪原要塞：高地哨所警示灯塔、冰湖岸防拒马与防风路障
      for (const [px, pz] of [[31.5, 30.5], [35.5, 30.5], [59.5, 64.5], [63.5, 64.5]]) {
        if (freeSpot(px, pz)) pylons.push({ x: px, y: heightAt(px, pz), z: pz, s: 1.12, ry: 0.5 });
      }
      for (const [hx, hz, rot] of [[39.2, 48.0, 0.2], [56.8, 48.0, 3.3], [48.0, 39.2, 1.7], [48.0, 56.8, -1.4]]) {
        if (freeSpot(hx, hz)) hedgehogs.push({ x: hx, y: heightAt(hx, hz), z: hz, s: 1.15, ry: rot });
        if (freeSpot(hx + 1.0, hz + 0.6)) barriers.push({ x: hx + 1.0, y: heightAt(hx + 1.0, hz + 0.6), z: hz + 0.6, s: 0.92, ry: rot });
      }
    }

    inst(() => makeCrate(), props[0], null, 'crate');
    inst(() => makeBarrel(), props[1], null, 'barrel');
    inst(() => makeSandbags(), props[2]);
    inst(() => makeBarrier(), barriers);
    inst(() => makeLightPost(), lamps, null, 'lamp');
    inst(() => makeMineDerrick(), derricks);
    inst(() => makeCanyonPylon(), pylons, null, 'pylon');
    inst(() => makeHedgehog(), hedgehogs);
    inst(() => makeRuinedWall(), ruins);
    inst(() => makeBurnedCar(), burnedCars);
    inst(() => makeReeds(), reeds, this.lowfx ? null : { skipFirst: false, opts: { wind: 0.055, windBase: -0.20 } }, 'reeds');
    inst(() => makeBush(mapType), bushes, this.lowfx ? null : { skipFirst: false, opts: { wind: 0.022, windBase: -0.08 } }, 'bush');
    inst(() => makeSnowPine(), snowPines, treeWind, 'snowPine');
    inst(() => makeWillow(), willows, treeWind, 'willow');
    inst(() => makeWildflowers(), wildflowers, this.lowfx ? null : { skipFirst: false, opts: { wind: 0.036, windBase: -0.08 } });
    inst(() => makeLilyPad(), lilyPads);
    inst(() => makeShoreBoulder(), shoreBoulders);
    inst(() => makeDriftwood(), driftwood);
    if (pebbles.length) {
      const pebModel = makePebbles();
      const pMeshes = [];
      pebModel.traverse(m => { if (m.isMesh) pMeshes.push(m); });
      for (const src of pMeshes) {
        if (this.worldFog) applyWorldFog(src.material, this.worldFog.uniforms);
        const im = new THREE.InstancedMesh(src.geometry, src.material, pebbles.length);
        im.castShadow = false;
        im.receiveShadow = true;
        pebbles.forEach((p, i) => {
          dummy.position.set(p.x, p.y, p.z);
          dummy.scale.set(p.sx, p.sy, p.sz);
          dummy.rotation.set(0, p.ry, 0);
          dummy.updateMatrix();
          const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
          im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
        });
        this.scene.add(im);
        this.terrainLayers.push(im);
      }
    }
    // 3D 植被草簇点缀树缘、岩麓与水岸边缘（单次 InstancedMesh，零 draw-call 负担）
    const tufts = [];
    for (let ty = 1; ty < w.h - 1; ty++) {
      for (let tx = 1; tx < w.w - 1; tx++) {
        if (w.tiles[w.idx(tx, ty)] !== T.GRASS) continue;
        if (w.rift?.sites.some(p => Math.hypot(p.x - tx, p.y - ty) < 7)) continue;
        let nearNature = false;
        for (let dy = -1; dy <= 1 && !nearNature; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nt = w.tileAt(tx + dx, ty + dy);
            if (nt === T.TREE || nt === T.ROCK || nt === T.WATER) { nearNature = true; break; }
          }
        }
        const seed = hash2(tx, ty, 137);
        if ((nearNature && seed > 0.66) || (!nearNature && seed > 0.968)) {
          const x = tx + 0.18 + hash2(tx, ty, 149) * 0.64;
          const z = ty + 0.18 + hash2(tx, ty, 163) * 0.64;
          const sc = 0.72 + seed * 0.65;
          tufts.push({ x, y: heightAt(x, z), z, sx: sc, sy: sc * (0.85 + hash2(tx, ty, 179) * 0.45), sz: sc, ry: seed * 6.28 });
        }
      }
    }
    if (tufts.length) {
      const tuftModel = makeGrassTuft(mapType);
      const tMeshes = [];
      tuftModel.traverse(m => { if (m.isMesh) tMeshes.push(m); });
      for (const src of tMeshes) {
        if (this.worldFog) applyWorldFog(src.material, this.worldFog.uniforms, this.lowfx ? undefined : { wind: 0.048, windBase: -0.11 });
        const im = new THREE.InstancedMesh(src.geometry, src.material, tufts.length);
        im.castShadow = false;
        im.receiveShadow = false;
        tufts.forEach((p, i) => {
          dummy.position.set(p.x, p.y, p.z);
          dummy.scale.set(p.sx, p.sy, p.sz);
          dummy.rotation.set(0, p.ry, 0);
          dummy.updateMatrix();
          const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
          im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
        });
        this.scene.add(im);
        this.terrainLayers.push(im);
      }
    }
    if (w.mapType === 'river') this.buildBridges(w);
    this.arena = w.rift
      ? new RiftScene(w, this.worldFog?.uniforms, (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0))
      : null;
    if (this.arena) {
      this.scene.add(this.arena.group);
      this.terrainLayers.push(this.arena.group);
    }
  }

  // ---------- 桥梁装饰（河流对峙图：带伸缩缝与车辙的纹理桥面/钢桁立柱/深水桥墩/桥头琥珀航标灯） ----------
  buildBridges(w) {
    this.bridgeVisuals = [];
    const deckTex = bridgeDeckTexture();
    const deckMat = new THREE.MeshStandardMaterial({ ...(deckTex ? { map: deckTex } : {}), color: deckTex ? 0xffffff : 0x7a7b76, roughness: 0.84, metalness: 0.14 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x455360, roughness: 0.44, metalness: 0.56 });
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x56544f, roughness: 0.92, metalness: 0.08 });
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffc864, roughness: 0.2, metalness: 0.2, emissive: 0xff961e, emissiveIntensity: 2.8 });
    const ruinMat = new THREE.MeshStandardMaterial({ color: 0x353c44, roughness: 0.86, metalness: 0.32 });
    const warnMat = new THREE.MeshStandardMaterial({ color: 0xff4c3b, roughness: 0.25, metalness: 0.2, emissive: 0xff2b1e, emissiveIntensity: 3.0 });
    if (this.worldFog) {
      for (const m of [deckMat, railMat, pierMat, beaconMat, ruinMat, warnMat]) applyWorldFog(m, this.worldFog.uniforms, { hideUnexplored: false });
    }
    for (const br of w.bridges) {
      const { x: cx, width: wdt } = br;
      const startLen = this.terrainLayers.length;
      const piers = new Set();
      const deckY = w.rift ? -0.025 : 0.03;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.15, 14), deckMat);
      deck.position.set(cx, deckY, 48);
      deck.receiveShadow = true;
      deck.castShadow = true;
      this.scene.add(deck);
      this.terrainLayers.push(deck);
      for (const s of [-1, 1]) {
        const rx = cx + s * (wdt / 2 - 0.08);
        const segments = w.rift ? [[41, 44.5], [52.5, 55]] : [[41, 55]];
        for (const [start, end] of segments) {
          // 双层钢护栏（上扶手 + 下防撞梁）
          const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, end - start), railMat);
          railTop.position.set(rx, 0.34, (end + start) / 2);
          railTop.castShadow = true;
          const railLow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, end - start), railMat);
          railLow.position.set(rx, 0.14, (end + start) / 2);
          railLow.castShadow = true;
          this.scene.add(railTop, railLow);
          this.terrainLayers.push(railTop, railLow);
        }
        // 沿桥钢桁立柱 + 桥头高柱琥珀航标灯
        for (let z = 41.2; z <= 54.9; z += 2.72) {
          if (w.rift && z > 44.4 && z < 52.6) continue;
          const isEnd = z < 41.5 || z > 54.5;
          const post = new THREE.Mesh(new THREE.BoxGeometry(isEnd ? 0.24 : 0.16, isEnd ? 0.62 : 0.42, isEnd ? 0.24 : 0.16), railMat);
          post.position.set(rx, isEnd ? 0.34 : 0.24, z);
          post.castShadow = true;
          this.scene.add(post);
          this.terrainLayers.push(post);
          if (isEnd) {
            const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 8), beaconMat);
            lamp.position.set(rx, 0.70, z);
            this.scene.add(lamp);
            this.terrainLayers.push(lamp);
          }
        }
        for (const z of [43, 48, 53.5]) {
          const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 1.24, 8), pierMat);
          pier.position.set(cx + s * (wdt / 2 - 0.06), -0.38, z);
          pier.castShadow = true;
          this.scene.add(pier);
          this.terrainLayers.push(pier);
          piers.add(pier);
        }
      }
      // 重型军事钢桁架桥拱（经典红警跨河铁桥地标剪影：两侧斜腹杆+顶部净空 2.25m 圆柱横梁，战车可巍然穿行其下）
      if (!w.rift) {
        const halfW = wdt / 2 - 0.08;
        const trussZ = [42.6, 46.2, 49.8, 53.4];
        for (const s of [-1, 1]) {
          const rx = cx + s * halfW;
          // 顶部纵向主弦杆
          const topCord = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 10.9), railMat);
          topCord.position.set(rx, 2.24, 48);
          topCord.castShadow = true;
          this.scene.add(topCord);
          this.terrainLayers.push(topCord);
          // 垂直桁架立柱与两翼斜撑
          for (const tz of trussZ) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.15, 0.16), railMat);
            col.position.set(rx, 1.18, tz);
            col.castShadow = true;
            this.scene.add(col);
            this.terrainLayers.push(col);
          }
          for (const [zA, zB, slope] of [[41.2, 42.6, 0.56], [53.4, 54.8, -0.56]]) {
            const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.52, 0.14), railMat);
            brace.position.set(rx, 1.18, (zA + zB) * 0.5);
            brace.rotation.x = slope;
            brace.castShadow = true;
            this.scene.add(brace);
            this.terrainLayers.push(brace);
          }
          // 中段交叉斜拉钢桁
          for (const [zMid, tilt] of [[44.4, 0.68], [48.0, -0.68], [51.6, 0.68]]) {
            const diag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.75, 0.09), railMat);
            diag.position.set(rx, 1.18, zMid);
            diag.rotation.x = tilt;
            this.scene.add(diag);
            this.terrainLayers.push(diag);
          }
        }
        // 顶部门架横梁（使用 CylinderGeometry 避免误触桥面 BoxGeometry.width > 1 检测）
        for (const tz of trussZ) {
          const span = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, wdt - 0.12, 6), railMat);
          span.rotation.z = Math.PI / 2;
          span.position.set(cx, 2.24, tz);
          span.castShadow = true;
          this.scene.add(span);
          this.terrainLayers.push(span);
        }
      }
      const intact = this.terrainLayers.slice(startLen).filter(m => !piers.has(m));
      const ruined = [];
      const ruinedExtra = [];
      if (!w.rift) {
        const pushRuin = (...meshes) => {
          for (const m of meshes) {
            m.visible = !!br.broken;
            this.scene.add(m);
            this.terrainLayers.push(m);
            ruined.push(m);
          }
        };
        const pushExtra = (...meshes) => {
          for (const m of meshes) {
            m.visible = !!br.broken;
            this.scene.add(m);
            ruined.push(m);
            ruinedExtra.push(m);
          }
        };
        // PR #23/#32 断桥河水断口水面：不透明深河蓝遮蔽桥下原始土基，无缝衔接两侧深水河道（避免透出桥下土色）
        const biome = getBiome(w.mapType);
        const chasmWaterMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(...biome.waterDeep).lerp(new THREE.Color(...biome.waterShallow), 0.10),
          roughness: 0.16,
          metalness: 0.30,
          emissive: new THREE.Color(...biome.waterDeep).multiplyScalar(0.32),
          emissiveIntensity: 0.18,
        });
        const foamMat = new THREE.MeshBasicMaterial({ color: 0xbef2ff, transparent: true, opacity: 0.24, depthWrite: false });
        if (this.worldFog) applyWorldFog(chasmWaterMat, this.worldFog.uniforms, { hideUnexplored: false });
        const chasmWater = new THREE.Mesh(new THREE.PlaneGeometry(wdt + 0.45, 8.6), chasmWaterMat);
        chasmWater.rotation.x = -Math.PI / 2;
        chasmWater.position.set(cx, 0.055, 48);
        chasmWater.receiveShadow = true;
        chasmWater.renderOrder = 2;
        pushExtra(chasmWater);
        for (const fz of [43.9, 52.1]) {
          const foam = new THREE.Mesh(new THREE.PlaneGeometry(wdt + 0.25, 0.36), foamMat);
          foam.rotation.x = -Math.PI / 2;
          foam.position.set(cx, 0.07, fz);
          foam.renderOrder = 3;
          pushExtra(foam);
        }

        // PR #23 断桥残墩与警示路障（紧贴南北桥头断口，不向岸边乱伸长条）
        for (const [bz, dirZ] of [[43.4, -1], [52.6, 1]]) {
          for (const ox of [-1.7, -0.55, 0.6, 1.75]) {
            const rubble = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 0.42 + (Math.abs(ox) > 1 ? 0.16 : 0), 6), ruinMat);
            rubble.position.set(cx + ox, 0.14, bz + dirZ * 0.15);
            rubble.rotation.set(dirZ * 0.18, ox * 0.9, ox * 0.12);
            rubble.castShadow = true;
            pushRuin(rubble);
          }
          for (const s of [-1, 1]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.72, 6), ruinMat);
            post.position.set(cx + s * (wdt * 0.44), 0.36, bz + dirZ * 0.85);
            const redLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), warnMat);
            redLamp.position.set(cx + s * (wdt * 0.44), 0.76, bz + dirZ * 0.85);
            pushRuin(post, redLamp);
          }
        }
        // 浸入河水断口中的折断钢桁梁残骸
        for (const [ox, oz, rx, rz] of [[-1.1, 46.2, 0.42, 0.35], [1.2, 49.8, -0.48, -0.32], [0.1, 48.0, 0.28, 0.55]]) {
          const girder = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.2, 6), ruinMat);
          girder.position.set(cx + ox, 0.12, oz);
          girder.rotation.set(rx, 0.4, rz);
          pushRuin(girder);
        }
      }
      for (const m of intact) {
        m.visible = !br.broken;
        m.userData._origY = m.position.y;
      }
      const warnLamps = ruined.filter(m => m.material === warnMat);
      this.bridgeVisuals.push({
        br, intact, ruined, ruinedExtra, warnLamps,
        broken: !!br.broken, collapseT: 0, rebuildT: 0, splashStage: 0,
        fallingDebris: [], floatingPlanks: [], bar: null, lastHp: -1,
      });
    }
  }

  _getBridgePlankGeo() {
    if (!this._bridgePlankGeo) {
      const geo = new THREE.BoxGeometry(1.45, 0.14, 0.72);
      geo.userData.shared = true;
      this._bridgePlankGeo = geo;
    }
    return this._bridgePlankGeo;
  }

  _clearBridgeDebris(entry) {
    if (!entry.fallingDebris?.length) return;
    for (const d of entry.fallingDebris) {
      this.scene.remove(d.mesh);
      if (d.mesh.geometry && !d.mesh.geometry.userData?.shared) d.mesh.geometry.dispose();
      d.mesh.material?.dispose();
    }
    entry.fallingDebris.length = 0;
  }

  _clearBridgePlanks(entry) {
    if (!entry.floatingPlanks?.length) return;
    for (const p of entry.floatingPlanks) {
      this.scene.remove(p.mesh);
      p.mesh.material?.dispose();
    }
    entry.floatingPlanks.length = 0;
  }

  _spawnBridgeFloatingPlanks(entry) {
    if (entry.floatingPlanks?.length) return;
    const br = entry.br;
    const geo = this._getBridgePlankGeo();
    const specs = [
      { ox: -1.05, oz: 45.4, ry: 0.36, rx: 0.11, rz: -0.09, col: 0x545d66, phase: 0.4 },
      { ox: 0.28, oz: 48.0, ry: -0.48, rx: -0.08, rz: 0.12, col: 0x454e57, phase: 2.1 },
      { ox: 1.02, oz: 50.5, ry: 0.62, rx: 0.09, rz: 0.08, col: 0x5c646d, phase: 4.3 },
    ];
    for (const s of specs) {
      const mat = new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.86, metalness: 0.24 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(br.x + s.ox, -0.14, s.oz);
      mesh.rotation.set(s.rx, s.ry, s.rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      entry.floatingPlanks.push({ mesh, phase: s.phase + (br.id || 0) * 1.1, baseRx: s.rx, baseRz: s.rz });
    }
  }

  syncBridges() {
    if (!this.bridgeVisuals?.length) return;
    const dt = this.animDt || 0;
    for (const entry of this.bridgeVisuals) {
      const br = entry.br;
      if (!!br.broken !== entry.broken) {
        entry.broken = !!br.broken;
        for (const m of entry.intact) m.visible = !entry.broken;
        for (const m of entry.ruined) m.visible = entry.broken;
        this._clearBridgeDebris(entry);
        if (!entry.broken) this._clearBridgePlanks(entry);
        if (entry.broken && dt > 0) {
          // PR #32 动态断桥坠河演出：生成 6 块破损钢筋混凝土桥面块 + 4 根深钢桁梁段分批翻转坠入河心并激起巨浪
          entry.collapseT = 1.45;
          entry.rebuildT = 0;
          entry.splashStage = 0;
          const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b535c, roughness: 0.88, metalness: 0.22 });
          const girderMat = new THREE.MeshStandardMaterial({ color: 0x2c343d, roughness: 0.58, metalness: 0.78 });
          const wdt = br.width || 5;
          for (let i = 0; i < 6; i++) {
            const z = 44.6 + i * 1.35;
            const side = i % 2 === 0 ? -1 : 1;
            const slabM = new THREE.Mesh(new THREE.BoxGeometry(wdt * 0.44, 0.22, 1.32), deckMat.clone());
            slabM.position.set(br.x + side * wdt * 0.21, 0.34, z);
            slabM.castShadow = true;
            this.scene.add(slabM);
            entry.fallingDebris.push({
              mesh: slabM,
              delay: Math.abs(z - 48) * 0.055,
              vx: side * (0.42 + (i % 3) * 0.16),
              vy: 0.35,
              vz: (z >= 48 ? 0.32 : -0.32),
              rx: (z >= 48 ? 1.35 : -1.35),
              rz: side * 1.05,
            });
          }
          for (let i = 0; i < 4; i++) {
            const z = 45.2 + i * 1.9;
            const side = i % 2 === 0 ? -1 : 1;
            const beamM = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.2), girderMat.clone());
            beamM.position.set(br.x + side * (wdt * 0.42), 1.45, z);
            this.scene.add(beamM);
            entry.fallingDebris.push({
              mesh: beamM,
              delay: Math.abs(z - 48) * 0.05 + 0.06,
              vx: -side * 0.55,
              vy: 0.45,
              vz: (z >= 48 ? -0.25 : 0.25),
              rx: side * 1.8,
              rz: -side * 2.0,
            });
          }
          deckMat.dispose();
          girderMat.dispose();
        } else if (!entry.broken && dt > 0) {
          // 工程兵修复重建：完整桥面自水面升起就位 + 青白焊接星火
          entry.collapseT = 0;
          entry.rebuildT = 0.85;
          for (let i = 0; i < 18; i++) {
            const rz = 44 + Math.random() * 8;
            const rx = br.x + (Math.random() - 0.5) * (br.width || 5);
            this.particles?.spawn?.({
              layer: 'spark', x: rx, y: 0.45, z: rz,
              vx: (Math.random() - 0.5) * 2.2, vy: 1.8 + Math.random() * 2.2, vz: (Math.random() - 0.5) * 2.2,
              life: 0.45, size: 0.14, sizeEnd: 0.02, col0: 0xffffff, col1: 0x5ef6ff, alpha: 0.96, grav: -8.2,
            });
          }
        }
      }
      if (entry.collapseT > 0 && dt > 0) {
        entry.collapseT = Math.max(0, entry.collapseT - dt);
        const elapsed = 1.45 - entry.collapseT;
        if (elapsed >= entry.splashStage * 0.22 && entry.splashStage < 4) {
          const sz = 44.8 + entry.splashStage * 2.1;
          entry.splashStage++;
          // V212: 双层河面扩散浪环 + 碧白冲天水柱喷涌
          this.particles?.ring?.(br.x, sz, 0.25, 2.9, 0xbef4ff, 0.52);
          this.particles?.ring?.(br.x, sz, 0.55, 4.3, 0x62d6ff, 0.68);
          for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2 + entry.splashStage * 0.4;
            const spread = 0.22 + Math.random() * 0.65;
            this.particles?.spawn?.({
              layer: 'spark',
              x: br.x + Math.cos(ang) * 0.75,
              y: 0.12,
              z: sz + Math.sin(ang) * 0.55,
              vx: Math.cos(ang) * spread,
              vy: 4.6 + Math.random() * 2.6,
              vz: Math.sin(ang) * spread,
              life: 0.62 + Math.random() * 0.24,
              size: 0.28,
              sizeEnd: 0.78,
              col0: 0xf0fcff,
              col1: 0x4cc9f0,
              alpha: 0.84,
              grav: -10.5,
            });
          }
          for (let k = 0; k < 10; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.9 + Math.random() * 2.2;
            this.particles?.spawn?.({
              layer: 'smoke', x: br.x + Math.cos(ang) * 1.1, y: 0.18, z: sz + Math.sin(ang) * 0.7,
              vx: Math.cos(ang) * spd, vy: 2.2 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
              life: 0.75 + Math.random() * 0.35, size: 0.32, sizeEnd: 1.05,
              col0: 0xdff8ff, col1: 0x628fa8, alpha: 0.62, grav: -6.2,
            });
          }
        }
        for (const d of entry.fallingDebris) {
          if (elapsed < d.delay) continue;
          d.vy -= 7.4 * dt;
          d.mesh.position.x += d.vx * dt;
          d.mesh.position.y += d.vy * dt;
          d.mesh.position.z += d.vz * dt;
          d.mesh.rotation.x += d.rx * dt;
          d.mesh.rotation.z += d.rz * dt;
          if (d.mesh.position.y < -1.8) d.mesh.visible = false;
        }
        if (entry.collapseT <= 0) this._clearBridgeDebris(entry);
      } else if (entry.rebuildT > 0 && dt > 0) {
        entry.rebuildT = Math.max(0, entry.rebuildT - dt);
        const k = 1 - entry.rebuildT / 0.85;
        const ease = 1 - Math.pow(1 - k, 3);
        for (const m of entry.intact) {
          if (m.userData._origY !== undefined) m.position.y = m.userData._origY - (1 - ease) * 0.75;
        }
      }
      // V212: 断桥河心半沉浮板随波起伏（直至工程兵修复通车或切换世界时清理）
      if (entry.broken && entry.collapseT <= 1.0) {
        if (!entry.floatingPlanks?.length) this._spawnBridgeFloatingPlanks(entry);
        for (const p of entry.floatingPlanks) {
          p.mesh.position.y = -0.14 + Math.sin(this.animTime * 2.1 + p.phase) * 0.045;
          p.mesh.rotation.x = p.baseRx + Math.sin(this.animTime * 1.7 + p.phase) * 0.06;
          p.mesh.rotation.z = p.baseRz + Math.cos(this.animTime * 1.5 + p.phase * 1.3) * 0.08;
        }
      }
      // 断桥警示红灯呼吸闪烁（路阻警示清晰可读）
      if (entry.broken && entry.warnLamps?.length) {
        const pulse = 0.65 + 0.35 * Math.sin(this.animTime * 6.5 + br.id * 2.1);
        for (const lamp of entry.warnLamps) lamp.scale.setScalar(0.85 + pulse * 0.35);
      }
      const showBar = br.destructible && !br.broken && br.hp < br.maxHp - 1;
      if (!showBar) {
        if (entry.bar) entry.bar.visible = false;
        continue;
      }
      if (!entry.bar && typeof document !== 'undefined') {
        const cv = document.createElement('canvas');
        cv.width = 96; cv.height = 12;
        const tex = new THREE.CanvasTexture(cv);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
        sp.scale.set(2.4, 0.26, 1);
        sp.position.set(br.x, 2.75, 48);
        sp.renderOrder = 22;
        this.scene.add(sp);
        entry.bar = sp; entry.barCv = cv; entry.barTex = tex;
      }
      if (entry.bar) {
        entry.bar.visible = true;
        const cur = Math.ceil(br.hp);
        if (entry.lastHp !== cur) {
          entry.lastHp = cur;
          const c = entry.barCv.getContext('2d');
          c.clearRect(0, 0, 96, 12);
          c.fillStyle = 'rgba(6,14,22,0.82)'; c.fillRect(0, 0, 96, 12);
          const ratio = Math.max(0, br.hp / br.maxHp);
          c.fillStyle = ratio > 0.5 ? '#ffd866' : '#ff6454';
          c.fillRect(2, 2, 92 * ratio, 8);
          entry.barTex.needsUpdate = true;
        }
      }
      // V235 危桥 (<55% 耐久) 结构受压滚烟与钢筋脆裂火花（提醒指挥官抢修或疏散重甲过桥部队）
      if (dt > 0 && br.maxHp > 0 && br.hp < br.maxHp * 0.55) {
        if ((entry.dmgSmokeT = (entry.dmgSmokeT ?? 0) - dt) <= 0) {
          entry.dmgSmokeT = 0.22 + Math.random() * 0.14;
          const sx = br.x + (Math.random() - 0.5) * Math.max(2, (br.width || 5) * 0.72);
          const sz = (br.yStart ?? 44) + 1.2 + Math.random() * Math.max(3, ((br.yEnd ?? 51) - (br.yStart ?? 44)) - 2.4);
          this.particles?.spawn?.({
            layer: 'smoke', x: sx, y: 0.42, z: sz,
            vx: (Math.random() - 0.5) * 0.45, vy: 1.05 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.45,
            life: 0.95 + Math.random() * 0.35, size: 0.28, sizeEnd: 0.95,
            col0: 0x5c5852, col1: 0x22201e, alpha: 0.56, drag: 1.4, grav: 0.12,
          });
          if (Math.random() < 0.65) {
            const a = Math.random() * Math.PI * 2;
            this.particles?.spawn?.({
              layer: 'spark', x: sx, y: 0.48, z: sz,
              vx: Math.cos(a) * 1.4, vy: 1.8 + Math.random() * 1.4, vz: Math.sin(a) * 1.4,
              life: 0.34, size: 0.12, sizeEnd: 0.02,
              col0: 0xffe8a0, col1: 0xff6a24, alpha: 0.94, grav: -7.5,
            });
          }
        }
      }
    }
  }

  // ---------- 真 3D 全息建筑放置幽灵 + 防御塔/修理厂实时射程环 ----------
  buildGhost() {
    this.ghostRoot = new THREE.Group();
    this.ghostRoot.visible = false;
    this.ghostModelSlot = new THREE.Group();
    this.ghostHoloMat = new THREE.MeshBasicMaterial({
      color: 0x4df7a8, transparent: true, opacity: 0.34, depthWrite: false, wireframe: false,
    });
    this.ghostPad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x4df7a8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.ghostPad.rotation.x = -Math.PI / 2;
    this.ghostPad.position.y = 0.05;
    this.ghostEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.16, 1)),
      new THREE.LineBasicMaterial({ color: 0x4df7a8, transparent: true, opacity: 0.9 }),
    );
    this.ghostEdge.position.y = 0.09;
    // 防御塔/修理厂实时作用半径圈（单位圆，按实际射程缩放）
    const rPts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      rPts.push(new THREE.Vector3(Math.cos(a), 0.08, Math.sin(a)));
    }
    this.ghostRange = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(rPts),
      new THREE.LineBasicMaterial({ color: 0x57e8ff, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.ghostRange.visible = false;
    this.ghostRange.renderOrder = 7;
    this.ghostRoot.add(this.ghostModelSlot, this.ghostPad, this.ghostEdge, this.ghostRange);
    this.ghostItem = null;
    this.scene.add(this.ghostRoot);

    // V115: 池化零分配 3D 放置协同连线（光棱塔串联预览 / 精炼厂矿脉测距线 / 英雄超频感应线）
    this.ghostLinkGroup = new THREE.Group();
    this.ghostLinkGroup.visible = false;
    this.ghostLinkGroup.frustumCulled = false;
    this._ghostLinkRingGeo = new THREE.RingGeometry(0.32, 0.48, 22);
    this._ghostLinkMats = {
      prism: {
        line: new THREE.LineBasicMaterial({ color: 0x62f7ff, transparent: true, opacity: 0.92 }),
        ring: new THREE.MeshBasicMaterial({ color: 0x62f7ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      ore: {
        line: new THREE.LineBasicMaterial({ color: 0xffd152, transparent: true, opacity: 0.9 }),
        ring: new THREE.MeshBasicMaterial({ color: 0xffd152, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      boost: {
        line: new THREE.LineBasicMaterial({ color: 0x8cffb8, transparent: true, opacity: 0.9 }),
        ring: new THREE.MeshBasicMaterial({ color: 0x8cffb8, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      threat: {
        line: new THREE.LineBasicMaterial({ color: 0xff5a52, transparent: true, opacity: 0.94 }),
        ring: new THREE.MeshBasicMaterial({ color: 0xff5a52, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
      },
    };
    this._ghostLinks = [];
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(geo, this._ghostLinkMats.prism.line);
      line.renderOrder = 9;
      line.frustumCulled = false;
      line.visible = false;
      const ring = new THREE.Mesh(this._ghostLinkRingGeo, this._ghostLinkMats.prism.ring);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 9;
      ring.visible = false;
      this.ghostLinkGroup.add(line, ring);
      this._ghostLinks.push({ line, ring });
    }
    this.scene.add(this.ghostLinkGroup);
  }

  ensureGhostModel(item) {
    if (this.ghostItem === item) return;
    while (this.ghostModelSlot.children.length) {
      const ch = this.ghostModelSlot.children[0];
      this.ghostModelSlot.remove(ch);
      ch.traverse(m => { if (m.isMesh && m.geometry && !m.geometry.userData?.shared) m.geometry.dispose(); });
    }
    this.ghostItem = item;
    if (!item || !BUILDINGS[item]) return;
    const model = buildBuildingModel(item, this.world.paint(this.world.localSide));
    model.traverse(m => {
      if (!m.isMesh) return;
      const oldMats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
      for (const mt of oldMats) {
        if (!mt) continue;
        if (mt.map && mt.map !== this.contactTex && !mt.map.userData?.shared && !isHeroSharedTexture(mt.map)) mt.map.dispose();
        if (!mt.userData?.shared) mt.dispose();
      }
      m.material = this.ghostHoloMat;
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 8;
    });
    this.ghostModelSlot.add(model);
  }

  // ---------- 实体同步 ----------
  syncEntities() {
    const w = this.world;
    const now = performance.now();
    this.unitBatches.setCamera(this.cam3);
    // PR #43 收集当前选中友军明确集火的敌方目标 ID + V60 检查是否选中可进驻堡垒的步兵（用于空堡垒 0/6 槽位视觉提示）
    const focusTargets = new Set();
    let selHasGarrisonInf = false;
    if (!w.observing && this.game?.selection?.size) {
      for (const sid of this.game.selection) {
        const su = w.entities.get(sid);
        if (!su || su.dead || su.side !== w.localSide) continue;
        if (su.kind === 'building') {
          if (su.weapon && su.focusTargetId != null) focusTargets.add(su.focusTargetId);
          continue;
        }
        if (su.kind !== 'unit') continue;
        if ((su.order?.type === 'attack' || su.order?.type === 'hijack') && su.order.targetId != null) focusTargets.add(su.order.targetId);
        const sdef = UNITS[su.type];
        if (sdef?.inf && !sdef.capture) selHasGarrisonInf = true;
      }
    }
    for (const e of w.entities.values()) {
      let rec = this.meshMap.get(e.id);
      if (rec && rec.side !== e.side) {
        this.disposeEntity(rec);
        this.meshMap.delete(e.id);
        rec = null;
      }
      const mirageDecoy = isMirageDisguisedTree(w, e);
      if ((!visibleToPlayer(w, e) && !mirageDecoy) || (e.kind === 'unit' && !this.unitBatches.inView(e))) {
        if (rec) {
          rec.group.visible = false;
          if (rec.ring) rec.ring.visible = false;
          if (rec.armorArc) rec.armorArc.visible = false;
          if (rec.crippleRing) rec.crippleRing.visible = false;
          if (rec.upgradeAura) rec.upgradeAura.visible = false;
          if (rec.debuffRing) rec.debuffRing.visible = false;
          if (rec.powerWarnBeacon) rec.powerWarnBeacon.visible = false;
          if (rec.repairScanHalo) rec.repairScanHalo.visible = false;
          if (rec.fuelHazardRing) rec.fuelHazardRing.visible = false;
          if (rec.bunkerOverwatch) rec.bunkerOverwatch.visible = false;
          if (rec.overclockAura) rec.overclockAura.visible = false;
          if (rec.heroUltCrest) rec.heroUltCrest.visible = false;
          if (rec.stealthRing) rec.stealthRing.visible = false;
          if (rec.targetLock) rec.targetLock.visible = false;
          if (rec.airShadow) rec.airShadow.visible = false;
          if (rec.auraRing) rec.auraRing.visible = false;
          if (rec.bossRing) rec.bossRing.visible = false;
          if (rec.wantedRing) rec.wantedRing.visible = false;
          if (rec.vetRing) rec.vetRing.visible = false;
          if (rec.siegeRing) rec.siegeRing.visible = false;
          if (rec.buildFx?.group) rec.buildFx.group.visible = false;
          if (rec.statusBadge) rec.statusBadge.visible = false;
          rec.health = rec.hitTime = rec.shownChip = undefined;
        }
        continue;
      }
      if (!rec) {
        const paint = w.paint(e.side);
        const model = e.kind === 'unit' ? this.unitBatches.create(e.type, paint) : { group: optimizeStaticMeshes(buildBuildingModel(e.type, paint)) };
        const { group } = model;
        const unitTop = { falcon: 1.23, ghost: 1.6, reaper: 1.95, titan: 2.38, kirov: 1.25, apoc: 1.08, prism: 0.92, gunship: 1.2, carrier: 1.2, vanguard: 1.54, volkov: 1.58, flamer: 1.05, hovercraft: 1.22, tesla_trooper: 1.18, terror_drone: 0.62 }[e.type] ?? 0.65;
        const unitRad = { falcon: 1.54, titan: 0.95, apoc: 1.05, kirov: 1.68, carrier: 1.88, gunship: 1.05, prism: 0.72, mlrs: 0.72, longsword: 0.72, vanguard: 0.74, volkov: 0.78, flamer: 0.56, hovercraft: 0.98, tesla_trooper: 0.62, terror_drone: 0.56 }[e.type] ?? 0.58;
        rec = {
          ...model, kind: e.kind, side: e.side, paint,
          topY: e.kind === 'building' ? (TOP_Y[e.type] ?? 1) : unitTop,
          bar: null, chev: null, ring: null, lastHp: -1, lastLevel: -1,
          r: e.kind === 'building' ? Math.max(e.w, e.h) * 0.62 : unitRad,
          baseY: FLY_Y[e.type] || 0,
          born: now, dustT: 0, smokeT: 0,
        };
        group.position.set(e.x, rec.baseY, e.y);
        this.scene.add(group);
        this.meshMap.set(e.id, rec);
        this.livingActors?.bindEntity(e, rec);
        // 重型地面载具战术前车灯投影束（增强行军与推进立体氛围，隐身幻影自动关闭）
        if (e.kind === 'unit' && TRACKED.has(e.type) && e.type !== 'mirage' && this.headlightTex && this.headlightGeo) {
          const isFoe = w.sides[e.side]?.faction === 'enemy';
          const beam = new THREE.Mesh(
            this.headlightGeo,
            new THREE.MeshBasicMaterial({
              map: this.headlightTex,
              color: e.type === 'harvester' ? 0xffe49c : isFoe ? 0xffb078 : 0xd8f4ff,
              transparent: true, opacity: this._headlightAlpha ?? 0.24, blending: THREE.AdditiveBlending, depthWrite: false,
            }),
          );
          beam.rotation.x = -Math.PI / 2;
          const lead = (e.type === 'apoc' || e.type === 'mcv' || e.type === 'harvester') ? 1.52 : 1.24;
          beam.position.set(lead, 0.042, 0);
          beam.renderOrder = 4;
          group.add(beam);
          rec.headlight = beam;
        }
        // 雷达站顶部全息扫描光锥（径向羽化+距离刻度微弧，缓慢旋转横扫，强化军事基地科技感）
        if (e.kind === 'building' && e.type === 'radar' && group.userData?.spin?.obj) {
          const sweep = new THREE.Mesh(
            new THREE.CircleGeometry(2.35, 16, -0.34, 0.68),
            new THREE.MeshBasicMaterial({
              ...(this.radarSweepTex ? { map: this.radarSweepTex } : {}),
              color: PAINT_HEX[paint] ?? 0x4ef0ff,
              transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
            }),
          );
          sweep.rotation.x = -Math.PI / 2 + 0.16;
          sweep.position.set(0, 0.18, 0);
          sweep.renderOrder = 6;
          group.userData.spin.obj.add(sweep);
          rec.radarSweep = sweep;
        }
        // PR #31 + V228 全防御塔（含光棱塔/SAM防空阵地）/城市堡垒夜战与黄昏探照灯扫射光束（接敌自动锁定目标，待机缓慢巡逻扫射）
        if (e.kind === 'building' && SEARCHLIGHT_TURRET_TYPES.has(e.type) && this.headlightTex && this.searchlightGeo) {
          const pivot = new THREE.Group();
          pivot.position.set(0, 0.055, 0);
          const slMat = new THREE.MeshBasicMaterial({
            map: this.headlightTex,
            color: resolveSearchlightColor(e.type, e.side, w.sides[e.side]?.faction),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const cone = new THREE.Mesh(this.searchlightGeo, slMat);
          cone.rotation.x = -Math.PI / 2;
          cone.position.set(e.type === 'bunker_civ' ? 2.45 : e.type === 'sam' ? 2.35 : e.type === 'prism_tower' ? 2.25 : 2.1, 0, 0);
          cone.renderOrder = 4;
          pivot.add(cone);
          pivot.visible = false;
          group.add(pivot);
          rec.searchlight = pivot;
          rec.searchlightMat = slMat;
        }
        // PR #31 战车工厂/兵营生产线运转地面呼吸光晕（生产队列运行中可直观识别基地满负荷运转）
        if (e.kind === 'building' && (e.type === 'factory' || e.type === 'barracks') && this.contactTex) {
          const pgMat = new THREE.MeshBasicMaterial({
            map: this.contactTex,
            color: PAINT_HEX[paint] ?? 0x4ef0ff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const pg = new THREE.Mesh(new THREE.PlaneGeometry(e.w * 0.92, e.h * 0.92), pgMat);
          pg.rotation.x = -Math.PI / 2;
          pg.position.set(0, 0.048, e.h * 0.22);
          pg.renderOrder = 3;
          pg.visible = false;
          group.add(pg);
          rec.prodGlow = pg;
          rec.prodGlowMat = pgMat;
        }
        // PR #38 可占领战略地标（战略油井/科技卫星站/野战医院/补给站/桥梁维修屋）地面阵营控制环
        if (e.kind === 'building' && (e.type === 'derrick' || e.type === 'uplink' || e.type === 'hospital' || e.type === 'outpost' || e.type === 'bridge_hut')) {
          const isNeut = e.side === 'neutral';
          const ringCol = isNeut ? 0xd8c46a : (PAINT_HEX[paint] ?? 0x4ef0ff);
          const rad = Math.max(e.w, e.h) * 0.78;
          const ctrlRing = new THREE.Mesh(
            new THREE.RingGeometry(rad - 0.075, rad, 40),
            new THREE.MeshBasicMaterial({
              color: ringCol,
              transparent: true,
              opacity: isNeut ? 0.30 : 0.56,
              side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          ctrlRing.rotation.x = -Math.PI / 2;
          ctrlRing.position.y = 0.056;
          ctrlRing.renderOrder = 4;
          group.add(ctrlRing);
          rec.ctrlRing = ctrlRing;
        }
        if (e.kind === 'building') {
          this.terrainSplat?.stampBuildingPad?.(e);
          if (w.tickCount > 5 && (e.side === w.humanSide || w.spectating)) {
            rec.buildProg = 0;
            rec.buildSparkT = 0;
            rec.buildFx = this.createBuildFx(e, rec);
            this.scene.add(rec.buildFx.group);
            this.particles?.buildDust?.(e.x, e.y, Math.max(e.w, e.h) * 0.55);
          }
        }
      }
      if (mirageDecoy) {
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(e.x, e.y)) : 0;
        const mud = rec.group.userData;
        rec.group.visible = true;
        rec.group.position.set(e.x, gy, e.y);
        if (mud.treeGroup) mud.treeGroup.visible = true;
        if (mud.tankGroup) mud.tankGroup.visible = false;
        rec.cloaked = true;
        if (rec.bar) rec.bar.visible = false;
        if (rec.chev) rec.chev.visible = false;
        if (rec.ring) rec.ring.visible = false;
        if (rec.armorArc) rec.armorArc.visible = false;
        if (rec.crippleRing) rec.crippleRing.visible = false;
        if (rec.upgradeAura) rec.upgradeAura.visible = false;
        if (rec.debuffRing) rec.debuffRing.visible = false;
        if (rec.stealthRing) rec.stealthRing.visible = false;
        if (rec.targetLock) rec.targetLock.visible = false;
        if (rec.airShadow) rec.airShadow.visible = false;
        if (rec.auraRing) rec.auraRing.visible = false;
        if (rec.bossRing) rec.bossRing.visible = false;
        if (rec.wantedRing) rec.wantedRing.visible = false;
        if (rec.vetRing) rec.vetRing.visible = false;
        if (rec.siegeRing) rec.siegeRing.visible = false;
        if (rec.statusBadge) rec.statusBadge.visible = false;
        continue;
      }
      rec.group.visible = true;
      const ud = rec.group.userData;
      const dt = this.animDt;

      // 全息脚手架建造动画（取代旧版弹性拉扁，呈现线框投影 + 扫描能环 + 焊接火花）
      let buildOffsetY = 0;
      if (rec.kind === 'building' && rec.buildProg !== undefined) {
        rec.buildProg = Math.min(1, rec.buildProg + dt * 1.45);
        const ease = 1 - Math.pow(1 - rec.buildProg, 3);
        buildOffsetY = -(1 - ease) * Math.min(0.45, rec.topY * 0.36);
        if (rec.buildFx) {
          const fade = 1 - Math.max(0, (rec.buildProg - 0.68) / 0.32);
          const scanY = 0.06 + ease * (rec.topY * 1.06);
          rec.buildFx.scan.position.y = scanY;
          rec.buildFx.cage.material.opacity = 0.72 * fade;
          rec.buildFx.scan.material.opacity = 0.36 * fade;
          rec.buildFx.group.visible = true;
          if (dt > 0 && rec.buildProg < 0.88 && (rec.buildSparkT -= dt) <= 0) {
            rec.buildSparkT = 0.075;
            const ang = this.animTime * 9 + e.id;
            const rx = Math.cos(ang) * e.w * 0.46, rz = Math.sin(ang) * e.h * 0.46;
            this.particles?.spawn?.({
              x: e.x + rx, y: scanY, z: e.y + rz,
              vx: rx * 1.1, vy: 1.2 + Math.random() * 0.8, vz: rz * 1.1,
              life: 0.24, size: 0.11, sizeEnd: 0.02,
              col0: 0xffffff, col1: PAINT_HEX[rec.paint] ?? 0x47f4ff, alpha: 0.95, grav: -4.2,
            });
          }
        }
        if (rec.buildProg >= 1) {
          this.disposeBuildFx(rec);
          rec.buildProg = undefined;
        }
      }
      const groundY = this.terrainField ? Math.max(0, this.terrainField.heightAt(e.x, e.y)) : 0;
      const onWater = e.kind === 'unit' && UNITS[e.type]?.amphibious && w.tileAt(Math.floor(e.x), Math.floor(e.y)) === T.WATER;
      const hoverLift = onWater ? (0.09 + Math.sin(this.animTime * 4.8 + e.id) * 0.04) : (e.type === 'hovercraft' ? 0.04 : 0);
      const gy = FLY_Y[e.type] ? rec.baseY + groundY * 0.4 + Math.sin(this.animTime * 2.1 + e.id) * 0.09 : rec.baseY + groundY + hoverLift + buildOffsetY;
      rec.group.position.set(e.x, gy, e.y);
      const isInfUnit = e.kind === 'unit' && !!UNITS[e.type]?.inf;
      if (e.kind === 'unit') {
        rec.group.rotation.order = 'YXZ';
        // V48 步兵受火力压制时实体伏低隐蔽（视觉可见贴地蹲伏）；待命步兵缓慢呼吸警戒张望
        if (isInfUnit && e.suppressed > 0) {
          rec.group.rotation.y = -e.dir;
          rec.group.scale.y = 0.72 + Math.sin(this.animTime * 22 + e.id) * 0.015;
        } else if (isInfUnit && !e.path && e.targetId == null) {
          const wCycle = this.animTime * 0.42 + e.id * 1.91;
          const glance = Math.tanh(Math.sin(wCycle) * 2.1) * 0.24;
          rec.group.rotation.y = -e.dir + glance;
          rec.group.scale.y = 1 + Math.sin(this.animTime * 2.7 + e.id) * 0.018;
        } else {
          rec.group.rotation.y = -e.dir;
          if (isInfUnit && rec.group.scale.y !== 1) rec.group.scale.y = 1;
        }
      }
      if (ud.airframe) {
        animateFalcon(rec.group, this.animTime, !!e.path, !!e.field);
        if (dt && e.path && (rec.jetTimer = (rec.jetTimer || 0) - dt) <= 0) {
          rec.jetTimer = .044;
          for (const z of [-.47, .47]) {
            const p = ud.airframe.body.localToWorld(new THREE.Vector3(-1.3, .15, z));
            this.particles.spawn({ x: p.x, y: p.y, z: p.z, life: .28, size: .23, sizeEnd: .04,
              col0: 0xffffff, col1: PAINT_HEX[rec.paint], alpha: .9 });
          }
        }
      }
      // 建筑战损形变：33% 血以下结构歪斜+下沉（每栋倾斜方向固定，维修后平滑复原）
      if (rec.kind === 'building') {
        if (e.hp < e.maxHp * 0.33) {
          const k = 1 - e.hp / (e.maxHp * 0.33);
          rec.ruinTilt ??= (((e.id * 2654435761) >>> 16) % 100 / 100 - 0.5) * 0.12;
          rec.group.rotation.z = rec.ruinTilt * k;
          rec.group.position.y -= k * 0.08;
        } else if (rec.group.rotation.z !== 0) {
          rec.group.rotation.z *= 0.9;
        }
      }

      // 行走动画：机甲/步兵腿部摆动（hip/knee 关节）
      if (ud.legs && e.kind === 'unit') {
        const moving = !!e.path;
        rec.walk = (rec.walk ?? Math.random() * 6) + (moving ? this.frameDt * (e.type === 'titan' ? 5.2 : 11) : 0);
        const ease = Math.min(1, dt * 10);
        ud.legs.forEach((leg, i) => {
          const ph = rec.walk + i * Math.PI;
          const hipT = moving ? Math.sin(ph) * (e.type === 'titan' ? 0.45 : 0.6) : 0;
          const kneeT = moving ? Math.max(0, Math.sin(ph - 0.7)) * 0.7 : 0;
          leg.hip.rotation.x += (hipT - leg.hip.rotation.x) * ease;
          if (leg.knee) leg.knee.rotation.x += (kneeT - leg.knee.rotation.x) * ease;
        });
      }
      // 履带/轮式真实物理悬挂（地形坡度贴合 + 起步抬头/急刹点头 + 急转侧倾 + 怠速微振 + 车辙抛泥）
      if (TRACKED.has(e.type) || e.type === 'hovercraft') {
        const kick = (e.recoil || 0) / 5;
        const moving = !!e.path;
        // 地形坡度采样：坦克爬上高地斜坡时车头自然昂起、下坡时车头下俯，彻底告别平着穿模进斜坡！
        let slopePitch = 0, slopeRoll = 0;
        if (this.terrainField && !onWater) {
          const cs = Math.cos(e.dir), sn = Math.sin(e.dir);
          const hF = Math.max(0, this.terrainField.heightAt(e.x + cs * 0.55, e.y + sn * 0.55));
          const hB = Math.max(0, this.terrainField.heightAt(e.x - cs * 0.55, e.y - sn * 0.55));
          const hL = Math.max(0, this.terrainField.heightAt(e.x - sn * 0.45, e.y + cs * 0.45));
          const hR = Math.max(0, this.terrainField.heightAt(e.x + sn * 0.45, e.y - cs * 0.45));
          slopePitch = Math.max(-0.26, Math.min(0.26, Math.atan2(hF - hB, 1.10) * 0.92));
          slopeRoll = Math.max(-0.22, Math.min(0.22, Math.atan2(hL - hR, 0.90) * 0.85));
        }
        // 起步抬头 / 急刹重甲点头 / 转弯离心侧倾（弹簧阻尼自然回弹）
        if (dt > 0) {
          if (rec._prevMov !== undefined && moving !== rec._prevMov) {
            rec._suspPitch = (rec._suspPitch || 0) + (moving ? 0.052 : -0.068);
          }
          rec._prevMov = moving;
          if (rec._prevHead !== undefined) {
            const turnDelta = Math.atan2(Math.sin(e.dir - rec._prevHead), Math.cos(e.dir - rec._prevHead));
            const targetRoll = Math.max(-0.085, Math.min(0.085, turnDelta * 0.65));
            rec._turnRoll = (rec._turnRoll || 0) + (targetRoll - (rec._turnRoll || 0)) * Math.min(1, dt * 8);
          }
          rec._prevHead = e.dir;
          const damp = Math.exp(-dt * 7.5);
          rec._suspPitch = (rec._suspPitch || 0) * damp;
          rec._slopeP = (rec._slopeP ?? slopePitch) + (slopePitch - (rec._slopeP ?? slopePitch)) * Math.min(1, dt * 9);
          rec._slopeR = (rec._slopeR ?? slopeRoll) + (slopeRoll - (rec._slopeR ?? slopeRoll)) * Math.min(1, dt * 9);
        }
        const sp = rec._slopeP ?? slopePitch;
        const sr = rec._slopeR ?? slopeRoll;
        const susp = rec._suspPitch || 0;
        const tRoll = rec._turnRoll || 0;
        // V92 重伤重甲车体机械倾斜与下沉（≤38% 耐久清晰可见底盘侧倾，修好后平滑复原）
        const critHeavy = UNITS[e.type]?.armor === 'heavy' && e.maxHp > 0 && (e.hp / e.maxHp) <= 0.38;
        const dmgRatio = critHeavy ? Math.min(1, 1 - (e.hp / e.maxHp) / 0.38) : 0;
        const dmgRoll = critHeavy ? ((e.id % 2 ? 1 : -1) * (0.045 + dmgRatio * 0.065)) : 0;
        const dmgPitch = critHeavy ? (0.025 + dmgRatio * 0.035) : 0;
        if (moving) {
          const t = this.animTime;
          rec.group.rotation.z = sp + susp + dmgPitch + Math.sin(t * 9 + e.id) * 0.020 + kick * 0.085;
          rec.group.rotation.x = sr + tRoll + dmgRoll + Math.cos(t * 7.3 + e.id * 2) * 0.014;
          if (dt > 0 && TRACKED.has(e.type)) {
            if (rec.lastTrackX === undefined) { rec.lastTrackX = e.x; rec.lastTrackY = e.y; rec.lastTrackDir = e.dir; }
            else if (Math.hypot(e.x - rec.lastTrackX, e.y - rec.lastTrackY) >= 0.48) {
              const dDir = Math.abs(Math.atan2(Math.sin(e.dir - (rec.lastTrackDir ?? e.dir)), Math.cos(e.dir - (rec.lastTrackDir ?? e.dir))));
              rec.lastTrackX = e.x; rec.lastTrackY = e.y; rec.lastTrackDir = e.dir;
              const wide = e.type === 'apoc' || e.type === 'mcv' || e.type === 'harvester';
              const sharpTurn = dDir > 0.34;
              this.stampTrack(e.x - Math.cos(e.dir) * 0.28, e.y - Math.sin(e.dir) * 0.28, e.dir, wide ? 1.18 : 0.88, { sharp: sharpTurn });
              // 急转抛泥/溅雪碎屑
              if (sharpTurn) {
                const tile = w.tileAt(Math.floor(e.x), Math.floor(e.y));
                const st = trackStyleForTile(tile, w.mapType, this.scenic?.weather);
                for (let k = 0; k < 3; k++) {
                  const sa = e.dir + Math.PI + (Math.random() - 0.5) * 1.1;
                  this.particles?.spawn?.({
                    layer: 'spark', x: e.x - Math.cos(e.dir) * 0.35, y: groundY + 0.10, z: e.y - Math.sin(e.dir) * 0.35,
                    vx: Math.cos(sa) * (1.2 + Math.random() * 1.2), vy: 1.0 + Math.random() * 0.9, vz: Math.sin(sa) * (1.2 + Math.random() * 1.2),
                    life: 0.32, size: 0.12, sizeEnd: 0.04, col0: st.mudCol, col1: st.tint, alpha: 0.85, grav: -7.2,
                  });
                }
              }
            }
          }
        } else {
          // 停机怠速引擎轻微律动 + 保持真实地形坡度贴合
          const rumble = Math.sin(this.animTime * 24 + e.id * 1.7) * 0.004;
          rec.group.rotation.z = sp + susp + dmgPitch + kick * 0.085 + rumble;
          rec.group.rotation.x = sr + tRoll * 0.4 + dmgRoll + rumble * 0.5;
        }
      } else if (e.kind === 'unit' && UNITS[e.type]?.fly && !ud.airframe) {
        // V219: 飞行单位拟真转弯压坡侧倾（Bank Roll）+ 巡航俯冲抬头姿态
        const heavyAir = e.type === 'kirov' || e.type === 'carrier' || e.type === 'gunship';
        const maxBank = heavyAir ? 0.16 : 0.42;
        const moving = !!e.path;
        if (dt > 0) {
          if (rec._airPrevDir !== undefined) {
            const turnDelta = Math.atan2(Math.sin(e.dir - rec._airPrevDir), Math.cos(e.dir - rec._airPrevDir));
            const wantBank = Math.max(-maxBank, Math.min(maxBank, (turnDelta / Math.max(0.016, dt)) * (heavyAir ? 0.06 : 0.14)));
            rec._airBank = (rec._airBank || 0) + (wantBank - (rec._airBank || 0)) * Math.min(1, dt * 6.5);
          }
          rec._airPrevDir = e.dir;
          const wantPitch = moving ? (heavyAir ? -0.04 : -0.09) : 0.01;
          rec._airPitch = (rec._airPitch || 0) + (wantPitch - (rec._airPitch || 0)) * Math.min(1, dt * 5.0);
        }
        const sway = Math.sin(this.animTime * (heavyAir ? 1.5 : 2.6) + e.id) * (heavyAir ? 0.018 : 0.032);
        rec.group.rotation.x = (rec._airBank || 0) + sway;
        rec.group.rotation.z = (rec._airPitch || 0) + Math.cos(this.animTime * 1.9 + e.id) * 0.014;
      }
      // PR #27 泰坦重型机甲大步压地脚印与震尘
      if (e.type === 'titan' && e.path && dt > 0) {
        if (rec.lastStepX === undefined) { rec.lastStepX = e.x; rec.lastStepY = e.y; }
        else if (Math.hypot(e.x - rec.lastStepX, e.y - rec.lastStepY) >= 0.88) {
          rec.lastStepX = e.x; rec.lastStepY = e.y;
          this.stampTrack(e.x, e.y, e.dir, 0.78, { mech: true });
          this.particles?.dust?.(e.x, e.y);
        }
      }
      // PR #27 活态发动机尾气（怠速微烟 / 冷启动加速浓黑涡轮喷烟 / 离子冷却轻雾 / 战损漏油黑烟）
      const ex = e.kind === 'unit' ? EXHAUST_PROFILE[e.type] : null;
      if (ex && dt > 0) {
        const isMoving = !!e.path;
        const justStarted = isMoving && rec._wasMoving === false;
        rec._wasMoving = isMoving;
        const hpRatio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
        const exX = e.x + Math.cos(e.dir) * ex.offset;
        const exZ = e.y + Math.sin(e.dir) * ex.offset;
        const exY = gy + ex.height;
        if (justStarted && ex.kind === 'diesel') {
          // 启动瞬间涡轮增压喷出一团浓重柴油黑烟 + 排气管橙红火星
          for (let p = 0; p < 3; p++) {
            this.particles?.spawn?.({
              layer: 'smoke',
              x: exX + (Math.random() - 0.5) * 0.16, y: exY, z: exZ + (Math.random() - 0.5) * 0.16,
              vx: -Math.cos(e.dir) * (0.9 + p * 0.35), vy: 0.72 + Math.random() * 0.35, vz: -Math.sin(e.dir) * (0.9 + p * 0.35),
              life: 0.72, size: ex.heavy ? 0.24 : 0.18, sizeEnd: ex.heavy ? 0.72 : 0.52,
              col0: 0x3b3835, col1: 0x1a1816, alpha: 0.52,
            });
          }
          this.particles?.spawn?.({
            layer: 'spark', x: exX, y: exY, z: exZ,
            vx: -Math.cos(e.dir) * 1.4, vy: 0.9, vz: -Math.sin(e.dir) * 1.4,
            life: 0.22, size: 0.11, sizeEnd: 0.02, col0: 0xffd27a, col1: 0xff5a18, alpha: 0.92,
          });
        }
        const rate = isMoving ? ex.rate : ex.rate * 2.4;
        if ((rec.exT = (rec.exT ?? Math.random() * rate) - dt) <= 0) {
          rec.exT = rate + Math.random() * 0.08;
          if (ex.kind === 'diesel') {
            const dark = hpRatio < 0.55 || ex.heavy;
            const wv = this.scenic?.getWind?.(this.animTime) || { x: 0.45, z: 0.14 };
            this.particles?.spawn?.({
              layer: 'smoke',
              x: exX + (Math.random() - 0.5) * 0.12, y: exY, z: exZ + (Math.random() - 0.5) * 0.12,
              vx: -Math.cos(e.dir) * (isMoving ? 0.52 : 0.12) + wv.x * 0.45 + (Math.random() - 0.5) * 0.14,
              vy: 0.56 + Math.random() * 0.28,
              vz: -Math.sin(e.dir) * (isMoving ? 0.52 : 0.12) + wv.z * 0.45 + (Math.random() - 0.5) * 0.14,
              life: 0.85 + Math.random() * 0.30,
              size: isMoving ? 0.24 : 0.16, sizeEnd: dark ? 0.72 : 0.56,
              col0: hpRatio < 0.55 ? 0x36322e : 0x7a8088, col1: dark ? 0x1a1816 : 0x3f444c,
              alpha: hpRatio < 0.55 ? 0.64 : isMoving ? 0.46 : 0.26,
            });
            // 战损引擎冒油烟 + 漏油黑渍 + 零星电路火花
            if (hpRatio < 0.55) {
              if (Math.random() < 0.45) {
                this.particles?.spawn?.({
                  layer: 'spark', x: exX, y: exY + 0.05, z: exZ,
                  vx: (Math.random() - 0.5) * 1.1, vy: 1.2 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.1,
                  life: 0.28, size: 0.10, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5a18, alpha: 0.92, grav: -5.5,
                });
              }
              if (isMoving && Math.random() < 0.32) {
                this.stampTrack(exX, exZ, e.dir, 0.52, { oil: true });
              }
            }
          } else if (ex.kind === 'ion') {
            this.particles?.spawn?.({
              layer: 'add', x: exX, y: exY, z: exZ,
              vx: -Math.cos(e.dir) * 0.25, vy: 0.35 + Math.random() * 0.2, vz: -Math.sin(e.dir) * 0.25,
              life: 0.48, size: 0.12, sizeEnd: 0.28, col0: 0x9efaff, col1: 0x3298d8, alpha: isMoving ? 0.42 : 0.24,
            });
          } else if (ex.kind === 'tesla') {
            this.particles?.spawn?.({
              layer: 'spark', x: exX, y: exY, z: exZ,
              vx: (Math.random() - 0.5) * 0.7, vy: 0.65 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.7,
              life: 0.26, size: 0.11, sizeEnd: 0.02, col0: 0xffe48a, col1: 0xff6e28, alpha: 0.86,
            });
          }
        }
      }
      // V270 重伤战机高空起火尾迹（真实航高 gy 黑烟+引擎火舌+坠落火星）与危损建筑火灾浓烟柱（贴合高地 groundY）
      const dmgTrail = dt > 0 ? computeBattleDamageTrailSpec(e) : null;
      if (dmgTrail && (rec.dmgTrailT = (rec.dmgTrailT ?? 0.08) - dt) <= 0) {
        rec.dmgTrailT = dmgTrail.interval * (0.8 + Math.random() * 0.4);
        if (dmgTrail.kind === 'airBurn') {
          const offsets = dmgTrail.heavy && dmgTrail.critical ? [-0.62, 0.62] : [0];
          const sx = -Math.sin(e.dir || 0), sz = Math.cos(e.dir || 0);
          const airLift = dmgTrail.heavy ? 0.78 : 0.36;
          for (const lat of offsets) {
            const px = e.x - Math.cos(e.dir || 0) * (dmgTrail.heavy ? 0.75 : 0.4) + sx * lat;
            const pz = e.y - Math.sin(e.dir || 0) * (dmgTrail.heavy ? 0.75 : 0.4) + sz * lat;
            this.particles?.spawn?.({
              layer: 'smoke', x: px, y: gy + airLift, z: pz,
              vx: -Math.cos(e.dir || 0) * 0.95 + (Math.random() - 0.5) * 0.45,
              vy: 0.55 + Math.random() * 0.35,
              vz: -Math.sin(e.dir || 0) * 0.95 + (Math.random() - 0.5) * 0.45,
              life: 1.15, size: dmgTrail.smokeSize, sizeEnd: dmgTrail.smokeSize * 2.4,
              col0: 0x302924, col1: 0x100e0c, alpha: dmgTrail.critical ? 0.84 : 0.62,
            });
            if (Math.random() < dmgTrail.flameChance) {
              this.particles?.spawn?.({
                layer: 'add', x: px, y: gy + airLift - 0.08, z: pz,
                vx: -Math.cos(e.dir || 0) * 0.45, vy: 0.68 + Math.random() * 0.45, vz: -Math.sin(e.dir || 0) * 0.45,
                life: 0.42, size: dmgTrail.flameSize, sizeEnd: 0.08,
                col0: 0xfff4a8, col1: 0xff3c0c, alpha: 0.98,
              });
              this.particles?.spawn?.({
                layer: 'spark', x: px, y: gy + airLift * 0.6, z: pz,
                vx: (Math.random() - 0.5) * 1.4, vy: -0.7 - Math.random() * 0.9, vz: (Math.random() - 0.5) * 1.4,
                life: 0.54, size: 0.15, sizeEnd: 0.03, col0: 0xffe896, col1: 0xff3c0a, alpha: 0.96, grav: -5.8,
              });
            }
          }
        } else {
          const rx = e.x + (Math.random() - 0.5) * (e.w || 2) * 0.46;
          const rz = e.y + (Math.random() - 0.5) * (e.h || 2) * 0.46;
          const ry = groundY + rec.topY + 0.16;
          this.particles?.spawn?.({
            layer: 'smoke', x: rx, y: ry + 0.18, z: rz,
            vx: (Math.random() - 0.5) * 0.35, vy: 1.25 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.35,
            life: 1.30, size: dmgTrail.smokeSize, sizeEnd: dmgTrail.smokeSize * 2.5,
            col0: 0x2e2620, col1: 0x0e0c0a, alpha: dmgTrail.critical ? 0.80 : 0.58,
          });
          if (Math.random() < dmgTrail.flameChance) {
            this.particles?.spawn?.({
              layer: 'add', x: rx, y: ry, z: rz,
              vx: (Math.random() - 0.5) * 0.30, vy: 1.15 + Math.random() * 0.60, vz: (Math.random() - 0.5) * 0.30,
              life: 0.46, size: dmgTrail.flameSize, sizeEnd: 0.08,
              col0: 0xfff5b0, col1: 0xff360a, alpha: 0.96,
            });
          }
        }
      }
      // PR #27/#33 气垫登陆艇水面扩散涟漪 + 双涵道尾流白沫水花
      if (onWater && dt > 0 && (rec.ripT = (rec.ripT ?? 0) - dt) <= 0) {
        rec.ripT = e.path ? 0.18 : 0.55;
        this.waterRipples?.spawn?.(e.x, e.y, 0.55, e.path ? 2.35 : 1.55, 1.35, e.path ? 0.54 : 0.30);
        if (e.path && e.type === 'hovercraft') {
          const bx = e.x - Math.cos(e.dir) * 0.72, bz = e.y - Math.sin(e.dir) * 0.72;
          const sx = -Math.sin(e.dir), sz = Math.cos(e.dir);
          for (const sideS of [-0.35, 0.35]) {
            this.particles?.spawn?.({
              layer: 'smoke', x: bx + sx * sideS, y: 0.16, z: bz + sz * sideS,
              vx: -Math.cos(e.dir) * 1.4 + sx * sideS * 1.6, vy: 0.65 + Math.random() * 0.5, vz: -Math.sin(e.dir) * 1.4 + sz * sideS * 1.6,
              life: 0.42 + Math.random() * 0.2, size: 0.18, sizeEnd: 0.52,
              col0: 0xe6fbff, col1: 0x76c2dc, alpha: 0.56, grav: -2.2,
            });
          }
        }
      }
      // PR #27 修理厂/自修蓝白电焊火花 + 精炼厂卸矿熔金蒸汽
      if (dt > 0) {
        if (rec.prevHp !== undefined && e.hp > rec.prevHp + 0.35 && (rec.weldT = (rec.weldT ?? 0) - dt) <= 0) {
          rec.weldT = 0.12;
          for (let k = 0; k < 3; k++) {
            const a = Math.random() * Math.PI * 2;
            this.particles?.spawn?.({
              layer: 'spark', x: e.x + (Math.random() - 0.5) * 0.5, y: gy + 0.45, z: e.y + (Math.random() - 0.5) * 0.5,
              vx: Math.cos(a) * (1.2 + Math.random() * 1.4), vy: 1.4 + Math.random() * 1.2, vz: Math.sin(a) * (1.2 + Math.random() * 1.4),
              life: 0.30, size: 0.11, sizeEnd: 0.02, col0: 0xffffff, col1: 0x5cf4ff, alpha: 0.96, grav: -7.5,
            });
          }
        }
        // 单兵/车组战地故事微语（低血求援 / 修理满血返场 / 登陆艇首次渡河，全局限频每 7s 至多 1 条绝不刷屏）
        if (e.kind === 'unit' && e.side === w.localSide && !w.observing) {
          const hpR = e.maxHp > 0 ? e.hp / e.maxHp : 1;
          if (hpR < 0.32) rec._wasLowHp = true;
          const canBark = (this.animTime - (this._lastBarkT ?? -99)) >= 7.0;
          if (canBark && hpR < 0.28 && !rec._barkedLow && e.hp > 0) {
            rec._barkedLow = true;
            this._lastBarkT = this.animTime;
            const bk = pickUnitBark('lowHp', e.id, isEn());
            if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.3, ttl: 62, max: 62 });
          } else if (canBark && rec._wasLowHp && hpR >= 0.98 && !rec._barkedRepaired) {
            rec._barkedRepaired = true;
            this._lastBarkT = this.animTime;
            const bk = pickUnitBark('repaired', e.id, isEn());
            if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.3, ttl: 62, max: 62 });
          } else if (canBark && onWater && e.type === 'hovercraft' && !rec._barkedWater) {
            rec._barkedWater = true;
            this._lastBarkT = this.animTime;
            const bk = pickUnitBark('waterSkim', e.id, isEn());
            if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.5, ttl: 62, max: 62 });
          }
        }
        rec.prevHp = e.hp;
      }
      if (e.type === 'refinery' && dt > 0 && (rec.smeltT = (rec.smeltT ?? 0) - dt) <= 0) {
        const unloading = w.unitsOf(e.side).some(u => u.type === 'harvester' && (u.harvest?.state === 'toRefinery' || u.harvest?.state === 'unload') && Math.hypot(u.x - e.x, u.y - e.y) < 3.6);
        if (unloading) {
          rec.smeltT = 0.16;
          this.particles?.spawn?.({
            layer: 'smoke', x: e.x - 0.4, y: gy + 1.15, z: e.y - 0.3,
            vx: 0.25, vy: 1.35, vz: 0.15, life: 0.95, size: 0.28, sizeEnd: 0.92, col0: 0xf4f8fc, col1: 0x9cb4c8, alpha: 0.42,
          });
          for (let k = 0; k < 3; k++) {
            const a = Math.random() * Math.PI * 2;
            this.particles?.spawn?.({
              layer: 'spark', x: e.x + 0.35, y: gy + 0.65, z: e.y + 0.25,
              vx: Math.cos(a) * 1.4, vy: 1.8 + Math.random() * 1.2, vz: Math.sin(a) * 1.4,
              life: 0.42, size: 0.13, sizeEnd: 0.02, col0: 0xfff4b0, col1: 0xffa624, alpha: 0.95, grav: -6.5,
            });
          }
        }
      }
      // PR #34 采矿车后斗动态金晶满载堆（随载矿量 0→100% 隆起发光，满载返航一眼辨认）+ 修正开采星火触发状态
      if (e.type === 'harvester') {
        const cap = ECON.loadAmount * (w.upgrades?.[e.side]?.mine || 1);
        const fill = Math.max(0, Math.min(1, (e.load || 0) / Math.max(1, cap)));
        if (fill > 0.06) {
          if (!rec.orePile) {
            const pg = new THREE.Group();
            const oreMat = new THREE.MeshStandardMaterial({
              color: 0xffc83b, roughness: 0.32, metalness: 0.58,
              emissive: new THREE.Color(0xff9c1a), emissiveIntensity: 0.85,
            });
            const m1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), oreMat);
            m1.scale.set(1.35, 0.72, 1.05);
            const m2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), oreMat);
            m2.position.set(0.14, 0.06, 0.09);
            const m3 = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), oreMat);
            m3.position.set(-0.15, 0.05, -0.08);
            pg.add(m1, m2, m3);
            pg.position.set(-0.22, 0.46, 0);
            rec.group.add(pg);
            rec.orePile = pg;
            rec.orePileMat = oreMat;
          }
          rec.orePile.visible = true;
          rec.orePile.scale.set(0.55 + fill * 0.55, 0.32 + fill * 0.85, 0.55 + fill * 0.55);
          rec.orePileMat.emissiveIntensity = 0.45 + fill * 1.15;
        } else if (rec.orePile) {
          rec.orePile.visible = false;
        }
      }
      // 采矿车作业金矿开采星火（矿铲前迸发晶碎金光与采掘尘雾）+ PR #42 3D 金色晶矿抽取光束与地面熔金环
      if (e.type === 'harvester') {
        const mining = e.harvest?.state === 'loading' || e.state === 'harvest';
        if (mining) {
          if (!rec.mineBeam) {
            const mb = new THREE.Group();
            // 从驾驶室前采掘激光头 (0.58, 0.30, 0) 斜射向矿铲前方金晶簇 (1.02, 0.05, 0) — 纤细锐利高精度工业激光（拒绝大面积泛白光团）
            const outerMat = new THREE.MeshBasicMaterial({
              color: 0xffaa26, transparent: true, opacity: 0.26, side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.078, 0.52, 10, 1, true), outerMat);
            outer.position.set(0.80, 0.175, 0);
            outer.rotation.z = 1.07;
            outer.renderOrder = 14;
            const coreMat = new THREE.MeshBasicMaterial({
              color: 0xfff8d8, transparent: true, opacity: 0.84, side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const core = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.020, 0.52, 8, 1, true), coreMat);
            core.position.set(0.80, 0.175, 0);
            core.rotation.z = 1.07;
            core.renderOrder = 15;
            const ringMat = new THREE.MeshBasicMaterial({
              color: 0xffc642, transparent: true, opacity: 0.54, side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.185, 0.228, 24), ringMat);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(1.02, 0.055, 0);
            ring.renderOrder = 14;
            mb.add(outer, core, ring);
            let flare = null;
            if (typeof document !== 'undefined') {
              const fMat = new THREE.SpriteMaterial({
                map: this.ensureHitGlowTex(), color: 0xffd258, transparent: true, opacity: 0.44,
                blending: THREE.AdditiveBlending, depthWrite: false,
              });
              flare = new THREE.Sprite(fMat);
              flare.position.set(1.01, 0.10, 0);
              flare.scale.set(0.40, 0.40, 1);
              flare.renderOrder = 16;
              mb.add(flare);
            }
            mb.userData = { outer, core, ring, flare };
            rec.group.add(mb);
            rec.mineBeam = mb;
          }
          rec.mineBeam.visible = true;
          const p = 0.5 + 0.5 * Math.sin(this.animTime * 15 + e.id * 2.1);
          const { outer, core, ring, flare } = rec.mineBeam.userData;
          outer.material.opacity = 0.20 + p * 0.13;
          outer.scale.set(0.92 + p * 0.14, 1, 0.92 + p * 0.14);
          core.material.opacity = 0.74 + p * 0.22;
          ring.material.opacity = 0.40 + p * 0.24;
          ring.scale.setScalar(0.90 + p * 0.18);
          if (flare) {
            flare.material.opacity = 0.34 + p * 0.20;
            const fs = 0.36 + p * 0.14;
            flare.scale.set(fs, fs, 1);
          }
          if (dt > 0 && (rec.mineFxT = (rec.mineFxT ?? 0) - dt) <= 0) {
            rec.mineFxT = 0.14 + Math.random() * 0.12;
            const mx = e.x + Math.cos(e.dir) * 0.88, mz = e.y + Math.sin(e.dir) * 0.88;
            for (let i = 0; i < 3; i++) {
              const a = e.dir + (Math.random() - 0.5) * 1.4;
              this.particles?.spawn?.({
                layer: 'spark', x: mx, y: 0.22, z: mz,
                vx: Math.cos(a) * (1.2 + Math.random() * 1.6), vy: 1.4 + Math.random() * 1.4, vz: Math.sin(a) * (1.2 + Math.random() * 1.6),
                life: 0.34, size: 0.14, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xffb830, alpha: 0.95, grav: -7.5, bounce: true,
              });
            }
            this.particles?.spawn?.({
              layer: 'smoke', x: mx, y: 0.16, z: mz,
              vx: (Math.random() - 0.5) * 0.4, vy: 0.45, vz: (Math.random() - 0.5) * 0.4,
              life: 0.55, size: 0.18, sizeEnd: 0.52, col0: 0xc29e4c, col1: 0x5c4a26, alpha: 0.26,
            });
          }
        } else if (rec.mineBeam) {
          rec.mineBeam.visible = false;
        }
      }
      // PR #31 战地油料弹药堆易爆红色信标脉动（链式引信触发时急促高频闪烁 + 冒电火）
      if (ud.strobe?.material) {
        const fusing = (e._chainFuse || 0) > 0;
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * (fusing ? 28 : 5.2) + e.id * 1.7);
        ud.strobe.material.emissiveIntensity = fusing ? (2.2 + pulse * 4.5) : (0.75 + pulse * 2.2);
        ud.strobe.scale.setScalar(fusing ? (1.15 + pulse * 0.45) : (0.9 + pulse * 0.22));
      }
      // V201: 统一建筑离线状态（手动断电 / 低电且未超频 / EMP 瘫痪），全面关停探照灯、产线光晕/火花、磁暴电弧、雷达与炮塔巡弋
      const bldOffline = e.kind === 'building' && (!!e.poweredOff || (w.power[e.side]?.low && !(e.overcharged > 0)) || (e.stun || 0) > 0);
      // PR #31 + V65 防御塔/城市堡垒夜战、黄昏与雷雨/晨雾探照灯扫射（追踪目标或待机扇形巡逻）
      if (rec.searchlight && rec.searchlightMat) {
        const tod = this.scenic?.tod || 'day';
        const weather = this.scenic?.weather || 'clear';
        const todA = tod === 'night' ? 0.42 : tod === 'dusk' ? 0.27 : tod === 'dawn' ? 0.14 : 0;
        const weatherA = weather === 'rain' ? 0.16 : weather === 'mist' ? 0.08 : 0;
        const baseA = Math.min(0.52, todA + weatherA);
        const powered = e.side === 'neutral' || !bldOffline;
        if (baseA > 0 && powered) {
          rec.searchlight.visible = true;
          rec.searchlightMat.opacity = baseA * (0.92 + Math.sin(this.animTime * 3.1 + e.id) * 0.08);
          const desired = e.targetId != null
            ? -e.dir
            : Math.sin(this.animTime * 0.62 + e.id * 1.37) * 1.25 + (e.id % 4) * 1.57;
          const diff = ((desired - rec.searchlight.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          rec.searchlight.rotation.y += diff * Math.min(1, dt * 6.5 || 0.25);
        } else {
          rec.searchlight.visible = false;
        }
      }
      // PR #31 工厂/兵营生产线活跃脉动光晕（V201: 断电/低电/暂挂时同步熄灭）
      if (rec.prodGlow && rec.prodGlowMat) {
        const active = (e.queue?.length || 0) > 0 && !bldOffline && !e.prodPaused;
        rec.prodGlow.visible = active;
        if (active) {
          const p = 0.5 + 0.5 * Math.sin(this.animTime * 4.4 + e.id);
          rec.prodGlowMat.opacity = 0.14 + p * 0.16;
          rec.prodGlow.scale.setScalar(0.92 + p * 0.14);
        }
      }
      // PR #35 高空飞行器地面投影阴影 + 垂直高度引导标线（基洛夫/空天航母/无人机真实地面落点一目了然）
      if (e.kind === 'unit' && FLY_Y[e.type]) {
        if (!rec.airShadow && this.contactTex) {
          const ag = new THREE.Group();
          const sh = new THREE.Mesh(
            new THREE.PlaneGeometry(rec.r * 2.1, rec.r * 1.42),
            new THREE.MeshBasicMaterial({ map: this.contactTex, color: 0x03070e, transparent: true, opacity: 0.68, depthWrite: false }),
          );
          sh.rotation.x = -Math.PI / 2;
          sh.position.y = 0.032;
          sh.renderOrder = 3;
          const tCol = w.hostile(w.localSide, e.side) ? 0xff6b52 : 0x5ef6ff;
          const footRing = new THREE.Mesh(
            new THREE.RingGeometry(0.32, 0.42, 24),
            new THREE.MeshBasicMaterial({ color: tCol, transparent: true, opacity: 0.56, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          footRing.rotation.x = -Math.PI / 2;
          footRing.position.y = 0.05;
          footRing.renderOrder = 5;
          const footDot = new THREE.Mesh(
            new THREE.CircleGeometry(0.11, 16),
            new THREE.MeshBasicMaterial({ color: tCol, transparent: true, opacity: 0.78, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          footDot.position.z = 0.002;
          footDot.renderOrder = 5;
          footRing.add(footDot);
          const tetherGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 1, 0)]);
          const tether = new THREE.Line(
            tetherGeo,
            new THREE.LineBasicMaterial({ color: tCol, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          tether.renderOrder = 5;
          ag.add(sh, footRing, tether);
          ag.userData = { sh, footRing, tether };
          rec.airShadow = ag;
          this.scene.add(ag);
        }
        if (rec.airShadow) {
          rec.airShadow.visible = true;
          rec.airShadow.position.set(e.x, groundY, e.y);
          rec.airShadow.rotation.y = -e.dir;
          const showTether = this.game?.selection?.has(e.id) || this.game?.hoverId === e.id || e.type === 'kirov' || e.type === 'carrier' || e.type === 'gunship';
          const altGap = Math.max(0.2, gy - groundY - 0.15);
          rec.airShadow.userData.footRing.visible = showTether;
          rec.airShadow.userData.tether.visible = showTether;
          if (showTether) rec.airShadow.userData.tether.scale.set(1, altGap, 1);
        }
        // V231 重型悬停/旋翼飞行器 3D 地面旋翼下洗尘环与水面径向喷雾浪环（池化粒子+水波纹零分配）
        if (dt > 0 && DOWNWASH_AIRCRAFT[e.type] && (rec.downwashT = (rec.downwashT ?? 0) - dt) <= 0) {
          const overWater = w.tileAt(Math.floor(e.x), Math.floor(e.y)) === T.WATER;
          const dw = computeAircraftDownwashSpec(e.type, overWater, w.mapId);
          if (dw) {
            rec.downwashT = dw.interval;
            if (dw.ripple) {
              this.waterRipples?.spawn?.(e.x, e.y, dw.radius * 0.42, dw.rippleMax, 1.35, dw.rippleAlpha);
            }
            const baseAng = this.animTime * 2.6 + e.id * 1.13;
            for (let k = 0; k < dw.puffs; k++) {
              const a = baseAng + (k / dw.puffs) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
              const startR = dw.radius * (0.28 + Math.random() * 0.22);
              const spd = dw.speed * (0.82 + Math.random() * 0.34);
              this.particles?.spawn?.({
                layer: 'smoke',
                x: e.x + Math.cos(a) * startR,
                y: (overWater ? 0.14 : groundY + 0.14),
                z: e.y + Math.sin(a) * startR,
                vx: Math.cos(a) * spd,
                vy: overWater ? (0.48 + Math.random() * 0.42) : (0.28 + Math.random() * 0.32),
                vz: Math.sin(a) * spd,
                life: overWater ? 0.46 : 0.56,
                size: dw.puffSize,
                sizeEnd: dw.puffEnd,
                col0: dw.col0,
                col1: dw.col1,
                alpha: dw.alpha,
                drag: 2.3,
                grav: overWater ? -1.4 : 0.08,
              });
            }
          }
        }
      }
      // PR #35+V120 防御塔低电/EMP停摆 或 建筑手动断电待机 3D 警示闪电标牌（动态避让血条高度）
      if (e.kind === 'building' && (e.weapon || e.poweredOff)) {
        const isOffline = !!(e.poweredOff || (e.weapon && (w.power[e.side]?.low || e.stun > 0)));
        if (isOffline && typeof document !== 'undefined') {
          if (!rec.offlineIcon) {
            const tex = this._getOfflineBoltTex();
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
            sp.scale.set(0.68, 0.68, 1);
            sp.renderOrder = 22;
            rec.group.add(sp);
            rec.offlineIcon = sp;
          }
          const barShown = e.hp < e.maxHp - 0.5 || this.game?.selection?.has(e.id);
          rec.offlineIcon.visible = true;
          rec.offlineIcon.position.set(0, rec.topY + (barShown ? 0.94 : 0.64) + Math.sin(this.animTime * 6 + e.id) * 0.06, 0);
          rec.offlineIcon.material.opacity = 0.72 + 0.28 * Math.sin(this.animTime * 9 + e.id);
        } else if (rec.offlineIcon) {
          rec.offlineIcon.visible = false;
        }
      }
      // PR #43 经典红警建筑自修 3D 金翠扳手浮标 + 焊花微粒（按 R 挂机自修一眼可辨，智能避让闪电标与产线浮条）
      if (e.kind === 'building') {
        const isObsVis = !!(w.spectating || w.replaying);
        const obsPov = isObsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
        const repairing = !!(e.repairSelf && e.hp < e.maxHp - 0.5 && ((isObsVis && !obsPov) || w.allied(obsPov || w.localSide, e.side)));
        if (repairing && typeof document !== 'undefined') {
          if (!rec.repairIcon) {
            const tex = this._getRepairWrenchTex();
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
            sp.scale.set(0.68, 0.68, 1);
            sp.renderOrder = 23;
            rec.group.add(sp);
            rec.repairIcon = sp;
          }
          const offX = rec.offlineIcon?.visible ? 0.56 : 0;
          const prodShown = e.queue?.length > 0 && ((isObsVis && !obsPov) || w.allied(obsPov || w.localSide, e.side));
          const baseH = prodShown ? 1.32 : 0.92;
          const bob = Math.sin(this.animTime * 5.4 + e.id * 1.3) * 0.06;
          const sc = 0.66 + 0.06 * Math.sin(this.animTime * 7.2 + e.id);
          rec.repairIcon.visible = true;
          rec.repairIcon.position.set(offX, rec.topY + baseH + bob, 0);
          rec.repairIcon.scale.set(sc, sc, 1);
          rec.repairIcon.material.opacity = 0.84 + 0.16 * Math.sin(this.animTime * 6.5 + e.id);
          if (dt > 0 && (rec.repSparkT = (rec.repSparkT ?? 0) - dt) <= 0) {
            rec.repSparkT = 0.22 + Math.random() * 0.16;
            const sx = e.x + (Math.random() - 0.5) * Math.max(0.8, (e.w || 2) * 0.6);
            const sz = e.y + (Math.random() - 0.5) * Math.max(0.8, (e.h || 2) * 0.6);
            for (let i = 0; i < 2; i++) {
              const a = Math.random() * Math.PI * 2;
              this.particles?.spawn?.({
                layer: 'spark', x: sx, y: groundY + 0.45 + Math.random() * 0.45, z: sz,
                vx: Math.cos(a) * 1.1, vy: 1.3 + Math.random() * 1.1, vz: Math.sin(a) * 1.1,
                life: 0.30, size: 0.12, sizeEnd: 0.03, col0: 0xd8fff0, col1: 0x5effb8, alpha: 0.92, grav: -6.8, bounce: true,
              });
            }
          }
        } else if (rec.repairIcon) {
          rec.repairIcon.visible = false;
        }
      }
      // V233 作战单位 3D 姿态微章（静默停火 🔇 琥珀准星斜杠 / 固守阵地 🛡 天青盾徽，零文字刷屏、共享纹理零泄漏）
      if (e.kind === 'unit' && typeof document !== 'undefined') {
        const stBadge = resolveUnitStanceBadge(e, w);
        if (stBadge) {
          const tex = this._getStanceBadgeTex(stBadge);
          if (!rec.stanceIcon) {
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
            sp.scale.set(0.50, 0.50, 1);
            sp.renderOrder = 23;
            rec.group.add(sp);
            rec.stanceIcon = sp;
            rec.stanceKind = stBadge;
          } else if (rec.stanceKind !== stBadge) {
            rec.stanceIcon.material.map = tex;
            rec.stanceIcon.material.needsUpdate = true;
            rec.stanceKind = stBadge;
          }
          const barShown = e.hp < e.maxHp - 0.5 || this.game?.selection?.has(e.id);
          const bob = Math.sin(this.animTime * 4.2 + e.id * 1.1) * 0.035;
          rec.stanceIcon.visible = true;
          rec.stanceIcon.scale.set(0.44, 0.44, 1);
          // 居于屏幕右侧血条外缘（逆旋转消除单位朝向影响，始终与左上翼 EXPOSED 眼对称且绝不与血条/单位身体撞车）
          const ceR = this.cam3?.matrixWorld?.elements;
          const offR = Math.max(0.76, rec.r * 0.94);
          const wxR = (ceR ? ceR[0] : 1) * offR, wzR = (ceR ? ceR[2] : 0) * offR;
          const ryR = rec.group.rotation.y || 0;
          const cosR = Math.cos(ryR), sinR = Math.sin(ryR);
          rec.stanceIcon.position.set(wxR * cosR - wzR * sinR, rec.topY + (barShown ? 0.58 : 0.46) + bob, wxR * sinR + wzR * cosR);
          rec.stanceIcon.material.opacity = stBadge === 'holdFire'
            ? (0.84 + 0.16 * Math.sin(this.animTime * 5.2 + e.id))
            : 0.90;
        } else if (rec.stanceIcon) {
          rec.stanceIcon.visible = false;
        }
      }
      // PR #37+V85 生产中己方/友军/观战建筑 3D 顶置全息进度浮条（低电闪橙 ⚡ 减速告警 / 循环 ∞ / 待放置 READY / 队列 ×N）
      if (e.kind === 'building' && typeof document !== 'undefined') {
        const prod = computeBuildingProdHud(w, e);
        if (prod) {
          const { item, pct, ready, lowPower, paused, onHold, count, loop } = prod;
          const qPct = Math.floor(pct / 2) * 2;
          const sig = `${item}:${qPct}:${count}:${loop ? 1 : 0}:${ready ? 1 : 0}:${lowPower ? 1 : 0}:${paused ? 1 : 0}:${onHold ? 1 : 0}:${e.poweredOff ? 1 : 0}`;
          if (!rec.prodBar) {
            const cv = document.createElement('canvas');
            cv.width = 160; cv.height = 30;
            const tex = new THREE.CanvasTexture(cv);
            tex.colorSpace = THREE.SRGBColorSpace;
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
            sp.scale.set(1.54, 0.29, 1);
            sp.renderOrder = 21;
            rec.group.add(sp);
            rec.prodBar = sp;
            rec.prodBarCv = cv;
            rec.prodBarTex = tex;
          }
          if (rec.prodBarSig !== sig) {
            rec.prodBarSig = sig;
            const c = rec.prodBarCv.getContext('2d');
            c.clearRect(0, 0, 160, 30);
            const accent = ready ? '#ffd85e' : paused ? '#ff9f43' : lowPower ? '#ff9d3b' : loop ? '#5effb8' : '#58ecff';
            c.fillStyle = 'rgba(7, 16, 28, 0.88)';
            c.fillRect(1, 1, 158, 28);
            c.strokeStyle = accent;
            c.lineWidth = 2;
            c.strokeRect(1.5, 1.5, 157, 27);
            // 进度槽底与填充条
            c.fillStyle = 'rgba(255, 255, 255, 0.14)';
            c.fillRect(8, 18, 144, 6);
            c.fillStyle = accent;
            c.fillRect(8, 18, Math.round(144 * pct / 100), 6);
            c.fillStyle = 'rgba(255, 255, 255, 0.48)';
            c.fillRect(8, 18, Math.round(144 * pct / 100), 2);
            // 顶部清晰高对比战术读数（断电待机 ⏻ OFF / 低电 ⚡ / 循环 ∞ / 就绪 READY / 进度百分比与队列数）
            c.font = 'bold 12px monospace';
            c.fillStyle = (paused || lowPower) && !ready ? '#ffe0a8' : '#effaff';
            c.textBaseline = 'top';
            c.textAlign = 'left';
            const leftTxt = ready ? 'READY' : e.poweredOff ? `⏻ OFF ${pct}%` : onHold ? `⏸ HOLD ${pct}%` : paused ? `⏻ OFF ${pct}%` : `${lowPower ? '⚡ ' : ''}${loop ? `∞ ${pct}%` : `${pct}%`}`;
            c.fillText(leftTxt, 8, 3);
            if (count > 1) {
              c.textAlign = 'right';
              c.fillStyle = accent;
              c.fillText(`×${count}`, 152, 3);
            }
            rec.prodBarTex.needsUpdate = true;
          }
          const barShown = e.hp < e.maxHp - 0.5 || this.game?.selection?.has(e.id);
          // 战车工厂屋顶含全息载具投影，进度条抬高至投影上方留出纯净间隙
          const baseLift = e.type === 'factory' ? 1.24 : 0.46;
          rec.prodBar.visible = true;
          rec.prodBar.position.set(0, rec.topY + baseLift + (barShown ? 0.28 : 0), 0);
        } else if (rec.prodBar) {
          rec.prodBar.visible = false;
        }
      }
      // 建筑生产车间工业活态火花与排气（V201: 断电/低电/暂挂停火，且贴合 groundY 高地）
      if (e.kind === 'building' && e.queue?.length > 0 && !bldOffline && !e.prodPaused && dt > 0 && (rec.prodFxT = (rec.prodFxT ?? 0.3) - dt) <= 0) {
        rec.prodFxT = 0.28 + Math.random() * 0.24;
        const wx = e.x + (Math.random() - 0.5) * e.w * 0.45, wz = e.y + (Math.random() - 0.5) * e.h * 0.45;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2;
          this.particles?.spawn?.({
            layer: 'spark', x: wx, y: groundY + 0.42, z: wz,
            vx: Math.cos(a) * (1.2 + Math.random() * 1.6), vy: 1.5 + Math.random() * 1.4, vz: Math.sin(a) * (1.2 + Math.random() * 1.6),
            life: 0.36, size: 0.12, sizeEnd: 0.02, col0: 0xffffff, col1: 0x5ce8ff, alpha: 0.92, grav: -8.5, bounce: true,
          });
        }
      }
      // 光学迷彩：狙击手半透明；幻影坦克整体变身（静止伪装成一棵树，开火现形）
      if (e.kind === 'unit' && (e.type === 'sniper' || e.type === 'mirage')) {
        const cloaked = !(e.cloak > 0);
        if (cloaked !== rec.cloaked) {
          rec.cloaked = cloaked;
          if (e.type === 'mirage' && ud.tankGroup && ud.treeGroup) {
            ud.treeGroup.visible = cloaked;
            ud.tankGroup.visible = !cloaked;
          } else {
            rec.group.traverse(m => {
              if (!m.isMesh) return;
              if (cloaked) {
                if (m.userData._o === undefined) { m.userData._o = m.material.opacity; m.userData._t = m.material.transparent; }
                m.material.transparent = true;
                m.material.opacity = 0.38;
              } else if (m.userData._o !== undefined) {
                m.material.opacity = m.userData._o;
                m.material.transparent = m.userData._t;
                m.userData._o = undefined;
              }
            });
          }
        }
        // PR #40 + V247 友方/观战潜伏光学隐形识别环（安全隐身=青蓝慢旋；遭敌方卫星扫描或近距反隐识破=猩红急脉冲 + 左上翼雷达告警眼）
        const canSeeStealth = !!(w.spectating || w.replaying || w.allied(w.localSide, e.side));
        const exposed = canSeeStealth && isFriendlyStealthExposed(w, e);
        const showStealth = canSeeStealth && (cloaked || exposed);
        if (showStealth) {
          if (!rec.stealthRing) {
            const sg = new THREE.Group();
            const rad = rec.r * 1.16;
            const mat = new THREE.MeshBasicMaterial({
              color: 0x62f4ff, transparent: true, opacity: 0.54,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            for (let k = 0; k < 3; k++) {
              const arc = new THREE.Mesh(new THREE.RingGeometry(rad - 0.065, rad, 12, 1, (k * Math.PI * 2) / 3, Math.PI * 0.44), mat);
              arc.rotation.x = -Math.PI / 2;
              arc.renderOrder = 6;
              sg.add(arc);
            }
            sg.userData.mat = mat;
            rec.stealthRing = sg;
            this.scene.add(sg);
          }
          rec.stealthRing.visible = true;
          rec.stealthRing.position.set(e.x, groundY + 0.058, e.y);
          rec.stealthRing.rotation.y = this.animTime * (exposed ? 2.25 : 0.85) + e.id;
          rec.stealthRing.userData.mat.color.setHex(exposed ? 0xff4438 : 0x62f4ff);
          rec.stealthRing.userData.mat.opacity = exposed
            ? (0.64 + 0.34 * (0.5 + 0.5 * Math.sin(this.animTime * 9.0 + e.id)))
            : (0.36 + 0.22 * (0.5 + 0.5 * Math.sin(this.animTime * 3.4 + e.id)));
          // V247 隐身被敌方反隐识破：左上翼弹出纯矢量猩红雷达告警眼徽章（与右侧姿态徽章完全对称零撞车）
          if (exposed && typeof document !== 'undefined') {
            if (!rec.exposedIcon) {
              const tex = this._getExposedEyeTex();
              const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
              sp.scale.set(0.56, 0.56, 1);
              sp.renderOrder = 24;
              rec.group.add(sp);
              rec.exposedIcon = sp;
            }
            const bob = Math.sin(this.animTime * 7.2 + e.id) * 0.04;
            rec.exposedIcon.visible = true;
            // 始终锁定于单位血条屏幕左翼（逆旋转抵消载具/步兵自身转向，杜绝随朝向偏移至脚下）
            const ceL = this.cam3?.matrixWorld?.elements;
            const offL = -Math.max(0.76, rec.r * 0.94);
            const wxL = (ceL ? ceL[0] : 1) * offL, wzL = (ceL ? ceL[2] : 0) * offL;
            const ryL = rec.group.rotation.y || 0;
            const cosL = Math.cos(ryL), sinL = Math.sin(ryL);
            rec.exposedIcon.position.set(wxL * cosL - wzL * sinL, rec.topY + 0.58 + bob, wxL * sinL + wzL * cosL);
            rec.exposedIcon.material.opacity = 0.82 + 0.18 * Math.sin(this.animTime * 10.0 + e.id);
          } else if (rec.exposedIcon) {
            rec.exposedIcon.visible = false;
          }
        } else {
          if (rec.stealthRing) rec.stealthRing.visible = false;
          if (rec.exposedIcon) rec.exposedIcon.visible = false;
        }
      }
      // PR #43 集火目标 3D 猩红四翼战术锁敌准星框（选中部队右键指定打击目标时立即高亮锁定）
      const isFocusTarget = focusTargets.has(e.id) && w.hostile(w.localSide, e.side);
      if (isFocusTarget) {
        if (!rec.targetLock) {
          const tg = new THREE.Group();
          const bigUnit = ['apoc', 'titan', 'kirov', 'carrier', 'mcv'].includes(e.type);
          const rad = e.kind === 'building'
            ? Math.max(e.w || 2, e.h || 2) * 0.76
            : Math.max(rec.r * 1.38, bigUnit ? 1.38 : 0.94);
          const arcMat = new THREE.MeshBasicMaterial({
            color: 0xff3f36, transparent: true, opacity: 0.88,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const tickMat = new THREE.MeshBasicMaterial({
            color: 0xffa668, transparent: true, opacity: 0.92,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          for (let k = 0; k < 4; k++) {
            const a0 = k * (Math.PI / 2);
            const arc = new THREE.Mesh(new THREE.RingGeometry(rad - 0.085, rad, 10, 1, a0 + 0.18, Math.PI / 2 - 0.36), arcMat);
            arc.rotation.x = -Math.PI / 2;
            arc.renderOrder = 10;
            tg.add(arc);
            const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.068), tickMat);
            tick.rotation.x = -Math.PI / 2;
            tick.rotation.z = -a0;
            tick.position.set(Math.cos(a0) * (rad + 0.05), 0.004, Math.sin(a0) * (rad + 0.05));
            tick.renderOrder = 10;
            tg.add(tick);
          }
          tg.userData = { arcMat, tickMat };
          rec.targetLock = tg;
          this.scene.add(tg);
        }
        rec.targetLock.visible = true;
        const lockY = (e.kind === 'unit' && UNITS[e.type]?.fly) ? Math.max(groundY + 0.12, gy - 0.08) : (groundY + 0.072);
        rec.targetLock.position.set(e.x, lockY, e.y);
        rec.targetLock.rotation.y = -this.animTime * 1.25;
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 8.5);
        const lockSc = 0.97 + pulse * 0.075;
        rec.targetLock.scale.set(lockSc, 1, lockSc);
        rec.targetLock.userData.arcMat.opacity = 0.72 + pulse * 0.26;
        rec.targetLock.userData.tickMat.opacity = 0.76 + pulse * 0.24;
      } else if (rec.targetLock) {
        rec.targetLock.visible = false;
      }
      // 磁暴/EMP 瘫痪：单位与防御塔僵直冒电火花 + 随机小电弧缠绕（V201: 贴合高地 groundY）
      if (e.stun > 0) {
        if ((rec.stunT = (rec.stunT ?? 0) - dt) <= 0) {
          rec.stunT = 0.09;
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * 0.45, y: groundY + 0.35 + Math.random() * 0.6, z: e.y + (Math.random() - 0.5) * 0.45,
            vx: (Math.random() - 0.5) * 1.2, vy: -0.3 - Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.2,
            life: 0.2, size: 0.1, sizeEnd: 0.02, col0: 0x8fd4ff, col1: 0x2a6f9f, alpha: 0.95,
          });
        }
        if ((rec.arcT = (rec.arcT ?? 0) - dt) <= 0) {
          rec.arcT = 0.3 + Math.random() * 0.2;
          this.spawnStunArc(e.x, e.y, groundY + 0.25);
        }
      }
      // PR #33 踩雷断履减速状态视觉反馈：受损履带持续冒焦黑变速箱浓烟 + 橙色摩擦火花 + 脚下琥珀减速警戒环
      if (e.kind === 'unit' && e.cripple > 0) {
        if (!rec.crippleRing) {
          const cr = new THREE.Mesh(
            new THREE.RingGeometry(rec.r * 0.92, rec.r * 1.06, 6),
            new THREE.MeshBasicMaterial({ color: 0xff8c2b, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          cr.rotation.x = -Math.PI / 2;
          cr.renderOrder = 6;
          rec.crippleRing = cr;
          this.scene.add(cr);
        }
        rec.crippleRing.visible = true;
        rec.crippleRing.position.set(e.x, groundY + 0.062, e.y);
        rec.crippleRing.rotation.z = this.animTime * 2.4;
        rec.crippleRing.material.opacity = 0.45 + 0.35 * Math.sin(this.animTime * 11);
        if (dt > 0 && (rec.cripT = (rec.cripT ?? 0) - dt) <= 0) {
          rec.cripT = 0.14;
          this.particles?.spawn?.({
            layer: 'smoke', x: e.x + (Math.random() - 0.5) * 0.4, y: groundY + 0.22, z: e.y + (Math.random() - 0.5) * 0.4,
            vx: (Math.random() - 0.5) * 0.5, vy: 0.75 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.5,
            life: 0.55, size: 0.16, sizeEnd: 0.46, col0: 0x3b3530, col1: 0x1a1816, alpha: 0.52,
          });
          this.particles?.spawn?.({
            layer: 'spark', x: e.x + (Math.random() - 0.5) * 0.45, y: groundY + 0.18, z: e.y + (Math.random() - 0.5) * 0.45,
            vx: (Math.random() - 0.5) * 1.8, vy: 1.0 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 1.8,
            life: 0.26, size: 0.11, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5a18, alpha: 0.95, grav: -8.2,
          });
        }
      } else if (rec.crippleRing) {
        rec.crippleRing.visible = false;
      }
      // V251 战地废料改装（Scrap Lv1/Lv2 锻金八角底环）与高压超频防御塔（双层逆旋高压电弧光环，共享几何体零显存泄漏）
      const upAura = computeUpgradeAuraSpec(e);
      if (upAura) {
        if (!rec.upgradeAura) {
          const uGeos = this._getUpgradeAuraGeos();
          const ag = new THREE.Group();
          const outerMat = new THREE.MeshBasicMaterial({
            color: upAura.primaryHex, transparent: true, opacity: 0.78,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const outer = new THREE.Mesh(uGeos.outer, outerMat);
          outer.rotation.x = -Math.PI / 2;
          outer.renderOrder = 6;
          const upperMat = new THREE.MeshBasicMaterial({
            color: upAura.accentHex, transparent: true, opacity: 0.72,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const upper = new THREE.Mesh(uGeos.inner, upperMat);
          upper.rotation.x = -Math.PI / 2;
          upper.renderOrder = 7;
          const fins = new THREE.Group();
          for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const fin = new THREE.Mesh(uGeos.bolt, upperMat);
            fin.rotation.x = -Math.PI / 2;
            fin.rotation.z = -ang;
            fin.position.set(Math.cos(ang) * 1.06, 0.008, Math.sin(ang) * 1.06);
            fin.renderOrder = 7;
            fins.add(fin);
          }
          ag.add(outer, upper, fins);
          ag.userData = { outer, upper, fins, outerMat, upperMat };
          rec.upgradeAura = ag;
          this.scene.add(ag);
        }
        const au = rec.upgradeAura.userData;
        const rad = rec.r * upAura.radiusMul;
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * (upAura.kind === 'overcharge' ? 9.5 : 5.4) + e.id);
        rec.upgradeAura.visible = true;
        rec.upgradeAura.position.set(e.x, groundY + 0.056, e.y);
        au.outer.scale.setScalar(rad * (0.98 + pulse * 0.04));
        au.outer.rotation.z = this.animTime * upAura.spin + e.id;
        au.outerMat.color.setHex(upAura.primaryHex);
        au.outerMat.opacity = (upAura.kind === 'overcharge' ? 0.62 : 0.54) + pulse * 0.30;
        au.fins.scale.setScalar(rad);
        au.fins.rotation.y = -this.animTime * upAura.spin * 0.65;
        au.upper.visible = upAura.elevated;
        if (upAura.elevated) {
          au.upper.position.y = upAura.kind === 'overcharge' ? Math.max(0.56, rec.topY * 0.68) : 0.28;
          au.upper.scale.setScalar(rad * (upAura.kind === 'overcharge' ? 0.78 : 0.88));
          au.upper.rotation.z = -this.animTime * (upAura.spin * 1.35) - e.id;
        }
        au.upperMat.color.setHex(upAura.accentHex);
        au.upperMat.opacity = 0.52 + pulse * 0.36;
        if (dt > 0 && (rec.upAuraSparkT = (rec.upAuraSparkT ?? 0.24) - dt) <= 0) {
          rec.upAuraSparkT = upAura.kind === 'overcharge' ? 0.14 : (upAura.level >= 2 ? 0.22 : 0.34);
          const sa = Math.random() * Math.PI * 2;
          this.particles?.spawn?.({
            layer: 'spark',
            x: e.x + Math.cos(sa) * rad * 0.75,
            y: groundY + (upAura.kind === 'overcharge' ? 0.48 + Math.random() * 0.55 : 0.22 + Math.random() * 0.35),
            z: e.y + Math.sin(sa) * rad * 0.75,
            vx: (Math.random() - 0.5) * 0.85,
            vy: 1.05 + Math.random() * 1.15,
            vz: (Math.random() - 0.5) * 0.85,
            life: 0.34, size: 0.11, sizeEnd: 0.02,
            col0: upAura.sparkCol0, col1: upAura.sparkCol1, alpha: 0.92,
          });
        }
      } else if (rec.upgradeAura) {
        rec.upgradeAura.visible = false;
      }
      // V256 熔甲破防（Armor Shred ×1–3 熔裂碎弧）与步兵火力压制（Suppressed 压制环，共享几何体零显存泄漏）
      const debuff = computeDebuffVisualSpec(e);
      if (debuff) {
        if (!rec.debuffRing) {
          const dGeos = this._getDebuffRingGeos();
          const dg = new THREE.Group();
          const mat = new THREE.MeshBasicMaterial({
            color: debuff.colorHex, transparent: true, opacity: 0.78,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const arcs = [];
          for (let k = 0; k < 3; k++) {
            const am = new THREE.Mesh(dGeos.arc, mat);
            am.rotation.x = -Math.PI / 2;
            am.rotation.z = (k * Math.PI * 2) / 3;
            am.renderOrder = 7;
            dg.add(am);
            arcs.push(am);
          }
          const core = new THREE.Mesh(dGeos.inner, mat);
          core.rotation.x = -Math.PI / 2;
          core.renderOrder = 7;
          dg.add(core);
          dg.userData = { mat, arcs, core };
          rec.debuffRing = dg;
          this.scene.add(dg);
        }
        const du = rec.debuffRing.userData;
        const rad = rec.r * debuff.radiusMul;
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * debuff.pulseHz + e.id);
        rec.debuffRing.visible = true;
        rec.debuffRing.position.set(e.x, groundY + 0.068, e.y);
        rec.debuffRing.rotation.y = this.animTime * debuff.spin + e.id;
        rec.debuffRing.scale.setScalar(rad * (0.97 + pulse * 0.06));
        du.mat.color.setHex(debuff.colorHex);
        du.mat.opacity = (debuff.shatterReady ? 0.62 : 0.48) + pulse * 0.36;
        for (let k = 0; k < du.arcs.length; k++) {
          du.arcs[k].visible = debuff.kind === 'shred' ? (k < debuff.stacks) : (k < 2);
        }
        du.core.visible = debuff.shatterReady;
        if (debuff.shatterReady && dt > 0 && (rec.shatterEmberT = (rec.shatterEmberT ?? 0.16) - dt) <= 0) {
          rec.shatterEmberT = 0.15;
          const ea = Math.random() * Math.PI * 2;
          this.particles?.spawn?.({
            layer: 'spark',
            x: e.x + Math.cos(ea) * rad * 0.65, y: groundY + 0.32 + Math.random() * 0.4, z: e.y + Math.sin(ea) * rad * 0.65,
            vx: Math.cos(ea) * 0.9, vy: 1.4 + Math.random() * 1.1, vz: Math.sin(ea) * 0.9,
            life: 0.32, size: 0.13, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff2818, alpha: 0.96,
          });
        }
      } else if (rec.debuffRing) {
        rec.debuffRing.visible = false;
      }
      // V261 建筑低电/破坏断电/EMP 瘫痪/手动待机 3D 顶置菱形警示信标（共享几何体零显存泄漏）
      if (e.kind === 'building') {
        const pwSpec = computeBuildingPowerAlertSpec(w, e);
        if (pwSpec) {
          if (!rec.powerWarnBeacon) {
            const pGeos = this._getPowerWarnGeos();
            const bg = new THREE.Group();
            const diaMat = new THREE.MeshBasicMaterial({
              color: pwSpec.colorHex, transparent: true, opacity: 0.88,
              blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const dia = new THREE.Mesh(pGeos.diamond, diaMat);
            dia.renderOrder = 16;
            const haloMat = new THREE.MeshBasicMaterial({
              color: pwSpec.colorHex, transparent: true, opacity: 0.65,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const halo = new THREE.Mesh(pGeos.halo, haloMat);
            halo.rotation.x = -Math.PI / 2;
            halo.renderOrder = 15;
            bg.add(dia, halo);
            bg.userData = { dia, halo, diaMat, haloMat };
            rec.powerWarnBeacon = bg;
            this.scene.add(bg);
          }
          const pu = rec.powerWarnBeacon.userData;
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * pwSpec.pulseHz + e.id);
          const lift = rec.topY + 0.58 + Math.sin(this.animTime * 4.5 + e.id) * pwSpec.bobAmp;
          rec.powerWarnBeacon.visible = true;
          rec.powerWarnBeacon.position.set(e.x, groundY + lift, e.y);
          pu.dia.rotation.y = this.animTime * 2.6 + e.id;
          pu.dia.scale.setScalar(0.92 + pulse * 0.18);
          pu.diaMat.color.setHex(pwSpec.colorHex);
          pu.diaMat.opacity = (pwSpec.kind === 'powered_off' ? 0.52 : 0.72) + pulse * 0.26;
          pu.halo.rotation.z = -this.animTime * 1.8;
          pu.halo.scale.setScalar(0.95 + pulse * 0.28);
          pu.haloMat.color.setHex(pwSpec.colorHex);
          pu.haloMat.opacity = (pwSpec.kind === 'powered_off' ? 0.30 : 0.50) + pulse * 0.34;
        } else if (rec.powerWarnBeacon) {
          rec.powerWarnBeacon.visible = false;
        }
        // V282 建筑自修 3D 翡翠基座光环 + 上升全息扫描光带（共享几何体零显存泄漏）
        const repSpec = computeBuildingRepairHaloSpec(w, e);
        if (repSpec) {
          if (!rec.repairScanHalo) {
            const rGeos = this._getRepairScanGeos();
            const rg = new THREE.Group();
            const baseMat = new THREE.MeshBasicMaterial({
              color: repSpec.colorHex, transparent: true, opacity: 0.58,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const base = new THREE.Mesh(rGeos.baseRing, baseMat);
            base.rotation.x = -Math.PI / 2;
            base.renderOrder = 12;
            const scanMat = new THREE.MeshBasicMaterial({
              color: repSpec.scanHex, transparent: true, opacity: 0.55,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const scan = new THREE.Mesh(rGeos.scanBand, scanMat);
            scan.renderOrder = 14;
            rg.add(base, scan);
            rg.userData = { base, scan, baseMat, scanMat };
            rec.repairScanHalo = rg;
            this.scene.add(rg);
          }
          const ru = rec.repairScanHalo.userData;
          const phase = (this.animTime * repSpec.sweepHz + (e.id % 7) * 0.14) % 1;
          const sweepY = 0.14 + phase * (rec.topY + 0.16);
          const edgeFade = Math.sin(phase * Math.PI);
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 5.2 + e.id);
          rec.repairScanHalo.visible = true;
          rec.repairScanHalo.position.set(e.x, groundY + 0.08, e.y);
          ru.base.scale.setScalar(repSpec.radius * (0.98 + pulse * 0.04));
          ru.base.rotation.z = this.animTime * 0.7;
          ru.baseMat.opacity = 0.44 + pulse * 0.28;
          ru.scan.position.y = sweepY;
          ru.scan.scale.set(repSpec.radius * 0.94, 1.0, repSpec.radius * 0.94);
          ru.scanMat.opacity = 0.20 + edgeFade * 0.58;
        } else if (rec.repairScanHalo) {
          rec.repairScanHalo.visible = false;
        }
        // V290 易爆油罐（fuel_depot）伏击触发圈 / 危损引信爆心圈（共享几何体零显存泄漏）
        const fhSpec = computeFuelDepotHazardSpec(w, e);
        if (fhSpec) {
          if (!rec.fuelHazardRing) {
            const fGeos = this._getFuelHazardGeos();
            const fg = new THREE.Group();
            const rimMat = new THREE.MeshBasicMaterial({
              color: fhSpec.colorHex, transparent: true, opacity: 0.72,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const rim = new THREE.Mesh(fGeos.rim, rimMat);
            rim.rotation.x = -Math.PI / 2;
            rim.renderOrder = 10;
            const fillMat = new THREE.MeshBasicMaterial({
              color: fhSpec.innerHex, transparent: true, opacity: 0.14,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const fill = new THREE.Mesh(fGeos.fill, fillMat);
            fill.rotation.x = -Math.PI / 2;
            fill.renderOrder = 9;
            fg.add(fill, rim);
            fg.userData = { rim, fill, rimMat, fillMat };
            rec.fuelHazardRing = fg;
            this.scene.add(fg);
          }
          const fu = rec.fuelHazardRing.userData;
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * fhSpec.pulseHz + e.id);
          rec.fuelHazardRing.visible = true;
          rec.fuelHazardRing.position.set(e.x, groundY + 0.065, e.y);
          rec.fuelHazardRing.scale.setScalar(fhSpec.radius * (0.97 + pulse * 0.04));
          fu.rimMat.color.setHex(fhSpec.colorHex);
          fu.rimMat.opacity = (fhSpec.kind === 'critical' ? 0.58 : 0.42) + pulse * 0.36;
          fu.fillMat.color.setHex(fhSpec.innerHex);
          fu.fillMat.opacity = (fhSpec.kind === 'critical' ? 0.14 : 0.08) + pulse * 0.10;
        } else if (rec.fuelHazardRing) {
          rec.fuelHazardRing.visible = false;
        }
        // V297 驻军城市战术堡垒 3D 射界警戒圈与基座堡垒菱环（共享几何体零显存泄漏）
        const bkSpec = computeGarrisonFortressSpec(w, e);
        if (bkSpec) {
          if (!rec.bunkerOverwatch) {
            const bGeos = this._getBunkerOverwatchGeos();
            const bg = new THREE.Group();
            const rimMat = new THREE.MeshBasicMaterial({
              color: bkSpec.colorHex, transparent: true, opacity: 0.48,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const rim = new THREE.Mesh(bGeos.rim, rimMat);
            rim.rotation.x = -Math.PI / 2;
            rim.renderOrder = 8;
            const baseMat = new THREE.MeshBasicMaterial({
              color: bkSpec.baseHex, transparent: true, opacity: 0.72,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const base = new THREE.Mesh(bGeos.base, baseMat);
            base.rotation.x = -Math.PI / 2;
            base.renderOrder = 10;
            bg.add(rim, base);
            bg.userData = { rim, base, rimMat, baseMat };
            rec.bunkerOverwatch = bg;
            this.scene.add(bg);
          }
          const bu = rec.bunkerOverwatch.userData;
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * (bkSpec.hostile ? 5.8 : 3.2) + e.id);
          rec.bunkerOverwatch.visible = true;
          rec.bunkerOverwatch.position.set(e.x, groundY + 0.06, e.y);
          bu.rim.scale.setScalar(bkSpec.radius);
          bu.rimMat.color.setHex(bkSpec.colorHex);
          bu.rimMat.opacity = (bkSpec.hostile ? 0.34 : 0.22) + pulse * (bkSpec.hostile ? 0.32 : 0.16);
          bu.base.scale.setScalar(1.75 + pulse * 0.08);
          bu.base.rotation.z = this.animTime * 0.5;
          bu.baseMat.color.setHex(bkSpec.baseHex);
          bu.baseMat.opacity = 0.48 + pulse * 0.30;
        } else if (rec.bunkerOverwatch) {
          rec.bunkerOverwatch.visible = false;
        }
      }
      // M5 空降演出：伞兵/补给增援自高空张伞缓降，落地收伞
      if (e.kind === 'unit' && e.drop > 0) {
        const k = e.drop / (e.maxDrop || 32);
        rec.group.position.y = rec.baseY + k * 5.6;
        if (!rec.chute) {
          const g = new THREE.Group();
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(0.36, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.56),
            new THREE.MeshStandardMaterial({ color: 0x5d7284, roughness: 0.88, metalness: 0.04, side: THREE.DoubleSide }),
          );
          dome.position.y = 1.02;
          const rim = new THREE.Mesh(
            new THREE.TorusGeometry(0.35, 0.018, 6, 16),
            new THREE.MeshStandardMaterial({ color: 0x364452, roughness: 0.8 }),
          );
          rim.rotation.x = Math.PI / 2;
          rim.position.y = 0.96;
          const cord = new THREE.Mesh(
            new THREE.CylinderGeometry(0.02, 0.24, 0.68, 5, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x384654, wireframe: true, transparent: true, opacity: 0.65 }),
          );
          cord.position.y = 0.64;
          g.add(dome, rim, cord);
          rec.chute = g;
          rec.group.add(g);
        }
        rec.chute.visible = true;
      } else if (rec.chute) {
        rec.chute.visible = false;
      }
      // 英雄级轨道空投舱坠落演出（炽热大气再入火尾 → 砸地脱舱）
      if (e.kind === 'unit' && e.dropPod > 0) {
        const k = e.dropPod / (e.maxDropPod || 26);
        const dropH = k * k * 15.5;
        rec.group.position.y = rec.baseY + dropH;
        if (!rec.podMesh) {
          const pg = new THREE.Group();
          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.44, 0.78, 1.38, 6),
            new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.45, metalness: 0.68, emissive: 0x441a08, emissiveIntensity: 0.8 }),
          );
          body.position.y = 0.72;
          const shield = new THREE.Mesh(
            new THREE.ConeGeometry(0.84, 0.56, 6),
            new THREE.MeshBasicMaterial({ color: 0xff8c30, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          shield.rotation.x = Math.PI;
          shield.position.y = 0.14;
          const plume = new THREE.Mesh(
            new THREE.ConeGeometry(0.48, 2.8, 8, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffc864, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          plume.position.y = 2.65;
          pg.add(body, shield, plume);
          rec.podMesh = pg;
          rec.group.add(pg);
        }
        rec.podMesh.visible = true;
        if (dt > 0 && (rec.podFireT = (rec.podFireT ?? 0) - dt) <= 0) {
          rec.podFireT = 0.032;
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * 0.4, y: rec.group.position.y + 0.6, z: e.y + (Math.random() - 0.5) * 0.4,
            vx: (Math.random() - 0.5) * 0.8, vy: 3.2 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 0.8,
            life: 0.34, size: 0.34, sizeEnd: 0.06, col0: 0xfff0b0, col1: 0xff5a18, alpha: 0.92,
          });
        }
      } else if (rec.podMesh) {
        rec.podMesh.visible = false;
      }
      // 英雄单位 3D 六边形菲涅尔全息护盾穹顶（泰坦：中心通透、边缘流动六边形能量网、受击爆亮脉冲）
      if (ud.shieldDome) {
        const active = (e.maxShield || 0) > 0 && (e.shield || 0) > 1;
        ud.shieldDome.visible = active;
        if (active) {
          ud.shieldDome.rotation.y += dt * 0.45;
          const hitBoost = e.flash > 0 ? Math.min(1, e.flash / 4) : 0;
          const sm = ud.shieldDome.userData?.shaderMat;
          if (sm) {
            sm.uniforms.uTime.value = this.animTime;
            sm.uniforms.uHit.value = hitBoost;
          }
          ud.shieldDome.scale.setScalar(1 + hitBoost * 0.045);
        }
      }
      // 天启重坦聚变冲锋火焰护盾（u.juggernaut > 0 喷射赤焰尾流与冲击火星）
      if (ud.overdriveFx) {
        const active = (e.juggernaut || 0) > 0;
        ud.overdriveFx.visible = active;
        if (active) {
          const pulse = 0.88 + Math.sin(this.animTime * 36 + e.id) * 0.26;
          ud.overdriveFx.children.forEach((c, i) => {
            if (i < 2) c.scale.set(1, pulse, 1);
            else c.rotation.z = this.animTime * 4.5;
          });
          if (dt > 0 && (rec.jugT = (rec.jugT ?? 0) - dt) <= 0) {
            rec.jugT = 0.045;
            this.particles.spawn({
              x: e.x - Math.cos(e.dir) * 0.85 + (Math.random() - 0.5) * 0.5, y: 0.35, z: e.y - Math.sin(e.dir) * 0.85 + (Math.random() - 0.5) * 0.5,
              vx: -Math.cos(e.dir) * 2.2 + (Math.random() - 0.5) * 0.9, vy: 0.8 + Math.random() * 0.9, vz: -Math.sin(e.dir) * 2.2 + (Math.random() - 0.5) * 0.9,
              life: 0.3, size: 0.22, sizeEnd: 0.03, col0: 0xffe484, col1: 0xff3b18, alpha: 0.95,
            });
          }
        }
      }
      // 空天航母 6 架 3D 拦截无人机实时立体盘旋（接敌加速倾斜俯冲）
      if (ud.orbitDrones) {
        const combat = e.targetId != null;
        const spd = combat ? 2.85 : 1.42;
        for (const d of ud.orbitDrones) {
          const ang = this.animTime * spd + d.userData.phase;
          const rad = d.userData.radius * (combat ? 1.16 : 1);
          const ox = Math.cos(ang) * rad;
          const oz = Math.sin(ang) * rad * 0.78;
          const oy = 0.35 + d.userData.alt + Math.sin(ang * 2) * 0.24;
          d.position.set(ox, oy, oz);
          const vx = -Math.sin(ang) * rad;
          const vz = Math.cos(ang) * rad * 0.78;
          d.rotation.y = Math.atan2(-vz, vx);
          d.rotation.x = combat ? 0.42 : 0.22;
        }
      }
      // 反向旋转全息能量环（光棱坦克 / 核电站 / 磁暴线圈）
      if (ud.spinRings) {
        ud.spinRings.forEach((ring, i) => {
          ring.rotation.y += dt * (i % 2 ? -2.6 : 2.1);
          ring.rotation.x += dt * (i % 2 ? 1.45 : -1.15);
        });
      }
      // 磁暴线圈常驻电弧跳动（V201: 离线/断电/瘫痪时停弧，且贴合 groundY 高地）
      if (e.kind === 'building' && e.type === 'tesla' && !bldOffline && dt > 0 && (rec.teslaArcT = (rec.teslaArcT ?? 0.6) - dt) <= 0) {
        rec.teslaArcT = 0.85 + Math.random() * 0.85;
        this.spawnStunArc(e.x, e.y, groundY + 1.04);
      }
      // 可变形架设载具（火箭炮/长剑导弹车）：4 条液压支腿平滑展开 + 发射架昂起 54°
      if (ud.siegeLegs || ud.launcher) {
        const want = e.sieged ? 1 : 0;
        rec.siegeT = (rec.siegeT ?? want) + (want - (rec.siegeT ?? want)) * Math.min(1, dt * 7);
        if (ud.siegeLegs) {
          for (const leg of ud.siegeLegs) {
            leg.rotation.x = leg.userData.dir * (1 - rec.siegeT) * 1.18;
            leg.position.y = 0.18 - rec.siegeT * 0.04;
          }
        }
        if (ud.launcher) ud.launcher.rotation.z = 0.32 + rec.siegeT * 0.62;
      }
      // M5+V244 火箭炮/导弹车架设态：共享几何体琥珀色八角锚定环 + 四角稳定锁标
      if (e.sieged) {
        if (!rec.siegeRing) {
          const sg = new THREE.Group();
          const sGeos = this._getSiegePadGeos();
          const baseM = new THREE.Mesh(
            sGeos.ring,
            new THREE.MeshBasicMaterial({ color: 0xffbe4d, side: THREE.DoubleSide, transparent: true, opacity: 0.84, depthWrite: false }),
          );
          baseM.rotation.x = -Math.PI / 2;
          baseM.renderOrder = 6;
          sg.add(baseM);
          const tickMat = new THREE.MeshBasicMaterial({ color: 0xffe88c, side: THREE.DoubleSide, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false });
          for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const tk = new THREE.Mesh(sGeos.tick, tickMat);
            tk.rotation.x = -Math.PI / 2;
            tk.rotation.z = -ang;
            tk.position.set(Math.cos(ang) * 0.84, 0.008, Math.sin(ang) * 0.84);
            tk.renderOrder = 7;
            sg.add(tk);
          }
          sg.userData = { baseM, tickMat };
          rec.siegeRing = sg;
          this.scene.add(sg);
        }
        rec.siegeRing.visible = true;
        rec.siegeRing.position.set(e.x, groundY + 0.058, e.y);
        rec.siegeRing.rotation.y = this.animTime * 0.32;
        const sp = 0.78 + 0.22 * Math.sin(this.animTime * 5.2 + e.id);
        rec.siegeRing.userData.tickMat.opacity = sp;
      } else if (rec.siegeRing) {
        rec.siegeRing.visible = false;
      }
      // M5+V244+V286 超频金焰微粒 + 3D 战术狂热/协议超频六角能量环（严格贴合高地 groundY 海拔，零显存泄漏）
      if (e.kind === 'unit') {
        const ocSpec = computeOverclockAuraSpec(w, e);
        if (ocSpec) {
          if (!rec.overclockAura) {
            const oGeos = this._getOverclockAuraGeos();
            const og = new THREE.Group();
            const hexMat = new THREE.MeshBasicMaterial({
              color: ocSpec.colorHex, transparent: true, opacity: 0.62,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const hex = new THREE.Mesh(oGeos.hex, hexMat);
            hex.rotation.x = -Math.PI / 2;
            hex.renderOrder = 11;
            const arcMat = new THREE.MeshBasicMaterial({
              color: ocSpec.arcHex, transparent: true, opacity: 0.78,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const arc1 = new THREE.Mesh(oGeos.arc, arcMat);
            arc1.rotation.x = -Math.PI / 2;
            arc1.renderOrder = 12;
            const arc2 = new THREE.Mesh(oGeos.arc, arcMat);
            arc2.rotation.x = -Math.PI / 2;
            arc2.rotation.z = Math.PI;
            arc2.renderOrder = 12;
            og.add(hex, arc1, arc2);
            og.userData = { hex, arc1, arc2, hexMat, arcMat };
            rec.overclockAura = og;
            this.scene.add(og);
          }
          const ou = rec.overclockAura.userData;
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 8.0 + e.id);
          const liftY = UNITS[e.type]?.fly ? Math.max(0.08, (e.alt || 1.2) * 0.14) : 0.075;
          rec.overclockAura.visible = true;
          rec.overclockAura.position.set(e.x, groundY + liftY, e.y);
          rec.overclockAura.scale.setScalar(ocSpec.radius * (0.96 + pulse * 0.08));
          ou.hex.rotation.z = this.animTime * 0.9;
          ou.arc1.rotation.z = -this.animTime * ocSpec.spinSpeed;
          ou.arc2.rotation.z = -this.animTime * ocSpec.spinSpeed + Math.PI;
          ou.hexMat.color.setHex(ocSpec.colorHex);
          ou.hexMat.opacity = 0.42 + pulse * 0.28;
          ou.arcMat.color.setHex(ocSpec.arcHex);
          ou.arcMat.opacity = 0.55 + pulse * 0.35;
        } else if (rec.overclockAura) {
          rec.overclockAura.visible = false;
        }
        // V294 英雄/旗舰大招充能就绪 3D 皇家双菱纹章光环（共享几何体零显存泄漏）
        const huSpec = computeHeroUltReadySpec(w, e);
        if (huSpec) {
          if (!rec.heroUltCrest) {
            const hGeos = this._getHeroUltGeos();
            const hg = new THREE.Group();
            const outMat = new THREE.MeshBasicMaterial({
              color: huSpec.colorHex, transparent: true, opacity: 0.70,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const outer = new THREE.Mesh(hGeos.outer, outMat);
            outer.rotation.x = -Math.PI / 2;
            outer.renderOrder = 11;
            const inMat = new THREE.MeshBasicMaterial({
              color: huSpec.starHex, transparent: true, opacity: 0.80,
              side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
            });
            const inner = new THREE.Mesh(hGeos.inner, inMat);
            inner.rotation.x = -Math.PI / 2;
            inner.rotation.z = Math.PI / 4;
            inner.renderOrder = 12;
            hg.add(outer, inner);
            hg.userData = { outer, inner, outMat, inMat };
            rec.heroUltCrest = hg;
            this.scene.add(hg);
          }
          const hu = rec.heroUltCrest.userData;
          const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 4.8 + e.id);
          const liftY = UNITS[e.type]?.fly ? Math.max(0.08, (e.alt || 1.2) * 0.14) : 0.068;
          rec.heroUltCrest.visible = true;
          rec.heroUltCrest.position.set(e.x, groundY + liftY, e.y);
          rec.heroUltCrest.scale.setScalar(huSpec.radius * (0.97 + pulse * 0.06));
          hu.outer.rotation.z = this.animTime * 0.85;
          hu.inner.rotation.z = -this.animTime * 1.15 + Math.PI / 4;
          hu.outMat.color.setHex(huSpec.colorHex);
          hu.outMat.opacity = 0.44 + pulse * 0.30;
          hu.inMat.color.setHex(huSpec.starHex);
          hu.inMat.opacity = 0.54 + pulse * 0.34;
        } else if (rec.heroUltCrest) {
          rec.heroUltCrest.visible = false;
        }
      }
      if (e.kind === 'unit' && e.overclock > 0 && (rec.ocT = (rec.ocT ?? 0) - dt) <= 0) {
        rec.ocT = 0.14;
        this.particles.spawn({
          x: e.x + (Math.random() - 0.5) * 0.5, y: groundY + 0.32, z: e.y + (Math.random() - 0.5) * 0.5,
          vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4,
          life: 0.28, size: 0.11, sizeEnd: 0.02, col0: 0xffe484, col1: 0xff8c24, alpha: 0.9,
        });
      }

      // 动画部件
      if (ud.rotors) for (const r of ud.rotors) {
        const axis = r.userData?.spinAxis || 'y';
        r.rotation[axis] += dt * (axis === 'z' ? 6 : 34);
      }
      if (ud.spin && !bldOffline) ud.spin.obj.rotation.y += dt * ud.spin.speed;
      if (rec.radarSweep) rec.radarSweep.visible = !bldOffline;
      if (ud.pumpArm) {
        // PR #38 战略油井游梁抽油机：被阵营占领后启动往复抽油动画，中立态静置待命
        ud.pumpArm.rotation.z = e.side !== 'neutral' ? (-0.12 + Math.sin(this.animTime * 2.8 + e.id) * 0.24) : -0.18;
      }
      // V241 已占领战略油井顶置油气火炬 + 已占领科技卫星站上行青光脉冲微粒（工业活体生命力）
      if (dt > 0 && e.kind === 'building' && e.side !== 'neutral' && !bldOffline) {
        if (e.type === 'derrick' && (rec.flareT = (rec.flareT ?? 0) - dt) <= 0) {
          rec.flareT = 0.24 + Math.random() * 0.14;
          this.particles?.spawn?.({
            layer: 'fire', x: e.x + 0.28, y: groundY + 1.88, z: e.y - 0.18,
            vx: (Math.random() - 0.5) * 0.25, vy: 0.95 + Math.random() * 0.55, vz: (Math.random() - 0.5) * 0.25,
            life: 0.34, size: 0.16, sizeEnd: 0.30, col0: 0xfff5b0, col1: 0xff6218, alpha: 0.88, drag: 1.5,
          });
        } else if (e.type === 'uplink' && (rec.uplinkT = (rec.uplinkT ?? 0) - dt) <= 0) {
          rec.uplinkT = 0.34 + Math.random() * 0.18;
          this.particles?.spawn?.({
            layer: 'spark', x: e.x + (Math.random() - 0.5) * 0.3, y: groundY + 1.56, z: e.y + (Math.random() - 0.5) * 0.3,
            vx: (Math.random() - 0.5) * 0.18, vy: 2.1 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.18,
            life: 0.48, size: 0.14, sizeEnd: 0.03, col0: 0xffffff, col1: 0x5ef6ff, alpha: 0.92, grav: 0,
          });
        }
      }
      if (ud.bob && (e.type !== 'derrick' || e.side !== 'neutral')) {
        ud.bob.obj.position.y = ud.bob.y + Math.sin(w.tickCount * 0.08) * 0.04;
        ud.bob.obj.rotation.y += dt;
      }
      if (rec.ctrlRing) {
        const isNeut = e.side === 'neutral';
        const p = 0.5 + 0.5 * Math.sin(this.animTime * (isNeut ? 2.2 : 3.4) + e.id);
        rec.ctrlRing.material.opacity = isNeut ? (0.24 + p * 0.18) : (0.46 + p * 0.26);
        rec.ctrlRing.scale.setScalar(0.98 + p * 0.045);
      }
      if (ud.prism) ud.prism.rotation.y += dt * 2;
      // 武器充能辉光：冷却将尽时棱镜/核心/磁暴球渐亮脉冲，开火瞬间爆闪后回落（能量释放感）
      if (e.cooldown !== undefined) {
        const glowMesh = ud.prism || ud.orb;
        if (glowMesh) {
          const base = (glowMesh.userData.baseI ??= glowMesh.material.emissiveIntensity);
          const wdef = e.weapon ? WEAPONS[e.weapon] : null;
          const justFired = !!wdef && e.cooldown > wdef.cooldown - 6; // 开火后 0.2s
          const charge = 1 - Math.min(1, e.cooldown / 18); // 最后 0.6s 渐亮
          glowMesh.material.emissiveIntensity = base * (justFired ? 2.6 : 1.1 + charge * 1.4);
          if (ud.orb) glowMesh.scale.setScalar(1 + (justFired ? 0.3 : charge * 0.16)); // 磁暴球充能微胀/开火弹出
        }
      }
      if (ud.oreFill) {
        // V237 矿车 3D 矿斗比例装填：矿堆随实际载矿 0→100% 平滑长高，满载 >=85% 泛起高价值金光微粒
        const oreSt = computeHarvesterOreFillState(e.load || 0, ECON.loadAmount);
        const lerpK = Math.min(1, dt * 8 || 0.25);
        const ox = ud.oreFill.scale.x + (oreSt.scale - ud.oreFill.scale.x) * lerpK;
        const oy = ud.oreFill.scale.y + (oreSt.scaleY - ud.oreFill.scale.y) * lerpK;
        ud.oreFill.scale.set(ox, oy, ox);
        ud.oreFill.visible = ox > 0.02;
        const oMat = ud.oreFill.material;
        if (oMat && 'emissiveIntensity' in oMat) {
          oMat.emissiveIntensity = oreSt.rich
            ? (oreSt.emissive + Math.sin(this.animTime * 6.2 + e.id) * 0.38)
            : oreSt.emissive;
        }
        if (dt > 0 && oreSt.rich && (rec.oreGlintT = (rec.oreGlintT ?? 0) - dt) <= 0) {
          rec.oreGlintT = 0.38 + Math.random() * 0.22;
          this.particles?.spawn?.({
            layer: 'spark',
            x: e.x + (Math.random() - 0.5) * 0.45,
            y: gy + 0.62,
            z: e.y + (Math.random() - 0.5) * 0.45,
            vx: (Math.random() - 0.5) * 0.35,
            vy: 0.75 + Math.random() * 0.45,
            vz: (Math.random() - 0.5) * 0.35,
            life: 0.42,
            size: 0.14,
            sizeEnd: 0.02,
            col0: 0xfff8c8,
            col1: 0xffc636,
            alpha: 0.92,
            grav: -0.8,
          });
        }
      }
      // 炮管后坐动画
      const barrels = ud.turret?.userData?.barrels;
      if (barrels) {
        const k = (e.recoil || 0) / 5;
        for (const b of barrels) b.position.x = (b.userData.baseX ?? 0) - k * 0.07;
      }
      // 载具炮塔独立瞄准跟踪 + 待机警戒缓缓扫视地平线（告别塑料棋子般死板朝前！）
      if (ud.turret && e.kind === 'unit' && !UNITS[e.type]?.inf) {
        let wantRel = 0;
        const tgt = e.targetId != null ? w.entities.get(e.targetId) : null;
        if (tgt && !tgt.dead) {
          const aimWorld = Math.atan2(tgt.y - e.y, tgt.x - e.x);
          wantRel = ((aimWorld - e.dir + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        } else if (!e.path) {
          // 停靠待命：车长平滑左右警戒扫视并在视野端短暂停顿观察
          const sc = this.animTime * 0.30 + e.id * 1.73;
          const wave = Math.sin(sc) * 0.42 + Math.sin(sc * 0.47 + 1.2) * 0.18;
          wantRel = Math.tanh(wave * 2.1) * 0.42;
        }
        if (rec.turretYaw === undefined) rec.turretYaw = wantRel;
        if ((e.recoil || 0) >= 3 && tgt) {
          rec.turretYaw = wantRel;
        } else {
          const diff = ((wantRel - rec.turretYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          const step = Math.min(1, dt * (tgt ? 11 : 2.6));
          rec.turretYaw += diff * step;
        }
        ud.turret.rotation.y = -rec.turretYaw;
      }
      // 基地工业呼吸感：发电厂/精炼厂/核电站/战车工厂随统一风场飘散轻柔冷却水汽
      if (e.kind === 'building' && dt > 0 && e.hp > e.maxHp * 0.35 && (e.type === 'power' || e.type === 'npower' || e.type === 'refinery' || e.type === 'factory')) {
        if ((rec.steamT = (rec.steamT ?? Math.random() * 0.65) - dt) <= 0) {
          rec.steamT = (e.type === 'npower' ? 0.34 : 0.52) + Math.random() * 0.28;
          const wv = this.scenic?.getWind?.(this.animTime) || { x: 0.45, z: 0.14 };
          this.particles?.spawn?.({
            layer: 'smoke',
            x: e.x + (e.type === 'refinery' ? -0.45 : 0.35),
            y: groundY + rec.topY * 0.88,
            z: e.y + (e.type === 'factory' ? 0.35 : -0.25),
            vx: wv.x * 0.72 + (Math.random() - 0.5) * 0.12,
            vy: 0.62 + Math.random() * 0.25,
            vz: wv.z * 0.72 + (Math.random() - 0.5) * 0.12,
            life: 1.65 + Math.random() * 0.55,
            size: e.type === 'npower' ? 0.32 : 0.22,
            sizeEnd: e.type === 'npower' ? 1.15 : 0.82,
            col0: e.type === 'refinery' ? 0x9aa4ae : 0xdcebf4,
            col1: 0x7c8e9c,
            alpha: e.type === 'npower' ? 0.24 : 0.16,
          });
        }
      }
      // PR #21/#30 建筑 0.8s 机械液压展开 + 全息脚手架激光扫描焊弧演出
      if (e.kind === 'building') {
        if (e.buildAnim > 0) {
          const p = 1 - e.buildAnim / (e.maxBuildAnim || 24);
          const sy = p < 0.72 ? (0.14 + 0.92 * Math.pow(p / 0.72, 0.7)) : (1.06 - 0.06 * ((p - 0.72) / 0.28));
          const sx = 0.86 + 0.14 * Math.min(1, p * 1.45);
          rec.group.scale.set(sx, sy, sx);
          rec._unfolding = true;
        } else if (rec._unfolding) {
          rec.group.scale.set(1, 1, 1);
          rec._unfolding = false;
        }
        const bGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(e.x, e.y)) : 0;
        this.constructRigs?.syncBuilding(e, bGy, {
          isBlue: w.sides?.[e.side]?.faction !== 'enemy',
          animDt: this.animDt,
          particles: this.particles,
        });
      }

      // 建筑炮塔瞄准 + 待机缓慢警戒巡弋（V201: 离线/断电/瘫痪时静止停摆）
      if (ud.turret && e.kind === 'building' && e.weapon && e.dir !== undefined) {
        const hasTgt = e.targetId != null && w.entities.get(e.targetId) && !w.entities.get(e.targetId).dead;
        const idleSweep = (hasTgt || bldOffline) ? 0 : Math.tanh(Math.sin(this.animTime * 0.28 + e.id * 2.1) * 1.9) * 0.55;
        ud.turret.rotation.y = -(e.dir + idleSweep);
      }

      // 移动扬尘（两栖登陆艇过河喷溅白沫气垫水雾，陆地起尘）
      if (e.kind === 'unit' && !UNITS[e.type]?.fly && e.path && (rec.dustT -= dt) <= 0) {
        if (onWater) {
          rec.dustT = 0.06 + Math.random() * 0.05;
          for (const sideS of [-0.45, 0.45]) {
            const perp = e.dir + Math.PI / 2;
            const wx = e.x - Math.cos(e.dir) * 0.68 + Math.cos(perp) * sideS;
            const wz = e.y - Math.sin(e.dir) * 0.68 + Math.sin(perp) * sideS;
            this.particles.spawn({
              layer: 'smoke', x: wx, y: 0.12, z: wz,
              vx: -Math.cos(e.dir) * 0.8 + (Math.random() - 0.5) * 0.5, vy: 0.65 + Math.random() * 0.5, vz: -Math.sin(e.dir) * 0.8 + (Math.random() - 0.5) * 0.5,
              life: 0.42, size: 0.24, sizeEnd: 0.55, col0: 0xe6fbff, col1: 0x62ccf0, alpha: 0.62, grav: -1.8,
            });
          }
        } else {
          rec.dustT = 0.12 + Math.random() * 0.1;
          this.particles.dust(e.x - Math.cos(e.dir) * 0.4, e.y - Math.sin(e.dir) * 0.4);
        }
      }
      // 飞行单位引擎尾迹（基洛夫浓烟 / 无人机淡痕）
      if (e.kind === 'unit' && UNITS[e.type]?.fly && e.path && (rec.exhaustT = (rec.exhaustT ?? 0) - dt) <= 0) {
        rec.exhaustT = e.type === 'kirov' ? 0.15 : 0.3;
        this.particles.spawn({
          layer: 'smoke', x: e.x - Math.cos(e.dir) * 0.5, y: rec.baseY - 0.12, z: e.y - Math.sin(e.dir) * 0.5,
          vx: (Math.random() - 0.5) * 0.3, vy: -0.08, vz: (Math.random() - 0.5) * 0.3,
          life: 0.9, size: 0.13, sizeEnd: e.type === 'kirov' ? 0.7 : 0.38,
          col0: 0x6a6a6a, col1: 0x2e2e2e, alpha: e.type === 'kirov' ? 0.3 : 0.16, grav: 0.05,
        });
      }
      // 建筑烟囱
      if (ud.smokeStacks && (rec.smokeT -= dt) <= 0) {
        rec.smokeT = 0.28 + Math.random() * 0.2;
        for (const s of ud.smokeStacks) {
          const p = rec.group.localToWorld(new THREE.Vector3(s.x, s.y, s.z));
          this.particles.chimney(p.x, p.y, p.z);
        }
      }
      // 建筑战损分级（视觉读血量，不用盯血条；V216: 统一贴合高地 groundY）：66% 细烟 / 45% 浓烟 / 25% 火舌
      if (e.kind === 'building' && e.hp < e.maxHp * 0.66 && (rec.dmgSmokeT ??= 0) <= 0) {
        rec.dmgSmokeT = 0.2 + Math.random() * 0.2;
        const hpR = e.hp / e.maxHp;
        const heavy = hpR < 0.45;
        this.particles.spawn({
          layer: 'smoke', x: e.x + (Math.random() - 0.5) * e.w * 0.6, y: groundY + rec.topY * 0.8, z: e.y + (Math.random() - 0.5) * e.h * 0.6,
          vy: heavy ? 0.85 : 0.55, life: 1.0 + Math.random() * 0.3, size: 0.2, sizeEnd: heavy ? 0.85 : 0.55,
          col0: heavy ? 0x3c3a38 : 0x6f6b66, col1: 0x151312, alpha: heavy ? 0.42 : 0.25, grav: -0.4,
        });
        if (hpR < 0.45 && Math.random() < 0.6) {
          const sx = e.x + (Math.random() - 0.5) * e.w * 0.5, sz = e.y + (Math.random() - 0.5) * e.h * 0.5;
          for (let i = 0; i < 3; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.spawn({
              layer: 'spark', x: sx, y: groundY + 0.55, z: sz,
              vx: Math.cos(a) * (1.4 + Math.random() * 2.2), vy: 1.6 + Math.random() * 2.0, vz: Math.sin(a) * (1.4 + Math.random() * 2.2),
              life: 0.36 + Math.random() * 0.2, size: 0.14, sizeEnd: 0.02, col0: 0xfff0b0, col1: 0xff6214, alpha: 0.96, grav: -9.5, bounce: true,
            });
          }
        }
        if (hpR < 0.25) {
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * e.w * 0.5, y: groundY + 0.35, z: e.y + (Math.random() - 0.5) * e.h * 0.5,
            vx: (Math.random() - 0.5) * 0.3, vy: 1.0 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.3,
            life: 0.26 + Math.random() * 0.14, size: 0.15, sizeEnd: 0.34, col0: 0xffa848, col1: 0xff3300, alpha: 0.86, grav: 0.5,
          });
        }
      }
      if (rec.dmgSmokeT !== undefined) rec.dmgSmokeT -= dt;

      // 重伤载具拖黑烟与偶发电路打火（战况可读性：残血坦克一路冒烟带火星；V216: 贴合高地 groundY）
      if (e.kind === 'unit' && !UNITS[e.type]?.inf && !UNITS[e.type]?.fly && e.hp < e.maxHp * 0.40 && (rec.unitSmokeT ??= 0) <= 0) {
        rec.unitSmokeT = 0.16 + Math.random() * 0.14;
        this.particles.spawn({
          layer: 'smoke', x: e.x, y: groundY + 0.45, z: e.y, vx: (Math.random() - 0.5) * 0.2, vy: 0.72 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.2,
          life: 0.85 + Math.random() * 0.4, size: 0.18, sizeEnd: 0.62, col0: 0x3a3733, col1: 0x191715, alpha: 0.42, grav: -0.3,
        });
        if (Math.random() < 0.55) {
          const a = Math.random() * Math.PI * 2;
          this.particles.spawn({
            layer: 'spark', x: e.x, y: groundY + 0.42, z: e.y,
            vx: Math.cos(a) * 1.8, vy: 1.8 + Math.random() * 1.4, vz: Math.sin(a) * 1.8,
            life: 0.34, size: 0.12, sizeEnd: 0.02, col0: 0xfff0b0, col1: 0xff5a12, alpha: 0.96, grav: -9.5, bounce: true,
          });
        }
      }
      if (rec.unitSmokeT !== undefined) rec.unitSmokeT -= dt;

      const ironSpec = computeIronCurtainVisualSpec(e);
      if (ironSpec) {
        this.flashEntity(rec, 0.52 + Math.sin(this.animTime * 12) * 0.14, 'iron');
        // V244 红警经典 3D 暗红黑耀铁幕/聚变冲锋能量罩（共享球体+网格晶格+旋转底环+暗红电弧微粒）
        if (!rec.ironShell) {
          const iGeos = this._getIronShellGeos();
          const ig = new THREE.Group();
          const rad = Math.max(0.75, rec.r * 1.18);
          const shell = new THREE.Mesh(
            iGeos.dome,
            new THREE.MeshBasicMaterial({
              color: ironSpec.shellHex, transparent: true, opacity: 0.24,
              blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
            }),
          );
          shell.scale.set(rad, Math.max(0.55, rec.topY * 0.72), rad);
          shell.position.y = Math.max(0.35, rec.topY * 0.48);
          shell.renderOrder = 10;
          const wire = new THREE.Mesh(
            iGeos.dome,
            new THREE.MeshBasicMaterial({
              color: ironSpec.wireHex, transparent: true, opacity: 0.32,
              wireframe: true, blending: THREE.AdditiveBlending, depthWrite: false,
            }),
          );
          wire.scale.set(rad * 1.04, Math.max(0.58, rec.topY * 0.76), rad * 1.04);
          wire.position.y = shell.position.y;
          wire.renderOrder = 11;
          const halo = new THREE.Mesh(
            iGeos.ring,
            new THREE.MeshBasicMaterial({
              color: ironSpec.ringHex, transparent: true, opacity: 0.68,
              blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
            }),
          );
          halo.rotation.x = -Math.PI / 2;
          halo.scale.setScalar(rad * 1.08);
          halo.position.y = 0.08;
          halo.renderOrder = 8;
          ig.add(shell, wire, halo);
          ig.userData = { shell, wire, halo };
          rec.group.add(ig);
          rec.ironShell = ig;
        }
        const iu = rec.ironShell.userData;
        const p = 0.78 + 0.22 * Math.sin(this.animTime * 9.5 + e.id);
        rec.ironShell.visible = true;
        iu.shell.material.color.setHex(ironSpec.shellHex);
        iu.shell.material.opacity = 0.22 * p;
        iu.wire.material.color.setHex(ironSpec.wireHex);
        iu.wire.material.opacity = 0.34 * p;
        iu.wire.rotation.y = this.animTime * 1.35 + e.id;
        iu.halo.material.color.setHex(ironSpec.ringHex);
        iu.halo.material.opacity = 0.68 * p;
        iu.halo.rotation.z = -this.animTime * 1.8;
        if (dt > 0 && (rec.ironSparkT = (rec.ironSparkT ?? 0) - dt) <= 0) {
          rec.ironSparkT = 0.12 + Math.random() * 0.08;
          const a = Math.random() * Math.PI * 2;
          const sr = Math.max(0.5, rec.r * 0.9);
          this.particles?.spawn?.({
            layer: 'spark',
            x: e.x + Math.cos(a) * sr, y: gy + 0.25 + Math.random() * 0.45, z: e.y + Math.sin(a) * sr,
            vx: -Math.sin(a) * 1.4, vy: 1.2 + Math.random() * 1.2, vz: Math.cos(a) * 1.4,
            life: 0.36, size: 0.16, sizeEnd: 0.02,
            col0: ironSpec.sparkCol0, col1: ironSpec.sparkCol1, alpha: 0.94, grav: -1.6,
          });
        }
      } else {
        if (rec.ironShell) rec.ironShell.visible = false;
        if (e.flash > 0) {
          const hit = Math.min(1, e.flash / 4);
          this.flashEntity(rec, hit * (ud.airframe ? .24 : .38), rec.paint);
        } else if (rec.flashed) {
          this.flashEntity(rec, 0);
        }
      }

      // 统一商业级 3D 实体头顶 HUD（血条/护盾条、老兵星徽/精英金环、V48 战术状态微章、破甲火星与 Boss 二阶段过载环）
      const sel = this.game.selection.has(e.id);
      syncEntityHud(this, rec, e, w, sel, dt, groundY, ud);

      // 选中战术准星环（四段角标 + 缓慢轨道旋转 + 呼吸脉冲）
      if (sel && e.side === w.localSide) {
        if (!rec.ring) {
          const ring = this.reticleTex
            ? new THREE.Mesh(
                new THREE.PlaneGeometry(2.12, 2.12),
                new THREE.MeshBasicMaterial({ map: this.reticleTex, color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
              )
            : new THREE.Mesh(
                new THREE.RingGeometry(ud.airframe ? .965 : .89, 1, 64),
                new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
              );
          ring.rotation.x = -Math.PI / 2;
          ring.renderOrder = 6;
          rec.ring = ring;
          this.scene.add(ring);
        }
        const pulse = 1 + Math.sin(now / 180 + e.id) * 0.04;
        rec.ring.scale.setScalar(rec.r * pulse);
        rec.ring.position.set(e.x, groundY + 0.06, e.y);
        if (this.reticleTex) rec.ring.rotation.z = this.animTime * 0.45 + e.id;
        rec.ring.material.opacity = 0.82 + Math.sin(now / 180 + e.id) * 0.16;
        rec.ring.visible = true;
        // PR #31 选中重型装甲地面载具方向性前甲护盾弧（前 130° 青色重甲弧 + 后 105° 橙红引擎弱点提示，直观传达 1.45× 绕后暴击与倒车微操）
        const showArmorArc = e.kind === 'unit' && UNITS[e.type]?.armor === 'heavy' && !UNITS[e.type]?.fly
          && e.type !== 'harvester' && e.type !== 'mcv';
        if (showArmorArc) {
          if (!rec.armorArc) {
            const ag = new THREE.Group();
            const rIn = rec.r * 1.08, rOut = rec.r * 1.24;
            const frontArc = new THREE.Mesh(
              new THREE.RingGeometry(rIn, rOut, 24, 1, -1.13, 2.26),
              new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.80, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            frontArc.rotation.x = -Math.PI / 2;
            frontArc.renderOrder = 7;
            // 前向重甲尖端指示箭标（一眼看清车头朝向与正面护甲区）
            const noseShape = new THREE.Shape();
            noseShape.moveTo(rOut + 0.24, 0);
            noseShape.lineTo(rOut - 0.02, 0.14);
            noseShape.lineTo(rOut - 0.02, -0.14);
            noseShape.closePath();
            const nose = new THREE.Mesh(
              new THREE.ShapeGeometry(noseShape),
              new THREE.MeshBasicMaterial({ color: 0x9cfaff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            nose.rotation.x = -Math.PI / 2;
            nose.renderOrder = 7;
            const rearArc = new THREE.Mesh(
              new THREE.RingGeometry(rIn + 0.01, rOut - 0.02, 18, 1, Math.PI - 0.92, 1.84),
              new THREE.MeshBasicMaterial({ color: 0xff6b38, transparent: true, opacity: 0.58, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            rearArc.rotation.x = -Math.PI / 2;
            rearArc.renderOrder = 7;
            ag.add(frontArc, nose, rearArc);
            rec.armorArc = ag;
            this.scene.add(ag);
          }
          rec.armorArc.position.set(e.x, groundY + 0.068, e.y);
          rec.armorArc.rotation.y = -e.dir;
          rec.armorArc.visible = true;
        } else if (rec.armorArc) rec.armorArc.visible = false;
      } else {
        if (rec.ring) rec.ring.visible = false;
        if (rec.armorArc) rec.armorArc.visible = false;
      }

      // PR #24 阵营史诗特种英雄脚下光环（5.5 格被动增益范围圈 + 贴身英雄指挥光环）
      if (e.kind === 'unit' && UNITS[e.type]?.auraRadius) {
        if (!rec.auraRing) {
          const isVolkov = e.type === 'volkov';
          const col = isVolkov ? 0xff7c3c : 0x52f7ff;
          const ar = UNITS[e.type].auraRadius;
          const ag = new THREE.Group();
          const outer = new THREE.Mesh(
            new THREE.RingGeometry(ar - 0.12, ar, 64),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          outer.rotation.x = -Math.PI / 2;
          outer.renderOrder = 4;
          const inner = new THREE.Mesh(
            new THREE.RingGeometry(0.68, 0.82, 32),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          inner.rotation.x = -Math.PI / 2;
          inner.renderOrder = 5;
          // 四个方向微标示节点，强化旋转辨识度
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            const pip = new THREE.Mesh(
              new THREE.PlaneGeometry(0.18, 0.42),
              new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.52, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            pip.rotation.x = -Math.PI / 2;
            pip.rotation.z = -a;
            pip.position.set(Math.cos(a) * ar, 0.01, Math.sin(a) * ar);
            pip.renderOrder = 5;
            ag.add(pip);
          }
          ag.add(outer, inner);
          ag.userData.outer = outer;
          ag.userData.inner = inner;
          rec.auraRing = ag;
          this.scene.add(ag);
        }
        rec.auraRing.visible = true;
        rec.auraRing.position.set(e.x, groundY + 0.055, e.y);
        rec.auraRing.rotation.y = this.animTime * (e.type === 'volkov' ? -0.45 : 0.45);
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 3.8);
        rec.auraRing.userData.outer.material.opacity = sel ? (0.28 + pulse * 0.12) : (0.13 + pulse * 0.06);
        rec.auraRing.userData.inner.material.opacity = 0.50 + pulse * 0.24;
      }

      // PR #25+V60 城市堡垒驻军槽位点（6 格）/ 气垫登陆艇载员槽位点（6 格）：选中步兵时主动点亮中立/己方空堡垒槽位引导进驻
      const occCap = e.kind === 'building' ? (BUILDINGS[e.type]?.garrisonCap || 0) : (UNITS[e.type]?.transportCap || 0);
      const occVal = e.kind === 'building' ? (e.garrison?.length || 0) : cargoUsed(e);
      const hintBunker = e.kind === 'building' && occCap > 0 && selHasGarrisonInf && (e.side === 'neutral' || e.side === w.localSide);
      if (occCap > 0 && (occVal > 0 || sel || hintBunker)) {
        if (!rec.occPips) {
          const cv = document.createElement('canvas');
          cv.width = 96; cv.height = 18;
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, fog: false }));
          sp.scale.set(1.55, 0.30, 1);
          sp.position.y = rec.topY + 0.50;
          sp.renderOrder = 21;
          rec.group.add(sp);
          rec.occPips = sp; rec.occCv = cv; rec.occTex = tex; rec.lastOcc = -1; rec.lastOccSide = '';
        }
        rec.occPips.visible = true;
        if (rec.lastOcc !== occVal || rec.lastOccSide !== e.side) {
          rec.lastOcc = occVal; rec.lastOccSide = e.side;
          const c = rec.occCv.getContext('2d');
          c.clearRect(0, 0, 96, 18);
          c.fillStyle = 'rgba(8,14,22,0.82)';
          c.fillRect(2, 2, 92, 14);
          c.strokeStyle = 'rgba(255,255,255,0.28)';
          c.lineWidth = 1;
          c.strokeRect(2.5, 2.5, 91, 13);
          const fillCol = e.side === 'neutral' ? '#9cb2c4' : (SIDE_COLORS[rec.paint] || '#6df2ff');
          const gap = 3, pad = 6;
          const wBox = Math.floor((96 - pad * 2 - gap * (occCap - 1)) / occCap);
          for (let i = 0; i < occCap; i++) {
            const bx = pad + i * (wBox + gap);
            c.fillStyle = i < occVal ? fillCol : 'rgba(255,255,255,0.14)';
            c.fillRect(bx, 5, wBox, 8);
            if (i < occVal) {
              c.fillStyle = 'rgba(255,255,255,0.55)';
              c.fillRect(bx, 5, wBox, 2);
            }
          }
          rec.occTex.needsUpdate = true;
        }
      } else if (rec.occPips) {
        rec.occPips.visible = false;
      }
      // V201: 统一 3D 头顶 Sprite 俯视角投影补偿（invCosPitch）垂直堆叠光标，杜绝血条/驻军载员点/军衔/产线进度条/状态微章/断电闪电/维修扳手在斜视角下重叠撞车
      {
        const invCosPitch = 1.68;
        let curY = rec.topY + (ud.airframe ? 0.85 : 0.24);
        const placeStack = (sp, gap = 0.06) => {
          if (!sp || !sp.visible) return;
          const h = sp.scale?.y || 0.24;
          sp.position.y = curY + h * 0.5 * invCosPitch;
          curY += (h + gap) * invCosPitch;
        };
        placeStack(rec.bar, 0.05);
        placeStack(rec.occPips, 0.05);
        placeStack(rec.chev, 0.05);
        if (rec.prodBar?.visible && e.type === 'factory') curY = Math.max(curY, rec.topY + 1.18);
        placeStack(rec.prodBar, 0.07);
        placeStack(rec.statusBadge, 0.07);
        const offVis = !!rec.offlineIcon?.visible;
        const repVis = !!rec.repairIcon?.visible;
        if (offVis || repVis) {
          const iconH = Math.max(offVis ? (rec.offlineIcon.scale?.y || 0.68) : 0, repVis ? (rec.repairIcon.scale?.y || 0.68) : 0);
          const iconCenterY = curY + iconH * 0.5 * invCosPitch;
          const bob = Math.sin(this.animTime * 6 + e.id) * 0.05;
          if (offVis && repVis) {
            rec.offlineIcon.position.set(-0.36, iconCenterY + bob, 0);
            rec.repairIcon.position.set(0.36, iconCenterY - bob * 0.5, 0);
          } else if (offVis) {
            rec.offlineIcon.position.set(0, iconCenterY + bob, 0);
          } else {
            rec.repairIcon.position.set(0, iconCenterY + bob, 0);
          }
        }
      }
      rec.batch?.submit(rec);
    }
    this.unitBatches.flush();

    // 移除死亡实体（连带释放血条纹理/选中环资源，防长局泄漏）
    for (const [id, rec] of this.meshMap) {
      if (w.entities.has(id)) continue;
      this.livingActors?.unbindEntity(id);
      this.disposeEntity(rec);
      this.meshMap.delete(id);
    }
  }

  // PR #46 异步 GLB 资产加载完成后，热替换已上屏的程序化占位实体并刷新对应建造卡片 3D 肖像
  upgradeLoadedGlbEntities() {
    if (!this.world || !this.meshMap) return;
    let upgraded = 0;
    for (const [id, rec] of [...this.meshMap.entries()]) {
      const e = this.world.entities.get(id);
      if (!e || rec.group?.userData?.glbAsset) continue;
      const cat = e.kind === 'unit' ? 'units' : 'buildings';
      if (!hasLoadedModel(cat, e.type)) continue;
      this.disposeEntity(rec);
      this.meshMap.delete(id);
      upgraded++;
    }
    if (this.iconCache?.size) {
      for (const key of [...this.iconCache.keys()]) {
        const item = key.split(':')[1];
        if (hasLoadedModel('units', item) || hasLoadedModel('buildings', item)) {
          this.iconCache.delete(key);
        }
      }
    }
    return upgraded;
  }

  disposeModel(model, sharedMaterials = null) {
    model.traverse(m => {
      if (!m.isMesh && !m.isSprite && !m.isLine && !m.isLineSegments) return;
      const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
      if (m.isMesh && sharedMaterials) {
        for (const mat of mats) {
          if (mat && !sharedMaterials.has(mat) && !mat.userData?.shared) mat.dispose();
        }
        return;
      }
      if (!m.isSprite && m.geometry && m.geometry !== this.headlightGeo && m.geometry !== this.searchlightGeo && !m.geometry.userData?.shared) {
        m.geometry.dispose();
      }
      for (const mat of mats) {
        if (!mat) continue;
        if (mat.map && mat.map !== this.contactTex && mat.map !== this.reticleTex
          && mat.map !== this.scorchTex && mat.map !== this.moltenTex && mat.map !== this.trackTex
          && mat.map !== this.headlightTex && mat.map !== this.radarSweepTex
          && mat.map !== this.hitGlowTex && !mat.map.userData?.shared && !isHeroSharedTexture(mat.map)) {
          mat.map.dispose();
        }
        if (!mat.userData?.shared) mat.dispose();
      }
    });
  }

  createBuildFx(e, rec) {
    const color = PAINT_HEX[rec.paint] ?? 0x47f4ff;
    const h = Math.max(0.8, rec.topY * 1.06);
    const group = new THREE.Group();
    group.position.set(e.x, 0, e.y);
    const boxGeo = new THREE.BoxGeometry(e.w * 0.96, h, e.h * 0.96);
    const cageGeo = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const cage = new THREE.LineSegments(
      cageGeo,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    cage.position.y = h * 0.5;
    cage.renderOrder = 8;
    const scan = new THREE.Mesh(
      new THREE.PlaneGeometry(e.w * 0.98, e.h * 0.98),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.36, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    scan.rotation.x = -Math.PI / 2;
    scan.position.y = 0.06;
    scan.renderOrder = 8;
    group.add(cage, scan);
    return { group, cage, scan };
  }

  disposeBuildFx(rec) {
    if (!rec.buildFx) return;
    const { group, cage, scan } = rec.buildFx;
    this.scene.remove(group);
    cage.geometry.dispose();
    cage.material.dispose();
    scan.geometry.dispose();
    scan.material.dispose();
    rec.buildFx = null;
  }

  disposeEntity(rec) {
    this.disposeBuildFx(rec);
    if (rec.mineBeam) {
      rec.group.remove(rec.mineBeam);
      this.disposeModel(rec.mineBeam);
      rec.mineBeam = null;
    }
    if (rec.chute) {
      rec.group.remove(rec.chute);
      this.disposeModel(rec.chute);
      rec.chute = null;
    }
    if (rec.podMesh) {
      rec.group.remove(rec.podMesh);
      this.disposeModel(rec.podMesh);
      rec.podMesh = null;
    }
    this.scene.remove(rec.group);
    this.disposeModel(rec.group, rec.batch?.materials);
    if (rec.ring) {
      this.scene.remove(rec.ring);
      this.disposeModel(rec.ring);
    }
    if (rec.armorArc) {
      this.scene.remove(rec.armorArc);
      this.disposeModel(rec.armorArc);
    }
    if (rec.crippleRing) {
      this.scene.remove(rec.crippleRing);
      this.disposeModel(rec.crippleRing);
    }
    if (rec.upgradeAura) {
      this.scene.remove(rec.upgradeAura);
      this.disposeModel(rec.upgradeAura);
    }
    if (rec.debuffRing) {
      this.scene.remove(rec.debuffRing);
      this.disposeModel(rec.debuffRing);
    }
    if (rec.powerWarnBeacon) {
      this.scene.remove(rec.powerWarnBeacon);
      this.disposeModel(rec.powerWarnBeacon);
    }
    if (rec.repairScanHalo) {
      this.scene.remove(rec.repairScanHalo);
      this.disposeModel(rec.repairScanHalo);
    }
    if (rec.fuelHazardRing) {
      this.scene.remove(rec.fuelHazardRing);
      this.disposeModel(rec.fuelHazardRing);
    }
    if (rec.bunkerOverwatch) {
      this.scene.remove(rec.bunkerOverwatch);
      this.disposeModel(rec.bunkerOverwatch);
    }
    if (rec.overclockAura) {
      this.scene.remove(rec.overclockAura);
      this.disposeModel(rec.overclockAura);
    }
    if (rec.heroUltCrest) {
      this.scene.remove(rec.heroUltCrest);
      this.disposeModel(rec.heroUltCrest);
    }
    if (rec.stealthRing) {
      this.scene.remove(rec.stealthRing);
      this.disposeModel(rec.stealthRing);
    }
    if (rec.targetLock) {
      this.scene.remove(rec.targetLock);
      this.disposeModel(rec.targetLock);
    }
    if (rec.siegeRing) {
      this.scene.remove(rec.siegeRing);
      this.disposeModel(rec.siegeRing);
    }
    if (rec.vetRing) {
      this.scene.remove(rec.vetRing);
      this.disposeModel(rec.vetRing);
    }
    if (rec.auraRing) {
      this.scene.remove(rec.auraRing);
      this.disposeModel(rec.auraRing);
    }
    if (rec.airShadow) {
      this.scene.remove(rec.airShadow);
      this.disposeModel(rec.airShadow);
    }
    if (rec.bossRing) {
      this.scene.remove(rec.bossRing);
      this.disposeModel(rec.bossRing);
    }
    if (rec.wantedRing) {
      this.scene.remove(rec.wantedRing);
      this.disposeModel(rec.wantedRing);
    }
  }

  _getOfflineBoltTex() {
    if (this._offlineBoltTex) return this._offlineBoltTex;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = 'rgba(42, 10, 12, 0.90)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#ff684a';
    c.stroke();
    // 锐利矢量闪电图标（离线/断电全球通用视觉符号）
    c.beginPath();
    c.moveTo(36, 12);
    c.lineTo(19, 35);
    c.lineTo(31, 35);
    c.lineTo(26, 52);
    c.lineTo(45, 28);
    c.lineTo(33, 28);
    c.closePath();
    c.fillStyle = '#ffe159';
    c.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._offlineBoltTex = tex;
    return tex;
  }

  // PR #43 建筑自修 3D 顶置矢量金翠扳手徽标纹理（共享纹理，绝不重复销毁）
  _getRepairWrenchTex() {
    if (this._repairWrenchTex) return this._repairWrenchTex;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    // 深翠装甲圆形底徽 + 翠绿发光外圈
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8, 30, 26, 0.92)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#58f7b2';
    c.stroke();
    // 经典红警斜置开口扳手（45° 高对比亮金色剪影）
    c.save();
    c.translate(32, 32);
    c.rotate(-Math.PI / 4);
    c.fillStyle = '#ffe364';
    c.strokeStyle = '#fff9d8';
    c.lineWidth = 1.4;
    // 扳手柄与尾部圆环
    c.beginPath();
    if (c.roundRect) c.roundRect(-18, -4, 24, 8, 4);
    else c.rect(-18, -4, 24, 8);
    c.fill();
    c.stroke();
    // 开口扳手头（C 型钳口）
    c.beginPath();
    c.arc(10, 0, 9.2, 0.62, Math.PI * 2 - 0.62);
    c.lineTo(10, -3.5);
    c.lineTo(10, 3.5);
    c.closePath();
    c.fill();
    c.stroke();
    // 尾部螺栓孔
    c.beginPath();
    c.arc(-13.5, 0, 2.2, 0, Math.PI * 2);
    c.fillStyle = '#081e1a';
    c.fill();
    c.restore();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._repairWrenchTex = tex;
    return tex;
  }

  // V233 作战单位 3D 姿态微章共享纹理（holdFire 琥珀禁射准星 / hold 天青固守盾徽，纯矢量零外链）
  _getStanceBadgeTex(kind) {
    this._stanceBadgeTexCache ??= new Map();
    if (this._stanceBadgeTexCache.has(kind)) return this._stanceBadgeTexCache.get(kind);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    if (kind === 'holdFire') {
      // 深琥珀暗底 + 亮金外环 + 白色十字准星 + 鲜橙斜杠（静默停火/潜行伏击）
      c.beginPath();
      c.arc(32, 32, 26, 0, Math.PI * 2);
      c.fillStyle = 'rgba(34, 18, 6, 0.92)';
      c.fill();
      c.lineWidth = 4;
      c.strokeStyle = '#ffb84d';
      c.stroke();
      c.strokeStyle = '#fff5dc';
      c.lineWidth = 2.6;
      c.beginPath();
      c.arc(32, 32, 11, 0, Math.PI * 2);
      c.moveTo(32, 16); c.lineTo(32, 23);
      c.moveTo(32, 41); c.lineTo(32, 48);
      c.moveTo(16, 32); c.lineTo(23, 32);
      c.moveTo(41, 32); c.lineTo(48, 32);
      c.stroke();
      c.strokeStyle = '#ff6a3d';
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(16, 48); c.lineTo(48, 16);
      c.stroke();
    } else {
      // 深海蓝暗底 + 天青发光外环 + 亮白战术盾牌 + 锚定V纹（固守阵地）
      c.beginPath();
      c.arc(32, 32, 26, 0, Math.PI * 2);
      c.fillStyle = 'rgba(8, 22, 38, 0.92)';
      c.fill();
      c.lineWidth = 4;
      c.strokeStyle = '#5ce8ff';
      c.stroke();
      c.beginPath();
      c.moveTo(32, 14);
      c.lineTo(46, 20);
      c.lineTo(44, 35);
      c.quadraticCurveTo(42, 45, 32, 51);
      c.quadraticCurveTo(22, 45, 20, 35);
      c.lineTo(18, 20);
      c.closePath();
      c.fillStyle = '#d8f8ff';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#1d78a8';
      c.stroke();
      c.beginPath();
      c.moveTo(25, 31); c.lineTo(32, 39); c.lineTo(39, 31);
      c.lineWidth = 3.2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = '#0c3554';
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._stanceBadgeTexCache.set(kind, tex);
    return tex;
  }

  // V247 友军潜行暴露（EXPOSED）纯矢量猩红雷达侦测眼共享纹理（零文字、零泄漏）
  _getExposedEyeTex() {
    if (this._exposedEyeTex) return this._exposedEyeTex;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = 'rgba(44, 8, 12, 0.94)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#ff4438';
    c.stroke();
    // 锐利雷达探测眼轮廓
    c.beginPath();
    c.moveTo(11, 32);
    c.quadraticCurveTo(32, 14, 53, 32);
    c.quadraticCurveTo(32, 50, 11, 32);
    c.closePath();
    c.fillStyle = '#fff5f2';
    c.fill();
    c.lineWidth = 2.2;
    c.strokeStyle = '#ff6a52';
    c.stroke();
    // 猩红雷达虹膜 + 亮白高光瞳仁
    c.beginPath();
    c.arc(32, 32, 8.5, 0, Math.PI * 2);
    c.fillStyle = '#ff2c24';
    c.fill();
    c.beginPath();
    c.arc(32, 32, 3.6, 0, Math.PI * 2);
    c.fillStyle = '#240507';
    c.fill();
    c.beginPath();
    c.arc(35, 29, 2.1, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._exposedEyeTex = tex;
    return tex;
  }

  flashEntity(rec, intensity, side) {
    rec.flashed = intensity > 0;
    rec.group.traverse(m => {
      if (!m.isMesh || !m.material || !m.material.emissive) return;
      if (m.userData._emi === undefined) {
        if (rec.batch) m.material = m.material.clone();
        m.userData._emi = m.material.emissive.getHex();
        m.userData._emiI = m.material.emissiveIntensity ?? 1;
      }
      if (intensity > 0) {
        m.material.emissive.setHex(side === 'iron' ? 0xd9183b : side === 'enemy' ? 0xff9877 : 0x8cdbff);
        m.material.emissiveIntensity = intensity;
      } else {
        m.material.emissive.setHex(m.userData._emi);
        m.material.emissiveIntensity = m.userData._emiI;
      }
    });
  }

  // ---------- 3D 定向弹体（带炽热火箭尾焰锥/等离子辉光晕，导弹与炮弹层次分明） ----------
  ensureHitGlowTex() {
    this.hitGlowTex ??= (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    return this.hitGlowTex;
  }

  spawnMachRing(x, y, z, yaw, colorHex = 0x52f2ff) {
    if (!this.machRings) return;
    const slot = this.machRings.pool[this.machRings.cursor++ % this.machRings.pool.length];
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.set(0, -yaw + Math.PI / 2, 0);
    slot.mesh.scale.setScalar(0.55);
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.85;
    slot.ttl = slot.max = 0.28;
    slot.mesh.visible = true;
  }

  scheduleSecondaryBooms(x, y, bw, bh) {
    this.secondaryBooms ??= [];
    const count = bw >= 3 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      this.secondaryBooms.push({
        delay: 0.12 + i * 0.14,
        x: x + (Math.random() - 0.5) * bw * 0.62,
        y: y + (Math.random() - 0.5) * bh * 0.62,
        r: 0.72 + Math.random() * 0.38,
      });
    }
  }

  syncProjectiles() {
    const list = this.world.projectiles;
    if (!this.projPool) {
      this.projPool = createProjectilePool(this.scene, this.ensureHitGlowTex(), 160);
    }
    this.projMeshMap ??= new Map();
    const live = new Set(list);
    for (const [p, m] of this.projMeshMap) {
      if (!live.has(p)) { m.visible = false; this.projMeshMap.delete(p); }
    }
    const w = this.world;
    const tileSeen = (x, y) => {
      if (hasFullVision(w)) return true;
      const tx = Math.floor(x), ty = Math.floor(y);
      return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
    };
    const used = new Set(this.projMeshMap.values());
    let pi = 0;
    const trailLive = new Set();
    for (const p of list) {
      const pVisible = hasFullVision(w) || !w.hostile(w.localSide, p.side) || tileSeen(p.x, p.y);
      if (!pVisible) {
        const existing = this.projMeshMap.get(p);
        if (existing) existing.visible = false;
        continue;
      }
      if (!this.projMeshMap.has(p)) {
        while (pi < this.projPool.length && used.has(this.projPool[pi])) pi++;
        if (pi >= this.projPool.length) break;
        used.add(this.projPool[pi]);
        this.projMeshMap.set(p, this.projPool[pi]);
      }
      const m = this.projMeshMap.get(p);
      m.visible = true;
      trailLive.add(p);
      const vfx = getWeaponVfx(p.weapon);
      const nextPos = updateProjectileVisual(
        m, p, vfx, this.animTime ?? 0, this.particles, this.trailMap.get(p), this.animDt ?? 0, this,
      );
      if (nextPos) this.trailMap.set(p, nextPos);
    }
    for (const k of this.trailMap.keys()) if (!trailLive.has(k)) this.trailMap.delete(k);
  }

  // ---------- 特效（sim fx → 粒子/光束网格/灯光/震屏） ----------
  syncFx() {
    const w = this.world;
    const frozen = this.game.paused; // 暂停 = 冻结帧：特效/粒子计时全部停住
    for (const f of w.fx) {
      // ttl 以 60 Hz 计；慢帧下多轮命中特效不能累积在同一位置。
      if (!frozen) f.ttl -= f.ttl === f.max ? Math.min(1, this.animDt * 60) : this.animDt * 60;
      const a = Math.max(0, Math.min(1, f.ttl / f.max));
      // 默认拒绝式战争迷雾过滤：除全局超武与己方特效外，所有空间特效均严守战争迷雾，彻底杜绝黑雾透视敌方开火/爆炸/造兵/埋雷
      if (!hasFullVision(w)) {
        const isGlobal = f.type === 'nukeAim' || f.type === 'nukeHit' || f.type === 'ionAim' || f.type === 'ionHit' || f.type === 'weatherShift' || (f.type === 'pulse' && f.side === 'neutral');
        const isFriendly = !!(f.side && w.allied(w.localSide, f.side));
        if (!isGlobal && !isFriendly) {
          const seen = (x, y) => {
            const tx = Math.floor(x), ty = Math.floor(y);
            return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
          };
          if (f.blink || f.type === 'ghost') {
            if (!seen(f.x1, f.y1) || !seen(f.x2, f.y2)) { f.ttl = 0; continue; }
          } else if (Number.isFinite(f.x1) && Number.isFinite(f.y1) && Number.isFinite(f.x2) && Number.isFinite(f.y2)) {
            if (!seen(f.x1, f.y1) && !seen(f.x2, f.y2)) { f.ttl = 0; continue; }
          } else if (Number.isFinite(f.x) && Number.isFinite(f.y)) {
            if (!seen(f.x, f.y)) { f.ttl = 0; continue; }
          }
        }
      }
      if (f.type === 'railbeam') {
        // 泰坦终极技「电磁贯穿炮」：超宽青白光束 + 4 道电磁加速环 + 沿线焦土爆闪
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x1, f.y1, 0.2, 2.2, 0x57ecff, 0.36);
          for (let i = 1; i <= 6; i++) {
            const k = i / 6;
            const sx = f.x1 + (f.x2 - f.x1) * k, sy = f.y1 + (f.y2 - f.y1) * k;
            if (i % 2 === 0) this.spawnScorch(sx, sy, 1.35);
            for (let j = 0; j < 6; j++) {
              const ang = Math.random() * Math.PI * 2;
              this.particles.spawn({
                x: sx, y: 0.72, z: sy,
                vx: Math.cos(ang) * (1.2 + Math.random() * 2.4), vy: 0.8 + Math.random() * 2.2, vz: Math.sin(ang) * (1.2 + Math.random() * 2.4),
                life: 0.42, size: 0.2, sizeEnd: 0.02, col0: 0xffffff, col1: 0x38e8ff, alpha: 0.96, grav: -3.5,
              });
            }
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x1, 1.8, f.y1);
            light.intensity = 28; light.distance = 22; light.visible = true; light.userData.ttl = 0.42;
          }
          this.addShake(0.62);
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          const p1 = new THREE.Vector3(f.x1, 1.18, f.y1), p2 = new THREE.Vector3(f.x2, 0.72, f.y2);
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 1, 10, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          const outer = new THREE.Mesh(
            new THREE.CylinderGeometry(0.44, 0.44, 1, 12, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          // 地面熔融等离子灼烧裂痕带（沿电磁光束在地面烧出炽热青白沟壑）
          const gp1 = new THREE.Vector3(f.x1, 0.06, f.y1), gp2 = new THREE.Vector3(f.x2, 0.06, f.y2);
          const scar = new THREE.Mesh(
            new THREE.PlaneGeometry(0.75, gp1.distanceTo(gp2)),
            new THREE.MeshBasicMaterial({ color: 0x6ef8ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          scar.position.copy(gp1).add(gp2).multiplyScalar(0.5);
          scar.rotation.x = -Math.PI / 2;
          scar.rotation.z = -Math.atan2(f.x2 - f.x1, f.y2 - f.y1);
          scar.userData.baseO = 0.72;
          this.stretchBetween(core, p1, p2);
          this.stretchBetween(outer, p1, p2);
          core.userData.baseO = 1; outer.userData.baseO = 0.65;
          g.add(core, outer, scar);
          const dir = p2.clone().sub(p1).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
          for (let i = 1; i <= 4; i++) {
            const ring = new THREE.Mesh(
              new THREE.TorusGeometry(0.45 + i * 0.12, 0.055, 8, 20),
              new THREE.MeshBasicMaterial({ color: 0x8ef8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            ring.position.lerpVectors(p1, p2, i * 0.2);
            ring.quaternion.copy(q);
            ring.userData.baseO = 0.85;
            g.add(ring);
          }
          g.traverse(o => { o.renderOrder = 9; });
          f._mesh = g;
          this.scene.add(g);
        }
        const wScale = 0.25 + a * 0.95;
        f._mesh.children[0].scale.x = f._mesh.children[0].scale.z = wScale;
        f._mesh.children[1].scale.x = f._mesh.children[1].scale.z = wScale;
        for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
      } else if (f.type === 'carpetFlame') {
        // 基洛夫「地狱毯式轰炸」持续燃烧火海残焰环
        if (!f._done) {
          f._done = true;
          this.spawnScorch(f.x, f.y, 2.3);
          this.particles.ring(f.x, f.y, 0.25, f.r || 2.1, 0xff5a18, 0.48);
        }
        if (this.animDt > 0 && Math.random() < this.animDt * 18) {
          const ang = Math.random() * Math.PI * 2, rr = Math.random() * 1.1;
          this.particles.spawn({
            x: f.x + Math.cos(ang) * rr, y: 0.2, z: f.y + Math.sin(ang) * rr,
            vx: (Math.random() - 0.5) * 0.4, vy: 1.5 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.4,
            life: 0.45, size: 0.34, sizeEnd: 0.05, col0: 0xffe080, col1: 0xd92808, alpha: 0.88,
          });
        }
      } else if (f.type === 'juggernautStart' && !f._done) {
        f._done = true;
        const r = f.r || 2.8;
        this.particles.ring(f.x, f.y, 0.25, r, 0xff4c24, 0.46);
        this.particles.ring(f.x, f.y, 0.5, r * 1.25, 0xffbe42, 0.62);
        for (let i = 0; i < 28; i++) {
          const ang = (i / 28) * Math.PI * 2;
          this.particles.spawn({
            x: f.x + Math.cos(ang) * 0.4, y: 0.4, z: f.y + Math.sin(ang) * 0.4,
            vx: Math.cos(ang) * r * 2.1, vy: 1.4 + Math.random() * 2.2, vz: Math.sin(ang) * r * 2.1,
            life: 0.42, size: 0.22, sizeEnd: 0.03, col0: 0xfff0a0, col1: 0xff3b18, alpha: 0.95, grav: -4.5,
          });
        }
        this.addShake(0.42);
      } else if (f.type === 'doctrinePulse' && !f._done) {
        // V208 六大子阵营专属战地协议 3D 双层冲击光环 + 升空能量微粒 + 闪光灯（严格贴合高地 groundY）
        f._done = true;
        const r = f.r || 5.2;
        const hex = typeof f.color === 'string' ? parseInt(f.color.replace('#', ''), 16) : (f.color || 0x6df6ff);
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        this.particles.ring(f.x, f.y, 0.35, r, hex, 0.62);
        this.particles.ring(f.x, f.y, 0.75, r * 1.24, 0xfff0a8, 0.76);
        const dLight = this.boomLights.find(l => !l.visible);
        if (dLight) {
          dLight.color.setHex(hex);
          dLight.position.set(f.x, gy + 1.8, f.y);
          dLight.intensity = 30; dLight.distance = 24; dLight.visible = true; dLight.userData.ttl = 0.52;
        }
        const motes = this.lowfx ? 14 : 28;
        for (let i = 0; i < motes; i++) {
          const ang = (i / motes) * Math.PI * 2;
          const rad = 0.5 + (i % 4) * (r * 0.22);
          this.particles.spawn({
            layer: 'spark',
            x: f.x + Math.cos(ang) * rad, y: gy + 0.3, z: f.y + Math.sin(ang) * rad,
            vx: Math.cos(ang) * 1.4, vy: 2.2 + (i % 3) * 0.9, vz: Math.sin(ang) * 1.4,
            life: 0.65, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: hex, alpha: 0.95,
          });
        }
        this.addShake(0.28);
      } else if (f.type === 'prismNova' && !f._done) {
        // PR #24 光棱指挥官大招「光棱超载新星」360° 聚焦光环 + 辉光冲击波
        f._done = true;
        const r = f.r || 4.8;
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        this.particles.ring(f.x, f.y, 0.35, r, 0x58f7ff, 0.56);
        this.particles.ring(f.x, f.y, 0.65, r * 1.18, 0xd8ff8a, 0.68);
        const pLight = this.boomLights.find(l => !l.visible);
        if (pLight) {
          pLight.color.setHex(0x72f8ff);
          pLight.position.set(f.x, gy + 1.4, f.y);
          pLight.intensity = 28; pLight.distance = 22; pLight.visible = true; pLight.userData.ttl = 0.48;
        }
        for (let i = 0; i < 36; i++) {
          const ang = (i / 36) * Math.PI * 2;
          this.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.45,
            vx: Math.cos(ang) * r * 2.2, vy: 1.6 + Math.random() * 2.4, vz: Math.sin(ang) * r * 2.2,
            life: 0.48, size: 0.26, sizeEnd: 0.03, col0: 0xffffff, col1: 0x48f2ff, alpha: 0.96, grav: -3.2,
          });
        }
        this.addShake(f.shake || 0.35);
      } else if (f.type === 'teslaStorm' && !f._done) {
        // PR #24 磁暴突击英雄大招「高压磁暴风暴」赤金高压电弧冲击波 + 天降雷火
        f._done = true;
        const r = f.r || 5.2;
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        this.particles.ring(f.x, f.y, 0.35, r, 0xff7836, 0.58);
        this.particles.ring(f.x, f.y, 0.75, r * 1.15, 0xffdf72, 0.68);
        const tLight = this.boomLights.find(l => !l.visible);
        if (tLight) {
          tLight.color.setHex(0xff8c3a);
          tLight.position.set(f.x, gy + 1.5, f.y);
          tLight.intensity = 30; tLight.distance = 24; tLight.visible = true; tLight.userData.ttl = 0.52;
        }
        for (let i = 0; i < 40; i++) {
          const ang = (i / 40) * Math.PI * 2;
          const sp = r * (1.5 + Math.random() * 1.1);
          this.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: gy + 0.65, z: f.y + Math.sin(ang) * 0.5,
            vx: Math.cos(ang) * sp, vy: 2.2 + Math.random() * 3.0, vz: Math.sin(ang) * sp,
            life: 0.46, size: 0.25, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xff5a1f, alpha: 0.98, grav: -5.5,
          });
        }
        this.addShake(f.shake || 0.4);
      } else if (f.type === 'flameJet' && !f._done) {
        // PR #25 烈焰喷火兵加压火焰喷射柱（灼热火球流 + 滚滚黑烟 + 暖色火光照明）
        f._done = true;
        const gy1 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x1, f.y1)) : 0;
        const gy2 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x2, f.y2)) : 0;
        const dx = f.x2 - f.x1, dy = f.y2 - f.y1;
        const d = Math.max(0.4, Math.hypot(dx, dy));
        const ux = dx / d, uy = dy / d;
        for (let i = 0; i < 18; i++) {
          const t = i / 17;
          const spread = 0.08 + t * 0.55;
          const px = f.x1 + dx * t + (Math.random() - 0.5) * spread;
          const pz = f.y1 + dy * t + (Math.random() - 0.5) * spread;
          const py = gy1 * (1 - t) + gy2 * t + 0.52 + t * 0.22;
          this.particles.spawn({
            layer: 'fire', x: px, y: py, z: pz,
            vx: ux * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
            vy: 0.65 + Math.random() * 0.9,
            vz: uy * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
            life: 0.26 + t * 0.20, size: 0.18 + t * 0.34, sizeEnd: 0.55 + t * 0.35,
            col0: 0xfff6b0, col1: i % 3 === 0 ? 0xff4210 : 0xff7a1a, alpha: 0.94,
          });
        }
        for (let i = 0; i < 6; i++) {
          this.particles.spawn({
            layer: 'smoke', x: f.x2 + (Math.random() - 0.5) * 0.8, y: gy2 + 0.5, z: f.y2 + (Math.random() - 0.5) * 0.8,
            vx: (Math.random() - 0.5) * 0.5, vy: 1.1 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.5,
            life: 0.62, size: 0.28, sizeEnd: 0.78, col0: 0x45352a, col1: 0x161210, alpha: 0.42,
          });
        }
        const fLight = this.boomLights.find(l => !l.visible);
        if (fLight) {
          fLight.color.setHex(0xff7222);
          fLight.position.set((f.x1 + f.x2) * 0.5, Math.max(gy1, gy2) + 1.0, (f.y1 + f.y2) * 0.5);
          fLight.intensity = 18; fLight.distance = 12; fLight.visible = true; fLight.userData.ttl = 0.26;
        }
        // V240 喷火兵命中陆地留存 5.2s 持续燃烧汽油火斑（水面自动忽略）
        if (w.tileAt(Math.floor(f.x2), Math.floor(f.y2)) !== T.WATER) {
          this.spawnBurningPatch(f.x2, f.y2, 1.35, 5.2);
        }
      } else if (f.type === 'prismLink') {
        // PR #26 红警经典「光棱充能折射」汇聚能源馈送束
        if (!f._mesh) {
          const g = new THREE.Group();
          const gy1 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x1, f.y1)) : 0;
          const gy2 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x2, f.y2)) : 0;
          const p1 = new THREE.Vector3(f.x1, gy1 + 0.78, f.y1);
          const p2 = new THREE.Vector3(f.x2, gy2 + 0.78, f.y2);
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          const halo = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 1, 6, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x62f8ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          this.stretchBetween(core, p1, p2);
          this.stretchBetween(halo, p1, p2);
          core.userData.baseO = 1; halo.userData.baseO = 0.65;
          g.add(core, halo);
          g.traverse(o => { o.renderOrder = 10; });
          f._mesh = g;
          this.scene.add(g);
          this.meshedFx.add(f);
        }
        for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
      } else if (f.type === 'superconduct' && !f._done) {
        // PR #26 元素团战连携「⚡ 超导破甲」青金碎甲冲击波 + 电弧火花
        f._done = true;
        const r = f.r || 2.2;
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        this.particles.ring(f.x, f.y, 0.25, r, 0x5cf8ff, 0.42);
        this.particles.ring(f.x, f.y, 0.45, r * 1.25, 0xffe46b, 0.52);
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2;
          this.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.35, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.35,
            vx: Math.cos(ang) * (2.6 + Math.random() * 2.0), vy: 1.8 + Math.random() * 2.2, vz: Math.sin(ang) * (2.6 + Math.random() * 2.0),
            life: 0.38, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: i % 2 ? 0x5cf8ff : 0xffdf6b, alpha: 0.96, grav: -5.0,
          });
        }
        const sLight = this.boomLights.find(l => !l.visible);
        if (sLight) {
          sLight.color.setHex(0x6cf8ff);
          sLight.position.set(f.x, gy + 1.2, f.y);
          sLight.intensity = 22; sLight.distance = 16; sLight.visible = true; sLight.userData.ttl = 0.34;
        }
        this.addShake(0.24);
      } else if (f.type === 'smokePop' && !f._done) {
        // PR #26 装甲战术烟雾弹瞬间爆发滚滚遮蔽烟幕
        f._done = true;
        const r = f.r || 3.4;
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        for (let i = 0; i < 22; i++) {
          const ang = (i / 22) * Math.PI * 2;
          const distR = 0.3 + Math.random() * (r * 0.72);
          this.particles.spawn({
            layer: 'smoke',
            x: f.x + Math.cos(ang) * distR, y: gy + 0.25 + Math.random() * 0.45, z: f.y + Math.sin(ang) * distR,
            vx: Math.cos(ang) * 0.65, vy: 0.32 + Math.random() * 0.35, vz: Math.sin(ang) * 0.65,
            life: 1.25 + Math.random() * 0.55, size: 0.65, sizeEnd: 1.45,
            col0: 0xd4eaf6, col1: 0x6f8fa4, alpha: 0.62,
          });
        }
      } else if (f.type === 'swarmBeam') {
        if (!f._mesh) {
          const colHex = f.side && w.sides[f.side]?.faction === 'enemy' ? 0xff7b36 : 0x4ef0ff;
          const g = new THREE.Group();
          const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 2.6, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? 0.5, f.y2);
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          const glow = new THREE.Mesh(
            new THREE.CylinderGeometry(0.16, 0.16, 1, 6, 1, true),
            new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          this.stretchBetween(core, p1, p2);
          this.stretchBetween(glow, p1, p2);
          core.userData.baseO = 1; glow.userData.baseO = 0.55;
          g.add(core, glow);
          g.traverse(o => { o.renderOrder = 8; });
          f._mesh = g;
          this.scene.add(g);
          this.particles.impact(f.x2, f.y2, colHex);
        }
        for (const c of f._mesh.children) c.material.opacity = (c.userData.baseO ?? 1) * a;
      } else if (f.type === 'podLand' && !f._done) {
        f._done = true;
        const r = f.r || 2.2;
        this.spawnScorch(f.x, f.y, 1.85);
        this.particles.ring(f.x, f.y, 0.2, r, 0xffa042, 0.45);
        this.particles.ring(f.x, f.y, 0.4, r * 1.35, 0xfff0c2, 0.34);
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2;
          this.particles.spawn({
            x: f.x + Math.cos(ang) * 0.35, y: 0.25, z: f.y + Math.sin(ang) * 0.35,
            vx: Math.cos(ang) * (2.4 + Math.random() * 1.8), vy: 1.5 + Math.random() * 2.0, vz: Math.sin(ang) * (2.4 + Math.random() * 1.8),
            life: 0.5, size: 0.22, sizeEnd: 0.04, col0: 0xffe49e, col1: 0xd94814, alpha: 0.9, grav: -5.4,
          });
        }
        const light = this.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, 1.2, f.y);
          light.intensity = 18; light.distance = 14; light.visible = true; light.userData.ttl = 0.28;
        }
        this.addShake(0.42);
      } else if (f.type === 'turretPop') {
        updateTurretPopFx(f, a, {
          scene: this.scene,
          particles: this.particles,
          debris: this.debris,
          groundAt: (gx, gz) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(gx, gz)) : 0),
          animDt: this.animDt,
          spawnScorch: (sx, sz, sr, hot) => this.spawnScorch(sx, sz, sr, hot),
          addShake: amt => this.addShake(amt),
        });
      } else if (f.type === 'kirovCrash') {
        // 基洛夫飞艇燃烧翻滚坠地 → 触发二次巨型地爆与灼烧弹坑
        if (!f._mesh) {
          const g = new THREE.Group();
          const hullMat = new THREE.MeshStandardMaterial({ color: 0x2c2422, roughness: 0.85, metalness: 0.35, emissive: 0xff4512, emissiveIntensity: 1.4 });
          const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.5, 10), hullMat);
          hull.rotation.z = Math.PI / 2;
          g.add(hull);
          f._mesh = g;
          this.scene.add(g);
        }
        const k = 1 - a;
        const fall = Math.min(1, k / 0.44);
        const kGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        f._mesh.visible = fall < 1;
        if (fall < 1) {
          f._mesh.position.set(f.x, kGy + 2.2 * (1 - fall * fall), f.y);
          f._mesh.rotation.z = -fall * 0.95;
          f._mesh.rotation.x += this.animDt * 3.8;
          if (this.animDt > 0 && (f._fireT = (f._fireT ?? 0) - this.animDt) <= 0) {
            f._fireT = 0.04;
            this.particles.spawn({
              x: f.x + (Math.random() - 0.5) * 0.7, y: f._mesh.position.y, z: f.y + (Math.random() - 0.5) * 0.7,
              vy: 1.4, life: 0.48, size: 0.42, sizeEnd: 0.95, col0: 0xffe490, col1: 0xb82408, alpha: 0.9,
            });
          }
        } else if (!f._crashed) {
          f._crashed = true;
          const r = f.r || 3.5;
          this.particles.explosion(f.x, f.y, r * 0.85, false);
          this.spawnScorch(f.x, f.y, 3.6);
          this.particles.ring(f.x, f.y, 0.3, r, 0xff6a24, 0.52);
          this.particles.ring(f.x, f.y, 0.5, r * 1.35, 0xffd270, 0.72);
          for (let i = 0; i < 34; i++) {
            const ang = Math.random() * Math.PI * 2;
            this.particles.spawn({
              x: f.x, y: kGy + 0.4, z: f.y,
              vx: Math.cos(ang) * (2.2 + Math.random() * 4.2), vy: 2.6 + Math.random() * 4.2, vz: Math.sin(ang) * (2.2 + Math.random() * 4.2),
              life: 0.85, size: 0.28, sizeEnd: 0.05, col0: 0xfff0a8, col1: 0xd9260a, alpha: 0.95, grav: -6.5,
            });
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, kGy + 2.4, f.y);
            light.intensity = 34; light.distance = 26; light.visible = true; light.userData.ttl = 0.58;
          }
          this.addShake(0.88);
          this.triggerShockwaveAt(f.x, kGy + 0.9, f.y, 1.1, 0.05);
        }
      } else if (f.type === 'airCrash') {
        // V219: 战机/炮艇/航母击落螺旋着火坠毁演出（坠海溅冲天水柱，坠陆炸焦土弹坑，共享几何体零泄漏）
        if (!f._mesh) {
          if (!this._airCrashGeo) {
            const geo = new THREE.BoxGeometry(1.15, 0.24, 0.56);
            geo.userData.shared = true;
            this._airCrashGeo = geo;
          }
          const g = new THREE.Group();
          const sc = f.heavy ? 1.55 : 0.92;
          const hull = new THREE.Mesh(
            this._airCrashGeo,
            new THREE.MeshStandardMaterial({ color: 0x2a2422, roughness: 0.82, metalness: 0.42, emissive: 0xff4e16, emissiveIntensity: 1.5 }),
          );
          hull.scale.setScalar(sc);
          g.add(hull);
          g.rotation.y = -(f.dir || 0);
          f._mesh = g;
          this.scene.add(g);
        }
        const k = 1 - a;
        const fall = Math.min(1, k / 0.52);
        const drift = f.heavy ? 1.85 : 2.95;
        const cx = f.x + Math.cos(f.dir || 0) * fall * drift;
        const cy = f.y + Math.sin(f.dir || 0) * fall * drift;
        const cGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(cx, cy)) : 0;
        const startAlt = Math.max(1.4, f.alt || 2.2);
        f._mesh.visible = fall < 1;
        if (fall < 1) {
          f._mesh.position.set(cx, cGy + startAlt * (1 - fall * fall), cy);
          f._mesh.rotation.x += this.animDt * (f.heavy ? 3.2 : 6.4);
          f._mesh.rotation.z = -fall * 1.15;
          if (this.animDt > 0 && (f._fireT = (f._fireT ?? 0) - this.animDt) <= 0) {
            f._fireT = 0.045;
            this.particles.spawn({
              layer: 'smoke', x: cx, y: f._mesh.position.y, z: cy,
              vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4,
              life: 0.65, size: f.heavy ? 0.36 : 0.24, sizeEnd: f.heavy ? 0.95 : 0.62,
              col0: 0x3b3532, col1: 0x161413, alpha: 0.68,
            });
            this.particles.spawn({
              layer: 'spark', x: cx, y: f._mesh.position.y, z: cy,
              vx: (Math.random() - 0.5) * 1.4, vy: 1.1, vz: (Math.random() - 0.5) * 1.4,
              life: 0.34, size: 0.16, sizeEnd: 0.03, col0: 0xffe490, col1: 0xff4c12, alpha: 0.94, grav: -6.5,
            });
          }
        } else if (!f._crashed) {
          f._crashed = true;
          const onWater = w.inBounds?.(Math.floor(cx), Math.floor(cy)) && w.tileAt(Math.floor(cx), Math.floor(cy)) === T.WATER;
          if (onWater) {
            this.particles.ring(cx, cy, 0.25, f.heavy ? 3.4 : 2.1, 0xbef4ff, 0.48);
            this.particles.ring(cx, cy, 0.45, f.heavy ? 4.8 : 3.0, 0x62d6ff, 0.64);
            for (let i = 0; i < (f.heavy ? 16 : 10); i++) {
              const ang = (i / (f.heavy ? 16 : 10)) * Math.PI * 2;
              this.particles.spawn({
                layer: 'spark', x: cx + Math.cos(ang) * 0.35, y: 0.14, z: cy + Math.sin(ang) * 0.35,
                vx: Math.cos(ang) * 1.2, vy: 3.8 + Math.random() * 2.4, vz: Math.sin(ang) * 1.2,
                life: 0.58, size: 0.26, sizeEnd: 0.68, col0: 0xf2fdff, col1: 0x4cc9f0, alpha: 0.85, grav: -9.8,
              });
            }
          } else {
            this.particles.explosion(cx, cy, f.heavy ? 1.85 : 1.05, false);
            this.spawnScorch(cx, cy, f.heavy ? 2.4 : 1.45);
            this.particles.ring(cx, cy, 0.25, f.heavy ? 2.8 : 1.75, 0xff7a2e, 0.45);
          }
          this.addShake(f.heavy ? 0.55 : 0.26);
        }
      } else if (f.type === 'ionAim') {
        // 蓝军超武「天基离子炮」：8 束天顶激光螺旋向中心汇聚 + 双层全息锁定环
        if (!f._mesh) {
          const g = new THREE.Group();
          const rays = [];
          for (let i = 0; i < 8; i++) {
            const ray = new THREE.Mesh(
              new THREE.CylinderGeometry(0.11, 0.18, 32, 8, 1, true),
              new THREE.MeshBasicMaterial({ color: 0x58f0ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
            );
            ray.position.y = 16;
            ray.renderOrder = 8;
            g.add(ray);
            rays.push(ray);
          }
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(3.7, 4.2, 48),
            new THREE.MeshBasicMaterial({ color: 0x62f2ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; ring.renderOrder = 7;
          const inner = new THREE.Mesh(
            new THREE.RingGeometry(1.4, 1.7, 36),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          inner.rotation.x = -Math.PI / 2; inner.position.y = 0.11; inner.renderOrder = 7;
          g.add(ring, inner);
          g.position.set(f.x, 0, f.y);
          f._mesh = g; f._rays = rays; f._ring = ring; f._inner = inner;
          this.scene.add(g);
        }
        const k = 1 - a;
        const rad = Math.max(0.22, (1 - k * k) * 4.8);
        const spin = k * Math.PI * 3.2;
        for (let i = 0; i < f._rays.length; i++) {
          const ang = spin + (i / f._rays.length) * Math.PI * 2;
          f._rays[i].position.set(Math.cos(ang) * rad, 16, Math.sin(ang) * rad);
          f._rays[i].material.opacity = 0.35 + k * 0.65;
        }
        f._ring.scale.setScalar(1 - k * 0.25);
        f._inner.scale.setScalar(0.4 + (1 - k) * 1.4);
      } else if (f.type === 'ionHit') {
        // 蓝军超武「天基离子炮」引爆：巨型贯天离子光柱 + 等离子穹顶 + 三重爆散环
        if (!f._done) {
          f._done = true;
          const r = f.r || 4.2;
          this.spawnScorch(f.x, f.y, 4.0);
          this.spawnSuperAftermath('ion', f.x, f.y, r);
          this.particles.ring(f.x, f.y, 0.3, r, 0x57ecff, 0.55);
          this.particles.ring(f.x, f.y, 0.6, r * 1.45, 0xffffff, 0.42);
          this.particles.ring(f.x, f.y, 0.4, r * 1.7, 0x2299ff, 0.78);
          for (let i = 0; i < 54; i++) {
            const ang = (i / 54) * Math.PI * 2 + Math.random() * 0.1;
            const spd = r * (1.2 + Math.random() * 1.8);
            this.particles.spawn({
              x: f.x + Math.cos(ang) * 0.5, y: 0.45 + Math.random() * 0.6, z: f.y + Math.sin(ang) * 0.5,
              vx: Math.cos(ang) * spd, vy: 2.2 + Math.random() * 4.6, vz: Math.sin(ang) * spd,
              life: 0.65 + Math.random() * 0.35, size: 0.28, sizeEnd: 0.03,
              col0: 0xffffff, col1: i % 2 ? 0x38e8ff : 0x2478ff, alpha: 0.98, grav: -4.2,
            });
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, 3.0, f.y);
            light.intensity = 40; light.distance = 34; light.visible = true; light.userData.ttl = 0.75;
          }
          this.addShake(1.0);
          this.triggerShockwaveAt(f.x, 1.2, f.y, 1.25, 0.055);
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          const ionMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
            uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 } },
            vertexShader: /* glsl */`
              varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
              void main() {
                vUv = uv;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
              }
            `,
            fragmentShader: /* glsl */`
              uniform float uTime; uniform float uAlpha;
              varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
              void main() {
                float ndv = abs(dot(normalize(vNormal), normalize(vView)));
                float helixA = pow(0.5 + 0.5 * sin(vUv.x * 37.699 + vUv.y * 24.0 - uTime * 14.0), 2.4);
                float helixB = pow(0.5 + 0.5 * sin(vUv.x * 25.133 - vUv.y * 18.0 - uTime * 10.5), 2.8);
                float bands = 0.72 + 0.28 * sin(vUv.y * 42.0 - uTime * 22.0);
                float edgeRim = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.8) * 0.65;
                float core = pow(ndv, 1.15) * 0.68 + helixA * 0.48 + helixB * 0.34 + edgeRim;
                vec3 deep = vec3(0.06, 0.44, 0.98);
                vec3 cyan = vec3(0.28, 0.88, 1.0);
                vec3 bright = vec3(0.84, 0.99, 1.0);
                vec3 col = mix(deep, cyan, smoothstep(0.18, 0.65, core * bands));
                col = mix(col, bright, smoothstep(0.76, 1.18, core));
                float fadeEdge = smoothstep(0.03, 0.32, ndv);
                gl_FragColor = vec4(col * 1.18, clamp(core * fadeEdge * uAlpha, 0.0, 0.92));
              }
            `,
          });
          const outer = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 2.25, 34, 36, 1, true), ionMat);
          outer.position.y = 17;
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.36, 0.66, 34, 24, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
          );
          core.position.y = 17;
          // V59 菲涅尔等离子能量穹顶 Shader：透明内芯 + 电弧青蓝亮缘 + 柔和贴地衰减，彻底消除生硬塑料半圆切边
          const domeMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending, fog: false,
            uniforms: { uTime: { value: 0 }, uAlpha: { value: 0.85 } },
            vertexShader: /* glsl */`
              varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal;
              void main() {
                vLocal = position;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
              }
            `,
            fragmentShader: /* glsl */`
              uniform float uTime; uniform float uAlpha;
              varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal;
              void main() {
                float ndv = clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0);
                float fresnel = pow(1.0 - ndv, 2.15);
                float ripple = 0.72 + 0.28 * sin(length(vLocal.xz) * 7.5 - uTime * 16.0);
                float groundFade = smoothstep(0.0, 0.42, vLocal.y);
                vec3 col = mix(vec3(0.08, 0.62, 1.0), vec3(0.75, 0.98, 1.0), fresnel);
                float alpha = (fresnel * 0.88 + 0.10 * ripple) * groundFade * uAlpha;
                gl_FragColor = vec4(col * 1.15, clamp(alpha, 0.0, 0.82));
              }
            `,
          });
          const dome = new THREE.Mesh(new THREE.SphereGeometry(2.85, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.50), domeMat);
          g.add(outer, core, dome);
          g.traverse(o => { o.renderOrder = 9; });
          g.position.set(f.x, 0.06, f.y);
          f._mesh = g;
          f._ionMat = ionMat;
          f._domeMat = domeMat;
          this.scene.add(g);
        }
        const s = 0.35 + a * 0.95;
        f._mesh.children[0].scale.set(s, 1, s);
        f._mesh.children[1].scale.set(s, 1, s);
        f._mesh.children[2].scale.setScalar(1 + (1 - a) * 1.15);
        f._ionMat.uniforms.uTime.value = this.animTime + (1 - a) * 2.0;
        f._ionMat.uniforms.uAlpha.value = a * 0.92;
        f._mesh.children[1].material.opacity = a * 0.92;
        f._domeMat.uniforms.uTime.value = this.animTime + (1 - a) * 2.0;
        f._domeMat.uniforms.uAlpha.value = a * a * 0.86;
      } else if (f.type === 'nukeAim') {
        // 红军超武「战术核导弹」：真实 3D 红色核弹头自天顶呼啸垂直俯冲 + 红色核警示圈
        if (!f._mesh) {
          const g = new THREE.Group();
          const missile = new THREE.Group();
          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.24, 0.28, 2.3, 12),
            new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.35, metalness: 0.65 }),
          );
          const warhead = new THREE.Mesh(
            new THREE.ConeGeometry(0.24, 0.85, 12),
            new THREE.MeshStandardMaterial({ color: 0xd9261c, roughness: 0.3, metalness: 0.4, emissive: 0xff3b18, emissiveIntensity: 0.9 }),
          );
          warhead.rotation.x = Math.PI;
          warhead.position.y = -1.55;
          const plume = new THREE.Mesh(
            new THREE.ConeGeometry(0.32, 3.4, 10, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
          );
          plume.position.y = 2.8;
          missile.add(body, warhead, plume);
          for (let i = 0; i < 4; i++) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.42), new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.5 }));
            fin.rotation.y = (i / 4) * Math.PI * 2;
            fin.position.set(Math.sin(fin.rotation.y) * 0.32, 0.85, Math.cos(fin.rotation.y) * 0.32);
            missile.add(fin);
          }
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(4.0, 4.5, 48),
            new THREE.MeshBasicMaterial({ color: 0xff4234, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; ring.renderOrder = 7;
          const cross = new THREE.Mesh(
            new THREE.RingGeometry(1.4, 1.75, 6),
            new THREE.MeshBasicMaterial({ color: 0xffd24d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          cross.rotation.x = -Math.PI / 2; cross.position.y = 0.11; cross.renderOrder = 7;
          g.add(missile, ring, cross);
          g.position.set(f.x, 0, f.y);
          f._mesh = g; f._missile = missile; f._ring = ring; f._cross = cross;
          this.scene.add(g);
        }
        const k = 1 - a;
        f._missile.position.y = Math.max(0.8, 34 * (1 - k * k));
        f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 8) * 0.05);
        f._cross.rotation.z = k * 5;
        if (this.animDt > 0 && (f._trailT = (f._trailT ?? 0) - this.animDt) <= 0) {
          f._trailT = 0.035;
          this.particles.spawn({
            layer: 'smoke', x: f.x, y: f._missile.position.y + 1.8, z: f.y,
            vy: 1.2, life: 0.65, size: 0.38, sizeEnd: 1.15, col0: 0xffc864, col1: 0x3a322e, alpha: 0.65,
          });
        }
      } else if (f.type === 'nukeHit') {
        // 红军超武「战术核导弹」引爆：真 3D 升腾炽热蘑菇云（火柱 + 威尔逊冷凝环 + 多瓣火球云盖）
        if (!f._done) {
          f._done = true;
          const r = f.r || 4.8;
          this.spawnScorch(f.x, f.y, 4.6);
          this.spawnSuperAftermath('nuke', f.x, f.y, r);
          this.particles.ring(f.x, f.y, 0.3, r, 0xffffff, 0.45);
          this.particles.ring(f.x, f.y, 0.5, r * 1.45, 0xff7824, 0.72);
          this.particles.ring(f.x, f.y, 0.4, r * 1.8, 0x62ff70, 0.92);
          for (let i = 0; i < 64; i++) {
            const ang = (i / 64) * Math.PI * 2 + Math.random() * 0.12;
            const spd = r * (1.1 + Math.random() * 1.9);
            this.particles.spawn({
              x: f.x + Math.cos(ang) * 0.6, y: 0.5 + Math.random() * 0.8, z: f.y + Math.sin(ang) * 0.6,
              vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 5.2, vz: Math.sin(ang) * spd,
              life: 0.9 + Math.random() * 0.55, size: 0.38, sizeEnd: 0.08,
              col0: 0xfff8d0, col1: i % 4 === 0 ? 0x68ff74 : 0xff4214, alpha: 0.96, grav: -4.8,
            });
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, 3.8, f.y);
            light.intensity = 46; light.distance = 38; light.visible = true; light.userData.ttl = 1.05;
          }
          this.addShake(1.0);
          this.triggerShockwaveAt(f.x, 1.5, f.y, 1.35, 0.06);
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          // V59 电影级无缝 3D 体积湍流核爆蘑菇云 Shader：FrontSide 消除纵缝重影 + 纯 3D 坐标采样绝无 UV 接缝 + 焦黑火山烟云包覆熔岩红金裂纹（杜绝死白过曝）
          const nukeShader = (isCap) => new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.FrontSide, fog: false,
            uniforms: { uTime: { value: 0 }, uProg: { value: 0 }, uAlpha: { value: 1 }, uCap: { value: isCap ? 1.0 : 0.0 } },
            vertexShader: /* glsl */`
              uniform float uTime; uniform float uCap;
              varying vec3 vPos; varying vec3 vNormal; varying vec3 vView; varying float vHeight;
              void main() {
                vec3 p = position;
                float roll = sin(p.x * 2.6 + uTime * 2.4) * cos(p.z * 2.6 - uTime * 2.1) * sin(p.y * 2.2 - uTime * 2.8);
                float disp = (0.12 + uCap * 0.16) * roll;
                p += normal * disp;
                vPos = p;
                vHeight = clamp(uCap > 0.5 ? (p.y + 0.85) / 2.65 : p.y, 0.0, 1.0);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                vView = -mv.xyz;
                vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
              }
            `,
            fragmentShader: /* glsl */`
              uniform float uTime; uniform float uProg; uniform float uAlpha; uniform float uCap;
              varying vec3 vPos; varying vec3 vNormal; varying vec3 vView; varying float vHeight;

              float hash3(vec3 p) {
                p = fract(p * 0.3183099 + 0.1);
                p *= 17.0;
                return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
              }
              float noise3(vec3 x) {
                vec3 i = floor(x), f = fract(x);
                f = f * f * (3.0 - 2.0 * f);
                return mix(
                  mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
                      mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                  mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                      mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
              }
              float fbm(vec3 p) {
                float v = 0.0, amp = 0.52;
                for (int i = 0; i < 4; i++) {
                  v += amp * noise3(p);
                  p = p * 2.02 + vec3(0.0, -uTime * 0.42, 0.0);
                  amp *= 0.5;
                }
                return v;
              }

              void main() {
                vec3 n = normalize(vNormal);
                vec3 v = normalize(vView);
                float ndv = clamp(dot(n, v), 0.0, 1.0);
                // 纯 3D 坐标 fbm（彻底告别 UV 接缝竖线）+ 自下而上翻涌冷却梯度
                float turb = fbm(vPos * (uCap > 0.5 ? 0.92 : 1.32) + vec3(0.0, -uTime * 1.25, 0.0));
                float ridge = fbm(vPos * 1.85 + vec3(turb * 1.2, -uTime * 0.7, turb * 1.2));
                float cool = smoothstep(0.12, 0.85, uProg);
                float baseHeat = (1.0 - vHeight) * 0.36 + (1.0 - ndv) * 0.08;
                float heat = clamp(turb * 0.95 + ridge * 0.42 + baseHeat - cool * 0.46 - (uCap * vHeight * 0.24), 0.0, 1.0);
                // 火山焦烟暗脊 → 深红余烬 → 熔金烈焰 → 核芯白炽（保留饱和色阶，绝不死白成块）
                vec3 soot = vec3(0.11, 0.08, 0.08);
                vec3 ember = vec3(0.76, 0.20, 0.04);
                vec3 magma = vec3(0.98, 0.52, 0.10);
                vec3 coreGold = vec3(1.0, 0.88, 0.58);
                vec3 col = mix(soot, ember, smoothstep(0.24, 0.50, heat));
                col = mix(col, magma, smoothstep(0.50, 0.74, heat));
                col = mix(col, coreGold, smoothstep(0.76, 0.96, heat));
                // 顶部暗烟轮廓自阴影，显著增强立体翻卷感
                col *= (0.72 + 0.28 * ndv);
                float edgeSoft = smoothstep(0.06, 0.48, ndv);
                float alpha = clamp(edgeSoft * (0.78 + turb * 0.28) * uAlpha, 0.0, 0.94);
                gl_FragColor = vec4(col * (0.98 + (1.0 - cool) * 0.14), alpha);
              }
            `,
          });

          // 36 段车削曲面蘑菇云柱（下宽中细上喇叭口展开，自然过渡云盖）
          const stemPts = [
            [2.05, 0.0], [1.52, 0.14], [1.05, 0.32], [0.82, 0.56],
            [0.88, 0.78], [1.28, 0.94], [1.75, 1.04],
          ].map(([r, y]) => new THREE.Vector2(r, y));
          const stemMat = nukeShader(false);
          const stem = new THREE.Mesh(new THREE.LatheGeometry(stemPts, 36), stemMat);

          // 40 段连续曲面翻卷蘑菇云盖（底部内卷、腰部厚重外翻、顶部饱满穹顶）
          const capPts = [
            [0.65, -0.78], [1.95, -0.82], [3.15, -0.52], [3.55, 0.08],
            [3.25, 0.76], [2.42, 1.34], [1.28, 1.66], [0.02, 1.76],
          ].map(([r, y]) => new THREE.Vector2(r, y));
          const capMat = nukeShader(true);
          const cap = new THREE.Mesh(new THREE.LatheGeometry(capPts, 40), capMat);

          // V59 柔边威尔逊水汽冷凝云环 Shader（中心半透柔雾、边缘自然消散，不再是硬边白塑胶圈）
          const makeMistRingMat = (opacity) => new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.FrontSide, fog: false,
            uniforms: { uAlpha: { value: opacity } },
            vertexShader: /* glsl */`
              varying vec3 vNormal; varying vec3 vView;
              void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
              }
            `,
            fragmentShader: /* glsl */`
              uniform float uAlpha;
              varying vec3 vNormal; varying vec3 vView;
              void main() {
                float ndv = clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0);
                float soft = pow(ndv, 1.65);
                gl_FragColor = vec4(vec3(0.98, 0.88, 0.74), soft * uAlpha);
              }
            `,
          });
          const collarMat = makeMistRingMat(0.42);
          const collar = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.30, 14, 40), collarMat);
          collar.rotation.x = Math.PI / 2;
          const collar2Mat = makeMistRingMat(0.30);
          const collar2 = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.24, 12, 40), collar2Mat);
          collar2.rotation.x = Math.PI / 2;

          // V59 径向柔和衰减地面核闪光盘（替代硬边灰白半圆球，无缝融入焦土冲击波）
          const baseFlashMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
            uniforms: { uAlpha: { value: 0.78 } },
            vertexShader: /* glsl */`
              varying vec2 vUv;
              void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
            `,
            fragmentShader: /* glsl */`
              uniform float uAlpha;
              varying vec2 vUv;
              void main() {
                float d = length(vUv * 2.0 - 1.0);
                float fall = pow(clamp(1.0 - d, 0.0, 1.0), 2.4);
                vec3 col = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.92, 0.65), fall);
                gl_FragColor = vec4(col, fall * uAlpha);
              }
            `,
          });
          const baseFlash = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 8.6), baseFlashMat);
          baseFlash.rotation.x = -Math.PI / 2;
          baseFlash.position.y = 0.08;
          g.add(stem, cap, collar, collar2, baseFlash);
          g.traverse(o => { o.renderOrder = 9; });
          g.position.set(f.x, 0.08, f.y);
          f._mesh = g;
          f._nuke = { stem, stemMat, cap, capMat, collar, collarMat, collar2, collar2Mat, baseFlash, baseFlashMat };
          this.scene.add(g);
        }
        const k = 1 - a;
        const rise = 1 - Math.pow(1 - Math.min(1, k * 1.45), 2.2);
        const fade = k < 0.62 ? 1 : Math.max(0, (1 - k) / 0.38);
        const h = 1.5 + rise * 6.2;
        const { stem, stemMat, cap, capMat, collar, collarMat, collar2, collar2Mat, baseFlash, baseFlashMat } = f._nuke;
        const tVal = this.animTime + k * 2.5;
        stem.scale.set(0.75 + rise * 0.42, h, 0.75 + rise * 0.42);
        stemMat.uniforms.uTime.value = tVal;
        stemMat.uniforms.uProg.value = k;
        stemMat.uniforms.uAlpha.value = fade * 0.94;
        cap.position.y = h + 0.15;
        cap.rotation.y = k * 0.7;
        cap.scale.setScalar(0.42 + rise * 0.78);
        capMat.uniforms.uTime.value = tVal;
        capMat.uniforms.uProg.value = k;
        capMat.uniforms.uAlpha.value = fade;
        collar.position.y = h * 0.54;
        collar.scale.setScalar(0.5 + rise * 1.02);
        collarMat.uniforms.uAlpha.value = fade * 0.46;
        collar2.position.y = h * 0.82;
        collar2.scale.setScalar(0.45 + rise * 0.95);
        collar2Mat.uniforms.uAlpha.value = fade * 0.32;
        baseFlash.scale.setScalar(0.85 + k * 1.35);
        baseFlashMat.uniforms.uAlpha.value = Math.max(0, 1 - k * 2.1) * 0.78;
      } else if (f.type === 'shieldHit' && !f._done) {
        f._done = true;
        this.particles.ring(f.x, f.y, 0.25, f.r || 1.0, 0x57ecff, 0.28);
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
          this.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: 0.85, z: f.y + Math.sin(ang) * 0.45,
            vx: Math.cos(ang) * 2.8, vy: 1.0 + Math.random() * 1.6, vz: Math.sin(ang) * 2.8,
            life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xffffff, col1: 0x4ef0ff, alpha: 0.96,
          });
        }
      } else if (f.type === 'scan' && !f._done) {
        f._done = true;
        this.particles.ring(f.x, f.y, 0.6, f.r || 10, 0x59e9ff, 0.85);
        this.particles.ring(f.x, f.y, 0.2, (f.r || 10) * 0.55, 0xa8f6ff, 0.55);
      } else if (f.type === 'emp') {
        const r = f.r || 4.5;
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.3, r, 0x67f0ff, 0.48);
          this.particles.ring(f.x, f.y, 0.15, r * 1.18, 0xffffff, 0.36);
          for (let i = 0; i < 28; i++) {
            const ang = (i / 28) * Math.PI * 2;
            this.particles.spawn({
              layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: 0.4, z: f.y + Math.sin(ang) * 0.5,
              vx: Math.cos(ang) * r * 1.9, vy: 1.0 + Math.random() * 1.8, vz: Math.sin(ang) * r * 1.9,
              life: 0.42, size: 0.20, sizeEnd: 0.02, col0: 0xffffff, col1: 0x45d2ff, alpha: 0.96,
            });
          }
          this.addShake(0.36);
        }
        if (!f._mesh) {
          f._mesh = buildEmpDomeAndTendrils(this, f.x, f.y, r);
          this.scene.add(f._mesh);
        }
        const k = 1 - a;
        for (const c of f._mesh.children) {
          if (c.userData.isDome) {
            c.scale.setScalar(0.35 + k * r * 0.96);
            if (c.userData.domeMat) {
              c.userData.domeMat.uniforms.uAlpha.value = a;
              c.userData.domeMat.uniforms.uPhase.value = k * 2.4;
            }
          } else if (c.material) {
            c.material.opacity = (c.userData.baseO ?? 0.8) * a;
          }
        }
      } else if (f.type === 'airstrikeJet') {
        // PR #34 盟军 F4 双机超音速精导空袭：后掠隐身三角翼双机编队 + 玻璃座舱 + 双加力尾焰 + 镂空激光导引轨道
        if (!f._mesh) {
          const g = new THREE.Group();
          const bodyMat = new THREE.MeshStandardMaterial({ color: 0x264d75, roughness: 0.28, metalness: 0.78 });
          const wingMat = new THREE.MeshStandardMaterial({ color: 0x4b6e91, roughness: 0.34, metalness: 0.72 });
          const canopyMat = new THREE.MeshStandardMaterial({ color: 0x8ef8ff, roughness: 0.14, metalness: 0.4, emissive: new THREE.Color(0x2ea8cc), emissiveIntensity: 0.9 });
          const glowMat = new THREE.MeshBasicMaterial({ color: 0x7efaff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
          const wingShape = new THREE.Shape();
          wingShape.moveTo(0.42, 0);
          wingShape.lineTo(-0.32, 0.95);
          wingShape.lineTo(-0.56, 0.88);
          wingShape.lineTo(-0.46, 0.18);
          wingShape.lineTo(-0.46, -0.18);
          wingShape.lineTo(-0.56, -0.88);
          wingShape.lineTo(-0.32, -0.95);
          wingShape.closePath();
          const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.045, bevelEnabled: false });
          wingGeo.rotateX(Math.PI / 2);
          const makeJet = (ox, oz) => {
            const j = new THREE.Group();
            const fuse = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.55, 8), bodyMat);
            fuse.rotation.z = -Math.PI / 2;
            const wing = new THREE.Mesh(wingGeo, wingMat);
            wing.position.set(-0.08, 0.02, 0);
            const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), canopyMat);
            canopy.scale.set(2.1, 0.7, 0.82);
            canopy.position.set(0.24, 0.09, 0);
            for (const s of [-1, 1]) {
              const fin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.035), wingMat);
              fin.position.set(-0.54, 0.15, s * 0.22);
              fin.rotation.x = s * 0.36;
              const burner = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.72, 6), glowMat);
              burner.rotation.z = Math.PI / 2;
              burner.position.set(-1.02, 0, s * 0.10);
              j.add(fin, burner);
            }
            j.add(fuse, wing, canopy);
            j.position.set(ox, 0, oz);
            return j;
          };
          const formation = new THREE.Group();
          formation.add(makeJet(0.45, -1.05), makeJet(-0.55, 1.05));
          formation.rotation.y = -(f.dir || -0.55);
          formation.rotation.x = 0.09;
          // 镂空双导轨 + 4 枚精导十字落点准星（告别纯色蓝条，呈现高精军事激光制导感）
          const strip = new THREE.Group();
          const railMat = new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
          for (const rz of [-0.62, 0.62]) {
            const rail = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 0.08), railMat);
            rail.rotation.x = -Math.PI / 2;
            rail.position.set(0, 0, rz);
            rail.renderOrder = 6;
            strip.add(rail);
          }
          for (let i = 0; i < 4; i++) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.48, 20), railMat);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set((i - 1.5) * 1.7, 0, 0);
            ring.renderOrder = 6;
            strip.add(ring);
          }
          strip.position.set(f.x, 0.075, f.y);
          strip.rotation.y = -(f.dir || -0.55);
          g.add(formation, strip);
          f._mesh = g;
          f._jets = formation;
          f._stripMat = railMat;
          this.scene.add(g);
        }
        const k = 1 - a; // 0 -> 1
        const dir = f.dir || -0.55;
        const travel = (k - 0.5) * 32;
        const jx = f.x + Math.cos(dir) * travel;
        const jz = f.y + Math.sin(dir) * travel;
        const jy = 5.4 + Math.abs(k - 0.5) * 3.8;
        f._jets.position.set(jx, jy, jz);
        if (f._stripMat) f._stripMat.opacity = Math.sin(k * Math.PI) * 0.68;
        if (this.animDt > 0 && (f._trailT = (f._trailT ?? 0) - this.animDt) <= 0) {
          f._trailT = 0.035;
          for (const oz of [-0.95, 0.95]) {
            const wx = jx - Math.sin(dir) * oz, wz = jz + Math.cos(dir) * oz;
            this.particles?.spawn?.({
              layer: 'smoke', x: wx, y: jy, z: wz,
              vx: 0, vy: -0.05, vz: 0, life: 0.65, size: 0.16, sizeEnd: 0.42,
              col0: 0xdff8ff, col1: 0x82b4cc, alpha: 0.44,
            });
          }
        }
      } else if (f.type === 'barrageFlare') {
        // PR #34 红军 F4 喀秋莎饱和炮击：地面猩红发烟信号弹 + 4.6 格覆盖警示圈 + 高空坠落火雨尾迹
        if (!f._mesh) {
          const g = new THREE.Group();
          const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry((f.r || 4.6) - 0.16, f.r || 4.6, 48),
            new THREE.MeshBasicMaterial({ color: 0xff6238, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(f.x, gy + 0.08, f.y);
          ring.renderOrder = 6;
          g.add(ring);
          f._mesh = g;
          f._ring = ring;
          this.scene.add(g);
        }
        f._ring.material.opacity = a * (0.55 + 0.25 * Math.sin(this.animTime * 16));
        if (this.animDt > 0 && (f._flareT = (f._flareT ?? 0) - this.animDt) <= 0) {
          f._flareT = 0.08;
          const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          this.particles?.spawn?.({
            layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.4, y: gy + 0.2, z: f.y + (Math.random() - 0.5) * 0.4,
            vx: 0.3, vy: 1.6, vz: 0.15, life: 0.75, size: 0.24, sizeEnd: 0.85,
            col0: 0xff5a38, col1: 0x421c16, alpha: 0.58,
          });
        }
      } else if (f.type === 'paradrop' && !f._done) {
        f._done = true;
        this.particles.ring(f.x, f.y, 0.3, f.r || 2.6, 0xff9a4d, 0.6);
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          this.particles.spawn({
            layer: 'smoke', x: f.x + Math.cos(ang) * 0.6, y: 0.25, z: f.y + Math.sin(ang) * 0.6,
            vx: Math.cos(ang) * 0.8, vy: 0.9, vz: Math.sin(ang) * 0.8,
            life: 0.7, size: 0.22, sizeEnd: 0.65, col0: 0xffb36b, col1: 0x4a3426, alpha: 0.38, grav: -0.3,
          });
        }
      } else if (f.type === 'ironCurtain' && !f._done) {
        f._done = true;
        const r = f.r || 4.2;
        this.particles.ring(f.x, f.y, 0.4, r, 0xff3b5c, 0.5);
        this.particles.ring(f.x, f.y, 0.15, r * 0.72, 0xff98aa, 0.35);
      } else if (f.type === 'crateDrop') {
        // V248 战略空投补给箱 3D 战术降落伞缓降着陆演出（共享单位几何体，风摆降落 + 地面着陆标靶环 + 着陆金环尘浪 + 伞衣倾倒淡出）
        const cgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        if (!f._mesh) {
          const pGeos = this._getParachuteGeos();
          const root = new THREE.Group();
          const rig = new THREE.Group();
          const canopyMat = new THREE.MeshStandardMaterial({
            color: 0xf4cc5a, emissive: 0x70490c, emissiveIntensity: 0.44,
            roughness: 0.62, metalness: 0.08, transparent: true, opacity: 0.96, side: THREE.DoubleSide,
          });
          const canopy = new THREE.Mesh(pGeos.canopy, canopyMat);
          canopy.position.y = 2.05;
          canopy.renderOrder = 10;
          const rimMat = new THREE.MeshStandardMaterial({
            color: 0x3b4826, roughness: 0.75, metalness: 0.15, transparent: true, opacity: 0.96, side: THREE.DoubleSide,
          });
          const rim = new THREE.Mesh(pGeos.rim, rimMat);
          rim.rotation.x = Math.PI / 2;
          rim.position.y = 1.9;
          const cordMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc, transparent: true, opacity: 0.9 });
          for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const cord = new THREE.Mesh(pGeos.cord, cordMat);
            cord.position.set(Math.cos(ang) * 0.44, 1.28, Math.sin(ang) * 0.44);
            cord.rotation.z = -Math.cos(ang) * 0.38;
            cord.rotation.x = Math.sin(ang) * 0.38;
            rig.add(cord);
          }
          const crateMat = new THREE.MeshStandardMaterial({
            color: 0xffd24a, emissive: 0x8a580e, emissiveIntensity: 0.62,
            roughness: 0.38, metalness: 0.48, transparent: true, opacity: 0.98,
          });
          const box = new THREE.Mesh(pGeos.crate, crateMat);
          box.position.y = 0.26;
          rig.add(canopy, rim, box);
          const lzMat = new THREE.MeshBasicMaterial({
            color: 0xffd858, transparent: true, opacity: 0.72,
            side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const lzRing = new THREE.Mesh(pGeos.lzRing, lzMat);
          lzRing.rotation.x = -Math.PI / 2;
          lzRing.position.y = 0.08;
          lzRing.renderOrder = 7;
          root.add(rig, lzRing);
          root.userData = { rig, canopy, rim, box, lzRing, canopyMat, rimMat, cordMat, crateMat, lzMat };
          root.position.set(f.x, cgy, f.y);
          f._mesh = root;
          this.scene.add(root);
        }
        const pose = computeParachuteDropPose(1 - a, cgy);
        const pu = f._mesh.userData;
        f._mesh.position.set(f.x, cgy, f.y);
        pu.rig.position.y = pose.y - cgy;
        pu.rig.rotation.z = pose.swayZ;
        pu.rig.rotation.y = (1 - a) * 1.4;
        pu.canopy.scale.set(1, pose.canopyScaleY, 1);
        pu.canopyMat.opacity = pose.opacity;
        pu.canopyMat.depthWrite = !pose.landed;
        pu.rimMat.opacity = pose.opacity;
        pu.rimMat.depthWrite = !pose.landed;
        pu.cordMat.opacity = pose.opacity * 0.9;
        pu.box.visible = !pose.landed;
        pu.lzRing.visible = !pose.landed;
        if (!pose.landed) {
          const descentK = Math.min(1, (1 - a) / 0.78);
          const lzSc = 0.62 + (1 - descentK) * 0.72;
          pu.lzRing.scale.setScalar(lzSc);
          pu.lzMat.opacity = 0.56 + 0.28 * Math.sin(this.animTime * 11);
        }
        if (pose.landed && !f._landed) {
          f._landed = true;
          this.particles.ring(f.x, f.y, 0.2, 2.4, 0xffd554, 0.72);
          for (let k = 0; k < 6; k++) {
            const ang = (k / 6) * Math.PI * 2;
            this.particles.spawn({
              layer: 'smoke', x: f.x + Math.cos(ang) * 0.35, y: cgy + 0.18, z: f.y + Math.sin(ang) * 0.35,
              vx: Math.cos(ang) * 1.5, vy: 0.38, vz: Math.sin(ang) * 1.5,
              life: 0.46, size: 0.22, sizeEnd: 0.58, col0: 0xe6d6b0, col1: 0x887c66, alpha: 0.48, drag: 2.4,
            });
          }
        }
      } else if (f.type === 'absorb' && !f._done) {
        f._done = true;
        const col = PAINT_HEX[w.paint(f.side)];
        for (let i = 0; i < 4; i++) {
          const k = i / 4;
          const sx = f.x1 + (f.x2 - f.x1) * k * 0.35, sz = f.y1 + (f.y2 - f.y1) * k * 0.35;
          const dx = f.x2 - sx, dz = f.y2 - sz;
          this.particles.spawn({
            x: sx, y: 0.45 + Math.random() * 0.25, z: sz,
            vx: dx * 3.6, vy: 0.35, vz: dz * 3.6,
            life: 0.26, size: 0.16, sizeEnd: 0.04, col0: 0xffffff, col1: col, alpha: 0.9,
          });
        }
      } else if (f.type === 'novaHit') {
        if (!f._done) {
          f._done = true;
          const col = PAINT_HEX[w.paint(f.side)];
          const accent = w.allied(w.localSide, f.side) ? 0xffd56b : 0xff9a52;
          this.particles.ring(f.x, f.y, .2, f.r, col, .55);
          this.particles.ring(f.x, f.y, .55, f.r * 1.18, accent, .78);
          this.particles.ring(f.x, f.y, .12, f.r * .72, 0xffffff, .35);
          for (let i = 0; i < 44; i++) {
            const ang = (i / 44) * Math.PI * 2 + Math.random() * 0.12;
            const spd = f.r * (1.3 + Math.random() * 1.4);
            this.particles.spawn({
              x: f.x + Math.cos(ang) * 0.35, y: 0.35 + Math.random() * 0.4, z: f.y + Math.sin(ang) * 0.35,
              vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 3.6, vz: Math.sin(ang) * spd,
              life: 0.55 + Math.random() * 0.3, size: 0.24, sizeEnd: 0.02,
              col0: 0xffffff, col1: i % 3 === 0 ? accent : col, alpha: 0.95, grav: -5.2,
            });
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, 2.2, f.y);
            light.intensity = 28;
            light.distance = 22;
            light.visible = true;
            light.userData.ttl = 0.48;
          }
          this.addShake(0.68);
          this.triggerShockwaveAt(f.x, 1.0, f.y, 1.0, 0.045);
        }
        if (!f._mesh) {
          const col = PAINT_HEX[w.paint(f.side)];
          const g = new THREE.Group();
          const pillar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.45, f.r * 0.52, 26, 20, 1, true),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          pillar.position.y = 13;
          pillar.renderOrder = 8;
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, f.r * 0.22, 26, 12, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          core.position.y = 13;
          core.renderOrder = 8;
          g.add(pillar, core);
          g.position.set(f.x, 0.08, f.y);
          f._mesh = g;
          this.scene.add(g);
        }
        const fade = a * a;
        f._mesh.scale.set(0.4 + (1 - a) * 0.85, 1, 0.4 + (1 - a) * 0.85);
        for (const child of f._mesh.children) child.material.opacity = fade * 0.9;
      } else if (f.type === 'ghost') {
        if (!f._mesh) {
          const g = new THREE.Group();
          const col = f.echo ? 0xffce64 : PAINT_HEX[w.paint(f.side)];
          // 沿折跃路径布置 3 枚渐变三角翼全息残影
          const shape = new THREE.BufferGeometry();
          shape.setAttribute('position', new THREE.Float32BufferAttribute([
            1.1, 0, 0,  -0.75, 0, -1.05,  -0.35, 0, 0,
            1.1, 0, 0,  -0.35, 0, 0,      -0.75, 0, 1.05,
            0.7, 0.14, 0, -0.55, 0.12, -0.55, -0.55, 0.12, 0.55,
          ], 3));
          for (let k = 0; k < 3; k++) {
            const t = 0.12 + k * 0.32;
            const m = new THREE.Mesh(
              shape.clone(),
              new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
            );
            m.position.set(f.x1 + (f.x2 - f.x1) * t, 0.62, f.y1 + (f.y2 - f.y1) * t);
            m.rotation.y = -(f.dir ?? 0);
            m.scale.setScalar(0.75 + k * 0.12);
            m.renderOrder = 8;
            m.userData.phase = (k + 1) / 3;
            g.add(m);
          }
          shape.dispose();
          f._mesh = g;
          this.scene.add(g);
        }
        for (const m of f._mesh.children) {
          m.material.opacity = Math.max(0, a * 0.72 * m.userData.phase);
        }
      } else if (f.type === 'pulse' && !f._done) {
        f._done = true;
        if (w.allied(w.localSide, f.side) || w.fog[w.idx(Math.floor(f.x), Math.floor(f.y))] === 2) {
          const color = PAINT_HEX[w.paint(f.side)];
          this.particles.ring(f.x, f.y, .1, f.r, color, .38);
          this.particles.ring(f.x, f.y, .3, f.r, color, .65);
          this.addShake(.23);
          for (let i = 0; i < 32; i++) {
            const a = i * Math.PI / 16;
            this.particles.spawn({ x: f.x, y: .24, z: f.y, vx: Math.cos(a) * f.r * 2, vy: Math.random() * 3, vz: Math.sin(a) * f.r * 2,
              life: .48, size: .21, sizeEnd: .01, col0: 0xffffff, col1: color, alpha: .86, grav: -4 });
          }
        }
      } else if (f.type === 'hitMat') {
        if (!f._done) {
          f._done = true;
          triggerMaterialHit(this, f);
          const m = buildMaterialHitMesh(this, f);
          if (m) {
            f._mesh = m;
            this.scene.add(m);
          }
        }
        if (f._mesh) {
          const k = 1 - a;
          for (const c of f._mesh.children) {
            if (c.userData.expand) c.scale.setScalar(0.65 + k * 1.15);
            if (c.userData.vel) {
              c.position.addScaledVector(c.userData.vel, this.animDt * 0.85);
              c.userData.vel.y -= 9.5 * this.animDt;
              c.rotation.x += this.animDt * 6;
              c.rotation.z += this.animDt * 4;
            }
            if (c.material) c.material.opacity = (c.userData.baseO ?? 0.9) * Math.min(1, a * 1.35);
          }
        }
      } else if (f.type === 'promote') {
        if (!f._done) {
          f._done = true;
          const isAce = (f.level || 1) >= 2;
          const col = isAce ? 0xffd24a : 0x62eeff;
          const pgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          this.particles.ring(f.x, f.y, 0.2, isAce ? 2.2 : 1.55, col, 0.48);
          if (isAce) this.particles.ring(f.x, f.y, 0.35, 2.75, 0xfff0b0, 0.34);
          for (let i = 0; i < (isAce ? 18 : 10); i++) {
            const ang = (i / (isAce ? 18 : 10)) * Math.PI * 2;
            this.particles.spawn({
              layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: pgy + 0.25, z: f.y + Math.sin(ang) * 0.45,
              vx: Math.cos(ang) * (isAce ? 1.3 : 0.9), vy: 1.9 + Math.random() * 2.2, vz: Math.sin(ang) * (isAce ? 1.3 : 0.9),
              life: 0.58 + Math.random() * 0.26, size: isAce ? 0.16 : 0.13, sizeEnd: 0.02,
              col0: 0xffffff, col1: col, alpha: 0.94,
            });
          }
          if (isAce) this.addShake(0.18);
          const ptx = Math.floor(f.x), pty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(ptx, pty) && w.fog[w.idx(ptx, pty)] === 2)) {
            this.floatText?.spawnKind('promote', f.x, pgy + 1.35, f.y, { level: f.level || 1 });
          }
        }
        if (!f._mesh) {
          const pgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          f._mesh = buildPromotePillar(f.x, f.y, f.level || 1, pgy);
          this.scene.add(f._mesh);
        }
        const k = 1 - a;
        for (const c of f._mesh.children) {
          if (c.userData.veilMat) {
            c.userData.veilMat.uniforms.uAlpha.value = a;
            c.userData.veilMat.uniforms.uPhase.value = k * 2.6;
          } else if (c.userData.isRing === 1) {
            c.position.y = 0.24 + k * 2.2;
            c.scale.setScalar(1 + k * 0.55);
            c.material.opacity = (c.userData.baseO ?? 0.86) * a;
          } else if (c.userData.isRing === 2) {
            c.position.y = 0.56 + k * 2.6;
            c.scale.setScalar(1 + k * 0.42);
            c.material.opacity = (c.userData.baseO ?? 0.72) * a;
          } else if (c.userData.isStar) {
            c.position.y = 1.25 + k * 1.45;
            c.rotation.y = k * 5.2;
            c.material.opacity = (c.userData.baseO ?? 0.94) * a;
          } else if (c.material) {
            c.material.opacity = (c.userData.baseO ?? 0.8) * a;
          }
        }
      } else if (f.type === 'buildUnfold') {
        // PR #21 建筑展开全息激光扫描框 + 四角焊接火花 + 落地气浪扬尘
        const bw = f.w || 2, bh = f.h || 2;
        if (!f._mesh) {
          const col = PAINT_HEX[w.paint(f.side)] ?? 0x5ae8ff;
          const g = new THREE.Group();
          const frame = new THREE.Mesh(
            new THREE.BoxGeometry(bw * 1.04, 0.12, bh * 1.04),
            new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.9, depthWrite: false }),
          );
          const pad = new THREE.Mesh(
            new THREE.RingGeometry(Math.max(bw, bh) * 0.45, Math.max(bw, bh) * 0.62, 4),
            new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          pad.rotation.x = -Math.PI / 2;
          pad.rotation.z = Math.PI / 4;
          pad.position.y = 0.07;
          g.add(frame, pad);
          g.position.set(f.x, 0, f.y);
          f._mesh = g; f._frame = frame; f._pad = pad;
          this.scene.add(g);
          for (let c = 0; c < 4; c++) {
            const cx = f.x + (c % 2 ? 0.48 : -0.48) * bw;
            const cz = f.y + (c < 2 ? 0.48 : -0.48) * bh;
            this.particles.dust(cx, cz);
            for (let s = 0; s < 3; s++) {
              const ang = Math.random() * Math.PI * 2;
              this.particles.spawn({
                layer: 'spark', x: cx, y: 0.35, z: cz,
                vx: Math.cos(ang) * (1.2 + Math.random() * 1.8), vy: 1.5 + Math.random() * 1.8, vz: Math.sin(ang) * (1.2 + Math.random() * 1.8),
                life: 0.36, size: 0.11, sizeEnd: 0.02, col0: 0xffffff, col1: col, alpha: 0.95, grav: -8.5, bounce: true,
              });
            }
          }
        }
        const k = 1 - a;
        f._frame.position.y = 0.12 + k * 2.1;
        f._frame.material.opacity = Math.sin(k * Math.PI) * 0.95;
        f._pad.scale.setScalar(0.85 + k * 0.35);
        f._pad.material.opacity = a * 0.62;
      } else if (f.type === 'healPulse') {
        if (!f._done) {
          f._done = true;
          const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          this.particles.ring(f.x, f.y, 0.14, 0.88, 0x52ffb8, 0.34);
          for (let i = 0; i < 4; i++) {
            const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
            this.particles.spawn({
              layer: 'spark', x: f.x + Math.cos(ang) * 0.28, y: gy + 0.3, z: f.y + Math.sin(ang) * 0.28,
              vx: 0, vy: 1.15 + Math.random() * 0.5, vz: 0,
              life: 0.45, size: 0.12, sizeEnd: 0.03, col0: 0xd6fff0, col1: 0x2ce89a, alpha: 0.95,
            });
          }
        }
      } else if (f.type === 'minePlant') {
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.15, 1.35, PAINT_HEX[w.paint(f.side)] ?? 0x5ef6ff, 0.36);
        }
      } else if (f.type === 'mineBlast') {
        // PR #32 反装甲地雷引爆：高耸泥土冲击柱 + 橙红爆轰冲击波 + 碎铁火花 + 弹坑 + 3D 断履飘字
        if (!f._done) {
          f._done = true;
          const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          this.particles.ring(f.x, f.y, 0.18, (f.r || 2.3) * 1.15, 0xff6b24, 0.36);
          this.particles.ring(f.x, f.y, 0.12, (f.r || 2.3) * 0.65, 0xfff0b0, 0.24);
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.6 + Math.random() * 1.8;
            this.particles.spawn({
              layer: 'smoke', x: f.x + Math.cos(ang) * 0.25, y: gy + 0.2, z: f.y + Math.sin(ang) * 0.25,
              vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
              life: 0.7 + Math.random() * 0.4, size: 0.28, sizeEnd: 0.85,
              col0: 0x5c4632, col1: 0x26201a, alpha: 0.72, grav: -5.2,
            });
          }
          for (let i = 0; i < 18; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 2.0 + Math.random() * 4.2;
            this.particles.spawn({
              layer: 'spark', x: f.x, y: gy + 0.3, z: f.y,
              vx: Math.cos(ang) * spd, vy: 2.4 + Math.random() * 3.8, vz: Math.sin(ang) * spd,
              life: 0.45 + Math.random() * 0.3, size: 0.14, sizeEnd: 0.02,
              col0: 0xfff6c4, col1: 0xff5414, alpha: 1, grav: -9.8, bounce: true,
            });
          }
          this.spawnScorch(f.x, f.y, 1.05, true);
          this.addShake(0.38);
          const mtx = Math.floor(f.x), mty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(mtx, mty) && w.fog[w.idx(mtx, mty)] === 2)) {
            this.floatText?.spawnKind('mineBlast', f.x, gy + 1.32, f.y, null, { force: true });
          }
        }
      } else if (f.type === 'fuelBlast') {
        // PR #31 / #46 电影级 3D 体积湍流黑体爆轰（熔岩裂纹火球着色器 + 焦黑柴油翻滚烟壳 + 橙金光环 + 强橙点光 + GPU 屏幕冲击波）
        const r = f.r || 4.2;
        const gy = this.terrainField ? Math.max(-0.18, this.terrainField.heightAt(f.x, f.y)) : 0;
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.32, r * 1.25, f.chain ? 0xff7e18 : 0xff5410, 0.52);
          this.particles.ring(f.x, f.y, 0.18, r * 0.76, 0xffbe42, 0.34);
          // 外翻焦黑柴油烟柱（强暗烟轮廓把 3D 体积熔岩火球衬得极具层次）
          for (let i = 0; i < 16; i++) {
            const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
            const spd = 0.65 + Math.random() * 1.75;
            this.particles.spawn({
              layer: 'smoke', x: f.x + Math.cos(ang) * 0.72, y: gy + 0.52 + Math.random() * 0.45, z: f.y + Math.sin(ang) * 0.72,
              vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
              life: 1.45 + Math.random() * 0.75, size: 0.58, sizeEnd: 1.95,
              col0: 0x281b15, col1: 0x0e0c0b, alpha: 0.84, grav: -0.18,
            });
          }
          // 高速溅射滚烫火花弹片
          for (let i = 0; i < 32; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 3.2 + Math.random() * 5.8;
            this.particles.spawn({
              layer: 'spark', x: f.x + Math.cos(ang) * 0.4, y: gy + 0.58, z: f.y + Math.sin(ang) * 0.4,
              vx: Math.cos(ang) * spd, vy: 3.0 + Math.random() * 4.8, vz: Math.sin(ang) * spd,
              life: 0.62 + Math.random() * 0.48, size: 0.18, sizeEnd: 0.03,
              col0: 0xffd878, col1: 0xff4208, alpha: 1, grav: -10.2, bounce: true,
            });
          }
          this.spawnScorch(f.x, f.y, 1.45, true);
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.color.setHex(0xff6b18);
            light.position.set(f.x, gy + 2.1, f.y);
            light.intensity = f.chain ? 46 : 36;
            light.distance = 24;
            light.visible = true;
            light.userData.ttl = 0.52;
          }
          this.addShake(f.chain ? 0.68 : 0.48);
          this.triggerShockwaveAt(f.x, gy + 0.65, f.y, f.chain ? 1.15 : 0.90, f.chain ? 0.048 : 0.034);
          this.scenic?.notifyExplosion?.(f.x, f.y, r);
          const ftx = Math.floor(f.x), fty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
            this.floatText?.spawnKind('fuelBlast', f.x, gy + 1.85, f.y, { chain: !!f.chain }, { force: !!f.chain });
          }
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          const fbMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.FrontSide,
            uniforms: { uTime: { value: 0 }, uProg: { value: 0 }, uAlpha: { value: 1 } },
            vertexShader: /* glsl */`
              uniform float uTime; uniform float uProg;
              varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
              void main() {
                vec3 p = position;
                float disp = sin(p.x * 4.2 + uTime * 3.8) * cos(p.y * 4.5 - uTime * 3.1) * sin(p.z * 4.2 + uTime * 2.9);
                float disp2 = sin(p.x * 8.4 - uTime * 5.0) * cos(p.z * 7.8 + uTime * 4.2) * 0.45;
                p += normal * (0.20 + uProg * 0.14) * (disp + disp2);
                vPos = p;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                vView = -mv.xyz;
                vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
              }`,
            fragmentShader: /* glsl */`
              uniform float uTime; uniform float uProg; uniform float uAlpha;
              varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
              float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
              float n3(vec3 p) {
                vec3 i = floor(p), f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(
                  mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x), mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
                  mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x), mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y),
                  f.z
                );
              }
              float fbm(vec3 p) {
                float v = 0.0, a = 0.54;
                for (int i = 0; i < 4; i++) { v += a * n3(p); p = p * 2.1 + vec3(0.0, -uTime * 0.9, 0.0); a *= 0.48; }
                return v;
              }
              void main() {
                vec3 n = normalize(vNormal);
                vec3 v = normalize(vView);
                float ndv = abs(dot(n, v));
                float t = fbm(vPos * 1.9 + vec3(0.0, -uTime * 1.6, 0.0));
                float cool = smoothstep(0.18, 0.90, uProg);
                float heat = clamp(t * 1.38 + ndv * 0.24 - cool * 0.52, 0.0, 1.0);
                vec3 soot = vec3(0.08, 0.05, 0.04);
                vec3 crimson = vec3(0.92, 0.16, 0.03);
                vec3 molten = vec3(1.00, 0.50, 0.08);
                vec3 core = vec3(1.00, 0.88, 0.42);
                vec3 col = mix(soot, crimson, smoothstep(0.24, 0.50, heat));
                col = mix(col, molten, smoothstep(0.46, 0.72, heat));
                col = mix(col, core, smoothstep(0.74, 0.94, heat));
                float edgeSoft = smoothstep(0.06, 0.54, ndv);
                float alpha = clamp(edgeSoft * (0.76 + t * 0.34) * uAlpha, 0.0, 0.96);
                gl_FragColor = vec4(col * (1.28 + (1.0 - cool) * 0.35), alpha);
              }`,
          });
          const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 3), fbMat);
          core.position.y = 0.72;
          core.renderOrder = 9;
          const lobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 2), fbMat);
          lobe.position.set(0.52, 0.48, -0.34);
          lobe.rotation.set(0.6, 1.2, 0.3);
          lobe.renderOrder = 9;
          const lobe2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.64, 2), fbMat);
          lobe2.position.set(-0.46, 0.52, 0.38);
          lobe2.rotation.set(-0.5, 2.4, 0.7);
          lobe2.renderOrder = 9;
          const rimWave = new THREE.Mesh(
            new THREE.RingGeometry(0.86, 1.0, 36),
            new THREE.MeshBasicMaterial({ color: 0xff7b22, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          rimWave.rotation.x = -Math.PI / 2;
          rimWave.position.y = 0.14;
          rimWave.renderOrder = 8;
          g.add(core, lobe, lobe2, rimWave);
          g.position.set(f.x, gy, f.y);
          f._mesh = g;
          f._fb = { core, lobe, lobe2, fbMat, rimWave };
          this.scene.add(g);
        }
        const k = 1 - a;
        const { core, lobe, lobe2, fbMat, rimWave } = f._fb;
        const grow = 0.92 + Math.pow(k, 0.42) * (r * 0.36);
        core.scale.set(grow * 1.12, grow * 0.96, grow * 1.12);
        core.position.y = 0.58 + k * 0.85;
        core.rotation.y = k * 1.4;
        lobe.scale.setScalar(grow * 0.86);
        lobe.position.set(0.52 * grow, 0.44 + k * 0.72, -0.34 * grow);
        lobe2.scale.setScalar(grow * 0.78);
        lobe2.position.set(-0.46 * grow, 0.48 + k * 0.65, 0.38 * grow);
        fbMat.uniforms.uTime.value = this.animTime + k * 2.2;
        fbMat.uniforms.uProg.value = 0.14 + k * 0.86;
        fbMat.uniforms.uAlpha.value = Math.min(1, a * 1.65);
        rimWave.scale.setScalar(0.85 + k * r * 1.15);
        rimWave.material.opacity = Math.max(0, a * 0.86);
      } else if (f.type === 'weldArc') {
        // PR #31 工程师前线电弧焊修：高能蓝白焊接锯齿弧光 + 装甲接触点滚烫橙金飞溅焊花
        if (!f._mesh) {
          const gy1 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x1, f.y1)) : 0;
          const gy2 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x2, f.y2)) : 0;
          const pts = [];
          const segs = 6;
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const jitter = (i === 0 || i === segs) ? 0 : 0.14;
            pts.push(new THREE.Vector3(
              f.x1 + (f.x2 - f.x1) * t + (Math.random() - 0.5) * jitter,
              gy1 + 0.44 + (gy2 + 0.54 - (gy1 + 0.44)) * t + Math.sin(t * Math.PI) * 0.14 + (Math.random() - 0.5) * jitter * 0.7,
              f.y1 + (f.y2 - f.y1) * t + (Math.random() - 0.5) * jitter,
            ));
          }
          const g = new THREE.Group();
          const outerMat = new THREE.MeshBasicMaterial({ color: 0x3ef2ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
          const innerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending, depthWrite: false });
          const upAxis = new THREE.Vector3(0, 1, 0);
          for (let i = 0; i < segs; i++) {
            const aPt = pts[i], bPt = pts[i + 1];
            const dirV = new THREE.Vector3().subVectors(bPt, aPt);
            const len = Math.max(0.02, dirV.length());
            const mid = new THREE.Vector3().addVectors(aPt, bPt).multiplyScalar(0.5);
            const q = new THREE.Quaternion().setFromUnitVectors(upAxis, dirV.normalize());
            const outerSeg = new THREE.Mesh(new THREE.CylinderGeometry(f.burst ? 0.055 : 0.036, f.burst ? 0.055 : 0.036, len, 6), outerMat);
            outerSeg.position.copy(mid);
            outerSeg.quaternion.copy(q);
            const innerSeg = new THREE.Mesh(new THREE.CylinderGeometry(f.burst ? 0.024 : 0.016, f.burst ? 0.024 : 0.016, len, 5), innerMat);
            innerSeg.position.copy(mid);
            innerSeg.quaternion.copy(q);
            g.add(outerSeg, innerSeg);
          }
          const flash = new THREE.Mesh(
            new THREE.SphereGeometry(f.burst ? 0.28 : 0.16, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xc2fbff, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          flash.position.set(f.x2, gy2 + 0.54, f.y2);
          g.add(flash);
          f._mesh = g; f._flash = flash; f._mats = [outerMat, innerMat, flash.material];
          this.scene.add(g);
          const sparkCount = f.burst ? 16 : 6;
          for (let i = 0; i < sparkCount; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = (f.burst ? 2.1 : 1.3) + Math.random() * 2.2;
            this.particles.spawn({
              layer: 'spark', x: f.x2, y: gy2 + 0.54, z: f.y2,
              vx: Math.cos(ang) * spd, vy: 1.4 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
              life: 0.28 + Math.random() * 0.22, size: 0.11, sizeEnd: 0.02,
              col0: 0xffffff, col1: i % 3 === 0 ? 0x5eeeff : 0xff9a28, alpha: 1, grav: -9.8, bounce: true,
            });
          }
          if (f.burst) this.particles.ring(f.x2, f.y2, 0.2, 1.85, 0x5ef6ff, 0.42);
          const wtx = Math.floor(f.x2), wty = Math.floor(f.y2);
          if (w.spectating || (w.inBounds(wtx, wty) && w.fog[w.idx(wtx, wty)] === 2)) {
            this.floatText?.spawnKind('weld', f.x2, gy2 + 1.2, f.y2, { patch: !!f.burst, heal: f.burst ? '+35%' : '+24' }, { force: !!f.burst });
          }
        }
        if (f._mats) for (const m of f._mats) m.opacity = a;
        if (f._flash) f._flash.scale.setScalar(0.75 + Math.random() * 0.55);
      } else if (f.type === 'flankCrit') {
        // PR #21 侧背穿甲暴击：橙金扇形火花雨 + 锋锐破甲冲击环 + PR #31 3D 暴击飘字
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.15, 1.35, 0xffaa2b, 0.28);
          const cGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          const ctx = Math.floor(f.x), cty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(ctx, cty) && w.fog[w.idx(ctx, cty)] === 2)) {
            this.floatText?.spawnKind('flankCrit', f.x, cGy + 1.22, f.y);
          }
          const baseDir = f.dir || 0;
          for (let i = 0; i < 16; i++) {
            const ang = baseDir + (Math.random() - 0.5) * 1.65;
            const spd = 2.4 + Math.random() * 3.8;
            this.particles.spawn({
              layer: 'spark', x: f.x, y: 0.48, z: f.y,
              vx: Math.cos(ang) * spd, vy: 1.6 + Math.random() * 2.6, vz: Math.sin(ang) * spd,
              life: 0.38 + Math.random() * 0.22, size: 0.15, sizeEnd: 0.02,
              col0: 0xfff8d0, col1: 0xff6b14, alpha: 1, grav: -9.5, bounce: true,
            });
          }
        }
      } else if (f.type === 'shatterCrit') {
        // V48 满层破甲爆裂处决：高能猩金爆裂火花 + 破甲飘字 + 镜头重击微震
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.2, 1.75, 0xff5228, 0.34);
          const sGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          const stx = Math.floor(f.x), sty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(stx, sty) && w.fog[w.idx(stx, sty)] === 2)) {
            this.floatText?.spawnKind('shatterCrit', f.x, sGy + 2.05, f.y, null, { force: true });
          }
          for (let i = 0; i < 20; i++) {
            const ang = (f.dir || 0) + (Math.random() - 0.5) * Math.PI * 1.4;
            const spd = 3.0 + Math.random() * 4.4;
            this.particles.spawn({
              layer: 'spark', x: f.x, y: sGy + 0.55, z: f.y,
              vx: Math.cos(ang) * spd, vy: 2.0 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
              life: 0.42 + Math.random() * 0.2, size: 0.17, sizeEnd: 0.02,
              col0: 0xfff4c2, col1: 0xff3b18, alpha: 1, grav: -9.8, bounce: true,
            });
          }
          this.addShake(0.16);
        }
      } else if (f.type === 'ricochet') {
        // V81 重甲跳弹可读性反馈：锐利冷银偏导闪光 + 3D 跳弹战术飘字
        if (!f._done) {
          f._done = true;
          const rGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          const rtx = Math.floor(f.x), rty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(rtx, rty) && w.fog[w.idx(rtx, rty)] === 2)) {
            this.particles.ring(f.x, f.y, 0.14, 0.92, 0x8ce2ff, 0.24);
            this.floatText?.spawnKind('ricochet', f.x, rGy + 1.18, f.y);
          }
        }
      } else if (f.type === 'bossInterruptFx' || f.type === 'bossPhaseFx' || f.type === 'suppressedFx' || f.type === 'retreatFx' || f.type === 'dodgeFx') {
        if (!f._done) {
          f._done = true;
          const fGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          const ftx = Math.floor(f.x), fty = Math.floor(f.y);
          if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
            if (f.type === 'bossInterruptFx') {
              this.particles.ring(f.x, f.y, 0.25, 2.6, 0x4ef4ff, 0.42);
              this.floatText?.spawnKind('bossInterrupt', f.x, fGy + 1.65, f.y, null, { force: true });
              this.addShake(0.24);
            } else if (f.type === 'bossPhaseFx') {
              this.particles.ring(f.x, f.y, 0.35, 3.6, 0xff4234, 0.52);
              this.floatText?.spawnKind('bossPhase', f.x, fGy + 1.8, f.y, null, { force: true });
              this.addShake(0.32);
            } else if (f.type === 'suppressedFx') {
              this.floatText?.spawnKind('suppressed', f.x, fGy + 1.05, f.y);
            } else if (f.type === 'retreatFx') {
              this.floatText?.spawnKind('retreat', f.x, fGy + 1.25, f.y, { count: f.count }, { force: true });
            } else if (f.type === 'dodgeFx') {
              this.floatText?.spawnKind('dodge', f.x, fGy + 1.2, f.y, null, { force: true });
            }
          }
        }
      } else if (f.type === 'crush') {
        // PR #21 重坦碾压步兵：地表扬尘震环 + 镜头微震
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.12, 0.95, 0xd8a866, 0.26);
          for (let i = 0; i < 8; i++) {
            const ang = Math.random() * Math.PI * 2;
            this.particles.spawn({
              layer: 'smoke', x: f.x, y: 0.18, z: f.y,
              vx: Math.cos(ang) * (0.8 + Math.random() * 1.2), vy: 0.5 + Math.random() * 0.6, vz: Math.sin(ang) * (0.8 + Math.random() * 1.2),
              life: 0.45, size: 0.16, sizeEnd: 0.44, col0: 0x8b6c4a, col1: 0x2a241d, alpha: 0.52,
            });
          }
          this.addShake(0.14);
        }
      } else if (f.type === 'shatter') {
        // PR #21 旗舰 / 核电 / 建造厂解体：8 块高速翻滚 3D 装甲金属残片 + 拖尾火烟
        if (!f._mesh) {
          const g = new THREE.Group();
          const col = PAINT_HEX[w.paint(f.side)] ?? 0x6b7c8c;
          const shardMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.72, metalness: 0.65, emissive: col, emissiveIntensity: 0.35 });
          const shards = [];
          const rad = f.r || 1.3;
          for (let i = 0; i < 8; i++) {
            const m = new THREE.Mesh(
              new THREE.BoxGeometry(0.18 + (i % 3) * 0.09, 0.09 + (i % 2) * 0.06, 0.24 + ((i + 1) % 3) * 0.08),
              shardMat,
            );
            const ang = (i / 8) * Math.PI * 2 + (f.x * 0.7 % 0.6);
            const spd = (1.8 + (i % 3) * 1.15) * rad;
            m.userData = {
              vx: Math.cos(ang) * spd, vz: Math.sin(ang) * spd, vy: 3.4 + (i % 4) * 1.05,
              rx: 5 + i * 1.3, ry: 4 + (i % 3) * 2.1, rz: 6 - (i % 2) * 2.5,
            };
            g.add(m);
            shards.push(m);
          }
          g.position.set(f.x, 0, f.y);
          f._mesh = g; f._shards = shards;
          this.scene.add(g);
          this.addShake(0.68);
        }
        const k = 1 - a;
        const t = k * 1.4;
        for (const m of f._shards) {
          const d = m.userData;
          const y = Math.max(0.08, 0.45 + d.vy * t - 4.9 * t * t);
          m.position.set(d.vx * t, y, d.vz * t);
          if (y > 0.1) {
            m.rotation.x += this.animDt * d.rx;
            m.rotation.y += this.animDt * d.ry;
            m.rotation.z += this.animDt * d.rz;
          }
        }
      } else if (f.type === 'waterSplash') {
        if (!f._done) {
          f._done = true;
          this.particles?.explosion?.(f.x, f.y, f.r || 1.4, true);
          for (let i = 0; i < 14; i++) {
            const ang = (i / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
            const spd = 1.1 + Math.random() * 2.2;
            this.particles?.spawn?.({
              x: f.x, y: 0.15, z: f.y,
              vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
              life: 0.55 + Math.random() * 0.25, size: 0.24, sizeEnd: 0.06,
              col0: 0xe6fbff, col1: 0x3ec2e8, alpha: 0.9, grav: -8.5,
            });
          }
        }
      } else if (f.type === 'boom') {
        if (!f._done) {
          f._done = true;
          const alt = f.alt || 0;
          const inWater = this.world.tileAt(Math.floor(f.x), Math.floor(f.y)) === T.WATER;
          triggerWeaponImpact(this, f, inWater);
          this.livingActors?.dispatchEvent({ type: 'boom', x: f.x, z: f.y, radius: Math.max(8, (f.r || 1) * 5.2), big: !!(f.nuke || (f.r || 0) >= 1.2) }, this.livingContext());
          if (f.nuke) {
            // 核电站殉爆：辐射绿闪 + 第二道大冲击波环 + 放射性烟柱
            this.particles.ring(f.x, f.y, 0.3, f.r * 3.2, 0xbfffb0, 0.7);
            for (let i = 0; i < 10; i++) {
              this.particles.spawn({
                x: f.x, y: 0.5, z: f.y, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3,
                life: 0.8, size: 0.3, sizeEnd: 0.9, col0: 0xc8ffb0, col1: 0x2a5f2a, alpha: 0.85, grav: -1.5,
              });
            }
          }
          if (alt) {
            // 空中爆炸（基洛夫坠落）：高空爆燃火球 + 坠落燃烧残骸雨
            this.particles.spawn({
              x: f.x, y: alt, z: f.y, life: 0.5, size: f.r * 1.5, sizeEnd: f.r * 2.6,
              col0: 0xfff6cc, col1: 0xff8a2a, alpha: 1,
            });
            for (let i = 0; i < 16; i++) {
              const a = Math.random() * Math.PI * 2;
              this.particles.spawn({
                x: f.x + Math.cos(a) * 0.6, y: alt, z: f.y + Math.sin(a) * 0.6,
                vx: Math.cos(a) * (1 + Math.random() * 2), vy: 0.3 + Math.random(), vz: Math.sin(a) * (1 + Math.random() * 2),
                life: 0.9 + Math.random() * 0.7, size: 0.13, sizeEnd: 0.32,
                col0: 0xffd070, col1: 0xb81e06, alpha: 0.95, grav: -6.5,
              });
            }
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.color.setHex(f.nuke ? 0x80ff66 : 0xff7824);
            light.position.set(f.x, Math.max(1.4, alt), f.y);
            light.intensity = 16 * f.r;
            light.distance = 12 + f.r * 5;
            light.visible = true;
            light.userData.ttl = 0.34;
          }
          this.addShake(f.shake ?? Math.min(0.55, f.r * (f.nuke ? 0.5 : 0.3)));
          if ((f.r || 0) >= 1.8 || f.nuke) {
            this.triggerShockwaveAt(f.x, Math.max(0.5, alt), f.y, Math.min(1.05, (f.r || 1.8) * 0.36), f.nuke ? 0.05 : 0.026);
          }
          // PR #27 爆炸波及自然生态：惊飞林间鸟群 + 震落树叶 + 通知野生动物与地勤避险
          this.scenic?.notifyExplosion?.(f.x, f.y, f.r || 1.2);
          if (!alt && this.flock && (this.animTime - (this._lastFlockT ?? -99)) > 1.8) {
            let treeHit = null;
            const btx = Math.floor(f.x), bty = Math.floor(f.y);
            for (let dy = -5; dy <= 5 && !treeHit; dy += 2) {
              for (let dx = -5; dx <= 5 && !treeHit; dx += 2) {
                if (w.tileAt(btx + dx, bty + dy) === T.TREE) treeHit = { x: btx + dx + 0.5, z: bty + dy + 0.5 };
              }
            }
            if (treeHit) {
              this._lastFlockT = this.animTime;
              const ty0 = this.terrainField ? Math.max(0, this.terrainField.heightAt(treeHit.x, treeHit.z)) : 0;
              this.flock.flush(treeHit.x, ty0, treeHit.z, 6);
              for (let k = 0; k < 10; k++) {
                const la = Math.random() * Math.PI * 2;
                this.particles?.spawn?.({
                  layer: 'spark', x: treeHit.x + (Math.random() - 0.5) * 1.4, y: ty0 + 1.2 + Math.random() * 0.8, z: treeHit.z + (Math.random() - 0.5) * 1.4,
                  vx: Math.cos(la) * 1.5, vy: 0.9 + Math.random() * 1.1, vz: Math.sin(la) * 1.5,
                  life: 1.1 + Math.random() * 0.5, size: 0.14, sizeEnd: 0.10, col0: 0x6ea848, col1: 0x9c7e38, alpha: 0.88, grav: -1.4,
                });
              }
            }
          }
        }
      } else if (f.type === 'wreck') {
        // 燃烧残骸：一次性生成炭化车体（贴合 3D 地形高度）+ 持续翻滚浓烟与升腾火星 + 末期淡出
        if (!f._mesh) {
          f._mesh = makeWreck(f.heavy);
          const wy = this.terrainField ? this.terrainField.heightAt(f.x, f.y) : 0;
          f._mesh.position.set(f.x, wy, f.y);
          f._mesh.rotation.y = Math.random() * Math.PI * 2;
          f._mats = [];
          f._mesh.traverse(m => { if (m.isMesh) { m.material.transparent = true; f._mats.push(m.material); } });
          this.scene.add(f._mesh);
        }
        if (this.animDt > 0 && (f.smokeT = (f.smokeT ?? 0) - this.animDt) <= 0) {
          f.smokeT = 0.16 + Math.random() * 0.14;
          const wy = f._mesh.position.y;
          this.particles.spawn({
            layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.34, y: wy + 0.34, z: f.y + (Math.random() - 0.5) * 0.34,
            vx: (Math.random() - 0.5) * 0.25, vy: 0.92 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.25,
            life: 1.25 + Math.random() * 0.55, size: 0.22, sizeEnd: 0.92, col0: 0x3c3834, col1: 0x181614, alpha: 0.44, grav: -0.28,
          });
          this.particles.spawn({
            x: f.x + (Math.random() - 0.5) * 0.22, y: wy + 0.3, z: f.y + (Math.random() - 0.5) * 0.22, vx: 0, vy: 0.72, vz: 0,
            life: 0.28, size: 0.17, sizeEnd: 0.32, col0: 0xffb84d, col1: 0xff3300, alpha: 0.82, grav: 0.6,
          });
          if (Math.random() < 0.65) {
            this.particles.spawn({
              layer: 'spark', x: f.x + (Math.random() - 0.5) * 0.25, y: wy + 0.32, z: f.y + (Math.random() - 0.5) * 0.25,
              vx: (Math.random() - 0.5) * 0.9, vy: 1.4 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.9,
              life: 0.55 + Math.random() * 0.35, size: 0.12, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5210, alpha: 0.95, grav: -1.8,
            });
          }
        }
        if (f.ttl < 120) {
          const o = Math.max(0, f.ttl / 120);
          for (const m of f._mats) m.opacity = o;
        }
      } else if (f.type === 'superAim') {
        // 轨道动能炮：天顶充能光柱 + 地面警示环（renderOrder 高于迷雾层——天基武器俯瞰全场）
        if (!f._mesh) {
          const g = new THREE.Group();
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 1.7, 70, 16, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xbef2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
          );
          beam.position.y = 35;
          beam.renderOrder = 5;
          g.add(beam);
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(2.7, 3.1, 40),
            new THREE.MeshBasicMaterial({ color: 0xff6a5c, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.1;
          ring.renderOrder = 5;
          g.add(ring);
          g.position.set(f.x, 0, f.y);
          g.renderOrder = 5;
          f._mesh = g; f._beam = beam; f._ring = ring;
          this.scene.add(g);
        }
        const k = 1 - f.ttl / f.max;
        f._beam.material.opacity = Math.min(0.55, Math.max(0, k - 0.12) * 0.85);
        f._beam.scale.setScalar(0.4 + k * 0.9);
        f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 4) * 0.06);
        f._ring.material.opacity = 0.55 + 0.35 * Math.sin(k * 22);
      } else if (f.type === 'repair') {
        const gy2 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        if (!f._done) {
          f._done = true;
          const cnt = f.x1 != null ? 7 : 4;
          for (let i = 0; i < cnt; i++) {
            const ang = Math.random() * Math.PI * 2;
            const sp = 0.8 + Math.random() * 1.4;
            this.particles.spawn({
              layer: 'spark',
              x: f.x + Math.cos(ang) * 0.28, y: gy2 + 0.45 + Math.random() * 0.25, z: f.y + Math.sin(ang) * 0.28,
              vx: Math.cos(ang) * sp, vy: 1.1 + Math.random() * 1.2, vz: Math.sin(ang) * sp,
              life: 0.34, size: 0.14, sizeEnd: 0.02,
              col0: 0xffffff, col1: 0x4effc8, alpha: 0.96, grav: -6.5, bounce: true,
            });
          }
        }
        // PR #37 修理厂立体青翠全息焊修光束 + 目标车体脉冲维修环
        if (f.x1 != null && f.y1 != null) {
          if (!f._mesh) {
            const gy1 = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x1, f.y1)) : 0;
            const g = new THREE.Group();
            const p1 = new THREE.Vector3(f.x1, gy1 + 1.08, f.y1);
            const p2 = new THREE.Vector3(f.x, gy2 + 0.48, f.y);
            const len = Math.max(0.1, p1.distanceTo(p2));
            const dir = p2.clone().sub(p1).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            const mid = p1.clone().addScaledVector(dir, len * 0.5);
            const core = new THREE.Mesh(
              new THREE.CylinderGeometry(0.035, 0.055, len, 8, 1, true),
              new THREE.MeshBasicMaterial({ color: 0xe6fff8, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
            );
            core.position.copy(mid); core.quaternion.copy(q);
            const sheath = new THREE.Mesh(
              new THREE.CylinderGeometry(0.095, 0.18, len, 10, 1, true),
              new THREE.MeshBasicMaterial({ color: 0x3ef2c8, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
            );
            sheath.position.copy(mid); sheath.quaternion.copy(q);
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.42, 0.54, 24),
              new THREE.MeshBasicMaterial({ color: 0x5effd4, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(f.x, gy2 + 0.09, f.y);
            g.add(core, sheath, ring);
            const glowTex = typeof document !== 'undefined' ? this.ensureHitGlowTex() : null;
            if (glowTex) {
              const flare = new THREE.Sprite(new THREE.SpriteMaterial({
                map: glowTex, color: 0x8effe8, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
              }));
              flare.position.set(f.x, gy2 + 0.52, f.y);
              flare.scale.setScalar(0.85);
              g.add(flare);
              f._flare = flare;
            }
            g.traverse(o => { o.renderOrder = 9; });
            f._mesh = g; f._core = core; f._sheath = sheath; f._ring = ring;
            this.scene.add(g);
          }
          const flick = 0.76 + 0.24 * Math.sin(this.animTime * 42 + f.x * 5);
          f._core.material.opacity = 0.95 * a * flick;
          f._sheath.material.opacity = 0.44 * a * flick;
          f._ring.material.opacity = 0.72 * a;
          f._ring.scale.setScalar(0.85 + (1 - a) * 0.35);
          if (f._flare) {
            f._flare.material.opacity = 0.92 * a * flick;
            f._flare.scale.setScalar(0.72 + flick * 0.36);
          }
        }
      } else if (f.type === 'oreDeposit') {
        // V55 精修矿车归巢倾倒金晶：严守战争迷雾 + 去掉矿车驶离后滞空长棍 + 柔和炉口金辉与金粒飞溅
        const otx = Math.floor(f.x), oty = Math.floor(f.y);
        const oreSeen = w.spectating || (f.side && w.allied(w.localSide, f.side))
          || (w.inBounds(otx, oty) && w.fog[w.idx(otx, oty)] === 2);
        if (!oreSeen) {
          if (f._mesh) f._mesh.visible = false;
          continue;
        }
        const gyR = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        if (!f._done) {
          f._done = true;
          this.particles.ring(f.x, f.y, 0.22, 1.25, 0xffd258, 0.24);
          for (let i = 0; i < 10; i++) {
            const ang = Math.random() * Math.PI * 2;
            const sp = 0.7 + Math.random() * 1.25;
            this.particles.spawn({
              layer: 'spark',
              x: f.x + Math.cos(ang) * 0.34, y: gyR + 0.76 + Math.random() * 0.22, z: f.y + Math.sin(ang) * 0.34,
              vx: Math.cos(ang) * sp, vy: 1.5 + Math.random() * 1.35, vz: Math.sin(ang) * sp,
              life: 0.36 + Math.random() * 0.16, size: 0.095, sizeEnd: 0.02,
              col0: 0xffe89c, col1: 0xd98418, alpha: 0.72, grav: -5.8, bounce: true,
            });
          }
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          // 克制温润的炉口金辉（NormalBlending 低透明柔边，不触发 Bloom 死白过曝，且无僵硬滞空长棍）
          const glowTex = typeof document !== 'undefined' ? this.ensureHitGlowTex() : null;
          const glow = glowTex
            ? new THREE.Sprite(new THREE.SpriteMaterial({
                map: glowTex, color: 0xf0b238, transparent: true, opacity: 0.34, depthWrite: false,
              }))
            : new THREE.Mesh(
                new THREE.RingGeometry(0.18, 0.65, 24),
                new THREE.MeshBasicMaterial({ color: 0xf0b238, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
              );
          if (!glowTex) glow.rotation.x = -Math.PI / 2;
          glow.position.set(f.x, gyR + 0.96, f.y);
          glow.scale.setScalar(1.0);
          g.add(glow);
          g.traverse(o => { o.renderOrder = 9; });
          f._mesh = g; f._glow = glow;
          this.scene.add(g);
        }
        f._mesh.visible = true;
        const pulse = 0.85 + 0.15 * Math.sin(this.animTime * 22);
        if (f._glow) {
          f._glow.material.opacity = 0.32 * a * pulse;
          f._glow.scale.setScalar(0.84 + (1 - a) * 0.32);
        }
      } else if (f.type === 'landmarkPulse') {
        // PR #38 战略地标运作脉冲波（油井金波收益 / 战地医院 6 格翠绿医疗波）
        const gyL = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
        const isHosp = f.kind === 'hospital';
        const col = isHosp ? 0x4effb4 : 0xffd654;
        if (!f._done) {
          f._done = true;
          const n = isHosp ? 8 : 6;
          for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
            const rad = 0.6 + Math.random() * (isHosp ? 2.2 : 0.8);
            this.particles.spawn({
              layer: 'spark',
              x: f.x + Math.cos(ang) * rad, y: gyL + 0.45, z: f.y + Math.sin(ang) * rad,
              vx: Math.cos(ang) * 0.45, vy: 1.3 + Math.random() * 1.1, vz: Math.sin(ang) * 0.45,
              life: 0.55, size: 0.16, sizeEnd: 0.03,
              col0: 0xffffff, col1: col, alpha: 0.92, grav: 0.2,
            });
          }
        }
        if (!f._mesh) {
          const g = new THREE.Group();
          const innerR = isHosp ? 0.96 : 0.92;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(innerR, 1.0, 48),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(f.x, gyL + 0.09, f.y);
          ring.renderOrder = 8;
          g.add(ring);
          f._mesh = g; f._ring = ring;
          this.scene.add(g);
        }
        const k = 1 - a;
        const maxR = f.r || 2.3;
        f._ring.scale.setScalar(0.55 + k * (maxR - 0.55));
        f._ring.material.opacity = (isHosp ? 0.62 : 0.74) * a;
      } else if (f.type === 'spawn') {
        if (!f._done) {
          f._done = true;
          for (let i = 0; i < 6; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.spawn({
              layer: 'smoke', x: f.x + Math.cos(a) * 0.3, y: 0.15, z: f.y + Math.sin(a) * 0.3,
              vx: Math.cos(a) * 1.1, vy: 0.35 + Math.random() * 0.3, vz: Math.sin(a) * 1.1,
              life: 0.6 + Math.random() * 0.3, size: 0.2, sizeEnd: 0.6,
              col0: 0x8a8072, col1: 0x554e44, alpha: 0.3, grav: -0.1, drag: 2,
            });
          }
        }
      } else if (f.type === 'livingIcon') {
        // V53 极简头顶矢量动态微标（喇叭声波 speak / 惊叹号 alert / 欢呼星标 cheer / 音符 note / 金矿纯数字 ore）
        if (!f._mesh || f._dirty) {
          f._dirty = false;
          const tex = this.getLivingIconTexture(f.icon, f.color || '#62f2ff', f.label || '');
          if (!f._mesh) {
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
            sp.renderOrder = 25;
            f._mesh = sp;
            f._age = 0;
            this.scene.add(sp);
          } else {
            f._mesh.material.map = tex;
            f._mesh.material.needsUpdate = true;
            f._age = 0;
          }
        }
        f._age = (f._age || 0) + this.animDt;
        const follow = f.entityId != null ? w.entities.get(f.entityId) : null;
        const ix = (follow && !follow.dead) ? follow.x : f.x;
        const iz = (follow && !follow.dead) ? follow.y : f.y;
        const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(ix, iz)) : 0;
        const pop = f._age < 0.14 ? 0.45 + (f._age / 0.14) * 0.7 : 1 + Math.max(0, 0.24 - f._age) * 0.8;
        const pulse = f.icon === 'speak' ? 1 + Math.sin(this.animTime * 15) * 0.08 : f.icon === 'alert' ? 1 + Math.sin(this.animTime * 18) * 0.06 : 1;
        const isPill = f.icon === 'ore' && f.label;
        const sx = (isPill ? 1.55 : 0.92) * pop * pulse;
        const sy = (isPill ? 0.68 : 0.92) * pop * pulse;
        const bob = f.icon === 'cheer' || f.icon === 'note' ? Math.sin(this.animTime * 9) * 0.12 : 0;
        const rise = isPill ? Math.min(0.65, f._age * 0.48) : 0;
        f._mesh.scale.set(sx, sy, 1);
        f._mesh.position.set(ix, gy + (f.yOffset ?? 1.25) + bob + rise, iz);
        f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / Math.max(8, f.max * 0.28)));
      } else if (f.type === 'text') {
        // V55 战斗飘字严守战争迷雾 + 去重 + 局部(5.8格≤2)与全屏(≤3)上限，彻底告别交火叠罗汉与迷雾透视！
        const ttx = Math.floor(f.x), tty = Math.floor(f.y);
        const textSeen = w.spectating || w.replaying || (f.side && w.allied(w.localSide, f.side))
          || (w.inBounds(ttx, tty) && w.fog[w.idx(ttx, tty)] === 2);
        if (!textSeen) {
          if (f._mesh) f._mesh.visible = false;
          else f.ttl = 0;
          continue;
        }
        if (!f._mesh) {
          const label = locText(f.text);
          const near = [];
          const activeAll = [];
          let dup = false;
          for (let j = 0; j < w.fx.length; j++) {
            const o = w.fx[j];
            if (o === f || o.type !== 'text' || !o._mesh || o.ttl <= 4) continue;
            activeAll.push(o);
            const d = Math.hypot(o.x - f.x, o.y - f.y);
            if (d < 6.0 && o._label === label) { dup = true; break; }
            if (d < 5.8) near.push(o);
          }
          if (dup) { f.ttl = 0; continue; }
          if (near.length >= 2) {
            near.sort((a, b) => a.ttl - b.ttl);
            const drop = near.shift();
            if (drop) drop.ttl = Math.min(drop.ttl, 4);
          } else if (activeAll.length >= 3) {
            activeAll.sort((a, b) => a.ttl - b.ttl);
            const drop = activeAll.shift();
            if (drop) drop.ttl = Math.min(drop.ttl, 4);
          }
          const cv = document.createElement('canvas');
          cv.width = 400; cv.height = 68;
          const c = cv.getContext('2d');
          const fontPx = label.length > 10 ? 23 : 28;
          c.font = `800 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.lineJoin = 'round';
          c.strokeStyle = 'rgba(6, 13, 22, 0.94)';
          c.lineWidth = 6.0;
          c.strokeText(label, 200, 34);
          c.shadowColor = 'rgba(0,0,0,0.85)';
          c.shadowBlur = 5;
          c.fillStyle = f.color;
          c.fillText(label, 200, 34);
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
          sp.scale.set(3.25, 0.56, 1);
          sp.renderOrder = 24;
          f._mesh = sp;
          f._label = label;
          f._rise = 0;
          // 避让邻近飘字的垂直高度，保证清晰分行不重叠
          const usedSlot = near.some(o => (o._ySlot || 0) === 0) ? 1 : 0;
          f._ySlot = usedSlot;
          this.scene.add(sp);
        }
        f._mesh.visible = true;
        f._rise += this.animDt * 0.58;
        f._mesh.position.set(f.x, 1.12 + (f._ySlot || 0) * 0.72 + f._rise, f.y);
        f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / (f.max * 0.45)));
      } else if (f.type === 'muzzle') {
        if (!f._done) {
          f._done = true;
          const my = this.terrainField ? Math.max(0, this.terrainField.heightAt(f.x, f.y)) : 0;
          triggerWeaponMuzzle(this.particles, f, my);
          // PR #27 实弹炮塔开火向右侧抛射旋转黄铜弹壳
          if (this.casings && ['cannon', 'hcannon', 'apocW', 'railW', 'aamissile', 'hoverMg'].includes(f.weapon)) {
            this.casings.eject(f.x, my, f.y, f.dir || 0, f.weapon === 'hcannon' || f.weapon === 'apocW' ? 1.25 : 0.95);
          }
          // 灯池只给近处枪口焰用：远处火光抢爆灯池会让真正的爆炸丢灯光
          const near = this.cam && Math.hypot(f.x - this.cam.x, f.y - this.cam.y) < 20;
          if (f.big && near) {
            const light = this.boomLights.find(l => !l.visible);
            if (light) {
              light.position.set(f.x, my + (f.alt > 0 ? f.alt : 0.6), f.y);
              light.intensity = 5;
              light.distance = 6;
              light.visible = true;
              light.userData.ttl = 0.09;
            }
          }
        }
      } else if (f.type === 'beam' || f.type === 'tracer') {
        if (!f._mesh) {
          const beam = f.type === 'beam';
          const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 0.42, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? (beam ? 0.5 : 0.35), f.y2);
          f._mesh = buildSignatureBeam(this, f, p1, p2, this.ensureHitGlowTex());
          this.scene.add(f._mesh);
        }
        for (const child of f._mesh.children) child.material.opacity = child.userData.baseO * a;
      }
    }
    // 清理已结束的特效
    for (let i = w.fx.length - 1; i >= 0; i--) {
      const f = w.fx[i];
      if (f.ttl <= 0) {
        if (f._mesh) {
          this.disposeFxMesh(f);
          f._mesh = null;
        }
        this.meshedFx.delete(f);
        w.fx.splice(i, 1);
      } else if (f._mesh) this.meshedFx.add(f);
    }
    // 被截断挤出的特效：不再在 fx 列表里但 mesh 还挂在场景上，就地回收
    if (this.meshedFx.size) {
      const alive = new Set(w.fx);
      for (const f of this.meshedFx) {
        if (alive.has(f)) continue;
        this.disposeFxMesh(f);
        f._mesh = null;
        this.meshedFx.delete(f);
      }
    }
    // 爆炸灯衰减（秒级；暂停时冻结）
    for (const l of this.boomLights) {
      if (!l.visible) continue;
      if (frozen) continue;
      if ((l.userData.ttl -= this.frameDt) <= 0) { l.visible = false; l.intensity = 0; }
      else l.intensity *= Math.pow(0.02, this.frameDt);
    }
    // 瘫痪电弧池衰减（暂停时冻结）
    for (const a of this.stunArcs ?? []) {
      if (a.ttl > 0 && !frozen && (a.ttl -= this.frameDt) <= 0) a.line.visible = false;
    }
    // 冷却熔岩弹坑贴花平滑降温（白热 → 橙红 → 熄灭；暂停时冻结）
    for (const m of this.moltenPool ?? []) {
      if (!m || !m.visible) continue;
      if (!frozen) m.userData.ttl -= this.frameDt;
      if (m.userData.ttl <= 0) { m.visible = false; continue; }
      const k = m.userData.ttl / m.userData.max;
      m.material.opacity = Math.min(0.95, Math.pow(k, 1.35) * 0.96);
    }
    // PR #11：3D 物理反弹弹片 + 空中马赫电磁环 + 建筑延迟连环殉爆
    if (!frozen) {
      const dt = this.animDt ?? this.frameDt ?? 0;
      this.debris?.update(dt, this.particles);
      for (const s of this.machRings?.pool ?? []) {
        if (!s.mesh.visible) continue;
        if ((s.ttl -= dt) <= 0) { s.mesh.visible = false; continue; }
        const k = 1 - s.ttl / s.max;
        s.mesh.scale.setScalar(0.55 + k * 1.45);
        s.mat.opacity = (1 - k) * 0.85;
      }
      if (this.secondaryBooms?.length) {
        for (let i = this.secondaryBooms.length - 1; i >= 0; i--) {
          const sb = this.secondaryBooms[i];
          if ((sb.delay -= dt) <= 0) {
            this.particles?.explosion?.(sb.x, sb.y, sb.r, false);
            this.debris?.burst(sb.x, 0.45, sb.y, 4, 0.9, true);
            this.addShake(0.18);
            this.secondaryBooms.splice(i, 1);
          }
        }
      }
    }
  }

  // 换绑新世界（开局重开所选地图）：重建地形层、清空实体网格与弹道/拖尾状态
  setWorld(world) {
    for (const f of this.meshedFx) this.disposeFxMesh(f);
    this.meshedFx.clear();
    this.particles.reset();
    this.debris?.reset();
    this.flock?.reset();
    this.casings?.reset();
    this.waterRipples?.reset();
    if (this.machRings) for (const s of this.machRings.pool) s.mesh.visible = false;
    if (this.secondaryBooms) this.secondaryBooms.length = 0;
    this.trauma = 0;
    for (const l of this.boomLights) { l.visible = false; l.intensity = 0; }
    for (const a of this.stunArcs ?? []) { a.line.visible = false; a.ttl = 0; }
    for (const layer of this.terrainLayers) {
      this.scene.remove(layer);
      layer.traverse(m => {
        if (m.isInstancedMesh) m.dispose();
        if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
        for (const mat of mats) {
          if (!mat) continue;
          if (mat.map && !mat.map.userData?.shared) mat.map.dispose();
          if (!mat.userData?.shared) mat.dispose();
        }
      });
    }
    this.arena = null;
    for (const entry of this.bridgeVisuals ?? []) {
      this._clearBridgeDebris(entry);
      this._clearBridgePlanks(entry);
      for (const m of entry.ruinedExtra ?? []) {
        this.scene.remove(m);
        m.geometry?.dispose();
        if (m.material && m.material !== this.waterMat) m.material.dispose();
      }
      if (entry.bar) {
        this.scene.remove(entry.bar);
        entry.bar.material?.map?.dispose();
        entry.bar.material?.dispose();
      }
    }
    this.bridgeVisuals = [];
    this.terrainLayers.length = 0;
    for (const rec of this.meshMap.values()) this.disposeEntity(rec);
    this.meshMap.clear();
    this.unitBatches.reset();
    for (const ring of this.markerPool) {
      this.scene.remove(ring);
      this.disposeModel(ring);
    }
    this.markerPool.length = 0;
    this._bzItem = null; this._bzTick = -999; // 建造蒙版重建（tickCount 回绕防陈旧蒙版）
    this.trailMap.clear();
    this.projMeshMap?.clear();
    this.projPool?.forEach(m => { m.visible = false; });
    this.lastFogTick = -1;
    for (const m of this.crateMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.crateMeshes?.clear();
    for (const m of this.zoneRings ?? []) { this.scene.remove(m); this.disposeModel(m); }
    if (this.zoneRings) this.zoneRings.length = 0;
    if (this.powerAimRing) this.powerAimRing.visible = false;
    if (this.superAimRing) this.superAimRing.visible = false;
    if (this.ghostLinkGroup) this.ghostLinkGroup.visible = false;
    if (this.hoverRing) this.hoverRing.visible = false;
    if (this.hoverRangeRing) this.hoverRangeRing.visible = false;
    for (const r of this.rrPool || []) { if (r?.g) r.g.visible = false; }
    if (this.buildZonePlane) {
      this.buildZonePlane.visible = false;
      if (this._bzW !== world.w || this._bzH !== world.h) {
        this.scene.remove(this.buildZonePlane);
        this.buildZonePlane.geometry?.dispose();
        this.buildZonePlane.material?.dispose();
        this.buildZoneTex?.dispose();
        this.buildZonePlane = null;
        this.buildZoneTex = null;
        this.buildZoneCv = null;
      }
    }
    for (const r of this.rallyPool || []) { r.line.visible = r.beacon.visible = false; }
    if (this.formationGroup) {
      this.scene.remove(this.formationGroup);
      this.disposeModel(this.formationGroup);
      this.formationGroup = null;
      this.formationLine = null;
      this.formationArcLine = null;
      this.formationArrow = null;
      this.formationSlots = null;
    }
    for (const m of this.pingMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.pingMeshes?.clear();
    for (const m of this.smokeMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.smokeMeshes?.clear();
    for (const m of this.dangerPool ?? []) {
      this.scene.remove(m.g);
      this.disposeModel(m.g);
      if (m.labelSp) {
        this.scene.remove(m.labelSp);
        m.labelSp.material?.map?.dispose();
        m.labelSp.material?.dispose();
      }
    }
    if (this.dangerPool) this.dangerPool.length = 0;
    if (this.qGroup) {
      for (const l of this._qLinePool || []) {
        this.qGroup.remove(l);
        l.geometry?.dispose();
      }
      for (const m of this._qRingPool || []) this.qGroup.remove(m);
      for (const m of this._qDotPool || []) this.qGroup.remove(m);
      if (this._qLinePool) this._qLinePool.length = 0;
      if (this._qRingPool) this._qRingPool.length = 0;
      if (this._qDotPool) this._qDotPool.length = 0;
      for (let i = this.qGroup.children.length - 1; i >= 0; i--) {
        const c = this.qGroup.children[i];
        this.qGroup.remove(c);
        if (c.geometry && c.geometry !== this._qWpGeo && c.geometry !== this._qDotGeo) c.geometry.dispose();
        if (c.material && !this._qKeepMats?.has(c.material)) c.material.dispose();
      }
      this._qLastSig = '';
    }
    for (const m of this.wildfireMeshes?.values() ?? []) { this._disposeWildfire(m); }
    this.wildfireMeshes?.clear();
    for (const m of this.stumpMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.stumpMeshes?.clear();
    for (const m of this.mineMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.mineMeshes?.clear();
    if (this.wildfireLight) this.wildfireLight.visible = false;
    this.wrecksMgr?.reset();
    this.constructRigs?.reset();
    this.floatText?.reset();
    this.strategicIcons?.reset();
    if (this.craterRingPool) for (const item of this.craterRingPool) item.g.visible = false;
    if (this.craterMeshPool) for (const item of this.craterMeshPool) item.g.visible = false;
    if (this.superSpirePool) for (const item of this.superSpirePool) item.g.visible = false;
    if (this.superAftermaths) this.superAftermaths.length = 0;
    if (this.superAftermathPool) for (const item of this.superAftermathPool) item.g.visible = false;
    if (this.burningPatches) this.burningPatches.length = 0;
    if (this.burningPatchPool) for (const item of this.burningPatchPool) item.g.visible = false;
    if (this.supportTetherPool) for (const item of this.supportTetherPool) item.g.visible = false;
    this.livingActors?.reset();
    if (this._livingIconTexCache) {
      for (const tex of this._livingIconTexCache.values()) tex?.dispose?.();
      this._livingIconTexCache.clear();
    }
    this._livingWinCelebrated = false;
    // 回收弹坑/熔岩/履带池，避免换局后着色器仍采样旧局已释放的 uFogMap
    for (const pool of [this.scorchPool, this.moltenPool, this.trackPool]) {
      if (!pool) continue;
      for (const m of pool) {
        if (!m) continue;
        this.scene.remove(m);
        m.geometry?.dispose();
        m.material?.dispose();
      }
      pool.length = 0;
    }
    this.scorchCursor = 0;
    this.moltenCursor = 0;
    this.trackCursor = 0;
    this.ambientT = 0;
    if (this.ghostRoot) {
      this.ghostRoot.visible = false;
      this.ensureGhostModel(null);
    }
    this.worldFog?.tex?.dispose();
    this.worldFog = null;
    this.terrainSplat?.tex?.dispose();
    this.terrainSplat = null;
    this.terrainField = null;
    this._snapCam = true;
    this.world = world;
    this.buildFogPlane();
    this.buildGround();
    this.buildWater();
    this.buildDeco();
    if (this.world?.craters?.length) {
      for (const c of this.world.craters) this.spawnScorch(c.x, c.y, Math.min(3.4, c.r * 1.45), false);
    }
    this.scenic?.rebuild(this.world, this.terrainField, this.worldFog?.uniforms, this.terrainEnvUniforms);
  }

  setTimeOfDay(tod, pinned = true) { this.scenic?.setTimeOfDay(tod, pinned); }
  setWeather(weather, pinned = true) { this.scenic?.setWeather(weather, pinned); }

  setColorblindMode(enabled) {
    const res = applyColorblindPalette(enabled);
    this.strategicIcons?.clearTextureCache?.();
    for (const rec of this.meshMap?.values?.() || []) {
      rec.lastHp = -1;
    }
    return res;
  }

  // 持久弹坑焦痕 + 炽热冷却熔岩核（环形池均自动采样世界坐标迷雾，绝不穿雾）
  spawnScorch(x, y, radius = 1.2, hot = true) {
    if (!this.scorchTex || !this.scorchPool) return;
    const baseY = this.terrainField ? this.terrainField.heightAt(x, y) : 0;
    let m = this.scorchPool[this.scorchCursor];
    if (!m) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.scorchTex, transparent: true, opacity: 0.84, depthWrite: false,
      });
      if (this.worldFog) applyWorldFog(mat, this.worldFog.uniforms);
      m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      this.scene.add(m);
      this.scorchPool[this.scorchCursor] = m;
    }
    const rot = Math.random() * Math.PI * 2;
    this.scorchCursor = (this.scorchCursor + 1) % 44;
    m.position.set(x, baseY + 0.024, y);
    m.rotation.z = rot;
    m.scale.setScalar(radius);
    m.visible = true;

    if (hot && this.moltenTex && this.moltenPool) {
      let glow = this.moltenPool[this.moltenCursor];
      if (!glow) {
        const gMat = new THREE.MeshBasicMaterial({
          map: this.moltenTex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        if (this.worldFog) applyWorldFog(gMat, this.worldFog.uniforms);
        glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), gMat);
        glow.rotation.x = -Math.PI / 2;
        glow.renderOrder = 3;
        this.scene.add(glow);
        this.moltenPool[this.moltenCursor] = glow;
      }
      this.moltenCursor = (this.moltenCursor + 1) % 24;
      glow.position.set(x, baseY + 0.032, y);
      glow.rotation.z = rot;
      glow.scale.setScalar(radius * 0.78);
      glow.userData.max = 4.2;
      glow.userData.ttl = 4.2;
      glow.material.opacity = 0.95;
      glow.visible = true;
    }
  }

  // PR #27 地形自适应持久装甲车辙 / 机甲脚印 / 战损漏油渍（环形池 240 枚 + 45 秒自然风化淡出）
  stampTrack(x, y, dir, scale = 0.85, opts = null) {
    if (!this.trackTex || !this.trackPool) return;
    const baseY = this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0;
    const tile = this.world?.tileAt(Math.floor(x), Math.floor(y)) ?? T.GRASS;
    const st = trackStyleForTile(tile, this.world?.mapType, this.scenic?.weather);
    let m = this.trackPool[this.trackCursor];
    if (!m) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.trackTex, color: st.tint, transparent: true, opacity: st.opacity, depthWrite: false,
      });
      if (this.worldFog) applyWorldFog(mat, this.worldFog.uniforms);
      m = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.78), mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      this.scene.add(m);
      this.trackPool[this.trackCursor] = m;
    }
    this.trackCursor = (this.trackCursor + 1) % 240;
    const isOil = !!opts?.oil;
    const isMech = !!opts?.mech;
    m.material.color.setHex(isOil ? 0x101318 : isMech ? 0x1e1a16 : st.tint);
    const baseOp = isOil ? 0.68 : opts?.sharp ? Math.min(0.84, st.opacity + 0.16) : st.opacity;
    m.material.opacity = baseOp;
    m.userData.baseOp = baseOp;
    m.userData.age = 0;
    m.position.set(x, baseY + 0.018, y);
    m.rotation.z = -dir;
    m.scale.set(isMech ? scale * 0.82 : scale, isOil ? scale * 0.72 : scale, 1);
    m.visible = true;
  }

  // 生态动态环境微粒：阳光微尘/峡谷火星 + 矿晶偶发闪光 + 河谷晨雾轻缕（严守战争迷雾，零透视）
  syncAmbient() {
    if (!(this.animDt > 0) || !this.particles || !this.viewCam) return;
    const budget = this.quality?.particleBudget ?? 1;
    if (budget < 0.4) return;
    this.ambientT = (this.ambientT ?? 0) - this.animDt;
    if (this.ambientT > 0) return;
    this.ambientT = (0.14 + Math.random() * 0.10) / Math.max(0.5, budget);

    const w = this.world;
    const cx = this.viewCam.x, cz = this.viewCam.y;
    const span = Math.min(20, Math.max(10, (this.viewCam.dist ?? 24) * 0.62));
    const isSeen = (tx, ty) => w.inBounds(tx, ty) && (w.spectating || w.fog[w.idx(tx, ty)] === 2);

    // 1) 随风飘浮的阳光尘粒 / 玄武峡谷余烬火星
    const ax = cx + (Math.random() - 0.5) * span * 2;
    const az = cz + (Math.random() - 0.5) * span * 2;
    if (isSeen(Math.floor(ax), Math.floor(az))) {
      const map = w.mapType || 'standard';
      const isEmber = map === 'maze';
      this.particles.spawn({
        layer: isEmber ? 'spark' : 'add',
        x: ax, y: 0.4 + Math.random() * 2.8, z: az,
        vx: 0.45 + Math.random() * 0.45, vy: isEmber ? 0.25 + Math.random() * 0.35 : (Math.random() - 0.42) * 0.16, vz: 0.18 + Math.random() * 0.25,
        life: 2.2 + Math.random() * 1.4,
        size: isEmber ? 0.11 : 0.13, sizeEnd: isEmber ? 0.03 : 0.08,
        col0: isEmber ? 0xffb85c : (map === 'river' || map === 'arctic') ? 0xd8f4ff : map === 'urban' ? 0xffd2a8 : 0xfff0c8,
        col1: isEmber ? 0xff5a18 : (map === 'river' || map === 'arctic') ? 0x8cc8e0 : map === 'urban' ? 0xb49078 : 0xd8b878,
        alpha: isEmber ? 0.72 : 0.34,
      });
    }

    // 2) 抽样视野内矿床/水域：矿晶偶发微闪 + 河谷水面薄雾轻飘
    for (let tries = 0; tries < 5; tries++) {
      const tx = Math.floor(cx + (Math.random() - 0.5) * span * 1.8);
      const ty = Math.floor(cz + (Math.random() - 0.5) * span * 1.8);
      if (!isSeen(tx, ty)) continue;
      const tile = w.tiles[w.idx(tx, ty)];
      if (tile === T.ORE) {
        this.particles.spawn({
          layer: 'spark',
          x: tx + 0.2 + Math.random() * 0.6, y: 0.22 + Math.random() * 0.35, z: ty + 0.2 + Math.random() * 0.6,
          vx: (Math.random() - 0.5) * 0.15, vy: 0.25 + Math.random() * 0.2, vz: (Math.random() - 0.5) * 0.15,
          life: 0.55 + Math.random() * 0.35, size: 0.20, sizeEnd: 0.02,
          col0: 0xffffff, col1: 0xffd058, alpha: 0.92,
        });
        break;
      }
      if (tile === T.WATER) {
        this.particles.spawn({
          layer: 'smoke',
          x: tx + Math.random(), y: 0.05 + Math.random() * 0.18, z: ty + Math.random(),
          vx: 0.35 + Math.random() * 0.28, vy: 0.06 + Math.random() * 0.06, vz: (Math.random() - 0.5) * 0.18,
          life: 2.6 + Math.random() * 1.4, size: 0.75, sizeEnd: 1.85,
          col0: 0xd4eaf6, col1: 0x9ec0d4, alpha: 0.16,
        });
        break;
      }
    }
  }

  // 特效 mesh 统一回收：飘字纹理独享需释放；递归遍历嵌套组（蘑菇云/离子炮/弹头）；Sprite 不销毁内置几何体
  disposeFxMesh(f) {
    const m = f._mesh;
    if (!m) return;
    this.scene.remove(m);
    const mats = new Set();
    m.traverse(o => {
      if (o.isSprite) {
        if (o.material?.map && o.material.map !== this.hitGlowTex && !o.material.map?.userData?.shared) o.material.map.dispose();
        if (o.material) mats.add(o.material);
      } else if (o.isMesh || o.isLine) {
        if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
        if (o.material) mats.add(o.material);
      }
    });
    for (const mat of mats) {
      if (!mat.userData?.shared) mat.dispose();
    }
  }

  // 瘫痪单位/磁暴线圈随机小电弧（复用 6 段折线，对象池上限 6 条）
  spawnStunArc(x, y, baseY = 0.25) {
    this.stunArcs ??= [];
    let arc = this.stunArcs.find(a => a.ttl <= 0);
    if (!arc) {
      if (this.stunArcs.length >= 6) arc = this.stunArcs[0];
      else {
        arc = { line: new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })), ttl: 0 };
        this.scene.add(arc.line);
        this.stunArcs.push(arc);
      }
    }
    const pts = [];
    for (let i = 0; i <= 4; i++) {
      pts.push(new THREE.Vector3(x + (Math.random() - 0.5) * 0.7, baseY + Math.random() * 0.5, y + (Math.random() - 0.5) * 0.7));
    }
    arc.line.geometry.setFromPoints(pts);
    arc.line.visible = true;
    arc.line.material.opacity = 0.85;
    arc.ttl = 0.12;
  }

  stretchBetween(mesh, p1, p2) {
    const mid = this._stretchMid ??= new THREE.Vector3();
    mid.addVectors(p1, p2).multiplyScalar(0.5);
    mesh.position.copy(mid);
    mesh.scale.y = p1.distanceTo(p2);
    mesh.lookAt(p2);
    mesh.rotateX(Math.PI / 2);
  }

  addShake(a) {
    if (!this.lowfx) this.trauma = Math.min(1, this.trauma + a);
  }

  // ---------- PR #41 建造范围全息战术网格（placing 时清晰勾勒 margin-2 可建格网与发光外廓线） ----------
  syncBuildZone(item) {
    const w = this.world;
    const CELL = 6;
    if (!this.buildZoneCv) {
      this._bzW = w.w; this._bzH = w.h;
      this.buildZoneCv = document.createElement('canvas');
      this.buildZoneCv.width = w.w * CELL; this.buildZoneCv.height = w.h * CELL;
      this.buildZoneTex = new THREE.CanvasTexture(this.buildZoneCv);
      this.buildZoneTex.magFilter = THREE.NearestFilter;
      this.buildZoneTex.minFilter = THREE.LinearFilter;
      this.buildZonePlane = new THREE.Mesh(
        new THREE.PlaneGeometry(w.w, w.h),
        new THREE.MeshBasicMaterial({ map: this.buildZoneTex, transparent: true, opacity: 0.46, depthWrite: false }),
      );
      this.buildZonePlane.rotation.x = -Math.PI / 2;
      this.buildZonePlane.position.set(w.w / 2, 0.055, w.h / 2);
      this.buildZonePlane.renderOrder = 4;
      this.buildZonePlane.visible = false;
      this.scene.add(this.buildZonePlane);
    }
    if (!item) { this.buildZonePlane.visible = false; this._bzItem = null; return; }
    // 进入放置或每 90 tick（有新建筑落成会改变范围）重建高清格网蒙版
    if (this._bzItem !== item || w.tickCount - (this._bzTick ?? -999) >= 90) {
      this._bzItem = item; this._bzTick = w.tickCount;
      const c = this.buildZoneCv.getContext('2d');
      c.clearRect(0, 0, this.buildZoneCv.width, this.buildZoneCv.height);
      const bs = w.buildingsOf(w.localSide);
      const valid = new Uint8Array(w.w * w.h);
      for (let ty = 0; ty < w.h; ty++) {
        for (let tx = 0; tx < w.w; tx++) {
          const i = w.idx(tx, ty);
          if (w.tiles[i] !== T.GRASS || w.bgrid[i] !== -1) continue;
          for (const b of bs) {
            const gapX = Math.max(0, Math.max(tx - (b.tx + b.w), b.tx - (tx + 1)));
            const gapY = Math.max(0, Math.max(ty - (b.ty + b.h), b.ty - (ty + 1)));
            if (Math.max(gapX, gapY) <= ECON.placeMargin) { valid[i] = 1; break; }
          }
        }
      }
      const isValid = (x, y) => x >= 0 && y >= 0 && x < w.w && y < w.h && valid[y * w.w + x] === 1;
      for (let ty = 0; ty < w.h; ty++) {
        for (let tx = 0; tx < w.w; tx++) {
          if (!valid[ty * w.w + tx]) continue;
          const px = tx * CELL, py = ty * CELL;
          c.fillStyle = 'rgba(56, 224, 152, 0.045)';
          c.fillRect(px, py, CELL, CELL);
          // 细密柔和内部格网（不喧宾夺主）
          c.fillStyle = 'rgba(92, 236, 186, 0.16)';
          c.fillRect(px, py, CELL, 1);
          c.fillRect(px, py, 1, CELL);
          // 清晰外廓战术边界（材质 NormalBlending×0.44 柔和呈现，无加色泛白）
          c.fillStyle = 'rgba(112, 248, 200, 0.96)';
          if (!isValid(tx, ty - 1)) c.fillRect(px, py, CELL, 1.5);
          if (!isValid(tx, ty + 1)) c.fillRect(px, py + CELL - 1.5, CELL, 1.5);
          if (!isValid(tx - 1, ty)) c.fillRect(px, py, 1.5, CELL);
          if (!isValid(tx + 1, ty)) c.fillRect(px + CELL - 1.5, py, 1.5, CELL);
        }
      }
      this.buildZoneTex.needsUpdate = true;
    }
    // 鼠标在地图上主动选址时清晰可见，移回 HUD/激战态时自动柔化不抢戏
    this.buildZonePlane.material.opacity = this.game?.mouseTile ? 0.50 : 0.28;
    this.buildZonePlane.visible = true;
  }

  syncMarkers() {
    const { markers, paused } = this.game;
    let count = 0;
    for (const marker of markers) {
      if (!paused) marker.ttl--;
      if (marker.ttl <= 0) continue;
      let ring = this.markerPool[count];
      if (!ring) {
        ring = new THREE.Mesh(
          new THREE.RingGeometry(0.2, 0.28, 24),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        // 下落战术指令信标锥 + 旋转内圈战术菱环（强化右击下令微手感）
        const pin = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.28, 4),
          new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
        );
        pin.rotation.x = -Math.PI / 2; // 抵消父环 -PI/2 旋转并让锥尖朝下
        pin.renderOrder = 7;
        const inner = new THREE.Mesh(
          new THREE.RingGeometry(0.08, 0.13, 4),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }),
        );
        inner.renderOrder = 7;
        ring.add(pin, inner);
        ring.userData.pin = pin;
        ring.userData.inner = inner;
        this.markerPool.push(ring);
        this.scene.add(ring);
      }
      const alpha = marker.ttl / marker.max;
      const colorHex = marker.type === 'attack' ? 0xff7b72
        : marker.type === 'patrol' ? 0x5ef2ff
        : marker.type === 'special' ? 0xffd65c
        : 0x7ee787;
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(marker.x, marker.y)) : 0;
      ring.visible = true;
      ring.position.set(marker.x, gy + 0.07, marker.y);
      ring.scale.setScalar(0.5 + (1 - alpha) * 1.6);
      ring.material.color.setHex(colorHex);
      ring.material.opacity = alpha;
      if (ring.userData.pin) {
        const drop = Math.max(0, (alpha - 0.35) / 0.65);
        ring.userData.pin.position.set(0, 0, 0.16 + drop * 0.55);
        ring.userData.pin.material.color.setHex(colorHex);
        ring.userData.pin.material.opacity = Math.min(1, alpha * 1.35);
      }
      if (ring.userData.inner) {
        ring.userData.inner.rotation.z = (1 - alpha) * 3.8;
        ring.userData.inner.material.color.setHex(colorHex);
        ring.userData.inner.material.opacity = alpha * 0.9;
      }
      markers[count++] = marker;
    }
    markers.length = count;
    for (let index = count; index < this.markerPool.length; index++) this.markerPool[index].visible = false;
  }

  // V216: 超级武器基地 3D 实景充能光柱与反向自转电容环（严守战争迷雾，零泄漏共享几何体池）
  _getPowerWarnGeos() {
    if (!this._powerWarnGeos) {
      const diamond = new THREE.OctahedronGeometry(0.24, 0);
      const halo = new THREE.RingGeometry(0.32, 0.44, 4);
      diamond.userData.shared = true;
      halo.userData.shared = true;
      this._powerWarnGeos = { diamond, halo };
    }
    return this._powerWarnGeos;
  }

  _getRepairScanGeos() {
    if (!this._repairScanGeos) {
      const baseRing = new THREE.RingGeometry(0.86, 1.0, 28);
      const scanBand = new THREE.CylinderGeometry(0.96, 0.96, 0.16, 28, 1, true);
      baseRing.userData.shared = true;
      scanBand.userData.shared = true;
      this._repairScanGeos = { baseRing, scanBand };
    }
    return this._repairScanGeos;
  }

  _getOverclockAuraGeos() {
    if (!this._overclockAuraGeos) {
      const hex = new THREE.RingGeometry(0.76, 0.92, 6);
      const arc = new THREE.RingGeometry(0.96, 1.08, 12, 1, 0, Math.PI * 0.42);
      hex.userData.shared = true;
      arc.userData.shared = true;
      this._overclockAuraGeos = { hex, arc };
    }
    return this._overclockAuraGeos;
  }

  _getFuelHazardGeos() {
    if (!this._fuelHazardGeos) {
      const rim = new THREE.RingGeometry(0.93, 1.0, 36);
      const fill = new THREE.CircleGeometry(0.93, 36);
      rim.userData.shared = true;
      fill.userData.shared = true;
      this._fuelHazardGeos = { rim, fill };
    }
    return this._fuelHazardGeos;
  }

  _getHeroUltGeos() {
    if (!this._heroUltGeos) {
      const outer = new THREE.RingGeometry(0.86, 1.0, 4);
      const inner = new THREE.RingGeometry(0.68, 0.78, 4);
      outer.userData.shared = true;
      inner.userData.shared = true;
      this._heroUltGeos = { outer, inner };
    }
    return this._heroUltGeos;
  }

  _getBunkerOverwatchGeos() {
    if (!this._bunkerOverwatchGeos) {
      const rim = new THREE.RingGeometry(0.965, 1.0, 48);
      const base = new THREE.RingGeometry(0.86, 1.0, 4);
      rim.userData.shared = true;
      base.userData.shared = true;
      this._bunkerOverwatchGeos = { rim, base };
    }
    return this._bunkerOverwatchGeos;
  }

  _getDebuffRingGeos() {
    if (!this._debuffRingGeos) {
      const arc = new THREE.RingGeometry(0.88, 1.04, 8, 1, 0, Math.PI * 0.46);
      const inner = new THREE.RingGeometry(0.66, 0.74, 16);
      arc.userData.shared = true;
      inner.userData.shared = true;
      this._debuffRingGeos = { arc, inner };
    }
    return this._debuffRingGeos;
  }

  _getUpgradeAuraGeos() {
    if (!this._upgradeAuraGeos) {
      const outer = new THREE.RingGeometry(0.86, 1.0, 8);
      const inner = new THREE.RingGeometry(0.68, 0.78, 8);
      const bolt = new THREE.PlaneGeometry(0.24, 0.08);
      outer.userData.shared = true;
      inner.userData.shared = true;
      bolt.userData.shared = true;
      this._upgradeAuraGeos = { outer, inner, bolt };
    }
    return this._upgradeAuraGeos;
  }

  _getParachuteGeos() {
    if (!this._parachuteGeos) {
      const canopy = new THREE.SphereGeometry(1.18, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
      const rim = new THREE.TorusGeometry(1.14, 0.055, 6, 18);
      const crate = new THREE.BoxGeometry(0.66, 0.52, 0.66);
      const cord = new THREE.CylinderGeometry(0.022, 0.022, 1.85, 5);
      const lzRing = new THREE.RingGeometry(0.76, 0.96, 24);
      canopy.userData.shared = true;
      rim.userData.shared = true;
      crate.userData.shared = true;
      cord.userData.shared = true;
      lzRing.userData.shared = true;
      this._parachuteGeos = { canopy, rim, crate, cord, lzRing };
    }
    return this._parachuteGeos;
  }

  _getIronShellGeos() {
    if (!this._ironShellGeos) {
      const dome = new THREE.SphereGeometry(1, 18, 12);
      const ring = new THREE.RingGeometry(0.92, 1.06, 28);
      dome.userData.shared = true;
      ring.userData.shared = true;
      this._ironShellGeos = { dome, ring };
    }
    return this._ironShellGeos;
  }

  _getSiegePadGeos() {
    if (!this._siegePadGeos) {
      const ring = new THREE.RingGeometry(0.56, 0.72, 8);
      const tick = new THREE.PlaneGeometry(0.28, 0.09);
      ring.userData.shared = true;
      tick.userData.shared = true;
      this._siegePadGeos = { ring, tick };
    }
    return this._siegePadGeos;
  }

  _getSuperAftermathGeos() {
    if (!this._superAftermathGeos) {
      const disc = new THREE.CircleGeometry(1, 40);
      // 精细锐利战术辐射/电离边界细环，避免粗硬实心白圈遮挡地面肌理
      const ring = new THREE.RingGeometry(0.962, 1.0, 48);
      const innerRing = new THREE.RingGeometry(0.555, 0.585, 40);
      disc.userData.shared = true;
      ring.userData.shared = true;
      innerRing.userData.shared = true;
      this._superAftermathGeos = { disc, ring, innerRing };
    }
    return this._superAftermathGeos;
  }

  spawnSuperAftermath(kind, x, y, r = 4.2) {
    const state = createSuperAftermathState(kind, x, y, r);
    if (!state) return null;
    this.superAftermaths ??= [];
    if (this.superAftermaths.length >= 6) this.superAftermaths.shift();
    this.superAftermaths.push(state);
    return state;
  }

  syncSuperAftermaths(w, dt = 0) {
    this.superAftermaths ??= [];
    this.superAftermathPool ??= [];
    if (!this.superAftermaths.length) {
      for (const item of this.superAftermathPool) item.g.visible = false;
      return;
    }
    const step = Math.max(0, Math.min(0.1, dt || 0));
    for (let i = this.superAftermaths.length - 1; i >= 0; i--) {
      this.superAftermaths[i].age += step;
      if (this.superAftermaths[i].age >= this.superAftermaths[i].duration) {
        this.superAftermaths.splice(i, 1);
      }
    }
    const geos = this.superAftermaths.length ? this._getSuperAftermathGeos() : null;
    const obsVis = !!(w?.spectating || w?.replaying);
    const fullVis = !w || hasFullVision(w);
    const povSide = obsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
    for (let i = 0; i < this.superAftermaths.length; i++) {
      const a = this.superAftermaths[i];
      let item = this.superAftermathPool[i];
      if (!item) {
        const g = new THREE.Group();
        const disc = new THREE.Mesh(
          geos.disc,
          new THREE.MeshBasicMaterial({
            ...(this.contactTex ? { map: this.contactTex } : {}),
            color: 0x7cff52, transparent: true, opacity: 0.34,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.055;
        disc.renderOrder = 4;
        const ring = new THREE.Mesh(
          geos.ring,
          new THREE.MeshBasicMaterial({
            color: 0xc8ff48, transparent: true, opacity: 0.55,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.075;
        ring.renderOrder = 5;
        const innerRing = new THREE.Mesh(
          geos.innerRing,
          new THREE.MeshBasicMaterial({
            color: 0x26e668, transparent: true, opacity: 0.44,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        innerRing.rotation.x = -Math.PI / 2;
        innerRing.position.y = 0.085;
        innerRing.renderOrder = 5;
        const coreDisc = new THREE.Mesh(
          geos.disc,
          new THREE.MeshBasicMaterial({
            ...(this.contactTex ? { map: this.contactTex } : {}),
            color: 0xc8ff48, transparent: true, opacity: 0.36,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        coreDisc.rotation.x = -Math.PI / 2;
        coreDisc.position.y = 0.068;
        coreDisc.renderOrder = 4;
        g.add(disc, coreDisc, ring, innerRing);
        this.scene.add(g);
        item = { g, disc, coreDisc, ring, innerRing };
        this.superAftermathPool.push(item);
      }
      const vis = fullVis || (w?.fogAt ? w.fogAt(povSide, Math.floor(a.x), Math.floor(a.y)) >= 1 : true);
      if (!vis) {
        item.g.visible = false;
        continue;
      }
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(a.x, a.y)) : 0;
      const remain = Math.max(0, a.duration - a.age);
      const fade = remain < 5.0 ? remain / 5.0 : Math.min(1, a.age / 0.65);
      const pulse = 0.86 + 0.14 * Math.sin(this.animTime * 2.9 + i * 1.7);
      const cfg = a.cfg;
      item.g.visible = true;
      item.g.position.set(a.x, gy, a.y);
      item.disc.scale.setScalar(a.r * (0.98 + 0.04 * pulse));
      item.disc.material.color.setHex(cfg.outerHex);
      item.disc.material.opacity = 0.44 * fade * pulse;
      item.coreDisc.scale.setScalar(a.r * (0.56 + 0.06 * pulse));
      item.coreDisc.material.color.setHex(cfg.innerHex);
      item.coreDisc.material.opacity = 0.42 * fade * pulse;
      item.ring.scale.setScalar(a.r * (0.96 + 0.04 * pulse));
      item.ring.rotation.z = this.animTime * (a.kind === 'ion' ? 0.55 : -0.35) + i;
      item.ring.material.color.setHex(cfg.ringHex);
      item.ring.material.opacity = 0.36 * fade * pulse;
      item.innerRing.scale.setScalar(a.r * (0.85 + 0.08 * Math.sin(this.animTime * 4.2 + i)));
      item.innerRing.rotation.z = -this.animTime * (a.kind === 'ion' ? 0.9 : 0.45);
      item.innerRing.material.color.setHex(cfg.innerHex);
      item.innerRing.material.opacity = 0.28 * fade;
      if (step > 0 && (a.sparkT -= step) <= 0 && fade > 0.15) {
        a.sparkT = cfg.sparkRate * (0.8 + Math.random() * 0.45);
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.sqrt(Math.random()) * a.r * 0.82;
        const sx = a.x + Math.cos(ang) * dist;
        const sz = a.y + Math.sin(ang) * dist;
        const sgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(sx, sz)) : gy;
        this.particles?.spawn?.({
          layer: a.kind === 'ion' ? 'spark' : 'smoke',
          x: sx, y: sgy + 0.18, z: sz,
          vx: (Math.random() - 0.5) * (a.kind === 'ion' ? 1.2 : 0.35),
          vy: a.kind === 'ion' ? (1.4 + Math.random() * 1.8) : (0.55 + Math.random() * 0.75),
          vz: (Math.random() - 0.5) * (a.kind === 'ion' ? 1.2 : 0.35),
          life: a.kind === 'ion' ? 0.38 : 1.15,
          size: a.kind === 'ion' ? 0.18 : 0.28,
          sizeEnd: a.kind === 'ion' ? 0.03 : 0.72,
          col0: cfg.emberCol0, col1: cfg.emberCol1,
          alpha: (a.kind === 'ion' ? 0.92 : 0.48) * fade,
          drag: 1.5, grav: a.kind === 'ion' ? -1.8 : 0.12,
        });
      }
    }
    for (let i = this.superAftermaths.length; i < this.superAftermathPool.length; i++) {
      this.superAftermathPool[i].g.visible = false;
    }
  }

  // V240 持续 3D 凝固汽油燃烧区（复用共享圆盘几何体，邻近 1.25 格内自动延寿合并，最多同时 10 处零显存泄漏）
  spawnBurningPatch(x, y, r = 1.6, duration = 6.5) {
    const next = createBurningPatchState(x, y, r, duration);
    if (!next) return null;
    this.burningPatches ??= [];
    const existing = this.burningPatches.find(p => Math.hypot(p.x - next.x, p.y - next.y) <= 1.25);
    if (existing) {
      existing.age = 0;
      existing.duration = Math.max(existing.duration, next.duration);
      existing.r = Math.min(3.4, Math.max(existing.r, next.r * 1.08));
      return existing;
    }
    if (this.burningPatches.length >= 10) this.burningPatches.shift();
    this.burningPatches.push(next);
    return next;
  }

  syncBurningPatches(w, dt = 0) {
    this.burningPatches ??= [];
    this.burningPatchPool ??= [];
    if (!this.burningPatches.length) {
      for (const item of this.burningPatchPool) item.g.visible = false;
      return;
    }
    const step = Math.max(0, Math.min(0.1, dt || 0));
    for (let i = this.burningPatches.length - 1; i >= 0; i--) {
      this.burningPatches[i].age += step;
      if (this.burningPatches[i].age >= this.burningPatches[i].duration) {
        this.burningPatches.splice(i, 1);
      }
    }
    const discGeo = this.burningPatches.length ? this._getSuperAftermathGeos().disc : null;
    const obsVis = !!(w?.spectating || w?.replaying);
    const fullVis = !w || hasFullVision(w);
    const povSide = obsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
    for (let i = 0; i < this.burningPatches.length; i++) {
      const p = this.burningPatches[i];
      let item = this.burningPatchPool[i];
      if (!item) {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(
          discGeo,
          new THREE.MeshBasicMaterial({
            ...(this.contactTex ? { map: this.contactTex } : {}),
            color: 0xff5414, transparent: true, opacity: 0.42,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        outer.rotation.x = -Math.PI / 2;
        outer.position.y = 0.058;
        outer.renderOrder = 4;
        const inner = new THREE.Mesh(
          discGeo,
          new THREE.MeshBasicMaterial({
            ...(this.contactTex ? { map: this.contactTex } : {}),
            color: 0xffd252, transparent: true, opacity: 0.48,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        inner.rotation.x = -Math.PI / 2;
        inner.position.y = 0.068;
        inner.renderOrder = 5;
        g.add(outer, inner);
        this.scene.add(g);
        item = { g, outer, inner };
        this.burningPatchPool.push(item);
      }
      const vis = fullVis || (w?.fogAt ? w.fogAt(povSide, Math.floor(p.x), Math.floor(p.y)) >= 1 : true);
      if (!vis) {
        item.g.visible = false;
        continue;
      }
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(p.x, p.y)) : 0;
      const remain = Math.max(0, p.duration - p.age);
      const fade = remain < 2.2 ? remain / 2.2 : Math.min(1, p.age / 0.25);
      const flick = 0.84 + 0.16 * Math.sin(this.animTime * 11.5 + i * 2.3) * Math.cos(this.animTime * 6.8 + i);
      item.g.visible = true;
      item.g.position.set(p.x, gy, p.y);
      item.outer.scale.setScalar(p.r * (0.94 + 0.10 * flick));
      item.outer.material.opacity = 0.46 * fade * flick;
      item.inner.scale.setScalar(p.r * (0.48 + 0.12 * flick));
      item.inner.material.opacity = 0.54 * fade * flick;
      if (step > 0 && fade > 0.18) {
        if ((p.fireT -= step) <= 0) {
          p.fireT = 0.10 + Math.random() * 0.06;
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.sqrt(Math.random()) * p.r * 0.65;
          const fx = p.x + Math.cos(ang) * dist;
          const fz = p.y + Math.sin(ang) * dist;
          const fgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(fx, fz)) : gy;
          this.particles?.spawn?.({
            layer: 'fire', x: fx, y: fgy + 0.16, z: fz,
            vx: (Math.random() - 0.5) * 0.4, vy: 1.0 + Math.random() * 1.15, vz: (Math.random() - 0.5) * 0.4,
            life: 0.36 + Math.random() * 0.22,
            size: 0.24 * Math.min(1.4, p.r * 0.6), sizeEnd: 0.52 * Math.min(1.4, p.r * 0.6),
            col0: 0xfff2a6, col1: 0xff4610, alpha: 0.88 * fade, drag: 1.6,
          });
        }
        if ((p.smokeT -= step) <= 0) {
          p.smokeT = 0.24 + Math.random() * 0.14;
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.random() * p.r * 0.55;
          const sx = p.x + Math.cos(ang) * dist;
          const sz = p.y + Math.sin(ang) * dist;
          const sgy = this.terrainField ? Math.max(0, this.terrainField.heightAt(sx, sz)) : gy;
          this.particles?.spawn?.({
            layer: 'smoke', x: sx, y: sgy + 0.32, z: sz,
            vx: (Math.random() - 0.5) * 0.35, vy: 1.1 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.35,
            life: 0.95 + Math.random() * 0.35, size: 0.26, sizeEnd: 0.88,
            col0: 0x3c322c, col1: 0x141210, alpha: 0.44 * fade, drag: 1.3,
          });
        }
      }
    }
    for (let i = this.burningPatches.length; i < this.burningPatchPool.length; i++) {
      this.burningPatchPool[i].g.visible = false;
    }
  }

  _getSuperSpireGeos() {
    if (!this._superSpireGeos) {
      const tag = (geo) => { geo.userData.shared = true; return geo; };
      this._superSpireGeos = {
        beam: tag(new THREE.CylinderGeometry(0.14, 0.56, 7.2, 16, 1, true)),
        core: tag(new THREE.CylinderGeometry(0.035, 0.15, 7.0, 10, 1, true)),
        ring: tag(new THREE.TorusGeometry(1.18, 0.052, 8, 32)),
        ground: tag(new THREE.RingGeometry(1.32, 1.56, 36)),
      };
    }
    return this._superSpireGeos;
  }

  syncSuperChargeSpires(w) {
    this.superSpirePool ??= [];
    const specs = collectSuperChargeSpireSpecs(w);
    const beamTex = this._getCrateBeamTex();
    const geos = specs.length ? this._getSuperSpireGeos() : null;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      let item = this.superSpirePool[i];
      if (!item) {
        const g = new THREE.Group();
        const beam = new THREE.Mesh(
          geos.beam,
          new THREE.MeshBasicMaterial({
            ...(beamTex ? { map: beamTex } : {}),
            color: 0x5ef6ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        beam.position.y = 3.6;
        beam.renderOrder = 8;
        const core = new THREE.Mesh(
          geos.core,
          new THREE.MeshBasicMaterial({
            ...(beamTex ? { map: beamTex } : {}),
            color: 0xe8fdff, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        core.position.y = 3.5;
        core.renderOrder = 9;
        const ringA = new THREE.Mesh(
          geos.ring,
          new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ringA.rotation.x = Math.PI / 2;
        ringA.renderOrder = 8;
        const ringB = new THREE.Mesh(
          geos.ring,
          new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ringB.rotation.x = Math.PI / 2;
        ringB.renderOrder = 8;
        const ground = new THREE.Mesh(
          geos.ground,
          new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.56, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = 0.08;
        ground.renderOrder = 7;
        g.add(beam, core, ringA, ringB, ground);
        this.scene.add(g);
        item = { g, beam, core, ringA, ringB, ground, sparkT: 0 };
        this.superSpirePool.push(item);
      }
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(sp.x, sp.y)) : 0;
      const intensity = sp.ready ? 1.0 : (0.35 + sp.chargePct * 0.65);
      const pulse = 0.78 + 0.22 * Math.sin(this.animTime * (sp.ready ? 9.5 : 4.5 + sp.chargePct * 4.0));
      const mainCol = sp.isNuke ? 0xff5a36 : (sp.ready ? 0x7efaff : 0x48dcff);
      const hiCol = sp.isNuke ? 0xffd27a : (sp.ready ? 0xfff0a8 : 0xe4fcff);

      item.g.visible = true;
      item.g.position.set(sp.x, gy, sp.y);
      const beamScaleH = 0.55 + intensity * 0.75;
      const beamScaleW = 0.72 + intensity * 0.48;
      item.beam.scale.set(beamScaleW, beamScaleH, beamScaleW);
      item.beam.position.y = sp.topY * 0.5 + 3.6 * beamScaleH;
      item.beam.material.color.setHex(mainCol);
      item.beam.material.opacity = (sp.ready ? 0.44 : 0.28 * intensity) * pulse;

      item.core.scale.set(beamScaleW, beamScaleH, beamScaleW);
      item.core.position.y = sp.topY * 0.5 + 3.5 * beamScaleH;
      item.core.material.color.setHex(hiCol);
      item.core.material.opacity = (sp.ready ? 0.78 : 0.52 * intensity) * pulse;

      const spin = this.animTime * (1.8 + intensity * 2.8);
      item.ringA.position.y = sp.topY + 0.45 + Math.sin(this.animTime * 3.2) * 0.22;
      item.ringA.rotation.set(Math.PI / 2 + 0.34, spin, 0.24);
      item.ringA.scale.setScalar(0.88 + intensity * 0.24);
      item.ringA.material.color.setHex(mainCol);
      item.ringA.material.opacity = (0.48 + 0.42 * intensity) * pulse;

      item.ringB.position.y = sp.topY + 1.15 - Math.sin(this.animTime * 3.2) * 0.22;
      item.ringB.rotation.set(Math.PI / 2 - 0.38, -spin * 1.25, -0.28);
      item.ringB.scale.setScalar(0.68 + intensity * 0.22);
      item.ringB.material.color.setHex(hiCol);
      item.ringB.material.opacity = (0.42 + 0.42 * intensity) * pulse;

      item.ground.scale.setScalar(0.95 + 0.14 * pulse);
      item.ground.material.color.setHex(mainCol);
      item.ground.material.opacity = (0.36 + 0.36 * intensity) * pulse;

      if (this.animDt > 0 && (item.sparkT -= this.animDt) <= 0) {
        item.sparkT = sp.ready ? 0.08 : 0.16;
        const a = Math.random() * Math.PI * 2;
        const rr = 0.55 + Math.random() * 0.85;
        this.particles?.spawn?.({
          layer: 'spark',
          x: sp.x + Math.cos(a) * rr,
          y: gy + sp.topY * 0.6,
          z: sp.y + Math.sin(a) * rr,
          vx: -Math.cos(a) * 0.45,
          vy: 2.4 + intensity * 2.4,
          vz: -Math.sin(a) * 0.45,
          life: 0.55,
          size: 0.15,
          sizeEnd: 0.02,
          col0: hiCol,
          col1: mainCol,
          alpha: 0.92,
        });
      }
    }
    for (let i = specs.length; i < this.superSpirePool.length; i++) {
      this.superSpirePool[i].g.visible = false;
    }
  }

  // V220: 3D 光棱塔常驻串联光导 + 修理厂焊修激光 + 野战医院生物急救光束（零每帧分配共享池）
  _getSupportTetherGeos() {
    if (!this._supportTetherGeos) {
      const beam = new THREE.CylinderGeometry(0.044, 0.044, 1, 8, 1, true);
      beam.userData.shared = true;
      const core = new THREE.CylinderGeometry(0.018, 0.018, 1, 6, 1, true);
      core.userData.shared = true;
      const ring = new THREE.RingGeometry(0.32, 0.46, 20);
      ring.userData.shared = true;
      this._supportTetherGeos = { beam, core, ring };
      this._tetherV0 = new THREE.Vector3();
      this._tetherV1 = new THREE.Vector3();
      this._tetherDir = new THREE.Vector3();
      this._tetherMid = new THREE.Vector3();
      this._tetherUp = new THREE.Vector3(0, 1, 0);
    }
    return this._supportTetherGeos;
  }

  syncSupportTethers(w) {
    this.supportTetherPool ??= [];
    const specs = collectSupportTetherSpecs(w, this.game?.selection);
    const geos = specs.length ? this._getSupportTetherGeos() : null;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      let item = this.supportTetherPool[i];
      if (!item) {
        const g = new THREE.Group();
        const beam = new THREE.Mesh(
          geos.beam,
          new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        beam.renderOrder = 8;
        const core = new THREE.Mesh(
          geos.core,
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        core.renderOrder = 9;
        const ring = new THREE.Mesh(
          geos.ring,
          new THREE.MeshBasicMaterial({ color: 0x4effc8, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 8;
        g.add(beam, core, ring);
        this.scene.add(g);
        item = { g, beam, core, ring };
        this.supportTetherPool.push(item);
      }
      const gy0 = this.terrainField ? Math.max(0, this.terrainField.heightAt(sp.x0, sp.y0)) : 0;
      const gy1 = this.terrainField ? Math.max(0, this.terrainField.heightAt(sp.x1, sp.y1)) : 0;
      this._tetherV0.set(sp.x0, gy0 + sp.lift0, sp.y0);
      this._tetherV1.set(sp.x1, gy1 + sp.lift1, sp.y1);
      this._tetherDir.subVectors(this._tetherV1, this._tetherV0);
      const len = this._tetherDir.length();
      if (len < 0.05) { item.g.visible = false; continue; }
      this._tetherMid.addVectors(this._tetherV0, this._tetherV1).multiplyScalar(0.5);
      this._tetherDir.divideScalar(len);

      const isPrism = sp.kind === 'prismRelay';
      const isEscort = sp.kind === 'escortTether';
      const pulse = 0.68 + 0.32 * Math.sin(this.animTime * (isPrism ? 5.2 : isEscort ? 4.4 : 9.4) + i * 1.3);
      item.g.visible = true;
      item.beam.position.copy(this._tetherMid);
      item.beam.quaternion.setFromUnitVectors(this._tetherUp, this._tetherDir);
      const beamW = isEscort ? (sp.subtle ? 0.55 : 0.78) : (isPrism ? 0.95 : 1.15);
      item.beam.scale.set(beamW, len, beamW);
      item.beam.material.color.setHex(sp.color);
      item.beam.material.opacity = (isEscort ? (sp.subtle ? 0.18 : 0.32) : (isPrism ? 0.28 : 0.44)) * pulse;

      item.core.position.copy(this._tetherMid);
      item.core.quaternion.copy(item.beam.quaternion);
      item.core.scale.set(isEscort ? 0.65 : 1, len, isEscort ? 0.65 : 1);
      item.core.material.opacity = (isEscort ? (sp.subtle ? 0.32 : 0.58) : (isPrism ? 0.56 : 0.78)) * pulse;

      item.ring.visible = !!sp.targetRing;
      if (sp.targetRing) {
        item.ring.position.set(sp.x1, gy1 + 0.09, sp.y1);
        item.ring.scale.setScalar((isEscort ? 1.22 : 1.0) + 0.16 * pulse);
        item.ring.material.color.setHex(sp.color);
        item.ring.material.opacity = (isEscort ? (sp.subtle ? 0.38 : 0.62) : 0.65) * pulse;
      }
      // V258+V273+V277 修理厂焊修、野战医院急救、工程兵作业与采矿车金晶卸矿微粒（严守地形高地，低频零开销）
      if ((sp.kind === 'repairTether' || sp.kind === 'healTether' || sp.kind === 'engineerBeam' || sp.kind === 'oreTransfer') && this.animDt > 0 && Math.random() < this.animDt * 6.5) {
        if (sp.kind === 'oreTransfer') {
          const frac = 0.25 + Math.random() * 0.55;
          const px = sp.x0 + (sp.x1 - sp.x0) * frac;
          const pz = sp.y0 + (sp.y1 - sp.y0) * frac;
          const py = gy0 + sp.lift0 + ((gy1 + sp.lift1) - (gy0 + sp.lift0)) * frac;
          this.particles?.spawn?.({
            layer: 'spark',
            x: px, y: py, z: pz,
            vx: (sp.x1 - sp.x0) * 0.65, vy: 0.65 + Math.random() * 0.55, vz: (sp.y1 - sp.y0) * 0.65,
            life: 0.42, size: 0.16, sizeEnd: 0.04,
            col0: 0xfff8c8, col1: 0xffb824, alpha: 0.94,
          });
        } else {
          const ang = Math.random() * Math.PI * 2;
          this.particles?.spawn?.({
            layer: 'spark',
            x: sp.x1 + Math.cos(ang) * 0.35, y: gy1 + 0.38, z: sp.y1 + Math.sin(ang) * 0.35,
            vx: (Math.random() - 0.5) * 0.45, vy: 1.1 + Math.random() * 0.75, vz: (Math.random() - 0.5) * 0.45,
            life: 0.44, size: 0.14, sizeEnd: 0.03,
            col0: 0xffffff, col1: sp.kind === 'engineerBeam' ? sp.color : (sp.kind === 'healTether' ? 0x5eff9a : 0x4effe0), alpha: 0.92,
          });
        }
      }
    }
    for (let i = specs.length; i < this.supportTetherPool.length; i++) {
      this.supportTetherPool[i].g.visible = false;
    }
  }

  // PR #24 职业 RTS 右键拖拽战术阵型 3D 全息落点预览（前坦/中锋/后炮/空军分色槽位 + 战线导向带 + 朝向箭头）
  syncFormationPreview() {
    const drag = this.game.formationDrag;
    if (!drag || !drag.slots?.length) {
      if (this.formationGroup) this.formationGroup.visible = false;
      return;
    }
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    if (!this.formationGroup) {
      const g = new THREE.Group();
      const ribbon = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 0.14),
        new THREE.MeshBasicMaterial({ color: 0x52f7ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ribbon.rotation.x = -Math.PI / 2;
      ribbon.renderOrder = 7;

      // V213: Alt 包抄弧阵 17 点弧形战线预瞄光带（零每帧分配，原位更新顶点）
      const arcPos = new Float32Array(17 * 3);
      const arcGeo = new THREE.BufferGeometry();
      arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3));
      const arcLine = new THREE.Line(
        arcGeo,
        new THREE.LineBasicMaterial({ color: 0xffd866, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      arcLine.renderOrder = 8;
      arcLine.visible = false;

      // 中心前向朝向大箭头（提示部队展开后的正面迎敌方向）
      const arrowGroup = new THREE.Group();
      const arrowHead = new THREE.Mesh(
        new THREE.CircleGeometry(0.46, 3),
        new THREE.MeshBasicMaterial({ color: 0x7ef9ff, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      arrowHead.rotation.x = -Math.PI / 2;
      arrowHead.position.set(0.85, 0, 0);
      arrowHead.renderOrder = 8;
      const arrowShaft = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 0.16),
        new THREE.MeshBasicMaterial({ color: 0x7ef9ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      arrowShaft.rotation.x = -Math.PI / 2;
      arrowShaft.position.set(0.25, 0, 0);
      arrowShaft.renderOrder = 7;
      arrowGroup.add(arrowHead, arrowShaft);
      arrowGroup.userData = { head: arrowHead, shaft: arrowShaft };

      g.add(ribbon, arcLine, arrowGroup);
      this.formationGroup = g;
      this.formationLine = ribbon;
      this.formationArcLine = arcLine;
      this.formationArrow = arrowGroup;
      this.formationSlots = [];
      this.scene.add(g);
    }

    const isAttack = drag.mode === 'attackmove';
    const isArc = !!drag.arc;
    const pulse = 0.85 + 0.15 * Math.sin(this.animTime * 8.5);
    const tierColors = isAttack
      ? [0xff684c, 0xff9f44, 0xffd866, 0xd88cff]
      : isArc
        ? [0xffd866, 0xffe896, 0x7ef6ff, 0xc8a4ff]
        : [0x52f7ff, 0x7ee787, 0xffd866, 0xb8a4ff];
    const lineCol = isAttack ? 0xff6e4a : isArc ? 0xffd866 : 0x58f7ff;

    // 战线基准光带（直线横队 / Alt 包抄弧阵弯月线）
    const dx = drag.x1 - drag.x0, dy = drag.y1 - drag.y0;
    const len = Math.max(0.5, Math.hypot(dx, dy));
    const mx = (drag.x0 + drag.x1) * 0.5, my = (drag.y0 + drag.y1) * 0.5;
    const midY = groundAt(mx, my) + 0.11;
    if (isArc && this.formationArcLine) {
      const fx = Math.cos(drag.facing ?? 0), fy = Math.sin(drag.facing ?? 0);
      const bow = Math.min(2.6, Math.max(0.75, len * 0.24));
      const attr = this.formationArcLine.geometry.attributes.position;
      for (let i = 0; i < 17; i++) {
        const u = i / 16;
        const s = u * 2 - 1;
        const curve = (s * s - 0.5) * bow;
        const px = drag.x0 + dx * u + fx * curve;
        const py = drag.y0 + dy * u + fy * curve;
        attr.setXYZ(i, px, groundAt(px, py) + 0.14, py);
      }
      attr.needsUpdate = true;
      this.formationArcLine.material.color.setHex(lineCol);
      this.formationArcLine.material.opacity = 0.88 * pulse;
      this.formationArcLine.visible = true;
      this.formationLine.visible = false;
    } else {
      if (this.formationArcLine) this.formationArcLine.visible = false;
      this.formationLine.visible = true;
      this.formationLine.position.set(mx, midY, my);
      this.formationLine.scale.set(len, 1, 1);
      this.formationLine.rotation.z = Math.atan2(-dy, dx);
      this.formationLine.material.color.setHex(lineCol);
      this.formationLine.material.opacity = 0.52 * pulse;
    }

    // 中心朝向箭头
    this.formationArrow.position.set(mx, midY + 0.02, my);
    this.formationArrow.rotation.y = -(drag.facing ?? 0);
    this.formationArrow.scale.setScalar(isArc ? 1.22 : 1.0);
    this.formationArrow.userData.head.material.color.setHex(lineCol);
    this.formationArrow.userData.shaft.material.color.setHex(lineCol);
    this.formationArrow.userData.head.material.opacity = 0.88 * pulse;

    // 各单位分排全息槽位（最多 64 槽，按需扩容并复用）
    const count = Math.min(64, drag.slots.length);
    for (let i = 0; i < count; i++) {
      const slot = drag.slots[i];
      let marker = this.formationSlots[i];
      if (!marker) {
        marker = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.32, 0.44, 20),
          new THREE.MeshBasicMaterial({ color: 0x52f7ff, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 8;
        const tri = new THREE.Mesh(
          new THREE.CircleGeometry(0.20, 3),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        tri.rotation.x = -Math.PI / 2;
        tri.position.set(0.05, 0.01, 0);
        tri.renderOrder = 9;
        marker.add(ring, tri);
        marker.userData = { ring, tri };
        this.formationGroup.add(marker);
        this.formationSlots.push(marker);
      }
      const sy = groundAt(slot.x, slot.y) + 0.12;
      const col = tierColors[slot.tier] ?? lineCol;
      marker.visible = true;
      marker.position.set(slot.x, sy, slot.y);
      marker.rotation.y = -(drag.facing ?? 0);
      marker.scale.setScalar(slot.tier === 0 ? 1.12 : slot.tier === 2 ? 0.96 : 1.0);
      marker.userData.ring.material.color.setHex(col);
      marker.userData.ring.material.opacity = 0.85 * pulse;
      marker.userData.tri.material.color.setHex(col);
      marker.userData.tri.material.opacity = 0.92 * pulse;
    }
    for (let i = count; i < this.formationSlots.length; i++) {
      this.formationSlots[i].visible = false;
    }
    this.formationGroup.visible = true;
  }

  // ---------- 标记/幽灵/集结 ----------
  syncHelpers() {
    const { game, world: w } = this;
    const item = !w.observing && !game.blinkTarget && !game.novaTarget && !game.superTargeting && !game.powerTarget && w.sides[w.localSide]?.placing;
    this.syncBuildZone(item);
    this.syncMarkers();
    this.syncFormationPreview();
    this.syncTeamPings();
    this.syncSmokeClouds();
    this.syncDangerTelegraphs();
    this.syncSuperChargeSpires(w);
    this.syncSuperAftermaths(w, this.frameDt || 0);
    this.syncBurningPatches(w, this.frameDt || 0);
    this.syncSupportTethers(w);
    this.syncWildfiresAndWrecks();
    this.syncOreDepletion();

    // 悬停实体战术高亮准星（鼠标划过友方显青蓝、敌方显猩红锁定框，大幅提升交互手感）
    if (this.reticleTex) {
      const hovered = game.hoverId != null ? w.entities.get(game.hoverId) : null;
      if (hovered && !hovered.dead && visibleToPlayer(w, hovered) && !game.selection.has(hovered.id)) {
        if (!this.hoverRing) {
          this.hoverRing = new THREE.Mesh(
            new THREE.PlaneGeometry(2.22, 2.22),
            new THREE.MeshBasicMaterial({ map: this.reticleTex, color: 0x7df9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false }),
          );
          this.hoverRing.rotation.x = -Math.PI / 2;
          this.hoverRing.renderOrder = 6;
          this.scene.add(this.hoverRing);
        }
        const foe = w.hostile(w.localSide, hovered.side);
        const hoverRad = { falcon: 1.56, titan: 0.98, apoc: 1.08, kirov: 1.7, carrier: 1.9, gunship: 1.08 }[hovered.type] ?? 0.62;
        const r = hovered.kind === 'building' ? Math.max(hovered.w, hovered.h) * 0.64 : hoverRad;
        const hGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(hovered.x, hovered.y)) : 0;
        this.hoverRing.visible = true;
        this.hoverRing.position.set(hovered.x, hGy + 0.07, hovered.y);
        this.hoverRing.scale.setScalar(r * (1 + Math.sin(this.animTime * 7) * 0.03));
        this.hoverRing.rotation.z = -this.animTime * (foe ? 1.3 : 0.6);
        this.hoverRing.material.color.setHex(foe ? 0xff6259 : hovered.side === 'neutral' ? 0xffd56b : 0x7df9ff);
      } else if (this.hoverRing) {
        this.hoverRing.visible = false;
      }
    }

    // V127 悬停敌方/友方武装实体实时 3D 射程威慑圈 + 修理厂/医院/油料堆影响半径（严守战争迷雾，单池复用零显存泄漏）
    const hovEnt = game.hoverId != null ? w.entities.get(game.hoverId) : null;
    const hr = (hovEnt && !hovEnt.dead && !game.selection.has(hovEnt.id)) ? computeHoverRangeVisual(w, hovEnt) : null;
    if (hr) {
      if (!this.hoverRangeRing) {
        const grp = new THREE.Group();
        const edge = new THREE.Mesh(
          new THREE.RingGeometry(0.972, 1.0, 64),
          new THREE.MeshBasicMaterial({ color: 0xff4b42, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false }),
        );
        edge.rotation.x = -Math.PI / 2;
        edge.renderOrder = 5;
        const fill = new THREE.Mesh(
          new THREE.CircleGeometry(0.972, 64),
          new THREE.MeshBasicMaterial({ color: 0xff4b42, side: THREE.DoubleSide, transparent: true, opacity: 0.08, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 4;
        grp.add(fill, edge);
        grp.userData = { edge, fill };
        this.hoverRangeRing = grp;
        this.scene.add(grp);
      }
      const rGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(hr.x, hr.y)) : 0;
      const pulse = 1 + Math.sin(this.animTime * 4.5) * 0.008;
      this.hoverRangeRing.visible = true;
      this.hoverRangeRing.position.set(hr.x, rGy + 0.064, hr.y);
      this.hoverRangeRing.scale.setScalar(hr.radius * pulse);
      this.hoverRangeRing.userData.edge.material.color.setHex(hr.colorHex);
      this.hoverRangeRing.userData.edge.material.opacity = hr.opacity;
      this.hoverRangeRing.userData.fill.material.color.setHex(hr.colorHex);
      this.hoverRangeRing.userData.fill.material.opacity = hr.opacity * 0.11;
    } else if (this.hoverRangeRing) {
      this.hoverRangeRing.visible = false;
    }

    // PR #45 多建筑并行 3D 战术集结旗杆信标（支持同时选中兵营+车厂等全部产线，抛物线贴地弧线 + 飘扬战术三角旗 + 落点发光环）
    const rallyProds = [];
    if (game.selection?.size) {
      for (const id of game.selection) {
        const e = w.entities.get(id);
        if (e?.kind === 'building' && !e.dead && e.side === w.localSide && e.rally) rallyProds.push(e);
        if (rallyProds.length >= 8) break;
      }
    }
    this.rallyPool ??= [];
    const RALLY_SEGS = 12;
    const groundAtH = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    for (let i = 0; i < rallyProds.length; i++) {
      const b = rallyProds[i];
      let slot = this.rallyPool[i];
      if (!slot) {
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RALLY_SEGS + 1) * 3), 3));
        const lineMat = new THREE.LineBasicMaterial({ color: 0x5ef29e, transparent: true, opacity: 0.72 });
        const line = new THREE.Line(lineGeo, lineMat);
        line.frustumCulled = false;
        line.renderOrder = 8;

        const beacon = new THREE.Group();
        const poleMat = new THREE.MeshStandardMaterial({ color: 0xd0deea, roughness: 0.35, metalness: 0.78 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.036, 1.18, 8), poleMat);
        pole.position.y = 0.59;
        const flagGeo = new THREE.BufferGeometry();
        flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
          0, 1.14, 0,
          0.56, 0.96, 0,
          0, 0.76, 0,
        ]), 3));
        flagGeo.computeVertexNormals();
        const flagMat = new THREE.MeshBasicMaterial({ color: 0x5ef29e, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.renderOrder = 9;
        const tipMat = new THREE.MeshBasicMaterial({ color: 0xc2ffe0 });
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), tipMat);
        tip.position.y = 1.20;
        tip.renderOrder = 9;
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x5ef29e, transparent: true, opacity: 0.68, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.43, 24), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.06;
        ring.renderOrder = 7;
        beacon.add(pole, flag, tip, ring);
        this.scene.add(line, beacon);
        slot = { line, lineMat, beacon, flag, flagMat, tipMat, ring, ringMat };
        this.rallyPool.push(slot);
      }
      const followEnt = b.rally.followId != null ? w.entities.get(b.rally.followId) : null;
      const following = !!(followEnt && !followEnt.dead);
      const rx = following ? followEnt.x : b.rally.x;
      const ry = following ? followEnt.y : b.rally.y;
      const distR = Math.hypot(rx - b.x, ry - b.y);
      const archH = Math.min(1.05, distR * 0.055);
      const posAttr = slot.line.geometry.attributes.position;
      for (let s = 0; s <= RALLY_SEGS; s++) {
        const t = s / RALLY_SEGS;
        const px = b.x + (rx - b.x) * t;
        const pz = b.y + (ry - b.y) * t;
        const py = groundAtH(px, pz) + 0.14 + (1 - t) * 0.24 + Math.sin(t * Math.PI) * archH;
        posAttr.setXYZ(s, px, py, pz);
      }
      posAttr.needsUpdate = true;
      const assault = !!b.rally.attackMove;
      const isOre = !!b.rally.oreRally;
      const rCol = following ? 0x46f0ff : isOre ? 0xffd659 : assault ? 0xff6e3a : 0x5ef29e;
      const tipCol = following ? 0xc8fbff : isOre ? 0xfff2b2 : assault ? 0xffc670 : 0xc6ffe2;
      slot.lineMat.color.setHex(rCol);
      slot.flagMat.color.setHex(rCol);
      slot.tipMat.color.setHex(tipCol);
      slot.ringMat.color.setHex(rCol);
      slot.line.visible = slot.beacon.visible = true;
      slot.beacon.position.set(rx, groundAtH(rx, ry), ry);
      slot.flag.rotation.y = this.animTime * 0.45 + Math.sin(this.animTime * 4.8 + i * 1.4) * 0.28;
      const rPulse = 0.92 + 0.16 * (0.5 + 0.5 * Math.sin(this.animTime * 5.2 + i));
      slot.ring.scale.setScalar(rPulse);
      slot.ringMat.opacity = 0.46 + 0.30 * (0.5 + 0.5 * Math.sin(this.animTime * 5.2 + i));
    }
    for (let i = rallyProds.length; i < this.rallyPool.length; i++) {
      this.rallyPool[i].line.visible = this.rallyPool[i].beacon.visible = false;
    }

    // PR #44 商业级超武瞄准全息标尺：阵营分色（蓝军离子炮天顶轨道锁定柱 / 红军核弹辐射三叶警告环）、贴合高地地形与旋转准星
    if (game.superTargeting && game.mouseTile) {
      const R = ECON.super.radius;
      const isNuke = w.sides?.[w.localSide]?.faction === 'enemy';
      if (!this.superAimRing) {
        const g = new THREE.Group();
        const priMat = new THREE.MeshBasicMaterial({
          color: 0x5ef2ff, transparent: true, opacity: 0.88, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const accMat = new THREE.MeshBasicMaterial({
          color: 0xd8fbff, transparent: true, opacity: 0.80, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const fillMat = new THREE.MeshBasicMaterial({
          color: 0x5ef2ff, transparent: true, opacity: 0.065, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const beamMat = new THREE.MeshBasicMaterial({
          color: 0x5ef2ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const outerRing = new THREE.Mesh(new THREE.RingGeometry(R - 0.12, R, 72), priMat);
        outerRing.rotation.x = -Math.PI / 2; outerRing.renderOrder = 8;
        const innerRing = new THREE.Mesh(new THREE.RingGeometry(R * 0.45 - 0.06, R * 0.45, 56), accMat);
        innerRing.rotation.x = -Math.PI / 2; innerRing.renderOrder = 8;
        const fill = new THREE.Mesh(new THREE.CircleGeometry(R - 0.12, 56), fillMat);
        fill.rotation.x = -Math.PI / 2; fill.renderOrder = 6;
        const centerRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.36, 24), accMat);
        centerRing.rotation.x = -Math.PI / 2; centerRing.renderOrder = 9;
        // 4 条精准十字主准星臂
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2);
          const armLen = R * 0.48;
          const arm = new THREE.Mesh(new THREE.PlaneGeometry(armLen, 0.08), accMat);
          arm.rotation.x = -Math.PI / 2;
          arm.rotation.z = -a;
          arm.position.set(Math.cos(a) * (R * 0.78), 0.006, Math.sin(a) * (R * 0.78));
          arm.renderOrder = 9;
          g.add(arm);
        }
        // 旋转层：外圈 4 段象限角括弧 + 内圈 3 段辐射/汇聚扇弧
        const spinGroup = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const a0 = k * (Math.PI / 2);
          const brk = new THREE.Mesh(new THREE.RingGeometry(R + 0.16, R + 0.30, 14, 1, a0 + 0.24, Math.PI / 2 - 0.48), priMat);
          brk.rotation.x = -Math.PI / 2; brk.renderOrder = 9;
          spinGroup.add(brk);
        }
        for (let k = 0; k < 3; k++) {
          const a0 = k * ((Math.PI * 2) / 3);
          const sec = new THREE.Mesh(new THREE.RingGeometry(R * 0.25, R * 0.31, 12, 1, a0 + 0.34, (Math.PI * 2) / 3 - 0.68), accMat);
          sec.rotation.x = -Math.PI / 2; sec.renderOrder = 8;
          spinGroup.add(sec);
        }
        // 天顶激光指引柱（纤细通透的高空光束锁定落点，不遮挡地面建筑细节）
        const orbitalBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.22, 12, 12, 1, true), beamMat);
        orbitalBeam.position.y = 6.0;
        orbitalBeam.renderOrder = 9;
        g.add(outerRing, innerRing, fill, centerRing, spinGroup, orbitalBeam);
        g.userData = { priMat, accMat, fillMat, beamMat, spinGroup, orbitalBeam };
        this.superAimRing = g;
        this.scene.add(g);
      }
      const u = this.superAimRing.userData;
      const priHex = isNuke ? 0xff5a36 : 0x5ef2ff;
      const accHex = isNuke ? 0xffd252 : 0xd8fbff;
      u.priMat.color.setHex(priHex);
      u.accMat.color.setHex(accHex);
      u.fillMat.color.setHex(priHex);
      u.beamMat.color.setHex(priHex);
      const ax = game.mouseTile.tx + 0.5, az = game.mouseTile.ty + 0.5;
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(ax, az)) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 6.5);
      this.superAimRing.visible = true;
      this.superAimRing.position.set(ax, gy + 0.09, az);
      this.superAimRing.scale.set(1 + pulse * 0.024, 1, 1 + pulse * 0.024);
      u.spinGroup.rotation.y = this.animTime * (isNuke ? -0.95 : 0.85);
      u.beamMat.opacity = (isNuke ? 0.11 : 0.16) + pulse * 0.06;
    } else if (this.superAimRing) {
      this.superAimRing.visible = false;
    }

    // PR #44 商业级指挥官支援技能瞄准标尺（F2/F3/F4：贴合地形、纤细外框+旋转内环+十字准星+F4 空袭/炮击航向箭头走廊）
    if (game.powerTarget && game.mouseTile && POWERS[game.powerTarget]) {
      const pdef = POWERS[game.powerTarget];
      if (!this.powerAimRing) {
        const g = new THREE.Group();
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x59e9ff, transparent: true, opacity: 0.88, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const fillMat = new THREE.MeshBasicMaterial({
          color: 0x59e9ff, transparent: true, opacity: 0.075, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const arcMat = new THREE.MeshBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1.0, 64), ringMat);
        ring.rotation.x = -Math.PI / 2; ring.renderOrder = 8;
        const fill = new THREE.Mesh(new THREE.CircleGeometry(0.965, 48), fillMat);
        fill.rotation.x = -Math.PI / 2; fill.renderOrder = 6;
        const centerPip = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.082, 20), arcMat);
        centerPip.rotation.x = -Math.PI / 2; centerPip.renderOrder = 9;
        // 4 条纤细准星刻度线
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2);
          const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.026), arcMat);
          tick.rotation.x = -Math.PI / 2;
          tick.rotation.z = -a;
          tick.position.set(Math.cos(a) * 0.85, 0.005, Math.sin(a) * 0.85);
          tick.renderOrder = 9;
          g.add(tick);
        }
        // 旋转四段内圈遥测弧
        const spinArcs = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const a0 = k * (Math.PI / 2);
          const arc = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.595, 12, 1, a0 + 0.22, Math.PI / 2 - 0.44), ringMat);
          arc.rotation.x = -Math.PI / 2; arc.renderOrder = 8;
          spinArcs.add(arc);
        }
        // F4 空袭 / 饱和炮击专属航向打击走廊（3 组向前推进的 V 型机翼箭头标）
        const runway = new THREE.Group();
        for (const ox of [-0.36, 0, 0.36]) {
          for (const s of [-1, 1]) {
            const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.032), arcMat);
            wing.rotation.x = -Math.PI / 2;
            wing.rotation.z = s * 0.65;
            wing.position.set(ox - 0.04, 0.008, s * 0.075);
            wing.renderOrder = 9;
            runway.add(wing);
          }
        }
        g.add(ring, fill, centerPip, spinArcs, runway);
        g.userData = { ring, fill, ringMat, fillMat, arcMat, spinArcs, runway };
        this.powerAimRing = g;
        this.scene.add(g);
      }
      const u = this.powerAimRing.userData;
      const hex = parseInt(pdef.color.slice(1), 16);
      u.ringMat.color.setHex(hex);
      u.fillMat.color.setHex(hex);
      u.arcMat.color.setHex(game.powerTarget === 'barrage' ? 0xffd268 : 0xe4fcff);
      const ax = game.mouseTile.tx + 0.5, az = game.mouseTile.ty + 0.5;
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(ax, az)) : 0;
      this.powerAimRing.visible = true;
      this.powerAimRing.position.set(ax, gy + 0.09, az);
      const pulse = 1 + Math.sin(this.animTime * 6) * 0.02;
      this.powerAimRing.scale.set(pdef.radius * pulse, 1, pdef.radius * pulse);
      u.spinArcs.rotation.y = this.animTime * 1.1;
      const isStrike = game.powerTarget === 'airstrike' || game.powerTarget === 'barrage';
      u.runway.visible = isStrike;
      if (isStrike) {
        u.runway.rotation.y = -Math.PI / 4; // 沿斜向低空掠袭航向对齐
      }
    } else if (this.powerAimRing) {
      this.powerAimRing.visible = false;
    }

    // Shift 队列航线：选中单位当前指令 + 排队点连线（职业玩家刚需）
    this.syncQueueLines(game, w);
    // V83 选中地面步兵时，在可见弹坑周围亮起英雄连风格翡翠掩体环（已进驻高亮，零纹理分配）
    this.syncPersistentCraters(w);
    this.syncCraterCoverOverlay(game, w);

    // 真 3D 全息放置幽灵 + 防御塔/修理厂射程预览环 + V236 敌方防御塔火力威胁高亮警告
    this._ghostThreatRings = null;
    if (this.ghostRoot && item && game.mouseTile && (!w.rift || w.inBuildRange(w.localSide, item, game.mouseTile.tx, game.mouseTile.ty))) {
      const def = BUILDINGS[item];
      const ok = w.canPlace(w.localSide, item, game.mouseTile.tx, game.mouseTile.ty);
      const cx = game.mouseTile.tx + def.w / 2, cy = game.mouseTile.ty + def.h / 2;
      const gGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(cx, cy)) : 0;
      const syn = computePlacementSynergy(w, w.localSide, item, game.mouseTile.tx, game.mouseTile.ty);
      const underFire = !!(ok && syn?.hostileTurrets?.length);
      const color = !ok ? 0xff5550 : underFire ? 0xffa23a : 0x4df7a8;
      const blink = 0.28 + Math.sin(performance.now() / 150) * 0.07;
      this.ensureGhostModel(item);
      this.ghostHoloMat.color.setHex(color);
      this.ghostHoloMat.opacity = blink;
      this.ghostPad.material.color.setHex(color);
      this.ghostEdge.material.color.setHex(color);
      this.ghostPad.scale.set(def.w, def.h, 1);
      this.ghostEdge.scale.set(def.w, 1, def.h);
      this.ghostRoot.position.set(cx, gGy, cy);
      if (syn?.hostileTurrets?.length) {
        this._ghostThreatRings = syn.hostileTurrets;
      }
      // 放防御塔/修理厂时同步显示射程圈（高地自动按 ×1.15 扩展预览！）
      const baseRange = def.weapon && WEAPONS[def.weapon] ? WEAPONS[def.weapon].range : def.repair ? ECON.repair.radius : 0;
      const range = baseRange > 0 && syn?.highGround ? +(baseRange * TERRAIN_RULES.highGround.rangeMul).toFixed(2) : baseRange;
      if (range > 0) {
        this.ghostRange.visible = true;
        this.ghostRange.scale.setScalar(range);
        this.ghostRange.material.color.setHex(ok ? (underFire ? 0xffa23a : syn?.highGround ? 0x5effd4 : def.repair ? 0x57e8ff : 0x7ee787) : 0xff5550);
      } else {
        this.ghostRange.visible = false;
      }
      this.ghostRoot.visible = true;
      // V115+V236: 渲染 3D 协同与威胁预警连线（敌塔火力覆盖红线优先 + 光棱串联 / 精炼矿脉 / 英雄超频）
      if (this.ghostLinkGroup && this._ghostLinks) {
        const targets = [];
        for (const ht of (syn?.hostileTurrets || []).slice(0, 2)) targets.push({ x: ht.x, y: ht.y, style: 'threat', lift: 1.05 });
        for (const p of (syn?.prismLinks || [])) targets.push({ x: p.x, y: p.y, style: 'prism', lift: 1.1 });
        if (syn?.oreLink) targets.push({ x: syn.oreLink.x, y: syn.oreLink.y, style: 'ore', lift: 0.25 });
        for (const o of (syn?.overchargeLinks || [])) targets.push({ x: o.x, y: o.y, style: 'boost', lift: 0.75 });
        const pulse = 1 + Math.sin(this.animTime * 6.5) * 0.14;
        for (let i = 0; i < this._ghostLinks.length; i++) {
          const slot = this._ghostLinks[i];
          const t = targets[i];
          if (!t) { slot.line.visible = slot.ring.visible = false; continue; }
          const st = this._ghostLinkMats[t.style] || this._ghostLinkMats.prism;
          const tGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(t.x, t.y)) : 0;
          const pos = slot.line.geometry.getAttribute('position');
          pos.array[0] = cx; pos.array[1] = gGy + (t.style === 'ore' ? 0.45 : 1.05); pos.array[2] = cy;
          pos.array[3] = t.x; pos.array[4] = tGy + t.lift; pos.array[5] = t.y;
          pos.needsUpdate = true;
          slot.line.material = st.line;
          slot.line.visible = true;
          slot.ring.material = st.ring;
          slot.ring.position.set(t.x, tGy + 0.12, t.y);
          slot.ring.scale.setScalar(pulse);
          slot.ring.visible = true;
        }
        this.ghostLinkGroup.visible = targets.length > 0;
      }
    } else {
      if (this.ghostRoot) this.ghostRoot.visible = false;
      if (this.ghostLinkGroup) this.ghostLinkGroup.visible = false;
    }
    // 选中防御塔/修理厂 + V236 落基威胁敌塔射程环：在 ghostRoot 计算后即时同步，零帧延迟
    this.syncRangeRings(game, w);
  }

  // ---------- V59 商业级指令航线 + 分语义色标落点信标（支持全指令类型：移/攻/倒车/劫车/驻防/修桥/焊修/巡逻/队列，变更瞬刷无延迟） ----------
  syncQueueLines(game, w) {
    if (!this.qGroup) {
      this.qGroup = new THREE.Group();
      this.qGroup.frustumCulled = false;
      this.scene.add(this.qGroup);
      this._qWpGeo = new THREE.RingGeometry(0.18, 0.30, 20);
      this._qDotGeo = new THREE.CircleGeometry(0.10, 14);
      const mkLine = (color, opacity) => new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      const mkWp = (color, opacity = 0.92) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false });
      this._qStyles = {
        move:    { line: mkLine(0x7ee787, 0.74), wp: mkWp(0x7ee787, 0.94) },
        attack:  { line: mkLine(0xff5e52, 0.86), wp: mkWp(0xff5e52, 0.96) },
        reverse: { line: mkLine(0xffb347, 0.84), wp: mkWp(0xffb347, 0.94) },
        repair:  { line: mkLine(0x4effc8, 0.84), wp: mkWp(0x4effc8, 0.94) },
        special: { line: mkLine(0xffd858, 0.86), wp: mkWp(0xffd858, 0.96) },
        patrol:  { line: mkLine(0x57d7e8, 0.82), wp: mkWp(0x57d7e8, 0.94) },
      };
      this._qWpMat = this._qStyles.move.wp;
      this._qLineMat = this._qStyles.move.line;
      this._qAtkMat = this._qStyles.attack.line;
      this._qRepMat = this._qStyles.repair.line;
      this._qSpecMat = this._qStyles.special.line;
      this._qPatrolMat = this._qStyles.patrol.line;
      this._qHoldMat = mkWp(0x4da3ff, 0.92);
      this._qGuardMat = mkWp(0xffc94d, 0.92);
      this._qKeepMats = new Set([
        this._qHoldMat, this._qGuardMat,
        ...Object.values(this._qStyles).flatMap(s => [s.line, s.wp]),
      ]);
      this._qTick = 2;
      this._qLastSig = '';
      this._qLinePool = [];
      this._qRingPool = [];
      this._qDotPool = [];
    }
    // 选中集或指令变化时立刻重绘（零延迟），否则每 3 帧平滑跟踪单位位置（对象池零 GC 零 GPU 反复销毁）
    let sig = '';
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (!e || e.side !== w.localSide || e.dead) continue;
      if (e.kind === 'unit') {
        sig += `${id}:${e.order?.type || ''}:${e.order?.reverse ? 1 : 0}:${e.order?.targetId ?? ''}:${e.oq?.length || 0};`;
      } else if (e.kind === 'building' && e.weapon && e.focusTargetId != null) {
        sig += `${id}:tf:${e.focusTargetId};`;
      }
    }
    const dirty = sig !== this._qLastSig;
    if (!dirty && (++this._qTick % 3 !== 0)) return;
    this._qLastSig = sig;
    const g = this.qGroup;
    let lineIdx = 0, ringIdx = 0, dotIdx = 0;
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    // PR #45 贴合地形采样器：长距离队列/巡逻航线自动翻越坡道与高地台地，绝不穿模埋入地下
    const samplePathCoords = (nodes, lift = 0.14) => {
      const out = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i], b = nodes[i + 1];
        const steps = Math.max(1, Math.min(12, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2.2)));
        for (let s = (i === 0 ? 0 : 1); s <= steps; s++) {
          const t = s / steps;
          const sx = a.x + (b.x - a.x) * t, sy = a.y + (b.y - a.y) * t;
          out.push(sx, groundAt(sx, sy) + lift, sy);
        }
      }
      return out;
    };
    const acquireLine = (coords, mat) => {
      const count = coords.length / 3;
      let line = this._qLinePool[lineIdx++];
      if (!line) {
        const cap = Math.max(16, count);
        const geo = new THREE.BufferGeometry();
        const arr = new Float32Array(cap * 3);
        const attr = new THREE.BufferAttribute(arr, 3);
        geo.setAttribute('position', attr);
        line = new THREE.Line(geo, mat);
        line.renderOrder = 7;
        line.frustumCulled = false;
        this._qLinePool.push(line);
        g.add(line);
      }
      let posAttr = line.geometry.getAttribute('position');
      if (posAttr.count < count) {
        const cap = Math.max(count, posAttr.count * 2);
        posAttr = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
        line.geometry.setAttribute('position', posAttr);
      }
      posAttr.array.set(coords);
      posAttr.needsUpdate = true;
      line.geometry.setDrawRange(0, count);
      line.material = mat;
      line.visible = true;
      return line;
    };
    const acquireRing = (x, gy, y, mat, scale = 1) => {
      let ring = this._qRingPool[ringIdx++];
      if (!ring) {
        ring = new THREE.Mesh(this._qWpGeo, mat);
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 7;
        this._qRingPool.push(ring);
        g.add(ring);
      }
      ring.material = mat;
      ring.position.set(x, gy, y);
      ring.scale.setScalar(scale);
      ring.visible = true;
      return ring;
    };
    const acquireDot = (x, gy, y, mat, scale = 1) => {
      let dot = this._qDotPool[dotIdx++];
      if (!dot) {
        dot = new THREE.Mesh(this._qDotGeo, mat);
        dot.rotation.x = -Math.PI / 2;
        dot.renderOrder = 7;
        this._qDotPool.push(dot);
        g.add(dot);
      }
      dot.material = mat;
      dot.position.set(x, gy, y);
      dot.scale.setScalar(scale);
      dot.visible = true;
      return dot;
    };
    const addBeacon = (pt, mat, scale = 1) => {
      const gy = groundAt(pt.x, pt.y) + 0.10;
      acquireRing(pt.x, gy, pt.y, mat, scale);
      acquireDot(pt.x, gy + 0.01, pt.y, mat, scale);
    };
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (!e || e.side !== w.localSide || e.dead) continue;
      // V112 选中防御塔手动集火锁定时，绘制猩红激光锁敌连线与目标信标
      if (e.kind === 'building') {
        if (e.weapon && e.focusTargetId != null) {
          const ft = w.entities.get(e.focusTargetId);
          if (ft && !ft.dead && visibleToPlayer(w, ft)) {
            const st = this._qStyles.attack;
            acquireLine(samplePathCoords([{ x: e.x, y: e.y }, { x: ft.x, y: ft.y }], 0.20), st.line);
            addBeacon({ x: ft.x, y: ft.y }, st.wp, 1.25);
          }
        }
        continue;
      }
      if (e.kind !== 'unit') continue;
      // 固守/警戒画锚点圈（蓝=固守 / 琥珀=警戒，贴合高地地形）
      if (e.order?.type === 'hold' || e.order?.type === 'guard') {
        acquireRing(e.order.x, groundAt(e.order.x, e.order.y) + 0.10, e.order.y, e.order.type === 'hold' ? this._qHoldMat : this._qGuardMat, 2.6);
        continue;
      }
      // 巡逻画双端点青色贴地连线 + 双信标
      if (e.order?.type === 'patrol') {
        const pA = { x: e.order.x1, y: e.order.y1 }, pB = { x: e.order.x2, y: e.order.y2 };
        acquireLine(samplePathCoords([pA, pB], 0.15), this._qStyles.patrol.line);
        addBeacon(pA, this._qStyles.patrol.wp);
        addBeacon(pB, this._qStyles.patrol.wp);
      }
      // 按段渲染当前指令 + 全部 Shift 排队指令（每段严格使用自身指令语义配色，不再把攻移落点画成绿圈！）
      const legs = [];
      const curPt = resolveOrderVisualPoint(w, e.order);
      if (curPt) legs.push({ pt: curPt, style: resolveOrderLineStyle(e.order) });
      for (const q of (e.oq || [])) {
        const qp = resolveOrderVisualPoint(w, q);
        if (qp) legs.push({ pt: qp, style: resolveOrderLineStyle(q) });
      }
      if (!legs.length) continue;
      let prev = { x: e.x, y: e.y };
      for (const leg of legs) {
        const st = this._qStyles[leg.style] || this._qStyles.move;
        acquireLine(samplePathCoords([prev, leg.pt], 0.14), st.line);
        addBeacon(leg.pt, st.wp, leg.style === 'special' || leg.style === 'attack' ? 1.15 : 1.0);
        prev = leg.pt;
      }
    }
    for (let i = lineIdx; i < this._qLinePool.length; i++) this._qLinePool[i].visible = false;
    for (let i = ringIdx; i < this._qRingPool.length; i++) this._qRingPool[i].visible = false;
    for (let i = dotIdx; i < this._qDotPool.length; i++) this._qDotPool[i].visible = false;
  }

  // ---------- PR #18 池化零分配 3D 射程圈（选中防御塔/修理厂 + 远程/单选作战单位 + 悬停敌方炮塔威胁半径） ----------
  syncRangeRings(game, w) {
    if (!this.rrPool) {
      this.rrPool = [];
      this._rrGeo = new THREE.RingGeometry(0.992, 1.0, 96);
      this._rrFillGeo = new THREE.CircleGeometry(0.992, 64);
    }
    const specs = [];
    const selList = [];
    if (!game.formationDrag?.slots?.length) {
      for (const id of game.selection) {
        const e = w.entities.get(id);
        if (e && !e.dead && e.side === w.localSide) selList.push(e);
      }
    }
    const longRange = Renderer._LONG_RANGE_UNITS ??= new Set(['mlrs', 'longsword', 'sniper', 'prism', 'titan', 'carrier', 'aurora', 'gunship']);
    for (const e of selList) {
      const groundY = this.terrainField ? Math.max(0, this.terrainField.heightAt(e.x, e.y)) : 0;
      const onHigh = entityOnHighGround(w, e);
      if (e.kind === 'building') {
        if (e.weapon && WEAPONS[e.weapon]) {
          const wep = WEAPONS[e.weapon];
          const range = effectiveRange(e, wep, w);
          const offline = !!e.poweredOff || (w.power[e.side]?.low && !(e.overcharged > 0)) || (e.stun || 0) > 0;
          const ringColor = offline ? 0xff9e38 : wep.airOnly ? 0x5ce8ff : (onHigh ? 0x7ef7b2 : 0x7ee787);
          specs.push({ x: e.x, y: e.y, h: groundY, r: range, color: ringColor, op: offline ? 0.48 : wep.airOnly ? 0.48 : 0.46, fillOp: wep.airOnly ? 0.028 : 0.024 });
        } else if (e.type === 'bunker_civ' && e.garrison?.length > 0) {
          const bSpec = computeSelectedRangeSpec(w, e);
          if (bSpec) specs.push({ x: e.x, y: e.y, h: groundY, r: bSpec.range, color: 0xffd866, op: 0.46, fillOp: 0.026 });
        } else if (BUILDINGS[e.type]?.fieldHospital) {
          specs.push({ x: e.x, y: e.y, h: groundY, r: TERRAIN_RULES.hospital.nearRadius, color: 0x4effb4, op: 0.44, fillOp: 0.028 });
        } else if (BUILDINGS[e.type]?.repair) {
          specs.push({ x: e.x, y: e.y, h: groundY, r: ECON.repair.radius, color: 0x57e8ff, op: 0.40, fillOp: 0.025 });
        }
      } else if (e.kind === 'unit' && e.weapon && WEAPONS[e.weapon] && (longRange.has(e.type) || e.sieged || onHigh)) {
        const wep = WEAPONS[e.weapon];
        const range = effectiveRange(e, wep, w);
        specs.push({ x: e.x, y: e.y, h: groundY, r: range, color: onHigh ? 0x7ef7b2 : e.sieged ? 0xffc94d : 0x5eeeff, op: e.sieged ? 0.42 : 0.28, fillOp: e.sieged ? 0.022 : 0.010 });
        if (wep.minRange > 0) {
          specs.push({ x: e.x, y: e.y, h: groundY, r: wep.minRange, color: 0xff8a4c, op: 0.36, fillOp: 0 });
        }
      }
      if (e.kind === 'unit') {
        const pureSapper = selList.length > 0 && selList.every(x => x.kind === 'unit' && UNITS[x.type]?.capture);
        for (const hr of computeHeroAuraAndSkillRings(w, e, !!game.hoverHeroSkill, pureSapper)) {
          specs.push({ x: e.x, y: e.y, h: groundY, r: hr.r, color: hr.color, op: hr.op, fillOp: hr.fillOp });
        }
      }
      if (specs.length >= 16) break;
    }
    // 悬停可见敌方防御塔/驻防地堡/易爆油料堆：V200 仅在 hoverRangeRing 未渲染时兜底，彻底杜绝双圈重绘与半径冲突
    const hov = (!this.hoverRangeRing?.visible && game.hoverId != null) ? w.entities.get(game.hoverId) : null;
    if (hov && !hov.dead && hov.kind === 'building' && visibleToPlayer(w, hov)) {
      const hY = this.terrainField ? Math.max(0, this.terrainField.heightAt(hov.x, hov.y)) : 0;
      if (BUILDINGS[hov.type]?.explosiveTrap) {
        specs.push({ x: hov.x, y: hov.y, h: hY, r: BUILDINGS[hov.type].blastRadius || 4.2, color: 0xff7a28, op: 0.62, fillOp: 0.07 });
      } else if (w.hostile(w.localSide, hov.side) && hov.weapon && WEAPONS[hov.weapon]) {
        specs.push({ x: hov.x, y: hov.y, h: hY, r: effectiveRange(hov, WEAPONS[hov.weapon], w), color: 0xff5a52, op: 0.58, fillOp: 0.06 });
      } else if (w.hostile(w.localSide, hov.side) && hov.type === 'bunker_civ' && hov.garrison?.length > 0) {
        const bSpec = computeSelectedRangeSpec(w, hov);
        if (bSpec) specs.push({ x: hov.x, y: hov.y, h: hY, r: bSpec.range, color: 0xff5a52, op: 0.56, fillOp: 0.055 });
      }
    }
    // V154 悬停右侧微操单兵血条格 / 兵种胶囊 / 底部 1–9 编队徽章：在 3D 战场同步投射脉冲金色定位光环
    if (this._ghostThreatRings?.length) {
      for (const ht of this._ghostThreatRings.slice(0, 4)) {
        const hY = this.terrainField ? Math.max(0, this.terrainField.heightAt(ht.x, ht.y)) : 0;
        specs.push({ x: ht.x, y: ht.y, h: hY, r: ht.range, color: 0xff524a, op: 0.62, fillOp: 0.065 });
      }
    }
    if (game.hoverHudIds?.size > 0) {
      const pulse = 0.5 + 0.5 * Math.sin((this.animTime || 0) * 7.5);
      let added = 0;
      for (const hid of game.hoverHudIds) {
        const he = w.entities.get(hid);
        if (!he || he.dead || !visibleToPlayer(w, he)) continue;
        const hY = this.terrainField ? Math.max(0, this.terrainField.heightAt(he.x, he.y)) : 0;
        const rad = he.kind === 'building'
          ? Math.max(1.45, Math.max(he.w || 2, he.h || 2) * 0.72)
          : Math.max(1.08, (he.r || 0.55) * 2.0);
        specs.push({ x: he.x, y: he.y, h: hY, r: rad * (0.96 + 0.08 * pulse), color: 0xffe066, op: 0.78 + 0.2 * pulse, fillOp: 0.14 + 0.06 * pulse });
        if (++added >= 16) break;
      }
    }

    for (let i = 0; i < specs.length; i++) {
      let item = this.rrPool[i];
      if (!item) {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(
          this._rrGeo,
          new THREE.MeshBasicMaterial({ color: 0x7ee787, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        const fill = new THREE.Mesh(
          this._rrFillGeo,
          new THREE.MeshBasicMaterial({ color: 0x7ee787, side: THREE.DoubleSide, transparent: true, opacity: 0.04, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 5;
        g.add(fill, ring);
        this.scene.add(g);
        item = { g, ring, fill };
        this.rrPool.push(item);
      }
      const s = specs[i];
      item.g.visible = true;
      item.g.position.set(s.x, (s.h || 0) + 0.075, s.y);
      item.g.scale.setScalar(s.r);
      item.ring.material.color.setHex(s.color);
      item.ring.material.opacity = s.op;
      item.fill.visible = s.fillOp > 0;
      if (s.fillOp > 0) {
        item.fill.material.color.setHex(s.color);
        item.fill.material.opacity = s.fillOp;
      }
    }
    for (let i = specs.length; i < this.rrPool.length; i++) this.rrPool[i].g.visible = false;
  }

  // V207 战场持久 3D 立体炮弹坑（焦黑弹坑底盘 + 隆起土埂环 + 新坑 15s 余烬暗红微光，严格遵循战争迷雾与高地海拔，共享池零 WebGL 泄漏）
  _getCraterTex() {
    if (this._craterTex) return this._craterTex;
    if (typeof document === 'undefined') return null;
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0.0, 'rgba(14, 11, 9, 0.96)');
    g.addColorStop(0.42, 'rgba(26, 20, 16, 0.88)');
    g.addColorStop(0.68, 'rgba(64, 52, 40, 0.72)');
    g.addColorStop(0.84, 'rgba(92, 76, 58, 0.42)');
    g.addColorStop(1.0, 'rgba(40, 32, 24, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    // 放射状冲击沟纹与泥土碎斑
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.11;
      c.strokeStyle = i % 2 === 0 ? 'rgba(10, 8, 6, 0.42)' : 'rgba(128, 108, 84, 0.28)';
      c.lineWidth = 1.6 + (i % 3) * 0.8;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
      c.lineTo(64 + Math.cos(a) * (46 + (i % 4) * 4), 64 + Math.sin(a) * (46 + (i % 4) * 4));
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._craterTex = tex;
    return tex;
  }

  syncPersistentCraters(w) {
    const list = w?.craters;
    if (!list?.length) {
      if (this.craterMeshPool) for (const item of this.craterMeshPool) item.g.visible = false;
      return;
    }
    this.craterMeshPool ??= [];
    if (!this._craterPitGeo) {
      this._craterPitGeo = new THREE.CircleGeometry(1.08, 22);
      this._craterPitGeo.userData.shared = true;
    }
    if (!this._craterBermGeo) {
      // 有机不规则碎土弹坑埂：确定性多频谐波扰动半径与高度，告别机械光滑圆环
      const geo = new THREE.TorusGeometry(0.76, 0.14, 6, 28);
      const pos = geo.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        const a = Math.atan2(vy, vx);
        const jag = 1 + 0.14 * Math.sin(a * 3 + 0.6) + 0.09 * Math.cos(a * 5 - 0.4) + 0.06 * Math.sin(a * 7 + 1.1);
        const hJag = 0.72 + 0.34 * Math.sin(a * 4 + 0.9) + 0.22 * Math.cos(a * 6);
        pos.setXYZ(vi, vx * jag, vy * jag, vz * Math.max(0.25, hJag));
      }
      geo.computeVertexNormals();
      geo.userData.shared = true;
      this._craterBermGeo = geo;
    }
    if (!this._craterEmberGeo) {
      this._craterEmberGeo = new THREE.CircleGeometry(0.46, 18);
      this._craterEmberGeo.userData.shared = true;
    }
    const tex = this._getCraterTex();
    const fullVis = hasFullVision(w);
    const tick = w.tickCount || 0;
    const pulse = 0.65 + 0.35 * Math.sin(this.animTime * 4.8);
    let used = 0;
    for (let i = 0; i < list.length; i++) {
      const cr = list[i];
      if (!fullVis) {
        const tx = Math.floor(cr.x), ty = Math.floor(cr.y);
        if (!w.inBounds(tx, ty) || w.fog[w.idx(tx, ty)] === 0) continue;
      }
      let item = this.craterMeshPool[used];
      if (!item) {
        const g = new THREE.Group();
        const pitMat = new THREE.MeshBasicMaterial({
          ...(tex ? { map: tex } : { color: 0x1c1510 }),
          transparent: true, opacity: 0.90, depthWrite: false,
        });
        const pit = new THREE.Mesh(this._craterPitGeo, pitMat);
        pit.rotation.x = -Math.PI / 2;
        pit.position.y = 0.024;
        pit.renderOrder = 3;
        const bermMat = new THREE.MeshStandardMaterial({
          color: 0x3f3328, roughness: 0.98, metalness: 0.02,
        });
        const berm = new THREE.Mesh(this._craterBermGeo, bermMat);
        berm.rotation.x = Math.PI / 2;
        berm.scale.set(1, 1, 0.36);
        berm.position.y = 0.012;
        berm.receiveShadow = true;
        berm.renderOrder = 3;
        const emberMat = new THREE.MeshBasicMaterial({
          color: 0xff6218, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const ember = new THREE.Mesh(this._craterEmberGeo, emberMat);
        ember.rotation.x = -Math.PI / 2;
        ember.position.y = 0.036;
        ember.renderOrder = 4;
        g.add(pit, berm, ember);
        this.scene.add(g);
        item = { g, pit, berm, ember };
        this.craterMeshPool.push(item);
      }
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(cr.x, cr.y)) : 0;
      const age = Math.max(0, tick - (cr.createdAt ?? -9999));
      const hot = age < 450 ? (1 - age / 450) : 0;
      item.g.visible = true;
      item.g.position.set(cr.x, gy, cr.y);
      item.g.rotation.y = ((cr.x * 13.7 + cr.y * 7.3) % 6.283);
      item.g.scale.set(cr.r, Math.min(1.35, 0.72 + cr.r * 0.25), cr.r);
      item.ember.visible = hot > 0.03;
      if (item.ember.visible) item.ember.material.opacity = hot * 0.56 * pulse;
      used++;
    }
    for (let i = used; i < this.craterMeshPool.length; i++) this.craterMeshPool[i].g.visible = false;
  }

  // V83 英雄连风格 3D 弹坑掩体战术环（仅选中地面步兵且非高空总览时点亮，严守战争迷雾，零泄漏复用池）
  syncCraterCoverOverlay(game, w) {
    const camDist = this.viewCam?.dist ?? this.cam?.dist ?? 24;
    const covers = camDist < 44 ? collectVisibleCraterCovers(w, game?.selection) : [];
    if (!covers.length) {
      if (this.craterRingPool) for (const item of this.craterRingPool) item.g.visible = false;
      return;
    }
    this.craterRingPool ??= [];
    this._craterRingGeo ??= new THREE.RingGeometry(0.86, 1.0, 28);
    this._craterFillGeo ??= new THREE.CircleGeometry(0.86, 24);
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 4.2);
    for (let i = 0; i < covers.length; i++) {
      let item = this.craterRingPool[i];
      if (!item) {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(
          this._craterRingGeo,
          new THREE.MeshBasicMaterial({ color: 0x5effb8, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        const fill = new THREE.Mesh(
          this._craterFillGeo,
          new THREE.MeshBasicMaterial({ color: 0x5effb8, side: THREE.DoubleSide, transparent: true, opacity: 0.08, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 5;
        g.add(fill, ring);
        this.scene.add(g);
        item = { g, ring, fill };
        this.craterRingPool.push(item);
      }
      const c = covers[i];
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(c.x, c.y)) : 0;
      item.g.visible = true;
      item.g.position.set(c.x, gy + 0.085, c.y);
      item.g.scale.setScalar(c.r);
      item.ring.material.color.setHex(c.occupied ? 0x8affd2 : 0x46e89e);
      item.ring.material.opacity = c.occupied ? 0.78 : (0.40 + 0.16 * pulse);
      item.fill.material.color.setHex(c.occupied ? 0x7effcc : 0x3ad88e);
      item.fill.material.opacity = c.occupied ? 0.14 : (0.05 + 0.03 * pulse);
    }
    for (let i = covers.length; i < this.craterRingPool.length; i++) this.craterRingPool[i].g.visible = false;
  }

  // PR #26 3D 团战战术信号光柱 + 地面波纹 + 漂浮战术图标
  syncTeamPings() {
    const w = this.world;
    this.pingMeshes ??= new Map();
    const live = new Set();
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    for (const p of w.pings || []) {
      if (!(w.spectating || w.replaying) && !w.allied(w.localSide, p.side)) continue;
      live.add(p.id);
      let g = this.pingMeshes.get(p.id);
      const spec = PING_KINDS[p.kind] || PING_KINDS.attack;
      if (!g) {
        g = new THREE.Group();
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.32, 5.4, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: spec.hex, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
        );
        beam.position.y = 2.7;
        beam.renderOrder = 12;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.82, 1.08, 32),
          new THREE.MeshBasicMaterial({ color: spec.hex, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.08;
        ring.renderOrder = 11;
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.42),
          new THREE.MeshBasicMaterial({ color: spec.hex, transparent: true, opacity: 0.92 }),
        );
        gem.position.y = 2.4;
        gem.renderOrder = 13;
        const cv = document.createElement('canvas');
        cv.width = 220; cv.height = 54;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = 'rgba(8, 16, 28, 0.88)';
        ctx.fillRect(6, 6, 208, 42);
        ctx.strokeStyle = spec.color;
        ctx.lineWidth = 3;
        ctx.strokeRect(7.5, 7.5, 205, 39);
        ctx.font = '800 22px "PingFang SC", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = spec.color;
        const ico = { attack: '⚔', defend: '🛡', rally: '🚩', danger: '⚠' }[p.kind] || '📡';
        const txt = isEn() ? `${ico} ${spec.en}` : `${ico} ${spec.zh}`;
        ctx.fillText(txt, 110, 27);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        badge.scale.set(2.9, 0.72, 1);
        badge.position.y = 3.65;
        badge.renderOrder = 25;
        g.add(beam, ring, gem, badge);
        g.userData = { beam, ring, gem, badge };
        this.scene.add(g);
        this.pingMeshes.set(p.id, g);
      }
      const gy = groundAt(p.x, p.y);
      const fade = Math.min(1, p.ttl / 40);
      const wave = ((this.animTime * 1.6) % 1);
      g.position.set(p.x, gy, p.y);
      g.userData.ring.scale.setScalar(0.65 + wave * 1.65);
      g.userData.ring.material.opacity = (1 - wave) * 0.92 * fade;
      g.userData.beam.material.opacity = 0.36 * fade;
      g.userData.gem.position.y = 2.3 + Math.sin(this.animTime * 5.2) * 0.25;
      g.userData.gem.rotation.y = this.animTime * 2.4;
      g.userData.gem.material.opacity = 0.92 * fade;
      g.userData.badge.material.opacity = fade;
    }
    for (const [id, m] of this.pingMeshes) {
      if (!live.has(id)) { this.scene.remove(m); this.disposeModel(m); this.pingMeshes.delete(id); }
    }
  }

  // PR #26 3D 装甲战术烟雾遮蔽罩（蓝灰半透明穹顶 + 地面边环 + 持续翻涌浓烟粒子）
  syncSmokeClouds() {
    const w = this.world;
    this.smokeMeshes ??= new Map();
    const live = new Set();
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    for (const c of w.smokeClouds || []) {
      const tx = Math.floor(c.x), ty = Math.floor(c.y);
      const seen = hasFullVision(w) || (c.side && w.allied(w.localSide, c.side))
        || (w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2);
      if (!seen) continue;
      live.add(c.id);
      let g = this.smokeMeshes.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(c.r, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
          new THREE.MeshBasicMaterial({ color: 0xa6cde0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
        );
        dome.renderOrder = 9;
        const rim = new THREE.Mesh(
          new THREE.RingGeometry(c.r - 0.14, c.r, 48),
          new THREE.MeshBasicMaterial({ color: 0xc2ecff, transparent: true, opacity: 0.58, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = 0.08;
        rim.renderOrder = 8;
        g.add(dome, rim);
        g.userData = { dome, rim, puffT: 0 };
        this.scene.add(g);
        this.smokeMeshes.set(c.id, g);
      }
      const gy = groundAt(c.x, c.y);
      const fade = Math.min(1, c.ttl / 36);
      g.position.set(c.x, gy, c.y);
      g.userData.dome.material.opacity = 0.22 * fade;
      g.userData.rim.material.opacity = 0.58 * fade;
      if (this.animDt > 0 && (g.userData.puffT -= this.animDt) <= 0) {
        g.userData.puffT = 0.14;
        const a = Math.random() * Math.PI * 2, rr = Math.random() * (c.r * 0.72);
        this.particles.spawn({
          layer: 'smoke',
          x: c.x + Math.cos(a) * rr, y: gy + 0.35 + Math.random() * 0.45, z: c.y + Math.sin(a) * rr,
          vx: (Math.random() - 0.5) * 0.35, vy: 0.28 + Math.random() * 0.28, vz: (Math.random() - 0.5) * 0.35,
          life: 0.95, size: 0.75, sizeEnd: 1.55, col0: 0xd0e8f4, col1: 0x6f8fa4, alpha: 0.48 * fade,
        });
      }
    }
    for (const [id, m] of this.smokeMeshes) {
      if (!live.has(id)) { this.scene.remove(m); this.disposeModel(m); this.smokeMeshes.delete(id); }
    }
  }

  // PR #26 高威胁来袭打击地面红色预警圈（超级武器 / 巡航导弹 / 基洛夫航弹 / 远程火箭弹可预判躲避）
  syncDangerTelegraphs() {
    const w = this.world;
    this.dangerPool ??= [];
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);
    const alerts = [];
    const en = getLang() === 'en';
    for (const st of w.strikes || []) {
      const spec = buildSuperStrikeTelegraphSpec(st, en);
      if (spec) alerts.push(spec);
    }
    // PR #36 F4 精导空袭 / 喀秋莎饱和炮击地面收缩预警圈（敌方打击点仅在可见区或己方目标区显示，绝不透视黑雾）
    const tileSeen = (x, y) => {
      if (hasFullVision(w)) return true;
      const tx = Math.floor(x), ty = Math.floor(y);
      return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
    };
    for (const st of w.airStrikes || []) {
      if (!hasFullVision(w) && w.hostile(w.localSide, st.side) && !tileSeen(st.x, st.y)) continue;
      const maxD = st.maxDelay || (st.kind === 'barrage' ? 58 : 34);
      const frac = 1 - Math.min(1, Math.max(0, (st.delay ?? 0) / maxD));
      alerts.push({ x: st.x, y: st.y, r: Math.max(1.4, st.splash || 2.2), frac });
      if (alerts.length >= 16) break;
    }
    const heavyWep = new Set(['cruise', 'kirovW', 'mlrsW']);
    for (const p of w.projectiles || []) {
      if (!heavyWep.has(p.weapon)) continue;
      if (!w.spectating && !w.hostile(w.localSide, p.side)) continue;
      if (!hasFullVision(w) && !tileSeen(p.x, p.y) && !tileSeen(p.tx, p.ty)) continue;
      const splash = WEAPONS[p.weapon]?.splash || 1.2;
      const frac = 1 - Math.min(1, Math.hypot(p.tx - p.x, p.ty - p.y) / Math.max(0.5, p.totalDist || 1));
      alerts.push({ x: p.tx, y: p.ty, r: Math.max(1.1, splash), frac });
      if (alerts.length >= 16) break;
    }
    // V47/V48 旗舰 / Boss 地面红色蓄力预警圈（1.8s 收缩读条 + 世界坐标倒计时与可打断标签）
    for (const e of w.entities.values()) {
      if (e.dead || e.kind !== 'unit' || !e.telegraph) continue;
      if (!hasFullVision(w) && !visibleToPlayer(w, e)) continue;
      const tg = e.telegraph;
      const frac = 1 - Math.min(1, Math.max(0, tg.ttl / Math.max(1, tg.max || 54)));
      const remSec = Math.max(0.1, tg.ttl / TICK_RATE).toFixed(1);
      const en = getLang() === 'en';
      const label = en
        ? `⚠ ${tg.labelEn || 'BOSS STRIKE'} ${remSec}s · EMP`
        : `⚠ ${tg.labelZh || '旗舰蓄力'} ${remSec}s · 可打断`;
      alerts.push({ x: tg.x, y: tg.y, r: Math.max(1.8, tg.r || 3.0), frac, isBossTelegraph: true, label });
      if (alerts.length >= 16) break;
    }
    for (let i = 0; i < alerts.length; i++) {
      let item = this.dangerPool[i];
      if (!item) {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(
          new THREE.RingGeometry(0.93, 1.0, 40),
          new THREE.MeshBasicMaterial({ color: 0xff4438, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        outer.rotation.x = -Math.PI / 2;
        outer.renderOrder = 10;
        const inner = new THREE.Mesh(
          new THREE.RingGeometry(0.90, 0.98, 40),
          new THREE.MeshBasicMaterial({ color: 0xffc652, transparent: true, opacity: 0.78, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        inner.rotation.x = -Math.PI / 2;
        inner.renderOrder = 10;
        const fill = new THREE.Mesh(
          new THREE.CircleGeometry(1.0, 32),
          new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 9;
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.55, 18, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x4ef6ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        beam.renderOrder = 11;
        beam.visible = false;
        g.add(fill, outer, inner, beam);
        this.scene.add(g);
        let labelSp = null, lCv = null, lTex = null;
        if (typeof document !== 'undefined') {
          lCv = document.createElement('canvas');
          lCv.width = 380; lCv.height = 54;
          lTex = new THREE.CanvasTexture(lCv);
          lTex.colorSpace = THREE.SRGBColorSpace;
          labelSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: lTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
          labelSp.scale.set(4.4, 0.62, 1);
          labelSp.renderOrder = 25;
          labelSp.visible = false;
          this.scene.add(labelSp);
        }
        item = { g, outer, inner, fill, beam, labelSp, lCv, lTex, lastLabel: '' };
        this.dangerPool.push(item);
      }
      const a = alerts[i];
      const pulse = 0.72 + 0.28 * Math.sin(this.animTime * 14);
      const gy = groundAt(a.x, a.y);
      const rad = Math.max(0.5, a.r);
      item.g.visible = true;
      item.g.position.set(a.x, gy + 0.09, a.y);
      item.g.scale.setScalar(rad);
      item.outer.material.color.setHex(a.outerHex ?? 0xff4438);
      item.inner.material.color.setHex(a.innerHex ?? 0xffc652);
      item.fill.material.color.setHex(a.fillHex ?? 0xff3b30);
      item.outer.material.opacity = 0.86 * pulse;
      item.inner.scale.setScalar(Math.max(0.15, 1 - a.frac));
      item.fill.material.opacity = 0.055 + a.frac * 0.075;
      if (item.beam) {
        item.beam.visible = !!a.isSuperStrike;
        if (a.isSuperStrike) {
          const bw = (0.42 + (1 - a.frac) * 0.95) / rad;
          item.beam.position.set(0, 9 / rad, 0);
          item.beam.scale.set(bw, 1 / rad, bw);
          item.beam.material.color.setHex(a.outerHex);
          item.beam.material.opacity = (0.34 + a.frac * 0.44) * pulse;
        }
      }
      if ((a.isBossTelegraph || a.isSuperStrike) && a.label && item.labelSp) {
        const sig = `${a.label}|${a.strokeCss || ''}`;
        if (item.lastLabel !== sig) {
          item.lastLabel = sig;
          const lc = item.lCv.getContext('2d');
          lc.clearRect(0, 0, 380, 54);
          lc.font = '800 21px "PingFang SC", "SF Pro Display", system-ui, sans-serif';
          const tw = Math.min(344, Math.ceil(lc.measureText(a.label).width));
          const pw = tw + 30, ph = 38, px = (380 - pw) * 0.5, py = 8;
          lc.fillStyle = a.bgCss || 'rgba(34, 8, 10, 0.90)';
          lc.beginPath();
          lc.roundRect ? lc.roundRect(px, py, pw, ph, 10) : lc.rect(px, py, pw, ph);
          lc.fill();
          lc.lineWidth = 2.4;
          lc.strokeStyle = a.strokeCss || '#ff5844';
          lc.stroke();
          lc.fillStyle = a.isIon ? '#d8fbff' : '#ffe58f';
          lc.textAlign = 'center';
          lc.textBaseline = 'middle';
          lc.fillText(a.label, 190, py + ph * 0.5 + 1);
          item.lTex.needsUpdate = true;
        }
        item.labelSp.position.set(a.x, gy + (a.isSuperStrike ? 2.15 : 1.55) + 0.1 * pulse, a.y);
        item.labelSp.visible = true;
      } else if (item.labelSp) {
        item.labelSp.visible = false;
      }
    }
    for (let i = alerts.length; i < this.dangerPool.length; i++) {
      this.dangerPool[i].g.visible = false;
      if (this.dangerPool[i].labelSp) this.dangerPool[i].labelSp.visible = false;
    }
  }

  _disposeWildfire(g) {
    if (!g) return;
    this.scene.remove(g);
    g.traverse(m => {
      if (!m.isMesh) return;
      m.geometry?.dispose();
      if (m.material && !m.material.userData?.shared) m.material.dispose();
    });
  }

  // PR #41 3D 矿晶开采实时缩减与枯竭移除（按剩余矿量 5 阶动态缩放，采空彻底清场不再残留满晶）
  syncOreDepletion(force = false) {
    const w = this.world;
    if (!this.oreLookup?.length || !w?.ore) return;
    if (!force && w.tickCount - (this._oreSyncTick ?? -999) < 12 && this._oreTerrainVer === w.terrainVersion) return;
    this._oreSyncTick = w.tickCount;
    this._oreTerrainVer = w.terrainVersion;
    const SCALE_BY_TIER = [0, 0.42, 0.66, 0.85, 1.0];
    const dummy = this._oreDummy ??= new THREE.Object3D();
    const zero = this._oreZero ??= new THREE.Matrix4().makeScale(0, 0, 0);
    const dirtyMeshes = new Set();
    for (const rec of this.oreLookup) {
      const rem = w.tiles[rec.idx] === T.ORE ? (w.ore[rec.idx] || 0) : 0;
      const frac = Math.max(0, Math.min(1, rem / rec.maxOre));
      const tier = rem <= 0 ? 0 : frac <= 0.30 ? 1 : frac <= 0.60 ? 2 : frac <= 0.85 ? 3 : 4;
      if (tier === rec.lastTier) continue;
      rec.lastTier = tier;
      if (tier === 0) {
        for (let mi = 0; mi < rec.meshes.length; mi++) {
          rec.meshes[mi].setMatrixAt(rec.index, zero);
          dirtyMeshes.add(rec.meshes[mi]);
        }
      } else {
        const k = SCALE_BY_TIER[tier];
        dummy.position.set(rec.x, rec.y, rec.z);
        dummy.scale.set(rec.sx * (0.7 + 0.3 * k), rec.sy * k, rec.sz * (0.7 + 0.3 * k));
        dummy.rotation.set(0, rec.ry, 0);
        dummy.updateMatrix();
        for (let mi = 0; mi < rec.meshes.length; mi++) {
          rec.meshes[mi].setMatrixAt(rec.index, dummy.matrix.clone().multiply(rec.locals[mi]));
          dirtyMeshes.add(rec.meshes[mi]);
        }
      }
    }
    for (const im of dirtyMeshes) im.instanceMatrix.needsUpdate = true;
  }

  // PR #28 深度战场物理环境表现：真实焦黑树桩/倒伏焦木 + 有机尖焰林火与动态火光 + 实车克隆烧焦坦克残骸
  syncWildfiresAndWrecks() {
    const w = this.world;
    // V197: 渲染层严禁反向改写模拟层 w.weather，所有天象均由模拟层确定性驱动，确保直播/回放/联机锁步零分叉
    const groundAt = (x, y) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, y)) : 0);

    // 1) 已烧毁的林格：抹除原树 InstancedMesh + 生成 3D 焦黑劈裂树桩、倒伏焦木、碳化灰烬与微红余火！
    this.stumpMeshes ??= new Map();
    if (w.burnedTrees?.size && this.treeLookup) {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const key of w.burnedTrees) {
        if (this._hiddenTrees?.has(key)) continue;
        this._hiddenTrees?.add(key);
        const rec = this.treeLookup.get(key);
        if (rec) {
          for (const im of rec.meshes) {
            im.setMatrixAt(rec.index, zero);
            im.instanceMatrix.needsUpdate = true;
          }
        }
        const [tx, ty] = key.split(',').map(Number);
        const cx = tx + 0.5, cz = ty + 0.5;
        const gy = groundAt(cx, cz);
        this.spawnScorch(cx, cz, 1.4, true);
        if (!this.stumpMeshes.has(key)) {
          const sg = new THREE.Group();
          const charWood = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.96, metalness: 0.08 });
          const ashMat = new THREE.MeshStandardMaterial({ color: 0x2c2724, roughness: 0.98, metalness: 0.04 });
          const coalMat = new THREE.MeshBasicMaterial({ color: 0xff5a18, transparent: true, opacity: 0.78 });
          const hSeed = ((tx * 37 + ty * 91) & 255) / 255;
          // 焦黑断桩（锥台 + 倾斜锯齿断茬）
          const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 0.34 + hSeed * 0.14, 7), charWood);
          stump.position.set((hSeed - 0.5) * 0.25, 0.16, (0.5 - hSeed) * 0.22);
          stump.rotation.set(0.08, hSeed * 6.28, -0.10);
          stump.castShadow = true;
          // 倒伏焦黑树干（横卧焦土边缘，履带可直接碾压通过）
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.105, 0.92, 6), charWood);
          log.rotation.z = Math.PI / 2 - 0.04;
          log.rotation.y = hSeed * Math.PI * 2;
          log.position.set(Math.cos(hSeed * 6) * 0.28, 0.08, Math.sin(hSeed * 6) * 0.28);
          log.castShadow = true;
          // 焦炭灰堆与微光余烬碳块
          const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.05, 8), ashMat);
          ash.position.y = 0.02;
          sg.add(stump, log, ash);
          for (let k = 0; k < 3; k++) {
            const coal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.06), coalMat);
            const ang = k * 2.1 + hSeed * 4;
            coal.position.set(Math.cos(ang) * 0.22, 0.045, Math.sin(ang) * 0.22);
            coal.rotation.y = ang;
            sg.add(coal);
          }
          sg.position.set(cx, gy, cz);
          this.scene.add(sg);
          this.stumpMeshes.set(key, sg);
        }
      }
    }

    // 2) 活跃森林山火：实时 GPU GLSL 湍流跃动火舌着色器（零静态贴片硬边）+ 统一风场偏斜 + 动态暖光照明与浓烟火星
    this.wildfireMeshes ??= new Map();
    const wind = this.scenic?.getWind?.(this.animTime) || { x: 0.55, z: 0.16, strength: 0.8 };
    if (!this._wildfireMat) {
      this._wildfireMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uWind: { value: 0.35 },
        },
        vertexShader: /* glsl */`
          uniform float uTime;
          uniform float uWind;
          varying vec2 vUv;
          varying float vPhase;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            vPhase = fract(sin(dot(wp.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
            vec3 pos = position;
            // 随风与热气流柔顺摆动火舌梢端
            float bend = pow(uv.y, 1.65);
            pos.x += (uWind * 0.42 + sin(uTime * 5.8 + uv.y * 4.2 + vPhase) * 0.14) * bend;
            pos.z += cos(uTime * 4.7 + uv.y * 3.6 + vPhase) * 0.08 * bend;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }`,
        fragmentShader: /* glsl */`
          uniform float uTime;
          varying vec2 vUv;
          varying float vPhase;
          float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vnoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
          }
          float fbm(vec2 p) {
            return vnoise(p) * 0.56 + vnoise(p * 2.13 + vec2(1.7, 3.1)) * 0.30 + vnoise(p * 4.41 + vec2(5.2, 1.3)) * 0.14;
          }
          void main() {
            vec2 uv = vUv;
            // 向上持续升腾滚涌的双频湍流火焰场
            float n1 = fbm(vec2(uv.x * 3.8 + vPhase, uv.y * 2.6 - uTime * 2.65));
            float n2 = fbm(vec2(uv.x * 7.2 - vPhase * 0.7, uv.y * 5.1 - uTime * 4.1));
            float turb = n1 * 0.65 + n2 * 0.35;
            float cx = abs(uv.x - 0.5) * 2.0;
            // 底部宽润、顶部随湍流撕裂成多股尖锐火舌
            float widthEnv = mix(0.92, 0.12, pow(uv.y, 0.85));
            float shape = 1.0 - smoothstep(widthEnv * 0.25, widthEnv, cx + (turb - 0.52) * (0.58 + uv.y * 0.65));
            float baseFade = smoothstep(0.0, 0.15, uv.y);
            float topFade = 1.0 - smoothstep(0.45, 0.98, uv.y + (0.5 - turb) * 0.55);
            float heat = clamp(shape * baseFade * topFade * (0.85 + turb * 0.75), 0.0, 1.0);
            if (heat < 0.04) discard;
            // 丝滑黑体火色梯度（避免 HDR Bloom 过曝发白）：深赤红烟梢 → 炽烈熔橙 → 温润琥珀金 → 柔亮暖白芯
            vec3 colCrimson = vec3(0.68, 0.08, 0.015);
            vec3 colOrange  = vec3(0.96, 0.30, 0.035);
            vec3 colGold    = vec3(1.00, 0.68, 0.18);
            vec3 colCore    = vec3(1.00, 0.91, 0.58);
            float coreMix = clamp((1.0 - uv.y * 1.25) * heat, 0.0, 1.0);
            vec3 col = mix(colCrimson, colOrange, smoothstep(0.08, 0.44, heat));
            col = mix(col, colGold, smoothstep(0.42, 0.78, heat + coreMix * 0.25));
            col = mix(col, colCore, smoothstep(0.76, 0.98, coreMix * 1.12));
            float alpha = smoothstep(0.04, 0.56, heat) * 0.85;
            gl_FragColor = vec4(col, alpha);
          }`,
      });
      this._wildfireMat.userData = { shared: true };
    }
    this._wildfireMat.uniforms.uTime.value = this.animTime;
    this._wildfireMat.uniforms.uWind.value = Math.min(1.2, wind.strength * 0.55);
    if (!this._emberTex) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const c = cv.getContext('2d');
      const g = c.createRadialGradient(64, 64, 4, 64, 64, 60);
      g.addColorStop(0, 'rgba(255,110,24,0.58)');
      g.addColorStop(0.45, 'rgba(195,42,8,0.30)');
      g.addColorStop(0.80, 'rgba(40,12,4,0.16)');
      g.addColorStop(1, 'rgba(20,6,2,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.userData = { shared: true };
      this._emberTex = tex;
    }
    const liveFires = new Set();
    let fireSumX = 0, fireSumY = 0, fireSumZ = 0, fireCount = 0;
    for (const f of w.wildfires || []) {
      const seen = hasFullVision(w) || (w.inBounds(f.tx, f.ty) && w.fog[w.idx(f.tx, f.ty)] === 2);
      if (!seen) continue;
      liveFires.add(f.key);
      let g = this.wildfireMeshes.get(f.key);
      const fx = f.tx + 0.5, fz = f.ty + 0.5;
      const gy = groundAt(fx, fz);
      fireSumX += fx; fireSumY += gy; fireSumZ += fz; fireCount++;
      if (!g) {
        g = new THREE.Group();
        const planes = [];
        // 三组错落交叉的 GPU 湍流火舌曲面（自带细分纵向段，随风柔和弯曲，毫无纸片生硬感）
        const offsets = [[0, 0, 1.30, 1.72, 0], [0.24, -0.18, 0.96, 1.28, 1.05], [-0.22, 0.18, 1.02, 1.38, 2.15]];
        for (let i = 0; i < offsets.length; i++) {
          const [ox, oz, pw, ph, ry] = offsets[i];
          const pl = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph, 2, 5), this._wildfireMat);
          pl.position.set(ox, ph * 0.45, oz);
          pl.rotation.y = ry + ((f.tx * 1.7 + f.ty) % 1);
          pl.renderOrder = 10 + i;
          g.add(pl);
          planes.push(pl);
        }
        const ember = new THREE.Mesh(
          new THREE.PlaneGeometry(1.65, 1.65),
          new THREE.MeshBasicMaterial({ map: this._emberTex, transparent: true, opacity: 0.72, depthWrite: false }),
        );
        ember.rotation.x = -Math.PI / 2;
        ember.position.y = 0.05;
        ember.renderOrder = 4;
        g.add(ember);
        g.userData = { planes, ember, fxT: 0 };
        this.scene.add(g);
        this.wildfireMeshes.set(f.key, g);
      }
      g.position.set(fx, gy, fz);
      const phase = this.animTime * 9.5 + f.tx * 2.9 + f.ty * 1.7;
      g.userData.ember.scale.setScalar(0.95 + Math.sin(phase * 0.8) * 0.08);
      if (this.animDt > 0 && (g.userData.fxT -= this.animDt) <= 0) {
        g.userData.fxT = 0.09 + Math.random() * 0.08;
        // 升腾火星微粒（顺统一风向飘移）
        this.particles?.spawn?.({
          layer: 'spark', x: fx + (Math.random() - 0.5) * 0.7, y: gy + 0.55 + Math.random() * 0.5, z: fz + (Math.random() - 0.5) * 0.7,
          vx: wind.x * 1.05 + (Math.random() - 0.5) * 0.45, vy: 1.85 + Math.random() * 1.5, vz: wind.z * 1.05 + (Math.random() - 0.5) * 0.45,
          life: 0.90 + Math.random() * 0.5, size: 0.11, sizeEnd: 0.02, col0: 0xffe48a, col1: 0xff4c12, alpha: 0.96, grav: -0.35,
        });
        // 滚滚深灰暗红森林浓烟（顺统一风场拉出斜向烟带）
        this.particles?.spawn?.({
          layer: 'smoke', x: fx + (Math.random() - 0.5) * 0.5, y: gy + 1.05, z: fz + (Math.random() - 0.5) * 0.5,
          vx: wind.x * 1.15 + (Math.random() - 0.5) * 0.25, vy: 1.45 + Math.random() * 0.65, vz: wind.z * 1.15 + (Math.random() - 0.5) * 0.25,
          life: 1.95, size: 0.52, sizeEnd: 1.95, col0: 0x2b2420, col1: 0x141210, alpha: 0.56,
        });
      }
    }
    for (const [k, m] of this.wildfireMeshes) {
      if (!liveFires.has(k)) { this.scene.remove(m); this._disposeWildfire(m); this.wildfireMeshes.delete(k); }
    }
    // 动态林火暖光照明（真实照亮四周树干、地表与经过的坦克钢甲）
    if (fireCount > 0) {
      if (!this.wildfireLight) {
        this.wildfireLight = new THREE.PointLight(0xff6b22, 12, 14, 1.7);
        this.scene.add(this.wildfireLight);
      }
      this.wildfireLight.visible = true;
      this.wildfireLight.position.set(fireSumX / fireCount, fireSumY / fireCount + 1.7, fireSumZ / fireCount);
      this.wildfireLight.intensity = 10.5 + Math.sin(this.animTime * 14) * 2.2 + Math.cos(this.animTime * 23) * 1.3;
    } else if (this.wildfireLight) {
      this.wildfireLight.visible = false;
    }

    // 3) 真实烧焦 3D 坦克残骸与建筑脚手架清理（已独立抽离至 destructionSystem.js）
    this.wrecksMgr?.sync({
      world: w,
      selection: this.game?.selection,
      groundAt,
      animTime: this.animTime,
      animDt: this.animDt,
      particles: this.particles,
      spawnScorch: (sx, sz, sr, hot) => this.spawnScorch(sx, sz, sr, hot),
    });
    this.constructRigs?.prune(w.entities);
    this.syncMines(w, groundAt);
    this.floatText?.update(this.animDt, this.viewCam?.dist ?? this.cam?.dist ?? 24);
    // V53 面向对象活体世界总线每帧更新（暂停时冻结，零模拟污染）
    if (this.livingActors && !this.game?.paused) {
      const lctx = this.livingContext();
      if (w.winner && !this._livingWinCelebrated) {
        this._livingWinCelebrated = true;
        if (w.winner === w.localSide) this.livingActors.dispatchEvent({ type: 'victory', global: true }, lctx);
      }
      // 重甲/矿车行进时每隔 ~0.4s 向邻近树木/矿晶发送地面震颤脉冲
      if ((this._unitPassT = (this._unitPassT || 0) - this.animDt) <= 0) {
        this._unitPassT = 0.42;
        for (const u of w.entities.values()) {
          if (u.dead || u.kind !== 'unit' || !u.path) continue;
          if (!hasFullVision(w) && !visibleToPlayer(w, u)) continue;
          const ud = UNITS[u.type];
          if (!ud || ud.fly || ud.inf) continue;
          if (!lctx.isNearCam(u.x, u.y, 26)) continue;
          this.livingActors.dispatchEvent({
            type: 'unitPass', x: u.x, z: u.y, radius: 2.3,
            heavy: ud.armor === 'heavy' || u.type === 'harvester', unitType: u.type,
          }, lctx);
        }
      }
      this.livingActors.update(this.animDt, this.animTime, lctx);
    }
  }

  // V53 高锐度矢量微标纹理缓存（喇叭声波 / 战术感叹号 / 欢呼星标 / 音符 / 金矿数值牌）
  getLivingIconTexture(icon, color = '#62f2ff', label = '') {
    if (!this._livingIconTexCache) this._livingIconTexCache = new Map();
    const key = `${icon}|${color}|${label}`;
    const hit = this._livingIconTexCache.get(key);
    if (hit) {
      // LRU 保活
      this._livingIconTexCache.delete(key);
      this._livingIconTexCache.set(key, hit);
      return hit;
    }
    const isPill = icon === 'ore' && label;
    const cv = document.createElement('canvas');
    cv.width = isPill ? 180 : 128;
    cv.height = isPill ? 80 : 128;
    const c = cv.getContext('2d');
    const cx = cv.width / 2, cy = cv.height / 2;

    if (isPill) {
      // 经典 C&C 极简金矿纯数字微牌（例如 $500）
      c.fillStyle = 'rgba(10, 18, 28, 0.88)';
      c.strokeStyle = color;
      c.lineWidth = 4;
      c.beginPath();
      c.roundRect(12, 14, cv.width - 24, cv.height - 28, 24);
      c.fill();
      c.stroke();
      c.font = '800 34px "JetBrains Mono", system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = color;
      c.fillText(label, cx, cy + 1);
    } else {
      // 外圈柔光 + 军工磨砂深色圆章 + 锐利亮边
      const grad = c.createRadialGradient(cx, cy, 24, cx, cy, 58);
      grad.addColorStop(0, 'rgba(8, 18, 30, 0.92)');
      grad.addColorStop(0.76, 'rgba(8, 18, 30, 0.86)');
      grad.addColorStop(1, 'rgba(8, 18, 30, 0)');
      c.fillStyle = grad;
      c.beginPath();
      c.arc(cx, cy, 58, 0, Math.PI * 2);
      c.fill();

      c.save();
      c.shadowColor = color;
      c.shadowBlur = 12;
      c.strokeStyle = color;
      c.lineWidth = 4.5;
      c.beginPath();
      if (icon === 'alert') {
        // 战术菱形警报徽章
        c.moveTo(cx, 16); c.lineTo(112, cy); c.lineTo(cx, 112); c.lineTo(16, cy); c.closePath();
      } else {
        c.arc(cx, cy, 44, 0, Math.PI * 2);
      }
      c.fillStyle = icon === 'alert' ? 'rgba(38, 10, 12, 0.92)' : 'rgba(9, 20, 34, 0.9)';
      c.fill();
      c.stroke();
      c.restore();

      c.fillStyle = color;
      c.strokeStyle = color;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      if (icon === 'speak') {
        // 战术电台喇叭 + 3 条声波弧，清晰传达「谁在说话」
        c.beginPath();
        c.moveTo(35, 55); c.lineTo(48, 55); c.lineTo(64, 41); c.lineTo(64, 87); c.lineTo(48, 73); c.lineTo(35, 73);
        c.closePath();
        c.fill();
        c.lineWidth = 4.6;
        for (const r of [12, 22, 31]) {
          c.beginPath();
          c.arc(66, 64, r, -0.68, 0.68);
          c.stroke();
        }
      } else if (icon === 'alert') {
        // 经典锐利战术感叹号 !
        c.beginPath();
        c.roundRect(cx - 6, 34, 12, 39, 5);
        c.fill();
        c.beginPath();
        c.arc(cx, 88, 7, 0, Math.PI * 2);
        c.fill();
      } else if (icon === 'cheer') {
        // 荣耀五角星 ★
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 27 : 11.5;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath();
        c.fill();
      } else {
        // 清新自然音符 ♪
        c.lineWidth = 5.5;
        c.beginPath();
        c.moveTo(54, 82); c.lineTo(54, 42); c.lineTo(82, 36); c.lineTo(82, 74);
        c.stroke();
        c.beginPath(); c.ellipse(46, 82, 10, 7.5, -0.35, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(74, 74, 10, 7.5, -0.35, 0, Math.PI * 2); c.fill();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    const MAX_LIVING_ICON_TEX = 48;
    while (this._livingIconTexCache.size >= MAX_LIVING_ICON_TEX) {
      const oldestKey = this._livingIconTexCache.keys().next().value;
      const oldestTex = this._livingIconTexCache.get(oldestKey);
      this._livingIconTexCache.delete(oldestKey);
      oldestTex?.dispose?.();
    }
    this._livingIconTexCache.set(key, tex);
    return tex;
  }

  livingContext(soundOverride = null) {
    const cx = this.viewCam?.x ?? this.cam?.x ?? 48;
    const cz = this.viewCam?.y ?? this.cam?.y ?? 48;
    return {
      world: this.world,
      particles: this.particles,
      flock: this.flock,
      waterRipples: this.waterRipples,
      sound: soundOverride || this.sound || null,
      drama: this.drama || null,
      cam: this.viewCam || this.cam || null,
      animTime: this.animTime,
      groundAt: (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0),
      isNearCam: (x, z, r = 28) => Math.hypot(x - cx, z - cz) <= r,
    };
  }

  pokeWorldAt(wx, wy, sound = null) {
    if (!this.livingActors) return null;
    return this.livingActors.pokeAt(wx, wy, this.livingContext(sound));
  }

  // PR #32 潜伏反装甲地雷 3D 模型同步（深钢蛛式雷盘 + 脉动阵营警示 LED + 友军柔和感应圈，严格遵循潜伏可见性）
  syncMines(w, groundAt) {
    if (!this.mineMeshes) this.mineMeshes = new Map();
    const live = new Set();
    const viewer = w.localSide;
    for (const m of w.mines || []) {
      live.add(m.id);
      const vis = isMineVisibleTo(w, m, viewer);
      let g = this.mineMeshes.get(m.id);
      if (!g && vis) {
        g = new THREE.Group();
        const col = PAINT_HEX[w.paint(m.side)] ?? 0x5ef6ff;
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.24, 0.08, 10),
          new THREE.MeshStandardMaterial({ color: 0x2b323a, roughness: 0.55, metalness: 0.72 }),
        );
        body.position.y = 0.04;
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.12, 0.03, 8),
          new THREE.MeshStandardMaterial({ color: 0x454e59, roughness: 0.45, metalness: 0.8 }),
        );
        plate.position.y = 0.09;
        const led = new THREE.Mesh(
          new THREE.SphereGeometry(0.042, 8, 8),
          new THREE.MeshBasicMaterial({ color: col }),
        );
        led.position.y = 0.12;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.76, 0.86, 20),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.24, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.035;
        ring.renderOrder = 4;
        g.add(body, plate, led, ring);
        g.userData = { led, ring };
        g.position.set(m.x, groundAt(m.x, m.y), m.y);
        this.scene.add(g);
        this.mineMeshes.set(m.id, g);
      }
      if (!g) continue;
      g.visible = vis;
      if (vis) {
        const armed = (m.arm || 0) <= 0;
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * (armed ? 5.2 : 16) + m.id);
        g.userData.led.scale.setScalar(0.8 + pulse * 0.45);
        const mineObs = !!(w.spectating || w.replaying);
        const minePov = mineObs && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : viewer;
        g.userData.ring.visible = (mineObs && !w.observerVision) || w.allied(minePov, m.side);
        g.userData.ring.material.opacity = armed ? (0.16 + pulse * 0.14) : 0.38;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!live.has(id)) {
        this.scene.remove(g);
        this.disposeModel(g);
        this.mineMeshes.delete(id);
      }
    }
  }

  snapCamera() {
    this.viewCam = { x: this.cam.x, y: this.cam.y, dist: this.cam.dist, yaw: this.cam.yaw };
    this._snapCam = false;
  }

  triggerImpactPunch(amount = 0.8) {
    this.impactPunch = Math.min(1.4, Math.max(this.impactPunch || 0, amount));
  }

  // V47 关键剧情/Boss 二阶段平滑运镜聚焦（玩家手动拖屏立即让位，绝不抢镜头）
  focusTarget(wx, wy, dur = 2.2) {
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
    this._camFocus = { x: wx, y: wy, ttl: dur };
  }

  cancelCameraFocus() {
    this._camFocus = null;
  }

  // ---------- 相机（指数阻尼平滑移动 + 震屏 + 史诗瞬冲 FOV + 光照与环境时间同步） ----------
  updateCamera() {
    if (this._camFocus && this.frameDt > 0) {
      this._camFocus.ttl -= this.frameDt;
      const fk = 1 - Math.exp(-Math.min(0.05, this.frameDt) * 4.8);
      this.cam.x += (this._camFocus.x - this.cam.x) * fk;
      this.cam.y += (this._camFocus.y - this.cam.y) * fk;
      if (this._camFocus.ttl <= 0) this._camFocus = null;
    }
    if (!this.viewCam || this._snapCam || !(this.frameDt > 0)) {
      this.snapCamera();
    } else {
      const dt = Math.min(0.05, this.frameDt);
      const k = 1 - Math.exp(-dt * 18);
      this.viewCam.x += (this.cam.x - this.viewCam.x) * k;
      this.viewCam.y += (this.cam.y - this.viewCam.y) * k;
      this.viewCam.dist += (this.cam.dist - this.viewCam.dist) * k;
      const dyaw = ((this.cam.yaw - this.viewCam.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.viewCam.yaw += dyaw * k;
    }
    const { x, y, dist, yaw } = this.viewCam;
    const px = x + Math.sin(yaw) * dist * 0.62;
    const pz = y + Math.cos(yaw) * dist * 0.62;
    this.cam3.position.set(px, dist * 0.8, pz);
    this.cam3.lookAt(x, 0, y);
    // 震动：衰减的噪声偏移 + 滚转
    this.trauma = Math.max(0, this.trauma - this.frameDt * 1.7);
    if (this.trauma > 0) {
      const sh = this.trauma * this.trauma;
      const t = performance.now() / 1000;
      this.cam3.position.x += (Math.sin(t * 61) * 0.6 + Math.sin(t * 47.3) * 0.4) * sh * 0.55;
      this.cam3.position.z += (Math.sin(t * 53.7 + 2) * 0.6 + Math.sin(t * 39.1) * 0.4) * sh * 0.55;
      this.cam3.position.y += Math.sin(t * 71.3) * sh * 0.3;
      this.cam3.rotateZ(Math.sin(t * 44.6) * sh * 0.018);
    }
    // PR #32 史诗巨爆/超武/断桥微缩 FOV 冲击拳（0.35s 指数回弹，增添大场面电影张力）
    if ((this.impactPunch || 0) > 0.002) {
      this.impactPunch = Math.max(0, this.impactPunch * Math.exp(-(this.frameDt || 0.016) * 5.4) - (this.frameDt || 0.016) * 0.35);
      this.cam3.fov = 45 - this.impactPunch * 2.4;
      this.cam3.updateProjectionMatrix();
    } else if (this.cam3.fov !== 45) {
      this.cam3.fov = 45;
      this.cam3.updateProjectionMatrix();
    }
    // 电影级斜阳角度（随晨光/晴昼/暮色/夜战实时切换太阳方位，拉出立体阴影）
    const [sx, sy, sz] = this._sunOffset || [25, 23, 14];
    this.sun?.position.set(x + sx, sy, y + sz);
    this.sunTarget?.position.set(x, 0, y);
    // 冷色逆光轮廓灯：雕刻背光侧装甲边缘，增强兵种辨识度与金属立体感
    this.rim?.position.set(x - sx * 0.9, Math.max(12, sy * 0.68), y - sz * 1.1);
    // 补光从相机侧打过来，避免背光面死黑
    this.fill?.position.set(px, 20, pz);
    // 天空穹顶跟随相机
    this.sky?.position.copy(this.cam3.position);
    if (this.worldFog) this.worldFog.uniforms.uFogTime.value = this.animTime ?? 0;
    if (this.waterMat && !this.game.paused) this.waterMat.uniforms.uTime.value += this.frameDt;
    // 云影缓慢漂移（暂停时冻结）
    if (this.cloudMat && !this.game.paused) {
      this.cloudMat.map.offset.x += this.frameDt * 0.0035;
      this.cloudMat.map.offset.y += this.frameDt * 0.0012;
    }
  }

  screenToTile(px, py, camera = this.cam3) {
    const ndc = new THREE.Vector2((px / this.vw) * 2 - 1, -(py / this.vh) * 2 + 1);
    this.ray.setFromCamera(ndc, camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (Math.abs(d.y) < 1e-6) return { x: 0, y: 0 };
    const t = -o.y / d.y;
    return { x: o.x + d.x * t, y: o.z + d.z * t };
  }

  // ---------- 3D 影棚级肖像图标快照（高对比三点布光 + 微倾英雄视角） ----------
  getItemIcon(item) {
    const paint = this.world.paint(this.world.localSide);
    const key = `${paint}:${item}`;
    if (this.iconCache.has(key)) return this.iconCache.get(key);
    if (!this.iconR) {
      this.iconR = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.iconR.setSize(192, 144);
      this.iconR.toneMapping = THREE.ACESFilmicToneMapping;
      this.iconR.toneMappingExposure = 1.32;
      this.iconScene = new THREE.Scene();
      this.iconScene.add(new THREE.HemisphereLight(0xd2ebff, 0x243444, 1.48));
      const keyLight = new THREE.DirectionalLight(0xfff4de, 3.2);
      keyLight.position.set(2.4, 3.8, 2.0);
      this.iconScene.add(keyLight);
      const rim = new THREE.DirectionalLight(0x5eeeff, 2.3);
      rim.position.set(-2.6, 1.8, -2.4);
      this.iconScene.add(rim);
      const fill = new THREE.DirectionalLight(0xffb46a, 0.88);
      fill.position.set(-1.6, 0.8, 2.6);
      this.iconScene.add(fill);
      this.iconCam = new THREE.PerspectiveCamera(34, 192 / 144, 0.1, 50);
    }
    const UPGRADE_ICON = { ap: 'radar', composite: 'radar', engine: 'radar', mining: 'refinery', super: 'npower' };
    const isUnit = !!UNITS[item];
    const modelItem = isUnit ? item : (BUILDINGS[item] ? item : (UPGRADE_ICON[item] || 'radar'));
    const def = UNITS[modelItem] || BUILDINGS[modelItem];
    const model = isUnit ? buildUnitModel(modelItem, paint) : buildBuildingModel(modelItem, paint);
    if (model.userData?.shieldDome) model.userData.shieldDome.visible = false;
    if (isUnit) model.rotation.y = 0.28;
    const heroSpan = { titan: 1.56, apoc: 1.40, kirov: 2.15, carrier: 2.30, gunship: 1.32 }[modelItem] ?? 0.96;
    const span = isUnit ? heroSpan : Math.max(def.w, def.h) * 0.78 + 0.32;
    const d = span * 1.84;
    this.iconCam.position.set(d * 0.78, d * 0.54, d * 0.76);
    this.iconCam.lookAt(0, span * 0.24, 0);
    this.iconScene.add(model);
    this.iconR.render(this.iconScene, this.iconCam);
    const url = this.iconR.domElement.toDataURL();
    this.iconScene.remove(model);
    this.disposeModel(model);
    this.iconCache.set(key, url);
    return url;
  }

  // ---------- V114 WebGL 上下文丢失/恢复守护 ----------
  handleContextLost(e) {
    e?.preventDefault?.();
    if (this.contextLost) return;
    this.contextLost = true;
    if (this.game) {
      this.game._pausedBeforeGlLoss = !!this.game.paused;
      this.game.paused = true;
    }
    const banner = typeof document !== 'undefined' ? document.getElementById('glContextBanner') : null;
    if (banner) banner.hidden = false;
  }

  handleContextRestored() {
    this.contextLost = false;
    const banner = typeof document !== 'undefined' ? document.getElementById('glContextBanner') : null;
    if (banner) banner.hidden = true;
    if (this.game && this.game._pausedBeforeGlLoss !== undefined) {
      this.game.paused = this.game._pausedBeforeGlLoss;
      delete this.game._pausedBeforeGlLoss;
    }
    if (this.renderer?.shadowMap) this.renderer.shadowMap.needsUpdate = true;
    this.lastFogTick = -1;
    try { this.resize?.(); } catch (_) { /* noop */ }
  }

  // ---------- 主渲染 ----------
  render() {
    if (this.contextLost) return;
    const now = performance.now();
    this.frameDt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    // 暂停 = 真冻结帧；重击爆轰触发 34~60ms 视觉微顿帧（仅缩放表现层 animDt，零触碰逻辑模拟）
    const rawDt = this.game.paused ? 0 : this.frameDt;
    if (rawDt > 0 && (this.hitStopT || 0) > 0) {
      this.hitStopT = Math.max(0, this.hitStopT - rawDt);
      this.animDt = rawDt * 0.14;
    } else {
      this.animDt = rawDt;
    }
    this.postfx?.update?.(rawDt);
    this.animTime = (this.animTime ?? 0) + this.animDt; // 动画时钟：悬挂晃动/飞行浮沉用它，暂停即冻结

    this.updateCamera();
    this.syncBridges();
    this.syncEntities();
    this.syncCratesAndZones();
    this.syncProjectiles();
    this.syncFx();
    this.syncHelpers();
    this.syncAmbient();
    this.syncSkyBirds();
    this.scenic?.update(this.animDt, this.animTime);
    this.flock?.update(this.animDt, this.animTime, (x, z) => Math.max(-0.20, this.terrainField ? this.terrainField.heightAt(x, z) : 0));
    this.casings?.update(this.animDt);
    this.waterRipples?.update(this.animDt);
    if (this.animDt > 0 && this.trackPool?.length) {
      for (const tm of this.trackPool) {
        if (!tm || !tm.visible) continue;
        tm.userData.age = (tm.userData.age || 0) + this.animDt;
        if (tm.userData.age > 45) tm.visible = false;
        else if (tm.userData.age > 28) {
          tm.material.opacity = (tm.userData.baseOp ?? 0.6) * Math.max(0.12, 1 - (tm.userData.age - 28) / 19);
        }
      }
    }
    this.particles.update(this.animDt);
    // 自适应性能：帧率持续 <40fps 自动降档粒子（0.6 → 0.35），手动 lowfx 不参与
    this.fpsAcc = (this.fpsAcc ?? 0) + this.frameDt;
    if (++this.fpsN >= 45) {
      const fps = this.fpsN / Math.max(0.001, this.fpsAcc);
      this.fps = Math.round(fps);
      this.fpsAcc = 0; this.fpsN = 0;
      if (fps < 36 && !this.lowfx && (this.dynLevel ?? 0) < 2) {
        this.dynLevel = (this.dynLevel ?? 0) + 1;
        const factor = this.quality.particleBudget * (this.dynLevel === 1 ? 0.65 : 0.4);
        this.particles.setBudgetFactor(factor);
      }
    }
    const obsSide = (this.world.spectating || this.world.replaying) ? (this.world.observerVision || null) : null;
    const obsChanged = obsSide !== (this._lastObsVision ?? null);
    const obsRefresh = !!obsSide && (this.world.tickCount !== (this._lastObsFogTick ?? -1)) && (this.world.tickCount % 6 === 0);
    if (this.world.fogVersion !== this.lastFogTick || obsChanged || obsRefresh) {
      this.lastFogTick = this.world.fogVersion;
      this._lastObsVision = obsSide;
      this._lastObsFogTick = this.world.tickCount;
      this.updateFogTexture();
    }
    if (this.arena) {
      const mouse = this.game.blinkPointer;
      const point = (this.game.blinkTarget || this.game.novaTarget) && mouse?.inside ? this.screenToTile(mouse.x, mouse.y) : null;
      this.arena.update(this.world, this.game, this.meshMap, point);
    }
    this.strategicIcons?.sync(
      this.world,
      this.game,
      this.viewCam?.dist ?? this.cam.dist,
      (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0),
      this.animTime,
    );
    // 场景渲入离屏 HDR 目标，后处理链合成到屏幕（lowfx 时直接上屏）
    const rt = this.postfx.begin();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, this.cam3);
    this.renderer.setRenderTarget(null);
    this.postfx.end(now / 1000);
  }

  _getCrateBeamTex() {
    if (this._crateBeamTex) return this._crateBeamTex;
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = 8; cv.height = 128;
    const c = cv.getContext('2d');
    const gr = c.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255, 255, 255, 0)');
    gr.addColorStop(0.28, 'rgba(255, 255, 255, 0.32)');
    gr.addColorStop(0.75, 'rgba(255, 255, 255, 0.92)');
    gr.addColorStop(1, 'rgba(255, 255, 255, 1)');
    c.fillStyle = gr;
    c.fillRect(0, 0, 8, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._crateBeamTex = tex;
    return tex;
  }

  _getCrateGeos() {
    if (!this._crateGeos) {
      const tag = (geo) => { geo.userData.shared = true; return geo; };
      this._crateGeos = {
        box: tag(new THREE.BoxGeometry(0.58, 0.48, 0.58)),
        band: tag(new THREE.BoxGeometry(0.62, 0.14, 0.62)),
        cap: tag(new THREE.BoxGeometry(0.32, 0.08, 0.32)),
        ring: tag(new THREE.RingGeometry(0.58, 0.72, 24)),
        beacon: tag(new THREE.CylinderGeometry(0.08, 0.38, 6.4, 14, 1, true)),
        beaconCore: tag(new THREE.CylinderGeometry(0.022, 0.08, 6.2, 8, 1, true)),
        ripple: tag(new THREE.RingGeometry(0.88, 1.0, 32)),
        dome: tag(new THREE.SphereGeometry(0.48, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55)),
        cord: tag(new THREE.CylinderGeometry(0.03, 0.30, 0.86, 5, 1, true)),
      };
    }
    return this._crateGeos;
  }

  // ---------- M5 3D 中场补给箱 / 卫星扫描圈 / 星核余烬灼烧区 ----------
  syncCratesAndZones() {
    const w = this.world;
    this.crateMeshes ??= new Map();
    const liveIds = new Set();
    for (const c of w.crates ?? []) {
      liveIds.add(c.id);
      const jackpot = (c.amount || 0) >= 1000 || c.kind === 'overdrive';
      let g = this.crateMeshes.get(c.id);
      if (!g) {
        const geos = this._getCrateGeos();
        g = new THREE.Group();
        const box = new THREE.Mesh(
          geos.box,
          new THREE.MeshStandardMaterial({
            color: jackpot ? 0x6f4338 : 0x627c94,
            roughness: 0.32,
            metalness: 0.6,
            emissive: jackpot ? 0x7a2b08 : 0x3b2c0a,
            emissiveIntensity: jackpot ? 0.72 : 0.45,
          }),
        );
        box.position.y = 0.24;
        box.castShadow = true;
        const band = new THREE.Mesh(
          geos.band,
          new THREE.MeshBasicMaterial({ color: jackpot ? 0xff9e2c : 0xffe066 }),
        );
        band.position.y = 0.26;
        const cap = new THREE.Mesh(
          geos.cap,
          new THREE.MeshBasicMaterial({ color: jackpot ? 0xffe49e : 0xfff0a0 }),
        );
        cap.position.y = 0.51;
        const ring = new THREE.Mesh(
          geos.ring,
          new THREE.MeshBasicMaterial({ color: jackpot ? 0xff8b2e : 0xffd554, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        ring.renderOrder = 6;
        // PR #39 + V212 补给箱 3D 共享几何体空投天柱（高额 7:00 超频箱升级 1.45× 绯金高塔信标）
        const beamTex = this._getCrateBeamTex();
        const beacon = new THREE.Mesh(
          geos.beacon,
          new THREE.MeshBasicMaterial({
            ...(beamTex ? { map: beamTex } : {}),
            color: jackpot ? 0xff8b2e : 0xffd54a, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        beacon.position.y = jackpot ? 4.35 : 3.25;
        if (jackpot) beacon.scale.set(1.45, 1.35, 1.45);
        beacon.renderOrder = 7;
        const beaconCore = new THREE.Mesh(
          geos.beaconCore,
          new THREE.MeshBasicMaterial({
            ...(beamTex ? { map: beamTex } : {}),
            color: jackpot ? 0xffe8a6 : 0xfff5c0, transparent: true, opacity: 0.56, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        beaconCore.position.y = jackpot ? 4.22 : 3.15;
        if (jackpot) beaconCore.scale.set(1.45, 1.35, 1.45);
        beaconCore.renderOrder = 7;
        const ripple = new THREE.Mesh(
          geos.ripple,
          new THREE.MeshBasicMaterial({ color: jackpot ? 0xff9e2c : 0xffe066, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ripple.rotation.x = -Math.PI / 2;
        ripple.position.y = 0.06;
        ripple.renderOrder = 6;
        const chute = new THREE.Group();
        const dome = new THREE.Mesh(
          geos.dome,
          new THREE.MeshStandardMaterial({ color: jackpot ? 0xa1492f : 0x6b8294, roughness: 0.86, metalness: 0.05, side: THREE.DoubleSide }),
        );
        dome.position.y = 1.32;
        const cord = new THREE.Mesh(
          geos.cord,
          new THREE.MeshBasicMaterial({ color: 0x3b4956, wireframe: true, transparent: true, opacity: 0.68 }),
        );
        cord.position.y = 0.9;
        chute.add(dome, cord);
        g.add(box, band, cap, ring, beacon, beaconCore, ripple, chute);
        g.userData = { box, band, cap, ring, beacon, beaconCore, ripple, chute, jackpot, wasDropping: (c.drop || 0) > 0 };
        this.crateMeshes.set(c.id, g);
        this.scene.add(g);
      }
      const dropK = c.drop > 0 ? c.drop / (c.maxDrop || 36) : 0;
      const gy = this.terrainField ? Math.max(0, this.terrainField.heightAt(c.x, c.y)) : 0;
      g.position.set(c.x, gy, c.y);
      if (dropK > 0) {
        g.userData.wasDropping = true;
      } else if (g.userData.wasDropping) {
        g.userData.wasDropping = false;
        // V212: 空投着陆尘浪与金光冲击环
        const colRing = jackpot ? 0xff9e2c : 0xffe066;
        this.particles?.ring?.(c.x, c.y, 0.35, jackpot ? 2.6 : 1.75, colRing, 0.45);
        for (let k = 0; k < (jackpot ? 14 : 9); k++) {
          const ang = (k / (jackpot ? 14 : 9)) * Math.PI * 2 + (c.id || 0);
          const spd = (jackpot ? 2.2 : 1.5) + Math.random() * 1.1;
          this.particles?.spawn?.({
            layer: k % 2 === 0 ? 'spark' : 'smoke',
            x: c.x + Math.cos(ang) * 0.28,
            y: gy + 0.14,
            z: c.y + Math.sin(ang) * 0.28,
            vx: Math.cos(ang) * spd,
            vy: 0.75 + Math.random() * 1.15,
            vz: Math.sin(ang) * spd,
            life: 0.45 + Math.random() * 0.25,
            size: k % 2 === 0 ? 0.14 : 0.26,
            sizeEnd: k % 2 === 0 ? 0.03 : 0.72,
            col0: k % 2 === 0 ? colRing : 0xd8cdb8,
            col1: k % 2 === 0 ? 0xfff5c0 : 0x7c7465,
            alpha: 0.78,
            grav: -3.2,
          });
        }
      }
      const lift = dropK * 7.5 + (dropK === 0 ? 0.06 + Math.sin(this.animTime * 4 + c.id) * 0.05 : 0);
      g.userData.box.position.y = 0.24 + lift;
      g.userData.band.position.y = 0.26 + lift;
      g.userData.cap.position.y = 0.51 + lift;
      g.userData.box.rotation.y = this.animTime * 0.9 + c.id;
      g.userData.band.rotation.y = g.userData.box.rotation.y;
      g.userData.cap.rotation.y = g.userData.box.rotation.y;
      g.userData.chute.visible = dropK > 0;
      g.userData.chute.position.y = lift;
      const pulse = (jackpot ? 1.22 : 0.95) + Math.sin(this.animTime * 5 + c.id) * 0.14;
      g.userData.ring.scale.setScalar(pulse);
      const shimmer = 0.84 + 0.16 * Math.sin(this.animTime * 7 + c.id * 2);
      g.userData.beacon.material.opacity = (dropK > 0 ? (jackpot ? 0.54 : 0.42) : (jackpot ? 0.42 : 0.30)) * shimmer;
      g.userData.beaconCore.material.opacity = (dropK > 0 ? (jackpot ? 0.78 : 0.66) : (jackpot ? 0.64 : 0.50)) * shimmer;
      const rip = (this.animTime * 0.72 + c.id * 0.37) % 1;
      g.userData.ripple.scale.setScalar((jackpot ? 0.92 : 0.68) + rip * (jackpot ? 1.6 : 1.15));
      g.userData.ripple.material.opacity = (1 - rip) * (jackpot ? 0.68 : 0.56);
    }
    for (const [id, g] of this.crateMeshes) {
      if (liveIds.has(id)) continue;
      this.scene.remove(g);
      this.disposeModel(g);
      this.crateMeshes.delete(id);
    }

    // 扫描区 + 余烬裂变灼烧区环形池
    this.zoneRings ??= [];
    const zones = [];
    const scanObs = !!(w.spectating || w.replaying);
    const scanPov = scanObs && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
    for (const sc of w.scans ?? []) {
      if (!scanObs ? !w.allied(w.localSide, sc.side) : (scanPov && !w.allied(scanPov, sc.side))) continue;
      zones.push({ x: sc.x, y: sc.y, r: sc.r, color: 0x59e9ff, opacity: 0.45, spin: 0.8 });
    }
    for (const bz of w.rift?.burnZones ?? []) {
      zones.push({ x: bz.x, y: bz.y, r: bz.r, color: 0xff7b36, opacity: 0.62, spin: -1.4 });
    }
    for (const fl of w.fallouts ?? []) {
      const flGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(fl.x, fl.y)) : 0;
      if (fl.fire) {
        // PR #22 焦土铝热燃烧弹火海：熔岩橙红灼烧区 + 升腾火舌与火星
        zones.push({ x: fl.x, y: fl.y, r: fl.r, color: 0xff6e24, opacity: 0.62, spin: -0.95 });
        if (this.animDt > 0 && Math.random() < this.animDt * 14) {
          const ang = Math.random() * Math.PI * 2, rr = Math.random() * fl.r * 0.86;
          this.particles.spawn({
            x: fl.x + Math.cos(ang) * rr, y: flGy + 0.14, z: fl.y + Math.sin(ang) * rr,
            vx: (Math.random() - 0.5) * 0.45, vy: 1.35 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 0.45,
            life: 0.55, size: 0.28, sizeEnd: 0.05, col0: 0xffe07a, col1: 0xe63608, alpha: 0.88,
          });
        }
      } else {
        zones.push({ x: fl.x, y: fl.y, r: fl.r, color: 0x58ff6a, opacity: 0.54, spin: 0.65 });
        if (this.animDt > 0 && Math.random() < this.animDt * 10) {
          const ang = Math.random() * Math.PI * 2, rr = Math.random() * fl.r * 0.88;
          this.particles.spawn({
            x: fl.x + Math.cos(ang) * rr, y: flGy + 0.16, z: fl.y + Math.sin(ang) * rr,
            vx: (Math.random() - 0.5) * 0.3, vy: 1.1 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.3,
            life: 0.85, size: 0.24, sizeEnd: 0.04, col0: 0xa2ff96, col1: 0x22a840, alpha: 0.78,
          });
        }
      }
    }
    for (let i = 0; i < zones.length; i++) {
      let m = this.zoneRings[i];
      if (!m) {
        m = new THREE.Mesh(
          new THREE.RingGeometry(0.88, 1.0, 40),
          new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
        );
        m.rotation.x = -Math.PI / 2;
        m.renderOrder = 6;
        this.zoneRings.push(m);
        this.scene.add(m);
      }
      const z = zones[i];
      const zGy = this.terrainField ? Math.max(0, this.terrainField.heightAt(z.x, z.y)) : 0;
      m.visible = true;
      m.position.set(z.x, zGy + 0.06, z.y);
      m.scale.setScalar(z.r * (0.98 + Math.sin(this.animTime * 5 + i) * 0.025));
      m.rotation.z = this.animTime * z.spin;
      m.material.color.setHex(z.color);
      m.material.opacity = z.opacity;
    }
    for (let i = zones.length; i < this.zoneRings.length; i++) this.zoneRings[i].visible = false;
  }

  // M6 运行时无刷新切换高/中/低画质档位（立即更新 DPR、阴影、后处理 MSAA、云影与粒子预算）
  setQuality(tier) {
    const q = getQualityPreset(tier);
    this.qualityTier = q.id;
    this.quality = q;
    this.lowfx = !q.postfx;
    this.dynLevel = 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dprCap));
    this.renderer.shadowMap.enabled = q.shadows;
    if (this.sun) {
      this.sun.castShadow = q.shadows;
      if (this.sun.shadow.mapSize.x !== q.shadowSize) {
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
        this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (q.envMap && !this.scene.environment) this.updateEnvironmentForTod(this.scenic?.tod || 'day');
    if (!q.envMap && this.scene.environment) this.scene.environment = null;
    if (this.cloudMesh) this.cloudMesh.visible = q.clouds;
    this.particles?.setBudgetFactor(q.particleBudget);
    this.postfx?.setQuality(q.postfx, q.msaa);
    this.resize();
  }

  resize() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight;
    this.vw = w; this.vh = h;
    this.renderer.setSize(w, h, false);
    this.cam3.aspect = w / h;
    this.cam3.updateProjectionMatrix();
    this.postfx?.resize(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.particles?.setViewScale(h * this.renderer.getPixelRatio(), 45);
  }
}
