// Red Alert L4 3D Tactical Helpers, Order/Queue Lines, Range Rings, Pings, Telegraphs & Mines
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T, TICK_RATE, UNITS, BUILDINGS, WEAPONS, ECON, POWERS, TERRAIN_RULES } from '../config.js';
import { getLang, isEn } from '../i18n.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { effectiveRange } from '../sim/combat.js';
import { entityOnHighGround } from '../sim/terrainOps.js';
import { isMineVisibleTo } from '../sim/mines.js';
import { PING_KINDS } from '../sim/teamplay.js';
import { computePlacementSynergy, computeHoverRangeVisual, computeHeroAuraAndSkillRings, collectVisibleCraterCovers } from './tacticalUx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { buildSuperStrikeTelegraphSpec } from '../data/indicatorSpecs.js';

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


const LONG_RANGE_UNITS = new Set(['mlrs', 'longsword', 'sniper', 'prism', 'titan', 'carrier', 'aurora', 'gunship']);
const HEAVY_TELEGRAPH_WEPS = new Set(['cruise', 'kirovW', 'mlrsW']);

export function syncBuildZone(ren, item) {
  const w = ren.world;
  const CELL = 6;
  if (!ren.buildZoneCv) {
    ren._bzW = w.w; ren._bzH = w.h;
    ren.buildZoneCv = document.createElement('canvas');
    ren.buildZoneCv.width = w.w * CELL; ren.buildZoneCv.height = w.h * CELL;
    ren.buildZoneTex = new THREE.CanvasTexture(ren.buildZoneCv);
    ren.buildZoneTex.magFilter = THREE.NearestFilter;
    ren.buildZoneTex.minFilter = THREE.LinearFilter;
    ren.buildZonePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(w.w, w.h),
      new THREE.MeshBasicMaterial({ map: ren.buildZoneTex, transparent: true, opacity: 0.46, depthWrite: false }),
    );
    ren.buildZonePlane.rotation.x = -Math.PI / 2;
    ren.buildZonePlane.position.set(w.w / 2, 0.055, w.h / 2);
    ren.buildZonePlane.renderOrder = 4;
    ren.buildZonePlane.visible = false;
    ren.scene.add(ren.buildZonePlane);
  }
  if (!item) { ren.buildZonePlane.visible = false; ren._bzItem = null; return; }
  // 进入放置或每 90 tick（有新建筑落成会改变范围）重建高清格网蒙版
  if (ren._bzItem !== item || w.tickCount - (ren._bzTick ?? -999) >= 90) {
    ren._bzItem = item; ren._bzTick = w.tickCount;
    const c = ren.buildZoneCv.getContext('2d');
    c.clearRect(0, 0, ren.buildZoneCv.width, ren.buildZoneCv.height);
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
    ren.buildZoneTex.needsUpdate = true;
  }
  // 鼠标在地图上主动选址时清晰可见，移回 HUD/激战态时自动柔化不抢戏
  ren.buildZonePlane.material.opacity = ren.game?.mouseTile ? 0.50 : 0.28;
  ren.buildZonePlane.visible = true;
}

export function syncMarkers(ren) {
  const { markers, paused } = ren.game;
  let count = 0;
  for (const marker of markers) {
    if (!paused) marker.ttl--;
    if (marker.ttl <= 0) continue;
    let ring = ren.markerPool[count];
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
      ren.markerPool.push(ring);
      ren.scene.add(ring);
    }
    const alpha = marker.ttl / marker.max;
    const colorHex = marker.type === 'attack' ? 0xff7b72
      : marker.type === 'patrol' ? 0x5ef2ff
      : marker.type === 'special' ? 0xffd65c
      : 0x7ee787;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(marker.x, marker.y)) : 0;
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
  for (let index = count; index < ren.markerPool.length; index++) ren.markerPool[index].visible = false;
}

// L2 共享几何体池与战场叠加层委托（实际实现已拆分至 entityIndicators.js / battlefieldOverlays.js）

export function syncFormationPreview(ren) {
  const drag = ren.game.formationDrag;
  if (!drag || !drag.slots?.length) {
    if (ren.formationGroup) ren.formationGroup.visible = false;
    return;
  }
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
  if (!ren.formationGroup) {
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
    ren.formationGroup = g;
    ren.formationLine = ribbon;
    ren.formationArcLine = arcLine;
    ren.formationArrow = arrowGroup;
    ren.formationSlots = [];
    ren.scene.add(g);
  }

  const isAttack = drag.mode === 'attackmove';
  const isArc = !!drag.arc;
  const pulse = 0.85 + 0.15 * Math.sin(ren.animTime * 8.5);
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
  if (isArc && ren.formationArcLine) {
    const fx = Math.cos(drag.facing ?? 0), fy = Math.sin(drag.facing ?? 0);
    const bow = Math.min(2.6, Math.max(0.75, len * 0.24));
    const attr = ren.formationArcLine.geometry.attributes.position;
    for (let i = 0; i < 17; i++) {
      const u = i / 16;
      const s = u * 2 - 1;
      const curve = (s * s - 0.5) * bow;
      const px = drag.x0 + dx * u + fx * curve;
      const py = drag.y0 + dy * u + fy * curve;
      attr.setXYZ(i, px, groundAt(px, py) + 0.14, py);
    }
    attr.needsUpdate = true;
    ren.formationArcLine.material.color.setHex(lineCol);
    ren.formationArcLine.material.opacity = 0.88 * pulse;
    ren.formationArcLine.visible = true;
    ren.formationLine.visible = false;
  } else {
    if (ren.formationArcLine) ren.formationArcLine.visible = false;
    ren.formationLine.visible = true;
    ren.formationLine.position.set(mx, midY, my);
    ren.formationLine.scale.set(len, 1, 1);
    ren.formationLine.rotation.z = Math.atan2(-dy, dx);
    ren.formationLine.material.color.setHex(lineCol);
    ren.formationLine.material.opacity = 0.52 * pulse;
  }

  // 中心朝向箭头
  ren.formationArrow.position.set(mx, midY + 0.02, my);
  ren.formationArrow.rotation.y = -(drag.facing ?? 0);
  ren.formationArrow.scale.setScalar(isArc ? 1.22 : 1.0);
  ren.formationArrow.userData.head.material.color.setHex(lineCol);
  ren.formationArrow.userData.shaft.material.color.setHex(lineCol);
  ren.formationArrow.userData.head.material.opacity = 0.88 * pulse;

  // 各单位分排全息槽位（最多 64 槽，按需扩容并复用）
  const count = Math.min(64, drag.slots.length);
  for (let i = 0; i < count; i++) {
    const slot = drag.slots[i];
    let marker = ren.formationSlots[i];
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
      ren.formationGroup.add(marker);
      ren.formationSlots.push(marker);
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
  for (let i = count; i < ren.formationSlots.length; i++) {
    ren.formationSlots[i].visible = false;
  }
  ren.formationGroup.visible = true;
}

// ---------- 标记/幽灵/集结 ----------
export function syncHelpers(ren) {
  const { game, world: w } = ren;
  const item = !w.observing && !game.blinkTarget && !game.novaTarget && !game.superTargeting && !game.powerTarget && w.sides[w.localSide]?.placing;
  ren.syncBuildZone(item);
  ren.syncMarkers();
  ren.syncFormationPreview();
  ren.syncTeamPings();
  ren.syncSmokeClouds();
  ren.syncDangerTelegraphs();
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

  // PR #45 多建筑并行 3D 战术集结旗杆信标（支持同时选中兵营+车厂等全部产线，抛物线贴地弧线 + 飘扬战术三角旗 + 落点发光环）
  const rallyProds = [];
  if (game.selection?.size) {
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (e?.kind === 'building' && !e.dead && e.side === w.localSide && e.rally) rallyProds.push(e);
      if (rallyProds.length >= 8) break;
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
    ren._qDotGeo = new THREE.CircleGeometry(0.10, 14);
    const mkLine = (color, opacity) => new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const mkWp = (color, opacity = 0.92) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false });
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
    ren._rrFillGeo = new THREE.CircleGeometry(0.992, 64);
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

// V207 战场持久 3D 立体炮弹坑（焦黑弹坑底盘 + 隆起土埂环 + 新坑 15s 余烬暗红微光，严格遵循战争迷雾与高地海拔，共享池零 WebGL 泄漏）

export function syncCraterCoverOverlay(ren, game, w) {
  const camDist = ren.viewCam?.dist ?? ren.cam?.dist ?? 24;
  const covers = camDist < 44 ? collectVisibleCraterCovers(w, game?.selection) : [];
  if (!covers.length) {
    if (ren.craterRingPool) for (const item of ren.craterRingPool) item.g.visible = false;
    return;
  }
  ren.craterRingPool ??= [];
  ren._craterRingGeo ??= new THREE.RingGeometry(0.86, 1.0, 28);
  ren._craterFillGeo ??= new THREE.CircleGeometry(0.86, 24);
  const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * 4.2);
  for (let i = 0; i < covers.length; i++) {
    let item = ren.craterRingPool[i];
    if (!item) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(
        ren._craterRingGeo,
        new THREE.MeshBasicMaterial({ color: 0x5effb8, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 6;
      const fill = new THREE.Mesh(
        ren._craterFillGeo,
        new THREE.MeshBasicMaterial({ color: 0x5effb8, side: THREE.DoubleSide, transparent: true, opacity: 0.08, depthWrite: false }),
      );
      fill.rotation.x = -Math.PI / 2;
      fill.renderOrder = 5;
      g.add(fill, ring);
      ren.scene.add(g);
      item = { g, ring, fill };
      ren.craterRingPool.push(item);
    }
    const c = covers[i];
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(c.x, c.y)) : 0;
    item.g.visible = true;
    item.g.position.set(c.x, gy + 0.085, c.y);
    item.g.scale.setScalar(c.r);
    item.ring.material.color.setHex(c.occupied ? 0x8affd2 : 0x46e89e);
    item.ring.material.opacity = c.occupied ? 0.78 : (0.40 + 0.16 * pulse);
    item.fill.material.color.setHex(c.occupied ? 0x7effcc : 0x3ad88e);
    item.fill.material.opacity = c.occupied ? 0.14 : (0.05 + 0.03 * pulse);
  }
  for (let i = covers.length; i < ren.craterRingPool.length; i++) ren.craterRingPool[i].g.visible = false;
}

// PR #26 3D 团战战术信号光柱 + 地面波纹 + 漂浮战术图标
export function syncTeamPings(ren) {
  const w = ren.world;
  ren.pingMeshes ??= new Map();
  const live = new Set();
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
  for (const p of w.pings || []) {
    if (!(w.spectating || w.replaying) && !w.allied(w.localSide, p.side)) continue;
    live.add(p.id);
    let g = ren.pingMeshes.get(p.id);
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
      ren.scene.add(g);
      ren.pingMeshes.set(p.id, g);
    }
    const gy = groundAt(p.x, p.y);
    const fade = Math.min(1, p.ttl / 40);
    const wave = ((ren.animTime * 1.6) % 1);
    g.position.set(p.x, gy, p.y);
    g.userData.ring.scale.setScalar(0.65 + wave * 1.65);
    g.userData.ring.material.opacity = (1 - wave) * 0.92 * fade;
    g.userData.beam.material.opacity = 0.36 * fade;
    g.userData.gem.position.y = 2.3 + Math.sin(ren.animTime * 5.2) * 0.25;
    g.userData.gem.rotation.y = ren.animTime * 2.4;
    g.userData.gem.material.opacity = 0.92 * fade;
    g.userData.badge.material.opacity = fade;
  }
  for (const [id, m] of ren.pingMeshes) {
    if (!live.has(id)) { ren.scene.remove(m); ren.disposeModel(m); ren.pingMeshes.delete(id); }
  }
}

// PR #26 3D 装甲战术烟雾遮蔽罩（蓝灰半透明穹顶 + 地面边环 + 持续翻涌浓烟粒子）
export function syncSmokeClouds(ren) {
  const w = ren.world;
  ren.smokeMeshes ??= new Map();
  const live = new Set();
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
  for (const c of w.smokeClouds || []) {
    const tx = Math.floor(c.x), ty = Math.floor(c.y);
    const seen = hasFullVision(w) || (c.side && w.allied(w.localSide, c.side))
      || (w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2);
    if (!seen) continue;
    live.add(c.id);
    let g = ren.smokeMeshes.get(c.id);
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
      ren.scene.add(g);
      ren.smokeMeshes.set(c.id, g);
    }
    const gy = groundAt(c.x, c.y);
    const fade = Math.min(1, c.ttl / 36);
    g.position.set(c.x, gy, c.y);
    g.userData.dome.material.opacity = 0.22 * fade;
    g.userData.rim.material.opacity = 0.58 * fade;
    if (ren.animDt > 0 && (g.userData.puffT -= ren.animDt) <= 0) {
      g.userData.puffT = 0.14;
      const a = Math.random() * Math.PI * 2, rr = Math.random() * (c.r * 0.72);
      ren.particles.spawn({
        layer: 'smoke',
        x: c.x + Math.cos(a) * rr, y: gy + 0.35 + Math.random() * 0.45, z: c.y + Math.sin(a) * rr,
        vx: (Math.random() - 0.5) * 0.35, vy: 0.28 + Math.random() * 0.28, vz: (Math.random() - 0.5) * 0.35,
        life: 0.95, size: 0.75, sizeEnd: 1.55, col0: 0xd0e8f4, col1: 0x6f8fa4, alpha: 0.48 * fade,
      });
    }
  }
  for (const [id, m] of ren.smokeMeshes) {
    if (!live.has(id)) { ren.scene.remove(m); ren.disposeModel(m); ren.smokeMeshes.delete(id); }
  }
}

// PR #26 高威胁来袭打击地面红色预警圈（超级武器 / 巡航导弹 / 基洛夫航弹 / 远程火箭弹可预判躲避）
export function syncDangerTelegraphs(ren) {
  const w = ren.world;
  ren.dangerPool ??= [];
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);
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
  for (const p of w.projectiles || []) {
    if (!HEAVY_TELEGRAPH_WEPS.has(p.weapon)) continue;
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
    let item = ren.dangerPool[i];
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
      ren.scene.add(g);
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
        ren.scene.add(labelSp);
      }
      item = { g, outer, inner, fill, beam, labelSp, lCv, lTex, lastLabel: '' };
      ren.dangerPool.push(item);
    }
    const a = alerts[i];
    const pulse = 0.72 + 0.28 * Math.sin(ren.animTime * 14);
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
  for (let i = alerts.length; i < ren.dangerPool.length; i++) {
    ren.dangerPool[i].g.visible = false;
    if (ren.dangerPool[i].labelSp) ren.dangerPool[i].labelSp.visible = false;
  }
}


export function syncMines(ren, w, groundAt) {
  if (!ren.mineMeshes) ren.mineMeshes = new Map();
  const live = new Set();
  const viewer = w.localSide;
  for (const m of w.mines || []) {
    live.add(m.id);
    const vis = isMineVisibleTo(w, m, viewer);
    let g = ren.mineMeshes.get(m.id);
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
      ren.scene.add(g);
      ren.mineMeshes.set(m.id, g);
    }
    if (!g) continue;
    g.visible = vis;
    if (vis) {
      const armed = (m.arm || 0) <= 0;
      const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * (armed ? 5.2 : 16) + m.id);
      g.userData.led.scale.setScalar(0.8 + pulse * 0.45);
      const mineObs = !!(w.spectating || w.replaying);
      const minePov = mineObs && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : viewer;
      g.userData.ring.visible = (mineObs && !w.observerVision) || w.allied(minePov, m.side);
      g.userData.ring.material.opacity = armed ? (0.16 + pulse * 0.14) : 0.38;
    }
  }
  for (const [id, g] of ren.mineMeshes) {
    if (!live.has(id)) {
      ren.scene.remove(g);
      ren.disposeModel(g);
      ren.mineMeshes.delete(id);
    }
  }
}

