// Red Alert L4 Unit Batch Adapter — Thin Game-Specific Wrapper over L2 `src/engine/render3d/instancedBatcher.js`

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS } from '../config.js';
import { buildUnitModel } from './models.js';
import { optimizeStaticMeshes } from '../engine/render3d/meshOptimizer.js';
import { InstancedModelBatcher } from '../engine/render3d/instancedBatcher.js';

const batchTypes = new Set([
  'rifle', 'rocket', 'engineer', 'flamer', 'tesla_trooper', 'terror_drone',
  'cheetah', 'tyrant', 'hunter', 'prism', 'aurora', 'mlrs', 'longsword',
  'hovercraft', 'mcv', 'kirov', 'gunship',
]);

function unitModel(type, side, contactTexture) {
  const group = optimizeStaticMeshes(buildUnitModel(type, side));
  if (!UNITS[type].fly) {
    const size = type === 'falcon' ? 3.5 : type === 'hovercraft' ? 1.95 : type === 'terror_drone' ? 0.96 : type === 'tesla_trooper' ? 0.68 : UNITS[type].uniqueHero ? 0.92 : type === 'flamer' ? 0.64 : UNITS[type].inf ? 0.46 : (type === 'titan' || type === 'apoc') ? 2.35 : 1.48;
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size * 0.82),
      new THREE.MeshBasicMaterial({ map: contactTexture, transparent: true, opacity: (type === 'titan' || type === 'apoc') ? 0.92 : 0.84, depthWrite: false }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(-0.06, 0.032, 0);
    contact.renderOrder = 2;
    group.add(contact);
  }
  return group;
}

export class UnitBatches extends InstancedModelBatcher {
  constructor(scene, contactTexture) {
    super(scene, { sharedTextures: contactTexture ? new Set([contactTexture]) : null });
    this.contactTexture = contactTexture;
  }

  inView(unit) {
    if (unit.type === 'falcon') return true;
    return this.inFrustumSphere(unit.x, 1, unit.y, UNITS[unit.type].fly ? 6 : 3);
  }

  create(type, side) {
    return this.createInstance(
      `${side}:${type}`,
      () => unitModel(type, side, this.contactTexture),
      { batched: batchTypes.has(type) },
    );
  }
}
