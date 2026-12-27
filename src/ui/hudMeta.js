// L4 Shared HUD Metadata Leaf — Breaks circular dependency between `hudSelectors.js` and `hudTooltips.js`.

import { UNITS, BUILDINGS, UPGRADES, ECON } from '../config.js';

export function defOfItem(item) {
  return UNITS[item] || BUILDINGS[item] || UPGRADES[item];
}

export function computeEffectiveBuildTimeSec(world, side, item) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def || !def.buildTime) return null;
  const baseSec = def.buildTime;
  if (!world || !side) return { baseSec, effSec: baseSec, rate: 1, lowPower: false, lines: 1 };
  const lowPower = !!world.power?.[side]?.low;
  let rate = lowPower ? 0.5 : 1;
  const prodType = def.producer ?? (UNITS[item] ? null : 'yard');
  let lines = 1;
  if (prodType === 'barracks' || prodType === 'factory') {
    const cnt = world.buildingsOf(side).filter(b => b.type === prodType && !b.dead && !b.poweredOff).length;
    lines = Math.max(1, cnt);
    rate *= Math.min(ECON.prodSpeed.cap, 1 + (lines - 1) * ECON.prodSpeed.bonus);
  }
  rate *= (world.prodSpeedMul || 1);
  const effSec = Math.max(0.5, Math.round((baseSec / Math.max(0.1, rate)) * 10) / 10);
  return { baseSec, effSec, rate: Math.round(rate * 100) / 100, lowPower, lines };
}
