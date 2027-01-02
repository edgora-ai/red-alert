// L4 App Shell — Arena HUD DOM Renderers (Seats, Power Balance, Mind Feed, Lower-Third Caption & Debrief Rematch)
// Extracted from arenaController.js to separate pure DOM rendering from deterministic WS sync (Zero Three.js).

import { UNITS } from '../config.js';
import { PAINTS } from '../sim/roster.js';
import { SUB_FACTIONS } from '../sim/doctrines.js';
import { escapeHtml as esc } from '../ui/html.js';
import { isEn } from '../i18n/i18n.js';

export function fmtArenaClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function clearArenaDebriefRematchBar() {
  if (typeof document === 'undefined') return;
  document.getElementById('arenaDebriefRematch')?.remove();
  const rb = document.getElementById('restartBtn');
  if (rb && rb.dataset.arenaHid) {
    rb.hidden = false;
    delete rb.dataset.arenaHid;
  }
}

export function syncArenaDebriefRematchBar({
  show,
  autoNext,
  autoNextRemainSec,
  rematchBusy,
  onRematch,
  onCancelAutoNext,
}) {
  if (typeof document === 'undefined') return;
  const actions = document.querySelector('#overlay .debrief-actions');
  if (!actions || !show) {
    clearArenaDebriefRematchBar();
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
    wrap.style.alignItems = 'center';
    wrap.style.gap = '8px';
    actions.prepend(wrap);
  }
  const en = isEn();
  const autoPill = autoNext && autoNextRemainSec > 0
    ? `<span class="arena-autonext-pill">${en ? `📺 Next map in ${autoNextRemainSec}s` : `📺 ${autoNextRemainSec}s 后自动换图开战`} <button type="button" class="arena-autonext-cancel">${en ? 'Cancel' : '取消'}</button></span>`
    : '';
  wrap.innerHTML = autoPill
    + `<button type="button" class="arena-rematch-btn" data-rematch="same"${rematchBusy ? ' disabled' : ''}>${en ? '🔄 Instant Rematch' : '🔄 原配置再来一局'}</button>`
    + `<button type="button" class="arena-rematch-btn swap" data-rematch="swap"${rematchBusy ? ' disabled' : ''}>${en ? '🔀 Swap Sides' : '🔀 互换阵营再战'}</button>`;
  for (const btn of wrap.querySelectorAll('button[data-rematch]')) {
    btn.onclick = () => onRematch?.(btn.dataset.rematch === 'swap');
  }
  const cancelBtn = wrap.querySelector('.arena-autonext-cancel');
  if (cancelBtn) {
    cancelBtn.onclick = () => onCancelAutoNext?.();
  }
}

export function renderArenaLiveCaption({
  captionEl,
  active,
  seatSide,
  captionEntry,
  captionTtlSec,
  debriefOpen,
  anchorStudioVisible,
  autoCam,
  onFocusAt,
}) {
  if (!captionEl) return;
  if (!active || seatSide || !captionEntry || captionTtlSec <= 0 || debriefOpen || anchorStudioVisible) {
    captionEl.hidden = true;
    return;
  }
  const en = isEn();
  const t = captionEntry;
  const isEv = t.kind === 'event' || !!t.caster;
  const hex = PAINTS[t.color]?.color || (t.faction === 'enemy' ? '#ff5545' : '#4da3ff');
  const txt = en ? (t.thought || t.thoughtZh || t.actionsSummary || '') : (t.thoughtZh || t.thought || t.actionsSummaryZh || t.actionsSummary || '');
  if (!txt) { captionEl.hidden = true; return; }
  const hasPos = Number.isFinite(t.x) && Number.isFinite(t.y);
  const tagText = isEv
    ? (en ? (t.tag || 'LIVE CAST') : (t.tagZh || '赛事解说'))
    : (en ? 'AI INTENT' : '指挥意图');
  const styleCls = (t.tag === 'CLUTCH REVERSAL' || t.tag === 'BASE RAID' || t.tag === 'LAST STAND')
    ? ' is-urgent'
    : (t.tag === 'SKIRMISH' || t.tag === 'FLAGSHIP DOWN' || t.tag === 'GRAND FINALS')
      ? ' is-clash'
      : isEv ? ' is-event' : '';
  captionEl.hidden = false;
  captionEl.className = `arena-live-caption${styleCls}${hasPos ? ' is-jump' : ''}`;
  captionEl.style.setProperty('--seat-col', hex);
  const badgeHtml = isEv
    ? `<span class="alc-tag">🎙 ${esc(tagText)}</span>`
    : `<span class="alc-badge">🧠 ${esc(t.agentName || t.side)}</span>`;
  const syncPill = (t._camSynced && autoCam && hasPos)
    ? `<span class="alc-cam-sync">${en ? '📍 CAM LOCKED' : '📍 镜头同步'}</span>`
    : (hasPos ? ' <span class="alc-pin">⌖</span>' : '');
  captionEl.innerHTML = badgeHtml
    + `<span class="alc-text">${esc(txt)}</span>`
    + syncPill
    + `<span class="alc-clock">${fmtArenaClock(t.timeSec)}</span>`;
  captionEl.onclick = hasPos ? () => onFocusAt?.(t.x, t.y, 5.5) : null;
}

export function renderArenaSeatsBar({
  seatsEl,
  powerBarEl,
  active,
  world,
  seatMeta,
  seatSide,
  seriesInfo,
  onFocusSide,
  onFocusAt,
}) {
  if (!seatsEl || !active || !world) return;
  const w = world;
  const en = isEn();
  const multiSeat = seatMeta.length > 2;
  const rankBySide = new Map();
  if (multiSeat) {
    const aliveRanked = seatMeta
      .filter(s => !w.eliminated?.has(s.side))
      .map(s => {
        let army = 0;
        for (const u of w.unitsOf(s.side)) army += (UNITS[u.type]?.cost || 300);
        return { side: s.side, score: army + (w.credits[s.side] || 0) * 0.25 + (w.stats[s.side]?.killsValue || 0) * 0.5 };
      })
      .sort((a, b) => b.score - a.score);
    aliveRanked.forEach((r, idx) => rankBySide.set(r.side, idx + 1));
  }
  const medals = ['', '🥇', '🥈', '🥉'];
  seatsEl.innerHTML = seatMeta.map(s => {
    const hex = PAINTS[s.color]?.color || '#4da3ff';
    const elim = !!w.eliminated?.has(s.side);
    const roleIcon = s.controller === 'human' ? '👤' : s.controller === 'ai' ? '⚙' : '🤖';
    const kills = w.stats[s.side]?.kills || 0;
    const rk = rankBySide.get(s.side);
    const rkTag = elim ? '💀 ' : (rk && medals[rk] ? `${medals[rk]} ` : '');
    const stateTag = elim
      ? (en ? `OUT · ⚔${kills}` : `出局 · ⚔${kills}`)
      : s.controller === 'agent' && !s.joined
        ? (en ? 'waiting' : '待接入')
        : `$${Math.round(w.credits[s.side] || 0)} · ${w.unitsOf(s.side).length}u · ⚔${kills}`;
    const isMe = seatSide && s.side === seatSide;
    const docId = s.doctrine || w.subFaction?.[s.side]?.id;
    const docSpec = docId ? SUB_FACTIONS[docId] : null;
    const docTag = docSpec ? ` ${docSpec.icon}${en ? docSpec.nameEn : docSpec.nameZh}` : '';
    const flags = [];
    if (!elim) {
      if (w.upgrades?.[s.side]?.owned?.has('super') && !w.noSuperweapons && (w.superCd?.[s.side] || 0) <= 0) {
        flags.push(s.faction === 'enemy' ? '☢' : '⚡');
      }
      if (docId && (w.doctrineCd?.[s.side] || 0) <= 0) flags.push('✦');
      if ((w.rewardsBySide?.[s.side]?.surge || 0) >= 100) flags.push('🔥');
    }
    const thinkHtml = !elim && s.thinking
      ? ` <span class="arena-thinking-dot" title="${esc(en ? 'LLM deliberating…' : '大模型思考中…')}">💭</span>`
      : '';
    const flagHtml = flags.length ? ` <span class="arena-seat-flags">${flags.join('')}</span>` : '';
    const tip = en ? 'Click to focus camera on army / base' : '点击跳转镜头至该阵营前线/基地';
    return `<button type="button" class="arena-seat-chip${isMe ? ' mine' : ''}${elim ? ' is-eliminated' : ''}" data-focus-side="${esc(s.side)}" title="${esc(tip)}" style="--seat-col:${hex}">`
      + `<i class="dot"></i><b>${rkTag}${roleIcon} ${esc(s.agentName || s.side)}${esc(docTag)}</b>${thinkHtml}`
      + `<small>${esc(stateTag)}${flagHtml}</small></button>`;
  }).join('');
  for (const btn of seatsEl.querySelectorAll('button[data-focus-side]')) {
    btn.onclick = () => onFocusSide?.(btn.dataset.focusSide);
  }
  renderArenaPowerBar({ powerBarEl, active, world: w, seatMeta, seriesInfo, onFocusAt });
}

export function renderArenaPowerBar({ powerBarEl, active, world, seatMeta, seriesInfo, onFocusAt }) {
  if (!powerBarEl || !active || !world || seatMeta.length < 2) return;
  const w = world;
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
      const seatInfo = seatMeta.find(s => s.side === best.side);
      const isRedFac = (w.sides?.[best.side]?.faction ?? seatInfo?.faction) === 'enemy';
      const sideLabel = seatInfo?.agentName
        ? esc(seatInfo.agentName)
        : (en ? (isRedFac ? 'SOVIET' : 'ALLIED') : (isRedFac ? '红军' : '蓝军'));
      topAceHtml = `<div class="arena-mvp">🏆 ${en ? `MVP: ${sideLabel} ${uName} · ${best.kills} kills` : `MVP 王牌：${sideLabel} ${uName} · ${best.kills} 杀`}</div>`;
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
    objJumpBtn.onclick = () => onFocusAt?.(w.activeObjective.x, w.activeObjective.y, 4.5);
  }
}

export function renderArenaMindFeed({ feedEl, active, thoughts, onFocusAt }) {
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
      + `<div class="af-head"><b>${esc(t.agentName || t.side)}</b><span>${fmtArenaClock(t.timeSec)}${pin}</span></div>`
      + (thoughtText ? `<div class="af-thought">${esc(thoughtText)}</div>` : '')
      + acts
      + `</div>`;
  }).join('');
  for (const card of feedEl.querySelectorAll('.arena-feed-item[data-jump-x]')) {
    card.onclick = () => {
      const jx = Number(card.dataset.jumpX);
      const jy = Number(card.dataset.jumpY);
      if (Number.isFinite(jx) && Number.isFinite(jy)) onFocusAt?.(jx, jy, 5.5);
    };
  }
  feedEl.scrollTop = feedEl.scrollHeight;
}

export function syncArenaAudioUi({
  sound,
  active,
  isHeadless,
  debriefOpen,
  soundBtn,
  audioPromptBtn,
  onAudioUnlocked,
}) {
  const en = isEn();
  const muted = !!sound?.settings?.muted;
  const locked = !sound?.ctx || sound.ctx.state !== 'running';
  if (!muted && !locked) onAudioUnlocked?.();
  if (soundBtn) {
    soundBtn.hidden = !active;
    if (active) {
      soundBtn.classList.toggle('is-muted', muted);
      soundBtn.classList.toggle('is-locked', !muted && locked);
      soundBtn.classList.toggle('on', !muted && !locked);
      soundBtn.textContent = muted
        ? (en ? '🔇 Muted' : '🔇 静音')
        : locked
          ? (en ? '🔇 Sound' : '🔇 开声')
          : (en ? '🔊 Sound' : '🔊 音效');
      soundBtn.title = muted
        ? (en ? 'Click to unmute Live Audio [M]' : '当前已静音，点击开启直播音效 [M]')
        : locked
          ? (en ? 'Browser blocked autoplay — click to enable Live Audio [M]' : '浏览器拦截自动播放，点击开启战场音效与配乐 [M]')
          : (en ? 'Live Audio ON — click to mute [M]' : '直播音效已开启，点击静音 [M]');
    }
  }
  if (audioPromptBtn) {
    const showPrompt = !!(active && !isHeadless && !debriefOpen && (locked || muted));
    audioPromptBtn.hidden = !showPrompt;
    if (showPrompt) {
      audioPromptBtn.textContent = muted
        ? (en ? '🔇 Audio is muted · Click here to unmute Live Battle Audio' : '🔇 当前处于静音状态 · 点此开启直播战场音效与配乐')
        : (en ? '🔊 Click anywhere to enable Live Battle Audio & BGM' : '🔊 浏览器默认静音 · 点此或点击画面任意处开启直播音效与配乐');
    }
  }
}

export function renderArenaRematchBar({ rematchBarEl, active, ended, rematchBusy, onRematch }) {
  if (!rematchBarEl) return;
  rematchBarEl.hidden = !(active && ended);
  if (!(active && ended)) return;
  const en = isEn();
  rematchBarEl.innerHTML = `<button type="button" class="arena-rematch-btn" data-rematch="same"${rematchBusy ? ' disabled' : ''}>${en ? '🔄 Instant Rematch' : '🔄 原配置再来一局'}</button>`
    + `<button type="button" class="arena-rematch-btn swap" data-rematch="swap"${rematchBusy ? ' disabled' : ''}>${en ? '🔀 Swap Sides' : '🔀 互换阵营再战'}</button>`;
  for (const btn of rematchBarEl.querySelectorAll('button[data-rematch]')) {
    btn.onclick = () => onRematch?.(btn.dataset.rematch === 'swap');
  }
}

export function renderArenaHudControls({
  els,
  matchId,
  seatSide,
  client,
  syncOk,
  serverSpeed,
  effectiveSpeed,
  serverStatus,
  serverPaused,
  autoCam,
  world,
  broadcastMode,
  autoNext,
  obsCopyFlashT,
  consoleOpen,
  anchorHostMode,
  anchorSpeaking,
  danmakuEnabled,
  seatMeta,
  collapsed,
}) {
  const en = isEn();
  const isSpec = !seatSide;
  const {
    titleEl, statusEl, pauseBtn, speedBtn, autoCamBtn, visionBtn, broadcastBtn,
    autoNextBtn, obsCopyBtn, consoleBtn, casterVoiceBtn, danmakuBtn, botBtn, collapseBtn,
  } = els;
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
    statusEl.textContent = serverStatus === 'ended'
      ? (en ? 'ENDED' : '已结束')
      : serverPaused
        ? (en ? 'PAUSED' : '已暂停')
        : `${paceTxt} · ${rtt} · ${syncTag}`;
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
      autoCamBtn.textContent = autoCam ? (en ? '🎬 Auto-Cam ON' : '🎬 自动跟拍') : (en ? '🎬 Auto-Cam' : '🎬 手动镜头');
      autoCamBtn.title = en
        ? 'Broadcast Director camera: smoothly follows live firefights, airstrikes & superweapons'
        : '赛事直播跟拍镜头：自动平滑追踪激战前线、空袭、空降与超武现场（手动拖屏即暂停）';
    }
  }
  if (visionBtn) {
    visionBtn.hidden = !isSpec;
    if (isSpec && world) {
      const pov = world.observerVision;
      visionBtn.textContent = pov
        ? (en ? `👁 ${pov.toUpperCase()}` : `👁 ${pov === 'player' ? '蓝方视野' : pov === 'enemy' ? '红方视野' : pov}`)
        : (en ? '👁 ALL' : '👁 全图');
    }
  }
  if (broadcastBtn) {
    broadcastBtn.hidden = !isSpec;
    if (isSpec) {
      broadcastBtn.classList.toggle('on', broadcastMode);
      broadcastBtn.textContent = en ? (broadcastMode ? '📺 LIVE ON' : '📺 Stream') : (broadcastMode ? '📺 直播态' : '📺 直播');
      broadcastBtn.title = en ? 'Clean Broadcast Stream Mode [B] (OBS-ready)' : '纯净直播模式 [B]（隐藏杂项面板，突出底栏解说字幕与3D战场）';
    }
  }
  if (autoNextBtn) {
    autoNextBtn.hidden = !isSpec;
    if (isSpec) {
      autoNextBtn.classList.toggle('on', autoNext);
      autoNextBtn.textContent = en ? (autoNext ? '♾ 24/7 ON' : '♾ 24/7') : (autoNext ? '♾ 连播中' : '♾ 连播');
      autoNextBtn.title = en ? '24/7 Auto-Next: auto-rotates maps 15s after match ends' : '24/7 无人值守连播：赛后 15 秒自动轮换地图开启下一局';
    }
  }
  if (obsCopyBtn) {
    obsCopyBtn.hidden = !isSpec;
    if (isSpec) {
      obsCopyBtn.textContent = obsCopyFlashT > 0 ? (en ? '✔ OBS URL' : '✔ 已复制') : '🔗 OBS';
      obsCopyBtn.title = en ? 'Copy ready-to-paste OBS Browser Source URL (?broadcast=1&autonext=1)' : '一键复制 OBS 浏览器源直播链接（自动开启纯净直播态 + 24/7 连播）';
    }
  }
  if (consoleBtn) {
    consoleBtn.hidden = !isSpec;
    if (isSpec) {
      consoleBtn.classList.toggle('on', consoleOpen);
      consoleBtn.textContent = en ? '🎛 Chat' : '🎛 弹幕台';
      consoleBtn.title = en ? 'Open Live Danmaku & Follower Preference Memory Console [D]' : '打开弹幕互动 & 关注者喜好记忆演播控台 [D]';
    }
  }
  if (casterVoiceBtn) {
    casterVoiceBtn.hidden = !isSpec;
    if (isSpec) {
      casterVoiceBtn.classList.toggle('on', anchorHostMode !== 'off');
      casterVoiceBtn.textContent = anchorHostMode === 'off'
        ? (en ? '🎙 Off' : '🎙 主播关')
        : anchorHostMode === 'solo'
          ? (en ? (anchorSpeaking ? '🎙 SOLO AIR' : '🎙 Solo') : (anchorSpeaking ? '🎙 单口播报' : '🎙 单口'))
          : (en ? (anchorSpeaking ? '🎙 DUO AIR' : '🎙 Duo') : (anchorSpeaking ? '🎙 双人播报' : '🎙 双人'));
      casterVoiceBtn.title = en
        ? 'Cycle AI Anchor Host Mode: Duo Banter -> Solo Lead -> Off [C]'
        : '切换 AI 主播人声模式：双人接梗 -> 单口热血 -> 关闭 [C]';
    }
  }
  if (danmakuBtn) {
    danmakuBtn.hidden = !isSpec;
    if (isSpec) {
      danmakuBtn.classList.toggle('on', danmakuEnabled);
      danmakuBtn.textContent = danmakuEnabled ? (en ? '💬 Chat' : '💬 弹幕') : (en ? '💬 Off' : '💬 弹幕关');
      danmakuBtn.title = en ? 'Toggle Floating Broadcast Danmaku Curtain' : '开关直播间实时飘屏弹幕';
    }
  }
  if (botBtn) {
    botBtn.hidden = !seatMeta.some(s => s.controller === 'agent' && !s.joined);
    botBtn.textContent = en ? '+ Demo Bot' : '+ 挂示例Bot';
  }
  if (collapseBtn) {
    collapseBtn.textContent = collapsed ? '▸' : '▾';
    collapseBtn.title = en ? (collapsed ? 'Expand Mind Feed' : 'Collapse Mind Feed') : (collapsed ? '展开思考流' : '收起思考流');
  }
}
