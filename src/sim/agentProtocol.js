// Red Alert L4 Deterministic Agent Observation & Action Protocol
// Pure simulation module (zero DOM, zero Math.random/Date.now/performance.now).
// Enforces Fog-of-War & stealth detection on observations and normalizes LLM/API actions
// into canonical `world.issueCommand(side, cmd)` primitives for 100% deterministic replay & live sync.

import {
  T,
  MAP_W,
  MAP_H,
  TICK_RATE,
  ECON,
  RIFT,
  UNITS,
  HERO_SKILLS,
  BUILDINGS,
  UPGRADES,
  POWERS,
  GAME_MODES,
  MAP_TYPES,
  buildTicks,
} from '../config.js';
import { getObserverVisionGrid, isStealthDetectedBySide } from './visibility.js';
import { factionPowers, canCastPower } from './powers.js';
import { SUB_FACTIONS, getDoctrineProtocol } from './doctrines.js';
import { computeAceBounty } from './tricks.js';
import {
  isCommandHub,
  isHarvester,
  isRefinery,
  isEngineer,
  isCapturableLandmark,
} from '../data/entityTraits.js';

function round1(v) {
  return Math.round((Number(v) || 0) * 10) / 10;
}

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function factionLabel(faction) {
  return faction === 'enemy' ? 'soviet' : 'allied';
}

export function getAgentCatalog() {
  const units = {};
  for (const [id, u] of Object.entries(UNITS)) {
    units[id] = {
      id,
      name: u.name,
      side: u.side || 'both',
      faction: u.side ? factionLabel(u.side) : 'both',
      cost: u.cost,
      hp: u.hp,
      armor: u.armor || 'light',
      speed: u.speed,
      sight: u.sight,
      producer: u.producer || 'barracks',
      prereq: u.prereq || [],
      weapon: u.weapon || null,
      infantry: !!u.inf,
      fly: !!u.fly,
      harvester: !!u.harvester,
      engineer: !!u.capture,
      stealth: !!u.stealth,
      uniqueHero: !!u.uniqueHero,
      buildSec: round1(buildTicks(u) / TICK_RATE),
    };
  }

  const buildings = {};
  for (const [id, b] of Object.entries(BUILDINGS)) {
    if (b.neutral) continue;
    buildings[id] = {
      id,
      name: b.name,
      side: b.side || 'both',
      faction: b.side ? factionLabel(b.side) : 'both',
      cost: b.cost,
      hp: b.hp,
      size: [b.w, b.h],
      power: b.power || 0,
      prereq: b.prereq || [],
      produces: b.produces || [],
      defense: !!b.defense,
      refinery: !!b.refinery,
      grants: b.grants || null,
      buildSec: round1(buildTicks(b) / TICK_RATE),
    };
  }

  const upgrades = {};
  for (const [id, up] of Object.entries(UPGRADES)) {
    upgrades[id] = {
      id,
      name: up.name,
      side: up.side || 'both',
      cost: up.cost,
      producer: up.producer || 'radar',
      prereq: up.prereq || [],
      desc: up.desc || '',
      buildSec: round1(buildTicks(up) / TICK_RATE),
    };
  }

  const powers = {};
  for (const [id, p] of Object.entries(POWERS)) {
    powers[id] = {
      id,
      name: p.name,
      side: p.side,
      faction: factionLabel(p.side),
      cooldownSec: round1((p.cooldown || p.cd || 0) / TICK_RATE),
      radius: p.radius || 0,
      desc: p.desc || '',
    };
  }

  const maps = Object.fromEntries(
    Object.entries(MAP_TYPES).map(([id, m]) => [id, { id, name: m.name, desc: m.desc || '' }]),
  );

  const modes = Object.fromEntries(
    Object.entries(GAME_MODES)
      .filter(([, m]) => !m.campaign && !m.survival)
      .map(([id, m]) => [id, { id, name: m.name, desc: m.desc || '' }]),
  );

  return {
    mapSize: { w: MAP_W, h: MAP_H },
    tickRate: TICK_RATE,
    startCredits: ECON.startCredits,
    units,
    buildings,
    upgrades,
    powers,
    maps,
    modes,
    actions: [
      { type: 'produce', params: '{ item: string, n?: 1..5 }', desc: 'Queue a building, unit, or tech upgrade. Buildings must be placed once ready.' },
      { type: 'placeNearBase', params: '{}', desc: 'Auto-place the ready pending building near your base (smart ore/defense positioning).' },
      { type: 'build', params: '{ tx: number, ty: number }', desc: 'Place the ready pending building at tile coordinates (tx, ty).' },
      { type: 'attackmove', params: '{ ids: number[] | "combat" | "idle" | "all" | "air" | "ground" | "<unitType>", x: number, y: number, fraction?: number }', desc: 'Attack-move selected units to a long-range strategic destination (x, y), engaging enemies along the way. Prefer clicking far targets (15-40 tiles) & using ids:"idle" for new reinforcements rather than 3-5 tile hops.' },
      { type: 'move', params: '{ ids: number[] | selector, x: number, y: number }', desc: 'Move selected units to a destination (x, y). Units already marching to the same area keep their uninterrupted path unless force:true.' },
      { type: 'attack', params: '{ ids: number[] | selector, targetId: number }', desc: 'Focus-fire a specific visible enemy entity ID.' },
      { type: 'retreatRepair', params: '{ ids?: number[] | selector }', desc: 'Reverse-retreat damaged units toward repair bay / hospital / engineer.' },
      { type: 'patrol', params: '{ ids: number[] | selector, x: number, y: number }', desc: 'Patrol between current position and (x, y).' },
      { type: 'hold', params: '{ ids: number[] | selector }', desc: 'Hold position.' },
      { type: 'stop', params: '{ ids: number[] | selector }', desc: 'Stop current orders.' },
      { type: 'scatter', params: '{ ids: number[] | selector }', desc: 'Scatter units to dodge AoE / artillery / superweapons.' },
      { type: 'deploy', params: '{ ids: number[] | selector }', desc: 'Deploy MCV into Construction Yard or siege artillery.' },
      { type: 'capture', params: '{ ids: number[] | "engineers", targetId: number }', desc: 'Order engineers to capture a neutral landmark or enemy building.' },
      { type: 'harvest', params: '{ ids: number[] | "harvesters", x: number, y: number }', desc: 'Direct harvesters to an ore field at (x, y).' },
      { type: 'power', params: '{ power: "scan"|"emp"|"airstrike"|"paradrop"|"ironcurtain"|"barrage", x: number, y: number }', desc: 'Cast a faction commander support power at (x, y).' },
      { type: 'superstrike', params: '{ x: number, y: number }', desc: 'Fire ready Ion Cannon or Tactical Nuke at (x, y).' },
      { type: 'unitSkill', params: '{ ids: number[] | selector, x?: number, y?: number }', desc: 'Trigger heroic unit active ultimate ability.' },
      { type: 'repairAll', params: '{}', desc: 'Repair all damaged buildings.' },
      { type: 'sell', params: '{ id: number }', desc: 'Sell one of your buildings for partial refund.' },
      { type: 'rally', params: '{ id: number, x: number, y: number, attackMove?: boolean }', desc: 'Set rally point of a production building.' },
      { type: 'setAutoMacro', params: '{ enabled: boolean }', desc: 'Toggle automatic low-power plant & harvester replacement assistant.' },
      { type: 'surge', params: '{}', desc: 'Trigger Tactical Overdrive surge when full.' },
      { type: 'contest', params: '{}', desc: 'In Star Rift mode, rally army to the active Rift site.' },
      { type: 'doctrine', params: '{ x?: number, y?: number }', desc: 'Trigger sub-faction active battlefield doctrine protocol.' },
      { type: 'garrison', params: '{ ids: number[] | selector, targetId: number }', desc: 'Garrison infantry inside an urban tactical bunker.' },
      { type: 'evacuate', params: '{ id: number }', desc: 'Evacuate all garrisoned infantry from a bunker.' },
      { type: 'embark', params: '{ ids: number[] | selector, targetId: number }', desc: 'Load ground units into an amphibious hovercraft.' },
      { type: 'unload', params: '{ id: number, x?: number, y?: number }', desc: 'Unload hovercraft cargo onto nearby land shore.' },
      { type: 'smoke', params: '{ ids: number[] | selector }', desc: 'Pop defensive smoke screen on armored vehicles.' },
      { type: 'reverse', params: '{ ids: number[] | selector, x: number, y: number }', desc: 'Reverse armored vehicles keeping front glacis toward enemies.' },
      { type: 'forceFire', params: '{ ids: number[] | selector, x: number, y: number }', desc: 'Bombard ground coordinates (clears smoke, mines, trees, bridges).' },
      { type: 'turretFocus', params: '{ id: number, targetId: number }', desc: 'Lock a defense turret onto a specific enemy target.' },
      { type: 'powerToggle', params: '{ id: number }', desc: 'Toggle building offline/online to manage low-power grids.' },
      { type: 'shedPower', params: '{}', desc: 'Automatically power down non-essential buildings to clear low-power penalty.' },
      { type: 'toggleLoop', params: '{ id?: number, ids?: number[] }', desc: 'Toggle continuous repeat-production loop on barracks/factory/helipad buildings.' },
      { type: 'pickChoice', params: '{ choiceId: string }', desc: 'Select a pending tactical choice reward.' },
    ],
  };
}

function summarizeOreClusters(world, baseX, baseY, maxClusters = 16) {
  // Coarse 8x8 tile bucket clustering — 100% deterministic, fast (<0.1ms on 96x96)
  const cell = 8;
  const cols = Math.ceil(world.w / cell);
  const rows = Math.ceil(world.h / cell);
  const clusters = [];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let tiles = 0;
      let totalOre = 0;
      let sumX = 0;
      let sumY = 0;
      const x0 = cx * cell;
      const y0 = cy * cell;
      const x1 = Math.min(world.w, x0 + cell);
      const y1 = Math.min(world.h, y0 + cell);
      for (let ty = y0; ty < y1; ty++) {
        const rowOff = ty * world.w;
        for (let tx = x0; tx < x1; tx++) {
          const amt = world.ore[rowOff + tx];
          if (amt > 0 && world.tiles[rowOff + tx] === T.ORE) {
            tiles++;
            totalOre += amt;
            sumX += tx + 0.5;
            sumY += ty + 0.5;
          }
        }
      }
      if (tiles > 0) {
        const x = sumX / tiles;
        const y = sumY / tiles;
        clusters.push({
          x: round1(x),
          y: round1(y),
          tiles,
          totalOre,
          distFromBase: round1(Math.hypot(x - baseX, y - baseY)),
        });
      }
    }
  }
  clusters.sort((a, b) => a.distFromBase - b.distFromBase || b.totalOre - a.totalOre);
  return clusters.slice(0, maxClusters);
}

function isEntityVisibleToSide(world, entity, side, visionGrid, fullVision) {
  if (!entity || entity.dead) return false;
  if (world.allied(side, entity.side)) return true;
  if (fullVision || world.noFog) return true;
  if (!isStealthDetectedBySide(world, entity, side)) return false;
  const tx = Math.floor(entity.x);
  const ty = Math.floor(entity.y);
  if (!world.inBounds(tx, ty)) return false;
  return visionGrid[world.idx(tx, ty)] >= 2;
}

export function observeWorldForSide(world, side, opts = {}) {
  const {
    fullVision = false,
    maxVisibleEnemies = 64,
    maxOreClusters = 12,
  } = opts;
  if (!world || !world.sides?.[side]) {
    throw new Error(`Invalid side "${side}" for observation`);
  }

  const seat = world.sides[side];
  const faction = seat.faction;
  const useFull = !!fullVision || !!world.noFog;
  const visionGrid = useFull ? null : getObserverVisionGrid(world, side);

  const myBuildings = [];
  const myUnits = [];
  const enemyBuildings = [];
  const enemyUnits = [];
  const landmarks = [];

  let baseSumX = 0;
  let baseSumY = 0;
  let baseCount = 0;
  let hubX = null;
  let hubY = null;
  let hasSuperBuilding = false;

  const byType = {};
  const combatIds = [];
  const idleCombatIds = [];
  let harvesterCount = 0;
  let refineryCount = 0;

  for (const e of world.entities.values()) {
    if (e.dead) continue;

    if (e.side === side) {
      if (e.kind === 'building') {
        const def = BUILDINGS[e.type];
        const q0 = e.queue?.[0] || null;
        const qDef = q0 ? (UNITS[q0] || BUILDINGS[q0] || UPGRADES[q0]) : null;
        const need = qDef ? buildTicks(qDef) : 0;
        const progressPct = need > 0 ? Math.min(100, Math.round(((e.progress || 0) / need) * 100)) : 0;
        if (isCommandHub(e) && hubX == null) { hubX = e.x; hubY = e.y; }
        if (isRefinery(e)) refineryCount++;
        if (!def?.neutral) {
          baseSumX += e.x;
          baseSumY += e.y;
          baseCount++;
        }
        myBuildings.push({
          id: e.id,
          type: e.type,
          name: def?.name || e.type,
          hp: Math.round(e.hp),
          maxHp: Math.round(e.maxHp),
          x: round1(e.x),
          y: round1(e.y),
          tx: e.tx,
          ty: e.ty,
          w: e.w,
          h: e.h,
          queue: e.queue?.length ? [...e.queue] : [],
          progressPct,
          poweredOff: !!e.poweredOff,
          prodPaused: !!e.prodPaused,
          repairing: !!e.repairSelf,
          stunSec: e.stun > 0 ? round1(e.stun / TICK_RATE) : undefined,
          rally: e.rally ? { x: round1(e.rally.x), y: round1(e.rally.y) } : null,
        });
      } else if (e.kind === 'unit') {
        const def = UNITS[e.type];
        const harv = isHarvester(e);
        if (harv) harvesterCount++;
        byType[e.type] = (byType[e.type] || 0) + 1;
        const ordType = e.order?.type || (typeof e.order === 'string' ? e.order : 'idle');
        const isIdle = !harv && e.targetId == null && !e.target && !e.path?.length && !e.patrol && ordType !== 'hold' && ordType !== 'patrol';
        if (!harv && e.weapon) {
          combatIds.push(e.id);
          if (isIdle) idleCombatIds.push(e.id);
        }
        myUnits.push({
          id: e.id,
          type: e.type,
          hp: Math.round(e.hp),
          maxHp: Math.round(e.maxHp),
          x: round1(e.x),
          y: round1(e.y),
          order: ordType,
          dest: (Number.isFinite(e.order?.x) && Number.isFinite(e.order?.y)) ? [round1(e.order.x), round1(e.order.y)] : undefined,
          idle: isIdle,
          targetId: e.targetId ?? e.target ?? null,
          vet: e.level || 0,
          fly: !!def?.fly,
          inf: !!def?.inf,
          harvester: harv,
          load: harv ? Math.round(e.load || 0) : undefined,
          deployed: e.deployed ? true : undefined,
          shield: e.maxShield > 0 ? Math.round(e.shield || 0) : undefined,
          ironCurtainSec: e.ironCurtain > 0 ? round1(e.ironCurtain / TICK_RATE) : undefined,
          stunSec: e.stun > 0 ? round1(e.stun / TICK_RATE) : undefined,
          overclockSec: e.overclock > 0 ? round1(e.overclock / TICK_RATE) : undefined,
          skillReady: HERO_SKILLS[e.type] ? ((e.skillCd || 0) <= 0) : undefined,
          skillCdSec: HERO_SKILLS[e.type] && (e.skillCd || 0) > 0 ? round1(e.skillCd / TICK_RATE) : undefined,
        });
      }
      continue;
    }

    if (e.side === 'neutral' && e.kind === 'building') {
      const def = BUILDINGS[e.type];
      const bonus = e.type === 'derrick' ? '+$500 instant & +$75/5s (capture with engineer)'
        : e.type === 'uplink' ? '-20% power CD & +10% unit speed (capture with engineer)'
        : e.type === 'hospital' ? 'Global infantry auto-heal (capture with engineer)'
        : e.type === 'outpost' ? '+$100/5s passive income (capture with engineer)'
        : e.type === 'bunker_civ' ? 'Garrison up to 6 infantry (+2.2 range, -35% dmg taken)'
        : undefined;
      landmarks.push({
        id: e.id,
        type: e.type,
        name: def?.name || e.type,
        x: round1(e.x),
        y: round1(e.y),
        owner: 'neutral',
        capturable: !!def?.capturable || ['derrick', 'uplink', 'hospital', 'outpost'].includes(e.type),
        garrisonable: !!def?.garrisonCap,
        bonus,
      });
      continue;
    }

    // Track captured neutral landmarks (oil derrick / tech uplink / field hospital / outpost)
    if (e.kind === 'building' && isCapturableLandmark(e) && world.hostile(side, e.side)) {
      const seen = isEntityVisibleToSide(world, e, side, visionGrid, useFull);
      landmarks.push({
        id: e.id,
        type: e.type,
        name: BUILDINGS[e.type]?.name || e.type,
        x: round1(e.x),
        y: round1(e.y),
        owner: seen ? e.side : 'unknown',
        capturable: true,
        garrisonable: false,
      });
    }

    if (world.hostile(side, e.side)) {
      if (!isEntityVisibleToSide(world, e, side, visionGrid, useFull)) continue;
      if (e.kind === 'building') {
        enemyBuildings.push({
          id: e.id,
          side: e.side,
          type: e.type,
          hp: Math.round(e.hp),
          maxHp: Math.round(e.maxHp),
          x: round1(e.x),
          y: round1(e.y),
          defense: !!BUILDINGS[e.type]?.defense,
        });
      } else if (e.kind === 'unit') {
        const def = UNITS[e.type];
        enemyUnits.push({
          id: e.id,
          side: e.side,
          type: e.type,
          hp: Math.round(e.hp),
          maxHp: Math.round(e.maxHp),
          x: round1(e.x),
          y: round1(e.y),
          fly: !!def?.fly,
          inf: !!def?.inf,
          stealth: !!def?.stealth || undefined,
          harvester: isHarvester(e),
          vet: e.level || 0,
          bounty: computeAceBounty(e) || undefined,
          ironCurtainSec: e.ironCurtain > 0 ? round1(e.ironCurtain / TICK_RATE) : undefined,
          stunSec: e.stun > 0 ? round1(e.stun / TICK_RATE) : undefined,
        });
      }
    }
  }

  const baseX = hubX ?? (baseCount > 0 ? baseSumX / baseCount : world.w * 0.5);
  const baseY = hubY ?? (baseCount > 0 ? baseSumY / baseCount : world.h * 0.5);

  // Sort visible enemies by proximity to our base so truncation keeps the most urgent threats
  enemyBuildings.sort((a, b) => Math.hypot(a.x - baseX, a.y - baseY) - Math.hypot(b.x - baseX, b.y - baseY));
  enemyUnits.sort((a, b) => Math.hypot(a.x - baseX, a.y - baseY) - Math.hypot(b.x - baseX, b.y - baseY));

  const ownBuildingsRaw = world.buildingsOf(side);
  const buildableBuildings = [];
  const buildableUnits = [];
  const buildableUpgrades = [];
  const blockedNext = [];

  for (const [id, b] of Object.entries(BUILDINGS)) {
    if (b.neutral || (b.side && b.side !== faction)) continue;
    const chk = world.canProduce(side, id, ownBuildingsRaw);
    if (chk.ok) {
      buildableBuildings.push({ id, name: b.name, cost: b.cost, power: b.power || 0, defense: !!b.defense });
    } else if (chk.missing || chk.insufficientFunds) {
      blockedNext.push({ id, kind: 'building', cost: b.cost, reason: chk.reason, missing: chk.missing || null });
    }
  }

  for (const [id, u] of Object.entries(UNITS)) {
    if (u.side && u.side !== faction) continue;
    if (u.producer === 'none' || !u.cost) continue;
    const chk = world.canProduce(side, id, ownBuildingsRaw);
    if (chk.ok) {
      buildableUnits.push({
        id,
        name: u.name,
        cost: u.cost,
        producer: u.producer || 'barracks',
        fly: !!u.fly,
        inf: !!u.inf,
      });
    } else if (chk.missing || chk.insufficientFunds) {
      blockedNext.push({ id, kind: 'unit', cost: u.cost, reason: chk.reason, missing: chk.missing || null });
    }
  }

  for (const [id, up] of Object.entries(UPGRADES)) {
    if (up.side && up.side !== faction) continue;
    const chk = world.canProduce(side, id, ownBuildingsRaw);
    if (chk.ok) {
      buildableUpgrades.push({ id, name: up.name, cost: up.cost });
    }
  }

  const readyPowers = factionPowers(faction).map(p => {
    const chk = canCastPower(world, side, p.id);
    const cdTicks = world.powerCd?.[side]?.[p.id] || 0;
    return {
      id: p.id,
      name: p.name,
      ready: chk.ok,
      cdSec: round1(cdTicks / TICK_RATE),
      missing: chk.missing || null,
      reason: chk.ok ? null : chk.reason,
      radius: p.radius || 0,
    };
  });

  // Group own units by type with spatial centroid & health summary for fast tactical reads
  const clusterMap = new Map();
  for (const u of myUnits) {
    let c = clusterMap.get(u.type);
    if (!c) {
      c = { type: u.type, count: 0, idle: 0, sumX: 0, sumY: 0, sumHpPct: 0, ids: [] };
      clusterMap.set(u.type, c);
    }
    c.count++;
    if (u.idle) c.idle++;
    c.sumX += u.x;
    c.sumY += u.y;
    c.sumHpPct += u.maxHp > 0 ? (u.hp / u.maxHp) : 1;
    c.ids.push(u.id);
  }
  const myUnitClusters = [...clusterMap.values()].map(c => ({
    type: c.type,
    count: c.count,
    idle: c.idle,
    avgPos: [round1(c.sumX / c.count), round1(c.sumY / c.count)],
    avgHpPct: Math.round((c.sumHpPct / c.count) * 100),
    ids: c.ids,
  }));

  // Strictly Fog-of-War-filtered recent combat/power events (global superweapon arming broadcast is visible to all)
  const recentEvents = [];
  for (const ev of (world.combatLog || []).slice(-24)) {
    const involvesMe = ev.killerSide === side || ev.victimSide === side || ev.side === side;
    let visible = useFull || involvesMe || ev.kind === 'superArming' || ev.kind === 'objective' || ev.kind === 'lastStand' || ev.kind === 'flagshipKill' || ev.kind === 'killSpree';
    if (!visible && Number.isFinite(ev.x) && Number.isFinite(ev.y)) {
      const tx = Math.floor(ev.x), ty = Math.floor(ev.y);
      visible = world.inBounds(tx, ty) && visionGrid[world.idx(tx, ty)] >= 2;
    }
    if (!visible) continue;
    recentEvents.push({
      timeSec: round1(ev.tick / TICK_RATE),
      kind: ev.kind,
      ...(ev.kind === 'kill'
        ? {
          killerSide: ev.killerSide,
          victimSide: ev.victimSide,
          victimType: ev.victimType,
          victimKind: ev.victimKind,
          pos: [ev.x, ev.y],
        }
        : ev.kind === 'superArming'
          ? { side: ev.side, readyInSec: ev.readyInSec }
          : ev.kind === 'objective'
            ? { state: ev.state, side: ev.side || undefined, reward: ev.reward, pos: [ev.x, ev.y] }
            : ev.kind === 'lastStand'
              ? { side: ev.side, pos: [ev.x, ev.y] }
              : ev.kind === 'flagshipKill'
                ? { killerSide: ev.killerSide, victimSide: ev.victimSide, victimType: ev.victimType, bounty: ev.bounty, pos: [ev.x, ev.y] }
                : ev.kind === 'killSpree'
                  ? { side: ev.side, unitType: ev.unitType, kills: ev.kills, pos: [ev.x, ev.y] }
                  : {
            side: ev.side,
            power: ev.power,
            pos: [ev.x, ev.y],
            intercepted: ev.intercepted || undefined,
          }),
    });
  }

  const rw = world.rewardsBySide?.[side];
  const rewards = rw ? {
    surgePct: Math.round(rw.surge || 0),
    surgeReady: (rw.surge || 0) >= 100,
    pendingChoice: rw.pendingChoice
      ? {
        title: rw.pendingChoice.title,
        options: (rw.pendingChoice.options || []).map(o => ({ id: o.id, name: o.name, desc: o.desc })),
        actionHint: { type: 'pickChoice', choiceId: rw.pendingChoice.options?.[0]?.id || '' },
      }
      : null,
  } : undefined;

  const superCdTicks = world.superCd?.[side] || 0;
  hasSuperBuilding = !!world.upgrades?.[side]?.owned?.has('super');
  const pwr = world.power[side] || { supply: 0, demand: 0, low: false };
  const stats = world.stats[side] || {};

  const recentAlerts = (world.alerts || [])
    .filter(a => !a.side || a.side === side)
    .slice(-8)
    .map(a => ({ x: round1(a.x), y: round1(a.y), ttl: a.ttl }));

  const bridges = world.bridges?.length
    ? world.bridges.map(br => ({
      id: br.id,
      x: round1(br.x),
      yStart: br.yStart,
      yEnd: br.yEnd,
      hp: Math.round(br.hp),
      broken: !!br.broken,
    }))
    : undefined;

  const crates = (world.crates || [])
    .filter(c => c.drop <= 0)
    .map(c => ({
      id: c.id,
      x: round1(c.x),
      y: round1(c.y),
      ttlSec: round1((c.ttl || 0) / TICK_RATE),
    }));

  const wrecks = (world.wrecks || [])
    .filter(wk => {
      if (useFull) return true;
      const tx = Math.floor(wk.x), ty = Math.floor(wk.y);
      return world.inBounds(tx, ty) && visionGrid[world.idx(tx, ty)] >= 2;
    })
    .map(wk => ({
      id: wk.id,
      x: round1(wk.x),
      y: round1(wk.y),
      value: wk.value,
      unitType: wk.unitType,
      ttlSec: round1((wk.ttl || 0) / TICK_RATE),
    }));

  const docId = world.subFaction?.[side]?.id || null;
  const docSt = docId ? getDoctrineProtocol(world, side) : null;
  const doctrineProtocol = docId && docSt?.spec
    ? {
      subfaction: docId,
      subfactionName: SUB_FACTIONS[docId]?.nameEn || docId,
      id: docSt.spec.id,
      name: docSt.spec.nameEn || docSt.spec.id,
      ready: !world.winner && (docSt.cdTicks || 0) <= 0,
      cdSec: round1((docSt.cdTicks || 0) / TICK_RATE),
      activeSec: round1((docSt.activeTicks || 0) / TICK_RATE),
    }
    : undefined;

  const nextObjectiveInSec = !world.activeObjective && Number.isFinite(world.nextObjectiveAt)
    ? round1(Math.max(0, (world.nextObjectiveAt - world.tickCount) / TICK_RATE))
    : undefined;

  const activeObjective = world.activeObjective
    ? {
      id: world.activeObjective.id,
      x: round1(world.activeObjective.x),
      y: round1(world.activeObjective.y),
      radius: world.activeObjective.radius,
      reward: world.activeObjective.reward,
      rewardName: world.activeObjective.rewardEn,
      progressPct: Math.round((world.activeObjective.progress / Math.max(1, world.activeObjective.goal)) * 100),
      capturingSide: world.activeObjective.capturingSide,
      contested: !!world.activeObjective.contested,
      ttlSec: round1((world.activeObjective.ttl || 0) / TICK_RATE),
    }
    : undefined;

  const rift = world.rift
    ? {
      activeSite: world.rift.sites?.[world.rift.index] || null,
      scores: { ...(world.rift.score || {}) },
      goal: RIFT.goal,
      shiftInSec: round1(Math.max(0, ((world.rift.until || 0) - world.tickCount) / TICK_RATE)),
    }
    : undefined;

  const advisories = [];
  const hasConYard = myBuildings.some(b => b.type === 'yard');
  const hasMcv = (byType.mcv || 0) > 0;
  const hasFactory = myBuildings.some(b => b.type === 'factory');
  if (!hasConYard && !hasMcv && !world.winner) {
    advisories.push({
      code: 'NO_CONYARD_BUILD_MCV',
      msg: hasFactory
        ? 'Construction Yard lost! Produce an "mcv" at War Factory ($2000) and deploy it, or all-in with remaining army.'
        : 'Construction Yard and War Factory lost — push with remaining combat army!',
    });
  }
  if (seat.placing) {
    advisories.push({
      code: 'PENDING_BUILDING_PLACE',
      msg: `Ready building "${seat.placing}" waiting — send {type:"placeNearBase"} or {type:"build",tx,ty}.`,
    });
  }
  if (rewards?.pendingChoice?.options?.length) {
    const optIds = rewards.pendingChoice.options.map(o => o.id).join(' | ');
    advisories.push({
      code: 'PENDING_REWARD_CHOICE',
      msg: `Free tactical reward ready! Send {type:"pickChoice", choiceId:"${rewards.pendingChoice.options[0].id}"} (options: ${optIds}).`,
    });
  }
  if (rewards?.surgeReady) {
    advisories.push({
      code: 'SURGE_READY',
      msg: 'Tactical Surge meter is FULL! Send {type:"surge"} right before a big fight for massive fire-rate/speed boost.',
    });
  }
  if (pwr.low) {
    advisories.push({
      code: 'LOW_POWER',
      msg: 'Low Power penalty active — build a power plant or send {type:"shedPower"}.',
    });
  }
  if ((world.credits[side] || 0) >= 3500) {
    advisories.push({
      code: 'FLOATING_CASH',
      msg: `High floating cash ($${Math.round(world.credits[side])}) — queue n:3-5 units, add a second War Factory, or use {type:"toggleLoop"} for non-stop production!`,
    });
  }

  return {
    tick: world.tickCount,
    timeSec: round2(world.tickCount / TICK_RATE),
    map: world.mapType || 'standard',
    mapSize: { w: world.w, h: world.h },
    mode: world.modeKey || world.mode?.id || 'classic',
    winner: world.winner || null,
    eliminated: [...(world.eliminated || [])],
    side,
    faction: factionLabel(faction),
    rawFaction: faction,
    subfaction: docId || undefined,
    teamSide: seat.teamSide,
    allies: world.sideIds.filter(s => s !== side && world.allied(side, s)),
    enemies: world.sideIds.filter(s => world.hostile(side, s)),
    economy: {
      credits: Math.round(world.credits[side] || 0),
      mined: Math.round(stats.mined || 0),
      spent: Math.round(stats.spent || 0),
      powerSupply: pwr.supply,
      powerDemand: pwr.demand,
      lowPower: !!pwr.low,
      harvesters: harvesterCount,
      refineries: refineryCount,
      autoMacro: !!world.autoMacro?.[side],
    },
    pendingPlacement: seat.placing || null,
    myBaseCenter: { x: round1(baseX), y: round1(baseY) },
    myArmySummary: {
      totalUnits: myUnits.length,
      totalCombat: combatIds.length,
      idleCombat: idleCombatIds.length,
      harvesters: harvesterCount,
      byType,
      combatIds,
      idleCombatIds,
    },
    capabilities: {
      buildableBuildings,
      buildableUnits,
      buildableUpgrades,
      blockedNext: blockedNext.slice(0, 12),
      readyPowers,
      doctrineProtocol,
      superweapon: {
        hasBuilding: hasSuperBuilding,
        ready: hasSuperBuilding && !world.noSuperweapons && superCdTicks <= 0,
        cdSec: round1(superCdTicks / TICK_RATE),
      },
    },
    myBuildings,
    myUnits,
    myUnitClusters,
    visibleEnemies: {
      totalVisible: enemyBuildings.length + enemyUnits.length,
      buildings: enemyBuildings.slice(0, maxVisibleEnemies),
      units: enemyUnits.slice(0, maxVisibleEnemies),
    },
    oreClusters: summarizeOreClusters(world, baseX, baseY, maxOreClusters),
    landmarks,
    crates: crates.length ? crates : undefined,
    wrecks: wrecks.length ? wrecks : undefined,
    activeObjective,
    nextObjectiveInSec,
    weather: {
      current: world.weather || 'clear',
      blizzardSec: round1((world.blizzardTicks || 0) / TICK_RATE),
      ionStormSec: round1((world.ionStormTicks || 0) / TICK_RATE),
    },
    incomingStrikes: (world.strikes || []).map(st => ({
      side: st.side,
      hostile: world.hostile(side, st.side),
      kind: st.kind,
      x: round1(st.x),
      y: round1(st.y),
      radius: ECON.super.radius,
      etaSec: round1(Math.max(0, (st.t || 0) / TICK_RATE)),
    })),
    lastStandAvailable: !world.lastStandUsed?.has(side),
    bridges,
    rift,
    rewards,
    advisories: advisories.length ? advisories : undefined,
    recentEvents: recentEvents.slice(-12),
    recentAlerts,
    stats: {
      kills: stats.kills || 0,
      lost: stats.lost || 0,
      built: stats.built || 0,
      killsValue: Math.round(stats.killsValue || 0),
    },
  };
}

export function resolveAgentUnitIds(world, side, idsOrSelector, opts = {}) {
  const { fraction = 1, limit = null } = opts;
  let picked = [];
  if (Array.isArray(idsOrSelector)) {
    const allStrings = idsOrSelector.length > 0 && idsOrSelector.every(v => typeof v === 'string');
    if (allStrings) {
      const wanted = new Set(idsOrSelector.map(s => String(s).toLowerCase()));
      for (const e of world.entities.values()) {
        if (e.dead || e.kind !== 'unit' || e.side !== side) continue;
        if (wanted.has(e.type)) picked.push(e.id);
      }
    } else {
      for (const raw of idsOrSelector) {
        const id = Number(raw);
        const e = world.entities.get(id);
        if (e && !e.dead && e.kind === 'unit' && e.side === side) picked.push(e.id);
      }
    }
  } else {
    const sel = String(idsOrSelector || 'combat').toLowerCase();
    for (const e of world.entities.values()) {
      if (e.dead || e.kind !== 'unit' || e.side !== side) continue;
      const def = UNITS[e.type];
      const harv = isHarvester(e);
      if (sel === 'all') {
        if (!harv) picked.push(e.id);
      } else if (sel === 'combat') {
        if (!harv && e.weapon) picked.push(e.id);
      } else if (sel === 'idle') {
        const ordType = e.order?.type || (typeof e.order === 'string' ? e.order : 'idle');
        const isIdle = !harv && e.weapon && e.targetId == null && !e.target && !e.path?.length && !e.patrol && ordType !== 'hold' && ordType !== 'patrol';
        if (isIdle) picked.push(e.id);
      } else if (sel === 'air') {
        if (!harv && def?.fly) picked.push(e.id);
      } else if (sel === 'ground') {
        if (!harv && e.weapon && !def?.fly) picked.push(e.id);
      } else if (sel === 'harvesters' || sel === 'harvester') {
        if (harv) picked.push(e.id);
      } else if (sel === 'engineers' || sel === 'engineer') {
        if (isEngineer(e)) picked.push(e.id);
      } else {
        const exactType = sel.startsWith('type:') ? sel.slice(5) : sel;
        if (e.type === exactType) picked.push(e.id);
      }
    }
  }
  picked.sort((a, b) => a - b);
  if (Number.isFinite(fraction) && fraction > 0 && fraction < 1 && picked.length > 1) {
    picked = picked.slice(0, Math.max(1, Math.floor(picked.length * fraction)));
  }
  if (Number.isInteger(limit) && limit > 0 && picked.length > limit) {
    picked = picked.slice(0, limit);
  }
  return picked;
}

import { PLAYER_ALLOWED_COMMANDS, isPlayerAllowedCommand } from './commandHandlers.js';
export { PLAYER_ALLOWED_COMMANDS, isPlayerAllowedCommand };

const TYPE_ALIASES = {
  train: 'produce',
  construct: 'produce',
  create: 'produce',
  make: 'produce',
  queue: 'produce',
  build_unit: 'produce',
  build_structure: 'produce',
  research: 'produce',
  cancel_produce: 'cancelProduce',
  place_near_base: 'placeNearBase',
  place_auto: 'placeNearBase',
  place_building: 'build',
  place: 'build',
  cancel_place: 'cancelPlace',
  attack_move: 'attackmove',
  attack_move_army: 'attackmove',
  move_army: 'move',
  attack_target: 'attack',
  force_fire: 'forceFire',
  retreat: 'retreatRepair',
  retreat_repair: 'retreatRepair',
  repair_all: 'repairAll',
  repair_building: 'repairBuilding',
  cast_power: 'power',
  super_strike: 'superstrike',
  superweapon: 'superstrike',
  unit_skill: 'unitSkill',
  hero_skill: 'unitSkill',
  doctrine: 'doctrineProtocol',
  protocol: 'doctrineProtocol',
  field_protocol: 'doctrineProtocol',
  auto_macro: 'setAutoMacro',
  return_ore: 'returnOre',
  field_repair: 'fieldRepair',
  unload_at: 'unloadAt',
  unload: 'unloadAt',
  powerToggle: 'togglePower',
  power_toggle: 'togglePower',
  toggle_power: 'togglePower',
  shed_power: 'shedPower',
  auto_power: 'shedPower',
  autoPower: 'shedPower',
  pick_choice: 'pickChoice',
  chooseReward: 'pickChoice',
  choose_reward: 'pickChoice',
  pickReward: 'pickChoice',
  pick_reward: 'pickChoice',
  selectReward: 'pickChoice',
  select_reward: 'pickChoice',
  reward: 'pickChoice',
  claimReward: 'pickChoice',
  claim_reward: 'pickChoice',
  choose: 'pickChoice',
  selectChoice: 'pickChoice',
  select_choice: 'pickChoice',
  tacticalChoice: 'pickChoice',
  tactical_choice: 'pickChoice',
  tacticalSurge: 'surge',
  tactical_surge: 'surge',
  activateSurge: 'surge',
  activate_surge: 'surge',
  triggerSurge: 'surge',
  trigger_surge: 'surge',
  useSurge: 'surge',
  use_surge: 'surge',
  overdrive: 'surge',
  super: 'superstrike',
  nuke: 'superstrike',
  ion: 'superstrike',
  ionCannon: 'superstrike',
  ion_cannon: 'superstrike',
  fireSuperweapon: 'superstrike',
  fire_superweapon: 'superstrike',
  usePower: 'power',
  use_power: 'power',
  supportPower: 'power',
  support_power: 'power',
  castDoctrine: 'doctrineProtocol',
  cast_doctrine: 'doctrineProtocol',
  useProtocol: 'doctrineProtocol',
  use_protocol: 'doctrineProtocol',
  activateProtocol: 'doctrineProtocol',
  activate_protocol: 'doctrineProtocol',
  placePending: 'placeNearBase',
  place_pending: 'placeNearBase',
  autoPlace: 'placeNearBase',
  auto_place: 'placeNearBase',
  deployBuilding: 'placeNearBase',
  deploy_building: 'placeNearBase',
  repeat: 'toggleLoop',
  loop: 'toggleLoop',
  autoProduce: 'toggleLoop',
  auto_produce: 'toggleLoop',
  toggle_loop: 'toggleLoop',
};

const TYPE_ALIASES_LOWER = Object.fromEntries(
  Object.entries(TYPE_ALIASES).map(([k, v]) => [k.toLowerCase(), v]),
);

const CANONICAL_COMMANDS_LOWER = Object.fromEntries(
  [
    'produce', 'cancelProduce', 'build', 'placeNearBase', 'cancelPlace', 'sell', 'repairBuilding',
    'repairAll', 'rally', 'togglePower', 'shedPower', 'toggleLoop', 'move', 'attackmove', 'reverse',
    'retreatRepair', 'patrol', 'hold', 'toggleHoldFire', 'escort', 'stop', 'scatter', 'attack',
    'forceFire', 'turretFocus', 'attackBridge', 'harvest', 'returnOre', 'capture', 'hijack',
    'fieldRepair', 'garrison', 'embark', 'evacuate', 'deploy', 'unloadAt', 'smoke', 'unitSkill',
    'doctrineProtocol', 'power', 'superstrike', 'surge', 'pickChoice', 'contest', 'setAutoMacro', 'resign',
  ].map(name => [name.toLowerCase(), name]),
);

const UNIT_IDS_COMMANDS = new Set([
  'move',
  'attackmove',
  'reverse',
  'retreatRepair',
  'patrol',
  'hold',
  'toggleHoldFire',
  'escort',
  'stop',
  'scatter',
  'attack',
  'forceFire',
  'attackBridge',
  'harvest',
  'returnOre',
  'capture',
  'hijack',
  'fieldRepair',
  'garrison',
  'embark',
  'deploy',
  'unloadAt',
  'smoke',
  'unitSkill',
]);

// Translates an LLM/API action into a canonical primitive `world.issueCommand` payload (or returns `{ error }`).
export function normalizeAgentAction(world, side, rawAction) {
  if (!rawAction || typeof rawAction !== 'object') {
    return { error: 'Action must be a JSON object with a "type" field' };
  }
  const rawType = String(rawAction.type || rawAction.cmd || '').trim();
  if (!rawType) return { error: 'Missing action.type' };
  const lowerType = rawType.toLowerCase();
  let mappedType = TYPE_ALIASES[rawType]
    || TYPE_ALIASES_LOWER[lowerType]
    || CANONICAL_COMMANDS_LOWER[lowerType]
    || (world.commands.has(rawType) ? rawType : rawType);
  if (!world.commands.has(mappedType)) {
    return { error: `Unknown command "${rawType}"` };
  }
  if (!isPlayerAllowedCommand(mappedType)) {
    return { error: `Command "${rawType}" is not allowed for player/agent execution` };
  }

  const hasProduceTarget = Boolean(rawAction.item || rawAction.unit || rawAction.building || rawAction.upgrade);
  const rawTx = rawAction.tx ?? rawAction.x;
  const rawTy = rawAction.ty ?? rawAction.y;
  const hasPlaceCoords = rawTx !== null && rawTx !== undefined && rawTx !== ''
    && rawTy !== null && rawTy !== undefined && rawTy !== ''
    && Number.isFinite(Number(rawTx)) && Number.isFinite(Number(rawTy));
  if (mappedType === 'build' && !hasPlaceCoords) {
    if (hasProduceTarget) {
      mappedType = 'produce';
    } else {
      return { cmd: { type: 'placeNearBase' } };
    }
  }

  if (mappedType === 'unloadAt' && rawAction.x == null && rawAction.y == null) {
    mappedType = 'evacuate';
  }

  if (!world.commands.has(mappedType)) {
    return { error: `Unknown command type "${rawType}"` };
  }

  const cmd = { ...rawAction, type: mappedType };
  delete cmd.cmd;
  delete cmd.selector;
  delete cmd.fraction;
  delete cmd.limit;
  delete cmd.force;

  if (mappedType === 'produce') {
    cmd.item = String(rawAction.item || rawAction.unit || rawAction.building || rawAction.upgrade || '').trim().toLowerCase();
    if (!cmd.item) return { error: 'produce requires "item" (unit/building/upgrade ID)' };
    if (rawAction.n != null) cmd.n = Math.max(1, Math.min(5, Math.floor(Number(rawAction.n) || 1)));
    else if (rawAction.count != null) cmd.n = Math.max(1, Math.min(5, Math.floor(Number(rawAction.count) || 1)));
  }

  if (mappedType === 'cancelProduce') {
    const bId = rawAction.buildingId ?? rawAction.id ?? null;
    if (bId != null) cmd.buildingId = Number(bId);
    delete cmd.index;
    let item = String(rawAction.item || '').trim();
    if (!item && cmd.buildingId != null) {
      const b = world.entities.get(cmd.buildingId);
      if (b && b.side === side && b.queue?.length) {
        const hasIdx = rawAction.index !== undefined && rawAction.index !== null;
        const idx = hasIdx ? Math.floor(Number(rawAction.index)) : (b.queue.length - 1);
        if (!Number.isInteger(idx) || idx < 0 || idx >= b.queue.length) {
          return { error: `cancelProduce index ${rawAction.index} out of range (queue length ${b.queue.length})` };
        }
        item = b.queue[idx];
      }
    }
    if (!item) return { error: 'cancelProduce requires "item" or a "buildingId" with active queue' };
    cmd.item = item;
  }

  if (mappedType === 'sell' || mappedType === 'repairBuilding' || mappedType === 'togglePower') {
    if (cmd.id == null && rawAction.buildingId != null) cmd.id = Number(rawAction.buildingId);
    if (cmd.ids != null && !Array.isArray(cmd.ids)) {
      return { error: `${mappedType} "ids" must be an array` };
    }
    const hasIds = Array.isArray(cmd.ids) && cmd.ids.length > 0;
    if (!hasIds && !Number.isInteger(Number(cmd.id))) {
      return { error: `${mappedType} requires integer "id" (or "buildingId")` };
    }
    if (cmd.id != null) cmd.id = Number(cmd.id);
  }

  if (mappedType === 'pickChoice') {
    const rawChoice = rawAction.choiceId ?? rawAction.id ?? rawAction.option ?? rawAction.optionId ?? rawAction.reward ?? rawAction.rewardId ?? rawAction.choice ?? '';
    let choiceId = String(rawChoice).trim();
    const pendingOpts = world.rewardsBySide?.[side]?.pendingChoice?.options || [];
    if (pendingOpts.length && /^[0-9]+$/.test(choiceId)) {
      const idx = Number(choiceId);
      if (pendingOpts[idx]?.id) choiceId = pendingOpts[idx].id;
    }
    cmd.id = choiceId;
    if (!cmd.id) return { error: 'pickChoice requires "choiceId" (or "id"/"option"/"reward")' };
  }

  if (mappedType === 'toggleLoop') {
    const rawList = Array.isArray(rawAction.ids) ? rawAction.ids
      : (rawAction.id != null ? [rawAction.id] : (rawAction.buildingId != null ? [rawAction.buildingId] : null));
    if (rawList) {
      cmd.ids = rawList.map(Number).filter(id => {
        const e = world.entities.get(id);
        return !!(e && !e.dead && e.kind === 'building' && e.side === side && BUILDINGS[e.type]?.produces?.length && !isCommandHub(e));
      });
    } else {
      cmd.ids = world.buildingsOf(side)
        .filter(b => BUILDINGS[b.type]?.produces?.length && !isCommandHub(b))
        .map(b => b.id);
    }
    if (!cmd.ids.length) return { error: 'toggleLoop requires at least one own barracks/factory/helipad building' };
  }

  if (mappedType === 'evacuate' || mappedType === 'turretFocus') {
    const rawList = Array.isArray(rawAction.ids) ? rawAction.ids
      : (rawAction.id != null ? [rawAction.id] : (rawAction.buildingId != null ? [rawAction.buildingId] : []));
    const ids = rawList.map(Number).filter(id => {
      const e = world.entities.get(id);
      if (!e || e.dead || e.side !== side) return false;
      return mappedType === 'turretFocus' ? e.kind === 'building' : true;
    });
    if (!ids.length) {
      return { error: `${mappedType} requires valid own ${mappedType === 'turretFocus' ? 'turret building' : 'bunker/transport'} "id" or "ids"` };
    }
    cmd.ids = ids;
  }

  if (mappedType === 'rally') {
    if (cmd.id == null && rawAction.buildingId != null) cmd.id = Number(rawAction.buildingId);
    if (cmd.id == null) {
      const prodB = world.buildingsOf(side).find(b => BUILDINGS[b.type]?.produces?.length && !isCommandHub(b));
      if (prodB) cmd.id = prodB.id;
    }
    if (!Number.isInteger(Number(cmd.id))) {
      return { error: 'rally requires integer "id" (or "buildingId") of a barracks/factory and numeric x, y' };
    }
    cmd.id = Number(cmd.id);
    if (rawAction.attackMove === undefined && !cmd.clear) cmd.attackMove = true;
  }

  if (mappedType === 'build') {
    cmd.tx = Math.floor(Number(rawTx));
    cmd.ty = Math.floor(Number(rawTy));
  }

  if (mappedType === 'power') {
    cmd.power = String(rawAction.power || rawAction.id || '').trim().toLowerCase();
    if (!cmd.power) return { error: 'power requires "power" ID' };
    cmd.x = Number(rawAction.x);
    cmd.y = Number(rawAction.y);
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return { error: 'power requires numeric x, y' };
  }

  if (mappedType === 'superstrike') {
    cmd.x = Number(rawAction.x);
    cmd.y = Number(rawAction.y);
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return { error: 'superstrike requires numeric x, y' };
  }

  if (UNIT_IDS_COMMANDS.has(mappedType)) {
    const defaultSel = mappedType === 'harvest' || mappedType === 'returnOre'
      ? 'harvesters'
      : mappedType === 'capture'
        ? 'engineers'
        : (mappedType === 'retreatRepair' ? 'all' : 'combat');
    const source = rawAction.ids !== undefined
      ? rawAction.ids
      : (rawAction.id != null
        ? [Number(rawAction.id)]
        : (rawAction.selector !== undefined ? rawAction.selector : defaultSel));
    const ids = resolveAgentUnitIds(world, side, source, {
      fraction: rawAction.fraction != null ? Number(rawAction.fraction) : 1,
      limit: rawAction.limit != null ? Number(rawAction.limit) : null,
    });
    if (!ids.length) {
      return { error: `No living units matched selector "${Array.isArray(source) ? source.join(',') : source}"` };
    }
    cmd.ids = ids;
  }

  if (['move', 'attackmove', 'reverse', 'patrol', 'forceFire', 'harvest', 'unloadAt', 'rally'].includes(mappedType)) {
    if (rawAction.x != null) cmd.x = Number(rawAction.x);
    if (rawAction.y != null) cmd.y = Number(rawAction.y);
    if (mappedType !== 'rally' || !cmd.clear) {
      if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) {
        return { error: `${mappedType} requires numeric x, y coordinates` };
      }
    }
    // Anti-stutter: do not reset A* paths or drop target locks for units already marching smoothly toward the same area
    if ((mappedType === 'move' || mappedType === 'attackmove') && !rawAction.force && Array.isArray(cmd.ids) && cmd.ids.length) {
      const needOrder = cmd.ids.filter(id => {
        const u = world.entities.get(id);
        if (!u || u.dead) return false;
        const sameOrder = u.order?.type === mappedType
          && Number.isFinite(u.order.x) && Number.isFinite(u.order.y)
          && Math.hypot(u.order.x - cmd.x, u.order.y - cmd.y) <= 4.5;
        const activeMotion = (u.path?.length > 0) || (u.targetId != null);
        return !(sameOrder && activeMotion);
      });
      if (needOrder.length === 0) {
        return { noop: true, cmd };
      }
      cmd.ids = needOrder;
    }
  }

  if (mappedType === 'repairAll') {
    cmd.forceOn = rawAction.forceOn !== false;
  }

  if (mappedType === 'placeNearBase') {
    if (['auto', 'front', 'back', 'ore', 'spread'].includes(rawAction.zone)) {
      cmd.zone = rawAction.zone;
    }
  }

  if (['attack', 'capture', 'hijack', 'fieldRepair', 'garrison', 'embark', 'escort', 'turretFocus'].includes(mappedType)) {
    cmd.targetId = Number(rawAction.targetId ?? rawAction.target);
    if (!Number.isInteger(cmd.targetId)) return { error: `${mappedType} requires integer targetId` };
    // Graceful fallback: if attack target just died right before command arrived, attack-move to its last position!
    if (mappedType === 'attack') {
      const target = world.entities.get(cmd.targetId);
      if (!target || target.dead) {
        const rawDeadPos = world._deadPos?.get(cmd.targetId);
        const deadPosVisible = rawDeadPos && Number.isFinite(rawDeadPos.x) && Number.isFinite(rawDeadPos.y)
          && (world.noFog || getObserverVisionGrid(world, side)[world.idx(Math.floor(rawDeadPos.x), Math.floor(rawDeadPos.y))] >= 2);
        const deadPos = deadPosVisible ? rawDeadPos : null;
        const fx = Number.isFinite(Number(rawAction.x)) ? Number(rawAction.x) : deadPos?.x;
        const fy = Number.isFinite(Number(rawAction.y)) ? Number(rawAction.y) : deadPos?.y;
        if (Number.isFinite(fx) && Number.isFinite(fy)) {
          return { cmd: { type: 'attackmove', ids: cmd.ids, x: fx, y: fy } };
        }
      }
    }
  }

  return { cmd };
}

export function formatActionBrief(cmd, lang = 'en') {
  if (!cmd) return '';
  const zh = lang === 'zh';
  const itemName = id => (zh ? (UNITS[id]?.name || BUILDINGS[id]?.name || UPGRADES[id]?.name || id) : id);
  const powerName = id => (zh ? (POWERS[id]?.name || id) : id);
  switch (cmd.type) {
    case 'produce': return zh
      ? `建造/训练 ${itemName(cmd.item)}${cmd.n > 1 ? ` ×${cmd.n}` : ''}`
      : `produce ${cmd.item}${cmd.n > 1 ? ` ×${cmd.n}` : ''}`;
    case 'placeNearBase': return zh ? '在基地旁部署建筑' : 'place building near base';
    case 'build': return zh ? `部署建筑 (${cmd.tx},${cmd.ty})` : `place building (${cmd.tx},${cmd.ty})`;
    case 'attackmove': return zh
      ? `攻击移动 ${cmd.ids?.length || 0} 单位 → (${Math.round(cmd.x)},${Math.round(cmd.y)})`
      : `attack-move ${cmd.ids?.length || 0}u → (${Math.round(cmd.x)},${Math.round(cmd.y)})`;
    case 'move': return zh
      ? `移动 ${cmd.ids?.length || 0} 单位 → (${Math.round(cmd.x)},${Math.round(cmd.y)})`
      : `move ${cmd.ids?.length || 0}u → (${Math.round(cmd.x)},${Math.round(cmd.y)})`;
    case 'attack': return zh ? `集火目标 #${cmd.targetId}（${cmd.ids?.length || 0} 单位）` : `focus-fire ${cmd.ids?.length || 0}u → #${cmd.targetId}`;
    case 'power': return zh
      ? `释放支援技「${powerName(cmd.power)}」@(${Math.round(cmd.x)},${Math.round(cmd.y)})`
      : `power:${cmd.power} @(${Math.round(cmd.x)},${Math.round(cmd.y)})`;
    case 'superstrike': return zh
      ? `发射超武打击 @(${Math.round(cmd.x)},${Math.round(cmd.y)})`
      : `SUPERSTRIKE @(${Math.round(cmd.x)},${Math.round(cmd.y)})`;
    case 'unitSkill': return zh
      ? `释放旗舰/英雄大招（${cmd.ids?.length || 1} 单位）`
      : `HERO ULT (${cmd.ids?.length || 1}u)`;
    case 'doctrineProtocol': return zh
      ? '启动子阵营王牌协议'
      : 'DOCTRINE PROTOCOL';
    case 'surge': return zh
      ? '🔥 激活战术狂热爆发'
      : '🔥 TACTICAL SURGE!';
    case 'pickChoice': return zh
      ? `✦ 选取战区抉择（${cmd.id}）`
      : `✦ PICK CHOICE (${cmd.id})`;
    case 'retreatRepair': return zh ? `残血撤退维修（${cmd.ids?.length || 0} 单位）` : `retreat ${cmd.ids?.length || 0}u for repair`;
    case 'capture': return zh ? `工程师占领 #${cmd.targetId}` : `capture #${cmd.targetId}`;
    case 'deploy': return zh ? `展开部署（${cmd.ids?.length || 0} 单位）` : `deploy ${cmd.ids?.length || 0}u`;
    case 'repairAll': return zh ? '全基地建筑抢修' : 'repair all buildings';
    case 'sell': return zh ? `变卖建筑 #${cmd.id}` : `sell #${cmd.id}`;
    case 'toggleLoop': return zh
      ? `切换循环量产（${cmd.ids?.length || 1} 建筑）`
      : `toggle loop (${cmd.ids?.length || 1} bld)`;
    case 'shedPower': return zh ? '自动断电保供' : 'shed power';
    case 'setAutoMacro': return zh ? `自动后勤=${cmd.enabled ? '开' : '关'}` : `autoMacro=${cmd.enabled ? 'ON' : 'OFF'}`;
    case 'resign': return zh ? '认输撤退' : 'resign';
    default: return cmd.type;
  }
}

// Executes a batch of agent actions on `world` for `side` and returns executed canonical commands + per-action status.
export function executeAgentActions(world, side, actions = []) {
  if (!world || !world.sides?.[side]) {
    throw new Error(`Invalid side "${side}"`);
  }
  const list = Array.isArray(actions) ? actions.slice(0, 32) : [actions];
  const results = [];
  const appliedCommands = [];

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const norm = normalizeAgentAction(world, side, raw);
    if (norm.error) {
      results.push({ index: i, type: raw?.type || 'unknown', ok: false, reason: norm.error });
      continue;
    }
    if (norm.noop) {
      results.push({ index: i, type: norm.cmd.type, ok: true, unchanged: true, brief: formatActionBrief(norm.cmd) });
      continue;
    }
    let execCmd = norm.cmd;
    let res = world.issueCommand(side, execCmd);
    // Graceful fallback: if retreatRepair rejected healthy units, reverse-retreat them toward own base!
    if (res === false && execCmd.type === 'retreatRepair' && execCmd.ids?.length) {
      const ownB = world.buildingsOf(side).find(b => isCommandHub(b)) || world.buildingsOf(side)[0];
      if (ownB) {
        execCmd = { type: 'reverse', ids: execCmd.ids, x: ownB.x, y: ownB.y };
        res = world.issueCommand(side, execCmd);
      }
    }
    const ok = res !== false;
    if (ok) {
      appliedCommands.push(execCmd);
      results.push({ index: i, type: execCmd.type, ok: true, brief: formatActionBrief(execCmd) });
    } else {
      let reason = 'Command rejected by simulation state';
      if (norm.cmd.type === 'produce') {
        const chk = world.canProduce(side, norm.cmd.item);
        if (!chk.ok) reason = chk.missing ? `${chk.reason} (${chk.missing})` : chk.reason;
      } else if (norm.cmd.type === 'placeNearBase' || norm.cmd.type === 'build') {
        reason = world.sides[side].placing ? 'Invalid build location' : 'No pending building ready to place';
      } else if (norm.cmd.type === 'power') {
        const chk = canCastPower(world, side, norm.cmd.power);
        if (!chk.ok) reason = chk.cd ? `${chk.reason} (${round1(chk.cd / TICK_RATE)}s)` : chk.reason;
      } else if (norm.cmd.type === 'sell') {
        const b = world.entities.get(norm.cmd.id);
        reason = !b || b.dead ? 'Building not found or already destroyed' : (b.side !== side ? 'Building is not owned by your side' : 'Neutral landmarks cannot be sold');
      } else if (norm.cmd.type === 'pickChoice') {
        const pc = world.rewardsBySide?.[side]?.pendingChoice;
        if (!pc) reason = 'No pending tactical choice available';
        else reason = `Invalid choiceId "${norm.cmd.id}" — valid options: ${(pc.options || []).map(o => o.id).join(', ')}`;
      } else if (norm.cmd.type === 'surge') {
        const rw = world.rewardsBySide?.[side];
        reason = (rw?.surgeActiveUntil || 0) > world.tickCount
          ? 'Tactical Surge is already active'
          : `Tactical Surge not full yet (${Math.round(rw?.surge || 0)}%)`;
      } else if (norm.cmd.type === 'superstrike') {
        const owned = !!world.upgrades?.[side]?.owned?.has('super');
        const cd = world.superCd?.[side] || 0;
        reason = !owned ? 'Superweapon building not yet constructed' : (cd > 0 ? `Superweapon recharging (${round1(cd / TICK_RATE)}s)` : 'Superweapons disabled');
      } else if (norm.cmd.type === 'doctrineProtocol') {
        const docSt = getDoctrineProtocol(world, side);
        reason = !docSt?.spec ? 'No sub-faction doctrine selected' : `Doctrine protocol on cooldown (${round1((docSt.cdTicks || 0) / TICK_RATE)}s)`;
      }
      results.push({ index: i, type: norm.cmd.type, ok: false, reason });
    }
  }

  return {
    ok: results.some(r => r.ok) || list.length === 0,
    appliedCount: appliedCommands.length,
    appliedCommands,
    results,
    summary: results.filter(r => r.ok).map(r => r.brief).join('; '),
  };
}
