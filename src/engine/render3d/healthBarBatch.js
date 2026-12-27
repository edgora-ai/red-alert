// L2 Reusable GPU-Instanced 3D Billboard Health Bar Batch — Pure Three.js (Zero Red Alert Imports)
// Renders hundreds of damaged unit/building health bars (with delayed damage-chip trail, top highlight & armor ticks)
// in ONE single WebGL Draw Call with ZERO per-entity CanvasTextures and ZERO mid-battle texImage2D uploads.

import * as THREE from '../../../vendor/three.module.min.js';

const VERT = /* glsl */`
  attribute vec3 aWorldPos;
  attribute vec2 aSize;
  attribute vec3 aFill;
  attribute vec3 aColor;
  varying vec2 vUv;
  varying vec3 vFill;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vFill = aFill;
    vColor = aColor;
    vec4 mvPos = viewMatrix * vec4(aWorldPos, 1.0);
    mvPos.xy += position.xy * aSize;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRAG = /* glsl */`
  varying vec2 vUv;
  varying vec3 vFill;
  varying vec3 vColor;
  void main() {
    // Linear-space tactical frame & icy rim (output encoded cleanly via #include <colorspace_fragment>)
    float bx = 0.032;
    float by = 0.14;
    if (vUv.x < bx || vUv.x > 1.0 - bx || vUv.y < by || vUv.y > 1.0 - by) {
      bool outer = vUv.x < bx * 0.55 || vUv.x > 1.0 - bx * 0.55 || vUv.y < by * 0.55 || vUv.y > 1.0 - by * 0.55;
      gl_FragColor = outer ? vec4(0.456, 0.644, 0.831, 0.42) : vec4(0.0022, 0.0052, 0.0097, 0.94);
      #include <colorspace_fragment>
      return;
    }
    float u = (vUv.x - bx) / (1.0 - 2.0 * bx);
    float v = (vUv.y - by) / (1.0 - 2.0 * by);
    float hp = clamp(vFill.x, 0.0, 1.0);
    float chip = clamp(vFill.y, 0.0, 1.0);
    float segs = vFill.z;
    vec3 col = vec3(0.0022, 0.0052, 0.0097);
    if (u <= chip) {
      col = vec3(0.76, 0.58, 0.25);
    }
    if (u <= hp) {
      col = vColor;
      if (v > 0.72) col = mix(col, vec3(0.78), 0.26);
    }
    if (segs > 1.5) {
      float segPos = fract(u * segs);
      if (u > 0.04 && u < 0.96 && (segPos < 0.038 || segPos > 0.962)) {
        col = mix(col, vec3(0.0022, 0.0052, 0.0097), 0.78);
      }
    }
    gl_FragColor = vec4(col, 0.96);
    #include <colorspace_fragment>
  }
`;

const _tmpColor = new THREE.Color();

export class InstancedHealthBarBatch {
  constructor(scene, { initialCapacity = 64, renderOrder = 20 } = {}) {
    this.scene = scene;
    this.renderOrder = renderOrder;
    this.capacity = Math.max(16, initialCapacity);
    this.count = 0;
    this.pending = [];
    this._disposed = false;
    this._buildMesh(this.capacity);
  }

  _buildMesh(cap) {
    if (this.mesh) {
      this.scene?.remove?.(this.mesh);
      this.geo?.dispose?.();
    }
    this.capacity = cap;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;
    base.dispose();

    this.posArr = new Float32Array(cap * 3);
    this.sizeArr = new Float32Array(cap * 2);
    this.fillArr = new Float32Array(cap * 3);
    this.colArr = new Float32Array(cap * 3);

    geo.setAttribute('aWorldPos', new THREE.InstancedBufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(this.sizeArr, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aFill', new THREE.InstancedBufferAttribute(this.fillArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(this.colArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;

    if (!this.mat) {
      this.mat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
      });
    }
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = this.renderOrder;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.scene?.add?.(this.mesh);
  }

  submit(entry) {
    if (this._disposed || !entry) return;
    this.pending.push(entry);
  }

  flush() {
    if (this._disposed) return;
    const n = this.pending.length;
    if (n === 0) {
      this.count = 0;
      if (this.geo) this.geo.instanceCount = 0;
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (n > this.capacity) {
      this._buildMesh(Math.max(64, THREE.MathUtils.ceilPowerOfTwo(n)));
    }
    for (let i = 0; i < n; i++) {
      const b = this.pending[i];
      const i3 = i * 3, i2 = i * 2;
      this.posArr[i3] = b.x;
      this.posArr[i3 + 1] = b.y;
      this.posArr[i3 + 2] = b.z;
      this.sizeArr[i2] = b.w;
      this.sizeArr[i2 + 1] = b.h;
      this.fillArr[i3] = b.hp;
      this.fillArr[i3 + 1] = b.chip;
      this.fillArr[i3 + 2] = b.segs || 1;
      _tmpColor.set(b.color || '#4da3ff');
      // Upload linear RGB directly — #include <colorspace_fragment> encodes cleanly for both PostFX HDR & lowfx sRGB
      this.colArr[i3] = Math.min(0.80, _tmpColor.r);
      this.colArr[i3 + 1] = Math.min(0.80, _tmpColor.g);
      this.colArr[i3 + 2] = Math.min(0.80, _tmpColor.b);
    }
    this.count = n;
    this.geo.instanceCount = n;
    this.geo.attributes.aWorldPos.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aFill.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.mesh.visible = true;
    this.pending.length = 0;
  }

  reset() {
    this.pending.length = 0;
    this.count = 0;
    if (this.geo) this.geo.instanceCount = 0;
    if (this.mesh) this.mesh.visible = false;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.pending.length = 0;
    this.count = 0;
    if (this.mesh) {
      this.scene?.remove?.(this.mesh);
      this.mesh = null;
    }
    this.geo?.dispose?.();
    this.geo = null;
    this.mat?.dispose?.();
    this.mat = null;
  }
}
