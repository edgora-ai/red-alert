// L1/L2 Reusable RTS Engine Core — Pure Game-Agnostic Barrel
// ZERO imports from `src/sim/`, `src/data/`, `src/config.js`, or `src/render/`.
// Safe for any independent RTS title to import cleanly without pulling any Red Alert modules.

export { mulberry32, dist, dist2, clamp, lerp, angleDiff } from './prng.js';
export { createFixedStepAccumulator } from './gameLoop.js';
export {
  encodeBase64Url,
  decodeBase64Url,
  createReplayRecorder,
  createReplayPlayerCore,
} from './replayCore.js';
export { rebuildSpatialIndex, indexEntity, forEachInRadius } from './spatial.js';
export { findPath, nearestOpen } from './pathfind.js';
export { sightRowsFor, computeVisionGrid } from './visibility.js';
export {
  LOCKSTEP_TICKS,
  LOCKSTEP_LEAD,
  HASH_INTERVAL_TURNS,
  computeWorldHash,
  createLockstepCore,
} from './lockstepCore.js';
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
  FxRegistry,
  createFxRegistry,
} from './fxRegistry.js';
export {
  AudioEventRegistry,
  createAudioEventRegistry,
} from './audioRegistry.js';
export {
  makeSoftClipCurve,
  makeWhiteNoiseBuffer,
  makePinkNoiseBuffer,
  makeAcousticIR,
  computeSpatialMix,
  createSpatialOutputNode,
  createAudioBusGraph,
} from './audioMixer.js';
export {
  DEFAULT_MINIMAP_FOG_COLORS,
  paintTileRunLayer,
  projectClientToWorld,
  drawViewportQuad,
  drawFocusPings,
  drawMinimapBlips,
  createMinimapCore,
} from './minimapCore.js';
export {
  createControlGroupManager,
  pickEntityAtPoint,
  selectEntitiesInMarquee,
  computeCentroid,
  computeCameraPanWorldDelta,
} from './rtsSelectionInput.js';
export {
  ENGINE_CONTRACTS,
  validateContract,
  assertContract,
} from './contracts.js';
