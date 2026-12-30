// L2 Reusable 3D Render Toolkit — Damped RTS Orbital Camera Controller & Ground Raycast
// Zero game-specific literals or imports; depends strictly on vendor Three.js.

import * as THREE from '../../../vendor/three.module.min.js';

export class RtsCameraController {
  constructor(threeCamera, targetState = null, {
    baseFov = 45,
    horizRatio = 0.62,
    elevRatio = 0.80,
    damping = 18,
    focusDamping = 4.8,
    shakeDecay = 2.45,
    punchDecay = 5.4,
    punchLinearDecay = 0.35,
    punchFovDelta = 2.4,
    minDist = 8,
    maxDist = 90,
  } = {}) {
    this.cam3 = threeCamera;
    this.target = targetState || { x: 0, y: 0, dist: 24, yaw: 0 };
    if (!Number.isFinite(this.target.x)) this.target.x = 0;
    if (!Number.isFinite(this.target.y)) this.target.y = 0;
    if (!Number.isFinite(this.target.dist)) this.target.dist = 24;
    if (!Number.isFinite(this.target.yaw)) this.target.yaw = 0;
    this.view = { x: this.target.x, y: this.target.y, dist: this.target.dist, yaw: this.target.yaw };
    this.baseFov = baseFov;
    this.horizRatio = horizRatio;
    this.elevRatio = elevRatio;
    this.damping = damping;
    this.focusDamping = focusDamping;
    this.shakeDecay = shakeDecay;
    this.punchDecay = punchDecay;
    this.punchLinearDecay = punchLinearDecay;
    this.punchFovDelta = punchFovDelta;
    this.minDist = minDist;
    this.maxDist = maxDist;
    this.trauma = 0;
    this.impactPunch = 0;
    this._focus = null;
    this._needsSnap = true;
    this._ray = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._proj = new THREE.Vector3();
  }

  snap(targetOverride = null, { syncCamera = false } = {}) {
    if (targetOverride) this.target = targetOverride;
    this.view = {
      x: Number.isFinite(this.target.x) ? this.target.x : 0,
      y: Number.isFinite(this.target.y) ? this.target.y : 0,
      dist: Number.isFinite(this.target.dist) ? this.target.dist : 24,
      yaw: Number.isFinite(this.target.yaw) ? this.target.yaw : 0,
    };
    this._needsSnap = false;
    if (syncCamera && this.cam3) this.update(0);
    return this.view;
  }

  setAspect(vw, vh) {
    if (!this.cam3 || !(vw > 0 && vh > 0)) return;
    this.cam3.aspect = vw / vh;
    this.cam3.updateProjectionMatrix();
  }

  addShake(amount, enabled = true) {
    if (!enabled) return;
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount || 0));
  }

  triggerImpactPunch(amount = 0.8) {
    this.impactPunch = Math.min(1.4, Math.max(this.impactPunch || 0, amount));
  }

  focusTarget(wx, wy, durationSec = 2.2) {
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
    this._focus = { x: wx, y: wy, ttl: Math.max(0.05, durationSec) };
  }

  cancelFocus() {
    this._focus = null;
  }

  panByScreenDelta(dxPx, dyPx, speed = 0.045, bounds = null) {
    this.cancelFocus();
    const yaw = this.target.yaw || 0;
    const scale = (this.target.dist / 24) * speed;
    const rx = Math.cos(yaw), ry = -Math.sin(yaw);
    const fx = -Math.sin(yaw), fy = -Math.cos(yaw);
    this.target.x += (-dxPx * rx + dyPx * fx) * scale;
    this.target.y += (-dxPx * ry + dyPx * fy) * scale;
    this.clampTarget(bounds);
  }

  zoomBy(delta, bounds = null) {
    this.target.dist = Math.max(this.minDist, Math.min(this.maxDist, (this.target.dist || 24) + delta));
    this.clampTarget(bounds);
  }

  orbitBy(deltaRad) {
    this.target.yaw = (this.target.yaw || 0) + deltaRad;
  }

  setTarget(wx, wy, bounds = null) {
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
    this.cancelFocus();
    this.target.x = wx;
    this.target.y = wy;
    this.clampTarget(bounds);
  }

  clampTarget(bounds = null) {
    if (!bounds) return;
    const minX = bounds.minX ?? 0;
    const maxX = bounds.maxX ?? bounds.w ?? 64;
    const minY = bounds.minY ?? 0;
    const maxY = bounds.maxY ?? bounds.h ?? 64;
    this.target.x = Math.max(minX, Math.min(maxX, this.target.x));
    this.target.y = Math.max(minY, Math.min(maxY, this.target.y));
  }

  update(dt, { timeSec = null, snap = false } = {}) {
    const safeDt = dt > 0 ? dt : 0;
    if (this._focus && safeDt > 0) {
      this._focus.ttl -= safeDt;
      const fk = 1 - Math.exp(-Math.min(0.05, safeDt) * this.focusDamping);
      this.target.x += (this._focus.x - this.target.x) * fk;
      this.target.y += (this._focus.y - this.target.y) * fk;
      if (this._focus.ttl <= 0) this._focus = null;
    }

    if (!this.view || this._needsSnap || snap || !(safeDt > 0)) {
      this.snap();
    } else {
      const clampedDt = Math.min(0.05, safeDt);
      const k = 1 - Math.exp(-clampedDt * this.damping);
      this.view.x += (this.target.x - this.view.x) * k;
      this.view.y += (this.target.y - this.view.y) * k;
      this.view.dist += (this.target.dist - this.view.dist) * k;
      const dyaw = ((this.target.yaw - this.view.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.view.yaw += dyaw * k;
    }

    const { x, y, dist, yaw } = this.view;
    const px = x + Math.sin(yaw) * dist * this.horizRatio;
    const pz = y + Math.cos(yaw) * dist * this.horizRatio;
    const py = dist * this.elevRatio;

    if (this.cam3) {
      this.cam3.position.set(px, py, pz);
      this.cam3.lookAt(x, 0, y);

      this.trauma = Math.max(0, this.trauma - safeDt * this.shakeDecay);
      if (this.trauma > 0) {
        const sh = this.trauma * this.trauma;
        const t = timeSec ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
        this.cam3.position.x += (Math.sin(t * 61) * 0.6 + Math.sin(t * 47.3) * 0.4) * sh * 0.55;
        this.cam3.position.z += (Math.sin(t * 53.7 + 2) * 0.6 + Math.sin(t * 39.1) * 0.4) * sh * 0.55;
        this.cam3.position.y += Math.sin(t * 71.3) * sh * 0.3;
        this.cam3.rotateZ(Math.sin(t * 44.6) * sh * 0.018);
      }

      if ((this.impactPunch || 0) > 0.002) {
        if (safeDt > 0) {
          this.impactPunch = Math.max(0, this.impactPunch * Math.exp(-safeDt * this.punchDecay) - safeDt * this.punchLinearDecay);
        }
        this.cam3.fov = this.baseFov - this.impactPunch * this.punchFovDelta;
        this.cam3.updateProjectionMatrix();
      } else if (this.cam3.fov !== this.baseFov) {
        this.cam3.fov = this.baseFov;
        this.cam3.updateProjectionMatrix();
      }
      this.cam3.updateMatrixWorld?.();
    }

    return { x, y, dist, yaw, px, py, pz };
  }

  screenToWorld(px, py, vw, vh, { groundY = 0, camera = this.cam3, allowNull = false } = {}) {
    if (!camera || !(vw > 0 && vh > 0)) return allowNull ? null : { x: this.view?.x || 0, y: this.view?.y || 0, hit: false };
    this._ndc.set((px / vw) * 2 - 1, -(py / vh) * 2 + 1);
    this._ray.setFromCamera(this._ndc, camera);
    const o = this._ray.ray.origin;
    const d = this._ray.ray.direction;
    if (Math.abs(d.y) < 1e-6) return allowNull ? null : { x: this.view?.x || 0, y: this.view?.y || 0, hit: false };
    const t = (groundY - o.y) / d.y;
    if (t < 0) return allowNull ? null : { x: this.view?.x || 0, y: this.view?.y || 0, hit: false };
    return { x: o.x + d.x * t, y: o.z + d.z * t, hit: true };
  }

  worldToScreen(wx, wy, wz, vw, vh, camera = this.cam3) {
    if (!camera || !vw || !vh) return { x: 0, y: 0, visible: false };
    this._proj.set(wx, wy, wz).project(camera);
    return {
      x: (this._proj.x * 0.5 + 0.5) * vw,
      y: (-this._proj.y * 0.5 + 0.5) * vh,
      visible: this._proj.z >= -1 && this._proj.z <= 1,
    };
  }
}
