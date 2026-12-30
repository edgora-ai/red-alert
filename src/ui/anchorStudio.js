// L4 Broadcast Anchor Studio — Animated Esports Dual-Host Desk + Neural Voice WebAudio Player
// Plays server-synthesized Microsoft Neural TTS MP3 clips cleanly through WebAudio with automatic
// BGM/SFX ducking, real-time AnalyserNode waveform animation, seamless dual-host banter queueing,
// and automatic browser WebSpeech fallback. Zero Three.js imports (strictly conforms to ARCH-6).

import { escapeHtml as esc } from './html.js';
import { isEn } from '../i18n/i18n.js';

const MAX_PLAYED_IDS = 80;
const MAX_QUEUE = 2;
const STALE_MS = 12000;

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
  let voiceEnabled = true;
  let llmConnected = false;
  let currentEntry = null;
  let displayTtlSec = 0;
  let speaking = false;
  let speakingEntry = null;
  let currentSource = null;
  let currentGain = null;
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

  function stopPlayback() {
    if (currentSource) {
      try {
        currentSource.onended = null;
        if (currentGain && getSound()?.ctx) {
          const t = getSound().ctx.currentTime;
          currentGain.gain.cancelScheduledValues(t);
          currentGain.gain.setTargetAtTime(0, t, 0.03);
        }
        currentSource.stop(0.08);
      } catch { /* ignore */ }
      currentSource = null;
      currentGain = null;
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch { /* ignore */ }
    speaking = false;
    speakingEntry = null;
    onVoiceStateChange?.(false);
  }

  function pickBrowserVoice(lang) {
    if (typeof window === 'undefined' || !window.speechSynthesis?.getVoices) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const wantZh = lang !== 'en';
    const pref = wantZh
      ? [/yunjian|yunxi|xiaoxiao|xiaoyi/i, /tingting|sinji|meijia/i, /google.*普通话|zh[-_]cn/i, /^zh/i]
      : [/guy|jenny|aria|samantha|alex|daniel/i, /en[-_]us/i, /^en/i];
    for (const rx of pref) {
      const hit = voices.find(v => rx.test(v.name) || rx.test(v.lang));
      if (hit) return hit;
    }
    return null;
  }

  function speakViaWebSpeech(entry) {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      finishClip();
      return;
    }
    const en = isEn();
    const text = en ? (entry.textEn || entry.textZh) : (entry.textZh || entry.textEn);
    if (!text) { finishClip(); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ').trim());
      const lang = en && !/[\u4e00-\u9fff]/.test(text) ? 'en' : 'zh';
      u.lang = lang === 'en' ? 'en-US' : 'zh-CN';
      const voice = pickBrowserVoice(lang);
      if (voice) u.voice = voice;
      const hype = entry.mood === 'hype' || entry.mood === 'karma' || entry.mood === 'epic';
      u.rate = hype ? 1.18 : entry.speaker === 'cohost' ? 1.12 : 1.06;
      u.pitch = entry.speaker === 'cohost' ? 1.12 : hype ? 1.06 : 0.96;
      const s = getSound();
      u.volume = Math.min(1, (s?.settings?.sfx ?? 0.9) * 0.98);
      speaking = true;
      speakingEntry = entry;
      displayEntry(entry, Math.max(6.5, text.length * 0.24 + 2.5));
      onVoiceStateChange?.(true);
      s?.duckBuses?.(0.28, 0.55, Math.min(9, text.length * 0.22 + 0.5), 0.5);
      u.onend = () => finishClip();
      u.onerror = () => finishClip();
      window.speechSynthesis.speak(u);
    } catch {
      finishClip();
    }
  }

  function finishClip() {
    currentSource = null;
    currentGain = null;
    speaking = false;
    speakingEntry = null;
    onVoiceStateChange?.(false);
    render();
    pumpQueue();
  }

  async function playEntryAudio(entry) {
    const sound = getSound();
    if (!active || !voiceEnabled || !sound || sound.settings?.muted) return;
    if (!sound.ctx || sound.ctx.state !== 'running') {
      pendingUnlockEntry = entry;
      return;
    }

    speaking = true;
    speakingEntry = entry;
    onVoiceStateChange?.(true);
    displayEntry(entry, Math.max(7.5, ((entry.textZh || entry.textEn || '').length * 0.22) + 3.5));

    if (entry.clipUrl && typeof fetch === 'function' && typeof sound.ctx.decodeAudioData === 'function') {
      try {
        const origin = (baseUrl || getBaseUrl() || '').replace(/\/$/, '');
        const url = /^https?:\/\//i.test(entry.clipUrl) ? entry.clipUrl : `${origin}${entry.clipUrl}`;
        const res = await fetch(url);
        if (!active || !voiceEnabled || sound.settings?.muted) { finishClip(); return; }
        if (res.ok) {
          const arr = await res.arrayBuffer();
          if (!active || !voiceEnabled || !sound.ctx || sound.ctx.state !== 'running') { finishClip(); return; }
          const buf = await sound.ctx.decodeAudioData(arr);
          if (!active || !voiceEnabled || !sound.ctx) { finishClip(); return; }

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
          const vol = Math.min(1.18, Math.max(0.55, Math.sqrt(Math.max(0.1, sound.settings?.sfx ?? 0.9)) * 1.1));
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
          // Duck battle BGM & ambient SFX smoothly while Anchor speaks!
          sound.duckBuses?.(0.22, 0.48, Math.min(14, buf.duration + 0.12), 0.55);
          displayEntry(entry, Math.max(buf.duration + 1.4, 5.5));
          src.onended = () => {
            if (currentSource === src) finishClip();
          };
          src.start(0);
          return;
        }
      } catch {
        // Fall through to browser WebSpeech fallback
      }
    }
    speakViaWebSpeech(entry);
  }

  function pumpQueue() {
    if (!active || !voiceEnabled || speaking || !queue.length) return;
    const now = Date.now();
    while (queue.length) {
      const next = queue.shift();
      if (!next) continue;
      if ((next.priority || 2) < 4 && next.createdAt && (now - next.createdAt) > STALE_MS) continue;
      playEntryAudio(next);
      return;
    }
  }

  function displayEntry(entry, ttlSec = 8.5) {
    if (!entry) return;
    currentEntry = entry;
    displayTtlSec = Math.max(displayTtlSec, ttlSec);
    render();
  }

  function enqueueEntry(entry, { allowAudio = true } = {}) {
    if (!active || !entry?.id) return;
    if (!currentEntry || (entry.seq || 0) >= (currentEntry.seq || 0)) {
      const est = Math.max(6.5, ((entry.textZh || entry.textEn || '').length * 0.22) + 3.0);
      currentEntry = entry;
      displayTtlSec = est;
      render();
    }
    if (!allowAudio || !voiceEnabled) return;
    if (playedIds.has(entry.id)) return;
    // Wait for server neural TTS clip if it's still synthesizing (anchor_voice WS push arrives in ~0.8s!)
    if (!entry.clipReady && entry.clipUrl == null && entry.createdAt && (Date.now() - entry.createdAt) < 4500) {
      return;
    }
    markPlayed(entry.id);

    if (speaking) {
      const curPrio = speakingEntry?.priority || 2;
      const nextPrio = entry.priority || 2;
      if (nextPrio >= 4 || (nextPrio >= 3 && nextPrio > curPrio)) {
        stopPlayback();
        playEntryAudio(entry);
        return;
      }
      if (queue.length >= MAX_QUEUE) {
        // Evict lowest-priority queued item so fresh hype commentary wins
        queue.sort((a, b) => (b.priority || 2) - (a.priority || 2));
        queue.pop();
      }
      queue.push(entry);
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
    const sig = `${en}|${e.id}|${speaking ? 1 : 0}|${isAi ? 1 : 0}|${e.clipReady ? 1 : 0}|${voiceEnabled ? 1 : 0}`;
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
    const voicePill = !voiceEnabled
      ? `<span class="asc-voice-pill is-off">${en ? '🔇 Voice OFF' : '🔇 人声关'}</span>`
      : (e.engine === 'edge-tts' ? `<span class="asc-voice-pill">${en ? 'NEURAL' : '真人声线'}</span>` : '');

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
      + `${voicePill}`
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
      level = Math.min(1, Math.sqrt(sum / analyserBuf.length) * 4.2);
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
    get voiceEnabled() { return voiceEnabled; },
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
    setVoiceEnabled(on) {
      voiceEnabled = !!on;
      if (!voiceEnabled) {
        stopPlayback();
        queue.length = 0;
        pendingUnlockEntry = null;
      } else {
        pumpQueue();
      }
      render();
      return voiceEnabled;
    },
    toggleVoice() {
      return this.setVoiceEnabled(!voiceEnabled);
    },
    onAudioUnlocked() {
      if (!active || !voiceEnabled) return;
      if (pendingUnlockEntry && !speaking) {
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
      // Hide Anchor Desk while Post-Match Show Recap Card is open to keep center crystal clean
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
