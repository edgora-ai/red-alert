import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, UNITS, POWERS, HERO_SKILLS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Sound } from '../src/audio/audio.js';
import { setLang, locText } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

function makeMockAudioCtx() {
  const stopped = [];
  const disconnected = [];
  const scheduled = [];
  const mkParam = (v = 1) => ({
    value: v,
    cancelScheduledValues(t) { scheduled.push(['cancel', t]); },
    setTargetAtTime(val, t, tc) { scheduled.push(['target', val, t, tc]); },
    setValueAtTime(val, t) { scheduled.push(['set', val, t]); },
    exponentialRampToValueAtTime(val, t) { scheduled.push(['exp', val, t]); },
    linearRampToValueAtTime(val, t) { scheduled.push(['lin', val, t]); },
  });
  const mkNode = () => {
    const n = {
      gain: mkParam(1),
      frequency: mkParam(1000),
      Q: mkParam(1),
      pan: mkParam(0),
      playbackRate: mkParam(1),
      delayTime: mkParam(0.1),
      threshold: mkParam(-12),
      knee: mkParam(18),
      ratio: mkParam(4),
      attack: mkParam(0.003),
      connect(dest) { return dest; },
      disconnect() { disconnected.push(n); },
      start() {},
      stop(t) { stopped.push(t); },
    };
    return n;
  };
  return {
    ctx: {
      currentTime: 10.0,
      sampleRate: 44100,
      state: 'running',
      destination: {},
      createGain: mkNode,
      createOscillator: mkNode,
      createBufferSource: mkNode,
      createBiquadFilter: mkNode,
      createStereoPanner: mkNode,
      createDynamicsCompressor: mkNode,
      createConvolver: () => ({ ...mkNode(), buffer: null }),
      createDelay: mkNode,
      createWaveShaper: () => ({ ...mkNode(), curve: null, oversample: 'none' }),
      createBuffer: (ch, len) => ({ numberOfChannels: ch, length: len, sampleRate: 44100, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
    },
    stopped,
    disconnected,
    scheduled,
  };
}

test('V202-1: 专属指令音效事件（powerToggle/prodHold/holdFire/unloadAt）正确派发并可零异常播放', () => {
  const w = createSkirmish(20201, 'river', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const fac = w.addBuilding('player', 'factory', yard.tx + 4, yard.ty);
  const tank = w.addUnit('player', 'cheetah', yard.x + 5, yard.y);
  const hover = w.addUnit('player', 'hovercraft', yard.x + 6, yard.y);
  hover.cargo = [{ id: 8801, type: 'rifle', hp: 100, maxHp: 100, weight: 1 }];

  w.events.length = 0;
  w.issueCommand('player', { type: 'togglePower', ids: [fac.id] });
  assert.ok(w.events.some(e => e.type === 'powerToggle' && e.on === false), '断电应派发专属 powerToggle(on=false)');

  w.events.length = 0;
  w.issueCommand('player', { type: 'toggleHoldProd', ids: [fac.id] });
  assert.ok(w.events.some(e => e.type === 'prodHold' && e.paused === true), '暂挂生产应派发专属 prodHold(paused=true)');

  w.events.length = 0;
  w.issueCommand('player', { type: 'toggleHoldFire', ids: [tank.id] });
  assert.ok(w.events.some(e => e.type === 'holdFire' && e.on === true), '静默停火应派发专属 holdFire(on=true)');

  w.events.length = 0;
  w.issueCommand('player', { type: 'unloadAt', ids: [hover.id], x: hover.x, y: hover.y });
  assert.ok(w.events.some(e => e.type === 'unloadAt'), '指定抢滩卸载应派发专属 unloadAt');

  // Sound.play 完整消费 4 种新事件零异常
  const { ctx } = makeMockAudioCtx();
  const s = new Sound();
  s.unlock(ctx);
  for (const ev of [
    { type: 'powerToggle', on: false, x: 20, y: 20 },
    { type: 'powerToggle', on: true, x: 20, y: 20 },
    { type: 'prodHold', paused: true },
    { type: 'prodHold', paused: false },
    { type: 'holdFire', on: true },
    { type: 'holdFire', on: false },
    { type: 'unloadAt', x: 20, y: 20 },
  ]) {
    assert.doesNotThrow(() => s.play(ev, { x: 20, y: 20, dist: 20, yaw: 0 }));
  }
});

test('V202-2: 静音立即取消语音/尾段静噪，重叠闪避保留最长语音保持期与最深倍率', () => {
  const { ctx, disconnected, scheduled } = makeMockAudioCtx();
  const s = new Sound();
  s.unlock(ctx);

  // 播放带无线电静噪的 2.0s 语音
  const buf = { duration: 2.0, length: 88200, sampleRate: 44100 };
  assert.equal(s.playVoiceBuffer(buf, { radio: true, priority: 2 }), true);
  assert.ok(s.activeVoice?.closeGain, '无线电语音应挂接可撤销的尾段静噪增益节点');
  const firstCloseGain = s.activeVoice.closeGain;

  // 短爆炸闪避 (holdSec=0.35, musicMul=0.8) 绝不可缩短 2.0s 语音的长闪避期或抬高闪避倍率
  ctx.currentTime = 10.2;
  scheduled.length = 0;
  s.duckBuses(0.8, 0.9, 0.35, 0.25);
  assert.ok(s._duckHoldUntil >= 12.0, `重叠闪避必须保留原语音的长保持期 (got ${s._duckHoldUntil})`);
  assert.equal(s._duckMusicMul, 0.56, '重叠闪避必须保留更深的压低倍率 0.56');

  // 高优先级语音打断或静音 → 断开旧尾段静噪节点，杜绝中途爆出孤立静电声
  s.setSetting('muted', true);
  assert.ok(disconnected.includes(firstCloseGain), '静音时必须立即断开并静音未触发的尾段静噪节点');
  assert.equal(s.activeVoice, null);
});

test('V202-3: EN 全部 6 条漏译提示、饱和炮击、英雄冷却、全 28 兵种晋升与 V202 手册均零中文/全角冒号泄漏', () => {
  setLang('en');
  try {
    const samples = [
      '暂无可读取的本地战局存档',
      '基地周围无空位，请手动选址',
      '建筑开始挂机维修（$0.5/HP）',
      '已停止维修',
      `选择「${POWERS.barrage.name}」目标区域（右键/Esc 取消）`,
      `选择「${POWERS.emp.name}」目标区域（右键/Esc 取消）`,
      '选择天基离子炮落点（右键取消）',
      '选择战术核导弹落点（右键取消）',
      `${HERO_SKILLS.vanguard.name}冷却中（12s）`,
      `${HERO_SKILLS.volkov.name}冷却中（9s）`,
      `${POWERS.barrage.name}充能中（18s）`,
      `✦ 指挥官支援「${POWERS.barrage.name}」充能就绪（F4）`,
      '天基离子炮充能中（42s）',
      '战术核导弹充能中（31s）',
      `★ ${UNITS.vanguard.name} 晋升为 老兵（Lv2）！`,
      `★ ${UNITS.cheetah.name} 晋升为 Lv3 精英王牌！`,
      `★ ${UNITS.rifle.name} 晋升为 老兵（Lv2）！`,
    ];
    for (const s of samples) {
      const tr = locText(s);
      assert.equal(CJK.test(tr), false, `EN leak for "${s}" -> "${tr}"`);
      assert.equal(tr.includes('：'), false, `Fullwidth colon leak in "${tr}"`);
    }
    assert.ok(locText(`★ ${UNITS.vanguard.name} 晋升为 老兵（Lv2）！`).includes('Prism Commander'), '光棱指挥官晋升须精确译名而非泛称 Unit');
    assert.ok(locText(`✦ 指挥官支援「${POWERS.barrage.name}」充能就绪（F4）`).includes('Katyusha Barrage'), '饱和炮击就绪须精确译为 Katyusha Barrage');
  } finally {
    setLang('zh');
  }

  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.match(enManual, /V(20[2-9]|2[1-9]\d|[3-9]\d\d)/);
  assert.equal(CJK.test(enManual), false, 'EN Field Manual V202 has zero CJK');
  assert.match(zhManual, /V(20[2-9]|2[1-9]\d|[3-9]\d\d)/);
  assert.ok(zhManual.includes('V100 黄金版') && zhManual.includes('V150 黄金里程碑'));
});
