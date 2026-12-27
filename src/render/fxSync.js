// Red Alert L4 3D Projectiles, Combat Hits/Explosions/Beams, Scorch Decals & Track Pool
// Delegates superweapons, commander powers, hero skills & air crashes to fxPowersAndSupers.js.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { hasFullVision } from '../sim/visibility.js';
import { trackStyleForTile } from './livingWorld.js';
import { makeWreck } from './models.js';
import { getWeaponVfx, createProjectilePool, updateProjectileVisual, buildSignatureBeam, triggerWeaponMuzzle, triggerWeaponImpact, triggerMaterialHit, buildMaterialHitMesh, buildPromotePillar } from './weaponVfx.js';
import { PAINT_HEX } from '../sim/roster.js';
import { locText } from '../i18n.js';
import { applyWorldFog } from './terrain.js';
import { handlePowerAndSuperFx } from "./fxPowersAndSupers.js";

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

export function syncProjectiles(ren) {
  const list = ren.world.projectiles;
  if (!ren.projPool) {
    ren.projPool = createProjectilePool(ren.scene, ren.ensureHitGlowTex(), 160);
  }
  ren.projMeshMap ??= new Map();
  const live = new Set(list);
  for (const [p, m] of ren.projMeshMap) {
    if (!live.has(p)) { m.visible = false; ren.projMeshMap.delete(p); }
  }
  const w = ren.world;
  const tileSeen = (x, y) => {
    if (hasFullVision(w)) return true;
    const tx = Math.floor(x), ty = Math.floor(y);
    return w.inBounds(tx, ty) && w.fog[w.idx(tx, ty)] === 2;
  };
  const used = new Set(ren.projMeshMap.values());
  let pi = 0;
  const trailLive = new Set();
  for (const p of list) {
    const pVisible = hasFullVision(w) || !w.hostile(w.localSide, p.side) || tileSeen(p.x, p.y);
    if (!pVisible) {
      const existing = ren.projMeshMap.get(p);
      if (existing) existing.visible = false;
      continue;
    }
    if (!ren.projMeshMap.has(p)) {
      while (pi < ren.projPool.length && used.has(ren.projPool[pi])) pi++;
      if (pi >= ren.projPool.length) break;
      used.add(ren.projPool[pi]);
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
    if (ren.fxRegistry?.dispatch(ren, f, { world: w, alpha: a, frozen })) {
      // handled by declarative L2 FxRegistry plugin
    } else if (handlePowerAndSuperFx(ren, w, f, a, frozen)) {
      // handled by fxPowersAndSupers subsystem
    } else if (f.type === 'hitMat') {
      if (!f._done) {
        f._done = true;
        triggerMaterialHit(ren, f);
        const m = buildMaterialHitMesh(ren, f);
        if (m) {
          f._mesh = m;
          ren.scene.add(m);
        }
      }
      if (f._mesh) {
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
      }
    } else if (f.type === 'promote') {
      if (!f._done) {
        f._done = true;
        const isAce = (f.level || 1) >= 2;
        const col = isAce ? 0xffd24a : 0x62eeff;
        const pgy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        ren.particles.ring(f.x, f.y, 0.2, isAce ? 2.2 : 1.55, col, 0.48);
        if (isAce) ren.particles.ring(f.x, f.y, 0.35, 2.75, 0xfff0b0, 0.34);
        for (let i = 0; i < (isAce ? 18 : 10); i++) {
          const ang = (i / (isAce ? 18 : 10)) * Math.PI * 2;
          ren.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.45, y: pgy + 0.25, z: f.y + Math.sin(ang) * 0.45,
            vx: Math.cos(ang) * (isAce ? 1.3 : 0.9), vy: 1.9 + Math.random() * 2.2, vz: Math.sin(ang) * (isAce ? 1.3 : 0.9),
            life: 0.58 + Math.random() * 0.26, size: isAce ? 0.16 : 0.13, sizeEnd: 0.02,
            col0: 0xffffff, col1: col, alpha: 0.94,
          });
        }
        if (isAce) ren.addShake(0.18);
        const ptx = Math.floor(f.x), pty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ptx, pty) && w.fog[w.idx(ptx, pty)] === 2)) {
          ren.floatText?.spawnKind('promote', f.x, pgy + 1.35, f.y, { level: f.level || 1 });
        }
      }
      if (!f._mesh) {
        const pgy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        f._mesh = buildPromotePillar(f.x, f.y, f.level || 1, pgy);
        ren.scene.add(f._mesh);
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
      }
      const k = 1 - a;
      f._frame.position.y = 0.12 + k * 2.1;
      f._frame.material.opacity = Math.sin(k * Math.PI) * 0.95;
      f._pad.scale.setScalar(0.85 + k * 0.35);
      f._pad.material.opacity = a * 0.62;
    } else if (f.type === 'healPulse') {
      if (!f._done) {
        f._done = true;
        const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        ren.particles.ring(f.x, f.y, 0.14, 0.88, 0x52ffb8, 0.34);
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
          ren.particles.spawn({
            layer: 'spark', x: f.x + Math.cos(ang) * 0.28, y: gy + 0.3, z: f.y + Math.sin(ang) * 0.28,
            vx: 0, vy: 1.15 + Math.random() * 0.5, vz: 0,
            life: 0.45, size: 0.12, sizeEnd: 0.03, col0: 0xd6fff0, col1: 0x2ce89a, alpha: 0.95,
          });
        }
      }
    } else if (f.type === 'minePlant') {
      if (!f._done) {
        f._done = true;
        ren.particles.ring(f.x, f.y, 0.15, 1.35, PAINT_HEX[w.paint(f.side)] ?? 0x5ef6ff, 0.36);
      }
    } else if (f.type === 'mineBlast') {
      // PR #32 反装甲地雷引爆：高耸泥土冲击柱 + 橙红爆轰冲击波 + 碎铁火花 + 弹坑 + 3D 断履飘字
      if (!f._done) {
        f._done = true;
        const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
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
        const mtx = Math.floor(f.x), mty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(mtx, mty) && w.fog[w.idx(mtx, mty)] === 2)) {
          ren.floatText?.spawnKind('mineBlast', f.x, gy + 1.32, f.y, null, { force: true });
        }
      }
    } else if (f.type === 'fuelBlast') {
      // PR #31 / #46 电影级 3D 体积湍流黑体爆轰（熔岩裂纹火球着色器 + 焦黑柴油翻滚烟壳 + 橙金光环 + 强橙点光 + GPU 屏幕冲击波）
      const r = f.r || 4.2;
      const gy = ren.terrainField ? Math.max(-0.18, ren.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._done) {
        f._done = true;
        ren.particles.ring(f.x, f.y, 0.32, r * 1.25, f.chain ? 0xff7e18 : 0xff5410, 0.52);
        ren.particles.ring(f.x, f.y, 0.18, r * 0.76, 0xffbe42, 0.34);
        // 外翻焦黑柴油烟柱（强暗烟轮廓把 3D 体积熔岩火球衬得极具层次）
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
        // 高速溅射滚烫火花弹片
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
        const ftx = Math.floor(f.x), fty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
          ren.floatText?.spawnKind('fuelBlast', f.x, gy + 1.85, f.y, { chain: !!f.chain }, { force: !!f.chain });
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
        ren.scene.add(g);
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
      fbMat.uniforms.uTime.value = ren.animTime + k * 2.2;
      fbMat.uniforms.uProg.value = 0.14 + k * 0.86;
      fbMat.uniforms.uAlpha.value = Math.min(1, a * 1.65);
      rimWave.scale.setScalar(0.85 + k * r * 1.15);
      rimWave.material.opacity = Math.max(0, a * 0.86);
    } else if (f.type === 'weldArc') {
      // PR #31 工程师前线电弧焊修：高能蓝白焊接锯齿弧光 + 装甲接触点滚烫橙金飞溅焊花
      if (!f._mesh) {
        const gy1 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x1, f.y1)) : 0;
        const gy2 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x2, f.y2)) : 0;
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
        const wtx = Math.floor(f.x2), wty = Math.floor(f.y2);
        if (w.spectating || (w.inBounds(wtx, wty) && w.fog[w.idx(wtx, wty)] === 2)) {
          ren.floatText?.spawnKind('weld', f.x2, gy2 + 1.2, f.y2, { patch: !!f.burst, heal: f.burst ? '+35%' : '+24' }, { force: !!f.burst });
        }
      }
      if (f._mats) for (const m of f._mats) m.opacity = a;
      if (f._flash) f._flash.scale.setScalar(0.75 + Math.random() * 0.55);
    } else if (f.type === 'flankCrit') {
      // PR #21 侧背穿甲暴击：橙金扇形火花雨 + 锋锐破甲冲击环 + PR #31 3D 暴击飘字
      if (!f._done) {
        f._done = true;
        ren.particles.ring(f.x, f.y, 0.15, 1.35, 0xffaa2b, 0.28);
        const cGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        const ctx = Math.floor(f.x), cty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ctx, cty) && w.fog[w.idx(ctx, cty)] === 2)) {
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
      }
    } else if (f.type === 'shatterCrit') {
      // V48 满层破甲爆裂处决：高能猩金爆裂火花 + 破甲飘字 + 镜头重击微震
      if (!f._done) {
        f._done = true;
        ren.particles.ring(f.x, f.y, 0.2, 1.75, 0xff5228, 0.34);
        const sGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        const stx = Math.floor(f.x), sty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(stx, sty) && w.fog[w.idx(stx, sty)] === 2)) {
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
      }
    } else if (f.type === 'ricochet') {
      // V81 重甲跳弹可读性反馈：锐利冷银偏导闪光 + 3D 跳弹战术飘字
      if (!f._done) {
        f._done = true;
        const rGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        const rtx = Math.floor(f.x), rty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(rtx, rty) && w.fog[w.idx(rtx, rty)] === 2)) {
          ren.particles.ring(f.x, f.y, 0.14, 0.92, 0x8ce2ff, 0.24);
          ren.floatText?.spawnKind('ricochet', f.x, rGy + 1.18, f.y);
        }
      }
    } else if (f.type === 'bossInterruptFx' || f.type === 'bossPhaseFx' || f.type === 'suppressedFx' || f.type === 'retreatFx' || f.type === 'dodgeFx') {
      if (!f._done) {
        f._done = true;
        const fGy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        const ftx = Math.floor(f.x), fty = Math.floor(f.y);
        if (w.spectating || (w.inBounds(ftx, fty) && w.fog[w.idx(ftx, fty)] === 2)) {
          if (f.type === 'bossInterruptFx') {
            ren.particles.ring(f.x, f.y, 0.25, 2.6, 0x4ef4ff, 0.42);
            ren.floatText?.spawnKind('bossInterrupt', f.x, fGy + 1.65, f.y, null, { force: true });
            ren.addShake(0.24);
          } else if (f.type === 'bossPhaseFx') {
            ren.particles.ring(f.x, f.y, 0.35, 3.6, 0xff4234, 0.52);
            ren.floatText?.spawnKind('bossPhase', f.x, fGy + 1.8, f.y, null, { force: true });
            ren.addShake(0.32);
          } else if (f.type === 'suppressedFx') {
            ren.floatText?.spawnKind('suppressed', f.x, fGy + 1.05, f.y);
          } else if (f.type === 'retreatFx') {
            ren.floatText?.spawnKind('retreat', f.x, fGy + 1.25, f.y, { count: f.count }, { force: true });
          } else if (f.type === 'dodgeFx') {
            ren.floatText?.spawnKind('dodge', f.x, fGy + 1.2, f.y, null, { force: true });
          }
        }
      }
    } else if (f.type === 'crush') {
      // PR #21 重坦碾压步兵：地表扬尘震环 + 镜头微震
      if (!f._done) {
        f._done = true;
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
        ren.scene.add(g);
        ren.addShake(0.68);
      }
      const k = 1 - a;
      const t = k * 1.4;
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
    } else if (f.type === 'waterSplash') {
      if (!f._done) {
        f._done = true;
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
      }
    } else if (f.type === 'boom') {
      if (!f._done) {
        f._done = true;
        const alt = f.alt || 0;
        const inWater = ren.world.tileAt(Math.floor(f.x), Math.floor(f.y)) === T.WATER;
        triggerWeaponImpact(ren, f, inWater);
        ren.livingActors?.dispatchEvent({ type: 'boom', x: f.x, z: f.y, radius: Math.max(8, (f.r || 1) * 5.2), big: !!(f.nuke || (f.r || 0) >= 1.2) }, ren.livingContext());
        if (f.nuke) {
          // 核电站殉爆：辐射绿闪 + 第二道大冲击波环 + 放射性烟柱
          ren.particles.ring(f.x, f.y, 0.3, f.r * 3.2, 0xbfffb0, 0.7);
          for (let i = 0; i < 10; i++) {
            ren.particles.spawn({
              x: f.x, y: 0.5, z: f.y, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3,
              life: 0.8, size: 0.3, sizeEnd: 0.9, col0: 0xc8ffb0, col1: 0x2a5f2a, alpha: 0.85, grav: -1.5,
            });
          }
        }
        if (alt) {
          // 空中爆炸（基洛夫坠落）：高空爆燃火球 + 坠落燃烧残骸雨
          ren.particles.spawn({
            x: f.x, y: alt, z: f.y, life: 0.5, size: f.r * 1.5, sizeEnd: f.r * 2.6,
            col0: 0xfff6cc, col1: 0xff8a2a, alpha: 1,
          });
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            ren.particles.spawn({
              x: f.x + Math.cos(a) * 0.6, y: alt, z: f.y + Math.sin(a) * 0.6,
              vx: Math.cos(a) * (1 + Math.random() * 2), vy: 0.3 + Math.random(), vz: Math.sin(a) * (1 + Math.random() * 2),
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
        // PR #27 爆炸波及自然生态：惊飞林间鸟群 + 震落树叶 + 通知野生动物与地勤避险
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
            const ty0 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(treeHit.x, treeHit.z)) : 0;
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
      }
    } else if (f.type === 'wreck') {
      // 燃烧残骸：一次性生成炭化车体（贴合 3D 地形高度）+ 持续翻滚浓烟与升腾火星 + 末期淡出
      if (!f._mesh) {
        f._mesh = makeWreck(f.heavy);
        const wy = ren.terrainField ? ren.terrainField.heightAt(f.x, f.y) : 0;
        f._mesh.position.set(f.x, wy, f.y);
        f._mesh.rotation.y = Math.random() * Math.PI * 2;
        f._mats = [];
        f._mesh.traverse(m => { if (m.isMesh) { m.material.transparent = true; f._mats.push(m.material); } });
        ren.scene.add(f._mesh);
      }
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
        ren.scene.add(g);
      }
      const k = 1 - f.ttl / f.max;
      f._beam.material.opacity = Math.min(0.55, Math.max(0, k - 0.12) * 0.85);
      f._beam.scale.setScalar(0.4 + k * 0.9);
      f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 4) * 0.06);
      f._ring.material.opacity = 0.55 + 0.35 * Math.sin(k * 22);
    } else if (f.type === 'repair') {
      const gy2 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      if (!f._done) {
        f._done = true;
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
      }
      // PR #37 修理厂立体青翠全息焊修光束 + 目标车体脉冲维修环
      if (f.x1 != null && f.y1 != null) {
        if (!f._mesh) {
          const gy1 = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x1, f.y1)) : 0;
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
        const flick = 0.76 + 0.24 * Math.sin(ren.animTime * 42 + f.x * 5);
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
      const gyR = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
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
        // 克制温润的炉口金辉（NormalBlending 低透明柔边，不触发 Bloom 死白过曝，且无僵硬滞空长棍）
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
    } else if (f.type === 'landmarkPulse') {
      // PR #38 战略地标运作脉冲波（油井金波收益 / 战地医院 6 格翠绿医疗波）
      const gyL = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      const isHosp = f.kind === 'hospital';
      const col = isHosp ? 0x4effb4 : 0xffd654;
      if (!f._done) {
        f._done = true;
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
        ren.scene.add(g);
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
          ren.particles.spawn({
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
      const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(ix, iz)) : 0;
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
        ren.scene.add(sp);
      }
      f._mesh.visible = true;
      f._rise += ren.animDt * 0.58;
      f._mesh.position.set(f.x, 1.12 + (f._ySlot || 0) * 0.72 + f._rise, f.y);
      f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / (f.max * 0.45)));
    } else if (f.type === 'muzzle') {
      if (!f._done) {
        f._done = true;
        const my = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
        triggerWeaponMuzzle(ren.particles, f, my);
        // PR #27 实弹炮塔开火向右侧抛射旋转黄铜弹壳
        if (ren.casings && ['cannon', 'hcannon', 'apocW', 'railW', 'aamissile', 'hoverMg'].includes(f.weapon)) {
          ren.casings.eject(f.x, my, f.y, f.dir || 0, f.weapon === 'hcannon' || f.weapon === 'apocW' ? 1.25 : 0.95);
        }
        // 灯池只给近处枪口焰用：远处火光抢爆灯池会让真正的爆炸丢灯光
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
      }
    } else if (f.type === 'beam' || f.type === 'tracer') {
      if (!f._mesh) {
        const beam = f.type === 'beam';
        const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 0.42, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? (beam ? 0.5 : 0.35), f.y2);
        f._mesh = buildSignatureBeam(ren, f, p1, p2, ren.ensureHitGlowTex());
        ren.scene.add(f._mesh);
      }
      for (const child of f._mesh.children) child.material.opacity = child.userData.baseO * a;
    }
  }
  // 清理已结束的特效
  for (let i = w.fx.length - 1; i >= 0; i--) {
    const f = w.fx[i];
    if (f.ttl <= 0) {
      if (f._mesh) {
        ren.disposeFxMesh(f);
        f._mesh = null;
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
  // 爆炸灯衰减（秒级；暂停时冻结）
  for (const l of ren.boomLights) {
    if (!l.visible) continue;
    if (frozen) continue;
    if ((l.userData.ttl -= ren.frameDt) <= 0) { l.visible = false; l.intensity = 0; }
    else l.intensity *= Math.pow(0.02, ren.frameDt);
  }
  // 瘫痪电弧池衰减（暂停时冻结）
  for (const a of ren.stunArcs ?? []) {
    if (a.ttl > 0 && !frozen && (a.ttl -= ren.frameDt) <= 0) a.line.visible = false;
  }
  // 冷却熔岩弹坑贴花平滑降温（白热 → 橙红 → 熄灭；暂停时冻结）
  for (const m of ren.moltenPool ?? []) {
    if (!m || !m.visible) continue;
    if (!frozen) m.userData.ttl -= ren.frameDt;
    if (m.userData.ttl <= 0) { m.visible = false; continue; }
    const k = m.userData.ttl / m.userData.max;
    m.material.opacity = Math.min(0.95, Math.pow(k, 1.35) * 0.96);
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
          ren.addShake(0.18);
          ren.secondaryBooms.splice(i, 1);
        }
      }
    }
  }
}

// 换绑新世界（开局重开所选地图）：重建地形层、清空实体网格与弹道/拖尾状态

export function spawnScorch(ren, x, y, radius = 1.2, hot = true) {
  if (!ren.scorchTex || !ren.scorchPool) return;
  const baseY = ren.terrainField ? ren.terrainField.heightAt(x, y) : 0;
  let m = ren.scorchPool[ren.scorchCursor];
  if (!m) {
    const mat = new THREE.MeshBasicMaterial({
      map: ren.scorchTex, transparent: true, opacity: 0.84, depthWrite: false,
    });
    if (ren.worldFog) applyWorldFog(mat, ren.worldFog.uniforms);
    m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 2;
    ren.scene.add(m);
    ren.scorchPool[ren.scorchCursor] = m;
  }
  const rot = Math.random() * Math.PI * 2;
  ren.scorchCursor = (ren.scorchCursor + 1) % 44;
  m.position.set(x, baseY + 0.024, y);
  m.rotation.z = rot;
  m.scale.setScalar(radius);
  m.visible = true;

  if (hot && ren.moltenTex && ren.moltenPool) {
    let glow = ren.moltenPool[ren.moltenCursor];
    if (!glow) {
      const gMat = new THREE.MeshBasicMaterial({
        map: ren.moltenTex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      if (ren.worldFog) applyWorldFog(gMat, ren.worldFog.uniforms);
      glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), gMat);
      glow.rotation.x = -Math.PI / 2;
      glow.renderOrder = 3;
      ren.scene.add(glow);
      ren.moltenPool[ren.moltenCursor] = glow;
    }
    ren.moltenCursor = (ren.moltenCursor + 1) % 24;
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
export function stampTrack(ren, x, y, dir, scale = 0.85, opts = null) {
  if (!ren.trackTex || !ren.trackPool) return;
  const baseY = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0;
  const tile = ren.world?.tileAt(Math.floor(x), Math.floor(y)) ?? T.GRASS;
  const st = trackStyleForTile(tile, ren.world?.mapType, ren.scenic?.weather);
  let m = ren.trackPool[ren.trackCursor];
  if (!m) {
    const mat = new THREE.MeshBasicMaterial({
      map: ren.trackTex, color: st.tint, transparent: true, opacity: st.opacity, depthWrite: false,
    });
    if (ren.worldFog) applyWorldFog(mat, ren.worldFog.uniforms);
    m = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.78), mat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 1;
    ren.scene.add(m);
    ren.trackPool[ren.trackCursor] = m;
  }
  ren.trackCursor = (ren.trackCursor + 1) % 240;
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
  const isSeen = (tx, ty) => w.inBounds(tx, ty) && (w.spectating || w.fog[w.idx(tx, ty)] === 2);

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

