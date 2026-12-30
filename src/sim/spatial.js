// L4 Red Alert Spatial Hash Adapter — Wraps pure L1 `src/engine/spatial.js`
// Adds per-tick O(1) Red Alert tactical tag buckets (`officers`, `volkovs`, `uplinkSides`) in the same single pass.

import {
  rebuildSpatialIndex as rebuildCoreSpatial,
  indexEntity as indexCoreEntity,
  forEachInRadius,
} from '../engine/spatial.js';
import { isHeroUltUnit, isTechUplink } from '../data/entityTraits.js';

const RED_ALERT_SPATIAL_HOOKS = {
  init(sp) {
    sp.officers = [];
    sp.volkovs = [];
    sp.vanguards = [];
    sp.uplinkSides = new Set();
    sp.uplinkDirty = false;
  },
  reset(sp) {
    sp.officers.length = 0;
    sp.volkovs.length = 0;
    sp.vanguards.length = 0;
    sp.uplinkSides.clear();
    sp.uplinkDirty = false;
  },
  classify(e, sp) {
    if (e.kind === 'unit') {
      if (e.type === 'volkov') sp.volkovs.push(e);
      if (e.type === 'vanguard') sp.vanguards.push(e);
      if (isHeroUltUnit(e) || (e.level || 0) >= 2) {
        sp.officers.push(e);
      }
    } else if (e.kind === 'building' && isTechUplink(e) && !e.poweredOff && !(e.stun > 0)) {
      sp.uplinkSides.add(e.side);
    }
  },
};

export function rebuildSpatialIndex(world) {
  return rebuildCoreSpatial(world, RED_ALERT_SPATIAL_HOOKS);
}

export function indexEntity(world, e) {
  return indexCoreEntity(world, e, RED_ALERT_SPATIAL_HOOKS);
}

export { forEachInRadius };
