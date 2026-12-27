// Red Alert L4 Read-Only Simulation Query Facade (`world.queries`)
// Centralizes read-only visibility, fog, faction/paint & mine queries so render/HUD layers
// depend on a narrow read-only gateway instead of importing raw sim internals.

import { UNITS } from '../data/unitCatalog.js';
import { BUILDINGS } from '../data/buildingCatalog.js';
import { visibleToPlayer, hasFullVision, getObserverVisionGrid, isMirageDisguisedTree } from './visibility.js';
import { PAINT_HEX } from './roster.js';
import { isMineVisibleTo } from './mines.js';

export function createSimQueries(world) {
  return {
    isEntityVisible(entity) {
      return visibleToPlayer(world, entity);
    },
    isMirageDisguisedTree(entity) {
      return isMirageDisguisedTree(world, entity);
    },
    hasFullVision() {
      return hasFullVision(world);
    },
    getObserverVisionGrid(side) {
      return getObserverVisionGrid(world, side);
    },
    isTileVisible(tx, ty) {
      if (hasFullVision(world)) return true;
      if (!world.inBounds(tx, ty)) return false;
      return world.fog[world.idx(tx, ty)] === 2;
    },
    isMineVisible(mine, side = world.localSide) {
      return isMineVisibleTo(world, mine, side);
    },
    getSidePaint(side) {
      return world.paint(side);
    },
    getPaintHex(side) {
      return PAINT_HEX[world.paint(side)] ?? 0x47f4ff;
    },
    getSideFaction(side) {
      return world.sides?.[side]?.faction ?? null;
    },
    allied(a, b) {
      return world.allied(a, b);
    },
    hostile(a, b) {
      return world.hostile(a, b);
    },
    getUnitDef(entityOrType) {
      const t = typeof entityOrType === 'string' ? entityOrType : entityOrType?.type;
      return UNITS[t] ?? null;
    },
    getBuildingDef(entityOrType) {
      const t = typeof entityOrType === 'string' ? entityOrType : entityOrType?.type;
      return BUILDINGS[t] ?? null;
    },
  };
}
