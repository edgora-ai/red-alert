// L2 Reusable Multi-Part Hierarchical InstancedMesh Batcher — Pure Three.js (Zero Red Alert Imports)
// Preserves per-entity animated sub-node transforms (turrets, legs, rotors), supports per-entity flash unbatching,
// power-of-two capacity growth, frustum sphere culling, and shared-resource-safe GPU teardown.

import * as THREE from '../../../vendor/three.module.min.js';

function bindParts(value, indices, nodes) {
  if (value?.isObject3D) return nodes[indices.get(value)];
  if (Array.isArray(value)) return value.map(entry => bindParts(entry, indices, nodes));
  if (!value || typeof value !== 'object') return value;
  const data = {};
  for (const [key, entry] of Object.entries(value)) data[key] = bindParts(entry, indices, nodes);
  return data;
}

function disposeBatchEntry(batch, sharedTextures = null) {
  if (!batch) return;
  if (typeof batch.clearInstances === 'function') batch.clearInstances();
  const disposedGeos = new Set();
  const disposedMaps = new Set();
  for (const part of batch.parts || []) {
    const geo = part?.geometry;
    if (geo && !disposedGeos.has(geo) && !geo.userData?.shared) {
      disposedGeos.add(geo);
      geo.dispose();
    }
  }
  for (const material of batch.materials || []) {
    if (!material) continue;
    const map = material.map;
    if (map && !disposedMaps.has(map) && !(sharedTextures && sharedTextures.has(map)) && !map.userData?.shared) {
      disposedMaps.add(map);
      map.dispose();
    }
    if (!material.userData?.shared) material.dispose();
  }
}

export class InstancedModelBatch {
  constructor(scene, template) {
    this.scene = scene;
    this.template = template;
    this.indices = new Map();
    this.bindings = [];
    this.parts = [];
    this.instances = [];
    this.pending = [];
    template.traverse(node => {
      const index = this.indices.size;
      this.indices.set(node, index);
      if (node.isMesh) this.parts.push(node);
      if (Object.keys(node.userData).length) {
        this.bindings.push([index, node.userData]);
        node.userData = {};
      }
    });
    this.materials = new Set(this.parts.map(part => part.material));
  }

  create() {
    const group = this.template.clone();
    const nodes = [], meshes = [];
    group.traverse(node => {
      nodes.push(node);
      if (!node.isMesh) return;
      node.visible = false;
      meshes.push(node);
    });
    for (const [index, data] of this.bindings) nodes[index].userData = bindParts(data, this.indices, nodes);
    return { group, meshes, batch: this };
  }

  submit(record) {
    if (record.meshes[0].visible !== !!record.flashed) {
      for (const mesh of record.meshes) mesh.visible = !!record.flashed;
    }
    if (!record.flashed) this.pending.push(record);
  }

  clearInstances() {
    for (const mesh of this.instances) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.instances.length = 0;
  }

  flush() {
    const count = this.pending.length;
    if (count > (this.instances[0]?.instanceMatrix.count ?? 0)) {
      this.clearInstances();
      const capacity = Math.max(8, THREE.MathUtils.ceilPowerOfTwo(count));
      for (const part of this.parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
        mesh.castShadow = part.castShadow;
        mesh.receiveShadow = part.receiveShadow;
        mesh.renderOrder = part.renderOrder;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.instances.push(mesh);
        this.scene.add(mesh);
      }
    }
    for (let index = 0; index < count; index++) {
      const { group, meshes } = this.pending[index];
      group.updateMatrixWorld();
      for (let part = 0; part < meshes.length; part++) {
        this.instances[part].setMatrixAt(index, meshes[part].matrixWorld);
      }
    }
    for (const mesh of this.instances) {
      mesh.visible = count > 0;
      mesh.count = count;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
    this.pending.length = 0;
  }

  dispose({ sharedTextures = null } = {}) {
    disposeBatchEntry(this, sharedTextures);
  }
}

export class InstancedModelBatcher {
  constructor(scene, { sharedTextures = null } = {}) {
    this.scene = scene;
    this.sharedTextures = sharedTextures;
    this.batches = new Map();
    this.frustum = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
    this.bounds = new THREE.Sphere();
  }

  setCamera(camera) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }

  inFrustumSphere(x, y, z, radius = 3) {
    this.bounds.center.set(x, y, z);
    this.bounds.radius = radius;
    return this.frustum.intersectsSphere(this.bounds);
  }

  createInstance(batchKey, buildTemplate, { batched = true } = {}) {
    if (!batched) return { group: buildTemplate() };
    let batch = this.batches.get(batchKey);
    if (!batch) {
      batch = new InstancedModelBatch(this.scene, buildTemplate());
      this.batches.set(batchKey, batch);
    }
    return batch.create();
  }

  flush() {
    for (const batch of this.batches.values()) batch.flush();
  }

  reset() {
    for (const batch of this.batches.values()) {
      if (typeof batch.dispose === 'function') {
        batch.dispose({ sharedTextures: this.sharedTextures });
      } else {
        disposeBatchEntry(batch, this.sharedTextures);
      }
    }
    this.batches.clear();
  }
}
