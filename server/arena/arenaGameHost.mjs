// Multi-Game Cartridge Host for Authoritative Arena Platform
// Allows `arenaManager.mjs` to host ANY registered GameCartridge (`red-alert`, `dune-rts`, future titles)
// via the formal ArenaGameAdapter contract without hardcoding game-specific units or rules.

import crypto from 'node:crypto';
import { GAME_REGISTRY } from '../../games/registry.js';
import { ROOM_STATUS } from '../shared/states.mjs';

export function makeCode(existing) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 64; i++) {
    let code = '';
    for (let k = 0; k < 4; k++) code += chars[crypto.randomInt(chars.length)];
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

export function makeToken() {
  return crypto.randomBytes(10).toString('hex');
}

export function buildWatchUrls(match, baseUrl) {
  const base = String(baseUrl || 'http://127.0.0.1:8090').replace(/\/$/, '');
  const humanSeat = match.seatMeta.find(s => s.controller === 'human');
  const gid = String(match.gameId || 'red-alert').trim().toLowerCase();
  const entry = gid === 'dune-rts' ? `${base}/examples/dune-rts/index.html` : `${base}/`;
  const gameQuery = gid && gid !== 'red-alert' ? `&game=${encodeURIComponent(gid)}` : '';
  return {
    spectateUrl: `${entry}?arena=${match.id}&seat=spectator${gameQuery}`,
    playUrl: humanSeat ? `${entry}?arena=${match.id}&seat=${humanSeat.side}${gameQuery}` : null,
    apiUrl: `${base}/api/arena/matches/${match.id}`,
    mcpUrl: `${base}/mcp`,
  };
}

export function isSeatThinking(room, s, nowMs) {
  if (room.status !== ROOM_STATUS.RUNNING || room.paused || room.match.world.winner) return false;
  if (s.controller !== 'agent' || !s.joined || s.demoBot) return false;
  if (room.match.world.eliminated?.has(s.side)) return false;
  const idleMs = nowMs - (s.lastActWallMs || room.startedAtMs || nowMs);
  return idleMs > 3500 && idleMs < 25000;
}

export function resolveArenaCartridge(registry = GAME_REGISTRY, gameId = 'red-alert') {
  const id = String(gameId || 'red-alert').trim().toLowerCase() || 'red-alert';
  const cartridge = registry.get(id);
  if (!cartridge || !cartridge.arenaAdapter) {
    throw Object.assign(new Error(`Unknown or non-arena game cartridge "${id}"`), { statusCode: 400 });
  }
  return { cartridge, adapter: cartridge.arenaAdapter };
}

export function isCustomCartridgeRoom(room) {
  return Boolean(room && room.gameId && room.gameId !== 'red-alert' && room.adapter);
}

export function createCustomCartridgeRoom({ cartridge, adapter, opts = {}, id, makeToken: tokenFn = makeToken }) {
  const preset = adapter.presets.includes(opts.preset) ? opts.preset : adapter.defaultPreset;
  const map = adapter.maps.includes(opts.map) ? opts.map : adapter.defaultMap;
  const modeKey = adapter.modes.includes(opts.modeKey) ? opts.modeKey : adapter.defaultMode;
  const difficulty = ['easy', 'normal', 'hard'].includes(opts.difficulty) ? opts.difficulty : 'normal';
  const seed = Number.isInteger(Number(opts.seed)) && Number(opts.seed) > 0
    ? Number(opts.seed)
    : 10191;
  const rawSeats = Array.isArray(opts.seats) && opts.seats.length >= 2
    ? opts.seats
    : adapter.buildPresetSeats(preset, difficulty);

  const created = adapter.createArenaMatch({
    seed,
    map,
    modeKey,
    preset,
    difficulty,
    seats: rawSeats,
    fund: opts.fund,
    limit: opts.limit,
  });

  const seatMeta = created.seats.map((ws, idx) => {
    const src = rawSeats[idx] || {};
    const controller = src.controller || (ws.role === 'ai' ? 'ai' : 'agent');
    return {
      side: ws.side,
      slot: ws.slot || (idx + 1),
      controller,
      role: ws.role,
      faction: ws.faction || ws.side,
      team: ws.team || (idx + 1),
      color: ws.color || ws.side,
      doctrine: null,
      agentName: String(src.agentName || (controller === 'ai' ? `Built-in AI (${difficulty})` : `Agent (${ws.side})`)).trim().slice(0, 32),
      token: tokenFn(),
      joined: controller !== 'agent',
      demoBot: false,
      demoMem: {},
      nextDemoTick: 15 + idx * 15,
      demoIntervalTicks: 45,
      lastActionTick: -1,
      actionCount: 0,
    };
  });

  return {
    id,
    gameId: cartridge.id,
    cartridge,
    adapter,
    title: String(opts.title || `${cartridge.titleEn} · ${map}`).slice(0, 60),
    preset,
    status: ROOM_STATUS.WAITING,
    paused: false,
    speed: [0.5, 1, 2, 4].includes(Number(opts.speed)) ? Number(opts.speed) : 1,
    effectiveSpeed: [0.5, 1, 2, 4].includes(Number(opts.speed)) ? Number(opts.speed) : 1,
    autoPace: opts.autoPace !== false,
    minPaceSpeed: 0.45,
    stepMode: !!opts.stepMode,
    config: created.config,
    series: opts.series
      ? { gameNo: Number(opts.series.gameNo) || 1, winsByTeam: { 1: 0, 2: 0, ...(opts.series.winsByTeam || {}) } }
      : { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
    _seriesCounted: false,
    audienceEnabled: false,
    suddenDeathEnabled: false,
    _latestIntents: new Map(),
    match: created.match,
    seatMeta,
    seatBySide: new Map(seatMeta.map(s => [s.side, s])),
    cmdSeq: 0,
    thoughtSeq: 0,
    commandLog: [],
    pendingBundleCmds: [],
    thoughts: [],
    pendingBundleThoughts: [],
    lastBroadcastTick: 0,
    createdAt: Date.now(),
    loopTimer: null,
  };
}

export function advanceCustomCartridgeRoom(room, count = 1, onDemoAction = null) {
  const w = room.match.world;
  const steps = Math.max(0, Math.min(600, Math.floor(count)));
  for (let i = 0; i < steps; i++) {
    if (w.winner) break;
    if (room.status === ROOM_STATUS.RUNNING && !room.paused && typeof room.adapter.createDemoBotPlan === 'function') {
      for (const seat of room.seatMeta) {
        if (!seat.demoBot || w.eliminated?.has(seat.side)) continue;
        if (w.tickCount < seat.nextDemoTick) continue;
        seat.nextDemoTick = w.tickCount + (seat.demoIntervalTicks || 45);
        const plan = room.adapter.createDemoBotPlan(w, seat.side, seat.demoMem);
        if (plan?.actions?.length) onDemoAction?.(seat, plan);
      }
    }
    room.match.tick();
    if (w.winner) break;
  }
  return w.tickCount;
}

export function buildRematchSpec(room, { swapFactions = false, rotateMap = false, defaultMaps = null } = {}) {
  const maps = Array.isArray(room.adapter?.maps) && room.adapter.maps.length
    ? room.adapter.maps
    : (Array.isArray(defaultMaps) && defaultMaps.length ? defaultMaps : [room.config?.map || 'standard']);
  const curIdx = maps.indexOf(room.config?.map);
  const nextMap = rotateMap ? maps[(curIdx >= 0 ? curIdx + 1 : 0) % maps.length] : (room.config?.map || maps[0]);
  const isRedBlue = room.seatMeta.every(s => s.faction === 'player' || s.faction === 'enemy');
  const shouldSwapControllers = swapFactions && !isRedBlue && room.seatMeta.length === 2;
  const demoBotSides = new Set();
  const nextSeats = room.seatMeta.map((s, idx) => {
    const src = shouldSwapControllers ? room.seatMeta[1 - idx] : s;
    const srcCfg = room.config?.seats?.[shouldSwapControllers ? 1 - idx : idx];
    const nextFac = (swapFactions && isRedBlue) ? (s.faction === 'enemy' ? 'player' : 'enemy') : s.faction;
    const nextCol = (swapFactions && isRedBlue && (s.color === 'player' || s.color === 'enemy'))
      ? (s.color === 'player' ? 'enemy' : 'player')
      : s.color;
    if (src.demoBot) demoBotSides.add(s.side);
    return {
      side: s.side,
      role: src.role,
      controller: src.controller,
      difficulty: srcCfg?.difficulty || 'normal',
      faction: nextFac,
      team: s.team,
      color: nextCol,
      spawn: Number.isInteger(srcCfg?.spawn) ? srcCfg.spawn : 0,
      agentName: src.demoBot ? undefined : src.agentName,
    };
  });
  return { nextMap, nextSeats, demoBotSides };
}

export function serializeCustomCartridgeSummary(room, urls) {
  const w = room.match.world;
  const tickRate = room.adapter.tickRate || 30;
  const secs = Math.floor((w.tickCount || 0) / tickRate);
  return {
    id: room.id,
    gameId: room.gameId,
    title: room.title,
    preset: room.preset,
    status: room.status,
    paused: room.paused,
    speed: room.speed,
    effectiveSpeed: room.effectiveSpeed ?? room.speed,
    stepMode: room.stepMode,
    tick: w.tickCount,
    clock: `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`,
    winner: w.winner || null,
    hash: room.adapter.computeHash(w),
    map: room.config?.map || room.adapter.defaultMap,
    modeKey: room.config?.modeKey || room.adapter.defaultMode,
    seed: room.config?.seed || 10191,
    series: room.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
    seats: room.seatMeta.map(s => ({
      side: s.side,
      slot: s.slot,
      controller: s.controller,
      role: s.role,
      faction: s.faction,
      team: s.team,
      color: s.color,
      agentName: s.agentName,
      joined: s.joined,
      demoBot: s.demoBot,
      actionCount: s.actionCount,
      credits: Math.floor(w.credits?.[s.side] || 0),
    })),
    urls,
  };
}
