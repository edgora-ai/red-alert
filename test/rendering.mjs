import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.min.js';
import { Renderer } from '../src/render/renderer.js';
import { Particles } from '../src/engine/render3d/particles.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import {
  buildUnitModel, buildBuildingModel,
  makeReeds, makeBush, makePebbles, makeBarrier, makeLightPost,
  makeTree, makeRock, makeMineDerrick, makeCanyonPylon, makeHedgehog, makeRuinedWall,
  makeSnowPine, makeWillow, makeWildflowers, makeLilyPad, makeDeer, makeSwan, makeCrew,
} from '../src/render/models.js';
import { ScenicWorld, TIME_PRESETS, WEATHER_PRESETS } from '../src/render/scenicWorld.js';
import { hullPlatePbr, industrialSteelPbr, concreteBunkerPbr, treadPbr, slatVentPbr } from '../src/render/militaryTextures.js';
import {
  WEAPON_VFX, getWeaponVfx, projectileHeight, createProjectilePool, updateProjectileVisual,
  buildSignatureBeam, triggerWeaponMuzzle, triggerWeaponImpact, DebrisSystem,
  createMachRingPool, buildEmpDomeAndTendrils,
  triggerMaterialHit, buildMaterialHitMesh, buildPromotePillar, getEliteHaloTexture,
} from '../src/render/weaponVfx.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import { createMatch } from '../src/sim/match.js';
import { applyDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/config.js';
import { BIOMES, getBiome, createTerrainField, createWorldFog, updateWorldFog } from '../src/render/terrain.js';
import { loadManifest, getLoadedModel, applyTeamPaint } from '../src/render/assetLoader.js';
import { GAME_MODES, T } from '../src/config.js';
import { World, createSkirmish } from '../src/sim/world.js';

function fixture() {
  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, .1, 400);
  cam3.position.set(15, 15, 25);
  cam3.lookAt(15, 0, 15);
  const contactTex = new THREE.Texture();
  return Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, contactTex, unitBatches: new UnitBatches(scene, contactTex),
    world: new World(), meshMap: new Map(), markerPool: [], game: { selection: new Set(), markers: [] },
    frameDt: 1 / 60, animDt: 1 / 60, animTime: 0,
  });
}

test('经典与星核河谷的桥面模型都覆盖实际通路，经典仍为原两座桥', () => {
  for (const mode of [GAME_MODES.classic, GAME_MODES.rift]) {
    const world = createSkirmish(42, 'river', mode);
    const renderer = fixture();
    renderer.terrainLayers = [];
    renderer.buildBridges(world);
    const decks = renderer.terrainLayers.filter(mesh => mesh.geometry.parameters.width > 1);
    const centers = world.rift ? world.rift.sites.slice(1).map(site => site.x) : [20.5, 74.5];
    assert.deepEqual(decks.map(deck => deck.position.x), centers);
    for (let column = 0; column < world.w; column++) {
      const onDeck = decks.some(deck => Math.abs(column + .5 - deck.position.x) < deck.geometry.parameters.width / 2);
      if (onDeck) assert.ok(!world.isBlocked(column, 48));
      else if (!world.rift) assert.equal(world.tileAt(column, 48), T.WATER);
    }
  }
});

test('指令标记暂停时冻结、到期后复用，重开时释放未到期标记', () => {
  const renderer = fixture(), { game, scene } = renderer;
  game.markers.push({ type: 'move', x: 4, y: 7, ttl: 2, max: 2 });
  renderer.syncMarkers();
  const [ring] = renderer.markerPool;
  assert.equal(ring.parent, scene);
  game.paused = true;
  renderer.syncMarkers();
  assert.equal(game.markers[0].ttl, 1);
  game.paused = false;
  renderer.syncMarkers();
  assert.equal(game.markers.length, 0);
  assert.equal(ring.visible, false);
  game.markers.push({ type: 'attack', x: 13, y: 23, ttl: 30, max: 30 });
  renderer.syncMarkers();
  assert.equal(renderer.markerPool[0], ring);
  assert.equal(ring.visible, true);
  assert.equal(ring.material.color.getHex(), 0xff7b72);
  assert.deepEqual(ring.position.toArray(), [13, .07, 23]);
  let released = 0;
  ring.geometry.addEventListener('dispose', () => released++);
  ring.material.addEventListener('dispose', () => released++);
  game.markers.length = 0;
  Object.assign(renderer, {
    meshedFx: new Set(), particles: { reset() {} }, boomLights: [], terrainLayers: [], trailMap: new Map(),
    buildGround() {}, buildWater() {}, buildDeco() {}, buildFogPlane() {},
  });
  renderer.setWorld(new World());
  assert.equal(released, 2);
  assert.equal(ring.parent, null);
  assert.equal(renderer.markerPool.length, 0);
});

test('相机外和未发现的单位不创建模型；镜头移动、迷雾恢复时无残留', () => {
  const renderer = fixture(), { world, cam3, meshMap } = renderer;
  const remote = world.addUnit('player', 'cheetah', 70, 70);
  const enemy = world.addUnit('enemy', 'tyrant', 15, 15);
  world.updateFog();
  renderer.syncEntities();
  assert.equal(meshMap.size, 0);
  const scout = world.addUnit('player', 'rifle', 16, 15);
  world.updateFog();
  renderer.syncEntities();
  const enemyView = meshMap.get(enemy.id);
  assert.ok(enemyView.group.visible);
  assert.equal(enemyView.batch.instances[0].count, 1);
  world.killEntity(scout);
  world.updateFog();
  renderer.syncEntities();
  assert.equal(enemyView.group.visible, false);
  assert.equal(enemyView.batch.instances[0].count, 0);
  assert.ok(!meshMap.has(scout.id));
  cam3.position.set(70, 15, 80);
  cam3.lookAt(70, 0, 70);
  renderer.syncEntities();
  assert.equal(meshMap.get(remote.id).batch.instances[0].count, 1);
});

test('批量绘制保留独立姿态；受击只影响单个模型，恢复后重新合批', () => {
  const renderer = fixture(), { world, meshMap } = renderer;
  const first = world.addUnit('player', 'cheetah', 14, 15);
  const second = world.addUnit('player', 'cheetah', 16, 15);
  first.recoil = 5;
  second.dir = Math.PI;
  renderer.syncEntities();
  const left = meshMap.get(first.id), right = meshMap.get(second.id);
  assert.equal(left.batch, right.batch);
  assert.equal(left.meshes[0].geometry, right.meshes[0].geometry);
  assert.ok(left.meshes.every((mesh, index) => mesh.material === right.meshes[index].material));
  const moving = left.group.userData.turret.userData.barrels[0];
  const resting = right.group.userData.turret.userData.barrels[0];
  assert.ok(moving.position.x < resting.position.x);
  for (const [index, mesh] of left.batch.instances.entries()) {
    assert.equal(mesh.count, 2);
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(1, matrix);
    assert.deepEqual(matrix.elements, right.meshes[index].matrixWorld.elements.map(Math.fround));
  }
  first.flash = 4;
  renderer.syncEntities();
  assert.ok(left.meshes.every(mesh => mesh.visible));
  assert.ok(right.meshes.every(mesh => !mesh.visible));
  assert.equal(left.batch.instances[0].count, 1);
  assert.notEqual(left.meshes[0].material.emissive.getHex(), right.meshes[0].material.emissive.getHex());
  const flashed = left.meshes[0].material;
  first.flash = 2;
  renderer.syncEntities();
  assert.equal(left.meshes[0].material, flashed);
  first.flash = 0;
  renderer.syncEntities();
  assert.equal(left.batch.instances[0].count, 2);
  assert.ok(left.meshes.every(mesh => !mesh.visible));
  let privateFreed = 0, sharedFreed = 0;
  flashed.addEventListener('dispose', () => privateFreed++);
  right.meshes[0].material.addEventListener('dispose', () => sharedFreed++);
  world.killEntity(first);
  renderer.syncEntities();
  assert.equal(privateFreed, 1);
  world.killEntity(second);
  renderer.syncEntities();
  assert.equal(sharedFreed, 0);
  renderer.unitBatches.reset();
  assert.equal(sharedFreed, 1);
});

test('批次扩容、阵营隔离、清场和共享几何体释放', () => {
  const renderer = fixture(), { world, meshMap } = renderer;
  const first = world.addUnit('player', 'rifle', 14, 15);
  const opponent = world.addUnit('enemy', 'rifle', 15, 15);
  world.updateFog();
  renderer.syncEntities();
  const { batch, group } = meshMap.get(first.id);
  assert.notEqual(batch, meshMap.get(opponent.id).batch);
  const original = batch.instances[0];
  let buffersFreed = 0, geometryFreed = 0;
  original.addEventListener('dispose', () => buffersFreed++);
  original.geometry.addEventListener('dispose', () => geometryFreed++);
  for (let index = 0; index < 20; index++) world.addUnit('player', 'rifle', 13 + index % 5, 13 + Math.floor(index / 5));
  renderer.syncEntities();
  assert.equal(batch.instances[0].count, 21);
  assert.equal(buffersFreed, 1);
  assert.equal(original.parent, null);
  assert.equal(group.userData.legs[0].hip.parent, group);
  world.killEntity(first);
  renderer.syncEntities();
  assert.equal(batch.instances[0].count, 20);
  assert.equal(geometryFreed, 0);
  renderer.unitBatches.reset();
  assert.equal(geometryFreed, 1);
  assert.ok(!renderer.scene.children.some(child => child.isInstancedMesh));
});

test('M1 3D 高度场保证可通行/桥梁/星核平台严格平地，河床下凹、岩山隆起且外裙无 NaN', () => {
  const seenFogColors = new Set();
  for (const mapType of ['standard', 'river', 'maze', 'plains']) {
    const biome = getBiome(mapType);
    assert.ok(BIOMES[mapType]);
    assert.ok(biome.mini[T.GRASS] && biome.mini[T.WATER]);
    seenFogColors.add(biome.fogColor);

    const world = createSkirmish(2333, mapType, GAME_MODES.classic);
    const field = createTerrainField(world);
    let grassChecked = 0, waterChecked = 0, rockChecked = 0;
    for (let ty = 0; ty < world.h; ty++) {
      for (let tx = 0; tx < world.w; tx++) {
        const t = world.tileAt(tx, ty);
        const h = field.heightAt(tx + 0.5, ty + 0.5);
        assert.ok(Number.isFinite(h), `${mapType} (${tx},${ty}) 高度非有限数`);
        if (t === T.GRASS || t === T.ORE) {
          assert.equal(h, 0, `${mapType} 可通行格 (${tx},${ty}) 应严格 y=0`);
          grassChecked++;
        } else if (t === T.WATER) {
          assert.ok(h < -0.45, `${mapType} 水格 (${tx},${ty}) 应下凹至河床 (< -0.45)，实际 ${h}`);
          waterChecked++;
        } else if (t === T.ROCK) {
          assert.ok(h > 0.75, `${mapType} 岩格 (${tx},${ty}) 应隆起成山 (> 0.75)，实际 ${h}`);
          rockChecked++;
        }
      }
    }
    assert.ok(grassChecked > 100 && rockChecked > 10);
    if (mapType === 'river') {
      assert.ok(waterChecked > 50);
      assert.ok(field.heightAt(-18, 48) < -0.5, '河谷图外圈水路应保持下凹');
      for (const br of world.bridges) {
        assert.equal(field.heightAt(br.x, 48), 0, '桥梁路面高度应为 0');
      }
    }
    // 地图外围 38 格外裙应平滑抬升，避免黑边虚空
    const rimH = field.heightAt(-22, -22);
    assert.ok(Number.isFinite(rimH) && rimH > 0.3, `${mapType} 外围裙边应平滑隆起`);
  }
  assert.equal(seenFogColors.size, 4, '四张地图应拥有各自独立的大气与生态配色');

  const riftWorld = createSkirmish(2333, 'standard', GAME_MODES.rift);
  const riftField = createTerrainField(riftWorld);
  for (const site of riftWorld.rift.sites) {
    assert.equal(riftField.heightAt(site.x, site.y), 0, '星核平台中心高度必须为 0');
  }
});

test('M1 平滑相机阻尼首帧对齐、过渡收敛且支持最短角差旋转', () => {
  const renderer = fixture();
  renderer.cam = { x: 10, y: 20, dist: 24, yaw: 0 };
  renderer._snapCam = true;
  renderer.trauma = 0;
  renderer.updateCamera();
  assert.deepEqual(renderer.viewCam, { x: 10, y: 20, dist: 24, yaw: 0 });

  // 移动到新目标 + 跨越 ±π 旋转角
  renderer.cam.x = 50;
  renderer.cam.y = 60;
  renderer.cam.dist = 32;
  renderer.cam.yaw = -Math.PI + 0.1;
  renderer.viewCam.yaw = Math.PI - 0.1;
  renderer.frameDt = 1 / 60;
  renderer.updateCamera();
  assert.ok(renderer.viewCam.x > 10 && renderer.viewCam.x < 50, '单帧应平滑插值而非瞬移');
  assert.ok(renderer.viewCam.yaw > Math.PI - 0.1, '应沿最短角差方向越过 π 旋转');

  for (let i = 0; i < 60; i++) renderer.updateCamera();
  assert.ok(Math.abs(renderer.viewCam.x - 50) < 0.05);
  assert.ok(Math.abs(renderer.viewCam.y - 60) < 0.05);
  assert.ok(Math.abs(renderer.viewCam.dist - 32) < 0.05);
});

test('M1 全息建筑脚手架在落成或提前摧毁时完整回收几何体与材质', () => {
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const stubCtx = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => t[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => stubCtx }) };
  try {
    const renderer = fixture(), { world, scene, meshMap } = renderer;
    const stamped = [];
    renderer.terrainSplat = { stampBuildingPad: b => stamped.push(b.id) };
    renderer.particles = { buildDust() {}, spawn() {}, chimney() {} };
    world.tickCount = 20;
    const b = world.addBuilding('player', 'power', 14, 14);
    world.updateFog();
    renderer.syncEntities();
    const rec = meshMap.get(b.id);
    assert.deepEqual(stamped, [b.id]);
    assert.ok(rec.buildFx, '对局中新建建筑应挂接全息脚手架');
    assert.equal(rec.buildFx.group.parent, scene);

    let disposed = 0;
    rec.buildFx.cage.geometry.addEventListener('dispose', () => disposed++);
    rec.buildFx.cage.material.addEventListener('dispose', () => disposed++);
    rec.buildFx.scan.geometry.addEventListener('dispose', () => disposed++);
    rec.buildFx.scan.material.addEventListener('dispose', () => disposed++);

    // 推进 1 秒使其自然落成
    renderer.animDt = 0.25;
    for (let i = 0; i < 4; i++) renderer.syncEntities();
    assert.equal(rec.buildFx, null);
    assert.equal(rec.buildProg, undefined);
    assert.equal(disposed, 4, '落成后应完整释放 4 项脚手架 GPU 资源');

    // 再测中途被摧毁的建筑也能干净释放
    const b2 = world.addBuilding('player', 'barracks', 18, 14);
    renderer.animDt = 1 / 60;
    renderer.syncEntities();
    const rec2 = meshMap.get(b2.id);
    let disposed2 = 0;
    rec2.buildFx.cage.geometry.addEventListener('dispose', () => disposed2++);
    rec2.buildFx.scan.material.addEventListener('dispose', () => disposed2++);
    world.killEntity(b2);
    renderer.syncEntities();
    assert.equal(disposed2, 2, '建造中被摧毁应自动回收全息脚手架');

    // 世界迷雾纹理必须关闭 flipY（与世界 z 轴一致），且随 fogVersion 同步更新
    const fog = createWorldFog(world);
    assert.equal(fog.tex.flipY, false, 'uFogMap 必须设置 flipY = false，防止迷雾上下颠倒');
    assert.equal(fog.lastVersion, world.fogVersion);
    world.fogVersion++;
    updateWorldFog(fog, world);
    assert.equal(fog.lastVersion, world.fogVersion);
    fog.tex.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('M2/M4 资产管线兜底回退、载具炮塔独立跟踪与 3D 放置全息幽灵射程环', async () => {
  const manifest = await loadManifest();
  assert.ok(manifest && typeof manifest.models === 'object');
  assert.equal(getLoadedModel('units', 'cheetah', 'player'), null);

  // TeamMask 材质着色测试
  const sample = new THREE.Group();
  const teamMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'TeamPaint_Mat' }));
  sample.add(teamMesh);
  applyTeamPaint(sample, 'enemy');
  assert.notEqual(teamMesh.material.color.getHex(), 0xffffff);

  // 炮塔独立瞄准测试：车体朝东 (dir=0)，敌人在正南 (y+6) 时炮塔独立右转跟踪目标
  const renderer = fixture(), { world, meshMap } = renderer;
  const tank = world.addUnit('player', 'cheetah', 15, 15);
  const foe = world.addUnit('enemy', 'tyrant', 15, 21);
  tank.dir = 0;
  tank.targetId = foe.id;
  world.updateFog();
  renderer.animDt = 0.25;
  renderer.syncEntities();
  const rec = meshMap.get(tank.id);
  assert.ok(Math.abs(rec.group.rotation.y) < 1e-6, '车体朝向保持不变');
  assert.ok(Math.abs(rec.group.userData.turret.rotation.y + Math.PI / 2) < 0.05, '炮塔应独立转向正南目标');

  // 真 3D 放置幽灵 + 防御塔射程环
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const stubCtx = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => t[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => stubCtx }) };
  try {
    renderer.buildGhost();
    renderer.ensureGhostModel('laser');
    assert.equal(renderer.ghostItem, 'laser');
    assert.equal(renderer.ghostModelSlot.children.length, 1);
    renderer.ensureGhostModel(null);
    assert.equal(renderer.ghostModelSlot.children.length, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('PR7 三批次粒子反弹物理、冷却熔岩弹坑、履带压痕与氛围迷雾隔离', () => {
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const stubCtx = new Proxy({
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => t[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => stubCtx }) };
  try {
    // 1) 三批次粒子系统：爆炸填充光晕/星芒火花/有机烟团三层，且反弹火花触地后向上回弹
    const scene = new THREE.Scene();
    const parts = new Particles(scene, 1);
    assert.equal(parts.layers.length, 3);
    parts.explosion(10, 10, 1.0, false);
    assert.ok(parts.add.parts.length > 0 && parts.sparks.parts.length > 0 && parts.smoke.parts.length > 0, '陆地爆炸应同时生成三层粒子');
    parts.reset();
    parts.spawn({ layer: 'spark', x: 5, y: 0.08, z: 5, vy: -4, life: 1, size: 0.1, col0: 0xffffff, grav: -10, bounce: true });
    parts.update(0.05);
    assert.ok(parts.sparks.parts[0].vy > 0, 'bounce 弹片火花落地后应向上反弹而非归零');

    // 水面爆炸只生成水花与双涟漪，不生成火球与焦土
    parts.reset();
    parts.explosion(12, 12, 0.9, true);
    assert.equal(parts.sprites.filter(s => s.m.visible).length, 0, '水面爆炸不应出现火球精灵');
    assert.equal(parts.decals.filter(d => d.m.visible).length, 0, '水面爆炸不应留下焦土');
    assert.equal(parts.rings.filter(r => r.m.visible).length, 2, '水面爆炸应激起双层扩散涟漪');

    // 2) GPU InstancedMesh 冷却熔岩弹坑、装甲履带压痕合批及换局 GPU 回收
    const renderer = fixture();
    renderer.scorchTex = new THREE.Texture();
    renderer.moltenTex = new THREE.Texture();
    renderer.trackTex = new THREE.Texture();
    renderer.scorchBatch = null;
    renderer.moltenBatch = null;
    renderer.trackBatch = null;
    renderer.spawnScorch(15, 15, 1.8, true);
    renderer.stampTrack(14, 15, 0.5, 1.0);
    assert.equal(renderer.scorchBatch.activeCount, 1);
    assert.equal(renderer.moltenBatch.activeCount, 1);
    assert.equal(renderer.trackBatch.activeCount, 1);
    assert.equal(renderer.scorchBatch.mesh.isInstancedMesh, true, '焦土弹坑走 GPU InstancedMesh 单次合批');
    assert.equal(renderer.moltenBatch.mesh.isInstancedMesh, true, '灼热核心走 GPU InstancedMesh 单次合批');
    assert.equal(renderer.trackBatch.mesh.isInstancedMesh, true, '履带压痕走 GPU InstancedMesh 单次合批');
    // 批量压印 30 道履带仍保持仅 1 个 InstancedMesh（零新增 draw call）
    for (let i = 0; i < 30; i++) renderer.stampTrack(14 + i * 0.2, 15, 0.5, 1.0);
    assert.equal(renderer.trackBatch.activeCount, 31);
    const moltenSlot = renderer.moltenBatch.slots[0];
    const ttl0 = moltenSlot.ttl;
    renderer.meshedFx = new Set();
    renderer.boomLights = [];
    renderer.game.paused = true;
    renderer.syncFx();
    assert.equal(moltenSlot.ttl, ttl0, '暂停时熔岩弹坑冷却应完全冻结');
    renderer.game.paused = false;
    renderer.frameDt = 0.5;
    renderer.syncFx();
    assert.ok(moltenSlot.ttl < ttl0, '恢复运行后熔岩弹坑应平滑降温');

    // 3) 氛围粒子严守战争迷雾：全黑未探索地图绝不泄漏粒子
    renderer.particles = parts;
    parts.reset();
    renderer.world.fog.fill(0);
    renderer.viewCam = { x: 48, y: 48, dist: 20 };
    renderer.quality = { particleBudget: 1 };
    renderer.ambientT = 0;
    renderer.animDt = 0.2;
    for (let i = 0; i < 10; i++) { renderer.ambientT = 0; renderer.syncAmbient(); }
    assert.equal(parts.add.parts.length + parts.sparks.parts.length + parts.smoke.parts.length, 0, '未探索迷雾区绝不能生成环境氛围粒子');

    // 换局清理三个 InstancedMesh 合批（释放几何体与材质但不破坏共享纹理）
    let disposed = 0;
    renderer.moltenBatch.geometry.addEventListener('dispose', () => disposed++);
    renderer.moltenBatch.material.addEventListener('dispose', () => disposed++);
    Object.assign(renderer, {
      terrainLayers: [], trailMap: new Map(),
      buildGround() {}, buildWater() {}, buildDeco() {}, buildFogPlane() {},
    });
    renderer.setWorld(new World());
    assert.equal(disposed, 2);
    assert.equal(renderer.scorchBatch, null);
    assert.equal(renderer.moltenBatch, null);
    assert.equal(renderer.trackBatch, null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('PR8 生态微缩道具、车体后坐、战术车灯共享几何保护、采矿与生产活态火花、雷达扫描锥', () => {
  // 1) 5 类生态与战术道具零 DOM 依赖即可构建有效网格
  for (const fn of [makeReeds, makeBush, makePebbles, makeBarrier, makeLightPost]) {
    const g = fn();
    let meshes = 0;
    g.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 3, `${fn.name} 应包含多层细节网格`);
  }

  // 2) 坦克开火后坐抬头 + 共享车灯几何保护 + 矿车采矿火花 + 雷达扫描光锥 + 工厂焊接火花
  const renderer = fixture(), { world, meshMap } = renderer;
  const spawned = [];
  renderer.particles = { spawn: o => spawned.push(o), buildDust() {}, chimney() {}, dust() {} };
  renderer.headlightTex = new THREE.Texture();
  renderer.headlightGeo = new THREE.PlaneGeometry(1.85, 1.05);
  let sharedGeoDisposed = 0;
  renderer.headlightGeo.addEventListener('dispose', () => sharedGeoDisposed++);

  const tank = world.addUnit('player', 'apoc', 15, 15);
  tank.recoil = 5;
  const harv = world.addUnit('player', 'harvester', 16, 15);
  harv.state = 'harvest';
  const radar = world.addBuilding('player', 'radar', 13, 13);
  const fac = world.addBuilding('player', 'factory', 17, 13);
  fac.queue.push('cheetah');
  world.updateFog();
  renderer.animDt = 0.5;
  renderer.syncEntities();

  const tankRec = meshMap.get(tank.id);
  assert.ok(tankRec.group.rotation.z > 0.05, '重坦开火应触发车身悬挂后坐抬头');
  assert.ok(tankRec.headlight, '重型履带车应装配前车灯投影束');
  const radarRec = meshMap.get(radar.id);
  assert.ok(radarRec.group.userData.spin.obj.children.some(c => c.geometry?.type === 'CircleGeometry'), '雷达站旋转体应挂载全息扫描光锥');
  assert.ok(spawned.some(p => p.layer === 'spark' && p.col1 === 0xffb830), '采矿车作业应迸发金矿开采星火');
  assert.ok(spawned.some(p => p.layer === 'spark' && p.col1 === 0x5ce8ff), '生产中的战车工厂应冒出蓝白焊接火花');

  // 载具死亡销毁绝不能误释放共享 headlightGeo 与 headlightTex
  world.killEntity(tank);
  renderer.syncEntities();
  assert.equal(sharedGeoDisposed, 0, '共享车灯几何体在单个载具阵亡时绝不能被销毁');
});

test('PR9 四张地图专属生态配色、六棱玄武岩峰与标志性地标网格校验', () => {
  // 1) 四图树木冠层色板互不相同，体现生态差异
  const treeColors = new Set(['standard', 'river', 'maze', 'plains'].map(m => {
    const g = makeTree(m);
    const meshes = [];
    g.traverse(o => { if (o.isMesh) meshes.push(o); });
    return meshes[2].material.color.getHex();
  }));
  assert.equal(treeColors.size, 4, '四张地图树木冠层应拥有各自独立的生态色板');

  // 2) 玄武峡谷岩石使用六棱柱状玄武岩+地热余烬缝，且开启 lavaGlow
  assert.equal(BIOMES.maze.lavaGlow, 1.0);
  const basalt = makeRock('maze');
  const bMeshes = [];
  basalt.traverse(o => { if (o.isMesh) bMeshes.push(o); });
  assert.ok(bMeshes.length >= 6, '玄武峡谷应生成多根六棱玄武岩柱与底缝');
  assert.equal(bMeshes[0].geometry.type, 'CylinderGeometry');

  // 3) 四类地图专属地标模型均可无 DOM 构建
  for (const fn of [makeMineDerrick, makeCanyonPylon, makeHedgehog, makeRuinedWall]) {
    const g = fn();
    let count = 0;
    g.traverse(o => { if (o.isMesh) count++; });
    assert.ok(count >= 3, `${fn.name} 应包含多层细节几何体`);
  }
});

test('PR9 扩展：雪松/垂柳/野花/睡莲/梅花鹿/天鹅/地勤模型、瀑布、风雨闪电与天时天气热切换', () => {
  for (const [name, g] of [
    ['snowPine', makeSnowPine()], ['willow', makeWillow()], ['wildflowers', makeWildflowers()],
    ['lilyPad', makeLilyPad()], ['deerStag', makeDeer(true)], ['swan', makeSwan()], ['crew', makeCrew('tech')],
  ]) {
    let meshes = 0;
    g.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 4, `${name} 应具备多层立体几何细节`);
  }
  assert.deepEqual(Object.keys(TIME_PRESETS), ['dawn', 'day', 'dusk', 'night']);
  assert.deepEqual(Object.keys(WEATHER_PRESETS), ['clear', 'mist', 'rain', 'snow']);

  const world = createSkirmish(2333, 'river', GAME_MODES.classic);
  const field = createTerrainField(world);
  const renderer = fixture();
  renderer.world = world;
  renderer.sun = new THREE.DirectionalLight();
  renderer.hemi = new THREE.HemisphereLight();
  renderer.rim = new THREE.DirectionalLight();
  renderer.particles = { spawn() {}, impact() {} };
  const fogUniforms = { uFogMap: { value: new THREE.Texture() }, uFogWorldSize: { value: new THREE.Vector2(96, 96) } };
  const envUniforms = { uSnowLine: { value: 1.02 }, uSnowCover: { value: 0 }, uRainWet: { value: 0 } };
  const scenic = new ScenicWorld(renderer);
  scenic.rebuild(world, field, fogUniforms, envUniforms);

  assert.equal(scenic.tod, 'dawn', '晨雾河谷默认应为晨光时段');
  assert.equal(scenic.weather, 'mist', '晨雾河谷默认应为晨雾天气');
  assert.ok(scenic.waterfalls.length >= 1, '河谷图应生成 3D 飞流瀑布');
  assert.ok(scenic.swans.length >= 2, '河谷图应生成河面游弋白天鹅');
  assert.ok(scenic.crew.length >= 4, '基地与桥头应生成活态地勤与哨兵人物');

  // 切换雷雨并触发天顶闪电
  scenic.setWeather('rain');
  assert.equal(envUniforms.uRainWet.value, 1.0);
  assert.equal(scenic.rainLines.visible, true);
  scenic.triggerLightning(30, 48);
  assert.equal(scenic.lightningBolt.visible, true);
  assert.ok(scenic.lightningLight.intensity > 5);

  // 切换飘雪降低雪线并铺开雪被
  scenic.setWeather('snow');
  assert.ok(envUniforms.uSnowCover.value > 0.7);
  assert.ok(envUniforms.uSnowLine.value < 0.5);
  assert.equal(scenic.rainLines.visible, false);

  // 严守战争迷雾：全未探索地图下所有野生动物与基地人物必须隐藏
  world.fog.fill(0);
  scenic.update(0.1, 1.0);
  assert.ok(scenic.deer.every(d => !d.mesh.visible));
  assert.ok(scenic.swans.every(s => !s.mesh.visible));
  assert.ok(scenic.crew.every(c => !c.mesh.visible));

  scenic.disposeGroup();
  assert.equal(scenic.group.children.length, 0, '换局清理后 ScenicWorld 应无残留节点');
});

test('PR10 常规主力载具、无人机与全套 13 栋基地建筑/防御炮塔 CAD 模型结构与动效挂点校验', () => {
  const unitChecks = [
    ['cheetah', g => g.userData.turret && g.userData.turret.userData.barrels?.length === 1],
    ['tyrant', g => g.userData.turret && g.userData.turret.userData.barrels?.length === 2],
    ['hunter', g => !!g.userData.turret],
    ['harvester', g => !!g.userData.oreFill && g.userData.oreFill.visible === false],
    ['mcv', g => !!g.userData.bob?.obj],
    ['mirage', g => !!g.userData.tankGroup && !!g.userData.treeGroup],
    ['aurora', g => !!g.userData.turret && !!g.userData.prism],
    ['ghost', g => g.userData.rotors?.length === 4],
    ['reaper', g => !!g.userData.turret && g.userData.rotors?.length === 1 && g.userData.rotors[0].userData.spinAxis === 'x'],
  ];
  for (const side of ['player', 'enemy']) {
    for (const [type, check] of unitChecks) {
      const g = buildUnitModel(type, side);
      const meshes = [];
      g.traverse(o => { if (o.isMesh) meshes.push(o); });
      assert.ok(meshes.length >= 10, `${type}(${side}) 应由多层精雕 CAD 网格组成，实际 ${meshes.length}`);
      assert.ok(check(g), `${type}(${side}) 缺少预期动效或结构挂点`);
      if (type === 'cheetah' || type === 'tyrant' || type === 'hunter') {
        assert.ok(meshes[0].material?.emissive, `${type}(${side}) 首网格材质必须支持 emissive 以兼容 UnitBatches 受击闪光`);
      }
    }
  }

  const bldChecks = [
    ['yard', g => !!g.userData.spin?.obj],
    ['power', g => !!g.userData.spin?.obj && g.userData.smokeStacks?.length === 2],
    ['npower', g => g.userData.spinRings?.length === 2 && g.userData.smokeStacks?.length === 1],
    ['refinery', g => !!g.userData.bob?.obj],
    ['barracks', g => true],
    ['factory', g => !!g.userData.spin?.obj && g.userData.smokeStacks?.length === 2],
    ['radar', g => !!g.userData.spin?.obj && g.userData.spin.obj.rotation.z === 0],
    ['repair', g => !!g.userData.spin?.obj && !!g.userData.bob?.obj],
    ['tesla', g => !!g.userData.orb && g.userData.spinRings?.length === 2],
    ['outpost', g => true],
    ['laser', g => !!g.userData.bob?.obj],
    ['sam', g => !!g.userData.spin?.obj],
    ['railgun', g => !!g.userData.turret],
  ];
  for (const [type, check] of bldChecks) {
    const g = buildBuildingModel(type, 'player');
    let meshes = 0;
    g.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 10, `建筑 ${type} 应具备精雕 CAD 多层结构，实际 ${meshes}`);
    assert.ok(check(g), `建筑 ${type} 缺少预期动画/炮塔/烟囱挂点`);
  }

  // 验证军工多通道 PBR 纹理生成器在无 DOM 时安全返回 null，在有 DOM Canvas 时生成带 shared 标记的三通道纹理
  assert.equal(hullPlatePbr(0x255a96, 0x9eb0c0), null);
  const prevDoc = globalThis.document;
  const grad = { addColorStop() {} };
  const stubCtx = new Proxy({
    createLinearGradient: () => grad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => t[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 256, height: 256, getContext: () => stubCtx }) };
  try {
    const hull = hullPlatePbr(0x255a96, 0x9eb0c0, { rx: 1.5, ry: 1.5 });
    const steel = industrialSteelPbr(0x4a5765, { rx: 1.5, ry: 1.5 });
    const conc = concreteBunkerPbr(0x888d8d, { rx: 1.5, ry: 1.5 });
    assert.ok(hull?.map?.userData?.shared && hull?.normalMap?.userData?.shared && hull?.roughnessMap?.userData?.shared);
    assert.ok(steel?.map?.userData?.shared && steel?.normalMap?.userData?.shared);
    assert.ok(conc?.map?.userData?.shared && conc?.normalMap?.userData?.shared);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('PR11 全 23 款武器专属弹道/光束/炮口焰/命中毁伤、3D 弹片物理与 EMP 穹顶电弧校验', () => {
  // 1) WEAPONS 全部 23 款武器均在 WEAPON_VFX 中拥有专属视觉签名
  for (const key of Object.keys(WEAPONS)) {
    assert.ok(WEAPON_VFX[key], `武器 ${key} 缺少专属 WEAPON_VFX 配置`);
    assert.equal(getWeaponVfx(key), WEAPON_VFX[key]);
  }

  // 2) 高抛弹道（mlrsW / cruise）中段显著抬升，基洛夫航弹（kirovW）重力单调加速坠落
  const mlrsP = { alt0: 0.35, totalDist: 8 };
  const mlrsMid = projectileHeight(mlrsP, WEAPON_VFX.mlrsW, 0.5);
  assert.ok(mlrsMid > 2.5, `火箭炮高抛中段高度应 > 2.5，实际 ${mlrsMid}`);
  const kirovP = { alt0: 2.2, totalDist: 4 };
  assert.ok(projectileHeight(kirovP, WEAPON_VFX.kirovW, 0.25) > projectileHeight(kirovP, WEAPON_VFX.kirovW, 0.75));

  // 3) 6 形态弹丸池切换 + 轨炮沿途生成马赫激波环
  const scene = new THREE.Scene();
  const pool = createProjectilePool(scene, new THREE.Texture(), 6);
  const spawned = [];
  const fakeParts = {
    spawn: o => spawned.push(o),
    trail: (...args) => spawned.push({ trail: args }),
    ring: (...args) => spawned.push({ ring: args }),
    impact: (...args) => spawned.push({ impact: args }),
    explosion: (...args) => spawned.push({ explosion: args }),
    muzzle: (...args) => spawned.push({ muzzle: args }),
  };
  let machRings = 0;
  const fakeRenderer = {
    particles: fakeParts,
    stretchBetween: Renderer.prototype.stretchBetween,
    spawnMachRing() { machRings++; },
    spawnScorch() {},
    debris: new DebrisSystem(scene, 16),
    secondaryBooms: [],
    scheduleSecondaryBooms: Renderer.prototype.scheduleSecondaryBooms,
  };
  const variantChecks = [
    ['cannon', 'shell'], ['cruise', 'missile'], ['railW', 'rail'],
    ['plasmaW', 'plasma'], ['kirovW', 'bomb'], ['droneW', 'drone'],
  ];
  variantChecks.forEach(([wKey, expected], idx) => {
    const p = { x: 12, y: 12, tx: 18, ty: 12, weapon: wKey, alt0: 0.35, totalDist: 8 };
    updateProjectileVisual(pool[idx], p, getWeaponVfx(wKey), 1.0, fakeParts, { x: 10, y: 0.35, z: 12 }, 0.05, fakeRenderer);
    for (const [vk, node] of Object.entries(pool[idx].userData.variants)) {
      assert.equal(node.visible, vk === expected, `${wKey} 应仅显示 ${expected} 弹丸形态`);
    }
  });
  assert.ok(machRings >= 1, '电磁轨道炮飞行途中应留下空中马赫电磁环');

  // 4) 5 款特征直射光束（光棱双螺旋 / 极光螺旋 / 幻影热浪 / 狙击音爆环 / 磁暴分叉电弧）
  const p1 = new THREE.Vector3(10, 0.5, 10), p2 = new THREE.Vector3(16, 0.5, 12);
  for (const [weapon, type, minChildren] of [
    ['prismW', 'beam', 6], ['beam', 'beam', 7], ['mirageW', 'beam', 4], ['sniperW', 'tracer', 6], ['teslaW', 'beam', 20],
  ]) {
    const f = { type, weapon, x1: 10, y1: 10, x2: 16, y2: 12, color: '#62e8ff', jag: weapon === 'teslaW' };
    const mesh = buildSignatureBeam(fakeRenderer, f, p1, p2, new THREE.Texture());
    assert.ok(mesh.children.length >= minChildren, `${weapon} 光束应包含多层特征几何，实际 ${mesh.children.length}`);
  }

  // 5) 武器专属命中（等离子内爆 / 轨炮穿甲 / 温压爆炸 / 建筑连环殉爆）+ 3D 弹片物理弹跳
  triggerWeaponImpact(fakeRenderer, { weapon: 'plasmaW', x: 15, y: 15, r: 0.8 }, false);
  assert.ok(spawned.some(s => s.ring && s.ring[4] === 0x4cf6ff), '等离子重炮命中应释放青碧离子冲击波');
  triggerWeaponImpact(fakeRenderer, { weapon: 'railW', x: 16, y: 15, r: 0.6, dir: 0.5 }, false);
  triggerWeaponImpact(fakeRenderer, { x: 20, y: 20, r: 1.8, bw: 3, bh: 3 }, false);
  assert.equal(fakeRenderer.secondaryBooms.length, 3, '3×3 建筑阵亡应排期 3 次延迟连环内爆');
  assert.ok(fakeRenderer.debris.items.some(it => it.active), '重型命中与建筑毁伤应触发 3D 弹片崩飞');
  for (let i = 0; i < 40; i++) fakeRenderer.debris.update(0.05, fakeParts);
  fakeRenderer.debris.reset();
  assert.ok(fakeRenderer.debris.items.every(it => !it.active), 'reset 后 3D 弹片池应全部回收');

  // 6) 炮口焰与 EMP 3D 穹顶电弧触须
  triggerWeaponMuzzle(fakeParts, { weapon: 'railW', x: 10, y: 10, dir: 0, alt: 0.5 });
  triggerWeaponMuzzle(fakeParts, { weapon: 'mlrsW', x: 10, y: 10, dir: 0, alt: 0.5 });
  const empGroup = buildEmpDomeAndTendrils(fakeRenderer, 15, 15, 4.5);
  assert.ok(empGroup.children.length >= 25, 'EMP 应生成 3D 线框穹顶与 6 条辐射地电弧触须');
  const machPool = createMachRingPool(scene, 4);
  assert.equal(machPool.pool.length, 4);
});

test('PR12 装备成长可视进化、分材质克制受击反馈、Boss 警报与三幕剧情战役全流程校验', () => {
  // 1) 晋升 Lv2/Lv3 产出 promote 光柱特效与事件；敌方终极单位入场触发 bossAlert（去重）
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  w.tickCount = 25;
  const tank = w.addUnit('player', 'cheetah', 20, 70);
  w.addXp(tank, 700);
  assert.equal(tank.level, 2, '700 XP 应晋升至 Lv3 精英王牌（level=2）');
  assert.ok(w.fx.some(f => f.type === 'promote' && f.level === 2), '晋升应产出 promote 冲天光柱特效');
  assert.ok(w.events.some(e => e.type === 'promote' && e.level === 2 && e.unitType === 'cheetah'));
  const pillar = buildPromotePillar(20, 70, 2);
  assert.equal(pillar.children.length, 4, '晋升光柱应含渐变光幕、双升腾光环与星徽');
  assert.ok(pillar.children[0].userData.veilMat, '晋升光幕应使用垂直渐隐 ShaderMaterial');

  w.addUnit('enemy', 'kirov', 70, 20);
  w.addUnit('enemy', 'kirov', 72, 22);
  assert.equal(w.events.filter(e => e.type === 'bossAlert' && e.unitType === 'kirov').length, 1, '同种 Boss 首现仅警报一次');

  // 2) 分材质与分克制受击反馈（重甲跳弹 / 混凝土建筑粉尘 / 复合甲偏导 / 王牌破甲星爆）
  const enemyTank = w.addUnit('enemy', 'tyrant', 24, 70);
  const enemyBld = w.addBuilding('enemy', 'barracks', 28, 70);
  w.upgrades.enemy.owned.add('composite');
  const rifle = w.addUnit('player', 'rifle', 22, 70);
  applyDamage(w, enemyTank, 12, 'bullet', rifle);
  const ricochetFx = w.fx.find(f => f.type === 'hitMat' && f.armor === 'heavy' && f.mult <= 0.5);
  assert.ok(ricochetFx, '步兵子弹打重坦应产出 mult <= 0.5 跳弹受击事件');
  applyDamage(w, enemyBld, 50, 'shell', tank);
  const bldFx = w.fx.find(f => f.type === 'hitMat' && f.armor === 'building');
  assert.ok(bldFx, '炮弹命中建筑应产出 building 混凝土受击事件');

  const spawned = [];
  const fakeParts = { spawn: o => spawned.push(o), ring: (...a) => spawned.push({ ring: a }) };
  const fakeRend = {
    particles: fakeParts,
    debris: { burst: (...a) => spawned.push({ debris: a }) },
    stretchBetween(m, a, b) { m.position.copy(a).lerp(b, 0.5); m.scale.y = a.distanceTo(b); },
  };
  triggerMaterialHit(fakeRend, ricochetFx);
  assert.ok(spawned.some(s => s.layer === 'spark' && s.bounce), '重甲跳弹应迸发反弹跳弹火星');
  const ricMesh = buildMaterialHitMesh(fakeRend, { ...ricochetFx, comp: true });
  assert.ok(ricMesh && ricMesh.children.length >= 5, '跳弹+复合甲应生成 3D 擦弹光针与钢蓝偏导盾弧');
  spawned.length = 0;
  triggerMaterialHit(fakeRend, bldFx);
  assert.ok(spawned.some(s => s.layer === 'smoke' && s.col0 === 0xd0cbc0), '建筑受击应扬起灰白混凝土粉尘');
  assert.ok(spawned.some(s => s.debris), '建筑受击应崩飞水泥碎块');
  const bldMesh = buildMaterialHitMesh(fakeRend, { ...bldFx, vet: 0 });
  assert.ok(bldMesh && bldMesh.children.length === 6, '建筑受击应生成 6 块崩飞水泥石块');
  spawned.length = 0;
  triggerMaterialHit(fakeRend, { x: 24, y: 70, armor: 'heavy', mult: 1.3, vet: 2, comp: true });
  assert.ok(spawned.some(s => s.ring && s.ring[4] === 0xffe066), '克制破甲/Lv3 精英应释放白金破甲微环');
  const critMesh = buildMaterialHitMesh(fakeRend, { x: 24, y: 70, armor: 'heavy', mult: 1.3, vet: 2, comp: false });
  assert.ok(critMesh && critMesh.children.length === 5, '克制破甲/Lv3 暴击应生成四向白金星芒与高压微环');

  // 3) 剧情战役初始化与中期戏剧触发（援军空降 + 天象切换 + 目标推进）
  assert.ok(CAMPAIGN_ORDER.includes('first_contact') && CAMPAIGN_ORDER.includes('bridge_hold') && CAMPAIGN_ORDER.includes('obsidian_core') && CAMPAIGN_ORDER.includes('orbital_endgame'));
  for (const id of CAMPAIGN_ORDER) {
    const m = CAMPAIGN_MISSIONS[id];
    const match = createMatch({ seed: m.seed, map: m.map, mode: GAME_MODES.campaign, mission: id, fund: m.fund });
    assert.ok(match.campaign, `战役 ${id} 应挂载 CampaignDirector`);
    assert.equal(match.world.campaignState.stage, 1);
    assert.ok(match.world.events.some(e => e.type === 'eva'), `战役 ${id} 开局应触发 EVA 通讯简报`);
    assert.ok(match.world.events.some(e => e.type === 'weatherShift'), `战役 ${id} 开局应设置剧情天象`);
  }
  const bridge = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold', fund: 6500 });
  bridge.world.events.length = 0;
  bridge.world.stats.player.kills = 4;
  bridge.campaign.tick();
  assert.equal(bridge.world.campaignState.stage, 2, '击退先锋后应推进至阶段 2');
  assert.ok(bridge.world.events.some(e => e.type === 'dramaBanner' && e.level === 'gold'), '援军抵达应触发金色高光横幅');
  assert.ok(bridge.world.events.some(e => e.type === 'weatherShift' && e.lightning), '高潮事件应触发雷暴闪电天象切换');
});
