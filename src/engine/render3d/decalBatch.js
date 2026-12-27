// L2 Reusable 3D Engine Core — GPU InstancedMesh Ground Decal Ring-Buffer Batcher
// Collapses hundreds of ground decal meshes into 1 InstancedMesh draw call per layer,
// with per-instance opacity (`aAlpha`), optional per-instance tinting, pluggable material shader hook & zero-leak disposal.

import * as THREE from '../../../vendor/three.module.min.js';

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();
const _hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

export function applyInstanceAlphaHook(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vInstanceAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceAlpha = aAlpha;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceAlpha;')
      .replace('#include <tonemapping_fragment>', 'if (vInstanceAlpha <= 0.004) discard;\ngl_FragColor.a *= vInstanceAlpha;\n#include <tonemapping_fragment>');
  };
  material.customProgramCacheKey = () => 'decal-instance-alpha-only';
}

const applyStandaloneInstanceAlpha = applyInstanceAlphaHook;

export class GroundDecalBatch {
  constructor(scene, {
    capacity,
    map,
    width = 1,
    height = 1,
    opacity = 1,
    blending = THREE.NormalBlending,
    renderOrder = 1,
    applyMaterialHook = null,
    useColor = false,
  }) {
    this.scene = scene;
    this.capacity = capacity;
    this.useColor = useColor;
    this.cursor = 0;
    this.activeCount = 0;

    const geo = new THREE.PlaneGeometry(width, height);
    geo.rotateX(-Math.PI / 2);
    const alphaArr = new Float32Array(capacity);
    this.alphaAttr = new THREE.InstancedBufferAttribute(alphaArr, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', this.alphaAttr);

    const mat = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      opacity,
      blending,
      depthWrite: false,
    });
    if (typeof applyMaterialHook === 'function') applyMaterialHook(mat);
    else applyStandaloneInstanceAlpha(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.visible = false;
    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, _hiddenMat);
      if (useColor) mesh.setColorAt(i, _col.setHex(0xffffff));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);

    this.geometry = geo;
    this.material = mat;
    this.mesh = mesh;
    this.slots = Array.from({ length: capacity }, () => ({
      active: false,
      baseAlpha: 1,
      ttl: 0,
      maxTtl: 0,
      age: 0,
    }));
  }

  stamp({ x, y, z, rotY = 0, sx = 1, sz = sx, alpha = 1, ttl = 0, maxTtl = 0, tintHex = null }) {
    const idx = this.cursor;
    this.cursor = (idx + 1) % this.capacity;
    const slot = this.slots[idx];
    if (!slot.active) this.activeCount++;
    slot.active = true;
    slot.baseAlpha = alpha;
    slot.ttl = ttl;
    slot.maxTtl = maxTtl || ttl;
    slot.age = 0;

    _pos.set(x, y, z);
    _quat.setFromAxisAngle(_up, rotY);
    _scale.set(sx, 1, sz);
    _mat.compose(_pos, _quat, _scale);
    this.mesh.setMatrixAt(idx, _mat);
    this.mesh.instanceMatrix.needsUpdate = true;

    this.alphaAttr.array[idx] = alpha;
    this.alphaAttr.needsUpdate = true;

    if (this.useColor) {
      this.mesh.setColorAt(idx, _col.setHex(tintHex ?? 0xffffff));
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    this.mesh.visible = true;
    return idx;
  }

  _hideSlot(idx) {
    const slot = this.slots[idx];
    if (!slot.active) return;
    slot.active = false;
    slot.ttl = 0;
    this.activeCount = Math.max(0, this.activeCount - 1);
    this.mesh.setMatrixAt(idx, _hiddenMat);
    this.alphaAttr.array[idx] = 0;
  }

  updateCooling(dt) {
    if (!(dt > 0) || this.activeCount === 0) return;
    let alphaDirty = false;
    let matrixDirty = false;
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      slot.ttl -= dt;
      if (slot.ttl <= 0) {
        this._hideSlot(i);
        alphaDirty = true;
        matrixDirty = true;
      } else {
        const k = slot.ttl / (slot.maxTtl || 4.2);
        this.alphaAttr.array[i] = slot.baseAlpha * k * k;
        alphaDirty = true;
      }
    }
    if (alphaDirty) this.alphaAttr.needsUpdate = true;
    if (matrixDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.activeCount === 0) this.mesh.visible = false;
    }
  }

  updateAging(dt, fadeStart = 28, maxAge = 45) {
    if (!(dt > 0) || this.activeCount === 0) return;
    let alphaDirty = false;
    let matrixDirty = false;
    const fadeSpan = Math.max(1, maxAge - fadeStart + 2);
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age > maxAge) {
        this._hideSlot(i);
        alphaDirty = true;
        matrixDirty = true;
      } else if (slot.age > fadeStart) {
        this.alphaAttr.array[i] = slot.baseAlpha * Math.max(0.12, 1 - (slot.age - fadeStart) / fadeSpan);
        alphaDirty = true;
      }
    }
    if (alphaDirty) this.alphaAttr.needsUpdate = true;
    if (matrixDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.activeCount === 0) this.mesh.visible = false;
    }
  }

  reset() {
    if (!this.mesh) return;
    for (let i = 0; i < this.capacity; i++) {
      this.slots[i].active = false;
      this.slots[i].ttl = 0;
      this.slots[i].age = 0;
      this.mesh.setMatrixAt(i, _hiddenMat);
      this.alphaAttr.array[i] = 0;
      if (this.useColor) this.mesh.setColorAt(i, _col.setHex(0xffffff));
    }
    this.activeCount = 0;
    this.cursor = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    if (this.mesh) {
      this.scene?.remove(this.mesh);
      this.mesh.dispose?.();
      this.mesh = null;
    }
    this.geometry?.dispose?.();
    this.geometry = null;
    this.material?.dispose?.();
    this.material = null;
    this.activeCount = 0;
    this.cursor = 0;
  }
}
