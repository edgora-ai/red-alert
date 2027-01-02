// Star Rift: Hero Mecha Core-Capture Arena — Official Game Cartridge & Arena Adapter
// Isolated game cartridge exposing Star Rift hero skills (blink/field/nova/pickModule/contest),
// dedicated Rift telemetry observation, and an autonomous Rift DemoBot on the shared Arena platform.

import { defineGameCartridge, defineArenaAdapter, dist } from '../../packages/platform-core/index.js';
import { GAME_MODES, MAP_TYPES, RIFT, RIFT_MODULES, TICK_RATE, ECON } from '../../src/config.js';
import { createMatch } from '../../src/sim/match.js';
import { computeWorldHash } from '../../src/sim/lockstep.js';
import { PAINTS } from '../../src/sim/roster.js';
import { observeWorldForSide, executeAgentActions, formatActionBrief } from '../../src/sim/agentProtocol.js';

const PAINT_KEYS = Object.keys(PAINTS);

export const STAR_RIFT_ALLOWED_COMMANDS = new Set([
  'move',
  'attackmove',
  'attack',
  'stop',
  'scatter',
  'hold',
  'produce',
  'build',
  'placeNearBase',
  'rally',
  'contest',
  'blink',
  'field',
  'nova',
  'pickModule',
  'resign',
]);

const RIFT_HERO_CMDS = new Set(['blink', 'field', 'nova', 'pickModule', 'contest']);

function buildRiftPresetSeats(preset = 'agent_vs_agent', difficulty = 'normal') {
  const diff = ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal';
  if (preset === 'human_vs_agent') {
    return [
      { controller: 'human', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Human Pilot' },
      { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Rift Rival Agent…' },
    ];
  }
  if (preset === 'agent_vs_ai') {
    return [
      { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Rift Agent…' },
      { controller: 'ai', role: 'ai', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: `Rift AI (${diff})` },
    ];
  }
  return [
    { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Blue Pilot Agent…' },
    { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Pilot Agent…' },
  ];
}

function observeStarRiftWorld(world, side = 'player', opts = {}) {
  const base = observeWorldForSide(world, side, opts);
  const r = world.rift;
  const site = r?.sites?.[r.index] || null;
  const pilot = r?.pilots?.[side] || null;
  const hero = pilot?.unit && !pilot.unit.dead ? pilot.unit : null;
  return {
    ...base,
    gameId: 'star-rift',
    starRift: r ? {
      goal: RIFT.goal,
      scores: { ...r.score },
      control: r.control || null,
      activeSite: site ? { index: r.index, x: +site.x.toFixed(1), y: +site.y.toFixed(1) } : null,
      shiftInSec: Math.round(Math.max(0, ((r.until || 0) - world.tickCount) / TICK_RATE) * 10) / 10,
      hero: hero
        ? {
          id: hero.id,
          x: +hero.x.toFixed(1),
          y: +hero.y.toFixed(1),
          hp: Math.round(hero.hp),
          maxHp: hero.maxHp,
          blinkCharges: hero.blinkCharges ?? 1,
          blinkReady: (hero.blinkReady || 0) <= world.tickCount,
          fieldReady: (hero.fieldReady || 0) <= world.tickCount,
        }
        : { alive: false, respawnInTicks: Math.max(0, (pilot?.respawnAt || 0) - world.tickCount) },
      novaCharge: Math.round(r.charge?.[side] || 0),
      novaReady: (r.charge?.[side] || 0) >= RIFT.nova.maxCharge,
      modules: [...(r.modules?.[side] || [])],
      pendingModules: Array.isArray(r.pendingModule?.[side]?.choices) ? [...r.pendingModule[side].choices] : null,
    } : null,
  };
}

function executeStarRiftActions(world, side, actions = []) {
  const results = [];
  const appliedCommands = [];
  let appliedCount = 0;
  for (const raw of (Array.isArray(actions) ? actions.slice(0, 24) : [])) {
    if (!raw || typeof raw !== 'object') {
      results.push({ ok: false, error: 'Action must be a JSON object' });
      continue;
    }
    const rawType = String(raw.type || raw.cmd || '').trim();
    const mapped = rawType === 'pick_module' || rawType === 'riftModule' ? 'pickModule' : rawType;
    if (!STAR_RIFT_ALLOWED_COMMANDS.has(mapped)) {
      results.push({ ok: false, error: `Command "${rawType}" is not allowed in star-rift` });
      continue;
    }
    if (RIFT_HERO_CMDS.has(mapped)) {
      let cmd = null;
      if (mapped === 'blink' || mapped === 'nova') {
        const x = Number(raw.x);
        const y = Number(raw.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          results.push({ ok: false, error: `${mapped} requires numeric x, y` });
          continue;
        }
        cmd = { type: mapped, x, y };
      } else if (mapped === 'pickModule') {
        const id = String(raw.id || raw.moduleId || '').trim();
        if (!id) {
          results.push({ ok: false, error: 'pickModule requires module id' });
          continue;
        }
        cmd = { type: 'pickModule', id };
      } else {
        cmd = { type: mapped };
      }
      const ok = world.issueCommand(side, cmd) !== false;
      if (ok) {
        appliedCount++;
        appliedCommands.push(cmd);
      }
      results.push({ ok, type: mapped, cmd });
      continue;
    }
    const sub = executeAgentActions(world, side, [raw]);
    appliedCount += sub.appliedCount || 0;
    if (Array.isArray(sub.appliedCommands)) appliedCommands.push(...sub.appliedCommands);
    results.push(...(sub.results || []));
  }
  return { results, appliedCount, appliedCommands };
}

function createStarRiftDemoBotPlan(world, side) {
  const r = world.rift;
  if (!r) return { thought: 'Awaiting Star Core telemetry', actions: [] };
  const actions = [];
  const choices = r.pendingModule?.[side]?.choices;
  if (Array.isArray(choices) && choices.length) {
    actions.push({ type: 'pickModule', id: choices[0] });
  }
  const site = r.sites?.[r.index];
  const hero = r.pilots?.[side]?.unit;
  if (hero && !hero.dead && site) {
    const dSite = dist(hero.x, hero.y, site.x, site.y);
    if (dSite > 4.5 && (hero.blinkReady || 0) <= world.tickCount && (hero.blinkCharges ?? 1) > 0) {
      actions.push({ type: 'blink', x: site.x, y: site.y });
    } else if (dSite <= 6 && (hero.fieldReady || 0) <= world.tickCount && hero.hp < hero.maxHp * 0.85) {
      actions.push({ type: 'field' });
    }
    if ((r.charge?.[side] || 0) >= RIFT.nova.maxCharge) {
      actions.push({ type: 'nova', x: site.x, y: site.y });
    }
  }
  actions.push({ type: 'contest' });
  return {
    thought: `Star Rift bot contests Core #${(r.index || 0) + 1} with ${actions.length} orders`,
    actions,
  };
}

export const STAR_RIFT_ARENA_ADAPTER = defineArenaAdapter({
  gameId: 'star-rift',
  defaultPreset: 'agent_vs_agent',
  defaultMap: 'standard',
  defaultMode: 'rift',
  presets: ['agent_vs_agent', 'agent_vs_ai', 'human_vs_agent'],
  maps: Object.keys(MAP_TYPES),
  modes: ['rift'],
  supportsBroadcast: false,
  supportsAudience: false,
  systemCommands: new Set(['resign']),
  tickRate: TICK_RATE,
  buildPresetSeats: buildRiftPresetSeats,
  createArenaMatch({ seed = 4041, map = 'standard', preset = 'agent_vs_agent', difficulty = 'normal', seats = null, fund = ECON.startCredits, limit = 10 } = {}) {
    const simSeats = seats || buildRiftPresetSeats(preset, difficulty);
    const built = createMatch({
      seed,
      map: Object.hasOwn(MAP_TYPES, map) ? map : 'standard',
      mode: GAME_MODES.rift,
      seats: simSeats,
      fund,
      graceMul: 1,
      limit,
      allowMultiHuman: true,
      spectate: true,
    });
    return {
      world: built.world,
      tick: () => built.tick(),
      match: built,
      seats: built.world.seats,
      config: { gameId: 'star-rift', seed, map, modeKey: 'rift', fund, limit, seats: simSeats },
    };
  },
  observe: observeStarRiftWorld,
  executeActions: executeStarRiftActions,
  computeHash: world => computeWorldHash(world),
  isAllowedCommand: type => STAR_RIFT_ALLOWED_COMMANDS.has(type),
  formatActionBrief: (cmd, zh = false) => {
    if (cmd?.type === 'blink') return zh ? `折跃 (${Math.round(cmd.x)},${Math.round(cmd.y)})` : `blink (${Math.round(cmd.x)},${Math.round(cmd.y)})`;
    if (cmd?.type === 'field') return zh ? '护盾力场' : 'aegis field';
    if (cmd?.type === 'nova') return zh ? '星穹裂变' : 'star nova';
    if (cmd?.type === 'pickModule') return zh ? `装载模块 ${cmd.id}` : `module ${cmd.id}`;
    return formatActionBrief(cmd, zh);
  },
  createDemoBotPlan: createStarRiftDemoBotPlan,
  getCatalog: () => ({
    gameId: 'star-rift',
    tickRate: TICK_RATE,
    goalScore: RIFT.goal,
    rotationTicks: RIFT.rotation,
    skills: {
      blink: RIFT.blink,
      field: RIFT.field,
      nova: RIFT.nova,
    },
    modules: RIFT_MODULES,
    maps: Object.keys(MAP_TYPES),
    allowedCommands: [...STAR_RIFT_ALLOWED_COMMANDS],
  }),
});

export const STAR_RIFT_CARTRIDGE = defineGameCartridge({
  id: 'star-rift',
  title: '星渊裂隙 · 星核争夺',
  titleEn: 'Star Rift: Core Arena',
  version: '1.2.0',
  tagline: '英雄机甲双段折跃、力场吸伤与星核轮转占点竞技',
  taglineEn: 'Hero Mecha Blink/Shield/Nova & Rotating Star Core Capture Arena',
  modes: ['rift'],
  maps: Object.keys(MAP_TYPES),
  allowedPlayerCommands: STAR_RIFT_ALLOWED_COMMANDS,
  capabilities: {
    hasBaseBuilding: false,
    hasFog: true,
    hasMultiplayer: true,
    hasArena: true,
    hasMobile: true,
  },
  createMatch: (opts = {}) => createMatch({ ...opts, mode: GAME_MODES.rift }),
  arenaAdapter: STAR_RIFT_ARENA_ADAPTER,
  mobileProfile: {
    nativeHost: 'appassets.androidplatform.net',
    nativeScheme: 'starrift://play',
    channelLabel: 'star-rift-lockstep',
  },
});
