// PR #31 战术纵深与视觉质感回归测试：
// 1) 战地油料弹药堆 (fuel_depot)：点射引爆、0.2s 骨牌连锁殉爆、无差别热压杀伤、引燃林火、AI 智能点爆与 CAD 模型
// 2) 工程师战地焊修 (fieldRepair)：前线免费焊修载具、受损建筑紧急抢修 (+35% HP + 10s CD)、待命自动伴随焊修
// 3) 3D 零 GC 池化飘字系统 (FloatingTextSystem)：池化复用、限频、双语格式化、生命周期与重置
// 4) 音效与双语：fuelBlast / weld 合成音效与 EN 零中文泄漏

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { Commander } from '../src/sim/ai.js';
import { BUILDINGS, T, TICK_RATE, UNITS } from '../src/config.js';
import { buildBuildingModel } from '../src/render/models.js';
import { FloatingTextSystem, formatFloatingCallout } from '../src/render/floatingText.js';
import { Sound } from '../src/audio/audio.js';
import { EN_ITEMS, EN_STANCES } from '../src/i18n/i18nCatalog.js';
import { locStance, setLang } from '../src/i18n/i18n.js';

function makeAudioMock() {
  const created = { osc: 0, noise: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
    gain: param(),
    frequency: param(),
    playbackRate: param(),
    Q: param(),
    pan: param(),
  });
  return {
    created,
    ctx: {
      currentTime: 10,
      sampleRate: 44100,
      state: 'running',
      destination: node(),
      createGain: () => node(),
      createBiquadFilter: () => ({ ...node(), type: 'lowpass' }),
      createStereoPanner: () => node(),
      createOscillator: () => { created.osc++; return { ...node(), type: 'sine' }; },
      createBufferSource: () => { created.noise++; return { ...node(), buffer: null }; },
      createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
      createDynamicsCompressor: () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param() }),
      createConvolver: () => ({ ...node(), buffer: null }),
    },
  };
}

test('战地油料弹药堆：对称布设、点射引爆、0.2s 连锁殉爆、引燃林火、拒占领与 AI 智能点爆', () => {
  const urban = createSkirmish(3101, 'urban');
  const urbanDepots = [...urban.entities.values()].filter(b => b.type === 'fuel_depot' && !b.dead);
  assert.ok(urbanDepots.length >= 6, `urban map spawns roadside fuel depots: ${urbanDepots.length}`);

  const w = createSkirmish(3102, 'standard');
  // 清理一块开阔试验区并铺设两座相距 3 格的油料堆 + 周边森林与目标
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const x = 48 + dx, y = 48 + dy;
      w.tiles[w.idx(x, y)] = (dx === 2 && dy === -2) ? T.TREE : T.GRASS;
      w.ore[w.idx(x, y)] = 0;
    }
  }
  const d1 = w.addBuilding('neutral', 'fuel_depot', 46, 48);
  const d2 = w.addBuilding('neutral', 'fuel_depot', 49, 48);
  const foeNear1 = w.addUnit('enemy', 'tyrant', 47.5, 48.5);
  const foeNear2 = w.addUnit('enemy', 'tyrant', 50.8, 48.5);
  const allyNear1 = w.addUnit('player', 'cheetah', 46.5, 49.8);
  const shooter = w.addUnit('player', 'cheetah', 42.5, 48.5);
  const eng = w.addUnit('player', 'engineer', 44.5, 48.5);

  // 1) 工程师不可占领油料堆；未点名时普通单位不会自动索敌中立油料堆
  assert.equal(w.cmdCapture('player', [eng.id], d1.id), false, 'engineer cannot capture explosive fuel depot');
  for (let i = 0; i < 15; i++) w.tick();
  assert.equal(d1.hp, BUILDINGS.fuel_depot.hp, 'idle units do not auto-fire on neutral fuel depot');

  // 2) 玩家手动点射 d1 → 摧毁引爆，无差别波及周边敌我单位，点燃附近森林，并给 d2 装上 6-tick 连锁引信
  const foe1Hp0 = foeNear1.hp;
  const foe2Hp0 = foeNear2.hp;
  const allyHp0 = allyNear1.hp;
  w.issueCommand('player', { type: 'attack', ids: [shooter.id], targetId: d1.id });
  const events = [];
  for (let i = 0; i < 95 && (!d1.dead || !d2.dead); i++) {
    w.tick();
    events.push(...w.events);
    w.events.length = 0;
  }
  assert.equal(d1.dead, true, 'first fuel depot destroyed by explicit attack');
  assert.equal(d2.dead, true, 'adjacent fuel depot chain-detonated via domino fuse');
  assert.ok(foeNear1.hp < foe1Hp0, `enemy near d1 blasted: ${foeNear1.hp} < ${foe1Hp0}`);
  assert.ok(foeNear2.hp < foe2Hp0, `enemy near d2 blasted by chain detonation: ${foeNear2.hp} < ${foe2Hp0}`);
  assert.ok(allyNear1.hp < allyHp0, `friendly unit standing too close also takes blast splash: ${allyNear1.hp} < ${allyHp0}`);
  assert.ok(events.some(e => e.type === 'fuelBlast' && !e.chain), 'emits primary fuelBlast event');
  assert.ok(events.some(e => e.type === 'fuelBlast' && e.chain), 'emits chain fuelBlast event');
  assert.ok(w.wildfires.length >= 1, 'fuel depot blast ignites nearby forest tile into wildfire');

  // 3) AI 智能点爆：≥2 敌军扎堆油料堆旁且无友军在爆心内时，普通/困难 AI 主动点射油料堆
  const m = createMatch({ seed: 3103, map: 'plains' });
  const wAi = m.world;
  const ai = new Commander(wAi, 'enemy', 'normal');
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) wAi.tiles[wAi.idx(48 + dx, 48 + dy)] = T.GRASS;
  const trap = wAi.addBuilding('neutral', 'fuel_depot', 48, 48);
  wAi.addUnit('player', 'rifle', 47.2, 48.5);
  wAi.addUnit('player', 'rifle', 49.4, 48.5);
  const aiTank = wAi.addUnit('enemy', 'tyrant', 43.6, 48.5); // sight 6 spots both rifles (<=5.8) while staying outside 3.6 blast radius
  ai.decisionN = 4;
  ai.tryDetonateFuelTrap();
  assert.equal(aiTank.order?.type, 'attack', 'Normal AI assigns shooter to attack fuel trap');
  assert.equal(aiTank.targetId, trap.id, 'Normal AI targets the fuel depot when enemies cluster beside it');
});

test('工程师战地焊修：免费前线焊修受损载具、受损建筑 +35% 紧急抢修冷却与待命自动伴随焊修', () => {
  const w = createSkirmish(3104, 'plains');
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) w.tiles[w.idx(48 + dx, 48 + dy)] = T.GRASS;

  const tank = w.addUnit('player', 'titan', 48.5, 48.5);
  tank.hp = 500;
  const eng = w.addUnit('player', 'engineer', 47.0, 48.5);
  const credits0 = w.credits.player;

  // 1) 右键受损友军载具 → 免费前线焊修 + 产出 weldArc 特效与 weld 事件
  assert.equal(w.issueCommand('player', { type: 'fieldRepair', ids: [eng.id], targetId: tank.id }), true);
  assert.equal(eng.order?.type, 'fieldRepair');
  const seenFx = [];
  const seenEv = [];
  for (let i = 0; i < 40; i++) {
    w.tick();
    for (const f of w.fx) if (f.type === 'weldArc') seenFx.push(f);
    for (const e of w.events) if (e.type === 'weld') seenEv.push(e);
    w.events.length = 0;
  }
  assert.ok(tank.hp > 520, `Titan welded by engineer: ${tank.hp}`);
  assert.equal(w.credits.player, credits0, 'field repair is free of charge');
  assert.ok(seenFx.length > 0, 'emits weldArc VFX');
  assert.ok(seenEv.length > 0, 'emits weld SFX event');

  // 2) 受损友军建筑紧急抢修：瞬时恢复 +35% 最大耐久并进入 10s patchCd
  const bld = w.addBuilding('player', 'factory', 51, 47);
  bld.hp = 400;
  const hpBeforePatch = bld.hp;
  assert.equal(w.issueCommand('player', { type: 'fieldRepair', ids: [eng.id], targetId: bld.id }), true);
  let patched = false;
  for (let i = 0; i < 90; i++) {
    w.tick();
    if (w.events.some(e => e.type === 'weld' && e.patch)) patched = true;
    w.events.length = 0;
    if (patched) break;
  }
  assert.equal(patched, true, 'engineer delivers emergency patch burst to damaged building');
  assert.ok(bld.hp >= hpBeforePatch + Math.round(bld.maxHp * 0.35), `building HP boosted by +35%: ${bld.hp}`);
  assert.ok(eng.patchCd > 0, 'emergency building patch enters 10s cooldown');

  // 3) 待命自动伴随焊修：空闲工程师自动焊修 3.6 格内受损友军载具
  const engIdle = w.addUnit('player', 'engineer', 44.5, 44.5);
  const hurt = w.addUnit('player', 'cheetah', 46.2, 44.5);
  hurt.hp = 200;
  for (let i = 0; i < 36; i++) w.tick();
  assert.ok(hurt.hp > 215, `idle engineer passively welds adjacent wounded vehicle: ${hurt.hp}`);
});

test('3D 池化飘字系统、油料堆模型、音效与 EN 双语零中文泄漏', () => {
  // 1) FloatingTextSystem 池化、限频、强制覆盖、双语格式与清理
  const ft = new FloatingTextSystem(null, 6);
  assert.equal(ft.activeCount(), 0);
  assert.equal(ft.spawnKind('flankCrit', 10, 1, 10), true);
  assert.equal(ft.spawnKind('flankCrit', 10.2, 1, 10.1), false, 'rate limits duplicate callout in same cell');
  assert.equal(ft.spawnKind('fuelBlast', 10, 1, 10, { chain: true }, { force: true }), true, 'chain blast overrides rate limit');
  assert.equal(ft.activeCount(), 2);
  for (let i = 0; i < 6; i++) ft.update(0.1, 24);
  assert.equal(ft.activeCount(), 2);
  for (let i = 0; i < 16; i++) ft.update(0.1, 24);
  assert.equal(ft.activeCount(), 0, 'expired callouts automatically return to pool');
  ft.spawnKind('weld', 5, 1, 5, { patch: true });
  ft.reset();
  assert.equal(ft.activeCount(), 0);

  // 2) EN 格式化与词库严格零中文校验
  for (const [kind, data] of [
    ['flankCrit', null],
    ['fuelBlast', { chain: false }],
    ['fuelBlast', { chain: true }],
    ['weld', { patch: false, heal: '+24' }],
    ['weld', { patch: true, heal: '+35%' }],
    ['promote', { level: 1 }],
    ['promote', { level: 2 }],
    ['bounty', { amount: 260 }],
  ]) {
    const enFmt = formatFloatingCallout(kind, data, 'en');
    assert.ok(enFmt.text.length > 0, `EN callout ${kind} non-empty`);
    assert.equal(/[\u4e00-\u9fff]/.test(enFmt.text), false, `EN callout ${kind} has zero CJK: ${enFmt.text}`);
  }
  assert.ok(EN_ITEMS.fuel_depot && !/[\u4e00-\u9fff]/.test(EN_ITEMS.fuel_depot));
  assert.ok(EN_STANCES.fieldRepair && !/[\u4e00-\u9fff]/.test(EN_STANCES.fieldRepair));
  setLang('en');
  assert.equal(locStance('fieldRepair'), 'Field Repair');
  setLang('zh');
  assert.equal(locStance('fieldRepair'), '战地焊修');

  // 3) 3D 油料堆 CAD 模型校验
  const depotModel = buildBuildingModel('fuel_depot', 'neutral');
  assert.ok(depotModel && depotModel.children.length >= 10, 'fuel_depot CAD model builds pallet, ribbed drums & crate');
  assert.ok(depotModel.userData.strobe, 'fuel_depot exposes pulsing danger strobe mesh');

  // 4) WebAudio fuelBlast / weld 音效节点无异常
  const sfx = new Sound();
  const mock = makeAudioMock();
  sfx.ctx = mock.ctx;
  sfx.sfxBus = mock.ctx.createGain();
  sfx.musicBus = mock.ctx.createGain();
  sfx.ambienceBus = mock.ctx.createGain();
  sfx.musicBase = 0.45;
  sfx.verbIn = mock.ctx.createGain();
  for (const ev of [
    { type: 'fuelBlast', x: 48, y: 48, chain: true },
    { type: 'weld', x: 49, y: 49, heal: 24 },
    { type: 'weld', x: 49, y: 49, heal: 380, patch: true },
  ]) sfx.play(ev, { x: 48, y: 48, dist: 22 });
  assert.ok(mock.created.osc >= 3 && mock.created.noise >= 2, 'fuelBlast and weld cues synthesize oscillator & noise layers');
});
