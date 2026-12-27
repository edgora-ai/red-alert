// PR #18 商业品质收口单测：100% 英文全链路词库覆盖、自定义快捷键防冲突对调、三套动态阵营/Boss 原声与双语战报

import assert from 'node:assert/strict';
import test from 'node:test';
import { UNITS, BUILDINGS, UPGRADES, POWERS, HERO_SKILLS, RIFT_MODULES, GAME_MODES } from '../src/config.js';
import { CAMPAIGN_MISSIONS } from '../src/sim/campaign.js';
import { createSkirmish } from '../src/sim/world.js';
import { EN_ITEMS, EN_UPGRADE_DESC, EN_POWERS, EN_HERO_SKILLS, EN_MODULES, EN_MODES, helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { setLang, locItemName, locText, locPower, locHeroSkill, locModule } from '../src/i18n/i18n.js';
import { computeMatchRank, resultTable } from '../src/ui/scoreboard.js';
import {
  DEFAULT_KEYBINDS, KEYBIND_PRESETS, KEYBIND_META,
  normalizeKeybinds, rebindAction, resolveKeyAction, isValidBindKey, loadKeybinds, saveKeybinds,
} from '../src/input/keybinds.js';
import { Sound, MUSIC_THEMES } from '../src/audio/audio.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

function createMockAudioContext() {
  const log = { oscs: [], noises: [], freqs: [] };
  class MockParam {
    constructor(init = 0) { this._value = init; }
    get value() { return this._value; }
    set value(v) { assert.ok(Number.isFinite(v)); this._value = v; }
    setValueAtTime(v, t) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0); this._value = v; }
    linearRampToValueAtTime(v, t) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0); this._value = v; }
    exponentialRampToValueAtTime(v, t) { assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t) && t >= 0); this._value = v; }
    setTargetAtTime(v, t, tc) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && tc > 0); this._value = v; }
    cancelScheduledValues(t) { assert.ok(Number.isFinite(t)); }
  }
  class MockNode { connect(dest) { return dest; } }
  const ctx = {
    state: 'running', sampleRate: 44100, currentTime: 1.0,
    destination: new MockNode(),
    resume() {},
    createBuffer(ch, len) { return { numberOfChannels: ch, length: len, getChannelData: () => new Float32Array(len) }; },
    createGain() { return Object.assign(new MockNode(), { gain: new MockParam(1) }); },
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
      const freq = new MockParam(440);
      const n = Object.assign(new MockNode(), {
        type: 'sine', frequency: freq, detune: new MockParam(0),
        start() { log.freqs.push(freq.value); }, stop() {},
      });
      log.oscs.push(n);
      return n;
    },
    createBufferSource() {
      const n = Object.assign(new MockNode(), { buffer: null, loop: false, playbackRate: new MockParam(1), start() {}, stop() {} });
      log.noises.push(n);
      return n;
    },
    log,
  };
  return ctx;
}

test('PR18 全量英文词库覆盖：全 22 单位、13 建筑、8 科技、技能、模组、三幕剧情与手册零中文残留', () => {
  setLang('en');
  try {
    for (const id of [...Object.keys(UNITS), ...Object.keys(BUILDINGS), ...Object.keys(UPGRADES)]) {
      assert.ok(EN_ITEMS[id], `EN_ITEMS 缺少: ${id}`);
      const localized = locItemName(id, '占位');
      assert.ok(!HAS_CJK.test(localized), `${id} 英文名含中文: ${localized}`);
    }
    for (const id of Object.keys(UPGRADES)) {
      assert.ok(EN_UPGRADE_DESC[id] && !HAS_CJK.test(EN_UPGRADE_DESC[id]), `科技描述未英文化: ${id}`);
    }
    for (const [id, p] of Object.entries(POWERS)) {
      assert.ok(EN_POWERS[id], `技能未英文化: ${id}`);
      const lp = locPower(p);
      assert.ok(!HAS_CJK.test(lp.name) && !HAS_CJK.test(lp.desc));
    }
    for (const [id, h] of Object.entries(HERO_SKILLS)) {
      assert.ok(EN_HERO_SKILLS[id], `旗舰技能未英文化: ${id}`);
      const lh = locHeroSkill(id, h);
      assert.ok(!HAS_CJK.test(lh.name) && !HAS_CJK.test(lh.desc));
    }
    for (const [id, m] of Object.entries(RIFT_MODULES.pool)) {
      assert.ok(EN_MODULES[id], `星核模组未英文化: ${id}`);
      const lm = locModule(id, m);
      assert.ok(!HAS_CJK.test(lm.name) && !HAS_CJK.test(lm.desc));
    }
    for (const id of Object.keys(GAME_MODES)) {
      assert.ok(EN_MODES[id] && !HAS_CJK.test(EN_MODES[id]));
    }
    for (const m of Object.values(CAMPAIGN_MISSIONS)) {
      assert.ok(!HAS_CJK.test(locText(m.act)), `战役幕号未英文化: ${m.act}`);
      assert.ok(!HAS_CJK.test(locText(m.name)), `战役名未英文化: ${m.name}`);
      assert.ok(!HAS_CJK.test(locText(m.bonusDesc)), `战役支线未英文化: ${m.bonusDesc}`);
      for (const st of m.stages) {
        assert.ok(!HAS_CJK.test(locText(st)), `战役目标未英文化: ${st}`);
      }
    }
    const enHelp = helpManualHtml('en', { attackmove: 'q', superweapon: 'z' });
    assert.ok(!HAS_CJK.test(enHelp), '英文指挥官手册不应含中文');
    assert.ok(enHelp.includes('<b>Q</b> Attack-Move'));
    assert.ok(enHelp.includes('<b>Z</b> Superweapon'));
  } finally {
    setLang('zh');
  }
});

test('PR18 自定义快捷键系统：预设无冲突、改键自动对调、数字编队键保护与持久化', () => {
  assert.equal(KEYBIND_META.length, Object.keys(DEFAULT_KEYBINDS).length);
  for (const [name, preset] of Object.entries(KEYBIND_PRESETS)) {
    const vals = Object.values(preset);
    assert.equal(new Set(vals).size, vals.length, `预设 ${name} 不得存在重复快捷键`);
  }
  assert.equal(isValidBindKey('a'), true);
  assert.equal(isValidBindKey('q'), false, 'V199: 保留给视角旋转的 Q 键禁止改绑覆盖');
  assert.equal(isValidBindKey('1'), false);
  assert.equal(isValidBindKey('9'), false);
  assert.equal(isValidBindKey('Escape'), false);

  // 将 attackmove('a') 改绑到 patrol 的 'r'：应自动把 patrol 调换为 'a'，零冲突
  const swapped = rebindAction(DEFAULT_KEYBINDS, 'attackmove', 'r');
  assert.equal(swapped.attackmove, 'r');
  assert.equal(swapped.patrol, 'a');
  assert.equal(resolveKeyAction(swapped, 'r'), 'attackmove');
  assert.equal(resolveKeyAction(swapped, 'a'), 'patrol');
  assert.equal(new Set(Object.values(swapped)).size, Object.keys(swapped).length);

  // 持久化存储往返
  const mem = new Map();
  const store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveKeybinds(swapped, store);
  assert.deepEqual(loadKeybinds(store), swapped);
});

test('PR18 三套动态原声主题（盟军/红军/Boss）：差异化调式、BPM 档位与 64 步编曲输出', () => {
  assert.deepEqual(Object.keys(MUSIC_THEMES), ['allied', 'soviet', 'boss']);
  assert.ok(MUSIC_THEMES.boss.baseBpm > MUSIC_THEMES.allied.baseBpm);
  assert.ok(MUSIC_THEMES.allied.baseBpm > MUSIC_THEMES.soviet.baseBpm);

  const avgFreqs = {};
  for (const themeId of ['allied', 'soviet', 'boss']) {
    const ctx = createMockAudioContext();
    const sound = new Sound();
    sound.unlock(ctx);
    sound.heat = 0.72;
    sound.setMusicTheme(themeId);
    assert.equal(sound.musicTheme, themeId);
    sound.update(0.05, { mapType: 'standard', tod: 'day', weather: 'clear', musicTheme: themeId });
    const o0 = ctx.log.oscs.length;
    const f0 = ctx.log.freqs.length;
    for (let step = 0; step < 64; step++) {
      sound.step16(step, ctx.currentTime + step * 0.12);
    }
    const producedOscs = ctx.log.oscs.length - o0;
    assert.ok(producedOscs >= 90, `主题 ${themeId} 64 步应产出丰富复调音色（实际 ${producedOscs}）`);
    const sample = ctx.log.freqs.slice(f0);
    avgFreqs[themeId] = sample.reduce((a, b) => a + b, 0) / sample.length;
  }
  assert.notEqual(Math.round(avgFreqs.allied), Math.round(avgFreqs.soviet), '盟军与红军主题音高分布应显著不同');
  assert.notEqual(Math.round(avgFreqs.boss), Math.round(avgFreqs.soviet), 'Boss 与红军主题音高分布应显著不同');
});

test('PR18 英文模式战报与评级零中文残留', () => {
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  w.tickCount = 30 * 240;
  w.stats.player = { kills: 24, lost: 4, killsValue: 18500, mined: 22000, built: 12, superFired: 1, spent: 19000 };
  w.winner = 'player';
  w.winReason = '全歼敌方建筑';

  setLang('en');
  try {
    const rank = computeMatchRank(w);
    assert.equal(rank.grade, 'S');
    assert.ok(!HAS_CJK.test(rank.label), `英文评级标签不应含中文: ${rank.label}`);
    const html = resultTable(w);
    assert.ok(!HAS_CJK.test(html), `英文战报 HTML 不应含中文: ${html.slice(0, 200)}`);
    assert.ok(html.includes('DESTROYED VALUE'));
    assert.ok(html.includes('All Enemy Buildings Destroyed'));
  } finally {
    setLang('zh');
  }
});
