// V192: P0 隐形系统修复、3D 迷雾光环防穿雾 & 2v2/4v4 阵亡队友 observing 防穿雾透视回归门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { visibleToPlayer, hasFullVision, isStealthDetectedBySide, isMirageDisguisedTree } from '../src/sim/visibility.js';
import { Renderer } from '../src/render/renderer.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { computeBuildingProdHud, computeEntityStatusChips } from '../src/render/entityHud.js';
import { buildHoverCardData, resolveSuperTimerTarget } from '../src/render/ui.js';
import { classifyMinimapBuildingGlyph } from '../src/render/minimap.js';

test('V192-1: 敌方潜伏狙击手与幻影坦克在未反隐时对 visibleToPlayer/HoverCard/cmdAttack/canEngage 全面隐身，仅近身或扫描显形', () => {
  const w = createSkirmish(19201, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const shooter = w.addUnit('player', 'cheetah', 40, 48);
  const foeSniper = w.addUnit('enemy', 'sniper', 45, 48);
  const foeMirage = w.addUnit('enemy', 'mirage', 46, 48);
  foeSniper.cloak = 0;
  foeMirage.cloak = 0;

  assert.equal(isStealthDetectedBySide(w, foeSniper, 'player'), false);
  assert.equal(visibleToPlayer(w, foeSniper), false, 'Cloaked enemy sniper invisible beyond ECON.cloak.near');
  assert.equal(visibleToPlayer(w, foeMirage), false, 'Cloaked enemy mirage invisible to UI/Minimap/pick');
  assert.equal(isMirageDisguisedTree(w, foeMirage), true, 'Cloaked enemy mirage in active vision renders only as unpickable tree decoy');
  assert.equal(buildHoverCardData(w, foeMirage, true), null, 'Hover card never reveals cloaked enemy mirage');
  assert.equal(w.issueCommand('player', { type: 'attack', ids: [shooter.id], targetId: foeSniper.id }), false, 'Manual right-click cannot lock undetected stealth sniper');

  // 即使强行写入 targetId，canEngage 在战斗更新中也绝不可远距击杀未反隐目标
  shooter.order = { type: 'attack' };
  shooter.targetId = foeSniper.id;
  const hp0 = foeSniper.hp;
  for (let i = 0; i < 40; i++) w.tick();
  assert.equal(foeSniper.hp, hp0, 'canEngage refuses firing at undetected cloaked sniper');

  // 卫星扫描照射后立刻显形并可被锁定
  shooter.order = { type: 'idle' };
  shooter.targetId = null;
  w.scans.push({ side: 'player', x: foeSniper.x, y: foeSniper.y, r: 6, ttl: 120 });
  assert.equal(visibleToPlayer(w, foeSniper), true, 'Satellite scan reveals cloaked enemy sniper');
  w.issueCommand('player', { type: 'attack', ids: [shooter.id], targetId: foeSniper.id });
  assert.equal(shooter.order?.type, 'attack');
  assert.equal(shooter.targetId, foeSniper.id, 'Scanned enemy sniper can now be locked by manual attack');
});

test('V192-2: 3D vetRing / siegeRing 退出战争迷雾立即隐藏且 siegeRing 贴合高地地形高程', () => {
  const w = createSkirmish(19202, 'plains', GAME_MODES.classic);
  w.fog.fill(2); w.fogVersion++;
  const foeMlrs = w.addUnit('enemy', 'mlrs', 46, 48);
  foeMlrs.level = 2;
  foeMlrs.sieged = true;

  const scene = new THREE.Scene();
  const cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  cam3.position.set(46, 18, 60);
  cam3.lookAt(46, 0, 48);
  const contactTex = new THREE.Texture();
  const fakeRenderer = Object.assign(Object.create(Renderer.prototype), {
    scene, cam3, world: w,
    game: { selection: new Set(), hoverId: null },
    meshMap: new Map(),
    unitBatches: new UnitBatches(scene, contactTex),
    particles: { spawn() {}, dust() {}, chimney() {} },
    terrainField: { heightAt: () => 0.88 },
    contactTex,
    animTime: 1.0, animDt: 0, cam: { dist: 22 }, vh: 900,
    flashEntity() {}, syncHeroAura() {},
  });

  fakeRenderer.syncEntities();
  const rec = fakeRenderer.meshMap.get(foeMlrs.id);
  assert.ok(rec?.siegeRing?.visible && rec?.vetRing?.visible, 'Both siegeRing and vetRing visible when enemy seen');
  assert.ok(rec.siegeRing.position.y > 0.9, `siegeRing sits above high ground (+0.88), got y=${rec.siegeRing.position.y}`);

  // 退入战争迷雾后 vetRing 与 siegeRing 必须同步隐藏
  w.fog.fill(0); w.fogVersion++;
  fakeRenderer.syncEntities();
  assert.equal(rec.siegeRing.visible, false, 'siegeRing hidden in fog');
  assert.equal(rec.vetRing.visible, false, 'vetRing hidden in fog');
});

test('V192-3: 2v2/4v4 阵亡队友 (observing && !spectating) 保持友军视野且严禁透视敌方产线、断电、超武或全图迷雾', () => {
  const w = createSkirmish(19203, 'plains', GAME_MODES.classic);
  w.eliminated.add('player'); // observing === true, spectating === false
  assert.equal(w.observing, true);
  assert.equal(w.spectating, false);
  assert.equal(hasFullVision(w), false, 'Eliminated teammate does NOT get full-map vision');

  const foeFac = w.addBuilding('enemy', 'factory', w.w - 10, 10);
  foeFac.queue = ['apoc'];
  foeFac.poweredOff = true;
  w.upgrades.enemy.owned.add('super');

  assert.equal(computeBuildingProdHud(w, foeFac), null, 'Eliminated teammate cannot inspect enemy production queue');
  assert.equal(classifyMinimapBuildingGlyph(w, foeFac), 'standard', 'Minimap does not leak enemy poweredOff to eliminated teammate');
  assert.equal(computeEntityStatusChips(w, foeFac, true).some(c => c.text.includes('OFF')), false, '3D chips do not leak enemy poweredOff');
  assert.equal(resolveSuperTimerTarget(w, 'enemy'), null, 'Eliminated teammate cannot camera-jump to hidden enemy superweapon base');
});
