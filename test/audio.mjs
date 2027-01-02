import assert from 'node:assert/strict';
import test from 'node:test';
import { Sound, WEAPON_SOUND_KEYS } from '../src/audio/audio.js';
import { GAME_MODES, WEAPONS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { applyDamage } from '../src/sim/combat.js';
import { createMatch } from '../src/sim/match.js';

function createMockAudioContext() {
  const log = { oscs: [], noises: [], panners: [], filters: [], gains: [], targets: [] };

  class MockParam {
    constructor(init = 0, name = 'param') {
      this._value = init;
      this.name = name;
      this.ops = [];
    }
    get value() { return this._value; }
    set value(v) {
      assert.ok(Number.isFinite(v), `AudioParam ${this.name} must be finite, got ${v}`);
      this._value = v;
    }
    setValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0);
      this._value = v;
      this.ops.push(['set', v, t]);
    }
    linearRampToValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0);
      this._value = v;
      this.ops.push(['lin', v, t]);
    }
    exponentialRampToValueAtTime(v, t) {
      assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t) && t >= 0, `expRamp invalid: ${this.name}=${v} @ ${t}`);
      this._value = v;
      this.ops.push(['exp', v, t]);
    }
    setTargetAtTime(v, t, tc) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t) && tc > 0);
      this._value = v;
      this.ops.push(['target', v, t, tc]);
      log.targets.push({ name: this.name, v, t, tc });
    }
    cancelScheduledValues(t) {
      assert.ok(Number.isFinite(t));
      this.ops.push(['cancel', t]);
    }
  }

  class MockNode {
    connect(dest) { return dest; }
  }

  const ctx = {
    state: 'running',
    sampleRate: 48000,
    currentTime: 1.0,
    destination: new MockNode(),
    resume() { this.state = 'running'; },
    createBuffer(ch, len) {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, getChannelData: i => data[i] };
    },
    createGain() {
      const n = Object.assign(new MockNode(), { gain: new MockParam(1, 'gain') });
      log.gains.push(n);
      return n;
    },
    createDynamicsCompressor() {
      return Object.assign(new MockNode(), {
        threshold: new MockParam(-14, 'threshold'),
        knee: new MockParam(20, 'knee'),
        ratio: new MockParam(4, 'ratio'),
        attack: new MockParam(0.003, 'attack'),
      });
    },
    createWaveShaper() {
      return Object.assign(new MockNode(), { curve: null, oversample: 'none' });
    },
    createConvolver() {
      return Object.assign(new MockNode(), { buffer: null });
    },
    createDelay() {
      return Object.assign(new MockNode(), { delayTime: new MockParam(0.3, 'delayTime') });
    },
    createBiquadFilter() {
      const n = Object.assign(new MockNode(), {
        type: 'lowpass',
        frequency: new MockParam(1000, 'frequency'),
        Q: new MockParam(1, 'Q'),
      });
      log.filters.push(n);
      return n;
    },
    createStereoPanner() {
      const n = Object.assign(new MockNode(), { pan: new MockParam(0, 'pan') });
      log.panners.push(n);
      return n;
    },
    createOscillator() {
      const n = Object.assign(new MockNode(), {
        type: 'sine',
        frequency: new MockParam(440, 'oscFreq'),
        detune: new MockParam(0, 'detune'),
        startedAt: null,
        stoppedAt: null,
        start(t = ctx.currentTime) { this.startedAt = t; },
        stop(t = ctx.currentTime) {
          assert.ok(t >= (this.startedAt ?? 0), 'osc stop must be >= start');
          this.stoppedAt = t;
        },
      });
      log.oscs.push(n);
      return n;
    },
    createBufferSource() {
      const n = Object.assign(new MockNode(), {
        buffer: null,
        loop: false,
        playbackRate: new MockParam(1, 'rate'),
        startedAt: null,
        stoppedAt: null,
        start(t = ctx.currentTime) { this.startedAt = t; },
        stop(t = ctx.currentTime) {
          assert.ok(t >= (this.startedAt ?? 0), 'buf stop must be >= start');
          this.stoppedAt = t;
        },
      });
      log.noises.push(n);
      return n;
    },
    log,
  };
  return ctx;
}

test('PR13 全 23 种武器独立签名覆盖 + Lv3 王牌与科技进化音色叠加', () => {
  const weaponKeys = Object.keys(WEAPONS).sort();
  assert.deepEqual([...WEAPON_SOUND_KEYS].sort(), weaponKeys, '音频库必须显式覆盖 config.js 中全部 23 种武器');

  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);

  for (const w of weaponKeys) {
    const o0 = ctx.log.oscs.length, n0 = ctx.log.noises.length;
    sound.play({ type: 'shot', w, x: 48, y: 48, vet: 0 }, { x: 48, y: 48, yaw: 0 });
    const baseNodes = (ctx.log.oscs.length - o0) + (ctx.log.noises.length - n0);
    assert.ok(baseNodes >= 2, `武器 ${w} 应具备多层复合音色（至少 2 个声源节点，实际 ${baseNodes}）`);

    const o1 = ctx.log.oscs.length, n1 = ctx.log.noises.length;
    sound.play({ type: 'shot', w, x: 48, y: 48, vet: 2, techBoost: 'ap' }, { x: 48, y: 48, yaw: 0 });
    const aceNodes = (ctx.log.oscs.length - o1) + (ctx.log.noises.length - n1);
    assert.ok(aceNodes > baseNodes, `武器 ${w} 在 Lv3+科技强化下应叠加额外听觉质感层`);
  }
});

test('PR13 真 3D 相机偏航立体声像修正 + 生态混响强度随地貌变化', () => {
  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);

  // yaw = 0 时，+X 在屏幕右侧
  const rightNode = sound.spatial(62, 48, { x: 48, y: 48, yaw: 0 });
  const panRight = rightNode._panValue ?? ctx.log.panners.at(-1).pan.value;
  assert.ok(panRight > 0.4, `yaw=0 时 +X 应偏右声道，实际 ${panRight}`);

  // yaw = π 时，同一世界点应翻转到左声道
  const leftNode = sound.spatial(62, 48, { x: 48, y: 48, yaw: Math.PI });
  const panLeft = leftNode._panValue ?? ctx.log.panners.at(-1).pan.value;
  assert.ok(panLeft < -0.4, `yaw=π 时 +X 应翻转到左声道，实际 ${panLeft}`);

  // 火山峡谷 maze 的混响发送应高于开阔草原 plains（且零节点泄漏复用固定池）
  sound.sceneState.mapType = 'maze';
  const mazeNode = sound.spatial(56, 48, { x: 48, y: 48, yaw: 0 });
  const mazeSend = mazeNode._reverbSendValue ?? ctx.log.gains.at(-1).gain.value;

  sound.sceneState.mapType = 'plains';
  const plainsNode = sound.spatial(56, 48, { x: 48, y: 48, yaw: 0 });
  const plainsSend = plainsNode._reverbSendValue ?? ctx.log.gains.at(-1).gain.value;
  assert.ok(mazeSend > plainsSend * 1.8 && mazeNode === plainsNode, '峡谷混响发送应显著深于开阔平原并零分配复用空间池');
});

test('PR13 场景动态声景（雨幕/暴雪/瀑布近场水声/闪电滚雷/昼夜生态微音）', () => {
  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);

  // 1) 晴天 → 暴雨：雨幕双通道应平滑拉起
  sound.updateScene({ mapType: 'standard', tod: 'day', weather: 'clear', cam: { x: 48, y: 48 } }, 0.016);
  const dryRain = sound.ambience.rainBodyGain.gain.value;
  sound.updateScene({ mapType: 'standard', tod: 'dusk', weather: 'rain', cam: { x: 48, y: 48 } }, 0.016);
  assert.ok(sound.ambience.rainBodyGain.gain.value > dryRain + 0.05, '暴雨模式应拉起雨幕主层音量');
  assert.ok(sound.ambience.rainDropGain.gain.value > 0.02, '暴雨模式应拉起高频雨滴层音量');

  // 2) 雪暴：风场应切入高 Q 凛冽啸风
  sound.updateScene({ mapType: 'river', tod: 'day', weather: 'snow', cam: { x: 10, y: 10 } }, 0.016);
  assert.ok(sound.ambience.windFilter.Q.value >= 1.8 && sound.ambience.windFilter.frequency.value >= 700, '雪暴应激活高 Q 啸风滤波');

  // 3) 瀑布空间随动：镜头贴近瀑布时水声洪亮，远离后衰减
  const waterfalls = [{ x: 30, z: 46 }];
  sound.updateScene({ mapType: 'river', tod: 'dawn', weather: 'mist', cam: { x: 30, y: 46 }, waterfalls }, 0.016);
  const nearWater = sound.ambience.waterBodyGain.gain.value;
  sound.updateScene({ mapType: 'river', tod: 'dawn', weather: 'mist', cam: { x: 85, y: 85 }, waterfalls }, 0.016);
  const farWater = sound.ambience.waterBodyGain.gain.value;
  assert.ok(nearWater > 0.05 && nearWater > farWater * 5, `瀑布近场水声(${nearWater})应显著强于远处(${farWater})`);

  // 4) 闪电瞬裂 + 延迟滚雷
  const o0 = ctx.log.oscs.length, n0 = ctx.log.noises.length;
  sound.play({ type: 'thunder', x: 52, y: 50 }, { x: 48, y: 48, yaw: 0 });
  assert.ok(ctx.log.oscs.length - o0 >= 2 && ctx.log.noises.length - n0 >= 3, '雷声应含瞬间裂响与多层延迟滚雷');

  // 5) 昼夜与地貌自然微音（晨鸟 / 夜虫 / 火山地热 / 雨滴）
  for (const [m, tod, weather] of [['standard', 'dawn', 'clear'], ['river', 'night', 'clear'], ['maze', 'dusk', 'clear'], ['plains', 'day', 'snow'], ['standard', 'dusk', 'rain']]) {
    const before = ctx.log.oscs.length + ctx.log.noises.length;
    sound.triggerAmbientDetail(m, tod, weather);
    assert.ok(ctx.log.oscs.length + ctx.log.noises.length > before, `生态微音 ${m}/${tod}/${weather} 应产出有效声源`);
  }
});

test('PR13 分材质受击、五级分层爆炸、EVA/Boss 剧情演出与模拟层闭环验证', () => {
  const ctx = createMockAudioContext();
  const sound = new Sound();
  sound.unlock(ctx);
  const cam = { x: 48, y: 48, yaw: 0 };

  // 1) 同帧跳弹 + 混凝土受击分桶限频，互不吞声
  const beforeHit = ctx.log.oscs.length + ctx.log.noises.length;
  sound.drain([
    { type: 'hitMat', x: 46, y: 48, armor: 'heavy', mult: 0.4, comp: true },
    { type: 'hitMat', x: 50, y: 48, armor: 'building', mult: 1.0, comp: false },
    { type: 'hitMat', x: 48, y: 46, armor: 'heavy', mult: 1.35, vet: 2, comp: false },
    { type: 'shieldHit', x: 48, y: 50 },
  ], cam);
  assert.ok(ctx.log.oscs.length + ctx.log.noises.length - beforeHit >= 12, '四类受击与能量盾击中应同帧并存发声');

  // 2) Lv3 晋升号角层次应高于 Lv2 老兵晋升；ready 区分兵种
  const p0 = ctx.log.oscs.length;
  sound.promote(1);
  const lv2Oscs = ctx.log.oscs.length - p0;
  const p1 = ctx.log.oscs.length;
  sound.promote(2);
  const lv3Oscs = ctx.log.oscs.length - p1;
  assert.ok(lv3Oscs > lv2Oscs, `Lv3 精英王牌晋升(${lv3Oscs})应比 Lv2 老兵(${lv2Oscs})更宏大`);
  for (const kind of ['building', 'veh', 'inf']) {
    const r0 = ctx.log.oscs.length;
    sound.play({ type: 'ready', kind }, cam);
    assert.ok(ctx.log.oscs.length > r0);
  }

  // 3) 五级爆炸 + EVA + Boss 红警
  for (const ev of [
    { type: 'boom', big: false, weapon: 'plasmaW', x: 48, y: 48 },
    { type: 'boom', big: true, kind: 'heavyTank', x: 48, y: 48 },
    { type: 'boom', big: true, kind: 'building', x: 48, y: 48 },
    { type: 'boom', big: true, kind: 'air', x: 48, y: 48 },
    { type: 'boom', big: true, kind: 'nuke', x: 48, y: 48 },
    { type: 'eva', tone: 'ally' },
    { type: 'eva', tone: 'danger' },
    { type: 'eva', tone: 'gold' },
    { type: 'bossAlert', x: 55, y: 48 },
  ]) {
    const b0 = ctx.log.oscs.length + ctx.log.noises.length;
    sound.play(ev, cam);
    assert.ok(ctx.log.oscs.length + ctx.log.noises.length > b0, `事件 ${ev.type}/${ev.kind ?? ev.tone ?? ''} 应产出有效音频`);
  }

  // 4) 模拟层真实事件闭环（combat + world + campaign → sound.drain）
  const w = createSkirmish(2333, 'standard', GAME_MODES.classic);
  const rifle = w.addUnit('player', 'rifle', 22, 70);
  const titan = w.addUnit('player', 'titan', 21, 70);
  titan.shield = 200;
  const enemyTank = w.addUnit('enemy', 'tyrant', 24, 70);
  applyDamage(w, enemyTank, 10, 'bullet', rifle);
  applyDamage(w, titan, 30, 'shell', enemyTank);
  w.killEntity(enemyTank, titan);
  assert.ok(w.events.some(e => e.type === 'hitMat' && e.armor === 'heavy' && e.mult <= 0.5), '模拟层应产出重甲跳弹事件');
  assert.ok(w.events.some(e => e.type === 'shieldHit'), '模拟层应产出护盾受击事件');
  assert.ok(w.events.some(e => e.type === 'boom' && e.kind === 'heavyTank'), '重坦阵亡应标记 heavyTank 分层爆炸');

  const camp = createMatch({ seed: 2333, map: 'river', mode: GAME_MODES.campaign, mission: 'bridge_hold' });
  sound.drain([...w.events, ...camp.world.events], cam);

  // 5) 静音校验：主总线清零且停止音乐调度
  sound.setSetting('muted', true);
  assert.equal(sound.master.gain.value, 0);
  const stepBefore = sound.step;
  ctx.currentTime += 1.0;
  sound.update(0.1, { mapType: 'river', tod: 'day', weather: 'clear', cam });
  assert.equal(sound.step, stepBefore, '静音时应跳过配乐节点调度');
});
