// PR #27 活态世界与战场微故事系统（纯渲染/展示层，零模拟影响、零 Math.random 渗入模拟）
// 包含：单兵呼号与服役履历 / 地形自适应车辙配色 / 载具发动机尾气签名 / 战地微语气泡 / 惊飞林鸟群 / 水面涟漪 / 抛壳黄铜弹壳池

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { unitCallsign, unitServiceRecord, pickUnitBark } from '../data/unitIdentity.js';
import { applyInstanceAlphaHook } from '../engine/render3d/decalBatch.js';

// 1. 单位战术呼号、个人战场履历与情境微语已抽离至纯 L3 `src/data/unitIdentity.js`（零 Three.js 依赖），此处保留再导出以兼容既有调用方
export { unitCallsign, unitServiceRecord, pickUnitBark };

// ================== 2. 载具发动机尾气签名与地形车辙风格 ==================

export const EXHAUST_PROFILE = {
  cheetah:    { kind: 'diesel', offset: -0.68, height: 0.42, rate: 0.16, heavy: false },
  tyrant:     { kind: 'diesel', offset: -0.78, height: 0.48, rate: 0.13, heavy: true },
  apoc:       { kind: 'diesel', offset: -0.96, height: 0.62, rate: 0.10, heavy: true },
  harvester:  { kind: 'diesel', offset: -0.82, height: 0.56, rate: 0.14, heavy: true },
  mcv:        { kind: 'diesel', offset: -0.92, height: 0.60, rate: 0.14, heavy: true },
  mlrs:       { kind: 'diesel', offset: -0.74, height: 0.44, rate: 0.17, heavy: false },
  longsword:  { kind: 'diesel', offset: -0.78, height: 0.46, rate: 0.16, heavy: false },
  hunter:     { kind: 'diesel', offset: -0.62, height: 0.40, rate: 0.18, heavy: false },
  hovercraft: { kind: 'diesel', offset: -0.76, height: 0.58, rate: 0.15, heavy: false },
  prism:      { kind: 'ion',    offset: -0.66, height: 0.50, rate: 0.22, heavy: false },
  mirage:     { kind: 'ion',    offset: -0.64, height: 0.44, rate: 0.26, heavy: false },
  aurora:     { kind: 'ion',    offset: -0.68, height: 0.48, rate: 0.20, heavy: false },
  titan:      { kind: 'ion',    offset: -0.52, height: 1.45, rate: 0.20, heavy: true },
  vanguard:   { kind: 'ion',    offset: -0.28, height: 0.85, rate: 0.28, heavy: false },
  volkov:     { kind: 'tesla',  offset: -0.32, height: 1.15, rate: 0.24, heavy: true },
};

export function trackStyleForTile(tile, mapType = 'standard', weather = 'clear') {
  if (weather === 'snow' || mapType === 'arctic') return { tint: 0x526d88, opacity: 0.66, mudCol: 0xdcebf7 };
  if (mapType === 'urban') return { tint: 0x1a1e24, opacity: 0.50, mudCol: 0x4b5159 };
  if (tile === T.ORE) return { tint: 0x5e481a, opacity: 0.64, mudCol: 0xd8b24c };
  if (tile === T.HIGH) return { tint: 0x3b4248, opacity: 0.56, mudCol: 0x8f8a7c };
  if (mapType === 'maze') return { tint: 0x1a1616, opacity: 0.68, mudCol: 0x483c36 };
  if (mapType === 'river' || weather === 'rain') return { tint: 0x241c13, opacity: 0.72, mudCol: 0x423222 };
  return { tint: 0x2e2519, opacity: 0.62, mudCol: 0x5c4a34 };
}

// ================== 3. 战地情境微语气泡（定义已迁至 ../data/unitIdentity.js 并于顶部再导出） ==================

// ================== 4. 3D 惊飞林鸟群（真实比例小巧林鸟 + 弧形海鸥翼剖面 + 地面贴地柔和飞影 + 结群同向掠飞） ==================

export function makeArchedBirdWingGeometry() {
  // 多段弧形弯翼：翼根微拱起 → 翼肘柔和弯折 → 细长羽梢自然收尖（真实比例半翼展 0.15 格，绝非巨大白纸飞机！）
  const g = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // 内翼段（翼根到翼肘，微向上拱）
    0.000, 0.000,  0.028,
    0.068, 0.014,  0.022,
    0.000, 0.000, -0.026,
    0.068, 0.014,  0.022,
    0.068, 0.012, -0.022,
    0.000, 0.000, -0.026,
    // 中翼段（翼肘微向下弧曲）
    0.068, 0.014,  0.022,
    0.128, 0.004,  0.004,
    0.068, 0.012, -0.022,
    0.128, 0.004,  0.004,
    0.122, 0.003, -0.024,
    0.068, 0.012, -0.022,
    // 翼梢初级飞羽（柔和后掠收尖）
    0.128, 0.004,  0.004,
    0.168,-0.010, -0.024,
    0.122, 0.003, -0.024,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

function makeBirdShadowTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(8,14,20,0.45)');
  g.addColorStop(0.55, 'rgba(8,14,20,0.18)');
  g.addColorStop(1, 'rgba(8,14,20,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.userData = { shared: true };
  return tex;
}

export class StartledFlockSystem {
  constructor(scene, maxBirds = 28) {
    this.scene = scene;
    this.birds = [];
    const wingGeo = makeArchedBirdWingGeometry();
    const bodyGeo = new THREE.SphereGeometry(0.024, 6, 5);
    bodyGeo.scale(0.85, 0.78, 2.5);
    const tailGeo = new THREE.BufferGeometry();
    tailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, -0.045, -0.024, 0.003, -0.105, 0.024, 0.003, -0.105,
    ]), 3));
    tailGeo.computeVertexNormals();
    const shadowGeo = new THREE.PlaneGeometry(0.32, 0.24);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowTex = makeBirdShadowTexture();
    this._sharedGeos = [bodyGeo, wingGeo, tailGeo, shadowGeo];
    this._shadowTex = shadowTex;

    // 自然林鸟羽色（暖褐灰 / 鸽灰 / 柔和灰白腹羽，绝不用发光惨白纸片色！）
    const plumage = [
      { body: 0x5c574e, wing: 0x45413b },
      { body: 0x7a766d, wing: 0x58554f },
      { body: 0x9b968a, wing: 0x6e6a61 },
    ];
    for (let i = 0; i < maxBirds; i++) {
      const g = new THREE.Group();
      const pal = plumage[i % plumage.length];
      const bodyMat = new THREE.MeshStandardMaterial({ color: pal.body, roughness: 0.88, metalness: 0.02 });
      const wingMat = new THREE.MeshStandardMaterial({ color: pal.wing, roughness: 0.90, metalness: 0.02, side: THREE.DoubleSide });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const tail = new THREE.Mesh(tailGeo, wingMat);
      const wingL = new THREE.Mesh(wingGeo, wingMat);
      const wingR = new THREE.Mesh(wingGeo, wingMat);
      wingR.scale.x = -1;
      g.add(body, tail, wingL, wingR);
      g.visible = false;
      scene.add(g);
      // 每只林鸟配贴地柔影，瞬间锚定空间高度与真实立体感
      const shadow = new THREE.Mesh(
        shadowGeo,
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.34, depthWrite: false }),
      );
      shadow.renderOrder = 3;
      shadow.visible = false;
      scene.add(shadow);
      this.birds.push({ g, shadow, wingL, wingR, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, turn: 0, phase: i * 1.37, size: 0.9 + (i % 3) * 0.12 });
    }
    this.cursor = 0;
  }

  flush(x, y, z, count = 6, heading = null) {
    // 惊飞鸟群结伴朝同一大方向斜弧掠飞（而非 360° 烟花炸开），呈现真实生态集群感
    const baseAng = heading ?? (Math.random() * Math.PI * 2);
    const flockTurn = (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.22);
    for (let i = 0; i < count; i++) {
      const b = this.birds[this.cursor];
      this.cursor = (this.cursor + 1) % this.birds.length;
      const spread = (Math.random() - 0.5) * 0.62;
      const ang = baseAng + spread;
      const spd = 2.4 + Math.random() * 1.1;
      const offsetR = 0.4 + Math.random() * 1.5;
      const offsetA = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
      b.g.position.set(x + Math.cos(offsetA) * offsetR, y + 0.65 + Math.random() * 1.15, z + Math.sin(offsetA) * offsetR);
      b.vx = Math.cos(ang) * spd;
      b.vz = Math.sin(ang) * spd;
      b.vy = 1.15 + Math.random() * 0.75;
      b.turn = flockTurn + (Math.random() - 0.5) * 0.18;
      b.maxLife = 4.6 + Math.random() * 1.8;
      b.life = b.maxLife;
      b.g.visible = true;
      b.shadow.visible = true;
    }
  }

  update(dt, animTime, surfaceY = null) {
    if (!(dt > 0)) return;
    for (const b of this.birds) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) { b.g.visible = false; b.shadow.visible = false; continue; }
      const cos = Math.cos(b.turn * dt), sin = Math.sin(b.turn * dt);
      const nvx = b.vx * cos - b.vz * sin;
      const nvz = b.vx * sin + b.vz * cos;
      b.vx = nvx; b.vz = nvz;
      b.vy = Math.max(0.14, b.vy * Math.pow(0.58, dt));
      b.g.position.x += b.vx * dt;
      b.g.position.y += b.vy * dt;
      b.g.position.z += b.vz * dt;
      b.g.rotation.order = 'YXZ';
      b.g.rotation.y = Math.atan2(b.vx, b.vz);
      b.g.rotation.x = -Math.atan2(b.vy, Math.hypot(b.vx, b.vz)) * 0.45;
      b.g.rotation.z = -b.turn * 0.62;
      // 自然拍翼—展翅滑翔节律
      const glideEnv = 0.5 + 0.5 * Math.sin(animTime * 2.3 + b.phase);
      const flap = glideEnv > 0.35 ? Math.sin(animTime * 20 + b.phase) * 0.58 : 0.12;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
      const fade = Math.min(1, b.life / 1.0);
      b.g.scale.setScalar(b.size * (0.72 + 0.28 * fade));
      // 同步贴合地表或水面的柔和飞影（高度越高影子越淡略散，完全锚定立体纵深）
      const sy = surfaceY ? surfaceY(b.g.position.x, b.g.position.z) : 0;
      const alt = Math.max(0.1, b.g.position.y - sy);
      b.shadow.position.set(b.g.position.x - alt * 0.32, sy + 0.035, b.g.position.z - alt * 0.20);
      b.shadow.rotation.y = b.g.rotation.y;
      b.shadow.scale.setScalar(0.75 + alt * 0.20);
      b.shadow.material.opacity = Math.max(0, 0.28 * fade / (1 + alt * 0.38));
    }
  }

  reset() {
    for (const b of this.birds) { b.life = 0; b.g.visible = false; b.shadow.visible = false; }
  }

  dispose() {
    for (const b of this.birds) {
      this.scene?.remove?.(b.g);
      this.scene?.remove?.(b.shadow);
      const mats = new Set();
      b.g.traverse?.(n => { if (n.material) mats.add(n.material); });
      for (const m of mats) m?.dispose?.();
      b.shadow?.material?.dispose?.();
    }
    this.birds = [];
    for (const geo of this._sharedGeos || []) geo?.dispose?.();
    this._sharedGeos = [];
    this._shadowTex?.dispose?.();
    this._shadowTex = null;
  }
}

// ================== 5. 3D 抛射黄铜弹壳池（GPU InstancedMesh：48 槽共用 1 次 Draw Call + 1 共享材质） ==================

const _casingColor = new THREE.Color();

export class ShellCasingSystem {
  constructor(scene, maxCasings = 48) {
    this.scene = scene;
    this.pool = [];
    this.geo = new THREE.CylinderGeometry(0.022, 0.026, 0.13, 6);
    this.geo.rotateZ(Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.88, roughness: 0.24, emissive: 0x6b3a08, emissiveIntensity: 0.45,
    });
    this.inst = new THREE.InstancedMesh(this.geo, this.mat, maxCasings);
    this.inst.count = 0;
    this.inst.visible = false;
    this.inst.frustumCulled = false;
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.inst);
    for (let i = 0; i < maxCasings; i++) {
      const m = new THREE.Object3D();
      m.visible = false;
      m.material = { opacity: 1 };
      this.pool.push({ m, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, groundY: 0, bounced: false, spinX: 0, spinZ: 0 });
    }
    this.cursor = 0;
    this._disposed = false;
  }

  _sync() {
    if (this._disposed || !this.inst) return;
    let n = 0;
    for (const c of this.pool) {
      if (!c.m.visible || c.life <= 0) continue;
      c.m.updateMatrix();
      this.inst.setMatrixAt(n, c.m.matrix);
      const fade = c.life < 0.7 ? Math.max(0.15, c.life / 0.7) : 1;
      _casingColor.setRGB(0.95 * fade, 0.79 * fade, 0.32 * fade);
      this.inst.setColorAt(n, _casingColor);
      n++;
    }
    this.inst.count = n;
    this.inst.visible = n > 0;
    if (n > 0) {
      this.inst.instanceMatrix.needsUpdate = true;
      if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;
    }
  }

  eject(x, y, z, dir, scale = 1) {
    const c = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    // 向炮塔右侧上方甩出
    const sideAng = dir + Math.PI * 0.5 + (Math.random() - 0.5) * 0.45;
    const spd = 1.45 + Math.random() * 0.95;
    c.m.position.set(x, y + 0.58, z);
    c.baseScale = scale;
    c.m.scale.setScalar(scale);
    c.groundY = y + 0.03;
    c.vx = Math.cos(sideAng) * spd;
    c.vz = Math.sin(sideAng) * spd;
    c.vy = 1.95 + Math.random() * 0.9;
    c.spinX = 12 + Math.random() * 10;
    c.spinZ = 9 + Math.random() * 10;
    c.bounced = false;
    c.maxLife = 2.6 + Math.random() * 0.8;
    c.life = c.maxLife;
    c.m.material.opacity = 1;
    c.m.visible = true;
    this._sync();
  }

  update(dt) {
    if (!(dt > 0)) return;
    let dirty = false;
    for (const c of this.pool) {
      if (c.life <= 0) continue;
      dirty = true;
      c.life -= dt;
      if (c.life <= 0) { c.m.visible = false; continue; }
      if (c.m.position.y > c.groundY || c.vy > 0) {
        c.vy -= 9.8 * dt;
        c.m.position.x += c.vx * dt;
        c.m.position.y += c.vy * dt;
        c.m.position.z += c.vz * dt;
        c.m.rotation.x += c.spinX * dt;
        c.m.rotation.z += c.spinZ * dt;
        if (c.m.position.y <= c.groundY) {
          c.m.position.y = c.groundY;
          if (!c.bounced) {
            c.bounced = true;
            c.vy = Math.abs(c.vy) * 0.34;
            c.vx *= 0.42; c.vz *= 0.42;
            c.spinX *= 0.35; c.spinZ *= 0.35;
          } else {
            c.vy = 0; c.vx = 0; c.vz = 0;
          }
        }
      }
      if (c.life < 0.7) {
        c.m.material.opacity = Math.max(0, c.life / 0.7);
        c.m.scale.setScalar((c.baseScale || 1) * Math.max(0.15, c.m.material.opacity));
      }
    }
    if (dirty) this._sync();
  }

  reset() {
    for (const c of this.pool) { c.life = 0; c.m.visible = false; }
    if (this.inst) { this.inst.count = 0; this.inst.visible = false; }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.reset();
    this.scene?.remove?.(this.inst);
    this.inst?.dispose?.();
    this.geo?.dispose?.();
    this.mat?.dispose?.();
    this.inst = null;
    this.geo = null;
    this.mat = null;
  }
}

// ================== 6. 极柔水面微涟漪波纹池（普通透明柔和单波纹，零荧光雷达靶环感） ==================

function makeSoftRippleTexture() {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const cx = S / 2;
  // 仅一条极细羽化水波微纹，带轻微迎光月牙高光（不堆双环雷达圈、不用荧光加法混合）
  const g = c.createRadialGradient(cx, cx, 42, cx, cx, 56);
  g.addColorStop(0, 'rgba(190,224,236,0)');
  g.addColorStop(0.45, 'rgba(218,240,248,0.28)');
  g.addColorStop(0.55, 'rgba(232,246,252,0.34)');
  g.addColorStop(1, 'rgba(180,214,228,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(cx, cx, 56, 0, Math.PI * 2); c.fill();
  c.save();
  c.strokeStyle = 'rgba(245,252,255,0.26)';
  c.lineWidth = 1.6;
  c.beginPath(); c.arc(cx, cx, 49, -Math.PI * 0.72, -Math.PI * 0.14); c.stroke();
  c.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  return tex;
}

export class WaterRippleSystem {
  constructor(scene, maxRipples = 40) {
    this.scene = scene;
    this.pool = [];
    this.tex = makeSoftRippleTexture();
    this.geo = new THREE.PlaneGeometry(1.75, 1.75);
    this.geo.rotateX(-Math.PI / 2);
    this.alphaArr = new Float32Array(maxRipples);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aAlpha', this.alphaAttr);
    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex, color: 0xcfe6f0, transparent: true, opacity: 1,
      depthWrite: false,
    });
    applyInstanceAlphaHook(this.mat);
    this.inst = new THREE.InstancedMesh(this.geo, this.mat, maxRipples);
    this.inst.renderOrder = 3;
    this.inst.count = 0;
    this.inst.visible = false;
    this.inst.frustumCulled = false;
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.inst);
    for (let i = 0; i < maxRipples; i++) {
      const m = new THREE.Object3D();
      m.visible = false;
      m.material = { opacity: 0.24 };
      this.pool.push({ m, life: 0, maxLife: 1, r0: 0.24, r1: 1.25, baseO: 0.28 });
    }
    this.cursor = 0;
    this._disposed = false;
  }

  _sync() {
    if (this._disposed || !this.inst) return;
    let n = 0;
    for (const r of this.pool) {
      if (!r.m.visible || r.life <= 0) continue;
      r.m.updateMatrix();
      this.inst.setMatrixAt(n, r.m.matrix);
      this.alphaArr[n] = Math.max(0, Math.min(1, r.m.material.opacity || 0));
      n++;
    }
    this.inst.count = n;
    this.inst.visible = n > 0;
    if (n > 0) {
      this.inst.instanceMatrix.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
  }

  spawn(x, z, r0 = 0.24, r1 = 1.25, life = 1.55, opacity = 0.28) {
    if (this._disposed) return;
    const r = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    r.m.position.set(x, -0.195, z);
    r.m.rotation.y = Math.random() * Math.PI * 2;
    r.r0 = r0; r.r1 = r1; r.maxLife = life; r.life = life; r.baseO = Math.min(0.32, opacity);
    r.m.scale.setScalar(r0);
    r.m.material.opacity = r.baseO;
    r.m.visible = true;
    this._sync();
  }

  update(dt) {
    if (this._disposed || !(dt > 0)) return;
    let dirty = false;
    for (const r of this.pool) {
      if (r.life <= 0) continue;
      dirty = true;
      r.life -= dt;
      if (r.life <= 0) { r.m.visible = false; continue; }
      const p = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - p, 1.55); // 水波先快后缓自然扩散
      r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * ease);
      r.m.material.opacity = r.baseO * Math.sin(Math.min(1, p * 3.5) * Math.PI * 0.5) * (1 - p) * (1 - p);
    }
    if (dirty) this._sync();
  }

  reset() {
    for (const r of this.pool) { r.life = 0; r.m.visible = false; }
    if (this.inst) { this.inst.count = 0; this.inst.visible = false; }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.reset();
    this.scene?.remove?.(this.inst);
    this.inst?.dispose?.();
    this.geo?.dispose?.();
    this.mat?.dispose?.();
    this.tex?.dispose?.();
    this.inst = null;
    this.geo = null;
    this.mat = null;
    this.tex = null;
  }
}
