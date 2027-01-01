// Red Alert L4 3D Projectiles, Combat FX Orchestration, Scorch Decals & Track Pool
// Core 31 combat/battlefield FX types are declaratively registered on L2 `FxRegistry` via `fxRedAlertPack.js`;
// superweapons, commander powers, hero skills & air crashes delegate to `fxPowersAndSupers.js`.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { hasFullVision } from '../sim/visibility.js';
import { trackStyleForTile } from './livingWorld.js';
import { getWeaponVfx, createProjectilePool, updateProjectileVisual } from './weaponVfx.js';
import { applyWorldFog } from './terrain.js';
import { GroundDecalBatch } from '../engine/render3d/decalBatch.js';
import { handlePowerAndSuperFx } from './fxPowersAndSupers.js';
import { createRedAlertFxRegistry } from './fxRedAlertPack.js';

export function ensureHitGlowTex(ren) {
  ren.hitGlowTex ??= (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  return ren.hitGlowTex;
}

export function spawnMachRing(ren, x, y, z, yaw, colorHex = 0x52f2ff) {
  if (!ren.machRings) return;
  const slot = ren.machRings.pool[ren.machRings.cursor++ % ren.machRings.pool.length];
  slot.mesh.position.set(x, y, z);
  slot.mesh.rotation.set(0, -yaw + Math.PI / 2, 0);
  slot.mesh.scale.setScalar(0.55);
  slot.mat.color.setHex(colorHex);
  slot.mat.opacity = 0.85;
  slot.ttl = slot.max = 0.28;
  slot.mesh.visible = true;
}

export function scheduleSecondaryBooms(ren, x, y, bw, bh) {
  ren.secondaryBooms ??= [];
  const count = bw >= 3 ? 3 : 2;
  for (let i = 0; i < count; i++) {
    ren.secondaryBooms.push({
      delay: 0.12 + i * 0.14,
      x: x + (Math.random() - 0.5) * bw * 0.62,
      y: y + (Math.random() - 0.5) * bh * 0.62,
      r: 0.72 + Math.random() * 0.38,
    });
  }
}

const _liveProj = new Set();
const _usedProj = new Set();
const _trailLive = new Set();

export function syncProjectiles(ren) {
  const list = ren.world.projectiles;
  ren.projMeshMap ??= new Map();
  if (!list.length && !ren.projMeshMap.size && (!ren.trailMap || !ren.trailMap.size)) return;
  if (!ren.projPool) {
    ren.projPool = createProjectilePool(ren.scene, ren.ensureHitGlowTex(), 160);
  }
  _liveProj.clear();
  for (let i = 0; i < list.length; i++) _liveProj.add(list[i]);
  for (const [p, m] of ren.projMeshMap) {
    if (!_liveProj.has(p)) { m.visible = false; ren.projMeshMap.delete(p); }
  }
  const w = ren.world;
  const tileSeen = (x, y) => {
    if (hasFullVision(w)) return true;
    const tx = Math.floor(x), ty = Math.floor(y);
    return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
  };
  _usedProj.clear();
  for (const m of ren.projMeshMap.values()) _usedProj.add(m);
  let pi = 0;
  _trailLive.clear();
  const trailLive = _trailLive;
  for (const p of list) {
    const pVisible = hasFullVision(w) || !w.hostile(w.localSide, p.side) || tileSeen(p.x, p.y);
    if (!pVisible) {
      const existing = ren.projMeshMap.get(p);
      if (existing) existing.visible = false;
      continue;
    }
    if (!ren.projMeshMap.has(p)) {
      while (pi < ren.projPool.length && _usedProj.has(ren.projPool[pi])) pi++;
      if (pi >= ren.projPool.length) break;
      _usedProj.add(ren.projPool[pi]);
      ren.projMeshMap.set(p, ren.projPool[pi]);
    }
    const m = ren.projMeshMap.get(p);
    m.visible = true;
    trailLive.add(p);
    const vfx = getWeaponVfx(p.weapon);
    const nextPos = updateProjectileVisual(
      m, p, vfx, ren.animTime ?? 0, ren.particles, ren.trailMap.get(p), ren.animDt ?? 0, ren,
    );
    if (nextPos) ren.trailMap.set(p, nextPos);
  }
  for (const k of ren.trailMap.keys()) if (!trailLive.has(k)) ren.trailMap.delete(k);
}

// ---------- 特效（sim fx → 粒子/光束网格/灯光/震屏） ----------
export function syncFx(ren) {
  const w = ren.world;
  const frozen = ren.game.paused; // 暂停 = 冻结帧：特效/粒子计时全部停住
  ren.fxRegistry ??= createRedAlertFxRegistry();
  for (const f of w.fx) {
    // ttl 以 60 Hz 计；慢帧下多轮命中特效不能累积在同一位置。
    if (!frozen) f.ttl -= f.ttl === f.max ? Math.min(1, ren.animDt * 60) : ren.animDt * 60;
    const a = Math.max(0, Math.min(1, f.ttl / f.max));
    // 默认拒绝式战争迷雾过滤：除全局超武与己方特效外，所有空间特效均严守战争迷雾，彻底杜绝黑雾透视敌方开火/爆炸/造兵/埋雷
    if (!hasFullVision(w)) {
      const isGlobal = f.type === 'nukeAim' || f.type === 'nukeHit' || f.type === 'ionAim' || f.type === 'ionHit' || f.type === 'weatherShift' || (f.type === 'pulse' && f.side === 'neutral');
      const isFriendly = !!(f.side && w.allied(w.localSide, f.side));
      if (!isGlobal && !isFriendly) {
        const seen = (x, y) => {
          const tx = Math.floor(x), ty = Math.floor(y);
          return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
        };
        if (f.blink || f.type === 'ghost') {
          if (!seen(f.x1, f.y1) || !seen(f.x2, f.y2)) { f.ttl = 0; continue; }
        } else if (Number.isFinite(f.x1) && Number.isFinite(f.y1) && Number.isFinite(f.x2) && Number.isFinite(f.y2)) {
          if (!seen(f.x1, f.y1) && !seen(f.x2, f.y2)) { f.ttl = 0; continue; }
        } else if (Number.isFinite(f.x) && Number.isFinite(f.y)) {
          if (!seen(f.x, f.y)) { f.ttl = 0; continue; }
        }
      }
    }
    if (ren.fxRegistry.dispatch(ren, f, { world: w, alpha: a, frozen })) {
      // handled by declarative L2 FxRegistry plugin (31 core Red Alert FX types + custom plugins)
    } else if (handlePowerAndSuperFx(ren, w, f, a, frozen)) {
      // handled by fxPowersAndSupers subsystem
    }
    if (f._mesh && f.ttl > 0) ren.meshedFx.add(f);
  }
  // 清理已结束的特效
  for (let i = w.fx.length - 1; i >= 0; i--) {
    const f = w.fx[i];
    if (f.ttl <= 0) {
      if (f._mesh) {
        ren.disposeFxMesh(f);
        f._mesh = null;
      } else {
        ren.fxRegistry?.dispose(ren, f);
      }
      ren.meshedFx.delete(f);
      w.fx.splice(i, 1);
    } else if (f._mesh) ren.meshedFx.add(f);
  }
  // 被截断挤出的特效：不再在 fx 列表里但 mesh 还挂在场景上，就地回收
  if (ren.meshedFx.size) {
    const alive = new Set(w.fx);
    for (const f of ren.meshedFx) {
      if (alive.has(f)) continue;
      ren.disposeFxMesh(f);
      f._mesh = null;
      ren.meshedFx.delete(f);
    }
  }
  // 爆炸灯衰减（秒级；暂停时冻结；保持 visible=true 避免触发 Three.js NUM_POINT_LIGHTS 着色器重编译）
  for (const l of ren.boomLights) {
    if (!l.userData?.active) continue;
    if (frozen) continue;
    if ((l.userData.ttl -= ren.frameDt) <= 0) {
      l.userData.active = false;
      l.userData.ttl = 0;
      l.intensity = 0;
      l.position.set(0, -100, 0);
    } else {
      l.intensity *= Math.pow(0.02, ren.frameDt);
    }
  }
  // 瘫痪电弧池衰减（暂停时冻结）
  for (const a of ren.stunArcs ?? []) {
    if (a.ttl > 0 && !frozen && (a.ttl -= ren.frameDt) <= 0) a.line.visible = false;
  }
  // 冷却熔岩弹坑贴花平滑降温（白热 → 橙红 → 熄灭；暂停时冻结；GPU InstancedMesh 1 draw call）
  if (!frozen && ren.moltenBatch) {
    ren.moltenBatch.updateCooling(ren.frameDt ?? 0.016);
  }
  // PR #11：3D 物理反弹弹片 + 空中马赫电磁环 + 建筑延迟连环殉爆
  if (!frozen) {
    const dt = ren.animDt ?? ren.frameDt ?? 0;
    ren.debris?.update(dt, ren.particles);
    for (const s of ren.machRings?.pool ?? []) {
      if (!s.mesh.visible) continue;
      if ((s.ttl -= dt) <= 0) { s.mesh.visible = false; continue; }
      const k = 1 - s.ttl / s.max;
      s.mesh.scale.setScalar(0.55 + k * 1.45);
      s.mat.opacity = (1 - k) * 0.85;
    }
    if (ren.secondaryBooms?.length) {
      for (let i = ren.secondaryBooms.length - 1; i >= 0; i--) {
        const sb = ren.secondaryBooms[i];
        if ((sb.delay -= dt) <= 0) {
          ren.particles?.explosion?.(sb.x, sb.y, sb.r, false);
          ren.debris?.burst(sb.x, 0.45, sb.y, 4, 0.9, true);
          ren.addShake(0.18, sb.x, sb.y);
          ren.secondaryBooms.splice(i, 1);
        }
      }
    }
  }
}

// 换绑新世界（开局重开所选地图）：重建地形层、清空实体网格与弹道/拖尾状态

export function spawnScorch(ren, x, y, radius = 1.2, hot = true) {
  if (!ren.scorchTex) return;
  const baseY = ren.terrainField ? ren.terrainField.heightAt(x, y) : 0;
  if (!ren.scorchBatch) {
    ren.scorchBatch = new GroundDecalBatch(ren.scene, {
      capacity: 44,
      map: ren.scorchTex,
      width: 1,
      height: 1,
      opacity: 0.84,
      renderOrder: 2,
      applyMaterialHook: ren.worldFog ? mat => applyWorldFog(mat, ren.worldFog.uniforms, { instanceAlpha: true }) : null,
    });
  }
  const rot = Math.random() * Math.PI * 2;
  ren.scorchBatch.stamp({
    x, y: baseY + 0.024, z: y,
    rotY: rot, sx: radius, sz: radius, alpha: 1.0,
  });

  if (hot && ren.moltenTex) {
    if (!ren.moltenBatch) {
      ren.moltenBatch = new GroundDecalBatch(ren.scene, {
        capacity: 24,
        map: ren.moltenTex,
        width: 1,
        height: 1,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        renderOrder: 3,
        applyMaterialHook: ren.worldFog ? mat => applyWorldFog(mat, ren.worldFog.uniforms, { instanceAlpha: true }) : null,
      });
    }
    ren.moltenBatch.stamp({
      x, y: baseY + 0.032, z: y,
      rotY: rot, sx: radius * 0.78, sz: radius * 0.78,
      alpha: 0.95, ttl: 4.2, maxTtl: 4.2,
    });
  }
}

// PR #27 地形自适应持久装甲车辙 / 机甲脚印 / 战损漏油渍（GPU InstancedMesh 环形池 240 枚 = 仅 1 draw call + 45 秒自然风化淡出）
export function stampTrack(ren, x, y, dir, scale = 0.85, opts = null) {
  if (!ren.trackTex) return;
  const baseY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0;
  const tile = ren.world?.tileAt(Math.floor(x), Math.floor(y)) ?? T.GRASS;
  const st = trackStyleForTile(tile, ren.world?.mapType, ren.scenic?.weather);
  if (!ren.trackBatch) {
    ren.trackBatch = new GroundDecalBatch(ren.scene, {
      capacity: 240,
      map: ren.trackTex,
      width: 0.96,
      height: 0.78,
      opacity: 1.0,
      renderOrder: 1,
      applyMaterialHook: ren.worldFog ? mat => applyWorldFog(mat, ren.worldFog.uniforms, { instanceAlpha: true }) : null,
      useColor: true,
    });
  }
  const isOil = !!opts?.oil;
  const isMech = !!opts?.mech;
  const tintHex = isOil ? 0x101318 : isMech ? 0x1e1a16 : st.tint;
  const baseOp = isOil ? 0.68 : opts?.sharp ? Math.min(0.84, st.opacity + 0.16) : st.opacity;
  ren.trackBatch.stamp({
    x, y: baseY + 0.018, z: y,
    rotY: -dir,
    sx: isMech ? scale * 0.82 : scale,
    sz: isOil ? scale * 0.72 : scale,
    alpha: baseOp,
    tintHex,
  });
}

// 生态动态环境微粒：阳光微尘/峡谷火星 + 矿晶偶发闪光 + 河谷晨雾轻缕（严守战争迷雾，零透视）
export function syncAmbient(ren) {
  if (!(ren.animDt > 0) || !ren.particles || !ren.viewCam) return;
  const budget = ren.quality?.particleBudget ?? 1;
  if (budget < 0.4) return;
  ren.ambientT = (ren.ambientT ?? 0) - ren.animDt;
  if (ren.ambientT > 0) return;
  ren.ambientT = (0.14 + Math.random() * 0.10) / Math.max(0.5, budget);

  const w = ren.world;
  const cx = ren.viewCam.x, cz = ren.viewCam.y;
  const span = Math.min(20, Math.max(10, (ren.viewCam.dist ?? 24) * 0.62));
  const isSeen = (tx, ty) => w.inBounds(tx, ty) && (hasFullVision(w) || w.fog[w.idx(tx, ty)] === 2);

  // 1) 随风飘浮的阳光尘粒 / 玄武峡谷余烬火星
  const ax = cx + (Math.random() - 0.5) * span * 2;
  const az = cz + (Math.random() - 0.5) * span * 2;
  if (isSeen(Math.floor(ax), Math.floor(az))) {
    const map = w.mapType || 'standard';
    const isEmber = map === 'maze';
    ren.particles.spawn({
      layer: isEmber ? 'spark' : 'add',
      x: ax, y: 0.4 + Math.random() * 2.8, z: az,
      vx: 0.45 + Math.random() * 0.45, vy: isEmber ? 0.25 + Math.random() * 0.35 : (Math.random() - 0.42) * 0.16, vz: 0.18 + Math.random() * 0.25,
      life: 2.2 + Math.random() * 1.4,
      size: isEmber ? 0.11 : 0.13, sizeEnd: isEmber ? 0.03 : 0.08,
      col0: isEmber ? 0xffb85c : (map === 'river' || map === 'arctic') ? 0xd8f4ff : map === 'urban' ? 0xffd2a8 : 0xfff0c8,
      col1: isEmber ? 0xff5a18 : (map === 'river' || map === 'arctic') ? 0x8cc8e0 : map === 'urban' ? 0xb49078 : 0xd8b878,
      alpha: isEmber ? 0.72 : 0.34,
    });
  }

  // 2) 抽样视野内矿床/水域：矿晶偶发微闪 + 河谷水面薄雾轻飘
  for (let tries = 0; tries < 5; tries++) {
    const tx = Math.floor(cx + (Math.random() - 0.5) * span * 1.8);
    const ty = Math.floor(cz + (Math.random() - 0.5) * span * 1.8);
    if (!isSeen(tx, ty)) continue;
    const tile = w.tiles[w.idx(tx, ty)];
    if (tile === T.ORE) {
      ren.particles.spawn({
        layer: 'spark',
        x: tx + 0.2 + Math.random() * 0.6, y: 0.22 + Math.random() * 0.35, z: ty + 0.2 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 0.15, vy: 0.25 + Math.random() * 0.2, vz: (Math.random() - 0.5) * 0.15,
        life: 0.55 + Math.random() * 0.35, size: 0.20, sizeEnd: 0.02,
        col0: 0xffffff, col1: 0xffd058, alpha: 0.92,
      });
      break;
    }
    if (tile === T.WATER) {
      ren.particles.spawn({
        layer: 'smoke',
        x: tx + Math.random(), y: 0.05 + Math.random() * 0.18, z: ty + Math.random(),
        vx: 0.35 + Math.random() * 0.28, vy: 0.06 + Math.random() * 0.06, vz: (Math.random() - 0.5) * 0.18,
        life: 2.6 + Math.random() * 1.4, size: 0.75, sizeEnd: 1.85,
        col0: 0xd4eaf6, col1: 0x9ec0d4, alpha: 0.16,
      });
      break;
    }
  }
}

// 特效 mesh 统一回收：飘字纹理独享需释放；递归遍历嵌套组（蘑菇云/离子炮/弹头）；Sprite 不销毁内置几何体
export function disposeFxMesh(ren, f) {
  if (ren.fxRegistry?.dispose(ren, f)) return;
  const m = f._mesh;
  if (!m) return;
  ren.scene.remove(m);
  const mats = new Set();
  const collectMats = (matOrArr) => {
    if (!matOrArr) return;
    if (Array.isArray(matOrArr)) {
      for (const item of matOrArr) if (item) mats.add(item);
    } else {
      mats.add(matOrArr);
    }
  };
  m.traverse(o => {
    if (o.isSprite) {
      collectMats(o.material);
    } else if (o.isMesh || o.isLine || o.isLineSegments) {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      collectMats(o.material);
    }
  });
  for (const mat of mats) {
    if (mat.map && mat.map !== ren.hitGlowTex && !mat.map.userData?.shared) {
      mat.map.dispose();
    }
    if (!mat.userData?.shared) mat.dispose();
  }
}

// 瘫痪单位/磁暴线圈随机小电弧（复用 6 段折线，对象池上限 6 条）
export function spawnStunArc(ren, x, y, baseY = 0.25) {
  ren.stunArcs ??= [];
  let arc = ren.stunArcs.find(a => a.ttl <= 0);
  if (!arc) {
    if (ren.stunArcs.length >= 6) arc = ren.stunArcs[0];
    else {
      arc = { line: new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })), ttl: 0 };
      ren.scene.add(arc.line);
      ren.stunArcs.push(arc);
    }
  }
  const pts = [];
  for (let i = 0; i <= 4; i++) {
    pts.push(new THREE.Vector3(x + (Math.random() - 0.5) * 0.7, baseY + Math.random() * 0.5, y + (Math.random() - 0.5) * 0.7));
  }
  arc.line.geometry.setFromPoints(pts);
  arc.line.visible = true;
  arc.line.material.opacity = 0.85;
  arc.ttl = 0.12;
}

