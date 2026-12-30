// Red Alert L4 Bespoke 3D Hero Ultimate & Sub-Faction Doctrine Protocol VFX
// Upgrades prismNova, teslaStorm, juggernautStart, and doctrinePulse from flat rings into signature 3D spectacle.

import * as THREE from '../../vendor/three.module.min.js';
import { triggerBoomLight } from './combatImpactVfx.js';

function groundHeight(ren, x, y) {
  return ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0;
}

function buildJaggedBolt(p1, p2, segs, jitter, radius, colorHex) {
  // 折线分段拼接：锐利棱角折弯（非平滑曲线），呈现真正的高压磁暴闪电质感
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.94,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const env = Math.sin(t * Math.PI);
    const sign = (i % 2 === 0 ? 1 : -1);
    const jx = i === 0 || i === segs ? 0 : sign * jitter * env * (0.65 + 0.35 * Math.abs(Math.sin(i * 4.7 + p2.x)));
    const jz = i === 0 || i === segs ? 0 : -sign * jitter * env * (0.55 + 0.45 * Math.abs(Math.cos(i * 5.3 + p2.z)));
    pts.push(new THREE.Vector3(
      p1.x + (p2.x - p1.x) * t + jx,
      p1.y + (p2.y - p1.y) * t,
      p1.z + (p2.z - p1.z) * t + jz,
    ));
  }
  const mid = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[i + 1];
    dir.subVectors(b, a);
    const len = dir.length();
    if (len < 0.01) continue;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius, len, 5, 1, true), mat);
    mid.addVectors(a, b).multiplyScalar(0.5);
    seg.position.copy(mid);
    seg.quaternion.setFromUnitVectors(up, dir.normalize());
    seg.renderOrder = 10;
    g.add(seg);
  }
  g.userData.mat = mat;
  return g;
}

export function handleHeroUltimateFx(ren, _w, f, a) {
  if (f.type === 'prismNova') {
    const r = f.r || 4.8;
    const gy = groundHeight(ren, f.x, f.y);
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x, f.y, 0.35, r, 0x58f7ff, 0.56);
      ren.particles.ring(f.x, f.y, 0.65, r * 1.24, 0xd8ff8a, 0.72);
      ren.spawnScorch(f.x, f.y, Math.min(2.6, r * 0.45), true);
      triggerBoomLight(ren, f.x, gy + 2.0, f.y, { color: 0x72f8ff, intensity: 36, distance: 26, ttl: 0.56 });
      const count = ren.lowfx ? 18 : 36;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: gy + 0.65, z: f.y + Math.sin(ang) * 0.45,
          vx: Math.cos(ang) * r * 2.2, vy: 1.8 + Math.random() * 2.6, vz: Math.sin(ang) * r * 2.2,
          life: 0.5, size: 0.26, sizeEnd: 0.03, col0: 0xffffff, col1: i % 3 === 0 ? 0xd8ff8a : 0x48f2ff, alpha: 0.96, grav: -3.2,
        });
      }
      ren.addShake(f.shake || 0.46, f.x, f.y);
      ren.triggerShockwaveAt(f.x, gy + 0.9, f.y, 0.95, 0.036);
    }
    if (!f._mesh) {
      const g = new THREE.Group();
      const crystalMat = new THREE.MeshBasicMaterial({
        color: 0xbcfbff, transparent: true, opacity: 0.94,
        blending: THREE.AdditiveBlending, depthWrite: false, wireframe: false,
      });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.82, 0), crystalMat);
      crystal.position.y = 1.85;
      crystal.scale.set(0.85, 1.55, 0.85);
      crystal.userData.baseO = 0.94;
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0x4ef6ff, transparent: true, opacity: 0.48, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r * 0.62, 3.6, 16, 1, true), coneMat);
      cone.position.y = 1.8;
      cone.rotation.x = Math.PI;
      cone.userData.baseO = 0.48;
      g.add(crystal, cone);
      const beamCount = ren.lowfx ? 4 : 6;
      const rays = [];
      for (let i = 0; i < beamCount; i++) {
        const ang = (i / beamCount) * Math.PI * 2;
        const p1 = new THREE.Vector3(0, 1.75, 0);
        const p2 = new THREE.Vector3(Math.cos(ang) * r * 0.96, 0.22, Math.sin(ang) * r * 0.96);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.14, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? 0xffffff : 0x72f8ff, transparent: true, opacity: 0.92,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }),
        );
        ren.stretchBetween(beam, p1, p2);
        beam.userData.baseO = 0.92;
        g.add(beam);
        rays.push(beam);
      }
      g.traverse(o => { o.renderOrder = 9; });
      g.position.set(f.x, gy + 0.05, f.y);
      f._mesh = g;
      f._crystal = crystal;
      f._cone = cone;
      f._rays = rays;
      ren.scene.add(g);
    }
    const k = 1 - a;
    f._mesh.rotation.y = k * 2.1;
    f._crystal.scale.set(0.85 * (1 + k * 0.45), 1.55 * (0.7 + a * 0.5), 0.85 * (1 + k * 0.45));
    f._cone.scale.set(0.45 + k * 1.15, 0.8 + a * 0.5, 0.45 + k * 1.15);
    for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 0.9) * Math.pow(a, 0.85);
    return true;
  }

  if (f.type === 'teslaStorm') {
    const r = f.r || 5.2;
    const gy = groundHeight(ren, f.x, f.y);
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x, f.y, 0.35, r, 0xff7836, 0.58);
      ren.particles.ring(f.x, f.y, 0.75, r * 1.22, 0xffdf72, 0.72);
      ren.spawnScorch(f.x, f.y, Math.min(2.8, r * 0.48), true);
      triggerBoomLight(ren, f.x, gy + 2.4, f.y, { color: 0xff8c3a, intensity: 38, distance: 28, ttl: 0.6 });
      const count = ren.lowfx ? 20 : 40;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const sp = r * (1.5 + Math.random() * 1.1);
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.5, y: gy + 0.65, z: f.y + Math.sin(ang) * 0.5,
          vx: Math.cos(ang) * sp, vy: 2.2 + Math.random() * 3.2, vz: Math.sin(ang) * sp,
          life: 0.48, size: 0.25, sizeEnd: 0.03, col0: 0xfff6c0, col1: 0xff5a1f, alpha: 0.98, grav: -5.5,
        });
      }
      ren.addShake(f.shake || 0.52, f.x, f.y);
      ren.triggerShockwaveAt(f.x, gy + 1.0, f.y, 1.0, 0.04);
    }
    if (!f._mesh) {
      const g = new THREE.Group();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r * 0.52, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({
          color: 0xff6b2c, transparent: true, opacity: 0.34, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true,
        }),
      );
      dome.userData.baseO = 0.34;
      g.add(dome);
      const boltCount = ren.lowfx ? 3 : 6;
      const bolts = [];
      for (let i = 0; i < boltCount; i++) {
        const ang = (i / boltCount) * Math.PI * 2 + 0.25;
        const rad = r * (0.38 + (i % 2) * 0.36);
        const top = new THREE.Vector3(Math.cos(ang) * rad * 0.45, 11.5 + (i % 3) * 1.4, Math.sin(ang) * rad * 0.45);
        const bot = new THREE.Vector3(Math.cos(ang) * rad, 0.15, Math.sin(ang) * rad);
        const outer = buildJaggedBolt(top, bot, 8, 1.05, 0.068, i % 2 === 0 ? 0xff6e28 : 0xffdf72);
        outer.userData.baseO = 0.84;
        const core = buildJaggedBolt(top, bot, 8, 0.92, 0.028, 0xfff8dc);
        core.userData.baseO = 0.98;
        g.add(outer, core);
        bolts.push(outer, core);
      }
      g.position.set(f.x, gy + 0.04, f.y);
      f._mesh = g;
      f._dome = dome;
      f._bolts = bolts;
      ren.scene.add(g);
    }
    const k = 1 - a;
    const flicker = 0.72 + 0.28 * Math.sin(ren.animTime * 46 + f.x);
    f._dome.scale.setScalar(0.65 + k * 1.15);
    f._dome.rotation.y = k * 1.8;
    f._dome.material.opacity = f._dome.userData.baseO * a;
    for (const b of f._bolts) {
      const bm = b.userData.mat || b.material;
      if (bm) bm.opacity = (b.userData.baseO ?? 0.9) * a * flicker;
    }
    return true;
  }

  if (f.type === 'juggernautStart') {
    const r = f.r || 2.8;
    const gy = groundHeight(ren, f.x, f.y);
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x, f.y, 0.25, r, 0xff4c24, 0.48);
      ren.particles.ring(f.x, f.y, 0.5, r * 1.32, 0xffbe42, 0.66);
      ren.spawnScorch(f.x, f.y, Math.min(2.2, r * 0.65), true);
      triggerBoomLight(ren, f.x, gy + 1.6, f.y, { color: 0xff6424, intensity: 32, distance: 22, ttl: 0.5 });
      for (let i = 0; i < (ren.lowfx ? 16 : 30); i++) {
        const ang = (i / (ren.lowfx ? 16 : 30)) * Math.PI * 2;
        ren.particles.spawn({
          x: f.x + Math.cos(ang) * 0.4, y: gy + 0.4, z: f.y + Math.sin(ang) * 0.4,
          vx: Math.cos(ang) * r * 2.1, vy: 1.5 + Math.random() * 2.4, vz: Math.sin(ang) * r * 2.1,
          life: 0.44, size: 0.24, sizeEnd: 0.03, col0: 0xfff0a0, col1: 0xff3b18, alpha: 0.95, grav: -4.5,
        });
      }
      ren.addShake(0.48, f.x, f.y);
      ren.triggerShockwaveAt(f.x, gy + 0.8, f.y, 0.88, 0.032);
    }
    if (!f._mesh) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(r * 0.64, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({
          color: 0xff5422, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      shell.userData.baseO = 0.42;
      g.add(shell);
      const rings = [];
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r * (0.42 + i * 0.16), 0.065, 8, 24),
          new THREE.MeshBasicMaterial({
            color: i === 1 ? 0xffd268 : 0xff4e22, transparent: true, opacity: 0.86,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }),
        );
        ring.rotation.x = Math.PI / 2 + (i - 1) * 0.22;
        ring.position.y = 0.45 + i * 0.42;
        ring.userData.baseO = 0.86;
        ring.userData.y0 = ring.position.y;
        g.add(ring);
        rings.push(ring);
      }
      g.traverse(o => { o.renderOrder = 9; });
      g.position.set(f.x, gy + 0.05, f.y);
      f._mesh = g;
      f._shell = shell;
      f._rings = rings;
      ren.scene.add(g);
    }
    const k = 1 - a;
    f._shell.scale.setScalar(0.55 + k * 0.95);
    f._shell.material.opacity = f._shell.userData.baseO * a;
    f._rings.forEach((rg, idx) => {
      rg.position.y = rg.userData.y0 + k * (1.2 + idx * 0.45);
      rg.scale.setScalar(0.8 + k * 0.75);
      rg.rotation.z = k * (idx % 2 ? -3.2 : 3.2);
      rg.material.opacity = rg.userData.baseO * a;
    });
    return true;
  }

  if (f.type === 'doctrinePulse') {
    const r = f.r || 5.2;
    const hex = typeof f.color === 'string' ? parseInt(f.color.replace('#', ''), 16) : (f.color || 0x6df6ff);
    const gy = groundHeight(ren, f.x, f.y);
    if (!f._done) {
      f._done = true;
      ren.particles.ring(f.x, f.y, 0.35, r, hex, 0.62);
      ren.particles.ring(f.x, f.y, 0.75, r * 1.28, 0xfff0a8, 0.78);
      triggerBoomLight(ren, f.x, gy + 2.2, f.y, { color: hex, intensity: 34, distance: 26, ttl: 0.56 });
      const motes = ren.lowfx ? 14 : 30;
      for (let i = 0; i < motes; i++) {
        const ang = (i / motes) * Math.PI * 2;
        const rad = 0.5 + (i % 4) * (r * 0.22);
        ren.particles.spawn({
          layer: 'spark',
          x: f.x + Math.cos(ang) * rad, y: gy + 0.3, z: f.y + Math.sin(ang) * rad,
          vx: Math.cos(ang) * 1.4, vy: 2.4 + (i % 3) * 1.0, vz: Math.sin(ang) * 1.4,
          life: 0.68, size: 0.24, sizeEnd: 0.03, col0: 0xffffff, col1: hex, alpha: 0.95,
        });
      }
      ren.addShake(0.36, f.x, f.y);
      ren.triggerShockwaveAt(f.x, gy + 1.0, f.y, 0.82, 0.028);
    }
    if (!f._mesh) {
      const g = new THREE.Group();
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.82, 15, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: hex, transparent: true, opacity: 0.44, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        }),
      );
      pillar.position.y = 7.5;
      pillar.userData.baseO = 0.44;
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.28, 15, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0.76, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        }),
      );
      core.position.y = 7.5;
      core.userData.baseO = 0.76;
      const hexRing = new THREE.Mesh(
        new THREE.RingGeometry(r * 0.48, r * 0.58, 6),
        new THREE.MeshBasicMaterial({
          color: hex, transparent: true, opacity: 0.86, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      hexRing.rotation.x = -Math.PI / 2;
      hexRing.position.y = 0.24;
      hexRing.userData.baseO = 0.86;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r * 0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
        new THREE.MeshBasicMaterial({
          color: hex, transparent: true, opacity: 0.26, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      dome.userData.baseO = 0.26;
      g.add(pillar, core, hexRing, dome);
      g.traverse(o => { o.renderOrder = 9; });
      g.position.set(f.x, gy + 0.04, f.y);
      f._mesh = g;
      f._pillar = pillar;
      f._core = core;
      f._hexRing = hexRing;
      f._dome = dome;
      ren.scene.add(g);
    }
    const k = 1 - a;
    const pScale = 0.45 + a * 0.85;
    f._pillar.scale.set(pScale, 1, pScale);
    f._core.scale.set(pScale, 1, pScale);
    f._hexRing.scale.setScalar(0.6 + k * 1.15);
    f._hexRing.rotation.z = k * 2.4;
    f._dome.scale.setScalar(0.45 + k * 1.2);
    for (const c of f._mesh.children) if (c.material) c.material.opacity = (c.userData.baseO ?? 0.7) * a;
    return true;
  }

  return false;
}
