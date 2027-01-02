// Red Alert Agent Arena Core — Authoritative Deterministic Match Manager, Demo API Bot & MCP Dispatcher
// Zero external dependencies. Runs identically inside HTTP/WS server (`agent-server.mjs`)
// or standalone headless stdio MCP server (`mcp-server.mjs`).

import crypto from 'node:crypto';
import { GAME_MODES, MAP_TYPES, TICK_RATE, ECON, UNITS, resolveModeKey } from '../../src/config.js';
import { createMatch } from '../../src/sim/match.js';
import { computeWorldHash } from '../../src/sim/lockstep.js';
import { sanitizeMutators } from '../../src/sim/mutators.js';
import { factionDoctrines, SUB_FACTIONS } from '../../src/sim/doctrines.js';
import { OBJECTIVE_REWARDS } from '../../src/sim/battleObjectives.js';
import { createBroadcastCasterState, evaluateBroadcastBeats } from './broadcastCaster.mjs';
import { PAINTS } from '../../src/sim/roster.js';
import { createViewerMemoryStore } from '../../src/sim/viewerMemory.js';
import {
  createRoomAudienceState,
  tickRoomAudience,
  handleAudienceEvent,
  settleRoomAudienceOnMatchEnd,
  serializeAudienceState,
  emitAnchorLine,
  buildBroadcastBrief,
} from './arenaAudience.mjs';
import {
  createBroadcastDirectorState,
  tickBroadcastDirector,
  waitForDirectorBeat,
  flushDirectorWaiters,
  formatHighlightChapters,
} from './arenaDirector.mjs';
import { createLeaderboardStore } from './arenaLeaderboardStore.mjs';
import {
  getAgentCatalog,
  observeWorldForSide,
  executeAgentActions,
  formatActionBrief,
} from '../../src/sim/agentProtocol.js';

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

import { decideDemoBotActions } from './arenaDemoBot.mjs';
import { MCP_PROTOCOL_VERSION, MCP_TOOLS, callMcpTool, handleMcpJsonRpc } from './arenaMcp.mjs';
import { ROOM_STATUS } from '../shared/states.mjs';

export function createArenaManager({ onBundle = null, onMatchUpdate = null, onAnchorVoice = null, ttsService = null, baseUrlProvider = null, viewerStore = null, onPersistViewers = null, onFlushViewers = null, leaderboardStore = null, onPersistLeaderboard = null, onFlushLeaderboard = null, maxActiveMatches = 12 } = {}) {
  const matches = new Map();
  const activeMatchCap = Math.max(1, Math.min(128, Math.floor(Number(maxActiveMatches) || 12)));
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
    if (room.status !== ROOM_STATUS.RUNNING || room.paused || room.match.world.winner) return false;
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
    if (room.status !== ROOM_STATUS.RUNNING || room.paused) return;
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
        room.status = ROOM_STATUS.ENDED;
        recordSeriesWinIfEnded(room);
        break;
      }
      runDemoBotsIfDue(room);
      room.match.tick();
      tickRoomAudience(room, audCtx);
      tickBroadcastDirector(room);
      if (w.winner) {
        room.status = ROOM_STATUS.ENDED;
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
    if (room.stepMode || room.status !== ROOM_STATUS.RUNNING) return;
    room.lastStepMs = Date.now();
    room.startedAtMs = room.startedAtMs || room.lastStepMs;
    room.tickAccum = 0;
    room.loopTimer = setInterval(() => {
      if (room.status !== ROOM_STATUS.RUNNING) {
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
      if (w.winner && room.status !== ROOM_STATUS.ENDED) {
        room.status = ROOM_STATUS.ENDED;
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
    const staleBefore = Date.now() - 20 * 60 * 1000, idleRunBefore = Date.now() - 30 * 60 * 1000;
    for (const r of [...matches.values()]) {
      const lastAct = Math.max(r.createdAt || 0, ...r.seatMeta.map(s => s.lastActWallMs || 0));
      const stale = (r.status === ROOM_STATUS.WAITING && (r.createdAt || 0) < staleBefore)
        || (r.status === ROOM_STATUS.RUNNING && r.paused && (r.pausedAtMs || r.createdAt || 0) < staleBefore)
        || (r.status === ROOM_STATUS.RUNNING && !r.showrunnerOwned && lastAct < idleRunBefore && r.tickCount === 0);
      if (stale) { stopLoop(r); r.status = ROOM_STATUS.DELETED; flushDirectorWaiters(r, 'ROOM_CLOSED'); matches.delete(r.id); }
    }
    const activeCount = [...matches.values()].filter(r => r.status === ROOM_STATUS.WAITING || r.status === ROOM_STATUS.RUNNING).length;
    if (activeCount >= activeMatchCap) {
      throw Object.assign(new Error(`Active match limit reached (${activeMatchCap})`), { statusCode: 429 });
    }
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
      status: ROOM_STATUS.WAITING,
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
    const endedRooms = [...matches.values()].filter(r => r.status === ROOM_STATUS.ENDED).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    while (endedRooms.length >= 6) {
      const old = endedRooms.shift();
      if (old) {
        stopLoop(old);
        old.status = ROOM_STATUS.DELETED;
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
    const rooms = [...matches.values()].filter(r => r.status !== ROOM_STATUS.DELETED).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return rooms.find(r => r.status === ROOM_STATUS.RUNNING)
      || rooms.find(r => r.status === ROOM_STATUS.WAITING)
      || rooms[0]
      || null;
  }

  function joinSeat(matchId, { side = null, agentName = null, name = null, controller = 'agent', token = null } = {}) {
    const room = getMatchRoom(matchId);
    if (!room || room.status === ROOM_STATUS.DELETED) throw Object.assign(new Error(`Match "${matchId}" not found`), { statusCode: 404 });
    if (room.status === ROOM_STATUS.ENDED || room.match.world.winner) throw new Error(`Match "${room.id}" already ended`);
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
    seat.lastActWallMs = Date.now();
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
    if (room.status === ROOM_STATUS.ENDED) return serializeMatchSummary(room);
    room.status = ROOM_STATUS.RUNNING;
    room.paused = false;
    emitBundle(room, true);
    startLoop(room);
    onMatchUpdate?.(room);
    return serializeMatchSummary(room);
  }

  function observe(matchId, { side = null, fullVision = false, token = null, isAdmin = true } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw Object.assign(new Error(`Match "${matchId}" not found`), { statusCode: 404 });
    const w = room.match.world;
    const targetSide = side && w.sides[side] ? side : room.seatMeta[0].side;
    const obsSeat = room.seatBySide.get(targetSide);
    if (token) {
      const tokSeat = room.seatMeta.find(s => s.token && s.token === token);
      if (tokSeat && tokSeat.side !== targetSide) throw Object.assign(new Error('Seat token cannot observe opponent side'), { statusCode: 403 });
    }
    if (!isAdmin && obsSeat?.joined && obsSeat.token && !obsSeat.demoBot && room.status === ROOM_STATUS.RUNNING && token !== obsSeat.token) {
      throw Object.assign(new Error('Seat token required to observe active agent seat'), { statusCode: 401 });
    }
    const allowFull = !!fullVision && (isAdmin || room.status === ROOM_STATUS.ENDED);
    if (obsSeat && obsSeat.controller === 'agent' && !obsSeat.demoBot && !obsSeat.lastActWallMs) obsSeat.lastActWallMs = Date.now();
    const obs = observeWorldForSide(w, targetSide, { fullVision: allowFull });
    return {
      matchId: room.id, status: room.status, paused: room.paused,
      speed: room.speed, effectiveSpeed: room.effectiveSpeed ?? room.speed, stepMode: room.stepMode,
      ...obs,
    };
  }

  function submitActions(matchId, { side, token = null, actions = [], thought = '', thoughtZh = '', advanceTicks: reqAdvance = 0, deferBroadcast = false } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw Object.assign(new Error(`Match "${matchId}" not found`), { statusCode: 404 });
    const seat = room.seatBySide.get(side);
    if (!seat) throw Object.assign(new Error(`Unknown side "${side}"`), { statusCode: 404 });
    if (seat.role === 'ai') throw new Error(`Seat "${side}" is controlled by Built-in AI`);
    if (seat.joined && seat.token && !seat.demoBot && token !== seat.token) {
      throw Object.assign(new Error('Invalid or missing seat token'), { statusCode: 401 });
    }

    const w = room.match.world;
    if (w.winner || room.status === ROOM_STATUS.ENDED || room.status === ROOM_STATUS.DELETED) {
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
    if (room.status === ROOM_STATUS.WAITING) {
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

  function controlMatch(matchId, { action, speed, ticks = 30, side = null, agentName = null, swapFactions = false, rotateMap = false, token = null, isAdmin = true } = {}) {
    const room = getMatchRoom(matchId);
    if (!room) throw Object.assign(new Error(`Match "${matchId}" not found`), { statusCode: 404 });
    const w = room.match.world;

    if (action === 'start') return startMatchRoom(matchId);
    if (action === 'pause') {
      if (!room.paused) room.pausedAtMs = Date.now();
      room.paused = true;
      emitBundle(room, true);
      onMatchUpdate?.(room);
      return serializeMatchSummary(room);
    }
    if (action === 'resume') {
      if (room.status === ROOM_STATUS.WAITING) startMatchRoom(matchId);
      if (room.paused && room.pausedAtMs) {
        const pausedDelta = Math.max(0, Date.now() - room.pausedAtMs);
        for (const s of room.seatMeta) if (s.lastActWallMs) s.lastActWallMs += pausedDelta;
      }
      room.pausedAtMs = 0;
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
      if (room.status === ROOM_STATUS.WAITING) room.status = ROOM_STATUS.RUNNING;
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
      const targetSeat = room.seatBySide.get(side);
      if (targetSeat?.joined && targetSeat.token && !targetSeat.demoBot && ((token && token !== targetSeat.token) || (!isAdmin && token !== targetSeat.token))) {
        throw Object.assign(new Error('Unauthorized resign: seat token required'), { statusCode: 401 });
      }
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
      room.status = ROOM_STATUS.DELETED;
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
    if (!room || room.status === ROOM_STATUS.DELETED) return { deleted: true, wakeReason: 'ROOM_CLOSED', waitedMs: 0 };
    const wake = await waitForDirectorBeat(room, opts);
    if (room.status === ROOM_STATUS.DELETED || !matches.has(room.id)) {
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

export { decideDemoBotActions, MCP_PROTOCOL_VERSION, MCP_TOOLS, callMcpTool, handleMcpJsonRpc, formatActionBrief, ROOM_STATUS };
