// PR #30 独立战场破坏、建造脚手架与城市标线渲染子系统（从 renderer.js 抽离瘦身，高内聚零泄露）
// 包含：
// 1) WreckManager：真实克隆炭化 3D 坦克残骸、破甲炽红熔口、四角军标与持续青烟
// 2) updateTurretPopFx：重坦/天启/光棱殉爆炮塔崩飞旋转、弹药架冲天火柱、地形回弹尘环与落坑
// 3) ConstructionRigSystem：建筑落地 0.8s 全息线框脚手架、上升激光扫描环与高频电焊火花
// 4) buildUrbanRoadOverlay：废墟都市大道白色虚线车道、十字斑马线与路缘警示标线

import * as THREE from '../../vendor/three.module.min.js';
import { buildUnitModel, makeWreck } from './models.js';
import { optimizeStaticMeshes } from '../engine/render3d/meshOptimizer.js';
import { isHeroSharedTexture } from './heroModels.js';
import { canCombatUnitScrap } from '../sim/tricks.js';
import { spawnCookoffJet } from './weaponVfx.js';
import { applyWorldFog } from './terrain.js';
import { hasFullVision } from '../sim/visibility.js';

function disposeGroupClean(scene, g) {
  if (!g) return;
  scene?.remove(g);
  g.traverse(m => {
    if (!m.isMesh && !m.isLineSegments) return;
    if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
    if (Array.isArray(m.material)) {
      m.material.forEach(mt => {
        if (!mt) return;
        if (mt.map && !mt.map.userData?.shared && !isHeroSharedTexture(mt.map)) mt.map.dispose();
        if (!mt.userData?.shared) mt.dispose();
      });
    } else if (m.material) {
      if (m.material.map && !m.material.map.userData?.shared && !isHeroSharedTexture(m.material.map)) m.material.map.dispose();
      if (!m.material.userData?.shared) m.material.dispose();
    }
  });
}

// 1) 真实炭化 3D 战损残骸管理器
export class WreckManager {
  constructor(scene) {
    this.scene = scene;
    this.meshes = new Map();
    this._bracketTex = null;
  }

  _ensureBracketTex() {
    if (this._bracketTex || typeof document === 'undefined') return this._bracketTex;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    c.strokeStyle = 'rgba(255, 214, 108, 0.92)';
    c.lineWidth = 3.2;
    c.lineCap = 'square';
    const pad = 16, arm = 18;
    for (const [x, y, dx, dy] of [[pad, pad, 1, 1], [128 - pad, pad, -1, 1], [pad, 128 - pad, 1, -1], [128 - pad, 128 - pad, -1, -1]]) {
      c.beginPath();
      c.moveTo(x + dx * arm, y); c.lineTo(x, y); c.lineTo(x, y + dy * arm);
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData = { shared: true };
    this._bracketTex = tex;
    return tex;
  }

  sync({ world, selection, groundAt, animTime, animDt, particles, spawnScorch }) {
    this._ensureBracketTex();
    let salvagerSelected = false;
    for (const sid of selection || []) {
      const su = world.entities.get(sid);
      if (su && (su.type === 'engineer' || su.type === 'harvester' || canCombatUnitScrap(su))) { salvagerSelected = true; break; }
    }
    const liveWrecks = new Set();
    for (const wk of world.wrecks || []) {
      const seen = hasFullVision(world) || world.fog[world.idx(Math.floor(wk.x), Math.floor(wk.y))] === 2;
      if (!seen) continue;
      liveWrecks.add(wk.id);
      let m = this.meshes.get(wk.id);
      if (!m) {
        const g = new THREE.Group();
        const idNum = Number(wk.id);
        const yaw = Number.isFinite(idNum) ? ((idNum * 2.13) % (Math.PI * 2)) : 0.65;
        let wreckModel;
        try {
          wreckModel = buildUnitModel(wk.unitType || 'tyrant', wk.side || 'enemy');
        } catch {
          wreckModel = makeWreck(true);
        }
        wreckModel.traverse(ch => {
          if (!ch.isMesh) return;
          const oldMats = Array.isArray(ch.material) ? ch.material : (ch.material ? [ch.material] : []);
          const firstMat = oldMats[0];
          const origCol = firstMat?.color ? firstMat.color.clone() : new THREE.Color(0x555555);
          for (const mt of oldMats) {
            if (!mt) continue;
            if (mt.map && !mt.map.userData?.shared && !isHeroSharedTexture(mt.map)) mt.map.dispose();
            if (!mt.userData?.shared) mt.dispose();
          }
          origCol.multiplyScalar(0.24).lerp(new THREE.Color(0x1b1918), 0.55);
          ch.material = new THREE.MeshStandardMaterial({ color: origCol, roughness: 0.91, metalness: 0.36 });
          ch.castShadow = true;
          ch.receiveShadow = true;
        });
        wreckModel.position.y = Math.min(wreckModel.position.y, 0.04);
        wreckModel.rotation.set(0.06, yaw, -0.11);
        if (wreckModel.userData?.turret) {
          wreckModel.userData.turret.rotation.y += 0.52;
          wreckModel.userData.turret.rotation.z += 0.16;
          wreckModel.userData.turret.position.x += 0.08;
        }
        // 炭化残骸为纯静态尸骸：清空动画挂点引用并合并为单网格（~20 Draw Calls -> 1 Draw Call）
        wreckModel.traverse(n => { if (n.userData && Object.keys(n.userData).length) n.userData = {}; });
        optimizeStaticMeshes(wreckModel, { dynamicNamePattern: null, shouldSkip: () => false });
        g.add(wreckModel);
        const emberMat = new THREE.MeshBasicMaterial({ color: 0xff621e, transparent: true, opacity: 0.85 });
        for (const [ex, ey, ez, sx, sz] of [[0.06, 0.28, 0.02, 0.14, 0.08], [-0.14, 0.24, -0.06, 0.10, 0.06]]) {
          const crack = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.04, sz), emberMat);
          crack.userData._ownGeo = true;
          crack.position.set(ex, ey, ez);
          crack.rotation.y = yaw + 0.5;
          g.add(crack);
        }
        const brkSize = (wk.unitType === 'apoc' || wk.unitType === 'titan' || wk.unitType === 'carrier' || wk.unitType === 'kirov') ? 2.18 : 1.78;
        const bracket = new THREE.Mesh(
          new THREE.PlaneGeometry(brkSize, brkSize),
          new THREE.MeshBasicMaterial({ map: this._bracketTex, transparent: true, opacity: 0.32, depthWrite: false }),
        );
        bracket.userData._ownGeo = true;
        bracket.rotation.x = -Math.PI / 2;
        bracket.position.y = 0.06;
        bracket.renderOrder = 6;
        g.add(bracket);
        g.userData = { bracket, smT: 0 };
        spawnScorch?.(wk.x, wk.y, 1.35, true);
        this.scene.add(g);
        this.meshes.set(wk.id, g);
        m = g;
      }
      const gy = groundAt(wk.x, wk.y);
      m.position.set(wk.x, gy, wk.y);
      const targetOp = salvagerSelected ? 0.68 : 0.26;
      const phase = Number.isFinite(Number(wk.id)) ? Number(wk.id) : 1;
      m.userData.bracket.material.opacity = targetOp + Math.sin(animTime * 3.2 + phase) * 0.06;
      if (animDt > 0 && (m.userData.smT -= animDt) <= 0) {
        m.userData.smT = 0.24 + Math.random() * 0.18;
        particles?.spawn?.({
          layer: 'smoke', x: wk.x + (Math.random() - 0.5) * 0.26, y: gy + 0.36, z: wk.y + (Math.random() - 0.5) * 0.26,
          vx: 0.28 + (Math.random() - 0.5) * 0.18, vy: 0.85 + Math.random() * 0.35, vz: (Math.random() - 0.5) * 0.18,
          life: 1.45, size: 0.24, sizeEnd: 0.82, col0: 0x262321, col1: 0x11100f, alpha: 0.44,
        });
      }
    }
    for (const [id, m] of this.meshes) {
      if (!liveWrecks.has(id)) {
        disposeGroupClean(this.scene, m);
        this.meshes.delete(id);
      }
    }
  }

  reset() {
    for (const m of this.meshes.values()) disposeGroupClean(this.scene, m);
    this.meshes.clear();
  }

  dispose() {
    this.reset();
    this._bracketTex?.dispose?.();
    this._bracketTex = null;
  }
}

// 2) 重坦/天启/光棱殉爆炮塔崩飞演出（含二次落地弹跳、冲击烟环与炽热弹药柱）
export function updateTurretPopFx(f, a, { scene, particles, debris, groundAt, animDt, spawnScorch, addShake }) {
  if (!f._mesh) {
    const gy0 = groundAt ? groundAt(f.x, f.y) : 0;
    spawnCookoffJet(particles, f.x, f.y, gy0);
    debris?.burst(f.x, gy0 + 0.48, f.y, f.unitType === 'apoc' ? 11 : 7, 1.25, true);
    const g = new THREE.Group();
    const isApoc = f.unitType === 'apoc';
    const isPrism = f.unitType === 'prism';
    const scale = isApoc ? 1.32 : 1.04;
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1b2128, roughness: 0.78, metalness: 0.58,
      emissive: isPrism ? 0x1c789c : 0x6b1d06, emissiveIntensity: 0.42,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * scale, 0.32 * scale, 0.21 * scale, 6), darkMat);
    body.scale.set(1.25, 1, 0.95);
    const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.18 * scale, 0.14 * scale, 0.24 * scale), darkMat);
    mantlet.position.set(0.26 * scale, 0.02, 0);
    g.add(body, mantlet);
    if (isApoc) {
      for (const zOff of [-0.11, 0.11]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.052, 0.96, 8), darkMat);
        b.rotation.z = -Math.PI / 2; b.position.set(0.64, 0.03, zOff);
        g.add(b);
      }
    } else if (isPrism) {
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshBasicMaterial({ color: 0x7ef7ff }),
      );
      crystal.position.set(0.22, 0.14, 0);
      g.add(crystal);
    } else {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.80, 8), darkMat);
      barrel.rotation.z = -Math.PI / 2; barrel.position.set(0.56, 0.02, 0);
      g.add(barrel);
    }
    const seed = Math.abs(Math.sin(f.x * 12.9898 + f.y * 78.233)) * 6.283;
    f._vx = Math.cos(seed) * (isApoc ? 2.6 : 2.1);
    f._vz = Math.sin(seed) * (isApoc ? 2.6 : 2.1);
    f._rx = 7.4 + (seed % 3.6);
    f._rz = 5.8 + (seed % 4.2);
    f._bounced = false;
    f._mesh = g;
    scene.add(g);
    if (isApoc) addShake?.(0.32);
  }
  const k = 1 - a; // 0 -> 1
  const tx = f.x + f._vx * k;
  const tz = f.y + f._vz * k;
  const gy = groundAt ? groundAt(tx, tz) : 0;
  // 主抛物线（0..0.76）+ 一次物理弹跳（0.76..1.0）
  let relY;
  if (k < 0.76) {
    const u = k / 0.76;
    relY = 0.45 + 4.4 * u * (1 - u) * 3.1;
  } else {
    if (!f._bounced) {
      f._bounced = true;
      particles?.ring?.(tx, tz, 0.15, 1.35, 0xffa652, 0.34);
      spawnScorch?.(tx, tz, 0.85, false);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        particles?.spawn?.({
          x: tx, y: gy + 0.18, z: tz,
          vx: Math.cos(ang) * 1.6, vy: 1.2 + Math.random() * 1.1, vz: Math.sin(ang) * 1.6,
          life: 0.38, size: 0.14, sizeEnd: 0.03, col0: 0xffd27a, col1: 0xff5a18, alpha: 0.9, grav: -5.2,
        });
      }
    }
    const b = (k - 0.76) / 0.24;
    relY = 0.14 + Math.sin(b * Math.PI) * 0.65 * (1 - b * 0.5);
  }
  const y = gy + Math.max(0.14, relY);
  f._mesh.position.set(tx, y, tz);
  if (relY > 0.16) {
    f._mesh.rotation.x += animDt * f._rx * (f._bounced ? 0.45 : 1.0);
    f._mesh.rotation.z += animDt * f._rz * (f._bounced ? 0.45 : 1.0);
    if (animDt > 0 && (f._sm = (f._sm ?? 0) - animDt) <= 0) {
      f._sm = 0.055;
      particles?.spawn?.({
        layer: 'smoke', x: tx, y, z: tz,
        vy: 0.65, life: 0.58, size: 0.16, sizeEnd: 0.52, col0: 0xff9238, col1: 0x1a1816, alpha: 0.58,
      });
    }
  }
}

// 3) 建筑落地全息脚手架与激光扫描环系统（取代单调拉伸）
export class ConstructionRigSystem {
  constructor(scene) {
    this.scene = scene;
    this.rigs = new Map();
  }

  syncBuilding(e, gy, { isBlue = true, animDt = 0.016, particles = null } = {}) {
    if (!(e.buildAnim > 0)) {
      const existing = this.rigs.get(e.id);
      if (existing) {
        disposeGroupClean(this.scene, existing);
        this.rigs.delete(e.id);
      }
      return;
    }
    const p = 1 - e.buildAnim / (e.maxBuildAnim || 24);
    let rig = this.rigs.get(e.id);
    if (!rig) {
      const g = new THREE.Group();
      const bw = Math.max(1.2, (e.w || 2) * 0.94);
      const bd = Math.max(1.2, (e.h || 2) * 0.94);
      const bh = 1.65;
      const accent = isBlue ? 0x5eeeff : 0xff8a4c;
      const boxGeo = new THREE.BoxGeometry(bw, bh, bd);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const frame = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.62 }),
      );
      frame.userData._ownGeo = true;
      frame.position.y = bh * 0.5;
      const scanGeo = new THREE.PlaneGeometry(bw * 1.06, bd * 1.06);
      const scanMat = new THREE.MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false,
      });
      const scanPlane = new THREE.Mesh(scanGeo, scanMat);
      scanPlane.userData._ownGeo = true;
      scanPlane.rotation.x = -Math.PI / 2;
      scanPlane.renderOrder = 14;
      g.add(frame, scanPlane);
      g.userData = { frame, scanPlane, bw, bd, bh, sparkT: 0 };
      this.scene.add(g);
      this.rigs.set(e.id, g);
      rig = g;
    }
    const ud = rig.userData;
    rig.position.set(e.x, gy, e.y);
    const fade = p > 0.78 ? (1 - p) / 0.22 : 1;
    ud.frame.material.opacity = 0.58 * fade;
    ud.scanPlane.material.opacity = 0.28 * fade;
    ud.scanPlane.position.y = 0.08 + p * ud.bh;
    // 电焊火花沿扫描激光环四周爆出
    if (animDt > 0 && p < 0.88 && (ud.sparkT -= animDt) <= 0) {
      ud.sparkT = 0.055;
      const ang = p * Math.PI * 10 + (e.id % 7);
      const sx = e.x + Math.cos(ang) * ud.bw * 0.48;
      const sz = e.y + Math.sin(ang) * ud.bd * 0.48;
      particles?.spawn?.({
        x: sx, y: gy + ud.scanPlane.position.y, z: sz,
        vx: Math.cos(ang) * 1.4, vy: 1.5 + Math.random() * 1.2, vz: Math.sin(ang) * 1.4,
        life: 0.28, size: 0.11, sizeEnd: 0.02, col0: 0xffffff, col1: 0xffb84d, alpha: 0.96, grav: -5.5,
      });
    }
  }

  prune(liveEntities) {
    for (const [id, rig] of this.rigs) {
      const e = liveEntities.get(id);
      if (!e || e.dead || !(e.buildAnim > 0)) {
        disposeGroupClean(this.scene, rig);
        this.rigs.delete(id);
      }
    }
  }

  reset() {
    for (const rig of this.rigs.values()) disposeGroupClean(this.scene, rig);
    this.rigs.clear();
  }
}

// 4) 废墟都市道路标线贴花层（白色车道虚线、十字斑马线与路缘黄黑警示线）
export function buildUrbanRoadOverlay(world, heightAt, fogUniforms = null) {
  if (world.mapType !== 'urban' || typeof document === 'undefined') return null;
  const size = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  const sx = size / world.w, sy = size / world.h;
  c.clearRect(0, 0, size, size);

  // 主干十字大道双黄实线/白虚线 + 路缘标线
  const drawRoadMarkings = (x1, y1, x2, y2, wide = true) => {
    c.save();
    // 两侧路缘白线
    const horiz = Math.abs(y1 - y2) < 0.1;
    const halfW = (wide ? 2.35 : 1.35);
    c.strokeStyle = 'rgba(218, 228, 240, 0.36)';
    c.lineWidth = wide ? 2.4 : 1.6;
    c.setLineDash([]);
    for (const side of [-halfW, halfW]) {
      c.beginPath();
      if (horiz) { c.moveTo(x1 * sx, (y1 + side) * sy); c.lineTo(x2 * sx, (y2 + side) * sy); }
      else { c.moveTo((x1 + side) * sx, y1 * sy); c.lineTo((x2 + side) * sx, y2 * sy); }
      c.stroke();
    }
    // 中心虚线（主干道暖黄，辅道灰白）
    c.strokeStyle = wide ? 'rgba(244, 198, 92, 0.52)' : 'rgba(214, 226, 238, 0.34)';
    c.lineWidth = wide ? 2.6 : 1.8;
    c.setLineDash(wide ? [14, 11] : [9, 9]);
    c.beginPath();
    c.moveTo(x1 * sx, y1 * sy); c.lineTo(x2 * sx, y2 * sy);
    c.stroke();
    c.restore();
  };

  // 四段主干大道（避开中心广场 42..54）
  drawRoadMarkings(48, 14, 48, 42, true);
  drawRoadMarkings(48, 54, 48, 82, true);
  drawRoadMarkings(14, 48, 42, 48, true);
  drawRoadMarkings(54, 48, 82, 48, true);
  // 外环辅道
  drawRoadMarkings(31, 24, 31, 72, false);
  drawRoadMarkings(65, 24, 65, 72, false);
  drawRoadMarkings(24, 31, 72, 31, false);
  drawRoadMarkings(24, 65, 72, 65, false);

  // 中心市政广场四向白色人行斑马线
  c.fillStyle = 'rgba(232, 240, 248, 0.44)';
  for (let i = -2.0; i <= 2.0; i += 0.65) {
    // 南北向路口斑马线
    c.fillRect((48 + i - 0.16) * sx, 42.3 * sy, 0.32 * sx, 1.35 * sy);
    c.fillRect((48 + i - 0.16) * sx, 52.35 * sy, 0.32 * sx, 1.35 * sy);
    // 东西向路口斑马线
    c.fillRect(42.3 * sx, (48 + i - 0.16) * sy, 1.35 * sx, 0.32 * sy);
    c.fillRect(52.35 * sx, (48 + i - 0.16) * sy, 1.35 * sx, 0.32 * sy);
  }
  // 中央广场环岛虚线框
  c.strokeStyle = 'rgba(244, 198, 92, 0.42)';
  c.lineWidth = 2.6;
  c.setLineDash([10, 8]);
  c.strokeRect(43.6 * sx, 43.6 * sy, 8.8 * sx, 8.8 * sy);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = (typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile')) ? 4 : 8;
  const geo = new THREE.PlaneGeometry(world.w, world.h);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  if (fogUniforms) applyWorldFog(mat, fogUniforms);
  const mesh = new THREE.Mesh(geo, mat);
  const baseY = heightAt ? heightAt(48, 48) : 0;
  mesh.position.set(world.w * 0.5, baseY + 0.032, world.h * 0.5);
  mesh.renderOrder = 3;
  return mesh;
}
