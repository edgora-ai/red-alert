import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.min.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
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
