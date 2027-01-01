// Red Alert L4 3D Battlefield Zone Overlays: Crater Cover, Team Pings, Smoke Clouds, Danger Telegraphs & Mines
// Acyclic sibling module re-exported by tacticalHelpers.js.

import * as THREE from '../../vendor/three.module.min.js';
import { TICK_RATE, WEAPONS } from '../config.js';
import { getLang, isEn } from '../i18n/i18n.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { isMineVisibleTo } from '../sim/mines.js';
import { PING_KINDS } from '../sim/teamplay.js';
import { collectVisibleCraterCovers } from '../sim/tacticalUx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { buildSuperStrikeTelegraphSpec } from '../data/indicatorSpecs.js';

const HEAVY_TELEGRAPH_WEPS = new Set(['cruise', 'kirovW', 'mlrsW']);

export function syncCraterCoverOverlay(ren, game, w) {
  const camDist = ren.viewCam?.dist ?? ren.cam?.dist ?? 24;
  const covers = camDist < 44 ? collectVisibleCraterCovers(w, game?.selection) : [];
  if (!covers.length) {
    if (ren.craterRingPool) for (const item of ren.craterRingPool) item.g.visible = false;
    return;
  }
  ren.craterRingPool ??= [];
  if (!ren._craterRingGeo) {
    ren._craterRingGeo = new THREE.RingGeometry(0.86, 1.0, 28);
    ren._craterRingGeo.userData.shared = true;
  }
  if (!ren._craterFillGeo) {
    ren._craterFillGeo = new THREE.CircleGeometry(0.86, 24);
    ren._craterFillGeo.userData.shared = true;
  }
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

const _livePings = new Set();
const _liveSmoke = new Set();
const _liveMines = new Set();

// PR #26 3D 团战战术信号光柱 + 地面波纹 + 漂浮战术图标
export function syncTeamPings(ren) {
  const w = ren.world;
  ren.pingMeshes ??= new Map();
  if (!w.pings?.length && !ren.pingMeshes.size) return;
  const live = _livePings;
  live.clear();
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
  if (!w.smokeClouds?.length && !ren.smokeMeshes.size) return;
  const live = _liveSmoke;
  live.clear();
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
  if (!w.mines?.length && !ren.mineMeshes.size) return;
  const live = _liveMines;
  live.clear();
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

// 3D 动态战略空投热点光圈（含实时占领进度条、争夺闪红与双语透明悬浮标牌，严格遵守资源释放）
export function syncDropZoneObjective(ren) {
  const w = ren.world;
  const obj = w?.activeObjective;
  if (!obj) {
    if (ren.dropZoneGroup) ren.dropZoneGroup.visible = false;
    return;
  }
  if (!ren.dropZoneGroup) {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd24d, side: THREE.DoubleSide, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = 0.08;
    outer.renderOrder = 8;
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd24d, side: THREE.DoubleSide, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.06;
    fill.renderOrder = 6;
    const prog = new THREE.Mesh(
      new THREE.RingGeometry(0.08, 0.90, 40),
      new THREE.MeshBasicMaterial({ color: 0x62f2ff, side: THREE.DoubleSide, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    prog.rotation.x = -Math.PI / 2;
    prog.position.y = 0.072;
    prog.renderOrder = 7;
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.22, 4.6, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe066, side: THREE.DoubleSide, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    spire.position.y = 2.3;
    spire.renderOrder = 10;
    let labelSp = null, labelCv = null, labelTex = null;
    if (typeof document !== 'undefined') {
      labelCv = document.createElement('canvas');
      labelCv.width = 320; labelCv.height = 56;
      labelTex = new THREE.CanvasTexture(labelCv);
      labelTex.colorSpace = THREE.SRGBColorSpace;
      labelSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      labelSp.scale.set(4.8, 0.84, 1);
      labelSp.position.y = 3.85;
      labelSp.renderOrder = 24;
      g.add(labelSp);
    }
    g.add(fill, prog, outer, spire);
    g.userData = { outer, fill, prog, spire, labelSp, labelCv, labelTex, lastSig: '' };
    ren.dropZoneGroup = g;
    ren.scene.add(g);
  }
  const g = ren.dropZoneGroup;
  const ud = g.userData;
  const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(obj.x, obj.y)) : 0;
  const pulse = 0.5 + 0.5 * Math.sin(ren.animTime * (obj.contested ? 11 : 4.2));
  const pct = Math.max(0, Math.min(100, Math.round((obj.progress / Math.max(1, obj.goal)) * 100)));
  const col = obj.contested
    ? 0xff5a45
    : obj.capturingSide
      ? (PAINT_HEX[w.paint(obj.capturingSide)] ?? 0x62f2ff)
      : 0xffd24d;
  g.visible = true;
  g.position.set(obj.x, gy, obj.y);
  ud.outer.scale.setScalar(obj.radius * (0.985 + pulse * 0.03));
  ud.outer.material.color.setHex(col);
  ud.outer.material.opacity = 0.65 + pulse * 0.30;
  ud.fill.scale.setScalar(obj.radius);
  ud.fill.material.color.setHex(col);
  ud.fill.material.opacity = obj.contested ? (0.14 + pulse * 0.08) : (0.08 + pulse * 0.04);
  ud.prog.visible = pct > 0;
  ud.prog.scale.setScalar(Math.max(0.05, obj.radius * (pct / 100)));
  ud.prog.material.color.setHex(col);
  ud.spire.material.color.setHex(col);
  ud.spire.material.opacity = 0.24 + pulse * 0.22;
  ud.spire.rotation.y = ren.animTime * 1.4;

  if (ud.labelCv && ud.labelTex) {
    const en = isEn();
    const sec = Math.max(0, Math.ceil((obj.ttl || 0) / TICK_RATE));
    const title = en ? (obj.reward === 'vault' ? 'WAR VAULT' : obj.reward === 'orbital' ? 'ORBITAL DROP' : 'OVERDRIVE') : obj.rewardZh;
    const state = obj.contested ? (en ? 'CONTESTED!' : '激战争夺!') : pct > 0 ? `${pct}%` : `${sec}s`;
    const sig = `${title}|${state}|${col}|${en ? 1 : 0}`;
    if (ud.lastSig !== sig) {
      ud.lastSig = sig;
      const c = ud.labelCv.getContext('2d');
      c.clearRect(0, 0, 320, 56);
      c.fillStyle = 'rgba(8,18,30,0.88)';
      c.beginPath();
      c.roundRect ? c.roundRect(10, 6, 300, 44, 10) : c.rect(10, 6, 300, 44);
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = `#${col.toString(16).padStart(6, '0')}`;
      c.stroke();
      c.font = '800 18px "PingFang SC", "SF Pro Display", system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#fff5cc';
      c.fillText(`✦ ${title} · ${state}`, 160, 28);
      ud.labelTex.needsUpdate = true;
    }
  }
}
