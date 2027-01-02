// L4 App Shell — Deterministic Replay Playback, Highlight Scrubbing, Rewind Takeover & Battle Poster Export

import { TICK_RATE } from '../config.js';
import { copyToClipboard, shareNative } from '../platform/runtime.js';
import { CAMPAIGN_MISSIONS } from '../sim/campaign.js';
import {
  attachReplayRecorder, createReplayPlayer, encodeReplayCode, decodeReplayCode,
  loadReplayLibrary, saveReplayToLibrary, deleteReplayFromLibrary, extractReplayHighlights,
  findAdjacentReplayHighlight,
} from '../sim/replay.js';
import { escapeHtml } from '../ui/html.js';
import { describeSeats } from '../ui/lobby.js';
import { exportBattlePosterPng, computeTurningPointRewindTick } from '../ui/scoreboard.js';
import { dict, isEn, locText } from '../i18n/i18n.js';

export const REPLAY_SPEEDS = [0.5, 1, 2, 4, 8];

export function createReplayController(app) {
  const { game, camera } = app;
  const replayDialog = document.getElementById('replayDialog');
  const replayList = document.getElementById('replayList');
  const replayCodeInput = document.getElementById('replayCodeInput');
  const replayImportMsg = document.getElementById('replayImportMsg');
  const rpPlayBtn = document.getElementById('rpPlayBtn');
  const rpSpeedBtn = document.getElementById('rpSpeedBtn');
  const rpPrevMark = document.getElementById('rpPrevMark');
  const rpNextMark = document.getElementById('rpNextMark');
  const rpScrub = document.getElementById('rpScrub');
  const rpClock = document.getElementById('rpClock');
  let replaySpeedIdx = 1;
  let scrubbingReplay = false;
  let actionCursor = 0;
  let currentReplayMarkers = [];

  function fmtTickClock(ticks) {
    const s = Math.max(0, Math.floor(ticks / TICK_RATE));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function seekReplayTo(targetTick, focusPos = null) {
    const rp = app.replayPlayer;
    if (!rp) return false;
    const prevWorld = rp.world;
    rp.seekToTick(targetTick);
    if (rp.world !== prevWorld) {
      app.match = rp.match;
      app.world = rp.world;
      game.world = app.world;
      app.renderer?.setWorld(app.world);
      app.minimap?.setWorld(app.world);
      if (app.input) {
        app.input.world = app.world;
        app.input.clearTabPool?.();
      }
      if (app.ui) app.ui.setWorld ? app.ui.setWorld(app.world) : (app.ui.world = app.world);
      if (app.onboarding) app.onboarding.world = app.world;
      app.drama?.reset?.();
      game.selection.clear();
      app.stepper?.reset?.();
      if (window.__dbg) {
        window.__dbg.world = app.world;
        window.__dbg.match = app.match;
      }
    }
    if (app.world?.campaignState) {
      const cs = app.world.campaignState;
      app.drama?.setObjective?.(cs.act, cs.name, cs.stage, cs.total, cs.objective, cs.bonus?.text, cs.bonus?.done);
    }
    if (app.world?.tod) app.renderer?.setTimeOfDay?.(app.world.tod);
    if (app.world?.weather) app.renderer?.setWeather?.(app.world.weather);
    if (focusPos && Number.isFinite(focusPos.x) && Number.isFinite(focusPos.y)) {
      camera.x = focusPos.x;
      camera.y = focusPos.y;
      app.renderer?.cancelCameraFocus?.();
      game.userCam = true;
    }
    syncReplayBar();
    app.sound?.play?.({ type: 'select' });
    return true;
  }

  function jumpReplayHighlight(dir = 1) {
    const rp = app.replayPlayer;
    if (!rp || !currentReplayMarkers.length) return false;
    const target = findAdjacentReplayHighlight(currentReplayMarkers, rp.world.tickCount, dir);
    if (!target) return false;
    seekReplayTo(target.tick, Number.isFinite(target.x) && Number.isFinite(target.y) ? { x: target.x, y: target.y } : null);
    if (app.world) {
      const en = isEn();
      app.world.messages.push({
        side: app.world.localSide,
        text: `${target.icon} ${en ? target.labelEn : target.labelZh} (${target.clock})`,
        ttl: 110,
      });
    }
    return true;
  }

  async function copyReplayShareCode(replay, feedbackEl = null) {
    const code = encodeReplayCode(replay);
    if (!code) return false;
    await copyToClipboard(code);
    if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
      await shareNative(isEn() ? 'Future War Replay Code' : '未来战争 录像分享码', code);
    }
    const msg = isEn() ? `✓ Copied replay code (${code.length} chars)` : `✓ 已复制录像分享码（${code.length} 字符）`;
    if (feedbackEl) feedbackEl.textContent = msg;
    if (app.world) app.world.messages.push({ side: app.world.localSide || 'player', text: msg, ttl: 150 });
    return true;
  }

  function renderReplayMarkers(replay) {
    const host = document.getElementById('rpMarkers');
    if (!host) return;
    const markers = extractReplayHighlights(replay);
    currentReplayMarkers = markers;
    if (rpPrevMark) rpPrevMark.disabled = markers.length === 0;
    if (rpNextMark) rpNextMark.disabled = markers.length === 0;
    const en = isEn();
    host.innerHTML = markers.map((m, i) =>
      `<button type="button" class="rp-marker kind-${m.kind}" data-idx="${i}" data-tick="${m.tick}" style="left:${m.pct}%" title="${m.icon} ${en ? m.labelEn : m.labelZh} (${m.clock})"></button>`,
    ).join('');
    for (const btn of host.querySelectorAll('.rp-marker[data-tick]')) {
      btn.onclick = () => {
        const m = markers[Number(btn.dataset.idx)];
        seekReplayTo(Number(btn.dataset.tick), m && Number.isFinite(m.x) && Number.isFinite(m.y) ? { x: m.x, y: m.y } : null);
      };
    }
  }

  function syncReplayBar() {
    const rp = app.replayPlayer;
    if (!rp) return;
    const cur = rp.world.tickCount;
    const end = rp.endTick;
    if (rpScrub && !scrubbingReplay) rpScrub.value = String(Math.round((cur / end) * 1000));
    if (rpClock) rpClock.textContent = `${fmtTickClock(cur)} / ${fmtTickClock(end)}`;
    if (rpPlayBtn) rpPlayBtn.textContent = game.paused ? '▶' : 'Ⅱ';
    if (rpSpeedBtn) rpSpeedBtn.textContent = `${REPLAY_SPEEDS[replaySpeedIdx]}×`;
    const tkBtn = document.getElementById('rpTakeoverBtn');
    if (tkBtn) tkBtn.disabled = !!rp.world.winner;
  }

  function startReplay(replay) {
    const player = createReplayPlayer(replay);
    if (!player) return false;
    app.arena?.stop?.();
    if (app.lockstep || game.isLan) app.lanLobby?.client?.sendMatchEnd?.(!app.world?.winner);
    app.lockstep?.destroy?.();
    app.lockstep = null;
    app.clearLanPending?.();
    app.lanRoomCode = null;
    app.lanLobby?.resetMatchFlag?.();
    app.replayRecorder = null;
    app.replayPlayer = player;
    replaySpeedIdx = 1;
    game.selection = new Set();
    app.lastFinishedReplay = replay;
    const cfg = replay.config;
    const mission = cfg.mission ? CAMPAIGN_MISSIONS[cfg.mission] : null;
    replayDialog?.close?.();
    document.getElementById('overlay')?.classList.add('hidden');
    app.bindWorldSubsystems(player.match, { mission, modeKey: cfg.modeKey, isReplay: true });
    renderReplayMarkers(replay);
    syncReplayBar();
    return true;
  }

  function takeOverReplay(preferredSide = null) {
    const rp = app.replayPlayer;
    if (!rp || !app.world || app.world.winner) return false;
    const pickedSide = preferredSide || app.world.observerVision || null;
    const res = rp.takeCommand(pickedSide);
    if (!res) return false;
    app.replayPlayer = null;
    app.lastFinishedReplay = null;
    app.match = res.match;
    app.world = res.world;
    game.world = app.world;
    game.paused = false;
    game.selection = new Set();
    game.userPlay = true;
    app.input?.clearTabPool?.();
    app.input?.clearAimModes?.();
    app.replayRecorder = attachReplayRecorder(app.match, res.replayConfig, {
      seedCommands: res.priorCommands,
      seedTakeovers: res.priorTakeovers,
    });
    app.saves?.renderSaveSlots();
    const rpBar = document.getElementById('replayBar');
    if (rpBar) rpBar.hidden = true;
    document.body.classList.remove('observing');
    if (app.renderer) app.renderer.lastFogTick = -1;
    if (app.sound) app.sound.humanSide = app.world.localSide;
    app.minimap?.setWorld?.(app.world);
    app.ui?.setWorld?.(app.world);
    app.mobileShell?.syncUi?.();
    if (app.onboarding) app.onboarding.world = app.world;
    const modeKey = res.replayConfig?.modeKey || 'classic';
    const mission = res.replayConfig?.mission ? CAMPAIGN_MISSIONS[res.replayConfig.mission] : null;
    app.ui?.setDiffBadgeContext?.({
      modeKey,
      isReplay: false,
      isLan: false,
      roomCode: null,
      mission,
      seatsLabel: describeSeats(app.world.seats),
    });
    app.ui?.refreshLanguage?.();
    const home = app.world.buildingsOf(res.side)[0] || app.world.unitsOf(res.side)[0];
    if (home) { camera.x = home.x; camera.y = home.y; game.userCam = true; }
    if (app.world?.campaignState) {
      const cs = app.world.campaignState;
      app.drama?.setObjective?.(cs.act, cs.name, cs.stage, cs.total, cs.objective, cs.bonus?.text, cs.bonus?.done);
    }
    if (app.world?.tod) app.renderer?.setTimeOfDay?.(app.world.tod);
    if (app.world?.weather) app.renderer?.setWeather?.(app.world.weather);
    app.drama?.consumeEvents?.(app.world.events, app.world);
    app.sound?.play?.({ type: 'ready', kind: 'building' });
    app.syncDebugHandle(window.__dbg
      ? { ...window.__dbg, world: app.world, match: app.match, replayPlayer: null }
      : {
        world: app.world, game, camera, renderer: app.renderer, input: app.input, sound: app.sound,
        ui: app.ui, minimap: app.minimap, drama: app.drama, onboarding: app.onboarding,
        match: app.match, replayPlayer: null, lockstep: app.lockstep, lanLobby: app.lanLobby,
      });
    return true;
  }

  function getRewindTurningPointInfo() {
    if (!app.lastFinishedReplay || !app.world || app.world.observing || app.world.replaying || app.lockstep) return null;
    return computeTurningPointRewindTick(app.world, app.lastFinishedReplay, 10);
  }

  function rewindToTurningPoint() {
    const info = getRewindTurningPointInfo();
    if (!info || !app.lastFinishedReplay) return false;
    const rep = app.lastFinishedReplay;
    const mySide = app.world?.localSide || null;
    if (!startReplay(rep) || !app.replayPlayer) return false;
    seekReplayTo(info.tick);
    const ok = takeOverReplay(mySide);
    if (ok && app.world) {
      app.world.messages.push({
        side: app.world.localSide,
        text: isEn()
          ? `⚡ Rewound to ${info.clock} — rewrite the turning point!`
          : `⚡ 已回溯至 ${info.clock} 转折点前 — 改写战局！`,
        ttl: 150,
      });
    }
    return ok;
  }

  function renderReplayDialog() {
    if (!replayList) return;
    const en = isEn();
    const list = loadReplayLibrary();
    if (replayImportMsg) replayImportMsg.textContent = '';
    if (!list.length) {
      replayList.innerHTML = `<div class="rp-empty">${en ? 'No saved replays yet. Finish any skirmish, campaign, or survival match to record automatically!' : '暂无本地录像。打完任意一局遭遇战、战役或无尽生存后将自动归档，也可上方粘贴分享码观看！'}</div>`;
      return;
    }
    replayList.innerHTML = list.map(r => {
      const m = r.meta || {};
      const title = escapeHtml(`${locText(m.label || '战区对抗')} · ${m.clock || '00:00'}`);
      const sub = escapeHtml(`${en ? 'Kills' : '击毁'} ${Math.max(0, Number(m.kills) || 0)}${Number(m.wave) > 0 ? ` · ${en ? `Wave ${Number(m.wave)}` : `第 ${Number(m.wave)} 波`}` : ''} · ${Math.max(0, Number(m.cmdCount) || 0)} ${en ? 'cmds' : '指令'}`);
      return `<div class="rp-item" data-id="${escapeHtml(r.id)}"><div class="rp-item-meta"><b>${title}</b><small>${sub}</small></div>` +
        `<div class="rp-item-btns"><button type="button" class="rp-watch" data-act="watch">${en ? '▶ Watch' : '▶ 播放'}</button>` +
        `<button type="button" data-act="copy">${en ? 'Copy Code' : '分享码'}</button>` +
        `<button type="button" data-act="del">×</button></div></div>`;
    }).join('');
    for (const row of replayList.querySelectorAll('.rp-item[data-id]')) {
      const id = row.dataset.id;
      const item = list.find(x => x.id === id);
      row.querySelector('[data-act="watch"]').onclick = () => { app.sound?.unlock?.(); startReplay(item); };
      row.querySelector('[data-act="copy"]').onclick = () => copyReplayShareCode(item, replayImportMsg);
      const delBtn = row.querySelector('[data-act="del"]');
      delBtn.onclick = () => {
        if (document.body?.classList?.contains('is-mobile') && delBtn.dataset.armed !== '1') {
          delBtn.dataset.armed = '1';
          delBtn.textContent = en ? 'Sure?' : '确认?';
          setTimeout(() => {
            if (delBtn.isConnected && delBtn.dataset.armed === '1') {
              delete delBtn.dataset.armed;
              delBtn.textContent = '×';
            }
          }, 3000);
          return;
        }
        deleteReplayFromLibrary(id);
        renderReplayDialog();
      };
    }
  }

  game.onReplayJumpHighlight = dir => jumpReplayHighlight(dir);
  document.getElementById('replayBtn')?.addEventListener('click', () => { renderReplayDialog(); replayDialog?.showModal?.(); });
  document.getElementById('closeReplay')?.addEventListener('click', () => replayDialog?.close?.());
  document.getElementById('importReplayBtn')?.addEventListener('click', () => {
    const parsed = decodeReplayCode(replayCodeInput?.value || '');
    if (!parsed) {
      if (replayImportMsg) replayImportMsg.textContent = isEn() ? '⚠ Invalid FW1: replay code' : '⚠ 录像分享码格式无效（需以 FW1: 开头）';
      app.sound?.play?.({ type: 'error' });
      return;
    }
    saveReplayToLibrary(parsed);
    app.sound?.unlock?.();
    startReplay(parsed);
  });
  document.getElementById('rewindTurnBtn')?.addEventListener('click', () => { app.sound?.unlock?.(); rewindToTurningPoint(); });
  document.getElementById('watchReplayBtn')?.addEventListener('click', () => { if (app.lastFinishedReplay) startReplay(app.lastFinishedReplay); });
  document.getElementById('copyReplayBtn')?.addEventListener('click', () => { if (app.lastFinishedReplay) copyReplayShareCode(app.lastFinishedReplay); });
  document.getElementById('exportPosterBtn')?.addEventListener('click', () => {
    if (!app.world) return;
    const replayCode = app.lastFinishedReplay ? encodeReplayCode(app.lastFinishedReplay) : '';
    const res = exportBattlePosterPng(app.world, { en: isEn(), replayCode });
    app.sound?.play?.({ type: 'select', heavy: true });
    const btn = document.getElementById('exportPosterBtn');
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = res?.shared
        ? (isEn() ? '✓ SHARE SHEET OPENED' : '✓ 已唤起战报分享')
        : (isEn() ? '✓ PNG EXPORTED' : '✓ 已导出战报 PNG');
      setTimeout(() => { btn.textContent = isEn() ? dict('en').exportPosterBtn : dict('zh').exportPosterBtn || prev; }, 2200);
    }
  });
  if (rpPlayBtn) rpPlayBtn.onclick = () => { game.paused = !game.paused; syncReplayBar(); };
  if (rpSpeedBtn) rpSpeedBtn.onclick = () => { replaySpeedIdx = (replaySpeedIdx + 1) % REPLAY_SPEEDS.length; syncReplayBar(); };
  if (rpPrevMark) rpPrevMark.onclick = () => { jumpReplayHighlight(-1); };
  if (rpNextMark) rpNextMark.onclick = () => { jumpReplayHighlight(1); };
  if (rpScrub) {
    rpScrub.oninput = () => {
      scrubbingReplay = true;
      const rp = app.replayPlayer;
      if (rp && rpClock) {
        const previewTick = Math.round((Number(rpScrub.value) / 1000) * rp.endTick);
        rpClock.textContent = `${fmtTickClock(previewTick)} / ${fmtTickClock(rp.endTick)}`;
      }
    };
    const resetScrub = () => {
      if (!scrubbingReplay) return;
      scrubbingReplay = false;
      syncReplayBar();
    };
    rpScrub.onpointercancel = resetScrub;
    rpScrub.ontouchcancel = resetScrub;
    rpScrub.onblur = resetScrub;
    rpScrub.onchange = () => {
      scrubbingReplay = false;
      if (!app.replayPlayer) return;
      const targetTick = Math.round((Number(rpScrub.value) / 1000) * app.replayPlayer.endTick);
      seekReplayTo(targetTick);
    };
  }
  document.getElementById('rpActionBtn')?.addEventListener('click', () => {
    const w = app.world;
    if (!w) return;
    const hot = [...w.entities.values()].filter(e => !e.dead && e.targetId != null);
    const pick = hot.length
      ? hot[actionCursor++ % hot.length]
      : (w.unitsOf('enemy')[0] || w.unitsOf('player')[0]);
    if (pick) {
      camera.x = pick.x;
      camera.y = pick.y;
      app.renderer?.cancelCameraFocus?.();
      app.renderer?.snapCamera?.();
      game.userCam = true;
      app.minimap?.pingFocus?.(pick.x, pick.y, '#ff6852');
    }
  });
  document.getElementById('rpTakeoverBtn')?.addEventListener('click', () => { takeOverReplay(); });
  document.getElementById('rpCopyBtn')?.addEventListener('click', () => { if (app.replayPlayer) copyReplayShareCode(app.replayPlayer.replay); });
  document.getElementById('rpExitBtn')?.addEventListener('click', () => {
    if (typeof app.returnToLobby === 'function') app.returnToLobby();
    else location.assign(location.pathname);
  });

  game.startReplay = startReplay;
  game.takeOverReplay = takeOverReplay;
  game.getRewindTurningPointInfo = getRewindTurningPointInfo;
  game.rewindToTurningPoint = rewindToTurningPoint;

  return {
    getSpeed: () => REPLAY_SPEEDS[replaySpeedIdx],
    cycleSpeed: () => { replaySpeedIdx = (replaySpeedIdx + 1) % REPLAY_SPEEDS.length; syncReplayBar(); },
    seekReplayTo,
    syncReplayBar,
    renderReplayMarkers,
    renderReplayDialog,
    startReplay,
    takeOverReplay,
    isDialogOpen: () => !!replayDialog?.open,
  };
}
