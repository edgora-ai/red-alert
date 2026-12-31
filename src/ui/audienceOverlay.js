// Red Alert L4 Broadcast Showmanship HUD & Interactive Danmaku / Viewer-Memory Director Console
// Renders: Live Win-Probability Bar, Returning-VIP Welcome Toast, 1/2/3 Danmaku Vote Card,
// AI Commander Trash-Talk Bubbles, Post-Match Broadcast Show Recap Card, and Built-In Director Console.

import { PAINTS } from '../sim/roster.js';
import { formatViewerBadge } from '../sim/viewerMemory.js';
import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';

const PRESET_VIEWERS = [
  { user: '阿伟', userEn: 'Awei', platform: 'bili', tagZh: '光棱铁粉', tagEn: 'Prism Fan', textZh: '#蓝 #最爱 光棱 #护航', textEn: '#blue #fav prism #order' },
  { user: '老张', userEn: 'Zhang', platform: 'bili', tagZh: '红军飞艇控', tagEn: 'Kirov Fan', textZh: '#红 #最爱 基洛夫 #整活', textEn: '#red #fav kirov #chaos' },
  { user: '小橘猫', userEn: 'Mochi', platform: 'douyin', tagZh: '混沌乐子人', tagEn: 'Chaos Fan', textZh: '#最爱 泰坦 #整活', textEn: '#fav titan #chaos' },
];

function clampNum(v, lo = 0, hi = 1e9) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : lo;
}

export function createAudienceOverlay({ getBaseUrl = () => '', onSendEvent, onBridgeIngest, onAnchorSpeak, onFetchViewers, onFetchHealth, onChannelControl, onBiliConnect, onBiliDisconnect, onAnchorConfig, onAnchorTrigger, onCopyChapters, onConsoleToggle, onRematch, onCancelAutoNext } = {}) {
  const winBarEl = typeof document !== 'undefined' ? document.getElementById('broadcastWinBar') : null;
  const vipEl = typeof document !== 'undefined' ? document.getElementById('audienceVipToast') : null;
  const pollEl = typeof document !== 'undefined' ? document.getElementById('audiencePollCard') : null;
  const tauntEl = typeof document !== 'undefined' ? document.getElementById('audienceTauntBubble') : null;
  const recapEl = typeof document !== 'undefined' ? document.getElementById('audienceShowRecap') : null;
  const consoleEl = typeof document !== 'undefined' ? document.getElementById('audienceConsoleDrawer') : null;

  let active = false;
  let consoleOpen = false;
  let lastState = null;
  let lastSeats = [];
  let comebackFlashSec = 0;
  let cachedViewers = [];
  let selectedPresetIdx = 0;
  let customUser = '';
  let customPlatform = 'bili';
  let customText = '';
  let statusMsg = '';
  let autoNextRemainSec = 0;
  let recapDismissed = false;
  let channelEnabled = false;
  let biliRoomId = '';
  let biliState = 'disconnected';
  let anchorBrain = { enabled: true, mode: 'skill-brain', provider: 'openai', baseUrl: '', model: '', hasApiKey: false, totalSkills: 7, enabledSkills: [] };
  let anchorMemSummary = { episodesCast: 0, jinxBackfired: 0, backfireRatePct: 0, legendaryCount: 0, commanderNotesCount: 0 };
  let llmUrlInput = '';
  let llmModelInput = '';
  let llmKeyInput = '';
  let llmProviderInput = 'openai';
  const sigs = { winBar: '', vip: '', poll: '', taunt: '', recap: '' };

  function defaultPresetUser(en) {
    const p = PRESET_VIEWERS[selectedPresetIdx] || PRESET_VIEWERS[0];
    return en ? p.userEn : p.user;
  }
  function defaultPresetText(en) {
    const p = PRESET_VIEWERS[selectedPresetIdx] || PRESET_VIEWERS[0];
    return en ? p.textEn : p.textZh;
  }

  function setStatus(msg) {
    statusMsg = msg;
    const el = consoleEl?.querySelector('#audConsoleStatus');
    if (el) el.textContent = msg;
  }

  async function refreshViewers() {
    if (onFetchViewers) {
      try {
        const res = await onFetchViewers();
        if (Array.isArray(res?.viewers)) {
          cachedViewers = res.viewers;
          renderViewerList();
        }
      } catch { /* ignore */ }
    }
    if (onFetchHealth) {
      try {
        const h = await onFetchHealth();
        if (h?.channel) channelEnabled = !!h.channel.enabled;
        if (h?.bridge?.bilibili) {
          biliState = h.bridge.bilibili.state || 'disconnected';
          if (h.bridge.bilibili.roomId) biliRoomId = String(h.bridge.bilibili.roomId);
        }
        if (h?.anchorAgent) {
          anchorBrain = h.anchorAgent;
          if (!llmUrlInput && h.anchorAgent.baseUrl) llmUrlInput = h.anchorAgent.baseUrl;
          if (!llmModelInput && h.anchorAgent.model) llmModelInput = h.anchorAgent.model;
          if (h.anchorAgent.provider) llmProviderInput = h.anchorAgent.provider;
        }
        if (h?.anchorMemory) anchorMemSummary = h.anchorMemory;
        const chBtn = consoleEl?.querySelector('#audChannelToggle');
        if (chBtn) {
          const en = isEn();
          chBtn.classList.toggle('is-on', channelEnabled);
          chBtn.textContent = channelEnabled ? (en ? '📺 24/7 Channel: ON' : '📺 24/7 频道：开') : (en ? '📺 24/7 Channel: OFF' : '📺 24/7 频道：关');
        }
        const bSt = consoleEl?.querySelector('#audBiliState');
        if (bSt) {
          const en = isEn();
          bSt.textContent = biliState === 'connected' ? (en ? 'LIVE' : '已接入') : biliState === 'connecting' ? (en ? 'SYNC…' : '连接中') : (en ? 'OFF' : '未连');
        }
        const abMeta = consoleEl?.querySelector('#audAnchorBrainMeta');
        if (abMeta) {
          const en = isEn();
          const modeLabel = anchorBrain.mode === 'llm'
            ? `LLM · ${anchorBrain.model || anchorBrain.provider}`
            : (en ? 'Skill+Memory Brain' : '技能+记忆脑');
          abMeta.textContent = en
            ? `${modeLabel} · ${anchorBrain.enabledSkills?.length || 7}/${anchorBrain.totalSkills || 7} skills · Jinx ${anchorMemSummary.jinxBackfired} (${anchorMemSummary.backfireRatePct}%) · ${anchorMemSummary.legendaryCount} memories`
            : `${modeLabel} · ${anchorBrain.enabledSkills?.length || 7}/${anchorBrain.totalSkills || 7} 技能 · 毒奶翻车 ${anchorMemSummary.jinxBackfired}次(${anchorMemSummary.backfireRatePct}%) · ${anchorMemSummary.legendaryCount} 条梗库`;
        }
      } catch { /* ignore */ }
    }
  }

  async function fire(payload, okHint) {
    if (!onSendEvent) return;
    try {
      const res = await onSendEvent(payload);
      if (res?.ok === false) {
        setStatus(`⚠ ${res.error || 'Rejected'}`);
      } else {
        setStatus(okHint || '✓ OK');
        refreshViewers();
      }
    } catch (err) {
      setStatus(`⚠ ${err?.message || 'Error'}`);
    }
  }

  function renderWinBar(aud, seatMeta = []) {
    if (!winBarEl) return;
    if (!active || !aud?.winProb || seatMeta.length < 2 || aud?.showRecap) {
      if (!winBarEl.hidden) { winBarEl.hidden = true; sigs.winBar = ''; }
      return;
    }
    const en = isEn();
    const wp = aud.winProb;
    const cbOn = comebackFlashSec > 0 ? 1 : 0;
    const tape = Array.isArray(aud.director?.seatTape) ? aud.director.seatTape : [];
    const lTape = tape.find(t => t.side === wp.leftSide) || null;
    const rTape = tape.find(t => t.side === wp.rightSide) || null;
    const fmtCash = (v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v || 0)}`;
    const tapeSig = `${lTape ? `${Math.round(lTape.credits / 100)}:${lTape.combatUnits}` : ''}|${rTape ? `${Math.round(rTape.credits / 100)}:${rTape.combatUnits}` : ''}`;
    const sig = `${en}|${wp.leftSide}|${wp.rightSide}|${wp.leftPct}|${aud.suddenDeath ? 1 : 0}|${cbOn}|${aud.predictions?.player || 0}:${aud.predictions?.enemy || 0}|${aud.fanEnergy?.[wp.leftSide] || 0}:${aud.fanEnergy?.[wp.rightSide] || 0}|${aud.roomPulse?.followers || 0}:${aud.roomPulse?.chaosRatio ?? 50}|${tapeSig}`;
    if (sig === sigs.winBar) return;
    sigs.winBar = sig;

    const lSeat = seatMeta.find(s => s.side === wp.leftSide) || seatMeta[0];
    const rSeat = seatMeta.find(s => s.side === wp.rightSide) || seatMeta[1];
    const lCol = PAINTS[lSeat?.color]?.color || '#4da3ff';
    const rCol = PAINTS[rSeat?.color]?.color || '#ff5545';
    const lName = lSeat?.agentName || wp.leftSide;
    const rName = rSeat?.agentName || wp.rightSide;
    const lPct = clampNum(wp.leftPct, 0, 100);
    const rPct = clampNum(wp.rightPct, 0, 100);
    const lTapeHtml = lTape ? ` <span class="bwb-tape">${fmtCash(clampNum(lTape.credits))}·⚔${clampNum(lTape.combatUnits)}</span>` : '';
    const rTapeHtml = rTape ? `<span class="bwb-tape">⚔${clampNum(rTape.combatUnits)}·${fmtCash(clampNum(rTape.credits))}</span> ` : '';
    const pred = aud.predictions;
    const predHtml = pred && clampNum(pred.total) > 0
      ? `<span class="bwb-chip">🎯 ${en ? `Bets ${clampNum(pred.playerPct, 0, 100)}%/${clampNum(pred.enemyPct, 0, 100)}% (${clampNum(pred.total)})` : `押宝 ${clampNum(pred.playerPct, 0, 100)}%:${clampNum(pred.enemyPct, 0, 100)}% (${clampNum(pred.total)}人)`}</span>`
      : '';
    const feL = clampNum(aud.fanEnergy?.[wp.leftSide], 0, 100);
    const feR = clampNum(aud.fanEnergy?.[wp.rightSide], 0, 100);
    const fanHtml = (feL > 0 || feR > 0)
      ? `<span class="bwb-chip">⚡ ${en ? `Cheer ${feL}/${feR}` : `应援 ${feL}%/${feR}%`}</span>`
      : '';
    const sdHtml = aud.suddenDeath
      ? `<span class="bwb-chip is-danger">${en ? '⚡ SUDDEN DEATH' : '⚡ 绝杀加时'}</span>`
      : '';
    const cbHtml = cbOn
      ? `<span class="bwb-chip is-comeback">${en ? '🔥 COMEBACK!' : '🔥 惊天翻盘'}</span>`
      : '';
    const pulse = aud.roomPulse;
    const pulseHtml = pulse && clampNum(pulse.totalKnown) > 0
      ? `<span class="bwb-chip is-muted">${en ? `Fans ${clampNum(pulse.followers)} · Chaos ${clampNum(pulse.chaosRatio, 0, 100)}%` : `关注 ${clampNum(pulse.followers)} · 整活 ${clampNum(pulse.chaosRatio, 0, 100)}%`}</span>`
      : '';

    winBarEl.hidden = false;
    winBarEl.classList.toggle('is-comeback', !!cbOn);
    winBarEl.innerHTML = `<div class="bwb-head">`
      + `<span class="bwb-side" style="color:${lCol}">${esc(lName)} <b>${lPct}%</b>${lTapeHtml}</span>`
      + `<span class="bwb-mid">${cbHtml || sdHtml || `<span class="bwb-label">${en ? 'LIVE WIN PROB' : '实时胜率'}</span>`}${predHtml}${fanHtml}${pulseHtml}</span>`
      + `<span class="bwb-side" style="color:${rCol}">${rTapeHtml}<b>${rPct}%</b> ${esc(rName)}</span>`
      + `</div>`
      + `<div class="bwb-track"><i style="width:${lPct}%;background:${lCol}"></i><i style="width:${rPct}%;background:${rCol}"></i></div>`;
  }

  function renderVipToast(aud) {
    if (!vipEl) return;
    const t = aud?.vipToast;
    if (!active || !t || aud?.showRecap) {
      if (!vipEl.hidden) { vipEl.hidden = true; sigs.vip = ''; }
      return;
    }
    const en = isEn();
    const sig = `${en}|${t.id}`;
    if (sig === sigs.vip) return;
    sigs.vip = sig;

    vipEl.hidden = false;
    vipEl.innerHTML = `<span class="avt-icon">💖</span>`
      + `<div class="avt-body">`
      + `<b>${esc(en ? t.en : t.zh)}</b>`
      + `<small>${esc(en ? t.badgeEn : t.badgeZh)}</small>`
      + `</div>`;
  }

  function renderPollCard(aud) {
    if (!pollEl) return;
    const poll = aud?.poll;
    if (!active || !poll || !poll.options?.length || aud?.showRecap) {
      if (!pollEl.hidden) { pollEl.hidden = true; sigs.poll = ''; }
      return;
    }
    const en = isEn();
    const votesSig = poll.options.map(o => `${o.key}:${o.votes || 0}`).join(',');
    const pulse = aud.roomPulse;
    const sig = `${en}|${poll.id}|${poll.remainSec}|${votesSig}|${pulse?.blueShare ?? 50}:${pulse?.chaosRatio ?? 50}`;
    if (sig === sigs.poll) return;
    sigs.poll = sig;

    const total = Math.max(1, poll.totalVotes || 0);
    const tasteLine = pulse && pulse.activeCount > 0
      ? (en ? `Room taste: Blue ${pulse.blueShare}% · Chaos ${pulse.chaosRatio}%` : `直播间偏好：蓝 ${pulse.blueShare}% · 整活度 ${pulse.chaosRatio}%`)
      : (en ? 'Type 1 / 2 / 3 in chat or click to vote!' : '弹幕扣 1 / 2 / 3 或直接点击投票！');

    pollEl.hidden = false;
    // Update existing buttons in-place when same poll ID & language to avoid detaching buttons during human clicks!
    const existingId = pollEl.dataset.pollId;
    const langTag = en ? 'en' : 'zh';
    const existingBtns = [...pollEl.querySelectorAll('button[data-vote-key]')];
    if (existingId === poll.id && pollEl.dataset.pollLang === langTag && existingBtns.length === poll.options.length) {
      const timerEl = pollEl.querySelector('.apc-timer');
      if (timerEl) timerEl.textContent = `${clampNum(poll.remainSec, 0, 999)}s`;
      const footEl = pollEl.querySelector('.apc-foot');
      if (footEl) footEl.textContent = tasteLine;
      for (const o of poll.options) {
        const keyStr = String(o.key ?? '');
        const btn = existingBtns.find(b => b.dataset.voteKey === keyStr);
        if (!btn) continue;
        const votes = clampNum(o.votes);
        const pct = poll.totalVotes > 0 ? clampNum((votes / total) * 100, 0, 100) : 0;
        const fill = btn.querySelector('.apc-fill');
        const pctEl = btn.querySelector('.apc-pct');
        if (fill) fill.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${votes} (${pct}%)`;
      }
      return;
    }

    pollEl.dataset.pollId = poll.id;
    pollEl.dataset.pollLang = langTag;
    pollEl.innerHTML = `<div class="apc-head">`
      + `<b>🗳 ${en ? 'AUDIENCE TWIST VOTE' : '弹幕战区突变投票'}</b>`
      + `<span class="apc-timer">${clampNum(poll.remainSec, 0, 999)}s</span>`
      + `</div>`
      + `<div class="apc-opts">${poll.options.map(o => {
        const votes = clampNum(o.votes);
        const pct = poll.totalVotes > 0 ? clampNum((votes / total) * 100, 0, 100) : 0;
        return `<button type="button" class="apc-opt" data-vote-key="${esc(o.key)}">`
          + `<i class="apc-fill" style="width:${pct}%"></i>`
          + `<kbd>${esc(o.key)}</kbd>`
          + `<span class="apc-label">${esc(o.icon)} ${esc(en ? o.en : o.zh)}</span>`
          + `<em class="apc-pct">${votes} (${pct}%)</em>`
          + `</button>`;
      }).join('')}</div>`
      + `<div class="apc-foot">${esc(tasteLine)}</div>`;

    for (const btn of pollEl.querySelectorAll('button[data-vote-key]')) {
      btn.onclick = () => {
        const curEn = isEn();
        const voter = (customUser || defaultPresetUser(curEn)).trim();
        fire({
          type: 'vote',
          user: voter,
          platform: customPlatform,
          choice: btn.dataset.voteKey,
        }, curEn ? `Voted #${btn.dataset.voteKey}!` : `已投票选项 ${btn.dataset.voteKey}！`);
      };
    }
  }

  function renderTauntBubble(aud, seatMeta = []) {
    if (!tauntEl) return;
    const t = aud?.activeTaunt;
    if (!active || !t || aud?.showRecap) {
      if (!tauntEl.hidden) { tauntEl.hidden = true; sigs.taunt = ''; }
      return;
    }
    const en = isEn();
    const isLeft = seatMeta[0]?.side === t.side;
    const shift = !isLeft && consoleOpen;
    const sig = `${en}|${t.id}|${isLeft ? 'L' : 'R'}|${shift ? 1 : 0}`;
    if (sig === sigs.taunt) return;
    sigs.taunt = sig;

    const hex = PAINTS[t.color]?.color || (t.side === 'enemy' ? '#ff5545' : '#4da3ff');
    tauntEl.hidden = false;
    tauntEl.className = `${isLeft ? 'is-left' : 'is-right'}${shift ? ' is-console-open' : ''}`;
    tauntEl.style.setProperty('--taunt-col', hex);
    tauntEl.innerHTML = `<div class="atb-head"><b>💬 ${esc(t.agentName)}</b><span>${en ? 'TRASH TALK' : '公屏嘴炮'}</span></div>`
      + `<div class="atb-text">${esc(en ? t.en : t.zh)}</div>`;
  }

  function renderShowRecap(aud) {
    if (!recapEl) return;
    const r = aud?.showRecap;
    const show = !!(active && r && !recapDismissed);
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('has-show-recap', show);
    }
    if (!show) {
      if (!recapEl.hidden) { recapEl.hidden = true; sigs.recap = ''; }
      return;
    }
    const en = isEn();
    const sig = `${en}|${r.winnerSide}|${r.durationSec}|${r.mvp?.kills || 0}|${r.predictionWinnerCount || 0}|${r.topFollowers?.length || 0}|${autoNextRemainSec}`;
    if (sig === sigs.recap) return;
    sigs.recap = sig;

    const winSafe = esc(r.winnerName || r.winnerSide || '');
    const mvpHtml = r.mvp
      ? `<div class="asr-row"><span class="asr-k">🏆 ${en ? 'MATCH MVP' : '本场 MVP'}</span><b>${esc(en ? r.mvp.nameEn : r.mvp.nameZh)} · ${clampNum(r.mvp.kills)}${en ? ' kills' : ' 杀'}${r.mvp.viewerName ? ` (💖 @${esc(r.mvp.viewerName)})` : ''}</b></div>`
      : '';
    const predHtml = r.topPredictor
      ? `<div class="asr-row"><span class="asr-k">🎯 ${en ? 'TOP PREDICTOR' : '押宝连红王'}</span><b>@${esc(r.topPredictor.name)} · ${clampNum(r.topPredictor.streak)}${en ? 'W Streak' : ' 连红'} (${clampNum(r.predictionWinnerCount)}${en ? ' won' : ' 人命中'})</b></div>`
      : '';
    const fansHtml = r.topFollowers?.length
      ? `<div class="asr-fans"><span class="asr-k">💖 ${en ? 'ACTIVE FOLLOWERS & TASTES' : '本场关注者画像'}</span><div class="asr-chips">${r.topFollowers.map(f => `<span class="asr-chip">@${esc(f.name)} · ${esc(en ? f.badgeEn : f.badgeZh)}</span>`).join('')}</div></div>`
      : '';
    const eloDeltas = Array.isArray(r.elo?.deltas) ? r.elo.deltas : [];
    const eloHtml = eloDeltas.length
      ? `<div class="asr-elo-row"><span class="asr-k">📈 ${en ? 'SEASON ELO' : '赛季排位变化'}</span><div class="asr-chips">${eloDeltas.slice(0, 4).map(d => {
        const sign = d.delta >= 0 ? '+' : '';
        const cls = d.delta >= 0 ? 'is-up' : 'is-down';
        const st = d.streak >= 2 ? (en ? ` 🔥${d.streak}W` : ` 🔥${d.streak}连胜`) : '';
        return `<span class="asr-elo-chip ${cls}">${esc(d.name)} <b>${clampNum(d.after, 0, 5000)}</b> (${sign}${Math.round(Number(d.delta) || 0)})${st}</span>`;
      }).join('')}</div></div>`
      : '';
    const highlights = Array.isArray(r.highlightReel) ? r.highlightReel.filter(h => h.kind !== 'match_end').slice(-3) : [];
    const hlHtml = highlights.length
      ? `<div class="asr-highlights"><span class="asr-k">🎬 ${en ? 'HIGHLIGHT REEL' : '本场高光时刻'}</span><div class="asr-hl-list">${highlights.map(h => `<span><code>${esc(h.clock || '00:00')}</code> ${esc(en ? (h.titleEn || h.titleZh) : (h.titleZh || h.titleEn))}</span>`).join('')}</div></div>`
      : '';
    const hasChapters = !!(en ? r.chaptersEn : r.chaptersZh);
    const autoNextHtml = autoNextRemainSec > 0
      ? `<span class="arena-autonext-pill">⏭ ${en ? `Next match in ${autoNextRemainSec}s` : `${autoNextRemainSec}s 后自动开下一局`}<button type="button" class="arena-autonext-cancel" id="asrCancelAutoNext">${en ? 'Cancel' : '取消'}</button></span>`
      : '';
    const actionsHtml = `<div class="asr-actions">`
      + `${autoNextHtml}`
      + `<button type="button" class="asr-btn is-stats" id="asrShowStats">📊 ${en ? 'Full Stats' : '完整战报'}</button>`
      + (hasChapters ? `<button type="button" class="asr-btn is-chapters" id="asrCopyChapters">📋 ${en ? 'Copy Chapters' : '复制高光轴'}</button>` : '')
      + `<button type="button" class="asr-btn" data-recap-rematch="same">🔄 ${en ? 'Instant Rematch' : '原配置再来一局'}</button>`
      + `<button type="button" class="asr-btn is-swap" data-recap-rematch="swap">🔀 ${en ? 'Swap Sides' : '互换阵营再战'}</button>`
      + `</div>`;

    recapEl.hidden = false;
    recapEl.innerHTML = `<div class="asr-title">📺 ${en ? `SHOW RECAP · ${winSafe} WINS!` : `直播间赛后节目单 · ${winSafe} 获胜！`}</div>`
      + eloHtml
      + mvpHtml
      + `<div class="asr-row"><span class="asr-k">💥 ${en ? 'BLUNDER OF THE MATCH' : '本场战犯时刻'}</span><span>${esc(en ? r.blunderEn : r.blunderZh)}</span></div>`
      + `<div class="asr-row is-quote"><span class="asr-k">🎙 ${esc(r.loserName)} ${en ? '(LOSER INTERVIEW)' : '（败者嘴硬采访）'}</span><em>${esc(en ? r.loserQuoteEn : r.loserQuoteZh)}</em></div>`
      + predHtml
      + hlHtml
      + fansHtml
      + actionsHtml;

    const cancelAutoBtn = recapEl.querySelector('#asrCancelAutoNext');
    if (cancelAutoBtn) cancelAutoBtn.onclick = () => onCancelAutoNext?.();
    const copyChapBtn = recapEl.querySelector('#asrCopyChapters');
    if (copyChapBtn) {
      copyChapBtn.onclick = async () => {
        const text = en ? r.chaptersEn : r.chaptersZh;
        if (text && onCopyChapters) {
          await onCopyChapters(text);
          copyChapBtn.textContent = en ? '✔ Copied!' : '✔ 已复制时间轴';
        }
      };
    }
    const statsBtn = recapEl.querySelector('#asrShowStats');
    if (statsBtn) {
      statsBtn.onclick = () => {
        recapDismissed = true;
        renderShowRecap(lastState);
      };
    }
    for (const btn of recapEl.querySelectorAll('button[data-recap-rematch]')) {
      btn.onclick = () => onRematch?.(btn.dataset.recapRematch === 'swap');
    }
  }

  function renderViewerList() {
    const listEl = consoleEl?.querySelector('#audViewerMemList');
    if (!listEl) return;
    const en = isEn();
    if (!cachedViewers.length) {
      listEl.innerHTML = `<div class="acd-empty">${en ? 'No follower profiles yet — click Follow or Drop above!' : '暂无关注者记忆，点上方「关注/模拟弹幕」立即写入持久化画像！'}</div>`;
      return;
    }
    listEl.innerHTML = cachedViewers.slice(0, 8).map(p => {
      const badge = formatViewerBadge(p, en);
      const kills = p.totalKillsByMyUnits || 0;
      const drops = p.totalUnitsSpawned || 0;
      const folLabel = en ? 'FOLLOW' : '关注';
      return `<div class="acd-viewer-row">`
        + `<div><b>@${esc(p.name)}</b>${p.followed ? ` <span class="acd-fol">${folLabel}</span>` : ''}<small>${esc(badge)}</small></div>`
        + `<span class="acd-stat">${en ? `${drops} drops · ⚔${kills}` : `空投${drops} · ⚔${kills}`}</span>`
        + `</div>`;
    }).join('');
  }

  function renderConsole() {
    if (!consoleEl) return;
    if (!active || !consoleOpen) {
      consoleEl.hidden = true;
      return;
    }
    const en = isEn();
    const userVal = customUser || defaultPresetUser(en);
    const textVal = customText || defaultPresetText(en);
    consoleEl.hidden = false;
    consoleEl.innerHTML = `<div class="acd-head">`
      + `<b>🎛 ${en ? 'LIVE AUDIENCE & FOLLOWER MEMORY CONSOLE' : '直播互动 & 关注者喜好记忆演播控台'}</b>`
      + `<button type="button" id="audConsoleClose">✕</button>`
      + `</div>`
      + `<div class="acd-presets">${PRESET_VIEWERS.map((v, i) => `<button type="button" class="acd-preset${i === selectedPresetIdx ? ' active' : ''}" data-preset="${i}">@${esc(en ? v.userEn : v.user)} (${esc(en ? v.tagEn : v.tagZh)})</button>`).join('')}</div>`
      + `<div class="acd-form">`
      + `<input id="audUserInp" type="text" value="${esc(userVal)}" placeholder="${en ? 'Viewer Name' : '观众昵称'}" />`
      + `<input id="audTextInp" type="text" value="${esc(textVal)}" placeholder="${en ? '#blue #fav prism #chaos' : '#蓝 #最爱 光棱 #整活'}" />`
      + `</div>`
      + `<div class="acd-actions">`
      + `<button type="button" data-act="follow">💖 ${en ? 'Follow / Return' : '关注/老粉回归'}</button>`
      + `<button type="button" data-act="pref">💾 ${en ? 'Send Danmaku' : '发弹幕记喜好'}</button>`
      + `<button type="button" data-act="drop">🪂 ${en ? 'Drop Fav Unit' : '冠名空投(按喜好)'}</button>`
      + `<button type="button" data-act="predictBlue">🎯 ${en ? 'Bet Blue' : '押蓝赢'}</button>`
      + `<button type="button" data-act="predictRed">🎯 ${en ? 'Bet Red' : '押红赢'}</button>`
      + `<button type="button" data-act="cheer">⚡ ${en ? 'Cheer Energy' : '应援充能'}</button>`
      + `<button type="button" data-act="openPoll">🗳 ${en ? 'Start 15s Vote' : '发起15s投票'}</button>`
      + `<button type="button" data-act="taunt">💬 ${en ? 'AI Trash Talk' : '触发AI嘴炮'}</button>`
      + `<button type="button" data-act="anchorLead">🎙 ${en ? 'Solo Hype Call' : '单口热血播报'}</button>`
      + `<button type="button" data-act="anchorCohost">🎙🎧 ${en ? 'Duo Banter Test' : '双人接梗互怼'}</button>`
      + `<button type="button" data-act="bridgeDemo">📡 ${en ? 'Simulate Bili/Douyin' : '模拟B站/抖音弹幕'}</button>`
      + `</div>`
      + `<div class="acd-tv-row">`
      + `<button type="button" id="audChannelToggle" class="${channelEnabled ? 'is-on' : ''}">${channelEnabled ? (en ? '📺 24/7 Channel: ON' : '📺 24/7 频道：开') : (en ? '📺 24/7 Channel: OFF' : '📺 24/7 频道：关')}</button>`
      + `<button type="button" id="audChannelNext">⏭ ${en ? 'Next Show' : '切下场主题赛'}</button>`
      + `</div>`
      + `<div class="acd-bili-row">`
      + `<input id="audBiliRoomInp" type="text" inputmode="numeric" value="${esc(biliRoomId)}" placeholder="${en ? 'Bilibili Room ID' : 'B站直播间号 (直连弹幕)'}" />`
      + `<button type="button" id="audBiliConnectBtn">🔗 ${en ? 'Connect' : '直连'}</button>`
      + `<button type="button" id="audBiliDisconnectBtn">✕</button>`
      + `<span id="audBiliState" class="acd-bili-state">${biliState === 'connected' ? (en ? 'LIVE' : '已接入') : (en ? 'OFF' : '未连')}</span>`
      + `</div>`
      + `<details class="acd-anchor-box">`
      + `<summary><b>🧠 ${en ? 'Built-in Anchor Brain (Skills × Memory × LLM)' : '内置主播大脑（7 大解说技能 × 长短期记忆 × LLM）'}</b><small id="audAnchorBrainMeta">${anchorBrain.mode === 'llm' ? `LLM · ${esc(anchorBrain.model || '')}` : (en ? 'Skill+Memory Brain' : '技能+记忆脑')}</small></summary>`
      + `<div class="acd-anchor-ctl">`
      + `<button type="button" id="audAnchorTriggerBtn">🎙 ${en ? 'Cast Skill Beat Now' : '立即触发技能+记忆解说'}</button>`
      + `<button type="button" id="audAnchorToggleBtn" class="${anchorBrain.enabled ? 'is-on' : ''}">${anchorBrain.enabled ? (en ? 'Auto Cast: ON' : '内置解说：开') : (en ? 'Auto Cast: OFF' : '内置解说：关')}</button>`
      + `</div>`
      + `<div class="acd-llm-grid">`
      + `<select id="audLlmProv"><option value="openai"${llmProviderInput === 'openai' ? ' selected' : ''}>OpenAI / DeepSeek / Ollama</option><option value="anthropic"${llmProviderInput === 'anthropic' ? ' selected' : ''}>Anthropic</option><option value="gemini"${llmProviderInput === 'gemini' ? ' selected' : ''}>Gemini</option></select>`
      + `<input id="audLlmModel" type="text" value="${esc(llmModelInput)}" placeholder="${en ? 'Model (e.g. deepseek-chat)' : '模型名 (如 deepseek-chat / qwen2.5)'}" />`
      + `<input id="audLlmUrl" type="text" value="${esc(llmUrlInput)}" placeholder="${en ? 'API Base URL (e.g. http://192.168.4.12:11434/v1)' : 'API 地址 (如 https://api.deepseek.com/v1)'}" />`
      + `<input id="audLlmKey" type="password" value="${esc(llmKeyInput)}" placeholder="${anchorBrain.hasApiKey ? (en ? 'API Key configured (leave blank to keep)' : '已配 Key（留空保持不变）') : (en ? 'API Key (optional for local Ollama)' : 'API Key（本地 Ollama 可留空）')}" />`
      + `<button type="button" id="audLlmSaveBtn">💾 ${en ? 'Apply LLM Brain' : '启用真 LLM 主播脑'}</button>`
      + `</div>`
      + `</details>`
      + `<div class="acd-bridge-box">`
      + `<div><b>📺 ${en ? 'Permanent OBS URL' : 'OBS 永久直播源'}</b><code>${esc((typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : `${getBaseUrl()}/`))}?live=1&amp;broadcast=1&amp;autonext=1</code></div>`
      + `<div><b>📡 ${en ? 'Danmaku Webhook' : 'B站/抖音/Webhook 接入'}</b><code>POST ${esc((getBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/$/, ''))}/api/arena/bridge/ingest</code></div>`
      + `</div>`
      + `<div id="audConsoleStatus" class="acd-status">${esc(statusMsg || (en ? 'Ready — preferences persist across matches' : '就绪 · 每位关注者的阵营/本命兵种/整活偏好跨局持久化记忆'))}</div>`
      + `<div class="acd-subhead">${en ? 'PERSISTENT FOLLOWER PROFILES' : '已记住的关注者喜好档案（跨局持久化）'}</div>`
      + `<div id="audViewerMemList" class="acd-viewer-list"></div>`;

    const closeBtn = consoleEl.querySelector('#audConsoleClose');
    if (closeBtn) {
      closeBtn.onclick = () => {
        consoleOpen = false;
        renderConsole();
        if (lastState) renderTauntBubble(lastState, lastSeats);
        onConsoleToggle?.(false);
      };
    }
    const uInp = consoleEl.querySelector('#audUserInp');
    const tInp = consoleEl.querySelector('#audTextInp');
    if (uInp) uInp.oninput = () => { customUser = uInp.value; };
    if (tInp) tInp.oninput = () => { customText = tInp.value; };

    const chToggleBtn = consoleEl.querySelector('#audChannelToggle');
    if (chToggleBtn && onChannelControl) {
      chToggleBtn.onclick = async () => {
        const curEn = isEn();
        try {
          const res = await onChannelControl({ enabled: !channelEnabled });
          channelEnabled = !!res?.enabled;
          setStatus(channelEnabled ? (curEn ? '📺 24/7 Autonomous TV Channel ON!' : '📺 24/7 全自动演播频道已启动！') : (curEn ? '📺 24/7 Channel paused' : '📺 24/7 自动频道已暂停'));
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const chNextBtn = consoleEl.querySelector('#audChannelNext');
    if (chNextBtn && onChannelControl) {
      chNextBtn.onclick = async () => {
        const curEn = isEn();
        try {
          const res = await onChannelControl({ enabled: true, nextNow: true });
          channelEnabled = !!res?.enabled;
          setStatus(curEn ? `⏭ Launched next show: ${res?.currentEpisode?.titleEn || ''}` : `⏭ 已切入下一场：${res?.currentEpisode?.titleZh || ''}`);
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const bInp = consoleEl.querySelector('#audBiliRoomInp');
    if (bInp) bInp.oninput = () => { biliRoomId = bInp.value.replace(/[^0-9]/g, '').slice(0, 12); bInp.value = biliRoomId; };
    const bConnBtn = consoleEl.querySelector('#audBiliConnectBtn');
    if (bConnBtn && onBiliConnect) {
      bConnBtn.onclick = async () => {
        const curEn = isEn();
        const rid = Number(biliRoomId);
        if (!rid) { setStatus(curEn ? '⚠ Enter a Bilibili Room ID' : '⚠ 请输入有效的 B 站房间号'); return; }
        try {
          const res = await onBiliConnect(rid);
          biliState = res?.state || 'connecting';
          setStatus(curEn ? `📡 Connecting Bilibili room #${rid}…` : `📡 正在直连 B 站直播间 #${rid} 弹幕…`);
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const bDiscBtn = consoleEl.querySelector('#audBiliDisconnectBtn');
    if (bDiscBtn && onBiliDisconnect) {
      bDiscBtn.onclick = async () => {
        const curEn = isEn();
        try {
          await onBiliDisconnect();
          biliState = 'disconnected';
          setStatus(curEn ? '📡 Disconnected Bilibili collector' : '📡 已断开 B 站弹幕直连');
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const abTrig = consoleEl.querySelector('#audAnchorTriggerBtn');
    if (abTrig && onAnchorTrigger) {
      abTrig.onclick = async () => {
        const curEn = isEn();
        try {
          const res = await onAnchorTrigger();
          const sk = Array.isArray(res?.skills) ? res.skills.join('+') : 'skill';
          setStatus(res?.ok
            ? (curEn ? `🎙 Anchor cast [${sk}] (${res.usedLlm ? 'LLM' : 'Skill+Mem'})!` : `🎙 内置主播已出招 [${sk}]（${res.usedLlm ? '真LLM' : '技能+记忆脑'}）！`)
            : `⚠ ${res?.error || 'Skipped'}`);
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const abTog = consoleEl.querySelector('#audAnchorToggleBtn');
    if (abTog && onAnchorConfig) {
      abTog.onclick = async () => {
        const curEn = isEn();
        try {
          const res = await onAnchorConfig({ enabled: !anchorBrain.enabled });
          anchorBrain = res || anchorBrain;
          setStatus(anchorBrain.enabled ? (curEn ? '🧠 Built-in Anchor ON' : '🧠 内置主播已开启') : (curEn ? '🧠 Built-in Anchor paused' : '🧠 内置主播已暂停'));
          renderConsole();
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }
    const provEl = consoleEl.querySelector('#audLlmProv');
    const modEl = consoleEl.querySelector('#audLlmModel');
    const urlEl = consoleEl.querySelector('#audLlmUrl');
    const keyEl = consoleEl.querySelector('#audLlmKey');
    if (provEl) provEl.onchange = () => { llmProviderInput = provEl.value; };
    if (modEl) modEl.oninput = () => { llmModelInput = modEl.value; };
    if (urlEl) urlEl.oninput = () => { llmUrlInput = urlEl.value; };
    if (keyEl) keyEl.oninput = () => { llmKeyInput = keyEl.value; };
    const llmSaveBtn = consoleEl.querySelector('#audLlmSaveBtn');
    if (llmSaveBtn && onAnchorConfig) {
      llmSaveBtn.onclick = async () => {
        const curEn = isEn();
        try {
          const payload = {
            enabled: true,
            provider: llmProviderInput,
            baseUrl: llmUrlInput.trim(),
            model: llmModelInput.trim(),
            ...(llmKeyInput.trim() ? { apiKey: llmKeyInput.trim() } : {}),
          };
          const res = await onAnchorConfig(payload);
          anchorBrain = res || anchorBrain;
          llmKeyInput = '';
          setStatus(curEn
            ? `🧠 Anchor brain updated (${anchorBrain.mode === 'llm' ? anchorBrain.model : 'Skill+Memory'})`
            : `🧠 内置主播大脑已切换：${anchorBrain.mode === 'llm' ? `真LLM (${anchorBrain.model})` : '技能+记忆脑'}`);
          renderConsole();
          refreshViewers();
        } catch (err) { setStatus(`⚠ ${err?.message || 'Error'}`); }
      };
    }

    for (const btn of consoleEl.querySelectorAll('button[data-preset]')) {
      btn.onclick = () => {
        selectedPresetIdx = Number(btn.dataset.preset) || 0;
        const p = PRESET_VIEWERS[selectedPresetIdx];
        if (p) {
          const curEn = isEn();
          customUser = curEn ? p.userEn : p.user;
          customPlatform = p.platform;
          customText = curEn ? p.textEn : p.textZh;
        }
        renderConsole();
      };
    }

    for (const btn of consoleEl.querySelectorAll('button[data-act]')) {
      btn.onclick = () => {
        const curEn = isEn();
        const act = btn.dataset.act;
        const user = (customUser || defaultPresetUser(curEn)).trim();
        const text = (customText || defaultPresetText(curEn)).trim();
        if (act === 'follow') return fire({ type: 'follow', user, platform: customPlatform }, curEn ? `💖 @${user} followed / returned` : `💖 @${user} 已关注/回归`);
        if (act === 'pref') return fire({ type: 'chat', user, platform: customPlatform, text, followed: true }, curEn ? `💾 Saved @${user}'s taste` : `💾 已记录 @${user} 弹幕与喜好`);
        if (act === 'drop') return fire({ type: 'drop', user, platform: customPlatform }, curEn ? `🪂 Dropped @${user}'s favorite unit!` : `🪂 已按 @${user} 历史喜好空投冠名单位！`);
        if (act === 'predictBlue') return fire({ type: 'predict', user, platform: customPlatform, side: 'player' }, curEn ? `🎯 @${user} bet Blue` : `🎯 @${user} 押宝蓝军`);
        if (act === 'predictRed') return fire({ type: 'predict', user, platform: customPlatform, side: 'enemy' }, curEn ? `🎯 @${user} bet Red` : `🎯 @${user} 押宝红军`);
        if (act === 'cheer') return fire({ type: 'cheer', user, platform: customPlatform }, curEn ? `⚡ @${user} cheered!` : `⚡ @${user} 应援充能！`);
        if (act === 'openPoll') return fire({ type: 'openPoll', durationSec: 15 }, curEn ? '🗳 15s Audience Poll started!' : '🗳 已开启 15 秒弹幕投票！');
        if (act === 'taunt') return fire({ type: 'taunt', side: 'enemy', zh: '「基洛夫全速压境，蓝军准备投降吧！」', en: '"Kirovs inbound — prepare to surrender!"' }, curEn ? '💬 AI Trash Talk sent (45s Instant Karma active)' : '💬 已发送 AI 公屏嘴炮（45s内掉旗舰将触发打脸）');
        if (act === 'anchorLead' && onAnchorSpeak) {
          onAnchorSpeak({
            speaker: 'lead',
            mood: 'hype',
            tagZh: '🎙 老孙点评',
            tagEn: '🎙 SUN TACTICS',
            textZh: '你看中路这波阵型，谁先断掉对面矿车谁就能滚起雪球。',
            textEn: 'Look at mid formation — whoever snipes the harvester snowballs.',
            priority: 3,
          }).then(() => setStatus(curEn ? '🎙 Sun speaking!' : '🎙 老孙已开麦点评！')).catch(() => {});
          return;
        }
        if (act === 'bridgeDemo' && onBridgeIngest) {
          onBridgeIngest({
            events: curEn
              ? [
                  { cmd: 'LIVE_OPEN_PLATFORM_DM', data: { uname: user, uid: `bili-${user}`, msg: 'bet blue' } },
                  { platform: 'douyin', event: 'chat', user: `${user}_fan`, content: 'cheer go prism!' },
                ]
              : [
                  { cmd: 'LIVE_OPEN_PLATFORM_DM', data: { uname: user, uid: `bili-${user}`, msg: '押蓝' } },
                  { platform: 'douyin', event: 'chat', user: `${user}好友`, content: '加油 冲啊！光棱别怂！' },
                ],
          }).then(res => {
            setStatus(res?.ok
              ? (curEn ? `📡 Ingested ${res.ingested} live platform events!` : `📡 已通过 Webhook 接入 ${res.ingested} 条 B站/抖音 弹幕！`)
              : `⚠ ${res?.error || 'Bridge error'}`);
            refreshViewers();
          }).catch(() => {});
          return;
        }
        if (act === 'anchorCohost' && onAnchorSpeak) {
          onAnchorSpeak({
            tagZh: '🎙 老孙×阿岚',
            tagEn: '🎙 SUN × LAN',
            priority: 3,
            lines: [
              {
                speaker: 'lead',
                mood: 'calm',
                textZh: '这局节奏太快了，我赌三分钟内必有一家先交超武。',
                textEn: 'Fast pace here — I bet a superweapon drops within three minutes.',
              },
              {
                speaker: 'cohost',
                mood: 'roast',
                textZh: `老孙你又立奶旗，${user}在弹幕里都准备截屏打你脸了。`,
                textEn: `Another jinx bet, Sun — @${user} in chat already has the screenshot ready.`,
              },
            ],
          }).then(() => setStatus(curEn ? '🎙🎧 Sun × Lan banter queued!' : '🎙🎧 老孙×阿岚真接梗已上麦！')).catch(() => {});
          return;
        }
      };
    }

    renderViewerList();
  }

  function update(aud, seatMeta = []) {
    lastState = aud;
    lastSeats = seatMeta;
    renderWinBar(aud, seatMeta);
    renderVipToast(aud);
    renderPollCard(aud);
    renderTauntBubble(aud, seatMeta);
    renderShowRecap(aud);
  }

  function tick(dt) {
    if (comebackFlashSec > 0) {
      comebackFlashSec = Math.max(0, comebackFlashSec - dt);
      if (comebackFlashSec <= 0 && winBarEl) {
        winBarEl.classList.remove('is-comeback');
        sigs.winBar = '';
      }
    }
  }

  function triggerComebackFlash() {
    comebackFlashSec = 5.5;
    sigs.winBar = '';
  }

  function toggleConsole(force = null) {
    consoleOpen = force === null ? !consoleOpen : !!force;
    renderConsole();
    if (lastState) renderTauntBubble(lastState, lastSeats);
    if (consoleOpen) refreshViewers();
    return consoleOpen;
  }

  function setAutoNext(sec = 0) {
    autoNextRemainSec = Math.max(0, Math.round(Number(sec) || 0));
    if (lastState?.showRecap) renderShowRecap(lastState);
  }

  function refreshLanguage(seatMeta = lastSeats) {
    sigs.winBar = sigs.vip = sigs.poll = sigs.taunt = sigs.recap = '';
    if (pollEl) delete pollEl.dataset.pollId;
    // Reset unmodified preset inputs so EN/ZH switch leaves zero stale opposite-language text
    if (PRESET_VIEWERS.some(p => p.user === customUser || p.userEn === customUser)) customUser = '';
    if (PRESET_VIEWERS.some(p => p.textZh === customText || p.textEn === customText)) customText = '';
    if (lastState) update(lastState, seatMeta);
    if (consoleOpen) renderConsole();
  }

  function setActive(on) {
    active = !!on;
    if (!active) {
      consoleOpen = false;
      comebackFlashSec = 0;
      autoNextRemainSec = 0;
      recapDismissed = false;
      lastState = null;
      sigs.winBar = sigs.vip = sigs.poll = sigs.taunt = sigs.recap = '';
      if (typeof document !== 'undefined') document.body?.classList?.remove('has-show-recap');
      for (const el of [winBarEl, vipEl, pollEl, tauntEl, recapEl, consoleEl]) {
        if (el) el.hidden = true;
      }
    }
  }

  return {
    update,
    tick,
    triggerComebackFlash,
    setAutoNext,
    toggleConsole,
    refreshViewers,
    refreshLanguage,
    setActive,
    get consoleOpen() { return consoleOpen; },
    get state() { return lastState; },
  };
}
