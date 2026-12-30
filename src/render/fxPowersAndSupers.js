// Red Alert L4 3D Superweapon & Air-Crash VFX Subsystem (delegates hero/support powers to fxHeroAndSupport.js)
// Modular VFX handler group operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T } from '../config.js';
import { handleHeroAndSupportFx } from './fxHeroAndSupport.js';
import { triggerBoomLight } from './combatImpactVfx.js';

export function handlePowerAndSuperFx(ren, w, f, a, frozen) {
  if (f.type === 'kirovCrash') {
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
      triggerBoomLight(ren, f.x, kGy + 2.4, f.y, { color: 0xff7824, intensity: 34, distance: 26, ttl: 0.58 });
      ren.addShake(0.88, f.x, f.y);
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
      ren.addShake(f.heavy ? 0.55 : 0.26, cx, cy);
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
      const gyAim = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      g.position.set(f.x, gyAim, f.y);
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
      triggerBoomLight(ren, f.x, 3.0, f.y, { color: 0x38e8ff, intensity: 40, distance: 34, ttl: 0.75 });
      ren.addShake(1.0, f.x, f.y);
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
      const gyIon = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      g.position.set(f.x, gyIon + 0.06, f.y);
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
      const gyNukeAim = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      g.position.set(f.x, gyNukeAim, f.y);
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
      triggerBoomLight(ren, f.x, 3.8, f.y, { color: 0x80ff66, intensity: 46, distance: 38, ttl: 1.05 });
      ren.addShake(1.0, f.x, f.y);
      ren.triggerShockwaveAt(f.x, 1.5, f.y, 1.35, 0.058);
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
      const gyNuke = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(f.x, f.y)) : 0;
      g.position.set(f.x, gyNuke + 0.08, f.y);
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
  } else {
    return handleHeroAndSupportFx(ren, w, f, a, frozen);
  }
  return true;
}
