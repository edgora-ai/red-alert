// Red Alert L4 3D Entity Animations, Equipment Effects, Battle Smoke, Selection Rings & Overhead Stack Layout
// Modular sibling subsystem extracted from `entitySync.js` (strictly acyclic).

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS, BUILDINGS, WEAPONS, ECON } from '../config.js';
import { cargoUsed } from '../sim/garrison.js';
import { SIDE_COLORS } from './models.js';
import { computeHarvesterOreFillState } from '../data/indicatorSpecs.js';
import { syncUnitTacticalRings, syncEntityIronCurtain } from './entityIndicators.js';
import { syncEntityHud } from './entityHud.js';

const _tmpStackPos = new THREE.Vector3();

export function syncEntityEquipmentAndParticles(ren, w, e, rec, ud, dt, groundY, gy, bldOffline, onWater, entitySpecs) {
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
      ren.particles.spawn({
        x: e.x + (Math.random() - 0.5) * 0.4, y: rec.group.position.y + 0.6, z: e.y + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 0.8, vy: 3.2 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 0.8,
        life: 0.34, size: 0.34, sizeEnd: 0.06, col0: 0xfff0b0, col1: 0xff5a18, alpha: 0.92,
      });
    }
  } else if (rec.podMesh) {
    rec.podMesh.visible = false;
  }
  // 英雄单位 3D 六边形菲涅尔全息护盾穹顶
  if (ud.shieldDome) {
    const active = (e.maxShield || 0) > 0 && (e.shield || 0) > 1;
    ud.shieldDome.visible = active;
    if (active) {
      ud.shieldDome.rotation.y += dt * 0.45;
      const hitBoost = e.flash > 0 ? Math.min(1, e.flash / 4) : 0;
      const sm = ud.shieldDome.userData?.shaderMat;
      if (sm) {
        sm.uniforms.uTime.value = ren.animTime;
        sm.uniforms.uHit.value = hitBoost;
      }
      ud.shieldDome.scale.setScalar(1 + hitBoost * 0.045);
    }
  }
  // 天启重坦聚变冲锋火焰护盾
  if (ud.overdriveFx) {
    const active = (e.juggernaut || 0) > 0;
    ud.overdriveFx.visible = active;
    if (active) {
      const pulse = 0.88 + Math.sin(ren.animTime * 36 + e.id) * 0.26;
      ud.overdriveFx.children.forEach((c, i) => {
        if (i < 2) c.scale.set(1, pulse, 1);
        else c.rotation.z = ren.animTime * 4.5;
      });
      if (dt > 0 && (rec.jugT = (rec.jugT ?? 0) - dt) <= 0) {
        rec.jugT = 0.045;
        ren.particles.spawn({
          x: e.x - Math.cos(e.dir) * 0.85 + (Math.random() - 0.5) * 0.5, y: 0.35, z: e.y - Math.sin(e.dir) * 0.85 + (Math.random() - 0.5) * 0.5,
          vx: -Math.cos(e.dir) * 2.2 + (Math.random() - 0.5) * 0.9, vy: 0.8 + Math.random() * 0.9, vz: -Math.sin(e.dir) * 2.2 + (Math.random() - 0.5) * 0.9,
          life: 0.3, size: 0.22, sizeEnd: 0.03, col0: 0xffe484, col1: 0xff3b18, alpha: 0.95,
        });
      }
    }
  }
  // 空天航母 6 架 3D 拦截无人机实时立体盘旋
  if (ud.orbitDrones) {
    const combat = e.targetId != null;
    const spd = combat ? 2.85 : 1.42;
    for (const d of ud.orbitDrones) {
      const ang = ren.animTime * spd + d.userData.phase;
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
  // 磁暴线圈常驻电弧跳动（离线/断电/瘫痪时停弧，贴合 groundY 高地）
  if (e.kind === 'building' && e.type === 'tesla' && !bldOffline && dt > 0 && (rec.teslaArcT = (rec.teslaArcT ?? 0.6) - dt) <= 0) {
    rec.teslaArcT = 0.85 + Math.random() * 0.85;
    ren.spawnStunArc(e.x, e.y, groundY + 1.04);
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
  // L2 统一驱动单位架设锚定环、超频六角环与英雄大招纹章（受同屏预算管辖）
  syncUnitTacticalRings(ren, rec, e, dt, groundY, entitySpecs);

  // 动画部件
  if (ud.rotors) for (const r of ud.rotors) {
    const axis = r.userData?.spinAxis || 'y';
    r.rotation[axis] += dt * (axis === 'z' ? 6 : 34);
  }
  if (ud.spin && !bldOffline) ud.spin.obj.rotation.y += dt * ud.spin.speed;
  if (rec.radarSweep) rec.radarSweep.visible = !bldOffline;
  if (ud.pumpArm) {
    ud.pumpArm.rotation.z = e.side !== 'neutral' ? (-0.12 + Math.sin(ren.animTime * 2.8 + e.id) * 0.24) : -0.18;
  }
  if (dt > 0 && e.kind === 'building' && e.side !== 'neutral' && !bldOffline) {
    if (e.type === 'derrick' && (rec.flareT = (rec.flareT ?? 0) - dt) <= 0) {
      rec.flareT = 0.24 + Math.random() * 0.14;
      ren.particles?.spawn?.({
        layer: 'fire', x: e.x + 0.28, y: groundY + 1.88, z: e.y - 0.18,
        vx: (Math.random() - 0.5) * 0.25, vy: 0.95 + Math.random() * 0.55, vz: (Math.random() - 0.5) * 0.25,
        life: 0.34, size: 0.16, sizeEnd: 0.30, col0: 0xfff5b0, col1: 0xff6218, alpha: 0.88, drag: 1.5,
      });
    } else if (e.type === 'uplink' && (rec.uplinkT = (rec.uplinkT ?? 0) - dt) <= 0) {
      rec.uplinkT = 0.34 + Math.random() * 0.18;
      ren.particles?.spawn?.({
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
    const p = 0.5 + 0.5 * Math.sin(ren.animTime * (isNeut ? 2.2 : 3.4) + e.id);
    rec.ctrlRing.material.opacity = isNeut ? (0.24 + p * 0.18) : (0.46 + p * 0.26);
    rec.ctrlRing.scale.setScalar(0.98 + p * 0.045);
  }
  if (ud.prism) ud.prism.rotation.y += dt * 2;
  if (e.cooldown !== undefined && !rec.batch) {
    const glowObj = ud.prism || ud.orb;
    const glowMesh = glowObj?.material ? glowObj : glowObj?.children?.find?.(c => c.material && c.material.emissiveIntensity !== undefined);
    if (glowMesh?.material) {
      const base = (glowMesh.userData.baseI ??= glowMesh.material.emissiveIntensity);
      const wdef = e.weapon ? WEAPONS[e.weapon] : null;
      const justFired = !!wdef && e.cooldown > wdef.cooldown - 6;
      const charge = 1 - Math.min(1, e.cooldown / 18);
      glowMesh.material.emissiveIntensity = base * (justFired ? 2.6 : 1.1 + charge * 1.4);
      if (ud.orb) glowMesh.scale.setScalar(1 + (justFired ? 0.3 : charge * 0.16));
    }
  }
  if (ud.oreFill) {
    const oreSt = computeHarvesterOreFillState(e.load || 0, ECON.loadAmount);
    const lerpK = Math.min(1, dt * 8 || 0.25);
    const ox = ud.oreFill.scale.x + (oreSt.scale - ud.oreFill.scale.x) * lerpK;
    const oy = ud.oreFill.scale.y + (oreSt.scaleY - ud.oreFill.scale.y) * lerpK;
    ud.oreFill.scale.set(ox, oy, ox);
    ud.oreFill.visible = ox > 0.02;
    const oMat = ud.oreFill.material;
    if (oMat && 'emissiveIntensity' in oMat) {
      oMat.emissiveIntensity = oreSt.rich
        ? (oreSt.emissive + Math.sin(ren.animTime * 6.2 + e.id) * 0.38)
        : oreSt.emissive;
    }
    if (dt > 0 && oreSt.rich && (rec.oreGlintT = (rec.oreGlintT ?? 0) - dt) <= 0) {
      rec.oreGlintT = 0.38 + Math.random() * 0.22;
      ren.particles?.spawn?.({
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
  // 载具炮塔独立瞄准跟踪 + 待机警戒扫视
  if (ud.turret && e.kind === 'unit' && !UNITS[e.type]?.inf) {
    let wantRel = 0;
    const tgt = e.targetId != null ? w.entities.get(e.targetId) : null;
    if (tgt && !tgt.dead) {
      const aimWorld = Math.atan2(tgt.y - e.y, tgt.x - e.x);
      wantRel = ((aimWorld - e.dir + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    } else if (!e.path) {
      const sc = ren.animTime * 0.30 + e.id * 1.73;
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
  // 基地工业呼吸感：发电厂/精炼厂/核电站/战车工厂冷却水汽
  if (e.kind === 'building' && dt > 0 && e.hp > e.maxHp * 0.35 && (e.type === 'power' || e.type === 'npower' || e.type === 'refinery' || e.type === 'factory')) {
    if ((rec.steamT = (rec.steamT ?? Math.random() * 0.65) - dt) <= 0) {
      rec.steamT = (e.type === 'npower' ? 0.34 : 0.52) + Math.random() * 0.28;
      const wv = ren.scenic?.getWind?.(ren.animTime) || { x: 0.45, z: 0.14 };
      ren.particles?.spawn?.({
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
  // 建筑 0.8s 机械液压展开 + 全息脚手架激光扫描焊弧演出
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
    const bGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
    ren.constructRigs?.syncBuilding(e, bGy, {
      isBlue: w.sides?.[e.side]?.faction !== 'enemy',
      animDt: ren.animDt,
      particles: ren.particles,
    });
  }
  // 建筑炮塔瞄准 + 待机缓慢警戒巡弋
  if (ud.turret && e.kind === 'building' && e.weapon && e.dir !== undefined) {
    const hasTgt = e.targetId != null && w.entities.get(e.targetId) && !w.entities.get(e.targetId).dead;
    const idleSweep = (hasTgt || bldOffline) ? 0 : Math.tanh(Math.sin(ren.animTime * 0.28 + e.id * 2.1) * 1.9) * 0.55;
    ud.turret.rotation.y = -(e.dir + idleSweep);
  }
  // 移动扬尘 / 气垫船水雾
  if (e.kind === 'unit' && !UNITS[e.type]?.fly && e.path && (rec.dustT -= dt) <= 0) {
    if (onWater) {
      rec.dustT = 0.06 + Math.random() * 0.05;
      for (const sideS of [-0.45, 0.45]) {
        const perp = e.dir + Math.PI / 2;
        const wx = e.x - Math.cos(e.dir) * 0.68 + Math.cos(perp) * sideS;
        const wz = e.y - Math.sin(e.dir) * 0.68 + Math.sin(perp) * sideS;
        ren.particles.spawn({
          layer: 'smoke', x: wx, y: 0.12, z: wz,
          vx: -Math.cos(e.dir) * 0.8 + (Math.random() - 0.5) * 0.5, vy: 0.65 + Math.random() * 0.5, vz: -Math.sin(e.dir) * 0.8 + (Math.random() - 0.5) * 0.5,
          life: 0.42, size: 0.24, sizeEnd: 0.55, col0: 0xe6fbff, col1: 0x62ccf0, alpha: 0.62, grav: -1.8,
        });
      }
    } else {
      rec.dustT = 0.12 + Math.random() * 0.1;
      ren.particles.dust(e.x - Math.cos(e.dir) * 0.4, e.y - Math.sin(e.dir) * 0.4);
    }
  }
  // 飞行单位引擎尾迹
  if (e.kind === 'unit' && UNITS[e.type]?.fly && e.path && (rec.exhaustT = (rec.exhaustT ?? 0) - dt) <= 0) {
    rec.exhaustT = e.type === 'kirov' ? 0.15 : 0.3;
    ren.particles.spawn({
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
      const p = rec.group.localToWorld(_tmpStackPos.set(s.x, s.y, s.z));
      ren.particles.chimney(p.x, p.y, p.z);
    }
  }
  // 建筑战损分级（V216: 统一贴合高地 groundY）：66% 细烟 / 45% 浓烟 / 25% 火舌
  if (e.kind === 'building' && e.hp < e.maxHp * 0.66 && (rec.dmgSmokeT ??= 0) <= 0) {
    rec.dmgSmokeT = 0.2 + Math.random() * 0.2;
    const hpR = e.hp / e.maxHp;
    const heavy = hpR < 0.45;
    ren.particles.spawn({
      layer: 'smoke', x: e.x + (Math.random() - 0.5) * e.w * 0.6, y: groundY + rec.topY * 0.8, z: e.y + (Math.random() - 0.5) * e.h * 0.6,
      vy: heavy ? 0.85 : 0.55, life: 1.0 + Math.random() * 0.3, size: 0.2, sizeEnd: heavy ? 0.85 : 0.55,
      col0: heavy ? 0x3c3a38 : 0x6f6b66, col1: 0x151312, alpha: heavy ? 0.42 : 0.25, grav: -0.4,
    });
    if (hpR < 0.45 && Math.random() < 0.6) {
      const sx = e.x + (Math.random() - 0.5) * e.w * 0.5, sz = e.y + (Math.random() - 0.5) * e.h * 0.5;
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        ren.particles.spawn({
          layer: 'spark', x: sx, y: groundY + 0.55, z: sz,
          vx: Math.cos(a) * (1.4 + Math.random() * 2.2), vy: 1.6 + Math.random() * 2.0, vz: Math.sin(a) * (1.4 + Math.random() * 2.2),
          life: 0.36 + Math.random() * 0.2, size: 0.14, sizeEnd: 0.02, col0: 0xfff0b0, col1: 0xff6214, alpha: 0.96, grav: -9.5, bounce: true,
        });
      }
    }
    if (hpR < 0.25) {
      ren.particles.spawn({
        x: e.x + (Math.random() - 0.5) * e.w * 0.5, y: groundY + 0.35, z: e.y + (Math.random() - 0.5) * e.h * 0.5,
        vx: (Math.random() - 0.5) * 0.3, vy: 1.0 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.3,
        life: 0.26 + Math.random() * 0.14, size: 0.15, sizeEnd: 0.34, col0: 0xffa848, col1: 0xff3300, alpha: 0.86, grav: 0.5,
      });
    }
  }
  if (rec.dmgSmokeT !== undefined) rec.dmgSmokeT -= dt;

  // 重伤载具拖黑烟与电路打火（V216: 贴合高地 groundY）
  if (e.kind === 'unit' && !UNITS[e.type]?.inf && !UNITS[e.type]?.fly && e.hp < e.maxHp * 0.40 && (rec.unitSmokeT ??= 0) <= 0) {
    rec.unitSmokeT = 0.16 + Math.random() * 0.14;
    ren.particles.spawn({
      layer: 'smoke', x: e.x, y: groundY + 0.45, z: e.y, vx: (Math.random() - 0.5) * 0.2, vy: 0.72 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.2,
      life: 0.85 + Math.random() * 0.4, size: 0.18, sizeEnd: 0.62, col0: 0x3a3733, col1: 0x191715, alpha: 0.42, grav: -0.3,
    });
    if (Math.random() < 0.55) {
      const a = Math.random() * Math.PI * 2;
      ren.particles.spawn({
        layer: 'spark', x: e.x, y: groundY + 0.42, z: e.y,
        vx: Math.cos(a) * 1.8, vy: 1.8 + Math.random() * 1.4, vz: Math.sin(a) * 1.8,
        life: 0.34, size: 0.12, sizeEnd: 0.02, col0: 0xfff0b0, col1: 0xff5a12, alpha: 0.96, grav: -9.5, bounce: true,
      });
    }
  }
  if (rec.unitSmokeT !== undefined) rec.unitSmokeT -= dt;

  syncEntityIronCurtain(ren, rec, e, dt, gy, ud);
}

export function syncEntitySelectionAndStack(ren, w, e, rec, ud, dt, groundY, now, selHasGarrisonInf) {
  const sel = ren.game.selection.has(e.id);
  syncEntityHud(ren, rec, e, w, sel, dt, groundY, ud);

  if (sel && e.side === w.localSide) {
    if (!rec.ring) {
      const ring = ren.reticleTex
        ? new THREE.Mesh(
            new THREE.PlaneGeometry(2.12, 2.12),
            new THREE.MeshBasicMaterial({ map: ren.reticleTex, color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
          )
        : new THREE.Mesh(
            new THREE.RingGeometry(ud.airframe ? 0.965 : 0.89, 1, 64),
            new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
          );
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 6;
      rec.ring = ring;
      ren.scene.add(ring);
    }
    const isMobRead = !!(ren._mobileOptimized || (ren.vh > 0 && ren.vh < 460));
    const pulse = 1 + Math.sin(now / 180 + e.id) * 0.04;
    const rx = rec.group.position.x, rz = rec.group.position.z;
    rec.ring.scale.setScalar(rec.r * pulse * (isMobRead ? 1.18 : 1));
    rec.ring.position.set(rx, groundY + 0.06, rz);
    if (ren.reticleTex) rec.ring.rotation.z = ren.animTime * 0.45 + e.id;
    rec.ring.material.opacity = (isMobRead ? 0.90 : 0.82) + Math.sin(now / 180 + e.id) * (isMobRead ? 0.10 : 0.16);
    rec.ring.visible = true;
  } else if (rec.ring) {
    rec.ring.visible = false;
  }

  // P0-A: 重甲正面/侧背弱点扇区：仅在「小队精操 (<=6 选中)」或「鼠标悬停任意重甲（含可见敌军重坦！）」时显示，
  // 既根治 30 辆坦克框选地面光圈汤，又把 ×1.45 侧背暴击弱点直接亮在敌方重坦屁股上
  const isHeavyCombatVeh = e.kind === 'unit' && UNITS[e.type]?.armor === 'heavy' && !UNITS[e.type]?.fly
    && e.type !== 'harvester' && e.type !== 'mcv';
  const hoveredArmor = ren.game?.hoverId === e.id;
  const selSize = ren.game?.selection?.size ?? 1;
  const showArmorArc = isHeavyCombatVeh && (hoveredArmor || (sel && selSize <= 6));
  if (showArmorArc) {
    const rx = rec.group.position.x, rz = rec.group.position.z;
    const isFoe = w.hostile(w.localSide, e.side);
    if (!rec.armorArc) {
      const ag = new THREE.Group();
      const rIn = rec.r * 1.08, rOut = rec.r * 1.24;
      const frontMat = new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.80, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const frontArc = new THREE.Mesh(
        new THREE.RingGeometry(rIn, rOut, 24, 1, -1.13, 2.26),
        frontMat,
      );
      frontArc.rotation.x = -Math.PI / 2;
      frontArc.renderOrder = 7;
      const noseShape = new THREE.Shape();
      noseShape.moveTo(rOut + 0.24, 0);
      noseShape.lineTo(rOut - 0.02, 0.14);
      noseShape.lineTo(rOut - 0.02, -0.14);
      noseShape.closePath();
      const noseMat = new THREE.MeshBasicMaterial({ color: 0x9cfaff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const nose = new THREE.Mesh(new THREE.ShapeGeometry(noseShape), noseMat);
      nose.rotation.x = -Math.PI / 2;
      nose.renderOrder = 7;
      const rearMat = new THREE.MeshBasicMaterial({ color: 0xff6b38, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const rearArc = new THREE.Mesh(
        new THREE.RingGeometry(rIn + 0.01, rOut - 0.02, 18, 1, Math.PI - 0.92, 1.84),
        rearMat,
      );
      rearArc.rotation.x = -Math.PI / 2;
      rearArc.renderOrder = 7;
      ag.add(frontArc, nose, rearArc);
      ag.userData = { frontMat, noseMat, rearMat };
      rec.armorArc = ag;
      ren.scene.add(ag);
    }
    const au = rec.armorArc.userData;
    if (au) {
      au.frontMat.color.setHex(isFoe ? 0xffb85c : 0x5ef6ff);
      au.frontMat.opacity = isFoe ? 0.56 : 0.78;
      au.noseMat.color.setHex(isFoe ? 0xffd27a : 0x9cfaff);
      au.rearMat.color.setHex(isFoe ? 0xff4526 : 0xff6b38);
      au.rearMat.opacity = isFoe ? (0.76 + 0.18 * Math.sin(ren.animTime * 9)) : 0.56;
    }
    rec.armorArc.position.set(rx, groundY + 0.068, rz);
    rec.armorArc.rotation.y = -(rec.visDir ?? e.dir);
    rec.armorArc.visible = true;
  } else if (rec.armorArc) {
    rec.armorArc.visible = false;
  }

  // 阵营史诗特种英雄脚下光环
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
      ren.scene.add(ag);
    }
    rec.auraRing.visible = true;
    rec.auraRing.position.set(rec.group.position.x, groundY + 0.055, rec.group.position.z);
    rec.auraRing.rotation.y = ren.animTime * (e.type === 'volkov' ? -0.45 : 0.45);
    const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 3.8);
    rec.auraRing.userData.outer.material.opacity = sel ? (0.28 + pulse * 0.12) : (0.13 + pulse * 0.06);
    rec.auraRing.userData.inner.material.opacity = 0.50 + pulse * 0.24;
  }

  // 城市堡垒驻军槽位点 / 气垫登陆艇载员槽位点
  const occCap = e.kind === 'building' ? (BUILDINGS[e.type]?.garrisonCap || 0) : (UNITS[e.type]?.transportCap || 0);
  const occVal = e.kind === 'building' ? (e.garrison?.length || 0) : cargoUsed(e);
  const hintBunker = e.kind === 'building' && occCap > 0 && selHasGarrisonInf && (e.side === 'neutral' || e.side === w.localSide);
  if (occCap > 0 && (occVal > 0 || sel || hintBunker)) {
    if (!rec.occPips) {
      const cv = document.createElement('canvas');
      cv.width = 96; cv.height = 18;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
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

  // V201: 统一 3D 头顶 Sprite 俯视角投影补偿（invCosPitch）垂直堆叠光标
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
    const bob = Math.sin(ren.animTime * 6 + e.id) * 0.05;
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
