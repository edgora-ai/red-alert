import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { resolveHudHoverSpotlightIds } from '../src/ui/ui.js';
import { Renderer } from '../src/render/renderer.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V154: resolveHudHoverSpotlightIds maps micro-tiles, type pills & control groups cleanly while skipping dead units', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15401 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const t1 = world.addUnit('player', 'cheetah', yard.x + 4, yard.y + 4);
  const t2 = world.addUnit('player', 'cheetah', yard.x + 5, yard.y + 4);
  const m1 = world.addUnit('player', 'mlrs', yard.x + 6, yard.y + 4);
  const sel = new Set([t1.id, t2.id, m1.id]);
  const groups = { '1': [t1.id, m1.id] };

  assert.deepEqual(resolveHudHoverSpotlightIds(world, sel, groups, { uid: t2.id }), [t2.id]);
  assert.deepEqual(resolveHudHoverSpotlightIds(world, sel, groups, { utype: 'cheetah' }), [t1.id, t2.id]);
  assert.deepEqual(resolveHudHoverSpotlightIds(world, sel, groups, { groupKey: '1' }), [t1.id, m1.id]);

  // Dead unit is excluded
  t1.dead = true;
  assert.deepEqual(resolveHudHoverSpotlightIds(world, sel, groups, { utype: 'cheetah' }), [t2.id]);
  assert.deepEqual(resolveHudHoverSpotlightIds(world, sel, groups, { groupKey: '1' }), [m1.id]);
});

test('V154: Renderer.syncRangeRings projects golden 0xffe066 3D spotlight rings for game.hoverHudIds and hides on clear', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15402 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const tank = world.addUnit('player', 'cheetah', yard.x + 4, yard.y + 4);

  const fakeRenderer = {
    scene: new THREE.Scene(),
    animTime: 1.0,
    terrainField: null,
    rrPool: null,
  };
  const game = { selection: new Set([tank.id]), hoverHudIds: new Set([tank.id]) };
  Renderer.prototype.syncRangeRings.call(fakeRenderer, game, world);

  const vis = (fakeRenderer.rrPool || []).filter(r => r.g.visible);
  assert.equal(vis.length, 1, 'renders 1 golden 3D spotlight ring under hovered tank');
  assert.equal(vis[0].ring.material.color.getHex(), 0xffe066);

  // Clearing hoverHudIds hides the spotlight cleanly
  game.hoverHudIds = null;
  Renderer.prototype.syncRangeRings.call(fakeRenderer, game, world);
  assert.equal((fakeRenderer.rrPool || []).filter(r => r.g.visible).length, 0);
});

test('V154: EN & ZH Field Manuals stay synced through V154 with zero EN CJK leaks', () => {
  const enHtml = helpManualHtml('en');
  assert.equal(CJK_RE.test(enHtml), false, 'EN manual must contain zero CJK characters');
  assert.match(enHtml, /ON HOLD/, 'EN manual documents ON HOLD production pause');
  assert.match(enHtml, /Golden Spotlight Rings/i, 'EN manual documents 3D hover spotlight rings');

  const zhHtml = helpManualHtml('zh');
  assert.match(zhHtml, /生产暂挂/, 'ZH manual documents ON HOLD production pause');
  assert.match(zhHtml, /金色定位光环/, 'ZH manual documents 3D hover spotlight rings');
  assert.match(zhHtml, /V100 黄金版/, 'ZH manual preserves V100 tag');
});
