// L4 App Shell — Live 3D Agent Arena Sync Controller, Human Command Bridge & Mind Feed HUD
// Synchronizes local deterministic `World` with authoritative `scripts/agent-server.mjs` bundles
// at 60 FPS, intercepts local human commands cleanly via `world.commands.use()`, and renders
// the live Agent Mind Feed & Spectator controls (Zero Three.js imports — strictly conforms to ARCH-6).

import { GAME_MODES, TICK_RATE } from '../config.js';
import { createMatch } from '../sim/match.js';
import { computeWorldHash } from '../sim/lockstep.js';
import { PAINTS } from '../sim/roster.js';
import { ArenaClient, defaultArenaHttpUrl } from '../net/arenaClient.js';
import { escapeHtml as esc } from '../ui/html.js';
import { isEn } from '../i18n/i18n.js';

const SPEEDS = [0.5, 1, 2, 4];

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function createArenaController(app) {
  const { game } = app;
  const hudEl = document.getElementById('arenaHud');
  const titleEl = document.getElementById('arenaHudTitle');
  const statusEl = document.getElementById('arenaHudStatus');
  const seatsEl = document.getElementById('arenaHudSeats');
  const feedEl = document.getElementById('arenaMindFeed');
  const pauseBtn = document.getElementById('arenaPauseBtn');
  const speedBtn = document.getElementById('arenaSpeedBtn');
  const visionBtn = document.getElementById('arenaVisionBtn');
  const botBtn = document.getElementById('arenaSpawnBotBtn');
  const collapseBtn = document.getElementById('arenaCollapseBtn');

  let client = null;
  let active = false;
  let matchId = null;
  let seatSide = null; // null => spectator, 'player'/'enemy'/... => human seat
  let builtMatch = null;
  let unsubCommandMw = null;
  let applyingFromServer = false;
  let targetTick = 0;
  let lastAppliedSeq = 0;
  let cmdsByTick = new Map();
  let serverHashAtTick = new Map();
  let tickAccum = 0;
  let syncOk = true;
  let serverPaused = false;
  let serverSpeed = 1;
  let effectiveSpeed = 1;
  let serverStatus = 'waiting';
  let seatMeta = [];
  let thoughts = [];
  let collapsed = false;
  let lastSeatRenderTick = -999;

  function enqueueCommand(entry) {
    if (!entry || entry.seq <= lastAppliedSeq) return;
    let bucket = cmdsByTick.get(entry.tick);
    if (!bucket) {
      bucket = [];
      cmdsByTick.set(entry.tick, bucket);
    }
    if (!bucket.some(c => c.seq === entry.seq)) {
      bucket.push(entry);
      bucket.sort((a, b) => a.seq - b.seq);
    }
  }

  function applyCommandsForTick(world, tick) {
    const bucket = cmdsByTick.get(tick);
    if (!bucket || !bucket.length) return;
    cmdsByTick.delete(tick);
    applyingFromServer = true;
    try {
      for (const entry of bucket) {
        if (entry.seq <= lastAppliedSeq) continue;
        lastAppliedSeq = entry.seq;
        world.issueCommand(entry.side, entry.cmd);
      }
    } finally {
      applyingFromServer = false;
    }
  }

  function checkHash(world) {
    const expected = serverHashAtTick.get(world.tickCount);
    if (expected === undefined) return;
    serverHashAtTick.delete(world.tickCount);
    const local = computeWorldHash(world);
    syncOk = (local === expected);
    if (serverHashAtTick.size > 32) {
      for (const k of serverHashAtTick.keys()) {
        if (k < world.tickCount - 10) serverHashAtTick.delete(k);
      }
    }
  }

  function renderHudHeader() {
    if (!hudEl) return;
    hudEl.hidden = !active;
    if (!active) return;
    const en = isEn();
    const isSpec = !seatSide;
    if (titleEl) {
      titleEl.textContent = en
        ? `🤖 AGENT ARENA · ${matchId} (${isSpec ? 'SPECTATE' : `PLAY ${seatSide.toUpperCase()}`})`
        : `🤖 AGENT 对战 · ${matchId}（${isSpec ? '3D 观战' : `参战 ${seatSide.toUpperCase()}`}）`;
    }
    if (statusEl) {
      const rtt = client?.rttMs != null ? `${client.rttMs}ms` : '--ms';
      const syncTag = syncOk ? 'SYNC' : 'DRIFT';
      const paceTxt = effectiveSpeed < serverSpeed - 0.05
        ? `${Number(effectiveSpeed.toFixed(2))}×${en ? ' (AI)' : ' (AI思考)'}`
        : `${serverSpeed}×`;
      const stTxt = serverStatus === 'ended'
        ? (en ? 'ENDED' : '已结束')
        : serverPaused
          ? (en ? 'PAUSED' : '已暂停')
          : `${paceTxt} · ${rtt} · ${syncTag}`;
      statusEl.textContent = stTxt;
      statusEl.classList.toggle('err', !syncOk);
      statusEl.classList.toggle('paused', serverPaused);
    }
    if (pauseBtn) {
      pauseBtn.textContent = serverPaused ? '▶' : 'Ⅱ';
      pauseBtn.title = en ? (serverPaused ? 'Resume match' : 'Pause match') : (serverPaused ? '继续对局' : '暂停对局');
    }
    if (speedBtn) {
      speedBtn.textContent = `${serverSpeed}×`;
      speedBtn.title = en ? 'Cycle server simulation speed' : '切换服务器推演倍速';
    }
    if (visionBtn) {
      visionBtn.hidden = !isSpec;
      if (isSpec && app.world) {
        const pov = app.world.observerVision;
        visionBtn.textContent = pov
          ? (en ? `👁 ${pov.toUpperCase()}` : `👁 ${pov === 'player' ? '蓝方视野' : pov === 'enemy' ? '红方视野' : pov}`)
          : (en ? '👁 ALL' : '👁 全图');
      }
    }
    if (botBtn) {
      const hasOpenAgent = seatMeta.some(s => s.controller === 'agent' && !s.joined);
      botBtn.hidden = !hasOpenAgent;
      botBtn.textContent = en ? '+ Demo Bot' : '+ 挂示例Bot';
    }
    if (collapseBtn) {
      collapseBtn.textContent = collapsed ? '▸' : '▾';
      collapseBtn.title = en ? (collapsed ? 'Expand Mind Feed' : 'Collapse Mind Feed') : (collapsed ? '展开思考流' : '收起思考流');
    }
    hudEl.classList.toggle('collapsed', collapsed);
  }

  function renderSeatsBar() {
    if (!seatsEl || !active || !app.world) return;
    const w = app.world;
    const en = isEn();
    seatsEl.innerHTML = seatMeta.map(s => {
      const hex = PAINTS[s.color]?.color || '#4da3ff';
      const roleIcon = s.controller === 'human' ? '👤' : s.controller === 'ai' ? '⚙' : '🤖';
      const stateTag = s.controller === 'agent' && !s.joined
        ? (en ? 'waiting' : '待接入')
        : `$${Math.round(w.credits[s.side] || 0)} · ${w.unitsOf(s.side).length}u`;
      const isMe = seatSide && s.side === seatSide;
      return `<div class="arena-seat-chip${isMe ? ' mine' : ''}" style="--seat-col:${hex}">`
        + `<i class="dot"></i><b>${roleIcon} ${esc(s.agentName || s.side)}</b>`
        + `<small>${esc(stateTag)}</small></div>`;
    }).join('');
  }

  function renderMindFeed() {
    if (!feedEl || !active) return;
    const en = isEn();
    if (!thoughts.length) {
      feedEl.innerHTML = `<div class="arena-feed-empty">${en
        ? 'Waiting for Agent thoughts & commands via MCP (/mcp) or REST API (/api/arena)…'
        : '等待外部 Agent 通过 MCP (/mcp) 或 REST API (/api/arena) 接入下令…'}</div>`;
      return;
    }
    const recent = thoughts.slice(-24);
    feedEl.innerHTML = recent.map(t => {
      const hex = PAINTS[t.color]?.color || (t.faction === 'enemy' ? '#ff5545' : '#4da3ff');
      const thoughtText = en ? (t.thought || t.thoughtZh || '') : (t.thoughtZh || t.thought || '');
      const actsText = en ? (t.actionsSummary || '') : (t.actionsSummaryZh || t.actionsSummary || '');
      const acts = actsText ? `<div class="af-acts">▸ ${esc(actsText)}</div>` : '';
      return `<div class="arena-feed-item" style="--seat-col:${hex}">`
        + `<div class="af-head"><b>${esc(t.agentName || t.side)}</b><span>${fmtClock(t.timeSec)}</span></div>`
        + (thoughtText ? `<div class="af-thought">${esc(thoughtText)}</div>` : '')
        + acts
        + `</div>`;
    }).join('');
    feedEl.scrollTop = feedEl.scrollHeight;
  }

  function handleSync(sync) {
    if (!active || sync.matchId !== matchId) return;
    const cfg = sync.config || {};
    const modeKey = cfg.modeKey || 'classic';
    const mode = GAME_MODES[modeKey] ?? GAME_MODES.classic;

    // Validate whether requested seatSide is actually a valid human/agent controllable seat
    const validSeat = seatSide && sync.seats?.some(s => s.side === seatSide && s.role === 'human');
    const localHumanSide = validSeat ? seatSide : null;
    seatSide = localHumanSide;

    builtMatch = createMatch({
      seed: cfg.seed,
      map: cfg.map || 'standard',
      mode,
      seats: cfg.seats,
      fund: cfg.fund ?? 5000,
      graceMul: 1,
      limit: cfg.limit ?? 20,
      allowMultiHuman: true,
      localSide: localHumanSide,
      spectate: !localHumanSide,
    });

    const w = builtMatch.world;
    unsubCommandMw?.();
    unsubCommandMw = w.commands.use((world, side, cmd, next) => {
      if (applyingFromServer) return next();
      if (localHumanSide && side === localHumanSide) {
        client?.sendCommand(side, cmd);
        return true;
      }
      return next();
    }, { prepend: true });

    cmdsByTick.clear();
    serverHashAtTick.clear();
    lastAppliedSeq = 0;
    for (const entry of sync.commandLog || []) enqueueCommand(entry);

    // Deterministic fast-forward replay up to server's live tick
    const syncTick = Number(sync.tick) || 0;
    while (w.tickCount < syncTick) {
      applyCommandsForTick(w, w.tickCount);
      builtMatch.tick();
    }
    applyCommandsForTick(w, syncTick);

    targetTick = syncTick;
    tickAccum = 0;
    if (sync.hash !== undefined) {
      syncOk = (computeWorldHash(w) === sync.hash);
    }
    serverPaused = !!sync.paused;
    serverSpeed = Number(sync.speed) || 1;
    effectiveSpeed = Number(sync.effectiveSpeed) || serverSpeed;
    serverStatus = sync.status || 'running';
    seatMeta = sync.seats || [];
    thoughts = [...(sync.thoughts || [])].slice(-60);

    app.lockstep?.destroy?.();
    app.lockstep = null;
    app.replayPlayer = null;
    app.replayRecorder = null;
    app.lastFinishedReplay = null;
    app.activeDailyChallenge = null;

    app.bindWorldSubsystems(builtMatch, {
      modeKey,
      isReplay: false,
      isLan: false,
      roomCode: matchId,
    });
    game.isArena = true;
    game.onTogglePause = () => {
      client?.sendControl({ action: serverPaused ? 'resume' : 'pause' });
    };

    const en = isEn();
    w.messages.push({
      side: w.localSide,
      text: localHumanSide
        ? (en ? `🤖 Agent Arena [${matchId}] live! You command [${localHumanSide.toUpperCase()}].` : `🤖 Agent 对战 [${matchId}] 已开战！你正在指挥 [${localHumanSide.toUpperCase()}] 阵营`)
        : (en ? `🤖 Spectating Agent Arena [${matchId}] live! Press [V] to switch Fog-of-War perspective.` : `🤖 正在 3D 实时观战 Agent 对战 [${matchId}]！按 [V] 切换各方战争迷雾视角`),
      ttl: 360,
    });

    if (localHumanSide && app.input) {
      try {
        const tanks = w.unitsOf(localHumanSide).filter(u => u.type === 'cheetah' || u.type === 'tyrant').map(u => u.id);
        const infs = w.unitsOf(localHumanSide).filter(u => u.type === 'rifle' || u.type === 'rocket').map(u => u.id);
        app.input.groups = {};
        if (tanks.length) app.input.groups['1'] = tanks;
        if (infs.length) app.input.groups['2'] = infs;
      } catch { /* ignore */ }
    }

    lastSeatRenderTick = -999;
    renderHudHeader();
    renderSeatsBar();
    renderMindFeed();
  }

  function handleBundle(bundle) {
    if (!active || bundle.matchId !== matchId) return;
    for (const entry of bundle.cmds || []) enqueueCommand(entry);
    if (Number.isFinite(bundle.toTick)) {
      targetTick = Math.max(targetTick, bundle.toTick);
      if (bundle.hash !== undefined) serverHashAtTick.set(bundle.toTick, bundle.hash);
    }
    serverPaused = !!bundle.paused;
    if (bundle.speed) serverSpeed = Number(bundle.speed);
    if (Number.isFinite(Number(bundle.effectiveSpeed)) && Number(bundle.effectiveSpeed) > 0) {
      effectiveSpeed = Number(bundle.effectiveSpeed);
    } else if (bundle.speed) {
      effectiveSpeed = Number(bundle.speed);
    }
    if (bundle.status) serverStatus = bundle.status;
    if (Array.isArray(bundle.seats)) {
      for (const upd of bundle.seats) {
        const existing = seatMeta.find(s => s.side === upd.side);
        if (existing) Object.assign(existing, upd);
      }
    }
    if (Array.isArray(bundle.thoughts) && bundle.thoughts.length) {
      const seenSeq = new Set(thoughts.map(t => t.seq));
      let added = false;
      for (const th of bundle.thoughts) {
        if (!seenSeq.has(th.seq)) {
          thoughts.push(th);
          added = true;
        }
      }
      if (thoughts.length > 80) thoughts.splice(0, thoughts.length - 80);
      if (added) renderMindFeed();
    }
    renderHudHeader();
  }

  function stepFrame(dt) {
    if (!active || !builtMatch) return;
    const w = builtMatch.world;
    const behind = targetTick - w.tickCount;

    if (behind > 0) {
      // Pace smoothly at server's real effectiveSpeed with a 1-2 tick jitter cushion so movement never stalls/freezes
      const draining = serverPaused || serverStatus === 'ended';
      const playSpeed = Math.max(0.1, draining ? serverSpeed : (effectiveSpeed || serverSpeed || 1));
      const cushion = seatSide ? 1 : 2;
      const paceMul = draining
        ? 1.2
        : behind > 45 ? 10
          : behind > 18 ? 4
            : behind > cushion + 4 ? 1.65
              : behind > cushion ? 1.08
                : behind === cushion ? 1.0
                  : 0.84;
      const stepCap = behind > 45 ? 60 : 18;
      tickAccum += dt * TICK_RATE * playSpeed * paceMul;
      let steps = Math.min(behind, Math.min(stepCap, Math.floor(tickAccum)));
      if (steps > 0) {
        tickAccum -= steps;
        while (steps-- > 0 && w.tickCount < targetTick) {
          applyCommandsForTick(w, w.tickCount);
          builtMatch.tick();
          checkHash(w);
        }
      }
      if (w.tickCount === targetTick) {
        applyCommandsForTick(w, targetTick);
        checkHash(w);
        tickAccum = Math.min(tickAccum, 0.5);
      }
    } else {
      // Apply any zero-tick-delta commands stamped at current tick (e.g. while paused or waiting)
      applyCommandsForTick(w, w.tickCount);
      checkHash(w);
      tickAccum = 0;
    }

    if (w.tickCount - lastSeatRenderTick >= 15) {
      lastSeatRenderTick = w.tickCount;
      renderSeatsBar();
      renderHudHeader();
    }
  }

  function joinMatch({ matchId: id, seat = 'spectator', baseUrl = defaultArenaHttpUrl(), name = 'Human Commander' }) {
    stop();
    matchId = String(id || '').trim().toUpperCase();
    seatSide = (seat && seat !== 'spectator') ? seat : null;
    active = true;
    syncOk = true;
    collapsed = false;
    client = new ArenaClient(baseUrl, { isEn });
    client.subscribeMatch(matchId, {
      side: seatSide,
      claimHuman: !!seatSide,
      name,
      onSync: handleSync,
      onBundle: handleBundle,
      onRtt: () => renderHudHeader(),
      onError: msg => {
        if (app.world) {
          app.world.messages.push({ side: app.world.localSide, text: `⚠ ${msg}`, ttl: 240 });
        }
        renderHudHeader();
      },
      onClose: () => {
        if (active && app.world && !app.world.winner) {
          syncOk = false;
          renderHudHeader();
        }
      },
    });
    renderHudHeader();
  }

  function stop() {
    active = false;
    unsubCommandMw?.();
    unsubCommandMw = null;
    client?.disconnectWs();
    client = null;
    builtMatch = null;
    matchId = null;
    seatSide = null;
    cmdsByTick.clear();
    serverHashAtTick.clear();
    thoughts = [];
    seatMeta = [];
    game.isArena = false;
    if (hudEl) hudEl.hidden = true;
  }

  // Bind HUD controls once
  if (pauseBtn) {
    pauseBtn.onclick = () => {
      if (!active) return;
      client?.sendControl({ action: serverPaused ? 'resume' : 'pause' });
    };
  }
  if (speedBtn) {
    speedBtn.onclick = () => {
      if (!active) return;
      const idx = SPEEDS.indexOf(serverSpeed);
      const next = SPEEDS[(idx + 1) % SPEEDS.length];
      client?.sendControl({ action: 'speed', speed: next });
    };
  }
  if (visionBtn) {
    visionBtn.onclick = () => {
      if (!active || !app.world || seatSide) return;
      const sides = [null, ...app.world.sideIds];
      const curIdx = sides.indexOf(app.world.observerVision ?? null);
      app.world.observerVision = sides[(curIdx + 1) % sides.length];
      app.world.fogVersion++;
      renderHudHeader();
    };
  }
  if (botBtn) {
    botBtn.onclick = () => {
      if (!active) return;
      client?.sendControl({ action: 'spawnDemoBot' });
    };
  }
  if (collapseBtn) {
    collapseBtn.onclick = () => {
      collapsed = !collapsed;
      renderHudHeader();
    };
  }

  return {
    get active() { return active; },
    get matchId() { return matchId; },
    get seatSide() { return seatSide; },
    get syncOk() { return syncOk; },
    joinMatch,
    stepFrame,
    stop,
    refreshLanguage() {
      renderHudHeader();
      renderSeatsBar();
      renderMindFeed();
    },
  };
}
