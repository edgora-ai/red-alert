import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import { CAREER_MEDALS, recordMatchResult, loadCareer } from '../src/app/progression.js';
import { I18N, setLang } from '../src/i18n/i18n.js';
import { WreckManager, updateTurretPopFx, ConstructionRigSystem } from '../src/render/destructionSystem.js';
import { makeUrbanRuinB, makeBurnedCar } from '../src/render/models.js';
import { Sound } from '../src/audio/audio.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
  };
}

test('全部 6 幕剧情战役开局均设置前线焦点镜头与先锋预选编队', () => {
  for (const id of CAMPAIGN_ORDER) {
    const m = CAMPAIGN_MISSIONS[id];
    const match = createMatch({ seed: m.seed, map: m.map, mode: GAME_MODES.campaign, mission: id, fund: m.fund });
    const w = match.world;
    assert.ok(w.campaignCamera && Number.isFinite(w.campaignCamera.x) && Number.isFinite(w.campaignCamera.y),
      `战役 ${id} 应设置 campaignCamera`);
    assert.ok(Array.isArray(w.campaignPreselectIds) && w.campaignPreselectIds.length >= 3,
      `战役 ${id} 应预选至少 3 名先锋作战单位`);
    for (const uid of w.campaignPreselectIds) {
      assert.ok(w.entities.has(uid), `战役 ${id} 预选单位 ${uid} 应存在于世界实体表中`);
    }
  }
});

test('16 枚全生涯勋章解锁与 WebRTC P2P 全英文零中文残留', () => {
  assert.equal(CAREER_MEDALS.length, 16);
  const store = memStorage();
  const winMission = id => {
    const m = CAMPAIGN_MISSIONS[id];
    const { world } = createMatch({ seed: m.seed, map: m.map, mode: GAME_MODES.campaign, mission: id });
    world.winner = 'player';
    return recordMatchResult(world, { grade: 'A' }, store);
  };
  const r0 = winMission('first_contact');
  assert.ok(r0.newlyUnlocked.some(m => m.id === 'prologue_clear'));
  winMission('bridge_hold');
  winMission('obsidian_core');
  winMission('orbital_endgame');
  const r4 = winMission('urban_purge');
  assert.ok(r4.newlyUnlocked.some(m => m.id === 'urban_clear'));
  const r5 = winMission('arctic_citadel');
  assert.ok(r5.newlyUnlocked.some(m => m.id === 'arctic_clear'));
  assert.ok(r5.newlyUnlocked.some(m => m.id === 'grand_campaign'), '通关全部 6 幕应解锁全战区传奇勋章');
  const loaded = loadCareer(store);
  assert.ok(loaded.medals.includes('grand_campaign') && loaded.medals.includes('prologue_clear'));

  // EN 字典全 12 枚勋章与全部 P2P 文案均无中文残留
  const HAS_CJK = /[\u4e00-\u9fff]/;
  for (const m of CAREER_MEDALS) {
    const pair = I18N.en.medals[m.id];
    assert.ok(pair && !HAS_CJK.test(pair[0]) && !HAS_CJK.test(pair[1]), `勋章 ${m.id} 英文翻译缺失或残留中文`);
  }
  const p2pKeys = [
    'lanBtn', 'lanTitle', 'lanTabP2p', 'lanTabWs', 'p2pTip', 'p2pPresetLbl', 'p2pMapLbl',
    'p2pModeLbl', 'p2pStatusLbl', 'p2pHostCardTitle', 'p2pJoinCardTitle', 'p2pHostBtn',
    'p2pCopyLinkBtn', 'p2pOfferOutPh', 'p2pAnswerInPh', 'p2pConnectAnswerBtn',
    'p2pOfferInPh', 'p2pJoinBtn', 'p2pAnswerOutPh', 'p2pCopyAnswerBtn', 'p2pResetBtn', 'p2pStartBtn',
  ];
  for (const k of p2pKeys) {
    assert.ok(I18N.en[k] && !HAS_CJK.test(I18N.en[k]), `P2P 英文键 ${k} 缺失或残留中文: ${I18N.en[k]}`);
  }
  setLang('zh');
});

test('destructionSystem：残骸 NaN 防护、天启双炮塔弹跳、全息脚手架与都市残楼/残车模型', () => {
  const scene = new THREE.Scene();

  // 1) WreckManager 面对字符串 ID 不会产生 NaN 旋转，并正确清理回收
  const wm = new WreckManager(scene);
  const { world } = createMatch({ seed: 42, map: 'urban', mode: GAME_MODES.classic });
  world.fog.fill(2);
  world.wrecks.push({ id: 'str_safe_id', unitType: 'tyrant', side: 'enemy', x: 48, y: 48, value: 260, ttl: 100, max: 100 });
  wm.sync({ world, selection: new Set(), groundAt: () => 0, animTime: 1, animDt: 0.016, particles: null, spawnScorch: () => {} });
  assert.equal(wm.meshes.size, 1);
  const wreckGroup = wm.meshes.get('str_safe_id');
  assert.ok(Number.isFinite(wreckGroup.children[0].rotation.y), '残骸旋转角应严格有限（零 NaN）');
  world.wrecks.length = 0;
  wm.sync({ world, selection: new Set(), groundAt: () => 0, animTime: 2, animDt: 0.016, particles: null, spawnScorch: () => {} });
  assert.equal(wm.meshes.size, 0, '消失的残骸应立即清理');

  // 2) updateTurretPopFx：天启双管炮塔构建与二次弹跳落坑触发
  let rings = 0, scorches = 0, shakes = 0;
  const fx = { type: 'turretPop', x: 40, y: 40, unitType: 'apoc' };
  const ctx = {
    scene,
    particles: { ring: () => { rings++; }, spawn: () => {} },
    debris: { burst: () => {} },
    groundAt: () => 0,
    animDt: 0.016,
    spawnScorch: () => { scorches++; },
    addShake: () => { shakes++; },
  };
  updateTurretPopFx(fx, 0.95, ctx);
  assert.ok(fx._mesh && fx._mesh.children.length === 4, '天启炮塔崩飞应包含双管主炮+炮塔体+炮盾');
  assert.equal(shakes, 1, '天启殉爆应触发镜头震动');
  updateTurretPopFx(fx, 0.12, ctx);
  assert.equal(fx._bounced, true, '炮塔回落阶段应触发一次地形弹跳');
  assert.ok(rings >= 1 && scorches >= 1, '炮塔落地弹跳应生成尘环与落坑');

  // 3) ConstructionRigSystem：全息脚手架升起与竣工回收
  const rigs = new ConstructionRigSystem(scene);
  const b = { id: 99, x: 24, y: 72, w: 3, h: 3, buildAnim: 12, maxBuildAnim: 24 };
  rigs.syncBuilding(b, 0, { isBlue: true, animDt: 0.016, particles: { spawn: () => {} } });
  assert.equal(rigs.rigs.size, 1);
  b.buildAnim = 0;
  rigs.syncBuilding(b, 0, { isBlue: true, animDt: 0.016 });
  assert.equal(rigs.rigs.size, 0, '建造完成后全息脚手架应立即回收');

  // 4) 废墟都市新增多形态断楼与烧毁轿车模型
  const ruinB = makeUrbanRuinB();
  const car = makeBurnedCar();
  assert.ok(ruinB.children.length >= 6 && car.children.length >= 6);
});

test('废墟都市与雪原要塞专属环境声景正常触发无报错', () => {
  const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  let soundsMade = 0;
  const node = () => ({
    gain: param(1), playbackRate: param(1), frequency: param(440), detune: param(0), Q: param(1),
    pan: param(0), threshold: param(-14), knee: param(20), ratio: param(4), attack: param(0.003), delayTime: param(0.1),
    connect(d) { return d || node(); }, start() { soundsMade++; }, stop() {}, disconnect() {},
  });
  const ctx = {
    currentTime: 5, sampleRate: 44100, state: 'running', destination: node(), resume() {},
    createGain: node, createDynamicsCompressor: node, createWaveShaper: node, createConvolver: node,
    createDelay: node, createBiquadFilter: node, createStereoPanner: node, createOscillator: node, createBufferSource: node,
    createBuffer: (ch, len) => ({ numberOfChannels: ch, length: len, sampleRate: 44100, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
  };
  const s = new Sound();
  s.settings = { sfx: 0.9, music: 0.5, muted: false };
  s.unlock(ctx);
  const before = soundsMade;
  s.triggerAmbientDetail('urban', 'dusk', 'clear');
  s.triggerAmbientDetail('arctic', 'dawn', 'snow');
  assert.ok(soundsMade > before, '废墟都市与雪原要塞环境声景应正常生成声音节点');
});
