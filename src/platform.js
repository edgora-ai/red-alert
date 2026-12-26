// M6 跨平台与画质适配层：解耦 Web / 未来桌面端（Tauri/Electron Steam）存储、全屏与三档画质策略
// 核心仿真层（src/sim/）严禁依赖本文件；渲染与主循环通过本文件隔离平台差异。

const SETTINGS_KEY = 'fw-settings-v1';

export const QUALITY_PRESETS = {
  high: {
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
  },
  medium: {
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
  },
  low: {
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
  },
};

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

export function loadUserSettings(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const defaults = { quality: 'auto', showFps: false, colorblind: false, edgeScroll: true, camSpeed: 1.0, voice: true, lang: 'zh' };
  if (!storage) return defaults;
  try {
    const raw = JSON.parse(storage.getItem(SETTINGS_KEY) || '{}');
    if (raw && typeof raw === 'object') {
      if (raw.quality === 'auto' || Object.hasOwn(QUALITY_PRESETS, raw.quality)) defaults.quality = raw.quality;
      if (typeof raw.showFps === 'boolean') defaults.showFps = raw.showFps;
      if (typeof raw.colorblind === 'boolean') defaults.colorblind = raw.colorblind;
      if (typeof raw.edgeScroll === 'boolean') defaults.edgeScroll = raw.edgeScroll;
      if (typeof raw.camSpeed === 'number' && Number.isFinite(raw.camSpeed)) {
        defaults.camSpeed = Math.max(0.6, Math.min(1.6, raw.camSpeed));
      }
      if (typeof raw.voice === 'boolean') defaults.voice = raw.voice;
      if (raw.lang === 'zh' || raw.lang === 'en') defaults.lang = raw.lang;
    }
  } catch { /* 忽略隐私模式或坏档 */ }
  return defaults;
}

export function saveUserSettings(patch, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const next = { ...loadUserSettings(storage), ...patch };
  if (storage) {
    try { storage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* 忽略配额或隐私限制 */ }
  }
  return next;
}

// 解析最终生效画质：URL 显式参数 > 手动档位 > 硬件自适应（移动/弱核默认 medium，桌面默认 high）
export function resolveQualityTier({ search = typeof location !== 'undefined' ? location.search : '', saved = null, platform = null, hardwareConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8 } = {}) {
  const params = new URLSearchParams(search);
  if (params.has('lowfx')) return 'low';
  const qParam = params.get('quality');
  if (qParam && Object.hasOwn(QUALITY_PRESETS, qParam)) return qParam;
  const pref = saved ?? loadUserSettings().quality;
  if (pref && Object.hasOwn(QUALITY_PRESETS, pref)) return pref;
  const info = platform ?? detectPlatform();
  if (info.isMobile) return 'medium';
  if (typeof hardwareConcurrency === 'number' && hardwareConcurrency > 0 && hardwareConcurrency <= 4) return 'medium';
  return 'high';
}

export function getQualityPreset(tier) {
  return QUALITY_PRESETS[tier] ?? QUALITY_PRESETS.high;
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
  } catch { /* 浏览器手势拦截时静默忽略 */ }
  return isFullscreen(doc);
}
