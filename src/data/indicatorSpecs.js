// L3 Red Alert Game Data — 3D Tactical Indicator Specs & Engine Registration
// Extracted from monolithic `src/render/renderer.js` and plugged into L2 `src/engine/indicatorSystem.js`.

import { UNITS, BUILDINGS, WEAPONS, ECON, HERO_SKILLS, TICK_RATE, TERRAIN_RULES } from '../config.js';
import { forEachInRadius } from '../engine/spatial.js';
import { createIndicatorRegistry } from '../engine/indicatorSystem.js';
import {
  isCommandHub,
  isHeavyAir,
  isGarrisonBunker,
  isExplosiveTrap,
  isHeavyApexUnit,
  isRelayTurret,
  RED_ALERT_CAPABILITIES,
} from './entityTraits.js';

function isEntityVisible(world, e) {
  if (!e || e.dead) return false;
  if (typeof world?.isEntityVisible === 'function') return world.isEntityVisible(e);
  if (world?.noFog || world?.spectating || world?.replaying || world?.allied?.(world.localSide, e.side)) return true;
  if (!world?.fog || !world?.idx) return true;
  return world.fog[world.idx(Math.floor(e.x), Math.floor(e.y))] >= (e.kind === 'building' ? 1 : 2);
}

export function computeBattleDamageTrailSpec(e) {
  if (!e || e.dead || !(e.maxHp > 0)) return null;
  const hpFrac = e.hp / e.maxHp;
  if (e.kind === 'unit' && UNITS[e.type]?.fly) {
    if (hpFrac >= 0.50) return null;
    const critical = hpFrac < 0.28;
    const heavy = isHeavyAir(e);
    return {
      kind: 'airBurn',
      critical,
      heavy,
      interval: critical ? 0.055 : 0.11,
      smokeSize: heavy ? 0.64 : 0.38,
      flameSize: heavy ? 0.52 : 0.32,
      flameChance: critical ? 0.94 : 0.60,
    };
  }
  if (e.kind === 'building') {
    if (hpFrac >= 0.45) return null;
    const critical = hpFrac < 0.24;
    const heavy = (e.w || 2) >= 3;
    return {
      kind: 'bldBurn',
      critical,
      heavy,
      interval: critical ? 0.065 : 0.14,
      smokeSize: heavy ? 0.68 : 0.44,
      flameSize: critical ? 0.54 : 0.34,
      flameChance: critical ? 0.95 : 0.68,
    };
  }
  return null;
}

export function buildSuperStrikeTelegraphSpec(st, en = false) {
  if (!st) return null;
  const isIon = st.kind === 'ion';
  const rem = Math.max(0, st.t ?? st.delay ?? 0);
  const frac = 1 - Math.min(1, rem / Math.max(1, ECON.super.delay));
  const remSec = Math.max(0.1, rem / TICK_RATE).toFixed(1);
  return {
    isSuperStrike: true,
    isIon,
    x: st.x,
    y: st.y,
    r: ECON.super.radius,
    frac,
    remSec,
    outerHex: isIon ? 0x4ef6ff : 0xff3b28,
    innerHex: isIon ? 0xc2fbff : 0xffd24a,
    fillHex: isIon ? 0x26b8e8 : 0xff2818,
    strokeCss: isIon ? '#5ef6ff' : '#ff5844',
    bgCss: isIon ? 'rgba(6, 26, 38, 0.92)' : 'rgba(38, 8, 10, 0.92)',
    label: en
      ? (isIon ? `⚡ ION STRIKE ${remSec}s · SCATTER [X]` : `☢ NUKE IMPACT ${remSec}s · SCATTER [X]`)
      : (isIon ? `⚡ 离子炮锁定 ${remSec}s · 散兵 [X]` : `☢ 战术核爆 ${remSec}s · 散兵 [X]`),
  };
}

export function computeBuildingPowerAlertSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building') return null;
  if ((e.stun || 0) > 0) {
    return { kind: 'emp', colorHex: 0x5ef6ff, pulseHz: 11.0, bobAmp: 0.10, priority: 90 };
  }
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  if (e.poweredOff) {
    return { kind: 'powered_off', colorHex: 0x8ea4ba, pulseHz: 2.2, bobAmp: 0.03, priority: 60 };
  }
  const def = BUILDINGS[e.type];
  const needsPower = !!e.weapon || ((def?.power || 0) < 0 && !isCommandHub(e));
  if (!needsPower || (e.overcharged || 0) > 0) return null;
  if ((w.powerSabotage?.[e.side] || 0) > 0) {
    return { kind: 'sabotage', colorHex: 0xff3b30, pulseHz: 12.0, bobAmp: 0.11, priority: 92 };
  }
  if (w.power?.[e.side]?.low) {
    return { kind: 'low_power', colorHex: 0xffa62b, pulseHz: 7.5, bobAmp: 0.08, priority: 70 };
  }
  return null;
}

export function computeBuildingRepairHaloSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building' || !e.repairSelf) return null;
  if (!(e.maxHp > 0) || e.hp >= e.maxHp - 0.1) return null;
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  const footprint = Math.max(e.w || BUILDINGS[e.type]?.w || 2, e.h || BUILDINGS[e.type]?.h || 2);
  return {
    colorHex: 0x3cf8b8,
    scanHex: 0x9cffea,
    radius: +(footprint * 0.56 + 0.32).toFixed(2),
    progress: Math.max(0, Math.min(1, e.hp / e.maxHp)),
    sweepHz: 0.55,
  };
}

export function computeOverclockAuraSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit' || !((e.overclock || 0) > 0)) return null;
  const slot = w.rewardsBySide?.[e.side] ?? (e.side === w.localSide ? w.rewards : null);
  const surgeUntil = slot?.surgeActiveUntil || 0;
  const isSurge = surgeUntil > (w.tickCount || 0);
  const rad = UNITS[e.type]?.inf ? 0.54 : (UNITS[e.type]?.fly ? 0.92 : 0.84);
  return {
    kind: isSurge ? 'surge' : 'overclock',
    colorHex: isSurge ? 0xffae34 : 0x42f0ff,
    arcHex: isSurge ? 0xffe478 : 0xb8fbff,
    radius: rad,
    spinSpeed: isSurge ? 3.4 : 2.5,
  };
}

export function computeFuelDepotHazardSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building') return null;
  if (!isExplosiveTrap(e)) return null;
  const def = BUILDINGS[e.type];
  if (!isEntityVisible(w, e)) return null;
  const blastR = def.blastRadius || 4.2;
  let foesInBlast = 0;
  forEachInRadius(w, e.x, e.y, blastR + 0.5, u => {
    if (u.dead || u.kind !== 'unit' || UNITS[u.type]?.fly) return;
    if (!w.hostile?.(w.localSide, u.side)) return;
    if (!isEntityVisible(w, u)) return;
    if (Math.hypot(u.x - e.x, u.y - e.y) <= blastR) foesInBlast++;
  });
  const critical = (e._chainFuse || 0) > 0 || (e.maxHp > 0 && e.hp <= e.maxHp * 0.55);
  if (critical) {
    return { kind: 'critical', colorHex: 0xff4622, innerHex: 0xffb84d, radius: blastR, pulseHz: 14.0, foesInBlast, priority: 98 };
  }
  if (foesInBlast > 0) {
    return { kind: 'ambush', colorHex: 0xffa624, innerHex: 0xffe066, radius: blastR, pulseHz: 6.8, foesInBlast, priority: 88 };
  }
  return null;
}

export function computeHeroUltReadySpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit') return null;
  const spec = HERO_SKILLS[e.type];
  if (!spec || (e.skillCd || 0) > 0 || (e.stun || 0) > 0) return null;
  const canSeeInternal = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSeeInternal) return null;
  const isEnemyFac = w.sides?.[e.side]?.faction === 'enemy';
  const radius = UNITS[e.type]?.fly ? 1.42 : (isHeavyApexUnit(e) ? 1.24 : 0.96);
  return {
    colorHex: isEnemyFac ? 0xff743c : 0x56f4ff,
    starHex: 0xffe46b,
    radius,
    skillId: spec.id || e.type,
  };
}

export function computeGarrisonFortressSpec(w, e) {
  if (!w || !e || e.dead || e.kind !== 'building' || !isGarrisonBunker(e)) return null;
  if (e.side === 'neutral' || !(e.garrison?.length > 0)) return null;
  if (!isEntityVisible(w, e)) return null;
  const def = BUILDINGS[e.type];
  let maxRng = 5.5;
  for (const g of e.garrison) {
    const r = WEAPONS[g.weapon]?.range || 0;
    if (r > maxRng) maxRng = r;
  }
  const bonus = def?.garrisonRangeBonus ?? TERRAIN_RULES.garrison?.rangeBonus ?? 2.2;
  const isHostile = !!(w.hostile?.(w.localSide, e.side) && !w.spectating && !w.replaying);
  const isRed = isHostile || ((w.spectating || w.replaying) && w.sides?.[e.side]?.faction === 'enemy');
  return {
    hostile: isHostile,
    colorHex: isRed ? 0xff503c : 0x4af2ff,
    baseHex: isRed ? 0xff9a44 : 0x86f8ff,
    radius: +(maxRng + bonus).toFixed(2),
    occupants: e.garrison.length,
    cap: def?.garrisonCap || 6,
    priority: isHostile ? 92 : 72,
  };
}

export function computeDebuffVisualSpec(e) {
  if (!e || e.dead || e.kind !== 'unit') return null;
  const shred = e.shred || 0;
  if (shred >= 1) {
    const stacks = Math.min(3, shred);
    return {
      kind: 'shred',
      stacks,
      shatterReady: stacks >= 3,
      colorHex: stacks >= 3 ? 0xff2818 : (stacks === 2 ? 0xff6220 : 0xffa632),
      pulseHz: stacks >= 3 ? 12.0 : 7.2,
      spin: stacks >= 3 ? -2.2 : -1.25,
      radiusMul: stacks >= 3 ? 1.24 : 1.14,
      priority: stacks >= 3 ? 86 : 62,
    };
  }
  if ((e.suppressed || 0) > 0) {
    return {
      kind: 'suppressed',
      stacks: 1,
      shatterReady: false,
      colorHex: 0xffa038,
      pulseHz: 6.2,
      spin: 0.72,
      radiusMul: 1.08,
      priority: 52,
    };
  }
  return null;
}

export function computeUpgradeAuraSpec(e) {
  if (!e || e.dead) return null;
  if (e.kind === 'building' && (e.overcharged || 0) > 0) {
    return {
      kind: 'overcharge',
      level: 1,
      primaryHex: 0x5ef6ff,
      accentHex: 0xbefbff,
      sparkCol0: 0xffffff,
      sparkCol1: 0x3ec8ff,
      elevated: true,
      spin: 1.95,
      radiusMul: 1.06,
      priority: 68,
    };
  }
  if (e.kind === 'unit' && (e.scrapLevel || 0) > 0) {
    const lv = Math.min(2, e.scrapLevel);
    return {
      kind: 'scrap',
      level: lv,
      primaryHex: lv >= 2 ? 0xffe46b : 0xffaa33,
      accentHex: lv >= 2 ? 0xff9c24 : 0xffd26a,
      sparkCol0: 0xfff5c0,
      sparkCol1: lv >= 2 ? 0xff8c1a : 0xd47818,
      elevated: lv >= 2,
      spin: lv >= 2 ? 1.55 : 0.95,
      radiusMul: lv >= 2 ? 1.38 : 1.28,
      priority: lv >= 2 ? 56 : 44,
    };
  }
  return null;
}

export function computeParachuteDropPose(progress, groundY = 0) {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  if (p < 0.78) {
    const k = p / 0.78;
    const ease = 1 - Math.pow(1 - k, 1.65);
    return {
      y: groundY + 0.35 + (1 - ease) * 13.15,
      swayZ: Math.sin(k * Math.PI * 3.5) * (1 - k * 0.75) * 0.24,
      canopyScaleY: 1,
      opacity: 0.94,
      landed: false,
    };
  }
  const c = Math.min(1, Math.max(0, (p - 0.78) / 0.22));
  return {
    y: groundY + 0.35,
    swayZ: 0.62 * c,
    canopyScaleY: Math.max(0.22, 1 - c * 0.78),
    opacity: p >= 0.999 ? 0 : Math.max(0, (1 - c) * 0.92),
    landed: true,
  };
}

export function isFriendlyStealthExposed(w, e) {
  if (!w || !e || e.dead || e.kind !== 'unit' || !UNITS[e.type]?.stealth) return false;
  const canSee = !!(w.spectating || w.replaying || (w.allied ? w.allied(w.localSide, e.side) : e.side === w.localSide));
  if (!canSee) return false;
  for (const sc of w.scans || []) {
    if (w.hostile(e.side, sc.side) && Math.hypot(e.x - sc.x, e.y - sc.y) <= sc.r) return true;
  }
  const near = ECON.cloak?.near ?? 2.6;
  let exposed = false;
  forEachInRadius(w, e.x, e.y, near + 0.5, u => {
    if (exposed || u.dead || !w.hostile(e.side, u.side)) return;
    if (Math.hypot(u.x - e.x, u.y - e.y) <= near) exposed = true;
  });
  return exposed;
}

export function computeIronCurtainVisualSpec(e) {
  if (!e || e.dead) return null;
  const hasIron = (e.ironCurtain || 0) > 0;
  const hasJug = (e.juggernaut || 0) > 0;
  if (!hasIron && !hasJug) return null;
  const isJuggernaut = !hasIron && hasJug;
  return {
    active: true,
    isJuggernaut,
    shellHex: isJuggernaut ? 0xff4c24 : 0xd8182e,
    wireHex: isJuggernaut ? 0xffb84d : 0xff3b52,
    ringHex: isJuggernaut ? 0xff7a28 : 0xff2840,
    sparkCol0: isJuggernaut ? 0xffe8a8 : 0xffc8c8,
    sparkCol1: isJuggernaut ? 0xd93810 : 0x8c0818,
  };
}

export function createBurningPatchState(x, y, r = 1.6, duration = 6.5) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x,
    y,
    r: Math.max(0.9, Math.min(3.6, r || 1.6)),
    age: 0,
    duration: Math.max(3.5, Math.min(9.0, duration || 6.5)),
    fireT: 0,
    smokeT: 0,
  };
}

export function computeHarvesterOreFillState(load, cap = ECON.loadAmount) {
  const max = Math.max(1, cap || ECON.loadAmount || 600);
  const ratio = Math.max(0, Math.min(1, (load || 0) / max));
  if (ratio <= 0.02) {
    return { ratio: 0, scale: 0.001, scaleY: 0.001, rich: false, emissive: 0.35 };
  }
  const scale = +(0.46 + ratio * 0.54).toFixed(3);
  const scaleY = +(0.24 + ratio * 0.92).toFixed(3);
  const rich = ratio >= 0.85;
  const emissive = rich ? 1.55 : +(0.45 + ratio * 0.65).toFixed(2);
  return { ratio, scale, scaleY, rich, emissive };
}

export function resolveUnitStanceBadge(e, w) {
  if (!e || e.dead || e.kind !== 'unit' || !e.weapon) return null;
  const isObs = !!(w?.spectating || w?.replaying);
  const pov = isObs && w?.observerVision && w?.sides?.[w.observerVision] ? w.observerVision : w?.localSide;
  const canSee = (isObs && !w?.observerVision) || (w?.allied ? w.allied(pov, e.side) : e.side === pov);
  if (!canSee) return null;
  if (e.holdFire) return 'holdFire';
  if (e.stance === 'hold') return 'hold';
  return null;
}

export const SUPER_AFTERMATH_CONFIG = {
  nuke: { duration: 22, innerHex: 0x7cff52, outerHex: 0x26e668, ringHex: 0xc8ff48, emberCol0: 0xd8ff78, emberCol1: 0x22d958, radiusMul: 0.92, sparkRate: 0.14 },
  ion:  { duration: 18, innerHex: 0x62f6ff, outerHex: 0x1b8cff, ringHex: 0xcafbff, emberCol0: 0xffffff, emberCol1: 0x2ae6ff, radiusMul: 0.88, sparkRate: 0.12 },
};

export function createSuperAftermathState(kind, x, y, r = 4.2) {
  const cfg = SUPER_AFTERMATH_CONFIG[kind];
  if (!cfg) return null;
  return {
    kind,
    x,
    y,
    r: Math.max(2.2, (r || 4.2) * cfg.radiusMul),
    age: 0,
    duration: cfg.duration,
    sparkT: 0,
    cfg,
  };
}

export const DOWNWASH_AIRCRAFT = {
  gunship: { interval: 0.14, radius: 1.35, puffs: 4, speed: 2.4, rippleMax: 2.45, rippleAlpha: 0.46, puffSize: 0.24, puffEnd: 0.68 },
  carrier: { interval: 0.16, radius: 2.15, puffs: 5, speed: 3.1, rippleMax: 3.45, rippleAlpha: 0.56, puffSize: 0.34, puffEnd: 0.96 },
  kirov:   { interval: 0.20, radius: 1.85, puffs: 4, speed: 2.3, rippleMax: 2.95, rippleAlpha: 0.48, puffSize: 0.30, puffEnd: 0.88 },
};

export function computeAircraftDownwashSpec(type, overWater = false, mapId = 'plains') {
  const base = DOWNWASH_AIRCRAFT[type];
  if (!base) return null;
  if (overWater) {
    return { ...base, overWater: true, ripple: true, col0: 0xeafcff, col1: 0x60c8e8, alpha: 0.54 };
  }
  const palette = mapId === 'arctic'
    ? { col0: 0xf0f8ff, col1: 0xaac8e2, alpha: 0.48 }
    : (mapId === 'canyon' || mapId === 'basin')
      ? { col0: 0xe2c79f, col1: 0x9b7a52, alpha: 0.42 }
      : mapId === 'urban'
        ? { col0: 0xc2c6cc, col1: 0x686e76, alpha: 0.38 }
        : { col0: 0xd6cab0, col1: 0x887d68, alpha: 0.40 };
  return { ...base, overWater: false, ripple: false, ...palette };
}

export const SEARCHLIGHT_TURRET_TYPES = new Set(RED_ALERT_CAPABILITIES.typesWithRole('searchlight_turret', 'building'));

export function resolveSearchlightColor(type, side, faction) {
  if (faction === 'enemy') {
    if (isRelayTurret(type)) return 0xff9a68;
    if (type === 'sam') return 0xffc864;
    return 0xffb978;
  }
  if (side === 'neutral') return 0xffe4a8;
  if (isRelayTurret(type)) return 0x7efaff;
  if (type === 'sam') return 0x6effa8;
  return 0x9ceeff;
}

// Declarative Red Alert Indicator Registry plugged into L2 TacticalIndicatorRegistry
// Applies per-frame Visual Density Budgeting (preventing ring soup in 80-unit battles!)
export const RED_ALERT_INDICATOR_REGISTRY = createIndicatorRegistry({
  maxGroundIndicators: 28,
  maxAmbientIndicators: 14,
  criticalPriorityFloor: 84,
})
  .registerRule({ id: 'fuelHazard', kind: 'building', priority: 95, ambient: false, evaluate: (w, e) => computeFuelDepotHazardSpec(w, e) })
  .registerRule({ id: 'bunkerOverwatch', kind: 'building', priority: 86, ambient: false, evaluate: (w, e) => computeGarrisonFortressSpec(w, e) })
  .registerRule({ id: 'powerWarn', kind: 'building', priority: 84, ambient: false, evaluate: (w, e) => computeBuildingPowerAlertSpec(w, e) })
  .registerRule({ id: 'debuff', kind: 'unit', priority: 78, ambient: false, evaluate: (_w, e) => computeDebuffVisualSpec(e) })
  .registerRule({ id: 'heroUlt', kind: 'unit', priority: 76, ambient: false, evaluate: (w, e) => computeHeroUltReadySpec(w, e) })
  .registerRule({ id: 'repairHalo', kind: 'building', priority: 68, ambient: false, evaluate: (w, e) => computeBuildingRepairHaloSpec(w, e) })
  .registerRule({ id: 'overclock', kind: 'unit', priority: 54, ambient: true, evaluate: (w, e) => computeOverclockAuraSpec(w, e) })
  .registerRule({ id: 'upgradeAura', kind: 'any', priority: 48, ambient: true, evaluate: (_w, e) => computeUpgradeAuraSpec(e) });
