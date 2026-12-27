// PR #32 潜伏反装甲雷场、战地野战医院、动态断桥坠河物理与史诗镜头回归测试
// 1) 工程师 [D] 布设潜伏反装甲雷场：扣费 $200、12s CD、潜伏可见性（狙击手/工程师/扫描显形）、触雷 195 高爆 + 1.8s 断履减速、快照存档还原
// 2) 中立战地野战医院 (hospital)：地图对称生成、工程师占领后全图步兵 +6 HP/s 自愈、院区 6 格内三倍速 +18 HP/s + healPulse 特效、CAD 模型与 EN 零中文
// 3) 动态断桥坠河物理 (`syncBridges` fallingDebris) 与史诗 FOV 冲击拳 (`triggerImpactPunch`) & minePlant/mineBlast 音效

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { isMineVisibleTo, MINE_RULES } from '../src/sim/mines.js';
import { BUILDINGS, GAME_MODES, T, TICK_RATE } from '../src/config.js';
import { buildBuildingModel } from '../src/render/models.js';
import { Renderer } from '../src/render/renderer.js';
import { formatFloatingCallout } from '../src/render/floatingText.js';
import { Sound } from '../src/audio/audio.js';
import { EN_ITEMS } from '../src/i18n/i18nCatalog.js';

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

test('工程师 [D] 潜伏反装甲雷场：布雷扣费、潜伏反隐、踩雷 195 伤害 + 1.8s 断履减速与快照还原', () => {
  const m = createMatch({ seed: 3201, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) w.tiles[w.idx(48 + dx, 48 + dy)] = T.GRASS;

  const eng = w.addUnit('player', 'engineer', 46.5, 48.5);
  eng.dir = 0;
  const credits0 = w.credits.player;

  // 1) 按 D 布雷 → 扣 $200，产出 3 枚地雷并进入 12s CD
  w.issueCommand('player', { type: 'deploy', ids: [eng.id] });
  assert.equal(w.credits.player, credits0 - MINE_RULES.cost, 'deducts $200 for 3-mine cluster');
  assert.equal(w.mines.length, 3, 'lays 3 staggered anti-armor mines');
  assert.equal(eng.mineCd, MINE_RULES.cooldown, 'engineer enters 12s mine cooldown');

  // 2) 快照序列化/还原保留雷场
  const snap = serializeMatch(m);
  const restored = deserializeMatch(snap);
  assert.equal(restored.match.world.mines.length, 3, 'snapshot preserves active minefields');

  // 3) 潜伏反隐规则：己方始终可见；敌方仅靠狙击手/扫描近距离可见
  const mine0 = w.mines[0];
  assert.equal(isMineVisibleTo(w, mine0, 'player'), true, 'friendly mines always visible to owner');
  w.fog[w.idx(Math.floor(mine0.x), Math.floor(mine0.y))] = 2;
  assert.equal(isMineVisibleTo(w, mine0, 'enemy'), false, 'mine remains hidden from distant enemy');
  const enemySniper = w.addUnit('enemy', 'sniper', mine0.x + 3.8, mine0.y);
  assert.equal(isMineVisibleTo(w, mine0, 'enemy'), true, 'specialist sniper reveals enemy mines within 4.8 tiles');
  w.entities.delete(enemySniper.id);

  // 4) 待 0.8s 引信就绪后，敌方重坦踩雷触发 195 高爆溅射 + 1.8s 断履减速 (cripple > 0)
  for (let i = 0; i < MINE_RULES.armTicks + 2; i++) w.tick();
  const foe = w.addUnit('enemy', 'tyrant', mine0.x + 0.1, mine0.y);
  const hp0 = foe.hp;
  let blasted = false;
  for (let i = 0; i < 6; i++) {
    w.tick();
    if (w.events.some(e => e.type === 'mineBlast')) blasted = true;
    w.events.length = 0;
  }
  assert.equal(blasted, true, 'enemy tank triggers armed anti-armor mine');
  assert.ok(foe.hp <= hp0 - 190, `mine deals heavy anti-armor splash damage: ${foe.hp} <= ${hp0 - 190}`);
  assert.ok((foe.cripple || 0) > 30, `mine cripples enemy tracks for slow effect: cripple=${foe.cripple}`);
});

test('中立战地野战医院 (hospital)：地图对称生成、占领后全图步兵自愈与院区 6 格三倍速治疗', () => {
  const w = createSkirmish(3202, 'urban');
  const hospitals = [...w.entities.values()].filter(b => b.type === 'hospital' && !b.dead);
  assert.equal(hospitals.length, 2, 'urban map spawns 2 symmetric field hospitals');
  const hosp = hospitals[0];
  assert.equal(hosp.side, 'neutral');

  // 玩家占领野战医院
  hosp.side = 'player';
  const farInf = w.addUnit('player', 'rifle', 12.5, 82.5);
  const nearInf = w.addUnit('player', 'rifle', hosp.x + 2.5, hosp.y);
  const tank = w.addUnit('player', 'cheetah', hosp.x + 2.5, hosp.y + 1.2);
  farInf.hp = 40;
  nearInf.hp = 40;
  tank.hp = 200;

  let healFx = false;
  for (let i = 0; i < 60; i++) { // 2.0s
    w.tick();
    if (w.fx.some(f => f.type === 'healPulse')) healFx = true;
    w.events.length = 0;
  }
  assert.ok(farInf.hp >= 50, `global infantry regenerates +6 HP/s anywhere: ${farInf.hp}`);
  assert.ok(nearInf.hp >= 72, `infantry within 6 tiles heals at 3x (+18 HP/s): ${nearInf.hp}`);
  assert.ok(nearInf.hp > farInf.hp + 15, 'near-hospital regen clearly faster than global regen');
  assert.equal(tank.hp, 200, 'field hospital only heals infantry, not armored vehicles');
  assert.equal(healFx, true, 'near-hospital healing emits emerald healPulse FX');

  // CAD 模型与 EN 零中文校验
  const model = buildBuildingModel('hospital', 'neutral');
  assert.ok(model && model.children.length >= 10, 'hospital CAD model builds med-bay, red cross & beacon');
  assert.ok(model.userData.spin?.obj, 'hospital CAD model includes spinning medical beacon');
  assert.ok(EN_ITEMS.hospital && !/[\u4e00-\u9fff]/.test(EN_ITEMS.hospital));
  const enMineCallout = formatFloatingCallout('mineBlast', null, 'en');
  assert.ok(enMineCallout.text.length > 0 && !/[\u4e00-\u9fff]/.test(enMineCallout.text));
});

test('动态 3D 断桥坠河碎片演出、史诗 FOV 冲击拳与地雷音频合成', () => {
  const rw = createSkirmish(3203, 'river', GAME_MODES.classic);
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene: new THREE.Scene(),
    terrainLayers: [],
    animDt: 0.033,
    animTime: 1.0,
    cam3: new THREE.PerspectiveCamera(45, 1.6, 0.1, 400),
    particles: { ring() {}, spawn() {} },
  });
  fakeRenderer.buildBridges(rw);
  rw.bridges[0].broken = true;
  fakeRenderer.syncBridges();
  const entry = fakeRenderer.bridgeVisuals[0];
  assert.equal(entry.intact[0].visible, false, 'intact deck hidden immediately on break');
  assert.equal(entry.ruined[0].visible, true, 'ruined piers shown immediately on break');
  assert.equal(entry.fallingDebris.length, 10, 'spawns 6 falling bridge deck slabs + 4 steel girder segments');
  assert.ok(entry.collapseT > 1.0, 'starts 1.45s bridge collapse animation');
  for (let i = 0; i < 60; i++) fakeRenderer.syncBridges();
  assert.equal(entry.fallingDebris.length, 0, 'cleans up & disposes all falling bridge debris after plunge');

  // 史诗 FOV 冲击拳
  fakeRenderer.triggerImpactPunch(1.0);
  assert.ok(fakeRenderer.impactPunch >= 1.0);

  // 地雷布设与引爆音效
  const sfx = new Sound();
  const mock = makeAudioMock();
  sfx.ctx = mock.ctx;
  sfx.sfxBus = mock.ctx.createGain();
  sfx.musicBus = mock.ctx.createGain();
  sfx.ambienceBus = mock.ctx.createGain();
  sfx.musicBase = 0.45;
  sfx.verbIn = mock.ctx.createGain();
  sfx.play({ type: 'minePlant', x: 48, y: 48 }, { x: 48, y: 48, dist: 20 });
  sfx.play({ type: 'mineBlast', x: 48, y: 48 }, { x: 48, y: 48, dist: 20 });
  assert.ok(mock.created.osc >= 4 && mock.created.noise >= 1, 'minePlant and mineBlast synthesize crisp WebAudio layers');
});
