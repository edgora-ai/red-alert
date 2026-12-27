// Red Alert L4 3D Projectiles, Combat VFX, Scorch Decals, Track Pool & Ambient Systems
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { hasFullVision } from '../sim/visibility.js';
import { trackStyleForTile } from './livingWorld.js';
import { updateTurretPopFx } from './destructionSystem.js';
import { makeWreck } from './models.js';
import { getWeaponVfx, createProjectilePool, updateProjectileVisual, buildSignatureBeam, triggerWeaponMuzzle, triggerWeaponImpact, buildEmpDomeAndTendrils, triggerMaterialHit, buildMaterialHitMesh, buildPromotePillar } from './weaponVfx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { locText } from '../i18n.js';
import { applyWorldFog } from './terrain.js';
import { computeParachuteDropPose } from '../data/indicatorSpecs.js';

export function ensureHitGlowTex(r) {
  r.hitGlowTex ??= (() => {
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
  return r.hitGlowTex;
}

export function spawnMachRing(r, x, y, z, yaw, colorHex = 0x52f2ff) {
  if (!r.machRings) return;
  const slot = r.machRings.pool[r.machRings.cursor++ % r.machRings.pool.length];
  slot.mesh.position.set(x, y, z);
  slot.mesh.rotation.set(0, -yaw + Math.PI / 2, 0);
  slot.mesh.scale.setScalar(0.55);
  slot.mat.color.setHex(colorHex);
  slot.mat.opacity = 0.85;
  slot.ttl = slot.max = 0.28;
  slot.mesh.visible = true;
}

export function scheduleSecondaryBooms(r, x, y, bw, bh) {
  r.secondaryBooms ??= [];
  const count = bw >= 3 ? 3 : 2;
  for (let i = 0; i < count; i++) {
    r.secondaryBooms.push({
      delay: 0.12 + i * 0.14,
      x: x + (Math.random() - 0.5) * bw * 0.62,
      y: y + (Math.random() - 0.5) * bh * 0.62,
      r: 0.72 + Math.random() * 0.38,
    });
  }
}

export function syncProjectiles(r) {
  const list = r.world.projectiles;
  if (!r.projPool) {
    r.projPool = createProjectilePool(r.scene, r.ensureHitGlowTex(), 160);
  }
  r.projMeshMap ??= new Map();
  const live = new Set(list);
  for (const [p, m] of r.projMeshMap) {
    if (!live.has(p)) { m.visible = false; r.projMeshMap.delete(p); }
  }
  const w = r.world;
  const tileSeen = (x, y) => {
    if (hasFullVision(w)) return true;
    const tx = Math.floor(x), ty = Math.floor(y);
    return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
  };
  const used = new Set(r.projMeshMap.values());
  let pi = 0;
  const trailLive = new Set();
  for (const p of list) {
    const pVisible = hasFullVision(w) || !w.hostile(w.localSide, p.side) || tileSeen(p.x, p.y);
    if (!pVisible) {
      const existing = r.projMeshMap.get(p);
      if (existing) existing.visible = false;
      continue;
    }
    if (!r.projMeshMap.has(p)) {
      while (pi < r.projPool.length && used.has(r.projPool[pi])) pi++;
      if (pi >= r.projPool.length) break;
      used.add(r.projPool[pi]);
      r.projMeshMap.set(p, r.projPool[pi]);
    }
    const m = r.projMeshMap.get(p);
    m.visible = true;
    trailLive.add(p);
    const vfx = getWeaponVfx(p.weapon);
    const nextPos = updateProjectileVisual(
      m, p, vfx, r.animTime ?? 0, r.particles, r.trailMap.get(p), r.animDt ?? 0, r,
    );
    if (nextPos) r.trailMap.set(p, nextPos);
  }
  for (const k of r.trailMap.keys()) if (!trailLive.has(k)) r.trailMap.delete(k);
}

// ---------- 特效（sim fx → 粒子/光束网格/灯光/震屏） ----------
export function syncFx(r) {
  const w = r.world;
  const frozen = r.game.paused; // 暂停 = 冻结帧：特效/粒子计时全部停住
  for (const f of w.fx) {
    // ttl 以 60 Hz 计；慢帧下多轮命中特效不能累积在同一位置。
    if (!frozen) f.ttl -= f.ttl === f.max ? Math.min(1, r.animDt * 60) : r.animDt * 60;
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
    if (f.type === 'railbeam') {
      // 泰坦终极技「电磁贯穿炮」：超宽青白光束 + 4 道电磁加速环 + 沿线焦土爆闪
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x1, f.y1, 0.2, 2.2, 0x57ecff, 0.36);
        for (let i = 1; i <= 6; i++) {
          const k = i / 6;
          const sx = f.x1 + (f.x2 - f.x1) * k, sy = f.y1 + (f.y2 - f.y1) * k;
          if (i % 2 === 0) r.spawnScorch(sx, sy, 1.35);
          for (let j = 0; j < 6; j++) {
            const ang = Math.random() * Math.PI * 2;
            r.particles.spawn({
              x: sx, y: 0.72, z: sy,
              vx: Math.cos(ang) * (1.2 + Math.random() * 2.4), vy: 0.8 + Math.random() * 2.2, vz: Math.sin(ang) * (1.2 + Math.random() * 2.4),
              life: 0.42, size: 0.2, sizeEnd: 0.02, col0: 0xffffff, col1: 0x38e8ff, alpha: 0.96, grav: -3.5,
            });
          }
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x1, 1.8, f.y1);
          light.intensity = 28; light.distance = 22; light.visible = true; light.userData.ttl = 0.42;
        }
        r.addShake(0.62);
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        const p1 = new THREE.Vector3(f.x1, 1.18, f.y1), p2 = new THREE.Vector3(f.x2, 0.72, f.y2);
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, 1, 10, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        const outer = new THREE.Mesh(
          new THREE.CylinderGeometry(0.44, 0.44, 1, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        // 地面熔融等离子灼烧裂痕带（沿电磁光束在地面烧出炽热青白沟壑）
        const gp1 = new THREE.Vector3(f.x1, 0.06, f.y1), gp2 = new THREE.Vector3(f.x2, 0.06, f.y2);
        const scar = new THREE.Mesh(
          new THREE.PlaneGeometry(0.75, gp1.distanceTo(gp2)),
          new THREE.MeshBasicMaterial({ color: 0x6ef8ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        scar.position.copy(gp1).add(gp2).multiplyScalar(0.5);
        scar.rotation.x = -Math.PI / 2;
        scar.rotation.z = -Math.atan2(f.x2 - f.x1, f.y2 - f.y1);
        scar.userData.baseO = 0.72;
        r.stretchBetween(core, p1, p2);
        r.stretchBetween(outer, p1, p2);
        core.userData.baseO = 1; outer.userData.baseO = 0.65;
        g.add(core, outer, scar);
        const dir = p2.clone().sub(p1).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        for (let i = 1; i <= 4; i++) {
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.45 + i * 0.12, 0.055, 8, 20),
            new THREE.MeshBasicMaterial({ color: 0x8ef8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          ring.position.lerpVectors(p1, p2, i * 0.2);
          ring.quaternion.copy(q);
          ring.userData.baseO = 0.85;
          g.add(ring);
        }
        g.traverse(o => { o.renderOrder = 9; });
        f._mesh = g;
        r.scene.add(g);
      }
      const wScale = 0.25 + a * 0.95;
      f._mesh.children[0].scale.x = f._mesh.children[0].scale.z = wScale;
      f._mesh.children[1].scale.x = f._mesh.children[1].scale.z = wScale;
      for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
    } else if (f.type === 'carpetFlame') {
      // 基洛夫「地狱毯式轰炸」持续燃烧火海残焰环
      if (!f._done) {
        f._done = true;
        r.spawnScorch(f.x, f.y, 2.3);
        r.particles.ring(f.x, f.y, 0.25, f.r || 2.1, 0xff5a18, 0.48);
      }
      if (r.animDt > 0 && Math.random() < r.animDt * 18) {
        const ang = Math.random() * Math.PI * 2, rr = Math.random() * 1.1;
        r.particles.spawn({
          x: f.x + Math.cos(ang) * rr, y: 0.2, z: f.y + Math.sin(ang) * rr,
          vx: (Math.random() - 0.5) * 0.4, vy: 1.5 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.4,
          life: 0.45, size: 0.34, sizeEnd: 0.05, col0: 0xffe080, col1: 0xd92808, alpha: 0.88,
        });
      }
    } else if (f.type === 'juggernautStart' && !f._done) {
      f._done = true;
      const r = f.r || 2.8;
      r.particles.ring(f.x, f.y, 0.25, r, 0xff4c24, 0.46);
      r.particles.ring(f.x, f.y, 0.5, r * 1.25, 0xffbe42, 0.62);
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        r.particles.spawn({
          x: f.x + Math.cos(ang) * 0.4, y: 0.4, z: f.y + Math.sin(ang) * 0.4,
          vx: Math.cos(ang) * r * 2.1, vy: 1.4 + Math.random() * 2.2, vz: Math.sin(ang) * r * 2.1,
          life: 0.42, size: 0.22, sizeEnd: 0.03, col0: 0xfff0a0, col1: 0xff3b18, alpha: 0.95, grav: -4.5,
        });
      }
      r.addShake(0.42);
    } else if (f.type === 'doctrinePulse' && !f._done) {
      // V208 六大子阵营专属战地协议 3D 双层冲击光环 + 升空能量微粒 + 闪光灯（严格贴合高地 groundY）
      f._done = true;
      const r = f.r || 5.2;
      const hex = typeof f.color === 'string' ? parseInt(f.color.replace('#', ''), 16) : (f.color || 0x6df6ff);
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      r.particles.ring(f.x, f.y, 0.35, r, hex, 0.62);
      r.particles.ring(f.x, f.y, 0.75, r * 1.24, 0xfff0a8, 0.76);
      const dLight = r.boomLights.find(l => !l.visible);
      if (dLight) {
        dLight.color.setHex(hex);
        dLight.position.set(f.x, gy + 1.8, f.y);
        dLight.intensity = 30; dLight.distance = 24; dLight.visible = true; dLight.userData.ttl = 0.52;
      }
      const motes = r.lowfx ? 14 : 28;
      for (let i = 0; i < motes; i++) {
        const ang = (i / motes) * Math.PI * 2;
        const rad = 0.5 + (i % 4) * (r * 0.22);
        r.particles.spawn({
          layer: 'spark',
          x: f.x + Math.cos(ang) * rad, y: gy + 0.3, z: f.y + Math.sin(ang) * rad,
          vx: Math.cos(ang) * 1.4, vy: 2.2 + (i % 3) * 0.9, vz: Math.sin(ang) * 1.4,
          life: 0.65, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: hex, alpha: 0.95,
        });
      }
      r.addShake(0.28);
    } else if (f.type === 'prismNova' && !f._done) {
      // PR #24 光棱指挥官大招「光棱超载新星」360° 聚焦光环 + 辉光冲击波
      f._done = true;
      const r = f.r || 4.8;
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      r.particles.ring(f.x, f.y, 0.35, r, 0x58f7ff, 0.56);
      r.particles.ring(f.x, f.y, 0.65, r * 1.18, 0xd8ff8a, 0.68);
      const pLight = r.boomLights.find(l => !l.visible);
      if (pLight) {
        pLight.color.setHex(0x72f8ff);
        pLight.position.set(f.x, gy + 1.4, f.y);
        pLight.intensity = 28; pLight.distance = 22; pLight.visible = true; pLight.userData.ttl = 0.48;
      }
      for (let i = 0; i < 36; i++) {
        const ang = (i / 36) * Math.PI * 2;
        r.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.45,
          vx: Math.cos(ang) * r * 2.2, vy: 1.6 + Math.random() * 2.4, vz: Math.sin(ang) * r * 2.2,
          life: 0.48, size: 0.26, sizeEnd: 0.03, col0: 0xffffff, col1: 0x48f2ff, alpha: 0.96, grav: -3.2,
        });
      }
      r.addShake(f.shake || 0.35);
    } else if (f.type === 'teslaStorm' && !f._done) {
      // PR #24 磁暴突击英雄大招「高压磁暴风暴」赤金高压电弧冲击波 + 天降雷火
      f._done = true;
      const r = f.r || 5.2;
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      r.particles.ring(f.x, f.y, 0.35, r, 0xff7836, 0.58);
      r.particles.ring(f.x, f.y, 0.75, r * 1.15, 0xffdf72, 0.68);
      const tLight = r.boomLights.find(l => !l.visible);
      if (tLight) {
        tLight.color.setHex(0xff8c3a);
        tLight.position.set(f.x, gy + 1.5, f.y);
        tLight.intensity = 30; tLight.distance = 24; tLight.visible = true; tLight.userData.ttl = 0.52;
      }
      for (let i = 0; i < 40; i++) {
        const ang = (i / 40) * Math.PI * 2;
        const sp = r * (1.5 + Math.random() * 1.1);
        r.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: gy + 0.65, z: f.y + Math.sin(ang) * 0.5,
          vx: Math.cos(ang) * sp, vy: 2.2 + Math.random() * 3.0, vz: Math.sin(ang) * sp,
          life: 0.46, size: 0.25, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xff5a1f, alpha: 0.98, grav: -5.5,
        });
      }
      r.addShake(f.shake || 0.4);
    } else if (f.type === 'flameJet' && !f._done) {
      // PR #25 烈焰喷火兵加压火焰喷射柱（灼热火球流 + 滚滚黑烟 + 暖色火光照明）
      f._done = true;
      const gy1 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x1, f.y1)) : 0;
      const gy2 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x2, f.y2)) : 0;
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1;
      const d = Math.max(0.4, Math.hypot(dx, dy));
      const ux = dx / d, uy = dy / d;
      for (let i = 0; i < 18; i++) {
        const t = i / 17;
        const spread = 0.08 + t * 0.55;
        const px = f.x1 + dx * t + (Math.random() - 0.5) * spread;
        const pz = f.y1 + dy * t + (Math.random() - 0.5) * spread;
        const py = gy1 * (1 - t) + gy2 * t + 0.52 + t * 0.22;
        r.particles.spawn({
          layer: 'fire', x: px, y: py, z: pz,
          vx: ux * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
          vy: 0.65 + Math.random() * 0.9,
          vz: uy * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
          life: 0.26 + t * 0.20, size: 0.18 + t * 0.34, sizeEnd: 0.55 + t * 0.35,
          col0: 0xfff6b0, col1: i % 3 === 0 ? 0xff4210 : 0xff7a1a, alpha: 0.94,
        });
      }
      for (let i = 0; i < 6; i++) {
        r.particles.spawn({
          layer: 'smoke', x: f.x2 + (Math.random() - 0.5) * 0.8, y: gy2 + 0.5, z: f.y2 + (Math.random() - 0.5) * 0.8,
          vx: (Math.random() - 0.5) * 0.5, vy: 1.1 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.5,
          life: 0.62, size: 0.28, sizeEnd: 0.78, col0: 0x45352a, col1: 0x161210, alpha: 0.42,
        });
      }
      const fLight = r.boomLights.find(l => !l.visible);
      if (fLight) {
        fLight.color.setHex(0xff7222);
        fLight.position.set((f.x1 + f.x2) * 0.5, Math.max(gy1, gy2) + 1.0, (f.y1 + f.y2) * 0.5);
        fLight.intensity = 18; fLight.distance = 12; fLight.visible = true; fLight.userData.ttl = 0.26;
      }
      // V240 喷火兵命中陆地留存 5.2s 持续燃烧汽油火斑（水面自动忽略）
      if (w.tileAt(Math.floor(f.x2), Math.floor(f.y2)) !== T.WATER) {
        r.spawnBurningPatch(f.x2, f.y2, 1.35, 5.2);
      }
    } else if (f.type === 'prismLink') {
      // PR #26 红警经典「光棱充能折射」汇聚能源馈送束
      if (!f._mesh) {
        const g = new THREE.Group();
        const gy1 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x1, f.y1)) : 0;
        const gy2 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x2, f.y2)) : 0;
        const p1 = new THREE.Vector3(f.x1, gy1 + 0.78, f.y1);
        const p2 = new THREE.Vector3(f.x2, gy2 + 0.78, f.y2);
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        const halo = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x62f8ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        r.stretchBetween(core, p1, p2);
        r.stretchBetween(halo, p1, p2);
        core.userData.baseO = 1; halo.userData.baseO = 0.65;
        g.add(core, halo);
        g.traverse(o => { o.renderOrder = 10; });
        f._mesh = g;
        r.scene.add(g);
        r.meshedFx.add(f);
      }
      for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
    } else if (f.type === 'superconduct' && !f._done) {
      // PR #26 元素团战连携「⚡ 超导破甲」青金碎甲冲击波 + 电弧火花
      f._done = true;
      const r = f.r || 2.2;
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      r.particles.ring(f.x, f.y, 0.25, r, 0x5cf8ff, 0.42);
      r.particles.ring(f.x, f.y, 0.45, r * 1.25, 0xffe46b, 0.52);
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        r.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.35, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.35,
          vx: Math.cos(ang) * (2.6 + Math.random() * 2.0), vy: 1.8 + Math.random() * 2.2, vz: Math.sin(ang) * (2.6 + Math.random() * 2.0),
          life: 0.38, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: i % 2 ? 0x5cf8ff : 0xffdf6b, alpha: 0.96, grav: -5.0,
        });
      }
      const sLight = r.boomLights.find(l => !l.visible);
      if (sLight) {
        sLight.color.setHex(0x6cf8ff);
        sLight.position.set(f.x, gy + 1.2, f.y);
        sLight.intensity = 22; sLight.distance = 16; sLight.visible = true; sLight.userData.ttl = 0.34;
      }
      r.addShake(0.24);
    } else if (f.type === 'smokePop' && !f._done) {
      // PR #26 装甲战术烟雾弹瞬间爆发滚滚遮蔽烟幕
      f._done = true;
      const r = f.r || 3.4;
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      for (let i = 0; i < 22; i++) {
        const ang = (i / 22) * Math.PI * 2;
        const distR = 0.3 + Math.random() * (r * 0.72);
        r.particles.spawn({
          layer: 'smoke',
          x: f.x + Math.cos(ang) * distR, y: gy + 0.25 + Math.random() * 0.45, z: f.y + Math.sin(ang) * distR,
          vx: Math.cos(ang) * 0.65, vy: 0.32 + Math.random() * 0.35, vz: Math.sin(ang) * 0.65,
          life: 1.25 + Math.random() * 0.55, size: 0.65, sizeEnd: 1.45,
          col0: 0xd4eaf6, col1: 0x6f8fa4, alpha: 0.62,
        });
      }
    } else if (f.type === 'swarmBeam') {
      if (!f._mesh) {
        const colHex = f.side && w.sides[f.side]?.faction === 'enemy' ? 0xff7b36 : 0x4ef0ff;
        const g = new THREE.Group();
        const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 2.6, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? 0.5, f.y2);
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        const glow = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        r.stretchBetween(core, p1, p2);
        r.stretchBetween(glow, p1, p2);
        core.userData.baseO = 1; glow.userData.baseO = 0.55;
        g.add(core, glow);
        g.traverse(o => { o.renderOrder = 8; });
        f._mesh = g;
        r.scene.add(g);
        r.particles.impact(f.x2, f.y2, colHex);
      }
      for (const c of f._mesh.children) c.material.opacity = (c.userData.baseO ?? 1) * a;
    } else if (f.type === 'podLand' && !f._done) {
      f._done = true;
      const r = f.r || 2.2;
      r.spawnScorch(f.x, f.y, 1.85);
      r.particles.ring(f.x, f.y, 0.2, r, 0xffa042, 0.45);
      r.particles.ring(f.x, f.y, 0.4, r * 1.35, 0xfff0c2, 0.34);
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        r.particles.spawn({
          x: f.x + Math.cos(ang) * 0.35, y: 0.25, z: f.y + Math.sin(ang) * 0.35,
          vx: Math.cos(ang) * (2.4 + Math.random() * 1.8), vy: 1.5 + Math.random() * 2.0, vz: Math.sin(ang) * (2.4 + Math.random() * 1.8),
          life: 0.5, size: 0.22, sizeEnd: 0.04, col0: 0xffe49e, col1: 0xd94814, alpha: 0.9, grav: -5.4,
        });
      }
      const light = r.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x, 1.2, f.y);
        light.intensity = 18; light.distance = 14; light.visible = true; light.userData.ttl = 0.28;
      }
      r.addShake(0.42);
    } else if (f.type === 'turretPop') {
      updateTurretPopFx(f, a, {
        scene: r.scene,
        particles: r.particles,
        debris: r.debris,
        groundAt: (gx, gz) => (r.terrainField ? Math.max(0, r.terrainField.heightAt(gx, gz)) : 0),
        animDt: r.animDt,
        spawnScorch: (sx, sz, sr, hot) => r.spawnScorch(sx, sz, sr, hot),
        addShake: amt => r.addShake(amt),
      });
    } else if (f.type === 'kirovCrash') {
      // 基洛夫飞艇燃烧翻滚坠地 → 触发二次巨型地爆与灼烧弹坑
      if (!f._mesh) {
        const g = new THREE.Group();
        const hullMat = new THREE.MeshStandardMaterial({ color: 0x2c2422, roughness: 0.85, metalness: 0.35, emissive: 0xff4512, emissiveIntensity: 1.4 });
        const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.5, 10), hullMat);
        hull.rotation.z = Math.PI / 2;
        g.add(hull);
        f._mesh = g;
        r.scene.add(g);
      }
      const k = 1 - a;
      const fall = Math.min(1, k / 0.44);
      const kGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      f._mesh.visible = fall < 1;
      if (fall < 1) {
        f._mesh.position.set(f.x, kGy + 2.2 * (1 - fall * fall), f.y);
        f._mesh.rotation.z = -fall * 0.95;
        f._mesh.rotation.x += r.animDt * 3.8;
        if (r.animDt > 0 && (f._fireT = (f._fireT ?? 0) - r.animDt) <= 0) {
          f._fireT = 0.04;
          r.particles.spawn({
            x: f.x + (Math.random() - 0.5) * 0.7, y: f._mesh.position.y, z: f.y + (Math.random() - 0.5) * 0.7,
            vy: 1.4, life: 0.48, size: 0.42, sizeEnd: 0.95, col0: 0xffe490, col1: 0xb82408, alpha: 0.9,
          });
        }
      } else if (!f._crashed) {
        f._crashed = true;
        const r = f.r || 3.5;
        r.particles.explosion(f.x, f.y, r * 0.85, false);
        r.spawnScorch(f.x, f.y, 3.6);
        r.particles.ring(f.x, f.y, 0.3, r, 0xff6a24, 0.52);
        r.particles.ring(f.x, f.y, 0.5, r * 1.35, 0xffd270, 0.72);
        for (let i = 0; i < 34; i++) {
          const ang = Math.random() * Math.PI * 2;
          r.particles.spawn({
            x: f.x, y: kGy + 0.4, z: f.y,
            vx: Math.cos(ang) * (2.2 + Math.random() * 4.2), vy: 2.6 + Math.random() * 4.2, vz: Math.sin(ang) * (2.2 + Math.random() * 4.2),
            life: 0.85, size: 0.28, sizeEnd: 0.05, col0: 0xfff0a8, col1: 0xd9260a, alpha: 0.95, grav: -6.5,
          });
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, kGy + 2.4, f.y);
          light.intensity = 34; light.distance = 26; light.visible = true; light.userData.ttl = 0.58;
        }
        r.addShake(0.88);
        r.triggerShockwaveAt(f.x, kGy + 0.9, f.y, 1.1, 0.05);
      }
    } else if (f.type === 'airCrash') {
      // V219: 战机/炮艇/航母击落螺旋着火坠毁演出（坠海溅冲天水柱，坠陆炸焦土弹坑，共享几何体零泄漏）
      if (!f._mesh) {
        if (!r._airCrashGeo) {
          const geo = new THREE.BoxGeometry(1.15, 0.24, 0.56);
          geo.userData.shared = true;
          r._airCrashGeo = geo;
        }
        const g = new THREE.Group();
        const sc = f.heavy ? 1.55 : 0.92;
        const hull = new THREE.Mesh(
          r._airCrashGeo,
          new THREE.MeshStandardMaterial({ color: 0x2a2422, roughness: 0.82, metalness: 0.42, emissive: 0xff4e16, emissiveIntensity: 1.5 }),
        );
        hull.scale.setScalar(sc);
        g.add(hull);
        g.rotation.y = -(f.dir || 0);
        f._mesh = g;
        r.scene.add(g);
      }
      const k = 1 - a;
      const fall = Math.min(1, k / 0.52);
      const drift = f.heavy ? 1.85 : 2.95;
      const cx = f.x + Math.cos(f.dir || 0) * fall * drift;
      const cy = f.y + Math.sin(f.dir || 0) * fall * drift;
      const cGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(cx, cy)) : 0;
      const startAlt = Math.max(1.4, f.alt || 2.2);
      f._mesh.visible = fall < 1;
      if (fall < 1) {
        f._mesh.position.set(cx, cGy + startAlt * (1 - fall * fall), cy);
        f._mesh.rotation.x += r.animDt * (f.heavy ? 3.2 : 6.4);
        f._mesh.rotation.z = -fall * 1.15;
        if (r.animDt > 0 && (f._fireT = (f._fireT ?? 0) - r.animDt) <= 0) {
          f._fireT = 0.045;
          r.particles.spawn({
            layer: 'smoke', x: cx, y: f._mesh.position.y, z: cy,
            vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4,
            life: 0.65, size: f.heavy ? 0.36 : 0.24, sizeEnd: f.heavy ? 0.95 : 0.62,
            col0: 0x3b3532, col1: 0x161413, alpha: 0.68,
          });
          r.particles.spawn({
            layer: 'spark', x: cx, y: f._mesh.position.y, z: cy,
            vx: (Math.random() - 0.5) * 1.4, vy: 1.1, vz: (Math.random() - 0.5) * 1.4,
            life: 0.34, size: 0.16, sizeEnd: 0.03, col0: 0xffe490, col1: 0xff4c12, alpha: 0.94, grav: -6.5,
          });
        }
      } else if (!f._crashed) {
        f._crashed = true;
        const onWater = w.inBounds?.(Math.floor(cx), Math.floor(cy)) && w.tileAt(Math.floor(cx), Math.floor(cy)) === T.WATER;
        if (onWater) {
          r.particles.ring(cx, cy, 0.25, f.heavy ? 3.4 : 2.1, 0xbef4ff, 0.48);
          r.particles.ring(cx, cy, 0.45, f.heavy ? 4.8 : 3.0, 0x62d6ff, 0.64);
          for (let i = 0; i < (f.heavy ? 16 : 10); i++) {
            const ang = (i / (f.heavy ? 16 : 10)) * Math.PI * 2;
            r.particles.spawn({
              layer: 'spark', x: cx + Math.cos(ang) * 0.35, y: 0.14, z: cy + Math.sin(ang) * 0.35,
              vx: Math.cos(ang) * 1.2, vy: 3.8 + Math.random() * 2.4, vz: Math.sin(ang) * 1.2,
              life: 0.58, size: 0.26, sizeEnd: 0.68, col0: 0xf2fdff, col1: 0x4cc9f0, alpha: 0.85, grav: -9.8,
            });
          }
        } else {
          r.particles.explosion(cx, cy, f.heavy ? 1.85 : 1.05, false);
          r.spawnScorch(cx, cy, f.heavy ? 2.4 : 1.45);
          r.particles.ring(cx, cy, 0.25, f.heavy ? 2.8 : 1.75, 0xff7a2e, 0.45);
        }
        r.addShake(f.heavy ? 0.55 : 0.26);
      }
    } else if (f.type === 'ionAim') {
      // 蓝军超武「天基离子炮」：8 束天顶激光螺旋向中心汇聚 + 双层全息锁定环
      if (!f._mesh) {
        const g = new THREE.Group();
        const rays = [];
        for (let i = 0; i < 8; i++) {
          const ray = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.18, 32, 8, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x58f0ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
          );
          ray.position.y = 16;
          ray.renderOrder = 8;
          g.add(ray);
          rays.push(ray);
        }
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(3.7, 4.2, 48),
          new THREE.MeshBasicMaterial({ color: 0x62f2ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; ring.renderOrder = 7;
        const inner = new THREE.Mesh(
          new THREE.RingGeometry(1.4, 1.7, 36),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        inner.rotation.x = -Math.PI / 2; inner.position.y = 0.11; inner.renderOrder = 7;
        g.add(ring, inner);
        g.position.set(f.x, 0, f.y);
        f._mesh = g; f._rays = rays; f._ring = ring; f._inner = inner;
        r.scene.add(g);
      }
      const k = 1 - a;
      const rad = Math.max(0.22, (1 - k * k) * 4.8);
      const spin = k * Math.PI * 3.2;
      for (let i = 0; i < f._rays.length; i++) {
        const ang = spin + (i / f._rays.length) * Math.PI * 2;
        f._rays[i].position.set(Math.cos(ang) * rad, 16, Math.sin(ang) * rad);
        f._rays[i].material.opacity = 0.35 + k * 0.65;
      }
      f._ring.scale.setScalar(1 - k * 0.25);
      f._inner.scale.setScalar(0.4 + (1 - k) * 1.4);
    } else if (f.type === 'ionHit') {
      // 蓝军超武「天基离子炮」引爆：巨型贯天离子光柱 + 等离子穹顶 + 三重爆散环
      if (!f._done) {
        f._done = true;
        const r = f.r || 4.2;
        r.spawnScorch(f.x, f.y, 4.0);
        r.spawnSuperAftermath('ion', f.x, f.y, r);
        r.particles.ring(f.x, f.y, 0.3, r, 0x57ecff, 0.55);
        r.particles.ring(f.x, f.y, 0.6, r * 1.45, 0xffffff, 0.42);
        r.particles.ring(f.x, f.y, 0.4, r * 1.7, 0x2299ff, 0.78);
        for (let i = 0; i < 54; i++) {
          const ang = (i / 54) * Math.PI * 2 + Math.random() * 0.1;
          const spd = r * (1.2 + Math.random() * 1.8);
          r.particles.spawn({
            x: f.x + Math.cos(ang) * 0.5, y: 0.45 + Math.random() * 0.6, z: f.y + Math.sin(ang) * 0.5,
            vx: Math.cos(ang) * spd, vy: 2.2 + Math.random() * 4.6, vz: Math.sin(ang) * spd,
            life: 0.65 + Math.random() * 0.35, size: 0.28, sizeEnd: 0.03,
            col0: 0xffffff, col1: i % 2 ? 0x38e8ff : 0x2478ff, alpha: 0.98, grav: -4.2,
          });
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, 3.0, f.y);
          light.intensity = 40; light.distance = 34; light.visible = true; light.userData.ttl = 0.75;
        }
        r.addShake(1.0);
        r.triggerShockwaveAt(f.x, 1.2, f.y, 1.25, 0.055);
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        const ionMat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 } },
          vertexShader: /* glsl */`
            varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
            void main() {
              vUv = uv;
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: /* glsl */`
            uniform float uTime; uniform float uAlpha;
            varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
            void main() {
              float ndv = abs(dot(normalize(vNormal), normalize(vView)));
              float helixA = pow(0.5 + 0.5 * sin(vUv.x * 37.699 + vUv.y * 24.0 - uTime * 14.0), 2.4);
              float helixB = pow(0.5 + 0.5 * sin(vUv.x * 25.133 - vUv.y * 18.0 - uTime * 10.5), 2.8);
              float bands = 0.72 + 0.28 * sin(vUv.y * 42.0 - uTime * 22.0);
              float edgeRim = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.8) * 0.65;
              float core = pow(ndv, 1.15) * 0.68 + helixA * 0.48 + helixB * 0.34 + edgeRim;
              vec3 deep = vec3(0.06, 0.44, 0.98);
              vec3 cyan = vec3(0.28, 0.88, 1.0);
              vec3 bright = vec3(0.84, 0.99, 1.0);
              vec3 col = mix(deep, cyan, smoothstep(0.18, 0.65, core * bands));
              col = mix(col, bright, smoothstep(0.76, 1.18, core));
              float fadeEdge = smoothstep(0.03, 0.32, ndv);
              gl_FragColor = vec4(col * 1.18, clamp(core * fadeEdge * uAlpha, 0.0, 0.92));
            }
          `,
        });
        const outer = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 2.25, 34, 36, 1, true), ionMat);
        outer.position.y = 17;
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.36, 0.66, 34, 24, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
        );
        core.position.y = 17;
        // V59 菲涅尔等离子能量穹顶 Shader：透明内芯 + 电弧青蓝亮缘 + 柔和贴地衰减，彻底消除生硬塑料半圆切边
        const domeMat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending, fog: false,
          uniforms: { uTime: { value: 0 }, uAlpha: { value: 0.85 } },
          vertexShader: /* glsl */`
            varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal;
            void main() {
              vLocal = position;
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: /* glsl */`
            uniform float uTime; uniform float uAlpha;
            varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal;
            void main() {
              float ndv = clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0);
              float fresnel = pow(1.0 - ndv, 2.15);
              float ripple = 0.72 + 0.28 * sin(length(vLocal.xz) * 7.5 - uTime * 16.0);
              float groundFade = smoothstep(0.0, 0.42, vLocal.y);
              vec3 col = mix(vec3(0.08, 0.62, 1.0), vec3(0.75, 0.98, 1.0), fresnel);
              float alpha = (fresnel * 0.88 + 0.10 * ripple) * groundFade * uAlpha;
              gl_FragColor = vec4(col * 1.15, clamp(alpha, 0.0, 0.82));
            }
          `,
        });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(2.85, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.50), domeMat);
        g.add(outer, core, dome);
        g.traverse(o => { o.renderOrder = 9; });
        g.position.set(f.x, 0.06, f.y);
        f._mesh = g;
        f._ionMat = ionMat;
        f._domeMat = domeMat;
        r.scene.add(g);
      }
      const s = 0.35 + a * 0.95;
      f._mesh.children[0].scale.set(s, 1, s);
      f._mesh.children[1].scale.set(s, 1, s);
      f._mesh.children[2].scale.setScalar(1 + (1 - a) * 1.15);
      f._ionMat.uniforms.uTime.value = r.animTime + (1 - a) * 2.0;
      f._ionMat.uniforms.uAlpha.value = a * 0.92;
      f._mesh.children[1].material.opacity = a * 0.92;
      f._domeMat.uniforms.uTime.value = r.animTime + (1 - a) * 2.0;
      f._domeMat.uniforms.uAlpha.value = a * a * 0.86;
    } else if (f.type === 'nukeAim') {
      // 红军超武「战术核导弹」：真实 3D 红色核弹头自天顶呼啸垂直俯冲 + 红色核警示圈
      if (!f._mesh) {
        const g = new THREE.Group();
        const missile = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.28, 2.3, 12),
          new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.35, metalness: 0.65 }),
        );
        const warhead = new THREE.Mesh(
          new THREE.ConeGeometry(0.24, 0.85, 12),
          new THREE.MeshStandardMaterial({ color: 0xd9261c, roughness: 0.3, metalness: 0.4, emissive: 0xff3b18, emissiveIntensity: 0.9 }),
        );
        warhead.rotation.x = Math.PI;
        warhead.position.y = -1.55;
        const plume = new THREE.Mesh(
          new THREE.ConeGeometry(0.32, 3.4, 10, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
        );
        plume.position.y = 2.8;
        missile.add(body, warhead, plume);
        for (let i = 0; i < 4; i++) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.42), new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.5 }));
          fin.rotation.y = (i / 4) * Math.PI * 2;
          fin.position.set(Math.sin(fin.rotation.y) * 0.32, 0.85, Math.cos(fin.rotation.y) * 0.32);
          missile.add(fin);
        }
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(4.0, 4.5, 48),
          new THREE.MeshBasicMaterial({ color: 0xff4234, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; ring.renderOrder = 7;
        const cross = new THREE.Mesh(
          new THREE.RingGeometry(1.4, 1.75, 6),
          new THREE.MeshBasicMaterial({ color: 0xffd24d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        cross.rotation.x = -Math.PI / 2; cross.position.y = 0.11; cross.renderOrder = 7;
        g.add(missile, ring, cross);
        g.position.set(f.x, 0, f.y);
        f._mesh = g; f._missile = missile; f._ring = ring; f._cross = cross;
        r.scene.add(g);
      }
      const k = 1 - a;
      f._missile.position.y = Math.max(0.8, 34 * (1 - k * k));
      f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 8) * 0.05);
      f._cross.rotation.z = k * 5;
      if (r.animDt > 0 && (f._trailT = (f._trailT ?? 0) - r.animDt) <= 0) {
        f._trailT = 0.035;
        r.particles.spawn({
          layer: 'smoke', x: f.x, y: f._missile.position.y + 1.8, z: f.y,
          vy: 1.2, life: 0.65, size: 0.38, sizeEnd: 1.15, col0: 0xffc864, col1: 0x3a322e, alpha: 0.65,
        });
      }
    } else if (f.type === 'nukeHit') {
      // 红军超武「战术核导弹」引爆：真 3D 升腾炽热蘑菇云（火柱 + 威尔逊冷凝环 + 多瓣火球云盖）
      if (!f._done) {
        f._done = true;
        const r = f.r || 4.8;
        r.spawnScorch(f.x, f.y, 4.6);
        r.spawnSuperAftermath('nuke', f.x, f.y, r);
        r.particles.ring(f.x, f.y, 0.3, r, 0xffffff, 0.45);
        r.particles.ring(f.x, f.y, 0.5, r * 1.45, 0xff7824, 0.72);
        r.particles.ring(f.x, f.y, 0.4, r * 1.8, 0x62ff70, 0.92);
        for (let i = 0; i < 64; i++) {
          const ang = (i / 64) * Math.PI * 2 + Math.random() * 0.12;
          const spd = r * (1.1 + Math.random() * 1.9);
          r.particles.spawn({
            x: f.x + Math.cos(ang) * 0.6, y: 0.5 + Math.random() * 0.8, z: f.y + Math.sin(ang) * 0.6,
            vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 5.2, vz: Math.sin(ang) * spd,
            life: 0.9 + Math.random() * 0.55, size: 0.38, sizeEnd: 0.08,
            col0: 0xfff8d0, col1: i % 4 === 0 ? 0x68ff74 : 0xff4214, alpha: 0.96, grav: -4.8,
          });
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, 3.8, f.y);
          light.intensity = 46; light.distance = 38; light.visible = true; light.userData.ttl = 1.05;
        }
        r.addShake(1.0);
        r.triggerShockwaveAt(f.x, 1.5, f.y, 1.35, 0.06);
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        // V59 电影级无缝 3D 体积湍流核爆蘑菇云 Shader：FrontSide 消除纵缝重影 + 纯 3D 坐标采样绝无 UV 接缝 + 焦黑火山烟云包覆熔岩红金裂纹（杜绝死白过曝）
        const nukeShader = (isCap) => new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.FrontSide, fog: false,
          uniforms: { uTime: { value: 0 }, uProg: { value: 0 }, uAlpha: { value: 1 }, uCap: { value: isCap ? 1.0 : 0.0 } },
          vertexShader: /* glsl */`
            uniform float uTime; uniform float uCap;
            varying vec3 vPos; varying vec3 vNormal; varying vec3 vView; varying float vHeight;
            void main() {
              vec3 p = position;
              float roll = sin(p.x * 2.6 + uTime * 2.4) * cos(p.z * 2.6 - uTime * 2.1) * sin(p.y * 2.2 - uTime * 2.8);
              float disp = (0.12 + uCap * 0.16) * roll;
              p += normal * disp;
              vPos = p;
              vHeight = clamp(uCap > 0.5 ? (p.y + 0.85) / 2.65 : p.y, 0.0, 1.0);
              vec4 mv = modelViewMatrix * vec4(p, 1.0);
              vView = -mv.xyz;
              vNormal = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: /* glsl */`
            uniform float uTime; uniform float uProg; uniform float uAlpha; uniform float uCap;
            varying vec3 vPos; varying vec3 vNormal; varying vec3 vView; varying float vHeight;

            float hash3(vec3 p) {
              p = fract(p * 0.3183099 + 0.1);
              p *= 17.0;
              return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
            }
            float noise3(vec3 x) {
              vec3 i = floor(x), f = fract(x);
              f = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
                    mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                    mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
            }
            float fbm(vec3 p) {
              float v = 0.0, amp = 0.52;
              for (int i = 0; i < 4; i++) {
                v += amp * noise3(p);
                p = p * 2.02 + vec3(0.0, -uTime * 0.42, 0.0);
                amp *= 0.5;
              }
              return v;
            }

            void main() {
              vec3 n = normalize(vNormal);
              vec3 v = normalize(vView);
              float ndv = clamp(dot(n, v), 0.0, 1.0);
              // 纯 3D 坐标 fbm（彻底告别 UV 接缝竖线）+ 自下而上翻涌冷却梯度
              float turb = fbm(vPos * (uCap > 0.5 ? 0.92 : 1.32) + vec3(0.0, -uTime * 1.25, 0.0));
              float ridge = fbm(vPos * 1.85 + vec3(turb * 1.2, -uTime * 0.7, turb * 1.2));
              float cool = smoothstep(0.12, 0.85, uProg);
              float baseHeat = (1.0 - vHeight) * 0.36 + (1.0 - ndv) * 0.08;
              float heat = clamp(turb * 0.95 + ridge * 0.42 + baseHeat - cool * 0.46 - (uCap * vHeight * 0.24), 0.0, 1.0);
              // 火山焦烟暗脊 → 深红余烬 → 熔金烈焰 → 核芯白炽（保留饱和色阶，绝不死白成块）
              vec3 soot = vec3(0.11, 0.08, 0.08);
              vec3 ember = vec3(0.76, 0.20, 0.04);
              vec3 magma = vec3(0.98, 0.52, 0.10);
              vec3 coreGold = vec3(1.0, 0.88, 0.58);
              vec3 col = mix(soot, ember, smoothstep(0.24, 0.50, heat));
              col = mix(col, magma, smoothstep(0.50, 0.74, heat));
              col = mix(col, coreGold, smoothstep(0.76, 0.96, heat));
              // 顶部暗烟轮廓自阴影，显著增强立体翻卷感
              col *= (0.72 + 0.28 * ndv);
              float edgeSoft = smoothstep(0.06, 0.48, ndv);
              float alpha = clamp(edgeSoft * (0.78 + turb * 0.28) * uAlpha, 0.0, 0.94);
              gl_FragColor = vec4(col * (0.98 + (1.0 - cool) * 0.14), alpha);
            }
          `,
        });

        // 36 段车削曲面蘑菇云柱（下宽中细上喇叭口展开，自然过渡云盖）
        const stemPts = [
          [2.05, 0.0], [1.52, 0.14], [1.05, 0.32], [0.82, 0.56],
          [0.88, 0.78], [1.28, 0.94], [1.75, 1.04],
        ].map(([r, y]) => new THREE.Vector2(r, y));
        const stemMat = nukeShader(false);
        const stem = new THREE.Mesh(new THREE.LatheGeometry(stemPts, 36), stemMat);

        // 40 段连续曲面翻卷蘑菇云盖（底部内卷、腰部厚重外翻、顶部饱满穹顶）
        const capPts = [
          [0.65, -0.78], [1.95, -0.82], [3.15, -0.52], [3.55, 0.08],
          [3.25, 0.76], [2.42, 1.34], [1.28, 1.66], [0.02, 1.76],
        ].map(([r, y]) => new THREE.Vector2(r, y));
        const capMat = nukeShader(true);
        const cap = new THREE.Mesh(new THREE.LatheGeometry(capPts, 40), capMat);

        // V59 柔边威尔逊水汽冷凝云环 Shader（中心半透柔雾、边缘自然消散，不再是硬边白塑胶圈）
        const makeMistRingMat = (opacity) => new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.FrontSide, fog: false,
          uniforms: { uAlpha: { value: opacity } },
          vertexShader: /* glsl */`
            varying vec3 vNormal; varying vec3 vView;
            void main() {
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: /* glsl */`
            uniform float uAlpha;
            varying vec3 vNormal; varying vec3 vView;
            void main() {
              float ndv = clamp(abs(dot(normalize(vNormal), normalize(vView))), 0.0, 1.0);
              float soft = pow(ndv, 1.65);
              gl_FragColor = vec4(vec3(0.98, 0.88, 0.74), soft * uAlpha);
            }
          `,
        });
        const collarMat = makeMistRingMat(0.42);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.30, 14, 40), collarMat);
        collar.rotation.x = Math.PI / 2;
        const collar2Mat = makeMistRingMat(0.30);
        const collar2 = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.24, 12, 40), collar2Mat);
        collar2.rotation.x = Math.PI / 2;

        // V59 径向柔和衰减地面核闪光盘（替代硬边灰白半圆球，无缝融入焦土冲击波）
        const baseFlashMat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
          uniforms: { uAlpha: { value: 0.78 } },
          vertexShader: /* glsl */`
            varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
          `,
          fragmentShader: /* glsl */`
            uniform float uAlpha;
            varying vec2 vUv;
            void main() {
              float d = length(vUv * 2.0 - 1.0);
              float fall = pow(clamp(1.0 - d, 0.0, 1.0), 2.4);
              vec3 col = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.92, 0.65), fall);
              gl_FragColor = vec4(col, fall * uAlpha);
            }
          `,
        });
        const baseFlash = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 8.6), baseFlashMat);
        baseFlash.rotation.x = -Math.PI / 2;
        baseFlash.position.y = 0.08;
        g.add(stem, cap, collar, collar2, baseFlash);
        g.traverse(o => { o.renderOrder = 9; });
        g.position.set(f.x, 0.08, f.y);
        f._mesh = g;
        f._nuke = { stem, stemMat, cap, capMat, collar, collarMat, collar2, collar2Mat, baseFlash, baseFlashMat };
        r.scene.add(g);
      }
      const k = 1 - a;
      const rise = 1 - Math.pow(1 - Math.min(1, k * 1.45), 2.2);
      const fade = k < 0.62 ? 1 : Math.max(0, (1 - k) / 0.38);
      const h = 1.5 + rise * 6.2;
      const { stem, stemMat, cap, capMat, collar, collarMat, collar2, collar2Mat, baseFlash, baseFlashMat } = f._nuke;
      const tVal = r.animTime + k * 2.5;
      stem.scale.set(0.75 + rise * 0.42, h, 0.75 + rise * 0.42);
      stemMat.uniforms.uTime.value = tVal;
      stemMat.uniforms.uProg.value = k;
      stemMat.uniforms.uAlpha.value = fade * 0.94;
      cap.position.y = h + 0.15;
      cap.rotation.y = k * 0.7;
      cap.scale.setScalar(0.42 + rise * 0.78);
      capMat.uniforms.uTime.value = tVal;
      capMat.uniforms.uProg.value = k;
      capMat.uniforms.uAlpha.value = fade;
      collar.position.y = h * 0.54;
      collar.scale.setScalar(0.5 + rise * 1.02);
      collarMat.uniforms.uAlpha.value = fade * 0.46;
      collar2.position.y = h * 0.82;
      collar2.scale.setScalar(0.45 + rise * 0.95);
      collar2Mat.uniforms.uAlpha.value = fade * 0.32;
      baseFlash.scale.setScalar(0.85 + k * 1.35);
      baseFlashMat.uniforms.uAlpha.value = Math.max(0, 1 - k * 2.1) * 0.78;
    } else if (f.type === 'shieldHit' && !f._done) {
      f._done = true;
      r.particles.ring(f.x, f.y, 0.25, f.r || 1.0, 0x57ecff, 0.28);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
        r.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: 0.85, z: f.y + Math.sin(ang) * 0.45,
          vx: Math.cos(ang) * 2.8, vy: 1.0 + Math.random() * 1.6, vz: Math.sin(ang) * 2.8,
          life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xffffff, col1: 0x4ef0ff, alpha: 0.96,
        });
      }
    } else if (f.type === 'scan' && !f._done) {
      f._done = true;
      r.particles.ring(f.x, f.y, 0.6, f.r || 10, 0x59e9ff, 0.85);
      r.particles.ring(f.x, f.y, 0.2, (f.r || 10) * 0.55, 0xa8f6ff, 0.55);
    } else if (f.type === 'emp') {
      const r = f.r || 4.5;
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.3, r, 0x67f0ff, 0.48);
        r.particles.ring(f.x, f.y, 0.15, r * 1.18, 0xffffff, 0.36);
        for (let i = 0; i < 28; i++) {
          const ang = (i / 28) * Math.PI * 2;
          r.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: 0.4, z: f.y + Math.sin(ang) * 0.5,
            vx: Math.cos(ang) * r * 1.9, vy: 1.0 + Math.random() * 1.8, vz: Math.sin(ang) * r * 1.9,
            life: 0.42, size: 0.20, sizeEnd: 0.02, col0: 0xffffff, col1: 0x45d2ff, alpha: 0.96,
          });
        }
        r.addShake(0.36);
      }
      if (!f._mesh) {
        f._mesh = buildEmpDomeAndTendrils(r, f.x, f.y, r);
        r.scene.add(f._mesh);
      }
      const k = 1 - a;
      for (const c of f._mesh.children) {
        if (c.userData.isDome) {
          c.scale.setScalar(0.35 + k * r * 0.96);
          if (c.userData.domeMat) {
            c.userData.domeMat.uniforms.uAlpha.value = a;
            c.userData.domeMat.uniforms.uPhase.value = k * 2.4;
          }
        } else if (c.material) {
          c.material.opacity = (c.userData.baseO ?? 0.8) * a;
        }
      }
    } else if (f.type === 'airstrikeJet') {
      // PR #34 盟军 F4 双机超音速精导空袭：后掠隐身三角翼双机编队 + 玻璃座舱 + 双加力尾焰 + 镂空激光导引轨道
      if (!f._mesh) {
        const g = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x264d75, roughness: 0.28, metalness: 0.78 });
        const wingMat = new THREE.MeshStandardMaterial({ color: 0x4b6e91, roughness: 0.34, metalness: 0.72 });
        const canopyMat = new THREE.MeshStandardMaterial({ color: 0x8ef8ff, roughness: 0.14, metalness: 0.4, emissive: new THREE.Color(0x2ea8cc), emissiveIntensity: 0.9 });
        const glowMat = new THREE.MeshBasicMaterial({ color: 0x7efaff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
        const wingShape = new THREE.Shape();
        wingShape.moveTo(0.42, 0);
        wingShape.lineTo(-0.32, 0.95);
        wingShape.lineTo(-0.56, 0.88);
        wingShape.lineTo(-0.46, 0.18);
        wingShape.lineTo(-0.46, -0.18);
        wingShape.lineTo(-0.56, -0.88);
        wingShape.lineTo(-0.32, -0.95);
        wingShape.closePath();
        const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.045, bevelEnabled: false });
        wingGeo.rotateX(Math.PI / 2);
        const makeJet = (ox, oz) => {
          const j = new THREE.Group();
          const fuse = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.55, 8), bodyMat);
          fuse.rotation.z = -Math.PI / 2;
          const wing = new THREE.Mesh(wingGeo, wingMat);
          wing.position.set(-0.08, 0.02, 0);
          const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), canopyMat);
          canopy.scale.set(2.1, 0.7, 0.82);
          canopy.position.set(0.24, 0.09, 0);
          for (const s of [-1, 1]) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.035), wingMat);
            fin.position.set(-0.54, 0.15, s * 0.22);
            fin.rotation.x = s * 0.36;
            const burner = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.72, 6), glowMat);
            burner.rotation.z = Math.PI / 2;
            burner.position.set(-1.02, 0, s * 0.10);
            j.add(fin, burner);
          }
          j.add(fuse, wing, canopy);
          j.position.set(ox, 0, oz);
          return j;
        };
        const formation = new THREE.Group();
        formation.add(makeJet(0.45, -1.05), makeJet(-0.55, 1.05));
        formation.rotation.y = -(f.dir || -0.55);
        formation.rotation.x = 0.09;
        // 镂空双导轨 + 4 枚精导十字落点准星（告别纯色蓝条，呈现高精军事激光制导感）
        const strip = new THREE.Group();
        const railMat = new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
        for (const rz of [-0.62, 0.62]) {
          const rail = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 0.08), railMat);
          rail.rotation.x = -Math.PI / 2;
          rail.position.set(0, 0, rz);
          rail.renderOrder = 6;
          strip.add(rail);
        }
        for (let i = 0; i < 4; i++) {
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.48, 20), railMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set((i - 1.5) * 1.7, 0, 0);
          ring.renderOrder = 6;
          strip.add(ring);
        }
        strip.position.set(f.x, 0.075, f.y);
        strip.rotation.y = -(f.dir || -0.55);
        g.add(formation, strip);
        f._mesh = g;
        f._jets = formation;
        f._stripMat = railMat;
        r.scene.add(g);
      }
      const k = 1 - a; // 0 -> 1
      const dir = f.dir || -0.55;
      const travel = (k - 0.5) * 32;
      const jx = f.x + Math.cos(dir) * travel;
      const jz = f.y + Math.sin(dir) * travel;
      const jy = 5.4 + Math.abs(k - 0.5) * 3.8;
      f._jets.position.set(jx, jy, jz);
      if (f._stripMat) f._stripMat.opacity = Math.sin(k * Math.PI) * 0.68;
      if (r.animDt > 0 && (f._trailT = (f._trailT ?? 0) - r.animDt) <= 0) {
        f._trailT = 0.035;
        for (const oz of [-0.95, 0.95]) {
          const wx = jx - Math.sin(dir) * oz, wz = jz + Math.cos(dir) * oz;
          r.particles?.spawn?.({
            layer: 'smoke', x: wx, y: jy, z: wz,
            vx: 0, vy: -0.05, vz: 0, life: 0.65, size: 0.16, sizeEnd: 0.42,
            col0: 0xdff8ff, col1: 0x82b4cc, alpha: 0.44,
          });
        }
      }
    } else if (f.type === 'barrageFlare') {
      // PR #34 红军 F4 喀秋莎饱和炮击：地面猩红发烟信号弹 + 4.6 格覆盖警示圈 + 高空坠落火雨尾迹
      if (!f._mesh) {
        const g = new THREE.Group();
        const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry((f.r || 4.6) - 0.16, f.r || 4.6, 48),
          new THREE.MeshBasicMaterial({ color: 0xff6238, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(f.x, gy + 0.08, f.y);
        ring.renderOrder = 6;
        g.add(ring);
        f._mesh = g;
        f._ring = ring;
        r.scene.add(g);
      }
      f._ring.material.opacity = a * (0.55 + 0.25 * Math.sin(r.animTime * 16));
      if (r.animDt > 0 && (f._flareT = (f._flareT ?? 0) - r.animDt) <= 0) {
        f._flareT = 0.08;
        const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        r.particles?.spawn?.({
          layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.4, y: gy + 0.2, z: f.y + (Math.random() - 0.5) * 0.4,
          vx: 0.3, vy: 1.6, vz: 0.15, life: 0.75, size: 0.24, sizeEnd: 0.85,
          col0: 0xff5a38, col1: 0x421c16, alpha: 0.58,
        });
      }
    } else if (f.type === 'paradrop' && !f._done) {
      f._done = true;
      r.particles.ring(f.x, f.y, 0.3, f.r || 2.6, 0xff9a4d, 0.6);
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        r.particles.spawn({
          layer: 'smoke', x: f.x + Math.cos(ang) * 0.6, y: 0.25, z: f.y + Math.sin(ang) * 0.6,
          vx: Math.cos(ang) * 0.8, vy: 0.9, vz: Math.sin(ang) * 0.8,
          life: 0.7, size: 0.22, sizeEnd: 0.65, col0: 0xffb36b, col1: 0x4a3426, alpha: 0.38, grav: -0.3,
        });
      }
    } else if (f.type === 'ironCurtain' && !f._done) {
      f._done = true;
      const r = f.r || 4.2;
      r.particles.ring(f.x, f.y, 0.4, r, 0xff3b5c, 0.5);
      r.particles.ring(f.x, f.y, 0.15, r * 0.72, 0xff98aa, 0.35);
    } else if (f.type === 'crateDrop') {
      // V248 战略空投补给箱 3D 战术降落伞缓降着陆演出（共享单位几何体，风摆降落 + 地面着陆标靶环 + 着陆金环尘浪 + 伞衣倾倒淡出）
      const cgy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._mesh) {
        const pGeos = r._getParachuteGeos();
        const root = new THREE.Group();
        const rig = new THREE.Group();
        const canopyMat = new THREE.MeshStandardMaterial({
          color: 0xf4cc5a, emissive: 0x70490c, emissiveIntensity: 0.44,
          roughness: 0.62, metalness: 0.08, transparent: true, opacity: 0.96, side: THREE.DoubleSide,
        });
        const canopy = new THREE.Mesh(pGeos.canopy, canopyMat);
        canopy.position.y = 2.05;
        canopy.renderOrder = 10;
        const rimMat = new THREE.MeshStandardMaterial({
          color: 0x3b4826, roughness: 0.75, metalness: 0.15, transparent: true, opacity: 0.96, side: THREE.DoubleSide,
        });
        const rim = new THREE.Mesh(pGeos.rim, rimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 1.9;
        const cordMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc, transparent: true, opacity: 0.9 });
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
          const cord = new THREE.Mesh(pGeos.cord, cordMat);
          cord.position.set(Math.cos(ang) * 0.44, 1.28, Math.sin(ang) * 0.44);
          cord.rotation.z = -Math.cos(ang) * 0.38;
          cord.rotation.x = Math.sin(ang) * 0.38;
          rig.add(cord);
        }
        const crateMat = new THREE.MeshStandardMaterial({
          color: 0xffd24a, emissive: 0x8a580e, emissiveIntensity: 0.62,
          roughness: 0.38, metalness: 0.48, transparent: true, opacity: 0.98,
        });
        const box = new THREE.Mesh(pGeos.crate, crateMat);
        box.position.y = 0.26;
        rig.add(canopy, rim, box);
        const lzMat = new THREE.MeshBasicMaterial({
          color: 0xffd858, transparent: true, opacity: 0.72,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const lzRing = new THREE.Mesh(pGeos.lzRing, lzMat);
        lzRing.rotation.x = -Math.PI / 2;
        lzRing.position.y = 0.08;
        lzRing.renderOrder = 7;
        root.add(rig, lzRing);
        root.userData = { rig, canopy, rim, box, lzRing, canopyMat, rimMat, cordMat, crateMat, lzMat };
        root.position.set(f.x, cgy, f.y);
        f._mesh = root;
        r.scene.add(root);
      }
      const pose = computeParachuteDropPose(1 - a, cgy);
      const pu = f._mesh.userData;
      f._mesh.position.set(f.x, cgy, f.y);
      pu.rig.position.y = pose.y - cgy;
      pu.rig.rotation.z = pose.swayZ;
      pu.rig.rotation.y = (1 - a) * 1.4;
      pu.canopy.scale.set(1, pose.canopyScaleY, 1);
      pu.canopyMat.opacity = pose.opacity;
      pu.canopyMat.depthWrite = !pose.landed;
      pu.rimMat.opacity = pose.opacity;
      pu.rimMat.depthWrite = !pose.landed;
      pu.cordMat.opacity = pose.opacity * 0.9;
      pu.box.visible = !pose.landed;
      pu.lzRing.visible = !pose.landed;
      if (!pose.landed) {
        const descentK = Math.min(1, (1 - a) / 0.78);
        const lzSc = 0.62 + (1 - descentK) * 0.72;
        pu.lzRing.scale.setScalar(lzSc);
        pu.lzMat.opacity = 0.56 + 0.28 * Math.sin(r.animTime * 11);
      }
      if (pose.landed && !f._landed) {
        f._landed = true;
        r.particles.ring(f.x, f.y, 0.2, 2.4, 0xffd554, 0.72);
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          r.particles.spawn({
            layer: 'smoke', x: f.x + Math.cos(ang) * 0.35, y: cgy + 0.18, z: f.y + Math.sin(ang) * 0.35,
            vx: Math.cos(ang) * 1.5, vy: 0.38, vz: Math.sin(ang) * 1.5,
            life: 0.46, size: 0.22, sizeEnd: 0.58, col0: 0xe6d6b0, col1: 0x887c66, alpha: 0.48, drag: 2.4,
          });
        }
      }
    } else if (f.type === 'absorb' && !f._done) {
      f._done = true;
      const col = PAINT_HEX[w.paint(f.side)];
      for (let i = 0; i < 4; i++) {
        const k = i / 4;
        const sx = f.x1 + (f.x2 - f.x1) * k * 0.35, sz = f.y1 + (f.y2 - f.y1) * k * 0.35;
        const dx = f.x2 - sx, dz = f.y2 - sz;
        r.particles.spawn({
          x: sx, y: 0.45 + Math.random() * 0.25, z: sz,
          vx: dx * 3.6, vy: 0.35, vz: dz * 3.6,
          life: 0.26, size: 0.16, sizeEnd: 0.04, col0: 0xffffff, col1: col, alpha: 0.9,
        });
      }
    } else if (f.type === 'novaHit') {
      if (!f._done) {
        f._done = true;
        const col = PAINT_HEX[w.paint(f.side)];
        const accent = w.allied(w.localSide, f.side) ? 0xffd56b : 0xff9a52;
        r.particles.ring(f.x, f.y, .2, f.r, col, .55);
        r.particles.ring(f.x, f.y, .55, f.r * 1.18, accent, .78);
        r.particles.ring(f.x, f.y, .12, f.r * .72, 0xffffff, .35);
        for (let i = 0; i < 44; i++) {
          const ang = (i / 44) * Math.PI * 2 + Math.random() * 0.12;
          const spd = f.r * (1.3 + Math.random() * 1.4);
          r.particles.spawn({
            x: f.x + Math.cos(ang) * 0.35, y: 0.35 + Math.random() * 0.4, z: f.y + Math.sin(ang) * 0.35,
            vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 3.6, vz: Math.sin(ang) * spd,
            life: 0.55 + Math.random() * 0.3, size: 0.24, sizeEnd: 0.02,
            col0: 0xffffff, col1: i % 3 === 0 ? accent : col, alpha: 0.95, grav: -5.2,
          });
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, 2.2, f.y);
          light.intensity = 28;
          light.distance = 22;
          light.visible = true;
          light.userData.ttl = 0.48;
        }
        r.addShake(0.68);
        r.triggerShockwaveAt(f.x, 1.0, f.y, 1.0, 0.045);
      }
      if (!f._mesh) {
        const col = PAINT_HEX[w.paint(f.side)];
        const g = new THREE.Group();
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, f.r * 0.52, 26, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        pillar.position.y = 13;
        pillar.renderOrder = 8;
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, f.r * 0.22, 26, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        core.position.y = 13;
        core.renderOrder = 8;
        g.add(pillar, core);
        g.position.set(f.x, 0.08, f.y);
        f._mesh = g;
        r.scene.add(g);
      }
      const fade = a * a;
      f._mesh.scale.set(0.4 + (1 - a) * 0.85, 1, 0.4 + (1 - a) * 0.85);
      for (const child of f._mesh.children) child.material.opacity = fade * 0.9;
    } else if (f.type === 'ghost') {
      if (!f._mesh) {
        const g = new THREE.Group();
        const col = f.echo ? 0xffce64 : PAINT_HEX[w.paint(f.side)];
        // 沿折跃路径布置 3 枚渐变三角翼全息残影
        const shape = new THREE.BufferGeometry();
        shape.setAttribute('position', new THREE.Float32BufferAttribute([
          1.1, 0, 0,  -0.75, 0, -1.05,  -0.35, 0, 0,
          1.1, 0, 0,  -0.35, 0, 0,      -0.75, 0, 1.05,
          0.7, 0.14, 0, -0.55, 0.12, -0.55, -0.55, 0.12, 0.55,
        ], 3));
        for (let k = 0; k < 3; k++) {
          const t = 0.12 + k * 0.32;
          const m = new THREE.Mesh(
            shape.clone(),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          m.position.set(f.x1 + (f.x2 - f.x1) * t, 0.62, f.y1 + (f.y2 - f.y1) * t);
          m.rotation.y = -(f.dir ?? 0);
          m.scale.setScalar(0.75 + k * 0.12);
          m.renderOrder = 8;
          m.userData.phase = (k + 1) / 3;
          g.add(m);
        }
        shape.dispose();
        f._mesh = g;
        r.scene.add(g);
      }
      for (const m of f._mesh.children) {
        m.material.opacity = Math.max(0, a * 0.72 * m.userData.phase);
      }
    } else if (f.type === 'pulse' && !f._done) {
      f._done = true;
      if (w.allied(w.localSide, f.side) || w.fog[w.idx(Math.floor(f.x), Math.floor(f.y))] === 2) {
        const color = PAINT_HEX[w.paint(f.side)];
        r.particles.ring(f.x, f.y, .1, f.r, color, .38);
        r.particles.ring(f.x, f.y, .3, f.r, color, .65);
        r.addShake(.23);
        for (let i = 0; i < 32; i++) {
          const a = i * Math.PI / 16;
          r.particles.spawn({ x: f.x, y: .24, z: f.y, vx: Math.cos(a) * f.r * 2, vy: Math.random() * 3, vz: Math.sin(a) * f.r * 2,
            life: .48, size: .21, sizeEnd: .01, col0: 0xffffff, col1: color, alpha: .86, grav: -4 });
        }
      }
    } else if (f.type === 'hitMat') {
      if (!f._done) {
        f._done = true;
        triggerMaterialHit(r, f);
        const m = buildMaterialHitMesh(r, f);
        if (m) {
          f._mesh = m;
          r.scene.add(m);
        }
      }
      if (f._mesh) {
        const k = 1 - a;
        for (const c of f._mesh.children) {
          if (c.userData.expand) c.scale.setScalar(0.65 + k * 1.15);
          if (c.userData.vel) {
            c.position.addScaledVector(c.userData.vel, r.animDt * 0.85);
            c.userData.vel.y -= 9.5 * r.animDt;
            c.rotation.x += r.animDt * 6;
            c.rotation.z += r.animDt * 4;
          }
          if (c.material) c.material.opacity = (c.userData.baseO ?? 0.9) * Math.min(1, a * 1.35);
        }
      }
    } else if (f.type === 'promote') {
      if (!f._done) {
        f._done = true;
        const isAce = (f.level || 1) >= 2;
        const col = isAce ? 0xffd24a : 0x62eeff;
        const pgy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        r.particles.ring(f.x, f.y, 0.2, isAce ? 2.2 : 1.55, col, 0.48);
        if (isAce) r.particles.ring(f.x, f.y, 0.35, 2.75, 0xfff0b0, 0.34);
        for (let i = 0; i < (isAce ? 18 : 10); i++) {
          const ang = (i / (isAce ? 18 : 10)) * Math.PI * 2;
          r.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: pgy + 0.25, z: f.y + Math.sin(ang) * 0.45,
            vx: Math.cos(ang) * (isAce ? 1.3 : 0.9), vy: 1.9 + Math.random() * 2.2, vz: Math.sin(ang) * (isAce ? 1.3 : 0.9),
            life: 0.58 + Math.random() * 0.26, size: isAce ? 0.16 : 0.13, sizeEnd: 0.02,
            col0: 0xffffff, col1: col, alpha: 0.94,
          });
        }
        if (isAce) r.addShake(0.18);
        const ptx = Math.floor(f.x), pty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ptx, pty) && w.fog[w.idx(ptx, pty)] === 2)) {
          r.floatText?.spawnKind('promote', f.x, pgy + 1.35, f.y, { level: f.level || 1 });
        }
      }
      if (!f._mesh) {
        const pgy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        f._mesh = buildPromotePillar(f.x, f.y, f.level || 1, pgy);
        r.scene.add(f._mesh);
      }
      const k = 1 - a;
      for (const c of f._mesh.children) {
        if (c.userData.veilMat) {
          c.userData.veilMat.uniforms.uAlpha.value = a;
          c.userData.veilMat.uniforms.uPhase.value = k * 2.6;
        } else if (c.userData.isRing === 1) {
          c.position.y = 0.24 + k * 2.2;
          c.scale.setScalar(1 + k * 0.55);
          c.material.opacity = (c.userData.baseO ?? 0.86) * a;
        } else if (c.userData.isRing === 2) {
          c.position.y = 0.56 + k * 2.6;
          c.scale.setScalar(1 + k * 0.42);
          c.material.opacity = (c.userData.baseO ?? 0.72) * a;
        } else if (c.userData.isStar) {
          c.position.y = 1.25 + k * 1.45;
          c.rotation.y = k * 5.2;
          c.material.opacity = (c.userData.baseO ?? 0.94) * a;
        } else if (c.material) {
          c.material.opacity = (c.userData.baseO ?? 0.8) * a;
        }
      }
    } else if (f.type === 'buildUnfold') {
      // PR #21 建筑展开全息激光扫描框 + 四角焊接火花 + 落地气浪扬尘
      const bw = f.w || 2, bh = f.h || 2;
      if (!f._mesh) {
        const col = PAINT_HEX[w.paint(f.side)] ?? 0x5ae8ff;
        const g = new THREE.Group();
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(bw * 1.04, 0.12, bh * 1.04),
          new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.9, depthWrite: false }),
        );
        const pad = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(bw, bh) * 0.45, Math.max(bw, bh) * 0.62, 4),
          new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.rotation.z = Math.PI / 4;
        pad.position.y = 0.07;
        g.add(frame, pad);
        g.position.set(f.x, 0, f.y);
        f._mesh = g; f._frame = frame; f._pad = pad;
        r.scene.add(g);
        for (let c = 0; c < 4; c++) {
          const cx = f.x + (c % 2 ? 0.48 : -0.48) * bw;
          const cz = f.y + (c < 2 ? 0.48 : -0.48) * bh;
          r.particles.dust(cx, cz);
          for (let s = 0; s < 3; s++) {
            const ang = Math.random() * Math.PI * 2;
            r.particles.spawn({
              layer: 'spark', x: cx, y: 0.35, z: cz,
              vx: Math.cos(ang) * (1.2 + Math.random() * 1.8), vy: 1.5 + Math.random() * 1.8, vz: Math.sin(ang) * (1.2 + Math.random() * 1.8),
              life: 0.36, size: 0.11, sizeEnd: 0.02, col0: 0xffffff, col1: col, alpha: 0.95, grav: -8.5, bounce: true,
            });
          }
        }
      }
      const k = 1 - a;
      f._frame.position.y = 0.12 + k * 2.1;
      f._frame.material.opacity = Math.sin(k * Math.PI) * 0.95;
      f._pad.scale.setScalar(0.85 + k * 0.35);
      f._pad.material.opacity = a * 0.62;
    } else if (f.type === 'healPulse') {
      if (!f._done) {
        f._done = true;
        const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        r.particles.ring(f.x, f.y, 0.14, 0.88, 0x52ffb8, 0.34);
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
          r.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.28, y: gy + 0.3, z: f.y + Math.sin(ang) * 0.28,
            vx: 0, vy: 1.15 + Math.random() * 0.5, vz: 0,
            life: 0.45, size: 0.12, sizeEnd: 0.03, col0: 0xd6fff0, col1: 0x2ce89a, alpha: 0.95,
          });
        }
      }
    } else if (f.type === 'minePlant') {
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.15, 1.35, PAINT_HEX[w.paint(f.side)] ?? 0x5ef6ff, 0.36);
      }
    } else if (f.type === 'mineBlast') {
      // PR #32 反装甲地雷引爆：高耸泥土冲击柱 + 橙红爆轰冲击波 + 碎铁火花 + 弹坑 + 3D 断履飘字
      if (!f._done) {
        f._done = true;
        const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        r.particles.ring(f.x, f.y, 0.18, (f.r || 2.3) * 1.15, 0xff6b24, 0.36);
        r.particles.ring(f.x, f.y, 0.12, (f.r || 2.3) * 0.65, 0xfff0b0, 0.24);
        for (let i = 0; i < 12; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.6 + Math.random() * 1.8;
          r.particles.spawn({
            layer: 'smoke', x: f.x + Math.cos(ang) * 0.25, y: gy + 0.2, z: f.y + Math.sin(ang) * 0.25,
            vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
            life: 0.7 + Math.random() * 0.4, size: 0.28, sizeEnd: 0.85,
            col0: 0x5c4632, col1: 0x26201a, alpha: 0.72, grav: -5.2,
          });
        }
        for (let i = 0; i < 18; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 2.0 + Math.random() * 4.2;
          r.particles.spawn({
            layer: 'spark', x: f.x, y: gy + 0.3, z: f.y,
            vx: Math.cos(ang) * spd, vy: 2.4 + Math.random() * 3.8, vz: Math.sin(ang) * spd,
            life: 0.45 + Math.random() * 0.3, size: 0.14, sizeEnd: 0.02,
            col0: 0xfff6c4, col1: 0xff5414, alpha: 1, grav: -9.8, bounce: true,
          });
        }
        r.spawnScorch(f.x, f.y, 1.05, true);
        r.addShake(0.38);
        const mtx = Math.floor(f.x), mty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(mtx, mty) && w.fog[w.idx(mtx, mty)] === 2)) {
          r.floatText?.spawnKind('mineBlast', f.x, gy + 1.32, f.y, null, { force: true });
        }
      }
    } else if (f.type === 'fuelBlast') {
      // PR #31 / #46 电影级 3D 体积湍流黑体爆轰（熔岩裂纹火球着色器 + 焦黑柴油翻滚烟壳 + 橙金光环 + 强橙点光 + GPU 屏幕冲击波）
      const r = f.r || 4.2;
      const gy = r.terrainField ? Math.max(-0.18, r.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.32, r * 1.25, f.chain ? 0xff7e18 : 0xff5410, 0.52);
        r.particles.ring(f.x, f.y, 0.18, r * 0.76, 0xffbe42, 0.34);
        // 外翻焦黑柴油烟柱（强暗烟轮廓把 3D 体积熔岩火球衬得极具层次）
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
          const spd = 0.65 + Math.random() * 1.75;
          r.particles.spawn({
            layer: 'smoke', x: f.x + Math.cos(ang) * 0.72, y: gy + 0.52 + Math.random() * 0.45, z: f.y + Math.sin(ang) * 0.72,
            vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
            life: 1.45 + Math.random() * 0.75, size: 0.58, sizeEnd: 1.95,
            col0: 0x281b15, col1: 0x0e0c0b, alpha: 0.84, grav: -0.18,
          });
        }
        // 高速溅射滚烫火花弹片
        for (let i = 0; i < 32; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 3.2 + Math.random() * 5.8;
          r.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.4, y: gy + 0.58, z: f.y + Math.sin(ang) * 0.4,
            vx: Math.cos(ang) * spd, vy: 3.0 + Math.random() * 4.8, vz: Math.sin(ang) * spd,
            life: 0.62 + Math.random() * 0.48, size: 0.18, sizeEnd: 0.03,
            col0: 0xffd878, col1: 0xff4208, alpha: 1, grav: -10.2, bounce: true,
          });
        }
        r.spawnScorch(f.x, f.y, 1.45, true);
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.color.setHex(0xff6b18);
          light.position.set(f.x, gy + 2.1, f.y);
          light.intensity = f.chain ? 46 : 36;
          light.distance = 24;
          light.visible = true;
          light.userData.ttl = 0.52;
        }
        r.addShake(f.chain ? 0.68 : 0.48);
        r.triggerShockwaveAt(f.x, gy + 0.65, f.y, f.chain ? 1.15 : 0.90, f.chain ? 0.048 : 0.034);
        r.scenic?.notifyExplosion?.(f.x, f.y, r);
        const ftx = Math.floor(f.x), fty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
          r.floatText?.spawnKind('fuelBlast', f.x, gy + 1.85, f.y, { chain: !!f.chain }, { force: !!f.chain });
        }
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        const fbMat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.FrontSide,
          uniforms: { uTime: { value: 0 }, uProg: { value: 0 }, uAlpha: { value: 1 } },
          vertexShader: /* glsl */`
            uniform float uTime; uniform float uProg;
            varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
            void main() {
              vec3 p = position;
              float disp = sin(p.x * 4.2 + uTime * 3.8) * cos(p.y * 4.5 - uTime * 3.1) * sin(p.z * 4.2 + uTime * 2.9);
              float disp2 = sin(p.x * 8.4 - uTime * 5.0) * cos(p.z * 7.8 + uTime * 4.2) * 0.45;
              p += normal * (0.20 + uProg * 0.14) * (disp + disp2);
              vPos = p;
              vec4 mv = modelViewMatrix * vec4(p, 1.0);
              vView = -mv.xyz;
              vNormal = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }`,
          fragmentShader: /* glsl */`
            uniform float uTime; uniform float uProg; uniform float uAlpha;
            varying vec3 vPos; varying vec3 vNormal; varying vec3 vView;
            float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
            float n3(vec3 p) {
              vec3 i = floor(p), f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x), mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
                mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x), mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y),
                f.z
              );
            }
            float fbm(vec3 p) {
              float v = 0.0, a = 0.54;
              for (int i = 0; i < 4; i++) { v += a * n3(p); p = p * 2.1 + vec3(0.0, -uTime * 0.9, 0.0); a *= 0.48; }
              return v;
            }
            void main() {
              vec3 n = normalize(vNormal);
              vec3 v = normalize(vView);
              float ndv = abs(dot(n, v));
              float t = fbm(vPos * 1.9 + vec3(0.0, -uTime * 1.6, 0.0));
              float cool = smoothstep(0.18, 0.90, uProg);
              float heat = clamp(t * 1.38 + ndv * 0.24 - cool * 0.52, 0.0, 1.0);
              vec3 soot = vec3(0.08, 0.05, 0.04);
              vec3 crimson = vec3(0.92, 0.16, 0.03);
              vec3 molten = vec3(1.00, 0.50, 0.08);
              vec3 core = vec3(1.00, 0.88, 0.42);
              vec3 col = mix(soot, crimson, smoothstep(0.24, 0.50, heat));
              col = mix(col, molten, smoothstep(0.46, 0.72, heat));
              col = mix(col, core, smoothstep(0.74, 0.94, heat));
              float edgeSoft = smoothstep(0.06, 0.54, ndv);
              float alpha = clamp(edgeSoft * (0.76 + t * 0.34) * uAlpha, 0.0, 0.96);
              gl_FragColor = vec4(col * (1.28 + (1.0 - cool) * 0.35), alpha);
            }`,
        });
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 3), fbMat);
        core.position.y = 0.72;
        core.renderOrder = 9;
        const lobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 2), fbMat);
        lobe.position.set(0.52, 0.48, -0.34);
        lobe.rotation.set(0.6, 1.2, 0.3);
        lobe.renderOrder = 9;
        const lobe2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.64, 2), fbMat);
        lobe2.position.set(-0.46, 0.52, 0.38);
        lobe2.rotation.set(-0.5, 2.4, 0.7);
        lobe2.renderOrder = 9;
        const rimWave = new THREE.Mesh(
          new THREE.RingGeometry(0.86, 1.0, 36),
          new THREE.MeshBasicMaterial({ color: 0xff7b22, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        rimWave.rotation.x = -Math.PI / 2;
        rimWave.position.y = 0.14;
        rimWave.renderOrder = 8;
        g.add(core, lobe, lobe2, rimWave);
        g.position.set(f.x, gy, f.y);
        f._mesh = g;
        f._fb = { core, lobe, lobe2, fbMat, rimWave };
        r.scene.add(g);
      }
      const k = 1 - a;
      const { core, lobe, lobe2, fbMat, rimWave } = f._fb;
      const grow = 0.92 + Math.pow(k, 0.42) * (r * 0.36);
      core.scale.set(grow * 1.12, grow * 0.96, grow * 1.12);
      core.position.y = 0.58 + k * 0.85;
      core.rotation.y = k * 1.4;
      lobe.scale.setScalar(grow * 0.86);
      lobe.position.set(0.52 * grow, 0.44 + k * 0.72, -0.34 * grow);
      lobe2.scale.setScalar(grow * 0.78);
      lobe2.position.set(-0.46 * grow, 0.48 + k * 0.65, 0.38 * grow);
      fbMat.uniforms.uTime.value = r.animTime + k * 2.2;
      fbMat.uniforms.uProg.value = 0.14 + k * 0.86;
      fbMat.uniforms.uAlpha.value = Math.min(1, a * 1.65);
      rimWave.scale.setScalar(0.85 + k * r * 1.15);
      rimWave.material.opacity = Math.max(0, a * 0.86);
    } else if (f.type === 'weldArc') {
      // PR #31 工程师前线电弧焊修：高能蓝白焊接锯齿弧光 + 装甲接触点滚烫橙金飞溅焊花
      if (!f._mesh) {
        const gy1 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x1, f.y1)) : 0;
        const gy2 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x2, f.y2)) : 0;
        const pts = [];
        const segs = 6;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const jitter = (i === 0 || i === segs) ? 0 : 0.14;
          pts.push(new THREE.Vector3(
            f.x1 + (f.x2 - f.x1) * t + (Math.random() - 0.5) * jitter,
            gy1 + 0.44 + (gy2 + 0.54 - (gy1 + 0.44)) * t + Math.sin(t * Math.PI) * 0.14 + (Math.random() - 0.5) * jitter * 0.7,
            f.y1 + (f.y2 - f.y1) * t + (Math.random() - 0.5) * jitter,
          ));
        }
        const g = new THREE.Group();
        const outerMat = new THREE.MeshBasicMaterial({ color: 0x3ef2ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
        const innerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending, depthWrite: false });
        const upAxis = new THREE.Vector3(0, 1, 0);
        for (let i = 0; i < segs; i++) {
          const aPt = pts[i], bPt = pts[i + 1];
          const dirV = new THREE.Vector3().subVectors(bPt, aPt);
          const len = Math.max(0.02, dirV.length());
          const mid = new THREE.Vector3().addVectors(aPt, bPt).multiplyScalar(0.5);
          const q = new THREE.Quaternion().setFromUnitVectors(upAxis, dirV.normalize());
          const outerSeg = new THREE.Mesh(new THREE.CylinderGeometry(f.burst ? 0.055 : 0.036, f.burst ? 0.055 : 0.036, len, 6), outerMat);
          outerSeg.position.copy(mid);
          outerSeg.quaternion.copy(q);
          const innerSeg = new THREE.Mesh(new THREE.CylinderGeometry(f.burst ? 0.024 : 0.016, f.burst ? 0.024 : 0.016, len, 5), innerMat);
          innerSeg.position.copy(mid);
          innerSeg.quaternion.copy(q);
          g.add(outerSeg, innerSeg);
        }
        const flash = new THREE.Mesh(
          new THREE.SphereGeometry(f.burst ? 0.28 : 0.16, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xc2fbff, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        flash.position.set(f.x2, gy2 + 0.54, f.y2);
        g.add(flash);
        f._mesh = g; f._flash = flash; f._mats = [outerMat, innerMat, flash.material];
        r.scene.add(g);
        const sparkCount = f.burst ? 16 : 6;
        for (let i = 0; i < sparkCount; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (f.burst ? 2.1 : 1.3) + Math.random() * 2.2;
          r.particles.spawn({
            layer: 'spark', x: f.x2, y: gy2 + 0.54, z: f.y2,
            vx: Math.cos(ang) * spd, vy: 1.4 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
            life: 0.28 + Math.random() * 0.22, size: 0.11, sizeEnd: 0.02,
            col0: 0xffffff, col1: i % 3 === 0 ? 0x5eeeff : 0xff9a28, alpha: 1, grav: -9.8, bounce: true,
          });
        }
        if (f.burst) r.particles.ring(f.x2, f.y2, 0.2, 1.85, 0x5ef6ff, 0.42);
        const wtx = Math.floor(f.x2), wty = Math.floor(f.y2);
        if (w.spectating || (w.inBounds(wtx, wty) && w.fog[w.idx(wtx, wty)] === 2)) {
          r.floatText?.spawnKind('weld', f.x2, gy2 + 1.2, f.y2, { patch: !!f.burst, heal: f.burst ? '+35%' : '+24' }, { force: !!f.burst });
        }
      }
      if (f._mats) for (const m of f._mats) m.opacity = a;
      if (f._flash) f._flash.scale.setScalar(0.75 + Math.random() * 0.55);
    } else if (f.type === 'flankCrit') {
      // PR #21 侧背穿甲暴击：橙金扇形火花雨 + 锋锐破甲冲击环 + PR #31 3D 暴击飘字
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.15, 1.35, 0xffaa2b, 0.28);
        const cGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        const ctx = Math.floor(f.x), cty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ctx, cty) && w.fog[w.idx(ctx, cty)] === 2)) {
          r.floatText?.spawnKind('flankCrit', f.x, cGy + 1.22, f.y);
        }
        const baseDir = f.dir || 0;
        for (let i = 0; i < 16; i++) {
          const ang = baseDir + (Math.random() - 0.5) * 1.65;
          const spd = 2.4 + Math.random() * 3.8;
          r.particles.spawn({
            layer: 'spark', x: f.x, y: 0.48, z: f.y,
            vx: Math.cos(ang) * spd, vy: 1.6 + Math.random() * 2.6, vz: Math.sin(ang) * spd,
            life: 0.38 + Math.random() * 0.22, size: 0.15, sizeEnd: 0.02,
            col0: 0xfff8d0, col1: 0xff6b14, alpha: 1, grav: -9.5, bounce: true,
          });
        }
      }
    } else if (f.type === 'shatterCrit') {
      // V48 满层破甲爆裂处决：高能猩金爆裂火花 + 破甲飘字 + 镜头重击微震
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.2, 1.75, 0xff5228, 0.34);
        const sGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        const stx = Math.floor(f.x), sty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(stx, sty) && w.fog[w.idx(stx, sty)] === 2)) {
          r.floatText?.spawnKind('shatterCrit', f.x, sGy + 2.05, f.y, null, { force: true });
        }
        for (let i = 0; i < 20; i++) {
          const ang = (f.dir || 0) + (Math.random() - 0.5) * Math.PI * 1.4;
          const spd = 3.0 + Math.random() * 4.4;
          r.particles.spawn({
            layer: 'spark', x: f.x, y: sGy + 0.55, z: f.y,
            vx: Math.cos(ang) * spd, vy: 2.0 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
            life: 0.42 + Math.random() * 0.2, size: 0.17, sizeEnd: 0.02,
            col0: 0xfff4c2, col1: 0xff3b18, alpha: 1, grav: -9.8, bounce: true,
          });
        }
        r.addShake(0.16);
      }
    } else if (f.type === 'ricochet') {
      // V81 重甲跳弹可读性反馈：锐利冷银偏导闪光 + 3D 跳弹战术飘字
      if (!f._done) {
        f._done = true;
        const rGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        const rtx = Math.floor(f.x), rty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(rtx, rty) && w.fog[w.idx(rtx, rty)] === 2)) {
          r.particles.ring(f.x, f.y, 0.14, 0.92, 0x8ce2ff, 0.24);
          r.floatText?.spawnKind('ricochet', f.x, rGy + 1.18, f.y);
        }
      }
    } else if (f.type === 'bossInterruptFx' || f.type === 'bossPhaseFx' || f.type === 'suppressedFx' || f.type === 'retreatFx' || f.type === 'dodgeFx') {
      if (!f._done) {
        f._done = true;
        const fGy = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        const ftx = Math.floor(f.x), fty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
          if (f.type === 'bossInterruptFx') {
            r.particles.ring(f.x, f.y, 0.25, 2.6, 0x4ef4ff, 0.42);
            r.floatText?.spawnKind('bossInterrupt', f.x, fGy + 1.65, f.y, null, { force: true });
            r.addShake(0.24);
          } else if (f.type === 'bossPhaseFx') {
            r.particles.ring(f.x, f.y, 0.35, 3.6, 0xff4234, 0.52);
            r.floatText?.spawnKind('bossPhase', f.x, fGy + 1.8, f.y, null, { force: true });
            r.addShake(0.32);
          } else if (f.type === 'suppressedFx') {
            r.floatText?.spawnKind('suppressed', f.x, fGy + 1.05, f.y);
          } else if (f.type === 'retreatFx') {
            r.floatText?.spawnKind('retreat', f.x, fGy + 1.25, f.y, { count: f.count }, { force: true });
          } else if (f.type === 'dodgeFx') {
            r.floatText?.spawnKind('dodge', f.x, fGy + 1.2, f.y, null, { force: true });
          }
        }
      }
    } else if (f.type === 'crush') {
      // PR #21 重坦碾压步兵：地表扬尘震环 + 镜头微震
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.12, 0.95, 0xd8a866, 0.26);
        for (let i = 0; i < 8; i++) {
          const ang = Math.random() * Math.PI * 2;
          r.particles.spawn({
            layer: 'smoke', x: f.x, y: 0.18, z: f.y,
            vx: Math.cos(ang) * (0.8 + Math.random() * 1.2), vy: 0.5 + Math.random() * 0.6, vz: Math.sin(ang) * (0.8 + Math.random() * 1.2),
            life: 0.45, size: 0.16, sizeEnd: 0.44, col0: 0x8b6c4a, col1: 0x2a241d, alpha: 0.52,
          });
        }
        r.addShake(0.14);
      }
    } else if (f.type === 'shatter') {
      // PR #21 旗舰 / 核电 / 建造厂解体：8 块高速翻滚 3D 装甲金属残片 + 拖尾火烟
      if (!f._mesh) {
        const g = new THREE.Group();
        const col = PAINT_HEX[w.paint(f.side)] ?? 0x6b7c8c;
        const shardMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.72, metalness: 0.65, emissive: col, emissiveIntensity: 0.35 });
        const shards = [];
        const rad = f.r || 1.3;
        for (let i = 0; i < 8; i++) {
          const m = new THREE.Mesh(
            new THREE.BoxGeometry(0.18 + (i % 3) * 0.09, 0.09 + (i % 2) * 0.06, 0.24 + ((i + 1) % 3) * 0.08),
            shardMat,
          );
          const ang = (i / 8) * Math.PI * 2 + (f.x * 0.7 % 0.6);
          const spd = (1.8 + (i % 3) * 1.15) * rad;
          m.userData = {
            vx: Math.cos(ang) * spd, vz: Math.sin(ang) * spd, vy: 3.4 + (i % 4) * 1.05,
            rx: 5 + i * 1.3, ry: 4 + (i % 3) * 2.1, rz: 6 - (i % 2) * 2.5,
          };
          g.add(m);
          shards.push(m);
        }
        g.position.set(f.x, 0, f.y);
        f._mesh = g; f._shards = shards;
        r.scene.add(g);
        r.addShake(0.68);
      }
      const k = 1 - a;
      const t = k * 1.4;
      for (const m of f._shards) {
        const d = m.userData;
        const y = Math.max(0.08, 0.45 + d.vy * t - 4.9 * t * t);
        m.position.set(d.vx * t, y, d.vz * t);
        if (y > 0.1) {
          m.rotation.x += r.animDt * d.rx;
          m.rotation.y += r.animDt * d.ry;
          m.rotation.z += r.animDt * d.rz;
        }
      }
    } else if (f.type === 'waterSplash') {
      if (!f._done) {
        f._done = true;
        r.particles?.explosion?.(f.x, f.y, f.r || 1.4, true);
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
          const spd = 1.1 + Math.random() * 2.2;
          r.particles?.spawn?.({
            x: f.x, y: 0.15, z: f.y,
            vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
            life: 0.55 + Math.random() * 0.25, size: 0.24, sizeEnd: 0.06,
            col0: 0xe6fbff, col1: 0x3ec2e8, alpha: 0.9, grav: -8.5,
          });
        }
      }
    } else if (f.type === 'boom') {
      if (!f._done) {
        f._done = true;
        const alt = f.alt || 0;
        const inWater = r.world.tileAt(Math.floor(f.x), Math.floor(f.y)) === T.WATER;
        triggerWeaponImpact(r, f, inWater);
        r.livingActors?.dispatchEvent({ type: 'boom', x: f.x, z: f.y, radius: Math.max(8, (f.r || 1) * 5.2), big: !!(f.nuke || (f.r || 0) >= 1.2) }, r.livingContext());
        if (f.nuke) {
          // 核电站殉爆：辐射绿闪 + 第二道大冲击波环 + 放射性烟柱
          r.particles.ring(f.x, f.y, 0.3, f.r * 3.2, 0xbfffb0, 0.7);
          for (let i = 0; i < 10; i++) {
            r.particles.spawn({
              x: f.x, y: 0.5, z: f.y, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3,
              life: 0.8, size: 0.3, sizeEnd: 0.9, col0: 0xc8ffb0, col1: 0x2a5f2a, alpha: 0.85, grav: -1.5,
            });
          }
        }
        if (alt) {
          // 空中爆炸（基洛夫坠落）：高空爆燃火球 + 坠落燃烧残骸雨
          r.particles.spawn({
            x: f.x, y: alt, z: f.y, life: 0.5, size: f.r * 1.5, sizeEnd: f.r * 2.6,
            col0: 0xfff6cc, col1: 0xff8a2a, alpha: 1,
          });
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            r.particles.spawn({
              x: f.x + Math.cos(a) * 0.6, y: alt, z: f.y + Math.sin(a) * 0.6,
              vx: Math.cos(a) * (1 + Math.random() * 2), vy: 0.3 + Math.random(), vz: Math.sin(a) * (1 + Math.random() * 2),
              life: 0.9 + Math.random() * 0.7, size: 0.13, sizeEnd: 0.32,
              col0: 0xffd070, col1: 0xb81e06, alpha: 0.95, grav: -6.5,
            });
          }
        }
        const light = r.boomLights.find(l => !l.visible);
        if (light) {
          light.color.setHex(f.nuke ? 0x80ff66 : 0xff7824);
          light.position.set(f.x, Math.max(1.4, alt), f.y);
          light.intensity = 16 * f.r;
          light.distance = 12 + f.r * 5;
          light.visible = true;
          light.userData.ttl = 0.34;
        }
        r.addShake(f.shake ?? Math.min(0.55, f.r * (f.nuke ? 0.5 : 0.3)));
        if ((f.r || 0) >= 1.8 || f.nuke) {
          r.triggerShockwaveAt(f.x, Math.max(0.5, alt), f.y, Math.min(1.05, (f.r || 1.8) * 0.36), f.nuke ? 0.05 : 0.026);
        }
        // PR #27 爆炸波及自然生态：惊飞林间鸟群 + 震落树叶 + 通知野生动物与地勤避险
        r.scenic?.notifyExplosion?.(f.x, f.y, f.r || 1.2);
        if (!alt && r.flock && (r.animTime - (r._lastFlockT ?? -99)) > 1.8) {
          let treeHit = null;
          const btx = Math.floor(f.x), bty = Math.floor(f.y);
          for (let dy = -5; dy <= 5 && !treeHit; dy += 2) {
            for (let dx = -5; dx <= 5 && !treeHit; dx += 2) {
              if (w.tileAt(btx + dx, bty + dy) === T.TREE) treeHit = { x: btx + dx + 0.5, z: bty + dy + 0.5 };
            }
          }
          if (treeHit) {
            r._lastFlockT = r.animTime;
            const ty0 = r.terrainField ? Math.max(0, r.terrainField.heightAt(treeHit.x, treeHit.z)) : 0;
            r.flock.flush(treeHit.x, ty0, treeHit.z, 6);
            for (let k = 0; k < 10; k++) {
              const la = Math.random() * Math.PI * 2;
              r.particles?.spawn?.({
                layer: 'spark', x: treeHit.x + (Math.random() - 0.5) * 1.4, y: ty0 + 1.2 + Math.random() * 0.8, z: treeHit.z + (Math.random() - 0.5) * 1.4,
                vx: Math.cos(la) * 1.5, vy: 0.9 + Math.random() * 1.1, vz: Math.sin(la) * 1.5,
                life: 1.1 + Math.random() * 0.5, size: 0.14, sizeEnd: 0.10, col0: 0x6ea848, col1: 0x9c7e38, alpha: 0.88, grav: -1.4,
              });
            }
          }
        }
      }
    } else if (f.type === 'wreck') {
      // 燃烧残骸：一次性生成炭化车体（贴合 3D 地形高度）+ 持续翻滚浓烟与升腾火星 + 末期淡出
      if (!f._mesh) {
        f._mesh = makeWreck(f.heavy);
        const wy = r.terrainField ? r.terrainField.heightAt(f.x, f.y) : 0;
        f._mesh.position.set(f.x, wy, f.y);
        f._mesh.rotation.y = Math.random() * Math.PI * 2;
        f._mats = [];
        f._mesh.traverse(m => { if (m.isMesh) { m.material.transparent = true; f._mats.push(m.material); } });
        r.scene.add(f._mesh);
      }
      if (r.animDt > 0 && (f.smokeT = (f.smokeT ?? 0) - r.animDt) <= 0) {
        f.smokeT = 0.16 + Math.random() * 0.14;
        const wy = f._mesh.position.y;
        r.particles.spawn({
          layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.34, y: wy + 0.34, z: f.y + (Math.random() - 0.5) * 0.34,
          vx: (Math.random() - 0.5) * 0.25, vy: 0.92 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.25,
          life: 1.25 + Math.random() * 0.55, size: 0.22, sizeEnd: 0.92, col0: 0x3c3834, col1: 0x181614, alpha: 0.44, grav: -0.28,
        });
        r.particles.spawn({
          x: f.x + (Math.random() - 0.5) * 0.22, y: wy + 0.3, z: f.y + (Math.random() - 0.5) * 0.22, vx: 0, vy: 0.72, vz: 0,
          life: 0.28, size: 0.17, sizeEnd: 0.32, col0: 0xffb84d, col1: 0xff3300, alpha: 0.82, grav: 0.6,
        });
        if (Math.random() < 0.65) {
          r.particles.spawn({
            layer: 'spark', x: f.x + (Math.random() - 0.5) * 0.25, y: wy + 0.32, z: f.y + (Math.random() - 0.5) * 0.25,
            vx: (Math.random() - 0.5) * 0.9, vy: 1.4 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.9,
            life: 0.55 + Math.random() * 0.35, size: 0.12, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5210, alpha: 0.95, grav: -1.8,
          });
        }
      }
      if (f.ttl < 120) {
        const o = Math.max(0, f.ttl / 120);
        for (const m of f._mats) m.opacity = o;
      }
    } else if (f.type === 'superAim') {
      // 轨道动能炮：天顶充能光柱 + 地面警示环（renderOrder 高于迷雾层——天基武器俯瞰全场）
      if (!f._mesh) {
        const g = new THREE.Group();
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 1.7, 70, 16, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xbef2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
        );
        beam.position.y = 35;
        beam.renderOrder = 5;
        g.add(beam);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(2.7, 3.1, 40),
          new THREE.MeshBasicMaterial({ color: 0xff6a5c, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.1;
        ring.renderOrder = 5;
        g.add(ring);
        g.position.set(f.x, 0, f.y);
        g.renderOrder = 5;
        f._mesh = g; f._beam = beam; f._ring = ring;
        r.scene.add(g);
      }
      const k = 1 - f.ttl / f.max;
      f._beam.material.opacity = Math.min(0.55, Math.max(0, k - 0.12) * 0.85);
      f._beam.scale.setScalar(0.4 + k * 0.9);
      f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 4) * 0.06);
      f._ring.material.opacity = 0.55 + 0.35 * Math.sin(k * 22);
    } else if (f.type === 'repair') {
      const gy2 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._done) {
        f._done = true;
        const cnt = f.x1 != null ? 7 : 4;
        for (let i = 0; i < cnt; i++) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 0.8 + Math.random() * 1.4;
          r.particles.spawn({
            layer: 'spark',
            x: f.x + Math.cos(ang) * 0.28, y: gy2 + 0.45 + Math.random() * 0.25, z: f.y + Math.sin(ang) * 0.28,
            vx: Math.cos(ang) * sp, vy: 1.1 + Math.random() * 1.2, vz: Math.sin(ang) * sp,
            life: 0.34, size: 0.14, sizeEnd: 0.02,
            col0: 0xffffff, col1: 0x4effc8, alpha: 0.96, grav: -6.5, bounce: true,
          });
        }
      }
      // PR #37 修理厂立体青翠全息焊修光束 + 目标车体脉冲维修环
      if (f.x1 != null && f.y1 != null) {
        if (!f._mesh) {
          const gy1 = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x1, f.y1)) : 0;
          const g = new THREE.Group();
          const p1 = new THREE.Vector3(f.x1, gy1 + 1.08, f.y1);
          const p2 = new THREE.Vector3(f.x, gy2 + 0.48, f.y);
          const len = Math.max(0.1, p1.distanceTo(p2));
          const dir = p2.clone().sub(p1).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          const mid = p1.clone().addScaledVector(dir, len * 0.5);
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.035, 0.055, len, 8, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xe6fff8, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          core.position.copy(mid); core.quaternion.copy(q);
          const sheath = new THREE.Mesh(
            new THREE.CylinderGeometry(0.095, 0.18, len, 10, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x3ef2c8, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          sheath.position.copy(mid); sheath.quaternion.copy(q);
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.42, 0.54, 24),
            new THREE.MeshBasicMaterial({ color: 0x5effd4, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(f.x, gy2 + 0.09, f.y);
          g.add(core, sheath, ring);
          const glowTex = typeof document !== 'undefined' ? r.ensureHitGlowTex() : null;
          if (glowTex) {
            const flare = new THREE.Sprite(new THREE.SpriteMaterial({
              map: glowTex, color: 0x8effe8, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
            }));
            flare.position.set(f.x, gy2 + 0.52, f.y);
            flare.scale.setScalar(0.85);
            g.add(flare);
            f._flare = flare;
          }
          g.traverse(o => { o.renderOrder = 9; });
          f._mesh = g; f._core = core; f._sheath = sheath; f._ring = ring;
          r.scene.add(g);
        }
        const flick = 0.76 + 0.24 * Math.sin(r.animTime * 42 + f.x * 5);
        f._core.material.opacity = 0.95 * a * flick;
        f._sheath.material.opacity = 0.44 * a * flick;
        f._ring.material.opacity = 0.72 * a;
        f._ring.scale.setScalar(0.85 + (1 - a) * 0.35);
        if (f._flare) {
          f._flare.material.opacity = 0.92 * a * flick;
          f._flare.scale.setScalar(0.72 + flick * 0.36);
        }
      }
    } else if (f.type === 'oreDeposit') {
      // V55 精修矿车归巢倾倒金晶：严守战争迷雾 + 去掉矿车驶离后滞空长棍 + 柔和炉口金辉与金粒飞溅
      const otx = Math.floor(f.x), oty = Math.floor(f.y);
      const oreSeen = w.spectating || (f.side && w.allied(w.localSide, f.side))
        || (w.inBounds(otx, oty) && w.fog[w.idx(otx, oty)] === 2);
      if (!oreSeen) {
        if (f._mesh) f._mesh.visible = false;
        continue;
      }
      const gyR = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._done) {
        f._done = true;
        r.particles.ring(f.x, f.y, 0.22, 1.25, 0xffd258, 0.24);
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 0.7 + Math.random() * 1.25;
          r.particles.spawn({
            layer: 'spark',
            x: f.x + Math.cos(ang) * 0.34, y: gyR + 0.76 + Math.random() * 0.22, z: f.y + Math.sin(ang) * 0.34,
            vx: Math.cos(ang) * sp, vy: 1.5 + Math.random() * 1.35, vz: Math.sin(ang) * sp,
            life: 0.36 + Math.random() * 0.16, size: 0.095, sizeEnd: 0.02,
            col0: 0xffe89c, col1: 0xd98418, alpha: 0.72, grav: -5.8, bounce: true,
          });
        }
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        // 克制温润的炉口金辉（NormalBlending 低透明柔边，不触发 Bloom 死白过曝，且无僵硬滞空长棍）
        const glowTex = typeof document !== 'undefined' ? r.ensureHitGlowTex() : null;
        const glow = glowTex
          ? new THREE.Sprite(new THREE.SpriteMaterial({
              map: glowTex, color: 0xf0b238, transparent: true, opacity: 0.34, depthWrite: false,
            }))
          : new THREE.Mesh(
              new THREE.RingGeometry(0.18, 0.65, 24),
              new THREE.MeshBasicMaterial({ color: 0xf0b238, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
            );
        if (!glowTex) glow.rotation.x = -Math.PI / 2;
        glow.position.set(f.x, gyR + 0.96, f.y);
        glow.scale.setScalar(1.0);
        g.add(glow);
        g.traverse(o => { o.renderOrder = 9; });
        f._mesh = g; f._glow = glow;
        r.scene.add(g);
      }
      f._mesh.visible = true;
      const pulse = 0.85 + 0.15 * Math.sin(r.animTime * 22);
      if (f._glow) {
        f._glow.material.opacity = 0.32 * a * pulse;
        f._glow.scale.setScalar(0.84 + (1 - a) * 0.32);
      }
    } else if (f.type === 'landmarkPulse') {
      // PR #38 战略地标运作脉冲波（油井金波收益 / 战地医院 6 格翠绿医疗波）
      const gyL = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
      const isHosp = f.kind === 'hospital';
      const col = isHosp ? 0x4effb4 : 0xffd654;
      if (!f._done) {
        f._done = true;
        const n = isHosp ? 8 : 6;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
          const rad = 0.6 + Math.random() * (isHosp ? 2.2 : 0.8);
          r.particles.spawn({
            layer: 'spark',
            x: f.x + Math.cos(ang) * rad, y: gyL + 0.45, z: f.y + Math.sin(ang) * rad,
            vx: Math.cos(ang) * 0.45, vy: 1.3 + Math.random() * 1.1, vz: Math.sin(ang) * 0.45,
            life: 0.55, size: 0.16, sizeEnd: 0.03,
            col0: 0xffffff, col1: col, alpha: 0.92, grav: 0.2,
          });
        }
      }
      if (!f._mesh) {
        const g = new THREE.Group();
        const innerR = isHosp ? 0.96 : 0.92;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(innerR, 1.0, 48),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(f.x, gyL + 0.09, f.y);
        ring.renderOrder = 8;
        g.add(ring);
        f._mesh = g; f._ring = ring;
        r.scene.add(g);
      }
      const k = 1 - a;
      const maxR = f.r || 2.3;
      f._ring.scale.setScalar(0.55 + k * (maxR - 0.55));
      f._ring.material.opacity = (isHosp ? 0.62 : 0.74) * a;
    } else if (f.type === 'spawn') {
      if (!f._done) {
        f._done = true;
        for (let i = 0; i < 6; i++) {
          const a = Math.random() * Math.PI * 2;
          r.particles.spawn({
            layer: 'smoke', x: f.x + Math.cos(a) * 0.3, y: 0.15, z: f.y + Math.sin(a) * 0.3,
            vx: Math.cos(a) * 1.1, vy: 0.35 + Math.random() * 0.3, vz: Math.sin(a) * 1.1,
            life: 0.6 + Math.random() * 0.3, size: 0.2, sizeEnd: 0.6,
            col0: 0x8a8072, col1: 0x554e44, alpha: 0.3, grav: -0.1, drag: 2,
          });
        }
      }
    } else if (f.type === 'livingIcon') {
      // V53 极简头顶矢量动态微标（喇叭声波 speak / 惊叹号 alert / 欢呼星标 cheer / 音符 note / 金矿纯数字 ore）
      if (!f._mesh || f._dirty) {
        f._dirty = false;
        const tex = r.getLivingIconTexture(f.icon, f.color || '#62f2ff', f.label || '');
        if (!f._mesh) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
          sp.renderOrder = 25;
          f._mesh = sp;
          f._age = 0;
          r.scene.add(sp);
        } else {
          f._mesh.material.map = tex;
          f._mesh.material.needsUpdate = true;
          f._age = 0;
        }
      }
      f._age = (f._age || 0) + r.animDt;
      const follow = f.entityId != null ? w.entities.get(f.entityId) : null;
      const ix = (follow && !follow.dead) ? follow.x : f.x;
      const iz = (follow && !follow.dead) ? follow.y : f.y;
      const gy = r.terrainField ? Math.max(0, r.terrainField.heightAt(ix, iz)) : 0;
      const pop = f._age < 0.14 ? 0.45 + (f._age / 0.14) * 0.7 : 1 + Math.max(0, 0.24 - f._age) * 0.8;
      const pulse = f.icon === 'speak' ? 1 + Math.sin(r.animTime * 15) * 0.08 : f.icon === 'alert' ? 1 + Math.sin(r.animTime * 18) * 0.06 : 1;
      const isPill = f.icon === 'ore' && f.label;
      const sx = (isPill ? 1.55 : 0.92) * pop * pulse;
      const sy = (isPill ? 0.68 : 0.92) * pop * pulse;
      const bob = f.icon === 'cheer' || f.icon === 'note' ? Math.sin(r.animTime * 9) * 0.12 : 0;
      const rise = isPill ? Math.min(0.65, f._age * 0.48) : 0;
      f._mesh.scale.set(sx, sy, 1);
      f._mesh.position.set(ix, gy + (f.yOffset ?? 1.25) + bob + rise, iz);
      f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / Math.max(8, f.max * 0.28)));
    } else if (f.type === 'text') {
      // V55 战斗飘字严守战争迷雾 + 去重 + 局部(5.8格≤2)与全屏(≤3)上限，彻底告别交火叠罗汉与迷雾透视！
      const ttx = Math.floor(f.x), tty = Math.floor(f.y);
      const textSeen = w.spectating || w.replaying || (f.side && w.allied(w.localSide, f.side))
        || (w.inBounds(ttx, tty) && w.fog[w.idx(ttx, tty)] === 2);
      if (!textSeen) {
        if (f._mesh) f._mesh.visible = false;
        else f.ttl = 0;
        continue;
      }
      if (!f._mesh) {
        const label = locText(f.text);
        const near = [];
        const activeAll = [];
        let dup = false;
        for (let j = 0; j < w.fx.length; j++) {
          const o = w.fx[j];
          if (o === f || o.type !== 'text' || !o._mesh || o.ttl <= 4) continue;
          activeAll.push(o);
          const d = Math.hypot(o.x - f.x, o.y - f.y);
          if (d < 6.0 && o._label === label) { dup = true; break; }
          if (d < 5.8) near.push(o);
        }
        if (dup) { f.ttl = 0; continue; }
        if (near.length >= 2) {
          near.sort((a, b) => a.ttl - b.ttl);
          const drop = near.shift();
          if (drop) drop.ttl = Math.min(drop.ttl, 4);
        } else if (activeAll.length >= 3) {
          activeAll.sort((a, b) => a.ttl - b.ttl);
          const drop = activeAll.shift();
          if (drop) drop.ttl = Math.min(drop.ttl, 4);
        }
        const cv = document.createElement('canvas');
        cv.width = 400; cv.height = 68;
        const c = cv.getContext('2d');
        const fontPx = label.length > 10 ? 23 : 28;
        c.font = `800 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineJoin = 'round';
        c.strokeStyle = 'rgba(6, 13, 22, 0.94)';
        c.lineWidth = 6.0;
        c.strokeText(label, 200, 34);
        c.shadowColor = 'rgba(0,0,0,0.85)';
        c.shadowBlur = 5;
        c.fillStyle = f.color;
        c.fillText(label, 200, 34);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        sp.scale.set(3.25, 0.56, 1);
        sp.renderOrder = 24;
        f._mesh = sp;
        f._label = label;
        f._rise = 0;
        // 避让邻近飘字的垂直高度，保证清晰分行不重叠
        const usedSlot = near.some(o => (o._ySlot || 0) === 0) ? 1 : 0;
        f._ySlot = usedSlot;
        r.scene.add(sp);
      }
      f._mesh.visible = true;
      f._rise += r.animDt * 0.58;
      f._mesh.position.set(f.x, 1.12 + (f._ySlot || 0) * 0.72 + f._rise, f.y);
      f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / (f.max * 0.45)));
    } else if (f.type === 'muzzle') {
      if (!f._done) {
        f._done = true;
        const my = r.terrainField ? Math.max(0, r.terrainField.heightAt(f.x, f.y)) : 0;
        triggerWeaponMuzzle(r.particles, f, my);
        // PR #27 实弹炮塔开火向右侧抛射旋转黄铜弹壳
        if (r.casings && ['cannon', 'hcannon', 'apocW', 'railW', 'aamissile', 'hoverMg'].includes(f.weapon)) {
          r.casings.eject(f.x, my, f.y, f.dir || 0, f.weapon === 'hcannon' || f.weapon === 'apocW' ? 1.25 : 0.95);
        }
        // 灯池只给近处枪口焰用：远处火光抢爆灯池会让真正的爆炸丢灯光
        const near = r.cam && Math.hypot(f.x - r.cam.x, f.y - r.cam.y) < 20;
        if (f.big && near) {
          const light = r.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, my + (f.alt > 0 ? f.alt : 0.6), f.y);
            light.intensity = 5;
            light.distance = 6;
            light.visible = true;
            light.userData.ttl = 0.09;
          }
        }
      }
    } else if (f.type === 'beam' || f.type === 'tracer') {
      if (!f._mesh) {
        const beam = f.type === 'beam';
        const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 0.42, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? (beam ? 0.5 : 0.35), f.y2);
        f._mesh = buildSignatureBeam(r, f, p1, p2, r.ensureHitGlowTex());
        r.scene.add(f._mesh);
      }
      for (const child of f._mesh.children) child.material.opacity = child.userData.baseO * a;
    }
  }
  // 清理已结束的特效
  for (let i = w.fx.length - 1; i >= 0; i--) {
    const f = w.fx[i];
    if (f.ttl <= 0) {
      if (f._mesh) {
        r.disposeFxMesh(f);
        f._mesh = null;
      }
      r.meshedFx.delete(f);
      w.fx.splice(i, 1);
    } else if (f._mesh) r.meshedFx.add(f);
  }
  // 被截断挤出的特效：不再在 fx 列表里但 mesh 还挂在场景上，就地回收
  if (r.meshedFx.size) {
    const alive = new Set(w.fx);
    for (const f of r.meshedFx) {
      if (alive.has(f)) continue;
      r.disposeFxMesh(f);
      f._mesh = null;
      r.meshedFx.delete(f);
    }
  }
  // 爆炸灯衰减（秒级；暂停时冻结）
  for (const l of r.boomLights) {
    if (!l.visible) continue;
    if (frozen) continue;
    if ((l.userData.ttl -= r.frameDt) <= 0) { l.visible = false; l.intensity = 0; }
    else l.intensity *= Math.pow(0.02, r.frameDt);
  }
  // 瘫痪电弧池衰减（暂停时冻结）
  for (const a of r.stunArcs ?? []) {
    if (a.ttl > 0 && !frozen && (a.ttl -= r.frameDt) <= 0) a.line.visible = false;
  }
  // 冷却熔岩弹坑贴花平滑降温（白热 → 橙红 → 熄灭；暂停时冻结）
  for (const m of r.moltenPool ?? []) {
    if (!m || !m.visible) continue;
    if (!frozen) m.userData.ttl -= r.frameDt;
    if (m.userData.ttl <= 0) { m.visible = false; continue; }
    const k = m.userData.ttl / m.userData.max;
    m.material.opacity = Math.min(0.95, Math.pow(k, 1.35) * 0.96);
  }
  // PR #11：3D 物理反弹弹片 + 空中马赫电磁环 + 建筑延迟连环殉爆
  if (!frozen) {
    const dt = r.animDt ?? r.frameDt ?? 0;
    r.debris?.update(dt, r.particles);
    for (const s of r.machRings?.pool ?? []) {
      if (!s.mesh.visible) continue;
      if ((s.ttl -= dt) <= 0) { s.mesh.visible = false; continue; }
      const k = 1 - s.ttl / s.max;
      s.mesh.scale.setScalar(0.55 + k * 1.45);
      s.mat.opacity = (1 - k) * 0.85;
    }
    if (r.secondaryBooms?.length) {
      for (let i = r.secondaryBooms.length - 1; i >= 0; i--) {
        const sb = r.secondaryBooms[i];
        if ((sb.delay -= dt) <= 0) {
          r.particles?.explosion?.(sb.x, sb.y, sb.r, false);
          r.debris?.burst(sb.x, 0.45, sb.y, 4, 0.9, true);
          r.addShake(0.18);
          r.secondaryBooms.splice(i, 1);
        }
      }
    }
  }
}

// 换绑新世界（开局重开所选地图）：重建地形层、清空实体网格与弹道/拖尾状态

export function spawnScorch(r, x, y, radius = 1.2, hot = true) {
  if (!r.scorchTex || !r.scorchPool) return;
  const baseY = r.terrainField ? r.terrainField.heightAt(x, y) : 0;
  let m = r.scorchPool[r.scorchCursor];
  if (!m) {
    const mat = new THREE.MeshBasicMaterial({
      map: r.scorchTex, transparent: true, opacity: 0.84, depthWrite: false,
    });
    if (r.worldFog) applyWorldFog(mat, r.worldFog.uniforms);
    m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 2;
    r.scene.add(m);
    r.scorchPool[r.scorchCursor] = m;
  }
  const rot = Math.random() * Math.PI * 2;
  r.scorchCursor = (r.scorchCursor + 1) % 44;
  m.position.set(x, baseY + 0.024, y);
  m.rotation.z = rot;
  m.scale.setScalar(radius);
  m.visible = true;

  if (hot && r.moltenTex && r.moltenPool) {
    let glow = r.moltenPool[r.moltenCursor];
    if (!glow) {
      const gMat = new THREE.MeshBasicMaterial({
        map: r.moltenTex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      if (r.worldFog) applyWorldFog(gMat, r.worldFog.uniforms);
      glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), gMat);
      glow.rotation.x = -Math.PI / 2;
      glow.renderOrder = 3;
      r.scene.add(glow);
      r.moltenPool[r.moltenCursor] = glow;
    }
    r.moltenCursor = (r.moltenCursor + 1) % 24;
    glow.position.set(x, baseY + 0.032, y);
    glow.rotation.z = rot;
    glow.scale.setScalar(radius * 0.78);
    glow.userData.max = 4.2;
    glow.userData.ttl = 4.2;
    glow.material.opacity = 0.95;
    glow.visible = true;
  }
}

// PR #27 地形自适应持久装甲车辙 / 机甲脚印 / 战损漏油渍（环形池 240 枚 + 45 秒自然风化淡出）
export function stampTrack(r, x, y, dir, scale = 0.85, opts = null) {
  if (!r.trackTex || !r.trackPool) return;
  const baseY = r.terrainField ? Math.max(0, r.terrainField.heightAt(x, y)) : 0;
  const tile = r.world?.tileAt(Math.floor(x), Math.floor(y)) ?? T.GRASS;
  const st = trackStyleForTile(tile, r.world?.mapType, r.scenic?.weather);
  let m = r.trackPool[r.trackCursor];
  if (!m) {
    const mat = new THREE.MeshBasicMaterial({
      map: r.trackTex, color: st.tint, transparent: true, opacity: st.opacity, depthWrite: false,
    });
    if (r.worldFog) applyWorldFog(mat, r.worldFog.uniforms);
    m = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.78), mat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 1;
    r.scene.add(m);
    r.trackPool[r.trackCursor] = m;
  }
  r.trackCursor = (r.trackCursor + 1) % 240;
  const isOil = !!opts?.oil;
  const isMech = !!opts?.mech;
  m.material.color.setHex(isOil ? 0x101318 : isMech ? 0x1e1a16 : st.tint);
  const baseOp = isOil ? 0.68 : opts?.sharp ? Math.min(0.84, st.opacity + 0.16) : st.opacity;
  m.material.opacity = baseOp;
  m.userData.baseOp = baseOp;
  m.userData.age = 0;
  m.position.set(x, baseY + 0.018, y);
  m.rotation.z = -dir;
  m.scale.set(isMech ? scale * 0.82 : scale, isOil ? scale * 0.72 : scale, 1);
  m.visible = true;
}

// 生态动态环境微粒：阳光微尘/峡谷火星 + 矿晶偶发闪光 + 河谷晨雾轻缕（严守战争迷雾，零透视）
export function syncAmbient(r) {
  if (!(r.animDt > 0) || !r.particles || !r.viewCam) return;
  const budget = r.quality?.particleBudget ?? 1;
  if (budget < 0.4) return;
  r.ambientT = (r.ambientT ?? 0) - r.animDt;
  if (r.ambientT > 0) return;
  r.ambientT = (0.14 + Math.random() * 0.10) / Math.max(0.5, budget);

  const w = r.world;
  const cx = r.viewCam.x, cz = r.viewCam.y;
  const span = Math.min(20, Math.max(10, (r.viewCam.dist ?? 24) * 0.62));
  const isSeen = (tx, ty) => w.inBounds(tx, ty) && (w.spectating || w.fog[w.idx(tx, ty)] === 2);

  // 1) 随风飘浮的阳光尘粒 / 玄武峡谷余烬火星
  const ax = cx + (Math.random() - 0.5) * span * 2;
  const az = cz + (Math.random() - 0.5) * span * 2;
  if (isSeen(Math.floor(ax), Math.floor(az))) {
    const map = w.mapType || 'standard';
    const isEmber = map === 'maze';
    r.particles.spawn({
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
      r.particles.spawn({
        layer: 'spark',
        x: tx + 0.2 + Math.random() * 0.6, y: 0.22 + Math.random() * 0.35, z: ty + 0.2 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 0.15, vy: 0.25 + Math.random() * 0.2, vz: (Math.random() - 0.5) * 0.15,
        life: 0.55 + Math.random() * 0.35, size: 0.20, sizeEnd: 0.02,
        col0: 0xffffff, col1: 0xffd058, alpha: 0.92,
      });
      break;
    }
    if (tile === T.WATER) {
      r.particles.spawn({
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
export function disposeFxMesh(r, f) {
  const m = f._mesh;
  if (!m) return;
  r.scene.remove(m);
  const mats = new Set();
  m.traverse(o => {
    if (o.isSprite) {
      if (o.material?.map && o.material.map !== r.hitGlowTex && !o.material.map?.userData?.shared) o.material.map.dispose();
      if (o.material) mats.add(o.material);
    } else if (o.isMesh || o.isLine) {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      if (o.material) mats.add(o.material);
    }
  });
  for (const mat of mats) {
    if (!mat.userData?.shared) mat.dispose();
  }
}

// 瘫痪单位/磁暴线圈随机小电弧（复用 6 段折线，对象池上限 6 条）
export function spawnStunArc(r, x, y, baseY = 0.25) {
  r.stunArcs ??= [];
  let arc = r.stunArcs.find(a => a.ttl <= 0);
  if (!arc) {
    if (r.stunArcs.length >= 6) arc = r.stunArcs[0];
    else {
      arc = { line: new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })), ttl: 0 };
      r.scene.add(arc.line);
      r.stunArcs.push(arc);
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

