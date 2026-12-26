// PR #11 商业级全武器专属战斗特效、弹道弧线、多维光束、3D 飞溅弹片与载具殉爆系统
// 零模拟耦合（纯渲染层），对象池零帧内分配，离线零外部贴图依赖，无 DOM Node 环境安全。

import * as THREE from '../../vendor/three.module.min.js';
import { WEAPONS } from '../config.js';

// ================= 1. 全 23 款武器视觉签名注册表 =================
export const WEAPON_VFX = {
  // 直射动能/狙击
  mg:        { kind: 'tracer', beamStyle: 'tracer', colorCore: 0xfff4c2, colorGlow: 0xffb848, muzzleKind: 'light' },
  sniperW:   { kind: 'tracer', beamStyle: 'sniper', colorCore: 0xffffff, colorGlow: 0xffe48a, muzzleKind: 'sniper' },

  // 坦克穿甲/高爆主炮
  cannon:    { kind: 'shell', arc: 0.22, colorCore: 0xfff2b8, colorGlow: 0xff9a34, scale: 1.0, trailKind: 'shell', impactKind: 'kinetic', muzzleKind: 'tank' },
  hcannon:   { kind: 'shell', arc: 0.28, colorCore: 0xffe8a0, colorGlow: 0xff6e20, scale: 1.32, trailKind: 'shell', impactKind: 'heavyKinetic', muzzleKind: 'tankHeavy' },

  // 电磁轨道炮（高速青白针弹 + 空中马赫电磁激波环 + 穿透电弧爆闪）
  railW:     { kind: 'rail', arc: 0.04, colorCore: 0xffffff, colorGlow: 0x3eeeff, scale: 1.18, trailKind: 'rail', impactKind: 'railgun', muzzleKind: 'railgun' },
  titanW:    { kind: 'rail', arc: 0.05, colorCore: 0xffffff, colorGlow: 0x48f2ff, scale: 1.35, trailKind: 'rail', impactKind: 'railgun', muzzleKind: 'railgun' },

  // 导弹/火箭炮/巡航导弹（真抛物线仰角起飞 + 俯冲命中 + 浓郁尾烟火舌）
  rpg:       { kind: 'missile', arc: 0.95, colorCore: 0xffe0a8, colorGlow: 0xff7c28, scale: 0.85, trailKind: 'missile', impactKind: 'explosive', muzzleKind: 'missile' },
  aamissile: { kind: 'missile', arc: 0.65, colorCore: 0xfff0c8, colorGlow: 0x74ecff, scale: 0.94, trailKind: 'sam', impactKind: 'aaFlak', muzzleKind: 'missile' },
  samW:      { kind: 'missile', arc: 0.82, colorCore: 0xffffff, colorGlow: 0x56f0ff, scale: 1.12, trailKind: 'sam', impactKind: 'aaFlak', muzzleKind: 'missile' },
  pods:      { kind: 'missile', arc: 0.45, colorCore: 0xffe4a8, colorGlow: 0xff8024, scale: 0.88, trailKind: 'missile', impactKind: 'explosive', muzzleKind: 'missile' },
  reaperW:   { kind: 'missile', arc: 0.35, colorCore: 0xffe8b0, colorGlow: 0xff6820, scale: 1.02, trailKind: 'missile', impactKind: 'heavyKinetic', muzzleKind: 'missile' },
  apocW:     { kind: 'missile', arc: 0.75, colorCore: 0xffe0a0, colorGlow: 0xff521c, scale: 1.12, trailKind: 'missile', impactKind: 'heavyKinetic', muzzleKind: 'missile' },
  mlrsW:     { kind: 'missile', arc: 2.65, colorCore: 0xffe6a8, colorGlow: 0xff6a18, scale: 1.15, trailKind: 'artillery', impactKind: 'artillery', muzzleKind: 'missile' },
  cruise:    { kind: 'missile', arc: 3.85, colorCore: 0xfff0b8, colorGlow: 0xff4614, scale: 1.75, trailKind: 'cruise', impactKind: 'thermobaric', muzzleKind: 'missile' },

  // 基洛夫重型航弹（重力抛落 + 铸铁尾翼航弹 + 温压爆燃）
  kirovW:    { kind: 'bomb', arc: 0, dropGravity: true, colorCore: 0x30363e, colorGlow: 0xff4c1a, scale: 1.45, trailKind: 'bomb', impactKind: 'thermobaric', muzzleKind: 'none' },

  // 浮空炮艇等离子重炮（脉动青碧离子球 + 电弧尾迹 + 离子内爆）
  plasmaW:   { kind: 'plasma', arc: 0.25, colorCore: 0xe6ffff, colorGlow: 0x32f0ff, scale: 1.38, trailKind: 'plasma', impactKind: 'plasma', muzzleKind: 'plasma' },

  // 空天航母自爆机群（掠翼赤焰自爆无人机俯冲轨迹）
  droneW:    { kind: 'drone', arc: 1.15, colorCore: 0xffe29a, colorGlow: 0xff4c1e, scale: 1.25, trailKind: 'drone', impactKind: 'heavyKinetic', muzzleKind: 'missile' },

  // 定向能光束（每款武器独立光束结构与色彩签名）
  beam:      { kind: 'beam', beamStyle: 'aurora', colorCore: 0xffffff, colorGlow: 0x3ef0ff, muzzleKind: 'optical' },
  prismW:      { kind: 'beam', beamStyle: 'prism',  colorCore: 0xffffff, colorGlow: 0xc8ff72, colorAlt: 0x52f2ff, muzzleKind: 'optical' },
  prismTowerW: { kind: 'beam', beamStyle: 'prism',  colorCore: 0xffffff, colorGlow: 0x8ef8ff, colorAlt: 0x45c8ff, muzzleKind: 'optical' },
  mirageW:   { kind: 'beam', beamStyle: 'mirage', colorCore: 0xfffce0, colorGlow: 0xffb848, muzzleKind: 'optical' },
  laserT:    { kind: 'beam', beamStyle: 'laser',  colorCore: 0xffffff, colorGlow: 0x4ef0ff, muzzleKind: 'optical' },
  teslaW:    { kind: 'beam', beamStyle: 'tesla',  colorCore: 0xffffff, colorGlow: 0x72dcff, muzzleKind: 'optical' },
  ray:       { kind: 'beam', beamStyle: 'twin',   colorCore: 0xffffff, colorGlow: 0x58ecff, muzzleKind: 'optical' },
  vanguardW: { kind: 'beam', beamStyle: 'prism',  colorCore: 0xffffff, colorGlow: 0x62f7ff, colorAlt: 0xb8ff8c, muzzleKind: 'optical' },
  volkovW:   { kind: 'beam', beamStyle: 'tesla',  colorCore: 0xffffff, colorGlow: 0xff8a3d, colorAlt: 0xffdf72, muzzleKind: 'optical' },
  flameW:    { kind: 'beam', beamStyle: 'flame',  colorCore: 0xfff2a8, colorGlow: 0xff5a18, colorAlt: 0xffa62e, muzzleKind: 'tank' },
  hoverMg:   { kind: 'tracer', beamStyle: 'tracer', colorCore: 0xfff4c2, colorGlow: 0xffb848, muzzleKind: 'light' },
  teslaInfW: { kind: 'beam', beamStyle: 'tesla',  colorCore: 0xffffff, colorGlow: 0x6ce2ff, colorAlt: 0xb8f6ff, muzzleKind: 'optical' },
  droneClaw: { kind: 'tracer', beamStyle: 'tracer', colorCore: 0xfff0b8, colorGlow: 0xff7a28, muzzleKind: 'light' },
};

export function getWeaponVfx(weaponKey) {
  if (weaponKey && WEAPON_VFX[weaponKey]) return WEAPON_VFX[weaponKey];
  const w = weaponKey ? WEAPONS[weaponKey] : null;
  if (w?.dtype === 'energy') return WEAPON_VFX.plasmaW;
  if (w?.dtype === 'missile') return WEAPON_VFX.aamissile;
  return WEAPON_VFX.cannon;
}

// ================= 2. 多形态武器弹丸对象池（6 种独立 3D 弹体 + 空中马赫环） =================
let _sharedProjGeos = null;
function projGeos() {
  if (_sharedProjGeos) return _sharedProjGeos;
  // 1) 穿甲弹针体
  const shellGeo = new THREE.CylinderGeometry(0.022, 0.044, 0.48, 6);
  shellGeo.rotateX(Math.PI / 2);
  // 2) 细长导弹体 + 十字尾翼
  const missileGeo = new THREE.CylinderGeometry(0.036, 0.048, 0.46, 8);
  missileGeo.rotateX(Math.PI / 2);
  const missileNoseGeo = new THREE.ConeGeometry(0.036, 0.14, 8);
  missileNoseGeo.rotateX(Math.PI / 2);
  missileNoseGeo.translate(0, 0, 0.29);
  const flareGeo = new THREE.ConeGeometry(0.088, 0.56, 7, 1, true);
  flareGeo.rotateX(-Math.PI / 2);
  flareGeo.translate(0, 0, -0.44);
  // 3) 电磁轨道炮超高速细长脉冲针 + 激波环
  const railGeo = new THREE.CylinderGeometry(0.026, 0.026, 1.35, 6);
  railGeo.rotateX(Math.PI / 2);
  const railAuraGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.48, 6, 1, true);
  railAuraGeo.rotateX(Math.PI / 2);
  // 4) 等离子脉动能量球 + 外层等离子光环
  const plasmaCoreGeo = new THREE.SphereGeometry(0.14, 10, 8);
  const plasmaRingGeo = new THREE.TorusGeometry(0.20, 0.028, 6, 14);
  // 5) 基洛夫重型铸铁航弹 + 十字安定尾翼
  const bombGeo = new THREE.SphereGeometry(0.14, 10, 8);
  bombGeo.scale(0.88, 0.88, 2.05);
  const finGeo = new THREE.BoxGeometry(0.30, 0.025, 0.14);
  finGeo.translate(0, 0, -0.22);
  // 6) 航母自爆掠翼微无人机
  const droneWingGeo = new THREE.ConeGeometry(0.24, 0.42, 3);
  droneWingGeo.rotateX(Math.PI / 2);
  droneWingGeo.scale(1.35, 0.24, 1.0);
  _sharedProjGeos = {
    shellGeo, missileGeo, missileNoseGeo, flareGeo, railGeo, railAuraGeo,
    plasmaCoreGeo, plasmaRingGeo, bombGeo, finGeo, droneWingGeo,
  };
  return _sharedProjGeos;
}

export function createProjectilePool(scene, glowTex, count = 160) {
  const G = projGeos();
  const pool = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.Group();

    // 形态 A：穿甲炮弹
    const shell = new THREE.Mesh(G.shellGeo, new THREE.MeshBasicMaterial({ color: 0xfff2b8 }));

    // 形态 B：导弹（弹体 + 红头 + 尾焰锥）
    const missile = new THREE.Group();
    const mBody = new THREE.Mesh(G.missileGeo, new THREE.MeshBasicMaterial({ color: 0xdfe6ee }));
    const mNose = new THREE.Mesh(G.missileNoseGeo, new THREE.MeshBasicMaterial({ color: 0xe63b28 }));
    const mFlare = new THREE.Mesh(G.flareGeo, new THREE.MeshBasicMaterial({
      color: 0xff8424, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    missile.add(mBody, mNose, mFlare);

    // 形态 C：电磁轨道炮高速穿甲光针
    const rail = new THREE.Group();
    const rCore = new THREE.Mesh(G.railGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const rAura = new THREE.Mesh(G.railAuraGeo, new THREE.MeshBasicMaterial({
      color: 0x3eeeff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    rail.add(rCore, rAura);

    // 形态 D：等离子能量球（双壳旋转脉冲）
    const plasma = new THREE.Group();
    const pCore = new THREE.Mesh(G.plasmaCoreGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const pRing = new THREE.Mesh(G.plasmaRingGeo, new THREE.MeshBasicMaterial({
      color: 0x32f0ff, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    plasma.add(pCore, pRing);

    // 形态 E：基洛夫铸铁尾翼航空炸弹
    const bomb = new THREE.Group();
    const bBody = new THREE.Mesh(G.bombGeo, new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.52, metalness: 0.72 }));
    const bFin1 = new THREE.Mesh(G.finGeo, new THREE.MeshBasicMaterial({ color: 0xc93424 }));
    const bFin2 = new THREE.Mesh(G.finGeo, new THREE.MeshBasicMaterial({ color: 0xc93424 }));
    bFin2.rotation.z = Math.PI / 2;
    bomb.add(bBody, bFin1, bFin2);

    // 形态 F：航母自爆微无人机
    const drone = new THREE.Group();
    const dWing = new THREE.Mesh(G.droneWingGeo, new THREE.MeshBasicMaterial({ color: 0xffa858 }));
    const dFlare = new THREE.Mesh(G.flareGeo, new THREE.MeshBasicMaterial({
      color: 0xff4818, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    drone.add(dWing, dFlare);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffb858, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(0.5);

    g.add(shell, missile, rail, plasma, bomb, drone, halo);
    g.userData = {
      variants: { shell, missile, rail, plasma, bomb, drone },
      mFlare, pRing, rAura, dFlare, halo, shell,
    };
    g.visible = false;
    scene.add(g);
    pool.push(g);
  }
  return pool;
}

// 计算弹丸在进度 k ∈ [0,1] 处的精确三维高度（支持高抛弹道、重力航弹与平直轨炮）
export function projectileHeight(p, vfx, k) {
  const alt0 = p.alt0 ?? 0.35;
  const altEnd = p.alt1 ?? 0.35;
  if (vfx.dropGravity) {
    return altEnd + Math.max(0, alt0 - altEnd) * (1 - k * k);
  }
  const linear = alt0 + (altEnd - alt0) * k;
  const arc = (vfx.arc ?? 0) * Math.min(1.25, (p.totalDist || 4) / 6.5);
  return linear + arc * 4 * k * (1 - k);
}

export function updateProjectileVisual(mesh, p, vfx, animTime, particles, lastPos, animDt, renderer) {
  const { variants, mFlare, pRing, rAura, dFlare, halo, shell } = mesh.userData;
  const distRem = Math.hypot(p.x - p.tx, p.y - p.ty);
  const total = Math.max(0.001, p.totalDist || distRem || 1);
  const k = Math.min(1, Math.max(0, 1 - distRem / total));
  const baseCy = projectileHeight(p, vfx, k);
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(p.x, p.y)) : 0;
  const cy = ((p.alt0 ?? 0.35) < 0.9 && (p.alt1 ?? 0.35) < 0.9) ? Math.max(baseCy, gy + 0.32) : baseCy;

  // 计算前向切线瞄准点：让火箭起飞抬头、过顶压头俯冲，航弹垂直扎地！
  const kNext = Math.min(1, k + 0.05);
  const dx = p.tx - p.x, dy = p.ty - p.y;
  const stepFrac = distRem > 0.02 ? Math.min(1, (total * 0.05) / distRem) : 1;
  const nx = p.x + dx * stepFrac, ny = p.y + dy * stepFrac;
  const baseCyNext = projectileHeight(p, vfx, kNext);
  const gyNext = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(nx, ny)) : 0;
  const cyNext = ((p.alt0 ?? 0.35) < 0.9 && (p.alt1 ?? 0.35) < 0.9) ? Math.max(baseCyNext, gyNext + 0.32) : baseCyNext;
  mesh.position.set(p.x, cy, p.y);
  mesh.lookAt(nx, cyNext, ny);

  const kind = variants[vfx.kind] ? vfx.kind : 'shell';
  for (const [vk, node] of Object.entries(variants)) node.visible = vk === kind;

  const flick = 0.84 + Math.sin((animTime ?? 0) * 62 + p.x * 3) * 0.22;
  const isElite = (p.vet || 0) >= 2;
  const isAp = p.techBoost === 'ap';
  const sc = (vfx.scale ?? 1) * (isElite ? 1.18 : 1);
  mesh.scale.setScalar(sc);
  const glowColor = isElite ? (kind === 'plasma' || kind === 'rail' ? 0xffe46b : 0xff9b2a) : vfx.colorGlow;
  halo.material.color.setHex(glowColor);

  if (kind === 'missile') {
    mFlare.material.color.setHex(glowColor);
    mFlare.scale.set(isElite ? 1.2 : 1.05, isElite ? 1.2 : 1.05, 1.3 * flick);
    halo.scale.setScalar((isElite ? 0.56 : 0.48) * flick);
    halo.material.opacity = isElite ? 0.78 : 0.72;
  } else if (kind === 'rail') {
    rAura.material.color.setHex(isElite ? 0xffd858 : vfx.colorGlow);
    halo.scale.setScalar(isElite ? 0.76 : 0.68);
    halo.material.opacity = 0.88;
  } else if (kind === 'plasma') {
    pRing.rotation.x = animTime * 11;
    pRing.rotation.y = animTime * 8;
    halo.scale.setScalar((isElite ? 0.88 : 0.80) * flick);
    halo.material.opacity = 0.86;
  } else if (kind === 'bomb') {
    halo.scale.setScalar(isElite ? 0.42 : 0.30);
    halo.material.opacity = isElite ? 0.58 : 0.35;
  } else if (kind === 'drone') {
    dFlare.scale.set(0.95, 0.95, 1.2 * flick);
    halo.scale.setScalar(0.48 * flick);
    halo.material.opacity = 0.76;
  } else {
    shell.material.color.setHex(isElite ? 0xffe885 : isAp ? 0xffffff : vfx.colorCore);
    shell.scale.set(isElite ? 0.85 : 1, isElite ? 0.85 : 1, isElite ? 2.15 : isAp ? 1.45 : 1.0);
    halo.scale.setScalar(isElite ? 0.32 : isAp ? 0.36 : 0.32);
    halo.material.opacity = isElite ? 0.56 : isAp ? 0.62 : 0.54;
  }

  // Lv3 精英王牌专属金焰/赤金高能尾流（细密尖锐拖痕，非球状光团）
  if (isElite && lastPos && animDt > 0 && particles && Math.hypot(p.x - lastPos.x, p.y - lastPos.z) > 0.16) {
    for (const frac of [0.35, 0.85]) {
      const tx = lastPos.x + (p.x - lastPos.x) * frac;
      const ty = (lastPos.y ?? cy) + (cy - (lastPos.y ?? cy)) * frac;
      const tz = lastPos.z + (p.y - lastPos.z) * frac;
      particles.spawn({
        layer: 'spark', x: tx, y: ty, z: tz,
        vx: (Math.random() - 0.5) * 0.35, vy: 0.15 + Math.random() * 0.2, vz: (Math.random() - 0.5) * 0.35,
        life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xfff6c8, col1: 0xff6e20, alpha: 0.94,
      });
    }
  }

  // 分武器定制弹道尾迹与空中激波环
  if (lastPos && animDt > 0 && particles) {
    const d = Math.hypot(p.x - lastPos.x, p.y - lastPos.z);
    const step = kind === 'missile' ? 0.22 : kind === 'rail' ? 0.55 : kind === 'plasma' ? 0.26 : kind === 'bomb' ? 0.34 : 0.38;
    if (d > step) {
      const mx = (p.x + lastPos.x) * 0.5, my = (cy + (lastPos.y ?? cy)) * 0.5, mz = (p.y + lastPos.z) * 0.5;
      if (kind === 'rail') {
        // 电磁轨道炮沿途留下青白电离微粒 + 空中垂直马赫激波环
        for (const [tx, ty, tz] of [[mx, my, mz], [p.x, cy, p.y]]) {
          particles.spawn({
            layer: 'spark', x: tx, y: ty, z: tz,
            vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.5,
            life: 0.26, size: 0.20, sizeEnd: 0.03, col0: 0xffffff, col1: vfx.colorGlow, alpha: 0.95,
          });
        }
        renderer?.spawnMachRing?.(p.x, cy, p.y, Math.atan2(dy, dx), vfx.colorGlow);
      } else if (kind === 'plasma') {
        particles.trail(mx, mz, 'plasma', my, vfx.colorGlow);
        particles.trail(p.x, p.y, 'plasma', cy, vfx.colorGlow);
      } else if (vfx.trailKind === 'cruise' || vfx.trailKind === 'artillery') {
        // 远程巡航/火箭炮：连续三点插值翻滚浓密拉烟（彻底消除断珠感）+ 炽热火星尾焰
        const thick = vfx.trailKind === 'cruise' ? 1.42 : 1.16;
        for (const frac of [0.22, 0.58, 0.95]) {
          const tx = lastPos.x + (p.x - lastPos.x) * frac + (Math.random() - 0.5) * 0.08;
          const ty = (lastPos.y ?? cy) + (cy - (lastPos.y ?? cy)) * frac + (Math.random() - 0.5) * 0.06;
          const tz = lastPos.z + (p.y - lastPos.z) * frac + (Math.random() - 0.5) * 0.08;
          particles.spawn({
            layer: 'smoke', x: tx, y: ty, z: tz,
            vx: (Math.random() - 0.5) * 0.28, vy: 0.16 + Math.random() * 0.22, vz: (Math.random() - 0.5) * 0.28,
            life: 1.05 + Math.random() * 0.45, size: 0.30 * thick, sizeEnd: 0.88 * thick,
            col0: 0xd8d4cc, col1: 0x524e48, alpha: 0.44, grav: -0.08, drag: 0.85,
          });
        }
        particles.spawn({
          layer: 'spark', x: p.x, y: cy, z: p.y,
          vx: (Math.random() - 0.5) * 0.45, vy: (Math.random() - 0.5) * 0.35, vz: (Math.random() - 0.5) * 0.45,
          life: 0.18, size: 0.20 * thick, sizeEnd: 0.04, col0: 0xfff4c2, col1: vfx.colorGlow, alpha: 0.95,
        });
      } else if (vfx.trailKind === 'sam') {
        // PR #36 防空拦截导弹：高空雪白拉烟尾迹 + 青白炽热助推火花，与地面火炮黑烟一眼区分
        for (const frac of [0.25, 0.62, 0.96]) {
          const tx = lastPos.x + (p.x - lastPos.x) * frac;
          const ty = (lastPos.y ?? cy) + (cy - (lastPos.y ?? cy)) * frac;
          const tz = lastPos.z + (p.y - lastPos.z) * frac;
          particles.spawn({
            layer: 'smoke', x: tx, y: ty, z: tz,
            vx: (Math.random() - 0.5) * 0.14, vy: 0.08 + Math.random() * 0.1, vz: (Math.random() - 0.5) * 0.14,
            life: 0.85 + Math.random() * 0.28, size: 0.16, sizeEnd: 0.54,
            col0: 0xf0f8ff, col1: 0x8eaac0, alpha: 0.52, grav: -0.02, drag: 1.1,
          });
        }
        particles.spawn({
          layer: 'spark', x: p.x, y: cy, z: p.y,
          vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.25, vz: (Math.random() - 0.5) * 0.35,
          life: 0.16, size: 0.22, sizeEnd: 0.04, col0: 0xffffff, col1: vfx.colorGlow, alpha: 0.96,
        });
      } else if (kind === 'bomb') {
        particles.spawn({
          layer: 'smoke', x: p.x, y: cy + 0.12, z: p.y,
          vx: (Math.random() - 0.5) * 0.25, vy: 0.2, vz: (Math.random() - 0.5) * 0.25,
          life: 0.55, size: 0.14, sizeEnd: 0.44, col0: 0x9aa4ae, col1: 0x484e54, alpha: 0.28, drag: 1.4,
        });
      } else {
        particles.trail(mx, mz, kind === 'drone' ? 'missile' : vfx.trailKind || 'shell', my, vfx.colorGlow);
        particles.trail(p.x, p.y, kind === 'drone' ? 'missile' : vfx.trailKind || 'shell', cy, vfx.colorGlow);
      }
      return { x: p.x, y: cy, z: p.y };
    }
    return lastPos;
  }
  return { x: p.x, y: cy, z: p.y };
}

// ================= 3. 专属高能光束与狙击音爆弹道生成器 =================
// 支持 6 种截然不同的高能直射样式：
// - tesla：多分支 3D 立体电弧管 + 折点爆闪 + 接地静电火花
// - prism：白热光芯 + 双螺旋绿金/天青色散棱光丝带 + 目标六角折射星芒
// - aurora：高能青白粒子柱 + 3D 螺旋缠绕电离线圈管 + 炮口聚焦光环
// - mirage：超高温白金热射细束 + 宽阔琥珀热浪畸变外鞘 + 炽热火星雨
// - laser：战术激光束 + 发射端双聚焦光学环 + 靶面熔融火星喷流
// - sniper：超音速狙击穿甲细束 + 沿途 4 道白色气动音爆冷凝环
function addSpiralRibbon(group, p1, p2, turns, radius, tubeR, colorHex, phase, opacity) {
  const dir = p2.clone().sub(p1);
  const len = dir.length();
  if (len < 0.05) return;
  const fwd = dir.clone().normalize();
  const ref = Math.abs(fwd.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const right = new THREE.Vector3().crossVectors(fwd, ref).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const pts = [];
  const segs = Math.min(28, Math.max(10, Math.round(len * 3.5)));
  for (let i = 0; i <= segs; i++) {
    const k = i / segs;
    const taper = Math.sin(k * Math.PI);
    const a = k * turns * Math.PI * 2 + phase;
    const pt = new THREE.Vector3().lerpVectors(p1, p2, k);
    pt.addScaledVector(right, Math.cos(a) * radius * taper);
    pt.addScaledVector(up, Math.sin(a) * radius * taper);
    pts.push(pt);
  }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, tubeR, 5, false);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.baseO = opacity;
  group.add(mesh);
}

const _unitCylCache = new Map();
const _unitTorusCache = new Map();
let _ricochetNeedleGeo = null;
const _beamZAxis = new THREE.Vector3(0, 0, 1);

function getSharedUnitCylinder(segs = 6) {
  let g = _unitCylCache.get(segs);
  if (!g) {
    g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, true);
    g.userData.shared = true;
    _unitCylCache.set(segs, g);
  }
  return g;
}

function getSharedUnitTorus(tubeRatio, rSegs = 6, tSegs = 16) {
  const key = `${tubeRatio.toFixed(3)}:${rSegs}:${tSegs}`;
  let g = _unitTorusCache.get(key);
  if (!g) {
    g = new THREE.TorusGeometry(1, tubeRatio, rSegs, tSegs);
    g.userData.shared = true;
    _unitTorusCache.set(key, g);
  }
  return g;
}

function makeSharedBeamCyl(renderer, p1, p2, radius, segs, mat, baseO) {
  const m = new THREE.Mesh(getSharedUnitCylinder(segs), mat);
  m.scale.set(radius, 1, radius);
  m.userData.baseO = baseO;
  renderer.stretchBetween(m, p1, p2);
  return m;
}

export function buildSignatureBeam(renderer, f, p1, p2, glowTex) {
  const beam = f.type === 'beam';
  const vfx = f.weapon ? getWeaponVfx(f.weapon) : null;
  const style = f.jag ? 'tesla' : (vfx?.beamStyle ?? (beam ? (f.twin ? 'twin' : 'laser') : 'tracer'));
  const col = new THREE.Color(f.color || vfx?.colorGlow || 0x57ecff);
  const g = new THREE.Group();
  let stretched = false;

  if (style === 'tesla') {
    const N = 8;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const k = i / N;
      const sway = Math.sin(k * Math.PI);
      pts.push(new THREE.Vector3(
        p1.x + (p2.x - p1.x) * k + (Math.random() - 0.5) * 0.65 * sway,
        p1.y + (p2.y - p1.y) * k + (Math.random() - 0.5) * 0.36 * sway,
        p1.z + (p2.z - p1.z) * k + (Math.random() - 0.5) * 0.65 * sway,
      ));
    }
    const addTubeBolt = (points, rCore, rGlow, colorHex, alphaScale = 1) => {
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.96 * alphaScale, blending: THREE.AdditiveBlending, depthWrite: false });
      const glowMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.58 * alphaScale, blending: THREE.AdditiveBlending, depthWrite: false });
      for (let i = 0; i < points.length - 1; i++) {
        const core = makeSharedBeamCyl(renderer, points[i], points[i + 1], rCore, 5, coreMat, 0.96 * alphaScale);
        const aura = makeSharedBeamCyl(renderer, points[i], points[i + 1], rGlow, 6, glowMat, 0.58 * alphaScale);
        g.add(core, aura);
      }
    };
    addTubeBolt(pts, 0.036, 0.12, f.color || 0x72dcff, 1.0);
    // 磁暴过载科技或 Lv3 精英：追加第 3 条高能紫白过载分叉电弧！
    const forkIndices = (f.techBoost === 'overload' || (f.vet || 0) >= 2) ? [2, 4, 6] : [2, 5];
    for (const idx of forkIndices) {
      const start = pts[idx];
      const bPts = [start.clone()];
      const dirA = Math.atan2(p2.z - p1.z, p2.x - p1.x) + (idx % 2 === 0 ? 0.68 : -0.72) + (Math.random() - 0.5) * 0.35;
      const segLen = 0.52 + Math.random() * 0.45;
      for (let s = 1; s <= 3; s++) {
        bPts.push(new THREE.Vector3(
          start.x + Math.cos(dirA) * segLen * s + (Math.random() - 0.5) * 0.28,
          Math.max(0.12, start.y + (Math.random() - 0.5) * 0.28 * s),
          start.z + Math.sin(dirA) * segLen * s + (Math.random() - 0.5) * 0.28,
        ));
      }
      const forkCol = idx === 4 ? 0xd088ff : (f.color || 0x72dcff);
      addTubeBolt(bPts, 0.020, 0.068, forkCol, 0.86);
    }
    for (const k of [0.25, 0.5, 0.75]) {
      const mp = pts[Math.round(k * N)];
      const spark = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: col, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      spark.position.copy(mp);
      spark.scale.setScalar(0.65);
      spark.userData.baseO = 0.78;
      g.add(spark);
    }
    // 磁暴命中地面导电弧圈
    renderer.particles?.ring?.(f.x2, f.y2, 0.14, 1.15, 0x72dcff, 0.28);
    stretched = true;
  } else if (style === 'prism') {
    // 光棱色散双螺旋彩虹折射束
    const core = makeSharedBeamCyl(renderer, p1, p2, 0.055, 6,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }), 1);
    const outer = makeSharedBeamCyl(renderer, p1, p2, 0.16, 6,
      new THREE.MeshBasicMaterial({ color: 0xd4ff84, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }), 0.45);
    g.add(core, outer);
    addSpiralRibbon(g, p1, p2, 2.5, 0.14, 0.022, 0xffe46b, 0, 0.86);
    addSpiralRibbon(g, p1, p2, 2.5, 0.14, 0.022, 0x52f4ff, Math.PI, 0.82);
    // 命中点棱晶爆散微环
    renderer.particles?.ring?.(f.x2, f.y2, 0.12, 0.95, 0xd8ff88, 0.24);
    stretched = true;
  } else if (style === 'aurora') {
    // 极光粒子束：白热粒子主轴 + 缠绕电离螺旋管 + 发射口加速环
    const core = makeSharedBeamCyl(renderer, p1, p2, 0.068, 8,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }), 1);
    const sheath = makeSharedBeamCyl(renderer, p1, p2, 0.20, 8,
      new THREE.MeshBasicMaterial({ color: 0x3ef0ff, transparent: true, opacity: 0.50, blending: THREE.AdditiveBlending, depthWrite: false }), 0.50);
    g.add(core, sheath);
    addSpiralRibbon(g, p1, p2, 3.5, 0.18, 0.026, 0x72f8ff, 0.4, 0.85);
    const dir = p2.clone().sub(p1).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_beamZAxis, dir);
    const ringGeo = getSharedUnitTorus(0.10, 6, 16);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8efaff, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const k of [0.12, 0.28]) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.scale.setScalar(0.24);
      ring.position.lerpVectors(p1, p2, k);
      ring.quaternion.copy(q);
      ring.userData.baseO = 0.82;
      g.add(ring);
    }
    renderer.particles?.ring?.(f.x2, f.y2, 0.15, 1.1, 0x4ef0ff, 0.26);
    stretched = true;
  } else if (style === 'mirage') {
    // 幻影超高温热射炮：炽白针芯 + 宽琥珀热浪外鞘 + 炽烈火星迸溅
    const core = makeSharedBeamCyl(renderer, p1, p2, f.twin ? 0.064 : 0.046, 6,
      new THREE.MeshBasicMaterial({ color: 0xfffce0, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }), 1);
    const heat = makeSharedBeamCyl(renderer, p1, p2, f.twin ? 0.26 : 0.19, 8,
      new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0.46, blending: THREE.AdditiveBlending, depthWrite: false }), 0.46);
    g.add(core, heat);
    renderer.particles?.ring?.(f.x2, f.y2, 0.12, f.twin ? 1.35 : 0.9, 0xffcc62, 0.28);
    stretched = true;
  } else if (style === 'sniper') {
    // 幽灵反器材狙击枪：超音速高亮度穿甲流线 + 4 道沿途白色气动音爆冷凝环
    const core = makeSharedBeamCyl(renderer, p1, p2, 0.026, 6,
      new THREE.MeshBasicMaterial({ color: 0xfff8d4, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }), 0.96);
    g.add(core);
    const dir = p2.clone().sub(p1).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_beamZAxis, dir);
    const torusGeo = getSharedUnitTorus(0.095, 5, 14);
    const torusMat = new THREE.MeshBasicMaterial({ color: 0xeef6ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 1; i <= 4; i++) {
      const r = new THREE.Mesh(torusGeo, torusMat);
      r.scale.setScalar(0.11 + i * 0.025);
      r.position.lerpVectors(p1, p2, i * 0.20);
      r.quaternion.copy(q);
      r.userData.baseO = 0.65;
      g.add(r);
    }
    stretched = true;
  } else {
    // 激光塔 / 弧光双联束 / 常规步枪曳光弹
    const rCore = beam ? (f.twin ? 0.062 : 0.048) : 0.022;
    const core = makeSharedBeamCyl(renderer, p1, p2, rCore, 6,
      new THREE.MeshBasicMaterial({ color: beam ? 0xffffff : (f.color || 0xffe9a8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 1);
    g.add(core);
    if (beam) {
      const rGlow = f.twin ? 0.20 : 0.15;
      const glow = makeSharedBeamCyl(renderer, p1, p2, rGlow, 6,
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: f.twin ? 0.60 : 0.44, blending: THREE.AdditiveBlending, depthWrite: false }), f.twin ? 0.60 : 0.44);
      g.add(glow);
      if (style === 'laser') {
        const dir = p2.clone().sub(p1).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(_beamZAxis, dir);
        const focus = new THREE.Mesh(
          getSharedUnitTorus(0.10, 5, 14),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        focus.scale.setScalar(0.18);
        focus.position.lerpVectors(p1, p2, 0.08);
        focus.quaternion.copy(q);
        focus.userData.baseO = 0.78;
        g.add(focus);
      }
    }
    stretched = true;
  }

  // Lv3 精英王牌或「聚焦透镜」科技加成：追加金色/紫青高能谐振螺旋丝带，光束威慑力肉眼飙升！
  if (beam && style !== 'tesla' && ((f.vet || 0) >= 2 || f.techBoost === 'lens')) {
    const evoCol = (f.vet || 0) >= 2 ? 0xffd84a : 0xd488ff;
    addSpiralRibbon(g, p1, p2, 3.0, 0.22, 0.026, evoCol, 1.1, 0.88);
  }

  // 发射端与命中端爆闪辉光精灵
  if (beam) {
    const srcGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: col, transparent: true, opacity: 0.68, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    srcGlow.position.copy(p1);
    srcGlow.scale.setScalar(style === 'tesla' ? 0.82 : 0.56);
    srcGlow.userData.baseO = 0.68;
    g.add(srcGlow);
  }
  const hitGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: col, transparent: true, opacity: 0.84, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  hitGlow.position.copy(p2);
  hitGlow.scale.setScalar(beam ? (style === 'tesla' || style === 'prism' ? 0.96 : 0.76) : 0.46);
  hitGlow.userData.baseO = 0.84;
  g.add(hitGlow);
  g.traverse(o => { o.renderOrder = 7; });
  f._noStretch = stretched;
  renderer.particles?.impact?.(f.x2, f.y2, col.getHex(), beam);
  return g;
}

// ================= 4. 武器专属炮口焰（制退器侧喷 / 轨炮电磁环 / 导弹尾喷黑烟 / 光学充能闪 / V224 重炮地面震尘冲击环） =================
export function triggerWeaponMuzzle(particles, f, gy = 0) {
  if (!particles) return;
  const vfx = f.weapon ? getWeaponVfx(f.weapon) : null;
  const kind = vfx?.muzzleKind ?? (f.big ? 'tankHeavy' : 'light');
  const alt = gy + (f.alt > 0 ? f.alt : 0.42);
  const dir = f.dir || 0;
  if (kind === 'none') return;

  // V224: 重炮/天启/轨炮/火箭炮地面开火震尘环（贴合高地 gy，强化重型火力开火压迫感）
  const heavyConcussion = !(f.alt > 0.9)
    && (kind === 'tankHeavy' || kind === 'railgun' || f.weapon === 'apocW' || f.weapon === 'mlrsW' || f.weapon === 'cruise');
  if (heavyConcussion) {
    const isRail = kind === 'railgun';
    particles.ring(f.x, f.y, 0.28, isRail ? 1.45 : 1.72, isRail ? 0x62f4ff : 0xd8c8a8, 0.30);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + dir * 0.3;
      const spd = 1.6 + Math.random() * 1.1;
      particles.spawn({
        layer: 'smoke',
        x: f.x + Math.cos(a) * 0.28,
        y: gy + 0.08,
        z: f.y + Math.sin(a) * 0.28,
        vx: Math.cos(a) * spd,
        vy: 0.22 + Math.random() * 0.24,
        vz: Math.sin(a) * spd,
        life: 0.46 + Math.random() * 0.16,
        size: 0.18,
        sizeEnd: 0.56,
        col0: isRail ? 0xa8f6ff : 0xcabaa0,
        col1: 0x5c5448,
        alpha: 0.36,
        drag: 3.0,
      });
    }
  }

  if (kind === 'railgun') {
    // 电磁轨道炮：青白电容弧爆闪 + 方向性电离火花（无传统火药橙烟！）
    particles.spawn({ layer: 'spark', x: f.x, y: alt, z: f.y, life: 0.14, size: 1.05, sizeEnd: 0.18, col0: 0xffffff, col1: 0x38eeff, alpha: 1 });
    particles.ring(f.x + Math.cos(dir) * 0.25, f.y + Math.sin(dir) * 0.25, 0.12, 1.15, 0x52f2ff, 0.22);
    for (let i = 0; i < 8; i++) {
      const a = dir + (Math.random() - 0.5) * 0.55;
      const sp = 4.2 + Math.random() * 4.5;
      particles.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * sp, vy: 0.4 + Math.random() * 1.1, vz: Math.sin(a) * sp,
        life: 0.18, size: 0.14, sizeEnd: 0.03, col0: 0xffffff, col1: 0x38e8ff, alpha: 1,
      });
    }
    return;
  }

  if (kind === 'missile') {
    // 导弹/火箭炮发射：前方点火橘焰 + 后方强烈反推尾焰烟羽（Backblast！）
    particles.spawn({ layer: 'spark', x: f.x, y: alt, z: f.y, life: 0.14, size: 0.75, sizeEnd: 0.15, col0: 0xfff0b0, col1: 0xff7018, alpha: 0.96 });
    const back = dir + Math.PI;
    for (let i = 0; i < 4; i++) {
      const a = back + (Math.random() - 0.5) * 0.65;
      particles.spawn({
        layer: 'smoke', x: f.x + Math.cos(back) * 0.45, y: alt + 0.06, z: f.y + Math.sin(back) * 0.45,
        vx: Math.cos(a) * (1.8 + Math.random() * 1.6), vy: 0.45 + Math.random() * 0.5, vz: Math.sin(a) * (1.8 + Math.random() * 1.6),
        life: 0.72 + Math.random() * 0.35, size: 0.24, sizeEnd: 0.86, col0: 0xd8d4cc, col1: 0x5c5852, alpha: 0.44, drag: 2.0,
      });
    }
    return;
  }

  if (kind === 'optical' || kind === 'plasma') {
    const col = vfx?.colorGlow ?? 0x52f0ff;
    particles.spawn({ layer: 'spark', x: f.x, y: alt, z: f.y, life: 0.13, size: 0.78, sizeEnd: 0.12, col0: 0xffffff, col1: col, alpha: 0.98 });
    particles.spawn({ x: f.x, y: alt, z: f.y, life: 0.15, size: 0.52, sizeEnd: 0.14, col0: col, alpha: 0.85 });
    return;
  }

  // 常规炮口焰 + 坦克炮口制退器左右十字侧喷气浪！
  particles.muzzle(f.x, f.y, dir, f.big || kind === 'tankHeavy', alt);
  if (kind === 'tank' || kind === 'tankHeavy') {
    for (const s of [-1, 1]) {
      const sideA = dir + s * 1.38;
      for (let k = 0; k < 2; k++) {
        particles.spawn({
          layer: 'spark', x: f.x, y: alt, z: f.y,
          vx: Math.cos(sideA) * (2.6 + k * 1.4), vy: 0.2, vz: Math.sin(sideA) * (2.6 + k * 1.4),
          life: 0.12, size: kind === 'tankHeavy' ? 0.22 : 0.16, sizeEnd: 0.04,
          col0: 0xfff0b0, col1: 0xff7818, alpha: 0.95,
        });
      }
      particles.spawn({
        layer: 'smoke', x: f.x + Math.cos(sideA) * 0.2, y: alt, z: f.y + Math.sin(sideA) * 0.2,
        vx: Math.cos(sideA) * 1.9, vy: 0.25, vz: Math.sin(sideA) * 1.9,
        life: 0.42, size: 0.16, sizeEnd: 0.52, col0: 0xb8b2a8, col1: 0x58544e, alpha: 0.30, drag: 2.8,
      });
    }
  }
}

// V228: 重型武器落水触发高耸 3D 水柱间歇泉与双层青白浪花冲击环
export const HEAVY_WATER_GEYSER_WEAPONS = new Set(['hcannon', 'apocW', 'mlrsW', 'cruise', 'kirovW', 'railW', 'titanW', 'plasmaW']);

// ================= 5. 武器专属命中毁伤与爆炸演出（离子/轨炮穿甲/温压火风暴/建筑连环殉爆） =================
export function triggerWeaponImpact(renderer, f, inWater) {
  const parts = renderer.particles;
  const vfx = f.weapon ? getWeaponVfx(f.weapon) : null;
  const impactKind = f.impactKind ?? vfx?.impactKind ?? null;
  const r = f.r ?? 0.6;
  const alt = f.alt || 0;
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(f.x, f.y)) : (parts?.groundY?.(f.x, f.y) ?? 0);

  if (inWater && alt < 0.8) {
    parts.explosion(f.x, f.y, r, true);
    if (r >= 0.85 || HEAVY_WATER_GEYSER_WEAPONS.has(f.weapon)) {
      const scale = Math.min(1.65, Math.max(0.85, r));
      // 双层扩散青白水花浪环
      parts.ring(f.x, f.y, 0.25, Math.max(1.9, r * 2.0), 0xdcfbff, 0.44);
      parts.ring(f.x, f.y, 0.52, Math.max(2.8, r * 2.95), 0x4cc9f0, 0.66);
      // 落水瞬间白浪核心闪花
      parts.spawn({
        x: f.x, y: 0.28, z: f.y, life: 0.22,
        size: 1.2 * scale, sizeEnd: 2.35 * scale,
        col0: 0xffffff, col1: 0x78e8ff, alpha: 0.76,
      });
      // 高耸垂直水柱烟雾羽流
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const spread = (0.14 + Math.random() * 0.42) * scale;
        const spd = (0.35 + Math.random() * 0.95) * scale;
        parts.spawn({
          layer: 'smoke',
          x: f.x + Math.cos(a) * spread, y: 0.16 + Math.random() * 0.35, z: f.y + Math.sin(a) * spread,
          vx: Math.cos(a) * spd, vy: (4.3 + Math.random() * 3.1) * scale, vz: Math.sin(a) * spd,
          life: 0.62 + Math.random() * 0.34,
          size: (0.34 + Math.random() * 0.18) * scale, sizeEnd: (0.92 + Math.random() * 0.34) * scale,
          col0: 0xf4feff, col1: 0x4cc9f0, alpha: 0.84, drag: 1.4, grav: -10.4,
        });
      }
      // 顶部高抛亮白飞溅水珠
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (0.85 + Math.random() * 1.45) * scale;
        parts.spawn({
          layer: 'spark',
          x: f.x, y: 0.35, z: f.y,
          vx: Math.cos(a) * spd, vy: (5.2 + Math.random() * 3.2) * scale, vz: Math.sin(a) * spd,
          life: 0.48 + Math.random() * 0.26,
          size: 0.22 * scale, sizeEnd: 0.05,
          col0: 0xffffff, col1: 0x7eeeff, alpha: 0.94, grav: -11.5,
        });
      }
    }
    return;
  }

  // PR #36 高空防空拦截近炸破片云（真实在飞机高度 y = alt 处凌空起爆：黑灰防空烟团 + 炽白青橙破片闪光，不留地面焦痕）
  if (alt >= 0.85 || (impactKind === 'aaFlak' && alt > 0.5)) {
    const ay = Math.max(0.95, alt);
    parts.spawn({ x: f.x, y: ay, z: f.y, life: 0.16, size: Math.max(1.2, r * 2.1), sizeEnd: Math.max(2.1, r * 3.1), col0: 0xffffff, col1: 0xffae48, alpha: 0.98 });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, el = (Math.random() - 0.5) * 1.1;
      const sp = 0.8 + Math.random() * 1.4;
      parts.spawn({
        layer: 'smoke', x: f.x + Math.cos(a) * 0.22, y: ay + el * 0.22, z: f.y + Math.sin(a) * 0.22,
        vx: Math.cos(a) * sp, vy: el * sp * 0.7, vz: Math.sin(a) * sp,
        life: 0.78 + Math.random() * 0.32, size: 0.38, sizeEnd: 1.05,
        col0: 0x3b4048, col1: 0x16181c, alpha: 0.62, drag: 1.8, grav: -0.04,
      });
    }
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, el = (Math.random() - 0.5) * 1.6;
      const sp = 2.6 + Math.random() * 4.4;
      parts.spawn({
        layer: 'spark', x: f.x, y: ay, z: f.y,
        vx: Math.cos(a) * sp, vy: el * sp, vz: Math.sin(a) * sp,
        life: 0.28 + Math.random() * 0.22, size: 0.19, sizeEnd: 0.03,
        col0: 0xffffff, col1: i % 3 === 0 ? 0x62f2ff : 0xff8c28, alpha: 0.98, grav: -4.2,
      });
    }
    return;
  }

  if (impactKind === 'plasma') {
    // 浮空炮艇等离子内爆：青白核心爆闪 + 碧青电离冲击波 + 上升电离火花（V63 贴合高地海拔）
    parts.spawn({ x: f.x, y: gy + 0.45, z: f.y, life: 0.14, size: r * 2.2, sizeEnd: r * 3.1, col0: 0xffffff, col1: 0x26e8ff, alpha: 0.96 });
    parts.ring(f.x, f.y, 0.18, r * 2.4, 0x4cf6ff, 0.28);
    parts.ring(f.x, f.y, 0.32, r * 3.2, 0x1688ff, 0.48);
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, sp = (2.0 + Math.random() * 4.5) * Math.max(0.7, r);
      parts.spawn({
        layer: 'spark', x: f.x, y: gy + 0.4, z: f.y,
        vx: Math.cos(a) * sp, vy: 1.8 + Math.random() * 3.8, vz: Math.sin(a) * sp,
        life: 0.36 + Math.random() * 0.28, size: 0.22, sizeEnd: 0.03,
        col0: 0xffffff, col1: i % 2 ? 0x38f2ff : 0x28ffb8, alpha: 0.98, grav: -5.5, bounce: true,
      });
    }
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      parts.spawn({
        layer: 'smoke', x: f.x, y: gy + 0.4, z: f.y,
        vx: Math.cos(a) * 1.2, vy: 1.2 + Math.random() * 1.4, vz: Math.sin(a) * 1.2,
        life: 0.85, size: 0.45, sizeEnd: 1.35, col0: 0x487a8a, col1: 0x152028, alpha: 0.42, drag: 1.5,
      });
    }
    renderer.spawnScorch(f.x, f.y, Math.max(1.1, r * 1.7), false);
    return;
  }

  if (impactKind === 'railgun') {
    // 电磁轨道炮超高速穿甲命中：白青马赫爆闪 + 猛烈穿透火星柱 + 双青白激波环 + 3D 崩碎金属块
    parts.spawn({ layer: 'spark', x: f.x, y: gy + 0.48, z: f.y, life: 0.14, size: 1.55, sizeEnd: 0.25, col0: 0xffffff, col1: 0x42f0ff, alpha: 1 });
    parts.ring(f.x, f.y, 0.14, Math.max(1.4, r * 2.6), 0xffffff, 0.22);
    parts.ring(f.x, f.y, 0.24, Math.max(2.1, r * 3.4), 0x42e8ff, 0.40);
    const hitDir = f.dir ?? Math.random() * Math.PI * 2;
    for (let i = 0; i < 26; i++) {
      // 70% 火星沿入射方向向前猛烈穿出，30% 溅射四周
      const through = i < 18;
      const a = through ? hitDir + (Math.random() - 0.5) * 0.65 : Math.random() * Math.PI * 2;
      const sp = through ? (4.8 + Math.random() * 5.8) : (2.4 + Math.random() * 3.6);
      parts.spawn({
        layer: 'spark', x: f.x, y: gy + 0.42, z: f.y,
        vx: Math.cos(a) * sp, vy: 1.6 + Math.random() * 3.8, vz: Math.sin(a) * sp,
        life: 0.34 + Math.random() * 0.32, size: 0.20, sizeEnd: 0.03,
        col0: 0xffffff, col1: through ? 0x52f2ff : 0xffaa38, alpha: 1, grav: -10.5, bounce: true,
      });
    }
    renderer.debris?.burst(f.x, gy + 0.45, f.y, 5, 1.0, true);
    renderer.spawnScorch(f.x, f.y, 1.25, true);
    return;
  }

  // 默认 / 温压巡航 / 航弹 / 火箭炮 / 坦克炮：在原有 5 层复合爆炸基础上按威力叠加专属强化层！
  parts.explosion(f.x, f.y, impactKind === 'thermobaric' ? r * 1.28 : r, false);
  if (!alt && r >= 0.48) {
    renderer.spawnScorch(f.x, f.y, Math.min(3.4, Math.max(1.05, r * 1.82)), r >= 0.52 || impactKind === 'thermobaric');
  }

  if (impactKind === 'thermobaric') {
    // V240 温压航弹/巡航导弹在陆地留下持续 7.2s 的 3D 凝固汽油燃烧火区
    renderer.spawnBurningPatch?.(f.x, f.y, Math.min(3.2, Math.max(1.55, r * 1.15)), 7.2);
    // 长剑巡航导弹 / 基洛夫航弹：温压油气火柱 + 三重冲击波 + 10 块炽热飞溅 3D 残骸
    parts.ring(f.x, f.y, 0.4, r * 3.6, 0xfff0b0, 0.36);
    for (let i = 0; i < 14; i++) {
      parts.spawn({
        x: f.x + (Math.random() - 0.5) * 0.6, y: gy + 0.3 + i * 0.16, z: f.y + (Math.random() - 0.5) * 0.6,
        vx: (Math.random() - 0.5) * 1.4, vy: 2.8 + Math.random() * 3.2, vz: (Math.random() - 0.5) * 1.4,
        life: 0.62 + Math.random() * 0.35, size: 0.65 + r * 0.28, sizeEnd: 1.5 + r * 0.45,
        col0: 0xffe48c, col1: 0xc22006, alpha: 0.9, grav: -1.6, drag: 1.2,
      });
    }
    renderer.debris?.burst(f.x, gy + 0.45, f.y, 10, 1.35, true);
  } else if (impactKind === 'artillery' || impactKind === 'heavyKinetic') {
    renderer.debris?.burst(f.x, gy + 0.35, f.y, impactKind === 'artillery' ? 6 : 4, 0.95, true);
  } else if (r >= 1.15 && !alt) {
    // 载具/建筑大型阵亡爆炸：触发 3D 装甲碎块飞溅 + 建筑连环二次殉爆
    renderer.debris?.burst(f.x, gy + 0.5, f.y, r >= 1.6 ? 12 : 7, r >= 1.6 ? 1.3 : 1.0, true);
    if (f.bw >= 2) {
      renderer.scheduleSecondaryBooms?.(f.x, f.y, f.bw, f.bh || f.bw);
    }
  }
}

// 坦克弹药架殉爆高压火柱喷射（炮塔飞天瞬间从车体喷出炽白-赤橙垂直高压焰柱！）
export function spawnCookoffJet(particles, x, z, baseY = null) {
  if (!particles) return;
  const gy = baseY ?? (particles.groundY ? particles.groundY(x, z) : 0);
  for (let i = 0; i < 16; i++) {
    particles.spawn({
      x: x + (Math.random() - 0.5) * 0.22, y: gy + 0.32 + i * 0.10, z: z + (Math.random() - 0.5) * 0.22,
      vx: (Math.random() - 0.5) * 0.7, vy: 4.5 + Math.random() * 4.2, vz: (Math.random() - 0.5) * 0.7,
      life: 0.32 + Math.random() * 0.26, size: 0.28 + Math.random() * 0.16, sizeEnd: 0.72,
      col0: 0xfff8d0, col1: 0xff480a, alpha: 0.96, grav: -1.8, drag: 0.8,
    });
  }
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    particles.spawn({
      layer: 'spark', x, y: gy + 0.4, z,
      vx: Math.cos(a) * (1.2 + Math.random() * 2.2), vy: 5.5 + Math.random() * 4.5, vz: Math.sin(a) * (1.2 + Math.random() * 2.2),
      life: 0.55 + Math.random() * 0.35, size: 0.18, sizeEnd: 0.03,
      col0: 0xffffff, col1: 0xff6a14, alpha: 1, grav: -10.5, bounce: true,
    });
  }
}

// ================= 6. 3D 物理反弹焦黑钢片与建筑碎石系统（64 槽零分配复用池） =================
export class DebrisSystem {
  constructor(scene, count = 64) {
    this.scene = scene;
    this.items = [];
    this.cursor = 0;
    this.groundAt = null;
    // 锐利细长焦黑金属装甲薄片与碎石（彻底消除大块橙色塑料多面体观感）
    const geos = [
      new THREE.BoxGeometry(0.16, 0.022, 0.085),
      new THREE.BoxGeometry(0.11, 0.032, 0.065),
      new THREE.DodecahedronGeometry(0.055, 0),
    ];
    this.geos = geos;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0x262b32 : 0x16191e,
        roughness: 0.82, metalness: 0.58,
        emissive: 0xc8360a, emissiveIntensity: 0,
        transparent: true, opacity: 1,
      });
      const mesh = new THREE.Mesh(geos[i % geos.length], mat);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({
        mesh, mat, active: false,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0,
        life: 0, max: 1, hot: 0, bounced: false, smokeT: 0,
      });
    }
  }

  setTerrainHeightFn(fn) {
    this.groundAt = typeof fn === 'function' ? fn : null;
  }

  burst(x, y, z, count = 6, power = 1, hot = true) {
    for (let i = 0; i < count; i++) {
      const it = this.items[this.cursor++ % this.items.length];
      const a = Math.random() * Math.PI * 2;
      const sp = (2.2 + Math.random() * 4.4) * power;
      it.active = true;
      it.bounced = false;
      it.smokeT = 0.04;
      it.vx = Math.cos(a) * sp;
      it.vy = (3.4 + Math.random() * 4.6) * power;
      it.vz = Math.sin(a) * sp;
      it.rx = (Math.random() - 0.5) * 16;
      it.ry = (Math.random() - 0.5) * 16;
      it.rz = (Math.random() - 0.5) * 16;
      it.life = it.max = 1.15 + Math.random() * 0.85;
      // 克制余烬发红：仅少数弹片微弱余红，其余呈真实焦黑钢片
      it.hot = hot && i % 3 === 0 ? 0.52 : 0.05;
      it.mesh.position.set(x + (Math.random() - 0.5) * 0.35, y, z + (Math.random() - 0.5) * 0.35);
      it.mesh.scale.setScalar((0.65 + Math.random() * 0.65) * Math.min(1.2, power));
      it.mat.opacity = 1;
      it.mat.emissiveIntensity = it.hot;
      it.mesh.visible = true;
    }
  }

  update(dt, particles) {
    if (dt <= 0) return;
    for (const it of this.items) {
      if (!it.active) continue;
      it.life -= dt;
      if (it.life <= 0) {
        it.active = false;
        it.mesh.visible = false;
        continue;
      }
      it.vy -= 13.5 * dt;
      it.mesh.position.x += it.vx * dt;
      it.mesh.position.y += it.vy * dt;
      it.mesh.position.z += it.vz * dt;
      // 炽热弹片腾空拉出细黑烟丝
      if (particles && it.hot > 0.3 && it.mesh.position.y > 0.35 && (it.smokeT -= dt) <= 0) {
        it.smokeT = 0.08;
        particles.spawn({
          layer: 'smoke', x: it.mesh.position.x, y: it.mesh.position.y, z: it.mesh.position.z,
          vy: 0.25, life: 0.42, size: 0.10, sizeEnd: 0.32, col0: 0x3a3430, col1: 0x161412, alpha: 0.34, drag: 1.5,
        });
      }
      const floorY = (this.groundAt ? Math.max(0, this.groundAt(it.mesh.position.x, it.mesh.position.z) || 0) : 0) + 0.06;
      if (it.mesh.position.y <= floorY) {
        it.mesh.position.y = floorY;
        if (Math.abs(it.vy) > 1.1) {
          it.vy = -it.vy * 0.36;
          it.vx *= 0.62;
          it.vz *= 0.62;
          it.rx *= 0.55; it.rz *= 0.55;
          if (!it.bounced && particles) {
            it.bounced = true;
            particles.spawn({
              layer: 'smoke', x: it.mesh.position.x, y: floorY + 0.04, z: it.mesh.position.z,
              vy: 0.35, life: 0.42, size: 0.14, sizeEnd: 0.42, col0: 0x6a6256, col1: 0x322e28, alpha: 0.28, drag: 2.2,
            });
          }
        } else {
          it.vy = 0; it.vx *= 0.82; it.vz *= 0.82;
          it.rx *= 0.7; it.ry *= 0.7; it.rz *= 0.7;
        }
      }
      it.mesh.rotation.x += it.rx * dt;
      it.mesh.rotation.y += it.ry * dt;
      it.mesh.rotation.z += it.rz * dt;
      const k = it.life / it.max;
      it.mat.emissiveIntensity = it.hot * k * k;
      it.mat.opacity = Math.min(1, k * 3.2);
    }
  }

  reset() {
    for (const it of this.items) {
      it.active = false;
      it.mesh.visible = false;
    }
    this.cursor = 0;
  }

  dispose() {
    for (const it of this.items) {
      this.scene.remove(it.mesh);
      it.mat.dispose();
    }
    for (const geo of this.geos) geo.dispose();
    this.items.length = 0;
  }
}

// ================= 7. 空中马赫电磁激波环 & EMP 贴地辐射电弧 =================
export function createMachRingPool(scene, count = 28) {
  const geo = new THREE.TorusGeometry(0.26, 0.024, 6, 18);
  const pool = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x52f2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 8;
    scene.add(mesh);
    pool.push({ mesh, mat, ttl: 0, max: 0.28 });
  }
  return { pool, geo, cursor: 0 };
}

export function buildEmpDomeAndTendrils(renderer, x, y, r) {
  const g = new THREE.Group();
  // 商业级 GLSL 菲涅尔电磁脉冲穹顶（中心通透、边缘炽亮青蓝电磁扫描波纹，彻底告别生硬三角线框！）
  const domeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uAlpha: { value: 0.9 }, uPhase: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vNormal; varying vec3 vView; varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uAlpha; uniform float uPhase;
      varying vec3 vNormal; varying vec3 vView; varying vec2 vUv;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vView)));
        float fresnel = pow(1.0 - ndv, 2.2);
        float scan = pow(0.5 + 0.5 * sin(vUv.y * 46.0 - uPhase * 12.0), 4.0) * 0.45;
        float grid = pow(0.5 + 0.5 * sin(vUv.x * 75.0) * sin(vUv.y * 38.0), 6.0) * 0.35;
        float glow = clamp(fresnel * 1.15 + scan * (0.35 + fresnel) + grid * fresnel, 0.0, 1.0);
        vec3 col = mix(vec3(0.18, 0.78, 1.0), vec3(0.86, 0.99, 1.0), fresnel * 0.75 + scan * 0.4);
        gl_FragColor = vec4(col * 1.25, glow * uAlpha * 0.82);
      }
    `,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
    domeMat,
  );
  dome.userData.baseO = 0.92;
  dome.userData.isDome = true;
  dome.userData.domeMat = domeMat;
  g.add(dome);
  // 6 条沿地面向外闪电爬行的 3D 电磁触须
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  const auraMat = new THREE.MeshBasicMaterial({ color: 0x45dcff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const baseA = (i / 6) * Math.PI * 2 + Math.random() * 0.35;
    let prev = new THREE.Vector3(0, 0.25, 0);
    for (let s = 1; s <= 4; s++) {
      const rad = (s / 4) * r * 0.92;
      const a = baseA + (Math.random() - 0.5) * 0.35;
      const next = new THREE.Vector3(Math.cos(a) * rad, 0.16 + Math.random() * 0.22, Math.sin(a) * rad);
      const c = makeSharedBeamCyl(renderer, prev, next, 0.022, 5, coreMat, 0.92);
      const au = makeSharedBeamCyl(renderer, prev, next, 0.068, 5, auraMat, 0.55);
      g.add(c, au);
      prev = next;
    }
  }
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(x, y)) : 0;
  g.position.set(x, gy + 0.05, y);
  g.traverse(o => { o.renderOrder = 8; });
  return g;
}

// ================= 8. PR #12 分材质+分克制受击反馈、晋升金光柱与 Lv3 王牌贴地光环 =================
export function triggerMaterialHit(renderer, f) {
  const parts = renderer.particles;
  if (!parts) return;
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(f.x, f.y)) : (parts?.groundY?.(f.x, f.y) ?? 0);
  const alt = (f.alt != null && f.alt > 0.8) ? f.alt : (gy + (f.alt ?? 0.42));
  const dir = f.dir ?? 0;

  // 1) 重甲跳弹 / 刮痧反馈（mult <= 0.5，如突击步枪打坦克）：斜向锐利金属跳弹火星（Ricochet！）
  if ((f.mult ?? 1) <= 0.5 && f.armor === 'heavy') {
    const back = dir + Math.PI;
    for (let i = 0; i < 8; i++) {
      const a = back + (i % 2 ? 1 : -1) * (0.45 + Math.random() * 0.62);
      const sp = 4.6 + Math.random() * 4.2;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * sp, vy: 2.2 + Math.random() * 2.8, vz: Math.sin(a) * sp,
        life: 0.24 + Math.random() * 0.14, size: 0.19, sizeEnd: 0.03,
        col0: 0xffffff, col1: 0xffd250, alpha: 0.98, grav: -11.5, bounce: true,
      });
    }
  }

  // 2) 建筑混凝土受击：厚重灰白混凝土粉尘 + 崩飞水泥石屑（区别于载具金属火花！）
  if (f.armor === 'building') {
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      parts.spawn({
        layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.55, y: alt + Math.random() * 0.2, z: f.y + (Math.random() - 0.5) * 0.55,
        vx: Math.cos(a) * (1.2 + Math.random() * 1.1), vy: 0.9 + Math.random() * 1.2, vz: Math.sin(a) * (1.2 + Math.random() * 1.1),
        life: 0.72 + Math.random() * 0.35, size: 0.42, sizeEnd: 1.18,
        col0: 0xd0cbc0, col1: 0x6c6860, alpha: 0.58, drag: 1.4,
      });
    }
    renderer.debris?.burst(f.x, alt, f.y, 4, 0.65, false);
  }

  // 3) 复合装甲科技生效：重甲表面闪烁蓝银反应甲偏导微光（跳弹时同样显现！）
  if (f.comp) {
    parts.spawn({ layer: 'spark', x: f.x, y: alt + 0.08, z: f.y, life: 0.18, size: 0.82, sizeEnd: 0.16, col0: 0xffffff, col1: 0x52d6ff, alpha: 0.94 });
    for (let i = 0; i < 6; i++) {
      const a = dir + Math.PI + (Math.random() - 0.5) * 1.7;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * (3.2 + Math.random() * 1.8), vy: 1.8 + Math.random() * 1.6, vz: Math.sin(a) * (3.2 + Math.random() * 1.8),
        life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xe6f9ff, col1: 0x2c9eff, alpha: 0.98, grav: -8.5,
      });
    }
  }

  // 4) 克制破甲 / Lv3 精英暴击（mult >= 1.2 或 vet >= 2）：白金破甲星爆 + 穿透微环！
  if ((f.mult ?? 1) >= 1.2 || (f.vet || 0) >= 2) {
    parts.spawn({ layer: 'spark', x: f.x, y: alt + 0.05, z: f.y, life: 0.20, size: 1.15, sizeEnd: 0.2, col0: 0xffffff, col1: 0xffd24a, alpha: 1 });
    parts.ring(f.x, f.y, 0.14, 1.15, 0xffe066, 0.26);
    for (let i = 0; i < 8; i++) {
      const a = dir + (Math.random() - 0.5) * 1.2;
      const sp = 3.5 + Math.random() * 3.6;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * sp, vy: 1.8 + Math.random() * 2.6, vz: Math.sin(a) * sp,
        life: 0.30, size: 0.19, sizeEnd: 0.03, col0: 0xffffff, col1: 0xff9a24, alpha: 1, grav: -9.5, bounce: true,
      });
    }
  }
}

export function buildMaterialHitMesh(renderer, f) {
  const isRicochet = (f.mult ?? 1) <= 0.5 && f.armor === 'heavy';
  const isBuilding = f.armor === 'building';
  const isCrit = (f.mult ?? 1) >= 1.2 || (f.vet || 0) >= 2;
  const isComp = !!f.comp;
  if (!isRicochet && !isBuilding && !isCrit && !isComp) return null;

  const g = new THREE.Group();
  const dir = f.dir ?? 0;
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(f.x, f.y)) : 0;
  const alt = (f.alt != null && f.alt > 0.8) ? f.alt : (gy + (f.alt ?? 0.45));
  g.position.set(f.x, alt, f.y);

  // 1) 重甲跳弹：3 条锐利 3D 擦弹光针沿钝角掠射反弹（V201: 零游离原型材质泄漏）
  if (isRicochet) {
    if (!_ricochetNeedleGeo) {
      _ricochetNeedleGeo = new THREE.CylinderGeometry(0.012, 0.036, 1, 5, 1, true);
      _ricochetNeedleGeo.userData.shared = true;
    }
    const back = dir + Math.PI;
    const needleMat = new THREE.MeshBasicMaterial({ color: 0xffdf78, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const [sign, len, lift] of [[1, 1.05, 0.42], [-1, 0.88, 0.32], [0.55, 0.72, 0.56]]) {
      const a = back + sign * 0.82;
      const p0 = new THREE.Vector3(0, 0, 0);
      const p1 = new THREE.Vector3(Math.cos(a) * len, lift, Math.sin(a) * len);
      const needle = new THREE.Mesh(_ricochetNeedleGeo, needleMat);
      needle.userData.baseO = 0.95;
      renderer.stretchBetween(needle, p0, p1);
      g.add(needle);
    }
  }

  // 2) 复合装甲偏导：迎弹方向的弧形钢蓝反应甲能量偏导盾片
  if (isComp) {
    const arc = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 16, 10, -0.85, 1.7, 0.55, 1.25),
      new THREE.MeshBasicMaterial({ color: 0x45ccff, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    arc.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    arc.userData.baseO = 0.58;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.028, 6, 18, Math.PI * 0.9),
      new THREE.MeshBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    rim.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    rim.rotation.z = -Math.PI * 0.45;
    rim.userData.baseO = 0.88;
    g.add(arc, rim);
  }

  // 3) 建筑混凝土受击：崩飞的浅灰白棱角混凝土石块 + 扬尘冲击波（V201: 零游离原型材质泄漏）
  if (isBuilding) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const rr = 0.35 + (i % 3) * 0.24;
      const chunk = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.11 + (i % 2) * 0.06, 0),
        new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.92, metalness: 0.04, transparent: true, opacity: 0.96 }),
      );
      chunk.position.set(Math.cos(a) * rr, 0.14 + (i % 3) * 0.18, Math.sin(a) * rr);
      chunk.rotation.set(i * 1.1, i * 0.7, i * 0.4);
      chunk.userData.baseO = 0.96;
      chunk.userData.vel = new THREE.Vector3(Math.cos(a) * 1.6, 1.2 + (i % 2) * 0.7, Math.sin(a) * 1.6);
      g.add(chunk);
    }
  }

  // 4) 克制破甲 / Lv3 暴击：白金四向星芒穿甲十字 + 倾斜高压冲击微环
  if (isCrit) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.036, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xffe478, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.rotation.y = -dir + Math.PI / 2;
    ring.userData.baseO = 0.92;
    ring.userData.expand = true;
    for (const rotZ of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.06, rotZ === 0 || rotZ === Math.PI / 2 ? 1.25 : 0.85, 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      blade.rotation.z = rotZ;
      blade.rotation.y = -dir;
      blade.userData.baseO = 0.95;
      g.add(blade);
    }
    g.add(ring);
  }

  g.traverse(o => { o.renderOrder = 9; });
  return g;
}

export function buildPromotePillar(x, y, level = 1, baseY = 0) {
  const g = new THREE.Group();
  const isAce = level >= 2;
  const col = isAce ? 0xffd24a : 0x62eeff;
  const rgb = isAce ? new THREE.Color(1.0, 0.80, 0.24) : new THREE.Color(0.32, 0.90, 1.0);
  // 精细渐隐能量光幕（顶部/底部平滑消隐，带上升扫描能带，绝非刺眼实心黄柱）
  const veilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: rgb },
      uAlpha: { value: 1.0 },
      uPhase: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform float uPhase;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float vFade = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.9);
        float ndv = abs(dot(normalize(vNormal), normalize(vView)));
        float edge = pow(1.0 - ndv, 1.65) * 0.85 + 0.18;
        float bands = 0.65 + 0.35 * sin(vUv.y * 28.0 - uPhase * 10.0);
        float stripes = 0.72 + 0.28 * cos(vUv.x * 50.265);
        vec3 c = mix(uColor, vec3(1.0, 0.98, 0.88), pow(1.0 - vUv.y, 3.0) * 0.55);
        gl_FragColor = vec4(c * 0.95, vFade * edge * bands * stripes * uAlpha * 0.44);
      }
    `,
  });
  const h = isAce ? 3.2 : 2.5;
  const veil = new THREE.Mesh(
    new THREE.CylinderGeometry(isAce ? 0.50 : 0.38, isAce ? 0.72 : 0.54, h, 24, 1, true),
    veilMat,
  );
  veil.position.y = h * 0.5;
  veil.userData.veilMat = veilMat;

  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(isAce ? 0.74 : 0.58, 0.024, 8, 28),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring1.rotation.x = Math.PI / 2;
  ring1.position.y = 0.28;
  ring1.userData.baseO = 0.86;
  ring1.userData.isRing = 1;

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(isAce ? 0.54 : 0.42, 0.018, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 0.65;
  ring2.userData.baseO = 0.72;
  ring2.userData.isRing = 2;

  const star = new THREE.Mesh(
    new THREE.OctahedronGeometry(isAce ? 0.22 : 0.16, 0),
    new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  star.position.y = 1.45;
  star.userData.baseO = 0.94;
  star.userData.isStar = true;

  g.add(veil, ring1, ring2, star);
  g.position.set(x, baseY + 0.04, y);
  g.traverse(o => { o.renderOrder = 9; });
  return g;
}

let _eliteHaloTex = null;
export function getEliteHaloTexture() {
  if (_eliteHaloTex) return _eliteHaloTex;
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.translate(64, 64);
  // 外层柔光金环
  const g = c.createRadialGradient(0, 0, 34, 0, 0, 62);
  g.addColorStop(0, 'rgba(255,216,74,0)');
  g.addColorStop(0.55, 'rgba(255,196,52,0.22)');
  g.addColorStop(0.78, 'rgba(255,232,122,0.88)');
  g.addColorStop(0.90, 'rgba(255,172,38,0.45)');
  g.addColorStop(1, 'rgba(255,160,20,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, 62, 0, Math.PI * 2); c.fill();
  // 8 枚王牌战术刻度箭头
  c.fillStyle = 'rgba(255,248,200,0.95)';
  for (let i = 0; i < 8; i++) {
    c.save();
    c.rotate((i / 8) * Math.PI * 2);
    c.beginPath();
    c.moveTo(0, -58); c.lineTo(4.5, -49); c.lineTo(-4.5, -49);
    c.closePath(); c.fill();
    c.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  _eliteHaloTex = t;
  return t;
}
