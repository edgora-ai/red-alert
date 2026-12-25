// V61 第 4 轮回归单测：全仿真事件 100% 音效覆盖 + 0.25× 慢动作双总线低通滤波与战斗采样降调延展 + 混合实录母带层校验
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { Sound } from '../src/audio.js';

function makeMockAudioCtx() {
  const makeParam = (init = 0) => ({
    value: init,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  const sources = [];
  const node = (extra = {}) => ({ connect(dst) { return dst; }, ...extra });
  return {
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    sources,
    resume() {},
    createGain: () => node({ gain: makeParam(1) }),
    createDynamicsCompressor: () => node({ threshold: makeParam(0), knee: makeParam(0), ratio: makeParam(1), attack: makeParam(0) }),
    createWaveShaper: () => node({ curve: null, oversample: 'none' }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: makeParam(22000), Q: makeParam(1) }),
    createConvolver: () => node({ buffer: null }),
    createDelay: () => node({ delayTime: makeParam(0) }),
    createStereoPanner: () => node({ pan: makeParam(0) }),
    createBuffer: (ch, len) => ({ length: len, sampleRate: 44100, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
    createOscillator: () => node({ type: 'sine', frequency: makeParam(440), detune: makeParam(0), start() {}, stop() {} }),
    createBufferSource: () => {
      const s = node({ buffer: null, loop: false, playbackRate: makeParam(1), start() {}, stop() {} });
      sources.push(s);
      return s;
    },
  };
}

test('V61-1 全仓库所有 sim/render 事件类型 100% 在 audio.play() 中具名处理（零沉默遗漏）', () => {
  const simFiles = fs.readdirSync(new URL('../src/sim', import.meta.url)).filter(f => f.endsWith('.js')).map(f => `../src/sim/${f}`);
  const renderFiles = fs.readdirSync(new URL('../src/render', import.meta.url)).filter(f => f.endsWith('.js')).map(f => `../src/render/${f}`);
  const emitted = new Set();
  for (const rel of [...simFiles, ...renderFiles, '../src/main.js']) {
    const txt = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const m of txt.matchAll(/events\.push\(\s*\{[^}]*?\btype\s*:\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
      emitted.add(m[1]);
    }
  }
  const audioTxt = fs.readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
  const playSection = audioTxt.slice(audioTxt.indexOf('  play(e, cam = null)'), audioTxt.indexOf('  // ---------- V54 活体世界空间拟音'));
  const handled = new Set([...playSection.matchAll(/case\s+['"]([a-zA-Z0-9_]+)['"]\s*:/g)].map(m => m[1]));
  const missing = [...emitted].filter(t => !handled.has(t));
  assert.deepEqual(missing, [], `以下仿真事件缺少 audio.play() 分支: ${missing.join(', ')}`);
});

test('V61-2 0.25× 战术慢动作双总线低通潜航滤波（musicFilter 880Hz + sfxFilter 2400Hz）与战斗采样 0.82× 降调延展（UI 保持清晰）', () => {
  const ctx = makeMockAudioCtx();
  const s = new Sound();
  s.unlock(ctx);
  assert.ok(s.musicFilter && s.sfxFilter, '应同时初始化 musicFilter 与 sfxFilter');
  assert.equal(s.musicFilter.frequency.value, 22000);
  assert.equal(s.sfxFilter.frequency.value, 22000);

  // 注入模拟实录采样，测试正常态与慢动作态播放速率差异
  const fakeBuf = ctx.createBuffer(1, 2048);
  s.sfxCache.set('boom_big', fakeBuf);
  s.sfxCache.set('ui_click', fakeBuf);

  s.setTacticalSlow(true, true);
  assert.equal(s.musicFilter.frequency.value, 880);
  assert.equal(s.sfxFilter.frequency.value, 2400);

  const beforeN = ctx.sources.length;
  s.playSample('boom_big', { rate: 1.0, rateSpread: 0 });
  s.playSample('ui_click', { rate: 1.0, rateSpread: 0 });
  assert.ok(Math.abs(ctx.sources[beforeN].playbackRate.value - 0.82) < 0.001, '慢动作下战斗采样应降至 0.82× 呈现时间膨胀质感');
  assert.ok(Math.abs(ctx.sources[beforeN + 1].playbackRate.value - 1.0) < 0.001, 'UI 交互采样在慢动作下应保持原速清脆');

  s.setTacticalSlow(false, true);
  assert.equal(s.musicFilter.frequency.value, 22000);
  assert.equal(s.sfxFilter.frequency.value, 22000);
});

test('V61-3 weatherShift / cameraFocus / overcharge / hijack / scrapUpgrade / aceBounty / superHit 实录混合播放零异常', () => {
  const ctx = makeMockAudioCtx();
  const s = new Sound();
  s.unlock(ctx);
  const fakeBuf = ctx.createBuffer(1, 1024);
  for (const id of ['foley_thunder', 'ui_click', 'foley_electric', 'foley_mech', 'foley_metal', 'ui_coin', 'foley_cheer', 'boom_nuke', 'boom_big', 'wpn_tesla']) {
    s.sfxCache.set(id, fakeBuf);
  }
  const evs = [
    { type: 'weatherShift', weather: 'storm' },
    { type: 'weatherShift', weather: 'snow' },
    { type: 'weatherShift', weather: 'clear' },
    { type: 'cameraFocus', x: 48, y: 48 },
    { type: 'overcharge', x: 30, y: 30 },
    { type: 'hijack', x: 32, y: 32 },
    { type: 'scrapUpgrade', level: 2, x: 34, y: 34 },
    { type: 'aceBounty', amount: 750, boss: true, x: 40, y: 40 },
    { type: 'superHit', kind: 'nuke', x: 50, y: 50 },
    { type: 'superHit', kind: 'ion', x: 55, y: 55 },
  ];
  const before = ctx.sources.length;
  for (const e of evs) s.play(e, { x: 48, y: 48, yaw: 0 });
  assert.ok(ctx.sources.length >= before + 10, `全套高光事件应命中实录母带采样池 (${ctx.sources.length - before})`);
});
