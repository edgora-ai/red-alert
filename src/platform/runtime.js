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

function readAndroidDeviceProfile(win) {
  try {
    const raw = win?.AndroidNative?.getDeviceProfile?.();
    if (!raw) return null;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch {
    return null;
  }
}

export function detectPlatform(win = typeof window !== 'undefined' ? window : null) {
  if (!win) {
    return { runtime: 'headless', isDesktop: false, isMobile: false, isAndroid: false, isNativeAndroid: false, deviceProfile: null };
  }
  const isTauri = Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
  const isElectron = Boolean(win.desktopAPI || win.process?.versions?.electron);
  const isNativeAndroid = Boolean(win.AndroidNative);
  const ua = String(win.navigator?.userAgent || '');
  const isAndroid = isNativeAndroid || /Android/i.test(ua);
  const isMobile = Boolean(
    isNativeAndroid
    || isAndroid
    || win.matchMedia?.('(pointer: coarse)')?.matches
    || (win.innerWidth > 0 && win.innerWidth <= 820),
  );
  const deviceProfile = isNativeAndroid ? readAndroidDeviceProfile(win) : null;
  return {
    runtime: isNativeAndroid ? 'android' : isTauri ? 'tauri' : isElectron ? 'electron' : 'web',
    isDesktop: isTauri || isElectron,
    isMobile,
    isAndroid,
    isNativeAndroid,
    deviceProfile,
  };
}

export function getQualityPreset(tier) {
  return QUALITY_PRESETS[tier] ?? QUALITY_PRESETS.high;
}

// Applies mobile/Android tile-GPU optimizations (zero-postfx direct pass, half-rate shadows, 1.25x DPR cap,
// low-RAM fallback, minimap/ambient throttling) while preserving 100% identical desktop presets.
export function resolveEffectiveQuality(tier, platform = null) {
  const base = getQualityPreset(tier);
  const info = platform ?? detectPlatform();
  if (!info.isMobile && !info.isAndroid) {
    return { ...base, shadowSkipFrames: 1, shadowFast: false, ambientStride: 1, minimapHz: 0, mobileOptimized: false };
  }
  const dev = info.deviceProfile || null;
  const totalMemMb = Number(dev?.totalMemMb || 0);
  const isLowRam = Boolean(dev?.isLowRamDevice) || (totalMemMb > 0 && totalMemMb <= 4096);
  if (base.id === 'low' || (base.id === 'medium' && isLowRam)) {
    return {
      ...base,
      dprCap: 1.0,
      shadows: false,
      shadowSize: 512,
      shadowSkipFrames: 4,
      shadowFast: true,
      postfx: false,
      msaa: 0,
      particleBudget: 0.36,
      envMap: false,
      clouds: false,
      ambientStride: 3,
      minimapHz: 10,
      mobileOptimized: true,
    };
  }
  if (base.id === 'medium') {
    return {
      ...base,
      dprCap: 1.25,
      shadows: true,
      shadowSize: 512,
      shadowSkipFrames: 2,
      shadowFast: true,
      postfx: false,
      msaa: 0,
      particleBudget: 0.55,
      envMap: true,
      clouds: false,
      ambientStride: 2,
      minimapHz: 15,
      mobileOptimized: true,
    };
  }
  // Flagship mobile 'high': crisp 1.5x, zero MSAA resolve stall, half-rate 1024 shadows
  return {
    ...base,
    dprCap: 1.5,
    shadows: true,
    shadowSize: 1024,
    shadowSkipFrames: 2,
    shadowFast: true,
    postfx: true,
    msaa: 0,
    particleBudget: 0.78,
    envMap: true,
    clouds: true,
    ambientStride: 1,
    minimapHz: 24,
    mobileOptimized: true,
  };
}

const HAPTIC_MS = { light: 12, tap: 10, select: 16, command: 22, heavy: 36, boom: 48, warning: 40, alert: 60, victory: 45 };

export function triggerHaptic(kind = 'light', win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try {
    if (typeof win.AndroidNative?.vibrate === 'function') {
      win.AndroidNative.vibrate(String(kind));
      return true;
    }
    if (typeof win.navigator?.vibrate === 'function') {
      const ms = HAPTIC_MS[kind] ?? 14;
      const pattern = (kind === 'alert' || kind === 'warning') ? [22, 35, 35]
        : (kind === 'victory' ? [22, 35, 28, 45, 50] : ms);
      win.navigator.vibrate(pattern);
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

export function setKeepScreenOn(on, win = typeof window !== 'undefined' ? window : null) {
  try {
    if (typeof win?.AndroidNative?.setKeepScreenOn === 'function') {
      win.AndroidNative.setKeepScreenOn(!!on);
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

export async function shareNative(title, text, win = typeof window !== 'undefined' ? window : null) {
  try {
    if (typeof win?.AndroidNative?.shareText === 'function') {
      const ok = win.AndroidNative.shareText(String(title || ''), String(text || ''));
      if (ok !== false) return true;
    }
    if (typeof win?.navigator?.share === 'function') {
      await win.navigator.share({ title: String(title || ''), text: String(text || '') });
      return true;
    }
  } catch { /* ignore */ }
  return copyToClipboard(text, win?.navigator, win);
}

export function shareImageNative(filename, dataUrl, title = '', win = typeof window !== 'undefined' ? window : null) {
  try {
    if (typeof win?.AndroidNative?.shareImageDataUrl === 'function') {
      return !!win.AndroidNative.shareImageDataUrl(String(filename || 'poster.png'), String(dataUrl || ''), String(title || ''));
    }
  } catch { /* ignore */ }
  return false;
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

export function nativeDeepLinkBase(cartridgeId = (typeof window !== 'undefined' ? window.__CARTRIDGE_ID__ : null)) {
  if (cartridgeId === 'star-rift') return 'starrift://play';
  if (cartridgeId === 'dune-rts') return 'dunerts://play';
  return 'futurewar://play';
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

export async function copyToClipboard(
  text,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  win = typeof window !== 'undefined' ? window : null,
) {
  const str = String(text ?? '');
  try {
    if (typeof win?.AndroidNative?.copyText === 'function') {
      if (win.AndroidNative.copyText(str)) return true;
    }
  } catch { /* ignore */ }
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(str);
      return true;
    }
  } catch { /* ignore */ }
  try {
    const doc = win?.document || (typeof document !== 'undefined' ? document : null);
    if (doc?.body && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
      const ta = doc.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      doc.body.appendChild(ta);
      ta.select();
      const ok = doc.execCommand('copy');
      ta.remove();
      if (ok) return true;
    }
  } catch { /* ignore */ }
  return false;
}
