// 专业音频引擎 v4（离线母带双语军用语音 + 商业级全生态/战斗/机械拟音引擎，零外部依赖）：
// - 商业级离线母带语音：30 条中文/英文双语军用配音（EVA 全息 AI / 步兵装甲空中光棱无线电 / 泰坦天启基洛夫重甲座舱），
//   经 WebAudio 独立 voiceBus 播放、无线电 PTT 静噪框包裹、自动音乐/环境闪避（ducking）与优先级防重叠调度
// - 场景与生态声景：四张地图专属风场/地貌底噪、立体声动态雨幕与雪暴、瀑布/河道距离随动水声、
//   闪电瞬裂与立体声滚雷、昼夜生态微音（晨林鸟鸣 / 夜虫低吟 / 火山地热低鸣）
// - 商业级战斗与机械拟音：全 23 种武器独立分层签名 + Lv3 王牌/科技进化音色强化 +
//   7 大兵种专属机械触感（步兵无线电/坦克柴油轰鸣/重坦双涡轮/泰坦机甲液压伺服/光棱晶格谐振/战机加力喷口）+
//   建筑开工蓝图焊弧、建筑回收液压折叠、分材质受击、五级分层爆炸与相机偏航真 3D 立体声像

import { VOICE_CLIPS } from './voiceCatalog.js';
import { SFX_CLIPS, PREWARM_SFX_IDS } from './sfxCatalog.js';
import { WEAPON_SOUND_KEYS, MUSIC_THEMES, BIOME_REVERB } from '../data/audioCatalog.js';
import { createRedAlertAudioRegistry } from '../data/audioEventRules.js';
import { createStorageAdapter } from '../platform/storage.js';
import {
  computeSpatialMix as computeCoreSpatialMix,
  createSpatialOutputNode,
  createAudioBusGraph,
} from '../engine/audioMixer.js';
import * as synth from './audioSynth.js';

export { WEAPON_SOUND_KEYS, MUSIC_THEMES };

const LS_KEY = 'mra-audio-v2';

const PREWARM_VOICE_IDS = [
  'building_ready', 'unit_ready', 'veh_ready', 'under_attack',
  'inf_sel', 'inf_move', 'tank_sel', 'tank_move', 'heavy_sel', 'titan_sel',
];

const VALID_FOLEY_KINDS = new Set([
  'foliageRustle', 'crystalChime', 'deerCall', 'birdFlutter', 'steamHiss',
  'metalClank', 'electricBuzz', 'waterSplash', 'crewCheer', 'crewAlert',
  'crewSalute', 'unitChatter', 'unitBounce',
]);

// V77 英雄连/最高指挥官风格 3D 空间+相机海拔动态混音纯函数（委托 L2 src/engine/audioMixer.js，注入红警地貌混响系数）
export function computeSpatialMix(x, y, cam, mapType = 'standard') {
  return computeCoreSpatialMix(x, y, cam, { biomeSend: BIOME_REVERB[mapType] ?? 0.48 });
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.last = {};
    this.storage = createStorageAdapter();
    this.settings = { sfx: 0.9, music: 0.45, muted: false };
    const saved = this.storage.getJson(LS_KEY, null);
    if (saved && typeof saved === 'object') Object.assign(this.settings, saved);
    this.heat = 0;        // 平滑后的战斗烈度 0~1（驱动配乐分层与生态退让）
    this.eventHeat = 0;
    this.step = 0;
    this.nextStepT = 0;
    this.bpm = 98;
    this.musicTheme = 'allied';
    this.musicPaused = false;
    this.tacticalSlow = false;
    this.sceneState = { mapType: 'standard', tod: 'day', weather: 'clear', waterProx: 0 };
    this.ambEventT = 2.4;
    this.ambience = null;
    this.voiceEnabled = true;
    this.anchorDucking = false;
    this.broadcastHypeFloor = 0;
    this.broadcastPhase = 'CALM';
    this.lang = 'zh';
    this.lastVoiceAt = -Infinity;
    this.voiceCache = new Map();
    this.voiceLoading = new Map();
    this.voiceLast = {};
    this.activeVoice = null;
    // V54 真实 CC0 实录音效母带采样池（零延迟缓存 + 无头环境平滑降级程序化分层）
    this.sfxCache = new Map();
    this.sfxLoading = new Map();
    this._activeSfx = 0;
    this._synthVoices = [];
    this.lastCam = null;
    this.eventRegistry = createRedAlertAudioRegistry();
  }

  setLang(lang) {
    this.lang = lang === 'en' ? 'en' : 'zh';
    if (this.ctx) this.prewarmVoices();
  }

  setMusicTheme(theme) {
    if (!Object.hasOwn(MUSIC_THEMES, theme) || this.musicTheme === theme) return;
    this.musicTheme = theme;
  }

  // V48+V61 0.25× 战术子弹时间听觉时间膨胀（音乐 880Hz + 战局音效 2400Hz 双低通潜航滤波 + 战斗采样 0.82× 降调延展，语音总线保持通透）
  setTacticalSlow(on, silent = false) {
    const next = !!on;
    const changed = this.tacticalSlow !== next;
    this.tacticalSlow = next;
    if (!this.ctx) return next;
    const t = this.ctx.currentTime;
    if (this.musicFilter?.frequency) {
      const targetFreq = next ? 880 : 22000;
      if (typeof this.musicFilter.frequency.setTargetAtTime === 'function') {
        this.musicFilter.frequency.setTargetAtTime(targetFreq, t, next ? 0.14 : 0.18);
      } else {
        this.musicFilter.frequency.value = targetFreq;
      }
    }
    if (this.sfxFilter?.frequency) {
      const targetSfxFreq = next ? 2400 : 22000;
      if (typeof this.sfxFilter.frequency.setTargetAtTime === 'function') {
        this.sfxFilter.frequency.setTargetAtTime(targetSfxFreq, t, next ? 0.12 : 0.16);
      } else {
        this.sfxFilter.frequency.value = targetSfxFreq;
      }
    }
    if (!silent && changed && !this.settings.muted && this.settings.sfx > 0.05) {
      if (next) {
        this.tone({ freq: 340, slideTo: 48, dur: 0.34, type: 'sine', gain: 0.32, vary: false });
        this.whoosh(0.32, 2400, 260, 0.26, this.sfxBus, 0.01);
        this.tone({ freq: 1180, slideTo: 320, dur: 0.18, type: 'triangle', gain: 0.08, delay: 0.02, vary: false });
        this.playVoice('slowmo_on');
      } else {
        this.tone({ freq: 68, slideTo: 440, dur: 0.22, type: 'triangle', gain: 0.22, vary: false });
        this.whoosh(0.22, 360, 2600, 0.20, this.sfxBus, 0.01);
      }
    }
    return next;
  }

  prewarmSfx() {
    if (!this.ctx || typeof fetch !== 'function' || typeof window === 'undefined') return;
    for (const id of PREWARM_SFX_IDS) {
      this.loadSfx(id).catch(() => {});
    }
  }

  async loadSfx(id) {
    if (!this.ctx || !SFX_CLIPS[id]) return null;
    if (this.sfxCache.has(id)) return this.sfxCache.get(id);
    if (this.sfxLoading.has(id)) return this.sfxLoading.get(id);
    if (typeof fetch !== 'function' || typeof this.ctx.decodeAudioData !== 'function') return null;

    const task = fetch(`./assets/sfx/${id}.mp3`)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .then(arr => (arr && this.ctx ? this.ctx.decodeAudioData(arr) : null))
      .then(buf => {
        if (buf) this.sfxCache.set(id, buf);
        this.sfxLoading.delete(id);
        return buf;
      })
      .catch(() => {
        this.sfxLoading.delete(id);
        return null;
      });
    this.sfxLoading.set(id, task);
    return task;
  }

  // V54 商业级实录采样播放器：自动 ±变调防机械重复 + 瞬态塑形包络 + 可选高低通 + 精准延迟调度
  playSample(id, { out = null, gain = 1, rate = 1, rateSpread = null, delay = 0, lp = null, hp = null, transientBoost = 0, priority = false } = {}) {
    const ctx = this.ctx;
    if (!ctx || (ctx.state && ctx.state !== 'running')) return false;
    const spec = SFX_CLIPS[id];
    if (!spec) return false;
    const buf = this.sfxCache.get(id);
    if (!buf) {
      this.loadSfx(id).catch(() => {});
      return false;
    }
    // Global polyphony cap (36 concurrent SFX voices) to prevent audio-thread underruns in 100+ unit battles;
    // exempt music drums (cat === 'music') so BGM rhythm never drops out in big clashes, and return false on drop!
    const isMusic = spec.cat === 'music' || out === this.musicBus;
    const isUrgent = priority || spec.cat === 'ui' || out === this.voiceBus || isMusic;
    this._activeSfx = this._activeSfx || 0;
    if (!isUrgent && this._activeSfx >= 36) return false;
    const targetOut = out || this.sfxBus;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (!isMusic) this._activeSfx++;
    const spread = rateSpread ?? spec.rateSpread ?? 0.05;
    const jitter = spread > 0 ? (1 + (Math.random() * 2 - 1) * spread) : 1;
    const slowScale = (this.tacticalSlow && spec.cat !== 'ui') ? 0.82 : 1.0;
    src.playbackRate.value = Math.max(0.45, Math.min(2.2, rate * jitter * slowScale));

    const g = ctx.createGain();
    const baseGain = Math.max(0.001, (spec.gain ?? 0.85) * gain);
    if (transientBoost > 0 && typeof g.gain.setValueAtTime === 'function') {
      g.gain.setValueAtTime(baseGain * (1 + transientBoost), t0);
      g.gain.exponentialRampToValueAtTime(baseGain, t0 + 0.018);
    } else {
      g.gain.value = baseGain;
    }

    let node = src;
    let hpFilter = null;
    let lpFilter = null;
    if (hp && ctx.createBiquadFilter) {
      hpFilter = ctx.createBiquadFilter();
      hpFilter.type = 'highpass'; hpFilter.frequency.value = hp;
      node.connect(hpFilter); node = hpFilter;
    }
    if (lp && ctx.createBiquadFilter) {
      lpFilter = ctx.createBiquadFilter();
      lpFilter.type = 'lowpass'; lpFilter.frequency.value = lp;
      node.connect(lpFilter); node = lpFilter;
    }
    targetOut?.retain?.();
    let ended = false;
    src.onended = () => {
      if (ended) return;
      ended = true;
      if (!isMusic) this._activeSfx = Math.max(0, (this._activeSfx || 1) - 1);
      try { src.disconnect?.(); } catch { /* ignore */ }
      try { hpFilter?.disconnect?.(); } catch { /* ignore */ }
      try { lpFilter?.disconnect?.(); } catch { /* ignore */ }
      try { g.disconnect?.(); } catch { /* ignore */ }
      targetOut?.release?.();
    };
    node.connect(g).connect(targetOut);
    src.start(t0);
    return true;
  }

  prewarmVoices() {
    if (!this.ctx || !this.voiceEnabled || typeof fetch !== 'function' || typeof window === 'undefined') return;
    for (const id of PREWARM_VOICE_IDS) {
      this.loadVoice(id, this.lang).catch(() => {});
    }
  }

  async loadVoice(id, lang = this.lang) {
    if (!this.ctx || !VOICE_CLIPS[id]) return null;
    const key = `${lang}:${id}`;
    if (this.voiceCache.has(key)) return this.voiceCache.get(key);
    if (this.voiceLoading.has(key)) return this.voiceLoading.get(key);
    if (typeof fetch !== 'function' || typeof this.ctx.decodeAudioData !== 'function') return null;

    const task = fetch(`./assets/vo/${lang}/${id}.mp3`)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .then(arr => (arr && this.ctx ? this.ctx.decodeAudioData(arr) : null))
      .then(buf => {
        if (buf) this.voiceCache.set(key, buf);
        this.voiceLoading.delete(key);
        return buf;
      })
      .catch(() => {
        this.voiceLoading.delete(key);
        return null;
      });
    this.voiceLoading.set(key, task);
    return task;
  }

  radioSquelch(open = true, delay = 0, outBus = null) {
    const dest = outBus || this.voiceBus;
    if (!this.ctx || !dest) return;
    // 军用无线电按键静噪（优先叠入真实步话机静噪实录，绝不刺耳）
    if (this.playSample('foley_radio', {
      out: dest,
      gain: open ? 0.24 : 0.16,
      rate: open ? 1.18 : 0.92,
      delay,
      lp: open ? 3600 : 2600,
    })) {
      return;
    }
    this.noise({
      dur: open ? 0.022 : 0.028,
      type: 'bandpass',
      freq: open ? 2650 : 1950,
      gain: open ? 0.085 : 0.065,
      delay,
      out: dest,
    });
    this.tone({
      freq: open ? 1580 : 940,
      slideTo: open ? 1980 : 620,
      dur: 0.022,
      type: 'sine',
      gain: open ? 0.04 : 0.032,
      delay,
      out: dest,
      vary: false,
    });
  }

  // V202: 彻底中止当前播报语音及其预约的尾段静噪节点，避免被打断或静音后半途爆出孤立静电声
  _stopActiveVoice(stopAt = null) {
    const av = this.activeVoice;
    if (!av) return;
    const when = stopAt != null ? Math.max(stopAt, av.startAt ?? stopAt) : (this.ctx?.currentTime ?? 0);
    try { av.src?.stop?.(when); } catch { /* 已自然结束 */ }
    try { av.src?.disconnect?.(); } catch { /* ignore */ }
    try { av.gain?.disconnect?.(); } catch { /* ignore */ }
    if (av.closeGain) {
      try {
        av.closeGain.gain.value = 0;
        av.closeGain.disconnect?.();
      } catch { /* ignore */ }
    }
    this.activeVoice = null;
  }

  playVoiceBuffer(buf, spec) {
    if (!this.ctx || !this.voiceBus || !buf) return false;
    const ctx = this.ctx;
    if (ctx.state && ctx.state !== 'running') return false;
    const t0 = ctx.currentTime + (spec.radio ? 0.024 : 0.006);
    if (this.activeVoice && this.activeVoice.endAt > ctx.currentTime) {
      if ((spec.priority || 1) < (this.activeVoice.priority || 1)) return false;
      this._stopActiveVoice(t0);
    }
    if (spec.radio) this.radioSquelch(true, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // P0-A: 兵种无线电应答加入轻微有机语速/音高微变，杜绝高频点选像同一盘磁带机械复读
    let pitchRate = 1;
    if (spec.category === 'unit' && src.playbackRate) {
      const rates = [1.0, 0.965, 1.035, 0.98];
      const idx = (this._unitVoiceStep = ((this._unitVoiceStep || 0) + 1) % rates.length);
      pitchRate = rates[idx];
      src.playbackRate.value = pitchRate;
    }
    const g = ctx.createGain();
    g.gain.value = spec.profile === 'heavy' ? 1.08 : spec.radio ? 0.96 : 1.0;
    let voiceEnded = false;
    src.onended = () => {
      if (voiceEnded) return;
      voiceEnded = true;
      try { src.disconnect?.(); } catch { /* ignore */ }
      try { g.disconnect?.(); } catch { /* ignore */ }
      if (this.activeVoice?.src === src) this.activeVoice = null;
    };
    src.connect(g).connect(this.voiceBus);
    src.start(t0);
    const rawDur = Number.isFinite(buf.duration) ? buf.duration : (buf.length / Math.max(1, buf.sampleRate || ctx.sampleRate));
    const dur = Math.max(0.35, rawDur / Math.max(0.85, pitchRate));
    let closeGain = null;
    if (spec.radio) {
      closeGain = ctx.createGain();
      closeGain.gain.value = 1;
      let closeRefs = 1;
      let closeDisposed = false;
      const disposeCloseGain = () => {
        if (closeDisposed) return;
        closeDisposed = true;
        try { closeGain.disconnect?.(); } catch { /* ignore */ }
      };
      closeGain.retain = () => { closeRefs++; };
      closeGain.release = () => { if (--closeRefs <= 0) disposeCloseGain(); };
      closeGain.connect(this.voiceBus);
      this.radioSquelch(false, dur + 0.024, closeGain);
      closeGain.release();
    }
    this.duckBuses(0.56, 0.78, Math.min(2.6, dur + 0.06), 0.45);
    this.activeVoice = { src, gain: g, closeGain, priority: spec.priority || 1, startAt: t0, endAt: t0 + dur };
    return true;
  }

  _cancelAndHold(param, t) {
    if (!param) return;
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(t);
    } else {
      param.cancelScheduledValues(t);
      if (typeof param.setValueAtTime === 'function') param.setValueAtTime(param.value, t);
    }
  }

  releaseDuck(recoverSec = 0.28) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._duckHoldUntil = t;
    this._duckUntil = t + recoverSec;
    if (!this.musicPaused && this.musicBus?.gain) {
      this._cancelAndHold(this.musicBus.gain, t);
      this.musicBus.gain.setTargetAtTime(this.musicBase ?? 0.2, t, recoverSec);
    }
    if (this.ambienceBus?.gain) {
      this._cancelAndHold(this.ambienceBus.gain, t);
      this.ambienceBus.gain.setTargetAtTime(this.ambienceBase ?? 0.5, t, recoverSec);
    }
  }

  setAnchorDucking(active) {
    const next = !!active;
    const changed = this.anchorDucking !== next;
    this.anchorDucking = next;
    if (next) this._stopActiveVoice();
    if (this.ctx && this.sfxBus?.gain) {
      const t = this.ctx.currentTime;
      const base = this.sfxBase ?? (this.settings.sfx * this.settings.sfx);
      this._cancelAndHold(this.sfxBus.gain, t);
      this.sfxBus.gain.setTargetAtTime(next ? base * 0.58 : base, t, next ? 0.05 : 0.14);
    }
    if (changed && !next) this.releaseDuck(0.28);
  }

  // Adaptive BGM intensity driven by live Broadcast Director hype phase (CALM -> TENSION -> CLASH -> CLIMAX)
  setBroadcastHype(hypeScore = 0, phase = 'CALM') {
    const h = Math.max(0, Math.min(1, Number(hypeScore) / 100));
    this.broadcastPhase = phase || 'CALM';
    this.broadcastHypeFloor = phase === 'CLIMAX'
      ? Math.max(0.88, h)
      : phase === 'CLASH'
        ? Math.max(0.64, h * 0.85)
        : phase === 'TENSION'
          ? Math.max(0.32, h * 0.55)
          : 0;
    if (this.musicFilter?.frequency && !this.tacticalSlow && this.ctx) {
      const targetFreq = phase === 'CLIMAX' ? 6200 : phase === 'CLASH' ? 4600 : phase === 'TENSION' ? 3200 : 2400;
      if (this._lastBroadcastFilterFreq !== targetFreq) {
        this._lastBroadcastFilterFreq = targetFreq;
        if (typeof this.musicFilter.frequency.setTargetAtTime === 'function') {
          this.musicFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.35);
        } else {
          this.musicFilter.frequency.value = targetFreq;
        }
      }
    }
  }

  resetBroadcastHype() {
    this.broadcastPhase = 'CALM';
    this.broadcastHypeFloor = 0;
    this._lastBroadcastFilterFreq = null;
    if (this.musicFilter?.frequency && !this.tacticalSlow && this.ctx) {
      if (typeof this.musicFilter.frequency.setTargetAtTime === 'function') {
        this.musicFilter.frequency.setTargetAtTime(22000, this.ctx.currentTime, 0.25);
      } else {
        this.musicFilter.frequency.value = 22000;
      }
    }
  }

  playVoice(id, { urgent = false, fallbackText = null } = {}) {
    if (!this.voiceEnabled || this.settings.muted || this.settings.sfx <= 0.05) return false;
    const spec = VOICE_CLIPS[id];
    // Never allow routine EVA/unit voices to talk over our live human Esports Anchor!
    if (this.anchorDucking && (!urgent || (spec?.priority || 1) < 3)) return false;
    if (!spec) {
      if (fallbackText) this.speak(fallbackText, { urgent });
      return false;
    }
    const now = performance.now();
    const cat = spec.category || 'eva';
    const catGap = cat === 'unit' ? 1650 : urgent ? 850 : 1200;
    if (!urgent && now - (this.voiceLast[cat] ?? -Infinity) < catGap) return false;
    if (now - (this.voiceLast[`clip:${id}`] ?? -Infinity) < (spec.cooldown || 1600)) return false;
    if (this.activeVoice && this.ctx && this.activeVoice.endAt > this.ctx.currentTime && (spec.priority || 1) < (this.activeVoice.priority || 1)) {
      return false;
    }
    const lang = this.lang;
    const stampCooldown = ts => {
      this.voiceLast[cat] = ts;
      this.voiceLast[`clip:${id}`] = ts;
      this.lastVoiceAt = ts;
    };
    const cached = this.voiceCache.get(`${lang}:${id}`);
    if (cached && this.ctx) {
      const played = this.playVoiceBuffer(cached, spec);
      if (played) stampCooldown(now);
      return played;
    }
    if (this.ctx && typeof fetch === 'function' && typeof this.ctx.decodeAudioData === 'function') {
      const requestedAt = now;
      this.loadVoice(id, lang).then(buf => {
        if (!buf || !this.voiceEnabled || this.settings.muted) return;
        if (this.anchorDucking && (!urgent || (spec?.priority || 1) < 3)) return;
        const doneAt = performance.now();
        if (doneAt - requestedAt > 850) return; // 避免延迟过长产生滞后播报，且绝不消耗冷却
        if (!urgent && doneAt - (this.voiceLast[cat] ?? -Infinity) < catGap) return;
        if (doneAt - (this.voiceLast[`clip:${id}`] ?? -Infinity) < (spec.cooldown || 1600)) return;
        if (this.playVoiceBuffer(buf, spec)) stampCooldown(doneAt);
      }).catch(() => {});
      return true;
    }
    if (fallbackText || spec[lang]) {
      this.speak(fallbackText || spec[lang], { urgent });
      this.voiceLast[cat] = now;
      this.voiceLast[`clip:${id}`] = now;
    }
    return false;
  }

  speak(text, { urgent = false, rate = 1.08, pitch = 0.96 } = {}) {
    if (!this.voiceEnabled || this.settings.muted || this.settings.sfx <= 0.05) return;
    if (!text || typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    if (window.__ANDROID_BRIDGE__ || /;\s*wv\)/i.test(typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '')) return;
    const now = performance.now();
    if (!urgent && now - this.lastVoiceAt < 3400) return;
    if (urgent && now - this.lastVoiceAt < 1400) return;
    this.lastVoiceAt = now;
    try {
      if (urgent) window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/[★✦⚠🔥☢⚡·]/g, ' ').trim());
      u.lang = this.lang === 'en' ? 'en-US' : 'zh-CN';
      u.rate = rate;
      u.pitch = pitch;
      u.volume = Math.min(1, this.settings.sfx * 0.85);
      window.speechSynthesis.speak(u);
    } catch { /* 无语音引擎环境静默忽略 */ }
  }

  unlock(customCtx = null) {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        this._suspendTarget = false;
        this._resumeInFlight = false;
        this.ctx.resume?.().catch?.(() => {});
      }
      return;
    }
    const AC = customCtx ? null : (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
    if (!customCtx && !AC) return;
    const ctx = this.ctx = customCtx || new AC();
    ctx.addEventListener?.('statechange', () => {
      if (ctx.state === 'running') this._resumeInFlight = false;
    });

    // 委托 L2 src/engine/audioMixer.js 构建商业级 4 总线母带链与立体声卷积混响
    this.mixer = createAudioBusGraph(ctx, { tacticalSlow: this.tacticalSlow, slowMusicFreq: 880, bpm: this.bpm, irSeconds: 2.0 });
    Object.assign(this, {
      master: this.mixer.master,
      comp: this.mixer.comp,
      sfxBus: this.mixer.sfxBus,
      warmth: this.mixer.warmth,
      sfxFilter: this.mixer.sfxFilter,
      ambienceBus: this.mixer.ambienceBus,
      musicBus: this.mixer.musicBus,
      musicFilter: this.mixer.musicFilter,
      voiceBus: this.mixer.voiceBus,
      verb: this.mixer.verb,
      verbIn: this.mixer.verbIn,
      verbTone: this.mixer.verbTone,
      noiseBuf: this.mixer.noiseBuf,
      pinkBuf: this.mixer.pinkBuf,
      delay: this.mixer.delay,
      delayFb: this.mixer.delayFb,
    });

    this.startAmbience();
    this.applyVolumes();
    this.prewarmSfx();
    this.prewarmVoices();
    this.nextStepT = ctx.currentTime + 0.1;
  }

  applyVolumes() {
    // V202: 即使 AudioContext 尚未解锁（静音启动），也先持久化音量/静音设置并立即中止降级 TTS 与活动语音
    this.storage.setJson(LS_KEY, this.settings);
    if (this.settings.muted) {
      try { if (typeof window !== 'undefined') window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
      this._stopActiveVoice();
    }
    if (!this.ctx) return;
    this.master.gain.value = this.settings.muted ? 0 : (this._externalDuck ? 0.25 : 1);
    this.sfxBase = this.settings.sfx * this.settings.sfx;
    this.sfxBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.sfxBus.gain.value = this.anchorDucking ? this.sfxBase * 0.58 : this.sfxBase;
    if (this.voiceBus) {
      this.voiceBus.gain.value = this.voiceEnabled ? Math.min(1.12, Math.sqrt(Math.max(0, this.settings.sfx)) * 0.95) : 0;
    }
    this.ambienceBase = Math.max(this.settings.sfx * 0.72, this.settings.music * 0.55);
    this.ambienceBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.ambienceBus.gain.value = this.ambienceBase;
    this.musicBase = this.settings.music * this.settings.music * 0.9;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.value = this.musicPaused ? 0 : this.musicBase;
  }

  setSetting(k, v) {
    this.settings[k] = v;
    this.applyVolumes();
  }

  duckBuses(musicMul, ambMul, holdSec, recoverSec) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // V202: 合并重叠闪避包络（保留最深压低倍率与最长保持期），防止短促爆炸提早打断长语音闪避
    const active = t < (this._duckHoldUntil || 0);
    const effMusicMul = active ? Math.min(musicMul, this._duckMusicMul ?? 1) : musicMul;
    const effAmbMul = active ? Math.min(ambMul, this._duckAmbMul ?? 1) : ambMul;
    const effHoldUntil = Math.max(t + holdSec, active ? (this._duckHoldUntil || 0) : 0);
    const effRecover = active ? Math.max(recoverSec, this._duckRecoverSec || 0.35) : recoverSec;
    this._duckMusicMul = effMusicMul;
    this._duckAmbMul = effAmbMul;
    this._duckHoldUntil = effHoldUntil;
    this._duckRecoverSec = effRecover;
    if (!this.musicPaused) {
      this._cancelAndHold(this.musicBus.gain, t);
      this.musicBus.gain.setTargetAtTime(this.musicBase * effMusicMul, t, 0.02);
      this.musicBus.gain.setTargetAtTime(this.musicBase, effHoldUntil, effRecover);
    }
    this._cancelAndHold(this.ambienceBus.gain, t);
    this.ambienceBus.gain.setTargetAtTime((this.ambienceBase ?? 0.5) * effAmbMul, t, 0.03);
    this.ambienceBus.gain.setTargetAtTime(this.ambienceBase ?? 0.5, effHoldUntil, effRecover * 0.8);
    this._duckUntil = Math.max(this._duckUntil || 0, effHoldUntil + effRecover * 0.8);
  }

  setExternalDuck(on) {
    this._externalDuck = !!on;
    if (!this.ctx || !this.master) return;
    const target = this.settings.muted ? 0 : (this._externalDuck ? 0.25 : 1);
    this.master.gain.setTargetAtTime?.(target, this.ctx.currentTime, 0.04);
    if (!this.master.gain.setTargetAtTime) this.master.gain.value = target;
  }

  setSuspended(paused) {
    const want = !!paused;
    if (want) {
      this._stopActiveVoice?.();
      try { typeof speechSynthesis !== 'undefined' && speechSynthesis.cancel?.(); } catch { /* noop */ }
    }
    if (!this.ctx) return;
    if (this._suspendTarget === want && ((want && this.ctx.state === 'suspended') || (!want && this.ctx.state === 'running'))) return;
    this._suspendTarget = want;
    if (want && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
      this._resumeInFlight = false;
      this._lastResumeTryMs = 0;
      this.ctx.suspend().catch?.(() => {});
    } else if (!want && this.ctx.state !== 'running' && this.ctx.state !== 'closed' && typeof this.ctx.resume === 'function') {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this._resumeInFlight || (this._lastResumeTryMs && (now - this._lastResumeTryMs) < 400)) return;
      this._resumeInFlight = true;
      this._lastResumeTryMs = now;
      Promise.resolve(this.ctx.resume()).finally(() => {
        this._resumeInFlight = false;
        if (this._suspendTarget && this.ctx?.state === 'running' && typeof this.ctx.suspend === 'function') {
          this.ctx.suspend().catch?.(() => {});
        }
      }).catch?.(() => {});
    }
  }

  // ---------- 真 3D 空间化（委托 L2 audioMixer.createSpatialOutput / createSpatialOutputNode） ----------
  spatial(x, y, cam) {
    if (!this.ctx) return null;
    const biomeSend = BIOME_REVERB[this.sceneState.mapType] ?? 0.48;
    if (this.mixer) return this.mixer.createSpatialOutput(x, y, cam, { biomeSend });
    return createSpatialOutputNode(this.ctx, this.sfxBus, this.verbIn, x, y, cam, { biomeSend });
  }

  drain(events, cam = null) {
    if (!this.ctx || (this.ctx.state && this.ctx.state !== 'running')) return;
    if (cam) this.lastCam = cam;
    const now = performance.now();
    const gapTable = {
      shot: null, boom: 105, hitMat: 210, shieldHit: 160, deposit: 1100,
      move: 180, select: 110, ready: 420, error: 280, underAttack: 1800,
      promote: 360, superLaunch: 1200, superHit: 900, siren: 650,
      killConfirm: 1100, lowPower: 2500, railbeam: 260, juggernaut: 280,
      swarm: 260, podLand: 180, eva: 450, bossAlert: 1400, dramaBanner: 450,
      objective: 450, thunder: 650, combo: 280, surgeReady: 800, surge: 800, choiceReady: 600,
      sell: 260, buildStart: 160, repair: 220,
      powerToggle: 160, prodHold: 120, holdFire: 140, unloadAt: 180,
      weatherShift: 1200, cameraFocus: 800, hijack: 340, scrapUpgrade: 240, aceBounty: 280,
      fuelBlast: 160, mineBlast: 160, flankCrit: 260, crush: 240, overcharge: 520,
      weld: 520, weldPatch: 180, bossTelegraph: 800, shatterCrit: 260, suppressed: 550,
    };
    const localCullTypes = new Set([
      'shot', 'hitMat', 'shieldHit', 'weld', 'deposit', 'crush',
      'flankCrit', 'armorShatter', 'shatterCrit', 'harvDistress', 'place', 'repair',
    ]);
    const cullRadius = cam ? (30 + (Number.isFinite(cam.dist) ? cam.dist : 22) * 0.45) : Infinity;
    for (const e of events) {
      if (e.type === 'shot') this.eventHeat = Math.min(1.25, this.eventHeat + 0.02);
      if (e.type === 'boom') this.eventHeat = Math.min(1.25, this.eventHeat + (e.big ? 0.16 : 0.08));
      if (e.type === 'underAttack') this.eventHeat = Math.min(1.25, this.eventHeat + 0.2);
      if (e.type === 'superHit') this.eventHeat = Math.min(1.25, this.eventHeat + 0.55);
      if (e.type === 'bossAlert') this.eventHeat = Math.min(1.25, this.eventHeat + 0.42);
      if (e.type === 'railbeam' || e.type === 'juggernaut' || e.type === 'swarm') this.eventHeat = Math.min(1.25, this.eventHeat + 0.25);
      if (e.type === 'siren') this.eventHeat = Math.min(1.25, this.eventHeat + 0.15);

      // 彻底过滤屏幕外远端四方混战的琐碎金属受击/机枪/焊修/采矿碎响（杜绝镜头外一直“卡卡卡”干扰听感）
      if (cam && localCullTypes.has(e.type) && Number.isFinite(e.x) && Number.isFinite(e.y)) {
        if (Math.hypot(e.x - cam.x, e.y - cam.y) > cullRadius) continue;
      }

      let gap = gapTable[e.type] ?? 75;
      let key = e.type;
      if (e.type === 'shot') {
        const wId = e.w || '';
        // P0-A: 武器开火按声学层级分桶限频（重炮/主战炮/能量束/导弹/轻武器各占独立桶），彻底修复 30v30 机枪饿死重炮/电磁炮的听感 Bug
        let bucket = 'light';
        if (['titanW', 'apocW', 'railW', 'kirovW', 'cruise', 'mlrsW', 'plasmaW', 'artillery'].includes(wId)) bucket = 'heavy';
        else if (['cannon', 'hcannon', 'flak'].includes(wId)) bucket = 'cannon';
        else if (['prismW', 'prismTowerW', 'beam', 'mirageW', 'teslaW', 'laserW', 'auroraW', 'falconW'].includes(wId)) bucket = 'energy';
        else if (['rpg', 'aamissile', 'reaperW', 'droneW', 'samW', 'gunshipW'].includes(wId)) bucket = 'missile';
        key = `shot:${bucket}`;
        gap = bucket === 'heavy' ? 85 : bucket === 'cannon' ? 95 : bucket === 'energy' ? 105 : bucket === 'missile' ? 115 : 145;
      } else if (e.type === 'hitMat') {
        // 分材质受击按材质分桶限频，同时拉长单桶冷却至 240-320ms 杜绝团战每秒叠加十余次刺耳“卡卡”金属声
        key = `hitMat:${(e.mult ?? 1) <= 0.5 && e.armor === 'heavy' ? 'ric' : e.armor === 'building' ? 'bld' : e.comp ? 'comp' : 'crit'}`;
        gap = key === 'hitMat:ric' ? 320 : 240;
      } else if (e.type === 'weld' && e.patch) {
        key = 'weldPatch';
        gap = gapTable.weldPatch;
      }
      if (now - (this.last[key] ?? -Infinity) < gap) continue;
      this.last[key] = now;
      this.play(e, cam);
    }
  }

  // ---------- 实时场景声景同步（生态地貌 + 昼夜 + 天气 + 瀑布/河道空间距离） ----------
  updateScene(sceneCtx, dt = 0.016) {
    if (!this.ctx || !sceneCtx) return;
    const mapType = sceneCtx.mapType || this.sceneState.mapType || 'standard';
    const tod = sceneCtx.tod || this.sceneState.tod || 'day';
    const weather = sceneCtx.weather || this.sceneState.weather || 'clear';
    const cam = sceneCtx.cam;
    if (cam) this.lastCam = cam;
    if (this.verbTone?.frequency && typeof this.verbTone.frequency.setTargetAtTime === 'function') {
      const vCut = mapType === 'maze' ? 2800 : mapType === 'arctic' ? 4600 : mapType === 'urban' ? 3400 : 3800;
      this.verbTone.frequency.setTargetAtTime(vCut, this.ctx.currentTime, 0.5);
    }

    // 计算相机到瀑布与主河道的空间亲近度（0~1）
    let waterProx = 0;
    if (cam) {
      if (sceneCtx.waterfalls?.length) {
        for (const wf of sceneCtx.waterfalls) {
          const d = Math.hypot((cam.x ?? 48) - wf.x, (cam.y ?? 48) - wf.z);
          waterProx = Math.max(waterProx, Math.max(0, 1 - d / 26));
        }
      }
      if (mapType === 'river') {
        const dRiver = Math.abs((cam.y ?? 48) - 48);
        waterProx = Math.max(waterProx, Math.max(0, 1 - dRiver / 20) * 0.58);
      } else if (mapType === 'standard') {
        const dStream = Math.abs((cam.y ?? 48) - 48);
        waterProx = Math.max(waterProx, Math.max(0, 1 - dStream / 14) * 0.24);
      }
    }
    this.sceneState = { mapType, tod, weather, waterProx };

    const t = this.ctx.currentTime;
    const camDist = Number.isFinite(cam?.dist) ? cam.dist : 22;
    const altRatio = Math.max(0, Math.min(1, (camDist - 24) / 42));
    // V77 高空战略视角动态总滤波 + 高烈度交火生态总线避让（绝不与 0.25× 慢动作滤波冲突）
    if (!this.tacticalSlow && this.sfxFilter?.frequency) {
      const targetSfxHz = Math.round(22000 - altRatio * 15800);
      if (typeof this.sfxFilter.frequency.setTargetAtTime === 'function') {
        this.sfxFilter.frequency.setTargetAtTime(targetSfxHz, t, 0.25);
      } else {
        this.sfxFilter.frequency.value = targetSfxHz;
      }
    }
    if (this.ambienceBus?.gain && typeof this.ambienceBus.gain.setTargetAtTime === 'function' && t >= (this._duckUntil || 0)) {
      const heatDuck = 1 - Math.max(0, Math.min(0.45, (this.heat - 0.35) * 0.68));
      this.ambienceBus.gain.setTargetAtTime((this.ambienceBase ?? 0.5) * heatDuck, t, 0.35);
    }
    const amb = this.ambience;
    if (amb) {
      // 1) 生态风场滤色与强弱（拉升至高空战略视角时高空风声自然增强）
      let windFreq = mapType === 'maze' ? 155 : mapType === 'plains' ? 540 : mapType === 'arctic' ? 620 : mapType === 'urban' ? 240 : mapType === 'river' ? 430 : 320;
      let windQ = (mapType === 'plains' || mapType === 'arctic') ? 1.2 : 0.55;
      let windGain = mapType === 'arctic' ? 0.064 : mapType === 'plains' ? 0.056 : mapType === 'maze' ? 0.068 : 0.036;
      if (weather === 'snow') { windFreq = 760; windQ = 2.1; windGain = 0.072; }
      else if (weather === 'mist') { windFreq = 230; windQ = 0.45; windGain = 0.032; }
      else if (weather === 'rain') { windFreq = 290; windQ = 0.5; windGain = 0.048; }
      windGain *= 1 + altRatio * 0.55;
      amb.windFilter.frequency.setTargetAtTime(windFreq * (1 + altRatio * 0.22), t, 0.6);
      amb.windFilter.Q.setTargetAtTime(windQ, t, 0.6);
      amb.windGain.gain.setTargetAtTime(windGain, t, 0.6);

      // 2) 动态雨幕（晴/雪/雾平滑淡出，雨天展开双层立体声雨幕）
      const rainTarget = weather === 'rain' ? 1 : 0;
      amb.rainBodyGain.gain.setTargetAtTime(rainTarget * 0.078, t, 0.75);
      amb.rainDropGain.gain.setTargetAtTime(rainTarget * 0.044, t, 0.75);

      // 3) 瀑布与河道随动水声（相机拉近瀑布时轰鸣渐强，拉至高空自然退远）
      const effWater = waterProx * (1 - altRatio * 0.65);
      amb.waterBodyGain.gain.setTargetAtTime(effWater * effWater * 0.085, t, 0.35);
      amb.waterFoamGain.gain.setTargetAtTime(effWater * effWater * 0.038, t, 0.35);
    }

    // 4) 有机自然微生态音（交火时自动退让，平静时让战场真正"活着"）
    if (this.settings.muted || (this.ambienceBase ?? 0) <= 0.01 || this.heat > 0.38) return;
    this.ambEventT -= dt;
    if (this.ambEventT <= 0) {
      this.ambEventT = 2.6 + Math.random() * 3.8;
      this.triggerAmbientDetail(mapType, tod, weather);
    }
  }

  triggerAmbientDetail(mapType, tod, weather) {
    const out = this.ambienceBus;
    if (!out) return;
    if (weather === 'rain') {
      // 雨滴击打金属甲板的清脆微响
      this.tone({ freq: 1900 + Math.random() * 1400, slideTo: 950, dur: 0.045, type: 'sine', gain: 0.018, out });
      return;
    }
    if (mapType === 'maze') {
      // 玄武火山峡谷：深层岩浆低鸣 + 间歇地热蒸汽嘶声
      if (Math.random() < 0.55) {
        this.noise({ dur: 1.5, type: 'lowpass', freq: 115, freqEnd: 58, gain: 0.065, out });
      } else {
        this.noise({ dur: 0.75, type: 'bandpass', freq: 1450 + Math.random() * 600, freqEnd: 780, gain: 0.024, out });
      }
      return;
    }
    if (mapType === 'urban') {
      // 废墟都市：楼宇峡谷穿堂风啸 + 偶发远处钢架低鸣
      if (Math.random() < 0.55) {
        this.noise({ dur: 1.4, type: 'bandpass', freq: 380 + Math.random() * 240, freqEnd: 260, gain: 0.032, out });
      } else {
        this.tone({ freq: 145 + Math.random() * 55, slideTo: 112, dur: 0.65, type: 'triangle', gain: 0.016, lp: 650, out });
      }
      return;
    }
    if (weather === 'snow' || mapType === 'arctic') {
      // 高寒雪原：清冽阵风啸音 + 偶发深沉冰湖冰层脆裂回响
      if (mapType === 'arctic' && Math.random() < 0.42) {
        this.noise({ dur: 0.045, type: 'highpass', freq: 2900, gain: 0.036, out });
        this.tone({ freq: 420 + Math.random() * 220, slideTo: 118, dur: 0.36, type: 'sine', gain: 0.028, delay: 0.02, out });
      } else {
        this.noise({ dur: 1.6, type: 'bandpass', freq: 620, freqEnd: 1120, gain: 0.034, out });
      }
      return;
    }
    if (tod === 'night') {
      // 夜间荒原/河谷：远方虫鸣脉冲（柔和不吵）
      const base = 4150 + Math.random() * 550;
      for (let i = 0; i < 4; i++) {
        this.tone({ freq: base, slideTo: base * 1.04, dur: 0.055, type: 'sine', gain: 0.011, delay: i * 0.085, out, vary: false });
      }
      return;
    }
    if ((mapType === 'standard' || mapType === 'river') && (tod === 'dawn' || tod === 'day')) {
      // 晨雾/日间山谷：清脆远方林鸟两三声鸣啭
      const f0 = 2150 + Math.random() * 650;
      this.tone({ freq: f0, slideTo: f0 * 1.32, dur: 0.09, type: 'sine', gain: 0.018, out });
      this.tone({ freq: f0 * 1.28, slideTo: f0 * 0.94, dur: 0.11, type: 'sine', gain: 0.015, delay: 0.12, out });
      if (Math.random() < 0.5) {
        this.tone({ freq: f0 * 1.15, slideTo: f0 * 1.48, dur: 0.08, type: 'sine', gain: 0.013, delay: 0.28, out });
      }
    }
  }

  update(dt, sceneCtx = null) {
    if (!this.ctx) return;
    if (sceneCtx) {
      this.updateScene(sceneCtx, dt);
      if (sceneCtx.musicTheme) this.setMusicTheme(sceneCtx.musicTheme);
    }
    this.eventHeat = Math.max(this.broadcastHypeFloor || 0, this.eventHeat - dt * 0.28);
    this.heat += (Math.min(1, this.eventHeat) - this.heat) * Math.min(1, dt * 2.2);
    const theme = MUSIC_THEMES[this.musicTheme] || MUSIC_THEMES.allied;
    const rawBpm = theme.baseBpm + Math.max(0, this.heat - 0.35) * theme.boostBpm;
    const targetBpm = this.tacticalSlow ? rawBpm * 0.78 : rawBpm;
    if (Math.abs(targetBpm - this.bpm) > 0.2) {
      this.bpm = targetBpm;
      const dtSec = 60 / this.bpm / 2;
      if (typeof this.delay?.delayTime?.setTargetAtTime === 'function') {
        this.delay.delayTime.setTargetAtTime(dtSec, this.ctx.currentTime, 1.5);
      } else if (this.delay?.delayTime) {
        this.delay.delayTime.value = dtSec;
      }
    }
    if (this.musicPaused) {
      if (this.musicBus.gain.value > 0.01) {
        this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.8);
      }
      this.nextStepT = this.ctx.currentTime;
      return;
    }
    this.scheduleMusic();
    // 远处战场闷雷：战斗热度中上时随机低频滚雷
    if (!this.settings.muted && this.settings.music > 0 && this.heat > 0.32 && Math.random() < dt * 0.14) {
      this.noise({ dur: 1.2 + Math.random(), type: 'lowpass', freq: 120, gain: 0.05 + this.heat * 0.06, delay: 0.1, out: this.musicBus, pink: true });
    }
  }

  play(e, cam = null) {
    if (!this.ctx || !e?.type) return;
    const activeCam = cam || this.lastCam;
    if (cam) this.lastCam = cam;
    const S = (x, y) => this.spatial(x, y, activeCam);
    return this.eventRegistry.dispatch(this, e, S, activeCam).result;
  }

  // ---------- V54 活体世界空间拟音（优先真实 CC0 实录 + 真人神经语音 + 真 3D 相机声像，无头自动降级） ----------
  playFoley(kind, { x = 48, y = 48, gain = 1, cam = null } = {}) {
    if (!this.ctx || this.settings.muted || (this.settings.sfx ?? 1) <= 0.04) return false;
    const activeCam = cam || this.lastCam;
    if (activeCam && Number.isFinite(activeCam.x) && Number.isFinite(activeCam.y)) {
      if (Math.hypot(x - activeCam.x, y - activeCam.y) > 26) return false;
    }
    const now = this.ctx.currentTime;
    const key = `foley_${kind}`;
    const minCd = (kind === 'metalClank' || kind === 'foliageRustle' || kind === 'crystalChime') ? 1.4 : 0.65;
    if (now - (this.last[key] || 0) < minCd) return false;
    this.last[key] = now;
    if (!VALID_FOLEY_KINDS.has(kind)) return false;
    const g = Math.max(0.15, Math.min(1.2, gain));
    if (kind === 'unitChatter' && this.voiceBus) {
      if (this.playSample('foley_radio', { out: this.voiceBus, gain: 0.42 * g, rate: 1.05 })) return true;
    }
    const out = this.spatial(x, y, activeCam);
    switch (kind) {
      case 'foliageRustle':
        if (this.playSample('foley_leaf', { out, gain: 0.92 * g })) return true;
        this.noise({ dur: 0.24, type: 'bandpass', freq: 1850, freqEnd: 920, gain: 0.16 * g, out });
        return true;
      case 'crystalChime':
        if (this.playSample('foley_crystal', { out, gain: 0.85 * g })) return true;
        this.tone({ freq: 1318.5, slideTo: 1568, dur: 0.16, type: 'sine', gain: 0.11 * g, out });
        this.tone({ freq: 2093, dur: 0.22, type: 'sine', gain: 0.07 * g, delay: 0.045, out });
        return true;
      case 'deerCall':
        // 实录灌木踏叶声 + 轻柔低共振自然动物呼吸感（绝不用尖锐电子方波/三角波）
        if (this.playSample('foley_leaf', { out, gain: 0.72 * g, rate: 0.88 })) {
          this.noise({ dur: 0.14, type: 'bandpass', freq: 680, freqEnd: 420, gain: 0.09 * g, delay: 0.03, out, pink: true });
          return true;
        }
        this.noise({ dur: 0.18, type: 'bandpass', freq: 720, freqEnd: 460, gain: 0.12 * g, out, pink: true });
        this.tone({ freq: 440, slideTo: 520, dur: 0.11, type: 'sine', gain: 0.055 * g, lp: 900, out });
        return true;
      case 'birdFlutter':
        if (this.playSample('foley_bird', { out, gain: 0.88 * g })) return true;
        for (let i = 0; i < 3; i++) {
          this.noise({ dur: 0.05, type: 'bandpass', freq: 2400 + i * 260, gain: 0.10 * g, delay: i * 0.055, out });
        }
        return true;
      case 'steamHiss':
        if (this.playSample('foley_steam', { out, gain: 0.85 * g })) return true;
        this.noise({ dur: 0.28, type: 'highpass', freq: 2600, gain: 0.14 * g, out });
        return true;
      case 'metalClank':
        if (this.playSample('foley_metal', { out, gain: 0.36 * g, lp: 2400 })) return true;
        this.tone({ freq: 340, slideTo: 210, dur: 0.08, type: 'triangle', gain: 0.055 * g, lp: 1400, out });
        return true;
      case 'electricBuzz':
        if (this.playSample('foley_electric', { out, gain: 0.88 * g })) return true;
        this.tone({ freq: 180, slideTo: 95, dur: 0.14, type: 'sawtooth', gain: 0.10 * g, lp: 2200, out });
        this.noise({ dur: 0.08, type: 'highpass', freq: 3400, gain: 0.12 * g, out });
        return true;
      case 'waterSplash':
        if (this.playSample('foley_water', { out, gain: 0.95 * g, transientBoost: 0.2 })) return true;
        this.noise({ dur: 0.32, type: 'bandpass', freq: 920, freqEnd: 2600, gain: 0.24 * g, out });
        this.thump(92, 0.22, 0.38 * g, out, 0);
        return true;
      case 'crewCheer':
        this.playVoice?.('crew_cheer');
        if (this.playSample('foley_cheer', { out, gain: 0.72 * g })) return true;
        this.fanfare([523.25, 659.25, 783.99], 0.055, 'triangle');
        return true;
      case 'crewAlert':
        // 真人地勤警报语音 + 真实战术警报短促提示（零玩具蜂鸣感）
        this.playVoice?.('crew_alert', { urgent: false });
        if (this.playSample('ui_alarm', { out, gain: 0.48 * g, rate: 1.15 })) return true;
        this.tone({ freq: 980, slideTo: 1380, dur: 0.085, type: 'triangle', gain: 0.12 * g, out, vary: false });
        this.noise({ dur: 0.08, type: 'bandpass', freq: 1100, gain: 0.08 * g, delay: 0.05, out });
        return true;
      case 'crewSalute':
        // 真人地勤敬礼汇报语音 + 实录干脆军工微触音
        this.playVoice?.('crew_salute');
        if (this.playSample('ui_click', { out, gain: 0.78 * g, rate: 1.12 })) return true;
        this.noise({ dur: 0.03, type: 'highpass', freq: 2800, gain: 0.08 * g, out });
        this.tone({ freq: 1480, slideTo: 1860, dur: 0.06, type: 'sine', gain: 0.08 * g, out, vary: false });
        return true;
      case 'unitChatter':
        // 真实军用对讲机步话机静噪（绝不用电子嘀嘀声模仿人声；具体彩蛋人声由 LivingActors 触发神经语音！）
        if (this.playSample('foley_radio', { out: this.voiceBus || out, gain: 0.42 * g, rate: 1.05 })) return true;
        this.noise({ dur: 0.05, type: 'bandpass', freq: 2200, gain: 0.12 * g, out });
        this.tone({ freq: 1320, dur: 0.04, type: 'sine', gain: 0.07 * g, delay: 0.05, out, vary: false });
        return true;
      case 'unitBounce':
        if (this.playSample('foley_mech', { out, gain: 0.82 * g })) return true;
        this.tone({ freq: 640, slideTo: 880, dur: 0.07, type: 'triangle', gain: 0.09 * g, out, vary: false });
        return true;
      default:
        return false;
    }
  }

  destroy() {
    this._stopActiveVoice();
    if (this.ambience) {
      for (const src of this.ambience.sources || []) {
        try { src?.stop?.(); src?.disconnect?.(); } catch (_) { /* ignore */ }
      }
      for (const node of this.ambience.nodes || []) {
        try { node?.disconnect?.(); } catch (_) { /* ignore */ }
      }
      this.ambience = null;
    }
    this.mixer?.dispose?.();
    this.mixer = null;
    try { this.arpOut?.disconnect?.(); } catch (_) { /* ignore */ }
    this.arpOut = null;
    this.sfxLoading?.clear?.();
    this.voiceLoading?.clear?.();
    for (const k of [
      'master', 'comp', 'sfxBus', 'warmth', 'sfxFilter',
      'ambienceBus', 'musicBus', 'musicFilter', 'voiceBus',
      'verb', 'verbIn', 'verbTone', 'noiseBuf', 'pinkBuf',
      'delay', 'delayFb',
    ]) {
      this[k] = null;
    }
    if (this.ctx) {
      try { this.ctx.close?.(); } catch (_) { /* ignore */ }
      this.ctx = null;
    }
    this._activeSfx = 0;
    this._synthVoices = [];
  }


  static MELODY = synth.MELODY;

  // ---------- 程序化合成武器/爆炸/UI/自适应配乐子系统委托（src/audio/audioSynth.js） ----------
  bankShot(kind, out, vet = 0, techBoost = null) { return synth.bankShot(this, kind, out, vet, techBoost); }
  bankHitMat(e, out) { return synth.bankHitMat(this, e, out); }
  shieldHit(out) { return synth.shieldHit(this, out); }
  thunder(out, x, y, cam) { return synth.thunder(this, out, x, y, cam); }
  bankBoom(e, out) { return synth.bankBoom(this, e, out); }
  characterRadio(e = {}) { return synth.characterRadio(this, e); }
  evaComms(tone = 'ally') { return synth.evaComms(this, tone); }
  bossAlert(out) { return synth.bossAlert(this, out); }
  dramaBanner(level = 'info') { return synth.dramaBanner(this, level); }
  objectivePing() { return synth.objectivePing(this); }
  comboChime(tier = 1) { return synth.comboChime(this, tier); }
  surgeActivate(out) { return synth.surgeActivate(this, out); }
  choicePrompt() { return synth.choicePrompt(this); }
  ack(freq, dur, gain, heavy = false, isMove = false, unitClass = null) { return synth.ack(this, freq, dur, gain, heavy, isMove, unitClass); }
  buildStart(kind = 'building') { return synth.buildStart(this, kind); }
  sell(out) { return synth.sell(this, out); }
  repair(on = true, out) { return synth.repair(this, on, out); }
  ready(kind = 'building') { return synth.ready(this, kind); }
  techDone() { return synth.techDone(this); }
  error() { return synth.error(this); }
  coin(out) { return synth.coin(this, out); }
  place(out) { return synth.place(this, out); }
  promote(level = 1) { return synth.promote(this, level); }
  klaxon(out) { return synth.klaxon(this, out); }
  superCharge(out, kind = 'ion') { return synth.superCharge(this, out, kind); }
  superBoom(out, kind = 'ion') { return synth.superBoom(this, out, kind); }
  strikeSiren(out) { return synth.strikeSiren(this, out); }
  killConfirm() { return synth.killConfirm(this); }
  lowPowerAlarm() { return synth.lowPowerAlarm(this); }
  fanfare(notes, dur, type) { return synth.fanfare(this, notes, dur, type); }
  jingle(win) { return synth.jingle(this, win); }
  tone(opts) { return synth.tone(this, opts); }
  noise(opts) { return synth.noise(this, opts); }
  thump(f0, dur, vol, out, delay = 0) { return synth.thump(this, f0, dur, vol, out, delay); }
  whoosh(dur, f0, f1, vol, out, delay = 0) { return synth.whoosh(this, dur, f0, f1, vol, out, delay); }
  zap(f0, f1, dur, vol, out) { return synth.zap(this, f0, f1, dur, vol, out); }
  startAmbience() { return synth.startAmbience(this); }
  scheduleMusic() { return synth.scheduleMusic(this); }
  step16(i, t) { return synth.step16(this, i, t); }
  makeArpBus() { return synth.makeArpBus(this); }
}
