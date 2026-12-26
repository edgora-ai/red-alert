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

  // ---------- 全 27 种武器实录分层混音库（CC0 真实枪炮采样 + 瞬态/次声低频增厚 + 老兵/科技进化谐波） ----------
  bankShot(kind, out, vet = 0, techBoost = null) {
    const sampled = (id, opts) => this.playSample(id, { out, ...opts });
    switch (kind) {
      case 'ray': // 白隼双联弧光脉冲
        if (sampled('wpn_laser', { gain: 0.85, rate: 1.18 })) {
          this.tone({ freq: 1650, slideTo: 320, dur: 0.11, type: 'triangle', gain: 0.14, out });
        } else {
          this.tone({ freq: 1350, slideTo: 210, dur: .15, type: 'triangle', gain: .29, out });
          this.tone({ freq: 2300, slideTo: 420, dur: .09, gain: .085, delay: .03, out });
        }
        break;
      case 'mg': // 突击步枪：Warfork 实录机枪 + 枪机高频瞬态
        if (sampled('wpn_mg', { gain: 0.82, transientBoost: 0.18 })) {
          this.noise({ dur: 0.02, type: 'highpass', freq: 3800, gain: 0.16, out });
        } else {
          this.noise({ dur: 0.03, type: 'highpass', freq: 3200, gain: 0.42, out });
          this.noise({ dur: 0.048, type: 'bandpass', freq: 1550 + Math.random() * 480, gain: 0.48, out });
          this.noise({ dur: 0.032, type: 'bandpass', freq: 1250, gain: 0.30, out, delay: 0.048 });
        }
        break;
      case 'sniperW': // 反器材狙击：实录超音速裂空 + 胸腔膛压
        if (sampled('wpn_sniper', { gain: 0.96, transientBoost: 0.28 })) {
          this.thump(92, 0.16, 0.36, out, 0.005);
        } else {
          this.noise({ dur: 0.022, type: 'highpass', freq: 4800, gain: 0.62, out });
          this.noise({ dur: 0.095, type: 'bandpass', freq: 880, gain: 0.62, out });
          this.thump(98, 0.19, 0.56, out, 0.008);
          this.noise({ dur: 0.34, type: 'lowpass', freq: 480, gain: 0.22, out, delay: 0.05, pink: true });
        }
        break;
      case 'rpg': // 单兵火箭筒：实录火箭筒点火呼啸 + 筒尾闷冲
        if (sampled('wpn_rocket', { gain: 0.84, rate: 1.08 })) {
          this.thump(114, 0.14, 0.30, out);
        } else {
          this.thump(118, 0.14, 0.42, out);
          this.noise({ dur: 0.055, type: 'lowpass', freq: 1050, gain: 0.44, out });
          this.whoosh(0.32, 620, 2600, 0.48, out, 0.02);
        }
        break;
      case 'aamissile': // 便携防空导弹：实录火箭升空 + 导引头锁定高频
        if (sampled('wpn_rocket', { gain: 0.78, rate: 1.24 })) {
          this.tone({ freq: 1860, dur: 0.04, type: 'sine', gain: 0.08, out });
        } else {
          this.tone({ freq: 1820, dur: 0.04, type: 'sine', gain: 0.09, out });
          this.noise({ dur: 0.045, type: 'highpass', freq: 2200, gain: 0.35, out });
          this.whoosh(0.38, 920, 3600, 0.52, out, 0.02);
        }
        break;
      case 'samW': // 垂直发射防空导弹阵地
        if (sampled('wpn_rocket', { gain: 0.92, rate: 0.96, transientBoost: 0.2 })) {
          this.thump(84, 0.22, 0.44, out);
        } else {
          this.thump(86, 0.22, 0.62, out);
          this.noise({ dur: 0.06, type: 'bandpass', freq: 1400, gain: 0.48, out, delay: 0.02 });
          this.whoosh(0.46, 560, 3400, 0.56, out, 0.04);
        }
        break;
      case 'pods': // 浮空炮艇微导弹荚舱
        if (sampled('wpn_rocket', { gain: 0.68, rate: 1.32 })) {
          this.playSample('wpn_rocket', { out, gain: 0.56, rate: 1.38, delay: 0.07 });
        } else {
          for (let i = 0; i < 3; i++) this.whoosh(0.16, 1150, 3300, 0.34, out, i * 0.055);
        }
        break;
      case 'reaperW': // 死神无人机空地导弹
        if (sampled('wpn_rocket', { gain: 0.88, rate: 1.02 })) {
          this.thump(84, 0.22, 0.36, out, 0.02);
        } else {
          this.noise({ dur: 0.06, type: 'lowpass', freq: 820, gain: 0.5, out });
          this.whoosh(0.46, 440, 2300, 0.56, out);
          this.thump(84, 0.25, 0.52, out, 0.02);
        }
        break;
      case 'mlrsW': // 多管火箭炮齐射
        if (sampled('wpn_rocket', { gain: 0.88, rate: 0.94, transientBoost: 0.16 })) {
          this.playSample('wpn_rocket', { out, gain: 0.66, rate: 1.05, delay: 0.085 });
        } else {
          this.noise({ dur: 0.07, type: 'lowpass', freq: 920, gain: 0.52, out });
          this.whoosh(0.52, 480, 2500, 0.52, out);
          this.whoosh(0.42, 720, 2900, 0.36, out, 0.085);
        }
        break;
      case 'cruise': // 远程巡航导弹
        if (sampled('wpn_rocket', { gain: 0.96, rate: 0.78 })) {
          this.thump(64, 0.38, 0.52, out);
        } else {
          this.whoosh(0.72, 250, 1550, 0.56, out);
          this.thump(68, 0.38, 0.68, out);
        }
        break;
      case 'cannon': // 125mm 滑膛炮：多层实录主炮 + 胸腔次低音
        if (sampled('wpn_cannon', { gain: 0.98, transientBoost: 0.25 })) {
          this.thump(96, 0.26, 0.45, out);
        } else {
          this.noise({ dur: 0.022, type: 'highpass', freq: 3600, gain: 0.52, out });
          this.noise({ dur: 0.19, type: 'lowpass', freq: 920, freqEnd: 280, gain: 0.86, out, pink: true });
          this.thump(102, 0.32, 0.96, out);
          this.noise({ dur: 0.42, type: 'lowpass', freq: 210, gain: 0.24, out, delay: 0.1, pink: true });
        }
        break;
      case 'hcannon': // 152mm 重炮：厚重实录重炮 + 深沉次低冲击
        if (sampled('wpn_heavy_cannon', { gain: 1.05, transientBoost: 0.28 })) {
          this.thump(64, 0.42, 0.62, out);
        } else {
          this.noise({ dur: 0.026, type: 'highpass', freq: 2900, gain: 0.58, out });
          this.noise({ dur: 0.28, type: 'lowpass', freq: 640, freqEnd: 185, gain: 1.02, out, pink: true });
          this.thump(68, 0.48, 1.08, out);
          this.noise({ dur: 0.65, type: 'lowpass', freq: 175, gain: 0.32, out, delay: 0.12, pink: true });
        }
        break;
      case 'beam': // 极光粒子束
        if (sampled('wpn_laser', { gain: 0.88, rate: 0.92 })) {
          this.tone({ freq: 2400, dur: 0.22, type: 'sine', gain: 0.10, slideTo: 680, out });
        } else {
          this.zap(1550, 180, 0.22, 0.38, out);
          this.tone({ freq: 2650, dur: 0.25, type: 'sine', gain: 0.16, slideTo: 680, out });
        }
        break;
      case 'laserT': // 基地激光塔
        if (sampled('wpn_laser', { gain: 0.82, rate: 1.22 })) {
          this.tone({ freq: 3200, slideTo: 1200, dur: 0.08, type: 'sine', gain: 0.08, out });
        } else {
          this.zap(2350, 400, 0.12, 0.32, out);
          this.tone({ freq: 3400, slideTo: 1200, dur: 0.08, type: 'sine', gain: 0.1, out });
        }
        break;
      case 'railW': // 电磁轨道防御塔：充能攀升 + 实录电磁轨炮音爆
        if (sampled('wpn_railgun', { gain: 0.96, delay: 0.14, transientBoost: 0.25 })) {
          this.tone({ freq: 190, dur: 0.16, type: 'sawtooth', gain: 0.14, slideTo: 920, out, lp: 2800 });
          this.thump(76, 0.30, 0.48, out, 0.14);
        } else {
          this.tone({ freq: 165, dur: 0.30, type: 'sawtooth', gain: 0.17, slideTo: 860, out, lp: 2800 });
          this.noise({ dur: 0.10, type: 'highpass', freq: 2900, gain: 0.58, out, delay: 0.28 });
          this.noise({ dur: 0.06, type: 'bandpass', freq: 5200, gain: 0.36, out, delay: 0.30 });
          this.thump(82, 0.34, 0.88, out, 0.28);
        }
        break;
      case 'titanW': // 泰坦机甲双联重型电磁轨炮：震撼实录轨炮 + 超深次低音
        if (sampled('wpn_railgun', { gain: 1.06, rate: 0.88, transientBoost: 0.3 })) {
          this.thump(54, 0.42, 0.68, out, 0.01);
          this.tone({ freq: 210, slideTo: 980, dur: 0.09, type: 'sawtooth', gain: 0.12, out, lp: 3000 });
        } else {
          this.tone({ freq: 195, slideTo: 1180, dur: 0.13, type: 'sawtooth', gain: 0.20, out, lp: 3400 });
          this.noise({ dur: 0.045, type: 'highpass', freq: 3400, gain: 0.72, out, delay: 0.06 });
          this.thump(56, 0.44, 1.05, out, 0.06);
          this.tone({ freq: 1480, slideTo: 320, dur: 0.28, type: 'triangle', gain: 0.22, delay: 0.07, out });
          this.noise({ dur: 0.38, type: 'lowpass', freq: 380, freqEnd: 110, gain: 0.36, out, delay: 0.08, pink: true });
        }
        break;
      case 'teslaW': // 磁暴线圈：实录高压电弧爆裂 + 线圈聚能
        if (sampled('wpn_tesla', { gain: 0.96, delay: 0.08, transientBoost: 0.22 })) {
          this.tone({ freq: 78, dur: 0.14, type: 'sawtooth', gain: 0.18, slideTo: 640, out, lp: 2400 });
          this.thump(74, 0.22, 0.42, out, 0.08);
        } else {
          this.tone({ freq: 72, dur: 0.26, type: 'sawtooth', gain: 0.28, slideTo: 720, out, lp: 2600 });
          this.noise({ dur: 0.065, type: 'highpass', freq: 3300, gain: 0.58, out, delay: 0.24 });
          this.noise({ dur: 0.22, type: 'bandpass', freq: 1850 + Math.random() * 750, gain: 0.42, out, delay: 0.26 });
          this.thump(78, 0.26, 0.78, out, 0.25);
        }
        break;
      case 'prismW': // 光棱折射激光：实录光束 + 水晶双谐振折射
      case 'prismTowerW': // 光棱防御塔串联死光：高频棱镜谐振 + 聚焦能量轰鸣
        if (sampled('wpn_laser', { gain: 0.88, rate: 1.08 })) {
          this.playSample('foley_crystal', { out, gain: 0.42, rate: 1.25 });
          this.tone({ freq: 2960, slideTo: 1280, dur: 0.18, type: 'sine', gain: 0.09, out });
        } else {
          this.zap(2050, 380, 0.17, 0.34, out);
          this.tone({ freq: 2960, slideTo: 1180, dur: 0.22, type: 'sine', gain: 0.15, out });
          this.tone({ freq: 3920, slideTo: 1960, dur: 0.14, type: 'triangle', gain: 0.09, delay: 0.02, out });
        }
        break;
      case 'vanguardW': // 光棱指挥官聚焦光棱手炮
        if (sampled('wpn_laser', { gain: 0.90, rate: 1.24 })) {
          this.playSample('foley_crystal', { out, gain: 0.48, rate: 1.4 });
          this.thump(145, 0.12, 0.24, out);
        } else {
          this.zap(2420, 520, 0.14, 0.36, out);
          this.tone({ freq: 3320, slideTo: 1460, dur: 0.18, type: 'sine', gain: 0.16, out });
          this.tone({ freq: 4400, slideTo: 2200, dur: 0.12, type: 'triangle', gain: 0.10, delay: 0.025, out });
          this.thump(145, 0.12, 0.32, out);
        }
        break;
      case 'volkovW': // 磁暴突击英雄重型磁暴炮
        if (sampled('wpn_tesla', { gain: 1.02, rate: 0.92, transientBoost: 0.24 })) {
          this.thump(66, 0.24, 0.48, out);
        } else {
          this.tone({ freq: 88, dur: 0.20, type: 'sawtooth', gain: 0.30, slideTo: 860, out, lp: 2900 });
          this.noise({ dur: 0.055, type: 'highpass', freq: 3600, gain: 0.62, out, delay: 0.14 });
          this.thump(68, 0.28, 0.84, out, 0.15);
        }
        break;
      case 'teslaInfW': // V89 红军磁暴步兵便携电弧
        if (sampled('wpn_tesla', { gain: 0.84, rate: 1.18, transientBoost: 0.22 })) {
          this.thump(84, 0.20, 0.38, out);
        } else {
          this.tone({ freq: 112, dur: 0.18, type: 'sawtooth', gain: 0.28, slideTo: 880, out, lp: 2900 });
          this.noise({ dur: 0.05, type: 'highpass', freq: 3600, gain: 0.56, out, delay: 0.12 });
          this.thump(88, 0.22, 0.72, out, 0.12);
        }
        break;
      case 'droneClaw': // V89 恐怖自爆蜘蛛金属破甲钻爪撕咬
        this.noise({ dur: 0.09, type: 'bandpass', freq: 2400, freqEnd: 900, gain: 0.52, out });
        this.tone({ freq: 520, slideTo: 180, dur: 0.11, type: 'sawtooth', gain: 0.24, out, lp: 2600 });
        this.thump(130, 0.09, 0.36, out);
        break;
      case 'flameW': // 高压喷火器：实录喷火器轰鸣
        if (sampled('wpn_flame', { gain: 0.92 })) {
          this.thump(90, 0.16, 0.28, out);
        } else {
          this.noise({ dur: 0.34, type: 'bandpass', freq: 620, freqEnd: 1350, gain: 0.62, out, pink: true });
          this.noise({ dur: 0.24, type: 'highpass', freq: 1900, gain: 0.30, out, delay: 0.03 });
          this.thump(92, 0.18, 0.45, out);
        }
        break;
      case 'hoverMg': // 气垫登陆艇双联机炮
        if (sampled('wpn_mg', { gain: 0.78, rate: 1.12 })) {
          this.playSample('wpn_mg', { out, gain: 0.68, rate: 1.18, delay: 0.075 });
        } else {
          this.noise({ dur: 0.05, type: 'bandpass', freq: 2100, gain: 0.44, out });
          this.thump(145, 0.06, 0.32, out);
          this.noise({ dur: 0.05, type: 'bandpass', freq: 2250, gain: 0.40, out, delay: 0.075 });
          this.thump(150, 0.06, 0.28, out, 0.075);
        }
        break;
      case 'mirageW': // 幻影热能光束
        if (sampled('wpn_plasma', { gain: 0.88, rate: 0.84 })) {
          this.noise({ dur: 0.14, type: 'bandpass', freq: 2200, freqEnd: 900, gain: 0.24, out });
        } else {
          this.noise({ dur: 0.16, type: 'bandpass', freq: 2400, freqEnd: 950, gain: 0.48, out });
          this.tone({ freq: 1220, slideTo: 290, dur: 0.18, type: 'sawtooth', gain: 0.20, out, lp: 2400 });
          this.tone({ freq: 620, slideTo: 180, dur: 0.22, type: 'triangle', gain: 0.15, delay: 0.02, out });
        }
        break;
      case 'kirovW': // 基洛夫重型航弹投放
        if (sampled('foley_steam', { gain: 0.78, rate: 0.72 })) {
          this.whoosh(0.52, 360, 1450, 0.36, out, 0.06);
        } else {
          this.noise({ dur: 0.09, type: 'lowpass', freq: 580, gain: 0.52, out });
          this.whoosh(0.56, 360, 1550, 0.42, out, 0.05);
        }
        break;
      case 'apocW': // 天启双联导弹
        if (sampled('wpn_rocket', { gain: 0.92, rate: 0.88 })) {
          this.thump(84, 0.24, 0.46, out, 0.02);
        } else {
          this.noise({ dur: 0.05, type: 'lowpass', freq: 980, gain: 0.52, out });
          this.whoosh(0.40, 480, 2450, 0.52, out);
          this.thump(88, 0.24, 0.64, out, 0.02);
        }
        break;
      case 'droneW': // 航母自爆蜂群
        if (sampled('wpn_plasma', { gain: 0.72, rate: 1.38 })) {
          this.whoosh(0.28, 980, 2850, 0.30, out, 0.05);
        } else {
          for (let i = 0; i < 3; i++) this.whoosh(0.3, 920, 2850, 0.38, out, i * 0.085);
        }
        break;
      case 'plasmaW': // 浮空炮艇等离子重炮
        if (sampled('wpn_plasma', { gain: 0.94, rate: 0.86, transientBoost: 0.2 })) {
          this.thump(84, 0.24, 0.42, out);
        } else {
          this.tone({ freq: 94, dur: 0.32, type: 'sawtooth', gain: 0.38, slideTo: 36, out, lp: 1400 });
          this.noise({ dur: 0.20, type: 'bandpass', freq: 2300, freqEnd: 1100, gain: 0.36, out, delay: 0.02 });
        }
        break;
      default:
        this.noise({ dur: 0.12, type: 'lowpass', freq: 700, gain: 0.45, out });
    }

    // Lv3 精英王牌 & 科技进化听觉叠加：三星王牌火力更厚重带金鸣，科技武器带专属谐波
    if (vet >= 2) {
      this.thump(66, 0.20, 0.34, out, 0.01);
      this.tone({ freq: 1760, slideTo: 880, dur: 0.11, type: 'triangle', gain: 0.09, delay: 0.015, out });
    }
    if (techBoost === 'lens') {
      this.tone({ freq: 3520, slideTo: 2200, dur: 0.14, type: 'sine', gain: 0.08, delay: 0.02, out });
    } else if (techBoost === 'overload') {
      this.noise({ dur: 0.08, type: 'highpass', freq: 4200, gain: 0.32, delay: 0.28, out });
    } else if (techBoost === 'ap') {
      this.noise({ dur: 0.024, type: 'highpass', freq: 5200, gain: 0.22, out });
    }
  }

  // ---------- PR #13 分材质 + 分克制立体受击拟音（与 PR #12 视觉打击一一对应） ----------
  bankHitMat(e, out) {
    const isRicochet = (e.mult ?? 1) <= 0.5 && e.armor === 'heavy';
    const isBuilding = e.armor === 'building';
    const isCrit = (e.mult ?? 1) >= 1.2 || (e.vet || 0) >= 2;

    if (isRicochet) {
      // 重甲跳弹：Warfork 实录装甲跳弹金属嘶啸！
      if (!this.playSample(Math.random() < 0.5 ? 'hit_ricochet1' : 'hit_ricochet2', { out, gain: 0.85 })) {
        this.tone({ freq: 2950, slideTo: 2150, dur: 0.075, type: 'sine', gain: 0.18, out });
        this.tone({ freq: 2200, slideTo: 860, dur: 0.20, type: 'triangle', gain: 0.14, delay: 0.02, out, lp: 4200 });
        this.noise({ dur: 0.035, type: 'highpass', freq: 3800, gain: 0.22, out });
      }
    }
    if (e.comp) {
      // 复合装甲偏导：真实重金属撞击 + 电磁偏导微鸣
      this.playSample('hit_metal', { out, gain: 0.72, rate: 1.15 });
      this.tone({ freq: 1380, slideTo: 2740, dur: 0.11, type: 'sine', gain: 0.13, out });
    }
    if (isBuilding) {
      // 建筑混凝土受击：实录重击碎屑崩裂
      if (!this.playSample('hit_debris', { out, gain: 0.86, transientBoost: 0.18 })) {
        this.noise({ dur: 0.11, type: 'bandpass', freq: 680, freqEnd: 280, gain: 0.42, out, pink: true });
        this.thump(115, 0.14, 0.34, out);
        for (let i = 0; i < 3; i++) {
          this.noise({ dur: 0.055, type: 'bandpass', freq: 1150 + i * 380, gain: 0.18, out, delay: 0.06 + i * 0.055 });
        }
      }
    }
    if (isCrit) {
      // 克制破甲 / Lv3 王牌暴击：实录重甲撕裂 + 次低冲击
      if (this.playSample('hit_metal', { out, gain: 0.88, rate: 0.86, transientBoost: 0.22 })) {
        this.thump(132, 0.14, 0.36, out);
      } else {
        this.thump(140, 0.16, 0.46, out);
        this.noise({ dur: 0.065, type: 'bandpass', freq: 2100, gain: 0.34, out });
        this.tone({ freq: 1680, slideTo: 1260, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.015, out });
      }
    }
  }

  shieldHit(out) {
    // 能量护盾受击：实录力场震颤 + 相位波纹
    if (!this.playSample('hit_shield', { out, gain: 0.88 })) {
      this.tone({ freq: 920, slideTo: 520, dur: 0.16, type: 'sine', gain: 0.20, out });
      this.tone({ freq: 1840, slideTo: 1080, dur: 0.14, type: 'triangle', gain: 0.11, delay: 0.015, out });
      this.noise({ dur: 0.07, type: 'highpass', freq: 3400, gain: 0.14, out });
    }
  }

  // ---------- 闪电瞬裂 + 延迟立体声滚雷（实录电影级雷暴！） ----------
  thunder(out, x, y, cam) {
    const d = cam && typeof x === 'number' ? Math.hypot(x - cam.x, y - cam.y) : 14;
    const rollDelay = Math.min(0.42, 0.08 + d * 0.008);
    if (this.playSample('foley_thunder', { out, gain: 1.0, delay: rollDelay * 0.5 })) {
      this.playSample('foley_electric', { out, gain: 0.65 });
      return;
    }
    this.noise({ dur: 0.09, type: 'highpass', freq: 2600, gain: 0.56, out });
    this.tone({ freq: 220, slideTo: 48, dur: 0.22, type: 'sawtooth', gain: 0.26, out, lp: 900 });
    this.tone({ freq: 44, slideTo: 18, dur: 1.85, type: 'sine', gain: 0.72, delay: rollDelay, out });
    this.noise({ dur: 2.4, type: 'lowpass', freq: 260, freqEnd: 68, gain: 0.68, delay: rollDelay, out, pink: true });
    this.noise({ dur: 1.6, type: 'bandpass', freq: 160, freqEnd: 82, gain: 0.38, delay: rollDelay + 0.45, out, pink: true });
  }

  // ---------- 五级分层实录爆炸（核电熔毁 / 建筑坍塌 / 重坦殉爆 / 空军坠毁 / 武器弹头爆裂） ----------
  bankBoom(e, out) {
    const big = typeof e === 'boolean' ? e : !!e.big;
    const kind = typeof e === 'object' ? e.kind : null;
    const weapon = typeof e === 'object' ? e.weapon : null;

    if (kind === 'nuke') {
      this.duckBuses(0.24, 0.38, 1.0, 0.9);
      if (this.playSample('boom_nuke', { out, gain: 1.12, transientBoost: 0.25 })) {
        this.tone({ freq: 38, dur: 1.8, type: 'sine', gain: 0.78, slideTo: 16, out });
        return;
      }
      this.noise({ dur: 0.09, type: 'highpass', freq: 1900, gain: 0.92, out });
      this.noise({ dur: 1.25, type: 'lowpass', freq: 520, freqEnd: 85, gain: 1.15, out, pink: true });
      this.tone({ freq: 40, dur: 2.0, type: 'sine', gain: 1.12, slideTo: 15, out });
      this.noise({ dur: 2.9, type: 'lowpass', freq: 130, gain: 0.48, out, delay: 0.2, pink: true });
      return;
    }

    if (big) {
      this.duckBuses(0.38, 0.55, 0.45, 0.6);
      if (this.playSample('boom_big', { out, gain: 1.02, transientBoost: 0.24 })) {
        this.tone({ freq: 54, dur: 0.72, type: 'sine', gain: 0.56, slideTo: 22, out });
        if (kind === 'heavyTank') {
          this.playSample('foley_metal', { out, gain: 0.65, delay: 0.22, rate: 0.85 });
        } else if (kind === 'building') {
          this.playSample('hit_debris', { out, gain: 0.82, delay: 0.18, rate: 0.78 });
          this.playSample('hit_debris', { out, gain: 0.55, delay: 0.38, rate: 0.94 });
        }
        return;
      }
      this.noise({ dur: 0.05, type: 'highpass', freq: 2600, gain: 0.64, out });
      this.noise({ dur: 0.56, type: 'lowpass', freq: 620, freqEnd: 130, gain: 0.98, out, pink: true });
      this.tone({ freq: 56, dur: 0.92, type: 'sine', gain: 0.94, slideTo: 22, out });
      this.noise({ dur: 1.85, type: 'lowpass', freq: 145, gain: 0.32, out, delay: 0.14, pink: true });

      if (kind === 'heavyTank') {
        this.noise({ dur: 0.22, type: 'bandpass', freq: 1850, freqEnd: 750, gain: 0.42, out, delay: 0.14 });
        this.tone({ freq: 1420, slideTo: 780, dur: 0.14, type: 'triangle', gain: 0.16, out, delay: 0.32 });
        this.tone({ freq: 980, slideTo: 540, dur: 0.18, type: 'sine', gain: 0.12, out, delay: 0.48 });
      } else if (kind === 'building') {
        this.tone({ freq: 48, slideTo: 20, dur: 1.35, type: 'triangle', gain: 0.46, out, delay: 0.16, lp: 280 });
        for (let i = 0; i < 5; i++) {
          this.noise({ dur: 0.12, type: 'bandpass', freq: 650 + i * 240, gain: 0.24, out, delay: 0.18 + i * 0.12, pink: true });
        }
      } else if (kind === 'air') {
        this.tone({ freq: 1280, slideTo: 240, dur: 0.42, type: 'sawtooth', gain: 0.18, out, lp: 2400 });
        this.noise({ dur: 0.42, type: 'bandpass', freq: 1200, freqEnd: 320, gain: 0.45, out, delay: 0.18 });
      } else {
        for (let i = 0; i < 4; i++) {
          this.noise({ dur: 0.05 + Math.random() * 0.05, type: 'bandpass', freq: 900 + Math.random() * 1400, gain: 0.22, out, delay: 0.16 + Math.random() * 0.45 });
        }
      }
      return;
    }

    // 中小型命中爆炸优先实录分层采样
    if (weapon === 'plasmaW') {
      if (this.playSample('boom_small', { out, gain: 0.72, rate: 1.24 })) return;
      this.tone({ freq: 640, slideTo: 120, dur: 0.24, type: 'sawtooth', gain: 0.26, out, lp: 1800 });
      this.noise({ dur: 0.16, type: 'bandpass', freq: 2400, gain: 0.34, out });
    } else if (weapon === 'railW' || weapon === 'titanW') {
      if (this.playSample('boom_med', { out, gain: 0.86, rate: 1.08, transientBoost: 0.2 })) return;
      this.noise({ dur: 0.04, type: 'highpass', freq: 3800, gain: 0.50, out });
      this.thump(94, 0.28, 0.72, out);
    } else {
      if (this.playSample('boom_small', { out, gain: 0.82, transientBoost: 0.18 })) return;
      this.noise({ dur: 0.038, type: 'highpass', freq: 3200, gain: 0.35, out });
      this.noise({ dur: 0.30, type: 'lowpass', freq: 800, freqEnd: 250, gain: 0.70, out, pink: true });
      this.tone({ freq: 105, dur: 0.26, type: 'sine', gain: 0.58, slideTo: 38, out });
    }
  }

  // ---------- 战地人物无线电（分阵营/情绪频段静噪 + 语音协同） ----------
  characterRadio(e = {}) {
    if (!this.ctx || this.settings.muted || this.settings.sfx <= 0.04) return false;
    const now = performance.now();
    const tone = e.tone || 'ally';
    const speaker = e.speaker || 'armor';
    const minGap = tone === 'danger' ? 750 : 1500;
    if (now - (this.last.charRadio || 0) < minGap) return false;
    this.last.charRadio = now;
    // 开启军用对讲机 PTT 静噪并温和压低音乐/环境底噪
    this.radioSquelch(true, 0);
    this.duckBuses(0.76, 0.82, 0.55, 0.45);
    if (speaker === 'enemy') {
      // 敌军将领加密干扰电台：低沉锯齿调制 + 频段杂音
      this.tone({ freq: 265, slideTo: 192, dur: 0.14, type: 'sawtooth', gain: 0.11, delay: 0.03, lp: 1350, vary: false });
      this.tone({ freq: 215, slideTo: 165, dur: 0.16, type: 'sawtooth', gain: 0.10, delay: 0.16, lp: 1200, vary: false });
      this.noise({ dur: 0.09, type: 'bandpass', freq: 1450, gain: 0.08, delay: 0.24 });
    } else if (tone === 'danger') {
      // 战友阵亡 / 怒火激昂：紧张小二度急促电台脉冲 + 低频心跳重音
      this.tone({ freq: 98, slideTo: 72, dur: 0.24, type: 'sine', gain: 0.16, delay: 0.02, vary: false });
      this.tone({ freq: 523, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.03, lp: 2400, vary: false });
      this.tone({ freq: 494, dur: 0.15, type: 'triangle', gain: 0.11, delay: 0.13, lp: 2100, vary: false });
    } else if (tone === 'gold') {
      // 王牌授勋 / 生死羁绊 / 奇迹生还：温暖荣誉电台三和弦
      this.tone({ freq: 587, dur: 0.08, type: 'triangle', gain: 0.10, delay: 0.03, lp: 3000, vary: false });
      this.tone({ freq: 740, dur: 0.09, type: 'triangle', gain: 0.10, delay: 0.11, lp: 3200, vary: false });
      this.tone({ freq: 880, dur: 0.16, type: 'sine', gain: 0.11, delay: 0.19, lp: 3400, vary: false });
    } else {
      // 英雄/装甲/步兵战地汇报：清脆双滴战术握手
      this.tone({ freq: 880, dur: 0.065, type: 'triangle', gain: 0.09, delay: 0.03, lp: 3100, vary: false });
      this.tone({ freq: 1175, dur: 0.10, type: 'sine', gain: 0.085, delay: 0.10, lp: 3400, vary: false });
    }
    this.radioSquelch(false, 0.34);
    if (e.voiceId) this.playVoice(e.voiceId, { urgent: tone === 'danger' });
    return true;
  }

  // ---------- 剧情演出 / EVA 全息通讯 / Boss 红警 / 战术触感 ----------
  evaComms(tone = 'ally') {
    // 无线电静噪打开 → 加密战术握手和弦 → 轻微尾噪关闭
    this.noise({ dur: 0.026, type: 'bandpass', freq: 2400, gain: 0.12 });
    if (tone === 'danger') {
      this.tone({ freq: 440, dur: 0.11, type: 'sawtooth', gain: 0.12, delay: 0.03, lp: 1800, vary: false });
      this.tone({ freq: 311, dur: 0.18, type: 'sawtooth', gain: 0.13, delay: 0.15, lp: 1600, vary: false });
      this.noise({ dur: 0.08, type: 'bandpass', freq: 1700, gain: 0.09, delay: 0.24 });
    } else if (tone === 'gold') {
      this.fanfare([523, 659, 784, 1046], 0.11, 'triangle');
    } else {
      this.tone({ freq: 587, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.03, lp: 3200, vary: false });
      this.tone({ freq: 880, dur: 0.11, type: 'triangle', gain: 0.11, delay: 0.11, lp: 3400, vary: false });
      this.tone({ freq: 1175, dur: 0.15, type: 'sine', gain: 0.08, delay: 0.19, vary: false });
    }
    this.noise({ dur: 0.022, type: 'bandpass', freq: 2600, gain: 0.07, delay: 0.34 });
  }

  bossAlert(out) {
    // 电影级真实管弦铜管号角 (ui_horn) + 战鼓重击 + 红警雷达脉动
    this.duckBuses(0.42, 0.52, 0.9, 0.75);
    this.playSample('ui_horn', { out: this.sfxBus, gain: 0.92, rate: 0.86 });
    this.playSample('drum_tom', { out: this.sfxBus, gain: 0.82 });
    this.tone({ freq: 55, slideTo: 51, dur: 1.05, type: 'sawtooth', gain: 0.20, lp: 520, vary: false });
    this.strikeSiren(out);
  }

  dramaBanner(level = 'info') {
    // 若刚播放过 EVA 或 BossAlert 则不再重复轰响，保持听感清爽
    const now = performance.now();
    if (now - (this.last.eva || 0) < 350 || now - (this.last.bossAlert || 0) < 600) return;
    if (level === 'danger') {
      this.tone({ freq: 110, slideTo: 78, dur: 0.45, type: 'sawtooth', gain: 0.16, lp: 920, vary: false });
      this.tone({ freq: 622, dur: 0.14, type: 'square', gain: 0.09, delay: 0.04, lp: 2000, vary: false });
    } else if (level === 'gold') {
      this.fanfare([587, 740, 880, 1175], 0.10, 'triangle');
    } else {
      this.tone({ freq: 440, dur: 0.09, type: 'triangle', gain: 0.10, vary: false });
      this.tone({ freq: 659, dur: 0.14, type: 'sine', gain: 0.09, delay: 0.09, vary: false });
    }
  }

  objectivePing() {
    const now = performance.now();
    if (now - (this.last.eva || 0) < 350) return;
    this.tone({ freq: 740, dur: 0.07, type: 'sine', gain: 0.09, vary: false });
    this.tone({ freq: 1108, dur: 0.12, type: 'sine', gain: 0.08, delay: 0.08, vary: false });
  }

  comboChime(tier = 1) {
    // 连杀悬赏递进音阶（从双杀到 7 连杀逐级扬升，清脆带赏金金属感）
    const base = [587, 659, 784, 880, 1046][Math.min(4, Math.max(0, tier - 1))];
    this.tone({ freq: base, dur: 0.09, type: 'triangle', gain: 0.13, vary: false });
    this.tone({ freq: base * 1.25, dur: 0.11, type: 'triangle', gain: 0.12, delay: 0.055, vary: false });
    if (tier >= 3) {
      this.tone({ freq: base * 1.5, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.11, vary: false });
    }
  }

  surgeActivate(out) {
    // 战术狂热激活：震撼号角和弦 + 低频能量爆发 + 高频超频扫频
    this.duckBuses(0.55, 0.55, 0.5, 0.55);
    this.thump(74, 0.55, 0.85, out);
    this.whoosh(0.58, 320, 3400, 0.52, out);
    for (const [f, d] of [[262, 0], [330, 0.04], [392, 0.08], [523, 0.12]]) {
      this.tone({ freq: f, dur: 0.52, type: 'sawtooth', gain: 0.12, delay: d, lp: 2800, vary: false });
    }
  }

  choicePrompt() {
    this.tone({ freq: 660, dur: 0.08, type: 'triangle', gain: 0.10, vary: false });
    this.tone({ freq: 880, dur: 0.09, type: 'triangle', gain: 0.10, delay: 0.07, vary: false });
    this.tone({ freq: 1320, dur: 0.15, type: 'sine', gain: 0.09, delay: 0.14, vary: false });
  }

  // ---------- UI / 7 大兵种机械质感拟音 ----------
  ack(freq, dur, gain, heavy = false, isMove = false, unitClass = null) {
    // 无线电按键微触 + 战术确认音
    this.noise({ dur: 0.016, type: 'bandpass', freq: heavy ? 2200 : 3500, gain: gain * 0.72 });
    this.tone({ freq, dur, type: 'triangle', gain: gain * 1.05, lp: heavy ? 2400 : 3800, vary: false });
    this.tone({ freq: freq * (isMove ? 1.33 : 1.5), dur: dur + 0.035, type: 'sine', gain: gain * 0.68, delay: dur * 0.48, vary: false });

    // 按兵种注入独特机械触感（让步兵、装甲、重坦、泰坦、光棱、空军与工程兵手感完全分层）
    if (unitClass === 'titan') {
      // 泰坦重型机甲：液压伺服拉升 + 低频核反应堆共振 + 金属关节锁扣
      this.tone({ freq: isMove ? 240 : 310, slideTo: isMove ? 520 : 210, dur: 0.15, type: 'triangle', gain: gain * 1.05, lp: 1800, vary: false });
      this.tone({ freq: 56, slideTo: 42, dur: 0.18, type: 'sine', gain: gain * 1.1, vary: false });
      this.noise({ dur: 0.04, type: 'bandpass', freq: 1450, gain: gain * 0.85, delay: 0.06 });
    } else if (unitClass === 'heavy') {
      // 天启/暴君/基地车/基洛夫：双涡轮柴油轰鸣 + 重型气动离合器咬合
      this.tone({ freq: isMove ? 52 : 68, slideTo: isMove ? 96 : 54, dur: 0.17, type: 'sawtooth', gain: gain * 0.92, lp: 340, vary: false });
      this.noise({ dur: 0.055, type: 'lowpass', freq: 480, gain: gain * 0.9, delay: 0.03, pink: true });
    } else if (unitClass === 'tank') {
      // 主战坦克：柴油增压响应 + 炮塔闭锁清脆微响
      this.tone({ freq: isMove ? 78 : 96, slideTo: isMove ? 128 : 74, dur: 0.11, type: 'sawtooth', gain: gain * 0.68, lp: 420, vary: false });
      if (isMove) this.noise({ dur: 0.04, type: 'bandpass', freq: 920, gain: gain * 0.62, delay: 0.02 });
    } else if (unitClass === 'prism') {
      // 光棱/幻影/磁暴：高能棱镜晶格电容谐振
      this.tone({ freq: isMove ? 1180 : 1480, slideTo: isMove ? 1760 : 1120, dur: 0.11, type: 'sine', gain: gain * 0.72, vary: false });
      this.tone({ freq: 590, slideTo: 880, dur: 0.09, type: 'triangle', gain: gain * 0.45, delay: 0.02, vary: false });
    } else if (unitClass === 'air') {
      // 白隼/炮艇/陨星航母：涡扇加力喷流扫频 + 驾驶舱雷达锁定音
      this.whoosh(0.14, isMove ? 520 : 1400, isMove ? 2600 : 720, gain * 1.15, null, 0.01);
      this.tone({ freq: 1620, dur: 0.04, type: 'sine', gain: gain * 0.52, delay: 0.025, vary: false });
    } else if (unitClass === 'inf' || unitClass === 'eng') {
      // 步兵/工程兵：战术对讲机微静噪 + 军靴/工具包轻触拟音
      this.noise({ dur: 0.028, type: 'highpass', freq: 2900, gain: gain * 0.58, delay: 0.012 });
      if (isMove) this.noise({ dur: 0.035, type: 'bandpass', freq: 1350, gain: gain * 0.52, delay: 0.045, pink: true });
    } else if (heavy && isMove) {
      this.tone({ freq: 92, slideTo: 64, dur: 0.09, type: 'sawtooth', gain: gain * 0.55, lp: 320, vary: false });
    }
  }

  buildStart(kind = 'building') {
    if (kind === 'tech') {
      // 科技研发启动：全息数据链路加密握手
      this.tone({ freq: 660, dur: 0.06, type: 'triangle', gain: 0.09, vary: false });
      this.tone({ freq: 990, dur: 0.08, type: 'sine', gain: 0.08, delay: 0.055, vary: false });
      this.tone({ freq: 1320, dur: 0.10, type: 'sine', gain: 0.07, delay: 0.11, vary: false });
    } else if (kind === 'building') {
      // 建筑开工：蓝图锁定 + 焊接电弧微鸣
      this.tone({ freq: 440, slideTo: 660, dur: 0.07, type: 'triangle', gain: 0.10, vary: false });
      this.noise({ dur: 0.075, type: 'bandpass', freq: 3100, gain: 0.07, delay: 0.045 });
      this.tone({ freq: 210, slideTo: 165, dur: 0.09, type: 'sawtooth', gain: 0.06, delay: 0.05, lp: 720, vary: false });
    } else {
      // 兵营/工厂排产：气动流水线落锁
      this.noise({ dur: 0.025, type: 'bandpass', freq: 2100, gain: 0.08 });
      this.tone({ freq: 330, slideTo: 495, dur: 0.065, type: 'triangle', gain: 0.09, vary: false });
    }
  }

  sell(out) {
    // 建筑回收：液压折叠卸压 + 钢梁双连棘轮扳手 + 资金入账叮当
    this.tone({ freq: 460, slideTo: 145, dur: 0.24, type: 'sawtooth', gain: 0.18, out, lp: 1400, vary: false });
    this.noise({ dur: 0.18, type: 'bandpass', freq: 1150, freqEnd: 420, gain: 0.34, out, pink: true });
    this.tone({ freq: 1280, slideTo: 720, dur: 0.055, type: 'triangle', gain: 0.14, delay: 0.09, out, vary: false });
    this.tone({ freq: 1560, slideTo: 920, dur: 0.06, type: 'triangle', gain: 0.13, delay: 0.17, out, vary: false });
    this.tone({ freq: 1480, dur: 0.07, type: 'square', gain: 0.06, delay: 0.23, out, vary: false });
    this.tone({ freq: 2217, dur: 0.11, type: 'sine', gain: 0.07, delay: 0.29, out, vary: false });
  }

  repair(on = true, out) {
    // 建筑挂机维修：棘轮夹紧 + 焊枪电弧起火 / 关闭泄压
    if (on) {
      this.tone({ freq: 520, slideTo: 880, dur: 0.07, type: 'triangle', gain: 0.11, out, vary: false });
      this.noise({ dur: 0.09, type: 'highpass', freq: 3400, gain: 0.14, delay: 0.05, out });
      this.tone({ freq: 1120, dur: 0.05, type: 'sawtooth', gain: 0.06, delay: 0.06, out, lp: 2800 });
    } else {
      this.tone({ freq: 620, slideTo: 310, dur: 0.09, type: 'triangle', gain: 0.08, out, vary: false });
      this.noise({ dur: 0.05, type: 'bandpass', freq: 1800, gain: 0.08, delay: 0.03, out });
    }
  }

  ready(kind = 'building') {
    if (kind === 'veh') {
      this.tone({ freq: 196, dur: 0.12, type: 'triangle', gain: 0.13, vary: false });
      this.tone({ freq: 262, dur: 0.18, type: 'triangle', gain: 0.13, delay: 0.1, vary: false });
      this.noise({ dur: 0.06, type: 'bandpass', freq: 1200, gain: 0.08, delay: 0.14 });
    } else if (kind === 'inf') {
      this.tone({ freq: 660, dur: 0.15, type: 'sine', gain: 0.12, slideTo: 990, vary: false });
      this.tone({ freq: 1320, dur: 0.14, type: 'sine', gain: 0.06, delay: 0.12, vary: false });
    } else {
      this.tone({ freq: 660, dur: 0.1, type: 'triangle', gain: 0.14, vary: false });
      this.tone({ freq: 990, dur: 0.16, type: 'triangle', gain: 0.14, delay: 0.09, vary: false });
      this.tone({ freq: 1320, dur: 0.2, type: 'sine', gain: 0.08, delay: 0.16, vary: false });
    }
  }

  techDone() {
    this.fanfare([440, 554, 659, 880], 0.15, 'sawtooth');
  }

  error() {
    this.tone({ freq: 150, dur: 0.09, type: 'square', gain: 0.1, vary: false });
    this.tone({ freq: 120, dur: 0.14, type: 'square', gain: 0.1, delay: 0.1, vary: false });
  }

  coin(out) {
    if (this.playSample('ui_coin', { out, gain: 0.85 })) return;
    const v = 0.98 + Math.random() * 0.04;
    this.tone({ freq: 1245 * v, dur: 0.07, type: 'square', gain: 0.07, out, vary: false });
    this.tone({ freq: 1865 * v, dur: 0.1, type: 'square', gain: 0.06, out, delay: 0.06, vary: false });
    for (let i = 0; i < 3; i++) {
      this.noise({ dur: 0.05, type: 'bandpass', freq: 900 + Math.random() * 900, gain: 0.1, out, delay: 0.05 + i * 0.07 });
    }
  }

  place(out) {
    // 建筑重落定锚：混凝土基座闷撞 + 气动支腿嘶鸣 + 焊接完工双音
    this.noise({ dur: 0.26, type: 'lowpass', freq: 420, freqEnd: 110, gain: 0.68, out, pink: true });
    this.tone({ freq: 148, dur: 0.25, type: 'sine', gain: 0.46, slideTo: 48, out });
    this.noise({ dur: 0.09, type: 'bandpass', freq: 2900, freqEnd: 1100, gain: 0.18, out, delay: 0.09 });
    this.noise({ dur: 0.04, type: 'highpass', freq: 3600, gain: 0.20, out, delay: 0.16 });
    this.tone({ freq: 480, dur: 0.10, type: 'triangle', gain: 0.11, out, delay: 0.17, vary: false });
    this.tone({ freq: 720, dur: 0.15, type: 'sine', gain: 0.09, out, delay: 0.23, vary: false });
  }

  promote(level = 1) {
    if (level >= 2) {
      // Lv3 精英王牌晋升：宏大五音凯旋号角 + 能量微光 + 低频厚重托底
      this.fanfare([523, 659, 784, 1046, 1318], 0.16, 'sawtooth');
      this.tone({ freq: 131, dur: 0.72, type: 'triangle', gain: 0.20, delay: 0.04, vary: false });
      this.noise({ dur: 0.36, type: 'highpass', freq: 4800, gain: 0.11, delay: 0.15 });
    } else {
      // Lv2 老兵晋升：利落三音上行号角
      this.fanfare([587, 740, 880], 0.14, 'sawtooth');
      this.noise({ dur: 0.24, type: 'highpass', freq: 5000, gain: 0.08, delay: 0.1 });
    }
  }

  klaxon(out) {
    for (let i = 0; i < 3; i++) {
      this.tone({ freq: i % 2 ? 466 : 622, dur: 0.16, type: 'square', gain: 0.13, delay: i * 0.17, vary: false, lp: 2200, out });
    }
  }

  superCharge(out, kind = 'ion') {
    if (kind === 'nuke') {
      this.tone({ freq: 72, dur: 1.5, type: 'sawtooth', gain: 0.22, slideTo: 42, out, lp: 720 });
      this.whoosh(1.5, 220, 1900, 0.48, out);
      this.tone({ freq: 520, dur: 0.25, type: 'square', gain: 0.11, slideTo: 380, out, lp: 1800 });
      this.tone({ freq: 520, dur: 0.25, type: 'square', gain: 0.11, slideTo: 380, delay: 0.35, out, lp: 1800 });
      return;
    }
    this.tone({ freq: 80, dur: 1.6, type: 'sawtooth', gain: 0.14, slideTo: 980, out, lp: 2600 });
    this.tone({ freq: 130, dur: 1.6, type: 'sine', gain: 0.11, slideTo: 1480, out });
    this.noise({ dur: 1.7, type: 'bandpass', freq: 3200, gain: 0.09, out });
  }

  superBoom(out, kind = 'ion') {
    this.duckBuses(0.24, 0.32, 1.15, 0.9);
    if (kind === 'nuke') {
      // V61 核爆超武：优先叠加工作室实录核爆母带 + 深潜超低冲击波
      this.playSample('boom_nuke', { out, gain: 1.15, transientBoost: 0.26 });
      this.playSample('hit_debris', { out, gain: 0.72, delay: 0.24, rate: 0.78 });
      this.tone({ freq: 38, dur: 2.1, type: 'sine', gain: 0.92, slideTo: 14, out });
      this.noise({ dur: 2.8, type: 'lowpass', freq: 135, gain: 0.42, out, delay: 0.22, pink: true });
      return;
    }
    // V61 蓝军天基离子炮：实录高压电弧爆裂 + 重型爆炸低频 + 轨道光束冲击
    this.playSample('wpn_tesla', { out, gain: 0.96, rate: 0.74, transientBoost: 0.24 });
    this.playSample('boom_big', { out, gain: 1.02, rate: 0.86, delay: 0.04 });
    this.tone({ freq: 1850, dur: 0.45, type: 'sawtooth', gain: 0.22, slideTo: 160, out, lp: 3800 });
    this.tone({ freq: 48, dur: 1.5, type: 'sine', gain: 0.88, slideTo: 18, out });
    this.noise({ dur: 2.2, type: 'lowpass', freq: 150, gain: 0.34, out, delay: 0.18, pink: true });
  }

  strikeSiren(out) {
    this.tone({ freq: 620, dur: 0.24, type: 'square', gain: 0.075, slideTo: 980, out, lp: 2200, vary: false });
    this.tone({ freq: 980, dur: 0.24, type: 'square', gain: 0.075, slideTo: 620, out, lp: 2200, delay: 0.24, vary: false });
  }

  killConfirm() {
    if (this.playSample('kill_confirm', { out: this.sfxBus, gain: 0.72 })) return;
    this.tone({ freq: 1320, dur: 0.05, type: 'triangle', gain: 0.09, vary: false, lp: 4000 });
    this.tone({ freq: 880, dur: 0.07, type: 'triangle', gain: 0.07, delay: 0.05, vary: false, lp: 4000 });
    this.noise({ dur: 0.02, type: 'highpass', freq: 4500, gain: 0.05, delay: 0.11 });
  }

  lowPowerAlarm() {
    for (let i = 0; i < 2; i++) {
      this.tone({ freq: i % 2 ? 220 : 165, dur: 0.28, type: 'square', gain: 0.075, lp: 900, delay: i * 0.3, vary: false });
    }
  }

  fanfare(notes, dur, type) {
    notes.forEach((f, i) => this.tone({ freq: f, dur, type, gain: 0.12, delay: i * 0.095, vary: false, lp: 3200 }));
  }

  jingle(win) {
    if (win) {
      this.playSample('ui_horn', { out: this.sfxBus, gain: 0.88, rate: 1.0 });
      this.fanfare([523, 659, 784, 1046, 1318], 0.3, 'triangle');
      [523, 659, 784].forEach(f => this.tone({ freq: f, dur: 1.6, type: 'sine', gain: 0.05, delay: 0.5, vary: false }));
    } else {
      this.playSample('drum_tom', { out: this.sfxBus, gain: 0.78, rate: 0.82 });
      this.fanfare([392, 330, 262, 196], 0.4, 'triangle');
      this.tone({ freq: 98, dur: 2.0, type: 'sine', gain: 0.09, delay: 0.3, vary: false });
    }
  }

  // ---------- 合成器原语 ----------
  tone({ freq, dur, type = 'sine', gain = 0.1, slideTo = null, delay = 0, out = null, lp = null, vary = true }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    if (vary) freq *= 0.94 + Math.random() * 0.12;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain * (vary ? 0.85 + Math.random() * 0.3 : 1), t0 + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    let node = osc;
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = lp;
      osc.connect(f); node = f;
    }
    node.connect(g).connect(out || this.sfxBus);
    osc.start(t0); osc.stop(t0 + dur + 0.08);
  }

  noise({ dur, type = 'lowpass', freq = 800, freqEnd = null, gain = 0.15, delay = 0, out = null, pink = false }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = (pink && this.pinkBuf) ? this.pinkBuf : this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(20, freq * (0.9 + Math.random() * 0.2)), t0);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    filter.Q.value = type === 'bandpass' ? 1.1 : 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain * (0.85 + Math.random() * 0.3), t0 + dur * 0.12);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(filter).connect(g).connect(out || this.sfxBus);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  thump(f0, dur, vol, out, delay = 0) {
    this.tone({ freq: f0, dur, type: 'sine', gain: vol, slideTo: Math.max(20, f0 * 0.35), delay, out });
  }
  whoosh(dur, f0, f1, vol, out, delay = 0) {
    this.noise({ dur, type: 'bandpass', freq: f0, freqEnd: f1, gain: vol, delay, out });
  }
  zap(f0, f1, dur, vol, out) {
    this.tone({ freq: f0, dur, type: 'sawtooth', gain: vol, slideTo: f1, out, lp: 3200 });
  }

  // ---------- 三通道实时环境声景底噪（风场 + 动态雨幕 + 瀑布/河道水声） ----------
  startAmbience() {
    const ctx = this.ctx;
    const loopBed = (buf, filterType, freq, q, initGain, rate = 1) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = initGain;
      src.connect(filter).connect(g).connect(this.ambienceBus);
      src.start();
      return { src, filter, gain: g };
    };

    const wind = loopBed(this.pinkBuf, 'lowpass', 320, 0.55, 0.036, 0.92);
    // 轻柔风力呼吸 LFO
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.085;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.012;
    lfo.connect(lfoG).connect(wind.gain.gain);
    lfo.start();

    const rainBody = loopBed(this.pinkBuf, 'bandpass', 1120, 0.7, 0.0001, 1.08);
    const rainDrop = loopBed(this.noiseBuf, 'highpass', 2750, 0.5, 0.0001, 1.0);
    const waterBody = loopBed(this.pinkBuf, 'bandpass', 540, 0.65, 0.0001, 0.96);
    const waterFoam = loopBed(this.noiseBuf, 'highpass', 2250, 0.55, 0.0001, 1.04);

    this.ambience = {
      windFilter: wind.filter,
      windGain: wind.gain,
      rainBodyGain: rainBody.gain,
      rainDropGain: rainDrop.gain,
      waterBodyGain: waterBody.gain,
      waterFoamGain: waterFoam.gain,
    };
  }

  // ---------- 自适应场景染色配乐 v3：8 小节乐段编曲 ----------
  scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.settings.muted || this.settings.music <= 0) {
      this.nextStepT = ctx.currentTime;
      return;
    }
    const spb = 60 / this.bpm / 4;
    const ahead = ctx.currentTime + 0.3;
    if (this.nextStepT < ctx.currentTime - 0.5) this.nextStepT = ctx.currentTime;
    while (this.nextStepT < ahead) {
      this.step16(this.step, this.nextStepT);
      this.nextStepT += spb;
      this.step++;
    }
  }

  static MELODY = [
    0, -1, -1, 2, 3, -1, 2, -1, 0, -1, -1, -1, -1, -1, 4, -1,
    3, -1, -1, 2, 3, -1, 5, -1, 4, -1, 3, -1, 2, -1, -1, -1,
    0, -1, -1, 2, 3, -1, 2, -1, 5, -1, -1, 4, 3, -1, 2, -1,
    1, -1, 2, -1, 3, -1, -1, -1, 2, -1, 1, -1, 0, -1, -1, -1,
  ];

  step16(i, t) {
    const ctx = this.ctx;
    const theme = MUSIC_THEMES[this.musicTheme] || MUSIC_THEMES.allied;
    const isSoviet = theme.id === 'soviet';
    const isBoss = theme.id === 'boss';
    // Boss 曲默认带中等基础张力，确保决战时刻永不冷场
    const heat = isBoss ? Math.max(0.42, this.heat) : this.heat;
    const bar = Math.floor(i / 16);
    const barInPhrase = bar % 8;
    const s = i % 16;
    const roots = theme.roots;
    const third = theme.minorBars[bar % 4] ? Math.pow(2, 3 / 12) : Math.pow(2, 4 / 12);
    const lift = heat > 0.78 && barInPhrase >= 6 ? 1.189 : 1;
    const root = roots[bar % 4] * lift;
    const delay = t - ctx.currentTime;
    const spb16 = (60 / this.bpm / 4);
    const t1 = 0.22, t2 = 0.5, t3 = 0.78;

    // 场景滤色：夜战/火山峡谷偏暗深沉，破晓/草原更明亮开阔
    const darkMood = this.sceneState.tod === 'night' || this.sceneState.mapType === 'maze';
    const brightMood = this.sceneState.tod === 'dawn' || this.sceneState.mapType === 'plains';
    const moodMul = darkMood ? 0.78 : brightMood ? 1.14 : 1.0;

    // 1) 和声弦垫 / 红军低音铜管齐奏 / Boss 宏大管弦重击
    if (s === 0 && heat > 0.08) {
      const open = barInPhrase >= 4;
      const voicing = open
        ? [[2, 0], [2 * third, 6], [3, -6], [4, 5]]
        : [[2, 0], [2 * third, 7], [2.996, -6], [4, 5]];
      for (const [mul, det] of voicing) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = root * mul;
        osc.detune.value = det;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = ((isSoviet ? 340 : 420) + heat * (isBoss ? 1050 : 900) + (open ? 200 : 0)) * moodMul;
        const g = ctx.createGain();
        const g0 = (isBoss ? 0.018 : 0.014) + heat * 0.03;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(g0, t + (isBoss ? 0.16 : 0.4));
        g.gain.setValueAtTime(g0, t + spb16 * 14);
        g.gain.linearRampToValueAtTime(0, t + spb16 * 16);
        osc.connect(f).connect(g).connect(this.musicBus);
        osc.start(t); osc.stop(t + spb16 * 16 + 0.05);
      }
      if (isBoss && bar % 2 === 0) {
        // Boss 主题：电影级低频铜管脉冲 (BRAAAM)
        this.tone({ freq: root * 2, slideTo: root * 1.96, dur: spb16 * 4.5, type: 'sawtooth', gain: 0.075, delay, out: this.musicBus, lp: 580, vary: false });
      }
    }

    // 2) 贝斯驱动线（红军工业铁蹄八分重音 / 盟军电子律动 / Boss 十六分急促推进）
    const bassHit = isBoss ? (s % 2 === 0 || (heat > 0.65 && s % 4 === 3))
      : isSoviet ? (s === 0 || s === 2 || s === 3 || s === 6 || s === 8 || s === 10 || s === 12 || s === 14)
      : (s % 2 === 0);
    if (bassHit && heat > 0.10) {
      const duck = (s === 0 || s === 8) ? (isSoviet ? 1.15 : 0.65) : 1;
      const bassMul = isSoviet && (s === 3 || s === 14) ? Math.pow(2, 1 / 12) : 1; // 弗里吉亚小二度重音
      this.tone({
        freq: root * 2 * bassMul, dur: spb16 * (isSoviet ? 0.72 : 0.85), type: 'sawtooth',
        gain: (0.055 + heat * 0.072) * duck,
        delay, out: this.musicBus, lp: (theme.bassLp + heat * 860) * moodMul, vary: false,
      });
    }

    // 3) V54 真实工作室采样鼓组（工业重底鼓 + 响弦军鼓 + 干脆踩镲 + 高潮吊镲 + 史诗战鼓；冷启动/无头自动降级）
    if (heat <= t1 && (s === 0 || s === 8)) {
      if (!this.playSample('drum_tom', { out: this.musicBus, gain: 0.16, rate: isSoviet ? 0.86 : 0.96, delay })) {
        this.tone({ freq: isSoviet ? 58 : 68, dur: 0.3, type: 'sine', gain: 0.09, slideTo: 36, delay, out: this.musicBus, vary: false });
      }
    }
    const kickHit = isSoviet ? (s % 4 === 0 || (heat > 0.6 && s === 14))
      : isBoss ? (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || (heat > 0.7 && s === 14))
      : (s === 0 || s === 8 || (heat > 0.45 && s === 11) || (heat > t3 && s === 4));
    if (heat > t1 && kickHit) {
      const kGain = 0.24 + heat * 0.16;
      if (!this.playSample('drum_kick', { out: this.musicBus, gain: kGain, rate: isSoviet ? 0.92 : 1.0, delay })) {
        this.tone({ freq: isSoviet ? 720 : 950, dur: 0.014, type: 'sine', gain: 0.06, delay, out: this.musicBus, vary: false });
        this.tone({ freq: isSoviet ? 122 : 135, dur: 0.17, type: 'sine', gain: 0.17 + heat * 0.1, slideTo: 34, delay, out: this.musicBus, vary: false });
      }
    }
    const snareThresh = isSoviet ? 0.28 : 0.55;
    if (heat > snareThresh && (s === 4 || s === 12)) {
      const sGain = 0.20 + heat * 0.12;
      if (!this.playSample('drum_snare', { out: this.musicBus, gain: sGain, rate: isSoviet ? 0.94 : 1.04, delay })) {
        this.noise({ dur: 0.055, type: 'highpass', freq: isSoviet ? 2600 : 3500, gain: 0.085, delay, out: this.musicBus });
        this.noise({ dur: 0.14, type: 'bandpass', freq: isSoviet ? 1250 : 1800, gain: 0.12 + heat * 0.06, delay, out: this.musicBus });
      }
      if (isSoviet) {
        this.playSample('foley_metal', { out: this.musicBus, gain: 0.10, rate: 1.15, delay });
      }
    }
    if (heat > 0.52 && barInPhrase === 7 && s >= 12) {
      const k = (s - 12) / 4;
      if (!this.playSample('drum_snare', { out: this.musicBus, gain: 0.10 + k * 0.14, rate: 1.08 + k * 0.08, delay })) {
        this.noise({ dur: 0.04, type: 'bandpass', freq: 1800, gain: 0.05 + k * 0.09, delay, out: this.musicBus });
      }
    }
    if (heat > t2 && s === 0 && barInPhrase === 0) {
      if (!this.playSample('drum_crash', { out: this.musicBus, gain: 0.22, delay })) {
        this.noise({ dur: 0.8, type: 'highpass', freq: 6000, gain: 0.06, delay, out: this.musicBus });
      }
    }
    if (heat > 0.3 && (s % 4 === 2 || ((heat > t3 || isBoss) && s % 2 === 1))) {
      if (!this.playSample('drum_hat', { out: this.musicBus, gain: 0.16 + heat * 0.10, delay })) {
        this.noise({ dur: 0.045, type: 'highpass', freq: 7500, gain: 0.03 + heat * 0.04, delay, out: this.musicBus });
      }
    }

    // 4) 温暖模拟滤波战术琶音与主旋律（去掉尖刺 8-bit 方波蜂鸣感！）
    if (heat > t1) {
      const chord = [root * 4, root * 4 * third, root * 6, root * 8];
      const pat = isBoss ? [0, 1, 2, 3, 2, 1, 3, 2, 0, 1, 3, 2, 1, 2, 3, 1]
        : isSoviet ? [0, 0, 2, 1, 0, 2, 3, 2, 0, 0, 1, 2, 3, 2, 1, 0]
        : [0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 1, 2, 3];
      const f = chord[pat[s]] * (heat > t3 ? 2 : 1);
      this.tone({
        freq: f, dur: spb16 * 0.58, type: isSoviet ? 'sawtooth' : 'triangle', gain: 0.018 + heat * 0.028,
        delay, out: this.arpOut ?? (this.arpOut = this.makeArpBus()), lp: (isSoviet ? 1450 : 1950) * moodMul, vary: false,
      });
    }
    if (heat > (isBoss ? 0.38 : t2)) {
      const step = theme.melody[(bar % 4) * 16 + s];
      if (step >= 0) {
        const melOct = barInPhrase >= 4 ? (isSoviet ? 8 : 12) : (isSoviet ? 4 : 8);
        const freq = root * melOct * Math.pow(2, step / 12);
        this.tone({
          freq, dur: spb16 * (isBoss ? 1.25 : 1.5), type: theme.leadType,
          gain: (isBoss ? 0.055 : 0.05) + Math.max(0, heat - 0.4) * 0.075,
          delay, out: this.arpOut ?? (this.arpOut = this.makeArpBus()), lp: (isSoviet ? 2400 : 3400) * moodMul, vary: false,
        });
      }
    }

    // 5) 高烈度战场铜管重击与密集节奏推动（heat > 0.56：激发团战决胜肾上腺素）
    if (heat > 0.56 && barInPhrase % 2 === 1 && (s === 0 || s === 6 || s === 12)) {
      const stabGain = (0.024 + (heat - 0.56) * 0.06) * (isBoss ? 1.25 : 1.0);
      for (const [mul, det] of [[4, -5], [6, 5]]) {
        this.tone({
          freq: root * mul * Math.pow(2, det / 1200),
          dur: spb16 * 1.4,
          type: 'sawtooth',
          gain: stabGain,
          delay,
          out: this.musicBus,
          lp: (isSoviet ? 1350 : 1750) * moodMul,
          vary: false,
        });
      }
    }
    if (heat > 0.68 && s % 2 === 0 && s % 4 !== 0) {
      this.noise({ dur: 0.025, type: 'highpass', freq: 9200, gain: 0.022 + (heat - 0.68) * 0.04, delay, out: this.musicBus });
    }
  }

  makeArpBus() {
    const g = this.ctx.createGain();
    g.gain.value = 0.8;
    g.connect(this.musicBus);
    g.connect(this.delay);
    return g;
  }
}
