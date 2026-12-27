// Red Alert L4 Declarative 3D VFX Registry Pack
// Built on L2 `createFxRegistry` — registers all 31 core Red Alert combat, battlefield,
// economy, engineering, living-world icon & floating-text FX lifecycles.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { createFxRegistry } from '../engine/fxRegistry.js';
import { hasFullVision } from '../sim/visibility.js';
import { makeWreck } from './models.js';
import {
  buildSignatureBeam,
  triggerWeaponMuzzle,
  triggerWeaponImpact,
  triggerMaterialHit,
  buildMaterialHitMesh,
  buildPromotePillar,
} from './weaponVfx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { locText } from '../i18n/i18n.js';

function tileSeen(w, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  return hasFullVision(w) || (w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2);
}

function groundY(ren, x, y, floor = 0) {
  return ren.terrainField ? Math.max(floor, ren.terrainField.heightAt(x, y)) : floor;
}

const beamOrTracerHandler = {
  init(ren, f) {
    const beam = f.type === 'beam';
    const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 0.42, f.y1);
    const p2 = new THREE.Vector3(f.x2, f.alt2 ?? (beam ? 0.5 : 0.35), f.y2);
    f._mesh = buildSignatureBeam(ren, f, p1, p2, ren.ensureHitGlowTex());
    ren.scene.add(f._mesh);
  },
  update(_ren, f, { alpha: a }) {
    if (!f._mesh) return;
    for (const child of f._mesh.children) child.material.opacity = child.userData.baseO * a;
  },
};

export const RED_ALERT_FX_HANDLERS = {
  hitMat: {
    init(ren, f) {
      triggerMaterialHit(ren, f);
      const m = buildMaterialHitMesh(ren, f);
      if (m) {
        f._mesh = m;
        ren.scene.add(m);
      }
    },
    update(ren, f, { alpha: a }) {
      if (!f._mesh) return;
      const k = 1 - a;
      for (const c of f._mesh.children) {
        if (c.userData.expand) c.scale.setScalar(0.65 + k * 1.15);
        if (c.userData.vel) {
          c.position.addScaledVector(c.userData.vel, ren.animDt * 0.85);
          c.userData.vel.y -= 9.5 * ren.animDt;
          c.rotation.x += ren.animDt * 6;
          c.rotation.z += ren.animDt * 4;
        }
        if (c.material) c.material.opacity = (c.userData.baseO ?? 0.9) * Math.min(1, a * 1.35);
      }
    },
  },

  promote: {
    init(ren, f, { world: w }) {
      const isAce = (f.level || 1) >= 2;
      const col = isAce ? 0xffd24a : 0x62eeff;
      const pgy = groundY(ren, f.x, f.y);
      ren.particles.ring(f.x, f.y, 0.2, isAce ? 2.2 : 1.55, col, 0.48);
      if (isAce) ren.particles.ring(f.x, f.y, 0.35, 2.75, 0xfff0b0, 0.34);
      const count = isAce ? 18 : 10;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: pgy + 0.25, z: f.y + Math.sin(ang) * 0.45,
          vx: Math.cos(ang) * (isAce ? 1.3 : 0.9), vy: 1.9 + Math.random() * 2.2, vz: Math.sin(ang) * (isAce ? 1.3 : 0.9),
          life: 0.58 + Math.random() * 0.26, size: isAce ? 0.16 : 0.13, sizeEnd: 0.02,
          col0: 0xffffff, col1: col, alpha: 0.94,
        });
      }
      if (isAce) ren.addShake(0.18);
      if (tileSeen(w, f.x, f.y)) {
        ren.floatText?.spawnKind('promote', f.x, pgy + 1.35, f.y, { level: f.level || 1 });
      }
      f._mesh = buildPromotePillar(f.x, f.y, f.level || 1, pgy);
      ren.scene.add(f._mesh);
    },
    update(_ren, f, { alpha: a }) {
      if (!f._mesh) return;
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
    },
  },

  buildUnfold: {
    init(ren, f, { world: w }) {
      const bw = f.w || 2, bh = f.h || 2;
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
      ren.scene.add(g);
      for (let c = 0; c < 4; c++) {
        const cx = f.x + (c % 2 ? 0.48 : -0.48) * bw;
        const cz = f.y + (c < 2 ? 0.48 : -0.48) * bh;
        ren.particles.dust(cx, cz);
        for (let s = 0; s < 3; s++) {
          const ang = Math.random() * Math.PI * 2;
          ren.particles.spawn({
            layer: 'spark', x: cx, y: 0.35, z: cz,
            vx: Math.cos(ang) * (1.2 + Math.random() * 1.8), vy: 1.5 + Math.random() * 1.8, vz: Math.sin(ang) * (1.2 + Math.random() * 1.8),
            life: 0.36, size: 0.11, sizeEnd: 0.02, col0: 0xffffff, col1: col, alpha: 0.95, grav: -8.5, bounce: true,
          });
        }
      }
    },
    update(_ren, f, { alpha: a }) {
      if (!f._frame || !f._pad) return;
      const k = 1 - a;
      f._frame.position.y = 0.12 + k * 2.1;
      f._frame.material.opacity = Math.sin(k * Math.PI) * 0.95;
      f._pad.scale.setScalar(0.85 + k * 0.35);
      f._pad.material.opacity = a * 0.62;
    },
  },

  healPulse: {
    init(ren, f) {
      const gy = groundY(ren, f.x, f.y);
      ren.particles.ring(f.x, f.y, 0.14, 0.88, 0x52ffb8, 0.34);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.28, y: gy + 0.3, z: f.y + Math.sin(ang) * 0.28,
          vx: 0, vy: 1.15 + Math.random() * 0.5, vz: 0,
          life: 0.45, size: 0.12, sizeEnd: 0.03, col0: 0xd6fff0, col1: 0x2ce89a, alpha: 0.95,
        });
      }
    },
  },

  minePlant: {
    init(ren, f, { world: w }) {
      ren.particles.ring(f.x, f.y, 0.15, 1.35, PAINT_HEX[w.paint(f.side)] ?? 0x5ef6ff, 0.36);
    },
  },

  mineBlast: {
    init(ren, f, { world: w }) {
      const gy = groundY(ren, f.x, f.y);
      ren.particles.ring(f.x, f.y, 0.18, (f.r || 2.3) * 1.15, 0xff6b24, 0.36);
      ren.particles.ring(f.x, f.y, 0.12, (f.r || 2.3) * 0.65, 0xfff0b0, 0.24);
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.6 + Math.random() * 1.8;
        ren.particles.spawn({
          layer: 'smoke', x: f.x + Math.cos(ang) * 0.25, y: gy + 0.2, z: f.y + Math.sin(ang) * 0.25,
          vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
          life: 0.7 + Math.random() * 0.4, size: 0.28, sizeEnd: 0.85,
          col0: 0x5c4632, col1: 0x26201a, alpha: 0.72, grav: -5.2,
        });
      }
      for (let i = 0; i < 18; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 4.2;
        ren.particles.spawn({
          layer: 'spark', x: f.x, y: gy + 0.3, z: f.y,
          vx: Math.cos(ang) * spd, vy: 2.4 + Math.random() * 3.8, vz: Math.sin(ang) * spd,
          life: 0.45 + Math.random() * 0.3, size: 0.14, sizeEnd: 0.02,
          col0: 0xfff6c4, col1: 0xff5414, alpha: 1, grav: -9.8, bounce: true,
        });
      }
      ren.spawnScorch(f.x, f.y, 1.05, true);
      ren.addShake(0.38);
      if (tileSeen(w, f.x, f.y)) {
        ren.floatText?.spawnKind('mineBlast', f.x, gy + 1.32, f.y, null, { force: true });
      }
    },
  },

  fuelBlast: {
    init(ren, f, { world: w }) {
      const r = f.r || 4.2;
      const gy = groundY(ren, f.x, f.y, -0.18);
      ren.particles.ring(f.x, f.y, 0.32, r * 1.25, f.chain ? 0xff7e18 : 0xff5410, 0.52);
      ren.particles.ring(f.x, f.y, 0.18, r * 0.76, 0xffbe42, 0.34);
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
        const spd = 0.65 + Math.random() * 1.75;
        ren.particles.spawn({
          layer: 'smoke', x: f.x + Math.cos(ang) * 0.72, y: gy + 0.52 + Math.random() * 0.45, z: f.y + Math.sin(ang) * 0.72,
          vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
          life: 1.45 + Math.random() * 0.75, size: 0.58, sizeEnd: 1.95,
          col0: 0x281b15, col1: 0x0e0c0b, alpha: 0.84, grav: -0.18,
        });
      }
      for (let i = 0; i < 32; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 3.2 + Math.random() * 5.8;
        ren.particles.spawn({
          layer: 'spark', x: f.x + Math.cos(ang) * 0.4, y: gy + 0.58, z: f.y + Math.sin(ang) * 0.4,
          vx: Math.cos(ang) * spd, vy: 3.0 + Math.random() * 4.8, vz: Math.sin(ang) * spd,
          life: 0.62 + Math.random() * 0.48, size: 0.18, sizeEnd: 0.03,
          col0: 0xffd878, col1: 0xff4208, alpha: 1, grav: -10.2, bounce: true,
        });
      }
      ren.spawnScorch(f.x, f.y, 1.45, true);
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.color.setHex(0xff6b18);
        light.position.set(f.x, gy + 2.1, f.y);
        light.intensity = f.chain ? 46 : 36;
        light.distance = 24;
        light.visible = true;
        light.userData.ttl = 0.52;
      }
      ren.addShake(f.chain ? 0.68 : 0.48);
      ren.triggerShockwaveAt(f.x, gy + 0.65, f.y, f.chain ? 1.15 : 0.90, f.chain ? 0.048 : 0.034);
      ren.scenic?.notifyExplosion?.(f.x, f.y, r);
      if (tileSeen(w, f.x, f.y)) {
        ren.floatText?.spawnKind('fuelBlast', f.x, gy + 1.85, f.y, { chain: !!f.chain }, { force: !!f.chain });
      }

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
      ren.scene.add(g);
    },
    update(ren, f, { alpha: a }) {
      if (!f._fb) return;
      const r = f.r || 4.2;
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
      fbMat.uniforms.uTime.value = ren.animTime + k * 2.2;
      fbMat.uniforms.uProg.value = 0.14 + k * 0.86;
      fbMat.uniforms.uAlpha.value = Math.min(1, a * 1.65);
      rimWave.scale.setScalar(0.85 + k * r * 1.15);
      rimWave.material.opacity = Math.max(0, a * 0.86);
    },
  },

  weldArc: {
    init(ren, f, { world: w }) {
      const gy1 = groundY(ren, f.x1, f.y1);
      const gy2 = groundY(ren, f.x2, f.y2);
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
      ren.scene.add(g);
      const sparkCount = f.burst ? 16 : 6;
      for (let i = 0; i < sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (f.burst ? 2.1 : 1.3) + Math.random() * 2.2;
        ren.particles.spawn({
          layer: 'spark', x: f.x2, y: gy2 + 0.54, z: f.y2,
          vx: Math.cos(ang) * spd, vy: 1.4 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
          life: 0.28 + Math.random() * 0.22, size: 0.11, sizeEnd: 0.02,
          col0: 0xffffff, col1: i % 3 === 0 ? 0x5eeeff : 0xff9a28, alpha: 1, grav: -9.8, bounce: true,
        });
      }
      if (f.burst) ren.particles.ring(f.x2, f.y2, 0.2, 1.85, 0x5ef6ff, 0.42);
      if (tileSeen(w, f.x2, f.y2)) {
        ren.floatText?.spawnKind('weld', f.x2, gy2 + 1.2, f.y2, { patch: !!f.burst, heal: f.burst ? '+35%' : '+24' }, { force: !!f.burst });
      }
    },
    update(_ren, f, { alpha: a, frozen }) {
      if (f._mats) for (const m of f._mats) m.opacity = a;
      if (f._flash && !frozen) f._flash.scale.setScalar(0.75 + Math.random() * 0.55);
    },
  },

  flankCrit: {
    init(ren, f, { world: w }) {
      ren.particles.ring(f.x, f.y, 0.15, 1.35, 0xffaa2b, 0.28);
      const cGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) {
        ren.floatText?.spawnKind('flankCrit', f.x, cGy + 1.22, f.y);
      }
      const baseDir = f.dir || 0;
      for (let i = 0; i < 16; i++) {
        const ang = baseDir + (Math.random() - 0.5) * 1.65;
        const spd = 2.4 + Math.random() * 3.8;
        ren.particles.spawn({
          layer: 'spark', x: f.x, y: 0.48, z: f.y,
          vx: Math.cos(ang) * spd, vy: 1.6 + Math.random() * 2.6, vz: Math.sin(ang) * spd,
          life: 0.38 + Math.random() * 0.22, size: 0.15, sizeEnd: 0.02,
          col0: 0xfff8d0, col1: 0xff6b14, alpha: 1, grav: -9.5, bounce: true,
        });
      }
    },
  },

  shatterCrit: {
    init(ren, f, { world: w }) {
      ren.particles.ring(f.x, f.y, 0.2, 1.75, 0xff5228, 0.34);
      const sGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) {
        ren.floatText?.spawnKind('shatterCrit', f.x, sGy + 2.05, f.y, null, { force: true });
      }
      for (let i = 0; i < 20; i++) {
        const ang = (f.dir || 0) + (Math.random() - 0.5) * Math.PI * 1.4;
        const spd = 3.0 + Math.random() * 4.4;
        ren.particles.spawn({
          layer: 'spark', x: f.x, y: sGy + 0.55, z: f.y,
          vx: Math.cos(ang) * spd, vy: 2.0 + Math.random() * 2.8, vz: Math.sin(ang) * spd,
          life: 0.42 + Math.random() * 0.2, size: 0.17, sizeEnd: 0.02,
          col0: 0xfff4c2, col1: 0xff3b18, alpha: 1, grav: -9.8, bounce: true,
        });
      }
      ren.addShake(0.16);
    },
  },

  ricochet: {
    init(ren, f, { world: w }) {
      const rGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) {
        ren.particles.ring(f.x, f.y, 0.14, 0.92, 0x8ce2ff, 0.24);
        ren.floatText?.spawnKind('ricochet', f.x, rGy + 1.18, f.y);
      }
    },
  },

  bossInterruptFx: {
    init(ren, f, { world: w }) {
      const fGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) {
        ren.particles.ring(f.x, f.y, 0.25, 2.6, 0x4ef4ff, 0.42);
        ren.floatText?.spawnKind('bossInterrupt', f.x, fGy + 1.65, f.y, null, { force: true });
        ren.addShake(0.24);
      }
    },
  },

  bossPhaseFx: {
    init(ren, f, { world: w }) {
      const fGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) {
        ren.particles.ring(f.x, f.y, 0.35, 3.6, 0xff4234, 0.52);
        ren.floatText?.spawnKind('bossPhase', f.x, fGy + 1.8, f.y, null, { force: true });
        ren.addShake(0.32);
      }
    },
  },

  suppressedFx: {
    init(ren, f, { world: w }) {
      const fGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) ren.floatText?.spawnKind('suppressed', f.x, fGy + 1.05, f.y);
    },
  },

  retreatFx: {
    init(ren, f, { world: w }) {
      const fGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) ren.floatText?.spawnKind('retreat', f.x, fGy + 1.25, f.y, { count: f.count }, { force: true });
    },
  },

  dodgeFx: {
    init(ren, f, { world: w }) {
      const fGy = groundY(ren, f.x, f.y);
      if (tileSeen(w, f.x, f.y)) ren.floatText?.spawnKind('dodge', f.x, fGy + 1.2, f.y, null, { force: true });
    },
  },

  crush: {
    init(ren, f) {
      ren.particles.ring(f.x, f.y, 0.12, 0.95, 0xd8a866, 0.26);
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2;
        ren.particles.spawn({
          layer: 'smoke', x: f.x, y: 0.18, z: f.y,
          vx: Math.cos(ang) * (0.8 + Math.random() * 1.2), vy: 0.5 + Math.random() * 0.6, vz: Math.sin(ang) * (0.8 + Math.random() * 1.2),
          life: 0.45, size: 0.16, sizeEnd: 0.44, col0: 0x8b6c4a, col1: 0x2a241d, alpha: 0.52,
        });
      }
      ren.addShake(0.14);
    },
  },

  shatter: {
    init(ren, f, { world: w }) {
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
      ren.scene.add(g);
      ren.addShake(0.68);
    },
    update(ren, f, { alpha: a }) {
      if (!f._shards) return;
      const t = (1 - a) * 1.4;
      for (const m of f._shards) {
        const d = m.userData;
        const y = Math.max(0.08, 0.45 + d.vy * t - 4.9 * t * t);
        m.position.set(d.vx * t, y, d.vz * t);
        if (y > 0.1) {
          m.rotation.x += ren.animDt * d.rx;
          m.rotation.y += ren.animDt * d.ry;
          m.rotation.z += ren.animDt * d.rz;
        }
      }
    },
  },

  waterSplash: {
    init(ren, f) {
      ren.particles?.explosion?.(f.x, f.y, f.r || 1.4, true);
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 1.1 + Math.random() * 2.2;
        ren.particles?.spawn?.({
          x: f.x, y: 0.15, z: f.y,
          vx: Math.cos(ang) * spd, vy: 2.8 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
          life: 0.55 + Math.random() * 0.25, size: 0.24, sizeEnd: 0.06,
          col0: 0xe6fbff, col1: 0x3ec2e8, alpha: 0.9, grav: -8.5,
        });
      }
    },
  },

  boom: {
    init(ren, f, { world: w }) {
      const alt = f.alt || 0;
      const inWater = ren.world.tileAt(Math.floor(f.x), Math.floor(f.y)) === T.WATER;
      triggerWeaponImpact(ren, f, inWater);
      ren.livingActors?.dispatchEvent({ type: 'boom', x: f.x, z: f.y, radius: Math.max(8, (f.r || 1) * 5.2), big: !!(f.nuke || (f.r || 0) >= 1.2) }, ren.livingContext());
      if (f.nuke) {
        ren.particles.ring(f.x, f.y, 0.3, f.r * 3.2, 0xbfffb0, 0.7);
        for (let i = 0; i < 10; i++) {
          ren.particles.spawn({
            x: f.x, y: 0.5, z: f.y, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3,
            life: 0.8, size: 0.3, sizeEnd: 0.9, col0: 0xc8ffb0, col1: 0x2a5f2a, alpha: 0.85, grav: -1.5,
          });
        }
      }
      if (alt) {
        ren.particles.spawn({
          x: f.x, y: alt, z: f.y, life: 0.5, size: f.r * 1.5, sizeEnd: f.r * 2.6,
          col0: 0xfff6cc, col1: 0xff8a2a, alpha: 1,
        });
        for (let i = 0; i < 16; i++) {
          const ang = Math.random() * Math.PI * 2;
          ren.particles.spawn({
            x: f.x + Math.cos(ang) * 0.6, y: alt, z: f.y + Math.sin(ang) * 0.6,
            vx: Math.cos(ang) * (1 + Math.random() * 2), vy: 0.3 + Math.random(), vz: Math.sin(ang) * (1 + Math.random() * 2),
            life: 0.9 + Math.random() * 0.7, size: 0.13, sizeEnd: 0.32,
            col0: 0xffd070, col1: 0xb81e06, alpha: 0.95, grav: -6.5,
          });
        }
      }
      const light = ren.boomLights.find(l => !l.visible);
      if (light) {
        light.color.setHex(f.nuke ? 0x80ff66 : 0xff7824);
        light.position.set(f.x, Math.max(1.4, alt), f.y);
        light.intensity = 16 * f.r;
        light.distance = 12 + f.r * 5;
        light.visible = true;
        light.userData.ttl = 0.34;
      }
      ren.addShake(f.shake ?? Math.min(0.55, f.r * (f.nuke ? 0.5 : 0.3)));
      if ((f.r || 0) >= 1.8 || f.nuke) {
        ren.triggerShockwaveAt(f.x, Math.max(0.5, alt), f.y, Math.min(1.05, (f.r || 1.8) * 0.36), f.nuke ? 0.05 : 0.026);
      }
      ren.scenic?.notifyExplosion?.(f.x, f.y, f.r || 1.2);
      if (!alt && ren.flock && (ren.animTime - (ren._lastFlockT ?? -99)) > 1.8) {
        let treeHit = null;
        const btx = Math.floor(f.x), bty = Math.floor(f.y);
        for (let dy = -5; dy <= 5 && !treeHit; dy += 2) {
          for (let dx = -5; dx <= 5 && !treeHit; dx += 2) {
            if (w.tileAt(btx + dx, bty + dy) === T.TREE) treeHit = { x: btx + dx + 0.5, z: bty + dy + 0.5 };
          }
        }
        if (treeHit) {
          ren._lastFlockT = ren.animTime;
          const ty0 = groundY(ren, treeHit.x, treeHit.z);
          ren.flock.flush(treeHit.x, ty0, treeHit.z, 6);
          for (let k = 0; k < 10; k++) {
            const la = Math.random() * Math.PI * 2;
            ren.particles?.spawn?.({
              layer: 'spark', x: treeHit.x + (Math.random() - 0.5) * 1.4, y: ty0 + 1.2 + Math.random() * 0.8, z: treeHit.z + (Math.random() - 0.5) * 1.4,
              vx: Math.cos(la) * 1.5, vy: 0.9 + Math.random() * 1.1, vz: Math.sin(la) * 1.5,
              life: 1.1 + Math.random() * 0.5, size: 0.14, sizeEnd: 0.10, col0: 0x6ea848, col1: 0x9c7e38, alpha: 0.88, grav: -1.4,
            });
          }
        }
      }
    },
  },

  wreck: {
    init(ren, f) {
      f._mesh = makeWreck(f.heavy);
      const wy = ren.terrainField ? ren.terrainField.heightAt(f.x, f.y) : 0;
      f._mesh.position.set(f.x, wy, f.y);
      f._mesh.rotation.y = Math.random() * Math.PI * 2;
      f._mats = [];
      f._mesh.traverse(m => { if (m.isMesh) { m.material.transparent = true; f._mats.push(m.material); } });
      ren.scene.add(f._mesh);
    },
    update(ren, f) {
      if (!f._mesh) return;
      if (ren.animDt > 0 && (f.smokeT = (f.smokeT ?? 0) - ren.animDt) <= 0) {
        f.smokeT = 0.16 + Math.random() * 0.14;
        const wy = f._mesh.position.y;
        ren.particles.spawn({
          layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.34, y: wy + 0.34, z: f.y + (Math.random() - 0.5) * 0.34,
          vx: (Math.random() - 0.5) * 0.25, vy: 0.92 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.25,
          life: 1.25 + Math.random() * 0.55, size: 0.22, sizeEnd: 0.92, col0: 0x3c3834, col1: 0x181614, alpha: 0.44, grav: -0.28,
        });
        ren.particles.spawn({
          x: f.x + (Math.random() - 0.5) * 0.22, y: wy + 0.3, z: f.y + (Math.random() - 0.5) * 0.22, vx: 0, vy: 0.72, vz: 0,
          life: 0.28, size: 0.17, sizeEnd: 0.32, col0: 0xffb84d, col1: 0xff3300, alpha: 0.82, grav: 0.6,
        });
        if (Math.random() < 0.65) {
          ren.particles.spawn({
            layer: 'spark', x: f.x + (Math.random() - 0.5) * 0.25, y: wy + 0.32, z: f.y + (Math.random() - 0.5) * 0.25,
            vx: (Math.random() - 0.5) * 0.9, vy: 1.4 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.9,
            life: 0.55 + Math.random() * 0.35, size: 0.12, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff5210, alpha: 0.95, grav: -1.8,
          });
        }
      }
      if (f.ttl < 120 && f._mats) {
        const o = Math.max(0, f.ttl / 120);
        for (const m of f._mats) m.opacity = o;
      }
    },
  },

  superAim: {
    init(ren, f) {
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
      ren.scene.add(g);
    },
    update(_ren, f) {
      if (!f._beam || !f._ring) return;
      const k = 1 - f.ttl / f.max;
      f._beam.material.opacity = Math.min(0.55, Math.max(0, k - 0.12) * 0.85);
      f._beam.scale.setScalar(0.4 + k * 0.9);
      f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 4) * 0.06);
      f._ring.material.opacity = 0.55 + 0.35 * Math.sin(k * 22);
    },
  },

  repair: {
    init(ren, f) {
      const gy2 = groundY(ren, f.x, f.y);
      const cnt = f.x1 != null ? 7 : 4;
      for (let i = 0; i < cnt; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = 0.8 + Math.random() * 1.4;
        ren.particles.spawn({
          layer: 'spark',
          x: f.x + Math.cos(ang) * 0.28, y: gy2 + 0.45 + Math.random() * 0.25, z: f.y + Math.sin(ang) * 0.28,
          vx: Math.cos(ang) * sp, vy: 1.1 + Math.random() * 1.2, vz: Math.sin(ang) * sp,
          life: 0.34, size: 0.14, sizeEnd: 0.02,
          col0: 0xffffff, col1: 0x4effc8, alpha: 0.96, grav: -6.5, bounce: true,
        });
      }
      if (f.x1 != null && f.y1 != null) {
        const gy1 = groundY(ren, f.x1, f.y1);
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
        const glowTex = typeof document !== 'undefined' ? ren.ensureHitGlowTex() : null;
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
        ren.scene.add(g);
      }
    },
    update(ren, f, { alpha: a }) {
      if (!f._mesh || !f._core) return;
      const flick = 0.76 + 0.24 * Math.sin(ren.animTime * 42 + f.x * 5);
      f._core.material.opacity = 0.95 * a * flick;
      f._sheath.material.opacity = 0.44 * a * flick;
      f._ring.material.opacity = 0.72 * a;
      f._ring.scale.setScalar(0.85 + (1 - a) * 0.35);
      if (f._flare) {
        f._flare.material.opacity = 0.92 * a * flick;
        f._flare.scale.setScalar(0.72 + flick * 0.36);
      }
    },
  },

  oreDeposit: {
    update(ren, f, { world: w, alpha: a }) {
      const otx = Math.floor(f.x), oty = Math.floor(f.y);
      const oreSeen = hasFullVision(w) || (f.side && w.allied(w.localSide, f.side))
        || (w.inBounds(otx, oty) && w.fog[w.idx(otx, oty)] === 2);
      if (!oreSeen) {
        if (f._mesh) f._mesh.visible = false;
        return;
      }
      const gyR = groundY(ren, f.x, f.y);
      if (!f._done) {
        f._done = true;
        ren.particles.ring(f.x, f.y, 0.22, 1.25, 0xffd258, 0.24);
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 0.7 + Math.random() * 1.25;
          ren.particles.spawn({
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
        const glowTex = typeof document !== 'undefined' ? ren.ensureHitGlowTex() : null;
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
        ren.scene.add(g);
      }
      f._mesh.visible = true;
      const pulse = 0.85 + 0.15 * Math.sin(ren.animTime * 22);
      if (f._glow) {
        f._glow.material.opacity = 0.32 * a * pulse;
        f._glow.scale.setScalar(0.84 + (1 - a) * 0.32);
      }
    },
  },

  landmarkPulse: {
    init(ren, f) {
      const gyL = groundY(ren, f.x, f.y);
      const isHosp = f.kind === 'hospital';
      const col = isHosp ? 0x4effb4 : 0xffd654;
      const n = isHosp ? 8 : 6;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
        const rad = 0.6 + Math.random() * (isHosp ? 2.2 : 0.8);
        ren.particles.spawn({
          layer: 'spark',
          x: f.x + Math.cos(ang) * rad, y: gyL + 0.45, z: f.y + Math.sin(ang) * rad,
          vx: Math.cos(ang) * 0.45, vy: 1.3 + Math.random() * 1.1, vz: Math.sin(ang) * 0.45,
          life: 0.55, size: 0.16, sizeEnd: 0.03,
          col0: 0xffffff, col1: col, alpha: 0.92, grav: 0.2,
        });
      }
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
      ren.scene.add(g);
    },
    update(_ren, f, { alpha: a }) {
      if (!f._ring) return;
      const isHosp = f.kind === 'hospital';
      const k = 1 - a;
      const maxR = f.r || 2.3;
      f._ring.scale.setScalar(0.55 + k * (maxR - 0.55));
      f._ring.material.opacity = (isHosp ? 0.62 : 0.74) * a;
    },
  },

  spawn: {
    init(ren, f) {
      for (let i = 0; i < 6; i++) {
        const ang = Math.random() * Math.PI * 2;
        ren.particles.spawn({
          layer: 'smoke', x: f.x + Math.cos(ang) * 0.3, y: 0.15, z: f.y + Math.sin(ang) * 0.3,
          vx: Math.cos(ang) * 1.1, vy: 0.35 + Math.random() * 0.3, vz: Math.sin(ang) * 1.1,
          life: 0.6 + Math.random() * 0.3, size: 0.2, sizeEnd: 0.6,
          col0: 0x8a8072, col1: 0x554e44, alpha: 0.3, grav: -0.1, drag: 2,
        });
      }
    },
  },

  livingIcon: {
    update(ren, f, { world: w }) {
      if (!f._mesh || f._dirty) {
        f._dirty = false;
        const tex = ren.getLivingIconTexture(f.icon, f.color || '#62f2ff', f.label || '');
        if (!f._mesh) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
          sp.renderOrder = 25;
          f._mesh = sp;
          f._age = 0;
          ren.scene.add(sp);
        } else {
          f._mesh.material.map = tex;
          f._mesh.material.needsUpdate = true;
          f._age = 0;
        }
      }
      f._age = (f._age || 0) + ren.animDt;
      const follow = f.entityId != null ? w.entities.get(f.entityId) : null;
      const ix = (follow && !follow.dead) ? follow.x : f.x;
      const iz = (follow && !follow.dead) ? follow.y : f.y;
      const gy = groundY(ren, ix, iz);
      const pop = f._age < 0.14 ? 0.45 + (f._age / 0.14) * 0.7 : 1 + Math.max(0, 0.24 - f._age) * 0.8;
      const pulse = f.icon === 'speak' ? 1 + Math.sin(ren.animTime * 15) * 0.08 : f.icon === 'alert' ? 1 + Math.sin(ren.animTime * 18) * 0.06 : 1;
      const isPill = f.icon === 'ore' && f.label;
      const sx = (isPill ? 1.55 : 0.92) * pop * pulse;
      const sy = (isPill ? 0.68 : 0.92) * pop * pulse;
      const bob = f.icon === 'cheer' || f.icon === 'note' ? Math.sin(ren.animTime * 9) * 0.12 : 0;
      const rise = isPill ? Math.min(0.65, f._age * 0.48) : 0;
      f._mesh.scale.set(sx, sy, 1);
      f._mesh.position.set(ix, gy + (f.yOffset ?? 1.25) + bob + rise, iz);
      f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / Math.max(8, f.max * 0.28)));
    },
  },

  text: {
    update(ren, f, { world: w }) {
      const ttx = Math.floor(f.x), tty = Math.floor(f.y);
      const textSeen = hasFullVision(w) || (f.side && w.allied(w.localSide, f.side))
        || (w.inBounds(ttx, tty) && w.fog[w.idx(ttx, tty)] === 2);
      if (!textSeen) {
        if (f._mesh) f._mesh.visible = false;
        else f.ttl = 0;
        return;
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
        if (dup) { f.ttl = 0; return; }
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
        const usedSlot = near.some(o => (o._ySlot || 0) === 0) ? 1 : 0;
        f._ySlot = usedSlot;
        ren.scene.add(sp);
      }
      f._mesh.visible = true;
      f._rise += ren.animDt * 0.58;
      f._mesh.position.set(f.x, 1.12 + (f._ySlot || 0) * 0.72 + f._rise, f.y);
      f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / (f.max * 0.45)));
    },
  },

  muzzle: {
    init(ren, f) {
      const my = groundY(ren, f.x, f.y);
      triggerWeaponMuzzle(ren.particles, f, my);
      if (ren.casings && ['cannon', 'hcannon', 'apocW', 'railW', 'aamissile', 'hoverMg'].includes(f.weapon)) {
        ren.casings.eject(f.x, my, f.y, f.dir || 0, f.weapon === 'hcannon' || f.weapon === 'apocW' ? 1.25 : 0.95);
      }
      const near = ren.cam && Math.hypot(f.x - ren.cam.x, f.y - ren.cam.y) < 20;
      if (f.big && near) {
        const light = ren.boomLights.find(l => !l.visible);
        if (light) {
          light.position.set(f.x, my + (f.alt > 0 ? f.alt : 0.6), f.y);
          light.intensity = 5;
          light.distance = 6;
          light.visible = true;
          light.userData.ttl = 0.09;
        }
      }
    },
  },

  treeBurned: {
    init(ren, f) {
      const gy = groundY(ren, f.x, f.y);
      for (let i = 0; i < 6; i++) {
        const ang = Math.random() * Math.PI * 2;
        ren.particles?.spawn?.({
          layer: 'smoke', x: f.x + Math.cos(ang) * 0.3, y: gy + 0.35, z: f.y + Math.sin(ang) * 0.3,
          vx: Math.cos(ang) * 0.45, vy: 0.75 + Math.random() * 0.65, vz: Math.sin(ang) * 0.45,
          life: 0.9 + Math.random() * 0.4, size: 0.24, sizeEnd: 0.78, col0: 0x3b2c22, col1: 0x171412, alpha: 0.48,
        });
      }
    },
  },

  beam: beamOrTracerHandler,
  tracer: beamOrTracerHandler,
};

export function createRedAlertFxRegistry() {
  return createFxRegistry(RED_ALERT_FX_HANDLERS);
}
