// L0 Platform Layer — Runtime Detection, Graphics Quality Profiles, Fullscreen, Clipboard & Settings Store
// Pure game-agnostic platform adapter; zero imports from `src/sim/`, `src/data/`, `src/render/`, or `src/i18n*`.

import { createStorageAdapter } from './storage.js';

export const QUALITY_PRESETS = Object.freeze({
  high: Object.freeze({
    id: 'high',
    label: '高画质',
    labelEn: 'HIGH',
    desc: 'HDR 泛光 · 2048 柔影 · 4×MSAA · 全量粒子',
    descEn: 'HDR Bloom · 2048 Soft Shadows · 4×MSAA · Full Particles',
    dprCap: 2,
    shadows: true,
    shadowSize: 2048,
    postfx: true,
    msaa: 4,
    particleBudget: 1.0,
    envMap: true,
    clouds: true,
  }),
  medium: Object.freeze({
    id: 'medium',
    label: '中画质',
    labelEn: 'MEDIUM',
    desc: 'HDR 泛光 · 1024 阴影 · 2×MSAA · 均衡功耗',
    descEn: 'HDR Bloom · 1024 Shadows · 2×MSAA · Balanced',
    dprCap: 1.5,
    shadows: true,
    shadowSize: 1024,
    postfx: true,
    msaa: 2,
    particleBudget: 0.72,
    envMap: true,
    clouds: true,
  }),
  low: Object.freeze({
    id: 'low',
    label: '流畅',
    labelEn: 'LOW',
    desc: '关闭后处理与实时阴影 · 1×DPR · 弱机与核显优先',
    descEn: 'No Post-FX/Shadows · 1×DPR · Best for Integrated GPU',
    dprCap: 1,
    shadows: false,
    shadowSize: 512,
    postfx: false,
    msaa: 0,
    particleBudget: 0.42,
    envMap: false,
    clouds: false,
  }),
});

export function detectPlatform(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return { runtime: 'headless', isDesktop: false, isMobile: false };
  const isTauri = Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
  const isElectron = Boolean(win.desktopAPI || win.process?.versions?.electron);
  const isMobile = Boolean(win.matchMedia?.('(pointer: coarse)')?.matches || (win.innerWidth > 0 && win.innerWidth <= 820));
  return {
    runtime: isTauri ? 'tauri' : isElectron ? 'electron' : 'web',
    isDesktop: isTauri || isElectron,
    isMobile,
  };
}

export function getQualityPreset(tier) {
  return QUALITY_PRESETS[tier] ?? QUALITY_PRESETS.high;
}

export function resolveQualityTier({
  search = typeof location !== 'undefined' ? location.search : '',
  saved = null,
  platform = null,
  hardwareConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8,
} = {}) {
  const params = new URLSearchParams(search);
  if (params.has('lowfx')) return 'low';
  const qParam = params.get('quality');
  if (qParam && Object.hasOwn(QUALITY_PRESETS, qParam)) return qParam;
  if (saved && Object.hasOwn(QUALITY_PRESETS, saved)) return saved;
  const info = platform ?? detectPlatform();
  if (info.isMobile) return 'medium';
  if (typeof hardwareConcurrency === 'number' && hardwareConcurrency > 0 && hardwareConcurrency <= 4) return 'medium';
  return 'high';
}

export function createSettingsStore({ key, defaults, sanitize = null }) {
  return {
    load(storage = undefined) {
      const adapter = createStorageAdapter({ backend: storage });
      const raw = adapter.getJson(key, null);
      const base = { ...defaults };
      if (!raw || typeof raw !== 'object') return base;
      return sanitize ? sanitize(raw, base) : { ...base, ...raw };
    },
    save(patch, storage = undefined) {
      const next = { ...this.load(storage), ...patch };
      const adapter = createStorageAdapter({ backend: storage });
      adapter.setJson(key, next);
      return next;
    },
  };
}

export function isFullscreen(doc = typeof document !== 'undefined' ? document : null) {
  return Boolean(doc?.fullscreenElement || doc?.webkitFullscreenElement);
}

export async function toggleFullscreen(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  try {
    if (isFullscreen(doc)) {
      await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
      return false;
    }
    const el = doc.documentElement;
    if (el?.requestFullscreen) {
      await el.requestFullscreen();
      return true;
    }
    if (el?.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch { /* ignore browser gesture rejections */ }
  return isFullscreen(doc);
}

export async function copyToClipboard(text, nav = typeof navigator !== 'undefined' ? navigator : null) {
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(String(text));
      return true;
    }
  } catch { /* ignore */ }
  return false;
}
