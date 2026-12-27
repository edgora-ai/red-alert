// Red Alert L4 3D Combat Impact VFX, Cook-off Jets, 3D Debris Physics, EMP Domes, Material Hit Feedback & Promotion Pillars
// Acyclic leaf module imported & re-exported by weaponVfx.js.

import * as THREE from '../../vendor/three.module.min.js';

const _unitCylCache = new Map();
let _ricochetNeedleGeo = null;
let _eliteHaloTex = null;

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

// ================= 6. 3D 物理反弹焦黑钢片与建筑碎石系统（64 槽零分配复用池） =================
export class DebrisSystem {
  constructor(scene, count = 64) {
    this.scene = scene;
    this.items = [];
    this.cursor = 0;
    this.groundAt = null;
    // 锐利细长焦黑金属装甲薄片与碎石（彻底消除大块橙色塑料多面体观感）
    const geos = [
      new THREE.BoxGeometry(0.16, 0.022, 0.085),
      new THREE.BoxGeometry(0.11, 0.032, 0.065),
      new THREE.DodecahedronGeometry(0.055, 0),
    ];
    this.geos = geos;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0x262b32 : 0x16191e,
        roughness: 0.82, metalness: 0.58,
        emissive: 0xc8360a, emissiveIntensity: 0,
        transparent: true, opacity: 1,
      });
      const mesh = new THREE.Mesh(geos[i % geos.length], mat);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({
        mesh, mat, active: false,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0,
        life: 0, max: 1, hot: 0, bounced: false, smokeT: 0,
      });
    }
  }

  setTerrainHeightFn(fn) {
    this.groundAt = typeof fn === 'function' ? fn : null;
  }

  burst(x, y, z, count = 6, power = 1, hot = true) {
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
      it.mesh.scale.setScalar((0.65 + Math.random() * 0.65) * Math.min(1.2, power));
      it.mat.opacity = 1;
      it.mat.emissiveIntensity = it.hot;
      it.mesh.visible = true;
    }
  }

  update(dt, particles) {
    if (dt <= 0) return;
    for (const it of this.items) {
      if (!it.active) continue;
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
    }
  }

  reset() {
    for (const it of this.items) {
      it.active = false;
      it.mesh.visible = false;
    }
    this.cursor = 0;
  }

  dispose() {
    for (const it of this.items) {
      this.scene.remove(it.mesh);
      it.mat.dispose();
    }
    for (const geo of this.geos) geo.dispose();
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

export function buildEmpDomeAndTendrils(renderer, x, y, r) {
  const g = new THREE.Group();
  // 商业级 GLSL 菲涅尔电磁脉冲穹顶（中心通透、边缘炽亮青蓝电磁扫描波纹，彻底告别生硬三角线框！）
  const domeMat = new THREE.ShaderMaterial({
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
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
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

  // 2) 复合装甲偏导：迎弹方向的弧形钢蓝反应甲能量偏导盾片
  if (isComp) {
    const arc = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 16, 10, -0.85, 1.7, 0.55, 1.25),
      new THREE.MeshBasicMaterial({ color: 0x45ccff, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    arc.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    arc.userData.baseO = 0.58;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.028, 6, 18, Math.PI * 0.9),
      new THREE.MeshBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    rim.rotation.y = -(dir + Math.PI) + Math.PI / 2;
    rim.rotation.z = -Math.PI * 0.45;
    rim.userData.baseO = 0.88;
    g.add(arc, rim);
  }

  // 3) 建筑混凝土受击：崩飞的浅灰白棱角混凝土石块 + 扬尘冲击波（V201: 零游离原型材质泄漏）
  if (isBuilding) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const rr = 0.35 + (i % 3) * 0.24;
      const chunk = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.11 + (i % 2) * 0.06, 0),
        new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.92, metalness: 0.04, transparent: true, opacity: 0.96 }),
      );
      chunk.position.set(Math.cos(a) * rr, 0.14 + (i % 3) * 0.18, Math.sin(a) * rr);
      chunk.rotation.set(i * 1.1, i * 0.7, i * 0.4);
      chunk.userData.baseO = 0.96;
      chunk.userData.vel = new THREE.Vector3(Math.cos(a) * 1.6, 1.2 + (i % 2) * 0.7, Math.sin(a) * 1.6);
      g.add(chunk);
    }
  }

  // 4) 克制破甲 / Lv3 暴击：白金四向星芒穿甲十字 + 倾斜高压冲击微环
  if (isCrit) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.036, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xffe478, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.rotation.y = -dir + Math.PI / 2;
    ring.userData.baseO = 0.92;
    ring.userData.expand = true;
    for (const rotZ of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.06, rotZ === 0 || rotZ === Math.PI / 2 ? 1.25 : 0.85, 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      blade.rotation.z = rotZ;
      blade.rotation.y = -dir;
      blade.userData.baseO = 0.95;
      g.add(blade);
    }
    g.add(ring);
  }

  g.traverse(o => { o.renderOrder = 9; });
  return g;
}

export function buildPromotePillar(x, y, level = 1, baseY = 0) {
  const g = new THREE.Group();
  const isAce = level >= 2;
  const col = isAce ? 0xffd24a : 0x62eeff;
  const rgb = isAce ? new THREE.Color(1.0, 0.80, 0.24) : new THREE.Color(0.32, 0.90, 1.0);
  // 精细渐隐能量光幕（顶部/底部平滑消隐，带上升扫描能带，绝非刺眼实心黄柱）
  const veilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: rgb },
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
  const h = isAce ? 3.2 : 2.5;
  const veil = new THREE.Mesh(
    new THREE.CylinderGeometry(isAce ? 0.50 : 0.38, isAce ? 0.72 : 0.54, h, 24, 1, true),
    veilMat,
  );
  veil.position.y = h * 0.5;
  veil.userData.veilMat = veilMat;

  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(isAce ? 0.74 : 0.58, 0.024, 8, 28),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring1.rotation.x = Math.PI / 2;
  ring1.position.y = 0.28;
  ring1.userData.baseO = 0.86;
  ring1.userData.isRing = 1;

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(isAce ? 0.54 : 0.42, 0.018, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 0.65;
  ring2.userData.baseO = 0.72;
  ring2.userData.isRing = 2;

  const star = new THREE.Mesh(
    new THREE.OctahedronGeometry(isAce ? 0.22 : 0.16, 0),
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
