// Red Alert: Future War — Official Game Cartridge & Arena Adapter
// Wraps the deterministic Red Alert simulation behind the reusable Platform Cartridge Contract.

import { defineGameCartridge, defineArenaAdapter } from '../../packages/platform-core/index.js';
import { GAME_MODES, MAP_TYPES, TICK_RATE, ECON, resolveModeKey } from '../../src/config.js';
import { createMatch } from '../../src/sim/match.js';
import { computeWorldHash } from '../../src/sim/lockstep.js';
import { sanitizeMutators } from '../../src/sim/mutators.js';
import { PAINTS } from '../../src/sim/roster.js';
import { PLAYER_ALLOWED_COMMANDS, isPlayerAllowedCommand } from '../../src/sim/commandHandlers.js';
import {
  getAgentCatalog,
  observeWorldForSide,
  executeAgentActions,
  formatActionBrief,
} from '../../src/sim/agentProtocol.js';

const PAINT_KEYS = Object.keys(PAINTS);
const ARENA_PRESETS = ['human_vs_agent', 'agent_vs_agent', 'agent_vs_ai', 'coop_2v2', 'ffa_4p', 'human_ffa_4p'];
const SYSTEM_CMDS = new Set(['audienceDrop', 'audienceMutator', 'audienceSupport', 'suddenDeath', 'resign']);

function buildPresetSeats(preset = 'agent_vs_agent', difficulty = 'normal') {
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
      { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
      { controller: 'agent', role: 'human', faction: 'player', team: 3, color: PAINT_KEYS[2], difficulty: diff, spawn: 0, agentName: 'Gold Agent…' },
      { controller: 'agent', role: 'human', faction: 'enemy', team: 4, color: PAINT_KEYS[3], difficulty: diff, spawn: 0, agentName: 'Jade Agent…' },
    ];
  }
  if (preset === 'human_ffa_4p') {
    return [
      { controller: 'human', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Human Commander' },
      { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
      { controller: 'agent', role: 'human', faction: 'player', team: 3, color: PAINT_KEYS[2], difficulty: diff, spawn: 0, agentName: 'Gold Agent…' },
      { controller: 'agent', role: 'human', faction: 'enemy', team: 4, color: PAINT_KEYS[3], difficulty: diff, spawn: 0, agentName: 'Jade Agent…' },
    ];
  }
  return [
    { controller: 'agent', role: 'human', faction: 'player', team: 1, color: PAINT_KEYS[0], difficulty: diff, spawn: 0, agentName: 'Blue Agent…' },
    { controller: 'agent', role: 'human', faction: 'enemy', team: 2, color: PAINT_KEYS[1], difficulty: diff, spawn: 0, agentName: 'Red Agent…' },
  ];
}

export const RED_ALERT_ARENA_ADAPTER = defineArenaAdapter({
  gameId: 'red-alert',
  defaultPreset: 'agent_vs_agent',
  defaultMap: 'standard',
  defaultMode: 'classic',
  presets: ARENA_PRESETS,
  maps: Object.keys(MAP_TYPES),
  modes: Object.keys(GAME_MODES).filter(k => !GAME_MODES[k].campaign && !GAME_MODES[k].survival),
  supportsBroadcast: true,
  supportsAudience: true,
  systemCommands: SYSTEM_CMDS,
  tickRate: TICK_RATE,
  buildPresetSeats,
  createArenaMatch({ seed = 2333, map = 'standard', modeKey = 'classic', seats = null, fund = ECON.startCredits, limit = 20, mutators = [] } = {}) {
    const resolvedMode = resolveModeKey(modeKey || 'classic');
    const mode = GAME_MODES[resolvedMode] || GAME_MODES.classic;
    const simSeats = seats || buildPresetSeats('agent_vs_agent', 'normal');
    const built = createMatch({
      seed,
      map: Object.hasOwn(MAP_TYPES, map) ? map : 'standard',
      mode,
      seats: simSeats,
      fund,
      graceMul: 1,
      limit,
      allowMultiHuman: true,
      spectate: true,
      mutators: sanitizeMutators(mutators),
    });
    return {
      world: built.world,
      tick: () => built.tick(),
      match: built,
      seats: built.world.seats,
      config: { gameId: 'red-alert', seed, map, modeKey: resolvedMode, fund, limit, seats: simSeats, mutators },
    };
  },
  observe: (world, side, opts = {}) => observeWorldForSide(world, side, opts),
  executeActions: (world, side, actions) => executeAgentActions(world, side, actions),
  computeHash: world => computeWorldHash(world),
  isAllowedCommand: type => isPlayerAllowedCommand(type),
  formatActionBrief: (cmd, zh = false) => formatActionBrief(cmd, zh),
  getCatalog: () => ({ gameId: 'red-alert', ...getAgentCatalog() }),
});

export const RED_ALERT_CARTRIDGE = defineGameCartridge({
  id: 'red-alert',
  title: '未来战争 · 经典红警',
  titleEn: 'Future War: Red Alert',
  version: '1.2.0',
  tagline: '离线 3D 红警风格即时战略、剧情战役与肉鸽无尽生存',
  taglineEn: 'Offline 3D Red Alert RTS, 6-Act Campaign & Roguelike Endless Survival',
  modes: Object.keys(GAME_MODES),
  maps: Object.keys(MAP_TYPES),
  allowedPlayerCommands: PLAYER_ALLOWED_COMMANDS,
  capabilities: {
    hasBaseBuilding: true,
    hasFog: true,
    hasMultiplayer: true,
    hasArena: true,
    hasMobile: true,
  },
  createMatch,
  arenaAdapter: RED_ALERT_ARENA_ADAPTER,
  mobileProfile: {
    nativeHost: 'appassets.androidplatform.net',
    nativeScheme: 'futurewar://play',
    channelLabel: 'future-war-lockstep',
  },
});
