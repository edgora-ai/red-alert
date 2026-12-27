// Red Alert L4 3D Hero Skill, Tactical Combat & Commander Support Power VFX Subsystem
// Modular sibling handler invoked by fxPowersAndSupers.js (strictly acyclic).

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { hasFullVision } from '../sim/visibility.js';
import { updateTurretPopFx } from './destructionSystem.js';
import { buildEmpDomeAndTendrils } from './weaponVfx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { computeParachuteDropPose } from '../data/indicatorSpecs.js';

export function handleHeroAndSupportFx(ren, w, f, a, frozen) {
  if (f.type === 'railbeam') {
    // 泰坦终极技「电磁贯穿炮」：超宽青白光束 + 4 道电磁加速环 + 沿线焦土爆闪
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x1, f.y1, 0.2, 2.2, 0x57ecff, 0.36);
      for (let i = 1; i <= 6; i++) {
        const k = i / 6;
        const sx = f.x1 + (f.x2 - f.x1) * k, sy = f.y1 + (f.y2 - f.y1) * k;
        if (i % 2 === 0) ren.spawnScorch(sx, sy, 1.35);
        for (let j = 0; j < 6; j++) {
          const ang = Math.random() * Math.PI * 2;
          ren.particles.spawn({
            x: sx, y: 0.72, z: sy,
            vx: Math.cos(ang) * (1.2 + Math.random() * 2.4), vy: 0.8 + Math.random() * 2.2, vz: Math.sin(ang) * (1.2 + Math.random() * 2.4),
            life: 0.42, size: 0.2, sizeEnd: 0.02, col0: 0xffffff, col1: 0x38e8ff, alpha: 0.96, grav: -3.5,
          });
        }
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x1, 1.8, f.y1);
        light.intensity = 28; light.distance = 22; light.visible = true; light.userData.ttl = 0.42;
      }
      ren.addShake(0.62);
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
      const gp1 = new THREE.Vector3(f.x1, 0.06, f.y1), gp2 = new THREE.Vector3(f.x2, 0.06, f.y2);
      const scar = new THREE.Mesh(
        new THREE.PlaneGeometry(0.75, gp1.distanceTo(gp2)),
        new THREE.MeshBasicMaterial({ color: 0x6ef8ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      scar.position.copy(gp1).add(gp2).multiplyScalar(0.5);
      scar.rotation.x = -Math.PI / 2;
      scar.rotation.z = -Math.atan2(f.x2 - f.x1, f.y2 - f.y1);
      scar.userData.baseO = 0.72;
      ren.stretchBetween(core, p1, p2);
      ren.stretchBetween(outer, p1, p2);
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
      ren.scene.add(g);
    }
    const wScale = 0.25 + a * 0.95;
    f._mesh.children[0].scale.x = f._mesh.children[0].scale.z = wScale;
    f._mesh.children[1].scale.x = f._mesh.children[1].scale.z = wScale;
    for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
  } else if (f.type === 'carpetFlame') {
    if (!f._done) {
      f._done = true;
      ren.spawnScorch(f.x, f.y, 2.3);
      ren.particles.ring(f.x, f.y, 0.25, f.r || 2.1, 0xff5a18, 0.48);
    }
    if (ren.animDt > 0 && Math.random() < ren.animDt * 18) {
      const ang = Math.random() * Math.PI * 2, rr = Math.random() * 1.1;
      ren.particles.spawn({
        x: f.x + Math.cos(ang) * rr, y: 0.2, z: f.y + Math.sin(ang) * rr,
        vx: (Math.random() - 0.5) * 0.4, vy: 1.5 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.4,
        life: 0.45, size: 0.34, sizeEnd: 0.05, col0: 0xffe080, col1: 0xd92808, alpha: 0.88,
      });
    }
  } else if (f.type === 'juggernautStart' && !f._done) {
    f._done = true;
    const r = f.r || 2.8;
    ren.particles.ring(f.x, f.y, 0.25, r, 0xff4c24, 0.46);
    ren.particles.ring(f.x, f.y, 0.5, r * 1.25, 0xffbe42, 0.62);
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      ren.particles.spawn({
        x: f.x + Math.cos(ang) * 0.4, y: 0.4, z: f.y + Math.sin(ang) * 0.4,
        vx: Math.cos(ang) * r * 2.1, vy: 1.4 + Math.random() * 2.2, vz: Math.sin(ang) * r * 2.1,
        life: 0.42, size: 0.22, sizeEnd: 0.03, col0: 0xfff0a0, col1: 0xff3b18, alpha: 0.95, grav: -4.5,
      });
    }
    ren.addShake(0.42);
  } else if (f.type === 'doctrinePulse' && !f._done) {
    f._done = true;
    const r = f.r || 5.2;
    const hex = typeof f.color === 'string' ? parseInt(f.color.replace('#', ''), 16) : (f.color || 0x6df6ff);
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    ren.particles.ring(f.x, f.y, 0.35, r, hex, 0.62);
    ren.particles.ring(f.x, f.y, 0.75, r * 1.24, 0xfff0a8, 0.76);
    const dLight = ren.boomLights.find(l => !l.visible);
    if (dLight) {
      dLight.color.setHex(hex);
      dLight.position.set(f.x, gy + 1.8, f.y);
      dLight.intensity = 30; dLight.distance = 24; dLight.visible = true; dLight.userData.ttl = 0.52;
    }
    const motes = ren.lowfx ? 14 : 28;
    for (let i = 0; i < motes; i++) {
      const ang = (i / motes) * Math.PI * 2;
      const rad = 0.5 + (i % 4) * (r * 0.22);
      ren.particles.spawn({
        layer: 'spark',
        x: f.x + Math.cos(ang) * rad, y: gy + 0.3, z: f.y + Math.sin(ang) * rad,
        vx: Math.cos(ang) * 1.4, vy: 2.2 + (i % 3) * 0.9, vz: Math.sin(ang) * 1.4,
        life: 0.65, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: hex, alpha: 0.95,
      });
    }
    ren.addShake(0.28);
  } else if (f.type === 'prismNova' && !f._done) {
    f._done = true;
    const r = f.r || 4.8;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    ren.particles.ring(f.x, f.y, 0.35, r, 0x58f7ff, 0.56);
    ren.particles.ring(f.x, f.y, 0.65, r * 1.18, 0xd8ff8a, 0.68);
    const pLight = ren.boomLights.find(l => !l.visible);
    if (pLight) {
      pLight.color.setHex(0x72f8ff);
      pLight.position.set(f.x, gy + 1.4, f.y);
      pLight.intensity = 28; pLight.distance = 22; pLight.visible = true; pLight.userData.ttl = 0.48;
    }
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      ren.particles.spawn({
        layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.45,
        vx: Math.cos(ang) * r * 2.2, vy: 1.6 + Math.random() * 2.4, vz: Math.sin(ang) * r * 2.2,
        life: 0.48, size: 0.26, sizeEnd: 0.03, col0: 0xffffff, col1: 0x48f2ff, alpha: 0.96, grav: -3.2,
      });
    }
    ren.addShake(f.shake || 0.35);
  } else if (f.type === 'teslaStorm' && !f._done) {
    f._done = true;
    const r = f.r || 5.2;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    ren.particles.ring(f.x, f.y, 0.35, r, 0xff7836, 0.58);
    ren.particles.ring(f.x, f.y, 0.75, r * 1.15, 0xffdf72, 0.68);
    const tLight = ren.boomLights.find(l => !l.visible);
    if (tLight) {
      tLight.color.setHex(0xff8c3a);
      tLight.position.set(f.x, gy + 1.5, f.y);
      tLight.intensity = 30; tLight.distance = 24; tLight.visible = true; tLight.userData.ttl = 0.52;
    }
    for (let i = 0; i < 40; i++) {
      const ang = (i / 40) * Math.PI * 2;
      const sp = r * (1.5 + Math.random() * 1.1);
      ren.particles.spawn({
        layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: gy + 0.65, z: f.y + Math.sin(ang) * 0.5,
        vx: Math.cos(ang) * sp, vy: 2.2 + Math.random() * 3.0, vz: Math.sin(ang) * sp,
        life: 0.46, size: 0.25, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xff5a1f, alpha: 0.98, grav: -5.5,
      });
    }
    ren.addShake(f.shake || 0.4);
  } else if (f.type === 'flameJet' && !f._done) {
    f._done = true;
    const gy1 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x1, f.y1)) : 0;
    const gy2 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x2, f.y2)) : 0;
    const dx = f.x2 - f.x1, dy = f.y2 - f.y1;
    const d = Math.max(0.4, Math.hypot(dx, dy));
    const ux = dx / d, uy = dy / d;
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const spread = 0.08 + t * 0.55;
      const px = f.x1 + dx * t + (Math.random() - 0.5) * spread;
      const pz = f.y1 + dy * t + (Math.random() - 0.5) * spread;
      const py = gy1 * (1 - t) + gy2 * t + 0.52 + t * 0.22;
      ren.particles.spawn({
        layer: 'fire', x: px, y: py, z: pz,
        vx: ux * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
        vy: 0.65 + Math.random() * 0.9,
        vz: uy * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.7,
        life: 0.26 + t * 0.20, size: 0.18 + t * 0.34, sizeEnd: 0.55 + t * 0.35,
        col0: 0xfff6b0, col1: i % 3 === 0 ? 0xff4210 : 0xff7a1a, alpha: 0.94,
      });
    }
    for (let i = 0; i < 6; i++) {
      ren.particles.spawn({
        layer: 'smoke', x: f.x2 + (Math.random() - 0.5) * 0.8, y: gy2 + 0.5, z: f.y2 + (Math.random() - 0.5) * 0.8,
        vx: (Math.random() - 0.5) * 0.5, vy: 1.1 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.5,
        life: 0.62, size: 0.28, sizeEnd: 0.78, col0: 0x45352a, col1: 0x161210, alpha: 0.42,
      });
    }
    const fLight = ren.boomLights.find(l => !l.visible);
    if (fLight) {
      fLight.color.setHex(0xff7222);
      fLight.position.set((f.x1 + f.x2) * 0.5, Math.max(gy1, gy2) + 1.0, (f.y1 + f.y2) * 0.5);
      fLight.intensity = 18; fLight.distance = 12; fLight.visible = true; fLight.userData.ttl = 0.26;
    }
    if (w.tileAt(Math.floor(f.x2), Math.floor(f.y2)) !== T.WATER) {
      ren.spawnBurningPatch(f.x2, f.y2, 1.35, 5.2);
    }
  } else if (f.type === 'prismLink') {
    if (!f._mesh) {
      const g = new THREE.Group();
      const gy1 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x1, f.y1)) : 0;
      const gy2 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x2, f.y2)) : 0;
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
      ren.stretchBetween(core, p1, p2);
      ren.stretchBetween(halo, p1, p2);
      core.userData.baseO = 1; halo.userData.baseO = 0.65;
      g.add(core, halo);
      g.traverse(o => { o.renderOrder = 10; });
      f._mesh = g;
      ren.scene.add(g);
      ren.meshedFx.add(f);
    }
    for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 1) * a;
  } else if (f.type === 'superconduct' && !f._done) {
    f._done = true;
    const r = f.r || 2.2;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    ren.particles.ring(f.x, f.y, 0.25, r, 0x5cf8ff, 0.42);
    ren.particles.ring(f.x, f.y, 0.45, r * 1.25, 0xffe46b, 0.52);
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      ren.particles.spawn({
        layer: 'spark', x: f.x + Math.cos(ang) * 0.35, y: gy + 0.55, z: f.y + Math.sin(ang) * 0.35,
        vx: Math.cos(ang) * (2.6 + Math.random() * 2.0), vy: 1.8 + Math.random() * 2.2, vz: Math.sin(ang) * (2.6 + Math.random() * 2.0),
        life: 0.38, size: 0.22, sizeEnd: 0.03, col0: 0xffffff, col1: i % 2 ? 0x5cf8ff : 0xffdf6b, alpha: 0.96, grav: -5.0,
      });
    }
    const sLight = ren.boomLights.find(l => !l.visible);
    if (sLight) {
      sLight.color.setHex(0x6cf8ff);
      sLight.position.set(f.x, gy + 1.2, f.y);
      sLight.intensity = 22; sLight.distance = 16; sLight.visible = true; sLight.userData.ttl = 0.34;
    }
    ren.addShake(0.24);
  } else if (f.type === 'smokePop' && !f._done) {
    f._done = true;
    const r = f.r || 3.4;
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      const distR = 0.3 + Math.random() * (r * 0.72);
      ren.particles.spawn({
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
      ren.stretchBetween(core, p1, p2);
      ren.stretchBetween(glow, p1, p2);
      core.userData.baseO = 1; glow.userData.baseO = 0.55;
      g.add(core, glow);
      g.traverse(o => { o.renderOrder = 8; });
      f._mesh = g;
      ren.scene.add(g);
      ren.particles.impact(f.x2, f.y2, colHex);
    }
    for (const c of f._mesh.children) c.material.opacity = (c.userData.baseO ?? 1) * a;
  } else if (f.type === 'podLand' && !f._done) {
    f._done = true;
    const r = f.r || 2.2;
    ren.spawnScorch(f.x, f.y, 1.85);
    ren.particles.ring(f.x, f.y, 0.2, r, 0xffa042, 0.45);
    ren.particles.ring(f.x, f.y, 0.4, r * 1.35, 0xfff0c2, 0.34);
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      ren.particles.spawn({
        x: f.x + Math.cos(ang) * 0.35, y: 0.25, z: f.y + Math.sin(ang) * 0.35,
        vx: Math.cos(ang) * (2.4 + Math.random() * 1.8), vy: 1.5 + Math.random() * 2.0, vz: Math.sin(ang) * (2.4 + Math.random() * 1.8),
        life: 0.5, size: 0.22, sizeEnd: 0.04, col0: 0xffe49e, col1: 0xd94814, alpha: 0.9, grav: -5.4,
      });
    }
    const light = ren.boomLights.find(l => !l.visible);
    if (light) {
      light.position.set(f.x, 1.2, f.y);
      light.intensity = 18; light.distance = 14; light.visible = true; light.userData.ttl = 0.28;
    }
    ren.addShake(0.42);
  } else if (f.type === 'turretPop') {
    updateTurretPopFx(f, a, {
      scene: ren.scene,
      particles: ren.particles,
      debris: ren.debris,
      groundAt: (gx, gz) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(gx, gz)) : 0),
      animDt: ren.animDt,
      spawnScorch: (sx, sz, sr, hot) => ren.spawnScorch(sx, sz, sr, hot),
      addShake: amt => ren.addShake(amt),
    });
  } else if (f.type === 'shieldHit' && !f._done) {
    f._done = true;
    ren.particles.ring(f.x, f.y, 0.25, f.r || 1.0, 0x57ecff, 0.28);
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
      ren.particles.spawn({
        layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: 0.85, z: f.y + Math.sin(ang) * 0.45,
        vx: Math.cos(ang) * 2.8, vy: 1.0 + Math.random() * 1.6, vz: Math.sin(ang) * 2.8,
        life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xffffff, col1: 0x4ef0ff, alpha: 0.96,
      });
    }
  } else if (f.type === 'scan' && !f._done) {
    f._done = true;
    ren.particles.ring(f.x, f.y, 0.6, f.r || 10, 0x59e9ff, 0.85);
    ren.particles.ring(f.x, f.y, 0.2, (f.r || 10) * 0.55, 0xa8f6ff, 0.55);
  } else if (f.type === 'emp') {
    const r = f.r || 4.5;
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x, f.y, 0.3, r, 0x67f0ff, 0.48);
      ren.particles.ring(f.x, f.y, 0.15, r * 1.18, 0xffffff, 0.36);
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: 0.4, z: f.y + Math.sin(ang) * 0.5,
          vx: Math.cos(ang) * r * 1.9, vy: 1.0 + Math.random() * 1.8, vz: Math.sin(ang) * r * 1.9,
          life: 0.42, size: 0.20, sizeEnd: 0.02, col0: 0xffffff, col1: 0x45d2ff, alpha: 0.96,
        });
      }
      ren.addShake(0.36);
    }
    if (!f._mesh) {
      f._mesh = buildEmpDomeAndTendrils(ren, f.x, f.y, r);
      ren.scene.add(f._mesh);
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
      ren.scene.add(g);
    }
    const k = 1 - a;
    const dir = f.dir || -0.55;
    const travel = (k - 0.5) * 32;
    const jx = f.x + Math.cos(dir) * travel;
    const jz = f.y + Math.sin(dir) * travel;
    const jy = 5.4 + Math.abs(k - 0.5) * 3.8;
    f._jets.position.set(jx, jy, jz);
    if (f._stripMat) f._stripMat.opacity = Math.sin(k * Math.PI) * 0.68;
    if (ren.animDt > 0 && (f._trailT = (f._trailT ?? 0) - ren.animDt) <= 0) {
      f._trailT = 0.035;
      for (const oz of [-0.95, 0.95]) {
        const wx = jx - Math.sin(dir) * oz, wz = jz + Math.cos(dir) * oz;
        ren.particles?.spawn?.({
          layer: 'smoke', x: wx, y: jy, z: wz,
          vx: 0, vy: -0.05, vz: 0, life: 0.65, size: 0.16, sizeEnd: 0.42,
          col0: 0xdff8ff, col1: 0x82b4cc, alpha: 0.44,
        });
      }
    }
  } else if (f.type === 'barrageFlare') {
    if (!f._mesh) {
      const g = new THREE.Group();
      const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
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
      ren.scene.add(g);
    }
    f._ring.material.opacity = a * (0.55 + 0.25 * Math.sin(ren.animTime * 16));
    if (ren.animDt > 0 && (f._flareT = (f._flareT ?? 0) - ren.animDt) <= 0) {
      f._flareT = 0.08;
      const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      ren.particles?.spawn?.({
        layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.4, y: gy + 0.2, z: f.y + (Math.random() - 0.5) * 0.4,
        vx: 0.3, vy: 1.6, vz: 0.15, life: 0.75, size: 0.24, sizeEnd: 0.85,
        col0: 0xff5a38, col1: 0x421c16, alpha: 0.58,
      });
    }
  } else if (f.type === 'paradrop' && !f._done) {
    f._done = true;
    ren.particles.ring(f.x, f.y, 0.3, f.r || 2.6, 0xff9a4d, 0.6);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      ren.particles.spawn({
        layer: 'smoke', x: f.x + Math.cos(ang) * 0.6, y: 0.25, z: f.y + Math.sin(ang) * 0.6,
        vx: Math.cos(ang) * 0.8, vy: 0.9, vz: Math.sin(ang) * 0.8,
        life: 0.7, size: 0.22, sizeEnd: 0.65, col0: 0xffb36b, col1: 0x4a3426, alpha: 0.38, grav: -0.3,
      });
    }
  } else if (f.type === 'ironCurtain' && !f._done) {
    f._done = true;
    const r = f.r || 4.2;
    ren.particles.ring(f.x, f.y, 0.4, r, 0xff3b5c, 0.5);
    ren.particles.ring(f.x, f.y, 0.15, r * 0.72, 0xff98aa, 0.35);
  } else if (f.type === 'crateDrop') {
    const cgy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    if (!f._mesh) {
      const pGeos = ren._getParachuteGeos();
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
      ren.scene.add(root);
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
      pu.lzMat.opacity = 0.56 + 0.28 * Math.sin(ren.animTime * 11);
    }
    if (pose.landed && !f._landed) {
      f._landed = true;
      ren.particles.ring(f.x, f.y, 0.2, 2.4, 0xffd554, 0.72);
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        ren.particles.spawn({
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
      ren.particles.spawn({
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
      ren.particles.ring(f.x, f.y, .2, f.r, col, .55);
      ren.particles.ring(f.x, f.y, .55, f.r * 1.18, accent, .78);
      ren.particles.ring(f.x, f.y, .12, f.r * .72, 0xffffff, .35);
      for (let i = 0; i < 44; i++) {
        const ang = (i / 44) * Math.PI * 2 + Math.random() * 0.12;
        const spd = f.r * (1.3 + Math.random() * 1.4);
        ren.particles.spawn({
          x: f.x + Math.cos(ang) * 0.35, y: 0.35 + Math.random() * 0.4, z: f.y + Math.sin(ang) * 0.35,
          vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 3.6, vz: Math.sin(ang) * spd,
          life: 0.55 + Math.random() * 0.3, size: 0.24, sizeEnd: 0.02,
          col0: 0xffffff, col1: i % 3 === 0 ? accent : col, alpha: 0.95, grav: -5.2,
        });
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x, 2.2, f.y);
        light.intensity = 28;
        light.distance = 22;
        light.visible = true;
        light.userData.ttl = 0.48;
      }
      ren.addShake(0.68);
      ren.triggerShockwaveAt(f.x, 1.0, f.y, 1.0, 0.045);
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
      ren.scene.add(g);
    }
    const fade = a * a;
    f._mesh.scale.set(0.4 + (1 - a) * 0.85, 1, 0.4 + (1 - a) * 0.85);
    for (const child of f._mesh.children) child.material.opacity = fade * 0.9;
  } else if (f.type === 'ghost') {
    if (!f._mesh) {
      const g = new THREE.Group();
      const col = f.echo ? 0xffce64 : PAINT_HEX[w.paint(f.side)];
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
      ren.scene.add(g);
    }
    for (const m of f._mesh.children) {
      m.material.opacity = Math.max(0, a * 0.72 * m.userData.phase);
    }
  } else if (f.type === 'pulse' && !f._done) {
    f._done = true;
    const ptx = Math.floor(f.x), pty = Math.floor(f.y);
    if (hasFullVision(w) || w.allied(w.localSide, f.side) || (w.inBounds(ptx, pty) && w.fog[w.idx(ptx, pty)] === 2)) {
      const color = PAINT_HEX[w.paint(f.side)];
      ren.particles.ring(f.x, f.y, .1, f.r, color, .38);
      ren.particles.ring(f.x, f.y, .3, f.r, color, .65);
      ren.addShake(.23);
      for (let i = 0; i < 32; i++) {
        const a = i * Math.PI / 16;
        ren.particles.spawn({ x: f.x, y: .24, z: f.y, vx: Math.cos(a) * f.r * 2, vy: Math.random() * 3, vz: Math.sin(a) * f.r * 2,
          life: .48, size: .21, sizeEnd: .01, col0: 0xffffff, col1: color, alpha: .86, grav: -4 });
      }
    }
  } else {
    return false;
  }
  return true;
}
