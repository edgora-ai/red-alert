// L2 Reusable Multi-Part Hierarchical InstancedMesh Batcher — Pure Three.js (Zero Red Alert Imports)
// Preserves per-entity animated sub-node transforms (turrets, legs, rotors), supports per-entity flash unbatching,
// multi-material meshes, power-of-two capacity growth, frustum sphere culling, and idempotent shared-resource-safe GPU teardown.

import * as THREE from '../../../vendor/three.module.min.js';

function bindParts(value, indices, nodes, seen = new WeakMap()) {
  if (value?.isObject3D) return indices.has(value) ? nodes[indices.get(value)] : value;
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    if (seen.has(value)) return seen.get(value);
    const out = [];
    seen.set(value, out);
    for (let i = 0; i < value.length; i++) out[i] = bindParts(value[i], indices, nodes, seen);
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  if (seen.has(value)) return seen.get(value);
  const data = {};
  seen.set(value, data);
  for (const [key, entry] of Object.entries(value)) {
    data[key] = bindParts(entry, indices, nodes, seen);
  }
  return data;
}

function iterMaterials(raw) {
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function disposeBatchEntry(batch, sharedTextures = null, tracking = null) {
  if (!batch || batch._disposed) return;
  batch._disposed = true;
  if (typeof batch.clearInstances === 'function') batch.clearInstances();
  const disposedGeos = tracking?.geos ?? new Set();
  const disposedMats = tracking?.mats ?? new Set();
  const disposedMaps = tracking?.maps ?? new Set();
  for (const part of batch.parts || []) {
    const geo = part?.geometry;
    if (geo && !disposedGeos.has(geo) && !geo.userData?.shared) {
      disposedGeos.add(geo);
      geo.dispose?.();
    }
  }
  for (const entry of batch.materials || []) {
    for (const material of iterMaterials(entry)) {
      if (!material || disposedMats.has(material) || material.userData?.shared) continue;
      disposedMats.add(material);
      const map = material.map;
      if (map && !disposedMaps.has(map) && !(sharedTextures && sharedTextures.has(map)) && !map.userData?.shared) {
        disposedMaps.add(map);
        map.dispose?.();
      }
      material.dispose?.();
    }
  }
  if (Array.isArray(batch.pending)) batch.pending.length = 0;
  if (Array.isArray(batch.parts)) batch.parts.length = 0;
  if (Array.isArray(batch.bindings)) batch.bindings.length = 0;
  batch.materials?.clear?.();
  batch.geometries?.clear?.();
  batch.textures?.clear?.();
  batch.indices?.clear?.();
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
    this.materials = new Set();
    this.geometries = new Set();
    this.textures = new Set();
    this.rootUserData = { ...(template.userData || {}) };
    this._disposed = false;
    template.traverse(node => {
      const index = this.indices.size;
      this.indices.set(node, index);
      if (node.isMesh) {
        this.parts.push(node);
        if (node.geometry) this.geometries.add(node.geometry);
        for (const mat of iterMaterials(node.material)) {
          if (!mat) continue;
          this.materials.add(mat);
          if (mat.map) this.textures.add(mat.map);
        }
      }
      if (Object.keys(node.userData).length) {
        this.bindings.push([index, node.userData]);
        node.userData = {};
      }
    });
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
    if (!record?.meshes?.length) return;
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
    if (!this.parts.length) {
      this.pending.length = 0;
      return;
    }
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

  dispose({ sharedTextures = null, tracking = null } = {}) {
    disposeBatchEntry(this, sharedTextures, tracking);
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
    const tracking = { geos: new Set(), mats: new Set(), maps: new Set() };
    for (const batch of this.batches.values()) {
      if (typeof batch.dispose === 'function') {
        batch.dispose({ sharedTextures: this.sharedTextures, tracking });
      } else {
        disposeBatchEntry(batch, this.sharedTextures, tracking);
      }
    }
    this.batches.clear();
  }
}
