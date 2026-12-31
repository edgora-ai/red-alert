// Red Alert L4 3D Tactical Helpers, Order/Queue Lines, Range Rings, Pings, Telegraphs & Mines
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS, BUILDINGS, WEAPONS, ECON, POWERS, TERRAIN_RULES } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { effectiveRange } from '../sim/combat.js';
import { entityOnHighGround } from '../sim/terrainOps.js';
import { computePlacementSynergy, computeHoverRangeVisual, computeHeroAuraAndSkillRings } from '../sim/tacticalUx.js';
import {
  resolveOrderVisualPoint,
  resolveOrderLineStyle,
  computeSelectedRangeSpec,
  syncBuildZone,
  syncMarkers,
  syncFormationPreview,
} from './orderPreviewHelpers.js';
import {
  syncCraterCoverOverlay,
  syncTeamPings,
  syncSmokeClouds,
  syncDangerTelegraphs,
  syncMines,
  syncDropZoneObjective,
} from './battlefieldZoneHelpers.js';

export {
  resolveOrderVisualPoint,
  resolveOrderLineStyle,
  computeSelectedRangeSpec,
  syncBuildZone,
  syncMarkers,
  syncFormationPreview,
  syncCraterCoverOverlay,
  syncTeamPings,
  syncSmokeClouds,
  syncDangerTelegraphs,
  syncMines,
  syncDropZoneObjective,
};

const LONG_RANGE_UNITS = new Set(['mlrs', 'longsword', 'sniper', 'prism', 'titan', 'carrier', 'aurora', 'gunship']);

// ---------- 标记/幽灵/集结 ----------
export function disposeRendererAuxiliaryResources(ren) {
  const disposeObj = (obj) => {
    if (!obj) return;
    ren.scene?.remove?.(obj);
    ren.disposeModel?.(obj);
  };
  for (const list of [ren.markerPool, ren.zoneRings, ren.stunArcs, ren.projPool]) {
    if (!Array.isArray(list)) continue;
    for (const m of list) disposeObj(m?.mesh || m?.g || m?.line || m);
    list.length = 0;
  }
  if (ren.machRings) {
    for (const s of ren.machRings.pool || []) {
      if (s?.mesh) ren.scene?.remove?.(s.mesh);
      s?.mat?.dispose?.();
    }
    if (Array.isArray(ren.machRings.pool)) ren.machRings.pool.length = 0;
    ren.machRings.geo?.dispose?.();
    ren.machRings = null;
  }
  for (const map of [ren.crateMeshes, ren.pingMeshes, ren.smokeMeshes, ren.stumpMeshes, ren.mineMeshes]) {
    if (!(map instanceof Map)) continue;
    for (const m of map.values()) disposeObj(m);
    map.clear();
  }
  if (ren.wildfireMeshes instanceof Map) {
    for (const m of ren.wildfireMeshes.values()) ren._disposeWildfire?.(m);
    ren.wildfireMeshes.clear();
  }
  for (const m of ren.dangerPool || []) {
    disposeObj(m?.g);
    if (m?.labelSp) {
      ren.scene?.remove?.(m.labelSp);
      m.labelSp.material?.map?.dispose?.();
      m.labelSp.material?.dispose?.();
    }
  }
  if (ren.dangerPool) ren.dangerPool.length = 0;
  for (const pool of [ren.rrPool, ren.craterRingPool, ren.craterMeshPool, ren.superSpirePool, ren.superAftermathPool, ren.burningPatchPool, ren.supportTetherPool]) {
    if (!Array.isArray(pool)) continue;
    for (const item of pool) disposeObj(item?.g || item?.mesh || item);
    pool.length = 0;
  }
  for (const r of ren.rallyPool || []) { disposeObj(r?.line); disposeObj(r?.beacon); }
  if (ren.rallyPool) ren.rallyPool.length = 0;
  for (const objKey of ['formationGroup', 'qGroup', 'powerAimRing', 'superAimRing', 'ghostLinkGroup', 'hoverRing', 'hoverRangeRing', 'dropZoneGroup']) {
    if (ren[objKey]) { disposeObj(ren[objKey]); ren[objKey] = null; }
  }
  if (ren._spotlightRig) {
    disposeObj(ren._spotlightRig.g);
    ren._spotlightRig = null;
  }
  ren._broadcastSpotlight = null;
  if (ren._ghostLinkMats && typeof ren._ghostLinkMats === 'object') {
    for (const pair of Object.values(ren._ghostLinkMats)) {
      pair?.line?.dispose?.();
      pair?.ring?.dispose?.();
    }
    ren._ghostLinkMats = null;
  }
  if (ren._qKeepMats instanceof Set) {
    for (const m of ren._qKeepMats) m?.dispose?.();
    ren._qKeepMats.clear();
  }
  for (const k of [
    '_airCrashGeo', '_bridgePlankGeo', '_craterTex', '_craterPitGeo', '_craterBermGeo', '_craterEmberGeo',
    '_wildfireMat', '_emberTex', '_craterRingGeo', '_craterFillGeo', '_rrGeo', '_rrFillGeo',
    '_qWpGeo', '_qDotGeo', '_ghostLinkRingGeo',
  ]) {
    ren[k]?.dispose?.();
    ren[k] = null;
  }
  ren._ghostLinks = null;
  ren._qLinePool = ren._qRingPool = ren._qDotPool = ren._qStyles = null;
  ren.formationLine = ren.formationArcLine = ren.formationArrow = ren.formationSlots = null;
}

export function syncHelpers(ren) {
  const { game, world: w } = ren;
  const item = !w.observing && !game.blinkTarget && !game.novaTarget && !game.superTargeting && !game.powerTarget && w.sides[w.localSide]?.placing;
  ren.syncBuildZone(item);
  ren.syncMarkers();
  ren.syncFormationPreview();
  ren.syncTeamPings();
  ren.syncSmokeClouds();
  ren.syncDangerTelegraphs();
  syncDropZoneObjective(ren);
  ren.syncSuperChargeSpires(w);
  ren.syncSuperAftermaths(w, ren.animDt || 0);
  ren.syncBurningPatches(w, ren.animDt || 0);
  ren.syncSupportTethers(w);
  ren.syncWildfiresAndWrecks();
  ren.syncOreDepletion();

  // 悬停实体战术高亮准星（鼠标划过友方显青蓝、敌方显猩红锁定框，大幅提升交互手感）
  if (ren.reticleTex) {
    const hovered = game.hoverId != null ? w.entities.get(game.hoverId) : null;
    if (hovered && !hovered.dead && visibleToPlayer(w, hovered) && !game.selection.has(hovered.id)) {
      if (!ren.hoverRing) {
        ren.hoverRing = new THREE.Mesh(
          new THREE.PlaneGeometry(2.22, 2.22),
          new THREE.MeshBasicMaterial({ map: ren.reticleTex, color: 0x7df9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false }),
        );
        ren.hoverRing.rotation.x = -Math.PI / 2;
        ren.hoverRing.renderOrder = 6;
        ren.scene.add(ren.hoverRing);
      }
      const foe = w.hostile(w.localSide, hovered.side);
      const hoverRad = { falcon: 1.56, titan: 0.98, apoc: 1.08, kirov: 1.7, carrier: 1.9, gunship: 1.08 }[hovered.type] ?? 0.62;
      const r = hovered.kind === 'building' ? Math.max(hovered.w, hovered.h) * 0.64 : hoverRad;
      const hGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(hovered.x, hovered.y)) : 0;
      ren.hoverRing.visible = true;
      ren.hoverRing.position.set(hovered.x, hGy + 0.07, hovered.y);
      ren.hoverRing.scale.setScalar(r * (1 + Math.sin(ren.animTime * 7) * 0.03));
      ren.hoverRing.rotation.z = -ren.animTime * (foe ? 1.3 : 0.6);
      ren.hoverRing.material.color.setHex(foe ? 0xff6259 : hovered.side === 'neutral' ? 0xffd56b : 0x7df9ff);
    } else if (ren.hoverRing) {
      ren.hoverRing.visible = false;
    }
  }

  // V127 悬停敌方/友方武装实体实时 3D 射程威慑圈 + 修理厂/医院/油料堆影响半径（严守战争迷雾，单池复用零显存泄漏）
  const hovEnt = game.hoverId != null ? w.entities.get(game.hoverId) : null;
  const hr = (hovEnt && !hovEnt.dead && !game.selection.has(hovEnt.id)) ? computeHoverRangeVisual(w, hovEnt) : null;
  if (hr) {
    if (!ren.hoverRangeRing) {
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
      ren.hoverRangeRing = grp;
      ren.scene.add(grp);
    }
    const rGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(hr.x, hr.y)) : 0;
    const pulse = 1 + Math.sin(ren.animTime * 4.5) * 0.008;
    ren.hoverRangeRing.visible = true;
    ren.hoverRangeRing.position.set(hr.x, rGy + 0.064, hr.y);
    ren.hoverRangeRing.scale.setScalar(hr.radius * pulse);
    ren.hoverRangeRing.userData.edge.material.color.setHex(hr.colorHex);
    ren.hoverRangeRing.userData.edge.material.opacity = hr.opacity;
    ren.hoverRangeRing.userData.fill.material.color.setHex(hr.colorHex);
    ren.hoverRangeRing.userData.fill.material.opacity = hr.opacity * 0.11;
  } else if (ren.hoverRangeRing) {
    ren.hoverRangeRing.visible = false;
  }

  // PR #45 多建筑并行 3D 战术集结旗杆信标（支持同时选中兵营+车厂等全部产线；移动端展开步兵/载具抽屉时同步预览集结点）
  const rallyProds = [];
  if (game.selection?.size) {
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (e?.kind === 'building' && !e.dead && e.side === w.localSide && e.rally) rallyProds.push(e);
      if (rallyProds.length >= 8) break;
    }
  }
  const mobDrawerOpen = typeof document !== 'undefined' && document.body?.classList?.contains('mobile-drawer-open');
  if (!rallyProds.length && mobDrawerOpen && !w.observing) {
    for (const b of w.buildingsOf(w.localSide)) {
      if (!b.dead && b.rally && (b.type === 'barracks' || b.type === 'factory')) rallyProds.push(b);
      if (rallyProds.length >= 4) break;
    }
  }
  ren.rallyPool ??= [];
  const RALLY_SEGS = 12;
  const groundAtH = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
  for (let i = 0; i < rallyProds.length; i++) {
    const b = rallyProds[i];
    let slot = ren.rallyPool[i];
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
      ren.scene.add(line, beacon);
      slot = { line, lineMat, beacon, flag, flagMat, tipMat, ring, ringMat };
      ren.rallyPool.push(slot);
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
    const mobBeaconMul = (ren._mobileOptimized || (ren.vh > 0 && ren.vh < 460)) ? 1.4 : 1;
    slot.beacon.scale.setScalar(mobBeaconMul);
    slot.flag.rotation.y = ren.animTime * 0.45 + Math.sin(ren.animTime * 4.8 + i * 1.4) * 0.28;
    const rPulse = 0.92 + 0.16 * (0.5 + 0.5 * Math.sin(ren.animTime * 5.2 + i));
    slot.ring.scale.setScalar(rPulse);
    slot.ringMat.opacity = 0.46 + 0.30 * (0.5 + 0.5 * Math.sin(ren.animTime * 5.2 + i));
  }
  for (let i = rallyProds.length; i < ren.rallyPool.length; i++) {
    ren.rallyPool[i].line.visible = ren.rallyPool[i].beacon.visible = false;
  }

  // PR #44 商业级超武瞄准全息标尺：阵营分色（蓝军离子炮天顶轨道锁定柱 / 红军核弹辐射三叶警告环）、贴合高地地形与旋转准星
  if (game.superTargeting && game.mouseTile) {
    const R = ECON.super.radius;
    const isNuke = w.sides?.[w.localSide]?.faction === 'enemy';
    if (!ren.superAimRing) {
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
      ren.superAimRing = g;
      ren.scene.add(g);
    }
    const u = ren.superAimRing.userData;
    const priHex = isNuke ? 0xff5a36 : 0x5ef2ff;
    const accHex = isNuke ? 0xffd252 : 0xd8fbff;
    u.priMat.color.setHex(priHex);
    u.accMat.color.setHex(accHex);
    u.fillMat.color.setHex(priHex);
    u.beamMat.color.setHex(priHex);
    const ax = game.mouseTile.tx + 0.5, az = game.mouseTile.ty + 0.5;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(ax, az)) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 6.5);
    ren.superAimRing.visible = true;
    ren.superAimRing.position.set(ax, gy + 0.09, az);
    ren.superAimRing.scale.set(1 + pulse * 0.024, 1, 1 + pulse * 0.024);
    u.spinGroup.rotation.y = ren.animTime * (isNuke ? -0.95 : 0.85);
    u.beamMat.opacity = (isNuke ? 0.11 : 0.16) + pulse * 0.06;
  } else if (ren.superAimRing) {
    ren.superAimRing.visible = false;
  }

  // PR #44 商业级指挥官支援技能瞄准标尺（F2/F3/F4：贴合地形、纤细外框+旋转内环+十字准星+F4 空袭/炮击航向箭头走廊）
  if (game.powerTarget && game.mouseTile && POWERS[game.powerTarget]) {
    const pdef = POWERS[game.powerTarget];
    if (!ren.powerAimRing) {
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
      ren.powerAimRing = g;
      ren.scene.add(g);
    }
    const u = ren.powerAimRing.userData;
    const hex = parseInt(pdef.color.slice(1), 16);
    u.ringMat.color.setHex(hex);
    u.fillMat.color.setHex(hex);
    u.arcMat.color.setHex(game.powerTarget === 'barrage' ? 0xffd268 : 0xe4fcff);
    const ax = game.mouseTile.tx + 0.5, az = game.mouseTile.ty + 0.5;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(ax, az)) : 0;
    ren.powerAimRing.visible = true;
    ren.powerAimRing.position.set(ax, gy + 0.09, az);
    const pulse = 1 + Math.sin(ren.animTime * 6) * 0.02;
    ren.powerAimRing.scale.set(pdef.radius * pulse, 1, pdef.radius * pulse);
    u.spinArcs.rotation.y = ren.animTime * 1.1;
    const isStrike = game.powerTarget === 'airstrike' || game.powerTarget === 'barrage';
    u.runway.visible = isStrike;
    if (isStrike) {
      u.runway.rotation.y = -Math.PI / 4; // 沿斜向低空掠袭航向对齐
    }
  } else if (ren.powerAimRing) {
    ren.powerAimRing.visible = false;
  }

  // Shift 队列航线：选中单位当前指令 + 排队点连线（职业玩家刚需）
  ren.syncQueueLines(game, w);
  // V83 选中地面步兵时，在可见弹坑周围亮起英雄连风格翡翠掩体环（已进驻高亮，零纹理分配）
  ren.syncPersistentCraters(w);
  ren.syncCraterCoverOverlay(game, w);

  // 真 3D 全息放置幽灵 + 防御塔/修理厂射程预览环 + V236 敌方防御塔火力威胁高亮警告
  ren._ghostThreatRings = null;
  if (ren.ghostRoot && item && game.mouseTile && (!w.rift || w.inBuildRange(w.localSide, item, game.mouseTile.tx, game.mouseTile.ty))) {
    const def = BUILDINGS[item];
    const ok = w.canPlace(w.localSide, item, game.mouseTile.tx, game.mouseTile.ty);
    const cx = game.mouseTile.tx + def.w / 2, cy = game.mouseTile.ty + def.h / 2;
    const gGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(cx, cy)) : 0;
    const syn = computePlacementSynergy(w, w.localSide, item, game.mouseTile.tx, game.mouseTile.ty);
    const underFire = !!(ok && syn?.hostileTurrets?.length);
    const color = !ok ? 0xff5550 : underFire ? 0xffa23a : 0x4df7a8;
    const blink = 0.28 + Math.sin(performance.now() / 150) * 0.07;
    ren.ensureGhostModel(item);
    ren.ghostHoloMat.color.setHex(color);
    ren.ghostHoloMat.opacity = blink;
    ren.ghostPad.material.color.setHex(color);
    ren.ghostEdge.material.color.setHex(color);
    ren.ghostPad.scale.set(def.w, def.h, 1);
    ren.ghostEdge.scale.set(def.w, 1, def.h);
    ren.ghostRoot.position.set(cx, gGy, cy);
    if (syn?.hostileTurrets?.length) {
      ren._ghostThreatRings = syn.hostileTurrets;
    }
    // 放防御塔/修理厂时同步显示射程圈（高地自动按 ×1.15 扩展预览！）
    const baseRange = def.weapon && WEAPONS[def.weapon] ? WEAPONS[def.weapon].range : def.repair ? ECON.repair.radius : 0;
    const range = baseRange > 0 && syn?.highGround ? +(baseRange * TERRAIN_RULES.highGround.rangeMul).toFixed(2) : baseRange;
    if (range > 0) {
      ren.ghostRange.visible = true;
      ren.ghostRange.scale.setScalar(range);
      ren.ghostRange.material.color.setHex(ok ? (underFire ? 0xffa23a : syn?.highGround ? 0x5effd4 : def.repair ? 0x57e8ff : 0x7ee787) : 0xff5550);
    } else {
      ren.ghostRange.visible = false;
    }
    ren.ghostRoot.visible = true;
    // V115+V236: 渲染 3D 协同与威胁预警连线（敌塔火力覆盖红线优先 + 光棱串联 / 精炼矿脉 / 英雄超频）
    if (ren.ghostLinkGroup && ren._ghostLinks) {
      const targets = [];
      for (const ht of (syn?.hostileTurrets || []).slice(0, 2)) targets.push({ x: ht.x, y: ht.y, style: 'threat', lift: 1.05 });
      for (const p of (syn?.prismLinks || [])) targets.push({ x: p.x, y: p.y, style: 'prism', lift: 1.1 });
      if (syn?.oreLink) targets.push({ x: syn.oreLink.x, y: syn.oreLink.y, style: 'ore', lift: 0.25 });
      for (const o of (syn?.overchargeLinks || [])) targets.push({ x: o.x, y: o.y, style: 'boost', lift: 0.75 });
      const pulse = 1 + Math.sin(ren.animTime * 6.5) * 0.14;
      for (let i = 0; i < ren._ghostLinks.length; i++) {
        const slot = ren._ghostLinks[i];
        const t = targets[i];
        if (!t) { slot.line.visible = slot.ring.visible = false; continue; }
        const st = ren._ghostLinkMats[t.style] || ren._ghostLinkMats.prism;
        const tGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(t.x, t.y)) : 0;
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
      ren.ghostLinkGroup.visible = targets.length > 0;
    }
  } else {
    if (ren.ghostRoot) ren.ghostRoot.visible = false;
    if (ren.ghostLinkGroup) ren.ghostLinkGroup.visible = false;
  }
  // 选中防御塔/修理厂 + V236 落基威胁敌塔射程环：在 ghostRoot 计算后即时同步，零帧延迟
  ren.syncRangeRings(game, w);
}

// ---------- V59 商业级指令航线 + 分语义色标落点信标（支持全指令类型：移/攻/倒车/劫车/驻防/修桥/焊修/巡逻/队列，变更瞬刷无延迟） ----------
export function syncQueueLines(ren, game, w) {
  if (!ren.qGroup) {
    ren.qGroup = new THREE.Group();
    ren.qGroup.frustumCulled = false;
    ren.scene.add(ren.qGroup);
    ren._qWpGeo = new THREE.RingGeometry(0.18, 0.30, 20);
    ren._qWpGeo.userData.shared = true;
    ren._qDotGeo = new THREE.CircleGeometry(0.10, 14);
    ren._qDotGeo.userData.shared = true;
    const mkLine = (color, opacity) => {
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      m.userData.shared = true;
      return m;
    };
    const mkWp = (color, opacity = 0.92) => {
      const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false });
      m.userData.shared = true;
      return m;
    };
    ren._qStyles = {
      move:    { line: mkLine(0x7ee787, 0.74), wp: mkWp(0x7ee787, 0.94) },
      attack:  { line: mkLine(0xff5e52, 0.86), wp: mkWp(0xff5e52, 0.96) },
      reverse: { line: mkLine(0xffb347, 0.84), wp: mkWp(0xffb347, 0.94) },
      repair:  { line: mkLine(0x4effc8, 0.84), wp: mkWp(0x4effc8, 0.94) },
      special: { line: mkLine(0xffd858, 0.86), wp: mkWp(0xffd858, 0.96) },
      patrol:  { line: mkLine(0x57d7e8, 0.82), wp: mkWp(0x57d7e8, 0.94) },
    };
    ren._qWpMat = ren._qStyles.move.wp;
    ren._qLineMat = ren._qStyles.move.line;
    ren._qAtkMat = ren._qStyles.attack.line;
    ren._qRepMat = ren._qStyles.repair.line;
    ren._qSpecMat = ren._qStyles.special.line;
    ren._qPatrolMat = ren._qStyles.patrol.line;
    ren._qHoldMat = mkWp(0x4da3ff, 0.92);
    ren._qGuardMat = mkWp(0xffc94d, 0.92);
    ren._qKeepMats = new Set([
      ren._qHoldMat, ren._qGuardMat,
      ...Object.values(ren._qStyles).flatMap(s => [s.line, s.wp]),
    ]);
    ren._qTick = 2;
    ren._qLastSig = '';
    ren._qLinePool = [];
    ren._qRingPool = [];
    ren._qDotPool = [];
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
  const dirty = sig !== ren._qLastSig;
  if (!dirty && (++ren._qTick % 3 !== 0)) return;
  ren._qLastSig = sig;
  const g = ren.qGroup;
  let lineIdx = 0, ringIdx = 0, dotIdx = 0;
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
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
    let line = ren._qLinePool[lineIdx++];
    if (!line) {
      const cap = Math.max(16, count);
      const geo = new THREE.BufferGeometry();
      const arr = new Float32Array(cap * 3);
      const attr = new THREE.BufferAttribute(arr, 3);
      geo.setAttribute('position', attr);
      line = new THREE.Line(geo, mat);
      line.renderOrder = 7;
      line.frustumCulled = false;
      ren._qLinePool.push(line);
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
    let ring = ren._qRingPool[ringIdx++];
    if (!ring) {
      ring = new THREE.Mesh(ren._qWpGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 7;
      ren._qRingPool.push(ring);
      g.add(ring);
    }
    ring.material = mat;
    ring.position.set(x, gy, y);
    ring.scale.setScalar(scale);
    ring.visible = true;
    return ring;
  };
  const acquireDot = (x, gy, y, mat, scale = 1) => {
    let dot = ren._qDotPool[dotIdx++];
    if (!dot) {
      dot = new THREE.Mesh(ren._qDotGeo, mat);
      dot.rotation.x = -Math.PI / 2;
      dot.renderOrder = 7;
      ren._qDotPool.push(dot);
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
          const st = ren._qStyles.attack;
          acquireLine(samplePathCoords([{ x: e.x, y: e.y }, { x: ft.x, y: ft.y }], 0.20), st.line);
          addBeacon({ x: ft.x, y: ft.y }, st.wp, 1.25);
        }
      }
      continue;
    }
    if (e.kind !== 'unit') continue;
    // 固守/警戒画锚点圈（蓝=固守 / 琥珀=警戒，贴合高地地形）
    if (e.order?.type === 'hold' || e.order?.type === 'guard') {
      acquireRing(e.order.x, groundAt(e.order.x, e.order.y) + 0.10, e.order.y, e.order.type === 'hold' ? ren._qHoldMat : ren._qGuardMat, 2.6);
      continue;
    }
    // 巡逻画双端点青色贴地连线 + 双信标
    if (e.order?.type === 'patrol') {
      const pA = { x: e.order.x1, y: e.order.y1 }, pB = { x: e.order.x2, y: e.order.y2 };
      acquireLine(samplePathCoords([pA, pB], 0.15), ren._qStyles.patrol.line);
      addBeacon(pA, ren._qStyles.patrol.wp);
      addBeacon(pB, ren._qStyles.patrol.wp);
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
      const st = ren._qStyles[leg.style] || ren._qStyles.move;
      acquireLine(samplePathCoords([prev, leg.pt], 0.14), st.line);
      addBeacon(leg.pt, st.wp, leg.style === 'special' || leg.style === 'attack' ? 1.15 : 1.0);
      prev = leg.pt;
    }
  }
  for (let i = lineIdx; i < ren._qLinePool.length; i++) ren._qLinePool[i].visible = false;
  for (let i = ringIdx; i < ren._qRingPool.length; i++) ren._qRingPool[i].visible = false;
  for (let i = dotIdx; i < ren._qDotPool.length; i++) ren._qDotPool[i].visible = false;
}

// ---------- PR #18 池化零分配 3D 射程圈（选中防御塔/修理厂 + 远程/单选作战单位 + 悬停敌方炮塔威胁半径） ----------
export function syncRangeRings(ren, game, w) {
  if (!ren.rrPool) {
    ren.rrPool = [];
    ren._rrGeo = new THREE.RingGeometry(0.992, 1.0, 96);
    ren._rrGeo.userData.shared = true;
    ren._rrFillGeo = new THREE.CircleGeometry(0.992, 64);
    ren._rrFillGeo.userData.shared = true;
  }
  const specs = [];
  const selList = [];
  if (!game.formationDrag?.slots?.length) {
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (e && !e.dead && e.side === w.localSide) selList.push(e);
    }
  }
  const longRange = LONG_RANGE_UNITS;
  const pureSapper = selList.length > 0 && selList.every(x => x.kind === 'unit' && UNITS[x.type]?.capture);
  for (const e of selList) {
    const groundY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(e.x, e.y)) : 0;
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
      for (const hr of computeHeroAuraAndSkillRings(w, e, !!game.hoverHeroSkill, pureSapper)) {
        specs.push({ x: e.x, y: e.y, h: groundY, r: hr.r, color: hr.color, op: hr.op, fillOp: hr.fillOp });
      }
    }
    if (specs.length >= 16) break;
  }
  // 悬停可见敌方防御塔/驻防地堡/易爆油料堆：V200 仅在 hoverRangeRing 未渲染时兜底，彻底杜绝双圈重绘与半径冲突
  const hov = (!ren.hoverRangeRing?.visible && game.hoverId != null) ? w.entities.get(game.hoverId) : null;
  if (hov && !hov.dead && hov.kind === 'building' && visibleToPlayer(w, hov)) {
    const hY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(hov.x, hov.y)) : 0;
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
  if (ren._ghostThreatRings?.length) {
    for (const ht of ren._ghostThreatRings.slice(0, 4)) {
      const hY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(ht.x, ht.y)) : 0;
      specs.push({ x: ht.x, y: ht.y, h: hY, r: ht.range, color: 0xff524a, op: 0.62, fillOp: 0.065 });
    }
  }
  if (game.hoverHudIds?.size > 0) {
    const pulse = 0.5 + 0.5 * Math.sin((ren.animTime || 0) * 7.5);
    let added = 0;
    for (const hid of game.hoverHudIds) {
      const he = w.entities.get(hid);
      if (!he || he.dead || !visibleToPlayer(w, he)) continue;
      const hY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(he.x, he.y)) : 0;
      const rad = he.kind === 'building'
        ? Math.max(1.45, Math.max(he.w || 2, he.h || 2) * 0.72)
        : Math.max(1.08, (he.r || 0.55) * 2.0);
      specs.push({ x: he.x, y: he.y, h: hY, r: rad * (0.96 + 0.08 * pulse), color: 0xffe066, op: 0.78 + 0.2 * pulse, fillOp: 0.14 + 0.06 * pulse });
      if (++added >= 16) break;
    }
  }

  for (let i = 0; i < specs.length; i++) {
    let item = ren.rrPool[i];
    if (!item) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(
        ren._rrGeo,
        new THREE.MeshBasicMaterial({ color: 0x7ee787, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 6;
      const fill = new THREE.Mesh(
        ren._rrFillGeo,
        new THREE.MeshBasicMaterial({ color: 0x7ee787, side: THREE.DoubleSide, transparent: true, opacity: 0.04, depthWrite: false }),
      );
      fill.rotation.x = -Math.PI / 2;
      fill.renderOrder = 5;
      g.add(fill, ring);
      ren.scene.add(g);
      item = { g, ring, fill };
      ren.rrPool.push(item);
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
  for (let i = specs.length; i < ren.rrPool.length; i++) ren.rrPool[i].g.visible = false;
}

