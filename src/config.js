// Red Alert L3 Unified Compatibility Barrel — Delegates to Domain-Split Catalogs in `src/data/`
// New modules should prefer importing narrowly from `./data/{gameConstants,unitCatalog,buildingCatalog,modeCatalog}.js`.

export {
  TILE,
  TICK_RATE,
  MAP_W,
  MAP_H,
  T,
  PASSABLE,
  TERRAIN_RULES,
  DAMAGE_MULT,
  ECON,
  VET,
  RIFT,
  CRATES,
} from './data/gameConstants.js';

export {
  WEAPONS,
  UNITS,
  UNIT_SKILLS,
  HERO_SKILLS,
} from './data/unitCatalog.js';

export {
  BUILDINGS,
  UPGRADES,
  POWERS,
  buildTicks,
} from './data/buildingCatalog.js';

export {
  DIFFS,
  firstWaveTicks,
  MAP_TYPES,
  RIFT_MODULES,
  GAME_MODES,
  resolveModeKey,
} from './data/modeCatalog.js';
