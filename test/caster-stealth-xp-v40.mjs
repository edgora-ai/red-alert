// PR #40 光学潜伏识别环 (stealthRing)、单兵老兵 XP 晋升条与电竞观战/回放播报栏 (#casterBar) 回归测试
// 1) Renderer 为潜伏己方幻影坦克/狙击手创建 3 段弧形光学隐形环，现形自动隐藏，敌方潜伏单位绝不泄露识别环，阵亡完整回收
// 2) unitVetProgress 与 VET.thresholds 精准同源（Lv1/Lv2/Lv3 MAX），潜伏状态同步进入 buildHoverCardData 且 EN 零中文
// 3) collectCasterSummary 仅在观战/回放态激活，精确汇总双方资金/现役军力/战果/在产产线与拔河占比，双语零中文且 DOM 唯一

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES, VET } from '../src/config.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { unitVetProgress, buildHoverCardData, collectCasterSummary } from '../src/render/ui.js';

test('Renderer 友方潜伏光学识别环 (stealthRing)：伪装态显形、开火现形隐藏、敌方绝不泄露、阵亡回收', () => {
  const w = createSkirmish(4001, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const myMirage = w.addUnit('player', 'mirage', 40, 48);
  const foeMirage = w.addUnit('enemy', 'mirage', 46, 48);
  myMirage.cloak = 0; // 静止潜伏伪装为树
  foeMirage.cloak = 0;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(43, 18, 60);
  cam3.lookAt(43, 0, 48);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    contactTex,
    animTime: 1.0, animDt: 0, cam: { dist: 22 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const myRec = fakeRenderer.meshMap.get(myMirage.id);
  const foeRec = fakeRenderer.meshMap.get(foeMirage.id);
  assert.ok(myRec?.stealthRing && myRec.stealthRing.visible, 'friendly cloaked Mirage renders 3-arc optical stealth shimmer ring');
  assert.ok(!foeRec?.stealthRing || !foeRec.stealthRing.visible, 'hostile cloaked Mirage NEVER leaks stealth ring to player');

  // 开火现形后隐形识别环自动隐藏
  myMirage.cloak = 60;
  fakeRenderer.syncEntities();
  assert.equal(myRec.stealthRing.visible, false, 'stealth ring hides immediately when unit is exposed');

  // 击毁后完整回收场景网格
  const ringObj = myRec.stealthRing;
  w.killEntity(myMirage);
  fakeRenderer.syncEntities();
  assert.equal(scene.children.includes(ringObj), false, 'destroyed stealth unit removes stealthRing from scene');
});

test('unitVetProgress 老兵经验进度与 buildHoverCardData 潜伏/现形双语标签零中文残留', () => {
  const w = createSkirmish(4002, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const mirage = w.addUnit('player', 'mirage', 40, 48);
  mirage.cloak = 0;
  mirage.xp = 120; mirage.level = 0;
  const p1 = unitVetProgress(mirage, false);
  assert.equal(p1.pct, Math.round(120 * 100 / VET.thresholds[0]));
  assert.equal(p1.maxed, false);

  mirage.xp = 440; mirage.level = 1;
  const p2 = unitVetProgress(mirage, true);
  assert.equal(p2.pct, Math.round((440 - VET.thresholds[0]) * 100 / (VET.thresholds[1] - VET.thresholds[0])));

  mirage.xp = 700; mirage.level = 2;
  const p3 = unitVetProgress(mirage, true);
  assert.equal(p3.maxed, true);
  assert.equal(p3.pct, 100);

  const cardStealthEn = buildHoverCardData(w, mirage, true);
  assert.ok(cardStealthEn.tags.some(t => t.text.includes('Ambush')), 'cloaked friendly Mirage hover card shows ambush ready tag');
  mirage.cloak = 60;
  const cardExposedEn = buildHoverCardData(w, mirage, true);
  assert.ok(cardExposedEn.tags.some(t => t.text.includes('Exposed')), 'exposed Mirage hover card shows countdown tag');

  const cjk = /[\u4e00-\u9fff]/;
  assert.equal(cjk.test(p2.label + p3.label), false, 'EN veterancy labels zero CJK');
  for (const card of [cardStealthEn, cardExposedEn]) {
    assert.equal(cjk.test(card.name + card.relLabel + card.note + card.tags.map(t => t.text).join(' ')), false);
  }
});

test('collectCasterSummary 电竞观战/回放双边播报数据、双语零中文校验与 #casterBar DOM 完整性', () => {
  const w = createSkirmish(4003, 'plains', GAME_MODES.classic);
  assert.equal(collectCasterSummary(w, false), null, 'hidden during normal interactive play');

  w.spectating = true;
  w.credits.player = 3400;
  w.credits.enemy = 2900;
  w.stats.player.killsValue = 6800;
  w.stats.enemy.killsValue = 4200;
  const facP = w.addBuilding('player', 'factory', 24, 48);
  facP.queue = ['prism', 'cheetah'];
  const facE = w.addBuilding('enemy', 'factory', 70, 48);
  facE.queue = ['apoc'];
  w.addUnit('player', 'titan', 34, 48);
  w.addUnit('enemy', 'apoc', 62, 48);

  const zh = collectCasterSummary(w, false);
  assert.ok(zh && zh.modeTag === '赛事观战');
  assert.equal(zh.left.credits, 3400);
  assert.ok(zh.left.queues.some(q => q.includes('光棱坦克×2')));
  assert.ok(zh.right.queues.some(q => q.includes('天启')));
  assert.ok(zh.leftShare >= 12 && zh.leftShare <= 88, 'tug-of-war share stays bounded');

  w.spectating = false;
  w.replaying = true;
  const en = collectCasterSummary(w, true);
  assert.ok(en && en.modeTag === 'REPLAY');
  const dump = en.modeTag + en.left.name + en.right.name + en.left.queues.join(' ') + en.right.queues.join(' ');
  assert.equal(/[\u4e00-\u9fff]/.test(dump), false, `EN caster summary zero CJK: ${dump}`);

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('casterBar'), 'index.html contains #casterBar');
});
