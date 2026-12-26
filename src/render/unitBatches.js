import * as THREE from '../../vendor/three.module.min.js';
import { UNITS } from '../config.js';
import { buildUnitModel } from './models.js';
import { optimizeStaticMeshes } from './meshOptimizer.js';

const batchTypes = new Set(['rifle', 'rocket', 'engineer', 'cheetah', 'tyrant', 'hunter', 'mlrs']);

function unitModel(type, side, contactTexture) {
  const group = optimizeStaticMeshes(buildUnitModel(type, side));
  if (!UNITS[type].fly) {
    const size = type === 'falcon' ? 3.5 : type === 'hovercraft' ? 1.95 : type === 'terror_drone' ? 0.96 : type === 'tesla_trooper' ? 0.68 : UNITS[type].uniqueHero ? .92 : type === 'flamer' ? .64 : UNITS[type].inf ? .46 : (type === 'titan' || type === 'apoc') ? 2.35 : 1.48;
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(size, size * .82),
      new THREE.MeshBasicMaterial({ map: contactTexture, transparent: true, opacity: (type === 'titan' || type === 'apoc') ? 0.92 : 0.84, depthWrite: false }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(-.06, .032, 0);
    contact.renderOrder = 2;
    group.add(contact);
  }
  return group;
}

function bindParts(value, indices, nodes) {
  if (value?.isObject3D) return nodes[indices.get(value)];
  if (Array.isArray(value)) return value.map(entry => bindParts(entry, indices, nodes));
  if (!value || typeof value !== 'object') return value;
  const data = {};
  for (const [key, entry] of Object.entries(value)) data[key] = bindParts(entry, indices, nodes);
  return data;
}

class UnitBatch {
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
      for (let part = 0; part < meshes.length; part++) this.instances[part].setMatrixAt(index, meshes[part].matrixWorld);
    }
    for (const mesh of this.instances) {
      mesh.visible = count > 0;
      mesh.count = count;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
    this.pending.length = 0;
  }
}

export class UnitBatches {
  constructor(scene, contactTexture) {
    this.scene = scene;
    this.contactTexture = contactTexture;
    this.batches = new Map();
    this.frustum = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
    this.bounds = new THREE.Sphere();
  }

  setCamera(camera) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  inView(unit) {
    if (unit.type === 'falcon') return true;
    this.bounds.center.set(unit.x, 1, unit.y);
    this.bounds.radius = UNITS[unit.type].fly ? 6 : 3;
    return this.frustum.intersectsSphere(this.bounds);
  }

  create(type, side) {
    if (!batchTypes.has(type)) return { group: unitModel(type, side, this.contactTexture) };
    const key = `${side}:${type}`;
    if (!this.batches.has(key)) this.batches.set(key, new UnitBatch(this.scene, unitModel(type, side, this.contactTexture)));
    return this.batches.get(key).create();
  }

  flush() {
    for (const batch of this.batches.values()) batch.flush();
  }

  reset() {
    for (const batch of this.batches.values()) {
      batch.clearInstances();
      for (const part of batch.parts) {
        if (part.geometry && !part.geometry.userData?.shared) part.geometry.dispose();
      }
      for (const material of batch.materials) {
        if (material.map && material.map !== this.contactTexture && !material.map.userData?.shared) material.map.dispose();
        if (!material.userData?.shared) material.dispose();
      }
    }
    this.batches.clear();
  }
}
