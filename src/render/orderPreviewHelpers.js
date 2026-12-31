// Red Alert L4 3D Order Line Helpers, Range Spec, Build-Zone Mask, Click Markers & Formation Drag Preview
// Acyclic sibling module re-exported by tacticalHelpers.js.

import * as THREE from '../../vendor/three.module.min.js';
import { T, BUILDINGS, WEAPONS, ECON, TERRAIN_RULES } from '../config.js';
import { effectiveRange } from '../sim/combat.js';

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
    const mobMul = (ren._mobileOptimized || (ren.vh > 0 && ren.vh < 460)) ? 1.45 : 1;
    ring.visible = true;
    ring.position.set(marker.x, gy + 0.07, marker.y);
    ring.scale.setScalar((0.5 + (1 - alpha) * 1.6) * mobMul);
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
