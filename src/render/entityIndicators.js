// L2/L4 Entity 3D Tactical Indicator & Overlay Controller
// Powered by L2 `SharedIndicatorGeoPool` + `TacticalIndicatorRegistry` (per-frame Visual Density Budgeting)
// and L3 `src/data/indicatorSpecs.js`. Extracted from monolithic `src/render/renderer.js`.

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { SharedIndicatorGeoPool } from '../engine/indicatorSystem.js';
import {
  RED_ALERT_INDICATOR_REGISTRY,
  computeIronCurtainVisualSpec,
} from '../data/indicatorSpecs.js';

export const OVERLAY_RECORD_KEYS = [
  'ring', 'armorArc', 'crippleRing', 'upgradeAura', 'debuffRing',
  'powerWarnBeacon', 'repairScanHalo', 'fuelHazardRing', 'bunkerOverwatch',
  'overclockAura', 'heroUltCrest', 'stealthRing', 'targetLock', 'siegeRing',
  'vetRing', 'auraRing', 'airShadow', 'bossRing', 'wantedRing',
];

export function createRendererGeoPool() {
  return new SharedIndicatorGeoPool(THREE);
}

export function ensureGeoPool(renderer) {
  renderer.geoPool ??= createRendererGeoPool();
  return renderer.geoPool;
}

export function getOverlayGeos(poolOrRenderer, key) {
  const pool = poolOrRenderer?.getOrCreate ? poolOrRenderer : ensureGeoPool(poolOrRenderer);
  switch (key) {
    case 'powerWarn':
      return pool.getOrCreate(key, T => ({
        diamond: new T.OctahedronGeometry(0.24, 0),
        halo: new T.RingGeometry(0.32, 0.44, 4),
      }));
    case 'repairScan':
      return pool.getOrCreate(key, T => ({
        baseRing: new T.RingGeometry(0.86, 1.0, 28),
        scanBand: new T.CylinderGeometry(0.96, 0.96, 0.16, 28, 1, true),
      }));
    case 'overclockAura':
      return pool.getOrCreate(key, T => ({
        hex: new T.RingGeometry(0.76, 0.92, 6),
        arc: new T.RingGeometry(0.96, 1.08, 12, 1, 0, Math.PI * 0.42),
      }));
    case 'fuelHazard':
      return pool.getOrCreate(key, T => ({
        rim: new T.RingGeometry(0.93, 1.0, 36),
        fill: new T.CircleGeometry(0.93, 36),
      }));
    case 'heroUlt':
      return pool.getOrCreate(key, T => ({
        outer: new T.RingGeometry(0.86, 1.0, 4),
        inner: new T.RingGeometry(0.68, 0.78, 4),
      }));
    case 'bunkerOverwatch':
      return pool.getOrCreate(key, T => ({
        rim: new T.RingGeometry(0.965, 1.0, 48),
        base: new T.RingGeometry(0.86, 1.0, 4),
      }));
    case 'debuffRing':
      return pool.getOrCreate(key, T => ({
        arc: new T.RingGeometry(0.88, 1.04, 8, 1, 0, Math.PI * 0.46),
        inner: new T.RingGeometry(0.66, 0.74, 16),
      }));
    case 'upgradeAura':
      return pool.getOrCreate(key, T => ({
        outer: new T.RingGeometry(0.86, 1.0, 8),
        inner: new T.RingGeometry(0.68, 0.78, 8),
        bolt: new T.PlaneGeometry(0.24, 0.08),
      }));
    case 'parachute':
      return pool.getOrCreate(key, T => ({
        canopy: new T.SphereGeometry(1.18, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        rim: new T.TorusGeometry(1.14, 0.055, 6, 18),
        crate: new T.BoxGeometry(0.66, 0.52, 0.66),
        cord: new T.CylinderGeometry(0.022, 0.022, 1.85, 5),
        lzRing: new T.RingGeometry(0.76, 0.96, 24),
      }));
    case 'ironShell':
      return pool.getOrCreate(key, T => ({
        dome: new T.SphereGeometry(1, 18, 12),
        ring: new T.RingGeometry(0.92, 1.06, 28),
      }));
    case 'siegePad':
      return pool.getOrCreate(key, T => ({
        ring: new T.RingGeometry(0.56, 0.72, 8),
        tick: new T.PlaneGeometry(0.28, 0.09),
      }));
    case 'superAftermath':
      return pool.getOrCreate(key, T => ({
        disc: new T.CircleGeometry(1, 40),
        ring: new T.RingGeometry(0.962, 1.0, 48),
        innerRing: new T.RingGeometry(0.555, 0.585, 40),
      }));
    case 'superSpire':
      return pool.getOrCreate(key, T => ({
        beam: new T.CylinderGeometry(0.14, 0.56, 7.2, 16, 1, true),
        core: new T.CylinderGeometry(0.035, 0.15, 7.0, 10, 1, true),
        ring: new T.TorusGeometry(1.18, 0.052, 8, 32),
        ground: new T.RingGeometry(1.32, 1.56, 36),
      }));
    case 'supportTether':
      return pool.getOrCreate(key, T => ({
        beam: new T.CylinderGeometry(0.044, 0.044, 1, 8, 1, true),
        core: new T.CylinderGeometry(0.018, 0.018, 1, 6, 1, true),
        ring: new T.RingGeometry(0.32, 0.46, 20),
      }));
    case 'crate':
      return pool.getOrCreate(key, T => ({
        box: new T.BoxGeometry(0.58, 0.48, 0.58),
        band: new T.BoxGeometry(0.62, 0.14, 0.62),
        cap: new T.BoxGeometry(0.32, 0.08, 0.32),
        ring: new T.RingGeometry(0.58, 0.72, 24),
        beacon: new T.CylinderGeometry(0.08, 0.38, 6.4, 14, 1, true),
        beaconCore: new T.CylinderGeometry(0.022, 0.08, 6.2, 8, 1, true),
        ripple: new T.RingGeometry(0.88, 1.0, 32),
        dome: new T.SphereGeometry(0.48, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
        cord: new T.CylinderGeometry(0.03, 0.30, 0.86, 5, 1, true),
      }));
    default:
      return null;
  }
}

export function evaluateFrameIndicators(renderer, w) {
  const cam = renderer.cam || {};
  const visible = renderer._indVisibleScratch || (renderer._indVisibleScratch = []);
  visible.length = 0;
  const batches = renderer.unitBatches;
  if (w?.entities) {
    for (const e of w.entities.values()) {
      if (!e || e.dead) continue;
      if (!visibleToPlayer(w, e)) continue;
      if (batches) {
        const inView = e.kind === 'unit'
          ? batches.inView(e)
          : (batches.inFrustumSphere ? batches.inFrustumSphere(e.x, 1, e.y, Math.max(e.w || 2, e.h || 2) * 1.5 + 5) : true);
        if (!inView) continue;
      }
      visible.push(e);
    }
  }
  const reg = renderer._indicatorRegistry || RED_ALERT_INDICATOR_REGISTRY;
  return reg.evaluateFrame(w, visible, {
    selection: renderer.game?.selection || null,
    focusX: cam.x ?? 0,
    focusY: cam.y ?? 0,
  });
}

export function hideEntityOverlays(rec) {
  for (const key of OVERLAY_RECORD_KEYS) {
    if (rec[key]) rec[key].visible = false;
  }
}

export function disposeEntityOverlays(renderer, rec) {
  for (const key of OVERLAY_RECORD_KEYS) {
    if (rec[key]) {
      renderer.scene.remove(rec[key]);
      renderer.disposeModel(rec[key]);
      rec[key] = null;
    }
  }
}

export function syncEntityGroundIndicators(renderer, rec, e, dt, groundY, specs) {
  const pool = ensureGeoPool(renderer);
  const t = renderer.animTime;

  // 1) Upgrade / Overcharge aura
  const upAura = specs?.upgradeAura || null;
  if (upAura) {
    if (!rec.upgradeAura) {
      const uGeos = getOverlayGeos(pool, 'upgradeAura');
      const ag = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({
        color: upAura.primaryHex, transparent: true, opacity: 0.78,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const outer = new THREE.Mesh(uGeos.outer, outerMat);
      outer.rotation.x = -Math.PI / 2;
      outer.renderOrder = 6;
      const upperMat = new THREE.MeshBasicMaterial({
        color: upAura.accentHex, transparent: true, opacity: 0.72,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const upper = new THREE.Mesh(uGeos.inner, upperMat);
      upper.rotation.x = -Math.PI / 2;
      upper.renderOrder = 7;
      const fins = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const fin = new THREE.Mesh(uGeos.bolt, upperMat);
        fin.rotation.x = -Math.PI / 2;
        fin.rotation.z = -ang;
        fin.position.set(Math.cos(ang) * 1.06, 0.008, Math.sin(ang) * 1.06);
        fin.renderOrder = 7;
        fins.add(fin);
      }
      ag.add(outer, upper, fins);
      ag.userData = { outer, upper, fins, outerMat, upperMat };
      rec.upgradeAura = ag;
      renderer.scene.add(ag);
    }
    const au = rec.upgradeAura.userData;
    const rad = rec.r * upAura.radiusMul;
    const pulse = 0.5 + 0.5 * Math.sin(t * (upAura.kind === 'overcharge' ? 9.5 : 5.4) + e.id);
    rec.upgradeAura.visible = true;
    rec.upgradeAura.position.set(e.x, groundY + 0.056, e.y);
    au.outer.scale.setScalar(rad * (0.98 + pulse * 0.04));
    au.outer.rotation.z = t * upAura.spin + e.id;
    au.outerMat.color.setHex(upAura.primaryHex);
    au.outerMat.opacity = (upAura.kind === 'overcharge' ? 0.62 : 0.54) + pulse * 0.30;
    au.fins.scale.setScalar(rad);
    au.fins.rotation.y = -t * upAura.spin * 0.65;
    au.upper.visible = upAura.elevated;
    if (upAura.elevated) {
      au.upper.position.y = upAura.kind === 'overcharge' ? Math.max(0.56, rec.topY * 0.68) : 0.28;
      au.upper.scale.setScalar(rad * (upAura.kind === 'overcharge' ? 0.78 : 0.88));
      au.upper.rotation.z = -t * (upAura.spin * 1.35) - e.id;
    }
    au.upperMat.color.setHex(upAura.accentHex);
    au.upperMat.opacity = 0.52 + pulse * 0.36;
    if (dt > 0 && (rec.upAuraSparkT = (rec.upAuraSparkT ?? 0.24) - dt) <= 0) {
      rec.upAuraSparkT = upAura.kind === 'overcharge' ? 0.14 : (upAura.level >= 2 ? 0.22 : 0.34);
      const sa = Math.random() * Math.PI * 2;
      renderer.particles?.spawn?.({
        layer: 'spark',
        x: e.x + Math.cos(sa) * rad * 0.75,
        y: groundY + (upAura.kind === 'overcharge' ? 0.48 + Math.random() * 0.55 : 0.22 + Math.random() * 0.35),
        z: e.y + Math.sin(sa) * rad * 0.75,
        vx: (Math.random() - 0.5) * 0.85,
        vy: 1.05 + Math.random() * 1.15,
        vz: (Math.random() - 0.5) * 0.85,
        life: 0.34, size: 0.11, sizeEnd: 0.02,
        col0: upAura.sparkCol0, col1: upAura.sparkCol1, alpha: 0.92,
      });
    }
  } else if (rec.upgradeAura) {
    rec.upgradeAura.visible = false;
  }

  // 2) Armor Shred / Suppressed debuff arcs
  const debuff = specs?.debuff || null;
  if (debuff) {
    if (!rec.debuffRing) {
      const dGeos = getOverlayGeos(pool, 'debuffRing');
      const dg = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: debuff.colorHex, transparent: true, opacity: 0.78,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const arcs = [];
      for (let k = 0; k < 3; k++) {
        const am = new THREE.Mesh(dGeos.arc, mat);
        am.rotation.x = -Math.PI / 2;
        am.rotation.z = (k * Math.PI * 2) / 3;
        am.renderOrder = 7;
        dg.add(am);
        arcs.push(am);
      }
      const core = new THREE.Mesh(dGeos.inner, mat);
      core.rotation.x = -Math.PI / 2;
      core.renderOrder = 7;
      dg.add(core);
      dg.userData = { mat, arcs, core };
      rec.debuffRing = dg;
      renderer.scene.add(dg);
    }
    const du = rec.debuffRing.userData;
    const rad = rec.r * debuff.radiusMul;
    const pulse = 0.5 + 0.5 * Math.sin(t * debuff.pulseHz + e.id);
    rec.debuffRing.visible = true;
    rec.debuffRing.position.set(e.x, groundY + 0.068, e.y);
    rec.debuffRing.rotation.y = t * debuff.spin + e.id;
    rec.debuffRing.scale.setScalar(rad * (0.97 + pulse * 0.06));
    du.mat.color.setHex(debuff.colorHex);
    du.mat.opacity = (debuff.shatterReady ? 0.62 : 0.48) + pulse * 0.36;
    for (let k = 0; k < du.arcs.length; k++) {
      du.arcs[k].visible = debuff.kind === 'shred' ? (k < debuff.stacks) : (k < 2);
    }
    du.core.visible = debuff.shatterReady;
    if (debuff.shatterReady && dt > 0 && (rec.shatterEmberT = (rec.shatterEmberT ?? 0.16) - dt) <= 0) {
      rec.shatterEmberT = 0.15;
      const ea = Math.random() * Math.PI * 2;
      renderer.particles?.spawn?.({
        layer: 'spark',
        x: e.x + Math.cos(ea) * rad * 0.65, y: groundY + 0.32 + Math.random() * 0.4, z: e.y + Math.sin(ea) * rad * 0.65,
        vx: Math.cos(ea) * 0.9, vy: 1.4 + Math.random() * 1.1, vz: Math.sin(ea) * 0.9,
        life: 0.32, size: 0.13, sizeEnd: 0.02, col0: 0xffe490, col1: 0xff2818, alpha: 0.96,
      });
    }
  } else if (rec.debuffRing) {
    rec.debuffRing.visible = false;
  }

  // 3) Building indicators: power warn beacon, self-repair scan halo, fuel hazard ring, bunker overwatch
  if (e.kind === 'building') {
    const pwSpec = specs?.powerWarn || null;
    if (pwSpec) {
      if (!rec.powerWarnBeacon) {
        const pGeos = getOverlayGeos(pool, 'powerWarn');
        const bg = new THREE.Group();
        const diaMat = new THREE.MeshBasicMaterial({
          color: pwSpec.colorHex, transparent: true, opacity: 0.88,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const dia = new THREE.Mesh(pGeos.diamond, diaMat);
        dia.renderOrder = 16;
        const haloMat = new THREE.MeshBasicMaterial({
          color: pwSpec.colorHex, transparent: true, opacity: 0.65,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const halo = new THREE.Mesh(pGeos.halo, haloMat);
        halo.rotation.x = -Math.PI / 2;
        halo.renderOrder = 15;
        bg.add(dia, halo);
        bg.userData = { dia, halo, diaMat, haloMat };
        rec.powerWarnBeacon = bg;
        renderer.scene.add(bg);
      }
      const pu = rec.powerWarnBeacon.userData;
      const pulse = 0.5 + 0.5 * Math.sin(t * pwSpec.pulseHz + e.id);
      const lift = rec.topY + 0.58 + Math.sin(t * 4.5 + e.id) * pwSpec.bobAmp;
      rec.powerWarnBeacon.visible = true;
      rec.powerWarnBeacon.position.set(e.x, groundY + lift, e.y);
      pu.dia.rotation.y = t * 2.6 + e.id;
      pu.dia.scale.setScalar(0.92 + pulse * 0.18);
      pu.diaMat.color.setHex(pwSpec.colorHex);
      pu.diaMat.opacity = (pwSpec.kind === 'powered_off' ? 0.52 : 0.72) + pulse * 0.26;
      pu.halo.rotation.z = -t * 1.8;
      pu.halo.scale.setScalar(0.95 + pulse * 0.28);
      pu.haloMat.color.setHex(pwSpec.colorHex);
      pu.haloMat.opacity = (pwSpec.kind === 'powered_off' ? 0.30 : 0.50) + pulse * 0.34;
    } else if (rec.powerWarnBeacon) {
      rec.powerWarnBeacon.visible = false;
    }

    const repSpec = specs?.repairHalo || null;
    if (repSpec) {
      if (!rec.repairScanHalo) {
        const rGeos = getOverlayGeos(pool, 'repairScan');
        const rg = new THREE.Group();
        const baseMat = new THREE.MeshBasicMaterial({
          color: repSpec.colorHex, transparent: true, opacity: 0.58,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const base = new THREE.Mesh(rGeos.baseRing, baseMat);
        base.rotation.x = -Math.PI / 2;
        base.renderOrder = 12;
        const scanMat = new THREE.MeshBasicMaterial({
          color: repSpec.scanHex, transparent: true, opacity: 0.55,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const scan = new THREE.Mesh(rGeos.scanBand, scanMat);
        scan.renderOrder = 14;
        rg.add(base, scan);
        rg.userData = { base, scan, baseMat, scanMat };
        rec.repairScanHalo = rg;
        renderer.scene.add(rg);
      }
      const ru = rec.repairScanHalo.userData;
      const phase = (t * repSpec.sweepHz + (e.id % 7) * 0.14) % 1;
      const sweepY = 0.14 + phase * (rec.topY + 0.16);
      const edgeFade = Math.sin(phase * Math.PI);
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2 + e.id);
      rec.repairScanHalo.visible = true;
      rec.repairScanHalo.position.set(e.x, groundY + 0.08, e.y);
      ru.base.scale.setScalar(repSpec.radius * (0.98 + pulse * 0.04));
      ru.base.rotation.z = t * 0.7;
      ru.baseMat.opacity = 0.44 + pulse * 0.28;
      ru.scan.position.y = sweepY;
      ru.scan.scale.set(repSpec.radius * 0.94, 1.0, repSpec.radius * 0.94);
      ru.scanMat.opacity = 0.20 + edgeFade * 0.58;
    } else if (rec.repairScanHalo) {
      rec.repairScanHalo.visible = false;
    }

    const fhSpec = specs?.fuelHazard || null;
    if (fhSpec) {
      if (!rec.fuelHazardRing) {
        const fGeos = getOverlayGeos(pool, 'fuelHazard');
        const fg = new THREE.Group();
        const rimMat = new THREE.MeshBasicMaterial({
          color: fhSpec.colorHex, transparent: true, opacity: 0.72,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const rim = new THREE.Mesh(fGeos.rim, rimMat);
        rim.rotation.x = -Math.PI / 2;
        rim.renderOrder = 10;
        const fillMat = new THREE.MeshBasicMaterial({
          color: fhSpec.innerHex, transparent: true, opacity: 0.14,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const fill = new THREE.Mesh(fGeos.fill, fillMat);
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 9;
        fg.add(fill, rim);
        fg.userData = { rim, fill, rimMat, fillMat };
        rec.fuelHazardRing = fg;
        renderer.scene.add(fg);
      }
      const fu = rec.fuelHazardRing.userData;
      const pulse = 0.5 + 0.5 * Math.sin(t * fhSpec.pulseHz + e.id);
      rec.fuelHazardRing.visible = true;
      rec.fuelHazardRing.position.set(e.x, groundY + 0.065, e.y);
      rec.fuelHazardRing.scale.setScalar(fhSpec.radius * (0.97 + pulse * 0.04));
      fu.rimMat.color.setHex(fhSpec.colorHex);
      fu.rimMat.opacity = (fhSpec.kind === 'critical' ? 0.58 : 0.42) + pulse * 0.36;
      fu.fillMat.color.setHex(fhSpec.innerHex);
      fu.fillMat.opacity = (fhSpec.kind === 'critical' ? 0.14 : 0.08) + pulse * 0.10;
    } else if (rec.fuelHazardRing) {
      rec.fuelHazardRing.visible = false;
    }

    const bkSpec = specs?.bunkerOverwatch || null;
    if (bkSpec) {
      if (!rec.bunkerOverwatch) {
        const bGeos = getOverlayGeos(pool, 'bunkerOverwatch');
        const bg = new THREE.Group();
        const rimMat = new THREE.MeshBasicMaterial({
          color: bkSpec.colorHex, transparent: true, opacity: 0.48,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const rim = new THREE.Mesh(bGeos.rim, rimMat);
        rim.rotation.x = -Math.PI / 2;
        rim.renderOrder = 8;
        const baseMat = new THREE.MeshBasicMaterial({
          color: bkSpec.baseHex, transparent: true, opacity: 0.72,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const base = new THREE.Mesh(bGeos.base, baseMat);
        base.rotation.x = -Math.PI / 2;
        base.renderOrder = 10;
        bg.add(rim, base);
        bg.userData = { rim, base, rimMat, baseMat };
        rec.bunkerOverwatch = bg;
        renderer.scene.add(bg);
      }
      const bu = rec.bunkerOverwatch.userData;
      const pulse = 0.5 + 0.5 * Math.sin(t * (bkSpec.hostile ? 5.8 : 3.2) + e.id);
      rec.bunkerOverwatch.visible = true;
      rec.bunkerOverwatch.position.set(e.x, groundY + 0.06, e.y);
      bu.rim.scale.setScalar(bkSpec.radius);
      bu.rimMat.color.setHex(bkSpec.colorHex);
      bu.rimMat.opacity = (bkSpec.hostile ? 0.34 : 0.22) + pulse * (bkSpec.hostile ? 0.32 : 0.16);
      bu.base.scale.setScalar(1.75 + pulse * 0.08);
      bu.base.rotation.z = t * 0.5;
      bu.baseMat.color.setHex(bkSpec.baseHex);
      bu.baseMat.opacity = 0.48 + pulse * 0.30;
    } else if (rec.bunkerOverwatch) {
      rec.bunkerOverwatch.visible = false;
    }
  }
}

export function syncUnitTacticalRings(renderer, rec, e, dt, groundY, specs) {
  const pool = ensureGeoPool(renderer);
  const t = renderer.animTime;

  // Siege anchor pad
  if (e.sieged) {
    if (!rec.siegeRing) {
      const sg = new THREE.Group();
      const sGeos = getOverlayGeos(pool, 'siegePad');
      const baseM = new THREE.Mesh(
        sGeos.ring,
        new THREE.MeshBasicMaterial({ color: 0xffbe4d, side: THREE.DoubleSide, transparent: true, opacity: 0.84, depthWrite: false }),
      );
      baseM.rotation.x = -Math.PI / 2;
      baseM.renderOrder = 6;
      sg.add(baseM);
      const tickMat = new THREE.MeshBasicMaterial({ color: 0xffe88c, side: THREE.DoubleSide, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false });
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const tk = new THREE.Mesh(sGeos.tick, tickMat);
        tk.rotation.x = -Math.PI / 2;
        tk.rotation.z = -ang;
        tk.position.set(Math.cos(ang) * 0.84, 0.008, Math.sin(ang) * 0.84);
        tk.renderOrder = 7;
        sg.add(tk);
      }
      sg.userData = { baseM, tickMat };
      rec.siegeRing = sg;
      renderer.scene.add(sg);
    }
    rec.siegeRing.visible = true;
    rec.siegeRing.position.set(e.x, groundY + 0.058, e.y);
    rec.siegeRing.rotation.y = t * 0.32;
    rec.siegeRing.userData.tickMat.opacity = 0.78 + 0.22 * Math.sin(t * 5.2 + e.id);
  } else if (rec.siegeRing) {
    rec.siegeRing.visible = false;
  }

  if (e.kind !== 'unit') return;

  // Overclock / Tactical Surge hex aura (budget-governed)
  const ocSpec = specs?.overclock || null;
  if (ocSpec) {
    if (!rec.overclockAura) {
      const oGeos = getOverlayGeos(pool, 'overclockAura');
      const og = new THREE.Group();
      const hexMat = new THREE.MeshBasicMaterial({
        color: ocSpec.colorHex, transparent: true, opacity: 0.62,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const hex = new THREE.Mesh(oGeos.hex, hexMat);
      hex.rotation.x = -Math.PI / 2;
      hex.renderOrder = 11;
      const arcMat = new THREE.MeshBasicMaterial({
        color: ocSpec.arcHex, transparent: true, opacity: 0.78,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const arc1 = new THREE.Mesh(oGeos.arc, arcMat);
      arc1.rotation.x = -Math.PI / 2;
      arc1.renderOrder = 12;
      const arc2 = new THREE.Mesh(oGeos.arc, arcMat);
      arc2.rotation.x = -Math.PI / 2;
      arc2.rotation.z = Math.PI;
      arc2.renderOrder = 12;
      og.add(hex, arc1, arc2);
      og.userData = { hex, arc1, arc2, hexMat, arcMat };
      rec.overclockAura = og;
      renderer.scene.add(og);
    }
    const ou = rec.overclockAura.userData;
    const pulse = 0.5 + 0.5 * Math.sin(t * 8.0 + e.id);
    const liftY = UNITS[e.type]?.fly ? Math.max(0.08, (e.alt || 1.2) * 0.14) : 0.075;
    rec.overclockAura.visible = true;
    rec.overclockAura.position.set(e.x, groundY + liftY, e.y);
    rec.overclockAura.scale.setScalar(ocSpec.radius * (0.96 + pulse * 0.08));
    ou.hex.rotation.z = t * 0.9;
    ou.arc1.rotation.z = -t * ocSpec.spinSpeed;
    ou.arc2.rotation.z = -t * ocSpec.spinSpeed + Math.PI;
    ou.hexMat.color.setHex(ocSpec.colorHex);
    ou.hexMat.opacity = 0.42 + pulse * 0.28;
    ou.arcMat.color.setHex(ocSpec.arcHex);
    ou.arcMat.opacity = 0.55 + pulse * 0.35;
  } else if (rec.overclockAura) {
    rec.overclockAura.visible = false;
  }

  // Hero Ultimate Ready diamond crest (budget-governed)
  const huSpec = specs?.heroUlt || null;
  if (huSpec) {
    if (!rec.heroUltCrest) {
      const hGeos = getOverlayGeos(pool, 'heroUlt');
      const hg = new THREE.Group();
      const outMat = new THREE.MeshBasicMaterial({
        color: huSpec.colorHex, transparent: true, opacity: 0.70,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const outer = new THREE.Mesh(hGeos.outer, outMat);
      outer.rotation.x = -Math.PI / 2;
      outer.renderOrder = 11;
      const inMat = new THREE.MeshBasicMaterial({
        color: huSpec.starHex, transparent: true, opacity: 0.80,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const inner = new THREE.Mesh(hGeos.inner, inMat);
      inner.rotation.x = -Math.PI / 2;
      inner.rotation.z = Math.PI / 4;
      inner.renderOrder = 12;
      hg.add(outer, inner);
      hg.userData = { outer, inner, outMat, inMat };
      rec.heroUltCrest = hg;
      renderer.scene.add(hg);
    }
    const hu = rec.heroUltCrest.userData;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.8 + e.id);
    const liftY = UNITS[e.type]?.fly ? Math.max(0.08, (e.alt || 1.2) * 0.14) : 0.068;
    rec.heroUltCrest.visible = true;
    rec.heroUltCrest.position.set(e.x, groundY + liftY, e.y);
    rec.heroUltCrest.scale.setScalar(huSpec.radius * (0.97 + pulse * 0.06));
    hu.outer.rotation.z = t * 0.85;
    hu.inner.rotation.z = -t * 1.15 + Math.PI / 4;
    hu.outMat.color.setHex(huSpec.colorHex);
    hu.outMat.opacity = 0.44 + pulse * 0.30;
    hu.inMat.color.setHex(huSpec.starHex);
    hu.inMat.opacity = 0.54 + pulse * 0.34;
  } else if (rec.heroUltCrest) {
    rec.heroUltCrest.visible = false;
  }

  if (e.overclock > 0 && (rec.ocT = (rec.ocT ?? 0) - dt) <= 0) {
    rec.ocT = 0.14;
    renderer.particles.spawn({
      x: e.x + (Math.random() - 0.5) * 0.5, y: groundY + 0.32, z: e.y + (Math.random() - 0.5) * 0.5,
      vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4,
      life: 0.28, size: 0.11, sizeEnd: 0.02, col0: 0xffe484, col1: 0xff8c24, alpha: 0.9,
    });
  }
}

export function syncEntityIronCurtain(renderer, rec, e, dt, gy, ud) {
  const ironSpec = computeIronCurtainVisualSpec(e);
  if (ironSpec) {
    renderer.flashEntity(rec, 0.26 + Math.sin(renderer.animTime * 10) * 0.08, 'iron');
    if (!rec.ironShell) {
      const iGeos = getOverlayGeos(renderer, 'ironShell');
      const ig = new THREE.Group();
      const rad = Math.max(0.75, rec.r * 1.18);
      const shell = new THREE.Mesh(
        iGeos.dome,
        new THREE.MeshBasicMaterial({
          color: ironSpec.shellHex, transparent: true, opacity: 0.24,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      shell.scale.set(rad, Math.max(0.55, rec.topY * 0.72), rad);
      shell.position.y = Math.max(0.35, rec.topY * 0.48);
      shell.renderOrder = 10;
      const wire = new THREE.Mesh(
        iGeos.dome,
        new THREE.MeshBasicMaterial({
          color: ironSpec.wireHex, transparent: true, opacity: 0.32,
          wireframe: true, blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      wire.scale.set(rad * 1.04, Math.max(0.58, rec.topY * 0.76), rad * 1.04);
      wire.position.y = shell.position.y;
      wire.renderOrder = 11;
      const halo = new THREE.Mesh(
        iGeos.ring,
        new THREE.MeshBasicMaterial({
          color: ironSpec.ringHex, transparent: true, opacity: 0.68,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.scale.setScalar(rad * 1.08);
      halo.position.y = 0.08;
      halo.renderOrder = 8;
      ig.add(shell, wire, halo);
      ig.userData = { shell, wire, halo };
      rec.group.add(ig);
      rec.ironShell = ig;
    }
    const iu = rec.ironShell.userData;
    const p = 0.78 + 0.22 * Math.sin(renderer.animTime * 9.5 + e.id);
    rec.ironShell.visible = true;
    iu.shell.material.color.setHex(ironSpec.shellHex);
    iu.shell.material.opacity = 0.22 * p;
    iu.wire.material.color.setHex(ironSpec.wireHex);
    iu.wire.material.opacity = 0.34 * p;
    iu.wire.rotation.y = renderer.animTime * 1.35 + e.id;
    iu.halo.material.color.setHex(ironSpec.ringHex);
    iu.halo.material.opacity = 0.68 * p;
    iu.halo.rotation.z = -renderer.animTime * 1.8;
    if (dt > 0 && (rec.ironSparkT = (rec.ironSparkT ?? 0) - dt) <= 0) {
      rec.ironSparkT = 0.12 + Math.random() * 0.08;
      const a = Math.random() * Math.PI * 2;
      const sr = Math.max(0.5, rec.r * 0.9);
      renderer.particles?.spawn?.({
        layer: 'spark',
        x: e.x + Math.cos(a) * sr, y: gy + 0.25 + Math.random() * 0.45, z: e.y + Math.sin(a) * sr,
        vx: -Math.sin(a) * 1.4, vy: 1.2 + Math.random() * 1.2, vz: Math.cos(a) * 1.4,
        life: 0.36, size: 0.16, sizeEnd: 0.02,
        col0: ironSpec.sparkCol0, col1: ironSpec.sparkCol1, alpha: 0.94, grav: -1.6,
      });
    }
  } else {
    if (rec.ironShell) rec.ironShell.visible = false;
    if (e.flash > 0) {
      const hit = Math.min(1, e.flash / 4);
      // P0-A: 二次方锐衰减瞬间动能闪白（0.56 峰度兼顾清晰打击感与炮塔细节，避免 Bloom 过曝白块）
      renderer.flashEntity(rec, hit * hit * (ud.airframe ? 0.44 : 0.56), rec.paint);
    } else if (rec.flashed) {
      renderer.flashEntity(rec, 0);
    }
  }
}
