// L4 App Shell — Live 3D Agent Arena Sync Controller, Human Command Bridge & Live Channel Orchestrator
// Synchronizes local deterministic `World` with authoritative `server/agentServer.mjs` bundles
// at 60 FPS, intercepts local human commands cleanly via `world.commands.use()`, and delegates
// broadcast camera choreography (`arenaBroadcastCam.js`) & DOM rendering (`arenaHudRenderer.js`).
// Zero Three.js imports — strictly conforms to ARCH-6.

import { GAME_MODES, TICK_RATE } from '../config.js';
import { createMatch } from '../sim/match.js';
import { computeWorldHash } from '../sim/lockstep.js';
import { ArenaClient, defaultArenaHttpUrl } from '../net/arenaClient.js';
import { createAudienceOverlay } from '../ui/audienceOverlay.js';
import { createAnchorStudio } from '../ui/anchorStudio.js';
import { createBroadcastAtmosphere } from '../ui/broadcastAtmosphere.js';
import { copyToClipboard } from '../platform/runtime.js';
import { isEn } from '../i18n/i18n.js';
import { createArenaDirectorCam } from './arenaBroadcastCam.js';
import {
  clearArenaDebriefRematchBar,
  syncArenaDebriefRematchBar,
  renderArenaLiveCaption,
  renderArenaSeatsBar,
  renderArenaMindFeed,
  syncArenaAudioUi,
  renderArenaRematchBar,
  renderArenaHudControls,
} from './arenaHudRenderer.js';

const SPEEDS = [0.5, 1, 2, 4];
const MAX_SYNC_FASTFORWARD_TICKS = 900;

export function createArenaController(app) {
  const { game } = app;
  const hudEl = document.getElementById('arenaHud');
  const titleEl = document.getElementById('arenaHudTitle');
  const statusEl = document.getElementById('arenaHudStatus');
  const seatsEl = document.getElementById('arenaHudSeats');
  const powerBarEl = document.getElementById('arenaPowerBar');
  const rematchBarEl = document.getElementById('arenaRematchBar');
  const feedEl = document.getElementById('arenaMindFeed');
  const pauseBtn = document.getElementById('arenaPauseBtn');
  const speedBtn = document.getElementById('arenaSpeedBtn');
  const autoCamBtn = document.getElementById('arenaAutoCamBtn');
  const visionBtn = document.getElementById('arenaVisionBtn');
  const broadcastBtn = document.getElementById('arenaBroadcastBtn');
  const autoNextBtn = document.getElementById('arenaAutoNextBtn');
  const obsCopyBtn = document.getElementById('arenaObsCopyBtn');
  const consoleBtn = document.getElementById('arenaConsoleBtn');
  const casterVoiceBtn = document.getElementById('arenaCasterVoiceBtn');
  const danmakuBtn = document.getElementById('arenaDanmakuBtn');
  const soundBtn = document.getElementById('arenaSoundBtn');
  const audioPromptBtn = document.getElementById('arenaAudioPrompt');
  const botBtn = document.getElementById('arenaSpawnBotBtn');
  const collapseBtn = document.getElementById('arenaCollapseBtn');
  const captionEl = document.getElementById('arenaLiveCaption');

  let client = null;
  let active = false;
  let matchId = null;
  let seatSide = null; // null => spectator, 'player'/'enemy'/... => human seat
  let lastBaseUrl = defaultArenaHttpUrl();
  let lastPlayerName = 'Human Commander';
  let rematchBusy = false;
  let builtMatch = null;
  let unsubCommandMw = null;
  let applyingFromServer = false;
  let targetTick = 0;
  let lastAppliedSeq = 0;
  let cmdsByTick = new Map();
  let serverHashAtTick = new Map();
  let tickAccum = 0;
  let syncOk = true;
  let wsConnected = false;
  let serverChannelEnabled = false;
  let serverPaused = false;
  let serverSpeed = 1;
  let effectiveSpeed = 1;
  let serverStatus = 'waiting';
  let seatMeta = [];
  let seriesInfo = null;
  let thoughts = [];
  let collapsed = false;
  let lastSeatRenderTick = -999;
  let broadcastMode = false;
  let autoNext = false;
  let autoNextTimer = null;
  let autoNextRemainSec = 0;
  let captionEntry = null;
  let captionTtlSec = 0;
  let obsCopyFlashT = 0;
  let lastAudience = null;
  let liveMode = false;
  let liveConfig = null;
  let liveAttachTimer = null;
  let livePollCtrl = null;
  let liveEpoch = 0;

  const directorCam = createArenaDirectorCam({
    getWorld: () => app.world,
    getCamera: () => app.camera,
    getGame: () => app.game,
    isSpectating: () => active && !seatSide,
  });

  function clearLiveWatch() {
    if (liveAttachTimer) { clearTimeout(liveAttachTimer); liveAttachTimer = null; }
    if (livePollCtrl) { try { livePollCtrl.abort(); } catch { /* ignore */ } livePollCtrl = null; }
  }

  function postApi(route, payload, method = 'POST') {
    const origin = (lastBaseUrl || '').replace(/\/$/, '');
    const opts = { method, ...(typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(8000) } : {}) };
    if (payload !== undefined) { opts.headers = { 'Content-Type': 'application/json' }; opts.body = JSON.stringify(payload); }
    return fetch(`${origin}${route}`, opts).then(async r => { const d = await r.json().catch(() => ({})); return r.ok ? d : { ok: false, error: d.error || `HTTP ${r.status}`, ...d }; });
  }

  const audienceOverlay = createAudienceOverlay({
    getBaseUrl: () => lastBaseUrl,
    onSendEvent: payload => (client && matchId ? client.sendAudienceEvent(matchId, payload) : Promise.resolve({ ok: false, error: 'Offline' })),
    onBridgeIngest: payload => postApi('/api/arena/bridge/ingest', payload),
    onAnchorSpeak: payload => (client && matchId ? client.speakAnchor(matchId, payload) : Promise.resolve({ ok: false, error: 'Offline' })),
    onFetchViewers: () => (client ? client.listViewers('loyalty', 16) : Promise.resolve({ viewers: [] })),
    onFetchHealth: () => (client ? client.health() : Promise.resolve(null)),
    onChannelControl: body => postApi('/api/arena/channel', body),
    onBiliConnect: roomId => postApi('/api/arena/bridge/bilibili', { roomId }),
    onBiliDisconnect: () => postApi('/api/arena/bridge/bilibili', undefined, 'DELETE'),
    onAnchorConfig: body => postApi('/api/arena/anchor/config', body),
    onAnchorTrigger: () => postApi('/api/arena/anchor/trigger', { matchId }),
    onCopyChapters: text => copyToClipboard(text),
    onConsoleToggle: () => renderHudHeader(),
    onRematch: swap => triggerRematch(!!swap),
    onCancelAutoNext: () => {
      autoNext = false;
      stopAutoNextCountdown();
      renderHudHeader();
    },
  });

  const broadcastAtmosphere = createBroadcastAtmosphere({
    getSound: () => app.sound,
    onFocus: (x, y) => directorCam.focusAt(x, y, 5.5),
    onSpotlight3D: spec => app.renderer?.setBroadcastSpotlight?.(spec),
  });

  const anchorStudio = createAnchorStudio({
    getSound: () => app.sound,
    getBaseUrl: () => lastBaseUrl,
    onFocus: (x, y) => directorCam.focusAt(x, y, 5.5),
    onAutoFocus: entry => {
      if (!active || seatSide || !entry) return;
      if (directorCam.autoCam && Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
        directorCam.syncToBeat({ ...entry, caster: true, holdSec: 6.4 });
      }
      if (entry.slowMo && !serverPaused) directorCam.triggerSlowMo(1.25);
    },
    onVoiceStateChange: isSpeaking => {
      app.sound?.setAnchorDucking?.(isSpeaking);
      broadcastAtmosphere.setAnchorSpeaking(isSpeaking);
      renderHudHeader();
    },
  });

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
    syncOk = (computeWorldHash(world) === expected);
    if (serverHashAtTick.size > 32) {
      for (const k of serverHashAtTick.keys()) {
        if (k < world.tickCount - 10) serverHashAtTick.delete(k);
      }
    }
  }

  function isDebriefOverlayOpen() {
    const ov = typeof document !== 'undefined' ? document.getElementById('overlay') : null;
    return !!(ov && !ov.classList.contains('hidden'));
  }

  function stopAutoNextCountdown() {
    if (autoNextTimer) {
      clearInterval(autoNextTimer);
      autoNextTimer = null;
    }
    autoNextRemainSec = 0;
    audienceOverlay.setAutoNext?.(0);
  }

  function syncDebriefBar(show) {
    syncArenaDebriefRematchBar({
      show,
      autoNext,
      autoNextRemainSec,
      rematchBusy,
      onRematch: swap => triggerRematch(swap),
      onCancelAutoNext: () => {
        autoNext = false;
        stopAutoNextCountdown();
        syncDebriefBar(true);
      },
    });
  }

  function startAutoNextCountdown() {
    if (!autoNext || seatSide || rematchBusy || autoNextTimer) return;
    // In 24/7 Live Channel mode when server Showrunner is active, let Showrunner launch the curated next episode cleanly!
    if (liveMode && serverChannelEnabled) {
      audienceOverlay.setAutoNext?.(14);
      return;
    }
    autoNextRemainSec = 15;
    audienceOverlay.setAutoNext?.(autoNextRemainSec);
    syncDebriefBar(true);
    autoNextTimer = setInterval(() => {
      if (!active || !autoNext || rematchBusy) {
        stopAutoNextCountdown();
        return;
      }
      autoNextRemainSec--;
      if (autoNextRemainSec <= 0) {
        stopAutoNextCountdown();
        triggerRematch(false, { rotateMap: true });
      } else {
        audienceOverlay.setAutoNext?.(autoNextRemainSec);
        syncDebriefBar(true);
      }
    }, 1000);
  }

  function setBroadcastMode(on) {
    broadcastMode = !!on && !seatSide;
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('arena-broadcast', active && broadcastMode);
      if (typeof window !== 'undefined' && typeof Event === 'function') {
        window.dispatchEvent(new Event('resize'));
      }
    }
  }

  function renderLiveCaption() {
    renderArenaLiveCaption({
      captionEl,
      active,
      seatSide,
      captionEntry,
      captionTtlSec,
      debriefOpen: isDebriefOverlayOpen(),
      anchorStudioVisible: anchorStudio.visible,
      autoCam: directorCam.autoCam,
      onFocusAt: (x, y, cd) => directorCam.focusAt(x, y, cd),
    });
  }

  function showLiveCaption(entry) {
    if (!captionEl || !active || seatSide || !entry || isDebriefOverlayOpen()) return;
    const isIdle = entry.kind !== 'event' && !entry.caster && (/^Holding formation/i.test(entry.thought || '') || /^保持阵型待命/.test(entry.thoughtZh || ''));
    if (isIdle) return;
    const isCaster = Boolean(entry.caster || entry.tagZh || entry.kind === 'event');
    const curIsCaster = Boolean(captionEntry && (captionEntry.caster || captionEntry.tagZh || captionEntry.kind === 'event'));
    const speedMul = Math.max(1, Number(serverSpeed) || 1);
    const minHold = Math.min(3.5, 1.5 * Math.sqrt(speedMul));
    if (!isCaster && curIsCaster && captionTtlSec > minHold) return;
    if (isCaster && curIsCaster && captionTtlSec > minHold) {
      const nextPrio = Number(entry.priority) || 2;
      const curPrio = Number(captionEntry.priority) || 2;
      if (nextPrio <= curPrio && captionTtlSec > (captionEntry._maxTtl || 6.5) - minHold) return;
      if (nextPrio < curPrio) return;
    }
    const camSynced = isCaster ? directorCam.syncToBeat(entry) : false;
    if (entry.comeback) audienceOverlay.triggerComebackFlash();
    if (isCaster && (Number(entry.priority) || 0) >= 2 && app.sound?.ctx?.state === 'running' && !app.sound.settings?.muted) {
      if (entry.tag === 'AUDIENCE DROP') app.sound.play?.({ type: 'podLand', x: entry.x, y: entry.y }, app.camera);
      else if (entry.tag === 'SUDDEN DEATH') app.sound.play?.({ type: 'siren' }, app.camera);
      else app.sound.play?.({ type: 'dramaBanner', level: entry.priority >= 3 ? 'gold' : 'info' }, app.camera);
    }
    if (entry.slowMo && !seatSide && !serverPaused) directorCam.triggerSlowMo(1.25);
    const ttl = isCaster ? Math.max(6.8, Number(entry.holdSec || 5.2) + 2.2) : 6.5;
    captionEntry = { ...entry, _camSynced: camSynced, _maxTtl: ttl };
    captionTtlSec = ttl;
    renderLiveCaption();
  }

  function isAudioRunning() {
    const s = app.sound;
    return !!(s && s.ctx && s.ctx.state === 'running' && !s.settings?.muted);
  }

  function enableLiveAudio(withChime = true) {
    const s = app.sound;
    if (!s) return;
    if (s.settings?.muted) s.setSetting?.('muted', false);
    s.unlock?.();
    if (s.musicPaused && app.world && !app.world.winner) {
      s.musicPaused = false;
      s.applyVolumes?.();
    }
    const finish = () => {
      syncAudioUi();
      anchorStudio.onAudioUnlocked();
      if (withChime && s.ctx?.state === 'running' && !s.settings?.muted) {
        s.play?.({ type: 'select' });
        if (!broadcastMode || seatSide) {
          s.playVoice?.('building_ready', { urgent: true });
        }
      }
    };
    if (s.ctx?.state === 'suspended' && typeof s.ctx.resume === 'function') {
      s.ctx.resume().then(finish).catch(() => syncAudioUi());
    } else {
      finish();
    }
  }

  function syncAudioUi() {
    syncArenaAudioUi({
      sound: app.sound,
      active,
      isHeadless: app.isHeadless,
      debriefOpen: isDebriefOverlayOpen(),
      soundBtn,
      audioPromptBtn,
      onAudioUnlocked: () => anchorStudio.onAudioUnlocked(),
    });
  }

  function renderRematchBar() {
    renderArenaRematchBar({
      rematchBarEl,
      active,
      ended: serverStatus === 'ended' || !!app.world?.winner,
      rematchBusy,
      onRematch: swap => triggerRematch(swap),
    });
  }

  function renderHudHeader() {
    if (!hudEl) return;
    const overlayOpen = active && isDebriefOverlayOpen();
    hudEl.hidden = !active || overlayOpen;
    if (!active) {
      clearArenaDebriefRematchBar();
      renderLiveCaption();
      return;
    }
    if (overlayOpen) {
      if (autoNext && !autoNextTimer && !rematchBusy) startAutoNextCountdown();
      syncDebriefBar(true);
      renderLiveCaption();
      return;
    }
    syncDebriefBar(false);
    renderArenaHudControls({
      els: {
        titleEl, statusEl, pauseBtn, speedBtn, autoCamBtn, visionBtn, broadcastBtn,
        autoNextBtn, obsCopyBtn, consoleBtn, casterVoiceBtn, danmakuBtn, botBtn, collapseBtn,
      },
      matchId,
      seatSide,
      client,
      syncOk,
      serverSpeed,
      effectiveSpeed,
      serverStatus,
      serverPaused,
      autoCam: directorCam.autoCam,
      world: app.world,
      broadcastMode,
      autoNext,
      obsCopyFlashT,
      consoleOpen: audienceOverlay.consoleOpen,
      anchorHostMode: anchorStudio.hostMode,
      anchorSpeaking: anchorStudio.speaking,
      danmakuEnabled: broadcastAtmosphere.danmakuEnabled,
      seatMeta,
      collapsed,
    });
    syncAudioUi();
    hudEl.classList.toggle('collapsed', collapsed);
    renderRematchBar();
  }

  function renderSeatsBar() {
    renderArenaSeatsBar({
      seatsEl,
      powerBarEl,
      active,
      world: app.world,
      seatMeta,
      seatSide,
      seriesInfo,
      onFocusSide: side => directorCam.focusSide(side),
      onFocusAt: (x, y, cd) => directorCam.focusAt(x, y, cd),
    });
  }

  function renderMindFeed() {
    renderArenaMindFeed({
      feedEl,
      active,
      thoughts,
      onFocusAt: (x, y, cd) => directorCam.focusAt(x, y, cd),
    });
  }

  async function triggerRematch(swapFactions = false, { rotateMap = false } = {}) {
    if (!active || !client || !matchId || rematchBusy) return;
    stopAutoNextCountdown();
    rematchBusy = true;
    renderRematchBar();
    try {
      const next = await client.controlMatch(matchId, { action: 'rematch', swapFactions, rotateMap });
      if (next?.id) {
        const nextSeat = seatSide
          ? (next.seats?.find(s => s.controller === 'human')?.side || seatSide)
          : 'spectator';
        if (!liveMode) {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('arena', next.id);
            url.searchParams.set('seat', nextSeat);
            if (broadcastMode) url.searchParams.set('broadcast', '1');
            if (autoNext) url.searchParams.set('autonext', '1');
            window.history?.replaceState?.(null, '', url.toString());
          } catch { /* ignore */ }
        }
        rematchBusy = false;
        const ov = typeof document !== 'undefined' ? document.getElementById('overlay') : null;
        if (ov) ov.classList.add('hidden');
        clearArenaDebriefRematchBar();
        joinMatch({
          matchId: next.id,
          seat: nextSeat,
          baseUrl: lastBaseUrl,
          name: lastPlayerName,
          broadcast: broadcastMode,
          autoNext,
          keepLive: liveMode,
        });
        return;
      }
    } catch (err) {
      if (app.world) {
        app.world.messages.push({ side: app.world.localSide, text: `⚠ Rematch failed: ${err.message}`, ttl: 180 });
      }
    }
    rematchBusy = false;
    renderRematchBar();
  }

  function handleSync(sync) {
    if (!active || sync.matchId !== matchId) return;
    const syncGameId = sync.gameId || sync.config?.gameId || 'red-alert';
    if (syncGameId !== 'red-alert' && syncGameId !== 'star-rift') {
      const msg = isEn()
        ? `Match [${sync.matchId}] is for "${syncGameId}" — open its dedicated client.`
        : `对局 [${sync.matchId}] 属于「${syncGameId}」，请使用对应独立客户端观战或参战。`;
      const wasLive = liveMode;
      stop({ keepLive: wasLive });
      if (app.world) app.world.messages.push({ side: app.world.localSide, text: `⚠ ${msg}`, ttl: 300 });
      else if (!wasLive) app.showFatal?.(msg);
      return;
    }
    const cfg = sync.config || {};
    const modeKey = cfg.modeKey || 'classic';
    const mode = GAME_MODES[modeKey] ?? GAME_MODES.classic;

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
      mutators: cfg.mutators || [],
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

    const syncTick = Number(sync.tick) || 0;
    const fastEnd = Math.min(syncTick, w.tickCount + MAX_SYNC_FASTFORWARD_TICKS);
    while (w.tickCount < fastEnd) {
      applyCommandsForTick(w, w.tickCount);
      builtMatch.tick();
    }
    if (w.tickCount === syncTick) {
      applyCommandsForTick(w, syncTick);
      if (sync.hash !== undefined) syncOk = (computeWorldHash(w) === sync.hash);
    } else if (sync.hash !== undefined) {
      serverHashAtTick.set(syncTick, sync.hash);
    }

    targetTick = syncTick;
    tickAccum = 0;
    serverPaused = !!sync.paused;
    serverSpeed = Number(sync.speed) || 1;
    effectiveSpeed = Number(sync.effectiveSpeed) || serverSpeed;
    serverStatus = sync.status || 'running';
    seatMeta = sync.seats || [];
    seriesInfo = sync.series || null;
    thoughts = [...(sync.thoughts || [])].slice(-60);

    app.lockstep?.destroy?.();
    app.lockstep = null;
    app.replayPlayer = null;
    app.replayRecorder = null;
    app.lastFinishedReplay = null;
    app.activeDailyChallenge = null;

    app.bindWorldSubsystems(builtMatch, { modeKey, isReplay: false, isLan: false, roomCode: matchId });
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
    directorCam.reset({ autoCamOn: !localHumanSide });
    renderHudHeader();
    setBroadcastMode(broadcastMode);
    renderSeatsBar();
    renderMindFeed();
    lastAudience = sync.audience || null;
    audienceOverlay.setActive(!localHumanSide);
    anchorStudio.setBaseUrl(lastBaseUrl);
    anchorStudio.setActive(!localHumanSide);
    broadcastAtmosphere.setActive(!localHumanSide);
    if (!localHumanSide && syncTick < 18 * TICK_RATE) {
      broadcastAtmosphere.showMatchIntro({
        matchId: sync.matchId,
        map: sync.config?.map,
        seatMeta,
        series: seriesInfo,
        season: lastAudience?.season || null,
      });
    }
    if (lastAudience) {
      broadcastAtmosphere.syncInitial?.(lastAudience);
      audienceOverlay.update(lastAudience, seatMeta);
      anchorStudio.syncFromAudience(lastAudience);
      broadcastAtmosphere.update(lastAudience);
    }
    if (thoughts.length) showLiveCaption(thoughts[thoughts.length - 1]);
    renderLiveCaption();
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
    if (bundle.series) seriesInfo = bundle.series;
    if (Array.isArray(bundle.seats)) {
      for (const upd of bundle.seats) {
        const existing = seatMeta.find(s => s.side === upd.side);
        if (existing) Object.assign(existing, upd);
      }
    }
    if (Array.isArray(bundle.thoughts) && bundle.thoughts.length) {
      const seenSeq = new Set(thoughts.map(t => t.seq));
      let added = false;
      let bestCaption = null;
      const captionRank = t => (t.caster || t.tagZh ? 10 + (Number(t.priority) || 1) : t.kind === 'event' ? 10 : 1);
      for (const th of bundle.thoughts) {
        if (!seenSeq.has(th.seq)) {
          thoughts.push(th);
          added = true;
          if (!bestCaption || captionRank(th) >= captionRank(bestCaption)) bestCaption = th;
        }
      }
      if (thoughts.length > 80) thoughts.splice(0, thoughts.length - 80);
      if (added) {
        renderMindFeed();
        if (bestCaption) showLiveCaption(bestCaption);
      }
    }
    if (bundle.audience) {
      lastAudience = bundle.audience;
      audienceOverlay.update(lastAudience, seatMeta);
      anchorStudio.syncFromAudience(lastAudience);
      broadcastAtmosphere.update(lastAudience);
      renderLiveCaption();
    }
    renderHudHeader();
  }

  function stepFrame(dt) {
    if (!active || !builtMatch) return;
    const w = builtMatch.world;
    const behind = targetTick - w.tickCount;

    if (behind > 0) {
      const draining = serverPaused || serverStatus === 'ended';
      const inSlowMo = !seatSide && directorCam.slowMoSec > 0 && !draining && behind < 85;
      const playSpeed = inSlowMo ? 0.35 : Math.max(0.1, draining ? serverSpeed : (effectiveSpeed || serverSpeed || 1));
      const cushion = seatSide ? 1 : 2;
      const paceMul = inSlowMo
        ? 1.0
        : draining
          ? (behind > 300 ? 300 : behind > 45 ? 10 : 1.2)
          : behind > 300 ? 300
            : behind > 45 ? 10
              : behind > 18 ? 4
                : behind > cushion + 4 ? 1.65
                  : behind > cushion ? 1.08
                    : behind === cushion ? 1.0
                      : 0.84;
      const stepCap = inSlowMo ? 2 : (behind > 300 ? 180 : behind > 45 ? 60 : 18);
      tickAccum += dt * TICK_RATE * playSpeed * paceMul;
      let steps = Math.min(behind, Math.min(stepCap, Math.floor(tickAccum)));
      if (steps > 0) {
        tickAccum -= steps;
        while (steps-- > 0 && w.tickCount < targetTick) {
          applyCommandsForTick(w, w.tickCount);
          builtMatch.tick();
          if (cmdsByTick.has(w.tickCount)) applyCommandsForTick(w, w.tickCount);
          checkHash(w);
        }
      }
      if (w.tickCount === targetTick) {
        applyCommandsForTick(w, targetTick);
        checkHash(w);
        tickAccum = Math.min(tickAccum, 0.5);
      }
    } else {
      applyCommandsForTick(w, w.tickCount);
      checkHash(w);
      tickAccum = 0;
    }

    const abortSlowMo = serverPaused || serverStatus === 'ended' || isDebriefOverlayOpen();
    directorCam.update(dt, { world: w, abortSlowMo });
    audienceOverlay.tick(dt);
    anchorStudio.tick(dt);
    broadcastAtmosphere.tick(dt);

    if (captionTtlSec > 0) {
      captionTtlSec = Math.max(0, captionTtlSec - dt);
      if (captionTtlSec <= 0) renderLiveCaption();
    }
    if (obsCopyFlashT > 0) {
      obsCopyFlashT = Math.max(0, obsCopyFlashT - dt);
      if (obsCopyFlashT <= 0) renderHudHeader();
    }

    if (hudEl && !hudEl.hidden && isDebriefOverlayOpen()) {
      renderHudHeader();
    } else if (w.tickCount - lastSeatRenderTick >= 15) {
      lastSeatRenderTick = w.tickCount;
      renderSeatsBar();
      renderHudHeader();
    }
  }

  function onSpectatorKey(e) {
    if (!active || seatSide || !app.world) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.key === '1' && seatMeta[0]?.side) directorCam.focusSide(seatMeta[0].side);
    else if (e.key === '2' && seatMeta[1]?.side) directorCam.focusSide(seatMeta[1].side);
    else if (e.key === '3' && seatMeta.length > 2 && seatMeta[2]?.side) directorCam.focusSide(seatMeta[2].side);
    else if (e.key === '4' && seatMeta.length > 3 && seatMeta[3]?.side) directorCam.focusSide(seatMeta[3].side);
    else if (e.key === '0' || (e.key === '3' && seatMeta.length <= 2)) {
      const ob = app.world.activeObjective;
      directorCam.focusAt(ob ? ob.x : app.world.w * 0.5, ob ? ob.y : app.world.h * 0.5, 4.5);
    } else if (e.key === 'a' || e.key === 'A') autoCamBtn?.click();
    else if (e.key === 'b' || e.key === 'B') broadcastBtn?.click();
    else if (e.key === 'd' || e.key === 'D') consoleBtn?.click();
    else if (e.key === 'c' || e.key === 'C') casterVoiceBtn?.click();
    else if (e.key === 'm' || e.key === 'M') soundBtn?.click();
  }

  function joinMatch({ matchId: id, seat = 'spectator', baseUrl = defaultArenaHttpUrl(), name = 'Human Commander', broadcast = false, autoNext: wantAutoNext = false, keepLive = false }) {
    stop({ keepLive });
    matchId = String(id || '').trim().toUpperCase();
    seatSide = (seat && seat !== 'spectator') ? seat : null;
    lastBaseUrl = baseUrl;
    lastPlayerName = name;
    rematchBusy = false;
    active = true;
    autoNext = !!wantAutoNext && !seatSide;
    setBroadcastMode(!!broadcast && !seatSide);
    if (!seatSide && typeof window !== 'undefined') {
      window.addEventListener('keydown', onSpectatorKey);
    }
    syncOk = true;
    collapsed = false;
    client = new ArenaClient(baseUrl, { isEn });
    client.subscribeMatch(matchId, {
      side: seatSide,
      claimHuman: !!seatSide,
      name,
      onSync: payload => {
        wsConnected = true;
        handleSync(payload);
      },
      onBundle: handleBundle,
      onAnchorVoice: msg => {
        if (!active || seatSide || !msg?.entry) return;
        anchorStudio.onAnchorVoice(msg.entry);
        renderLiveCaption();
        renderHudHeader();
      },
      onRtt: () => renderHudHeader(),
      onError: msg => {
        if (app.world) app.world.messages.push({ side: app.world.localSide, text: `⚠ ${msg}`, ttl: 240 });
        renderHudHeader();
      },
      onClose: () => {
        wsConnected = false;
        if (active && (!app.world || !app.world.winner)) {
          syncOk = false;
          renderHudHeader();
        }
      },
    });
    renderHudHeader();
  }

  function stop({ keepLive = false } = {}) {
    if (!keepLive) {
      liveMode = false;
      liveConfig = null;
      liveEpoch++;
      clearLiveWatch();
    }
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onSpectatorKey);
    stopAutoNextCountdown();
    active = false;
    setBroadcastMode(false);
    audienceOverlay.setActive(false);
    anchorStudio.setActive(false);
    broadcastAtmosphere.setActive(false);
    lastAudience = null;
    directorCam.reset({ autoCamOn: false });
    autoNext = false;
    captionEntry = null;
    captionTtlSec = 0;
    if (captionEl) captionEl.hidden = true;
    if (audioPromptBtn) audioPromptBtn.hidden = true;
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
    seriesInfo = null;
    game.isArena = false;
    clearArenaDebriefRematchBar();
    if (hudEl) hudEl.hidden = true;
  }

  if (pauseBtn) pauseBtn.onclick = () => { if (active) client?.sendControl({ action: serverPaused ? 'resume' : 'pause' }); };
  if (speedBtn) speedBtn.onclick = () => {
    if (!active) return;
    const idx = SPEEDS.indexOf(serverSpeed);
    client?.sendControl({ action: 'speed', speed: SPEEDS[(idx + 1) % SPEEDS.length] });
  };
  if (autoCamBtn) autoCamBtn.onclick = () => {
    if (!active || seatSide) return;
    directorCam.setAutoCam(!directorCam.autoCam);
    renderHudHeader();
  };
  if (visionBtn) visionBtn.onclick = () => {
    if (!active || !app.world || seatSide) return;
    const sides = [null, ...app.world.sideIds];
    app.world.observerVision = sides[(sides.indexOf(app.world.observerVision ?? null) + 1) % sides.length];
    app.world.fogVersion++;
    renderHudHeader();
  };
  if (broadcastBtn) broadcastBtn.onclick = () => {
    if (!active || seatSide) return;
    setBroadcastMode(!broadcastMode);
    renderHudHeader();
  };
  if (autoNextBtn) autoNextBtn.onclick = () => {
    if (!active || seatSide) return;
    autoNext = !autoNext;
    if (!autoNext) stopAutoNextCountdown();
    renderHudHeader();
  };
  if (obsCopyBtn) obsCopyBtn.onclick = async () => {
    if (!active) return;
    const origin = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : `${lastBaseUrl}/`;
    const q = new URLSearchParams({ live: '1', broadcast: '1', autonext: '1', quality: 'high' });
    try {
      const curParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      if (curParams?.get('lang')) q.set('lang', curParams.get('lang'));
      if (curParams?.get('arenaUrl')) q.set('arenaUrl', curParams.get('arenaUrl'));
    } catch { /* ignore */ }
    await copyToClipboard(`${origin}?${q.toString()}`);
    obsCopyFlashT = 2.0;
    renderHudHeader();
  };
  if (consoleBtn) consoleBtn.onclick = () => { if (active && !seatSide) { audienceOverlay.toggleConsole(); renderHudHeader(); } };
  if (casterVoiceBtn) casterVoiceBtn.onclick = () => {
    if (!active || seatSide) return;
    anchorStudio.cycleHostMode();
    if (anchorStudio.voiceEnabled && !isAudioRunning()) enableLiveAudio(false);
    renderHudHeader();
  };
  if (danmakuBtn) danmakuBtn.onclick = () => { if (active && !seatSide) { broadcastAtmosphere.toggleDanmaku(); renderHudHeader(); } };
  if (soundBtn) soundBtn.onclick = () => {
    if (!active) return;
    if (isAudioRunning()) { app.sound?.setSetting?.('muted', true); syncAudioUi(); }
    else enableLiveAudio(true);
  };
  if (audioPromptBtn) audioPromptBtn.onclick = () => { if (active) enableLiveAudio(true); };
  if (botBtn) botBtn.onclick = () => { if (active) client?.sendControl({ action: 'spawnDemoBot' }); };
  if (collapseBtn) collapseBtn.onclick = () => { collapsed = !collapsed; renderHudHeader(); };

  function joinLiveChannel({ baseUrl = defaultArenaHttpUrl(), broadcast = true, autoNext: wantAutoNext = true } = {}) {
    clearLiveWatch();
    const myEpoch = ++liveEpoch;
    const origin = String(baseUrl || defaultArenaHttpUrl()).replace(/\/$/, '');
    liveMode = true;
    liveConfig = { baseUrl: origin, broadcast: !!broadcast, autoNext: !!wantAutoNext };

    const scheduleNext = ms => {
      if (!liveMode || myEpoch !== liveEpoch) return;
      liveAttachTimer = setTimeout(probe, ms);
    };

    const probe = async () => {
      if (!liveMode || myEpoch !== liveEpoch) return;
      liveAttachTimer = null;
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      livePollCtrl = ctrl;
      const pollTimeout = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
      try {
        const res = await fetch(`${origin}/api/arena/live/current`, ctrl ? { signal: ctrl.signal } : undefined);
        if (!liveMode || myEpoch !== liveEpoch) return;
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.channelEnabled === 'boolean') serverChannelEnabled = data.channelEnabled;
          const remoteGameId = data?.match?.gameId || data?.gameId || 'red-alert';
          const supportedGame = remoteGameId === 'red-alert' || remoteGameId === 'star-rift';
          const remoteStatus = data?.match?.status ?? data?.status ?? null;
          const currentEnded = serverStatus === 'ended' || !!app.world?.winner;
          const needSwitch = !active
            || !syncOk
            || !wsConnected
            || (data?.matchId && data.matchId !== matchId && (currentEnded || remoteStatus === 'running' || remoteStatus === 'waiting'));
          if (supportedGame && data?.matchId && needSwitch && (!active || data.matchId !== matchId || !syncOk || !wsConnected)) {
            app.sound?.unlock?.();
            const ov = typeof document !== 'undefined' ? document.getElementById('overlay') : null;
            if (ov) ov.classList.add('hidden');
            clearArenaDebriefRematchBar();
            joinMatch({
              matchId: data.matchId,
              seat: 'spectator',
              baseUrl: origin,
              broadcast: liveConfig.broadcast,
              autoNext: liveConfig.autoNext,
              keepLive: true,
            });
          }
        }
      } catch { /* retry cleanly on transient server restart */ }
      finally {
        if (pollTimeout) clearTimeout(pollTimeout);
        if (livePollCtrl === ctrl) livePollCtrl = null;
      }
      const runningHealthy = active && syncOk && serverStatus !== 'ended' && !app.world?.winner;
      scheduleNext(runningHealthy ? 5000 : 2500);
    };
    probe();
  }

  return {
    get active() { return active; },
    get matchId() { return matchId; },
    get seatSide() { return seatSide; },
    get syncOk() { return syncOk; },
    get targetTick() { return targetTick; },
    joinMatch,
    joinLiveChannel,
    stepFrame,
    stop,
    syncAudioUi,
    refreshLanguage() {
      renderHudHeader();
      renderSeatsBar();
      renderMindFeed();
      audienceOverlay.refreshLanguage(seatMeta);
      anchorStudio.refreshLanguage();
      broadcastAtmosphere.refreshLanguage(lastAudience);
    },
  };
}
