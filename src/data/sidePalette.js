// Red Alert L3 Faction & Colorblind Tactical Paint Palette (pure data — zero Three.js or sim dependencies)
// Shared cleanly by sim/roster.js, render/models.js, render/renderer.js, and pure-DOM/2D src/ui/* modules.

export const PAINTS = {
  player: { name: '蓝', color: '#4da3ff' }, enemy: { name: '红', color: '#ff5545' },
  green: { name: '绿', color: '#5ce489' }, violet: { name: '紫', color: '#b995ff' },
  gold: { name: '黄', color: '#ffe34a' }, cyan: { name: '青', color: '#28e3ea' },
  pink: { name: '粉', color: '#ff82ca' }, orange: { name: '橙', color: '#ff9c3d' },
};

export const PAINT_HEX = Object.fromEntries(
  Object.entries(PAINTS).map(([key, paint]) => [key, parseInt(paint.color.slice(1), 16)]),
);

const DEFAULT_SIDE_COLORS = {
  ...Object.fromEntries(Object.entries(PAINTS).map(([key, paint]) => [key, paint.color])),
  neutral: '#d8c46a',
};

// V82 Okabe-Ito colorblind-friendly / high-contrast tactical palette (pure presentation, zero simulation impact)
export const COLORBLIND_SIDE_COLORS = {
  player: '#2ea8ff',
  enemy: '#ff7b1c',
  green: '#00c49a',
  violet: '#d47cff',
  gold: '#ffe047',
  cyan: '#66f2ff',
  pink: '#ff96d2',
  orange: '#ffb347',
  neutral: '#f0e29a',
};

export const SIDE_COLORS = { ...DEFAULT_SIDE_COLORS };

let _colorblindActive = false;

export function isColorblindMode() {
  return _colorblindActive;
}

export function applyColorblindPalette(enabled, doc = typeof document !== 'undefined' ? document : null) {
  _colorblindActive = !!enabled;
  const src = _colorblindActive ? COLORBLIND_SIDE_COLORS : DEFAULT_SIDE_COLORS;
  for (const [k, v] of Object.entries(src)) SIDE_COLORS[k] = v;
  doc?.body?.classList?.toggle('colorblind-mode', _colorblindActive);
  return { enabled: _colorblindActive, colors: { ...SIDE_COLORS } };
}
