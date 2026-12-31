// Red Alert L4 Platform Adapter — Thin binding over pure L0 `src/platform/`
// Preserves Red Alert's `fw-settings-v1` settings key & schema while delegating all platform I/O to L0.

import {
  QUALITY_PRESETS,
  detectPlatform,
  getQualityPreset,
  resolveQualityTier as resolvePlatformQuality,
  resolveEffectiveQuality,
  triggerHaptic,
  setKeepScreenOn,
  shareNative,
  createSettingsStore,
  isFullscreen,
  toggleFullscreen,
} from '../platform/index.js';

export { QUALITY_PRESETS, detectPlatform, getQualityPreset, resolveEffectiveQuality, triggerHaptic, setKeepScreenOn, shareNative, isFullscreen, toggleFullscreen };

const SETTINGS_STORE = createSettingsStore({
  key: 'fw-settings-v1',
  defaults: {
    quality: 'auto',
    showFps: false,
    colorblind: false,
    edgeScroll: true,
    camSpeed: 1.0,
    voice: true,
    lang: 'zh',
  },
  sanitize(raw, out) {
    if (raw.quality === 'auto' || Object.hasOwn(QUALITY_PRESETS, raw.quality)) out.quality = raw.quality;
    if (typeof raw.showFps === 'boolean') out.showFps = raw.showFps;
    if (typeof raw.colorblind === 'boolean') out.colorblind = raw.colorblind;
    if (typeof raw.edgeScroll === 'boolean') out.edgeScroll = raw.edgeScroll;
    if (typeof raw.camSpeed === 'number' && Number.isFinite(raw.camSpeed)) {
      out.camSpeed = Math.max(0.6, Math.min(1.6, raw.camSpeed));
    }
    if (typeof raw.voice === 'boolean') out.voice = raw.voice;
    if (raw.lang === 'zh' || raw.lang === 'en') out.lang = raw.lang;
    return out;
  },
});

export function loadUserSettings(storage = undefined) {
  return SETTINGS_STORE.load(storage);
}

export function saveUserSettings(patch, storage = undefined) {
  return SETTINGS_STORE.save(patch, storage);
}

export function resolveQualityTier({
  search = typeof location !== 'undefined' ? location.search : '',
  saved = null,
  platform = null,
  hardwareConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8,
} = {}) {
  return resolvePlatformQuality({
    search,
    saved: saved ?? loadUserSettings().quality,
    platform,
    hardwareConcurrency,
  });
}
