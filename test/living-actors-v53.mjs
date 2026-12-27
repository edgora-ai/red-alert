// V53 面向对象活体世界引擎（OOP Living Actors & Spatial Event Bus）自动化单测
// 覆盖：
// 1. 完整 OOP 继承体系（LivingActor -> InstancedActor / FoliageActor / OreCrystalActor / PropActor / WildlifeActor / BaseCrewActor / BuildingActor / CombatUnitActor / EnvironmentReactor）
// 2. 空间网格事件分发（爆炸令树木径向弹簧弯折落叶惊鸟、矿晶共鸣、梅花鹿受惊逃离、地勤遇袭卧倒、水中爆炸激起水柱与涟漪）
// 3. 万物皆可点击互动（Poke Anything）与连续点选同一单位 3/5/7 次经典红警彩蛋微语（中英零泄漏）
// 4. 全部 10 种程序化空间拟音（Sound.playFoley）与建筑/单位生命周期绑定及清理

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { T } from '../src/config.js';
import { Sound } from '../src/audio/audio.js';
import { setLang } from '../src/i18n/i18n.js';
import {
  LivingActor, InstancedActor, FoliageActor, OreCrystalActor, PropActor,
  WildlifeActor, BaseCrewActor, BuildingActor, CombatUnitActor, EnvironmentReactor,
  LivingWorldRegistry, UNIT_POKE_EASTER_EGGS,
} from '../src/render/livingActors.js';

function mockCtx(world) {
  const log = { particles: [], foley: [], flock: [], ripples: [], eva: [], voices: [] };
  return {
    log,
    ctx: {
      world,
      animTime: 5.0,
      particles: { spawn: s => log.particles.push(s) },
      flock: { flush: (...a) => log.flock.push(a) },
      waterRipples: { spawn: (...a) => log.ripples.push(a) },
      sound: {
        playFoley: (k, o) => log.foley.push({ k, ...o }),
        playVoice: (id) => log.voices.push(id),
      },
      drama: { showEva: (spec, dur) => log.eva.push({ spec, dur }) },
      groundAt: () => 0,
      isNearCam: () => true,
    },
  };
}

test('V53-1 OOP 类继承结构完整 + 爆炸冲击波经空间网格联动树/矿晶/动物/地勤/水柱且零满屏漂浮文字', () => {
  const w = createSkirmish(5301, 'river');
  const { ctx, log } = mockCtx(w);
  const reg = new LivingWorldRegistry();

  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 4);
  const tree = reg.register(new FoliageActor({ x: 30, y: 0, z: 30, meshes: [im], locals: [new THREE.Matrix4()], index: 0, variant: 'tree' }));
  const ore = reg.register(new OreCrystalActor({ x: 32, y: 0, z: 30, meshes: [im], locals: [new THREE.Matrix4()], index: 1, tileIdx: -1 }));
  const lamp = reg.register(new PropActor({ x: 31, y: 0, z: 31, meshes: [im], locals: [new THREE.Matrix4()], index: 2, propKind: 'lamp' }));
  const deerRef = { x: 33, z: 30, dir: 0, speed: 0, mesh: new THREE.Group() };
  const deer = reg.register(new WildlifeActor({ species: 'deer', x: 33, z: 30, ref: deerRef }));
  const crewRef = { mesh: new THREE.Group() };
  crewRef.mesh.position.set(29, 0, 30);
  const crew = reg.register(new BaseCrewActor({ x: 29, z: 30, ref: crewRef }));
  const crew2Ref = { mesh: new THREE.Group() };
  crew2Ref.mesh.position.set(29.8, 0, 30.2);
  const crew2 = reg.register(new BaseCrewActor({ x: 29.8, z: 30.2, ref: crew2Ref }));

  assert.ok(tree instanceof FoliageActor && tree instanceof InstancedActor && tree instanceof LivingActor);
  assert.ok(ore instanceof OreCrystalActor && lamp instanceof PropActor);
  assert.ok(deer instanceof WildlifeActor && crew instanceof BaseCrewActor && crew2 instanceof BaseCrewActor);
  assert.ok(reg.envReactor instanceof EnvironmentReactor);

  // 引爆邻近大爆炸：树受迫弯折落叶惊鸟、矿晶叮当、鹿进入 panic 狂奔、地勤 alert 俯身 + 感叹号微标去重且零长文字！
  w.fx.length = 0;
  const hit = reg.dispatchEvent({ type: 'boom', x: 30.8, z: 30.2, radius: 10, big: true }, ctx);
  assert.ok(hit >= 6, `空间网格应命中周边全部 6 个活体对象，实际=${hit}`);
  assert.equal(tree.state, 'reacting');
  assert.ok(tree.isSpringActive, '树应被爆炸冲击波赋予阻尼弹簧速度');
  assert.equal(deer.state, 'panic', '梅花鹿闻爆应进入受惊逃离态');
  assert.equal(crew.state, 'alert', '基地地勤遇袭应进入卧倒警报态');
  assert.equal(crew2.state, 'alert', '邻近第二名地勤也应进入卧倒态');
  assert.equal(w.fx.some(f => f.type === 'text'), false, '活体事件反应不得向 3D 战场倾倒大段漂浮文字');
  const alertIcons = w.fx.filter(f => f.type === 'livingIcon' && f.icon === 'alert');
  assert.equal(alertIcons.length, 1, '邻近同类惊叹号微标应自动去重，仅保留 1 枚清晰感叹号');
  assert.ok(log.flock.length >= 1, '树林遇爆应惊飞林鸟群');
  assert.ok(log.foley.some(f => f.k === 'foliageRustle'), '应触发树叶沙沙拟音');
  assert.ok(log.foley.some(f => f.k === 'crystalChime'), '应触发矿晶共鸣拟音');
  assert.ok(log.foley.some(f => f.k === 'deerCall'), '应触发鹿受惊鸣叫拟音');
  assert.ok(log.foley.some(f => f.k === 'crewAlert'), '地勤遇袭应触发战术警报提示音');

  // 推进多帧物理弹簧 + 动物逃离 + 地勤俯身动画
  const deerX0 = deerRef.x;
  for (let i = 0; i < 10; i++) reg.update(0.05, 5 + i * 0.05, ctx);
  assert.ok(deerRef.x > deerX0 + 0.5, '梅花鹿应沿远离爆炸方向实际跑开');
  assert.ok(crewRef.mesh.scale.y < 0.85, '地勤遇袭期间应实际俯身压低身形');

  // 水域爆炸触发 EnvironmentReactor 水柱与水波涟漪
  let waterSpot = null;
  for (let y = 2; y < w.h - 2 && !waterSpot; y++) {
    for (let x = 2; x < w.w - 2; x++) {
      if (w.tileAt(x, y) === T.WATER) { waterSpot = { x: x + 0.5, z: y + 0.5 }; break; }
    }
  }
  assert.ok(waterSpot);
  log.ripples.length = 0;
  reg.dispatchEvent({ type: 'boom', x: waterSpot.x, z: waterSpot.z, radius: 6, big: true }, ctx);
  assert.ok(log.ripples.length >= 1, '水中爆炸应激起扩散水面涟漪');
  assert.ok(log.foley.some(f => f.k === 'waterSplash'), '水中爆炸应触发水爆拟音');
});

test('V53-2 万物皆可点击互动（纯图标+拟音零文字刷屏）+ 连点 3 次头顶喇叭声波与固定电台彩蛋', () => {
  const w = createSkirmish(5302, 'plains');
  const { ctx, log } = mockCtx(w);
  const reg = new LivingWorldRegistry();

  // 放置树木与矿晶并轻点互动
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2);
  reg.register(new FoliageActor({ x: 20, y: 0, z: 20, meshes: [im], locals: [new THREE.Matrix4()], index: 0, variant: 'snowPine' }));
  reg.register(new OreCrystalActor({ x: 26, y: 0, z: 20, meshes: [im], locals: [new THREE.Matrix4()], index: 1, tileIdx: -1 }));

  w.fx.length = 0;
  const p1 = reg.pokeAt(20.2, 20.1, ctx);
  assert.ok(p1 instanceof FoliageActor, '轻点寒松应命中 FoliageActor');
  assert.ok(log.particles.length >= 4, '轻点寒松应抖落雪粉微粒');
  assert.ok(log.foley.some(f => f.k === 'foliageRustle'), '轻点寒松应发沙沙声');
  assert.equal(w.fx.some(f => f.type === 'text'), false, '轻点树木不产生漂浮文字干扰');

  const p2 = reg.pokeAt(26.1, 20.0, ctx);
  assert.ok(p2 instanceof OreCrystalActor, '轻点矿晶应命中 OreCrystalActor');
  assert.ok(log.foley.some(f => f.k === 'crystalChime'), '轻点矿晶应发清脆晶鸣');
  assert.ok(w.fx.some(f => f.type === 'livingIcon' && f.icon === 'ore' && f.label.startsWith('$')), '轻点矿晶仅浮现极简 $ 储量微牌');

  // 绑定泰坦与基地建筑：测试建筑点选回弹 + 泰坦发声喇叭微标 + 连点 3 次固定电台彩蛋
  const titan = w.addUnit('player', 'titan', 40, 40);
  const tGroup = new THREE.Group();
  tGroup.userData.turret = new THREE.Group();
  const unitActor = reg.bindEntity(titan, { group: tGroup, topY: 1.5 });
  assert.ok(unitActor instanceof CombatUnitActor);

  const yard = w.buildingsOf('player')[0];
  const bGroup = new THREE.Group();
  const bldActor = reg.bindEntity(yard, { group: bGroup });
  assert.ok(bldActor instanceof BuildingActor);
  reg.onEntitySelected(yard, ctx);
  assert.ok(bldActor.isSpringActive, '点选建筑应触发工业弹性回弹');

  w.fx.length = 0;
  log.eva.length = 0;
  ctx.animTime = 10.0; reg.onEntitySelected(titan, ctx);
  assert.ok(w.fx.some(f => f.type === 'livingIcon' && f.icon === 'speak' && f.entityId === titan.id), '点选单位头顶应亮起喇叭声波微标，标明谁在说话');
  ctx.animTime = 10.5; reg.onEntitySelected(titan, ctx);
  assert.equal(log.eva.length, 0, '前两次点选不触发固定电台彩蛋');
  ctx.animTime = 11.0; reg.onEntitySelected(titan, ctx);
  assert.equal(w.fx.some(f => f.type === 'text'), false, '3 次连点不向 3D 地图堆砌大段漂浮文字');
  assert.equal(w.fx.filter(f => f.type === 'livingIcon' && f.entityId === titan.id).length, 1, '同一单位头顶仅原地刷新 1 枚金色喇叭微标');
  assert.equal(log.eva.length, 1, '第 3 次连点应通过统一固定电台窗播报彩蛋微语');
  assert.ok(log.foley.some(f => f.k === 'unitChatter'), '3 次连点应播放步话机静噪拟音');
  assert.ok(log.voices.includes('titan_poke'), '3 次连点应联动泰坦专属神经真人彩蛋配音');

  // 校验全部彩蛋库英文零中文泄漏
  const cjk = /[\u4e00-\u9fff]/;
  setLang('en');
  for (const [k, pool] of Object.entries(UNIT_POKE_EASTER_EGGS)) {
    for (const line of pool.en) {
      assert.equal(cjk.test(line), false, `EN 彩蛋 ${k} 不得含中文: ${line}`);
    }
  }
  setLang('zh');

  // 指令回执 onEntitySpoke 同样亮起头顶喇叭微标
  reg.onEntitySpoke(titan, ctx);
  assert.ok(w.fx.some(f => f.type === 'livingIcon' && f.icon === 'speak' && f.entityId === titan.id));

  // 胜利广播令单位与地勤同步进入庆祝态
  reg.dispatchEvent({ type: 'victory', global: true }, ctx);
  assert.equal(unitActor.state, 'celebrating', '胜利时存活单位应进入庆祝态');

  // 阵亡解绑干净清理
  reg.unbindEntity(titan.id);
  assert.equal(reg.entityActors.has(titan.id), false);
});

test('V53-3 Sound.playFoley 全部 13 种程序化空间拟音无异常播放且具备限频保护', () => {
  const s = new Sound();
  s.ctx = { currentTime: 10, state: 'running', destination: {} };
  s.sfxBus = {};
  const spatialCams = [];
  s.spatial = (x, y, cam) => { spatialCams.push({ x, y, cam }); return s.sfxBus; };
  let calls = 0;
  s.noise = () => { calls++; };
  s.tone = () => { calls++; };
  s.thump = () => { calls++; };
  s.fanfare = () => { calls++; };

  const kinds = [
    'foliageRustle', 'crystalChime', 'deerCall', 'birdFlutter',
    'steamHiss', 'metalClank', 'electricBuzz', 'waterSplash',
    'crewCheer', 'crewAlert', 'crewSalute', 'unitChatter', 'unitBounce',
  ];
  const cam = { x: 35, y: 40, yaw: 0.4 };
  for (const k of kinds) {
    assert.equal(s.playFoley(k, { x: 40, y: 40, gain: 0.9, cam }), true, `拟音 ${k} 应成功触发`);
  }
  assert.ok(calls >= 16, '应实际驱动底层 WebAudio 振荡/噪声合成器');
  assert.ok(spatialCams.every(c => c.cam === cam), '全部 13 种活体拟音必须把相机 cam 透传给 3D spatial()');
  // 0.09s 限频保护防止同帧叠音爆音
  assert.equal(s.playFoley('foliageRustle', { x: 40, y: 40, cam }), false, '同帧重复触发同类拟音应被限频拦截');
});
