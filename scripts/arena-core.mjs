// Red Alert Agent Arena Core — Authoritative Deterministic Match Manager, Demo API Bot & MCP Dispatcher
// Zero external dependencies. Runs identically inside HTTP/WS server (`agent-server.mjs`)
// or standalone headless stdio MCP server (`mcp-server.mjs`).

import crypto from 'node:crypto';
import { GAME_MODES, MAP_TYPES, TICK_RATE, ECON, UNITS, resolveModeKey } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { sanitizeMutators } from '../src/sim/mutators.js';
import { factionDoctrines, SUB_FACTIONS } from '../src/sim/doctrines.js';
import { OBJECTIVE_REWARDS } from '../src/sim/battleObjectives.js';
import { createBroadcastCasterState, evaluateBroadcastBeats } from '../src/sim/broadcastCaster.js';
import { PAINTS } from '../src/sim/roster.js';
import { createViewerMemoryStore } from '../src/sim/viewerMemory.js';
import {
  createRoomAudienceState,
  tickRoomAudience,
  handleAudienceEvent,
  settleRoomAudienceOnMatchEnd,
  serializeAudienceState,
  emitAnchorLine,
  buildBroadcastBrief,
} from './arena-audience.mjs';
import {
  createBroadcastDirectorState,
  tickBroadcastDirector,
  waitForDirectorBeat,
  flushDirectorWaiters,
  formatHighlightChapters,
} from './arena-director.mjs';
import { createLeaderboardStore } from './arena-leaderboard-store.mjs';
import {
  getAgentCatalog,
  observeWorldForSide,
  executeAgentActions,
  formatActionBrief,
} from '../src/sim/agentProtocol.js';

const PAINT_KEYS = Object.keys(PAINTS);

function makeCode(existing) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 64; i++) {
    let code = '';
    for (let k = 0; k < 4; k++) code += chars[crypto.randomInt(chars.length)];
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function makeToken() {
  return crypto.randomBytes(10).toString('hex');
}

export function buildArenaPresetSeats(preset = 'agent_vs_agent', difficulty = 'normal') {
  const diff = ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal';
  if (preset === 'human_vs_agent') {
    return [
      { controller: 'human', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Human Commander' },
      { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Waiting for Agent…' },
    ];
  }
  if (preset === 'agent_vs_ai') {
    return [
      { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Waiting for Agent…' },
      { controller: 'ai', role: 'ai', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: `Built-in AI (${diff})` },
    ];
  }
  if (preset === 'coop_2v2') {
    return [
      { controller: 'human', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Human Commander' },
      { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[5], difficulty: diff, spawn: 0, agentName: 'Ally Agent…' },
      { controller: 'ai', role: 'ai', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: `Red AI #1 (${diff})` },
      { controller: 'ai', role: 'ai', faction: 'enemy', team: 2, color: PAINT_KEYS[7], difficulty: diff, spawn: 0, agentName: `Red AI #2 (${diff})` },
    ];
  }
  if (preset === 'ffa_4p') {
    return [
      { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Blue Agent…' },
      { controller: 'agent', role: 'human', faction: 'enemy',  team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
      { controller: 'agent', role: 'human', faction: 'player', team: 3, color: PAINT_KEYS[2], difficulty: diff, spawn: 0, agentName: 'Gold Agent…' },
      { controller: 'agent', role: 'human', faction: 'enemy',  team: 4, color: PAINT_KEYS[3], difficulty: diff, spawn: 0, agentName: 'Jade Agent…' },
    ];
  }
  if (preset === 'human_ffa_4p') {
    return [
      { controller: 'human', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Human Commander' },
      { controller: 'agent', role: 'human', faction: 'enemy',  team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
      { controller: 'agent', role: 'human', faction: 'player', team: 3, color: PAINT_KEYS[2], difficulty: diff, spawn: 0, agentName: 'Gold Agent…' },
      { controller: 'agent', role: 'human', faction: 'enemy',  team: 4, color: PAINT_KEYS[3], difficulty: diff, spawn: 0, agentName: 'Jade Agent…' },
    ];
  }
  // Default: 'agent_vs_agent'
  return [
    { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Blue Agent…' },
    { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
  ];
}

// Pure Fog-of-War Demo API Agent Policy: decides using ONLY `observeWorldForSide()` output.
export function decideDemoBotActions(obs, mem = {}) {
  const actions = [];
  const reasons = [];
  const w = obs.mapSize?.w || 96;
  const h = obs.mapSize?.h || 96;
  const base = obs.myBaseCenter || { x: 16, y: 80 };
  const isAllied = obs.rawFaction !== 'enemy';
  const econ = obs.economy || {};
  const bCounts = {};
  let yardBusy = false;
  let barracksBusy = false;
  let factoryBusy = false;
  let damagedBuildings = 0;

  for (const b of obs.myBuildings || []) {
    bCounts[b.type] = (bCounts[b.type] || 0) + 1;
    if (b.hp < b.maxHp * 0.85 && !b.repairing) damagedBuildings++;
    if (b.type === 'yard' && b.queue?.length) yardBusy = true;
    if (b.type === 'barracks' && b.queue?.length >= 2) barracksBusy = true;
    if (b.type === 'factory' && b.queue?.length >= 2) factoryBusy = true;
  }

  // Trigger Tactical Surge & 10/25-kill Tactical Choices when available!
  if (obs.rewards?.surgeReady) {
    actions.push({ type: 'surge' });
    reasons.push('Activating Tactical Surge Overdrive!');
  }
  if (obs.rewards?.pendingChoice?.options?.length) {
    const opts = obs.rewards.pendingChoice.options;
    const yard = (obs.myBuildings || []).find(b => b.type === 'yard');
    const yardLow = yard && yard.hp < yard.maxHp * 0.75;
    const prefOrder = yardLow
      ? ['fortress_drop', 'surge_ammo', 'drop_elite', 'spec_ops_drop', 'tech_rush']
      : ['spec_ops_drop', 'drop_elite', 'surge_ammo', 'fortress_drop', 'tech_rush'];
    const opt = prefOrder.map(id => opts.find(o => o.id === id)).find(Boolean) || opts[0];
    actions.push({ type: 'pickChoice', id: opt.id });
    reasons.push(`Claiming reinforcement: ${opt.name}`);
  }

  // 1. Place any completed building right away
  if (obs.pendingPlacement) {
    actions.push({ type: 'placeNearBase', zone: 'auto' });
    reasons.push(`Deploying ready ${obs.pendingPlacement}`);
  }

  // 2. Repair damaged structures
  if (damagedBuildings > 0 && econ.credits >= 250) {
    actions.push({ type: 'repairAll' });
    reasons.push(`Repairing ${damagedBuildings} damaged structure(s)`);
  }

  const canBuild = id => (obs.capabilities?.buildableBuildings || []).some(b => b.id === id);
  const canTrain = id => (obs.capabilities?.buildableUnits || []).some(u => u.id === id);
  const canUpgrade = id => (obs.capabilities?.buildableUpgrades || []).some(u => u.id === id);
  const radarBusy = (obs.myBuildings || []).some(b => b.type === 'radar' && b.queue?.length);
  const visEnemyAir = (obs.visibleEnemies?.units || []).filter(u => UNITS[u.type]?.fly);
  const myHunters = (obs.myUnits || []).filter(u => u.type === 'hunter').length;

  // 3. Macro build order (respects credits, prereqs, and power grid)
  if (!obs.pendingPlacement && !yardBusy) {
    const needPower = econ.lowPower || (econ.powerSupply - econ.powerDemand <= 10);
    if (needPower && canBuild('npower') && (bCounts.radar || 0) > 0) {
      actions.push({ type: 'produce', item: 'npower' });
      reasons.push('Low power reserve — building Nuclear Reactor');
    } else if (needPower && canBuild('power')) {
      actions.push({ type: 'produce', item: 'power' });
      reasons.push(`Power tight (${econ.powerDemand}/${econ.powerSupply}) — queueing Power Plant`);
    } else if ((bCounts.refinery || 0) < 1 && canBuild('refinery')) {
      actions.push({ type: 'produce', item: 'refinery' });
      reasons.push('Opening Refinery for ore income');
    } else if ((bCounts.barracks || 0) < 1 && canBuild('barracks')) {
      actions.push({ type: 'produce', item: 'barracks' });
      reasons.push('Constructing Barracks for infantry screening');
    } else if ((bCounts.factory || 0) < 1 && canBuild('factory')) {
      actions.push({ type: 'produce', item: 'factory' });
      reasons.push('Constructing War Factory for armor backbone');
    } else if ((bCounts.refinery || 0) < 2 && obs.timeSec >= 45 && econ.credits >= 1500 && canBuild('refinery')) {
      actions.push({ type: 'produce', item: 'refinery' });
      reasons.push('Expanding economy with 2nd Refinery');
    } else if ((bCounts.radar || 0) < 1 && obs.timeSec >= 60 && canBuild('radar')) {
      actions.push({ type: 'produce', item: 'radar' });
      reasons.push('Unlocking Tech Center / Radar for T2 armor');
    } else {
      const defType = isAllied ? 'laser' : 'tesla';
      const defCount = bCounts[defType] || 0;
      if (visEnemyAir.length > 0 && (bCounts.sam || 0) < 2 && econ.credits >= 800 && canBuild('sam')) {
        actions.push({ type: 'produce', item: 'sam' });
        reasons.push('Enemy air threat spotted — deploying SAM site');
      } else if (defCount < 2 && obs.timeSec >= 70 && econ.credits >= 1100 && canBuild(defType)) {
        actions.push({ type: 'produce', item: defType });
        reasons.push(`Fortifying base perimeter with ${defType}`);
      } else if ((bCounts.npower || 0) < 1 && (bCounts.radar || 0) >= 1 && obs.timeSec >= 95 && econ.credits >= 1400 && canBuild('npower')) {
        actions.push({ type: 'produce', item: 'npower' });
        reasons.push('Constructing Nuclear Reactor to unlock T3 flagships & superweapon');
      } else if ((bCounts.repair || 0) < 1 && (bCounts.factory || 0) >= 1 && obs.timeSec >= 100 && econ.credits >= 1200 && canBuild('repair')) {
        actions.push({ type: 'produce', item: 'repair' });
        reasons.push('Building Repair Bay to sustain heavy armor');
      } else if ((bCounts.factory || 0) < 2 && obs.timeSec >= 110 && econ.credits >= 2200 && canBuild('factory')) {
        actions.push({ type: 'produce', item: 'factory' });
        reasons.push('Adding 2nd War Factory for dual-line armor surge');
      }
    }
  }

  // 3.5 Tech Research & Superweapon Unlock (reads buildableUpgrades — fixes P0-B Demo Bot tech blindness!)
  if (!radarBusy && (bCounts.radar || 0) >= 1) {
    const techOrder = obs.timeSec >= 140 && econ.credits >= 3200
      ? ['super', 'ap', 'composite', isAllied ? 'lens' : 'overload', 'mining']
      : ['ap', 'mining', 'composite', isAllied ? 'lens' : 'overload', 'super'];
    const techPick = techOrder.find(id => canUpgrade(id));
    if (techPick && econ.credits >= (techPick === 'super' ? 3200 : 1200)) {
      actions.push({ type: 'produce', item: techPick });
      reasons.push(techPick === 'super' ? 'Unlocking faction Superweapon!' : `Researching ${techPick} tech upgrade`);
    }
  }

  // 4. Economy harvester safeguard, AA response & continuous mixed-arms production
  const harvCount = econ.harvesters || 0;
  const targetHarv = Math.min(3, Math.max(1, (bCounts.refinery || 0) + 1));
  if (!factoryBusy && harvCount < targetHarv && canTrain('harvester')) {
    actions.push({ type: 'produce', item: 'harvester', n: 1 });
    reasons.push(`Training Harvester (${harvCount}/${targetHarv})`);
  } else if (!factoryBusy && visEnemyAir.length > 0 && myHunters < Math.min(4, visEnemyAir.length + 1) && canTrain('hunter')) {
    actions.push({ type: 'produce', item: 'hunter', n: 1 });
    reasons.push('Enemy air detected — training Hunter AA');
  } else if (!factoryBusy) {
    const heavyPool = (isAllied
      ? ['titan', 'prism', 'gunship', 'reaper', 'cheetah']
      : ['apoc', 'kirov', 'carrier', 'tyrant']).filter(id => canTrain(id));
    if (heavyPool.length) {
      const idx = (mem.heavyIdx || 0) % heavyPool.length;
      mem.heavyIdx = idx + 1;
      const pick = heavyPool[idx];
      const n = (pick === 'cheetah' || pick === 'tyrant') && econ.credits >= 1800 ? 2 : 1;
      actions.push({ type: 'produce', item: pick, n });
      reasons.push(`Producing ${n}× ${pick}`);
    }
  }

  // Strategic Neutral Landmarks: train 1 Engineer early to capture Oil Derricks / Tech Uplinks / Hospitals!
  const neutralCapturable = (obs.landmarks || [])
    .filter(l => l.owner === 'neutral' && l.capturable && ['derrick', 'uplink', 'hospital', 'outpost'].includes(l.type))
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const myEngineers = (obs.myUnits || []).filter(u => u.type === 'engineer');
  if (neutralCapturable.length && myEngineers.length) {
    const idleEng = myEngineers.find(e => e.idle);
    if (idleEng) {
      const lm = neutralCapturable[0];
      actions.push({ type: 'capture', ids: [idleEng.id], targetId: lm.id });
      reasons.push(`Sending Engineer to capture ${lm.type} @(${Math.round(lm.x)},${Math.round(lm.y)})`);
    }
  } else if (neutralCapturable.length && !myEngineers.length && !barracksBusy && (bCounts.barracks || 0) >= 1 && econ.credits >= 500 && canTrain('engineer') && (obs.tick - (mem.lastEngTick || -999)) >= 300) {
    mem.lastEngTick = obs.tick;
    actions.push({ type: 'produce', item: 'engineer', n: 1 });
    reasons.push(`Training Engineer for ${neutralCapturable[0].type} capture`);
  }

  if (!barracksBusy && (obs.myArmySummary?.totalCombat || 0) < 22) {
    const heroId = isAllied ? 'vanguard' : 'volkov';
    const hasHero = (obs.myUnits || []).some(u => u.type === heroId);
    if (!hasHero && econ.credits >= 1800 && canTrain(heroId)) {
      actions.push({ type: 'produce', item: heroId, n: 1 });
      reasons.push(`Deploying faction Hero ${heroId.toUpperCase()}`);
    } else {
      const infPick = (obs.tick % 90 < 45 && canTrain('rocket'))
        ? 'rocket'
        : (canTrain('rifle') ? 'rifle' : null);
      if (infPick && econ.credits >= 400) {
        actions.push({ type: 'produce', item: infPick, n: 2 });
        reasons.push(`Training 2× ${infPick}`);
      }
    }
  }

  // 5. Tactical combat, defense, scouting & commander powers
  const visBuildings = (obs.visibleEnemies?.buildings || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const visUnits = (obs.visibleEnemies?.units || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const combatCount = obs.myArmySummary?.totalCombat || 0;
  const idleCount = obs.myArmySummary?.idleCombat || 0;

  // Remember spotted enemy base position across ticks (fair memory of previously seen intel)
  if (visBuildings.length) {
    mem.lastEnemyBase = { x: visBuildings[0].x, y: visBuildings[0].y };
  } else if (mem.lastEnemyBase) {
    const arrivedEmpty = (obs.myUnits || []).some(
      u => !u.harvester && Math.hypot(u.x - mem.lastEnemyBase.x, u.y - mem.lastEnemyBase.y) <= 10,
    );
    if (arrivedEmpty) {
      mem.lastEnemyBase = null;
      mem.cornerIdx = ((mem.cornerIdx || 0) + 1) % 3;
    }
  }
  const mirrorEnemy = {
    x: Math.max(8, Math.min(w - 8, w - base.x)),
    y: Math.max(8, Math.min(h - 8, h - base.y)),
  };
  const rivalCorners = [
    mirrorEnemy,
    { x: mirrorEnemy.x, y: Math.max(8, Math.min(h - 8, base.y)) },
    { x: Math.max(8, Math.min(w - 8, base.x)), y: mirrorEnemy.y },
  ];
  const isMultiEnemy = (obs.enemies?.length || 0) >= 2;
  const defaultCorner = isMultiEnemy
    ? rivalCorners[(mem.cornerIdx || 0) % rivalCorners.length]
    : mirrorEnemy;
  const attackTarget = mem.lastEnemyBase || defaultCorner;

  // Unleash ready Hero / Flagship [W] Ultimates when hostiles are in range!
  const allFoes = [...visUnits, ...visBuildings];
  if (allFoes.length) {
    for (const u of obs.myUnits || []) {
      if (!u.skillReady) continue;
      const nearFoe = allFoes
        .slice()
        .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
      const maxR = (u.type === 'titan' || u.type === 'carrier' || u.type === 'gunship') ? 10.0 : (u.type === 'kirov' ? 6.5 : 5.2);
      if (nearFoe && Math.hypot(nearFoe.x - u.x, nearFoe.y - u.y) <= maxR) {
        actions.push({ type: 'unitSkill', ids: [u.id], x: nearFoe.x, y: nearFoe.y });
        reasons.push(`Unleashing ${u.type.toUpperCase()} ultimate!`);
        break;
      }
    }
  }

  // Dodge incoming enemy superweapons via immediate scatter!
  const excludedIds = new Set();
  const dangerStrikes = (obs.incomingStrikes || []).filter(st => st.hostile);
  if (dangerStrikes.length) {
    const threatenedIds = (obs.myUnits || [])
      .filter(u => dangerStrikes.some(st => Math.hypot(u.x - st.x, u.y - st.y) <= (st.radius || 4.5) + 2))
      .map(u => u.id);
    if (threatenedIds.length) {
      for (const id of threatenedIds) excludedIds.add(id);
      actions.push({ type: 'scatter', ids: threatenedIds });
      reasons.push(`Scattering ${threatenedIds.length} units away from incoming superweapon!`);
    }
  }

  // Preserve critically damaged VIP Heroes & Flagships (< 35% HP) via tactical retreatRepair, keeping them excluded across ticks!
  const vipTypes = new Set(['titan', 'apoc', 'gunship', 'vanguard', 'volkov', 'prism', 'kirov', 'carrier']);
  const lowVips = (obs.myUnits || []).filter(u => vipTypes.has(u.type) && u.hp > 0 && u.hp < u.maxHp * 0.35);
  for (const u of lowVips) excludedIds.add(u.id);
  if (lowVips.length && (obs.tick - (mem.lastRetreatTick || -999)) >= 75) {
    mem.lastRetreatTick = obs.tick;
    actions.push({ type: 'retreatRepair', ids: lowVips.map(u => u.id) });
    reasons.push(`Pulling back damaged ${lowVips[0].type} (${Math.round(lowVips[0].hp / lowVips[0].maxHp * 100)}% HP) for repair`);
  }
  const activeCombatIds = excludedIds.size
    ? (obs.myUnits || []).filter(u => !u.harvester && u.type !== 'engineer' && !excludedIds.has(u.id)).map(u => u.id)
    : 'combat';
  const hasActiveCombat = activeCombatIds === 'combat' || activeCombatIds.length > 0;

  // Contest active Midfield Drop-Zone Objective if we have a strike group
  if (hasActiveCombat && obs.activeObjective && combatCount >= 3 && (obs.tick - (mem.lastObjTick || 0)) >= 90) {
    mem.lastObjTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: obs.activeObjective.x, y: obs.activeObjective.y });
    reasons.push(`Contesting Drop Zone (${obs.activeObjective.reward}) @(${Math.round(obs.activeObjective.x)},${Math.round(obs.activeObjective.y)})`);
  } else if (hasActiveCombat && !obs.activeObjective && Number.isFinite(obs.nextObjectiveInSec) && obs.nextObjectiveInSec <= 12 && combatCount >= 3 && (obs.tick - (mem.lastPreObjTick || -999)) >= 180) {
    mem.lastPreObjTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: w * 0.5, y: h * 0.5 });
    reasons.push(`Staging forces midfield for Drop Zone (${Math.ceil(obs.nextObjectiveInSec)}s)`);
  }

  // Grab nearby landed tactical supply crates with idle skirmishers
  const nearCrate = (obs.crates || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
  if (nearCrate && idleCount >= 1 && (obs.tick - (mem.lastCrateTick || 0)) >= 90) {
    mem.lastCrateTick = obs.tick;
    actions.push({ type: 'attackmove', ids: 'idle', limit: 2, x: nearCrate.x, y: nearCrate.y });
    reasons.push(`Racing for supply crate @(${Math.round(nearCrate.x)},${Math.round(nearCrate.y)})`);
  }

  // Scoop nearby salvageable battlefield wrecks for scrap upgrades & war funds
  const nearWreck = (obs.wrecks || [])
    .filter(wk => Math.hypot(wk.x - base.x, wk.y - base.y) <= 22)
    .sort((a, b) => b.value - a.value)[0];
  if (nearWreck && idleCount >= 1 && (obs.tick - (mem.lastWreckTick || 0)) >= 120) {
    mem.lastWreckTick = obs.tick;
    actions.push({ type: 'attackmove', ids: 'idle', limit: 1, x: nearWreck.x, y: nearWreck.y });
    reasons.push(`Salvaging ${nearWreck.unitType} wreck (+$${nearWreck.value})`);
  }

  // Defend base first if hostile spotted nearby
  const baseThreat = visUnits.find(e => Math.hypot(e.x - base.x, e.y - base.y) < 24);
  if (hasActiveCombat && baseThreat && combatCount > 0) {
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: baseThreat.x, y: baseThreat.y });
    reasons.push(`Intercepting enemy ${baseThreat.type} near base @(${Math.round(baseThreat.x)},${Math.round(baseThreat.y)})`);
  } else if (hasActiveCombat && obs.rift?.activeSite && combatCount >= 2 && (idleCount >= 2 || (obs.tick - (mem.lastPushTick || 0)) >= 120)) {
    mem.lastPushTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: obs.rift.activeSite.x, y: obs.rift.activeSite.y });
    reasons.push(`Contesting Star Rift @(${Math.round(obs.rift.activeSite.x)},${Math.round(obs.rift.activeSite.y)}) with ${combatCount} units`);
  } else if (hasActiveCombat && combatCount >= 5 && (idleCount >= 3 || (obs.tick - (mem.lastPushTick || 0)) >= 180)) {
    mem.lastPushTick = obs.tick;
    const highBountyFoe = visUnits.find(u => (u.bounty || 0) >= 400);
    const focus = highBountyFoe || visBuildings[0] || visUnits[0] || attackTarget;
    if (isMultiEnemy && !mem.lastEnemyBase && !visBuildings.length && !visUnits.length) {
      mem.cornerIdx = ((mem.cornerIdx || 0) + 1) % rivalCorners.length;
    }
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: focus.x, y: focus.y });
    reasons.push(highBountyFoe
      ? `Hunting $${highBountyFoe.bounty} bounty ${highBountyFoe.type} with ${combatCount} units`
      : `Launching ${combatCount}-unit assault on (${Math.round(focus.x)},${Math.round(focus.y)})`);
  } else if (idleCount >= 1 && !mem.lastEnemyBase && (obs.tick - (mem.lastScoutTick || 0)) >= 150) {
    mem.lastScoutTick = obs.tick;
    const waypoints = [
      { x: w * 0.5, y: h * 0.5 },
      mirrorEnemy,
      { x: mirrorEnemy.x, y: base.y },
      { x: base.x, y: mirrorEnemy.y },
    ];
    const wp = waypoints[(mem.scoutIdx = ((mem.scoutIdx || 0) + 1) % waypoints.length)];
    actions.push({ type: 'attackmove', ids: 'idle', limit: 2, x: wp.x, y: wp.y });
    reasons.push(`Scouting sector (${Math.round(wp.x)},${Math.round(wp.y)})`);
  }

  // Commander powers
  for (const p of obs.capabilities?.readyPowers || []) {
    if (!p.ready) continue;
    if (p.id === 'scan') {
      actions.push({ type: 'power', power: 'scan', x: attackTarget.x, y: attackTarget.y });
      reasons.push(`Satellite Scan over (${Math.round(attackTarget.x)},${Math.round(attackTarget.y)})`);
      break;
    }
    if (p.id === 'paradrop') {
      const dropX = (base.x + attackTarget.x) * 0.5;
      const dropY = (base.y + attackTarget.y) * 0.5;
      actions.push({ type: 'power', power: 'paradrop', x: dropX, y: dropY });
      reasons.push(`Paradrop reinforcements @(${Math.round(dropX)},${Math.round(dropY)})`);
      break;
    }
    if (p.id === 'ironcurtain' && allFoes.length) {
      const leadArmor = (obs.myUnits || []).find(u => !u.harvester && !u.fly && !UNITS[u.type]?.inf && u.hp < u.maxHp * 0.85)
        || (obs.myUnits || []).find(u => !u.harvester && !u.fly && !UNITS[u.type]?.inf);
      if (leadArmor) {
        actions.push({ type: 'power', power: 'ironcurtain', x: leadArmor.x, y: leadArmor.y });
        reasons.push(`Casting Iron Curtain on frontline ${leadArmor.type}!`);
        break;
      }
    }
    if ((p.id === 'airstrike' || p.id === 'barrage' || p.id === 'emp') && (visBuildings.length || visUnits.length)) {
      const t = visBuildings[0] || visUnits[0];
      actions.push({ type: 'power', power: p.id, x: t.x, y: t.y });
      reasons.push(`Casting ${p.id} on enemy ${t.type}`);
      break;
    }
  }

  // Sub-Faction Doctrine Field Protocol when engaged in combat
  if (obs.capabilities?.doctrineProtocol?.ready && allFoes.length && combatCount >= 3) {
    const dp = obs.capabilities.doctrineProtocol;
    const tgt = dp.id === 'thermobaric'
      ? (visUnits[0] || visBuildings[0])
      : ((obs.myUnits || []).find(u => !u.harvester && !u.fly) || base);
    actions.push({ type: 'doctrineProtocol', x: tgt.x, y: tgt.y });
    reasons.push(`Activating ${dp.name} protocol!`);
  }

  // Superweapon strike
  if (obs.capabilities?.superweapon?.ready) {
    actions.push({ type: 'superstrike', x: attackTarget.x, y: attackTarget.y });
    reasons.push(`Firing SUPERWEAPON at (${Math.round(attackTarget.x)},${Math.round(attackTarget.y)})`);
  }

  const thought = reasons.length
    ? reasons.slice(0, 3).join(' · ')
    : `Holding formation (${combatCount} combat, $${econ.credits}, ${econ.powerDemand}/${econ.powerSupply}⚡)`;
  const thoughtZh = reasons.length
    ? ''
    : `保持阵型待命（作战编队 ${combatCount} · 军费 $${econ.credits} · 电力 ${econ.powerDemand}/${econ.powerSupply}⚡）`;
  return { thought, thoughtZh, actions };
}

export function createArenaManager({ onBundle = null, onMatchUpdate = null, onAnchorVoice = null, ttsService = null, baseUrlProvider = null, viewerStore = null, onPersistViewers = null, onFlushViewers = null, leaderboardStore = null, onPersistLeaderboard = null, onFlushLeaderboard = null } = {}) {
  const matches = new Map();
  const activeViewerStore = viewerStore || createViewerMemoryStore();
  const activeLeaderboardStore = leaderboardStore || createLeaderboardStore();

  function getBaseUrl() {
    return baseUrlProvider ? baseUrlProvider() : 'http://127.0.0.1:8090';
  }

  function buildWatchUrls(match) {
    const base = getBaseUrl().replace(/\/$/, '');
    const humanSeat = match.seatMeta.find(s => s.controller === 'human');
    return {
      spectateUrl: `${base}/?arena=${match.id}&seat=spectator`,
      playUrl: humanSeat ? `${base}/?arena=${match.id}&seat=${humanSeat.side}` : null,
      apiUrl: `${base}/api/arena/matches/${match.id}`,
      mcpUrl: `${base}/mcp`,
    };
  }

  function serializeMatchSummary(match) {
    const w = match.match.world;
    return {
      id: match.id,
      title: match.title,
      preset: match.preset,
      status: match.status,
      createdAt: match.createdAt || 0,
      paused: match.paused,
      speed: match.speed,
      effectiveSpeed: match.effectiveSpeed ?? match.speed,
      stepMode: match.stepMode,
      tick: w.tickCount,
      timeSec: Math.round((w.tickCount / TICK_RATE) * 10) / 10,
      winner: w.winner || null,
      map: match.config.map,
      modeKey: match.config.modeKey,
      seed: match.config.seed,
      fund: match.config.fund,
      limit: match.config.limit,
      mutators: match.config.mutators || [],
      series: match.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
      seats: match.seatMeta.map(s => ({
        side: s.side,
        slot: s.slot,
        controller: s.controller,
        role: s.role,
        faction: s.faction,
        team: s.team,
        color: s.color,
        agentName: s.agentName,
        doctrine: s.doctrine || null,
        joined: s.joined,
        demoBot: s.demoBot,
        actionCount: s.actionCount,
        credits: Math.round(w.credits[s.side] || 0),
        units: w.unitsOf(s.side).length,
        buildings: w.buildingsOf(s.side).length,
        kills: w.stats[s.side]?.kills || 0,
      })),
      urls: buildWatchUrls(match),
      recentThoughts: match.thoughts.slice(-12),
    };
  }

  function recordThought(room, side, thought, actionsSummary = '', actionsSummaryZh = '', thoughtZh = '', extra = null) {
    const cleanThought = String(thought || '').trim().slice(0, 260);
    const cleanThoughtZh = String(thoughtZh || '').trim().slice(0, 260);
    const cleanSummary = String(actionsSummary || '').trim().slice(0, 180);
    const cleanSummaryZh = String(actionsSummaryZh || '').trim().slice(0, 180);
    if (!cleanThought && !cleanThoughtZh && !cleanSummary) return null;
    const seat = room.seatBySide.get(side);
    const w = room.match.world;
    const entry = {
      seq: ++room.thoughtSeq,
      tick: w.tickCount,
      timeSec: Math.round((w.tickCount / TICK_RATE) * 10) / 10,
      side,
      faction: seat?.faction || w.sides?.[side]?.faction || 'player',
      color: seat?.color || side,
      agentName: seat?.agentName || side,
      thought: cleanThought,
      thoughtZh: cleanThoughtZh || undefined,
      actionsSummary: cleanSummary,
      actionsSummaryZh: cleanSummaryZh || undefined,
      ...(extra?.kind ? { kind: extra.kind } : {}),
      ...(extra?.caster ? { caster: true } : {}),
      ...(extra?.slowMo ? { slowMo: true } : {}),
      ...(extra?.comeback ? { comeback: true } : {}),
      ...(extra?.tag ? { tag: extra.tag } : {}),
      ...(extra?.tagZh ? { tagZh: extra.tagZh } : {}),
      ...(Number.isFinite(extra?.priority) ? { priority: extra.priority } : {}),
      ...(Number.isFinite(extra?.holdSec) ? { holdSec: extra.holdSec } : {}),
      ...(Number.isFinite(extra?.x) && Number.isFinite(extra?.y) ? { x: Math.round(extra.x * 10) / 10, y: Math.round(extra.y * 10) / 10 } : {}),
    };
    room.thoughts.push(entry);
    if (room.thoughts.length > 100) room.thoughts.splice(0, room.thoughts.length - 100);
    room.pendingBundleThoughts.push(entry);
    return entry;
  }

  function flushBattleHighlights(room) {
    const w = room.match.world;
    const nameOf = side => room.seatBySide.get(side)?.agentName || String(side || '').toUpperCase();
    room._casterState ??= createBroadcastCasterState();
    const beats = evaluateBroadcastBeats(w, room._casterState, {
      nameOf,
      latestIntents: room._latestIntents,
    });
    for (const beat of beats) {
      recordThought(
        room,
        beat.side,
        beat.thought,
        '',
        '',
        beat.thoughtZh,
        {
          kind: beat.kind || 'event',
          caster: !!beat.caster,
          tag: beat.tag,
          tagZh: beat.tagZh,
          priority: beat.priority,
          holdSec: beat.holdSec,
          slowMo: !!beat.slowMo,
          comeback: !!beat.comeback,
          x: beat.x,
          y: beat.y,
        },
      );
      // Auto-voice high-impact caster beats when no external LLM Anchor holds the mic!
      if ((Number(beat.priority) || 0) >= 2 || beat.tag === 'LIVE OPENING') {
        const mood = beat.tag === 'INSTANT KARMA' ? 'karma'
          : (beat.comeback || beat.tag === 'CLUTCH REVERSAL' || beat.tag === 'FLAGSHIP DOWN' || beat.tag === 'SUDDEN DEATH') ? 'hype'
            : beat.tag === 'BASE RAID' ? 'roast'
              : 'calm';
        emitAnchorLine(room, {
          speaker: beat.tag === 'INSTANT KARMA' || beat.tag === 'AUDIENCE DROP' ? 'cohost' : 'lead',
          mood,
          tagZh: beat.tagZh || '🎙 现场解说',
          tagEn: beat.tag || '🎙 LIVE CAST',
          textZh: beat.thoughtZh || beat.thought,
          textEn: beat.thought || beat.thoughtZh,
          priority: Math.max(2, Number(beat.priority) || 2),
          slowMo: !!beat.slowMo,
          x: beat.x,
          y: beat.y,
          source: 'auto',
        }, makeAudienceCtx());
      }
    }
  }

  function makeAudienceCtx() {
    return {
      viewerStore: activeViewerStore,
      persistSchedule: onPersistViewers,
      persistFlush: onFlushViewers,
      leaderboardStore: activeLeaderboardStore,
      onPersistLeaderboard,
      onFlushLeaderboard,
      ttsService,
      onAnchorVoice,
      submitRawCommand,
      recordThought: (r, side, en, extra) => recordThought(r, side, en, '', '', extra?.thoughtZh || '', { caster: true, ...extra }),
    };
  }

  function isSeatThinking(room, s, nowMs) {
    if (room.status !== 'running' || room.paused || room.match.world.winner) return false;
    if (s.controller !== 'agent' || !s.joined || s.demoBot) return false;
    if (room.match.world.eliminated?.has(s.side)) return false;
    const idleMs = nowMs - (s.lastActWallMs || room.startedAtMs || nowMs);
    return idleMs > 3500 && idleMs < 25000;
  }

  function emitBundle(room, force = false) {
    const w = room.match.world;
    const tick = w.tickCount;
    if (!force && tick === room.lastBroadcastTick && !room.pendingBundleCmds.length && !room.pendingBundleThoughts.length) {
      return null;
    }
    const nowMs = Date.now();
    const bundle = {
      type: 'arena_bundle',
      matchId: room.id,
      fromTick: room.lastBroadcastTick,
      toTick: tick,
      cmds: room.pendingBundleCmds.splice(0),
      thoughts: room.pendingBundleThoughts.splice(0),
      hash: computeWorldHash(w),
      status: room.status,
      paused: room.paused,
      speed: room.speed,
      effectiveSpeed: room.effectiveSpeed ?? room.speed,
      winner: w.winner || null,
      series: room.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
      audience: serializeAudienceState(room, activeViewerStore, activeLeaderboardStore),
      seats: room.seatMeta.map(s => ({
        side: s.side,
        agentName: s.agentName,
        joined: s.joined,
        demoBot: s.demoBot,
        controller: s.controller,
        thinking: isSeatThinking(room, s, nowMs),
      })),
    };
    room.lastBroadcastTick = tick;
    onBundle?.(room, bundle);
    return bundle;
  }

  function runDemoBotsIfDue(room) {
    if (room.status !== 'running' || room.paused) return;
    const w = room.match.world;
    if (w.winner) return;
    for (const seat of room.seatMeta) {
      if (!seat.demoBot) continue;
      if (w.eliminated?.has(seat.side)) continue;
      const interval = seat.demoIntervalTicks || 45; // 1.5s decision cadence
      if (w.tickCount < seat.nextDemoTick) continue;
      seat.nextDemoTick = w.tickCount + interval;
      const obs = observeWorldForSide(w, seat.side);
      const { thought, thoughtZh, actions } = decideDemoBotActions(obs, seat.demoMem);
      const isIdleChatter = actions.length === 0 && thought.startsWith('Holding formation');
      if (isIdleChatter && seat._lastIdleThoughtTick != null && (w.tickCount - seat._lastIdleThoughtTick) < 300) {
        continue;
      }
      if (isIdleChatter) seat._lastIdleThoughtTick = w.tickCount;
      submitActions(room.id, {
        side: seat.side,
        token: seat.token,
        thought,
        thoughtZh,
        actions,
        deferBroadcast: true,
      });
    }
  }

  function recordSeriesWinIfEnded(room) {
    const w = room.match.world;
    if (!w.winner || room._seriesCounted) return;
    room._seriesCounted = true;
    const winSeat = room.seatMeta.find(s => s.side === w.winner)
      || room.seatMeta.find(s => w.sides?.[s.side]?.teamSide === w.winner);
    const teamKey = winSeat?.team ?? (w.winner === 'player' ? 1 : 2);
    room.series ??= { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } };
    room.series.winsByTeam[teamKey] = (room.series.winsByTeam[teamKey] || 0) + 1;
    tickBroadcastDirector(room);
    settleRoomAudienceOnMatchEnd(room, makeAudienceCtx());
  }

  function advanceTicks(room, count = 1) {
    const w = room.match.world;
    const steps = Math.max(0, Math.min(600, Math.floor(count)));
    const audCtx = makeAudienceCtx();
    for (let i = 0; i < steps; i++) {
      if (w.winner) {
        room.status = 'ended';
        recordSeriesWinIfEnded(room);
        break;
      }
      runDemoBotsIfDue(room);
      room.match.tick();
      tickRoomAudience(room, audCtx);
      tickBroadcastDirector(room);
      if (w.winner) {
        room.status = 'ended';
        recordSeriesWinIfEnded(room);
        break;
      }
    }
    flushBattleHighlights(room);
    return w.tickCount;
  }

  function stopLoop(room) {
    if (room.loopTimer) {
      clearInterval(room.loopTimer);
      room.loopTimer = null;
    }
  }

  function computeEffectiveSpeed(room, nowMs) {
    if (!room.autoPace) return room.speed;
    const extAgents = room.seatMeta.filter(s => s.controller === 'agent' && s.joined && !s.demoBot);
    if (!extAgents.length) return room.speed;
    const w = room.match.world;
    let anyThinking = false;
    for (const s of extAgents) {
      if (w.eliminated?.has(s.side)) continue;
      const idleMs = nowMs - (s.lastActWallMs || room.startedAtMs || nowMs);
      // Between 4.5s and 24s since last action => LLM is actively reasoning; ease smoothly to 0.45x cinematic pace
      if (idleMs > 4500 && idleMs < 24000) {
        anyThinking = true;
        break;
      }
    }
    const minPace = Number.isFinite(room.minPaceSpeed) ? room.minPaceSpeed : 0.45;
    return anyThinking ? Math.min(room.speed, minPace) : room.speed;
  }

  function startLoop(room) {
    stopLoop(room);
    if (room.stepMode || room.status !== 'running') return;
    room.lastStepMs = Date.now();
    room.startedAtMs = room.startedAtMs || room.lastStepMs;
    room.tickAccum = 0;
    room.loopTimer = setInterval(() => {
      if (room.status !== 'running') {
        stopLoop(room);
        return;
      }
      const now = Date.now();
      const dtSec = Math.min(0.25, Math.max(0, (now - room.lastStepMs) / 1000));
      room.lastStepMs = now;
      const effSpeed = computeEffectiveSpeed(room, now);
      room.effectiveSpeed = effSpeed;
      if (!room.paused && !room.match.world.winner) {
        room.tickAccum += dtSec * TICK_RATE * effSpeed;
        const n = Math.min(12, Math.floor(room.tickAccum));
        if (n > 0) {
          room.tickAccum -= n;
          advanceTicks(room, n);
        }
      }
      const w = room.match.world;
      if (w.winner && room.status !== 'ended') {
        room.status = 'ended';
        recordSeriesWinIfEnded(room);
        emitBundle(room, true);
        onMatchUpdate?.(room);
        stopLoop(room);
        return;
      }
      const batchTicks = effSpeed <= 1.05 ? 1 : 2;
      if (w.tickCount - room.lastBroadcastTick >= batchTicks || room.pendingBundleCmds.length || room.pendingBundleThoughts.length) {
        emitBundle(room, false);
      }
    }, 33);
    room.loopTimer.unref?.();
  }

  function createMatchRoom(opts = {}) {
    const preset = ['human_vs_agent', 'agent_vs_agent', 'agent_vs_ai', 'coop_2v2', 'ffa_4p', 'human_ffa_4p'].includes(opts.preset)
      ? opts.preset
      : 'agent_vs_agent';
    const MAP_ALIASES = { snow: 'arctic', ice: 'arctic', city: 'urban', canyon: 'maze', oasis: 'maze', desert: 'plains' };
    const rawMap = String(opts.map ?? opts.mapId ?? '').trim().toLowerCase();
    const reqMap = MAP_ALIASES[rawMap] || rawMap;
    const map = Object.hasOwn(MAP_TYPES, reqMap) ? reqMap : 'standard';
    const resolvedMode = resolveModeKey(opts.modeKey || 'classic');
    const modeKey = (Object.hasOwn(GAME_MODES, resolvedMode) && !GAME_MODES[resolvedMode].campaign && !GAME_MODES[resolvedMode].survival)
      ? resolvedMode
      : 'classic';
    const fund = Math.max(2000, Math.min(50000, Math.floor(Number(opts.fund) || ECON.startCredits)));
    const limit = [0, 10, 20, 30].includes(Number(opts.limit)) ? Number(opts.limit) : 20;
    const seed = Number.isInteger(Number(opts.seed)) && Number(opts.seed) > 0
      ? Number(opts.seed)
      : (crypto.randomInt(10000, 999999));
    const speed = [0.5, 1, 2, 4].includes(Number(opts.speed)) ? Number(opts.speed) : 1;
    const stepMode = !!opts.stepMode;
    const difficulty = opts.difficulty || 'normal';
    const mutators = sanitizeMutators(opts.mutators || []);

    const rawSeats = Array.isArray(opts.seats) && opts.seats.length >= 2
      ? opts.seats
      : buildArenaPresetSeats(preset, difficulty);

    const simSeats = rawSeats.map((s, idx) => {
      const fac = s.faction === 'enemy' ? 'enemy' : 'player';
      let doctrine = s.doctrine && SUB_FACTIONS[s.doctrine]?.faction === fac ? s.doctrine : null;
      if (!doctrine && opts.doctrines) {
        if (opts.doctrines === 'random' || opts.doctrines === true) {
          const pool = factionDoctrines(fac);
          doctrine = pool[Math.abs(seed + idx * 17) % pool.length]?.id || null;
        } else if (typeof opts.doctrines === 'object') {
          const key = s.side || (idx === 0 ? 'player' : idx === 1 ? 'enemy' : `p${idx + 1}`);
          const req = opts.doctrines[key] || opts.doctrines[fac];
          if (req && SUB_FACTIONS[req]?.faction === fac) doctrine = req;
        }
      }
      return {
        role: s.role === 'ai' ? 'ai' : 'human',
        difficulty: ['easy', 'normal', 'hard'].includes(s.difficulty) ? s.difficulty : difficulty,
        faction: fac,
        team: Number.isInteger(s.team) ? s.team : (idx % 2) + 1,
        color: Object.hasOwn(PAINTS, s.color) ? s.color : PAINT_KEYS[idx % PAINT_KEYS.length],
        spawn: Number.isInteger(s.spawn) ? s.spawn : 0,
        personality: s.personality || 'auto',
        ...(doctrine ? { doctrine } : {}),
      };
    });

    const builtMatch = createMatch({
      seed,
      map,
      mode: GAME_MODES[modeKey],
      seats: simSeats,
      fund,
      graceMul: 1,
      limit,
      allowMultiHuman: true,
      spectate: true,
      mutators,
    });

    const id = makeCode(matches);
    const seatMeta = builtMatch.world.seats.map((ws, idx) => {
      const src = rawSeats[idx] || {};
      const controller = src.controller || (ws.role === 'ai' ? 'ai' : 'agent');
      return {
        side: ws.side,
        slot: ws.slot,
        controller,
        role: ws.role,
        faction: ws.faction,
        team: ws.team,
        color: ws.color,
        doctrine: simSeats[idx]?.doctrine || null,
        agentName: String(src.agentName || (controller === 'ai' ? `Built-in AI (${ws.difficulty})` : controller === 'human' ? 'Human Commander' : `Agent (${ws.side})`)).trim().slice(0, 32),
        token: makeToken(),
        joined: controller !== 'agent',
        demoBot: false,
        demoMem: {},
        nextDemoTick: 15 + idx * 15,
        demoIntervalTicks: 45,
        lastActionTick: -1,
        actionCount: 0,
      };
    });

    const room = {
      id,
      title: String(opts.title || `${preset.replace(/_/g, ' ').toUpperCase()} · ${map}`).slice(0, 60),
      preset,
      status: 'waiting',
      paused: false,
      speed,
      effectiveSpeed: speed,
      autoPace: opts.autoPace !== false,
      minPaceSpeed: Number.isFinite(Number(opts.minPaceSpeed)) ? Math.max(0.15, Math.min(1, Number(opts.minPaceSpeed))) : 0.45,
      stepMode,
      config: { seed, map, modeKey, fund, limit, seats: simSeats, mutators },
      series: opts.series
        ? { gameNo: Number(opts.series.gameNo) || 1, winsByTeam: { 1: 0, 2: 0, ...(opts.series.winsByTeam || {}) } }
        : { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
      _seriesCounted: false,
      audienceEnabled: opts.audienceEnabled !== false,
      suddenDeathEnabled: opts.suddenDeath !== false,
      _casterState: createBroadcastCasterState(),
      _latestIntents: new Map(),
      match: builtMatch,
      seatMeta,
      seatBySide: new Map(seatMeta.map(s => [s.side, s])),
      cmdSeq: 0,
      commandLog: [],
      pendingBundleCmds: [],
      thoughtSeq: 0,
      thoughts: [],
      pendingBundleThoughts: [],
      lastBroadcastTick: 0,
      loopTimer: null,
      lastStepMs: Date.now(),
      tickAccum: 0,
      createdAt: Date.now(),
    };
    room.audience = createRoomAudienceState(room);
    room.director = createBroadcastDirectorState(room);

    // Auto-prune old ended rooms in 24/7 broadcast rotation so memory stays bounded!
    const endedRooms = [...matches.values()].filter(r => r.status === 'ended').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    while (endedRooms.length >= 6) {
      const old = endedRooms.shift();
      if (old) {
        stopLoop(old);
        old.status = 'deleted';
        flushDirectorWaiters(old, 'ROOM_CLOSED');
        matches.delete(old.id);
      }
    }

    matches.set(id, room);

    if (opts.demoBots) {
      const tagByColor = { player: 'Blue', enemy: 'Red', green: 'Green', gold: 'Gold', emerald: 'Jade', violet: 'Violet', cyan: 'Cyan', coral: 'Coral', crimson: 'Crimson' };
      let botNum = 1;
      for (const s of room.seatMeta) {
        if (s.controller === 'agent') {
          const colTag = tagByColor[s.color] || (s.faction === 'enemy' ? 'Red' : 'Blue');
          attachDemoBot(id, s.side, `Demo-${colTag}-${botNum++}`);
        }
      }
    }

    if (opts.autoStart) {
      startMatchRoom(id);
    }

    onMatchUpdate?.(room);
    return room;
  }

  function getMatchRoom(matchId) {
    return matches.get(String(matchId || '').trim().toUpperCase()) || null;
  }

  function listMatches() {
    return [...matches.values()].map(serializeMatchSummary);
  }

  function getActiveLiveRoom() {
    const rooms = [...matches.values()].filter(r => r.status !== 'deleted').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return rooms.find(r => r.status === 'running')
      || rooms.find(r => r.status === 'waiting')
      || rooms[0]
      || null;
  }

  function joinSeat(matchId, { side = null, agentName = null, name = null, controller = 'agent', token = null } = {}) {
    const room = getMatchRoom(matchId);
    if (!room || room.status === 'deleted') throw new Error(`Match "${matchId}" not found`);
    if (room.status === 'ended' || room.match.world.winner) throw new Error(`Match "${room.id}" already ended`);
    let seat = null;
    if (side) {
      seat = room.seatBySide.get(side);
      if (!seat) throw new Error(`Seat "${side}" not found in match ${room.id}`);
      if (seat.role === 'ai') throw new Error(`Seat "${side}" is controlled by Built-in AI`);
      if (seat.joined && !seat.demoBot && token !== seat.token) {
        throw new Error(`Seat "${side}" is already claimed by another commander`);
      }
    } else {
      seat = room.seatMeta.find(s => s.controller === controller && !s.joined)
        || room.seatMeta.find(s => s.role === 'human' && !s.joined)
        || room.seatMeta.find(s => s.controller === 'agent' && s.demoBot);
    }
    if (!seat) throw new Error(`No open agent/human seats available in match ${room.id}`);
    seat.joined = true;
    seat.demoBot = false;
    seat.controller = controller === 'human' ? 'human' : 'agent';
    const providedName = String(agentName || name || '').replace(/[<>"'&]/g, '').trim();
    const keepExisting = seat.agentName && !/^(?:Agent \(|Waiting for Agent|Blue Agent|Red Agent|Ally Agent)/i.test(seat.agentName) && seat.agentName !== 'External Agent' ? seat.agentName : '';
    seat.agentName = (providedName || keepExisting || 'External Agent').slice(0, 32);
    seat.token = makeToken();
    recordThought(room, seat.side, `${seat.agentName} connected to seat [${seat.side}]`, '', '', `${seat.agentName} 已接入 [${seat.side}] 席位`);
    emitBundle(room, true);
    onMatchUpdate?.(room);
    return {
      matchId: room.id,
      side: seat.side,
      faction: seat.faction === 'enemy' ? 'soviet' : 'allied',
      rawFaction: seat.faction,
      team: seat.team,
      token: seat.token,
      agentName: seat.agentName,
      status: room.status,
      urls: buildWatchUrls(room),
    };
  }

  function attachDemoBot(matchId, side = null, name = null) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const seat = side
      ? room.seatBySide.get(side)
      : (room.seatMeta.find(s => s.controller === 'agent' && !s.joined)
        || room.seatMeta.find(s => s.controller === 'agent' && !s.demoBot));
    if (!seat) throw new Error('No open agent seat available for Demo Bot');
    if (seat.role === 'ai') throw new Error(`Seat "${seat.side}" is Built-in AI`);
    seat.joined = true;
    seat.demoBot = true;
    seat.demoMem = {};
    const cleanName = typeof name === 'object' && name ? (name.name || name.agentName || '') : name;
    seat.agentName = String(cleanName || '').replace(/[<>"'&]/g, '').trim().slice(0, 28) || (seat.faction === 'enemy' ? 'Red-API-Bot' : 'Blue-API-Bot');
    seat.nextDemoTick = room.match.world.tickCount + 12;
    recordThought(room, seat.side, `🤖 ${seat.agentName} online (Rule-Based Demo Bot)`, '', '', `🤖 ${seat.agentName} 已上线（内置规则示例 Bot）`);
    emitBundle(room, true);
    onMatchUpdate?.(room);
    return seat;
  }

  function startMatchRoom(matchId) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    if (room.status === 'ended') return serializeMatchSummary(room);
    room.status = 'running';
    room.paused = false;
    emitBundle(room, true);
    startLoop(room);
    onMatchUpdate?.(room);
    return serializeMatchSummary(room);
  }

  function observe(matchId, { side = null, fullVision = false } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const w = room.match.world;
    const targetSide = side && w.sides[side] ? side : room.seatMeta[0].side;
    const obs = observeWorldForSide(w, targetSide, { fullVision: !!fullVision });
    return {
      matchId: room.id,
      status: room.status,
      paused: room.paused,
      speed: room.speed,
      effectiveSpeed: room.effectiveSpeed ?? room.speed,
      stepMode: room.stepMode,
      ...obs,
    };
  }

  function submitActions(matchId, { side, token = null, actions = [], thought = '', thoughtZh = '', advanceTicks: reqAdvance = 0, deferBroadcast = false } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const seat = room.seatBySide.get(side);
    if (!seat) throw new Error(`Unknown side "${side}"`);
    if (seat.role === 'ai') throw new Error(`Seat "${side}" is controlled by Built-in AI`);
    if (seat.joined && seat.token && !seat.demoBot && token !== seat.token) {
      throw new Error('Invalid or missing seat token');
    }

    const w = room.match.world;
    if (w.winner || room.status === 'ended' || room.status === 'deleted') {
      return {
        matchId: room.id,
        side,
        tick: w.tickCount,
        winner: w.winner || null,
        ok: false,
        error: 'Match already ended',
        appliedCount: 0,
        appliedCommands: [],
        rejected: [],
        summary: '',
      };
    }
    if (room.status === 'waiting') {
      // Auto-start if an agent starts sending actions to a waiting match
      startMatchRoom(room.id);
    }

    const exec = executeAgentActions(w, side, actions);
    const tick = w.tickCount;
    for (const cmd of exec.appliedCommands) {
      const entry = { seq: ++room.cmdSeq, tick, side, cmd };
      room.commandLog.push(entry);
      room.pendingBundleCmds.push(entry);
    }
    seat.lastActionTick = tick;
    seat.lastActWallMs = Date.now();
    seat.actionCount += exec.appliedCount;

    if (thought || thoughtZh || exec.summary) {
      const zhSummary = exec.appliedCommands.map(c => formatActionBrief(c, 'zh')).join('；');
      const isIdle = /^Holding formation/i.test(thought || '');
      if (!isIdle && (thought || thoughtZh)) {
        room._latestIntents ??= new Map();
        room._latestIntents.set(side, { thought, thoughtZh, tick });
      }
      recordThought(room, side, thought, exec.summary, zhSummary, thoughtZh);
    }

    if (room.stepMode && Number(reqAdvance) > 0) {
      advanceTicks(room, Number(reqAdvance));
    }

    if (!deferBroadcast) emitBundle(room, exec.appliedCount > 0 || !!thought);
    return {
      matchId: room.id,
      side,
      tick: w.tickCount,
      winner: w.winner || null,
      ...exec,
    };
  }

  const SYSTEM_AUDIENCE_CMDS = new Set(['audienceDrop', 'audienceMutator', 'audienceSupport', 'suddenDeath']);

  function submitRawCommand(matchId, side, cmd, { allowSystem = false } = {}) {
    const room = getMatchRoom(matchId);
    if (!room || !cmd?.type) return false;
    const seat = room.seatBySide.get(side);
    if (!seat || (seat.role === 'ai' && !allowSystem && !SYSTEM_AUDIENCE_CMDS.has(cmd.type))) return false;
    const w = room.match.world;
    if (w.winner) return false;
    const res = w.issueCommand(side, cmd);
    const ok = res !== false;
    if (ok) {
      const entry = { seq: ++room.cmdSeq, tick: w.tickCount, side, cmd };
      room.commandLog.push(entry);
      room.pendingBundleCmds.push(entry);
      seat.lastActionTick = w.tickCount;
      seat.actionCount++;
      emitBundle(room, true);
    }
    return ok;
  }

  function controlMatch(matchId, { action, speed, ticks = 30, side = null, agentName = null, swapFactions = false, rotateMap = false } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const w = room.match.world;

    if (action === 'start') return startMatchRoom(matchId);
    if (action === 'pause') {
      room.paused = true;
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'resume') {
      if (room.status === 'waiting') startMatchRoom(matchId);
      room.paused = false;
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'speed') {
      const sp = Number(speed);
      if ([0.5, 1, 2, 4].includes(sp)) room.speed = sp;
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'step') {
      if (room.status === 'waiting') room.status = 'running';
      advanceTicks(room, Math.max(1, Math.min(600, Math.floor(Number(ticks) || 30))));
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'spawnDemoBot') {
      attachDemoBot(matchId, side, agentName);
      return serializeMatchSummary(room);
    }
    if (action === 'rematch') {
      recordSeriesWinIfEnded(room);
      const prevSeries = room.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } };
      const hadDoctrines = room.seatMeta.some(s => !!s.doctrine);
      const nextSeats = room.seatMeta.map(s => {
        const nextFac = swapFactions ? (s.faction === 'enemy' ? 'player' : 'enemy') : s.faction;
        const nextCol = swapFactions && (s.color === 'player' || s.color === 'enemy')
          ? (s.color === 'player' ? 'enemy' : 'player')
          : s.color;
        return {
          role: s.role,
          controller: s.controller,
          difficulty: room.config.seats?.find((_, i) => room.seatMeta[i]?.side === s.side)?.difficulty || 'normal',
          faction: nextFac,
          team: s.team,
          color: nextCol,
          agentName: s.demoBot ? undefined : s.agentName,
        };
      });
      const demoBotSides = new Set(room.seatMeta.filter(s => s.demoBot).map(s => s.side));
      const hasExternalAgent = room.seatMeta.some(s => s.controller === 'agent' && !s.demoBot);
      const mapOrder = ['plains', 'urban', 'river', 'arctic', 'maze', 'standard'];
      const curIdx = mapOrder.indexOf(room.config.map);
      const nextMap = rotateMap
        ? mapOrder[(curIdx >= 0 ? curIdx + 1 : 0) % mapOrder.length]
        : room.config.map;
      const nextRoom = createMatchRoom({
        preset: room.preset,
        map: nextMap,
        modeKey: room.config.modeKey,
        fund: room.config.fund,
        limit: room.config.limit,
        speed: room.speed,
        stepMode: room.stepMode,
        autoPace: room.autoPace,
        minPaceSpeed: room.minPaceSpeed,
        mutators: room.config.mutators || [],
        doctrines: hadDoctrines ? 'random' : null,
        series: { gameNo: prevSeries.gameNo + 1, winsByTeam: { ...prevSeries.winsByTeam } },
        seats: nextSeats,
        demoBots: false,
        audienceEnabled: room.audienceEnabled,
        suddenDeath: room.suddenDeathEnabled,
        autoStart: !room.stepMode && !hasExternalAgent,
        title: room.title,
      });
      // Re-attach Demo Bots ONLY to seats that were Demo Bots (never overwrite external LLM seats!)
      for (const s of nextRoom.seatMeta) {
        if (demoBotSides.has(s.side)) attachDemoBot(nextRoom.id, s.side);
      }
      return serializeMatchSummary(nextRoom);
    }
    if (action === 'resign' && side && w.sides[side]) {
      submitRawCommand(matchId, side, { type: 'resign' }, { allowSystem: true });
      recordThought(room, side, '🏳 Resigned from match');
      advanceTicks(room, 1);
      recordSeriesWinIfEnded(room);
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'delete') {
      stopLoop(room);
      room.status = 'deleted';
      flushDirectorWaiters(room, 'ROOM_CLOSED');
      matches.delete(room.id);
      onMatchUpdate?.(room);
      return { deleted: true, id: room.id };
    }
    throw new Error(`Unknown control action "${action}"`);
  }

  function buildSyncPayload(matchId) {
    const room = getMatchRoom(matchId);
    if (!room) return null;
    const w = room.match.world;
    return {
      type: 'arena_sync',
      matchId: room.id,
      title: room.title,
      preset: room.preset,
      status: room.status,
      paused: room.paused,
      speed: room.speed,
      effectiveSpeed: room.effectiveSpeed ?? room.speed,
      stepMode: room.stepMode,
      config: room.config,
      tick: w.tickCount,
      hash: computeWorldHash(w),
      winner: w.winner || null,
      series: room.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
      audience: serializeAudienceState(room, activeViewerStore, activeLeaderboardStore),
      seats: room.seatMeta.map(s => ({
        side: s.side,
        slot: s.slot,
        controller: s.controller,
        role: s.role,
        faction: s.faction,
        team: s.team,
        color: s.color,
        agentName: s.agentName,
        doctrine: s.doctrine || null,
        joined: s.joined,
        demoBot: s.demoBot,
      })),
      commandLog: room.commandLog,
      thoughts: room.thoughts,
    };
  }

  function sendAudienceEvent(matchId, payload) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const res = handleAudienceEvent(room, payload, makeAudienceCtx());
    emitBundle(room, true);
    return res;
  }

  function getAudienceState(matchId) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    return serializeAudienceState(room, activeViewerStore, activeLeaderboardStore);
  }

  function getBroadcastBrief(matchId) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    return buildBroadcastBrief(room, activeViewerStore, activeLeaderboardStore);
  }

  async function waitForAnchorBeat(matchId, opts = {}) {
    const room = getMatchRoom(matchId);
    if (!room || room.status === 'deleted') return { deleted: true, wakeReason: 'ROOM_CLOSED', waitedMs: 0 };
    const wake = await waitForDirectorBeat(room, opts);
    if (room.status === 'deleted' || !matches.has(room.id)) {
      return { deleted: true, wakeReason: 'ROOM_CLOSED', waitedMs: wake.waitedMs };
    }
    const brief = buildBroadcastBrief(room, activeViewerStore, activeLeaderboardStore);
    return { ...brief, ...wake };
  }

  function getHighlightReel(matchId) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const reel = (room.director?.highlightReel || []).slice();
    return {
      matchId: room.id,
      map: room.config?.map || 'standard',
      highlights: reel,
      chaptersZh: formatHighlightChapters(reel, 'zh'),
      chaptersEn: formatHighlightChapters(reel, 'en'),
    };
  }

  function getLeaderboard(opts = {}) {
    return activeLeaderboardStore.getLeaderboard(opts);
  }

  function speakAnchor(matchId, payload = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw new Error(`Match "${matchId}" not found`);
    const src = payload.source === 'builtin_anchor' ? 'builtin_anchor' : payload.source === 'auto' ? 'auto' : 'llm';
    const out = emitAnchorLine(room, { ...payload, source: src }, makeAudienceCtx());
    if (!out) return { ok: false, error: 'Anchor text empty or throttled' };
    emitBundle(room, true);
    if (out.entries) return { ok: true, entry: out.primary, entries: out.entries, exchangeId: out.exchangeId };
    return { ok: true, entry: out };
  }

  function listViewers(opts = {}) {
    return {
      viewers: activeViewerStore.list(opts),
      pulse: activeViewerStore.getRoomTastePulse(),
    };
  }

  function getViewer(viewerId) {
    return activeViewerStore.get(viewerId);
  }

  function updateViewer(payload = {}) {
    const res = activeViewerStore.recordPreference(payload);
    onPersistViewers?.();
    return res;
  }

  function destroyAll() {
    for (const room of matches.values()) {
      stopLoop(room);
      flushDirectorWaiters(room, 'ROOM_CLOSED');
    }
    matches.clear();
    onFlushViewers?.();
    onFlushLeaderboard?.();
  }

  return {
    createMatchRoom,
    getMatchRoom,
    getActiveLiveRoom,
    listMatches,
    serializeMatchSummary,
    joinSeat,
    attachDemoBot,
    startMatchRoom,
    observe,
    submitActions,
    submitRawCommand,
    controlMatch,
    buildSyncPayload,
    advanceTicks,
    sendAudienceEvent,
    getAudienceState,
    getBroadcastBrief,
    waitForAnchorBeat,
    speakAnchor,
    getHighlightReel,
    getLeaderboard,
    listViewers,
    getViewer,
    updateViewer,
    leaderboardStore: activeLeaderboardStore,
    viewerStore: activeViewerStore,
    destroyAll,
    getCatalog: getAgentCatalog,
  };
}

// ---------- MCP (Model Context Protocol) JSON-RPC 2.0 Tool Registry & Dispatcher ----------

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = [
  {
    name: 'arena_get_catalog',
    description: 'Get the Red Alert game catalog: units, buildings, upgrades, commander powers, maps, modes, and action command syntax.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'arena_list_matches',
    description: 'List all active and waiting Agent Arena matches, including seat occupancy, current tick, and browser 3D spectate/play URLs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'arena_create_match',
    description: 'Create a new Red Alert Agent Arena match. Supports human_vs_agent, agent_vs_agent, agent_vs_ai, coop_2v2, ffa_4p (4-way Battle Royale), or human_ffa_4p. Set stepMode=true for turn-based LLM/RL stepping, or demoBots=true to populate empty agent seats with built-in demo API bots.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['agent_vs_agent', 'human_vs_agent', 'agent_vs_ai', 'coop_2v2', 'ffa_4p', 'human_ffa_4p'], default: 'agent_vs_agent' },
        map: { type: 'string', enum: ['standard', 'river', 'maze', 'plains', 'urban', 'arctic'], default: 'standard' },
        modeKey: { type: 'string', enum: ['classic', 'apex', 'blitz', 'fast', 'rift', 'standoff', 'neutral'], default: 'classic' },
        seed: { type: 'integer', description: 'Deterministic map seed (optional).' },
        fund: { type: 'integer', default: 5000 },
        speed: { type: 'number', enum: [0.5, 1, 2, 4], default: 1 },
        stepMode: { type: 'boolean', default: false, description: 'If true, simulation only advances via arena_wait_or_step.' },
        demoBots: { type: 'boolean', default: false, description: 'Auto-attach demo API bots to agent seats.' },
        autoStart: { type: 'boolean', default: true },
        difficulty: { type: 'string', enum: ['easy', 'normal', 'hard'], default: 'normal' },
        mutators: { type: 'array', items: { type: 'string' }, description: 'Optional fun mutators: crate_rain, hero_brawl, sudden_tech, super_frenzy, proto_war, storm_front, ace_mania, fast_build, rich_ore, lethal, double_funds, no_super, no_fog.' },
        doctrines: { description: 'Optional sub-faction generals: "random" or map e.g. {"player":"prism_div","enemy":"iron_tide"}.' },
      },
    },
  },
  {
    name: 'arena_join_seat',
    description: 'Claim an open agent seat in a match and receive your side ("player" | "enemy" | ...), faction, token, and live 3D watch URL.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string', description: 'Optional seat side ("player", "enemy", etc.). Auto-picks an open agent seat if omitted.' },
        agentName: { type: 'string', default: 'MCP-Agent' },
      },
    },
  },
  {
    name: 'arena_observe',
    description: 'Observe the current Fog-of-War battlefield state for your side: credits, power, pendingPlacement, buildable buildings/units, your buildings & units, visible enemies, ore clusters, neutral landmarks, and alerts.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string', default: 'player' },
        fullVision: { type: 'boolean', default: false, description: 'Spectator-only full map visibility.' },
      },
    },
  },
  {
    name: 'arena_act',
    description: 'Execute a batch of tactical commands for your side and optionally publish your short tactical "thought" to the live 3D Spectator Mind Feed. Command like a human RTS commander: give long-range strategic destinations (15-40 tiles, e.g. ore fields, mid-map choke, enemy base) instead of 3-5 tile micro-hops, set barracks/factory rally points, and use ids:"idle" for newly trained reinforcements so marching columns roll smoothly without interruption.',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'side', 'actions'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string' },
        token: { type: 'string' },
        thought: { type: 'string', description: 'Concise 1-sentence tactical reasoning shown in the live 3D spectator overlay.' },
        actions: {
          type: 'array',
          description: 'List of command objects, e.g. [{"type":"produce","item":"power"},{"type":"placeNearBase"},{"type":"attackmove","ids":"combat","x":78,"y":18}]',
          items: { type: 'object' },
        },
        advanceTicks: { type: 'integer', default: 0, description: 'Optional ticks to advance immediately when stepMode=true.' },
      },
    },
  },
  {
    name: 'arena_wait_or_step',
    description: 'Advance time and return a fresh battlefield observation. In stepMode, advances deterministic simulation by `ticks` (30 ticks = 1s). In real-time mode, waits `seconds` (up to 10s).',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'side'],
      properties: {
        matchId: { type: 'string' },
        side: { type: 'string' },
        ticks: { type: 'integer', default: 60, description: 'Ticks to step in stepMode (30 ticks = 1 second, max 600).' },
        seconds: { type: 'number', default: 2, description: 'Seconds to wait in real-time mode (0.2 to 10).' },
      },
    },
  },
  {
    name: 'arena_control',
    description: 'Control an Arena match: start, pause, resume, set speed (0.5/1/2/4), spawn a Demo API Bot, rematch (with optional swapFactions), or resign a seat.',
    inputSchema: {
      type: 'object',
      required: ['matchId', 'action'],
      properties: {
        matchId: { type: 'string' },
        action: { type: 'string', enum: ['start', 'pause', 'resume', 'speed', 'spawnDemoBot', 'rematch', 'resign'] },
        speed: { type: 'number', enum: [0.5, 1, 2, 4] },
        side: { type: 'string' },
        agentName: { type: 'string' },
        swapFactions: { type: 'boolean', description: 'For rematch: swap Blue/Red factions.' },
      },
    },
  },
  {
    name: 'arena_get_broadcast_brief',
    description: 'Get a complete livestream broadcast show brief for an LLM Anchor / Esports Caster: live win probability, seat stats, combat hotspots with coordinates, AI thoughts, active VIP viewers & their saved preferences, live poll votes, and recent anchor lines.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: { matchId: { type: 'string' } },
    },
  },
  {
    name: 'arena_anchor_speak',
    description: 'Speak live on the 3D broadcast desk with neural human voice TTS & camera sync! Supports punchy single callouts (12-40 chars) OR atomic 2-beat ping-pong banter (`lines: [{speaker:"lead",...},{speaker:"cohost",...}]`) with zero overlap, mood prosody (calm/hype/roast/karma/vip/epic), and camera focus {x, y}.',
    inputSchema: {
      type: 'object',
      required: ['matchId'],
      properties: {
        matchId: { type: 'string' },
        speaker: { type: 'string', enum: ['lead', 'cohost', 'blue', 'red'] },
        mood: { type: 'string', enum: ['calm', 'vip', 'poll', 'roast', 'hype', 'karma', 'epic'] },
        textZh: { type: 'string', description: 'Short punchy Chinese commentary line (14-36 chars ideal).' },
        textEn: { type: 'string', description: 'Short punchy English commentary line.' },
        lines: {
          type: 'array',
          description: 'Optional atomic 2-beat interactive banter [{speaker:"lead",mood:"hype",textZh:"..."},{speaker:"cohost",mood:"roast",textZh:"..."}] played back-to-back with 175ms handoff.',
          items: { type: 'object' },
        },
        tagZh: { type: 'string' },
        tagEn: { type: 'string' },
        focus: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } },
        priority: { type: 'number' },
        slowMo: { type: 'boolean' },
      },
    },
  },
  {
    name: 'arena_get_leaderboard',
    description: 'Get persistent Season ELO standings, commander win streaks, head-to-head rivalries, all-time MVP Hall of Fame, and recent match results.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max commanders to return (default 16).' },
      },
    },
  },
];

export async function callMcpTool(manager, name, args = {}) {
  switch (name) {
    case 'arena_get_catalog':
      return manager.getCatalog();
    case 'arena_list_matches':
      return { matches: manager.listMatches() };
    case 'arena_create_match': {
      const room = manager.createMatchRoom({
        preset: args.preset || 'agent_vs_agent',
        map: args.map ?? args.mapId ?? 'standard',
        modeKey: args.modeKey || 'classic',
        seed: args.seed,
        fund: args.fund,
        speed: args.speed,
        stepMode: !!args.stepMode,
        demoBots: !!args.demoBots,
        autoStart: args.autoStart !== false,
        difficulty: args.difficulty || 'normal',
        mutators: args.mutators || [],
        doctrines: args.doctrines || null,
      });
      return manager.serializeMatchSummary(room);
    }
    case 'arena_join_seat':
      return manager.joinSeat(args.matchId, {
        side: args.side || null,
        agentName: args.agentName || 'MCP-Agent',
      });
    case 'arena_observe':
      return manager.observe(args.matchId, {
        side: args.side || null,
        fullVision: !!args.fullVision,
      });
    case 'arena_act':
      return manager.submitActions(args.matchId, {
        side: args.side,
        token: args.token || null,
        thought: args.thought || '',
        actions: args.actions || [],
        advanceTicks: args.advanceTicks || 0,
      });
    case 'arena_wait_or_step': {
      const room = manager.getMatchRoom(args.matchId);
      if (!room) throw new Error(`Match "${args.matchId}" not found`);
      if (room.stepMode) {
        manager.controlMatch(args.matchId, { action: 'step', ticks: args.ticks ?? 60 });
      } else {
        if (room.status === 'waiting') manager.startMatchRoom(args.matchId);
        const ms = Math.max(100, Math.min(10000, Math.round((Number(args.seconds) || 2) * 1000)));
        const deadline = Date.now() + ms;
        while (Date.now() < deadline && !room.match.world.winner && room.status !== 'ended') {
          await new Promise(resolve => setTimeout(resolve, Math.min(120, Math.max(10, deadline - Date.now()))));
        }
      }
      return manager.observe(args.matchId, { side: args.side });
    }
    case 'arena_control':
      return manager.controlMatch(args.matchId, args);
    case 'arena_get_broadcast_brief':
      return manager.getBroadcastBrief(args.matchId);
    case 'arena_anchor_speak':
      return manager.speakAnchor(args.matchId, args);
    case 'arena_get_leaderboard':
      return manager.getLeaderboard({ limit: Math.max(1, Math.min(50, Number(args.limit) || 16)) });
    default:
      throw new Error(`Unknown MCP tool "${name}"`);
  }
}

export async function handleMcpJsonRpc(manager, rpc) {
  if (!rpc || typeof rpc !== 'object' || rpc.jsonrpc !== '2.0') {
    return {
      jsonrpc: '2.0',
      id: rpc?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
    };
  }
  const { id, method, params } = rpc;
  // Notifications have no id and expect no response body
  if (method === 'notifications/initialized' || (method?.startsWith('notifications/') && id === undefined)) {
    return null;
  }
  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'future-war-red-alert-arena', version: '1.0.0' },
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }
    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await callMcpTool(manager, toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          structuredContent: data,
          isError: false,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    if (method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message || String(err) }) }],
          isError: true,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err.message || String(err) },
    };
  }
}

export { formatActionBrief };
