// Red Alert L4 3D Combat Impact VFX, Cook-off Jets, 3D Debris Physics, EMP Domes, Material Hit Feedback & Promotion Pillars
// Acyclic leaf module imported & re-exported by weaponVfx.js.

import * as THREE from '../../vendor/three.module.min.js';
import { mergeGeometries } from '../../vendor/three-addons/BufferGeometryUtils.js';

const _unitCylCache = new Map();
let _ricochetNeedleGeo = null;
let _critRingGeo = null;
let _critStarGeo = null;
let _critBladeLongGeo = null;
let _critBladeShortGeo = null;
let _compArcGeo = null;
let _compRimGeo = null;
let _concreteChunkGeo = null;
let _eliteHaloTex = null;
const _debrisColor = new THREE.Color();

function getSharedCritStarGeo() {
  if (_critStarGeo) return _critStarGeo;
  const parts = [];
  for (const rotZ of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
    const g = new THREE.ConeGeometry(0.06, rotZ === 0 || rotZ === Math.PI / 2 ? 1.25 : 0.85, 4);
    g.rotateZ(rotZ);
    parts.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }
  _critStarGeo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  _critStarGeo.userData.shared = true;
  return _critStarGeo;
}

export function getSharedUnitCylinder(segs = 6) {
  let g = _unitCylCache.get(segs);
  if (!g) {
    g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, true);
    g.userData.shared = true;
    _unitCylCache.set(segs, g);
  }
  return g;
}

export function makeSharedBeamCyl(renderer, p1, p2, radius, segs, mat, baseO) {
  const m = new THREE.Mesh(getSharedUnitCylinder(segs), mat);
  m.scale.set(radius, 1, radius);
  m.userData.baseO = baseO;
  renderer.stretchBetween(m, p1, p2);
  return m;
}

// 坦克弹药架殉爆高压火柱喷射（炮塔飞天瞬间从车体喷出炽白-赤橙垂直高压焰柱！）
export function spawnCookoffJet(particles, x, z, baseY = null) {
  if (!particles) return;
  const gy = baseY ?? (particles.groundY ? particles.groundY(x, z) : 0);
  for (let i = 0; i < 16; i++) {
    particles.spawn({
      x: x + (Math.random() - 0.5) * 0.22, y: gy + 0.32 + i * 0.10, z: z + (Math.random() - 0.5) * 0.22,
      vx: (Math.random() - 0.5) * 0.7, vy: 4.5 + Math.random() * 4.2, vz: (Math.random() - 0.5) * 0.7,
      life: 0.32 + Math.random() * 0.26, size: 0.28 + Math.random() * 0.16, sizeEnd: 0.72,
      col0: 0xfff8d0, col1: 0xff480a, alpha: 0.96, grav: -1.8, drag: 0.8,
    });
  }
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    particles.spawn({
      layer: 'spark', x, y: gy + 0.4, z,
      vx: Math.cos(a) * (1.2 + Math.random() * 2.2), vy: 5.5 + Math.random() * 4.5, vz: Math.sin(a) * (1.2 + Math.random() * 2.2),
      life: 0.55 + Math.random() * 0.35, size: 0.18, sizeEnd: 0.03,
      col0: 0xffffff, col1: 0xff6a14, alpha: 1, grav: -10.5, bounce: true,
    });
  }
}

// ================= 6. 3D 物理反弹焦黑钢片与建筑碎石系统（GPU InstancedMesh：64 槽仅占 ≤3 次 Draw Call） =================
export class DebrisSystem {
  constructor(scene, count = 64) {
    this.scene = scene;
    this.items = [];
    this.cursor = 0;
    this.groundAt = null;
    this._disposed = false;
    // 锐利细长焦黑金属装甲薄片与碎石（3 种几何体各自 1 个 InstancedMesh，彻底消除 64 材质/41 Draw Calls）
    const geos = [
      new THREE.BoxGeometry(0.16, 0.022, 0.085),
      new THREE.BoxGeometry(0.11, 0.032, 0.065),
      new THREE.DodecahedronGeometry(0.055, 0),
    ];
    this.geos = geos;
    this.batchMats = [];
    this.batches = [];
    for (let gi = 0; gi < geos.length; gi++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.80, metalness: 0.54,
        emissive: 0x3a1004, emissiveIntensity: 0.18,
      });
      const inst = new THREE.InstancedMesh(geos[gi], mat, Math.ceil(count / geos.length) + 2);
      inst.castShadow = true;
      inst.count = 0;
      inst.visible = false;
      inst.frustumCulled = false;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(inst);
      this.batchMats.push(mat);
      this.batches.push(inst);
    }
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Object3D();
      mesh.visible = false;
      const mat = { opacity: 1, emissiveIntensity: 0 };
      this.items.push({
        mesh, mat, batchIdx: i % geos.length, baseTone: i % 3 === 0 ? 0.18 : 0.10, active: false,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0,
        life: 0, max: 1, hot: 0, bounced: false, smokeT: 0,
      });
    }
  }

  _sync() {
    const counts = [0, 0, 0];
    for (const it of this.items) {
      if (!it.active || !it.mesh.visible) continue;
      const bi = it.batchIdx;
      const inst = this.batches[bi];
      const slot = counts[bi]++;
      it.mesh.updateMatrix();
      inst.setMatrixAt(slot, it.mesh.matrix);
      const glow = Math.min(1, it.mat.emissiveIntensity || 0);
      const fade = Math.min(1, it.mat.opacity || 1);
      const base = it.baseTone * fade;
      _debrisColor.setRGB(base + glow * 0.78, base + glow * 0.22, base + glow * 0.05);
      inst.setColorAt(slot, _debrisColor);
    }
    for (let bi = 0; bi < this.batches.length; bi++) {
      const inst = this.batches[bi];
      inst.count = counts[bi];
      inst.visible = counts[bi] > 0;
      if (counts[bi] > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    }
  }

  setTerrainHeightFn(fn) {
    this.groundAt = typeof fn === 'function' ? fn : null;
  }

  burst(x, y, z, count = 6, power = 1, hot = true) {
    if (this._disposed || !this.items.length) return;
    for (let i = 0; i < count; i++) {
      const it = this.items[this.cursor++ % this.items.length];
      const a = Math.random() * Math.PI * 2;
      const sp = (2.2 + Math.random() * 4.4) * power;
      it.active = true;
      it.bounced = false;
      it.smokeT = 0.04;
      it.vx = Math.cos(a) * sp;
      it.vy = (3.4 + Math.random() * 4.6) * power;
      it.vz = Math.sin(a) * sp;
      it.rx = (Math.random() - 0.5) * 16;
      it.ry = (Math.random() - 0.5) * 16;
      it.rz = (Math.random() - 0.5) * 16;
      it.life = it.max = 1.15 + Math.random() * 0.85;
      // 克制余烬发红：仅少数弹片微弱余红，其余呈真实焦黑钢片
      it.hot = hot && i % 3 === 0 ? 0.52 : 0.05;
      it.mesh.position.set(x + (Math.random() - 0.5) * 0.35, y, z + (Math.random() - 0.5) * 0.35);
      it.baseScale = (0.65 + Math.random() * 0.65) * Math.min(1.2, power);
      it.mesh.scale.setScalar(it.baseScale);
      it.mat.opacity = 1;
      it.mat.emissiveIntensity = it.hot;
      it.mesh.visible = true;
    }
    this._sync();
  }

  update(dt, particles) {
    if (dt <= 0) return;
    let dirty = false;
    for (const it of this.items) {
      if (!it.active) continue;
      dirty = true;
      it.life -= dt;
      if (it.life <= 0) {
        it.active = false;
        it.mesh.visible = false;
        continue;
      }
      it.vy -= 13.5 * dt;
      it.mesh.position.x += it.vx * dt;
      it.mesh.position.y += it.vy * dt;
      it.mesh.position.z += it.vz * dt;
      // 炽热弹片腾空拉出细黑烟丝
      if (particles && it.hot > 0.3 && it.mesh.position.y > 0.35 && (it.smokeT -= dt) <= 0) {
        it.smokeT = 0.08;
        particles.spawn({
          layer: 'smoke', x: it.mesh.position.x, y: it.mesh.position.y, z: it.mesh.position.z,
          vy: 0.25, life: 0.42, size: 0.10, sizeEnd: 0.32, col0: 0x3a3430, col1: 0x161412, alpha: 0.34, drag: 1.5,
        });
      }
      const floorY = (this.groundAt ? Math.max(0, this.groundAt(it.mesh.position.x, it.mesh.position.z) || 0) : 0) + 0.06;
      if (it.mesh.position.y <= floorY) {
        it.mesh.position.y = floorY;
        if (Math.abs(it.vy) > 1.1) {
          it.vy = -it.vy * 0.36;
          it.vx *= 0.62;
          it.vz *= 0.62;
          it.rx *= 0.55; it.rz *= 0.55;
          if (!it.bounced && particles) {
            it.bounced = true;
            particles.spawn({
              layer: 'smoke', x: it.mesh.position.x, y: floorY + 0.04, z: it.mesh.position.z,
              vy: 0.35, life: 0.42, size: 0.14, sizeEnd: 0.42, col0: 0x6a6256, col1: 0x322e28, alpha: 0.28, drag: 2.2,
            });
          }
        } else {
          it.vy = 0; it.vx *= 0.82; it.vz *= 0.82;
          it.rx *= 0.7; it.ry *= 0.7; it.rz *= 0.7;
        }
      }
      it.mesh.rotation.x += it.rx * dt;
      it.mesh.rotation.y += it.ry * dt;
      it.mesh.rotation.z += it.rz * dt;
      const k = it.life / it.max;
      it.mat.emissiveIntensity = it.hot * k * k;
      it.mat.opacity = Math.min(1, k * 3.2);
      if (it.mat.opacity < 1) it.mesh.scale.setScalar((it.baseScale || 1) * Math.max(0.15, it.mat.opacity));
    }
    if (dirty) this._sync();
  }

  reset() {
    for (const it of this.items) {
      it.active = false;
      it.mesh.visible = false;
    }
    for (const inst of this.batches) {
      inst.count = 0;
      inst.visible = false;
    }
    this.cursor = 0;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.reset();
    for (const inst of this.batches) {
      this.scene?.remove?.(inst);
      inst.dispose?.();
    }
    for (const mat of this.batchMats) mat.dispose?.();
    for (const geo of this.geos) geo.dispose?.();
    this.batches.length = 0;
    this.batchMats.length = 0;
    this.geos.length = 0;
    this.items.length = 0;
  }
}

// ================= 7. 空中马赫电磁激波环 & EMP 贴地辐射电弧 =================
export function createMachRingPool(scene, count = 28) {
  const geo = new THREE.TorusGeometry(0.26, 0.024, 6, 18);
  const pool = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x52f2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 8;
    scene.add(mesh);
    pool.push({ mesh, mat, ttl: 0, max: 0.28 });
  }
  return { pool, geo, cursor: 0 };
}

let _empDomeMatPool = null;
let _empDomeCursor = 0;
let _empDomeGeo = null;

function acquireEmpDomeMat() {
  if (!_empDomeMatPool) {
    _empDomeMatPool = Array.from({ length: 4 }, () => {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uAlpha: { value: 0.9 }, uPhase: { value: 0 } },
        vertexShader: /* glsl */`
          varying vec3 vNormal; varying vec3 vView; varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vView = -mv.xyz;
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */`
          uniform float uAlpha; uniform float uPhase;
          varying vec3 vNormal; varying vec3 vView; varying vec2 vUv;
          void main() {
            float ndv = abs(dot(normalize(vNormal), normalize(vView)));
            float fresnel = pow(1.0 - ndv, 2.2);
            float scan = pow(0.5 + 0.5 * sin(vUv.y * 46.0 - uPhase * 12.0), 4.0) * 0.45;
            float grid = pow(0.5 + 0.5 * sin(vUv.x * 75.0) * sin(vUv.y * 38.0), 6.0) * 0.35;
            float glow = clamp(fresnel * 1.15 + scan * (0.35 + fresnel) + grid * fresnel, 0.0, 1.0);
            vec3 col = mix(vec3(0.18, 0.78, 1.0), vec3(0.86, 0.99, 1.0), fresnel * 0.75 + scan * 0.4);
            gl_FragColor = vec4(col * 1.25, glow * uAlpha * 0.82);
          }
        `,
      });
      m.userData.shared = true;
      return m;
    });
  }
  const mat = _empDomeMatPool[_empDomeCursor++ % _empDomeMatPool.length];
  mat.uniforms.uAlpha.value = 0.9;
  mat.uniforms.uPhase.value = 0;
  return mat;
}

export function buildEmpDomeAndTendrils(renderer, x, y, r) {
  const g = new THREE.Group();
  const domeMat = acquireEmpDomeMat();
  if (!_empDomeGeo) {
    _empDomeGeo = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
    _empDomeGeo.userData.shared = true;
  }
  const dome = new THREE.Mesh(
    _empDomeGeo,
    domeMat,
  );
  dome.userData.baseO = 0.92;
  dome.userData.isDome = true;
  dome.userData.domeMat = domeMat;
  g.add(dome);
  // 6 条沿地面向外闪电爬行的 3D 电磁触须
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  const auraMat = new THREE.MeshBasicMaterial({ color: 0x45dcff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const baseA = (i / 6) * Math.PI * 2 + Math.random() * 0.35;
    let prev = new THREE.Vector3(0, 0.25, 0);
    for (let s = 1; s <= 4; s++) {
      const rad = (s / 4) * r * 0.92;
      const a = baseA + (Math.random() - 0.5) * 0.35;
      const next = new THREE.Vector3(Math.cos(a) * rad, 0.16 + Math.random() * 0.22, Math.sin(a) * rad);
      const c = makeSharedBeamCyl(renderer, prev, next, 0.022, 5, coreMat, 0.92);
      const au = makeSharedBeamCyl(renderer, prev, next, 0.068, 5, auraMat, 0.55);
      g.add(c, au);
      prev = next;
    }
  }
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(x, y)) : 0;
  g.position.set(x, gy + 0.05, y);
  g.traverse(o => { o.renderOrder = 8; });
  return g;
}

// ================= 8. PR #12 分材质+分克制受击反馈、晋升金光柱与 Lv3 王牌贴地光环 =================
export function triggerMaterialHit(renderer, f) {
  const parts = renderer.particles;
  if (!parts) return;
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(f.x, f.y)) : (parts?.groundY?.(f.x, f.y) ?? 0);
  const alt = (f.alt != null && f.alt > 0.8) ? f.alt : (gy + (f.alt ?? 0.42));
  const dir = f.dir ?? 0;

  // 1) 重甲跳弹 / 刮痧反馈（mult <= 0.5，如突击步枪打坦克）：斜向锐利金属跳弹火星（Ricochet！）
  if ((f.mult ?? 1) <= 0.5 && f.armor === 'heavy') {
    const back = dir + Math.PI;
    for (let i = 0; i < 8; i++) {
      const a = back + (i % 2 ? 1 : -1) * (0.45 + Math.random() * 0.62);
      const sp = 4.6 + Math.random() * 4.2;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * sp, vy: 2.2 + Math.random() * 2.8, vz: Math.sin(a) * sp,
        life: 0.24 + Math.random() * 0.14, size: 0.19, sizeEnd: 0.03,
        col0: 0xffffff, col1: 0xffd250, alpha: 0.98, grav: -11.5, bounce: true,
      });
    }
  }

  // 2) 建筑混凝土受击：厚重灰白混凝土粉尘 + 崩飞水泥石屑（区别于载具金属火花！）
  if (f.armor === 'building') {
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      parts.spawn({
        layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.55, y: alt + Math.random() * 0.2, z: f.y + (Math.random() - 0.5) * 0.55,
        vx: Math.cos(a) * (1.2 + Math.random() * 1.1), vy: 0.9 + Math.random() * 1.2, vz: Math.sin(a) * (1.2 + Math.random() * 1.1),
        life: 0.72 + Math.random() * 0.35, size: 0.42, sizeEnd: 1.18,
        col0: 0xd0cbc0, col1: 0x6c6860, alpha: 0.58, drag: 1.4,
      });
    }
    renderer.debris?.burst(f.x, alt, f.y, 4, 0.65, false);
  }

  // 3) 复合装甲科技生效：重甲表面闪烁蓝银反应甲偏导微光（跳弹时同样显现！）
  if (f.comp) {
    parts.spawn({ layer: 'spark', x: f.x, y: alt + 0.08, z: f.y, life: 0.18, size: 0.82, sizeEnd: 0.16, col0: 0xffffff, col1: 0x52d6ff, alpha: 0.94 });
    for (let i = 0; i < 6; i++) {
      const a = dir + Math.PI + (Math.random() - 0.5) * 1.7;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * (3.2 + Math.random() * 1.8), vy: 1.8 + Math.random() * 1.6, vz: Math.sin(a) * (3.2 + Math.random() * 1.8),
        life: 0.24, size: 0.16, sizeEnd: 0.03, col0: 0xe6f9ff, col1: 0x2c9eff, alpha: 0.98, grav: -8.5,
      });
    }
  }

  // 4) 克制破甲 / Lv3 精英暴击（mult >= 1.2 或 vet >= 2）：白金破甲星爆 + 穿透微环！
  if ((f.mult ?? 1) >= 1.2 || (f.vet || 0) >= 2) {
    parts.spawn({ layer: 'spark', x: f.x, y: alt + 0.05, z: f.y, life: 0.20, size: 1.15, sizeEnd: 0.2, col0: 0xffffff, col1: 0xffd24a, alpha: 1 });
    parts.ring(f.x, f.y, 0.14, 1.15, 0xffe066, 0.26);
    for (let i = 0; i < 8; i++) {
      const a = dir + (Math.random() - 0.5) * 1.2;
      const sp = 3.5 + Math.random() * 3.6;
      parts.spawn({
        layer: 'spark', x: f.x, y: alt, z: f.y,
        vx: Math.cos(a) * sp, vy: 1.8 + Math.random() * 2.6, vz: Math.sin(a) * sp,
        life: 0.30, size: 0.19, sizeEnd: 0.03, col0: 0xffffff, col1: 0xff9a24, alpha: 1, grav: -9.5, bounce: true,
      });
    }
  }
}

export function buildMaterialHitMesh(renderer, f) {
  const isRicochet = (f.mult ?? 1) <= 0.5 && f.armor === 'heavy';
  const isBuilding = f.armor === 'building';
  const isCrit = (f.mult ?? 1) >= 1.2 || (f.vet || 0) >= 2;
  const isComp = !!f.comp;
  if (!isRicochet && !isBuilding && !isCrit && !isComp) return null;

  const g = new THREE.Group();
  const dir = f.dir ?? 0;
  const gy = renderer?.terrainField ? Math.max(0, renderer.terrainField.heightAt(f.x, f.y)) : 0;
  const alt = (f.alt != null && f.alt > 0.8) ? f.alt : (gy + (f.alt ?? 0.45));
  g.position.set(f.x, alt, f.y);

  // 1) 重甲跳弹：3 条锐利 3D 擦弹光针沿钝角掠射反弹（V201: 零游离原型材质泄漏）
  if (isRicochet) {
    if (!_ricochetNeedleGeo) {
      _ricochetNeedleGeo = new THREE.CylinderGeometry(0.012, 0.036, 1, 5, 1, true);
      _ricochetNeedleGeo.userData.shared = true;
    }
    const back = dir + Math.PI;
    const needleMat = new THREE.MeshBasicMaterial({ color: 0xffdf78, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const [sign, len, lift] of [[1, 1.05, 0.42], [-1, 0.88, 0.32], [0.55, 0.72, 0.56]]) {
      const a = back + sign * 0.82;
      const p0 = new THREE.Vector3(0, 0, 0);
      const p1 = new THREE.Vector3(Math.cos(a) * len, lift, Math.sin(a) * len);
      const needle = new THREE.Mesh(_ricochetNeedleGeo, needleMat);
      needle.userData.baseO = 0.95;
      renderer.stretchBetween(needle, p0, p1);
      g.add(needle);
    }
  }

  // 2) 复合装甲偏导：迎弹方向的弧形钢蓝反应甲能量偏导盾片（共享几何体零重复分配）
  if (isComp) {
    if (!_compArcGeo) {
      _compArcGeo = new THREE.SphereGeometry(0.72, 16, 10, -0.85, 1.7, 0.55, 1.25);
      _compArcGeo.userData.shared = true;
    }
    if (!_compRimGeo) {
      _compRimGeo = new THREE.TorusGeometry(0.56, 0.028, 6, 18, Math.PI * 0.9);
      _compRimGeo.userData.shared = true;
    }
    const arc = new THREE.Mesh(
      _compArcGeo,
      new THREE.MeshBasicMaterial({ color: 0x45ccff, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    arc.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    arc.userData.baseO = 0.58;
    const rim = new THREE.Mesh(
      _compRimGeo,
      new THREE.MeshBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    rim.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    rim.rotation.z = -Math.PI * 0.45;
    rim.userData.baseO = 0.88;
    g.add(arc, rim);
  }

  // 3) 建筑混凝土受击：崩飞的浅灰白棱角混凝土石块（共享几何体 + 共享材质）
  if (isBuilding) {
    if (!_concreteChunkGeo) {
      _concreteChunkGeo = new THREE.DodecahedronGeometry(0.13, 0);
      _concreteChunkGeo.userData.shared = true;
    }
    const chunkMat = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.92, metalness: 0.04, transparent: true, opacity: 0.96 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const rr = 0.35 + (i % 3) * 0.24;
      const chunk = new THREE.Mesh(_concreteChunkGeo, chunkMat);
      chunk.scale.setScalar(0.85 + (i % 2) * 0.35);
      chunk.position.set(Math.cos(a) * rr, 0.14 + (i % 3) * 0.18, Math.sin(a) * rr);
      chunk.rotation.set(i * 1.1, i * 0.7, i * 0.4);
      chunk.userData.baseO = 0.96;
      chunk.userData.vel = new THREE.Vector3(Math.cos(a) * 1.6, 1.2 + (i % 2) * 0.7, Math.sin(a) * 1.6);
      g.add(chunk);
    }
  }

  // 4) 克制破甲 / Lv3 暴击：白金四向星芒穿甲十字 + 倾斜高压冲击微环（全部共享几何体零分配；大团战自动合批为单星芒网格）
  if (isCrit) {
    if (!_critRingGeo) {
      _critRingGeo = new THREE.TorusGeometry(0.52, 0.036, 8, 22);
      _critRingGeo.userData.shared = true;
    }
    const ring = new THREE.Mesh(
      _critRingGeo,
      new THREE.MeshBasicMaterial({ color: 0xffe478, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.rotation.y = -dir + Math.PI / 2;
    ring.userData.baseO = 0.92;
    ring.userData.expand = true;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    if ((renderer?.meshedFx?.size ?? 0) >= 14) {
      const star = new THREE.Mesh(getSharedCritStarGeo(), starMat);
      star.rotation.y = -dir;
      star.userData.baseO = 0.95;
      g.add(star, ring);
    } else {
      if (!_critBladeLongGeo) {
        _critBladeLongGeo = new THREE.ConeGeometry(0.06, 1.25, 4);
        _critBladeLongGeo.userData.shared = true;
      }
      if (!_critBladeShortGeo) {
        _critBladeShortGeo = new THREE.ConeGeometry(0.06, 0.85, 4);
        _critBladeShortGeo.userData.shared = true;
      }
      for (const rotZ of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
        const blade = new THREE.Mesh(rotZ === 0 || rotZ === Math.PI / 2 ? _critBladeLongGeo : _critBladeShortGeo, starMat);
        blade.rotation.z = rotZ;
        blade.rotation.y = -dir;
        blade.userData.baseO = 0.95;
        g.add(blade);
      }
      g.add(ring);
    }
  }

  g.traverse(o => { o.renderOrder = 9; });
  return g;
}

const _promoteVeilMatPool = [];
let _promoteVeilCursor = 0;
let _promoteGeos = null;

function _acquirePromoteVeilMat(isAce) {
  let mat = _promoteVeilMatPool[_promoteVeilCursor % 6];
  if (!mat) {
    mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0.32, 0.90, 1.0) },
        uAlpha: { value: 1.0 },
        uPhase: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uAlpha;
        uniform float uPhase;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float vFade = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.9);
          float ndv = abs(dot(normalize(vNormal), normalize(vView)));
          float edge = pow(1.0 - ndv, 1.65) * 0.85 + 0.18;
          float bands = 0.65 + 0.35 * sin(vUv.y * 28.0 - uPhase * 10.0);
          float stripes = 0.72 + 0.28 * cos(vUv.x * 50.265);
          vec3 c = mix(uColor, vec3(1.0, 0.98, 0.88), pow(1.0 - vUv.y, 3.0) * 0.55);
          gl_FragColor = vec4(c * 0.95, vFade * edge * bands * stripes * uAlpha * 0.44);
        }
      `,
    });
    mat.userData.shared = true;
    _promoteVeilMatPool.push(mat);
  }
  _promoteVeilCursor = (_promoteVeilCursor + 1) % 6;
  if (isAce) mat.uniforms.uColor.value.setRGB(1.0, 0.80, 0.24);
  else mat.uniforms.uColor.value.setRGB(0.32, 0.90, 1.0);
  mat.uniforms.uAlpha.value = 1.0;
  mat.uniforms.uPhase.value = 0.0;
  return mat;
}

function _getPromoteGeos() {
  if (!_promoteGeos) {
    const mk = g => { g.userData.shared = true; return g; };
    _promoteGeos = {
      veilVet: mk(new THREE.CylinderGeometry(0.38, 0.54, 2.5, 24, 1, true)),
      veilAce: mk(new THREE.CylinderGeometry(0.50, 0.72, 3.2, 24, 1, true)),
      ring1Vet: mk(new THREE.TorusGeometry(0.58, 0.024, 8, 28)),
      ring1Ace: mk(new THREE.TorusGeometry(0.74, 0.024, 8, 28)),
      ring2Vet: mk(new THREE.TorusGeometry(0.42, 0.018, 6, 24)),
      ring2Ace: mk(new THREE.TorusGeometry(0.54, 0.018, 6, 24)),
      starVet: mk(new THREE.OctahedronGeometry(0.16, 0)),
      starAce: mk(new THREE.OctahedronGeometry(0.22, 0)),
    };
  }
  return _promoteGeos;
}

export function buildPromotePillar(x, y, level = 1, baseY = 0) {
  const g = new THREE.Group();
  const isAce = level >= 2;
  const col = isAce ? 0xffd24a : 0x62eeff;
  // 精细渐隐能量光幕（复用 ShaderMaterial 池与共享几何，避免移动端团战升级触发 GLSL 编译卡顿）
  const veilMat = _acquirePromoteVeilMat(isAce);
  const geos = _getPromoteGeos();
  const h = isAce ? 3.2 : 2.5;
  const veil = new THREE.Mesh(isAce ? geos.veilAce : geos.veilVet, veilMat);
  veil.position.y = h * 0.5;
  veil.userData.veilMat = veilMat;

  const ring1 = new THREE.Mesh(
    isAce ? geos.ring1Ace : geos.ring1Vet,
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring1.rotation.x = Math.PI / 2;
  ring1.position.y = 0.28;
  ring1.userData.baseO = 0.86;
  ring1.userData.isRing = 1;

  const ring2 = new THREE.Mesh(
    isAce ? geos.ring2Ace : geos.ring2Vet,
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 0.65;
  ring2.userData.baseO = 0.72;
  ring2.userData.isRing = 2;

  const star = new THREE.Mesh(
    isAce ? geos.starAce : geos.starVet,
    new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  star.position.y = 1.45;
  star.userData.baseO = 0.94;
  star.userData.isStar = true;

  g.add(veil, ring1, ring2, star);
  g.position.set(x, baseY + 0.04, y);
  g.traverse(o => { o.renderOrder = 9; });
  return g;
}

export function getEliteHaloTexture() {
  if (_eliteHaloTex) return _eliteHaloTex;
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.translate(64, 64);
  // 外层柔光金环
  const g = c.createRadialGradient(0, 0, 34, 0, 0, 62);
  g.addColorStop(0, 'rgba(255,216,74,0)');
  g.addColorStop(0.55, 'rgba(255,196,52,0.22)');
  g.addColorStop(0.78, 'rgba(255,232,122,0.88)');
  g.addColorStop(0.90, 'rgba(255,172,38,0.45)');
  g.addColorStop(1, 'rgba(255,160,20,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, 62, 0, Math.PI * 2); c.fill();
  // 8 枚王牌战术刻度箭头
  c.fillStyle = 'rgba(255,248,200,0.95)';
  for (let i = 0; i < 8; i++) {
    c.save();
    c.rotate((i / 8) * Math.PI * 2);
    c.beginPath();
    c.moveTo(0, -58); c.lineTo(4.5, -49); c.lineTo(-4.5, -49);
    c.closePath(); c.fill();
    c.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  _eliteHaloTex = t;
  return t;
}

// Acquire a pooled explosion PointLight WITHOUT toggling `.visible` (toggling PointLight.visible mutates
// Three.js's `#define NUM_POINT_LIGHTS` shader macro and triggers hundreds of blocking Metal/GLSL recompiles).
export function triggerBoomLight(ren, x, y, z, { color = null, intensity = 20, distance = 16, ttl = 0.35 } = {}) {
  const pool = ren?.boomLights;
  if (!pool?.length) return null;
  let light = pool.find(l => !l.userData?.active);
  if (!light) {
    light = pool[0];
    for (let i = 1; i < pool.length; i++) {
      if ((pool[i].intensity || 0) < (light.intensity || 0)) light = pool[i];
    }
  }
  if (!light) return null;
  if (color != null && light.color?.setHex) light.color.setHex(color);
  light.position.set(x, y, z);
  light.intensity = intensity;
  light.distance = distance;
  light.userData ??= {};
  light.userData.active = true;
  light.userData.ttl = ttl;
  return light;
}
