// L4 Esports Broadcast Atmosphere Engine — Focus Spotlight, Hype Vignette, Reactive Danmaku & Procedural WebAudio Arena SFX
// - Pure WebAudio stadium stingers (clash sub-drop, ace/comeback brass chord, climax warning horn) + formant crowd swell
// - Top-center Hype Meter & single-focus Spotlight pill (click to jump 3D camera straight to the story!)
// - Zero-overlap floating Danmaku bullet curtain (toggleable; golden highlight for real viewer VIP chat)
// - Gracefully no-ops in headless/Node environments & respects EN/ZH i18n with zero CJK leaks

import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';
import { MAP_TYPES } from '../config.js';
import { PAINTS } from '../sim/roster.js';
import { SUB_FACTIONS } from '../sim/doctrines.js';

const MAX_SEEN_DANMAKU = 140;
const DANMAKU_LANES = 4;
const MAP_EN_NAMES = {
  standard: 'Standard Skirmish',
  river: 'Twin Rivers',
  maze: 'Oasis Maze',
  plains: 'Open Plains',
  urban: 'Urban Ruins',
  arctic: 'Arctic Citadel',
};

export function createBroadcastAtmosphere({
  getSound = () => null,
  onFocus = null,
  onSpotlight3D = null,
} = {}) {
  const spotEl = typeof document !== 'undefined' ? document.getElementById('broadcastSpotlight') : null;
  const vigEl = typeof document !== 'undefined' ? document.getElementById('broadcastHypeVignette') : null;
  const dmEl = typeof document !== 'undefined' ? document.getElementById('broadcastDanmakuLayer') : null;
  const introEl = typeof document !== 'undefined' ? document.getElementById('broadcastVsIntro') : null;
  const tickerEl = typeof document !== 'undefined' ? document.getElementById('broadcastChannelTicker') : null;

  let active = false;
  let danmakuEnabled = true;
  let anchorSpeaking = false;
  let lastStingerSeq = 0;
  let lastSpotSig = '';
  let lastVigTier = '';
  let laneCursor = 0;
  let lastCrowdMs = 0;
  let lastVipChimeMs = 0;
  let introTtlSec = 0;
  let introMatchSig = '';
  let tickerClock = 0;
  let lastTickerSig = '';
  let lastAudSnap = null;
  let cachedNoiseCtx = null;
  let cachedNoiseBuf = null;
  let crowdBusCtx = null;
  let crowdBus = null;
  const seenDanmaku = new Set();

  function ensureCrowdBus(sound) {
    const ctx = sound?.ctx;
    if (!ctx || typeof ctx.createGain !== 'function') return null;
    if (crowdBusCtx === ctx && crowdBus) return crowdBus;
    if (crowdBus) { try { crowdBus.disconnect(); } catch { /* ignore */ } }
    crowdBusCtx = ctx;
    crowdBus = ctx.createGain();
    crowdBus.gain.value = anchorSpeaking ? 0.42 : 1.0;
    crowdBus.connect(sound.master || ctx.destination);
    return crowdBus;
  }

  function markSeenDanmaku(id) {
    seenDanmaku.add(id);
    if (seenDanmaku.size > MAX_SEEN_DANMAKU) {
      seenDanmaku.delete(seenDanmaku.values().next().value);
    }
  }

  function ensureNoiseBuffer(ctx) {
    if (cachedNoiseCtx === ctx && cachedNoiseBuf) return cachedNoiseBuf;
    cachedNoiseCtx = ctx;
    const len = Math.floor(ctx.sampleRate * 3.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink noise approximation for authentic stadium crowd texture
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.018) * 1.4));
    }
    cachedNoiseBuf = buf;
    return buf;
  }

  function canPlayAudio(sound) {
    return !!(active && sound && !sound.settings?.muted && (sound.settings?.sfx ?? 0.85) > 0.001 && sound.ctx && sound.ctx.state === 'running');
  }

  function playVipChime() {
    const sound = getSound();
    if (!canPlayAudio(sound)) return;
    const nowMs = Date.now();
    if (nowMs - lastVipChimeMs < 3600) return;
    lastVipChimeMs = nowMs;
    const ctx = sound.ctx;
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;
    try {
      const dest = sound.master || ctx.destination;
      const t = ctx.currentTime;
      const sfxVol = Math.max(0, Math.min(1, sound.settings?.sfx ?? 0.85));
      if (sfxVol <= 0.001) return;
      const mul = (anchorSpeaking ? 0.38 : 0.72) * sfxVol;
      for (const [idx, freq] of [880, 1318.5].entries()) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + idx * 0.065);
        g.gain.setValueAtTime(0.0001, t + idx * 0.065);
        g.gain.linearRampToValueAtTime(0.055 * mul, t + idx * 0.065 + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.065 + 0.28);
        osc.connect(g).connect(dest);
        osc.onended = () => {
          try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
        };
        osc.start(t + idx * 0.065);
        osc.stop(t + idx * 0.065 + 0.30);
      }
    } catch { /* ignore */ }
  }

  function renderChannelTicker(aud) {
    if (!tickerEl) return;
    if (!active || !aud || aud.showRecap) {
      if (!tickerEl.hidden) { tickerEl.hidden = true; lastTickerSig = ''; }
      return;
    }
    const en = isEn();
    const slides = [];
    slides.push(en
      ? '🎮 CHAT COMMANDS: "bet blue/red" · "1/2/3" twist vote · "cheer" war chest · "drop prism" signature unit'
      : '🎮 弹幕玩法：发「押蓝/押红」押宝 · 扣「1/2/3」投天灾 · 发「加油」充能 · 发「空投光棱」冠名出兵');
    const fans = Array.isArray(aud.topFans) ? aud.topFans : [];
    if (fans.length) {
      const topLine = fans.map(f => {
        const streak = f.predictionStreak > 0 ? (en ? ` ${f.predictionStreak}W` : ` ${f.predictionStreak}连红`) : '';
        return `@${f.name}${streak} (${en ? f.badgeEn : f.badgeZh})`;
      }).join(' · ');
      slides.push(en ? `🏆 TOP FANS: ${topLine}` : `🏆 直播间老粉榜：${topLine}`);
    }
    const standings = Array.isArray(aud.season?.topStandings) ? aud.season.topStandings : [];
    if (standings.length) {
      const stLine = standings.map(s => {
        const stStr = s.streak >= 2 ? (en ? ` 🔥${s.streak}W` : ` 🔥${s.streak}连胜`) : '';
        return `#${s.rank} ${s.name} ${s.elo}${stStr}`;
      }).join(' · ');
      slides.push(en ? `👑 SEASON ELO: ${stLine}` : `👑 赛季指挥官榜：${stLine}`);
    }
    const pulse = aud.roomPulse;
    if (pulse && pulse.totalKnown > 0) {
      slides.push(en
        ? `💖 FOLLOWER MEMORY: ${pulse.totalKnown} profiles saved · Blue ${pulse.blueShare}% · Chaos ${pulse.chaosRatio}%`
        : `💖 关注喜好记忆：已记住 ${pulse.totalKnown} 位观众 · 蓝粉 ${pulse.blueShare}% · 整活偏好 ${pulse.chaosRatio}%`);
    }
    const idx = Math.floor(tickerClock / 7.5) % slides.length;
    const text = slides[idx];
    const sig = `${en}|${idx}|${text}`;
    if (sig === lastTickerSig) return;
    lastTickerSig = sig;
    tickerEl.hidden = false;
    tickerEl.textContent = text;
  }

  function playCrowdSwell(intensity = 0.7, durSec = 2.6) {
    const sound = getSound();
    if (!canPlayAudio(sound)) return;
    const nowMs = Date.now();
    if (nowMs - lastCrowdMs < 4800) return;
    lastCrowdMs = nowMs;
    const ctx = sound.ctx;
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBiquadFilter !== 'function') return;

    try {
      const bus = ensureCrowdBus(sound);
      if (!bus) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = ensureNoiseBuffer(ctx);

      // 3-formant vocal arena crowd filter bank (chest + "OHH" roar + air cheer)
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass'; f1.frequency.setValueAtTime(460, t); f1.Q.value = 1.6;
      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass'; f2.frequency.setValueAtTime(1180, t); f2.frequency.exponentialRampToValueAtTime(1420, t + durSec * 0.45); f2.Q.value = 2.1;
      const f3 = ctx.createBiquadFilter();
      f3.type = 'bandpass'; f3.frequency.setValueAtTime(2400, t); f3.Q.value = 1.8;

      const env = ctx.createGain();
      const sfxVol = Math.max(0, Math.min(1, sound.settings?.sfx ?? 0.85));
      if (sfxVol <= 0.001) return;
      const peak = Math.min(0.24, 0.10 + intensity * 0.11) * sfxVol;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.42);
      env.gain.setValueAtTime(peak * 0.88, t + durSec * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, t + durSec);

      src.connect(f1); src.connect(f2); src.connect(f3);
      f1.connect(env); f2.connect(env); f3.connect(env);
      env.connect(bus);
      src.onended = () => {
        try { src.disconnect(); f1.disconnect(); f2.disconnect(); f3.disconnect(); env.disconnect(); } catch { /* ignore */ }
      };
      src.start(t);
      src.stop(t + durSec + 0.05);
    } catch { /* ignore */ }
  }

  function playStinger(kind = 'clash', intensity = 0.75) {
    const sound = getSound();
    if (!canPlayAudio(sound)) return;
    const ctx = sound.ctx;
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;

    try {
      const dest = sound.master || ctx.destination;
      const t = ctx.currentTime;
      const sfxVol = Math.max(0, Math.min(1, sound.settings?.sfx ?? 0.85));
      if (sfxVol <= 0.001) return;
      const duckMul = anchorSpeaking ? 0.62 : 1.0;
      const vol = sfxVol * duckMul;

      // 1) Cinematic sub-bass impact boom (gives physical weight to every highlight!)
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(kind === 'climax' ? 84 : 72, t);
      sub.frequency.exponentialRampToValueAtTime(30, t + 0.46);
      subGain.gain.setValueAtTime(0.001, t);
      subGain.gain.linearRampToValueAtTime(0.24 * vol, t + 0.018);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      sub.connect(subGain).connect(dest);
      sub.onended = () => {
        try { sub.disconnect(); subGain.disconnect(); } catch { /* ignore */ }
      };
      sub.start(t);
      sub.stop(t + 0.56);

      if (kind === 'ace' || kind === 'comeback') {
        // 2a) Bright esports brass chord stab (D4 + A4 + D5)
        const freqs = kind === 'comeback' ? [293.66, 440, 587.33, 739.99] : [293.66, 440, 587.33];
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(2400, t);
        lpf.frequency.exponentialRampToValueAtTime(680, t + 0.62);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.001, t);
        cg.gain.linearRampToValueAtTime(0.095 * vol, t + 0.025);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);
        lpf.connect(cg).connect(dest);
        let remaining = freqs.length;
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, t);
          osc.connect(lpf);
          osc.onended = () => {
            try { osc.disconnect(); } catch { /* ignore */ }
            if (--remaining <= 0) {
              try { lpf.disconnect(); cg.disconnect(); } catch { /* ignore */ }
            }
          };
          osc.start(t);
          osc.stop(t + 0.72);
        }
        playCrowdSwell(Math.min(1, intensity + 0.15), 2.8);
      } else if (kind === 'climax') {
        // 2b) Urgent twin-pulse tactical brass horn
        for (let p = 0; p < 2; p++) {
          const pt = t + p * 0.18;
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(p === 0 ? 196 : 233.08, pt);
          og.gain.setValueAtTime(0.001, pt);
          og.gain.linearRampToValueAtTime(0.13 * vol, pt + 0.02);
          og.gain.exponentialRampToValueAtTime(0.0001, pt + 0.16);
          osc.connect(og).connect(dest);
          osc.onended = () => {
            try { osc.disconnect(); og.disconnect(); } catch { /* ignore */ }
          };
          osc.start(pt);
          osc.stop(pt + 0.18);
        }
        playCrowdSwell(Math.min(1, intensity + 0.2), 2.9);
      } else {
        // 2c) Crisp clash swell
        playCrowdSwell(intensity, 2.2);
      }
    } catch { /* ignore */ }
  }

  function renderSpotlight(dir, hideForRecap) {
    if (!spotEl) return;
    if (!active || !dir || hideForRecap) {
      if (!spotEl.hidden) { spotEl.hidden = true; lastSpotSig = ''; }
      return;
    }
    const en = isEn();
    const sp = dir.spotlight;
    const st = dir.storyline;
    const phase = dir.directorPhase || 'CALM';
    const hype = Math.max(0, Math.min(100, Math.round(Number(dir.hypeScore) || 0)));
    const title = sp ? (en ? sp.titleEn : sp.titleZh) : st ? (en ? st.titleEn : st.titleZh) : '';
    const sub = sp ? (en ? sp.subtitleEn : sp.subtitleZh) : st ? (en ? st.subtitleEn : st.subtitleZh) : '';
    if (!title) {
      if (!spotEl.hidden) { spotEl.hidden = true; lastSpotSig = ''; }
      return;
    }
    const fx = Number.isFinite(sp?.x) ? sp.x : (Number.isFinite(st?.x) ? st.x : null);
    const fy = Number.isFinite(sp?.y) ? sp.y : (Number.isFinite(st?.y) ? st.y : null);
    const hasPos = fx !== null && fy !== null;
    const phaseZh = phase === 'CLIMAX' ? '高潮' : phase === 'CLASH' ? '激战' : phase === 'TENSION' ? '悬念' : '焦点';
    const phaseEn = phase === 'CLIMAX' ? 'CLIMAX' : phase === 'CLASH' ? 'CLASH' : phase === 'TENSION' ? 'TENSION' : 'FOCUS';
    const sig = `${en}|${phase}|${Math.floor(hype / 3)}|${sp?.id || ''}|${title}|${sub}|${hasPos ? 1 : 0}`;
    if (sig === lastSpotSig) return;
    lastSpotSig = sig;

    spotEl.hidden = false;
    spotEl.className = `broadcast-spotlight is-${phase.toLowerCase()}${hasPos ? ' is-jump' : ''}`;
    spotEl.innerHTML = `<span class="bsp-hype">🔥 <b>${hype}%</b><i>${en ? phaseEn : phaseZh}</i></span>`
      + `<span class="bsp-body">`
      + `<b class="bsp-title">${esc(title)}${hasPos ? ' <span class="bsp-pin">⌖</span>' : ''}</b>`
      + (sub ? `<small class="bsp-sub">${esc(sub)}</small>` : '')
      + `</span>`
      + `<span class="bsp-meter" aria-hidden="true"><i style="width:${hype}%"></i></span>`;
    spotEl.onclick = hasPos ? () => onFocus?.(fx, fy) : null;
  }

  function renderVignette(dir, hideForRecap) {
    if (!vigEl) return;
    if (!active || !dir || hideForRecap) {
      if (!vigEl.hidden) { vigEl.hidden = true; lastVigTier = ''; }
      return;
    }
    const hype = Number(dir.hypeScore) || 0;
    const tier = hype >= 82 ? 'climax' : hype >= 62 ? 'clash' : 'off';
    if (tier === lastVigTier) return;
    lastVigTier = tier;
    if (tier === 'off') {
      vigEl.hidden = true;
      vigEl.className = '';
    } else {
      vigEl.hidden = false;
      vigEl.className = `is-${tier}`;
    }
  }

  function spawnDanmakuBullet(b) {
    if (!dmEl || !danmakuEnabled || !active || !b?.id || seenDanmaku.has(b.id)) return;
    markSeenDanmaku(b.id);
    if (dmEl.childElementCount > 18) return;
    const en = isEn();
    const text = en ? (b.textEn || b.textZh) : (b.textZh || b.textEn);
    if (!text) return;

    const lane = laneCursor % DANMAKU_LANES;
    laneCursor++;
    // Lanes positioned at 29%..46% viewport height so bullets glide cleanly beneath Win-Prob & Spotlight HUD!
    const topPct = 29 + lane * 4.5 + ((b.seq % 3) * 0.5);
    const durSec = b.style === 'vip' ? 9.5 : b.style === 'hype' ? 7.4 : 8.6;

    const el = document.createElement('div');
    el.className = `bdm-item is-${b.style || 'normal'}`;
    el.style.top = `${topPct.toFixed(1)}%`;
    el.style.animationDuration = `${durSec.toFixed(1)}s`;
    const displayUser = en ? (b.userEn || b.user) : b.user;
    if (b.style === 'vip' && displayUser) {
      el.innerHTML = `<span class="bdm-user">@${esc(displayUser)}</span>${esc(text)}`;
      playVipChime();
    } else {
      el.textContent = text;
    }
    el.addEventListener('animationend', () => el.remove(), { once: true });
    dmEl.appendChild(el);
    // Safety cleanup in case tab was backgrounded
    setTimeout(() => { if (el.parentNode) el.remove(); }, Math.round((durSec + 1.5) * 1000));
  }

  return {
    get active() { return active; },
    get danmakuEnabled() { return danmakuEnabled; },
    setActive(on) {
      active = !!on;
      if (!active) {
        lastSpotSig = '';
        lastVigTier = '';
        lastStingerSeq = 0;
        introTtlSec = 0;
        introMatchSig = '';
        tickerClock = 0;
        lastTickerSig = '';
        lastAudSnap = null;
        seenDanmaku.clear();
        getSound()?.resetBroadcastHype?.();
        onSpotlight3D?.(null);
        if (spotEl) spotEl.hidden = true;
        if (vigEl) vigEl.hidden = true;
        if (introEl) introEl.hidden = true;
        if (tickerEl) tickerEl.hidden = true;
        if (dmEl) { dmEl.hidden = true; dmEl.innerHTML = ''; }
      } else if (dmEl) {
        dmEl.hidden = !danmakuEnabled;
      }
    },
    syncInitial(aud) {
      // Seed stinger cursor from initial snapshot so late joiners skip stale historical stingers
      // while fresh matches (seq=0) still fire their very first live stinger (seq=1)!
      lastStingerSeq = Number(aud?.director?.stinger?.seq) || 0;
    },
    showMatchIntro({ matchId, map, seatMeta = [], series = null, season = null } = {}) {
      if (!active || !introEl || seatMeta.length < 2) return;
      const sig = `${matchId}|${seatMeta.map(s => s.agentName).join(':')}`;
      if (sig === introMatchSig) return;
      introMatchSig = sig;
      introTtlSec = 5.4;
      const en = isEn();
      const mapMeta = MAP_TYPES[map] || MAP_TYPES.standard;
      const mapLabel = en ? (MAP_EN_NAMES[map] || 'Battlefield') : (mapMeta?.name || map || '战区');
      const l = seatMeta[0];
      const r = seatMeta[1];
      const lCol = PAINTS[l?.color]?.color || '#4da3ff';
      const rCol = PAINTS[r?.color]?.color || '#ff5545';
      const docName = (d) => {
        const spec = d && SUB_FACTIONS[d];
        return spec ? (en ? (spec.nameEn || spec.enName || spec.id) : (spec.nameZh || spec.name || spec.id)) : '';
      };
      const lDoc = docName(l?.doctrine);
      const rDoc = docName(r?.doctrine);
      const riv = season?.rivalry || null;
      const fmtElo = (elo, rec, streak) => {
        if (!Number.isFinite(elo)) return '';
        const st = streak >= 2 ? (en ? ` · 🔥${streak}W` : ` · 🔥${streak}连胜`) : '';
        return `ELO ${Math.round(elo)}${rec ? ` · ${rec}` : ''}${st}`;
      };
      const lElo = riv ? fmtElo(riv.leftElo, riv.leftRecord, riv.leftStreak) : '';
      const rElo = riv ? fmtElo(riv.rightElo, riv.rightRecord, riv.rightStreak) : '';
      const h2hHtml = riv?.h2h?.total > 0
        ? `<div class="bvi-h2h">⚔ ${en ? `HEAD-TO-HEAD ${riv.h2h.leftWins}–${riv.h2h.rightWins}` : `赛季交锋 ${riv.h2h.leftWins}–${riv.h2h.rightWins}`}</div>`
        : '';
      const gameNo = Number(series?.gameNo) || 1;
      const w1 = Number(series?.winsByTeam?.[1] || 0);
      const w2 = Number(series?.winsByTeam?.[2] || 0);
      introEl.hidden = false;
      introEl.classList.remove('is-fading');
      introEl.innerHTML = `<div class="bvi-top">`
        + `<span class="bvi-badge">📺 ${en ? 'LIVE ESPORTS BROADCAST' : '红警电竞直播 · LIVE'}</span>`
        + `<span class="bvi-map">🗺 ${esc(mapLabel)}</span>`
        + `<span class="bvi-series">${en ? `GAME ${gameNo}` : `第 ${gameNo} 局`} · ${w1}–${w2}</span>`
        + `</div>`
        + `<div class="bvi-duel">`
        + `<div class="bvi-side is-left" style="--side-col:${lCol}"><b>${esc(l.agentName || l.side)}</b>${lDoc ? `<small>${esc(lDoc)}</small>` : ''}${lElo ? `<span class="bvi-elo">${esc(lElo)}</span>` : ''}</div>`
        + `<span class="bvi-vs">VS</span>`
        + `<div class="bvi-side is-right" style="--side-col:${rCol}"><b>${esc(r.agentName || r.side)}</b>${rDoc ? `<small>${esc(rDoc)}</small>` : ''}${rElo ? `<span class="bvi-elo">${esc(rElo)}</span>` : ''}</div>`
        + `</div>${h2hHtml}`;
    },
    tick(dt) {
      if (!active) return;
      tickerClock += dt;
      if (lastAudSnap) renderChannelTicker(lastAudSnap);
      if (introTtlSec <= 0 || !introEl) return;
      introTtlSec = Math.max(0, introTtlSec - dt);
      if (introTtlSec <= 0.7) introEl.classList.add('is-fading');
      if (introTtlSec <= 0) introEl.hidden = true;
    },
    setAnchorSpeaking(speaking) {
      anchorSpeaking = !!speaking;
      const ctx = getSound()?.ctx;
      if (crowdBus && ctx && crowdBusCtx === ctx) {
        try {
          const t = ctx.currentTime;
          const cur = crowdBus.gain.value;
          crowdBus.gain.cancelScheduledValues(t);
          crowdBus.gain.setValueAtTime(cur, t);
          crowdBus.gain.linearRampToValueAtTime(anchorSpeaking ? 0.42 : 1.0, t + 0.14);
        } catch { /* ignore */ }
      }
    },
    setDanmakuEnabled(on) {
      danmakuEnabled = !!on;
      if (dmEl) {
        dmEl.hidden = !(active && danmakuEnabled);
        if (!danmakuEnabled) dmEl.innerHTML = '';
      }
      return danmakuEnabled;
    },
    toggleDanmaku() {
      return this.setDanmakuEnabled(!danmakuEnabled);
    },
    update(aud) {
      if (!active || !aud) return;
      lastAudSnap = aud;
      const dir = aud.director;
      const hideForRecap = !!aud.showRecap;
      renderSpotlight(dir, hideForRecap);
      renderVignette(dir, hideForRecap);
      renderChannelTicker(aud);
      // Drive adaptive BGM energy + 3D in-world spotlight beacon!
      if (dir && !hideForRecap) {
        getSound()?.setBroadcastHype?.(dir.hypeScore || 0, dir.directorPhase || 'CALM');
        const sp = dir.spotlight;
        const st = dir.storyline;
        if (sp && (Number.isFinite(sp.x) || sp.unitId != null)) {
          onSpotlight3D?.({ x: sp.x, y: sp.y, unitId: sp.unitId ?? null, kind: sp.kind, phase: dir.directorPhase, side: sp.side });
        } else if (st && Number.isFinite(st.x) && Number.isFinite(st.y) && (dir.hypeScore || 0) >= 38) {
          onSpotlight3D?.({ x: st.x, y: st.y, unitId: null, kind: 'ace_spree', phase: dir.directorPhase, side: null });
        } else {
          onSpotlight3D?.(null);
        }
      } else {
        getSound()?.setBroadcastHype?.(0, 'CALM');
        onSpotlight3D?.(null);
      }
      if (dir?.stinger && dir.stinger.seq > lastStingerSeq) {
        lastStingerSeq = dir.stinger.seq;
        if (!hideForRecap) {
          playStinger(dir.stinger.kind, dir.stinger.intensity);
        }
      }
      if (Array.isArray(dir?.danmaku) && !hideForRecap) {
        const now = Date.now();
        for (const b of dir.danmaku) {
          if (b.createdAt && (now - b.createdAt) > 12000) {
            markSeenDanmaku(b.id);
            continue;
          }
          spawnDanmakuBullet(b);
        }
      }
    },
    refreshLanguage(aud) {
      lastSpotSig = '';
      lastTickerSig = '';
      if (aud) this.update(aud);
    },
    destroy() {
      this.setActive(false);
      if (crowdBus) { try { crowdBus.disconnect(); } catch { /* ignore */ } }
      crowdBus = null;
      crowdBusCtx = null;
      cachedNoiseCtx = null;
      cachedNoiseBuf = null;
    },
  };
}
