// Red Alert L4 3D Superweapon, Commander Power, Hero Skill & Air-Crash VFX Subsystem
// Modular VFX handler group operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { hasFullVision } from '../sim/visibility.js';
import { updateTurretPopFx } from './destructionSystem.js';
import { buildEmpDomeAndTendrils } from './weaponVfx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { computeParachuteDropPose } from '../data/indicatorSpecs.js';

export function handlePowerAndSuperFx(ren, w, f, a, frozen) {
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
    // 基洛夫「地狱毯式轰炸」持续燃烧火海残焰环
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
    // V208 六大子阵营专属战地协议 3D 双层冲击光环 + 升空能量微粒 + 闪光灯（严格贴合高地 groundY）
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
    // PR #24 光棱指挥官大招「光棱超载新星」360° 聚焦光环 + 辉光冲击波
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
    // PR #24 磁暴突击英雄大招「高压磁暴风暴」赤金高压电弧冲击波 + 天降雷火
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
    // PR #25 烈焰喷火兵加压火焰喷射柱（灼热火球流 + 滚滚黑烟 + 暖色火光照明）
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
    // V240 喷火兵命中陆地留存 5.2s 持续燃烧汽油火斑（水面自动忽略）
    if (w.tileAt(Math.floor(f.x2), Math.floor(f.y2)) !== T.WATER) {
      ren.spawnBurningPatch(f.x2, f.y2, 1.35, 5.2);
    }
  } else if (f.type === 'prismLink') {
    // PR #26 红警经典「光棱充能折射」汇聚能源馈送束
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
    // PR #26 元素团战连携「⚡ 超导破甲」青金碎甲冲击波 + 电弧火花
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
    // PR #26 装甲战术烟雾弹瞬间爆发滚滚遮蔽烟幕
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
  } else if (f.type === 'kirovCrash') {
    // 基洛夫飞艇燃烧翻滚坠地 → 触发二次巨型地爆与灼烧弹坑
    if (!f._mesh) {
      const g = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({ color: 0x2c2422, roughness: 0.85, metalness: 0.35, emissive: 0xff4512, emissiveIntensity: 1.4 });
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.5, 10), hullMat);
      hull.rotation.z = Math.PI / 2;
      g.add(hull);
      f._mesh = g;
      ren.scene.add(g);
    }
    const k = 1 - a;
    const fall = Math.min(1, k / 0.44);
    const kGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
    f._mesh.visible = fall < 1;
    if (fall < 1) {
      f._mesh.position.set(f.x, kGy + 2.2 * (1 - fall * fall), f.y);
      f._mesh.rotation.z = -fall * 0.95;
      f._mesh.rotation.x += ren.animDt * 3.8;
      if (ren.animDt > 0 && (f._fireT = (f._fireT ?? 0) - ren.animDt) <= 0) {
        f._fireT = 0.04;
        ren.particles.spawn({
          x: f.x + (Math.random() - 0.5) * 0.7, y: f._mesh.position.y, z: f.y + (Math.random() - 0.5) * 0.7,
          vy: 1.4, life: 0.48, size: 0.42, sizeEnd: 0.95, col0: 0xffe490, col1: 0xb82408, alpha: 0.9,
        });
      }
    } else if (!f._crashed) {
      f._crashed = true;
      const r = f.r || 3.5;
      ren.particles.explosion(f.x, f.y, r * 0.85, false);
      ren.spawnScorch(f.x, f.y, 3.6);
      ren.particles.ring(f.x, f.y, 0.3, r, 0xff6a24, 0.52);
      ren.particles.ring(f.x, f.y, 0.5, r * 1.35, 0xffd270, 0.72);
      for (let i = 0; i < 34; i++) {
        const ang = Math.random() * Math.PI * 2;
        ren.particles.spawn({
          x: f.x, y: kGy + 0.4, z: f.y,
          vx: Math.cos(ang) * (2.2 + Math.random() * 4.2), vy: 2.6 + Math.random() * 4.2, vz: Math.sin(ang) * (2.2 + Math.random() * 4.2),
          life: 0.85, size: 0.28, sizeEnd: 0.05, col0: 0xfff0a8, col1: 0xd9260a, alpha: 0.95, grav: -6.5,
        });
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x, kGy + 2.4, f.y);
        light.intensity = 34; light.distance = 26; light.visible = true; light.userData.ttl = 0.58;
      }
      ren.addShake(0.88);
      ren.triggerShockwaveAt(f.x, kGy + 0.9, f.y, 1.1, 0.05);
    }
  } else if (f.type === 'airCrash') {
    // V219: 战机/炮艇/航母击落螺旋着火坠毁演出（坠海溅冲天水柱，坠陆炸焦土弹坑，共享几何体零泄漏）
    if (!f._mesh) {
      if (!ren._airCrashGeo) {
        const geo = new THREE.BoxGeometry(1.15, 0.24, 0.56);
        geo.userData.shared = true;
        ren._airCrashGeo = geo;
      }
      const g = new THREE.Group();
      const sc = f.heavy ? 1.55 : 0.92;
      const hull = new THREE.Mesh(
        ren._airCrashGeo,
        new THREE.MeshStandardMaterial({ color: 0x2a2422, roughness: 0.82, metalness: 0.42, emissive: 0xff4e16, emissiveIntensity: 1.5 }),
      );
      hull.scale.setScalar(sc);
      g.add(hull);
      g.rotation.y = -(f.dir || 0);
      f._mesh = g;
      ren.scene.add(g);
    }
    const k = 1 - a;
    const fall = Math.min(1, k / 0.52);
    const drift = f.heavy ? 1.85 : 2.95;
    const cx = f.x + Math.cos(f.dir || 0) * fall * drift;
    const cy = f.y + Math.sin(f.dir || 0) * fall * drift;
    const cGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(cx, cy)) : 0;
    const startAlt = Math.max(1.4, f.alt || 2.2);
    f._mesh.visible = fall < 1;
    if (fall < 1) {
      f._mesh.position.set(cx, cGy + startAlt * (1 - fall * fall), cy);
      f._mesh.rotation.x += ren.animDt * (f.heavy ? 3.2 : 6.4);
      f._mesh.rotation.z = -fall * 1.15;
      if (ren.animDt > 0 && (f._fireT = (f._fireT ?? 0) - ren.animDt) <= 0) {
        f._fireT = 0.045;
        ren.particles.spawn({
          layer: 'smoke', x: cx, y: f._mesh.position.y, z: cy,
          vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4,
          life: 0.65, size: f.heavy ? 0.36 : 0.24, sizeEnd: f.heavy ? 0.95 : 0.62,
          col0: 0x3b3532, col1: 0x161413, alpha: 0.68,
        });
        ren.particles.spawn({
          layer: 'spark', x: cx, y: f._mesh.position.y, z: cy,
          vx: (Math.random() - 0.5) * 1.4, vy: 1.1, vz: (Math.random() - 0.5) * 1.4,
          life: 0.34, size: 0.16, sizeEnd: 0.03, col0: 0xffe490, col1: 0xff4c12, alpha: 0.94, grav: -6.5,
        });
      }
    } else if (!f._crashed) {
      f._crashed = true;
      const onWater = w.inBounds?.(Math.floor(cx), Math.floor(cy)) && w.tileAt(Math.floor(cx), Math.floor(cy)) === T.WATER;
      if (onWater) {
        ren.particles.ring(cx, cy, 0.25, f.heavy ? 3.4 : 2.1, 0xbef4ff, 0.48);
        ren.particles.ring(cx, cy, 0.45, f.heavy ? 4.8 : 3.0, 0x62d6ff, 0.64);
        for (let i = 0; i < (f.heavy ? 16 : 10); i++) {
          const ang = (i / (f.heavy ? 16 : 10)) * Math.PI * 2;
          ren.particles.spawn({
            layer: 'spark', x: cx + Math.cos(ang) * 0.35, y: 0.14, z: cy + Math.sin(ang) * 0.35,
            vx: Math.cos(ang) * 1.2, vy: 3.8 + Math.random() * 2.4, vz: Math.sin(ang) * 1.2,
            life: 0.58, size: 0.26, sizeEnd: 0.68, col0: 0xf2fdff, col1: 0x4cc9f0, alpha: 0.85, grav: -9.8,
          });
        }
      } else {
        ren.particles.explosion(cx, cy, f.heavy ? 1.85 : 1.05, false);
        ren.spawnScorch(cx, cy, f.heavy ? 2.4 : 1.45);
        ren.particles.ring(cx, cy, 0.25, f.heavy ? 2.8 : 1.75, 0xff7a2e, 0.45);
      }
      ren.addShake(f.heavy ? 0.55 : 0.26);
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
      ren.scene.add(g);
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
      ren.spawnScorch(f.x, f.y, 4.0);
      ren.spawnSuperAftermath('ion', f.x, f.y, r);
      ren.particles.ring(f.x, f.y, 0.3, r, 0x57ecff, 0.55);
      ren.particles.ring(f.x, f.y, 0.6, r * 1.45, 0xffffff, 0.42);
      ren.particles.ring(f.x, f.y, 0.4, r * 1.7, 0x2299ff, 0.78);
      for (let i = 0; i < 54; i++) {
        const ang = (i / 54) * Math.PI * 2 + Math.random() * 0.1;
        const spd = r * (1.2 + Math.random() * 1.8);
        ren.particles.spawn({
          x: f.x + Math.cos(ang) * 0.5, y: 0.45 + Math.random() * 0.6, z: f.y + Math.sin(ang) * 0.5,
          vx: Math.cos(ang) * spd, vy: 2.2 + Math.random() * 4.6, vz: Math.sin(ang) * spd,
          life: 0.65 + Math.random() * 0.35, size: 0.28, sizeEnd: 0.03,
          col0: 0xffffff, col1: i % 2 ? 0x38e8ff : 0x2478ff, alpha: 0.98, grav: -4.2,
        });
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x, 3.0, f.y);
        light.intensity = 40; light.distance = 34; light.visible = true; light.userData.ttl = 0.75;
      }
      ren.addShake(1.0);
      ren.triggerShockwaveAt(f.x, 1.2, f.y, 1.25, 0.055);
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
      ren.scene.add(g);
    }
    const s = 0.35 + a * 0.95;
    f._mesh.children[0].scale.set(s, 1, s);
    f._mesh.children[1].scale.set(s, 1, s);
    f._mesh.children[2].scale.setScalar(1 + (1 - a) * 1.15);
    f._ionMat.uniforms.uTime.value = ren.animTime + (1 - a) * 2.0;
    f._ionMat.uniforms.uAlpha.value = a * 0.92;
    f._mesh.children[1].material.opacity = a * 0.92;
    f._domeMat.uniforms.uTime.value = ren.animTime + (1 - a) * 2.0;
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
      ren.scene.add(g);
    }
    const k = 1 - a;
    f._missile.position.y = Math.max(0.8, 34 * (1 - k * k));
    f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 8) * 0.05);
    f._cross.rotation.z = k * 5;
    if (ren.animDt > 0 && (f._trailT = (f._trailT ?? 0) - ren.animDt) <= 0) {
      f._trailT = 0.035;
      ren.particles.spawn({
        layer: 'smoke', x: f.x, y: f._missile.position.y + 1.8, z: f.y,
        vy: 1.2, life: 0.65, size: 0.38, sizeEnd: 1.15, col0: 0xffc864, col1: 0x3a322e, alpha: 0.65,
      });
    }
  } else if (f.type === 'nukeHit') {
    // 红军超武「战术核导弹」引爆：真 3D 升腾炽热蘑菇云（火柱 + 威尔逊冷凝环 + 多瓣火球云盖）
    if (!f._done) {
      f._done = true;
      const r = f.r || 4.8;
      ren.spawnScorch(f.x, f.y, 4.6);
      ren.spawnSuperAftermath('nuke', f.x, f.y, r);
      ren.particles.ring(f.x, f.y, 0.3, r, 0xffffff, 0.45);
      ren.particles.ring(f.x, f.y, 0.5, r * 1.45, 0xff7824, 0.72);
      ren.particles.ring(f.x, f.y, 0.4, r * 1.8, 0x62ff70, 0.92);
      for (let i = 0; i < 64; i++) {
        const ang = (i / 64) * Math.PI * 2 + Math.random() * 0.12;
        const spd = r * (1.1 + Math.random() * 1.9);
        ren.particles.spawn({
          x: f.x + Math.cos(ang) * 0.6, y: 0.5 + Math.random() * 0.8, z: f.y + Math.sin(ang) * 0.6,
          vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 5.2, vz: Math.sin(ang) * spd,
          life: 0.9 + Math.random() * 0.55, size: 0.38, sizeEnd: 0.08,
          col0: 0xfff8d0, col1: i % 4 === 0 ? 0x68ff74 : 0xff4214, alpha: 0.96, grav: -4.8,
        });
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.position.set(f.x, 3.8, f.y);
        light.intensity = 46; light.distance = 38; light.visible = true; light.userData.ttl = 1.05;
      }
      ren.addShake(1.0);
      ren.triggerShockwaveAt(f.x, 1.5, f.y, 1.35, 0.06);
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
      ren.scene.add(g);
    }
    const k = 1 - a;
    const rise = 1 - Math.pow(1 - Math.min(1, k * 1.45), 2.2);
    const fade = k < 0.62 ? 1 : Math.max(0, (1 - k) / 0.38);
    const h = 1.5 + rise * 6.2;
    const { stem, stemMat, cap, capMat, collar, collarMat, collar2, collar2Mat, baseFlash, baseFlashMat } = f._nuke;
    const tVal = ren.animTime + k * 2.5;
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
      ren.scene.add(g);
    }
    const k = 1 - a; // 0 -> 1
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
    // PR #34 红军 F4 喀秋莎饱和炮击：地面猩红发烟信号弹 + 4.6 格覆盖警示圈 + 高空坠落火雨尾迹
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
    // V248 战略空投补给箱 3D 战术降落伞缓降着陆演出（共享单位几何体，风摆降落 + 地面着陆标靶环 + 着陆金环尘浪 + 伞衣倾倒淡出）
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
