// Dune: Spice Frontier — Pure 3D Desert Battlefield Renderer
// Powered strictly by vendor Three.js + L2 `src/engine/render3d/index.js` + L2 `FxRegistry` / `IndicatorRegistry` / `TetherRegistry`.
// ZERO Red Alert imports (`src/render/`, `src/sim/`, `src/data/`, `src/config.js`).

import * as THREE from '../../vendor/three.module.min.js';
import {
  RtsCameraController,
  GroundDecalBatch,
  Particles,
  optimizeStaticMeshes,
  createWorldFog,
  updateWorldFog,
  applyWorldFog,
  disposeWorldFog,
  fbm,
  smoothstep,
  disposeObject3D,
  InstancedModelBatcher,
} from '../../src/engine/render3d/index.js';
import { createFxRegistry } from '../../src/engine/simCore.js';
import { DUNE_TILES, DUNE_FACTIONS, DUNE_UNITS, DUNE_CAPABILITIES } from './duneData.js';

const SIDE_HEX = {
  atreides: { main: 0x38bdf8, dark: 0x0c4a6e, accent: 0xfbbf24 },
  harkonnen: { main: 0xf87171, dark: 0x7f1d1d, accent: 0xf97316 },
};

function makeCraterTex() {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([32, 20, 12, 220]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(18, 10, 6, 0.95)');
  g.addColorStop(0.45, 'rgba(48, 26, 12, 0.80)');
  g.addColorStop(0.70, 'rgba(185, 120, 52, 0.55)');
  g.addColorStop(0.86, 'rgba(92, 54, 24, 0.30)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(251, 191, 36, 0.25)';
  x.lineWidth = 3;
  x.beginPath();
  x.arc(64, 64, 42, 0, Math.PI * 2);
  x.stroke();
  return new THREE.CanvasTexture(c);
}

function desertHeightAt(world, x, z) {
  const tx = Math.max(0, Math.min(world.w - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(world.h - 1, Math.floor(z)));
  const t = world.tileAt(tx, ty);
  const noiseRipple = (fbm(x * 0.14, z * 0.14, 17) - 0.5) * 0.24;
  const dune = 0.11 * Math.sin(x * 0.24 + z * 0.16) + noiseRipple;
  if (t === DUNE_TILES.ROCK) {
    return world._isRockShelf(tx, ty) ? 0.36 : 1.92 + smoothstep(0.0, 0.25, Math.max(0, dune + 0.12)) * 0.42;
  }
  if (t === DUNE_TILES.SPICE) {
    return 0.12 + dune * 0.45;
  }
  return Math.max(0.02, 0.10 + dune);
}

function buildDuneModelTemplate(kind, type, side) {
  const pal = SIDE_HEX[side] || SIDE_HEX.atreides;
  let _hullMat = null, _trimMat = null, _steelMat = null, _glowMat = null;
  const hullMat = () => (_hullMat ??= new THREE.MeshStandardMaterial({ color: pal.dark, roughness: 0.58, metalness: 0.42 }));
  const trimMat = () => (_trimMat ??= new THREE.MeshStandardMaterial({ color: pal.main, roughness: 0.38, metalness: 0.55 }));
  const steelMat = () => (_steelMat ??= new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.65 }));
  const glowMat = () => (_glowMat ??= new THREE.MeshStandardMaterial({
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  }));

  const root = new THREE.Group();
  if (kind === 'building') {
    if (type === 'sietch_citadel') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.65, 2.65), steelMat());
      base.position.y = 0.325;
      const keep = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 0.95, 6), hullMat());
      keep.position.y = 1.05;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), trimMat());
      dome.position.y = 1.48;
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.55, 8), glowMat());
      beacon.position.set(0, 1.92, 0);
      const dish = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.22), trimMat());
      dish.name = 'radar_dish';
      dish.position.set(0, 2.22, 0);
      root.add(base, keep, dome, beacon, dish);
    } else {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.55, 1.82), steelMat());
      base.position.y = 0.275;
      const bay = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.68, 1.15), hullMat());
      bay.position.set(0, 0.85, -0.1);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 1.2), trimMat());
      roof.position.set(0, 1.22, -0.1);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.18, 0.16), glowMat());
      strip.position.set(0, 0.72, 0.52);
      root.add(base, bay, roof, strip);
    }
  } else if (type === 'spice_crawler') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.36, 0.72), hullMat());
    chassis.position.y = 0.28;
    const tracksL = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.22, 0.16), steelMat());
    tracksL.position.set(0, 0.14, 0.38);
    const tracksR = tracksL.clone();
    tracksR.position.z = -0.38;
    const hopper = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.54), glowMat());
    hopper.position.set(-0.14, 0.56, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.44), trimMat());
    cab.position.set(0.36, 0.52, 0);
    root.add(chassis, tracksL, tracksR, hopper, cab);
  } else if (type === 'sonic_tank') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.30, 0.68), hullMat());
    hull.position.y = 0.24;
    const treadsL = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.20, 0.16), steelMat());
    treadsL.position.set(0, 0.12, 0.36);
    const treadsR = treadsL.clone();
    treadsR.position.z = -0.36;
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.24, 8), trimMat());
    turret.position.set(-0.05, 0.48, 0);
    const dish = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.26, 10, 1, true), glowMat());
    dish.rotation.z = Math.PI * 0.5;
    dish.position.set(0.36, 0.52, 0);
    root.add(hull, treadsL, treadsR, turret, dish);
  } else if (type === 'ornithopter') {
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.05, 7), trimMat());
    body.rotation.z = -Math.PI * 0.5;
    body.position.y = 0.22;
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), glowMat());
    canopy.position.set(0.24, 0.28, 0);
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.95), steelMat());
    wingL.name = 'wing_L';
    wingL.position.set(0.05, 0.28, 0.52);
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.95), steelMat());
    wingR.name = 'wing_R';
    wingR.position.set(0.05, 0.28, -0.52);
    root.add(body, canopy, wingL, wingR);
  } else if (type === 'raider_buggy') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.22, 0.48), hullMat());
    hull.position.y = 0.22;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.34), trimMat());
    nose.position.set(0.24, 0.34, 0);
    const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.48, 6), glowMat());
    gun.rotation.z = -Math.PI * 0.5;
    gun.position.set(0.45, 0.34, 0);
    root.add(hull, nose, gun);
  } else {
    // Sand Trooper squad (pair of armored infantry)
    for (const off of [-0.18, 0.18]) {
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.36, 7), trimMat());
      torso.position.set(0, 0.22, off);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 7, 6), glowMat());
      head.position.set(0.02, 0.46, off);
      root.add(torso, head);
    }
  }

  root.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  // L2 Static Mesh Batching: collapses static parts per unit/building while keeping animated wings/radar intact!
  optimizeStaticMeshes(root, { dynamicNamePattern: /wing|radar_dish/i });
  return root;
}

function createDune3dFxRegistry() {
  const shotGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
  shotGeo.rotateX(Math.PI * 0.5);
  const ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);
  ringGeo.rotateX(-Math.PI * 0.5);
  const wormSegGeo = new THREE.TorusGeometry(0.95, 0.32, 8, 18);
  wormSegGeo.rotateX(Math.PI * 0.5);

  const reg = createFxRegistry({
    shot: {
      init(ren, fx) {
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(fx.color || '#38bdf8'),
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const m = new THREE.Mesh(shotGeo, mat);
        const y1 = ren.groundAt(fx.x1, fx.y1) + 0.55;
        const y2 = ren.groundAt(fx.x2, fx.y2) + 0.45;
        const p1 = new THREE.Vector3(fx.x1, y1, fx.y1);
        const p2 = new THREE.Vector3(fx.x2, y2, fx.y2);
        const len = Math.max(0.2, p1.distanceTo(p2));
        m.position.copy(p1).lerp(p2, 0.5);
        m.scale.set((fx.width || 2) * 0.45, (fx.width || 2) * 0.45, len);
        m.lookAt(p2);
        ren.fxGroup.add(m);
        fx._mesh = m;
      },
      update(_ren, fx) {
        if (!fx._mesh) return;
        fx._mesh.material.opacity = Math.max(0, fx.ttl / fx.max);
      },
      dispose(ren, fx) {
        if (!fx._mesh) return;
        ren.fxGroup.remove(fx._mesh);
        fx._mesh.material.dispose();
        fx._mesh = null;
      },
    },

    sonicRing: {
      init(ren, fx) {
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(fx.color || '#38bdf8'),
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const m = new THREE.Mesh(ringGeo, mat);
        m.position.set(fx.x, ren.groundAt(fx.x, fx.y) + 0.14, fx.y);
        ren.fxGroup.add(m);
        fx._mesh = m;
      },
      update(_ren, fx) {
        if (!fx._mesh) return;
        const k = 1 - fx.ttl / fx.max;
        const r = 0.45 + k * (fx.r || 2.0);
        fx._mesh.scale.setScalar(r);
        fx._mesh.material.opacity = Math.max(0, (fx.ttl / fx.max) * 0.85);
      },
      dispose(ren, fx) {
        if (!fx._mesh) return;
        ren.fxGroup.remove(fx._mesh);
        fx._mesh.material.dispose();
        fx._mesh = null;
      },
    },

    wormBreach: {
      init(ren, fx) {
        // Dramatic emerging Shai-Hulud segmented sandworm maw + swirling golden sand vortex
        const g = new THREE.Group();
        g.position.set(fx.x, ren.groundAt(fx.x, fx.y) + 0.05, fx.y);
        const bodyMat = new THREE.MeshStandardMaterial({
          color: 0x7c4a21,
          emissive: 0x451a03,
          emissiveIntensity: 0.45,
          roughness: 0.78,
        });
        const mawMat = new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        });
        for (let i = 0; i < 4; i++) {
          const seg = new THREE.Mesh(wormSegGeo, bodyMat);
          seg.position.y = 0.25 + i * 0.48;
          seg.scale.setScalar(1.35 - i * 0.14);
          g.add(seg);
        }
        const vortex = new THREE.Mesh(ringGeo, mawMat);
        vortex.position.y = 0.12;
        vortex.scale.setScalar(fx.r || 2.8);
        g.add(vortex);
        g.userData = { bodyMat, mawMat, vortex };
        ren.fxGroup.add(g);
        fx._mesh = g;
      },
      update(_ren, fx, { dt = 0.016, paused = false } = {}) {
        const g = fx._mesh;
        if (!g) return;
        const k = 1 - fx.ttl / fx.max;
        const emerge = Math.sin(Math.min(1, k) * Math.PI);
        g.scale.set(0.85 + emerge * 0.45, 0.25 + emerge * 1.35, 0.85 + emerge * 0.45);
        if (!paused && dt > 0) g.rotation.y += dt * 3.6;
        if (g.userData.vortex) {
          g.userData.vortex.scale.setScalar((fx.r || 2.8) * (0.65 + k * 0.6));
          g.userData.mawMat.opacity = Math.max(0, (1 - k) * 0.92);
        }
      },
      dispose(ren, fx) {
        const g = fx._mesh;
        if (!g) return;
        ren.fxGroup.remove(g);
        g.userData?.bodyMat?.dispose?.();
        g.userData?.mawMat?.dispose?.();
        fx._mesh = null;
      },
    },
  });
  reg.disposeGeos = () => {
    shotGeo.dispose();
    ringGeo.dispose();
    wormSegGeo.dispose();
  };
  return reg;
}

export class DuneRenderer3D {
  constructor(canvas, overlayCanvas, world, {
    qualityTier = 'medium',
    indicators,
    tethers,
  }) {
    this.canvas = canvas;
    this.overlay = overlayCanvas;
    this.octx = overlayCanvas?.getContext('2d') || null;
    this.world = world;
    this.indicators = indicators;
    this.tethers = tethers;
    this.revealFog = false;
    this.time = 0;
    this._lastFogVersion = -1;
    this._lastSpiceVersion = -1;
    this._lastDustTick = -1;
    this._lastRevealFog = null;
    this._tmpP1 = new THREE.Vector3();
    this._tmpP2 = new THREE.Vector3();
    this._tmpM = new THREE.Matrix4();
    this._tmpQ = new THREE.Quaternion();
    this._tmpS = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._aliveIds = new Set();
    this._liveFx = new Set();
    this._visibleEntities = [];

    const width = canvas.clientWidth || 1080;
    const height = canvas.clientHeight || 560;
    this.width = width;
    this.height = height;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: qualityTier !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityTier === 'high' ? 2 : 1.5));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = qualityTier !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    if (this.overlay) {
      this.overlay.width = width;
      this.overlay.height = height;
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x140e09);
    this.scene.fog = new THREE.FogExp2(0x1f150c, 0.0085);

    this.cam3 = new THREE.PerspectiveCamera(44, width / height, 0.5, 220);
    this.camCtrl = new RtsCameraController(this.cam3, {
      x: world.w * 0.46,
      y: world.h * 0.52,
      dist: 34,
      yaw: 0.10,
    }, {
      baseFov: 44,
      horizRatio: 0.56,
      elevRatio: 0.88,
      minDist: 14,
      maxDist: 56,
    });
    this.camCtrl.snap();
    this.camCtrl.update(0);

    // Desert lighting rig
    const hemi = new THREE.HemisphereLight(0xffdfb0, 0x3b2412, 0.95);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe0a8, 2.35);
    sun.position.set(16, 36, 12);
    sun.castShadow = qualityTier !== 'low';
    const smSize = qualityTier === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(smSize, smSize);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 110;
    sun.shadow.camera.left = -36;
    sun.shadow.camera.right = 36;
    sun.shadow.camera.top = 36;
    sun.shadow.camera.bottom = -36;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x60a5fa, 0.42);
    rim.position.set(-22, 18, -18);
    this.scene.add(rim);

    // L2 World-Space GPU Fog-of-War
    this.worldFog = createWorldFog(world, {
      scale: 2,
      resolveFogGrid: w => ({ grid: w.fog, fullReveal: this.revealFog }),
    });

    // L2 GPU Instanced Ground Decals (Sandworm breach craters)
    this.craterTex = makeCraterTex();
    this.craterBatch = new GroundDecalBatch(this.scene, {
      capacity: 32,
      map: this.craterTex,
      width: 1,
      height: 1,
      opacity: 0.92,
      renderOrder: 2,
      applyMaterialHook: mat => applyWorldFog(mat, this.worldFog.uniforms, { instanceAlpha: true }),
    });

    // L2 3D Particle System
    this.particles = new Particles(this.scene, qualityTier === 'low' ? 0.5 : 0.85);
    this.particles.setCamera(this.cam3);
    this.particles.setTerrainHeightFn((x, z) => this.groundAt(x, z));
    this.particles.setDustPalette(0xd49b54, 0x6b451c, 0.34);
    this.particles.setViewScale(height * this.renderer.getPixelRatio(), 44);

    // L2 3D FxRegistry
    this.fxReg = createDune3dFxRegistry();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._activeFx = new Set();

    // Dynamic entity, L2 multi-part instanced unit batching, indicator, tether & thumper containers
    this.entityGroup = new THREE.Group();
    this.scene.add(this.entityGroup);
    this.entityMeshes = new Map();
    this._templates = new Map();
    this.unitBatches = new InstancedModelBatcher(this.scene);

    this.ringGroup = new THREE.Group();
    this.scene.add(this.ringGroup);
    this._ringPool = [];
    this._ringGeo = new THREE.RingGeometry(0.84, 1.0, 24);
    this._ringGeo.rotateX(-Math.PI * 0.5);

    this.tetherGroup = new THREE.Group();
    this.scene.add(this.tetherGroup);
    this._tetherPool = [];
    this._tetherGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 6);
    this._tetherGeo.rotateX(Math.PI * 0.5);

    // Thumper 3D decoy beacon
    this.thumperMesh = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.16, 0.95, 8),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.8 }),
    );
    post.position.y = 0.48;
    const pulseRing = new THREE.Mesh(
      this._ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    );
    pulseRing.position.y = 0.14;
    this.thumperMesh.add(post, pulseRing);
    this.thumperMesh.userData.pulseRing = pulseRing;
    this.thumperMesh.visible = false;
    this.scene.add(this.thumperMesh);

    this._buildTerrain(world);
    this._buildSpiceCrystals(world);
  }

  groundAt(x, z) {
    return desertHeightAt(this.world, x, z);
  }

  resize() {
    const w = this.canvas?.clientWidth || 0;
    const h = this.canvas?.clientHeight || 0;
    if (!(w > 0 && h > 0)) return;
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    if (this.overlay) {
      this.overlay.width = w;
      this.overlay.height = h;
    }
    this.camCtrl.setAspect(w, h);
    this.particles.setViewScale(h * this.renderer.getPixelRatio(), this.cam3.fov);
  }

  setWorld(world) {
    this.world = world;
    this._lastFogVersion = -1;
    this._lastSpiceVersion = -1;
    this._lastDustTick = -1;
    // Clear old entity meshes, instanced unit batches, crater decals & active FX cleanly
    for (const entry of this.entityMeshes.values()) this.entityGroup.remove(entry.group);
    this.entityMeshes.clear();
    this.unitBatches?.flush?.();
    for (const fx of this._activeFx) this.fxReg.dispose(this, fx);
    this._activeFx.clear();
    this.craterBatch?.reset?.();
    this.particles.reset();
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh.material.dispose();
      this.terrainMesh = null;
    }
    this._buildTerrain(world);
    this._rebuildSpiceCrystals(world);
    updateWorldFog(this.worldFog, world);
  }

  _buildTerrain(world) {
    const segX = world.w * 2;
    const segZ = world.h * 2;
    const geo = new THREE.PlaneGeometry(world.w, world.h, segX, segZ);
    geo.rotateX(-Math.PI * 0.5);
    geo.translate(world.w * 0.5, 0, world.h * 0.5);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const y = desertHeightAt(world, vx, vz);
      pos.setY(i, y);

      const tx = Math.max(0, Math.min(world.w - 1, Math.floor(vx)));
      const ty = Math.max(0, Math.min(world.h - 1, Math.floor(vz)));
      const t = world.tileAt(tx, ty);
      if (t === DUNE_TILES.ROCK) {
        if (world._isRockShelf(tx, ty)) col.setHex(0x4b5563);
        else col.setHex(0x2c2925);
      } else if (t === DUNE_TILES.SPICE) {
        col.setHex(0xc2590a);
      } else {
        const ripple = Math.sin(vx * 0.7 + vz * 0.4) * 0.04;
        col.setRGB(0.76 + ripple, 0.56 + ripple * 0.8, 0.31 + ripple * 0.5);
      }
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    applyWorldFog(mat, this.worldFog.uniforms, {
      terrain: true,
      darkShade: [0.022, 0.016, 0.012],
      frontierColor: [0.22, 0.13, 0.05],
    });
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);
  }

  _buildSpiceCrystals(world) {
    this._spiceCoords = [];
    for (let y = 0; y < world.h; y++) {
      for (let x = 0; x < world.w; x++) {
        if (world.tiles[world.idx(x, y)] === DUNE_TILES.SPICE) {
          this._spiceCoords.push({ x, y, idx: world.idx(x, y) });
        }
      }
    }
    const geo = new THREE.OctahedronGeometry(0.28, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.62,
      roughness: 0.35,
      metalness: 0.25,
    });
    applyWorldFog(mat, this.worldFog.uniforms, { terrain: false });
    this.spiceMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this._spiceCoords.length));
    this.spiceMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.spiceMesh.visible = this._spiceCoords.length > 0;
    this.scene.add(this.spiceMesh);
    this._syncSpiceCrystals();
  }

  _rebuildSpiceCrystals(world) {
    if (this.spiceMesh) {
      this.scene.remove(this.spiceMesh);
      this.spiceMesh.geometry.dispose();
      this.spiceMesh.material.dispose();
      this.spiceMesh.dispose?.();
      this.spiceMesh = null;
    }
    this._buildSpiceCrystals(world);
  }

  _syncSpiceCrystals() {
    if (!this.spiceMesh || !this._spiceCoords.length) return;
    const m = this._tmpM;
    const q = this._tmpQ;
    const s = this._tmpS;
    const p = this._tmpP1;
    const up = this._tmpUp;
    for (let i = 0; i < this._spiceCoords.length; i++) {
      const c = this._spiceCoords[i];
      const amt = this.world.spice[c.idx] || 0;
      if (amt <= 0) {
        m.makeScale(0, 0, 0);
      } else {
        const sc = 0.45 + Math.min(1, amt / 380) * 0.75;
        p.set(c.x + 0.5, this.groundAt(c.x + 0.5, c.y + 0.5) + 0.14 * sc, c.y + 0.5);
        q.setFromAxisAngle(up, (c.x * 1.7 + c.y * 2.3) % 6.28);
        s.set(sc * 1.2, sc * 0.72, sc * 1.2);
        m.compose(p, q, s);
      }
      this.spiceMesh.setMatrixAt(i, m);
    }
    this.spiceMesh.instanceMatrix.needsUpdate = true;
  }

  _getEntityTemplate(kind, type, side) {
    const key = `${kind}:${type}:${side}`;
    let tpl = this._templates.get(key);
    if (!tpl) {
      tpl = buildDuneModelTemplate(kind, type, side);
      this._templates.set(key, tpl);
    }
    return tpl.clone(true);
  }

  onWormBreach(x, y, radius = 2.8) {
    this.camCtrl.addShake(0.88);
    this.camCtrl.triggerImpactPunch(1.0);
    this.craterBatch.stamp({
      x,
      y: this.groundAt(x, y) + 0.04,
      z: y,
      rotY: (x * 1.3 + y * 0.7) % (Math.PI * 2),
      sx: radius * 2.2,
      sz: radius * 2.2,
      alpha: 0.92,
    });
    this.particles.explosion(x, y, 1.55);
    this.particles.ring(x, y, 0.4, radius * 1.45, 0xfbbf24, 0.65);
  }

  onSpiceDeposited(x, y) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.particles.spawn({
        layer: 'spark',
        x: x + Math.cos(a) * 0.4,
        y: this.groundAt(x, y) + 0.85,
        z: y + Math.sin(a) * 0.4,
        vx: Math.cos(a) * 1.1,
        vy: 1.8 + (i % 3) * 0.5,
        vz: Math.sin(a) * 1.1,
        life: 0.55,
        size: 0.24,
        sizeEnd: 0.05,
        col0: 0xfef08a,
        col1: 0xd97706,
        alpha: 0.95,
        grav: -2.4,
      });
    }
  }

  onEntityKilled(x, y, isBuilding = false) {
    this.particles.explosion(x, y, isBuilding ? 1.5 : 0.72);
    if (isBuilding) this.camCtrl.addShake(0.55);
  }

  screenToTile(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return this.camCtrl.screenToWorld(px, py, rect.width, rect.height, { groundY: 0.15 });
  }

  _acquireRing(idx) {
    let m = this._ringPool[idx];
    if (!m) {
      m = new THREE.Mesh(
        this._ringGeo,
        new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      );
      this.ringGroup.add(m);
      this._ringPool.push(m);
    }
    m.visible = true;
    return m;
  }

  _acquireTether(idx) {
    let m = this._tetherPool[idx];
    if (!m) {
      m = new THREE.Mesh(
        this._tetherGeo,
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      this.tetherGroup.add(m);
      this._tetherPool.push(m);
    }
    m.visible = true;
    return m;
  }

  render(dt, { selection, dragBox = null, paused = false } = {}) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    const animDt = paused ? 0 : safeDt;
    this.time += animDt;

    // 1) Update L2 RtsCameraController & GPU worldFogShader
    this.camCtrl.update(safeDt, { timeSec: this.time });
    this.worldFog.uniforms.uFogTime.value = this.time;
    if (this._lastFogVersion !== this.world.fogVersion || this._lastRevealFog !== this.revealFog) {
      updateWorldFog(this.worldFog, this.world);
      this._lastFogVersion = this.world.fogVersion;
      this._lastRevealFog = this.revealFog;
    }
    if (this._lastSpiceVersion !== (this.world.spiceVersion || 0)) {
      this._syncSpiceCrystals();
      this._lastSpiceVersion = this.world.spiceVersion || 0;
    }

    // 2) Sync visible 3D entity meshes (units rendered via L2 InstancedModelBatcher!)
    this.unitBatches.setCamera(this.cam3);
    const visibleEntities = this._visibleEntities;
    visibleEntities.length = 0;
    const aliveIds = this._aliveIds;
    aliveIds.clear();
    const tickAdvanced = !paused && this.world.tickCount !== this._lastDustTick;
    if (tickAdvanced) this._lastDustTick = this.world.tickCount;
    for (const e of this.world.entities.values()) {
      if (e.dead) continue;
      aliveIds.add(e.id);
      const vis = this.revealFog || e.side === this.world.localSide
        || this.world.fog[this.world.idx(Math.floor(e.x), Math.floor(e.y))] === 2;
      let entry = this.entityMeshes.get(e.id);
      if (!entry) {
        if (e.kind === 'unit') {
          const inst = this.unitBatches.createInstance(
            `${e.type}:${e.side}`,
            () => buildDuneModelTemplate('unit', e.type, e.side),
          );
          this.entityGroup.add(inst.group);
          entry = {
            ...inst,
            wingL: inst.group.getObjectByName('wing_L'),
            wingR: inst.group.getObjectByName('wing_R'),
            radar: null,
          };
        } else {
          const group = this._getEntityTemplate(e.kind, e.type, e.side);
          this.entityGroup.add(group);
          entry = {
            group,
            wingL: null,
            wingR: null,
            radar: group.getObjectByName('radar_dish'),
          };
        }
        this.entityMeshes.set(e.id, entry);
      }
      entry.group.visible = vis;
      if (!vis) continue;
      visibleEntities.push(e);

      const gy = this.groundAt(e.x, e.y);
      const isFly = !!DUNE_UNITS[e.type]?.fly;
      const alt = isFly ? gy + 2.2 + Math.sin(this.time * 4.5 + e.id) * 0.16 : gy;
      entry.group.position.set(e.x, alt, e.y);
      if (e.kind === 'unit') {
        entry.group.rotation.y = -(e.dir || 0);
        if (entry.wingL && entry.wingR) {
          const flap = Math.sin(this.time * 28 + e.id) * 0.42;
          entry.wingL.rotation.x = flap;
          entry.wingR.rotation.x = -flap;
        }
        if (tickAdvanced && !isFly && e.path?.length && (this.world.tickCount + e.id) % 10 === 0) {
          this.particles.dust(e.x, e.y);
        }
        entry.batch?.submit(entry);
      } else if (entry.radar && !paused) {
        entry.radar.rotation.y += safeDt * 1.4;
      }
    }
    this.unitBatches.flush();
    for (const [id, entry] of this.entityMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.entityGroup.remove(entry.group);
        this.entityMeshes.delete(id);
      }
    }

    // 3) Sync Thumper 3D decoy
    if (this.world.thumper) {
      const tx = this.world.thumper.x, ty = this.world.thumper.y;
      this.thumperMesh.visible = true;
      this.thumperMesh.position.set(tx, this.groundAt(tx, ty), ty);
      const pr = this.thumperMesh.userData.pulseRing;
      if (pr) {
        const pulse = 0.65 + ((this.time * 1.6) % 1.0) * 1.65;
        pr.scale.setScalar(pulse);
        pr.material.opacity = Math.max(0.12, 1 - ((this.time * 1.6) % 1.0));
      }
    } else {
      this.thumperMesh.visible = false;
    }

    // 4) L2 Budgeted Ground Indicators + Selection Rings in 3D
    const indFrame = this.indicators.evaluateFrame(this.world, visibleEntities, {
      selection,
      focusX: this.camCtrl.view.x,
      focusY: this.camCtrl.view.y,
    });
    let ringIdx = 0;
    for (const e of visibleEntities) {
      const gy = this.groundAt(e.x, e.y) + 0.08;
      if (selection?.has(e.id)) {
        const m = this._acquireRing(ringIdx++);
        const rad = (DUNE_UNITS[e.type]?.radius || 0.55) * 1.65;
        m.position.set(e.x, gy, e.y);
        m.scale.setScalar(rad);
        m.material.color.setHex(0x67e8f9);
        m.material.opacity = 0.92;
      }
      const specMap = indFrame.specsByEntity.get(e.id);
      if (specMap) {
        for (const spec of Object.values(specMap)) {
          const m = this._acquireRing(ringIdx++);
          const pulse = spec.pulse ? (1 + Math.sin(this.time * 8) * 0.14) : 1;
          m.position.set(e.x, gy + 0.03, e.y);
          m.scale.setScalar((spec.radius || 1.0) * pulse);
          m.material.color.set(spec.color || '#fbbf24');
          m.material.opacity = 0.82;
        }
      }
    }
    for (let i = ringIdx; i < this._ringPool.length; i++) this._ringPool[i].visible = false;

    // 5) L2 Tether Beams (Spice transfer links) in 3D
    const links = this.tethers.collect(this.world);
    const p1 = this._tmpP1, p2 = this._tmpP2;
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      const m = this._acquireTether(i);
      p1.set(link.x1, this.groundAt(link.x1, link.y1) + 0.65, link.y1);
      p2.set(link.x2, this.groundAt(link.x2, link.y2) + 0.95, link.y2);
      m.position.copy(p1).lerp(p2, 0.5);
      m.scale.set(1, 1, Math.max(0.2, p1.distanceTo(p2)));
      m.lookAt(p2);
      m.material.color.set(link.color || '#fbbf24');
    }
    for (let i = links.length; i < this._tetherPool.length; i++) this._tetherPool[i].visible = false;

    // 6) L2 3D FxRegistry dispatch & lifecycle cleanup
    const liveFx = this._liveFx;
    liveFx.clear();
    for (const fx of this.world.fx) liveFx.add(fx);
    for (const old of this._activeFx) {
      if (!liveFx.has(old)) {
        this.fxReg.dispose(this, old);
        this._activeFx.delete(old);
      }
    }
    for (const fx of this.world.fx) {
      this._activeFx.add(fx);
      this.fxReg.dispatch(this, fx, { dt: safeDt, paused });
    }

    // 7) L2 Particles, GroundDecalBatch aging & WebGL draw
    if (!paused) {
      this.particles.update(safeDt);
      this.craterBatch?.updateAging?.(safeDt, 35, 60);
    }
    this.renderer.render(this.scene, this.cam3);

    // 8) Screen-space HP bars & drag-select marquee via L2 RtsCameraController.worldToScreen
    this._renderOverlay(visibleEntities, selection, dragBox);
  }

  _renderOverlay(visibleEntities, selection, dragBox) {
    const ctx = this.octx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);

    for (const e of visibleEntities) {
      const gy = this.groundAt(e.x, e.y);
      const isFly = !!DUNE_UNITS[e.type]?.fly;
      const topY = e.kind === 'building' ? gy + 2.25 : (isFly ? gy + 3.05 : gy + 1.05);
      const scr = this.camCtrl.worldToScreen(e.x, topY, e.y, this.width, this.height);
      if (!scr.visible) continue;

      const hpPct = Math.max(0, e.hp / e.maxHp);
      const showBar = selection?.has(e.id) || hpPct < 0.99 || e.kind === 'building' || DUNE_CAPABILITIES.hasRole(e, 'gatherer');
      if (showBar) {
        const barW = e.kind === 'building' ? 46 : 26;
        const bx = scr.x - barW * 0.5;
        const by = scr.y - 6;
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(bx - 1, by - 1, barW + 2, 6);
        ctx.fillStyle = hpPct > 0.5 ? '#22c55e' : hpPct > 0.25 ? '#f59e0b' : '#ef4444';
        ctx.fillRect(bx, by, barW * hpPct, 4);
        if (DUNE_CAPABILITIES.hasRole(e, 'gatherer') && (e.load || 0) > 0) {
          const loadPct = Math.min(1, (e.load || 0) / (DUNE_UNITS[e.type]?.carryCap || 150));
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(bx, by + 5, barW * loadPct, 2);
        }
      }
      if (e.kind === 'building') {
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = DUNE_FACTIONS[e.side]?.color || '#e2e8f0';
        const bLabel = DUNE_CAPABILITIES.hasRole(e, 'command_hub')
          ? 'CITADEL'
          : (e.type === 'spice_silo' ? 'SILO' : 'FOUNDRY');
        ctx.fillText(bLabel, scr.x, scr.y - 10);
      }
    }

    if (dragBox) {
      const rx = Math.min(dragBox.x0, dragBox.x1);
      const ry = Math.min(dragBox.y0, dragBox.y1);
      const rw = Math.abs(dragBox.x1 - dragBox.x0);
      const rh = Math.abs(dragBox.y1 - dragBox.y0);
      ctx.fillStyle = 'rgba(103, 232, 249, 0.14)';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    for (const fx of this._activeFx) this.fxReg?.dispose?.(this, fx);
    this._activeFx.clear();
    this.fxReg?.disposeGeos?.();
    this.fxReg = null;
    for (const entry of this.entityMeshes.values()) this.entityGroup.remove(entry.group);
    this.entityMeshes.clear();
    this.unitBatches?.reset?.();
    this.unitBatches = null;
    for (const tpl of this._templates.values()) {
      disposeObject3D(tpl);
    }
    this._templates.clear();
    for (const m of this._ringPool) {
      this.ringGroup.remove(m);
      m.material?.dispose?.();
    }
    this._ringPool.length = 0;
    for (const m of this._tetherPool) {
      this.tetherGroup.remove(m);
      m.material?.dispose?.();
    }
    this._tetherPool.length = 0;
    if (this.thumperMesh) {
      this.scene.remove(this.thumperMesh);
      disposeObject3D(this.thumperMesh, { sharedGeometries: this._ringGeo ? new Set([this._ringGeo]) : null });
      this.thumperMesh = null;
    }
    disposeWorldFog(this.worldFog);
    this.worldFog = null;
    this.craterBatch?.dispose?.();
    this.craterBatch = null;
    this.craterTex?.dispose?.();
    this.craterTex = null;
    this.particles?.dispose?.();
    this.particles = null;
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh.material.dispose();
      this.terrainMesh = null;
    }
    if (this.spiceMesh) {
      this.scene.remove(this.spiceMesh);
      this.spiceMesh.geometry.dispose();
      this.spiceMesh.material.dispose();
      this.spiceMesh.dispose?.();
      this.spiceMesh = null;
    }
    this._ringGeo?.dispose?.();
    this._ringGeo = null;
    this._tetherGeo?.dispose?.();
    this._tetherGeo = null;
    this.renderer?.dispose?.();
    this.renderer = null;
  }
}
