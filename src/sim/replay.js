// PR #19 确定性战局录像回放与分享码引擎（纯模拟层，零 DOM 依赖）
// 基于 seed + 初始配置 + 真人指令流（每局仅 1~6 KB），100% 比特级复现整局战斗，支持任意时间轴跳转、0.5×~8× 倍速与 FW1: 分享码导入导出。

import { GAME_MODES, TICK_RATE } from '../config.js';
import { createMatch } from './match.js';
import { Commander } from './ai.js';

export const REPLAY_VERSION = 1;
export const REPLAY_PREFIX = 'FW1:';
const REPLAY_STORAGE_KEY = 'fw-replays-v1';
const MAX_STORED_REPLAYS = 5;

function clonePlain(v) {
  return JSON.parse(JSON.stringify(v));
}

function resolveModeKey(mode) {
  for (const [k, v] of Object.entries(GAME_MODES)) {
    if (v === mode || v.name === mode?.name) return k;
  }
  return 'classic';
}

function toBase64Url(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64url');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(code, 'base64url').toString('utf8');
  }
  let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function formatClock(ticks) {
  const secs = Math.max(0, Math.floor(ticks / TICK_RATE));
  return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
}

// 挂载到任意对局 world 上，无侵入录制全部真人席有效命令（AI 与导演脚本严格确定性重算，无需录制）
export function attachReplayRecorder(match, config = {}) {
  const w = match.world;
  const modeKey = config.modeKey || resolveModeKey(w.mode);
  const seats = w.seats.map(({ slot, role, difficulty, faction, team, color, spawn, name }) => ({
    slot, role, difficulty, faction, team, color, spawn, ...(name ? { name } : {}),
  }));
  const cfg = {
    seed: config.seed ?? w.seed ?? 2333,
    map: config.map || w.mapType || 'standard',
    modeKey,
    seats,
    allowMultiHuman: !!(config.allowMultiHuman || w.multiHuman),
    fund: config.fund ?? 5000,
    graceMul: config.graceMul ?? w.graceMul ?? 1,
    limit: config.limit ?? (w.timeLimit ? Math.round(w.timeLimit / (60 * TICK_RATE)) : 0),
    mission: config.mission || w.campaignState?.missionId || null,
    dailyChallenge: config.dailyChallenge || w.dailyChallenge ? clonePlain(config.dailyChallenge || w.dailyChallenge) : null,
    talents: (config.talents || w.appliedTalents) && !(config.dailyChallenge || w.dailyChallenge)
      ? clonePlain(config.talents || w.appliedTalents) : null,
    doctrine: !(config.dailyChallenge || w.dailyChallenge)
      ? (config.doctrine ?? w.subFaction?.player?.id ?? null) : null,
    mutators: !(config.dailyChallenge || w.dailyChallenge)
      ? [...(config.mutators || w.mutators || [])] : [],
    campaignProfile: (config.campaignProfile || w.campaignProfile)
      ? clonePlain(config.campaignProfile || w.campaignProfile) : null,
  };
  const commands = [];
  const takeovers = [];
  const origIssue = w.issueCommand.bind(w);
  let active = true;

  w.issueCommand = (side, cmd) => {
    const ok = origIssue(side, cmd);
    if (active && ok !== false && w.isHumanSeat(side) && cmd) {
      commands.push([w.tickCount, side, clonePlain(cmd)]);
    }
    return ok;
  };

  return {
    config: cfg,
    commands,
    takeovers,
    recordTakeover(side) {
      if (active && side) takeovers.push([w.tickCount, side]);
    },
    stop() { active = false; },
    finalize() {
      const label = w.dailyChallenge
        ? `每日挑战 ${w.dailyChallenge.dateKey}`
        : w.campaignState
          ? `${w.campaignState.act}《${w.campaignState.name}》`
          : (GAME_MODES[modeKey]?.name || '战区对抗');
      const endTick = Math.max(w.tickCount, commands.length ? commands[commands.length - 1][0] + 1 : 0);
      return {
        v: REPLAY_VERSION,
        id: `rp_${cfg.seed}_${Date.now().toString(36)}`,
        recordedAt: Date.now(),
        config: clonePlain(cfg),
        commands: clonePlain(commands),
        ...(takeovers.length ? { takeovers: clonePlain(takeovers) } : {}),
        endTick,
        meta: {
          label,
          modeKey,
          map: cfg.map,
          dailyDate: w.dailyChallenge?.dateKey || null,
          clock: formatClock(endTick),
          winner: w.winner || null,
          winReason: w.winReason || '',
          kills: w.stats?.[w.localSide]?.kills || 0,
          lost: w.stats?.[w.localSide]?.lost || 0,
          wave: w.survivalState?.wavesCleared || 0,
          cmdCount: commands.length,
        },
      };
    },
  };
}

export function encodeReplayCode(replay) {
  if (!replay || replay.v !== REPLAY_VERSION || !replay.config) return '';
  return REPLAY_PREFIX + toBase64Url(JSON.stringify(replay));
}

export function decodeReplayCode(code) {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith(REPLAY_PREFIX)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(trimmed.slice(REPLAY_PREFIX.length)));
    if (!parsed || parsed.v !== REPLAY_VERSION) return null;
    if (!parsed.config || typeof parsed.config.seed !== 'number' || !Array.isArray(parsed.commands)) return null;
    if (!GAME_MODES[parsed.config.modeKey]) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function loadReplayLibrary(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return [];
  try {
    const list = JSON.parse(storage.getItem(REPLAY_STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter(r => r && r.v === REPLAY_VERSION && r.config && Array.isArray(r.commands)) : [];
  } catch {
    return [];
  }
}

export function saveReplayToLibrary(replay, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!replay || replay.v !== REPLAY_VERSION || !storage) return [];
  const prev = loadReplayLibrary(storage).filter(r => r.id !== replay.id);
  const next = [replay, ...prev].slice(0, MAX_STORED_REPLAYS);
  try {
    storage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(next));
  } catch { /* 配额超限时退避只留 2 条 */
    try { storage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(next.slice(0, 2))); } catch { /* ignore */ }
  }
  return next;
}

export function deleteReplayFromLibrary(id, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return [];
  const next = loadReplayLibrary(storage).filter(r => r.id !== id);
  try { storage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

// 确定性回放播放器：保持模拟层与实局 100% 比特一致（仅通过 world.replaying 标记屏蔽手动操作并开放全局观战视野）
export function createReplayPlayer(replay) {
  if (!replay || replay.v !== REPLAY_VERSION || !replay.config) return null;
  const cfg = replay.config;
  const mode = GAME_MODES[cfg.modeKey] || GAME_MODES.classic;
  const cmds = replay.commands || [];
  const tkvs = replay.takeovers || [];

  const buildFresh = () => {
    const match = createMatch({
      seed: cfg.seed,
      map: cfg.map,
      mode,
      seats: clonePlain(cfg.seats),
      fund: cfg.fund,
      graceMul: cfg.graceMul,
      limit: cfg.limit,
      mission: cfg.mission,
      allowMultiHuman: !!cfg.allowMultiHuman,
      dailyChallenge: cfg.dailyChallenge ? clonePlain(cfg.dailyChallenge) : null,
      talents: cfg.talents ? clonePlain(cfg.talents) : null,
      doctrine: cfg.doctrine || null,
      mutators: Array.isArray(cfg.mutators) ? [...cfg.mutators] : [],
      campaignProfile: cfg.campaignProfile ? clonePlain(cfg.campaignProfile) : null,
    });
    match.world.replaying = true;
    return match;
  };

  let match = buildFresh();
  let cursor = 0;
  let tkCursor = 0;

  const dispatchDue = () => {
    const t = match.world.tickCount;
    while (tkCursor < tkvs.length && tkvs[tkCursor][0] <= t) {
      const [, dropSide] = tkvs[tkCursor++];
      const seat = match.world.sides[dropSide];
      if (seat && seat.role === 'human') {
        seat.role = 'ai';
        if (!match.commanders.some(c => c.side === dropSide)) {
          match.commanders.push(new Commander(match.world, dropSide, 'normal', { graceMul: match.world.graceMul ?? 1 }));
        }
      }
    }
    while (cursor < cmds.length && cmds[cursor][0] <= t) {
      const [, side, cmd] = cmds[cursor++];
      match.world.issueCommand(side, cmd);
    }
  };

  const player = {
    replay,
    get match() { return match; },
    get world() { return match.world; },
    get endTick() { return Math.max(1, replay.endTick || 1); },
    get cursor() { return cursor; },
    isFinished() {
      return !!match.world.winner || match.world.tickCount >= this.endTick;
    },
    progress() {
      return Math.max(0, Math.min(1, match.world.tickCount / this.endTick));
    },
    step() {
      if (this.isFinished()) return false;
      dispatchDue();
      match.tick();
      return true;
    },
    // 支持时间轴任意位置快进/回退跳转（回退时从 0 tick 极速重演至目标帧）
    seekToTick(targetTick) {
      const goal = Math.max(0, Math.min(this.endTick, Math.floor(targetTick)));
      if (goal < match.world.tickCount) {
        match = buildFresh();
        cursor = 0;
        tkCursor = 0;
      }
      while (match.world.tickCount < goal && !match.world.winner) {
        dispatchDue();
        match.tick();
        // 快进途中静音清理事件与粒子，只保留最后 1 帧表现
        if (match.world.tickCount < goal - 1) {
          match.world.events.length = 0;
          match.world.fx.length = 0;
        }
      }
      return match;
    },
  };
  return player;
}
