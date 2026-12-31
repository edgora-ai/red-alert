// Red Alert L4 3D Entity Lifecycle, Mesh Sync, GLB Upgrades, Build VFX & Damage Flash
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T, UNITS, ECON } from '../config.js';
import { forEachInRadius } from '../sim/spatial.js';
import { visibleToPlayer, isMirageDisguisedTree } from '../sim/visibility.js';
import { EXHAUST_PROFILE, trackStyleForTile, pickUnitBark } from './livingWorld.js';
import { animateFalcon } from './falcon.js';
import { PAINT_HEX } from '../sim/roster.js';
import { isEn } from '../i18n/i18n.js';
import { computeBattleDamageTrailSpec, resolveUnitStanceBadge, DOWNWASH_AIRCRAFT, computeAircraftDownwashSpec } from '../data/indicatorSpecs.js';
import { ensureGeoPool, evaluateFrameIndicators, hideEntityOverlays, syncEntityGroundIndicators } from './entityIndicators.js';
import { syncEntityEquipmentAndParticles, syncEntitySelectionAndStack } from './entityAnimation.js';
import { UNIT_FLY_Y as FLY_Y, TRACKED_UNIT_TYPES as TRACKED } from "../data/entityTraits.js";
import {
  createEntityRecord,
  flushHeadlightBatch,
  syncBuildingProdBar,
  syncEntityStealthOverlay,
  syncEntityFocusTargetLock,
  syncEntityCrippleOverlay,
} from './entityLifecycle.js';
export {
  upgradeLoadedGlbEntities,
  disposeHeadlightBatch,
  disposeModel,
  createBuildFx,
  disposeBuildFx,
  disposeEntity,
  flashEntity,
} from './entityLifecycle.js';

const _tmpJetPos = new THREE.Vector3();

export function syncEntities(ren) {
  const w = ren.world;
  const now = performance.now();
  ren.unitBatches.setCamera(ren.cam3);
  // L2 同屏 3D 战术指示器预算解算（防大军团战“圣诞树效应”，选中单位与致命陷阱必显）
  const indicatorFrame = evaluateFrameIndicators(ren, w);
  ren._lastIndicatorBudget = { active: indicatorFrame.totalActive, approved: indicatorFrame.totalApproved };
  // PR #43 收集当前选中友军明确集火的敌方目标 ID + V60 检查是否选中可进驻堡垒的步兵（用于空堡垒 0/6 槽位视觉提示）
  const focusTargets = new Set();
  let selHasGarrisonInf = false;
  if (!w.observing && ren.game?.selection?.size) {
    for (const sid of ren.game.selection) {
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
  const headlightRecs = [];
  for (const e of w.entities.values()) {
    let rec = ren.meshMap.get(e.id);
    if (rec && rec.side !== e.side) {
      ren.disposeEntity(rec);
      ren.meshMap.delete(e.id);
      rec = null;
    }
    const mirageDecoy = isMirageDisguisedTree(w, e);
    const inView = e.kind === 'unit'
      ? ren.unitBatches.inView(e)
      : ren.unitBatches.inFrustumSphere(e.x, 1, e.y, Math.max(e.w || 2, e.h || 2) * 1.5 + 5);
    if ((!visibleToPlayer(w, e) && !mirageDecoy) || !inView) {
      if (rec) {
        rec.group.visible = false;
        hideEntityOverlays(rec);
        if (rec.buildFx?.group) rec.buildFx.group.visible = false;
        const rig = ren.constructRigs?.rigs?.get?.(e.id);
        if (rig) rig.visible = false;
        if (rec.statusBadge) rec.statusBadge.visible = false;
        rec.health = rec.hitTime = rec.shownChip = rec.visX = undefined;
      }
      continue;
    }
    if (!rec) {
      rec = createEntityRecord(ren, w, e, now);
    }
    if (mirageDecoy) {
      const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
      const mud = rec.group.userData;
      rec.group.visible = true;
      rec.visX = e.x; rec.visY = e.y; rec.visDir = e.dir;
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
    const dt = ren.animDt;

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
          const ang = ren.animTime * 9 + e.id;
          const rx = Math.cos(ang) * e.w * 0.46, rz = Math.sin(ang) * e.h * 0.46;
          ren.particles?.spawn?.({
            x: e.x + rx, y: scanY, z: e.y + rz,
            vx: rx * 1.1, vy: 1.2 + Math.random() * 0.8, vz: rz * 1.1,
            life: 0.24, size: 0.11, sizeEnd: 0.02,
            col0: 0xffffff, col1: PAINT_HEX[rec.paint] ?? 0x47f4ff, alpha: 0.95, grav: -4.2,
          });
        }
      }
      if (rec.buildProg >= 1) {
        ren.disposeBuildFx(rec);
        rec.buildProg = undefined;
      }
    }
    let vx = e.x, vy = e.y, vDir = e.dir;
    if (e.kind === 'unit') {
      if (rec.visX === undefined || dt <= 0 || Math.hypot(e.x - rec.visX, e.y - rec.visY) > 2.4) {
        rec.visX = e.x; rec.visY = e.y; rec.visDir = e.dir;
      } else {
        const kPos = 1 - Math.exp(-dt * 18);
        rec.visX += (e.x - rec.visX) * kPos;
        rec.visY += (e.y - rec.visY) * kPos;
        rec.visDir += Math.atan2(Math.sin(e.dir - rec.visDir), Math.cos(e.dir - rec.visDir)) * (1 - Math.exp(-dt * 16));
      }
      vx = rec.visX; vy = rec.visY; vDir = rec.visDir;
    }
    const groundY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(vx, vy)) : 0;
    const onWater = e.kind === 'unit' && UNITS[e.type]?.amphibious && w.tileAt(Math.floor(e.x), Math.floor(e.y)) === T.WATER;
    const hoverLift = onWater ? (0.09 + Math.sin(ren.animTime * 4.8 + e.id) * 0.04) : (e.type === 'hovercraft' ? 0.04 : 0);
    const gy = FLY_Y[e.type] ? rec.baseY + groundY * 0.4 + Math.sin(ren.animTime * 2.1 + e.id) * 0.09 : rec.baseY + groundY + hoverLift + buildOffsetY;
    rec.group.position.set(vx, gy, vy);
    const isInfUnit = e.kind === 'unit' && !!UNITS[e.type]?.inf;
    if (e.kind === 'unit') {
      rec.group.rotation.order = 'YXZ';
      // V48 步兵受火力压制时实体伏低隐蔽（视觉可见贴地蹲伏）；待命步兵缓慢呼吸警戒张望
      if (isInfUnit && e.suppressed > 0) {
        rec.group.rotation.y = -vDir;
        rec.group.scale.y = 0.72 + Math.sin(ren.animTime * 22 + e.id) * 0.015;
      } else if (isInfUnit && !e.path && e.targetId == null) {
        const wCycle = ren.animTime * 0.42 + e.id * 1.91;
        const glance = Math.tanh(Math.sin(wCycle) * 2.1) * 0.24;
        rec.group.rotation.y = -vDir + glance;
        rec.group.scale.y = 1 + Math.sin(ren.animTime * 2.7 + e.id) * 0.018;
      } else {
        rec.group.rotation.y = -vDir;
        if (isInfUnit && rec.group.scale.y !== 1) rec.group.scale.y = 1;
      }
    }
    if (ud.airframe) {
      animateFalcon(rec.group, ren.animTime, !!e.path, !!e.field);
      if (dt && e.path && (rec.jetTimer = (rec.jetTimer || 0) - dt) <= 0) {
        rec.jetTimer = .044;
        for (const z of [-.47, .47]) {
          const p = ud.airframe.body.localToWorld(_tmpJetPos.set(-1.3, .15, z));
          ren.particles.spawn({ x: p.x, y: p.y, z: p.z, life: .28, size: .23, sizeEnd: .04,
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
      rec.walk = (rec.walk ?? Math.random() * 6) + (moving ? dt * (e.type === 'titan' ? 5.2 : 11) : 0);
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
      if (ren.terrainField && !onWater) {
        const cs = Math.cos(e.dir), sn = Math.sin(e.dir);
        const hF = Math.max(0, ren.terrainField.heightAt(e.x + cs * 0.55, e.y + sn * 0.55));
        const hB = Math.max(0, ren.terrainField.heightAt(e.x - cs * 0.55, e.y - sn * 0.55));
        const hL = Math.max(0, ren.terrainField.heightAt(e.x - sn * 0.45, e.y + cs * 0.45));
        const hR = Math.max(0, ren.terrainField.heightAt(e.x + sn * 0.45, e.y - cs * 0.45));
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
        const t = ren.animTime;
        rec.group.rotation.z = sp + susp + dmgPitch + Math.sin(t * 9 + e.id) * 0.020 + kick * 0.085;
        rec.group.rotation.x = sr + tRoll + dmgRoll + Math.cos(t * 7.3 + e.id * 2) * 0.014;
        if (dt > 0 && TRACKED.has(e.type)) {
          if (rec.lastTrackX === undefined) { rec.lastTrackX = e.x; rec.lastTrackY = e.y; rec.lastTrackDir = e.dir; }
          else if (Math.hypot(e.x - rec.lastTrackX, e.y - rec.lastTrackY) >= 0.48) {
            const dDir = Math.abs(Math.atan2(Math.sin(e.dir - (rec.lastTrackDir ?? e.dir)), Math.cos(e.dir - (rec.lastTrackDir ?? e.dir))));
            rec.lastTrackX = e.x; rec.lastTrackY = e.y; rec.lastTrackDir = e.dir;
            const wide = e.type === 'apoc' || e.type === 'mcv' || e.type === 'harvester';
            const sharpTurn = dDir > 0.34;
            ren.stampTrack(e.x - Math.cos(e.dir) * 0.28, e.y - Math.sin(e.dir) * 0.28, e.dir, wide ? 1.18 : 0.88, { sharp: sharpTurn });
            // 急转抛泥/溅雪碎屑
            if (sharpTurn) {
              const tile = w.tileAt(Math.floor(e.x), Math.floor(e.y));
              const st = trackStyleForTile(tile, w.mapType, ren.scenic?.weather);
              for (let k = 0; k < 3; k++) {
                const sa = e.dir + Math.PI + (Math.random() - 0.5) * 1.1;
                ren.particles?.spawn?.({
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
        const rumble = Math.sin(ren.animTime * 24 + e.id * 1.7) * 0.004;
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
      const sway = Math.sin(ren.animTime * (heavyAir ? 1.5 : 2.6) + e.id) * (heavyAir ? 0.018 : 0.032);
      rec.group.rotation.x = (rec._airBank || 0) + sway;
      rec.group.rotation.z = (rec._airPitch || 0) + Math.cos(ren.animTime * 1.9 + e.id) * 0.014;
    }
    // PR #27 泰坦重型机甲大步压地脚印与震尘
    if (e.type === 'titan' && e.path && dt > 0) {
      if (rec.lastStepX === undefined) { rec.lastStepX = e.x; rec.lastStepY = e.y; }
      else if (Math.hypot(e.x - rec.lastStepX, e.y - rec.lastStepY) >= 0.88) {
        rec.lastStepX = e.x; rec.lastStepY = e.y;
        ren.stampTrack(e.x, e.y, e.dir, 0.78, { mech: true });
        ren.particles?.dust?.(e.x, e.y);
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
          ren.particles?.spawn?.({
            layer: 'smoke',
            x: exX + (Math.random() - 0.5) * 0.16, y: exY, z: exZ + (Math.random() - 0.5) * 0.16,
            vx: -Math.cos(e.dir) * (0.9 + p * 0.35), vy: 0.72 + Math.random() * 0.35, vz: -Math.sin(e.dir) * (0.9 + p * 0.35),
            life: 0.72, size: ex.heavy ? 0.24 : 0.18, sizeEnd: ex.heavy ? 0.72 : 0.52,
            col0: 0x3b3835, col1: 0x1a1816, alpha: 0.52,
          });
        }
        ren.particles?.spawn?.({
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
          const wv = ren.scenic?.getWind?.(ren.animTime) || { x: 0.45, z: 0.14 };
          ren.particles?.spawn?.({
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
              ren.particles?.spawn?.({
                layer: 'spark', x: exX, y: exY + 0.05, z: exZ,
                vx: (Math.random() - 0.5) * 1.1, vy: 1.2 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.1,
                life: 0.28, size: 0.10, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5a18, alpha: 0.92, grav: -5.5,
              });
            }
            if (isMoving && Math.random() < 0.32) {
              ren.stampTrack(exX, exZ, e.dir, 0.52, { oil: true });
            }
          }
        } else if (ex.kind === 'ion') {
          ren.particles?.spawn?.({
            layer: 'add', x: exX, y: exY, z: exZ,
            vx: -Math.cos(e.dir) * 0.25, vy: 0.35 + Math.random() * 0.2, vz: -Math.sin(e.dir) * 0.25,
            life: 0.48, size: 0.12, sizeEnd: 0.28, col0: 0x9efaff, col1: 0x3298d8, alpha: isMoving ? 0.42 : 0.24,
          });
        } else if (ex.kind === 'tesla') {
          ren.particles?.spawn?.({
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
          ren.particles?.spawn?.({
            layer: 'smoke', x: px, y: gy + airLift, z: pz,
            vx: -Math.cos(e.dir || 0) * 0.95 + (Math.random() - 0.5) * 0.45,
            vy: 0.55 + Math.random() * 0.35,
            vz: -Math.sin(e.dir || 0) * 0.95 + (Math.random() - 0.5) * 0.45,
            life: 1.15, size: dmgTrail.smokeSize, sizeEnd: dmgTrail.smokeSize * 2.4,
            col0: 0x302924, col1: 0x100e0c, alpha: dmgTrail.critical ? 0.84 : 0.62,
          });
          if (Math.random() < dmgTrail.flameChance) {
            ren.particles?.spawn?.({
              layer: 'add', x: px, y: gy + airLift - 0.08, z: pz,
              vx: -Math.cos(e.dir || 0) * 0.45, vy: 0.68 + Math.random() * 0.45, vz: -Math.sin(e.dir || 0) * 0.45,
              life: 0.42, size: dmgTrail.flameSize, sizeEnd: 0.08,
              col0: 0xfff4a8, col1: 0xff3c0c, alpha: 0.98,
            });
            ren.particles?.spawn?.({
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
        ren.particles?.spawn?.({
          layer: 'smoke', x: rx, y: ry + 0.18, z: rz,
          vx: (Math.random() - 0.5) * 0.35, vy: 1.25 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.35,
          life: 1.30, size: dmgTrail.smokeSize, sizeEnd: dmgTrail.smokeSize * 2.5,
          col0: 0x2e2620, col1: 0x0e0c0a, alpha: dmgTrail.critical ? 0.80 : 0.58,
        });
        if (Math.random() < dmgTrail.flameChance) {
          ren.particles?.spawn?.({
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
      ren.waterRipples?.spawn?.(e.x, e.y, 0.55, e.path ? 2.35 : 1.55, 1.35, e.path ? 0.54 : 0.30);
      if (e.path && e.type === 'hovercraft') {
        const bx = e.x - Math.cos(e.dir) * 0.72, bz = e.y - Math.sin(e.dir) * 0.72;
        const sx = -Math.sin(e.dir), sz = Math.cos(e.dir);
        for (const sideS of [-0.35, 0.35]) {
          ren.particles?.spawn?.({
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
          ren.particles?.spawn?.({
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
        const canBark = (ren.animTime - (ren._lastBarkT ?? -99)) >= 7.0;
        if (canBark && hpR < 0.28 && !rec._barkedLow && e.hp > 0) {
          rec._barkedLow = true;
          ren._lastBarkT = ren.animTime;
          const bk = pickUnitBark('lowHp', e.id, isEn());
          if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.3, ttl: 62, max: 62 });
        } else if (canBark && rec._wasLowHp && hpR >= 0.98 && !rec._barkedRepaired) {
          rec._barkedRepaired = true;
          ren._lastBarkT = ren.animTime;
          const bk = pickUnitBark('repaired', e.id, isEn());
          if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.3, ttl: 62, max: 62 });
        } else if (canBark && onWater && e.type === 'hovercraft' && !rec._barkedWater) {
          rec._barkedWater = true;
          ren._lastBarkT = ren.animTime;
          const bk = pickUnitBark('waterSkim', e.id, isEn());
          if (bk) w.fx.push({ type: 'text', text: bk.text, color: bk.color, x: e.x, y: e.y - 1.5, ttl: 62, max: 62 });
        }
      }
      rec.prevHp = e.hp;
    }
    if (e.type === 'refinery' && dt > 0 && (rec.smeltT = (rec.smeltT ?? 0) - dt) <= 0) {
      let unloading = false;
      forEachInRadius(w, e.x, e.y, 4.0, u => {
        if (unloading || u.kind !== 'unit' || u.side !== e.side || u.type !== 'harvester') return;
        if ((u.harvest?.state === 'toRefinery' || u.harvest?.state === 'unload') && Math.hypot(u.x - e.x, u.y - e.y) < 3.6) {
          unloading = true;
        }
      });
      rec.smeltT = unloading ? 0.16 : 0.35;
      if (unloading) {
        ren.particles?.spawn?.({
          layer: 'smoke', x: e.x - 0.4, y: gy + 1.15, z: e.y - 0.3,
          vx: 0.25, vy: 1.35, vz: 0.15, life: 0.95, size: 0.28, sizeEnd: 0.92, col0: 0xf4f8fc, col1: 0x9cb4c8, alpha: 0.42,
        });
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          ren.particles?.spawn?.({
            layer: 'spark', x: e.x + 0.35, y: gy + 0.65, z: e.y + 0.25,
            vx: Math.cos(a) * 1.4, vy: 1.8 + Math.random() * 1.2, vz: Math.sin(a) * 1.4,
            life: 0.42, size: 0.13, sizeEnd: 0.02, col0: 0xfff4b0, col1: 0xffa624, alpha: 0.95, grav: -6.5,
          });
        }
      }
    }
    // PR #34 采矿车后斗动态金晶满载堆（共享 geoPool 零泄漏几何 + 随载矿量 0→100% 隆起发光）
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
          const oreGeos = ensureGeoPool(ren).getOrCreate('harvOrePile', () => ({
            main: new THREE.DodecahedronGeometry(0.24, 0),
            side1: new THREE.OctahedronGeometry(0.16, 0),
            side2: new THREE.OctahedronGeometry(0.15, 0),
          }));
          const m1 = new THREE.Mesh(oreGeos.main, oreMat);
          m1.scale.set(1.35, 0.72, 1.05);
          const m2 = new THREE.Mesh(oreGeos.side1, oreMat);
          m2.position.set(0.14, 0.06, 0.09);
          const m3 = new THREE.Mesh(oreGeos.side2, oreMat);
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
              map: ren.ensureHitGlowTex(), color: 0xffd258, transparent: true, opacity: 0.44,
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
        const p = 0.5 + 0.5 * Math.sin(ren.animTime * 15 + e.id * 2.1);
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
            ren.particles?.spawn?.({
              layer: 'spark', x: mx, y: 0.22, z: mz,
              vx: Math.cos(a) * (1.2 + Math.random() * 1.6), vy: 1.4 + Math.random() * 1.4, vz: Math.sin(a) * (1.2 + Math.random() * 1.6),
              life: 0.34, size: 0.14, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xffb830, alpha: 0.95, grav: -7.5, bounce: true,
            });
          }
          ren.particles?.spawn?.({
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
      const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * (fusing ? 28 : 5.2) + e.id * 1.7);
      ud.strobe.material.emissiveIntensity = fusing ? (2.2 + pulse * 4.5) : (0.75 + pulse * 2.2);
      ud.strobe.scale.setScalar(fusing ? (1.15 + pulse * 0.45) : (0.9 + pulse * 0.22));
    }
    // V201: 统一建筑离线状态（手动断电 / 低电且未超频 / EMP 瘫痪），全面关停探照灯、产线光晕/火花、磁暴电弧、雷达与炮塔巡弋
    const bldOffline = e.kind === 'building' && (!!e.poweredOff || (w.power[e.side]?.low && !(e.overcharged > 0)) || (e.stun || 0) > 0);
    // PR #31 + V65 防御塔/城市堡垒夜战、黄昏与雷雨/晨雾探照灯扫射（追踪目标或待机扇形巡逻）
    if (rec.searchlight && rec.searchlightMat) {
      const tod = ren.scenic?.tod || 'day';
      const weather = ren.scenic?.weather || 'clear';
      const todA = tod === 'night' ? 0.42 : tod === 'dusk' ? 0.27 : tod === 'dawn' ? 0.14 : 0;
      const weatherA = weather === 'rain' ? 0.16 : weather === 'mist' ? 0.08 : 0;
      const baseA = Math.min(0.52, todA + weatherA);
      const powered = e.side === 'neutral' || !bldOffline;
      if (baseA > 0 && powered) {
        rec.searchlight.visible = true;
        rec.searchlightMat.opacity = baseA * (0.92 + Math.sin(ren.animTime * 3.1 + e.id) * 0.08);
        const desired = e.targetId != null
          ? -e.dir
          : Math.sin(ren.animTime * 0.62 + e.id * 1.37) * 1.25 + (e.id % 4) * 1.57;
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
        const p = 0.5 + 0.5 * Math.sin(ren.animTime * 4.4 + e.id);
        rec.prodGlowMat.opacity = 0.14 + p * 0.16;
        rec.prodGlow.scale.setScalar(0.92 + p * 0.14);
      }
    }
    // PR #35 高空飞行器地面投影阴影 + 垂直高度引导标线（基洛夫/空天航母/无人机真实地面落点一目了然）
    if (e.kind === 'unit' && FLY_Y[e.type]) {
      if (!rec.airShadow && ren.contactTex) {
        const ag = new THREE.Group();
        const sh = new THREE.Mesh(
          new THREE.PlaneGeometry(rec.r * 2.1, rec.r * 1.42),
          new THREE.MeshBasicMaterial({ map: ren.contactTex, color: 0x03070e, transparent: true, opacity: 0.68, depthWrite: false }),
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
        ren.scene.add(ag);
      }
      if (rec.airShadow) {
        rec.airShadow.visible = true;
        rec.airShadow.position.set(vx, groundY, vy);
        rec.airShadow.rotation.y = -vDir;
        const showTether = ren.game?.selection?.has(e.id) || ren.game?.hoverId === e.id || e.type === 'kirov' || e.type === 'carrier' || e.type === 'gunship';
        const altGap = Math.max(0.2, gy - groundY - 0.15);
        rec.airShadow.userData.footRing.visible = showTether;
        rec.airShadow.userData.tether.visible = showTether;
        if (showTether) rec.airShadow.userData.tether.scale.set(1, altGap, 1);
      }
      // V231 重型悬停/旋翼飞行器 3D 地面旋翼下洗尘环与水面径向喷雾浪环（池化粒子+水波纹零分配）
      if (dt > 0 && DOWNWASH_AIRCRAFT[e.type] && (rec.downwashT = (rec.downwashT ?? 0) - dt) <= 0) {
        const overWater = w.tileAt(Math.floor(e.x), Math.floor(e.y)) === T.WATER;
        const dw = computeAircraftDownwashSpec(e.type, overWater, w.mapType);
        if (dw) {
          rec.downwashT = dw.interval;
          if (dw.ripple) {
            ren.waterRipples?.spawn?.(e.x, e.y, dw.radius * 0.42, dw.rippleMax, 1.35, dw.rippleAlpha);
          }
          const baseAng = ren.animTime * 2.6 + e.id * 1.13;
          for (let k = 0; k < dw.puffs; k++) {
            const a = baseAng + (k / dw.puffs) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
            const startR = dw.radius * (0.28 + Math.random() * 0.22);
            const spd = dw.speed * (0.82 + Math.random() * 0.34);
            ren.particles?.spawn?.({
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
          const tex = ren._getOfflineBoltTex();
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
          sp.scale.set(0.68, 0.68, 1);
          sp.renderOrder = 22;
          rec.group.add(sp);
          rec.offlineIcon = sp;
        }
        const barShown = e.hp < e.maxHp - 0.5 || ren.game?.selection?.has(e.id);
        rec.offlineIcon.visible = true;
        rec.offlineIcon.position.set(0, rec.topY + (barShown ? 0.94 : 0.64) + Math.sin(ren.animTime * 6 + e.id) * 0.06, 0);
        rec.offlineIcon.material.opacity = 0.72 + 0.28 * Math.sin(ren.animTime * 9 + e.id);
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
          const tex = ren._getRepairWrenchTex();
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
          sp.scale.set(0.68, 0.68, 1);
          sp.renderOrder = 23;
          rec.group.add(sp);
          rec.repairIcon = sp;
        }
        const offX = rec.offlineIcon?.visible ? 0.56 : 0;
        const prodShown = e.queue?.length > 0 && ((isObsVis && !obsPov) || w.allied(obsPov || w.localSide, e.side));
        const baseH = prodShown ? 1.32 : 0.92;
        const bob = Math.sin(ren.animTime * 5.4 + e.id * 1.3) * 0.06;
        const sc = 0.66 + 0.06 * Math.sin(ren.animTime * 7.2 + e.id);
        rec.repairIcon.visible = true;
        rec.repairIcon.position.set(offX, rec.topY + baseH + bob, 0);
        rec.repairIcon.scale.set(sc, sc, 1);
        rec.repairIcon.material.opacity = 0.84 + 0.16 * Math.sin(ren.animTime * 6.5 + e.id);
        if (dt > 0 && (rec.repSparkT = (rec.repSparkT ?? 0) - dt) <= 0) {
          rec.repSparkT = 0.22 + Math.random() * 0.16;
          const sx = e.x + (Math.random() - 0.5) * Math.max(0.8, (e.w || 2) * 0.6);
          const sz = e.y + (Math.random() - 0.5) * Math.max(0.8, (e.h || 2) * 0.6);
          for (let i = 0; i < 2; i++) {
            const a = Math.random() * Math.PI * 2;
            ren.particles?.spawn?.({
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
        const tex = ren._getStanceBadgeTex(stBadge);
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
        const barShown = e.hp < e.maxHp - 0.5 || ren.game?.selection?.has(e.id);
        const bob = Math.sin(ren.animTime * 4.2 + e.id * 1.1) * 0.035;
        rec.stanceIcon.visible = true;
        rec.stanceIcon.scale.set(0.44, 0.44, 1);
        // 居于屏幕右侧血条外缘（逆旋转消除单位朝向影响，始终与左上翼 EXPOSED 眼对称且绝不与血条/单位身体撞车）
        const ceR = ren.cam3?.matrixWorld?.elements;
        const offR = Math.max(0.76, rec.r * 0.94);
        const wxR = (ceR ? ceR[0] : 1) * offR, wzR = (ceR ? ceR[2] : 0) * offR;
        const ryR = rec.group.rotation.y || 0;
        const cosR = Math.cos(ryR), sinR = Math.sin(ryR);
        rec.stanceIcon.position.set(wxR * cosR - wzR * sinR, rec.topY + (barShown ? 0.58 : 0.46) + bob, wxR * sinR + wzR * cosR);
        rec.stanceIcon.material.opacity = stBadge === 'holdFire'
          ? (0.84 + 0.16 * Math.sin(ren.animTime * 5.2 + e.id))
          : 0.90;
      } else if (rec.stanceIcon) {
        rec.stanceIcon.visible = false;
      }
    }
    // PR #37+V85 生产中己方/友军/观战建筑 3D 顶置全息进度浮条
    syncBuildingProdBar(ren, w, e, rec);
    // 建筑生产车间工业活态火花与排气（V201: 断电/低电/暂挂停火，且贴合 groundY 高地）
    if (e.kind === 'building' && e.queue?.length > 0 && !bldOffline && !e.prodPaused && dt > 0 && (rec.prodFxT = (rec.prodFxT ?? 0.3) - dt) <= 0) {
      rec.prodFxT = 0.28 + Math.random() * 0.24;
      const wx = e.x + (Math.random() - 0.5) * e.w * 0.45, wz = e.y + (Math.random() - 0.5) * e.h * 0.45;
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        ren.particles?.spawn?.({
          layer: 'spark', x: wx, y: groundY + 0.42, z: wz,
          vx: Math.cos(a) * (1.2 + Math.random() * 1.6), vy: 1.5 + Math.random() * 1.4, vz: Math.sin(a) * (1.2 + Math.random() * 1.6),
          life: 0.36, size: 0.12, sizeEnd: 0.02, col0: 0xffffff, col1: 0x5ce8ff, alpha: 0.92, grav: -8.5, bounce: true,
        });
      }
    }
    // 光学迷彩与识破眼 + 集火四翼锁敌准星框
    syncEntityStealthOverlay(ren, w, e, rec, ud, groundY);
    syncEntityFocusTargetLock(ren, w, e, rec, focusTargets, groundY, gy);
    // 磁暴/EMP 瘫痪：单位与防御塔僵直冒电火花 + 随机小电弧缠绕（V201: 贴合高地 groundY）
    if (e.stun > 0) {
      if ((rec.stunT = (rec.stunT ?? 0) - dt) <= 0) {
        rec.stunT = 0.09;
        ren.particles.spawn({
          x: e.x + (Math.random() - 0.5) * 0.45, y: groundY + 0.35 + Math.random() * 0.6, z: e.y + (Math.random() - 0.5) * 0.45,
          vx: (Math.random() - 0.5) * 1.2, vy: -0.3 - Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.2,
          life: 0.2, size: 0.1, sizeEnd: 0.02, col0: 0x8fd4ff, col1: 0x2a6f9f, alpha: 0.95,
        });
      }
      if ((rec.arcT = (rec.arcT ?? 0) - dt) <= 0) {
        rec.arcT = 0.3 + Math.random() * 0.2;
        ren.spawnStunArc(e.x, e.y, groundY + 0.25);
      }
    }
    // PR #33 踩雷断履减速状态视觉反馈
    syncEntityCrippleOverlay(ren, e, rec, dt, groundY);
    // L2 统一驱动 3D 地面光环/建筑指示器（受同屏视觉预算器管辖，零重复几何体分配）
    const entitySpecs = indicatorFrame.specsByEntity.get(e.id) || null;
    syncEntityGroundIndicators(ren, rec, e, dt, groundY, entitySpecs);
    // 委托 entityAnimation 子系统：空降/护盾/无人机/炮塔/工业烟气/战损火烟 + 选中环/英雄光环/驻军点/头顶垂直堆叠
    syncEntityEquipmentAndParticles(ren, w, e, rec, ud, dt, groundY, gy, bldOffline, onWater, entitySpecs);
    syncEntitySelectionAndStack(ren, w, e, rec, ud, dt, groundY, now, selHasGarrisonInf);
    if (rec.bar?.isInstancedBar && rec.bar.visible && ren.healthBarBatch) {
      const sx = rec.group.scale?.x || 1;
      const sy = rec.group.scale?.y || 1;
      ren.healthBarBatch.submit({
        x: rec.group.position.x,
        y: rec.group.position.y + rec.bar.position.y * sy,
        z: rec.group.position.z,
        w: rec.bar.scale.x * sx,
        h: rec.bar.scale.y * sy,
        hp: rec.bar.hp,
        chip: rec.bar.chip,
        color: rec.bar.colorHex,
        segs: rec.bar.segs,
      });
    }
    if (rec.headlight && rec.headlight.visible !== false) headlightRecs.push(rec);
    rec.batch?.submit(rec);
  }
  ren.unitBatches.flush();
  flushHeadlightBatch(ren, headlightRecs);
  ren.healthBarBatch?.flush();

  // 移除死亡实体（连带释放血条纹理/选中环资源，防长局泄漏）
  for (const [id, rec] of ren.meshMap) {
    if (w.entities.has(id)) continue;
    ren.livingActors?.unbindEntity(id);
    ren.disposeEntity(rec);
    ren.meshMap.delete(id);
  }
}
