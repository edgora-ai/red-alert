// L0 Platform Layer — Unified Cross-Runtime Barrel (Storage, Device, Quality, Fullscreen, Clipboard)
// Zero game-specific literals or imports; shared by Red Alert, Dune RTS & future titles.

export { createStorageAdapter } from './storage.js';
export {
  QUALITY_PRESETS,
  detectPlatform,
  getQualityPreset,
  resolveQualityTier,
  resolveEffectiveQuality,
  triggerHaptic,
  setKeepScreenOn,
  shareNative,
  createSettingsStore,
  isFullscreen,
  toggleFullscreen,
  copyToClipboard,
} from './runtime.js';
