// Red Alert L4 3D Entity Creation, Status Overlays, GLB Hot-Upgrades, Build VFX & GPU Teardown
// Modular helper subsystem backing entitySync.js (strictly acyclic).

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS } from '../config.js';
import { buildBuildingModel } from './models.js';
import { isHeroSharedTexture } from './heroModels.js';
import { computeBuildingProdHud } from './entityHud.js';
import { PAINT_HEX } from '../sim/roster.js';
import { hasLoadedModel } from './assetLoader.js';
import { optimizeStaticMeshes } from '../engine/render3d/meshOptimizer.js';
import { isFriendlyStealthExposed, SEARCHLIGHT_TURRET_TYPES, resolveSearchlightColor } from '../data/indicatorSpecs.js';
import { disposeEntityOverlays } from './entityIndicators.js';
import { BUILDING_TOP_Y as TOP_Y, UNIT_FLY_Y as FLY_Y, TRACKED_UNIT_TYPES as TRACKED } from '../data/entityTraits.js';
import { disposeObject3D } from '../engine/render3d/sceneDisposal.js';
import { cloneInstanceMaterial } from '../engine/render3d/gltfAssetCache.js';

const _hlLocal = new THREE.Matrix4(), _hlWorld = new THREE.Matrix4(), _hlTrans = new THREE.Matrix4();
const _hlRotX = new THREE.Matrix4().makeRotationX(-Math.PI / 2), _hlColor = new THREE.Color();

function ensureHeadlightBatchMat(ren) {
  if (!ren._headlightBatchMat && ren.headlightTex) {
    ren._headlightBatchMat = new THREE.MeshBasicMaterial({
      map: ren.headlightTex, color: 0xffffff, transparent: true,
      opacity: ren._headlightAlpha ?? 0.24, blending: THREE.AdditiveBlending, depthWrite: false,
    });
  }
  return ren._headlightBatchMat || null;
}

export function flushHeadlightBatch(ren, records) {
  const count = records ? records.length : 0;
  if (!count || !ren.headlightGeo || !ren.headlightTex) {
    if (ren.headlightBatch) { ren.headlightBatch.count = 0; ren.headlightBatch.visible = false; }
    return;
  }
  const mat = ensureHeadlightBatchMat(ren);
  if (!mat) return;
  if (ren._headlightAlpha != null) mat.opacity = ren._headlightAlpha;
  if (!ren.headlightBatch || count > (ren.headlightBatch.instanceMatrix?.count ?? 0)) {
    if (ren.headlightBatch) { ren.scene.remove(ren.headlightBatch); ren.headlightBatch.dispose(); }
    const inst = new THREE.InstancedMesh(ren.headlightGeo, mat, Math.max(16, THREE.MathUtils.ceilPowerOfTwo(count)));
    inst.renderOrder = 4; inst.frustumCulled = false; inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ren.scene.add(inst);
    ren.headlightBatch = inst;
  }
  const inst = ren.headlightBatch;
  for (let i = 0; i < count; i++) {
    const rec = records[i], hl = rec.headlight;
    rec.group.updateMatrixWorld();
    _hlLocal.multiplyMatrices(_hlTrans.makeTranslation(hl.lead, 0.042, 0), _hlRotX);
    inst.setMatrixAt(i, _hlWorld.multiplyMatrices(rec.group.matrixWorld, _hlLocal));
    inst.setColorAt(i, _hlColor.setHex(hl.colorHex));
  }
  inst.count = count; inst.visible = true; inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
}

export function disposeHeadlightBatch(ren, { keepMaterial = false } = {}) {
  if (ren.headlightBatch) { ren.scene?.remove?.(ren.headlightBatch); ren.headlightBatch.dispose?.(); ren.headlightBatch = null; }
  if (!keepMaterial && ren._headlightBatchMat) { ren._headlightBatchMat.dispose?.(); ren._headlightBatchMat = null; }
}

export function createEntityRecord(ren, w, e, now) {
  const paint = w.paint(e.side);
  const model = e.kind === 'unit' ? ren.unitBatches.create(e.type, paint) : { group: optimizeStaticMeshes(buildBuildingModel(e.type, paint)) };
  const { group } = model;
  const unitTop = { falcon: 1.23, ghost: 1.6, reaper: 1.95, titan: 2.38, kirov: 1.25, apoc: 1.08, prism: 0.92, gunship: 1.2, carrier: 1.2, vanguard: 1.54, volkov: 1.58, flamer: 1.05, hovercraft: 1.22, tesla_trooper: 1.18, terror_drone: 0.62 }[e.type] ?? 0.65;
  const unitRad = { falcon: 1.54, titan: 0.95, apoc: 1.05, kirov: 1.68, carrier: 1.88, gunship: 1.05, prism: 0.72, mlrs: 0.72, longsword: 0.72, vanguard: 0.74, volkov: 0.78, flamer: 0.56, hovercraft: 0.98, tesla_trooper: 0.62, terror_drone: 0.56 }[e.type] ?? 0.58;
  const rec = {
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
  // 重型地面载具战术前车灯投影束（GPU InstancedMesh 合批：全图全部履带载具共用 1 次 Draw Call + 1 共享材质）
  if (e.kind === 'unit' && TRACKED.has(e.type) && e.type !== 'mirage' && ren.headlightTex && ren.headlightGeo) {
    const isFoe = w.sides[e.side]?.faction === 'enemy';
    const lead = (e.type === 'apoc' || e.type === 'mcv' || e.type === 'harvester') ? 1.52 : 1.24;
    const colorHex = e.type === 'harvester' ? 0xffe49c : isFoe ? 0xffb078 : 0xd8f4ff;
    rec.headlight = {
      lead,
      colorHex,
      material: ensureHeadlightBatchMat(ren),
      visible: true,
    };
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
  // PR #31 + V228 全防御塔（含光棱塔/SAM防空阵地）/城市堡垒夜战与黄昏探照灯扫射光束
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
  // PR #31 战车工厂/兵营生产线运转地面呼吸光晕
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
  // PR #38 可占领战略地标地面阵营控制环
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
  return rec;
}

export function syncBuildingProdBar(ren, w, e, rec) {
  if (e.kind !== 'building' || typeof document === 'undefined') return;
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
      c.fillStyle = 'rgba(255, 255, 255, 0.14)';
      c.fillRect(8, 18, 144, 6);
      c.fillStyle = accent;
      c.fillRect(8, 18, Math.round(144 * pct / 100), 6);
      c.fillStyle = 'rgba(255, 255, 255, 0.48)';
      c.fillRect(8, 18, Math.round(144 * pct / 100), 2);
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
    const baseLift = e.type === 'factory' ? 1.24 : 0.46;
    rec.prodBar.visible = true;
    rec.prodBar.position.set(0, rec.topY + baseLift + (barShown ? 0.28 : 0), 0);
  } else if (rec.prodBar) {
    rec.prodBar.visible = false;
  }
}

export function syncEntityStealthOverlay(ren, w, e, rec, ud, groundY) {
  if (e.kind !== 'unit' || (e.type !== 'sniper' && e.type !== 'mirage')) return;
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

export function syncEntityFocusTargetLock(ren, w, e, rec, focusTargets, groundY, gy) {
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
    const isMobRead = !!(ren._mobileOptimized || (ren.vh > 0 && ren.vh < 460));
    const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 8.5);
    const lockSc = (0.97 + pulse * 0.075) * (isMobRead ? 1.18 : 1);
    rec.targetLock.scale.set(lockSc, 1, lockSc);
    rec.targetLock.userData.arcMat.opacity = 0.72 + pulse * 0.26;
    rec.targetLock.userData.tickMat.opacity = 0.76 + pulse * 0.24;
  } else if (rec.targetLock) {
    rec.targetLock.visible = false;
  }
}

export function syncEntityCrippleOverlay(ren, e, rec, dt, groundY) {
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
    rec.crippleRing.position.set(rec.group.position.x, groundY + 0.062, rec.group.position.z);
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
}

// PR #46 异步 GLB 资产加载完成后，热替换已上屏的程序化占位实体并刷新对应建造卡片 3D 肖像
export function upgradeLoadedGlbEntities(ren) {
  if (!ren.world || !ren.meshMap) return 0;
  let upgraded = 0;
  let batchedUpgraded = false;
  for (const [id, rec] of [...ren.meshMap.entries()]) {
    const e = ren.world.entities.get(id);
    if (!e || rec.group?.userData?.glbAsset) continue;
    const cat = e.kind === 'unit' ? 'units' : 'buildings';
    if (!hasLoadedModel(cat, e.type)) continue;
    if (rec.batch) batchedUpgraded = true;
    ren.livingActors?.unbindEntity(id);
    ren.disposeEntity(rec);
    ren.meshMap.delete(id);
    upgraded++;
  }
  if (!batchedUpgraded && ren.unitBatches?.batches?.size) {
    for (const [key, batch] of ren.unitBatches.batches) {
      if (batch?.rootUserData?.glbAsset || batch?.template?.userData?.glbAsset) continue;
      const type = key.split(':')[1];
      if (type && hasLoadedModel('units', type)) {
        batchedUpgraded = true;
        break;
      }
    }
  }
  if (batchedUpgraded && ren.unitBatches) {
    for (const [id, rec] of [...ren.meshMap.entries()]) {
      if (!rec.batch) continue;
      ren.livingActors?.unbindEntity(id);
      ren.disposeEntity(rec);
      ren.meshMap.delete(id);
    }
    ren.unitBatches.reset();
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

export function disposeModel(ren, model, sharedMaterialsOrBatch = null) {
  const isBatch = sharedMaterialsOrBatch && !(sharedMaterialsOrBatch instanceof Set) && typeof sharedMaterialsOrBatch === 'object';
  const sharedMaterials = isBatch ? (sharedMaterialsOrBatch.materials ?? null) : sharedMaterialsOrBatch;
  const sharedGeos = new Set();
  if (ren.headlightGeo) sharedGeos.add(ren.headlightGeo);
  if (ren.searchlightGeo) sharedGeos.add(ren.searchlightGeo);
  if (isBatch && sharedMaterialsOrBatch.geometries) {
    for (const g of sharedMaterialsOrBatch.geometries) if (g) sharedGeos.add(g);
  }
  const sharedTexs = new Set();
  for (const t of [ren.contactTex, ren.reticleTex, ren.scorchTex, ren.moltenTex, ren.trackTex, ren.headlightTex, ren.radarSweepTex, ren.hitGlowTex]) {
    if (t) sharedTexs.add(t);
  }
  if (isBatch && sharedMaterialsOrBatch.textures) {
    for (const t of sharedMaterialsOrBatch.textures) if (t) sharedTexs.add(t);
  }
  disposeObject3D(model, {
    sharedMaterials,
    sharedGeometries: sharedGeos,
    sharedTextures: sharedTexs,
    isSharedTexture: isHeroSharedTexture,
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
  ren.disposeModel(rec.group, rec.batch ?? null);
  disposeEntityOverlays(ren, rec);
}

export function flashEntity(ren, rec, intensity, side) {
  rec.flashed = intensity > 0;
  rec.group.traverse(m => {
    if (!m.isMesh || !m.material || !m.material.emissive) return;
    if (intensity <= 0) {
      if (m.userData._emi === undefined) return;
      m.material.emissive.setHex(m.userData._emi);
      m.material.emissiveIntensity = m.userData._emiI;
      return;
    }
    if (m.userData._emi === undefined) {
      const isSharedMat = Boolean(rec.batch?.materials?.has(m.material) || m.material.userData?.shared);
      if (isSharedMat) m.material = cloneInstanceMaterial(m.material);
      m.userData._emi = m.material.emissive.getHex();
      m.userData._emiI = m.material.emissiveIntensity ?? 1;
    }
    // P0-A: 清脆动能受击金属高光（白天团战清晰可见但不破坏装甲轮廓细节，归零后立即回 GPU 合批）
    m.material.emissive.setHex(side === 'iron' ? 0xff4264 : side === 'enemy' ? 0xffb478 : 0xa8d8ff);
    m.material.emissiveIntensity = intensity;
  });
}
