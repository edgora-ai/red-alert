// Dune: Spice Frontier — Independent 2nd Game Cartridge & Arena Adapter
// Strictly ZERO imports from Red Alert (`games/red-alert`, `src/sim`, `src/data`, `src/config`).
// Demonstrates true platform reuse across completely distinct RTS titles on the same MCP/REST Arena!

import { defineGameCartridge, defineArenaAdapter, dist } from '../../packages/platform-core/index.js';
import { createDuneMatch, DUNE_TICK_RATE, DUNE_MAP_W, DUNE_MAP_H } from '../../examples/dune-rts/duneSim.js';
import { DUNE_UNITS, DUNE_BUILDINGS, DUNE_FACTIONS, DUNE_TILES } from '../../examples/dune-rts/duneData.js';

export const DUNE_ALLOWED_COMMANDS = new Set([
  'move',
  'attack',
  'train',
  'recall_crawlers',
  'deploy_thumper',
  'resign',
]);

const DUNE_ALIASES = {
  attackmove: 'move',
  attack_move: 'move',
  produce: 'train',
  build: 'train',
  recall: 'recall_crawlers',
  thumper: 'deploy_thumper',
};

function buildDunePresetSeats(preset = 'agent_vs_agent', difficulty = 'normal') {
  if (preset === 'agent_vs_ai') {
    return [
      { side: 'atreides', slot: 1, controller: 'agent', role: 'human', faction: 'atreides', team: 1, color: 'atreides', difficulty, agentName: 'Atreides Agent…' },
      { side: 'harkonnen', slot: 2, controller: 'ai', role: 'ai', faction: 'harkonnen', team: 2, color: 'harkonnen', difficulty, agentName: 'Harkonnen AI' },
    ];
  }
  if (preset === 'human_vs_agent') {
    return [
      { side: 'atreides', slot: 1, controller: 'human', role: 'human', faction: 'atreides', team: 1, color: 'atreides', difficulty, agentName: 'Human Commander' },
      { side: 'harkonnen', slot: 2, controller: 'agent', role: 'human', faction: 'harkonnen', team: 2, color: 'harkonnen', difficulty, agentName: 'Harkonnen Agent…' },
    ];
  }
  return [
    { side: 'atreides', slot: 1, controller: 'agent', role: 'human', faction: 'atreides', team: 1, color: 'atreides', difficulty, agentName: 'Atreides Agent…' },
    { side: 'harkonnen', slot: 2, controller: 'agent', role: 'human', faction: 'harkonnen', team: 2, color: 'harkonnen', difficulty, agentName: 'Harkonnen Agent…' },
  ];
}

function isEntitySeenByDuneSide(world, side, target) {
  for (const e of world.entities.values()) {
    if (e.dead || e.side !== side) continue;
    const sight = e.sight || world.defOf(e)?.sight || 6;
    if (dist(e.x, e.y, target.x, target.y) <= sight) return true;
  }
  return false;
}

function observeDuneWorld(world, side = 'atreides', { fullVision = false } = {}) {
  const me = world.sides?.[side] ? side : 'atreides';
  const myUnits = [];
  const myBuildings = [];
  const visibleEnemyUnits = [];
  const visibleEnemyBuildings = [];
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    if (e.side === me) {
      if (e.kind === 'unit') {
        myUnits.push({
          id: e.id, type: e.type, x: +e.x.toFixed(1), y: +e.y.toFixed(1),
          hp: Math.round(e.hp), maxHp: e.maxHp, load: e.load || 0, order: e.order?.type || 'idle',
        });
      } else {
        myBuildings.push({
          id: e.id, type: e.type, x: +e.x.toFixed(1), y: +e.y.toFixed(1),
          hp: Math.round(e.hp), maxHp: e.maxHp,
        });
      }
    } else if (fullVision || isEntitySeenByDuneSide(world, me, e)) {
      const brief = {
        id: e.id, side: e.side, type: e.type, x: +e.x.toFixed(1), y: +e.y.toFixed(1),
        hp: Math.round(e.hp), maxHp: e.maxHp,
      };
      if (e.kind === 'unit') visibleEnemyUnits.push(brief);
      else visibleEnemyBuildings.push(brief);
    }
  }
  return {
    gameId: 'dune-rts',
    tick: world.tickCount,
    clock: `${String(Math.floor(world.tickCount / DUNE_TICK_RATE / 60)).padStart(2, '0')}:${String(Math.floor(world.tickCount / DUNE_TICK_RATE) % 60).padStart(2, '0')}`,
    side: me,
    faction: me,
    map: { type: 'arrakis_basin', width: world.w, height: world.h },
    winner: world.winner || null,
    economy: { credits: Math.floor(world.credits?.[me] || 0), harvested: world.stats?.[me]?.harvested || 0 },
    environment: {
      seismic: Math.round(world.seismic || 0),
      wormBreaches: world.wormBreaches || 0,
      thumperActive: Boolean(world.thumper),
    },
    myBuildings,
    myUnits,
    visibleEnemies: {
      units: visibleEnemyUnits,
      buildings: visibleEnemyBuildings,
      totalVisible: visibleEnemyUnits.length + visibleEnemyBuildings.length,
    },
    stats: world.stats?.[me] || { kills: 0, lost: 0, harvested: 0 },
  };
}

function normalizeDuneAction(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Action must be a JSON object' };
  const rawType = String(raw.type || raw.cmd || '').trim();
  if (!rawType) return { error: 'Missing action.type' };
  const lower = rawType.toLowerCase();
  const mapped = DUNE_ALIASES[lower] || lower;
  if (!DUNE_ALLOWED_COMMANDS.has(mapped)) {
    return { error: `Command "${rawType}" is not allowed in dune-rts` };
  }
  if (mapped === 'train') {
    const unitType = String(raw.unitType || raw.item || raw.unit || '').trim();
    if (!Object.hasOwn(DUNE_UNITS, unitType)) return { error: `Unknown dune unit "${unitType}"` };
    return { cmd: { type: 'train', unitType } };
  }
  if (mapped === 'move') {
    const ids = Array.isArray(raw.ids) ? raw.ids.map(Number).filter(Number.isFinite) : [];
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!ids.length || !Number.isFinite(x) || !Number.isFinite(y)) {
      return { error: 'move requires ids[], x, y' };
    }
    return { cmd: { type: 'move', ids, x, y, attackMove: rawType.toLowerCase().includes('attack') || !!raw.attackMove } };
  }
  if (mapped === 'attack') {
    const ids = Array.isArray(raw.ids) ? raw.ids.map(Number).filter(Number.isFinite) : [];
    const targetId = Number(raw.targetId);
    if (!ids.length || !Number.isFinite(targetId)) return { error: 'attack requires ids[] and targetId' };
    return { cmd: { type: 'attack', ids, targetId } };
  }
  if (mapped === 'deploy_thumper') {
    const x = Number(raw.x ?? 24);
    const y = Number(raw.y ?? 15);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { error: 'deploy_thumper requires numeric x, y' };
    return { cmd: { type: 'deploy_thumper', x, y } };
  }
  return { cmd: { type: mapped } };
}

function executeDuneActions(world, side, actions = []) {
  const results = [];
  let appliedCount = 0;
  for (const raw of (Array.isArray(actions) ? actions.slice(0, 24) : [])) {
    const norm = normalizeDuneAction(raw);
    if (norm.error) {
      results.push({ ok: false, error: norm.error });
      continue;
    }
    let ok = false;
    if (norm.cmd.type === 'resign') {
      if (world.sides?.[side] && !world.eliminated.has(side)) {
        for (const e of [...world.entities.values()]) {
          if (e.side === side) world.killEntity(e);
        }
        world.eliminated.add(side);
        world.winner = side === 'atreides' ? 'harkonnen' : 'atreides';
        ok = true;
      }
    } else {
      ok = world.issueCommand(side, norm.cmd) !== false;
    }
    if (ok) appliedCount++;
    results.push({ ok, type: norm.cmd.type, cmd: norm.cmd });
  }
  return { results, appliedCount };
}

function createDuneDemoBotPlan(world, side) {
  const actions = [];
  const credits = world.credits?.[side] || 0;
  if ((world.seismic || 0) >= 75) {
    actions.push({ type: 'recall_crawlers' });
  }
  if (credits >= DUNE_UNITS.sonic_tank.cost) {
    actions.push({ type: 'train', unitType: 'sonic_tank' });
  } else if (credits >= DUNE_UNITS.raider_buggy.cost) {
    actions.push({ type: 'train', unitType: 'raider_buggy' });
  }
  const combatIds = [...world.entities.values()]
    .filter(e => !e.dead && e.kind === 'unit' && e.side === side && (DUNE_UNITS[e.type]?.dmg || 0) > 0)
    .map(e => e.id);
  if (combatIds.length >= 3) {
    const enemyBase = side === 'atreides' ? { x: 42, y: 24 } : { x: 5, y: 5 };
    actions.push({ type: 'move', ids: combatIds, x: enemyBase.x, y: enemyBase.y, attackMove: true });
  }
  return { thought: actions.length ? `Dune bot executes ${actions.length} tactical orders` : 'Harvesting spice', actions };
}

export const DUNE_ARENA_ADAPTER = defineArenaAdapter({
  gameId: 'dune-rts',
  defaultPreset: 'agent_vs_agent',
  defaultMap: 'arrakis_basin',
  defaultMode: 'spice_skirmish',
  presets: ['agent_vs_agent', 'agent_vs_ai', 'human_vs_agent'],
  maps: ['arrakis_basin'],
  modes: ['spice_skirmish'],
  supportsBroadcast: false,
  supportsAudience: false,
  systemCommands: new Set(['resign']),
  tickRate: DUNE_TICK_RATE,
  buildPresetSeats: buildDunePresetSeats,
  createArenaMatch({ seed = 10191, preset = 'agent_vs_agent', difficulty = 'normal', seats = null, fund = null } = {}) {
    const seatList = seats || buildDunePresetSeats(preset, difficulty);
    const aiSides = seatList.filter(s => s.role === 'ai').map(s => s.side);
    const world = createDuneMatch({ seed, aiSides, localSide: seatList[0]?.side || 'atreides' });
    if (Number.isFinite(Number(fund)) && Number(fund) > 0) {
      for (const s of Object.keys(world.credits)) world.credits[s] = Number(fund);
    }
    // Expose `.seats` array compatible with ArenaManager seat metadata
    world.seats = seatList.map((s, i) => ({
      side: s.side || (i === 0 ? 'atreides' : 'harkonnen'),
      slot: i + 1,
      role: s.role === 'ai' ? 'ai' : 'human',
      faction: s.faction || (i === 0 ? 'atreides' : 'harkonnen'),
      team: s.team || (i + 1),
      color: s.color || (i === 0 ? 'atreides' : 'harkonnen'),
      difficulty: s.difficulty || difficulty,
    }));
    return {
      world,
      tick: () => world.tick(),
      match: { world, tick: () => world.tick() },
      seats: world.seats,
      config: { gameId: 'dune-rts', seed, map: 'arrakis_basin', modeKey: 'spice_skirmish', seats: world.seats },
    };
  },
  observe: observeDuneWorld,
  executeActions: executeDuneActions,
  computeHash: world => world.stateHash(),
  isAllowedCommand: type => DUNE_ALLOWED_COMMANDS.has(type),
  formatActionBrief: cmd => (cmd?.type === 'train' ? `train ${cmd.unitType}` : String(cmd?.type || 'action')),
  createDemoBotPlan: createDuneDemoBotPlan,
  getCatalog: () => ({
    gameId: 'dune-rts',
    mapSize: { width: DUNE_MAP_W, height: DUNE_MAP_H },
    tickRate: DUNE_TICK_RATE,
    factions: DUNE_FACTIONS,
    tiles: DUNE_TILES,
    units: DUNE_UNITS,
    buildings: DUNE_BUILDINGS,
    allowedCommands: [...DUNE_ALLOWED_COMMANDS],
  }),
});

export const DUNE_RTS_CARTRIDGE = defineGameCartridge({
  id: 'dune-rts',
  title: '沙丘：香料前线',
  titleEn: 'Dune: Spice Frontier',
  version: '1.0.0',
  tagline: '基于纯 L1/L2 引擎底座构建的独立沙丘 3D RTS 卡带（香料采收 + 震动沙虫 + 声波坦克）',
  taglineEn: 'Independent 3D Dune RTS Cartridge on Pure L1/L2 Platform Core (Spice, Sandworms & Sonic Tanks)',
  modes: ['spice_skirmish'],
  maps: ['arrakis_basin'],
  allowedPlayerCommands: DUNE_ALLOWED_COMMANDS,
  capabilities: {
    hasBaseBuilding: false,
    hasFog: true,
    hasMultiplayer: true,
    hasArena: true,
    hasMobile: false,
  },
  createMatch: createDuneMatch,
  arenaAdapter: DUNE_ARENA_ADAPTER,
});
