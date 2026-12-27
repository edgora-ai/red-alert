// Red Alert L4 3D Entity Lifecycle, Mesh Sync, GLB Upgrades, Build VFX & Damage Flash
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T, UNITS, BUILDINGS, WEAPONS, ECON } from '../config.js';
import { forEachInRadius } from '../sim/spatial.js';
import { visibleToPlayer, isMirageDisguisedTree } from '../sim/visibility.js';
import { cargoUsed } from '../sim/garrison.js';
import { EXHAUST_PROFILE, trackStyleForTile, pickUnitBark } from './livingWorld.js';
import { buildBuildingModel, SIDE_COLORS } from './models.js';
import { isHeroSharedTexture } from './heroModels.js';
import { animateFalcon } from './falcon.js';
import { syncEntityHud, computeBuildingProdHud } from './entityHud.js';
import { PAINT_HEX } from '../sim/roster.js';
import { isEn } from '../i18n.js';
import { hasLoadedModel } from './assetLoader.js';
import { optimizeStaticMeshes } from './meshOptimizer.js';
import { computeBattleDamageTrailSpec, isFriendlyStealthExposed, computeHarvesterOreFillState, resolveUnitStanceBadge, DOWNWASH_AIRCRAFT, computeAircraftDownwashSpec, SEARCHLIGHT_TURRET_TYPES, resolveSearchlightColor } from '../data/indicatorSpecs.js';
import { ensureGeoPool, evaluateFrameIndicators, hideEntityOverlays, disposeEntityOverlays, syncEntityGroundIndicators, syncUnitTacticalRings, syncEntityIronCurtain } from './entityIndicators.js';
import { BUILDING_TOP_Y as TOP_Y, UNIT_FLY_Y as FLY_Y, TRACKED_UNIT_TYPES as TRACKED } from "../data/entityTraits.js";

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
  for (const e of w.entities.values()) {
    let rec = ren.meshMap.get(e.id);
    if (rec && rec.side !== e.side) {
      ren.disposeEntity(rec);
      ren.meshMap.delete(e.id);
      rec = null;
    }
    const mirageDecoy = isMirageDisguisedTree(w, e);
    if ((!visibleToPlayer(w, e) && !mirageDecoy) || (e.kind === 'unit' && !ren.unitBatches.inView(e))) {
      if (rec) {
        rec.group.visible = false;
        hideEntityOverlays(rec);
        if (rec.buildFx?.group) rec.buildFx.group.visible = false;
        if (rec.statusBadge) rec.statusBadge.visible = false;
        rec.health = rec.hitTime = rec.shownChip = undefined;
      }
      continue;
    }
    if (!rec) {
      const paint = w.paint(e.side);
      const model = e.kind === 'unit' ? ren.unitBatches.create(e.type, paint) : { group: optimizeStaticMeshes(buildBuildingModel(e.type, paint)) };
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
      ren.scene.add(group);
      ren.meshMap.set(e.id, rec);
      ren.livingActors?.bindEntity(e, rec);
      // 重型地面载具战术前车灯投影束（增强行军与推进立体氛围，隐身幻影自动关闭）
      if (e.kind === 'unit' && TRACKED.has(e.type) && e.type !== 'mirage' && ren.headlightTex && ren.headlightGeo) {
        const isFoe = w.sides[e.side]?.faction === 'enemy';
        const beam = new THREE.Mesh(
          ren.headlightGeo,
          new THREE.MeshBasicMaterial({
            map: ren.headlightTex,
            color: e.type === 'harvester' ? 0xffe49c : isFoe ? 0xffb078 : 0xd8f4ff,
            transparent: true, opacity: ren._headlightAlpha ?? 0.24, blending: THREE.AdditiveBlending, depthWrite: false,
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
            ...(ren.radarSweepTex ? { map: ren.radarSweepTex } : {}),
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
      if (e.kind === 'building' && SEARCHLIGHT_TURRET_TYPES.has(e.type) && ren.headlightTex && ren.searchlightGeo) {
        const pivot = new THREE.Group();
        pivot.position.set(0, 0.055, 0);
        const slMat = new THREE.MeshBasicMaterial({
          map: ren.headlightTex,
          color: resolveSearchlightColor(e.type, e.side, w.sides[e.side]?.faction),
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const cone = new THREE.Mesh(ren.searchlightGeo, slMat);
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
      if (e.kind === 'building' && (e.type === 'factory' || e.type === 'barracks') && ren.contactTex) {
        const pgMat = new THREE.MeshBasicMaterial({
          map: ren.contactTex,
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
        ren.terrainSplat?.stampBuildingPad?.(e);
        if (w.tickCount > 5 && (e.side === w.humanSide || w.spectating)) {
          rec.buildProg = 0;
          rec.buildSparkT = 0;
          rec.buildFx = ren.createBuildFx(e, rec);
          ren.scene.add(rec.buildFx.group);
          ren.particles?.buildDust?.(e.x, e.y, Math.max(e.w, e.h) * 0.55);
        }
      }
    }
    if (mirageDecoy) {
      const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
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
    const groundY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
    const onWater = e.kind === 'unit' && UNITS[e.type]?.amphibious && w.tileAt(Math.floor(e.x), Math.floor(e.y)) === T.WATER;
    const hoverLift = onWater ? (0.09 + Math.sin(ren.animTime * 4.8 + e.id) * 0.04) : (e.type === 'hovercraft' ? 0.04 : 0);
    const gy = FLY_Y[e.type] ? rec.baseY + groundY * 0.4 + Math.sin(ren.animTime * 2.1 + e.id) * 0.09 : rec.baseY + groundY + hoverLift + buildOffsetY;
    rec.group.position.set(e.x, gy, e.y);
    const isInfUnit = e.kind === 'unit' && !!UNITS[e.type]?.inf;
    if (e.kind === 'unit') {
      rec.group.rotation.order = 'YXZ';
      // V48 步兵受火力压制时实体伏低隐蔽（视觉可见贴地蹲伏）；待命步兵缓慢呼吸警戒张望
      if (isInfUnit && e.suppressed > 0) {
        rec.group.rotation.y = -e.dir;
        rec.group.scale.y = 0.72 + Math.sin(ren.animTime * 22 + e.id) * 0.015;
      } else if (isInfUnit && !e.path && e.targetId == null) {
        const wCycle = ren.animTime * 0.42 + e.id * 1.91;
        const glance = Math.tanh(Math.sin(wCycle) * 2.1) * 0.24;
        rec.group.rotation.y = -e.dir + glance;
        rec.group.scale.y = 1 + Math.sin(ren.animTime * 2.7 + e.id) * 0.018;
      } else {
        rec.group.rotation.y = -e.dir;
        if (isInfUnit && rec.group.scale.y !== 1) rec.group.scale.y = 1;
      }
    }
    if (ud.airframe) {
      animateFalcon(rec.group, ren.animTime, !!e.path, !!e.field);
      if (dt && e.path && (rec.jetTimer = (rec.jetTimer || 0) - dt) <= 0) {
        rec.jetTimer = .044;
        for (const z of [-.47, .47]) {
          const p = ud.airframe.body.localToWorld(new THREE.Vector3(-1.3, .15, z));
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
        rec.airShadow.position.set(e.x, groundY, e.y);
        rec.airShadow.rotation.y = -e.dir;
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
        const barShown = e.hp < e.maxHp - 0.5 || ren.game?.selection?.has(e.id);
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
        ren.particles?.spawn?.({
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
          ren.scene.add(sg);
        }
        rec.stealthRing.visible = true;
        rec.stealthRing.position.set(e.x, groundY + 0.058, e.y);
        rec.stealthRing.rotation.y = ren.animTime * (exposed ? 2.25 : 0.85) + e.id;
        rec.stealthRing.userData.mat.color.setHex(exposed ? 0xff4438 : 0x62f4ff);
        rec.stealthRing.userData.mat.opacity = exposed
          ? (0.64 + 0.34 * (0.5 + 0.5 * Math.sin(ren.animTime * 9.0 + e.id)))
          : (0.36 + 0.22 * (0.5 + 0.5 * Math.sin(ren.animTime * 3.4 + e.id)));
        // V247 隐身被敌方反隐识破：左上翼弹出纯矢量猩红雷达告警眼徽章（与右侧姿态徽章完全对称零撞车）
        if (exposed && typeof document !== 'undefined') {
          if (!rec.exposedIcon) {
            const tex = ren._getExposedEyeTex();
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
            sp.scale.set(0.56, 0.56, 1);
            sp.renderOrder = 24;
            rec.group.add(sp);
            rec.exposedIcon = sp;
          }
          const bob = Math.sin(ren.animTime * 7.2 + e.id) * 0.04;
          rec.exposedIcon.visible = true;
          // 始终锁定于单位血条屏幕左翼（逆旋转抵消载具/步兵自身转向，杜绝随朝向偏移至脚下）
          const ceL = ren.cam3?.matrixWorld?.elements;
          const offL = -Math.max(0.76, rec.r * 0.94);
          const wxL = (ceL ? ceL[0] : 1) * offL, wzL = (ceL ? ceL[2] : 0) * offL;
          const ryL = rec.group.rotation.y || 0;
          const cosL = Math.cos(ryL), sinL = Math.sin(ryL);
          rec.exposedIcon.position.set(wxL * cosL - wzL * sinL, rec.topY + 0.58 + bob, wxL * sinL + wzL * cosL);
          rec.exposedIcon.material.opacity = 0.82 + 0.18 * Math.sin(ren.animTime * 10.0 + e.id);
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
        ren.scene.add(tg);
      }
      rec.targetLock.visible = true;
      const lockY = (e.kind === 'unit' && UNITS[e.type]?.fly) ? Math.max(groundY + 0.12, gy - 0.08) : (groundY + 0.072);
      rec.targetLock.position.set(e.x, lockY, e.y);
      rec.targetLock.rotation.y = -ren.animTime * 1.25;
      const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 8.5);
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
        ren.scene.add(cr);
      }
      rec.crippleRing.visible = true;
      rec.crippleRing.position.set(e.x, groundY + 0.062, e.y);
      rec.crippleRing.rotation.z = ren.animTime * 2.4;
      rec.crippleRing.material.opacity = 0.45 + 0.35 * Math.sin(ren.animTime * 11);
      if (dt > 0 && (rec.cripT = (rec.cripT ?? 0) - dt) <= 0) {
        rec.cripT = 0.14;
        ren.particles?.spawn?.({
          layer: 'smoke', x: e.x + (Math.random() - 0.5) * 0.4, y: groundY + 0.22, z: e.y + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.5, vy: 0.75 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.5,
          life: 0.55, size: 0.16, sizeEnd: 0.46, col0: 0x3b3530, col1: 0x1a1816, alpha: 0.52,
        });
        ren.particles?.spawn?.({
          layer: 'spark', x: e.x + (Math.random() - 0.5) * 0.45, y: groundY + 0.18, z: e.y + (Math.random() - 0.5) * 0.45,
          vx: (Math.random() - 0.5) * 1.8, vy: 1.0 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 1.8,
          life: 0.26, size: 0.11, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5a18, alpha: 0.95, grav: -8.2,
        });
      }
    } else if (rec.crippleRing) {
      rec.crippleRing.visible = false;
    }
    // L2 统一驱动 3D 地面光环/建筑指示器（受同屏视觉预算器管辖，零重复几何体分配）
    const entitySpecs = indicatorFrame.specsByEntity.get(e.id) || null;
    syncEntityGroundIndicators(ren, rec, e, dt, groundY, entitySpecs);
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
    // 英雄单位 3D 六边形菲涅尔全息护盾穹顶（泰坦：中心通透、边缘流动六边形能量网、受击爆亮脉冲）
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
    // 天启重坦聚变冲锋火焰护盾（u.juggernaut > 0 喷射赤焰尾流与冲击火星）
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
    // 空天航母 6 架 3D 拦截无人机实时立体盘旋（接敌加速倾斜俯冲）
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
    // 磁暴线圈常驻电弧跳动（V201: 离线/断电/瘫痪时停弧，且贴合 groundY 高地）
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
      // PR #38 战略油井游梁抽油机：被阵营占领后启动往复抽油动画，中立态静置待命
      ud.pumpArm.rotation.z = e.side !== 'neutral' ? (-0.12 + Math.sin(ren.animTime * 2.8 + e.id) * 0.24) : -0.18;
    }
    // V241 已占领战略油井顶置油气火炬 + 已占领科技卫星站上行青光脉冲微粒（工业活体生命力）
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
    // 载具炮塔独立瞄准跟踪 + 待机警戒缓缓扫视地平线（告别塑料棋子般死板朝前！）
    if (ud.turret && e.kind === 'unit' && !UNITS[e.type]?.inf) {
      let wantRel = 0;
      const tgt = e.targetId != null ? w.entities.get(e.targetId) : null;
      if (tgt && !tgt.dead) {
        const aimWorld = Math.atan2(tgt.y - e.y, tgt.x - e.x);
        wantRel = ((aimWorld - e.dir + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      } else if (!e.path) {
        // 停靠待命：车长平滑左右警戒扫视并在视野端短暂停顿观察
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
    // 基地工业呼吸感：发电厂/精炼厂/核电站/战车工厂随统一风场飘散轻柔冷却水汽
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
      const bGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
      ren.constructRigs?.syncBuilding(e, bGy, {
        isBlue: w.sides?.[e.side]?.faction !== 'enemy',
        animDt: ren.animDt,
        particles: ren.particles,
      });
    }

    // 建筑炮塔瞄准 + 待机缓慢警戒巡弋（V201: 离线/断电/瘫痪时静止停摆）
    if (ud.turret && e.kind === 'building' && e.weapon && e.dir !== undefined) {
      const hasTgt = e.targetId != null && w.entities.get(e.targetId) && !w.entities.get(e.targetId).dead;
      const idleSweep = (hasTgt || bldOffline) ? 0 : Math.tanh(Math.sin(ren.animTime * 0.28 + e.id * 2.1) * 1.9) * 0.55;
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
    // 飞行单位引擎尾迹（基洛夫浓烟 / 无人机淡痕）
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
        const p = rec.group.localToWorld(new THREE.Vector3(s.x, s.y, s.z));
        ren.particles.chimney(p.x, p.y, p.z);
      }
    }
    // 建筑战损分级（视觉读血量，不用盯血条；V216: 统一贴合高地 groundY）：66% 细烟 / 45% 浓烟 / 25% 火舌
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

    // 重伤载具拖黑烟与偶发电路打火（战况可读性：残血坦克一路冒烟带火星；V216: 贴合高地 groundY）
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

    // 统一商业级 3D 实体头顶 HUD（血条/护盾条、老兵星徽/精英金环、V48 战术状态微章、破甲火星与 Boss 二阶段过载环）
    const sel = ren.game.selection.has(e.id);
    syncEntityHud(ren, rec, e, w, sel, dt, groundY, ud);

    // 选中战术准星环（四段角标 + 缓慢轨道旋转 + 呼吸脉冲）
    if (sel && e.side === w.localSide) {
      if (!rec.ring) {
        const ring = ren.reticleTex
          ? new THREE.Mesh(
              new THREE.PlaneGeometry(2.12, 2.12),
              new THREE.MeshBasicMaterial({ map: ren.reticleTex, color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
            )
          : new THREE.Mesh(
              new THREE.RingGeometry(ud.airframe ? .965 : .89, 1, 64),
              new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
            );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        rec.ring = ring;
        ren.scene.add(ring);
      }
      const pulse = 1 + Math.sin(now / 180 + e.id) * 0.04;
      rec.ring.scale.setScalar(rec.r * pulse);
      rec.ring.position.set(e.x, groundY + 0.06, e.y);
      if (ren.reticleTex) rec.ring.rotation.z = ren.animTime * 0.45 + e.id;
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
          ren.scene.add(ag);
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
        ren.scene.add(ag);
      }
      rec.auraRing.visible = true;
      rec.auraRing.position.set(e.x, groundY + 0.055, e.y);
      rec.auraRing.rotation.y = ren.animTime * (e.type === 'volkov' ? -0.45 : 0.45);
      const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 3.8);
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
    rec.batch?.submit(rec);
  }
  ren.unitBatches.flush();

  // 移除死亡实体（连带释放血条纹理/选中环资源，防长局泄漏）
  for (const [id, rec] of ren.meshMap) {
    if (w.entities.has(id)) continue;
    ren.livingActors?.unbindEntity(id);
    ren.disposeEntity(rec);
    ren.meshMap.delete(id);
  }
}

// PR #46 异步 GLB 资产加载完成后，热替换已上屏的程序化占位实体并刷新对应建造卡片 3D 肖像
export function upgradeLoadedGlbEntities(ren) {
  if (!ren.world || !ren.meshMap) return;
  let upgraded = 0;
  for (const [id, rec] of [...ren.meshMap.entries()]) {
    const e = ren.world.entities.get(id);
    if (!e || rec.group?.userData?.glbAsset) continue;
    const cat = e.kind === 'unit' ? 'units' : 'buildings';
    if (!hasLoadedModel(cat, e.type)) continue;
    ren.disposeEntity(rec);
    ren.meshMap.delete(id);
    upgraded++;
  }
  if (upgraded > 0) {
    // Reset UnitBatches so batched unit types recreate templates with newly loaded GLB meshes
    ren.unitBatches?.reset?.();
  }
  if (ren.iconCache?.size) {
    for (const key of [...ren.iconCache.keys()]) {
      const item = key.split(':')[1];
      if (hasLoadedModel('units', item) || hasLoadedModel('buildings', item)) {
        ren.iconCache.delete(key);
      }
    }
  }
  return upgraded;
}

export function disposeModel(ren, model, sharedMaterials = null) {
  model.traverse(m => {
    if (!m.isMesh && !m.isSprite && !m.isLine && !m.isLineSegments) return;
    const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
    if (m.isMesh && sharedMaterials) {
      for (const mat of mats) {
        if (mat && !sharedMaterials.has(mat) && !mat.userData?.shared) mat.dispose();
      }
      return;
    }
    if (!m.isSprite && m.geometry && m.geometry !== ren.headlightGeo && m.geometry !== ren.searchlightGeo && !m.geometry.userData?.shared) {
      m.geometry.dispose();
    }
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.map && mat.map !== ren.contactTex && mat.map !== ren.reticleTex
        && mat.map !== ren.scorchTex && mat.map !== ren.moltenTex && mat.map !== ren.trackTex
        && mat.map !== ren.headlightTex && mat.map !== ren.radarSweepTex
        && mat.map !== ren.hitGlowTex && !mat.map.userData?.shared && !isHeroSharedTexture(mat.map)) {
        mat.map.dispose();
      }
      if (!mat.userData?.shared) mat.dispose();
    }
  });
}

export function createBuildFx(ren, e, rec) {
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

export function disposeBuildFx(ren, rec) {
  if (!rec.buildFx) return;
  const { group, cage, scan } = rec.buildFx;
  ren.scene.remove(group);
  cage.geometry.dispose();
  cage.material.dispose();
  scan.geometry.dispose();
  scan.material.dispose();
  rec.buildFx = null;
}

export function disposeEntity(ren, rec) {
  ren.disposeBuildFx(rec);
  if (rec.mineBeam) {
    rec.group.remove(rec.mineBeam);
    ren.disposeModel(rec.mineBeam);
    rec.mineBeam = null;
  }
  if (rec.chute) {
    rec.group.remove(rec.chute);
    ren.disposeModel(rec.chute);
    rec.chute = null;
  }
  if (rec.podMesh) {
    rec.group.remove(rec.podMesh);
    ren.disposeModel(rec.podMesh);
    rec.podMesh = null;
  }
  if (rec.orePile) {
    rec.group.remove(rec.orePile);
    rec.orePileMat?.dispose?.();
    rec.orePile = null;
    rec.orePileMat = null;
  }
  ren.scene.remove(rec.group);
  ren.disposeModel(rec.group, rec.batch?.materials);
  disposeEntityOverlays(ren, rec);
}


export function flashEntity(ren, rec, intensity, side) {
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
