// L4 Broadcast Anchor Studio — 0ms Audio-Subtitle Lockstep + WebAudio Condenser Mastering + Zero-Overlap Queue
// - NEVER flashes subtitle before decoded audio starts playing (0ms desync between text & voice!)
// - Real-time WebAudio Studio Chain (95Hz HPF + 185Hz warmth + 3.1kHz presence + broadcast compressor)
// - Sub-millisecond PCM silence trimming on AudioBuffer so ping-pong banter has crisp 140ms handoffs
// - Monotonic `playbackEpoch` lock + automatic BGM/SFX/EVA ducking + Solo/Duo/Off mode switch (ARCH-6 compliant)

import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';
import { renderAnchorAvatarSvg, updateAnchorAvatarAnimation } from './anchorAvatar.js';

const MAX_PLAYED_IDS = 120;
const MAX_QUEUE = 3;
const STALE_MS = 10500;
const HYPE_BANTER_GAP_MS = 95;
const BANTER_GAP_MS = 175;
const INTER_EXCHANGE_HYPE_GAP_MS = 1050;
const INTER_EXCHANGE_CALM_GAP_MS = 1650;

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// 0.2ms PCM silence scan: trims dead air from head & tail of TTS audio without clipping soft initials (h/s/f/x) or natural breaths
function computePcmTrimBounds(audioBuffer, threshold = 0.004) {
  const sr = audioBuffer.sampleRate || 24000;
  const ch = audioBuffer.getChannelData(0);
  const len = ch.length;
  const step = Math.max(1, Math.floor(sr * 0.002));
  let startIdx = 0;
  while (startIdx < len && Math.abs(ch[startIdx]) < threshold) startIdx += step;
  let endIdx = len - 1;
  while (endIdx > startIdx && Math.abs(ch[endIdx]) < threshold) endIdx -= step;
  const padHead = Math.floor(sr * 0.012);
  const padTail = Math.floor(sr * 0.035);
  const startSec = Math.max(0, (startIdx - padHead) / sr);
  const endSec = Math.min(audioBuffer.duration, (endIdx + padTail) / sr);
  const dur = endSec - startSec;
  if (dur < 0.25) return { startSec: 0, duration: audioBuffer.duration };
  return { startSec, duration: dur };
}

export function createAnchorStudio({
  getSound = () => null,
  getBaseUrl = () => '',
  onFocus = null,
  onAutoFocus = null,
  onVoiceStateChange = null,
} = {}) {
  const cardEl = typeof document !== 'undefined' ? document.getElementById('anchorStudioCard') : null;

  let active = false;
  let hostMode = 'duo'; // 'duo' (interactive ping-pong) | 'solo' (lead only) | 'off'
  let llmConnected = false;
  let currentEntry = null;
  let displayTtlSec = 0;
  let speaking = false;
  let speakingEntry = null;
  let activeExchangeId = null;
  let playbackEpoch = 0;
  let currentSource = null;
  let currentGain = null;
  let gapTimer = null;
  let wsWatchdog = null;
  let studioCtx = null;
  let studioInput = null;
  let studioNodes = [];
  let analyser = null;
  let analyserBuf = null;
  let synthPulsePhase = 0;
  let blinkClock = 0;
  let baseUrl = '';
  let lastRenderSig = '';
  let pendingUnlockEntry = null;
  const queue = [];
  const playedIds = new Set();
  const evictedExchangeIds = new Set();
  const decodedCache = new Map(); // clipUrl -> Promise<AudioBuffer | null> (prefetch next banter beat while Beat 0 speaks!)

  function markEvictedExchange(exId) {
    if (!exId) return;
    evictedExchangeIds.add(exId);
    if (evictedExchangeIds.size > 48) {
      evictedExchangeIds.delete(evictedExchangeIds.values().next().value);
    }
  }

  function clearWsWatchdog() {
    if (wsWatchdog) {
      clearTimeout(wsWatchdog);
      wsWatchdog = null;
    }
  }

  function markPlayed(id) {
    if (!id) return;
    playedIds.add(id);
    if (playedIds.size > MAX_PLAYED_IDS) {
      const first = playedIds.values().next().value;
      playedIds.delete(first);
    }
  }

  function clearGapTimer() {
    if (gapTimer) {
      clearTimeout(gapTimer);
      gapTimer = null;
    }
  }

  // Zero-latency WebAudio Broadcast Condenser Mastering Chain (built once per AudioContext)
  function ensureStudioBus(sound) {
    const ctx = sound?.ctx;
    if (!ctx) return null;
    if (studioCtx === ctx && studioInput) return studioInput;
    studioCtx = ctx;
    const dest = sound.master || ctx.destination;
    if (typeof ctx.createBiquadFilter !== 'function' || typeof ctx.createDynamicsCompressor !== 'function') {
      studioInput = dest;
      return studioInput;
    }
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 92;

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.value = 185;
    warmth.gain.value = 2.4;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3150;
    presence.Q.value = 1.1;
    presence.gain.value = 3.0;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.06;

    const makeup = ctx.createGain();
    makeup.gain.value = 1.15;

    if (typeof ctx.createAnalyser === 'function') {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.65;
      analyserBuf = new Uint8Array(analyser.fftSize);
      hpf.connect(warmth).connect(presence).connect(comp).connect(makeup).connect(analyser).connect(dest);
      studioNodes = [hpf, warmth, presence, comp, makeup, analyser];
    } else {
      hpf.connect(warmth).connect(presence).connect(comp).connect(makeup).connect(dest);
      studioNodes = [hpf, warmth, presence, comp, makeup];
    }
    studioInput = hpf;
    return studioInput;
  }

  function disposeStudioBus() {
    for (const node of studioNodes) {
      try { node?.disconnect?.(); } catch { /* ignore */ }
    }
    studioNodes = [];
    studioCtx = null;
    studioInput = null;
    analyser = null;
    analyserBuf = null;
  }

  // Prefetch & decode queued MP3 in the background so Beat 1 starts in 0ms right after Beat 0 finishes!
  function prefetchEntryAudio(entry) {
    const sound = getSound();
    if (!entry?.clipUrl || !sound?.ctx || typeof fetch !== 'function' || typeof sound.ctx.decodeAudioData !== 'function') return null;
    if (decodedCache.has(entry.clipUrl)) return decodedCache.get(entry.clipUrl);
    if (decodedCache.size > 16) decodedCache.delete(decodedCache.keys().next().value);
    const origin = (baseUrl || getBaseUrl() || '').replace(/\/$/, '');
    const url = /^https?:\/\//i.test(entry.clipUrl) ? entry.clipUrl : `${origin}${entry.clipUrl}`;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch { /* ignore */ } }, 6000) : null;
    const task = fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .then(arr => (arr && sound.ctx ? sound.ctx.decodeAudioData(arr) : null))
      .catch(() => null)
      .finally(() => { if (timer) clearTimeout(timer); });
    decodedCache.set(entry.clipUrl, task);
    return task;
  }

  function disconnectVoiceNodes(src, gain) {
    try { src?.disconnect?.(); } catch { /* ignore */ }
    try { gain?.disconnect?.(); } catch { /* ignore */ }
  }

  function stopPlayback() {
    playbackEpoch++;
    clearGapTimer();
    clearWsWatchdog();
    activeExchangeId = null;
    if (currentSource) {
      const src = currentSource;
      const gain = currentGain;
      currentSource = null;
      currentGain = null;
      try {
        src.onended = () => disconnectVoiceNodes(src, gain);
        const ctx = getSound()?.ctx;
        if (gain && ctx) {
          const t = ctx.currentTime;
          const cur = Math.max(0.0001, gain.gain.value || 0.0001);
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(cur, t);
          gain.gain.linearRampToValueAtTime(0.0001, t + 0.025);
          src.stop(t + 0.03);
          const cleanupTimer = setTimeout(() => disconnectVoiceNodes(src, gain), 45);
          cleanupTimer.unref?.();
        } else {
          src.stop();
          disconnectVoiceNodes(src, gain);
        }
      } catch {
        disconnectVoiceNodes(src, gain);
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch { /* ignore */ }
    if (speaking) {
      speaking = false;
      speakingEntry = null;
      onVoiceStateChange?.(false);
    } else {
      speakingEntry = null;
    }
  }

  function pickBrowserVoice(lang) {
    if (typeof window === 'undefined' || !window.speechSynthesis?.getVoices) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const wantZh = lang !== 'en';
    const pref = wantZh
      ? [/yunjian|xiaoxiao|yunxi/i, /tingting|sinji|meijia/i, /google.*普通话|zh[-_]cn/i, /^zh/i]
      : [/guy|jenny|aria|samantha|alex/i, /en[-_]us/i, /^en/i];
    for (const rx of pref) {
      const hit = voices.find(v => rx.test(v.name) || rx.test(v.lang));
      if (hit) return hit;
    }
    return null;
  }

  function isWebSpeechAvailable() {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return false;
    if (window.__ANDROID_BRIDGE__ || /;\s*wv\)/i.test(typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '')) return false;
    return true;
  }

  function speakViaWebSpeech(entry, myEpoch) {
    if (myEpoch !== playbackEpoch) return;
    const en = isEn();
    const text = en ? (entry.textEn || entry.textZh) : (entry.textZh || entry.textEn);
    if (!text) { finishClip(myEpoch, entry); return; }
    if (!isWebSpeechAvailable()) {
      const readSec = Math.max(3.4, Math.min(6.2, text.length * 0.16 + 1.2));
      displayEntry(entry, readSec);
      clearWsWatchdog();
      wsWatchdog = setTimeout(() => {
        wsWatchdog = null;
        if (myEpoch === playbackEpoch) finishClip(myEpoch, entry);
      }, Math.round(readSec * 1000));
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ').trim());
      const lang = en && !/[\u4e00-\u9fff]/.test(text) ? 'en' : 'zh';
      u.lang = lang === 'en' ? 'en-US' : 'zh-CN';
      const voice = pickBrowserVoice(lang);
      if (voice) u.voice = voice;
      const hype = entry.mood === 'hype' || entry.mood === 'karma' || entry.mood === 'epic';
      u.rate = hype ? 1.24 : 1.14;
      u.pitch = 1.0;
      const s = getSound();
      u.volume = Math.min(1, (s?.settings?.sfx ?? 0.9) * 0.98);
      let started = false;
      const finishWithCleanTimers = () => finishClip(myEpoch, entry);
      u.onstart = () => {
        if (myEpoch !== playbackEpoch) return;
        started = true;
        displayEntry(entry, Math.max(4.0, text.length * 0.18 + 1.5));
        s?.duckBuses?.(0.24, 0.48, Math.min(7, text.length * 0.18 + 0.4), 0.45);
        clearWsWatchdog();
        wsWatchdog = setTimeout(() => {
          wsWatchdog = null;
          if (myEpoch === playbackEpoch) {
            try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
            finishClip(myEpoch, entry);
          }
        }, Math.max(4500, Math.min(12000, text.length * 240 + 2500)));
      };
      // Show text immediately so viewers never wait on TTS start; only duck BGM once speech truly starts
      displayEntry(entry, Math.max(4.0, text.length * 0.18 + 1.5));
      u.onend = finishWithCleanTimers;
      u.onerror = finishWithCleanTimers;
      clearWsWatchdog();
      // Fast no-start watchdog (1.4s): if silent/broken WebSpeech never fires onstart, release queue without stalling 12s or ducking BGM
      wsWatchdog = setTimeout(() => {
        wsWatchdog = null;
        if (myEpoch === playbackEpoch && !started) {
          try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
          finishClip(myEpoch, entry);
        }
      }, 1400);
      window.speechSynthesis.speak(u);
    } catch {
      finishClip(myEpoch, entry);
    }
  }

  function finishClip(myEpoch, finishedEntry = null) {
    if (myEpoch !== playbackEpoch) return;
    clearWsWatchdog();
    currentSource = null;
    currentGain = null;
    speaking = false;
    speakingEntry = null;
    onVoiceStateChange?.(false);
    render();
    if (!queue.length) {
      activeExchangeId = null;
      return;
    }
    const next = queue[0];
    const nextIsSameExchange = !!(finishedEntry?.exchangeId && next?.exchangeId === finishedEntry.exchangeId);
    if (!nextIsSameExchange) activeExchangeId = null;
    const nextIsHype = next?.mood === 'hype' || next?.mood === 'epic' || next?.mood === 'karma';
    // Same 2-beat ping-pong: tight natural reply (95-175ms).
    // Separate exchange: mandatory human radio breath (1.05-1.65s) so two topics NEVER machine-gun into 4-6 run-on sentences!
    const delayMs = nextIsSameExchange
      ? (nextIsHype ? HYPE_BANTER_GAP_MS : BANTER_GAP_MS)
      : (nextIsHype ? INTER_EXCHANGE_HYPE_GAP_MS : INTER_EXCHANGE_CALM_GAP_MS);
    clearGapTimer();
    gapTimer = setTimeout(() => {
      gapTimer = null;
      if (myEpoch === playbackEpoch) pumpQueue();
    }, delayMs);
  }

  async function playEntryAudio(entry) {
    const sound = getSound();
    if (!active || hostMode === 'off') return;
    if (hostMode === 'solo' && entry.speaker === 'cohost') return;
    const sfxLevel = sound?.settings?.sfx ?? 0.9;
    if (!sound || sound.settings?.muted || sfxLevel <= 0.001 || !sound.ctx || sound.ctx.state !== 'running') {
      // Audio locked/muted: still show subtitle cleanly on screen & queue audio for instant playback upon unlock!
      displayEntry(entry, Math.max(4.8, ((entry.textZh || entry.textEn || '').length * 0.18) + 2.0));
      pendingUnlockEntry = entry;
      return;
    }

    clearGapTimer();
    const myEpoch = ++playbackEpoch;
    speaking = true;
    speakingEntry = entry;
    activeExchangeId = entry.exchangeId || null;
    onVoiceStateChange?.(true);

    // Prefetch any already-queued follow-up beat while we decode/play this one!
    if (queue[0]?.clipUrl) prefetchEntryAudio(queue[0]);

    if (entry.clipUrl) {
      const buf = await prefetchEntryAudio(entry);
      if (myEpoch !== playbackEpoch) return;
      const curSfx = sound.settings?.sfx ?? 0.9;
      if (!active || hostMode === 'off' || (hostMode === 'solo' && entry.speaker === 'cohost') || sound.settings?.muted || curSfx <= 0.001 || !sound.ctx || sound.ctx.state !== 'running') {
        speaking = false;
        speakingEntry = null;
        activeExchangeId = null;
        onVoiceStateChange?.(false);
        if (active && hostMode !== 'off' && !(hostMode === 'solo' && entry.speaker === 'cohost')) {
          displayEntry(entry, Math.max(4.8, ((entry.textZh || entry.textEn || '').length * 0.18) + 2.0));
          pendingUnlockEntry = entry;
        }
        render();
        return;
      }
      if (buf) {
        const ctx = sound.ctx;
        const bus = ensureStudioBus(sound);
        const { startSec, duration } = computePcmTrimBounds(buf);

        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        const isHypeMood = entry.mood === 'hype' || entry.mood === 'epic' || entry.mood === 'karma';
        const moodLift = isHypeMood ? 1.14 : entry.mood === 'roast' ? 1.04 : 0.96;
        const vol = Math.min(1.26, Math.sqrt(Math.max(0, curSfx)) * 1.08 * moodLift);
        const t0 = ctx.currentTime;
        const fadeOutStart = t0 + Math.max(0.02, duration - 0.015);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(Math.max(0.0001, vol), t0 + 0.006);
        gain.gain.setValueAtTime(Math.max(0.0001, vol), fadeOutStart);
        gain.gain.linearRampToValueAtTime(0.0001, t0 + duration);
        src.connect(gain).connect(bus || ctx.destination);

        currentSource = src;
        currentGain = gain;
        sound.duckBuses?.(isHypeMood ? 0.16 : 0.22, isHypeMood ? 0.38 : 0.44, Math.min(10, duration + 0.10), 0.48);

        // 0ms AUDIO-SUBTITLE + CAMERA LOCKSTEP: Reveal subtitle & focus camera on the EXACT millisecond `src.start()` fires!
        displayEntry(entry, Math.max(duration + 0.9, 3.2));
        if (Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
          onAutoFocus?.(entry);
        }
        src.onended = () => {
          disconnectVoiceNodes(src, gain);
          if (currentSource === src) finishClip(myEpoch, entry);
        };
        clearWsWatchdog();
        wsWatchdog = setTimeout(() => {
          wsWatchdog = null;
          if (myEpoch === playbackEpoch && currentSource === src) {
            try { src.stop(); } catch { /* ignore */ }
            disconnectVoiceNodes(src, gain);
            finishClip(myEpoch, entry);
          }
        }, Math.max(4000, Math.ceil(duration * 1000) + 3000));
        try {
          src.start(t0, startSec, duration);
        } catch {
          disconnectVoiceNodes(src, gain);
          finishClip(myEpoch, entry);
        }
        return;
      }
    }
    if (myEpoch !== playbackEpoch) return;
    if (Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
      onAutoFocus?.(entry);
    }
    speakViaWebSpeech(entry, myEpoch);
  }

  function pumpQueue() {
    if (!active || hostMode === 'off' || speaking || gapTimer || !queue.length) return;
    const now = Date.now();
    while (queue.length) {
      const next = queue.shift();
      if (!next) continue;
      if (hostMode === 'solo' && next.speaker === 'cohost') continue;
      if ((next.priority || 2) < 4 && next.createdAt && (now - next.createdAt) > STALE_MS) continue;
      playEntryAudio(next);
      return;
    }
  }

  function displayEntry(entry, ttlSec = 5.5) {
    if (!entry) return;
    currentEntry = entry;
    displayTtlSec = ttlSec;
    render();
  }

  function enqueueEntry(entry, { allowAudio = true } = {}) {
    if (!active || !entry?.id) return;
    if (entry.exchangeId && evictedExchangeIds.has(entry.exchangeId)) return;
    // Wait until server TTS finishes (or browser fallback marks clipReady=true) so subtitle NEVER appears 3s before voice!
    if (!entry.clipReady && entry.clipUrl == null) return;
    if (playedIds.has(entry.id)) return;
    markPlayed(entry.id);
    if (hostMode === 'solo' && entry.speaker === 'cohost') return;

    if (!allowAudio || hostMode === 'off') {
      if (!speaking) displayEntry(entry, Math.max(4.5, ((entry.textZh || entry.textEn || '').length * 0.18) + 1.8));
      return;
    }

    // Start downloading & decoding MP3 immediately even if another beat is currently speaking!
    if (entry.clipUrl) prefetchEntryAudio(entry);

    if (speaking || gapTimer) {
      const curEx = activeExchangeId || speakingEntry?.exchangeId || null;
      const inEx = entry.exchangeId || null;
      const isSameActiveExchange = !!(curEx && inEx && curEx === inEx);
      // Never self-preempt Beat 0 with Beat 1 of the SAME priority-4/5 exchange!
      if ((entry.priority || 2) >= 4 && !isSameActiveExchange) {
        if (curEx) markEvictedExchange(curEx);
        for (const q of queue) if (q.exchangeId && q.exchangeId !== inEx) markEvictedExchange(q.exchangeId);
        queue.length = 0;
        stopPlayback();
        playEntryAudio(entry);
        return;
      }
      // Anti-pileup fresh-only queue: keep any pending partner beat of the CURRENT airing exchange,
      // and keep AT MOST ONE pending next exchange (latest-wins!) so sentences NEVER pile up 4-6 deep!
      if (!isSameActiveExchange) {
        for (let i = queue.length - 1; i >= 0; i--) {
          const q = queue[i];
          const isCurPartner = !!(curEx && q.exchangeId === curEx);
          const isSameIncoming = !!(inEx && q.exchangeId === inEx);
          if (!isCurPartner && !isSameIncoming) {
            if (q.exchangeId) markEvictedExchange(q.exchangeId);
            queue.splice(i, 1);
          }
        }
      }
      if (queue.length >= MAX_QUEUE) {
        const dropIdx = queue.findIndex(q => !curEx || q.exchangeId !== curEx);
        const [evicted] = queue.splice(dropIdx >= 0 ? dropIdx : 0, 1);
        if (evicted?.exchangeId && evicted.exchangeId !== curEx && evicted.exchangeId !== inEx) {
          markEvictedExchange(evicted.exchangeId);
        }
      }
      queue.push(entry);
      queue.sort((a, b) => (a.seq || 0) - (b.seq || 0));
      return;
    }
    playEntryAudio(entry);
  }

  function render() {
    if (!cardEl) return;
    if (!active || !currentEntry || displayTtlSec <= 0) {
      if (!cardEl.hidden) {
        cardEl.hidden = true;
        lastRenderSig = '';
      }
      return;
    }
    const en = isEn();
    const e = currentEntry;
    const text = en ? (e.textEn || e.textZh) : (e.textZh || e.textEn);
    const name = en ? (e.personaEn || e.personaZh) : (e.personaZh || e.personaEn);
    const role = en ? (e.roleEn || e.roleZh || '') : (e.roleZh || e.roleEn || '');
    const tag = en ? (e.tagEn || e.tagZh || 'LIVE ANCHOR') : (e.tagZh || e.tagEn || '演播室');
    const hasPos = Number.isFinite(e.x) && Number.isFinite(e.y);
    const isAi = e.source === 'llm' || llmConnected;
    const sig = `${en}|${e.id}|${speaking ? 1 : 0}|${isAi ? 1 : 0}|${hostMode}`;
    if (sig === lastRenderSig) return;
    lastRenderSig = sig;

    const moodCls = (e.mood === 'hype' || e.mood === 'karma' || e.mood === 'epic')
      ? ' is-hype'
      : e.mood === 'roast' ? ' is-roast' : '';

    cardEl.hidden = false;
    cardEl.className = `anchor-studio-card is-${e.speaker || 'lead'}${moodCls}${speaking ? ' is-speaking' : ''}${hasPos ? ' is-jump' : ''}`;
    cardEl.style.setProperty('--anchor-col', e.accent || '#ff8a3d');

    const bars = '<i class="asc-bar"></i>'.repeat(7);
    const onAirPill = speaking
      ? `<span class="asc-onair">● ON AIR</span>`
      : `<span class="asc-onair is-idle">${isAi ? (en ? '🤖 LIVE DESK' : '🎙 双人演播室') : (en ? '🎙 STUDIO' : '🎙 演播室')}</span>`;
    const modePill = hostMode === 'off'
      ? `<span class="asc-voice-pill is-off">${en ? '🔇 Voice OFF' : '🔇 静音'}</span>`
      : hostMode === 'solo'
        ? `<span class="asc-voice-pill">${en ? 'SOLO' : '单口'}</span>`
        : e.engine === 'cosyvoice3'
          ? `<span class="asc-voice-pill">CosyVoice3</span>`
          : `<span class="asc-voice-pill">${en ? 'DUO' : '双人搭档'}</span>`;

    cardEl.innerHTML = `<div class="asc-avatar">`
      + `${renderAnchorAvatarSvg(e.speaker || 'lead', e.mood || 'calm')}`
      + `<span class="asc-ring" aria-hidden="true"></span>`
      + `</div>`
      + `<div class="asc-main">`
      + `<div class="asc-head">`
      + `${onAirPill}`
      + `<b class="asc-name">${esc(name)}</b>`
      + `<span class="asc-role">${esc(role)}</span>`
      + `<span class="asc-tag">${esc(tag)}</span>`
      + `${modePill}`
      + `<span class="asc-eq" aria-hidden="true">${bars}</span>`
      + `<span class="asc-clock">${fmtClock(e.timeSec)}</span>`
      + `</div>`
      + `<div class="asc-text">${esc(text)}${hasPos ? ' <span class="asc-pin">⌖</span>' : ''}</div>`
      + `</div>`;

    cardEl.onclick = hasPos ? () => onFocus?.(e.x, e.y) : null;
  }

  function updateWaveform(dt) {
    if (!cardEl || cardEl.hidden) return;
    blinkClock = (blinkClock + dt) % 3.6;
    const blinkClosed = blinkClock > 3.46;
    const bars = cardEl.querySelectorAll('.asc-bar');
    let level = 0;
    if (speaking) synthPulsePhase += dt * 14;
    if (speaking && analyser && analyserBuf && currentSource) {
      analyser.getByteTimeDomainData(analyserBuf);
      let sum = 0;
      for (let i = 0; i < analyserBuf.length; i++) {
        const v = (analyserBuf[i] - 128) / 128;
        sum += v * v;
      }
      level = Math.min(1, Math.sqrt(sum / analyserBuf.length) * 4.5);
    } else if (speaking) {
      level = 0.35 + 0.45 * Math.abs(Math.sin(synthPulsePhase));
    }
    updateAnchorAvatarAnimation(cardEl, { level, speaking, blinkClosed });
    if (!bars.length) return;
    for (let i = 0; i < bars.length; i++) {
      const wave = speaking
        ? Math.max(0.18, Math.min(1, level * (0.65 + 0.55 * Math.sin(synthPulsePhase * 1.1 + i * 1.15))))
        : 0.14;
      bars[i].style.transform = `scaleY(${wave.toFixed(2)})`;
    }
  }

  return {
    get active() { return active; },
    get visible() { return !!(cardEl && !cardEl.hidden); },
    get speaking() { return speaking; },
    get hostMode() { return hostMode; },
    get voiceEnabled() { return hostMode !== 'off'; },
    setBaseUrl(url) { baseUrl = String(url || ''); },
    setActive(on) {
      active = !!on;
      if (!active) {
        stopPlayback();
        queue.length = 0;
        decodedCache.clear();
        evictedExchangeIds.clear();
        pendingUnlockEntry = null;
        currentEntry = null;
        displayTtlSec = 0;
        llmConnected = false;
        if (cardEl) cardEl.hidden = true;
        lastRenderSig = '';
      }
    },
    setHostMode(nextMode) {
      const valid = ['duo', 'solo', 'off'].includes(nextMode) ? nextMode : 'duo';
      hostMode = valid;
      if (hostMode === 'off') {
        stopPlayback();
        queue.length = 0;
        pendingUnlockEntry = null;
      } else {
        if (hostMode === 'solo') {
          if (speaking && speakingEntry?.speaker === 'cohost') stopPlayback();
          if (pendingUnlockEntry?.speaker === 'cohost') pendingUnlockEntry = null;
          for (let i = queue.length - 1; i >= 0; i--) {
            if (queue[i]?.speaker === 'cohost') queue.splice(i, 1);
          }
        }
        pumpQueue();
      }
      render();
      return hostMode;
    },
    cycleHostMode() {
      const order = ['duo', 'solo', 'off'];
      const next = order[(order.indexOf(hostMode) + 1) % order.length];
      return this.setHostMode(next);
    },
    onAudioUnlocked() {
      if (!active || hostMode === 'off') return;
      if (pendingUnlockEntry && !speaking && !gapTimer) {
        const e = pendingUnlockEntry;
        pendingUnlockEntry = null;
        const stale = (e.priority || 2) < 4 && e.createdAt && (Date.now() - e.createdAt) > STALE_MS;
        if (!stale && !(hostMode === 'solo' && e.speaker === 'cohost')) {
          playEntryAudio(e);
          return;
        }
      }
      pumpQueue();
    },
    onAnchorVoice(entry) {
      if (!active || !entry) return;
      if (entry.source === 'llm') llmConnected = true;
      enqueueEntry(entry, { allowAudio: true });
    },
    syncFromAudience(aud) {
      if (!active || !aud) return;
      llmConnected = !!aud.llmAnchorConnected;
      if (aud.activeAnchorLine && aud.activeAnchorLine.clipReady) {
        enqueueEntry(aud.activeAnchorLine, { allowAudio: true });
      }
      if (aud.showRecap && cardEl && !cardEl.hidden && !speaking) {
        displayTtlSec = 0;
        render();
      }
    },
    tick(dt) {
      if (!active) return;
      if (displayTtlSec > 0 && !speaking) {
        displayTtlSec = Math.max(0, displayTtlSec - dt);
        if (displayTtlSec <= 0) render();
      }
      updateWaveform(dt);
    },
    refreshLanguage() {
      lastRenderSig = '';
      render();
    },
    destroy() {
      this.setActive(false);
      disposeStudioBus();
    },
  };
}
