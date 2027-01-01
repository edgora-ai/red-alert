// L2/L4 Persistent 3D Battlefield Overlays (Aftermaths, Burning Patches, Super Spires, Tether Beams, Crates & Zones)
// Extracted from monolithic `src/render/renderer.js` and backed by `SharedIndicatorGeoPool` + `TetherBeamRegistry`.

import * as THREE from '../../vendor/three.module.min.js';
import { hasFullVision } from '../sim/visibility.js';
import { collectSuperChargeSpireSpecs, collectSupportTetherSpecs } from '../sim/tacticalUx.js';
import { createSuperAftermathState, createBurningPatchState } from '../data/indicatorSpecs.js';
import { getOverlayGeos } from './entityIndicators.js';

export function spawnSuperAftermath(renderer, kind, x, y, r = 4.2) {
  const state = createSuperAftermathState(kind, x, y, r);
  if (!state) return null;
  renderer.superAftermaths ??= [];
  if (renderer.superAftermaths.length >= 6) renderer.superAftermaths.shift();
  renderer.superAftermaths.push(state);
  return state;
}

export function syncSuperAftermaths(renderer, w, dt = 0) {
  renderer.superAftermaths ??= [];
  renderer.superAftermathPool ??= [];
  if (!renderer.superAftermaths.length) {
    for (const item of renderer.superAftermathPool) item.g.visible = false;
    return;
  }
  const step = Math.max(0, Math.min(0.1, dt || 0));
  for (let i = renderer.superAftermaths.length - 1; i >= 0; i--) {
    renderer.superAftermaths[i].age += step;
    if (renderer.superAftermaths[i].age >= renderer.superAftermaths[i].duration) {
      renderer.superAftermaths.splice(i, 1);
    }
  }
  const geos = renderer.superAftermaths.length ? getOverlayGeos(renderer, 'superAftermath') : null;
  const obsVis = !!(w?.spectating || w?.replaying);
  const fullVis = !w || hasFullVision(w);
  const povSide = obsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
  for (let i = 0; i < renderer.superAftermaths.length; i++) {
    const a = renderer.superAftermaths[i];
    let item = renderer.superAftermathPool[i];
    if (!item) {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(
        geos.disc,
        new THREE.MeshBasicMaterial({
          ...(renderer.contactTex ? { map: renderer.contactTex } : {}),
          color: 0x7cff52, transparent: true, opacity: 0.34,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.055;
      disc.renderOrder = 4;
      const ring = new THREE.Mesh(
        geos.ring,
        new THREE.MeshBasicMaterial({
          color: 0xc8ff48, transparent: true, opacity: 0.55,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.075;
      ring.renderOrder = 5;
      const innerRing = new THREE.Mesh(
        geos.innerRing,
        new THREE.MeshBasicMaterial({
          color: 0x26e668, transparent: true, opacity: 0.44,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.085;
      innerRing.renderOrder = 5;
      const coreDisc = new THREE.Mesh(
        geos.disc,
        new THREE.MeshBasicMaterial({
          ...(renderer.contactTex ? { map: renderer.contactTex } : {}),
          color: 0xc8ff48, transparent: true, opacity: 0.36,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      coreDisc.rotation.x = -Math.PI / 2;
      coreDisc.position.y = 0.068;
      coreDisc.renderOrder = 4;
      g.add(disc, coreDisc, ring, innerRing);
      renderer.scene.add(g);
      item = { g, disc, coreDisc, ring, innerRing };
      renderer.superAftermathPool.push(item);
    }
    const vis = fullVis || (w?.fogAt ? w.fogAt(povSide, Math.floor(a.x), Math.floor(a.y)) >= 1 : true);
    if (!vis) {
      item.g.visible = false;
      continue;
    }
    const gy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(a.x, a.y)) : 0;
    const remain = Math.max(0, a.duration - a.age);
    const fade = remain < 5.0 ? remain / 5.0 : Math.min(1, a.age / 0.65);
    const pulse = 0.86 + 0.14 * Math.sin(renderer.animTime * 2.9 + i * 1.7);
    const cfg = a.cfg;
    item.g.visible = true;
    item.g.position.set(a.x, gy, a.y);
    item.disc.scale.setScalar(a.r * (0.98 + 0.04 * pulse));
    item.disc.material.color.setHex(cfg.outerHex);
    item.disc.material.opacity = 0.44 * fade * pulse;
    item.coreDisc.scale.setScalar(a.r * (0.56 + 0.06 * pulse));
    item.coreDisc.material.color.setHex(cfg.innerHex);
    item.coreDisc.material.opacity = 0.42 * fade * pulse;
    item.ring.scale.setScalar(a.r * (0.96 + 0.04 * pulse));
    item.ring.rotation.z = renderer.animTime * (a.kind === 'ion' ? 0.55 : -0.35) + i;
    item.ring.material.color.setHex(cfg.ringHex);
    item.ring.material.opacity = 0.36 * fade * pulse;
    item.innerRing.scale.setScalar(a.r * (0.85 + 0.08 * Math.sin(renderer.animTime * 4.2 + i)));
    item.innerRing.rotation.z = -renderer.animTime * (a.kind === 'ion' ? 0.9 : 0.45);
    item.innerRing.material.color.setHex(cfg.innerHex);
    item.innerRing.material.opacity = 0.28 * fade;
    if (step > 0 && (a.sparkT -= step) <= 0 && fade > 0.15) {
      a.sparkT = cfg.sparkRate * (0.8 + Math.random() * 0.45);
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * a.r * 0.82;
      const sx = a.x + Math.cos(ang) * dist;
      const sz = a.y + Math.sin(ang) * dist;
      const sgy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(sx, sz)) : gy;
      renderer.particles?.spawn?.({
        layer: a.kind === 'ion' ? 'spark' : 'smoke',
        x: sx, y: sgy + 0.18, z: sz,
        vx: (Math.random() - 0.5) * (a.kind === 'ion' ? 1.2 : 0.35),
        vy: a.kind === 'ion' ? (1.4 + Math.random() * 1.8) : (0.55 + Math.random() * 0.75),
        vz: (Math.random() - 0.5) * (a.kind === 'ion' ? 1.2 : 0.35),
        life: a.kind === 'ion' ? 0.38 : 1.15,
        size: a.kind === 'ion' ? 0.18 : 0.28,
        sizeEnd: a.kind === 'ion' ? 0.03 : 0.72,
        col0: cfg.emberCol0, col1: cfg.emberCol1,
        alpha: (a.kind === 'ion' ? 0.92 : 0.48) * fade,
        drag: 1.5, grav: a.kind === 'ion' ? -1.8 : 0.12,
      });
    }
  }
  for (let i = renderer.superAftermaths.length; i < renderer.superAftermathPool.length; i++) {
    renderer.superAftermathPool[i].g.visible = false;
  }
}

export function spawnBurningPatch(renderer, x, y, r = 1.6, duration = 6.5) {
  const next = createBurningPatchState(x, y, r, duration);
  if (!next) return null;
  renderer.burningPatches ??= [];
  const existing = renderer.burningPatches.find(p => Math.hypot(p.x - next.x, p.y - next.y) <= 1.25);
  if (existing) {
    existing.age = 0;
    existing.duration = Math.max(existing.duration, next.duration);
    existing.r = Math.min(3.4, Math.max(existing.r, next.r * 1.08));
    return existing;
  }
  if (renderer.burningPatches.length >= 10) renderer.burningPatches.shift();
  renderer.burningPatches.push(next);
  return next;
}

export function syncBurningPatches(renderer, w, dt = 0) {
  renderer.burningPatches ??= [];
  renderer.burningPatchPool ??= [];
  if (!renderer.burningPatches.length) {
    for (const item of renderer.burningPatchPool) item.g.visible = false;
    return;
  }
  const step = Math.max(0, Math.min(0.1, dt || 0));
  for (let i = renderer.burningPatches.length - 1; i >= 0; i--) {
    renderer.burningPatches[i].age += step;
    if (renderer.burningPatches[i].age >= renderer.burningPatches[i].duration) {
      renderer.burningPatches.splice(i, 1);
    }
  }
  const discGeo = renderer.burningPatches.length ? getOverlayGeos(renderer, 'superAftermath').disc : null;
  const obsVis = !!(w?.spectating || w?.replaying);
  const fullVis = !w || hasFullVision(w);
  const povSide = obsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
  for (let i = 0; i < renderer.burningPatches.length; i++) {
    const p = renderer.burningPatches[i];
    let item = renderer.burningPatchPool[i];
    if (!item) {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(
        discGeo,
        new THREE.MeshBasicMaterial({
          ...(renderer.contactTex ? { map: renderer.contactTex } : {}),
          color: 0xff5414, transparent: true, opacity: 0.42,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      outer.rotation.x = -Math.PI / 2;
      outer.position.y = 0.058;
      outer.renderOrder = 4;
      const inner = new THREE.Mesh(
        discGeo,
        new THREE.MeshBasicMaterial({
          ...(renderer.contactTex ? { map: renderer.contactTex } : {}),
          color: 0xffd252, transparent: true, opacity: 0.48,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      inner.rotation.x = -Math.PI / 2;
      inner.position.y = 0.068;
      inner.renderOrder = 5;
      g.add(outer, inner);
      renderer.scene.add(g);
      item = { g, outer, inner };
      renderer.burningPatchPool.push(item);
    }
    const vis = fullVis || (w?.fogAt ? w.fogAt(povSide, Math.floor(p.x), Math.floor(p.y)) >= 1 : true);
    if (!vis) {
      item.g.visible = false;
      continue;
    }
    const gy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(p.x, p.y)) : 0;
    const remain = Math.max(0, p.duration - p.age);
    const fade = remain < 2.2 ? remain / 2.2 : Math.min(1, p.age / 0.25);
    const flick = 0.84 + 0.16 * Math.sin(renderer.animTime * 11.5 + i * 2.3) * Math.cos(renderer.animTime * 6.8 + i);
    item.g.visible = true;
    item.g.position.set(p.x, gy, p.y);
    item.outer.scale.setScalar(p.r * (0.94 + 0.10 * flick));
    item.outer.material.opacity = 0.46 * fade * flick;
    item.inner.scale.setScalar(p.r * (0.48 + 0.12 * flick));
    item.inner.material.opacity = 0.54 * fade * flick;
    if (step > 0 && fade > 0.18) {
      if ((p.fireT -= step) <= 0) {
        p.fireT = 0.10 + Math.random() * 0.06;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.sqrt(Math.random()) * p.r * 0.65;
        const fx = p.x + Math.cos(ang) * dist;
        const fz = p.y + Math.sin(ang) * dist;
        const fgy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(fx, fz)) : gy;
        renderer.particles?.spawn?.({
          layer: 'fire', x: fx, y: fgy + 0.16, z: fz,
          vx: (Math.random() - 0.5) * 0.4, vy: 1.0 + Math.random() * 1.15, vz: (Math.random() - 0.5) * 0.4,
          life: 0.36 + Math.random() * 0.22,
          size: 0.24 * Math.min(1.4, p.r * 0.6), sizeEnd: 0.52 * Math.min(1.4, p.r * 0.6),
          col0: 0xfff2a6, col1: 0xff4610, alpha: 0.88 * fade, drag: 1.6,
        });
      }
      if ((p.smokeT -= step) <= 0) {
        p.smokeT = 0.24 + Math.random() * 0.14;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * p.r * 0.55;
        const sx = p.x + Math.cos(ang) * dist;
        const sz = p.y + Math.sin(ang) * dist;
        const sgy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(sx, sz)) : gy;
        renderer.particles?.spawn?.({
          layer: 'smoke', x: sx, y: sgy + 0.32, z: sz,
          vx: (Math.random() - 0.5) * 0.35, vy: 1.1 + Math.random() * 0.65, vz: (Math.random() - 0.5) * 0.35,
          life: 0.95 + Math.random() * 0.35, size: 0.26, sizeEnd: 0.88,
          col0: 0x3c322c, col1: 0x141210, alpha: 0.44 * fade, drag: 1.3,
        });
      }
    }
  }
  for (let i = renderer.burningPatches.length; i < renderer.burningPatchPool.length; i++) {
    renderer.burningPatchPool[i].g.visible = false;
  }
}

export function syncSuperChargeSpires(renderer, w) {
  renderer.superSpirePool ??= [];
  const specs = collectSuperChargeSpireSpecs(w);
  const beamTex = renderer._getCrateBeamTex();
  const geos = specs.length ? getOverlayGeos(renderer, 'superSpire') : null;
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    let item = renderer.superSpirePool[i];
    if (!item) {
      const g = new THREE.Group();
      const beam = new THREE.Mesh(
        geos.beam,
        new THREE.MeshBasicMaterial({
          ...(beamTex ? { map: beamTex } : {}),
          color: 0x5ef6ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      beam.position.y = 3.6;
      beam.renderOrder = 8;
      const core = new THREE.Mesh(
        geos.core,
        new THREE.MeshBasicMaterial({
          ...(beamTex ? { map: beamTex } : {}),
          color: 0xe8fdff, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      core.position.y = 3.5;
      core.renderOrder = 9;
      const ringA = new THREE.Mesh(
        geos.ring,
        new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ringA.rotation.x = Math.PI / 2;
      ringA.renderOrder = 8;
      const ringB = new THREE.Mesh(
        geos.ring,
        new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ringB.rotation.x = Math.PI / 2;
      ringB.renderOrder = 8;
      const ground = new THREE.Mesh(
        geos.ground,
        new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.56, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0.08;
      ground.renderOrder = 7;
      g.add(beam, core, ringA, ringB, ground);
      renderer.scene.add(g);
      item = { g, beam, core, ringA, ringB, ground, sparkT: 0 };
      renderer.superSpirePool.push(item);
    }
    const gy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(sp.x, sp.y)) : 0;
    const intensity = sp.ready ? 1.0 : (0.35 + sp.chargePct * 0.65);
    const pulse = 0.78 + 0.22 * Math.sin(renderer.animTime * (sp.ready ? 9.5 : 4.5 + sp.chargePct * 4.0));
    const mainCol = sp.isNuke ? 0xff5a36 : (sp.ready ? 0x7efaff : 0x48dcff);
    const hiCol = sp.isNuke ? 0xffd27a : (sp.ready ? 0xfff0a8 : 0xe4fcff);

    item.g.visible = true;
    item.g.position.set(sp.x, gy, sp.y);
    const beamScaleH = 0.55 + intensity * 0.75;
    const beamScaleW = 0.72 + intensity * 0.48;
    item.beam.scale.set(beamScaleW, beamScaleH, beamScaleW);
    item.beam.position.y = sp.topY * 0.5 + 3.6 * beamScaleH;
    item.beam.material.color.setHex(mainCol);
    item.beam.material.opacity = (sp.ready ? 0.44 : 0.28 * intensity) * pulse;

    item.core.scale.set(beamScaleW, beamScaleH, beamScaleW);
    item.core.position.y = sp.topY * 0.5 + 3.5 * beamScaleH;
    item.core.material.color.setHex(hiCol);
    item.core.material.opacity = (sp.ready ? 0.78 : 0.52 * intensity) * pulse;

    const spin = renderer.animTime * (1.8 + intensity * 2.8);
    item.ringA.position.y = sp.topY + 0.45 + Math.sin(renderer.animTime * 3.2) * 0.22;
    item.ringA.rotation.set(Math.PI / 2 + 0.34, spin, 0.24);
    item.ringA.scale.setScalar(0.88 + intensity * 0.24);
    item.ringA.material.color.setHex(mainCol);
    item.ringA.material.opacity = (0.48 + 0.42 * intensity) * pulse;

    item.ringB.position.y = sp.topY + 1.15 - Math.sin(renderer.animTime * 3.2) * 0.22;
    item.ringB.rotation.set(Math.PI / 2 - 0.38, -spin * 1.25, -0.28);
    item.ringB.scale.setScalar(0.68 + intensity * 0.22);
    item.ringB.material.color.setHex(hiCol);
    item.ringB.material.opacity = (0.42 + 0.42 * intensity) * pulse;

    item.ground.scale.setScalar(0.95 + 0.14 * pulse);
    item.ground.material.color.setHex(mainCol);
    item.ground.material.opacity = (0.36 + 0.36 * intensity) * pulse;

    if (renderer.animDt > 0 && (item.sparkT -= renderer.animDt) <= 0) {
      item.sparkT = sp.ready ? 0.08 : 0.16;
      const a = Math.random() * Math.PI * 2;
      const rr = 0.55 + Math.random() * 0.85;
      renderer.particles?.spawn?.({
        layer: 'spark',
        x: sp.x + Math.cos(a) * rr,
        y: gy + sp.topY * 0.6,
        z: sp.y + Math.sin(a) * rr,
        vx: -Math.cos(a) * 0.45,
        vy: 2.4 + intensity * 2.4,
        vz: -Math.sin(a) * 0.45,
        life: 0.55,
        size: 0.15,
        sizeEnd: 0.02,
        col0: hiCol,
        col1: mainCol,
        alpha: 0.92,
      });
    }
  }
  for (let i = specs.length; i < renderer.superSpirePool.length; i++) {
    renderer.superSpirePool[i].g.visible = false;
  }
}

export function syncSupportTethers(renderer, w) {
  renderer.supportTetherPool ??= [];
  const specs = collectSupportTetherSpecs(w, renderer.game?.selection);
  const geos = specs.length ? getOverlayGeos(renderer, 'supportTether') : null;
  if (geos && !renderer._tetherV0) {
    renderer._tetherV0 = new THREE.Vector3();
    renderer._tetherV1 = new THREE.Vector3();
    renderer._tetherDir = new THREE.Vector3();
    renderer._tetherMid = new THREE.Vector3();
    renderer._tetherUp = new THREE.Vector3(0, 1, 0);
  }
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    let item = renderer.supportTetherPool[i];
    if (!item) {
      const g = new THREE.Group();
      const beam = new THREE.Mesh(
        geos.beam,
        new THREE.MeshBasicMaterial({ color: 0x5ef6ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.renderOrder = 8;
      const core = new THREE.Mesh(
        geos.core,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      core.renderOrder = 9;
      const ring = new THREE.Mesh(
        geos.ring,
        new THREE.MeshBasicMaterial({ color: 0x4effc8, transparent: true, opacity: 0.68, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 8;
      g.add(beam, core, ring);
      renderer.scene.add(g);
      item = { g, beam, core, ring };
      renderer.supportTetherPool.push(item);
    }
    const gy0 = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(sp.x0, sp.y0)) : 0;
    const gy1 = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(sp.x1, sp.y1)) : 0;
    renderer._tetherV0.set(sp.x0, gy0 + sp.lift0, sp.y0);
    renderer._tetherV1.set(sp.x1, gy1 + sp.lift1, sp.y1);
    renderer._tetherDir.subVectors(renderer._tetherV1, renderer._tetherV0);
    const len = renderer._tetherDir.length();
    if (len < 0.05) { item.g.visible = false; continue; }
    renderer._tetherMid.addVectors(renderer._tetherV0, renderer._tetherV1).multiplyScalar(0.5);
    renderer._tetherDir.divideScalar(len);

    const isPrism = sp.kind === 'prismRelay';
    const isEscort = sp.kind === 'escortTether';
    const pulse = 0.68 + 0.32 * Math.sin(renderer.animTime * (isPrism ? 5.2 : isEscort ? 4.4 : 9.4) + i * 1.3);
    item.g.visible = true;
    item.beam.position.copy(renderer._tetherMid);
    item.beam.quaternion.setFromUnitVectors(renderer._tetherUp, renderer._tetherDir);
    const beamW = isEscort ? (sp.subtle ? 0.55 : 0.78) : (isPrism ? 0.95 : 1.15);
    item.beam.scale.set(beamW, len, beamW);
    item.beam.material.color.setHex(sp.color);
    item.beam.material.opacity = (isEscort ? (sp.subtle ? 0.18 : 0.32) : (isPrism ? 0.28 : 0.44)) * pulse;

    item.core.position.copy(renderer._tetherMid);
    item.core.quaternion.copy(item.beam.quaternion);
    item.core.scale.set(isEscort ? 0.65 : 1, len, isEscort ? 0.65 : 1);
    item.core.material.opacity = (isEscort ? (sp.subtle ? 0.32 : 0.58) : (isPrism ? 0.56 : 0.78)) * pulse;

    item.ring.visible = !!sp.targetRing;
    if (sp.targetRing) {
      item.ring.position.set(sp.x1, gy1 + 0.09, sp.y1);
      item.ring.scale.setScalar((isEscort ? 1.22 : 1.0) + 0.16 * pulse);
      item.ring.material.color.setHex(sp.color);
      item.ring.material.opacity = (isEscort ? (sp.subtle ? 0.38 : 0.62) : 0.65) * pulse;
    }
    if ((sp.kind === 'repairTether' || sp.kind === 'healTether' || sp.kind === 'engineerBeam' || sp.kind === 'oreTransfer') && renderer.animDt > 0 && Math.random() < renderer.animDt * 6.5) {
      if (sp.kind === 'oreTransfer') {
        const frac = 0.25 + Math.random() * 0.55;
        const px = sp.x0 + (sp.x1 - sp.x0) * frac;
        const pz = sp.y0 + (sp.y1 - sp.y0) * frac;
        const py = gy0 + sp.lift0 + ((gy1 + sp.lift1) - (gy0 + sp.lift0)) * frac;
        renderer.particles?.spawn?.({
          layer: 'spark',
          x: px, y: py, z: pz,
          vx: (sp.x1 - sp.x0) * 0.65, vy: 0.65 + Math.random() * 0.55, vz: (sp.y1 - sp.y0) * 0.65,
          life: 0.42, size: 0.16, sizeEnd: 0.04,
          col0: 0xfff8c8, col1: 0xffb824, alpha: 0.94,
        });
      } else {
        const ang = Math.random() * Math.PI * 2;
        renderer.particles?.spawn?.({
          layer: 'spark',
          x: sp.x1 + Math.cos(ang) * 0.35, y: gy1 + 0.38, z: sp.y1 + Math.sin(ang) * 0.35,
          vx: (Math.random() - 0.5) * 0.45, vy: 1.1 + Math.random() * 0.75, vz: (Math.random() - 0.5) * 0.45,
          life: 0.44, size: 0.14, sizeEnd: 0.03,
          col0: 0xffffff, col1: sp.kind === 'engineerBeam' ? sp.color : (sp.kind === 'healTether' ? 0x5eff9a : 0x4effe0), alpha: 0.92,
        });
      }
    }
  }
  for (let i = specs.length; i < renderer.supportTetherPool.length; i++) {
    renderer.supportTetherPool[i].g.visible = false;
  }
}

const _liveCrateIds = new Set();

export function syncCratesAndZones(renderer) {
  const w = renderer.world;
  renderer.crateMeshes ??= new Map();
  const liveIds = _liveCrateIds;
  liveIds.clear();
  for (const c of w.crates ?? []) {
    liveIds.add(c.id);
    const jackpot = (c.amount || 0) >= 1000 || c.kind === 'overdrive';
    let g = renderer.crateMeshes.get(c.id);
    if (!g) {
      const geos = getOverlayGeos(renderer, 'crate');
      g = new THREE.Group();
      const box = new THREE.Mesh(
        geos.box,
        new THREE.MeshStandardMaterial({
          color: jackpot ? 0x6f4338 : 0x627c94,
          roughness: 0.32,
          metalness: 0.6,
          emissive: jackpot ? 0x7a2b08 : 0x3b2c0a,
          emissiveIntensity: jackpot ? 0.72 : 0.45,
        }),
      );
      box.position.y = 0.24;
      box.castShadow = true;
      const band = new THREE.Mesh(
        geos.band,
        new THREE.MeshBasicMaterial({ color: jackpot ? 0xff9e2c : 0xffe066 }),
      );
      band.position.y = 0.26;
      const cap = new THREE.Mesh(
        geos.cap,
        new THREE.MeshBasicMaterial({ color: jackpot ? 0xffe49e : 0xfff0a0 }),
      );
      cap.position.y = 0.51;
      const ring = new THREE.Mesh(
        geos.ring,
        new THREE.MeshBasicMaterial({ color: jackpot ? 0xff8b2e : 0xffd554, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      ring.renderOrder = 6;
      const beamTex = renderer._getCrateBeamTex();
      const beacon = new THREE.Mesh(
        geos.beacon,
        new THREE.MeshBasicMaterial({
          ...(beamTex ? { map: beamTex } : {}),
          color: jackpot ? 0xff8b2e : 0xffd54a, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      beacon.position.y = jackpot ? 4.35 : 3.25;
      if (jackpot) beacon.scale.set(1.45, 1.35, 1.45);
      beacon.renderOrder = 7;
      const beaconCore = new THREE.Mesh(
        geos.beaconCore,
        new THREE.MeshBasicMaterial({
          ...(beamTex ? { map: beamTex } : {}),
          color: jackpot ? 0xffe8a6 : 0xfff5c0, transparent: true, opacity: 0.56, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      beaconCore.position.y = jackpot ? 4.22 : 3.15;
      if (jackpot) beaconCore.scale.set(1.45, 1.35, 1.45);
      beaconCore.renderOrder = 7;
      const ripple = new THREE.Mesh(
        geos.ripple,
        new THREE.MeshBasicMaterial({ color: jackpot ? 0xff9e2c : 0xffe066, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.06;
      ripple.renderOrder = 6;
      const chute = new THREE.Group();
      const dome = new THREE.Mesh(
        geos.dome,
        new THREE.MeshStandardMaterial({ color: jackpot ? 0xa1492f : 0x6b8294, roughness: 0.86, metalness: 0.05, side: THREE.DoubleSide }),
      );
      dome.position.y = 1.32;
      const cord = new THREE.Mesh(
        geos.cord,
        new THREE.MeshBasicMaterial({ color: 0x3b4956, wireframe: true, transparent: true, opacity: 0.68 }),
      );
      cord.position.y = 0.9;
      chute.add(dome, cord);
      g.add(box, band, cap, ring, beacon, beaconCore, ripple, chute);
      g.userData = { box, band, cap, ring, beacon, beaconCore, ripple, chute, jackpot, wasDropping: (c.drop || 0) > 0 };
      renderer.crateMeshes.set(c.id, g);
      renderer.scene.add(g);
    }
    const dropK = c.drop > 0 ? c.drop / (c.maxDrop || 36) : 0;
    const gy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(c.x, c.y)) : 0;
    g.position.set(c.x, gy, c.y);
    if (dropK > 0) {
      g.userData.wasDropping = true;
    } else if (g.userData.wasDropping) {
      g.userData.wasDropping = false;
      const colRing = jackpot ? 0xff9e2c : 0xffe066;
      renderer.particles?.ring?.(c.x, c.y, 0.35, jackpot ? 2.6 : 1.75, colRing, 0.45);
      for (let k = 0; k < (jackpot ? 14 : 9); k++) {
        const ang = (k / (jackpot ? 14 : 9)) * Math.PI * 2 + (c.id || 0);
        const spd = (jackpot ? 2.2 : 1.5) + Math.random() * 1.1;
        renderer.particles?.spawn?.({
          layer: k % 2 === 0 ? 'spark' : 'smoke',
          x: c.x + Math.cos(ang) * 0.28,
          y: gy + 0.14,
          z: c.y + Math.sin(ang) * 0.28,
          vx: Math.cos(ang) * spd,
          vy: 0.75 + Math.random() * 1.15,
          vz: Math.sin(ang) * spd,
          life: 0.45 + Math.random() * 0.25,
          size: k % 2 === 0 ? 0.14 : 0.26,
          sizeEnd: k % 2 === 0 ? 0.03 : 0.72,
          col0: k % 2 === 0 ? colRing : 0xd8cdb8,
          col1: k % 2 === 0 ? 0xfff5c0 : 0x7c7465,
          alpha: 0.78,
          grav: -3.2,
        });
      }
    }
    const lift = dropK * 7.5 + (dropK === 0 ? 0.06 + Math.sin(renderer.animTime * 4 + c.id) * 0.05 : 0);
    g.userData.box.position.y = 0.24 + lift;
    g.userData.band.position.y = 0.26 + lift;
    g.userData.cap.position.y = 0.51 + lift;
    g.userData.box.rotation.y = renderer.animTime * 0.9 + c.id;
    g.userData.band.rotation.y = g.userData.box.rotation.y;
    g.userData.cap.rotation.y = g.userData.box.rotation.y;
    g.userData.chute.visible = dropK > 0;
    g.userData.chute.position.y = lift;
    const pulse = (jackpot ? 1.22 : 0.95) + Math.sin(renderer.animTime * 5 + c.id) * 0.14;
    g.userData.ring.scale.setScalar(pulse);
    const shimmer = 0.84 + 0.16 * Math.sin(renderer.animTime * 7 + c.id * 2);
    g.userData.beacon.material.opacity = (dropK > 0 ? (jackpot ? 0.54 : 0.42) : (jackpot ? 0.42 : 0.30)) * shimmer;
    g.userData.beaconCore.material.opacity = (dropK > 0 ? (jackpot ? 0.78 : 0.66) : (jackpot ? 0.64 : 0.50)) * shimmer;
    const rip = (renderer.animTime * 0.72 + c.id * 0.37) % 1;
    g.userData.ripple.scale.setScalar((jackpot ? 0.92 : 0.68) + rip * (jackpot ? 1.6 : 1.15));
    g.userData.ripple.material.opacity = (1 - rip) * (jackpot ? 0.68 : 0.56);
  }
  for (const [id, g] of renderer.crateMeshes) {
    if (liveIds.has(id)) continue;
    renderer.scene.remove(g);
    renderer.disposeModel(g);
    renderer.crateMeshes.delete(id);
  }

  renderer.zoneRings ??= [];
  const zones = [];
  const scanObs = !!(w.spectating || w.replaying);
  const scanPov = scanObs && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : null;
  for (const sc of w.scans ?? []) {
    if (!scanObs ? !w.allied(w.localSide, sc.side) : (scanPov && !w.allied(scanPov, sc.side))) continue;
    zones.push({ x: sc.x, y: sc.y, r: sc.r, color: 0x59e9ff, opacity: 0.45, spin: 0.8 });
  }
  for (const bz of w.rift?.burnZones ?? []) {
    zones.push({ x: bz.x, y: bz.y, r: bz.r, color: 0xff7b36, opacity: 0.62, spin: -1.4 });
  }
  for (const fl of w.fallouts ?? []) {
    const flGy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(fl.x, fl.y)) : 0;
    if (fl.fire) {
      zones.push({ x: fl.x, y: fl.y, r: fl.r, color: 0xff6e24, opacity: 0.62, spin: -0.95 });
      if (renderer.animDt > 0 && Math.random() < renderer.animDt * 14) {
        const ang = Math.random() * Math.PI * 2, rr = Math.random() * fl.r * 0.86;
        renderer.particles.spawn({
          x: fl.x + Math.cos(ang) * rr, y: flGy + 0.14, z: fl.y + Math.sin(ang) * rr,
          vx: (Math.random() - 0.5) * 0.45, vy: 1.35 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 0.45,
          life: 0.55, size: 0.28, sizeEnd: 0.05, col0: 0xffe07a, col1: 0xe63608, alpha: 0.88,
        });
      }
    } else {
      zones.push({ x: fl.x, y: fl.y, r: fl.r, color: 0x58ff6a, opacity: 0.54, spin: 0.65 });
      if (renderer.animDt > 0 && Math.random() < renderer.animDt * 10) {
        const ang = Math.random() * Math.PI * 2, rr = Math.random() * fl.r * 0.88;
        renderer.particles.spawn({
          x: fl.x + Math.cos(ang) * rr, y: flGy + 0.16, z: fl.y + Math.sin(ang) * rr,
          vx: (Math.random() - 0.5) * 0.3, vy: 1.1 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.3,
          life: 0.85, size: 0.24, sizeEnd: 0.04, col0: 0xa2ff96, col1: 0x22a840, alpha: 0.78,
        });
      }
    }
  }
  for (let i = 0; i < zones.length; i++) {
    let m = renderer.zoneRings[i];
    if (!m) {
      m = new THREE.Mesh(
        new THREE.RingGeometry(0.88, 1.0, 40),
        new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 6;
      renderer.zoneRings.push(m);
      renderer.scene.add(m);
    }
    const z = zones[i];
    const zGy = renderer.terrainField ? Math.max(0, renderer.terrainField.heightAt(z.x, z.y)) : 0;
    m.visible = true;
    m.position.set(z.x, zGy + 0.06, z.y);
    m.scale.setScalar(z.r * (0.98 + Math.sin(renderer.animTime * 5 + i) * 0.025));
    m.rotation.z = renderer.animTime * z.spin;
    m.material.color.setHex(z.color);
    m.material.opacity = z.opacity;
  }
  for (let i = zones.length; i < renderer.zoneRings.length; i++) renderer.zoneRings[i].visible = false;
  syncBroadcastSpotlightBeacon(renderer, w);
}

function finiteCoord(v) {
  return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
}

// 3D Live Broadcast Director Spotlight Beacon (tracks focal Ace unit OR clash hotspot with pulsing ring + soft sky beam)
export function setBroadcastSpotlight(renderer, spec) {
  if (!renderer) return;
  const hasXY = !!(spec && finiteCoord(spec.x) && finiteCoord(spec.y));
  const hasUnit = !!(spec && spec.unitId !== null && spec.unitId !== undefined);
  renderer._broadcastSpotlight = (hasXY || hasUnit)
    ? {
        x: hasXY ? Number(spec.x) : null,
        y: hasXY ? Number(spec.y) : null,
        unitId: hasUnit ? spec.unitId : null,
        kind: spec.kind || 'highlight',
        phase: spec.phase || 'CLASH',
        side: spec.side || null,
      }
    : null;
  if (!renderer._broadcastSpotlight && renderer._spotlightRig) renderer._spotlightRig.g.visible = false;
}

export function syncBroadcastSpotlightBeacon(renderer, w) {
  const sp = renderer._broadcastSpotlight;
  if (!sp || !w) {
    if (renderer._spotlightRig) renderer._spotlightRig.g.visible = false;
    return;
  }
  let tx = null, ty = null;
  let radius = 3.2;
  if (sp.unitId !== null && sp.unitId !== undefined && w.entities?.get) {
    const u = w.entities.get(sp.unitId);
    if (!u || u.dead) {
      // Tracked ace died or despawned — hide immediately instead of snapping to (0,0)
      if (renderer._spotlightRig) renderer._spotlightRig.g.visible = false;
      return;
    }
    tx = u.x;
    ty = u.y;
    radius = Math.max(1.45, (u.r || 0.7) * 2.35);
  } else if (finiteCoord(sp.x) && finiteCoord(sp.y)) {
    tx = Number(sp.x);
    ty = Number(sp.y);
  }
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
    if (renderer._spotlightRig) renderer._spotlightRig.g.visible = false;
    return;
  }
  // Respect [V] single-side Fog-of-War POV so broadcast beacon never reveals hidden enemy positions
  const obsVis = !!(w.spectating || w.replaying);
  const fullVis = hasFullVision(w);
  const povSide = obsVis && w.observerVision && w.sides?.[w.observerVision] ? w.observerVision : w.localSide;
  if (!fullVis && povSide && typeof w.fogAt === 'function' && w.fogAt(povSide, Math.floor(tx), Math.floor(ty)) < 1) {
    if (renderer._spotlightRig) renderer._spotlightRig.g.visible = false;
    return;
  }
  let rig = renderer._spotlightRig;
  if (!rig) {
    const g = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.0, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd85e, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.09;
    outerRing.renderOrder = 7;

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.66, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.14;
    innerRing.renderOrder = 7;

    const beamTex = renderer._getCrateBeamTex?.();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.62, 6.4, 16, 1, true),
      new THREE.MeshBasicMaterial({
        ...(beamTex ? { map: beamTex } : {}),
        color: 0xffd85e, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      }),
    );
    beam.position.y = 3.2;
    beam.renderOrder = 6;

    g.add(outerRing, innerRing, beam);
    renderer.scene.add(g);
    rig = { g, outerRing, innerRing, beam };
    renderer._spotlightRig = rig;
  }

  const gy = renderer.terrainField ? Math.max(-0.22, renderer.terrainField.heightAt(tx, ty)) : 0;
  const t = renderer.animTime || 0;
  const isClimax = sp.phase === 'CLIMAX' || sp.kind === 'base_siege' || sp.kind === 'super_fired' || sp.kind === 'hero_down';
  const isAce = sp.kind === 'ace_spree' || sp.kind === 'objective_claimed' || sp.kind === 'objective_spawn';
  const col = isClimax ? 0xff4636 : isAce ? 0xffd85e : 0xff9238;
  const pulse = 1 + Math.sin(t * (isClimax ? 8.5 : 5.2)) * 0.08;

  rig.g.visible = true;
  rig.g.position.set(tx, gy, ty);
  rig.outerRing.scale.setScalar(radius * pulse);
  rig.outerRing.rotation.z = t * 1.1;
  rig.outerRing.material.color.setHex(col);
  rig.outerRing.material.opacity = isClimax ? 0.85 : 0.72;

  rig.innerRing.scale.setScalar(radius * (1.04 - Math.sin(t * 6.0) * 0.06));
  rig.innerRing.rotation.z = -t * 1.65;
  rig.innerRing.material.color.setHex(isClimax ? 0xffcf78 : 0xffffff);

  const beamScale = Math.max(0.75, Math.min(2.2, radius * 0.55));
  rig.beam.scale.set(beamScale, isClimax ? 1.25 : 0.95, beamScale);
  rig.beam.material.color.setHex(col);
  rig.beam.material.opacity = (isClimax ? 0.28 : 0.18) * (0.82 + 0.18 * Math.sin(t * 5.0));
}
