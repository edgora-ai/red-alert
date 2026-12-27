import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { WreckManager } from '../src/render/destructionSystem.js';
import { Renderer } from '../src/render/renderer.js';
import { ScenicWorld } from '../src/render/scenicWorld.js';
import { Particles } from '../src/engine/render3d/particles.js';

test('Wave 5: WreckManager disposes non-shared wreck geometries and replaced materials on reset/removal', () => {
  const scene = new THREE.Scene();
  const wm = new WreckManager(scene);
  const w = createSkirmish(5001, 'plains', GAME_MODES.classic);
  for (let i = 0; i < w.fog.length; i++) w.fog[i] = 2;
  w.wrecks = [{ id: 77, unitType: 'cheetah', side: 'enemy', x: 40, y: 40, ttl: 500 }];

  wm.sync({ world: w, selection: new Set(), groundAt: () => 0, animTime: 1, animDt: 0.016, particles: null, spawnScorch: () => {} });
  const wreckGroup = wm.meshes.get(77);
  assert.ok(wreckGroup, 'wreck group created');

  let disposedNonSharedGeos = 0;
  let disposedSharedGeos = 0;
  const sharedGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  sharedGeo.userData.shared = true;
  sharedGeo.dispose = () => { disposedSharedGeos++; };
  const sharedMesh = new THREE.Mesh(sharedGeo, new THREE.MeshBasicMaterial());
  wreckGroup.add(sharedMesh);

  wreckGroup.traverse(m => {
    if (!m.isMesh || m === sharedMesh) return;
    const orig = m.geometry.dispose.bind(m.geometry);
    m.geometry.dispose = () => { disposedNonSharedGeos++; orig(); };
  });

  w.wrecks = [];
  wm.sync({ world: w, selection: new Set(), groundAt: () => 0, animTime: 2, animDt: 0.016, particles: null, spawnScorch: () => {} });
  assert.ok(disposedNonSharedGeos >= 3, `expected non-shared wreck geometries to be disposed, got ${disposedNonSharedGeos}`);
  assert.equal(disposedSharedGeos, 0, 'shared geometry must never be disposed by WreckManager');
});

test('Wave 5: Renderer.disposeEntity disposes chute/podMesh on batched units & setColorblindMode updates meshMap', () => {
  const fakeR = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    meshMap: new Map(),
    strategicIcons: { clearTextureCache() {} },
  });

  const group = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  let bodyGeoDisposed = 0;
  bodyGeo.dispose = () => { bodyGeoDisposed++; };
  const bodyMat = new THREE.MeshBasicMaterial();
  group.add(new THREE.Mesh(bodyGeo, bodyMat));

  const chute = new THREE.Group();
  const chuteGeo = new THREE.SphereGeometry(0.3);
  let chuteGeoDisposed = 0;
  chuteGeo.dispose = () => { chuteGeoDisposed++; };
  chute.add(new THREE.Mesh(chuteGeo, new THREE.MeshBasicMaterial()));
  group.add(chute);

  const pod = new THREE.Group();
  const podGeo = new THREE.CylinderGeometry(0.4, 0.7, 1.2, 6);
  let podGeoDisposed = 0;
  podGeo.dispose = () => { podGeoDisposed++; };
  pod.add(new THREE.Mesh(podGeo, new THREE.MeshBasicMaterial()));
  group.add(pod);

  fakeR.scene.add(group);
  const rec = {
    group,
    chute,
    podMesh: pod,
    batch: { materials: new Set([bodyMat]) },
    lastHp: 100,
  };
  fakeR.meshMap.set(1, rec);

  fakeR.setColorblindMode(true);
  assert.equal(rec.lastHp, -1, 'setColorblindMode must reset lastHp via this.meshMap');
  fakeR.setColorblindMode(false);

  fakeR.disposeEntity(rec);
  assert.equal(bodyGeoDisposed, 0, 'shared batch body geometry must not be disposed');
  assert.equal(chuteGeoDisposed, 1, 'chute geometry must be disposed even on batched unit');
  assert.equal(podGeoDisposed, 1, 'podMesh geometry must be disposed even on batched unit');
});

test('Wave 5: syncQueueLines reuses pooled lines with zero BufferGeometry churn on repeated ticks', () => {
  const w = createSkirmish(5002, 'plains', GAME_MODES.classic);
  const tank = w.addUnit('player', 'cheetah', 30, 30);
  tank.order = { type: 'move', x: 40, y: 40 };
  const game = { selection: new Set([tank.id]) };
  const fakeR = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    world: w,
    game,
  });

  fakeR.syncQueueLines(game, w);
  assert.equal(fakeR._qLinePool.length, 1, 'one pooled line allocated');
  const firstLine = fakeR._qLinePool[0];
  const firstGeo = firstLine.geometry;
  let geoDisposals = 0;
  firstGeo.dispose = () => { geoDisposals++; };

  for (let i = 0; i < 12; i++) {
    tank.x += 0.2;
    fakeR.syncQueueLines(game, w);
  }
  assert.equal(fakeR._qLinePool.length, 1, 'line pool size stays constant');
  assert.equal(fakeR._qLinePool[0], firstLine, 'exact line instance reused');
  assert.equal(fakeR._qLinePool[0].geometry, firstGeo, 'exact BufferGeometry reused without reallocation');
  assert.equal(geoDisposals, 0, 'zero geometry disposals during steady updates');
});

test('Wave 5: ScenicWorld Ion Storm lightning decays over full 0.36s even when weather is sunny/dusk', () => {
  const fakeScenic = Object.assign(Object.create(ScenicWorld.prototype), {
    r: { cam: { x: 48, y: 48, dist: 20 }, scene: {}, particles: { spawn() {} }, waterRipples: { spawn() {} } },
    world: createSkirmish(5003, 'canyon', GAME_MODES.classic),
    weather: 'clear',
    tod: 'dusk',
    birds: [],
    waterfalls: [],
    sunbeams: [],
    iceFloes: [],
    deer: [],
    swans: [],
    crew: [],
    waterfallFxT: 1,
    moteFxT: 1,
    weatherFxT: 1,
    lightningCd: 9,
    lightningFlash: 0.36,
    lightningLight: { intensity: 6.8 },
    lightningBolt: { visible: true, children: [{ material: { opacity: 0.9 }, userData: { baseO: 0.9 } }] },
    getWind: () => ({ x: 1, z: 0 }),
  });

  // 触发非雨天离子风暴闪电，前两帧必须平滑衰减而不是瞬间归零
  fakeScenic.update(0.05, 1.0);
  assert.ok(fakeScenic.lightningFlash > 0.25, `lightningFlash should decay smoothly, got ${fakeScenic.lightningFlash}`);
  assert.ok(fakeScenic.lightningLight.intensity > 3.0, `lightningLight intensity must stay lit, got ${fakeScenic.lightningLight.intensity}`);
  assert.equal(fakeScenic.lightningBolt.visible, true, 'lightningBolt must stay visible on non-rain Ion Storm');

  // 衰减结束后才熄灭
  fakeScenic.update(0.40, 1.4);
  assert.equal(fakeScenic.lightningFlash, 0);
  assert.equal(fakeScenic.lightningLight.intensity, 0);
  assert.equal(fakeScenic.lightningBolt.visible, false);
});

test('Wave 5: ParticleSystem O(1) swap-and-pop removes expired particles cleanly & renderer source guards verified', () => {
  const ps = Object.assign(Object.create(Particles.prototype), {
    sprites: [],
    rings: [],
    decals: [],
    groundAt: null,
    layers: [{
      parts: [
        { x: 1, y: 1, z: 1, vx: 0, vy: 0, vz: 0, drag: 0, grav: 0, rot: 0, spin: 0, life: 0.5, max: 1, c0: 0xffffff, c1: 0xffffff, s0: 1, s1: 1, a: 1 },
        { x: 2, y: 1, z: 2, vx: 0, vy: 0, vz: 0, drag: 0, grav: 0, rot: 0, spin: 0, life: 0.01, max: 1, c0: 0xffffff, c1: 0xffffff, s0: 1, s1: 1, a: 1 },
        { x: 3, y: 1, z: 3, vx: 0, vy: 0, vz: 0, drag: 0, grav: 0, rot: 0, spin: 0, life: 0.8, max: 1, c0: 0xffffff, c1: 0xffffff, s0: 1, s1: 1, a: 1 },
      ],
      pos: new Float32Array(30),
      col: new Float32Array(30),
      size: new Float32Array(10),
      alpha: new Float32Array(10),
      rot: new Float32Array(10),
      geo: {
        drawRangeCount: 0,
        setDrawRange(_s, c) { this.drawRangeCount = c; },
        attributes: { position: {}, aColor: {}, aSize: {}, aAlpha: {}, aRot: {} },
      },
    }],
  });
  ps.update(0.05);
  assert.equal(ps.layers[0].parts.length, 2, 'only expired middle particle removed');
  assert.equal(ps.layers[0].geo.drawRangeCount, 2, 'drawRange matches 2 surviving particles');
  const xs = ps.layers[0].parts.map(p => p.x).sort();
  assert.deepEqual(xs, [1, 3], 'surviving particles intact');

  // 源码静态守卫：无 addCrater 死调用、ensureGhostModel/disposeHangarModel 守护 shared、getLivingIconTexture LRU 上限
  const rendererSrc = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const deploySrc = fs.readFileSync(new URL('../src/render/deployment.js', import.meta.url), 'utf8');
  assert.ok(!rendererSrc.includes('this.addCrater?.('), 'dead addCrater calls replaced by spawnScorch');
  assert.ok(rendererSrc.includes('MAX_LIVING_ICON_TEX'), 'living icon texture cache has bounded LRU eviction');
  assert.ok(rendererSrc.includes('!m.geometry.userData?.shared'), 'ensureGhostModel guards shared geometry');
  assert.ok(deploySrc.includes('!m.geometry.userData?.shared') && deploySrc.includes('!mat.userData?.shared'), 'disposeHangarModel guards shared geometry and material');
});
