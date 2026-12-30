// L4 Broadcast Anchor Studio — Animated Esports Desk + Zero-Overlap Neural Voice WebAudio Player
// Guarantees strict single-voice serialization via monotonic `playbackEpoch`, crisp 180ms handoff
// for atomic ping-pong banter (`exchangeId`), automatic BGM/SFX/EVA-voice ducking, broadcast
// soundboard reaction stingers, and Solo/Duo/Off host mode toggle. Zero Three.js imports (ARCH-6).

import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';

const MAX_PLAYED_IDS = 120;
const MAX_QUEUE = 4;
const STALE_MS = 14000;
const BANTER_GAP_MS = 175;
const NORMAL_GAP_MS = 280;

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function createAnchorStudio({
  getSound = () => null,
  getBaseUrl = () => '',
  onFocus = null,
  onVoiceStateChange = null,
} = {}) {
  const cardEl = typeof document !== 'undefined' ? document.getElementById('anchorStudioCard') : null;

  let active = false;
  let hostMode = 'duo'; // 'duo' (ping-pong banter) | 'solo' (lead caster only) | 'off'
  let llmConnected = false;
  let currentEntry = null;
  let displayTtlSec = 0;
  let speaking = false;
  let speakingEntry = null;
  let playbackEpoch = 0; // Monotonic token — GUARANTEES two async fetches NEVER overlap!
  let currentSource = null;
  let currentGain = null;
  let gapTimer = null;
  let analyser = null;
  let analyserBuf = null;
  let synthPulsePhase = 0;
  let baseUrl = '';
  let lastRenderSig = '';
  let pendingUnlockEntry = null;
  const queue = [];
  const playedIds = new Set();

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

  function stopPlayback() {
    playbackEpoch++;
    clearGapTimer();
    if (currentSource) {
      try {
        currentSource.onended = null;
        if (currentGain && getSound()?.ctx) {
          const t = getSound().ctx.currentTime;
          currentGain.gain.cancelScheduledValues(t);
          currentGain.gain.setTargetAtTime(0, t, 0.025);
        }
        currentSource.stop();
      } catch { /* ignore */ }
      currentSource = null;
      currentGain = null;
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

  // Subtle WebAudio broadcast studio soundboard cues (gives hype/karma/vip lines real TV show punch!)
  function playStudioStinger(mood) {
    const s = getSound();
    if (!s?.ctx || s.ctx.state !== 'running' || s.settings?.muted || (s.settings?.sfx ?? 0.9) < 0.08) return;
    try {
      if (mood === 'karma' || mood === 'roast') {
        // Cheeky comic descending sting (Instant Karma / Roast)
        s.tone?.({ freq: 620, slideTo: 240, dur: 0.16, type: 'triangle', gain: 0.13, vary: false });
        s.tone?.({ freq: 310, slideTo: 150, dur: 0.18, type: 'sine', gain: 0.11, delay: 0.08, vary: false });
      } else if (mood === 'hype' || mood === 'epic') {
        // Punchy broadcast swoosh + tight low sub hit
        s.whoosh?.(0.18, 420, 1850, 0.14);
        s.tone?.({ freq: 115, slideTo: 52, dur: 0.18, type: 'sine', gain: 0.16, vary: false });
      } else if (mood === 'vip') {
        // Warm returning-VIP broadcast sparkle
        s.tone?.({ freq: 880, dur: 0.09, type: 'sine', gain: 0.09, vary: false });
        s.tone?.({ freq: 1175, dur: 0.14, type: 'sine', gain: 0.09, delay: 0.07, vary: false });
      }
    } catch { /* ignore */ }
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

  function speakViaWebSpeech(entry, myEpoch) {
    if (myEpoch !== playbackEpoch) return;
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      finishClip(myEpoch, entry);
      return;
    }
    const en = isEn();
    const text = en ? (entry.textEn || entry.textZh) : (entry.textZh || entry.textEn);
    if (!text) { finishClip(myEpoch, entry); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ').trim());
      const lang = en && !/[\u4e00-\u9fff]/.test(text) ? 'en' : 'zh';
      u.lang = lang === 'en' ? 'en-US' : 'zh-CN';
      const voice = pickBrowserVoice(lang);
      if (voice) u.voice = voice;
      const hype = entry.mood === 'hype' || entry.mood === 'karma' || entry.mood === 'epic';
      u.rate = hype ? 1.18 : 1.08;
      u.pitch = 1.0;
      const s = getSound();
      u.volume = Math.min(1, (s?.settings?.sfx ?? 0.9) * 0.98);
      displayEntry(entry, Math.max(5.0, text.length * 0.22 + 2.0));
      s?.duckBuses?.(0.24, 0.48, Math.min(8, text.length * 0.2 + 0.4), 0.5);
      u.onend = () => finishClip(myEpoch, entry);
      u.onerror = () => finishClip(myEpoch, entry);
      window.speechSynthesis.speak(u);
    } catch {
      finishClip(myEpoch, entry);
    }
  }

  function finishClip(myEpoch, finishedEntry = null) {
    if (myEpoch !== playbackEpoch) return;
    currentSource = null;
    currentGain = null;
    speaking = false;
    speakingEntry = null;
    onVoiceStateChange?.(false);
    render();
    if (!queue.length) return;
    const nextIsSameExchange = !!(finishedEntry?.exchangeId && queue[0]?.exchangeId === finishedEntry.exchangeId);
    const delayMs = nextIsSameExchange ? BANTER_GAP_MS : NORMAL_GAP_MS;
    clearGapTimer();
    gapTimer = setTimeout(() => {
      gapTimer = null;
      if (myEpoch === playbackEpoch) pumpQueue();
    }, delayMs);
  }

  async function playEntryAudio(entry) {
    const sound = getSound();
    if (!active || hostMode === 'off' || !sound || sound.settings?.muted) return;
    if (!sound.ctx || sound.ctx.state !== 'running') {
      pendingUnlockEntry = entry;
      return;
    }

    clearGapTimer();
    const myEpoch = ++playbackEpoch;
    speaking = true;
    speakingEntry = entry;
    onVoiceStateChange?.(true);
    displayEntry(entry, Math.max(5.5, ((entry.textZh || entry.textEn || '').length * 0.22) + 2.6));

    // Only play stinger on Beat 0 (or standalone lines), never mid-exchange between 老铁 and 小艾!
    if (!entry.orderIndex) playStudioStinger(entry.mood);

    if (entry.clipUrl && typeof fetch === 'function' && typeof sound.ctx.decodeAudioData === 'function') {
      try {
        const origin = (baseUrl || getBaseUrl() || '').replace(/\/$/, '');
        const url = /^https?:\/\//i.test(entry.clipUrl) ? entry.clipUrl : `${origin}${entry.clipUrl}`;
        const res = await fetch(url);
        if (myEpoch !== playbackEpoch || !active || hostMode === 'off' || sound.settings?.muted) return;
        if (res.ok) {
          const arr = await res.arrayBuffer();
          if (myEpoch !== playbackEpoch || !active || hostMode === 'off' || !sound.ctx || sound.ctx.state !== 'running') return;
          const buf = await sound.ctx.decodeAudioData(arr);
          if (myEpoch !== playbackEpoch || !active || hostMode === 'off' || !sound.ctx) return;

          const ctx = sound.ctx;
          if (!analyser && typeof ctx.createAnalyser === 'function') {
            analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.68;
            analyserBuf = new Uint8Array(analyser.fftSize);
          }

          const src = ctx.createBufferSource();
          src.buffer = buf;
          const gain = ctx.createGain();
          const vol = Math.min(1.2, Math.max(0.6, Math.sqrt(Math.max(0.1, sound.settings?.sfx ?? 0.9)) * 1.12));
          gain.gain.value = vol;

          const dest = sound.master || ctx.destination;
          if (analyser) {
            src.connect(analyser);
            analyser.connect(gain);
          } else {
            src.connect(gain);
          }
          gain.connect(dest);

          currentSource = src;
          currentGain = gain;
          // Duck battle BGM & ambient SFX cleanly while Anchor speaks!
          sound.duckBuses?.(0.20, 0.44, Math.min(12, buf.duration + 0.14), 0.52);
          displayEntry(entry, Math.max(buf.duration + 1.2, 4.2));
          src.onended = () => {
            if (currentSource === src) finishClip(myEpoch, entry);
          };
          src.start(0);
          return;
        }
      } catch {
        if (myEpoch !== playbackEpoch) return;
      }
    }
    if (myEpoch !== playbackEpoch) return;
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

  function displayEntry(entry, ttlSec = 7.0) {
    if (!entry) return;
    currentEntry = entry;
    displayTtlSec = Math.max(displayTtlSec, ttlSec);
    render();
  }

  function enqueueEntry(entry, { allowAudio = true } = {}) {
    if (!active || !entry?.id) return;
    // In Solo Host mode, ignore cohost beats completely so the single star caster stays ultra-clean!
    if (hostMode === 'solo' && entry.speaker === 'cohost') return;

    // Only replace visible subtitle immediately when not actively mid-sentence on another line!
    if (!speaking && (!currentEntry || (entry.seq || 0) >= (currentEntry.seq || 0))) {
      const est = Math.max(5.5, ((entry.textZh || entry.textEn || '').length * 0.22) + 2.4);
      currentEntry = entry;
      displayTtlSec = est;
      render();
    }
    if (!allowAudio || hostMode === 'off') return;
    if (playedIds.has(entry.id)) return;
    // Wait for server neural TTS clip if it's still synthesizing (~1.5s)
    if (!entry.clipReady && entry.clipUrl == null && entry.createdAt && (Date.now() - entry.createdAt) < 5000) {
      return;
    }
    markPlayed(entry.id);

    if (speaking || gapTimer) {
      // ONLY Match-End Victory (priority 4) interrupts mid-sentence; all other banter strictly queues in order!
      if ((entry.priority || 2) >= 4) {
        queue.length = 0;
        stopPlayback();
        playEntryAudio(entry);
        return;
      }
      if (queue.length >= MAX_QUEUE) {
        // Drop oldest standalone queued item while preserving active exchange pairs
        const dropIdx = queue.findIndex(q => !q.exchangeId || q.exchangeId !== entry.exchangeId);
        queue.splice(dropIdx >= 0 ? dropIdx : 0, 1);
      }
      queue.push(entry);
      // Keep strict sequential order so Beat 0 always plays before Beat 1 even if Beat 1 synthesized 50ms faster!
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
    const tag = en ? (e.tagEn || e.tagZh || 'LIVE ANCHOR') : (e.tagZh || e.tagEn || 'AI主播');
    const hasPos = Number.isFinite(e.x) && Number.isFinite(e.y);
    const isAi = e.source === 'llm' || llmConnected;
    const sig = `${en}|${e.id}|${speaking ? 1 : 0}|${isAi ? 1 : 0}|${e.clipReady ? 1 : 0}|${hostMode}`;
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
      : `<span class="asc-onair is-idle">${isAi ? (en ? '🤖 LLM HOST' : '🤖 AI主播在线') : (en ? '🎙 STUDIO' : '🎙 演播室')}</span>`;
    const modePill = hostMode === 'off'
      ? `<span class="asc-voice-pill is-off">${en ? '🔇 Voice OFF' : '🔇 人声关'}</span>`
      : hostMode === 'solo'
        ? `<span class="asc-voice-pill">${en ? 'SOLO' : '单口模式'}</span>`
        : (e.engine === 'edge-tts' ? `<span class="asc-voice-pill">${en ? 'DUO NEURAL' : '双人接梗'}</span>` : '');

    cardEl.innerHTML = `<div class="asc-avatar">`
      + `<span class="asc-ico">${esc(e.icon || '🎙')}</span>`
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
    const bars = cardEl.querySelectorAll('.asc-bar');
    if (!bars.length) return;
    let level = 0;
    if (speaking && analyser && analyserBuf && currentSource) {
      analyser.getByteTimeDomainData(analyserBuf);
      let sum = 0;
      for (let i = 0; i < analyserBuf.length; i++) {
        const v = (analyserBuf[i] - 128) / 128;
        sum += v * v;
      }
      level = Math.min(1, Math.sqrt(sum / analyserBuf.length) * 4.4);
    } else if (speaking) {
      synthPulsePhase += dt * 16;
      level = 0.35 + 0.45 * Math.abs(Math.sin(synthPulsePhase));
    }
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
        playEntryAudio(e);
      } else {
        pumpQueue();
      }
    },
    onAnchorVoice(entry) {
      if (!active || !entry) return;
      if (entry.source === 'llm') llmConnected = true;
      enqueueEntry(entry, { allowAudio: true });
    },
    syncFromAudience(aud) {
      if (!active || !aud) return;
      llmConnected = !!aud.llmAnchorConnected;
      if (aud.activeAnchorLine) {
        enqueueEntry(aud.activeAnchorLine, { allowAudio: !!aud.activeAnchorLine.clipReady });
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
    },
  };
}
