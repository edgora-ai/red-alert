// L1/L2 Reusable RTS Engine Core — Unified Barrel
// Exposes deterministic simulation primitives + game-agnostic framework registries & contracts.
// Zero game-specific entity names.

export { rebuildSpatialIndex, forEachInRadius } from '../sim/spatial.js';
export { findPath, nearestOpen } from '../sim/pathfind.js';
export {
  LOCKSTEP_TICKS,
  LOCKSTEP_LEAD,
  HASH_INTERVAL_TURNS,
  computeWorldHash,
  createLockstepController,
} from '../sim/lockstep.js';
export {
  computeSideVisionGrid,
  hasFullVision,
  isStealthDetectedBySide,
  isStealthDetected,
  visibleToPlayer,
  updateVisibility,
} from '../sim/visibility.js';
export {
  REPLAY_VERSION,
  REPLAY_PREFIX,
  attachReplayRecorder,
  encodeReplayCode,
  decodeReplayCode,
  createReplayPlayer,
} from '../sim/replay.js';
export {
  CapabilityRegistry,
  createCapabilityRegistry,
} from './capabilities.js';
export {
  DEFAULT_VISUAL_BUDGET,
  SharedIndicatorGeoPool,
  TacticalIndicatorRegistry,
  createIndicatorRegistry,
  applyVisualBudget,
} from './indicatorSystem.js';
export {
  TetherBeamRegistry,
  createTetherRegistry,
} from './tetherSystem.js';
export {
  TacticalAlertRegistry,
  createAlertRegistry,
} from './alertRegistry.js';
export {
  renderStructuredManualHtml,
  bindManualTabs,
} from './manualRenderer.js';
export {
  CommandRegistry,
  createCommandRegistry,
} from './commandBus.js';
export {
  SystemPipeline,
  createSystemPipeline,
} from './systemPipeline.js';
export {
  EventBus,
  createEventBus,
} from './eventBus.js';
export {
  HudPanelRegistry,
  createHudPanelRegistry,
} from './hudController.js';
export {
  ENGINE_CONTRACTS,
  validateContract,
  assertContract,
} from './contracts.js';
