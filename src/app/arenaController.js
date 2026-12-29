// L4 App Shell — Live 3D Agent Arena Sync Controller, Human Command Bridge & Mind Feed HUD
// Synchronizes local deterministic `World` with authoritative `scripts/agent-server.mjs` bundles
// at 60 FPS, intercepts local human commands cleanly via `world.commands.use()`, and renders
// the live Agent Mind Feed & Spectator controls (Zero Three.js imports — strictly conforms to ARCH-6).

import { GAME_MODES, TICK_RATE, UNITS, HERO_SKILLS } from '../config.js';
import { createMatch } from '../sim/match.js';
import { computeWorldHash } from '../sim/lockstep.js';
import { PAINTS } from '../sim/roster.js';
import { SUB_FACTIONS } from '../sim/doctrines.js';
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
  const powerBarEl = document.getElementById('arenaPowerBar');
  const rematchBarEl = document.getElementById('arenaRematchBar');
  const feedEl = document.getElementById('arenaMindFeed');
  const pauseBtn = document.getElementById('arenaPauseBtn');
  const speedBtn = document.getElementById('arenaSpeedBtn');
  const autoCamBtn = document.getElementById('arenaAutoCamBtn');
  const visionBtn = document.getElementById('arenaVisionBtn');
  const botBtn = document.getElementById('arenaSpawnBotBtn');
  const collapseBtn = document.getElementById('arenaCollapseBtn');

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
  let serverPaused = false;
  let serverSpeed = 1;
  let effectiveSpeed = 1;
  let serverStatus = 'waiting';
  let seatMeta = [];
  let seriesInfo = null;
  let thoughts = [];
  let collapsed = false;
  let lastSeatRenderTick = -999;
  let autoCam = false;
  let autoCamGoal = null;
  let autoCamHoldSec = 0;
  let autoCamCooldownSec = 0;
  let lastAutoCamPos = null;
  let seatFocusToggle = {};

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

  function isDebriefOverlayOpen() {
    const ov = typeof document !== 'undefined' ? document.getElementById('overlay') : null;
    return !!(ov && !ov.classList.contains('hidden'));
  }

  function clearDebriefRematchBar() {
    if (typeof document === 'undefined') return;
    document.getElementById('arenaDebriefRematch')?.remove();
    const rb = document.getElementById('restartBtn');
    if (rb && rb.dataset.arenaHid) {
      rb.hidden = false;
      delete rb.dataset.arenaHid;
    }
  }

  function syncDebriefRematchBar(show) {
    if (typeof document === 'undefined') return;
    const actions = document.querySelector('#overlay .debrief-actions');
    if (!actions || !show) {
      clearDebriefRematchBar();
      return;
    }
    const rb = document.getElementById('restartBtn');
    if (rb && !rb.hidden) {
      rb.hidden = true;
      rb.dataset.arenaHid = '1';
    }
    let wrap = document.getElementById('arenaDebriefRematch');
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.id = 'arenaDebriefRematch';
      wrap.style.display = 'inline-flex';
      wrap.style.gap = '8px';
      actions.prepend(wrap);
    }
    const en = isEn();
    wrap.innerHTML = `<button type="button" class="arena-rematch-btn" data-rematch="same"${rematchBusy ? ' disabled' : ''}>${en ? '🔄 Instant Rematch' : '🔄 原配置再来一局'}</button>`
      + `<button type="button" class="arena-rematch-btn swap" data-rematch="swap"${rematchBusy ? ' disabled' : ''}>${en ? '🔀 Swap Sides' : '🔀 互换阵营再战'}</button>`;
    for (const btn of wrap.querySelectorAll('button[data-rematch]')) {
      btn.onclick = () => triggerRematch(btn.dataset.rematch === 'swap');
    }
  }

  function renderHudHeader() {
    if (!hudEl) return;
    const overlayOpen = active && isDebriefOverlayOpen();
    hudEl.hidden = !active || overlayOpen;
    if (!active) {
      clearDebriefRematchBar();
      return;
    }
    if (overlayOpen) {
      syncDebriefRematchBar(true);
      return;
    }
    syncDebriefRematchBar(false);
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
    if (autoCamBtn) {
      autoCamBtn.hidden = !isSpec;
      if (isSpec) {
        autoCamBtn.classList.toggle('on', autoCam);
        autoCamBtn.textContent = autoCam
          ? (en ? '🎬 Auto-Cam ON' : '🎬 自动跟拍')
          : (en ? '🎬 Auto-Cam' : '🎬 手动镜头');
        autoCamBtn.title = en
          ? 'Broadcast Director camera: smoothly follows live firefights, airstrikes & superweapons'
          : '赛事直播跟拍镜头：自动平滑追踪激战前线、空袭、空降与超武现场（手动拖屏即暂停）';
      }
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
    renderRematchBar();
  }

  function renderRematchBar() {
    if (!rematchBarEl) return;
    const ended = active && (serverStatus === 'ended' || !!app.world?.winner);
    rematchBarEl.hidden = !ended;
    if (!ended) return;
    const en = isEn();
    rematchBarEl.innerHTML = `<button type="button" class="arena-rematch-btn" data-rematch="same"${rematchBusy ? ' disabled' : ''}>${en ? '🔄 Instant Rematch' : '🔄 原配置再来一局'}</button>`
      + `<button type="button" class="arena-rematch-btn swap" data-rematch="swap"${rematchBusy ? ' disabled' : ''}>${en ? '🔀 Swap Sides' : '🔀 互换阵营再战'}</button>`;
    for (const btn of rematchBarEl.querySelectorAll('button[data-rematch]')) {
      btn.onclick = () => triggerRematch(btn.dataset.rematch === 'swap');
    }
  }

  async function triggerRematch(swapFactions = false) {
    if (!active || !client || !matchId || rematchBusy) return;
    rematchBusy = true;
    renderRematchBar();
    try {
      const next = await client.controlMatch(matchId, { action: 'rematch', swapFactions });
      if (next?.id) {
        const nextSeat = seatSide
          ? (next.seats?.find(s => s.controller === 'human')?.side || seatSide)
          : 'spectator';
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('arena', next.id);
          url.searchParams.set('seat', nextSeat);
          window.history?.replaceState?.(null, '', url.toString());
        } catch { /* ignore */ }
        rematchBusy = false;
        const ov = typeof document !== 'undefined' ? document.getElementById('overlay') : null;
        if (ov) ov.classList.add('hidden');
        clearDebriefRematchBar();
        joinMatch({ matchId: next.id, seat: nextSeat, baseUrl: lastBaseUrl, name: lastPlayerName });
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
      const docId = s.doctrine || w.subFaction?.[s.side]?.id;
      const docSpec = docId ? SUB_FACTIONS[docId] : null;
      const docTag = docSpec ? ` ${docSpec.icon}${en ? docSpec.nameEn : docSpec.nameZh}` : '';
      const flags = [];
      if (w.upgrades?.[s.side]?.owned?.has('super') && !w.noSuperweapons && (w.superCd?.[s.side] || 0) <= 0) {
        flags.push(s.faction === 'enemy' ? '☢' : '⚡');
      }
      if (docId && (w.doctrineCd?.[s.side] || 0) <= 0) flags.push('✦');
      if ((w.rewardsBySide?.[s.side]?.surge || 0) >= 100) flags.push('🔥');
      const flagHtml = flags.length ? ` <span class="arena-seat-flags">${flags.join('')}</span>` : '';
      const tip = en ? 'Click to focus camera on army / base' : '点击跳转镜头至该阵营前线/基地';
      return `<button type="button" class="arena-seat-chip${isMe ? ' mine' : ''}" data-focus-side="${esc(s.side)}" title="${esc(tip)}" style="--seat-col:${hex}">`
        + `<i class="dot"></i><b>${roleIcon} ${esc(s.agentName || s.side)}${esc(docTag)}</b>`
        + `<small>${esc(stateTag)}${flagHtml}</small></button>`;
    }).join('');
    for (const btn of seatsEl.querySelectorAll('button[data-focus-side]')) {
      btn.onclick = () => focusSideCamera(btn.dataset.focusSide);
    }
    renderPowerBalanceBar(w);
  }

  function renderPowerBalanceBar(w) {
    if (!powerBarEl || !active || !w || seatMeta.length < 2) return;
    const en = isEn();
    const valOf = side => {
      let v = (w.credits[side] || 0) * 0.25;
      for (const u of w.unitsOf(side)) v += (UNITS[u.type]?.cost || 300) * (1 + (u.level || 0) * 0.2);
      return Math.max(100, v);
    };
    const multiSeat = seatMeta.length > 2;
    const leftSide = seatMeta[0]?.side;
    const rightSide = seatMeta[1]?.side;
    if (!leftSide || !rightSide) return;
    let trackHtml = '';
    let metaLeft = '', metaMid = '', metaRight = '';
    if (multiSeat) {
      const vals = seatMeta.map(s => ({ s, v: w.eliminated?.has(s.side) ? 0 : valOf(s.side) }));
      const sum = Math.max(1, vals.reduce((a, x) => a + x.v, 0));
      trackHtml = vals.map(({ s, v }) => {
        const pct = v > 0 ? Math.max(4, Math.round((v / sum) * 100)) : 0;
        const col = PAINTS[s.color]?.color || '#4da3ff';
        return pct > 0 ? `<i style="width:${pct}%;background:${col}"></i>` : '';
      }).join('');
      const aliveN = seatMeta.filter(s => !w.eliminated?.has(s.side)).length;
      const totKills = seatMeta.reduce((acc, s) => acc + (w.stats[s.side]?.kills || 0), 0);
      metaLeft = en ? `${aliveN}/${seatMeta.length} ALIVE` : `${aliveN}/${seatMeta.length} 存活`;
      metaMid = `⚔ ${totKills}`;
      metaRight = en ? '4P ROYALE' : '多方混战';
    } else {
      const lv = valOf(leftSide), rv = valOf(rightSide);
      const lPct = Math.max(8, Math.min(92, Math.round((lv / (lv + rv)) * 100)));
      const rPct = 100 - lPct;
      const lk = w.stats[leftSide]?.kills || 0, rk = w.stats[rightSide]?.kills || 0;
      const lCol = PAINTS[seatMeta[0]?.color]?.color || '#4da3ff';
      const rCol = PAINTS[seatMeta[1]?.color]?.color || '#ff5545';
      trackHtml = `<i style="width:${lPct}%;background:${lCol}"></i><i style="width:${rPct}%;background:${rCol}"></i>`;
      metaLeft = `${lPct}%`;
      metaMid = `⚔ ${lk} : ${rk}`;
      metaRight = `${rPct}%`;
    }
    let topAceHtml = '';
    if (w.winner) {
      let best = null;
      for (const e of w.entities.values()) {
        if (!e.dead && e.kind === 'unit' && (e.kills || 0) > (best?.kills || 0)) best = e;
      }
      if (best && best.kills > 0) {
        const uName = en ? best.type.toUpperCase() : (UNITS[best.type]?.name || best.type);
        topAceHtml = `<div class="arena-mvp">🏆 ${en ? `MVP: ${best.side.toUpperCase()} ${uName} · ${best.kills} kills` : `MVP 王牌：${best.side === 'player' ? '蓝军' : best.side === 'enemy' ? '红军' : best.side.toUpperCase()} ${uName} · ${best.kills} 杀`}</div>`;
      }
      const lm = Math.round(w.stats[leftSide]?.mined || 0);
      const rm = Math.round(w.stats[rightSide]?.mined || 0);
      const lf = w.stats[leftSide]?.flankCrits || 0;
      const rf = w.stats[rightSide]?.flankCrits || 0;
      const lsTag = w.lastStandUsed?.size ? (en ? ' · 🔥 Last Stand' : ' · 🔥 背水一战') : '';
      if (!multiSeat) {
        topAceHtml += `<div class="arena-highlights">${en
          ? `⛏ Mined $${lm.toLocaleString()} : $${rm.toLocaleString()} · ⚡ Crits ${lf}:${rf}${lsTag}`
          : `⛏ 采矿 $${lm.toLocaleString()} : $${rm.toLocaleString()} · ⚡ 暴击 ${lf}:${rf}${lsTag}`}</div>`;
      }
    }
    const objBtnHtml = w.activeObjective
      ? ` <button type="button" class="apb-obj" title="${esc(en ? 'Jump camera to active Drop Zone' : '点击跳转镜头至战略空投热点')}">✦ ${esc(en ? (w.activeObjective.contested ? 'CONTESTED' : 'DROP ZONE') : (w.activeObjective.contested ? '激战争夺中' : w.activeObjective.rewardZh))}</button>`
      : '';
    const ser = seriesInfo;
    const t1W = ser?.winsByTeam?.[1] || 0;
    const t2W = ser?.winsByTeam?.[2] || 0;
    const seriesHtml = !multiSeat && ser && (ser.gameNo > 1 || (t1W + t2W) > 0)
      ? `<div class="arena-series">${en ? `🏆 Series Game ${ser.gameNo} · T1 ${t1W} : ${t2W} T2` : `🏆 系列赛 第 ${ser.gameNo} 局 · 1队 ${t1W} : ${t2W} 2队`}</div>`
      : '';
    powerBarEl.hidden = false;
    powerBarEl.innerHTML = seriesHtml
      + `<div class="apb-meta"><span>${metaLeft}</span><span>${metaMid}${objBtnHtml}</span><span>${metaRight}</span></div>`
      + `<div class="apb-track">${trackHtml}</div>`
      + topAceHtml;
    const objJumpBtn = powerBarEl.querySelector('.apb-obj');
    if (objJumpBtn && w.activeObjective) {
      objJumpBtn.onclick = () => {
        if (app.camera && w.activeObjective) {
          app.camera.x = w.activeObjective.x;
          app.camera.y = w.activeObjective.y;
          autoCamCooldownSec = autoCam ? 4.5 : 0;
        }
      };
    }
  }

  function focusSideCamera(side) {
    const w = app.world;
    const cam = app.camera;
    if (!w || !cam || !side) return;
    const preferBase = !!seatFocusToggle[side];
    seatFocusToggle[side] = !preferBase;
    const combat = w.unitsOf(side).filter(u => u.weapon && !u.dead);
    const blds = w.buildingsOf(side);
    let tx = null, ty = null;
    if (!preferBase && combat.length) {
      const engaged = combat.filter(u => u.targetId != null);
      const pool = engaged.length ? engaged : combat;
      tx = pool.reduce((s, u) => s + u.x, 0) / pool.length;
      ty = pool.reduce((s, u) => s + u.y, 0) / pool.length;
    } else if (blds.length) {
      const hub = blds.find(b => b.type === 'yard') || blds[0];
      tx = hub.x; ty = hub.y;
    } else if (combat.length) {
      tx = combat[0].x; ty = combat[0].y;
    }
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      autoCamGoal = { x: Math.max(4, Math.min(w.w - 4, tx)), y: Math.max(4, Math.min(w.h - 4, ty)) };
      autoCamCooldownSec = autoCam ? 4.5 : 0;
      if (!autoCam) {
        cam.x = autoCamGoal.x;
        cam.y = autoCamGoal.y;
        autoCamGoal = null;
      }
      lastAutoCamPos = { x: cam.x, y: cam.y };
    }
  }

  function pickBroadcastHotspot(w) {
    if (w.airStrikes?.length) {
      const s = w.airStrikes[0];
      return { x: s.x, y: s.y, hold: 3.2 };
    }
    const dramaEv = (w.combatLog || []).slice(-8).reverse().find(
      ev => (w.tickCount - ev.tick) <= 90 && Number.isFinite(ev.x)
        && (ev.kind === 'lastStand' || ev.kind === 'flagshipKill' || ev.kind === 'killSpree'),
    );
    if (dramaEv) {
      return { x: dramaEv.x, y: dramaEv.y, hold: 3.6 };
    }
    if (w.activeObjective && (w.activeObjective.contested || w.activeObjective.progress > 0)) {
      return { x: w.activeObjective.x, y: w.activeObjective.y, hold: 3.4 };
    }
    const recentEv = (w.combatLog || []).slice(-6).reverse().find(ev => (w.tickCount - ev.tick) <= 75 && Number.isFinite(ev.x));
    if (recentEv && recentEv.kind === 'power') {
      return { x: recentEv.x, y: recentEv.y, hold: 3.0 };
    }
    let best = null, bestScore = 0;
    const fighters = [];
    for (const e of w.entities.values()) {
      if (!e.dead && e.kind === 'unit' && e.weapon && e.targetId != null) fighters.push(e);
    }
    for (const f of fighters) {
      let score = (f.level || 0) * 1.5 + (HERO_SKILLS[f.type] ? 3.5 : 0) + 2;
      let sx = f.x, sy = f.y, cnt = 1;
      for (const o of fighters) {
        if (o === f) continue;
        if (Math.hypot(o.x - f.x, o.y - f.y) <= 9) {
          score += o.side !== f.side ? 2.5 : 1;
          sx += o.x; sy += o.y; cnt++;
        }
      }
      if (score > bestScore) { bestScore = score; best = { x: sx / cnt, y: sy / cnt, hold: 2.8 }; }
    }
    if (best) return best;
    if (recentEv) return { x: recentEv.x, y: recentEv.y, hold: 2.4 };
    if (w.crates?.length) {
      const c = w.crates[0];
      return { x: c.x, y: c.y, hold: 2.2 };
    }
    for (const e of w.entities.values()) {
      if (!e.dead && e.kind === 'unit' && e.weapon && e.path?.length) {
        return { x: e.x, y: e.y, hold: 2.2 };
      }
    }
    return null;
  }

  function updateAutoCamera(dt, w) {
    const cam = app.camera;
    if (!autoCam || seatSide || !cam || !w) return;
    if (lastAutoCamPos && Math.hypot(cam.x - lastAutoCamPos.x, cam.y - lastAutoCamPos.y) > 1.35) {
      autoCamCooldownSec = 8.0;
      autoCamGoal = null;
      lastAutoCamPos = { x: cam.x, y: cam.y };
      return;
    }
    if (autoCamCooldownSec > 0) {
      autoCamCooldownSec = Math.max(0, autoCamCooldownSec - dt);
      lastAutoCamPos = { x: cam.x, y: cam.y };
      return;
    }
    autoCamHoldSec -= dt;
    if (!autoCamGoal || autoCamHoldSec <= 0) {
      const spot = pickBroadcastHotspot(w);
      if (spot) {
        autoCamGoal = { x: Math.max(6, Math.min(w.w - 6, spot.x)), y: Math.max(6, Math.min(w.h - 6, spot.y)) };
        autoCamHoldSec = spot.hold;
      }
    }
    if (autoCamGoal) {
      const k = 1 - Math.exp(-dt * 2.6);
      cam.x += (autoCamGoal.x - cam.x) * k;
      cam.y += (autoCamGoal.y - cam.y) * k;
    }
    lastAutoCamPos = { x: cam.x, y: cam.y };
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
      const isEv = t.kind === 'event';
      const hasPos = Number.isFinite(t.x) && Number.isFinite(t.y);
      const thoughtText = en ? (t.thought || t.thoughtZh || '') : (t.thoughtZh || t.thought || '');
      const actsText = en ? (t.actionsSummary || '') : (t.actionsSummaryZh || t.actionsSummary || '');
      const acts = actsText ? `<div class="af-acts">▸ ${esc(actsText)}</div>` : '';
      const pin = isEv && hasPos ? `<span class="af-pin">⌖</span>` : '';
      const jumpAttrs = isEv && hasPos
        ? ` data-jump-x="${t.x}" data-jump-y="${t.y}" title="${esc(en ? 'Click to jump camera to highlight' : '点击跳转镜头至战局高光现场')}"`
        : '';
      return `<div class="arena-feed-item${isEv ? ' is-event' : ''}${isEv && hasPos ? ' is-jump' : ''}" style="--seat-col:${hex}"${jumpAttrs}>`
        + `<div class="af-head"><b>${esc(t.agentName || t.side)}</b><span>${fmtClock(t.timeSec)}${pin}</span></div>`
        + (thoughtText ? `<div class="af-thought">${esc(thoughtText)}</div>` : '')
        + acts
        + `</div>`;
    }).join('');
    for (const card of feedEl.querySelectorAll('.arena-feed-item[data-jump-x]')) {
      card.onclick = () => {
        const jx = Number(card.dataset.jumpX);
        const jy = Number(card.dataset.jumpY);
        const w = app.world;
        if (app.camera && w && Number.isFinite(jx) && Number.isFinite(jy)) {
          const cx = Math.max(4, Math.min(w.w - 4, jx));
          const cy = Math.max(4, Math.min(w.h - 4, jy));
          app.camera.x = cx;
          app.camera.y = cy;
          autoCamGoal = null;
          autoCamCooldownSec = autoCam ? 5.5 : 0;
          lastAutoCamPos = { x: cx, y: cy };
        }
      };
    }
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
    seriesInfo = sync.series || null;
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
    autoCam = !localHumanSide;
    autoCamGoal = null;
    autoCamHoldSec = 0;
    autoCamCooldownSec = 0;
    lastAutoCamPos = app.camera ? { x: app.camera.x, y: app.camera.y } : null;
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

    updateAutoCamera(dt, w);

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
    if (e.key === '1' && seatMeta[0]?.side) {
      focusSideCamera(seatMeta[0].side);
    } else if (e.key === '2' && seatMeta[1]?.side) {
      focusSideCamera(seatMeta[1].side);
    } else if (e.key === '3' && seatMeta.length > 2 && seatMeta[2]?.side) {
      focusSideCamera(seatMeta[2].side);
    } else if (e.key === '4' && seatMeta.length > 3 && seatMeta[3]?.side) {
      focusSideCamera(seatMeta[3].side);
    } else if (e.key === '0' || (e.key === '3' && seatMeta.length <= 2)) {
      const ob = app.world.activeObjective;
      if (app.camera) {
        app.camera.x = ob ? ob.x : app.world.w * 0.5;
        app.camera.y = ob ? ob.y : app.world.h * 0.5;
        autoCamCooldownSec = autoCam ? 4.5 : 0;
      }
    } else if (e.key === 'a' || e.key === 'A') {
      autoCamBtn?.click();
    }
  }

  function joinMatch({ matchId: id, seat = 'spectator', baseUrl = defaultArenaHttpUrl(), name = 'Human Commander' }) {
    stop();
    matchId = String(id || '').trim().toUpperCase();
    seatSide = (seat && seat !== 'spectator') ? seat : null;
    lastBaseUrl = baseUrl;
    lastPlayerName = name;
    rematchBusy = false;
    active = true;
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
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onSpectatorKey);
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
    seriesInfo = null;
    game.isArena = false;
    clearDebriefRematchBar();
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
  if (autoCamBtn) {
    autoCamBtn.onclick = () => {
      if (!active || seatSide) return;
      autoCam = !autoCam;
      autoCamCooldownSec = 0;
      autoCamHoldSec = 0;
      lastAutoCamPos = app.camera ? { x: app.camera.x, y: app.camera.y } : null;
      renderHudHeader();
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
