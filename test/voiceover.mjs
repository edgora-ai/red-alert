// PR #17 商业级离线配音、7 类兵种机械拟音、建筑开工/回收/维修拟音与双语 i18n 自动化单测

import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Sound } from '../src/audio/audio.js';
import { VOICE_CLIPS, VOICE_CLIP_IDS, VOICE_LANGS, classifyUnitVoice, pickGroupVoiceClass } from '../src/audio/voiceCatalog.js';
import { SFX_CLIP_IDS } from '../src/audio/sfxCatalog.js';
import { I18N, SUPPORTED_LANGS, dict, getLang, normalizeLang, setLang } from '../src/i18n/i18n.js';
import { GAME_MODES, UNITS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';

const ROOT = resolve(import.meta.dirname, '..');

function createMockAudioContext() {
  const log = { oscs: [], noises: [], gains: [], targets: [] };
  class MockParam {
    constructor(init = 0, name = 'param') { this._value = init; this.name = name; }
    get value() { return this._value; }
    set value(v) { assert.ok(Number.isFinite(v), `AudioParam ${this.name} non-finite: ${v}`); this._value = v; }
    setValueAtTime(v, t) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0); this._value = v; }
    linearRampToValueAtTime(v, t) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0); this._value = v; }
    exponentialRampToValueAtTime(v, t) { assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t) && t >= 0); this._value = v; }
    setTargetAtTime(v, t, tc) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && tc > 0); this._value = v; log.targets.push({ name: this.name, v, t, tc }); }
    cancelScheduledValues(t) { assert.ok(Number.isFinite(t)); }
  }
  class MockNode { connect(dest) { return dest; } }
  const ctx = {
    state: 'running', sampleRate: 22050, currentTime: 2.0,
    destination: new MockNode(),
    resume() { this.state = 'running'; },
    createBuffer(ch, len, sr = 22050) {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: i => data[i] };
    },
    createGain() { const n = Object.assign(new MockNode(), { gain: new MockParam(1, 'gain') }); log.gains.push(n); return n; },
    createDynamicsCompressor() {
      return Object.assign(new MockNode(), {
        threshold: new MockParam(-14), knee: new MockParam(20), ratio: new MockParam(4), attack: new MockParam(0.003),
      });
    },
    createWaveShaper() { return Object.assign(new MockNode(), { curve: null, oversample: 'none' }); },
    createConvolver() { return Object.assign(new MockNode(), { buffer: null }); },
    createDelay() { return Object.assign(new MockNode(), { delayTime: new MockParam(0.3) }); },
    createBiquadFilter() { return Object.assign(new MockNode(), { type: 'lowpass', frequency: new MockParam(1000), Q: new MockParam(1) }); },
    createStereoPanner() { return Object.assign(new MockNode(), { pan: new MockParam(0) }); },
    createOscillator() {
      const n = Object.assign(new MockNode(), {
        type: 'sine', frequency: new MockParam(440), detune: new MockParam(0),
        startedAt: null, stoppedAt: null,
        start(t = ctx.currentTime) { this.startedAt = t; },
        stop(t = ctx.currentTime) { assert.ok(t >= (this.startedAt ?? 0)); this.stoppedAt = t; },
      });
      log.oscs.push(n);
      return n;
    },
    createBufferSource() {
      const n = Object.assign(new MockNode(), {
        buffer: null, loop: false, playbackRate: new MockParam(1),
        startedAt: null, stoppedAt: null,
        start(t = ctx.currentTime) { this.startedAt = t; },
        stop(t = ctx.currentTime) { assert.ok(t >= (this.startedAt ?? 0)); this.stoppedAt = t; },
      });
      log.noises.push(n);
      return n;
    },
    log,
  };
  return ctx;
}

test('PR17+V54 离线神经母带语音包与 40 套 CC0 实录音效包完整性：全部 MP3 存在、非空且与清单 1:1 匹配', () => {
  const manifestPath = join(ROOT, 'assets/vo/manifest.json');
  assert.ok(existsSync(manifestPath), 'assets/vo/manifest.json 必须存在');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.deepEqual(manifest.langs, VOICE_LANGS);
  assert.deepEqual(Object.keys(manifest.clips).sort(), [...VOICE_CLIP_IDS].sort());

  let totalBytes = 0;
  for (const id of VOICE_CLIP_IDS) {
    const entry = manifest.clips[id];
    assert.ok(entry, `缺少语音清单项: ${id}`);
    for (const lang of VOICE_LANGS) {
      const rel = entry.files[lang];
      const abs = join(ROOT, rel);
      assert.ok(existsSync(abs), `缺少语音文件: ${rel}`);
      const size = statSync(abs).size;
      assert.ok(size >= 2000 && size <= 32000, `语音文件体积异常 (${rel}: ${size} B)`);
      totalBytes += size;
    }
  }
  assert.ok(totalBytes < 950 * 1024, `全套 100 条神经语音总大小应控制在 950 KB 内，实际 ${(totalBytes / 1024).toFixed(1)} KB`);

  // V54 40 套 CC0 实录分层音效与鼓组母带包完整性校验
  const sfxManifestPath = join(ROOT, 'assets/sfx/manifest.json');
  assert.ok(existsSync(sfxManifestPath), 'assets/sfx/manifest.json 必须存在');
  const sfxManifest = JSON.parse(readFileSync(sfxManifestPath, 'utf8'));
  assert.deepEqual(Object.keys(sfxManifest.clips).sort(), [...SFX_CLIP_IDS].sort());
  let sfxTotal = 0;
  for (const id of SFX_CLIP_IDS) {
    const rel = sfxManifest.clips[id].file;
    const abs = join(ROOT, rel);
    assert.ok(existsSync(abs), `缺少实录音效文件: ${rel}`);
    const sz = statSync(abs).size;
    assert.ok(sz >= 700 && sz <= 40000, `实录音效文件体积异常 (${rel}: ${sz} B)`);
    sfxTotal += sz;
  }
  assert.ok(sfxTotal < 350 * 1024, `40 套实录音效总大小应控制在 350 KB 内，实际 ${(sfxTotal / 1024).toFixed(1)} KB`);

  // 校验 Sound.playSample 真实采样分支（含武器/爆炸/拟音/真鼓组路径）与物理混响 IR 无异常
  const ctx = createMockAudioContext();
  const s = new Sound();
  s.unlock(ctx);
  const fakeBuf = ctx.createBuffer(1, 2048, 22050);
  for (const id of SFX_CLIP_IDS) s.sfxCache.set(id, fakeBuf);
  const n0 = ctx.log.noises.length;
  s.play({ type: 'shot', w: 'cannon', x: 48, y: 48, vet: 2 }, { x: 48, y: 48, yaw: 0 });
  s.play({ type: 'boom', big: true, kind: 'heavyTank', x: 48, y: 48 }, { x: 48, y: 48, yaw: 0 });
  s.playFoley('foliageRustle', { x: 52, y: 48, cam: { x: 48, y: 48, yaw: 0 } });
  s.heat = 0.8;
  s.step16(4, ctx.currentTime + 0.05);
  assert.ok(ctx.log.noises.length >= n0 + 5, '采样混合引擎应直接调度真实 AudioBufferSourceNode 播放武器/爆炸/拟音/鼓组');
});

test('PR17 兵种声线分类与混合编队优先级（泰坦 > 重装 > 空中 > 光棱 > 主战坦克 > 工程兵 > 步兵）', () => {
  assert.equal(classifyUnitVoice('titan', UNITS.titan), 'titan');
  assert.equal(classifyUnitVoice('apoc', UNITS.apoc), 'heavy');
  assert.equal(classifyUnitVoice('kirov', UNITS.kirov), 'heavy');
  assert.equal(classifyUnitVoice('falcon', UNITS.falcon), 'air');
  assert.equal(classifyUnitVoice('carrier', UNITS.carrier), 'air');
  assert.equal(classifyUnitVoice('prism', UNITS.prism), 'prism');
  assert.equal(classifyUnitVoice('cheetah', UNITS.cheetah), 'tank');
  assert.equal(classifyUnitVoice('engineer', UNITS.engineer), 'eng');
  assert.equal(classifyUnitVoice('rifle', UNITS.rifle), 'inf');

  const mixed = [
    { kind: 'unit', type: 'rifle', level: 0 },
    { kind: 'unit', type: 'cheetah', level: 1 },
    { kind: 'unit', type: 'titan', level: 0 },
  ];
  assert.equal(pickGroupVoiceClass(mixed, u => UNITS[u.type]), 'titan');
  assert.equal(pickGroupVoiceClass(mixed.slice(0, 2), u => UNITS[u.type]), 'tank');
  assert.equal(pickGroupVoiceClass([{ kind: 'building', type: 'yard' }]), null);
});

test('PR17 WebAudio voiceBus 播放、PTT 静噪框、音乐闪避、优先级抢占与双语切换', () => {
  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);
  assert.ok(sound.voiceBus, 'unlock 后应创建独立 voiceBus');
  assert.ok(sound.voiceBus.gain.value > 0.5);

  const fakeBuf = ctx.createBuffer(1, 22050, 22050); // 1.0s
  sound.voiceCache.set('zh:tank_sel', fakeBuf);
  sound.voiceCache.set('zh:under_attack', fakeBuf);
  sound.voiceCache.set('en:tank_sel', fakeBuf);

  // 1) 无线电兵种应答：应触发 PTT 静噪 + 语音源 + 自动 ducking
  const n0 = ctx.log.noises.length;
  const t0 = ctx.log.targets.length;
  assert.equal(sound.playVoice('tank_sel'), true);
  assert.ok(ctx.log.noises.length - n0 >= 3, '无线电语音应包含开闭静噪与语音本体');
  assert.ok(ctx.log.targets.length > t0, '语音播放时应自动轻度闪避音乐与环境声');
  const prevSrc = sound.activeVoice.src;

  // 2) 高优先级紧急警报应抢占正在播放的普通兵种语音
  assert.equal(sound.playVoice('under_attack', { urgent: true }), true);
  assert.ok(prevSrc.stoppedAt !== null, '紧急警报应中止低优先级语音避免叠音');

  // 3) 切换英文并验证关闭语音开关会静音 voiceBus
  sound.setLang('en');
  assert.equal(sound.lang, 'en');
  sound.voiceLast = {};
  sound.activeVoice = null;
  assert.equal(sound.playVoice('tank_sel'), true);

  sound.voiceEnabled = false;
  sound.applyVolumes();
  assert.equal(sound.voiceBus.gain.value, 0);
  assert.equal(sound.playVoice('under_attack', { urgent: true }), false);
});

test('PR17 新增 7 大兵种机械触感、建筑开工/回收/维修拟音与仿真层事件闭环', () => {
  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);
  const cam = { x: 48, y: 48, yaw: 0 };

  for (const unitClass of ['inf', 'eng', 'tank', 'prism', 'heavy', 'titan', 'air']) {
    const b0 = ctx.log.oscs.length + ctx.log.noises.length;
    sound.play({ type: 'move', heavy: unitClass !== 'inf', unitClass }, cam);
    assert.ok(ctx.log.oscs.length + ctx.log.noises.length - b0 >= 4, `兵种 ${unitClass} 移动拟音应包含机械分层`);
  }

  for (const ev of [
    { type: 'buildStart', kind: 'building' },
    { type: 'buildStart', kind: 'unit' },
    { type: 'buildStart', kind: 'tech' },
    { type: 'sell', x: 48, y: 48 },
    { type: 'repair', on: true, x: 48, y: 48 },
    { type: 'repair', on: false, x: 48, y: 48 },
    { type: 'kirovAlert', x: 48, y: 48 },
  ]) {
    const b0 = ctx.log.oscs.length + ctx.log.noises.length;
    sound.play(ev, cam);
    assert.ok(ctx.log.oscs.length + ctx.log.noises.length - b0 >= 2, `机械事件 ${ev.type}/${ev.kind ?? ev.on ?? ''} 应产出有效音频`);
  }

  // 仿真层真实闭环：生产/移动/维修/变卖全部产出精确类型事件
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  w.events.length = 0;
  const titan = w.addUnit('player', 'titan', 24, 72);
  w.issueCommand('player', { type: 'move', ids: [titan.id], x: 30, y: 70 });
  assert.ok(w.events.some(e => e.type === 'move' && e.unitClass === 'titan'), '泰坦移动应标记 unitClass=titan');

  w.events.length = 0;
  assert.equal(w.issueCommand('player', { type: 'produce', item: 'power' }), true);
  assert.ok(w.events.some(e => e.type === 'buildStart' && e.kind === 'building'), '建筑下单应触发 buildStart/building');

  const yard = w.buildingsOf('player')[0];
  yard.hp = yard.maxHp * 0.6;
  w.events.length = 0;
  assert.equal(w.issueCommand('player', { type: 'repairBuilding', id: yard.id }), true);
  assert.ok(w.events.some(e => e.type === 'repair' && e.on === true), '开启维修应触发 repair/on');

  w.events.length = 0;
  assert.equal(w.issueCommand('player', { type: 'sell', id: yard.id }), true);
  assert.ok(w.events.some(e => e.type === 'sell'), '变卖建筑应触发专属 sell 回收音效');
});

test('PR17 双语 i18n 词典完整性与语言切换状态一致性', () => {
  assert.deepEqual(SUPPORTED_LANGS, ['zh', 'en']);
  assert.equal(normalizeLang('en'), 'en');
  assert.equal(normalizeLang('zh'), 'zh');
  assert.equal(normalizeLang('fr'), 'zh');

  for (const key of Object.keys(I18N.zh)) {
    assert.ok(key in I18N.en, `英文词典缺少键: ${key}`);
  }
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(dict().startDeploy, 'DEPLOY NOW');
  assert.equal(dict().modes.campaign[0], 'CAMPAIGN');
  setLang('zh');
  assert.equal(getLang(), 'zh');
  assert.equal(dict().startDeploy, '开始行动');
});
