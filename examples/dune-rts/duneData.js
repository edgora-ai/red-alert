// Dune: Spice Frontier (Independent 2nd RTS Title on Pure L1/L2 Engine)
// ZERO Red Alert imports — imports ONLY `src/engine/simCore.js`.

import {
  createCapabilityRegistry,
  createIndicatorRegistry,
  createTetherRegistry,
  createAlertRegistry,
  createFxRegistry,
  createAudioEventRegistry,
} from '../../src/engine/simCore.js';

export const DUNE_TILES = Object.freeze({
  SAND: 0,
  ROCK: 1,
  SPICE: 2,
});

export const DUNE_FACTIONS = Object.freeze({
  atreides: { id: 'atreides', name: 'House Atreides', color: '#38bdf8', accent: '#fbbf24' },
  harkonnen: { id: 'harkonnen', name: 'House Harkonnen', color: '#f87171', accent: '#f97316' },
});

export const DUNE_UNITS = Object.freeze({
  spice_crawler: {
    name: 'Spice Crawler', cost: 220, hp: 320, speed: 2.3, sight: 5,
    gatherer: true, seismic: 2.2, carryCap: 150, radius: 0.55,
  },
  sand_trooper: {
    name: 'Sand Trooper', cost: 90, hp: 95, speed: 3.4, sight: 6,
    infantry: true, dmg: 13, range: 4.4, cd: 16, seismic: 0.25, radius: 0.34,
  },
  raider_buggy: {
    name: 'Raider Buggy', cost: 160, hp: 175, speed: 4.8, sight: 7,
    scout: true, dmg: 18, range: 4.8, cd: 14, seismic: 0.9, radius: 0.44,
  },
  sonic_tank: {
    name: 'Sonic Tank', cost: 320, hp: 410, speed: 2.6, sight: 7,
    siege: true, dmg: 46, range: 6.4, cd: 30, splash: 1.6, seismic: 1.9, radius: 0.56,
  },
  ornithopter: {
    name: 'Ornithopter', cost: 240, hp: 165, speed: 6.2, sight: 10,
    fly: true, scout: true, dmg: 16, range: 5.2, cd: 15, seismic: 0, radius: 0.45,
  },
});

export const DUNE_BUILDINGS = Object.freeze({
  sietch_citadel: {
    name: 'Sietch Citadel', hp: 1600, w: 3, h: 3, sight: 9,
    commandHub: true, dropoff: true, producer: true,
  },
  spice_silo: {
    name: 'Spice Silo', hp: 700, w: 2, h: 2, sight: 6,
    dropoff: true,
  },
  war_foundry: {
    name: 'War Foundry', hp: 1050, w: 2, h: 2, sight: 6,
    producer: true,
  },
});

export const DUNE_CAPABILITIES = createCapabilityRegistry({
  units: DUNE_UNITS,
  buildings: DUNE_BUILDINGS,
  deriveUnit: (_type, def) => {
    const roles = [];
    if (def.gatherer) roles.push('gatherer', 'economy');
    if (def.fly) roles.push('air');
    if (def.infantry) roles.push('infantry');
    if (def.scout) roles.push('scout');
    if (def.siege) roles.push('siege');
    if ((def.seismic || 0) >= 1.5) roles.push('worm_attractor');
    return { roles };
  },
  deriveBuilding: (_type, def) => {
    const roles = [];
    if (def.commandHub) roles.push('command_hub');
    if (def.dropoff) roles.push('resource_dropoff');
    if (def.producer) roles.push('producer');
    return { roles };
  },
});

export function createDuneIndicatorRegistry() {
  const reg = createIndicatorRegistry({
    maxGroundIndicators: 16,
    maxAmbientIndicators: 8,
    criticalPriorityFloor: 85,
  });
  reg.registerRule({
    id: 'wormAttraction',
    kind: 'unit',
    priority: 92,
    ambient: false,
    evaluate: (w, e) => {
      if (w.seismic < 60 || !DUNE_CAPABILITIES.hasRole(e, 'worm_attractor')) return null;
      const onRock = w.tileAt(Math.floor(e.x), Math.floor(e.y)) === DUNE_TILES.ROCK;
      if (onRock) return null;
      return { color: '#ff6b2b', radius: 1.15, pulse: true, label: 'WORMSIGN' };
    },
  });
  reg.registerRule({
    id: 'sonicCharge',
    kind: 'unit',
    priority: 45,
    ambient: true,
    evaluate: (_w, e) => (DUNE_CAPABILITIES.hasRole(e, 'siege') && e.targetId != null
      ? { color: '#38bdf8', radius: 0.95, pulse: false }
      : null),
  });
  reg.registerRule({
    id: 'crawlerLoad',
    kind: 'unit',
    priority: 35,
    ambient: true,
    evaluate: (_w, e) => (DUNE_CAPABILITIES.hasRole(e, 'gatherer') && (e.load || 0) >= 90
      ? { color: '#fbbf24', radius: 0.9, pulse: false }
      : null),
  });
  return reg;
}

export function createDuneTetherRegistry() {
  const reg = createTetherRegistry({ maxTethers: 10 });
  reg.registerProvider({
    id: 'spiceUnload',
    priority: 80,
    collect: w => {
      const out = [];
      for (const u of w.entities.values()) {
        if (u.dead || u.kind !== 'unit' || !u.dropoffId) continue;
        const b = w.entities.get(u.dropoffId);
        if (!b || b.dead) continue;
        if (Math.hypot(u.x - b.x, u.y - b.y) <= 3.6 && (u.load || 0) > 0) {
          out.push({ kind: 'spice', x1: u.x, y1: u.y, x2: b.x, y2: b.y, color: '#fbbf24' });
        }
      }
      return out;
    },
  });
  return reg;
}

export function createDuneAlertRegistry() {
  const reg = createAlertRegistry({ maxSlots: 3 });
  reg.registerRule({
    id: 'wormsign',
    priority: 5,
    evaluate: w => (w.seismic >= 70
      ? {
        kind: 'wormsign',
        tone: 'danger',
        icon: '🪱',
        text: `WORMSIGN ${Math.round(w.seismic)}% — Pull Crawlers to Rock!`,
        focus: w.wormTarget,
      }
      : null),
  });
  reg.registerRule({
    id: 'thumperActive',
    priority: 20,
    evaluate: w => (w.thumper
      ? {
        kind: 'thumper',
        tone: 'amber',
        icon: '📡',
        text: `Thumper Decoy Active (${Math.ceil(w.thumper.ttl / 30)}s)`,
        focus: { x: w.thumper.x, y: w.thumper.y },
      }
      : null),
  });
  reg.registerRule({
    id: 'idleCrawler',
    priority: 50,
    evaluate: w => {
      const idle = [...w.entities.values()].find(e => !e.dead && e.side === w.localSide
        && DUNE_CAPABILITIES.hasRole(e, 'gatherer') && e.order?.type === 'idle');
      return idle
        ? { kind: 'idleCrawler', tone: 'info', icon: '⛏', text: 'Idle Spice Crawler', focus: { x: idle.x, y: idle.y } }
        : null;
    },
  });
  return reg;
}

export function createDuneFxRegistry() {
  return createFxRegistry({
    shot: {
      update: (ctx, fx, { tilePx = 22 } = {}) => {
        ctx.save();
        ctx.strokeStyle = fx.color || '#38bdf8';
        ctx.lineWidth = fx.width || 2;
        ctx.globalAlpha = Math.max(0, fx.ttl / fx.max);
        ctx.beginPath();
        ctx.moveTo(fx.x1 * tilePx, fx.y1 * tilePx);
        ctx.lineTo(fx.x2 * tilePx, fx.y2 * tilePx);
        ctx.stroke();
        ctx.restore();
      },
    },
    sonicRing: {
      update: (ctx, fx, { tilePx = 22 } = {}) => {
        const k = 1 - fx.ttl / fx.max;
        ctx.save();
        ctx.strokeStyle = fx.color || '#38bdf8';
        ctx.lineWidth = 3 * (1 - k * 0.6);
        ctx.globalAlpha = Math.max(0, (fx.ttl / fx.max) * 0.9);
        ctx.beginPath();
        ctx.arc(fx.x * tilePx, fx.y * tilePx, (0.4 + k * (fx.r || 2.0)) * tilePx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      },
    },
    wormBreach: {
      update: (ctx, fx, { tilePx = 22 } = {}) => {
        const k = 1 - fx.ttl / fx.max;
        const cx = fx.x * tilePx;
        const cy = fx.y * tilePx;
        const maxR = (fx.r || 3.2) * tilePx;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fx.ttl / fx.max);
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * (0.4 + k * 0.7));
        grad.addColorStop(0, '#1c1208');
        grad.addColorStop(0.55, '#c2410c');
        grad.addColorStop(0.85, '#f59e0b');
        grad.addColorStop(1, 'rgba(245,158,11,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * (0.4 + k * 0.7), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * (0.25 + k * 0.85), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      },
    },
  });
}

export function createDuneAudioRegistry() {
  return createAudioEventRegistry({
    shot: (host, ev) => host.beep(ev.siege ? 160 : 520, ev.siege ? 0.14 : 0.06, ev.siege ? 'sawtooth' : 'triangle', 0.08, ev),
    spice: (host, ev) => host.beep(880, 0.11, 'sine', 0.09, ev),
    wormSign: (host, ev) => host.beep(72, 0.45, 'sawtooth', 0.14, ev),
    wormBreach: (host, ev) => host.beep(48, 0.75, 'sawtooth', 0.22, ev),
    thumper: (host, ev) => host.beep(110, 0.16, 'triangle', 0.12, ev),
    train: (host, ev) => host.beep(660, 0.09, 'sine', 0.07, ev),
    order: (host, ev) => host.beep(760, 0.05, 'triangle', 0.06, ev),
  });
}

export const DUNE_MANUAL_SCHEMA = {
  title: 'Dune: Spice Frontier — Tactical Manual',
  subtitle: '100% Built on Pure L1/L2 Engine Core (Zero Red Alert Code)',
  tabs: [
    {
      id: 'controls',
      label: 'Controls',
      groups: [{
        heading: 'Command & Selection',
        items: [
          { key: 'LMB / Drag', text: 'Select single unit or box-select squad' },
          { key: 'RMB', text: 'Smart Move / Attack hostile / Harvest Spice field' },
          { key: 'WASD / Wheel / Q·E', text: '3D Orbital Camera Pan, Zoom & Yaw (L2 RtsCameraController)' },
          { key: '1-4', text: 'Train Crawler ($220), Trooper ($90), Sonic Tank ($320), Ornithopter ($240)' },
        ],
      }],
    },
    {
      id: 'sandworm',
      label: 'Sandworm Tactics',
      groups: [{
        heading: 'Seismic Survival',
        items: [
          { key: 'R', text: 'Emergency Recall all Spice Crawlers onto safe Rock shelf' },
          { key: 'T', text: 'Deploy Thumper Decoy ($80) to lure Shai-Hulud onto enemy armor!' },
          { key: 'Air', text: 'Ornithopters fly over impassable rock ridges with zero seismic signature' },
        ],
      }],
    },
  ],
};
