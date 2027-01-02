// PR #19 确定性战局录像回放与分享码引擎（纯模拟层，零 DOM 依赖）
// 基于 seed + 初始配置 + 真人指令流（每局仅 1~6 KB），100% 比特级复现整局战斗，支持任意时间轴跳转、0.5×~8× 倍速与 FW1: 分享码导入导出。

import { GAME_MODES, TICK_RATE } from '../config.js';
import { createReplayRecorder, createReplayPlayerCore, encodeBase64Url as toBase64Url, decodeBase64Url as fromBase64Url } from '../engine/replayCore.js';
import { createStorageAdapter } from '../platform/storage.js';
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

function formatClock(ticks) {
  const secs = Math.max(0, Math.floor(ticks / TICK_RATE));
  return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
}

// 挂载到任意对局 world 上，无侵入录制全部真人席有效命令（AI 与导演脚本严格确定性重算，无需录制）
export function attachReplayRecorder(match, config = {}, { seedCommands = null, seedTakeovers = null } = {}) {
  const w = match.world;
  const modeKey = config.modeKey || resolveModeKey(w.mode);
  const hasSeedSeats = Array.isArray(config.seats) && config.seats.length > 0
    && (Array.isArray(seedTakeovers) || Array.isArray(seedCommands) || w.tickCount > 0);
  const seats = hasSeedSeats
    ? clonePlain(config.seats)
    : w.seats.map(({ side, slot, role, difficulty, faction, team, color, spawn, name, personality }) => ({
      slot, role, difficulty, faction, team, color, spawn,
      ...(name ? { name } : {}),
      ...(personality ? { personality } : {}),
      ...(w.subFaction?.[side]?.id ? { doctrine: w.subFaction[side].id } : {}),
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
    talentMeta: (config.talentMeta || w.metaBonuses) && !(config.dailyChallenge || w.dailyChallenge)
      ? clonePlain(config.talentMeta || { keystone: w.metaBonuses?.keystone || null, unlocks: w.metaBonuses?.unlocks || [] })
      : null,
    doctrine: !(config.dailyChallenge || w.dailyChallenge)
      ? (config.doctrine ?? w.subFaction?.player?.id ?? null) : null,
    mutators: !(config.dailyChallenge || w.dailyChallenge)
      ? [...(config.mutators || w.mutators || [])] : [],
    campaignProfile: (config.campaignProfile || w.campaignProfile)
      ? clonePlain(config.campaignProfile || w.campaignProfile) : null,
  };
  const takeovers = Array.isArray(seedTakeovers) ? clonePlain(seedTakeovers) : [];
  let active = true;
  const coreRec = createReplayRecorder(w, cfg, {
    shouldRecord: (world, side) => world.isHumanSeat(side),
    seedCommands,
  });

  return {
    config: cfg,
    commands: coreRec.commands,
    takeovers,
    recordTakeover(side) {
      if (active && side) takeovers.push([w.tickCount, side]);
    },
    stop() { active = false; coreRec.stop(); },
    finalize() {
      const base = coreRec.finalize();
      const label = w.dailyChallenge
        ? `每日挑战 ${w.dailyChallenge.dateKey}`
        : w.campaignState
          ? `${w.campaignState.act}《${w.campaignState.name}》`
          : (GAME_MODES[modeKey]?.name || '战区对抗');
      const endTick = base.endTick;
      return {
        v: REPLAY_VERSION,
        id: `rp_${cfg.seed}_${Date.now().toString(36)}`,
        recordedAt: Date.now(),
        config: base.config,
        commands: base.commands,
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
          cmdCount: base.commands.length,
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
    if (!parsed.config || typeof parsed.config.seed !== 'number' || !Number.isFinite(parsed.config.seed) || !Array.isArray(parsed.commands)) return null;
    if (parsed.config.modeKey === 'fast') parsed.config.modeKey = 'blitz';
    if (!GAME_MODES[parsed.config.modeKey]) return null;
    const safeStr = (v, max = 64) => String(v ?? '').replace(/[<>"'`]/g, '').trim().slice(0, max);
    const m = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
    const fallbackId = `rp_${Math.abs(Math.floor(parsed.config.seed))}_${Math.max(1, Math.floor(Number(parsed.endTick) || 1))}`;
    const cleanId = safeStr(parsed.id || fallbackId, 48).replace(/[^a-zA-Z0-9_-]/g, '_') || fallbackId;
    const recAt = Number.isFinite(Number(parsed.recordedAt))
      ? Number(parsed.recordedAt)
      : (Number.isFinite(Number(parsed.createdAt)) ? Number(parsed.createdAt) : 0);
    return {
      v: REPLAY_VERSION,
      id: cleanId,
      recordedAt: recAt,
      createdAt: recAt,
      endTick: Math.max(1, Math.floor(Number(parsed.endTick) || 1)),
      config: parsed.config,
      commands: parsed.commands.filter(c => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'string' && c[2] && typeof c[2] === 'object'),
      takeovers: Array.isArray(parsed.takeovers)
        ? parsed.takeovers.filter(t => Array.isArray(t) && typeof t[0] === 'number' && typeof t[1] === 'string')
        : [],
      meta: {
        label: safeStr(m.label || '战区对抗', 64) || '战区对抗',
        modeKey: safeStr(m.modeKey || parsed.config.modeKey || 'classic', 24),
        map: safeStr(m.map || parsed.config.map || 'standard', 24),
        dailyDate: m.dailyDate ? safeStr(m.dailyDate, 24) : null,
        clock: /^\d{1,3}:\d{2}$/.test(String(m.clock || '')) ? String(m.clock) : '00:00',
        winner: typeof m.winner === 'string' ? safeStr(m.winner, 24) : null,
        winReason: safeStr(m.winReason || '', 64),
        kills: Math.max(0, Math.floor(Number(m.kills) || 0)),
        lost: Math.max(0, Math.floor(Number(m.lost) || 0)),
        wave: Math.max(0, Math.floor(Number(m.wave) || 0)),
        cmdCount: Math.max(0, Math.floor(Number(m.cmdCount ?? parsed.commands.length) || 0)),
      },
    };
  } catch {
    return null;
  }
}

export function loadReplayLibrary(storage = undefined) {
  const store = createStorageAdapter({ backend: storage });
  if (!store.available) return [];
  const list = store.getJson(REPLAY_STORAGE_KEY, []);
  return Array.isArray(list) ? list.filter(r => r && r.v === REPLAY_VERSION && r.config && Array.isArray(r.commands)) : [];
}

export function saveReplayToLibrary(replay, storage = undefined) {
  const store = createStorageAdapter({ backend: storage });
  if (!replay || replay.v !== REPLAY_VERSION || !store.available) return [];
  const prev = loadReplayLibrary(storage).filter(r => r.id !== replay.id);
  const next = [replay, ...prev].slice(0, MAX_STORED_REPLAYS);
  if (!store.setJson(REPLAY_STORAGE_KEY, next)) {
    // 配额超限时退避只留 2 条
    store.setJson(REPLAY_STORAGE_KEY, next.slice(0, 2));
  }
  return next;
}

export function deleteReplayFromLibrary(id, storage = undefined) {
  const store = createStorageAdapter({ backend: storage });
  if (!store.available) return [];
  const next = loadReplayLibrary(storage).filter(r => r.id !== id);
  store.setJson(REPLAY_STORAGE_KEY, next);
  return next;
}

// V107+V137 录像时间轴关键高光节点提取（纯函数，无 DOM 依赖：修复 superstrike/nova 真实指令名 + 新增占领/劫持/炮击）
const HIGHLIGHT_RULES = {
  superstrike: { pri: 5, kind: 'super',   icon: '☢', labelZh: '超武发射', labelEn: 'Superweapon' },
  super:       { pri: 5, kind: 'super',   icon: '☢', labelZh: '超武发射', labelEn: 'Superweapon' },
  nova:        { pri: 5, kind: 'super',   icon: '✦', labelZh: '星穹裂变', labelEn: 'Star Nova' },
  riftNova:    { pri: 5, kind: 'super',   icon: '✦', labelZh: '星穹裂变', labelEn: 'Star Nova' },
  surge:       { pri: 4, kind: 'surge',   icon: '🔥', labelZh: '战术狂热', labelEn: 'Tactical Surge' },
  unitSkill:   { pri: 3, kind: 'skill',   icon: '⚡', labelZh: '旗舰大招', labelEn: 'Hero Ultimate' },
  power:       { pri: 3, kind: 'power',   icon: '🛰', labelZh: '指挥支援', labelEn: 'Support Power' },
  capture:     { pri: 3, kind: 'capture', icon: '🏴', labelZh: '占领建筑', labelEn: 'Building Capture' },
  hijack:      { pri: 3, kind: 'capture', icon: '🔧', labelZh: '劫持载具', labelEn: 'Vehicle Hijack' },
  pickChoice:  { pri: 2, kind: 'choice',  icon: '✦', labelZh: '战术抉择', labelEn: 'Tactical Draft' },
  nextWave:    { pri: 2, kind: 'wave',    icon: '⚔', labelZh: '提前召波', labelEn: 'Early Wave' },
  forceFire:   { pri: 1, kind: 'skill',   icon: '💣', labelZh: '火力压制', labelEn: 'Bombardment' },
};

export function extractReplayHighlights(replay, maxMarkers = 12) {
  if (!replay || !Array.isArray(replay.commands)) return [];
  const endTick = Math.max(1, replay.endTick || 1);
  const raw = [];
  for (const entry of replay.commands) {
    if (!Array.isArray(entry) || !entry[2]) continue;
    const [tick, , cmd] = entry;
    const rule = HIGHLIGHT_RULES[cmd.type];
    if (!rule) continue;
    const clamped = Math.max(0, Math.min(endTick, tick));
    raw.push({
      tick: clamped,
      pct: Math.max(1, Math.min(99, Math.round((clamped / endTick) * 1000) / 10)),
      clock: formatClock(clamped),
      pri: rule.pri,
      kind: rule.kind,
      icon: rule.icon,
      labelZh: rule.labelZh,
      labelEn: rule.labelEn,
      ...(Number.isFinite(cmd.x) && Number.isFinite(cmd.y) ? { x: cmd.x, y: cmd.y } : {}),
    });
  }
  if (!raw.length) return [];
  // 合并间距 < 3% 的密集标记，优先保留高权重高光事件
  raw.sort((a, b) => a.tick - b.tick || b.pri - a.pri);
  const minGap = Math.max(15, Math.floor(endTick * 0.03));
  const merged = [];
  for (const m of raw) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(m.tick - prev.tick) < minGap) {
      if (m.pri > prev.pri) merged[merged.length - 1] = m;
    } else {
      merged.push(m);
    }
  }
  if (merged.length <= maxMarkers) return merged;
  return merged
    .sort((a, b) => b.pri - a.pri || a.tick - b.tick)
    .slice(0, maxMarkers)
    .sort((a, b) => a.tick - b.tick);
}

// V137 回放高光节点上下跳转（dir > 0 跳下一节点，dir < 0 跳上一节点；首尾循环）
export function findAdjacentReplayHighlight(markers, currentTick, dir = 1) {
  if (!Array.isArray(markers) || !markers.length) return null;
  if (dir >= 0) {
    return markers.find(m => m.tick > currentTick + 5) || markers[0];
  }
  for (let i = markers.length - 1; i >= 0; i--) {
    if (markers[i].tick < currentTick - 15) return markers[i];
  }
  return markers[markers.length - 1];
}

// 确定性回放播放器：保持模拟层与实局 100% 比特一致（仅通过 world.replaying 标记屏蔽手动操作并开放全局观战视野）
export function createReplayPlayer(replay) {
  if (!replay || replay.v !== REPLAY_VERSION || !replay.config) return null;
  const cfg = replay.config;
  const mode = GAME_MODES[cfg.modeKey] || GAME_MODES.classic;
  const cmds = clonePlain(replay.commands || []).sort((a, b) => a[0] - b[0]);
  const tkvs = clonePlain(replay.takeovers || []).sort((a, b) => a[0] - b[0]);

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
      talentMeta: cfg.talentMeta ? clonePlain(cfg.talentMeta) : null,
      doctrine: cfg.doctrine || null,
      mutators: Array.isArray(cfg.mutators) ? [...cfg.mutators] : [],
      campaignProfile: cfg.campaignProfile ? clonePlain(cfg.campaignProfile) : null,
    });
    match.world.replaying = true;
    return match;
  };

  let match = null;
  let tkCursor = 0;

  const dispatchTakeovers = () => {
    const t = match.world.tickCount;
    while (tkCursor < tkvs.length && tkvs[tkCursor][0] <= t) {
      const [, swSide, swRole = 'ai'] = tkvs[tkCursor++];
      const seat = match.world.sides[swSide];
      if (!seat) continue;
      if (swRole === 'human') {
        seat.role = 'human';
        for (let i = match.commanders.length - 1; i >= 0; i--) {
          if (match.commanders[i].side === swSide) match.commanders.splice(i, 1);
        }
      } else if (seat.role === 'human') {
        seat.role = 'ai';
        if (!match.commanders.some(c => c.side === swSide)) {
          match.commanders.push(new Commander(match.world, swSide, seat.difficulty || 'normal', { graceMul: match.world.graceMul ?? 1, personality: seat.personality }));
        }
      }
    }
  };

  const core = createReplayPlayerCore(
    { ...replay, commands: cmds, endTick: replay.endTick || 0 },
    {
      createWorld: () => {
        match = buildFresh();
        tkCursor = 0;
        return match.world;
      },
      onBeforeCommands: dispatchTakeovers,
      tickWorld: () => match.tick(),
    },
  );
  if (!core) return null;

  const player = {
    replay,
    get match() { return match; },
    get world() { return match.world; },
    get endTick() { return core.endTick; },
    get cursor() { return core.cursor; },
    isFinished() {
      return !!match.world.winner || match.world.tickCount >= this.endTick;
    },
    progress() {
      return Math.max(0, Math.min(1, match.world.tickCount / this.endTick));
    },
    step() {
      if (this.isFinished()) return false;
      return core.step();
    },
    // 支持时间轴任意位置快进/回退跳转（回退时从 0 tick 极速重演至目标帧）
    seekToTick(targetTick) {
      core.seekToTick(targetTick, {
        onAfterTick: (w, goal) => {
          // 快进途中静音清理事件与粒子，只保留最后 1 帧表现
          if (w.tickCount < goal - 1) {
            w.events.length = 0;
            w.fx.length = 0;
          }
        },
      });
      return match;
    },
    // V107 经典 RTS「录像中途接管实战」(Take Command)：从当前回放帧无缝切回实时操控，保留完整时间线！
    takeCommand(preferredSide = null) {
      const w = match.world;
      if (w.winner) return null;
      const aliveSide = s => !!(s && w.sides[s] && !w.eliminated.has(s));
      let targetSide = aliveSide(preferredSide) ? preferredSide : null;
      if (!targetSide) {
        const humanSeat = w.seats.find(s => s.role === 'human' && aliveSide(s.side));
        targetSide = humanSeat?.side || w.seats.find(s => aliveSide(s.side))?.side || null;
      }
      if (!targetSide) return null;

      // V193: 接管前先把原真人席位安全交由 AI 接管（杜绝原席永久挂机及双 human 席位存档回放崩溃），再接管目标席位并清零迷雾重算视野
      const nextTakeovers = clonePlain(tkvs.slice(0, tkCursor));
      for (const s of w.seats) {
        if (s.side !== targetSide && s.role === 'human') {
          s.role = 'ai';
          if (!match.commanders.some(c => c.side === s.side)) {
            match.commanders.push(new Commander(w, s.side, s.difficulty || 'normal', { graceMul: w.graceMul ?? 1, personality: s.personality }));
          }
          nextTakeovers.push([w.tickCount, s.side, 'ai']);
        }
      }
      const seat = w.sides[targetSide];
      if (seat && seat.role !== 'human') {
        seat.role = 'human';
        nextTakeovers.push([w.tickCount, targetSide, 'human']);
      }
      for (let i = match.commanders.length - 1; i >= 0; i--) {
        if (match.commanders[i].side === targetSide) match.commanders.splice(i, 1);
      }

      w.replaying = false;
      w.spectating = false;
      w.observerVision = null;
      w.humanSide = targetSide;
      w.fog.fill(0);
      w.fullVision = false;
      w.updateFog();

      const clk = formatClock(w.tickCount);
      w.events.push({
        type: 'dramaBanner',
        level: 'gold',
        title: `⚡ 录像实战接管 · ${clk}`,
        sub: '实时指挥权已移交！由你亲手改写这场战局的结局！',
        titleEn: `⚡ REPLAY TAKEOVER · ${clk}`,
        subEn: 'Live command transferred — rewrite the outcome of this battle!',
      });
      w.events.push({ type: 'ready', kind: 'building' });
      w.messages.push({
        side: targetSide,
        text: `⚡ 已在 ${clk} 接管战局实时指挥权！`,
        ttl: 180,
      });

      // 保留 tick-0 合法初始席位配置，中途席位角色切换统一通过 takeovers 事件重演，确保新录像可 100% 确定性回放且不触发单人多席校验异常
      const takeoverConfig = clonePlain(cfg);
      return {
        match,
        world: w,
        side: targetSide,
        replayConfig: takeoverConfig,
        priorCommands: clonePlain(core.commands.slice(0, core.cursor)),
        priorTakeovers: nextTakeovers,
      };
    },
  };
  return player;
}
