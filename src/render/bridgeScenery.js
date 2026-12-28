// Red Alert L4 3D River Bridge Scenery, Destruction Collapse & Engineer Rebuild Animations
// Acyclic sibling module re-exported by worldScenery.js.

import * as THREE from '../../vendor/three.module.min.js';
import { getBiome } from './biomePalettes.js';
import { applyWorldFog } from '../engine/render3d/worldFogShader.js';
import { bridgeDeckTexture } from '../engine/proceduralTextures.js';

// ---------- 桥梁装饰（河流对峙图：带伸缩缝与车辙的纹理桥面/钢桁立柱/深水桥墩/桥头琥珀航标灯） ----------
export function buildBridges(ren, w) {
  ren.bridgeVisuals = [];
  const deckTex = bridgeDeckTexture();
  const deckMat = new THREE.MeshStandardMaterial({ ...(deckTex ? { map: deckTex } : {}), color: deckTex ? 0xffffff : 0x7a7b76, roughness: 0.84, metalness: 0.14 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x455360, roughness: 0.44, metalness: 0.56 });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x56544f, roughness: 0.92, metalness: 0.08 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffc864, roughness: 0.2, metalness: 0.2, emissive: 0xff961e, emissiveIntensity: 2.8 });
  const ruinMat = new THREE.MeshStandardMaterial({ color: 0x353c44, roughness: 0.86, metalness: 0.32 });
  const warnMat = new THREE.MeshStandardMaterial({ color: 0xff4c3b, roughness: 0.25, metalness: 0.2, emissive: 0xff2b1e, emissiveIntensity: 3.0 });
  if (ren.worldFog) {
    for (const m of [deckMat, railMat, pierMat, beaconMat, ruinMat, warnMat]) applyWorldFog(m, ren.worldFog.uniforms, { hideUnexplored: false });
  }
  for (const br of w.bridges) {
    const { x: cx, width: wdt } = br;
    const startLen = ren.terrainLayers.length;
    const piers = new Set();
    const deckY = w.rift ? -0.025 : 0.03;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.15, 14), deckMat);
    deck.position.set(cx, deckY, 48);
    deck.receiveShadow = true;
    deck.castShadow = true;
    ren.scene.add(deck);
    ren.terrainLayers.push(deck);
    for (const s of [-1, 1]) {
      const rx = cx + s * (wdt / 2 - 0.08);
      const segments = w.rift ? [[41, 44.5], [52.5, 55]] : [[41, 55]];
      for (const [start, end] of segments) {
        // 双层钢护栏（上扶手 + 下防撞梁）
        const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, end - start), railMat);
        railTop.position.set(rx, 0.34, (end + start) / 2);
        railTop.castShadow = true;
        const railLow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, end - start), railMat);
        railLow.position.set(rx, 0.14, (end + start) / 2);
        railLow.castShadow = true;
        ren.scene.add(railTop, railLow);
        ren.terrainLayers.push(railTop, railLow);
      }
      // 沿桥钢桁立柱 + 桥头高柱琥珀航标灯
      for (let z = 41.2; z <= 54.9; z += 2.72) {
        if (w.rift && z > 44.4 && z < 52.6) continue;
        const isEnd = z < 41.5 || z > 54.5;
        const post = new THREE.Mesh(new THREE.BoxGeometry(isEnd ? 0.24 : 0.16, isEnd ? 0.62 : 0.42, isEnd ? 0.24 : 0.16), railMat);
        post.position.set(rx, isEnd ? 0.34 : 0.24, z);
        post.castShadow = true;
        ren.scene.add(post);
        ren.terrainLayers.push(post);
        if (isEnd) {
          const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 8), beaconMat);
          lamp.position.set(rx, 0.70, z);
          ren.scene.add(lamp);
          ren.terrainLayers.push(lamp);
        }
      }
      for (const z of [43, 48, 53.5]) {
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 1.24, 8), pierMat);
        pier.position.set(cx + s * (wdt / 2 - 0.06), -0.38, z);
        pier.castShadow = true;
        ren.scene.add(pier);
        ren.terrainLayers.push(pier);
        piers.add(pier);
      }
    }
    // 重型军事钢桁架桥拱（经典红警跨河铁桥地标剪影：两侧斜腹杆+顶部净空 2.25m 圆柱横梁，战车可巍然穿行其下）
    if (!w.rift) {
      const halfW = wdt / 2 - 0.08;
      const trussZ = [42.6, 46.2, 49.8, 53.4];
      for (const s of [-1, 1]) {
        const rx = cx + s * halfW;
        // 顶部纵向主弦杆
        const topCord = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 10.9), railMat);
        topCord.position.set(rx, 2.24, 48);
        topCord.castShadow = true;
        ren.scene.add(topCord);
        ren.terrainLayers.push(topCord);
        // 垂直桁架立柱与两翼斜撑
        for (const tz of trussZ) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.15, 0.16), railMat);
          col.position.set(rx, 1.18, tz);
          col.castShadow = true;
          ren.scene.add(col);
          ren.terrainLayers.push(col);
        }
        for (const [zA, zB, slope] of [[41.2, 42.6, 0.56], [53.4, 54.8, -0.56]]) {
          const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.52, 0.14), railMat);
          brace.position.set(rx, 1.18, (zA + zB) * 0.5);
          brace.rotation.x = slope;
          brace.castShadow = true;
          ren.scene.add(brace);
          ren.terrainLayers.push(brace);
        }
        // 中段交叉斜拉钢桁
        for (const [zMid, tilt] of [[44.4, 0.68], [48.0, -0.68], [51.6, 0.68]]) {
          const diag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.75, 0.09), railMat);
          diag.position.set(rx, 1.18, zMid);
          diag.rotation.x = tilt;
          ren.scene.add(diag);
          ren.terrainLayers.push(diag);
        }
      }
      // 顶部门架横梁（使用 CylinderGeometry 避免误触桥面 BoxGeometry.width > 1 检测）
      for (const tz of trussZ) {
        const span = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, wdt - 0.12, 6), railMat);
        span.rotation.z = Math.PI / 2;
        span.position.set(cx, 2.24, tz);
        span.castShadow = true;
        ren.scene.add(span);
        ren.terrainLayers.push(span);
      }
    }
    const intact = ren.terrainLayers.slice(startLen).filter(m => !piers.has(m));
    const ruined = [];
    const ruinedExtra = [];
    if (!w.rift) {
      const pushRuin = (...meshes) => {
        for (const m of meshes) {
          m.visible = !!br.broken;
          ren.scene.add(m);
          ren.terrainLayers.push(m);
          ruined.push(m);
        }
      };
      const pushExtra = (...meshes) => {
        for (const m of meshes) {
          m.visible = !!br.broken;
          ren.scene.add(m);
          ruined.push(m);
          ruinedExtra.push(m);
        }
      };
      // PR #23/#32 断桥河水断口水面：不透明深河蓝遮蔽桥下原始土基，无缝衔接两侧深水河道（避免透出桥下土色）
      const biome = getBiome(w.mapType);
      const chasmWaterMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(...biome.waterDeep).lerp(new THREE.Color(...biome.waterShallow), 0.10),
        roughness: 0.16,
        metalness: 0.30,
        emissive: new THREE.Color(...biome.waterDeep).multiplyScalar(0.32),
        emissiveIntensity: 0.18,
      });
      const foamMat = new THREE.MeshBasicMaterial({ color: 0xbef2ff, transparent: true, opacity: 0.24, depthWrite: false });
      if (ren.worldFog) applyWorldFog(chasmWaterMat, ren.worldFog.uniforms, { hideUnexplored: false });
      const chasmWater = new THREE.Mesh(new THREE.PlaneGeometry(wdt + 0.45, 8.6), chasmWaterMat);
      chasmWater.rotation.x = -Math.PI / 2;
      chasmWater.position.set(cx, 0.055, 48);
      chasmWater.receiveShadow = true;
      chasmWater.renderOrder = 2;
      pushExtra(chasmWater);
      for (const fz of [43.9, 52.1]) {
        const foam = new THREE.Mesh(new THREE.PlaneGeometry(wdt + 0.25, 0.36), foamMat);
        foam.rotation.x = -Math.PI / 2;
        foam.position.set(cx, 0.07, fz);
        foam.renderOrder = 3;
        pushExtra(foam);
      }

      // PR #23 断桥残墩与警示路障（紧贴南北桥头断口，不向岸边乱伸长条）
      for (const [bz, dirZ] of [[43.4, -1], [52.6, 1]]) {
        for (const ox of [-1.7, -0.55, 0.6, 1.75]) {
          const rubble = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 0.42 + (Math.abs(ox) > 1 ? 0.16 : 0), 6), ruinMat);
          rubble.position.set(cx + ox, 0.14, bz + dirZ * 0.15);
          rubble.rotation.set(dirZ * 0.18, ox * 0.9, ox * 0.12);
          rubble.castShadow = true;
          pushRuin(rubble);
        }
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.72, 6), ruinMat);
          post.position.set(cx + s * (wdt * 0.44), 0.36, bz + dirZ * 0.85);
          const redLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), warnMat);
          redLamp.position.set(cx + s * (wdt * 0.44), 0.76, bz + dirZ * 0.85);
          pushRuin(post, redLamp);
        }
      }
      // 浸入河水断口中的折断钢桁梁残骸
      for (const [ox, oz, rx, rz] of [[-1.1, 46.2, 0.42, 0.35], [1.2, 49.8, -0.48, -0.32], [0.1, 48.0, 0.28, 0.55]]) {
        const girder = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.2, 6), ruinMat);
        girder.position.set(cx + ox, 0.12, oz);
        girder.rotation.set(rx, 0.4, rz);
        pushRuin(girder);
      }
    }
    for (const m of intact) {
      m.visible = !br.broken;
      m.userData._origY = m.position.y;
    }
    const warnLamps = ruined.filter(m => m.material === warnMat);
    ren.bridgeVisuals.push({
      br, intact, ruined, ruinedExtra, warnLamps,
      broken: !!br.broken, collapseT: 0, rebuildT: 0, splashStage: 0,
      fallingDebris: [], floatingPlanks: [], bar: null, lastHp: -1,
    });
  }
}

export function _getBridgePlankGeo(ren) {
  if (!ren._bridgePlankGeo) {
    const geo = new THREE.BoxGeometry(1.45, 0.14, 0.72);
    geo.userData.shared = true;
    ren._bridgePlankGeo = geo;
  }
  return ren._bridgePlankGeo;
}

export function _clearBridgeDebris(ren, entry) {
  if (!entry.fallingDebris?.length) return;
  for (const d of entry.fallingDebris) {
    ren.scene.remove(d.mesh);
    if (d.mesh.geometry && !d.mesh.geometry.userData?.shared) d.mesh.geometry.dispose();
    d.mesh.material?.dispose();
  }
  entry.fallingDebris.length = 0;
}

export function _clearBridgePlanks(ren, entry) {
  if (!entry.floatingPlanks?.length) return;
  for (const p of entry.floatingPlanks) {
    ren.scene.remove(p.mesh);
    p.mesh.material?.dispose();
  }
  entry.floatingPlanks.length = 0;
}

export function _spawnBridgeFloatingPlanks(ren, entry) {
  if (entry.floatingPlanks?.length) return;
  const br = entry.br;
  const geo = ren._getBridgePlankGeo();
  const specs = [
    { ox: -1.05, oz: 45.4, ry: 0.36, rx: 0.11, rz: -0.09, col: 0x545d66, phase: 0.4 },
    { ox: 0.28, oz: 48.0, ry: -0.48, rx: -0.08, rz: 0.12, col: 0x454e57, phase: 2.1 },
    { ox: 1.02, oz: 50.5, ry: 0.62, rx: 0.09, rz: 0.08, col: 0x5c646d, phase: 4.3 },
  ];
  for (const s of specs) {
    const mat = new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.86, metalness: 0.24 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(br.x + s.ox, -0.14, s.oz);
    mesh.rotation.set(s.rx, s.ry, s.rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ren.scene.add(mesh);
    entry.floatingPlanks.push({ mesh, phase: s.phase + (br.id || 0) * 1.1, baseRx: s.rx, baseRz: s.rz });
  }
}

export function syncBridges(ren) {
  if (!ren.bridgeVisuals?.length) return;
  const dt = ren.animDt || 0;
  for (const entry of ren.bridgeVisuals) {
    const br = entry.br;
    if (!!br.broken !== entry.broken) {
      entry.broken = !!br.broken;
      for (const m of entry.intact) m.visible = !entry.broken;
      for (const m of entry.ruined) m.visible = entry.broken;
      ren._clearBridgeDebris(entry);
      if (!entry.broken) ren._clearBridgePlanks(entry);
      if (entry.broken && dt > 0) {
        // PR #32 动态断桥坠河演出：生成 6 块破损钢筋混凝土桥面块 + 4 根深钢桁梁段分批翻转坠入河心并激起巨浪
        entry.collapseT = 1.45;
        entry.rebuildT = 0;
        entry.splashStage = 0;
        const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b535c, roughness: 0.88, metalness: 0.22 });
        const girderMat = new THREE.MeshStandardMaterial({ color: 0x2c343d, roughness: 0.58, metalness: 0.78 });
        const wdt = br.width || 5;
        for (let i = 0; i < 6; i++) {
          const z = 44.6 + i * 1.35;
          const side = i % 2 === 0 ? -1 : 1;
          const slabM = new THREE.Mesh(new THREE.BoxGeometry(wdt * 0.44, 0.22, 1.32), deckMat.clone());
          slabM.position.set(br.x + side * wdt * 0.21, 0.34, z);
          slabM.castShadow = true;
          ren.scene.add(slabM);
          entry.fallingDebris.push({
            mesh: slabM,
            delay: Math.abs(z - 48) * 0.055,
            vx: side * (0.42 + (i % 3) * 0.16),
            vy: 0.35,
            vz: (z >= 48 ? 0.32 : -0.32),
            rx: (z >= 48 ? 1.35 : -1.35),
            rz: side * 1.05,
          });
        }
        for (let i = 0; i < 4; i++) {
          const z = 45.2 + i * 1.9;
          const side = i % 2 === 0 ? -1 : 1;
          const beamM = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.2), girderMat.clone());
          beamM.position.set(br.x + side * (wdt * 0.42), 1.45, z);
          ren.scene.add(beamM);
          entry.fallingDebris.push({
            mesh: beamM,
            delay: Math.abs(z - 48) * 0.05 + 0.06,
            vx: -side * 0.55,
            vy: 0.45,
            vz: (z >= 48 ? -0.25 : 0.25),
            rx: side * 1.8,
            rz: -side * 2.0,
          });
        }
        deckMat.dispose();
        girderMat.dispose();
      } else if (!entry.broken && dt > 0) {
        // 工程兵修复重建：完整桥面自水面升起就位 + 青白焊接星火
        entry.collapseT = 0;
        entry.rebuildT = 0.85;
        for (let i = 0; i < 18; i++) {
          const rz = 44 + Math.random() * 8;
          const rx = br.x + (Math.random() - 0.5) * (br.width || 5);
          ren.particles?.spawn?.({
            layer: 'spark', x: rx, y: 0.45, z: rz,
            vx: (Math.random() - 0.5) * 2.2, vy: 1.8 + Math.random() * 2.2, vz: (Math.random() - 0.5) * 2.2,
            life: 0.45, size: 0.14, sizeEnd: 0.02, col0: 0xffffff, col1: 0x5ef6ff, alpha: 0.96, grav: -8.2,
          });
        }
      }
    }
    if (entry.collapseT > 0 && dt > 0) {
      entry.collapseT = Math.max(0, entry.collapseT - dt);
      const elapsed = 1.45 - entry.collapseT;
      if (elapsed >= entry.splashStage * 0.22 && entry.splashStage < 4) {
        const sz = 44.8 + entry.splashStage * 2.1;
        entry.splashStage++;
        // V212: 双层河面扩散浪环 + 碧白冲天水柱喷涌
        ren.particles?.ring?.(br.x, sz, 0.25, 2.9, 0xbef4ff, 0.52);
        ren.particles?.ring?.(br.x, sz, 0.55, 4.3, 0x62d6ff, 0.68);
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2 + entry.splashStage * 0.4;
          const spread = 0.22 + Math.random() * 0.65;
          ren.particles?.spawn?.({
            layer: 'spark',
            x: br.x + Math.cos(ang) * 0.75,
            y: 0.12,
            z: sz + Math.sin(ang) * 0.55,
            vx: Math.cos(ang) * spread,
            vy: 4.6 + Math.random() * 2.6,
            vz: Math.sin(ang) * spread,
            life: 0.62 + Math.random() * 0.24,
            size: 0.28,
            sizeEnd: 0.78,
            col0: 0xf0fcff,
            col1: 0x4cc9f0,
            alpha: 0.84,
            grav: -10.5,
          });
        }
        for (let k = 0; k < 10; k++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.9 + Math.random() * 2.2;
          ren.particles?.spawn?.({
            layer: 'smoke', x: br.x + Math.cos(ang) * 1.1, y: 0.18, z: sz + Math.sin(ang) * 0.7,
            vx: Math.cos(ang) * spd, vy: 2.2 + Math.random() * 2.4, vz: Math.sin(ang) * spd,
            life: 0.75 + Math.random() * 0.35, size: 0.32, sizeEnd: 1.05,
            col0: 0xdff8ff, col1: 0x628fa8, alpha: 0.62, grav: -6.2,
          });
        }
      }
      for (const d of entry.fallingDebris) {
        if (elapsed < d.delay) continue;
        d.vy -= 7.4 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.mesh.rotation.x += d.rx * dt;
        d.mesh.rotation.z += d.rz * dt;
        if (d.mesh.position.y < -1.8) d.mesh.visible = false;
      }
      if (entry.collapseT <= 0) ren._clearBridgeDebris(entry);
    } else if (entry.rebuildT > 0 && dt > 0) {
      entry.rebuildT = Math.max(0, entry.rebuildT - dt);
      const k = 1 - entry.rebuildT / 0.85;
      const ease = 1 - Math.pow(1 - k, 3);
      for (const m of entry.intact) {
        if (m.userData._origY !== undefined) m.position.y = m.userData._origY - (1 - ease) * 0.75;
      }
    }
    // V212: 断桥河心半沉浮板随波起伏（直至工程兵修复通车或切换世界时清理）
    if (entry.broken && entry.collapseT <= 1.0) {
      if (!entry.floatingPlanks?.length) ren._spawnBridgeFloatingPlanks(entry);
      for (const p of entry.floatingPlanks) {
        p.mesh.position.y = -0.14 + Math.sin(ren.animTime * 2.1 + p.phase) * 0.045;
        p.mesh.rotation.x = p.baseRx + Math.sin(ren.animTime * 1.7 + p.phase) * 0.06;
        p.mesh.rotation.z = p.baseRz + Math.cos(ren.animTime * 1.5 + p.phase * 1.3) * 0.08;
      }
    }
    // 断桥警示红灯呼吸闪烁（路阻警示清晰可读）
    if (entry.broken && entry.warnLamps?.length) {
      const pulse = 0.65 + 0.35 * Math.sin(ren.animTime * 6.5 + br.id * 2.1);
      for (const lamp of entry.warnLamps) lamp.scale.setScalar(0.85 + pulse * 0.35);
    }
    const showBar = br.destructible && !br.broken && br.hp < br.maxHp - 1;
    if (!showBar) {
      if (entry.bar) entry.bar.visible = false;
      continue;
    }
    if (!entry.bar && typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 96; cv.height = 12;
      const tex = new THREE.CanvasTexture(cv);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      sp.scale.set(2.4, 0.26, 1);
      sp.position.set(br.x, 2.75, 48);
      sp.renderOrder = 22;
      ren.scene.add(sp);
      entry.bar = sp; entry.barCv = cv; entry.barTex = tex;
    }
    if (entry.bar) {
      entry.bar.visible = true;
      const cur = Math.ceil(br.hp);
      if (entry.lastHp !== cur) {
        entry.lastHp = cur;
        const c = entry.barCv.getContext('2d');
        c.clearRect(0, 0, 96, 12);
        c.fillStyle = 'rgba(6,14,22,0.82)'; c.fillRect(0, 0, 96, 12);
        const ratio = Math.max(0, br.hp / br.maxHp);
        c.fillStyle = ratio > 0.5 ? '#ffd866' : '#ff6454';
        c.fillRect(2, 2, 92 * ratio, 8);
        entry.barTex.needsUpdate = true;
      }
    }
    // V235 危桥 (<55% 耐久) 结构受压滚烟与钢筋脆裂火花（提醒指挥官抢修或疏散重甲过桥部队）
    if (dt > 0 && br.maxHp > 0 && br.hp < br.maxHp * 0.55) {
      if ((entry.dmgSmokeT = (entry.dmgSmokeT ?? 0) - dt) <= 0) {
        entry.dmgSmokeT = 0.22 + Math.random() * 0.14;
        const sx = br.x + (Math.random() - 0.5) * Math.max(2, (br.width || 5) * 0.72);
        const sz = (br.yStart ?? 44) + 1.2 + Math.random() * Math.max(3, ((br.yEnd ?? 51) - (br.yStart ?? 44)) - 2.4);
        ren.particles?.spawn?.({
          layer: 'smoke', x: sx, y: 0.42, z: sz,
          vx: (Math.random() - 0.5) * 0.45, vy: 1.05 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.45,
          life: 0.95 + Math.random() * 0.35, size: 0.28, sizeEnd: 0.95,
          col0: 0x5c5852, col1: 0x22201e, alpha: 0.56, drag: 1.4, grav: 0.12,
        });
        if (Math.random() < 0.65) {
          const a = Math.random() * Math.PI * 2;
          ren.particles?.spawn?.({
            layer: 'spark', x: sx, y: 0.48, z: sz,
            vx: Math.cos(a) * 1.4, vy: 1.8 + Math.random() * 1.4, vz: Math.sin(a) * 1.4,
            life: 0.34, size: 0.12, sizeEnd: 0.02,
            col0: 0xffe8a0, col1: 0xff6a24, alpha: 0.94, grav: -7.5,
          });
        }
      }
    }
  }
}
