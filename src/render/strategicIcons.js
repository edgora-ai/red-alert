// V76 最高指挥官 / BAR 风格「战略高空缩放战术图标层」
// 当相机拉升至宏观战区视野（dist >= 40）时自动平滑淡入高辨识度 NATO/军工矢量兵种符号，
// 零每帧纹理分配（全共享缓存 + 对象池）、严守战争迷雾（绝不透视迷雾内敌军）、零 WebGL 重启泄漏。

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS, BUILDINGS } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { SIDE_COLORS } from './models.js';

export const STRATEGIC_ZOOM_START = 35;
export const STRATEGIC_ZOOM_FULL = 45;
const MAX_POOL = 320;
const MAX_HOTSPOTS = 6;

// V217: 战略高空视角实时战区热点雷达脉冲采集器（空间聚类防重叠，严守战争迷雾零穿雾）
export function collectStrategicHotspots(world) {
  if (!world) return [];
  const raw = [];
  for (const st of world.strikes || []) {
    if (st && Number.isFinite(st.x) && Number.isFinite(st.y)) {
      raw.push({ x: st.x, y: st.y, kind: 'super', color: 0xffb84d, r: 6.2, prio: 3 });
    }
  }
  const fullVis = !!(world.observing || world.replaying);
  for (const al of world.alerts || []) {
    if (!al || !Number.isFinite(al.x) || !Number.isFinite(al.y)) continue;
    if (!fullVis && al.side && !world.allied(world.localSide, al.side)) continue;
    raw.push({ x: al.x, y: al.y, kind: 'alert', color: 0xff5a48, r: 4.8, prio: 2 });
  }
  for (const e of world.entities?.values?.() || []) {
    if (e.dead || !visibleToPlayer(world, e)) continue;
    if ((e.flash || 0) > 0 || (e.recoil || 0) > 0) {
      raw.push({ x: e.x, y: e.y, kind: 'clash', color: 0xff7a44, r: 4.2, prio: 1 });
    }
  }
  raw.sort((a, b) => b.prio - a.prio);
  const out = [];
  for (const item of raw) {
    if (out.length >= MAX_HOTSPOTS) break;
    if (out.some(o => Math.hypot(o.x - item.x, o.y - item.y) < 8)) continue;
    out.push(item);
  }
  return out;
}

const HERO_TYPES = new Set(['vanguard', 'volkov', 'titan', 'apoc', 'falcon']);
const FLAG_AIR_TYPES = new Set(['kirov', 'carrier', 'gunship']);
const ARTY_TYPES = new Set(['mlrs', 'longsword', 'sniper', 'prism']);
const AA_TYPES = new Set(['hunter', 'sam']);
const ECON_TYPES = new Set(['harvester', 'engineer']);
const KEY_BLDS = new Set(['yard', 'factory', 'barracks', 'radar', 'refinery', 'derrick', 'uplink', 'bunker_civ', 'sam', 'laser', 'tesla', 'railgun', 'prism_tower', 'hospital', 'repair', 'npower']);

export function classifyStrategicRole(e) {
  if (!e || e.dead) return null;
  if (e.kind === 'building') {
    if (!KEY_BLDS.has(e.type)) return null;
    if (e.type === 'sam') return 'aa';
    if (e.type === 'laser' || e.type === 'tesla' || e.type === 'railgun' || e.type === 'prism_tower' || e.type === 'bunker_civ') return 'turret';
    if (e.type === 'derrick' || e.type === 'uplink' || e.type === 'refinery' || e.type === 'hospital' || e.type === 'repair' || e.type === 'npower') return 'econ';
    return 'hq';
  }
  if (e.type === 'mcv') return 'hq';
  if (e.isBoss || HERO_TYPES.has(e.type)) return 'hero';
  const def = UNITS[e.type];
  if ((def?.transportCap || 0) > 0) return 'transport';
  if (def?.fly) return 'air';
  if (AA_TYPES.has(e.type)) return 'aa';
  if (ARTY_TYPES.has(e.type)) return 'arty';
  if (ECON_TYPES.has(e.type)) return 'econ';
  if (def?.inf) return 'inf';
  return 'heavy';
}

function drawRoleGlyph(c, role, color, selected, offline = false, flagship = false, onHold = false, loaded = false) {
  const S = 64, cx = 32, cy = 32;
  c.clearRect(0, 0, S, S);
  // 选中态外发光白金框
  if (selected) {
    c.save();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 3.5;
    c.shadowColor = '#7cf6ff';
    c.shadowBlur = 10;
    c.beginPath();
    c.arc(cx, cy, 27, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  c.save();
  c.fillStyle = 'rgba(7, 15, 25, 0.86)';
  c.strokeStyle = color;
  c.lineWidth = 3.2;
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // 外轮廓底徽按兵种类别区分几何形状（色弱友好：双编码形状+颜色）
  c.beginPath();
  if (role === 'hero') {
    // 盾形徽章 + 金星
    c.moveTo(cx, 8); c.lineTo(54, 17); c.lineTo(50, 42); c.lineTo(cx, 56); c.lineTo(14, 42); c.lineTo(10, 17); c.closePath();
  } else if (role === 'air' && flagship) {
    // 空天旗舰（基洛夫 / 空天航母）：双翼金边重型箭翼徽标
    c.moveTo(cx, 6); c.lineTo(57, 36); c.lineTo(44, 48); c.lineTo(cx, 41); c.lineTo(20, 48); c.lineTo(7, 36); c.closePath();
  } else if (role === 'hq') {
    c.rect(11, 11, 42, 42);
  } else if (role === 'heavy') {
    c.moveTo(cx, 9); c.lineTo(55, cy); c.lineTo(cx, 55); c.lineTo(9, cy); c.closePath();
  } else if (role === 'air') {
    c.moveTo(cx, 8); c.lineTo(55, 45); c.lineTo(cx, 37); c.lineTo(9, 45); c.closePath();
  } else if (role === 'aa') {
    c.moveTo(cx, 9); c.lineTo(54, 51); c.lineTo(10, 51); c.closePath();
  } else if (role === 'econ') {
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const x = cx + Math.cos(a) * 22, y = cy + Math.sin(a) * 22;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
  } else if (role === 'turret') {
    c.moveTo(cx, 10); c.lineTo(52, 22); c.lineTo(52, 46); c.lineTo(12, 46); c.lineTo(12, 22); c.closePath();
  } else if (role === 'transport') {
    // V165 两栖气垫登陆艇 NATO 舰艇船体轮廓（梯形船身）
    c.moveTo(10, 24); c.lineTo(54, 24); c.lineTo(47, 46); c.lineTo(17, 46); c.closePath();
  } else {
    c.arc(cx, cy, 21, 0, Math.PI * 2);
  }
  c.fill();
  c.stroke();

  // 内部符号
  c.fillStyle = role === 'hero' ? '#ffe169' : color;
  c.strokeStyle = role === 'hero' ? '#ffe169' : '#f4fbff';
  c.lineWidth = 3.0;
  if (role === 'air' && flagship) {
    c.strokeStyle = '#ffe169';
    c.lineWidth = 2.6;
    c.stroke();
    c.fillStyle = '#ffe169';
    c.beginPath();
    c.moveTo(cx, 17); c.lineTo(41, 33); c.lineTo(cx, 29); c.lineTo(23, 33); c.closePath();
    c.fill();
  } else if (role === 'hero') {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 14 : 6.2;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath(); c.fill();
  } else if (role === 'heavy') {
    c.fillRect(cx - 10, cy - 6, 20, 12);
    c.fillStyle = '#ffffff';
    c.fillRect(cx - 6, cy - 2, 12, 4);
  } else if (role === 'arty') {
    c.beginPath();
    c.arc(cx, cy, 9, 0, Math.PI * 2);
    c.moveTo(cx - 14, cy); c.lineTo(cx + 14, cy);
    c.moveTo(cx, cy - 14); c.lineTo(cx, cy + 14);
    c.stroke();
  } else if (role === 'aa') {
    c.beginPath();
    c.moveTo(cx - 8, 43); c.lineTo(cx, 31); c.lineTo(cx + 8, 43);
    c.moveTo(cx - 6, 33); c.lineTo(cx, 22); c.lineTo(cx + 6, 33);
    c.stroke();
  } else if (role === 'econ') {
    c.beginPath(); c.arc(cx, cy, 8, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#070f19'; c.beginPath(); c.arc(cx, cy, 3.6, 0, Math.PI * 2); c.fill();
  } else if (role === 'inf') {
    c.beginPath();
    c.moveTo(22, 37); c.lineTo(cx, 23); c.lineTo(42, 37);
    c.stroke();
  } else if (role === 'hq') {
    c.fillRect(21, 21, 22, 22);
    c.fillStyle = '#ffffff';
    c.fillRect(28, 28, 8, 8);
  } else if (role === 'turret') {
    c.beginPath();
    c.moveTo(cx, 20); c.lineTo(cx, 40);
    c.moveTo(22, 30); c.lineTo(42, 30);
    c.stroke();
  } else if (role === 'transport') {
    // 舰桥竖标 + 载员时点亮青蓝实心货舱块
    c.fillStyle = loaded ? '#68f2ff' : '#d6f4ff';
    c.fillRect(cx - 10, 30, 20, 9);
    if (loaded) {
      c.fillStyle = '#ffffff';
      c.fillRect(cx - 5, 32, 10, 5);
    }
  }
  if (offline) {
    c.strokeStyle = '#ffad38';
    c.lineWidth = 4.2;
    c.beginPath();
    c.moveTo(14, 50); c.lineTo(50, 14);
    c.stroke();
  } else if (onHold) {
    // V165 生产暂挂双竖琥珀标记（ON HOLD）
    c.fillStyle = '#ffd166';
    c.fillRect(cx - 8, cy - 11, 5, 22);
    c.fillRect(cx + 3, cy - 11, 5, 22);
  }
  c.restore();
}

export class StrategicIconOverlay {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.renderOrder = 26;
    if (scene) scene.add(this.group);
    this.pool = [];
    this.hotspotPool = [];
    this.texCache = new Map();
    this.activeCount = 0;
    this.hotspotCount = 0;
  }

  getTexture(role, color, selected, offline = false, flagship = false, onHold = false, loaded = false) {
    const key = `${role}|${color}|${selected ? 1 : 0}|${offline ? 1 : 0}|${flagship ? 1 : 0}|${onHold ? 1 : 0}|${loaded ? 1 : 0}`;
    const hit = this.texCache.get(key);
    if (hit) return hit;
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    drawRoleGlyph(cv.getContext('2d'), role, color, selected, offline, flagship, onHold, loaded);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this.texCache.set(key, tex);
    return tex;
  }

  reset() {
    this.group.visible = false;
    this.activeCount = 0;
    this.hotspotCount = 0;
    for (const sp of this.pool) sp.visible = false;
    for (const hp of this.hotspotPool) hp.g.visible = false;
  }

  clearTextureCache() {
    for (const tex of this.texCache.values()) tex?.dispose?.();
    this.texCache.clear();
    for (const sp of this.pool) {
      if (sp?.material) sp.material.map = null;
    }
  }

  dispose() {
    this.reset();
    this.clearTextureCache();
    for (const sp of this.pool) {
      this.group.remove(sp);
      sp?.material?.dispose?.();
    }
    this.pool = [];
    for (const hp of this.hotspotPool) {
      this.group.remove(hp.g);
      hp.outer?.material?.dispose?.();
      hp.inner?.material?.dispose?.();
    }
    this.hotspotPool = [];
    if (this._hotspotGeos) {
      this._hotspotGeos.outerGeo?.dispose?.();
      this._hotspotGeos.innerGeo?.dispose?.();
      this._hotspotGeos = null;
    }
    this.scene?.remove?.(this.group);
  }

  sync(world, game, camDist, groundAt = null, animTime = 0) {
    if (!world || !Number.isFinite(camDist) || camDist < STRATEGIC_ZOOM_START) {
      if (this.group.visible) this.reset();
      return 0;
    }
    const alpha = Math.min(0.95, Math.max(0, (camDist - STRATEGIC_ZOOM_START) / (STRATEGIC_ZOOM_FULL - STRATEGIC_ZOOM_START)) * 0.95);
    if (alpha <= 0.02) {
      if (this.group.visible) this.reset();
      return 0;
    }
    this.group.visible = true;
    const scaleBase = Math.max(1.25, camDist * 0.046);
    const selSet = game?.selection;
    let used = 0;

    for (const e of world.entities.values()) {
      if (used >= MAX_POOL) break;
      if (e.dead || !visibleToPlayer(world, e)) continue;
      const role = classifyStrategicRole(e);
      if (!role) continue;
      const paint = world.paint(e.side);
      const color = SIDE_COLORS[paint] || '#5ceeff';
      const selected = !!(selSet && selSet.has(e.id));
      const showFriendlyState = !!(world.observing || world.replaying || !world.hostile(world.localSide, e.side));
      const offline = !!(e.kind === 'building' && e.poweredOff && showFriendlyState);
      const onHold = !!(e.kind === 'building' && e.prodPaused && !e.poweredOff && showFriendlyState);
      const loaded = !!(role === 'transport' && (e.cargo?.length || 0) > 0 && showFriendlyState);
      const flagship = e.kind === 'unit' && FLAG_AIR_TYPES.has(e.type);
      const tex = this.getTexture(role, color, selected, offline, flagship, onHold, loaded);
      let sp = this.pool[used];
      if (!sp) {
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        sp = new THREE.Sprite(mat);
        sp.renderOrder = 26;
        this.group.add(sp);
        this.pool.push(sp);
      }
      if (sp.material.map !== tex) {
        sp.material.map = tex;
        sp.material.needsUpdate = true;
      }
      const gy = groundAt ? groundAt(e.x, e.y) : 0;
      const lift = e.kind === 'unit' && UNITS[e.type]?.fly ? 3.2 : (e.kind === 'building' ? 1.8 : 1.35);
      const sizeMul = role === 'hero' || flagship ? 1.38 : role === 'hq' ? 1.24 : role === 'air' ? 1.18 : role === 'inf' ? 0.86 : 1.04;
      sp.position.set(e.x, gy + lift, e.y);
      sp.scale.setScalar(scaleBase * sizeMul);
      sp.material.opacity = alpha * (offline ? 0.68 : selected ? 1 : 0.92);
      sp.visible = true;
      used++;
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].visible = false;
    this.activeCount = used;

    // V217: 战略视角实时战区热点脉冲环（共享几何体零泄漏，一眼定位多线交火与超武威胁区）
    const hotspots = collectStrategicHotspots(world);
    if (hotspots.length && !this._hotspotGeos) {
      const outerGeo = new THREE.RingGeometry(0.86, 1.0, 40);
      outerGeo.userData.shared = true;
      const innerGeo = new THREE.RingGeometry(0.40, 0.50, 4);
      innerGeo.userData.shared = true;
      this._hotspotGeos = { outerGeo, innerGeo };
    }
    for (let i = 0; i < hotspots.length; i++) {
      const hs = hotspots[i];
      let slot = this.hotspotPool[i];
      if (!slot) {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(
          this._hotspotGeos.outerGeo,
          new THREE.MeshBasicMaterial({ color: hs.color, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        outer.rotation.x = -Math.PI / 2;
        outer.renderOrder = 24;
        const inner = new THREE.Mesh(
          this._hotspotGeos.innerGeo,
          new THREE.MeshBasicMaterial({ color: hs.color, transparent: true, opacity: 0.84, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        inner.rotation.x = -Math.PI / 2;
        inner.renderOrder = 25;
        g.add(outer, inner);
        this.group.add(g);
        slot = { g, outer, inner };
        this.hotspotPool.push(slot);
      }
      const gy = groundAt ? groundAt(hs.x, hs.y) : 0;
      const phase = ((animTime * (hs.kind === 'super' ? 1.35 : 0.95) + i * 0.31) % 1);
      slot.g.visible = true;
      slot.g.position.set(hs.x, gy + 0.22, hs.y);
      slot.outer.scale.setScalar(hs.r * (0.45 + phase * 0.85));
      slot.outer.material.color.setHex(hs.color);
      slot.outer.material.opacity = alpha * (1 - phase) * 0.82;
      slot.inner.scale.setScalar(hs.r * 0.58 * (0.92 + 0.12 * Math.sin(animTime * 6 + i)));
      slot.inner.rotation.z = animTime * (hs.kind === 'super' ? -1.8 : 1.1);
      slot.inner.material.color.setHex(hs.color);
      slot.inner.material.opacity = alpha * 0.78;
    }
    for (let i = hotspots.length; i < this.hotspotPool.length; i++) {
      this.hotspotPool[i].g.visible = false;
    }
    this.hotspotCount = hotspots.length;
    return used;
  }
}
