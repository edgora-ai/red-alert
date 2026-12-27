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
import * as synth from './audioSynth.js';

const LS_KEY = 'mra-audio-v2';

// 显式登记全部 27 种武器音色键，供单测确保零遗漏
export const WEAPON_SOUND_KEYS = [
  'mg', 'rpg', 'cannon', 'hcannon', 'aamissile', 'cruise',
  'beam', 'pods', 'laserT', 'samW', 'railW', 'mlrsW',
  'reaperW', 'sniperW', 'titanW', 'teslaW', 'prismW', 'prismTowerW', 'mirageW',
  'kirovW', 'apocW', 'ray', 'plasmaW', 'droneW', 'vanguardW', 'volkovW',
  'flameW', 'hoverMg', 'teslaInfW', 'droneClaw',
];

// PR #18 三套动态原声主题（盟军精密电子进行曲 / 红军重工业铁幕进行曲 / 终极 Boss 决战超频曲）
export const MUSIC_THEMES = {
  allied: {
    id: 'allied',
    baseBpm: 98,
    boostBpm: 20,
    roots: [55.0, 43.65, 65.41, 49.0], // Am - F - C - G
    minorBars: [true, false, false, false],
    perc: 'electro',
    bassLp: 420,
    leadType: 'triangle',
    melody: [
      0, -1, -1, 2, 3, -1, 2, -1, 0, -1, -1, -1, -1, -1, 4, -1,
      3, -1, -1, 2, 3, -1, 5, -1, 4, -1, 3, -1, 2, -1, -1, -1,
      0, -1, -1, 2, 3, -1, 2, -1, 5, -1, -1, 4, 3, -1, 2, -1,
      1, -1, 2, -1, 3, -1, -1, -1, 2, -1, 1, -1, 0, -1, -1, -1,
    ],
  },
  soviet: {
    id: 'soviet',
    baseBpm: 92,
    boostBpm: 18,
    roots: [41.20, 43.65, 49.0, 43.65], // E1 - F1 - G1 - F1（弗里吉亚铁幕进行曲）
    minorBars: [true, false, false, true],
    perc: 'industrial',
    bassLp: 310,
    leadType: 'sawtooth',
    melody: [
      0, -1, 0, -1, 1, -1, 4, -1, 5, -1, 4, -1, 1, -1, 0, -1,
      0, -1, 0, -1, 7, -1, 5, -1, 4, -1, 1, -1, 0, -1, -1, -1,
      5, -1, 4, -1, 1, -1, 0, -1, 7, -1, 8, -1, 7, -1, 5, -1,
      4, -1, 1, -1, 0, -1, -1, 1, 0, -1, -1, -1, -1, -1, -1, -1,
    ],
  },
  boss: {
    id: 'boss',
    baseBpm: 114,
    boostBpm: 20,
    roots: [36.71, 46.25, 49.0, 55.0], // Dm - Bb - Gm - A（高燃终局决战）
    minorBars: [true, false, true, false],
    perc: 'overdrive',
    bassLp: 520,
    leadType: 'sawtooth',
    melody: [
      0, -1, 3, -1, 7, -1, 5, -1, 3, -1, 7, -1, 10, -1, 7, -1,
      12, -1, 10, -1, 7, -1, 8, -1, 7, -1, 5, -1, 3, -1, -1, -1,
      0, 3, 7, -1, 10, -1, 12, -1, 15, -1, 12, -1, 10, -1, 7, -1,
      8, -1, 7, -1, 5, -1, 4, -1, 7, -1, 4, -1, 0, -1, -1, -1,
    ],
  },
};

const PREWARM_VOICE_IDS = [
  'building_ready', 'unit_ready', 'veh_ready', 'under_attack',
  'inf_sel', 'inf_move', 'tank_sel', 'tank_move', 'heavy_sel', 'titan_sel',
];

const BIOME_REVERB = {
  standard: 0.48,
  river: 0.56,
  maze: 0.78,
  plains: 0.34,
  urban: 0.66,
  arctic: 0.72,
};

function makeSoftClipCurve(amount = 1.22) {
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

function makeAcousticIR(ctx, seconds = 2.0) {
  // V54 物理声学立体声脉冲响应（离散早期反射拍 + 随时间递增的空气高频阻尼低通，告别刺耳白噪铁皮混响！）
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(64, Math.floor(sr * seconds));
  const ir = ctx.createBuffer(2, len, sr);
  const earlyTaps = [
    [0.011, 0.72, 0.35], [0.017, 0.32, 0.68], [0.024, 0.56, 0.44],
    [0.031, 0.40, 0.52], [0.039, 0.48, 0.30], [0.047, 0.28, 0.42],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const white = Math.random() * 2 - 1;
      // 随时间推移低通截止频率自然降低（模拟户外山谷/城市空气高频吸收）
      const alpha = Math.max(0.035, 0.42 * Math.pow(1 - k, 1.8));
      lp += alpha * (white - lp);
      const decay = Math.pow(1 - k, 2.85);
      d[i] = lp * decay * 0.58;
    }
    for (const [sec, gL, gR] of earlyTaps) {
      const idx = Math.floor(sec * sr);
      if (idx > 0 && idx < len) d[idx] += (ch === 0 ? gL : gR) * 0.42;
    }
  }
  return ir;
}

function makePinkNoise(ctx, seconds = 2.5) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const out = buf.getChannelData(0);
  // Paul Kellet 粉红噪声滤波器：比白噪声温暖饱满，适合风声、雨幕、瀑布与地底滚雷
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
    b6 = white * 0.115926;
  }
  return buf;
}

// V77 英雄连/最高指挥官风格 3D 空间+相机海拔动态混音纯函数（近景清脆干声、高空战略视角空气吸声+宽广战区混响）
export function computeSpatialMix(x, y, cam, mapType = 'standard') {
  let vol = 1, pan = 0, cutoff = 19000, reverbSend = 0.35;
  const biomeSend = BIOME_REVERB[mapType] ?? 0.48;
  if (cam && typeof x === 'number' && typeof y === 'number') {
    const dx = x - cam.x, dy = y - cam.y;
    const camDist = Number.isFinite(cam.dist) ? cam.dist : 22;
    const altRatio = Math.max(0, Math.min(1, (camDist - 24) / 42)); // 0 (近景) .. 1 (高空战略视角 dist>=66)
    const camAlt = altRatio * 18;
    const dHoriz = Math.hypot(dx, dy);
    const d3d = Math.hypot(dHoriz, camAlt);
    const yaw = cam.yaw || 0;
    // 与 input.js 屏幕右向一致：rx = cos(yaw), ry = -sin(yaw)
    const right = dx * Math.cos(yaw) - dy * Math.sin(yaw);
    vol = Math.max(0.11, 1 - d3d / 58) * (1 - altRatio * 0.22);
    const panSpan = 22 + altRatio * 18;
    pan = Math.max(-0.86, Math.min(0.86, right / panSpan));
    const horizMuffle = Math.max(0.18, 1 - dHoriz / 68);
    const altMuffle = 1 - altRatio * 0.62;
    cutoff = Math.round(500 + 18500 * horizMuffle * altMuffle);
    const distRatio = Math.min(1, d3d / 44);
    reverbSend = biomeSend * vol * (0.78 + distRatio * 0.52 + altRatio * 0.45);
  } else {
    reverbSend = biomeSend * 0.78;
  }
  return { vol, pan, cutoff, reverbSend };
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.last = {};
    this.settings = { sfx: 0.9, music: 0.45, muted: false };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(LS_KEY) || '{}')); } catch { /* 忽略坏档 */ }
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
    this.lang = 'zh';
    this.lastVoiceAt = -Infinity;
    this.voiceCache = new Map();
    this.voiceLoading = new Map();
    this.voiceLast = {};
    this.activeVoice = null;
    // V54 真实 CC0 实录音效母带采样池（零延迟缓存 + 无头环境平滑降级程序化分层）
    this.sfxCache = new Map();
    this.sfxLoading = new Map();
    this.lastCam = null;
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
  playSample(id, { out = null, gain = 1, rate = 1, rateSpread = null, delay = 0, lp = null, hp = null, transientBoost = 0 } = {}) {
    const ctx = this.ctx;
    if (!ctx) return false;
    const spec = SFX_CLIPS[id];
    if (!spec) return false;
    const buf = this.sfxCache.get(id);
    if (!buf) {
      this.loadSfx(id).catch(() => {});
      return false;
    }
    const t0 = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = buf;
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
    if (hp && ctx.createBiquadFilter) {
      const f = ctx.createBiquadFilter();
      f.type = 'highpass'; f.frequency.value = hp;
      node.connect(f); node = f;
    }
    if (lp && ctx.createBiquadFilter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = lp;
      node.connect(f); node = f;
    }
    node.connect(g).connect(out || this.sfxBus);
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
    const t0 = ctx.currentTime + (spec.radio ? 0.024 : 0.006);
    if (this.activeVoice && this.activeVoice.endAt > ctx.currentTime) {
      if ((spec.priority || 1) < (this.activeVoice.priority || 1)) return false;
      this._stopActiveVoice(t0);
    }
    if (spec.radio) this.radioSquelch(true, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = spec.profile === 'heavy' ? 1.08 : spec.radio ? 0.96 : 1.0;
    src.connect(g).connect(this.voiceBus);
    src.start(t0);
    const dur = Math.max(0.35, Number.isFinite(buf.duration) ? buf.duration : (buf.length / Math.max(1, buf.sampleRate || ctx.sampleRate)));
    let closeGain = null;
    if (spec.radio) {
      closeGain = ctx.createGain();
      closeGain.gain.value = 1;
      closeGain.connect(this.voiceBus);
      this.radioSquelch(false, dur + 0.024, closeGain);
    }
    this.duckBuses(0.56, 0.78, Math.min(2.6, dur + 0.06), 0.45);
    this.activeVoice = { src, closeGain, priority: spec.priority || 1, startAt: t0, endAt: t0 + dur };
    return true;
  }

  playVoice(id, { urgent = false, fallbackText = null } = {}) {
    if (!this.voiceEnabled || this.settings.muted || this.settings.sfx <= 0.05) return false;
    const spec = VOICE_CLIPS[id];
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
    this.voiceLast[cat] = now;
    this.voiceLast[`clip:${id}`] = now;
    this.lastVoiceAt = now;

    const lang = this.lang;
    const cached = this.voiceCache.get(`${lang}:${id}`);
    if (cached && this.ctx) {
      return this.playVoiceBuffer(cached, spec);
    }
    if (this.ctx && typeof fetch === 'function' && typeof this.ctx.decodeAudioData === 'function') {
      const requestedAt = now;
      this.loadVoice(id, lang).then(buf => {
        if (!buf || !this.voiceEnabled || this.settings.muted) return;
        if (performance.now() - requestedAt > 450) return; // 避免延迟过长产生滞后播报
        this.playVoiceBuffer(buf, spec);
      }).catch(() => {});
      return true;
    }
    if (fallbackText || spec[lang]) {
      this.speak(fallbackText || spec[lang], { urgent });
    }
    return false;
  }

  speak(text, { urgent = false, rate = 1.08, pitch = 0.96 } = {}) {
    if (!this.voiceEnabled || this.settings.muted || this.settings.sfx <= 0.05) return;
    if (!text || typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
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
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume?.().catch?.(() => {}); return; }
    const AC = customCtx ? null : (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
    if (!customCtx && !AC) return;
    const ctx = this.ctx = customCtx || new AC();

    // 母带链：sfxBus(软削波增厚) / ambienceBus / musicBus / verbOut → master → 动态压缩器 → 输出
    this.master = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -13;
    this.comp.knee.value = 18;
    this.comp.ratio.value = 4.5;
    this.comp.attack.value = 0.003;
    this.master.connect(this.comp).connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    let sfxOut = this.sfxBus;
    if (ctx.createWaveShaper) {
      this.warmth = ctx.createWaveShaper();
      this.warmth.curve = makeSoftClipCurve(1.18);
      this.warmth.oversample = '2x';
      sfxOut.connect(this.warmth);
      sfxOut = this.warmth;
    }
    if (ctx.createBiquadFilter) {
      this.sfxFilter = ctx.createBiquadFilter();
      this.sfxFilter.type = 'lowpass';
      this.sfxFilter.frequency.value = this.tacticalSlow ? 2400 : 22000;
      this.sfxFilter.Q.value = 0.65;
      sfxOut.connect(this.sfxFilter).connect(this.master);
    } else {
      this.sfxFilter = null;
      sfxOut.connect(this.master);
    }

    this.ambienceBus = ctx.createGain();
    this.ambienceBus.connect(this.master);

    this.musicBus = ctx.createGain();
    if (ctx.createBiquadFilter) {
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 22000;
      this.musicFilter.Q.value = 0.7;
      this.musicBus.connect(this.musicFilter).connect(this.master);
    } else {
      this.musicFilter = null;
      this.musicBus.connect(this.master);
    }

    // 独立离线语音总线（绕过 sfx 软削波保持咬字清晰，接入主总线动态压限器）
    this.voiceBus = ctx.createGain();
    this.voiceBus.connect(this.master);

    // V54 物理声学立体声卷积混响（离散早期反射 + 高频空气吸收阻尼，温暖宏阔无金属味）
    const ir = makeAcousticIR(ctx, 2.0);
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    this.verbIn = ctx.createGain();
    this.verbIn.gain.value = 0.40;
    this.verbTone = ctx.createBiquadFilter();
    this.verbTone.type = 'lowpass';
    this.verbTone.frequency.value = 3800;
    this.verbIn.connect(this.verb).connect(this.verbTone).connect(this.master);

    // 共享白噪声与粉红噪声缓冲
    const len = Math.max(64, Math.floor(ctx.sampleRate * 2));
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.pinkBuf = makePinkNoise(ctx, 2.5);

    // 琶音延迟总线
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = 60 / this.bpm / 2;
    this.delayFb = ctx.createGain();
    this.delayFb.gain.value = 0.3;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 2200;
    this.delay.connect(this.delayFb).connect(this.delay);
    this.delay.connect(delayTone).connect(this.musicBus);

    this.startAmbience();
    this.applyVolumes();
    this.prewarmSfx();
    this.prewarmVoices();
    this.nextStepT = ctx.currentTime + 0.1;
  }

  applyVolumes() {
    // V202: 即使 AudioContext 尚未解锁（静音启动），也先持久化音量/静音设置并立即中止降级 TTS 与活动语音
    try { localStorage.setItem(LS_KEY, JSON.stringify(this.settings)); } catch { /* 隐私模式 */ }
    if (this.settings.muted) {
      try { if (typeof window !== 'undefined') window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
      this._stopActiveVoice();
    }
    if (!this.ctx) return;
    this.master.gain.value = this.settings.muted ? 0 : 1;
    this.sfxBus.gain.value = this.settings.sfx * this.settings.sfx;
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
      this.musicBus.gain.cancelScheduledValues(t);
      this.musicBus.gain.setTargetAtTime(this.musicBase * effMusicMul, t, 0.02);
      this.musicBus.gain.setTargetAtTime(this.musicBase, effHoldUntil, effRecover);
    }
    this.ambienceBus.gain.cancelScheduledValues(t);
    this.ambienceBus.gain.setTargetAtTime((this.ambienceBase ?? 0.5) * effAmbMul, t, 0.03);
    this.ambienceBus.gain.setTargetAtTime(this.ambienceBase ?? 0.5, effHoldUntil, effRecover * 0.8);
    this._duckUntil = Math.max(this._duckUntil || 0, effHoldUntil + effRecover * 0.8);
  }

  setSuspended(paused) {
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
      this.ctx.suspend().catch?.(() => {});
    } else if (!paused && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch?.(() => {});
    }
  }

  // ---------- 真 3D 空间化（随相机 yaw 偏航修正左右声像 + 海拔空气吸声 + 生态混响） ----------
  spatial(x, y, cam) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const mix = computeSpatialMix(x, y, cam, this.sceneState.mapType);
    g.gain.value = mix.vol;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = mix.cutoff;
    lp.Q.value = 0.45;
    g.connect(lp);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = mix.pan;
      lp.connect(p).connect(this.sfxBus);
    } else {
      lp.connect(this.sfxBus);
    }
    const send = ctx.createGain();
    // 远处与高空战区交火相对干声更湿润，自然拉出纵深感
    send.gain.value = mix.reverbSend;
    lp.connect(send).connect(this.verbIn);
    return g;
  }

  drain(events, cam = null) {
    if (!this.ctx) return;
    if (cam) this.lastCam = cam;
    const now = performance.now();
    const gapTable = {
      shot: null, boom: 72, hitMat: 68, shieldHit: 85, deposit: 350,
      move: 140, select: 90, ready: 360, error: 250, underAttack: 1500,
      promote: 320, superLaunch: 1200, superHit: 900, siren: 550,
      killConfirm: 1100, lowPower: 2500, railbeam: 220, juggernaut: 260,
      swarm: 220, podLand: 140, eva: 420, bossAlert: 1400, dramaBanner: 420,
      objective: 420, thunder: 650, combo: 260, surgeReady: 800, surge: 800, choiceReady: 600,
      sell: 220, buildStart: 120, repair: 160,
      powerToggle: 140, prodHold: 100, holdFire: 120, unloadAt: 160,
      weatherShift: 1200, cameraFocus: 800, hijack: 300, scrapUpgrade: 180, aceBounty: 240,
      fuelBlast: 120, mineBlast: 120, flankCrit: 140, crush: 160, overcharge: 450,
      weld: 260, weldPatch: 80, bossTelegraph: 800, shatterCrit: 140, suppressed: 450,
    };
    for (const e of events) {
      if (e.type === 'shot') this.eventHeat = Math.min(1.25, this.eventHeat + 0.025);
      if (e.type === 'boom') this.eventHeat = Math.min(1.25, this.eventHeat + (e.big ? 0.16 : 0.08));
      if (e.type === 'underAttack') this.eventHeat = Math.min(1.25, this.eventHeat + 0.2);
      if (e.type === 'superHit') this.eventHeat = Math.min(1.25, this.eventHeat + 0.55);
      if (e.type === 'bossAlert') this.eventHeat = Math.min(1.25, this.eventHeat + 0.42);
      if (e.type === 'railbeam' || e.type === 'juggernaut' || e.type === 'swarm') this.eventHeat = Math.min(1.25, this.eventHeat + 0.25);
      if (e.type === 'siren') this.eventHeat = Math.min(1.25, this.eventHeat + 0.15);

      let gap = gapTable[e.type] ?? 60;
      if (e.type === 'shot') {
        gap = ['cannon', 'hcannon', 'railW', 'titanW', 'kirovW', 'cruise', 'mlrsW', 'apocW', 'plasmaW'].includes(e.w) ? 45 : 70;
      }
      // 分材质受击按材质分桶限频：确保跳弹声不会被同帧混凝土声吞掉；焊修紧急抢修不与常规电弧冲突
      const key = e.type === 'hitMat'
        ? `hitMat:${(e.mult ?? 1) <= 0.5 && e.armor === 'heavy' ? 'ric' : e.armor === 'building' ? 'bld' : e.comp ? 'comp' : 'crit'}`
        : (e.type === 'weld' && e.patch) ? 'weldPatch' : e.type;
      if (e.type === 'weld' && e.patch) gap = gapTable.weldPatch;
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
    this.eventHeat = Math.max(0, this.eventHeat - dt * 0.28);
    this.heat += (Math.min(1, this.eventHeat) - this.heat) * Math.min(1, dt * 2.2);
    const theme = MUSIC_THEMES[this.musicTheme] || MUSIC_THEMES.allied;
    const rawBpm = theme.baseBpm + Math.max(0, this.heat - 0.35) * theme.boostBpm;
    const targetBpm = this.tacticalSlow ? rawBpm * 0.78 : rawBpm;
    if (Math.abs(targetBpm - this.bpm) > 0.2) {
      this.bpm = targetBpm;
      this.delay.delayTime.setTargetAtTime(60 / this.bpm / 2, this.ctx.currentTime, 1.5);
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
    if (!this.ctx) return;
    const activeCam = cam || this.lastCam;
    if (cam) this.lastCam = cam;
    const S = (x, y) => this.spatial(x, y, activeCam);
    switch (e.type) {
      case 'shot': return this.bankShot(e.w, S(e.x, e.y), e.vet || 0, e.techBoost || null);
      case 'hitMat': return this.bankHitMat(e, S(e.x, e.y));
      case 'shieldHit': return this.shieldHit(S(e.x, e.y));
      case 'thunder': return this.thunder(S(e.x, e.y), e.x, e.y, activeCam);
      case 'eva': this.evaComms(e.tone || 'ally'); if (e.voiceId) this.playVoice(e.voiceId, { urgent: e.tone === 'danger' }); else if (e.title) this.speak(e.title, { urgent: e.tone === 'danger' }); return;
      case 'characterComms': return this.characterRadio(e);
      case 'bossAlert': this.bossAlert(S(e.x, e.y)); this.playVoice('boss_alert', { urgent: true }); return;
      case 'dramaBanner': return this.dramaBanner(e.level || 'info');
      case 'objective': return this.objectivePing();
      case 'turretLock': return this.objectivePing();
      case 'combo': return this.comboChime(e.tier || 1);
      case 'surgeReady': this.fanfare([523, 784, 1046, 1568], 0.08, 'triangle'); this.playVoice('surge_ready'); return;
      case 'surge': this.surgeActivate(S(e.x, e.y)); this.playVoice('surge_active', { urgent: true }); return;
      case 'choiceReady': this.choicePrompt(); this.playVoice('choice_ready'); return;
      case 'shift': this.fanfare([440, 659, 880, 659], .105, 'triangle'); break;
      case 'blink': {
        const out = S(e.x, e.y);
        this.whoosh(.19, 3200, 240, .4, out);
        this.tone({ freq: 220, slideTo: 1320, dur: .21, gain: .2, out });
        break;
      }
      case 'field': {
        const out = S(e.x, e.y);
        for (const freq of [196, 294, 392]) this.tone({ freq, slideTo: freq * 1.5, dur: .74, type: 'triangle', gain: .13, out });
        break;
      }
      case 'release': {
        const out = S(e.x, e.y);
        this.thump(124, .48, .65, out, 0);
        this.whoosh(.38, 490, 3000, .55, out);
        if (e.echo) {
          this.tone({ freq: 1760, slideTo: 440, dur: .17, type: 'triangle', gain: .2, out });
          this.tone({ freq: 880, slideTo: 660, dur: .46, gain: .1, delay: .09, out });
        }
        break;
      }
      case 'novaReady':
        this.fanfare([523, 659, 784, 1046], .085, 'triangle');
        break;
      case 'novaCast': {
        const out = S(e.x, e.y);
        this.whoosh(.52, 220, 2600, .5, out);
        this.tone({ freq: 180, slideTo: 920, dur: .58, type: 'sawtooth', gain: .14, out });
        this.tone({ freq: 440, slideTo: 1320, dur: .55, type: 'triangle', gain: .15, out });
        break;
      }
      case 'novaHit': {
        const out = S(e.x, e.y);
        this.thump(86, .72, .85, out, 0);
        this.whoosh(.48, 3200, 180, .62, out);
        this.tone({ freq: 1320, slideTo: 330, dur: .34, type: 'triangle', gain: .22, out });
        this.tone({ freq: 660, slideTo: 440, dur: .56, gain: .14, delay: .08, out });
        break;
      }
      case 'orbSpawn': {
        const out = S(e.x, e.y);
        this.tone({ freq: 880, slideTo: 1320, dur: .24, type: 'sine', gain: .14, out });
        break;
      }
      case 'orbPickup': {
        const out = S(e.x, e.y);
        this.fanfare([587, 880, 1175], .065, 'sine');
        this.whoosh(.18, 600, 2400, .25, out);
        break;
      }
      case 'streak': {
        const base = [440, 523, 587, 659, 784][Math.min(4, Math.max(0, (e.tier || 2) - 1))];
        this.fanfare([base, base * 1.25, base * 1.5, base * 2], .075, 'triangle');
        break;
      }
      case 'boom': return this.bankBoom(e, S(e.x, e.y));
      case 'fuelBlast': {
        const out = S(e.x, e.y);
        const pitch = e.chain ? 1.14 : 1.0;
        // V61 战地油料弹药堆热压爆燃：实录重爆+碎屑叠厚重次低音胸震 + 柴油气浪嘶吼
        this.playSample('boom_big', { out, gain: 0.94, rate: pitch * 0.96, transientBoost: 0.22 });
        this.playSample('hit_debris', { out, gain: 0.62, delay: 0.10 });
        this.thump(68 * pitch, 0.56, 0.78, out, 0);
        this.noise({ dur: 0.46, type: 'lowpass', freq: 1180 * pitch, freqEnd: 150, gain: 0.56, out, pink: true });
        this.whoosh(0.38, 2200 * pitch, 240, 0.42, out, 0.03);
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.32);
        this.duckBuses(0.45, 0.58, 0.5, 0.55);
        break;
      }
      case 'craterFormed': {
        // V207: 重炮/炸弹砸出 3D 弹坑时的低频地表沉震与泥土碎石飞溅回响
        const out = S(e.x, e.y);
        const scale = Math.min(1.25, Math.max(0.75, (e.r || 1.6) / 1.8));
        this.thump(54, 0.28 * scale, 0.34 * scale, out, 0.02);
        this.noise({ dur: 0.24 * scale, type: 'bandpass', freq: 520, freqEnd: 180, gain: 0.22 * scale, delay: 0.05, out, pink: true });
        break;
      }
      case 'doctrineProtocol': {
        // V208: 六大子阵营专属战地协议声景签名（晶振和弦 / 纳米脉冲 / 战机掠空 / 钢铁号角 / 温压重爆 / 烟幕突袭）
        const out = S(e.x, e.y);
        const p = e.protocol || 'prism_overdrive';
        if (p === 'prism_overdrive') {
          [523, 659, 784, 1046].forEach((fr, i) => this.tone({ freq: fr, slideTo: fr * 1.06, dur: 0.34, type: 'triangle', gain: 0.20, delay: i * 0.045, out }));
          this.whoosh(0.32, 1600, 3400, 0.26, out, 0.02);
        } else if (p === 'nanite_dome') {
          this.tone({ freq: 260, slideTo: 520, dur: 0.36, type: 'sine', gain: 0.28, out });
          this.tone({ freq: 390, slideTo: 780, dur: 0.32, type: 'triangle', gain: 0.20, delay: 0.06, out });
        } else if (p === 'orbital_wing') {
          this.whoosh(0.45, 2800, 460, 0.42, out, 0);
          this.tone({ freq: 880, slideTo: 1320, dur: 0.22, type: 'sine', gain: 0.20, delay: 0.08, out });
        } else if (p === 'steel_curtain') {
          this.thump(72, 0.48, 0.65, out, 0);
          this.tone({ freq: 110, slideTo: 146, dur: 0.46, type: 'sawtooth', gain: 0.24, delay: 0.03, out });
          this.tone({ freq: 220, slideTo: 293, dur: 0.38, type: 'triangle', gain: 0.18, delay: 0.08, out });
        } else if (p === 'thermobaric') {
          this.playSample('boom_big', { out, gain: 0.92, rate: 0.92, transientBoost: 0.24 });
          this.thump(62, 0.56, 0.74, out, 0);
          this.noise({ dur: 0.44, type: 'lowpass', freq: 1200, freqEnd: 140, gain: 0.52, out, pink: true });
        } else {
          this.whoosh(0.34, 1800, 320, 0.36, out, 0);
          this.noise({ dur: 0.28, type: 'bandpass', freq: 920, freqEnd: 380, gain: 0.32, out, pink: true });
          this.tone({ freq: 440, slideTo: 660, dur: 0.20, type: 'triangle', gain: 0.18, delay: 0.06, out });
        }
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.28);
        break;
      }
      case 'flankCrit': {
        const out = S(e.x, e.y);
        // 侧背穿甲暴击：金属脆裂高频 + 穿透重锤低冲 + 清亮橙金暴击谐音
        this.thump(155, 0.14, 0.55, out);
        this.noise({ dur: 0.08, type: 'bandpass', freq: 2450, gain: 0.42, out });
        this.tone({ freq: 1920, slideTo: 1420, dur: 0.11, type: 'triangle', gain: 0.18, delay: 0.01, out });
        this.tone({ freq: 2880, slideTo: 2150, dur: 0.08, type: 'sine', gain: 0.11, delay: 0.025, out });
        break;
      }
      case 'armorShatter': {
        const out = S(e.x, e.y);
        // V263 满层熔甲破防爆裂（Armor Shatter ×1.18）：晶裂高频碎甲 + 重锤亚低频冲击 + 金属共振回响
        this.thump(118, 0.19, 0.68, out);
        this.noise({ dur: 0.14, type: 'bandpass', freq: 3650, gain: 0.48, out });
        this.tone({ freq: 2640, slideTo: 1320, dur: 0.16, type: 'sawtooth', gain: 0.14, delay: 0.008, out, lp: 4200 });
        this.tone({ freq: 3520, slideTo: 2210, dur: 0.13, type: 'sine', gain: 0.13, delay: 0.022, out });
        break;
      }
      case 'harvDistress': {
        const out = S(e.x, e.y);
        // V263 采矿车遇袭紧急经济双响预警（高辨识度无线电双音）
        this.tone({ freq: 988, slideTo: 1175, dur: 0.08, type: 'triangle', gain: 0.16, out });
        this.tone({ freq: 784, slideTo: 988, dur: 0.10, type: 'triangle', gain: 0.18, delay: 0.10, out });
        this.tone({ freq: 1175, slideTo: 880, dur: 0.11, type: 'sine', gain: 0.14, delay: 0.21, out });
        break;
      }
      case 'crush': {
        const out = S(e.x, e.y);
        // 重坦履带碾压：沉闷底盘碾碎声 + 低频履带震动
        this.thump(86, 0.18, 0.58, out);
        this.noise({ dur: 0.12, type: 'lowpass', freq: 620, freqEnd: 160, gain: 0.48, out, pink: true });
        break;
      }
      case 'deposit': this.coin(S(e.x, e.y)); break;
      case 'place': this.place(S(e.x, e.y)); break;
      case 'sell': this.sell(S(e.x, e.y)); break;
      case 'buildStart': this.buildStart(e.kind || 'building'); break;
      case 'repair': this.repair(e.on !== false, S(e.x, e.y)); break;
      case 'weld': {
        const out = S(e.x, e.y);
        // 高频电弧焊枪滋滋电火花声（建筑紧急抢修附加稳压液压闭合提示音）
        this.noise({ dur: e.patch ? 0.18 : 0.09, type: 'bandpass', freq: 3400 + Math.random() * 900, gain: e.patch ? 0.28 : 0.16, out });
        this.tone({ freq: e.patch ? 880 : 1240, slideTo: e.patch ? 1320 : 960, dur: e.patch ? 0.14 : 0.06, type: 'sawtooth', gain: e.patch ? 0.10 : 0.055, out, lp: 3200 });
        if (e.patch) this.tone({ freq: 523, slideTo: 784, dur: 0.16, type: 'triangle', gain: 0.12, delay: 0.05, out });
        break;
      }
      case 'minePlant': {
        const out = S(e.x, e.y);
        // 地雷机械卡扣入土 + 引信双响预备滴声
        this.tone({ freq: 920, slideTo: 620, dur: 0.05, type: 'triangle', gain: 0.12, out });
        this.tone({ freq: 1480, slideTo: 1820, dur: 0.07, type: 'sine', gain: 0.11, delay: 0.07, out });
        break;
      }
      case 'mineBlast': {
        const out = S(e.x, e.y);
        // V61 压力板金属咔哒 → 实录地下高爆破甲巨响 + 碎石飞溅
        this.playSample('boom_med', { out, gain: 0.95, delay: 0.02, transientBoost: 0.22 });
        this.playSample('hit_debris', { out, gain: 0.68, delay: 0.08 });
        this.tone({ freq: 2100, slideTo: 1200, dur: 0.03, type: 'square', gain: 0.14, out });
        this.thump(74, 0.42, 0.72, out, 0.02);
        this.noise({ dur: 0.30, type: 'lowpass', freq: 1350, freqEnd: 180, gain: 0.48, out, delay: 0.02, pink: true });
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.22);
        break;
      }
      case 'airstrike': {
        const out = S(e.x, e.y);
        // 双机超音速喷气战机多普勒掠袭呼啸 + 精导激光锁定提示音
        this.tone({ freq: 1420, slideTo: 1880, dur: 0.09, type: 'sine', gain: 0.12, out });
        this.whoosh(0.85, 3400, 320, 0.62, out, 0.08);
        this.noise({ dur: 0.72, type: 'bandpass', freq: 920, freqEnd: 260, gain: 0.42, out, delay: 0.12, pink: true });
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.28);
        break;
      }
      case 'barrage': {
        const out = S(e.x, e.y);
        // 喀秋莎 8 连发齐射尖啸火箭呼啸声
        for (let i = 0; i < 6; i++) {
          this.whoosh(0.24, 1950 - i * 80, 420, 0.32, out, i * 0.11);
          this.tone({ freq: 680 + i * 35, slideTo: 240, dur: 0.16, type: 'sawtooth', gain: 0.08, delay: i * 0.11, out, lp: 2200 });
        }
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.28);
        break;
      }
      case 'ready': {
        const k = e.kind || 'building';
        this.ready(k);
        if (!e.silentVoice) this.playVoice(k === 'inf' ? 'unit_ready' : k === 'veh' ? 'veh_ready' : 'building_ready');
        break;
      }
      case 'error': this.error(); break;
      case 'move':
        this.ack(e.heavy ? 310 : 540, 0.055, 0.065, !!e.heavy, true, e.unitClass || null);
        if (e.unitClass) this.playVoice(`${e.unitClass}_move`);
        break;
      case 'select':
        this.ack(e.heavy ? 520 : 880, 0.042, 0.052, !!e.heavy, false, e.unitClass || null);
        if (e.unitClass) this.playVoice(`${e.unitClass}_sel`);
        break;
      case 'capture': this.fanfare([523, 659, 784, 1046], 0.12, 'sine'); break;
      case 'promote': this.promote(e.level || 1); if ((e.level || 1) >= 2) this.playVoice('ace_promoted'); break;
      case 'underAttack': this.klaxon(S(e.x, e.y)); this.playVoice('under_attack', { urgent: true }); break;
      case 'superLaunch': this.superCharge(S(e.x, e.y), e.kind); this.playVoice('super_launch', { urgent: true }); break;
      case 'superHit': this.superBoom(S(e.x, e.y), e.kind); break;
      case 'railbeam': {
        const out = S(e.x, e.y);
        this.tone({ freq: 210, slideTo: 2300, dur: 0.22, type: 'sawtooth', gain: 0.24, out, lp: 4200 });
        this.noise({ dur: 0.14, type: 'highpass', freq: 2600, gain: 0.8, out, delay: 0.14 });
        this.thump(72, 0.65, 1.0, out, 0.14);
        this.tone({ freq: 1180, slideTo: 140, dur: 0.45, type: 'triangle', gain: 0.22, delay: 0.16, out });
        break;
      }
      case 'juggernaut': {
        const out = S(e.x, e.y);
        this.tone({ freq: 62, slideTo: 165, dur: 0.68, type: 'sawtooth', gain: 0.34, out, lp: 960 });
        this.thump(76, 0.55, 0.95, out, 0);
        this.whoosh(0.5, 300, 1800, 0.48, out, 0.05);
        break;
      }
      case 'swarm': {
        const out = S(e.x, e.y);
        for (let i = 0; i < 6; i++) {
          this.tone({ freq: 1480 - i * 80, slideTo: 360, dur: 0.14, type: 'triangle', gain: 0.18, delay: i * 0.045, out });
        }
        this.whoosh(0.35, 900, 3200, 0.36, out, 0.02);
        break;
      }
      case 'podLand': {
        const out = S(e.x, e.y);
        this.whoosh(0.24, 2800, 220, 0.55, out);
        this.thump(62, 0.52, 1.0, out, 0.04);
        this.noise({ dur: 0.26, type: 'lowpass', freq: 520, freqEnd: 110, gain: 0.78, out, delay: 0.04, pink: true });
        // 舱门液压解锁金属声
        this.tone({ freq: 1120, slideTo: 640, dur: 0.07, type: 'triangle', gain: 0.12, delay: 0.18, out });
        break;
      }
      case 'siren': this.strikeSiren(S(e.x, e.y)); break;
      case 'killConfirm': this.killConfirm(); break;
      case 'lowPower': this.lowPowerAlarm(); this.playVoice('low_power'); break;
      case 'techDone': this.techDone(); this.playVoice('tech_done'); break;
      case 'scan': {
        const out = S(e.x, e.y);
        this.tone({ freq: 880, slideTo: 1760, dur: 0.28, type: 'sine', gain: 0.14, out, vary: false });
        this.tone({ freq: 1320, slideTo: 1980, dur: 0.32, type: 'triangle', gain: 0.1, delay: 0.14, out, vary: false });
        break;
      }
      case 'emp': {
        const out = S(e.x, e.y);
        this.thump(92, 0.65, 0.85, out, 0);
        this.whoosh(0.42, 3400, 180, 0.62, out);
        this.tone({ freq: 1480, slideTo: 110, dur: 0.45, type: 'sawtooth', gain: 0.22, out, lp: 2800 });
        break;
      }
      case 'ping': {
        // 团战 4 向战术信号声纳（进攻/协防/集结/危险各具高辨识双音提示）
        const freqs = { attack: [980, 1320], defend: [620, 880], rally: [740, 1108], danger: [1180, 920] }[e.kind] || [880, 1180];
        this.tone({ freq: freqs[0], dur: 0.11, type: 'triangle', gain: 0.20, vary: false });
        this.tone({ freq: freqs[1], dur: 0.17, type: 'sine', gain: 0.22, delay: 0.08, vary: false });
        break;
      }
      case 'smoke': {
        // 战术烟雾弹气动抛射 + 高压白雾喷散嘶嘶声
        const out = S(e.x, e.y);
        this.thump(128, 0.14, 0.58, out);
        this.noise({ dur: 0.52, type: 'bandpass', freq: 1450, freqEnd: 520, gain: 0.46, out, delay: 0.04, pink: true });
        break;
      }
      case 'paradrop': {
        const out = S(e.x, e.y);
        this.whoosh(0.65, 260, 1400, 0.45, out);
        this.noise({ dur: 0.22, type: 'bandpass', freq: 1500, gain: 0.30, delay: 0.25, out });
        this.fanfare([330, 440, 587], 0.08, 'triangle');
        this.playVoice('reinf_arrived');
        break;
      }
      case 'ironCurtain': {
        const out = S(e.x, e.y);
        this.tone({ freq: 110, slideTo: 72, dur: 0.72, type: 'sawtooth', gain: 0.28, out, lp: 900 });
        this.tone({ freq: 220, slideTo: 165, dur: 0.65, type: 'triangle', gain: 0.18, delay: 0.04, out });
        this.thump(68, 0.5, 0.7, out, 0);
        break;
      }
      case 'crateDrop': {
        this.fanfare([659, 880, 1175], 0.09, 'sine');
        break;
      }
      case 'cratePickup': {
        const out = S(e.x, e.y);
        this.fanfare([523, 659, 784, 1046], 0.075, 'triangle');
        this.whoosh(0.2, 700, 2600, 0.26, out);
        break;
      }
      case 'siege': {
        const out = S(e.x, e.y);
        this.noise({ dur: 0.12, type: 'lowpass', freq: 520, freqEnd: 160, gain: 0.45, out });
        this.tone({ freq: 240, slideTo: 95, dur: 0.16, type: 'triangle', gain: 0.22, out, vary: false });
        this.tone({ freq: 560, dur: 0.06, type: 'square', gain: 0.08, delay: 0.12, out, vary: false });
        break;
      }
      case 'kirovAlert': {
        this.duckBuses(0.46, 0.58, 0.85, 0.65);
        this.tone({ freq: 82.4, slideTo: 76, dur: 0.96, type: 'sawtooth', gain: 0.24, lp: 640, vary: false });
        this.tone({ freq: 123.5, slideTo: 114, dur: 0.86, type: 'sawtooth', gain: 0.17, delay: 0.18, lp: 880, vary: false });
        this.strikeSiren(S(e.x, e.y));
        this.playVoice('boss_kirov', { urgent: true });
        break;
      }
      case 'bossPhase': {
        // V48 Boss 50% 血量二阶段觉醒：切入 Boss 决战原声 + 电影级铜管过载轰鸣 (BRAAAM) + 高压电弧
        this.setMusicTheme('boss');
        this.duckBuses(0.48, 0.54, 0.95, 0.6);
        const out = S(e.x, e.y);
        this.thump(54, 0.75, 0.96, out, 0);
        this.tone({ freq: 73.4, slideTo: 68, dur: 1.05, type: 'sawtooth', gain: 0.28, lp: 620, out, vary: false });
        this.tone({ freq: 146.8, slideTo: 138, dur: 0.9, type: 'sawtooth', gain: 0.16, delay: 0.08, lp: 1080, out, vary: false });
        this.whoosh(0.55, 420, 2600, 0.44, out, 0.04);
        this.eventHeat = 1.25;
        this.playVoice('boss_phase2', { urgent: true });
        break;
      }
      case 'bossTelegraph': {
        // V48+V61 旗舰地面蓄力红圈预警：实录警报脉冲 + 等离子电容升频蓄能
        const out = S(e.x, e.y);
        this.playSample('ui_alarm', { out, gain: 0.56, rate: 1.12 });
        this.tone({ freq: 480, slideTo: 1320, dur: 0.55, type: 'sawtooth', gain: 0.14, lp: 2400, out, vary: false });
        this.tone({ freq: 1040, dur: 0.075, type: 'square', gain: 0.10, delay: 0.06, lp: 2800, out, vary: false });
        this.tone({ freq: 1280, dur: 0.085, type: 'square', gain: 0.11, delay: 0.20, lp: 3000, out, vary: false });
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.22);
        break;
      }
      case 'bossInterrupt': {
        // V48+V61 EMP / 磁暴打断 Boss 蓄力：实录电弧失稳脆裂 + 重甲崩解 + 凯旋和弦
        this.duckBuses(0.58, 0.7, 0.65, 0.4);
        const out = S(e.x, e.y);
        this.playSample('foley_electric', { out, gain: 0.88, rate: 1.08 });
        this.playSample('hit_metal', { out, gain: 0.78, rate: 0.84, delay: 0.04 });
        this.noise({ dur: 0.14, type: 'highpass', freq: 2900, gain: 0.36, out });
        this.tone({ freq: 1620, slideTo: 150, dur: 0.36, type: 'sawtooth', gain: 0.20, lp: 3200, out, vary: false });
        this.fanfare([523, 659, 784, 1046], 0.065, 'triangle');
        this.killConfirm();
        this.playVoice('boss_interrupt', { urgent: true });
        break;
      }
      case 'shatterCrit': {
        // V48 满层破甲爆裂处决：钢甲裂解清脆爆鸣 + 穿透重锤
        const out = S(e.x, e.y);
        this.noise({ dur: 0.09, type: 'highpass', freq: 3400, gain: 0.44, out });
        this.tone({ freq: 1740, slideTo: 260, dur: 0.16, type: 'sawtooth', gain: 0.16, lp: 3800, out });
        this.thump(96, 0.22, 0.62, out, 0.01);
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.14);
        this.playVoice('shatter_crit');
        break;
      }
      case 'doctrineShift': {
        // V48 战役仁帅 vs 铁腕路线抉择专属仪式音效
        if (e.doctrine === 'guardian') {
          this.fanfare([523.25, 659.25, 783.99, 1046.5], 0.095, 'sine');
          this.tone({ freq: 261.6, dur: 0.55, type: 'triangle', gain: 0.14, vary: false });
          this.playVoice('doctrine_guardian', { urgent: true });
        } else {
          this.thump(62, 0.48, 0.85, this.sfxBus, 0);
          this.tone({ freq: 82.4, slideTo: 78, dur: 0.56, type: 'sawtooth', gain: 0.22, lp: 780, vary: false });
          this.tone({ freq: 123.5, slideTo: 118, dur: 0.48, type: 'sawtooth', gain: 0.14, delay: 0.06, lp: 1020, vary: false });
          this.noise({ dur: 0.12, type: 'bandpass', freq: 1650, gain: 0.34, delay: 0.02 });
          this.playVoice('doctrine_iron', { urgent: true });
        }
        break;
      }
      case 'retreatRepair': {
        // V48 一键伤撤指令：战术倒车双响哨 + 无线电回执
        const out = S(e.x, e.y);
        this.tone({ freq: 560, slideTo: 420, dur: 0.08, type: 'triangle', gain: 0.14, out, vary: false });
        this.tone({ freq: 560, slideTo: 420, dur: 0.09, type: 'triangle', gain: 0.14, delay: 0.11, out, vary: false });
        this.playVoice('retreat_repair', { urgent: true });
        break;
      }
      case 'autoMacro': {
        // V51 智能后勤副官开关确认音 + 语音播报
        const on = !!(e.on ?? e.enabled);
        this.tone({ freq: on ? 620 : 480, slideTo: on ? 940 : 320, dur: 0.12, type: 'triangle', gain: 0.13, vary: false });
        if (on) this.playVoice('auto_macro');
        break;
      }
      case 'suddenDeath': {
        // V51 7:00 决战超频阶段：低沉战角轰鸣 + 紧急 EVA 播报
        this.duckBuses(0.52, 0.62, 0.85, 0.5);
        this.thump(58, 0.65, 0.9, this.sfxBus, 0);
        this.tone({ freq: 92.5, slideTo: 110, dur: 0.85, type: 'sawtooth', gain: 0.22, lp: 900, vary: false });
        this.fanfare([392, 523.25, 659.25, 783.99], 0.075, 'triangle');
        this.eventHeat = 1.25;
        this.playVoice('sudden_death', { urgent: true });
        break;
      }
      case 'hijack': {
        // V52+V61 工程师破门劫车：实录液压破门 + 高压电磁覆写 + 策反和弦 + 语音播报
        const out = S(e.x, e.y);
        this.playSample('foley_mech', { out, gain: 0.88, rate: 1.06 });
        this.playSample('foley_electric', { out, gain: 0.76, delay: 0.06 });
        this.tone({ freq: 380, slideTo: 920, dur: 0.22, type: 'sawtooth', gain: 0.15, lp: 2800, out, vary: false });
        this.fanfare([523.25, 659.25, 783.99, 1046.5], 0.06, 'triangle');
        this.playVoice('veh_ready', { urgent: true });
        break;
      }
      case 'scrapUpgrade': {
        // V52+V61 战地废料吞噬改装：实录金属棘轮焊接 + 机械锁扣 + 升调能量强化音
        const out = S(e.x, e.y);
        this.playSample('foley_metal', { out, gain: 0.80, rate: e.level >= 2 ? 1.12 : 0.96 });
        this.playSample('foley_mech', { out, gain: 0.65, delay: 0.05 });
        const base = e.level >= 2 ? 660 : 520;
        this.tone({ freq: base, slideTo: base * 1.5, dur: 0.16, type: 'triangle', gain: 0.14, out, vary: false });
        this.tone({ freq: base * 1.5, dur: 0.12, type: 'sine', gain: 0.12, delay: 0.09, out, vary: false });
        break;
      }
      case 'overcharge': {
        // V61 英雄高压超频充能防御塔：实录高压电弧接入 + 上行谐振共鸣
        const out = S(e.x, e.y);
        this.playSample('foley_electric', { out, gain: 0.78, rate: 1.15 });
        this.tone({ freq: 320, slideTo: 880, dur: 0.24, type: 'triangle', gain: 0.14, out, vary: false });
        this.tone({ freq: 880, slideTo: 1320, dur: 0.18, type: 'sine', gain: 0.10, delay: 0.08, out, vary: false });
        break;
      }
      case 'aceBounty': {
        // V52+V61 猎头赏金 / 窃取敌库：实录赏金入库叮当 + 斩首 Boss 欢呼声 + 三连和弦
        const out = S(e.x, e.y);
        this.playSample('ui_coin', { out, gain: 0.84, rate: e.boss ? 1.08 : 1.0 });
        if (e.boss) this.playSample('foley_cheer', { out, gain: 0.62, delay: 0.12 });
        this.tone({ freq: 987.7, dur: 0.08, type: 'sine', gain: 0.13, out, vary: false });
        this.tone({ freq: 1318.5, dur: 0.09, type: 'sine', gain: 0.14, delay: 0.065, out, vary: false });
        this.tone({ freq: 1568.0, dur: 0.16, type: 'triangle', gain: 0.14, delay: 0.13, out, vary: false });
        break;
      }
      case 'weatherShift': {
        // V61 动态战场气象切换氛围音（暴雷骤雨 / 极寒风雪 / 云开雾散）
        const w = e.weather || 'clear';
        if (w === 'storm' || w === 'rain') {
          this.playSample('foley_thunder', { out: this.ambienceBus, gain: w === 'storm' ? 0.58 : 0.34, rate: 0.94 });
          this.whoosh(0.9, 680, 220, 0.22, this.ambienceBus, 0.05);
        } else if (w === 'snow') {
          this.whoosh(1.1, 1450, 520, 0.24, this.ambienceBus, 0.02);
          this.tone({ freq: 587.3, slideTo: 523.25, dur: 0.55, type: 'sine', gain: 0.05, out: this.ambienceBus, vary: false });
        } else {
          this.tone({ freq: 440, slideTo: 659.25, dur: 0.42, type: 'sine', gain: 0.055, out: this.ambienceBus, vary: false });
        }
        break;
      }
      case 'cameraFocus': {
        // V61 战役/高光镜头瞬切微战术雷达锁定扫频
        this.playSample('ui_click', { out: this.sfxBus, gain: 0.42, rate: 1.18 });
        this.whoosh(0.18, 420, 1680, 0.14, this.sfxBus, 0);
        break;
      }
      case 'suppressed': {
        const out = S(e.x, e.y);
        this.noise({ dur: 0.06, type: 'bandpass', freq: 2200, freqEnd: 900, gain: 0.16, out });
        break;
      }
      case 'powerToggle': {
        // V202: 专属电网断路器拉闸/复电涡轮拟音（不再借用维修焊枪电弧声）
        const out = e.x != null ? S(e.x, e.y) : this.sfxBus;
        if (e.on) {
          this.noise({ dur: 0.04, type: 'bandpass', freq: 1400, gain: 0.14, out });
          this.tone({ freq: 120, slideTo: 460, dur: 0.22, type: 'triangle', gain: 0.14, delay: 0.02, out, vary: false });
          this.tone({ freq: 660, dur: 0.08, type: 'sine', gain: 0.09, delay: 0.16, out, vary: false });
        } else {
          this.noise({ dur: 0.06, type: 'lowpass', freq: 920, gain: 0.18, out });
          this.tone({ freq: 310, slideTo: 82, dur: 0.24, type: 'sawtooth', gain: 0.13, lp: 960, out, vary: false });
        }
        break;
      }
      case 'prodHold': {
        // V202: 专属经典红警 ON HOLD 暂停（降调双音）/ 恢复（升调双音）提示音
        if (e.paused) {
          this.tone({ freq: 540, dur: 0.06, type: 'triangle', gain: 0.11, vary: false });
          this.tone({ freq: 360, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.06, vary: false });
        } else {
          this.tone({ freq: 380, dur: 0.06, type: 'triangle', gain: 0.11, vary: false });
          this.tone({ freq: 620, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.06, vary: false });
        }
        break;
      }
      case 'holdFire': {
        // V202: 静默停火保险锁（低沉扣锁）/ 恢复自由开火（清脆解锁）
        if (e.on) {
          this.noise({ dur: 0.025, type: 'bandpass', freq: 1600, gain: 0.10 });
          this.tone({ freq: 640, slideTo: 420, dur: 0.075, type: 'sine', gain: 0.09, vary: false });
        } else {
          this.noise({ dur: 0.025, type: 'highpass', freq: 2400, gain: 0.10 });
          this.tone({ freq: 480, slideTo: 840, dur: 0.075, type: 'triangle', gain: 0.10, vary: false });
        }
        break;
      }
      case 'unloadAt': {
        // V202: 两栖气垫登陆艇指定抢滩坐标确认鸣笛
        const out = e.x != null ? S(e.x, e.y) : this.sfxBus;
        this.tone({ freq: 240, slideTo: 340, dur: 0.14, type: 'triangle', gain: 0.13, out, vary: false });
        this.noise({ dur: 0.09, type: 'bandpass', freq: 1100, freqEnd: 520, gain: 0.12, delay: 0.04, out });
        break;
      }
      case 'bridgeCollapse': {
        // V212: 大桥钢桁架折断低吟 + 巨浪冲天水柱拍击
        const out = S(e.x, e.y);
        this.playSample('hit_metal', { out, gain: 0.86, rate: 0.68 });
        this.thump(48, 0.72, 0.94, out, 0);
        this.tone({ freq: 148, slideTo: 52, dur: 0.68, type: 'sawtooth', gain: 0.22, lp: 520, out, vary: false });
        this.whoosh(0.82, 260, 1450, 0.42, out, 0.12);
        this.noise({ dur: 0.65, type: 'bandpass', freq: 720, freqEnd: 280, gain: 0.34, delay: 0.18, out, pink: true });
        this.eventHeat = Math.min(1.25, this.eventHeat + 0.32);
        break;
      }
      case 'bridgeRepair': {
        // V212: 工程兵桥梁重建液压锁紧 + 气动焊枪嘶鸣 + 通车确认三和弦
        const out = S(e.x, e.y);
        this.playSample('foley_mech', { out, gain: 0.84, rate: 1.04 });
        this.playSample('foley_metal', { out, gain: 0.72, rate: 1.12, delay: 0.06 });
        this.noise({ dur: 0.24, type: 'bandpass', freq: 2200, freqEnd: 920, gain: 0.18, delay: 0.05, out });
        if (e.rebuilt) {
          this.tone({ freq: 440, dur: 0.09, type: 'triangle', gain: 0.13, delay: 0.10, out, vary: false });
          this.tone({ freq: 659.25, dur: 0.11, type: 'triangle', gain: 0.14, delay: 0.18, out, vary: false });
          this.tone({ freq: 880, dur: 0.18, type: 'sine', gain: 0.13, delay: 0.26, out, vary: false });
        }
        break;
      }
      case 'hvKill': {
        // V213: 高价值目标击毁微确认音（主力爆炸声由 boom/killConfirm 负责，此处仅追加清脆高音标记）
        if (e.killerSide && e.killerSide === this.humanSide) {
          this.tone({ freq: 1174.6, dur: 0.065, type: 'triangle', gain: 0.075, vary: false });
          this.tone({ freq: 1568.0, dur: 0.095, type: 'sine', gain: 0.07, delay: 0.055, vary: false });
        }
        break;
      }
      case 'win': this.jingle(true); this.playVoice('victory', { urgent: true }); break;
      case 'lose': this.jingle(false); this.playVoice('defeat', { urgent: true }); break;
    }
  }

  // ---------- V54 活体世界空间拟音（优先真实 CC0 实录 + 真人神经语音 + 真 3D 相机声像，无头自动降级） ----------
  playFoley(kind, { x = 48, y = 48, gain = 1, cam = null } = {}) {
    if (!this.ctx || this.settings.muted || (this.settings.sfx ?? 1) <= 0.04) return false;
    const now = this.ctx.currentTime;
    const key = `foley_${kind}`;
    if (now - (this.last[key] || 0) < 0.09) return false;
    this.last[key] = now;
    const g = Math.max(0.15, Math.min(1.2, gain));
    const out = this.spatial(x, y, cam || this.lastCam);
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
        if (this.playSample('foley_metal', { out, gain: 0.90 * g })) return true;
        this.tone({ freq: 420, slideTo: 240, dur: 0.09, type: 'square', gain: 0.09 * g, lp: 1800, out });
        this.noise({ dur: 0.05, type: 'highpass', freq: 2800, gain: 0.11 * g, out });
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


  static MELODY = synth.MELODY;

  // ---------- 程序化合成武器/爆炸/UI/自适应配乐子系统委托（src/audioSynth.js） ----------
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
